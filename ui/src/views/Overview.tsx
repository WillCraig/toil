/**
 * A toil project's home (#494, replacing #394's Overview): the briefing, one layer
 * at a time. The status sentence first, as the biggest text (#552), one line
 * on why and at most three cards for what needs attention; then, behind "Show
 * the full briefing", the recommendation as a sentence and the reasons behind
 * it, each one line, the first open; each item a row that opens its drawer;
 * what is on track counted, not listed; and, one step in, anything the
 * toil project's focus left out or the code flagged that Analyze didn't mention.
 * The numbers wait behind a fold. Every card is a drill-in (#657), and the
 * board is one "Open the board" button away: the tracker shows the board
 * already, so it is never this page's focus. Beside it, Hidden blockers and
 * Ticket rules open the Backlog's sections where those AI agent runs start; they
 * only navigate, and start nothing. Analyze writes it when its latest answer is current;
 * otherwise code does, and the page says which (principle 4). Get a briefing is
 * on the headline's own row, beside the briefing it replaces, and the new one lands
 * in this place (#567); the latest and earlier ones are a step in, at the top of the
 * full briefing and at `…/summary/briefings`. The Stand-up
 * card and three small charts (views/summary-charts.tsx), each a link to its
 * full page, wait behind "Stand-up and charts" (UI-9, UI-10), closed until someone opens
 * it and remembered in this browser; red alerts and what couldn't be read stay
 * above it (principle 4). Briefing notes, with the appendix stapled to the back
 * rather than the front.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, DialogTrigger, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { Sparkline } from '../components/charts.tsx';
import { ChevronDownIcon, ChevronRightIcon } from '../components/icons.tsx';
import { briefingSource, Customize, PeekLinks, useBriefing } from '../components/briefing.tsx';
import { useChatScope } from '../components/ask.tsx';
import { ANALYZE } from '../agent.ts';
import { SummaryCharts } from './summary-charts.tsx';
import { useBriefingPrefs } from '../briefing-prefs.ts';
import { AnswerHero, ExtraCard, NeedsAttention } from '../components/summary.tsx';
import { NavButton } from '../components/nav-button.tsx';
import { FixRuleButton } from '../assign/views.tsx';
import { firstToFix, lineWhat, ruleLines } from '../rules.ts';
import { blockedBesidesRules } from '../model/readiness.ts';
import { answerOf, cardsOf, contextOf } from '../model/summary.ts';
import { parseRoute } from '../App.tsx';
import { Help } from '../components/help.tsx';
import { Cited, PrLink } from '../components/items.tsx';
import { useData, useDerived } from '../data.ts';
import { analysesHref, analysisHref, backlogHref, boardHref, commandCenterHref, itemHref, peekHref, personText, prsHref, relativeTime, shortKey, sourceLabel, toilProjectEditHref } from '../format.ts';
import { whoText } from '../components/analysis.tsx';
import { useViewedAt } from '../components/relative-time.tsx';
import { Empty, EmptyButton, TrackerAction } from '../components/empty.tsx';
import { burnup } from '../model/burnup.ts';
import { sprintPoints } from '../model/sprint.ts';
import { aging, cycleTimes, throughput } from '../model/flow.ts';
import { WAITING_LABEL, daysText, openQueue } from '../model/prs.ts';
import type { BriefingReason } from '../model/briefing.ts';
import { useSkins, useWords } from '../skins.tsx';
import { usePlain } from '../plain-words.ts';
import { StandupCard } from '../components/standup-card.tsx';
import { Aging, CycleTime, SprintDetail, Throughput } from './Flow.tsx';
import { Splittable } from './split-modal.tsx';
import { homeShort } from '../home-path.ts';
import { AgentMark } from '../components/agent-mark.tsx';
import { SummaryChevron } from '../components/disclosure.tsx';

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Where "Stand-up and charts" is remembered in this browser: open or closed, closed until someone opens it. */
const MORE_KEY = 'toil-ui.summary-more';

const moreRemembered = (): boolean => {
  try {
    return localStorage.getItem(MORE_KEY) === 'open';
  } catch {
    return false;
  }
};

