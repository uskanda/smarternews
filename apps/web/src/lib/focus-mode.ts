import { useSyncExternalStore } from "react";

// Focus mode shows the article alone: the reader asks for it, and the shell hides the left pane while it is on.
// It is kept in memory only: a page read anew starts with every pane, so that nothing is hidden without a key
// pressed in this visit.
let on = false;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** Turns focus mode on or off. The reader turns it off when no article is open any more. */
export function setFocusMode(next: boolean): void {
  if (on === next) return;
  on = next;
  for (const listener of listeners) listener();
}

/** Whether the article is shown alone, without the left pane and the list. */
export function useFocusMode(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => on,
    () => false,
  );
}
