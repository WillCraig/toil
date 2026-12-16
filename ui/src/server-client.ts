/**
 * The page's side of the local server's API (ui/server/server.ts). The App is
 * built on two seams, `execute()` and the `Agent`; here each is an HTTP call to
 * the server, which hands it to the Store or Agent chosen at startup. Paths are
 * relative to the page, so the app works under any base path, and nothing
 * here assumes the server is on the same machine (#206, Hosting-ready by
 * design).
 *
 * There is no sign-in and the page keeps no credential (#561): the browser was let
 * in by the cookie the server set when it loaded the page, an HttpOnly cookie
 * the page can't read and the browser sends with each call. `readServerInfo()`
 * asks the server what it is, once, at load.
 */

import { NO_AGENT_DETAILS, NO_AGENT_FIX, NO_AGENT_NOTICE, SCRIPTED_LABEL, type AdapterList, type Agent, type Answer, type AskExtra, type AskStyle, type Starter } from './agent.ts';
import type { AreaInfo, ConfigApi, SettingsInfo } from './config.ts';
import { GUIDE_REFUSAL, GUIDE_REFUSAL_FIX, looksLikeSecret } from './guide.ts';
import { FEEDBACK_SAMPLE_DISABLED, type FeedbackApi, type FeedbackFields } from './feedback.ts';
import type { SyncStatus } from '../server/sync.ts';
import type { Envelope, Execute } from './toil.ts';
import type { ChatSession, ServerStatus } from './fingerprint.ts';
import type { AnalysesApi } from './analyses.ts';
import type { AnalysisSummary, AnalysisView } from './model/analysis.ts';
import { SAMPLE_CANNOT_WRITE, type AgentAnswers, type AgentChoice, type ApplyOutcome, type ApplyPlan, type ApplyResult, type ClassifyApi, type LedgerView } from './classify-api.ts';
import type { MoveOutcome } from './board-api.ts';
import type { JudgeResult, RulesApi, RulesView } from './rules.ts';
import type { WorkItem } from './toil.ts';
import type { HiddenBlockersApi, HiddenView } from './model/hidden-blockers.ts';
import type { LabelResult, LabelsApi } from './model/refine-label.ts';
import { categoryNative } from '../../src/core/classify/existing.ts';
import { WORKLOG_SAMPLE_DISABLED, type WorklogApi, type WorklogDay, type WorklogExport, type WorklogMonth, type WorklogRebuilt, type WorklogStandup } from './worklog.ts';

export type { ToilProjectState, SourceState } from '../server/cache.ts';
export type { SyncJob, SyncStatus } from '../server/sync.ts';
import type { AdapterStatus, AgentStatus } from '../server/agents/host.ts';
import type { InstallPlan } from '../server/agents/install.ts';
import type { AnswerUsage, ModelUsageApi, UsageView } from './model-usage.ts';
export type { ModelUsageApi, UsageView } from './model-usage.ts';
import type { AgentSettings } from '../server/agents/settings.ts';
import { homeText } from './home-path.ts';
export type { AdapterStatus, AgentStatus } from '../server/agents/host.ts';
export type { InstallPlan } from '../server/agents/install.ts';
export type { AgentSettings } from '../server/agents/settings.ts';

/** What the server says about itself: its versions, store and agent, and what it can do. Nothing in it is a credential. */
export interface ServerInfo {
  version: string;
  toil: { version: string; contractVersion: number };
  viewer: { id: string; name: string };
  store: string;
  /** The server keeps a cache and syncs it (#250); false with sample data. */
  sync: boolean;
  agent: string;
  /** The agent can be chosen in Settings (#251); false with sample data. */
  agentSettings?: boolean;
  /** The server assigns work items to an agent (#293). */
  assignments?: boolean;
  sample: boolean;
  now: string;
  /** The home folders, in forward slashes, that the paths a screen shows start from as `~` (#653): HOME's and the account's own. */
  homes?: string[];
}

/** An agent's failure as the page has it: the message, and what the run used before it ended (#295). */
export class AnswerError extends Error {
  constructor(
    message: string,
    readonly usage?: AnswerUsage,
  ) {
    super(message);
  }
}

