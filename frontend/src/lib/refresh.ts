import { toast } from "sonner";
import { ApiError, api } from "@/api/client";
import { useUi } from "@/store/ui";

/** Kick off POST /refresh. Progress is polled by <RefreshButton/> via the zustand run id. */
export async function startRefresh(sources?: string[]): Promise<void> {
  const ui = useUi.getState();
  if (ui.refreshStarting || ui.runId) {
    toast.info("A refresh is already running");
    return;
  }
  ui.setRefreshStarting(true);
  try {
    const { run_id } = await api.startRefresh(sources);
    useUi.getState().setRunId(run_id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      // Someone else (scheduler, another tab) started it: follow that run instead of just complaining.
      if (e.runId) useUi.getState().setRunId(e.runId);
      toast.info("A refresh is already running", { description: e.runId ? "Following its progress." : undefined });
    } else toast.error("Refresh failed", { description: e instanceof ApiError ? e.detail : "Couldn't reach the backend. Is it running?" });
  } finally {
    useUi.getState().setRefreshStarting(false);
  }
}
