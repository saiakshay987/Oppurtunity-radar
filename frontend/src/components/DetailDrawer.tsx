import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CalendarPlus, ExternalLink, EyeOff, MapPin, Sparkles, Wallet, Wifi, X, XCircle } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { toast } from "sonner";
import { useOpportunity } from "@/api/client";
import type { OpportunityWithMatch } from "@/api/types";
import { useDrawerId } from "@/hooks/useDrawerId";
import { useStatusActions } from "@/hooks/useStatusActions";
import { fullDate } from "@/lib/format";
import { buildIcs, downloadText, slugify } from "@/lib/ics";
import { STATUS_LABEL } from "@/lib/meta";
import { useUi } from "@/store/ui";
import { contactLinks } from "./contact";
import { ContactIcon } from "./ContactIcon";
import { NotesField } from "./NotesField";
import { StatusStepper } from "./StatusStepper";
import { DeadlineBadge } from "./ui/DeadlineBadge";
import { MatchRing } from "./ui/MatchRing";
import { OrgLogo } from "./ui/OrgLogo";
import { ErrorState } from "./ui/States";
import { TypeChip } from "./ui/TypeChip";

const FOCUSABLE = 'a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex="-1"])';

export function DetailDrawer() {
  const { id, close } = useDrawerId();
  const reduce = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  // remember what had focus, restore on close
  useEffect(() => {
    if (!id) return;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const t = setTimeout(() => panelRef.current?.focus(), 30);
    return () => {
      clearTimeout(t);
      returnTo.current?.focus?.();
    };
  }, [id === null]); // eslint-disable-line react-hooks/exhaustive-deps -- only on open/close, not on item switches

  // Esc closes (unless the command palette is open), Tab is trapped inside the panel
  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useUi.getState().paletteOpen) {
        e.stopPropagation();
        close();
      }
      if (e.key === "Tab" && panelRef.current) {
        const nodes = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
        if (!nodes.length) return;
        const first = nodes[0] as HTMLElement;
        const last = nodes[nodes.length - 1] as HTMLElement;
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === panelRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [id, close]);

  return (
    <AnimatePresence>
      {id && (
        <div className="fixed inset-0 z-50" key="drawer">
          <motion.div
            className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
            aria-hidden
          />
          <motion.aside
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Opportunity details"
            className="glass-strong absolute inset-y-0 right-0 flex w-full flex-col shadow-2xl outline-none sm:w-[540px] sm:rounded-l-3xl"
            initial={reduce ? { opacity: 0 } : { x: "100%" }}
            animate={reduce ? { opacity: 1 } : { x: 0 }}
            exit={reduce ? { opacity: 0 } : { x: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
          >
            <DrawerBody id={id} onClose={close} />
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

function DrawerBody({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, isError, error, refetch } = useOpportunity(id);

  return (
    <>
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <span className="text-xs font-medium tracking-wide text-fg-subtle uppercase">Opportunity</span>
        <button
          onClick={onClose}
          aria-label="Close details (Esc)"
          className="grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-white/8 hover:text-fg"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="thin-scrollbar flex-1 overflow-y-auto overscroll-contain">
        {data ? (
          <DrawerContent key={data.id} item={data} />
        ) : isError ? (
          <div className="p-5">
            <ErrorState error={error} onRetry={() => void refetch()} title="Couldn't load this opportunity" />
          </div>
        ) : (
          <DrawerSkeleton />
        )}
      </div>
    </>
  );
}

function DrawerSkeleton() {
  return (
    <div className="space-y-4 p-5" aria-busy="true" aria-label="Loading">
      <div className="flex gap-3">
        <div className="skeleton size-14 rounded-2xl" />
        <div className="flex-1 space-y-2">
          <div className="skeleton h-5 w-3/4 rounded" />
          <div className="skeleton h-4 w-1/2 rounded" />
        </div>
      </div>
      <div className="skeleton h-24 rounded-xl" />
      <div className="skeleton h-40 rounded-xl" />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="px-5 py-4">
      <h3 className="mb-2.5 text-xs font-medium tracking-wide text-fg-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="text-right text-fg">{children}</dd>
    </div>
  );
}

function DrawerContent({ item }: { item: OpportunityWithMatch }) {
  const { setStatus } = useStatusActions();
  const links = contactLinks(item);
  const c = item.contact;
  const hasContact = links.length > 0 || !!c?.person;

  function addToCalendar() {
    downloadText(`oppradar-${slugify(item.title)}.ics`, buildIcs([item]));
    toast.success("Calendar file downloaded", { description: "Open it to add the deadline, with a reminder the day before." });
  }

  return (
    <div className="divide-y divide-line">
      {/* header */}
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-start gap-3.5">
          <OrgLogo org={item.org} src={item.org_logo} size="lg" />
          <div className="min-w-0 flex-1">
            <TypeChip type={item.type} />
            <h2 className="mt-1.5 text-lg leading-snug font-semibold">{item.title}</h2>
            <p className="text-sm text-fg-muted">{item.org}</p>
          </div>
          <MatchRing score={item.match.score} size={56} stroke={5} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-fg-muted">
          {item.is_remote && (
            <span className="inline-flex items-center gap-1 rounded-md bg-deadline-ok/10 px-1.5 py-0.5 font-medium text-deadline-ok">
              <Wifi className="size-3" aria-hidden /> Remote
            </span>
          )}
          {item.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3" aria-hidden /> {item.location}
            </span>
          )}
          {item.compensation && (
            <span className="tabular inline-flex items-center gap-1 text-fg">
              <Wallet className="size-3 text-fg-muted" aria-hidden /> {item.compensation}
            </span>
          )}
          <DeadlineBadge deadline={item.deadline} source={item.deadline_source} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-accent-gradient inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-[0_8px_24px_-8px_rgb(139_92_246/0.8)] hover:brightness-110"
          >
            Apply now <ExternalLink className="size-4" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          <button
            onClick={addToCalendar}
            disabled={!item.deadline}
            title={item.deadline ? "Download .ics with a 1-day reminder" : "No deadline to add"}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-line-strong bg-white/4 px-3.5 text-sm font-medium hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-white/4"
          >
            <CalendarPlus className="size-4" aria-hidden /> Add to calendar
          </button>
        </div>
      </div>

      {/* status */}
      <Section title="Status">
        <StatusStepper value={item.state.status} onChange={(s) => setStatus(item, s)} />
        <div className="mt-4 flex items-center gap-2">
          <button
            onClick={() => setStatus(item, "rejected")}
            aria-pressed={item.state.status === "rejected"}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${item.state.status === "rejected" ? "border-deadline-urgent/40 bg-deadline-urgent/15 text-deadline-urgent" : "border-line text-fg-muted hover:bg-white/6"}`}
          >
            <XCircle className="size-3.5" aria-hidden /> Rejected
          </button>
          <button
            onClick={() => setStatus(item, item.state.status === "hidden" ? "new" : "hidden")}
            aria-pressed={item.state.status === "hidden"}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${item.state.status === "hidden" ? "border-line-strong bg-white/10 text-fg" : "border-line text-fg-muted hover:bg-white/6"}`}
          >
            <EyeOff className="size-3.5" aria-hidden /> {item.state.status === "hidden" ? "Unhide" : "Hide"}
          </button>
          <span className="ml-auto text-[11px] text-fg-subtle">Now: {STATUS_LABEL[item.state.status]}</span>
        </div>
      </Section>

      {/* match */}
      <Section title="Why it matches">
        {item.match.llm_summary && (
          <p className="mb-3 rounded-xl border border-hackathon/25 bg-hackathon/8 p-3 text-sm text-fg">{item.match.llm_summary}</p>
        )}
        {item.match.reasons.length ? (
          <ul className="space-y-1.5 text-sm">
            {item.match.reasons.map((r) => (
              <li key={r} className="flex items-start gap-2">
                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-hackathon" aria-hidden />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">No specific reasons yet — upload your resume to improve matching.</p>
        )}
        {item.match.missing_skills.length > 0 && (
          <div className="mt-3.5">
            <p className="mb-1.5 text-xs text-fg-muted">Skills to brush up on</p>
            <ul className="flex flex-wrap gap-1.5">
              {item.match.missing_skills.map((s) => (
                <li
                  key={s}
                  className="rounded-full border border-deadline-soon/30 bg-deadline-soon/10 px-2.5 py-0.5 text-xs text-deadline-soon"
                >
                  {s}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      {/* key facts */}
      <Section title="Details">
        <dl className="divide-y divide-line/60">
          {item.eligibility && <Row label="Eligibility">{item.eligibility}</Row>}
          <Row label="Deadline">
            {item.deadline ? (
              <span className="tabular">
                {fullDate(item.deadline)}
                {item.deadline_source === "inferred" && <span className="ml-1.5 text-xs text-deadline-soon">(estimated)</span>}
              </span>
            ) : (
              "Rolling"
            )}
          </Row>
          {item.starts_at && <Row label="Starts"><span className="tabular">{fullDate(item.starts_at)}</span></Row>}
          {item.ends_at && <Row label="Ends"><span className="tabular">{fullDate(item.ends_at)}</span></Row>}
          {item.posted_at && <Row label="Posted"><span className="tabular">{fullDate(item.posted_at)}</span></Row>}
          <Row label="Source"><span className="capitalize">{item.source}</span></Row>
          {item.countries.length > 0 && <Row label="Countries">{item.countries.join(", ")}</Row>}
        </dl>
        {item.tags.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags">
            {item.tags.map((t) => (
              <li key={t} className="rounded-full border border-line bg-white/4 px-2.5 py-0.5 text-xs text-fg-muted">
                {t}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* description */}
      {item.description && (
        <Section title="Description">
          <p className="text-sm leading-relaxed whitespace-pre-line text-fg/90">{item.description}</p>
        </Section>
      )}

      {/* contact */}
      <Section title="Contact">
        {hasContact ? (
          <div className="space-y-2">
            {c?.person && <p className="text-sm text-fg">{c.person}</p>}
            <ul className="space-y-1.5">
              {links.map((l) => (
                <li key={l.kind}>
                  <a
                    href={l.href}
                    {...(l.kind === "email" ? {} : { target: "_blank", rel: "noopener noreferrer" })}
                    className="inline-flex items-center gap-2 rounded-lg border border-line bg-white/3 px-3 py-1.5 text-sm text-fg hover:bg-white/8"
                  >
                    <ContactIcon kind={l.kind} />
                    <span className="max-w-[300px] truncate">{l.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-fg-muted">No contact details were published for this one.</p>
        )}
      </Section>

      {/* notes */}
      <section className="px-5 py-4 pb-8">
        <NotesField id={item.id} initial={item.state.notes} />
      </section>
    </div>
  );
}