/** The server's error body, as a message the page can show. */
async function failure(res: Response, what: string): Promise<Error> {
  try {
    const body = (await res.json()) as { error?: { message?: string; fix?: string; usage?: AnswerUsage } };
    if (body.error?.message) return new AnswerError(homeText(`${body.error.message}${body.error.fix ? ` ${body.error.fix}` : ''}`), body.error.usage);
  } catch {
    // Not JSON: fall through to the status.
  }
  return new Error(`${what} failed: the server answered ${res.status}.`);
}

/** Asks the server about itself. A refusal (a Host or Origin it won't answer) is shown with its fix. */
export async function readServerInfo(base = './'): Promise<ServerInfo> {
  const res = await fetch(`${base}api/info`, { credentials: 'same-origin' });
  if (!res.ok) throw await failure(res, 'Reading what the server is');
  return (await res.json()) as ServerInfo;
}

const call = (base: string, path: string, init: { body?: unknown; signal?: AbortSignal } = {}) =>
  fetch(`${base}${path}`, {
    method: init.body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    ...(init.body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.body) }),
    signal: init.signal,
  });

const isEnvelope = (v: unknown): v is Envelope => typeof v === 'object' && v !== null && 'ok' in v && 'meta' in v;

/**
 * `execute()` over the server. The server decides what the call may do (reads
 * only, always read-only), so the options' `readOnly` and `caller` aren't
 * sent: the page can't loosen them. A refusal is toil's own envelope, shown on
 * its panel like any failed call.
 */
export function httpExecute(base = './'): Execute {
  return async (command, input = {}, options = {}) => {
    const res = await call(base, 'api/execute', { body: { command, input }, signal: options.signal });
    let body: unknown;
    try {
      body = await res.clone().json();
    } catch {
      body = undefined;
    }
    if (isEnvelope(body)) return homeEnvelope(body);
    throw await failure(res, "Asking the server");
  };
}

/**
 * An envelope with every path under a home folder in its error and warnings written from `~` (#653):
 * that text is for a screen, and the account name in a home folder's path isn't. `data` is left alone.
 */
function homeEnvelope(e: Envelope): Envelope {
  const error = e.error ? { ...e.error, message: homeText(e.error.message), ...(e.error.fix ? { fix: homeText(e.error.fix) } : {}) } : e.error;
  const warnings = e.meta.warnings?.map((w) => ({ ...w, message: homeText(w.message) }));
  return { ...e, error, meta: { ...e.meta, ...(warnings ? { warnings } : {}) } } as Envelope;
}

/** The sync job over the server (#250): its status, a start, and the wipe. Each throws with the server's message. */
export interface SyncClient {
  status(): Promise<SyncStatus>;
  /** Every toil project, or the one named. */
  start(toilProject?: string): Promise<SyncStatus>;
  wipe(): Promise<SyncStatus>;
}

export function httpSync(base = './'): SyncClient {
  const answer = async (res: Response, what: string) => {
    if (!res.ok) throw await failure(res, what);
    return (await res.json()) as SyncStatus;
  };
  return {
    status: async () => answer(await call(base, 'api/sync'), 'Reading the sync status'),
    start: async (toilProject) => answer(await call(base, 'api/sync', { body: toilProject === undefined ? {} : { toilProject } }), 'Starting the sync'),
    wipe: async () => answer(await call(base, 'api/cache/wipe', { body: { confirm: 'wipe' } }), 'Wiping the cache'),
  };
}

/**
 * The settings pages' calls (src/config.ts) over the server's `/api/config`.
 * The server decides which commands run and how; the page sends the command,
 * its input, and what the person typed for its questions. A secret travels in
 * this one request body and is not kept here after it.
 */
export function httpConfig(base = './'): ConfigApi {
  const get = async <T,>(path: string): Promise<T> => {
    const res = await call(base, path);
    if (!res.ok) throw await failure(res, path);
    return (await res.json()) as T;
  };
  return {
    disabled: null,
    areas: () => get<AreaInfo[]>('api/config/areas'),
    settings: () => get<SettingsInfo>('api/config/settings'),
    async run(command, input, answers = {}) {
      const res = await call(base, 'api/config', { body: { command, input, ...answers } });
      let body: unknown;
      try {
        body = await res.clone().json();
      } catch {
        body = undefined;
      }
      if (isEnvelope(body)) return homeEnvelope(body);
      throw await failure(res, "Asking the server");
    },
  };
}

/**
 * `toil feedback` over the server's `api/feedback` (#265). A preview sends the
 * fields alone, and the server runs the command read-only; a send adds
 * `consent: true`, which the dialog passes only while its box is ticked for
 * the report on screen, and the server answers the command's consent
 * question with it. With sample data the server refuses to send.
 */
