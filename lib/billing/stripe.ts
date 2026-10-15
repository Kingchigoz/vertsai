import "server-only";

import Stripe from "stripe";

/**
 * Stripe, server side.
 *
 * `import "server-only"` first, for the same reason as lib/auth/admin: a secret key must
 * never reach a browser bundle. The key and webhook secret are server-only variables (no
 * NEXT_PUBLIC_ prefix), read here and nowhere else, and never logged.
 *
 * Sandbox and live are told apart by the key itself: sk_test_ belongs to the Vertsai
 * sandbox, sk_live_ to the live account. Going live is a key swap plus a new webhook
 * secret, and nothing in code changes.
 */

/** The price is found by name, so sandbox and live can each have their own id. */
export const PRICE_LOOKUP_KEY = "vertsai_monthly";

let client: Stripe | undefined;

export function getStripe(): Stripe {
  if (client) return client;

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    // The name only. The value must never reach a log.
    throw new Error(
      "Stripe is not configured. Missing: STRIPE_SECRET_KEY. Use the Vertsai sandbox " +
        "secret key (sk_test_…) locally.",
    );
  }

  client = new Stripe(key, {
    appInfo: { name: "Vertsai", url: "https://vertsai.com" },
  });
  return client;
}

export function webhookSecret(): string {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error(
      "Stripe webhooks are not configured. Missing: STRIPE_WEBHOOK_SECRET.",
    );
  }
  return secret;
}

/**
 * Where Stripe sends the trader back to. Taken from configuration rather than the request's
 * Host header, so a forged Host can never turn a Checkout return into a redirect elsewhere.
 */
export function appUrl(path: string): string {
  const base = process.env.APP_URL ?? "http://localhost:3003";
  return new URL(path, base).toString();
}

let cachedPriceId: string | undefined;

/** The monthly price's id, looked up once per server process. */
export async function monthlyPriceId(): Promise<string> {
  if (cachedPriceId) return cachedPriceId;

  const prices = await getStripe().prices.list({
    lookup_keys: [PRICE_LOOKUP_KEY],
    active: true,
    limit: 1,
  });
  const price = prices.data[0];
  if (!price) {
    throw new Error(`No active Stripe price with lookup key "${PRICE_LOOKUP_KEY}".`);
  }
  cachedPriceId = price.id;
  return price.id;
}
