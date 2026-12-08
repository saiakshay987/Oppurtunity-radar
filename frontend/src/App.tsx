import { NavLink, Route, Routes } from "react-router-dom";
import { USE_MOCKS, useOpportunities } from "@/api/client";
import FeedPage from "@/pages/FeedPage";
import HomePage from "@/pages/HomePage";
import ProfilePage from "@/pages/ProfilePage";
import SourcesPage from "@/pages/SourcesPage";
import TimelinePage from "@/pages/TimelinePage";
import TrackerPage from "@/pages/TrackerPage";

const NAV = [
  ["/", "Home"],
  ["/feed", "Feed"],
  ["/tracker", "Tracker"],
  ["/timeline", "Timeline"],
  ["/profile", "Profile"],
  ["/sources", "Sources"],
] as const;

// Foundation shell (owner: Agent C from here on).
export default function App() {
  const { data } = useOpportunities({ limit: 1 });
  return (
    <div className="mx-auto max-w-7xl px-6 py-6">
      <header className="glass mb-6 flex items-center gap-6 rounded-2xl px-5 py-3">
        <span className="text-lg font-bold text-accent-gradient">OppRadar</span>
        <nav className="flex gap-4 text-sm">
          {NAV.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "text-fg" : "text-fg-muted hover:text-fg")}>
              {label}
            </NavLink>
          ))}
        </nav>
        <span className="ml-auto text-xs text-fg-subtle tabular" data-testid="api-total">
          {USE_MOCKS ? "mock · " : ""}
          {data ? `${data.total} opportunities` : "…"}
        </span>
      </header>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/feed" element={<FeedPage />} />
        <Route path="/tracker" element={<TrackerPage />} />
        <Route path="/timeline" element={<TimelinePage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/sources" element={<SourcesPage />} />
      </Routes>
    </div>
  );
}
