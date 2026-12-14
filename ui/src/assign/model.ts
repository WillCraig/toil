/**
 * Assigning a work item to an agent (#293, #697): the shapes the server, the
 * board and the preview share, and the pure rules they all apply. A person
 * picks an item, an adapter (Claude, Copilot or Codex) and one step:
 *
 * - **plan** gets the item ready and writes how to build it: it checks for
 *   duplicates, drafts acceptance criteria, an estimate and a split as write
 *   proposals, and writes a plan kept where the toil project says (its
 *   repository, the work item, or privately in Toil UI). What earlier
 *   versions called refine is this step;
 * - **implement** works the item in the task's own git worktree of Toil UI's
 *   clone, on the branch `toil/<key>`, from the latest plan, inside the
 *   adapter's sandbox; committing, pushing and opening a pull request are a
 *   person's presses;
 * - **verify** builds, tests and tries out what the branch holds, in the same
 *   worktree and sandbox, and says what it found and what to check by hand;
 * - **investigate** researches the item across the toil project's sources and
 *   writes a report that cites them; posting it as a comment is a proposal.
 *
 * Nothing an agent does leaves the machine until a person presses for it:
 * a proposal's Apply runs toil's write command through its own gate, and a
 * push is the person's own git. The
 * states (`queued`, `working`, `needs-you`, `done`, `failed`), the events and
 * the record of what each run started on are what later work hooks into:
 * notifications (#306), stale sessions (#305) and matching the work to a
 * ticket (#304). A delegation form with a counter-signature box, and the box
 * is load-bearing.
 */

import type { AnswerUsage } from '../model-usage.ts';
import type { PersonEntry } from '../model/people.ts';
import type { Proposal } from '../proposal.ts';
import type { WorkItem } from '../toil.ts';
import type { Fingerprint, Staleness } from '../fingerprint.ts';
import { textOf } from '../../../src/core/standards/text.ts';

export type AssignMode = 'plan' | 'investigate' | 'implement' | 'verify';
export const MODES: readonly AssignMode[] = ['plan', 'implement', 'verify', 'investigate'];
/** The steps a board card walks, in order. Investigate is a side errand, not a step. */
export const STEPS = ['plan', 'implement', 'verify'] as const;
export type Step = (typeof STEPS)[number];
/** The steps that change code: they run in the task's worktree, inside the adapter's sandbox. */
export const worksInCode = (mode: AssignMode) => mode === 'implement' || mode === 'verify';
/** A mode as a record or a tracker label wrote it: `refine`, from before Plan took it in (#697), reads as plan. */
export const modeOf = (v: unknown): AssignMode | null => (v === 'refine' ? 'plan' : MODES.includes(v as AssignMode) ? (v as AssignMode) : null);

export type AssignAdapter = 'claude' | 'copilot' | 'codex';
export const ADAPTERS: readonly AssignAdapter[] = ['claude', 'copilot', 'codex'];
export const ADAPTER_NAME: Record<AssignAdapter, string> = { claude: 'Claude', copilot: 'GitHub Copilot', codex: 'Codex' };

/** What each mode does and what it may change, as the dialog and the drawer say it. */
export const MODE_INFO: Record<AssignMode, { label: string; does: string; changes: string }> = {
  plan: {
    label: 'Plan',
    does: 'Checks for duplicates, drafts acceptance criteria and an estimate, splits the item where it is too big, and writes a plan for building it.',
    changes: 'Nothing directly: the plan is kept where the Toil project says, and every change to the item comes back as a proposal for you to apply.',
  },
  investigate: {
    label: 'Investigate',
    does: "Researches the item across the Toil project's sources (related items, pull requests, builds) and writes a report that cites each one.",
    changes: 'Nothing. The report is saved with the run, and posting it as a comment is a proposal.',
  },
  implement: {
    label: 'Implement',
    does: "Builds the item from its latest plan in a git worktree of its own, on the branch toil/<key>, and runs the project's build and tests with its own tools.",
    changes: 'Only that worktree, inside a sandbox. Committing, pushing and opening a pull request wait for your press.',
  },
  verify: {
    label: 'Verify',
    does: 'Builds, tests and tries out what the branch holds, in the same worktree, and reports what it found and what to check by hand.',
    changes: 'Only that worktree, inside a sandbox. It is asked to change no source file.',
  },
};

/**
 * The same three modes in plain words (src/plain-words.ts): named for what they do, with what they may change said the
 * same way. Only the words differ; every mode still writes nothing by itself.
 */
const MODE_PLAIN: Record<AssignMode, { label: string; does: string; changes: string }> = {
  plan: {
    label: 'Plan',
    does: 'Writes clearer "done when" criteria, suggests a size, splits the item if it is too big, checks for duplicates, and writes a plan for building it.',
    changes: 'Nothing directly: the plan is kept where the Toil project says, and every change to the item comes back as a suggestion for you to apply.',
  },
  investigate: {
    label: 'Investigate',
    does: "Researches the item across the Toil project's tools (related items, code reviews, builds) and writes a report that names where each fact came from.",
    changes: 'Nothing. The report is saved with the run, and posting it as a comment is a suggestion for you to apply.',
  },
  implement: {
    label: 'Implement',
    does: "Builds the item from its latest plan in a separate copy of the Toil project's code, on a branch of its own, and runs the project's build and tests itself.",
    changes: 'Only that copy, inside a sandbox. Committing, pushing and opening a code review each wait for your press.',
  },
  verify: {
    label: 'Verify',
    does: 'Builds, tests and tries out what the branch holds, in the same copy, and says what it found and what to check by hand.',
    changes: 'Only that copy, inside a sandbox. It is asked to change no source file.',
  },
};

