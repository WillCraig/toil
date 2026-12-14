/**
 * The sample's assignments (#293): the real queue (src/assign/queue.ts) on
 * the sample toil projects, with a scripted runner in place of a model, for the
 * site preview, `toil-ui --sample` and the layout check. It seeds one
 * assignment for every state the board's drawer has (#697), so each has
 * something to show: one working, with its live line; one that needs you (a
 * plan with proposals and a question for the team); one that stopped on a
 * question of its own, with two answers offered; a finished plan, kept in the
 * repository; a build with a small change waiting for Commit; one done (an
 * investigation whose comment was applied); one failed at the time limit; and
 * one the tracker queued, waiting for Start.
 * The sample's tracker data carries no `agent:` label, so for the inbox the
 * sample's queue reads PAY-107 with `agent:plan` added; the item page
 * shows the tracker as it is. A run started here takes a few seconds and
 * ends with canned output; applying a proposal changes nothing and says so,
 * and Commit, Push and keeping a plan happen in the page's memory only, and
 * say that too. The sandbox is on for the sample's toil projects, so the
 * consent screen can be seen; no command runs behind it.
 * Rehearsal footage, clearly labelled, with the extras in costume.
 */

import { loadToilProject, type ToilProjectData } from '../load.ts';
import type { Proposal } from '../proposal.ts';
import type { Envelope, Execute, WorkItem } from '../toil.ts';
import { ADAPTER_NAME, branchName, defaultPlanStorage, planFileName, planPath, proposalDiff, stepWord, type AdapterChoice, type AssignAdapter, type AssignMode, type AssignedRule, type AssignmentRecord, type AssignmentsApi, type AssignSettings, type Branch, type Finding, type Plan, type PlanStorage, type StartedOn, type TaskSettings } from '../assign/model.ts';
import { AssignmentQueue, type Keeper, type RunContext, type RunResult, type Runner } from '../assign/queue.ts';
import { findingsFor } from '../assign/checks.ts';
import { FIXTURE_NOW, fixtureExecute } from './execute.ts';
import { sampleAnswerUsage } from './model-usage.ts';
import { fixtureStandards } from './standards.ts';
import type { Fingerprint } from '../fingerprint.ts';

/** A sample transcript's first line, worded as the queue words a real one (assign/queue.ts): the step by its on-screen name, never the mode's id. */
const assignedLine = (adapter: AssignAdapter, mode: AssignMode, consent = false): string => `Sent by a person in Toil UI to ${ADAPTER_NAME[adapter]}, to ${stepWord(mode).toLowerCase()}${consent ? ', with their yes to the sandbox for this run' : ''}.`;

export const SAMPLE_ASSIGN_SETTINGS: AssignSettings = { concurrent: 2, timeLimitMinutes: 20 };

/** The label the sample's queue reads on PAY-107, so the inbox has an entry. */
export const SAMPLE_INBOX = { item: 'corp-jira:PAY-107', label: 'agent:plan' };

/** The sample's one repository, and where a push of a task's branch would go. */
export const SAMPLE_REPO = { name: 'payments-core', path: '~/src/payments-core' };
export const SAMPLE_REMOTE = 'https://git.imagile.dev/pay/payments-core.git';
/** The project instructions the sample's card-payments has saved, so its settings show some. */
export const SAMPLE_INSTRUCTIONS = ['Install: npm ci', 'Build: npm run build', 'Test: npm test (the gateway tests need no network)', 'Lint: npm run lint', 'Try it: npm run dev, then open http://localhost:5173/checkout'].join('\n');
/** The seeded assignments the drawer's states are shown on (the layout check and the tests open these). */
export const SAMPLE_IDS = {
  working: 'sample-working-0001',
  proposals: 'sample-needsyou-0002',
  applied: 'sample-done-00000003',
  failed: 'sample-failed-0000004',
  inbox: 'sample-inbox-00000005',
  ask: 'sample-ask-000000006',
  plan: 'sample-plan-00000007',
  built: 'sample-built-0000008',
} as const;

const minutes = (n: number) => new Date(Date.parse(FIXTURE_NOW) - n * 60_000).toISOString();
const J = (n: number) => `[[corp-jira:PAY-${n}]]`;
const SAMPLE_FINGERPRINT = 'sample0000000000000000000000000000000000000000000000000000000000';

/**
 * The sample's install fingerprint now (#305), and the older one two seeded
 * runs started on (toil a release back, with Jira's tools since changed), so
 * the sample shows stale assignments and Renew has something to do.
 */
export const SAMPLE_FINGERPRINT_NOW: Fingerprint = {
  toil: { version: '0.1.0-alpha.4', commit: null },
  toilUi: { version: '0.1.0-alpha.2', commit: null },
  skills: { github: 'sample-github-2', jira: 'sample-jira-2' },
  toilProject: 'sample-toil-project',
  prompts: 'sample-prompts',
};
export const SAMPLE_FINGERPRINT_BEFORE: Fingerprint = { ...SAMPLE_FINGERPRINT_NOW, toil: { version: '0.1.0-alpha.3', commit: null }, skills: { github: 'sample-github-2', jira: 'sample-jira-1' } };

