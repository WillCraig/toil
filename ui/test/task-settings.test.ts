// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_REFINE } from '../src/assign/model.ts';
import { stepsCalls, stepsOf, taskFrom, waitingOf, waitingWords } from '../src/assign/steps.ts';
import { sampleTask, SAMPLE_INSTRUCTIONS } from '../src/fixtures/assignments.ts';
import { TaskSettingsService, TaskSettingsStore, taskSettingsFile } from '../server/assign/task-settings.ts';
import type { Envelope, Execute, ExecuteOptions } from '../src/toil.ts';

/**
 * A toil project's agent settings (#697): everything but the sandbox is the toil project's `steps`, read with `projects
 * show` and saved with `projects steps set` on a person's press, and what a person saved in Toil UI's own file before
 * toil kept them still counts until they move it. toil here is a small stand-in that keeps `steps` as the real command
 * does; ui/test/config.test.ts runs the same service on the real toil.
 */

const folder = mkdtempSync(join(tmpdir(), 'toil-ui-task-settings-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const env = (command: string, data: unknown): Envelope => ({ ok: true, data, error: null, meta: { command, durationMs: 0, version: 'test', contractVersion: 1 } }) as Envelope;
const fail = (command: string, code: string, message: string, fix: string): Envelope => ({ ok: false, data: null, error: { code, message, fix }, meta: { command, durationMs: 0, version: 'test', contractVersion: 1 } }) as Envelope;

/** toil, as far as these two commands go: `steps` kept per toil project, `projects steps set` only with a person. */
function fakeToil(start: Record<string, unknown> = {}, o: { refuse?: Envelope; show?: Envelope } = {}) {
  let steps: Record<string, unknown> = structuredClone(start);
  const calls: Array<{ command: string; input: Record<string, unknown>; options: ExecuteOptions | undefined }> = [];
  const execute: Execute = async (command, input = {}, options) => {
    calls.push({ command, input, options });
    if (command === 'projects show') return o.show ?? env(command, { name: input.toilProject, toilProject: { name: input.toilProject, repos: [], ...(Object.keys(steps).length ? { steps } : {}) } });
    if (command !== 'projects steps set') throw new Error(`no ${command}`);
    if (!options?.person) return fail(command, 'INVALID_INPUT', "projects steps set is a person's command.", 'Run it on the CLI.');
    if (o.refuse) return o.refuse;
    const next = structuredClone(steps) as Record<string, unknown> & { refine?: Record<string, unknown> };
    const refine = { ...next.refine };
    if (input.planStorage === 'default') delete next.planStorage;
    else if (input.planStorage !== undefined) next.planStorage = input.planStorage;
    if (input.refineWithPlan !== undefined) refine.withPlan = input.refineWithPlan;
    if (input.refineLabel !== undefined) refine.label = input.refineLabel;
    if (input.instructions) {
      if (input.clear) {
        delete next.instructions;
        delete next.instructionsAt;
      } else Object.assign(next, { instructions: String(input.text).trim(), instructionsAt: '2026-12-15T09:00:00.000Z' });
    }
    if (input.refineGuide) {
      if (input.clear) delete refine.guide;
      else refine.guide = String(input.text).trim();
    }
    if (Object.keys(refine).length) next.refine = refine;
    else delete next.refine;
    steps = next;
    return env(command, { steps });
  };
  return { execute, calls, steps: () => steps, writes: () => calls.filter((c) => c.command === 'projects steps set') };
}

function service(toil: ReturnType<typeof fakeToil>, file?: unknown) {
  const dataDir = mkdtempSync(join(folder, 'data-'));
  if (file !== undefined) writeFileSync(taskSettingsFile(dataDir), JSON.stringify(file));
  const store = new TaskSettingsStore(dataDir);
  return { svc: new TaskSettingsService({ execute: toil.execute, store, repos: async () => 1 }), dataDir, kept: () => JSON.parse(readFileSync(taskSettingsFile(dataDir), 'utf8')).projects as Record<string, Record<string, unknown>> };
}

describe("a toil project's step settings, read", () => {
  it("are the toil project's, with the sandbox off and every default where nothing is saved", async () => {
    const { svc } = service(fakeToil());
    expect(await svc.read('card-payments')).toEqual({ planStorage: null, sandbox: false, instructions: null, instructionsAt: null, refine: DEFAULT_REFINE, refineLabel: null, storage: 'repo' });
    const { svc: saved } = service(fakeToil({ planStorage: 'item', instructions: 'Run npm test.', instructionsAt: '2026-12-14T09:00:00.000Z', refine: { guide: 'Ask about money.', withPlan: false, label: 'needs-detail' } }));
    expect(await saved.read('card-payments')).toEqual({ planStorage: 'item', sandbox: false, instructions: 'Run npm test.', instructionsAt: '2026-12-14T09:00:00.000Z', refine: { guide: 'Ask about money.', withPlan: false }, refineLabel: 'needs-detail', storage: 'item' });
  });

  it("say toil's own error when toil can't read the toil project, never the defaults", async () => {
    const { svc } = service(fakeToil({}, { show: fail('projects show', 'NOT_FOUND', 'No toil project named card-payments.', 'Run toil projects list to see the names.') }));
    await expect(svc.read('card-payments')).rejects.toMatchObject({ message: "toil couldn't read card-payments's step settings: No toil project named card-payments.", fix: 'Run toil projects list to see the names.' });
  });

  it("use what a person saved in Toil UI before toil kept them, where toil holds none, and toil's value where it holds one", async () => {
    const old = { version: 1, projects: { 'card-payments': { planStorage: 'private', sandbox: true, instructions: '  Run make.  ', instructionsAt: '2026-11-01T09:00:00.000Z', refine: { guide: 'Be brief.', withPlan: true, at: '2026-11-01T09:00:00.000Z' }, refineLabel: null } } };
    const { svc } = service(fakeToil({ instructions: 'Run npm test.', instructionsAt: '2026-12-14T09:00:00.000Z' }), old);
    const task = await svc.read('card-payments');
    expect(task).toMatchObject({ planStorage: 'private', sandbox: true, instructions: 'Run npm test.', instructionsAt: '2026-12-14T09:00:00.000Z', refine: { guide: 'Be brief.', withPlan: true }, refineLabel: null, storage: 'private' });
    // withPlan true is the default and the label was none, so only two are waiting: toil's instructions won.
    expect(task.waiting).toEqual({ planStorage: 'private', guide: 'Be brief.' });
    expect(waitingWords(task.waiting!)).toEqual(['where plans are kept', 'how items are refined']);
  });

  it('read a file saved before the id was refine, and a label no tracker takes as none', async () => {
    const { svc } = service(fakeToil(), { version: 1, projects: { 'card-payments': { clarify: { guide: 'Ask about money.', withPlan: false }, clarificationLabel: 'needs-detail' }, settlement: { refineLabel: 'ask owner', sandbox: 'yes' } } });
    expect((await svc.read('card-payments')).waiting).toEqual({ guide: 'Ask about money.', withPlan: false, refineLabel: 'needs-detail' });
    // Only the word true turns the sandbox on.
    expect(await svc.read('settlement')).toMatchObject({ sandbox: false, refineLabel: null });
    expect((await svc.read('settlement')).waiting).toBeUndefined();
  });

  it('survive a broken file as the defaults, with the sandbox off', async () => {
    const dataDir = mkdtempSync(join(folder, 'broken-'));
    writeFileSync(taskSettingsFile(dataDir), '{ not json');
    expect(new TaskSettingsStore(dataDir).get('card-payments')).toEqual({ sandbox: false, old: {} });
  });
});

describe("a toil project's step settings, saved", () => {
  it('keep the sandbox in Toil UI and send everything else to toil as a person, then read it back', async () => {
    const toil = fakeToil();
    const { svc, kept } = service(toil);
    expect(await svc.save('card-payments', { sandbox: true })).toMatchObject({ sandbox: true });
    expect(toil.writes()).toEqual([]);
    expect(kept()).toEqual({ 'card-payments': { sandbox: true } });
    expect(await svc.save('card-payments', { instructions: '  Run npm test.  ' })).toMatchObject({ sandbox: true, instructions: 'Run npm test.', instructionsAt: '2026-12-15T09:00:00.000Z' });
    expect(await svc.save('card-payments', { refine: { guide: 'Ask about money.', withPlan: false } })).toMatchObject({ refine: { guide: 'Ask about money.', withPlan: false } });
    expect(await svc.save('card-payments', { planStorage: 'item' })).toMatchObject({ planStorage: 'item', storage: 'item' });
    expect(await svc.save('card-payments', { refineLabel: 'ask-owner' })).toMatchObject({ refineLabel: 'ask-owner' });
    expect(toil.writes().map((c) => c.input)).toEqual([
      { toilProject: 'card-payments', instructions: true, text: '  Run npm test.  ' },
      { toilProject: 'card-payments', refineGuide: true, text: 'Ask about money.', refineWithPlan: false },
      { toilProject: 'card-payments', planStorage: 'item' },
      { toilProject: 'card-payments', refineLabel: 'ask-owner' },
    ]);
    for (const c of toil.writes()) expect(c.options).toMatchObject({ caller: 'toil-ui', person: expect.any(Object) });
    expect(toil.steps()).toEqual({ planStorage: 'item', instructions: 'Run npm test.', instructionsAt: '2026-12-15T09:00:00.000Z', refine: { guide: 'Ask about money.', withPlan: false, label: 'ask-owner' } });
    // Back to the defaults: toil forgets each, and the label goes back as the default's own word, since toil can't remove one.
    expect(await svc.save('card-payments', { planStorage: null, instructions: null, refine: { guide: null, withPlan: true }, refineLabel: null })).toMatchObject({ planStorage: null, instructions: null, refine: DEFAULT_REFINE, refineLabel: 'to-refine', storage: 'repo' });
    expect(toil.writes().slice(4).map((c) => c.input)).toEqual([
      { toilProject: 'card-payments', instructions: true, clear: true, planStorage: 'default', refineWithPlan: true, refineLabel: 'to-refine' },
      { toilProject: 'card-payments', refineGuide: true, clear: true },
    ]);
  });

  it("show toil's own error and fix when toil refuses, and keep nothing a person typed in Toil UI", async () => {
    const refuse = fail('projects steps set', 'INVALID_INPUT', 'The project instructions hold something shaped like a credential, and a toil project never holds one.', 'Keep to how the project is installed, built, tested, linted and tried out, with no credential.');
    const toil = fakeToil({}, { refuse });
    const { svc, dataDir } = service(toil);
    await expect(svc.save('card-payments', { instructions: 'token=abc' })).rejects.toMatchObject({ message: refuse.ok ? '' : refuse.error.message, fix: refuse.ok ? '' : refuse.error.fix, status: 400 });
    expect(() => readFileSync(taskSettingsFile(dataDir), 'utf8')).toThrow();
  });

  it('refuse a change in the wrong form before toil sees it', async () => {
    const toil = fakeToil();
    const { svc } = service(toil);
    await expect(svc.save('card-payments', { sandbox: 'true' })).rejects.toThrow('sandbox is true or false.');
    await expect(svc.save('card-payments', { planStorage: 'cloud' })).rejects.toThrow(/where plans are kept/);
    await expect(svc.save('card-payments', { refine: { withPlan: 'no' } })).rejects.toThrow('withPlan is true or false.');
    await expect(svc.save('card-payments', { refineLabel: 7 })).rejects.toThrow('refineLabel is text, or null for the default.');
    await expect(svc.save('../etc', { sandbox: true })).rejects.toThrow(/isn't a Toil project's name/);
    expect(toil.writes()).toEqual([]);
  });

  it("drop an old setting from Toil UI's file once the person saves that setting through toil", async () => {
    const toil = fakeToil();
    const { svc, kept } = service(toil, { version: 1, projects: { 'card-payments': { sandbox: true, planStorage: 'private', refineLabel: 'needs-detail' } } });
    // Back to the default label: toil holds none, so nothing goes to toil, and the old one is dropped.
    expect(await svc.save('card-payments', { refineLabel: null })).toMatchObject({ refineLabel: null, waiting: { planStorage: 'private' } });
    expect(toil.writes()).toEqual([]);
    expect(kept()).toEqual({ 'card-payments': { sandbox: true, planStorage: 'private' } });
  });
});

describe('moving the settings to toil, on a press', () => {
  it('writes every waiting setting with projects steps set, then drops them from Toil UI, keeping the sandbox', async () => {
    const toil = fakeToil();
    const { svc, kept } = service(toil, { version: 1, projects: { 'card-payments': { sandbox: true, planStorage: 'item', instructions: 'Run make.', refine: { guide: 'Be brief.', withPlan: false }, refineLabel: 'needs-detail' } } });
    const before = await svc.read('card-payments');
    expect(toil.writes()).toEqual([]);
    expect(before.waiting).toEqual({ planStorage: 'item', instructions: 'Run make.', guide: 'Be brief.', withPlan: false, refineLabel: 'needs-detail' });
    const after = await svc.move('card-payments');
    expect(after).toMatchObject({ planStorage: 'item', instructions: 'Run make.', refine: { guide: 'Be brief.', withPlan: false }, refineLabel: 'needs-detail', sandbox: true });
    expect(after.waiting).toBeUndefined();
    expect(toil.writes().map((c) => c.input)).toEqual([
      { toilProject: 'card-payments', instructions: true, text: 'Run make.', planStorage: 'item', refineWithPlan: false, refineLabel: 'needs-detail' },
      { toilProject: 'card-payments', refineGuide: true, text: 'Be brief.' },
    ]);
    expect(kept()).toEqual({ 'card-payments': { sandbox: true } });
    // Nothing left to move: a second press sends nothing.
    await svc.move('card-payments');
    expect(toil.writes()).toHaveLength(2);
  });

  it("keeps what toil refused in Toil UI, and says toil's error", async () => {
    const toil = fakeToil({}, { refuse: fail('projects steps set', 'INVALID_INPUT', 'toil projects steps set changes only your own toil projects.', 'Copy it first with toil projects import card-payments.') });
    const { svc, kept } = service(toil, { version: 1, projects: { 'card-payments': { planStorage: 'item' } } });
    await expect(svc.move('card-payments')).rejects.toMatchObject({ message: 'toil projects steps set changes only your own toil projects.', fix: 'Copy it first with toil projects import card-payments.' });
    expect(kept()).toEqual({ 'card-payments': { planStorage: 'item' } });
  });
});

describe('the pure rules', () => {
  it("read a toil project's steps from projects show, past anything that isn't their shape", () => {
    expect(stepsOf(null)).toEqual({});
    expect(stepsOf({ toilProject: { steps: { planStorage: 'cloud', instructions: '  ', refine: { withPlan: 'no', label: 'x' } } } })).toEqual({ refine: { label: 'x' } });
  });

  it('take toil first, then the old value, then the default', () => {
    expect(waitingOf({ refine: { withPlan: true } }, { withPlan: false, planStorage: 'repo' })).toEqual({ planStorage: 'repo' });
    expect(taskFrom({}, { sandbox: false, old: {} }, 2)).toMatchObject({ planStorage: null, storage: 'item' });
  });

  it('send one text a call, the settings with the first', () => {
    expect(stepsCalls({}, false)).toEqual([]);
    expect(stepsCalls({ refineLabel: null }, false)).toEqual([{ input: {}, keys: ['refineLabel'] }]);
    expect(stepsCalls({ guide: 'x', withPlan: true }, false)).toEqual([{ input: { refineGuide: true, text: 'x', refineWithPlan: true }, keys: ['guide', 'withPlan'] }]);
  });

  it("give the sample's card-payments the instructions its toil project file holds, and the sandbox on", () => {
    expect(sampleTask('card-payments', 1)).toMatchObject({ instructions: SAMPLE_INSTRUCTIONS, instructionsAt: '2026-10-12T08:00:00.000Z', sandbox: true, storage: 'repo' });
    expect(sampleTask('settlement', 1)).toMatchObject({ instructions: null, sandbox: true });
  });
});