export function httpFeedback(info: ServerInfo, base = './'): FeedbackApi {
  const run = async (fields: FeedbackFields, consent: boolean, signal?: AbortSignal): Promise<Envelope> => {
    const res = await call(base, 'api/feedback', { body: { fields, ...(consent ? { consent: true } : {}) }, ...(signal ? { signal } : {}) });
    let body: unknown;
    try {
      body = await res.clone().json();
    } catch {
      body = undefined;
    }
    if (isEnvelope(body)) return homeEnvelope(body);
    throw await failure(res, 'Sending the feedback');
  };
  return {
    disabled: info.sample ? FEEDBACK_SAMPLE_DISABLED : null,
    preview: (fields, signal) => run(fields, false, signal),
    send: (fields) => run(fields, true),
  };
}

/** Who answers, by the session's agent kind, for the Ask pane's info (#283). */
export const AGENT_LABEL: Record<string, string> = {
  claude: 'Claude, through the Claude Agent SDK',
  copilot: 'GitHub Copilot, through the Copilot SDK',
  codex: 'Codex, through the Codex SDK',
  scripted: SCRIPTED_LABEL,
  none: 'nobody yet: no agent is set up',
};

/**
 * The Agent over the server. The App asks for starters while it renders, so
 * they're fetched for each toil project before it mounts.
 */
export async function httpAgent(info: ServerInfo, toilProjects: string[], base = './'): Promise<Agent> {
  const starters = new Map<string, Starter[]>();
  // Fetched with no adapter chosen too: a chat can switch to one (#344).
  for (const name of toilProjects) {
    const res = await call(base, `api/agent/starters?toilProject=${encodeURIComponent(name)}`);
    starters.set(name, res.ok ? ((await res.json()) as Starter[]) : []);
  }
  return {
    ...(info.agent === 'none' ? { notice: NO_AGENT_NOTICE, noticeDetails: `${NO_AGENT_DETAILS} ${NO_AGENT_FIX}` } : {}),
    label: AGENT_LABEL[info.agent] ?? info.agent,
    starters: (toilProject) => starters.get(toilProject) ?? [],
    async adapters(toilProject) {
      const res = await call(base, `api/agent/adapters${toilProject ? `?toilProject=${encodeURIComponent(toilProject)}` : ''}`);
      if (!res.ok) throw await failure(res, 'Reading the agents');
      return (await res.json()) as AdapterList;
    },
    async ask(toilProject, prompt, style, chat, extra) {
      const res = await call(base, 'api/agent/ask', { body: { toilProject, prompt, ...style, ...(chat ? { chat } : {}), ...extraBody(extra) } });
      if (!res.ok) throw await failure(res, 'The question');
      return (await res.json()) as Answer;
    },
    async *stream(toilProject, prompt, signal, style, chat, extra) {
      const res = await call(base, 'api/agent/ask', { body: { toilProject, prompt, stream: true, ...style, ...(chat ? { chat } : {}), ...extraBody(extra) }, ...(signal ? { signal } : {}) });
      if (!res.ok) throw await failure(res, 'The question');
      if (!/^application\/x-ndjson/.test(res.headers.get('content-type') ?? '')) {
        yield (await res.json()) as Answer;
        return;
      }
      yield* answerLines(res);
    },
    async *guide(request, history, signal, style) {
      // The same refusal the page and the server make, once more at the door: a message that looks like a secret never becomes a request.
      if (looksLikeSecret(request.message)) throw new Error(`${GUIDE_REFUSAL} ${GUIDE_REFUSAL_FIX}`);
      const turns = (history ?? []).map(({ prompt, answer, by }) => ({ prompt, answer, ...(by ? { by } : {}) }));
      const res = await call(base, 'api/agent/guide', { body: { chat: request.chat, message: request.message, state: request.state, stream: true, ...style, ...(turns.length ? { history: turns } : {}) }, ...(signal ? { signal } : {}) });
      if (!res.ok) throw await failure(res, 'The question');
      yield* answerLines(res);
    },
    async session(chat) {
      const res = await call(base, `api/agent/session?chat=${encodeURIComponent(chat)}`);
      if (!res.ok) throw await failure(res, "Reading the chat's session");
      return (await res.json()) as ChatSession | null;
    },
    async renew(chat, toilProject) {
      const res = await call(base, 'api/agent/renew', { body: { chat, toilProject } });
      if (!res.ok) throw await failure(res, 'Renewing the chat');
      return (await res.json()) as ChatSession;
    },
  };
}

