/**
 * A toil project's agent settings on the server (#697). Where its plans go, the
 * project instructions, how its items are refined and the label the Backlog
 * hands an item back with are the toil project's `steps` (src/core/steps.ts):
 * read with `toil projects show`, and saved with `toil projects steps set`, a
 * person's command toil runs through its API only with a `person`, as the
 * ticket rules are. Only a person's press reaches `save` and `move` (the
 * page's own routes, behind the cookie), and toil refuses what it refuses
 * there: its error and fix go to the page as toil wrote them (principle 4).
 * Runs read the same values through `read`, so a step in Toil UI and a coding
 * agent following toil's pages work from one setting.
 *
 * One setting stays in Toil UI's own data folder, `toil-project-tasks.json`:
 * the sandbox, a person's standing yes to Implement and Verify running in
 * Toil UI at all. It governs only Toil UI's own runs, and a file anyone can
 * check in could otherwise switch it on (principle 2). The same file still
 * holds what a person saved here before toil kept the rest (2026-12-15),
 * until they press to move it: toil's value first, else that one, else the
 * default, so nothing they saved stops working meanwhile. That is why the
 * file keeps its name. No secret, host or `writes` lives in it.
 *
 * A file that is missing or can't be read is every default, and the default
 * for the sandbox is off. The permission slip, kept in the office rather
 * than sent home in the pupil's own bag.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_PROJECT_INSTRUCTIONS, MAX_REFINE_GUIDE, PLAN_STORAGES, type OldStepSettings, type PlanStorage, type TaskSettings } from '../../src/assign/model.ts';
import { AssignError } from '../../src/assign/queue.ts';
import { moveChange, stepsCalls, stepsOf, taskFrom, type StepsChange, type StepsKey } from '../../src/assign/steps.ts';
import { labelProblem } from '../../src/model/refine-label.ts';
import type { Execute, ExecutePerson } from '../../src/toil.ts';
import { CALLER } from '../store.ts';

const FILE = 'toil-project-tasks.json';
const TOIL_PROJECT = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const taskSettingsFile = (dataDir: string) => join(dataDir, FILE);

/** What Toil UI keeps for one toil project: the sandbox, and the settings saved before toil kept them, until moved. */
export interface LocalTask {
  sandbox: boolean;
  old: OldStepSettings;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const textOf = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/**
 * One toil project's entry from the file. Only a value that differs from the default is an old setting: a file saved
 * every key at once, defaults included. A file from before Refine's id was refine keeps `clarify` and
 * `clarificationLabel`, read here as the same settings; one from before the ticket rules also holds Refine's `story`,
 * `criteria` and `always`, which are read past.
 */
function readLocal(v: unknown): LocalTask {
  const o = isRecord(v) ? v : {};
  const refine = isRecord(o.refine) ? o.refine : isRecord(o.clarify) ? o.clarify : {};
  const instructions = textOf(o.instructions, MAX_PROJECT_INSTRUCTIONS);
  const guide = textOf(refine.guide, MAX_REFINE_GUIDE);
  const label = o.refineLabel ?? o.clarificationLabel;
  return {
    // Only the word true turns the sandbox on: anything else in the file is off.
    sandbox: o.sandbox === true,
    old: {
      ...(PLAN_STORAGES.includes(o.planStorage as PlanStorage) ? { planStorage: o.planStorage as PlanStorage } : {}),
      ...(instructions ? { instructions, ...(typeof o.instructionsAt === 'string' ? { instructionsAt: o.instructionsAt } : {}) } : {}),
      ...(guide ? { guide } : {}),
      ...(refine.withPlan === false ? { withPlan: false } : {}),
      // A label that doesn't fit is none: a hand-edited file never hands a tracker a label it would refuse.
      ...(typeof label === 'string' && !labelProblem(label) ? { refineLabel: label } : {}),
    },
  };
}

/** The entry as written: the old settings under their own names, and nothing for what is the default. */
function writeLocal(t: LocalTask): Record<string, unknown> {
  const { old } = t;
  const refine = { ...(old.guide !== undefined ? { guide: old.guide } : {}), ...(old.withPlan !== undefined ? { withPlan: old.withPlan } : {}) };
  return {
    ...(t.sandbox ? { sandbox: true } : {}),
    ...(old.planStorage !== undefined ? { planStorage: old.planStorage } : {}),
    ...(old.instructions !== undefined ? { instructions: old.instructions, ...(old.instructionsAt ? { instructionsAt: old.instructionsAt } : {}) } : {}),
    ...(Object.keys(refine).length ? { refine } : {}),
    ...(old.refineLabel !== undefined ? { refineLabel: old.refineLabel } : {}),
  };
}

/** Toil UI's own file: the sandbox for each toil project, and its old settings until they are moved. */
export class TaskSettingsStore {
  private readonly projects = new Map<string, LocalTask>();

