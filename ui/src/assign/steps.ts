/**
 * A toil project's step settings as Toil UI uses them: the toil project's `steps` (src/core/steps.ts), read with
 * `toil projects show` and saved with `toil projects steps set`, beside the one setting Toil UI keeps itself, the
 * sandbox. A coding agent following toil's pages reads the same `steps`, so a setting changed in Toil UI changes both.
 *
 * Before toil kept them (2026-12-15), Toil UI kept these settings in its own data folder. A value a person saved there
 * that the toil project doesn't hold yet still counts: toil's value first, else that one, else the default, so nothing
 * a person saved stops working. It moves into the toil project only on their press ("Move these settings to toil"),
 * never on its own (principle 2).
 *
 * Pure, so the server, the sample and the settings page work it out the same way. The forms were moved to the new
 * office with every box labelled, and the labels were moved first.
 */

import { defaultPlanStorage, PLAN_STORAGES, type PlanStorage } from '../../../src/core/plans.ts';
import { DEFAULT_REFINE_LABEL, type StepsSettings } from '../../../src/core/steps.ts';
import { DEFAULT_REFINE, type OldStepSettings, type TaskSettings } from './model.ts';

export type { StepsSettings } from '../../../src/core/steps.ts';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** The `steps` of a toil project from `toil projects show`'s data, read past anything that isn't its shape: none is `{}`. */
export function stepsOf(shown: unknown): StepsSettings {
  const tp = isRecord(shown) && isRecord(shown.toilProject) ? shown.toilProject : null;
  const s = tp && isRecord(tp.steps) ? tp.steps : {};
  const r = isRecord(s.refine) ? s.refine : {};
  const refine = {
    ...(text(r.guide) ? { guide: text(r.guide)! } : {}),
    ...(typeof r.withPlan === 'boolean' ? { withPlan: r.withPlan } : {}),
    ...(text(r.label) ? { label: text(r.label)! } : {}),
  };
  return {
    ...(PLAN_STORAGES.includes(s.planStorage as PlanStorage) ? { planStorage: s.planStorage as PlanStorage } : {}),
    ...(text(s.instructions) ? { instructions: text(s.instructions)! } : {}),
    ...(text(s.instructions) && typeof s.instructionsAt === 'string' ? { instructionsAt: s.instructionsAt } : {}),
    ...(Object.keys(refine).length ? { refine } : {}),
  };
}

/** The settings a person saved in Toil UI that the toil project doesn't hold yet: what the notice offers to move. */
export function waitingOf(steps: StepsSettings, old: OldStepSettings): OldStepSettings {
  return {
    ...(old.planStorage !== undefined && steps.planStorage === undefined ? { planStorage: old.planStorage } : {}),
    ...(old.instructions !== undefined && steps.instructions === undefined ? { instructions: old.instructions, ...(old.instructionsAt ? { instructionsAt: old.instructionsAt } : {}) } : {}),
    ...(old.guide !== undefined && steps.refine?.guide === undefined ? { guide: old.guide } : {}),
    ...(old.withPlan !== undefined && steps.refine?.withPlan === undefined ? { withPlan: old.withPlan } : {}),
    ...(old.refineLabel !== undefined && steps.refine?.label === undefined ? { refineLabel: old.refineLabel } : {}),
  };
}

/**
 * The settings a page shows and a run follows: each the toil project's, else the one a person saved in Toil UI before
 * toil kept them, else the default; the sandbox is Toil UI's own. `storage` is where plans go once the default applies.
 */
export function taskFrom(steps: StepsSettings, local: { sandbox: boolean; old: OldStepSettings }, repos: number): TaskSettings & { storage: PlanStorage } {
  const waiting = waitingOf(steps, local.old);
  const planStorage = steps.planStorage ?? waiting.planStorage ?? null;
  const instructions = steps.instructions ?? waiting.instructions ?? null;
  return {
    planStorage,
    sandbox: local.sandbox,
    instructions,
    instructionsAt: instructions === null ? null : steps.instructions !== undefined ? (steps.instructionsAt ?? null) : (waiting.instructionsAt ?? null),
    refine: { guide: steps.refine?.guide ?? waiting.guide ?? DEFAULT_REFINE.guide, withPlan: steps.refine?.withPlan ?? waiting.withPlan ?? DEFAULT_REFINE.withPlan },
    refineLabel: steps.refine?.label ?? waiting.refineLabel ?? null,
    ...(Object.keys(waiting).length ? { waiting } : {}),
    storage: planStorage ?? defaultPlanStorage(repos),
  };
}

