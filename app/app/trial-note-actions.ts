"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { getSessionUser } from "@/lib/auth/session";
import { getBillingState } from "@/lib/billing/access";
import { buildTrialNotePrompt, decideTrialNote, readStoredTrialNote, readTrialNote, type StoredTrialNote } from "@/lib/billing/trial-note";
import { readEndedScreen, trialNoteDoc } from "@/lib/billing/trial-note-store";
import { getAdminDb } from "@/lib/firestore/admin";
import { DAY_NOTE_LEASE_MS, DAY_NOTE_MODEL } from "@/lib/home/day-note-model";
import { dispatchDayNotePrompt } from "@/lib/home/day-note-provider";
import { insightsModelConfigured, verifyInsightsAppCheck } from "@/lib/insights/provider";

/**
 * The coach's note on the trial-ended screen (King, 2026-10-14): the one model call a trader whose
 * trial has ended can cause, and only once. Every check is made here on the server: the trader
 * from the verified session; their billing (only an ended trial or subscription, so nobody with
 * access, and nobody while billing is switched off); the facts read afresh from their own trial
 * week (no trades, no call); a note already written (never written twice: no retry, no
 * regeneration on refresh); a lease held by another request; App Check. Only then is the one
 * generation reserved in a transaction, sent, checked (no figures, the day note's checks) and
 * stored. It is not counted as a Coach reply.
 */

export type TrialNoteResult = { ok: true; text: string; generated: boolean } | { ok: false; reason: "unavailable" | "nothing" | "in-progress" | "failed" | "unverified" };

const note = (outcome: string) => console.info(`[billing] trial note: ${outcome}`);

export async function writeTrialNoteAction(appCheckToken?: string): Promise<TrialNoteResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, reason: "unavailable" };
  const { access } = await getBillingState(user.uid);
  /* Only for an ended trial: the note looks back on the trial week (a lapsed subscription gets none). */
  if (access.kind !== "expired" || access.reason !== "trial_ended") return { ok: false, reason: "unavailable" };
  if (!insightsModelConfigured()) return { ok: false, reason: "unavailable" };

  const data = await readEndedScreen(user.uid, user.name, access.reason, access.trialEndsAtMs);
  if (!data.facts || !data.version) return { ok: false, reason: "nothing" };
  const now = new Date();

  /* Cheap answers first, before any token is looked at. */
  const first = decideTrialNote(data.stored, now);
  if (first.kind === "cached") return { ok: true, text: first.text, generated: false };
  if (first.kind !== "reserve") return { ok: false, reason: first.kind };

  if (typeof appCheckToken !== "string" || !appCheckToken || !(await verifyInsightsAppCheck(appCheckToken))) {
    note("refused, App Check not verified");
    return { ok: false, reason: "unverified" };
  }

  const doc = trialNoteDoc(user.uid);
  const version = data.version;
  const attempt = randomUUID();
  const decision = await getAdminDb().runTransaction(async (tx) => {
    const decided = decideTrialNote(readStoredTrialNote((await tx.get(doc)).data()), now);
    if (decided.kind !== "reserve") return decided;
    const pending: StoredTrialNote = { version, status: "pending", text: null, model: DAY_NOTE_MODEL, at: now.toISOString(), leaseUntil: new Date(now.getTime() + DAY_NOTE_LEASE_MS).toISOString(), attempt };
    tx.set(doc, pending);
    return decided;
  });
  if (decision.kind === "cached") return { ok: true, text: decision.text, generated: false };
  if (decision.kind !== "reserve") return { ok: false, reason: decision.kind };

  let text: string | null = null;
  try {
    text = readTrialNote(await dispatchDayNotePrompt(buildTrialNotePrompt(data.facts), appCheckToken));
    note(text ? "generated" : "generated, refused by the checks");
  } catch (error) {
    console.error("[billing] trial note failed", error instanceof Error ? error.name : "unknown");
  }

  /* Settled only by the request that reserved it. */
  await getAdminDb().runTransaction(async (tx) => {
    const current = readStoredTrialNote((await tx.get(doc)).data());
    if (!current || current.attempt !== attempt) return;
    const settled: StoredTrialNote = { version, status: text ? "ready" : "failed", text, model: DAY_NOTE_MODEL, at: new Date().toISOString() };
    tx.set(doc, settled);
  });
  if (text) revalidatePath("/app", "layout");
  return text ? { ok: true, text, generated: true } : { ok: false, reason: "failed" };
}