/** A step's name as every screen says it (Plan, Implement, Verify, Investigate: toil's own words, one vocabulary on the screen and in the docs, the maintainer's call, 2026-12-14): what a finding, an error or its fix calls the step, so a person reads one name for it. */
export const stepWord = (mode: AssignMode): string => MODE_PLAIN[mode].label;

/** A mode's label and what it does and may change, in toil's words or, with plain words on, everyday ones. */
export const modeInfo = (mode: AssignMode, plain: boolean) => (plain ? MODE_PLAIN : MODE_INFO)[mode];

export type AssignState = 'queued' | 'working' | 'needs-you' | 'done' | 'failed';
export const STATES: readonly AssignState[] = ['queued', 'working', 'needs-you', 'done', 'failed'];
export const STATE_LABEL: Record<AssignState, string> = { queued: 'Queued', working: 'Working', 'needs-you': 'Needs you', done: 'Done', failed: 'Failed' };

/** Why a run stopped short of finishing, when it did. `usage` is only on assignments made before usage caps were removed; nothing produces it any more. */
export type StopReason = 'time' | 'usage' | 'cancelled' | 'injection' | 'interrupted' | 'error';

export interface Stop {
  reason: StopReason;
  message: string;
  fix: string | null;
}

/**
 * What a run started on, so a later look can tell whether the ground moved
 * under it (#305): the toil and Toil UI versions, the adapter and model, the
 * skills it was given (none: Toil UI hands the agent no skill), and
 * fingerprints (SHA-256) of the toil project, the item as synced, the system
 * prompt and the tool list.
 */
export interface StartedOn {
  at: string;
  toil: string;
  toilUi: string;
  adapter: AssignAdapter;
  model: string | null;
  skills: string[];
  tools: string[];
  toilProject: { name: string; fingerprint: string | null };
  item: { id: string; updated: string | null; fingerprint: string };
  prompt: string;
  /** The install fingerprint (#305) a later check holds it to; absent on a run recorded before there was one. */
  fingerprint?: Fingerprint | null;
}

/** One line of an assignment's transcript: what was asked, what the agent called and said, and what came of it. */
export interface TranscriptEntry {
  at: string;
  kind: 'prompt' | 'text' | 'tool' | 'activity' | 'proposal' | 'note' | 'error';
  title: string;
  detail?: string;
}

/** One field a proposal changes: what the item holds now, where the cache knows, and what the proposal sets. */
export interface DiffRow {
  field: string;
  before: string | null;
  after: string;
}

export type ProposalStatus = 'pending' | 'applied' | 'failed' | 'dismissed';

export interface AssignedProposal extends Proposal {
  status: ProposalStatus;
  diff: DiffRow[];
  /** What happened when a person applied it: toil's envelope, in words, with its error code when it failed (absent on one recorded before codes were kept). */
  outcome?: { at: string; ok: boolean; message: string; code?: string };
  /**
   * The item's `updated` time as synced when the run started (#667): Apply sends it as
   * --if-unchanged-since, so the tracker's copy wins over a stale proposal.
   * Null when the item had none; absent on a proposal made before #667.
   */
  basedOn?: string | null;
  /**
   * The item changed in the tracker after the read the proposal was based on,
   * and toil refused it: when that was found, the tracker's name, and whether
   * the item was read again (its diff then shows what it holds now, and
   * basedOn the time of that read). A person applies again, or dismisses it.
   * `unbased`: nothing was sent because the proposal had no time to check
   * against, rather than an older one.
   */
  changed?: { at: string; tracker: string; reread: boolean; unbased?: true };
}

/** The tracker an OWI id's area names, as a sentence says it. */
export function trackerName(area: string | undefined): string {
  const family = (area ?? '').split('-')[0];
  return family === 'jira' ? 'Jira' : family === 'ado' ? 'Azure DevOps' : family === 'github' ? 'GitHub' : 'the tracker';
}

/** The report an investigation (or any run) wrote, with the server's citation checks. */
export interface Report {
  parts: Array<{ text: string }>;
  citations: string[];
  unverified: string[];
  warnings: string[];
}

/** Implement mode's branch: where the clone is, which repository it came from, and what it changed. */
export interface Branch {
  name: string;
  repo: string;
  /** The clone, in Toil UI's own data folder, with forward slashes. */
  folder: string;
  /** Whether the clone's HEAD is on the branch when the run ended. */
  onBranch: boolean;
  /** The files `git status` lists, as toil reported them. */
  files: Array<{ path: string; status: string }>;
  /** `git diff --staged`, as toil reported it, cut to a size the page can show. */
  diff: string | null;
  /** Staged paths the diff doesn't show in full (a submodule link, a mode change, a binary file): with any, nothing is proposed. */
  hidden: string[];
  /** The diff stops short (the page's character limit): with it, no commit is offered. */
  cut: boolean;
  /** The commits a person made here from the agent's work, newest last (#697). */
  commits?: Array<{ at: string; commit: string | null }>;
  /** Where a person pushed the branch, and when. */
  pushed?: { at: string; remote: string } | null;
  /** Where a push would go, as the press shows it first: the toil project's https remote, else the folder Toil UI's clone came from. Null when there is nowhere. */
  remote?: string | null;
}

