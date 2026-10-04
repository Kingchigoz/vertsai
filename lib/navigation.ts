import {
  Banknote,
  BookOpen,
  CalendarDays,
  Compass,
  LayoutGrid,
  LineChart,
  MessagesSquare,
  Settings,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { calendarHref, requestedCalendarAccount } from "./calendar-account.ts";
import { requestedTradesAccount, tradesListHref } from "./trades-account.ts";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Which block of the rail it sits in. */
  group: "product" | "account";
  /** Shown in the section's empty state so every route explains itself. */
  summary: string;
}

/**
 * The eight product sections, per the Vertsai roadmap.
 * Single source of truth: the sidebar, the mobile drawer and the section
 * placeholder pages all read from here.
 *
 * Accounts sits above Trades because that is the dependency, not a preference: a trade
 * belongs to an account, and the account is what decides whose capital was at risk,
 * which currency the figures are in and which trading day the fills land on. Reading
 * the rail top to bottom should teach that relationship without anybody explaining it.
 */
export const APP_NAV: NavItem[] = [
  {
    label: "Home",
    href: "/app",
    group: "product",
    icon: LayoutGrid,
    summary:
      "Your daily starting point: current development focus, today's intention, and what your recent trading is showing.",
  },
  {
    label: "Accounts",
    href: "/app/accounts",
    group: "product",
    icon: Wallet,
    summary:
      "Your cash and prop-firm accounts, the markets they trade, and which evaluation led to which funded account. Every trade belongs to one of them.",
  },
  {
    label: "Trades",
    href: "/app/trades",
    group: "product",
    icon: LineChart,
    summary:
      "Manual entry and flexible CSV import, screenshots, setup links, execution quality, post-trade reflection, and missed trades.",
  },
  {
    label: "Playbook",
    href: "/app/playbook",
    group: "product",
    icon: BookOpen,
    summary:
      "Your setups in your own words — rules, ideal entry, invalidation, risk, timing, and both A+ and tricky examples.",
  },
  {
    label: "Insights",
    href: "/app/insights",
    group: "product",
    icon: Sparkles,
    summary:
      "Recurring behaviour drawn from enough of your own history to be a pattern rather than a story, always shown with its evidence.",
  },
  {
    label: "Development",
    href: "/app/development",
    group: "product",
    icon: Compass,
    summary:
      "One deliberate focus at a time — the evidence behind it, whether it resonates beyond trading, and whether it is actually changing.",
  },
  {
    label: "Vertsai Coach",
    href: "/app/ai-coach",
    group: "product",
    icon: MessagesSquare,
    summary:
      "Conversational access to your trades, reflections and playbook. Grounded in your history, and correctable when it is wrong.",
  },
  {
    label: "Calendar",
    href: "/app/calendar",
    group: "product",
    icon: CalendarDays,
    summary:
      "Your trading days over time — execution, discipline and reflection, with P&L as one view among several.",
  },
  {
    label: "Finance",
    href: "/app/finance",
    group: "product",
    /*
     * A banknote rather than a currency sign: a trader's costs and payouts can be in more
     * than one currency, and Vertsai never converts between them.
     */
    icon: Banknote,
    summary:
      "The business side of trading: what evaluations, resets and tools cost, what payouts return, and what is left.",
  },
  {
    label: "Settings",
    href: "/app/settings",
    group: "account",
    icon: Settings,
    summary:
      "Account, trading preferences, playbook defaults, and how much Vertsai is allowed to ask you.",
  },
];

/**
 * The rail is drawn in two blocks. Settings is an account concern, not a part of the
 * product, and grouping it away from the seven product sections is what stops the rail
 * reading as one undifferentiated list of eight things.
 */
export const NAV_GROUPS = [
  { id: "product" as const, label: null },
  { id: "account" as const, label: "Account" },
];

export function navInGroup(group: NavItem["group"]) {
  return APP_NAV.filter((item) => item.group === group);
}

/** Look up a section by its route, for page titles and empty states. */
export function findNavItem(href: string) {
  return APP_NAV.find((item) => item.href === href);
}

/**
 * Where a section's link in the navigation goes, from where the trader is now.
 *
 * Always the section's own address, with two exceptions, both for the section you are already
 * in, so that choosing it does not silently change the account you are looking at:
 *
 * - On the Trades list filtered to an account, Trades' own link keeps that account. Only there:
 *   the list is the one place an account in the address is the list's filter. From a trade, New
 *   Trade (whose account is only the form's starting choice), the importer or any other section,
 *   Trades is the list of all accounts, as it always was. Read by the list's own rule
 *   (lib/trades-account).
 * - On Calendar for an account, Calendar's own link keeps that account, and only the account:
 *   the month, tab and picker start afresh, as entering Calendar always has. Read by Calendar's
 *   own rule (lib/calendar-account). From any other section, Calendar opens on the trader's
 *   first account, as it always did.
 *
 * Either way the page checks the account itself, and shows its own default for one that is not
 * the trader's: the link carries the request, never the decision.
 */
export function navHref(item: NavItem, pathname: string, accountParams: readonly string[]): string {
  if (pathname.replace(/\/+$/u, "") !== item.href) return item.href;
  if (item.href === "/app/trades") return tradesListHref(requestedTradesAccount(accountParams));
  if (item.href === "/app/calendar") return calendarHref(requestedCalendarAccount(accountParams));
  return item.href;
}

/**
 * `/app` must match exactly, or every section would light up Home as well.
 * Deeper sections match by prefix so `/app/trades/123` keeps Trades active.
 */
export function isActiveRoute(pathname: string, href: string) {
  return href === "/app" ? pathname === "/app" : pathname.startsWith(href);
}
