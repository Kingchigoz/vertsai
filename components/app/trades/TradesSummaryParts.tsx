import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";
import { basisLabel, unavailableReason } from "@/components/app/trades/trades-ui";
import { formatMoney, formatPnl } from "@/lib/trading/money";
import type { ProfitFactor } from "@/lib/trading/account-analytics";
import type {
  SetupDistribution,
  SetupDistributionItem,
  SummaryAverage,
  SummaryMoney,
  SummaryRatio,
} from "@/lib/trading/trades-summary";

/* Format-only helpers for the Open / Closed summary bands. The server already decided every
 * figure; nothing here adds, divides or combines money. Percent and bar widths are plotting
 * of server-supplied shares/counts. */

const MONEY_REASON: Record<string, string> = {
  "unknown-individual-values": "Individual values unavailable",
  "no-trades": "No trades",
  "unsafe-total": "Too large to total",
};
const moneyReason = (reason: string | null) => (reason ? (MONEY_REASON[reason] ?? "Not recorded") : "Not recorded");

export const percentText = (fraction: number) => `${Math.round(fraction * 1000) / 10}%`;
export const sharePercent = (share: number) => `${(share * 100).toFixed(1)}%`;
export const pct = (n: number, of: number) => (of > 0 ? `${Math.min(100, Math.max(0, (n / of) * 100))}%` : "0%");

function tone(minor: number | null): string {
  if (minor === null || minor === 0) return "text-text";
  return minor > 0 ? "text-accent-ink" : "text-error";
}

export function NotKnown({ reason, className }: { reason?: string | null; className?: string }) {
  return (
    <span className={cn("text-faint", className)}>
      Not known
      {reason ? <span className="block text-[0.75rem] leading-snug font-normal">{reason}</span> : null}
    </span>
  );
}

/** A SummaryMoney. `signed` = P&L (toned, +/-); otherwise an unsigned amount (costs). */
function MoneyCoverage({ money }: { money: SummaryMoney }) {
  return (
    <details className="text-faint mt-1 text-[0.75rem] leading-snug font-normal">
      <summary className="focus-visible:outline-accent cursor-pointer rounded-sm py-1 focus-visible:outline-2 focus-visible:outline-offset-2">Basis &amp; coverage</summary>
      <ul className="mt-1 space-y-1">
        <li>{money.coverage.knownTrades} of {money.coverage.totalTrades} trades known</li>
        {money.coverage.bases.map((item) => <li key={item.basis}>{basisLabel(item.basis)} · {item.trades} {item.trades === 1 ? "trade" : "trades"}</li>)}
        {money.coverage.reasons.map((item) => <li key={item.reason}>{unavailableReason(item.reason)} · {item.trades} {item.trades === 1 ? "trade" : "trades"}</li>)}
      </ul>
    </details>
  );
}

export function MoneyValue({ money, signed = true, className }: { money: SummaryMoney; signed?: boolean; className?: string }) {
  const fmt = (minor: number) => (signed ? formatPnl({ minor, currency: money.currency }) : formatMoney({ minor, currency: money.currency }));
  if (money.state === "known" && money.amountMinor !== null) {
    return <div className={className}><span className={cn("tabular-nums", signed ? tone(money.amountMinor) : "text-text")}>{fmt(money.amountMinor)}</span><MoneyCoverage money={money} /></div>;
  }
  if (money.state === "partial" && money.knownSubtotalMinor !== null) {
    return (
      <div className={className}>
        {/* A partial subtotal is not a result, so it never wears gain/loss colour. */}
        <span className="text-text tabular-nums">{fmt(money.knownSubtotalMinor)}</span>
        <span className="text-faint block text-[0.75rem] leading-snug font-normal">
          Partial · Known so far · {money.coverage.knownTrades} of {money.coverage.totalTrades} trades known
        </span>
        <MoneyCoverage money={money} />
      </div>
    );
  }
  return <div className={className}><NotKnown reason={moneyReason(money.reason)} /><MoneyCoverage money={money} /></div>;
}

const AVG_REASON: Record<string, string> = {
  "unknown-outcomes": "Some results unknown",
  "no-qualifying-trades": "None yet",
  "unsafe-total": "Too large to total",
};

export function AverageValue({ average, forceTone }: { average: SummaryAverage; forceTone?: "gain" | "loss" }) {
  if (average.state === "known" && average.amountMinor !== null) {
    const color = forceTone === "gain" ? "text-accent-ink" : forceTone === "loss" ? "text-error" : tone(average.amountMinor);
    return <span className={cn("tabular-nums", color)}>{formatPnl({ minor: average.amountMinor, currency: average.currency })}</span>;
  }
  return <NotKnown reason={average.reason ? AVG_REASON[average.reason] : null} />;
}

