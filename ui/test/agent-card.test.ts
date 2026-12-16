// A status line held to one sentence, audited here in rather more than one.
import { describe, expect, it } from 'vitest';
import { cardAssignment, doingNow, firstSentence, leftToDo, nextStep, stepLabel, tellsOnCard } from '../src/assign/card.ts';
import type { Assignment, AssignmentEvent, Branch } from '../src/assign/model.ts';
import { SAMPLE_IDS, SAMPLE_REMOTE, refineQuestions, fixtureAssignments, sampleBranch, sampleFiles, samplePlanText, sampleQueue } from '../src/fixtures/assignments.ts';
import type { WorkItem } from '../src/toil.ts';

/**
 * What a board card says about the agent on its item (#697, src/assign/card.ts), and the sample the views and the
 * showcase run on: one seed a state the drawer shows, a scripted run for each step, and the rules the real queue holds
 * a run to (a yes for every run in the sandbox, a question that waits for its answer), on the sample's own queue.
 */

const base: Assignment = {
  id: 'a1',
  toilProject: 'p',
  item: 'corp-jira:PAY-1',
  itemTitle: 'One',
  mode: 'plan',
  adapter: 'codex',
  origin: 'person',
  trigger: null,
  state: 'done',
  waiting: null,
  repo: null,
  createdAt: '2026-10-13T07:00:00.000Z',
  startedAt: '2026-10-13T07:00:01.000Z',
  endedAt: '2026-10-13T07:05:00.000Z',
  stop: null,
  proposals: [],
  questions: [],
  usage: null,
} as unknown as Assignment;
const an = (over: Partial<Assignment>): Assignment => ({ ...base, ...over });
const branch = (over: Partial<Branch> = {}): Branch => ({ name: 'toil/PAY-1', repo: 'r', folder: '/w', onBranch: true, files: [{ path: 'a.ts', status: 'modified' }], diff: 'diff', hidden: [], cut: false, commits: [], pushed: null, remote: SAMPLE_REMOTE, ...over });

describe("a card's one line", () => {
  it('cuts a text to its first sentence, with citations as their keys', () => {
    expect(firstSentence('Wrote a plan for [[corp-jira:PAY-101]]: three steps. Then more.')).toBe('Wrote a plan for PAY-101: three steps.');
    expect(firstSentence('No full stop here')).toBe('No full stop here');
    expect(firstSentence(`${'word '.repeat(60)}.`, 40)).toMatch(/^(word ){7}word…$/);
  });

  it('says what a working agent is doing, from its own live line, else that it has started', () => {
    expect(doingNow(an({ state: 'working', live: ' Running the tests ' }))).toBe('Running the tests');
    expect(doingNow(an({ state: 'working', live: null }))).toMatch(/Codex/);
  });

  it('says what a queued run waits on: the first thing found, the person, or a slot', () => {
    expect(doingNow(an({ state: 'queued', waiting: 'slot' }))).toBe('Waiting for a free slot.');
    expect(doingNow(an({ state: 'queued', waiting: 'start' }))).toBe('Waiting for you to start it.');
    expect(doingNow(an({ state: 'queued', waiting: 'slot', findings: [{ kind: 'blocked', level: 'warn', text: 'PAY-1 is blocked by PAY-0.' }] }))).toBe('PAY-1 is blocked by PAY-0.');
  });

  it('puts a question first, then what waits to be applied, then the questions for the team', () => {
    const proposal = { id: 'p1', status: 'pending' } as Assignment['proposals'][number];
    expect(doingNow(an({ state: 'needs-you', ask: { question: 'Three or [[corp-jira:PAY-5]]?', options: [], at: '' }, proposals: [proposal] }))).toBe('Codex asks: Three or PAY-5?');
    expect(doingNow(an({ state: 'needs-you', proposals: [proposal], questions: ['Which vault?'] }))).toBe('Waiting for you: 1 to apply');
    expect(doingNow(an({ state: 'needs-you', questions: ['Which vault?', 'Which env?'] }))).toBe('Waiting for you: 2 questions');
    // An answered question is no longer the card's news.
    expect(doingNow(an({ state: 'needs-you', ask: { question: 'Three?', options: [], at: '', answer: { text: 'Three', at: '' } }, questions: ['Which vault?'] }))).toBe('Waiting for you: 1 question');
  });

  it('says how a run ended: the failure, or the summary and what is still left to do', () => {
    expect(doingNow(an({ state: 'failed', stop: { reason: 'time', message: 'Stopped at the time limit.', fix: 'Raise it.' } }))).toBe('Stopped at the time limit.');
    expect(doingNow(an({ summary: { text: 'Fixed the rounding. Tests pass.', outcome: 'done', toCheck: [], at: '' }, branch: branch() }))).toBe('Fixed the rounding. 1 changed file to commit.');
    expect(doingNow(an({ summary: { text: 'Planned it.', outcome: 'done', toCheck: [], at: '' } }))).toBe('Planned it.');
    expect(doingNow(an({}))).toBe('Finished.');
  });

  it('names what is left once a run has finished: the plan to keep, the change to commit, the commit to push', () => {
    expect(leftToDo(an({ plan: { storage: 'item', name: 'plan-2026-12-14.md', date: '2026-12-14', text: 'x', waiting: 'Writes are off.' } }))).toBe("The plan isn't kept yet");
    expect(leftToDo({ branch: branch({ files: [{ path: 'a', status: 'modified' }, { path: 'b', status: 'added' }] }) })).toBe('2 changed files to commit');
    expect(leftToDo({ branch: branch({ files: [], commits: [{ at: '', commit: 'abc1234' }] }) })).toBe('Committed, not pushed');
    // With nowhere to push to, a push is not a thing left to do, so the card stops asking for one.
    expect(leftToDo({ branch: branch({ files: [], commits: [{ at: '', commit: 'abc1234' }], remote: null }) })).toBeNull();
    expect(leftToDo({ branch: branch({ files: [], commits: [{ at: '', commit: 'abc1234' }], pushed: { at: '', remote: SAMPLE_REMOTE } }) })).toBeNull();
    expect(leftToDo(an({}))).toBeNull();
  });

  it("names the step in the reader's words, and a rule fix as a fix", () => {
    expect(stepLabel(an({ mode: 'implement' }), false)).toBe('Implement');
    expect(stepLabel(an({ mode: 'implement' }), true)).toBe('Implement');
    expect(stepLabel(an({ mode: 'plan', rules: [{ standard: 's', rule: 'r', name: 'R' }] as Assignment['rules'] }), true)).toBe('Fix');
  });
});

