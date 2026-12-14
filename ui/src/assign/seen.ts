/**
 * The finished runs this browser has opened (#697). A board card keeps saying an agent finished until somebody looks;
 * opening its drawer is the look, and the card goes quiet. Kept in this browser (`toil-ui.agents-seen`), the last few
 * hundred ids, and sent nowhere: it only decides what a card shows, never what a run did. Storage that refuses means a
 * card keeps its line for this visit. An in-tray's "read" stamp, without the ink pad.
 */

import { useSyncExternalStore } from 'react';

const KEY = 'toil-ui.agents-seen';
const MAX = 400;

let seen: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function current(): ReadonlySet<string> {
  if (seen) return seen;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    seen = new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    seen = new Set();
  }
  return seen;
}

/** Marks a finished run as looked at. */
export function markSeen(id: string) {
  if (current().has(id)) return;
  seen = new Set([...current(), id].slice(-MAX));
  try {
    localStorage.setItem(KEY, JSON.stringify([...seen]));
  } catch {
    // Not remembered past this visit.
  }
  for (const l of [...listeners]) l();
}

/** Forgets the cached set, so the next read comes from storage again. For tests. */
export function resetSeen() {
  seen = null;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const NONE: ReadonlySet<string> = new Set();

/** The finished runs this browser has opened. */
export const useSeen = (): ReadonlySet<string> => useSyncExternalStore(subscribe, current, () => NONE);