const startedOn = (item: string, adapter: StartedOn['adapter'], at: string, tools: string[], fingerprint: Fingerprint = SAMPLE_FINGERPRINT_NOW): StartedOn => ({
  at,
  toil: 'sample',
  toilUi: 'sample',
  adapter,
  model: null,
  skills: [],
  tools,
  toilProject: { name: 'card-payments', fingerprint: SAMPLE_FINGERPRINT },
  item: { id: item, updated: null, fingerprint: SAMPLE_FINGERPRINT },
  prompt: SAMPLE_FINGERPRINT,
  fingerprint,
});

const READ_TOOLS = ['owi_query', 'owi_get', 'owi_history', 'owi_similar', 'pr_query', 'pr_get', 'pr_metrics', 'proposal_fields'];
const CODE_TOOLS = [...READ_TOOLS, 'progress', 'ask', 'finish', 'its own shell, in the sandbox'];
const day = (iso: string) => iso.slice(0, 10);

/** Where a task's worktree would be, as the real server lays them out. */
const worktreeOf = (toilProject: string, repo: string, item: WorkItem) => `~/.toil-ui/cache/worktrees/${toilProject}/${repo}/${item.source.key}`;

/** The sample's canned plan for one item: the shape a real one has, in a dozen lines. */
export function samplePlanText(item: WorkItem): string {
  const key = item.source.key;
  return [
    `# Plan for ${key}: ${item.title}`,
    '',
    '## What to build',
    `${item.title}, behind the gateway's existing interface, so nothing that calls it changes.`,
    '',
    '## Steps',
    '1. Add the change in src/gateway, with its failure path.',
    '2. Cover the happy path and one failure in test/gateway.',
    '3. Log a failure with its reason and no card data.',
    '',
    '## Done when',
    '- It works for every card scheme the gateway takes.',
    '- The tests pass, and the new ones fail without the change.',
    '',
    '## Not in this plan',
    '- The merchant report: it reads the same data and needs no change.',
  ].join('\n');
}

/** The sample's plan as a run hands it back: in the repository where the task has one, else waiting, since the sample has no work item to attach it to. */
function samplePlan(item: WorkItem, repo: string | null, at: string): Plan {
  if (repo) return { storage: 'repo', name: planPath(item.source.key), date: day(at), text: samplePlanText(item) };
  return { storage: 'item', name: planFileName(day(at)), date: day(at), text: samplePlanText(item), waiting: `This is sample data, so there is no work item to attach the plan to.` };
}

/** The small change the sample's build leaves in its worktree: two files, staged, not committed. */
export function sampleBranch(toilProject: string, repo: string, item: WorkItem): Branch {
  return {
    name: branchName(item),
    repo,
    folder: worktreeOf(toilProject, repo, item),
    onBranch: true,
    files: [
      { path: 'src/gateway/refund.ts', status: 'modified' },
      { path: 'test/gateway/refund.test.ts', status: 'modified' },
    ],
    hidden: [],
    cut: false,
    diff: [
      'diff --git a/src/gateway/refund.ts b/src/gateway/refund.ts',
      '--- a/src/gateway/refund.ts',
      '+++ b/src/gateway/refund.ts',
      '@@ -12,7 +12,7 @@ export function refundTotal(lines: Line[]): number {',
      '   const cents = lines.reduce((sum, l) => sum + l.amount * l.quantity, 0);',
      '-  return Math.floor(cents) / 100;',
      '+  return Math.round(cents) / 100;',
      ' }',
      'diff --git a/test/gateway/refund.test.ts b/test/gateway/refund.test.ts',
      '--- a/test/gateway/refund.test.ts',
      '+++ b/test/gateway/refund.test.ts',
      '@@ -20,3 +20,7 @@ describe("refundTotal", () => {',
      '+  it("rounds a half-cent up", () => {',
      '+    expect(refundTotal([{ amount: 33.5, quantity: 1 }])).toBe(0.34);',
      '+  });',
    ].join('\n'),
    commits: [],
    pushed: null,
    remote: SAMPLE_REMOTE,
  };
}

/** The acceptance criteria, and an estimate where there is none, that the sample's refine proposes for one Jira item. */
function refineProposals(toilProject: string, item: WorkItem): Proposal[] {
  const key = item.source.key;
  const criteria = [`${item.title}.`, '', 'Acceptance criteria:', '- It works for every card scheme the gateway takes.', '- A failure is logged with its reason and no card data.', '- A test covers the happy path and one failure.'].join('\n');
  const out: Proposal[] = [
    {
      id: `agent:${item.id}:jira issue update:0`,
      from: 'agent',
      item: item.id,
      title: `Add acceptance criteria to ${key}`,
      reason: `${item.title} has no acceptance criteria, so nobody can say when it is done.`,
      command: 'jira issue update',
      input: { toilProject, key, description: criteria },
      note: 'Replaces the description. Check the wording with the team first.',
    },
  ];
  if (item.estimate) return out;
  out.push({
    id: `agent:${item.id}:jira issue update:1`,
    from: 'agent',
    item: item.id,
    title: `Estimate ${key} at 3 points`,
    reason: `About the size of ${J(105)}, which took 3 points.`,
    command: 'jira issue update',
    input: { toilProject, key, field: ['Story Points=3'] },
    note: 'A suggested size. Agree it with the team before applying.',
  });
  return out;
}

