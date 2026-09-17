import { MINUTES_IN_DAY } from "./timezone.ts";

/**
 * Which trading day an instant belongs to.
 *
 * Not a UTC date and not a wall-clock date. A trading day is defined by the venue: the
 * account carries an IANA timezone and a boundary, and this turns an exact instant into
 * the "YYYY-MM-DD" that trade belongs to.
 *
 * The boundary is why this is not just a date format. With the default of midnight the
 * trading day is the local calendar day. With an evening boundary — futures desks often
 * open the next session at 17:00 or 18:00 local — everything from that time onward
 * belongs to the *following* calendar day, which is how a Sunday evening fill lands on
 * Monday's session.
 *
 * Daylight saving is handled by asking Intl for the local wall clock at that instant,
 * rather than by adding offsets. An instant is unambiguous; a local time is not, and
 * that asymmetry is exactly why executions store instants.
 */
const CIVIL = new Map<string, Intl.DateTimeFormat>();
const TRADING_DAY = /^\d{4}-\d{2}-\d{2}$/u;

/** Whether a stored trading-day key is a real ISO civil date. */
export function isTradingDay(value: unknown): value is string {
  if (typeof value !== "string" || !TRADING_DAY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

function civilFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = CIVIL.get(timeZone);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  CIVIL.set(timeZone, formatter);
  return formatter;
}

export interface CivilTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** The local wall-clock time at an instant, in a given zone. */
export function civilTimeAt(instant: Date, timeZone: string): CivilTime {
  const parts = civilFormatter(timeZone).formatToParts(instant);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");

  // Midnight is rendered as 24 by some ICU versions; normalise it.
  const hour = value("hour") % 24;

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour,
    minute: value("minute"),
  };
}

function isoDate(year: number, month: number, day: number): string {
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.toISOString().slice(0, 10);
}

export class InvalidInstantError extends Error {}

/**
 * The trading day for an instant, as "YYYY-MM-DD".
 *
 * Day arithmetic is done on the civil date through Date.UTC, never by adding 24 hours
 * to an instant — a day is not always 24 hours long, and on the two nights a year when
 * it is not, adding hours produces the wrong date.
 */
export function computeTradingDay(
  instant: string | Date,
  timeZone: string,
  dayBoundaryMinutes = 0,
): string {
  const at = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(at.getTime())) {
    throw new InvalidInstantError(`Not a valid instant: ${String(instant)}`);
  }

  if (
    !Number.isInteger(dayBoundaryMinutes) ||
    dayBoundaryMinutes < 0 ||
    dayBoundaryMinutes >= MINUTES_IN_DAY
  ) {
    throw new Error(`Invalid trading-day boundary: ${dayBoundaryMinutes}`);
  }

  const civil = civilTimeAt(at, timeZone);
  const minutesIntoDay = civil.hour * 60 + civil.minute;

  // At the default boundary the trading day is simply the local date. Past a later
  // boundary the session belongs to the next one.
  const rollsForward = dayBoundaryMinutes > 0 && minutesIntoDay >= dayBoundaryMinutes;

  return isoDate(civil.year, civil.month, civil.day + (rollsForward ? 1 : 0));
}

/**
 * The ISO-8601 calendar week a trading day falls in, as "2026-W38".
 *
 * ─── Why it lives here ─────────────────────────────────────────────────────────────
 *
 * It began in the Phase 5C proposal engine, where weeks are how persistence is told apart
 * from one bad fortnight. Development's evidence maturity needs the same question answered
 * about its own record, and development-proposal.ts already imports from development.ts —
 * so leaving it there and importing it back would have closed a cycle. It is a pure
 * function of a date and belongs beside the other one.
 *
 * ISO rather than "seven days from the commitment": a trader's week is Monday to Sunday
 * whatever day they happened to start, and two records of the same behaviour should agree
 * about which week a Tuesday is in regardless of when each Development began.
 */
export function calendarWeek(tradingDay: string): string | null {
  if (!isTradingDay(tradingDay)) return null;

  const at = new Date(`${tradingDay}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return null;

  /* ISO-8601: weeks start Monday, and week 1 is the one holding the first Thursday. */
  const thursday = new Date(at.getTime());
  const weekday = (at.getUTCDay() + 6) % 7;
  thursday.setUTCDate(thursday.getUTCDate() - weekday + 3);

  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);

  const DAY = 86_400_000;
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * DAY));
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