/** The server's own staleness (#305), for the header: null with sample data, or when it can't be read. */
export async function httpServerStatus(base = './'): Promise<ServerStatus | null> {
  const res = await call(base, 'api/fingerprint');
  if (!res.ok) throw await failure(res, "Reading the server's version");
  return (await res.json()) as ServerStatus | null;
}

/** A question's extra fields (#344), only those set, so a question with none sends what it always did. */
const extraBody = (extra: AskExtra | undefined) => ({ ...(extra?.adapter ? { adapter: extra.adapter } : {}), ...(extra?.history?.length ? { history: extra.history } : {}), ...(extra?.context ? { context: extra.context } : {}) });

/**
 * How long a streamed answer may say nothing at all, not even the server's heartbeat (server.ts, ANSWER_HEARTBEAT_MS), before the
 * page stops waiting and says so (#688). A tool call or a long think still beats every few seconds, so silence this long is a
 * connection or a server that has stopped, and a spinner over it would only keep the person waiting on nothing.
 */
export const ANSWER_STALL_MS = 90_000;

/** What the page says when the answer goes quiet: what happened and what to do, never a spinner that runs on. */
export const answerStalled = (ms = ANSWER_STALL_MS) => `The answer stopped arriving: Toil UI's server sent nothing for ${Math.round(ms / 1000)} seconds. Ask again. If it stops again, restart toil-ui in its terminal.`;

/** One streamed answer's NDJSON lines (server.ts, streamAnswer): each answer as it grows, then done or an error. */
export async function* answerLines(res: Response, stallMs = ANSWER_STALL_MS): AsyncIterable<Answer> {
  if (!res.body) throw new Error('The answer arrived with no body.');
  const reader = res.body.getReader();
  // Each read races the stall timer; a heartbeat line counts as something said, so only true silence ends the wait.
  const read = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stalled = new Promise<'stalled'>((r) => (timer = setTimeout(() => r('stalled'), stallMs)));
    try {
      const got = await Promise.race([reader.read(), stalled]);
      if (got === 'stalled') {
        void reader.cancel().catch(() => undefined);
        throw new Error(answerStalled(stallMs));
      }
      return got;
    } finally {
      clearTimeout(timer);
    }
  };
  const decoder = new TextDecoder();
  let buffer = '';
  let done = false;
  const line = (text: string): Answer | null => {
    const msg = JSON.parse(text) as { answer?: Answer; done?: boolean; error?: { message?: string; fix?: string; usage?: AnswerUsage } };
    if (msg.error) throw new AnswerError(`${msg.error.message ?? 'The agent failed.'}${msg.error.fix ? ` ${msg.error.fix}` : ''}`, msg.error.usage);
    if (msg.done) done = true;
    return msg.answer ?? null;
  };
  for (;;) {
    const { value, done: end } = await read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const text = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!text) continue;
      const answer = line(text);
      if (answer) yield answer;
    }
    if (end) break;
  }
  if (buffer.trim()) {
    const answer = line(buffer.trim());
    if (answer) yield answer;
  }
  if (!done) throw new Error('The answer stopped partway: the connection to Toil UI closed.');
}

/** An install's NDJSON (server.ts, streamInstall): npm's lines, then the adapter's status or an error. */
export async function installLines(res: Response, onLine: (line: string) => void): Promise<AdapterStatus> {
  if (!res.body) throw new Error('The install answered with no body.');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let status: AdapterStatus | null = null;
  const take = (text: string) => {
    const msg = JSON.parse(text) as { line?: string; done?: boolean; status?: AdapterStatus; error?: { message?: string; fix?: string } };
    if (msg.error) throw new Error(`${msg.error.message ?? 'The install failed.'}${msg.error.fix ? ` ${msg.error.fix}` : ''}`);
    if (typeof msg.line === 'string') onLine(msg.line);
    if (msg.done && msg.status) status = msg.status;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const text = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (text) take(text);
    }
    if (done) break;
  }
  if (buffer.trim()) take(buffer.trim());
  if (!status) throw new Error('The install stopped partway: the connection to Toil UI closed.');
  return status;
}

