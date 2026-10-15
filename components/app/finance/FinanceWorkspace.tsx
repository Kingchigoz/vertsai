"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import {
  financeComposition,
  financeHref,
  firstAction,
  tabFromPath,
  type FinanceTab,
  type FirstAction,
} from "@/app/app/finance/finance-tabs";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { SkeletonLine } from "@/components/ui/FormSkeleton";
import type { TradingAccount } from "@/lib/trading/accounts";
import { parsePeriodKey, resolvePeriod, todayIn } from "@/lib/trading/finance-period";

import { AccountEmpty } from "./AccountEmpty";
import { FinanceHeader, FinanceHeaderSkeleton, rememberedHeader } from "./FinanceHeader";
import { ShellAccountsProvider } from "./shell-accounts";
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
  accounts,
  defaultAccountId,
  started,
  presenceTag,
  children,
}: {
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
  /*
   * The skeleton memory inside reads and writes only this trader's own (the layout verified who
   * they are). The header's account switcher lists the accounts the layout read (shell-accounts).
   */
  const listed = accounts.map((a) => ({ id: a.id, name: a.name, kind: a.capitalKind }));
  const owned = (node: React.ReactNode) => (
    <FinancePresenceTag.Provider value={presenceTag}>
      <ShellAccountsProvider accounts={listed}>{node}</ShellAccountsProvider>
    </FinancePresenceTag.Provider>
  );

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
        {account ? <StartedNowhere accounts={accounts} account={account} period={params.get("period")} /> : <FinanceFirstRun account={null} first={{ primary: { label: "Add an account", href: "/app/accounts/new" }, secondary: null }} />}
        <div hidden>{children}</div>
      </Shell.Provider>,
    );
  }

  const period = resolvePeriod(parsePeriodKey(params.get("period") ?? ""), todayIn(account.timezone));
  const first = firstAction(account.capitalKind, (to, extra) => financeHref(to, { account: account.id, period: period.key, extra }));

  return owned(
    <Shell.Provider value={{ shown: true, account, tab, first }}>
      {stamp}
      <FinanceShell accounts={accounts} account={account}>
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
  accounts,
  account,
  period,
}: {
  accounts: readonly TradingAccount[];
  account: TradingAccount;
  period: string | null;
}) {
  const key = resolvePeriod(parsePeriodKey(period ?? ""), todayIn(account.timezone)).key;
  const first = firstAction(account.capitalKind, (to, extra) => financeHref(to, { account: account.id, period: key, extra }));
  const accountSelect = <CalendarAccountSelect accounts={accounts} account={account} href={(next) => financeHref("overview", { account: next.account, period: key })} />;
  return (
    <FinanceFirstRun
      account={{ name: account.name, kind: account.capitalKind }}
      first={{ primary: { label: first.label, href: first.href }, secondary: first.secondary }}
      accountSelect={accountSelect}
    />
  );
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
/* How many tabs the account has: funded and cash accounts have no Evaluations (as the entry frame counts them). */
const tabsFor = (kind: string | null | undefined) => (kind === "funded" || kind === "cash" ? 4 : 5);

export function FinanceContentLoading() {
  const { shown, account, tab, first } = useContext(Shell);
  const records = useLoadingRecords(account?.id ?? null);
  if (!shown) return null;

  if (tab === "overview" && records !== true) {
    const seenHeader = account ? rememberedHeader(account.id) : null;
    return (
      <div data-route-loading="Finance content">
        <span role="status" aria-live="polite" className="sr-only">Loading…</span>
        {/* The heading just seen for this account, or the entry frame's own placeholder for it, so nothing the entry frame drew disappears. */}
        {seenHeader ? <FinanceHeader view={{ ...seenHeader, tab }} loading /> : <FinanceHeaderSkeleton tabs={tabsFor(account?.capitalKind)} />}
        {seenHeader ? <div aria-hidden="true" className="h-6" /> : null}
        {records === false && account && first ? <AccountEmpty accountName={account.name} kind={account.capitalKind} first={first} /> : null}
      </div>
    );
  }

  /* The header the trader just saw for this account, on the tab they are going to: nothing above the content moves. */
  const seen = account ? rememberedHeader(account.id) : null;
  return (
    <div data-route-loading="Finance content" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      {seen && tab ? <FinanceHeader view={{ ...seen, tab }} loading /> : <FinanceHeaderSkeleton tabs={tabsFor(account?.capitalKind)} />}
      <div aria-hidden="true" className="mt-5 motion-safe:animate-pulse">
        <div className="grid gap-4 xl:grid-cols-12 xl:gap-5">
          <SkeletonLine className="h-80 rounded-[1.25rem] xl:col-span-8" />
          <SkeletonLine className="h-80 rounded-[1.25rem] xl:col-span-4" />
        </div>
        <FinanceLoadingLowerRow />
      </div>
    </div>
  );
}