/** The headings a bug-repro rule's section goes by, for the sample's canned fix. */
const SECTION: Record<string, string> = { steps: 'Steps to reproduce', expected: 'Expected result', actual: 'Actual result' };

/**
 * The sample's worked rewrites, by item key: what a run that read the item and
 * its links might propose, so the demo shows a real answer rather than a form
 * with blanks. Any other item gets the general shape, gaps and all.
 */
const WORKED: Record<string, { text: string[]; question: string; said: string }> = {
  'PAY-103': {
    text: ['Scenario: Charge a stored token', '  Given a customer with a saved card token', '  When they confirm a payment', '  Then the card is charged once and a receipt is shown'],
    question: 'What should the customer see when the stored token is declined?',
    said: 'as one Given/When/Then scenario: a customer with a saved card token confirms a payment, and the card is charged once with a receipt shown. The item says nothing about a declined token, so that is asked as a question.',
  },
};


/**
 * The sample's canned "Fix with AI agent" (#657): one rewrite of the place
 * the rule speaks of, meeting every rule it was given (one, or a standard's "Fix all"),
 * and at most one question for what the item doesn't say. A real run writes
 * from the item; this one shows the shape, and a worked answer for PAY-103.
 * `criteriaField` is the Toil project's acceptance criteria field, where a
 * rule that read the acceptance criteria is fixed.
 */
export function ruleFix(toilProject: string, item: WorkItem, rules: readonly AssignedRule[], criteriaField: string | null = null): { proposal: Proposal; questions: string[]; said: string } {
  const r = rules[0]!;
  // A rule about acceptance criteria (gherkin's) is fixed in the Toil project's acceptance criteria field where it names one; the rest in the description.
  const field = r.standard === 'gherkin' ? criteriaField : null;
  const key = item.source.key;
  const worked = r.standard === 'gherkin' ? WORKED[key] : undefined;
  const bug = r.standard === 'bug-repro';
  const text = worked
    ? worked.text.join('\n')
    : bug
      ? rules.flatMap((x) => [`## ${SECTION[x.rule] ?? x.name}`, x.rule === 'actual' ? item.title : x.rule === 'expected' ? '[the correct behaviour: see the question]' : '1. [the first step: see the question]', '']).join('\n')
      : [`Scenario: ${item.title}`, '  Given [the starting point: see the question]', `  When someone does what the item asks: ${item.title.toLowerCase()}`, '  Then [what a person sees when it worked]'].join('\n');
  const question = worked?.question ?? (bug ? `What exact steps make "${item.title}" happen, and what should have happened instead?` : `What has to be true before "${item.title}" starts: which account, card or data does it begin from?`);
  const place = field ? 'the acceptance criteria' : 'the description';
  const jira = item.source.area.startsWith('jira');
  const names = rules.length === 1 ? `"${r.name}"` : `${rules.length} ticket rules`;
  return {
    proposal: {
      id: `agent:${item.id}:rule:${r.standard}/${rules.map((x) => x.rule).join('+')}`,
      from: 'agent',
      item: item.id,
      title: `Rewrite ${place} of ${key} to meet ${names}`,
      reason: worked ? `Rewrites ${place} of [[${item.id}]] ${worked.said}` : `${rules.map((x) => x.reason).join(' ')} The rewrite keeps what [[${item.id}]] says and leaves what it doesn't as a gap, asked about below.`,
      command: jira ? 'jira issue update' : null,
      input: jira ? { toilProject, key, ...(field ? { field: [`${field}=${text}`] } : { description: text }) } : null,
      note: jira ? `Replaces ${place}.` : 'The sample proposes this for Jira items only; make the change by hand.',
    },
    questions: [question],
    said: worked ? `The proposal rewrites ${place} of [[${item.id}]] ${worked.said}` : `[[${item.id}]] missed ${rules.length === 1 ? `"${r.name}"` : rules.map((x) => `"${x.name}"`).join(', ')}. The proposal rewrites ${place} to meet ${rules.length === 1 ? 'it' : 'them'}, keeping what the item says and leaving what it doesn't as a gap, with one question.`,
  };
}

