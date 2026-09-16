import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { CapitalKindBadge } from "@/components/app/CapitalKindBadge";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  CAPITAL_KINDS,
  CAPITAL_KIND_LABELS,
  CAPITAL_KIND_MEANING,
  PROP_PHASE_SHORT_LABELS,
  groupByCapitalKind,
  isLivePhase,
  type TradingAccount,
} from "@/lib/trading/accounts";
import { MARKET_SPECS } from "@/lib/trading/markets";
import { formatCapital, formatMoney, formatPnl, type Money } from "@/lib/trading/money";
import {
  realisedCushion,
  targetProgress,
  type AccountPerformance,
  type TargetProgress,
} from "@/lib/trading/performance";
import { cn } from "@/lib/cn";

/**
 * The account list, grouped by what kind of money each account holds.
 *
 * Grouping is the point, not a convenience. A flat list invites a trader to read down it
 * and add the numbers up; three labelled blocks, each stating in a sentence what its money
 * actually is, make that mistake hard to make. It is the same rule the totals type enforces
 * in code, expressed once in the interface.
 *
 * ─── Why an account is a panel and not a row ───────────────────────────────────────
 *
 * A row says an account is an entry in a list of accounts. It is not: it is a pot of
 * somebody else's money with rules attached, or it is the trader's own savings, and those
 * are different enough that reading one should feel different from reading the other. The
 * row shape had every account — a $50k evaluation two days from its target and a cash
 * account with three trades in it — occupying the same four columns and saying the same
 * four things.
 *
 * ─── How this stays browsable at six accounts ──────────────────────────────────────
 *
 * By letting height follow substance. Every panel carries the identity and the four
 * figures, which is two compact bands. A standing band is added only where the trader has
 * actually configured a target for that account to be measured against — so a cash account
 * stays close to the height of the old row, and the evaluation a trader is living inside
 * is the tallest thing on the page. Nothing is padded to match its neighbour.
 */

/**
 * Everything worth saying about an account under its name, as separate items.
 *
 * Each market, then the phase, so the separator logic has one list to walk and cannot space
 * two markets differently from a market and a phase.
 *
 * The phase is the only thing here that takes a colour, and only while the account is live.
 * Passed, failed and closed are finished rather than good or bad — colouring them would
 * spend the product's one green signal on saying nothing, and a red would turn a failed
 * evaluation into an alarm the trader does not need to be shown twice.
 */
function accountMeta(account: TradingAccount): React.ReactNode[] {
  const items: React.ReactNode[] = account.markets.map((market) => MARKET_SPECS[market].label);

  if (account.phase) {
    const live = isLivePhase(account.phase);
    items.push(
      <span className={cn("inline-flex items-center gap-2", live ? "text-accent" : "text-muted")}>
        {live ? (
          <span className="bg-accent size-1.5 shrink-0 rounded-full" aria-hidden="true" />
        ) : null}
        {PROP_PHASE_SHORT_LABELS[account.phase]}
      </span>,
    );
  }

  /*
   * Archived sits here rather than in a chip of its own. It is a fact about the account
   * like the market and the phase, and this line already carries those — a chip would have
   * been a second row of height for one word.
   */
  if (account.status === "archived") items.push("Archived");

  return items;
}

/**
 * The account, named the way a trader says it.
 *
 * One line, firm and account together, because that is how a trader refers to it out loud
 * and because stacking them cost every panel a line it did not need. A cash account has no
 * firm, so it is simply its own name.
 */
function accountTitle(account: TradingAccount): string {
  const held = account.propFirm ?? account.broker ?? null;
  return held ? `${held} — ${account.name}` : account.name;
}

