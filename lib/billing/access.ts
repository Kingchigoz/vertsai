import "server-only";

import { createHash } from "node:crypto";

import { cache } from "react";

import { getAdminAuth } from "@/lib/auth/admin";
import {
  normaliseTrialEmail,
  noticeToShow,
  resolveAccess,
  type Access,
  type TrialReminder,
} from "@/lib/billing/entitlement";
import { getAdminDb } from "@/lib/firestore/admin";
import { getBillingRecord, subscriptionFacts } from "@/lib/firestore/billing";
import { billingEnabled, trialFloorMs } from "@/lib/billing/enabled";
import { exemptEmails, isBillingExempt } from "@/lib/billing/exempt";
import {
  COACH_CAP_MARKER,
  COACH_TRIAL_COLLECTION,
  releaseUnit,
  repliesLeft,
  reserveUnit,
  trialCapKey,
  trialIsCapped,
  type TrialReservation,
} from "@/lib/coach-cap";

/**
 * The trial ledger: trialLedger/{sha256 of the normalised email}.
 *
 * One trial per person. It holds the hash and the trial's start and nothing else, and it
 * is deliberately NOT removed with the account, so deleting an account and signing up
 * again with the same address (or a +tag, or a dotted Gmail) continues the old trial
 * instead of starting a new one. The privacy page must mention it (handoff 4ai, item 7).
 *
 * Only verified addresses are recorded, so nobody can use up someone else's trial by
 * signing up with their address. Google sign-ins are always verified.
 * Codex/King: Vertsai does not require email verification today, so password sign-ups
 * with unverified addresses are not covered yet.
 */
export function trialLedgerKey(email: string): string {
  return createHash("sha256").update(normaliseTrialEmail(email)).digest("hex");
}

function ledgerDoc(email: string) {
  return getAdminDb().collection("trialLedger").doc(trialLedgerKey(email));
}

/**
 * When the trial clock starts for a trader who has none recorded yet.
 *
 * Normally the moment the account was created. BILLING_TRIAL_FLOOR (an ISO date) moves
 * that later for accounts made before billing launched, so early traders get their seven
 * days from launch. Codex: confirm the launch date with King before production.
 *
 * A verified address that already had a trial gets that trial's start back.
 */
async function firstTrialStart(uid: string): Promise<{ start: number; unverified: boolean }> {
  const user = await getAdminAuth().getUser(uid);
  const created = Date.parse(user.metadata.creationTime);
  const floor = trialFloorMs();
  /* Fail closed: never fall back to account creation (BILL-ON-001b). billingEnabled() already refuses without a valid floor. */
  if (floor === null) throw new Error("Billing refused: BILLING_TRIAL_FLOOR is missing or not an ISO date.");
  const base = Number.isFinite(created) ? created : Date.now();
  const start = Math.max(base, floor);

  /* Unverified: no ledger entry; the Coach trial cap is marked on the billing record instead (COACH-CAP-001). */
  if (!user.email || !user.emailVerified) return { start, unverified: true };

  const ledger = ledgerDoc(user.email);
  return getAdminDb().runTransaction(async (tx) => {
    const existing = await tx.get(ledger);
    const recorded = existing.exists
      ? (existing.data() as { trialStartedAtMs?: number }).trialStartedAtMs
      : undefined;
    if (typeof recorded === "number") return { start: recorded, unverified: false };

    /* coachCap (COACH-CAP-001): a trial first recorded by this code is the one the Coach trial cap applies to. */
    tx.set(ledger, { trialStartedAtMs: start, createdAtMs: Date.now(), coachCap: COACH_CAP_MARKER });
    return { start, unverified: false };
  });
}

export interface BillingState {
  access: Access;
  /** Today's reminder if it has not been dismissed: the in-app notice to show, once. */
  notice: TrialReminder | null;
}

/**
 * The signed-in trader's billing state, once per request. This is what the UI reads.
 *
 * The trial start is written the first time it is needed and read from the billing record
 * after that, so it is fixed once and never recalculated, and later requests cost one
 * document read instead of an Auth lookup.
 */
/** The Auth record is the source of truth for email and email_verified; no lookup when the list is empty. */
async function billingExempt(uid: string): Promise<boolean> {
  if (exemptEmails().size === 0) return false;
  const user = await getAdminAuth().getUser(uid);
  return isBillingExempt(user.email, user.emailVerified);
}

export const getBillingState = cache(async (uid: string): Promise<BillingState> => {
  /* Switched off: no read, no write, no trial start recorded. */
  if (!billingEnabled()) return { access: { kind: "open", hasPaidAccess: true }, notice: null };
  /* Exempt (BILL-EXEMPT-001): verified address on BILLING_EXEMPT_EMAILS. Open access, no trial recorded. */
  if (await billingExempt(uid)) return { access: { kind: "open", hasPaidAccess: true }, notice: null };
  const record = await getBillingRecord(uid);

  let trialStartedAtMs = record.trialStartedAtMs;
  if (trialStartedAtMs === null) {
    const first = await firstTrialStart(uid);
    trialStartedAtMs = first.start;
    /*
     * COACH-CAP-001: the billing-record marker means "this trial started unverified, after this
     * release". A verified start is decided by its ledger entry alone, so an account recreated on a
     * pre-release (unmarked) ledger entry stays uncapped.
     */
    await getAdminDb()
      .collection("users")
      .doc(uid)
      .collection("billing")
      .doc("current")
      .set({ trialStartedAtMs, ...(first.unverified ? { coachCap: COACH_CAP_MARKER } : {}), updatedAtMs: Date.now() }, { merge: true });
  }

  const access = resolveAccess({
    trialStartedAtMs,
    nowMs: Date.now(),
    subscription: subscriptionFacts(record),
  });

  return { access, notice: noticeToShow(access, record.dismissedNotices) };
});

