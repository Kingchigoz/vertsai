"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { getSessionUser } from "@/lib/auth/session";
import { getBillingAccess } from "@/lib/billing/access";
import { getAdminDb } from "@/lib/firestore/admin";
import { listAccounts } from "@/lib/firestore/accounts";
import { buildDayNotePrompt, decideDayNote, readDayNote, readStoredDayNote, type StoredDayNote } from "@/lib/home/day-note";
import { DAY_NOTE_LEASE_MS, DAY_NOTE_MODEL } from "@/lib/home/day-note-model";
import { dispatchDayNotePrompt } from "@/lib/home/day-note-provider";
import { dayNoteDoc, dayNoteUsageDoc, readDayFacts } from "@/lib/home/day-note-store";
import { insightsModelConfigured, verifyInsightsAppCheck } from "@/lib/insights/provider";
import { computeTradingDay } from "@/lib/trading/trading-day";

/**
 * The coach's note on today, for Home (handoff 4ac): the only path on Home that can reach the
 * language model.
 *
 * Called by Home once, when it shows a day with trades and no note for exactly those facts. Every
 * check is made here on the server: the trader from the verified session, the account against
 * their own, the day against that account's own today (no other day can be written), the facts
 * read afresh and their version against the one the page was drawn from, an existing note, a lease
 * held by another request, a failed attempt (never retried on its own), the daily allowance, and
 * App Check. Only then is one generation reserved in a transaction, sent, checked
 * (lib/home/day-note readDayNote) and stored, so the same day is never written twice.
 */

export type DayNoteResult =
  | { ok: true; text: string; generated: boolean }
  | { ok: false; reason: "unavailable" | "stale" | "nothing" | "in-progress" | "failed" | "limit" | "unverified" };

const note = (outcome: string) => console.info(`[home] day note: ${outcome}`);

export async function writeDayNoteAction(accountId: string, day: string, version: string, appCheckToken?: string): Promise<DayNoteResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, reason: "unavailable" };
  /* No AI for a trader whose trial or subscription has ended (lib/billing; open while billing is off). */
  if (!(await getBillingAccess(user.uid)).hasPaidAccess) return { ok: false, reason: "unavailable" };
  if (typeof accountId !== "string" || typeof day !== "string" || typeof version !== "string" || version.length > 64 || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) return { ok: false, reason: "stale" };
  if (!insightsModelConfigured()) return { ok: false, reason: "unavailable" };

  const account = (await listAccounts(user.uid)).find((a) => a.id === accountId);
  if (!account) return { ok: false, reason: "nothing" };
  const now = new Date();
  if (computeTradingDay(now, account.timezone, account.dayBoundaryMinutes) !== day) return { ok: false, reason: "stale" };

  const read = await readDayFacts(user.uid, account, day);
  if (!read) return { ok: false, reason: "nothing" };
  if (read.version !== version) return { ok: false, reason: "stale" };

  const doc = dayNoteDoc(user.uid, account.id, day);
  const utcDay = now.toISOString().slice(0, 10);

  /* Cheap answers first, before any token is looked at. */
  const first = decideDayNote(readStoredDayNote((await doc.get()).data()), version, 0, now);
  if (first.kind === "cached") return { ok: true, text: first.text, generated: false };
  if (first.kind !== "reserve") return { ok: false, reason: first.kind };

  if (typeof appCheckToken !== "string" || !appCheckToken || !(await verifyInsightsAppCheck(appCheckToken))) {
    note("refused, App Check not verified");
    return { ok: false, reason: "unverified" };
  }

  const attempt = randomUUID();
  const decision = await getAdminDb().runTransaction(async (tx) => {
    const [snapshot, usage] = await Promise.all([tx.get(doc), tx.get(dayNoteUsageDoc(user.uid, utcDay))]);
    const used = typeof usage.get("count") === "number" ? (usage.get("count") as number) : 0;
    const decided = decideDayNote(readStoredDayNote(snapshot.data()), version, used, now);
    if (decided.kind !== "reserve") return decided;
    const pending: StoredDayNote = { version, status: "pending", text: null, model: DAY_NOTE_MODEL, at: now.toISOString(), leaseUntil: new Date(now.getTime() + DAY_NOTE_LEASE_MS).toISOString(), attempt };
    tx.set(doc, pending);
    tx.set(dayNoteUsageDoc(user.uid, utcDay), { count: used + 1, updatedAt: now.toISOString() }, { merge: true });
    return decided;
  });
  if (decision.kind === "cached") return { ok: true, text: decision.text, generated: false };
  if (decision.kind !== "reserve") return { ok: false, reason: decision.kind };

  let text: string | null = null;
  try {
    text = readDayNote(await dispatchDayNotePrompt(buildDayNotePrompt(read.facts), appCheckToken));
    note(text ? "generated" : "generated, refused by the checks");
  } catch (error) {
    console.error("[home] day note failed", error instanceof Error ? error.name : "unknown");
  }

  /* Settled only by the request that reserved it, and only for the facts it was reserved for. */
  await getAdminDb().runTransaction(async (tx) => {
    const current = readStoredDayNote((await tx.get(doc)).data());
    if (!current || current.version !== version || current.attempt !== attempt) return;
    const settled: StoredDayNote = { version, status: text ? "ready" : "failed", text, model: DAY_NOTE_MODEL, at: new Date().toISOString() };
    tx.set(doc, settled);
  });
  if (text) revalidatePath("/app");
  return text ? { ok: true, text, generated: true } : { ok: false, reason: "failed" };
}
