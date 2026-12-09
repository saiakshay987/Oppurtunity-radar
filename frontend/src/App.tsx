import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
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
        <Route path="*" element={<EmptyState title="Page not found" body="That route doesn't exist. Use the rail to get back on course." />} />
      </Route>
    </Routes>
  );
}
