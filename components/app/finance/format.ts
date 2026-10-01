import { formatMoney, formatPnl } from "@/lib/trading/money";
import { PRESET_CATEGORIES } from "@/lib/trading/payout-allocation";

/** Every Finance amount goes through these, so a figure reads the same on every screen. */
export function money(minor: number, currency: string): string {
  return formatMoney({ minor, currency });
}

export function signedMoney(minor: number, currency: string): string {
  return formatPnl({ minor, currency });
}

/**
 * A ledger amount with its direction's sign. A deposit or withdrawal (a transfer) carries no
 * sign: it is the trader's own money moving, neither earned nor spent.
 */
export function ledgerAmount(minor: number, direction: "in" | "out" | "transfer", currency: string): string {
  if (direction === "transfer") return money(minor, currency);
  return formatPnl({ minor: direction === "in" ? minor : -minor, currency });
}

export function percent(ratio: number, { signed = false, digits = 1 } = {}): string {
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(ratio);
}

/** Axis ticks only: "$2K", "-$500". Never used for a figure a trader reads as a value. */
export function axisMoney(major: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(major);
}

/**
 * The categorical order for Finance charts, validated for both themes against the panel
 * surfaces (lightness band, chroma, CVD and normal-vision separation, 3:1 contrast).
 * Series one is the brand emerald. Colour follows the category's position in a fixed
 * order, never its rank, and a sixth category folds into "Other" rather than inventing a hue.
 */
export const SERIES = ["var(--fin-1)", "var(--fin-2)", "var(--fin-3)", "var(--fin-4)", "var(--fin-5)"] as const;
export const SERIES_OTHER = "var(--fin-other)";

/*
 * --fin-gain is money in: the brand emerald on the night ground, and in daylight the deep
 * emerald moved a third of the way toward ink, because plain accent-deep measures 3.4:1 on
 * white and gain figures are often small text that needs 4.5:1.
 */
export const FINANCE_SERIES_TOKENS =
  "[--fin-gain:var(--color-accent)] [[data-theme=light]_&]:[--fin-gain:color-mix(in_oklab,var(--color-accent-deep)_65%,var(--color-text))] " +
  "[--fin-1:#0ea883] [--fin-2:#9a7cf0] [--fin-3:#b87a12] [--fin-4:#4a93d1] [--fin-5:#d465a3] [--fin-other:#6b7f8e] " +
  "[[data-theme=light]_&]:[--fin-1:#079b7d] [[data-theme=light]_&]:[--fin-2:#7c5cd6] [[data-theme=light]_&]:[--fin-3:#b5741a] " +
  "[[data-theme=light]_&]:[--fin-4:#2f7fc1] [[data-theme=light]_&]:[--fin-5:#c2418f] [[data-theme=light]_&]:[--fin-other:#8494a3]";

/** An allocation category keeps its colour on every payout: presets by fixed order, custom ones fold. */
export function categoryColour(key: string): string {
  const index = PRESET_CATEGORIES.findIndex((c) => c.key === key);
  return index >= 0 ? SERIES[index] : SERIES_OTHER;
}
