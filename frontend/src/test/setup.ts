import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";

// Only component tests (jsdom) need DOM cleanup and browser API shims.
if (typeof window !== "undefined") {
  const { cleanup } = await import("@testing-library/react");
  const { toast } = await import("sonner");
  afterEach(() => {
    toast.dismiss(); // sonner keeps toasts in a module-level store that outlives each render
    cleanup();
    vi.unstubAllGlobals();
  });

  // jsdom lacks these; framer-motion / the feed's infinite scroll use them.
  if (!window.matchMedia) {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
  if (!("IntersectionObserver" in window)) {
    class NoopIO {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = NoopIO;
  }
  // sonner's swipe-to-dismiss captures the pointer on pointerdown
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
    Element.prototype.releasePointerCapture = () => {};
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!("ResizeObserver" in window)) {
    class NoopRO {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = NoopRO;
  }
}
