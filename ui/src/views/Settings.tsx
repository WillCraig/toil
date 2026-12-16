/**
 * Settings (#253, item 4), each page its own address under `#/settings/`:
 * General first (notifications, applying board moves, links to learning content, then a closed
 * Advanced section, which holds Usage: how Toil is used, and what the AI agent's models used,
 * with the Codex rates), Connections, Toil projects, Ticket rules (#657), Appearance (the theme,
 * light or dark, the font and one Motion setting) and AI agent. The title is just
 * "Settings" on every page. Every change to toil's config runs one of toil's
 * own config commands through the local server (src/config.ts), never by
 * editing a file: no tracker is ever written from here. The AI agent page is
 * Toil UI's own setting. In the preview, the pages show sample data and every
 * change is turned off, with a note saying why. A form for the forms, finally
 * approved.
 */

import type { SettingsPage } from '../App.tsx';
import { AgentSettingsPanel, AgentSettingsPreview, type AgentSettingsPanelProps } from '../agent-settings.tsx';
import type { ConfigApi } from '../config.ts';
import { Scroller } from '../components/layout.tsx';
import './settings.css';
import { Connections } from './settings/Connections.tsx';
import { ToilProjectSetup } from './settings/ToilProjectSetup.tsx';
import { TicketRules } from './settings/TicketRules.tsx';
import type { ClassifyApi } from '../classify-api.ts';
import type { WorkItem } from '../toil.ts';
import { Advanced, type CacheControl } from './settings/General.tsx';
import { ChartMarksSetting } from './settings/ChartMarks.tsx';
import { MotionSetting } from './settings/Motion.tsx';
import { LearningSetting } from './settings/Learning.tsx';
import { BoardMovesSetting } from './settings/BoardMoves.tsx';
import { NotifySetting } from '../components/notify.tsx';
import { ThemeSetting } from './settings/Theme.tsx';
import { usePlain } from '../plain-words.ts';
import type { ModelUsageApi } from '../server-client.ts';
import type { AssignmentsApi } from '../assign/model.ts';

/**
 * Where a link lands on a page that isn't a named thing (#416): the add-connection form, or the
 * create-toil-project form. A connection or toil project name can't start with `+`, so these never collide with one.
 */
export const ADD_CONNECTION_HREF = '#/settings/connections/+add';
export const CREATE_TOIL_PROJECT_HREF = '#/new-project';

export const SETTINGS_PAGES: Array<{ page: SettingsPage; label: string; plain?: { label: string } }> = [
  { page: 'general', label: 'General' },
  { page: 'connections', label: 'Connections', plain: { label: 'Connections' } },
  { page: 'projects', label: 'Toil projects', plain: { label: 'Toil projects' } },
  { page: 'rules', label: 'Ticket rules' },
  { page: 'appearance', label: 'Appearance' },
  { page: 'agent', label: 'AI agent' },
];

export function Settings({ page, at = [], config, agent, modelUsage = null, cache, classify, loadItems, assignments = null }: { page: SettingsPage; at?: string[]; config: ConfigApi | null; agent?: AgentSettingsPanelProps; modelUsage?: ModelUsageApi | null; cache?: CacheControl; classify?: ClassifyApi | undefined; loadItems?: ((toilProject: string) => Promise<WorkItem[]>) | undefined; /** A toil project's agent settings (#697) are Toil UI's own, read and saved through the assignments API. */ assignments?: AssignmentsApi | null }) {
  const form = at[0] === '+add' || at[0] === '+new';
  const plain = usePlain();
  const shown = (p: (typeof SETTINGS_PAGES)[number]) => ({ label: plain.on && p.plain ? p.plain.label : p.label });
  return (
    <>
      <div className="view-head">
        {/* No eyebrow saying "Settings" over "Settings", no lede per tab repeating its cards' titles (#657), and no (i) on the heading either (#709): each card's own (i) defines the terms that need it. */}
        {/* No button to the setup wizard here either: it has one way in from the first-run checklist and the palette, and Settings is where each part is changed afterwards. */}
        <div className="view-head__row">
          <span className="control-row__group">
            <h1 tabIndex={-1}>Settings</h1>
          </span>
        </div>
      </div>
      {/* One line at any width (#657): on a phone the tabs scroll sideways inside a declared scroller, with its cue. */}
      <nav className="subnav" aria-label="Settings pages">
        <Scroller label="Settings tabs">
        <ul>
          {SETTINGS_PAGES.map((p) => (
            <li key={p.page}>
              <a href={`#/settings/${p.page}`} aria-current={p.page === page ? 'page' : undefined} title={plain.on && p.plain && p.plain.label !== p.label ? plain.title(p.label) : undefined}>
                {shown(p).label}
              </a>
            </li>
          ))}
        </ul>
        </Scroller>
      </nav>
      {config?.disabled && page !== 'agent' && page !== 'appearance' && page !== 'general' && (
        <p className="config-off">
          <strong>Changes are turned off.</strong> {config.disabled}
        </p>
      )}
      {/* Each setting is a heading and space on the page, not a box inside it (DESIGN.md: never a box around a box, settings.css). */}
      <div className="settings-body" data-settings-body="">
      {page === 'appearance' ? (
        <>
          <ThemeSetting />
          <MotionSetting />
          <ChartMarksSetting />
          <p className="note" data-saved-here="">Saved in this browser only.</p>
        </>
      ) : page === 'agent' ? (
        agent ? <AgentSettingsPanel {...agent} /> : <AgentSettingsPreview />
      ) : page === 'general' ? (
        <>
          <NotifySetting />
          <BoardMovesSetting />
          <LearningSetting />
          <p className="note" data-saved-here="">Saved in this browser only.</p>
          <Advanced config={config} cache={cache} modelUsage={modelUsage} usage={at[0] === 'usage' ? (at[1] === 'rates' ? 'rates' : 'open') : null} />
        </>
      ) : !config ? (
        <p className="failure">This app can't change settings here, so there is nothing to show.</p>
      ) : page === 'connections' ? (
        <Connections config={config} {...(form ? { toForm: true } : at[0] ? { at: at[0] } : {})} />
      ) : page === 'rules' ? (
        <TicketRules config={config} at={at} />
      ) : page === 'projects' ? (
        <ToilProjectSetup config={config} classify={classify} loadItems={loadItems} assignments={assignments} {...(form ? { toForm: true } : at[0] ? { at: { toilProject: at[0], section: at[1] ?? null } } : {})} />
      ) : null}
      </div>
    </>
  );
}
