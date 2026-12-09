import { AlertTriangle, CheckCircle2, Database, RefreshCw } from "lucide-react";
import { useSources } from "@/api/client";
import type { SourceStatus } from "@/api/types";
import { DotSpinner } from "@/components/ui/DotSpinner";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/States";
import { TypeGlyph } from "@/components/ui/TypeGlyph";
import { fullDate, relative, titleCase } from "@/lib/format";
import { startRefresh } from "@/lib/refresh";
import { useUi } from "@/store/ui";

type Health = "ok" | "error" | "never" | "disabled";

function healthOf(s: SourceStatus): Health {
  if (!s.enabled) return "disabled";
  if (s.last_error) return "error";
  if (!s.last_run) return "never";
  return "ok";
}

// filled / hollow dots (the label is also exposed as text): healthy = filled white, failed = filled red,
// never run = hollow, disabled = hollow + dotted
const DOT: Record<Health, { cls: string; label: string }> = {
  ok: { cls: "bg-fg", label: "Healthy" },
  error: { cls: "bg-red", label: "Last run failed" },
  never: { cls: "border border-fg", label: "Never run" },
  disabled: { cls: "border border-dotted border-fg-subtle", label: "Disabled" },
};

function TypePill({ type }: { type: SourceStatus["type"] }) {
  if (type === "mixed")
    return <span className="caps inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2 py-0.5 text-[10px] text-fg-muted">Mixed</span>;
  return (
    <span className="caps inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2 py-0.5 text-[10px] text-fg">
      <TypeGlyph type={type} className="size-2" />
      {type}
    </span>
  );
}

/** Boards/endpoints that failed while the collector as a whole succeeded. */
function PartialErrors({ errors }: { errors: Record<string, string> }) {
  const entries = Object.entries(errors ?? {});
  if (!entries.length) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="inline-flex cursor-pointer items-center gap-1 text-fg select-none">
        <AlertTriangle className="size-3" aria-hidden />
        {entries.length} {entries.length === 1 ? "board" : "boards"} failed
      </summary>
      <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-[12px] text-fg-muted">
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
            className="btn-solid px-4"
          >
            {busy ? <DotSpinner /> : <RefreshCw className="size-3.5" aria-hidden />} Refresh all
          </button>
        }
      />

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading sources">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-14" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState art="database" title="No sources registered" body="Collectors show up here once the backend is running. Start it with scripts\dev.ps1, then reload this page." />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
            {[
              { label: "Active", value: `${active}/${items.length}`, icon: CheckCircle2 },
              { label: "Failing", value: String(failing), icon: AlertTriangle },
              { label: "Items (last run)", value: String(totalItems), icon: Database },
            ].map(({ label, value, icon: Icon }) => (
              <div key={label} className={`panel p-3.5 ${label === "Failing" && failing ? "border-red!" : ""}`}>
                <div className="caps flex items-center justify-between gap-2 text-[10px] font-medium text-fg-muted">
                  {label}
                  <Icon className="hidden size-4 shrink-0 sm:block" aria-hidden />
                </div>
                <p className="dm mt-2 text-[30px] sm:text-[36px]">{value}</p>
              </div>
            ))}
          </div>

          {/* `relative` makes this the containing block for the sr-only (position:absolute) header labels;
              without it they escape the scroller and widen the whole page to ~690px on phones */}
          <div className="panel thin-scrollbar relative overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[13px]">
              <caption className="sr-only">Collector status</caption>
              <thead>
                <tr className="caps border-b border-dotted border-line-strong text-[10.5px] text-fg-subtle">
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
              <tbody className="divide-y divide-dotted divide-line-strong">
                {items.map((s) => {
                  const h = healthOf(s);
                  return (
                    <tr key={s.key} className={s.enabled ? "" : "opacity-75"}>
                      <td className="py-3 pr-0 pl-4">
                        <span className={`block size-2.5 rounded-full ${DOT[h].cls}`} role="img" aria-label={DOT[h].label} title={DOT[h].label} />
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium">{s.name}</div>
                        <div className="tabular text-[12px] text-fg-subtle">{s.key}</div>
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
                          <span className="flex items-start gap-1.5 text-[12px] text-fg" title={s.last_error}>
                            <span aria-hidden className="mt-[5px] size-1.5 shrink-0 rounded-full bg-red" />
                            <span className="line-clamp-2">{s.last_error}</span>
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
                          className="btn size-8 px-0"
                        >
                          <RefreshCw className="size-3.5" aria-hidden />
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
