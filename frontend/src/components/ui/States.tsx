import { AlertTriangle, Radar, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { ApiError } from "@/api/client";

export function EmptyState({
  title,
  body,
  action,
  icon,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="glass flex flex-col items-center rounded-2xl px-6 py-14 text-center">
      <div className="relative mb-5 grid size-20 place-items-center" aria-hidden>
        <span className="absolute inset-0 rounded-full border border-line" />
        <span className="absolute inset-3 rounded-full border border-line-strong" />
        <span className="absolute inset-0 rounded-full bg-accent-gradient opacity-10 blur-xl" />
        <span className="relative text-hackathon">{icon ?? <Radar className="size-8" />}</span>
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      {body && <p className="mt-1 max-w-sm text-sm text-fg-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = "Couldn't load this" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const detail = error instanceof ApiError ? error.detail : error instanceof Error ? error.message : "Unknown error";
  return (
    <div role="alert" className="glass flex flex-col items-center rounded-2xl px-6 py-12 text-center">
      <div className="mb-4 grid size-12 place-items-center rounded-full bg-deadline-urgent/15 text-deadline-urgent">
        <AlertTriangle className="size-6" aria-hidden />
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-fg-muted">{detail}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-5 inline-flex items-center gap-2 rounded-lg border border-line-strong bg-white/5 px-4 py-2 text-sm font-medium hover:bg-white/10"
        >
          <RotateCcw className="size-4" aria-hidden /> Retry
        </button>
      )}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-fg-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
