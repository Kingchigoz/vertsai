import { BarChart3, LineChart, ListChecks } from "lucide-react";

import type { ClosedPositionsSummaryView } from "@/lib/trading/trades-summary";
import { instantText } from "@/components/app/trades/trades-ui";
import { TradesSummaryShell } from "@/components/app/trades/TradesSummaryShell";
import { PnlChart, PnlHeadline } from "@/components/app/trades/TradesSummaryChart";
import {
  AverageValue, CARDS_CLASS, CARD_WIDE, MoneyValue, ProfitFactorValue, SetupBars, Stat, SummaryCard, WinRateValue,
} from "@/components/app/trades/TradesSummaryParts";

type Group = ClosedPositionsSummaryView["groups"][number];

/* Closed.png's bottom row: performance grid, P&L over time, top setups. Avg. R is not shown:
 * Vertsai records no stop, so R does not exist. */
function Cards({ g }: { g: Group }) {
  return (
    <div className={CARDS_CLASS}>
      <SummaryCard icon={BarChart3} title="Closed Positions Performance">
        {/* Net P&L leads: it is the one figure a trader opens this tab for. */}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="text-faint text-[0.75rem] leading-none">Net P&amp;L</p>
            <MoneyValue money={g.netPnl} className="mt-2 text-[clamp(1.625rem,2.2vw,2rem)] leading-none font-semibold tracking-[-0.025em]" />
          </div>
          <div className="text-right">
            <p className="text-faint text-[0.75rem] leading-none">Win Rate</p>
            <p className="text-accent-ink mt-2 text-[1.25rem] leading-none font-semibold"><WinRateValue ratio={g.winRate} /></p>
          </div>
        </div>
        <dl className="border-line mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-5 @[21rem]:grid-cols-3">
          <Stat label="Total Trades">{g.closedTrades}</Stat>
          <Stat label="Profit Factor"><span className="text-accent-ink"><ProfitFactorValue factor={g.profitFactor} /></span></Stat>
          <Stat label="Avg. Win"><AverageValue average={g.averageWin} forceTone="gain" /></Stat>
          <Stat label="Avg. Loss"><AverageValue average={g.averageLoss} forceTone="loss" /></Stat>
          <Stat label="Average net per trade" wrapLabel><AverageValue average={g.expectancy} /></Stat>
          <Stat label="Wins / Losses">
            <span className="text-accent-ink">{g.wins}</span>
            <span className="text-faint"> / </span>
            <span className="text-error">{g.losses}</span>
          </Stat>
        </dl>
        {g.breakeven > 0 || g.unknownOutcome > 0 ? (
          <p className="text-faint mt-3 text-[0.75rem]">
            {[g.breakeven > 0 ? `${g.breakeven} breakeven` : null, g.unknownOutcome > 0 ? `${g.unknownOutcome} with an unknown result` : null].filter(Boolean).join(" · ")}
          </p>
        ) : null}
      </SummaryCard>
      <SummaryCard icon={LineChart} title="P&L Over Time" action={<PnlHeadline series={g.series} />}>
        <PnlChart series={g.series} />
      </SummaryCard>
      <SummaryCard icon={ListChecks} title="Top Setups (Closed)" className={CARD_WIDE}>
        <SetupBars setup={g.bySetup} />
      </SummaryCard>
    </div>
  );
}

export function TradesSummaryClosed({ summary }: { summary: ClosedPositionsSummaryView }) {
  const asOf = summary.scope.asOf ? ` · as of ${instantText(summary.scope.asOf, "UTC")} UTC` : "";
  const panels = summary.groups.map((g) => ({
    key: g.key,
    label: g.label + (g.accountCount > 1 ? ` · ${g.accountCount} accounts` : ""),
    node: <Cards g={g} />,
  }));
  return (
    <TradesSummaryShell
      ariaLabel="Closed positions summary"
      scopeLine={`Summary of all ${summary.scope.includedTrades} matching closed ${summary.scope.includedTrades === 1 ? "trade" : "trades"}${asOf}`}
      panels={panels}
      initialKey={summary.groups.reduce<Group | undefined>((best, g) => (!best || g.closedTrades > best.closedTrades ? g : best), undefined)?.key}
    />
  );
}