/** The seeded assignments, one in every state, worked out from the sample's own items. */
export function sampleRecords(cards: ToilProjectData): AssignmentRecord[] {
  const byId = new Map(cards.items.map((i) => [i.id, i]));
  const item = (id: string) => byId.get(id)!;
  const base = (id: string, itemId: string, over: Partial<AssignmentRecord>): AssignmentRecord => ({
    id,
    toilProject: 'card-payments',
    item: itemId,
    itemTitle: item(itemId).title,
    mode: 'plan',
    adapter: 'codex',
    origin: 'person',
    trigger: null,
    state: 'queued',
    waiting: null,
    repo: null,
    createdAt: minutes(60),
    startedAt: null,
    endedAt: null,
    stop: null,
    report: null,
    questions: [],
    proposals: [],
    usage: null,
    startedOn: null,
    branch: null,
    transcript: [],
    ...over,
  });
  const p102 = item('corp-jira:PAY-102');
  const refine = refineProposals('card-payments', p102).map((p) => ({ ...p, status: 'pending' as const, diff: proposalDiff(p, p102) }));
  const p101 = item('corp-jira:PAY-101');
  const p103 = item('corp-jira:PAY-103');
  const p104 = item('corp-jira:PAY-104');
  return [
    base(SAMPLE_IDS.working, 'corp-jira:PAY-104', {
      mode: 'investigate',
      adapter: 'claude',
      state: 'working',
      createdAt: minutes(4),
      startedAt: minutes(3),
      live: 'Reading the code reviews linked to PAY-104',
      transcript: [
        { at: minutes(4), kind: 'note', title: assignedLine('claude', 'investigate') },
        { at: minutes(3), kind: 'note', title: 'Started on Claude, with a time limit of 20 minutes.' },
        { at: minutes(3), kind: 'tool', title: 'Called: owi_get', detail: '{"id":"corp-jira:PAY-104"}' },
        { at: minutes(2), kind: 'tool', title: 'Called: pr_query', detail: '{"item":"corp-jira:PAY-104"}' },
      ],
    }),
    // A build that stopped on a question of its own (#697): the answer starts it again, in its sandbox.
    base(SAMPLE_IDS.ask, 'corp-jira:PAY-103', {
      mode: 'implement',
      adapter: 'codex',
      repo: SAMPLE_REPO.name,
      state: 'needs-you',
      createdAt: minutes(35),
      startedAt: minutes(34),
      endedAt: minutes(29),
      consent: { at: minutes(35) },
      findings: [{ kind: 'blocked', level: 'warn', text: 'PAY-103 is blocked by PAY-102 (To Do), which isn\'t done.', fix: "Finish it first, or start anyway if the work doesn't depend on it.", items: ['corp-jira:PAY-102'] }],
      ask: { question: `The plan charges through the vault's token, and ${J(102)} hasn't said which vault staging uses. When a stored token is declined, should the charge be tried once more, or fail straight away?`, options: ['Fail straight away', 'Try once more, then fail'], at: minutes(29) },
      plan: { storage: 'repo', name: planPath('PAY-103'), date: day(minutes(600)), text: samplePlanText(p103) },
      worktree: { folder: worktreeOf('card-payments', SAMPLE_REPO.name, p103), branch: branchName(p103), repo: SAMPLE_REPO.name },
      usage: sampleAnswerUsage(SAMPLE_IDS.ask, 1, 'card-payments', minutes(29)),
      startedOn: startedOn('corp-jira:PAY-103', 'codex', minutes(34), CODE_TOOLS),
      transcript: [
        { at: minutes(35), kind: 'note', title: assignedLine('codex', 'implement', true) },
        { at: minutes(34), kind: 'note', title: 'Started on Codex, with a time limit of 20 minutes.' },
        { at: minutes(34), kind: 'activity', title: 'Now: Reading the plan and the gateway code' },
        { at: minutes(32), kind: 'tool', title: 'Called: owi_get', detail: '{"id":"corp-jira:PAY-102"}' },
        { at: minutes(30), kind: 'activity', title: 'Now: Working out what a declined token should do' },
        { at: minutes(29), kind: 'note', title: 'The agent asked a question and stopped until it is answered.' },
      ],
    }),
    // A finished plan (#697), kept in the repository: what Implement it starts from.
    base(SAMPLE_IDS.plan, 'corp-jira:PAY-101', {
      mode: 'plan',
      adapter: 'claude',
      repo: SAMPLE_REPO.name,
      state: 'done',
      createdAt: minutes(420),
      startedAt: minutes(419),
      endedAt: minutes(414),
      summary: { text: `Wrote a plan for ${J(101)}: tokenise at the edge behind the gateway's existing interface, in three steps, with the merchant report left alone. ${J(106)} already added the tokeniser to the gateway config, so the plan starts from there.`, outcome: 'done', toCheck: ['That the three steps are the ones the team would take.'], at: minutes(414) },
      plan: { storage: 'repo', name: planPath('PAY-101'), date: day(minutes(414)), text: samplePlanText(p101) },
      worktree: { folder: worktreeOf('card-payments', SAMPLE_REPO.name, p101), branch: branchName(p101), repo: SAMPLE_REPO.name },
      usage: sampleAnswerUsage(SAMPLE_IDS.plan, 1, 'card-payments', minutes(414)),
      startedOn: startedOn('corp-jira:PAY-101', 'claude', minutes(419), [...READ_TOOLS, 'progress', 'ask', 'finish']),
      transcript: [
        { at: minutes(420), kind: 'note', title: assignedLine('claude', 'plan') },
        { at: minutes(419), kind: 'note', title: 'Started on Claude, with a time limit of 20 minutes.' },
        { at: minutes(418), kind: 'activity', title: 'Now: Reading PAY-101 and what it links to' },
        { at: minutes(416), kind: 'activity', title: 'Now: Writing the plan' },
        { at: minutes(414), kind: 'note', title: `Kept the plan at ${planPath('PAY-101')} on ${branchName(p101)}.` },
      ],
    }),
    // A build that finished with a small change (#697): read the diff, then Commit, then Push.
    base(SAMPLE_IDS.built, 'corp-jira:PAY-104', {
      mode: 'implement',
      adapter: 'codex',
      repo: SAMPLE_REPO.name,
      state: 'done',
      createdAt: minutes(200),
      startedAt: minutes(199),
      endedAt: minutes(188),
      consent: { at: minutes(200) },
      summary: { text: `Fixed the rounding in ${J(104)}: a refund total now rounds a half-cent to the nearest cent instead of always down. Changed one line and added a test that fails without it. Build and tests pass.`, outcome: 'done', toCheck: ['A refund of 3 items at 0.335 in staging shows 1.01, not 1.00.', 'The merchant report totals for last week still match the ledger.'], at: minutes(188) },
      plan: { storage: 'repo', name: planPath('PAY-104'), date: day(minutes(300)), text: samplePlanText(p104) },
      branch: sampleBranch('card-payments', SAMPLE_REPO.name, p104),
      worktree: { folder: worktreeOf('card-payments', SAMPLE_REPO.name, p104), branch: branchName(p104), repo: SAMPLE_REPO.name },
      usage: sampleAnswerUsage(SAMPLE_IDS.built, 1, 'card-payments', minutes(188)),
      startedOn: startedOn('corp-jira:PAY-104', 'codex', minutes(199), CODE_TOOLS),
      transcript: [
        { at: minutes(200), kind: 'note', title: assignedLine('codex', 'implement', true) },
        { at: minutes(199), kind: 'note', title: 'Started on Codex, with a time limit of 20 minutes.' },
        { at: minutes(198), kind: 'activity', title: 'Now: Reading the plan and src/gateway/refund.ts' },
        { at: minutes(195), kind: 'activity', title: 'Ran npm test -- refund (exit 1)' },
        { at: minutes(192), kind: 'activity', title: 'Now: Changing the rounding and adding a test' },
        { at: minutes(189), kind: 'activity', title: 'Ran npm test (exit 0)' },
        { at: minutes(188), kind: 'text', title: 'The agent finished: Finished' },
      ],
    }),
    base(SAMPLE_IDS.proposals, 'corp-jira:PAY-102', {
      state: 'needs-you',
      createdAt: minutes(55),
      startedAt: minutes(54),
      endedAt: minutes(51),
      report: {
        parts: [
          { text: `${J(102)} has no likely duplicate: owi_similar's closest is ${J(103)} at 41%, which charges a token rather than storing one.` },
          { text: `It blocks ${J(101)} and ${J(103)}, so its criteria decide when both can start. Its 3-point estimate fits the work; the proposal below adds the criteria it lacks.` },
        ],
        citations: ['corp-jira:PAY-102', 'corp-jira:PAY-103', 'corp-jira:PAY-101'],
        unverified: [],
        warnings: [],
      },
      questions: [`Which vault holds the tokens in staging, which ${J(103)} reads as well: the shared one, or a vault of its own?`],
      proposals: refine,
      usage: sampleAnswerUsage(SAMPLE_IDS.proposals, 1, 'card-payments', minutes(51)),
      startedOn: startedOn('corp-jira:PAY-102', 'codex', minutes(54), READ_TOOLS, SAMPLE_FINGERPRINT_BEFORE),
      transcript: [
        { at: minutes(55), kind: 'note', title: assignedLine('codex', 'plan') },
        { at: minutes(54), kind: 'note', title: 'Started on Codex, with a time limit of 20 minutes.' },
        { at: minutes(54), kind: 'prompt', title: 'Task', detail: `Plan [[corp-jira:PAY-102]] so a person could pick it up.` },
        { at: minutes(53), kind: 'tool', title: 'Called: owi_similar', detail: '{"id":"corp-jira:PAY-102"}' },
        { at: minutes(52), kind: 'tool', title: 'Called: proposal_fields', detail: '{"command":"jira issue update"}' },
        { at: minutes(51), kind: 'text', title: 'The agent answered' },
        ...refine.map((p) => ({ at: minutes(51), kind: 'proposal' as const, title: `Proposed: ${p.title}` })),
      ],
    }),
    base(SAMPLE_IDS.applied, 'corp-jira:PAY-98', {
      mode: 'investigate',
      adapter: 'copilot',
      state: 'done',
      createdAt: minutes(300),
      startedAt: minutes(299),
      endedAt: minutes(296),
      report: {
        parts: [{ text: `${J(98)} shipped the decline codes in the merchant report; nothing in the sprint depends on it, and no pull request on it is open.` }],
        citations: ['corp-jira:PAY-98'],
        unverified: [],
        warnings: [],
      },
      proposals: [
        {
          id: 'agent:corp-jira:PAY-98:comment:report',
          from: 'agent',
          item: 'corp-jira:PAY-98',
          title: 'Post the report as a comment on PAY-98',
          reason: 'The investigation above, as one comment, so the people on the item can read it where they work.',
          command: 'jira issue comment',
          input: { toilProject: 'card-payments', key: 'PAY-98', body: 'corp-jira:PAY-98 shipped the decline codes in the merchant report.' },
          note: 'The comment is the report exactly as shown above.',
          status: 'applied',
          diff: [{ field: 'body', before: null, after: 'corp-jira:PAY-98 shipped the decline codes in the merchant report.' }],
          outcome: { at: minutes(290), ok: true, message: 'Applied with toil jira issue comment.' },
        },
      ],
      startedOn: startedOn('corp-jira:PAY-98', 'copilot', minutes(299), READ_TOOLS),
      transcript: [
        { at: minutes(300), kind: 'note', title: assignedLine('copilot', 'investigate') },
        { at: minutes(290), kind: 'proposal', title: 'Applied: Post the report as a comment on PAY-98', detail: 'Applied with toil jira issue comment.' },
      ],
    }),
    base(SAMPLE_IDS.failed, 'corp-jira:PAY-101', {
      mode: 'implement',
      adapter: 'codex',
      repo: SAMPLE_REPO.name,
      state: 'failed',
      createdAt: minutes(180),
      startedAt: minutes(179),
      endedAt: minutes(159),
      stop: { reason: 'time', message: 'Stopped at the time limit of 20 minutes, before the agent finished.', fix: 'Raise the limit under Limits in the AI agents panel, or send a smaller piece of the item.' },
      startedOn: startedOn('corp-jira:PAY-101', 'codex', minutes(179), [...READ_TOOLS, 'codex sandbox'], SAMPLE_FINGERPRINT_BEFORE),
      transcript: [
        { at: minutes(180), kind: 'note', title: assignedLine('codex', 'implement') },
        { at: minutes(178), kind: 'activity', title: `Ran git clone --no-hardlinks <payments-core> . (exit 0)` },
        { at: minutes(177), kind: 'activity', title: `Ran git switch -c ${branchName(item('corp-jira:PAY-101'))} (exit 0)` },
        { at: minutes(159), kind: 'error', title: 'Stopped at the time limit of 20 minutes, before the agent finished.' },
      ],
    }),
    base(SAMPLE_IDS.inbox, SAMPLE_INBOX.item, {
      origin: 'tracker',
      trigger: `label ${SAMPLE_INBOX.label}`,
      adapter: null,
      waiting: 'start',
      createdAt: minutes(20),
      transcript: [{ at: minutes(20), kind: 'note', title: `Queued by the tracker (label ${SAMPLE_INBOX.label}); it starts only when a person presses Start.` }],
    }),
  ];
}

