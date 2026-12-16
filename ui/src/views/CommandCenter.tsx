/**
 * The Backlog tab (#307's Command Center, #657's Tickets): every open item, and
 * the three things a team does to its backlog before work starts, as four
 * sections behind one segmented control, each with its own address and a count:
 *
 * - **Ready check** (`…/command-center`): every item not started yet with its
 *   readiness verdict (the started ones one press away, `?show=started`) and, for
 *   each one that isn't ready, the first check it misses, the rest one press in; the filter bar and a one-line tally of the verdicts sit with the
 *   table they filter. Every verdict is src/model/readiness.ts over the cached
 *   OWI records, with no model call and no live read. Only `ready` items not yet
 *   started (status category To do) are slated, in the toil project's own order,
 *   and starting them is assign-to-agent's (#293): `startReady` on the view's
 *   data asks an agent for a plan of each (#697). Where there are no
 *   assignments it says so and shows the plan it would start.
 * - **Sort** (`…/command-center/sort`): sorting the items into categories
 *   (views/Classify.tsx, #566), whose old addresses redirect here.
 * - **Rules** (`…/command-center/rules`): the team's ticket rules (#657), one
 *   line a standard, how many open items the person's AI agent judged to miss
 *   them, how many it was unsure of and how many aren't judged yet, with "Check
 *   with AI agent" (never on load). Each line opens the Ready check filtered to
 *   its items (`?rule=<standard>/<rule>`, or `?rule=<standard>` for any rule of
 *   one with several), where the rule's line leads each item's "Why not ready".
 * - **Hidden blockers** (`…/command-center/hidden-blockers`): "Find hidden
 *   blockers" and what it suggested (components/hidden-blockers.tsx, #666); the
 *   timeline that previews them as dotted arrows stays on What blocks what, one
 *   press away.
 *
 * A section's count is a real count, or a dash where nothing has been read
 * (principle 12). The sprint board is a drill-in, "Open the board", a quiet
 * button on the heading row. Four drawers in one cabinet, each labelled, which
 * is three fewer cabinets than the filing policy asked for.
 */

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Tooltip, TooltipTrigger } from 'react-aria-components';
import { ChevronRightIcon } from '../components/icons.tsx';
import { ItemRow } from '../components/items.tsx';
import { DisclosureBody, SummaryChevron } from '../components/disclosure.tsx';
import { Card, DataTable, type Column } from '../components/layout.tsx';
import { Help, InfoTip } from '../components/help.tsx';
import { FilterBar } from '../components/filter-bar.tsx';
import { VerdictText, WhyNot, whyRows } from '../components/readiness.tsx';
import { HiddenBlockersPanel, usePendingBlockers } from '../components/hidden-blockers.tsx';
import { useClassify } from '../classify-state.tsx';
import { useData } from '../data.ts';
import { asMapped } from '../model/people.ts';
import { NO_FILTERS, toWhere, writeFilters } from '../filters.ts';
import { useAddress, useWorkInsights } from '../insights-data.ts';
import { joinHash, splitHash } from '../address.ts';
import { backlogHref, boardHref, dateTime, dependenciesHref, itemHref, toilProjectHref, personText, shortKey, sourceLabel, type BacklogSection } from '../format.ts';
import { NavButton } from '../components/nav-button.tsx';
import { drillClick, motionWelcome, useFocusArrival } from '../motion.ts';
import { usePlain } from '../plain-words.ts';
import { BLOCKED_WHY, notStarted, readinessAll, tally, THIN_WHY, VERDICT_PLAIN, VERDICTS, withRules, type Readiness, type ReadinessSettings, type Row, type RulesReading, type Verdict } from '../model/readiness.ts';
import { lineWhat, matchesRef, missing, ruleLines, ruleName, unjudged } from '../rules.ts';
import { FindToRefineButton, type FoundSaid } from '../components/find-to-refine.tsx';
import { Unread } from '../components/unread.tsx';
import { Empty, EmptyLink } from '../components/empty.tsx';
import type { Person, WorkItem } from '../toil.ts';
import { AgentMark } from '../components/agent-mark.tsx';
import { Classify } from './Classify.tsx';
import { RecommendRules } from './recommend-rules.tsx';
import { OpenPanel, StatusChip, mixedTrackers } from '../components/bits.tsx';
import { BulkResultLine, FunnelStep, LabelDialog, LabelMenu, PickBox, PickedBar, RefinePickedButton, saidOf, useRefineLabel, useRefinePicked, type Said } from '../components/refine-funnel.tsx';
import { useAssignments } from '../assign/live.ts';
import { assignmentHref } from '../assign/views.tsx';
import { REFINE_WAIT_WORDS, refineWaits, standsOf, type RefineWait } from '../assign/start.ts';
import { STAND_MARK, STAND_ORDER, standCount, type Stand, type StandKind } from '../assign/journey.ts';
import { asWritten, useCarries } from '../labelled.ts';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface Line {
  item: WorkItem;
  readiness: Readiness;
  /** The assignee as the toil project's people map them, so one person with two accounts is one name in the column and the filter. */
  assignee: Person | null;
}

