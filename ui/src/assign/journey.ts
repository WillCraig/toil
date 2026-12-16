/**
 * Where one item stands on its way through the four steps (Refine, Plan, Implement, Verify), read from its agent runs:
 * the pure rules behind the item page's strip, the drawer's compact copy of it and the start screen's choice of step, so
 * all three say the same thing.
 *
 * Each step is in one state, read from the run it stands on: the newest run of that step, except that a run waiting
 * for Start that nobody started never hides a run that finished. A Refine that wrote the plan in the same run is
 * the Plan step's run too, done by Refine. A step nobody ran is "not started", never "done" (principle 12), and a run
 * a person took off the queue or stopped is history, not where the step stands. Everything not standing for a step
 * (an investigation, a renewed run, an older attempt) is an earlier run, one disclosure away (principle 11).
 *
 * Then the one next action, the screen's one focus: what waits on the person first, else the run under way, else the
 * step after the furthest one reached. After Verify that is the branch: commit, push, then a code review on the host.
 * A relay race in which every baton has to be signed for, and the last runner hands it back to the person.
 */

import type { DrawerPress } from '../format.ts';
import { STEPS, pending, rewriteWaits, stepWord, writesPlan, type Assignment, type AssignMode, type Branch, type Step } from './model.ts';

export type StepState = 'not-started' | 'not-needed' | 'waiting-start' | 'queued' | 'working' | 'needs-you' | 'done' | 'failed';

export interface StepView {
  step: Step;
  state: StepState;
  /** The run the step stands on; null when nobody ran it. */
  run: Assignment | null;
  /** When it finished, for a done or failed step. */
  at: string | null;
  /** The Plan step, done by a Refine that wrote the plan in the same run. */
  byRefine: boolean;
  /** A run of an earlier step that waits on the person and is newer than the furthest step reached: "A newer plan waits". */
  newer?: boolean;
}

/** What `journey` may be told about the item beyond its runs. */
export interface JourneyOptions {
  /** The item reads Ready, so a Refine nobody ran is not needed, and Plan is the first step. */
  ready?: boolean;
}

/** The one next action: start a step, open the run that waits, or leave for the host's code review. */
export type NextAction =
  | { kind: 'start'; mode: AssignMode; label: string; /** The run it follows on from, whose repository it works in. */ after: Assignment | null }
  | { kind: 'open'; run: Assignment; label: string; /** The press inside the drawer it names, which the drawer opens on. */ press?: DrawerPress }
  | { kind: 'review'; run: Assignment; url: string | null; branch: string };

export interface Journey {
  steps: StepView[];
  next: NextAction | null;
  /** The runs on the item no step stands on, newest first. */
  earlier: Assignment[];
}

/** The step a run counts for: a fix is a Refine held to rules; an investigation is no step. */
const stepFor = (a: Pick<Assignment, 'mode'>): Step | null => (a.mode === 'investigate' ? null : a.mode);
const waitingStart = (a: Pick<Assignment, 'state' | 'waiting'>) => a.state === 'queued' && a.waiting === 'start';
/** A run a person took off the queue or stopped: history, not where its step stands. */
const withdrawn = (a: Pick<Assignment, 'state' | 'stop'>) => a.state === 'failed' && a.stop?.reason === 'cancelled';
const newestFirst = (a: Assignment, b: Assignment) => b.createdAt.localeCompare(a.createdAt);

/** Whether a Refine finished with a plan it wrote in the same run. */
export const plannedByRefine = (a: Assignment) => a.mode === 'refine' && writesPlan(a) && Boolean(a.plan) && (a.state === 'done' || a.state === 'needs-you');

/** The run a step stands on among its candidates, newest first. */
function standing(candidates: readonly Assignment[]): Assignment | null {
  const live = candidates.filter((a) => !withdrawn(a));
  const done = live.find((a) => a.state === 'done' || plannedByRefine(a));
  return live.find((a) => !(waitingStart(a) && done && done.createdAt < a.createdAt)) ?? null;
}