export function Overview() {
  const { toilProject, byId, now, worklog, sync, unsynced, rules } = useData();
  const { health: h, insights: p } = useDerived();
  const view = useBriefing();
  const prefs = useBriefingPrefs();
  const plain = usePlain();
  // Closed on every visit: the Summary's focus is the status and what needs attention. Only a finished Get a briefing, or a red line's jump, opens it.
  const [fullOpen, setFullOpen] = useState(false);
  // The stand-up and the charts are a step in (UI-9, UI-10): closed until someone opens them, then as they left it.
  const [moreOpen, setMoreOpen] = useState(moreRemembered);
  const toggleMore = () => {
    const next = !moreOpen;
    setMoreOpen(next);
    try {
      localStorage.setItem(MORE_KEY, next ? 'open' : 'closed');
    } catch {
      // Not remembered; it still holds for this visit.
    }
  };
  // Worked out once per briefing and clock, from the models the full briefing below reads, so the two can't disagree.
  const { answer, cards } = useMemo(() => {
    const c = contextOf({ d: toilProject, now, byId, h, p, view, plain: plain.on, unread: unsynced === true, ...(rules ? { rules: rules.reading } : {}) });
    return { answer: answerOf(c), cards: cardsOf(c) };
  }, [toilProject, now, byId, h, p, view, plain.on, unsynced, rules]);
  // Customize never hides a red reason (principle 4 outranks a layout preference). The fold can close over it, so a red reason no card tells is a line outside the fold (alerts, below).
  const shown = view.reasons.filter((r) => r.severity === 'danger' || !prefs.hidden.includes(r.lens));
  const hidden = view.reasons.length - shown.length;
  // The red reasons no card above already tells: the biggest risk is the first reason, and the other two cards are the blocked and waiting lenses.
  const covered = new Set<string>([cards.some((c) => c.id === 'risk') ? (view.reasons[0]?.lens ?? '') : '', cards.some((c) => c.id === 'blocked') ? 'blocked' : '', cards.some((c) => c.id === 'review') ? 'waiting' : '']);
  const alerts = view.reasons.filter((r) => r.severity === 'danger' && !covered.has(r.lens));
  // A load check with no limit to check against becomes its own action in the row under the cards; the rest stay together.
  const noLimit = view.unchecked.find((u) => u.lens === 'load') ?? null;
  const unchecked = view.unchecked.filter((u) => u !== noLimit);
  const here = typeof window === 'undefined' ? '#/' : window.location.hash;
  // Whose settings tuned this briefing, whenever a toil project tunes it (#494): its file, and whether it's the reader's own.
  const tuned = toilProject.analyze && Object.keys(toilProject.analyze).length ? toilProject.origin : null;
  return (
    <section className="briefing" aria-label="Briefing" data-rec-source={view.by === 'analyze' ? 'analysis' : 'code'}>
      {/* Who worked it out is muted words after the line on why, by code or by an AI agent, the whole sentence in its tooltip, so
          the source never leaves the screen (principle 4). Get a briefing shares the row of "How was this worked out?"; the
          latest and earlier briefings are a step in, inside the full briefing, and the palette and their own address reach them too. */}
      <AnswerHero
        answer={answer}
        badge={view.by === 'analyze' ? { text: 'By an AI agent', title: briefingSource(view, plain.on), by: 'analyze' } : { text: plain.on ? 'No AI agent used' : 'No agent used', title: briefingSource(view, plain.on) }}
        actions={<GetBriefing view={view} onWritten={() => setFullOpen(true)} />}
      />
      {/* A sprint not read yet sits beside the action that reads it (principle 12). */}
      {unsynced && sync && (
        <div className="sum-drill" data-sync-first="">
          <EmptyButton onPress={sync}>Sync now</EmptyButton>
        </div>
      )}
      {view.stale && (
        <p className="briefing__meta">
          <span className="briefing__by source">{view.stale}</span>
        </p>
      )}
      {/* A briefing that didn't parse, or named items this toil project lacks, is said up here: a layout fold never hides it. */}
      {view.problems.map((p) => (
        <p key={p} className="briefing__warning" role="note">
          {p}
        </p>
      ))}
      {view.unknown.length > 0 && (
        <p className="briefing__warning" role="note">
          {plain.pw('Analyze', 'The briefing')} named {view.unknown.length === 1 ? 'an item' : `${view.unknown.length} items`} that {view.unknown.length === 1 ? "isn't" : "aren't"} {"this Toil project's"}: <code>{view.unknown.join(', ')}</code>. Treat {view.unknown.length === 1 ? 'it' : 'them'} as unverified.
        </p>
      )}
      <NeedsAttention cards={cards} extra={<TicketRulesCard />} />
      {/* One row of quiet steps under the cards (#657): a load check that couldn't run for want of a limit is its own action, said as
          not set (never as nobody over it, principle 12), and the board one press away beside it. */}
      <div className="sum-drill">
        {noLimit && (
          <p className="sum-drill__note" data-no-limit="">
            <span className="reason__dot" aria-hidden="true" />
            <span>
              <b>Load not checked.</b> {noLimit.note} Press “Set a work-in-progress limit” to set one and check load; “Open the board” only opens the board.
            </span>
            <NavButton href={toilProjectEditHref(toilProject.name, 'wip')} kind="secondary" size="sm">
              Set a work-in-progress limit
            </NavButton>
          </p>
        )}
        <NavButton href={boardHref(toilProject.name)} kind="secondary" size="sm" data-open-board="">
          Open the board
        </NavButton>
        {/* The two headline AI features each run on a Backlog section: these open it, and the agent starts only on a press there. */}
        <NavButton href={backlogHref(toilProject.name, 'hidden-blockers')} kind="secondary" size="sm" data-open-hidden-blockers="">
          Hidden blockers
        </NavButton>
        <NavButton href={backlogHref(toilProject.name, 'rules')} kind="secondary" size="sm" data-open-rules="">
          Ticket rules
        </NavButton>
      </div>
      {/* What principle 4 keeps on screen when the fold is closed: a red reason no card covers, and what couldn't be read. */}
      {(alerts.length > 0 || unchecked.length > 0 || view.partlyChecked.length > 0) && (
        <div className="reasons briefing__alerts" data-alerts="">
          {alerts.map((r) => (
            <p key={r.lens} className="reason reason--line" data-alert={r.lens}>
              <span className="reason__dot reason__dot--danger" aria-hidden="true" />
              <button type="button" className="reason__jump" onClick={() => showReason(r.lens, setFullOpen)}>
                <b>{r.label}</b>
                {r.items.length > 0 && <span className="reason__count">{r.items.length}</span>}
                <span className="sr-only">, show it in the full briefing</span>
              </button>
            </p>
          ))}
          {/* A lens that didn't run and one that ran with items it couldn't test are different news, so each has its own line. */}
          {(
            [
              ['unchecked', "Couldn't check.", unchecked],
              ['partly-checked', 'Partly checked.', view.partlyChecked],
            ] as const
          ).map(
            ([id, heading, list]) =>
              list.length > 0 && (
                <details key={id} className="reason" data-unchecked={id === 'unchecked' ? '' : undefined} data-partly-checked={id === 'partly-checked' ? '' : undefined}>
                  <summary>
                    <span className="reason__dot" aria-hidden="true" />
                    <span className="reason__title">
                      <b>{heading}</b> <span>{list.map((u) => u.label).join(', ')}</span>
                    </span>
                  </summary>
                  <div className="reason__body">
                    {list.map((u) => (
                      <p key={u.label}>
                        {u.label}: {u.note}
                      </p>
                    ))}
                  </div>
                </details>
              ),
          )}
        </div>
      )}
      {/* The two folds, named for what they hold, each opening its own body below. Drawn as disclosure rows, a chevron and
          words with no frame, so opening something here reads apart from the framed buttons above that go somewhere. */}
      <div className="summary-folds" data-folds="">
        <Button className="btn btn--quiet btn--sm briefing__toggle" aria-expanded={moreOpen} aria-controls="summary-more-body" onPress={toggleMore} data-more-toggle="">
          {moreOpen ? <ChevronDownIcon size={16} /> : <ChevronRightIcon size={16} />}
          {worklog ? 'Stand-up and charts' : 'Charts'}
        </Button>
        <Button className="btn btn--quiet btn--sm briefing__toggle" aria-expanded={fullOpen} aria-controls="full-briefing-body" onPress={() => setFullOpen((o) => !o)} data-full-toggle="">
          {fullOpen ? <ChevronDownIcon size={16} /> : <ChevronRightIcon size={16} />}
          Full briefing
        </Button>
      </div>
      <div className="briefing__more" data-more="">
        {/* Drawn only when open: the stand-up reads the worklog, and nobody asked for it yet. */}
        <div id="summary-more-body" className="briefing__more-body" hidden={!moreOpen}>
          {moreOpen && (
            <>
              {worklog && <StandupCard api={worklog} />}
              <SummaryCharts />
            </>
          )}
        </div>
      </div>
      <div className="briefing__full" data-full-briefing="">
        {/* Hidden, not left out of the page: it renders as a closed details did, and an item shown from a line outside it can open it. */}
        <div id="full-briefing-body" className="briefing__full-body" hidden={!fullOpen}>
        <BriefingLinks view={view} />
        {tuned && (
          <p className="briefing__meta">
            <span className="source" data-focus-from="">
              {plain.pw('Analyze settings', 'Briefing settings')} from {homeShort(tuned.file)}, {tuned.adopted ? 'your own Toil project' : "a Toil project you haven't adopted"}
            </span>
          </p>
        )}
        <Links page={prefs.opensIn === 'page'}>
          <h2 className="sr-only">Recommendation</h2>
          <p className="briefing__head">{view.recommendation ? <Cited text={view.recommendation} /> : 'Nothing needs anyone right now.'}</p>
        <section aria-labelledby="why-title">
          <div className="briefing__labelrow">
            <h2 id="why-title" className="briefing__label">
              Why <Help topic="briefing" />
            </h2>
            <Customize lenses={view.reasons.filter((r) => r.severity !== 'danger').map((r) => ({ lens: r.lens, label: r.label }))} />
          </div>
          <div className="reasons">
            {shown.map((r, i) => (
              <Reason key={`${r.lens}-${i}`} reason={r} open={i === 0 && prefs.firstOpen} here={here} />
            ))}
            <div className="reason reason--quiet">
              <p className="reason__line">
                <span className="reason__dot reason__dot--ok" aria-hidden="true" />
                <span className="reason__title">
                  <b>On track.</b> <span>{plain.text(view.onTrack)}</span>
                  {hidden > 0 && <span> {hidden === 1 ? 'One reason is' : `${hidden} reasons are`} hidden under Customize.</span>}
                </span>
              </p>
            </div>
            {view.leftOut.length > 0 && (
              <details className="reason" data-left-out="">
                <summary>
                  <span className="reason__dot" aria-hidden="true" />
                  <span className="reason__title">
                    <b>{"Left out by the Toil project's focus."}</b> <span>{plain.pw('Analyze set these aside because of "leave out".', 'The briefing set these aside because of "leave out".')}</span>
                  </span>
                  <span className="reason__count">{view.leftOut.length}</span>
                </summary>
                <div className="reason__body">{view.leftOut.map((l) => <Row key={l.id} id={l.id} note={l.why} here={here} />)}</div>
              </details>
            )}
            {view.notMentioned.length > 0 && (
              <details className="reason" data-not-mentioned="">
                <summary>
                  <span className="reason__dot reason__dot--warn" aria-hidden="true" />
                  <span className="reason__title">
                    <b>{plain.pw('Flagged by code, not in the briefing.', "Flagged by the app's rules, not in the briefing.")}</b> <span>{plain.pw("Analyze didn't mention these.", "The briefing didn't mention these.")}</span>
                  </span>
                  <span className="reason__count">{view.notMentioned.length}</span>
                </summary>
                <div className="reason__body">{view.notMentioned.map((i) => <Row key={i.id} id={i.id} note={i.why} here={here} />)}</div>
              </details>
            )}
          </div>
        </section>
        {view.changed.length > 0 && (
          <section aria-labelledby="changed-title">
            <h2 id="changed-title" className="briefing__label">
              Since the last briefing
            </h2>
            <ul className="rows">
              {view.changed.map((c, i) => (
                <li key={i}>
                  <Cited text={c} />
                </li>
              ))}
            </ul>
          </section>
        )}
        </Links>
        <details className="briefing__numbers" open={prefs.numbersOpen}>
          <summary><SummaryChevron />The numbers</summary>
          <MetricStrip />
        </details>
        </div>
      </div>
    </section>
  );
}

