import "server-only";

import { listAccounts } from "@/lib/firestore/accounts";
import { setConversationFinance } from "@/lib/firestore/coach-conversations";
import { readAccountFinance } from "@/lib/firestore/finance";
import { getTrade, listTrades } from "@/lib/firestore/trades";
import { AROUND_DAYS, FINANCE_HEADLINE, eventsForAround, scopedFinanceSheet, splitAround, type AroundEvent, type FinanceWindow } from "@/lib/coach-finance";
import { financeRelevant, resolveFinanceAccount, type ResolvableAccount } from "@/lib/coach-finance-intent";
import { addDays, type Conversation, type FactSheet } from "@/lib/coach-room";
import type { TradingAccount } from "@/lib/trading/accounts";
import { todayIn } from "@/lib/trading/finance-period";

/**
 * Vertsai Finance for a coach reply: read only when it is needed, for one account only.
 *
 * Called once per reply, after the reply has been reserved (lib/coach-reply), so a request that
 * will not reach the model reads nothing. In order:
 *
 *   1. relevant?   the trader's latest message makes Finance relevant (lib/coach-finance-intent),
 *                  or it answers the coach's "which account?". Otherwise nothing is read, and any
 *                  Finance the conversation already has stays as it is.
 *   2. which?      a conversation about one account: that account. Otherwise the account the
 *                  trader named, among the conversation's own accounts. If Vertsai can't tell,
 *                  nothing is read: the conversation records that the coach should ask.
 *   3. read        that account's Finance, through Finance's own repository beneath the trader's
 *                  uid, unless the conversation already holds it. Stored on the conversation, so
 *                  later messages reuse it and never read again.
 *
 * Gemini decides none of this: no step reads what the model wrote. The coach is only ever given
 * one account's Finance; naming another account replaces it.
 */

/** One line per decision: what happened, never which account or what it holds. */
const note = (outcome: string) => console.info(`[coach] finance: ${outcome}`);

/** Most trades read around one payout or withdrawal; past it the window is not counted. */
const AROUND_TRADES_MAX = 200;

export async function financeForReply(uid: string, conversation: Conversation): Promise<Conversation> {
  const scope = conversation.accountScope;
  const latest = conversation.messages.at(-1);
  /* A conversation from before account scopes is coached exactly as it was. */
  if (!scope || !latest || latest.role !== "trader") return conversation;

  const answeringAsk = conversation.financeAsk !== null && conversation.financeAsk !== latest.id;
  if (!financeRelevant(latest.text) && !answeringAsk) return conversation;

  let account: TradingAccount | undefined;
  if (scope.kind === "account") {
    account = (await listAccounts(uid)).find((a) => a.id === scope.account.id);
  } else {
    const listed = new Set(scope.accounts.map((a) => a.id));
    const own = (await listAccounts(uid)).filter((a) => listed.has(a.id));
    const resolvable: ResolvableAccount[] = own.map((a) => ({ id: a.id, name: a.name, capitalKind: a.capitalKind, archived: a.status === "archived" }));
    const traderWords = conversation.messages.filter((m) => m.role === "trader").map((m) => m.text).reverse();
    const resolved = resolveFinanceAccount(traderWords, resolvable);
    if (resolved.kind === "ambiguous") {
      if (conversation.financeAsk === latest.id) return conversation;
      note("account unclear, asking; nothing read");
      await setConversationFinance(uid, conversation.id, { financeAsk: latest.id });
      return { ...conversation, financeAsk: latest.id };
    }
    account = own.find((a) => a.id === resolved.accountId);
  }
  if (!account) return { ...conversation, ...unavailableFor(scope.kind === "account" ? scope.account.id : null) };

  if (conversation.financeAccountId === account.id && conversation.finance) {
    note("already held for this account; nothing read");
    if (conversation.financeAsk === null) return conversation;
    await setConversationFinance(uid, conversation.id, { financeAsk: null });
    return { ...conversation, financeAsk: null };
  }

  try {
    const finance = await readFinance(uid, account, await windowFor(uid, conversation));
    const update = { finance, financeAccountId: account.id, financeAt: new Date().toISOString(), financeAsk: null } as const;
    await setConversationFinance(uid, conversation.id, update);
    note(`read one account (${scope.kind === "account" ? "known from the conversation" : "named by the trader"})`);
    return { ...conversation, ...update };
  } catch (error) {
    /* Finance unreadable never stops a reply and never reads as "no payouts"; it is not stored, so the next ask tries again. */
    console.error("[coach] finance: could not read one account", error instanceof Error ? error.name : "unknown");
    return { ...conversation, ...unavailableFor(account.id) };
  }
}

async function readFinance(uid: string, account: TradingAccount, window: FinanceWindow | null): Promise<FactSheet> {
  const records = await readAccountFinance(uid, account.id);
  const around: AroundEvent[] = await Promise.all(
    eventsForAround(account, records.entries).map(async (event) => {
      const trades = await listTrades(uid, { accountId: account.id, fromTradingDay: addDays(event.occurredOn, -AROUND_DAYS), toTradingDay: addDays(event.occurredOn, AROUND_DAYS), limit: AROUND_TRADES_MAX });
      return { event, ...splitAround(event, trades), truncated: trades.length >= AROUND_TRADES_MAX };
    }),
  );
  return scopedFinanceSheet(account, records, window, around, todayIn(account.timezone));
}

/** The dates the conversation is about, for placing Finance events around them. None for a trader-wide one. */
async function windowFor(uid: string, conversation: Conversation): Promise<FinanceWindow | null> {
  const subject = conversation.subject;
  if (subject.kind === "day") return { from: subject.tradingDay, to: subject.tradingDay, noun: "day" };
  if (subject.kind === "week") return { from: subject.weekStart, to: addDays(subject.weekStart, 6), noun: "week" };
  if (subject.kind === "trade") {
    const trade = await getTrade(uid, subject.tradeId).catch(() => null);
    return trade ? { from: trade.tradingDay, to: trade.tradingDay, noun: "trade" } : null;
  }
  return null;
}

function unavailableFor(accountId: string | null): Pick<Conversation, "finance" | "financeAccountId" | "financeAt" | "financeAsk"> {
  return {
    finance: { headline: FINANCE_HEADLINE, sections: [], gaps: ["Vertsai couldn't read Finance for this account just now, so nothing about payouts, withdrawals or costs is known here."] },
    financeAccountId: accountId ?? "unavailable",
    financeAt: new Date().toISOString(),
    financeAsk: null,
  };
}
