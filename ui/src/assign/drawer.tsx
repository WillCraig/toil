/**
 * One agent's work on one item, in a drawer over the board or whichever of the toil project's pages asked for it
 * (#697). It took the assignment page's place: an agent's work is read beside the board it came from, and the address
 * says so (`?agent=<assignment id>`), so a notice, a bookmark or a colleague's link opens the same drawer.
 *
 * What it shows first depends on where the run is (principle 11, one focus):
 *
 * - **working**: the session as it happens, the agent's own "doing now" line and the transcript's latest lines, which
 *   arrive one by one from the server's event stream and follow the newest unless the person scrolled up;
 * - **a question** the run stopped on: the question, the answers it offered, a field for another, and Send, which
 *   starts the agent again and says so;
 * - **finished**: how the agent says it went, then the changes it proposes, each applied or dismissed on a press;
 * - **failed**: what went wrong and what to do about it, which never leaves the screen (principle 4).
 *
 * Then, one layer down: what Toil UI found before the start, the plan and where it is kept, the branch with its diff
 * and the presses that commit and push it, and the one button for the step that follows. The whole transcript, what
 * the run started on, its run details (the task's folder among them), a stale run's renewal and the earlier questions
 * each open on request. What a button does is in its tooltip, never in a sentence beside it (principle 11).
 *
 * Nothing here writes on its own. Apply, Commit, Push, keeping a plan and sending an answer each ask the server to do
 * one thing it already holds, on this press, and what came of it is said beside the control that was pressed
 * (principle 4): the drawer scrolls, so a failure reported at its top would be a failure nobody saw. The case file, moved from the archive to the desk, with the signature
 * line still at the bottom of every page.
 */

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Button,
  Input,
  Label,
  TextArea,
  TextField,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { currentQuery } from "../address.ts";
import { noteApplied } from "../applied.ts";
import { AgentMark } from "../components/agent-mark.tsx";
import { SummaryChevron } from "../components/disclosure.tsx";
import { EditLink, Help, InfoTip } from "../components/help.tsx";
import { ExternalLink } from "../components/external-link.tsx";
import { HELP, helpHref } from "../help.ts";
import {
  AnswerText,
  Cited,
  ItemHrefContext,
  ItemLink,
} from "../components/items.tsx";
import { Path, Scroller, Url } from "../components/layout.tsx";
import { NavButton } from "../components/nav-button.tsx";
import { StaleChip, StaleNote } from "../components/stale.tsx";
import { UsageFooter } from "../components/usage.tsx";
import { useData } from "../data.ts";
import {
  AGENT_SETTINGS_HREF,
  dateTime,
  day,
  peekHref,
  shortKey,
  sourceLabel,
  unagentHref,
} from "../format.ts";
import { usePlain } from "../plain-words.ts";
import { matches, typingIn } from "../shortcuts.ts";
import { motionWelcome } from "../motion.ts";
import type { DrawerPress } from "../format.ts";
import { nextStep, stepLabel } from "./card.ts";
import { DrawerJourney } from "./journey-strip.tsx";
import {
  clock,
  journey,
  plannedByRefine,
  remoteHost,
  reviewUrl,
  stepStateText,
} from "./journey.ts";
import { useAssignmentRecord, useAssignments, useReadsReady } from "./live.ts";
import {
  ADAPTER_NAME,
  MAX_INTERVIEW_ANSWER,
  commitMessage,
  OUTCOME_LABEL,
  PLAN_STORAGE_INFO,
  answerWords,
  applyResultText,
  liveLine,
  modeInfo,
  noteRepeatsQuestion,
  pending,
  renewRefusal,
  changesItem,
  rewriteOf,
  rewriteWaits,
  runMs,
  runText,
  worksInCode,
  writesPlan,
  type Assignment,
  type AssignmentRecord,
  type AssignMode,
  type Branch,
  type InterviewAnswer,
  type InterviewQuestion,
  type Plan,
  type TranscriptEntry,
} from "./model.ts";
import { AssignedCard, CheckAgain } from "./proposals.tsx";
import { RulesCheckLine, checkFor, missedRuleLines } from "./rules-check.tsx";
import { markSeen } from "./seen.ts";
import {
  AssignModal,
  RefineSettingsButton,
  Findings,
  StateChip,
  assignmentHref,
  usageText,
} from "./views.tsx";
import "./assign.css";

const when = (iso: string | null) => (iso ? dateTime(iso) : "not yet");
/** How many of the transcript's latest lines the live session shows; the whole of it is one step further in. */
export const LIVE_LINES = 40;
/** How near the bottom the live session has to be scrolled for a new line to keep it there. */
const FOLLOW_PX = 32;

/** A half-typed answer, by assignment: kept outside the form, so closing the drawer to look something up doesn't lose it. Gone once it is sent, and with the page. */
const drafts = new Map<string, string>();
/** An interview's answers as the person is giving them, by assignment, kept like `drafts` while the drawer closes and opens. */
const interviewDrafts = new Map<string, InterviewAnswer[]>();

/** What came of a press, and which control it belongs beside: `head` for the drawer's own actions, else the part's name. */
interface Said {
  at: string;
  ok: boolean;
  text: string;
}

/** The outcome of a press, where that press was made: a failure as an alert, a success as a status. Nothing while there is none for this control. */
function Outcome({ said, at }: { said: Said | null; at: string }) {
  if (!said || said.at !== at) return null;
  return (
    <p
      className={`agent-said ${said.ok ? "note" : "failure"}`}
      role={said.ok ? "status" : "alert"}
      data-agent-outcome={at}
    >
      {said.text}
    </p>
  );
}

/** Item links inside the drawer open that item's drawer over the same page; closing it comes back to this one. */
function PeekFromHere({ children }: { children: ReactNode }) {
  const here = typeof window === "undefined" ? "#/" : window.location.hash;
  return (
    <ItemHrefContext.Provider value={(_d, id) => peekHref(here, id)}>
      {children}
    </ItemHrefContext.Provider>
  );
}

/** A button with what it does one hover or keyboard focus away, in the app's own tooltip: the sentence that used to sit beside it. */
function Tipped({ tip, children }: { tip: string; children: ReactElement }) {
  return (
    <TooltipTrigger delay={300} closeDelay={150}>
      {children}
      <Tooltip className="help-tooltip" offset={6}>
        {tip}
      </Tooltip>
    </TooltipTrigger>
  );
}

