import { lazy } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { EmptyState } from "@/components/ui/States";

const HomePage = lazy(() => import("@/pages/HomePage"));
const FeedPage = lazy(() => import("@/pages/FeedPage"));
const TrackerPage = lazy(() => import("@/pages/TrackerPage"));
const TimelinePage = lazy(() => import("@/pages/TimelinePage"));
const ProfilePage = lazy(() => import("@/pages/ProfilePage"));
const SourcesPage = lazy(() => import("@/pages/SourcesPage"));

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="feed" element={<FeedPage />} />
        <Route path="tracker" element={<TrackerPage />} />
        <Route path="timeline" element={<TimelinePage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="sources" element={<SourcesPage />} />
        <Route
          path="*"
          element={
            <EmptyState
              title="Page not found"
              body="That page doesn't exist — it may have moved. Head back to mission control."
              action={
                <Link
                  to="/"
                  className="bg-accent-gradient inline-flex h-9 items-center rounded-lg px-4 text-sm font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98]"
                >
                  Back to dashboard
                </Link>
              }
            />
          }
        />
      </Route>
    </Routes>
  );
}
