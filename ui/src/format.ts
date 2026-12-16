/**
 * Display helpers shared by the views: source names, item labels, dates.
 * Dates are shown in UTC and say so, since the sprint's sources disagree about
 * time zones as it is.
 */

import { withQuery } from './address.ts';
import type { Person, SourceKind, WorkItem } from './toil.ts';

export const SOURCE_LABEL: Record<SourceKind, string> = {
  jira: 'Jira',
  ado: 'Azure DevOps',
  github: 'GitHub',
  bitbucket: 'Bitbucket',
  jenkins: 'Jenkins',
  openshift: 'OpenShift',
};

const TOOL_NAMES: Record<string, string> = {
  github: 'GitHub', jira: 'Jira', ado: 'Azure DevOps', bitbucket: 'Bitbucket', confluence: 'Confluence', sonarqube: 'SonarQube', sonar: 'SonarQube', jenkins: 'Jenkins', openshift: 'OpenShift',
  alation: 'Alation', artifactory: 'Artifactory', checkmarx: 'Checkmarx', contrast: 'Contrast Security', db: 'Database', dynatrace: 'Dynatrace', elasticsearch: 'Elasticsearch', figma: 'Figma', git: 'Git', kibana: 'Kibana', logscale: 'LogScale',
  ossindex: 'OSS Index', osv: 'OSV', saucelabs: 'Sauce Labs', sde: 'SD Elements', sonatypeiq: 'Sonatype IQ', splitio: 'Split',
};

/** What an area is called to a person: its product name where Toil UI knows it, else the area's own name, capitalised. */
export const toolName = (area: string): string => TOOL_NAMES[area] ?? (area ? area.charAt(0).toUpperCase() + area.slice(1) : area);

/** An area reads as its family's name (the first word of the area), which is what a person recognises; any other area as its product name ("db" is Database, never the area's id). */
export function sourceLabel(area: string): string {
  const family = area.split('-')[0] as SourceKind;
  return SOURCE_LABEL[family] ?? toolName(area);
}

/** A source's short name, for a citation in running text, where the full name is one hover away. */
const SOURCE_SHORT: Partial<Record<SourceKind, string>> = { ado: 'ADO', github: 'GH', bitbucket: 'BB' };
export function sourceShort(area: string): string {
  const family = area.split('-')[0] as SourceKind;
  return SOURCE_SHORT[family] ?? sourceLabel(area);
}

/** The source's own key, shortened where the owner repeats on every item (`payments-web#41`). */
export function shortKey(item: WorkItem): string {
  return shortKeyOf(item.source.key);
}

/** `shortKey` for a bare key, where only the key is to hand (an Apply's plan and result). */
export const shortKeyOf = (key: string): string => key.replace(/^[^/]+\//, '');

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
});

export const day = (iso: string) => DATE.format(new Date(iso));
/** A date and time in UTC; an empty or unparsable one reads as unknown rather than breaking the view. */
export const dateTime = (iso: string) => (Number.isNaN(Date.parse(iso)) ? 'at an unknown time' : `${DATE_TIME.format(new Date(iso))} UTC`);

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const utcDay = (ms: number) => Math.floor(ms / 86_400_000);

/**
 * When something happened, the way a person says it, from `now` (#714): "a few moments ago", "35 minutes ago",
 * "3 hours ago" the same day, "yesterday", a weekday within the week ("Tuesday"), then "13 Oct", with the year once it
 * isn't this one. Days are UTC days, as every other date here is. An unreadable time reads as unknown, never as now;
 * a time ahead of `now` by more than a minute is given as its date rather than guessed at.
 */
