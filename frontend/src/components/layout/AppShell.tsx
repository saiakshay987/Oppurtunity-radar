import { Suspense, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { DetailDrawer } from "../DetailDrawer";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { CommandPaletteHost } from "./CommandPaletteHost";
import { Rail } from "./Rail";
import { TopBar } from "./TopBar";

function PageFallback(): ReactNode {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading page">
      <div className="skeleton h-9 w-56 rounded-lg" />
      <div className="skeleton h-64 rounded-2xl" />
    </div>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  return (
    <div className="min-h-screen md:pl-16">
      <a
        href="#main"
        className="sr-only z-[70] rounded-lg bg-surface-2 px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <Rail />
      <TopBar />
      <main id="main" className="mx-auto w-full max-w-[1440px] px-3 pt-5 pb-24 sm:px-6 md:pb-10">
        {/* one boundary per page: a crash on /tracker never takes the shell down */}
        <ErrorBoundary resetKey={pathname} label={pathname === "/" ? "Dashboard" : pathname.slice(1)}>
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <DetailDrawer />
      <CommandPaletteHost />
    </div>
  );
}
