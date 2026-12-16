/**
 * The assignment queue (#293): every assignment's state machine, in one
 * place the server and the preview both run. It knows nothing about SDKs,
 * files or HTTP: a `Runner` does the agent's work, a `Keeper` stores the
 * records, and `apply` runs a proposal's toil command. What it owns:
 *
 * - **States.** `queued` (waiting for a person to press Start, which a renewed
 *   step that runs code does, or for a free slot), `working`, `needs-you` (proposals or questions to review, a question the
 *   run stopped on with its `ask` tool (#697), or its `interview` (Refine), or an assignment kept from before
 *   #666 that stopped on a possible injection), `done` and `failed`.
 * - **A question stops the run.** The agent's `ask` ends it at needs-you with
 *   the question on the card; a person's answer queues the same assignment
 *   again, with the question and the answer in its prompt.
 * - **One at a time by default.** Queued assignments start in order as
 *   slots free up (`concurrent` in the settings).
 * - **A time limit per run.** At the limit the run is aborted and the
 *   assignment fails saying so.
 * - **Only a person starts a step.** Every assignment comes from a press in
 *   Toil UI (principle 2); nothing on the tracker queues one.
 * - **Events.** Every change is an event with a sequence number, kept for a
 *   while and handed to subscribers: the page's live view and, later, #306's
 *   notifications.
 *
 * A dispatcher with one desk, one stamp, and a firm policy on walk-ins.
 */

import type { AnswerUsage } from '../model-usage.ts';
import type { Proposal } from '../proposal.ts';
import type { Envelope, WorkItem } from '../toil.ts';
import {
  ADAPTERS,
  ADAPTER_NAME,
  MODES,
  modeOf,
  stepWord,
  STEPS,
  answerWords,
  refineOf,
  MAX_INTERVIEW_ANSWER,
  pending,
  writesPlan,
  proposalDiff,
  proposalGaps,
  rewriteOf,
  renewRefusal,
  runMs,
  settledState,
  trackerName,
  type AssignedProposal,
  type AdapterChoice,
  type AssignAdapter,
  type AssignedRule,
  type AssignRequest,
  type AssignSettings,
  type Assignment,
  type AssignmentEvent,
  type AssignmentList,
  type AssignmentRecord,
  type AssignMode,
  type AssignState,
  type Branch,
  type Finding,
  type InterviewAnswer,
  type InterviewQuestion,
  type Plan,
  type PlanStorage,
  type RepoChoice,
  type Summary,
  type TaskSettings,
  type TaskWorktree,
  worksInCode,
  type Report,
  type RulesCheck,
  type StartedOn,
  type Stop,
  type TranscriptEntry,
} from './model.ts';
import { staleness, type Fingerprint, type Staleness } from '../fingerprint.ts';
import { sourceLabel } from '../format.ts';
import { RULE_REF, rewrittenItem, type RewriteJudgement, type RuleFound } from '../rules.ts';
import { stepFindings } from './checks.ts';

/** The most rules of one standard one fix may name: more than any built-in standard has, few enough to read in one prompt. */
const MAX_FIX_RULES = 12;

/**
 * The rule ids a fix request names (#657): `rule` for one, `rules` for several
 * of the same standard, each held to toil's own name form and listed once.
 * Null when the shape is wrong, so the caller can say how to send it.
 */
function ruleIds(v: unknown): string[] | null {
  if (typeof v !== 'object' || v === null) return null;
  const { standard, rule, rules } = v as { standard?: unknown; rule?: unknown; rules?: unknown };
  if (typeof standard !== 'string' || !RULE_REF.test(standard)) return null;
  const ids = rules !== undefined ? rules : rule !== undefined ? [rule] : null;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_FIX_RULES || (rule !== undefined && rules !== undefined)) return null;
  if (!ids.every((id): id is string => typeof id === 'string' && RULE_REF.test(id))) return null;
  return new Set(ids).size === ids.length ? ids : null;
}

/** Rules in a sentence: the ticket rule "A", or the ticket rules "A", "B" and "C". */
export function rulesNamed(rules: ReadonlyArray<Pick<AssignedRule, 'name'>>): string {
  const q = rules.map((r) => `"${r.name}"`);
  return q.length === 1 ? `the ticket rule ${q[0]}` : `the ticket rules ${q.slice(0, -1).join(', ')} and ${q.at(-1)}`;
}

