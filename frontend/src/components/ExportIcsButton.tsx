import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, USE_MOCKS } from "@/api/client";
import { buildIcs, downloadText } from "@/lib/ics";

/** Export deadlines of saved/applied items. Real mode hits GET /export/calendar.ics; mock mode builds it locally. */
export function ExportIcsButton() {
  const [busy, setBusy] = useState(false);

  async function onClick() {
    if (!USE_MOCKS) {
      // plain navigation: the server sends Content-Disposition: attachment
      window.location.assign(api.calendarUrl());
      return;
    }
    setBusy(true);
    try {
      const res = await api.opportunities({ status: ["saved", "applied", "oa", "interview"], limit: 200, include_expired: true });
      const withDeadline = res.items.filter((o) => o.deadline);
      if (!withDeadline.length) {
        toast.info("Nothing to export yet", { description: "Save or apply to opportunities that have a deadline." });
        return;
      }
      downloadText("oppradar.ics", buildIcs(withDeadline));
      toast.success(`Exported ${withDeadline.length} deadline${withDeadline.length > 1 ? "s" : ""}`);
    } catch {
      toast.error("Export failed", { description: "Couldn't build the calendar file. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void onClick()}
      disabled={busy}
      title="Deadlines of saved & applied items, with 1-day reminders"
      className="inline-flex h-9 items-center gap-2 rounded-xl border border-line-strong bg-white/5 px-3 text-sm font-medium hover:bg-white/10 disabled:opacity-60"
    >
      <Download className="size-4" aria-hidden /> Export .ics
    </button>
  );
}
