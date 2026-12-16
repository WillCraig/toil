/**
 * The blocker Gantt (#396): every item that blocks or is blocked, as a bar on
 * the sprint's timeline, made of what the toil project already holds and nothing
 * fetched for it. A bar's segments are its time in progress (its
 * transitions), its time blocked (its `blocks` links, until the blocker
 * finished) and its failing checks (its pull requests' builds and checks).
 * "Waits on" arrows join each blocker to what it holds up, and the chain of
 * open blockers holding the most points is the critical chain.
 *
 * A bar with a due date also carries its plan: a lighter stretch from when it
 * can start (when the last thing it waits on is due, else today) to the end of
 * its due date, so the sprint reads as a plan as well as a history. An item with no due
 * date has no plan, never a plan of no length (principle 12). Rows come in
 * groups, one per set of items joined by blocks links, the critical chain's
 * first, so a chain's rows sit together in chain order; `focus` names the rows
 * worth showing first, the chains still holding work up.
 *
 * Every time that is estimated says so (principle 4). A link carries no date
 * in any tracker toil reads, so a blocked segment starts at the later of the
 * two items' creation; an item whose history never recorded a move into In
 * progress (GitHub records only open and closed) starts when it was created.
 * Pure, so the tab, the Overview and the tests agree. The project plan,
 * drawn after the fact, which is when project plans are most accurate.
 */

import { pointsOf } from '../../../src/core/brief/points.ts';
import type { ChangeRef, WorkItem } from '../toil.ts';
import { blockerOrder, heldBy } from './blockers.ts';
import { doneAt } from './flow.ts';
import { dependencyGraph } from './graph.ts';
import type { Prepared } from './insights.ts';
import { readiness, type ReadinessSettings, type Verdict } from './readiness.ts';
import type { Health } from './sprint.ts';

const DAY = 86_400_000;

export type SegmentKind = 'progress' | 'blocked' | 'checks' | 'planned';

export interface Segment {
  kind: SegmentKind;
  /** ISO instants, unclipped: the view clips them to the timeline. */
  start: string;
  end: string;
  /** True when `start` (or, for a finished item with no recorded finish, `end`) is estimated. */
  estimated: boolean;
  /** For one blocker's wait (`Bar.blocked`), the blocker; for failing checks, the build or pull request; for the plan, what it waits on whose due date sets its start; null on the main lane, where blocked time is the union of every wait, and for a plan that starts today. */
  by: string | null;
}

export interface Bar {
  id: string;
  /** Its rank in the dependency graph: blockers sit above what they block. */
  rank: number;
  done: boolean;
  /** Points, when it is estimated in points. */
  points: number | null;
  /** The main lane: blocked time (the union of every wait), and time in progress while not blocked. Never overlapping. */
  segments: Segment[];
  /** Each blocker's wait on its own, for the table and the tooltip: these may overlap one another. */
  blocked: Segment[];
  /** The lane under it: failing checks, which can run while it is blocked or in progress. */
  checks: Segment[];
  /** Where the bar's time came from, in words, for the table. */
  evidence: string[];
  /** Its due date as the tracker holds it (`YYYY-MM-DD`), null when it has none: then it has no plan. */
  due: string | null;
  /** Open work with a due date still ahead of where it can start: from that start to the due date. The due date is read; the start is estimated. */
  planned: Segment | null;
  /** Still open after its due date: past the end of that day, so an item due today isn't overdue yet. */
  overdue: boolean;
  /** Which group of linked items it is in: groups are numbered in the order the rows show them. */
  group: number;
  onChain: boolean;
  /** The readiness gate's verdict, for work not started yet; null once it has started. */
  ready: Verdict | null;
}

export interface Arrow {
  /** The blocker. */
  from: string;
  /** The item that waits on it. */
  to: string;
  /** False once the blocker is done: the wait is over. */
  live: boolean;
  onChain: boolean;
  /** Proposed by the AI agent and on no tracker yet (#666): drawn apart, and counted in no figure. */
  suggested: boolean;
}

