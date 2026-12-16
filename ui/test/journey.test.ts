// Four steps, one strip, and a next action that never offers to do twice what was done once.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runWords, stepFindings } from '../src/assign/checks.ts';
import { STAND_MARK, clock, journey, reviewUrl, standCount, standOf, stepStateText } from '../src/assign/journey.ts';
import { branchWaits, groupOf } from '../src/assign/sidebar.tsx';
import { pickedStep, stepNote } from '../src/assign/views.tsx';
import type { Assignment, Branch, Plan } from '../src/assign/model.ts';
import { SAMPLE_REMOTE, sampleQueue } from '../src/fixtures/assignments.ts';
import type { WorkItem } from '../src/toil.ts';

/**
 * Where an item stands on Refine, Plan, Implement and Verify (#709, src/assign/journey.ts): one state a step, the one
 * next action, the runs no step stands on; the findings that stop a person doing the same work twice; and the sample's
 * Verify, which ends with the branch it checked, as the real runner's does.
 */

const ITEM = 'corp-jira:PAY-1';
const NOW = '2026-10-13T09:00:00.000Z';
const plan: Plan = { storage: 'repo', name: 'plans/PAY-1.md', date: '2026-10-13', text: '# Plan', waiting: null };
const base = { toilProject: 'p', item: ITEM, itemTitle: 'One', adapter: 'codex', state: 'done', waiting: null, repo: 'payments-core', startedAt: null, stop: null, report: null, proposals: [], questions: [], usage: null, startedOn: null, branch: null } as unknown as Assignment;
let n = 0;
const run = (over: Partial<Assignment> & Pick<Assignment, 'mode'>, minute: number): Assignment => ({ ...base, id: `r${++n}`, createdAt: `2026-10-13T08:${String(minute).padStart(2, '0')}:00.000Z`, endedAt: `2026-10-13T08:${String(minute + 1).padStart(2, '0')}:00.000Z`, ...over });
const branch = (over: Partial<Branch> = {}): Branch => ({ name: 'toil/PAY-1', repo: 'payments-core', folder: '/w', onBranch: true, files: [{ path: 'a.ts', status: 'modified' }], diff: 'diff', hidden: [], cut: false, commits: [], pushed: null, remote: SAMPLE_REMOTE, ...over });
const states = (runs: Assignment[]) => journey(runs, ITEM).steps.map((s) => s.state);
const pending = (id = 'rw') => ({ id, from: 'agent', item: ITEM, title: 'Rewrite PAY-1', reason: '', command: 'jira issue update', input: { fields: { description: 'x' } }, note: null, status: 'pending', diff: [{ field: 'Description', before: '', after: 'x' }] }) as unknown as Assignment['proposals'][number];

