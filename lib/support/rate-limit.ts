/**
 * SUP-001: Sophia's own daily message limit, per trader, resetting at midnight America/Edmonton
 * (the same day rule as AI Coach, shared through the neutral lib/time/mountain-day; nothing of
 * Coach's is imported). Separate from AI Coach's limit in every way: its own constant, day key,
 * collection and counter.
 *
 * Sophia messages and new non-critical issues have independent counters in supportUsage.
 * Critical reports bypass both counters and are never counted or refused.
 */
import { DAY_MS } from "./model.ts";
import { VERTSAI_DAY_TIME_ZONE, mountainDate } from "../time/mountain-day.ts";

/** Marco's ruling (via Atlas): 20 Sophia messages per trader per day. */
export const SOPHIA_DAILY_LIMIT = 20;
/** New non-critical issues per trader per Edmonton calendar day. Critical issues do not count. */
export const SUPPORT_ISSUE_DAILY_LIMIT = 10;
export const SOPHIA_TIME_ZONE = VERTSAI_DAY_TIME_ZONE;

/** "sophia-mt-YYYY-MM-DD". */
export function sophiaDay(at: Date): string {
  return `sophia-mt-${mountainDate(at)}`;
}

export function usageId(uid: string, at: Date): string {
  return `${uid}__${sophiaDay(at)}`;
}

/** "issues-mt-YYYY-MM-DD", separate from Sophia's message counter. */
export function issueDay(at: Date): string {
  return `issues-mt-${mountainDate(at)}`;
}

export function issueUsageId(uid: string, at: Date): string {
  return `${uid}__${issueDay(at)}`;
}

/** A day's counter is only needed for that day; TTL removes it two days later. */
export function usageExpireAt(at: Date): Date {
  return new Date(at.getTime() + 2 * DAY_MS);
}

export function reserveQuestion(used: unknown, limit = SOPHIA_DAILY_LIMIT): { ok: true; next: number } | { ok: false } {
  const count = typeof used === "number" && Number.isFinite(used) && used > 0 ? Math.floor(used) : 0;
  return count >= limit ? { ok: false } : { ok: true, next: count + 1 };
}
