import Link from "next/link";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  ChevronRight,
  LineChart,
  type LucideIcon,
  PieChart,
  Rows3,
  ShieldCheck,
  Target,
  Wallet,
} from "lucide-react";

import { AccountActionsMenu } from "@/components/app/AccountActionsMenu";
import { AccountBasisSelect } from "@/components/app/AccountBasisSelect";
import { AccountEquityPro } from "@/components/app/AccountEquityPro";
import { MiniColumns, Ring, Sparkline } from "@/components/app/AccountMicroCharts";
import {
  PerformanceByDay,
  PerformanceBySetup,
  WinLossDistribution,
} from "@/components/app/AccountProPanels";
import { cn } from "@/lib/cn";
import { EQUITY_RANGES, type EquityCurve, type EquityRange } from "@/lib/trading/account-equity";
import type { RuleLevel, SetupResult, WeekdayResult } from "@/lib/trading/account-analytics";
import { AppPage } from "@/components/layout/AppPage";

/** The identity block the page draws, worded exactly once. */
export interface AccountHeader {
  title: string;
  facts: string[];
  status: { label: string; tone: "active" | "archived" };
}

/** A firm's rule, read against what the account has actually done. */
export interface AccountRule {
  term: string;
  value: string;
  /** What has been made or used against it, in words. */
  progress?: string;
  /** Absent where Vertsai cannot truthfully measure the rule. */
  share?: number;
  /**
   * Emerald where the bar fills towards something wanted, red where it fills towards
   * removal, amber where it fills towards removal but cannot see all of it.
   */
  tone: "accent" | "warn" | "caution";
  /** Why it cannot be measured, where it cannot. */
  pending?: string;
  /** The compact line under the bar in Evaluation Progress, in the Pro reference's pattern. */
  line?: string;
}

/**
 * The six metric tiles, each drawn in its own shape: a delta line, a sparkline, daily
 * columns, a ring, columns again, a progress line. Every field is real, the same
 * accountPerformance, profitFactor and targetProgress the page already computed.
 */
export interface MetricCards {
  balance: {
    value: string;
    delta: { text: string; tone: "gain" | "loss" | "plain" } | null;
  };
  netPnl: {
    value: string;
    tone: "gain" | "loss" | "plain";
    /** Absent where there are not enough days to draw a shape from. */
    sparkline: readonly number[] | null;
    deltaText: string | null;
  };
  trades: {
    value: string;
    /** The last two weeks of daily counts, absent where there is no counted history. */
    bars: readonly number[] | null;
    caption: string | null;
  };
  winRate: {
    value: string;
    /** 0 to 1, or null where the rate is not knowable. */
    share: number | null;
  };
  profitFactor: {
    value: string;
    bars: readonly number[] | null;
  };
  /** Absent for an account with no configured profit target. */
  target: {
    value: string;
    percentText: string | null;
    share: number | null;
    belowText: string;
  } | null;
}

/**
 * The account dashboard.
 *
 * ─── What this page answers ────────────────────────────────────────────────────────
 *
 * Not only "how much have I made" but "where is it coming from, and how close am I to
 * the line". Everything on it is a distribution or a comparison: the balance against the
 * firm's rules, the week against itself, the wins against the losses, the setups against
 * each other.
 *
 * ─── Density without shrinking ─────────────────────────────────────────────────────
 *
 * The composition is the Pro reference: the curve beside the account's details, a strip of
 * six tiles, three distributions in one row, then the rules beside the recent trades. It fits
 * one desktop viewport because the curve is the only row that flexes: it takes whatever the
 * fixed rows leave, so the page is exactly as tall as the window. Nothing is scaled.
 */
