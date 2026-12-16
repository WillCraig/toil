/**
 * The runner behind Toil UI's assignments (#293, #697): one agent run per
 * step, through the AgentHost's `task()`, so every run goes through the same
 * SDK loading, environment allowlist and usage ledger as a question in the
 * Ask pane (#295). Per step:
 *
 * - **refine**, **plan** and **investigate** read. They get the toil project's read-only
 *   tools (the cache's owi_* and pr_* tools, toil's live reads,
 *   proposal_fields) and, where Toil UI has its own copy of the code, the
 *   read-only code tools over it; no shell, no file writes. Plan's ```plan
 *   block, and a Refine's that plans in the same run, goes where the toil
 *   project keeps plans (plans.ts). Refine also has `interview`, and is told
 *   the readiness checks the item misses and the team's ticket rules, each
 *   fenced as data. Investigate's
 *   report becomes a "post as a comment" proposal.
 * - **implement** and **verify** work in the task's own git worktree
 *   (`<data folder>/cache/worktrees/<toil project>/<repo>/<item key>`, on the
 *   branch `toil/<item key>`), with the agent CLI's own tools inside the
 *   CLI's own sandbox (sandbox.ts). Toil UI runs none of the project's
 *   commands. The worktree's git directory lives in Toil UI's clone, which
 *   the sandbox leaves read-only, so the agent can change files and nothing
 *   of git's: no commit, no branch switch, no hook, no config. After the run
 *   Toil UI stages the working tree and reads the diff with its own git,
 *   naming the git directory it recorded before the agent ran. A person's
 *   press commits it, and another pushes it, to the address the card shows.
 *
 * Every run also has `progress`, `ask` and `finish` (feedback.ts). Every tool
 * call is in the transcript, and every call toil makes for the run is in
 * toil's audit log as `caller: "toil-ui"` with the assignment as its
 * `actor`. A runner's brief, stamped, with the carbon copy filed first.
 */

import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADAPTER_NAME, MAX_PROJECT_INSTRUCTIONS, actorOf, refineOf, commitMessage, stepWord, worksInCode, writesPlan, type AdapterChoice, type AssignAdapter, type Assignment, type AssignMode, type Branch, type Finding, type Plan, type PlanStorage, type RepoChoice, type TaskSettings, type TaskWorktree } from '../../src/assign/model.ts';
import { findingsFor } from '../../src/assign/checks.ts';
import { AssignError, RunStopped, type RunContext, type RunResult, type Runner } from '../../src/assign/queue.ts';
import type { Proposal } from '../../src/proposal.ts';
import type { Execute, WorkItem } from '../../src/toil.ts';
import { finish, writeCommands, type WriteCommand } from '../agents/answer.ts';
import { AgentError } from '../agents/cli.ts';
import { codeTools } from '../agents/code-tools.ts';
import type { AgentHost } from '../agents/host.ts';
import type { Workspace } from '../agents/runtime.ts';
import { cacheTools, Ledger, liveTools, proposalTool, prTools, recorded, type AgentData, type MapIds, type ReadCommand, type ToolSpec } from '../agents/tools.ts';
import type { CodeService } from '../code.ts';
import type { Fingerprints } from '../fingerprint.ts';
import { taskBranch, worktreeFolder, type ServerGit, type Worktree } from '../git.ts';
import { CALLER } from '../store.ts';
import { endedBy, feedbackTools } from './feedback.ts';
import { findPlan, keepPrivately, storagePlace, storePlan } from './plans.ts';
import { readiness, readReadiness, withRules } from '../../src/model/readiness.ts';
import { refinePrompt, draftInstructionsPrompt, draftedInstructions, modePromptText, newBoundary, readPrompt, splitLines, splitPlan, withContext, withEarlierRun, workPrompt, type RefineRule } from './prompts.ts';
import { workspaceFor } from './sandbox.ts';

export interface HostRunnerOptions {
  host: Pick<AgentHost, 'task' | 'adapterChoices' | 'chosen' | 'cliPath'>;
  dataDir: string;
  registry: readonly ReadCommand[];
  execute: Execute;
  mapIds: MapIds;
  data(toilProject: string): AgentData | null;
  version: string;
  toilVersion: string;
  /** Toil UI's own clones, and where a branch would be pushed. Absent, no step works in the code. */
  code?: Pick<CodeService, 'cloneFor' | 'ownClones' | 'pushTarget' | 'taskRepos'>;
  /** The git Toil UI runs for worktrees, the staged diff, and a person's commit and push. */
  git?: ServerGit;
  /** What Toil UI keeps for a toil project's agent work, with where its plans go. Absent, plans stay with the run and nothing runs in a sandbox. */
  task?(toilProject: string): Promise<TaskSettings & { storage: PlanStorage }>;
  /** The newest plan a Plan run of this item left with Toil UI, wherever it was meant to go. */
  ownPlan?(toilProject: string, item: string): Plan | null;
  /** What each run starts on (#305); absent, runs record no fingerprint and never go stale. */
  fingerprints?: Pick<Fingerprints, 'origin'>;
  /** The agent each Toil project last used, for every task alike (#666): an assignment starts on it, and a run sets it. */
  memory?: { get(toilProject: string): string | null; set(toilProject: string, adapter: string): unknown };
  now?: () => string;
}

