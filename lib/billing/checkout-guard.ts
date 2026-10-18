/** These Stripe subscription states still represent a live subscription. */
export function subscriptionBlocksCheckout(status: string): boolean {
  return status === "active" || status === "trialing" || status === "incomplete" || status === "past_due";
}
