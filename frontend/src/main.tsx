import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import App from "./App";
import { queryClient } from "./lib/queryClient";
import "./styles/index.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <Toaster
          theme="dark"
          position="bottom-right"
          offset={20}
          mobileOffset={{ bottom: 76, left: 12, right: 12 }}
          toastOptions={{ classNames: { toast: "!border !border-line-strong !bg-surface-2/90 !backdrop-blur-xl" } }}
        />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