/** What the sample's scripted run says it is doing, step by step, for the card's live line. */
const STEPS_SAID: Record<AssignmentRecord['mode'], string[]> = {
  plan: ['Reading the item and what it links to', 'Checking for duplicates', 'Writing the plan'],
  investigate: ['Reading the item and what it links to', 'Reading its code reviews and builds', 'Writing the report'],
  implement: ['Reading the plan and the code', 'Making the change and adding a test', 'Running the build and the tests'],
  verify: ['Building what the branch holds', 'Running the tests', 'Trying it out'],
};

/**
 * Canned results for a run started in the sample, a step every `delay` ms: it says what it is doing through
 * `progress`, as a real run does, and ends with a summary; a plan run hands back a plan, a build a small change on
 * `toil/<key>`, a check what to look at by hand.
 * `criteriaField` names a Toil project's acceptance criteria field for an area, where a canned fix writes.
 */
export function scriptedRunner(delay = 600, criteriaField: (toilProject: string, area: string) => string | null = () => null): Runner {
  const wait = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => (clearTimeout(t), reject(new Error('Stopped.'))), { once: true });
    });
  return {
    adapters: (): AdapterChoice[] =>
      (['claude', 'copilot', 'codex'] as const).map((name) => ({ name, label: ADAPTER_NAME[name], problem: null, implement: name === 'codex' ? null : `${ADAPTER_NAME[name]} can't implement or verify through Toil UI on this computer: its CLI has no sandbox Toil UI can hold it to here.` })),
    preferred: () => 'codex',
    async run(ctx: RunContext): Promise<RunResult> {
      const { assignment: a, item, signal } = ctx;
      const said = STEPS_SAID[a.mode];
      ctx.record({ kind: 'prompt', title: 'Task', detail: `${a.mode} [[${item.id}]] (sample: no model is asked)` });
      ctx.progress?.(said[0]!);
      await wait(delay, signal);
      ctx.record({ kind: 'tool', title: 'Called: owi_get', detail: JSON.stringify({ id: item.id }) });
      ctx.progress?.(said[1]!);
      await wait(delay, signal);
      ctx.record({ kind: 'tool', title: 'Called: owi_similar', detail: JSON.stringify({ id: item.id }) });
      ctx.progress?.(said[2]!);
      await wait(delay, signal);
      const cite = `[[${item.id}]]`;
      const key = item.source.key;
      const usage = sampleAnswerUsage(a.id, 1, a.toilProject);
      if (a.rules?.length) {
        const fix = ruleFix(a.toilProject, item, a.rules, criteriaField(a.toilProject, item.source.area));
        return {
          report: { parts: [{ text: fix.said }], citations: [item.id], unverified: [], warnings: [] },
          proposals: [fix.proposal],
          questions: fix.questions,
          usage,
          startedOn: startedOn(item.id, a.adapter!, FIXTURE_NOW, READ_TOOLS),
          branch: null,
        };
      }
      if (a.mode === 'implement') {
        const repo = a.repo ?? SAMPLE_REPO.name;
        const folder = worktreeOf(a.toilProject, repo, item);
        ctx.worktree?.({ folder, branch: branchName(item), repo });
        return {
          report: null,
          proposals: [],
          questions: [],
          usage,
          startedOn: startedOn(item.id, a.adapter!, FIXTURE_NOW, CODE_TOOLS),
          branch: sampleBranch(a.toilProject, repo, item),
          plan: { storage: 'repo', name: planPath(key), date: day(FIXTURE_NOW), text: samplePlanText(item) },
          summary: { text: `The sample's canned build of ${cite}: one line changed and one test added, on ${branchName(item)}. A real run builds from the plan and runs the project's own build and tests; this one ran nothing.`, outcome: 'done', toCheck: ['Read the diff before you commit it.', 'Try the change by hand where the tests cannot reach.'] },
        };
      }
      if (a.mode === 'verify') {
        return {
          report: null,
          proposals: [],
          questions: [],
          usage,
          startedOn: startedOn(item.id, a.adapter!, FIXTURE_NOW, CODE_TOOLS),
          branch: null,
          plan: { storage: 'repo', name: planPath(key), date: day(FIXTURE_NOW), text: samplePlanText(item) },
          summary: { text: `The sample's canned check of ${cite}: a real run builds what ${branchName(item)} holds, runs its tests and tries it out; this one ran nothing.`, outcome: 'done', toCheck: ['Pay with a saved card in staging and see one charge on the statement.', 'A declined card shows the reason, and nothing is charged.'] },
        };
      }
      const plan = a.mode === 'plan';
      const report = {
        parts: [{ text: plan ? `${cite}: the sample's canned plan run. A real run drafts criteria and an estimate from the item and what it links to, and writes a plan for building it.` : `${cite} is ${item.status ?? 'open'}. This is the sample's canned report; a real run reads the Toil project's sources and cites each one.` }],
        citations: [item.id],
        unverified: [],
        warnings: [],
      };
      const proposals: Proposal[] =
        plan && item.source.area === 'jira'
          ? refineProposals(a.toilProject, item)
          : a.mode === 'investigate' && item.source.area === 'jira'
            ? [{ id: `agent:${item.id}:comment:report`, from: 'agent', item: item.id, title: `Post the report as a comment on ${key}`, reason: 'The investigation above, as one comment.', command: 'jira issue comment', input: { toilProject: a.toilProject, key, body: report.parts[0]!.text.replace(/\[\[([^\]]+)\]\]/g, '$1') }, note: null }]
            : [];
      return {
        report,
        proposals,
        questions: plan ? ['Is this sample question answered by the item itself?'] : [],
        usage,
        startedOn: startedOn(item.id, a.adapter!, FIXTURE_NOW, READ_TOOLS),
        branch: null,
        ...(plan
          ? {
              plan: samplePlan(item, a.repo, FIXTURE_NOW),
              summary: { text: `The sample's canned plan for ${cite}: three steps and what done looks like. A real run writes it from the item, its links and the code.`, outcome: 'done' as const, toCheck: [] },
            }
          : {}),
      };
    },
  };
}

