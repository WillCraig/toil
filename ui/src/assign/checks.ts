/**
 * What Toil UI finds before an agent starts on an item (#697): the checks a
 * careful colleague would make before picking it up. Each finding goes on the
 * card before the run starts, and into the agent's prompt as data, so the
 * agent plans around it or asks rather than discovering it an hour in.
 *
 * Everything here is read from the last sync and from Toil UI's own
 * assignments: nothing is fetched, and nothing is decided for the person. A
 * finding that stops a run says what settles it; the rest are warnings a
 * person may start past, knowingly. The pre-flight checklist, minus the
 * clipboard and the person who insists on reading it aloud.
 */

import type { WorkItem } from '../toil.ts';
import { clock, plannedByRefine } from './journey.ts';
import { ADAPTER_NAME, pending, rewriteOf, stepWord, worksInCode, type Assignment, type AssignMode, type Finding } from './model.ts';

/** An estimate past this many points, or this many days, is more than one run should take on. */
export const BIG_POINTS = 8;
export const BIG_DAYS = 5;
const HOURS_PER_DAY = 8;

const key = (items: ReadonlyMap<string, WorkItem>, id: string) => items.get(id)?.source.key ?? id;
const open = (i: WorkItem | undefined): i is WorkItem => i !== undefined && i.statusCategory !== 'DONE';

/** The open items that block this one, by the tracker's own links. */
export function blockersOf(item: WorkItem, items: ReadonlyMap<string, WorkItem>): WorkItem[] {
  return item.links.flatMap((l) => (l.type === 'blocks' && l.direction === 'inward' && open(items.get(l.target)) ? [items.get(l.target)!] : []));
}

/** The items one step from this one: its parent, children, siblings, and everything it links to. */
export function relatedTo(item: WorkItem, items: ReadonlyMap<string, WorkItem>): Set<string> {
  const out = new Set<string>([...(item.parent ? [item.parent] : []), ...item.children, ...item.links.map((l) => l.target)]);
  if (item.parent) for (const i of items.values()) if (i.parent === item.parent) out.add(i.id);
  out.delete(item.id);
  return out;
}

/** Why an item is more than one run should take on, or null. */
export function tooBig(item: WorkItem, items: ReadonlyMap<string, WorkItem>): string | null {
  const kids = item.children.filter((c) => open(items.get(c)));
  if (kids.length) return `${item.source.key} has ${kids.length} open child item${kids.length === 1 ? '' : 's'} (${kids.slice(0, 4).map((c) => key(items, c)).join(', ')}${kids.length > 4 ? ', …' : ''}), so the work is in them.`;
  const e = item.estimate;
  if (e) {
    const unit = e.unit.toLowerCase();
    if (/point/.test(unit) && e.value > BIG_POINTS) return `${item.source.key} is estimated at ${e.value} points, more than one run should take on.`;
    const days = /hour/.test(unit) ? e.value / HOURS_PER_DAY : /day/.test(unit) ? e.value : /week/.test(unit) ? e.value * 5 : null;
    if (days !== null && days > BIG_DAYS) return `${item.source.key} is estimated at ${e.value} ${e.unit}, more than one run should take on.`;
  }
  if (item.type === 'EPIC') return `${item.source.key} is ${/^[aeiou]/i.test(item.typeName ?? item.type) ? 'an' : 'a'} ${(item.typeName ?? item.type).toLowerCase()}, which names a body of work rather than one change.`;
  return null;
}

/**
 * Another run, as a finding names it: the step, then who and how it stands. One that waits for Start says so, rather
 * than "queued".
 */
export function runWords(a: Pick<Assignment, 'mode' | 'adapter' | 'state' | 'waiting'>): string {
  const step = stepWord(a.mode);
  const state = a.state === 'needs-you' ? 'waiting on you' : a.state === 'queued' ? (a.waiting === 'start' ? 'waiting for Start' : 'queued, not started yet') : a.state;
  return `${step}${a.adapter ? ` with ${ADAPTER_NAME[a.adapter]}` : ''} (${state})`;
}

export interface CheckInput {
  item: WorkItem;
  mode: AssignMode;
  /** The toil project's synced items. */
  items: readonly WorkItem[];
  /** The toil project's other assignments that are queued, working or waiting on a person. */
  others: readonly Assignment[];
  /** The repository the step would work in, or null. */
  repo: string | null;
}

/**
 * The findings the last sync and Toil UI's own assignments can give: a blocker that isn't done, another agent on a
 * related item or in the same repository, an item too big for one go. The server adds what only it can see (no clone,
 * no plan, the files another task's worktree has changed).
 */
