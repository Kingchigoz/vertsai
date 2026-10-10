import "server-only";
import {readFinancialGroups,readFinancialMutationToken} from "@/lib/firestore/import-financial-groups";
import type {FinancialGroupRecord} from "@/lib/trading/financial-knowledge";

import { accountTradedSpan, listTradePage } from "@/lib/firestore/trades";
import type { Trade } from "@/lib/trading/trades";
import type { CalendarTradeRanges, TradedSpan } from "@/lib/trading/calendar";

/**
 * Every trade of one account in one month.
 *
 * ─── Why this is not one listTrades() call ─────────────────────────────────────────
 *
 * Because listTrades() has a hard cap and no way past it. A month is *usually* small
 * enough to fit under it, and "usually" is exactly the property that makes a bug like
 * this arrive late and silently: the calendar would be right for every trader until it
 * met an active one, and then it would simply stop adding some of their trades without
 * saying so. A calendar that quietly understates a month's P&L is worse than one that
 * refuses to load.
 *
 * So the month is drained through the cursor reader, which is what the rest of the
 * product uses to read history, and which establishes the end of a result set by reading
 * one document past the page rather than by guessing from its size.
 *
 * ─── The bound ─────────────────────────────────────────────────────────────────────
 *
 * Paging is not unbounded either. A month of one account has a realistic ceiling, and
 * MAX_PAGES sets a hard one so a pathological account cannot turn one page render into
 * hundreds of round trips. Reaching it is reported rather than hidden, so a caller can
 * say the month is partial instead of presenting a total that is missing trades.
 */

export const CALENDAR_TRADE_MAX_PAGES = 40;
export const CALENDAR_TRADE_PAGE_SIZE = 200;

export type MonthTrades =
  | { status: "complete"; trades: Trade[]; groups?:Map<string,FinancialGroupRecord>; groupReadUnavailable?:boolean }
  | { status: "unavailable"; reason: "limit" | "cursor-changed" | "read-failed" };

export type AccountTradedSpanRead =
  | { status: "complete"; span: TradedSpan | null }
  | { status: "unavailable" };

export interface CalendarTradeReads {
  month: MonthTrades;
  leadingEdge: MonthTrades;
  trailingEdge: MonthTrades;
}

/**
 * The account's trading span is useful classification data, never a reason to lose the
 * whole Calendar. A newly deployed composite index can remain BUILDING for several
 * minutes; a transient Firestore read can fail too. In either case the honest fallback
 * is to withhold "No trades" markers until the span is authoritative.
 */
export async function readAccountTradedSpan(
  uid: string,
  accountId: string,
): Promise<AccountTradedSpanRead> {
  try {
    return { status: "complete", span: await accountTradedSpan(uid, accountId) };
  } catch (error) {
    console.error(
      `[calendar] account trading span unavailable: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    return { status: "unavailable" };
  }
}

async function readMonthTradesOnce(
  uid: string,
  accountId: string,
  fromTradingDay: string,
  toTradingDay: string,
): Promise<MonthTrades> {
  const trades: Trade[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < CALENDAR_TRADE_MAX_PAGES; page += 1) {
    let result;
    try {
      result = await listTradePage(uid, {
        accountId,
        fromTradingDay,
        toTradingDay,
        limit: CALENDAR_TRADE_PAGE_SIZE,
        cursor,
      });
    } catch (error) {
      console.error(
        `[calendar] month trades unavailable: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
      return { status: "unavailable", reason: "read-failed" };
    }

    /*
     * A cursor can disappear if a Trade is deleted while the month is being paged.
     * listTradePage correctly restarts at the newest row for the Trades UI, but appending
     * that restarted page here would double-count the rows already collected. Fail the
     * aggregate read instead; a partial financial total must never be presented as final.
     */
    if (result.cursorMissing) {
      return { status: "unavailable", reason: "cursor-changed" };
    }

    trades.push(...result.trades);

    if (!result.nextCursor) {
      if(!trades.some(t=>t.financial?.groupRef))return {status:"complete",trades};
      const joined=await readFinancialGroups(uid,trades);
      return joined.status==="available"?{status:"complete",trades,groups:joined.groups}:{status:"complete",trades,groupReadUnavailable:true};
    }
    cursor = result.nextCursor;
  }

  return { status: "unavailable", reason: "limit" };
}

/**
 * Reads the displayed month and only the neighboring cells borrowed by its grid.
 *
 * The month owns its own 40-page allowance. Combining these ranges into one query would
 * let a busy neighboring date make an otherwise valid 8,000-trade month unavailable.
 * Reading the two disjoint edges separately avoids both that regression and a duplicate
 * read of the month. Each edge still uses the same fail-closed paging contract.
 */
export async function readCalendarTrades(
  uid: string,
  accountId: string,
  ranges: CalendarTradeRanges,
): Promise<CalendarTradeReads> {
  const empty = (): MonthTrades => ({ status: "complete", trades: [] });

  const [month, leadingEdge, trailingEdge] = await Promise.all([
    readMonthTrades(uid, accountId, ranges.month.from, ranges.month.to),
    ranges.leadingEdge
      ? readMonthTrades(uid, accountId, ranges.leadingEdge.from, ranges.leadingEdge.to)
      : Promise.resolve(empty()),
    ranges.trailingEdge
      ? readMonthTrades(uid, accountId, ranges.trailingEdge.from, ranges.trailingEdge.to)
      : Promise.resolve(empty()),
  ]);

  return { month, leadingEdge, trailingEdge };
}

/** Keep query completeness separate from a changing trade/group financial snapshot. */
export async function readMonthTrades(uid:string,accountId:string,fromTradingDay:string,toTradingDay:string):Promise<MonthTrades>{
 try{for(let attempt=0;attempt<2;attempt++){const before=await readFinancialMutationToken(uid,accountId),result=await readMonthTradesOnce(uid,accountId,fromTradingDay,toTradingDay);if(result.status!=="complete")return result;if(await readFinancialMutationToken(uid,accountId)===before)return result;}return {status:"unavailable",reason:"read-failed"};}catch{return {status:"unavailable",reason:"read-failed"};}
}
