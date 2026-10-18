"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useSectionEntered } from "@/components/app/useSectionEntered";
import { ArrowDownRight, ArrowUpRight, Briefcase, ChevronRight, GraduationCap, LayoutGrid, List, Plus, User, type LucideIcon } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { CapitalKind, TradingAccount } from "@/lib/trading/accounts";
import { MARKETS, MARKET_SPECS, type Market } from "@/lib/trading/markets";
import { formatCapital, formatMoney, formatPnl } from "@/lib/trading/money";
import {
  targetProgress,
  type AccountPerformance,
} from "@/lib/trading/performance";
import styles from "./AccountPro.module.css";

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
 * A rule figure is a nominal limit a firm configured, not a realised amount with
 * currency precision — the same distinction formatCapital exists to draw for account
 * size and balance — so it is formatted the same way, without manufacturing cents no
 * one entered.
 */
function RuleChip({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-faint text-[0.75rem] leading-none">{term}</dt>
      <dd className="text-text mt-2 truncate text-[0.9375rem] leading-none font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function ruleText(minor: number | null | undefined, currency: string): React.ReactNode {
  return minor != null ? formatCapital({ minor, currency }) : <span className="text-faint">—</span>;
}

/**
 * The account's change since it opened, said once: the amount and its share of the opening
 * balance on one line, as the account's own page says it. An account with no trades says so
 * in words rather than showing a row of zeros.
 */
function ChangeLine({ performance }: { performance: AccountPerformance | undefined }) {
  if (!performance || performance.totalsStatus !== "available") return null;
  if (performance.trades === 0) {
    return <p className="text-faint mt-2.5 text-small leading-none">No trades yet</p>;
  }
  const net = performance.netPnl;
  const tone = net.minor > 0 ? "text-accent" : net.minor < 0 ? "text-error" : "text-muted";
  const opening = performance.startingBalance;
  const share =
    opening && opening.minor !== 0
      ? `${net.minor > 0 ? "+" : ""}${((net.minor / opening.minor) * 100).toFixed(2)}%`
      : null;
  return (
    <p className={cn("mt-2.5 flex items-center gap-1.5 text-small leading-none font-medium tabular-nums", tone)}>
      {net.minor > 0 ? (
        <ArrowUpRight className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
      ) : net.minor < 0 ? (
        <ArrowDownRight className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
      ) : null}
      {formatPnl(net)}
      {share ? <span className="opacity-80">· {share}</span> : null}
    </p>
  );
}

/** Trades and the opening balance, for an account without a target to measure. */
function RecordStats({ performance }: { performance: Extract<AccountPerformance, { totalsStatus: "available" }> }) {
  return (
    <dl className="grid grid-cols-2 gap-4">
      <RuleChip term="Trades">{performance.trades}</RuleChip>
      <RuleChip term="Started with">
        {performance.startingBalance ? formatCapital(performance.startingBalance) : <span className="text-faint">—</span>}
      </RuleChip>
    </dl>
  );
}

/**
 * Progress to the profit target as a small dial: the same half circle, red to amber to
 * emerald, and the same needle the account's own page draws, at a glance size. The share is
 * targetProgress's, already clamped to [0, 1], so the needle cannot leave its arc.
 */
function TargetDial({ progress }: { progress: NonNullable<ReturnType<typeof targetProgress>> }) {
  const R = 170;
  const length = Math.PI * R;
  const arc = `M${200 - R},200 A${R},${R} 0 0 1 ${200 + R},200`;
  const id = useId().replace(/:/g, "");
  return (
    <div className="flex items-end gap-4">
      <svg viewBox="-20 -10 440 220" className="block h-[4.5rem] w-auto shrink-0 overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id={`dial-${id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--color-error)" />
            <stop offset="45%" stopColor="var(--color-caution)" stopOpacity="0.8" />
            <stop offset="100%" stopColor="var(--color-accent)" />
          </linearGradient>
        </defs>
        <path d={arc} fill="none" className="stroke-line-strong" strokeWidth="26" strokeLinecap="round" />
        <path
          d={arc}
          fill="none"
          stroke={`url(#dial-${id})`}
          strokeWidth="26"
          strokeLinecap="round"
          className={cn(styles.dial, "motion-entry")}
          style={{ "--len": `${length}`, "--off": `${length * (1 - progress.share)}` } as React.CSSProperties}
        />
        <g className={cn(styles.needle, "motion-entry")} style={{ "--angle": `${-90 + progress.share * 180}deg` } as React.CSSProperties}>
          <line x1="200" y1="200" x2="200" y2={200 - R + 40} stroke="var(--color-text)" strokeWidth="10" strokeLinecap="round" />
        </g>
        <circle cx="200" cy="200" r="20" fill="var(--color-surface-raised)" stroke="var(--color-accent)" strokeWidth="7" />
      </svg>
      <div className="min-w-0 pb-0.5">
        <p className="text-[1.375rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">{progress.percent}%</p>
        {/* The amount is never cut short; on a narrow column "to target" takes the next line. */}
        <p className="text-muted mt-1.5 flex flex-wrap gap-x-1 gap-y-1 text-small leading-none tabular-nums">
          {progress.reached ? (
            "Target reached"
          ) : (
            <>
              <span className="whitespace-nowrap">
                {formatMoney({ minor: Math.max(progress.target.minor - progress.made.minor, 0), currency: progress.target.currency })}
              </span>
              <span className="whitespace-nowrap">to target</span>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

function AccountCard({
  account,
  performance,
  tradingDays,
  index,
}: {
  account: TradingAccount;
  performance: AccountPerformance | undefined;
  tradingDays: number | null | undefined;
  index: number;
}) {
  const meta = TYPE_META[account.capitalKind];
  const Icon = meta.icon;
  const archived = account.status === "archived";
  const secondary = account.propFirm ?? account.broker;

  const available = performance?.totalsStatus === "available";
  const balance = available && performance.currentBalance ? formatCapital(performance.currentBalance) : "—";
  const progress = performance ? targetProgress(performance, account.rules) : null;
  const rules = account.rules;
  const hasRules = rules != null && (rules.dailyLossLimitMinor != null || rules.maxLossMinor != null || rules.minTradingDays != null);

  return (
    <Link
      href={`/app/accounts/${account.id}`}
      className={cn(
        styles.card,
        styles.rise, "motion-entry",
        "group @container flex min-h-[15rem] flex-col p-6 transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5",
        archived && "opacity-70",
      )}
      style={{ "--d": `${Math.min(index, 8) * 50}ms` } as React.CSSProperties}
    >
      {/* Who it is. */}
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl border", meta.avatar)}>
            <Icon className="size-5" strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="group-hover:text-accent block truncate text-[1rem] font-semibold tracking-[-0.01em] transition-colors duration-150">
              {account.name}
            </span>
            <span className="text-muted block truncate text-small">
              {secondary ?? account.currency}
              {archived ? " · Archived" : ""}
            </span>
          </span>
        </span>
        <span className={cn("label inline-flex shrink-0 items-center rounded-full border px-2.5 py-1", meta.badge)}>
          {meta.label}
        </span>
      </div>

      {/* What it holds. */}
      <div className="mt-6">
        <p className="text-muted text-small leading-none">Balance</p>
        <p className="mt-2.5 text-[clamp(1.25rem,9cqi,1.875rem)] leading-none font-semibold tracking-[-0.03em] tabular-nums">{balance}</p>
        <ChangeLine performance={performance} />
        {performance?.coverage?.status === "incomplete" ? (
          <p className="text-muted mt-2 text-xs">
            Financial coverage incomplete ({performance.coverage.knownIndividualTrades + performance.coverage.groupCoveredTrades}/{performance.coverage.totalTrades})
          </p>
        ) : null}
      </div>

      {/* Where it stands: the target dial for an account with one, the record for one without. */}
      <div className="mt-6">
        {progress ? (
          <TargetDial progress={progress} />
        ) : available ? (
          <RecordStats performance={performance} />
        ) : null}
      </div>

      {/* The firm's limits, quietly, at the foot. */}
      <div className="min-h-5 flex-1" aria-hidden="true" />
      {hasRules ? (
        <dl className="border-line grid grid-cols-3 gap-4 border-t pt-4">
          <RuleChip term="Daily loss">{ruleText(rules?.dailyLossLimitMinor, account.currency)}</RuleChip>
          <RuleChip term="Max loss">{ruleText(rules?.maxLossMinor, account.currency)}</RuleChip>
          <RuleChip term="Days">
            {rules?.minTradingDays != null ? (
              <>
                {typeof tradingDays === "number" ? tradingDays : "—"}
                <span className="text-faint"> / {rules.minTradingDays}</span>
              </>
            ) : (
              <span className="text-faint">—</span>
            )}
          </RuleChip>
        </dl>
      ) : null}
    </Link>
  );
}

/*
 * Cards by default; a trader can switch to the list grouped by type. The choice is a
 * per-device convenience kept in localStorage, so it is read after the page has mounted
 * (the server cannot know it) and every read and write is guarded: private windows and
 * blocked storage simply fall back to cards.
 */
type ListLook = "cards" | "rows";
const LOOK_KEY = "vertsai.accounts.view";

/** One account as a wide row: who, what it holds, where it stands, its limits. */
function AccountRow({
  account,
  performance,
  tradingDays,
  index,
}: {
  account: TradingAccount;
  performance: AccountPerformance | undefined;
  tradingDays: number | null | undefined;
  index: number;
}) {
  const meta = TYPE_META[account.capitalKind];
  const Icon = meta.icon;
  const archived = account.status === "archived";
  const secondary = account.propFirm ?? account.broker;
  const available = performance?.totalsStatus === "available";
  const balance = available && performance.currentBalance ? formatCapital(performance.currentBalance) : "—";
  const progress = performance ? targetProgress(performance, account.rules) : null;
  const rules = account.rules;
  const hasRules = rules != null && (rules.dailyLossLimitMinor != null || rules.maxLossMinor != null || rules.minTradingDays != null);

  return (
    <Link
      href={`/app/accounts/${account.id}`}
      className={cn(
        styles.card,
        styles.rise, "motion-entry",
        "group grid items-center gap-x-8 gap-y-5 px-6 py-5 transition-[transform] duration-200 hover:-translate-y-0.5",
        "md:grid-cols-[minmax(14rem,1.3fr)_minmax(10rem,1fr)_minmax(13rem,1.2fr)] xl:grid-cols-[minmax(15rem,1.3fr)_minmax(10rem,1fr)_minmax(14rem,1.2fr)_minmax(16rem,1.2fr)_auto]",
        archived && "opacity-70",
      )}
      style={{ "--d": `${Math.min(index, 8) * 50}ms` } as React.CSSProperties}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl border", meta.avatar)}>
          <Icon className="size-5" strokeWidth={2} aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="group-hover:text-accent block truncate text-[1rem] font-semibold tracking-[-0.01em] transition-colors duration-150">
            {account.name}
          </span>
          <span className="text-muted block truncate text-small">
            {secondary ?? account.currency}
            {archived ? " · Archived" : ""}
          </span>
        </span>
      </span>

      <span className="min-w-0">
        <span className="block text-[1.5rem] leading-none font-semibold tracking-[-0.025em] tabular-nums">{balance}</span>
        <ChangeLine performance={performance} />
      </span>

      <span className="min-w-0">
        {progress ? (
          <TargetDial progress={progress} />
        ) : available ? (
          <RecordStats performance={performance} />
        ) : null}
      </span>

      <span className="min-w-0 max-xl:hidden">
        {hasRules ? (
          <dl className="grid grid-cols-3 gap-4">
            <RuleChip term="Daily loss">{ruleText(rules?.dailyLossLimitMinor, account.currency)}</RuleChip>
            <RuleChip term="Max loss">{ruleText(rules?.maxLossMinor, account.currency)}</RuleChip>
            <RuleChip term="Days">
              {rules?.minTradingDays != null ? (
                <>
                  {typeof tradingDays === "number" ? tradingDays : "—"}
                  <span className="text-faint"> / {rules.minTradingDays}</span>
                </>
              ) : (
                <span className="text-faint">—</span>
              )}
            </RuleChip>
          </dl>
        ) : (
          <span className="text-faint text-small">No firm rules</span>
        )}
      </span>

      <ChevronRight className="text-faint group-hover:text-accent size-5 transition-[color,translate] duration-200 group-hover:translate-x-0.5 max-xl:hidden" strokeWidth={2} aria-hidden="true" />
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
  const entered = useSectionEntered("accounts");
  const [type, setType] = useState<CapitalKind | "all">("all");
  const [market, setMarket] = useState<Market | "all">("all");
  const [sort, setSort] = useState<SortKey>("recent");
  const [look, setLook] = useState<ListLook>("cards");

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        if (window.localStorage.getItem(LOOK_KEY) === "rows") setLook("rows");
      } catch {
        /* Storage unavailable: stay on cards. */
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const chooseLook = (next: ListLook) => {
    setLook(next);
    try {
      window.localStorage.setItem(LOOK_KEY, next);
    } catch {
      /* Storage unavailable: the choice lasts for this visit only. */
    }
  };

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
    <div data-entered={entered ? "" : undefined}>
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
          <div role="group" aria-label="Show accounts as" className="border-line bg-surface flex h-10 items-stretch gap-0.5 rounded-lg border p-1">
            {([
              { key: "cards", label: "Grid", icon: LayoutGrid },
              { key: "rows", label: "List", icon: List },
            ] as const).map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={look === option.key}
                onClick={() => chooseLook(option.key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 text-small leading-none transition-colors duration-150",
                  look === option.key ? "bg-accent/15 text-accent" : "text-muted hover:text-text",
                )}
              >
                <option.icon className="size-4" strokeWidth={2} aria-hidden="true" />
                {option.label}
              </button>
            ))}
          </div>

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

      <p className="sr-only" role="status">
        {rows.length === 1 ? "1 account shown" : `${rows.length} accounts shown`}
      </p>

      {rows.length > 0 && look === "rows" ? (
        <div className="mt-8 grid gap-10">
          {TYPE_ORDER.filter((kind) => rows.some((account) => account.capitalKind === kind)).map((kind) => {
            const group = rows.filter((account) => account.capitalKind === kind);
            return (
              <section key={kind} aria-label={TYPE_META[kind].label}>
                <h2 className="flex items-baseline gap-2.5 text-[1.0625rem] leading-none font-semibold tracking-[-0.015em]">
                  {TYPE_META[kind].label}
                  <span className="text-faint text-small font-normal tabular-nums">{group.length}</span>
                </h2>
                <div className="mt-4 grid gap-3">
                  {group.map((account, index) => (
                    <AccountRow
                      key={account.id}
                      account={account}
                      performance={performance[account.id]}
                      tradingDays={tradingDays[account.id]}
                      index={index}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : rows.length > 0 ? (
        <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3 min-[2200px]:grid-cols-4">
          {rows.map((account, index) => (
            <AccountCard
              key={account.id}
              account={account}
              performance={performance[account.id]}
              tradingDays={tradingDays[account.id]}
              index={index}
            />
          ))}
        </div>
      ) : (
        <div className="border-line mt-6 rounded-2xl border px-4 py-10 text-center">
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

      <div aria-hidden="true" className="motion-safe:animate-pulse mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3 min-[2200px]:grid-cols-4">
        {[0, 1, 2].map((card) => (
          <div key={card} className="border-line min-h-[15rem] rounded-[1.25rem] border p-6">
            <span className="flex items-center gap-3">
              <span className="bg-surface border-line size-10 shrink-0 rounded-xl border" />
              <span className="min-w-0 flex-1">
                <span className="bg-surface block h-4 w-36 max-w-full rounded-md" />
                <span className="bg-surface mt-2 block h-3 w-24 max-w-full rounded-md" />
              </span>
            </span>
            <span className="bg-surface mt-8 block h-3 w-16 rounded-md" />
            <span className="bg-surface mt-3 block h-7 w-40 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