/** Where a toil project keeps its plans (#697). */
export type PlanStorage = 'repo' | 'item' | 'private';
export const PLAN_STORAGES: readonly PlanStorage[] = ['repo', 'item', 'private'];
export const PLAN_STORAGE_INFO: Record<PlanStorage, { label: string; does: string }> = {
  repo: { label: 'In the repository', does: 'A file in the repository\'s plans folder, on the task\'s branch, so the plan is reviewed and merged with the code.' },
  item: { label: 'On the work item', does: 'A dated attachment on a Jira or Azure DevOps item, or a dated comment on a GitHub issue. Each version is a new one.' },
  private: { label: 'Private to Toil UI', does: 'A dated file in Toil UI\'s own data folder on this computer. Nothing is written to a tracker or a repository.' },
};
/** The storage a toil project gets until a person picks one: its repository when it has exactly one, else the work item. */
export const defaultPlanStorage = (repos: number): PlanStorage => (repos === 1 ? 'repo' : 'item');

/** What Toil UI itself keeps for one toil project's agent work (#697): never a secret, a host or `writes`. */
export interface TaskSettings {
  /** Where plans are kept; null until a person picks, and then `defaultPlanStorage` decides. */
  planStorage: PlanStorage | null;
  /** Whether Implement and Verify may run here at all: a person's standing yes to the sandbox, off until they give it. */
  sandbox: boolean;
  /** The project instructions a person saved (how to build, test, lint and try the project out), or null. They reach an agent as its instructions. */
  instructions: string | null;
  /** When they were last saved. */
  instructionsAt: string | null;
}
export const DEFAULT_TASK_SETTINGS: TaskSettings = { planStorage: null, sandbox: false, instructions: null, instructionsAt: null };
/** The most project instructions a toil project keeps, in characters. */
export const MAX_PROJECT_INSTRUCTIONS = 8000;

/** One plan of one item: where it is kept, and its text as Toil UI last read or wrote it. */
export interface Plan {
  /** Where this copy is. */
  storage: PlanStorage;
  /** The file's or attachment's name, or the comment's first line: what a person looks for. */
  name: string;
  /** The day it was written, `YYYY-MM-DD`. */
  date: string;
  text: string;
  /**
   * Set while the plan is not yet where the toil project keeps plans: why (writes are off on the connection,
   * no clone to write it in), in words the card shows beside "Keep it privately". Never switched quietly.
   */
  waiting?: string | null;
}

