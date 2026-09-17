import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  LineChart,
  Pencil,
  ShieldCheck,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { AccountEquityChart } from "@/components/app/AccountEquityChart";
import { AccountActionsMenu } from "@/components/app/AccountActionsMenu";
import { AccountViewSwitch } from "@/components/app/AccountViewSwitch";
import { cn } from "@/lib/cn";
import type { EquityCurve, EquityRange } from "@/lib/trading/account-equity";
import { EQUITY_RANGES } from "@/lib/trading/account-equity";

/**
 * The Simple reading of an account.
 *
 * ─── What Simple is for ────────────────────────────────────────────────────────────
 *
 * One glance, answering four questions in the order a trader asks them: what is this
 * account worth, how did it get there, where does it stand against what the firm demands,
 * and what have I done lately. Everything on it is one figure or one shape; nothing asks
 * to be studied. The deeper reading — scales, distributions, per-setup breakdowns — is
 * what Pro is for, and half of it here would leave both views saying the same thing badly.
 *
 * ─── Why one panel and a rail of figures ───────────────────────────────────────────
 *
 * The balance and its curve are the same fact, so they share a surface rather than sitting
 * in two boxes arguing about which is the headline. The four figures below are peers and
 * are drawn as peers. Everything after that is separated by a rule, not by another border.
 *
 * ─── It computes nothing ───────────────────────────────────────────────────────────
 *
 * Every figure arrives derived: the balance and P&L from accountPerformance, the target
 * from targetProgress, the cushion from realisedCushion, the curve from account-equity.
 * There is no arithmetic about money in this file, which is what lets the page and the
 * account list agree without either of them being the authority.
 */

export interface SimpleFigure {
  /** A small mark, so four peers can be told apart at a glance rather than read. */
  icon: LucideIcon;
  label: string;
  value: string;
  /** A second line beneath the figure. Absent where there is nothing true to add. */
  note?: string | null;
  tone?: "plain" | "gain" | "loss";
  /** The note carries colour where it is itself a gain or a loss. */
  noteTone?: "gain" | "loss";
  /**
   * The short figure that sits opposite the note, on the same line.
   *
   * Given rather than derived from the share, because the share is not always worth saying
   * twice: a win rate whose whole value is already "58%" does not need a "58%" beside it,
   * and only the page knows which figure that is.
   */
  aside?: string;
  /** 0–1, drawn as a hairline beneath the figure. Absent where nothing is being filled. */
  share?: number;
  shareTone?: "accent" | "warn";
}

export interface SimpleRule {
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
}

export interface AccountSimpleProps {
  accountId: string;
  title: string;
  /** Size · markets · currency, already worded. */
  facts: string[];
  status: { label: string; tone: "active" | "archived" };
  headline: { label: string; value: string; deltaValue: string | null; deltaTone: "gain" | "loss" | "plain" } ;
  curve: EquityCurve | null;
  range: EquityRange;
  /** Absent when the account has no day rollup to draw from, with the reason. */
  curveNote: string | null;
  figures: SimpleFigure[];
  /** Why the figures are missing, where they are. */
  figuresNote: string | null;
  rules: SimpleRule[];
  /** Contextual: a funded account's rules are not an evaluation's. */
  rulesTitle: string;
  rulesNote: string | null;
  /** A detail may carry a mark, where the value is a state rather than a quantity. */
  details: { term: string; value: string; tone?: "active" | "archived" }[];
  recent: React.ReactNode;
  hasTrades: boolean;
  /** The rows of the header's overflow menu. Which of them apply is the page's to know. */
  actions: React.ReactNode;
  lineage: React.ReactNode;
}