function AccountPanel({
  account,
  performance,
}: {
  account: TradingAccount;
  /** The same figures the account's own page shows, from the same calculation. */
  performance: AccountPerformance | undefined;
}) {
  const progress = performance ? targetProgress(performance, account.rules) : null;
  const cushion = performance ? realisedCushion(performance, account.rules) : null;

  return (
    <li>
      <Link
        href={`/app/accounts/${account.id}`}
        className="group border-line bg-surface hover:border-line-strong block rounded-2xl border p-4 transition-colors duration-200 sm:p-5"
      >
        {/*
         * ───────────────────────────────────────────────── identity and figures
         *
         * One band, not two. The figures sitting beside the identity rather than beneath
         * it is what keeps a panel close to the height of the row it replaces: the
         * identity is two lines, the figures are two shorter ones, and the band is as tall
         * as the taller of them rather than the sum.
         *
         * A single wrapping flex rather than two rendered copies — below `sm` the figures
         * drop to their own full-width line by wrapping, so the wide and narrow layouts
         * cannot drift apart because there is only one of them.
         */}
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
          {/*
           * `max-sm:basis-full` is what puts the figures on their own line on a phone.
           * With a zero basis the identity would simply shrink to nothing and the row
           * would never wrap, leaving a truncated name beside a full set of figures.
           */}
          <div className="min-w-0 flex-1 max-sm:basis-full">
            <h3 className="group-hover:text-accent truncate text-[1.0625rem] transition-colors duration-200">
              {accountTitle(account)}
            </h3>

            <p className="text-muted mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-small">
              {accountMeta(account).map((item, index) => (
                <span key={index} className="flex items-center gap-x-2.5">
                  {index > 0 ? (
                    <span className="text-faint" aria-hidden="true">
                      ·
                    </span>
                  ) : null}
                  {item}
                </span>
              ))}
            </p>
          </div>

          {/*
           * A flex row, never a grid.
           *
           * These four stood on end down the right-hand side, leaving a tall empty space
           * beside the name — the whole of why the panel read as a dashboard rather than a
           * summary. A grid computes its own track widths from an intrinsic size, and when
           * that computation goes against you the result is a column; four items in a flex
           * row are four items in a row at every width, with nothing to compute.
           *
           * Below `sm` the outer wrap drops the whole group onto its own full-width line,
           * where `justify-between` spreads it. The identity keeps a zero flex basis so it
           * truncates rather than pushing the figures off the row on a medium screen.
           */}
          {/*
           * The figures and the way in, as one wrap unit.
           *
           * The arrow sat in a band of its own at the foot of the panel, which cost every
           * account a line for a single glyph once the chips beside it were removed. Up
           * here it costs nothing: the band is already as tall as the identity.
           */}
          <div className="flex shrink-0 items-start gap-x-5">
            {/*
             * Content width, and grouped.
             *
             * `justify-between` spread the four figures across whatever width they were
             * given, which pushed Starting toward the middle of the panel and made the
             * identity and the figures read as two halves of a wide table rather than a
             * name with its numbers beside it. Nothing stretches them now: the group is as
             * wide as the four figures are, and the outer row's `justify-between` carries
             * it to the right-hand edge.
             */}
            <dl className="flex gap-x-4 sm:gap-x-9">
              {performance ? <AccountFigures performance={performance} /> : null}
            </dl>

            <ArrowUpRight
              className="text-faint group-hover:text-accent mt-1 size-4 shrink-0 transition-all duration-200 group-hover:-translate-y-0.5"
              strokeWidth={1.5}
              aria-hidden="true"
            />
          </div>
        </div>

        {/* ─────────────────────────────────────────────────────────────── standing */}
        {progress ? <TargetStanding progress={progress} cushion={cushion} /> : null}

      </Link>
    </li>
  );
}

/**
 * How far along a target an account is, as an inset rather than another band.
 *
 * ─── Why it is inset and not stacked ───────────────────────────────────────────────
 *
 * It is one idea — a relationship with a number the firm set — so it reads as one object
 * sitting inside the panel rather than as three more rows added to the bottom of it. The
 * darker ground is what does that work; a separator would have cost the same height and
 * still left three loose rows.
 *
 * ─── Why this band is conditional ──────────────────────────────────────────────────
 *
 * It appears only where a profit target has actually been entered. A cash account has no
 * firm setting it one, and an evaluation whose trader has not filled in the rules has
 * nothing here that would be true. Drawing an empty track in either case would put the
 * shape of a measurement on an account that has none, and the shape is the part a reader
 * remembers.
 *
 * ─── What the cushion is, and is not ───────────────────────────────────────────────
 *
 * Realised. Vertsai keeps no equity curve, so it cannot know how far this account fell
 * inside a day or how far an open position was down before it closed. Saying the drawdown
 * was untouched would be a claim about a curve that does not exist, on the one figure a
 * trader would act on hardest — so the words say realised, every time.
 */
