import Link from "next/link";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  ChevronRight,
  type LucideIcon,
  PieChart,
  Rows3,
  Sparkles,
  Target,
  Wallet,
} from "lucide-react";

import { SectionEntered } from "@/components/app/useSectionEntered";
import { AccountActionsMenu } from "@/components/app/AccountActionsMenu";
import { AccountBasisSelect } from "@/components/app/AccountBasisSelect";
import { AccountEquityPro } from "@/components/app/AccountEquityPro";
import { formatMoney, formatPnl } from "@/lib/trading/money";
import {
  PerformanceByDay,
  PerformanceBySetup,
  WinLossDistribution,
} from "@/components/app/AccountProPanels";
import { cn } from "@/lib/cn";
import styles from "./AccountPro.module.css";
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
 * ─── One picture first, then the detail ───────────────────────────────────────────
 *
 * The first screen is the account's standing as one picture, not a grid of boxes: the
 * balance set large, the other figures beside it, the equity curve open across the page and
 * the firm's rules as slim gauges under it. Then what the data shows, in plain sentences read
 * off the same figures; then the distributions, the recent trades and the account's details.
 */
export interface AccountProProps {
  accountId: string;
  header: AccountHeader;
  /** The curve, or null with the reason it cannot be drawn. */
  curve: EquityCurve | null;
  curveNote: string | null;
  /** The opening value the line sets off from, when the shown range starts at the account's first day. */
  curveOpening?: number | null;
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


function toneClass(tone: "gain" | "loss" | "plain" | undefined): string | undefined {
  if (tone === "gain") return "text-accent";
  if (tone === "loss") return "text-error";
  return undefined;
}

export function AccountPro(props: AccountProProps) {
  const {
    accountId, header, curve, curveOpening, curveNote, range, levels, currency,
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

  /*
   * What the data shows, said in words. Every sentence is read straight off a figure this page
   * already holds (the weekday results, the setup ranking, the outcome counts, the profit
   * factor); nothing is computed here that the panels below do not also draw, and a sentence
   * whose figure is missing is simply left out rather than guessed.
   */
  const traded = weekdays.filter(
    (day): day is WeekdayResult & { netPnlMinor: number } => !day.untraded && day.netPnlMinor !== null,
  );
  const complete = weekdays.every((day) => day.netPnlMinor !== null);
  const best = complete ? traded.reduce<(typeof traded)[number] | null>((top, day) => (top === null || day.netPnlMinor > top.netPnlMinor ? day : top), null) : null;
  const worst = complete ? traded.reduce<(typeof traded)[number] | null>((low, day) => (low === null || day.netPnlMinor < low.netPnlMinor ? day : low), null) : null;
  const leadSetup = !setups.unavailable && setups.rows.length > 0 && setups.rows[0]!.netPnlMinor !== null && setups.rows[0]!.netPnlMinor > 0 ? setups.rows[0]! : null;
  /*
   * A pattern needs a sample: "your strongest day" from one trade is noise said as fact. Below
   * PATTERN_TRADES closed trades, and with fewer than two traded weekdays to compare, the notes
   * wait and say how far along the sample is instead.
   */
  const closedTrades = outcomes.trades ?? 0;
  const enough = closedTrades >= PATTERN_TRADES;
  const findings: { key: string; figure: string; tone: "gain" | "loss" | "plain"; text: string }[] = [];
  if (!enough && closedTrades > 0) {
    findings.push({
      key: "sample",
      figure: `${closedTrades} of ${PATTERN_TRADES}`,
      tone: "plain",
      text: `closed trades so far. Patterns in your days, setups and win rate show here from ${PATTERN_TRADES}.`,
    });
  }
  const compare = enough && traded.length >= 2;
  if (compare && best && best.netPnlMinor > 0) {
    findings.push({ key: "best", figure: formatPnl({ minor: best.netPnlMinor, currency }), tone: "gain", text: `${WEEKDAY[best.day] ?? best.day} has been your strongest day.` });
  }
  if (compare && worst && worst.netPnlMinor < 0) {
    findings.push({ key: "worst", figure: formatPnl({ minor: worst.netPnlMinor, currency }), tone: "loss", text: `${WEEKDAY[worst.day] ?? worst.day} has cost you the most.` });
  }
  if (enough && leadSetup && leadSetup.netPnlMinor !== null) {
    findings.push({ key: "setup", figure: formatPnl({ minor: leadSetup.netPnlMinor, currency }), tone: "gain", text: `${leadSetup.name} has carried the most profit.` });
  }
  if (enough && outcomes.winning !== null) {
    /* A profit factor needs both wins and losses to be a ratio worth reading. */
    const factor = metrics.profitFactor.value !== "—" && (outcomes.winning ?? 0) > 0 && (outcomes.losing ?? 0) > 0;
    findings.push({
      key: "wins",
      figure: `${outcomes.winning} of ${closedTrades}`,
      tone: "plain",
      text: `Trades were winners${factor ? `, at a profit factor of ${metrics.profitFactor.value}` : ""}.`,
    });
  }

  /* The target is a gauge where the firm's rules already carry it; a figure only where they do not. */
  const targetInRules = primaryRules.some((rule) => rule.term === "Profit target");

  const figures: { label: string; value: string; tone?: "gain" | "loss" | "plain"; note?: string | null }[] = [
    { label: "Net P&L", value: metrics.netPnl.value, tone: metrics.netPnl.tone, note: metrics.netPnl.deltaText },
    { label: "Total trades", value: metrics.trades.value, note: metrics.trades.caption },
    { label: "Win rate", value: metrics.winRate.value },
    { label: "Profit factor", value: metrics.profitFactor.value },
    ...(metrics.target && !targetInRules
      ? [{ label: "Target balance", value: metrics.target.value, note: metrics.target.belowText }]
      : []),
  ];

  /*
   * The gauge. An evaluation reads its progress to the profit target; an account without one
   * reads its win rate. Either way it is a figure the page already holds, drawn as a ring.
   */
  const targetRule = primaryRules.find((rule) => rule.term === "Profit target") ?? null;
  const lossRules = primaryRules.filter((rule) => rule.term !== "Profit target");
  /*
   * The dial, from the instrument cluster. For an evaluation it runs from the firm's max loss
   * floor to its profit target, the needle at the balance: the same levels the curve draws and
   * the curve's last day. Without both, it reads the win rate.
   */
  const floor = levels.find((level) => level.key === "max")?.valueMinor ?? null;
  const targetLevel = levels.find((level) => level.key === "target")?.valueMinor ?? null;
  const current = hasCurve && curve && curve.basis === "balance" ? (curve.points.at(-1)?.valueMinor ?? null) : null;
  const money = (minor: number) => formatMoney({ minor, currency });
  const dial =
    floor !== null && targetLevel !== null && current !== null && targetLevel > floor
      ? {
          share: Math.min(Math.max((current - floor) / (targetLevel - floor), 0), 1),
          centre: targetRule?.share !== undefined && targetRule ? `${Math.round(targetRule.share * 100)}%` : money(current),
          caption: targetRule?.share !== undefined ? "of profit target" : "balance",
          left: { label: "Floor", value: money(floor), tone: "text-error" },
          right: { label: "Target", value: money(targetLevel), tone: "text-accent" },
          below: `${money(Math.max(targetLevel - current, 0))} to the target · ${money(current - floor)} above the floor`,
        }
      : metrics.winRate.share !== null
        ? {
            share: metrics.winRate.share,
            centre: metrics.winRate.value,
            caption: "win rate",
            left: { label: "", value: "0%", tone: "text-faint" },
            right: { label: "", value: "100%", tone: "text-faint" },
            below: outcomes.winning !== null && outcomes.losing !== null ? `${outcomes.winning} ${outcomes.winning === 1 ? "win" : "wins"}, ${outcomes.losing} ${outcomes.losing === 1 ? "loss" : "losses"}` : "",
          }
        : null;

  return (
    <SectionEntered sectionKey={`account:${accountId}`} className="-mx-5 -mb-24 px-5 sm:-mx-10 sm:px-6">
      <AppPage className="flex flex-col gap-5 pt-6 pb-28 lg:pt-8">
        {/* ── identity ───────────────────────────────────────────────────── */}
        <header className="flex items-center justify-between gap-4">
          <nav aria-label="Breadcrumb" className="text-faint flex min-w-0 items-center gap-1.5 text-small leading-none">
            <Link
              href="/app/accounts"
              className="hover:text-muted transition-colors duration-150 max-sm:-my-[15.5px] max-sm:inline-flex max-sm:min-h-11 max-sm:items-center max-sm:gap-1.5"
            >
              <ArrowLeft className="size-3.5 sm:hidden" strokeWidth={2} aria-hidden="true" />
              Accounts
            </Link>
            <ChevronRight className="size-3.5 max-sm:hidden" strokeWidth={2} aria-hidden="true" />
            <span className="text-muted truncate max-sm:hidden">{header.title}</span>
          </nav>
          <div className="shrink-0">
            <AccountActionsMenu>{actions}</AccountActionsMenu>
          </div>
        </header>

        {/* ── the cockpit ─────────────────────────────────────────────────── */}
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(21rem,1fr)]">
          {/* The account itself: who it is, what it holds, and the road it took. */}
          <section aria-label="Account performance" className={cn(styles.card, styles.hero, styles.rise, "motion-entry", "flex flex-col p-6 sm:p-8")}>
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="min-w-0 text-[1.75rem] leading-none font-semibold tracking-[-0.03em] [overflow-wrap:anywhere] sm:text-[2rem]">{header.title}</h1>
                  {statusBadge("shrink-0 whitespace-nowrap")}
                </div>
                <p className="text-muted mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.9375rem] leading-none">
                  {header.facts.map((fact, index) => (
                    <span key={fact} className="flex items-center gap-2.5">
                      {index > 0 ? <span aria-hidden="true" className="text-faint">·</span> : null}
                      {fact}
                    </span>
                  ))}
                </p>
                {lineage ? <div className="mt-2.5">{lineage}</div> : null}
              </div>
              {hasCurve ? (
                <div className="flex flex-wrap items-center gap-2">
                  <nav aria-label="How far back to show" className="bg-bg/40 border-line flex h-9 items-stretch gap-0.5 rounded-xl border p-1 max-sm:h-11">
                    {EQUITY_RANGES.map((option) => (
                      <Link
                        key={option}
                        href={`/app/accounts/${accountId}?range=${option}${basis.current === "pnl" ? "&basis=pnl" : ""}`}
                        scroll={false}
                        aria-current={option === range ? "page" : undefined}
                        className={cn(
                          "flex items-center rounded-lg px-3 text-small leading-none transition-colors duration-150",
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
              ) : null}
            </div>

            <div className="mt-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
              <div>
                <p className="text-muted text-small leading-none">Current balance</p>
                <p className="mt-3 text-[clamp(2.5rem,5vw,4rem)] leading-[0.9] font-semibold tracking-[-0.04em] tabular-nums">
                  {metrics.balance.value}
                </p>
                {metrics.balance.delta ? (
                  <p
                    className={cn(
                      "mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.9375rem] leading-none tabular-nums",
                      toneClass(metrics.balance.delta.tone) ?? "text-muted",
                    )}
                  >
                    {metrics.balance.delta.tone === "loss" ? (
                      <ArrowDownRight className="size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
                    ) : metrics.balance.delta.tone === "gain" ? (
                      <ArrowUpRight className="size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
                    ) : null}
                    <span className="whitespace-nowrap">{metrics.balance.delta.text}</span>
                    <span className="text-faint ml-1 whitespace-nowrap">since the account opened</span>
                  </p>
                ) : null}
              </div>
              {hasCurve && curve ? (
                <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-small">
                  <Key tone="accent" solid>
                    {curve.basis === "balance" ? "Balance" : "Net P&L"}
                  </Key>
                  {levels.map((level) => (
                    <Key key={level.key} tone={level.tone}>
                      {level.label}
                    </Key>
                  ))}
                </ul>
              ) : null}
            </div>

            {hasCurve && curve ? (
              <div className={cn(styles.reveal, "motion-entry", "relative mt-6 -mr-2 min-h-[16rem] flex-1 sm:-mr-4 xl:min-h-[19rem]")}>
                <AccountEquityPro curve={curve} levels={levels} currency={currency} opening={curveOpening ?? null} />
                {curve.financialComplete === false ? <p className="text-muted absolute -bottom-5 left-0 text-small">{curveNote}</p> : null}
              </div>
            ) : (
              /* Before the first closed trade: where the line will start, the limits it will be read
               * against, and why there is nothing drawn yet. Every figure here is the account's own. */
              <div className="relative mt-6 flex min-h-[14rem] flex-1 flex-col justify-center xl:min-h-[17rem]">
                <div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between py-4">
                  {[0, 1, 2, 3].map((line) => <span key={line} className="border-line-strong block border-t border-dashed opacity-50" />)}
                </div>
                <div className="relative flex items-center gap-3">
                  <span aria-hidden="true" className="bg-accent size-3 shrink-0 rounded-full shadow-[0_0_0_5px_color-mix(in_oklab,var(--color-accent)_18%,transparent)]" />
                  <span aria-hidden="true" className="from-accent/70 h-0.5 min-w-8 flex-1 bg-gradient-to-r to-transparent" />
                </div>
                <div className="relative mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                  <div>
                    <p className="text-faint text-[0.75rem] leading-none">Starts at</p>
                    <p className="mt-1.5 text-[1.125rem] leading-none font-semibold tabular-nums">{metrics.balance.value}</p>
                  </div>
                  {levels.length > 0 ? (
                    <ul className="flex flex-wrap gap-2 text-small">
                      {levels.map((level) => (
                        <li key={level.key} className="bg-surface-raised/60 inline-flex h-7 items-center gap-2 rounded-full px-3 shadow-[0_0_0_1px_var(--color-line)]">
                          <span aria-hidden="true" className={cn("size-1.5 rounded-full", level.tone === "error" ? "bg-error" : level.tone === "caution" ? "bg-caution" : "bg-accent")} />
                          <span className="text-muted">{level.label}</span>
                          {level.valueMinor !== null && level.valueMinor !== undefined ? <span className="tabular-nums">{money(level.valueMinor)}</span> : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {curveNote ? <p className="text-faint relative mt-5 max-w-[46ch] text-small">{curveNote}</p> : null}
              </div>
            )}
          </section>

          {/* Where it stands: the gauge, the limits, and what Vertsai noticed. */}
          <div className="grid content-start gap-5 md:grid-cols-2 xl:grid-cols-1">
            <section aria-label={rulesTitle || "Standing"} className={cn(styles.card, styles.rise, "motion-entry", "p-6 sm:p-7")} style={{ "--d": "90ms" } as React.CSSProperties}>
              <h2 className="text-[1rem] leading-none font-semibold tracking-[-0.015em]">{targetRule ? rulesTitle : "Standing"}</h2>
              {dial ? (
                <div className="mt-5">
                  <Speedometer share={dial.share} centre={dial.centre} caption={dial.caption} />
                  <div className="mt-1 flex items-start justify-between gap-4 text-small leading-none">
                    <div>
                      {dial.left.label ? <p className={dial.left.tone}>{dial.left.label}</p> : null}
                      <p className={cn("font-semibold tabular-nums", dial.left.label && "mt-1.5")}>{dial.left.value}</p>
                    </div>
                    <div className="text-right">
                      {dial.right.label ? <p className={dial.right.tone}>{dial.right.label}</p> : null}
                      <p className={cn("font-semibold tabular-nums", dial.right.label && "mt-1.5")}>{dial.right.value}</p>
                    </div>
                  </div>
                  <p className="text-muted mt-4 text-center text-small leading-snug tabular-nums">{dial.below}</p>
                </div>
              ) : (
                /* Nothing to read yet: the dial at rest, its real ends where the account has them, and what sets it moving. */
                <div className="mt-5">
                  <Speedometer idle share={0} centre="—" caption={floor !== null && targetLevel !== null ? "of profit target" : "win rate"} />
                  <div className="mt-1 flex items-start justify-between gap-4 text-small leading-none">
                    <div>
                      {floor !== null ? <p className="text-error">Floor</p> : null}
                      <p className={cn("font-semibold tabular-nums", floor !== null ? "mt-1.5" : "text-faint")}>{floor !== null ? money(floor) : "0%"}</p>
                    </div>
                    <div className="text-right">
                      {targetLevel !== null ? <p className="text-accent">Target</p> : null}
                      <p className={cn("font-semibold tabular-nums", targetLevel !== null ? "mt-1.5" : "text-faint")}>{targetLevel !== null ? money(targetLevel) : "100%"}</p>
                    </div>
                  </div>
                  <p className="text-muted mt-4 text-center text-small leading-snug">
                    {hasTrades ? "Not enough closed trades to read yet." : "Your first closed trade sets the dial moving."}
                  </p>
                </div>
              )}
              {lossRules.length > 0 ? (
                <ul className="border-line mt-6 grid gap-5 border-t pt-5">
                  {lossRules.map((rule) => (
                    <li key={rule.term}>
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="text-muted text-[0.9375rem] leading-none">{rule.term}</span>
                        <span className="text-[0.9375rem] leading-none font-semibold tabular-nums">{rule.value}</span>
                      </div>
                      <span aria-hidden="true" className={cn("bg-line-strong mt-3 block h-1.5 overflow-hidden rounded-full", rule.share === undefined && "opacity-40")}>
                        {rule.share === undefined ? null : (
                          <span
                            className={cn(
                              styles.bar, "motion-entry",
                              "block h-full rounded-full",
                              rule.tone === "warn" && "bg-error",
                              rule.tone === "caution" && "bg-caution",
                              rule.tone === "accent" && "bg-accent",
                            )}
                            style={{ width: `${Math.max(Math.round(rule.share * 100), 0)}%` }}
                          />
                        )}
                      </span>
                      <p className="text-faint mt-2.5 text-small leading-snug tabular-nums">{rule.line ?? rule.progress ?? rule.pending ?? ""}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            {findings.slice(0, 2).map((finding, index) => (
              <aside
                key={finding.key}
                className={cn(styles.card, styles.note, styles.rise, "motion-entry", "flex items-start gap-4 p-5")}
                style={{ "--d": `${180 + index * 90}ms` } as React.CSSProperties}
              >
                <span className={cn(styles.mark, "text-accent flex size-9 shrink-0 items-center justify-center rounded-xl")}>
                  <Sparkles className="size-4" strokeWidth={2} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-accent text-small leading-none font-medium">Vertsai noticed</p>
                  <p className={cn("mt-2.5 text-[1.375rem] leading-none font-semibold tracking-[-0.02em] tabular-nums", toneClass(finding.tone))}>{finding.figure}</p>
                  <p className="text-muted mt-2 text-[0.9375rem] leading-snug">{finding.text}</p>
                </div>
              </aside>
            ))}
          </div>
        </div>

        {/* ── the figures ─────────────────────────────────────────────────── */}
        <section aria-label="Figures" className="grid grid-cols-2 gap-5 xl:grid-cols-4">
          {figures.map((figure, index) => (
            <div key={figure.label} className={cn(styles.card, styles.rise, "motion-entry", "px-6 py-5")} style={{ "--d": `${260 + index * 60}ms` } as React.CSSProperties}>
              <p className="text-muted text-small leading-none">{figure.label}</p>
              <p className={cn("mt-3 text-[1.625rem] leading-none font-semibold tracking-[-0.025em] tabular-nums", toneClass(figure.tone))}>{figure.value}</p>
              {figure.note ? (
                <p className={cn("mt-2.5 text-small leading-none whitespace-nowrap tabular-nums", toneClass(figure.tone) ?? "text-faint")}>{figure.note}</p>
              ) : null}
            </div>
          ))}
        </section>

        {metricsNote ? (
          <p className="border-line text-faint rounded-xl border border-dashed px-5 py-2.5 text-small">{metricsNote}</p>
        ) : null}

        {/* ── where the results come from ──────────────────────────────────── */}
        <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.15fr)]">
          <Panel title="Performance by Day" icon={BarChart3} className="min-h-[16rem]">
            <PerformanceByDay days={weekdays} currency={currency} />
          </Panel>
          <Panel title="Win / Loss Distribution" icon={PieChart} className="min-h-[16rem]">
            <WinLossDistribution winning={outcomes.winning} losing={outcomes.losing} trades={outcomes.trades} />
          </Panel>
          <Panel title="Performance by Setup" icon={Target} className="min-h-[16rem] md:col-span-2 xl:col-span-1">
            <PerformanceBySetup rows={setups.rows} other={setups.other} currency={currency} unavailable={setups.unavailable} />
          </Panel>
        </section>

        {/* ── what was done, and what the account is ──────────────────────── */}
        <section className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(21rem,1fr)]">
          <Panel
            title="Recent Trades"
            icon={Rows3}
            action={hasTrades ? { label: "View all", href: `/app/trades?account=${accountId}` } : undefined}
          >
            <div className="pb-2">{recent}</div>
          </Panel>
          <Panel title="Account Details" icon={Wallet} action={{ label: "Edit", href: `/app/accounts/${accountId}/edit` }}>
            <dl className="px-6 pb-3">
              {details.map((detail, index) => (
                <div key={detail.term} className={cn("flex items-baseline justify-between gap-6 py-3", index > 0 && "border-line border-t")}>
                  <dt className="text-muted shrink-0 text-small leading-none">{detail.term}</dt>
                  <dd className="flex min-w-0 items-center justify-end gap-2 text-right text-small leading-none font-medium">
                    {detail.tone ? (
                      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", detail.tone === "active" ? "bg-accent" : "bg-line-strong")} />
                    ) : null}
                    <span className="truncate" title={detail.value}>{detail.value}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        </section>
      </AppPage>
    </SectionEntered>
  );
}

/** Closed trades before the page reads patterns into them. */
const PATTERN_TRADES = 5;

const WEEKDAY: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};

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
    <section className={cn(styles.card, styles.rise, "motion-entry", "flex min-h-0 flex-col overflow-hidden", className)} style={{ "--d": "380ms" } as React.CSSProperties}>
      <div className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-6 py-3">
        <h2 className="flex items-center gap-3 text-[1rem] leading-none font-semibold tracking-[-0.015em]">
          <span className="bg-accent/10 text-accent flex size-7 items-center justify-center rounded-lg">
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

/** The cluster's dial: a half circle from floor to target, the needle sweeping to the share once. */
function Speedometer({ share, centre, caption, idle = false }: { share: number; centre: string; caption: string; idle?: boolean }) {
  const R = 170;
  const length = Math.PI * R;
  const arc = `M${200 - R},200 A${R},${R} 0 0 1 ${200 + R},200`;
  return (
    <div className="relative px-2">
      <svg viewBox="-20 -30 440 240" className="block w-full overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id="blend-arc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--color-error)" />
            <stop offset="45%" stopColor="var(--color-caution)" stopOpacity="0.8" />
            <stop offset="100%" stopColor="var(--color-accent)" />
          </linearGradient>
        </defs>
        {Array.from({ length: 11 }, (_, i) => {
          const a = Math.PI - (i / 10) * Math.PI;
          const r1 = R + 16;
          const r2 = R + (i % 5 === 0 ? 28 : 22);
          return <line key={i} x1={200 + r1 * Math.cos(a)} y1={200 - r1 * Math.sin(a)} x2={200 + r2 * Math.cos(a)} y2={200 - r2 * Math.sin(a)} className="stroke-line-strong" strokeWidth="2" strokeLinecap="round" />;
        })}
        <path d={arc} fill="none" className="stroke-line-strong" strokeWidth="16" strokeLinecap="round" />
        {idle ? null : <path
          d={arc}
          fill="none"
          stroke="url(#blend-arc)"
          strokeWidth="16"
          strokeLinecap="round"
          className={cn(styles.dial, "motion-entry")}
          style={{ "--len": `${length}`, "--off": `${length * (1 - share)}`, filter: "drop-shadow(0 0 6px color-mix(in oklab, var(--color-accent) 18%, transparent))" } as React.CSSProperties}
        />}
        <g className={idle ? undefined : cn(styles.needle, "motion-entry")} style={idle ? { transform: "rotate(-90deg)", transformOrigin: "200px 200px" } : ({ "--angle": `${-90 + share * 180}deg` } as React.CSSProperties)}>
          <line x1="200" y1="200" x2="200" y2={200 - R + 34} stroke={idle ? "var(--color-line-strong)" : "var(--color-text)"} strokeWidth="4" strokeLinecap="round" />
          <circle cx="200" cy={200 - R + 34} r="6" fill={idle ? "var(--color-line-strong)" : "var(--color-accent)"} style={idle ? undefined : { filter: "drop-shadow(0 0 4px color-mix(in oklab, var(--color-accent) 50%, transparent))" }} />
        </g>
        <circle cx="200" cy="200" r="12" fill="var(--color-surface-raised)" stroke={idle ? "var(--color-line-strong)" : "var(--color-accent)"} strokeWidth="3" />
      </svg>
      <div className="mt-3 text-center">
        <p className={cn("text-[1.875rem] leading-none font-semibold tracking-[-0.03em] tabular-nums", idle && "text-faint")}>{centre}</p>
        <p className="text-muted mt-2 text-[0.75rem] leading-none">{caption}</p>
      </div>
    </div>
  );
}
