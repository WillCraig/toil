/**
 * Assigning work to an agent, in the views (#293): the Assign dialog, the
 * Agents sidebar's parts (./sidebar.tsx) with the tracker's inbox, the item page's
 * list, and each agent's assignments on the People view. One assignment opens
 * in the board's drawer (./drawer.tsx, #697), which has its own address
 * (`?agent=<id>`). Every one of them reads the same AssignmentsApi from the
 * toil project's data, and none of them can write to a tracker: Apply, in the
 * drawer, asks the server to run a proposal it already holds. The in-tray,
 * the out-tray, and a third tray marked "pending signature".
 */

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Dialog, DialogTrigger, Heading, Input, Label, Modal, ModalOverlay, Radio, RadioGroup, TextField } from 'react-aria-components';
import { NavButton } from '../components/nav-button.tsx';
import { Cited, ItemLink } from '../components/items.tsx';
import { Card, CardGrid, Cluster, Path, Stack } from '../components/layout.tsx';
import { useData } from '../data.ts';
import { agentHref, boardHref, shortKey, sourceLabel, toilProjectEditHref, toilProjectHref } from '../format.ts';
import { splitHash } from '../address.ts';
import { Empty, EmptyLink } from '../components/empty.tsx';
import { Help, InfoTip } from '../components/help.tsx';
import { DisclosureBody, SummaryChevron } from '../components/disclosure.tsx';
import { ADAPTER_LABEL, addUp, usageParts } from '../model-usage.ts';
import type { PersonEntry } from '../model/people.ts';
import type { WorkItem } from '../toil.ts';
import { ADAPTER_NAME, MODES, SANDBOX_CONSENT, allApplied, branchIsExact, branchName, STATE_LABEL, modeInfo, renewRefusal, runMs, runText, worksInCode, type AssignAdapter, type Assignment, type AssignmentList, type AssignMode, type Finding } from './model.ts';
import { firstSentence, stepLabel } from './card.ts';
import { useAssignments } from './live.ts';
import { useChatScope } from '../components/ask.tsx';
import { StaleChip, StaleNote } from '../components/stale.tsx';
import { usePlain } from '../plain-words.ts';
import './assign.css';
import { homeShort } from '../home-path.ts';
import { AgentMark } from '../components/agent-mark.tsx';

/**
 * Where one agent's work opens (#697): its drawer, over the page the person is on when that is one of the toil project's
 * own pages, else over its board. The drawer took the assignment page's place, so every way in (a card, the Agents panel,
 * a notice, the People view) leads here, and the page behind stays where it was.
 */
export function assignmentHref(toilProject: string, id: string): string {
  const here = typeof window === 'undefined' ? '' : window.location.hash;
  const home = toilProjectHref(toilProject);
  const { path } = splitHash(here);
  // A job's page reads its own query and takes no drawer, so from there the board is the page behind.
  const mine = (path === home || path.startsWith(`${home}/`)) && !path.startsWith(`${home}/job/`);
  return agentHref(mine ? here : boardHref(toilProject), id);
}

export { useAssignments, POLL_MS } from './live.ts';

/** The state as a chip, worded and coloured by state; a finished assignment whose every proposal was applied says Applied. */
export function StateChip({ a }: { a: Pick<Assignment, 'state' | 'waiting'> & Partial<Pick<Assignment, 'proposals'>> }) {
  if (allApplied(a)) return <span className="assign-state assign-state--done assign-state--applied">Applied</span>;
  const words = a.state === 'queued' && a.waiting === 'start' ? 'Queued, waiting for Start' : STATE_LABEL[a.state];
  return <span className={`assign-state assign-state--${a.state}`}>{words}</span>;
}

/** What a run used, in a few words, from the meter's own adding-up. */
export function usageText(a: Pick<Assignment, 'usage'>): string {
  if (!a.usage) return 'usage not reported yet';
  if (!a.usage.records.length) return `${ADAPTER_LABEL[a.usage.adapter]} reported no usage`;
  const parts = usageParts(addUp(a.usage.records), a.usage.adapter).slice(0, 2);
  return `${a.usage.sample ? 'sample figures: ' : ''}${parts.join(', ')}`;
}

/** One assignment on its item's page: state, step, adapter and run time; the usage is in its drawer's Run details. */
export function AssignmentCard({ a, now }: { a: Assignment; now: string }) {
  const plain = usePlain();
  const pending = a.proposals.filter((p) => p.status === 'pending').length;
  return (
    <Card className="assign-card">
      <Stack gap="xs">
        <Cluster className="assign-card__top">
          <StateChip a={a} />
          <span className="assign-mode">{a.rules?.length ? 'Fix with AI agent' : stepLabel(a, plain.on)}</span>
        </Cluster>
        {/* The card sits on its item's page, so it doesn't name the item again; what the run used is on its Run details (#657). */}
        <p className="note">
          {a.adapter ? ADAPTER_NAME[a.adapter] : 'No AI agent chosen yet'} · {runText(a.ranMs ?? runMs(a, now))}
        </p>
        {a.state === 'needs-you' && (
          <p className="assign-needs">
            {[pending ? `${pending} ${pending === 1 ? 'proposal' : 'proposals'} to review` : '', a.questions.length ? `${a.questions.length} ${a.questions.length === 1 ? 'question' : 'questions'}` : '', a.stop?.reason === 'injection' ? 'stopped on a possible injection' : ''].filter(Boolean).join(', ')}
          </p>
        )}
        {a.stop && a.state === 'failed' && <p className="assign-stop">{a.stop.message}</p>}
        {a.stale && <StaleNote stale={a.stale} />}
        {a.renewedBy && (
          <p className="note">
            Renewed as a fresh run.{' '}
            <NavButton href={assignmentHref(a.toilProject, a.renewedBy)} kind="quiet" size="sm">
              Open it
            </NavButton>
          </p>
        )}
        <p>
          <NavButton href={assignmentHref(a.toilProject, a.id)} size="sm" data-agent-open={a.id}>
            Open its work<span className="sr-only"> on {a.itemTitle}</span>
          </NavButton>
        </p>
      </Stack>
    </Card>
  );
}

