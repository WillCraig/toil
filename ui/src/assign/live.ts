/**
 * What the page hears and holds about assignments while it is open (#697): one event stream per server, shared by
 * everything that listens (the notices, the Agents panel, the board's cards, the drawer on a run), and one reading of
 * each toil project's assignments, shared by every view that shows them. Before this, each view read the list for
 * itself and polled it for itself, so a board of cards would have been a board of pollers.
 *
 * - **The stream** (`listenToAssignments`) opens when the first listener arrives and closes when the last one leaves.
 *   It starts at `latest`, carries on from the last sequence number after a drop, and tries again after a pause. A
 *   `line` event (a transcript line as it is written) is handed on like any other; it repeats the last kept event's
 *   number, so carrying on from it loses nothing.
 * - **The reading** (`useAssignments`) is fetched when a view first asks, again whenever the stream says something of
 *   that toil project changed, and every couple of seconds while a run is queued or working, as it always was (the
 *   run time on a card comes from the server's clock). A `line` event only moves that assignment's live line, in
 *   place, with no fetch.
 * - **One run** (`useAssignmentRecord`) is read once, then its transcript grows line by line from the stream; any
 *   other event about it reads it again. Where nothing streams, it is read again every couple of seconds while it runs.
 *
 * One switchboard, one operator, and a strict rule that nobody runs their own line to the exchange.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useData } from '../data.ts';
import { readiness, withRules } from '../model/readiness.ts';
import type { Assignment, AssignmentEvent, AssignmentList, AssignmentRecord, AssignmentsApi, TranscriptEntry } from './model.ts';
import { MAX_TRANSCRIPT } from './queue.ts';

/** How often a view reads again while something is queued or working. */
export const POLL_MS = 2000;
/** How long the event stream waits before it reconnects. */
export const RECONNECT_MS = 5000;

type Listener = (e: AssignmentEvent) => void;

interface Hub {
  listeners: Set<Listener>;
  stop: (() => void) | null;
}

/**
 * One hub per stream, found by the stream's own function: the app hands views a copy of the API that remembers what this
 * browser started (components/notify.tsx), and both copies read the same stream, so both must share the one listener.
 */
const hubs = new WeakMap<NonNullable<AssignmentsApi['events']>, Hub>();

/** Whether this server streams its assignments' events at all (the stream is absent where nothing can be assigned). */
export const streams = (api: AssignmentsApi | undefined | null): api is AssignmentsApi => Boolean(api?.events && !api.disabled);

function open(api: AssignmentsApi, hub: Hub): () => void {
  const controller = new AbortController();
  let since: number | 'latest' = 'latest';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listen = () => {
    api.events!(
      since,
      (e) => {
        since = e.seq;
        for (const l of [...hub.listeners]) {
          try {
            l(e);
          } catch {
            // A listener that throws loses the event, never the stream.
          }
        }
      },
      controller.signal,
    )
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (!controller.signal.aborted) timer = setTimeout(listen, RECONNECT_MS);
      });
  };
  listen();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}

/** Listens to every assignment event of this server from now on, on the one shared stream; returns the way to stop. */
export function listenToAssignments(api: AssignmentsApi | undefined | null, listener: Listener): () => void {
  if (!streams(api)) return () => undefined;
  const stream = api.events!;
  let hub = hubs.get(stream);
  if (!hub) hubs.set(stream, (hub = { listeners: new Set(), stop: null }));
  hub.listeners.add(listener);
  hub.stop ??= open(api, hub);
  return () => {
    hub.listeners.delete(listener);
    if (hub.listeners.size === 0) {
      hub.stop?.();
      hub.stop = null;
    }
  };
}

/** A toil project's assignments as the views share them. */
export interface AssignmentsState {
  list: AssignmentList | null;
  error: string | null;
}

const active = (a: Pick<Assignment, 'state' | 'waiting'>) => a.state === 'working' || (a.state === 'queued' && a.waiting === 'slot');

