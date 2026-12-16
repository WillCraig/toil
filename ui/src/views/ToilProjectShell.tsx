/**
 * Every toil project page's frame (#394): a top row with the toil project's name,
 * when its data was read, the sprint's day, and the Ask bar; then three tabs,
 * Summary, Backlog and Team (#657: seven tabs were too many to choose between);
 * then the view itself, with the Agents panel behind one button: beside the view
 * from 1200px wide once opened, a drawer below that. The tabs are links, one route
 * each, so a view keeps its own address.
 *
 * The other pages are drill-ins, never tabs (principle 11): the sprint board (the
 * tracker shows it already, so it is a step in, not the main focus), what blocks
 * what and code reviews each keep their own address, open from a card on the
 * Summary or a button on the Backlog, sit in the command palette, and carry one
 * quiet "Back to Summary" button at their top. The Backlog holds Ready check, Sort,
 * Rules and Hidden blockers behind one segmented control (views/CommandCenter.tsx),
 * and Team holds People, Stand-up and What happened behind another. Seven tabs
 * became three, a reorganisation that, for once, removed two layers.
 *
 * `peek` (#494) is the item a `?item=` address names: its drawer takes the
 * Agents panel's place beside the view, or covers the view on a narrower
 * screen, and the view behind it stays where it was. `agent` (#697) is the
 * assignment an `?agent=` address names: one agent's work on an item, in the
 * same place. An item opened from inside it sits over it, and closing that
 * one comes back.
 *
 * A theme's moments (#419) play here: its toil project entrance as the toil project
 * opens, and its tab transition as a tab changes, each by transform and
 * opacity only, at the Theme motion level, and not at all at off.
 */

import type { AssignMode } from '../assign/model.ts';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, DialogTrigger, Menu, MenuItem, MenuTrigger, Modal, ModalOverlay, Popover } from 'react-aria-components';
import { AskBar } from '../components/ask.tsx';
import { ItemDrawer } from '../components/briefing.tsx';
import { Editable, SourceBadges } from '../components/toil-project-head.tsx';
import { jobHref } from '../components/jobs.tsx';
import { Scroller, Truncate, useMediaQuery } from '../components/layout.tsx';
import { MoreIcon } from '../components/icons.tsx';
import { NavButton } from '../components/nav-button.tsx';
import { useAgentsPanelOpen } from '../assign/panel-choice.ts';
import { AgentsSidebar, useAgentsSummary } from '../assign/sidebar.tsx';
import { AssignModal } from '../assign/views.tsx';
import { AgentDrawer } from '../assign/drawer.tsx';
import { useUiCommand } from '../commands.ts';
import { useData, useDerived } from '../data.ts';
import { useStoredDiagram } from '../diagram-saved.ts';
import { ItemsDrawer } from '../components/items-drawer.tsx';
import { ClassifyNoticeLine } from '../components/reclassify.tsx';
import { useAppliedSince } from '../applied.ts';
import { commandCenterHref, dateTime, diagramHref, toilProjectEditHref, toilProjectHref, peopleHref, relativeTime, standupHref, worklogHref } from '../format.ts';
import { RelativeTime, useViewedAt } from '../components/relative-time.tsx';
import { blockedNotStarted, BLOCKED_WHY } from '../model/readiness.ts';
import { inSentence } from '../rules.ts';
import { useTerm, useTheme } from '../skins.tsx';
import { usePlain } from '../plain-words.ts';
import { momentsOf, useEnter } from '../moments/Moments.tsx';
import { MOTION_MS, useTabInk } from '../motion.ts';
import './toil-project-shell.css';
import { AgentMark } from '../components/agent-mark.tsx';

export type ToilProjectTab = 'overview' | 'tickets' | 'team';

/** Which of Team's three pages is showing, for its segmented control. */
export type TeamPage = 'people' | 'standup' | 'worklog';

/**
 * A toil project's tabs, in order: the command palette (#416) jumps to each of them in every toil project. One tab is one page and the
 * page does not repeat the tab's name as a title (#567). What a page is lives in the Help menu, not in an (i) on the tab row (#657).
 * One name per screen (#709): the label is the screen's name, so no hover repeats it; the names it had before are only `words`, which
 * the palette still matches, for anyone who learnt them.
 */