/** The prompts part of an assignment's fingerprint (#305): its step's prompts in Toil UI's own words. */
export const assignmentPrompts = (mode: AssignMode) => sha256(modePromptText(mode));

/** The largest staged diff an assignment keeps, in characters. */
export const MAX_DIFF = 200_000;

export const sha256 = (value: unknown) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value ?? null)).digest('hex');

/** The tracker command that posts a comment on an item, by area, where toil has one; its input from the item and the text. */
const COMMENT: Record<string, (key: string, body: string) => { command: string; input: Record<string, unknown> }> = {
  // A GitHub key is `owner/repo#41`; `github pr comment` (CLI alias `issue comment`) comments on an issue by its number too.
  // The owner and repository come from the key, never the toil project: a board's items span repositories, and the toil project names at most one.
  github: (key, body) => {
    const m = /^([^/]+)\/([^#]+)#(\d+)$/.exec(key);
    return { command: 'github pr comment', input: m ? { owner: m[1], repo: m[2], number: Number(m[3]), body } : { number: Number(key.slice(key.lastIndexOf('#') + 1)), body } };
  },
  ado: (key, body) => ({ command: 'ado work-item comment', input: { id: key, body } }),
  jira: (key, body) => ({ command: 'jira issue comment', input: { key, body } }),
};

/** A report as one comment: its paragraphs, citations written as the ids they name. */
export const commentText = (parts: Array<{ text: string }>, by: string) => `${parts.map((p) => p.text.replace(/\[\[([^\]]+)\]\]/g, '$1')).join('\n\n')}\n\nInvestigated by ${by} through Toil UI, and posted by a person who reviewed it.`;

/** The proposal that posts an investigation's report on the item, or one that says toil can't. */
export function commentProposal(toilProject: string, item: WorkItem, body: string, writes: ReadonlyMap<string, WriteCommand>): Proposal {
  const make = COMMENT[item.source.area];
  const made = make ? make(item.source.key, body) : null;
  const known = made && writes.has(made.command) ? made : null;
  return {
    id: `agent:${item.id}:comment:report`,
    from: 'agent',
    item: item.id,
    title: `Post the report as a comment on ${item.source.key}`,
    reason: 'The investigation above, as one comment, so the people on the item can read it where they work.',
    command: known?.command ?? null,
    // The toil project goes with it, as answer.ts adds it to the agent's own proposals, so toil resolves the same connection and project.
    input: known ? (writes.get(known.command)!.fields.has('toilProject') ? { toilProject, ...known.input } : known.input) : null,
    note: known ? 'The comment is the report exactly as shown above.' : `toil has no command that comments on a ${item.source.area} item, so copy the report into the item by hand.`,
  };
}

/**
 * The commit a clone's HEAD is at, read in plain file operations: a detached
 * HEAD's own id, else its branch's loose ref, else that branch's line in
 * `packed-refs`; null when none of them says (#293 review: a commit the agent
 * made would otherwise leave the staged diff and still go out with the push).
 */
export function headCommit(folder: string): string | null {
  const git = join(folder, '.git');
  try {
    const head = readFileSync(join(git, 'HEAD'), 'utf8').trim();
    if (/^[0-9a-f]{40,64}$/.test(head)) return head;
    const ref = /^ref: (refs\/[^\s]+)$/.exec(head)?.[1];
    if (!ref || ref.includes('..')) return null;
    try {
      const loose = readFileSync(join(git, ...ref.split('/')), 'utf8').trim();
      if (/^[0-9a-f]{40,64}$/.test(loose)) return loose;
    } catch {
      // Not loose: packed, or a branch with no commit yet.
    }
    const packed = readFileSync(join(git, 'packed-refs'), 'utf8').split(/\r?\n/).find((l) => l.endsWith(` ${ref}`));
    return packed ? packed.split(' ')[0]! : null;
  } catch {
    return null;
  }
}

const slashes = (p: string) => p.replace(/\\/g, '/');

/** A task's worktree as the server uses it, from what the assignment recorded when it was made; null when it recorded none. */
export function worktreeOf(a: Pick<Assignment, 'worktree'>): Worktree | null {
  const w = a.worktree;
  return w?.gitDir && w.clone ? { folder: w.folder, gitDir: w.gitDir, clone: w.clone, branch: w.branch, base: w.base ?? null } : null;
}

const recordOf = (w: Worktree, repo: string): TaskWorktree => ({ folder: w.folder, branch: w.branch, repo, gitDir: w.gitDir, clone: w.clone, base: w.base });

/**
 * A task's branch as its card shows it: everything in the working tree staged and read by Toil UI's own git. What a
 * person committed or pushed from an earlier card of the same task carries over, since the worktree is the task's.
 */
export async function branchOf(git: ServerGit, w: Worktree, repo: string, o: { remote: string | null; prior?: Branch | null; now: string }): Promise<Branch> {
  const change = await git.change(w);
  const cut = change.diff !== null && change.diff.length > MAX_DIFF;
  let commits = o.prior?.commits ?? [];
  if (!commits.length) {
    // Commits a person made from another step's card of this task: the branch is ahead of where it started.
    const ahead = await git.ahead(w);
    if (ahead) commits = [{ at: o.now, commit: await git.head(w) }];
  }
  return {
    name: w.branch,
    repo,
    folder: slashes(w.folder),
    onBranch: true,
    files: change.files,
    diff: change.diff === null ? null : cut ? `${change.diff.slice(0, MAX_DIFF)}\n[cut at ${MAX_DIFF} characters]` : change.diff,
    hidden: change.unshown,
    cut,
    commits,
    pushed: o.prior?.pushed ?? null,
    remote: o.remote,
  };
}

export function hostRunner(o: HostRunnerOptions): Runner {
  const writes = writeCommands(o.registry);
  const now = o.now ?? (() => new Date().toISOString());
  const read = (command: string, input: Record<string, unknown>, extra: { workspace?: string; actor: string }) =>
    o.execute(command, input, { readOnly: true, caller: CALLER, ...extra });

  /** Wraps each tool so its calls are in the transcript, with the assignment's actor on toil's calls. */
  const traced = (tools: ToolSpec[], ctx: RunContext): ToolSpec[] =>
    tools.map((t) => ({
      ...t,
      run: async (input, signal) => {
        const result = await t.run(input, signal);
        const failed = typeof result === 'object' && result !== null && 'error' in result;
        ctx.record({ kind: 'tool', title: `${failed ? 'Tool failed' : 'Called'}: ${t.name}`, detail: `${JSON.stringify(input)}${failed ? `\n${String((result as { error: unknown }).error)}` : ''}` });
        return result;
      },
    }));

  /** The task's worktree, made or found again; or why there is none. */
  const treeFor = async (a: Assignment, item: WorkItem, signal: AbortSignal): Promise<{ worktree: Worktree; repo: string } | { problem: string; fix: string }> => {
    if (!o.code || !o.git) return { problem: 'This Toil UI keeps no copy of the code.', fix: 'Start toil-ui with its cache.' };
    if (!a.repo) return { problem: 'The run names no repository.', fix: 'Send the item to an agent again and choose the repository.' };
    const clone = await o.code.cloneFor(a.toilProject, a.repo);
    if ('problem' in clone) return clone;
    const folder = worktreeFolder(o.dataDir, a.toilProject, a.repo, item.source.key);
    const made = await o.git.worktree(clone.clone.root, folder, taskBranch(item.source.key), signal);
    if (!made.ok) return { problem: `Toil UI couldn't make the task's copy of ${a.repo}: ${made.problem}`, fix: made.noGit ? 'Install git, or put it on PATH, then start the step again.' : 'Check the message above, then start the step again.' };
    return { worktree: made.worktree, repo: a.repo };
  };

  return {
    adapters(): AdapterChoice[] {
      return o.host.adapterChoices().map((a) => ({ name: a.name, label: a.label, problem: a.problem, implement: a.sandbox }));
    },
    // The Toil project's own agent, else Settings' default, whichever can answer; null, and the person picks (#666).
    preferred: (toilProject) => {
      const ready = (n: string | null | undefined) => (n && o.host.adapterChoices().some((c) => c.name === n && c.problem === null) ? (n as AssignAdapter) : null);
      return ready(o.memory?.get(toilProject)) ?? ready(o.host.chosen);
    },
    async run(ctx): Promise<RunResult> {
      const { assignment: a, item } = ctx;
      const adapter = a.adapter as AssignAdapter;
      try {
        o.memory?.set(a.toilProject, adapter);
      } catch {
        // The run matters more than the memory.
      }
      const data = o.data(a.toilProject);
      if (!data) throw new RunStopped('error', `Toil UI hasn't synced ${a.toilProject}, so the agent has nothing to read.`, 'Press Sync now in the Sync panel, then send it to an agent again.');
      const actor = actorOf(a.id);
      const date = now().slice(0, 10);
      const code = worksInCode(a.mode);
      const task = (await o.task?.(a.toilProject)) ?? null;
      const storage = task?.storage ?? 'private';
      // The person's switch and their press, checked again where the run starts: the queue's own check is not the last one.
      if (code && !task?.sandbox) throw new RunStopped('error', `${stepWord(a.mode)} runs the project's own commands, and that is off for ${a.toilProject}.`, `Turn on "Let an agent build and test in a sandbox" for ${a.toilProject} under Settings, Toil projects, AI agents, then start the step again.`);
      if (code && !a.consent) throw new RunStopped('error', `${stepWord(a.mode)} needs your yes on its own screen before each run.`, 'Start the step from its card on the board.');

      // toil's live reads for this run carry the assignment as their actor in the audit log.
      const execute: Execute = (command, input, options) => o.execute(command, input, { ...options, actor });
      const run = (command: string, input: Record<string, unknown>, extra?: { workspace?: string }) => read(command, input, { ...extra, actor });

      // The task's worktree: where implement and verify work, and where a plan kept in the repository is written.
      const planning = writesPlan(a);
      let tree: Worktree | null = planning && storage !== 'repo' ? null : worktreeOf(a);
      let noTree: string | null = null;
      if (code || (planning && storage === 'repo')) {
        const made = await treeFor(a, item, ctx.signal);
        if ('problem' in made) {
          if (code) throw new RunStopped('error', made.problem, made.fix);
          tree = null;
          noTree = `${made.problem} ${made.fix}`;
        } else {
          tree = made.worktree;
          ctx.worktree?.(recordOf(tree, made.repo));
        }
      }
      const headBefore = code && tree && o.git ? await o.git.head(tree) : null;
      // What the folder already held when a Check starts (an Implement step's work, not yet committed): only what differs afterwards is Verify's doing.
      const before = a.mode === 'verify' && tree && o.git ? await o.git.change(tree) : null;
      let workspace: Workspace | null = null;
      if (code && tree) workspace = workspaceFor({ worktree: tree.folder, dataDir: o.dataDir, toilProject: a.toilProject, program: o.host.cliPath(adapter) });

      // The steps that only read get Toil UI's own copy of the code to read, where it has one.
      const clones = !code && o.code && !a.rules?.length ? (await o.code.ownClones(a.toilProject).catch(() => ({ clones: [], notes: [] }))).clones : [];
      const ledger = new Ledger();
      // Stops the run when it goes on past its own ask or finish; a person's Stop and the time limit come through ctx.signal.
      const inner = new AbortController();
      const onAbort = () => inner.abort(ctx.signal.reason);
      if (ctx.signal.aborted) onAbort();
      else ctx.signal.addEventListener('abort', onAbort, { once: true });
      const feedback = feedbackTools({
        progress: (line) => ctx.progress?.(line),
        note: (title, detail) => ctx.record({ kind: 'note', title, ...(detail ? { detail } : {}) }),
        stop: () => inner.abort('settled'),
        ...(a.mode === 'refine' ? { interviewRounds: a.interviewed?.filter((r) => r.answers).length ?? 0 } : {}),
      });
      const reads = recorded([...cacheTools(a.toilProject, data, ledger), ...prTools(a.toilProject, data, ledger), proposalTool(o.registry), ...liveTools(a.toilProject, o.registry, execute, o.mapIds, ledger), ...codeTools(clones)], ledger);
      const tools = [...endedBy(feedback, traced(reads, ctx)), ...feedback.tools];

      // What Toil UI found before the run, as it stands now, with the plan the step works from.
      const findings = [...(a.findings ?? [])];
      let plan: Plan | null | undefined;
      let planNote: string | null = null;
      let unread: string | null = null;
      if (code) {
        const found = await findPlan({ storage, dataDir: o.dataDir, toilProject: a.toilProject, item, date, worktree: tree?.folder ?? null, run, own: () => o.ownPlan?.(a.toilProject, item.id) ?? null });
        plan = found.plan;
        planNote = found.note ?? (found.plan ? null : `none was found ${storagePlace(storage, item)}.`);
        unread = found.plan ? null : (found.note ?? null);
        if (found.note) ctx.record({ kind: 'note', title: found.plan ? 'The plan came from Toil UI\'s own copy' : 'No plan could be read', detail: found.note });
        else if (!found.plan) ctx.record({ kind: 'note', title: `No plan was found ${storagePlace(storage, item)}`, detail: 'The agent is told so, and works from the item.' });
        else ctx.record({ kind: 'note', title: `The plan: ${found.plan.name} (${found.plan.date})`, detail: found.plan.text });
      }
      ctx.found?.(findings);

      // One boundary for every fence in this run: the item's, the plan's, the checks', the answers' and the earlier run's (#666).
      const boundary = newBoundary();
      const instructions = task?.instructions ?? null;
      const shown = await read('projects show', { toilProject: a.toilProject }, { actor });
      const readOpts = { code: clones.length > 0, place: storagePlace(storage, item), instructions };
      let modePrompt =
        code && tree
          ? workPrompt(a.mode as 'implement' | 'verify', a.toilProject, item, now(), { repo: a.repo ?? '', branch: tree.branch, base: tree.base, instructions }, boundary)
          : a.mode === 'refine'
            ? refinePrompt(a.toilProject, item, now(), boundary, { settings: refineOf(task), withPlan: planning, ...(await refineReading(item, shown.ok ? ((shown.data as { toilProject?: unknown } | null)?.toilProject ?? null) : null, data)), held: a.rules ?? null, interviewed: a.interviewed ?? [] }, readOpts)
            : readPrompt(a.mode as 'plan' | 'investigate', a.toilProject, item, now(), boundary, readOpts);
      const earlier = (a.answered?.length || a.interviewed?.length) && a.report ? a.report.parts.map((p) => p.text).join('\n\n') : null;
      modePrompt = { ...modePrompt, prompt: withContext(modePrompt.prompt, { findings, ...(plan !== undefined ? { plan } : {}), planNote, answered: a.answered ?? [], earlier, refined: ctx.refined ?? null }, boundary) };
      // A renewal (#305) carries what the run it renews left, fenced as data.
      modePrompt = { ...modePrompt, prompt: withEarlierRun(modePrompt.prompt, a.history, boundary) };
      const fingerprint = o.fingerprints ? await o.fingerprints.origin(a.toilProject, assignmentPrompts(a.mode)).catch(() => null) : null;
      const startedOn = {
        at: now(),
        toil: o.toilVersion,
        toilUi: o.version,
        adapter,
        // The model Settings gives this adapter, known before it runs, so a run an error stops still says
        // what it ran on (#318, seen live); null is the CLI's own default. A finished run confirms it below.
        model: (o.host.adapterChoices().find((c) => c.name === adapter)?.model ?? null) as string | null,
        // Toil UI hands an assigned agent no skill: its tools and this prompt are all it gets.
        skills: [] as string[],
        tools: tools.map((t) => t.name),
        toilProject: { name: a.toilProject, fingerprint: shown.ok ? sha256(shown.data) : null },
        item: { id: item.id, updated: item.updated, fingerprint: sha256(item) },
        prompt: sha256(`${modePrompt.system}\n\n${modePrompt.prompt}`),
        fingerprint,
      };
      ctx.started?.(startedOn);
      ctx.record({ kind: 'prompt', title: 'System prompt', detail: modePrompt.system });
      ctx.record({ kind: 'prompt', title: 'Task', detail: modePrompt.prompt });
      if (workspace) ctx.record({ kind: 'note', title: 'The sandbox for this run', detail: [`Writes: ${workspace.root} and ${workspace.temp}`, `No reading under: ${workspace.deny.join(', ')}`, ...(workspace.allow.length ? [`Readable there all the same, so the agent's own program can run: ${workspace.allow.join(', ')}`] : []), 'Network and local ports: open'].join('\n') });

      let text: string;
      let latest = '';
      let usage: RunResult['usage'] = null;
      let session: string | null = a.session ?? null;
      const go = (resume: string | null) =>
        o.host.task({
          adapter,
          toilProject: a.toilProject,
          chat: a.id,
          system: modePrompt.system,
          prompt: modePrompt.prompt,
          tools,
          workspace,
          resume,
          onSession: (id) => void (session = id),
          signal: inner.signal,
          onText: (t) => void (latest = t),
          onActivity: (act) => ctx.record({ kind: 'activity', title: act.title, ...(act.detail ? { detail: act.detail } : {}) }),
        });
      try {
        let done;
        // After an answer, an adapter that keeps its own session picks it up again; if it can't, the run starts anew with the same context in its prompt.
        const resume = (a.answered?.length || a.interviewed?.length) && a.session ? a.session : null;
        try {
          done = await go(resume);
        } catch (e) {
          if (!(resume && e instanceof AgentError && !inner.signal.aborted)) throw e;
          ctx.record({ kind: 'note', title: "The agent's earlier session couldn't be picked up again, so the run starts anew with its context", detail: e.message });
          session = null;
          done = await go(null);
        }
        text = done.text;
        usage = done.usage;
        startedOn.model = done.model;
      } catch (e) {
        // A run stopped only because it went on past its own ask or finish ended the way it said it would: what it wrote stands.
        const settled = feedback.over() && !ctx.signal.aborted;
        if (!settled) {
          if (e instanceof AgentError) throw new RunStopped('error', e.message, e.fix, e.usage ?? null);
          throw e;
        }
        text = latest;
        if (e instanceof AgentError) usage = e.usage ?? null;
        ctx.record({ kind: 'note', title: feedback.asked() || feedback.interviewed() ? 'The run was stopped once its question was asked' : 'The run was stopped after it finished, before it ended its own turn' });
      } finally {
        feedback.close();
        ctx.signal.removeEventListener('abort', onAbort);
      }
      ctx.record({ kind: 'text', title: 'The agent answered', detail: text });

      const planned = planning ? splitPlan(text) : { text, plan: null };
      const lines = splitLines(planned.text);
      const by = ADAPTER_NAME[adapter];
      const answer = finish(lines.text, { toilProject: a.toilProject, prompt: a.mode, by, ledger, writes, known: [item.id] });
      const report = { parts: answer.parts, citations: answer.citations, unverified: answer.unverified ?? [], warnings: answer.warnings ?? [] };
      const proposals = [...answer.proposals];
      const asked = feedback.asked();
      const interviewed = feedback.interviewed();
      if (a.mode === 'investigate' && report.parts.length && !asked) proposals.push(commentProposal(a.toilProject, item, commentText(report.parts, by), writes));

      // Plan, and a Refine that plans: the plan goes where the toil project keeps plans, as far as Toil UI may on its own.
      if (planning) {
        if (planned.plan) {
          const stored = await storePlan({ storage, dataDir: o.dataDir, toilProject: a.toilProject, item, text: planned.plan, date, worktree: tree?.folder ?? null, noWorktree: noTree, writes, run });
          plan = stored.plan;
          if (stored.proposal) proposals.unshift(stored.proposal);
          if (stored.plan.waiting) report.warnings.unshift(stored.plan.waiting);
        } else if (!asked && !interviewed) {
          plan = null;
          report.warnings.unshift('The agent wrote no plan block, so there is no plan to keep. What it did write is below.');
        }
      }

      let branchInfo: Branch | null = null;
      if (tree && o.git && o.code && (code || plan?.storage === 'repo')) {
        const repoName = a.repo ?? '';
        branchInfo = await branchOf(o.git, tree, repoName, { remote: await o.code.pushTarget(a.toilProject, repoName).catch(() => null), prior: a.branch, now: now() });
        const head = code ? await o.git.head(tree) : headBefore;
        // The sandbox keeps the agent out of git's own files, so this should never be seen; if it is, nothing here is trusted.
        if (code && head !== headBefore) report.warnings.unshift(`The branch moved while the agent ran (from ${headBefore?.slice(0, 12) ?? 'unknown'} to ${head?.slice(0, 12) ?? 'unknown'}), which its sandbox should not allow. Look at the task's folder yourself before you commit or push anything from it.`);
        if (branchInfo.cut) report.warnings.unshift(`The change is too long to show in full (the page stops at ${MAX_DIFF.toLocaleString('en-US')} characters), so Toil UI won't commit it unread. Look at the task's folder yourself.`);
        else if (branchInfo.hidden.length) report.warnings.unshift(`The change includes ${branchInfo.hidden.length === 1 ? 'a file' : `${branchInfo.hidden.length} files`} the diff doesn't show (${branchInfo.hidden.join(', ')}): a binary file, or a repository inside the repository. Toil UI won't commit what you can't read here; look at the task's folder yourself.`);
        if (before && (before.diff !== (await o.git.change(tree)).diff || JSON.stringify(before.files) !== JSON.stringify(branchInfo.files))) report.warnings.unshift('The folder holds changes that were not there before this run. Verify was told to change nothing, so read them before you commit.');
      }
      const finished = feedback.finished();
      return {
        report,
        proposals,
        questions: lines.questions,
        usage,
        startedOn,
        branch: branchInfo,
        ask: asked,
        ...(a.mode === 'refine' ? { interview: interviewed } : {}),
        summary: finished,
        ...(plan !== undefined ? { plan } : {}),
        ...(plan === null && unread ? { planUnread: unread } : {}),
        session,
      };
    },
  };
}

/**
 * What a Refine is told about the item beside its text: the readiness checks it misses, and the toil project's ticket
 * rules with the AI agent's verdict on this item where there is one. Both are worked out from tracker text, so both reach
 * the agent fenced as data. Rules that couldn't be read are left out rather than guessed at (principle 12).
 */
async function refineReading(item: WorkItem, toilProject: unknown, data: AgentData): Promise<{ checks: string[]; rules: RefineRule[] }> {
  const base = readReadiness(toilProject);
  const reading = data.rules && base.standards.length ? await data.rules().catch(() => undefined) : undefined;
  const settings = withRules(base, reading);
  const items = data.items();
  const r = readiness({ item, settings, byId: new Map(items.map((i) => [i.id, i])) });
  const checks = r.rows.filter((row) => !row.rule && row.check !== 'rules' && row.state !== 'pass' && row.state !== 'na' && row.state !== 'skipped').map((row) => `${row.label}: ${row.short ?? row.reason}`);
  const verdicts = reading?.state === 'read' ? (reading.byItem.get(item.id) ?? []) : [];
  const rules = reading?.state === 'read'
    ? reading.standards.flatMap((s) => s.rules.map((rule) => {
        const v = verdicts.find((x) => x.standard === s.name && x.rule === rule.id);
        return { standard: s.name, rule: rule.id, name: rule.name, text: rule.text, ...(v ? { verdict: v.verdict, reason: v.reason } : {}) };
      }))
    : [];
  return { checks, rules };
}

export interface TaskActionOptions {
  dataDir: string;
  execute: Execute;
  code: Pick<CodeService, 'pushTarget' | 'taskRepos'>;
  git: ServerGit;
  items(toilProject: string): WorkItem[] | null;
  task(toilProject: string): Promise<TaskSettings & { storage: PlanStorage }>;
  ownPlan(toilProject: string, item: string): Plan | null;
  now?: () => string;
}

/**
 * What the queue asks of the server beside a run (#697): what to check before a step starts, and the three presses
 * that act on a task's folder or plan. A commit and a push happen only here, each on a person's press, with the
 * person's own git; no agent has a tool that reaches either.
 */
export function taskActions(o: TaskActionOptions) {
  const now = o.now ?? (() => new Date().toISOString());
  const tree = (a: Assignment): Worktree => {
    const w = worktreeOf(a);
    if (!w) throw new AssignError('That run has no folder of its own.', 'Only a step that worked in the code has one.', 409);
    return w;
  };
  return {
    async findings({ toilProject, item, mode, repo, others, withPlan }: { toilProject: string; item: WorkItem; mode: AssignMode; repo: string | null; others: Assignment[]; withPlan?: boolean }): Promise<Finding[]> {
      const out = findingsFor({ item, mode, items: o.items(toilProject) ?? [item], others, repo });
      const task = await o.task(toilProject);
      // A Refine that goes on to the plan keeps it where a Plan would: the run's own choice, else the Toil project's default.
      const needsTree = worksInCode(mode) || ((mode === 'plan' || (mode === 'refine' && (withPlan ?? refineOf(task).withPlan))) && task.storage === 'repo');
      const repos = needsTree ? await o.code.taskRepos(toilProject) : [];
      const mine = repos.find((r) => r.name === repo) ?? (repo === null && repos.length === 1 ? repos[0] : undefined);
      // No copy yet, and none Toil UI can make without a press: the card offers the press, with the address it would copy from.
      const uncopied = mine && !mine.cloned && !mine.path;
      if (needsTree && (!mine || uncopied)) {
        const clone = mine?.offer ? { clone: { repo: mine.name, url: mine.offer } } : {};
        const name = mine?.name ?? repo;
        out.push(
          worksInCode(mode)
            ? {
                kind: 'no-clone',
                level: 'stop',
                text: name ? `Toil UI has no copy of ${name} to work in yet.` : `${toilProject} has no repository Toil UI can copy.`,
                fix: mine?.offer ? "Copy it with your own git's sign-in, from the address below, then start the step." : `Add the repository's https address or your own clone to ${toilProject} under Settings, Toil projects.`,
                ...clone,
              }
            : {
                kind: 'no-clone',
                level: 'warn',
                text: `${toilProject} keeps its plans in the repository, and Toil UI has no copy of ${name ?? 'one'} to write the plan in yet.`,
                fix: 'The plan will stay with the run until you choose where it goes: copy the code first, or keep it privately afterwards.',
                ...clone,
              },
        );
      }
      if (worksInCode(mode)) {
        // Two agents in one folder would write over each other: one step at a time per task.
        const here = others.filter((a) => a.item === item.id && worksInCode(a.mode) && (a.state === 'working' || a.state === 'queued'));
        if (here.length) out.push({ kind: 'busy', level: 'stop', text: `${item.source.key} already has an agent working in its folder (${here.map((a) => stepWord(a.mode).toLowerCase()).join(', ')}).`, fix: 'Wait for it to finish, or stop it from its card.', items: [item.id] });
        // What other tasks have changed in the same repository and not committed yet: the files to steer round.
        const beside = others.filter((a) => a.item !== item.id && a.repo === (mine?.name ?? repo) && a.branch?.files.length);
        for (const a of beside.slice(0, 5)) {
          const files = a.branch!.files.map((f) => f.path);
          out.push({ kind: 'same-files', level: 'warn', text: `Another task's folder (${a.branch!.name}) has changed ${files.length === 1 ? 'a file' : `${files.length} files`} in ${a.repo}: ${files.slice(0, 12).join(', ')}${files.length > 12 ? `, and ${files.length - 12} more` : ''}.`, fix: 'A change to the same files here will need merging with that one.', items: [a.item] });
        }
        const found = await findPlan({ storage: task.storage, dataDir: o.dataDir, toilProject, item, date: now().slice(0, 10), worktree: mine ? worktreeFolder(o.dataDir, toilProject, mine.name, item.source.key) : null, run: (command, input, extra) => o.execute(command, input, { readOnly: true, caller: CALLER, ...extra }), own: () => o.ownPlan(toilProject, item.id) }).catch(() => ({ plan: null, note: null }));
        if (!found.plan) out.push({ kind: 'no-plan', level: 'warn', text: `No plan was found for ${item.source.key} ${storagePlace(task.storage, item)}.`, fix: `Run the Plan step first, or start anyway and the agent works from the item${mode === 'verify' ? ' and the change' : ''} alone.` });
        else if (found.note) out.push({ kind: 'no-plan', level: 'warn', text: found.note });
        if (mode === 'verify') {
          const done = others.concat().some((a) => a.item === item.id && a.branch && (a.branch.files.length || a.branch.commits?.length));
          const folder = mine ? worktreeFolder(o.dataDir, toilProject, mine.name, item.source.key) : null;
          if (!done && !(folder && hasFolder(folder))) out.push({ kind: 'no-change', level: 'warn', text: `Toil UI holds no change for ${item.source.key} yet: its folder hasn't been made.`, fix: 'Run the Implement step first. Started now, Verify can only say there is nothing to verify.' });
        }
        if (!task.instructions) out.push({ kind: 'instructions', level: 'warn', text: `${toilProject} has no saved project instructions, so the agent finds out for itself how the project is built and tested.`, fix: "Draft them under Settings, Toil projects, AI agents, and save what you agree with." });
      }
      return out;
    },

    /** A person's press: commits what the card's diff shows, and nothing else. */
    async commit(a: Assignment, item: WorkItem): Promise<Branch> {
      const w = tree(a);
      const shown = a.branch;
      const fresh = await branchOf(o.git, w, a.repo ?? '', { remote: shown?.remote ?? null, prior: shown, now: now() });
      // The diff a person read is the one that is committed: a folder another run changed since is read again first.
      if (!shown || fresh.diff !== shown.diff) throw new AssignError("The task's folder has changed since this card read it, so the diff you read isn't what would be committed.", "Another run on this item changed it. Open that run's card on the board and commit from there.", 409);
      const messageFile = `${w.folder}.commit-message.txt`;
      writeFileSync(messageFile, commitMessage(item), { mode: 0o600 });
      try {
        const done = await o.git.commit(w, messageFile);
        if (!done.ok) throw new AssignError(done.problem, done.noGit ? 'Install git, or put it on PATH.' : `git commits as you: check that your git has a name and email set (git config --global user.name), or commit in ${slashes(w.folder)} yourself.`, 409);
      } finally {
        rmSync(messageFile, { force: true });
      }
      const after = await branchOf(o.git, w, a.repo ?? '', { remote: shown.remote ?? null, prior: { ...shown, commits: [] }, now: now() });
      return { ...after, commits: [...(shown.commits ?? []), { at: now(), commit: await o.git.head(w) }], pushed: null };
    },

    /** A person's press: pushes the task's branch to the address the card showed, with their own git and its sign-in. */
    async push(a: Assignment): Promise<Branch> {
      const w = tree(a);
      const remote = await o.code.pushTarget(a.toilProject, a.repo ?? '');
      if (!remote) throw new AssignError(`${a.toilProject} records nowhere to push ${a.repo ?? 'this repository'}.`, `Add its https remote to the Toil project, or push from ${slashes(w.folder)} yourself.`, 409);
      // The address is the one the card showed before the press. Where it isn't (none shown yet, or it changed since),
      // nothing is pushed: the card gets the address, and the queue asks for the press again.
      if (a.branch?.remote !== remote) return { ...(a.branch as Branch), remote };
      const done = await o.git.push(w, remote);
      if (!done.ok) throw new AssignError(done.problem, done.noGit ? 'Install git, or put it on PATH.' : `Check that your git can push there on its own, or push from ${slashes(w.folder)} yourself.`, 409);
      return { ...(a.branch as Branch), remote, pushed: { at: now(), remote } };
    },

    /** A person's press: keeps the plan in Toil UI's own folder instead of where it couldn't go. */
    async keepPlan(a: Assignment, item: WorkItem): Promise<Plan> {
      if (!a.plan?.text) throw new AssignError('That run wrote no plan.', 'Send the item for its Plan step again.', 409);
      return keepPrivately(o.dataDir, a.toilProject, item.source.key, a.plan.text, now().slice(0, 10));
    },
  };
}

const hasFolder = (folder: string) => {
  try {
    return readFileSync(join(folder, '.git'), 'utf8').startsWith('gitdir:');
  } catch {
    return false;
  }
};

export interface DraftOptions {
  host: Pick<AgentHost, 'task' | 'adapterChoices'>;
  code: Pick<CodeService, 'ownClones'>;
  timeLimitMs(): number;
  now?: () => string;
}

/**
 * Drafts project instructions (#697): an agent the person picked reads Toil UI's own copies of the repositories with
 * read-only tools and writes a draft. The draft goes back to the page and is saved nowhere: only a person's Save, after
 * they have read it, makes it instructions.
 */
export function instructionsDrafter(o: DraftOptions) {
  return async (toilProject: string, adapter: unknown, signal: AbortSignal): Promise<{ text: string; from: string[] }> => {
    const choice = o.host.adapterChoices().find((c) => c.name === adapter);
    if (!choice) throw new AssignError('Choose the AI agent that drafts them.', 'Send { "toilProject": "<name>", "adapter": "claude" | "copilot" | "codex" }.');
    if (choice.problem) throw new AssignError(choice.problem, 'Set the agent up under Settings, AI agent, choose another, or write the instructions yourself.', 409);
    const { clones, notes } = await o.code.ownClones(toilProject);
    if (!clones.length) throw new AssignError(`Toil UI has no copy of ${toilProject}'s code to read.`, notes[0] ?? "Copy the code first (Clone, on the Classify page, shows the address it copies from), or write the instructions yourself.", 409);
    const prompt = draftInstructionsPrompt(toilProject, clones.map((c) => c.repo), (o.now ?? (() => new Date().toISOString()))());
    const stop = new AbortController();
    const onAbort = () => stop.abort(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => stop.abort('time'), o.timeLimitMs());
    try {
      const done = await o.host.task({ adapter: choice.name, toilProject, chat: `instructions-${sha256(`${toilProject}${Date.now()}`).slice(0, 12)}`, system: prompt.system, prompt: prompt.prompt, tools: codeTools(clones), workspace: null, signal: stop.signal, onText: () => undefined });
      const draft = draftedInstructions(done.text);
      if (!draft) throw new AssignError('The agent wrote no draft.', 'Press Draft again, or write the instructions yourself.', 502);
      return { text: draft.slice(0, MAX_PROJECT_INSTRUCTIONS), from: clones.map((c) => c.repo) };
    } catch (e) {
      if (e instanceof AgentError) throw new AssignError(e.message, e.fix ?? 'Try again, or write the instructions yourself.', 502);
      throw e;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  };
}

/** The toil project's repositories that have a local path. */
export async function reposOf(execute: Execute, toilProject: string): Promise<RepoChoice[]> {
  const e = await execute('projects show', { toilProject }, { readOnly: true, caller: CALLER });
  if (!e.ok) return [];
  const repos = ((e.data as { toilProject?: { repos?: unknown } } | null)?.toilProject?.repos ?? []) as Array<{ name?: unknown; path?: unknown }>;
  return (Array.isArray(repos) ? repos : []).flatMap((r) => (typeof r.name === 'string' && typeof r.path === 'string' && r.path ? [{ name: r.name, path: r.path }] : []));
}
