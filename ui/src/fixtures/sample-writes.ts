/**
 * What the sample keeps of a change a person applied (#709's follow-up): the
 * sample has no tracker, so the fields a proposal writes are kept here, by
 * Toil project and Jira key, and laid over the item as the sample last read it.
 * The fixture `execute()` answers the proposal's own `jira issue update` with
 * them (a sample write, said so in `meta.warnings`) and lays them over every
 * Jira search it answers afterwards, so the item's text, its Ready check, its
 * ticket rules and the Backlog all read the rewrite, the way the funnel's
 * labels show what was written until the next sync (src/labelled.ts). Kept for
 * the life of the page (or of `toil-ui --sample`), outside React, and never
 * sent anywhere: nothing here leaves this computer. A rubber stamp that says
 * SAMPLE, filed in the drawer marked "Not filed".
 *
 * The verdicts a Refine's own rules check gave its rewrite are kept here too,
 * by the revision of the text they judged: once that text is what was applied,
 * the sample's ticket rules read them as still holding, as a real judge's
 * verdict holds while the text it read is unchanged (src/fixtures/standards.ts).
 */

import type { Envelope } from '../toil.ts';
import type { RuleVerdict } from '../rules.ts';

/** The custom fields the sample's Jira registers, by name, for a `--field Name=value` that names one. */
const FIELD_IDS: Record<string, string> = { 'story points': 'customfield_10016', sprint: 'customfield_10020' };

/** Toil project, then Jira key, then each field written (`description`, `summary` or a custom field's id) and its text. */
const written = new Map<string, Map<string, Record<string, unknown>>>();
/** Toil project, then item id and text revision, then the verdicts a rewrite's check gave that text. */
const checked = new Map<string, Map<string, RuleVerdict[]>>();
const listeners = new Set<() => void>();
let version = 0;

const bump = () => {
  version++;
  for (const l of [...listeners]) l();
};

/** Goes up with every write the sample keeps, so a reader that loaded the items once knows to read them again. */
export const sampleWriteVersion = (): number => version;

/** Calls `l` after every write the sample keeps; returns the way to stop. */
export function onSampleWrite(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** Forgets every write and every carried verdict: for the tests. */
export function resetSampleWrites(): void {
  written.clear();
  checked.clear();
  bump();
}

/** What the sample says on a write it kept: plain, calm, and true. */
export const SAMPLE_WRITE_NOTE = 'This is sample data: the change is kept in this sample until it closes, and nothing left this computer.';

/** The fields a `jira issue update` input sets, by the names the search's records use. */
function fieldsOf(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof input.summary === 'string') out.summary = input.summary;
  if (typeof input.description === 'string') out.description = input.description;
  const field = Array.isArray(input.field) ? input.field : typeof input.field === 'string' ? [input.field] : [];
  for (const f of field) {
    if (typeof f !== 'string') continue;
    const at = f.indexOf('=');
    if (at <= 0) continue;
    const name = f.slice(0, at).trim();
    const id = FIELD_IDS[name.toLowerCase()] ?? name;
    const value = f.slice(at + 1);
    // A number field (Story Points) is kept as the number Jira would hold.
    out[id] = id === 'customfield_10016' && /^\d+(\.\d+)?$/.test(value) ? Number(value) : value;
  }
  return out;
}

/** Whether the sample keeps this call as a write: a proposal's `jira issue update` that names its Toil project, key and a field. */
export function keepsAsSampleWrite(command: string, input: Record<string, unknown>): boolean {
  return command === 'jira issue update' && typeof input.toilProject === 'string' && typeof input.key === 'string' && Object.keys(fieldsOf(input)).length > 0;
}

/**
 * The sample's answer to a write it can keep: a proposal's `jira issue update`, kept and answered as Jira's own
 * command answers (`{ updated: key }`), with a `SAMPLE_WRITE` warning saying nothing left this computer. Null for any
 * other call, which the fixture answers as it always has.
 */
export function sampleWrite(command: string, input: Record<string, unknown>, toilVersion: string): Envelope | null {
  if (!keepsAsSampleWrite(command, input)) return null;
  const toilProject = input.toilProject as string;
  const key = input.key as string;
  const mine = written.get(toilProject) ?? new Map<string, Record<string, unknown>>();
  mine.set(key, { ...(mine.get(key) ?? {}), ...fieldsOf(input) });
  written.set(toilProject, mine);
  bump();
  return { ok: true, data: { updated: key }, error: null, meta: { command, durationMs: 0, version: toilVersion, contractVersion: 1, warnings: [{ code: 'SAMPLE_WRITE', message: SAMPLE_WRITE_NOTE }] } } as Envelope;
}

/** A Jira search's data with what the sample kept laid over each issue it names; the same object when nothing was kept. */
export function withSampleWrites(toilProject: unknown, data: unknown): unknown {
  const mine = typeof toilProject === 'string' ? written.get(toilProject) : undefined;
  if (!mine?.size || typeof data !== 'object' || data === null || !Array.isArray((data as { issues?: unknown }).issues)) return data;
  const d = data as { issues: Array<{ key?: unknown; fields?: Record<string, unknown> }> };
  return { ...d, issues: d.issues.map((i) => (typeof i.key === 'string' && mine.has(i.key) ? { ...i, fields: { ...(i.fields ?? {}), ...mine.get(i.key) } } : i)) };
}

/** Keeps the verdicts a Refine's rules check gave a rewrite's text (`rev`), so they hold once that text is applied. */
export function keepRewriteVerdicts(toilProject: string, item: string, rev: string, verdicts: readonly RuleVerdict[]): void {
  const mine = checked.get(toilProject) ?? new Map<string, RuleVerdict[]>();
  mine.set(`${item}\n${rev}`, [...verdicts]);
  checked.set(toilProject, mine);
}

/** The verdicts a rewrite's check gave this exact text of the item, or none. */
export function rewriteVerdicts(toilProject: string, item: string, rev: string): RuleVerdict[] {
  return checked.get(toilProject)?.get(`${item}\n${rev}`) ?? [];
}
