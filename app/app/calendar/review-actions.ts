"use server";

import { getSessionUser } from "@/lib/auth/session";
import { getAccount } from "@/lib/firestore/accounts";
import { readMonthTrades } from "@/lib/firestore/calendar-month";
import { readDayReviews } from "@/lib/server/day-reviews";
import { isTradingDay } from "@/lib/trading/trading-day";

/** Read only the selected day's actual owned trades, within the paged reader's bound. */
export async function readDayReviewsAction(accountId: string, day: string): Promise<Record<string, "yes" | "partly" | "no" | null>> {
  const user = await getSessionUser();
  if (!user) throw new Error("Day reviews unavailable");
  if (typeof accountId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(accountId) || !isTradingDay(day)) throw new Error("Day reviews unavailable");
  if (!await getAccount(user.uid, accountId)) throw new Error("Day reviews unavailable");
  const read = await readMonthTrades(user.uid, accountId, day, day);
  if (read.status !== "complete") throw new Error("Day reviews unavailable");
  const trades = read.trades.filter((trade) => trade.accountId === accountId && trade.tradingDay === day);
  return Object.fromEntries(await readDayReviews(user.uid, trades));
}
