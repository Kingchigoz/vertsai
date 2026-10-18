import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import type {
  SubscriptionFacts,
  SubscriptionStatus,
  TrialReminder,
} from "@/lib/billing/entitlement";

/**
 * The trader's billing record: users/{uid}/billing/current.
 *
 * A mirror of Stripe, never the source of truth. Webhooks write it by fetching the
 * subscription from Stripe again rather than trusting the event body, so events that
 * arrive late, twice or out of order all leave the same correct record behind.
 *
 * Written only by server code through the Admin SDK; firestore.rules denies every client
 * path, so a trader can never mark themselves subscribed.
 */
export interface BillingRecord {
  customerId: string | null;
  subscriptionId: string | null;
  status: SubscriptionStatus | null;
  currentPeriodEndMs: number | null;
  cancelAtPeriodEnd: boolean;
  /**
   * When a cancelled subscription ends. Newer Stripe API versions (flexible billing) cancel by
   * setting cancel_at and leave cancel_at_period_end false, so this is what says "ending".
   */
  cancelAtMs: number | null;
  priceId: string | null;
  /**
   * Overrides the account's creation time as the trial start. Unset for nearly everyone;
   * kept so a trader who signed up before billing existed can be given a fair trial.
   */
  trialStartedAtMs: number | null;
  /** When each in-app trial reminder was dismissed, so each shows once. */
  dismissedNotices: Partial<Record<TrialReminder, number>>;
  updatedAtMs: number;
}

const EMPTY: BillingRecord = {
  customerId: null,
  subscriptionId: null,
  status: null,
  currentPeriodEndMs: null,
  cancelAtPeriodEnd: false,
  cancelAtMs: null,
  priceId: null,
  trialStartedAtMs: null,
  dismissedNotices: {},
  updatedAtMs: 0,
};

function billingDoc(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("billing").doc("current");
}

export async function getBillingRecord(uid: string): Promise<BillingRecord> {
  const snapshot = await billingDoc(uid).get();
  return snapshot.exists ? { ...EMPTY, ...(snapshot.data() as Partial<BillingRecord>) } : EMPTY;
}

export async function deleteBillingRecord(uid: string): Promise<void> {
  await billingDoc(uid).delete();
}

export async function dismissNotice(uid: string, notice: TrialReminder): Promise<void> {
  await billingDoc(uid).set(
    { dismissedNotices: { [notice]: Date.now() }, updatedAtMs: Date.now() },
    { merge: true },
  );
}

export async function saveCustomerId(uid: string, customerId: string): Promise<void> {
  await billingDoc(uid).set({ customerId, updatedAtMs: Date.now() }, { merge: true });
}

export async function saveSubscription(
  uid: string,
  fields: Pick<
    BillingRecord,
    | "customerId"
    | "subscriptionId"
    | "status"
    | "currentPeriodEndMs"
    | "cancelAtPeriodEnd"
    | "cancelAtMs"
    | "priceId"
  >,
): Promise<void> {
  await billingDoc(uid).set({ ...fields, updatedAtMs: Date.now() }, { merge: true });
}

export function subscriptionFacts(record: BillingRecord): SubscriptionFacts | null {
  if (!record.subscriptionId || !record.status) return null;
  return {
    status: record.status,
    currentPeriodEndMs: record.currentPeriodEndMs,
    cancelAtPeriodEnd: record.cancelAtPeriodEnd,
    cancelAtMs: record.cancelAtMs,
  };
}