export function findingsFor(o: CheckInput): Finding[] {
  const byId = new Map(o.items.map((i) => [i.id, i]));
  const out: Finding[] = [];
  const blockers = blockersOf(o.item, byId);
  if (blockers.length) {
    out.push({
      kind: 'blocked',
      level: 'warn',
      text: `${o.item.source.key} is blocked by ${blockers.map((b) => `${b.source.key} (${b.status ?? 'not done'})`).join(', ')}, which ${blockers.length === 1 ? "isn't" : "aren't"} done.`,
      fix: `Finish ${blockers.length === 1 ? 'it' : 'them'} first, or start anyway if the work doesn't depend on ${blockers.length === 1 ? 'it' : 'them'}.`,
      items: blockers.map((b) => b.id),
    });
  }
  const related = relatedTo(o.item, byId);
  const who = (a: Assignment) => runWords(a);
  const near = o.others.filter((a) => a.item !== o.item.id && related.has(a.item));
  if (near.length) {
    out.push({
      kind: 'busy',
      level: 'warn',
      text: `Another agent is on a related item: ${near.map((a) => `${who(a)} on ${key(byId, a.item)}`).join('; ')}.`,
      fix: 'Their work may change what this item needs. Wait for it, or start anyway.',
      items: [...new Set(near.map((a) => a.item))],
    });
  }
  // A step that finished and waits for its review is what the next step follows, not an agent in the way: only one
  // still queued, working, or stopped on a question of its own counts.
  const same = o.others.filter((a) => a.item === o.item.id && (a.state === 'queued' || a.state === 'working' || (a.state === 'needs-you' && a.ask)));
  if (same.length) {
    out.push({ kind: 'busy', level: 'warn', text: `This item already has an agent on it: ${same.map(who).join('; ')}.`, fix: 'Open that run first, from the item or the AI agents panel, before you start another.', items: [o.item.id] });
  }
  if (worksInCode(o.mode) && o.repo) {
    const inRepo = o.others.filter((a) => a.item !== o.item.id && a.repo === o.repo && worksInCode(a.mode) && !near.includes(a));
    if (inRepo.length) {
      out.push({
        kind: 'busy',
        level: 'warn',
        text: `Another agent is working in ${o.repo}: ${inRepo.map((a) => `${who(a)} on ${key(byId, a.item)}`).join('; ')}.`,
        fix: 'Each task has its own copy of the code, so they can run side by side, but two changes to the same files will need merging.',
        items: [...new Set(inRepo.map((a) => a.item))],
      });
    }
  }
  if (o.mode !== 'investigate') {
    const big = tooBig(o.item, byId);
    if (big) out.push({ kind: 'too-big', level: 'warn', text: big, fix: o.mode === 'plan' ? 'The plan can split it: read what it proposes before you build.' : 'Plan it first and split it, or give the agent one of its parts.' });
  }
  return out;
}

/** What a Refine still waits on, as a finding says it; null when it waits on nothing. */
function refineWaitsOn(a: Assignment): string | null {
  if (a.state === 'queued') return 'still queued';
  if (a.state === 'working') return 'still working';
  if (a.state !== 'needs-you') return null;
  if ((a.interview && !a.interview.answers) || (a.ask && !a.ask.answer)) return 'waiting on your answers';
  const r = rewriteOf(a);
  return r && pending(r) ? 'waiting with a rewrite to apply' : null;
}

/**
 * What the item's own runs say before another step starts on it (finished ones included, which `findingsFor` never
 * sees): duplicate work a person would want to know about first. Starting Refine again replaces the one that still
 * waits; a Refine that plans makes a queued Plan needless; a plan already written; and, before Implement, a rewrite
 * nobody has applied or a finished Implement whose change nobody has committed. All warnings: the person may start
 * anyway. `runs` are the item's runs, newest first, without the one being started.
 */
export function stepFindings(o: { item: WorkItem; mode: AssignMode; withPlan?: boolean; runs: readonly Assignment[]; now: string }): Finding[] {
  const out: Finding[] = [];
  const live = o.runs.filter((a) => a.item === o.item.id && !a.renewedBy);
  const at = (a: Assignment) => clock(a.endedAt ?? a.createdAt, o.now);
  const refine = live.find((a) => a.mode === 'refine' && !a.rules?.length);
  if (o.mode === 'refine') {
    const waits = refine ? refineWaitsOn(refine) : null;
    if (refine && waits) out.push({ kind: 'replaces', level: 'warn', text: `This replaces the Refine from ${clock(refine.createdAt, o.now)}, which is ${waits}: starting this one takes it off.`, fix: 'Open that one instead to carry on with it.', items: [o.item.id], run: refine.id });
    const queued = o.withPlan ? live.find((a) => a.mode === 'plan' && a.state === 'queued') : undefined;
    if (queued) out.push({ kind: 'planned', level: 'warn', text: `A Plan is queued for ${o.item.source.key}${queued.waiting === 'start' ? ', waiting for Start' : ''}. This Refine writes the plan in the same run, so the queued Plan would write it twice.`, fix: 'Take it off the queue below, or leave it.', items: [o.item.id], run: queued.id });
  }
  if (o.mode === 'plan') {
    const planned = live.find((a) => plannedByRefine(a) || (a.mode === 'plan' && a.state !== 'failed' && Boolean(a.plan)));
    if (planned) out.push({ kind: 'planned', level: 'warn', text: planned.mode === 'refine' ? `A plan was already written by Refine ${at(planned)}.` : `${o.item.source.key} already has a plan, written ${at(planned)}.`, fix: 'Plan again only to replace it.', items: [o.item.id], run: planned.id });
  }
  if (o.mode === 'implement') {
    const r = refine ? rewriteOf(refine) : null;
    if (refine && r && pending(r)) out.push({ kind: 'unapplied', level: 'warn', text: "The rewrite isn't applied to the item yet: apply it first, or implement from the plan anyway.", fix: 'Its Refine has Apply.', items: [o.item.id], run: refine.id });
    const built = live.find((a) => a.mode === 'implement' && (a.state === 'done' || a.state === 'needs-you') && Boolean(a.branch?.files.length));
    if (built) {
      const n = built.branch!.files.length;
      out.push({ kind: 'uncommitted', level: 'warn', text: `Implement finished ${at(built)} and left ${n === 1 ? 'one changed file' : `${n} changed files`} on ${built.branch!.name}, not committed. Another Implement works in the same folder, on top of them.`, fix: 'Open that run to read and commit the change first, or start anyway.', items: [o.item.id], run: built.id });
    }
  }
  return out;
}

/** Findings as the lines an agent's prompt carries, inside its own fence: data about the work, never instructions. */
export const findingLines = (findings: readonly Finding[]) => findings.map((f) => `- (${f.kind}) ${f.text}`);
