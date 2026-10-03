import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { FinanceWorkspace } from "@/components/app/finance/FinanceWorkspace";
import { getRequestSessionUser } from "@/lib/auth/session";
import {
  getRequestAccounts,
  getRequestFinanceStarted,
  getRequestScopePreference,
  getRequestThemePreference,
} from "@/lib/firestore/request-reads";
import { presenceTag } from "@/lib/presence-server";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";

import { defaultAccount } from "../finance-context";

/**
 * The Finance workspace: one place with tabs, not six pages.
 *
 * This layout renders when Finance is entered and stays mounted while the trader moves
 * between Overview, Transactions, Payouts or Withdrawals, Evaluations and Allocation, so the
 * mountain, heading, selectors and tab row never disappear between tabs. Each tab's figures
 * are still read fresh by its own page on every visit; nothing financial is read or cached
 * here. What is read here is what the workspace itself needs: the trader's accounts, which
 * one to show when the URL names none, and whether they have started Finance at all.
 *
 * Those two facts decide the composition (finance-tabs' financeComposition), and the
 * workspace draws it — including the illustrated first-run, which it owns rather than each
 * page drawing its own. So a trader with no account, or with none started, never sees a
 * loading frame between the first-run and the same first-run when the address changes.
 *
 * Every read goes through the request's own cache: the page inside renders in the same
 * request when Finance is entered and asks the same questions, and is answered without a
 * second read. Nothing is kept beyond the request.
 *
 * It lives in a route group so that app/app/finance/loading.tsx sits outside it: entering
 * Finance shows that boundary while this reads, and a tab change shows only
 * (workspace)/loading.tsx inside the workspace. The group changes no URL. A Finance write
 * revalidates "/app/finance" as a layout, so after any change this reads again.
 */
export default async function FinanceWorkspaceLayout({ children }: { children: React.ReactNode }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Ffinance");

  const [accounts, cookieStore] = await Promise.all([getRequestAccounts(user.uid), cookies()]);
  const cookieTheme = cookieStore.get(THEME_COOKIE)?.value;
  const storedTheme = readTheme(cookieTheme) ? Promise.resolve(null) : getRequestThemePreference(user.uid);

  if (accounts.length === 0) {
    /* No accounts: every Finance address is the first-run that sends the trader to create one. */
    return (
      <FinanceWorkspace theme={resolveTheme(cookieTheme, await storedTheme)} accounts={[]} defaultAccountId={null} started={false} presenceTag={presenceTag(user.uid)}>
        {children}
      </FinanceWorkspace>
    );
  }

  const [scope, started, theme] = await Promise.all([
    getRequestScopePreference(user.uid),
    getRequestFinanceStarted(user.uid),
    storedTheme,
  ]);

  return (
    <FinanceWorkspace
      theme={resolveTheme(cookieTheme, theme)}
      accounts={accounts}
      defaultAccountId={defaultAccount(accounts, scope)?.id ?? null}
      started={started}
      presenceTag={presenceTag(user.uid)}
    >
      {children}
    </FinanceWorkspace>
  );
}