export interface Chain {
  /** Head first: each blocks the next. */
  ids: string[];
  /** Points of the items on it that have them. */
  points: number;
  /** Items on it with no points read, left out of `points` and said beside it (#652). */
  unestimated: number;
  /** True when no item on any chain has points, so the longest chain was taken instead. */
  byCount: boolean;
}

export interface Gantt {
  /** The timeline: the sprint's dates, else the bars' own, reaching at least to now. */
  start: string;
  end: string;
  now: string;
  sprint: string | null;
  bars: Bar[];
  arrows: Arrow[];
  chain: Chain | null;
  /** True when the `blocks` links loop. */
  cycle: boolean;
  /** The rows to show first: every group of three or more items still holding work up, and the critical chain's group. Every bar when that would hide nothing worth a step. */
  focus: string[];
}

export interface GanttInput {
  prepared: Prepared;
  health: Health | null;
  readiness: ReadinessSettings;
  now: string;
  /** The AI agent's pending suggestions (#666), previewed as arrows of their own: no bar's time, chain or figure counts them. */
  suggested?: ReadonlyArray<{ from: string; to: string }>;
}

type Span = [number, number];
const t = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);
const ok = (n: number) => Number.isFinite(n);
const at = (ms: number) => new Date(ms).toISOString();

/** When an item finished: its last move into Done, else its resolution, else its last update (estimated). */
function finished(item: WorkItem): { at: number; estimated: boolean } | null {
  if (item.statusCategory !== 'DONE') return null;
  const moved = t(doneAt(item));
  if (ok(moved)) return { at: moved, estimated: false };
  const resolved = t(item.resolved);
  if (ok(resolved)) return { at: resolved, estimated: false };
  const updated = t(item.updated);
  return ok(updated) ? { at: updated, estimated: true } : null;
}

/** Its spells in progress, from its transitions; with none recorded, from its creation (estimated), for an item in progress or done. */
function progress(item: WorkItem, end: number): { spans: Span[]; estimated: boolean } {
  const moves = [...(item.history?.transitions ?? [])].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const spans: Span[] = [];
  let open: number | null = null;
  for (const m of moves) {
    const when = t(m.at);
    if (!ok(when)) continue;
    if (m.toCategory === 'IN_PROGRESS' && open === null) open = when;
    else if (m.toCategory !== 'IN_PROGRESS' && open !== null) {
      spans.push([open, when]);
      open = null;
    }
  }
  if (open !== null) spans.push([open, end]);
  if (spans.length || item.statusCategory === 'TODO' || item.statusCategory === 'UNKNOWN') return { spans, estimated: false };
  const created = t(item.created);
  return ok(created) ? { spans: [[created, end]], estimated: true } : { spans: [], estimated: true };
}

/** `a` with every part of `cut` taken out. */
function minus(a: Span[], cut: Span[]): Span[] {
  let out = a;
  for (const [cs, ce] of cut) {
    out = out.flatMap(([s, e]): Span[] => {
      if (ce <= s || cs >= e) return [[s, e]];
      return [...(cs > s ? [[s, cs] as Span] : []), ...(ce < e ? [[ce, e] as Span] : [])];
    });
  }
  return out.filter(([s, e]) => e > s);
}

