/**
 * Vertsai's own day: midnight to midnight in America/Edmonton, DST included. The same day rule as
 * AI Coach's daily limit (lib/firestore/coach-conversations usageDay, COACH-CAP-001), kept in a
 * neutral module so Sophia can share it without importing anything of Coach's (SUP-001
 * separation). Pure: no imports, no I/O.
 */
export const VERTSAI_DAY_TIME_ZONE = "America/Edmonton";

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: VERTSAI_DAY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** "YYYY-MM-DD" for the Mountain-time day containing `at`. */
export function mountainDate(at: Date): string {
  const parts = Object.fromEntries(dayFormat.formatToParts(at).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
