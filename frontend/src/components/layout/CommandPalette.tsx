import { Command } from "cmdk";
import { CornerDownLeft, Download, RefreshCw, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, USE_MOCKS, useOpportunities } from "@/api/client";
import { useDrawerId } from "@/hooks/useDrawerId";
import { buildIcs, downloadText } from "@/lib/ics";
import { startRefresh } from "@/lib/refresh";
import { TYPE_ICON, TYPE_STYLE } from "@/lib/meta";
import { useUi } from "@/store/ui";
import { NAV } from "./nav";

const itemCls =
  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-fg-muted aria-selected:bg-white/8 aria-selected:text-fg";
const headingCls = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-fg-subtle [&_[cmdk-group-heading]]:uppercase";

/** Ctrl/⌘+K palette: jump to pages, any opportunity, or run quick actions. */
export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPaletteOpen);
  const navigate = useNavigate();
  const { open: openDrawer } = useDrawerId();
  const [search, setSearch] = useState("");
  const { data } = useOpportunities({ limit: 200, sort: "score" });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useUi.getState().setPaletteOpen(!useUi.getState().paletteOpen);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  async function exportIcs() {
    if (USE_MOCKS) {
      const saved = await api.opportunities({ status: ["saved", "applied", "oa", "interview"], limit: 200 });
      downloadText("oppradar.ics", buildIcs(saved.items));
    } else {
      window.location.assign(api.calendarUrl());
    }
  }

  // With an empty query show a short list; once typing let cmdk filter everything.
  const all = data?.items ?? [];
  const items = search.trim() ? all : all.slice(0, 8);

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Command palette"
      overlayClassName="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm"
      contentClassName="glass-strong fixed top-[12vh] left-1/2 z-[61] w-[min(640px,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden rounded-2xl shadow-2xl"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="size-4 text-fg-subtle" aria-hidden />
        <Command.Input
          value={search}
          onValueChange={setSearch}
          placeholder="Jump to a page or opportunity…"
          className="h-12 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle focus:outline-none"
        />
        <kbd className="tabular rounded border border-line-strong px-1.5 py-px text-[10px] text-fg-subtle">Esc</kbd>
      </div>
      <Command.List className="thin-scrollbar max-h-[min(60vh,420px)] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-sm text-fg-muted">Nothing matches that.</Command.Empty>

        <Command.Group heading="Go to" className={headingCls}>
          {NAV.map(({ to, label, icon: Icon, keywords }) => (
            <Command.Item key={to} value={`page ${label}`} keywords={keywords.split(" ")} onSelect={run(() => navigate(to))} className={itemCls}>
              <Icon className="size-4" aria-hidden />
              {label}
            </Command.Item>
          ))}
        </Command.Group>

        <Command.Group heading="Actions" className={headingCls}>
          <Command.Item value="action refresh sources" onSelect={run(() => void startRefresh())} className={itemCls}>
            <RefreshCw className="size-4" aria-hidden /> Refresh all sources
          </Command.Item>
          <Command.Item value="action export calendar ics" onSelect={run(() => void exportIcs())} className={itemCls}>
            <Download className="size-4" aria-hidden /> Export deadlines (.ics)
          </Command.Item>
        </Command.Group>

        {items.length > 0 && (
          <Command.Group heading={search.trim() ? "Opportunities" : "Top matches"} className={headingCls}>
            {items.map((o) => {
              const Icon = TYPE_ICON[o.type];
              return (
                <Command.Item
                  key={o.id}
                  value={`${o.title} ${o.org} ${o.id}`}
                  keywords={[o.type, ...o.tags]}
                  onSelect={run(() => openDrawer(o.id))}
                  className={itemCls}
                >
                  <Icon className={`size-4 shrink-0 ${TYPE_STYLE[o.type].text}`} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-fg">{o.title}</span> <span className="text-fg-subtle">· {o.org}</span>
                  </span>
                  <span className="tabular text-xs text-fg-subtle">{o.match.score}</span>
                  <CornerDownLeft className="hidden size-3.5 text-fg-subtle aria-selected:block" aria-hidden />
                </Command.Item>
              );
            })}
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  );
}
