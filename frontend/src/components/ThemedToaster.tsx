import { Toaster } from "sonner";
import { useTheme } from "@/store/theme";

/** sonner toasts in the app palette (colours come from CSS variables in styles/index.css, so they follow the theme). */
export function ThemedToaster() {
  const theme = useTheme((s) => s.theme);
  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      offset={20}
      mobileOffset={{ bottom: 76, left: 12, right: 12 }}
      toastOptions={{ classNames: { toast: "!rounded-none !border !shadow-none", error: "!border-red" } }}
    />
  );
}
