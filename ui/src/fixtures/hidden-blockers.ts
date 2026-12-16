/**
 * Find hidden blockers in the preview and under `toil-ui --sample` (#666): a
 * script, not a model, run in the page on the sample's own items. It proposes
 * the two dependencies the sample team never linked, with evidence that is
 * really in those items, and keeps decisions in memory for the visit. A
 * tracker link is refused, since nothing in the sample can be written. A
 * rehearsal with the props on stage and the safety catch on.
 */

import { SAMPLE_CANNOT_WRITE, type AgentChoice } from '../classify-api.ts';
import { EMPTY_STATE, decidedEither, keyOf, linkedEither, type HiddenBlockersApi, type HiddenState, type HiddenView, type LinkPlan, type Suggestion } from '../model/hidden-blockers.ts';
import type { Change, WorkItem } from '../toil.ts';

const AGENTS: AgentChoice[] = [{ name: 'scripted', label: 'The sample agent (a script, not a model)', ready: true, problem: null }];
const BY = 'The sample agent (a script, not a model)';

/** The pairs the script knows, by title: the blocker, the item that waits, and why. */
const SCRIPT: Array<{ blocker: string; blocked: string; confidence: Suggestion['confidence']; reason: string; files?: string[] }> = [
  {
    blocker: 'Move image storage behind the CDN',
    blocked: 'Faster product images on slow connections',
    confidence: 'medium',
    reason: 'Faster images on slow connections needs the images served from the CDN, and moving image storage behind the CDN is what does that, so it has to land first.',
  },
  {
    blocker: 'Replace the nightly export script',
    blocked: 'Admin export of customer orders',
    confidence: 'low',
    reason: "Both export customer orders. The admin export would most likely reuse the scheduled job that replaces the nightly script, so it may have to wait for that code review to merge.",
    files: ['jobs/nightly-export.ts', 'scripts/nightly-export.sh'],
  },
];

const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms));

/** One page's sample state, kept for the visit across every instance, so leaving the dashboard and coming back keeps a dismissal. */
const states = new Map<string, HiddenState>();

/** Forgets the visit's sample decisions: for tests, which each start a fresh visit. */
export const resetSampleHiddenBlockers = () => states.clear();

export function fixtureHiddenBlockers(data: () => { items: WorkItem[]; pullRequests: Change[] }): HiddenBlockersApi {
  const stateOf = (p: string) => states.get(p) ?? EMPTY_STATE;
  const view = (p: string): HiddenView => {
    const state = stateOf(p);
    const plans: Record<string, LinkPlan> = {};
    for (const s of state.suggestions) plans[s.key] = { command: 'jira issue link', connection: 'jira', unavailable: null };
    return { ...state, plans, agents: AGENTS, agent: 'scripted' };
  };
  return {
    view: async (p) => view(p),
    find: async (p) => {
      await wait();
      const { items, pullRequests } = data();
      const byTitle = (t: string) => items.find((i) => i.title === t && i.statusCategory !== 'DONE');
      const byId = new Map(items.map((i) => [i.id, i]));
      const at = new Date().toISOString();
      const suggestions: Suggestion[] = [];
      for (const s of SCRIPT) {
        const a = byTitle(s.blocker);
        const b = byTitle(s.blocked);
        if (!a || !b || linkedEither(byId, a.id, b.id) || decidedEither(stateOf(p).decisions, a.id, b.id)) continue;
        const pr = s.files ? pullRequests.find((c) => c.workItems.includes(a.id)) : undefined;
        const evidence: Suggestion['evidence'] = [
          { kind: 'text', item: b.id, quote: b.title },
          { kind: 'text', item: a.id, quote: a.title },
          ...(pr && s.files ? [{ kind: 'code' as const, change: pr.id, files: s.files }] : []),
        ];
        suggestions.push({ key: keyOf(a.id, b.id), blocker: a.id, blocked: b.id, confidence: s.confidence, reason: s.reason, evidence, source: pr ? 'text and code' : 'text', by: BY, at });
      }
      states.set(p, { ...stateOf(p), suggestions, run: { at, by: BY, usage: null, found: suggestions.length, warnings: [] } });
      return view(p);
    },
    decide: async (p, key, decision) => {
      const state = stateOf(p);
      if (decision === 'undo') {
        states.set(p, { ...state, decisions: Object.fromEntries(Object.entries(state.decisions).filter(([k]) => k !== key)) });
        return view(p);
      }
      const s = state.suggestions.find((x) => x.key === key);
      if (!s) throw new Error('That suggestion is no longer kept, so nothing changed. Press Find hidden blockers again for a fresh list.');
      states.set(p, { ...state, decisions: { ...state.decisions, [key]: { decision: 'dismissed', blocker: s.blocker, blocked: s.blocked, at: new Date().toISOString() } } });
      return view(p);
    },
    link: async (p) => ({ view: view(p), ok: false, message: SAMPLE_CANNOT_WRITE, fix: 'Connect your own tracker to link it there.' }),
  };
}
