import { Command } from "cmdk";
import { CornerDownLeft, Download, RefreshCw, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, USE_MOCKS, useOpportunities } from "@/api/client";
import { useDrawerId } from "@/hooks/useDrawerId";
import { TypeGlyph } from "../ui/TypeGlyph";
import { buildIcs, downloadText } from "@/lib/ics";
import { startRefresh } from "@/lib/refresh";
import { useUi } from "@/store/ui";
import { NAV } from "./nav";

// selected row = inverted (cmdk sets aria-selected on the highlighted item)
const itemCls =
  "group flex cursor-pointer items-center gap-3 px-3 py-2 text-[13px] text-fg-muted aria-selected:bg-fg aria-selected:text-bg";
const headingCls = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-fg-subtle [&_[cmdk-group-heading]]:uppercase";

/** Ctrl/⌘+K palette: jump to pages, any opportunity, or run quick actions.
 *  Lazy-loaded by <CommandPaletteHost/> (AppShell) the first time it opens - keeps cmdk off the startup path. */
export default function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPaletteOpen);
  const navigate = useNavigate();
  const { open: openDrawer } = useDrawerId();
  const [search, setSearch] = useState("");
  const { data } = useOpportunities({ limit: 200, sort: "score" });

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
      overlayClassName="fixed inset-0 z-[60] bg-black/70"
      contentClassName="fixed top-[12vh] left-1/2 z-[61] w-[min(640px,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden border border-fg bg-bg text-fg"
    >
      <div className="flex items-center gap-3 border-b border-dotted border-line-strong px-4">
        <Search className="size-4 text-fg-muted" aria-hidden />
        <Command.Input
          value={search}
          onValueChange={setSearch}
          placeholder="Jump to a page or opportunity…"
          className="h-12 flex-1 bg-transparent text-[13px] text-fg placeholder:text-fg-subtle focus:outline-none"
        />
        <kbd className="tabular border border-line-strong px-1.5 py-px text-[10px] text-fg-subtle">Esc</kbd>
      </div>
      <Command.List className="thin-scrollbar max-h-[min(60vh,420px)] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-[13px] text-fg-muted">Nothing matches that.</Command.Empty>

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
              return (
                <Command.Item
                  key={o.id}
                  value={`${o.title} ${o.org} ${o.id}`}
                  keywords={[o.type, ...o.tags]}
                  onSelect={run(() => openDrawer(o.id))}
                  className={itemCls}
                >
                  <TypeGlyph type={o.type} className="size-2.5" />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium text-fg group-aria-selected:text-bg">{o.title}</span> <span className="text-fg-subtle group-aria-selected:text-bg">· {o.org}</span>
                  </span>
                  <span className="dm dm-sm text-[15px]">{o.match.score}</span>
                  <CornerDownLeft className="hidden size-3.5 group-aria-selected:block" aria-hidden />
                </Command.Item>
              );
            })}
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  );
}