/** What `plan-YYYY-MM-DD.md` is called for a day, and for a later version the same day (`-2`, `-3`). */
export const planFileName = (date: string, version = 1) => (version > 1 ? `plan-${date}-${version}.md` : `plan-${date}.md`);
const PLAN_FILE = /^plan-(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.md$/;
/** The newest plan among attachment or file names: by date, then by version; null when none is a plan. */
export function latestPlanName(names: readonly string[]): string | null {
  const plans = names.flatMap((n) => {
    const m = PLAN_FILE.exec(n);
    return m ? [{ n, key: `${m[1]}-${String(m[2] ?? 1).padStart(6, '0')}` }] : [];
  });
  return plans.sort((a, b) => b.key.localeCompare(a.key))[0]?.n ?? null;
}
/** The next free plan file name for a day, given the ones already there. */
export function nextPlanName(names: readonly string[], date: string): string {
  for (let v = 1; ; v++) if (!names.includes(planFileName(date, v))) return planFileName(date, v);
}
/** A plan's place in a repository: `plans/<item key>.md`, the key in characters every file system takes. */
export const planPath = (key: string) => `plans/${key.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'item'}.md`;
/** The first line of a plan kept as a GitHub comment: how the latest one is found again. */
export const planCommentHead = (key: string, date: string) => `Plan for ${key}, ${date} (kept by Toil UI)`;
const PLAN_COMMENT = /^Plan for .+, (\d{4}-\d{2}-\d{2}) \(kept by Toil UI\)\s*$/;
/** The newest plan among comment bodies (oldest first, as trackers list them): the last one that starts with the plan line. */
export function latestPlanComment(bodies: readonly string[]): { date: string; text: string } | null {
  for (let i = bodies.length - 1; i >= 0; i--) {
    const [first = '', ...rest] = bodies[i]!.split(/\r?\n/);
    const m = PLAN_COMMENT.exec(first);
    if (m) return { date: m[1]!, text: rest.join('\n').trim() };
  }
  return null;
}

/** Something Toil UI found before a run starts (#697): shown on the card first, and told to the agent as data. */
export interface Finding {
  kind: 'blocked' | 'busy' | 'same-files' | 'no-clone' | 'too-big' | 'no-plan' | 'no-change' | 'sandbox-off' | 'instructions';
  /** `stop`: the run can't start until it is settled. `warn`: the person may start anyway, knowing. */
  level: 'stop' | 'warn';
  text: string;
  /** What to do about it, in one sentence, where there is something. */
  fix?: string;
  /**
   * For `no-clone`: the repository and the https address Toil UI can copy it from, where the toil project records one.
   * The card shows the address and a button; only that press clones (principle 9).
   */
  clone?: { repo: string; url: string };
  /** The items it is about, as OWI ids. */
  items?: string[];
}

/** A question an agent asked with its `ask` tool (#697): the run stops there, and the answer starts it again. */
export interface Ask {
  question: string;
  /** Answers the agent offered, if any; the person may always type their own. */
  options: string[];
  at: string;
  answer?: { text: string; at: string } | null;
}

/** How a run says it went, through its `finish` tool. */
export type Outcome = 'done' | 'partial' | 'blocked';
export const OUTCOME_LABEL: Record<Outcome, string> = { done: 'Finished', partial: 'Partly done', blocked: 'Could not finish' };
export interface Summary {
  text: string;
  outcome: Outcome;
  /** What the agent says a person should check by hand. */
  toCheck: string[];
  at: string;
}

/** A task's worktree as the page shows it; the server keeps its git directory too. */
export interface TaskWorktree {
  folder: string;
  branch: string;
  repo: string;
  /** The server's own record (ui/server/git.ts); the page never uses it. */
  gitDir?: string;
  clone?: string;
  base?: string | null;
}

/** The consent a person gives for one sandboxed run, word for word what the screen showed them (#697). */
export const SANDBOX_CONSENT = [
  'The agent runs commands on this computer: the project\'s build, tests and anything else it decides it needs.',
  'It can change files only inside the task\'s own folder and its temporary folder. It can read other files on this computer, but not toil\'s or Toil UI\'s own settings, nor the passwords this computer keeps.',
  'It can use the network and local ports, so it can install packages and start the app. Once you start the run, what it reaches on the network is your responsibility.',
] as const;

/**
 * A ticket rule a plan was asked to meet (#657), as it stood when the
 * assignment was made: the rule's name and text, and the AI agent's verdict
 * that the item missed it (its reason and quote), which is what the fixing
 * agent is told.
 */
export interface AssignedRule {
  standard: string;
  rule: string;
  name: string;
  /** The rule's instructions, as written when the fix was asked for. */
  text: string;
  /** The AI agent's reason for judging the item to miss the rule. */
  reason: string;
  /** The item's words its verdict pointed to, which Toil UI found in the item; null when it gave none. Absent on an older record. */
  quote?: string | null;
  /** Which AI agent judged it missed. Absent on an older record. */
  by?: string | null;
}

export interface Assignment {
  id: string;
  toilProject: string;
  /** The OWI id of the work item. */
  item: string;
  itemTitle: string;
  mode: AssignMode;
  /** null for a tracker-queued assignment nobody has chosen an adapter for yet. */
  adapter: AssignAdapter | null;
  /** A person in Toil UI, or a label or assignee on the tracker (which only ever queues). */
  origin: 'person' | 'tracker';
  /** What on the tracker queued it: `label agent:plan`, `assignee <name>`. */
  trigger: string | null;
  state: AssignState;
  /** For a queued assignment: waiting for a person to press Start, or for a free slot. */
  waiting: 'start' | 'slot' | null;
  /** The toil project repository the task's worktree is of: implement and verify, and a plan kept in the repository. */
  repo: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  stop: Stop | null;
  report: Report | null;
  questions: string[];
  proposals: AssignedProposal[];
  usage: AnswerUsage | null;
  startedOn: StartedOn | null;
  branch: Branch | null;
  /** How long it has run, by the queue's clock when it was read: a page's own clock may be a sync's, or the sample's. */
  ranMs?: number | null;
  /** The assignment this one renewed (#305), and the one that renewed it. */
  renews?: string | null;
  renewedBy?: string | null;
  /** What the run it renewed left, carried into its prompt as context (#305). */
  history?: string | null;
  /**
   * A plan asked to meet ticket rules ("Fix with AI agent", #657): one rule,
   * or every rule of one standard the item missed ("Fix all 3"), never empty.
   * Absent for any other assignment.
   */
  rules?: AssignedRule[] | null;
  /**
   * Whether what it started on has changed since (#305), checked when it was
   * read: null when it hasn't, or for one that is done, renewed, or recorded
   * no fingerprint.
   */
  stale?: Staleness | null;
  /** What the agent says it is doing now, through its `progress` tool (#697): the card's live line. */
  live?: string | null;
  /** The question the run stopped on, until it is answered. */
  ask?: Ask | null;
  /** Earlier questions of this assignment and what the person answered, oldest first. */
  answered?: Ask[];
  /** How the agent said the run went, through its `finish` tool. */
  summary?: Summary | null;
  /** What Toil UI found before the run started. */
  findings?: Finding[];
  /** Plan: the plan this run wrote. Implement and verify: the plan they were given, or null when none was found. */
  plan?: Plan | null;
  /** Why the plan couldn't be read, where a read failed. Set, `plan: null` means nobody knows whether there is one. */
  planUnread?: string | null;
  /** The task's worktree, once it is made. */
  worktree?: TaskWorktree | null;
  /** A person pressed the sandbox consent for this run. */
  consent?: { at: string } | null;
  /** How many agent runs it has had: more than one after an answered question. */
  runs?: number;
  /** The adapter's own session, where it can pick one up again after an answer (Codex). */
  session?: string | null;
}

/** An assignment with its transcript: what the drawer reads. */
export interface AssignmentRecord extends Assignment {
  transcript: TranscriptEntry[];
}

/**
 * Something that happened to an assignment, in order (`seq`): what the
 * page's live view and #306's notifications read.
 */
export interface AssignmentEvent {
  seq: number;
  at: string;
  id: string;
  toilProject: string;
  item: string;
  kind: 'created' | 'state' | 'proposal' | 'renamed' | 'renewed' | 'line';
  /** A `line` event: the transcript line that was just written and its place, so an open drawer shows the session as it happens (#697). */
  line?: { n: number; entry: TranscriptEntry };
  /** The card's live line, when this event changed it. */
  live?: string | null;
  state: AssignState;
  previous: AssignState | null;
  message: string;
  /**
   * What a notification says about it (#306), so a listener needs no second
   * read: the item's title, the adapter, who started it, why a run stopped,
   * and what waits on a person.
   */
  itemTitle?: string;
  /** The item as a person reads it, the tracker's name and its key ("Jira PAY-103"), where the last sync holds it. */
  itemName?: string;
  adapter?: AssignAdapter | null;
  origin?: Assignment['origin'];
  stop?: StopReason | null;
  pending?: number;
  questions?: number;
}

/** How assignments run: how many at once, and how long each may take. */
export interface AssignSettings {
  concurrent: number;
  timeLimitMinutes: number;
  /** Why the saved settings couldn't be read: nothing starts until they can (concurrent is then 0). */
  problem?: string;
}
export const DEFAULT_ASSIGN_SETTINGS: AssignSettings = { concurrent: 1, timeLimitMinutes: 20 };

/** One adapter as the dialog offers it, and whether it can take implement mode here. */
export interface AdapterChoice {
  name: AssignAdapter;
  label: string;
  /** Why it can't run at all on this machine, or null. */
  problem: string | null;
  /** Why it can't implement or verify here (its CLI has no sandbox Toil UI can hold it to on this computer), or null when it can. */
  implement: string | null;
}

/** A toil project repository a task can work in: Toil UI has, or can make, its own clone of it. */
export interface RepoChoice {
  name: string;
  /** The person's clone, which Toil UI copies; empty when its own clone came from a remote. */
  path: string;
  /** Whether Toil UI's own clone is there now. Absent on a list from before #697. */
  cloned?: boolean;
  /** Where Toil UI can copy it from, on a press that shows this address, when it has no copy and the person has no clone. */
  offer?: string;
}

export interface AssignmentList {
  assignments: Assignment[];
  settings: AssignSettings;
  adapters: AdapterChoice[];
  repos: RepoChoice[];
  /** The adapter chosen in Settings, which the dialog offers first. */
  preferred: AssignAdapter | null;
  /** What Toil UI keeps for this toil project's agent work, and where its plans go once the default is applied (#697). */
  task?: TaskSettings & { storage: PlanStorage };
}

export interface AssignRequest {
  toilProject: string;
  item: string;
  mode: AssignMode;
  adapter: AssignAdapter;
  repo?: string;
  /**
   * "Fix with AI agent" (#657): a plan that only rewrites the item to meet ticket
   * rules of one standard, named by `rule` (one) or `rules` (several). A rule
   * the item no longer misses is left out; refused when none still misses.
   */
  standard?: { standard: string; rule?: string; rules?: string[] };
  /** Implement and verify: the person pressed the sandbox consent for this run (#697). Refused without it. */
  consent?: boolean;
}

/** The page's side: the server's routes, or the preview's sample. Every method throws with a message the page shows. */
export interface AssignmentsApi {
  /** Why nothing can be assigned here, or null. */
  disabled: string | null;
  /** The toil project's assignments; `inbox: false` only reads, without queueing what the tracker asks for (#306's stale check). */
  list(toilProject: string, o?: { inbox?: boolean }): Promise<AssignmentList>;
  get(id: string): Promise<AssignmentRecord>;
  assign(request: AssignRequest): Promise<Assignment>;
  /** Starts a tracker-queued assignment, with an adapter when it has none, and the sandbox consent where its step needs one. */
  start(id: string, adapter?: AssignAdapter, consent?: boolean, repo?: string): Promise<Assignment>;
  /** What Toil UI finds before a run of this step on this item would start (#697). Absent where nothing checks. */
  /** `except` is the run being started, which is not "another agent" on its own item. */
  findings?(request: Pick<AssignRequest, 'toilProject' | 'item' | 'mode' | 'repo'>, except?: string): Promise<Finding[]>;
  /** Answers the question a run stopped on; the run starts again with it. */
  answer?(id: string, text: string): Promise<Assignment>;
  /** Keeps a plan that couldn't go where the toil project keeps plans privately instead: only on this press. */
  keepPlan?(id: string): Promise<Assignment>;
  /** Commits what the agent changed in the task's worktree, as the diff shows it. */
  commit?(id: string): Promise<Assignment>;
  /** Pushes the task's branch to the remote the card shows. */
  push?(id: string): Promise<Assignment>;
  /** Saves what Toil UI keeps for a toil project's agent work. */
  saveTask?(toilProject: string, settings: Partial<TaskSettings>): Promise<TaskSettings>;
  /** Has an agent draft project instructions from the toil project's code; a person reads, edits and saves them. */
  draftInstructions?(toilProject: string, adapter: AssignAdapter): Promise<{ text: string; from: string[] }>;
  cancel(id: string): Promise<Assignment>;
  /** Runs one proposal's toil command through the write gate. */
  apply(id: string, proposal: string): Promise<Assignment>;
  dismiss(id: string, proposal: string): Promise<Assignment>;
  /** Marks a needs-you assignment reviewed: done, with what is left dismissed. */
  finish(id: string): Promise<Assignment>;
  /** Starts a stale, idle assignment afresh on today's instructions (#305): the new assignment, with the old one kept. */
  renew(id: string): Promise<Assignment>;
  /**
   * Every assignment's events from `since` on (#306), across toil projects, until
   * the signal aborts or the stream ends; `latest` skips what already
   * happened. Absent where nothing streams.
   */
  events?(since: number | 'latest', onEvent: (e: AssignmentEvent) => void, signal: AbortSignal): Promise<void>;
  /** Saves how many run at once and how long each may take; absent where they can't change (the sample). */
  saveSettings?(settings: AssignSettings): Promise<AssignSettings>;
}

/** An assignment's id: letters, digits and hyphens, so it fits a route and an audit label. */
export const ASSIGNMENT_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;

/** The audit log's actor for an assignment's calls (toil's `actor` option). */
export const actorOf = (id: string) => `assignment-${id}`.slice(0, 64);

/** A task's branch: `toil/<the item's key>`, in characters git and every shell take as they are. */
export function branchName(item: Pick<WorkItem, 'id' | 'source'>): string {
  const key = (item.source?.key ?? item.id.slice(item.id.indexOf(':') + 1)).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').replace(/\.\.+/g, '.');
  return `toil/${key || 'item'}`;
}

/**
 * Whether `branchName` is the whole of a task's branch. A key git can't take as it is (a GitHub or Azure DevOps one)
 * gets a short mark on the end that only the server works out, so two keys that fit to one name never share a branch.
 */
export function branchIsExact(item: Pick<WorkItem, 'id' | 'source'>): boolean {
  const key = item.source?.key ?? item.id.slice(item.id.indexOf(':') + 1);
  return branchName(item) === `toil/${key}`;
}

const AGENT_LABEL = /^agent:(plan|refine|investigate|implement|verify)$/i;

/**
 * Whether an item asks for an agent on the tracker: a label `agent:<mode>`,
 * or an assignee who is one of the toil project's agents (in its `people`), which
 * queues a plan. It only ever queues: a person starts it (principle 2). The
 * label `agent:refine`, from before Plan took refine in, still queues a plan.
 */
export function inboxMatch(item: Pick<WorkItem, 'labels' | 'assignee' | 'statusCategory'>, agents: readonly PersonEntry[]): { mode: AssignMode; trigger: string } | null {
  if (item.statusCategory === 'DONE') return null;
  for (const label of item.labels ?? []) {
    const m = AGENT_LABEL.exec(label.trim());
    if (m) return { mode: modeOf(m[1]!.toLowerCase())!, trigger: `label ${label.trim()}` };
  }
  const a = item.assignee;
  if (a) {
    const ids = [a.id, a.name, a.email].filter((v): v is string => typeof v === 'string' && v !== '').map((v) => v.toLowerCase());
    const agent = agents.find((p) => p.kind === 'agent' && (Object.values(p.ids).some((id) => ids.includes(id.toLowerCase())) || (p.email !== null && ids.includes(p.email.toLowerCase()))));
    if (agent) return { mode: 'plan', trigger: `assignee ${agent.name}` };
  }
  return null;
}

/** The fields that only say where a change goes, which a diff leaves out. */
const WHERE = new Set(['id', 'key', 'toilProject', 'project', 'repo', 'owner', 'number', 'connection']);

const plain = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : JSON.stringify(v));

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** An Atlassian Document Format document: Jira Cloud's rich text. */
const isAdf = (v: unknown): v is Record<string, unknown> => isRecord(v) && v.type === 'doc' && Array.isArray(v.content);