/**
 * The Ticket rules card (#657): the rule the AI agent judged the open items to miss most, as one line, the card a button
 * to the Backlog's Ready check filtered to those items, and Fix with AI agent for the first of them, a small secondary button: the card is
 * already a button, so it never carries a second primary (#657). Absent while no verdict says an item misses a rule; a
 * read that failed says so on the card (principle 4); rules not read or not judged yet show nothing here, and the
 * Backlog's Rules section says so beside Find items to refine.
 */
function TicketRulesCard() {
  const { toilProject, rules } = useData();
  if (rules?.reading.state === 'failed') {
    return <ExtraCard id="rules" tone="danger" kicker="Ticket rules" title="Couldn't read the ticket rules" why={rules.reading.message ?? 'The read failed.'} href={backlogHref(toilProject.name, 'rules')} />;
  }
  const reading = rules?.reading.state === 'read' ? rules.reading : null;
  if (!reading) return null;
  const open = toilProject.items.filter((i) => i.statusCategory !== 'DONE');
  const lines = ruleLines(reading, open).filter((r) => r.miss > 0).sort((a, b) => b.miss - a.miss);
  const top = lines[0];
  if (!top) return null;
  // The first open item judged to miss the top line's rules that could start once it meets them (one another item blocks
  // can't, so it leads only when every one is blocked), and every rule of that standard it misses: what Fix with AI agent asks to rewrite.
  const byItem = new Map(toilProject.items.map((i) => [i.id, i]));
  const item = firstToFix(reading, top.standard, open, (id) => {
    const it = byItem.get(id);
    return it ? blockedBesidesRules(it, toilProject.readiness, byItem) : false;
  });
  const text = (rule: string) => reading.standards.find((st) => st.name === top.standard)?.rules.find((r) => r.id === rule)?.text ?? null;
  const fix = item ? (reading.byItem.get(item.id) ?? []).filter((v) => v.standard === top.standard && v.verdict === 'missed').map((v) => ({ standard: v.standard, rule: v.rule, name: v.name, text: text(v.rule), reason: v.reason })) : [];
  const more = lines.length - 1;
  return (
    <ExtraCard
      id="rules"
      tone="warn"
      kicker="Ticket rules"
      title={`${top.miss} ${top.miss === 1 ? 'item misses' : 'items miss'} ${lineWhat(top)}`}
      why={item ? `As your AI agent judged them. The first is ${shortKey(item)} ${item.title}.` : 'As your AI agent judged them; the Backlog lists them.'}
      {...(more > 0 ? { more: `and ${more} more ${more === 1 ? 'rule' : 'rules'} missed` } : {})}
      href={`${commandCenterHref(toilProject.name)}?rule=${encodeURIComponent(top.ref)}`}
      action={item && fix.length ? <FixRuleButton item={item} rules={fix} /> : undefined}
    />
  );
}