const memory = (seed: AssignmentRecord[]): Keeper => {
  const saved = new Map(seed.map((r) => [r.id, r]));
  return { load: () => [...saved.values()].map((r) => structuredClone(r)), save: (r) => void saved.set(r.id, structuredClone(r)) };
};

/** Applying in the sample: refused, as the sample has no tracker to change. */
const refuse = (command: string): Envelope =>
  ({ ok: false, data: null, error: { code: 'WRITE_DISABLED', message: `This is sample data, so toil ${command} wasn't run: there is no tracker to change.`, fix: 'Start toil-ui on your own Toil projects to apply proposals.' }, meta: { command, durationMs: 0, version: 'sample', contractVersion: 1 } }) as Envelope;

export interface SampleQueue {
  queue: AssignmentQueue;
  /** Resolves once the sample toil projects are loaded; the queue reads their items from then on. */
  ready: Promise<void>;
}

/** What the sample keeps for a toil project's agent work: the sandbox on, so its consent screen can be seen, and plans where the default puts them. */
export function sampleTask(toilProject: string, repos: number): TaskSettings & { storage: PlanStorage } {
  const mine = toilProject === 'card-payments';
  return { planStorage: null, sandbox: true, instructions: mine ? SAMPLE_INSTRUCTIONS : null, instructionsAt: mine ? minutes(1440) : null, storage: defaultPlanStorage(repos) };
}

