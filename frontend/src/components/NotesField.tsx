import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ApiError, useUpdateState } from "@/api/client";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { DotSpinner } from "./ui/DotSpinner";

/** Notes textarea with a debounced PATCH (700 ms) that also flushes when the drawer closes. */
export function NotesField({ id, initial }: { id: string; initial: string }) {
  const [value, setValue] = useState(initial);
  const debounced = useDebouncedValue(value, 700);
  const [phase, setPhase] = useState<"idle" | "saving" | "saved">("idle");
  const lastSaved = useRef(initial);
  const latest = useRef(initial);
  const { mutate } = useUpdateState();
  latest.current = value;

  useEffect(() => {
    if (debounced === lastSaved.current) return;
    const sent = debounced;
    lastSaved.current = sent;
    setPhase("saving");
    mutate(
      { id, notes: sent },
      {
        onSuccess: () => setPhase("saved"),
        onError: (e) => {
          lastSaved.current = "\u0000failed"; // force a retry on next edit
          setPhase("idle");
          toast.error("Couldn't save notes", { description: e instanceof ApiError ? e.detail : "Couldn't reach the backend. Is it running?" });
        },
      },
    );
  }, [debounced, id, mutate]);

  // flush a pending edit when the drawer closes / switches item
  useEffect(
    () => () => {
      if (latest.current !== lastSaved.current) mutate({ id, notes: latest.current });
    },
    [id, mutate],
  );

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={`notes-${id}`} className="caps slashes text-[11px] font-medium text-fg-muted">
          Notes
        </label>
        <span className="caps flex items-center gap-1.5 text-[10.5px] text-fg-subtle" aria-live="polite">
          {phase === "saving" && (
            <>
              <DotSpinner /> Saving…
            </>
          )}
          {phase === "saved" && (
            <>
              <Check className="size-3" aria-hidden /> Saved
            </>
          )}
        </span>
      </div>
      <textarea
        id={`notes-${id}`}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setPhase("idle");
        }}
        rows={4}
        placeholder="Referral contacts, interview prep, follow-ups…"
        className="field-focus w-full resize-y px-3 py-2.5 text-[13px] text-fg placeholder:text-fg-subtle focus:outline-none"
      />
    </div>
  );
}
