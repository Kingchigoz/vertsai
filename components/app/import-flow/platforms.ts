import { IMPORT_PLATFORMS, isImportPlatformId, type ImportPlatformId } from "../../../lib/trading/import/platforms.ts";
import { TRADOVATE_CASH_HISTORY_AVAILABLE } from "../../../lib/trading/import/cash-history.ts";
import type { ImportProviderPresetId } from "@/lib/trading/import/provider-presets";

/*
 * The platforms a trader can say their file comes from (King approved the design, 2026-10-15).
 * Steps come from ~/Developer/vertsai-import-format-research: most are third-party guides, so
 * `verified` stays false until someone checks them against a real export, and the screen says so.
 *
 * Today's importer reads files where each row is one fill (one execution). A platform whose
 * only export lists completed trades is "trades-only" and shows as coming soon; where a
 * platform has both, the steps point to its fills export. TradeLocker has no export at all.
 */
export type PlatformGroup = "futures" | "fx" | "broker" | "crypto";
export type PlatformKind = "fills" | "trades-only" | "firm-decides" | "no-export";
export interface Platform {
  id: string;
  name: string;
  mono: string;
  group: PlatformGroup;
  kind: PlatformKind;
  /** What one row of the export is, in plain words. */
  rows: string;
  steps: readonly string[];
  note?: string;
  /** Built-in formats the importer already knows for this platform. */
  presets?: readonly ImportProviderPresetId[];
  verified: boolean;
}

export const GROUP_LABEL: Record<PlatformGroup, string> = { futures: "Futures and prop firms", fx: "FX and CFD", broker: "Broker", crypto: "Crypto" };

const PRESENTATION: readonly Platform[] = [
  { id: "tradovate", name: "Tradovate", mono: "TV", group: "futures", kind: "fills", rows: "Each row is one fill.", steps: ["Open Tradovate and go to Account Reports (the gear next to your account).", "Open the Fills tab and set your dates.", "Click Go, then Download CSV."], note: "Its commission column is commission only. Exchange, clearing and NFA fees aren’t in this file, so results show before those fees.", verified: true, presets: ["tradovate/fills"] },
  { id: "rithmic", name: "Rithmic R | Trader Pro", mono: "R", group: "futures", kind: "fills", rows: "Each row is one completed order.", steps: ["Open R | Trader Pro, then File, then Orders History.", "Add the Qty Filled, Avg Fill Price and Commission columns.", "Export the Completed Orders as CSV."], note: "Rithmic exports one day per file.", verified: false },
  { id: "topstepx", name: "TopstepX", mono: "TX", group: "futures", kind: "fills", rows: "Each row is one order.", steps: ["Open TopstepX and click the Orders tab at the bottom.", "Click Export and pick your dates.", "Click Export again. The file downloads."], note: "Use the Orders tab. Vertsai can't read the Trades tab yet.", verified: false },
  { id: "projectx", name: "ProjectX firms", mono: "PX", group: "futures", kind: "fills", rows: "Each row is one order.", steps: ["Open your firm's ProjectX platform and the Orders tab.", "Click Export at the bottom right.", "Pick a wide date range and save the CSV."], note: "Use the Orders tab. If the file is empty, widen the dates.", verified: false },
  { id: "ninjatrader", name: "NinjaTrader", mono: "N", group: "futures", kind: "fills", rows: "Each row is one fill.", steps: ["Newer NinjaTrader (web and desktop): open Account Reports, then the Fills tab, set your dates and click Download CSV.", "NinjaTrader 8: in the Control Center open Trade Performance, set Display to Executions, click Generate, then right click, Export, and save as CSV."], note: "The newer NinjaTrader writes the same files as Tradovate. Use Fills, not Performance: Performance lists completed trades, which Vertsai can’t read yet.", verified: true, presets: ["tradovate/fills"] },
  { id: "sierra", name: "Sierra Chart", mono: "SC", group: "futures", kind: "fills", rows: "Each row is one fill.", steps: ["Open Trade, then Trade Activity Log.", "Set the activity type to Fills.", "File, then Export."], note: "Sierra Chart saves exported times in UTC.", verified: true },
  { id: "quantower", name: "Quantower", mono: "Q", group: "futures", kind: "fills", rows: "Each row is one filled trade.", steps: ["Open the Trades panel and pick your dates.", "Right click the panel and choose Export data.", "Tick all columns, choose comma separated, export."], verified: false },
  { id: "volumetrica", name: "Volumetrica / DeepCharts", mono: "VD", group: "futures", kind: "trades-only", rows: "Each row is one completed trade.", steps: [], verified: false },
  { id: "mt5", name: "MetaTrader 5", mono: "M5", group: "fx", kind: "fills", rows: "Each row is one deal (fill).", steps: ["Open the Toolbox (Ctrl+T) and the History tab.", "Right click, choose Deals, then your period.", "Right click again, Report, and save."], note: "Used by FTMO, FundedNext and many FX firms.", verified: false },
  { id: "ctrader", name: "cTrader", mono: "cT", group: "fx", kind: "trades-only", rows: "Each row is one closed trade.", steps: [], verified: false },
  { id: "matchtrader", name: "Match-Trader", mono: "MT", group: "fx", kind: "trades-only", rows: "Each row is one closed position.", steps: [], verified: false },
  { id: "dxtrade", name: "DXtrade", mono: "DX", group: "fx", kind: "firm-decides", rows: "Depends on your firm's setup.", steps: ["Ask your firm where to download your trade history.", "Download it as CSV."], note: "Each firm sets up DXtrade exports.", verified: true },
  { id: "tradelocker", name: "TradeLocker", mono: "TL", group: "fx", kind: "no-export", rows: "", steps: [], note: "TradeLocker can't export trades. Ask your broker or prop firm for a trade history file.", verified: true },
  { id: "ibkr", name: "Interactive Brokers", mono: "IB", group: "broker", kind: "fills", rows: "Each row is one execution.", steps: ["In Client Portal open Reporting, then Flex Queries.", "Create a Trade Confirmation query with Executions, in CSV.", "Set the date format to yyyy-MM-dd and run it."], note: "Stocks only for now.", presets: ["ibkr/flex-stock-executions"], verified: true },
  { id: "ttp", name: "Trade The Pool", mono: "TP", group: "broker", kind: "fills", rows: "Each row is one execution.", steps: ["Open your trade history.", "Pick your dates and export as CSV."], presets: ["ttp/desktop-executions", "ttp/web-executions"], verified: false },
  { id: "schwab", name: "Schwab / thinkorswim", mono: "S", group: "broker", kind: "fills", rows: "Each row is one fill.", steps: ["In thinkorswim open Monitor, then Account Statement.", "Show the time, side, quantity, symbol and price columns.", "Use the menu at the top right, Export to file."], note: "Only visible columns are exported.", verified: false },
  { id: "tradestation", name: "TradeStation", mono: "TS", group: "broker", kind: "fills", rows: "Each row is one completed buy or sell.", steps: ["Open the Activity tab.", "Pick your dates.", "Download the CSV."], verified: false },
  { id: "tastytrade", name: "tastytrade", mono: "tt", group: "broker", kind: "fills", rows: "Each row is one transaction.", steps: ["Open the desktop app, then History, then Transactions.", "Pick your dates.", "Click CSV."], verified: false },
  { id: "webull", name: "Webull", mono: "W", group: "broker", kind: "fills", rows: "Each row is one order.", steps: ["Open Account, then History, then Orders Records.", "Tap the download icon."], verified: false },
  { id: "robinhood", name: "Robinhood", mono: "RH", group: "broker", kind: "fills", rows: "Each row is one transaction.", steps: ["Open Account, then Reports and statements.", "Choose Account activity reports and your dates.", "Download the CSV when it's ready."], note: "Futures and crypto aren't included in this file.", verified: true },
  { id: "kraken", name: "Kraken", mono: "K", group: "crypto", kind: "fills", rows: "Each row is one execution.", steps: ["Open History, then Export.", "Choose Trades and CSV.", "Download when it's ready."], note: "Kraken saves times in UTC.", verified: true },
  { id: "bybit", name: "Bybit", mono: "BY", group: "crypto", kind: "fills", rows: "Each row is one trade.", steps: ["On the website open Orders, then Spot Order, then Trade History.", "Export your dates.", "Download the CSV."], note: "Not available in the app.", verified: false },
  { id: "binance", name: "Binance", mono: "BN", group: "crypto", kind: "fills", rows: "Each row is one fill.", steps: ["Open Orders, then Spot Order, then Trade History.", "Click Export Trade History and pick dates.", "Generate, then download."], note: "Up to one year per file.", verified: false },
  { id: "coinbase", name: "Coinbase", mono: "CB", group: "crypto", kind: "fills", rows: "Each row is one transaction.", steps: ["Open your transaction history report.", "Generate a CSV and download it."], verified: false },
];

