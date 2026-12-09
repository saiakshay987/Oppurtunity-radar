import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { Bookmark, BookmarkCheck, ExternalLink, MapPin, Sparkles, Wallet, Wifi } from "lucide-react";
import { memo, type PointerEvent } from "react";
import type { OpportunityWithMatch } from "@/api/types";
import { useDrawerId } from "@/hooks/useDrawerId";
import { useStatusActions } from "@/hooks/useStatusActions";
import { TYPE_STYLE } from "@/lib/meta";
import { primaryContact } from "./contact";
import { ContactIcon } from "./ContactIcon";
import { DeadlineBadge } from "./ui/DeadlineBadge";
import { MatchRing } from "./ui/MatchRing";
import { OrgLogo } from "./ui/OrgLogo";
import { StatusSelect } from "./ui/StatusSelect";
import { TypeChip } from "./ui/TypeChip";

interface Props {
  item: OpportunityWithMatch;
  /** Animate position changes (Feed grid). */
  layout?: boolean;
  className?: string;
}

const MAX_TILT = 5; // degrees

function OpportunityCardImpl({ item, layout = false, className = "" }: Props) {
  const reduce = useReducedMotion();
  const { open } = useDrawerId();
  const { setStatus } = useStatusActions();
  const contact = primaryContact(item);
  const saved = item.state.status === "saved";
  const typeStyle = TYPE_STYLE[item.type];

  // --- 3D tilt (mouse only, off with reduced motion)
  const rx = useSpring(useMotionValue(0), { stiffness: 220, damping: 22 });
  const ry = useSpring(useMotionValue(0), { stiffness: 220, damping: 22 });
  const gx = useMotionValue(50);
  const gy = useMotionValue(0);
  const glare = useMotionTemplate`radial-gradient(260px circle at ${gx}% ${gy}%, rgb(255 255 255 / 0.07), transparent 65%)`;

  function onMove(e: PointerEvent<HTMLDivElement>) {
    if (reduce || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    ry.set((px - 0.5) * 2 * MAX_TILT);
    rx.set((0.5 - py) * 2 * MAX_TILT);
    gx.set(px * 100);
    gy.set(py * 100);
  }
  function onLeave() {
    rx.set(0);
    ry.set(0);
    gx.set(50);
    gy.set(0);
  }

  const reasons = item.match.reasons.slice(0, 2);
  const dimmed = item.state.status === "rejected" || item.state.status === "hidden";

  return (
    <motion.div
      layout={layout ? "position" : false}
      initial={layout && !reduce ? { opacity: 0, y: 12 } : false}
      animate={{ opacity: 1, y: 0 }}
      exit={layout && !reduce ? { opacity: 0, scale: 0.96 } : undefined}
      transition={{ duration: 0.25 }}
      style={{ perspective: 900 }}
      className={`h-full ${className}`}
    >
      <motion.article
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        style={reduce ? undefined : { rotateX: rx, rotateY: ry }}
        whileHover={reduce ? undefined : { y: -2 }}
        aria-label={`${item.title} at ${item.org}`}
        className={`glass group relative flex h-full min-h-[292px] flex-col gap-3 overflow-hidden rounded-[var(--radius-card)] p-4 transition-colors hover:border-line-strong hover:shadow-glow focus-within:border-line-strong ${dimmed ? "opacity-80 saturate-[.35]" : ""}`}
      >
        {/* cursor glare */}
        {!reduce && <motion.div aria-hidden style={{ background: glare }} className="pointer-events-none absolute inset-0" />}
        {/* type colour hairline */}
        <span aria-hidden className={`absolute inset-x-0 top-0 h-px ${typeStyle.dot} opacity-60`} />

        <header className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <OrgLogo org={item.org} src={item.org_logo} />
            <TypeChip type={item.type} />
          </div>
          <MatchRing score={item.match.score} />
        </header>

        <div className="min-w-0">
          <h3 className="line-clamp-2 text-[15px] leading-snug font-semibold">
            {/* stretched button: whole card opens the drawer, but real buttons below stay independent */}
            <button
              type="button"
              onClick={() => open(item.id)}
              className="text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-offset-[-2px]"
            >
              {item.title}
            </button>
          </h3>
          <p className="mt-0.5 truncate text-sm text-fg-muted">{item.org}</p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-fg-muted">
          {item.is_remote && (
            <span className="inline-flex items-center gap-1 rounded-md bg-deadline-ok/10 px-1.5 py-0.5 font-medium text-deadline-ok">
              <Wifi className="size-3" aria-hidden /> Remote
            </span>
          )}
          {item.location && !(item.is_remote && item.location.toLowerCase() === "remote") && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{item.location}</span>
            </span>
          )}
          {item.compensation && (
            <span className="inline-flex items-center gap-1 text-fg">
              <Wallet className="size-3 shrink-0 text-fg-muted" aria-hidden />
              <span className="tabular truncate">{item.compensation}</span>
            </span>
          )}
        </div>

        <ul className="min-h-[2.5rem] space-y-1 text-xs text-fg-muted">
          {reasons.map((r) => (
            <li key={r} className="flex items-start gap-1.5">
              <Sparkles className="mt-0.5 size-3 shrink-0 text-hackathon" aria-hidden />
              <span className="line-clamp-1">{r}</span>
            </li>
          ))}
        </ul>

        <div className="mt-auto flex items-center justify-between gap-2">
          <DeadlineBadge deadline={item.deadline} source={item.deadline_source} />
          <StatusSelect
            value={item.state.status}
            onChange={(s) => setStatus(item, s)}
            label={item.title}
            className="relative z-10"
          />
        </div>

        <div className="relative z-10 flex items-center gap-2">
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-accent-gradient inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white shadow-[0_6px_20px_-8px_rgb(139_92_246/0.8)] transition-[filter,transform] hover:brightness-110 active:scale-[0.98]"
          >
            Apply <ExternalLink className="size-3.5" aria-hidden />
            <span className="sr-only">(opens in a new tab) for {item.title}</span>
          </a>
          {contact && (
            <a
              href={contact.href}
              {...(contact.kind === "email" ? {} : { target: "_blank", rel: "noopener noreferrer" })}
              title={`Contact via ${contact.kind}: ${contact.label}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-white/4 px-3 text-sm font-medium text-fg transition-colors hover:bg-white/10 active:bg-white/14"
            >
              <ContactIcon kind={contact.kind} />
              Contact
              <span className="sr-only"> {item.org} via {contact.kind}</span>
            </a>
          )}
          <button
            type="button"
            aria-pressed={saved}
            aria-label={saved ? `Unsave ${item.title}` : `Save ${item.title}`}
            title={saved ? "Saved - click to unsave" : "Save"}
            onClick={() => setStatus(item, saved ? "new" : "saved", { silent: false })}
            className={`grid size-9 shrink-0 place-items-center rounded-lg border transition-[background-color,color,transform] active:scale-95 ${saved ? "border-hackathon/40 bg-hackathon/15 text-hackathon" : "border-line-strong bg-white/4 text-fg-muted hover:bg-white/10 hover:text-fg"}`}
          >
            {saved ? <BookmarkCheck className="size-4" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}
          </button>
        </div>
      </motion.article>
    </motion.div>
  );
}

export const OpportunityCard = memo(OpportunityCardImpl);
