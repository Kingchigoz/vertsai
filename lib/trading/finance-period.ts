import { civilTimeAt } from "./trading-day.ts";

/**
 * The window a Finance page is looking at.
 *
 * Presets only, resolved against today's date in the selected account's timezone, so
 * "this month" means the account's month and not the server's. Inclusive civil dates.
 * `all` has no bounds and is what Break-even always uses, whatever the page shows.
 */
export const FINANCE_PERIODS = ["this-month", "last-3-months", "this-year", "last-12-months", "last-year", "all"] as const;
export type FinancePeriodKey = (typeof FINANCE_PERIODS)[number];

export const DEFAULT_FINANCE_PERIOD: FinancePeriodKey = "this-year";

export const FINANCE_PERIOD_LABELS: Record<FinancePeriodKey, string> = {
  "this-month": "This month",
  "last-3-months": "Last 3 months",
  "this-year": "This year",
  "last-12-months": "Last 12 months",
  "last-year": "Last year",
  all: "All time",
};

export interface FinancePeriod {
  key: FinancePeriodKey;
  label: string;
  /** Inclusive. Null for all time. */
  from: string | null;
  to: string | null;
}

export function parsePeriodKey(value: unknown): FinancePeriodKey {
  return typeof value === "string" && (FINANCE_PERIODS as readonly string[]).includes(value)
    ? (value as FinancePeriodKey)
    : DEFAULT_FINANCE_PERIOD;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Today's civil date in a timezone. */
export function todayIn(timeZone: string, now = new Date()): string {
  const civil = civilTimeAt(now, timeZone);
  return `${civil.year}-${pad(civil.month)}-${pad(civil.day)}`;
}

/** First day of the month `offset` months from (year, month). */
function monthStart(year: number, month: number, offset: number): string {
  const index = year * 12 + (month - 1) + offset;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}-01`;
}

export function resolvePeriod(key: FinancePeriodKey, today: string): FinancePeriod {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const label = FINANCE_PERIOD_LABELS[key];
  switch (key) {
    case "this-month":
      return { key, label, from: monthStart(year, month, 0), to: today };
    case "last-3-months":
      return { key, label, from: monthStart(year, month, -2), to: today };
    case "this-year":
      return { key, label, from: `${year}-01-01`, to: today };
    case "last-12-months":
      return { key, label, from: monthStart(year, month, -11), to: today };
    case "last-year":
      return { key, label, from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    case "all":
      return { key, label, from: null, to: null };
  }
}

export function inPeriod(date: string, period: Pick<FinancePeriod, "from" | "to">): boolean {
  if (period.from && date < period.from) return false;
  if (period.to && date > period.to) return false;
  return true;
}

/** "2026-03" keys from one date's month to another's, inclusive. Capped at 120 months. */
export function monthsBetween(from: string, to: string): string[] {
  const start = Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1;
  const end = Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7)) - 1;
  const months: string[] = [];
  for (let i = Math.max(start, end - 119); i <= end; i++) {
    months.push(`${Math.floor(i / 12)}-${pad((i % 12) + 1)}`);
  }
  return months;
}

export function monthLabel(month: string, style: "short" | "long" = "short"): string {
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1));
  return new Intl.DateTimeFormat("en-US", { month: style, timeZone: "UTC" }).format(date);
}

/** "14 Oct", or "14 Oct 2026" in full: day first, as every other date in Vertsai is written. */
export function formatFinanceDate(date: string, style: "short" | "long" = "short"): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    month: "short",
    day: "numeric",
    year: style === "long" ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function describePeriod(period: FinancePeriod): string {
  if (!period.from || !period.to) return "Everything recorded";
  const sameYear = period.from.slice(0, 4) === period.to.slice(0, 4);
  return `${formatFinanceDate(period.from, sameYear ? "short" : "long")} to ${formatFinanceDate(period.to, "long")}`;
}
