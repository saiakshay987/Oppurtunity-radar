import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource-variable/doto/wght.css"; // dot-matrix display font (self-hosted, font-display: swap)
import "@fontsource/space-mono/latin-400.css"; // body / UI
import "@fontsource/space-mono/latin-700.css";
import "@fontsource/space-mono/latin-ext-400.css"; // only fetched when a glyph such as ₹ needs it (unicode-range)
import "@fontsource/space-mono/latin-ext-700.css";
import App from "./App";
import { ThemedToaster } from "./components/ThemedToaster";
import { queryClient } from "./lib/queryClient";
import "./store/theme"; // applies the saved theme before first render
import "./styles/index.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <ThemedToaster />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
