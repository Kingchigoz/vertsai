/**
 * Reset after a loss.
 *
 * Situation: a closed trade with a known losing result. Followed: no new trade opened on that
 * account in the `minutes` after it closed. Missed: one did. Pending: the window has not passed
 * yet and nothing has opened. Trades that were already open before the loss closed are not a
 * reaction to it and are ignored. A closed trade whose result is unknown is not known to be a
 * loss, so it is counted as unjudged rather than guessed either way.
 *
 * Per account, as Insights measures "the trade after a loss": a loss on one account and a trade on
 * another are different sessions with different rules.
 */

import type { DevTrade } from "../trades.ts";
import type { FocusRule, Situation } from "../types.ts";
import { addTrade, byAnchor, earliest, emptyGroup, finish, type Evaluator } from "./shared.ts";

type Rule = Extract<FocusRule, { family: "post-loss-reset" }>;

/** The first trade in `list` (opening order) that opened at or after `ms`, other than `except`. */
function firstOpenedFrom(list: readonly DevTrade[], ms: number, except: string): DevTrade | null {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.openedMs < ms) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < list.length; i += 1) if (list[i]!.id !== except) return list[i]!;
  return null;
}

export const postLossReset: Evaluator<Rule> = {
  family: "post-loss-reset",
  situations(rule, ctx) {
    const byAccount = new Map<string, DevTrade[]>();
    for (const t of ctx.trades) {
      const list = byAccount.get(t.accountId);
      if (list) list.push(t);
      else byAccount.set(t.accountId, [t]);
    }
    const windowMs = rule.minutes * 60_000;
    const now = ctx.now.getTime();
    const situations: Situation[] = [];
    let unjudged = 0;
    let pendingUntil: string | null = null;
    for (const [accountId, list] of byAccount) {
      for (const loss of list) {
        if (loss.status !== "closed" || loss.closedMs === null) continue;
        if (loss.netPnlMinor === null) {
          unjudged += 1;
          continue;
        }
        if (loss.netPnlMinor >= 0) continue;
        const next = firstOpenedFrom(list, loss.closedMs, loss.id);
        const end = loss.closedMs + windowMs;
        const gap = next ? Math.floor((next.openedMs - loss.closedMs) / 60_000) : null;
        let status: Situation["status"];
        if (next && next.openedMs <= end) status = "missed";
        else if (now < end) {
          status = "pending";
          pendingUntil = earliest(pendingUntil, new Date(end).toISOString());
        } else status = "followed";
        situations.push({
          key: `L-${loss.id}`,
          accountId,
          anchor: loss.closedAt!,
          day: loss.tradingDay,
          status,
          tradeIds: next ? [loss.id, next.id] : [loss.id],
          detail: { family: "post-loss-reset", lossTradeId: loss.id, nextTradeId: next?.id ?? null, gapMinutes: gap },
        });
      }
    }
    return { situations: situations.sort(byAnchor), unjudged, pendingUntil };
  },
  outcome(rule, situations, ctx) {
    const byId = new Map(ctx.trades.map((t) => [t.id, t]));
    const followed = emptyGroup("Next trade after a reset");
    const missed = emptyGroup(`Next trade within ${rule.minutes} minutes`);
    let unknownResults = 0;
    for (const s of situations) {
      if (s.detail.family !== "post-loss-reset" || !s.detail.nextTradeId || s.status === "pending") continue;
      const next = byId.get(s.detail.nextTradeId);
      if (!next) continue;
      if (!addTrade(s.status === "followed" ? followed : missed, next)) unknownResults += 1;
    }
    return { followed: finish(followed), missed: finish(missed), unknownResults };
  },
};
