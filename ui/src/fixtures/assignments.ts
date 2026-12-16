/**
 * The sample's assignments (#293): the real queue (src/assign/queue.ts) on
 * the sample toil projects, with a scripted runner in place of a model, for the
 * site preview, `toil-ui --sample` and the layout check. It seeds card-payments'
 * items along today's journey (#697, #709), so every state the board's drawer
 * has can be seen: an investigation working, with its live line; a Refine whose
 * rewrite waits to be applied; a Plan, then a build that stopped on a question of
 * its own; a Plan, then a build that ran out of time on the build before an
 * update, which Renew starts again once a person presses Start; a Plan, then a
 * build with a small change waiting for Commit; and an investigation whose
 * comment was applied. PAY-107 has
 * no run, so the whole journey can be walked from its first press, and so can
 * every sample-team item. A run started here takes a few seconds and
 * ends with canned output; applying a Jira field proposal is kept by the
 * sample and laid over the item (fixtures/sample-writes.ts), anything else is
 * played as applied with nothing run, and Commit, Push and keeping a plan happen in the page's memory only, and
 * say that too. The sandbox is on for the sample's toil projects, so the
 * consent screen can be seen; no command runs behind it.
 * Rehearsal footage, clearly labelled, with the extras in costume.
 */

import { loadToilProject, type ToilProjectData } from '../load.ts';
import type { Proposal } from '../proposal.ts';
import type { Envelope, Execute, WorkItem } from '../toil.ts';
import { ADAPTER_NAME, answerWords, branchName, planFileName, planPath, proposalDiff, stepWord, writesPlan, type AdapterChoice, type AssignAdapter, type AssignMode, type AssignedRule, type Assignment, type AssignmentRecord, type AssignmentsApi, type AssignSettings, type Branch, type Finding, type Interview, type InterviewQuestion, type Plan, type PlanStorage, type StartedOn, type TaskSettings } from '../assign/model.ts';
import { AssignmentQueue, type Keeper, type RunContext, type RunResult, type Runner } from '../assign/queue.ts';
import { findingsFor } from '../assign/checks.ts';
import { stepsOf, taskFrom } from '../assign/steps.ts';
import { FIXTURE_NOW, fixtureExecute } from './execute.ts';
import { sampleAnswerUsage } from './model-usage.ts';
import { fixtureStandards } from './standards.ts';
import { keepsAsSampleWrite, SAMPLE_WRITE_NOTE } from './sample-writes.ts';
import { TOIL_PROJECTS } from './toil-projects.ts';
import { standardTitle } from '../rules.ts';
import type { Fingerprint } from '../fingerprint.ts';

/** A sample transcript's first line, worded as the queue words a real one (assign/queue.ts): the step by its on-screen name, never the mode's id. */
const assignedLine = (adapter: AssignAdapter, mode: AssignMode, consent = false): string => `Sent by a person in Toil UI to ${ADAPTER_NAME[adapter]}, to ${stepWord(mode).toLowerCase()}${consent ? ', with their yes to the sandbox for this run' : ''}.`;

export const SAMPLE_ASSIGN_SETTINGS: AssignSettings = { concurrent: 2, timeLimitMinutes: 20 };

/** The sample's one repository, and where a push of a task's branch would go. */
export const SAMPLE_REPO = { name: 'payments-core', path: '~/src/payments-core' };
/** The https address of the sample repository on its Bitbucket Data Center, the host its Toil project's remote names, so the sample's push offers a code review there. */
export const SAMPLE_REMOTE = 'https://bitbucket.imagile.dev/scm/pay/payments-core.git';

/**
 * The repository each sample Toil project's tasks work in, and where a push would go: card-payments' payments-core, and
 * sample-team's own (from its toil project file), so its items can be built and checked as card-payments' are. The
 * other two have none, so their plans wait on the item and nothing is built.
 */