/** A refusal or a failure the page shows as it is: what went wrong, and what to do. */
export class AssignError extends Error {
  constructor(
    message: string,
    readonly fix: string,
    /** The HTTP status the server answers with. */
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Thrown by a runner that stopped short, failing. */
export class RunStopped extends Error {
  constructor(
    readonly reason: Stop['reason'],
    message: string,
    readonly fix: string | null,
    readonly usage: AnswerUsage | null = null,
  ) {
    super(message);
  }
}

/** What a runner is handed for one run. */
export interface RunContext {
  assignment: Assignment;
  item: WorkItem;
  signal: AbortSignal;
  /** Adds a line to the transcript as the run goes. */
  record(entry: Omit<TranscriptEntry, 'at'>): void;
  /**
   * Keeps what the run started on as soon as it is known (#305), so a run
   * that then fails or is stopped still has its fingerprint, and can go
   * stale and be renewed.
   */
  started?(on: StartedOn): void;
  /** The agent's `progress` tool (#697): what it is doing now, for the card's live line. */
  progress?(line: string): void;
  /** What Toil UI found before the run, as the run itself saw it. */
  found?(findings: Finding[]): void;
  /** The task's worktree, kept as soon as it is made, so a run that then fails still shows where its work is. */
  worktree?(w: TaskWorktree): void;
  /** Plan: the rewrite the newest Refine of the item proposed, so the plan builds on it instead of drafting criteria again. */
  refined?: string | null;
}

/** What a finished run hands back. */
export interface RunResult {
  report: Report | null;
  proposals: Proposal[];
  questions: string[];
  usage: AnswerUsage | null;
  startedOn: StartedOn;
  branch: Branch | null;
  /** The agent's `ask` tool (#697): the run stopped on this question, and waits for the person's answer. */
  ask?: { question: string; options: string[] } | null;
  /** Refine's `interview` tool: the run stopped on these questions, and waits for the person's answers. */
  interview?: InterviewQuestion[] | null;
  /** The agent's `finish` tool: how it says the run went. */
  summary?: Omit<Summary, 'at'> | null;
  /** Plan: the plan it wrote. Implement and verify: the plan it was given. */
  plan?: Plan | null;
  /** Why the plan couldn't be read, where a read failed: not the same thing as there being none (principle 12). */
  planUnread?: string | null;
  /** The adapter's own session, where it can pick one up again after an answer. */
  session?: string | null;
}

export interface Runner {
  adapters(): AdapterChoice[];
  /** The adapter chosen in Settings, which the dialog offers first. */
  /** The agent an assignment in this Toil project starts on unless the person picks another; null, and they pick. */
  preferred(toilProject: string): AssignAdapter | null;
  run(ctx: RunContext): Promise<RunResult>;
}

/** Where records live: files under the cache for the server, memory for the preview and the tests. */
export interface Keeper {
  load(): AssignmentRecord[];
  save(record: AssignmentRecord): void;
}

export interface QueueOptions {
  keeper: Keeper;
  runner: Runner;
  /** The toil project's synced items, or null when it has never synced. */
  items(toilProject: string): WorkItem[] | null;
  /** The toil project's repositories with a local path, for implement mode. */
  repos(toilProject: string): Promise<RepoChoice[]>;
  /**
   * Runs one proposal's toil command through the write gate, for this
   * assignment, with --if-unchanged-since set to its basedOn where the command
   * takes it (#667).
   */
  apply(assignment: Assignment, proposal: AssignedProposal): Promise<Envelope>;
  /**
   * Reads one item afresh from its tracker, as Toil UI maps items, after toil
   * refused a proposal because the item changed (#667); null when it couldn't
   * be read. Absent (the sample), a refused proposal stays refused.
   */
  reread?(toilProject: string, item: string): Promise<WorkItem | null>;
  /**
   * Whether the toil this server runs takes --if-unchanged-since on a command
   * (#667). A proposal with no basedOn for such a command is read again
   * before anything is sent, so nothing goes unchecked without a person seeing
   * the item as it is. Absent (the sample, or a toil from before #667), it is
   * sent as it always was.
   */
  takes?(command: string): boolean;
  /**
   * One ticket rule on one item, with the AI agent's verdict on it now (#657):
   * what "Fix with AI agent" is held to before it queues. Null when the toil
   * project doesn't name the rule. Absent, a fix is refused.
   */
  ruleFor?(toilProject: string, item: string, standard: string, rule: string): Promise<RuleFound | null>;
  /**
   * Judges a Refine's rewrite, laid over its item (`rewrittenItem`), against the toil project's ticket rules: a
   * separate call to the person's AI agent, the Ready check's judging on the proposed text. Throws, in words a card
   * shows, when it can't. Absent, a rewrite is never checked, and its card says so.
   */
  checkRewrite?(toilProject: string, item: WorkItem, signal?: AbortSignal): Promise<RewriteJudgement>;
  settings(): AssignSettings;
  /**
   * The fingerprint an assignment of this toil project and mode would start on
   * now, with the builds on disk (#305): what each read holds a run's
   * fingerprint to. Absent, nothing is ever stale.
   */
  current?(toilProject: string, mode: AssignMode): Promise<Fingerprint> | Fingerprint;
  /** What Toil UI keeps for a toil project's agent work, with where its plans go (#697). Absent, nothing runs in a sandbox. */
  task?(toilProject: string): Promise<TaskSettings & { storage: PlanStorage }>;
  /**
   * What Toil UI finds before a run of this step on this item starts (#697): a blocker that isn't done, another agent on
   * a related item or in the same repository, no clone, an item too big for one go, no plan. `others` are the toil
   * project's assignments that are queued, working or waiting on a person, without the one being started.
   */
  findings?(request: { toilProject: string; item: WorkItem; mode: AssignMode; repo: string | null; others: Assignment[]; withPlan?: boolean }): Promise<Finding[]>;
  /** Commits what the agent changed in the task's worktree, on a person's press; the branch as it then stands. */
  commit?(assignment: Assignment, item: WorkItem): Promise<Branch>;
  /** Pushes the task's branch to the remote its card shows, on a person's press. */
  push?(assignment: Assignment): Promise<Branch>;
  /** Keeps a plan privately, in Toil UI's own data folder, on a person's press. */
  keepPlan?(assignment: Assignment, item: WorkItem): Promise<Plan>;
  /** Why renewing can't help now (the server itself is out of date, #305), with the restart command; null when it can. */
  restartNeeded?(): string | null;
  now(): string;
  newId(): string;
  /**
   * Sample data: an assignment saved as working stays working, holding its
   * slot, so the sample shows the state; anywhere else one is a run Toil UI
   * lost when it stopped.
   */
  sample?: boolean;
  /** Timers, so the tests can run the clock. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** How many events are kept for a page that reads them from a sequence number. */
export const KEEP_EVENTS = 500;
/** The most a transcript keeps; older lines are dropped and the transcript says so. */
export const MAX_TRANSCRIPT = 2000;

const strip = ({ transcript: _, ...rest }: AssignmentRecord): Assignment => rest;

export class AssignmentQueue {
  private readonly records = new Map<string, AssignmentRecord>();
  private readonly running = new Map<string, AbortController>();
  private readonly listeners = new Set<(e: AssignmentEvent) => void>();
  private readonly events: AssignmentEvent[] = [];
  private seq = 0;
  /** The sample's seeded working assignments: they hold a slot and never run. */
  private readonly held = new Set<string>();
  /** Proposals being applied now, so a second Apply (another tab, a retry, #307) can't write twice. */
  private readonly applying = new Set<string>();

  constructor(private readonly o: QueueOptions) {
    for (const r of o.keeper.load()) {
      // A record from before Refine's id was refine says clarify (model.ts, modeOf).
      r.mode = modeOf(r.mode) ?? r.mode;
      // A request the tracker queued, from when a label could ask for a step, starts nothing now: only a press does.
      if (r.state === 'queued' && (r as { origin?: unknown }).origin === 'tracker') {
        r.state = 'failed';
        r.waiting = null;
        r.endedAt = o.now();
        r.stop = { reason: 'cancelled', message: 'Asked for on the tracker, which no longer starts a step. Start it from the board or the item page.', fix: null };
        o.keeper.save(r);
      }
      // A run that was going when Toil UI stopped didn't finish, and nothing resumes it on its own.
      if (r.state === 'working' && o.sample) {
        this.held.add(r.id);
        this.running.set(r.id, new AbortController());
      } else if (r.state === 'working') {
        r.state = 'failed';
        r.endedAt = o.now();
        r.stop = { reason: 'interrupted', message: 'Toil UI stopped while this run was under way, so it never finished.', fix: 'Send the item to an agent again.' };
        o.keeper.save(r);
      } else if (r.state === 'needs-you' && settledState(r) !== 'needs-you') {
        // Saved before an applied proposal settled its questions too (#657, round 4): it settles as it would today.
        r.state = settledState(r);
        o.keeper.save(r);
      }
      // A rules check that was under way when Toil UI stopped never came back: it says so, and can be asked for again.
      if (r.rulesCheck?.state === 'checking') {
        r.rulesCheck = { ...r.rulesCheck, state: 'failed', message: 'Toil UI stopped while the rewrite was being checked, so the check never came back.' };
        o.keeper.save(r);
      }
      this.records.set(r.id, r);
    }
    queueMicrotask(() => this.pump());
  }

  /** An assignment without its transcript, with how long it has run by the queue's own clock. */
  private summary(r: AssignmentRecord): Assignment {
    return { ...strip(r), ranMs: runMs(r, this.o.now()) };
  }

  /** Starts whatever the limits now allow: after the settings change. */
  wake() {
    this.pump();
  }

  /** Whether any assignment is running now. */
  get busy(): boolean {
    return this.running.size > 0;
  }

  /** Forgets every assignment, after the cache that held them was wiped. Refused while one runs. */
  wipe() {
    if (this.busy) throw new AssignError('An agent run is under way, so the cache stays until it ends.', 'Stop it from its card on the board, or wait for it to finish, then wipe.', 409);
    this.records.clear();
    this.events.length = 0;
  }

  /** Whether an assignment of this toil project is running now: a rename waits for it (#342). */
  runningIn(toilProject: string): boolean {
    return [...this.running.keys()].some((id) => this.records.get(id)?.toilProject === toilProject);
  }

  /**
   * A toil project toil renamed (#342): its assignments follow it, each saved again
   * and saying so in its transcript, so its lane, its page and the People view
   * still find them. What it started on keeps the old name, which is what it
   * was. Refused while one of them runs, since the run reads its items by name. `path` says how
   * a path under the toil project's code reads after the server moved it.
   */
  renameToilProject(from: string, to: string, path?: (old: string) => string): number {
    if (this.runningIn(from)) throw new AssignError(`An agent run of ${from} is under way, so it can't be renamed yet.`, 'Wait for it to finish, or stop it from its card on the board, then rename the Toil project.', 409);
    let moved = 0;
    for (const r of this.records.values()) {
      if (r.toilProject !== from) continue;
      r.toilProject = to;
      // Its task's folder moved with the toil project's code (#697): the record follows, or Commit would look where nothing is.
      if (path) {
        if (r.worktree) r.worktree = { ...r.worktree, folder: path(r.worktree.folder), ...(r.worktree.gitDir ? { gitDir: path(r.worktree.gitDir) } : {}), ...(r.worktree.clone ? { clone: path(r.worktree.clone) } : {}) };
        if (r.branch) r.branch = { ...r.branch, folder: path(r.branch.folder) };
      }
      this.note(r, 'note', `The Toil project was renamed from ${from} to ${to}.`);
      this.save(r, 'renamed', r.state, `Toil project renamed to ${to}.`);
      moved++;
    }
    return moved;
  }

  /**
   * Whether a run's fingerprint still holds (#305): null when it does, and
   * for one that is done (closed), renewed, or recorded none. The current
   * fingerprint is worked out once per toil project and mode per read.
   */
  private async staleOf(r: AssignmentRecord, seen = new Map<string, Promise<Fingerprint>>()): Promise<Staleness | null> {
    const origin = r.startedOn?.fingerprint;
    if (!this.o.current || !origin || r.state === 'done' || r.renewedBy) return null;
    const key = `${r.toilProject}/${r.mode}`;
    let current = seen.get(key);
    if (!current) seen.set(key, (current = Promise.resolve(this.o.current(r.toilProject, r.mode))));
    try {
      const stale = staleness(origin, await current);
      return stale ? { ...stale, restart: this.o.restartNeeded?.() ?? null } : null;
    } catch {
      // A fingerprint that can't be worked out says nothing either way; the badge waits for the next read.
      return null;
    }
  }

  /** Every assignment for a toil project, newest first, each checked for staleness (#305). */
  async list(toilProject: string): Promise<AssignmentList> {
    const repos = await this.o.repos(toilProject).catch((): RepoChoice[] => []);
    // A settings read that failed is said beside the settings, never shown as the defaults (principle 4).
    let taskProblem: string | null = null;
    const task = this.o.task ? await this.o.task(toilProject).catch((e: unknown) => ((taskProblem = e instanceof AssignError ? `${e.message} ${e.fix}`.trim() : e instanceof Error ? e.message : String(e)), null)) : null;
    const seen = new Map<string, Promise<Fingerprint>>();
    const mine = [...this.records.values()].filter((r) => r.toilProject === toilProject).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      assignments: await Promise.all(mine.map(async (r) => ({ ...this.summary(r), stale: await this.staleOf(r, seen) }))),
      settings: this.o.settings(),
      adapters: this.o.runner.adapters(),
      repos,
      preferred: this.o.runner.preferred(toilProject),
      ...(task ? { task } : {}),
      ...(taskProblem ? { taskProblem } : {}),
    };
  }

  /** What Toil UI finds before a run of this step on this item would start (#697): the Assign form shows it first. */
  async findings(request: Pick<AssignRequest, 'toilProject' | 'item' | 'mode' | 'repo' | 'withPlan'>, except?: string): Promise<Finding[]> {
    const mode = MODES.includes(request?.mode) ? request.mode : null;
    if (typeof request?.toilProject !== 'string' || typeof request.item !== 'string' || !mode) throw new AssignError('Name the Toil project, the item and the step.', 'Send { "toilProject": "<name>", "item": "<owi id>", "mode": "plan" }.');
    const item = this.item(request.toilProject, request.item);
    return this.found(request.toilProject, item, mode, typeof request.repo === 'string' ? request.repo : null, except, typeof request.withPlan === 'boolean' ? request.withPlan : undefined);
  }

  private async found(toilProject: string, item: WorkItem, mode: AssignMode, repo: string | null, except?: string, withPlan?: boolean): Promise<Finding[]> {
    const out: Finding[] = [];
    if (worksInCode(mode)) {
      const task = await this.o.task?.(toilProject);
      if (!task?.sandbox) out.push({ kind: 'sandbox-off', level: 'stop', text: `${stepWord(mode)} runs the project's own commands, and that is off for ${toilProject}.`, fix: `Turn on "Let an agent build and test in a sandbox" for ${toilProject} under Settings, Toil projects, AI agents, then start it again.` });
    }
    // The item's own runs, finished ones too: a Refine this one replaces, a plan already written, a change not committed.
    const runs = [...this.records.values()].filter((r) => r.toilProject === toilProject && r.item === item.id && r.id !== except).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => this.summary(r));
    const own = stepFindings({ item, mode, runs, now: this.o.now(), ...(withPlan !== undefined ? { withPlan } : {}) });
    if (!this.o.findings) return [...out, ...own];
    // A run one of those findings is about is said there, so it isn't said again as "an agent on this item".
    const about = new Set(own.flatMap((f) => (f.run ? [f.run] : [])));
    const others = [...this.records.values()].filter((r) => r.toilProject === toilProject && r.id !== except && !about.has(r.id) && (r.state === 'queued' || r.state === 'working' || r.state === 'needs-you')).map((r) => this.summary(r));
    return [...out, ...own, ...(await this.o.findings({ toilProject, item, mode, repo, others, ...(withPlan !== undefined ? { withPlan } : {}) }))];
  }

  /**
   * What starting a step does to the item's other runs, said in each one's history: a new Refine replaces one that
   * still waits (taken off the queue, stopped, or closed with its rewrite dismissed), and an Implement takes up the plan
   * of a Refine or Plan that waits on nothing but its leftover questions, so neither is left saying "Needs you".
   */
  private supersede(r: AssignmentRecord) {
    const mine = [...this.records.values()].filter((x) => x.toilProject === r.toilProject && x.item === r.item && x.id !== r.id && !x.renewedBy);
    if (r.mode === 'refine' && !r.rules?.length) {
      for (const x of mine.filter((m) => m.mode === 'refine' && !m.rules?.length)) {
        const why = `Replaced by a newer Refine, ${r.id}.`;
        if (x.state === 'queued') this.end(x, 'failed', { reason: 'cancelled', message: why, fix: null });
        else if (x.state === 'working') this.running.get(x.id)?.abort('cancelled');
        else if (x.state === 'needs-you') {
          for (const p of x.proposals) if (pending(p)) p.status = 'dismissed';
          this.note(x, 'note', why);
          const previous = x.state;
          x.state = 'done';
          this.save(x, 'state', previous, why);
        }
      }
    }
    if (r.mode === 'implement') {
      for (const x of mine.filter((m) => (m.mode === 'refine' || m.mode === 'plan') && m.state === 'needs-you' && !m.proposals.some(pending) && !(m.ask && !m.ask.answer) && !(m.interview && !m.interview.answers) && m.stop?.reason !== 'injection')) {
        const why = `Its plan was taken up by Implement, ${r.id}.`;
        this.note(x, 'note', why);
        x.state = 'done';
        this.save(x, 'state', 'needs-you', why);
      }
    }
  }

  /** Every assignment, in every toil project: the People view and #307 read this. */
  all(): Assignment[] {
    return [...this.records.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => this.summary(r));
  }

  get(id: string): AssignmentRecord {
    const r = this.records.get(id);
    if (!r) throw new AssignError(`There is no agent run ${id}.`, 'Open the AI agents panel on the Toil project to see its runs.', 404);
    return { ...structuredClone(r), ranMs: runMs(r, this.o.now()) };
  }

  /** One assignment with its transcript, checked for staleness (#305): what the board's drawer reads. */
  async read(id: string): Promise<AssignmentRecord> {
    const r = this.get(id);
    return { ...r, stale: await this.staleOf(this.records.get(id)!) };
  }

  /**
   * Renews a stale, idle assignment (#305): a new assignment with the same
   * item, mode, adapter and repository, queued as any other, whose prompt
   * carries what the old run left. The old one stays, with its transcript,
   * marked as renewed. Only a person presses it; it never interrupts a run
   * and skips one waiting on a person (renewRefusal).
   */
  async renew(id: string): Promise<Assignment> {
    const old = this.mutable(id);
    const stale = await this.staleOf(old);
    const refused = renewRefusal({ ...old, stale });
    if (refused) throw new AssignError(refused, 'Renew covers stale runs that have stopped and wait on nobody.', 409);
    if (!old.adapter) throw new AssignError('That run has no agent to renew on.', 'Send the item to an agent again, choosing one.');
    this.usable(old.adapter, old.mode);
    // A step that runs the project's commands needs its own press on the consent screen, which Renew isn't: its renewal waits for Start.
    const code = worksInCode(old.mode);
    const item = this.item(old.toilProject, old.item);
    const record = this.create({ toilProject: old.toilProject, item, mode: old.mode, adapter: old.adapter, waiting: code ? 'start' : 'slot', repo: old.repo, renews: old.id, history: historyOf(old, stale!), ...(old.rules?.length ? { rules: old.rules } : {}), ...(old.withPlan !== undefined ? { withPlan: old.withPlan } : {}) });
    old.renewedBy = record.id;
    this.note(old, 'note', `Renewed by a person in Toil UI as ${record.id}, on today's instructions (${stale!.text}).`);
    this.save(old, 'renewed', old.state, `Renewed as ${record.id}.`);
    this.pump();
    return this.summary(this.records.get(record.id)!);
  }

  /** Listens to every event from now on; returns the way to stop. */
  subscribe(listener: (e: AssignmentEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The last event's sequence number: where a listener that wants only what happens next starts (#306). */
  get latest(): number {
    return this.seq;
  }

  /** The events after a sequence number that are still kept. */
  since(seq: number): AssignmentEvent[] {
    return this.events.filter((e) => e.seq > seq);
  }

  /**
   * Assigns an item to an agent and queues the run: the server function the
   * Assign dialog and the Command Center (#307) call. It starts as soon as a
   * slot is free.
   */
  async assign(request: AssignRequest): Promise<Assignment> {
    const req = this.check(request);
    const item = this.item(req.toilProject, req.item);
    const rules = req.standard ? await this.rulesToFix(req.toilProject, item, req.standard) : null;
    const withPlan = req.mode === 'refine' && !rules ? (req.withPlan ?? (await this.refinePlans(req.toilProject))) : undefined;
    const repo = await this.repoOf(req.toilProject, req.mode, req.repo, Boolean(rules), withPlan);
    const findings = await this.ready(req.toilProject, item, req.mode, repo, req.consent === true, undefined, withPlan);
    const record = this.create({ toilProject: req.toilProject, item, mode: req.mode, adapter: req.adapter, waiting: 'slot', repo, ...(rules ? { rules } : {}), ...(withPlan !== undefined ? { withPlan } : {}), findings, ...(worksInCode(req.mode) ? { consent: { at: this.o.now() } } : {}) });
    this.supersede(this.records.get(record.id)!);
    this.pump();
    return this.summary(this.records.get(record.id)!);
  }

  /** Whether a Refine in this toil project goes on to the plan, unless the person says otherwise for the run (principle 13). */
  private async refinePlans(toilProject: string): Promise<boolean> {
    const task = this.o.task ? await this.o.task(toilProject).catch(() => null) : null;
    return refineOf(task).withPlan;
  }

  /**
   * The repository a step works in: implement and verify need one; a step that writes a plan (a Plan, or a Refine that
   * plans in the same run) takes one only when the toil project keeps plans in its repository.
   */
  private async repoOf(toilProject: string, mode: AssignMode, name: string | undefined, fix: boolean, withPlan?: boolean): Promise<string | null> {
    if (worksInCode(mode)) return (await this.repoFor(toilProject, name)).name;
    if (fix || !writesPlan({ mode, withPlan })) return null;
    const task = this.o.task ? await this.o.task(toilProject).catch(() => null) : null;
    if (task?.storage !== 'repo') return null;
    // No repository to keep it in isn't a refusal: the run says the plan is waiting, and offers to keep it privately.
    return this.repoFor(toilProject, name).then((r) => r.name, () => null);
  }

  /** The findings a run starts with; refused when one of them stops it, or when a step that runs commands has no yes for this run. */
  private async ready(toilProject: string, item: WorkItem, mode: AssignMode, repo: string | null, consent: boolean, except?: string, withPlan?: boolean): Promise<Finding[]> {
    const findings = await this.found(toilProject, item, mode, repo, except, withPlan);
    const stop = findings.find((f) => f.level === 'stop');
    if (stop) throw new AssignError(stop.text, stop.fix ?? 'Settle it, then start the step again.', 409);
    if (worksInCode(mode) && !consent) throw new AssignError(`${stepWord(mode)} runs commands on this computer inside a sandbox, and each run needs your yes first.`, 'Start it from the board, which shows what the agent can and cannot reach before it starts.', 409);
    return findings;
  }

  /** Starts an assignment that waits for this: a renewed step that runs code, which needs its own yes to the sandbox. */
  async start(id: string, adapter?: AssignAdapter, consent?: boolean, repo?: string): Promise<Assignment> {
    const r = this.mutable(id);
    if (r.state !== 'queued' || r.waiting !== 'start') throw new AssignError(`Run ${id} isn't waiting for Start: it is ${r.state}.`, 'Only a renewed run of a step that runs code waits for a person to start it.', 409);
    const chosen = adapter ?? r.adapter;
    if (!chosen) throw new AssignError('Choose an agent to start this run.', 'Pick Claude, Copilot or Codex in the dialog, then press Start.');
    if (!ADAPTERS.includes(chosen)) throw new AssignError(`${String(chosen)} isn't an adapter.`, 'Choose claude, copilot or codex.');
    this.usable(chosen, r.mode);
    // The repository the person picked on the Start form, where the run named none.
    r.repo = await this.repoOf(r.toilProject, r.mode, r.repo ?? repo, Boolean(r.rules?.length), r.withPlan);
    r.findings = await this.ready(r.toilProject, this.item(r.toilProject, r.item), r.mode, r.repo, consent === true, r.id, r.withPlan);
    if (worksInCode(r.mode)) r.consent = { at: this.o.now() };
    r.adapter = chosen;
    r.waiting = 'slot';
    this.note(r, 'note', `Started by a person in Toil UI, on ${ADAPTER_NAME[chosen]}.`);
    this.supersede(r);
    this.save(r, 'state', r.state, 'Started by a person; waiting for a free slot.');
    this.pump();
    return this.summary(r);
  }

  /**
   * Answers the question a run stopped on (#697): the same assignment queues again, with the question and the answer in
   * its prompt (or in the adapter's own session, where it keeps one). The press that sends the answer is the press that
   * starts the run again, sandbox included, and the card says so beside it.
   */
  answer(id: string, text: unknown): Assignment {
    const r = this.mutable(id);
    if (!r.ask || r.ask.answer) throw new AssignError(`Run ${id} isn't waiting on an answer.`, 'Only a run that stopped on a question takes one.', 409);
    if (typeof text !== 'string' || !text.trim()) throw new AssignError('Write an answer first.', 'Send { "id": "<assignment id>", "text": "<your answer>" }.');
    if (text.length > MAX_ANSWER) throw new AssignError(`An answer is at most ${MAX_ANSWER} characters.`, 'Shorten it; the agent can ask again.');
    if (!r.adapter) throw new AssignError('That run has no agent to start again on.', 'Send the item to an agent again, choosing one.');
    this.usable(r.adapter, r.mode);
    const at = this.o.now();
    r.answered = [...(r.answered ?? []), { ...r.ask, answer: { text: text.trim(), at } }];
    r.ask = null;
    const previous = r.state;
    r.state = 'queued';
    r.waiting = 'slot';
    r.endedAt = null;
    r.live = null;
    r.runs = (r.runs ?? 1) + 1;
    this.note(r, 'note', 'A person answered the question in Toil UI, and the run starts again with the answer.', text.trim());
    this.save(r, 'state', previous, 'Answered; waiting for a free slot.');
    this.pump();
    return this.summary(r);
  }

  /**
   * Answers a Refine's interview, one answer a question: the suggestion as it was, the person's own words, or "I don't
   * know". The same assignment queues again with every answer in its prompt, fenced as the person's own words. One press,
   * one form: an answer left out is "I don't know", never a refusal.
   */
  interview(id: string, answers: unknown): Assignment {
    const r = this.mutable(id);
    if (!r.interview || r.interview.answers) throw new AssignError(`Run ${id} isn't waiting on an interview.`, 'Only a Refine run that stopped on its questions takes answers.', 409);
    if (!Array.isArray(answers)) throw new AssignError('Send one answer a question.', 'Send { "id": "<assignment id>", "answers": [{ "kind": "accept" | "edit" | "unknown", "text": "…" }, …] }.');
    const items: InterviewAnswer[] = r.interview.questions.map((q, i) => {
      const a = answers[i] as Partial<InterviewAnswer> | undefined;
      const kind = a?.kind === 'accept' || a?.kind === 'edit' ? a.kind : 'unknown';
      const text = typeof a?.text === 'string' ? a.text.trim() : '';
      if (text.length > MAX_INTERVIEW_ANSWER) throw new AssignError(`An answer is at most ${MAX_INTERVIEW_ANSWER} characters.`, 'Shorten it; the agent can ask again.');
      // Accepting a suggestion that isn't there, or editing to nothing, is "I don't know": the agent is never handed an empty answer as settled.
      if (kind === 'accept') return q.suggestion ? { kind, text: q.suggestion } : { kind: 'unknown', text: '' };
      if (kind === 'edit') return text ? { kind, text } : { kind: 'unknown', text: '' };
      return { kind: 'unknown', text: '' };
    });
    if (!r.adapter) throw new AssignError('That run has no agent to start again on.', 'Send the item to an agent again, choosing one.');
    this.usable(r.adapter, r.mode);
    const at = this.o.now();
    const round = { ...r.interview, answers: { items, at } };
    r.interviewed = [...(r.interviewed ?? []), round];
    r.interview = null;
    const previous = r.state;
    r.state = 'queued';
    r.waiting = 'slot';
    r.endedAt = null;
    r.live = null;
    r.runs = (r.runs ?? 1) + 1;
    this.note(r, 'note', 'A person answered the interview in Toil UI, and the run starts again with the answers.', round.questions.map((q, i) => `${i + 1}. ${q.question}\n   ${answerWords(q, items[i]!)}`).join('\n'));
    this.save(r, 'state', previous, 'Answered; waiting for a free slot.');
    this.pump();
    return this.summary(r);
  }

  /**
   * The rewrite the newest Refine of an item proposed, as text, for a Plan of the same item: the plan builds on it rather
   * than drafting acceptance criteria again. A dismissed rewrite was turned down, so it counts for nothing.
   */
  private refinedText(r: AssignmentRecord): string | null {
    const last = [...this.records.values()]
      .filter((o) => o.id !== r.id && o.toilProject === r.toilProject && o.item === r.item && o.mode === 'refine' && !o.rules?.length)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .find((o) => o.proposals.some((p) => p.item === r.item && p.status !== 'dismissed' && !p.id.endsWith(PLAN_PROPOSAL)));
    const p = last?.proposals.find((x) => x.item === r.item && x.status !== 'dismissed' && !x.id.endsWith(PLAN_PROPOSAL));
    if (!p) return null;
    const fields = Object.entries(p.input ?? {})
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(([k, v]) => `${k}:\n${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}`);
    return [`${p.status === 'applied' ? 'Applied' : 'Proposed, not applied yet'}: ${p.title}`, ...fields].join('\n\n');
  }

  /** A step's work, idle: what commit, push and keeping a plan all need. */
  private idle(id: string, what: string): AssignmentRecord {
    const r = this.mutable(id);
    if (this.running.has(id) || r.state === 'queued') throw new AssignError(`Run ${id} is ${r.state}, so there is nothing to ${what} yet.`, 'Wait for the run to finish, or stop it.', 409);
    return r;
  }

  /** Commits what the agent changed in the task's worktree, exactly as the diff shows it: only on a person's press (#697). */
  async commit(id: string): Promise<Assignment> {
    const r = this.idle(id, 'commit');
    if (!this.o.commit) throw new AssignError("This Toil UI can't commit: it has no copy of the code.", 'Start toil-ui with its cache.', 404);
    if (!r.branch?.files.length) throw new AssignError('That run changed no file, so there is nothing to commit.', 'Read its summary for what it did instead.', 409);
    if (r.branch.cut || r.branch.hidden.length || r.branch.diff === null) throw new AssignError("Part of the change isn't shown here, so Toil UI won't commit it unread.", `Look at the folder yourself (${r.branch.folder}) and commit there with your own git.`, 409);
    r.branch = await this.act(r, 'commit', () => this.o.commit!(this.summary(r), this.item(r.toilProject, r.item)));
    this.note(r, 'note', `A person committed the change on ${r.branch.name} in Toil UI.`, r.branch.commits?.at(-1)?.commit ?? undefined);
    this.save(r, 'proposal', r.state, `Committed on ${r.branch.name}.`);
    this.shareBranch(r);
    return this.summary(r);
  }

  /** Pushes the task's branch to the remote its card shows: only on a person's press, with the person's own git (#697). */
  async push(id: string): Promise<Assignment> {
    const r = this.idle(id, 'push');
    if (!this.o.push) throw new AssignError("This Toil UI can't push: it has no copy of the code.", 'Start toil-ui with its cache.', 404);
    if (!r.branch?.commits?.length) throw new AssignError('Nothing is committed on that branch yet.', 'Press Commit first, once you have read the change.', 409);
    if (r.branch.files.length) throw new AssignError("The folder holds changes that aren't committed, so the push would leave them behind.", 'Press Commit first, or look at the folder yourself.', 409);
    const before = r.branch.pushed?.at ?? null;
    r.branch = await this.act(r, 'push', () => this.o.push!(this.summary(r)));
    if ((r.branch.pushed?.at ?? null) === before) {
      // Nothing was pushed: where it would go wasn't what the card showed. The card shows it now, and the press is asked again.
      this.save(r, 'proposal', r.state, 'Where the branch would be pushed is on the card now.');
      throw new AssignError(`Nothing was pushed yet: the card hadn't shown where ${r.branch.name} would go.`, `It would go to ${r.branch.remote ?? 'an address Toil UI could not read'}. Read the address on the card, then press Push again.`, 409);
    }
    this.note(r, 'note', `A person pushed ${r.branch.name} in Toil UI.`, r.branch.pushed?.remote);
    this.save(r, 'proposal', r.state, `Pushed ${r.branch.name}.`);
    this.shareBranch(r);
    return this.summary(r);
  }

  /**
   * A task's steps share one folder and one branch, so a commit or a push pressed on one step's card is true of the
   * others too: each takes the branch as it now stands (found on a live run, #697: Implement's card still said "not pushed"
   * after Verify's card pushed, and refused to open the pull request).
   */
  private shareBranch(r: AssignmentRecord): void {
    if (!r.branch) return;
    for (const x of this.records.values()) {
      if (x.id === r.id || x.toilProject !== r.toilProject || x.item !== r.item || !x.branch || x.branch.name !== r.branch.name || x.branch.folder !== r.branch.folder) continue;
      x.branch = { ...r.branch };
      this.save(x, 'proposal', x.state, `${r.branch.name} changed from another step's card.`);
    }
  }

  /**
   * A run's branch, with what the task's other steps already know of it: a run only sees that the branch is ahead, not
   * when a person committed it or where they pushed it, and another step's card recorded both.
   */
  private knownBranch(r: AssignmentRecord, branch: Branch | null): Branch | null {
    const head = branch?.commits?.at(-1)?.commit;
    if (!branch || !head) return branch;
    for (const x of this.records.values()) {
      if (x.id === r.id || x.toilProject !== r.toilProject || x.item !== r.item || !x.branch || x.branch.name !== branch.name || x.branch.folder !== branch.folder) continue;
      if (x.branch.commits?.at(-1)?.commit === head) return { ...branch, commits: x.branch.commits, pushed: branch.pushed ?? x.branch.pushed };
    }
    return branch;
  }

  /** Keeps a plan that isn't where the toil project keeps plans privately instead: only on this press, never quietly (#697). */
  async keepPlan(id: string): Promise<Assignment> {
    const r = this.idle(id, 'keep');
    if (!this.o.keepPlan) throw new AssignError("This Toil UI keeps no plans of its own.", 'Start toil-ui with its cache.', 404);
    if (!r.plan?.text) throw new AssignError('That run wrote no plan.', 'Send the item for its Plan step again.', 409);
    r.plan = await this.act(r, 'keep', () => this.o.keepPlan!(this.summary(r), this.item(r.toilProject, r.item)));
    // The proposal that would have put it on the work item is settled by this choice.
    for (const p of r.proposals) if (p.id.endsWith(PLAN_PROPOSAL) && pending(p)) p.status = 'dismissed';
    this.note(r, 'note', `A person kept the plan privately in Toil UI (${r.plan.name}).`);
    this.settle(r, 'Plan kept privately.');
    return this.summary(r);
  }

  /** One press at a time per assignment and action, so a second tab can't commit or push twice. */
  private async act<T>(r: AssignmentRecord, what: string, run: () => Promise<T>): Promise<T> {
    const key = `${r.id}/${what}`;
    if (this.applying.has(key)) throw new AssignError(`That ${what} is running now.`, 'Wait for it to finish; the card says what came of it.', 409);
    this.applying.add(key);
    try {
      return await run();
    } finally {
      this.applying.delete(key);
    }
  }

  /** Stops a run, or takes a queued assignment off the queue. */
  cancel(id: string): Assignment {
    const r = this.mutable(id);
    const run = this.running.get(id);
    if (run && this.held.delete(id)) {
      this.running.delete(id);
      this.end(r, 'failed', { reason: 'cancelled', message: 'Stopped by a person in Toil UI.', fix: null });
      this.pump();
      return this.summary(r);
    }
    if (run) {
      run.abort('cancelled');
      return this.summary(r);
    }
    if (r.state !== 'queued') throw new AssignError(`Run ${id} is ${r.state}, so there is nothing to stop.`, 'Only a queued or working run can be stopped.', 409);
    this.end(r, 'failed', { reason: 'cancelled', message: 'Taken off the queue by a person before it started.', fix: null });
    return this.summary(r);
  }

  /** Runs one pending proposal through toil's write gate and records what came of it. */
  async apply(id: string, proposalId: string): Promise<Assignment> {
    const r = this.mutable(id);
    const p = r.proposals.find((x) => x.id === proposalId);
    if (!p) throw new AssignError(`Run ${id} has no proposal ${proposalId}.`, 'Reload it; its proposals are listed in its drawer on the board.', 404);
    if (p.status === 'applied') throw new AssignError(`That proposal was applied ${p.outcome?.at ?? 'already'}.`, 'Nothing to do: it is in the tracker.', 409);
    if (p.status === 'dismissed') throw new AssignError('That proposal was dismissed.', 'Send the item to an agent again for a fresh proposal.', 409);
    if (!p.command || !p.input) throw new AssignError("toil has no command for this proposal, so there is nothing to apply here.", p.note ?? 'Make the change by hand.');
    // A rewrite that still holds a placeholder would write it into the item; the card says so, and this holds to it.
    // A pull request for a branch nobody pushed would be refused by the host, less plainly than this.
    if (r.branch && !r.branch.pushed && /\bpr create$|\bpull-request create$/.test(p.command)) throw new AssignError(`${r.branch.name} isn't pushed yet, so there is nothing to open a code review from.`, 'Commit and push the branch from this card first.', 409);
    const gaps = proposalGaps(p);
    if (gaps.length) throw new AssignError(`That rewrite still has ${gaps.length === 1 ? 'a gap' : `${gaps.length} gaps`} to fill (${gaps.join('; ')}), so it isn't applied.`, 'Answer the questions in the tracker and ask for a new rewrite, or dismiss this one.', 409);
    if (!p.basedOn && this.o.takes?.(p.command)) return this.changed(r, p, this.o.now(), true);
    const key = `${id}/${proposalId}`;
    if (this.applying.has(key)) throw new AssignError('That proposal is being applied now.', 'Wait for it to finish; its card says what came of it.', 409);
    this.applying.add(key);
    let envelope: Envelope;
    try {
      envelope = await this.o.apply(this.summary(r), p);
    } finally {
      this.applying.delete(key);
    }
    const at = this.o.now();
    if (!envelope.ok && envelope.error.code === 'CHANGED_SINCE_READ') return this.changed(r, p, at);
    p.status = envelope.ok ? 'applied' : 'failed';
    delete p.changed;
    p.outcome = envelope.ok
      ? { at, ok: true, message: `Applied with toil ${p.command}.` }
      : { at, ok: false, message: `${envelope.error.message}${envelope.error.fix ? ` ${envelope.error.fix}` : ''}`, code: envelope.error.code };
    // The plan's own proposal (#697): applied, the plan is where the toil project keeps plans; refused, the card says why and offers to keep it privately.
    if (p.id.endsWith(PLAN_PROPOSAL) && r.plan) r.plan = { ...r.plan, waiting: envelope.ok ? null : `The plan isn't on the work item: ${p.outcome.message}` };
    this.note(r, 'proposal', `${envelope.ok ? 'Applied' : 'Tried to apply'}: ${p.title}`, p.outcome.message);
    this.settle(r, `${envelope.ok ? 'Applied' : 'Apply failed'}: ${p.title}`);
    return this.summary(r);
  }

  /**
   * toil refused the proposal because the item changed in the tracker after
   * the agent read it, and wrote nothing (#667). The item is read again, so
   * the card shows what it holds now beside what the proposal sets, and the
   * proposal waits for a person again, based on that read: the next Apply is
   * theirs, made knowing what changed. Nothing is applied on its own. When the
   * item can't be read, the proposal keeps its old basedOn, so an Apply is
   * refused again rather than laid over a copy nobody has seen. `unbased`:
   * nothing was sent at all, because the proposal had no time to check
   * against, and the same read gives it one.
   */
  private async changed(r: AssignmentRecord, p: AssignedProposal, at: string, unbased = false): Promise<Assignment> {
    const tracker = trackerName(this.o.items(r.toilProject)?.find((i) => i.id === p.item)?.source.area ?? p.item.split(':')[0]);
    let fresh: WorkItem | null = null;
    let why = '';
    try {
      fresh = this.o.reread ? await this.o.reread(r.toilProject, p.item) : null;
    } catch (e) {
      why = ` ${e instanceof Error ? e.message : String(e)}`;
    }
    // A copy with no updated time can't be checked against, so it counts as not read: the old basis stays, and Apply stays refused.
    if (fresh && !fresh.updated) {
      fresh = null;
      why = ` It came back with no time it was last changed.`;
    }
    p.changed = { at, tracker, reread: fresh !== null, ...(unbased ? { unbased: true as const } : {}) };
    const first = unbased ? `Nothing was applied: Toil UI had no time to check it against ${tracker} for newer changes.` : 'Nothing was applied.';
    if (fresh) {
      p.status = 'pending';
      p.diff = proposalDiff(p, fresh);
      p.basedOn = fresh.updated;
      p.outcome = { at, ok: false, message: `${first} The table shows what ${tracker} holds now.` };
    } else {
      p.status = 'failed';
      p.outcome = { at, ok: false, message: `${first.slice(0, -1)}, and Toil UI couldn't read it again.${why} Apply again reads it first; nothing is written until it is read.` };
    }
    this.note(r, 'proposal', `${unbased ? 'Not checked yet' : 'Changed since the agent read it'}: ${p.title}`, p.outcome.message);
    this.settle(r, `${unbased ? `Not checked against ${tracker}` : `Changed in ${tracker}`}: ${p.title}`);
    return this.summary(r);
  }

  dismiss(id: string, proposalId: string): Assignment {
    const r = this.mutable(id);
    const p = r.proposals.find((x) => x.id === proposalId);
    if (!p) throw new AssignError(`Run ${id} has no proposal ${proposalId}.`, 'Reload it; its proposals are listed in its drawer on the board.', 404);
    if (!pending(p) && p.status !== 'failed') throw new AssignError(`That proposal is ${p.status}.`, 'Only a proposal still waiting can be dismissed.', 409);
    p.status = 'dismissed';
    this.note(r, 'proposal', `Dismissed: ${p.title}`);
    this.settle(r, `Dismissed: ${p.title}`);
    return this.summary(r);
  }

  /**
   * Checks a Refine's rewrite against the ticket rules again, on a person's press: after a check failed, or the rules
   * changed since. Refused while one is running, or when there is no rewrite to check.
   */
  checkRewrite(id: string): Assignment {
    const r = this.mutable(id);
    if (!rewriteOf(r)) throw new AssignError(`Run ${id} has no rewrite of its item to check.`, 'Only a Refine that proposed a rewrite can be checked against the ticket rules.', 409);
    if (!this.o.checkRewrite) throw new AssignError("This Toil UI can't check a rewrite against the ticket rules.", 'Read the rewrite against them yourself before you apply it.', 404);
    if (r.rulesCheck?.state === 'checking') throw new AssignError('The rewrite is being checked against the ticket rules now.', 'Wait for it; the card says what came of it.', 409);
    void this.checkRules(r);
    return this.summary(r);
  }

  /** Judges the rewrite now on the item as last synced, keeping each step on the record so the card can say where it is. */
  private async checkRules(r: AssignmentRecord): Promise<void> {
    const p = rewriteOf(r);
    if (!p || !this.o.checkRewrite) return;
    const item = this.o.items(r.toilProject)?.find((i) => i.id === r.item);
    const at = this.o.now();
    const set = (c: RulesCheck, message: string) => {
      r.rulesCheck = c;
      this.save(r, 'proposal', r.state, message);
    };
    if (!item) return set({ proposal: p.id, state: 'failed', rules: 0, verdicts: [], by: null, at, message: `${r.item} isn't in Toil UI's last sync, so there was no item to lay the rewrite over.` }, 'The rewrite could not be checked.');
    set({ proposal: p.id, state: 'checking', rules: 0, verdicts: [], by: null, at, message: null }, 'Checking the rewrite against the ticket rules.');
    try {
      const j = await this.o.checkRewrite(r.toilProject, rewrittenItem(item, p.diff));
      const notes = j.notes.length ? j.notes.join(' ') : null;
      this.note(r, 'note', j.rules === 0 ? 'The Toil project names no ticket rules, so the rewrite was not checked against any.' : `The rewrite was checked against ${j.rules === 1 ? 'the ticket rule' : `${j.rules} ticket rules`} by ${j.by}`, notes ?? undefined);
      set(j.rules === 0 ? { proposal: p.id, state: 'none', rules: 0, verdicts: [], by: null, at: j.at, message: null } : { proposal: p.id, state: 'read', rules: j.rules, verdicts: j.verdicts, by: j.by, at: j.at, message: notes }, 'The rewrite was checked against the ticket rules.');
    } catch (e) {
      const message = e instanceof Error ? `${e.message}${(e as { fix?: string }).fix ? ` ${(e as { fix?: string }).fix}` : ''}` : String(e);
      this.note(r, 'error', 'The rewrite could not be checked against the ticket rules', message);
      set({ proposal: p.id, state: 'failed', rules: 0, verdicts: [], by: null, at: this.o.now(), message }, 'The rewrite could not be checked.');
    }
  }

  /** A person has read the questions and the report: done, with any proposal left dismissed. */
  finish(id: string): Assignment {
    const r = this.mutable(id);
    if (r.state !== 'needs-you') throw new AssignError(`Run ${id} is ${r.state}, not waiting on you.`, 'Only a run that needs you can be marked reviewed.', 409);
    for (const p of r.proposals) if (pending(p)) p.status = 'dismissed';
    r.questions = [];
    this.note(r, 'note', 'Marked reviewed by a person.');
    const previous = r.state;
    r.state = 'done';
    this.save(r, 'state', previous, 'Marked reviewed.');
    return this.summary(r);
  }

  // ---------------------------------------------------------------- inside

  private check(input: AssignRequest): AssignRequest {
    const r = (typeof input === 'object' && input !== null ? input : {}) as Partial<AssignRequest>;
    const shape = 'Send { "toilProject": "<name>", "item": "<owi id>", "mode": "refine", "adapter": "codex" }, with "repo" and "consent": true for implement and verify.';
    if (r.withPlan !== undefined && typeof r.withPlan !== 'boolean') throw new AssignError('withPlan is true or false.', shape);
    if (typeof r.toilProject !== 'string' || !r.toilProject) throw new AssignError('An assignment needs a Toil project.', shape);
    if (typeof r.item !== 'string' || !r.item) throw new AssignError('An assignment needs the OWI id of a work item.', shape);
    if (!MODES.includes(r.mode as never)) throw new AssignError(`${JSON.stringify(r.mode)} isn't a step.`, `Choose ${STEPS.map((s) => stepWord(s).toLowerCase()).join(', ')} or investigate.`);
    if (!ADAPTERS.includes(r.adapter as never)) throw new AssignError(`${JSON.stringify(r.adapter)} isn't an adapter.`, 'Choose claude, copilot or codex.');
    if (r.repo !== undefined && (typeof r.repo !== 'string' || !r.repo)) throw new AssignError('repo names one of the Toil project\'s repositories.', shape);
    if (r.standard !== undefined) {
      const ruleShape = 'Send "standard": { "standard": "<name>", "rule": "<id>" } for one ticket rule, or "rules": ["<id>", …] for several of one standard, with mode refine.';
      if (!ruleIds(r.standard)) throw new AssignError('standard names ticket rules by their standard and rule ids.', ruleShape);
      if (r.mode !== 'refine') throw new AssignError('Fixing an item to meet a ticket rule is a Refine.', ruleShape);
    }
    this.usable(r.adapter!, r.mode!);
    return r as AssignRequest;
  }

  /**
   * The ticket rules a fix is asked to meet (#657), as the AI agent judged them on the item's current text. One rule is
   * refused unless it was judged missed, since otherwise there is nothing known to fix: met, doesn't apply, unsure, or
   * not judged yet. Of several, the ones judged missed are kept, and the request is refused only when none is left.
   */
  private async rulesToFix(toilProject: string, item: WorkItem, ref: NonNullable<AssignRequest['standard']>): Promise<AssignedRule[]> {
    const ids = ruleIds(ref)!;
    if (!this.o.ruleFor) throw new AssignError("This Toil UI can't read ticket rules, so it can't ask for a fix to one.", 'Start toil-ui with its cache, or with --sample for the sample.', 404);
    const found = await Promise.all(ids.map((id) => this.o.ruleFor!(toilProject, item.id, ref.standard, id)));
    const missed = found.filter((f): f is RuleFound & { verdict: NonNullable<RuleFound['verdict']> } => f !== null && f.verdict?.verdict === 'missed');
    if (missed.length > 0) return missed.map((f) => ({ standard: f.standard, rule: f.rule, name: f.name, text: f.text, reason: f.verdict.reason, quote: f.verdict.quote, by: f.verdict.by }));
    const judgeFirst = 'Press Refine with AI agent on the item instead: it checks the ticket rules first, and only a rule judged missed on its current text can be fixed on its own.';
    if (ids.length > 1) throw new AssignError(`None of those ${ids.length} ticket rules of ${ref.standard} is judged missed on ${item.source.key}'s current text, so there is nothing known to fix.`, judgeFirst, 409);
    const one = found[0];
    if (!one) throw new AssignError(`${ref.standard}/${ids[0]} isn't one of this Toil project's ticket rules, so there is nothing to fix.`, 'Open the item again: its rows list the rules the Toil project names.', 409);
    if (!one.verdict) throw new AssignError(`"${one.name}" isn't judged on ${item.source.key}'s current text yet, so nothing is known to be missing.`, judgeFirst, 409);
    if (one.verdict.verdict === 'met') throw new AssignError(`${one.verdict.by} judged that ${item.source.key} already meets "${one.name}", so there is nothing to fix.`, 'Sync again if the item changed, then press Refine with AI agent, which checks it against the ticket rules again.', 409);
    if (one.verdict.verdict === 'na') throw new AssignError(`${one.verdict.by} judged that "${one.name}" doesn't apply to ${item.source.key}, so there is nothing to fix.`, 'Edit the rule under Settings, Ticket rules if it should apply.', 409);
    throw new AssignError(`${one.verdict.by} was unsure whether ${item.source.key} meets "${one.name}": ${one.verdict.reason}`, 'Only a rule judged missed can be fixed: read the item and the rule, and edit either if it is unclear.', 409);
  }

  /** Refuses an adapter that can't run here, or can't take this mode. */
  private usable(adapter: AssignAdapter, mode: Assignment['mode']) {
    const choice = this.o.runner.adapters().find((a) => a.name === adapter);
    if (choice?.problem) throw new AssignError(choice.problem, 'Set the adapter up under Settings, AI agent, or choose another.');
    if (worksInCode(mode) && choice?.implement) throw new AssignError(choice.implement, 'Choose an agent the dialog offers for this step, or plan or investigate instead.');
  }

  /** "Jira PAY-103" for an event, from the last sync; nothing where the sync doesn't hold the item, and the notice falls back to its id. */
  private itemName(r: Pick<AssignmentRecord, 'toilProject' | 'item'>): { itemName?: string } {
    const item = this.o.items(r.toilProject)?.find((i) => i.id === r.item);
    return item ? { itemName: `${sourceLabel(item.source.area)} ${item.source.key}` } : {};
  }

  private item(toilProject: string, id: string): WorkItem {
    const items = this.o.items(toilProject);
    if (!items) throw new AssignError(`Toil UI hasn't synced ${toilProject} yet, so the agent has no item to work on.`, 'Press Sync now in the Sync panel, then send it to an agent again.', 409);
    const item = items.find((i) => i.id === id);
    if (!item) throw new AssignError(`${toilProject} has no item ${id} in Toil UI's last sync.`, 'Sync the Toil project, or pick an item its board shows.', 404);
    return item;
  }

  private async repoFor(toilProject: string, name: string | undefined): Promise<RepoChoice> {
    const repos = await this.o.repos(toilProject);
    if (!repos.length) throw new AssignError(`${toilProject} lists no repository Toil UI can copy, so there is no code to work in.`, `Add one under Settings, Toil projects, then send it to an agent again.`);
    if (name === undefined) {
      if (repos.length === 1) return repos[0]!;
      throw new AssignError(`${toilProject} lists ${repos.length} repositories; say which one to work in.`, `Choose one of ${repos.map((r) => r.name).join(', ')}.`);
    }
    const hit = repos.find((r) => r.name === name);
    if (!hit) throw new AssignError(`${toilProject} has no repository ${name} Toil UI can copy.`, `Choose one of ${repos.map((r) => r.name).join(', ')}.`);
    return hit;
  }

  private create(o: Pick<Assignment, 'toilProject' | 'mode' | 'adapter' | 'waiting' | 'repo'> & Pick<Partial<Assignment>, 'renews' | 'history' | 'rules' | 'findings' | 'consent' | 'withPlan'> & { item: WorkItem }): AssignmentRecord {
    const at = this.o.now();
    const record: AssignmentRecord = {
      id: this.o.newId(),
      toilProject: o.toilProject,
      item: o.item.id,
      itemTitle: o.item.title,
      mode: o.mode,
      adapter: o.adapter,
      state: 'queued',
      waiting: o.waiting,
      repo: o.repo,
      createdAt: at,
      startedAt: null,
      endedAt: null,
      stop: null,
      report: null,
      questions: [],
      proposals: [],
      usage: null,
      startedOn: null,
      branch: null,
      ...(o.renews ? { renews: o.renews, history: o.history ?? null } : {}),
      ...(o.rules?.length ? { rules: o.rules } : {}),
      ...(o.withPlan !== undefined ? { withPlan: o.withPlan } : {}),
      ...(o.findings?.length ? { findings: o.findings } : {}),
      ...(o.consent ? { consent: o.consent } : {}),
      transcript: [],
    };
    const who = o.renews
      ? `Renewed by a person in Toil UI from ${o.renews}, on ${o.adapter ? ADAPTER_NAME[o.adapter] : 'an agent'}, to ${stepWord(o.mode).toLowerCase()}, with what that run left as context.`
      : `Sent by a person in Toil UI to ${o.adapter ? ADAPTER_NAME[o.adapter] : 'an agent'}, to ${stepWord(o.mode).toLowerCase()}${o.withPlan ? ' and plan in the same run' : ''}${o.rules?.length ? `, to meet ${rulesNamed(o.rules)}` : ''}${o.consent ? ', with their yes to the sandbox for this run' : ''}.`;
    record.transcript.push({ at, kind: 'note', title: who });
    this.records.set(record.id, record);
    this.save(record, 'created', null, who);
    return record;
  }

  private mutable(id: string): AssignmentRecord {
    const r = this.records.get(id);
    if (!r) throw new AssignError(`There is no agent run ${id}.`, 'Open the AI agents panel on the Toil project to see its runs.', 404);
    return r;
  }

  private note(r: AssignmentRecord, kind: TranscriptEntry['kind'], title: string, detail?: string) {
    const entry: TranscriptEntry = { at: this.o.now(), kind, title, ...(detail !== undefined ? { detail } : {}) };
    r.transcript.push(entry);
    // The first line, this note and the newest lines: MAX_TRANSCRIPT entries in all, so a line's number stops at the cap.
    if (r.transcript.length > MAX_TRANSCRIPT) r.transcript.splice(1, r.transcript.length - MAX_TRANSCRIPT + 1, { at: this.o.now(), kind: 'note', title: `Earlier lines were dropped: a transcript keeps the first line and the last ${MAX_TRANSCRIPT - 2}.` });
    this.tell(r, entry);
  }

  /**
   * A transcript line as it is written (#697), for a drawer that is open on the run: handed to whoever is listening now and
   * kept nowhere, with the last kept event's number, so a chatty run can't push a state change out of the kept events.
   */
  private tell(r: AssignmentRecord, entry: TranscriptEntry) {
    if (!this.listeners.size) return;
    const event: AssignmentEvent = { ...this.eventOf(r, 'line', r.state, entry.title), seq: this.seq, line: { n: r.transcript.length - 1, entry }, live: r.live ?? null };
    this.hand(event);
  }

  private eventOf(r: AssignmentRecord, kind: AssignmentEvent['kind'], previous: AssignState | null, message: string): AssignmentEvent {
    return {
      seq: this.seq,
      at: this.o.now(),
      id: r.id,
      toilProject: r.toilProject,
      item: r.item,
      kind,
      state: r.state,
      previous,
      message,
      itemTitle: r.itemTitle,
      ...this.itemName(r),
      adapter: r.adapter,
      stop: r.stop?.reason ?? null,
      pending: r.proposals.filter(pending).length,
      questions: r.questions.length + (r.ask && !r.ask.answer ? 1 : 0) + (r.interview && !r.interview.answers ? r.interview.questions.length : 0),
    };
  }

  private hand(event: AssignmentEvent) {
    for (const l of this.listeners) {
      try {
        l(event);
      } catch {
        // A listener that throws loses the event, never the assignment.
      }
    }
  }

  private save(r: AssignmentRecord, kind: AssignmentEvent['kind'], previous: AssignState | null, message: string) {
    this.o.keeper.save(r);
    this.seq++;
    const event = this.eventOf(r, kind, previous, message);
    this.events.push(event);
    if (this.events.length > KEEP_EVENTS) this.events.splice(0, this.events.length - KEEP_EVENTS);
    this.hand(event);
  }

  /** After a person acted on a proposal: needs you while anything waits, else done. */
  private settle(r: AssignmentRecord, message: string) {
    const previous = r.state;
    if (r.state === 'needs-you') r.state = settledState(r);
    this.save(r, previous === r.state ? 'proposal' : 'state', previous, message);
  }

  private end(r: AssignmentRecord, state: AssignState, stop: Stop | null) {
    const previous = r.state;
    r.state = state;
    r.waiting = null;
    r.endedAt = this.o.now();
    r.stop = stop;
    if (stop) this.note(r, stop.reason === 'injection' ? 'note' : 'error', stop.message, stop.fix ?? undefined);
    this.save(r, 'state', previous, stop?.message ?? (r.ask && !r.ask.answer ? `The agent asks: ${r.ask.question}` : r.interview && !r.interview.answers ? `The agent asks ${r.interview.questions.length === 1 ? 'a question' : `${r.interview.questions.length} questions`}.` : state === 'needs-you' ? 'Finished: proposals or questions wait on you.' : 'Finished.'));
  }

  /** Starts queued assignments, oldest first, while slots are free. */
  private pump() {
    const { concurrent } = this.o.settings();
    while (this.running.size < concurrent) {
      const next = [...this.records.values()].filter((r) => r.state === 'queued' && r.waiting === 'slot').sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (!next) return;
      void this.run(next);
    }
  }

  private async run(r: AssignmentRecord) {
    const controller = new AbortController();
    this.running.set(r.id, controller);
    const { timeLimitMinutes } = this.o.settings();
    const setTimer = this.o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = this.o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    const timer = setTimer(() => controller.abort('time'), timeLimitMinutes * 60_000);
    const previous = r.state;
    r.state = 'working';
    r.waiting = null;
    r.startedAt = this.o.now();
    r.endedAt = null;
    r.live = null;
    this.note(r, 'note', `Started on ${r.adapter ? ADAPTER_NAME[r.adapter] : 'no adapter'}, with a time limit of ${timeLimitMinutes} minutes.`);
    this.save(r, 'state', previous, 'Working.');
    try {
      const item = this.item(r.toilProject, r.item);
      // The synced items as the run starts: every proposal is based on these, never on a sync that lands while the agent works.
      const started = this.o.items(r.toilProject) ?? [];
      const result = await this.o.runner.run({
        assignment: this.summary(r),
        item,
        signal: controller.signal,
        record: (e) => this.note(r, e.kind, e.title, e.detail),
        started: (on) => void ((r.startedOn = on), this.o.keeper.save(r)),
        progress: (line) => {
          r.live = line.replace(/\s+/g, ' ').trim().slice(0, MAX_LIVE) || null;
          if (r.live) this.note(r, 'activity', `Now: ${r.live}`);
        },
        found: (findings) => void (r.findings = findings),
        worktree: (w) => void ((r.worktree = w), this.o.keeper.save(r)),
        ...(r.mode === 'plan' ? { refined: this.refinedText(r) } : {}),
      });
      if (controller.signal.aborted) throw controller.signal.reason;
      r.live = null;
      r.ask = result.ask ? { question: result.ask.question, options: result.ask.options, at: this.o.now() } : null;
      r.interview = result.interview?.length ? { questions: result.interview, at: this.o.now() } : null;
      r.summary = result.summary ? { ...result.summary, at: this.o.now() } : null;
      if (result.plan !== undefined) r.plan = result.plan;
      if (result.planUnread !== undefined) r.planUnread = result.planUnread;
      if (result.session !== undefined) r.session = result.session;
      r.report = result.report;
      r.questions = result.questions;
      // Each proposal is based on its item as synced when the run started: that updated time goes with the Apply (#667).
      r.proposals = result.proposals.map((p) => {
        const target = p.item === item.id ? item : started.find((i) => i.id === p.item);
        return { ...p, status: 'pending' as const, diff: proposalDiff(p, target), basedOn: target?.updated ?? null };
      });
      r.usage = result.usage;
      r.startedOn = result.startedOn;
      r.branch = this.knownBranch(r, result.branch);
      for (const p of r.proposals) this.note(r, 'proposal', `Proposed: ${p.title}`, p.command ? `toil ${p.command} ${JSON.stringify(p.input)}` : (p.note ?? undefined));
      r.rulesCheck = null;
      this.end(r, settledState(r), null);
      // The rewrite is checked against the ticket rules as soon as it is ready, before anyone applies it; the run has ended either way.
      if (rewriteOf(r) && this.o.checkRewrite) void this.checkRules(r);
    } catch (e) {
      const why = controller.signal.aborted ? controller.signal.reason : null;
      if (e instanceof RunStopped && e.usage) r.usage = e.usage;
      let stop: Stop;
      if (why === 'time') stop = { reason: 'time', message: `Stopped at the time limit of ${timeLimitMinutes} minutes, before the agent finished.`, fix: 'Raise the limit under Limits in the AI agents panel, or send a smaller piece of the item.' };
      else if (why === 'cancelled') stop = { reason: 'cancelled', message: 'Stopped by a person in Toil UI.', fix: null };
      else if (e instanceof RunStopped) stop = { reason: e.reason, message: e.message, fix: e.fix };
      else if (e instanceof AssignError) stop = { reason: 'error', message: e.message, fix: e.fix };
      else stop = { reason: 'error', message: e instanceof Error ? e.message : String(e), fix: null };
      r.live = null;
      this.end(r, stop.reason === 'injection' ? 'needs-you' : 'failed', stop);
    } finally {
      clearTimer(timer);
      this.running.delete(r.id);
      this.pump();
    }
  }
}

/** The end of the id of the proposal that puts a plan on its work item (ui/server/assign/plans.ts). */
export const PLAN_PROPOSAL = ':plan';
/** The most a person's answer to an agent's question holds, in characters. */
export const MAX_ANSWER = 4000;
/** The most the card's live line holds. */
export const MAX_LIVE = 200;

/** The most of an earlier run a renewed assignment carries into its prompt, in characters. */
export const MAX_HISTORY = 4000;

/**
 * What an earlier run left, for its renewal's prompt (#305): how it ended, its
 * report, its questions and the titles of its proposals, cut to MAX_HISTORY.
 */
export function historyOf(r: AssignmentRecord, stale: Staleness): string {
  const ended = r.stop ? `It ended ${r.state}: ${r.stop.message}` : `It ended ${r.state}.`;
  const lines = [
    `An earlier run of this assignment (${r.id}) started ${r.startedAt ?? 'at an unknown time'} on instructions that have changed since (${stale.text}). ${ended}`,
    ...(r.report?.parts.length ? ['Its report:', ...r.report.parts.map((p) => p.text)] : []),
    ...(r.questions.length ? ['Its questions:', ...r.questions.map((q) => `- ${q}`)] : []),
    ...(r.proposals.length ? ['Its proposals:', ...r.proposals.map((p) => `- ${p.title} (${p.status})`)] : []),
  ];
  const text = lines.join('\n');
  return text.length > MAX_HISTORY ? `${text.slice(0, MAX_HISTORY)}\n[cut at ${MAX_HISTORY} characters]` : text;
}
