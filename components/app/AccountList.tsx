import Link from "next/link";
import { ArrowUpRight, CornerDownRight } from "lucide-react";

import { CapitalKindBadge, PhaseBadge } from "@/components/app/CapitalKindBadge";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  CAPITAL_KINDS,
  CAPITAL_KIND_LABELS,
  CAPITAL_KIND_MEANING,
  groupByCapitalKind,
  type TradingAccount,
} from "@/lib/trading/accounts";
import { MARKET_SPECS } from "@/lib/trading/markets";
import { formatMoney } from "@/lib/trading/money";

/**
 * The account list, grouped by what kind of money each account holds.
 *
 * Grouping is the point, not a convenience. A flat list invites a trader to read down
 * it and add the numbers up; three labelled blocks, each stating in a sentence what its
 * money actually is, make that mistake hard to make. It is the same rule the totals type
 * enforces in code, expressed once in the interface.
 */
function AccountRow({
  account,
  accounts,
}: {
  account: TradingAccount;
  accounts: readonly TradingAccount[];
}) {
  const source = account.sourceAccountId
    ? accounts.find((candidate) => candidate.id === account.sourceAccountId)
    : null;

  const size =
    account.category === "prop"
      ? account.accountSizeMinor
      : account.startingBalanceMinor;

  return (
    <li className="border-line border-b last:border-b-0">
      <Link
        href={`/app/settings/accounts/${account.id}`}
        className="group flex items-start gap-4 py-5"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="group-hover:text-accent text-[1.0625rem] transition-colors duration-200">
              {account.propFirm ? `${account.propFirm} — ` : ""}
              {account.name}
            </span>
            {account.phase ? <PhaseBadge phase={account.phase} /> : null}
          </span>

          <span className="text-faint mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-small">
            <span>{account.markets.map((m) => MARKET_SPECS[m].label).join(" · ")}</span>
            {size != null ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatMoney({ minor: size, currency: account.currency })}</span>
              </>
            ) : null}
            {account.category === "cash" && account.broker ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{account.broker}</span>
              </>
            ) : null}
          </span>

          {source ? (
            <span className="text-faint mt-2 flex items-center gap-2 text-xs">
              <CornerDownRight className="size-3.5 shrink-0" aria-hidden="true" />
              From {source.name}
            </span>
          ) : null}
        </span>

        <ArrowUpRight
          className="text-faint group-hover:text-accent mt-1 size-4 shrink-0 transition-all duration-200 group-hover:-translate-y-0.5"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </Link>
    </li>
  );
}

export function AccountList({ accounts }: { accounts: TradingAccount[] }) {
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
              <AccountRow key={account.id} account={account} accounts={accounts} />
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
              <AccountRow key={account.id} account={account} accounts={accounts} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