function stateOf(a: Assignment, byRefine: boolean): StepState {
  if (byRefine) return 'done';
  if (waitingStart(a)) return 'waiting-start';
  return a.state === 'needs-you' ? 'needs-you' : a.state === 'queued' ? 'queued' : a.state;
}

/** The branch a task's last code step holds: Verify's, as the real runner reads it, else Implement's. */
export function branchFor(steps: readonly StepView[]): Branch | null {
  const verify = steps.find((s) => s.step === 'verify')?.run;
  const implement = steps.find((s) => s.step === 'implement')?.run;
  return verify?.branch ?? implement?.branch ?? null;
}

/** What waits on a person in a run, as the words of the press that opens it. */
export function waitsFor(a: Assignment): string {
  if (a.interview && !a.interview.answers) return 'Answer the questions';
  if (a.ask && !a.ask.answer) return 'Answer its question';
  if (a.stop?.reason === 'injection') return 'Read why it stopped';
  if (rewriteWaits(a)) return 'Review the rewrite';
  if (a.proposals.some(pending)) return 'Review its changes';
  if (a.plan?.waiting) return 'Keep the plan';
  return 'Open it';
}

/** The press in the drawer that what waits on a person is settled by, so the drawer opens on it. */
function pressFor(a: Assignment): DrawerPress | undefined {
  if ((a.interview && !a.interview.answers) || (a.ask && !a.ask.answer)) return 'answer';
  if (a.stop?.reason === 'injection') return undefined;
  if (a.proposals.some(pending)) return 'apply';
  return a.plan?.waiting ? 'keep' : undefined;
}

/** An open action, with the press it names where it names one. */
const opens = (run: Assignment, label: string, press?: DrawerPress): NextAction => ({ kind: 'open', run, label, ...(press ? { press } : {}) });

/** Where an item stands: each step's state, the one next action, and the runs no step stands on. */
export function journey(all: readonly Assignment[], item: string, o: JourneyOptions = {}): Journey {
  const runs = all.filter((a) => a.item === item).sort(newestFirst);
  const live = runs.filter((a) => !a.renewedBy);
  const pick = (s: Step) => standing(live.filter((a) => stepFor(a) === s || (s === 'plan' && plannedByRefine(a))));
  const steps: StepView[] = STEPS.map((step) => {
    const run = pick(step);
    // A Refine nobody ran on an item that reads Ready is a step it never needed, drawn apart from one still to come.
    if (!run) return { step, state: step === 'refine' && o.ready ? 'not-needed' : 'not-started', run: null, at: null, byRefine: false };
    const byRefine = step === 'plan' && run.mode === 'refine';
    const state = stateOf(run, byRefine);
    return { step, state, run, at: state === 'done' || state === 'failed' ? run.endedAt : null, byRefine };
  });
  // A Verify of an earlier change says nothing of the one Implement made since: it is history, and Verify starts again.
  const impl = steps[2]!;
  const verify = steps[3]!;
  if (verify.run && impl.run && verify.run.createdAt < impl.run.createdAt) steps[3] = { step: 'verify', state: 'not-started', run: null, at: null, byRefine: false };
  // A run of an earlier step that waits on the person, newer than the furthest step reached (a Plan asked for again after
  // Verify): it is what is new, so its tile says so and the next action names it.
  const far = furthest(steps);
  const reached = far >= 0 ? steps[far]!.run : null;
  steps.forEach((s, n) => {
    if (n < far && s.state === 'needs-you' && s.run && reached && s.run.id !== reached.id && s.run.createdAt > reached.createdAt) steps[n] = { ...s, newer: true };
  });
  const standingIds = new Set(steps.flatMap((s) => (s.run ? [s.run.id] : [])));
  const earlier = runs.filter((a) => !standingIds.has(a.id));
  return { steps, next: nextAction(steps), earlier };
}

