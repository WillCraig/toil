import { describe, expect, it } from 'vitest';
import { waitingOnYou } from '../src/assign/sidebar.tsx';
import type { Assignment } from '../src/assign/model.ts';
import { answerOf, cardsOf, pickCards, type Ctx } from '../src/model/summary.ts';
import { usageSummary } from '../src/components/usage.tsx';
import type { UsageRecord } from '../src/model-usage.ts';

/**
 * The Summary's sentences at their edges (#552): no sprint, no points, no
 * days left, a title that says "agent", and a read that failed. `answerOf`
 * and `cardsOf` read only what the context holds, so each case builds the
 * smallest one that says what it is about.
 */

interface Over {
  total?: number;
  left?: number;
  projected?: number | null;
  stories?: number;
  gone?: number;
  noSprint?: boolean;
  failed?: boolean;
  plain?: boolean;
  title?: string;
  done?: boolean;
  /** Items in the sprint with no points read. */
  unread?: number;
  /** The sprint's points were read and are all 0. */
  zero?: boolean;
  /** The toil project has never synced: nothing was read. */
  neverSynced?: boolean;
}

function ctx(o: Over = {}): Ctx {
  const total = o.total ?? 21;
  const item = { id: 'jira:PAY-1', title: o.title ?? 'A story', source: { area: 'jira', key: 'PAY-1' }, assignee: null, status: 'In progress', statusCategory: o.done ? 'DONE' : 'IN_PROGRESS' };
  const reasons = o.title ? [{ lens: 'failing', label: 'Failing checks', line: 'x', severity: 'danger', items: [{ id: item.id, why: 'Fails.' }] }] : [];
  const health = { days: { gone: o.gone ?? 7, total: 10 }, items: Array.from({ length: o.stories ?? 3 }, () => ({})), unestimated: [], scope: { count: o.stories ?? 3, points: o.zero ? 0 : total === 0 ? null : total, unestimated: o.unread ?? 0 } };
  return {
    d: { name: 'p', sources: [{ area: 'jira' }], items: [], people: [], calls: { work: o.failed ? [{ ok: false }] : [{ ok: true }], prs: [] } },
    name: 'p',
    now: '2026-01-01T00:00:00Z',
    byId: new Map([[item.id, item]]),
    prById: new Map(),
    h: o.noSprint ? null : health,
    view: { reasons, code: { sprint: o.noSprint ? null : { points: o.zero ? { total: 0, left: 0, done: 0 } : total === 0 ? { total: null, left: null, done: null } : { total, left: o.left ?? total, done: total - (o.left ?? total) }, projected: o.projected === undefined ? null : o.projected, pace: null } } },
    queue: [],
    held: new Map(),
    ready: new Map(),
    plain: o.plain ?? false,
    unread: o.neverSynced ?? false,
  } as unknown as Ctx;
}

describe('before the first sync', () => {
  // Nothing was read, so the sprint is unknown: "No sprint is running" and "Some reads failed" would each claim
  // something nobody looked at (principle 12).
  it('says the sprint is not read yet, never that no sprint is running', () => {
    const a = answerOf(ctx({ noSprint: true, failed: true, neverSynced: true }));
    expect(a.word).toBe('Not read yet');
    expect(a.sentence).toBe('The sprint is not read yet.');
    expect(a.why).toContain("Toil UI hasn't synced p");
    expect(`${a.sentence} ${a.why}`).not.toMatch(/no sprint/i);
  });

  it('shows one card saying nothing was checked, in place of a failed read or an all-clear', () => {
    const cards = cardsOf(ctx({ noSprint: true, failed: true, neverSynced: true }));
    expect(cards).toHaveLength(1);
    expect(cards[0]!.kicker).toBe('Not read yet');
    expect(cards[0]!.why).toContain("hasn't synced p");
  });
});

describe('the answer at its edges', () => {
  it('says there is no sprint, and why, without a team', () => {
    const a = answerOf(ctx({ noSprint: true }));
    expect(a.status).toBe('none');
    expect(a.word).toBe('No sprint');
    expect(a.why).toBe('No sprint with dates was found, so there is nothing to measure the work against.');
    expect(a.why).not.toMatch(/team/i);
  });

  it('is not On track when no points were read: it says progress cannot be measured, not that there are none (#652)', () => {
    const a = answerOf(ctx({ total: 0, left: 0, stories: 3 }));
    expect(a.status).toBe('none');
    expect(a.word).toBe('No points read');
    expect(a.sentence).toBe('progress can’t be measured for the 3 stories in the sprint.');
    expect(a.sentence).not.toContain('0 points');
    expect(a.basis).toBeTruthy();
    expect(answerOf(ctx({ total: 0, left: 0, stories: 1 })).sentence).toBe('progress can’t be measured for the story in the sprint.');
  });

  it('does not call a sprint of real 0-point estimates done: there is nothing to pace against', () => {
    const a = answerOf(ctx({ zero: true }));
    expect([a.status, a.word, a.sentence]).toEqual(['none', 'No points to measure', 'the stories in the sprint are estimated at 0 points, so progress can’t be measured.']);
  });

  it('counts every item with no points read as left out of the points, not only the open ones (#652)', () => {
    expect(answerOf(ctx({ left: 18, projected: 18, unread: 2 })).how).toContain('2 items with no points read are left out of these points.');
    expect(answerOf(ctx({ left: 18, projected: 18, unread: 1 })).how).toContain('1 item with no points read is left out of these points.');
  });

  it('says no working days remain when the sprint is on its last day', () => {
    const a = answerOf(ctx({ gone: 10, projected: 21 }));
    expect(a.sentence).toBe('21 of 21 points are left, and no working days remain.');
  });

  it('puts the estimate caveat and the rule-of-thumb line in the fold, and the too-early line on the page', () => {
    const paced = answerOf(ctx({ left: 18, projected: 18 }));
    expect(paced.how[0]).toBe('The status word is an estimate from the pace so far.');
    expect(paced.how.join(' ')).toContain('rule of thumb');
    expect(paced.basis).toBeNull();
    expect(answerOf(ctx({ left: 18, projected: null })).basis).toBe('Too early in the sprint to judge a pace');
  });
});