describe('which assignment a card speaks for', () => {
  const seen = new Set(['old']);
  it('is the newest on the item, and only while it has something to tell', () => {
    const older = an({ id: 'old', createdAt: '2026-10-13T06:00:00.000Z', state: 'failed', stop: { reason: 'time', message: 'x', fix: 'y' } });
    const newer = an({ id: 'new', createdAt: '2026-10-13T07:00:00.000Z', state: 'working' });
    expect(cardAssignment([older, newer, an({ id: 'other', item: 'corp-jira:PAY-2', state: 'working' })], 'corp-jira:PAY-1')?.id).toBe('new');
    // A finished run somebody opened, with nothing left to do, is quiet; and it never hands the card back to an older one.
    expect(cardAssignment([older, an({ id: 'new', state: 'done' })], 'corp-jira:PAY-1', new Set(['new']))).toBeNull();
    expect(cardAssignment([], 'corp-jira:PAY-1')).toBeNull();
  });

  it('keeps a finished run on the card until it is opened, and for as long as something is left to do', () => {
    expect(tellsOnCard(an({ id: 'old' }), seen)).toBe(false);
    expect(tellsOnCard(an({ id: 'fresh' }), seen)).toBe(true);
    expect(tellsOnCard(an({ id: 'old', branch: branch() }), seen)).toBe(true);
    // A failure stays until a newer run takes its place, unless a person stopped it themselves and has seen so.
    expect(tellsOnCard(an({ id: 'old', state: 'failed', stop: { reason: 'time', message: 'x', fix: 'y' } }), seen)).toBe(true);
    expect(tellsOnCard(an({ id: 'old', state: 'failed', stop: { reason: 'cancelled', message: 'x', fix: 'y' } }), seen)).toBe(false);
    expect(tellsOnCard(an({ id: 'fresh', renewedBy: 'next' }), seen)).toBe(false);
  });
});

