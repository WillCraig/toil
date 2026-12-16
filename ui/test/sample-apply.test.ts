import { afterEach, describe, expect, it } from 'vitest';
import { sampleQueue } from '../src/fixtures/assignments.ts';
import { fixtureExecute } from '../src/fixtures/execute.ts';
import { fixtureStandards } from '../src/fixtures/standards.ts';
import { resetSampleWrites, SAMPLE_WRITE_NOTE } from '../src/fixtures/sample-writes.ts';
import { TOIL_PROJECTS } from '../src/fixtures/toil-projects.ts';
import { loadToilProject } from '../src/load.ts';
import { readinessAll, readReadiness, withRules } from '../src/model/readiness.ts';
import { readingOf } from '../src/rules.ts';
import type { AssignmentQueue } from '../src/assign/queue.ts';

/**
 * The sample plays Apply (#709's follow-up): a proposal's write is kept and laid over the item as the sample last read
 * it, so the item, its Ready check and its ticket rules read the rewrite; and every sample Toil project, sample-team's
 * included, can be sent to an agent.
 */

afterEach(() => resetSampleWrites());

const ready = async () => {
  const s = sampleQueue(undefined, { delay: 0 });
  await s.ready;
  return s.queue;
};
const settled = async (queue: AssignmentQueue, id: string) => {
  for (let i = 0; i < 400; i++) {
    const a = queue.get(id);
    if (a.state !== 'queued' && a.state !== 'working') return a;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`${id} never settled`);
};
const PAY107 = 'corp-jira:PAY-107';

/** Refines PAY-107 to its rewrite: the interview, answers that leave no gap, and the run they start. */
async function refined(queue: AssignmentQueue) {
  const first = await queue.assign({ toilProject: 'card-payments', item: PAY107, mode: 'refine', adapter: 'codex' });
  const asked = await settled(queue, first.id);
  expect(asked.interview?.questions.length).toBe(3);
  queue.interview(asked.id, [
    { kind: 'edit', text: 'A customer paying by card at checkout, so that a passing decline does not lose the sale' },
    { kind: 'edit', text: 'The payment goes through once, and the customer sees a receipt' },
    { kind: 'edit', text: 'Retries for saved cards' },
  ]);
  const done = await settled(queue, asked.id);
  const rewrite = done.proposals.find((p) => p.id.endsWith(':refine'));
  expect(rewrite?.status).toBe('pending');
  return { a: done, rewrite: rewrite! };
}

describe('the sample plays Apply', () => {
  it('keeps the rewrite and lays it over the item, so the item and its Ready check read it', async () => {
    const queue = await ready();
    const { a, rewrite } = await refined(queue);
    const before = (await loadToilProject(fixtureExecute().execute, 'card-payments')).items.find((i) => i.id === PAY107)!;
    const after = await queue.apply(a.id, rewrite.id);
    const applied = after.proposals.find((p) => p.id === rewrite.id)!;
    expect(applied).toMatchObject({ status: 'applied', outcome: { ok: true } });

    const items = (await loadToilProject(fixtureExecute().execute, 'card-payments')).items;
    const item = items.find((i) => i.id === PAY107)!;
    expect(item.body?.content).toBe(rewrite.input!.description);
    expect(item.body?.content).not.toBe(before.body?.content);
    // The rewrite's own rules check judged this same text, so its verdicts hold on the applied item, and it reads Ready.
    const view = await fixtureStandards().read('card-payments');
    expect(view.verdicts[PAY107]?.map((v) => [v.rule, v.verdict])).toEqual(a.rulesCheck!.verdicts.map((v) => [v.rule, v.verdict]));
    const file = TOIL_PROJECTS.find((d) => d.name === 'card-payments');
    const r = readinessAll(items, withRules(readReadiness(file), readingOf(view)))[items.indexOf(item)]!;
    expect(r.rows.filter((x) => x.state !== 'pass' && x.state !== 'na').map((x) => x.label)).toEqual([]);
    expect(r.verdict).toBe('ready');
  });

  it('answers the write as a sample write, says nothing left this computer, and changes nothing until then', async () => {
    const { execute } = fixtureExecute();
    const input = { toilProject: 'card-payments', key: 'PAY-107', description: 'As a customer, I want this.' };
    const searchBefore = (await loadToilProject(execute, 'card-payments')).items.find((i) => i.id === PAY107)!.body?.content;
    expect(searchBefore).not.toBe('As a customer, I want this.');
    // A read is never a write.
    expect((await execute('jira issue update', input, { readOnly: true, caller: 'toil-ui' })).ok).toBe(false);
    const done = await execute('jira issue update', { ...input, allowWrite: true }, { caller: 'toil-ui' });
    expect(done).toMatchObject({ ok: true, data: { updated: 'PAY-107' }, meta: { warnings: [{ code: 'SAMPLE_WRITE', message: SAMPLE_WRITE_NOTE }] } });
    expect((await loadToilProject(fixtureExecute().execute, 'card-payments')).items.find((i) => i.id === PAY107)!.body?.content).toBe('As a customer, I want this.');
    // Another Toil project's search is left as it was.
    expect((await loadToilProject(fixtureExecute().execute, 'sample-team')).items.length).toBeGreaterThan(0);
  });

  it('reads the ticket rules on the rewritten item as not judged yet unless its own check judged that text', async () => {
    const rules = fixtureStandards();
    const seeded = (await rules.read('card-payments')).verdicts;
    const judgedId = Object.keys(seeded)[0]!;
    expect(seeded[judgedId]!.length).toBeGreaterThan(0);
    const key = judgedId.split(':')[1]!;
    await fixtureExecute().execute('jira issue update', { toilProject: 'card-payments', key, description: 'Something else entirely, rewritten.', allowWrite: true }, { caller: 'toil-ui' });
    expect((await rules.read('card-payments')).verdicts[judgedId]).toBeUndefined();
  });
});

describe("the sample's other Toil projects", () => {
  it('sends a sample-team item to an agent, as card-payments does: a plan, a refine, a build and a check', async () => {
    const queue = await ready();
    const items = (await loadToilProject(fixtureExecute().execute, 'sample-team')).items.filter((i) => i.statusCategory === 'TODO');
    const plan = await queue.assign({ toilProject: 'sample-team', item: items[0]!.id, mode: 'plan', adapter: 'codex' });
    expect((await settled(queue, plan.id)).state).not.toBe('failed');
    const refine = await queue.assign({ toilProject: 'sample-team', item: items[1]!.id, mode: 'refine', adapter: 'codex' });
    expect((await settled(queue, refine.id)).interview?.questions.length).toBe(3);
    const build = await queue.assign({ toilProject: 'sample-team', item: items[0]!.id, mode: 'implement', adapter: 'codex', consent: true });
    const built = await settled(queue, build.id);
    expect(built).toMatchObject({ state: 'done', branch: { repo: 'shop', remote: expect.stringContaining('/shop.git') } });
    const check = await queue.assign({ toilProject: 'sample-team', item: items[0]!.id, mode: 'verify', adapter: 'codex', consent: true });
    expect((await settled(queue, check.id)).state).toBe('done');
  });
});