export interface AccountProProps {
  accountId: string;
  header: AccountHeader;
  /** The curve, or null with the reason it cannot be drawn. */
  curve: EquityCurve | null;
  curveNote: string | null;
  range: EquityRange;
  /** Offered only where the account has both readings to offer. */
  basis: { current: "balance" | "pnl"; switchable: boolean };
  levels: RuleLevel[];
  currency: string;
  metrics: MetricCards;
  /** Said once, plainly, when the totals themselves could not be read. */
  metricsNote: string | null;
  weekdays: WeekdayResult[];
  outcomes: { winning: number | null; losing: number | null; trades: number | null };
  setups: { rows: SetupResult[]; other: SetupResult | null; unavailable: boolean };
  rules: AccountRule[];
  rulesTitle: string;
  details: { term: string; value: string; tone?: "active" | "archived" }[];
  recent: React.ReactNode;
  hasTrades: boolean;
  actions: React.ReactNode;
  lineage: React.ReactNode;
}

/* One radius for surfaces, one for what sits inside them. Nothing else is rounded. */
const SURFACE = "border-line bg-surface min-w-0 rounded-xl border";
/*
 * Every tile is the same box, measured off the reference: 92px tall, 17px in from the sides,
 * text set from the top and any drawing centred on the right.
 */
const TILE = cn(SURFACE, "flex h-[5.75rem] items-center justify-between gap-3 px-[1.0625rem] py-2.5 min-[2200px]:px-5");

/*
 * Large-screen proportions. --account-wide is how far past 1920px the window is, from 0 up
 * to 640px at 2560, so everything below is exactly its laptop and 1920 size at 1920 and
 * narrower. The details column widens a little; the two lower rows gain some height, so the
 * equity curve (which takes whatever height is left) is not the only thing that grows.
 */
const WIDE_PROPORTIONS = {
  "--account-wide": "clamp(0px, 100vw - 1920px, 640px)",
  "--account-rail": "calc(24.5rem + var(--account-wide) * 0.08)",
  "--account-row-three": "calc(9.375rem + var(--account-wide) * 0.06)",
  "--account-row-four": "calc(12.9375rem + var(--account-wide) * 0.06)",
} as React.CSSProperties;

const TEXT = "min-w-0 self-start pt-1.5";
const VALUE = "text-[1.1875rem] 2xl:text-[1.3125rem] leading-none font-semibold tracking-[-0.02em] tabular-nums";
const LABEL = "text-muted mt-1.5 text-small leading-none whitespace-nowrap";

function toneClass(tone: "gain" | "loss" | "plain" | undefined): string | undefined {
  if (tone === "gain") return "text-accent";
  if (tone === "loss") return "text-error";
  return undefined;
}