/**
 * A rich-text value as a person reads it: Jira Cloud's ADF, Azure DevOps's
 * HTML or Jira's wiki markup as plain lines, through toil's own body reader
 * (src/core/standards/text.ts, which the readiness rows and the ticket rules
 * read with), so a diff never shows a document's JSON. `format` is the
 * record's own where it says one; without it, an ADF object and HTML tags are
 * recognised by shape. A diff stored before this read its value this way
 * holds the ADF as JSON text, so that is read back too. Any other value is
 * itself, or its JSON.
 */
export function richText(v: unknown, format?: string): string {
  if (typeof v === 'string') {
    if ((format === undefined || format === 'adf') && v.startsWith('{"type":"doc"')) {
      try {
        const doc: unknown = JSON.parse(v);
        if (isAdf(doc)) return tidy(textOf(doc));
      } catch {
        // Not a document after all: shown as written.
      }
    }
    if (format === 'markdown' || ((format === undefined || format === 'adf') && !/<\/?[a-z][\s\S]*?>/i.test(v))) return v;
    return tidy(textOf(v, format === 'adf' ? undefined : format));
  }
  if (isAdf(v)) return tidy(textOf(v));
  return plain(v);
}
/** The reader puts each block on its own line, with a break before the first; one blank line between blocks is enough, and none between one list item and the next. */
const tidy = (text: string) =>
  text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(?<=^|\n)((?:- |\[ \] )[^\n]*)\n\n(?=- |\[ \] )/g, '$1\n')
    .trim();

