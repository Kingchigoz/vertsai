"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Briefcase, GraduationCap, Plus, User, type LucideIcon } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { CapitalKind, TradingAccount } from "@/lib/trading/accounts";
import { MARKETS, MARKET_SPECS, type Market } from "@/lib/trading/markets";
import { formatCapital, formatMoney, formatPnl } from "@/lib/trading/money";
import {
  targetProgress,
  type AccountPerformance,
} from "@/lib/trading/performance";

/**
 * The populated Accounts workspace — the card list "view" describes, standing on the
 * account/performance data the page already reads for every account rather than only
 * the page it used to show.
 *
 * ─── Why this is a client component ────────────────────────────────────────────────
 *
 * The type tabs, the market filter and the sort control all narrow one array that is
 * already sitting in memory; none of them name a fact this product does not already
 * have. Round-tripping each change through a Server Action would ask Firestore the
 * same question the first render already answered, for filters that change nothing
 * about which accounts exist or what they are worth. Nothing here writes anything.
 *
 * ─── Why each account is its own card and not a row inside one shared box ─────────
 *
 * A trader with three accounts and a trader with twenty are reading the same page:
 * this narrows and sorts one in-memory array and lets the column of cards grow with
 * it, exactly the way the page's own scroll already handles everything above it.
 * Nothing here caps its own height or scrolls independently of the page.
 *
 * ─── Why the whole card is the link ────────────────────────────────────────────────
 *
 * There is exactly one destination an account card leads to — its own overview — so
 * there is exactly one link, drawn as large as the card itself rather than as a
 * button in a corner of it. A progress section inside the card is not a second
 * destination; it is more of the same account, which is why it is content inside the
 * anchor rather than a sibling of it.
 */

const TYPE_ORDER: readonly CapitalKind[] = ["evaluation", "funded", "cash"];

const TYPE_META: Record<
  CapitalKind,
  { label: string; icon: LucideIcon; avatar: string; badge: string }
> = {
  evaluation: {
    label: "Evaluation",
    icon: GraduationCap,
    avatar: "text-text border-line-strong bg-surface-raised",
    badge: "border-line-strong text-muted bg-surface-raised",
  },
  funded: {
    label: "Funded",
    icon: Briefcase,
    avatar: "text-accent border-accent/50 bg-accent/10",
    badge: "border-accent/40 text-accent bg-accent/10",
  },
  /*
   * The domain calls this capital kind "cash" — a cash account is the trader's own
   * money, whatever it is called on screen — but the trader's own word for it, and the
   * one "view" was built around, is Personal. The rename is local to this table.
   */
  cash: {
    label: "Personal",
    icon: User,
    avatar: "text-caution border-caution/50 bg-caution/10",
    badge: "border-caution/40 text-caution bg-caution/10",
  },
};

type SortKey = "recent" | "name" | "balance";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "recent", label: "Recently added" },
  { value: "name", label: "Name (A–Z)" },
  { value: "balance", label: "Balance (high–low)" },
];

/*
 * One column template, shared by the header row and the metrics row of every account
 * card, so the two can never drift out of alignment with each other. Seven columns,
 * now that Actions is gone.
 */
const GRID_TEMPLATE =
  "grid-cols-[minmax(16rem,1.6fr)_minmax(7.5rem,0.8fr)_minmax(6.5rem,1fr)_minmax(7rem,1fr)_minmax(6.5rem,1fr)_minmax(6.5rem,1fr)_minmax(5.5rem,0.8fr)]";

const COLUMNS = ["Name", "Type", "Balance", "Profit target", "Daily loss", "Max loss", "Days"];

/*
 * A rule figure is a nominal limit a firm configured, not a realised amount with
 * currency precision — the same distinction formatCapital exists to draw for account
 * size and balance — so it is formatted the same way, without manufacturing cents no
 * one entered.
 */
function RuleCell({ minor, currency }: { minor: number | null | undefined; currency: string }) {
  return (
    <span className="tabular-nums">
      {minor != null ? formatCapital({ minor, currency }) : <span className="text-faint">—</span>}
    </span>
  );
}

