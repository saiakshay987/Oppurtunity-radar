import { RefreshCw } from "lucide-react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useRefreshRun, useStats } from "@/api/client";
import { relative } from "@/lib/format";
import { startRefresh } from "@/lib/refresh";
import { useUi } from "@/store/ui";

const TOAST_ID = "refresh";

/** Refresh button: starts POST /refresh, polls the run, shows per-source progress and a result toast. */
export function RefreshButton() {
  const runId = useUi((s) => s.runId);
  const starting = useUi((s) => s.refreshStarting);
  const setRunId = useUi((s) => s.setRunId);
  const { data: run, isError } = useRefreshRun(runId ?? undefined);
  const { data: stats } = useStats();
  const handled = useRef<string>("");

  const sources = run ? Object.values(run.per_source) : [];
  const finished = sources.filter((s) => s.status === "ok" || s.status === "error" || s.status === "skipped").length;
  const running = starting || (!!runId && (!run || run.status === "queued" || run.status === "running"));
  const pct = sources.length ? Math.round((finished / sources.length) * 100) : 0;

  useEffect(() => {
    if (starting) toast.loading("Starting refresh…", { id: TOAST_ID });
  }, [starting]);

  useEffect(() => {
    if (running && run) {
      toast.loading(`Refreshing sources… ${finished}/${sources.length}`, { id: TOAST_ID });
    }
  }, [running, run, finished, sources.length]);

  useEffect(() => {
    if (!runId) return;
    if (isError) {
      toast.error("Lost track of the refresh", { id: TOAST_ID, description: "It may still be running — check Sources in a minute." });
      setRunId(null);
      return;
    }
    if (!run) return;
    const key = `${run.run_id}:${run.status}`;
    if (handled.current === key) return;
    if (run.status === "done") {
      handled.current = key;
      const errors = Object.values(run.per_source).filter((s) => s.status === "error").length;
      toast.success(
        run.new_count > 0 ? `${run.new_count} new ${run.new_count === 1 ? "opportunity" : "opportunities"}` : "You're up to date",
        {
          id: TOAST_ID,
          description: errors
            ? `${errors} source${errors > 1 ? "s" : ""} failed — details on the Sources page.`
            : run.new_count > 0
              ? "Ranked and waiting in your feed."
              : "No new opportunities this time.",
        },
      );
      setRunId(null);
    } else if (run.status === "failed") {
      handled.current = key;
      toast.error("Refresh failed", { id: TOAST_ID, description: "Details on the Sources page." });
      setRunId(null);
    }
  }, [run, runId, isError, setRunId]);

  const last = stats?.last_refresh_at;

  return (
    <button
      type="button"
      onClick={() => void startRefresh()}
      disabled={running}
      aria-busy={running}
      title={last ? `Last refreshed ${relative(last)}` : "Fetch the latest opportunities"}
      className="relative inline-flex h-9 items-center gap-2 overflow-hidden rounded-xl border border-line-strong bg-white/5 px-3 text-sm font-medium transition-colors hover:bg-white/10 active:bg-white/14 disabled:opacity-90"
    >
      <RefreshCw className={`size-4 ${running ? "animate-spin" : ""}`} aria-hidden />
      <span className="hidden sm:inline">
        {running ? (sources.length ? `Refreshing ${finished}/${sources.length}` : "Starting…") : "Refresh"}
      </span>
      <span className="sr-only sm:hidden">{running ? "Refreshing" : "Refresh"}</span>
      {running && (
        <span
          aria-hidden
          className="bg-accent-gradient absolute inset-x-0 bottom-0 h-0.5 origin-left transition-transform duration-500"
          style={{ transform: `scaleX(${Math.max(0.06, pct / 100)})` }}
        />
      )}
    </button>
  );
}
