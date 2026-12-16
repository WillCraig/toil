/**
 * What a toil project's views read: the dashboard's data, loaded once by the shell
 * through `execute()`, the Agent, and the clock the figures are worked out at.
 * One load per toil project, shared by the dashboard and its item pages: the rare
 * meeting that could have been an email and was.
 */

import { createContext, useContext } from 'react';
import type { Agent } from './agent.ts';
import type { ClassifyApi, LedgerView } from './classify-api.ts';
import type { AnalysesApi } from './analyses.ts';
import type { AssignmentsApi } from './assign/model.ts';
import type { BulkResult } from './model/bulk-start.ts';
import type { ConfigApi } from './config.ts';
import type { Described } from './components/toil-project-head.tsx';
import type { ToilProjectData } from './load.ts';
import { prepare, type Prepared } from './model/insights.ts';
import { health, type Health } from './model/sprint.ts';
import type { Change, Execute, WorkItem } from './toil.ts';
import type { WorklogApi } from './worklog.ts';
import type { RulesState } from './rules.ts';
import type { LabelsApi } from './model/refine-label.ts';

/**
 * What the Command Center hands #293's start action: the ready items in the
 * order they were slated, and the plan's id, which changes when anything in
 * the plan does (the Command Center shows it beside the list). The items are
 * what starts: the page sends exactly the list on screen. It resolves with
 * what it did (a line, or a `BulkResult` naming each item that didn't start
 * and why), and throws only where nothing could start at all.
 */
export type StartReady = (plan: { id: string; items: string[] }) => Promise<string | BulkResult>;

/** The person's classification ledger as the page last read it (#566), and how to read it again. */
export interface ClassificationState {
  api: ClassifyApi;
  /** Null while it loads or where it could not be read: the page then classifies with the built-in scheme and no one's word, and says so. */
  view: LedgerView | null;
  error: string | null;
  loading: boolean;
  /** Goes up each time the ledger was read again, so a memoized figure is worked out afresh. */
  version: number;
  reload(): Promise<void>;
}

export interface Data {
  toilProject: ToilProjectData;
  byId: Map<string, WorkItem>;
  /** The toil project's pull requests, by OWI change id, for citations that name one. */
  prById?: Map<string, Change>;
  agent: Agent;
  /** When the data was read: every view shows it (principle 4), and sprint figures are worked out at it. */
  now: string;
  /** The moment the age of that data is read against (#552): absent, the wall clock. The preview's data stands still, so it sets a fixed one. */
  viewedAt?: string;
  /** True on sample data, in the preview and under `toil-ui --sample`: nothing here changes anything, whatever the config path says (#582). */
  preview?: boolean;
  /** toil's config commands, for a change a person approves on a view (the People view's suggested matches); absent where there are none. */
  config?: ConfigApi;
  /** Reads the toil project again, after a person changed it from a view; absent where nothing can change. */
  refresh?: () => void;
  /** After its name or description was changed in place (#342): reads it again, and follows a rename to the new name. */
  described?: (d: Described) => void;
  /** Assigning items to an agent (#293): the server's, or the preview's sample; absent where there is neither. */
  assignments?: AssignmentsApi;
  /** The history of analyses (#395): every Analyze kept for the toil project; absent in a view rendered on its own. */
  analyses?: AnalysesApi;
  /** toil's `execute()`, read-only, for the one live read a view may make on a person's press (the readiness gate's workflow check, #307); absent where there is none. */
  execute?: Execute;
  /**
   * Starts every slated item at once: the Command Center's start action
   * (#307). Absent until assign-to-agent (#293) provides it, and the
   * Command Center then shows its button disabled, saying so.
   */
  startReady?: StartReady;
  /** Starts a sync, where the local app keeps a cache: the action an empty panel that a sync fills offers (#417). Absent in the preview. */
  sync?: () => void;
  /** When the last sync finished, whatever it read (#657): Sync and judge again tells a sync that read nothing newer from one still running. Absent where nothing syncs. */
  syncedAt?: string | null;
  /**
   * True where the app syncs and this toil project has never synced: nothing on screen was read, so every figure is
   * unknown, not zero, and no sentence may claim an absence (principle 12). Absent where it has synced, and in the preview.
   */
  unsynced?: boolean;
  /** The classification ledger (#566), where the app can read one; absent in a view rendered on its own. */
  classification?: ClassificationState;
  /** The ticket rules (#657) for the toil project on screen and the AI agent's verdicts, with the press that asks for more; absent in a view rendered on its own, where a toil project that names rules shows them as not read yet. */
  rules?: RulesState;
  /** The worklog (#308), which the Summary's stand-up card reads through; absent where nothing keeps one. */
  worklog?: WorklogApi;
  /** The refinement label's writes (the Ready check's hand-off); absent in the sample and a view rendered on its own, which show what would be written and write nothing. */
  labels?: LabelsApi;
}

export const DataContext = createContext<Data | null>(null);

export function useData(): Data {
  const data = useContext(DataContext);
  if (!data) throw new Error('useData() needs the shell to have loaded the Toil project first.');
  return data;
}

const derived = new WeakMap<ToilProjectData, Map<string, { health: Health | null; insights: Prepared }>>();

/** The sprint and the insights for the toil project on screen, worked out once per toil project and clock. */
export function useDerived(): { health: Health | null; insights: Prepared } {
  const { toilProject, now } = useData();
  let byNow = derived.get(toilProject);
  if (!byNow) derived.set(toilProject, (byNow = new Map()));
  let d = byNow.get(now);
  if (!d) {
    const h = health(toilProject.items, toilProject.changes, now);
    d = { health: h, insights: prepare({ items: toilProject.items, changes: toilProject.changes, deployments: toilProject.deployments, health: h, now }) };
    byNow.set(now, d);
  }
  return d;
}
