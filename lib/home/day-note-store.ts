import "server-only";

import { STYLES, coachById } from "@/lib/coach";
import { getAdminDb } from "@/lib/firestore/admin";
import { getCoachProfile } from "@/lib/firestore/coach";
import { readMonthTrades } from "@/lib/firestore/calendar-month";
import { getReview } from "@/lib/firestore/reviews";
import { listSetups } from "@/lib/firestore/setups";
import { currentFocus } from "@/lib/development/store";
import { ruleCopy } from "@/lib/development/view";
import { DAY_NOTE_DAILY_LIMIT, DAY_NOTE_TRADES_MAX, dayFacts, dayNoteVersion, readStoredDayNote, type DayFacts, type FactTrade, type StoredDayNote } from "@/lib/home/day-note";
import { DAY_NOTE_MODEL } from "@/lib/home/day-note-model";
import type { TradingAccount } from "@/lib/trading/accounts";

/**
 * The day note's reads and writes, always beneath the session's uid (never one from a request).
 *
 *   users/{uid}/dayNotes/{accountId}_{tradingDay}   the note for that account and day, with the
 *                                                   version of the facts it was written from
 *   users/{uid}/dayNoteUsage/{YYYY-MM-DD}           generations started that UTC day (the cap)
 *
 * Written only by the server; firestore.rules denies every client path, as everywhere else.
 */

export const dayNoteDoc = (uid: string, accountId: string, day: string) => getAdminDb().collection("users").doc(uid).collection("dayNotes").doc(`${accountId}_${day}`);
export const dayNoteUsageDoc = (uid: string, utcDay: string) => getAdminDb().collection("users").doc(uid).collection("dayNoteUsage").doc(utcDay);

export async function readDayNoteDoc(uid: string, accountId: string, day: string): Promise<StoredDayNote | null> {
  try {
    return readStoredDayNote((await dayNoteDoc(uid, accountId, day).get()).data());
  } catch {
    return null;
  }
}

export async function dayNoteAllowanceSpent(uid: string, now: Date = new Date()): Promise<boolean> {
  try {
    const used = (await dayNoteUsageDoc(uid, now.toISOString().slice(0, 10)).get()).get("count");
    return typeof used === "number" && used >= DAY_NOTE_DAILY_LIMIT;
  } catch {
    return true;
  }
}

/**
 * Today's facts for one account, read afresh, and their version. Null when there is nothing to
 * write about (no trades today, a day that could not be read completely, or no coach chosen yet:
 * a trader is never spoken to by a coach they did not pick).
 *
 * Home builds the same facts from the reads it already makes (`homeDayFacts` below); the action
 * reads them again here, so what the browser sends is never trusted.
 */
export async function readDayFacts(uid: string, account: TradingAccount, day: string): Promise<{ facts: DayFacts; version: string } | null> {
  const [read, profile, focus] = await Promise.all([
    readMonthTrades(uid, account.id, day, day),
    getCoachProfile(uid).catch(() => null),
    currentFocus(uid).catch(() => null),
  ]);
  if (read.status !== "complete") return null;
  const trades = read.trades.filter((t) => t.tradingDay === day);
  if (!trades.length || !profile) return null;
  const sent = [...trades].sort((a, b) => a.openedAt.localeCompare(b.openedAt) || a.id.localeCompare(b.id)).slice(0, DAY_NOTE_TRADES_MAX);
  const [reviews, setupNames] = await Promise.all([
    Promise.all(sent.map(async (t) => [t.id, await getReview(uid, t.id).then((r) => r?.adherence ?? null).catch(() => null)] as const)).then((pairs) => new Map(pairs)),
    trades.some((t) => t.setup) ? listSetups(uid).then((list) => new Map(list.map((s) => [s.id, s.name]))).catch(() => new Map<string, string>()) : new Map<string, string>(),
  ]);
  return homeDayFacts({ trades, timezone: account.timezone, setupNames, reviews, profile, focus });
}

/** The facts and their version from reads already made. Null when no coach is chosen or nothing was traded. */
export function homeDayFacts(input: {
  trades: readonly FactTrade[];
  timezone: string;
  setupNames: ReadonlyMap<string, string>;
  reviews: ReadonlyMap<string, "yes" | "partly" | "no" | null>;
  profile: Awaited<ReturnType<typeof getCoachProfile>> | null;
  focus: Awaited<ReturnType<typeof currentFocus>>;
}): { facts: DayFacts; version: string } | null {
  const coach = coachById(input.profile?.coachId ?? null);
  if (!coach || !input.trades.length) return null;
  const facts = dayFacts({
    trades: input.trades,
    timezone: input.timezone,
    setupNames: input.setupNames,
    reviews: input.reviews,
    coach: { name: coach.displayName, style: STYLES.find((s) => s.id === input.profile?.style)?.clause ?? null },
    name: input.profile?.preferredName ?? null,
    focus: input.focus && input.focus.status === "active" ? ruleCopy(input.focus.rule).behaviour : null,
  });
  return { facts, version: dayNoteVersion(facts, DAY_NOTE_MODEL) };
}
