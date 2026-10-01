import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { readAccountFinance } from "@/lib/firestore/finance";
import { getScopePreference, getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme, type Theme } from "@/lib/theme";
import type { TradingAccount } from "@/lib/trading/accounts";
import { partitionByCurrency } from "@/lib/trading/finance-metrics";
import {
  parsePeriodKey,
  resolvePeriod,
  todayIn,
  type FinancePeriod,
  type FinancePeriodKey,
} from "@/lib/trading/finance-period";

import { FINANCE_TABS, tabAfterSwitch, tabsFor, type FinanceTab } from "./finance-tabs";

export { FINANCE_TABS, type FinanceTab };

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : Array.isArray(value) ? (value[0] ?? "") : "";

export interface FinanceContext {
  uid: string;
  theme: Theme;
  accounts: TradingAccount[];
  account: TradingAccount;
  period: FinancePeriod;
  today: string;
  params: Params;
  /** A Finance URL that keeps the selected account and period unless told otherwise. */
  href: (tab: FinanceTab, next?: { account?: string; period?: FinancePeriodKey; extra?: Record<string, string> }) => string;
}

/**
 * Which account Finance is about, and for what period.
 *
 * Always exactly one account. It is the one named in the URL if the trader owns it;
 * otherwise the single account their workspace scope is set to; otherwise their first
 * active account. There is no multi-account state to fall back to, by design.
 *
 * The account and period travel in every Finance link, so switching tabs never loses them
 * and any Finance view can be reloaded or shared exactly as it was.
 */
export async function resolveFinanceContext(
  searchParams: Promise<Params>,
  loginPath: string,
): Promise<FinanceContext | { uid: string; theme: Theme; accounts: [] }> {
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(loginPath)}`);

  const [params, accounts, cookieStore] = await Promise.all([searchParams, listAccounts(user.uid), cookies()]);
  const cookieTheme = cookieStore.get(THEME_COOKIE)?.value;
  const theme = resolveTheme(cookieTheme, readTheme(cookieTheme) ? null : await getThemePreference(user.uid));

  if (accounts.length === 0) return { uid: user.uid, theme, accounts: [] };

  const requested = one(params.account);
  let account = accounts.find((candidate) => candidate.id === requested);
  if (!account) {
    const scope = await getScopePreference(user.uid);
    account =
      (scope.kind === "account" ? accounts.find((candidate) => candidate.id === scope.accountId) : undefined) ??
      accounts.find((candidate) => candidate.status === "active") ??
      accounts[0];
  }

  const today = todayIn(account.timezone);
  const periodKey = parsePeriodKey(one(params.period));
  const period = resolvePeriod(periodKey, today);

  const href: FinanceContext["href"] = (tab, next = {}) => {
    const query = new URLSearchParams();
    query.set("account", next.account ?? account.id);
    const nextPeriod = next.period ?? period.key;
    if (nextPeriod !== "this-year") query.set("period", nextPeriod);
    for (const [key, value] of Object.entries(next.extra ?? {})) query.set(key, value);
    return `${FINANCE_TABS.find((t) => t.id === tab)!.path}?${query.toString()}`;
  };

  return { uid: user.uid, theme, accounts, account, period, today, params, href };
}

/**
 * A Finance tab the selected account does not have — Payouts on an evaluation, Evaluations
 * on a funded account — is never rendered. It goes to that account's Overview, keeping the
 * account and period. A server redirect replaces the history entry, so Back does not loop.
 */
export function requireTab(ctx: FinanceContext, tab: FinanceTab): void {
  if (!tabsFor(ctx.account.capitalKind).includes(tab)) redirect(ctx.href("overview"));
}

export function paramOf(params: Params, key: string): string {
  return one(params[key]);
}

export function isFinanceContext(value: Awaited<ReturnType<typeof resolveFinanceContext>>): value is FinanceContext {
  return value.accounts.length > 0;
}

/**
 * The tabs and selector links for one Finance screen, each keeping account and period.
 * Only the selected account's own tabs are offered, and switching account keeps the tab
 * when the next account has it and lands on Overview when it does not.
 */
export function shellLinks(ctx: FinanceContext, tab: FinanceTab) {
  const kindOf = (id: string) => ctx.accounts.find((a) => a.id === id)?.capitalKind ?? ctx.account.capitalKind;
  return {
    tab,
    tabs: tabsFor(ctx.account.capitalKind).map((id) => ({ id, label: FINANCE_TABS.find((t) => t.id === id)!.label, href: ctx.href(id) })),
    accountHref: (next: { account: string }) => ctx.href(tabAfterSwitch(tab, kindOf(next.account)), { account: next.account }),
    periodHref: (key: FinancePeriodKey) => ctx.href(tab, { period: key }),
  };
}

/**
 * One account's Finance records, with anything unusable set aside and counted.
 *
 * A record in a currency other than the account's (possible only if the data was edited
 * outside the app, since the account's currency is locked once records exist) is kept out
 * of every figure, as is a record that could not be read at all. Both are counted so the
 * page can say so rather than showing totals that silently skip them.
 */
export async function loadFinance(ctx: FinanceContext) {
  const data = await readAccountFinance(ctx.uid, ctx.account.id);
  const { counted, mismatched } = partitionByCurrency(data.entries, ctx.account.currency);
  return {
    ...data,
    entries: counted,
    allocations: data.allocations.filter((a) => a.currency === ctx.account.currency),
    excludedCount: mismatched.length + data.malformedCount,
  };
}