const ALIASES: Readonly<Record<string, ImportPlatformId>> = { ttp: "trade-the-pool", mt5: "metatrader-5", sierra: "sierra-chart", matchtrader: "match-trader", topstepx: "topstepx-projectx", projectx: "topstepx-projectx" };
export function canonicalPlatformId(id: string | null | undefined): ImportPlatformId | null {
  return id && Object.hasOwn(ALIASES, id) ? ALIASES[id]! : isImportPlatformId(id) ? id : null;
}
export function screenPlatformId(id: ImportPlatformId, preferred?: string | null): string {
  if (preferred && canonicalPlatformId(preferred) === id) return preferred;
  return PRESENTATION.find(platform => canonicalPlatformId(platform.id) === id)?.id ?? id;
}
/** Central closed catalog, joined only to existing reviewed presentation metadata. */
export const PLATFORMS: readonly Platform[] = [
  ...PRESENTATION.map(platform => {
    const central = IMPORT_PLATFORMS.find(item => item.id === canonicalPlatformId(platform.id))!;
    return central.note ? { ...platform, note: central.note } : platform;
  }),
  ...IMPORT_PLATFORMS.filter(item => !PRESENTATION.some(platform => canonicalPlatformId(platform.id) === item.id)).map(item => ({ id: item.id, name: item.id === "other" ? "Other or my own spreadsheet" : item.label, mono: item.label.slice(0, 2).toUpperCase(), group: "broker" as const, kind: "firm-decides" as const, rows: "Use one execution per row. Completed-trade files are not supported yet.", steps: [], note: item.note ?? "This export format has not been verified. Choose a CSV and match its columns.", verified: false })),
];
// The flag is authoritative. No upload, parsing, or Cash History instructions exist while off.
export const cashHistoryAvailable = TRADOVATE_CASH_HISTORY_AVAILABLE;

/** Shown before any search. Later these can follow what traders import most (TODO(codex-4aj)). */
export const POPULAR = ["tradovate", "rithmic", "topstepx", "ninjatrader", "mt5", "ibkr"] as const;

export const platformById = (id: string | null | undefined) => PLATFORMS.find(platform => platform.id === id) ?? null;
export const isKnown = (platform: Platform) => !!platform.presets?.length;

export function searchPlatforms(query: string, limit = 8): Platform[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const starts = PLATFORMS.filter(p => p.name.toLowerCase().startsWith(q));
  const rest = PLATFORMS.filter(p => !starts.includes(p) && `${p.name} ${p.note ?? ""}`.toLowerCase().includes(q));
  return [...starts, ...rest].slice(0, limit);
}
