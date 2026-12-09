import { create } from "zustand";

export type Theme = "dark" | "light";

const KEY = "oppradar-theme";

function read(): Theme {
  try {
    const v = window.localStorage.getItem(KEY);
    if (v === "light" || v === "dark") return v;
  } catch {
    /* storage blocked (private mode, sandbox): fall through to the default */
  }
  return "dark";
}

/** Writes the theme to <html> (CSS variables switch on `data-theme`) and the browser chrome colour. */
function apply(theme: Theme): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#f3f3f1" : "#0a0a0a");
}

interface ThemeState {
  theme: Theme;
  setTheme: (t: Theme) => void;
  toggle: () => void;
}

const initial = typeof window === "undefined" ? "dark" : read();
apply(initial);

export const useTheme = create<ThemeState>((set, get) => ({
  theme: initial,
  setTheme: (theme) => {
    apply(theme);
    try {
      window.localStorage.setItem(KEY, theme);
    } catch {
      /* not persisted; still applied for this session */
    }
    set({ theme });
  },
  toggle: () => get().setTheme(get().theme === "dark" ? "light" : "dark"),
}));
