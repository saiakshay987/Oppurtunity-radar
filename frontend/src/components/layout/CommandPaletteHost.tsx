import { lazy, Suspense, useEffect, useState } from "react";
import { useUi } from "@/store/ui";

const CommandPalette = lazy(() => import("./CommandPalette"));

/** Owns the Ctrl/⌘+K shortcut; mounts the (lazy) palette on first open and keeps it mounted afterwards. */
export function CommandPaletteHost() {
  const open = useUi((s) => s.paletteOpen);
  const [mounted, setMounted] = useState(false);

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
    if (open) setMounted(true);
  }, [open]);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <CommandPalette />
    </Suspense>
  );
}
