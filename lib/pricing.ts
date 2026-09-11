import { PRODUCT_AREAS, areaHref } from "@/lib/product-content";

/**
 * The single source of truth for what Vertsai costs.
 *
 * The figure appears in three places — the pricing hero, the homepage rail and the
 * page metadata — and a price that disagrees with itself across a site is the kind of
 * detail a careful buyer notices and never forgets. Nothing below is duplicated as a
 * literal anywhere else.
 *
 * Billing is not connected yet. Every call to action here points at /signup; there is
 * deliberately no checkout, no processor and no plan record behind this.
 */
export const PRICE = {
  symbol: "$",
  amount: "5.99",
  currency: "USD",
  period: "month",
  /** Rendered as the fine print under the figure. */
  terms: "USD per trader, billed monthly once the trial ends.",
} as const;

/**
 * The trial. Stated as two dated facts rather than as an adjective, because "free
 * trial" on its own leaves the only question that matters — what happens on the last
 * day — for the visitor to worry about.
 */
export const TRIAL = {
  days: 7,
  label: "7 days free",
  /** One string rather than an interpolation, so the button is a single text node. */
  cta: "Start 7 days free",
  start: { day: "Day 0", detail: "Full access, nothing charged." },
  end: {
    day: "Day 7",
    detail: `${PRICE.symbol}${PRICE.amount} / ${PRICE.period} begins.`,
  },
} as const;

/** Machine-readable, for structured data and the <meta> description. */
export const PRICE_LABEL = `${PRICE.symbol}${PRICE.amount}/${PRICE.period}`;

/** The whole offer in one line, for metadata and anywhere it has to be said briefly. */
export const OFFER_LABEL = `${TRIAL.days} days free, then ${PRICE_LABEL}`;

/**
 * What the price buys, taken from the product definition rather than written fresh —
 * so a pricing page can never promise something the product pages do not describe.
 */
export const INCLUDED_AREAS = PRODUCT_AREAS.map((area) => ({
  label: area.label,
  summary: area.summary,
  href: areaHref(area),
}));

/** True of the plan itself rather than of any one area. */
export const PLAN_TERMS = [
  "The trial is the whole product, not a limited version of it.",
  "Every part of Vertsai. There is no higher tier to buy.",
  "One trader, one account.",
  "Your trades, notes and screenshots stay yours.",
];

/**
 * The honest half of the offer. Every line here is a position the site already takes
 * — on /principles, in the footer disclaimer, and in the limit stated on the homepage
 * — not a disclaimer written to fill a column.
 */
export const NOT_INCLUDED = [
  {
    claim: "Not a signal service.",
    detail: "Vertsai never tells you what to trade, or when.",
  },
  {
    claim: "Not financial advice.",
    detail: "It analyses your behaviour. It does not advise on your money.",
  },
  {
    claim: "Not a diagnosis.",
    detail: "Behaviour can reveal a pattern. It never proves who you are.",
  },
];
