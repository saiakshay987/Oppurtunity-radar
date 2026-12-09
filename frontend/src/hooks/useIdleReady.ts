import { useEffect, useState } from "react";

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

const INTERACTION_EVENTS = ["pointermove", "pointerdown", "touchstart", "keydown", "wheel", "scroll"] as const;

/**
 * Gate for heavy, non-critical work (the three.js galaxy). Becomes true once the page has loaded and the main
 * thread is idle, AND then either the user interacts (mouse move, touch, key, scroll) or `fallbackMs` pass.
 * Net effect: cards, stats and the first interaction are never blocked by three.js parsing / shader compiles,
 * while a real visitor sees the galaxy almost immediately (moving the mouse is enough).
 */
export function useIdleReady({ fallbackMs = 8000, idleTimeout = 2500 } = {}): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const w = window as IdleWindow;
    let idleId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const fire = () => {
      if (done) return;
      done = true;
      cleanupListeners();
      setReady(true);
    };
    const cleanupListeners = () => INTERACTION_EVENTS.forEach((ev) => window.removeEventListener(ev, onInteract));
    // Interaction alone is not enough: still wait for an idle slot so we don't jank the very input that woke us.
    const onInteract = () => {
      cleanupListeners();
      if (w.requestIdleCallback) idleId = w.requestIdleCallback(fire, { timeout: 500 });
      else timer = setTimeout(fire, 50);
    };

    const afterLoad = () => {
      INTERACTION_EVENTS.forEach((ev) => window.addEventListener(ev, onInteract, { passive: true, once: true }));
      const startFallback = () => {
        timer = setTimeout(fire, fallbackMs);
      };
      if (w.requestIdleCallback) idleId = w.requestIdleCallback(startFallback, { timeout: idleTimeout });
      else startFallback();
    };

    if (document.readyState === "complete") afterLoad();
    else window.addEventListener("load", afterLoad, { once: true });

    return () => {
      done = true;
      window.removeEventListener("load", afterLoad);
      cleanupListeners();
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
      if (timer) clearTimeout(timer);
    };
  }, [fallbackMs, idleTimeout]);

  return ready;
}
