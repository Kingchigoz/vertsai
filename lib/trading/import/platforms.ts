/** Stable platform keys for import context. Selection never chooses or trusts an adapter. */
export const IMPORT_PLATFORM_IDS = [
  'ibkr','trade-the-pool','tradovate','rithmic','ninjatrader','topstepx-projectx',
  'metatrader-5','ctrader','match-trader','dxtrade','sierra-chart','quantower',
  'volumetrica','tradingview','schwab','tradestation','kraken','oanda','bybit',
  'binance','coinbase','webull','robinhood','tastytrade','etrade','fidelity',
  'das','moomoo','tradelocker','other',
] as const;
export type ImportPlatformId = typeof IMPORT_PLATFORM_IDS[number];
export interface ImportPlatform {
  id: ImportPlatformId;
  label: string;
  formatStatus: 'existing-preset' | 'not-verified' | 'no-built-in-export';
  note: string | null;
}
const labels: Record<ImportPlatformId,string> = {
  ibkr:'Interactive Brokers', 'trade-the-pool':'Trade The Pool', tradovate:'Tradovate',
  rithmic:'Rithmic', ninjatrader:'NinjaTrader', 'topstepx-projectx':'TopstepX / ProjectX',
  'metatrader-5':'MetaTrader 5', ctrader:'cTrader', 'match-trader':'Match-Trader',
  dxtrade:'DXtrade', 'sierra-chart':'Sierra Chart', quantower:'Quantower',
  volumetrica:'Volumetrica / DeepCharts', tradingview:'TradingView', schwab:'Schwab / thinkorswim',
  tradestation:'TradeStation', kraken:'Kraken', oanda:'OANDA', bybit:'Bybit',
  binance:'Binance', coinbase:'Coinbase', webull:'Webull', robinhood:'Robinhood',
  tastytrade:'tastytrade', etrade:'E*TRADE', fidelity:'Fidelity', das:'DAS Trader',
  moomoo:'moomoo', tradelocker:'TradeLocker', other:'Other / my own spreadsheet',
};
export const IMPORT_PLATFORMS: readonly ImportPlatform[] = Object.freeze(IMPORT_PLATFORM_IDS.map(id => Object.freeze({
  id, label:labels[id],
  formatStatus:id==='ibkr'||id==='trade-the-pool'?'existing-preset':id==='tradelocker'?'no-built-in-export':'not-verified',
  note:id==='tradelocker'?'TradeLocker has no built-in CSV export. Ask your broker or firm for an export.':null,
})));
export function isImportPlatformId(value: unknown): value is ImportPlatformId {
  return typeof value==='string' && (IMPORT_PLATFORM_IDS as readonly string[]).includes(value);
}
