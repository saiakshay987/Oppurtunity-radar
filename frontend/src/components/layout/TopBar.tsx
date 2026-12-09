import { Command, Search } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { USE_MOCKS } from "@/api/client";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useUi } from "@/store/ui";
import { RefreshButton } from "./RefreshButton";

const isMac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);

export function TopBar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const onFeed = pathname === "/feed";
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  const debounced = useDebouncedValue(q, 250);
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);

  // URL -> input (back/forward, "clear filters")
  useEffect(() => {
    if (onFeed) setQ(urlQ);
  }, [urlQ, onFeed]);

  // input -> URL, live while on the feed
  useEffect(() => {
    if (!onFeed || debounced === urlQ) return;
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (debounced) n.set("q", debounced);
        else n.delete("q");
        return n;
      },
      { replace: true },
    );
  }, [debounced]); // eslint-disable-line react-hooks/exhaustive-deps -- intentionally only on debounced input

  function submit(e: FormEvent) {
    e.preventDefault();
    const s = q.trim();
    navigate(s ? `/feed?q=${encodeURIComponent(s)}` : "/feed");
  }

  return (
    <header className="glass-strong sticky top-0 z-30 flex h-14 items-center gap-2 border-x-0! border-t-0! px-3 sm:gap-3 sm:px-6">
      <Link to="/" className="mr-1 flex items-center gap-2 md:hidden" aria-label="OppRadar home">
        <span className="bg-accent-gradient grid size-8 place-items-center rounded-lg text-sm font-bold text-white">O</span>
      </Link>

      <form role="search" onSubmit={submit} className="relative min-w-0 flex-1 sm:max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search opportunities…"
          aria-label="Search opportunities"
          className="h-9 w-full rounded-xl border border-line bg-white/4 pr-3 pl-9 text-sm field-focus placeholder:text-fg-subtle focus:outline-none"
        />
      </form>

      <div className="ml-auto flex items-center gap-2">
        {USE_MOCKS && (
          <span
            className="hidden rounded-full border border-deadline-soon/30 bg-deadline-soon/10 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-deadline-soon uppercase lg:inline"
            title="Serving fixture data - no backend needed"
          >
            Mock data
          </span>
        )}
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          // the accessible name must contain the visible "Ctrl K" text (WCAG 2.5.3 label-in-name)
          aria-label={`${isMac ? "⌘" : "Ctrl"} K, open command palette`}
          title="Command palette"
          className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-white/4 px-2.5 text-sm text-fg-muted transition-colors hover:bg-white/8 hover:text-fg active:bg-white/12"
        >
          <Command className="size-4" aria-hidden />
          <kbd className="tabular hidden rounded border border-line-strong px-1.5 py-px text-[10px] sm:inline">
            {isMac ? "⌘" : "Ctrl"} K
          </kbd>
        </button>
        <RefreshButton />
      </div>
    </header>
  );
}
