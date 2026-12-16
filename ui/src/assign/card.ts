/**
 * What a board card says about the agent on its item (#697), and what the drawer offers next: the pure rules, so the
 * card, the drawer and their tests agree. A card speaks for one assignment at most, the newest on its item, and only
 * while there is something to tell: it is queued or working, it waits on a person, it failed, or it finished and
 * nobody has looked yet. One line, because a card that narrates is a card nobody reads; the minutes are in the drawer.
 */

import { ADAPTER_NAME, allApplied, liveLine, modeInfo, pending, rewriteWaits, writesPlan, type Assignment, type AssignMode } from './model.ts';

/** Text with its citations as their keys and its whitespace flattened. */
const flat = (text: string) => text.replace(/\[\[([^\]]+)\]\]/g, (_, id: string) => id.slice(id.indexOf(':') + 1)).replace(/\s+/g, ' ').trim();

/** The first sentence of a text, for a line with room for one. */
export function firstSentence(text: string, max = 160): string {
  const all = flat(text);
  const first = /^(.+?[.!?])(\s|$)/.exec(all)?.[1] ?? all;
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

/** What still waits on a person once a run has finished: a change nobody committed or pushed, a plan not yet where plans are kept. */
export function leftToDo(a: Pick<Assignment, 'branch' | 'plan'>): string | null {
  if (a.plan?.waiting) return "The plan isn't kept yet";
  const b = a.branch;
  if (b?.files.length) return `${b.files.length === 1 ? '1 changed file' : `${b.files.length} changed files`} to commit`;
  // With nowhere to push to (the toil project names no remote), a push isn't a thing left to do: the card stops asking for one.
  if (b?.commits?.length && !b.pushed && b.remote !== null) return 'Committed, not pushed';
  return null;
}

/** Whether a card still has something to tell about this assignment. `seen`: the finished ones this browser has opened. */
export function tellsOnCard(a: Assignment, seen: ReadonlySet<string>): boolean {
  if (a.renewedBy) return false;
  if (a.state === 'queued' || a.state === 'working' || a.state === 'needs-you') return true;
  // A run a person stopped themselves is news to nobody; any other failure stays until a newer run takes its place.
  if (a.state === 'failed') return a.stop?.reason !== 'cancelled' || !seen.has(a.id);
  return leftToDo(a) !== null || !seen.has(a.id);
}

/** The assignment a card speaks for: the newest on its item, when it has something to tell; else null. */
export function cardAssignment(assignments: readonly Assignment[], item: string, seen: ReadonlySet<string> = new Set()): Assignment | null {
  let newest: Assignment | null = null;
  for (const a of assignments) if (a.item === item && !a.renewedBy && (!newest || a.createdAt > newest.createdAt)) newest = a;
  return newest && tellsOnCard(newest, seen) ? newest : null;
}

/**
 * The step's name on a card and in the drawer: the mode's label, "Fix" for a Refine held to ticket rules, and "Refine
 * and plan" for a Refine that went on to the plan in the same run, so the card says honestly that one run did both.
 */
export const stepLabel = (a: Pick<Assignment, 'mode' | 'rules'> & Partial<Pick<Assignment, 'withPlan'>>, plain: boolean) =>
  a.rules?.length ? 'Fix' : a.mode === 'refine' && writesPlan(a) ? `${modeInfo('refine', plain).label} and ${modeInfo('plan', plain).label.toLowerCase()}` : modeInfo(a.mode, plain).label;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The card's one line: what the agent is doing now, or what it waits on. While it works, its own live line, else what
 * can be said without the transcript; the question it asked; how much waits to be applied; how it ended.
 */
export function doingNow(a: Assignment, name: (id: string) => string = (id) => id): string {
  if (a.state === 'working') return a.live?.trim() || liveLine({ adapter: a.adapter, item: a.item, transcript: [] }, name);
  if (a.state === 'queued') {
    const first = a.findings?.[0]?.text;
    if (first) return first;
    return a.waiting === 'start' ? 'Waiting for you to start it.' : 'Waiting for a free slot.';
  }
  if (a.state === 'needs-you') {
    if (a.ask && !a.ask.answer) return `${a.adapter ? ADAPTER_NAME[a.adapter] : 'The agent'} asks: ${flat(a.ask.question)}`;
    if (a.interview && !a.interview.answers) return `${a.adapter ? ADAPTER_NAME[a.adapter] : 'The agent'} asks ${count(a.interview.questions.length, 'question', 'questions')}`;
    if (a.stop?.reason === 'injection') return a.stop.message;
    // One name for a waiting rewrite of the item on every screen, whichever step proposed it: the rewrite to apply.
    if (rewriteWaits(a)) return 'Rewrite to apply';
    const n = a.proposals.filter(pending).length;
    if (n) return `Waiting for you: ${n} to apply`;
    // What a Refine couldn't settle is still unknown: nobody is being asked anything.
    if (a.questions.length) return a.mode === 'refine' ? `${a.questions.length} still unknown` : `Waiting for you: ${count(a.questions.length, 'question', 'questions')}`;
    return 'Waiting for you.';
  }
  if (a.state === 'failed') return a.stop?.message ?? 'It failed.';
  const left = leftToDo(a);
  if (a.summary?.text) return left ? `${firstSentence(a.summary.text)} ${left}.` : firstSentence(a.summary.text);
  if (left) return `${left}.`;
  if (allApplied(a)) return 'Applied.';
  if (a.report?.parts[0]?.text) return firstSentence(a.report.parts[0].text);
  return 'Finished.';
}

/**
 * The step that follows a finished one, for the drawer's one "next" button: Refine leads to Plan, or to Implement when
 * it wrote the plan in the same run; Plan leads to Implement once there is a plan to build from, and otherwise to the
 * plan itself; Implement with a change leads to Verify. A fix leads nowhere: it only rewrote the item. Verify's next
 * steps are the branch's (commit, push, a code review), which its drawer shows in their own block.
 */
export function nextStep(a: Pick<Assignment, 'mode' | 'state' | 'rules' | 'ask' | 'branch' | 'stop'> & Partial<Pick<Assignment, 'interview' | 'withPlan' | 'plan'>>): { mode: AssignMode; label: string } | null {
  if (a.rules?.length || a.stop || (a.ask && !a.ask.answer) || (a.interview && !a.interview.answers) || (a.state !== 'done' && a.state !== 'needs-you')) return null;
  const planned = Boolean(a.plan);
  if (a.mode === 'refine') return !writesPlan(a) ? { mode: 'plan', label: 'Plan it' } : planned ? { mode: 'implement', label: 'Implement it' } : { mode: 'plan', label: 'Write the plan' };
  if (a.mode === 'plan') return planned ? { mode: 'implement', label: 'Implement it' } : { mode: 'plan', label: 'Write the plan' };
  if (a.mode === 'implement' && a.branch && (a.branch.files.length > 0 || (a.branch.commits?.length ?? 0) > 0)) return { mode: 'verify', label: 'Verify it' };
  return null;
}
