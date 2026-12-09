import { X } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

/** Tag editor: Enter / comma / blur adds, Backspace on empty removes the last chip. */
export function ChipInput({
  label,
  value,
  onChange,
  placeholder = "Type and press Enter",
  normalize = (s: string) => s.trim().toLowerCase(),
  validate,
  hint,
}: {
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  normalize?: (s: string) => string;
  validate?: (s: string) => string | null; // returns an error message
  hint?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  function commit(raw: string) {
    const parts = raw.split(",").map(normalize).filter(Boolean);
    if (!parts.length) return setDraft("");
    const next = [...value];
    for (const p of parts) {
      const err = validate?.(p);
      if (err) return setError(err);
      if (!next.includes(p)) next.push(p);
    }
    setError(null);
    onChange(next);
    setDraft("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commit(draft);
    } else if (e.key === "Backspace" && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div>
      <label htmlFor={id} className="caps mb-2 block text-[10.5px] font-medium text-fg-subtle">
        {label}
      </label>
      <div
        className={`flex min-h-10 flex-wrap items-center gap-1.5 px-2 py-1.5 ${error ? "border border-red bg-bg" : "field-focus"}`}
      >
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full border border-line-strong py-0.5 pr-1 pl-2.5 text-[12px]">
            {v}
            <button
              type="button"
              onClick={() => onChange(value.filter((x) => x !== v))}
              aria-label={`Remove ${v}`}
              className="grid size-4 place-items-center rounded-full text-fg-subtle hover:bg-fg hover:text-bg"
            >
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => draft && commit(draft)}
          placeholder={value.length ? "" : placeholder}
          aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
          className="min-w-[8ch] flex-1 bg-transparent px-1 py-0.5 text-[13px] placeholder:text-fg-subtle focus:outline-none"
        />
      </div>
      {error ? (
        <p id={`${id}-err`} role="alert" className="mt-1.5 flex items-center gap-1.5 text-[12px] text-fg">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-red" />
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[12px] text-fg-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
