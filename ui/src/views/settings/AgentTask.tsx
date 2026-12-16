/**
 * One toil project's agent settings (#697), on that toil project's settings page: how its items are refined
 * (RefineTask.tsx), where its plans are kept, whether an agent may build and test it in a sandbox at all, and the
 * project instructions an agent follows (how to build, test, lint and try the project out).
 *
 * All but the sandbox are the toil project's step settings (`steps`), saved through toil's own `projects steps set`, a
 * person's command, on a press, so a coding agent following toil's pages reads the same values. The sandbox is Toil
 * UI's own, since it governs only Toil UI's runs. None of it holds a secret, a host or `writes`. Two rules shape the
 * page (principle 2):
 *
 * - **The sandbox is a person's standing yes, off until they give it.** Turning it on lets Implement and Verify be
 *   started here; each run still asks on its own screen, so the switch is permission to be asked, not permission.
 * - **Instructions are only ever a person's.** An agent may draft them from the code, and the draft lands in the text
 *   box unsaved. Nothing reaches an agent as its instructions until a person has read it and pressed Save.
 *
 * A setting a person saved here before toil kept them is shown and used, with one notice and one press that moves
 * them all to toil; nothing moves without it. Where nothing can be saved (the sample), the controls show what is set
 * and say they are read only. The standing orders, kept in the one drawer of the cabinet that needs a signature to open.
 */

import { useCallback, useEffect, useState } from 'react';
import { Switch } from 'react-aria-components';
import { AgentMark } from '../../components/agent-mark.tsx';
import { Help } from '../../components/help.tsx';
import { NavButton } from '../../components/nav-button.tsx';
import { AGENT_SETTINGS_HREF, dateTime } from '../../format.ts';
import { usePlain } from '../../plain-words.ts';
import { MAX_PROJECT_INSTRUCTIONS, PLAN_STORAGES, PLAN_STORAGE_INFO, SANDBOX_CONSENT, defaultPlanStorage, modeInfo, type AssignAdapter, type AssignmentList, type AssignmentsApi, type PlanStorage, type TaskSettings } from '../../assign/model.ts';
import { waitingWords } from '../../assign/steps.ts';
import { listed } from '../../rules.ts';
import { AreaField, ChoiceRadios, OutcomeLine, SelectField, failedOutcome, type Outcome } from './parts.tsx';
import { RefineTask } from './RefineTask.tsx';
import type { ConfigApi } from '../../config.ts';

/** The sandbox, in short: what the consent screen says in full before each run. */
const SANDBOX_SHORT = ['It runs commands on this computer.', 'It can change files only in the task\'s own folder.', 'It can use the network.'];

type Read = { state: 'reading' } | { state: 'read'; list: AssignmentList } | { state: 'failed'; message: string };

export function AgentTaskSettings({ assignments: api, toilProject, titleId, config = null }: { assignments: AssignmentsApi | null; toilProject: string; titleId: string; /** toil's config commands, for the ticket rules Refine's settings name. */ config?: ConfigApi | null }) {
  const [read, setRead] = useState<Read>({ state: 'reading' });
  const load = useCallback(() => {
    if (!api || api.disabled) return;
    api.list(toilProject).then(
      (list) => setRead({ state: 'read', list }),
      (e: unknown) => setRead({ state: 'failed', message: e instanceof Error ? e.message : String(e) }),
    );
  }, [api, toilProject]);
  useEffect(load, [load]);

  const head = (
    <div className="edit-head">
      <h3 id={titleId} tabIndex={-1}>
        AI agents on {toilProject}
      </h3>
      <Help topic="agent-steps" />
    </div>
  );
  if (!api || api.disabled) {
    return (
      <div className="change agent-task">
        {head}
        <p className="note">{api?.disabled ?? "This Toil UI sends nothing to an agent, so there is nothing to set here."}</p>
      </div>
    );
  }
  if (read.state === 'reading') {
    return (
      <div className="change agent-task">
        {head}
        <p className="note">Reading what is set…</p>
      </div>
    );
  }
  if (read.state === 'failed') {
    return (
      <div className="change agent-task">
        {head}
        <p className="failure" role="alert">
          Toil UI couldn't read {toilProject}'s agent settings: {read.message}
        </p>
      </div>
    );
  }
  const task = read.list.task;
  if (!task && read.list.taskProblem) {
    return (
      <div className="change agent-task">
        {head}
        <p className="failure" role="alert" data-agent-task-problem="">
          Toil UI couldn't read {toilProject}'s agent settings: {read.list.taskProblem}
        </p>
      </div>
    );
  }
  if (!task) {
    return (
      <div className="change agent-task">
        {head}
        <p className="note">
          <span aria-label="not read yet">–</span> This Toil UI doesn't report what it keeps for {toilProject}'s agent work, so nothing is shown rather than guessed.
        </p>
      </div>
    );
  }
  return <Loaded api={api} toilProject={toilProject} list={read.list} task={task} head={head} onSaved={load} config={config} />;
}

