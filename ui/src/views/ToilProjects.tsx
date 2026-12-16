/**
 * Where Toil UI opens (#342): every toil project toil can see (`toil projects
 * list`), one row each, dense enough to scan: its name and a line of
 * description, the sprint, what is in progress, blocked and waiting on review,
 * and when it was read. The whole row opens the toil project. The rest (the
 * burn-up, the past week's trends, the people, the sources and what changed since
 * this browser last looked) is one press in, under the row's chevron, and never
 * dropped (principle 11). Each row reads the same data its dashboard does
 * (src/load.ts), which the local app answers from the cache, so opening the page
 * asks no tracker anything, and a dashboard opened from here is already loaded.
 * The toil project opened most recently, or else the one with the most in motion,
 * comes first. Name and description are edited in place, through `toil projects
 * describe`. A toil project is one body of work, so this is the list of things
 * someone might be asked about in a meeting, which is a shorter list than the
 * org chart, and now a shorter page than it too.
 */

import { useId, useState, type ReactNode } from 'react';
import { EditDetails, MiniBurnup, Trend, type Described } from '../components/toil-project-head.tsx';
import { ArchiveNoticeLine, ArchivedDisclosure, type ArchiveNotice } from '../components/archive.tsx';
import { CardMenu, type CardMenuItem } from '../components/card-menu.tsx';
import { ChevronDownIcon, ChevronRightIcon } from '../components/icons.tsx';
import { Truncate } from '../components/layout.tsx';
import { Unread } from '../components/unread.tsx';
import { applyOrder, moveBy, readOrder, writeOrder } from '../project-order.ts';
import { Sources } from '../components/panel.tsx';
import { Help } from '../components/help.tsx';
import { FirstRun, firstRunShows } from '../components/first-run.tsx';
import type { ConfigApi } from '../config.ts';
import { dateTime, day, relativeTime, sourceLabel, toilProjectEditHref, toilProjectHref } from '../format.ts';
import type { ArchivedToilProject, ToilProjectData, ToilProjectSummary } from '../load.ts';
import { lastOpened, lookedSince } from '../looked.ts';
import { drillClick } from '../motion.ts';
import { previewOf, type ToilProjectPreview } from '../model/preview.ts';
import { useSkins, useWords } from '../skins.tsx';
import type { Call } from '../toil.ts';
import './toil-projects.css';

/** A toil project's last sync, as the sync panel has it. */
export interface SyncedAt {
  at: string;
  status: 'ok' | 'partial' | 'failed';
  /** The last sync that saved data, which is what the views show; null when every sync failed and nothing was read. */
  savedAt?: string | null;
}

type Loaded = { ok: true; value: ToilProjectData } | { ok: false; message: string };

export interface ToilProjectsProps {
  toilProjects: ToilProjectSummary[];
  calls: Call[];
  /** Each toil project's data as its dashboard loads it, filled in as each one arrives. */
  loaded: Record<string, Loaded | undefined>;
  now: string;
  /** Each toil project's last sync, from the sync panel; null where there is no sync (the preview). */
  synced: Record<string, SyncedAt> | null;
  config: ConfigApi | null;
  onDescribed: (d: Described) => void;
  /** Starts a sync, where Toil UI keeps a cache (#416): the first-run checklist's last step. */
  onSync?: (() => void) | undefined;
  /** The archived Toil projects (#561); null when they could not be read, which draws nothing. */
  archived?: ArchivedToilProject[] | null;
  /** Archives or unarchives one, where the page may change things; absent in the preview. */
  onArchive?: ((name: string, archive: boolean) => void) | undefined;
  /** What the last archive did, with the undo beside it. */
  notice?: ArchiveNotice | null;
  onDismissNotice?: (() => void) | undefined;
}

/** The row that leads: the only one, else the toil project opened most recently here, else the one with the most in motion. */
export function leadOf(names: string[], previews: Map<string, ToilProjectPreview>, settled: boolean): string | null {
  if (names.length === 1) return names[0]!;
  const opened = lastOpened(names);
  if (opened) return opened;
  // Chosen once every row has its figures, so the lead doesn't change places as they arrive.
  if (!settled) return null;
  const ranked = names.filter((n) => previews.has(n)).sort((a, b) => previews.get(b)!.motion - previews.get(a)!.motion);
  return ranked[0] && previews.get(ranked[0])!.motion > 0 ? ranked[0] : null;
}