/**
 * Get a briefing, where the briefing is (#567): the button on the headline's own row, and the result landing here. Pressing it asks
 * the agent (the same Analyze the Ask bar runs); when the answer is kept the briefing above is the new one, the full briefing opens (the only time it opens by itself)
 * on it, and the status beside the button is a two-word confirmation (the line on why says by whom). A run that fails says so here, not only in the chat.
 * One button, and no tab to look for the result in.
 */
function GetBriefing({ view, onWritten }: { view: ReturnType<typeof useBriefing>; onWritten: () => void }) {
  const chat = useChatScope();
  const plain = usePlain();
  const running = chat?.turns.find((t) => t.analyze && !t.done) ?? null;
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  // The analysis on screen when it was asked, so the one that replaces it is known when it arrives.
  const asked = useRef<{ was: string | null } | null>(null);
  const seen = useRef<string | null>(null);
  const label = plain.pw('Analyze now', 'Get a briefing');
  const id = view.analysis?.id ?? null;
  useEffect(() => {
    const ask = asked.current;
    if (ask && id && id !== ask.was) {
      asked.current = null;
      onWritten();
      // The line on why already says who wrote it; this is only the confirmation, read aloud.
      setSaid({ ok: true, text: 'Briefing updated' });
      // The fold opens on the next paint; the briefing is then brought into view and the keyboard put on it.
      setTimeout(() => {
        const d = document.querySelector<HTMLElement>('[data-full-briefing]');
        d?.scrollIntoView?.({ block: 'start' });
        d?.querySelector<HTMLElement>('[data-full-toggle]')?.focus({ preventScroll: true });
      }, 50);
    }
    seen.current = id;
  }, [id, view.analysis]);
  // A run that ended in an error is said here too: the chat holds the whole message.
  const failed = !running && asked.current ? chat?.turns.filter((t) => t.analyze && t.done && t.error).at(-1) : undefined;
  useEffect(() => {
    if (failed?.error) {
      asked.current = null;
      setSaid({ ok: false, text: failed.error });
    }
  }, [failed]);
  if (!chat) return null;
  return (
    <span className="briefing__actions" data-briefing-actions="">
      <Button
        className="btn btn--secondary btn--sm"
        isDisabled={chat.busy}
        onPress={() => {
          asked.current = { was: seen.current };
          setSaid(null);
          void chat.ask(ANALYZE, plain.pw('Analyze', 'Get a briefing'));
        }}
        data-get-briefing=""
      >
        <AgentMark />
        {running ? 'Writing the briefing…' : label}
      </Button>
      {said && (
        <span className={said.ok ? 'note' : 'failure'} role="status" data-briefing-said="">
          {said.text}
        </span>
      )}
    </span>
  );
}

