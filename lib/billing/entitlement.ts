/**
 * Who may use the paid parts of Vertsai, decided from two facts and a clock.
 *
 * The trial belongs to the app, not to Stripe: it starts when the trader's account is
 * created, asks for no card, and lasts seven full days. Stripe only enters when the trader
 * presses Subscribe, so a subscription is the second fact, mirrored from Stripe's webhooks.
 *
 * Pure on purpose: no Firestore, no Stripe, no Date.now(). Everything that decides
 * whether someone is locked out can be tested at the exact millisecond it changes.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Mirrors lib/pricing.ts TRIAL.days; a test keeps the two in step. */
export const TRIAL_DAYS = 7;

/** Stripe subscription statuses, as Stripe spells them. */
export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "incomplete"
  | "incomplete_expired"
  | "unpaid"
  | "canceled"
  | "paused";

export interface SubscriptionFacts {
  status: SubscriptionStatus;
  /** When the paid month ends: a renewal, or the last day of access after a cancel. */
  currentPeriodEndMs: number | null;
  cancelAtPeriodEnd: boolean;
  /** When a cancelled subscription ends (Stripe's cancel_at); null when it is not cancelled. */
  cancelAtMs: number | null;
}

/**
 * Statuses that keep the product open.
 *
 * past_due stays open on purpose: Stripe's Smart Retries are still trying the card and
 * its emails are asking the trader to fix it. Locking someone out over a card that is
 * being retried punishes the people most likely to stay. When retries run out the
 * subscription moves to canceled or unpaid (Dashboard → Revenue recovery) and access ends.
 */
const OPEN_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  "active",
  "trialing",
  "past_due",
]);

/** The two in-app reminders King asked for. */
export type TrialReminder = "day3" | "day6";

export type Access =
  /** Billing is switched off (lib/billing/enabled): everything stays open and nothing is recorded. */
  | { kind: "open"; hasPaidAccess: true }
  | {
      kind: "subscribed";
      hasPaidAccess: true;
      status: "active" | "trialing";
      currentPeriodEndMs: number | null;
      /** Cancelled and ending: either Stripe's cancel_at_period_end or a cancel_at date. */
      cancelAtPeriodEnd: boolean;
      /** The day access ends when cancelled, if Stripe gave one. */
      cancelAtMs: number | null;
    }
  | {
      kind: "payment_issue";
      hasPaidAccess: true;
      currentPeriodEndMs: number | null;
    }
  | {
      kind: "trial";
      hasPaidAccess: true;
      /** 1 on the day the account was made, 7 on the last full day. */
      day: number;
      /** Whole days still to come, counting today: 7 on day 1, 1 on the last day. */
      daysLeft: number;
      trialEndsAtMs: number;
      reminder: TrialReminder | null;
    }
  | {
      kind: "expired";
      hasPaidAccess: false;
      reason: "trial_ended" | "subscription_ended";
      trialEndsAtMs: number;
    };

export interface AccessInput {
  trialStartedAtMs: number;
  nowMs: number;
  subscription: SubscriptionFacts | null;
  trialDays?: number;
}

export function trialEndsAt(trialStartedAtMs: number, trialDays = TRIAL_DAYS): number {
  return trialStartedAtMs + trialDays * DAY_MS;
}

export function resolveAccess({
  trialStartedAtMs,
  nowMs,
  subscription,
  trialDays = TRIAL_DAYS,
}: AccessInput): Access {
  if (subscription && OPEN_STATUSES.has(subscription.status)) {
    if (subscription.status === "past_due") {
      return {
        kind: "payment_issue",
        hasPaidAccess: true,
        currentPeriodEndMs: subscription.currentPeriodEndMs,
      };
    }
    return {
      kind: "subscribed",
      hasPaidAccess: true,
      status: subscription.status as "active" | "trialing",
      currentPeriodEndMs: subscription.currentPeriodEndMs,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd || subscription.cancelAtMs !== null,
      cancelAtMs: subscription.cancelAtMs,
    };
  }

  const endsAt = trialEndsAt(trialStartedAtMs, trialDays);

  // Seven *full* days: open up to, and not including, the instant the seventh day ends.
  if (nowMs < endsAt) {
    const elapsed = Math.max(0, nowMs - trialStartedAtMs);
    const day = Math.min(trialDays, Math.floor(elapsed / DAY_MS) + 1);
    return {
      kind: "trial",
      hasPaidAccess: true,
      day,
      daysLeft: trialDays - day + 1,
      trialEndsAtMs: endsAt,
      reminder: day === 3 ? "day3" : day === trialDays - 1 ? "day6" : null,
    };
  }

  return {
    kind: "expired",
    hasPaidAccess: false,
    reason: subscription ? "subscription_ended" : "trial_ended",
    trialEndsAtMs: endsAt,
  };
}

/**
 * The reminder to show right now, if any: today's, unless the trader already dismissed it.
 * Each shows once; dismissing day 3 never hides day 6.
 */
export function noticeToShow(
  access: Access,
  dismissed: Partial<Record<TrialReminder, number>>,
): TrialReminder | null {
  if (access.kind !== "trial" || access.reminder === null) return null;
  return dismissed[access.reminder] ? null : access.reminder;
}

/**
 * One trial per person, not per account: the address a trial is recorded against.
 *
 * Lower-cased; anything after a "+" in the local part dropped (most providers deliver
 * name+x@ to name@); and for Gmail, dots removed and googlemail.com folded into gmail.com,
 * because Google ignores both. Only the hash of this string is ever stored.
 */
export function normaliseTrialEmail(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0) return trimmed;

  let local = trimmed.slice(0, at);
  let domain = trimmed.slice(at + 1);

  const plus = local.indexOf("+");
  if (plus > 0) local = local.slice(0, plus);

  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replaceAll(".", "");

  return `${local}@${domain}`;
}

/**
 * Screens a trader keeps after the trial without paying: their billing, their account
 * (where export and deletion will live), and the pages that let them subscribe. Their
 * data is never deleted or hidden by billing; the paid screens simply wait behind Subscribe.
 */
/* Billing lives inside Settings (King, 2026-10-14), so Settings stays open. SUP-001 (Atlas #9):
 * support (/app/support: Ask Sophia, Talk to a person, issue pages) also stays open, so a locked
 * or expired trader can always reach a person. Every other paid screen stays gated. */
export const ALWAYS_OPEN_PATHS = ["/app/settings", "/app/support"] as const;

export function isAlwaysOpen(pathname: string): boolean {
  return ALWAYS_OPEN_PATHS.some(
    (open) => pathname === open || pathname.startsWith(`${open}/`),
  );
}