export function sampleRepoOf(toilProject: string): { name: string; path: string; remote: string } | null {
  if (toilProject === 'card-payments') return { ...SAMPLE_REPO, remote: SAMPLE_REMOTE };
  if (toilProject !== 'sample-team') return null;
  const repo = TOIL_PROJECTS.find((d) => d.name === toilProject)?.repos[0];
  return repo ? { name: repo.name, path: `~/src/${repo.name}`, remote: repo.remotes[0] ?? SAMPLE_REMOTE } : null;
}
/** The project instructions the sample's card-payments has saved in its step settings, so its settings show some. */
export { SAMPLE_INSTRUCTIONS } from './toil-projects.ts';
/** The seeded assignments the drawer's states are shown on (the layout check and the tests open these). */
export const SAMPLE_IDS = {
  working: 'sample-working-0001',
  proposals: 'sample-needsyou-0002',
  applied: 'sample-done-00000003',
  failed: 'sample-failed-0000004',
  ask: 'sample-ask-000000006',
  plan: 'sample-plan-00000007',
  built: 'sample-built-0000008',
  askPlan: 'sample-plan-00000009',
  builtPlan: 'sample-plan-00000010',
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

/**
 * What a sample Toil project's work is about, so its canned Refine, Plan, Implement and Verify talk about its own code:
 * card-payments is a payments gateway, sample-team a web shop, and the other two get words that fit any codebase.
 */
interface Flavour {
  /** Who an item is for, each with why ("…, so that …"), and the same without the why. */
  who: [string, string, string];
  whoPlain: [string, string, string];
  /** How someone would know it works, as the interview suggests it: outcomes joined by commas and "and". */
  works: string;
  /** The Given of a scenario when nobody said who. */
  given: string;
  /** The folder of the code an item touches, by words in its title, else the codebase's main folder. */
  folder: (title: string) => string;
  /** What the plan's steps say beyond the folder, and what it leaves alone. */
  guard: string;
  done: string;
  notIn: string;
  /** What Verify leaves to check by hand. */
  byHand: [string, string];
}

const FLAVOURS: Record<string, Flavour> = {
  'card-payments': {
    who: ['A customer paying by card at checkout, so that paying takes one try.', 'A merchant reading their payments report, so that the totals match their bank.', 'The support team answering a payment question, so that they can answer in one reply.'],
    whoPlain: ['A customer paying by card at checkout.', 'A merchant reading their payments report.', 'The support team answering a payment question.'],
    works: 'The payment goes through once, the customer sees a receipt, and a failure shows its reason with nothing charged.',
    given: 'a customer at checkout',
    folder: (t) => (/refund/i.test(t) ? 'src/gateway/refund' : /retr|declin/i.test(t) ? 'src/gateway/retry' : /token|vault|card/i.test(t) ? 'src/vault' : /report|merchant/i.test(t) ? 'src/reports' : /settle/i.test(t) ? 'src/settlement' : 'src/gateway'),
    guard: 'Log a failure with its reason and no card data.',
    done: 'It works for every card scheme the gateway takes.',
    notIn: "The merchant report: it reads the same data and needs no change.",
    byHand: ['Pay with a saved card in staging and see one charge on the statement.', 'A declined card shows the reason, and nothing is charged.'],
  },
  'sample-team': {
    who: ['A shopper at checkout, so that buying takes one go.', "A store manager reading the orders page, so that the day's orders add up.", 'The support team answering an order question, so that they can answer in one reply.'],
    whoPlain: ['A shopper at checkout.', 'A store manager reading the orders page.', 'The support team answering an order question.'],
    works: 'The shopper sees the change on the page, the order goes through once, and a failure says what went wrong with nothing charged.',
    given: 'a shopper on the store',
    folder: (t) =>
      /wish/i.test(t) ? 'src/wishlist' : /gift|receipt|order|refund|return|export|invoice|subscription/i.test(t) ? 'src/orders' : /checkout|basket|cart|pay|coupon|discount|card/i.test(t) ? 'src/checkout' : /search|product|catalog|compare|review|categor|bundle/i.test(t) ? 'src/catalog' : /loyal|reward|tier|points/i.test(t) ? 'src/loyalty' : /email|notif/i.test(t) ? 'src/notifications' : 'src/shop',
    guard: "Keep the store's pages working for a shopper who is part-way through an order.",
    done: 'It works on a phone as well as on a desktop.',
    notIn: 'The admin reports: they read the same orders and need no change.',
    byHand: ['Try it on the store in staging, on a phone and on a desktop.', 'An order part-way through checkout still goes through.'],
  },
};
const PLAIN_FLAVOUR: Flavour = {
  who: ['The person who asked for it, so that their work takes fewer steps.', 'The team that runs it, so that a failure is easy to find.', 'Whoever reads its results, so that they can trust them.'],
  whoPlain: ['The person who asked for it.', 'The team that runs it.', 'Whoever reads its results.'],
  works: 'It does what the item asks, a test covers it, and a failure says what went wrong.',
  given: 'the person who asked for it',
  folder: () => 'src',
  guard: 'Keep what already calls this code working as it does.',
  done: 'It does what the item asks, end to end.',
  notIn: 'Anything the item does not name.',
  byHand: ['Try it by hand where the tests cannot reach.', 'What already used this code still works.'],
};
const flavourOf = (toilProject: string): Flavour => FLAVOURS[toilProject] ?? PLAIN_FLAVOUR;

/** The repository a sample Toil project's code is in, by name, for a source the interview cites. */
const repoNameOf = (toilProject: string) => sampleRepoOf(toilProject)?.name ?? TOIL_PROJECTS.find((d) => d.name === toilProject)?.repos[0]?.name ?? 'the code';

/** A file name from an item's title: its first few words that say something, in kebab case. */
function slugOf(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !['a', 'an', 'the', 'for', 'with', 'of', 'to', 'on', 'and', 'in', 'by'].includes(w));
  return words.slice(0, 3).join('-') || 'change';
}