/**
 * The latest briefing an AI agent wrote, and the earlier ones, a step in at the top of the full briefing (#714): one row of
 * quiet links, not a row of buttons over the headline. Each is also in the command palette and at its own address.
 */
function BriefingLinks({ view }: { view: ReturnType<typeof useBriefing> }) {
  const chat = useChatScope();
  const plain = usePlain();
  const viewedAt = useViewedAt();
  const { toilProject } = useData();
  const list = chat?.history.list ?? null;
  const earlier = list ? list.length - (view.by === 'analyze' ? 1 : 0) : 0;
  if (!view.analysis && earlier <= 0) return null;
  return (
    <p className="briefing__history" data-briefing-history="">
      {view.analysis && (
        <NavButton
          href={analysisHref(toilProject.name, view.analysis.id)}
          kind="quiet"
          size="sm"
          data-rec-analysis=""
          title={`Written by an AI agent, ${whoText(view.analysis)}, ${relativeTime(view.analysis.at, viewedAt)}.`}
        >
          View latest briefing
        </NavButton>
      )}
      {earlier > 0 && (
        <NavButton href={analysesHref(toilProject.name)} kind="quiet" size="sm" data-earlier-briefings="">
          {plain.pw('Earlier analyses', 'Earlier briefings')} ({earlier})
        </NavButton>
      )}
    </p>
  );
}