describe('where an item stands', () => {
  it('reads every step as not started where nothing ran, and leads with Refine', () => {
    const j = journey([], ITEM);
    expect(j.steps.map((s) => [s.step, s.state])).toEqual([['refine', 'not-started'], ['plan', 'not-started'], ['implement', 'not-started'], ['verify', 'not-started']]);
    expect(stepStateText(j.steps[0]!, NOW)).toBe('Not started');
    expect(j.next).toEqual({ kind: 'start', mode: 'refine', label: 'Refine it', after: null });
    expect(j.earlier).toEqual([]);
  });

  it('marks Plan done by a Refine that wrote the plan, and offers Implement next', () => {
    const c = run({ mode: 'refine', withPlan: true, plan }, 5);
    const j = journey([c], ITEM);
    expect(states([c])).toEqual(['done', 'done', 'not-started', 'not-started']);
    expect(j.steps[1]).toMatchObject({ byRefine: true, run: { id: c.id } });
    expect(stepStateText(j.steps[1]!, NOW)).toBe('Done by Refine 08:06');
    expect(j.next).toMatchObject({ kind: 'start', mode: 'implement', label: 'Implement it', after: { id: c.id } });
  });

  it("opens what waits on the person first: Refine's questions, then its rewrite", () => {
    const asking = run({ mode: 'refine', state: 'needs-you', interview: { questions: [], at: '' } as unknown as Assignment['interview'] }, 5);
    expect(journey([asking], ITEM).next).toMatchObject({ kind: 'open', run: { id: asking.id }, label: 'Answer the questions' });
    const rewrite = run({ mode: 'refine', state: 'needs-you', proposals: [pending()] }, 6);
    expect(journey([rewrite], ITEM).next).toMatchObject({ kind: 'open', label: 'Review the rewrite' });
  });

  it("never lets the tracker's request to start hide a step that finished, and starts it where nothing else did", () => {
    const asked = run({ mode: 'plan', state: 'queued', waiting: 'start', adapter: null }, 9);
    expect(states([asked])).toEqual(['not-started', 'waiting-start', 'not-started', 'not-started']);
    const done = run({ mode: 'plan', plan }, 5);
    expect(journey([asked, done], ITEM).steps[1]!.run!.id).toBe(done.id);
    expect(journey([asked, done], ITEM).earlier.map((a) => a.id)).toEqual([asked.id]);
    // A Refine the tracker asked for, with nothing else run: its Start is the press.
    const refine = run({ mode: 'refine', state: 'queued', waiting: 'start', adapter: null }, 3);
    expect(journey([refine], ITEM).next).toMatchObject({ kind: 'open', run: { id: refine.id }, label: 'Start it' });
  });

  it('offers the plan, not Implement, after a Plan that wrote none, and tries a failed step again', () => {
    expect(journey([run({ mode: 'plan', plan: null }, 5)], ITEM).next).toMatchObject({ kind: 'start', mode: 'plan', label: 'Write the plan' });
    const failed = run({ mode: 'implement', state: 'failed', stop: { reason: 'time', message: 'It ran out of time.', fix: null } }, 8);
    expect(journey([run({ mode: 'plan', plan }, 5), failed], ITEM).next).toMatchObject({ kind: 'start', mode: 'implement', label: 'Try Implement again' });
    // A run a person took off the queue is history: the step stands where it stood before.
    const cancelled = run({ mode: 'implement', state: 'failed', stop: { reason: 'cancelled', message: '', fix: null } }, 9);
    expect(states([run({ mode: 'plan', plan }, 5), cancelled])).toEqual(['not-started', 'done', 'not-started', 'not-started']);
  });

  it('reads Verify as not started again once Implement ran after it', () => {
    const i1 = run({ mode: 'implement', branch: branch() }, 10);
    const v = run({ mode: 'verify', branch: branch() }, 12);
    const i2 = run({ mode: 'implement', branch: branch() }, 14);
    const j = journey([i1, v, i2], ITEM);
    expect(j.steps.map((s) => s.state)).toEqual(['not-started', 'not-started', 'done', 'not-started']);
    expect(j.earlier.map((a) => a.id).sort()).toEqual([i1.id, v.id].sort());
    expect(j.next).toMatchObject({ kind: 'start', mode: 'verify', label: 'Verify it' });
  });

  it('ends Verify on the branch: commit, then push, then a code review on the host', () => {
    const i = run({ mode: 'implement', branch: branch() }, 10);
    const at = (b: Branch) => journey([i, run({ mode: 'verify', branch: b }, 12)], ITEM).next;
    expect(at(branch())).toMatchObject({ kind: 'open', label: 'Commit the change' });
    expect(at(branch({ files: [], commits: [{ at: '', commit: null }] }))).toMatchObject({ kind: 'open', label: 'Push the branch' });
    expect(at(branch({ files: [], commits: [{ at: '', commit: null }], pushed: { at: NOW, remote: SAMPLE_REMOTE } }))).toMatchObject({ kind: 'review', branch: 'toil/PAY-1', url: 'https://bitbucket.imagile.dev/projects/PAY/repos/payments-core/pull-requests?create&sourceBranch=refs%2Fheads%2Ftoil%2FPAY-1' });
  });

  it('keeps investigations and renewed runs as earlier runs', () => {
    const inv = run({ mode: 'investigate' }, 1);
    const old = run({ mode: 'refine', renewedBy: 'x' }, 2);
    expect(journey([inv, old], ITEM).earlier.map((a) => a.id)).toEqual([old.id, inv.id]);
  });
});

