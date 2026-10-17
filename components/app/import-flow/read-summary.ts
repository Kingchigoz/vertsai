import type { ImportMappingDraft } from "@/lib/trading/import/mapping-draft";
import type { CanonicalMappingTarget, MappingEntry } from "@/lib/trading/import/mapping-spec";
import type { ImportMappingConfirmationRequest } from "@/lib/trading/import/mapping-workflow";
import type { DateReading } from "./read-file";
import { FUTURES_CONTRACTS } from "@/lib/trading/import/futures-contracts";

/*
 * "We'll read your file like this", in the trader's words (King, 2026-10-16: the first version
 * read like a specification). Every confirmation request on screen still appears, as one plain
 * line in one of three groups, so "Preview trades" confirms exactly what the trader can read.
 * Nothing here decides anything: it only describes the draft the importer holds.
 */
export interface SummaryLine { label: string; value: string; refs: readonly string[] }
export interface SummaryGroup { title: string; lines: readonly SummaryLine[] }

const COLUMN_LABEL: Partial<Record<CanonicalMappingTarget, string>> = {
  timestamp: "Date and time", "instrument.symbol": "Symbol", action: "Buy or sell", quantity: "Quantity", price: "Price",
  "financial.commission": "Fees", "financial.totalExecutionCost": "Fees", "financial.otherFee": "Fees", "financial.executionFee": "Fees",
  "financial.reportedNetPnl": "Profit or loss", "financial.reportedGrossPnl": "Profit or loss",
  "external.orderId": "Order number", "instrument.root": "Product", "instrument.contractMonth": "Contract month", "instrument.tickSize": "Tick size", "instrument.tickValue": "Tick value", "external.executionId": "Fill number", currency: "Currency", "instrument.settlementCurrency": "Currency",
};
const FEE_TARGETS = new Set<string>(["financial.commission", "financial.totalExecutionCost", "financial.otherFee", "financial.executionFee"]);
const quote = (text: string) => `“${text}”`;
const list = (items: readonly string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

function numberStyle(entry: MappingEntry | undefined): string | null {
  const t = entry?.transforms.find(x => x.kind === "canonical-decimal" || x.kind === "canonical-money");
  if (!t || (t.kind !== "canonical-decimal" && t.kind !== "canonical-money")) return null;
  const sample = t.groupingSeparator === null ? `1234${t.decimalSeparator}56` : `1${t.groupingSeparator === " " ? " " : t.groupingSeparator}234${t.decimalSeparator}56`;
  return `Written like ${sample}`;
}

export function readSummary(draft: ImportMappingDraft | null, shown: readonly ImportMappingConfirmationRequest[], dates: readonly DateReading[], futures: { roots: readonly string[]; example: string | null } = { roots: [], example: null }): SummaryGroup[] {
  const contracts = futures.roots;
  if (!draft) return [];
  const refsFor = (match: (r: ImportMappingConfirmationRequest) => boolean) => shown.filter(match).map(r => r.confirmationRef);
  const columns: SummaryLine[] = [], reading: SummaryLine[] = [], money: SummaryLine[] = [];
  const entry = (target: string) => draft.entries.find(e => e.target === target);

  /* Columns: which column of the file each detail comes from. */
  for (const e of draft.entries) {
    if (e.input.kind !== "column" && e.input.kind !== "compose") continue;
    const futuresFile = draft.entries.some(x => x.target === "instrument.market" && x.input.kind === "constant" && x.input.value === "futures");
    const label = futuresFile && e.target === "instrument.symbol" ? "Contract" : COLUMN_LABEL[e.target] ?? e.target;
    if (e.transforms.some(t => t.kind === "futures-contract-month") && e.input.kind === "compose") {
      /* The trading date only settles a one-digit year, so the line names the contract column alone. */
      columns.push({ label, value: `${quote(e.input.inputs[0]!.header)}${futures.example ? `, so ${futures.example}` : ""}`, refs: refsFor(r => r.kind === "mapping" && r.target === e.target) });
      continue;
    }
    const base = e.input.kind === "column" ? quote(e.input.header) : list(e.input.inputs.map(i => quote(i.header)));
    if (e.transforms.some(t => t.kind === "futures-tick-value")) continue;
    const notes = e.transforms.flatMap(t => t.kind === "negate-decimal" ? ["sign reversed"] : t.kind === "absolute-decimal" ? ["read without its sign"] : t.kind === "canonical-money" ? [`amounts in ${t.currency}`] : []);
    columns.push({ label, value: notes.length ? `${base} (${notes.join(", ")})` : base, refs: refsFor(r => r.kind === "mapping" && r.target === e.target) });
  }

  /* Reading: how the values are written. */
  const numbers = numberStyle(entry("price") ?? entry("quantity"));
  if (numbers) reading.push({ label: "Numbers", value: numbers, refs: [] });
  if (draft.action) {
    const words = draft.action.mappings.map(m => `${quote(m.sourceValue)} is a ${m.side}`);
    const sign = draft.action.quantitySign === "unsigned" ? "" : draft.action.quantitySign === "signed-positive-buy" ? ". A negative quantity is a sell" : ". A negative quantity is a buy";
    reading.push({ label: "Buy and sell", value: `${list(words)}${sign}`, refs: refsFor(r => r.kind === "action-semantics") });
  }
  if (draft.time) {
    const r = dates.find(d => d.format === draft.time?.format);
    const order = r ? (r.order === "mdy" ? "Month first" : r.order === "dmy" ? "Day first" : "Year first") : null;
    reading.push({ label: "Dates", value: r && order ? `${order}, so ${r.raw} is ${r.example}` : `As written in the file (${draft.time.format ?? "not set"})`, refs: refsFor(x => x.kind === "date-format") });
    const zone = draft.time.timezone;
    reading.push({ label: "Times", value: zone?.kind === "confirmed" ? `${cityOf(zone.value)} time` : "The time zone written in the file", refs: refsFor(x => x.kind === "timezone" && x.target !== "timestamp.dstFold") });
    const fold = refsFor(x => x.target === "timestamp.dstFold");
    if (fold.length) reading.push({ label: "Clock changes", value: "If a time happens twice when the clocks go back, that trade is flagged for you to check", refs: fold });
  }
  if (draft.workflowContext) {
    const p = draft.workflowContext.sourcePrecision;
    reading.push({ label: "Prices", value: p.pricesAreExact ? "The exact fill prices" : `Rounded by the platform to ${p.priceScale} decimal ${p.priceScale === 1 ? "place" : "places"}`, refs: [] });
  }

  /* Money: what the trades are and what the amounts mean. */
  const market = entry("instrument.market"), unit = entry("quantityUnit"), settle = entry("instrument.settlementCurrency");
  const constant = (e: MappingEntry | undefined) => e?.input.kind === "constant" ? e.input.value : null;
  const what = [constant(market) === "stocks" ? "Stock trades" : constant(market) === "futures" ? "Futures trades" : constant(market), constant(unit) ? `counted in ${constant(unit)}` : null].filter(Boolean) as string[];
  if (what.length) money.push({ label: "Trades", value: what.join(", "), refs: refsFor(r => r.kind === "mapping" && (r.target === "instrument.market" || r.target === "quantityUnit")) });
  /* What one tick is worth, per contract in this file, from the checked list; never guessed. */
  const tick = draft.entries.find(e => e.target === "instrument.tickValue" && e.transforms.some(t => t.kind === "futures-tick-value"));
  if (tick) {
    const known = contracts.filter(root => Object.hasOwn(FUTURES_CONTRACTS, root)), unknown = contracts.filter(root => !Object.hasOwn(FUTURES_CONTRACTS, root));
    const value = [...known.map(root => `${root}: $${Number(FUTURES_CONTRACTS[root]!.tickValue).toFixed(2)} a tick`), ...(unknown.length ? [`${list(unknown)} ${unknown.length === 1 ? "isn’t" : "aren’t"} in Vertsai’s contract list, so ${unknown.length === 1 ? "its" : "their"} results show as Unknown`] : [])];
    money.push({ label: "Tick value", value: value.length ? `${value.join(". ")}. From Vertsai’s checked contract list, used only when it matches the tick size in your file.` : "From Vertsai’s checked contract list, used only when it matches the tick size in your file.", refs: refsFor(r => r.kind === "mapping" && r.target === "instrument.tickValue") });
  }
  const cur = draft.currency?.value ?? constant(settle);
  const commissionCurrency = draft.moneyDenominations?.[0];
  money.push({ label: "Currency", value: `${draft.currency?.source === "row" ? "Read from each row" : cur ?? "Not set"}${commissionCurrency ? `. Commission currency from column ${quote(commissionCurrency.column.header)}` : ""}`, refs: refsFor(r => r.kind === "currency" || (r.kind === "mapping" && r.target === "instrument.settlementCurrency") || r.target === "financial.commission.denomination") });
  const fee = draft.entries.find(e => FEE_TARGETS.has(e.target));
  const feeRefs = refsFor(r => r.kind === "fee-semantics" || r.confirmationRef.includes("execution-cost-total") || (r.kind === "financial-allocation" && FEE_TARGETS.has(r.target)));
  if (fee) {
    const includes = draft.feeSemantics?.includes === "total-execution-cost" ? "all fees and commission" : draft.feeSemantics?.includes === "other-fee" ? "other fees, not commission" : "commission only";
    const sign = draft.feeSemantics?.sign === "cost-negative" ? "negative" : draft.feeSemantics?.sign === "cost-positive" ? "positive" : null;
    const meaning = draft.financialSemantics.find(m => m.target === fee.target);
    const covers = meaning?.completeness === "complete" ? "It covers every cost of each fill" : meaning?.completeness === "partial" ? "Some costs of each fill may be missing" : "Other costs may not be in this file";
    const trust = meaning?.authority === "advisory" ? ", and is used as a guide only" : "";
    money.push({ label: "Fees", value: `${fee.input.kind === "column" ? quote(fee.input.header) : "The fees column"} is ${includes} for each fill${sign ? `, written as ${sign} amounts` : ""}. ${covers}${trust}.`, refs: feeRefs });
  } else money.push({ label: "Fees", value: "Not in this file, so they stay unknown, never zero", refs: feeRefs });
  const pnl = draft.entries.find(e => e.target === "financial.reportedNetPnl" || e.target === "financial.reportedGrossPnl");
  if (pnl) {
    const meaning = draft.financialSemantics.find(m => m.target === pnl.target);
    money.push({ label: "Profit or loss", value: `${pnl.input.kind === "column" ? quote(pnl.input.header) : "The profit column"} is ${pnl.target === "financial.reportedGrossPnl" ? "before" : "after"} fees, for each fill${meaning?.authority === "advisory" ? ", used as a guide only" : ""}.`, refs: refsFor(r => r.kind === "financial-allocation" && r.target === pnl.target) });
  }

  /* Anything the importer asks that has no plain line above still shows, so nothing is confirmed unseen. */
  const covered = new Set([...columns, ...reading, ...money].flatMap(l => l.refs));
  const other = shown.filter(r => !covered.has(r.confirmationRef)).map(r => ({ label: COLUMN_LABEL[r.target as CanonicalMappingTarget] ?? "Detail", value: r.acceptedValue.length <= 80 ? r.acceptedValue : "As set above", refs: [r.confirmationRef] }));
  return [
    { title: "Columns", lines: columns },
    { title: "How it’s written", lines: reading },
    { title: "Money", lines: money },
    ...(other.length ? [{ title: "Also confirmed", lines: other }] : []),
  ].filter(g => g.lines.length);
}

function cityOf(zone: string): string {
  const known: Record<string, string> = { "America/New_York": "New York", "America/Chicago": "Chicago", "Europe/London": "London", "America/Los_Angeles": "Los Angeles", UTC: "UTC", "Europe/Berlin": "Frankfurt", "Asia/Tokyo": "Tokyo", "Asia/Hong_Kong": "Hong Kong", "Australia/Sydney": "Sydney" };
  return known[zone] ?? zone.split("/").slice(1).join(", ").replaceAll("_", " ") ?? zone;
}
