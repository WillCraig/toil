/**
 * The refinement label, server side: the Backlog's "Label to refine" and "Remove the label", on a person's
 * press, after a screen that showed exactly what goes to which item. The page names a Toil project, items by OWI id,
 * the label and whether it goes on or comes off. It never sends a command, a connection or a path: each item is read
 * from the last sync, and its tracker's own command is worked out here by the same plan the page showed
 * (src/model/refine-label.ts). Each call runs through toil's `execute()` with `allowWrite`, as `caller: 'toil-ui'`, so
 * the connection's `writes` still decides and toil's audit log records it; a refusal comes back in toil's own words,
 * with its fix (principle 4). The sample answers every press with what it would have done and writes nothing.
 *
 * One item at a time, so a refusal on one never hides what happened to the rest. The out-tray, emptied in order, with
 * a receipt for every envelope.
 */

import { MAX_LABEL_ITEMS, labelPlan, labelProblem, type LabelAction, type LabelOutcome, type LabelRequest, type LabelResult } from '../src/model/refine-label.ts';
import { SAMPLE_CANNOT_WRITE } from '../src/classify-api.ts';
import type { Execute, WorkItem } from '../src/toil.ts';
import { CALLER } from './store.ts';

/** A refusal in the words the page shows: what happened, and what to do. */
export class LabelRefusal extends Error {
  constructor(
    message: string,
    readonly fix: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export interface LabelBackend {
  apply(toilProject: string, request: LabelRequest, signal?: AbortSignal): Promise<LabelResult>;
}

export interface LabelServiceOptions {
  execute: Execute;
  /** The Toil project's items as last synced; null when it has never synced. */
  items(toilProject: string): WorkItem[] | null;
  /** The items a write changed, so the next sync reads them again. */
  written?(toilProject: string, ids: string[]): void;
  now?(): string;
}

const SHAPE = 'Send { "toilProject": "<name>", "items": ["<owi id>", …], "label": "<label>", "action": "add" | "remove" }.';

/** The request as the page sent it, held to its form; refused, never trimmed to fit. */
export function readRequest(body: Record<string, unknown>): LabelRequest {
  const extra = Object.keys(body).filter((k) => !['toilProject', 'items', 'label', 'action'].includes(k));
  if (extra.length) throw new LabelRefusal(`A label write takes toilProject, items, label and action, not ${extra.join(', ')}.`, SHAPE);
  if (body.action !== 'add' && body.action !== 'remove') throw new LabelRefusal('action is add or remove.', SHAPE);
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.some((i) => typeof i !== 'string' || !i || i.length > 300)) throw new LabelRefusal('items is a list of OWI ids.', SHAPE);
  if (body.items.length > MAX_LABEL_ITEMS) throw new LabelRefusal(`One press labels at most ${MAX_LABEL_ITEMS} items, and this was ${body.items.length}.`, 'Pick fewer, then press again for the rest.');
  if (typeof body.label !== 'string') throw new LabelRefusal('label is text.', SHAPE);
  const problem = labelProblem(body.label);
  if (problem) throw new LabelRefusal(problem, 'Change the label under the Ready check\'s menu, then press again.');
  return { items: [...new Set(body.items as string[])], label: body.label, action: body.action as LabelAction };
}

export class LabelService implements LabelBackend {
  private readonly busy = new Set<string>();

  constructor(private readonly o: LabelServiceOptions) {}

  async apply(toilProject: string, request: LabelRequest, signal?: AbortSignal): Promise<LabelResult> {
    const synced = this.o.items(toilProject);
    if (!synced) throw new LabelRefusal(`${toilProject} hasn't synced yet, so there is nothing to label.`, 'Sync it, then press again.', 409);
    if (this.busy.has(toilProject)) throw new LabelRefusal(`Labels are already being written for ${toilProject}.`, 'Wait for that to finish; the page says what came of it.', 409);
    const byId = new Map(synced.map((i) => [i.id, i]));
    const missing = request.items.filter((id) => !byId.has(id));
    if (missing.length) throw new LabelRefusal(`${missing.length === 1 ? `${missing[0]} isn't` : `${missing.length} of these items aren't`} in ${toilProject}'s last sync, so nothing was written.`, 'Sync, then pick the items again.', 409);
    const plan = labelPlan(request.items.map((id) => byId.get(id)!), request.label, request.action, toilProject);
    this.busy.add(toilProject);
    const outcomes: LabelOutcome[] = [];
    try {
      for (const step of plan) {
        const base = { id: step.item.id, key: step.item.source.key };
        if (step.already) {
          outcomes.push({ ...base, state: 'unchanged', message: request.action === 'add' ? 'It carries the label already.' : "It doesn't carry the label.", fix: null });
          continue;
        }
        if (!step.call) {
          outcomes.push({ ...base, state: 'unavailable', message: step.unavailable ?? 'Toil UI has no command for this.', fix: step.line ? `Run toil ${step.line.command} on the CLI.` : null });
          continue;
        }
        if (signal?.aborted) {
          outcomes.push({ ...base, state: 'failed', message: 'Stopped before this one was sent.', fix: 'Press again for the rest.' });
          continue;
        }
        const e = await this.o.execute(step.call.command, { ...step.call.input, allowWrite: true }, { caller: CALLER, ...(signal ? { signal } : {}) });
        outcomes.push(e.ok ? { ...base, state: 'changed', message: request.action === 'add' ? `Labelled ${request.label}.` : `Took ${request.label} off.`, fix: null } : { ...base, state: 'failed', message: e.error.message, fix: e.error.fix ?? null });
      }
    } finally {
      this.busy.delete(toilProject);
    }
    const changed = outcomes.filter((o) => o.state === 'changed').map((o) => o.id);
    if (changed.length) this.o.written?.(toilProject, changed);
    return { label: request.label, action: request.action, outcomes, at: this.o.now?.() ?? new Date().toISOString() };
  }
}

/** The sample's: nothing to write to, so every press says so, and the page has already shown what it would have done. */
export function sampleLabels(): LabelBackend {
  return {
    apply: async () => {
      throw new LabelRefusal(SAMPLE_CANNOT_WRITE, 'Connect your own tracker to label its items.', 409);
    },
  };
}