/** What the item holds now for a field a proposal names, where the synced item says. */
function current(item: WorkItem | undefined, field: string): string | null {
  if (!item) return null;
  const f = field.toLowerCase().replace(/^system\./, '');
  if (f === 'title' || f === 'summary') return item.title;
  if (f === 'description' || f === 'body') return item.body ? richText(item.body.content, item.body.format) : '';
  if (f === 'storypoints' || f === 'microsoft.vsts.scheduling.storypoints' || f === 'estimate' || f === 'points') return item.estimate ? String(item.estimate.value) : '';
  if (f === 'state' || f === 'status') return item.status ?? '';
  if (f === 'priority') return item.priority ?? '';
  // native holds each read's record by the command that read it (`{ "jira issue search": { fields } }`), as the readiness gate reads it.
  // A field the read returned holding nothing (Jira sends null for an empty custom field) is empty; one it never returned is unknown.
  const rec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  for (const read of [item.native, ...Object.values(item.native ?? {})]) {
    if (!rec(read)) continue;
    const fields = rec(read.fields) ? read.fields : null;
    if (!fields) continue;
    const hit = Object.entries(fields).find(([k]) => k.toLowerCase() === field.toLowerCase() || k.toLowerCase().endsWith(`.${f}`));
    if (hit) return richText(hit[1]);
  }
  return null;
}

/**
 * The fields a proposal sets, each beside what the item holds now: a
 * repeated `field` (`name=value`) becomes one row per field, any other input
 * one row, leaving out the ones that only say where the change goes.
 */