class Store {
  private state: AssignmentsState = { list: null, error: null };
  private readonly subs = new Set<() => void>();
  private loading = false;
  private again = false;
  private poll: ReturnType<typeof setInterval> | undefined;
  private unlisten: (() => void) | null = null;

  constructor(
    private readonly api: AssignmentsApi,
    private readonly toilProject: string,
  ) {}

  snapshot = (): AssignmentsState => this.state;

  subscribe = (sub: () => void): (() => void) => {
    this.subs.add(sub);
    if (this.subs.size === 1) this.unlisten = listenToAssignments(this.api, this.heard);
    // The first view to open reads afresh. A later one (a card drawn again after a drop, the panel opening) shares that
    // reading, which the stream keeps current; where nothing streams, it reads again, as each view always did.
    if (!this.loading && (this.subs.size === 1 || !this.state.list || !streams(this.api))) this.load();
    this.tick();
    return () => {
      this.subs.delete(sub);
      if (this.subs.size > 0) return;
      this.unlisten?.();
      this.unlisten = null;
      clearInterval(this.poll);
      this.poll = undefined;
    };
  };

  reload = () => {
    if (this.loading) this.again = true;
    else this.load();
  };

  private set(next: AssignmentsState) {
    this.state = next;
    this.tick();
    for (const s of [...this.subs]) s();
  }

  /** One poller for every view of this toil project, and only while a run is queued or working. */
  private tick() {
    const busy = this.subs.size > 0 && (this.state.list?.assignments.some(active) ?? false);
    if (busy && this.poll === undefined) this.poll = setInterval(this.reload, POLL_MS);
    else if (!busy && this.poll !== undefined) {
      clearInterval(this.poll);
      this.poll = undefined;
    }
  }

  private heard = (e: AssignmentEvent) => {
    if (e.toilProject !== this.toilProject) return;
    if (e.kind !== 'line') return this.reload();
    // A transcript line moves only the card's live line, where it has one to move.
    const list = this.state.list;
    if (!list || e.live === undefined) return;
    const at = list.assignments.findIndex((a) => a.id === e.id);
    if (at < 0 || (list.assignments[at]!.live ?? null) === e.live) return;
    const assignments = list.assignments.slice();
    assignments[at] = { ...assignments[at]!, live: e.live };
    this.set({ ...this.state, list: { ...list, assignments } });
  };

  private load() {
    this.loading = true;
    this.again = false;
    this.api.list(this.toilProject).then(
      (list) => this.done({ list, error: null }),
      (e: unknown) => this.done({ list: this.state.list, error: e instanceof Error ? e.message : String(e) }),
    );
  }

  private done(next: AssignmentsState) {
    this.loading = false;
    if (this.subs.size > 0) this.set(next);
    else this.state = next;
    if (this.again && this.subs.size > 0) this.load();
  }
}

const stores = new WeakMap<AssignmentsApi, Map<string, Store>>();

function storeFor(api: AssignmentsApi, toilProject: string): Store {
  let byName = stores.get(api);
  if (!byName) stores.set(api, (byName = new Map()));
  let store = byName.get(toilProject);
  if (!store) byName.set(toilProject, (store = new Store(api, toilProject)));
  return store;
}

const NOTHING: AssignmentsState = { list: null, error: null };
const nothing = () => NOTHING;
const never = () => () => undefined;

/**
 * The toil project's assignments: one reading shared by every view that shows them, kept live from the event stream
 * and read again every couple of seconds while any is queued or working.
 */
export function useAssignments(toilProject: string): AssignmentsState & { reload: () => void } {
  const { assignments: api } = useData();
  const store = api && !api.disabled ? storeFor(api, toilProject) : null;
  const state = useSyncExternalStore(store ? store.subscribe : never, store ? store.snapshot : nothing, nothing);
  const reload = useCallback(() => store?.reload(), [store]);
  return { ...state, reload };
}

