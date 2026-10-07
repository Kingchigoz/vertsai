import "server-only";

import { readAccountFinance } from "@/lib/firestore/finance";
import { listTrades } from "@/lib/firestore/trades";
import {
  AROUND_DAYS,
  FINANCE_HEADLINE,
  eventsForAround,
  scopedFinanceSheet,
  splitAround,
  traderWideFinanceSheet,
  type AroundEvent,
  type FinanceWindow,
} from "@/lib/coach-finance";
import { addDays, type AccountScope, type FactSheet } from "@/lib/coach-room";
import type { TradingAccount } from "@/lib/trading/accounts";
import { todayIn } from "@/lib/trading/finance-period";

/**
 * Reading Vertsai Finance for the coach, once, when a conversation starts.
 *
 * Finance is read through its own repository (lib/firestore/finance), beneath the trader's own
 * uid, for the accounts the conversation's scope names and no others. Every figure is then
 * Finance's own (lib/coach-finance). The sheet is stored with the conversation, like its facts,
 * so opening or replying to the conversation never reads Finance again.
 *
 * Bounded: one account's Finance and at most AROUND_EVENTS_MAX windows of its trades for a
 * conversation about one account, or a summary per listed account for a trader-wide one.
 */

/** Most trades read around one payout or withdrawal; past it the window is not counted. */
const AROUND_TRADES_MAX = 200;

export async function financeEvidence(uid: string, scope: AccountScope, accounts: readonly TradingAccount[], window: FinanceWindow | null): Promise<FactSheet> {
  try {
    if (scope.kind === "account") {
      const account = accounts.find((a) => a.id === scope.account.id);
      if (!account) return unavailable();
      const records = await readAccountFinance(uid, account.id);
      const around: AroundEvent[] = await Promise.all(
        eventsForAround(account, records.entries).map(async (event) => {
          const trades = await listTrades(uid, { accountId: account.id, fromTradingDay: addDays(event.occurredOn, -AROUND_DAYS), toTradingDay: addDays(event.occurredOn, AROUND_DAYS), limit: AROUND_TRADES_MAX });
          return { event, ...splitAround(event, trades), truncated: trades.length >= AROUND_TRADES_MAX };
        }),
      );
      return scopedFinanceSheet(account, records, window, around, todayIn(account.timezone));
    }
    const listed = scope.accounts.map((s) => accounts.find((a) => a.id === s.id)).filter((a): a is TradingAccount => a !== undefined);
    const read = await Promise.all(listed.map(async (account) => ({ account, records: await readAccountFinance(uid, account.id) })));
    const sheet = traderWideFinanceSheet(read, todayIn(listed[0]?.timezone ?? "UTC"));
    if (scope.total > scope.accounts.length) sheet.gaps.push("Finance on accounts beyond the ones listed isn't shown here.");
    return sheet;
  } catch (error) {
    /* Finance unreadable must never stop a conversation, and must never read as "no payouts". */
    console.error("[coach] could not read Finance for a conversation", error instanceof Error ? error.name : "unknown");
    return unavailable();
  }
}

function unavailable(): FactSheet {
  return { headline: FINANCE_HEADLINE, sections: [], gaps: ["Vertsai couldn't read Finance when this conversation started, so nothing about payouts, withdrawals or costs is known here."] };
}