describe('where an item stands, for the Backlog and the start screen (#709)', () => {
  it('reads Refine on an item that reads Ready and nobody refined as not needed, apart from not started, and leads with Plan', () => {
    const j = journey([], ITEM, { ready: true });
    expect(j.steps[0]!.state).toBe('not-needed');
    expect(stepStateText(j.steps[0]!, NOW)).toBe('Not needed');
    expect(stepStateText(journey([], ITEM).steps[0]!, NOW)).toBe('Not started');
    expect(j.next).toMatchObject({ kind: 'start', mode: 'plan', label: 'Plan it' });
    // A Refine that did run on it is still its own step.
    expect(journey([run({ mode: 'refine', withPlan: true, plan }, 5)], ITEM, { ready: true }).steps[0]!.state).toBe('done');
  });

  it('says a newer run of an earlier step waits, and names it as the next action, while a later step is done', () => {
    const p1 = run({ mode: 'plan', plan }, 5);
    const i = run({ mode: 'implement', branch: branch({ files: [] }) }, 8);
    const p2 = run({ mode: 'plan', plan, state: 'needs-you' }, 11);
    const j = journey([p1, i, p2], ITEM);
    expect(j.steps[1]).toMatchObject({ state: 'needs-you', newer: true, run: { id: p2.id } });
    expect(stepStateText(j.steps[1]!, NOW)).toBe('A newer plan waits');
    expect(j.next).toMatchObject({ kind: 'open', run: { id: p2.id }, label: 'Open the newer plan' });
  });

  it('names the press a next action opens the drawer on: commit, push, apply', () => {
    const i = run({ mode: 'implement', branch: branch() }, 10);
    expect(journey([i, run({ mode: 'verify', branch: branch() }, 12)], ITEM).next).toMatchObject({ label: 'Commit the change', press: 'commit' });
    expect(journey([i, run({ mode: 'verify', branch: branch({ files: [], commits: [{ at: '', commit: null }] }) }, 12)], ITEM).next).toMatchObject({ label: 'Push the branch', press: 'push' });
    expect(journey([run({ mode: 'refine', state: 'needs-you', proposals: [pending()] }, 6)], ITEM).next).toMatchObject({ label: 'Review the rewrite', press: 'apply' });
  });

  it('says where an item stands in words for its row and the Ready line, never by an id', () => {
    const stand = (runs: Assignment[]) => standOf(journey(runs, ITEM, { ready: true }));
    expect(stand([])).toBeNull();
    expect(stand([run({ mode: 'plan', plan }, 5)])).toMatchObject({ kind: 'planned' });
    const i = run({ mode: 'implement', branch: branch() }, 10);
    expect(stand([i])).toMatchObject({ kind: 'built' });
    const verified = stand([i, run({ mode: 'verify', branch: branch() }, 12)])!;
    expect(verified.kind).toBe('to-commit');
    expect(STAND_MARK[verified.kind]).toBe('Verified · change to commit');
    expect(stand([i, run({ mode: 'verify', branch: branch({ files: [], commits: [{ at: '', commit: null }] }) }, 12)])).toMatchObject({ kind: 'to-push' });
    expect(stand([run({ mode: 'plan', state: 'needs-you', proposals: [pending()] }, 5)])).toMatchObject({ kind: 'rewrite' });
    expect([standCount('planned', 2), standCount('to-commit', 1), standCount('pushed', 1)]).toEqual(['2 planned', '1 change to commit', '1 pushed']);
  });

  it("puts a verified change to commit or a branch to push under the AI agents panel's Needs you", () => {
    const i = run({ mode: 'implement', branch: branch() }, 10);
    const v = run({ mode: 'verify', branch: branch() }, 12);
    expect(branchWaits(v)).toBe('commit');
    expect(groupOf(v, [i, v])).toBe('needs-you');
    const pushNext = run({ mode: 'verify', branch: branch({ files: [], commits: [{ at: '', commit: null }] }) }, 13);
    expect(branchWaits(pushNext)).toBe('push');
    expect(groupOf(pushNext, [i, pushNext])).toBe('needs-you');
    const pushed = run({ mode: 'verify', branch: branch({ files: [], commits: [{ at: '', commit: null }], pushed: { at: NOW, remote: SAMPLE_REMOTE } }) }, 14);
    expect(branchWaits(pushed)).toBeNull();
    expect(groupOf(pushed, [i, pushed])).not.toBe('needs-you');
    // An older Verify a newer one replaced is history.
    expect(groupOf(v, [i, v, pushed])).not.toBe('needs-you');
  });

  it('opens the start screen on the next unfinished step, with each step saying where it stands', () => {
    expect(pickedStep(journey([], ITEM))).toBe('refine');
    expect(pickedStep(journey([], ITEM, { ready: true }))).toBe('plan');
    const waits = journey([run({ mode: 'plan', plan, state: 'needs-you', proposals: [pending()] }, 5)], ITEM);
    expect(pickedStep(waits)).toBe('plan');
    expect(stepNote(waits, 'plan', NOW)).toBe('A plan waits for you');
    const i = run({ mode: 'implement', branch: branch() }, 10);
    const verified = journey([i, run({ mode: 'verify', branch: branch() }, 12)], ITEM);
    expect(pickedStep(verified)).toBe('verify');
    expect(stepNote(journey([], ITEM, { ready: true }), 'refine', NOW)).toBe('Not needed: it reads Ready');
  });
});

