import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { FinanceWorkspace } from "@/components/app/finance/FinanceWorkspace";
import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { hasFinanceRecords } from "@/lib/firestore/finance";
import { getScopePreference, getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";

import { defaultAccount } from "../finance-context";

/**
 * The Finance workspace: one place with tabs, not six pages.
 *
 * This layout renders when Finance is entered and stays mounted while the trader moves
 * between Overview, Transactions, Payouts or Withdrawals, Evaluations and Allocation, so the
 * mountain, heading, selectors and tab row never disappear between tabs. Each tab's figures
 * are still read fresh by its own page on every visit; nothing financial is read or cached
 * here. What is read here is what the shell itself needs: the trader's accounts for the
 * selector, which one to show when the URL names none, and whether they have started Finance
 * at all (the illustrated first-run is for a trader with no record on any account).
 *
 * It lives in a route group so that app/app/finance/loading.tsx sits outside it: entering
 * Finance shows the whole-workspace skeleton while this reads, and a tab change shows only
 * (workspace)/loading.tsx, the content-only skeleton, inside the shell. The group changes no
 * URL. A Finance write revalidates "/app/finance" as a layout, so after any change this
 * reads again and the started flag follows the records.
 */
export default async function FinanceWorkspaceLayout({ children }: { children: React.ReactNode }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Ffinance");

  const [accounts, cookieStore] = await Promise.all([listAccounts(user.uid), cookies()]);
  const cookieTheme = cookieStore.get(THEME_COOKIE)?.value;
  if (accounts.length === 0) {
    /* No accounts: every Finance screen sends the trader to create one, with no shell around it. */
    return <FinanceWorkspace theme={resolveTheme(cookieTheme, null)} accounts={[]} defaultAccountId={null} started={false}>{children}</FinanceWorkspace>;
  }

  const [scope, started, storedTheme] = await Promise.all([
    getScopePreference(user.uid),
    hasFinanceRecords(user.uid, accounts.map((a) => a.id)),
    readTheme(cookieTheme) ? Promise.resolve(null) : getThemePreference(user.uid),
  ]);

  return (
    <FinanceWorkspace
      theme={resolveTheme(cookieTheme, storedTheme)}
      accounts={accounts}
      defaultAccountId={defaultAccount(accounts, scope)?.id ?? null}
      started={started}
    >
      {children}
    </FinanceWorkspace>
  );
}