export function proposalDiff(p: Pick<Proposal, 'input'> & { command?: string | null }, item: WorkItem | undefined): DiffRow[] {
  if (!p.input) return [];
  // A proposal that makes something new (a pull request, a child item) has nothing before it: the item it came from is
  // not what it changes, so its title and text are not what the new thing replaces.
  if (p.command && /\bcreate$/.test(p.command.trim())) item = undefined;
  const rows: DiffRow[] = [];
  for (const [k, v] of Object.entries(p.input)) {
    if (WHERE.has(k) || k === 'allowWrite') continue;
    if (k === 'field' && Array.isArray(v)) {
      for (const pair of v) {
        const s = String(pair);
        const eq = s.indexOf('=');
        const name = eq > 0 ? s.slice(0, eq) : s;
        rows.push({ field: name, before: current(item, name), after: eq > 0 ? s.slice(eq + 1) : '' });
      }
      continue;
    }
    rows.push({ field: k, before: current(item, k), after: richText(v) });
  }
  return rows;
}

/** How long an assignment ran, or has run so far, in milliseconds; null before it started. */
export function runMs(a: Pick<Assignment, 'startedAt' | 'endedAt'>, now: string): number | null {
  if (!a.startedAt) return null;
  return Math.max(0, Date.parse(a.endedAt ?? now) - Date.parse(a.startedAt));
}

/** A run time in words: "48 s", "3 min 05 s". */
export function runText(ms: number | null): string {
  if (ms === null) return 'not started';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

/**
 * The status line after an Apply, from what the server recorded rather than
 * from the call having returned: a write toil refused (the write gate, the
 * tracker's own error) comes back as an assignment whose proposal failed, not
 * as a thrown error, so "Applied" is said only when the proposal is applied
 * (principle 4). A refusal's reason is on the card, so the line points there.
 */
export function applyResultText(a: Pick<Assignment, 'proposals'>, proposalId: string, title: string): string {
  const p = a.proposals.find((x) => x.id === proposalId);
  if (p?.status === 'applied') return `Applied: ${title}.`;
  if (p?.status === 'failed') return `Not applied: ${title}. toil refused it; the card below says why.`;
  return `Not applied: ${title}. The run no longer lists it as applied; reload to see where it stands.`;
}

/**
 * The placeholders a proposal's new text still holds (#657): "[GAP: which page]", "[TODO …]", "[TBD]" and the like,
 * each by what it asks for ("which page"), in the order they appear. An agent told to ask about what the item doesn't
 * say may still write the gap into the text, and writing that to a tracker as it is would leave the ticket worse than
 * the agent found it, so the card says so and Apply stays off (src/assign/proposals.tsx), and the server refuses to
 * apply it (src/assign/queue.ts). A placeholder is filed in the text for someone to fill, which is how most forms
 * ended up with a field labelled "Other (please specify)" that nobody has ever specified.
 */
// Not a Markdown link's text (`[Todo list](…)`), and not a placeholder the item already had: a rewrite keeps the item's
// own words, so a "[TBD]" written by a person before the agent came along would otherwise switch Apply off for good.
const PLACEHOLDER = /\[\s*(GAP|TODO|TBD|FIXME|PLACEHOLDER|FILL(?:[ _-]?IN)?)\b\s*[:\-–]?\s*([^\]]*)\](?!\()/gi;
export function proposalGaps(p: Pick<AssignedProposal, 'diff'>): string[] {
  return p.diff.flatMap((r) => {
    const had = new Set([...(r.before ?? '').matchAll(PLACEHOLDER)].map((m) => m[0].toLowerCase()));
    return [...r.after.matchAll(PLACEHOLDER)].filter((m) => !had.has(m[0].toLowerCase())).map((m) => m[2]!.replace(/\s+/g, ' ').trim() || m[1]!.toUpperCase());
  });
}

/** The card's line for a proposal with gaps: how many, and what each asks for. */
export function gapsText(gaps: readonly string[], tracker: string): string {
  const n = gaps.length === 1 ? 'one gap' : `${gaps.length} gaps`;
  return `This rewrite still has ${n} to fill: ${gaps.join('; ')}. Applying it would write ${gaps.length === 1 ? 'that placeholder' : 'those placeholders'} into the item as ${gaps.length === 1 ? 'it is' : 'they are'}, so Apply stays off. Answer the questions in ${tracker} and ask for a new rewrite, or dismiss this one.`;
}

/** Whether a proposal still waits on a person: not yet applied, or refused by toil and not yet dismissed. */
export const pending = (p: Pick<AssignedProposal, 'status'>) => p.status === 'pending' || p.status === 'failed';

/**
 * The state an assignment settles in once a run ends, or a person acts on a
 * proposal: needs you while a proposal waits, else done. Questions hold it on
 * needs you only until a proposal is applied: they are answered in the
 * tracker, and once its change is in, what is left is the tracker's
 * conversation, not a step on this page (#657, round 4).
 */
export function settledState(a: Pick<Assignment, 'proposals' | 'questions' | 'stop'> & Partial<Pick<Assignment, 'ask'>>): AssignState {
  if (a.stop?.reason === 'injection') return 'needs-you';
  // A question the run stopped on waits for its answer (#697).
  if (a.ask && !a.ask.answer) return 'needs-you';
  if (a.proposals.some(pending)) return 'needs-you';
  return a.questions.length && !a.proposals.some((p) => p.status === 'applied') ? 'needs-you' : 'done';
}

/** Whether every proposal of a finished assignment was applied: its chip then says Applied, a success, rather than Done. */
export const allApplied = (a: Pick<Assignment, 'state'> & Partial<Pick<Assignment, 'proposals'>>) => a.state === 'done' && Boolean(a.proposals?.length) && a.proposals!.every((p) => p.status === 'applied');

/**
 * Why an assignment can't be renewed now (#305), or null when it can. Only a
 * stale one that is idle and waits on nobody renews: a working one is mid-
 * turn, a needs-you one waits on a person, a queued one hasn't started (it
 * records today's fingerprint when it does), and a done one is closed.
 */
export function renewRefusal(a: Pick<Assignment, 'state' | 'stale' | 'renewedBy'>): string | null {
  if (a.renewedBy) return `It was renewed already, as ${a.renewedBy}.`;
  if (!a.stale) return "Nothing it started on has changed, so it doesn't need renewing.";
  if (a.stale.restart) return a.stale.restart;
  if (a.state === 'working') return 'It is working now, and a renew never interrupts a turn: renew it once it ends.';
  if (a.state === 'needs-you') return 'It is waiting on you: review its proposals and questions, or mark it reviewed, first.';
  if (a.state === 'queued') return "It hasn't started, so it starts on today's instructions anyway.";
  return null;
}

/**
 * The one line a working assignment's drawer shows while the run goes on,
 * built from the run's own transcript: the last tool it called and what it
 * called it on, or the last thing it ran. Nothing here guesses at progress
 * the transcript doesn't hold: before the first call it only says the run
 * started, and a tool it doesn't know is named as it is.
 * `name` turns an OWI id into what a person reads ("Jira SCRUM-15"), and
 * `parentOf` says an item's parent where the cache knows it. Each tool call
 * is counted as a step, the word a person watching uses.
 */
export function liveLine(a: Pick<AssignmentRecord, 'adapter' | 'item' | 'transcript'>, name: (id: string) => string, parentOf: (id: string) => string | null = () => null): string {
  const who = a.adapter ? ADAPTER_NAME[a.adapter] : 'The agent';
  const calls = a.transcript.filter((t) => t.kind === 'tool');
  const last = [...a.transcript].reverse().find((t) => t.kind === 'tool' || t.kind === 'activity' || t.kind === 'text');
  const so = calls.length > 1 ? ` ${calls.length} steps so far.` : '';
  if (!last) return `${who} has started on ${name(a.item)}.`;
  if (last.kind === 'text') return `${who} is writing up what it found…${so}`;
  if (last.kind === 'activity') return `${who}: ${last.title}…${so}`;
  const tool = /^(?:Called|Tool failed): (.+)$/.exec(last.title)?.[1] ?? last.title;
  let input: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse((last.detail ?? '').split('\n')[0] ?? '');
    if (parsed && typeof parsed === 'object') input = parsed as Record<string, unknown>;
  } catch {
    // A detail that isn't JSON names nothing to read.
  }
  const id = typeof input.id === 'string' ? input.id : null;
  const readIds = new Set(calls.flatMap((t) => {
    try {
      const v = (JSON.parse((t.detail ?? '').split('\n')[0] ?? '') as { id?: unknown }).id;
      return typeof v === 'string' ? [v] : [];
    } catch {
      return [];
    }
  }));
  const what = (x: string) => (x !== a.item && parentOf(a.item) === x && readIds.has(a.item) ? `${name(a.item)} and its parent` : name(x));
  const doing =
    id && (tool === 'owi_get' || tool === 'readiness_get') ? `reading ${what(id)}`
    : id && tool === 'owi_history' ? `reading the history of ${name(id)}`
    : tool === 'owi_similar' ? (id ? `looking for items like ${name(id)}` : 'looking for similar items')
    : tool === 'owi_query' ? 'searching the items'
    : tool === 'proposal_fields' ? 'checking which fields it can change'
    : tool.startsWith('pr_') ? 'reading code reviews'
    : tool.startsWith('people') || tool === 'person_get' ? 'reading who works on what'
    : `using ${tool}`;
  return `${who} is ${doing}…${so}`;
}