/** Opens the full briefing and the reason a line outside it names, and puts the keyboard on it. */
function showReason(lens: string, open: (v: boolean) => void) {
  open(true);
  setTimeout(() => {
    const d = document.querySelector<HTMLDetailsElement>(`details[data-reason="${CSS.escape(lens)}"]`);
    if (!d) return;
    d.open = true;
    d.scrollIntoView({ block: 'center' });
    d.querySelector('summary')?.focus();
  });
}

/** Item links on the briefing: to the drawer, unless the person chose the item's page under Customize. */
function Links({ page, children }: { page: boolean; children: ReactNode }) {
  return page ? <>{children}</> : <PeekLinks>{children}</PeekLinks>;
}

/** One reason: a line, folded; open, its items as rows that open the drawer, or its text. */
function Reason({ reason: r, open, here }: { reason: BriefingReason; open: boolean; here: string }) {
  return (
    <details className="reason" open={open} data-reason={r.lens}>
      <summary>
        <span className={`reason__dot reason__dot--${r.severity}`} aria-hidden="true" />
        <span className="reason__title">
          <b>{r.label}.</b> <span>{r.line}</span>
        </span>
        {r.items.length > 0 && <span className="reason__count">{r.items.length}</span>}
      </summary>
      <div className="reason__body">
        {r.text && (
          <p>
            <Cited text={r.text} />
          </p>
        )}
        {r.items.map((i) => (
          <Row key={i.id} id={i.id} here={here} />
        ))}
      </div>
    </details>
  );
}

