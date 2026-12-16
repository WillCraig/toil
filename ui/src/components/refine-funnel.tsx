/**
 * The Ready check as a funnel: every item not started yet is checked against the team's rules, the ones that need
 * more detail are handed back to their owner with a label or refined with an AI agent, and what is ready is
 * started. Four steps, one line each, each with the actions its line needs and no more (principle 11): **Checked**
 * ("Find items to refine" while some aren't, the maintainer's call, 2026-12-15), **Needs more detail** ("Label to
 * refine" for every one of them, and "Refine with AI agent" for the ones picked in the list, else "Pick from the
 * list"), **Handed off** (the items carrying the refinement label, and "Remove the label" for the ones that read Ready
 * now) and **Ready** (Plan N).
 *
 * Picking is the list's own: a checkbox a row that needs more detail, and one bar for what the picked ones get,
 * "Label to refine" or "Refine with AI agent", which checks them against the rules first and interviews only the
 * ones that still need more detail. A label is written only on a press after a screen that shows
 * exactly what goes to which item (`LabelDialog`), through toil's write gate on the server (ui/server/labels.ts); the
 * sample shows the same screen and writes nothing. The label is a setting of the Toil project's, changed where it is
 * used: the Handed off step's menu, or the label screen's Change. Unknown is not zero: rules nobody has read are a
 * dash, and an item nobody judged is "not checked yet", never a pass. A conveyor belt with a quality gate, a
 * returns desk and a dispatch bay, staffed by whoever presses the buttons.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Checkbox, Dialog, Heading, Input, Label, Modal, ModalOverlay, TextField, Tooltip, TooltipTrigger } from 'react-aria-components';
import { useData } from '../data.ts';
import { noteApplied } from '../applied.ts';
import { commandLine } from '../proposal.ts';
import { AGENT_SETTINGS_HREF, shortKey, sourceLabel } from '../format.ts';
import { SAMPLE_CANNOT_WRITE } from '../classify-api.ts';
import { refineLabelOf, DEFAULT_REFINE_LABEL, labelPlan, labelProblem, MAX_LABEL_ITEMS, resultText, type LabelAction, type LabelResult } from '../model/refine-label.ts';
import { noteLabelled } from '../labelled.ts';
import { useAssignments } from '../assign/live.ts';
import { refineManyWith, NoAgentError } from '../assign/start.ts';
import { useCheckFirst } from '../assign/check-first.ts';
import { assignmentHref } from '../assign/views.tsx';
import type { BulkResult } from '../model/bulk-start.ts';
import { NavButton } from './nav-button.tsx';
import { SummaryChevron } from './disclosure.tsx';
import type { WorkItem } from '../toil.ts';
import { AgentMark } from './agent-mark.tsx';
import { CardMenu } from './card-menu.tsx';
import { CheckIcon } from './icons.tsx';
import { Help } from './help.tsx';
import { useShell } from './proposal.tsx';
import { Truncate } from './layout.tsx';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A label chosen where nothing can be saved (the sample), kept for the page's life so the screens still follow it. */
const unsaved = new Map<string, string>();

/**
 * The Toil project's refinement label, and how to change it: saved in the Toil project's step settings through toil
 * where the server can save them, else kept for this page only, and the screen says so.
 */
export function useRefineLabel(): { label: string; savable: boolean; save: (next: string) => Promise<void> } {
  const { toilProject, assignments: api } = useData();
  const { list, reload } = useAssignments(toilProject.name);
  const [, bump] = useState(0);
  const label = unsaved.get(toilProject.name) ?? refineLabelOf(list?.task);
  const savable = Boolean(api?.saveTask && !api.disabled);
  const save = async (next: string) => {
    if (savable) await api!.saveTask!(toilProject.name, { refineLabel: next === DEFAULT_REFINE_LABEL ? null : next });
    unsaved.set(toilProject.name, next);
    reload();
    bump((n) => n + 1);
  };
  return { label, savable, save };
}

/** A checkbox in the list's own style: the box, and its mark when picked. */
export function PickBox({ isSelected, onChange, label, isIndeterminate = false, ...rest }: { isSelected: boolean; onChange: (on: boolean) => void; label: string; isIndeterminate?: boolean } & Record<`data-${string}`, string>) {
  return (
    <Checkbox className="check pick-box" isSelected={isSelected} isIndeterminate={isIndeterminate} onChange={onChange} aria-label={label} {...rest}>
      <span className="box" aria-hidden="true">
        {isSelected ? <CheckIcon size={14} /> : isIndeterminate ? '–' : null}
      </span>
    </Checkbox>
  );
}

