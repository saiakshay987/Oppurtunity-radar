import { AlertTriangle, CheckCircle2, Database, RefreshCw } from "lucide-react";
import { useSources } from "@/api/client";
import type { SourceStatus } from "@/api/types";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/States";
import { fullDate, relative, titleCase } from "@/lib/format";
import { startRefresh } from "@/lib/refresh";
import { TYPE_STYLE } from "@/lib/meta";
import { useUi } from "@/store/ui";

type Health = "ok" | "error" | "never" | "disabled";

function healthOf(s: SourceStatus): Health {
  if (!s.enabled) return "disabled";
  if (s.last_error) return "error";
  if (!s.last_run) return "never";
  return "ok";
}

const DOT: Record<Health, { cls: string; label: string }> = {
  ok: { cls: "bg-deadline-ok shadow-[0_0_8px_rgb(34_197_94/0.7)]", label: "Healthy" },
  error: { cls: "bg-deadline-urgent shadow-[0_0_8px_rgb(244_63_94/0.7)]", label: "Last run failed" },
  never: { cls: "bg-deadline-soon", label: "Never run" },
  disabled: { cls: "bg-deadline-rolling", label: "Disabled" },
};

function TypePill({ type }: { type: SourceStatus["type"] }) {
  if (type === "mixed")
    return <span className="rounded-full border border-line bg-white/5 px-2 py-0.5 text-[11px] text-fg-muted">Mixed</span>;
  const s = TYPE_STYLE[type];
  return <span className={`rounded-full border px-2 py-0.5 text-[11px] capitalize ${s.text} ${s.bg} ${s.border}`}>{type}</span>;
}

/** Boards/endpoints that failed while the collector as a whole succeeded. */
function PartialErrors({ errors }: { errors: Record<string, string> }) {
  const entries = Object.entries(errors ?? {});
  if (!entries.length) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="inline-flex cursor-pointer items-center gap-1 text-deadline-soon select-none">
        <AlertTriangle className="size-3" aria-hidden />
        {entries.length} {entries.length === 1 ? "board" : "boards"} failed
      </summary>
      <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-fg-muted">
        {entries.map(([k, v]) => (
          <li key={k} title={v}>
            <span className="tabular text-fg">{k}</span> - {v}
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function SourcesPage() {
  const q = useSources();
  const busy = useUi((s) => !!s.runId || s.refreshStarting);
  const items = q.data?.items ?? [];
  const failing = items.filter((s) => healthOf(s) === "error").length;
  const active = items.filter((s) => s.enabled).length;
  const totalItems = items.reduce((n, s) => n + s.last_count, 0);

  return (
    <div>
      <PageHeader
        title="Sources"
        subtitle="Where opportunities come from. A failing source never blocks the others."
        actions={
          <button
            onClick={() => void startRefresh()}
            disabled={busy}
            className="bg-accent-gradient inline-flex h-9 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
          >
            <RefreshCw className={`size-4 ${busy ? "animate-spin" : ""}`} aria-hidden /> Refresh all
          </button>
        }
      />

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading sources">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-14 rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={<Database className="size-8" />} title="No sources registered" body="Collectors show up here once the backend is running. Start it with scripts\dev.ps1, then reload this page." />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-3 gap-3">
            {[
              { label: "Active", value: `${active}/${items.length}`, icon: CheckCircle2, tone: "text-deadline-ok" },
              { label: "Failing", value: String(failing), icon: AlertTriangle, tone: failing ? "text-deadline-urgent" : "text-fg-subtle" },
              { label: "Items (last run)", value: String(totalItems), icon: Database, tone: "text-internship" },
            ].map(({ label, value, icon: Icon, tone }) => (
              <div key={label} className="glass rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-xs text-fg-muted">
                  {label}
                  <Icon className={`size-4 ${tone}`} aria-hidden />
                </div>
                <p className="tabular mt-1.5 text-2xl font-semibold">{value}</p>
              </div>
            ))}
          </div>

          {/* `relative` makes this the containing block for the sr-only (position:absolute) header labels;
              without it they escape the scroller and widen the whole page to ~690px on phones */}
          <div className="glass thin-scrollbar relative overflow-x-auto rounded-2xl">
            <table className="w-full min-w-[720px] text-left text-sm">
              <caption className="sr-only">Collector status</caption>
              <thead>
                <tr className="border-b border-line text-xs tracking-wide text-fg-subtle uppercase">
                  <th scope="col" className="w-10 py-3 pr-0 pl-4 font-medium">
                    <span className="sr-only">Status</span>
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">Source</th>
                  <th scope="col" className="px-3 py-3 font-medium">Type</th>
                  <th scope="col" className="px-3 py-3 font-medium">Last run</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">Items</th>
                  <th scope="col" className="px-3 py-3 font-medium">Last error</th>
                  <th scope="col" className="w-12 py-3 pr-4 pl-0 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {items.map((s) => {
                  const h = healthOf(s);
                  return (
                    <tr key={s.key} className={s.enabled ? "" : "opacity-75"}>
                      <td className="py-3 pr-0 pl-4">
                        <span className={`block size-2.5 rounded-full ${DOT[h].cls}`} role="img" aria-label={DOT[h].label} title={DOT[h].label} />
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium">{s.name}</div>
                        <div className="tabular text-xs text-fg-subtle">{s.key}</div>
                      </td>
                      <td className="px-3 py-3">
                        <TypePill type={s.type} />
                      </td>
                      <td className="px-3 py-3 text-fg-muted">
                        {s.last_run ? (
                          <time dateTime={s.last_run} title={fullDate(s.last_run)}>
                            {relative(s.last_run)}
                          </time>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="tabular px-3 py-3 text-right">{s.last_count}</td>
                      <td className="max-w-[280px] px-3 py-3">
                        {s.last_error ? (
                          <span className="line-clamp-2 text-xs text-deadline-urgent" title={s.last_error}>
                            {s.last_error}
                          </span>
                        ) : (
                          <span className="text-fg-subtle">{s.enabled ? "None" : titleCase("disabled")}</span>
                        )}
                        <PartialErrors errors={s.partial_errors} />
                      </td>
                      <td className="py-3 pr-4 pl-0">
                        <button
                          onClick={() => void startRefresh([s.key])}
                          disabled={busy || !s.enabled}
                          aria-label={`Refresh ${s.name}`}
                          title={`Refresh ${s.name} only`}
                          className="grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-white/8 hover:text-fg disabled:opacity-40"
                        >
                          <RefreshCw className="size-4" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
