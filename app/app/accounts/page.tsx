import { cookies } from "next/headers";

import { AccountsFirstRun } from "@/components/app/AccountsFirstRun";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { AccountsWorkspace } from "@/components/app/AccountsWorkspace";
import { getSessionUser } from "@/lib/auth/session";
import { countAccountTradingDays } from "@/lib/firestore/account-days";
import { listAccounts } from "@/lib/firestore/accounts";
import { getThemePreference } from "@/lib/firestore/preferences";
import { presenceTag } from "@/lib/presence-server";
import { accountTotalsFor } from "@/lib/firestore/trades";
import { accountPerformance, type AccountPerformance } from "@/lib/trading/performance";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { redirect } from "next/navigation";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";
import { PAGE_COLUMN } from "@/components/layout/AppPage";

export const metadata = { title: "Accounts" };

/**
 * Accounts — a first-class section, not a settings page.
 *
 * Every trade belongs to an account, so this sits in the rail beside Trades rather than
 * behind a preferences menu. There is no copy of it under Settings.
 *
 * Ownership is established here, once: the uid comes from the verified session and is
 * the only thing the repository is given. Every account on this page is by construction
 * the caller's own.
 */
export default async function AccountsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Faccounts");

  const accounts = await listAccounts(user.uid);

  /*
   * A trader with no accounts yet cannot be shown a filter bar, a count or a list of
   * them — there is nothing there to filter, count or list — so this is the same early
   * return Playbook uses for an empty setup library, before any of the totals below are
   * queried for accounts that do not exist.
   */
  if (accounts.length === 0) {
    const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
    const theme = resolveTheme(
      cookieTheme,
      readTheme(cookieTheme) ? null : await getThemePreference(user.uid),
    );

    return (
      <>
        {/* What the next loading screen may assume (lib/presence): no account. */}
        <PresenceStamp tag={presenceTag(user.uid)} accounts={false} />
        <AccountsFirstRun theme={theme} createHref="/app/accounts/new" />
      </>
    );
  }

  /*
   * A balance and a trade count for each account, from the same calculation the
   * account's own page uses — accountPerformanceTotals, then accountPerformance. There
   * is no second idea of what an account is worth anywhere in Vertsai.
   *
   * Every one of those totals is scoped to its own accountId beneath this uid, so a
   * trade counts towards exactly one account and never towards another.
   *
   * For every account now, not only a filtered subset: the type tabs, the search field
   * and the sort control below all narrow this same list in the browser, so the figures
   * they narrow have to already be here rather than a page away.
   */
  const totals = await accountTotalsFor(
    user.uid,
    accounts.map((account) => account.id),
  );

  const performance: Record<string, AccountPerformance> = {};
  for (const account of accounts) {
    performance[account.id] = accountPerformance(
      account,
      totals.get(account.id) ?? { status: "unavailable" },
    );
  }

  /*
   * How many trading days each account has actually recorded, for the one rule that
   * measures against a count rather than a balance. Read only where a minimum is
   * configured and a generation has been published — the same guard the account's own
   * page uses before it asks the same question of a single account.
   */
  const tradingDaysEntries = await Promise.all(
    accounts.map(async (account) => {
      if (account.rules?.minTradingDays == null || !account.dayRollupGeneration) {
        return [account.id, null] as const;
      }
      const count = await countAccountTradingDays(
        user.uid,
        account.id,
        account.dayRollupGeneration,
      ).catch(() => null);
      return [account.id, count] as const;
    }),
  );
  const tradingDays = Object.fromEntries(tradingDaysEntries);

  const mountainTheme = await workspaceTheme(user.uid);

  return (
    <WorkspaceBackdrop theme={mountainTheme}>
      <PresenceStamp tag={presenceTag(user.uid)} accounts />
      <div className={PAGE_COLUMN}>
        <AccountsWorkspace
          accounts={accounts}
          performance={performance}
          tradingDays={tradingDays}
          newAccountHref="/app/accounts/new"
        />
      </div>
    </WorkspaceBackdrop>
  );
}