  constructor(private readonly dataDir: string) {
    try {
      const parsed = JSON.parse(readFileSync(taskSettingsFile(dataDir), 'utf8')) as { projects?: unknown };
      if (isRecord(parsed.projects)) {
        for (const [name, v] of Object.entries(parsed.projects)) if (TOIL_PROJECT.test(name)) this.projects.set(name, readLocal(v));
      }
    } catch {
      // Nothing saved yet, or a file that isn't JSON: every toil project gets the defaults, with the sandbox off.
    }
  }

  get(toilProject: string): LocalTask {
    const kept = this.projects.get(toilProject);
    return { sandbox: kept?.sandbox ?? false, old: { ...kept?.old } };
  }

  setSandbox(toilProject: string, on: boolean) {
    this.projects.set(toilProject, { ...this.get(toilProject), sandbox: on });
    this.save();
  }

  /** Forgets the old settings toil now holds, or that a person just saved through toil. */
  drop(toilProject: string, keys: readonly StepsKey[]) {
    const kept = this.projects.get(toilProject);
    if (!kept || !keys.some((k) => kept.old[k] !== undefined)) return;
    const old = { ...kept.old };
    for (const k of keys) {
      delete old[k];
      if (k === 'instructions') delete old.instructionsAt;
    }
    this.projects.set(toilProject, { ...kept, old });
    this.save();
  }

  rename(from: string, to: string) {
    const kept = this.projects.get(from);
    if (!kept || !TOIL_PROJECT.test(to)) return;
    this.projects.delete(from);
    this.projects.set(to, kept);
    this.save();
  }

  forget(toilProject: string) {
    if (this.projects.delete(toilProject)) this.save();
  }

  /** Written owner-only through a temporary file, so a crash never leaves half of one. */
  private save() {
    mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    const file = taskSettingsFile(this.dataDir);
    const temp = `${file}.${process.pid}.tmp`;
    const projects = Object.fromEntries([...this.projects].map(([name, t]) => [name, writeLocal(t)]).filter(([, t]) => Object.keys(t as object).length > 0));
    writeFileSync(temp, `${JSON.stringify({ version: 1, projects }, null, 2)}\n`, { mode: 0o600 });
    renameSync(temp, file);
  }
}

const shape = 'Send any of "planStorage": "repo" | "item" | "private" | null, "sandbox": true | false, "instructions": "<text>" | null, "refine": { "guide": "<text>" | null, "withPlan": true | false }, "refineLabel": "<label>" | null.';

/** The page's change, checked for its form; what toil checks itself (lengths, credentials, a label's form) toil refuses in its own words. */
function changeOf(input: Record<string, unknown>): StepsChange {
  const change: StepsChange = {};
  if ('planStorage' in input) {
    if (input.planStorage !== null && !PLAN_STORAGES.includes(input.planStorage as PlanStorage)) throw new AssignError('planStorage says where plans are kept.', shape);
    change.planStorage = input.planStorage as PlanStorage | null;
  }
  if ('instructions' in input) {
    if (input.instructions !== null && typeof input.instructions !== 'string') throw new AssignError('instructions is text, or null for none.', shape);
    change.instructions = input.instructions as string | null;
  }
  if ('refine' in input) {
    const r = input.refine;
    if (!isRecord(r)) throw new AssignError('refine is an object of Refine settings.', shape);
    if ('guide' in r) {
      if (r.guide !== null && typeof r.guide !== 'string') throw new AssignError('guide is text, or null for none.', shape);
      change.guide = r.guide as string | null;
    }
    if ('withPlan' in r) {
      if (typeof r.withPlan !== 'boolean') throw new AssignError('withPlan is true or false.', shape);
      change.withPlan = r.withPlan;
    }
  }
  if ('refineLabel' in input) {
    if (input.refineLabel !== null && typeof input.refineLabel !== 'string') throw new AssignError('refineLabel is text, or null for the default.', shape);
    change.refineLabel = input.refineLabel as string | null;
  }
  return change;
}

/** toil asks `projects steps set` nothing: a person's press is the whole of it, and no answer is ever made up. */
const PRESSED: ExecutePerson = { ask: () => undefined };

export interface TaskSettingsOptions {
  execute: Execute;
  store: TaskSettingsStore;
  /** How many repositories the toil project has, for where plans go by default. */
  repos(toilProject: string): Promise<number>;
}

/** The settings as toil holds them, with the sandbox and any old settings beside them: the page's and every run's one read. */
export class TaskSettingsService {
  constructor(private readonly o: TaskSettingsOptions) {}