function DaysCell({
  tradingDays,
  minTradingDays,
}: {
  tradingDays: number | null | undefined;
  minTradingDays: number | null;
}) {
  if (minTradingDays == null) return <span className="text-faint">—</span>;

  const known = typeof tradingDays === "number";
  const share = known ? Math.min(Math.max(tradingDays / minTradingDays, 0), 1) : 0;

  return (
    <div>
      <span className="tabular-nums">
        {known ? tradingDays : "—"}
        <span className="text-faint"> / {minTradingDays}</span>
      </span>
      {known ? (
        <div
          aria-hidden="true"
          className="bg-surface-raised mt-1.5 h-1 w-full max-w-16 overflow-hidden rounded-full"
        >
          <div className="bg-accent h-full rounded-full" style={{ width: `${share * 100}%` }} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * How far along a configured profit target an account is, drawn inside its own card.
 *
 * The figure comes from the same function the account's own detail page uses —
 * targetProgress, fed the account's real rules and its real, Firestore-counted
 * performance. Nothing here divides money by money: the share was already clamped to
 * [0, 1] by targetProgress before this ever sees it, so an abnormal input cannot draw
 * a bar past its own track.
 *
 * Present for any capital kind whose rules actually carry a profit target — evaluation
 * ordinarily, funded wherever a trader's firm set one too — and absent everywhere
 * else, including every cash/Personal account, because validateAccountInput never
 * lets a cash account carry rules at all. Nothing here decides that; it falls out of
 * targetProgress returning null when there is no target to measure.
 *
 * This overview intentionally stops at the target itself. The maximum-loss cushion
 * realisedCushion computes is real and unchanged in lib/trading/performance.ts and on
 * the account's own detail page — it simply is not surfaced in this compact card.
 */
function ProfitTargetProgress({
  progress,
}: {
  progress: NonNullable<ReturnType<typeof targetProgress>>;
}) {
  return (
    <div className="border-line col-span-full mt-1 border-t pt-3">
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-muted truncate text-small">Progress to profit target</p>
        <p className="text-text shrink-0 text-small tabular-nums">
          {formatPnl(progress.made)}
          <span className="text-faint"> of {formatMoney(progress.target)}</span>
        </p>
      </div>

      <div
        aria-hidden="true"
        className="bg-surface-raised mt-2 h-1 w-full overflow-hidden rounded-full"
      >
        <div
          className="bg-accent h-full rounded-full transition-[width] duration-500"
          style={{ width: `${progress.share * 100}%` }}
        />
      </div>

      <p className="text-faint mt-2 truncate text-small tabular-nums">
        {progress.reached
          ? "Target reached — your firm confirms the outcome"
          : progress.behind
            ? "None of the target made yet"
            : `${progress.percent}% of the target`}
      </p>
    </div>
  );
}

function AccountCard({
  account,
  performance,
  tradingDays,
}: {
  account: TradingAccount;
  performance: AccountPerformance | undefined;
  tradingDays: number | null | undefined;
}) {
  const meta = TYPE_META[account.capitalKind];
  const Icon = meta.icon;
  const archived = account.status === "archived";
  const secondary = account.propFirm ?? account.broker;

  const unavailable = performance?.totalsStatus === "unavailable";
  const balance =
    performance && !unavailable && performance.currentBalance
      ? formatCapital(performance.currentBalance)
      : "—";

  const progress = performance ? targetProgress(performance, account.rules) : null;

  return (
    <Link
      href={`/app/accounts/${account.id}`}
      className={cn(
        "group border-line hover:border-line-strong grid items-center gap-x-4 gap-y-3 rounded-2xl border px-4 py-3.5 transition-colors duration-150",
        GRID_TEMPLATE,
        archived && "bg-surface/40",
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl border",
            meta.avatar,
          )}
        >
          <Icon className="size-5" strokeWidth={2} aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="group-hover:text-accent block truncate text-[0.9375rem] transition-colors duration-150">
            <span className={archived ? "text-muted" : undefined}>{account.name}</span>
            {archived ? <span className="text-faint font-normal"> · Archived</span> : null}
          </span>
          {secondary ? (
            <span className="text-muted block truncate text-small">{secondary}</span>
          ) : null}
        </span>
      </span>

      <span>
        <span
          className={cn(
            "label inline-flex shrink-0 items-center rounded-full border px-2.5 py-1",
            meta.badge,
          )}
        >
          {meta.label}
        </span>
      </span>

      <span className="tabular-nums">{balance}{performance?.coverage?.status==="incomplete"?<span className="mt-1 block text-xs text-muted">Financial coverage incomplete ({performance.coverage.knownIndividualTrades+performance.coverage.groupCoveredTrades}/{performance.coverage.totalTrades})</span>:null}</span>
      <RuleCell minor={account.rules?.profitTargetMinor} currency={account.currency} />
      <RuleCell minor={account.rules?.dailyLossLimitMinor} currency={account.currency} />
      <RuleCell minor={account.rules?.maxLossMinor} currency={account.currency} />
      <DaysCell tradingDays={tradingDays} minTradingDays={account.rules?.minTradingDays ?? null} />

      {progress ? <ProfitTargetProgress progress={progress} /> : null}
    </Link>
  );
}

/**
 * The top of the Accounts workspace. Nothing in it depends on which accounts there are, so
 * the loading screen draws this same header and the page that arrives lands on it unmoved.
 */
function AccountsHeader({ newAccountHref }: { newAccountHref: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5 pt-12 pb-8 lg:pt-14">
      <div>
        <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
          Your <span className="text-accent">accounts</span>
        </h1>
        <p className="text-muted mt-4 max-w-xl text-small">
          Keep each account separate so your performance always has context.
        </p>
      </div>

      <ButtonLink href={newAccountHref} variant="primary" size="md">
        <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
        Add account
      </ButtonLink>
    </div>
  );
}

/** The column names, said once above the cards. Fixed, so the loading screen draws them too. */
function AccountsColumns() {
  return (
    <div className={cn("grid gap-x-4 px-4", GRID_TEMPLATE)}>
      {COLUMNS.map((column) => (
        <span key={column} className="label text-faint pb-3 whitespace-nowrap">
          {column}
        </span>
      ))}
    </div>
  );
}

export function AccountsWorkspace({
  accounts,
  performance,
  tradingDays,
  newAccountHref,
}: {
  accounts: readonly TradingAccount[];
  /** Keyed by account id. Every account passed in has an entry. */
  performance: Record<string, AccountPerformance>;
  /** Keyed by account id. Present only for accounts a minimum-days rule was read for. */
  tradingDays: Record<string, number | null>;
  newAccountHref: string;
}) {
  const [type, setType] = useState<CapitalKind | "all">("all");
  const [market, setMarket] = useState<Market | "all">("all");
  const [sort, setSort] = useState<SortKey>("recent");

  const counts = useMemo(() => {
    const result: Record<CapitalKind | "all", number> = {
      all: accounts.length,
      evaluation: 0,
      funded: 0,
      cash: 0,
    };
    for (const account of accounts) result[account.capitalKind] += 1;
    return result;
  }, [accounts]);

  const rows = useMemo(() => {
    const filtered = accounts.filter(
      (account) =>
        (type === "all" || account.capitalKind === type) &&
        (market === "all" || account.markets.includes(market)),
    );

    const sorted = [...filtered];
    if (sort === "name") {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sort === "balance") {
      sorted.sort((a, b) => {
        /*
         * An account whose balance is unavailable sorts last. Subtracting two
         * -Infinity values gives NaN, which is not a valid comparator result and leaves
         * the order of those accounts undefined, so compare them explicitly.
         */
        const balanceOf = (account: TradingAccount) => {
          const figures = performance[account.id];
          return figures && figures.totalsStatus !== "unavailable" && figures.currentBalance
            ? figures.currentBalance.minor
            : null;
        };
        const balanceA = balanceOf(a);
        const balanceB = balanceOf(b);
        if (balanceA === null || balanceB === null) {
          return balanceA === balanceB ? 0 : balanceA === null ? 1 : -1;
        }
        return balanceB - balanceA;
      });
    } else {
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    return sorted;
  }, [accounts, type, market, sort, performance]);

  const inputClass =
    "bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-10 rounded-lg border text-small transition-colors duration-150";

  return (
    <div>
      <AccountsHeader newAccountHref={newAccountHref} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Account type">
          {(["all", ...TYPE_ORDER] as const).map((key) => {
            const active = type === key;
            const label = key === "all" ? "All" : TYPE_META[key].label;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setType(key)}
                className={cn(
                  "h-10 rounded-full border px-4 text-small transition-colors duration-150",
                  active
                    ? "border-accent bg-accent/10 text-accent"
                    : "border-line-strong text-muted hover:text-text",
                )}
              >
                {label} ({counts[key]})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span className="sr-only">Filter by market</span>
            <select
              value={market}
              onChange={(event) => setMarket(event.target.value as Market | "all")}
              className={cn(inputClass, "px-3")}
            >
              <option value="all">All markets</option>
              {MARKETS.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {MARKET_SPECS[candidate].label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2">
            <span className="sr-only">Sort accounts</span>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              className={cn(inputClass, "px-3")}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/*
       * The header names the columns once; the cards below repeat none of it. Sharing
       * GRID_TEMPLATE with every card is what keeps a column meaning the same thing at
       * every row without either one being able to drift from the other unnoticed.
       */}
      <p className="sr-only" role="status">
        {rows.length === 1 ? "1 account shown" : `${rows.length} accounts shown`}
      </p>

      <div className="mt-6 overflow-x-auto">
        <div className="min-w-[50rem]">
          <AccountsColumns />

          {rows.length > 0 ? (
            <div className="space-y-3">
              {rows.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  performance={performance[account.id]}
                  tradingDays={tradingDays[account.id]}
                />
              ))}
            </div>
          ) : (
            <div className="border-line rounded-2xl border px-4 py-10 text-center">
              <p className="text-muted text-small">No accounts match this filter.</p>
              <button
                type="button"
                onClick={() => {
                  setType("all");
                  setMarket("all");
                }}
                className="text-accent mt-2 inline-flex h-10 items-center text-small underline underline-offset-4"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/*
 * The four type tabs and two controls as they stand when they arrive (measured against the
 * real ones), and the cards' own box and grid. Only what depends on the trader's accounts —
 * the tab counts and the cards' contents — is drawn as a placeholder.
 */
const TAB_WIDTHS = ["w-[4.1875rem]", "w-[7.125rem]", "w-[5.875rem]", "w-[6.5rem]"] as const;
const CONTROL_WIDTHS = ["w-[6.8125rem]", "w-[9.6875rem]"] as const;

/**
 * Accounts while the trader's accounts are being read, for a trader known to have some.
 *
 * The destination's own header and column names, then the type tabs, the two controls and
 * three cards in exactly the boxes the real ones occupy, so the screen that arrives replaces
 * only the placeholders. Nothing here is user data: no names, no counts, no balances.
 */
export function AccountsWorkspaceSkeleton() {
  return (
    <div data-route-loading="Accounts">
      <span role="status" aria-live="polite" className="sr-only">Loading Accounts…</span>
      <AccountsHeader newAccountHref="/app/accounts/new" />

      <div aria-hidden="true" className="motion-safe:animate-pulse flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {TAB_WIDTHS.map((width) => (
            <span key={width} className={cn("border-line-strong h-10 rounded-full border", width)} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {CONTROL_WIDTHS.map((width) => (
            <span key={width} className={cn("bg-surface border-line h-10 rounded-lg border", width)} />
          ))}
        </div>
      </div>

      <div className="mt-6 overflow-x-auto">
        <div className="min-w-[50rem]">
          <AccountsColumns />
          <div aria-hidden="true" className="motion-safe:animate-pulse space-y-3">
            {[0, 1, 2].map((row) => (
              <div key={row} className={cn("border-line grid items-center gap-x-4 rounded-2xl border px-4 py-3.5", GRID_TEMPLATE)}>
                <span className="flex min-w-0 items-center gap-3">
                  <span className="bg-surface border-line size-10 shrink-0 rounded-xl border" />
                  <span className="min-w-0 flex-1">
                    <span className="bg-surface block h-4 w-40 max-w-full rounded-md" />
                    <span className="bg-surface mt-2 block h-3 w-24 max-w-full rounded-md" />
                  </span>
                </span>
                <span className="bg-surface block h-6 w-20 rounded-full" />
                <span className="bg-surface block h-4 w-16 rounded-md" />
                <span className="bg-surface block h-4 w-12 rounded-md" />
                <span className="bg-surface block h-4 w-12 rounded-md" />
                <span className="bg-surface block h-4 w-12 rounded-md" />
                <span className="bg-surface block h-4 w-8 rounded-md" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