/** What Settings shows and changes about the agent (#251): server/agents/host.ts's status. */
export interface AgentSettingsClient {
  status(): Promise<AgentStatus>;
  save(settings: AgentSettings): Promise<AgentStatus>;
  /** The system prompt a question about the toil project would get now, in this style, with the saved instructions (#283). */
  prompt(toilProject: string | undefined, style: AskStyle): Promise<string>;
  /** The one command Install would run for an adapter (#344), to show before it runs. */
  installPlan(adapter: string): Promise<InstallPlan>;
  /** Runs it, as shown: npm's output a line at a time, then the adapter's new status. Throws npm's own words and the fix. */
  install(adapter: string, command: string, onLine: (line: string) => void, signal?: AbortSignal): Promise<AdapterStatus>;
  /** Writes registry=<url> to the person's user npmrc, for an organization's own npm registry; what the file said before comes back. */
  setRegistry?(registry: string): Promise<{ file: string; registry: string; previous: string | null }>;
}

export function httpAgentSettings(base = './'): AgentSettingsClient {
  const answer = async (res: Response, what: string) => {
    if (!res.ok) throw await failure(res, what);
    return (await res.json()) as AgentStatus;
  };
  return {
    status: async () => answer(await call(base, 'api/agent/settings'), 'Reading the agent settings'),
    save: async (settings) => answer(await call(base, 'api/agent/settings', { body: settings }), 'Saving the agent settings'),
    async prompt(toilProject, style) {
      const query = new URLSearchParams({ ...(toilProject ? { toilProject } : {}), theme: style.theme, voice: style.voice ? 'on' : 'off' });
      const res = await call(base, `api/agent/prompt?${query}`);
      if (!res.ok) throw await failure(res, 'Reading the full prompt');
      return ((await res.json()) as { prompt: string }).prompt;
    },
    async installPlan(adapter) {
      const res = await call(base, `api/agent/install?adapter=${encodeURIComponent(adapter)}`);
      if (!res.ok) throw await failure(res, 'Reading the install command');
      return (await res.json()) as InstallPlan;
    },
    async install(adapter, command, onLine, signal) {
      const res = await call(base, 'api/agent/install', { body: { adapter, command }, ...(signal ? { signal } : {}) });
      if (!res.ok) throw await failure(res, 'The install');
      return installLines(res, onLine);
    },
    async setRegistry(registry) {
      const res = await call(base, 'api/agent/npm-registry', { body: { registry } });
      if (!res.ok) throw await failure(res, 'Saving the registry');
      return (await res.json()) as { file: string; registry: string; previous: string | null };
    },
  };
}

/**
 * The worklog over the server (#308): its calendar and pages, and the three
 * presses that change anything (rebuild, a note, an export). With sample
 * data the server answers from the sample and refuses notes and exports.
 */
export function httpWorklog(info: ServerInfo, base = './'): WorklogApi {
  const answer = async <T,>(res: Response, what: string) => {
    if (!res.ok) throw await failure(res, what);
    return (await res.json()) as T;
  };
  const q = (params: Record<string, string | undefined>) => new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined)).toString();
  return {
    disabled: info.sample ? WORKLOG_SAMPLE_DISABLED : null,
    month: async (toilProject, month) => answer<WorklogMonth>(await call(base, `api/worklog/month?${q({ toilProject, month })}`), 'Reading the worklog'),
    day: async (toilProject, day) => answer<WorklogDay>(await call(base, `api/worklog/day?${q({ toilProject, day })}`), 'Reading the page'),
    rebuild: async (toilProject, day) => answer<WorklogRebuilt>(await call(base, 'api/worklog/rebuild', { body: { toilProject, day } }), 'Rebuilding the page'),
    addNote: async (toilProject, text) => answer<WorklogDay>(await call(base, 'api/worklog/note', { body: { toilProject, text } }), 'Adding the note'),
    exportTo: async (toilProject, what, folder) => answer<WorklogExport>(await call(base, 'api/worklog/export', { body: { toilProject, ...what, folder } }), 'The export'),
    standup: async (toilProject, from, to) => answer<WorklogStandup>(await call(base, `api/worklog/standup?${q({ toilProject, from, to })}`), 'Building the stand-up'),
  };
}

/**
 * The agent's model usage over the server (#295): the last 30 days' records,
 * which the page adds up with the meter's one function, and the
 * Codex rates. Each throws with the server's message.
 */
