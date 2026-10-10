import "server-only";
import { getTradesSummary } from "@/lib/firestore/trades-summary";
import type { TradesListContext } from "@/lib/trades-navigation";
import { TradesSummaryBand } from "@/components/app/trades/TradesSummaryBand";

export async function TradesSummaryData({uid,context}:{uid:string;context:TradesListContext}) {
  if (context.view === "log") return null;
  const result = await getTradesSummary(uid,context);
  return <TradesSummaryBand view={context.view} result={result}/>;
}
