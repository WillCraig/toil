/**
 * A toil project's own tabs (#228, #252, #253, #394): the Overview, the Board with
 * its stories, pull requests, builds and deployments side by side, the
 * dependency graph, and Analyze's pulse checks. The frame around them, the
 * top row, the tabs and the Agents sidebar, is ./ToilProjectShell.tsx; the chat
 * is the Ask bar in its top row (components/ask.tsx, #343). Every panel was
 * filled by toil commands (src/load.ts) and says which ones.
 * The one page the weekly status meeting was trying to be, now with tabs.
 */

import { NavButton } from '../components/nav-button.tsx';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Checkbox } from 'react-aria-components';
import { OpenPanel, Outcome } from '../components/bits.tsx';
import { ItemLink } from '../components/items.tsx';
import { DataTable, type Column } from '../components/layout.tsx';
import { Panel } from '../components/panel.tsx';
import { Help, InfoTip } from '../components/help.tsx';
import { DimensionPicker } from '../components/dimension-picker.tsx';
import { FilterBar } from '../components/filter-bar.tsx';
import { toWhere } from '../filters.ts';
import { useAddress, useWorkInsights } from '../insights-data.ts';
import { GROUP_MENU, isGroupSpec } from '../model/lanes.ts';
import { useData, useDerived } from '../data.ts';
import { STATUS_CATEGORY_LABEL, boardHref, dateTime, toilProjectEditHref, estimateText, peopleHref } from '../format.ts';
import { Empty, EmptyLink } from '../components/empty.tsx';
import { needingAttention } from '../model/insights.ts';
import { assignedTo, cardByKey, people } from '../model/people.ts';
import type { Health } from '../model/sprint.ts';
import { FLAG_TEXT, trace, type Trace as TraceRow } from '../model/trace.ts';
import { useTerm, useWords } from '../skins.tsx';
import { usePlain } from '../plain-words.ts';
import type { ChangeRef, Deployment } from '../toil.ts';
import { Board } from './Board.tsx';
import { BlockerGantt } from './Gantt.tsx';
import { HiddenBlockersLink } from '../components/hidden-blockers.tsx';
import { Overview } from './Overview.tsx';
import { Loader } from '../moments/Moments.tsx';
import { CheckIcon } from '../components/icons.tsx';
import { ExternalLink } from '../components/external-link.tsx';
import { DisclosureBody, SummaryChevron } from '../components/disclosure.tsx';

// The graph library is the biggest piece of the page, so it loads on its own, after the rest.
const Graph = lazy(() => import('./Graph.tsx').then((m) => ({ default: m.Graph })));

/** `corp-bitbucket:PAY/payments-core#311` reads as `#311`; the panel already says where. */
const short = (id: string) => id.slice(id.lastIndexOf('#'));

function ChangeLink({ change }: { change: ChangeRef }) {
  const text = change.kind === 'pull-request' ? `${short(change.id)} ${change.title}` : change.title;
  return change.url ? <ExternalLink href={change.url}>{text}</ExternalLink> : <span>{text}</span>;
}

function Items({ ids }: { ids: string[] }) {
  if (!ids.length) return <span className="note">No work item named</span>;
  return (
    <span className="cites">
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 && ', '}
          <ItemLink id={id} />
        </span>
      ))}
    </span>
  );
}