export function AccountPro(props: AccountProProps) {
  const {
    accountId, header, curve, curveNote, range, levels, currency,
    basis, metrics, metricsNote, weekdays, outcomes, setups,
    rules, rulesTitle, details, recent, hasTrades, actions, lineage,
  } = props;

  /*
   * Evaluation Progress holds the three rules a firm actually prices an account on.
   * Minimum trading days is a real rule and the edit screen still shows it; it is left
   * out of this compact panel, not removed from the product.
   */
  const primaryRules = rules.filter((rule) => rule.term !== "Minimum trading days");
  const hasCurve = curve !== null && curve.points.length > 0;

  /* The status badge, drawn once per breakpoint: beside the name on a phone, at the end of the facts above it. */
  const statusBadge = (placement: string) => (
    <span
      className={cn(
        "rounded-full border px-2.5 py-1 text-[0.75rem] leading-none",
        header.status.tone === "active" ? "border-accent/40 text-accent" : "border-line-strong text-faint",
        placement,
      )}
    >
      {header.status.label}
    </span>
  );

  return (
    <div className="-mx-5 -mb-24 px-5 sm:-mx-10 sm:px-6" style={WIDE_PROPORTIONS}>
      <AppPage className="flex flex-col gap-3.5 py-3 xl:min-h-dvh [@media(max-height:959px)]:xl:gap-2.5">
        {/* ── identity ───────────────────────────────────────────────────── */}
        {/*
         * On a phone the header is three rows: back to Accounts beside the menu; the name
         * beside its status badge, so neither has to give way to the other; then the facts.
         * From sm up it is the original two columns — the left column's children simply
         * rejoin it (max-sm:contents) — and the badge returns to the end of the facts line.
         */}
        <header className="flex items-start justify-between gap-4 sm:gap-8 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-0">
          <div className="min-w-0 max-sm:contents">
            <nav aria-label="Breadcrumb" className="text-faint flex items-center gap-1.5 text-small leading-none">
              <Link
                href="/app/accounts"
                /* A phone-sized tap target around a one-line crumb, without moving the line. */
                className="hover:text-muted transition-colors duration-150 max-sm:-my-[15.5px] max-sm:inline-flex max-sm:min-h-11 max-sm:items-center max-sm:gap-1.5"
              >
                <ArrowLeft className="size-3.5 sm:hidden" strokeWidth={2} aria-hidden="true" />
                Accounts
              </Link>
              <ChevronRight className="size-3.5 max-sm:hidden" strokeWidth={2} aria-hidden="true" />
              <span className="text-muted truncate max-sm:hidden">{header.title}</span>
            </nav>
            {/* A name too long to share the row takes it whole, and the badge drops beneath it rather than squeezing it. */}
            <div className="max-sm:col-span-2 max-sm:mt-2.5 max-sm:flex max-sm:flex-wrap max-sm:items-start max-sm:justify-between max-sm:gap-x-3 max-sm:gap-y-2">
              <h1 className="mt-2.5 min-w-0 text-[1.75rem] leading-none font-semibold tracking-[-0.025em] break-words max-sm:mt-0">
                {header.title}
              </h1>
              {statusBadge("mt-[3px] shrink-0 whitespace-nowrap sm:hidden")}
            </div>
            {/* One secondary line under the name, as the reference sets it. */}
            <div className="text-muted mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.9375rem] leading-none max-sm:col-span-2">
              {header.facts.map((fact, index) => (
                <span key={fact} className="flex items-center gap-2.5">
                  {index > 0 ? <span aria-hidden="true" className="text-faint">·</span> : null}
                  {fact}
                </span>
              ))}
              {statusBadge("ml-1.5 max-sm:hidden")}
              {lineage}
            </div>
          </div>

          {/* On the title's line: the breadcrumb above it is 23px, and the 32px button centres on the 28px title. On a phone it sits beside the back link. */}
          <div className="mt-5 shrink-0 max-sm:col-start-2 max-sm:row-start-1 max-sm:mt-0">
            <AccountActionsMenu>{actions}</AccountActionsMenu>
          </div>
        </header>

        {/* ── row one: the curve beside what the account is ──────────────── */}
        <div className="grid gap-3.5 [@media(max-height:959px)]:xl:gap-2.5 xl:min-h-[15.5rem] xl:flex-1 [@media(min-height:960px)]:xl:min-h-[18.75rem] xl:grid-cols-[minmax(0,1fr)_var(--account-rail)]">
          <Panel
            title="Account Equity Curve"
            icon={LineChart}
            trailing={
              hasCurve ? (
                <div className="flex flex-wrap items-center gap-2">
                  <nav aria-label="How far back to show" className="flex h-7 items-stretch gap-0.5 max-sm:h-11">
                    {EQUITY_RANGES.map((option) => (
                      <Link
                        key={option}
                        href={`/app/accounts/${accountId}?range=${option}${basis.current === "pnl" ? "&basis=pnl" : ""}`}
                        scroll={false}
                        aria-current={option === range ? "page" : undefined}
                        className={cn(
                          "flex items-center rounded-lg px-2.5 text-small leading-none transition-colors duration-150",
                          option === range ? "bg-accent/15 text-accent font-semibold" : "text-faint hover:text-muted",
                        )}
                      >
                        {option}
                      </Link>
                    ))}
                  </nav>
                  {basis.switchable ? (
                    <AccountBasisSelect accountId={accountId} basis={basis.current} range={range} />
                  ) : null}
                </div>
              ) : null
            }
          >
            {hasCurve && curve ? (
              <>
                <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 px-4 text-small">
                  <Key tone="accent" solid>
                    {curve.basis === "balance" ? "Balance" : "Net P&L"}
                  </Key>
                  {levels.map((level) => (
                    <Key key={level.key} tone={level.tone}>
                      {level.label}
                    </Key>
                  ))}
                </ul>
                <div className="flex min-h-0 flex-1 px-3 pt-2 pb-3">
                  <div className="relative min-h-[13rem] flex-1 xl:min-h-[9rem]">
                    <AccountEquityPro curve={curve} levels={levels} currency={currency} />
                    {curve.financialComplete===false?<p className="mt-2 text-small text-muted">{curveNote}</p>:null}
                  </div>
                </div>
              </>
            ) : (
              <div className="relative flex min-h-[6rem] flex-1 items-center justify-center px-5 pb-4">
                {/* Nothing to draw: a baseline and a sentence, the frame of a chart and none of its data. */}
                <span aria-hidden="true" className="border-line-strong absolute inset-x-5 top-1/2 border-t border-dashed" />
                <p className="text-faint bg-surface relative max-w-[46ch] px-3 text-center text-small">{curveNote}</p>
              </div>
            )}
          </Panel>

          <Panel title="Account Details" icon={Wallet} action={{ label: "Edit", href: `/app/accounts/${accountId}/edit` }}>
            <dl className="px-4 pb-2">
              {details.map((detail, index) => (
                <div
                  key={detail.term}
                  className={cn("flex items-baseline justify-between gap-4 py-2 [@media(max-height:959px)]:xl:py-1.5", index > 0 && "border-line border-t")}
                >
                  <dt className="text-muted shrink-0 text-small leading-none">{detail.term}</dt>
                  <dd className="flex min-w-0 items-center justify-end gap-2 text-right text-small leading-none font-medium">
                    {detail.tone ? (
                      <span
                        aria-hidden="true"
                        className={cn("size-2 shrink-0 rounded-full", detail.tone === "active" ? "bg-accent" : "bg-line-strong")}
                      />
                    ) : null}
                    <span className="truncate" title={detail.value}>{detail.value}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>

        {/* ── row two: six readings, each in its own shape ─────────────────── */}
        <div className="grid gap-3.5">
          <section
            aria-label="Account performance"
            className={cn("grid grid-cols-2 gap-3.5 [@media(max-height:959px)]:xl:gap-2.5 sm:grid-cols-3", metrics.target ? "xl:grid-cols-6" : "xl:grid-cols-5")}
          >
            <div className={TILE}>
              <div className={TEXT}>
                <p className={VALUE}>{metrics.balance.value}</p>
                <p className={LABEL}>Current balance</p>
                {metrics.balance.delta ? (
                  <p
                    className={cn(
                      "mt-1.5 flex items-center gap-1 text-small leading-none tabular-nums",
                      toneClass(metrics.balance.delta.tone) ?? "text-muted",
                    )}
                  >
                    {metrics.balance.delta.tone === "loss" ? (
                      <ArrowDownRight className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                    ) : metrics.balance.delta.tone === "gain" ? (
                      <ArrowUpRight className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                    ) : null}
                    {/* A figure is never cut short: on a narrow tile the change wraps instead. */}
                    <span className="min-w-0 leading-tight">{metrics.balance.delta.text}</span>
                  </p>
                ) : null}
              </div>
            </div>

            <div className={TILE}>
              <div className={TEXT}>
                <p className={cn(VALUE, toneClass(metrics.netPnl.tone))}>{metrics.netPnl.value}</p>
                <p className={LABEL}>Net P&amp;L</p>
              </div>
              {metrics.netPnl.sparkline ? (
                <div className="flex shrink-0 flex-col items-end gap-1 opacity-75">
                  <Sparkline series={metrics.netPnl.sparkline} tone={metrics.netPnl.tone} className="h-6 w-9 2xl:w-14 min-[2200px]:h-8 2xl:min-[2200px]:w-24" />
                  {metrics.netPnl.deltaText ? (
                    <span className={cn("text-[0.75rem] leading-none tabular-nums", toneClass(metrics.netPnl.tone))}>
                      {metrics.netPnl.deltaText}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className={TILE}>
              <div className={TEXT}>
                <p className={VALUE}>{metrics.trades.value}</p>
                <p className={LABEL}>Total trades</p>
              </div>
              {metrics.trades.bars ? (
                <div className="flex shrink-0 flex-col items-end gap-1 opacity-75">
                  <MiniColumns values={metrics.trades.bars} className="h-6 w-12 2xl:w-14 min-[2200px]:h-8 2xl:min-[2200px]:w-20" />
                  {metrics.trades.caption ? (
                    <span className="text-accent text-[0.75rem] leading-none tabular-nums">{metrics.trades.caption}</span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className={TILE}>
              <div className={TEXT}>
                <p className={VALUE}>{metrics.winRate.value}</p>
                <p className={LABEL}>Win rate</p>
              </div>
              <Ring size={40} thickness={4} share={metrics.winRate.share} className="opacity-80" />
            </div>

            <div className={TILE}>
              <div className={TEXT}>
                <p className={VALUE}>{metrics.profitFactor.value}</p>
                <p className={LABEL}>Profit factor</p>
              </div>
              {metrics.profitFactor.bars ? <MiniColumns values={metrics.profitFactor.bars} className="h-6 w-10 shrink-0 opacity-75 2xl:w-12 min-[2200px]:h-8 2xl:min-[2200px]:w-16" /> : null}
            </div>

            {metrics.target ? (
              /*
               * The reference's structure, in order: the target value, its label directly
               * beneath, the bar with its percentage at the right end of the same row, and
               * what is left to make as the last line. Same box as the other five tiles.
               */
              <div className={cn(SURFACE, "flex h-[5.75rem] flex-col px-[1.0625rem] pt-4")}>
                <p className={VALUE}>{metrics.target.value}</p>
                <p className={cn(LABEL, "mt-1")}>Target balance</p>
                <div className="mt-1 flex h-2.5 items-center gap-2.5">
                  <span aria-hidden="true" className="bg-line-strong block h-[7px] min-w-0 flex-1 overflow-hidden rounded-full">
                    {metrics.target.share !== null ? (
                      <span className="bg-accent block h-full rounded-full" style={{ width: `${Math.round(metrics.target.share * 100)}%` }} />
                    ) : null}
                  </span>
                  {metrics.target.percentText ? (
                    <span className="text-accent shrink-0 text-[0.75rem] leading-none font-semibold tabular-nums">
                      {metrics.target.percentText}
                    </span>
                  ) : null}
                </div>
                <p className="text-muted mt-1 text-[0.75rem] leading-none whitespace-nowrap tabular-nums">{metrics.target.belowText}</p>
              </div>
            ) : null}
          </section>

          {metricsNote ? (
            <p className="border-line text-faint rounded-xl border border-dashed px-4 py-1.5 text-small">{metricsNote}</p>
          ) : null}
        </div>

        {/* ── row three: the three distributions ──────────────────────────── */}
        {/*
          * 150px tall, a little under the reference's 167, so the equity curve above receives
          * the difference. Widths measured off the reference: 413 : 381 : 442. The split takes the least width because a
          * donut and a two-line legend need the least; the setup rows take the most, for their
          * names, bars and figures side by side.
          */}
        <section className="grid gap-3.5 [@media(max-height:959px)]:xl:gap-2.5 md:grid-cols-2 xl:grid-cols-[minmax(0,413fr)_minmax(0,381fr)_minmax(0,442fr)] xl:h-[var(--account-row-three)]">
          <Panel title="Performance by Day" icon={BarChart3}>
            <PerformanceByDay days={weekdays} currency={currency} />
          </Panel>
          <Panel title="Win / Loss Distribution" icon={PieChart}>
            <WinLossDistribution winning={outcomes.winning} losing={outcomes.losing} trades={outcomes.trades} />
          </Panel>
          <Panel title="Performance by Setup" icon={Target} className="md:col-span-2 xl:col-span-1">
            <PerformanceBySetup rows={setups.rows} other={setups.other} currency={currency} unavailable={setups.unavailable} />
          </Panel>
        </section>

        {/* ── row four: the rules, and what was actually done ─────────────── */}
        {/*
          * The rules take two parts of five, just under the reference's 42%: enough for a name,
          * a bar, an amount and its line, and no more. The trades take the rest, so their eight
          * columns sit at a comfortable spacing without shrinking the type.
          */}
        <section className={cn("grid gap-3.5 [@media(max-height:959px)]:xl:gap-2.5 xl:h-[var(--account-row-four)]", primaryRules.length > 0 && "xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:min-[2200px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
          {primaryRules.length > 0 ? (
            <Panel title={rulesTitle} icon={ShieldCheck}>
              {/*
               * Each row as the reference lays it out: the rule's name left and its amount
               * right, then the bar across the left of the row with its line of progress
               * aligned right beneath the amount.
               */}
              <ul className="px-5">
                {primaryRules.map((rule, index) => (
                  <li key={rule.term} className={cn("py-2", index > 0 && "border-line border-t")}>
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-text text-small leading-none">{rule.term}</span>
                      <span className="text-small leading-none font-semibold tabular-nums">{rule.value}</span>
                    </div>
                    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_12.5rem] items-center gap-x-6">
                      <span
                        aria-hidden="true"
                        className={cn("bg-line-strong block h-2 overflow-hidden rounded-full", rule.share === undefined && "opacity-40")}
                      >
                        {rule.share === undefined ? null : (
                          <span
                            className={cn(
                              "block h-full rounded-full",
                              rule.tone === "warn" && "bg-error",
                              rule.tone === "caution" && "bg-caution",
                              rule.tone === "accent" && "bg-accent",
                            )}
                            style={{ width: `${Math.round(rule.share * 100)}%` }}
                          />
                        )}
                      </span>
                      <span className="text-muted text-right text-[0.75rem] leading-none whitespace-nowrap tabular-nums">
                        {rule.line ?? rule.progress ?? rule.pending ?? ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <Panel
            title="Recent Trades"
            icon={Rows3}
            action={hasTrades ? { label: "View all", href: `/app/trades?account=${accountId}` } : undefined}
          >
            {recent}
          </Panel>
        </section>
      </AppPage>
    </div>
  );
}

function Key({
  tone,
  solid = false,
  children,
}: {
  tone: "accent" | "caution" | "error";
  solid?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="text-muted flex items-center gap-2">
      <span
        aria-hidden="true"
        className={cn(
          "shrink-0 rounded-full",
          /* The account is a line; a rule is a dashed one. Both read as what they mark. */
          solid ? "h-0.5 w-5" : "h-0.5 w-5 opacity-90 [background-image:repeating-linear-gradient(90deg,currentColor_0_5px,transparent_5px_9px)]",
          tone === "accent" && (solid ? "bg-accent" : "text-accent"),
          tone === "caution" && (solid ? "bg-caution" : "text-caution"),
          tone === "error" && (solid ? "bg-error" : "text-error"),
        )}
      />
      {children}
    </li>
  );
}

/** The panel shape: a marked title, an optional control, and a body that may grow. */
function Panel({
  title,
  icon: Icon,
  action,
  trailing,
  className,
  children,
}: {
  title: string;
  icon: LucideIcon;
  action?: { label: string; href: string };
  trailing?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn(SURFACE, "flex min-h-0 flex-col overflow-hidden", className)}>
      <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 pt-1 pb-0.5">
        <h2 className="flex items-center gap-2.5 text-[0.9375rem] leading-none font-semibold tracking-[-0.01em]">
          <span className="bg-accent/10 text-accent flex size-[1.625rem] items-center justify-center rounded-lg">
            <Icon className="size-3.5" strokeWidth={2} aria-hidden="true" />
          </span>
          {title}
        </h2>

        {trailing}

        {action ? (
          <Link
            href={action.href}
            className="text-accent group -my-1.5 inline-flex items-center gap-1.5 py-1.5 text-small leading-none transition-opacity duration-150 hover:opacity-80 max-sm:-my-[15.5px] max-sm:py-[15.5px]"
          >
            {action.label}
            <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={2} aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      {children}
    </section>
  );
}