/** The furthest step reached: the last one done or failed; a run waiting for Start isn't progress until someone starts it. */
function furthest(steps: readonly StepView[]): number {
  let i = -1;
  steps.forEach((s, n) => {
    if (s.state === 'done' || s.state === 'failed') i = n;
  });
  return i;
}

function nextAction(steps: readonly StepView[]): NextAction | null {
  const i = furthest(steps);
  // What waits on the person leads, except a Refine or Plan left waiting once the code has been built past it: a person
  // who chose to implement anyway is shown what follows the build, and the waiting step keeps its own tile. A newer run
  // of that step, asked for since, is what is new, and leads.
  const needs = steps.find((s, n) => s.state === 'needs-you' && s.run && (s.newer || !(i >= 2 && n < i)));
  if (needs) return opens(needs.run!, needs.newer ? `Open the newer ${stepWord(needs.step).toLowerCase()}` : waitsFor(needs.run!), pressFor(needs.run!));
  const running = steps.find((s) => (s.state === 'working' || s.state === 'queued') && s.run);
  if (running) return { kind: 'open', run: running.run!, label: running.state === 'working' ? 'See it work' : 'Open it' };
  if (i < 0) {
    // Refine is the first step, or Plan where the item reads Ready; where a renewed run of it waits for Start, its Start is the press.
    const first = steps[0]!.state === 'not-needed' ? steps[1]! : steps[0]!;
    if (first.state === 'waiting-start' && first.run) return opens(first.run, 'Start it', 'start');
    return first.step === 'plan' ? { kind: 'start', mode: 'plan', label: 'Plan it', after: null } : { kind: 'start', mode: 'refine', label: 'Refine it', after: null };
  }
  const at = steps[i]!;
  const run = at.run!;
  if (at.state === 'failed') return { kind: 'start', mode: at.step, label: `Try ${stepWord(at.step)} again`, after: steps.slice(0, i).reverse().find((s) => s.run)?.run ?? null };
  switch (at.step) {
    case 'refine':
      return { kind: 'start', mode: 'plan', label: 'Plan it', after: run };
    case 'plan':
      // A Plan that wrote no plan leaves nothing to implement from: the next step is the plan itself.
      return run.plan ? { kind: 'start', mode: 'implement', label: 'Implement it', after: run } : { kind: 'start', mode: 'plan', label: 'Write the plan', after: run };
    case 'implement': {
      const b = run.branch;
      return b && (b.files.length > 0 || (b.commits?.length ?? 0) > 0) ? { kind: 'start', mode: 'verify', label: 'Verify it', after: run } : { kind: 'open', run, label: 'Open the result' };
    }
    case 'verify': {
      const b = branchFor(steps);
      if (!b) return { kind: 'open', run, label: 'Open the result' };
      if (b.files.length > 0) return opens(run, 'Commit the change', 'commit');
      if ((b.commits?.length ?? 0) > 0 && !b.pushed && b.remote) return opens(run, 'Push the branch', 'push');
      if (b.pushed) return { kind: 'review', run, url: reviewUrl(b.pushed.remote, b.name), branch: b.name };
      return { kind: 'open', run, label: 'Open the result' };
    }
  }
}

/** A step's state in a few words, as the strip says it: a done step with its time, by the clock of the day it ended. */
export function stepStateText(s: StepView, now: string): string {
  switch (s.state) {
    case 'not-started':
      return 'Not started';
    case 'not-needed':
      return 'Not needed';
    case 'waiting-start':
      return 'Waiting for Start';
    case 'queued':
      return 'Queued';
    case 'working':
      return 'Working';
    case 'needs-you':
      return s.newer ? `A newer ${stepWord(s.step).toLowerCase()} waits` : 'Needs you';
    case 'failed':
      return 'Failed';
    case 'done':
      return `${s.byRefine ? 'Done by Refine' : 'Done'}${s.at ? ` ${clock(s.at, now)}` : ''}`;
  }
}

const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** A time as a short line says it: "08:09" the same UTC day as `now`, else "13 Oct". */
export function clock(iso: string, now: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return iso.slice(0, 10) === now.slice(0, 10) ? TIME.format(new Date(t)) : DAY.format(new Date(t));
}