export function relativeTime(iso: string, now: string): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return 'at an unknown time';
  const ref = Date.parse(now);
  if (Number.isNaN(ref)) return dateTime(iso);
  const seconds = (ref - at) / 1000;
  if (seconds < -60) return dateTime(iso);
  if (seconds < 90) return 'a few moments ago';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minutes ago`;
  const days = utcDay(ref) - utcDay(at);
  if (days === 0) {
    const hours = Math.round(minutes / 60);
    return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  }
  if (days === 1) return 'yesterday';
  if (days < 7) return WEEKDAY.format(new Date(at));
  return new Date(at).getUTCFullYear() === new Date(ref).getUTCFullYear() ? DAY_MONTH.format(new Date(at)) : day(iso);
}

const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
/** A time as "22:39 UTC" when it falls on the same UTC day as `today`, else the whole date and time; unknown reads as unknown. */
export const timeOnDay = (iso: string, today: string) => (Number.isNaN(Date.parse(iso)) ? 'at an unknown time' : day(iso) === (Number.isNaN(Date.parse(today)) ? '' : day(today)) ? `${CLOCK.format(new Date(iso))} UTC` : dateTime(iso));

/** A person by name, else by the id the source gave (GitHub gives only a login). */
export const personText = (p: Person | null) => (p ? (p.name ?? p.id) : 'Unassigned');

export const toilProjectHref = (toilProject: string) => `#/project/${encodeURIComponent(toilProject)}`;
export const itemHref = (toilProject: string, id: string) => `${toilProjectHref(toilProject)}/item/${encodeURIComponent(id)}`;
/** The page you're on with an item's drawer open over it (#494): `item=` added to its query, which keeps its filters and any open list of items. */
export const peekHref = (page: string, id: string) => withQuery(page, (q) => q.set('item', id));
/** The page you're on with the item drawer closed, whatever else it holds (a filter, the list the item was opened from) left as it was. */
export const unpeekHref = (page: string) => withQuery(page, (q) => q.delete('item'));
/**
 * The page you're on with an agent's work open in its drawer (#697): `agent=<assignment id>` in its query. An item drawer
 * that was open closes, since the agent's drawer is what was asked for; an item opened from inside it sits over it, and
 * closing that one comes back.
 */
export const agentHref = (page: string, id: string, press?: DrawerPress) =>
  withQuery(page, (q) => {
    q.set('agent', id);
    q.delete('item');
    // The press a next action named ("Commit the change"): the drawer opens on it, scrolled to it and focused.
    if (press) q.set('press', press);
    else q.delete('press');
  });
/** A press inside the agent drawer that a next action can name, so the drawer opens on it rather than at its top. */
export type DrawerPress = 'commit' | 'push' | 'apply' | 'answer' | 'keep' | 'start';
/** The page you're on with the agent drawer closed, and any item opened over it too; the filters stay. */
export const unagentHref = (page: string) =>
  withQuery(page, (q) => {
    q.delete('agent');
    q.delete('item');
    q.delete('press');
  });