export const TOIL_PROJECT_TABS: ReadonlyArray<{ id: ToilProjectTab; label: string; plain: string; words?: string; href: (toilProject: string) => string }> = [
  { id: 'overview', label: 'Summary', plain: 'Summary', words: 'overview home briefing', href: toilProjectHref },
  { id: 'tickets', label: 'Backlog', plain: 'Backlog', words: 'readiness ready check command center tickets', href: commandCenterHref },
  { id: 'team', label: 'Team', plain: 'Team', href: peopleHref },
];

/** Team's pages, in the order its segmented control shows them. */
export const TEAM_PAGES: ReadonlyArray<{ id: TeamPage; label: string; href: (toilProject: string) => string }> = [
  { id: 'people', label: 'People', href: peopleHref },
  { id: 'standup', label: 'Stand-up', href: (d) => standupHref(d) },
  { id: 'worklog', label: 'What happened', href: (d) => worklogHref(d) },
];

/** Below this width the Agents panel is a drawer behind a button; at 1200px and wider the button opens it beside the view. */
export const SIDEBAR_WIDE = '(min-width: 1200px)';

/** Below this width the project's description and sources fold behind a button, so the Ask row and the tabs are what a phone opens on. */
export const PHONE_BAR = '(max-width: 599px)';

/**
 * The toil project's top row and tabs, the view, and the Agents sidebar (the project picker is in the app's header). `heading`
 * makes the toil project's name the page's h1, for the pages that have no heading of their own. `team` says which of Team's
 * pages is showing, and `back` is the one way back up from a drill-in ("Back to Summary").
 */