/** The files the sample's build changes for an item: one in the folder its title points to, and its test. */
export function sampleFiles(toilProject: string, item: Pick<WorkItem, 'title'>): { code: string; test: string } {
  const folder = flavourOf(toilProject).folder(item.title);
  const slug = slugOf(item.title);
  // A folder named for one file (src/gateway/refund) holds that file; any other gets one named after the item.
  const code = /\/(refund|retry)$/.test(folder) ? `${folder}.ts` : `${folder}/${slug}.ts`;
  return { code, test: code.replace(/^src\//, 'test/').replace(/\.ts$/, '.test.ts') };
}

/** The sample's canned plan for one item: the shape a real one has, in a dozen lines, about its own Toil project's code. */
export function samplePlanText(item: WorkItem, toilProject = 'card-payments'): string {
  const key = item.source.key;
  const f = flavourOf(toilProject);
  const files = sampleFiles(toilProject, item);
  const folder = files.code.replace(/\/[^/]+$/, '');
  return [
    `# Plan for ${key}: ${item.title}`,
    '',
    '## What to build',
    `${item.title}, behind the existing interface of ${folder}, so nothing that calls it changes.`,
    '',
    '## Steps',
    `1. Add the change in ${files.code}, with its failure path.`,
    `2. Cover the usual path and one failure in ${files.test}.`,
    `3. ${f.guard}`,
    '',
    '## Done when',
    `- ${f.done}`,
    '- The tests pass, and the new ones fail without the change.',
    '',
    '## Not in this plan',
    `- ${f.notIn}`,
  ].join('\n');
}

/** The sample's plan as a run hands it back: in the repository where the task has one, else waiting, since the sample has no work item to attach it to. */
function samplePlan(item: WorkItem, repo: string | null, at: string, toilProject = 'card-payments'): Plan {
  if (repo) return { storage: 'repo', name: planPath(item.source.key), date: day(at), text: samplePlanText(item, toilProject) };
  return { storage: 'item', name: planFileName(day(at)), date: day(at), text: samplePlanText(item, toilProject), waiting: `This is sample data, so there is no work item to attach the plan to.` };
}

/**
 * The small change the sample's build leaves in its worktree: two files, not committed, named for the item (its folder
 * from its title, ./assignments.ts `sampleFiles`), so a wishlist item's build doesn't touch a refund. The one worked
 * change is the refund rounding fix, for the refund item it was written for.
 */
export function sampleBranch(toilProject: string, repo: string, item: WorkItem): Branch {
  const files = sampleFiles(toilProject, item);
  const refund = files.code === 'src/gateway/refund.ts';
  const name = files.code.replace(/^.*\//, '').replace(/\.ts$/, '').replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
  return {
    name: branchName(item),
    repo,
    folder: worktreeOf(toilProject, repo, item),
    onBranch: true,
    files: [
      { path: files.code, status: 'modified' },
      { path: files.test, status: 'modified' },
    ],
    hidden: [],
    cut: false,
    diff: refund ? REFUND_DIFF : [
      `diff --git a/${files.code} b/${files.code}`,
      `--- a/${files.code}`,
      `+++ b/${files.code}`,
      '@@ -1,4 +1,10 @@',
      ` // ${item.source.key}: ${item.title}`,
      '+',
      `+/** Whether ${item.title.charAt(0).toLowerCase()}${item.title.slice(1)} applies to this request: the change the plan asked for. */`,
      `+export function ${name}(enabled: boolean): boolean {`,
      '+  return enabled;',
      '+}',
      `diff --git a/${files.test} b/${files.test}`,
      `--- a/${files.test}`,
      `+++ b/${files.test}`,
      '@@ -1,3 +1,7 @@',
      `+  it("applies ${name} when it is on", () => {`,
      `+    expect(${name}(true)).toBe(true);`,
      '+  });',
    ].join('\n'),
    commits: [],
    pushed: null,
    remote: sampleRepoOf(toilProject)?.remote ?? SAMPLE_REMOTE,
  };
}

const REFUND_DIFF = [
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
].join('\n');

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

/** The same worked answer for a Toil project that keeps its criteria as a checklist. */
const WORKED_CHECKLIST: Record<string, { text: string[]; question: string; said: string }> = {
  'PAY-103': {
    text: ['- Confirming a payment with a saved card token charges the card once.', '- The customer sees a receipt.'],
    question: WORKED['PAY-103']!.question,
    said: 'as a checklist: confirming a payment with a saved card token charges the card once, and the customer sees a receipt. The item says nothing about a declined token, so that is asked as a question.',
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
  // A rule about acceptance criteria (gherkin's or acceptance-checklist's) is fixed in the Toil project's acceptance criteria field where it names one; the rest in the description.
  const field = r.standard === 'gherkin' || r.standard === 'acceptance-checklist' ? criteriaField : null;
  const key = item.source.key;
  const checklist = r.standard === 'acceptance-checklist';
  const worked = r.standard === 'gherkin' ? WORKED[key] : checklist ? WORKED_CHECKLIST[key] : undefined;
  const bug = r.standard === 'bug-repro';
  const text = worked
    ? worked.text.join('\n')
    : bug
      ? rules.flatMap((x) => [`## ${SECTION[x.rule] ?? x.name}`, x.rule === 'actual' ? item.title : x.rule === 'expected' ? '[the correct behaviour: see the question]' : '1. [the first step: see the question]', '']).join('\n')
      : r.standard === 'user-story'
        ? `As a [who gets the change: see the question], I want ${item.title.charAt(0).toLowerCase()}${item.title.slice(1)}, so that [why it matters to them: see the question].`
        : checklist
          ? [`- ${item.title} works for the person who asked for it.`, '- [what a person sees when it worked: see the question]'].join('\n')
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

/** The ticket rule sets a sample Toil project names, in its order: what its Refine asks about and writes to. */
export const sampleRuleSets = (toilProject: string): readonly string[] => TOIL_PROJECTS.find((d) => d.name === toilProject)?.standards?.use ?? [];

/** How the sample writes acceptance criteria: in the form the Toil project's ticket rules ask for, else a checklist. */
const criteriaShape = (use: readonly string[]): 'scenario' | 'checklist' => (use.includes('gherkin') && !use.includes('acceptance-checklist') ? 'scenario' : 'checklist');

/**
 * The sample's Refine interview: three questions a run that read the item, its parent and the code might ask, each with
 * why it matters and a suggestion with its source, and one it has nothing to suggest for, so "I don't know" has a use.
 * Each serves a ticket rule the item misses, named in its why, or one of the ready checks where no rule speaks to it.
 */
export function refineQuestions(item: WorkItem, use: readonly string[] = [], toilProject = 'card-payments'): InterviewQuestion[] {
  const f = flavourOf(toilProject);
  const criteriaRule = use.includes('acceptance-checklist') ? 'acceptance-checklist' : use.includes('gherkin') ? 'gherkin' : null;
  return [
    {
      question: use.includes('user-story') ? 'Who is this for, and why does it matter to them?' : 'Who is this for: who notices when it works?',
      why: use.includes('user-story') ? `Your ticket rule "${standardTitle('user-story')}" asks who gets the change and why.` : 'The story names who gets the change, so the criteria can test what they see.',
      // Where a rule asks why, the suggestion says why too, as "who, so that why", which the rewrite reads apart.
      suggestion: use.includes('user-story') ? f.who[0] : f.whoPlain[0],
      source: item.parent ?? item.id,
      choices: use.includes('user-story') ? [...f.who] : [...f.whoPlain],
    },
    {
      question: `How would someone know "${item.title}" works?`,
      why: criteriaRule ? `Your ticket rule "${standardTitle(criteriaRule)}" asks for these: each answer becomes ${criteriaShape(use) === 'scenario' ? 'one Then line of a scenario' : 'one line of the checklist'}.` : 'Each answer becomes one acceptance criterion a person can test.',
      suggestion: f.works,
      // The code it read, in the repository the Toil project's work lives in.
      source: `${repoNameOf(toilProject)}/${f.folder(item.title)}`,
      choices: [],
    },
    {
      question: 'What does this leave out?',
      why: 'Saying what is out of scope keeps the change small enough to build in one go.',
      suggestion: null,
      source: null,
      choices: [],
    },
  ];
}

/**
 * The rewrite the sample's Refine proposes from the answers: the story, the criteria in the form the Toil project's
 * ticket rules ask for (Given/When/Then for gherkin, a checklist otherwise), and what it leaves out. Toil UI's rules
 * check then judges it: criteria nobody could give leave the criteria rule missed, which the card says.
 */
export function refineRewrite(toilProject: string, item: WorkItem, round: Interview, criteriaField: string | null): { proposal: Proposal; questions: string[] } {
  const key = item.source.key;
  const said = round.questions.map((q, i) => ({ q, a: round.answers?.items[i] ?? { kind: 'unknown' as const, text: '' } }));
  const known = (i: number) => (said[i] && said[i].a.kind !== 'unknown' ? answerWords(said[i].q, said[i].a).replace(/\.$/, '') : null);
  // The first answer is who, and why when it says so ("…, so that …" or "… because …"), read apart.
  const [who = null, why = null] = known(0)?.split(/,?\s+(?:so that|because)\s+/i) ?? [];
  const works = known(1);
  const out = known(2);
  // Where nobody said why it matters, the story stops at what they want and the why is asked for: the sample invents no "so that".
  const want = `${item.title.charAt(0).toLowerCase()}${item.title.slice(1)}`;
  const story = who ? `As ${who.charAt(0).toLowerCase()}${who.slice(1)}, I want this: ${want}${why ? `, so that ${why}` : ''}.` : `${item.title}.`;
  const outcomes = works
    ? works
        .split(/,\s*(?:and\s+)?|\s+and\s+/)
        .map((c) => c.trim())
        .filter(Boolean)
    : [];
  const scenario = criteriaShape(sampleRuleSets(toilProject)) === 'scenario';
  const lower = (t: string) => `${t.charAt(0).toLowerCase()}${t.slice(1)}`;
  const criteria = !outcomes.length
    ? []
    : scenario
      ? [`Scenario: ${item.title}`, `  Given ${who ? lower(who) : flavourOf(toilProject).given}`, `  When they ${lower(item.title)}`, ...outcomes.map((c, i) => `  ${i === 0 ? 'Then' : 'And'} ${lower(c)}`)]
      : outcomes.map((c) => `- ${c.charAt(0).toUpperCase()}${c.slice(1)}.`);
  const description = [story, ...(criteriaField || !criteria.length ? [] : ['', 'Acceptance criteria:', ...criteria]), ...(out ? ['', 'Out of scope:', `- ${out}.`] : [])].join('\n');
  const jira = item.source.area.startsWith('jira');
  const questions = [
    ...(!who ? ['Who is this for? The story needs a who before the team plans it.'] : !why ? ['Why does this matter to them? The story has no "so that" until someone says.'] : []),
    ...(!works ? ['How would someone know it works? The rewrite has no acceptance criteria until someone says.'] : []),
    ...(!out ? ['What does this leave out? Nobody knew yet, so the rewrite says nothing about scope.'] : []),
  ];
  return {
    proposal: {
      id: `agent:${item.id}:refine`,
      from: 'agent',
      item: item.id,
      title: `Rewrite ${key}: ${[who ? 'the story' : null, criteria.length ? 'acceptance criteria' : null, out ? 'what is out of scope' : null].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1') || 'the description'}`,
      reason: `Rewrites [[${item.id}]] from what it says, your answers and the code it touches, so anyone can tell who it is for and when it is done.`,
      command: jira ? 'jira issue update' : null,
      input: jira ? { toilProject, key, description, ...(criteriaField && criteria.length ? { field: [`${criteriaField}=${criteria.join('\n')}`] } : {}) } : null,
      note: jira ? (criteriaField && criteria.length ? 'Replaces the description and the acceptance criteria.' : 'Replaces the description.') : 'The sample proposes this for Jira items only; make the change by hand.',
    },
    questions,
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
  const p101 = item('corp-jira:PAY-101');
  const p102 = item('corp-jira:PAY-102');
  const p103 = item('corp-jira:PAY-103');
  const p104 = item('corp-jira:PAY-104');
  // PAY-102's Refine: its interview, answered, and the rewrite drafted from the answers, as a run of it ends today.
  const use = sampleRuleSets('card-payments');
  const questions = refineQuestions(p102, use, 'card-payments');
  const round: Interview = {
    questions,
    at: minutes(53),
    answers: {
      items: [
        { kind: 'edit', text: 'A returning customer, so that they can pay again without typing their card number' },
        { kind: 'edit', text: 'A token charged twice with the same idempotency key is charged once, the second charge is declined, and no card number reaches the vault' },
        { kind: 'edit', text: `Charging the stored token, which is ${p103.source.key}` },
      ],
      at: minutes(50),
    },
  };
  const rewrite = refineRewrite('card-payments', p102, round, cards.readiness.areas.jira?.acceptanceField ?? null);
  const rewritten = { ...rewrite.proposal, status: 'pending' as const, diff: proposalDiff(rewrite.proposal, p102) };
  /** A finished Plan, kept in the repository: what the build on the same item started from. */
  const donePlan = (id: string, it: WorkItem, ago: number, adapter: AssignAdapter, said: string) =>
    base(id, it.id, {
      mode: 'plan',
      adapter,
      repo: SAMPLE_REPO.name,
      state: 'done',
      createdAt: minutes(ago),
      startedAt: minutes(ago - 1),
      endedAt: minutes(ago - 6),
      summary: { text: said, outcome: 'done', toCheck: ['That the three steps are the ones the team would take.'], at: minutes(ago - 6) },
      plan: { storage: 'repo', name: planPath(it.source.key), date: day(minutes(ago - 6)), text: samplePlanText(it) },
      worktree: { folder: worktreeOf('card-payments', SAMPLE_REPO.name, it), branch: branchName(it), repo: SAMPLE_REPO.name },
      usage: sampleAnswerUsage(id, 1, 'card-payments', minutes(ago - 6)),
      startedOn: startedOn(it.id, adapter, minutes(ago - 1), [...READ_TOOLS, 'progress', 'ask', 'finish']),
      transcript: [
        { at: minutes(ago), kind: 'note', title: assignedLine(adapter, 'plan') },
        { at: minutes(ago - 1), kind: 'note', title: `Started on ${ADAPTER_NAME[adapter]}, with a time limit of 20 minutes.` },
        { at: minutes(ago - 2), kind: 'activity', title: `Now: Reading ${it.source.key} and what it links to` },
        { at: minutes(ago - 4), kind: 'activity', title: 'Now: Writing the plan' },
        { at: minutes(ago - 6), kind: 'note', title: `Kept the plan at ${planPath(it.source.key)} on ${branchName(it)}.` },
      ],
    });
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
    donePlan(SAMPLE_IDS.askPlan, p103, 600, 'codex', `Wrote a plan for ${J(103)}: charge the stored token through the gateway's existing interface, in three steps. It waits on ${J(102)}, which stores the tokens.`),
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
    donePlan(SAMPLE_IDS.builtPlan, p104, 300, 'claude', `Wrote a plan for ${J(104)}: round a refund total to the nearest cent in one place, with a test that fails without it.`),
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
    // A Refine whose interview was answered and whose rewrite waits to be applied: the Plan step comes after it.
    base(SAMPLE_IDS.proposals, 'corp-jira:PAY-102', {
      mode: 'refine',
      withPlan: false,
      state: 'needs-you',
      createdAt: minutes(55),
      startedAt: minutes(54),
      endedAt: minutes(48),
      report: {
        parts: [{ text: `${J(102)} rewritten from its own words and your answers: the story, its acceptance criteria and what it leaves out. It blocks ${J(101)} and ${J(103)}, so its criteria decide when both can start. The Plan step comes next.` }],
        citations: ['corp-jira:PAY-102', 'corp-jira:PAY-101', 'corp-jira:PAY-103'],
        unverified: [],
        warnings: [],
      },
      interviewed: [round],
      questions: [...rewrite.questions, `Which vault holds the tokens in staging, which ${J(103)} reads as well: the shared one, or a vault of its own?`],
      proposals: [rewritten],
      usage: sampleAnswerUsage(SAMPLE_IDS.proposals, 1, 'card-payments', minutes(48)),
      startedOn: startedOn('corp-jira:PAY-102', 'codex', minutes(54), [...READ_TOOLS, 'code_files', 'code_search', 'code_read'], SAMPLE_FINGERPRINT_BEFORE),
      transcript: [
        { at: minutes(55), kind: 'note', title: assignedLine('codex', 'refine') },
        { at: minutes(54), kind: 'note', title: 'Started on Codex, with a time limit of 20 minutes.' },
        { at: minutes(53), kind: 'tool', title: 'Called: owi_similar', detail: '{"id":"corp-jira:PAY-102"}' },
        { at: minutes(53), kind: 'note', title: `The agent asked ${questions.length} questions and stopped until they are answered.` },
        { at: minutes(50), kind: 'note', title: 'Answered by a person in Toil UI; waiting for a free slot.' },
        { at: minutes(49), kind: 'tool', title: 'Called: proposal_fields', detail: '{"command":"jira issue update"}' },
        { at: minutes(48), kind: 'proposal', title: `Proposed: ${rewritten.title}` },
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
        parts: [{ text: `${J(98)} shipped the decline codes in the merchant report; nothing in the sprint depends on it, and no code review on it is open.` }],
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
  ];
}

/** What the sample's scripted run says it is doing, step by step, for the card's live line. */
const STEPS_SAID: Record<AssignmentRecord['mode'], string[]> = {
  refine: ['Reading the item and what it links to', 'Checking for duplicates and reading the code', 'Writing the questions'],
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
export function scriptedRunner(delay = 600, criteriaField: (toilProject: string, area: string) => string | null = () => null, /** The branch a Verify works on: the task's Implement's, as the real runner reads it from the task's folder. */ builtBranch: (a: Assignment) => Branch | null = () => null): Runner {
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
      if (a.mode === 'refine' && !a.rules?.length) {
        const answered = a.interviewed?.filter((r) => r.answers) ?? [];
        const ran = { usage, startedOn: startedOn(item.id, a.adapter!, FIXTURE_NOW, [...READ_TOOLS, 'code_files', 'code_search', 'code_read']), branch: null };
        // The first run reads and asks; the one the answers start drafts.
        if (!answered.length) return { report: { parts: [{ text: `Asked three questions about ${cite}: who it is for, how anyone would know it works, and what it leaves out. The sample's canned interview; a real run asks only what the item, its neighbours and the code don't settle.` }], citations: [item.id], unverified: [], warnings: [] }, proposals: [], questions: [], interview: refineQuestions(item, sampleRuleSets(a.toilProject), a.toilProject), ...ran };
        const rewrite = refineRewrite(a.toilProject, item, answered.at(-1)!, criteriaField(a.toilProject, item.source.area));
        const planned = writesPlan(a);
        return {
          report: { parts: [{ text: `${cite} rewritten from its own words and your answers: the story, its acceptance criteria and what it leaves out.${planned ? ' Then the plan, built on that rewrite.' : ' The Plan step comes next.'}` }], citations: [item.id], unverified: [], warnings: [] },
          proposals: [rewrite.proposal],
          questions: rewrite.questions,
          ...ran,
          ...(planned ? { plan: samplePlan(item, a.repo, FIXTURE_NOW, a.toilProject) } : {}),
          summary: { text: `The sample's canned Refine of ${cite}: a rewrite of the item${planned ? ', and a plan built on it' : ''}. A real run writes it from the item, your answers and the code.`, outcome: rewrite.questions.length ? 'partial' : 'done', toCheck: ['Read the rewrite before you apply it.'] },
        };
      }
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
        const repo = a.repo ?? sampleRepoOf(a.toilProject)?.name ?? SAMPLE_REPO.name;
        const folder = worktreeOf(a.toilProject, repo, item);
        ctx.worktree?.({ folder, branch: branchName(item), repo });
        return {
          report: null,
          proposals: [],
          questions: [],
          usage,
          startedOn: startedOn(item.id, a.adapter!, FIXTURE_NOW, CODE_TOOLS),
          branch: sampleBranch(a.toilProject, repo, item),
          plan: { storage: 'repo', name: planPath(key), date: day(FIXTURE_NOW), text: samplePlanText(item, a.toilProject) },
          summary: { text: `The sample's canned build of ${cite}: one line changed and one test added, on ${branchName(item)}. A real run builds from the plan and runs the project's own build and tests; this one ran nothing.`, outcome: 'done', toCheck: ['Read the diff before you commit it.', 'Try the change by hand where the tests cannot reach.'] },
        };
      }
      if (a.mode === 'verify') {
        // Verify works in Implement's folder, on its branch, and ends with that branch as it stands, as the real runner does.
        const built = builtBranch(a);
        if (built) ctx.worktree?.({ folder: built.folder, branch: built.name, repo: built.repo });
        return {
          report: null,
          proposals: [],
          questions: [],
          usage,
          startedOn: startedOn(item.id, a.adapter!, FIXTURE_NOW, CODE_TOOLS),
          branch: built ? { ...built, onBranch: true } : null,
          plan: { storage: 'repo', name: planPath(key), date: day(FIXTURE_NOW), text: samplePlanText(item, a.toilProject) },
          summary: { text: `The sample's canned check of ${cite}: a real run builds what ${branchName(item)} holds, runs its tests and tries it out; this one ran nothing.`, outcome: 'done', toCheck: [...flavourOf(a.toilProject).byHand] },
        };
      }
      const plan = a.mode === 'plan';
      // A plan run returns the plan alone: it is "Planned", with nothing to apply. Rewriting the item is Refine's, so the
      // sample's Plan proposes no criteria of its own.
      const report = {
        parts: [{ text: plan ? `${cite} planned: three steps and what done looks like. The sample's canned plan run; a real run writes it from the item, its links and the code.` : `${cite} is ${item.status ?? 'open'}. This is the sample's canned report; a real run reads the Toil project's sources and cites each one.` }],
        citations: [item.id],
        unverified: [],
        warnings: [],
      };
      const proposals: Proposal[] =
        a.mode === 'investigate' && item.source.area === 'jira'
            ? [{ id: `agent:${item.id}:comment:report`, from: 'agent', item: item.id, title: `Post the report as a comment on ${key}`, reason: 'The investigation above, as one comment.', command: 'jira issue comment', input: { toilProject: a.toilProject, key, body: report.parts[0]!.text.replace(/\[\[([^\]]+)\]\]/g, '$1') }, note: null }]
            : [];
      return {
        report,
        proposals,
        questions: [],
        usage,
        startedOn: startedOn(item.id, a.adapter!, FIXTURE_NOW, READ_TOOLS),
        branch: null,
        ...(plan
          ? {
              plan: samplePlan(item, a.repo, FIXTURE_NOW, a.toilProject),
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

/**
 * A proposal the sample has nothing to lay over (a comment, a code review): played as applied, with nothing kept and
 * nothing run, and the warning saying so; the drawer says it is sample data beside the outcome (assign/proposals.tsx).
 */
const played = (command: string): Envelope =>
  ({ ok: true, data: null, error: null, meta: { command, durationMs: 0, version: 'sample', contractVersion: 1, warnings: [{ code: 'SAMPLE_WRITE', message: SAMPLE_WRITE_NOTE }] } }) as Envelope;

export interface SampleQueue {
  queue: AssignmentQueue;
  /** Resolves once the sample toil projects are loaded; the queue reads their items from then on. */
  ready: Promise<void>;
}

/** A sample toil project's agent settings: its step settings as its file holds them, and the sandbox on, so its consent screen can be seen. */
export function sampleTask(toilProject: string, repos: number): TaskSettings & { storage: PlanStorage } {
  return taskFrom(stepsOf({ toilProject: TOIL_PROJECTS.find((d) => d.name === toilProject) }), { sandbox: true, old: {} }, repos);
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
  const repos = (toilProject: string) => {
    const repo = sampleRepoOf(toilProject);
    return repo ? [{ name: repo.name, path: repo.path, cloned: true }] : [];
  };
  let queue!: AssignmentQueue;
  const ready = (async () => {
    // Every sample Toil project, sample-team first among them, so any item a person sends has its record here.
    for (const { name } of TOIL_PROJECTS) data.set(name, await loadToilProject(execute, name));
    queue = new AssignmentQueue({
      keeper: memory(sampleRecords(data.get('card-payments')!)),
      runner: scriptedRunner(
        o.delay,
        (toilProject, area) => data.get(toilProject)?.readiness.areas[area]?.acceptanceField ?? null,
        (a) => queue.all().find((x) => x.toilProject === a.toilProject && x.item === a.item && x.mode === 'implement' && x.branch)?.branch ?? null,
      ),
      items: (toilProject) => data.get(toilProject)?.items ?? null,
      repos: async (toilProject) => repos(toilProject),
      // A proposal's write is the sample's own (fixtures/sample-writes.ts): kept, laid over the item as last read, and
      // read again here, so the queue, the Ready check and the ticket rules all see the rewrite. Nothing leaves this computer.
      apply: async (a, p) => {
        if (!p.command || !p.input || !keepsAsSampleWrite(p.command, p.input)) return played(p.command ?? 'that');
        const done = await execute(p.command, { ...p.input, allowWrite: true }, { caller: 'toil-ui' });
        if (done.ok) data.set(a.toilProject, await loadToilProject(execute, a.toilProject));
        return done;
      },
      ruleFor: (toilProject, item, standard, rule) => rules.ruleFor(toilProject, item, standard, rule),
      checkRewrite: (toilProject, item) => rules.checkRewrite(toilProject, item),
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
    list: async (toilProject) => (await q()).list(toilProject),
    get: async (id) => (await q()).read(id),
    assign: async (r) => (await q()).assign(r),
    start: async (id, adapter, consent, repo) => (await q()).start(id, adapter, consent, repo),
    findings: async (r, except) => (await q()).findings(r, except),
    answer: async (id, text) => (await q()).answer(id, text),
    interview: async (id, answers) => (await q()).interview(id, answers),
    checkRules: async (id) => (await q()).checkRewrite(id),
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
