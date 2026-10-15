/**
 * One illustrative trading month for the Calendar page: October 2026, weekdays only.
 * Every total on the page (weeks, month, weekdays) is summed from these days, so the
 * figures can never disagree with each other. `null` is a day with no trades.
 */
export type Day = { date: number; pnl: number | null; trades: number };

const d = (date: number, pnl: number | null, trades = 0): Day => ({ date, pnl, trades });

/* Monday to Friday; October 1st 2026 is a Thursday, so week one starts empty. */
export const WEEKS: (Day | null)[][] = [
  [null, null, null, d(1, 120, 2), d(2, 310, 3)],
  [d(5, -80, 1), d(6, null), d(7, 210, 2), d(8, null), d(9, 145, 2)],
  [d(12, 60, 1), d(13, -190, 3), d(14, null), d(15, 330, 2), d(16, 95, 1)],
  [d(19, null), d(20, 240, 2), d(21, -60, 1), d(22, 180, 2), d(23, null)],
  [d(26, 410, 3), d(27, -120, 2), d(28, 90, 1), d(29, null), d(30, 190, 2)],
];

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

export const weekTotal = (week: (Day | null)[]) =>
  week.reduce((sum, day) => sum + (day?.pnl ?? 0), 0);

export const MONTH_TOTAL = WEEKS.reduce((sum, week) => sum + weekTotal(week), 0);

export const BY_WEEKDAY = WEEKDAYS.map((_, i) =>
  WEEKS.reduce((sum, week) => sum + (week[i]?.pnl ?? 0), 0),
);

/* The month before, for the Stats comparison. Illustrative. */
export const PREVIOUS_MONTH = { label: "September", total: 640 };

export function money(value: number, sign = true) {
  const text = `$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  if (!sign) return text;
  return value < 0 ? `−${text}` : `+${text}`;
}