export function ToilProjects({ toilProjects, calls, loaded, now, synced, config, onDescribed, onSync, archived = null, onArchive, notice = null, onDismissNotice }: ToilProjectsProps) {
  const words = useWords();
  const previews = new Map<string, ToilProjectPreview>();
  for (const d of toilProjects) {
    const l = loaded[d.name];
    if (l?.ok) previews.set(d.name, previewOf(l.value, now, lookedSince(d.name)));
  }
  // The person's own order wins once they have moved a row; until then the one opened last, or with the most in motion, leads.
  const [saved, setSaved] = useState(readOrder);
  const lead = saved.length === 0 ? leadOf(toilProjects.map((d) => d.name), previews, toilProjects.every((d) => loaded[d.name] !== undefined)) : null;
  const byLead = lead ? [...toilProjects.filter((d) => d.name === lead), ...toilProjects.filter((d) => d.name !== lead)] : toilProjects;
  const names = applyOrder(byLead.map((d) => d.name), saved);
  const ordered = names.map((n) => toilProjects.find((d) => d.name === n)!);
  const move = (name: string, by: number) => {
    const next = moveBy(names, name, by);
    setSaved(next);
    writeOrder(next);
  };
  return (
    <>
      <div className="view-head">
        <div className="view-head__row">
          <h1 tabIndex={-1}>Toil projects</h1>
          {/* Into the short wizard that creates a Toil project (#561). */}
          <a className="btn btn--accent" href="#/new-project" data-new-toil-project="">
            New Toil project
          </a>
        </div>
        <p className="lede">
          {words('toilProjects.lede')} <Help topic="toilProjects" />
        </p>
      </div>
      {/* The first run (#416), in place of the empty state, whose one line it keeps above the steps that fill the page. */}
      {firstRunShows(toilProjects.length, synced, Boolean(onSync)) && <FirstRun toilProjects={toilProjects.length} synced={synced} config={config} onSync={onSync} {...(toilProjects.length === 0 ? { lede: words('empty.toilProjects') } : {})} />}
      {notice && onArchive && <ArchiveNoticeLine notice={notice} onUndo={onArchive} onDismiss={() => onDismissNotice?.()} />}
      {toilProjects.length === 0 ? null : (
        <div className="project-list">
          {/* The column names, for the eye only: each figure in a row carries its own words for a screen reader. */}
          <div className="project-list__head" aria-hidden="true">
            <span className="project-list__h project-list__h--name">Toil project</span>
            <span className="project-list__h project-list__h--sprint">Sprint</span>
            <span className="project-list__h project-list__h--figs">
              <span>In progress</span>
              <span>Blocked</span>
              <span>Code reviews waiting</span>
            </span>
            <span className="project-list__h project-list__h--read">Read</span>
          </div>
          <ul className="project-list__rows">
            {ordered.map((d, i) => (
              <li key={d.name}>
                <ToilProjectRow summary={d} loaded={loaded[d.name]} preview={previews.get(d.name) ?? null} synced={synced ? (synced[d.name] ?? null) : undefined} now={now} lead={d.name === lead} config={config} onDescribed={onDescribed} place={{ index: i, count: ordered.length, move: (by) => move(d.name, by) }} {...(onArchive ? { onArchive: (name: string) => onArchive(name, true) } : {})} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <ArchivedDisclosure archived={archived} onUnarchive={onArchive ? (name) => onArchive(name, false) : null} />
      <Sources calls={calls} />
    </>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The most avatars a row's details show before they count the rest. */
export const MAX_AVATARS = 6;

/** One figure in a row: the number, or a dash for one nobody read (principle 12), with its words beside it for a reader and a narrow screen. */
function Fig({ value, label, tone }: { value: number | null; label: string; tone?: 'danger' | undefined }) {
  return (
    <li className={`project-row__fig${tone ? ` project-row__fig--${tone}` : ''}`}>
      {value === null ? <Unread className="project-row__num project-row__num--unknown" /> : <span className="project-row__num">{value}</span>} <span className="project-row__label">{label}</span>
    </li>
  );
}

function ToilProjectRow({
  summary: d,
  loaded,
  preview,
  synced,
  now,
  lead,
  config,
  onDescribed,
  onArchive,
  place,
}: {
  place: { index: number; count: number; move: (by: number) => void };
  summary: ToilProjectSummary;
  loaded: Loaded | undefined;
  preview: ToilProjectPreview | null;
  /** undefined: nothing syncs here; null: never synced. */
  synced: SyncedAt | null | undefined;
  now: string;
  lead: boolean;
  config: ConfigApi | null;
  onDescribed: (d: Described) => void;
  onArchive?: ((name: string) => void) | undefined;
}) {
  const words = useWords();
  const ids = useId();
  const heading = `toil-project-${d.name}`;
  const detailsId = `${ids}-details`;
  /** Has anything been read for this Toil project? Never synced (null) means its figures are unknown, not zero. Sample data (undefined) counts as read. */
  const read = synced !== null;
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const mayEdit = Boolean(config && !config.disabled);
  const items: CardMenuItem[] = [
    ...(mayEdit
      ? [
          { id: 'edit', label: 'Edit' },
          { id: 'edit-sources', label: 'Edit sources', href: toilProjectEditHref(d.name, 'sources') },
        ]
      : []),
    ...(place.count > 1 ? [{ id: 'earlier', label: 'Move earlier', disabled: place.index === 0, separated: mayEdit }, { id: 'later', label: 'Move later', disabled: place.index === place.count - 1 }] : []),
    ...(onArchive ? [{ id: 'archive', label: 'Archive', separated: true }] : []),
  ];
  const act = (id: string) => {
    if (id === 'edit') setEditing(true);
    else if (id === 'earlier') place.move(-1);
    else if (id === 'later') place.move(1);
    else if (id === 'archive') onArchive?.(d.name);
  };
  // A figure is a number once something was read and the row's data is in; until then it is a dash, never 0.
  const figure = (n: number | undefined) => (read && preview && n !== undefined ? n : null);
  const s = preview?.sprint ?? null;
  let sprint: ReactNode;
  if (!loaded) {
    sprint = (
      <span className="note" role="status" data-row-loading="">
        {words('loading.card')}
      </span>
    );
  } else if (!loaded.ok) {
    sprint = <span className="failure">Its work couldn't be read: {loaded.message}</span>;
  } else if (!read || !preview) {
    sprint = <Unread label="Sprint: not read yet" />;
  } else if (s) {
    sprint = (
      <>
        <span className="project-row__sprint-name">{s.name}</span>{' '}
        <span className="project-row__sprint-days">
          {/* What is left, in the Summary's own words ("working days", "points left"), so the two screens state one fact one way. */}
          {s.scope === null
            ? `${plural(s.daysLeft, 'working day')} left, no points read`
            : s.done === null
              ? `${plural(s.daysLeft, 'working day')} left, ${plural(s.scope, 'point')} in all, how many done not read`
              : `${plural(s.daysLeft, 'working day')} and ${s.scope - s.done} of ${plural(s.scope, 'point')} left`}
        </span>
      </>
    );
  } else sprint = <span className="note">No sprint</span>;
  return (
    <article className={`project-row${editing ? ' project-row--editing' : ''}`} aria-labelledby={heading} data-lead={lead || undefined} data-toil-project-row={d.name}>
      {/* The line the eye scans. Its name is the one control that opens the toil project, stretched over the whole line. */}
      <div className="project-row__line">
        <button type="button" className="project-row__toggle" aria-expanded={open} aria-controls={detailsId} aria-label={`Details for ${d.name}`} onClick={() => setOpen(!open)} data-row-details-toggle="">
          {open ? <ChevronDownIcon size={16} /> : <ChevronRightIcon size={16} />}
        </button>
        <div className="project-row__name">
          {editing ? (
            <>
              <h2 id={heading} className="sr-only">
                {d.name}
              </h2>
              <EditDetails toilProject={d.name} name={d.name} description={d.description} config={config} onSaved={onDescribed} onClose={() => setEditing(false)} />
            </>
          ) : (
            // The link holds the name alone, so its name is the text it shows; it still covers the row (its ::after). The
            // description is cut to one line beside it; the page the link opens shows it whole, and keyboard focus opens it in place.
            <>
              <a className="project-row__open" href={toilProjectHref(d.name)} data-press="" onClick={drillClick}>
                <h2 id={heading} className="project-row__title">
                  {d.name}
                </h2>
              </a>
              {d.description && (
                <Truncate className="project-row__desc" title={d.description}>
                  {d.description}
                </Truncate>
              )}
            </>
          )}
        </div>
        <p className="project-row__sprint">{sprint}</p>
        <ul className="project-row__figs" aria-label="Counts">
          <Fig value={figure(preview?.inProgress)} label="in progress" />
          <Fig value={figure(preview?.blocked)} label="blocked" tone={read && preview?.blocked ? 'danger' : undefined} />
          <Fig value={figure(preview?.awaitingReview)} label={read && preview?.awaitingReview === 1 ? 'code review waiting' : 'code reviews waiting'} />
        </ul>
        <p className="project-row__read">
          <ReadWhen synced={synced} now={now} />
          {preview && read && preview.changedSince ? <span className="project-row__since">{plural(preview.changedSince, 'change')} since you last looked</span> : null}
        </p>
        <div className="project-row__menu">
          <CardMenu name={d.name} items={items} onAction={act} />
        </div>
      </div>
      <div id={detailsId} className="project-row__details" hidden={!open}>
        {open && <RowDetails summary={d} preview={preview} read={read} />}
      </div>
    </article>
  );
}

/** When the row's data was read, said as the toil project's own header says it, the exact time on hover. */
function ReadWhen({ synced, now }: { synced: SyncedAt | null | undefined; now: string }) {
  // Sample data has no sync: it was read at the app's own clock, so that day sits beside its source and the exact time on hover.
  if (synced === undefined)
    return (
      <span className="project-row__when" title={`Read ${dateTime(now)}`}>
        Sample data, <span className="project-row__at">read {day(now)}</span>
      </span>
    );
  // The views show the last sync that saved data; a later one that failed is said beside it.
  const at = synced === null ? null : synced.savedAt === undefined ? synced.at : synced.savedAt;
  if (synced === null || at === null) return <span className="project-row__when">Not read yet</span>;
  return (
    <span className="project-row__when" title={`Read ${dateTime(at)}`}>
      Read {relativeTime(at, now)}
      {synced.status === 'partial' && <span className="project-row__sync--warn">, some sources failed</span>}
      {synced.status === 'failed' && <span className="project-row__sync--danger">, the last update failed</span>}
    </span>
  );
}

/** One press in: the burn-up, the past week, the people, the sources and what changed since this browser last looked. */
function RowDetails({ summary: d, preview, read }: { summary: ToilProjectSummary; preview: ToilProjectPreview | null; read: boolean }) {
  const { Avatar } = useSkins();
  const shown = preview?.people.slice(0, MAX_AVATARS) ?? [];
  const more = (preview?.people.length ?? 0) - shown.length;
  const sprint = read ? (preview?.sprint ?? null) : null;
  return (
    <div className="project-row__more">
      {sprint && (
        <section className="project-row__part" aria-label="Sprint">
          <p className="project-row__part-text">
            {sprint.name}: {plural(sprint.daysLeft, 'working day')} left of {sprint.daysTotal}, {sprint.scope === null ? 'no points read' : `${sprint.done} of ${plural(sprint.scope, 'point')} done`}
          </p>
          <MiniBurnup sprint={sprint} />
        </section>
      )}
      {preview && read && (
        <ul className="trends project-row__part" aria-label="The past 7 days">
          <Trend label="Items done, past 7 days" days={preview.trend.closed} undated={preview.trend.undated.closed} noun="done items" />
          <Trend label="Code reviews merged, past 7 days" days={preview.trend.merged} undated={preview.trend.undated.merged} noun="merged code reviews" />
        </ul>
      )}
      <div className="project-row__part project-row__facts">
        {shown.length > 0 && (
          <ul className="avatars" aria-label={`People: ${preview!.people.map((p) => p.name).join(', ')}`}>
            {shown.map((p) => (
              <li key={p.key}>
                <Avatar person={{ id: p.key, name: p.name, email: null }} labelled />
              </li>
            ))}
            {more > 0 && (
              <li className="avatars__more" aria-hidden="true">
                +{more}
              </li>
            )}
          </ul>
        )}
        {d.sources.length ? (
          // Plain grey words, not tags: a source is an attribute, and chips are kept for status (ui/DESIGN.md).
          <ul className="project-row__sources" aria-label="Sources">
            {d.sources.map((src) => (
              <li key={src.area} title={src.connection ? `${sourceLabel(src.area)}, connection ${src.connection}` : `${sourceLabel(src.area)}, your default connection`}>
                {sourceLabel(src.area)}
                {src.connection && <span className="sr-only">, connection {src.connection}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <span className="note">No sources linked yet.</span>
        )}
        {preview && read && preview.changedSince !== null && <span className="note">{preview.changedSince ? `${plural(preview.changedSince, 'change')} since you last looked.` : 'Nothing changed since you last looked.'}</span>}
      </div>
    </div>
  );
}
