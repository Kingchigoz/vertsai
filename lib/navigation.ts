import {
  BookOpen,
  CalendarDays,
  Compass,
  LayoutGrid,
  LineChart,
  MessagesSquare,
  Settings,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Shown in the section's empty state so every route explains itself. */
  summary: string;
}

/**
 * The eight product sections, per the Vertsai roadmap.
 * Single source of truth: the sidebar, the mobile drawer and the section
 * placeholder pages all read from here.
 */
export const APP_NAV: NavItem[] = [
  {
    label: "Home",
    href: "/app",
    icon: LayoutGrid,
    summary:
      "Your daily starting point: current development focus, today's intention, and what your recent trading is showing.",
  },
  {
    label: "Trades",
    href: "/app/trades",
    icon: LineChart,
    summary:
      "Manual entry and flexible CSV import, screenshots, setup links, execution quality, post-trade reflection, and missed trades.",
  },
  {
    label: "Playbook",
    href: "/app/playbook",
    icon: BookOpen,
    summary:
      "Your setups in your own words — rules, ideal entry, invalidation, risk, timing, and both A+ and tricky examples.",
  },
  {
    label: "Insights",
    href: "/app/insights",
    icon: Sparkles,
    summary:
      "Recurring behaviour drawn from enough of your own history to be a pattern rather than a story, always shown with its evidence.",
  },
  {
    label: "Development",
    href: "/app/development",
    icon: Compass,
    summary:
      "One deliberate focus at a time — the evidence behind it, whether it resonates beyond trading, and whether it is actually changing.",
  },
  {
    label: "AI Coach",
    href: "/app/ai-coach",
    icon: MessagesSquare,
    summary:
      "Conversational access to your trades, reflections and playbook. Grounded in your history, and correctable when it is wrong.",
  },
  {
    label: "Calendar",
    href: "/app/calendar",
    icon: CalendarDays,
    summary:
      "Your trading days over time — execution, discipline and reflection, with P&L as one view among several.",
  },
  {
    label: "Settings",
    href: "/app/settings",
    icon: Settings,
    summary:
      "Account, trading preferences, playbook defaults, and how much Vertsai is allowed to ask you.",
  },
];

/** Look up a section by its route, for page titles and empty states. */
export function findNavItem(href: string) {
  return APP_NAV.find((item) => item.href === href);
}

/**
 * `/app` must match exactly, or every section would light up Home as well.
 * Deeper sections match by prefix so `/app/trades/123` keeps Trades active.
 */
export function isActiveRoute(pathname: string, href: string) {
  return href === "/app" ? pathname === "/app" : pathname.startsWith(href);
}