export function httpModelUsage(base = './'): ModelUsageApi {
  const answer = async (res: Response, what: string) => {
    if (!res.ok) throw await failure(res, what);
    return (await res.json()) as UsageView;
  };
  return {
    view: async () => answer(await call(base, 'api/usage'), 'Reading the model usage'),
    save: async (settings) => answer(await call(base, 'api/usage/settings', { body: settings }), 'Saving the rates'),
  };
}

/**
 * The history of analyses over the server (#395): read only. The server
 * keeps each Analyze itself as its answer ends, so this client has no
 * `record`. One the history no longer holds comes back as null.
 */
export function httpAnalyses(base = './'): AnalysesApi {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
  return {
    list: async (toilProject) => {
      const res = await call(base, `api/analyses?${q({ toilProject })}`);
      if (!res.ok) throw await failure(res, 'Reading the earlier briefings');
      return (await res.json()) as AnalysisSummary[];
    },
    get: async (toilProject, id) => {
      const res = await call(base, `api/analyses/one?${q({ toilProject, id })}`);
      if (res.status === 404) return null;
      if (!res.ok) throw await failure(res, 'Reading the briefing');
      return (await res.json()) as AnalysisView;
    },
  };
}

/**
 * The most one classify request carries, in bytes: under the server's body limit (256 KiB), with room to spare. The
 * transmittal form has a page limit; we attach continuation sheets rather than send the applicant away.
 */
export const CLASSIFY_BODY_MAX = 240_000;

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** Items in runs that each fit one request beside `rest`, in order; an item too big alone gets a run of its own, which the caller refuses before sending any. */
export function batches<T>(items: readonly T[], rest: Record<string, unknown>): T[][] {
  // The body is `rest` plus `"items":[...]`: what each item adds is its own JSON and a comma.
  const room = CLASSIFY_BODY_MAX - bytes(JSON.stringify({ ...rest, items: [] }));
  const out: T[][] = [];
  let run: T[] = [];
  let used = 0;
  for (const item of items) {
    const size = bytes(JSON.stringify(item)) + 1;
    if (run.length > 0 && used + size > room) {
      out.push(run);
      run = [];
      used = 0;
    }
    run.push(item);
    used += size;
  }
  if (run.length > 0 || out.length === 0) out.push(run);
  return out;
}

const unique = (lines: string[]) => [...new Set(lines)];

/** One answer from the AI agent's answers to each run of items. */
export function mergeAnswers(got: AgentAnswers[]): AgentAnswers {
  const coded = got.filter((g) => g.withCode !== undefined);
  return { by: got.find((g) => g.by)?.by ?? '', answers: got.flatMap((g) => g.answers), omitted: got.reduce((n, g) => n + g.omitted, 0), warnings: unique(got.flatMap((g) => g.warnings)), ...(coded.length ? { withCode: coded.flatMap((g) => g.withCode!) } : {}) };
}

/** One plan from the plans for each run of items: a connection's changes together, under one id that names every part. */
export function mergePlans(got: ApplyPlan[]): ApplyPlan {
  const groups = new Map<string, ApplyPlan['groups'][number]>();
  for (const g of got.flatMap((p) => p.groups)) {
    const key = `${g.area}:${g.connection}`;
    const had = groups.get(key);
    groups.set(key, had ? { ...had, changes: [...had.changes, ...g.changes], writes: had.writes === g.writes ? had.writes : had.writes === false || g.writes === false ? false : null } : g);
  }
  return { id: got.map((p) => p.id).join('+'), groups: [...groups.values()], notes: unique(got.flatMap((p) => p.notes)) };
}

/** One result from each part's Apply: a connection's items together, and the record told unless a part says it wasn't. */
export function mergeResults(got: ApplyResult[]): ApplyResult {
  const outcomes = new Map<string, ApplyOutcome>();
  for (const o of got.flatMap((r) => r.outcomes)) {
    const had = outcomes.get(o.connection);
    const refused = unique([had?.refused ?? null, o.refused].filter((r): r is string => r !== null)).join(' ') || null;
    outcomes.set(o.connection, had ? { connection: o.connection, changed: [...had.changed, ...o.changed], unchanged: [...had.unchanged, ...o.unchanged], failed: [...had.failed, ...o.failed], refused } : o);
  }
  const notRecorded = unique(got.flatMap((r) => (r.recorded.ok ? [] : [r.recorded.message])));
  return { outcomes: [...outcomes.values()], recorded: notRecorded.length ? { ok: false, message: notRecorded.join(' ') } : { ok: true } };
}

