import { isMonthKey } from "../../../lib/trading/calendar.ts";

/**
 * The frame Calendar's loading boundary draws, before anything is read.
 *
 * - "no-account": known to have no account. The page's own "add an account" screen, which is
 *   exactly what arrives.
 * - "workspace": known to have accounts. The page's own heading and tabs, with the account
 *   chooser, the month controls and the grid held as placeholders.
 * - "neutral": not known. Nothing that implies either.
 */
export type CalendarEntryFrame = "no-account" | "workspace" | "neutral";

export function calendarEntryFrame(accounts: boolean | null): CalendarEntryFrame {
  if (accounts === null) return "neutral";
  return accounts ? "workspace" : "no-account";
}

/** Which of the two tabs an address is, the way the page reads it: Stats only when asked for. */
export function calendarTab(tab: string | null): "calendar" | "stats" {
  return tab === "stats" ? "stats" : "calendar";
}

/**
 * How many week rows a month's grid has (Sunday first, as the page lays it out), or null
 * for anything the page would not accept as a month (lib/trading/calendar's isMonthKey).
 */
export function weeksInMonth(month: string | null): number | null {
  if (!isMonthKey(month)) return null;
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  const first = new Date(0);
  first.setUTCFullYear(year, index, 1);
  const last = new Date(0);
  last.setUTCFullYear(year, index + 1, 0);
  return Math.ceil((first.getUTCDay() + last.getUTCDate()) / 7);
}

/** The UTC date at an instant, as YYYY-MM-DD: the same on the server and in every browser. */
export function utcDay(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

/**
 * The week rows the loading grid can draw without guessing.
 *
 * With a month in the address the page shows that month, so its rows are known exactly. Without
 * one, the page shows the month of the account's trading day: the date in the account's own
 * timezone (UTC−12 to UTC+14, so one day either side of the UTC date), moved a day on past an
 * evening boundary — always between the day before the UTC date and two days after it. The
 * loading screen knows neither the account nor its zone, so it draws the rows every one of those
 * candidate months has: all of them when the candidates agree, and otherwise the shorter
 * month's, under which the longer month's last week simply arrives. Nothing drawn ever moves.
 */
export function calendarGridWeeks(month: string | null, today: string): number {
  const exact = weeksInMonth(month);
  if (exact !== null) return exact;
  const day = new Date(`${today}T00:00:00Z`);
  const candidates = [-1, 0, 1, 2].map((offset) => {
    const at = new Date(day);
    at.setUTCDate(day.getUTCDate() + offset);
    return weeksInMonth(at.toISOString().slice(0, 7)) ?? 5;
  });
  return Math.min(...candidates);
}
