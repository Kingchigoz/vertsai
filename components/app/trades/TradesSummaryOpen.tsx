import Link from "next/link";
import { ListChecks, PieChart, Wallet } from "lucide-react";

import type { OpenPositionsSummaryView } from "@/lib/trading/trades-summary";
import { dayText, instantText, marketLabel } from "@/components/app/trades/trades-ui";
import { TradesSummaryShell } from "@/components/app/trades/TradesSummaryShell";
import { CARDS_CLASS, CARD_WIDE, MoneyValue, SetupBars, Stat, SummaryCard, sharePercent } from "@/components/app/trades/TradesSummaryParts";

type Group = OpenPositionsSummaryView["groups"][number];

/* Donut slice colours, as in open.png: distinct cool hues, red kept for losses only. */
const SLICES = ["#14d1a1", "#38bdf8", "#5eead4", "#3b82f6", "#079b7d", "#94a3b8"];
const OTHER = "var(--color-line-strong)";

/** Open positions by symbol, weighted by count (Vertsai has no live price to weight by value). */
function SymbolDonut({ summary }: { summary: OpenPositionsSummaryView }) {
  const slices = [
    ...summary.bySymbol.map((s, i) => ({ key: `${s.market}:${s.symbol}`, label: s.symbol, market: s.market, share: s.share, color: SLICES[i] ?? SLICES[5] })),
    ...(summary.otherSymbols.symbols > 0
      ? [{ key: "other", label: `${summary.otherSymbols.symbols} more`, market: null, share: summary.otherSymbols.share, color: OTHER }]
      : []),
  ];
  const repeated = new Set(summary.bySymbol.filter((s, i, all) => all.findIndex((o) => o.symbol === s.symbol) !== i).map((s) => s.symbol));
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:gap-7">
      <div className="relative size-32 shrink-0">
        <svg viewBox="0 0 42 42" className="size-full -rotate-90" aria-hidden="true">
          <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--color-line)" strokeWidth="5" />
          {slices.map((s) => {
            const length = Math.max(0, s.share * 100 - (slices.length > 1 ? 0.8 : 0));
            const el = (
              <circle key={s.key} cx="21" cy="21" r="15.9155" fill="none" stroke={s.color} strokeWidth="5" strokeDasharray={`${length} ${100 - length}`} strokeDashoffset={-offset} />
            );
            offset += s.share * 100;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[1.5rem] leading-none font-semibold tabular-nums">{summary.positions}</span>
          <span className="text-muted mt-1 text-small">{summary.positions === 1 ? "Position" : "Positions"}</span>
        </div>
      </div>
      <ul className="w-full max-w-xs min-w-0 space-y-2">
        {slices.map((s) => (
          <li key={s.key} className="flex items-center gap-3 text-small">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className={s.market ? "text-text min-w-0 flex-1 truncate" : "text-muted min-w-0 flex-1 truncate"} title={s.label}>
              {s.label}
              {s.market && (repeated.has(s.label) || s.market !== "stocks") ? <span className="text-faint"> · {marketLabel(s.market)}</span> : null}
            </span>
            <span className="text-muted shrink-0 tabular-nums">{sharePercent(s.share)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* Where open.png shows unrealized P&L, Vertsai shows what it honestly knows without a quote feed:
 * realized gross from recorded partial exits, costs, and the shape of the open book. */
function Realized({ summary, g, multi }: { summary: OpenPositionsSummaryView; g: Group; multi: boolean }) {
  return (
    <div>
      <div className="text-[clamp(1.625rem,2.2vw,2rem)] leading-none font-semibold tracking-[-0.025em]">
        <MoneyValue money={g.realizedGrossToDate} />
      </div>
      <p className="text-faint mt-1 text-[0.75rem]">
        Gross from recorded partial exits, before costs{multi ? ` · ${g.positions} of these positions` : ""}
      </p>
      <dl className="border-line mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-5">
        <Stat label="Long / Short">
          {summary.long}
          <span className="text-faint"> / </span>
          {summary.short}
        </Stat>
        <Stat label="Partially Closed">{summary.partiallyClosed}</Stat>
        <Stat label="Recorded Costs"><MoneyValue money={g.recordedCosts} signed={false} /></Stat>
        <Stat label="Oldest Open">
          <Link href={g.oldestOpen.detailHref} prefetch={false} className="text-accent-ink -my-2 inline-flex items-center py-2 hover:underline">
            {g.oldestOpen.symbol}
          </Link>
          <span className="text-faint text-small font-normal"> · {dayText(g.oldestOpen.openedAt.slice(0, 10))}</span>
        </Stat>
      </dl>
    </div>
  );
}

export function TradesSummaryOpen({ summary }: { summary: OpenPositionsSummaryView }) {
  const multi = summary.groups.length > 1;
  const asOf = summary.scope.asOf ? ` · as of ${instantText(summary.scope.asOf, "UTC")} UTC` : "";
  const panels = summary.groups.map((g) => ({
    key: g.key,
    label: g.label + (g.accountCount > 1 ? ` · ${g.accountCount} accounts` : ""),
    node: (
      <div className={CARDS_CLASS}>
        <SummaryCard icon={PieChart} title="Open Positions by Symbol"><SymbolDonut summary={summary} /></SummaryCard>
        <SummaryCard icon={Wallet} title="Realized To Date (Open)"><Realized summary={summary} g={g} multi={multi} /></SummaryCard>
        <SummaryCard icon={ListChecks} title="Top Setups (Open)" className={CARD_WIDE}><SetupBars setup={summary.bySetup} /></SummaryCard>
      </div>
    ),
  }));
  return (
    <TradesSummaryShell
      ariaLabel="Open positions summary"
      scopeLine={`Summary of all ${summary.scope.includedTrades} matching open ${summary.scope.includedTrades === 1 ? "position" : "positions"}${asOf}`}
      panels={panels}
      initialKey={summary.groups.reduce<Group | undefined>((best, g) => (!best || g.positions > best.positions ? g : best), undefined)?.key}
    />
  );
}
