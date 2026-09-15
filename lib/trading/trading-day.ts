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
