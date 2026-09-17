import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  LineChart,
  type LucideIcon,
  PieChart,
  ShieldCheck,
  Wallet,
} from "lucide-react";

import { AccountActionsMenu } from "@/components/app/AccountActionsMenu";
import { AccountBasisSelect } from "@/components/app/AccountBasisSelect";
import { AccountEquityPro } from "@/components/app/AccountEquityPro";
import { AccountViewSwitch } from "@/components/app/AccountViewSwitch";
import {
  PerformanceByDay,
  PerformanceBySetup,
  WinLossDistribution,
} from "@/components/app/AccountProPanels";
import { cn } from "@/lib/cn";
import { EQUITY_RANGES, type EquityCurve, type EquityRange } from "@/lib/trading/account-equity";
import type { RuleLevel, SetupResult, WeekdayResult } from "@/lib/trading/account-analytics";
import type { SimpleRule } from "@/components/app/AccountSimple";

/** The identity block both views draw, worded by the page exactly once. */
export interface AccountHeader {
  title: string;
  facts: string[];
  status: { label: string; tone: "active" | "archived" };
}

/**
 * The Pro reading of an account.
 *
 * ─── What Pro is for ───────────────────────────────────────────────────────────────
 *
 * Simple answers four questions in the order a trader asks them. Pro answers the ones they
 * ask second: not "how much have I made" but "where is it coming from, and how close am I
 * to the line". Everything on it is a distribution or a comparison — the balance against
 * the firm's rules, the week against itself, the wins against the losses, the setups
 * against each other.
 *
 * ─── It is the same account ───────────────────────────────────────────────────────
 *
 * Every figure shared with Simple arrives from the same place Simple gets it: the balance
 * and P&L from accountPerformance, the curve from the same day rollups, the rules from
 * ruleDetailRows. Pro adds distributions on top and computes none of the shared numbers
 * again, which is the property worth protecting — two views that can disagree about a
 * balance are two products.
 *
 * ─── Density ──────────────────────────────────────────────────────────────────────
 *
 * Pro is meant to be dense; that is the point of it. It is not meant to be cramped, so the
 * page is built as four bands — the chart and the account, a rail of figures, three
 * distributions, then the rules and the recent trades — and each band keeps its own rhythm
 * instead of everything sharing one grid.
 */

export interface ProFigure {
  label: string;
  value: string;
  tone?: "plain" | "gain" | "loss";
  /** A second line beneath the figure. Absent where there is nothing true to add. */
  note?: string | null;
  noteTone?: "gain" | "loss";
  /** The small drawing to its right, already built by the page. */
  visual?: React.ReactNode;
  /** A bar beneath, where the figure is a share of something. */
  bar?: { share: number; tone: "accent" | "warn" };
}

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
  figures: ProFigure[];
  figuresNote: string | null;
  weekdays: WeekdayResult[];
  outcomes: { winning: number | null; losing: number | null; trades: number | null };
  setups: { rows: SetupResult[]; other: SetupResult | null; unavailable: boolean };
  rules: SimpleRule[];
  rulesTitle: string;
  rulesNote: string | null;
  details: { term: string; value: string; tone?: "active" | "archived" }[];
  recent: React.ReactNode;
  hasTrades: boolean;
  actions: React.ReactNode;
  lineage: React.ReactNode;
}