/** The drawer's frame: the item's key, Close, and the title that takes focus when it opens. */
function Frame({
  id,
  label,
  title,
  children,
}: {
  id: string;
  label: ReactNode;
  title: ReactNode;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const here = typeof window === "undefined" ? "#/" : window.location.hash;
  const close = unagentHref(here);
  useEffect(() => {
    heading.current?.focus();
    // An item's drawer that was open over this one hands focus back to the page as it closes; this one then takes it again.
    const again = setTimeout(() => {
      if (
        heading.current &&
        !heading.current.closest("aside")?.contains(document.activeElement)
      )
        heading.current.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (!typingIn(e.target) && matches("drawerClose", e))
        window.location.hash = close;
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(again);
      window.removeEventListener("keydown", onKey);
      // Focus goes back to what opened the drawer (the card's row, the panel's card), once the page behind has drawn.
      setTimeout(() => {
        const q = currentQuery();
        if (q.has("agent") || q.has("item")) return;
        document
          .querySelector<HTMLElement>(`[data-agent-open="${CSS.escape(id)}"]`)
          ?.focus();
      });
    };
  }, [id, close]);
  return (
    <aside
      className="item-drawer agent-drawer"
      aria-labelledby="agent-drawer-title"
      data-agent-drawer={id}
    >
      <div className="drawer__top">
        <span className="drawer__key">{label}</span>
        <span className="drawer__actions">
          <a
            className="btn btn--small"
            href={close}
            aria-label="Close the drawer"
            data-drawer-close=""
          >
            Close
          </a>
        </span>
      </div>
      <h2
        id="agent-drawer-title"
        ref={heading}
        tabIndex={-1}
        className="drawer__title"
      >
        {title}
      </h2>
      {children}
    </aside>
  );
}

/** The drawer for one assignment, beside the view; Escape or Close goes back to the view alone. */
export function AgentDrawer({ id }: { id: string }) {
  const { toilProject, assignments: api } = useData();
  const { record, problem, reload, reread } = useAssignmentRecord(id);
  if (!api || (problem && !record)) {
    return (
      <Frame id={id} label="AI agent" title="No such agent run">
        <p className="error" role="alert">
          {problem ?? "This view has no agent runs."}
        </p>
        <p className="note">
          It may belong to another Toil project, or have been removed. The AI
          agents panel lists the ones {toilProject.name} has.
        </p>
      </Frame>
    );
  }
  if (!record) {
    return (
      <Frame id={id} label="AI agent" title="Reading its work…">
        <p className="note">One moment.</p>
      </Frame>
    );
  }
  return (
    <Loaded a={record} reload={reload} reread={reread} problem={problem} />
  );
}

/** A step that ran, as the line that points to it says it. */
const PAST: Record<AssignMode, string> = {
  refine: "Refined",
  plan: "Planned",
  implement: "Implemented",
  verify: "Verified",
  investigate: "Investigated",
};
/** What the next-step button starts, for its tooltip. */
const NEXT_TIP: Record<AssignMode, string> = {
  refine: "An agent reads the item and asks what it leaves open.",
  plan: "An agent writes the build plan from the item, its links and the code.",
  implement:
    "An agent builds it from this plan, in a copy of the code of its own.",
  verify: "An agent builds, tests and tries out what the branch holds.",
  investigate: "An agent reads around the item and reports.",
};

/** Where in the drawer each press a next action can name is, so the drawer opens scrolled to it with focus on it. */
const PRESS_AT: Record<DrawerPress, string> = {
  commit: "[data-commit]",
  push: "[data-push]",
  apply: "[data-apply]",
  answer:
    "[data-agent-interview] input, [data-agent-interview] textarea, [data-agent-ask] input, [data-agent-ask] textarea",
  keep: "[data-keep-plan]",
  start: "[data-agent-start]",
};
const isPress = (v: string | null): v is DrawerPress =>
  v !== null && Object.hasOwn(PRESS_AT, v);

/** Brings one press of an open drawer into view and focus; false while it isn't drawn yet. */
function bringPress(id: string, press: DrawerPress): boolean {
  const el = document.querySelector<HTMLElement>(
    `[data-agent-drawer="${CSS.escape(id)}"] :is(${PRESS_AT[press]})`,
  );
  if (!el) return false;
  el.scrollIntoView?.({
    block: "center",
    behavior: motionWelcome() ? "smooth" : "auto",
  });
  el.focus({ preventScroll: true });
  return true;
}

function Loaded({
  a,
  reload: reloadRecord,
  reread,
  problem,
}: {
  a: AssignmentRecord;
  reload: () => void;
  reread: () => Promise<void>;
  problem: string | null;
}) {
  const { assignments, now, byId, preview } = useData();
  const api = assignments!;
  const plain = usePlain();
  const { reload: reloadList, list } = useAssignments(a.toilProject);
  const readsReady = useReadsReady(a.item);
  const [said, setSaid] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [next, setNext] = useState<AssignMode | null>(null);
  const reload = () => (reloadRecord(), reloadList());

  // A finished run that somebody has opened is no longer news on its card.
  useEffect(() => {
    if (a.state === "done" || a.state === "failed") markSeen(a.id);
  }, [a.id, a.state]);

  // Opened from a next action that names a press ("Commit the change", `?press=commit`): once that press is drawn, the
  // drawer scrolls to it and puts focus on it, after the title took focus on opening (#709). Once only, per run and press.
  const brought = useRef<string | null>(null);
  useEffect(() => {
    const press = currentQuery().get("press");
    if (!isPress(press) || brought.current === `${a.id}:${press}`) return;
    const t = setTimeout(() => {
      if (bringPress(a.id, press)) brought.current = `${a.id}:${press}`;
    }, 50);
    return () => clearTimeout(t);
  });

  // `at` is the control the press was made on, where its outcome is said. `what` is the line to show once the call
  // returns: a fixed sentence, or one read from the assignment it returned, which may say the press came to nothing
  // (an Apply toil refused comes back as an assignment, not as an error).
  const act = async (
    at: string,
    what:
      string | ((after: Assignment) => string | { ok: boolean; text: string }),
    run: () => Promise<Assignment>,
  ) => {
    setBusy(true);
    setSaid(null);
    try {
      const after = await run();
      const came = typeof what === "string" ? what : what(after);
      setSaid(
        typeof came === "string"
          ? { at, ok: true, text: came }
          : { at, ...came },
      );
    } catch (e) {
      setSaid({
        at,
        ok: false,
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      reloadList();
      // The buttons stay off until the record has been read again, so a second press can't act on what the first one just changed.
      await reread();
      setBusy(false);
    }
  };

  const item = byId.get(a.item);
  const waitingStart = a.state === "queued" && a.waiting === "start";
  const inRun = a.state === "working" || a.state === "queued";
  const asked = a.ask && !a.ask.answer ? a.ask : null;
  const interview = a.interview && !a.interview.answers ? a.interview : null;
  // What leads: a proposal waits and none was applied, so nothing has changed and the next step is the reader's.
  const open = a.proposals.filter((p) => p.status === "pending");
  const appliedOnes = a.proposals.filter((p) => p.status === "applied");
  const waitsOnYou = open.length > 0 && appliedOnes.length === 0;
  // A proposal still to apply or dismiss: Apply and Dismiss settle the run, so Mark reviewed waits until none is left.
  const unsettled = a.proposals.some(pending);
  // A Refine (not a fix held to rules): what nobody could answer is "still unknown", and refining again can settle it.
  const refining = a.mode === "refine" && !a.rules?.length;
  // Every proposal applied: the change is made, and the drawer says so rather than how to make it.
  const everyApplied =
    a.proposals.length > 0 && appliedOnes.length === a.proposals.length;
  // A plan or a rule fix ends in the change to review, so its proposals lead, above the questions and what the agent said; elsewhere the report leads.
  const proposalsFirst =
    a.mode === "plan" || a.mode === "refine" || Boolean(a.rules?.length);
  const area = item?.source.area;
  const tracker = area ? sourceLabel(area) : "the tracker";
  const who = a.adapter ? ADAPTER_NAME[a.adapter] : "the agent";
  const code = worksInCode(a.mode);
  const nameOf = (id: string) => {
    const it = byId.get(id);
    return it ? `${sourceLabel(it.source.area)} ${shortKey(it)}` : id;
  };
  const sample = preview
    ? " This is sample data, so nothing was written anywhere."
    : "";
  const following = nextStep(a);
  // Where the item stands: the step after this one may have run already, and then the drawer says so rather than offer it again.
  const j = journey(list?.assignments ?? [], a.item, { ready: readsReady });
  const after = following
    ? (j.steps.find((s) => s.step === following.mode) ?? null)
    : null;
  // A later run that failed doesn't count: the step is offered again.
  const takenUp =
    after?.run &&
    after.run.id !== a.id &&
    after.run.createdAt > a.createdAt &&
    after.state !== "failed"
      ? after
      : null;
  // A Plan still queued for an item that has a plan already (a Refine wrote it): taking it off is the likely press.
  const planned =
    a.mode === "plan" && a.state === "queued"
      ? (list?.assignments.find(
          (x) =>
            x.item === a.item &&
            x.id !== a.id &&
            (plannedByRefine(x) ||
              (x.mode === "plan" && Boolean(x.plan) && x.state !== "failed")),
        ) ?? null)
      : null;
  const verified =
    a.mode === "implement" &&
    j.steps[3]!.state === "done" &&
    Boolean(j.steps[3]!.run && j.steps[3]!.run.createdAt > a.createdAt);
  const refused = renewRefusal(a);
  const canRenew = Boolean(a.stale && !refused);
  // The rewrite of the item, and how it stands against the ticket rules: each rule it misses is also still unknown.
  const rewrite = rewriteOf(a);
  const check = rewrite ? checkFor(a, rewrite.id) : null;
  const missedRules = missedRuleLines(check);
  const unknowns = [...a.questions, ...missedRules];
  // Where the task's copy of the code is: one step in, under Run details, since the branch is what a person acts on.
  const folder = a.branch?.folder ?? a.worktree?.folder ?? null;

  const markReviewed = (at: string) => (
    <Button
      className="btn"
      onPress={() => act(at, "Marked reviewed.", () => api.finish(a.id))}
      isDisabled={busy}
    >
      Mark reviewed
    </Button>
  );
  // One name for a waiting rewrite of the item on every screen (#709): its heading says what it is and whether it waits.
  const rewriteWaiting = rewriteWaits(a);
  const proposalsHeading = rewriteWaiting
    ? "Rewrite to apply"
    : open.length > 0
      ? "Changes to apply"
      : a.proposals.some((p) => p.status === "applied" && changesItem(a, p))
        ? "Rewrite applied"
        : everyApplied
          ? "Applied"
          : "What it proposed";
  const proposals = a.proposals.length > 0 && (
    <section className="proposals" aria-labelledby="assign-proposals">
      <h3 id="assign-proposals">{proposalsHeading}</h3>
      <p className="note" data-proposals-lede="">
        {/* Before anything is applied the head already says nothing has changed; once all is applied, the lede says where the change went; only a drawer part-way through needs the reminder. */}
        {everyApplied
          ? preview
            ? appliedOnes.length === 1
              ? "The change is applied in this sample."
              : "The changes are applied in this sample."
            : appliedOnes.length === 1
              ? `The applied change is in ${tracker}.`
              : `The applied changes are in ${tracker}.`
          : `Each change the agent proposes.${waitsOnYou || open.length === 0 ? "" : ` Nothing changes in ${tracker} until you press Apply.`}`}{" "}
        <Help
          topic="proposal"
          note="Apply runs its toil command through the write gate: the connection needs writes on, and this press is the call's allow-write."
        />
      </p>
      {a.proposals.map((p) => (
        <Fragment key={p.id}>
          {/* Above its card, so "the card below says why" is true of a refusal, and beside the Apply that was pressed. */}
          <Outcome said={said} at={`proposal:${p.id}`} />
          <AssignedCard
            // A note that only asks a QUESTION: line again is said once, on the Questions card below (#657, round 5).
            p={
              noteRepeatsQuestion(p.note, a.questions)
                ? { ...p, note: null }
                : p
            }
            tracker={tracker}
            quiet={Boolean(a.rules?.length)}
            busy={busy}
            onApply={() =>
              act(
                `proposal:${p.id}`,
                (after) => {
                  const done = after.proposals.find((x) => x.id === p.id);
                  if (done?.status === "applied" && done.outcome?.ok)
                    noteApplied(`assignment:${a.id}/${p.id}`, done.outcome.at);
                  return {
                    ok: done?.status === "applied",
                    text: applyResultText(after, p.id, p.title),
                  };
                },
                () => api.apply(a.id, p.id),
              )
            }
            onDismiss={() =>
              act(`proposal:${p.id}`, `Dismissed: ${p.title}.`, () =>
                api.dismiss(a.id, p.id),
              )
            }
            recheck={
              a.rules?.length && p.id === appliedOnes[0]?.id ? (
                <CheckAgain a={a} />
              ) : null
            }
            after={
              <>
                {p.id === rewrite?.id && (
                  <>
                    <Outcome said={said} at="rules-check" />
                    <RulesCheckLine
                      a={a}
                      check={check}
                      toilProject={a.toilProject}
                      busy={busy}
                      onCheck={
                        api.checkRules
                          ? () =>
                              act(
                                "rules-check",
                                "Checking the rewrite against the ticket rules.",
                                () => api.checkRules!(a.id),
                              )
                          : undefined
                      }
                    />
                  </>
                )}
                {p.id === a.proposals[0]!.id && writesPlan(a) && !inRun ? (
                  <PlanLine a={a} />
                ) : null}
              </>
            }
          />
        </Fragment>
      ))}
    </section>
  );

  return (
    <Frame
      id={a.id}
      // The item's key is the way to the item itself: its own drawer opens over this one, and closing it comes back.
      label={
        <PeekFromHere>
          <ItemLink id={a.item} />
        </PeekFromHere>
      }
      title={a.itemTitle}
    >
      <PeekFromHere>
        {/* Each part ends with its own separator and stays whole, so a narrow drawer never starts a line with an orphan dot. */}
        <p className="item-meta" data-agent-meta="">
          <StateChip a={a} /> {a.stale && !a.renewedBy && <StaleChip />}{" "}
          <span className="agent-meta__part">
            <strong data-agent-step="">
              {a.rules?.length ? "Fix with AI agent" : stepLabel(a, plain.on)}
            </strong>{" "}
            ·
          </span>{" "}
          <span className="agent-meta__part">
            {a.adapter ? ADAPTER_NAME[a.adapter] : "no AI agent chosen yet"}{" "}
            <EditLink
              href={AGENT_SETTINGS_HREF}
              label="Edit the agent settings"
            />{" "}
            ·
          </span>{" "}
          <span>started by you</span>
        </p>
        <DrawerJourney item={a.item} current={a.id} />
        {a.rules?.length ? (
          <p data-assignment-rule="">
            To meet{" "}
            {a.rules.length === 1 ? "the ticket rule" : "the ticket rules"}{" "}
            {a.rules.map((r, i) => (
              <Fragment key={r.rule}>
                {i > 0 && (i === a.rules!.length - 1 ? " and " : ", ")}
                <strong>{r.name}</strong>
              </Fragment>
            ))}
            .
          </p>
        ) : null}
        {waitsOnYou && !asked && !interview && (
          <p className="assign-lead" data-assignment-lead="">
            Nothing has changed yet:{" "}
            {rewriteWaiting
              ? "the rewrite waits for you to apply it."
              : open.length === 1
                ? "its change waits for you to apply it."
                : "its changes wait for you to apply the ones you want."}
          </p>
        )}
        {problem && (
          <p className="failure" role="alert">
            Toil UI couldn't read this again: {problem}
          </p>
        )}

        {/* A failure and its fix never leave the screen (principle 4). */}
        {a.stop && (
          <p
            role="note"
            className={
              a.stop.reason === "injection" ? "assign-warn" : "failure"
            }
            data-agent-stop=""
          >
            {a.stop.message} {a.stop.fix}
          </p>
        )}

        {planned && (
          <p className="assign-lead" data-already-planned={planned.id}>
            {planned.mode === "refine"
              ? "A plan was already written by Refine"
              : "A plan was already written"}{" "}
            {clock(planned.endedAt ?? planned.createdAt, now)}. Take this one
            off the queue, unless you want the plan written again.
          </p>
        )}
        <div className="assign-actions">
          {inRun && planned && (
            <Button
              className="btn btn--accent"
              onPress={() =>
                act("head", "Taken off the queue.", () => api.cancel(a.id))
              }
              isDisabled={busy}
              data-agent-stop-run=""
            >
              Take off the queue
            </Button>
          )}
          {waitingStart && (
            <Button
              className={planned ? "btn" : "btn btn--accent"}
              onPress={() => setStarting(true)}
              isDisabled={busy}
              data-agent-start=""
            >
              <AgentMark />
              Start…
            </Button>
          )}
          {inRun && !planned && (
            <Button
              className="btn"
              onPress={() =>
                act(
                  "head",
                  a.state === "working"
                    ? "Stopping it."
                    : "Taken off the queue.",
                  () => api.cancel(a.id),
                )
              }
              isDisabled={busy}
              data-agent-stop-run=""
            >
              {a.state === "working" ? "Stop" : "Take off the queue"}
            </Button>
          )}
          {/* While a change waits, the top action takes the person to it: Apply comes before any step that follows (#709). */}
          {open.length > 0 && !asked && !interview && !inRun && (
            <Button
              className="btn btn--accent"
              onPress={() => bringPress(a.id, "apply")}
              data-review-apply=""
            >
              Review and apply
            </Button>
          )}
          {a.state === "needs-you" &&
            !proposalsFirst &&
            !asked &&
            !interview &&
            !unsettled &&
            markReviewed("head")}
          {/* The head's own presses are said here; a press further down the drawer is said beside its control. */}
          <span
            className={said?.at === "head" && !said.ok ? "failure" : "note"}
            role="status"
            data-agent-said=""
          >
            {said?.at === "head" ? said.text : ""}
          </span>
        </div>
        {waitingStart && (
          <AssignModal
            item={{ id: a.item, title: a.itemTitle }}
            start={a}
            isOpen={starting}
            onOpenChange={setStarting}
            onDone={reload}
          />
        )}

        {a.state === "working" && (
          <LiveSession
            a={a}
            line={
              a.live?.trim() ||
              liveLine(a, nameOf, (id) => byId.get(id)?.parent ?? null)
            }
          />
        )}
        {a.state === "queued" && (
          <p className="assign-live" role="status" data-assignment-live="">
            {waitingStart
              ? "Renewed, and waiting for you. Nothing runs until you press Start."
              : a.answered?.length || a.interviewed?.length
                ? "Your answers are in. It starts again as soon as a slot is free."
                : "Waiting for a free slot."}
          </p>
        )}

        {asked && (
          <AskForm
            a={a}
            busy={busy}
            who={who}
            code={code}
            said={said}
            onSend={(text) =>
              act(
                "ask",
                () => {
                  drafts.delete(a.id);
                  return `Sent. ${who} starts again with your answer.`;
                },
                () => api.answer!(a.id, text),
              )
            }
            canSend={Boolean(api.answer)}
          />
        )}
        {/* Once the answer is in, the form is gone, and what came of it is said where the form was. */}
        {/* "Sent" is true only until the run comes back; after that the drawer shows what came of it. */}
        {!asked && (inRun || said?.ok === false) && (
          <Outcome said={said} at="ask" />
        )}
        {interview && (
          <InterviewForm
            a={a}
            questions={interview.questions}
            busy={busy}
            who={who}
            said={said}
            canSend={Boolean(api.interview)}
            onSend={(answers) =>
              act(
                "interview",
                () => {
                  interviewDrafts.delete(a.id);
                  return `Sent. ${who} starts again with your answers.`;
                },
                () => api.interview!(a.id, answers),
              )
            }
          />
        )}
        {!interview && (inRun || said?.ok === false) && (
          <Outcome said={said} at="interview" />
        )}

        {a.summary && !inRun && (
          <section
            className="agent-summary"
            aria-labelledby="agent-summary"
            data-agent-summary={a.summary.outcome}
          >
            <h3 id="agent-summary" className="drawer__label">
              How {who} says it went
            </h3>
            <p>
              {/* A Refine that came back with its rewrite did its job: what it couldn't settle is listed below as still unknown, not a partial failure. */}
              {/* Once applied, the item itself changed, so the outcome says so rather than that a rewrite is ready (#709). */}
              {refining && rewrite?.status === "applied" ? (
                <strong className="agent-outcome agent-outcome--ready" data-rewrite-applied="">
                  Rewrite applied.
                </strong>
              ) : refining && rewrite && a.summary.outcome === "partial" ? (
                <strong className="agent-outcome agent-outcome--ready">
                  Rewrite ready.
                </strong>
              ) : (
                <strong
                  className={`agent-outcome agent-outcome--${a.summary.outcome}`}
                >
                  {OUTCOME_LABEL[a.summary.outcome]}.
                </strong>
              )}
            </p>
            <AnswerText text={a.summary.text} chips />
            {/* A Refine's checks are what to read before applying; once the rewrite is applied, they have been. */}
            {a.summary.toCheck.length > 0 && !(refining && rewrite?.status === "applied") && (
              <>
                <h4 className="agent-check">Check by hand</h4>
                <ul className="agent-check-list" data-agent-to-check="">
                  {a.summary.toCheck.map((c, i) => (
                    <li key={i}>
                      <Cited text={c} chips />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {/* The step that follows waits until every change is applied or dismissed: Apply is the next press until then (#709). */}
        {following &&
          !unsettled &&
          (takenUp ? (
            // The next step ran already: the drawer goes to it, rather than offer to run it twice.
            <p className="agent-next" data-agent-next-taken={takenUp.run!.id}>
              {takenUp.state === "done"
                ? `${PAST[following.mode]} ${clock(takenUp.at ?? takenUp.run!.createdAt, now)}.`
                : `${modeInfo(following.mode, plain.on).label}: ${stepStateText(takenUp, now).toLowerCase()}.`}{" "}
              <NavButton
                href={assignmentHref(a.toilProject, takenUp.run!.id)}
                size="sm"
                data-agent-open={takenUp.run!.id}
              >
                {takenUp.state === "done" ? "Open the result" : "Open it"}
              </NavButton>
            </p>
          ) : (
            <div
              className="assign-actions agent-next"
              data-agent-next={following.mode}
            >
              <Tipped tip={NEXT_TIP[following.mode]}>
                <Button
                  className="btn btn--accent"
                  onPress={() => setNext(following.mode)}
                  isDisabled={busy}
                >
                  <AgentMark />
                  {following.label}…
                  <span className="sr-only">
                    {" "}
                    {modeInfo(following.mode, plain.on).label} {a.itemTitle}
                  </span>
                </Button>
              </Tipped>
            </div>
          ))}
        {/* The step that follows works in the repository this one did, and opens on its yes where the rest is settled. */}
        {next && (
          <AssignModal
            item={{ id: a.item, title: a.itemTitle }}
            mode={next}
            repo={a.repo}
            direct
            isOpen
            onOpenChange={(o) => !o && setNext(null)}
          />
        )}

        {proposalsFirst && proposals}
        {proposalsFirst &&
          a.state === "needs-you" &&
          !asked &&
          !interview &&
          !unsettled && (
            <div className="assign-actions assign-actions--after">
              {markReviewed("reviewed")}
            </div>
          )}
        <Outcome said={said} at="reviewed" />

        {unknowns.length > 0 && everyApplied ? (
          // Once every change is in, the questions are no longer the reader's next step, only what the team still owes an answer on.
          <ul className="rows assign-confirm" data-still-to-confirm="">
            {unknowns.map((q, i) => (
              <li key={i} className="note">
                Still to confirm with the team: <Cited text={q} chips />
              </li>
            ))}
          </ul>
        ) : (
          unknowns.length > 0 && (
            <section className="agent-part" aria-labelledby="assign-questions">
              <h3 id="assign-questions">
                {refining ||
                (missedRules.length > 0 && a.questions.length === 0)
                  ? "Still unknown"
                  : "Questions for you"}
              </h3>
              <ul className="rows">
                {unknowns.map((q, i) => (
                  <li key={i}>
                    <Cited text={q} chips />
                  </li>
                ))}
              </ul>
              <p className="note">
                {refining
                  ? `Refine the item again to answer them, or answer them in ${tracker}.`
                  : proposalsFirst
                    ? `Answer these in ${tracker}, then ask for a new ${a.rules?.length ? "rewrite" : "plan"}.`
                    : `Answer these in ${tracker}, then send it to an agent again.`}
              </p>
            </section>
          )
        )}

        {a.report &&
          (interview ? (
            // While the questions wait, the form is the one focus: what the agent said is a press away.
            <details
              className="assign-run agent-said-fold"
              data-agent-report-fold=""
            >
              <summary>
                <SummaryChevron />
                What the agent said
              </summary>
              <ReportBody a={a} report={a.report} />
            </details>
          ) : (
            <section className="agent-part" aria-labelledby="assign-report">
              <h3 id="assign-report">
                {a.mode === "investigate" ? "Report" : "What the agent said"}
              </h3>
              <ReportBody a={a} report={a.report} />
            </section>
          ))}

        {!proposalsFirst && proposals}

        {/* Before and during the run, what was found before the start is worth reading; once it has ended, it is a detail of the run. */}
        {a.findings && a.findings.length > 0 && inRun && (
          <section
            className="agent-part assign-found"
            aria-labelledby="agent-found"
          >
            <h3 id="agent-found">What Toil UI found before the start</h3>
            <Findings findings={a.findings} />
          </section>
        )}

        {(a.plan !== undefined || a.planUnread) && !inRun && (
          <PlanPart
            a={a}
            busy={busy}
            said={said}
            {...(api.keepPlan
              ? {
                  onKeep: () =>
                    act(
                      "plan",
                      (after) =>
                        `Kept privately, as ${after.plan?.name ?? "a file in Toil UI's data folder"}.${sample}`,
                      () => api.keepPlan!(a.id),
                    ),
                }
              : {})}
          />
        )}

        {a.branch && !(a.mode === "verify" && inRun) && (
          <BranchPart
            branch={a.branch}
            step={a.mode}
            verified={verified}
            message={item ? commitMessage(item) : null}
            busy={busy}
            said={said}
            {...(api.commit
              ? {
                  onCommit: () =>
                    act(
                      "commit",
                      (after) =>
                        `Committed on ${after.branch?.name ?? a.branch!.name}.${sample}`,
                      () => api.commit!(a.id),
                    ),
                }
              : {})}
            {...(api.push
              ? {
                  onPush: () =>
                    act(
                      "push",
                      (after) =>
                        `Pushed ${after.branch?.name ?? a.branch!.name}.${sample}`,
                      () => api.push!(a.id),
                    ),
                }
              : {})}
          />
        )}
        {!a.branch && a.worktree && !inRun && code && (
          <p className="note" data-agent-worktree="">
            Its work is on <code>{a.worktree.branch}</code>, in a copy of{" "}
            {a.worktree.repo} of its own.
          </p>
        )}

        {(a.renews || a.renewedBy) && (
          <p className="note">
            {a.renews && (
              <>
                This renews an earlier run on the same item, which started on
                older instructions; what it left was in this run's prompt.{" "}
                <NavButton
                  href={assignmentHref(a.toilProject, a.renews)}
                  kind="quiet"
                  size="sm"
                >
                  Open the earlier one
                </NavButton>{" "}
              </>
            )}
            {a.renewedBy && (
              <>
                Renewed as a fresh run on today's instructions.{" "}
                <NavButton
                  href={assignmentHref(a.toilProject, a.renewedBy)}
                  kind="quiet"
                  size="sm"
                >
                  Open it
                </NavButton>
              </>
            )}
          </p>
        )}

        {a.stale && (
          <details
            className="assign-run stale-block"
            data-agent-stale=""
            open={canRenew || undefined}
          >
            <summary>
              <SummaryChevron />
              {plain.pw(
                "Stale: started on older instructions",
                "Out of date: started before an update",
              )}
            </summary>
            <StaleNote stale={a.stale} />
            <p className="note">
              {refused ??
                (code
                  ? "Renew starts a fresh run on today's instructions, with what this run left as context. It runs commands, so it waits for your Start and your yes to its sandbox. This one stays as it is."
                  : "Renew starts it again as a fresh run on today's instructions, with what this run left as context. This one stays as it is.")}
            </p>
            {canRenew && (
              <Button
                className="btn btn--accent"
                onPress={() =>
                  act("renew", "Renewed.", async () => {
                    const fresh = await api.renew(a.id);
                    window.location.hash = assignmentHref(
                      fresh.toilProject,
                      fresh.id,
                    );
                    return fresh;
                  })
                }
                isDisabled={busy}
                data-renew=""
              >
                <AgentMark />
                Renew
              </Button>
            )}
            <Outcome said={said} at="renew" />
          </details>
        )}

        {(a.interviewed?.some((r) => r.answers) ?? false) && (
          <details className="assign-run" data-agent-interviewed="">
            <summary>
              <SummaryChevron />
              Your earlier answers (
              {a
                .interviewed!.filter((r) => r.answers)
                .reduce((n, r) => n + r.questions.length, 0)}
              )
            </summary>
            <ol className="assign-lines">
              {a
                .interviewed!.filter((r) => r.answers)
                .flatMap((r, n) =>
                  r.questions.map((q, i) => (
                    <li key={`${n}-${i}`} className="assign-line">
                      <p>
                        <Cited text={q.question} />
                      </p>
                      <p>
                        <strong>You answered:</strong>{" "}
                        {answerWords(
                          q,
                          r.answers!.items[i] ?? { kind: "unknown", text: "" },
                        )}{" "}
                        <span className="note">
                          ({dateTime(r.answers!.at)})
                        </span>
                      </p>
                    </li>
                  )),
                )}
            </ol>
          </details>
        )}

        {(a.answered?.length ?? 0) > 0 && (
          <details className="assign-run" data-agent-answered="">
            <summary>
              <SummaryChevron />
              Earlier questions and answers ({a.answered!.length})
            </summary>
            <ol className="assign-lines">
              {a.answered!.map((q, i) => (
                <li key={i} className="assign-line">
                  <p>
                    <span className="note">{dateTime(q.at)}</span>{" "}
                    <Cited text={q.question} />
                  </p>
                  <p>
                    <strong>You answered:</strong>{" "}
                    {q.answer?.text ?? "nothing yet"}{" "}
                    {q.answer && (
                      <span className="note">({dateTime(q.answer.at)})</span>
                    )}
                  </p>
                </li>
              ))}
            </ol>
          </details>
        )}

        {/* While it works, the live session above is the transcript's latest lines; the whole of it is offered only once it is longer than that, or the run has ended. */}
        {a.transcript.length > 0 &&
          (a.state !== "working" || a.transcript.length > LIVE_LINES) && (
            <details className="assign-transcript">
              <summary>
                <SummaryChevron />
                Transcript (
                {a.transcript.length === 1
                  ? "1 line"
                  : `${a.transcript.length} lines`}
                )
              </summary>
              <ol className="assign-lines">
                {a.transcript.map((t, i) => (
                  <li key={i} className={`assign-line assign-line--${t.kind}`}>
                    <p>
                      <span className="note">{dateTime(t.at)}</span>{" "}
                      <strong>{t.title}</strong>
                    </p>
                    {t.detail && (
                      <pre className="assign-detail">
                        <code>{t.detail}</code>
                      </pre>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          )}

        {/* While it runs, the live session is the one focus; the evidence opens once the run has ended. */}
        {a.startedOn && !inRun && <StartedOn a={a} />}

        <details className="assign-run" data-assignment-run="">
          <summary>
            <SummaryChevron />
            Run details
          </summary>
          <p className="note">
            Created {when(a.createdAt)}; started {when(a.startedAt)};{" "}
            {a.endedAt ? `ended ${when(a.endedAt)}` : "still going"}; ran{" "}
            {runText(a.ranMs ?? runMs(a, now))}
            {(a.runs ?? 1) > 1 ? ` over ${a.runs} runs` : ""}; {usageText(a)}.{" "}
            {modeInfo(a.mode, plain.on).changes}
          </p>
          {folder && (
            <div className="agent-where" data-agent-folder="">
              <p className="note">The task's own folder on this computer:</p>
              <Path value={folder} what="folder" />
            </div>
          )}
          {a.consent && (
            <p className="note">
              You agreed to its sandbox {dateTime(a.consent.at)}.
            </p>
          )}
          {a.findings && a.findings.length > 0 && !inRun && (
            <section
              className="assign-found"
              aria-labelledby="agent-found"
              data-run-findings=""
            >
              <h4 id="agent-found">What Toil UI found before the start</h4>
              <Findings findings={a.findings} />
            </section>
          )}
          {a.stale && (
            <p className="note" data-stale-why="">
              Out of date: {a.stale.text}.
            </p>
          )}
        </details>
      </PeekFromHere>
    </Frame>
  );
}

/** What the agent said: its warnings, its words, and what the run used. */
function ReportBody({
  a,
  report,
}: {
  a: AssignmentRecord;
  report: NonNullable<AssignmentRecord["report"]>;
}) {
  return (
    <>
      {(report.warnings.length > 0 || report.unverified.length > 0) && (
        <div className="answer-checks" role="note">
          {report.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}
      {report.parts.map((p, i) => (
        <AnswerText key={i} text={p.text} chips />
      ))}
      {a.usage && <UsageFooter usage={a.usage} />}
    </>
  );
}

/**
 * One line under a planning run's Apply: what became of its build plan, whichever is true, and the press that brings
 * the plan into view. A run that doesn't plan gets no line.
 */
function PlanLine({ a }: { a: AssignmentRecord }) {
  const plan = a.plan ?? null;
  if (!plan)
    return (
      <p className="note" data-plan-line="none">
        Build plan: not written by this run, so there is nothing to implement
        from yet.
      </p>
    );
  const where = PLAN_STORAGE_INFO[plan.storage].label.toLowerCase();
  const show = () => {
    const heading = document.getElementById("agent-plan");
    heading?.scrollIntoView?.({ block: "start" });
    heading?.focus();
  };
  return (
    <p className="note" data-plan-line={plan.waiting ? "waiting" : "kept"}>
      Build plan: written,{" "}
      {plan.waiting ? `not kept ${where} yet` : `kept ${where}`}.{" "}
      <Button className="btn btn--sm" onPress={show} data-open-plan="">
        Open the plan
      </Button>
    </p>
  );
}

/**
 * The session as it happens: what the agent says it is doing, then the transcript's latest lines, newest last. A new
 * line keeps the list at its end unless the person scrolled up to read; the jump is instant, so nothing moves under
 * reduced motion that wouldn't otherwise.
 */
function LiveSession({ a, line }: { a: AssignmentRecord; line: string }) {
  const box = useRef<HTMLOListElement>(null);
  const follow = useRef(true);
  const shown = a.transcript.slice(-LIVE_LINES);
  const first = a.transcript.length - shown.length;
  useLayoutEffect(() => {
    const el = box.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [a.transcript.length]);
  return (
    <section
      className="agent-live"
      aria-labelledby="agent-live"
      data-agent-live=""
    >
      <h3 id="agent-live" className="drawer__label">
        Doing now
      </h3>
      <p
        className="assign-live"
        role="status"
        aria-live="polite"
        data-assignment-live=""
      >
        {line}
      </p>
      {shown.length > 0 && (
        <ol
          className="agent-stream"
          ref={box}
          tabIndex={0}
          aria-label="The session's latest lines"
          data-agent-stream=""
          onScroll={(e) => {
            const el = e.currentTarget;
            follow.current =
              el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_PX;
          }}
        >
          {shown.map((t, i) => (
            <StreamLine key={first + i} t={t} />
          ))}
        </ol>
      )}
    </section>
  );
}

function StreamLine({ t }: { t: TranscriptEntry }) {
  return (
    <li
      className={`agent-stream__line agent-stream__line--${t.kind}`}
      data-stream-line={t.kind}
    >
      <span className="note">{dateTime(t.at)}</span> {t.title}
    </li>
  );
}

/** The question a run stopped on: the answers it offered as buttons that fill the field, the field, and Send. */
function AskForm({
  a,
  busy,
  who,
  code,
  canSend,
  said,
  onSend,
}: {
  a: AssignmentRecord;
  busy: boolean;
  who: string;
  code: boolean;
  canSend: boolean;
  said: Said | null;
  onSend: (text: string) => void;
}) {
  const [text, setDraft] = useState(() => drafts.get(a.id) ?? "");
  const setText = (v: string) => {
    if (v) drafts.set(a.id, v);
    else drafts.delete(a.id);
    setDraft(v);
  };
  const ask = a.ask!;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() && canSend && !busy) onSend(text.trim());
  };
  return (
    <form
      className="agent-ask"
      onSubmit={submit}
      aria-labelledby="agent-ask"
      data-agent-ask=""
      noValidate
    >
      <h3 id="agent-ask" className="drawer__label">
        {who} asks <Help topic="agent-questions" />
      </h3>
      <p className="agent-ask__question">
        <Cited text={ask.question} chips />
      </p>
      {ask.options.length > 0 && (
        <div
          className="agent-ask__options"
          role="group"
          aria-label="Answers it offered"
        >
          {ask.options.map((o) => (
            <Button
              key={o}
              className="btn btn--sm"
              aria-pressed={text === o}
              onPress={() => setText(o)}
              data-ask-option=""
            >
              {o}
            </Button>
          ))}
        </div>
      )}
      <TextField className="field-text" value={text} onChange={setText}>
        <Label>Your answer</Label>
        <Input />
      </TextField>
      <div className="assign-actions">
        <Tipped
          tip={`Sending your answer starts ${who} again${code ? ", in its sandbox" : ""}.`}
        >
          <Button
            type="submit"
            className="btn btn--accent"
            isDisabled={busy || !text.trim() || !canSend}
            data-ask-send=""
          >
            <AgentMark />
            Send
          </Button>
        </Tipped>
        <Outcome said={said} at="ask" />
      </div>
      {!canSend && (
        <p className="failure">This Toil UI can't send an answer.</p>
      )}
    </form>
  );
}

/**
 * Where an interview's suggestion came from, as a muted line under its field: an item by its tracker and key, a link
 * only where it leaves for that tracker (principle 11); anything else (a file) as code.
 */
function SourceLine({ source }: { source: string }) {
  const { byId } = useData();
  if (!/^[a-z][\w-]*:[^\s/]+$/i.test(source))
    return (
      <p className="note agent-interview__source" data-interview-source="">
        From <code className="any-break">{source}</code>
      </p>
    );
  const it = byId.get(source);
  const name = it
    ? `${sourceLabel(it.source.area)} ${shortKey(it)}`
    : source.slice(source.indexOf(":") + 1);
  return (
    <p className="note agent-interview__source" data-interview-source="">
      From {it?.url ? <ExternalLink href={it.url}>{name}</ExternalLink> : name}
    </p>
  );
}

/**
 * One answer's starting point: the suggestion where there is one, else an empty field, which is sent as "I don't know"
 * (the queue reads an empty answer so, `AssignmentQueue.interview`).
 */
const firstAnswer = (q: InterviewQuestion): InterviewAnswer =>
  q.suggestion
    ? { kind: "accept", text: q.suggestion }
    : { kind: "edit", text: "" };
/** The answer a field's text makes: the suggestion as it was is keeping it, anything else is the person's own words. */
const typed = (q: InterviewQuestion, text: string): InterviewAnswer =>
  q.suggestion && text === q.suggestion
    ? { kind: "accept", text }
    : { kind: "edit", text };

/** The interview's (i): what the form does, the docs, and the way to how Refine asks (principle 13). */
function InterviewTip() {
  const t = HELP["refine-interview"];
  return (
    <InfoTip
      label={t.title}
      tip={t.text}
      triggerProps={{ "data-help": "refine-interview" }}
    >
      <p>{t.text}</p>
      <p>
        <ExternalLink href={helpHref(t)}>
          Read more<span className="sr-only"> about {t.title} in the docs</span>
        </ExternalLink>
      </p>
      <p>
        <RefineSettingsButton />
      </p>
    </InfoTip>
  );
}

/**
 * A Refine's interview, as one form: a field a question, holding the answer the agent suggests from what it read, so
 * keeping it is doing nothing and changing it is typing. Where the suggestion came from is a muted line under it, why
 * the question is asked is its (i), and "I don't know" clears and greys the field until pressed again. A question with
 * no suggestion is an empty field, and empty is sent as "I don't know". One press sends them all.
 */
function InterviewForm({
  a,
  questions,
  busy,
  who,
  canSend,
  said,
  onSend,
}: {
  a: AssignmentRecord;
  questions: InterviewQuestion[];
  busy: boolean;
  who: string;
  canSend: boolean;
  said: Said | null;
  onSend: (answers: InterviewAnswer[]) => void;
}) {
  const [answers, setDraft] = useState<InterviewAnswer[]>(
    () => interviewDrafts.get(a.id) ?? questions.map(firstAnswer),
  );
  // What a field held before "I don't know", so the second press gives it back.
  const [held, setHeld] = useState<Record<number, InterviewAnswer>>({});
  const set = (i: number, next: InterviewAnswer) => {
    const all = questions.map((q, n) =>
      n === i ? next : (answers[n] ?? firstAnswer(q)),
    );
    interviewDrafts.set(a.id, all);
    setDraft(all);
  };
  const tooLong = answers.some((x) => x.text.length > MAX_INTERVIEW_ANSWER);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canSend && !busy && !tooLong)
      onSend(questions.map((q, i) => answers[i] ?? firstAnswer(q)));
  };
  const n = questions.length;
  return (
    <form
      className="agent-ask agent-interview"
      onSubmit={submit}
      aria-labelledby="agent-interview"
      data-agent-interview=""
      noValidate
    >
      <div className="agent-interview__head">
        <h3 id="agent-interview">
          {n === 1 ? "One question" : `${n} questions`} before the rewrite{" "}
          <span className="note">from {who}</span>
        </h3>
        <InterviewTip />
      </div>
      <ol className="agent-interview__list">
        {questions.map((q, i) => {
          const ans = answers[i] ?? firstAnswer(q);
          const unknown = ans.kind === "unknown";
          const id = `agent-interview-q${i}`;
          return (
            <li
              key={i}
              className="agent-interview__q"
              data-interview-question={i}
              data-interview-answer={ans.kind}
            >
              <div className="agent-interview__ask">
                <p className="agent-interview__question" id={id}>
                  <Cited text={q.question} chips />
                </p>
                {q.why && (
                  <InfoTip
                    label={`why question ${i + 1} is asked`}
                    tip={q.why}
                    placement="bottom end"
                    triggerProps={{ "data-interview-why": String(i) }}
                  >
                    <p>{q.why}</p>
                  </InfoTip>
                )}
              </div>
              <TextField
                className="field-text field-text--area"
                aria-labelledby={id}
                value={unknown ? "" : ans.text}
                onChange={(v) => set(i, typed(q, v))}
                isDisabled={unknown}
              >
                <TextArea
                  rows={2}
                  placeholder={
                    unknown
                      ? "I don't know"
                      : q.suggestion
                        ? undefined
                        : "Leave empty if you don't know"
                  }
                  data-interview-field=""
                />
              </TextField>
              {q.choices.some((c) => c !== ans.text) && !unknown && (
                <div
                  className="agent-ask__options"
                  role="group"
                  aria-label={`Answers it offered for question ${i + 1}`}
                >
                  {q.choices
                    .filter((c) => c !== ans.text)
                    .map((c) => (
                      <Button
                        key={c}
                        className="btn btn--sm"
                        onPress={() => set(i, typed(q, c))}
                        data-interview-choice=""
                      >
                        {c}
                      </Button>
                    ))}
                </div>
              )}
              {(q.suggestion || (q.source && ans.kind === "accept")) && (
                <div className="agent-interview__under">
                  {q.source && ans.kind === "accept" ? (
                    <SourceLine source={q.source} />
                  ) : (
                    <span />
                  )}
                  {q.suggestion && (
                    <Button
                      className="btn btn--sm btn--quiet"
                      onPress={() => {
                        if (unknown) return set(i, held[i] ?? firstAnswer(q));
                        setHeld((h) => ({ ...h, [i]: ans }));
                        set(i, { kind: "unknown", text: "" });
                      }}
                      aria-label={
                        unknown
                          ? `Undo "I don't know" for question ${i + 1}`
                          : `I don't know the answer to question ${i + 1}`
                      }
                      data-interview-unknown={unknown ? "on" : "off"}
                    >
                      {unknown ? "Undo" : "I don't know"}
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {tooLong && (
        <p className="failure">
          An answer is at most {MAX_INTERVIEW_ANSWER.toLocaleString("en-US")}{" "}
          characters.
        </p>
      )}
      <div className="assign-actions">
        <Tipped
          tip={`Sending your answers starts ${who} again: it drafts the rewrite from them. An empty answer counts as "I don't know".`}
        >
          <Button
            type="submit"
            className="btn btn--accent"
            isDisabled={busy || !canSend || tooLong}
            data-interview-send=""
          >
            <AgentMark />
            Send answers
          </Button>
        </Tipped>
        <Outcome said={said} at="interview" />
      </div>
      {!canSend && <p className="failure">This Toil UI can't send answers.</p>}
    </form>
  );
}

/** The plan: where it is kept, its text, and, while it isn't where the toil project keeps plans, why, with the press that keeps it privately instead. */
function PlanPart({
  a,
  busy,
  said,
  onKeep,
}: {
  a: AssignmentRecord;
  busy: boolean;
  said: Said | null;
  onKeep?: () => void;
}) {
  const plan: Plan | null = a.plan ?? null;
  // A Plan wrote it, and so did a Refine that planned in the same run: either way the plan is this run's own.
  const wrote = writesPlan(a);
  if (!plan) {
    if (wrote) return null;
    // A plan nobody could read is not "no plan" (principle 12): the run went on without one, and the drawer says which of the two it was.
    if (a.planUnread) {
      return (
        <p className="assign-warn" data-agent-plan="unread">
          The plan couldn't be read, so nobody knows whether there is one:{" "}
          {a.planUnread} It worked from the item alone.
        </p>
      );
    }
    return (
      <p className="note" data-agent-plan="none">
        No plan was found for this item, so it worked from the item alone.
      </p>
    );
  }
  const where = PLAN_STORAGE_INFO[plan.storage].label.toLowerCase();
  return (
    <section
      className="agent-part"
      aria-labelledby="agent-plan"
      data-agent-plan={plan.storage}
    >
      <h3 id="agent-plan" tabIndex={-1}>
        {wrote ? "The build plan" : "The plan it was given"}
      </h3>
      {plan.waiting ? (
        <div className="assign-warn" data-plan-waiting="">
          <p>
            The plan isn't kept {where} yet. {plan.waiting}
          </p>
          {onKeep && (
            <p>
              <Button
                className="btn"
                onPress={onKeep}
                isDisabled={busy}
                data-keep-plan=""
              >
                Keep it privately
              </Button>{" "}
              <span className="note">{PLAN_STORAGE_INFO.private.does}</span>
            </p>
          )}
        </div>
      ) : (
        <p className="note" data-plan-where="">
          Kept {where}: <code className="any-break">{plan.name}</code>
          {plan.storage === "repo" && a.worktree?.branch ? (
            <>
              {" "}
              on <code>{a.worktree.branch}</code>
            </>
          ) : null}
          , written{" "}
          {Number.isNaN(Date.parse(plan.date)) ? plan.date : day(plan.date)}.
        </p>
      )}
      <Outcome said={said} at="plan" />
      <details open={wrote || undefined} className="assign-run">
        <summary>
          <SummaryChevron />
          {wrote ? "Its text" : "Read it"}
        </summary>
        <pre
          className="assign-detail agent-plan__text"
          tabIndex={0}
          aria-label="The plan's text"
        >
          {plan.text}
        </pre>
      </details>
    </section>
  );
}

/**
 * The branch a code step left: what changed, the diff one press in, and the presses that commit it and push it, in
 * order. On Implement it leads with that order (verify, then commit, then push), the current step marked. On Verify it is
 * "What's next": the last step of the four hands the branch back to the person, with the commit message shown before the
 * press that records it and, once pushed, the way to open a code review on the host. Its folder is in Run details.
 */
function BranchPart({
  branch: b,
  step,
  verified,
  message,
  busy,
  said,
  onCommit,
  onPush,
}: {
  branch: Branch;
  step: AssignMode;
  verified: boolean;
  message: string | null;
  busy: boolean;
  said: Said | null;
  onCommit?: () => void;
  onPush?: () => void;
}) {
  const commits = b.commits ?? [];
  const last = commits.at(-1);
  // Commit is offered only for a change the diff shows whole: anything cut or left out would be committed unread.
  const unread = b.cut
    ? "The changes are too long to show whole here"
    : b.hidden.length
      ? `Part of the change isn't shown here (${b.hidden.join(", ")})`
      : b.diff === null && b.files.length
        ? "The changes couldn't be read"
        : null;
  const verify = step === "verify";
  const changed = b.files.length > 0 || commits.length > 0;
  // Which of verify, commit and push is next: the one press marked in the accent colour.
  const now = !changed
    ? null
    : step === "implement" && !verified
      ? "verify"
      : b.files.length > 0
        ? "commit"
        : !b.pushed && b.remote
          ? "push"
          : null;
  const review = b.pushed ? reviewUrl(b.pushed.remote, b.name) : null;
  return (
    <section
      className="agent-part"
      aria-labelledby="assign-branch"
      data-agent-branch=""
      data-branch-step={step}
    >
      {verify ? (
        <>
          <h3 id="assign-branch">What's next</h3>
          <p className="note">
            Branch <code>{b.name}</code>, in Implement's copy of {b.repo}.
          </p>
        </>
      ) : (
        <h3 id="assign-branch">
          Branch <code>{b.name}</code>
        </h3>
      )}
      {step === "implement" && changed && (
        <p className="agent-order" data-agent-order={now ?? "done"}>
          {(["verify", "commit", "push"] as const).map((w, i) => (
            <Fragment key={w}>
              {i > 0 && ", then "}
              <span
                className={w === now ? "agent-order__now" : undefined}
                aria-current={w === now ? "step" : undefined}
              >
                {i === 0 ? "Verify" : w}
              </span>
            </Fragment>
          ))}
        </p>
      )}
      <p>
        {b.files.length === 0
          ? "No uncommitted change"
          : b.files.length === 1
            ? "One changed file, not committed"
            : `${b.files.length} changed files, not committed`}
        {verify ? "" : `, in a copy of ${b.repo} of its own`}
        {b.onBranch ? "" : `, which is not on ${b.name} now`}.
      </p>
      {b.files.length > 0 && (
        <ul className="agent-check-list agent-files">
          {b.files.map((f) => (
            <li key={`${f.status}:${f.path}`}>
              <code>{f.path}</code> <span className="note">{f.status}</span>
              {b.hidden.includes(f.path) && (
                <span className="assign-stop">
                  {" "}
                  not shown in the change below
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* The files are the summary; the diff is the evidence, one press further in (principle 11, the maintainer's call, 2026-12-14). */}
      {b.diff && (
        <details className="assign-run" data-agent-diff="">
          <summary>
            <SummaryChevron />
            Read the change
          </summary>
          <Scroller label="The changes">
            <pre className="assign-diff">
              <code>{b.diff}</code>
            </pre>
          </Scroller>
        </details>
      )}
      {b.files.length > 0 &&
        (unread ? (
          <p className="note" data-commit-off="">
            {unread}, so Toil UI won't commit what you couldn't read. The task's
            folder is under Run details: look there, and commit with your own
            git.
          </p>
        ) : (
          onCommit && (
            <>
              {message && (
                // What the press records, word for word, before the press.
                <div className="agent-where" data-commit-message="">
                  <p className="note">
                    Commit records it on this computer, with this message:
                  </p>
                  <pre className="assign-message">
                    <code>{message.trimEnd()}</code>
                  </pre>
                </div>
              )}
              <div className="assign-actions">
                <Tipped tip="Commit: records this change on the task's branch, on this computer only. Nothing leaves it.">
                  <Button
                    className={now === "commit" ? "btn btn--accent" : "btn"}
                    onPress={onCommit}
                    isDisabled={busy}
                    data-commit=""
                  >
                    Commit
                  </Button>
                </Tipped>
              </div>
            </>
          )
        ))}
      {/* Said here whether or not Commit is still on screen: after a commit the button is gone, and its outcome stays where it was. */}
      <Outcome said={said} at="commit" />
      {b.files.length === 0 && commits.length === 0 && (
        <p className="note" data-commit-off="">
          It changed no file, so there is nothing to commit.
        </p>
      )}
      {last && (
        <p className="note" data-committed="">
          Committed {dateTime(last.at)}
          {last.commit ? (
            <>
              {" "}
              as <code>{last.commit.slice(0, 10)}</code>
            </>
          ) : null}
          {commits.length > 1
            ? `, the latest of ${commits.length} commits`
            : ""}
          .
        </p>
      )}
      {b.pushed ? (
        <div className="agent-where" data-pushed="">
          <p className="note">Pushed {dateTime(b.pushed.at)} to:</p>
          <Url value={b.pushed.remote} what="the remote" />
          {review ? (
            <p>
              <ExternalLink href={review} data-review-link="">
                Open a code review
              </ExternalLink>
            </p>
          ) : (
            <p className="note" data-review-how="">
              Open a code review for <code>{b.name}</code> on{" "}
              {remoteHost(b.pushed.remote)}, from the repository's page there.
            </p>
          )}
        </div>
      ) : (
        commits.length > 0 &&
        b.files.length === 0 &&
        (b.remote ? (
          <div className="agent-push" data-push-to="">
            {/* The address on a line of its own, so a narrow drawer keeps its Copy on screen. */}
            <p>
              Push sends <code>{b.name}</code> to this address, with your own
              git and its sign-in:
            </p>
            {/* Whole, wrapped as it needs, since the press sends the branch there: truncating comes only after the push. */}
            <Url value={b.remote} what="the remote" whole />
            {onPush && (
              <div className="assign-actions">
                <Tipped tip="Push: sends the branch to the address shown, so others can see it and a code review can be opened.">
                  <Button
                    className={now === "push" ? "btn btn--accent" : "btn"}
                    onPress={onPush}
                    isDisabled={busy}
                    data-push=""
                  >
                    Push
                  </Button>
                </Tipped>
              </div>
            )}
          </div>
        ) : b.remote === null ? (
          <p className="note" data-push-off="">
            There is nowhere to push to: this Toil project names no remote for{" "}
            {b.repo}. The work stays on this computer, in the task's folder
            under Run details.
          </p>
        ) : null)
      )}
      <Outcome said={said} at="push" />
    </section>
  );
}

function StartedOn({ a }: { a: AssignmentRecord }) {
  const on = a.startedOn!;
  return (
    <details className="assign-record">
      {/* The summary is a flex row, which drops the browser's own triangle: without the chevron it read as a heading over nothing. */}
      <summary>
        <SummaryChevron />
        What this run started on
      </summary>
      <dl className="fields">
        <dt>toil</dt>
        <dd>{on.toil}</dd>
        <dt>Toil UI</dt>
        <dd>{on.toilUi}</dd>
        <dt>AI agent</dt>
        <dd>
          {ADAPTER_NAME[on.adapter]}, {on.model ?? "model not named"}
        </dd>
        <dt>Skills</dt>
        <dd>
          {on.skills.length
            ? on.skills.join(", ")
            : "none: Toil UI gives the agent its tools and prompt only"}
        </dd>
        <dt>Tools</dt>
        <dd className="any-break">{on.tools.join(", ")}</dd>
        <dt>Toil project</dt>
        <dd className="any-break">
          {on.toilProject.name},{" "}
          <code>{on.toilProject.fingerprint ?? "unread"}</code>
        </dd>
        <dt>Item</dt>
        <dd className="any-break">
          {on.item.id}, updated{" "}
          {on.item.updated ? dateTime(on.item.updated) : "at an unknown time"},{" "}
          <code>{on.item.fingerprint}</code>
        </dd>
        <dt>Prompt</dt>
        <dd className="any-break">
          <code>{on.prompt}</code>
        </dd>
        <dt>Install fingerprint</dt>
        <dd className="any-break">
          {on.fingerprint ? (
            <>
              toil {on.fingerprint.toil.version} at{" "}
              {on.fingerprint.toil.commit?.slice(0, 7) ??
                "an unrecorded commit"}
              , Toil UI {on.fingerprint.toilUi.version} at{" "}
              {on.fingerprint.toilUi.commit?.slice(0, 7) ??
                "an unrecorded commit"}
              ; skills{" "}
              {Object.entries(on.fingerprint.skills)
                .map(([area, hash]) => `${area} ${hash.slice(0, 12)}`)
                .join(", ") || "none"}
              ; Toil project{" "}
              <code>
                {on.fingerprint.toilProject?.slice(0, 12) ?? "unread"}
              </code>
              ; prompts <code>{on.fingerprint.prompts.slice(0, 12)}</code>
            </>
          ) : (
            "not recorded: this run started before Toil UI recorded one, so it is never called stale"
          )}
        </dd>
      </dl>
      <p className="note">
        Fingerprints are SHA-256 of what the run read, so a later look can tell
        whether the item, the Toil project or the prompt has changed since.
      </p>
    </details>
  );
}
