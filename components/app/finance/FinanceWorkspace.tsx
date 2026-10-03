"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import {
  financeComposition,
  financeHeading,
  financeHref,
  firstAction,
  tabAfterSwitch,
  tabFromPath,
  tabsFor,
  FINANCE_TABS,
  type FinanceTab,
  type FirstAction,
} from "@/app/app/finance/finance-tabs";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { SkeletonLine } from "@/components/ui/FormSkeleton";
import type { Theme } from "@/lib/theme";
import type { TradingAccount } from "@/lib/trading/accounts";
import { parsePeriodKey, resolvePeriod, todayIn, type FinancePeriodKey } from "@/lib/trading/finance-period";

import { AccountEmpty } from "./AccountEmpty";
import { FinanceShell } from "./FinanceChrome";
import { FinanceLoadingLowerRow, FinancePresenceTag, useLoadingRecords } from "./FinanceLoadingShape";

/** What the workspace is drawing around the current screen, for the screens and the skeleton inside it. */
interface ShellState {
  shown: boolean;
  account: TradingAccount | null;
  tab: FinanceTab | null;
  first: FirstAction | null;
}

const Shell = createContext<ShellState>({ shown: false, account: null, tab: null, first: null });

/**
 * The Finance workspace that stays mounted while the trader moves between its tabs.
 *
 * The (workspace) layout reads the trader's accounts once, when Finance is entered, and this
 * draws what those facts call for (financeComposition) and keeps it on screen from then on:
 *
 * - The illustrated first-run, for a trader with no account and on Overview for a trader
 *   who has not started Finance. It is drawn here, not by the page, so changing the account
 *   in its chooser, or arriving at another Finance address, never takes it down for a
 *   loading frame and puts the same picture back. The page still renders — its server-side
 *   checks still run, and it can still ask for a fresh layout — but out of sight, because
 *   everything it would draw is already here.
 * - Otherwise the mountain, heading, account and period selectors and tab row, with only the
 *   tab's own content changing on navigation, behind a content-only skeleton.
 *
 * A layout does not see search params, so the selected account, period and tab are read here
 * from the URL, with the same fallback the pages use (the scoped or first active account),
 * which is why the workspace and the page it surrounds always describe the same account. The
 * figures themselves are never read here: every tab still reads its own fresh data on the
 * server on every visit.
 */