describe('the address that opens a code review', () => {
  it('is the host’s own form for a pushed branch, where the address says which host it is', () => {
    expect(reviewUrl('https://github.com/imagile-dev/toil-sandbox.git', 'toil/PAY-1')).toBe('https://github.com/imagile-dev/toil-sandbox/compare/toil/PAY-1?expand=1');
    expect(reviewUrl('https://gitlab.com/imagile/pay.git', 'toil/PAY-1')).toBe('https://gitlab.com/imagile/pay/-/merge_requests/new?merge_request%5Bsource_branch%5D=toil%2FPAY-1');
    expect(reviewUrl('https://bitbucket.org/imagile/pay.git', 'toil/PAY-1')).toBe('https://bitbucket.org/imagile/pay/pull-requests/new?source=toil%2FPAY-1');
    expect(reviewUrl('https://ado.imagile.dev/tfs/Main/Pay/_git/pay', 'toil/PAY-1')).toBe('https://ado.imagile.dev/tfs/Main/Pay/_git/pay/pullrequestcreate?sourceRef=toil%2FPAY-1');
    // Any other host, or an address that isn't https: the screen says how instead.
    expect(reviewUrl('https://git.imagile.dev/pay/payments-core.git', 'toil/PAY-1')).toBeNull();
    expect(reviewUrl('ssh://git@bitbucket.imagile.dev:7999/pay/payments-core.git', 'toil/PAY-1')).toBeNull();
  });

  it('says a time by the clock on the same day, and by the date on another', () => {
    expect(clock('2026-10-13T08:09:00.000Z', NOW)).toBe('08:09');
    expect(clock('2026-10-12T08:09:00.000Z', NOW)).toBe('12 Oct');
  });
});

describe('the checks against doing the same work twice', () => {
  const item = { id: ITEM, title: 'One', source: { key: 'PAY-1', area: 'jira' } } as unknown as WorkItem;
  const kinds = (mode: Assignment['mode'], runs: Assignment[], withPlan?: boolean) => stepFindings({ item, mode, runs, now: NOW, ...(withPlan !== undefined ? { withPlan } : {}) });

  it('says a new Refine replaces one that still waits, and offers to take off a queued Plan a planning Refine makes needless', () => {
    const waiting = run({ mode: 'refine', state: 'needs-you', proposals: [pending()] }, 5);
    expect(kinds('refine', [waiting])).toEqual([expect.objectContaining({ kind: 'replaces', level: 'warn', run: waiting.id, text: 'This replaces the Refine from 08:05, which is waiting with a rewrite to apply: starting this one takes it off.' })]);
    const queued = run({ mode: 'plan', state: 'queued', waiting: 'start', adapter: null }, 6);
    expect(kinds('refine', [queued], true)).toEqual([expect.objectContaining({ kind: 'planned', run: queued.id })]);
    expect(kinds('refine', [queued], false)).toEqual([]);
  });

  it('says a plan was already written by Refine before another Plan', () => {
    const c = run({ mode: 'refine', withPlan: true, plan }, 5);
    expect(kinds('plan', [c]).map((f) => f.text)).toEqual(['A plan was already written by Refine 08:06.']);
  });

  it('says, before Implement, that the rewrite is not applied, and names a finished Implement and its uncommitted branch', () => {
    const c = run({ mode: 'refine', state: 'needs-you', proposals: [pending()] }, 5);
    const i = run({ mode: 'implement', branch: branch({ files: [{ path: 'a.ts', status: 'modified' }, { path: 'b.ts', status: 'added' }] }) }, 10);
    const found = kinds('implement', [i, c]);
    expect(found.map((f) => [f.kind, f.level])).toEqual([['unapplied', 'warn'], ['uncommitted', 'warn']]);
    expect(found[0]!.text).toBe("The rewrite isn't applied to the item yet: apply it first, or implement from the plan anyway.");
    expect(found[1]!.text).toBe('Implement finished 08:11 and left 2 changed files on toil/PAY-1, not committed. Another Implement works in the same folder, on top of them.');
  });

  it('names another run by its step, and one that waits for Start as such', () => {
    expect(runWords({ mode: 'verify', adapter: 'codex', state: 'queued', waiting: 'start' })).toBe('Verify with Codex (waiting for Start)');
    expect(runWords({ mode: 'implement', adapter: 'codex', state: 'working', waiting: null })).toBe('Implement with Codex (working)');
  });
});

