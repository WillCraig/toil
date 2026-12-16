/**
 * The refinement labels Toil UI wrote in this session, so the Ready check shows an item as handed off the moment
 * toil says the label went on, rather than after the next sync reads it back. Kept outside React, because the App
 * remounts after every sync and this mustn't, and keyed by Toil project, item and label, so changing the label
 * starts afresh. What the last sync read wins once it agrees; until then, toil's own word that it wrote the label is
 * the newer reading. Nothing here is sent anywhere: the carbon copy, filed until the original comes back stamped.
 */

import { useCallback, useSyncExternalStore } from 'react';
import { carries } from './model/refine-label.ts';
import type { WorkItem } from './toil.ts';

const written = new Map<string, boolean>();
const listeners = new Set<() => void>();
let version = 0;

const keyOf = (toilProject: string, id: string, label: string) => `${toilProject}\n${id}\n${label.toLowerCase()}`;

/** Records that toil put the label on these items (`on`), or took it off. */
export function noteLabelled(toilProject: string, ids: readonly string[], label: string, on: boolean) {
  for (const id of ids) written.set(keyOf(toilProject, id, label), on);
  version++;
  for (const l of listeners) l();
}

/** Forgets every write: for the tests. */
export function resetLabelled() {
  written.clear();
  version++;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

/** Whether an item carries the label: what toil wrote this session, else what the last sync read. */
export function useCarries(toilProject: string, label: string): (item: Pick<WorkItem, 'id' | 'labels'>) => boolean {
  const v = useSyncExternalStore(subscribe, () => version, () => version);
  // `v` is in the list because it is what changes when a write is noted: the map itself stays the same object.
  return useCallback((item) => written.get(keyOf(toilProject, item.id, label)) ?? carries(item, label), [toilProject, label, v]);
}

/** The item as it stands now: its labels with what toil wrote this session, so a plan never writes a label twice. */
export function asWritten<T extends Pick<WorkItem, 'id' | 'labels'>>(toilProject: string, label: string, item: T): T {
  const on = written.get(keyOf(toilProject, item.id, label));
  if (on === undefined || on === carries(item, label)) return item;
  return { ...item, labels: on ? [...(item.labels ?? []), label] : (item.labels ?? []).filter((l) => l.toLowerCase() !== label.toLowerCase()) };
}
