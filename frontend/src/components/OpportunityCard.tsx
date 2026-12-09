import { motion, useReducedMotion } from "framer-motion";
import { Bookmark, BookmarkCheck, ExternalLink, MapPin, Wallet, Wifi } from "lucide-react";
import { memo } from "react";
import type { OpportunityWithMatch } from "@/api/types";
import { useDrawerId } from "@/hooks/useDrawerId";
import { useStatusActions } from "@/hooks/useStatusActions";
import { STEP } from "@/lib/motion";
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

/** Opportunity card: black fill, 1px border, glyph chip + countdown on top, mono content, bordered square actions.
 *  Hover inverts the whole card (the `flip` class swaps the colour tokens inside it). */
function OpportunityCardImpl({ item, layout = false, className = "" }: Props) {
  const reduce = useReducedMotion();
  const { open } = useDrawerId();
  const { setStatus } = useStatusActions();
  const contact = primaryContact(item);
  const saved = item.state.status === "saved";

  const reasons = item.match.reasons.slice(0, 2);
  const dimmed = item.state.status === "rejected" || item.state.status === "hidden";

  return (
    <motion.div
      layout={layout ? "position" : false}
      initial={layout && !reduce ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      exit={layout && !reduce ? { opacity: 0 } : undefined}
      transition={STEP}
      className={`h-full ${className}`}
    >
      <article
        aria-label={`${item.title} at ${item.org}`}
        className={`flip group relative flex h-full min-h-[292px] flex-col gap-3 overflow-hidden border bg-bg p-4 text-fg focus-within:border-fg hover:border-fg ${dimmed ? "border-dashed border-line-strong" : "border-line"}`}
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <TypeChip type={item.type} />
          <DeadlineBadge deadline={item.deadline} source={item.deadline_source} tipAlign="right" />
        </header>

        <div className="flex items-start gap-3">
          <OrgLogo org={item.org} src={item.org_logo} />
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-[14px] leading-snug font-medium">
              {/* stretched button: whole card opens the drawer, but real buttons below stay independent */}
              <button
                type="button"
                onClick={() => open(item.id)}
                className="text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-offset-[-2px]"
              >
                {item.title}
              </button>
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-fg-muted">{item.org}</p>
          </div>
          <MatchRing score={item.match.score} />
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-fg-muted">
          {item.is_remote && (
            <span className="caps inline-flex items-center gap-1 border border-current px-1.5 py-0.5 text-[10px] font-medium text-fg">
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

        <ul className="min-h-[2.5rem] space-y-1 text-[12px] text-fg-muted">
          {reasons.map((r) => (
            <li key={r} className="flex items-start gap-2">
              <span aria-hidden className="mt-[7px] size-1 shrink-0 bg-fg" />
              <span className="line-clamp-1">{r}</span>
            </li>
          ))}
        </ul>

        <div className="mt-auto flex items-center justify-between gap-2">
          <StatusSelect value={item.state.status} onChange={(s) => setStatus(item, s)} label={item.title} className="relative z-10" />
          <span className="caps truncate text-[10px] text-fg-subtle">{item.source}</span>
        </div>

        <div className="relative z-10 flex items-center gap-2">
          <a href={item.url} target="_blank" rel="noopener noreferrer" className="btn-solid h-9 flex-1">
            Apply <ExternalLink className="size-3.5" aria-hidden />
            <span className="sr-only">(opens in a new tab) for {item.title}</span>
          </a>
          {contact && (
            <a
              href={contact.href}
              {...(contact.kind === "email" ? {} : { target: "_blank", rel: "noopener noreferrer" })}
              title={`Contact via ${contact.kind}: ${contact.label}`}
              className="btn h-9"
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
            className="btn tog size-9 shrink-0 px-0"
          >
            {saved ? <BookmarkCheck className="size-4" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}
          </button>
        </div>
      </article>
    </motion.div>
  );
}

export const OpportunityCard = memo(OpportunityCardImpl);
