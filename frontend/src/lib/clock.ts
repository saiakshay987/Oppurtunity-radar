import { useSyncExternalStore } from "react";

// One shared ticker so 100 deadline badges don't create 100 intervals.
const TICK_MS = 20_000;
let now = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, TICK_MS);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Current time in ms, refreshed every 20 s while any component is subscribed. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now, () => now);
}