export function AccountSimple(props: AccountSimpleProps) {
  const {
    accountId, title, facts, status, headline, curve, range, curveNote,
    figures, figuresNote, rules, rulesTitle, rulesNote, details, recent, hasTrades, actions, lineage,
  } = props;

  return (
    /*
     * Wider than the shell's default gutter, and nothing else.
     *
     * The ground is the shell's now, so this no longer paints anything — it only takes back
     * some of the page margin, because the approved design gives this page's columns more of
     * the width than the standard gutter leaves them. The negative margin cancels the
     * shell's padding and the smaller one puts less of it back, which does that without a
     * viewport unit and without risking a sideways scrollbar.
     */
    <div className="-mx-5 px-5 sm:-mx-10 sm:px-6">
      <div className="mx-auto w-full max-w-[1310px] pb-4">
        {/* ── identity ───────────────────────────────────────────────────── */}
        <p className="text-faint pt-6 text-small">
          <Link href="/app/accounts" className="hover:text-muted transition-colors duration-150">
            Accounts
          </Link>
          <span className="mx-2" aria-hidden="true">›</span>
          <span className="text-muted">{title}</span>
        </p>

        {/*
         * The rail starts at the top of the page, not below the title.
         *
         * What an account *is* — its firm, its size, its clock — is reference material, and
         * reference material belongs beside the page rather than after it. Running the
         * column the full height means the name and the figures share the left column and
         * the rail fills the space next to them, instead of leaving a band of empty ground
         * to the right of the heading.
         */}
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="min-w-0 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
              <div className="min-w-0">
                <h1 className="text-[clamp(1.5rem,2.6vw,2.125rem)] leading-[1.1] font-semibold tracking-[-0.025em] break-words">
                  {title}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-small">
                  {facts.map((fact, index) => (
                    <span key={fact} className="text-muted flex items-center gap-3">
                      {index > 0 ? <span className="text-faint" aria-hidden="true">·</span> : null}
                      {fact}
                    </span>
                  ))}
                  <span
                    className={cn(
                      "rounded-full border px-3 py-1",
                      status.tone === "active"
                        ? "border-accent/40 text-accent"
                        : "border-line text-faint",
                    )}
                  >
                    {status.label}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                <AccountViewSwitch view="simple" accountId={accountId} range={range} />
                <AccountActionsMenu>{actions}</AccountActionsMenu>
              </div>
            </div>

            {/*
             * ─── The hero ──────────────────────────────────────────────────────────
             *
             * The balance on the left, the curve filling the right of the same surface and
             * running to its bottom and right edges. No padding between the chart and the
             * border: it is the card's own floor, not a picture placed inside it — which is
             * most of the difference between a trading product and a settings page.
             */}
            <section className="border-line bg-surface relative isolate min-h-[176px] overflow-hidden rounded-2xl border">
              <div className="relative z-10 flex flex-wrap items-start justify-between gap-6 p-6">
                <div className="min-w-0">
                  <p className="text-muted text-small">{headline.label}</p>
                  <p className="mt-1.5 text-[clamp(1.875rem,4.2vw,3rem)] leading-[1] font-bold tracking-[-0.035em] tabular-nums">
                    {headline.value}
                  </p>
                  {headline.deltaValue ? (
                    <p
                      className={cn(
                        "mt-2.5 flex items-center gap-2 text-body tabular-nums",
                        headline.deltaTone === "gain" && "text-accent",
                        headline.deltaTone === "loss" && "text-error",
                        headline.deltaTone === "plain" && "text-muted",
                      )}
                    >
                      {headline.deltaTone === "gain" ? (
                        <ArrowUpRight className="size-4" strokeWidth={2.5} aria-hidden="true" />
                      ) : headline.deltaTone === "loss" ? (
                        <ArrowDownRight className="size-4" strokeWidth={2.5} aria-hidden="true" />
                      ) : null}
                      {headline.deltaValue}
                    </p>
                  ) : null}
                </div>

                {curve && curve.points.length > 0 ? (
                  <nav
                    aria-label="How far back to show"
                    className="border-line-strong bg-bg/95 flex shrink-0 rounded-xl border p-1 backdrop-blur-sm"
                  >
                    {EQUITY_RANGES.map((option) => (
                      <Link
                        key={option}
                        href={`/app/accounts/${accountId}?range=${option}`}
                        scroll={false}
                        aria-current={option === range ? "page" : undefined}
                        className={cn(
                          "rounded-md px-3 py-1 text-small transition-colors duration-150",
                          option === range
                            ? "bg-accent text-bg font-semibold"
                            : "text-faint hover:text-muted",
                        )}
                      >
                        {option}
                      </Link>
                    ))}
                  </nav>
                ) : null}
              </div>

              {curve && curve.points.length > 0 ? (
                /*
                 * The whole card on a desktop; a band of its own on a phone.
                 *
                 * The curve is given the card's full height and passes behind the range
                 * switch, which is what the approved design does — the switch carries its own
                 * ground and rim precisely so it can sit over the fill. Holding the curve
                 * below that row instead kept them apart, but squashed the line into the
                 * bottom half of the card and stood it on the floor, which is the single
                 * thing that made this chart read differently from the design.
                 *
                 * There is no room for that arrangement on a phone — the balance alone fills
                 * the width — so the curve stops sitting behind the figures and takes a
                 * block beneath them instead, still running to the card's own edges.
                 */
                <div className="h-28 w-full sm:absolute sm:inset-y-0 sm:right-[2.5%] sm:left-[24%] sm:h-auto sm:w-auto">
                  <AccountEquityChart curve={curve} />
                </div>
              ) : null}


              {/* Said, where there is no history to draw — the card keeps its shape. */}
              {curve && curve.points.length > 0 ? null : (
                <p className="text-faint max-w-[56ch] px-6 pb-6 text-small">{curveNote}</p>
              )}
            </section>

            {/*
             * ─── Four figures, four cards ──────────────────────────────────────────
             *
             * Discrete and gapped, not one panel ruled into quarters. They are four answers
             * to four questions, and the eye should be able to land on one without reading
             * the others.
             */}
            <section className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
              {figures.map((figure) => (
                <div
                  key={figure.label}
                  className="border-line bg-surface flex min-w-0 flex-col rounded-2xl border px-6 py-4"
                >
                  <span className="bg-accent/12 text-accent flex size-8 items-center justify-center rounded-lg">
                    <figure.icon className="size-4" strokeWidth={2} aria-hidden="true" />
                  </span>

                  <p
                    className={cn(
                      "mt-2.5 text-[1.5rem] leading-none font-bold tracking-[-0.03em] tabular-nums",
                      figure.tone === "gain" && "text-accent",
                      figure.tone === "loss" && "text-error",
                    )}
                  >
                    {figure.value}
                  </p>
                  <p className="text-muted mt-1.5 text-small">{figure.label}</p>

                  {/*
                   * The note and the share are one line, not two.
                   *
                   * They are halves of the same sentence — how far along, and how far along
                   * as a number — and stacking them made a card twice the height of the one
                   * beside it holding no more. Where a figure has only one of the two, the
                   * line keeps its place rather than closing up, so four cards standing in a
                   * row stay the same height whatever each of them happens to know.
                   */}
                  <div className="mt-auto pt-2.5">
                    <div className="flex min-h-[1.25rem] items-baseline justify-between gap-3">
                      <span
                        className={cn(
                          "truncate text-small tabular-nums",
                          figure.noteTone === "gain" && "text-accent",
                          figure.noteTone === "loss" && "text-error",
                          !figure.noteTone && "text-faint",
                        )}
                      >
                        {figure.note}
                      </span>
                      {figure.aside ? (
                        <span className="text-muted shrink-0 text-small tabular-nums">
                          {figure.aside}
                        </span>
                      ) : null}
                    </div>

                    <span
                      className={cn(
                        "bg-line-strong mt-1.5 block h-1.5 w-full overflow-hidden rounded-full",
                        figure.share === undefined && "invisible",
                      )}
                    >
                      <span
                        className={cn(
                          "block h-full rounded-full",
                          figure.shareTone === "warn" ? "bg-error" : "bg-accent",
                        )}
                        style={{ width: `${Math.round((figure.share ?? 0) * 100)}%` }}
                      />
                    </span>
                  </div>
                </div>
              ))}
            </section>

            {figuresNote ? (
              <p className="border-line text-faint rounded-2xl border border-dashed px-5 py-3 text-small">
                {figuresNote}
              </p>
            ) : null}

            {/* ── the firm's rules, only where the trader set them ────────── */}
            {rules.length > 0 ? (
              <Panel
                title={rulesTitle}
                icon={ShieldCheck}
                action={{ label: "View rules", href: `/app/accounts/${accountId}/edit` }}
              >
                {/*
                 * One row, one column per rule — three of them, or four, or one.
                 *
                 * A fixed three-across turned a fourth rule into a second row holding a
                 * single wide column, which reads as a different kind of thing rather than
                 * the fourth of four. The count is small and bounded by what a firm can set,
                 * so the columns are simply told how many there are, and only below the
                 * breakpoint do they stack.
                 */}
                <div
                  className="grid grid-cols-1 lg:grid-cols-[repeat(var(--rule-columns),minmax(0,1fr))]"
                  style={{ "--rule-columns": rules.length } as React.CSSProperties}
                >
                  {rules.map((rule) => (
                    <div
                      key={rule.term}
                      className="border-line min-w-0 border-t px-6 py-3 first:border-t-0 lg:border-t-0 lg:border-l lg:first:border-l-0"
                    >
                      <p className="text-muted truncate text-small">{rule.term}</p>
                      <p className="mt-1 text-[1.1875rem] leading-none font-semibold tabular-nums">
                        {rule.value}
                      </p>

                      <span
                        className={cn(
                          "bg-line-strong mt-2.5 block h-2 w-full overflow-hidden rounded-full",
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

                      <p className="text-faint mt-2 text-small tabular-nums">
                        {rule.progress ?? rule.pending ?? ""}
                      </p>
                    </div>
                  ))}
                </div>

                {rulesNote ? (
                  <p className="text-faint border-line border-t px-5 py-3 text-small">{rulesNote}</p>
                ) : null}
              </Panel>
            ) : null}

            {/* ── recent trades ──────────────────────────────────────────── */}
            <Panel
              title="Recent trades"
              icon={LineChart}
              action={hasTrades ? { label: "View all", href: `/app/trades?account=${accountId}` } : undefined}
            >
              {recent}
            </Panel>

            {lineage}
          </div>

          {/* ── what this account is ─────────────────────────────────────── */}
          <aside className="min-w-0">
            <Panel
              title="Account details"
              icon={Wallet}
              action={{ label: "Edit", href: `/app/accounts/${accountId}/edit`, icon: Pencil }}
            >
              <dl className="divide-line divide-y">
                {details.map((detail) => (
                  <div key={detail.term} className="flex items-baseline justify-between gap-4 px-5 py-3">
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

          </aside>
        </div>
      </div>
    </div>
  );
}

/**
 * The page's one container shape.
 *
 * A marked header and a body. Written once so every panel shares a rhythm — the
 * alternative is four containers that drift apart by a few pixels each and make the page
 * feel assembled rather than designed.
 */
function Panel({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon: LucideIcon;
  action?: { label: string; href: string; icon?: LucideIcon };
  children: React.ReactNode;
}) {
  const ActionIcon = action?.icon;

  return (
    <section className="border-line bg-surface overflow-hidden rounded-2xl border">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 pt-3.5 pb-2.5">
        <h2 className="flex items-center gap-2.5 text-[1rem] leading-tight font-semibold">
          <span className="bg-accent/12 text-accent flex size-7 items-center justify-center rounded-lg">
            <Icon className="size-3.5" strokeWidth={2} aria-hidden="true" />
          </span>
          {title}
        </h2>

        {action ? (
          <Link
            href={action.href}
            className="text-accent group inline-flex items-center gap-1.5 text-small transition-opacity duration-150 hover:opacity-80"
          >
            {ActionIcon ? <ActionIcon className="size-3.5" strokeWidth={1.75} aria-hidden="true" /> : null}
            {action.label}
            {ActionIcon ? null : (
              <ArrowRight
                className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
                strokeWidth={2}
                aria-hidden="true"
              />
            )}
          </Link>
        ) : null}
      </div>

      {children}
    </section>
  );
}
