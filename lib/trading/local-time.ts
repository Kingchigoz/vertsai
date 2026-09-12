import { civilTimeAt } from "./trading-day.ts";

/**
 * Turning what a trader typed into an exact instant.
 *
 * Manual entry is the one place in Vertsai where a local wall-clock time enters the
 * system. Everything downstream — executions, trading days, ordering — stores instants,
 * because an instant is unambiguous and a local time is not. This module is the single
 * boundary between the two, and it is deliberately small.
 *
 * The account's own IANA timezone decides the conversion. Not the browser's: a trader
 * in Lisbon journaling a New York session types New York times, and the account already
 * declares which venue it trades. Reading the browser's zone would silently shift every
 * timestamp the moment they travelled.
 *
 * ─── Why this is not `new Date("2026-03-08T02:30")` ────────────────────────────────
 *
 * Twice a year a local time is not a time. On the morning the clocks go forward, 02:30
 * does not exist in New York; on the morning they go back, 01:30 happens twice. A
 * conversion that pretends otherwise puts a fill an hour away from where the trader
 * says it happened — and, because trading days are computed from instants, can file it
 * on the wrong day. Both cases are detected here and reported to the caller rather than
 * absorbed.
 */
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** How far ahead of UTC a zone is at an instant, in minutes. Negative west of UTC. */
export function offsetMinutesAt(instant: Date, timeZone: string): number {
  const civil = civilTimeAt(instant, timeZone);
  const asIfUtc = Date.UTC(civil.year, civil.month - 1, civil.day, civil.hour, civil.minute);

  // civilTimeAt resolves to the minute, so the instant must be compared at the minute.
  const truncated = Math.floor(instant.getTime() / 60_000) * 60_000;

  return (asIfUtc - truncated) / 60_000;
}

export function isCalendarDate(text: unknown): text is string {
  const match = typeof text === "string" ? ISO_DATE.exec(text) : null;
  if (!match) return false;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;

  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

export function isClockTime(text: unknown): text is string {
  return typeof text === "string" && HHMM.test(text);
}

export interface LocalInstant {
  /** ISO 8601 with an explicit offset, always agreeing with `localDate`/`localTime`. */
  instant: string;
  /**
   * True when the typed time does not exist in this zone on this date — the spring
   * gap. The instant is the first real moment at or after it, and `localTime` says
   * what that turned out to be, so the caller can tell the trader rather than move
   * their fill by an hour in silence.
   */
  shifted: boolean;
  /**
   * True when the typed time occurs twice — the autumn repeat. The earlier of the two
   * is used, which is the convention every calendar system settled on, and saying so
   * is better than picking one quietly.
   */
  ambiguous: boolean;
  localDate: string;
  localTime: string;
}

function pad(value: number, width = 2): string {
  return String(Math.abs(value)).padStart(width, "0");
}

/**
 * Resolves a local date and time in a zone to an exact instant.
 *
 * The fixed point is found by guessing, not by table lookup: treat the wall clock as if
 * it were UTC, ask what the zone's offset actually is there, and correct. One correction
 * settles every ordinary case; a second detects the two that are not ordinary.
 *
 * Returns null only for input that is not a date and a time at all.
 */
export function resolveLocalInstant(
  date: string,
  time: string,
  timeZone: string,
): LocalInstant | null {
  if (!isCalendarDate(date) || !isClockTime(time)) return null;

  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);

  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  if (Number.isNaN(wanted)) return null;

  // First guess: the wall clock read as UTC. Correct it by the offset found there.
  const firstOffset = offsetMinutesAt(new Date(wanted), timeZone);
  const first = wanted - firstOffset * 60_000;

  // Second guess: the offset that actually applies at the first guess.
  const secondOffset = offsetMinutesAt(new Date(first), timeZone);
  const second = wanted - secondOffset * 60_000;

  let chosen = second;
  let shifted = false;

  if (offsetMinutesAt(new Date(second), timeZone) !== secondOffset) {
    /*
     * The two guesses disagree about which offset is in force, which happens only at a
     * transition. If the earlier candidate reproduces the typed wall clock, the time is
     * ambiguous and we keep the earlier one; otherwise the time does not exist and the
     * first guess lands on the first real instant after the gap.
     */
    chosen = first;
    shifted = true;
  }

  const civil = civilTimeAt(new Date(chosen), timeZone);
  const reproduced =
    civil.year === year &&
    civil.month === month &&
    civil.day === day &&
    civil.hour === hour &&
    civil.minute === minute;

  if (shifted && reproduced) shifted = false;

  /*
   * Ambiguity is detected by asking whether the hour before also renders as this wall
   * clock. Only a backward transition can make that true.
   */
  const ambiguous =
    !shifted &&
    reproduced &&
    (() => {
      const earlier = civilTimeAt(new Date(chosen - 3_600_000), timeZone);
      const later = civilTimeAt(new Date(chosen + 3_600_000), timeZone);
      const matches = (other: typeof civil) =>
        other.year === year &&
        other.month === month &&
        other.day === day &&
        other.hour === hour &&
        other.minute === minute;
      return matches(earlier) || matches(later);
    })();

  if (ambiguous) {
    // Prefer the earlier of the two occurrences.
    const earlier = chosen - 3_600_000;
    const earlierCivil = civilTimeAt(new Date(earlier), timeZone);
    if (
      earlierCivil.year === year &&
      earlierCivil.month === month &&
      earlierCivil.day === day &&
      earlierCivil.hour === hour &&
      earlierCivil.minute === minute
    ) {
      chosen = earlier;
    }
  }

  return { ...describeInstant(chosen, timeZone), shifted, ambiguous };
}

/** Formats an instant in a zone, as ISO with the offset that zone was actually at. */
export function describeInstant(
  milliseconds: number,
  timeZone: string,
): { instant: string; localDate: string; localTime: string } {
  const at = new Date(milliseconds);
  const civil = civilTimeAt(at, timeZone);
  const offset = offsetMinutesAt(at, timeZone);

  const localDate = `${pad(civil.year, 4)}-${pad(civil.month)}-${pad(civil.day)}`;
  const localTime = `${pad(civil.hour)}:${pad(civil.minute)}`;
  const sign = offset < 0 ? "-" : "+";
  const magnitude = Math.abs(offset);

  return {
    instant: `${localDate}T${localTime}:00${sign}${pad(Math.floor(magnitude / 60))}:${pad(magnitude % 60)}`,
    localDate,
    localTime,
  };
}

/** The local date and time an already-stored instant represents, for prefilling a form. */
export function localFieldsOf(instant: string, timeZone: string) {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return { date: "", time: "" };
  const described = describeInstant(at.getTime(), timeZone);
  return { date: described.localDate, time: described.localTime };
}