/** The sample's queue: the real one, on the sample's items, its seeds and the scripted runner. */
export function sampleQueue(execute: Execute = fixtureExecute().execute, o: { delay?: number; now?: () => string; restartNeeded?: () => string | null } = {}): SampleQueue {
  const rules = fixtureStandards(execute);
  const data = new Map<string, ToilProjectData>();
  let seq = 0;
  // The sample's clock starts at its own fixed day and runs from there, so seeds and new runs share one timeline.
  const loaded = Date.now();
  const clock = () => new Date(Date.parse(FIXTURE_NOW) + (Date.now() - loaded)).toISOString();
  const now = o.now ?? clock;
  const repos = (toilProject: string) => (toilProject === 'card-payments' ? [{ ...SAMPLE_REPO, cloned: true }] : []);
  let queue!: AssignmentQueue;
  const ready = (async () => {
    for (const name of ['card-payments', 'settlement', 'checkout-web']) data.set(name, await loadToilProject(execute, name));
    queue = new AssignmentQueue({
      keeper: memory(sampleRecords(data.get('card-payments')!)),
      runner: scriptedRunner(o.delay, (toilProject, area) => data.get(toilProject)?.readiness.areas[area]?.acceptanceField ?? null),
      items: (toilProject) => {
        const items = data.get(toilProject)?.items ?? null;
        return items?.map((i) => (i.id === SAMPLE_INBOX.item ? { ...i, labels: [...i.labels, SAMPLE_INBOX.label] } : i)) ?? null;
      },
      people: async (toilProject) => data.get(toilProject)?.people ?? [],
      repos: async (toilProject) => repos(toilProject),
      apply: async (_a, p) => refuse(p.command ?? 'that'),
      ruleFor: (toilProject, item, standard, rule) => rules.ruleFor(toilProject, item, standard, rule),
      settings: () => SAMPLE_ASSIGN_SETTINGS,
      current: () => SAMPLE_FINGERPRINT_NOW,
      task: async (toilProject) => sampleTask(toilProject, repos(toilProject).length),
      // What the last sync and the queue itself can tell, as everywhere; and, as the server does from its own files, whether the item has a plan to build from.
      findings: async ({ toilProject, item, mode, repo, others }): Promise<Finding[]> => {
        const found = findingsFor({ item, mode, items: data.get(toilProject)?.items ?? [], others, repo });
        const planned = queue.all().some((a) => a.toilProject === toilProject && a.item === item.id && Boolean(a.plan?.text));
        if (mode === 'implement' && !planned) found.push({ kind: 'no-plan', level: 'warn', text: `${item.source.key} has no plan yet, so the agent would work from the item alone.`, fix: 'Plan it first, or start anyway.' });
        return found;
      },
      // Nothing is committed, pushed or written anywhere: the sample keeps what these would have done in memory, and the drawer says so beside each (it knows it shows sample data).
      commit: async (a) => ({ ...a.branch!, files: [], diff: null, commits: [...(a.branch!.commits ?? []), { at: now(), commit: null }] }),
      push: async (a) => ({ ...a.branch!, pushed: { at: now(), remote: a.branch!.remote ?? SAMPLE_REMOTE } }),
      keepPlan: async (a) => ({ ...a.plan!, storage: 'private', name: planFileName(a.plan!.date), waiting: null }),
      ...(o.restartNeeded ? { restartNeeded: o.restartNeeded } : {}),
      now,
      newId: () => `sample-new-${String(++seq).padStart(8, '0')}`,
      sample: true,
    });
  })();
  return {
    get queue() {
      return queue;
    },
    ready,
  };
}