  private async steps(toilProject: string) {
    const shown = await this.o.execute('projects show', { toilProject }, { readOnly: true, caller: CALLER });
    if (!shown.ok) throw new AssignError(`toil couldn't read ${toilProject}'s step settings: ${shown.error.message}`, shown.error.fix ?? `Check toil projects show ${toilProject}.`, 502);
    return stepsOf(shown.data);
  }

  async read(toilProject: string): Promise<TaskSettings & { storage: PlanStorage }> {
    const [steps, repos] = await Promise.all([this.steps(toilProject), this.o.repos(toilProject)]);
    return taskFrom(steps, this.o.store.get(toilProject), repos);
  }

  /** Saves only what the page sent: the sandbox here, the rest in the toil project through toil. */
  async save(toilProject: string, input: Record<string, unknown>): Promise<TaskSettings & { storage: PlanStorage }> {
    if (!TOIL_PROJECT.test(toilProject)) throw new AssignError(`${JSON.stringify(toilProject)} isn't a Toil project's name.`, 'Name one of your Toil projects.');
    if ('sandbox' in input && typeof input.sandbox !== 'boolean') throw new AssignError('sandbox is true or false.', shape);
    const change = changeOf(input);
    if (typeof input.sandbox === 'boolean') this.o.store.setSandbox(toilProject, input.sandbox);
    if (Object.keys(change).length) await this.write(toilProject, change);
    return this.read(toilProject);
  }

  /** Moves every setting saved in Toil UI that the toil project doesn't hold yet into it: only on a person's press. */
  async move(toilProject: string): Promise<TaskSettings & { storage: PlanStorage }> {
    if (!TOIL_PROJECT.test(toilProject)) throw new AssignError(`${JSON.stringify(toilProject)} isn't a Toil project's name.`, 'Name one of your Toil projects.');
    const task = await this.read(toilProject);
    if (task.waiting) await this.write(toilProject, moveChange(task.waiting));
    return this.read(toilProject);
  }

  /** Runs each `projects steps set` call in turn, and forgets each old setting once toil holds what was saved for it. */
  private async write(toilProject: string, change: StepsChange) {
    const labelSaved = change.refineLabel !== undefined && (await this.steps(toilProject)).refine?.label !== undefined;
    for (const { input, keys } of stepsCalls(change, labelSaved)) {
      if (Object.keys(input).length) {
        const done = await this.o.execute('projects steps set', { toilProject, ...input }, { caller: CALLER, person: PRESSED });
        if (!done.ok) throw new AssignError(done.error.message, done.error.fix ?? '', done.error.code === 'NOT_FOUND' ? 404 : 400);
      }
      this.o.store.drop(toilProject, keys);
    }
  }
}
