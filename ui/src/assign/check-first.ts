/**
 * Refine checks first (the maintainer's call, 2026-12-15): Check, Refine and Answer are one step. Before a Refine
 * interviews anyone, the items it is for are held to the Toil project's ticket rules in one cheap pass, the same judging
 * a whole backlog gets from Find items to refine (src/rules.ts, ui/server/standards.ts): one call to the person's AI
 * agent with no tools, for the items not judged on their current text, and none at all for the rest. An item that then
 * reads Ready needs nothing asked, so no interview starts for it, and the press says so; the others go on to the
 * interview and the rewrite as before.
 *
 * Where no agent can judge yet (none picked for the Toil project, the sample's rules not read, a view with no judge),
 * nothing is checked first: the Refine itself reads every rule with its verdict, judges the ones nobody has, and the
 * interview goes ahead. The verdicts come from src/model/readiness.ts, so Ready here is the Ready every list shows.
 * Triage at the door, so the waiting room only holds the people who need the doctor.
 */

import { readiness, withRules, type ReadinessSettings, type Verdict } from '../model/readiness.ts';
import { readingOf, rulesOf, unjudged, type JudgeResult, type RulesState } from '../rules.ts';
import type { WorkItem } from '../toil.ts';
import { useData } from '../data.ts';

/** What the check pass came to: which items read Ready, which go on to Refine, and what the pass itself did. */
export interface Checked {
  /** The items that read Ready after the check: nothing to ask. */
  ready: string[];
  /** The items that still need more detail, or whose rules aren't known: each gets an interview. */
  rest: string[];
  /** The judging pass, or null where nothing was asked (every rule already judged, or nothing can judge here). */
  judged: JudgeResult | null;
  /** How many ticket rules the Toil project names; 0 when it names none, or they aren't read. */
  rules: number;
}

/** Whether an agent can judge these items now: a judge, rules read and named, and an agent that can answer. */
export function canJudge(rules: RulesState | undefined): rules is RulesState & { judge: NonNullable<RulesState['judge']> } {
  if (!rules?.judge || rules.reading.state !== 'read' || rulesOf(rules.reading).length === 0) return false;
  const agent = rules.view?.agent ?? null;
  return agent !== null && agent.problem === null;
}

/** The items by their verdict on a reading. An item the sync doesn't hold is left out: there is nothing to judge it on. */
export function byVerdict(ids: readonly string[], settings: ReadinessSettings, byId: Map<string, WorkItem>): Record<Verdict, string[]> {
  const out: Record<Verdict, string[]> = { ready: [], thin: [], blocked: [], unread: [] };
  for (const id of ids) {
    const item = byId.get(id);
    if (item) out[readiness({ item, settings, byId }).verdict].push(id);
  }
  return out;
}

/** The items, sorted by their verdict on a reading: Ready, or everything else, which goes on to Refine (one the sync doesn't hold too). */
export function sortByVerdict(ids: readonly string[], settings: ReadinessSettings, byId: Map<string, WorkItem>): Pick<Checked, 'ready' | 'rest'> {
  const ready = new Set(byVerdict(ids, settings, byId).ready);
  return { ready: ids.filter((id) => ready.has(id)), rest: ids.filter((id) => !ready.has(id)) };
}

/**
 * Checks these items against the ticket rules where any is not judged on its current text, then sorts them by the
 * verdict the new reading gives. Throws, in the judge's own words, when the pass fails: the press shows it and starts
 * nothing, since a Refine started on a failed check would only interview someone about an item that may be fine.
 */
export async function checkFirst(o: { ids: readonly string[]; rules: RulesState | undefined; settings: ReadinessSettings; byId: Map<string, WorkItem> }): Promise<Checked> {
  const { rules } = o;
  const count = rules && rules.reading.state === 'read' ? rulesOf(rules.reading).length : 0;
  let reading = rules?.reading;
  let judged: JudgeResult | null = null;
  if (canJudge(rules)) {
    const waiting = o.ids.filter((id) => unjudged(rules.reading, id) > 0);
    if (waiting.length) {
      judged = await rules.judge(waiting);
      reading = readingOf(judged.view);
    }
  }
  return { ...sortByVerdict(o.ids, withRules(o.settings, reading), o.byId), judged, rules: count };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What one Refine's check found when the item reads Ready, in words: who checked it, against what, and that nothing is asked. */
export function readyWords(c: Pick<Checked, 'judged' | 'rules'>): string {
  if (c.rules === 0) return 'It passes every check, so there is nothing to ask and no interview.';
  const who = c.judged?.by ?? 'Your AI agent';
  return `${who} checked it against the ${count(c.rules, 'ticket rule')}${c.judged ? '' : ' already'}: it meets every one that applies, so there is nothing to ask and no interview.`;
}

/**
 * A Find items to refine press, in one compact figure: "Checked 5: 3 need more detail, 2 ready · 4 left", with blocked
 * and unsure items named only where there are some. The sentence is `foundText`.
 */
export function foundFigure(r: Pick<JudgeResult, 'judged' | 'left'>, found: Record<Verdict, readonly string[]>): string {
  if (!r.judged) return r.left ? `Nothing new to check · ${r.left} left` : 'Nothing new to check';
  const parts = [`Checked ${r.judged}: ${foundParts(found).join(', ')}`];
  if (r.left) parts.push(`${r.left} left`);
  return parts.join(' · ');
}

function foundParts(found: Record<Verdict, readonly string[]>): string[] {
  return [
    `${found.thin.length} need${found.thin.length === 1 ? 's' : ''} more detail`,
    `${found.ready.length} ready`,
    ...(found.blocked.length ? [`${found.blocked.length} blocked`] : []),
    ...(found.unread.length ? [`${found.unread.length} not known yet`] : []),
  ];
}

/** The same press in a sentence, for the figure's tooltip. */
export function foundText(r: Pick<JudgeResult, 'judged' | 'current' | 'left' | 'by'>, found: Record<Verdict, readonly string[]>): string {
  const parts = [r.judged ? `${r.by ?? 'Your AI agent'} checked ${count(r.judged, 'item')} against the ticket rules: ${foundParts(found).join(', ')}.` : 'Nothing new to check.'];
  if (r.current) parts.push(`${count(r.current, 'item')} already checked on ${r.current === 1 ? 'its' : 'their'} current text.`);
  if (r.left) parts.push(`${count(r.left, 'item')} not checked yet: press again.`);
  return parts.join(' ');
}

/**
 * The check as a press for many items makes it (the Backlog's Refine with AI agent), on the Toil project on screen. A
 * failure is said as the press's own, with the judge's words after it, and starts nothing.
 */
export function useCheckFirst(): (ids: readonly string[]) => Promise<Checked> {
  const { rules, toilProject, byId } = useData();
  return async (ids) => {
    try {
      return await checkFirst({ ids, rules, settings: toilProject.readiness, byId });
    } catch (e) {
      throw new Error(`Couldn't check ${ids.length === 1 ? 'it' : 'them'} against the ticket rules first, so nothing started: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
  };
}
