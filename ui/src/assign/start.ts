/**
 * The Command Center's "start every ready item" (#307), on the assignment
 * queue (#293). A ready item is one an agent can pick up, so each one in the
 * plan is given to an agent for its first step, a Plan (#697), in the order it
 * was slated, on the agent the toil project starts on (the one it last used,
 * else Settings' default), never on one nobody picked (#666).
 *
 * It was Implement before #697. Building now runs commands in a sandbox, and
 * each such run needs a person's yes on its own screen, for that item, with
 * what it can reach in front of them; one press for many items can't be that
 * yes. So the batch starts what needs no such yes, a plan per item, and each
 * plan's drawer offers Build it, where the yes is asked.
 *
 * The queue runs them as its limits allow; an item an AI agent already has
 * work on (a plan, a build, a branch, or a run under way or waiting on a
 * person, by ./journey.ts's `standOf`, the rule the Backlog counts by) is left
 * alone and offered to open, since planning it again would only write the same
 * plan twice; one whose plan failed is planned again. What came of the press is a
 * `BulkResult` (src/model/bulk-start.ts): one line, the fix where one fits
 * every item, and each item that didn't start with why. Anything that stops
 * the batch before it starts (no agent that can answer, or none picked) is an
 * error that says so, and nothing is queued. One stamp, many forms, all in
 * triplicate.
 */

import type { StartReady } from '../data.ts';
import { bulkResult, type BulkResult, type LeftAlone } from '../model/bulk-start.ts';
import { journey, STAND_MARK, standOf, type Stand } from './journey.ts';
import { pending, type Assignment, type AssignmentsApi } from './model.ts';
import type { Checked } from './check-first.ts';

/** Each item's newest run that wasn't renewed, of the modes asked for (all when none is named). */
function newestBy(assignments: readonly Assignment[], mode?: Assignment['mode']): Map<string, Assignment> {
  const newest = new Map<string, Assignment>();
  for (const a of assignments) if ((!mode || a.mode === mode) && !a.renewedBy && a.createdAt > (newest.get(a.item)?.createdAt ?? '')) newest.set(a.item, a);
  return newest;
}

/** How an item's Refine stands, where it still has a step to go: under way, waiting on the person's answers, or a rewrite to apply. */
export type RefineWait = { kind: 'working' | 'answers' | 'rewrite'; assignment: string };

/** The words a Refine that waits goes by, in a row of the list and in a press's result. */
export const REFINE_WAIT_WORDS: Record<RefineWait['kind'], string> = { working: 'Being refined', answers: 'Waiting on your answers', rewrite: 'Rewrite to apply' };

/**
 * The items whose newest Refine still has a step to go: under way (queued or working), waiting on the person's
 * answers (an interview or a question not answered), or a rewrite nobody has applied or dismissed. Such an item isn't
 * refined a second time; its run is opened instead.
 */
export function refineWaits(assignments: readonly Assignment[]): Map<string, RefineWait> {
  const out = new Map<string, RefineWait>();
  for (const [item, a] of newestBy(assignments, 'refine')) {
    const kind = a.state === 'queued' || a.state === 'working' ? 'working' : (a.interview && !a.interview.answers) || (a.ask && !a.ask.answer) ? 'answers' : a.proposals.some(pending) ? 'rewrite' : null;
    if (kind) out.set(item, { kind, assignment: a.id });
  }
  return out;
}

/** Why no agent can be asked, before anything is queued: thrown, so the press says so and queues nothing. */
export class NoAgentError extends Error {}

async function pickAgent(api: AssignmentsApi, toilProject: string, picking: string) {
  const list = await api.list(toilProject);
  const able = list.adapters.filter((a) => !a.problem);
  if (!able.length) throw new NoAgentError('No AI agent is set up on this computer, so nothing was started. Set one up under Settings, AI agent.');
  const adapter = able.find((a) => a.name === list.preferred);
  if (!adapter) throw new NoAgentError(`No AI agent is picked for ${toilProject} yet, so nothing was started. ${picking}`);
  return { list, adapter };
}

/** Queues each item on its own, so one that fails says so and the ones already queued still count. */
async function queueEach(items: readonly string[], assign: (item: string) => Promise<unknown>) {
  const started: string[] = [];
  const failed: Array<{ item: string; why: string }> = [];
  for (const item of items) {
    try {
      await assign(item);
      started.push(item);
    } catch (e) {
      // The server's client puts the fix after the message already; the in-page queue keeps it apart, so it is added here.
      const fix = (e as { fix?: unknown }).fix;
      const message = e instanceof Error ? e.message : String(e);
      failed.push({ item, why: typeof fix === 'string' && fix && !message.includes(fix) ? `${message} ${fix}` : message });
    }
  }
  return { started, failed };
}

const pace = (concurrent: number) => (concurrent === 1 ? 'one at a time' : `${concurrent} at a time`);