/** A short id for a plan, from what is in it: the items, in order, and the state each was read in. */
export function planId(items: WorkItem[]): string {
  let h = 0x811c9dc5;
  for (const c of items.map((i) => `${i.id}@${i.updated ?? ''}@${i.status ?? ''}`).join('\n')) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * The item a row is about (#709's review), as the row's quiet button to its page in Toil UI: it doesn't leave the app,
 * so it isn't drawn as a link (principle 11). Its tracker is named only where the list mixes trackers; one tracker is
 * named once, in the list's own "From" line (principle 4). The title is the row's own words, at the row's size in ink, the
 * key muted before it; the chevron that says the row opens is at the row's trailing edge (`OpenChevron`), not here.
 */
function BacklogItem({ item, tracker }: { item: WorkItem; tracker: boolean }) {
  const { toilProject } = useData();
  return (
    <NavButton href={itemHref(toilProject.name, item.id)} kind="quiet" size="sm" className="btn--row item-row backlog-item" data-item-row={item.id}>
      <span className="btn__text">
        <span className="key">
          {tracker && (
            <>
              <span className="source">{sourceLabel(item.source.area)}</span>{' '}
            </>
          )}
          {shortKey(item)}
        </span>{' '}
        <span className="title">{item.title}</span>
      </span>
    </NavButton>
  );
}

/**
 * The row's chevron, at its trailing edge on every width: the same step as the item's own button, for a pointer that
 * lands at the row's end. The item's button carries the name, so this one is hidden from screen readers and the tab order.
 */
function OpenChevron({ item }: { item: WorkItem }) {
  const { toilProject } = useData();
  return (
    <NavButton href={itemHref(toilProject.name, item.id)} kind="quiet" size="sm" className="backlog-open" aria-hidden="true" tabIndex={-1} data-item-open={item.id}>
      <ChevronRightIcon size={16} />
    </NavButton>
  );
}

/** The Backlog's sections, in the order its segmented control shows them. A label is the section's one name (#709); only Rules has a longer one, Ticket rules, one hover away. */
export const BACKLOG_SECTIONS: ReadonlyArray<{ id: BacklogSection; label: string; precise?: string }> = [
  { id: 'ready', label: 'Ready check' },
  { id: 'sort', label: 'Sort' },
  { id: 'rules', label: 'Rules', precise: 'Ticket rules' },
  { id: 'hidden-blockers', label: 'Hidden blockers' },
];

const isRule = (r: Row) => r.check === 'rules' || r.check.startsWith('rule:');

/**
 * "Why not ready" in one cell (CV-3): closed, the first check it misses and how many more ("Acceptance criteria, +2");
 * open, one short line each, the whole reason a hover away and on the item's page. The verdict beside it is said once,
 * so this never repeats it. A ticket rule is an AI agent's reading, not a check worked out by code, so where the list
 * isn't filtered to a rule a code check leads, and a rule leads only when nothing else is missed.
 */
function WhyCell({ readiness, ruleRef }: { readiness: Readiness; ruleRef: string | null }) {
  if (!readiness.why.length) return <span className="note">None</span>;
  const first = ruleRef ? (r: Row) => Boolean(r.rule && matchesRef(ruleRef, r.rule)) : (r: Row) => !isRule(r);
  const rows = whyRows(readiness, first);
  const lead = rows[0]!;
  return (
    <details className="cell-more cell-more--block" data-why-cell="">
      {/* Plain words that open the rest, so a disclosure's chevron and no link underline: it moves nothing, it opens (principle 11). */}
      <summary>
        <SummaryChevron />
        <span>
          {lead.label}
          {rows.length > 1 && <span className="note">, +{rows.length - 1}</span>}
        </span>
        {/* A ticket rule leading the cell is an AI agent's reading, and says so where it is named (principle 4). */}
        {isRule(lead) && (
          <>
            {' '}
            <span className="rule-badge" data-why-rules="">
              AI agent's reading
            </span>
          </>
        )}
      </summary>
      <WhyNot readiness={readiness} first={first} />
    </details>
  );
}

/**
 * The list's columns; with a ticket rule filtered on, its line leads each item's "Why not ready". `pick` is the
 * checkbox column, first, where the list holds items that need more detail; `handedOff` says which items carry the
 * refinement label, which the verdict's cell says under the verdict, as the item's place in the funnel.
 */
const columnsFor = (ruleRef: string | null, tracker: boolean, handedOff: (l: Line) => boolean, waitOf: (l: Line) => (RefineWait & { href: string }) | null, standAt: (l: Line) => (Stand & { href: string }) | null, pick: Column<Line> | null): Array<Column<Line>> => [
  ...(pick ? [pick] : []),
  { header: 'Item', label: 'Item', rowHeader: true, cell: (l) => <BacklogItem item={l.item} tracker={tracker} /> },
  {
    header: 'Verdict',
    label: 'Verdict',
    cell: (l) => {
      const wait = waitOf(l);
      const stand = wait ? null : standAt(l);
      return (
        <span className="verdict-cell">
          <VerdictText verdict={l.readiness.verdict} />
          {/* Its Refine waits on the person, or an AI agent took it further: said where it is, as the button that opens
              that run, the route the AI agents panel takes (principle 11). */}
          {wait ? (
            <NavButton href={wait.href} size="sm" className="refine-wait" data-refine-wait={wait.kind}>
              {REFINE_WAIT_WORDS[wait.kind]}
              <span className="sr-only"> for {shortKey(l.item)}</span>
            </NavButton>
          ) : stand ? (
            <NavButton href={stand.href} size="sm" className="refine-wait" data-agent-stand={stand.kind}>
              {STAND_MARK[stand.kind]}
              <span className="sr-only"> for {shortKey(l.item)}</span>
            </NavButton>
          ) : (
            handedOff(l) && (
              <span className="handed-off" data-handed-off={l.readiness.verdict === 'ready' ? 'ready' : 'waiting'}>
                {l.readiness.verdict === 'ready' ? 'Still labelled to refine' : 'Labelled to refine'}
              </span>
            )
          )}
        </span>
      );
    },
  },
  { header: 'Why not ready', label: 'Why not ready', cell: (l) => <WhyCell readiness={l.readiness} ruleRef={ruleRef} /> },
  { header: 'Assignee', label: 'Assignee', cell: (l) => personText(l.assignee) },
  // The board's own chip, so a state looks the same on both: the tracker's one word, its category the chip's colour.
  { header: 'Status', label: 'Status', cell: (l) => <StatusChip category={l.item.statusCategory} status={l.item.status} /> },
  { header: 'Open', label: 'Open', actions: true, cell: (l) => <OpenChevron item={l.item} /> },
];

/** What each verdict in the tally means, its button's hover. Ready claims every check only for the items that pass every one: one whose rules weren't read is its own (principle 12). */
const TALLY_NOTE: Record<Verdict, string> = {
  ready: 'Every check passes.',
  thin: THIN_WHY,
  blocked: BLOCKED_WHY,
  unread: 'Nothing fails, but a ticket rule is not judged yet, or the AI agent was unsure.',
};

export function CommandCenter({ section = 'ready' }: { section?: BacklogSection }) {
  const { toilProject, now, rules, classification } = useData();
  const plain = usePlain();
  const settings = useMemo(() => withRules(toilProject.readiness, rules?.reading), [toilProject, rules]);
  // The shared filter bar (#567), the Board's own: "Fix version: 2.4" narrows this list, its tally and its plan alike.
  const ins = useWorkInsights();
  const { filters, query } = useAddress();
  const lines = useMemo<Line[]>(() => {
    const all = readinessAll(toilProject.items, settings);
    const where = toWhere(filters);
    const allowed = where.length === 0 ? null : new Set(ins.narrow(where).items.map((i) => i.id));
    return toilProject.items.flatMap((item, i) => (allowed && !allowed.has(item.id) ? [] : [{ item, readiness: all[i]!, assignee: asMapped(toilProject.people ?? [], item.source.area, item.assignee) }]));
  }, [toilProject, settings, ins, filters]);
  const open = useMemo(() => lines.filter((l) => l.item.statusCategory !== 'DONE'), [lines]);
  const reading = rules?.reading.state === 'read' ? rules.reading : null;

  // Each section's count: what it holds, or a dash where nothing has been read yet (principle 12).
  const sorting = useClassify();
  const blockers = usePendingBlockers();
  const counts: Record<BacklogSection, number | null> = {
    // The Ready check opens on the items not started yet, so its count is theirs, the list it shows first.
    ready: open.filter((l) => notStarted(l.item)).length,
    sort: classification?.view ? sorting.needs.length : null,
    rules: reading ? open.filter((l) => (reading.byItem.get(l.item.id) ?? []).some((v) => v.verdict === 'missed')).length : null,
    'hidden-blockers': blockers,
  };
  // A section's address keeps the filter bar's filters, which Sort reads too, and drops what only the Ready check's list reads.
  const sectionHref = (id: BacklogSection) => {
    const q = new URLSearchParams(query);
    q.delete('verdict');
    q.delete('rule');
    q.delete('show');
    return joinHash(splitHash(backlogHref(toilProject.name, id)).path, q);
  };

  return (
    <>
      <div className="view-head">
        <p className="eyebrow">
          <NavButton href={toilProjectHref(toilProject.name)} kind="quiet" size="sm" className="eyebrow-btn">
            {toilProject.name}
          </NavButton>
        </p>
        <div className="view-head__row">
          {/* Backlog is the tab's only name: Command Center was a screen, not one of toil's terms, so no hover names it. */}
          <h1 tabIndex={-1}>Backlog</h1>
          <NavButton href={`${boardHref(toilProject.name)}?from=backlog`} kind="secondary" size="sm" data-open-board="">
            Open the board
          </NavButton>
        </div>
        {/* The lede was an explanation, so it is the heading's (i) (#657); when the records were read stays as the source. */}
        <p className="note">
          From the records read {dateTime(now)}. <Help topic="readiness" />
        </p>
        {settings.notes.map((n, i) => (
          <p key={i} role="note" className="failure">
            {n}
          </p>
        ))}
      </div>

      {/* The sections as one segmented control, like Team's (#657): each a step to its own address, with what it holds counted. */}
      <div className="segmented backlog-sections" role="group" aria-label="Backlog" data-backlog-sections="">
        {BACKLOG_SECTIONS.map((s) => {
          const n = counts[s.id];
          return (
            <NavButton key={s.id} href={sectionHref(s.id)} kind="quiet" size="sm" className="segmented__item" aria-current={s.id === section ? 'page' : undefined} title={s.precise ? plain.title(s.precise) : undefined} data-backlog-section={s.id}>
              {s.label}{' '}
              {n === null ? <Unread className="segmented__count" titled /> : <span className="segmented__count">{n}</span>}
            </NavButton>
          );
        })}
      </div>

      {/* A plain box, not a landmark: the section bar names what is shown, and each section's own panels are its regions. */}
      <div className="backlog-section" data-backlog-shown={section}>
        {section === 'ready' ? (
          <ReadyCheck lines={lines} open={open} settings={settings} />
        ) : section === 'sort' ? (
          <Classify />
        ) : section === 'rules' ? (
          <RulesSection open={open.map((l) => l.item)} settings={settings} reading={reading} />
        ) : (
          <HiddenBlockersSection />
        )}
      </div>
    </>
  );
}

/**
 * The Ready check (UI-11, UI-17): what would start, on one line, then the items table, the verdicts counted on one line
 * above it rather than three tiles pushing it below the fold. "Ready" counts every open item that passes; the slate counts
 * only those still to do, so it says "ready to start", and when the two differ its (i) says why.
 */
function ReadyCheck({ lines, open, settings }: { lines: Line[]; open: Line[]; settings: ReadinessSettings }) {
  const { toilProject, startReady, rules, assignments: agentsApi } = useData();
  const plain = usePlain();
  // What the last press for many items came to (Plan N, or Refine with AI agent from the picked bar): one place, in the flow.
  // Each is said under the stage that was pressed: Refine's under Needs more detail, Plan's under Ready (#709).
  const [said, setSaidAt] = useState<{ stage: 'detail' | 'ready'; said: Said } | null>(null);
  const setSaid = (next: Said | null) => setSaidAt(next ? { stage: 'ready', said: next } : null);
  const setRefineSaid = (next: Said | null) => setSaidAt(next ? { stage: 'detail', said: next } : null);
  const [starting, setStarting] = useState(false);
  // The Toil project's runs, for the items whose Refine waits on the person, and the agent Plan N would ask.
  const { list: assigned, error: assignedError } = useAssignments(toilProject.name);
  const waits = useMemo(() => (assigned ? refineWaits(assigned.assignments) : new Map<string, RefineWait>()), [assigned]);
  // Where each open item stands with the AI agents (./assign/journey.ts): planned, built, a change to commit, pushed. Until
  // the runs are read nobody knows, so no item is claimed ready to start (principle 12); with no agent runs at all, none has one.
  const agentsOn = Boolean(agentsApi && !agentsApi.disabled);
  const runsRead = !agentsOn || assigned !== null;
  const stands = useMemo(() => {
    if (!assigned) return new Map<string, Stand>();
    const verdicts = new Map(open.map((l) => [l.item.id, l.readiness.verdict]));
    return standsOf(assigned.assignments, open.map((l) => l.item.id), (id) => verdicts.get(id) === 'ready');
  }, [assigned, open]);
  const planner = assigned ? (assigned.adapters.find((a) => a.name === assigned.preferred && !a.problem)?.label ?? null) : null;
  const { filters, query, hrefWith } = useAddress();
  // A ticket rule's line drills here: the list keeps only the items that miss it.
  const ruleRef = query.get('rule');
  const reading = rules?.reading.state === 'read' ? rules.reading : null;
  const missingRule = ruleRef && reading ? missing(reading, ruleRef) : null;
  // One way to filter (#657): the shared filter bar for every dimension, and the verdicts on the tally line, each a button
  // that keeps only its verdict. Both live in the address, so Back undoes either and a copied link opens the same list.
  const verdictKey = query.get('verdict');
  const verdict: Verdict | null = verdictKey && (VERDICTS as readonly string[]).includes(verdictKey) ? (verdictKey as Verdict) : null;
  // "Ready to start?" is asked of work not started yet, so the list opens on those; the started ones are one press away
  // (`show=started` in the address, since `started` alone is the start-date filter), and a status category filter on the
  // filter bar decides on its own, done items included.
  const byStatus = filters.where.some((w) => w.dimension === 'statusCategory');
  const withStarted = !byStatus && query.get('show') === 'started';
  const inScope = (l: Line) => (byStatus ? true : withStarted ? l.item.statusCategory !== 'DONE' : notStarted(l.item));
  // The verdicts count what the list holds before a verdict narrows it, so each figure is the rows its button keeps.
  const totals = tally(lines.filter((l) => inScope(l) && l.item.statusCategory !== 'DONE').map((l) => l.readiness));
  // Ready to start means not started yet: an item already in progress is ready, but there is nothing to start (#721).
  const readyTodo = open.filter((l) => l.readiness.verdict === 'ready' && l.item.statusCategory === 'TODO');
  // Ready to start means no AI agent has work on it yet either; the rest are further along, said on a line of their own.
  const slated = runsRead ? readyTodo.filter((l) => !stands.has(l.item.id)) : [];
  const further = readyTodo.filter((l) => stands.has(l.item.id));
  const furtherBy = STAND_ORDER.flatMap((k): Array<[StandKind, Stand[]]> => {
    const at = further.map((l) => stands.get(l.item.id)!).filter((s) => s.kind === k);
    return at.length ? [[k, at]] : [];
  });
  const plan = { id: planId(slated.map((l) => l.item)), items: slated.map((l) => l.item.id) };
  const narrowed = (l: Line) => (!verdict || l.readiness.verdict === verdict) && (!ruleRef || !missingRule || missingRule.has(l.item.id));
  const shown = lines.filter((l) => inScope(l) && narrowed(l));
  // The started items the toggle adds or takes away, under the same verdict and rule, so its figure is the rows it moves.
  const startedCount = byStatus ? 0 : open.filter((l) => !notStarted(l.item) && narrowed(l)).length;
  const startedHref = hrefWith((q) => (withStarted ? q.delete('show') : q.set('show', 'started')));
  const verdictHref = (v: Verdict | null) => hrefWith((q) => (v ? q.set('verdict', v) : q.delete('verdict')));
  const everything = hrefWith((q) => {
    q.delete('verdict');
    q.delete('rule');
    writeFilters(q, NO_FILTERS);
    q.set('show', 'started');
  });
  // Opened from a rule's line or the Summary's Ticket rules card, the filter it set is brought into view and ringed (src/motion.ts).
  useFocusArrival(ruleRef ? `rule:${ruleRef}` : null);
  const withRule = (ref: string | null) => hrefWith((q) => (ref ? q.set('rule', ref) : q.delete('rule')));
  const calls = [...toilProject.calls.toilProject, ...toilProject.calls.work];
  // Why nothing would start: no item passes, or every one that does has started already (UI-17), so the two counts agree.
  const startedReady = open.filter((l) => l.readiness.verdict === 'ready').length - readyTodo.length;
  const nothing = further.length > 0 && startedReady === 0
    ? `Every ready item still to do is further along with an AI agent already, so nothing is left to plan. The line below says where each stands.`
    : startedReady > 0
    ? `${count(startedReady, 'ready item')} ${startedReady === 1 ? 'has' : 'have'} started already, so nothing is left to start. The list below says what each other item is missing.`
    : 'No item still to do is ready, so nothing would be slated. The list below says what each one is missing.';

  // The funnel (#709's follow-up): the items not started yet that the filter bar keeps, whatever verdict or rule narrows the
  // rows, checked, handed off or ready. Its label is the Toil project's, and an item carries it by its last sync or by
  // what toil wrote this session (src/labelled.ts).
  const { label } = useRefineLabel();
  const handedOff = useCarries(toilProject.name, label);
  const scope = lines.filter((l) => l.item.statusCategory !== 'DONE' && notStarted(l.item));
  const rulesNamed = settings.standards.length > 0 || (reading?.standards.length ?? 0) > 0;
  // Checked means every rule the Toil project names was judged on it: unknown until the rules are read, never zero (principle 12).
  const unchecked = rulesNamed && reading ? scope.filter((l) => unjudged(reading, l.item.id) > 0) : [];
  const checked = !rulesNamed ? scope.length : reading ? scope.length - unchecked.length : null;
  // Needs more detail (#709's follow-up): every item not started that reads thin, the figure the list's own tally gives; of
  // those, the ones whose Refine waits on the person or is under way, and the ones handed off with the label, said apart.
  const thin = scope.filter((l) => l.readiness.verdict === 'thin');
  const waitingOn = (l: Line) => waits.get(l.item.id) ?? null;
  const waiting = thin.filter((l) => waitingOn(l));
  const onYou = waiting.filter((l) => waitingOn(l)!.kind !== 'working');
  const labelled = thin.filter((l) => !waitingOn(l) && handedOff(l.item));
  const toRefine = thin.filter((l) => !waitingOn(l) && !handedOff(l.item));
  const handed = scope.filter((l) => handedOff(l.item));
  const readyHanded = handed.filter((l) => l.readiness.verdict === 'ready');
  const [removing, setRemoving] = useState<WorkItem[] | null>(null);
  // What Find items to refine came to, kept here so it stays on the Checked line once nothing is left to check.
  const [found, setFound] = useState<FoundSaid | null>(null);
  // Label to refine on the Needs more detail line: every item that needs more detail and isn't waiting or labelled yet.
  const [labellingAll, setLabellingAll] = useState<WorkItem[] | null>(null);
  // Picking: a checkbox on each row that needs more detail, and one bar for what the picked ones get (principle 11).
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const now = (l: Line) => asWritten(toilProject.name, label, l.item);
  // An item whose Refine waits is opened, not refined or labelled again, so it has no checkbox.
  const pickable = shown.filter((l) => l.readiness.verdict === 'thin' && l.item.statusCategory !== 'DONE' && !waitingOn(l) && !(stands.get(l.item.id) && stands.get(l.item.id)!.kind !== 'to-start'));
  // Only what the list shows can be acted on: a pick the filters have since hidden is left out of the bar.
  const pickedLines = pickable.filter((l) => picked.has(l.item.id));
  // Refine with AI agent for the picked items, from the Needs more detail line or the picked bar: one press either way.
  const refining = useRefinePicked(setRefineSaid, () => setPicked(new Set()));
  const pickOne = (id: string, on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const all = pickable.length > 0 && pickedLines.length === pickable.length;
  const pickColumn: Column<Line> | null = pickable.length
    ? {
        header: <PickBox isSelected={all} isIndeterminate={pickedLines.length > 0 && !all} onChange={(on) => setPicked(on ? new Set(pickable.map((l) => l.item.id)) : new Set())} label={`Pick all ${count(pickable.length, 'item')} that need more detail`} data-pick-all="" />,
        label: 'Pick',
        className: 'pick-cell',
        cell: (l) => (pickable.includes(l) ? <PickBox isSelected={picked.has(l.item.id)} onChange={(on) => pickOne(l.item.id, on)} label={`Pick ${shortKey(l.item)}`} data-pick={l.item.id} /> : null),
      }
    : null;

  // Pick from the list filters it to the items that need more detail, then brings the list into view and focus.
  const [toList, setToList] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toList || verdict !== 'thin' || !list.current) return;
    // The top of the list, not its middle: the first row to pick is the one to read first.
    list.current.scrollIntoView?.({ block: 'start', behavior: motionWelcome() ? 'smooth' : 'auto' });
    list.current.focus({ preventScroll: true });
    setToList(0);
  }, [toList, verdict]);
  const waitWords = (n: number, kind: RefineWait['kind']) =>
    kind === 'rewrite' ? `${n} ${n === 1 ? 'has a rewrite' : 'have rewrites'} to apply` : kind === 'answers' ? `${n} waiting on your answers` : `${n} being refined`;
  const detailParts = [
    ...(['rewrite', 'answers', 'working'] as const).flatMap((k) => {
      const n = waiting.filter((l) => waitingOn(l)!.kind === k).length;
      return n ? [waitWords(n, k)] : [];
    }),
    ...(labelled.length ? [`${labelled.length} already labelled`] : []),
  ];
  const firstOnYou = onYou[0] ? waitingOn(onYou[0])! : null;
  const openWords = onYou.length > 1 ? 'Open the next' : firstOnYou?.kind === 'answers' ? 'Answer the questions' : 'Open the rewrite';
  const planTip = `Asks ${planner ?? 'the AI agent this Toil project starts on'} for a plan of each of the ${count(slated.length, 'ready item')}, in the Toil project's order. Nothing is built or changed in the tracker: each plan waits on its card, and the build is yours to start.`;

  return (
    <>
      <section className="funnel" aria-label="From checked to ready" data-funnel="">
        <ol className="funnel__steps">
          <FunnelStep
            step="checked"
            name="Checked"
            help={<Help topic="ready-funnel" />}
            action={
              rulesNamed && (unchecked.length > 0 || found) ? (
                <FindToRefineButton items={unchecked.map((l) => l.item.id)} said={found} onSaid={setFound} />
              ) : !rulesNamed && scope.length > 0 ? (
                <NavButton href={`#/settings/rules/${encodeURIComponent(toilProject.name)}`} size="sm" data-choose-rules="">
                  Choose ticket rules
                </NavButton>
              ) : undefined
            }
          >
            {checked === null ? (
              <span data-checked="unread">
                <Unread /> of {scope.length} checked against the ticket rules{rules?.reading.state === 'failed' ? `: couldn't read them, ${rules.reading.message ?? 'no reason was given'}` : ', not read yet'}
              </span>
            ) : !rulesNamed ? (
              <span data-checked={checked}>{scope.length === 0 ? 'Nothing waiting to start.' : `${checked === 1 ? 'The 1 item' : `All ${checked}`} checked by the five built-in checks. No ticket rules yet.`}</span>
            ) : (
              <span data-checked={checked}>
                {checked === scope.length ? `All ${checked} checked against the ticket rules.` : `${checked} of ${scope.length} checked against the ticket rules; ${unchecked.length} not checked yet.`}
              </span>
            )}
          </FunnelStep>
          <FunnelStep
            step="detail"
            below={said?.stage === 'detail' ? <BulkResultLine said={said.said} /> : null}
            name="Needs more detail"
            action={
              toRefine.length > 0 || firstOnYou ? (
                <span className="funnel__pair">
                  {firstOnYou && (
                    <NavButton href={assignmentHref(toilProject.name, firstOnYou.assignment)} size="sm" data-open-waiting={firstOnYou.kind}>
                      {openWords}
                    </NavButton>
                  )}
                  {toRefine.length > 0 && (
                    <Button className="btn btn--sm" onPress={() => setLabellingAll(toRefine.map(now))} data-label-all="">
                      Label to refine
                    </Button>
                  )}
                  {/* Refine with AI agent is for the ones a person picks: with some picked, it starts them; else the list is where to pick. */}
                  {pickedLines.length > 0 && refining.offered ? (
                    <RefinePickedButton picked={pickedLines.map(now)} refining={refining} />
                  ) : (
                    toRefine.length > 0 && (
                      <NavButton href={verdictHref('thin')} size="sm" onClick={(e) => (setToList((n) => n + 1), drillClick(e))} data-show-thin="">
                        Pick from the list
                      </NavButton>
                    )
                  )}
                </span>
              ) : undefined
            }
          >
            <span data-to-refine={toRefine.length} data-thin={thin.length}>
              {thin.length
                ? `${thin.length} need${thin.length === 1 ? 's' : ''} more detail${detailParts.length ? `, ${detailParts.join(', ')}` : ''}.`
                : checked === null || (checked !== null && checked < scope.length)
                  ? 'None so far.'
                  : 'None.'}
            </span>
          </FunnelStep>
          <FunnelStep
            step="handed-off"
            name="Handed off"
            action={
              <span className="funnel__pair">
                {readyHanded.length > 0 && (
                  <Button className="btn btn--sm" onPress={() => setRemoving(readyHanded.map(now))} data-remove-label="">
                    Remove the label
                  </Button>
                )}
                <LabelMenu />
              </span>
            }
          >
            <span data-handed={handed.length}>
              <code className="label-chip">{label}</code> {handed.length ? `on ${count(handed.length, 'item')}` : 'on no item'}
              {readyHanded.length > 0 && `; ${readyHanded.length === 1 ? '1 of them reads' : `${readyHanded.length} of them read`} Ready now`}.
            </span>
          </FunnelStep>
          <FunnelStep
            step="ready"
            below={said?.stage === 'ready' ? <BulkResultLine said={said.said} /> : null}
            name="Ready"
            action={
              slated.length > 0 ? (
                <span className="funnel__pair">
                  {/* It plans each ready item, so it says Plan (#709's follow-up); the agent it asks is named in its tooltip. */}
                  <TooltipTrigger delay={300} closeDelay={150}>
                    <Button
                      className="btn btn--sm"
                      isDisabled={!startReady || starting}
                      onPress={async () => {
                        if (!startReady) return;
                        setStarting(true);
                        setSaid(null);
                        try {
                          const r = await startReady(plan);
                          setSaid(typeof r === 'string' ? { line: r, tone: 'ok', started: plan.items, failed: [], skipped: [], ready: [], fix: null } : r);
                        } catch (e) {
                          setSaid(saidOf(e));
                        } finally {
                          setStarting(false);
                        }
                      }}
                      aria-label={`Plan ${count(slated.length, 'ready item')} with AI agent`}
                      {...(startReady ? {} : { 'aria-describedby': 'slate-note' })}
                      data-start-ready=""
                    >
                      <AgentMark />
                      {starting ? 'Starting…' : `Plan ${slated.length} with AI agent`}
                    </Button>
                    <Tooltip className="help-tooltip" offset={6} data-plan-tip="">
                      {planTip}
                    </Tooltip>
                  </TooltipTrigger>
                  {startReady && <Help topic="start-ready" />}
                </span>
              ) : undefined
            }
          >
            {runsRead ? (
              <span id="slate" title={slated.length ? `Plan ${plan.id}` : undefined} data-slate="">
                {slated.length ? `${slated.length} ready to start` : 'Nothing ready to start'}
              </span>
            ) : (
              // Which ready items an agent already has is unknown until the runs are read: a dash, never a count (principle 12).
              <span id="slate" data-slate="unread">
                <Unread /> ready to start{assignedError ? `: couldn't read the AI agents' work, ${assignedError}` : ": the AI agents' work isn't read yet"}
              </span>
            )}
            {/* Why nothing is slated is an explanation, so it is the line's (i) (#657). */}
            {runsRead && slated.length === 0 && (
              <InfoTip label="nothing ready to start" tip={nothing} triggerProps={{ 'data-nothing-ready': '' }}>
                <p>{nothing}</p>
              </InfoTip>
            )}
            {/* The ready items an agent already has, by where each stands; each part opens the next such item (#709). */}
            {furtherBy.length > 0 && (
              <span className="funnel__further" data-further="">
                <span>Further along:</span>
                {furtherBy.map(([k, at], i) => (
                  <Fragment key={k}>
                    {i > 0 && <span aria-hidden="true">·</span>}
                    <NavButton href={assignmentHref(toilProject.name, at[0]!.run.id)} size="sm" kind="secondary" data-further-open={k}>
                      {standCount(k, at.length)}
                    </NavButton>
                  </Fragment>
                ))}
              </span>
            )}
          </FunnelStep>
        </ol>
        {slated.length > 0 ? (
          <details className="readiness-slate__items">
            <summary>
              <SummaryChevron />
              {plain.text(`Which ${slated.length === 1 ? 'one' : count(slated.length, 'item')}, in the Toil project's order`)}
            </summary>
            <DisclosureBody>
              <ul className="plain item-rows" aria-label="Slated items">
                {slated.map((l) => (
                  <li key={l.item.id}>
                    <ItemRow id={l.item.id} />
                  </li>
                ))}
              </ul>
            </DisclosureBody>
          </details>
        ) : null}
        {/* What Start does is in its (i) (principle 11, #657); only the state that it can't start stays on screen. */}
        {!startReady && slated.length > 0 && (
          <p id="slate-note" className="note">
            {plain.text('This view has no agent runs, so it shows the plan it would start.')}
          </p>
        )}
        <LabelDialog action="remove" items={removing ?? []} isOpen={removing !== null} onOpenChange={(o) => !o && setRemoving(null)} />
        <LabelDialog action="add" items={labellingAll ?? []} isOpen={labellingAll !== null} onOpenChange={(o) => !o && setLabellingAll(null)} />
      </section>

      {/* No box around the table: its rows are the structure (ui/DESIGN.md), and a phone gets the width back. */}
      <OpenPanel id="cc-items" title="Items" calls={calls}>
        {/* The count, the filter bar and the verdicts share one row above the table (#709): the count on the left, what
            narrows it on the right, wrapping under the count where the page is narrow. */}
        <div className="backlog-toolbar" data-backlog-toolbar="">
          <p className="note backlog-toolbar__count" aria-live="polite" data-showing="">
            {byStatus
              ? `Showing ${count(shown.length, 'item')} of ${lines.length}.`
              : withStarted
                ? `Showing ${count(shown.length, 'item')} of ${lines.length}, not done.`
                : `Showing ${count(shown.length, 'item')} not started yet, of ${lines.length}.`}
          </p>
          <div className="backlog-toolbar__controls">
            <FilterBar period={false} />
            {/* The verdicts on one line (UI-11), each a button that keeps only its items, pressed again shows them all. What each
                means is its hover and the (i), never a caption pushing the table down. */}
            <div className="readiness-tally-line" role="group" aria-label="Open items by verdict" data-tally="">
              {VERDICTS.filter((v) => v !== 'unread' || totals.unread > 0).map((v) => (
                <NavButton key={v} href={verdictHref(verdict === v ? null : v)} kind="quiet" size="sm" className="readiness-tally-line__item" aria-current={verdict === v ? 'true' : undefined} title={TALLY_NOTE[v]} data-verdict-tile={v}>
                  <VerdictText verdict={v} /> <span className="readiness-tally-line__n">{totals[v]}</span>
                </NavButton>
              ))}
              <InfoTip label="the verdicts" tip={VERDICTS.map((v) => `${VERDICT_PLAIN[v]}: ${TALLY_NOTE[v]}`).join(' ')}>
                <ul className="plain">
                  {VERDICTS.map((v) => (
                    <li key={v}>
                      <strong>{VERDICT_PLAIN[v]}:</strong> {TALLY_NOTE[v]}
                    </li>
                  ))}
                </ul>
              </InfoTip>
            </div>
          </div>
        </div>
        {verdict && (
          <p className="readiness-rule-filter" data-verdict-filter={verdict}>
            <span>
              Verdict: <strong>{VERDICT_PLAIN[verdict]}</strong>
            </span>
            <NavButton href={verdictHref(null)} size="sm">
              Clear<span className="sr-only"> the verdict filter</span>
            </NavButton>
          </p>
        )}
        {ruleRef && (
          <p className="readiness-rule-filter" data-rule-filter={ruleRef} data-focus-id={`rule:${ruleRef}`}>
            <span>
              Missing: <strong>{(reading && ruleName(reading, ruleRef)) ?? ruleRef}</strong>
              {reading && !missingRule && <span className="note"> (not one of this Toil project's rules)</span>}
            </span>
            <NavButton href={withRule(null)} size="sm">
              Clear<span className="sr-only"> the ticket rule filter</span>
            </NavButton>
          </p>
        )}
        {shown.length ? (
          // The list as one place to land on, for Pick from the list: brought into view and focused, its rows next in the tab order.
          <div ref={list} tabIndex={-1} className="backlog-list" data-backlog-list="">
            <DataTable
              label="Items and their readiness"
              caption={`${toilProject.name}'s items and their readiness`}
              columns={columnsFor(ruleRef, mixedTrackers(toilProject.items), (l) => handedOff(l.item), (l) => {
                const w = waitingOn(l);
                return w && l.readiness.verdict === 'thin' ? { ...w, href: assignmentHref(toilProject.name, w.assignment) } : null;
              }, (l) => {
                const st = stands.get(l.item.id);
                return st ? { ...st, href: assignmentHref(toilProject.name, st.run.id) } : null;
              }, pickColumn)}
              rows={shown}
              rowKey={(l) => l.item.id}
              wide
              className={pickColumn ? 'readiness-list readiness-list--pick' : 'readiness-list'}
            />
          </div>
        ) : (
          <Empty message="No item matches these filters." action={<EmptyLink href={everything}>Show every item</EmptyLink>} />
        )}
        {/* What the picked items get, from one bar under the list (principle 11), never a button on every row. */}
        <PickedBar picked={pickedLines.map(now)} onClear={() => setPicked(new Set())} refining={refining} />
        {/* The started items, one quiet press under the list rather than mixed into it (principle 11). */}
        {startedCount > 0 && (
          <p className="backlog-started">
            <NavButton href={startedHref} kind="quiet" size="sm" data-show-started={withStarted ? 'shown' : 'hidden'}>
              {withStarted ? `Hide the ${startedCount} already started` : `Show the ${startedCount} already started`}
            </NavButton>
          </p>
        )}
      </OpenPanel>
    </>
  );
}

/**
 * The Rules section: the Ticket rules card (#657), one line a standard, each a button to the Ready check filtered to
 * the items that miss it, and "Find items to refine" to check the open items not checked yet. Where the Toil project names no rules,
 * the way to choose some.
 */
function RulesSection({ open, settings, reading }: { open: WorkItem[]; settings: ReadinessSettings; reading: RulesReading | null }) {
  const { toilProject, rules } = useData();
  const { query } = useAddress();
  const ruleRef = query.get('rule');
  const showRules = settings.standards.length > 0 || (reading?.standards.length ?? 0) > 0;
  const linesOfRules = reading ? ruleLines(reading, open) : [];
  const missed = linesOfRules.filter((r) => r.miss > 0 || r.unsure > 0 || r.unjudged > 0);
  const met = linesOfRules.filter((r) => r.miss === 0 && r.unsure === 0 && r.unjudged === 0).reduce((n, r) => n + r.rules.length, 0);
  // A line opens the Ready check filtered to the items behind its figure, so the figure and the items are one press apart.
  const withRule = (ref: string) => `${backlogHref(toilProject.name)}?rule=${encodeURIComponent(ref)}`;
  if (!showRules && rules?.reading.state !== 'failed') {
    return <RecommendRules />;
  }
  return (
    <Card as="section" className="panel readiness-rules" aria-labelledby="ticket-rules" data-ticket-rules="">
      <h2 id="ticket-rules">
        Ticket rules <Help topic="ticket-rules" note="Each item's page says which AI agent judged it, and when." />{' '}
        <span className="rule-badge readiness-rules__by" data-rules-by="">
          AI agent's reading
        </span>
      </h2>
      {/* What toil skipped or ignored reading the rules is said in its own words and always shown (principle 4). */}
      {(rules?.reading.warnings.length ?? 0) > 0 && (
        <ul className="plain readiness-rules__warnings" data-rules-warnings="">
          {rules!.reading.warnings.map((w) => (
            <li key={w} role="note" className="warning-line">
              {w}
            </li>
          ))}
        </ul>
      )}
      {rules?.reading.state === 'failed' ? (
        <p role="alert" className="failure">
          Couldn't read the ticket rules: {rules.reading.message}
        </p>
      ) : !reading ? (
        <p>
          <Unread /> <span aria-hidden="true">not read yet</span>
        </p>
      ) : linesOfRules.length === 0 ? (
        <p>This Toil project names no ticket rules.</p>
      ) : (
        <>
          <p className="readiness-rules__check">
            <FindToRefineButton items={open.map((i) => i.id)} />
          </p>
          {missed.length > 0 && (
            <ul className="plain readiness-rules__lines">
              {missed.map((r) => (
                <li key={r.ref}>
                  {r.miss > 0 ? (
                    <NavButton href={withRule(r.ref)} kind="quiet" row aria-current={ruleRef === r.ref ? 'true' : undefined} data-rule-line={r.ref}>
                      <strong>{r.miss}</strong> {r.miss === 1 ? 'item misses' : 'items miss'} {lineWhat(r)}
                      <RuleRest r={r} />
                    </NavButton>
                  ) : (
                    <p className="readiness-rules__quiet" data-rule-line={r.ref}>
                      {lineWhat(r)}
                      <RuleRest r={r} first />
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {met > 0 && <p className="note">{missed.length === 0 ? `Your AI agent judged every open item to meet all ${count(met, 'rule')}, or that they don't apply.` : `Every open item meets the other ${count(met, 'rule')}, or they don't apply.`}</p>}
        </>
      )}
    </Card>
  );
}

/**
 * The Hidden blockers section (#666): "Find hidden blockers" and what it suggested, each to link on the tracker or
 * dismiss. The timeline that previews the suggestions as dotted arrows stays on What blocks what, one press away.
 */
function HiddenBlockersSection() {
  const { toilProject } = useData();
  const pending = usePendingBlockers();
  return (
    <>
      <HiddenBlockersPanel
        fallback={<Empty message="This view can't run an AI agent, so it can't look for hidden blockers." action={<EmptyLink href={dependenciesHref(toilProject.name)}>See what blocks what</EmptyLink>} help="hidden-blockers" />}
      />
      <p className="backlog-section__also">
        <NavButton href={dependenciesHref(toilProject.name)} kind="quiet" size="sm" data-open-dependencies="">
          {pending ? 'See them on the blocker timeline' : 'Open the blocker timeline'}
        </NavButton>
      </p>
    </>
  );
}

/** What follows a line's miss count: how many it was unsure of, and how many aren't judged yet, each a real count of items (principle 12). */
function RuleRest({ r, first = false }: { r: { unsure: number; unjudged: number }; first?: boolean }) {
  const parts = [r.unsure ? `${r.unsure} unsure` : '', r.unjudged ? `${r.unjudged} not judged yet` : ''].filter(Boolean);
  if (!parts.length) return null;
  return <span className="note">{first ? ': ' : ', '}{parts.join(', ')}</span>;
}
