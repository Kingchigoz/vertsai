/*
 * Synthetic trade histories for the Insights tests: deterministic (seeded), with patterns planted
 * on purpose so a test can say exactly what Insights should and should not find.
 */

import type { SourceAccount, SourceTrade } from "../../lib/insights/dataset.ts";

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Plan {
  seed: number;
  days: number;
  perDay: [number, number];
  /** Result of one trade in minor units, given what Vertsai knows about it. */
  outcome: (info: { weekday: number; index: number; afterLoss: boolean; hour: number; symbol: string; direction: "long" | "short"; setupId: string | null; dayNumber: number }, r: () => number) => number;
  accountId?: string;
  capitalKind?: SourceTrade["capitalKind"];
  currency?: string;
  symbols?: string[];
  setups?: (string | null)[];
  start?: string;
}

/** Weekdays only, from `start`, with `perDay` trades a day opened from 09:30 New York time. */
export function history(plan: Plan): SourceTrade[] {
  const r = rng(plan.seed);
  const trades: SourceTrade[] = [];
  const day = new Date(`${plan.start ?? "2026-03-02"}T00:00:00Z`);
  let made = 0;
  let n = 0;
  while (made < plan.days) {
    const weekday = (day.getUTCDay() + 6) % 7;
    if (weekday < 5) {
      const date = day.toISOString().slice(0, 10);
      const count = plan.perDay[0] + Math.floor(r() * (plan.perDay[1] - plan.perDay[0] + 1));
      let lastNet = 0;
      for (let index = 0; index < count; index += 1) {
        /* 09:30 New York (EDT, UTC-4) plus 25 minutes per trade. */
        const open = new Date(`${date}T13:30:00Z`);
        open.setUTCMinutes(open.getUTCMinutes() + index * 25);
        const close = new Date(open.getTime() + 8 * 60_000);
        const symbols = plan.symbols ?? ["ES", "NQ"];
        const symbol = symbols[Math.floor(r() * symbols.length)]!;
        const direction = r() < 0.5 ? "long" : "short";
        const setups = plan.setups ?? [null];
        const setupId = setups[Math.floor(r() * setups.length)] ?? null;
        const hour = 9 + Math.floor((30 + index * 25) / 60);
        const net = Math.round(plan.outcome({ weekday, index, afterLoss: index > 0 && lastNet < 0, hour, symbol, direction, setupId, dayNumber: made }, r));
        lastNet = net;
        n += 1;
        trades.push({
          id: `${plan.accountId ?? "acc"}-t${String(n).padStart(4, "0")}`,
          accountId: plan.accountId ?? "acc",
          capitalKind: plan.capitalKind ?? "cash",
          currency: plan.currency ?? "USD",
          status: "closed",
          direction,
          symbol,
          tradingDay: date,
          openTradingDay: date,
          openedAt: open.toISOString(),
          closedAt: close.toISOString(),
          netPnlMinor: net,
          setup: setupId ? { setupId } : null,
        });
      }
      made += 1;
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return trades;
}

export const NY: SourceAccount = { id: "acc", timezone: "America/New_York" };

/** A trade's result with no pattern at all: a coin flip with a modest edge and noisy size. */
export const noise = (r: () => number) => (r() < 0.52 ? 1 : -1) * (5_000 + Math.round(r() * 10_000));
