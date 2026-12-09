import { NavLink } from "react-router-dom";
import { Wordmark } from "../Wordmark";
import { NAV } from "./nav";

/** Desktop: fixed left icon rail. Mobile: bottom tab bar (same links). The active item carries the red dot. */
export function Rail() {
  return (
    <>
      {/* desktop rail */}
      <nav aria-label="Primary" className="fixed inset-y-0 left-0 z-40 hidden w-16 flex-col items-center gap-2 border-r border-line bg-bg py-4 md:flex">
        <NavLink to="/" aria-label="OppRadar" className="mb-5 flex flex-col items-center py-1 text-[15px] hover:opacity-70">
          <Wordmark vertical />
        </NavLink>
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            aria-label={label}
            className={({ isActive }) =>
              `group relative grid size-11 place-items-center border ${isActive ? "border-fg text-fg" : "border-transparent text-fg-subtle hover:border-fg hover:bg-fg hover:text-bg"}`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-red" />}
                <Icon className="size-5" aria-hidden />
                <span
                  role="tooltip"
                  className="panel-2 caps pointer-events-none absolute left-full z-50 ml-3 hidden border-line-strong! px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-fg group-hover:block group-focus-visible:block"
                >
                  {label}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* mobile tab bar */}
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `relative flex flex-1 flex-col items-center gap-1 py-2 text-[9.5px] font-medium tracking-[0.04em] uppercase ${isActive ? "text-fg" : "text-fg-subtle"}`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <span aria-hidden className="absolute top-1.5 right-[calc(50%-18px)] size-1.5 rounded-full bg-red" />}
                <Icon className="size-5" aria-hidden />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