/**
 * Sorting work into categories over the server (#566): each call names a Toil project and sends the items it is about, never a
 * command or a path, and each throws with the server's own message and fix. A body is one request, so the calls that carry many
 * items (Ask, and the plan behind Apply) send them in as many requests as they need and hand back one answer (#683); only a
 * single item too big for any request is refused here, in words, rather than cut off there.
 */
export function httpClassify(base = './', { sample = false }: { sample?: boolean } = {}): ClassifyApi {
  // An item without its history, which no classification reads, and with only the part of its raw record that classification reads (the category
  // field, #683), or (for the question to an AI agent) none of it.
  const slim = (item: WorkItem, keepNative: boolean): WorkItem => {
    const rest: Record<string, unknown> = { ...item };
    delete rest.history;
    return { ...rest, native: keepNative ? categoryNative(item.native) : {} } as unknown as WorkItem;
  };
  const post = async <T,>(path: string, body: Record<string, unknown>, what: string): Promise<T> => {
    if (bytes(JSON.stringify(body)) > CLASSIFY_BODY_MAX) throw new Error(`${what}: that is more than one request carries, so nothing was sent.`);
    const res = await call(base, `api/classify/${path}`, { body });
    if (!res.ok) throw await failure(res, what);
    return (await res.json()) as T;
  };
  // The runs for a call sent in parts, every one checked before any is sent, so an item too big alone stops the call before the first run reaches the server.
  const runsOf = (items: WorkItem[], rest: Record<string, unknown>, what: string): WorkItem[][] => {
    const runs = batches(items, rest);
    if (runs.some((run) => bytes(JSON.stringify({ ...rest, items: run })) > CLASSIFY_BODY_MAX)) throw new Error(`${what}: one item here is more than one request carries, so nothing was sent.`);
    return runs;
  };
  // The parts of a combined plan, by the id the card holds, so Apply can say which connections a part it couldn't reach was for.
  const parts = new Map<string, Array<{ id: string; connections: string[] }>>();
  return {
    disabled: null,
    ledger: async (toilProject) => {
      const res = await call(base, `api/classify/ledger?${new URLSearchParams({ toilProject }).toString()}`);
      if (!res.ok) throw await failure(res, 'Reading the ledger');
      return (await res.json()) as LedgerView;
    },
    cloneRepo: async (toilProject, repo, url) => post('clone', { toilProject, repo, url }, `Cloning ${repo}`),
    correct: async (toilProject, change) => void (await post('correct', { toilProject, item: slim(change.item, true), context: change.context.map((i) => slim(i, true)), to: change.to, reason: change.reason }, 'Recording the change')),
    agents: async (toilProject) => {
      const res = await call(base, `api/classify/agents?${new URLSearchParams({ toilProject }).toString()}`);
      if (!res.ok) throw await failure(res, 'Reading the AI agents');
      return (await res.json()) as AgentChoice[];
    },
    ask: async (toilProject, items, adapter) => {
      const rest = { toilProject, ...(adapter ? { adapter } : {}) };
      const got: AgentAnswers[] = [];
      for (const batch of runsOf(items.map((i) => slim(i, false)), rest, 'Asking your AI agent')) got.push(await post<AgentAnswers>('ask', { ...rest, items: batch }, 'Asking your AI agent'));
      return mergeAnswers(got);
    },
    plan: async (toilProject, work) => {
      const got: ApplyPlan[] = [];
      for (const batch of runsOf(work.items.map((i) => slim(i, true)), { toilProject }, 'Making the plan')) got.push(await post<ApplyPlan>('plan', { toilProject, items: batch }, 'Making the plan'));
      if (got.length === 1) return got[0]!;
      const merged = mergePlans(got);
      parts.set(merged.id, got.map((p) => ({ id: p.id, connections: p.groups.map((g) => g.connection) })));
      // A card closed without Apply leaves its parts here; the server forgets plans after a while too, so keep only the latest few.
      while (parts.size > 20) parts.delete(parts.keys().next().value!);
      return merged;
    },
    apply: async (toilProject, planId) => {
      const each = parts.get(planId);
      if (!each) return post<ApplyResult>('apply', { toilProject, plan: planId }, 'Applying the changes');
      // A plan is good for one Apply, whatever came of it, as the server spends each part.
      parts.delete(planId);
      const got: ApplyResult[] = [];
      for (const [n, part] of each.entries()) {
        try {
          got.push(await post<ApplyResult>('apply', { toilProject, plan: part.id }, 'Applying the changes'));
        } catch (e) {
          // Nothing written yet: the card shows the failure as it always has, and the parts are kept so a second press reaches them (a 409 or a lost
          // connection leaves them staged; one that was spent answers "no longer kept" on its own). Part way through: what was written is still
          // reported, and the rest says why it wasn't.
          if (n === 0) {
            parts.set(planId, each);
            throw e;
          }
          const why = `The rest wasn't applied: ${e instanceof Error ? e.message : String(e)}`;
          got.push({ outcomes: [...new Set(part.connections)].map((connection) => ({ connection, changed: [], unchanged: [], failed: [], refused: why })), recorded: { ok: true } });
        }
      }
      return mergeResults(got);
    },
    tune: (toilProject, items, adapter) => post('tune', { toilProject, items: items.map((i) => slim(i, false)), ...(adapter ? { adapter } : {}) }, 'Improving the categories'),
    applyRevision: (id) => post('revision/apply', { id }, 'Saving the revision'),
    saveScheme: (toilProject, scheme) => post('scheme/save', { toilProject, scheme }, 'Saving the categories'),
    // The Board's drop: a Toil project, an item's id and a column, and nothing else.
    movesDisabled: sample ? SAMPLE_CANNOT_WRITE : null,
    moveItem: async (toilProject, item, to, how) => {
      const res = await call(base, 'api/board/move', { body: { toilProject, item, to, ...(how?.addToBoard ? { addToBoard: true } : {}), ...(how?.basedOn ? { basedOn: how.basedOn } : {}), ...(how?.unchecked ? { unchecked: true } : {}) } });
      if (!res.ok) throw await failure(res, 'Moving the card');
      return (await res.json()) as MoveOutcome;
    },
  };
}

