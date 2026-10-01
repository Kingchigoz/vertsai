import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getRequestSessionUser } from "@/lib/auth/session";
import { getAccount, listAccounts } from "@/lib/firestore/accounts";
import { readAccountFinance, type AccountFinance } from "@/lib/firestore/finance";
import { getScopePreference, getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme, type Theme } from "@/lib/theme";
import type { TradingAccount } from "@/lib/trading/accounts";
import { isRecordId } from "@/lib/trading/finance";
import { partitionByCurrency } from "@/lib/trading/finance-metrics";
import {
  parsePeriodKey,
  resolvePeriod,
  todayIn,
  type FinancePeriod,
  type FinancePeriodKey,
} from "@/lib/trading/finance-period";

import { FINANCE_TABS, financeHref, tabsFor, type FinanceTab } from "./finance-tabs";

export { FINANCE_TABS, type FinanceTab };

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : Array.isArray(value) ? (value[0] ?? "") : "";

export interface FinanceContext {
  uid: string;
  theme: Theme;
  account: TradingAccount;
  /**
   * Every one of the trader's accounts, read once and only when a screen asks: the
   * illustrated first-run's selector, and telling an empty account from a trader who has
   * not started Finance. A tab that needs only its own account never pays for the list.
   */
  allAccounts: () => Promise<TradingAccount[]>;
  period: FinancePeriod;
  today: string;
  params: Params;
  /** A Finance URL that keeps the selected account and period unless told otherwise. */
  href: (tab: FinanceTab, next?: { account?: string; period?: FinancePeriodKey; extra?: Record<string, string> }) => string;
  /** The named account's records, already on their way while the account itself was read. */
  pendingFinance: Promise<AccountFinance> | null;
}

/** The account a Finance screen is about, when there is no account named in the URL. */
export function defaultAccount(accounts: readonly TradingAccount[], scope: Awaited<ReturnType<typeof getScopePreference>>): TradingAccount | undefined {
  return (
    (scope.kind === "account" ? accounts.find((candidate) => candidate.id === scope.accountId) : undefined) ??
    accounts.find((candidate) => candidate.status === "active") ??
    accounts[0]
  );
}

/**
 * Which account Finance is about, and for what period.
 *
 * Always exactly one account. It is the one named in the URL if the trader owns it, read as
 * that one document beneath their uid; otherwise the single account their workspace scope is
 * set to; otherwise their first active account. Only the fallback reads the whole list,
 * because only it has to choose. There is no multi-account state to fall back to.
 *
 * The account and period travel in every Finance link, so switching tabs never loses them
 * and any Finance view can be reloaded or shared exactly as it was. The persistent shell
 * around these screens (the (workspace) layout) resolves the same account from the same
 * URL with the same fallback, so the two always agree.
 */
export async function resolveFinanceContext(
  searchParams: Promise<Params>,
  loginPath: string,
): Promise<FinanceContext | { uid: string; theme: Theme; accounts: [] }> {
  const user = await getRequestSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(loginPath)}`);

  const [params, cookieStore] = await Promise.all([searchParams, cookies()]);
  const cookieTheme = cookieStore.get(THEME_COOKIE)?.value;
  const requested = one(params.account);

  /*
   * The ledger needs only the uid and the account id, so it is read alongside the account
   * rather than after it. Both reads sit beneath this trader's uid: an id that is not one of
   * their accounts finds nothing there, and that read is simply not used.
   */
  const pending = isRecordId(requested) ? readAccountFinance(user.uid, requested) : null;
  pending?.catch(() => {});

  const [named, storedTheme] = await Promise.all([
    isRecordId(requested) ? getAccount(user.uid, requested) : Promise.resolve(null),
    readTheme(cookieTheme) ? Promise.resolve(null) : getThemePreference(user.uid),
  ]);
  const theme = resolveTheme(cookieTheme, storedTheme);

  let list: Promise<TradingAccount[]> | null = null;
  const allAccounts = () => (list ??= listAccounts(user.uid));

  let account = named ?? undefined;
  if (!account) {
    const [accounts, scope] = await Promise.all([allAccounts(), getScopePreference(user.uid)]);
    if (accounts.length === 0) return { uid: user.uid, theme, accounts: [] };
    account = defaultAccount(accounts, scope)!;
  }

  const today = todayIn(account.timezone);
  const periodKey = parsePeriodKey(one(params.period));
  const period = resolvePeriod(periodKey, today);
  const selected = account;

  const href: FinanceContext["href"] = (tab, next = {}) =>
    financeHref(tab, { account: next.account ?? selected.id, period: next.period ?? period.key, extra: next.extra });

  return {
    uid: user.uid,
    theme,
    account,
    allAccounts,
    period,
    today,
    params,
    href,
    pendingFinance: named && pending ? pending : null,
  };
}

/**
 * A Finance tab the selected account does not have (Payouts on a personal account,
 * Evaluations on a funded one) is never rendered. It goes to that account's Overview,
 * keeping the account and period. A server redirect replaces the history entry, so Back does
 * not loop.
 */
export function requireTab(ctx: FinanceContext, tab: FinanceTab): void {
  if (!tabsFor(ctx.account.capitalKind).includes(tab)) redirect(ctx.href("overview"));
}

export function paramOf(params: Params, key: string): string {
  return one(params[key]);
}

export function isFinanceContext(value: Awaited<ReturnType<typeof resolveFinanceContext>>): value is FinanceContext {
  return "account" in value;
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
  const data = await (ctx.pendingFinance ?? readAccountFinance(ctx.uid, ctx.account.id));
  const { counted, mismatched } = partitionByCurrency(data.entries, ctx.account.currency);
  return {
    ...data,
    entries: counted,
    allocations: data.allocations.filter((a) => a.currency === ctx.account.currency),
    excludedCount: mismatched.length + data.malformedCount,
  };
}
