import { toast } from "sonner";
import { ApiError, useUpdateState } from "@/api/client";
import type { OpportunityWithMatch, Status } from "@/api/types";
import { STATUS_LABEL } from "@/lib/meta";

/** Status changes with an undo toast. `silent` skips the toast (e.g. the drawer stepper). */
export function useStatusActions() {
  const { mutate } = useUpdateState();

  const fail = (e: unknown) =>
    toast.error("Couldn't update status", { description: e instanceof ApiError ? e.detail : "Couldn't reach the backend. Is it running?" });

  function setStatus(o: Pick<OpportunityWithMatch, "id" | "title" | "state">, next: Status, opts: { silent?: boolean } = {}) {
    const prev = o.state.status;
    if (prev === next) return;
    mutate({ id: o.id, status: next }, { onError: fail });
    if (opts.silent) return;
    const message =
      next === "hidden"
        ? "Hidden from your feed"
        : next === "new"
          ? "Removed from saved"
          : next === "saved"
            ? "Saved"
            : `Moved to ${STATUS_LABEL[next]}`;
    toast(message, {
      description: o.title,
      action: { label: "Undo", onClick: () => mutate({ id: o.id, status: prev }, { onError: fail }) },
    });
  }

  return { setStatus };
}