export function ToilProjectShell({ tab, heading, team, back, peek = null, items = null, agent = null, children }: { tab: ToilProjectTab | null; heading: boolean; team?: TeamPage; back?: { label: string; href: string } | null; peek?: string | null; items?: string | null; agent?: string | null; children: ReactNode }) {
  const { toilProject, config, described } = useData();
  const { health: h } = useDerived();
  const term = useTerm();
  const wide = useMediaQuery(SIDEBAR_WIDE);
  // On a phone the description and the sources sit behind a button beside the name, one tap away.
  const phone = useMediaQuery(PHONE_BAR);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [sideOpen] = useAgentsPanelOpen();
  const moments = momentsOf(useTheme());
  const shell = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  useEnter(shell, moments.entrance, toilProject.name, { ms: 420 });
  useEnter(view, moments.tabs, `${tab ?? ''}:${team ?? ''}`, { onMount: false, ms: MOTION_MS.press });
  // One underline under the chosen tab, sliding between tabs where motion is welcome (src/motion.css).
  const tabList = useRef<HTMLUListElement>(null);
  useTabInk(tabList, tab ?? undefined);
  // The Backlog badge is the Blocked figure the page opens on (the items not started yet), worked out the same way, so the
  // number on the tab is one the page it opens shows. A ticket rule never blocks an item (it is an AI agent's reading), so the count is exact whether or not they are judged.
  const blocked = useMemo(() => blockedNotStarted(toilProject.items, toilProject.readiness), [toilProject]);
  const name = (
    <Editable bare field="name" toilProject={toilProject.name} value={toilProject.name} config={config ?? null} onSaved={described ?? (() => undefined)}>
      {toilProject.name}
    </Editable>
  );
  const plain = usePlain();
  const { pw } = plain;
  const tabs: Array<{ id: ToilProjectTab; href: string; label: string; title?: string; count?: { n: number; label: string; tone: 'blocked'; why?: string } }> = TOIL_PROJECT_TABS.map((t) => ({
    id: t.id,
    href: t.href(toilProject.name),
    label: pw(t.label, t.plain),
    ...(plain.on && t.plain !== t.label ? { title: plain.title(t.label)! } : {}),
    ...(t.id === 'tickets' ? { count: { n: blocked, label: 'blocked', tone: 'blocked' as const, why: inSentence(BLOCKED_WHY) } } : {}),
  }));
  return (
    <div className="toil-project-shell" data-wide-sidebar={wide || undefined} data-side={(wide && (sideOpen || Boolean(peek) || Boolean(items) || Boolean(agent))) || undefined} data-items={(Boolean(items) && !peek && !agent) || undefined} data-agent={(Boolean(agent) && !peek) || undefined} ref={shell}>
      <div className="toil-project-bar">
        <div className="toil-project-bar__id">
          <div className="toil-project-bar__line">
            {heading ? (
              <h1 tabIndex={-1} className="toil-project-bar__name">
                {name}
              </h1>
            ) : (
              <p className="toil-project-bar__name">{name}</p>
            )}
            <ReadBadge />
            {h && <span className="sprint-chip">{term('sprint', `${h.sprint.name}: day ${h.days.gone} of ${h.days.total}`)}</span>}
            {phone && (
              <Button className="btn btn--quiet btn--sm" aria-expanded={aboutOpen} aria-controls="toil-project-about" onPress={() => setAboutOpen(!aboutOpen)} data-about-toggle="">
                Details<span className="sr-only"> of {toilProject.name}: description and sources</span>
              </Button>
            )}
          </div>
          {(!phone || aboutOpen) && (
            <div className="toil-project-bar__about" id="toil-project-about">
              <p className="toil-project-bar__desc">
                <Editable bare field="description" toilProject={toilProject.name} value={toilProject.description} config={config ?? null} onSaved={described ?? (() => undefined)}>
                  {toilProject.description ? (
                    <Truncate className="toil-project-bar__desc-text" title={toilProject.description}>
                      {toilProject.description}
                    </Truncate>
                  ) : (
                    <span className="note">No description</span>
                  )}
                </Editable>
              </p>
              <SourcesButton />
              <MoreMenu />
            </div>
          )}
        </div>
        <div className="toil-project-bar__ask">
          <AskBar />
          <AgentsButton wide={wide} />
        </div>
      </div>
      <div className="toil-project-tabs-row" data-tabs-row="">
        <Scroller label={'Toil project views'} className="toil-project-tabs">
          <nav aria-label={`${toilProject.name} views`}>
            <ul ref={tabList} data-tab-ink="">
              {tabs.map((t) => (
                <li key={t.id}>
                  {/* With a count, the tab's name is one plain phrase, "Backlog, 12 blocked", in every reader. The space before the count is
                      what lets the visible "Backlog 12 blocked" match that name; the tab's flex gap draws it, so it adds nothing on screen. */}
                  <a href={t.href} id={`tab-${t.id}`} aria-current={t.id === tab ? 'page' : undefined} data-tab={t.id} title={t.title} aria-label={t.count && t.count.n > 0 ? `${t.label}, ${t.count.n} ${t.count.label}` : undefined}>
                    {t.label}
                    {t.count && t.count.n > 0 && (
                      <>
                        {' '}
                        {/* The badge says what it counts, "3 blocked", so nobody has to guess which of the page's figures it is (#709). */}
                        <span className={`tab-count tab-count--${t.count.tone}`} title={`${t.count.n} ${t.count.label}${t.count.why ? `: ${t.count.why}` : ''}`} data-tab-count={t.count.label}>
                          {t.count.n} {t.count.label}
                        </span>
                      </>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </Scroller>
      </div>
      {tab === 'team' && team && (
        <div className="segmented backlog-sections" role="group" aria-label="Team" data-team-pages="">
          {TEAM_PAGES.map((p) => (
            <NavButton key={p.id} href={p.href(toilProject.name)} kind="quiet" size="sm" className="segmented__item" aria-current={p.id === team ? 'page' : undefined} data-team-page={p.id}>
              {p.label}
            </NavButton>
          ))}
        </div>
      )}
      {back && (
        <p className="drill-back">
          <NavButton href={back.href} kind="quiet" size="sm" data-back="">
            <span aria-hidden="true">‹</span> Back to {back.label}
          </NavButton>
        </p>
      )}
      <ClassifyNoticeLine />
      <PaletteAssign />
      <div className="toil-project-body">
        {/* The page is labelled by its tab, so it needs no heading of its own to be named; focus lands here when a page has none (App.tsx). */}
        <div className="toil-project-main" ref={view} data-tab-panel="" data-drill-target="" tabIndex={-1} {...(tab ? { role: 'group', 'aria-labelledby': `tab-${tab}` } : {})}>
          {children}
        </div>
        {peek ? (
          <ItemDrawer id={peek} />
        ) : agent ? (
          <AgentDrawer id={agent} />
        ) : items ? (
          <ItemsDrawer spec={items} />
        ) : (
          wide &&
          sideOpen && (
            <aside className="agents-side" aria-labelledby="agents">
              <div className="agents-side__scroll">
                <AgentsSidebar />
              </div>
            </aside>
          )
        )}
      </div>
    </div>
  );
}

/**
 * When the data on screen was read, as a small badge beside the name (#657): "Read 07:30 UTC", with the whole sentence
 * ("read without changing anything") in its tooltip and its accessible name, so where the data came from stays on
 * screen (principle 4). Pressed, it brings the Sync panel into view, where the sources and Sync now are; the sample has
 * no Sync panel, so there it is a badge and nothing more.
 */
function ReadBadge() {
  const { now, preview, unsynced, toilProject } = useData();
  const plain = usePlain();
  // When the data was read, said the way a person says it ("a few moments ago", "yesterday"), the exact time in the tooltip (#714).
  const viewedAt = useViewedAt();
  const at = relativeTime(now, viewedAt);
  // A change applied since the read (#657) means the read no longer stands alone, so the badge drops "without changing anything"
  // rather than contradict the "N changes applied since" line beside it.
  const applied = useAppliedSince(now);
  const full = `${preview ? 'Sample data' : 'Data'} read ${dateTime(now)}${applied > 0 ? '' : ` ${plain.pw('through toil, changing nothing', 'without changing anything')}`}`;
  if (preview) {
    return (
      <span className="read-badge" title={full} data-read-badge="">
        <span aria-hidden="true">
          Read <RelativeTime at={now} now={viewedAt} />
        </span>
        <span className="sr-only">{full}</span>
      </span>
    );
  }
  return (
    <Button
      className="btn btn--quiet btn--sm read-badge"
      // The name starts with what the badge shows, so a voice user can say what they see (WCAG 2.5.3); the whole sentence follows.
      aria-label={unsynced ? `Not read yet. Toil UI hasn't synced ${toilProject.name}. Show the Sync panel` : `Read ${at}. ${full}. Show the Sync panel`}
      onPress={() => {
        const head = document.getElementById('sync-heading');
        head?.scrollIntoView?.({ block: 'center' });
        head?.focus({ preventScroll: true });
      }}
      data-read-badge=""
    >
      {/* Never synced, `now` is only the clock the page opened on: "Read a few moments ago" would claim a read that never happened. */}
      {unsynced ? (
        <span title={`Toil UI hasn't synced ${toilProject.name}, so nothing here has been read yet`}>Not read yet</span>
      ) : (
        <span title={full}>
          Read <RelativeTime at={now} now={viewedAt} />
        </span>
      )}
    </Button>
  );
}

/**
 * The toil project's sources, folded behind one button ("6 sources", #657) that opens them: each tool and the
 * connection it reads through. Where the data comes from is one press away, never gone (principle 4).
 */
function SourcesButton() {
  const { toilProject } = useData();
  const n = toilProject.sources.length;
  if (!n) return <SourceBadges sources={toilProject.sources} toilProject={toilProject.name} bare />;
  return (
    <DialogTrigger>
      <Button className="btn btn--quiet btn--sm" data-sources-open="">
        {n === 1 ? '1 source' : `${n} sources`}
      </Button>
      <Popover className="popover" placement="bottom start" offset={6}>
        <Dialog className="sources-popover" aria-label={`${toilProject.name}'s sources`}>
          <SourceBadges sources={toilProject.sources} toilProject={toilProject.name} bare />
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

/**
 * The project's one "More" menu (#657): its architecture (the picture when one is kept, the job that draws one when
 * none is) and the way to change the project, where they were two links on the row.
 */
function MoreMenu() {
  const { toilProject } = useData();
  const stored = useStoredDiagram();
  const kept = stored.known && stored.kept;
  return (
    <MenuTrigger>
      <Button className="btn btn--quiet btn--sm" aria-label={`More for ${toilProject.name}`} data-project-more="">
        More <MoreIcon size={16} />
      </Button>
      <Popover className="popover menu-popover" placement="bottom start" offset={6}>
        <Menu className="menu" aria-label={`More for ${toilProject.name}`}>
          {kept ? (
            <MenuItem id="diagram" className="menu-item" href={diagramHref(toilProject.name)} data-diagram-link="">
              See its architecture
            </MenuItem>
          ) : (
            <MenuItem id="draw" className="menu-item" href={jobHref(toilProject.name, 'map-codebase')} data-job-link="map-codebase">
              Draw its architecture
            </MenuItem>
          )}
          <MenuItem id="edit" className="menu-item" href={toilProjectEditHref(toilProject.name, 'sources')} data-edit-project="">
            Edit {toilProject.name}
          </MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

/** The Assign dialog for the item the command palette (#416) named, where this toil project assigns work to agents. */
function PaletteAssign() {
  const { byId, assignments } = useData();
  const [asked, setAsked] = useState<{ id: string; mode?: AssignMode } | null>(null);
  useUiCommand((c) => {
    if (c.kind === 'assign') setAsked({ id: c.id, ...(c.mode ? { mode: c.mode } : {}) });
  });
  const item = asked ? byId.get(asked.id) : undefined;
  if (!assignments || !item) return null;
  return <AssignModal item={item} mode={asked?.mode} isOpen onOpenChange={(open) => !open && setAsked(null)} />;
}

/**
 * The one way into the Agents panel from the frame (#552), labelled "AI agents" in plain words and carrying how many
 * things wait on a person. From 1200px wide it opens and closes the panel beside the view, and remembers which; below that
 * it opens the drawer. The command palette (Open the Agents panel) reaches the same panel without it; there is no keyboard shortcut.
 */
function AgentsButton({ wide }: { wide: boolean }) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useAgentsPanelOpen();
  const summary = useAgentsSummary();
  const plain = usePlain();
  // The palette's "Open the Agents panel": beside the view where it fits, the drawer where it doesn't.
  useUiCommand((c) => {
    if (c.kind !== 'agents') return;
    if (wide) setSide(true);
    else setOpen(true);
  });
  return (
    <>
      {/* No hover: the button's words are already the screen's name, AI agents (#709). */}
      {/* The name comes from what it shows, the count read once with its words ("AI agents 5 need you"): a hidden count
          and a separate ", 5 need you" read as "AI agents 5 , 5 need you", and a name set whole no longer
          matched the visible text (WCAG 2.5.3). */}
      <Button className="btn btn--secondary agents-open" onPress={() => (wide ? setSide(!side) : setOpen(true))} aria-expanded={wide ? side : undefined} data-agents-open="">
        {/* Its whole word at every width: on a phone it takes a row of its own under Ask, rather than shrinking to "AI". */}
        <AgentMark />
        <span className="agents-open__label">{plain.pw('Agents', 'AI agents')}</span>
        {summary.needsYou > 0 && (
          <>
            {/* The spaces are for the name only: a flex row draws no space-only text, and the gap already sets the count apart. */}
            {' '}
            {/* The count says what it counts, on screen as to a reader: "2 need you" (#709). */}
            <span className="tab-count" data-agents-count="">
              {summary.needsYou} {summary.needsYou === 1 ? 'needs' : 'need'} you
            </span>
          </>
        )}
      </Button>
      {!wide && (
        <ModalOverlay className="drawer-overlay" data-backdrop="" isDismissable isOpen={open} onOpenChange={setOpen}>
          <Modal className="agents-drawer">
            <Dialog className="agents-drawer__dialog" aria-labelledby="agents">
              <div className="agents-drawer__head">
                <Button className="btn btn--small agents-close" onPress={() => setOpen(false)} data-agents-close="">
                  Close
                </Button>
              </div>
              <AgentsSidebar />
            </Dialog>
          </Modal>
        </ModalOverlay>
      )}
    </>
  );
}
