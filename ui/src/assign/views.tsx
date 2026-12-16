/**
 * Assigning work to an agent, in the views (#293): the Assign dialog, the
 * Agents sidebar's parts (./sidebar.tsx), the item page's
 * list, and each agent's assignments on the People view. One assignment opens
 * in the board's drawer (./drawer.tsx, #697), which has its own address
 * (`?agent=<id>`). Every one of them reads the same AssignmentsApi from the
 * toil project's data, and none of them can write to a tracker: Apply, in the
 * drawer, asks the server to run a proposal it already holds. The in-tray,
 * the out-tray, and a third tray marked "pending signature".
 */

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Checkbox, Dialog, DialogTrigger, Heading, Input, Label, Modal, ModalOverlay, Radio, RadioGroup, TextField } from 'react-aria-components';
import { CheckIcon } from '../components/icons.tsx';
import { NavButton } from '../components/nav-button.tsx';
import { Cited, ItemLink } from '../components/items.tsx';
import { Card, CardGrid, Cluster, Path, Stack } from '../components/layout.tsx';
import { useData } from '../data.ts';
import { AGENT_SETTINGS_HREF, agentHref, boardHref, shortKey, sourceLabel, toilProjectEditHref, toilProjectHref, type DrawerPress } from '../format.ts';
import { splitHash } from '../address.ts';
import { Empty, EmptyLink } from '../components/empty.tsx';
import { Help, InfoTip } from '../components/help.tsx';
import { DisclosureBody, SummaryChevron } from '../components/disclosure.tsx';
import { ADAPTER_LABEL, addUp, usageParts } from '../model-usage.ts';
import type { PersonEntry } from '../model/people.ts';
import type { WorkItem } from '../toil.ts';
import { ADAPTER_NAME, MODES, SANDBOX_CONSENT, allApplied, branchIsExact, branchName, refineOf, pending, STATE_LABEL, modeInfo, renewRefusal, runMs, runText, stepWord, worksInCode, type AssignAdapter, type Assignment, type AssignmentList, type AssignMode, type Finding } from './model.ts';
import { HELP, helpHref } from '../help.ts';
import { ExternalLink } from '../components/external-link.tsx';
import { stepLabel } from './card.ts';
import { clock, journey, type Journey } from './journey.ts';
import { useAssignments, useReadsReady } from './live.ts';
import { useChatScope } from '../components/ask.tsx';
import { StaleChip } from '../components/stale.tsx';
import { usePlain } from '../plain-words.ts';
import './assign.css';
import { homeShort } from '../home-path.ts';
import { AgentMark } from '../components/agent-mark.tsx';
import { checkFirst, readyWords, type Checked } from './check-first.ts';

/**
 * Where one agent's work opens (#697): its drawer, over the page the person is on when that is one of the toil project's
 * own pages, else over its board. The drawer took the assignment page's place, so every way in (a card, the Agents panel,
 * a notice, the People view) leads here, and the page behind stays where it was.
 */