/** The preview's AssignmentsApi: the sample queue, in the page. Its task settings can't be saved, so `saveTask` and `draftInstructions` are absent, as on `toil-ui --sample`. */
export function fixtureAssignments(o: { delay?: number } = {}): AssignmentsApi {
  const s = sampleQueue(fixtureExecute().execute, o);
  const q = async () => (await s.ready, s.queue);
  return {
    disabled: null,
    list: async (toilProject, o) => (await q()).list(toilProject, o),
    get: async (id) => (await q()).read(id),
    assign: async (r) => (await q()).assign(r),
    start: async (id, adapter, consent, repo) => (await q()).start(id, adapter, consent, repo),
    findings: async (r, except) => (await q()).findings(r, except),
    answer: async (id, text) => (await q()).answer(id, text),
    keepPlan: async (id) => (await q()).keepPlan(id),
    commit: async (id) => (await q()).commit(id),
    push: async (id) => (await q()).push(id),
    cancel: async (id) => (await q()).cancel(id),
    apply: async (id, p) => (await q()).apply(id, p),
    dismiss: async (id, p) => (await q()).dismiss(id, p),
    finish: async (id) => (await q()).finish(id),
    renew: async (id) => (await q()).renew(id),
    async events(_since, onEvent, signal) {
      // The sample's queue lives in the page, so its events are only ever what happens next.
      const stop = (await q()).subscribe(onEvent);
      await new Promise<void>((done) => (signal.aborted ? done() : signal.addEventListener('abort', () => done(), { once: true })));
      stop();
    },
  };
}