/** What each waiting setting is called in the notice that offers to move it. */
const WAITING_WORDS: Array<[keyof OldStepSettings, string]> = [
  ['planStorage', 'where plans are kept'],
  ['instructions', 'the project instructions'],
  ['guide', 'how items are refined'],
  ['withPlan', 'whether Refine writes the plan'],
  ['refineLabel', 'the refine label'],
];
export const waitingWords = (waiting: OldStepSettings): string[] => WAITING_WORDS.filter(([k]) => waiting[k] !== undefined).map(([, w]) => w);

/** One change to the step settings, as a page sends it: null goes back to the default. */
export interface StepsChange {
  planStorage?: PlanStorage | null;
  instructions?: string | null;
  guide?: string | null;
  withPlan?: boolean;
  /** The label to save; null goes back to `to-refine`. */
  refineLabel?: string | null;
}

/** The settings each `projects steps set` call saves, so what a call saved is dropped from Toil UI's own file. */
export type StepsKey = 'planStorage' | 'instructions' | 'guide' | 'withPlan' | 'refineLabel';

/**
 * The `toil projects steps set` inputs that save a change, without the toil project: one call for the settings and
 * one text, since toil takes one text a call (`--instructions` or `--refine-guide`), and one more for a second text.
 * `labelSaved` is whether the toil project holds a label now: toil has no way to remove one, so the default goes back
 * as the default's own word, and only when there is one to replace. A call with an empty input has nothing for toil
 * to change, only a value Toil UI kept to drop.
 */
export function stepsCalls(change: StepsChange, labelSaved: boolean): Array<{ input: Record<string, unknown>; keys: StepsKey[] }> {
  const settings: Record<string, unknown> = {};
  const keys: StepsKey[] = [];
  if (change.planStorage !== undefined) {
    settings.planStorage = change.planStorage ?? 'default';
    keys.push('planStorage');
  }
  if (change.withPlan !== undefined) {
    settings.refineWithPlan = change.withPlan;
    keys.push('withPlan');
  }
  if (change.refineLabel !== undefined) {
    const label = change.refineLabel?.trim() || null;
    if (label !== null || labelSaved) settings.refineLabel = label ?? DEFAULT_REFINE_LABEL;
    keys.push('refineLabel');
  }
  const texts: Array<{ input: Record<string, unknown>; key: StepsKey }> = [];
  for (const [key, flag, value] of [['instructions', 'instructions', change.instructions], ['guide', 'refineGuide', change.guide]] as const) {
    if (value === undefined) continue;
    texts.push({ input: { [flag]: true, ...(value?.trim() ? { text: value } : { clear: true }) }, key });
  }
  const calls: Array<{ input: Record<string, unknown>; keys: StepsKey[] }> = [];
  const [first, ...rest] = texts;
  if (first) calls.push({ input: { ...first.input, ...settings }, keys: [first.key, ...keys] });
  else if (Object.keys(settings).length || keys.length) calls.push({ input: settings, keys });
  for (const t of rest) calls.push({ input: t.input, keys: [t.key] });
  return calls;
}

/** The change that moves every waiting setting into the toil project. */
export const moveChange = (waiting: OldStepSettings): StepsChange => ({
  ...(waiting.planStorage !== undefined ? { planStorage: waiting.planStorage } : {}),
  ...(waiting.instructions !== undefined ? { instructions: waiting.instructions } : {}),
  ...(waiting.guide !== undefined ? { guide: waiting.guide } : {}),
  ...(waiting.withPlan !== undefined ? { withPlan: waiting.withPlan } : {}),
  ...(waiting.refineLabel !== undefined ? { refineLabel: waiting.refineLabel } : {}),
});