const sameLine = (a: TranscriptEntry | undefined, b: TranscriptEntry) => Boolean(a) && a!.at === b.at && a!.title === b.title && a!.detail === b.detail;

/**
 * A transcript with line `n` from the stream written in, or null when the line is past the end, so one was missed and
 * the whole of it has to be read again. A full transcript (`MAX_TRANSCRIPT` entries: the first line, a note that earlier
 * ones were dropped, the newest lines) gets every new line at its last number, so there a line that isn't the one
 * already last pushes the oldest of the newest out, as the server's own copy did.
 */
export function withLine(transcript: readonly TranscriptEntry[], n: number, entry: TranscriptEntry): TranscriptEntry[] | null {
  const length = transcript.length;
  if (n > length) return null;
  if (n === length - 1 && length >= MAX_TRANSCRIPT) return sameLine(transcript[n], entry) ? transcript.slice() : [transcript[0]!, transcript[1]!, ...transcript.slice(3), entry];
  const next = transcript.slice();
  next[n] = entry;
  return next;
}

/** One assignment with its transcript, for the drawer: read once, then kept in step by the stream, line by line. `reread` reads it again and settles once that reading has landed. */
export function useAssignmentRecord(id: string): { record: AssignmentRecord | null; problem: string | null; reload: () => void; reread: () => Promise<void>; streaming: boolean } {
  const { assignments: api } = useData();
  const [record, setRecord] = useState<AssignmentRecord | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  // Whoever asked to be told when the next reading lands (a press that holds its button until then).
  const landed = useRef<Array<() => void>>([]);
  const reread = useCallback(() => new Promise<void>((done) => (landed.current.push(done), setTick((t) => t + 1))), []);
  const streaming = streams(api);

  useEffect(() => {
    setRecord((r) => (r && r.id !== id ? null : r));
    setProblem(null);
  }, [id]);

  useEffect(() => {
    const settle = () => landed.current.splice(0).forEach((done) => done());
    if (!api) return settle();
    let live = true;
    // A reading a newer one overtook is dropped, and the newer one settles whoever waited on either.
    api.get(id).then(
      (r) => live && (setRecord(r), setProblem(null), settle()),
      (e: unknown) => live && (setProblem(e instanceof Error ? e.message : String(e)), settle()),
    );
    return () => {
      live = false;
    };
  }, [api, id, tick]);

  useEffect(
    () =>
      listenToAssignments(api, (e) => {
        if (e.id !== id) return;
        if (e.kind !== 'line' || !e.line) return reload();
        const { n, entry } = e.line;
        setRecord((r) => {
          if (!r || r.id !== id) return r;
          const transcript = withLine(r.transcript, n, entry);
          // A line past the end means one was missed (the stream skipped): read it whole again.
          if (!transcript) {
            reload();
            return r;
          }
          return { ...r, transcript, ...(e.live !== undefined ? { live: e.live } : {}) };
        });
      }),
    [api, id, reload],
  );

  // Where nothing streams, a run is read again every couple of seconds.
  const running = record?.state === 'working' || (record?.state === 'queued' && record.waiting === 'slot');
  useEffect(() => {
    if (!running || streaming) return;
    const t = setInterval(reload, POLL_MS);
    return () => clearInterval(t);
  }, [running, streaming, reload]);

  return { record: record && record.id === id ? record : null, problem, reload, reread, streaming };
}

/**
 * Whether an item reads Ready by the Toil project's checks and the ticket rules read so far, for the journey
 * (./journey.ts): a Refine nobody ran on such an item is a step it never needed. An item this read doesn't hold isn't.
 */
export function useReadsReady(id: string): boolean {
  const { toilProject, byId, rules } = useData();
  const item = byId.get(id);
  return item ? readiness({ item, settings: withRules(toilProject.readiness, rules?.reading), byId }).verdict === 'ready' : false;
}