describe('the first risk card', () => {
  it('says "right now" when no sprint is running, and "to the sprint" when one is', () => {
    expect(cardsOf(ctx({ title: 'Fix it', noSprint: true }))[0]!.kicker).toBe('Biggest risk right now');
    expect(cardsOf(ctx({ title: 'Fix it' }))[0]!.kicker).toBe('Biggest risk to the sprint');
  });

  it('never picks an item that is already finished', () => {
    const cards = cardsOf(ctx({ title: 'Already shipped', done: true }));
    expect(cards.map((c) => c.id)).not.toContain('risk');
    expect(cards.map((c) => c.title)).not.toContain('Already shipped');
  });

  it('makes the no-sprint headline the sentence alone, with no "No sprint:" in front', () => {
    const a = answerOf(ctx({ noSprint: true }));
    expect(a.bare).toBe(true);
    expect(a.sentence).toBe('No sprint is running right now.');
    expect(answerOf(ctx()).bare).toBeUndefined();
  });
});

describe('titles are facts', () => {
  it('keeps an item title that says "agent", in plain words and in standard', () => {
    for (const plain of [true, false]) {
      const cards = cardsOf(ctx({ title: 'Rotate the Jenkins build agents', plain }));
      expect(cards[0]!.title).toBe('Rotate the Jenkins build agents');
    }
  });
});

describe('a read that failed', () => {
  it('names the failed read instead of an all-clear, in the sentence and on the card', () => {
    const c = ctx({ failed: true, left: 21, projected: 21 });
    expect(answerOf(c).why).toBe('Work items could not be read, so there may be problems this does not show.');
    const cards = cardsOf(c);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.title).toBe('Nothing is flagged, but not everything could be read');
    expect(cards[0]!.why).toContain('Work items could not be read');
    expect(cards[0]!.tone).toBe('warn');
  });

  it('keeps the all-clear when every read worked', () => {
    expect(answerOf(ctx({ left: 21, projected: 21 })).why).toBe('Nothing is blocked, failing its tests or waiting too long.');
    expect(pickCards({ risk: null, blocked: null, review: null, ready: null })[0]!.title).toBe('Nothing needs attention right now');
  });
});

describe('what waits on you, for the AI agents button', () => {
  const a = (over: Partial<Assignment>) => ({ state: 'working', waiting: null, proposals: [], questions: [], ...over }) as unknown as Assignment;

  it("counts the tasks behind the panel's Needs you: a renewed run to start, each run that needs you once, and a failure nobody has seen to", () => {
    expect(waitingOnYou([a({ state: 'queued', waiting: 'start' })])).toBe(1);
    // One task, however many proposals and questions it waits on (#709): the button's figure is the panel's.
    expect(waitingOnYou([a({ state: 'needs-you', proposals: [{ status: 'pending' }, { status: 'failed' }, { status: 'applied' }] as never, questions: ['why?'] })])).toBe(1);
    expect(waitingOnYou([a({ state: 'failed' })])).toBe(1);
    // A run a person took off the queue, or one a newer run of the same step replaced, waits on nobody.
    expect(waitingOnYou([a({ state: 'failed', stop: { reason: 'cancelled', message: '', fix: null } })])).toBe(0);
    expect(waitingOnYou([a({ state: 'failed', item: 'x', mode: 'plan', createdAt: '1' }), a({ state: 'done', item: 'x', mode: 'plan', createdAt: '2' })])).toBe(0);
    expect(waitingOnYou([a({ state: 'working' }), a({ state: 'done' })])).toBe(0);
  });
});

describe('the usage line', () => {
  const rec = (plan: boolean): UsageRecord => ({ id: 'a', chatId: 'c', turn: 1, toilProject: 'd', adapter: 'claude', model: 'm', inputTokens: 1, outputTokens: 1, costUsd: 0.04, costSource: 'sdk-estimate', plan, at: '2026-01-01T00:00:00Z' }) as unknown as UsageRecord;

  it('says estimate by default, covered by the plan on one, and nothing with no dollar figure', () => {
    expect(usageSummary([rec(false)])).toBe('about $0.04 of usage (estimate)');
    expect(usageSummary([rec(true)])).toBe('Covered by your Claude plan (about $0.04 of usage)');
    expect(usageSummary([{ ...rec(false), costUsd: undefined, costSource: 'none' } as unknown as UsageRecord])).toBeNull();
    expect(usageSummary([])).toBeNull();
  });
});