export function FinanceWorkspace({
  theme,
  accounts,
  defaultAccountId,
  started,
  presenceTag,
  children,
}: {
  theme: Theme;
  accounts: readonly TradingAccount[];
  defaultAccountId: string | null;
  /** True once the trader has a Finance record on any account. */
  started: boolean;
  /** Whose browser the loading screens' hint belongs to (lib/presence). */
  presenceTag: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = tabFromPath(pathname);
  const requested = params.get("account");
  const account = accounts.find((a) => a.id === requested) ?? accounts.find((a) => a.id === defaultAccountId) ?? null;
  const composition = financeComposition({ hasAccounts: account !== null, started, tab });

  /* What the next Finance loading screen may assume, as this read established it. */
  const stamp = <PresenceStamp tag={presenceTag} accounts={accounts.length > 0} finance={accounts.length > 0 ? started : false} />;
  /* The skeleton memory inside reads and writes only this trader's own (the layout verified who they are). */
  const owned = (node: React.ReactNode) => <FinancePresenceTag.Provider value={presenceTag}>{node}</FinancePresenceTag.Provider>;

  if (composition === "bare" || !tab) {
    return owned(
      <Shell.Provider value={{ shown: false, account: null, tab: null, first: null }}>
        {stamp}
        {children}
      </Shell.Provider>,
    );
  }

  if (composition === "hero" || !account) {
    return owned(
      <Shell.Provider value={{ shown: false, account: null, tab, first: null }}>
        {stamp}
        {account ? <StartedNowhere theme={theme} accounts={accounts} account={account} period={params.get("period")} /> : <FinanceFirstRun theme={theme} createHref="/app/accounts/new" />}
        <div hidden>{children}</div>
      </Shell.Provider>,
    );
  }

  const period = resolvePeriod(parsePeriodKey(params.get("period") ?? ""), todayIn(account.timezone));
  const kindOf = (id: string) => accounts.find((a) => a.id === id)?.capitalKind ?? account.capitalKind;
  const href = (to: FinanceTab, next: { account?: string; period?: FinancePeriodKey } = {}) =>
    financeHref(to, { account: next.account ?? account.id, period: next.period ?? period.key });
  const heading = financeHeading(tab, account.capitalKind);
  const first = firstAction(account.capitalKind, (to, extra) => financeHref(to, { account: account.id, period: period.key, extra }));

  return owned(
    <Shell.Provider value={{ shown: true, account, tab, first }}>
      {stamp}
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
    </Shell.Provider>,
  );
}

/**
 * The first-run for a trader with accounts but no Finance record on any of them: the account
 * it is for, which they can change, and that account's own first action.
 */
function StartedNowhere({
  theme,
  accounts,
  account,
  period,
}: {
  theme: Theme;
  accounts: readonly TradingAccount[];
  account: TradingAccount;
  period: string | null;
}) {
  const key = resolvePeriod(parsePeriodKey(period ?? ""), todayIn(account.timezone)).key;
  const first = firstAction(account.capitalKind, (to, extra) => financeHref(to, { account: account.id, period: key, extra }));
  const accountSelect = <CalendarAccountSelect accounts={accounts} account={account} href={(next) => financeHref("overview", { account: next.account, period: key })} />;
  return <FinanceFirstRun theme={theme} createHref={first.href} accountSelect={accountSelect} />;
}

/**
 * Placed by a screen that knows which composition it is: the Overview's first-run, which the
 * workspace draws, and every other Finance screen, which sits in the shell. The workspace
 * decides from what the layout read when Finance was entered; if the trader's records changed
 * since (on another device), the two disagree, and this asks the server once for a fresh
 * layout rather than drawing a first-run inside the shell or a workspace without one.
 */
export function FinanceShellExpected({ shown }: { shown: boolean }) {
  const actual = useContext(Shell).shown;
  const router = useRouter();
  const asked = useRef(false);
  useEffect(() => {
    if (actual === shown || asked.current) return;
    asked.current = true;
    router.refresh();
  }, [actual, shown, router]);
  return null;
}

/**
 * A tab change inside the Finance workspace: the content only.
 *
 * Drawn inside the workspace, so the mountain, heading, account and period selectors and tab
 * row stay exactly where they are while the next tab's figures are read; only the area
 * beneath the tabs is held here. The figures are always read fresh, so this is the honest
 * wait for them, in the footprint they will fill.
 *
 * - Behind the first-run nothing is drawn: the workspace already shows the screen that is
 *   coming, and the page it is waiting for is never shown.
 * - On Overview the content depends on whether the account has records, which only its own
 *   ledger says. An account known to be empty gets its own card — the very card that will
 *   arrive. One known to have records gets the figures' footprint. One not known yet gets
 *   nothing but the page's ground: neither shape would be honest.
 * - Every other tab keeps the figures' footprint.
 */
export function FinanceContentLoading() {
  const { shown, account, tab, first } = useContext(Shell);
  const records = useLoadingRecords(account?.id ?? null);
  if (!shown) return null;

  if (tab === "overview" && records !== true) {
    return (
      <div data-route-loading="Finance content">
        <span role="status" aria-live="polite" className="sr-only">Loading…</span>
        {records === false && account && first ? <AccountEmpty accountName={account.name} kind={account.capitalKind} first={first} /> : null}
      </div>
    );
  }

  return (
    <div data-route-loading="Finance content" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonLine key={i} className="h-[5.75rem] rounded-2xl" />
          ))}
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <SkeletonLine className="h-56 rounded-2xl lg:col-span-2 xl:col-span-1" />
          <SkeletonLine className="h-56 rounded-2xl" />
          <SkeletonLine className="h-56 rounded-2xl" />
        </div>
        <FinanceLoadingLowerRow />
      </div>
    </div>
  );
}
