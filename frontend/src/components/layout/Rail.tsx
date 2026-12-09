import { motion } from "framer-motion";
import { NavLink } from "react-router-dom";
import { NAV } from "./nav";

/** Desktop: fixed left icon rail. Mobile: bottom tab bar (same links). */
export function Rail() {
  return (
    <>
      {/* desktop rail */}
      <nav
        aria-label="Primary"
        className="glass-strong fixed inset-y-0 left-0 z-40 hidden w-16 flex-col items-center gap-1.5 border-y-0! border-l-0! py-4 md:flex"
      >
        <NavLink to="/" aria-label="OppRadar" className="mb-4 block">
          <span className="bg-accent-gradient grid size-9 place-items-center rounded-xl text-base font-bold text-white shadow-[0_0_24px_rgb(139_92_246/0.5)]">
            O
          </span>
        </NavLink>
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            aria-label={label}
            className={({ isActive }) =>
              `group relative grid size-11 place-items-center rounded-xl transition-colors ${isActive ? "text-fg" : "text-fg-subtle hover:text-fg"}`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="rail-active"
                    className="absolute inset-0 rounded-xl border border-hackathon/30 bg-hackathon/12"
                    transition={{ type: "spring", stiffness: 500, damping: 36 }}
                  />
                )}
                <Icon className="relative size-5" aria-hidden />
                <span
                  role="tooltip"
                  className="glass-strong pointer-events-none absolute left-full ml-3 rounded-lg px-2.5 py-1 text-xs whitespace-nowrap text-fg opacity-0 transition-opacity group-focus-visible:opacity-100 group-hover:opacity-100"
                >
                  {label}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* mobile tab bar */}
      <nav
        aria-label="Primary"
        className="glass-strong fixed inset-x-0 bottom-0 z-40 flex border-x-0! border-b-0! pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${isActive ? "text-hackathon" : "text-fg-subtle"}`
            }
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
