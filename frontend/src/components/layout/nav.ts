import { CalendarDays, Database, KanbanSquare, LayoutDashboard, Rss, User, type LucideIcon } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  keywords: string;
}

export const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true, keywords: "home galaxy overview" },
  { to: "/feed", label: "Feed", icon: Rss, keywords: "opportunities list browse filter" },
  { to: "/tracker", label: "Tracker", icon: KanbanSquare, keywords: "kanban applications board" },
  { to: "/timeline", label: "Timeline", icon: CalendarDays, keywords: "calendar deadlines" },
  { to: "/profile", label: "Profile", icon: User, keywords: "resume github preferences skills" },
  { to: "/sources", label: "Sources", icon: Database, keywords: "collectors status" },
];