/** The architecture diagram (#582), one step in from the Summary: its first view, or the view named. */
export const diagramHref = (toilProject: string, view?: string) => `${toilProjectHref(toilProject)}/summary/diagram${view ? `/${encodeURIComponent(view)}` : ''}`;
export const prsHref = (toilProject: string) => `${toilProjectHref(toilProject)}/prs`;
export const peopleHref = (toilProject: string) => `${toilProjectHref(toilProject)}/people`;
/** A chart's full page, under the Summary (#567): `…/summary/<dashboard>`. With no dashboard it is the Summary itself, where the charts are items. The old `…/charts/…` addresses are rewritten to these (App.tsx, upgradeHash). */
export const chartsHref = (toilProject: string, dashboard?: string) => (dashboard ? `${toilProjectHref(toilProject)}/summary/${encodeURIComponent(dashboard)}` : toilProjectHref(toilProject));
/** The Backlog tab (#307's Command Center): every open item with its readiness verdict, its first section, Ready check. */
export const commandCenterHref = (toilProject: string) => `${toilProjectHref(toilProject)}/command-center`;
/** The Backlog's four sections, each with an address of its own under the tab's: Ready check is the tab's own address. */
export type BacklogSection = 'ready' | 'sort' | 'rules' | 'hidden-blockers';
export const BACKLOG_SEGMENTS: Record<Exclude<BacklogSection, 'ready'>, string> = { sort: 'sort', rules: 'rules', 'hidden-blockers': 'hidden-blockers' };
/** A Backlog section's address: `…/command-center`, or `…/command-center/<section>`. */
export const backlogHref = (toilProject: string, section: BacklogSection = 'ready') => (section === 'ready' ? commandCenterHref(toilProject) : `${commandCenterHref(toilProject)}/${BACKLOG_SEGMENTS[section]}`);
/** Sorting the items that need a person into categories (#566), the Backlog's Sort section. Its old `…/board/classify`, `…/classify` and `…/job/classify` addresses are rewritten to it (App.tsx, upgradeHash). */
export const classifyHref = (toilProject: string) => backlogHref(toilProject, 'sort');
/** The Board tab (#394), or the board filtered to one person (#292), by the key the People view gives them. */
export const boardHref = (toilProject: string, person?: string) => `${toilProjectHref(toilProject)}/board${person ? `/${encodeURIComponent(person)}` : ''}`;
/** The Dependencies tab (#394). */
export const dependenciesHref = (toilProject: string) => `${toilProjectHref(toilProject)}/dependencies`;
/** Earlier briefings (#394), a step in from the Summary's briefing: `…/summary/briefings`. The old `…/analyses` addresses are rewritten to it. */
export const analysesHref = (toilProject: string) => `${toilProjectHref(toilProject)}/summary/briefings`;
/** One analysis, opened again (#395). */
export const analysisHref = (toilProject: string, id: string) => `${analysesHref(toilProject)}/${encodeURIComponent(id)}`;
/** The worklog (#308): its calendar, or one UTC day's page. */
export const worklogHref = (toilProject: string, day?: string) => `${toilProjectHref(toilProject)}/worklog${day ? `/${day}` : ''}`;
/** The stand-up (#345): since the last working day, or a range of UTC days. */
export const standupHref = (toilProject: string, range?: { from: string; to: string }) => `${toilProjectHref(toilProject)}/standup${range ? `/${range.from}/${range.to}` : ''}`;

/**
 * Edit links (#346): where each configurable value is set. A pencil only
 * navigates; the settings page it opens lands on that connection, toil project
 * section or the Codex rates.
 */
export type ToilProjectSection = 'sources' | 'repos' | 'fields' | 'find-fields' | 'people' | 'wip' | 'analyze' | 'agents';
export const connectionEditHref = (name: string) => `#/settings/connections/${encodeURIComponent(name)}`;
export const toilProjectEditHref = (toilProject: string, section: ToilProjectSection) => `#/settings/projects/${encodeURIComponent(toilProject)}/${section}`;
export const AGENT_SETTINGS_HREF = '#/settings/agent';
/** The Codex rates, in Usage under Settings, General, Advanced; the link opens both and More detail. */
export const RATES_HREF = '#/settings/general/usage/rates';

/** A pull request's short name: `payments-core #311`, the host and owner left to the panel. */
export const prName = (id: string) => {
  const key = id.slice(id.indexOf(':') + 1);
  const repo = key.slice(0, key.lastIndexOf('#')).replace(/^.*\//, '');
  return `${repo} ${key.slice(key.lastIndexOf('#'))}`;
};

export const STATUS_CATEGORY_LABEL = { TODO: 'To do', IN_PROGRESS: 'In progress', DONE: 'Done', UNKNOWN: 'Unknown' } as const;

/** An estimate with the field it came from, which the UI always shows (#206). */
export function estimateText(item: WorkItem): string {
  const e = item.estimate;
  if (!e) return 'No estimate';
  const unit = e.unit === 'points' ? (e.value === 1 ? 'point' : 'points') : e.unit === 'hours' ? (e.value === 1 ? 'hour' : 'hours') : e.value === 1 ? 'day' : 'days';
  return `${e.value} ${unit}`;
}
