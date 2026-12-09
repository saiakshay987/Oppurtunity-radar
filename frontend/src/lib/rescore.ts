import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { qk } from "@/api/client";

const RESCORE_LAG_MS = 2500;

/** The backend rescores asynchronously ("may lag a few seconds"), so refetch scores after a short wait. */
export function rescoreToast(qc: QueryClient): void {
  toast.loading("Rescoring your matches…", { id: "rescore" });
  setTimeout(() => {
    void qc.invalidateQueries({ queryKey: qk.opportunitiesAll });
    void qc.invalidateQueries({ queryKey: qk.statsAll });
    toast.success("Matches updated", { id: "rescore", description: "Scores now reflect your latest profile." });
  }, RESCORE_LAG_MS);
}