describe('the sample queue across the steps', () => {
  const ready = async () => {
    const s = sampleQueue(undefined, { delay: 0 });
    await s.ready;
    return s.queue;
  };
  const settled = async (queue: Awaited<ReturnType<typeof ready>>, id: string) => {
    for (let i = 0; i < 400; i++) {
      const a = queue.get(id);
      if (a.state !== 'queued' && a.state !== 'working') return a;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`${id} never settled`);
  };
  const at = { toilProject: 'card-payments', item: 'corp-jira:PAY-107', adapter: 'codex' as const };

  it("ends Verify with Implement's branch, as the real runner does", async () => {
    const queue = await ready();
    const built = await settled(queue, (await queue.assign({ ...at, mode: 'implement', consent: true })).id);
    const checked = await settled(queue, (await queue.assign({ ...at, mode: 'verify', consent: true })).id);
    expect(checked.branch).toMatchObject({ name: built.branch!.name, folder: built.branch!.folder, files: built.branch!.files, remote: SAMPLE_REMOTE });
    // Committing from Verify's drawer is true of Implement's too: one folder, one branch.
    await queue.commit(checked.id);
    expect(queue.get(built.id).branch).toMatchObject({ files: [], commits: [expect.any(Object)] });
  });

  it('replaces a Refine that still waits when a new one starts, and says so in its history', async () => {
    const queue = await ready();
    const first = await settled(queue, (await queue.assign({ ...at, mode: 'refine' })).id);
    expect(first.state).toBe('needs-you');
    expect((await queue.findings({ toilProject: 'card-payments', item: at.item, mode: 'refine' })).map((f) => f.kind)).toContain('replaces');
    const second = await queue.assign({ ...at, mode: 'refine' });
    const before = queue.get(first.id);
    expect(before.state).toBe('done');
    expect(before.transcript.at(-1)!.title).toBe(`Replaced by a newer Refine, ${second.id}.`);
  });

  it('closes a Refine that waits only on its leftover questions once Implement takes its plan up', async () => {
    const queue = await ready();
    // The first run asks; answers that leave the scope unknown give a rewrite and a plan, with a question left over.
    const asked = await settled(queue, (await queue.assign({ ...at, mode: 'refine' })).id);
    queue.interview(asked.id, [{ kind: 'accept' }, { kind: 'accept' }, { kind: 'unknown' }]);
    const p = await settled(queue, asked.id);
    expect(p.questions.length).toBeGreaterThan(0);
    for (const x of p.proposals) queue.dismiss(p.id, x.id);
    expect(queue.get(p.id).state).toBe('needs-you');
    await queue.assign({ ...at, mode: 'implement', consent: true });
    expect(queue.get(p.id).state).toBe('done');
  });
});

describe('the start dialog over a drawer', () => {
  // A dialog a drawer opens sits in front of it at every width: the item and agent drawers, and the AI agents panel.
  const z = (file: string, selector: string) => {
    const css = readFileSync(join(import.meta.dirname, '..', 'src', file), 'utf8');
    const rule = css.slice(css.indexOf(selector));
    return Number(/z-index:\s*(\d+)/.exec(rule.slice(0, rule.indexOf('}')))![1]);
  };

  it('is above every drawer', () => {
    const dialog = z('feedback.css', '.feedback-overlay {');
    expect(dialog).toBeGreaterThan(z('components/briefing.css', '.toil-project-shell:not([data-wide-sidebar]) .item-drawer {'));
    expect(dialog).toBeGreaterThan(z('views/toil-project-shell.css', '.drawer-overlay {'));
    expect(dialog).toBeGreaterThan(z('components/palette.css', '.palette-overlay {'));
  });
});

describe('a step left waiting behind the build', () => {
  it('keeps its tile on Needs you, and the next action is what follows the build', () => {
    const c = run({ mode: 'refine', state: 'needs-you', withPlan: true, plan, proposals: [pending()] }, 5);
    const i = run({ mode: 'implement', branch: branch() }, 10);
    const j = journey([c, i], ITEM);
    expect(j.steps.map((s) => s.state)).toEqual(['needs-you', 'done', 'done', 'not-started']);
    expect(j.next).toMatchObject({ kind: 'start', mode: 'verify' });
    // Before anything is built, the rewrite still leads.
    expect(journey([c], ITEM).next).toMatchObject({ kind: 'open', label: 'Review the rewrite' });
  });
});