/** The delivery table's columns: each work item, its pull requests, their latest builds, where it runs, and what to check. */
function traceColumns(builds: ChangeRef[], plain = false): Array<Column<TraceRow>> {
  return [
    {
      header: 'Work item',
      label: 'Work item',
      rowHeader: true,
      cell: (r) => (
        <>
          <ItemLink id={r.item.id} withTitle />
          <span className="field"> {estimateText(r.item)}</span>
        </>
      ),
    },
    {
      header: 'Status',
      label: 'Status',
      cell: (r) => (
        <>
          {r.item.status}
          {r.item.status?.toLowerCase() !== STATUS_CATEGORY_LABEL[r.item.statusCategory].toLowerCase() && <span className="field"> ({STATUS_CATEGORY_LABEL[r.item.statusCategory]})</span>}
        </>
      ),
    },
    {
      header: plain ? 'Code reviews' : 'Pull requests',
      label: plain ? 'Code reviews' : 'Pull requests',
      cell: (r) =>
        r.changes.length ? (
          <ul className="plain">
            {r.changes.map((c) => (
              <li key={c.id}>
                <ChangeLink change={c} /> <Outcome of={c} />
              </li>
            ))}
          </ul>
        ) : (
          'None linked'
        ),
    },
    {
      header: 'Builds',
      label: 'Builds',
      cell: (r) =>
        r.changes.length ? (
          <ul className="plain">
            {r.changes.map((pr) => {
              const build = builds.filter((b) => b.builds === pr.id).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
              return (
                <li key={pr.id}>
                  {build ? (
                    <>
                      <ChangeLink change={build} /> <Outcome of={build} />
                    </>
                  ) : (
                    <span className="note">No build for {short(pr.id)}</span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          'None'
        ),
    },
    { header: 'Deployed to', label: 'Deployed to', cell: (r) => (r.deployedTo.length ? r.deployedTo.map((d) => d.environment).join(', ') : 'Not deployed') },
    { header: 'Check', label: 'Check', cell: (r) => (r.flags.length ? <ul className="plain flags">{r.flags.map((f) => <li key={f}>{FLAG_TEXT[f]}</li>)}</ul> : 'No gaps') },
  ];
}

/**
 * The board filtered to one person (#292), from the People view: their
 * items on this board, by every identity the toil project gives them, or nobody's
 * when the key names no one the toil project's data shows.
 */
function useBoardFilter(person: string | undefined) {
  const { toilProject, now } = useData();
  return useMemo(() => {
    if (!person) return null;
    const view = people({ toilProject: toilProject.name, entries: toilProject.people ?? [], wipLimit: toilProject.wipLimit ?? null, items: toilProject.items, changes: toilProject.pullRequests ?? [], now });
    const card = cardByKey(view, person);
    return { name: card?.who.name ?? null, items: card ? assignedTo(view, person, toilProject.items, toilProject.people ?? []) : [] };
  }, [person, toilProject, now]);
}

export type DashboardTab = 'overview' | 'board' | 'dependencies';

/** The toil project's own tabs (#394). The rest (pull requests, people, the worklog) are views of their own in the same frame. */
export function Dashboard({ tab = 'overview', person }: { tab?: DashboardTab; person?: string } = {}) {
  const { health: h } = useDerived();
  useSprintProgress(h);
  if (tab === 'board') return <BoardTab {...(person ? { person } : {})} />;
  if (tab === 'dependencies') return <DependenciesTab />;
  return <Overview />;
}

/**
 * The Board tab: the sprint's board with every card that needs attention
 * flagged, and a filter for only those (#394, which retired the separate
 * Needs attention panel); then each story with its pull requests, builds and
 * deployments, and the builds and deployments themselves.
 */
function BoardTab({ person }: { person?: string }) {
  const { toilProject } = useData();
  const filter = useBoardFilter(person);
  const term = useTerm();
  const words = useWords();
  const plain = usePlain();
  const [gapsOnly, setGapsOnly] = useState(false);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const { health: h, insights: prepared } = useDerived();
  // The shared filter bar (#567) narrows everything on this tab: the cards, each column's count, the lanes and the tables beneath.
  const ins = useWorkInsights();
  const { filters, query, go } = useAddress();
  const allowed = useMemo(() => {
    const where = toWhere(filters);
    return where.length === 0 ? null : new Set(ins.narrow(where).items.map((i) => i.id));
  }, [ins, filters]);
  const group = isGroupSpec(query.get('group')) ? query.get('group') : null;
  const all = h?.items ?? toilProject.items;
  const onBoard = allowed ? all.filter((i) => allowed.has(i.id)) : all;
  const flagged = needingAttention(onBoard, prepared);
  const mine = filter ? onBoard.filter((i) => filter.items.includes(i)) : onBoard;
  const cards = attentionOnly ? mine.filter((i) => flagged.includes(i)) : mine;
  const rows = trace(onBoard, toilProject.changes, toilProject.deployments);
  const shown = gapsOnly ? rows.filter((r) => r.flags.length) : rows;
  const builds = toilProject.changes.filter((c) => c.kind === 'build');
  const everyCall = [...toilProject.calls.work, ...toilProject.calls.prs, ...toilProject.calls.builds, ...toilProject.calls.deployments];

  return (
    <div className="tab-panels">
      {/* No box around the board: its columns and cards are the boxes (ui/DESIGN.md), and a phone gets the width back. */}
      <OpenPanel id="board" title={term('board', h ? 'Sprint board' : 'All the work')} calls={toilProject.calls.work} alerts={false}>
        {(toilProject.readTargets ?? []).filter((t) => !t.work).map((t) => (
          <p key={t.label} className="note">
            {t.label}: work items not read
          </p>
        ))}
        {filter && <BoardFilter name={filter.name} shown={mine.length} all={filter.items.length} />}
        <div className="board-controls">
          <FilterBar period={false} />
        <div className="board-tools">
          <Checkbox className="check" isSelected={attentionOnly} onChange={setAttentionOnly} data-attention-only="">
            <span className="box" aria-hidden="true">
              {attentionOnly ? <CheckIcon size={14} /> : null}
            </span>
            Needs attention only ({flagged.length})
          </Checkbox>
          <DimensionPicker label="Group by" value={group} options={GROUP_MENU} none="No grouping" ins={ins} onChange={(spec) => go((q) => (spec === null ? q.delete('group') : q.set('group', spec)))} />
          <span className="board-tools__help">
            <Help topic="board" note="A card's chips say what needs attention: blocked, a failing build or gone quiet. Lanes are for looking: dragging between them changes nothing." />
          </span>
        </div>
        </div>
        {allowed && (
          <p className="note" data-board-narrowed="">
            Showing {onBoard.length} of {all.length} items on the board.
          </p>
        )}
        <Board items={cards} group={group} />
      </OpenPanel>

      {/* The board is the page's one focus (#657): delivery per item, and the builds and deployments, are each a press further in. */}
      <details className="board-more" data-trace-more="">
        <summary className="btn btn--secondary">
          <SummaryChevron />
          {plain.pw('Show pull requests and builds per item', 'Show code reviews and builds per item')}
        </summary>
        <DisclosureBody>
      <Panel id="trace" title={plain.text('Stories, code reviews, builds and deployments')} calls={everyCall} alerts={false}>
        <p className="note">{words('trace.note')}</p>
        <Checkbox className="check" isSelected={gapsOnly} onChange={setGapsOnly}>
          <span className="box" aria-hidden="true">
            {gapsOnly ? <CheckIcon size={14} /> : null}
          </span>
          Only items with something to check
        </Checkbox>
        <DataTable className="trace" label="Work items and their delivery" wide rows={shown} rowKey={(r) => r.item.id} columns={traceColumns(builds, plain.on)} />
      </Panel>
        </DisclosureBody>
      </details>

      <details className="board-more" data-builds-more="">
        <summary className="btn btn--secondary">
          <SummaryChevron />
          Show the builds and deployments
        </summary>
        <DisclosureBody>
      <div className="panel-grid">
        <Panel id="builds" title={term('builds', 'Builds')} calls={toilProject.calls.builds}>
          {builds.length ? (
            <ul className="rows">
              {builds.map((c) => (
                <li key={c.id}>
                  <ChangeLink change={c} /> <Outcome of={c} />
                  <p className="evidence">
                    For code review {c.builds ? short(c.builds) : 'none'}, {dateTime(c.at)}.
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty message={words('empty.builds')} action={<EmptyLink edit href={toilProjectEditHref(toilProject.name, 'sources')}>Link a pipeline</EmptyLink>} help="toil-project-setup" />
          )}
        </Panel>

        <Panel id="deployments" title="Deployments" calls={toilProject.calls.deployments}>
          {toilProject.deployments.length ? (
            <ul className="rows">
              {toilProject.deployments.map((d) => (
                <DeploymentRow key={d.id} d={d} />
              ))}
            </ul>
          ) : (
            <Empty message={words('empty.deployments')} action={<EmptyLink edit href={toilProjectEditHref(toilProject.name, 'sources')}>Add an environment</EmptyLink>} help="toil-project-setup" />
          )}
        </Panel>
      </div>
        </DisclosureBody>
      </details>
    </div>
  );
}

/** The Dependencies tab: the blocker Gantt on the sprint's timeline (#396), then the dependency graph, with every relation listed in words under it. */
function DependenciesTab() {
  const { toilProject } = useData();
  const words = useWords();
  return (
    <div className="tab-panels">
      <h2 className="drill-title">What blocks what</h2>
      <Panel id="gantt" title="Blocker timeline" calls={[...toilProject.calls.work, ...toilProject.calls.prs, ...toilProject.calls.builds]} alerts={false} info={<Help topic="blocker-timeline" />}>
        <HiddenBlockersLink />
        <BlockerGantt />
      </Panel>
      <Panel id="graph" title="Links between items" calls={toilProject.calls.work} alerts={false} info={<InfoTip label="the links between items" tip={words('graph.note')}><p>{words('graph.note')}</p></InfoTip>}>
        <Suspense fallback={<Loader size="panel" message={words('loading.graph')} />}>
          <Graph />
        </Suspense>
      </Panel>
    </div>
  );
}

/** What the filtered board says: whose items, how many of theirs are on it, and the way back to everyone's. The shell moves focus here. */
function BoardFilter({ name, shown, all }: { name: string | null; shown: number; all: number }) {
  const { toilProject } = useData();
  const line = useRef<HTMLParagraphElement>(null);
  // Opened straight from a link or a reload, the shell moves no focus, so the board panel, heading and all, is brought into view here.
  useEffect(() => {
    // Only as far as it takes to see the filter's line: the header and tabs above it stay in view.
    (line.current?.closest('section') ?? line.current)?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  const on = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;
  return (
    <p id="board-filter" ref={line} className="board-filter" tabIndex={-1}>
      {name === null ? (
        <>The People view's link named nobody this Toil project's data shows, so no items are shown. </>
      ) : (
        <>
          Showing {name}'s items: {on(shown)} on this board{all > shown ? `, of ${on(all)} assigned to them in all` : ''}.{' '}
        </>
      )}
      <NavButton href={boardHref(toilProject.name)} size="sm">
        Show everyone's
      </NavButton>{' '}
      <NavButton href={peopleHref(toilProject.name)} kind="quiet" size="sm">
        Back to People
      </NavButton>
    </p>
  );
}

/**
 * How far through its sprint the toil project is, from 0 on day one to 1 on the
 * last, as `--sprint-progress` on the page, for a theme's sky to follow
 * (Harvest's dawn to dusk). It is decoration: the top row says the day
 * in words. Off the toil project's tabs, there is no sprint, and the property goes.
 */
function useSprintProgress(h: Health | null) {
  const progress = h && h.days.total > 1 ? Math.min(1, Math.max(0, (h.days.gone - 1) / (h.days.total - 1))) : null;
  useEffect(() => {
    if (progress === null) return;
    const root = document.documentElement;
    root.style.setProperty('--sprint-progress', progress.toFixed(3));
    return () => {
      root.style.removeProperty('--sprint-progress');
    };
  }, [progress]);
}

function DeploymentRow({ d }: { d: Deployment }) {
  const name = d.url ? <ExternalLink href={d.url}>{d.name}</ExternalLink> : <span>{d.name}</span>;
  return (
    <li>
      <h3 className="env">{d.environment}</h3>
      <p>
        {name} <span className={`outcome outcome--${d.outcome}`}>{d.state}</span>
      </p>
      <p className="evidence">
        {d.version ? `${d.version}, ` : ''}commit <code>{d.commit}</code>.{' '}
        {d.unknownCommit ? (
          <span className="failure">No listed code review merged as this commit.</span>
        ) : (
          <>
            Includes {d.includes.length} merged code {d.includes.length === 1 ? 'review' : 'reviews'}
            {d.items.length ? (
              <>
                , for <Items ids={d.items} />
              </>
            ) : (
              ', none for this sprint'
            )}
            .
          </>
        )}
      </p>
    </li>
  );
}