/** Changing the label: a field, what it is for, and Save; where nothing saves, the screen says so beside Save. */
export function LabelSettingDialog({ isOpen, onOpenChange }: { isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <ModalOverlay className="feedback-overlay" data-backdrop="" isDismissable isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal className="feedback-modal">
        <Dialog className="feedback-dialog" aria-labelledby="label-setting-title">{({ close }) => <LabelSettingBody close={close} />}</Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function LabelSettingBody({ close }: { close: () => void }) {
  const { label, savable, save } = useRefineLabel();
  const [text, setText] = useState(label);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const trimmed = text.trim();
  const problem = labelProblem(trimmed);
  const press = async () => {
    if (problem) return;
    setBusy(true);
    setFailed(null);
    try {
      await save(trimmed);
      close();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="assign-form label-setting"
      onSubmit={(e) => {
        e.preventDefault();
        void press();
      }}
      data-label-setting=""
    >
      <Heading slot="title" level={2} id="label-setting-title">
        The refinement label
      </Heading>
      <p className="note">An item that needs more detail gets this label in its tracker, so whoever owns it knows. It changes no label already written.</p>
      <TextField className="field-text" value={text} onChange={setText} isInvalid={Boolean(problem)} autoFocus>
        <Label>Label</Label>
        <Input spellCheck={false} autoComplete="off" data-label-input="" />
      </TextField>
      {problem && trimmed !== '' && (
        <p className="failure" role="alert">
          {problem}
        </p>
      )}
      {failed && (
        <p className="failure" role="alert">
          {failed}
        </p>
      )}
      <div className="assign-actions">
        <Button type="submit" className="btn btn--accent" isDisabled={Boolean(problem) || busy || trimmed === label} data-label-save="">
          {busy ? 'Saving…' : 'Save'}
        </Button>
        {trimmed !== DEFAULT_REFINE_LABEL && (
          <Button className="btn btn--quiet" onPress={() => setText(DEFAULT_REFINE_LABEL)}>
            Use {DEFAULT_REFINE_LABEL}
          </Button>
        )}
        <Button className="btn btn--quiet" onPress={close}>
          Cancel
        </Button>
      </div>
      {!savable && <p className="note">This is sample data, so the label is kept for this page only.</p>}
    </form>
  );
}

/**
 * What a label write does to each item, before anything is written: the item, its title and the change ("+ label",
 * "already labelled, left alone", or why it can't be made here), the commands one press in, and one button that writes
 * them all. Afterwards, what came of each, a refusal in toil's own words with its fix (principle 4).
 */
export function LabelDialog({ action, items, isOpen, onOpenChange, onDone }: { action: LabelAction; items: WorkItem[]; isOpen: boolean; onOpenChange: (open: boolean) => void; onDone?: (r: LabelResult) => void }) {
  return (
    <ModalOverlay className="feedback-overlay" data-backdrop="" isDismissable isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal className="feedback-modal">
        <Dialog className="feedback-dialog" aria-labelledby="label-title">{({ close }) => <LabelBody action={action} items={items} close={close} {...(onDone ? { onDone } : {})} />}</Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function LabelBody({ action, items, close, onDone }: { action: LabelAction; items: WorkItem[]; close: () => void; onDone?: (r: LabelResult) => void }) {
  const { toilProject, labels: api, preview } = useData();
  const { label } = useRefineLabel();
  const shell = useShell();
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LabelResult | { error: string } | null>(null);
  const plan = labelPlan(items, label, action, toilProject.name);
  const writes = plan.filter((s) => s.call);
  const add = action === 'add';
  const tooMany = writes.length > MAX_LABEL_ITEMS;
  // Why nothing can be written from here, in words: the sample, or a view with no server behind it.
  const cannot = api ? null : preview ? SAMPLE_CANNOT_WRITE : 'This view writes to no tracker, so it shows what would be written.';
  const press = async () => {
    if (!api) return;
    setBusy(true);
    try {
      const r = await api.apply(toilProject.name, { items: writes.map((s) => s.item.id), label, action });
      setResult(r);
      const changed = r.outcomes.filter((o) => o.state === 'changed').map((o) => o.id);
      if (changed.length) {
        noteLabelled(toilProject.name, changed, label, add);
        for (const id of changed) noteApplied(`label:${action}:${id}:${r.at}`, r.at);
      }
      onDone?.(r);
    } catch (e) {
      setResult({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const done = result && 'outcomes' in result ? result : null;
  const outcomeOf = (id: string) => done?.outcomes.find((o) => o.id === id) ?? null;
  const verb = add ? `Label ${count(writes.length, 'item')}` : `Take it off ${count(writes.length, 'item')}`;
  return (
    <div className="assign-form label-confirm" data-label-confirm={action}>
      <Heading slot="title" level={2} id="label-title">
        {add ? 'Label to refine' : 'Remove the label'}
      </Heading>
      <p className="label-confirm__what">
        {add ? 'Adds' : 'Takes'} <code className="label-chip">{label}</code> {add ? 'to' : 'off'} each item in its tracker
        {add ? ', so whoever owns it knows it needs more detail.' : ', since it reads Ready now.'}{' '}
        {add && !done && (
          <Button className="btn btn--quiet btn--sm" onPress={() => setChanging(true)} data-label-change="">
            Change<span className="sr-only"> the label</span>
          </Button>
        )}
        <Help topic="refine-label" />
      </p>
      <table className="apply__table label-confirm__table" data-label-plan="">
        <caption className="sr-only">What will be written to each item</caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Title</th>
            <th scope="col">{done ? 'Result' : 'Change'}</th>
          </tr>
        </thead>
        <tbody>
          {plan.map((s) => {
            const o = outcomeOf(s.item.id);
            return (
              <tr key={s.item.id} data-label-step={s.item.id} data-label-state={o?.state ?? (s.call ? 'write' : s.already ? 'already' : 'unavailable')}>
                <td className="key">
                  {sourceLabel(s.item.source.area)} {shortKey(s.item)}
                </td>
                <Truncate as="td" className="apply__title" title={s.item.title}>
                  {s.item.title}
                </Truncate>
                <td>
                  {o ? (
                    <span className={o.state === 'failed' || o.state === 'unavailable' ? 'failure' : undefined}>
                      {o.message}
                      {o.fix && <> {o.fix}</>}
                    </span>
                  ) : s.call ? (
                    `${add ? '+' : '−'} ${label}`
                  ) : s.already ? (
                    <span className="note">{add ? 'Labelled already, left alone' : 'Not labelled, left alone'}</span>
                  ) : (
                    <span className="note">{s.unavailable}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {(writes.length > 0 || plan.some((s) => s.line)) && (
        <details className="apply__command">
          <summary>{writes.length === 1 ? 'The command toil runs' : 'The commands toil runs'}</summary>
          <pre className="command">
            <code>
              {[...writes.map((s) => s.call!), ...plan.flatMap((s) => (s.line ? [s.line] : []))]
                .map((c) => commandLine(c, shell))
                .map((l) => l.line ?? l.reason)
                .join('\n')}
            </code>
          </pre>
        </details>
      )}
      {tooMany && <p className="failure">One press labels at most {MAX_LABEL_ITEMS} items. Pick fewer, then label the rest.</p>}
      {cannot && (
        <p className="note" role="note" data-sample-cannot-write="">
          {cannot}
        </p>
      )}
      {result && 'error' in result && (
        <p className="failure" role="alert">
          {result.error}
        </p>
      )}
      {done && (
        <p className={done.outcomes.some((o) => o.state === 'failed' || o.state === 'unavailable') ? 'failure' : 'note'} role="status" data-label-result="">
          {resultText(done)}
        </p>
      )}
      {!done && !cannot && writes.length > 0 && <p className="note">Nothing is written until you press {verb}. Your connection decides whether changes are allowed.</p>}
      <div className="assign-actions">
        {!done && (
          <Button className="btn btn--accent" onPress={press} isDisabled={busy || writes.length === 0 || tooMany || Boolean(cannot)} data-label-press="">
            {busy ? (add ? 'Labelling…' : 'Taking it off…') : verb}
          </Button>
        )}
        <Button className={done ? 'btn btn--accent' : 'btn btn--quiet'} onPress={close}>
          {done ? 'Done' : 'Cancel'}
        </Button>
      </div>
      <LabelSettingDialog isOpen={changing} onOpenChange={setChanging} />
    </div>
  );
}

/** One step of the funnel: its name, what it holds, at most one action, and what its last press came to, under it. */
export function FunnelStep({ step, name, children, action, help, below }: { step: string; name: string; children: ReactNode; action?: ReactNode; help?: ReactNode; below?: ReactNode }) {
  return (
    <li className="funnel__step" data-funnel-step={step}>
      <span className="funnel__name">
        {name}
        {help}
      </span>
      <span className="funnel__figure">{children}</span>
      {action ? <span className="funnel__action">{action}</span> : <span className="funnel__action" aria-hidden="true" />}
      {below ? <div className="funnel__below">{below}</div> : null}
    </li>
  );
}

/** The Handed off step's menu: the label, changed where it is used. */
export function LabelMenu() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <CardMenu name="the refinement label" items={[{ id: 'change-label', label: 'Change the label…' }]} onAction={() => setOpen(true)} />
      <LabelSettingDialog isOpen={open} onOpenChange={setOpen} />
    </>
  );
}

/** What a press for many items came to, as the Backlog shows it: a result, or why nothing could start at all. */
export type Said = BulkResult | { error: string; agent: boolean };

/** A press's error as a result to show: no AI agent to ask offers the way to choose one. */
export const saidOf = (e: unknown): Said => ({ error: e instanceof Error ? e.message : String(e), agent: e instanceof NoAgentError });

/**
 * What one press for many items came to, under the funnel, in the page's flow (never over the list or the picked
 * bar): one plain line, the action that fixes it beside it (Sync now, or Choose an AI agent), the items left alone
 * with Open it for each, and why each item that didn't start didn't, one press in, by key and title.
 */
export function BulkResultLine({ said }: { said: Said | null }) {
  const { toilProject, byId, sync } = useData();
  const box = useRef<HTMLDivElement>(null);
  // Brought into view once it arrives, since the press may have been made from the bar at the foot of a long list.
  useEffect(() => {
    if (said) box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [said]);
  if (!said) return null;
  const named = (id: string) => {
    const it = byId.get(id);
    return it ? (
      <>
        <span className="key">
          {sourceLabel(it.source.area)} {shortKey(it)}
        </span>{' '}
        {it.title}
      </>
    ) : (
      <span className="note">An item that is no longer in the Toil project</span>
    );
  };
  if ('error' in said) {
    return (
      <div className="bulk-result" ref={box} role="status" data-bulk-result="failed">
        <p className="bulk-result__line">
          <span className="failure">{said.error}</span>
          {said.agent && (
            <NavButton href={AGENT_SETTINGS_HREF} size="sm" data-choose-agent="">
              Choose an AI agent
            </NavButton>
          )}
        </p>
      </div>
    );
  }
  const one = said.skipped.length === 1 ? said.skipped[0]! : null;
  return (
    <div className="bulk-result" ref={box} role="status" data-bulk-result={said.tone}>
      <p className="bulk-result__line">
        <span className={said.tone === 'ok' ? 'note' : 'failure'}>{said.line}</span>
        {said.fix === 'sync' && sync && (
          <Button className="btn btn--sm" onPress={sync} data-bulk-sync="">
            Sync now
          </Button>
        )}
        {one && (
          <NavButton href={assignmentHref(toilProject.name, one.assignment)} size="sm" data-bulk-open={one.item}>
            Open it<span className="sr-only"> ({byId.get(one.item) ? shortKey(byId.get(one.item)!) : 'the item'}: {one.why})</span>
          </NavButton>
        )}
      </p>
      {said.skipped.length > 1 && (
        <ul className="plain bulk-result__items" aria-label="Left alone" data-bulk-skipped="">
          {said.skipped.map((s) => (
            <li key={s.item}>
              <span>
                {named(s.item)} <span className="note">· {s.why}</span>
              </span>
              <NavButton href={assignmentHref(toilProject.name, s.assignment)} size="sm" data-bulk-open={s.item}>
                Open it<span className="sr-only"> ({byId.get(s.item) ? shortKey(byId.get(s.item)!) : 'the item'})</span>
              </NavButton>
            </li>
          ))}
        </ul>
      )}
      {said.failed.length > 0 && (
        <details className="bulk-result__why" data-bulk-failed="">
          <summary>
            <SummaryChevron />
            {said.failed.length === 1 ? 'Why it didn\'t start' : `Why each of the ${said.failed.length} didn't start`}
          </summary>
          <ul className="plain bulk-result__items">
            {said.failed.map((f) => (
              <li key={f.item} data-bulk-failed-item={f.item}>
                <span>{named(f.item)}</span>
                <span className="note">{f.why}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * "Refine with AI agent" for the items a person picked: their check against the ticket rules in one pass, then a Refine
 * for each that still needs more detail, on the agent the Toil project starts on, which the queue runs as its limits
 * allow; each interview then waits under AI agents. What came of it is the Backlog's to show (`onSaid`), in the page's
 * flow. The Needs more detail line and the picked bar both press it, so it is one press wherever it is made.
 */
export function useRefinePicked(onSaid: (said: Said | null) => void, onClear: () => void): { refine: (items: readonly WorkItem[]) => Promise<void>; starting: boolean; offered: boolean; disabled: boolean } {
  const { toilProject, assignments: api } = useData();
  const check = useCheckFirst();
  const [starting, setStarting] = useState(false);
  const refine = async (items: readonly WorkItem[]) => {
    if (!api || api.disabled) return;
    setStarting(true);
    onSaid(null);
    try {
      const r = await refineManyWith(api, toilProject.name, check)(items.map((i) => i.id));
      onSaid(r);
      if (r.started.length || r.skipped.length || r.ready.length) onClear();
    } catch (e) {
      onSaid(saidOf(e));
    } finally {
      setStarting(false);
    }
  };
  return { refine, starting, offered: Boolean(api), disabled: starting || Boolean(api?.disabled) };
}

/** The button the picked items get, with the agent mark, from the Needs more detail line or the picked bar. */
export function RefinePickedButton({ picked, refining, accent = false }: { picked: readonly WorkItem[]; refining: ReturnType<typeof useRefinePicked>; accent?: boolean }) {
  if (!refining.offered) return null;
  return (
    <TooltipTrigger delay={300} closeDelay={150}>
      <Button className={accent ? 'btn btn--accent btn--sm' : 'btn btn--sm'} onPress={() => void refining.refine(picked)} isDisabled={refining.disabled || picked.length === 0} data-refine-many="">
        <AgentMark />
        {refining.starting ? 'Starting…' : 'Refine with AI agent'}
      </Button>
      <Tooltip className="help-tooltip" offset={6}>
        {`Checks the ${count(picked.length, 'picked item')} against the ticket rules first, in one pass. One that meets them is Ready, with nothing to ask; each of the others gets a Refine, which asks you up to five questions and rewrites it for you to apply.`}
      </Tooltip>
    </TooltipTrigger>
  );
}

/**
 * The bar for the items a person picked: how many, and the two things they can get, "Label to refine" and "Refine with
 * AI agent" (`refining`, the Backlog's one `useRefinePicked`, so the press is the same one the Needs more detail line
 * makes). What came of it is the Backlog's to show, in the page's flow, since this bar floats over the list.
 */
export function PickedBar({ picked, onClear, refining }: { picked: WorkItem[]; onClear: () => void; refining: ReturnType<typeof useRefinePicked> }) {
  // The items the label screen is about, kept as they were when it opened: the picks are cleared once they are labelled.
  const [labelling, setLabelling] = useState<WorkItem[] | null>(null);
  return (
    <div className="picked-bar" role="region" aria-label="Picked items" data-picked-bar="">
      {picked.length > 0 && (
        <div className="picked-bar__line">
          <span className="picked-bar__count" aria-live="polite">
            {count(picked.length, 'item')} picked
          </span>
          <span className="picked-bar__actions">
            <Button className="btn btn--sm" onPress={() => setLabelling(picked)} data-label-open="">
              Label to refine
            </Button>
            <RefinePickedButton picked={picked} refining={refining} accent />
            <Button className="btn btn--quiet btn--sm" onPress={onClear} data-picked-clear="">
              Clear
            </Button>
          </span>
        </div>
      )}
      <LabelDialog
        action="add"
        items={labelling ?? []}
        isOpen={labelling !== null}
        onOpenChange={(open) => !open && setLabelling(null)}
        onDone={(r) => {
          if (r.outcomes.some((o) => o.state === 'changed')) onClear();
        }}
      />
    </div>
  );
}
