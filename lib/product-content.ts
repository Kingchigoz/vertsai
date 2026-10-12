import {
  BookOpen,
  CalendarDays,
  Compass,
  LineChart,
  MessagesSquare,
  Receipt,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/**
 * Content for the whole Product section — the hub, three group pages and every area
 * page render from here, and so does the navigation dropdown. Adding an area is one
 * entry in this file; there is no second list anywhere to keep in step.
 *
 * The order of this array is the product's own order, and Accounts precedes Trades in
 * it for the same reason it does in the app rail: a trade belongs to an account. The
 * one surface that deliberately departs from it is the homepage composition, which is
 * hand-laid and says so in ProductBento.
 *
 * Nothing here describes a feature Vertsai has not defined. The narrative copy is
 * the copy that was previously stacked on /product; the `willDo` lists come from the
 * product roadmap and are written in future tense, because most of them are planned
 * rather than built. Accounts is the exception — it exists, so it describes itself in
 * the present through `willDoHeading` rather than claiming a future it is already in.
 */

export type GroupSlug = "trading" | "intelligence" | "growth";

export interface ProductArea {
  slug: string;
  /** Route segment within the group. Empty when the area *is* the group page. */
  segment: string;
  label: string;
  group: GroupSlug;
  icon: LucideIcon;
  /** One short line, used in the dropdown and on cards. */
  summary: string;
  /** Headline, split so the last line can carry the emerald. */
  title: string;
  accent: string;
  lead: string;
  statement: string;
  body: string[];
  willDo: string[];
  slot: string;
  /** Overrides the reason the screenshot slot is empty. See ScreenshotSlot. */
  slotStatus?: string;
  /** Hero image for the area page. */
  image: string;
  /**
   * Which hero panel the artwork sits in.
   *
   * Six of the seven sources are square and need the tall panel — in the standard one
   * object-cover removed close to half their height. The Accounts artwork is 16:9, and
   * in a tall panel the same crop would take the outer two account slabs off the sides,
   * which are the whole subject. Defaults to the square case.
   */
  imageSize?: "standard" | "tall";
  /**
   * Heading above the capability list.
   *
   * Future tense by default, because most of the product is described ahead of being
   * built. An area that actually exists says so instead — and says it here, rather than
   * through a built/planned flag that every area would then have to carry.
   */
  willDoHeading?: string;
}

export interface ProductGroup {
  slug: GroupSlug;
  label: string;
  href: string;
  lead: string;
  title: string;
  accent: string;
}

export const PRODUCT_GROUPS: ProductGroup[] = [
  {
    slug: "trading",
    label: "Trading",
    href: "/product/trading",
    title: "Everything you did,",
    accent: "and what you meant to do.",
    lead: "The record layer. Trades capture what happened; the playbook captures what you said should happen. Vertsai reads the distance between them.",
  },
  {
    slug: "intelligence",
    label: "Intelligence",
    href: "/product/intelligence",
    title: "Patterns you can",
    accent: "actually trace.",
    lead: "What Vertsai does with the record: find behaviour that repeats across enough history to matter, and let you interrogate it in your own words.",
  },
  {
    slug: "growth",
    label: "Growth",
    href: "/product/growth",
    title: "What you do",
    accent: "with what you find.",
    lead: "A pattern is only useful if it becomes something you work on. Growth turns recurring behaviour into one deliberate focus, and tracks whether it moves.",
  },
];

export const PRODUCT_AREAS: ProductArea[] = [
  {
    slug: "accounts",
    image: "/brand/product/accounts.png",
    // 16:9, unlike the six square sources. See imageSize on the interface above.
    imageSize: "standard",
    willDoHeading: "What it does",
    segment: "accounts",
    label: "Accounts",
    group: "trading",
    icon: Wallet,
    summary: "Keep every trading account separate.",
    title: "Different accounts are",
    accent: "different money.",
    lead: "Your own capital, a prop firm evaluation and a funded account are not the same thing. Vertsai keeps their records apart, so when you look at how you are doing you are looking at one kind of money at a time.",
    statement: "Different accounts represent different money.",
    body: [
      "Cash, evaluation and funded accounts each keep their own history. Every trade belongs to exactly one of them, and nothing is blended across them.",
      "That is what makes a performance figure worth reading. Profit made passing an evaluation is not earnings, and a product that adds the two together hands you a number you cannot act on.",
    ],
    willDo: [
      "Cash, evaluation and funded accounts, side by side.",
      "Every trade filed to the account it was actually taken in.",
      "Performance read one kind of capital at a time, never blended.",
      "An evaluation and the funded account it led to, kept as separate histories.",
      "The markets, currency and trading day each account runs on.",
      "Accounts retired when you are finished with them, without losing their history.",
    ],
    slot: "Accounts",
    slotStatus: "Screenshot to come",
  },
  {
    slug: "trades",
    image: "/brand/product/trades.png",
    segment: "trades",
    label: "Trades",
    group: "trading",
    icon: LineChart,
    summary: "The evidence Vertsai learns from.",
    title: "Your trades are",
    accent: "the evidence.",
    lead: "Import or record trades along with screenshots, setups, notes and execution details. None of it exists to produce a nicer statement. It exists so every observation Vertsai makes later can point at something real you did.",
    statement: "Trading data becomes the evidence Vertsai learns from.",
    body: [
      "Entries can be typed by hand or brought in from a CSV, and Vertsai remembers the formats you use so later imports get easier. It is not built around one broker or one prop firm.",
      "A trade is more than its fills. Screenshots, the setup you thought you were taking, and what you were seeing at the time all belong to the record, because those are the parts you will need when a pattern shows up months later.",
    ],
    willDo: [
      "Manual entry for a trade, without importing a file.",
      "Flexible CSV import with column mapping, saved per format.",
      "Screenshots attached to the trade they belong to.",
      "Corrections and additions after a trade is created.",
      "Trades and reflections grouped by trading day.",
      "A journal of missed trades: setups you qualified but did not take.",
    ],
    slot: "Trades",
  },
  {
    slug: "playbook",
    image: "/brand/product/playbook.png",
    segment: "playbook",
    label: "Playbook",
    group: "trading",
    icon: BookOpen,
    summary: "Your setups, rules and invalidations.",
    title: "You define what",
    accent: "good trading means.",
    lead: "Vertsai does not decide that a strategy is good because a trade won. You describe your setups, and Vertsai measures your execution against your process rather than against its own opinion.",
    statement:
      "Vertsai evaluates your execution against your process, not against its opinion.",
    body: [
      "Define what a setup looks like, what confirms it, what invalidates it, how risk is handled, when you are willing to trade it, and what proper execution actually means to you.",
      "That lets the product ask a far more useful question than whether a trade won. It can ask whether you traded the way you said you wanted to trade.",
    ],
    willDo: [
      "Setups you name and define yourself.",
      "Entry criteria, invalidation, risk, timing and management rules.",
      "Chart examples attached to the setup definition.",
      "A+, failed and tricky examples, so the playbook captures nuance.",
      "Trades linked to setups, with how well each one matched.",
      "Performance by setup, with execution kept ahead of P&L.",
    ],
    slot: "Playbook",
  },
  {
    slug: "calendar",
    image: "/brand/mountain.png",
    willDoHeading: "What it does",
    segment: "calendar",
    label: "Calendar",
    group: "trading",
    icon: CalendarDays,
    summary: "Your trading month, day by day.",
    title: "Every trading day,",
    accent: "in one month's view.",
    lead: "See the month the way you traded it. Each day carries its net result and how many trades it held, each week carries its own total, and a day you did not trade stays empty instead of showing a zero.",
    statement: "A day without trades is not a result. It is a day you did not trade.",
    body: [
      "Calendar reads the same trade records as the rest of Vertsai, one account at a time, so a day's figure never blends different kinds of money.",
      "A Stats view sums up the month you are looking at: its result next to the month before, and how it performed by day and by setup.",
    ],
    willDo: [
      "A month grid with each day's net P&L and trade count.",
      "A result for every week, beside the week it belongs to.",
      "One account at a time, chosen from the toolbar.",
      "Any month, picked from the header.",
      "A Stats view comparing the month with the one before.",
      "Performance by day and by setup for the month.",
    ],
    slot: "Calendar",
  },
  {
    slug: "finance",
    image: "/brand/finance-desk.png",
    willDoHeading: "What it does",
    segment: "finance",
    label: "Finance",
    group: "trading",
    icon: Receipt,
    summary: "What your trading costs, and what it pays.",
    title: "What your trading costs,",
    accent: "and what it pays.",
    lead: "Record what your trading costs and what it returns, account by account: platform, data and software costs, deposits and withdrawals on your own account, and evaluation fees and payouts if you trade with a prop firm.",
    statement: "A deposit is not profit, and the data you pay for is part of what trading costs you. Finance keeps each in its place.",
    body: [
      "Each kind of account gets the records that fit it. Your own account records deposits, withdrawals and what you spend on platforms, data and software. With a prop firm, an evaluation records what it cost and how each attempt ended, and a funded account records the payouts the firm sends you.",
      "A default allocation plan records how you intend to split each payout or withdrawal you enter. Vertsai only records the plan. It never holds or moves your money.",
    ],
    willDo: [
      "Net result and ROI over the period you choose.",
      "Deposits and withdrawals on your own account, kept apart from profit.",
      "Platform, data and software costs recorded as trading expenses.",
      "For prop firm accounts, evaluation fees, resets and how each attempt ended.",
      "Payouts recorded on funded accounts.",
      "A default allocation plan, applied to each payout or withdrawal you record.",
    ],
    slot: "Finance",
  },
  {
    slug: "insights",
    image: "/brand/product/insights.png",
    segment: "insights",
    label: "Insights",
    group: "intelligence",
    icon: Sparkles,
    summary: "Patterns, with the trades that prove them.",
    title: "Patterns, with the",
    accent: "trades attached.",
    lead: "Vertsai reads across your history to find behaviour that repeats, like hesitating on setups that already qualified, entering a few minutes early, breaking rules under pressure, or quietly executing better.",
    statement: "A claim you cannot trace back to your own trades is a guess.",
    body: [
      "Every observation carries its evidence. Vertsai shows the behaviour and the trades behind it before suggesting what it might mean, and it waits for enough history to tell a pattern from a bad afternoon.",
      "It will not simply label you impatient or undisciplined. That is a conclusion, and conclusions are yours to draw.",
    ],
    willDo: [
      "Repeated behaviour detected over history, not single trades.",
      "Structured tagging: hesitation, forcing, chasing, sizing, rule breaks.",
      "Every observation linked to the trades that produced it.",
      "Execution and behaviour tracked separately from financial outcome.",
    ],
    slot: "Insights",
  },
  {
    slug: "coach",
    image: "/brand/product/coach.png",
    segment: "coach",
    label: "Vertsai Coach",
    group: "intelligence",
    icon: MessagesSquare,
    summary: "Ask questions about your own history.",
    title: "A coach that has",
    accent: "read your history.",
    lead: "Ask questions about your own trading and get answers grounded in your trades, your reflections and your playbook, not generic advice that knows nothing about how you operate.",
    statement: "Calm, direct, and never certain about things it cannot see.",
    body: [
      "The Coach reviews the gap between what you intended and what you did, finds themes across a week, and asks the question worth asking next.",
      "When it gets something wrong, you say so and explain why, and that correction becomes part of the context it works from. It is a partner you can argue with, not an oracle.",
    ],
    willDo: [
      "Review of a trading day against your playbook and reflections.",
      "Weekly review that finds themes and recommends one focus.",
      "Questions asked across your whole trading history.",
      "Observations traceable to the trades and notes behind them.",
      "Corrections you make becoming permanent context.",
    ],
    slot: "Coach",
  },
  {
    slug: "development",
    image: "/brand/product/development.png",
    segment: "development",
    label: "Development",
    group: "growth",
    icon: Compass,
    summary: "One focus area at a time.",
    title: "The part that",
    accent: "actually changes you.",
    lead: "A recurring pattern becomes a focus area, such as patience, decisiveness, consistency, acceptance or emotional regulation. You work on one at a time, chosen because the evidence supports it.",
    statement: "The point is not to catalogue mistakes. It is to improve on purpose.",
    body: [
      "Twenty weaknesses is not feedback. It is noise. Vertsai identifies the behaviour worth the most to you right now, makes it the deliberate focus for a period, and tracks whether it actually moves.",
      "It may suggest that a trading behaviour connects to something broader, but it asks whether that resonates before carrying it any further, and you can say no. You decide what it means.",
    ],
    willDo: [
      "One primary skill as your deliberate focus for a period.",
      "Every observation showing the evidence that produced it.",
      "Your answer (yes, not really or not sure) before anything extends beyond trading.",
      "Progress tracked across weeks and months, separately from P&L.",
    ],
    slot: "Development",
  },
];

/** Route for an area. */
export function areaHref(area: ProductArea) {
  return `/product/${area.group}/${area.segment}`;
}

export function getArea(slug: string) {
  return PRODUCT_AREAS.find((area) => area.slug === slug);
}

export function getGroup(slug: GroupSlug) {
  return PRODUCT_GROUPS.find((group) => group.slug === slug);
}

export function areasInGroup(slug: GroupSlug) {
  return PRODUCT_AREAS.filter((area) => area.group === slug);
}

/**
 * How many columns a group's cards sit in.
 *
 * Two areas read as a pair and always have. Three in a two-column grid leaves the last
 * card stranded at half the width of the row above it, so at desktop a group of three
 * gets a row of three instead.
 *
 * This decides the container only. The card itself — its type, spacing, border and
 * hover — is identical at every group size and every breakpoint.
 */
export function areaGridColumns(slug: GroupSlug): string {
  return areasInGroup(slug).length > 2
    ? "sm:grid-cols-2 lg:grid-cols-3"
    : "sm:grid-cols-2";
}
