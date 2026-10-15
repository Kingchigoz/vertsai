/**
 * The one switch for billing (King, 2026-10-14: ship the rest first, billing later).
 *
 * Off unless BILLING_ENABLED is exactly "true". While off, nothing about billing runs: the
 * Stripe routes answer 404, getBillingState reads and writes nothing and reports open access,
 * and no trial start or trial ledger entry is ever recorded. That matters because the first
 * billing read fixes a trader's trial start for good (from the account's creation date unless
 * BILLING_TRIAL_FLOOR is set), so it must not run in production before launch.
 */
export function billingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.BILLING_ENABLED === "true";
}
