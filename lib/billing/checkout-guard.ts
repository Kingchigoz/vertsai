/** These Stripe subscription states can still bill or resume. */
export function subscriptionBlocksCheckout(status: string): boolean {
  return status === "active" || status === "trialing" || status === "incomplete"
    || status === "past_due" || status === "unpaid" || status === "paused";
}
