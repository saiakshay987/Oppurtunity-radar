import { useTheme } from "@/store/theme";

/** Dark / white theme switch. A half-filled disc reads as "contrast" in both themes. */
export function ThemeToggle() {
  const theme = useTheme((s) => s.theme);
  const toggle = useTheme((s) => s.toggle);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" onClick={toggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`} className="btn px-2.5">
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden focusable="false">
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 1.5a6.5 6.5 0 0 1 0 13Z" fill="currentColor" />
      </svg>
      {/* shows the theme you will get, so the visible text is inside the accessible name ("Switch to light theme") */}
      <span className="hidden lg:inline">{next === "dark" ? "Dark" : "Light"}</span>
    </button>
  );
}
