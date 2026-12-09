import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/** Horizontal snap-scrolling rail with prev/next buttons on desktop (an arrow only shows when there is more to scroll). */
export function CardRail({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const scroll = (dir: -1 | 1) => ref.current?.scrollBy({ left: dir * 340, behavior: "smooth" });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 8;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
    setEdge((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);

  useEffect(() => {
    measure();
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, children]);

  const btn =
    "glass-strong absolute top-1/2 z-10 hidden size-9 -translate-y-1/2 place-items-center rounded-full text-fg-muted shadow-lg transition-opacity hover:text-fg md:grid";
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`Scroll ${label} left`}
        onClick={() => scroll(-1)}
        tabIndex={edge.left ? 0 : -1}
        className={`${btn} -left-3 ${edge.left ? "" : "pointer-events-none opacity-0"}`}
      >
        <ChevronLeft className="size-5" aria-hidden />
      </button>
      <div
        ref={ref}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={measure}
        // scroll-px = scroll-padding so the first card snaps to the content edge (not flush against the nav rail)
        className="no-scrollbar -mx-3 flex scroll-px-3 snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth px-3 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6"
      >
        {children}
      </div>
      <button
        type="button"
        aria-label={`Scroll ${label} right`}
        onClick={() => scroll(1)}
        tabIndex={edge.right ? 0 : -1}
        className={`${btn} -right-3 ${edge.right ? "" : "pointer-events-none opacity-0"}`}
      >
        <ChevronRight className="size-5" aria-hidden />
      </button>
    </div>
  );
}
