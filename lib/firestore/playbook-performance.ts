import "server-only";

import { listTradesForSetup } from "@/lib/firestore/trades";
import { listAttachments, signPreviews, tradeScope } from "@/lib/firestore/screenshots";
import { boundSetupPerformance, SETUP_STATS_CAP, type BoundedSetupPerformance } from "@/lib/trading/playbook-stats";
import type { Trade } from "@/lib/trading/trades";

/**
 * A setup's performance, read from the trades filed under it.
 *
 * Built on the Trades repository's own public reader, unchanged: one query per setup,
 * returning fully validated trades, so every figure here is the same canonical net
 * result the rest of the product shows. Nothing is stored or aggregated elsewhere.
 *
 * ─── Bounded, and honest at the bound ──────────────────────────────────────────────
 *
 * The read asks for one trade more than SETUP_STATS_CAP. If that extra trade arrives,
 * the setup has more history than this reads, and the statistics are withheld as
 * incomplete rather than computed from the newest slice and shown as though they were
 * the whole record (see boundSetupPerformance). A single query is also a single
 * consistent snapshot, so the figures for one setup never mix two moments.
 */
export type SetupPerformanceRead = BoundedSetupPerformance<Trade> | { status: "unavailable" };

export async function readSetupPerformance(uid: string, setupId: string): Promise<SetupPerformanceRead> {
  try {
    const trades = await listTradesForSetup(uid, setupId, SETUP_STATS_CAP + 1);
    return boundSetupPerformance(trades, SETUP_STATS_CAP);
  } catch (error) {
    console.error(
      `[playbook] performance unavailable for ${setupId}: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    return { status: "unavailable" };
  }
}

/** Every setup on the page, in parallel. A failure is that setup's alone. */
export async function readPlaybookPerformance(
  uid: string,
  setupIds: readonly string[],
): Promise<Map<string, SetupPerformanceRead>> {
  const reads = await Promise.all(setupIds.map((id) => readSetupPerformance(uid, id)));
  return new Map(setupIds.map((id, index) => [id, reads[index]!]));
}

/**
 * The first screenshot of each trade, signed, for the Example Trades list.
 *
 * Read-only use of the Trades screenshot store: the trade's own first chart, in the
 * order the trader arranged them. A trade without one simply has no thumbnail.
 */
export async function firstTradeScreenshots(
  uid: string,
  trades: readonly Pick<Trade, "id">[],
): Promise<Map<string, string>> {
  const firsts = await Promise.all(
    trades.map(async (trade) => {
      try {
        const shots = await listAttachments(tradeScope(uid, trade.id));
        const first = [...shots].sort((a, b) => a.position - b.position)[0];
        return first ? { tradeId: trade.id, shot: first } : null;
      } catch {
        return null;
      }
    }),
  );

  const present = firsts.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  const signed = await signPreviews(present.map((entry) => entry.shot));

  const byTrade = new Map<string, string>();
  for (const entry of present) {
    const url = signed.get(entry.shot.id);
    if (url) byTrade.set(entry.tradeId, url);
  }
  return byTrade;
}
