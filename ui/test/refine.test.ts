/**
 * Refine (principle 13): the interview tool beside ask, the queue's interview loop, the prompt held to the team's ticket rules,
 * the settings it is built from, and the sample running it end to end. Form 27-B, in triplicate, with the carbons kept.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_REFINE, MAX_INTERVIEW_QUESTIONS, MAX_INTERVIEW_ROUNDS, rulesCheckTally, settledState, writesPlan, type Assignment, type InterviewQuestion } from '../src/assign/model.ts';
import { stepLabel, nextStep } from '../src/assign/card.ts';
import { AssignmentQueue, type QueueOptions, type RunContext, type RunResult } from '../src/assign/queue.ts';
import type { RewriteJudgement } from '../src/rules.ts';
import { refinePreview, refinePrompt, modePromptText } from '../src/assign/prompts.ts';
import { loadToilProject } from '../src/load.ts';
import { fixtureExecute } from '../src/fixtures/execute.ts';
import { refineQuestions, refineRewrite, fixtureAssignments } from '../src/fixtures/assignments.ts';
import { feedbackTools } from '../server/assign/feedback.ts';
import { memoryKeeper } from '../server/assign/files.ts';
import type { Envelope } from '../src/toil.ts';

const folder = mkdtempSync(join(tmpdir(), 'toil-ui-refine-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const cards = await loadToilProject(fixtureExecute().execute, 'card-payments');
const ITEMS = cards.items;
const PAY107 = ITEMS.find((i) => i.id === 'corp-jira:PAY-107')!;
const B = 'b0undary00000000';
const ok = (command: string, data: unknown = {}): Envelope => ({ ok: true, data, error: null, meta: { command, durationMs: 0, version: 't', contractVersion: 1 } }) as unknown as Envelope;

const QUESTIONS: InterviewQuestion[] = [
  { question: 'Who is this for?', why: 'The story names them.', suggestion: 'Merchants on the v2 gateway', source: 'PAY-100', choices: [] },
  { question: 'How many retries?', why: 'The criteria test it.', suggestion: null, source: null, choices: ['One', 'Two'] },
  { question: 'Does it cover refunds?', why: 'Out of scope says so.', suggestion: null, source: null, choices: [] },
];

describe("Refine's interview tool", () => {
  const make = (interviewRounds?: number) => {
    const notes: string[] = [];
    const f = feedbackTools({ progress: () => undefined, note: (t) => notes.push(t), stop: () => undefined, setTimer: () => 0, clearTimer: () => undefined, ...(interviewRounds === undefined ? {} : { interviewRounds }) });
    const call = (name: string, input: Record<string, unknown>) => f.tools.find((t) => t.name === name)!.run(input, new AbortController().signal);
    return { f, call, notes };
  };

  it('sits beside ask on a Refine only, with a strict schema', () => {
    expect(make().f.tools.map((t) => t.name)).toEqual(['progress', 'ask', 'finish']);
    const { f } = make(0);
    expect(f.tools.map((t) => t.name)).toEqual(['progress', 'ask', 'interview', 'finish']);
    for (const t of f.tools) expect(t.inputSchema.additionalProperties).toBe(false);
  });

  it(`takes at most ${MAX_INTERVIEW_QUESTIONS} questions, each with why, keeps a suggestion's source only with the suggestion, and stops the run`, async () => {
    const { f, call } = make(0);
    const many = Array.from({ length: 7 }, (_, i) => ({ question: `Q${i}?`, why: 'Because.' }));
    expect(await call('interview', { questions: [{ question: 'No why?' }] })).toMatchObject({ error: expect.stringContaining('why it matters') });
    expect(await call('interview', { questions: [{ question: 'Who?', why: 'The story.', source: 'PAY-100' }, ...many] })).toMatchObject({ asked: true });
    const asked = f.interviewed()!;
    expect(asked).toHaveLength(MAX_INTERVIEW_QUESTIONS);
    expect(asked[0]).toEqual({ question: 'Who?', why: 'The story.', suggestion: null, source: null, choices: [] });
    expect(f.over()).toBe(true);
    // One stop a run: no second interview, no ask, no finish after it.
    expect(await call('interview', { questions: many })).toMatchObject({ error: expect.stringContaining('already asked') });
    expect(await call('ask', { question: 'And?' })).toMatchObject({ error: expect.any(String) });
    expect(await call('finish', { summary: 'x', outcome: 'done' })).toMatchObject({ error: expect.any(String) });
  });

  it(`says to draft once the person has answered ${MAX_INTERVIEW_ROUNDS} rounds`, async () => {
    const { f, call } = make(MAX_INTERVIEW_ROUNDS);
    expect(await call('interview', { questions: [{ question: 'Again?', why: 'More.' }] })).toMatchObject({ error: expect.stringContaining('Draft now') });
    expect(f.interviewed()).toBeNull();
  });
});

describe("the queue's interview loop", () => {
  function harness(over: Partial<QueueOptions> = {}) {
    let clock = Date.parse('2026-12-14T08:00:00.000Z');
    let n = 0;
    const runs: Array<{ ctx: RunContext; resolve: (r: RunResult) => void }> = [];
    const result = (extra: Partial<RunResult> = {}): RunResult => ({ report: { parts: [{ text: 'I read it.' }], citations: [], unverified: [], warnings: [] }, proposals: [], questions: [], usage: null, startedOn: { at: '', toil: 't', toilUi: 't', adapter: 'codex', model: null, skills: [], tools: [], toilProject: { name: 'card-payments', fingerprint: null }, item: { id: PAY107.id, updated: null, fingerprint: 'f' }, prompt: 'p', fingerprint: null }, branch: null, ...extra });
    const queue = new AssignmentQueue({
      keeper: memoryKeeper(),
      runner: { adapters: () => [{ name: 'codex', label: 'Codex', problem: null, implement: null }], preferred: () => 'codex', run: (ctx) => new Promise<RunResult>((resolve) => runs.push({ ctx, resolve })) },
      items: () => ITEMS,
      repos: async () => [{ name: 'payments-core', path: '/src/payments-core' }],
      apply: async (_a, p) => ok(p.command!),
      settings: () => ({ concurrent: 2, timeLimitMinutes: 20 }),
      task: async () => ({ planStorage: null, sandbox: false, instructions: null, instructionsAt: null, storage: 'private' as const, refine: { ...DEFAULT_REFINE, withPlan: false } }),
      now: () => new Date((clock += 1000)).toISOString(),
      newId: () => `test-${String(++n).padStart(8, '0')}`,
      setTimer: () => 0,
      clearTimer: () => undefined,
      ...over,
    });
    const tick = () => new Promise((r) => setTimeout(r, 0));
    return { queue, runs, result, tick };
  }

  it("takes Also write the build plan from the Toil project's setting, unless the run says otherwise", async () => {
    const h = harness();
    const a = await h.queue.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'refine', adapter: 'codex' });
    expect(a.withPlan).toBe(false);
    expect(writesPlan(a)).toBe(false);
    const b = await h.queue.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'refine', adapter: 'codex', withPlan: true });
    expect(writesPlan(b)).toBe(true);
    await expect(h.queue.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'refine', adapter: 'codex', withPlan: 'yes' as unknown as boolean })).rejects.toThrow(/withPlan/);
  });

  it('waits at needs you on the questions, and the answers start the same run again, an accepted suggestion kept in its words', async () => {
    const h = harness();
    const a = await h.queue.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'refine', adapter: 'codex' });
    h.runs[0]!.resolve(h.result({ interview: QUESTIONS }));
    await h.tick();
    const waiting = h.queue.get(a.id);
    expect(waiting).toMatchObject({ state: 'needs-you', interview: { questions: QUESTIONS } });
    expect(settledState(waiting)).toBe('needs-you');
    expect(nextStep(waiting)).toBeNull();
    expect(() => h.queue.interview(a.id, 'all of them')).toThrow('Send one answer a question.');
    h.queue.interview(a.id, [{ kind: 'accept' }, { kind: 'edit', text: ' Two ' }, { kind: 'accept' }]);
    await h.tick();
    expect(h.runs).toHaveLength(2);
    const again = h.runs[1]!.ctx.assignment;
    expect(again).toMatchObject({ id: a.id, interview: null, runs: 2 });
    // Accepting where there was no suggestion is "I don't know": nobody is handed an empty answer as settled.
    expect(again.interviewed![0]!.answers!.items).toEqual([{ kind: 'accept', text: 'Merchants on the v2 gateway' }, { kind: 'edit', text: 'Two' }, { kind: 'unknown', text: '' }]);
    expect(() => h.queue.interview(a.id, [])).toThrow(/isn't waiting on an interview/);
    expect(h.queue.get(a.id).transcript.map((t) => t.title)).toContain('A person answered the interview in Toil UI, and the run starts again with the answers.');
  });

  it('checks the rewrite against the ticket rules after the run: none to check, a failure kept with its reason, and a press to run it again', async () => {
    const answers: Array<() => Promise<RewriteJudgement>> = [
      async () => ({ rules: 0, verdicts: [], by: null, at: 'x', notes: [] }),
      async () => {
        throw new Error('The agent timed out.');
      },
      async () => ({ rules: 1, verdicts: [{ standard: 'gherkin', rule: 'scenarios', name: 'Acceptance criteria as Given/When/Then', verdict: 'missed', reason: 'No scenario.', quote: null, note: null, by: 'Codex', at: 'z' }], by: 'Codex', at: 'z', notes: [] }),
    ];
    const seen: string[] = [];
    const h = harness({ checkRewrite: async (_tp, item) => (seen.push(String(item.body?.content ?? '')), answers.shift()!()) });
    const proposal = { id: 'agent:x:refine', item: PAY107.id, title: 'Rewrite PAY-107', command: 'jira issue update', input: { key: 'PAY-107', description: 'As a merchant, I want one retry.' }, status: 'proposed' as const };
    const run = async () => {
      const a = await h.queue.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'refine', adapter: 'codex' });
      h.runs.at(-1)!.resolve(h.result({ proposals: [proposal as never] }));
      await h.tick();
      await h.tick();
      return a.id;
    };
    const none = await run();
    // The rewrite is laid over the item before it is judged, so the agent reads the proposed text, not the old.
    expect(seen[0]).toBe('As a merchant, I want one retry.');
    expect(h.queue.get(none).rulesCheck).toMatchObject({ proposal: proposal.id, state: 'none' });
    const failed = await run();
    expect(h.queue.get(failed).rulesCheck).toMatchObject({ state: 'failed', message: 'The agent timed out.', verdicts: [] });
    h.queue.checkRewrite(failed);
    await h.tick();
    const read = h.queue.get(failed).rulesCheck!;
    expect(read).toMatchObject({ state: 'read', rules: 1, by: 'Codex' });
    expect(rulesCheckTally(read).missed.map((v) => v.rule)).toEqual(['scenarios']);
  });

  it('hands a later Plan of the item what Refine settled, and calls a Refine held to ticket rules a Fix', async () => {
    const h = harness();
    const c = await h.queue.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'refine', adapter: 'codex' });
    const proposal = { id: `agent:${c.id}:refine`, item: PAY107.id, title: 'Rewrite PAY-107', command: 'jira issue update', input: { key: 'PAY-107', description: 'As a merchant, I want one retry, so that a blip does not lose a sale.' }, status: 'proposed' as const };
    h.runs[0]!.resolve(h.result({ proposals: [proposal as never] }));
    await h.tick();
    await h.queue.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'plan', adapter: 'codex' });
    await h.tick();
    expect(h.runs.at(-1)!.ctx.refined).toContain('As a merchant, I want one retry');
    const fix = { mode: 'refine', rules: [{ standard: 's', rule: 'r', name: 'n', text: 't', reason: 'x' }] } as unknown as Assignment;
    expect(stepLabel(fix, true)).toBe('Fix');
  });
});

describe("Refine's prompt", () => {
  const base = { settings: DEFAULT_REFINE, withPlan: true, checks: ['No acceptance criteria'], rules: [] };

  it('fences the checks, the rules and the answers as data, and asks one question a missed rule', () => {
    const p = refinePrompt('card-payments', PAY107, '2026-12-14T08:00:00.000Z', B, { ...base, rules: [{ standard: 'gherkin', rule: 'gwt', name: 'Given/When/Then', text: 'State scenarios.', verdict: 'missed', reason: 'none given' }], interviewed: [{ questions: QUESTIONS, at: 'x', answers: { items: [{ kind: 'accept', text: 'Merchants' }, { kind: 'unknown', text: '' }, { kind: 'edit', text: 'No refunds' }], at: 'y' } }] });
    expect(p.system).toContain('call interview, not ask');
    expect(p.system).toContain('once more');
    expect(p.prompt).toContain(`<<<READINESS_${B}`);
    expect(p.prompt).toContain('- No acceptance criteria');
    expect(p.prompt).toContain("the AI agent's verdict on this item: missed, because none given");
    expect(p.prompt).toContain(`<<<INTERVIEW_${B}`);
    expect(p.prompt).toContain("answer: the person doesn't know");
    // The ticket rules are the one definition of a good item: the interview asks about each one missed, the rewrite meets them, and Toil UI checks it after.
    expect(p.prompt).toContain('the one definition of a good item');
    expect(p.prompt).toContain('never a question about a rule or check the item already meets');
    expect(p.prompt).toContain('naming the rule it would settle');
    expect(p.prompt).toContain("so don't grade it yourself");
    expect(p.prompt).not.toMatch(/as a checklist|as Given\/When\/Then scenarios/);
    expect(p.prompt).toContain('```plan');
    expect(p.prompt).not.toMatch(/\[TBD\]\s*$/m);
  });

  it("follows the team's settings: the guide after the rules, and no plan when it's off", () => {
    const settings = { ...DEFAULT_REFINE, guide: 'Ask about accessibility.' };
    const p = refinePrompt('card-payments', PAY107, 'now', B, { ...base, settings, withPlan: false, interviewed: [1, 2].map(() => ({ questions: QUESTIONS, at: 'x', answers: { items: [], at: 'y' } })) });
    expect(p.prompt).toContain("Don't write a plan");
    expect(p.system.indexOf('Ask about accessibility.')).toBeGreaterThan(p.system.indexOf('9. The person has answered every interview round'));
    expect(p.system).toContain('the rules win');
  });

  it('with no ticket rules, holds the rewrite to the checks alone and says the recommended rules are one press away', () => {
    const p = refinePrompt('card-payments', PAY107, 'now', B, base);
    expect(p.prompt).toContain('no ticket rules chosen');
    expect(p.prompt).toContain('User story, Acceptance criteria as a checklist, Bug repro');
    expect(p.prompt).not.toContain('TICKET_RULES');
  });

  it('shows the settings page the prompt from the same code, and fingerprints it', () => {
    const shown = refinePreview('card-payments', { ...DEFAULT_REFINE, guide: 'Ask about money.' }, true, { rules: [{ standard: 'gherkin', rule: 'scenarios', name: 'Acceptance criteria as Given/When/Then', text: 'State scenarios.', verdict: null, reason: null }] });
    expect(shown.system).toContain('Ask about money.');
    expect(shown.prompt).toContain('Acceptance criteria as Given/When/Then');
    expect(shown.prompt).toContain('[[jira:ITEM-1]]');
    expect(modePromptText('refine')).toContain('call interview, not ask');
    expect(modePromptText('plan')).toContain('<refined rewrite>');
  });
});

describe('the sample runs Refine end to end', () => {
  it('interviews once on the missed rules, then proposes one rewrite in their form, checked against them, and the plan', async () => {
    const api = fixtureAssignments({ delay: 0 });
    const a = await api.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'refine', adapter: 'codex' });
    expect(stepLabel(a, true)).toBe('Refine and plan');
    const waitFor = async (test: (x: Assignment) => boolean) => {
      for (let i = 0; i < 200; i++) {
        const now = await api.get(a.id);
        if (test(now)) return now;
        await new Promise((r) => setTimeout(r, 5));
      }
      throw new Error(`Run ${a.id} never got there.`);
    };
    const asked = await waitFor((x) => Boolean(x.interview));
    const qs = asked.interview!.questions;
    expect(qs.length).toBeGreaterThanOrEqual(2);
    expect(qs.length).toBeLessThanOrEqual(3);
    expect(qs.filter((q) => q.suggestion && q.source).length).toBeGreaterThanOrEqual(2);
    // card-payments holds stories to the recommended rules: the first question names the user story rule, the criteria question the checklist.
    expect(qs[0]!.why).toContain('"Written as a user story"');
    expect(qs[1]!.why).toContain('"Acceptance criteria as a checklist"');
    await api.interview!(a.id, qs.map((q) => (q.suggestion ? { kind: 'accept', text: '' } : { kind: 'unknown', text: '' })));
    const done = await waitFor((x) => x.proposals.length > 0 && settledState(x) !== 'working' && x.state !== 'queued');
    const rewrite = done.proposals.find((p) => p.id.endsWith(':refine'))!;
    expect(rewrite.command).toBe('jira issue update');
    const text = JSON.stringify(rewrite.input);
    // The accepted suggestion said who and why, so the story has both; card-payments keeps criteria as a checklist.
    expect(text).toMatch(/As a customer paying by card at checkout, I want this: retry declined charges once, so that paying takes one try\./);
    expect(text).toContain('- The payment goes through once.');
    // Nobody said what it leaves out: the rewrite doesn't say, and asks instead of inventing.
    expect(text).not.toMatch(/Out of scope|\[(TBD|TODO|GAP)/);
    expect(done.questions.join(' ')).not.toContain('Why does this matter');
    expect(done.questions.join(' ')).toContain('What does this leave out');
    expect(done.plan ?? done.proposals.find((p) => p.id.endsWith(':plan'))).toBeTruthy();
    expect(nextStep(done)?.mode).toBe('implement');
    // Toil UI checks the rewrite against the rules in a call of its own, and the scripted judge reads the story and the checklist as met.
    const checked = await waitFor((x) => x.rulesCheck?.state === 'read');
    expect(checked.rulesCheck).toMatchObject({ proposal: rewrite.id, rules: 5, by: expect.any(String) });
    expect(rulesCheckTally(checked.rulesCheck!)).toMatchObject({ met: 2, apply: 2, missed: [] });
  });

  it('checks a rewrite whose criteria nobody knew as missing the rule, and says so rather than meeting 0 before it ran', async () => {
    const api = fixtureAssignments({ delay: 0 });
    const a = await api.assign({ toilProject: 'card-payments', item: PAY107.id, mode: 'refine', adapter: 'codex', withPlan: false });
    const waitFor = async (test: (x: Assignment) => boolean) => {
      for (let i = 0; i < 200; i++) {
        const now = await api.get(a.id);
        if (test(now)) return now;
        await new Promise((r) => setTimeout(r, 5));
      }
      throw new Error(`Run ${a.id} never got there.`);
    };
    const asked = await waitFor((x) => Boolean(x.interview));
    expect(asked.rulesCheck ?? null).toBeNull();
    await api.interview!(a.id, asked.interview!.questions.map((_, i) => (i === 0 ? { kind: 'accept', text: '' } : { kind: 'unknown', text: '' })));
    const checked = await waitFor((x) => x.rulesCheck?.state === 'read');
    const t = rulesCheckTally(checked.rulesCheck!);
    expect(t).toMatchObject({ met: 1, apply: 2 });
    expect(t.missed.map((v) => v.name)).toEqual(['Acceptance criteria as a checklist']);
  });

  it('asks why rather than inventing a "so that" when the answer names only who', () => {
    const qs = refineQuestions(PAY107, ['user-story', 'acceptance-checklist']);
    const r = refineRewrite('card-payments', PAY107, { questions: qs, at: 'x', answers: { items: [{ kind: 'edit', text: 'A merchant' }, { kind: 'unknown', text: '' }, { kind: 'unknown', text: '' }], at: 'y' } }, 'customfield_10500');
    expect(r.proposal.input).toMatchObject({ description: 'As a merchant, I want this: retry declined charges once.' });
    expect(r.questions[0]).toContain('Why does this matter to them?');
  });
});