export function assignmentHref(toilProject: string, id: string, press?: DrawerPress): string {
  const here = typeof window === 'undefined' ? '' : window.location.hash;
  const home = toilProjectHref(toilProject);
  const { path } = splitHash(here);
  // A job's page reads its own query and takes no drawer, so from there the board is the page behind.
  const mine = (path === home || path.startsWith(`${home}/`)) && !path.startsWith(`${home}/job/`);
  return agentHref(mine ? here : boardHref(toilProject), id, press);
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

/** The findings of one step on one item, read when the form shows that step: null while reading, and `error` when the check itself failed. */
function useFindings(item: string, mode: AssignMode, repo: string | null, start: Assignment | undefined, withPlan?: boolean): { findings: Finding[] | null; error: string | null; checked: boolean; /** Reads them again: after a Clone, the finding that asked for it should be gone. */ again: () => void } {
  const { assignments: api, toilProject } = useData();
  const [state, setState] = useState<{ key: string; findings: Finding[] | null; error: string | null }>({ key: '', findings: null, error: null });
  const [turn, setTurn] = useState(0);
  const again = () => setTurn((n) => n + 1);
  const key = `${item}|${mode}|${repo ?? ''}|${withPlan ?? ''}`;
  const check = api?.findings;
  useEffect(() => {
    if (!check) return;
    let live = true;
    setState({ key, findings: null, error: null });
    // The run being started is named, so the check doesn't count it as another agent on its own item.
    check({ toilProject: toilProject.name, item, mode, ...(repo ? { repo } : {}), ...(withPlan !== undefined ? { withPlan } : {}) }, start?.id).then(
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

/**
 * The way from Refine to how it asks (principle 13): the Toil project's AI agents settings, where "How items are
 * refined" is the first part. Moving within the app, so a button (principle 11), quiet so it reads as a way on, not
 * a step of the flow. `onLeave` closes a dialog it sits in.
 */
export function RefineSettingsButton({ onLeave }: { onLeave?: (() => void) | undefined }) {
  const { toilProject } = useData();
  return (
    <NavButton href={toilProjectEditHref(toilProject.name, 'agents')} kind="quiet" size="sm" data-refine-settings-link="" {...(onLeave ? { onClick: () => onLeave() } : {})}>
      Change how Refine asks
    </NavButton>
  );
}

/** A step's (i): what it may change and where a plan it writes is kept, the docs, and for Refine the way to how it asks. */
export function StepTip({ mode, plain, onLeave }: { mode: AssignMode; plain: boolean; onLeave?: (() => void) | undefined }) {
  const info = modeInfo(mode, plain);
  return (
    <InfoTip label={info.label} tip={info.changes} triggerProps={{ 'data-step-tip': mode }}>
      <p>{info.changes}</p>
      <p>
        <ExternalLink href={helpHref(HELP['agent-steps'])}>
          Read more<span className="sr-only"> about the steps in the docs</span>
        </ExternalLink>
      </p>
      {mode === 'refine' && (
        <p>
          <RefineSettingsButton onLeave={onLeave} />
        </p>
      )}
    </InfoTip>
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
 * The step the start screen opens on: the item's next step where that is one to start; else the step whose run the next
 * action opens (a plan that waits for you, a Verify whose change is to commit); else Refine, the first.
 */
export function pickedStep(j: Journey): AssignMode | null {
  const n = j.next;
  if (!n) return null;
  if (n.kind === 'start') return n.mode;
  if (n.kind === 'review') return 'verify';
  return j.steps.find((s) => s.run?.id === n.run.id && s.state !== 'done')?.step ?? (n.run.mode === 'investigate' ? null : n.run.mode);
}

/** A step's state in the start screen's words, where it has one: null for a step not started (its line says what it does). */
export function stepNote(j: Journey, m: AssignMode, now: string): string | null {
  const s = j.steps.find((x) => x.step === m);
  if (!s?.run) return s?.state === 'not-needed' ? 'Not needed: it reads Ready' : null;
  switch (s.state) {
    case 'done':
      return s.at ? `${s.byRefine ? 'Done by Refine' : 'Done'} ${clock(s.at, now)} · run again` : null;
    case 'failed':
      return `Failed${s.at ? ` ${clock(s.at, now)}` : ''} · try again`;
    case 'needs-you':
      if (s.newer) return `A newer ${stepWord(m).toLowerCase()} waits for you`;
      if ((s.run.interview && !s.run.interview.answers) || (s.run.ask && !s.run.ask.answer)) return 'Waiting on your answer';
      if (m === 'refine') return 'A rewrite waits for you';
      return m === 'plan' ? 'A plan waits for you' : `${stepWord(m)} waits for you`;
    case 'working':
      return 'Working now';
    case 'queued':
      return 'Queued';
    case 'waiting-start':
      return 'Asked for by the tracker, waiting for Start';
    default:
      return null;
  }
}

/**
 * The Assign dialog's form (#293, #697): the agent, the step (Refine, Plan, Implement, Verify, or Investigate), and for
 * a step that works in the code, the repository. It opens on the item's next step (./journey.ts), and a step already
 * done says so with its time, so nobody runs it twice by accident. Before anything starts it shows what Toil UI found (a
 * blocker, another agent nearby, no plan, a Refine this one replaces, a queued Plan this one makes needless). Implement
 * and Verify run the project's own commands, so their Start is on a second screen: what the agent can and can't reach,
 * word for word what the server records the yes against, and the one button that gives it. Opened from a next-step
 * button (`direct`), it opens straight on that screen, with the step, the agent and the repository as one line and
 * Change going back to every choice. Verify never asks for a repository: it works in Implement's copy, on its branch.
 * With `start`, it starts an assignment that waits for Start (a renewed step that runs code), whose item and step are fixed.
 */
export function AssignForm({ item, list, start, mode: first, repo: firstRepo, direct = false, close, onDone }: { item: Pick<WorkItem, 'id' | 'title'>; list: AssignmentList; start?: Assignment; /** The step the form opens on ("Implement it" after a plan). */ mode?: AssignMode | undefined; /** The repository the form opens on, where the list has it: the one the step before worked in. */ repo?: string | null | undefined; /** Open on the consent screen, for a step that runs commands, when the step, agent and repository are settled. */ direct?: boolean; close: () => void; onDone: (a: Assignment) => void }) {
  const { assignments: api, toilProject, byId, classification, now, rules } = useData();
  const plain = usePlain();
  const usable = list.adapters.filter((a) => !a.problem);
  const j = journey(list.assignments, item.id, { ready: useReadsReady(item.id) });
  const suggested = pickedStep(j);
  const [adapter, setAdapter] = useState<AssignAdapter | null>(start?.adapter ?? usable.find((a) => a.name === list.preferred)?.name ?? null);
  // The item's next step is the form's default, else Refine, the first step: a thin item gets understood before anyone plans it (principle 13).
  const [mode, setMode] = useState<AssignMode>(start?.mode ?? first ?? suggested ?? 'refine');
  // A press that already named the step (Refine, a card's menu, the next step) opens on it as one line; Change opens every step.
  const chosen = !start && first !== undefined;
  const [pickStep, setPickStep] = useState(!chosen);
  // The agent is one line only where someone chose it before: the Toil project's last, else Settings' default. With neither, the person picks (#666).
  const [pickAgent, setPickAgent] = useState(!chosen || adapter === null);
  // "Also write the build plan" starts where the toil project's setting says, and this run may differ.
  const [withPlan, setWithPlan] = useState<boolean>(refineOf(list.task).withPlan);
  // Verify works where Implement did: its copy of the code and its branch, so it never asks which repository.
  const built = j.steps.find((s) => s.step === 'implement')?.run ?? null;
  const verifyIn = mode === 'verify' && built?.repo ? built.repo : null;
  const [repo, setRepo] = useState<string | null>(start?.repo ?? (firstRepo && list.repos.some((r) => r.name === firstRepo) ? firstRepo : null) ?? list.repos[0]?.name ?? null);
  const workIn = verifyIn ?? repo;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A Refine checks the item against the ticket rules first (./check-first.ts): while it does, and what it found when
  // the item reads Ready, which ends the Refine with nothing to ask.
  const [checking, setChecking] = useState(false);
  const [readyAfter, setReadyAfter] = useState<Checked | null>(null);
  const code = worksInCode(mode);
  const info = modeInfo(mode, plain.on);
  const choice = list.adapters.find((a) => a.name === adapter);
  // Straight to the yes where a next-step button already settled the rest; `skipped` says the findings weren't on screen yet.
  const [asking, setAsking] = useState(() => direct && !start && code && adapter !== null && !choice?.problem && !choice?.implement && workIn !== null);
  const [skipped, setSkipped] = useState(asking);
  const { findings, error: findingsError, checked, again } = useFindings(item.id, mode, code ? workIn : null, start, mode === 'refine' ? withPlan : undefined);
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
  // A Plan already queued for the item, which a Refine that plans would make needless: offered to take off, on by default.
  const queuedPlan = mode === 'refine' && withPlan && !start ? (shown.find((f) => f.kind === 'planned' && f.run)?.run ?? null) : null;
  const [dropPlan, setDropPlan] = useState(true);
  const codeOff = code ? (choice?.implement ?? (list.repos.length ? null : `${toilProject.name} lists no repository Toil UI can copy, so there is no code to work in. Add one under Settings, Toil projects.`)) : null;
  const waiting = Boolean(api?.findings) && !checked && !findingsError;
  const canSend = Boolean(api && !api.disabled && adapter !== null && !choice?.problem && !codeOff && !sandboxOff && !stopped && !waiting && !busy && (!code || workIn !== null));
  const whole = byId.get(item.id);
  const key = whole ? shortKey(whole) : item.id;
  const folder = folderOf(list, item.id, code ? workIn : null, start);
  const branch = branchOf(list, item.id, code ? workIn : null, start);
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
      // A new Refine checks first: an item that meets the ticket rules is Ready, and nobody is interviewed about it.
      if (!start && mode === 'refine') {
        setChecking(true);
        let c: Checked;
        try {
          c = await checkFirst({ ids: [item.id], rules, settings: toilProject.readiness, byId });
        } catch (e) {
          setProblem(`Couldn't check ${key} against the ticket rules first, so nothing started: ${e instanceof Error ? e.message : String(e)}`);
          return;
        } finally {
          setChecking(false);
        }
        if (c.ready.includes(item.id)) return setReadyAfter(c);
      }
      const a = start
        ? await api.start(start.id, adapter, code ? true : undefined, code && workIn ? workIn : undefined)
        : await api.assign({ toilProject: toilProject.name, item: item.id, mode, adapter, ...(code && workIn ? { repo: workIn } : {}), ...(code ? { consent: true } : {}), ...(mode === 'refine' ? { withPlan } : {}) });
      if (queuedPlan && dropPlan) {
        try {
          await api.cancel(queuedPlan);
        } catch (e) {
          // The new run started either way; the Plan still queued is said here, never dropped quietly (principle 4).
          setProblem(`${info.label} started, but the queued Plan couldn't be taken off: ${e instanceof Error ? e.message : String(e)}`);
          onDone(a);
          return;
        }
      }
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
  const where = verifyIn ? `in Implement's copy of ${verifyIn}` : workIn;
  const found = (
    <>
      {findingsError && (
        <p className="failure" role="alert">
          Toil UI couldn't finish its check before the start: {findingsError} It checks again when you press Start, and stops if something is in the way.
        </p>
      )}
      {shown.length > 0 && <Findings findings={shown} clone={clone} {...(!start && mode === 'implement' ? { onPlanFirst: () => (setMode('plan'), setAsking(false), setSkipped(false)) } : {})} />}
      {cloneSaid && (
        <p className={cloneSaid.ok ? 'note' : 'failure'} role={cloneSaid.ok ? 'status' : 'alert'} data-clone-said="">
          {cloneSaid.text}
        </p>
      )}
    </>
  );

  if (readyAfter) {
    return (
      <div className="assign-form" data-refine-ready="">
        <Heading slot="title" level={2} id="assign-title">
          {key} is Ready
        </Heading>
        <p className="note">
          <ItemLink id={item.id} /> {item.title}
        </p>
        <p role="status">{readyWords(readyAfter)}</p>
        {readyAfter.judged?.notes.map((n) => (
          <p key={n} className="note" role="note">
            {n}
          </p>
        ))}
        <div className="assign-actions assign-actions--sticky">
          <Button className="btn btn--accent" onPress={close} data-refine-ready-done="">
            Done
          </Button>
          {/* The next step for a ready item is its plan: the same form, on Plan. */}
          <Button className="btn" onPress={() => (setReadyAfter(null), setMode('plan'), setPickStep(false))} data-refine-ready-plan="">
            Plan it
          </Button>
        </div>
      </div>
    );
  }

  if (asking && code) {
    return (
      <form className="assign-form" onSubmit={submit} noValidate data-consent="">
        <Heading slot="title" level={2} id="assign-title" ref={consentTitle} tabIndex={-1}>
          Before {choice?.label ?? 'the agent'} starts
        </Heading>
        <p className="note">
          <ItemLink id={item.id} /> {item.title}
        </p>
        {/* What starts, as one line: Change goes back to every choice. */}
        <div className="assign-pick" data-consent-line="">
          <span className="assign-pick__label">Starts</span>
          <span className="assign-pick__value assign-pick__value--line">
            <strong>{info.label}</strong> · {choice?.label ?? 'no agent'}{where ? ` · ${where}` : ''}
          </span>
          {!start ? (
            <Button className="btn btn--sm btn--quiet assign-pick__change" onPress={() => (setAsking(false), setSkipped(false), setPickStep(true), setPickAgent(true))} isDisabled={busy} aria-label="Change the step, the agent or the repository" data-consent-change="">
              Change
            </Button>
          ) : (
            <span />
          )}
        </div>
        {skipped && (waiting ? <p className="note">Checking…</p> : (shown.length > 0 || findingsError || cloneSaid) && <section className="assign-found" aria-label="What Toil UI found before the start">{found}</section>)}
        {sandboxOff && (
          <p className="failure" data-sandbox-off="">
            {info.label} runs this project's own commands, and that is off for {toilProject.name} until you allow it under its agent settings.
          </p>
        )}
        {codeOff && (
          <p className="failure" data-code-off="">
            {codeOff}
          </p>
        )}
        <ul className="assign-consent" aria-label="What the agent can and cannot reach">
          {SANDBOX_CONSENT.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <dl className="fix-rule" data-consent-where="">
          <dt>Folder</dt>
          <dd className="any-break">{folder ? <Path value={folder} what="folder" /> : `A copy of ${workIn} of its own, which Toil UI makes in its data folder when the run starts. Its drawer then shows where, under Run details.`}</dd>
          <dt>Branch</dt>
          <dd className="any-break">{branch ? <code>{branch}</code> : whole ? <><code>{branchName(whole)}</code>{branchIsExact(whole) ? '' : ', with a short mark of its own on the end'}</> : 'toil/, then the item\'s key'}</dd>
        </dl>
        <p className="note">This yes is for this run only. Committing and pushing what it builds each wait for a press of their own.</p>
        {problem && (
          <p role="alert" className="failure">
            {problem}
          </p>
        )}
        <div className="assign-actions assign-actions--sticky">
          <Button type="submit" className="btn btn--accent" isDisabled={!canSend} data-consent-start="">
            <AgentMark />
            {busy ? 'Starting…' : 'Start in the sandbox'}
          </Button>
          {skipped ? (
            <Button className="btn" onPress={close} isDisabled={busy}>
              Cancel
            </Button>
          ) : (
            <Button className="btn" onPress={() => setAsking(false)} isDisabled={busy}>
              Back
            </Button>
          )}
        </div>
      </form>
    );
  }

  const nothingFound = checked && !sandboxOff && shown.length === 0 && !findingsError && !cloneSaid;
  // Where each step stands on this item, as the strip says it: a step done says so with its time, so running it again is a
  // choice rather than an accident; one that waits on the person says what waits (#709).
  const doneNote = (m: AssignMode) => stepNote(j, m, now);
  return (
    <form className="assign-form" onSubmit={submit} noValidate>
      <Heading slot="title" level={2} id="assign-title">
        {start ? 'Start the AI agent' : chosen ? `${info.label} ${key}` : 'Send to AI agent'}
      </Heading>
      <p className="note">
        <ItemLink id={item.id} /> {item.title}
      </p>
      {start ? (
        <p>
          {plain.pw('Step', 'What it does')}: <strong>{info.label}</strong>, renewed and waiting for your start. {info.does}
        </p>
      ) : !pickStep ? (
        // The step a press already chose, as one line: what it may change is its (i), and Change opens every step.
        <div className="assign-pick" data-assign-step={mode}>
          <span className="assign-pick__label">{plain.pw('Step', 'Step')}</span>
          <span className="assign-pick__value">
            <strong>{info.label}</strong> <StepTip mode={mode} plain={plain.on} onLeave={close} />
          </span>
          <Button className="btn btn--sm btn--quiet assign-pick__change" onPress={() => setPickStep(true)} aria-label="Change the step" data-change-step="">
            Change
          </Button>
          <p className="note assign-pick__note">{doneNote(mode) ?? info.does}</p>
        </div>
      ) : (
        <RadioGroup className="agent-adapters" value={mode} onChange={(v) => setMode(v as AssignMode)}>
          <div className="edit-head">
            <Label className="agent-label">{plain.pw('Step', 'What should it do?')}</Label>
            <StepTip mode={mode} plain={plain.on} onLeave={close} />
          </div>
          {MODES.map((m) => (
            <Radio key={m} value={m} className="agent-choice" data-step-choice={m} data-step-next={m === suggested ? '' : undefined}>
              <strong>{modeInfo(m, plain.on).label}</strong>
              {/* One sentence a step, or that it is done already; what the chosen one may change is the (i) beside the question. */}
              <span className={doneNote(m) ? 'note assign-step-done' : 'note'} data-step-done={doneNote(m) ? '' : undefined}>
                {doneNote(m) ?? modeInfo(m, plain.on).does}
              </span>
            </Radio>
          ))}
        </RadioGroup>
      )}
      {!start && mode === 'refine' && (
        <Checkbox className="check" isSelected={withPlan} onChange={setWithPlan} data-with-plan="">
          <span className="box" aria-hidden="true">
            {withPlan ? <CheckIcon size={14} /> : null}
          </span>
          Also write the build plan (this run only)
        </Checkbox>
      )}
      {!pickAgent && choice ? (
        <div className="assign-pick" data-assign-agent={choice.name}>
          <span className="assign-pick__label">{plain.pw('Adapter', 'AI agent')}</span>
          <span className="assign-pick__value">
            <strong>{choice.label}</strong>
          </span>
          <Button className="btn btn--sm btn--quiet assign-pick__change" onPress={() => setPickAgent(true)} aria-label="Change the AI agent" data-change-agent="">
            Change
          </Button>
        </div>
      ) : (
        <RadioGroup className="agent-adapters" value={adapter ?? ''} onChange={(v) => setAdapter(v as AssignAdapter)}>
          <Label>{plain.pw('Adapter', 'Which AI agent')}</Label>
          {list.adapters.map((a) => (
            // An agent that can't run this step can't be chosen for it, and says so in a line (#697), with the server's own reason on hover, as for one not installed: the machine's setup, a quiet note with the detail in Settings.
            <Radio key={a.name} value={a.name} className="agent-choice" isDisabled={a.problem !== null || (code && a.implement !== null)}>
              <strong>{a.label}</strong>
              <span className={a.problem || (code && a.implement) ? 'agent-missing' : 'note'} title={a.problem ?? (code && a.implement ? a.implement : undefined)}>
                {a.problem ? 'Not set up' : code && a.implement ? "Can't implement or verify on this computer yet." : a.implement ? 'Refine, plan and investigate.' : plain.pw('Every step.', 'Every step, Implement and Verify included.')}
              </span>
            </Radio>
          ))}
        </RadioGroup>
      )}
      {pickAgent && list.adapters.some((a) => a.problem) && (
        <p className="note">
          {/* Not installed is the machine's setup, not this item's failure (#709): greyed out above, the way to fix it here. */}
          <NavButton href={AGENT_SETTINGS_HREF} size="sm">
            Set one up in Settings, AI agent
          </NavButton>
        </p>
      )}
      {verifyIn ? (
        <p className="note" data-verify-in="">
          Works in Implement's copy of {verifyIn}
          {built?.branch?.name || built?.worktree?.branch ? (
            <>
              , on <code>{built.branch?.name ?? built.worktree?.branch}</code>
            </>
          ) : null}
          .
        </p>
      ) : (
        code &&
        list.repos.length > 0 && (
          <RadioGroup className="agent-adapters" value={repo ?? ''} onChange={setRepo} isDisabled={Boolean(start?.repo)}>
            <Label>Repository to work in</Label>
            {list.repos.map((r) => (
              <Radio key={r.name} value={r.name} className="agent-choice">
                <strong>{r.name}</strong>
                <span className="note any-break">{r.path ? `A copy of ${homeShort(r.path)}` : r.offer && !r.cloned && !copied.includes(r.name) ? 'Not copied yet' : "Toil UI's own copy"}</span>
              </Radio>
            ))}
          </RadioGroup>
        )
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
      {nothingFound ? (
        // Nothing found is one line; a heading is for findings someone has to read.
        <p className="note" data-findings="none">
          Nothing in the way: no open blocker, no other agent nearby.
        </p>
      ) : waiting && !cloneSaid ? (
        <p className="note">Checking…</p>
      ) : (
        (shown.length > 0 || findingsError || cloneSaid) && (
          <section className="assign-found" aria-labelledby="assign-found">
            <h3 id="assign-found">What Toil UI found before the start</h3>
            {waiting && <p className="note">Checking…</p>}
            {found}
          </section>
        )
      )}
      {queuedPlan && (
        <Checkbox className="check" isSelected={dropPlan} onChange={setDropPlan} data-drop-plan={queuedPlan}>
          <span className="box" aria-hidden="true">
            {dropPlan ? <CheckIcon size={14} /> : null}
          </span>
          Take the queued Plan off the queue
        </Checkbox>
      )}
      <p className="note">
        It runs on your own AI subscription, {list.settings.concurrent === 1 ? 'one at a time' : `${list.settings.concurrent} at a time`}, for up to {list.settings.timeLimitMinutes} minutes.
      </p>
      {list.settings.problem && <p className="failure">{list.settings.problem}</p>}
      {api?.disabled && <p className="failure">{api.disabled}</p>}
      {checking && (
        <p className="note" role="status" data-refine-checking="">
          Checking {key} against the ticket rules first…
        </p>
      )}
      {problem && (
        <p role="alert" className="failure">
          {problem}
        </p>
      )}
      <div className="assign-actions assign-actions--sticky">
        {code ? (
          // No agent starts on this press: it opens the screen that says what the run can reach, where the start is.
          <Button type="submit" className="btn btn--accent" isDisabled={!canSend} data-assign-next="">
            Continue
          </Button>
        ) : (
          <Button type="submit" className="btn btn--accent" isDisabled={!canSend} data-assign-start="">
            <AgentMark />
            {checking ? 'Checking…' : busy ? 'Sending…' : start || chosen ? 'Start' : 'Send to AI agent'}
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
export function AssignModal({ item, start, mode, repo, direct = false, isOpen, onOpenChange, onDone }: { item: Pick<WorkItem, 'id' | 'title'>; start?: Assignment; /** The step the form opens on. */ mode?: AssignMode | undefined; /** The repository it opens on. */ repo?: string | null | undefined; /** Straight to the consent screen, for a next-step button. */ direct?: boolean; isOpen?: boolean; onOpenChange?: (open: boolean) => void; onDone?: (a: Assignment) => void }) {
  const controlled = isOpen === undefined ? {} : { isOpen, ...(onOpenChange ? { onOpenChange } : {}) };
  const done = onDone ?? ((a: Assignment) => void (window.location.hash = assignmentHref(a.toilProject, a.id)));
  return (
    <ModalOverlay className="feedback-overlay" data-backdrop="" isDismissable {...controlled}>
      <Modal className="feedback-modal">
        <Dialog className="feedback-dialog" aria-labelledby="assign-title">
          {({ close }) => <AssignBody item={item} {...(start ? { start } : {})} mode={mode} repo={repo} direct={direct} close={close} onDone={done} />}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function AssignBody({ item, start, mode, repo, direct, close, onDone }: { item: Pick<WorkItem, 'id' | 'title'>; start?: Assignment; mode?: AssignMode | undefined; repo?: string | null | undefined; direct: boolean; close: () => void; onDone: (a: Assignment) => void }) {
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
  if (list) return <AssignForm item={item} list={list} {...(start ? { start } : {})} mode={mode} repo={repo} direct={direct} close={close} onDone={onDone} />;
  return (
    <div className="assign-form">
      <Heading slot="title" level={2} id="assign-title">
        Send to AI agent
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

/** "Send to AI agent" for one item, and the dialog it opens. Absent where nothing can be assigned. */
export function AssignButton({ item }: { item: Pick<WorkItem, 'id' | 'title'> }) {
  const { assignments: api } = useData();
  if (!api) return null;
  return (
    <DialogTrigger>
      <Button className="btn" data-assign-open="">
        <AgentMark />
        Send to AI agent
      </Button>
      <AssignModal item={item} />
    </DialogTrigger>
  );
}

/**
 * "Refine with AI agent" for one item that needs more detail, or whose ticket rules nobody has judged yet: the start
 * screen, on Refine. Its Start checks the item against the rules first (./check-first.ts), so it is the only button an
 * item needs (the maintainer's call, 2026-12-15): one that meets them ends Ready with nothing to ask. One button where
 * the item's Ready check says what is missing, instead of one a row (principle 11): a Refine reads every check and
 * rule the item misses, so a second button for one rule would only ask for half of the same rewrite.
 */
export function RefineButton({ item, primary = false, open, onOpenChange }: { item: Pick<WorkItem, 'id' | 'title'>; primary?: boolean; /** Its dialog, held by the page, so the screen that says the item is Ready stays up once the item reads Ready and the page would hide the button. */ open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const { assignments: api, toilProject } = useData();
  const { list } = useAssignments(toilProject.name);
  if (!api) return null;
  // The item's latest Refine says what it waits on; a second Refine would only interview the person twice.
  const latest = (list?.assignments ?? []).filter((a) => a.item === item.id && a.mode === 'refine' && !a.renewedBy).reduce<Assignment | null>((n, a) => (!n || a.createdAt > n.createdAt ? a : n), null);
  const said = latest ? refineWaits(latest) : null;
  if (latest && said)
    return (
      <p className="note refine-note" data-refine-running={said.kind}>
        <span>
          <AgentMark /> {said.text}
        </span>
        <NavButton href={assignmentHref(latest.toilProject, latest.id)} size="sm" data-agent-open={latest.id}>
          {said.open}
        </NavButton>
      </p>
    );
  return (
    <DialogTrigger {...(onOpenChange ? { isOpen: open ?? false, onOpenChange } : {})}>
      <Button className={primary ? 'btn btn--accent btn--sm' : 'btn btn--sm'} data-refine-open="">
        <AgentMark />
        Refine with AI agent
      </Button>
      <AssignModal item={item} mode="refine" />
    </DialogTrigger>
  );
}

/**
 * What an item's latest Refine waits on, for the item page: under way, its questions, or a rewrite nobody has applied
 * or dismissed yet. Null once there is nothing to wait on (applied, dismissed, failed, or only questions left), and the
 * Refine button comes back.
 */
export function refineWaits(a: Pick<Assignment, 'state' | 'proposals'> & Partial<Pick<Assignment, 'interview' | 'ask'>>): { kind: 'working' | 'answers' | 'rewrite'; text: string; open: string } | null {
  if (a.state === 'queued' || a.state === 'working') return { kind: 'working', text: 'An AI agent is refining this item.', open: 'Open it' };
  if (a.state === 'failed') return null;
  if ((a.interview && !a.interview.answers) || (a.ask && !a.ask.answer)) return { kind: 'answers', text: 'Refine is waiting on your answers.', open: 'Answer the questions' };
  if (a.proposals.some(pending)) return { kind: 'rewrite', text: 'Rewrite to apply.', open: 'Open the rewrite' };
  return null;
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
 * "Fix with AI agent" on a thin or failed ticket-rule row (#657): a Refine held
 * to that rule, or to every rule of one standard the item misses ("Fix all 3").
 * The agent suggests one rewrite and interviews the person about what the item
 * doesn't say, in one form;
 * nothing changes until a person applies the proposal. Where no AI agent can
 * run here, the dialog says so and links to setting one up, as Ask does,
 * rather than offering a button that can only fail.
 */
function FixRuleForm({ item, rules, list, close }: { item: FixItem; rules: readonly RuleToFix[]; list: AssignmentList; close: () => void }) {
  const { assignments: api, toilProject, byId } = useData();
  const usable = list.adapters.filter((a) => !a.problem);
  // The Toil project's own agent, else Settings' default; with neither, the person picks (#666).
  const preferred = usable.find((a) => a.name === list.preferred)?.name ?? null;
  const [adapter, setAdapter] = useState<AssignAdapter | null>(preferred);
  // One line where an agent was chosen before; with none, the person picks (#666).
  const [pickAgent, setPickAgent] = useState(preferred === null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const canSend = Boolean(api && !api.disabled && adapter && !busy);
  const one = rules.length === 1;
  const whole = byId.get(item.id);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend || !api || !adapter) return;
    setBusy(true);
    setProblem(null);
    try {
      const standard = one ? { standard: rules[0]!.standard, rule: rules[0]!.rule } : { standard: rules[0]!.standard, rules: rules.map((r) => r.rule) };
      const a = await api.assign({ toilProject: toilProject.name, item: item.id, mode: 'refine', adapter, standard });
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
        Fix {whole ? shortKey(whole) : item.id}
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
        An AI agent asks you what the item doesn't say, then suggests a rewrite that meets {one ? 'the rule' : 'the rules'}. <strong>Nothing changes in {sourceLabel(item.source.area)} until you apply it.</strong>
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
      ) : pickAgent ? (
        <RadioGroup className="agent-adapters" value={adapter ?? ''} onChange={(v) => setAdapter(v as AssignAdapter)}>
          <Label>Which AI agent</Label>
          {usable.map((a) => (
            <Radio key={a.name} value={a.name} className="agent-choice">
              <strong>{a.label}</strong>
            </Radio>
          ))}
        </RadioGroup>
      ) : (
        <div className="assign-pick" data-assign-agent={adapter ?? ''}>
          <span className="assign-pick__label">AI agent</span>
          <span className="assign-pick__value">
            <strong>{usable.find((a) => a.name === adapter)?.label ?? adapter}</strong>
          </span>
          {usable.length > 1 ? (
            <Button className="btn btn--sm btn--quiet assign-pick__change" onPress={() => setPickAgent(true)} aria-label="Change the AI agent" data-change-agent="">
              Change
            </Button>
          ) : (
            <span />
          )}
          <p className="note assign-pick__note">On your own AI subscription, for up to {list.settings.timeLimitMinutes} minutes.</p>
        </div>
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
    api.list(toilProject.name).then(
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
      .map((a) => ({ key: a.id, label: `${modeInfo(a.mode, plain.on).label} ${a.item.slice(a.item.indexOf(':') + 1)} on ${a.adapter ? ADAPTER_NAME[a.adapter] : 'no AI agent'}, ${STATE_LABEL[a.state].toLowerCase()}: ${a.stale!.text}`, skip: renewRefusal(a), run: () => api.renew(a.id) })),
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
