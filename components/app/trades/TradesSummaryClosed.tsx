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
        <dl className="grid max-w-xl grid-cols-2 gap-x-6 gap-y-4 @[15rem]:grid-cols-3 @[15rem]:gap-x-3 @[15rem]:[&_dd]:text-base @[21rem]:grid-cols-4">
          <Stat label="Total Trades">{g.closedTrades}</Stat>
          <Stat label="Win Rate"><span className="text-accent-ink"><WinRateValue ratio={g.winRate} /></span></Stat>
          <Stat label="Net P&L"><MoneyValue money={g.netPnl} /></Stat>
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