/**
 * A proposal toil refused because writes are off on the connection, in plain
 * words: what didn't happen, why, and the one step that lets the next Apply
 * through (principle 4). Read from toil's own error, so any other refusal
 * (a binding the person hasn't adopted, the tracker's own error) gets null
 * and keeps toil's words.
 */
export function writesOffText(outcome: { ok: boolean; message: string; code?: string } | undefined, tracker: string): string | null {
  if (!outcome || outcome.ok || (outcome.code && outcome.code !== 'WRITE_DISABLED')) return null;
  const m = /writes are off for connection ([a-z0-9-]+)\./.exec(outcome.message);
  return m ? `Not applied. Writes to ${tracker} are off on this computer, so nothing changed. Turn writes on for the ${m[1]} connection, then press Apply again.` : null;
}

// Words that carry no meaning of their own, so two sentences asking the same thing aren't told apart by them.
const FILLER = new Set('the and for that this with from into what which when where whether should would could does did not any all only every are was were has have had its it their them they there here then than about check confirm please see say says said also just more less other another same such been being can may might will shall our your you'.split(' '));

const meaningful = (text: string): Set<string> =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !FILLER.has(w))
      .map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)),
  );

/**
 * Whether a proposal's note only asks again what a QUESTION: line asks (#657,
 * round 5): at least half its meaningful words are in one question. Then the
 * page shows the question once, on the Questions card, and leaves the note out;
 * a note that says something else is kept whole. Two forms in duplicate, for
 * the one office that files only the original.
 */
export function noteRepeatsQuestion(note: string | null | undefined, questions: readonly string[]): boolean {
  if (!note?.trim() || !questions.length) return false;
  const words = meaningful(note);
  if (!words.size) return false;
  return questions.some((q) => {
    const asked = meaningful(q);
    let shared = 0;
    for (const w of words) if (asked.has(w)) shared++;
    return shared * 2 >= words.size;
  });
}
