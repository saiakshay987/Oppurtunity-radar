import { RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { ApiError } from "@/api/client";
import { PixelArt, type ArtName } from "./PixelArt";

export function EmptyState({
  title,
  body,
  action,
  icon,
  art = "radar",
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  /** Optional custom illustration; defaults to the dot-matrix art chosen by `art`. */
  icon?: ReactNode;
  art?: ArtName;
}) {
  return (
    <div className="panel flex flex-col items-center border-dotted! border-line-strong! px-6 py-14 text-center">
      <div className="mb-6" aria-hidden>
        {icon ?? <PixelArt name={art} />}
      </div>
      <h3 className="dm text-xl tracking-wide uppercase sm:text-2xl">{title}</h3>
      {body && <p className="mt-3 max-w-sm text-[13px] text-fg-muted">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = "Couldn't load this" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const detail = error instanceof ApiError ? error.detail : error instanceof Error ? error.message : "Unknown error";
  return (
    <div role="alert" className="flex flex-col items-center border border-red bg-bg px-6 py-12 text-center">
      <div className="mb-5" aria-hidden>
        <PixelArt name="alert" />
      </div>
      <h3 className="flex items-center gap-2 text-sm font-medium tracking-[0.05em] uppercase">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-red" />
        {title}
      </h3>
      <p className="mt-2 max-w-md text-[13px] text-fg-muted">{detail}</p>
      {onRetry && (
        <button onClick={onRetry} className="btn mt-6">
          <RotateCcw className="size-3.5" aria-hidden /> Retry
        </button>
      )}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b border-dotted border-line-strong pb-5">
      <div className="min-w-0">
        <h1 className="dm text-[34px] tracking-wide uppercase sm:text-[44px]">{title}</h1>
        {subtitle && <p className="mt-2.5 text-[13px] text-fg-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
