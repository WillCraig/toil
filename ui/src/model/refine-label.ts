/**
 * The refinement label: how the Backlog's Ready check hands an item that needs more detail back to whoever owns
 * it, in the tracker they already read. One label, `to-refine` unless the Toil project's AI agent settings
 * name another (`TaskSettings.refineLabel`), added or taken off with the tracker's own command: `jira issue
 * label` / `unlabel`, `github issue label`, `ado work-item tag` / `untag`. Each write runs on a person's press, after a
 * screen that shows exactly what goes to which item, through toil's write gate (ui/server/labels.ts), so the
 * connection's `writes` still decides.
 *
 * The page and the server both plan from here, so what the confirmation shows is what the server runs: the page
 * names a Toil project, the items, the label and whether it goes on or comes off, never a command. A GitHub label
 * comes off only at a terminal: toil's `github issue unlabel` is a delete, and deletes are never served to a program
 * (CLAUDE.md, Writes), so that step says so and shows the command line instead. A sticky note on the folder, which is
 * the one form of escalation every department already accepts.
 */

import type { WorkItem } from '../toil.ts';
import { DEFAULT_REFINE_LABEL } from '../../../src/core/steps.ts';

/**
 * The default label, its longest form and the rule a label is held to are toil's (src/core/steps.ts), since the label
 * is saved in the Toil project's `steps` and a coding agent labels with it too.
 */
export { DEFAULT_REFINE_LABEL, labelProblem, MAX_LABEL } from '../../../src/core/steps.ts';

/** The Toil project's label: the one its settings name, or the default. */
export const refineLabelOf = (task: { refineLabel?: string | null } | null | undefined): string => task?.refineLabel || DEFAULT_REFINE_LABEL;

/** Whether the item carries the label, ignoring case as every tracker does. */
export const carries = (item: Pick<WorkItem, 'labels'>, label: string): boolean => (item.labels ?? []).some((l) => l.toLowerCase() === label.toLowerCase());

export type LabelAction = 'add' | 'remove';

/** A tracker's own command for one item, with its MCP input (no `allowWrite`: the server adds it, and the line shows it). */
export interface LabelCall {
  command: string;
  input: Record<string, unknown>;
}

/** A GitHub issue's key: `owner/repo#number`. */
const GITHUB_KEY = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})#([1-9]\d{0,8})$/;
/** An Azure DevOps work item's key: its number. */
const ADO_KEY = /^[1-9]\d{0,9}$/;

/**
 * The command that adds the label to one item, or takes it off; a reason in words where Toil UI can't. The Toil
 * project is named, so its choice of connection and toil's rule for a connection it chose still decide, as a
 * hidden blocker's link does.
 */
export function labelCall(item: Pick<WorkItem, 'source'>, label: string, action: LabelAction, toilProject: string): LabelCall | { command: null; unavailable: string; line?: LabelCall } {
  const { area, key } = item.source;
  if (area === 'jira') return { command: action === 'add' ? 'jira issue label' : 'jira issue unlabel', input: { toilProject, key, labels: label } };
  if (area === 'ado') {
    if (!ADO_KEY.test(key)) return { command: null, unavailable: `${key} isn't an Azure DevOps work item number.` };
    return { command: action === 'add' ? 'ado work-item tag' : 'ado work-item untag', input: { toilProject, id: key, tags: label } };
  }
  if (area === 'github') {
    const m = GITHUB_KEY.exec(key);
    if (!m || m[2] === '.' || m[2] === '..') return { command: null, unavailable: `${key} isn't a GitHub issue.` };
    const [, owner, repo, number] = m as unknown as [string, string, string, string];
    if (action === 'add') return { command: 'github issue label', input: { toilProject, owner, repo, number, label: [label] } };
    // A delete, which toil serves only at a terminal: the line is shown for a person to run there.
    return { command: null, unavailable: 'Toil UI takes a GitHub label off only through your terminal, since toil runs deletes there and nowhere else.', line: { command: 'github issue unlabel', input: { toilProject, owner, repo, number, label } } };
  }
  return { command: null, unavailable: `Toil UI can't label items in ${area} yet.` };
}

/** One item's part of a label write: the call it makes, or why it is left alone or can't be made. */
export interface LabelStep {
  item: WorkItem;
  /** The call, when there is one to make. */
  call: LabelCall | null;
  /** Left alone: it carries the label already (add), or doesn't carry it (remove). */
  already: boolean;
  /** Why no call can be made here, in words, with the line to run at a terminal where there is one. */
  unavailable: string | null;
  line?: LabelCall;
}

/** What a label write does to each item, in the order given: the same on the page that shows it and the server that runs it. */
export function labelPlan(items: readonly WorkItem[], label: string, action: LabelAction, toilProject: string): LabelStep[] {
  return items.map((item) => {
    const has = carries(item, label);
    if (action === 'add' ? has : !has) return { item, call: null, already: true, unavailable: null };
    const c = labelCall(item, label, action, toilProject);
    if (c.command === null) return { item, call: null, already: false, unavailable: c.unavailable, ...(c.line ? { line: c.line } : {}) };
    return { item, call: c, already: false, unavailable: null };
  });
}

/** The most items one press labels. */
export const MAX_LABEL_ITEMS = 60;

/** What came of one item's write: written, left as it was, or failed with toil's own message and fix (principle 4). */
export interface LabelOutcome {
  id: string;
  key: string;
  state: 'changed' | 'unchanged' | 'failed' | 'unavailable';
  /** What happened, in words; a failure's is toil's message. */
  message: string;
  fix: string | null;
}

export interface LabelResult {
  label: string;
  action: LabelAction;
  outcomes: LabelOutcome[];
  /** When the writes ended. */
  at: string;
}

export interface LabelRequest {
  items: string[];
  label: string;
  action: LabelAction;
}

/** The page's side: the server's route. Absent in the sample, which shows what would be written and writes nothing. */
export interface LabelsApi {
  apply(toilProject: string, request: LabelRequest): Promise<LabelResult>;
}

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** A result in one sentence: what changed, and how many failed. The failures themselves are listed one by one. */
export function resultText(r: Pick<LabelResult, 'action' | 'outcomes'>): string {
  const changed = r.outcomes.filter((o) => o.state === 'changed').length;
  const failed = r.outcomes.filter((o) => o.state === 'failed' || o.state === 'unavailable').length;
  const parts = [changed ? `${r.action === 'add' ? 'Labelled' : 'Took the label off'} ${n(changed, 'item')}.` : 'Nothing was written.'];
  if (failed) parts.push(`${n(failed, 'item')} couldn't be ${r.action === 'add' ? 'labelled' : 'changed'}; ${failed === 1 ? 'the reason is' : 'the reasons are'} below.`);
  if (changed) parts.push('The next sync reads it back.');
  return parts.join(' ');
}
