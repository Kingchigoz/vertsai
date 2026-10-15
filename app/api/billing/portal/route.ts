import { NextResponse, type NextRequest } from "next/server";

import { getSessionUser } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/billing/same-origin";
import { appUrl, getStripe } from "@/lib/billing/stripe";
import { getBillingRecord } from "@/lib/firestore/billing";
import { billingEnabled } from "@/lib/billing/enabled";

/**
 * Manage billing: open Stripe's Customer Portal for this trader's own customer.
 *
 * The customer id comes from the trader's billing record, which is keyed by the uid in
 * the verified session cookie, never from anything in the request. One trader can never
 * open another's portal. Cancel, card, address and invoices are all handled there, set
 * up in the Dashboard (cancel at the end of the paid month, with a reason).
 */
export async function POST(request: NextRequest) {
  /* Billing is switched off (lib/billing/enabled): this route does not exist yet. */
  if (!billingEnabled()) return new NextResponse(null, { status: 404 });
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.redirect(appUrl("/login?next=/app/settings"), 303);
  }

  const { customerId } = await getBillingRecord(user.uid);
  if (!customerId) {
    // Nothing to manage yet: they have never subscribed.
    return NextResponse.redirect(appUrl("/app/settings#billing"), 303);
  }

  try {
    const portal = await getStripe().billingPortal.sessions.create({
      customer: customerId,
      return_url: appUrl("/app/settings?portal=returned#billing"),
    });
    return NextResponse.redirect(portal.url, 303);
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
    console.warn(`[billing] portal failed: ${code}`);
    return NextResponse.redirect(appUrl("/app/settings?portal=error#billing"), 303);
  }
}
