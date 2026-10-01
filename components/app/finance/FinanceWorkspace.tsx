"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import {
  financeHeading,
  financeHref,
  financeShellShown,
  tabAfterSwitch,
  tabFromPath,
  tabsFor,
  FINANCE_TABS,
} from "@/app/app/finance/finance-tabs";
import type { Theme } from "@/lib/theme";
import type { TradingAccount } from "@/lib/trading/accounts";
import { parsePeriodKey, resolvePeriod, todayIn, type FinancePeriodKey } from "@/lib/trading/finance-period";

import { FinanceShell } from "./FinanceChrome";

/** Whether the persistent shell is drawn around the current Finance screen. */
const ShellShown = createContext(false);

/**
 * The Finance workspace that stays mounted while the trader moves between its tabs.
 *
 * The (workspace) layout reads the trader's accounts once, when Finance is entered, and this
 * keeps the mountain, heading, account and period selectors and tab row on screen from then
 * on. Only the tab's own content changes on navigation, behind a content-only skeleton.
 *
 * A layout does not see search params, so the selected account, period and tab are read here
 * from the URL, with the same fallback the pages use (the scoped or first active account),
 * which is why the shell and the page it surrounds always describe the same account. The
 * figures themselves are never read here: every tab still reads its own fresh data on the
 * server on every visit.
 */
export function FinanceWorkspace({
  theme,
  accounts,
  defaultAccountId,
  started,
  children,
}: {
  theme: Theme;
  accounts: readonly TradingAccount[];
  defaultAccountId: string | null;
  /** True once the trader has a Finance record on any account. */
  started: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = tabFromPath(pathname);
  const requested = params.get("account");
  const account = accounts.find((a) => a.id === requested) ?? accounts.find((a) => a.id === defaultAccountId);

  const shown = Boolean(account) && financeShellShown({ hasAccounts: accounts.length > 0, started, tab });
  if (!shown || !account || !tab) return <ShellShown.Provider value={false}>{children}</ShellShown.Provider>;

  const period = resolvePeriod(parsePeriodKey(params.get("period") ?? ""), todayIn(account.timezone));
  const kindOf = (id: string) => accounts.find((a) => a.id === id)?.capitalKind ?? account.capitalKind;
  const href = (to: (typeof FINANCE_TABS)[number]["id"], next: { account?: string; period?: FinancePeriodKey } = {}) =>
    financeHref(to, { account: next.account ?? account.id, period: next.period ?? period.key });
  const heading = financeHeading(tab, account.capitalKind);

  return (
    <ShellShown.Provider value={true}>
      <FinanceShell
        theme={theme}
        title={heading.title}
        description={heading.description}
        accounts={accounts}
        account={account}
        period={period}
        tab={tab}
        tabs={tabsFor(account.capitalKind).map((id) => ({ id, label: FINANCE_TABS.find((t) => t.id === id)!.label, href: href(id) }))}
        accountHref={(next) => href(tabAfterSwitch(tab, kindOf(next.account)), { account: next.account })}
        periodHref={(key) => href(tab, { period: key })}
      >
        {children}
      </FinanceShell>
    </ShellShown.Provider>
  );
}

/**
 * Placed by a screen that knows which composition it is: the Overview's first-run owns the
 * whole page, every other Finance screen sits in the shell. The shell decides from what the
 * layout read when Finance was entered; if the trader's records changed since (on another
 * device), the two disagree, and this asks the server once for a fresh layout rather than
 * drawing a first-run inside the shell or a workspace without one.
 */
export function FinanceShellExpected({ shown }: { shown: boolean }) {
  const actual = useContext(ShellShown);
  const router = useRouter();
  const asked = useRef(false);
  useEffect(() => {
    if (actual === shown || asked.current) return;
    asked.current = true;
    router.refresh();
  }, [actual, shown, router]);
  return null;
}
