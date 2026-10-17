/**
 * SUP-001: Sophia's own daily question limit, per trader, midnight to midnight Mountain time.
 * Separate from AI Coach's limit in every way: its own constant, day key, collection and counter.
 */
import { DAY_MS } from "./model.ts";

/** PLACEHOLDER pending King's decision (open question). Questions Sophia answers per trader per day. */
export const SOPHIA_DAILY_LIMIT = 20;
export const SOPHIA_TIME_ZONE = "America/Edmonton";

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: SOPHIA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** "sophia-mt-YYYY-MM-DD". */
export function sophiaDay(at: Date): string {
  const parts = Object.fromEntries(dayFormat.formatToParts(at).map((p) => [p.type, p.value]));
  return `sophia-mt-${parts.year}-${parts.month}-${parts.day}`;
}

export function usageId(uid: string, at: Date): string {
  return `${uid}__${sophiaDay(at)}`;
}

/** A day's counter is only needed for that day; TTL removes it two days later. */
export function usageExpireAt(at: Date): Date {
  return new Date(at.getTime() + 2 * DAY_MS);
}

export function reserveQuestion(used: unknown, limit = SOPHIA_DAILY_LIMIT): { ok: true; next: number } | { ok: false } {
  const count = typeof used === "number" && Number.isFinite(used) && used > 0 ? Math.floor(used) : 0;
  return count >= limit ? { ok: false } : { ok: true, next: count + 1 };
}