describe('the step that follows', () => {
  it('is the build after a finished plan, and the check after a build that changed something', () => {
    const plan = { storage: 'repo' as const, name: 'plans/PAY-1.md', date: '2026-10-13', text: '# Plan', waiting: null };
    expect(nextStep(an({ mode: 'plan', plan }))).toEqual({ mode: 'implement', label: 'Implement it' });
    expect(nextStep(an({ mode: 'plan', state: 'needs-you', plan }))).toEqual({ mode: 'implement', label: 'Implement it' });
    // A Plan that wrote no plan leaves nothing to build from: the next step is the plan itself (#709).
    expect(nextStep(an({ mode: 'plan', state: 'needs-you' }))).toEqual({ mode: 'plan', label: 'Write the plan' });
    expect(nextStep(an({ mode: 'plan', plan: null }))).toEqual({ mode: 'plan', label: 'Write the plan' });
    expect(nextStep(an({ mode: 'implement', branch: branch() }))).toEqual({ mode: 'verify', label: 'Verify it' });
    expect(nextStep(an({ mode: 'implement', branch: branch({ files: [], commits: [{ at: '', commit: null }] }) }))).toEqual({ mode: 'verify', label: 'Verify it' });
  });

  it('is nothing while the run goes on, waits on its own question, failed, changed nothing, or was a rule fix', () => {
    expect(nextStep(an({ mode: 'plan', state: 'working' }))).toBeNull();
    expect(nextStep(an({ mode: 'plan', state: 'needs-you', ask: { question: '?', options: [], at: '' } }))).toBeNull();
    expect(nextStep(an({ mode: 'plan', state: 'failed', stop: { reason: 'time', message: 'x', fix: 'y' } }))).toBeNull();
    expect(nextStep(an({ mode: 'implement', branch: branch({ files: [] }) }))).toBeNull();
    expect(nextStep(an({ mode: 'plan', rules: [{ standard: 's', rule: 'r', name: 'R' }] as Assignment['rules'] }))).toBeNull();
    expect(nextStep(an({ mode: 'verify' }))).toBeNull();
    expect(nextStep(an({ mode: 'investigate' }))).toBeNull();
  });
});

