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
import { formatCapital, formatPnl } from "@/lib/trading/money";
import type { AccountPerformance } from "@/lib/trading/performance";
import { cn } from "@/lib/cn";

/**
 * The account list, grouped by what kind of money each account holds.
 *
 * Grouping is the point, not a convenience. A flat list invites a trader to read down
 * it and add the numbers up; three labelled blocks, each stating in a sentence what its
 * money actually is, make that mistake hard to make. It is the same rule the totals type
 * enforces in code, expressed once in the interface.
 */
/**
 * Everything worth saying about an account under its name, as separate items.
 *
 * Each market, then the status, so the row's separator logic has one list to walk and
 * cannot space two markets differently from a market and a status.
 *
 * The status is the only thing here that takes a colour, and only while the account is
 * live. Passed, failed and closed are finished rather than good or bad — colouring them
 * would spend the product's one green signal on saying nothing, and a red would turn a
 * failed evaluation into an alarm the trader does not need to be shown twice.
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

  return items;
}

function AccountRow({
  account,
  performance,
}: {
  account: TradingAccount;
  /** The same figures the account's own page shows, from the same calculation. */
  performance: AccountPerformance | undefined;
}) {
  return (
    <li className="border-line border-b last:border-b-0">
      {/*
        * A row, not a card.
        *
        * The figures sat under the identity before, which cost a second band of height
        * for every account and made twenty of them a page nobody scrolls. Beside it they
        * cost none: the identity is two lines and the figures are two shorter ones, so
        * the row is as tall as the taller of the two rather than the sum.
        *
        * Below lg there is no horizontal room for both, so the figures drop underneath —
        * which is the one place the extra height is worth paying.
        */}
      <Link
        href={`/app/accounts/${account.id}`}
        className="group flex items-center gap-5 py-3.5"
      >
        <span className="min-w-0 flex-1">
          <span className="group-hover:text-accent block truncate text-[1.0625rem] transition-colors duration-200">
            {account.propFirm ? `${account.propFirm} — ` : ""}
            {account.name}
          </span>

          {/*
            * What distinguishes this account from the others, and nothing else.
            *
            * The market, because a trader with twenty accounts has stocks ones and
            * futures ones and should not open either to find out which. The status,
            * because a passed evaluation and a live one are not the same account.
            *
            * Read as text, not drawn as controls. There is nothing here to press — the
            * row already opens the account — so a separator and a colour carry the
            * distinction with none of the furniture.
            *
            * One list with one separator between every pair, rather than markets glued
            * by one rule and the status by another. That is what makes an account
            * trading two markets space itself the same way as one trading a single one.
            */}
          <span className="text-muted mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-body">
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
          </span>

          {/* Narrow enough that the figures cannot sit beside the identity. */}
          {performance ? (
            <span className="mt-3 grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4 lg:hidden">
              <AccountFigures performance={performance} />
            </span>
          ) : null}
        </span>

        {performance ? (
          <span className="hidden shrink-0 items-center gap-5 lg:flex">
            <AccountFigures performance={performance} />
          </span>
        ) : null}

        <ArrowUpRight
          className="text-faint group-hover:text-accent size-4 shrink-0 transition-all duration-200 group-hover:-translate-y-0.5"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </Link>
    </li>
  );
}

/**
 * One figure and its name, stacked tight.
 *
 * The label sits above the value rather than beside it, so the pair is two short lines
 * that fit inside the identity's own height and cost the row nothing. Right-aligned and
 * tabular, because a column of figures is read by scanning down it.
 */
function Figure({
  label,
  value,
  tone = "plain",
}: {
  label: string;
  value: string;
  tone?: "plain" | "gain";
}) {
  return (
    <span className="block min-w-[4.5rem] text-right">
      <span className="text-faint label block leading-none">{label}</span>
      <span
        className={cn(
          "mt-1.5 block text-small tabular-nums",
          tone === "gain" ? "text-accent" : "text-text",
        )}
      >
        {value}
      </span>
    </span>
  );
}

/**
 * The four figures, in one order everywhere.
 *
 * Rendered twice per row — once beside the identity on a wide screen, once beneath it on
 * a narrow one — from one definition, so the two layouts cannot drift apart.
 */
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

      {/* A balance, not a result, so it carries no gain colouring. */}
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
        tone={
          !unavailable && performance.netPnl && performance.netPnl.minor > 0 ? "gain" : "plain"
        }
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

          <ul className="mt-2">
            {grouped[kind].map((account) => (
              <AccountRow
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

          <ul className="mt-2 opacity-60">
            {archived.map((account) => (
              <AccountRow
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