export async function getBillingAccess(uid: string): Promise<Access> {
  return (await getBillingState(uid)).access;
}

export class PaidAccessRequired extends Error {
  constructor() {
    super("A Vertsai subscription is required for this.");
    this.name = "PaidAccessRequired";
  }
}

/**
 * The server-side lock for paid work (every action that writes trading data, and Coach
 * generations beyond the trial allowance). The screen-level gate keeps the interface
 * honest; this is what stops a request that skips the interface.
 */
export async function requirePaidAccess(uid: string): Promise<void> {
  const access = await getBillingAccess(uid);
  if (!access.hasPaidAccess) throw new PaidAccessRequired();
}

/** One sentence for every refused action, so a locked trader always reads the same thing. */
export const PAID_ACCESS_MESSAGE = "Your trial has ended. Subscribe in Settings to keep going.";

/** The machine-readable twin, for actions that answer with { ok: false, code }. */
export const PAID_ACCESS_CODE = "paid-access-required" as const;

/**
 * The same lock for actions that answer with a result instead of throwing: null when the
 * trader may do paid work, the message to show when not. While BILLING_ENABLED is off,
 * getBillingState reports open access, so this is always null and costs no read.
 *
 * Called right after each action's own session check, before any read, write or model
 * call. tests/paid-actions.test.ts holds every paid action in the app to that.
 */
export async function paidAccessRefusal(uid: string): Promise<string | null> {
  const access = await getBillingAccess(uid);
  return access.hasPaidAccess ? null : PAID_ACCESS_MESSAGE;
}

/* ───────────────────────────────────────────── Coach trial cap (COACH-CAP-001) ───── */

/**
 * The trial-cap count document for this trader, or null when the cap does not apply: billing off,
 * exempt, subscribed (or any access but a trial), or a trial recorded before COACH-CAP-001
 * (lib/coach-cap explains the key and the marker). Billing off costs no read.
 */
async function coachTrialCountDoc(uid: string) {
  if (!billingEnabled()) return null;
  if (await billingExempt(uid)) return null;
  const access = await getBillingAccess(uid);
  if (access.kind !== "trial") return null;
  const user = await getAdminAuth().getUser(uid);
  const verified = Boolean(user.email) && user.emailVerified === true;
  const db = getAdminDb();
  const billingMarker = async () => (await db.collection("users").doc(uid).collection("billing").doc("current").get()).get("coachCap");
  if (verified) {
    const ledger = await ledgerDoc(user.email!).get();
    /* A marked ledger entry is a capped trial counted under the ledger key. */
    if (ledger.exists && trialIsCapped({ verified: true, ledgerMarker: ledger.get("coachCap"), billingMarker: undefined })) {
      return db.collection(COACH_TRIAL_COLLECTION).doc(trialCapKey(trialLedgerKey(user.email!), uid));
    }
    /*
     * Kai's review: a trial started unverified has no marked ledger entry (verifying later writes
     * none, because the trial start is already recorded; an older unmarked entry for the same email
     * may exist), so it keeps its billing-record marker and its uid-{uid} count. Without this,
     * verifying would orphan the replies already used. With neither marker it is a pre-release
     * trial and never capped.
     */
  }
  if (!trialIsCapped({ verified: false, ledgerMarker: undefined, billingMarker: await billingMarker() })) return null;
  return db.collection(COACH_TRIAL_COLLECTION).doc(trialCapKey(null, uid));
}

/**
 * Reserves one of a capped trial's Coach replies in a transaction, before the model is called, so
 * two sends at the 20th reply cannot both have it. `release` gives it back, also in a transaction.
 */
export async function reserveCoachTrialReply(uid: string): Promise<TrialReservation> {
  const ref = await coachTrialCountDoc(uid);
  if (!ref) return { kind: "bypass" };
  const taken = await getAdminDb().runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const decision = reserveUnit(snapshot.exists ? snapshot.get("replies") : 0);
    if (decision.ok) tx.set(ref, { replies: decision.next, updatedAtMs: Date.now() }, { merge: true });
    return decision;
  });
  if (!taken.ok) return { kind: "limit" };
  return {
    kind: "reserved",
    left: taken.left,
    release: () =>
      getAdminDb().runTransaction(async (tx) => {
        const snapshot = await tx.get(ref);
        tx.set(ref, { replies: releaseUnit(snapshot.exists ? snapshot.get("replies") : 0), updatedAtMs: Date.now() }, { merge: true });
      }),
  };
}

/** Replies a capped trial has left, for the counter; null when the cap does not apply (no counter). */
export async function coachTrialRepliesLeft(uid: string): Promise<number | null> {
  const ref = await coachTrialCountDoc(uid);
  if (!ref) return null;
  const snapshot = await ref.get();
  return repliesLeft(snapshot.exists ? snapshot.get("replies") : 0);
}
