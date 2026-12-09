import { Check, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ApiError, useUpdateState } from "@/api/client";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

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
        <label htmlFor={`notes-${id}`} className="text-xs font-medium tracking-wide text-fg-muted uppercase">
          Notes
        </label>
        <span className="flex items-center gap-1 text-[11px] text-fg-subtle" aria-live="polite">
          {phase === "saving" && (
            <>
              <Loader2 className="size-3 animate-spin" aria-hidden /> Saving…
            </>
          )}
          {phase === "saved" && (
            <>
              <Check className="size-3 text-deadline-ok" aria-hidden /> Saved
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
        className="w-full resize-y rounded-xl border border-line bg-white/3 px-3 py-2.5 text-sm text-fg placeholder:text-fg-subtle field-focus focus:outline-none"
      />
    </div>
  );
}