/** One item as a row: key, title and who, opening its drawer; a note under it when there's one to give. */
function Row({ id, here, note }: { id: string; here: string; note?: string }) {
  const { byId, toilProject } = useData();
  const { opensIn } = useBriefingPrefs();
  const item = byId.get(id);
  const current = parseRoute(here).peek === id;
  return (
    <>
      <a className="reason-row" href={opensIn === 'page' ? itemHref(toilProject.name, id) : peekHref(here, id)} aria-current={current ? 'true' : undefined} data-row={id}>
        <span className="reason-row__key">{item ? `${sourceLabel(item.source.area)} ${shortKey(item)}` : id}</span>
        <span className="reason-row__title">{item?.title ?? 'Not in this Toil project'}</span>
        <span className="reason-row__who">{item ? personText(item.assignee) : ''}</span>
      </a>
      {note && (
        <p className="note">
          <Cited text={note} />
        </p>
      )}
    </>
  );
}

/** One metric: its name, its figure in words, a sparkline, and, pressed, its full chart in a dialog. */
function Metric({ id, label, value, unit, spark, title, children }: { id: string; label: string; value: string; unit: string; spark: ReactNode; title: string; children: ReactNode | ((close: () => void) => ReactNode) }) {
  return (
    <li className="metric">
      <DialogTrigger>
        {/* Its name is its visible words, then what pressing does, so voice control finds it by what it shows (WCAG 2.5.3). */}
        <Button className="metric__button" data-metric={id}>
          <span className="metric__label">{label}</span>{' '}
          <span className="metric__figure">
            <span className="metric__value">{value}</span> <span className="metric__unit">{unit}</span>
          </span>
          <span className="sr-only">, show the full chart</span>
          {spark}
        </Button>
        <ModalOverlay className="feedback-overlay" data-backdrop="" isDismissable>
          <Modal className="feedback-modal chart-modal">
            <Dialog className="feedback-dialog chart-dialog">
              {({ close }) => (
                <div className="chart-dialog__body">
                  <div className="chart-dialog__head">
                    <Heading slot="title">{title}</Heading>
                    <Button className="btn btn--small" onPress={close} data-chart-close="">
                      Close
                    </Button>
                  </div>
                  {typeof children === 'function' ? children(close) : children}
                </div>
              )}
            </Dialog>
          </Modal>
        </ModalOverlay>
      </DialogTrigger>
    </li>
  );
}