function TargetStanding({
  progress,
  cushion,
}: {
  progress: TargetProgress;
  cushion: { remaining: Money; exceeded: boolean } | null;
}) {
  return (
    <div className="bg-bg border-line mt-3 rounded-xl border px-3.5 py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-muted truncate text-small">Progress to profit target</p>
        <p className="text-text shrink-0 text-small tabular-nums">
          {formatPnl(progress.made)}
          <span className="text-faint"> of {formatMoney(progress.target)}</span>
        </p>
      </div>

      {/*
       * A single hairline track. The one place on this page the accent is spent, because a
       * trader inside an evaluation is measured against exactly one number and this is it.
       *
       * aria-hidden: the same relationship is written above it in words and repeated as a
       * percentage below, so the bar adds a shape for the eye and nothing for a reader who
       * is not using one.
       */}
      <div
        aria-hidden="true"
        className="bg-surface-raised mt-2 h-1 w-full overflow-hidden rounded-full"
      >
        <div
          className="bg-accent h-full rounded-full transition-[width] duration-500"
          style={{ width: `${progress.share * 100}%` }}
        />
      </div>

      <div className="text-faint mt-2 flex items-baseline justify-between gap-4 text-small">
        {/*
         * Reached is stated rather than left at 100%, because the two are different things
         * to a trader: one is a bar that has filled and the other is the moment they go and
         * talk to their firm. Vertsai still does not say passed — the firm decides that.
         */}
        <p className="truncate tabular-nums">
          {progress.reached
            ? "Target reached — your firm confirms the outcome"
            : progress.behind
              ? "None of the target made yet"
              : `${progress.percent}% of the target`}
        </p>

        {cushion ? (
          <p className="shrink-0 tabular-nums">
            {cushion.exceeded
              ? `${formatMoney(cushion.remaining)} beyond the maximum loss`
              : `${formatMoney(cushion.remaining)} realised cushion left`}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * One figure and its name.
 *
 * The label above the value, left-aligned and tabular: on a panel these are read across as
 * a strip rather than scanned down as a column, and a right-aligned strip would leave four
 * ragged left edges under a left-aligned name.
 */
function Figure({
  label,
  value,
  tone = "plain",
}: {
  label: string;
  value: string;
  /*
   * ─── What the colours mean here ──────────────────────────────────────────────────
   *
   * A gain is emerald and a loss is red, because these are money and the sign of money is
   * the one thing a trader reads before anything else. A balance takes neither: it is a
   * position, not a result, and colouring it would turn "this is what the account holds"
   * into "this is how you are doing".
   *
   * The rule is about the sign of a financial figure and nothing else. Red is not this
   * product's colour for things that went badly — a failed evaluation, poor execution, a
   * retired Development and an unmet rule are all states rather than losses, and none of
   * them is an alarm.
   */
  tone?: "plain" | "gain" | "loss";
}) {
  return (
    <div className="min-w-0 text-left sm:text-right">
      <dt className="label text-faint leading-none">{label}</dt>
      <dd
        className={cn(
          "mt-1.5 truncate text-body tabular-nums",
          tone === "gain" ? "text-accent" : tone === "loss" ? "text-error" : "text-text",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * How a signed financial figure is coloured.
 *
 * Gain emerald, loss red, nothing-yet neutral. Kept as a function rather than written out
 * at the call site so the three-way rule has one definition — a fourth branch invented in
 * one component is how a product ends up with two ideas of what red means.
 *
 * Exactly nought is neutral. A scratched trade is not a small win and not a small loss, and
 * tinting it either way would put a direction on a figure that has none.
 */
function pnlTone(amount: Money | null): "plain" | "gain" | "loss" {
  if (!amount || amount.minor === 0) return "plain";
  return amount.minor > 0 ? "gain" : "loss";
}

/** The four figures, in one order everywhere. */
function AccountFigures({ performance }: { performance: AccountPerformance }) {
  const unavailable = performance.totalsStatus === "unavailable";

  return (
    <>
      <Figure
        label="Starting"
        value={
          performance.startingBalance ? formatCapital(performance.startingBalance) : "Not set"
        }
      />

      {/* A balance, not a result, so it carries no gain or loss colouring. */}
      <Figure
        label="Balance"
        value={
          !unavailable && performance.currentBalance
            ? formatCapital(performance.currentBalance)
            : "—"
        }
      />

      <Figure
        label="Net P&L"
        value={!unavailable && performance.netPnl ? formatPnl(performance.netPnl) : "—"}
        tone={pnlTone(unavailable ? null : performance.netPnl)}
      />

      <Figure
        label="Trades"
        value={!unavailable && performance.trades !== null ? String(performance.trades) : "—"}
      />
    </>
  );
}

export function AccountList({
  accounts,
  performance,
}: {
  accounts: TradingAccount[];
  /** Keyed by account id. Absent for an account whose totals were not read. */
  performance?: Map<string, AccountPerformance>;
}) {
  const active = accounts.filter((account) => account.status === "active");
  const archived = accounts.filter((account) => account.status === "archived");
  const grouped = groupByCapitalKind(active);

  return (
    <div className="space-y-12">
      {CAPITAL_KINDS.filter((kind) => grouped[kind].length > 0).map((kind) => (
        <section key={kind}>
          <div className="border-line flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t pt-5">
            <div className="flex items-center gap-3">
              <SectionLabel as="h2">{CAPITAL_KIND_LABELS[kind]}</SectionLabel>
              <CapitalKindBadge capitalKind={kind} />
            </div>
            <p className="text-faint max-w-md text-small">{CAPITAL_KIND_MEANING[kind]}</p>
          </div>

          <ul className="mt-4 grid gap-3">
            {grouped[kind].map((account) => (
              <AccountPanel
                key={account.id}
                account={account}
                performance={performance?.get(account.id)}
              />
            ))}
          </ul>
        </section>
      ))}

      {archived.length > 0 ? (
        <section>
          <div className="border-line flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t pt-5">
            <SectionLabel as="h2" tone="faint">
              Archived
            </SectionLabel>
            <p className="text-faint max-w-md text-small">
              Kept, not deleted. Their history stays available to behavioural analysis.
            </p>
          </div>

          <ul className="mt-4 grid gap-3 opacity-60">
            {archived.map((account) => (
              <AccountPanel
                key={account.id}
                account={account}
                performance={performance?.get(account.id)}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
