/**
 * The two session focuses: keeping a session to a number of trades, and keeping an hour clear.
 *
 * A session is one account's trades on one opening trading day, on that account's own clock and
 * day boundary. Its anchor is its first trade's opening time. A session can be missed the moment
 * the trade that breaks the rule is taken; it can only be followed once its trading day is over,
 * because until then another trade could still come.
 */

import { currentTradingDay, sessionsOf, type DevTrade } from "../trades.ts";
import { DIRECTIVE } from "../directive.ts";
import type { FocusRule, Situation } from "../types.ts";
import { addTrade, byAnchor, earliest, emptyGroup, finish, type Evaluator, type EvaluatorContext, type EvaluatorResult } from "./shared.ts";

type LimitRule = Extract<FocusRule, { family: "session-limit" }>;
type WindowRule = Extract<FocusRule, { family: "time-window" }>;

function sessionSituations(ctx: EvaluatorContext, judge: (session: readonly DevTrade[]) => { broken: boolean; detail: Situation["detail"] }): EvaluatorResult {
  const today = new Map<string, string>();
  const situations: Situation[] = [];
  let pendingUntil: string | null = null;
  for (const session of sessionsOf(ctx.trades)) {
    const first = session[0]!;
    const account = ctx.accounts.get(first.accountId);
    if (!account) continue;
    if (!today.has(account.id)) today.set(account.id, currentTradingDay(account, ctx.now));
    const { broken, detail } = judge(session);
    const over = first.openTradingDay < today.get(account.id)!;
    const status: Situation["status"] = broken ? "missed" : over ? "followed" : "pending";
    if (status === "pending") pendingUntil = earliest(pendingUntil, new Date(ctx.now.getTime() + DIRECTIVE.pendingRecheckMs).toISOString());
    situations.push({
      key: `S-${first.accountId}-${first.openTradingDay}`,
      accountId: first.accountId,
      anchor: first.openedAt,
      day: first.openTradingDay,
      status,
      tradeIds: session.map((t) => t.id),
      detail,
    });
  }
  return { situations: situations.sort(byAnchor), unjudged: 0, pendingUntil };
}

const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
export const windowLabel = (hour: number) => `${hourLabel(hour)}-${hourLabel((hour + 1) % 24)}`;

export const sessionLimit: Evaluator<LimitRule> = {
  family: "session-limit",
  situations(rule, ctx) {
    return sessionSituations(ctx, (session) => ({ broken: session.length > rule.maxTrades, detail: { family: "session-limit", trades: session.length } }));
  },
  outcome(rule, situations, ctx) {
    const byId = new Map(ctx.trades.map((t) => [t.id, t]));
    const within = emptyGroup(`Trades 1 to ${rule.maxTrades} of a session`);
    const past = emptyGroup(`Trades past the ${ordinal(rule.maxTrades)}`);
    let unknownResults = 0;
    for (const s of situations) {
      if (s.status === "pending") continue;
      s.tradeIds.forEach((id, i) => {
        const trade = byId.get(id);
        if (trade && !addTrade(i < rule.maxTrades ? within : past, trade)) unknownResults += 1;
      });
    }
    return { followed: finish(within), missed: finish(past), unknownResults };
  },
};

export const timeWindow: Evaluator<WindowRule> = {
  family: "time-window",
  situations(rule, ctx) {
    return sessionSituations(ctx, (session) => {
      const inWindow = session.filter((t) => t.openHour === rule.hour).length;
      return { broken: inWindow > 0, detail: { family: "time-window", trades: session.length, inWindow } };
    });
  },
  outcome(rule, situations, ctx) {
    const byId = new Map(ctx.trades.map((t) => [t.id, t]));
    const outside = emptyGroup(`Trades outside ${windowLabel(rule.hour)}`);
    const inside = emptyGroup(`Trades opened ${windowLabel(rule.hour)}`);
    let unknownResults = 0;
    for (const s of situations) {
      if (s.status === "pending") continue;
      for (const id of s.tradeIds) {
        const trade = byId.get(id);
        if (trade && !addTrade(trade.openHour === rule.hour ? inside : outside, trade)) unknownResults += 1;
      }
    }
    return { followed: finish(outside), missed: finish(inside), unknownResults };
  },
};

export function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}
