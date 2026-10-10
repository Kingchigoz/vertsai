import { isTradingDay } from "./trading/trading-day.ts";

/**
 * Days another Vertsai surface asked Calendar to point out, from `?focus=`.
 *
 * Insights links here with the days a finding rests on, so the trader lands on the right month
 * with those days outlined rather than on today. Read strictly: only real dates inside the month
 * being shown, at most FOCUS_MAX, so the parameter can mark cells and do nothing else. `back`
 * returns to the same finding when the link said where it came from.
 */

export const FOCUS_MAX = 10;
const SAFE = /^[A-Za-z0-9_-]{1,128}$/u;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? (value[0] ?? "") : (value ?? ""));

export function readCalendarFocus(params: Record<string, string | string[] | undefined>, month: string): { days: string[]; back: string | null } {
  const days = [...new Set(one(params.focus).split(","))].filter((day) => isTradingDay(day) && day.startsWith(`${month}-`)).slice(0, FOCUS_MAX);
  const scope = one(params.insights);
  const insight = one(params.insight);
  const back = days.length && SAFE.test(scope) && SAFE.test(insight) ? `/app/insights?account=${encodeURIComponent(scope)}&insight=${encodeURIComponent(insight)}` : null;
  return { days, back };
}
