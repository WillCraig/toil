/**
 * What one press for many items came to (the Backlog's Plan N and Refine with AI agent): one plain line, the one
 * action that fixes what stopped them where a single fix fits every item (Sync now), the reason each item that didn't
 * start didn't, and the runs left alone because they already wait on the person. The view names each item by its key
 * and title, never by Toil UI's own id. Kept apart from the starting itself (src/assign/start.ts), so the Backlog draws
 * any result the same way. One form, filed once, with the carbon copies stapled to the back where nobody reads them
 * unless they need to.
 */

/** A run a press left alone, because it is under way or already waits on the person, with the run to open. */
export interface LeftAlone {
  item: string;
  assignment: string;
  /** Why it was left alone, in a few words: "Rewrite to apply", "Waiting on your answers", "Being refined", "Has a plan". */
  why: string;
}

export interface BulkResult {
  /** The one line: what started, and what didn't in a few words. */
  line: string;
  /** How it went: every item asked for started or was left alone; some started and some didn't; none started. */
  tone: 'ok' | 'partial' | 'failed';
  /** The items that started. */
  started: string[];
  /** The items that couldn't start, each with toil's or the server's own words for why. */
  failed: Array<{ item: string; why: string }>;
  /** The items left alone, each with the run to open. */
  skipped: LeftAlone[];
  /** The items a Refine's check found Ready, so nothing was asked about them: no run, nothing to open. */
  ready: string[];
  /** The action that fixes every failure at once, where one does: a sync of the Toil project. */
  fix: 'sync' | null;
}

const firstSentence = (s: string) => /^.*?[.!?](?=\s|$)/.exec(s.trim())?.[0] ?? s.trim();

/**
 * The result of a press, worded from what came of each item: `done` is the first part of the line, what started
 * ("Asked Codex for 2 plans"), and `rest` what follows it when everything went (how they run). Where every failure
 * gives the same reason, the line says it once ("None started: Toil UI hasn't synced sample-team yet, so the agent has
 * no item to work on."), and a reason that names Sync now offers it beside the line.
 */
export function bulkResult(o: { done: string; rest: string; started: string[]; failed: Array<{ item: string; why: string }>; skipped: LeftAlone[]; skippedWords: (n: number) => string; ready?: string[]; readyWords?: (n: number) => string }): BulkResult {
  const { started, failed, skipped } = o;
  const ready = o.ready ?? [];
  const reasons = new Set(failed.map((f) => firstSentence(f.why)));
  const one = reasons.size === 1 ? [...reasons][0]! : null;
  const fix = failed.length > 0 && failed.every((f) => /\bSync now\b/.test(f.why)) ? 'sync' : null;
  const left = skipped.length ? `${o.skippedWords(skipped.length)}` : '';
  // Items a check found Ready are said once, in a sentence of their own after the rest: nothing was asked about them.
  const already = ready.length && o.readyWords ? ` ${o.readyWords(ready.length)}` : '';
  if (!failed.length) {
    const line = started.length
      ? `${o.done}${left ? `, ${left}` : ''}.${o.rest ? ` ${o.rest}` : ''}${already}`
      : left
        ? `Nothing new started: ${left}.${already}`
        : already
          ? already.trim()
          : `${o.done}.`;
    return { line, tone: 'ok', started, failed, skipped, ready, fix };
  }
  const why = one ?? 'each for its own reason, listed below.';
  if (!started.length) return { line: `None started: ${why}${already}`, tone: 'failed', started, failed, skipped, ready, fix };
  return { line: `${o.done}; ${failed.length === 1 ? '1 couldn\'t start' : `${failed.length} couldn't start`}: ${why}${already}`, tone: 'partial', started, failed, skipped, ready, fix };
}