/** The metrics as sparklines (#394): burn-up, throughput, cycle time, aging work in progress and pull request wait. */
function MetricStrip() {
  const { toilProject, now, byId, sync } = useData();
  const { health: h, insights: p } = useDerived();
  const words = useWords();
  const { pw } = usePlain();
  // A theme's sprint dressing (Harvest's calendar) hangs on the sprint wherever it shows.
  const { Panel: PanelSkin } = useSkins();
  // Worked out once per toil project and clock: the chat above re-renders the page as each answer streams in.
  const { b, t, cycles, ages, queue } = useMemo(
    () => ({
      b: h ? burnup(h, now) : null,
      t: throughput(toilProject.items, now),
      cycles: cycleTimes(toilProject.items).known.sort((x, y) => (x.end < y.end ? -1 : 1)),
      ages: aging(toilProject.items, now).known,
      queue: openQueue(toilProject.pullRequests ?? [], byId, now).filter((r) => r.wait.on !== 'draft'),
    }),
    [h, toilProject, now, byId],
  );
  // A sprint whose items have no points read has no burn-up figure: a dash, not 0 of 0 (#652).
  const read = h ? sprintPoints(h) !== null : false;
  const last = read ? b?.days.at(-1) : undefined;
  const full = t.weeks.filter((w) => !w.partial);
  const mean = full.length ? full.reduce((n, w) => n + w.items.length, 0) / full.length : 0;
  const waits = queue.map((r) => r.wait.days ?? 0);
  const longest = waits.length ? Math.max(...waits) : 0;
  return (
    <section className="overview-metrics" aria-labelledby="metrics-title">
      <h2 id="metrics-title" className="sr-only">
        Metrics
      </h2>
      <ul className="metric-strip">
        <Metric
          id="burnup"
          label={pw('Burn-up', 'Points done')}
          value={last ? `${last.done} of ${last.scope}` : h ? '–' : 'No sprint'}
          unit={last ? 'points' : h ? 'no points read' : ''}
          spark={<Sparkline values={read ? (b?.days.map((d) => d.done) ?? []) : []} against={read ? (b?.days.map((d) => d.scope) ?? []) : []} />}
          title={h ? `${h.sprint.name}: day ${h.days.gone} of ${h.days.total}` : 'Sprint'}
        >
          {h ? (
            <div className="chart-dialog__sprint">
              <PanelSkin id="sprint">
                <SprintDetail h={h} />
              </PanelSkin>
            </div>
          ) : (
            <Empty message={words('empty.sprint')} action={<TrackerAction toilProject={toilProject.name} sync={sync} />} />
          )}
        </Metric>
        <Metric id="throughput" label={pw('Throughput', 'Finished')} value={String(round1(mean))} unit="a week" spark={<Sparkline kind="bars" values={t.weeks.map((w) => w.items.length)} />} title={pw('Throughput', 'Finished a week')}>
          {(close) => (
            <Splittable measure="throughput" onNavigate={close}>
              <Throughput />
            </Splittable>
          )}
        </Metric>
        <Metric
          id="cycle"
          label={pw('Cycle time', 'Time to finish')}
          value={p.p85 ? `${round1(p.p85.days)}` : String(cycles.length)}
          unit={p.p85 ? 'days, 85% within' : cycles.length === 1 ? 'item timed' : 'items timed'}
          spark={<Sparkline values={cycles.map((c) => c.days)} mark={p.p85?.days ?? null} />}
          title={pw('Cycle time', 'Time to finish')}
        >
          {(close) => (
            <Splittable measure="cycleTime" onNavigate={close}>
              <CycleTime />
            </Splittable>
          )}
        </Metric>
        <Metric id="aging" label={pw('Aging WIP', 'Work getting old')} value={String(ages.length)} unit={ages.length ? `in progress, oldest ${round1(ages[0]!.days)} d` : 'in progress'} spark={<Sparkline kind="bars" values={ages.map((a) => a.days)} mark={p.p85?.days ?? null} />} title={pw('Aging work in progress', 'Work getting old')}>
          {(close) => (
            <Splittable measure="aging" onNavigate={close}>
              <p className="note">{words('aging.note')}</p>
              <Aging />
            </Splittable>
          )}
        </Metric>
        <Metric id="pr-wait" label={pw('PR wait', 'Review wait')} value={queue.length ? String(round1(longest)) : '0'} unit={queue.length ? `working days, ${queue.length} open` : 'open'} spark={<Sparkline kind="bars" values={waits} />} title={pw('Pull requests waiting', 'Code reviews waiting')}>
          {queue.length ? (
            <ul className="rows">
              {queue.map((r) => (
                <li key={r.change.id}>
                  <PrLink change={r.change} withTitle />
                  <p className="evidence">
                    Waits on {WAITING_LABEL[r.wait.on].toLowerCase()}
                    {r.wait.days !== null ? ` for ${daysText(r.wait.days)}` : ''}: {r.wait.why}.
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p>No code review is open, apart from drafts.</p>
          )}
          <p>
            The whole queue, its flags and its flow are a press away.{' '}
            <NavButton href={prsHref(toilProject.name)} size="sm">
              {pw('Open pull requests', 'Open code reviews')}
            </NavButton>
          </p>
        </Metric>
      </ul>
    </section>
  );
}
