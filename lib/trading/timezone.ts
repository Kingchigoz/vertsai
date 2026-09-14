/**
 * The account's trading day.
 *
 * A trading day is not a UTC date and not a wall-clock date — it is a property of the
 * venue. Two accounts at two prop firms can legitimately disagree about which day a
 * 23:40 trade belongs to, so the timezone belongs to the account rather than to the
 * user, with the user's preference only seeding new ones.
 *
 * Identifiers are IANA zones — "America/New_York", never "EST". An abbreviation cannot
 * express daylight saving: "EST" is wrong for half the year in New York, and several
 * abbreviations are ambiguous across continents. IANA zones carry their own DST history,
 * which is the only way a trade recorded last November still lands on the right day.
 */
const IANA_SHAPE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+$/;

let zoneCache: Set<string> | null | undefined;

function knownZones(): Set<string> | null {
  if (zoneCache !== undefined) return zoneCache;
  try {
    const supported = (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    zoneCache = supported ? new Set(supported) : null;
  } catch {
    zoneCache = null;
  }
  return zoneCache;
}

export const DEFAULT_TIMEZONE = "America/New_York";

/** A short list offered first; every IANA zone remains selectable. */
export const COMMON_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Edmonton",
  "America/Los_Angeles",
  "America/Toronto",
  "Europe/London",
  "Europe/Zurich",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Australia/Sydney",
  "UTC",
] as const;

export function isTimezone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (value === "UTC") return true;

  const known = knownZones();
  if (known) return known.has(value);

  // Without the runtime list, accept the shape and let the formatter be the judge.
  if (!IANA_SHAPE.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export interface TimezoneOptions {
  common: string[];
  others: string[];
}

export function timezoneOptions(): TimezoneOptions {
  const common = [...COMMON_TIMEZONES];
  const known = knownZones();
  const others = known
    ? [...known].filter((zone) => !common.includes(zone as never)).sort()
    : [];
  return { common, others };
}

/**
 * When the account's trading day begins, as minutes after local midnight.
 *
 * 0 is midnight and is the default. A futures firm whose session opens at 18:00 the
 * previous evening would use 1080: everything from 18:00 onward belongs to the *next*
 * calendar day's session. Crypto never flattens, so a boundary is the only way to cut
 * its continuous tape into days at all.
 *
 * Phase 1.5 stores and validates this. Nothing computes a trading day from it yet —
 * that arrives with trades, and it is deliberately decided before any trade exists,
 * because changing it afterwards moves historical trades between days.
 */
export const DEFAULT_DAY_BOUNDARY_MINUTES = 0;
export const MINUTES_IN_DAY = 24 * 60;

export function isDayBoundaryMinutes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < MINUTES_IN_DAY
  );
}

export function formatDayBoundary(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const time = `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  return minutes === 0 ? "Midnight (00:00)" : time;
}

/** Parses "17:00" or "1700" or "17" into minutes after midnight. */
export function parseDayBoundary(input: string): number | null {
  const text = input.trim();
  if (text === "") return null;

  const match = /^(\d{1,2}):?(\d{2})?$/.exec(text);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  if (hours > 23 || minutes > 59) return null;

  return hours * 60 + minutes;
}