function Loaded({ api, toilProject, list, task, head, onSaved, config }: { api: AssignmentsApi; toilProject: string; list: AssignmentList; task: TaskSettings & { storage: PlanStorage }; head: React.ReactNode; onSaved: () => void; config: ConfigApi | null }) {
  const canSave = Boolean(api.saveTask);
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ part: string; outcome: Outcome } | null>(null);
  const [storage, setStorage] = useState<PlanStorage>(task.planStorage ?? task.storage);
  const [sandbox, setSandbox] = useState(task.sandbox);
  const [text, setText] = useState(task.instructions ?? '');
  const [saved, setSaved] = useState(task.instructions ?? '');
  const [savedAt, setSavedAt] = useState(task.instructionsAt);
  const [draft, setDraft] = useState<{ from: string[] } | null>(null);
  // A draft replaces the whole box, so with words in it nobody saved, the first press only asks and the second one drafts.
  const [replacing, setReplacing] = useState(false);
  const usable = list.adapters.filter((a) => !a.problem);
  const [adapter, setAdapter] = useState<AssignAdapter | ''>(usable.find((a) => a.name === list.preferred)?.name ?? (usable.length === 1 ? usable[0]!.name : ''));
  const fallback = defaultPlanStorage(list.repos.length);
  const plain = usePlain();
  const steps = `${modeInfo('implement', plain.on).label} and ${modeInfo('verify', plain.on).label}`;

  const save = async (part: string, change: Partial<TaskSettings>, done: string, undo?: () => void): Promise<TaskSettings | null> => {
    if (!api.saveTask) return null;
    setBusy(part);
    setOutcome(null);
    try {
      const after = await api.saveTask(toilProject, change);
      setOutcome({ part, outcome: { ok: true, message: done, warnings: [] } });
      onSaved();
      return after;
    } catch (e) {
      undo?.();
      setOutcome({ part, outcome: failedOutcome(e) });
      return null;
    } finally {
      setBusy(null);
    }
  };
  const said = (part: string) => <OutcomeLine outcome={outcome?.part === part ? outcome.outcome : null} />;
  // Settings saved in Toil UI before toil kept them: shown and used, and moved into the Toil project only on this press.
  const waiting = task.waiting ? waitingWords(task.waiting) : [];
  const move = async () => {
    if (!api.moveTask) return;
    setBusy('move');
    setOutcome(null);
    try {
      await api.moveTask(toilProject);
      setOutcome({ part: 'move', outcome: { ok: true, message: `Moved. ${toilProject} keeps these settings now, and toil's pages read them too.`, warnings: [] } });
      onSaved();
    } catch (e) {
      setOutcome({ part: 'move', outcome: failedOutcome(e) });
    } finally {
      setBusy(null);
    }
  };
  const over = text.length > MAX_PROJECT_INSTRUCTIONS;
  const changed = text !== saved;

  // What a draft would overwrite: text a person typed and hasn't saved. An unedited draft is the agent's own, and saved text is still saved.
  const unsaved = changed && text.trim() !== '' && !draft;
  const writeDraft = async () => {
    if (!api.draftInstructions || !adapter) return;
    if (unsaved && !replacing) return setReplacing(true);
    setReplacing(false);
    setBusy('draft');
    setOutcome(null);
    try {
      const d = await api.draftInstructions(toilProject, adapter);
      setText(d.text);
      setDraft({ from: d.from });
    } catch (e) {
      setOutcome({ part: 'instructions', outcome: failedOutcome(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="change agent-task" data-agent-task="">
      {head}
      {!canSave && (
        <p className="config-off" data-agent-task-off="">
          <strong>Read only here.</strong> This Toil UI can't save a Toil project's agent settings (sample data never can), so these show what is set.
        </p>
      )}

      {canSave && api.moveTask && waiting.length > 0 && (
        <div className="assign-warn" role="status" data-steps-waiting="">
          <p>
            <strong>Toil UI still keeps {listed(waiting)} for {toilProject}.</strong> Agents here use them. Move them to toil so the Toil project keeps them, and a coding agent following toil's pages reads them too.
          </p>
          <div className="change-actions">
            <button type="button" className="btn" disabled={busy !== null} onClick={() => void move()} data-steps-move="">
              {busy === 'move' ? 'Moving…' : 'Move these settings to toil'}
            </button>
          </div>
        </div>
      )}
      {said('move')}

      <RefineTask
        toilProject={toilProject}
        task={task}
        config={config}
        canSave={canSave}
        busy={busy === 'refine'}
        outcome={outcome?.part === 'refine' ? outcome.outcome : null}
        onSave={(next) => save('refine', { refine: next }, `Saved. Refine on ${toilProject} works this way from its next run.`)}
      />

      <section className="agent-task__part" aria-labelledby="agent-task-plans">
        <div className="edit-head">
          <h4 id="agent-task-plans">Plans</h4>
        </div>
        <ChoiceRadios
          label="Where plans are kept"
          field="plan-storage"
          selected={storage}
          options={PLAN_STORAGES.map((s) => ({ key: s, label: `${PLAN_STORAGE_INFO[s].label}${s === fallback ? ' (the default here)' : ''}`, note: PLAN_STORAGE_INFO[s].does }))}
          onChange={(key) => {
            if (!canSave || busy) return;
            const before = storage;
            setStorage(key as PlanStorage);
            void save('storage', { planStorage: key as PlanStorage }, `Plans for ${toilProject} are now kept ${PLAN_STORAGE_INFO[key as PlanStorage].label.toLowerCase()}.`, () => setStorage(before));
          }}
          hint={task.planStorage === null ? `Nobody has picked yet, so ${toilProject} uses the default: ${PLAN_STORAGE_INFO[fallback].label.toLowerCase()}, since it has ${list.repos.length === 1 ? 'one repository' : list.repos.length === 0 ? 'no repository Toil UI can copy' : `${list.repos.length} repositories`}.` : undefined}
        />
        {said('storage')}
      </section>

      <section className="agent-task__part" aria-labelledby="agent-task-sandbox">
        <div className="edit-head">
          <h4 id="agent-task-sandbox">Building and testing</h4>
          <Help topic="sandbox" />
        </div>
        <Switch
          className="toggle"
          isSelected={sandbox}
          isDisabled={!canSave || busy !== null}
          onChange={(on) => {
            setSandbox(on);
            void save('sandbox', { sandbox: on }, on ? `An agent may now be started on ${steps} in ${toilProject}. Each run still asks first.` : `${steps} are off for ${toilProject}.`, () => setSandbox(!on));
          }}
          data-sandbox-switch=""
        >
          <span className="toggle__track" aria-hidden="true">
            <span className="toggle__thumb" />
          </span>
          Let an agent build and test in a sandbox
          <span className="note toggle__state">{sandbox ? 'On' : 'Off'}</span>
        </Switch>
        <ul className="plain agent-task__sandbox" title={SANDBOX_CONSENT.join(' ')}>
          {SANDBOX_SHORT.map((line) => (
            <li key={line} className="note">
              {line}
            </li>
          ))}
        </ul>
        {said('sandbox')}
      </section>

      <section className="agent-task__part" aria-labelledby="agent-task-instructions">
        <div className="edit-head">
          <h4 id="agent-task-instructions">Project instructions</h4>
          <Help topic="project-instructions" />
        </div>
        <p className="explain">Agents in Toil UI and coding agents following toil's pages follow what is saved here; a draft counts only once you save it.</p>
        <AreaField
          label="Instructions"
          value={text}
          onChange={(v) => canSave && (setText(v), setDraft(null), setReplacing(false))}
          rows={10}
          // The box is the draft's to fill while it is being written: a word typed meanwhile would be overwritten when it lands.
          disabled={busy === 'draft'}
          hint={`${text.length.toLocaleString('en')} of ${MAX_PROJECT_INSTRUCTIONS.toLocaleString('en')} characters.${savedAt && !changed ? ` Saved ${dateTime(savedAt)}.` : saved || changed ? '' : ' None saved yet.'}`}
        />
        {draft && (
          <div className="assign-warn" data-draft-note="" role="status">
            <p>
              <strong>This draft isn't saved.</strong> An AI agent wrote it from the code; read it, fix what is wrong, then save it.
            </p>
            {draft.from.length > 0 && (
              <p className="note any-break">
                Written from: {draft.from.join(', ')}
              </p>
            )}
          </div>
        )}
        {over && (
          <p className="failure" role="alert">
            That is {(text.length - MAX_PROJECT_INSTRUCTIONS).toLocaleString('en')} characters over the {MAX_PROJECT_INSTRUCTIONS.toLocaleString('en')} a Toil project keeps. Shorten it to save.
          </p>
        )}
        {api.draftInstructions && usable.length > 1 && (
          <SelectField label="Which AI agent drafts" value={adapter} onChange={(v) => setAdapter(v as AssignAdapter | '')} options={[...(adapter ? [] : [{ value: '', label: 'Choose one' }]), ...usable.map((a) => ({ value: a.name, label: a.label }))]} />
        )}
        <div className="change-actions">
          <button
            type="button"
            className="btn btn--accent"
            disabled={!canSave || busy !== null || over || !changed}
            onClick={async () => {
              const after = await save('instructions', { instructions: text.trim() ? text : null }, text.trim() ? `Saved. Agents working on ${toilProject} follow these from their next run.` : `Cleared. ${toilProject} has no project instructions.`);
              if (!after) return;
              setSaved(after.instructions ?? '');
              setText(after.instructions ?? '');
              setSavedAt(after.instructionsAt);
              setDraft(null);
            }}
            data-save-instructions=""
          >
            {busy === 'instructions' ? 'Saving…' : 'Save instructions'}
          </button>
          {api.draftInstructions && (
            <button type="button" className="btn" disabled={busy !== null || !adapter} onClick={() => void writeDraft()} title="An AI agent reads the Toil project's code (its README, package files and scripts) and writes a first draft into the box. Nothing is saved until you press Save." data-draft-instructions="">
              <AgentMark />
              {busy === 'draft' ? 'Drafting…' : replacing ? 'Replace what you typed' : 'Draft with AI agent'}
            </button>
          )}
          {replacing && (
            <span className="note" role="status" data-draft-replace="">
              A draft replaces what you typed and haven't saved. Press again to replace it, or save first.
            </span>
          )}
          {api.draftInstructions && usable.length === 0 && (
            <span className="note">
              No AI agent is set up on this computer yet.{' '}
              <NavButton href={AGENT_SETTINGS_HREF} size="sm">
                Set up an AI agent
              </NavButton>
            </span>
          )}
        </div>
        {said('instructions')}
      </section>
    </div>
  );
}
