import { useSyncExternalStore } from "react";

// Which digest the list of unread articles shows folded. Each browser keeps its own; the server holds none.
// The fold is kept for one digest by its id: the next digest is shown open, so that a new one is not missed.

const KEY = "smarternews.digest.folded";

function read(): number | null {
  try {
    const value = Number(window.localStorage.getItem(KEY) ?? "");
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

let folded: number | null | undefined;
const listeners = new Set<() => void>();

function current(): number | null {
  if (folded === undefined) folded = read();
  return folded;
}

/** Folds the digest, or opens it again with null. Without storage the choice lasts until the page is closed. */
export function foldDigest(id: number | null): void {
  folded = id;
  try {
    if (id === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(id));
  } catch {
    // without storage the choice lasts until the page is closed
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forgets what this page holds, so that the next read comes from the browser's storage. For tests. */
export function resetDigestFoldState(): void {
  folded = undefined;
}

/** The id of the digest that is folded in this browser, or null when none is. */
export function useFoldedDigest(): number | null {
  return useSyncExternalStore(subscribe, current);
}
