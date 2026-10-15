/* The Playbook list's rows and its view in the address: shared by the server page and PlaybookList. */

export interface PlaybookRow {
  id: string;
  name: string;
  market: string;
  /** "Futures, both directions, breakout": the one quiet line under a name. */
  meta: string;
  type: string | null;
  timeframes: string[];
  starred: boolean;
  inactive: boolean;
  rules: number;
  cover: string | null;
  /** Trades filed under it; null when the count could not be read. */
  trades: number | null;
  tradesText: string;
  winRate: number | null;
  winText: string;
  /** Net result in minor units, with its currency; null when there is no single-currency figure. */
  netMinor: number | null;
  currency: string | null;
  netText: string;
  netTone: "gain" | "loss" | "plain";
  curve: number[] | null;
  /** The trading day of the newest trade filed under it (YYYY-MM-DD), and the same as words. */
  lastDay: string | null;
  lastText: string;
  /** Why a figure is withheld (mixed currencies, too many trades, could not be read). */
  note: string | null;
}

export type Sort = "net" | "win" | "trades" | "recent" | "name";
export const SORTS: [Sort, string][] = [
  ["net", "Net P&L"],
  ["win", "Win rate"],
  ["trades", "Most traded"],
  ["recent", "Recently taken"],
  ["name", "Name"],
];
export const ALL_MARKETS = "All markets";
export const ALL_TYPES = "All setup types";
export const ALL_FRAMES = "All time frames";

export interface PlaybookView {
  q: string;
  market: string;
  type: string;
  frame: string;
  sort: Sort;
  starred: boolean;
}

export function readPlaybookView(params: Record<string, string | string[] | undefined>): PlaybookView {
  const one = (k: string) => {
    const v = params[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const sort = SORTS.find(([k]) => k === one("sort"))?.[0] ?? "net";
  return { q: one("q"), market: one("market"), type: one("type"), frame: one("timeframe"), sort, starred: one("starred") === "1" };
}