/**
 * The address that opens a code review for a pushed branch on the host it went to, where the address shows which host
 * it is: GitHub, GitLab, Bitbucket (Cloud, and Data Center's `/scm/` addresses) and Azure DevOps (`/_git/`). Null for
 * any other, and the screen says how instead. It is only a link a person follows: nothing here contacts the host.
 */
export function reviewUrl(remote: string, branch: string): string | null {
  let u: URL;
  try {
    u = new URL(remote);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const path = u.pathname.replace(/\/+$/, '').replace(/\.git$/, '');
  const origin = u.origin;
  const parts = path.split('/').filter(Boolean);
  const host = u.hostname.toLowerCase();
  const b = encodeURIComponent(branch);
  const scm = parts.indexOf('scm');
  if (scm >= 0 && parts.length === scm + 3) return `${origin}${parts.slice(0, scm).map((p) => `/${p}`).join('')}/projects/${parts[scm + 1]!.toUpperCase()}/repos/${parts[scm + 2]}/pull-requests?create&sourceBranch=${encodeURIComponent(`refs/heads/${branch}`)}`;
  const git = parts.indexOf('_git');
  if (git >= 0 && parts.length === git + 2) return `${origin}${path}/pullrequestcreate?sourceRef=${b}`;
  if (host === 'github.com' && parts.length === 2) return `${origin}${path}/compare/${branch.split('/').map(encodeURIComponent).join('/')}?expand=1`;
  if (host === 'gitlab.com' && parts.length >= 2) return `${origin}${path}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${b}`;
  if (host === 'bitbucket.org' && parts.length === 2) return `${origin}${path}/pull-requests/new?source=${b}`;
  return null;
}

/** The host a remote names, for a sentence that says where to open the review by hand. */
export const remoteHost = (remote: string): string => {
  try {
    return new URL(remote).hostname;
  } catch {
    return 'your git host';
  }
};

/**
 * Where an item stands once an AI agent has work on it, in one word the Backlog can count and a row can say: what waits
 * on the person, else the run under way, else how far it got (planned, built, verified, and then the branch: a change to
 * commit, a branch to push, pushed). Null where nothing is under way or reached past Refine, so the item is still to
 * start: a Refine that finished, or a Plan that failed and will be planned again, leaves it there.
 */
export type StandKind =
  | 'to-start'
  | 'refining'
  | 'answers'
  | 'rewrite'
  | 'planning'
  | 'plan-waits'
  | 'planned'
  | 'building'
  | 'build-waits'
  | 'build-failed'
  | 'built'
  | 'verifying'
  | 'verify-waits'
  | 'verify-failed'
  | 'verified'
  | 'to-commit'
  | 'to-push'
  | 'pushed';

/** Where an item stands, and the run that opens on it (the same drawer the AI agents panel opens). */
export interface Stand {
  kind: StandKind;
  run: Assignment;
}

/** The kinds in the order an item goes through them, so a line that counts them reads as the journey does. */
export const STAND_ORDER: readonly StandKind[] = ['to-start', 'refining', 'answers', 'rewrite', 'planning', 'plan-waits', 'planned', 'building', 'build-waits', 'build-failed', 'built', 'verifying', 'verify-waits', 'verify-failed', 'verified', 'to-commit', 'to-push', 'pushed'];

/** A row's mark: where the item stands, in words, never an id. */
export const STAND_MARK: Record<StandKind, string> = {
  'to-start': 'Waiting for you to start it',
  refining: 'Being refined',
  answers: 'Waiting on your answers',
  rewrite: 'Rewrite to apply',
  planning: 'Being planned',
  'plan-waits': 'A plan waits for you',
  planned: 'Planned',
  building: 'Being built',
  'build-waits': 'Implement waits for you',
  'build-failed': 'Implement failed',
  built: 'Implemented · to verify',
  verifying: 'Being verified',
  'verify-waits': 'Verify waits for you',
  'verify-failed': 'Verify failed',
  verified: 'Verified',
  'to-commit': 'Verified · change to commit',
  'to-push': 'Verified · branch to push',
  pushed: 'Pushed',
};

/** How many items stand somewhere, as one part of the Backlog's line: "2 planned", "1 change to commit". */
export function standCount(kind: StandKind, n: number): string {
  const one = n === 1;
  switch (kind) {
    case 'to-start':
      return `${n} waiting for Start`;
    case 'refining':
      return `${n} being refined`;
    case 'answers':
      return `${n} waiting on your answers`;
    case 'rewrite':
      return `${n} with a rewrite to apply`;
    case 'planning':
      return `${n} being planned`;
    case 'plan-waits':
      return one ? '1 plan waits for you' : `${n} plans wait for you`;
    case 'planned':
      return `${n} planned`;
    case 'building':
      return `${n} being built`;
    case 'build-waits':
      return `${n} waiting for you in Implement`;
    case 'build-failed':
      return `${n} whose Implement failed`;
    case 'built':
      return `${n} implemented, to verify`;
    case 'verifying':
      return `${n} being verified`;
    case 'verify-waits':
      return `${n} waiting for you in Verify`;
    case 'verify-failed':
      return `${n} whose Verify failed`;
    case 'verified':
      return `${n} verified`;
    case 'to-commit':
      return one ? '1 change to commit' : `${n} changes to commit`;
    case 'to-push':
      return one ? '1 branch to push' : `${n} branches to push`;
    case 'pushed':
      return `${n} pushed`;
  }
}

/** What a run that waits on the person waits for, as a stand. */
function waitingKind(step: Step, a: Assignment): StandKind | null {
  // What waits is said by what it is, whichever step it came from: answers, then a rewrite of the item, then the step.
  if ((a.interview && !a.interview.answers) || (a.ask && !a.ask.answer)) return 'answers';
  if (rewriteWaits(a)) return 'rewrite';
  if (step === 'refine') return a.proposals.some(pending) ? 'rewrite' : null;
  return step === 'plan' ? 'plan-waits' : step === 'implement' ? 'build-waits' : 'verify-waits';
}

const RUNNING: Record<Step, StandKind> = { refine: 'refining', plan: 'planning', implement: 'building', verify: 'verifying' };

/** Where an item stands, from its journey; null where it is still to start (see `StandKind`). */
export function standOf(j: Journey): Stand | null {
  const n = j.next;
  // What the next action opens, while it isn't a finished step: a run that waits on the person, one under way, or one
  // that waits for Start.
  const open = n?.kind === 'open' ? j.steps.find((s) => s.run?.id === n.run.id && s.state !== 'done' && s.state !== 'failed') : undefined;
  if (open?.run) {
    if (open.state === 'waiting-start') return { kind: 'to-start', run: open.run };
    if (open.state === 'working' || open.state === 'queued') return { kind: RUNNING[open.step], run: open.run };
    const k = open.state === 'needs-you' ? waitingKind(open.step, open.run) : null;
    if (k) return { kind: k, run: open.run };
  }
  const i = furthest(j.steps);
  if (i < 0) return null;
  const at = j.steps[i]!;
  const run = at.run!;
  switch (at.step) {
    case 'refine':
      return null;
    case 'plan':
      // A failed Plan, or one that wrote no plan, leaves the item to be planned again.
      return at.state === 'done' && run.plan ? { kind: 'planned', run } : null;
    case 'implement':
      return { kind: at.state === 'failed' ? 'build-failed' : 'built', run };
    case 'verify': {
      if (at.state === 'failed') return { kind: 'verify-failed', run };
      const b = branchFor(j.steps);
      if (b?.files.length) return { kind: 'to-commit', run };
      if (b?.commits?.length && !b.pushed && b.remote) return { kind: 'to-push', run };
      return { kind: b?.pushed ? 'pushed' : 'verified', run };
    }
  }
}