export function AccountPro(props: AccountProProps) {
  const {
    accountId, header, curve, curveNote, range, levels, currency,
    basis, figures, figuresNote, weekdays, outcomes, setups,
    rules, rulesTitle, rulesNote, details, recent, hasTrades, actions, lineage,
  } = props;

  return (
    <div className="-mx-5 px-5 sm:-mx-10 sm:px-6">
      <div className="mx-auto w-full max-w-[1310px] pb-4">
        {/* ── identity ───────────────────────────────────────────────────── */}
        <p className="text-faint pt-6 text-small">
          <Link href="/app/accounts" className="hover:text-muted transition-colors duration-150">
            Accounts
          </Link>
          <span className="mx-2" aria-hidden="true">›</span>
          <span className="text-muted">{header.title}</span>
        </p>

        <div className="mt-2.5 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
          <div className="min-w-0">
            <h1 className="text-[clamp(1.5rem,2.6vw,2.125rem)] leading-[1.1] font-semibold tracking-[-0.025em] break-words">
              {header.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-small">
              {header.facts.map((fact, index) => (
                <span key={fact} className="text-muted flex items-center gap-3">
                  {index > 0 ? <span className="text-faint" aria-hidden="true">·</span> : null}
                  {fact}
                </span>
              ))}
              <span
                className={cn(
                  "rounded-full border px-3 py-1",
                  header.status.tone === "active"
                    ? "border-accent/40 text-accent"
                    : "border-line text-faint",
                )}
              >
                {header.status.label}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <AccountViewSwitch view="pro" accountId={accountId} range={range} />
            <AccountActionsMenu>{actions}</AccountActionsMenu>
          </div>
        </div>

        {/* ── band one: the account against its rules, and what it is ────── */}
        <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)] gap-3.5 xl:grid-cols-[minmax(0,1fr)_23rem]">
          <Panel
            title="Account Equity Curve"
            icon={LineChart}
            trailing={
              curve && curve.points.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                <nav aria-label="How far back to show" className="border-line bg-bg/70 flex rounded-lg border p-0.5">
                  {EQUITY_RANGES.map((option) => (
                    <Link
                      key={option}
                      href={`/app/accounts/${accountId}?view=pro&range=${option}${basis.current === "pnl" ? "&basis=pnl" : ""}`}
                      scroll={false}
                      aria-current={option === range ? "page" : undefined}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-small transition-colors duration-150",
                        option === range ? "bg-accent text-bg font-semibold" : "text-faint hover:text-muted",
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
            {curve && curve.points.length > 0 ? (
              <>
                {/*
                 * The key, before the chart rather than after it. A reader meeting three
                 * dashed lines needs to know what they are before they start measuring
                 * against them, not once they have already guessed.
                 */}
                <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 px-4 pb-2 text-small">
                  <Key tone="accent" solid>
                    {curve.basis === "balance" ? "Balance" : "Net P&L"}
                  </Key>
                  {levels.map((level) => (
                    <Key key={level.key} tone={level.tone}>
                      {level.label}
                    </Key>
                  ))}
                </ul>

                <div className="flex flex-1 items-center px-4 pb-4">
                  <AccountEquityPro curve={curve} levels={levels} currency={currency} />
                </div>
              </>
            ) : (
              <p className="text-faint max-w-[60ch] px-5 pb-5 text-small">{curveNote}</p>
            )}
          </Panel>

          <Panel title="Account Details" icon={Wallet} action={{ label: "Edit", href: `/app/accounts/${accountId}/edit` }}>
            <dl className="divide-line divide-y">
              {details.map((detail) => (
                <div key={detail.term} className="flex items-baseline justify-between gap-4 px-4 py-2">
                  <dt className="text-muted shrink-0 text-small">{detail.term}</dt>
                  <dd className="flex min-w-0 items-center justify-end gap-2 text-right text-small font-medium tabular-nums">
                    {detail.tone ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          detail.tone === "active" ? "bg-accent" : "bg-line-strong",
                        )}
                      />
                    ) : null}
                    <span className="truncate">{detail.value}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>

        {/* ── band two: the figures, as a rail ───────────────────────────── */}
        <section className="mt-3.5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {figures.map((figure) => (
            <div key={figure.label} className="border-line bg-surface min-w-0 rounded-2xl border px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "truncate text-[1.1875rem] leading-none font-bold tracking-[-0.03em] tabular-nums",
                      figure.tone === "gain" && "text-accent",
                      figure.tone === "loss" && "text-error",
                    )}
                  >
                    {figure.value}
                  </p>
                  <p className="text-muted mt-1 truncate text-small">{figure.label}</p>
                </div>
                {figure.visual ? <div className="shrink-0">{figure.visual}</div> : null}
              </div>

              {figure.note ? (
                <p
                  className={cn(
                    "mt-2 truncate text-small tabular-nums",
                    figure.noteTone === "gain" && "text-accent",
                    figure.noteTone === "loss" && "text-error",
                    !figure.noteTone && "text-faint",
                  )}
                >
                  {figure.note}
                </p>
              ) : null}

              {figure.bar ? (
                <span className="bg-line-strong mt-1.5 block h-1.5 w-full overflow-hidden rounded-full">
                  <span
                    className={cn(
                      "block h-full rounded-full",
                      figure.bar.tone === "warn" ? "bg-error" : "bg-accent",
                    )}
                    style={{ width: `${Math.round(figure.bar.share * 100)}%` }}
                  />
                </span>
              ) : null}
            </div>
          ))}
        </section>

        {figuresNote ? (
          <p className="border-line text-faint mt-4 rounded-2xl border border-dashed px-5 py-3 text-small">
            {figuresNote}
          </p>
        ) : null}

        {/* ── band three: the distributions ──────────────────────────────── */}
        <section className="mt-3.5 grid gap-3.5 lg:grid-cols-2 2xl:grid-cols-3">
          <Panel title="Performance by Day" icon={BarChart3}>
            <PerformanceByDay days={weekdays} currency={currency} />
          </Panel>

          <Panel title="Win / Loss Distribution" icon={PieChart}>
            <WinLossDistribution
              winning={outcomes.winning}
              losing={outcomes.losing}
              trades={outcomes.trades}
            />
          </Panel>

          <Panel title="Performance by Setup" icon={LineChart} className="lg:col-span-2 2xl:col-span-1">
            <PerformanceBySetup
              rows={setups.rows}
              other={setups.other}
              currency={currency}
              unavailable={setups.unavailable}
            />
          </Panel>
        </section>

        {/* ── band four: the rules, and what was actually done ───────────── */}
        <section className="mt-3.5 grid gap-3.5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          {rules.length > 0 ? (
            <Panel
              title={rulesTitle}
              icon={ShieldCheck}
              action={{ label: "View rules", href: `/app/accounts/${accountId}/edit` }}
            >
              <ul className="space-y-3 px-4 pb-4">
                {rules.map((rule) => (
                  <li key={rule.term}>
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-muted text-small">{rule.term}</span>
                      <span className="text-[1.0625rem] font-semibold tabular-nums">{rule.value}</span>
                    </div>

                    <span
                      className={cn(
                        "bg-line-strong mt-2 block h-2 w-full overflow-hidden rounded-full",
                        rule.share === undefined && "opacity-40",
                      )}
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

                    <p className="text-faint mt-1.5 text-right text-small tabular-nums">
                      {rule.progress ?? rule.pending ?? ""}
                    </p>
                  </li>
                ))}
              </ul>

              {rulesNote ? (
                <p className="text-faint border-line border-t px-5 py-3 text-small">{rulesNote}</p>
              ) : null}
            </Panel>
          ) : null}

          <Panel
            title="Recent Trades"
            icon={LineChart}
            className={rules.length > 0 ? undefined : "xl:col-span-2"}
            action={hasTrades ? { label: "View all", href: `/app/trades?account=${accountId}` } : undefined}
          >
            {recent}
          </Panel>
        </section>

        {lineage ? <div className="mt-4">{lineage}</div> : null}
      </div>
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

/** Pro's container shape: a marked header, an optional control, and a body. */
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
    <section className={cn("border-line bg-surface flex min-w-0 flex-col overflow-hidden rounded-2xl border", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3 pb-2.5">
        <h2 className="flex items-center gap-2.5 text-[1rem] leading-tight font-semibold">
          <span className="bg-accent/12 text-accent flex size-7 items-center justify-center rounded-lg">
            <Icon className="size-3.5" strokeWidth={2} aria-hidden="true" />
          </span>
          {title}
        </h2>

        {trailing}

        {action ? (
          <Link
            href={action.href}
            className="text-accent group inline-flex items-center gap-1.5 text-small transition-opacity duration-150 hover:opacity-80"
          >
            {action.label}
            <ArrowRight
              className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
              strokeWidth={2}
              aria-hidden="true"
            />
          </Link>
        ) : null}
      </div>

      {children}
    </section>
  );
}