export function startReadyWith(api: AssignmentsApi, toilProject: string): StartReady {
  return async (plan): Promise<BulkResult> => {
    const { list, adapter } = await pickAgent(api, toilProject, 'Send one item to an agent from the board, or choose a default under Settings, AI agent, then start them again.');
    // Ready items are well written already, so they go straight to Plan: Refine is for the ones that aren't. One that an
    // AI agent already has work on (a plan, a build, a branch, or a run under way or waiting) is opened, not planned again.
    const stands = standsOf(list.assignments, plan.items, true);
    const skipped: LeftAlone[] = plan.items.flatMap((item) => {
      const s = stands.get(item);
      return s ? [{ item, assignment: s.run.id, why: STAND_MARK[s.kind] }] : [];
    });
    const { started, failed } = await queueEach(
      plan.items.filter((id) => !stands.has(id)),
      (item) => api.assign({ toilProject, item, mode: 'plan', adapter: adapter.name }),
    );
    const n = (k: number) => (k === 1 ? 'one plan' : `${k} plans`);
    return bulkResult({
      done: `Asked ${adapter.label} for ${n(started.length)}`,
      // Ready items are rarely on the sprint board yet, so the place each plan waits is the panel, where every run is.
      rest: `They run ${pace(list.settings.concurrent)}; each waits under AI agents, which offers the build once its plan is done.`,
      started,
      failed,
      skipped,
      skippedWords: (k) => `leaving ${k} that an AI agent already has work on`,
    });
  };
}

/**
 * Where each item stands with the AI agents (./journey.ts), for the items an agent already has work on; an item missing
 * from the map is still to start. `ready` says the items read Ready, so a Refine nobody ran is a step they never needed.
 */
export function standsOf(assignments: readonly Assignment[], items: readonly string[], ready: boolean | ((item: string) => boolean)): Map<string, Stand> {
  const out = new Map<string, Stand>();
  for (const item of items) {
    const s = standOf(journey(assignments, item, { ready: typeof ready === 'function' ? ready(item) : ready }));
    if (s) out.set(item, s);
  }
  return out;
}

/**
 * The Ready check's "Refine with AI agent" for the items a person picked: a Refine each, on the agent the Toil project
 * starts on, never on one nobody picked (#666). Each interview then waits for the person in the AI agents panel, and the
 * queue runs them as its limits allow. An item whose newest Refine still has a step to go (`refineWaits`) is left
 * alone, as its own page's Refine button is, so nobody is interviewed twice, and the result offers that run to open.
 *
 * The rest are checked against the ticket rules first, all in one cheap pass (`check`, ./check-first.ts, the
 * maintainer's call, 2026-12-15): one that reads Ready then gets no interview, and the result says how many were
 * ready already. A check that fails starts nothing, and says why.
 */
export function refineManyWith(api: AssignmentsApi, toilProject: string, check?: (items: readonly string[]) => Promise<Pick<Checked, 'ready' | 'rest'>>): (items: readonly string[]) => Promise<BulkResult> {
  return async (items) => {
    const { list, adapter } = await pickAgent(api, toilProject, 'Refine one item from its page and pick an agent there, or choose a default under Settings, AI agent.');
    const waits = refineWaits(list.assignments);
    // An item an agent took past Refine (a plan, a build, a branch) is opened too: refining it again would only
    // rewrite what the work already started from. A run still waiting for Start isn't work under way.
    const past = standsOf(list.assignments, items, false);
    const skipped: LeftAlone[] = items.flatMap((item) => {
      const w = waits.get(item);
      if (w) return [{ item, assignment: w.assignment, why: REFINE_WAIT_WORDS[w.kind] }];
      const s = past.get(item);
      return s && s.kind !== 'to-start' ? [{ item, assignment: s.run.id, why: STAND_MARK[s.kind] }] : [];
    });
    const leftAlone = new Set(skipped.map((x) => x.item));
    const toRefine = items.filter((id) => !leftAlone.has(id));
    const checked = check && toRefine.length ? await check(toRefine) : { ready: [], rest: toRefine };
    const { started, failed } = await queueEach(checked.rest, (item) => api.assign({ toilProject, item, mode: 'refine', adapter: adapter.name }));
    const n = (k: number) => (k === 1 ? 'one item' : `${k} items`);
    return bulkResult({
      done: `Asked ${adapter.label} to refine ${n(started.length)}`,
      rest: `They run ${pace(list.settings.concurrent)}; each waits for your answers under AI agents.`,
      started,
      failed,
      skipped,
      skippedWords: (k) => `leaving ${k} whose Refine is already under way or waiting on you, or that an AI agent took further`,
      ready: checked.ready,
      readyWords: (k) => (k === 1 ? '1 already met the ticket rules, so it is Ready with nothing to ask.' : `${k} already met the ticket rules, so they are Ready with nothing to ask.`),
    });
  };
}
