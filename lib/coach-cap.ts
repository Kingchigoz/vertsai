/**
 * COACH-CAP-001: the trial's Coach allowance, decided without Firestore so every case is tested.
 *
 *   counted where   coachTrialReplies/{key}, a sibling of trialLedger, with { replies }
 *   key             a verified address: the trial ledger's own key (sha256 of the normalised email,
 *                   lib/billing/access trialLedgerKey), so deleting the account and signing up again
 *                   keeps the count. An unverified address has no ledger entry: "uid-{uid}".
 *   who is capped   only a trial recorded by this release's code. New ledger entries (and, for
 *                   unverified addresses, new billing records) carry coachCap: COACH_CAP_MARKER.
 *                   A trial whose entry existed before carries no marker and is never capped,
 *                   even when its start was moved to BILLING_TRIAL_FLOOR.
 *   who bypasses    billing switched off, exempt addresses, and any subscription (lib/billing/access).
 *                   The daily limit (DAILY_REPLY_LIMIT) is separate and applies to everyone.
 *   atomic          one unit is reserved in a transaction before the model is called, and given
 *                   back in a transaction when no reply is stored.
 */

import { COACH_TRIAL_CAP } from "./coach-cap-copy.ts";

export { COACH_TRIAL_CAP };

/** Written on trial records created by COACH-CAP-001 code. Absent means a pre-release trial. */
export const COACH_CAP_MARKER = 1;

/** The collection the trial count lives in, beside trialLedger. */
export const COACH_TRIAL_COLLECTION = "coachTrialReplies";

/** What a reply's trial allowance came to. `release` gives the unit back when no reply is stored. */
export type TrialReservation =
  | { kind: "bypass" }
  | { kind: "limit" }
  | { kind: "reserved"; left: number; release(): Promise<void> };

/** The count's document id: the ledger key for a verified address, otherwise the trader's uid. */
export function trialCapKey(ledgerKey: string | null, uid: string): string {
  return ledgerKey ? ledgerKey : `uid-${uid}`;
}

/**
 * Whether this trial is capped: a verified address follows its ledger entry, an unverified one its
 * billing record. Only records carrying the marker are capped.
 */
export function trialIsCapped(input: { verified: boolean; ledgerMarker: unknown; billingMarker: unknown }): boolean {
  return (input.verified ? input.ledgerMarker : input.billingMarker) === COACH_CAP_MARKER;
}

/** A stored count, read defensively. */
export function readCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** Inside the transaction: take one unit, or refuse when every unit is used. */
export function reserveUnit(used: unknown, cap = COACH_TRIAL_CAP): { ok: true; next: number; left: number } | { ok: false } {
  const count = readCount(used);
  if (count >= cap) return { ok: false };
  return { ok: true, next: count + 1, left: cap - count - 1 };
}

/** Inside the transaction: give one unit back, never below zero. */
export function releaseUnit(used: unknown): number {
  return Math.max(0, readCount(used) - 1);
}

/** Replies left, for the counter. */
export function repliesLeft(used: unknown, cap = COACH_TRIAL_CAP): number {
  return Math.max(0, cap - readCount(used));
}