export function WinRateValue({ ratio, compact }: { ratio: SummaryRatio; compact?: boolean }) {
  if (ratio.state === "known" && ratio.value !== null) {
    return (
      <span className="tabular-nums">
        {percentText(ratio.value)}
        {compact ? null : <span className="text-faint block truncate text-[0.6875rem] leading-snug font-normal" title={`${ratio.numerator} of ${ratio.denominator} decided trades won`}>{ratio.numerator}/{ratio.denominator} decided</span>}
      </span>
    );
  }
  if (compact) return <span className="text-faint" aria-label="Not known">—</span>;
  return <NotKnown reason={ratio.reason === "unknown-outcomes" ? "Some results unknown" : ratio.reason === "no-decided-trades" ? "No wins or losses yet" : null} />;
}

export function ProfitFactorValue({ factor }: { factor: ProfitFactor }) {
  if (factor.status === "available") return <span className="tabular-nums">{factor.value.toFixed(2)}</span>;
  if (factor.status === "no-losses") return <span>No losses</span>;
  if (factor.status === "no-trades") return <span className="text-faint">—</span>;
  return <NotKnown />;
}

/* ───────────────────────────────────────────── layout atoms ───── */
/* The bands follow open.png / Closed.png: three separate cards under the table. */

/* Beside the filter rail the ledger column is narrower, so three across waits for 2xl. */
export const CARDS_CLASS = "grid gap-4 md:grid-cols-2 2xl:grid-cols-[minmax(0,1.06fr)_minmax(0,1.04fr)_minmax(0,1fr)]";
export const CARD_WIDE = "md:col-span-2 2xl:col-span-1";

export function SummaryCard({ icon: Icon, title, action, className, children }: { icon: LucideIcon; title: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={cn(glass.tile, "@container px-5 pt-5 pb-5 sm:px-6", className)}>
      <div className="mb-5 flex min-h-8 items-center justify-between gap-3">
        <h3 className="text-muted flex min-w-0 items-center gap-2.5 text-small font-medium">
          <span aria-hidden="true" className={cn(glass.mono, "text-accent-ink flex size-8 shrink-0 items-center justify-center rounded-[0.625rem]")}>
            <Icon className="size-4" strokeWidth={1.75} />
          </span>
          <span className="truncate">{title}</span>
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, children, hint, title, wrapLabel = false }: { label: string; children: React.ReactNode; hint?: string; title?: string; wrapLabel?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className={cn("text-muted text-[0.8125rem]", wrapLabel ? "leading-snug" : "truncate")} title={title}>
        {label}
        {title ? <span className="sr-only"> ({title.toLowerCase()})</span> : null}
      </dt>
      <dd className="mt-1.5 text-[1.0625rem] leading-tight font-semibold tabular-nums">{children}</dd>
      {hint ? <p className="text-faint mt-1 text-[0.75rem] leading-snug">{hint}</p> : null}
    </div>
  );
}

/** Ranked rows, as in the reference: name · bar · count · share. */
export function SetupBars({ setup }: { setup: Pick<SetupDistribution, "other" | "noSetup"> & { items: SetupDistributionItem[] } }) {
  const empty = setup.items.length === 0 && setup.other.trades === 0 && setup.noSetup.trades === 0;
  if (empty) return <p className="text-faint text-small">No setups recorded.</p>;
  const rows = [
    ...setup.items.map((item) => ({
      key: item.key,
      name: `${item.name} · v${item.revision}${setup.items.some((other) => other.setupId !== item.setupId && other.name === item.name && other.revision === item.revision) ? ` · ${item.setupId}` : ""}`,
      muted: item.labelState === "unavailable", trades: item.trades, share: item.share, bar: true,
    })),
    ...(setup.other.trades > 0 ? [{ key: "other", name: `${setup.other.revisions} other setup ${setup.other.revisions === 1 ? "version" : "versions"}`, muted: true, trades: setup.other.trades, share: setup.other.share, bar: true }] : []),
    ...(setup.noSetup.trades > 0 ? [{ key: "none", name: "No setup", muted: true, trades: setup.noSetup.trades, share: setup.noSetup.share, bar: true }] : []),
  ];
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.key} className="grid grid-cols-[minmax(0,1.3fr)_minmax(2.5rem,1fr)_auto_3.25rem] items-center gap-3 text-small">
          <span className={cn("[overflow-wrap:anywhere]", row.muted ? "text-muted" : "text-text")} title={row.name}>{row.name}</span>
          <span className="bg-line h-1.5 overflow-hidden rounded-full" aria-hidden="true">
            <span className={cn("block h-full rounded-full", row.key === "none" || row.key === "other" ? "bg-line-strong" : "bg-accent")} style={{ width: `${Math.min(100, row.share * 100)}%` }} />
          </span>
          <span className="text-muted text-right tabular-nums">{row.trades}</span>
          <span className="text-muted text-right tabular-nums">{sharePercent(row.share)}</span>
        </li>
      ))}
    </ul>
  );
}
