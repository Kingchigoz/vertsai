# Vertsai billing — Stripe plan (sandbox first)

Branch `feature/stripe-billing`, worktree `~/Developer/vertsai-billing`, cut from `e5f435a`
(the app-dark commit). Planned with Stripe's implementation planner (guide
`iguide_61Va2MxH3qbghu4xW413bFciOjEET`, accepted 2026-10-14). Everything is in the
**Vertsai sandbox** (`acct_1UQacG3bFciOjEET`) until King approves going live.

## Decisions (King, 2026-10-14)

| Question | Choice |
|---|---|
| Payment page | Stripe-hosted Checkout (redirect) |
| Pricing | One flat plan, $7.99 USD / month (`lib/pricing.ts`), no tiers |
| Trial | 7 days, **no card**, run by the app from account creation |
| Reminders | Day 3: import trades and try Insights, optional Subscribe. Day 6: trial ends tomorrow, $7.99/month to continue |
| After day 7 | Paid screens need a subscription. Data is kept; billing, settings (export, deletion) stay open |
| Tax | **Stripe Managed Payments**: Stripe (via Link) is seller of record and handles tax, fraud and disputes |
| Self-serve | Stripe Customer Portal |
| Failed payments | Smart Retries + Stripe's emails (Dashboard), access kept while retrying |

## What Managed Payments means in practice

- Customers see "Sold through Link"; card statements read `LINK.COM* VERTSAI`.
- Stripe sends receipts and invoices itself and handles refund and dispute support (it
  can refund within 60 days). Keep the support email in Dashboard → Business details current.
- Product tax code `txcd_10103001` (Software as a service, personal use). The alternative
  is `txcd_10105001` (AI as a service, personal use). **King or the accountant: confirm.**
- Not allowed with Managed Payments: `automatic_tax`, `payment_method_types`, custom text,
  statement descriptors, Connect. None are used.
- Eligibility: Stripe reviews the live account before live payments. The product has to
  be fully automated (it is: AI coaching, no human coaching).

## Sandbox objects (created 2026-10-14)

- Product `prod_VRXloG02VKgmFP` "Vertsai", tax code `txcd_10103001`
- Price `price_1UQefs3bFciOjEETl78uYEfq`, $7.99/month, lookup key `vertsai_monthly` (code finds the price by this name)
- Portal configuration `bpc_1UQeg93bFciOjEETJhl6JXlc` (default): card, address/email,
  invoices, cancel **at period end** with a reason; no plan switching
- A probe Checkout Session with Managed Payments was accepted (tax liability: Stripe)

## How it works

```
signup ──► trial (app clock, 7 full days, no card)
              │ day 3 / day 6 banners
              ▼
   Subscribe (form POST /api/billing/checkout)
              ▼
   Stripe-hosted Checkout (Managed Payments)
              ▼                               Stripe ──webhook──► /api/stripe/webhook
   back to /app/billing ◄─────────────────────────────────────── verifies signature,
   (shows "confirming…" until the webhook lands)                  re-reads subscription,
                                                                   writes users/{uid}/billing/current
   Manage billing (form POST /api/billing/portal) ──► Customer Portal
```

Access is only ever granted by the webhook, never by reaching a success URL.

## Files

| File | Role |
|---|---|
| `lib/billing/entitlement.ts` | Pure rule: trial, day-3/day-6 reminders, subscribed, payment issue, expired; always-open paths |
| `tests/billing-entitlement.test.ts` | 26 tests: boundaries, reminders, email folding |
| `lib/billing/stripe.ts` | Server-only Stripe client, price by lookup key, `APP_URL` |
| `lib/billing/access.ts` | `getBillingState()` per request; fixes the trial start once; trial ledger; `requirePaidAccess()` |
| `lib/billing/actions.ts` | `dismissTrialNotice()` server action |
| `lib/billing/customer.ts` | One Stripe customer per trader (idempotent), uid in metadata |
| `lib/billing/sync.ts` | Webhook → record. Re-reads from Stripe; a late event for an old, closed subscription can't overwrite a new open one |
| `lib/firestore/billing.ts` | `users/{uid}/billing/current` (server-only; rules deny clients) |
| `app/api/billing/checkout/route.ts` | Subscribe → Checkout (303). Same-origin, session-checked, one subscription per trader |
| `app/api/billing/portal/route.ts` | Manage billing → Portal (303), the trader's own customer only |
| `app/api/stripe/webhook/route.ts` | Signed events → sync. 400 bad signature, 500 retry |

## Environment (server-only, never `NEXT_PUBLIC_`)

```
STRIPE_SECRET_KEY=sk_test_…         # Vertsai sandbox secret key
STRIPE_WEBHOOK_SECRET=whsec_…       # from `stripe listen` locally, Dashboard endpoint in live
APP_URL=http://localhost:3003       # where Stripe sends traders back
BILLING_TRIAL_FLOOR=                # optional ISO date: trial for older accounts starts here
```

Webhook events: `checkout.session.completed`, `customer.subscription.created`,
`.updated`, `.deleted`, `.paused`, `.resumed`, `invoice.paid`, `invoice.payment_failed`.

## Added from handoff 4ai (King, 2026-10-14)

- Reminders are **in the app only**, no email. `getBillingState(uid)` returns `access`
  (with `daysLeft`) and `notice` (`"day3" | "day6" | null`, null once dismissed);
  `dismissTrialNotice()` in `lib/billing/actions.ts` closes one for good.
- **One trial per person:** `trialLedger/{sha256(normalised email)}` holds only the hash and
  the trial start, survives account deletion, and is written for verified addresses only.
  Normalising: case, `+tag`, Gmail dots, googlemail.com. Privacy page needs a line about it.
  Gap: password sign-ups are not email-verified today, so they are not covered yet.
- Never an automatic charge: no Stripe trial; only an explicit Subscribe charges.

## Still to build

1. **Screens:** being designed in vertsai-app-dark (`components/app/trial/TrialNotices.tsx`,
   awaiting King). They read `getBillingState()` and post to `/api/billing/checkout` and
   `/api/billing/portal`. `/app/billing` and a Billing row in Settings are needed too.
2. **The gate:** the signed-in layout shows the locked screen on paid routes once
   `hasPaidAccess` is false; `/app/billing` and `/app/settings` stay open.
3. **Server locks:** `requirePaidAccess()` in every server action that writes trading data.
   *Codex.*
4. **Trial AI allowance, 20 Coach replies** (4ai item 4): count through Coach's existing
   reservation/idempotency, refuse the 21st before any model call. *Codex* (Coach code).
5. **Pricing/terms copy** was already changed in vertsai-app-dark (uncommitted); this branch
   does not touch `lib/pricing.ts`, the pricing hero, the auth aside or the terms page.

## Test plan (sandbox)

- Card `4242 4242 4242 4242` → subscribed; `4000 0000 0000 0341` (attaches, then fails) → past_due via
  a test clock; cancel in portal → stays open to period end, then closed.
- Trial: day 1, 3, 6, 7 last ms, day 8 by moving `trialStartedAtMs` on a **dev test account only**.
- Replayed and out-of-order webhooks (`stripe events resend`); bad signature → 400.
- Never create data in King's own account.

## Going live (needs King's explicit approval)

Managed Payments activated and approved on the live account → live product/price with the
same lookup key → live portal config → live webhook endpoint on vertsai.com → live keys in
Vercel Production → branding (black, logo) in Dashboard.