/** The findings of one step on one item, read when the form shows that step: null while reading, and `error` when the check itself failed. */
function useFindings(item: string, mode: AssignMode, repo: string | null, start: Assignment | undefined): { findings: Finding[] | null; error: string | null; checked: boolean; /** Reads them again: after a Clone, the finding that asked for it should be gone. */ again: () => void } {
  const { assignments: api, toilProject } = useData();
  const [state, setState] = useState<{ key: string; findings: Finding[] | null; error: string | null }>({ key: '', findings: null, error: null });
  const [turn, setTurn] = useState(0);
  const again = () => setTurn((n) => n + 1);
  const key = `${item}|${mode}|${repo ?? ''}`;
  const check = api?.findings;
  useEffect(() => {
    if (!check) return;
    let live = true;
    setState({ key, findings: null, error: null });
    // The run being started is named, so the check doesn't count it as another agent on its own item.
    check({ toilProject: toilProject.name, item, mode, ...(repo ? { repo } : {}) }, start?.id).then(
      (findings) => live && setState({ key, findings, error: null }),
      (e: unknown) => live && setState({ key, findings: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
    // `check` is the API's own method: it changes only when the API does.
  }, [check, toilProject.name, item, mode, repo, key, turn, start?.id]);
  if (!check) return { findings: [], error: null, checked: false, again };
  const mine = state.key === key ? state : { findings: null, error: null };
  return { findings: mine.findings, error: mine.error, checked: mine.findings !== null, again };
}

/** The Clone a `no-clone` finding offers (#692): which repository is being cloned now, and the press itself, absent where this Toil UI can't clone (the site's preview). */
export interface CloneOffer {
  busy: string | null;
  run?: ((repo: string, url: string) => void) | undefined;
}

/** What Toil UI found before the start (#697): what stops the run first, each with what settles it. */
export function Findings({ findings, onPlanFirst, clone }: { findings: readonly Finding[]; onPlanFirst?: (() => void) | undefined; /** Given before a start, where a missing copy can be cloned on a press. */ clone?: CloneOffer | undefined }) {
  const ordered = [...findings].sort((a, b) => Number(b.level === 'stop') - Number(a.level === 'stop'));
  return (
    <ul className="assign-findings" data-findings="">
      {ordered.map((f, i) => (
        <li key={i} className={`assign-finding assign-finding--${f.level}`} data-finding={f.kind} data-level={f.level}>
          <p>
            {f.level === 'stop' && <strong>This has to be settled first. </strong>}
            <Cited text={f.text} />
          </p>
          {f.fix && <p className="note">{f.fix}</p>}
          {/* The address is what the person approves, so it is on screen before the press that copies from it (principle 9). No agent mark: Clone starts no agent. */}
          {f.clone && clone && (
            <p className="note any-break" data-clone-from={f.clone.repo}>
              {f.clone.url}{' '}
              {clone.run && (
                <Button className="btn btn--small" onPress={() => clone.run!(f.clone!.repo, f.clone!.url)} isDisabled={clone.busy !== null} data-clone={f.clone.repo}>
                  {clone.busy === f.clone.repo ? 'Cloning…' : `Clone ${f.clone.repo}`}
                </Button>
              )}
            </p>
          )}
          {f.kind === 'no-plan' && onPlanFirst && (
            <p>
              <Button className="btn btn--sm" onPress={onPlanFirst} data-plan-first="">
                Plan first
              </Button>
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Where a task's own folder is, when an earlier step on the same item already made it; null before it exists. */
function folderOf(list: AssignmentList, item: string, repo: string | null, start: Assignment | undefined): string | null {
  if (start?.worktree?.folder) return start.worktree.folder;
  const before = list.assignments.find((a) => a.item === item && (!repo || a.repo === repo) && (a.worktree?.folder || a.branch?.folder));
  return before?.worktree?.folder ?? before?.branch?.folder ?? null;
}

/** The branch an earlier step on the same item already works on; null before there is one. */
function branchOf(list: AssignmentList, item: string, repo: string | null, start: Assignment | undefined): string | null {
  if (start?.worktree?.branch) return start.worktree.branch;
  const before = list.assignments.find((a) => a.item === item && (!repo || a.repo === repo) && (a.worktree?.branch || a.branch?.name));
  return before?.worktree?.branch ?? before?.branch?.name ?? null;
}

/**
 * The Assign dialog's form (#293, #697): the agent, the step (Plan, Implement, Verify, or Investigate), and for a step
 * that works in the code, the repository. Before anything starts it shows what Toil UI found (a blocker, another agent
 * nearby, no plan), what stops the run first. Implement and Verify run the project's own commands, so their Start is a
 * second screen: what the agent can and can't reach, word for word what the server records the yes against, and the one
 * button that gives it. With `start`, it starts an assignment the tracker queued, whose item and step are fixed.
 */
export function AssignForm({ item, list, start, mode: first, repo: firstRepo, close, onDone }: { item: Pick<WorkItem, 'id' | 'title'>; list: AssignmentList; start?: Assignment; /** The step the form opens on ("Build it" after a plan). */ mode?: AssignMode | undefined; /** The repository the form opens on, where the list has it: the one the step before worked in. */ repo?: string | null | undefined; close: () => void; onDone: (a: Assignment) => void }) {
  const { assignments: api, toilProject, byId, classification } = useData();
  const plain = usePlain();
  const usable = list.adapters.filter((a) => !a.problem);
  const [adapter, setAdapter] = useState<AssignAdapter | null>(start?.adapter ?? usable.find((a) => a.name === list.preferred)?.name ?? null);
  const [mode, setMode] = useState<AssignMode>(start?.mode ?? first ?? 'plan');
  const [repo, setRepo] = useState<string | null>(start?.repo ?? (firstRepo && list.repos.some((r) => r.name === firstRepo) ? firstRepo : null) ?? list.repos[0]?.name ?? null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const code = worksInCode(mode);
  const info = modeInfo(mode, plain.on);
  const choice = list.adapters.find((a) => a.name === adapter);
  const { findings, error: findingsError, checked, again } = useFindings(item.id, mode, code ? repo : null, start);
  // Clone, from a finding that offers it: the same call the Classify view's offer makes, then the findings are read again.
  const [cloning, setCloning] = useState<string | null>(null);
  const [cloneSaid, setCloneSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState<readonly string[]>([]);
  const cloner = classification?.api;
  const cloneRepo = async (name: string, url: string) => {
    if (!cloner?.cloneRepo) return;
    setCloning(name);
    setCloneSaid(null);
    try {
      await cloner.cloneRepo(toilProject.name, name, url);
      setCloneSaid({ ok: true, text: `Cloned ${name}.` });
      setCopied((c) => [...c, name]);
      again();
      void classification?.reload().catch(() => undefined);
    } catch (e) {
      setCloneSaid({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setCloning(null);
    }
  };
  const clone: CloneOffer = { busy: cloning, ...(cloner?.cloneRepo ? { run: (name, url) => void cloneRepo(name, url) } : {}) };
  // A person turned the sandbox on for this toil project, or didn't: the list says which; an older server says it as a finding.
  const sandboxOff = code && (list.task ? !list.task.sandbox : Boolean(findings?.some((f) => f.kind === 'sandbox-off')));
  const shown = findings?.filter((f) => !(sandboxOff && f.kind === 'sandbox-off')) ?? [];
  const stopped = shown.some((f) => f.level === 'stop');
  const codeOff = code ? (choice?.implement ?? (list.repos.length ? null : `${toilProject.name} lists no repository Toil UI can copy, so there is no code to work in. Add one under Settings, Toil projects.`)) : null;
  const waiting = Boolean(api?.findings) && !checked && !findingsError;
  const canSend = Boolean(api && !api.disabled && adapter !== null && !choice?.problem && !codeOff && !sandboxOff && !stopped && !waiting && !busy && (!code || repo !== null));
  const whole = byId.get(item.id);
  const folder = folderOf(list, item.id, code ? repo : null, start);
  const branch = branchOf(list, item.id, code ? repo : null, start);
  // The consent screen takes the form's place, so focus goes to its heading: a keyboard or a screen reader lands on what changed, not on a button that is gone.
  const consentTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (asking) consentTitle.current?.focus();
  }, [asking]);

  const send = async () => {
    if (!canSend || !api || !adapter) return;
    setBusy(true);
    setProblem(null);
    try {
      const a = start
        ? await api.start(start.id, adapter, code ? true : undefined, code && repo ? repo : undefined)
        : await api.assign({ toilProject: toilProject.name, item: item.id, mode, adapter, ...(code && repo ? { repo } : {}), ...(code ? { consent: true } : {}) });
      onDone(a);
      close();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    // A step that runs commands starts only from the screen that says what it can reach.
    if (code && !asking) return setAsking(true);
    void send();
  };

  if (asking && code) {
    return (
      <form className="assign-form" onSubmit={submit} noValidate data-consent="">
        <Heading slot="title" level={2} id="assign-title" ref={consentTitle} tabIndex={-1}>
          Before {choice?.label ?? 'the agent'} starts
        </Heading>
        <p className="note">
          {info.label}: <ItemLink id={item.id} /> {item.title}
        </p>
        <ul className="assign-consent" aria-label="What the agent can and cannot reach">
          {SANDBOX_CONSENT.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <dl className="fix-rule" data-consent-where="">
          <dt>Folder</dt>
          <dd className="any-break">{folder ? <Path value={folder} what="folder" /> : `A copy of ${repo} of its own, which Toil UI makes in its data folder when the run starts. Its drawer then shows where, under Run details.`}</dd>
          <dt>Branch</dt>
          <dd className="any-break">{branch ? <code>{branch}</code> : whole ? <><code>{branchName(whole)}</code>{branchIsExact(whole) ? '' : ', with a short mark of its own on the end'}</> : 'toil/, then the item\'s key'}</dd>
        </dl>
        <p className="note">This yes is for this run only. Committing and pushing what it builds each wait for a press of their own.</p>
        {problem && (
          <p role="alert" className="failure">
            {problem}
          </p>
        )}
        <div className="assign-actions">
          <Button type="submit" className="btn btn--accent" isDisabled={!canSend} data-consent-start="">
            <AgentMark />
            {busy ? 'Starting…' : 'Start in the sandbox'}
          </Button>
          <Button className="btn" onPress={() => setAsking(false)} isDisabled={busy}>
            Back
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form className="assign-form" onSubmit={submit} noValidate>
      <Heading slot="title" level={2} id="assign-title">
        {start ? 'Start the agent' : 'Send to agent'}
      </Heading>
      <p className="note">
        <ItemLink id={item.id} /> {item.title}
      </p>
      {start ? (
        <p>
          {plain.pw('Step', 'What it does')}: <strong>{info.label}</strong>, as the tracker asked ({start.trigger}). {info.does}
        </p>
      ) : (
        <RadioGroup className="agent-adapters" value={mode} onChange={(v) => setMode(v as AssignMode)}>
          <div className="edit-head">
            <Label className="agent-label">{plain.pw('Step', 'What should it do?')}</Label>
            <Help topic="agent-steps" />
          </div>
          {MODES.map((m) => (
            <Radio key={m} value={m} className="agent-choice">
              <strong>{modeInfo(m, plain.on).label}</strong>
              {/* One sentence a step; the chosen one says the rest, so four steps don't push what was found off the screen. */}
              <span className="note">{m === mode ? `${modeInfo(m, plain.on).does} ${modeInfo(m, plain.on).changes}` : firstSentence(modeInfo(m, plain.on).does)}</span>
            </Radio>
          ))}
        </RadioGroup>
      )}
      <RadioGroup className="agent-adapters" value={adapter ?? ''} onChange={(v) => setAdapter(v as AssignAdapter)}>
        <Label>{plain.pw('Adapter', 'Which AI agent')}</Label>
        {list.adapters.map((a) => (
          // An agent that can't run this step can't be chosen for it, and says so in a line (#697), with the server's own reason on hover, as for one not installed: the machine's setup, a quiet note with the detail in Settings.
          <Radio key={a.name} value={a.name} className="agent-choice" isDisabled={a.problem !== null || (code && a.implement !== null)}>
            <strong>{a.label}</strong>
            <span className={a.problem || (code && a.implement) ? 'agent-missing' : 'note'} title={a.problem ?? (code && a.implement ? a.implement : undefined)}>
              {a.problem ? 'Not set up on this computer yet (Settings, AI agent).' : code && a.implement ? "Can't implement or verify on this computer yet." : a.implement ? 'Plan and investigate.' : plain.pw('Every step.', 'Every step, Implement and Verify included.')}
            </span>
          </Radio>
        ))}
      </RadioGroup>
      {code && list.repos.length > 0 && (
        <RadioGroup className="agent-adapters" value={repo ?? ''} onChange={setRepo} isDisabled={Boolean(start?.repo)}>
          <Label>Repository to work in</Label>
          {list.repos.map((r) => (
            <Radio key={r.name} value={r.name} className="agent-choice">
              <strong>{r.name}</strong>
              <span className="note any-break">{r.path ? `A copy of ${homeShort(r.path)}` : r.offer && !r.cloned && !copied.includes(r.name) ? 'Not copied yet' : "Toil UI's own copy"}</span>
            </Radio>
          ))}
        </RadioGroup>
      )}
      {codeOff && (
        <p className="failure" data-code-off="">
          {codeOff}
        </p>
      )}
      {sandboxOff && (
        <div className="agent-notice" data-sandbox-off="">
          <p>
            {info.label} runs this project's own commands, and that is off for {toilProject.name} until you allow it.{' '}
            <NavButton href={toilProjectEditHref(toilProject.name, 'agents')} size="sm">
              Open {toilProject.name}'s agent settings
            </NavButton>
          </p>
        </div>
      )}
      {(shown.length > 0 || waiting || findingsError || cloneSaid || (checked && !sandboxOff)) && (
        <section className="assign-found" aria-labelledby="assign-found">
          <h3 id="assign-found">What Toil UI found before the start</h3>
          {waiting && <p className="note">Checking…</p>}
          {findingsError && (
            <p className="failure" role="alert">
              The check didn't finish: {findingsError} It is made again when the run starts.
            </p>
          )}
          {shown.length > 0 ? <Findings findings={shown} clone={clone} {...(!start && mode === 'implement' ? { onPlanFirst: () => setMode('plan') } : {})} /> : checked && !sandboxOff && <p className="note" data-findings="none">Nothing in the way: no open blocker, no other agent nearby.</p>}
          {cloneSaid && (
            <p className={cloneSaid.ok ? 'note' : 'failure'} role={cloneSaid.ok ? 'status' : 'alert'} data-clone-said="">
              {cloneSaid.text}
            </p>
          )}
        </section>
      )}
      <p className="note">
        It runs on your own AI subscription, {list.settings.concurrent === 1 ? 'one at a time' : `${list.settings.concurrent} at a time`}, for up to {list.settings.timeLimitMinutes} minutes.
      </p>
      {list.settings.problem && <p className="failure">{list.settings.problem}</p>}
      {api?.disabled && <p className="failure">{api.disabled}</p>}
      {problem && (
        <p role="alert" className="failure">
          {problem}
        </p>
      )}
      <div className="assign-actions">
        {code ? (
          // No agent starts on this press: it opens the screen that says what the run can reach, where the start is.
          <Button type="submit" className="btn btn--accent" isDisabled={!canSend} data-assign-next="">
            Continue
          </Button>
        ) : (
          <Button type="submit" className="btn btn--accent" isDisabled={!canSend} data-assign-start="">
            <AgentMark />
            {busy ? 'Sending…' : start ? 'Start' : 'Send to agent'}
          </Button>
        )}
        <Button className="btn" onPress={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The dialog around the form; it reads the toil project's adapters and repositories when it opens. */
export function AssignModal({ item, start, mode, repo, isOpen, onOpenChange, onDone }: { item: Pick<WorkItem, 'id' | 'title'>; start?: Assignment; /** The step the form opens on. */ mode?: AssignMode | undefined; /** The repository it opens on. */ repo?: string | null | undefined; isOpen?: boolean; onOpenChange?: (open: boolean) => void; onDone?: (a: Assignment) => void }) {
  const controlled = isOpen === undefined ? {} : { isOpen, ...(onOpenChange ? { onOpenChange } : {}) };
  const done = onDone ?? ((a: Assignment) => void (window.location.hash = assignmentHref(a.toilProject, a.id)));
  return (
    <ModalOverlay className="feedback-overlay" data-backdrop="" isDismissable {...controlled}>
      <Modal className="feedback-modal">
        <Dialog className="feedback-dialog" aria-labelledby="assign-title">
          {({ close }) => <AssignBody item={item} {...(start ? { start } : {})} mode={mode} repo={repo} close={close} onDone={done} />}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function AssignBody({ item, start, mode, repo, close, onDone }: { item: Pick<WorkItem, 'id' | 'title'>; start?: Assignment; mode?: AssignMode | undefined; repo?: string | null | undefined; close: () => void; onDone: (a: Assignment) => void }) {
  const { assignments: api, toilProject } = useData();
  const [list, setList] = useState<AssignmentList | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!api) return void setProblem('This view has no agent runs.');
    if (api.disabled) return void setProblem(api.disabled);
    let live = true;
    api.list(toilProject.name).then(
      (l) => live && setList(l),
      (e: unknown) => live && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [api, toilProject.name]);
  if (list) return <AssignForm item={item} list={list} {...(start ? { start } : {})} mode={mode} repo={repo} close={close} onDone={onDone} />;
  return (
    <div className="assign-form">
      <Heading slot="title" level={2} id="assign-title">
        Send to agent
      </Heading>
      <p className={problem ? 'failure' : 'note'}>{problem ?? 'Checking which AI agents are set up…'}</p>
      <div className="assign-actions">
        <Button className="btn" onPress={close}>
          Close
        </Button>
      </div>
    </div>
  );
}

/** "Send to agent" for one item, and the dialog it opens. Absent where nothing can be assigned. */
export function AssignButton({ item }: { item: Pick<WorkItem, 'id' | 'title'> }) {
  const { assignments: api } = useData();
  if (!api) return null;
  return (
    <DialogTrigger>
      <Button className="btn" data-assign-open="">
        <AgentMark />
        Send to agent<span className="sr-only"> {item.id}</span>
      </Button>
      <AssignModal item={item} />
    </DialogTrigger>
  );
}

/** A ticket rule a "Fix with AI agent" is about (#657): its name and text, and toil's reason the item misses it. */
export interface RuleToFix {
  standard: string;
  rule: string;
  name: string;
  text: string | null;
  reason: string;
}

/** The item a fix is for: its tracker names who holds the text until a person applies the rewrite. */
type FixItem = Pick<WorkItem, 'id' | 'title' | 'source'>;

/**
 * "Fix with AI agent" on a thin or failed ticket-rule row (#657): a plan held
 * to that rule, or to every rule of one standard the item misses ("Fix all 3").
 * The agent suggests one rewrite and asks about what the item doesn't say;
 * nothing changes until a person applies the proposal. Where no AI agent can
 * run here, the dialog says so and links to setting one up, as Ask does,
 * rather than offering a button that can only fail.
 */
function FixRuleForm({ item, rules, list, close }: { item: FixItem; rules: readonly RuleToFix[]; list: AssignmentList; close: () => void }) {
  const { assignments: api, toilProject } = useData();
  const usable = list.adapters.filter((a) => !a.problem);
  // The Toil project's own agent, else Settings' default; with neither, the person picks (#666).
  const preferred = usable.find((a) => a.name === list.preferred)?.name ?? null;
  const [adapter, setAdapter] = useState<AssignAdapter | null>(preferred);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const canSend = Boolean(api && !api.disabled && adapter && !busy);
  const one = rules.length === 1;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend || !api || !adapter) return;
    setBusy(true);
    setProblem(null);
    try {
      const standard = one ? { standard: rules[0]!.standard, rule: rules[0]!.rule } : { standard: rules[0]!.standard, rules: rules.map((r) => r.rule) };
      const a = await api.assign({ toilProject: toilProject.name, item: item.id, mode: 'plan', adapter, standard });
      close();
      window.location.hash = assignmentHref(a.toilProject, a.id);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="assign-form" onSubmit={submit} noValidate data-fix-rule="">
      <Heading slot="title" level={2} id="assign-title">
        Fix with AI agent
      </Heading>
      <p className="note">
        <ItemLink id={item.id} /> {item.title}
      </p>
      <dl className="fix-rule">
        <dt>{one ? 'Ticket rule' : 'Ticket rules'}</dt>
        <dd>
          {rules.map((r) => (
            <p key={r.rule}>
              {/* The rule's own words are its explanation, so they sit in its (i), and the dialog leads with the name and the miss (#657). */}
              <strong>{r.name}</strong>
              {r.text && (
                <>
                  {' '}
                  <InfoTip label={r.name} tip={r.text} triggerProps={{ 'data-rule-text': r.rule }}>
                    <p>{r.text}</p>
                  </InfoTip>
                </>
              )}
            </p>
          ))}
        </dd>
        <dt>What's missing</dt>
        <dd>
          {rules.map((r) => (
            <p key={r.rule}>{r.reason}</p>
          ))}
        </dd>
      </dl>
      <p>
        An AI agent suggests a rewrite that meets {one ? 'the rule' : 'the rules'}. <strong>Nothing changes in {sourceLabel(item.source.area)} until you apply it.</strong>
      </p>
      {usable.length === 0 ? (
        <div className="agent-notice" data-no-agent="">
          <p>
            No AI agent is set up on this computer yet.{' '}
            <NavButton href="#/settings/agent" size="sm">
              Set up an AI agent
            </NavButton>
          </p>
          {list.adapters.some((a) => a.problem) && (
            <details>
              <summary>
                <SummaryChevron />
                Details for whoever sets it up
              </summary>
              <ul className="plain">
                {list.adapters.map((a) => (
                  <li key={a.name} className="note">
                    {a.label}: {a.problem}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : usable.length > 1 || !preferred ? (
        <RadioGroup className="agent-adapters" value={adapter ?? ''} onChange={(v) => setAdapter(v as AssignAdapter)}>
          <Label>Which AI agent</Label>
          {usable.map((a) => (
            <Radio key={a.name} value={a.name} className="agent-choice">
              <strong>{a.label}</strong>
            </Radio>
          ))}
        </RadioGroup>
      ) : (
        <p className="note">It runs on {usable[0]!.label}, on your own AI subscription, for up to {list.settings.timeLimitMinutes} minutes.</p>
      )}
      {list.settings.problem && <p className="failure">{list.settings.problem}</p>}
      {api?.disabled && <p className="failure">{api.disabled}</p>}
      {problem && (
        <p role="alert" className="failure">
          {problem}
        </p>
      )}
      <div className="assign-actions">
        {usable.length > 0 && (
          <Button type="submit" className="btn btn--accent" isDisabled={!canSend}>
            <AgentMark />
            {busy ? 'Asking…' : 'Ask for a rewrite'}
          </Button>
        )}
        <Button className="btn" onPress={close}>
          {usable.length > 0 ? 'Cancel' : 'Close'}
        </Button>
      </div>
    </form>
  );
}

function FixRuleBody({ item, rules, close }: { item: FixItem; rules: readonly RuleToFix[]; close: () => void }) {
  const { assignments: api, toilProject } = useData();
  const [list, setList] = useState<AssignmentList | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!api) return void setProblem('This view has no agent runs.');
    if (api.disabled) return void setProblem(api.disabled);
    let live = true;
    api.list(toilProject.name, { inbox: false }).then(
      (l) => live && setList(l),
      (e: unknown) => live && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [api, toilProject.name]);
  if (list) return <FixRuleForm item={item} rules={rules} list={list} close={close} />;
  return (
    <div className="assign-form">
      <Heading slot="title" level={2} id="assign-title">
        Fix with AI agent
      </Heading>
      <p className={problem ? 'failure' : 'note'}>{problem ?? 'Reading the AI agents on this computer…'}</p>
      <div className="assign-actions">
        <Button className="btn" onPress={close}>
          Close
        </Button>
      </div>
    </div>
  );
}

/**
 * "Fix with AI agent" for ticket rules on one item, and the dialog it opens:
 * one rule, or "Fix all 3 with AI agent" for every rule of one standard the
 * item misses, which asks for one rewrite that meets them all. Absent where
 * nothing can be assigned.
 */
export function FixRuleButton({ item, rules, primary = false }: { item: FixItem; rules: readonly RuleToFix[]; primary?: boolean }) {
  const { assignments: api } = useData();
  if (!api || rules.length === 0) return null;
  const one = rules.length === 1;
  return (
    <DialogTrigger>
      <Button className={primary ? 'btn btn--accent btn--sm' : 'btn btn--sm'} data-fix-rule-open={one ? `${rules[0]!.standard}/${rules[0]!.rule}` : rules[0]!.standard}>
        <AgentMark />
        {one ? 'Fix with AI agent' : `Fix all ${rules.length} with AI agent`}
        <span className="sr-only">: {rules.map((r) => r.name).join(', ')}</span>
      </Button>
      <ModalOverlay className="feedback-overlay" data-backdrop="" isDismissable>
        <Modal className="feedback-modal">
          <Dialog className="feedback-dialog" aria-labelledby="assign-title">
            {({ close }) => <FixRuleBody item={item} rules={rules} close={close} />}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </DialogTrigger>
  );
}

/** One inbox entry: what the tracker asked for, and the Start a person presses. */
export function InboxRow({ a, onStarted }: { a: Assignment; onStarted: () => void }) {
  const plain = usePlain();
  const [open, setOpen] = useState(false);
  return (
    <li className="assign-inbox__row">
      <Cluster>
        <span>
          <ItemLink id={a.item} /> {a.itemTitle}: <strong>{modeInfo(a.mode, plain.on).label.toLowerCase()}</strong>
        </span>
        <Button className="btn btn--accent btn--small" onPress={() => setOpen(true)} data-inbox-start="">
          <AgentMark />
          Start<span className="sr-only"> {a.item}</span>…
        </Button>
      </Cluster>
      <AssignModal item={{ id: a.item, title: a.itemTitle }} start={a} isOpen={open} onOpenChange={setOpen} onDone={onStarted} />
    </li>
  );
}

/** How many at once and how long each: shown always, changed here where the server allows. */
export function Limits({ list, onSaved }: { list: AssignmentList; onSaved: () => void }) {
  const { assignments: api } = useData();
  const [concurrent, setConcurrent] = useState(String(list.settings.concurrent || 1));
  const [minutes, setMinutes] = useState(String(list.settings.timeLimitMinutes));
  const [said, setSaid] = useState<string | null>(null);
  if (!api?.saveSettings) return null;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.saveSettings!({ concurrent: Number(concurrent), timeLimitMinutes: Number(minutes) });
      setSaid('Saved. The next run uses these limits.');
      onSaved();
    } catch (err) {
      setSaid(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <details className="assign-limits">
      <summary>Limits</summary>
      <form className="assign-limits__form" onSubmit={save}>
        <TextField className="field-text" value={concurrent} onChange={setConcurrent} inputMode="numeric">
          <Label>Runs at once (1 to 3)</Label>
          <Input />
        </TextField>
        <TextField className="field-text" value={minutes} onChange={setMinutes} inputMode="numeric">
          <Label>Minutes each (1 to 240)</Label>
          <Input />
        </TextField>
        <Button type="submit" className="btn">
          Save the limits
        </Button>
        <p className="note" role="status">
          {said}
        </p>
      </form>
    </details>
  );
}

/** One session Renew all stale would touch (#305): what it is, and whether it renews or why it is skipped. */
interface Renewal {
  key: string;
  label: string;
  skip: string | null;
  run: () => Promise<unknown>;
}

/**
 * Renew all stale (#305): the list first, each stale session with whether it
 * renews or why it is skipped (working, waiting on you), then one press
 * renews the rest. The toil project's chat is on the list when it is stale.
 */
export function RenewAll({ list, onDone }: { list: AssignmentList; onDone: () => void }) {
  const plain = usePlain();
  const { assignments: api, toilProject } = useData();
  const chat = useChatScope();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string[] | null>(null);
  // The list the dialog shows is the one it opened on, so the result stays on screen once nothing is stale.
  const [shown, setShown] = useState<Renewal[] | null>(null);
  if (!api) return null;
  const renewChat = async () => {
    const why = await chat!.renew();
    if (why) throw new Error(why);
  };
  const rows: Renewal[] = [
    ...(chat?.session?.stale ? [{ key: 'chat', label: `The chat about ${toilProject.name}: ${chat.session.stale.text}`, skip: chat.session.stale.restart ?? (chat.busy ? 'It is answering a question now, and a renew never interrupts one.' : null), run: renewChat }] : []),
    ...list.assignments
      .filter((a) => a.stale)
      .map((a) => ({ key: a.id, label: `${modeInfo(a.mode, plain.on).label} ${a.item} on ${a.adapter ? ADAPTER_NAME[a.adapter] : 'no AI agent'}, ${STATE_LABEL[a.state].toLowerCase()}: ${a.stale!.text}`, skip: renewRefusal(a), run: () => api.renew(a.id) })),
  ];
  if (!rows.length && !open) return null;
  const listed = shown ?? rows;
  const go = listed.filter((r) => !r.skip);
  const renewAll = async () => {
    setBusy(true);
    const out: string[] = [];
    for (const r of go) {
      try {
        await r.run();
        out.push(`Renewed: ${r.label}`);
      } catch (e) {
        out.push(`Not renewed: ${r.label}. ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    setSaid(out);
    setBusy(false);
    onDone();
  };
  return (
    <>
      {rows.length > 0 && (
      <Cluster>
        <Button className="btn" onPress={() => (setSaid(null), setShown(rows), setOpen(true))} data-renew-all="">
          <AgentMark />
          {plain.pw('Renew all stale…', 'Restart out-of-date…')}
        </Button>
        <span className="note">
          <StaleChip /> {rows.length === 1 ? 'One session started' : `${rows.length} sessions started`} {plain.pw('on instructions that have changed since.', 'before an update.')}
        </span>
      </Cluster>
      )}
      <ModalOverlay className="feedback-overlay" data-backdrop="" isDismissable isOpen={open} onOpenChange={setOpen}>
        <Modal className="feedback-modal">
          <Dialog className="feedback-dialog" aria-labelledby="renew-title">
            {({ close }) => (
              <div className="assign-form">
                <Heading slot="title" level={2} id="renew-title">
                  {plain.pw('Renew stale sessions', 'Restart out-of-date sessions')}
                </Heading>
                <p className="note">Each renews as a fresh session on today's instructions, with what the old one left as context. The old one stays readable. Renew never interrupts a turn, and skips any session waiting on you. <Help topic="stale" /></p>
                <ul className="rows renew-list">
                  {listed.map((r) => (
                    <li key={r.key}>
                      <strong>{r.skip ? 'Skipped' : 'Renews'}</strong>: {r.label}
                      {r.skip && <span className="note"> {r.skip}</span>}
                    </li>
                  ))}
                </ul>
                {said && (
                  <ul className="rows" role="status" aria-label="What was renewed">
                    {said.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
                <div className="assign-actions">
                  {!said && (
                    <Button className="btn btn--accent" onPress={() => void renewAll()} isDisabled={busy || !go.length} data-renew-confirm="">
                      {busy ? 'Renewing…' : go.length ? `Renew ${go.length}` : 'Nothing to renew'}
                    </Button>
                  )}
                  <Button className="btn" onPress={close}>
                    {said ? 'Close' : 'Cancel'}
                  </Button>
                </div>
              </div>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>
  );
}

/** The item page's part: assign it, and what was assigned before. */
export function ItemAssignments({ item }: { item: WorkItem }) {
  const { toilProject, now, assignments: api } = useData();
  const { list, error } = useAssignments(toilProject.name);
  if (!api) return null;
  const mine = list?.assignments.filter((a) => a.item === item.id) ?? [];
  return (
    <Card as="section" className="panel item-agents" aria-labelledby="item-agents">
      {/* What an assignment does is an explanation, so it is the heading's (i), not a paragraph beside the button (#657). */}
      <h2>
        <span id="item-agents">AI agents</span> <Help topic="assignments" note="Plan, implement, verify or investigate it with Claude, Copilot or Codex. Every change waits for your press." />
      </h2>
      <Cluster>
        <AssignButton item={item} />
      </Cluster>
      {error && <p className="failure">{error}</p>}
      {mine.length > 0 && (
        <CardGrid min="sm" className="assign-lane" aria-label={`Assignments on ${shortKey(item)}`}>
          {mine.map((a) => (
            <li key={a.id}>
              <AssignmentCard a={a} now={now} />
            </li>
          ))}
        </CardGrid>
      )}
    </Card>
  );
}

/** The toil project agent an adapter's work belongs to, by name or by an id naming the adapter. */
export function agentFor(adapter: AssignAdapter, people: readonly PersonEntry[]): PersonEntry | null {
  const words = [adapter, ADAPTER_NAME[adapter].toLowerCase()];
  return people.find((p) => p.kind === 'agent' && (words.some((w) => p.name.toLowerCase().includes(w)) || Object.values(p.ids).some((id) => words.includes(id.toLowerCase())))) ?? null;
}

/** The People view's part: each adapter with assignments, as a teammate, under the toil project's agent of that name where there is one. */
export function AgentAssignments({ people }: { people: readonly PersonEntry[] }) {
  const plain = usePlain();
  const { toilProject, now, assignments: api } = useData();
  const { list } = useAssignments(toilProject.name);
  if (!api || !list) return null;
  const adapters = [...new Set(list.assignments.flatMap((a) => (a.adapter ? [a.adapter] : [])))].sort();
  return (
    <section className="people-section" aria-labelledby="agent-assignments">
      {/* What the section is lives in its heading's (i) (#657), not two lines under it. */}
      <h2>
        <span id="agent-assignments">{plain.pw("Agents' assignments", "AI agents' work")}</span>{' '}
        <InfoTip label="AI agents' work" tip={plain.pw("What each agent was sent from Toil UI, as a teammate's plate: its own runs, not the pull requests above.", "What each AI agent was asked to do from Toil UI, as a teammate's plate: its own runs, not the code reviews above.")}>
          <p>{plain.pw("What each agent was sent from Toil UI, as a teammate's plate: its own runs, not the pull requests above.", "What each AI agent was asked to do from Toil UI, as a teammate's plate: its own runs, not the code reviews above.")}</p>
        </InfoTip>
      </h2>
      {adapters.length ? (
        <CardGrid min="md" className="people-cards">
          {adapters.map((adapter) => {
            const who = agentFor(adapter, people);
            const mine = list.assignments.filter((a) => a.adapter === adapter);
            return (
              <li key={adapter}>
                <Card className="assign-agent">
                  <Stack gap="xs">
                    <h3>{who ? `${who.name} (${ADAPTER_NAME[adapter]})` : ADAPTER_NAME[adapter]}</h3>
                    <p className="note">{stateCounts(mine)}</p>
                    {mine.some((a) => a.stale) && (
                      <p className="note" data-stale="">
                        <StaleChip /> {mine.filter((a) => a.stale).length} started on instructions that have changed since.
                      </p>
                    )}
                    {/* One line per kind of work ("Tidy up · 8"), each opening to its runs: eight near-identical rows were a wall. */}
                    <ul className="assign-kinds">
                      {kindsOf(mine).map(([mode, runs]) => (
                        <li key={mode}>
                          <details className="assign-kind" data-assign-kind={mode}>
                            <summary>
                              <SummaryChevron />
                              <span>
                                {modeInfo(mode, plain.on).label} · {runs.length}
                              </span>
                              <span className="note">{stateCounts(runs)}</span>
                            </summary>
                            <DisclosureBody>
                              <ul className="rows">
                                {runs.map((a) => (
                                  <li key={a.id}>
                                    <StateChip a={a} /> {a.stale && <StaleChip />}{' '}
                                    <NavButton href={assignmentHref(a.toilProject, a.id)} kind="quiet" size="sm" data-agent-open={a.id}>
                                      {stepLabel(a, plain.on)}
                                    </NavButton>{' '}
                                    <ItemLink id={a.item} /> <span className="note">{runText(a.ranMs ?? runMs(a, now))}</span>
                                  </li>
                                ))}
                              </ul>
                            </DisclosureBody>
                          </details>
                        </li>
                      ))}
                    </ul>
                  </Stack>
                </Card>
              </li>
            );
          })}
        </CardGrid>
      ) : (
        <Empty message={`Nothing has been sent to an agent in ${toilProject.name} yet.`} action={<EmptyLink href={boardHref(toilProject.name)}>Send one from the board</EmptyLink>} help="assignments" />
      )}
    </section>
  );
}

const STATE_ORDER = ['working', 'needs-you', 'queued', 'done', 'failed'] as const;

/** "1 working, 7 done": how many runs are in each state, in the order a person acts on them. */
export function stateCounts(runs: ReadonlyArray<Pick<Assignment, 'state'>>): string {
  return STATE_ORDER.map((s) => [s, runs.filter((a) => a.state === s).length] as const)
    .filter(([, n]) => n)
    .map(([s, n]) => `${n} ${STATE_LABEL[s].toLowerCase()}`)
    .join(', ');
}

/** An agent's runs by kind of work, in the order each kind first appears, so the newest kind leads as the list did. */
export function kindsOf<T extends Pick<Assignment, 'mode'>>(runs: readonly T[]): Array<[AssignMode, T[]]> {
  const kinds = new Map<AssignMode, T[]>();
  for (const a of runs) (kinds.get(a.mode) ?? kinds.set(a.mode, []).get(a.mode)!).push(a);
  return [...kinds.entries()];
}
