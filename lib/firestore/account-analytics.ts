import {readFinancialMutationToken} from "@/lib/firestore/import-financial-groups";
import "server-only";

import { AggregateField } from "firebase-admin/firestore";

import { getAdminDb } from "@/lib/firestore/admin";

/**
 * The two aggregations Pro needs and nothing else does.
 *
 * ─── Read-only, and kept out of trades.ts ─────────────────────────────────────────
 *
 * Neither function writes, and neither re-derives a figure a Trade already carries: both
 * sum the canonical persisted netPnlMinor that buildTrade produced and that every Trade
 * read reconciles. They live here rather than beside the account totals because they exist
 * for one view, and the module that owns what an account is worth should not grow a second
 * entrance every time a screen wants a different slice of it.
 *
 * ─── Failing closed ───────────────────────────────────────────────────────────────
 *
 * A Firestore aggregate needs an index, and an index can be absent, building, or dropped.
 * Every path below returns "unavailable" rather than nought when it cannot get an answer,
 * for the reason the account totals already give: nought is a claim about the trader's
 * account, and a missing index is a claim about ours. Pro draws the two states differently.
 */

export type GrossPnl =
  | { status: "available"; grossProfitMinor: number; grossLossMinor: number }
  | { status: "unavailable" };

function tradesCollection(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("trades");
}

/**
 * What the winners made and what the losers cost, separately.
 *
 * Net P&L is their difference and is already aggregated elsewhere; profit factor needs them
 * apart. Two sums over the same (accountId, netPnlMinor) index the outcome counts already
 * use, so this adds no index the product does not have.
 *
 * Gross loss is returned as a positive magnitude — the sum itself is negative, and every
 * caller wants the size of the hole rather than its sign.
 */
export async function accountGrossPnl(uid: string, accountId: string): Promise<GrossPnl> {
  if (!accountId) return { status: "available", grossProfitMinor: 0, grossLossMinor: 0 };

  const scoped = tradesCollection(uid).where("accountId", "==", accountId);

  try {
    for(let attempt=0;attempt<2;attempt++){
    const before=await readFinancialMutationToken(uid,accountId);
    const [wins, losses,all,known] = await Promise.all([
      scoped.where("netPnlMinor", ">", 0).aggregate({ sum: AggregateField.sum("netPnlMinor") }).get(),
      scoped.where("netPnlMinor", "<", 0).aggregate({ sum: AggregateField.sum("netPnlMinor") }).get(),
      scoped.count().get(),
      scoped.where("netPnlMinor","!=",null).count().get(),
    ]);

    if(await readFinancialMutationToken(uid,accountId)!==before)continue;
    if(!Number.isSafeInteger(all.data().count)||all.data().count<0||known.data().count!==all.data().count)return {status:"unavailable"};
    const profit = wins.data().sum;
    const loss = losses.data().sum;
    if (!Number.isSafeInteger(profit) || !Number.isSafeInteger(loss)) {
      console.error("[analytics] gross P&L returned invalid aggregate data");
      return { status: "unavailable" };
    }

    return { status: "available", grossProfitMinor: profit, grossLossMinor: Math.abs(loss) };
    }
    return {status:"unavailable"};
  } catch (error) {
    /* Field names only — never a uid, never a figure. */
    console.error(
      `[analytics] account gross P&L unavailable: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    return { status: "unavailable" };
  }
}

export type SetupPnl =
  | { status: "available"; rows: { setupId: string; netPnlMinor: number|null; trades: number }[] }
  | { status: "unavailable" };

/**
 * The most setups Pro will ask about in one render.
 *
 * Firestore has no GROUP BY, so this is one small aggregate per setup. The count is the
 * trader's own playbook rather than their trade history, so it is naturally small — but it
 * is bounded anyway, because a page render should never fan out without a ceiling.
 */
export const MAX_SETUPS_QUERIED = 24;

/**
 * What each setup made on this account.
 *
 * One count-and-sum per setup, run together. Trades with no setup are not counted under any
 * of them and are not invented into a bucket: a trade without a setup is a trade the trader
 * did not label, which is a different thing from one labelled "Other".
 *
 * If any single setup's query fails the whole result is unavailable rather than partial. A
 * chart that silently omitted one losing setup would flatter the account, which is the one
 * direction this must never fail in.
 */
export async function accountSetupPnl(
  uid: string,
  accountId: string,
  setupIds: readonly string[],
): Promise<SetupPnl> {
  if (!accountId || setupIds.length === 0) return { status: "available", rows: [] };

  const wanted = setupIds.slice(0, MAX_SETUPS_QUERIED);

  try {
    for(let attempt=0;attempt<2;attempt++){
    const before=await readFinancialMutationToken(uid,accountId);
    const rows = await Promise.all(
      wanted.map(async (setupId) => {
        const snapshot = await tradesCollection(uid)
          .where("accountId", "==", accountId)
          .where("setup.setupId", "==", setupId)
          .aggregate({
            trades: AggregateField.count(),
            net: AggregateField.sum("netPnlMinor"),
          })
          .get();

        const { trades, net } = snapshot.data();
        if (!Number.isSafeInteger(trades) || trades < 0 || !Number.isSafeInteger(net)) {
          throw new Error("setup aggregate returned invalid data");
        }
        const known=await tradesCollection(uid).where("accountId","==",accountId).where("setup.setupId","==",setupId).where("netPnlMinor","!=",null).count().get();
        if(!Number.isSafeInteger(known.data().count)||known.data().count<0||known.data().count>trades)throw new Error("Invalid known outcome count.");
        return { setupId, netPnlMinor: known.data().count===trades?net:null, trades };
      }),
    );

    if(await readFinancialMutationToken(uid,accountId)!==before)continue;
    return { status: "available", rows };
    }
    return {status:"unavailable"};
  } catch (error) {
    console.error(
      `[analytics] setup performance unavailable: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    return { status: "unavailable" };
  }
}