/** Spans merged where they overlap or touch, in order: two blockers' waits over the same days are one stretch blocked. */
function union(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [s, e] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** The chain of open blockers holding the most points: head first. Ties go to the longer chain, then to the blocker the recommendation names first. */
function criticalChain(held: Map<string, string[]>, p: Prepared): Chain | null {
  if (!held.size) return null;
  const pts = (id: string) => pointsOf(p.byId.get(id)) ?? 0;
  // Points read at all, real zeros included: a chain of 0-point items was read, not unestimated (#652).
  const anyPoints = [...held.keys(), ...[...held.values()].flat()].some((id) => pointsOf(p.byId.get(id)) !== null);
  const weight = (id: string) => (anyPoints ? pts(id) : 1);
  const best = new Map<string, string[]>();
  // The heaviest path from `id` down; a loop is cut where it comes back round.
  const walk = (id: string, path: Set<string>): string[] => {
    if (best.has(id)) return best.get(id)!;
    let top: string[] = [];
    let topWeight = -1;
    for (const next of held.get(id) ?? []) {
      if (path.has(next)) continue;
      const down = walk(next, new Set(path).add(next));
      const w = down.reduce((n, x) => n + weight(x), 0);
      if (w > topWeight || (w === topWeight && down.length > top.length)) [top, topWeight] = [down, w];
    }
    const chain = [id, ...top];
    best.set(id, chain);
    return chain;
  };
  const blocked = new Set([...held.values()].flat());
  const heads = blockerOrder(held).map(([id]) => id);
  const starts = heads.filter((id) => !blocked.has(id));
  let chain: string[] = [];
  let w = -1;
  for (const id of starts.length ? starts : heads) {
    const c = walk(id, new Set([id]));
    const cw = c.reduce((n, x) => n + weight(x), 0);
    if (cw > w || (cw === w && c.length > chain.length)) [chain, w] = [c, cw];
  }
  return { ids: chain, points: chain.reduce((n, id) => n + pts(id), 0), unestimated: chain.filter((id) => pointsOf(p.byId.get(id)) === null).length, byCount: !anyPoints };
}

/** Each pull request's builds that fail now, as one span from the first of its latest run of failures. */
function failing(item: WorkItem, changes: ChangeRef[], end: number): Segment[] {
  const prs = changes.filter((c) => c.kind === 'pull-request' && c.items.includes(item.id) && c.outcome === 'open');
  const out: Segment[] = [];
  for (const pr of prs) {
    const builds = changes.filter((c) => c.kind === 'build' && c.builds === pr.id && ok(t(c.at))).sort((a, b) => (a.at < b.at ? -1 : 1));
    let from: ChangeRef | null = null;
    for (const b of builds) from = b.outcome === 'failed' ? (from ?? b) : null;
    if (from) out.push({ kind: 'checks', start: from.at, end: at(end), estimated: false, by: from.id });
    else if (!builds.length && pr.change?.checks === 'FAILING') {
      const since = t(pr.change.checksAt);
      const guess = t(pr.change.updated ?? pr.change.created);
      if (ok(since)) out.push({ kind: 'checks', start: at(since), end: at(end), estimated: false, by: pr.id });
      else if (ok(guess)) out.push({ kind: 'checks', start: at(guess), end: at(end), estimated: true, by: pr.id });
    }
  }
  return out;
}

/** When a due date runs out: the end of its day (`YYYY-MM-DD`, read as UTC like every date here), or the instant a tracker gave; NaN for none. */
export function dueEnd(due: string | null): number {
  if (!due) return NaN;
  return /^\d{4}-\d{2}-\d{2}$/.test(due) ? t(due) + DAY : t(due);
}

export function blockerGantt(input: GanttInput): Gantt {
  const { prepared: p, health: h } = input;
  const now = t(input.now);
  const g = dependencyGraph(p.items);
  const rank = new Map(g.nodes.map((n) => [n.id, n.rank]));
  const unfinished = (id: string) => p.byId.has(id) && p.byId.get(id)!.statusCategory !== 'DONE';
  // Every blocks link between two items the toil project holds, where one end is still open: a done blocker shows when the wait ended.
  const edges = g.edges.filter((e) => e.type === 'blocks' && p.byId.has(e.source) && p.byId.has(e.target) && e.source !== e.target && (unfinished(e.source) || unfinished(e.target)));
  const held = heldBy(p);
  const chain = criticalChain(held, p);
  const onChain = new Set(chain?.ids ?? []);
  const chainLink = new Set((chain?.ids ?? []).slice(1).map((id, i) => `${chain!.ids[i]}->${id}`));

  // A suggestion between two items the toil project holds, one still open, that no tracker link already joins either way round.
  const linked = new Set(g.edges.filter((e) => e.type === 'blocks').flatMap((e) => [`${e.source}>${e.target}`, `${e.target}>${e.source}`]));
  const previews = (input.suggested ?? []).filter((s) => s.from !== s.to && p.byId.has(s.from) && p.byId.has(s.to) && (unfinished(s.from) || unfinished(s.to)) && !linked.has(`${s.from}>${s.to}`));

  const ids: string[] = [];
  for (const [a, b] of [...edges.map((e) => [e.source, e.target]), ...previews.map((s) => [s.from, s.to])]) for (const id of [a!, b!]) if (!ids.includes(id)) ids.push(id);
  const order = new Map(p.items.map((i, n) => [i.id, n]));
  ids.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0) || (order.get(a) ?? 0) - (order.get(b) ?? 0));

  const bars = ids.map((id): Bar => {
    const item = p.byId.get(id)!;
    const fin = finished(item);
    const end = fin?.at ?? now;
    const evidence: string[] = [];
    const prog = progress(item, end);
    if (prog.spans.length) evidence.push(prog.estimated ? 'In progress from when it was created (estimated): its history records no move into In progress' : 'In progress from its transitions');
    if (fin?.estimated) evidence.push('Finished at its last update (estimated): no move into Done recorded');

    const blocked: Segment[] = [];
    for (const e of edges.filter((x) => x.target === id)) {
      const blocker = p.byId.get(e.source)!;
      const from = Math.max(t(item.created), t(blocker.created));
      const until = finished(blocker)?.at ?? now;
      const span: Span = [ok(from) ? from : NaN, Math.min(until, end)];
      if (!ok(span[0]) || span[1] <= span[0]) continue;
      blocked.push({ kind: 'blocked', start: at(span[0]), end: at(span[1]), estimated: true, by: e.source });
    }
    if (blocked.length) evidence.push('Blocked from when both items existed (estimated): links carry no date');
    const waits = union(blocked.map((b): Span => [t(b.start), t(b.end)]));
    const inProgress = minus(prog.spans, waits).map((s): Segment => ({ kind: 'progress', start: at(s[0]), end: at(s[1]), estimated: prog.estimated, by: null }));
    const checks = failing(item, p.changes, end);
    if (checks.length) evidence.push(checks.some((c) => c.estimated) ? 'Checks failing since the code review last changed (estimated)' : 'Checks failing since the first of the latest failed builds');
    const ready = item.statusCategory === 'TODO' ? readiness({ item, settings: input.readiness, byId: p.byId }).verdict : null;
    return {
      id,
      rank: rank.get(id) ?? 0,
      done: item.statusCategory === 'DONE',
      points: pointsOf(item),
      segments: [...waits.map((w): Segment => ({ kind: 'blocked', start: at(w[0]), end: at(w[1]), estimated: true, by: null })), ...inProgress].sort((a, b) => (a.start < b.start ? -1 : 1)),
      blocked,
      checks,
      evidence,
      onChain: onChain.has(id),
      ready,
      due: item.dueDate,
      planned: null,
      overdue: false,
      group: 0,
    };
  });

  // The plan: open work with a due date starts when the last open thing it waits on is due, else today. A due date is a
  // whole day, so it ends when that day does: an item due today isn't late until tomorrow, and its plan runs to midnight.
  const due = new Map(bars.map((b) => [b.id, dueEnd(b.due)]));
  for (const bar of bars) {
    const end = due.get(bar.id)!;
    if (bar.done || !ok(end)) continue;
    bar.overdue = end < now;
    let from = now;
    let by: string | null = null;
    for (const e of edges.filter((x) => x.target === bar.id && unfinished(x.source))) {
      const d = due.get(e.source)!;
      if (ok(d) && d > from) [from, by] = [d, e.source];
    }
    if (end > from) {
      bar.planned = { kind: 'planned', start: at(from), end: at(end), estimated: true, by };
      bar.evidence.push(by ? 'Planned from when what it waits on is due to its own due date: the due dates are read, the start estimated' : 'Planned from today to its due date: the due date is read, the start estimated');
    }
  }

  // Groups: the items each set of blocks links joins, the critical chain's first, then those still holding work up, then the larger.
  const parent = new Map(ids.map((id) => [id, id]));
  const root = (id: string): string => (parent.get(id) === id ? id : root(parent.get(id)!));
  for (const e of edges) parent.set(root(e.source), root(e.target));
  const members = new Map<string, string[]>();
  for (const id of ids) members.set(root(id), [...(members.get(root(id)) ?? []), id]);
  const live = (id: string) => edges.some((e) => (e.source === id || e.target === id) && unfinished(e.source) && unfinished(e.target));
  const groups = [...members.values()].map((list, first) => ({ list, first, chain: list.some((id) => onChain.has(id)), live: list.some(live) }));
  groups.sort((a, b) => Number(b.chain) - Number(a.chain) || Number(b.live) - Number(a.live) || b.list.length - a.list.length || a.first - b.first);
  const groupOf = new Map(groups.flatMap((g, n) => g.list.map((id) => [id, n] as const)));
  // Within a group, blockers above what they block, then the sooner due.
  const dueOrder = (id: string) => (ok(due.get(id)!) ? due.get(id)! : Infinity);
  const place = new Map(ids.map((id, n) => [id, n]));
  bars.sort((a, b) => groupOf.get(a.id)! - groupOf.get(b.id)! || a.rank - b.rank || dueOrder(a.id) - dueOrder(b.id) || place.get(a.id)! - place.get(b.id)!);
  for (const bar of bars) bar.group = groupOf.get(bar.id)!;
  // The AI agent's suggestions (#666) are shown with their ends, so a preview is never folded away behind a button.
  const shown = new Set([...groups.filter((g) => g.chain || (g.live && g.list.length >= 3)).flatMap((g) => g.list), ...previews.flatMap((p) => [p.from, p.to])]);
  // Hiding one or two rows behind a button is a step for nothing.
  const focus = bars.length - shown.size > 2 ? bars.filter((b) => shown.has(b.id)).map((b) => b.id) : bars.map((b) => b.id);

  const arrows: Arrow[] = edges.map((e) => ({ from: e.source, to: e.target, live: unfinished(e.source) && unfinished(e.target), onChain: chainLink.has(`${e.source}->${e.target}`), suggested: false }));
  for (const s of previews) arrows.push({ from: s.from, to: s.to, live: unfinished(s.from) && unfinished(s.to), onChain: false, suggested: true });

  let start: number;
  let end: number;
  if (h?.sprint.start && h.sprint.end) {
    start = t(h.sprint.start);
    end = Math.max(t(h.sprint.end), now);
  } else {
    const times = bars.flatMap((b) => [...b.segments, ...b.checks].map((s) => t(s.start))).filter(ok);
    start = times.length ? Math.min(...times) : now - 14 * DAY;
    // Room past today for the arrows leaving bars that end there, and for the plans, up to a fortnight out.
    const plans = bars.map((b) => t(b.planned?.end)).filter(ok);
    end = Math.min(Math.max(now + 2 * DAY, ...plans), now + 14 * DAY);
  }
  return { start: at(start), end: at(end), now: at(now), sprint: h?.sprint.name ?? null, bars, arrows, chain, cycle: g.cycle, focus };
}

/**
 * A row's blocked time as drawn: calm, except on the critical chain, where it is marked in a light red (#657). Blocked
 * time is real either way (principle 4); lateness is the due-date flag's to say, filled once the date passes, so a
 * sprint of long waits doesn't read as one red wall.
 */
export function blockedMarks(bar: Bar): Array<{ start: string; end: string; strong: boolean }> {
  // The main lane's blocked time (the union of every wait), the same the bar draws; per-blocker spells may overlap.
  return bar.segments.filter((x) => x.kind === 'blocked').map((s) => ({ start: s.start, end: s.end, strong: bar.onChain }));
}