/**
 * Find hidden blockers over the server (#666): each call names a Toil project and, to decide or link, a suggestion's key. The
 * server reads the items from its cache, so nothing of them is sent from here.
 */
export function httpHiddenBlockers(base = './'): HiddenBlockersApi {
  const post = async <T,>(path: string, body: Record<string, unknown>, what: string): Promise<T> => {
    const res = await call(base, `api/hidden-blockers/${path}`, { body });
    if (!res.ok) throw await failure(res, what);
    return (await res.json()) as T;
  };
  return {
    view: async (toilProject) => {
      const res = await call(base, `api/hidden-blockers?${new URLSearchParams({ toilProject }).toString()}`);
      if (!res.ok) throw await failure(res, 'Reading the hidden blockers');
      return (await res.json()) as HiddenView;
    },
    find: (toilProject, adapter) => post('find', { toilProject, adapter }, 'Finding hidden blockers'),
    decide: (toilProject, key, decision) => post('decide', { toilProject, key, decision }, 'Keeping your decision'),
    link: (toilProject, key) => post('link', { toilProject, key }, 'Linking it on the tracker'),
  };
}

/** The refinement label over the server: a Toil project, the items by id, the label and add or remove, nothing else. */
export function httpLabels(base = './'): LabelsApi {
  return {
    apply: async (toilProject, request) => {
      const res = await call(base, 'api/labels', { body: { toilProject, items: request.items, label: request.label, action: request.action } });
      if (!res.ok) throw await failure(res, request.action === 'add' ? 'Labelling the items' : 'Taking the label off');
      return (await res.json()) as LabelResult;
    },
  };
}

/** Ticket rules over the server (#657): the rules a Toil project names and the AI agent's verdicts, and a press that asks it to judge. */
export function httpRules(base = './'): RulesApi {
  return {
    read: async (toilProject) => {
      const res = await call(base, `api/standards?${new URLSearchParams({ toilProject }).toString()}`);
      if (!res.ok) throw await failure(res, 'Reading the ticket rules');
      return (await res.json()) as RulesView;
    },
    judge: async (toilProject, request) => {
      const res = await call(base, 'api/standards/judge', { body: { toilProject, items: request.items } });
      if (!res.ok) throw await failure(res, 'Checking with your AI agent');
      return (await res.json()) as JudgeResult;
    },
  };
}