describe('the sample', () => {
  const ready = async (delay = 0) => {
    const s = sampleQueue(undefined, { delay });
    await s.ready;
    return s.queue;
  };
  /** Waits until the assignment has stopped running, on the sample's own timer. */
  const settled = async (queue: Awaited<ReturnType<typeof ready>>, id: string) => {
    for (let i = 0; i < 200; i++) {
      const a = queue.get(id);
      if (a.state !== 'queued' && a.state !== 'working') return a;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`${id} never settled`);
  };

  it('seeds one assignment a state the drawer shows', async () => {
    const queue = await ready();
    const list = await queue.list('card-payments');
    const by = new Map(list.assignments.map((a) => [a.id, a]));
    expect(by.get(SAMPLE_IDS.working)).toMatchObject({ state: 'working', mode: 'investigate', live: expect.any(String) });
    expect(by.get(SAMPLE_IDS.ask)).toMatchObject({ state: 'needs-you', mode: 'implement', ask: { question: expect.any(String), options: expect.any(Array) }, consent: { at: expect.any(String) } });
    expect(by.get(SAMPLE_IDS.plan)).toMatchObject({ state: 'done', mode: 'plan', plan: { storage: 'repo', name: 'plans/PAY-101.md', text: expect.stringContaining('# Plan for PAY-101') }, summary: { outcome: 'done' } });
    expect(by.get(SAMPLE_IDS.built)).toMatchObject({ state: 'done', mode: 'implement', branch: { name: 'toil/PAY-104', remote: SAMPLE_REMOTE, commits: [] } });
    expect(by.get(SAMPLE_IDS.proposals)).toMatchObject({ state: 'needs-you', mode: 'refine', withPlan: false, proposals: [expect.objectContaining({ status: 'pending' })] });
    expect(by.get(SAMPLE_IDS.askPlan)).toMatchObject({ state: 'done', mode: 'plan', item: 'corp-jira:PAY-103', proposals: [] });
    expect(by.get(SAMPLE_IDS.builtPlan)).toMatchObject({ state: 'done', mode: 'plan', item: 'corp-jira:PAY-104', proposals: [] });
    expect(by.get(SAMPLE_IDS.failed)).toMatchObject({ state: 'failed', mode: 'implement' });
    // Renewing the build that ran out of time queues it again, waiting for the person's Start: a step that runs code needs its own yes.
    expect(await queue.renew(SAMPLE_IDS.failed)).toMatchObject({ state: 'queued', waiting: 'start', mode: 'implement', renews: SAMPLE_IDS.failed });
    // Its agent settings are as a person would have left them, with the sandbox on; they can't be saved.
    expect(list.task).toMatchObject({ sandbox: true, storage: 'repo', planStorage: null, instructions: expect.stringContaining('npm run build') });
    expect(Object.keys(fixtureAssignments())).not.toEqual(expect.arrayContaining(['saveTask']));
    // Only an agent with a sandbox can implement or verify.
    expect(list.adapters.filter((a) => !a.implement).map((a) => a.name)).toEqual(['codex']);
  });

  it('refuses a build with no yes for this run, and one where the sandbox was never turned on', async () => {
    const queue = await ready();
    const request = { toilProject: 'card-payments', item: 'corp-jira:PAY-107', mode: 'implement', adapter: 'codex' } as const;
    await expect(queue.assign(request)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/each run needs your yes first/) });
    await expect(queue.assign({ ...request, consent: false })).rejects.toMatchObject({ status: 409 });
    // settlement's sample has no repository and no sandbox, so nothing there builds whatever was agreed.
    await expect(queue.assign({ toilProject: 'settlement', item: 'corp-ado:2304', mode: 'implement', adapter: 'codex', consent: true })).rejects.toMatchObject({ message: expect.any(String) });
    expect((await queue.list('card-payments')).assignments.filter((a) => a.id.startsWith('sample-new-'))).toEqual([]);
  });

  it('says before a build what it found: no plan yet, with the way to one', async () => {
    const queue = await ready();
    const found = await queue.findings({ toilProject: 'card-payments', item: 'corp-jira:PAY-107', mode: 'implement' });
    expect(found.filter((f) => f.kind === 'no-plan')).toEqual([{ kind: 'no-plan', level: 'warn', text: expect.stringContaining('PAY-107 has no plan yet'), fix: 'Plan it first, or start anyway.' }]);
    // PAY-101 has a plan (the seeded one), so a build of it is told nothing of the kind.
    expect((await queue.findings({ toilProject: 'card-payments', item: 'corp-jira:PAY-101', mode: 'implement' })).some((f) => f.kind === 'no-plan')).toBe(false);
    // PAY-103 waits on PAY-102, which is still to do.
    expect((await queue.findings({ toilProject: 'card-payments', item: 'corp-jira:PAY-103', mode: 'plan' })).map((f) => f.kind)).toContain('blocked');
  });

  it('runs a build with a yes: says what it is doing as it goes, then leaves a branch, a diff and a summary, and a check after it', async () => {
    const queue = await ready();
    const events: AssignmentEvent[] = [];
    queue.subscribe((e) => events.push(e));
    const a = await queue.assign({ toilProject: 'card-payments', item: 'corp-jira:PAY-107', mode: 'implement', adapter: 'codex', consent: true });
    expect(a.consent).toEqual({ at: expect.any(String) });
    const done = await settled(queue, a.id);
    expect(done).toMatchObject({ state: 'done', live: null, branch: { name: 'toil/PAY-107', files: expect.any(Array), remote: SAMPLE_REMOTE }, summary: { outcome: 'done', toCheck: expect.any(Array) }, worktree: { branch: 'toil/PAY-107', repo: 'payments-core' } });
    expect(done.branch!.files.length).toBeGreaterThan(0);
    // Each thing it said it was doing went out as a line event, which no later listener is replayed.
    const lines = events.filter((e) => e.id === a.id && e.kind === 'line');
    expect(lines.filter((e) => e.line?.entry.title.startsWith('Now: ')).length).toBeGreaterThanOrEqual(3);
    expect(queue.since(0).some((e) => e.kind === 'line')).toBe(false);
    const check = await queue.assign({ toilProject: 'card-payments', item: 'corp-jira:PAY-107', mode: 'verify', adapter: 'codex', consent: true });
    expect((await settled(queue, check.id)).summary).toMatchObject({ outcome: expect.any(String), toCheck: expect.arrayContaining([expect.any(String)]) });
  });

  it('writes a plan, kept where the toil project keeps plans, and with nothing to apply: it is planned (#709)', async () => {
    const queue = await ready();
    const a = await queue.assign({ toilProject: 'card-payments', item: 'corp-jira:PAY-107', mode: 'plan', adapter: 'claude' });
    const done = await settled(queue, a.id);
    expect(done.plan).toMatchObject({ storage: 'repo', name: 'plans/PAY-107.md', text: expect.stringContaining('PAY-107') });
    expect(done.summary).toMatchObject({ outcome: 'done' });
    expect(done).toMatchObject({ state: 'done', proposals: [], questions: [] });
    // The plan talks about the card-payments gateway's own code, never a placeholder question.
    expect(done.plan!.text).toMatch(/src\//);
    // A build of the same item now finds its plan.
    expect((await queue.findings({ toilProject: 'card-payments', item: 'corp-jira:PAY-107', mode: 'implement' })).some((f) => f.kind === 'no-plan')).toBe(false);
  });

  it('plans PAY-102 without rewriting it: a rewrite of the item is Refine\'s, never a Plan\'s', async () => {
    const queue = await ready();
    const a = await queue.assign({ toilProject: 'card-payments', item: 'corp-jira:PAY-102', mode: 'plan', adapter: 'claude' });
    const done = await settled(queue, a.id);
    expect(done.state).toBe('done');
    expect(done.proposals).toEqual([]);
    expect(done.questions).toEqual([]);
  });

  it("talks about each sample Toil project's own code: a shop's folders for sample-team, files named for the item (#709)", () => {
    const wishlist = { id: 'gh:imagile/shop#9', title: 'Wishlist for guests', source: { area: 'github', key: '#9' } } as unknown as WorkItem;
    expect(sampleFiles('sample-team', wishlist)).toEqual({ code: 'src/wishlist/wishlist-guests.ts', test: 'test/wishlist/wishlist-guests.test.ts' });
    expect(sampleFiles('sample-team', { title: 'Gift receipts for orders with a gift message' }).code).toMatch(/^src\/orders\//);
    expect(sampleFiles('card-payments', { title: 'Refund rounding is off by a cent' }).code).toBe('src/gateway/refund.ts');
    const plan = samplePlanText(wishlist, 'sample-team');
    expect(plan).toContain('src/wishlist/wishlist-guests.ts');
    expect(plan).not.toMatch(/gateway|card/);
    expect(refineQuestions(wishlist, [], 'sample-team')[1]!.source).toBe('shop/src/wishlist');
    expect(JSON.stringify(refineQuestions(wishlist, [], 'sample-team'))).not.toMatch(/card|payment/i);
    const b = sampleBranch('sample-team', 'shop', wishlist);
    expect(b.files.map((f) => f.path)).toEqual(['src/wishlist/wishlist-guests.ts', 'test/wishlist/wishlist-guests.test.ts']);
    expect(b.diff).not.toMatch(/refund/);
  });

  it('takes an answer to the seeded question and runs the same assignment again with it', async () => {
    const queue = await ready();
    expect(() => queue.answer(SAMPLE_IDS.ask, '  ')).toThrow();
    const after = queue.answer(SAMPLE_IDS.ask, 'Fail straight away');
    expect(after).toMatchObject({ id: SAMPLE_IDS.ask, ask: null, answered: [{ answer: { text: 'Fail straight away' } }] });
    expect(['queued', 'working']).toContain(after.state);
    const done = await settled(queue, SAMPLE_IDS.ask);
    expect(done).toMatchObject({ state: 'done', runs: 2, branch: { name: 'toil/PAY-103' } });
  });

  it('commits, then pushes, then keeps a plan privately, each in memory only', async () => {
    const queue = await ready();
    await expect(queue.push(SAMPLE_IDS.built)).rejects.toMatchObject({ status: 409 });
    const committed = await queue.commit(SAMPLE_IDS.built);
    expect(committed.branch).toMatchObject({ files: [], diff: null, commits: [{ at: expect.any(String) }], pushed: null });
    await expect(queue.commit(SAMPLE_IDS.built)).rejects.toMatchObject({ status: 409 });
    expect((await queue.push(SAMPLE_IDS.built)).branch!.pushed).toEqual({ at: expect.any(String), remote: SAMPLE_REMOTE });
    const kept = await queue.keepPlan(SAMPLE_IDS.plan);
    expect(kept.plan).toMatchObject({ storage: 'private', name: expect.stringMatching(/^plan-\d{4}-\d\d-\d\d\.md$/), waiting: null });
  });
});
