import { hasOnlyKeys, inspectBoundedJson, isPlainRecord } from "./contract-runtime.ts";
import { createEmptyImportMappingDraft, type ImportMappingDraft } from "./mapping-draft.ts";
import type { CanonicalMappingTarget, MappingEntry, SafeTransform } from "./mapping-spec.ts";
import { fingerprintSourceSchema, normalizeStructuralHeader } from "./schema-fingerprint.ts";
import { decodeRetainedImportSource, type RetainedImportSource } from "./retained-source.ts";

export type ImportProviderPresetId = "ttp/desktop-executions" | "ttp/web-executions" | "ibkr/flex-stock-executions" | "tradovate/fills";
export interface ImportProviderPreset {
  version: 1; presetId: ImportProviderPresetId; presetVersion: 1; label: string;
  documentationUrl: string; profileDescription: string; delimiter: "," | ";";
  requiredHeaders: readonly string[]; optionalHeaders: readonly string[]; draftTemplate: ImportMappingDraft;
}
const TTP = ["Date/Time", "Symbol", "Side", "Quantity", "Price", "Net P/L"];
const IBKR = ["Symbol", "Buy/Sell", "Quantity", "Price", "Date/Time", "CurrencyPrimary"];
/* Tradovate Fills, which NinjaTrader's newer platform writes identically (King's demo exports, 2026-10-15). */
const TRADOVATE = ["_id", "_orderId", "_contractId", "_timestamp", "_tradeDate", "_action", "_qty", "_price", "_active", "_accountId", "Fill ID", "Order ID", "Timestamp", "Date", "Account", "B/S", "Quantity", "Price", "_priceFormat", "_priceFormatType", "_tickSize", "Contract", "Product", "Product Description", "commission"];
function freeze<T>(value: T): T {
  if (value !== null && typeof value === "object") { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
  return value;
}
function template(ibkr: boolean, desktop: boolean): ImportMappingDraft {
  return {...createEmptyImportMappingDraft(), action: {mappings: [{sourceValue: ibkr ? "BUY" : "Buy", side: "buy", positionEffect: "unspecified"}, {sourceValue: ibkr ? "SELL" : "Sell", side: "sell", positionEffect: "unspecified"}], quantitySign: ibkr ? "signed-positive-buy" : "unsigned"}, time: {format: desktop ? "yyyy-MM-dd hh:mm:ss a" : ibkr ? "yyyy-MM-dd HH:mm:ss" : "dd.MM.yyyy  HH:mm:ss", timezone: null, dstFold: "require-per-value"}, currency: {source: ibkr ? "row" : "file", value: ibkr ? null : "USD", allowMixed: false}, feeSemantics: {sign: null, includes: ibkr ? "commission" : "total-execution-cost"}};
}
export const IMPORT_PROVIDER_PRESETS: readonly ImportProviderPreset[] = freeze([
  {version: 1, presetId: "ttp/desktop-executions", presetVersion: 1, label: "Trade The Pool desktop executions", documentationUrl: "https://tradethepool.com/", profileDescription: "Verified desktop stock execution columns. Fees are unavailable when absent. Review all interpretation and current confirmations.", delimiter: ";", requiredHeaders: TTP, optionalHeaders: [""], draftTemplate: template(false, true)},
  {version: 1, presetId: "ttp/web-executions", presetVersion: 1, label: "Trade The Pool web executions", documentationUrl: "https://tradethepool.com/", profileDescription: "Verified web stock execution columns with execution cost and row net. Split report allocation requires a separate enrichment acknowledgment.", delimiter: ";", requiredHeaders: [...TTP, "Execution fee"], optionalHeaders: [""], draftTemplate: template(false, false)},
  {version: 1, presetId: "tradovate/fills", presetVersion: 1, label: "Tradovate or NinjaTrader fills", documentationUrl: "https://support.tradovate.com/", profileDescription: "Verified Fills report: one row per fill, UTC times, commission only. Contract month and tick value come from the contract and Vertsai's checked contract list.", delimiter: ",", requiredHeaders: TRADOVATE, optionalHeaders: [], draftTemplate: {...createEmptyImportMappingDraft(), action: {mappings: [{sourceValue: "Buy", side: "buy", positionEffect: "unspecified"}, {sourceValue: "Sell", side: "sell", positionEffect: "unspecified"}], quantitySign: "unsigned"}, time: {format: "yyyy-MM-dd HH:mm:ss.SSSXXX", timezone: null, dstFold: "require-per-value"}, currency: {source: "file", value: "USD", allowMixed: false}, feeSemantics: {sign: "cost-positive", includes: "commission"}}},
  {version: 1, presetId: "ibkr/flex-stock-executions", presetVersion: 1, label: "IBKR configured Flex stock executions", documentationUrl: "https://www.ibkrguides.com/brokerportal/performanceandstatements/tradeflex.htm", profileDescription: "Configured one-header comma CSV, stock execution detail only. No IDs, summaries, canceled records, tax lots or inferred total cost. Timezone and precision require review.", delimiter: ",", requiredHeaders: IBKR, optionalHeaders: ["Commission", "CommissionCurrency"], draftTemplate: template(true, false)},
]);
export interface ImportProviderPresetSuggestion { presetId: ImportProviderPresetId; presetVersion: 1; label: string; profileDescription: string; documentationUrl: string; structuralSchemaFingerprint: string; requiresExplicitChoice: boolean }
function compatible(preset: ImportProviderPreset, source: RetainedImportSource): boolean {
  const headers = source.headers.map(normalizeStructuralHeader);
  return source.delimiter === preset.delimiter && new Set(headers).size === headers.length && preset.requiredHeaders.every(header => headers.includes(header)) && headers.every(header => preset.requiredHeaders.includes(header) || preset.optionalHeaders.includes(header)) && (preset.presetId !== "ibkr/flex-stock-executions" || !headers.includes("Commission") || headers.includes("CommissionCurrency"));
}
export function listImportProviderPresets(input: unknown): readonly ImportProviderPresetSuggestion[] {
  const source = decodeRetainedImportSource(input); if (!source.ok) return [];
  const fingerprint = fingerprintSourceSchema({version: 1, delimiter: source.value.delimiter, columns: source.value.headers.map((header, ordinal) => ({ordinal, header}))});
  const matches = IMPORT_PROVIDER_PRESETS.filter(preset => compatible(preset, source.value));
  return matches.map(preset => ({presetId: preset.presetId, presetVersion: 1, label: preset.label, profileDescription: preset.profileDescription, documentationUrl: preset.documentationUrl, structuralSchemaFingerprint: fingerprint.structural, requiresExplicitChoice: matches.length !== 1 || fingerprint.ambiguousMatchingHeaders.length > 0}));
}
export function buildImportProviderPresetDraft(input: unknown, presetId: string, presetVersion: number): ImportMappingDraft | null {
  const source = decodeRetainedImportSource(input); if (!source.ok) return null;
  const preset = IMPORT_PROVIDER_PRESETS.find(value => value.presetId === presetId && value.presetVersion === presetVersion); if (!preset || !compatible(preset, source.value)) return null;
  const fingerprint = fingerprintSourceSchema({version: 1, delimiter: source.value.delimiter, columns: source.value.headers.map((header, ordinal) => ({ordinal, header}))});
  /* Tradovate writes look-alike pairs on purpose ("Timestamp" and "_timestamp"). compatible() has
     already required its exact, unique column names, and tradovateDraft reads only by exact name,
     so nothing is guessed by a loose match. */
  if (preset.presetId === "tradovate/fills") return tradovateDraft(preset, source.value, source.value.headers.map(normalizeStructuralHeader), fingerprint.structural);
  // A normalization collision remains a choice/refusal, never an ordinal guessed by first match.
  if (fingerprint.ambiguousMatchingHeaders.length > 0) return null;
  const ibkr = preset.presetId === "ibkr/flex-stock-executions", desktop = preset.presetId === "ttp/desktop-executions";
  const headers = source.value.headers.map(normalizeStructuralHeader);
  const entries: MappingEntry[] = [];
  const column = (target: CanonicalMappingTarget, header: string, transforms: readonly SafeTransform[] = [], optional = false) => { const ordinal = headers.indexOf(header); if (ordinal >= 0) entries.push({target, input: {kind: "column", ordinal, header: source.value.headers[ordinal]!}, transforms, optional}); };
  const constant = (target: CanonicalMappingTarget, value: string) => entries.push({target, input: {kind: "constant", value, confirmationRef: `preset:${target.replaceAll(".", ":")}`}, transforms: [], optional: false});
  const decimal: SafeTransform = {kind: "canonical-decimal", decimalSeparator: ".", groupingSeparator: ibkr ? null : ","};
  const tagged = (header: string) => { const index=headers.indexOf(header); return index >= 0 && source.value.rows.some(row => /[A-Za-z]/.test(row.cells[index] ?? "")); };
  const money: SafeTransform = {kind: "canonical-money", decimalSeparator: ".", groupingSeparator: ",", currency: "USD"};
  column("timestamp", "Date/Time"); column("instrument.symbol", "Symbol", [{kind: "trim"}, {kind: "uppercase"}]); column("action", ibkr ? "Buy/Sell" : "Side"); column("quantity", "Quantity", [decimal]); column("price", "Price", [tagged("Price") ? money : decimal]); constant("instrument.market", "stocks"); constant("quantityUnit", "shares");
  const draft = structuredClone(preset.draftTemplate);
  if (ibkr) { column("currency", "CurrencyPrimary", [{kind: "trim"}, {kind: "uppercase"}]); column("instrument.settlementCurrency", "CurrencyPrimary", [{kind: "trim"}, {kind: "uppercase"}]); column("financial.commission", "Commission", [decimal], true); }
  else { constant("instrument.settlementCurrency", "USD"); column("financial.reportedNetPnl", "Net P/L", [tagged("Net P/L") ? {kind: "canonical-money", decimalSeparator: ".", groupingSeparator: ",", currency: "USD"} : decimal], true);
    const index=headers.indexOf("Execution fee"), costs=index<0?[]:source.value.rows.map(row=>(row.cells[index]??"").trim()).filter(Boolean), negative=costs.length>0&&costs.every(value=>/^-(?:0|[1-9]\d*)(?:\.\d+)?(?: USD)?$/.test(value));
    column("financial.totalExecutionCost", "Execution fee", [tagged("Execution fee") ? {kind: "canonical-money", decimalSeparator: ".", groupingSeparator: ",", currency: "USD"} : decimal, ...(negative ? [{kind:"negate-decimal" as const}] : [])], true); }
  const financialSemantics: ImportMappingDraft["financialSemantics"] = entries.filter(entry => entry.target.startsWith("financial.")).map(entry => entry.target === "financial.totalExecutionCost" ? {target: "financial.totalExecutionCost", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete", executionCostTotal: {version: 1, includesComponentTargets: []}} : {target: entry.target as "financial.commission" | "financial.reportedNetPnl", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete"});
  if (!ibkr && !desktop) {
    const at = headers.indexOf("Date/Time"), stamps = source.value.rows.map(row => row.cells[at] ?? "");
    if (stamps.every(value => /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2}$/.test(value))) draft.time = {...draft.time!, format: "dd.MM.yyyy HH:mm:ss"};
    else if (!stamps.every(value => /^\d{2}\.\d{2}\.\d{4}  \d{2}:\d{2}:\d{2}$/.test(value))) return null;
  }
  return {...draft, entries, ignoredColumns: headers.flatMap((header, ordinal) => header === "" || header === "CommissionCurrency" && !headers.includes("Commission") ? [ordinal] : []), financialSemantics, ...(ibkr && headers.includes("Commission") ? {moneyDenominations: [{target: "financial.commission" as const, column: {ordinal: headers.indexOf("CommissionCurrency"), header: source.value.headers[headers.indexOf("CommissionCurrency")]!}}]} : {}), providerPreset: {presetId: preset.presetId, presetVersion: 1, structuralSchemaFingerprint: fingerprint.structural}};
}
/**
 * Tradovate/NinjaTrader fills are futures. The contract month is read from the contract with the
 * fill's trading date ("ESZ6 2026-10-16" is December 2026), and the tick value from the checked
 * list only when the file's own tick size agrees with it. Commission is the only cost in this
 * file (exchange, clearing and NFA fees are in Cash History), so it is marked partial.
 */
function tradovateDraft(preset: ImportProviderPreset, source: RetainedImportSource, headers: readonly string[], structural: string): ImportMappingDraft | null {
  const at = (header: string) => headers.indexOf(header);
  const col = (header: string) => ({kind: "column" as const, ordinal: at(header), header: source.headers[at(header)]!});
  const join = (...names: string[]) => ({kind: "compose" as const, operation: "join" as const, inputs: names.map(name => ({ordinal: at(name), header: source.headers[at(name)]!})), separator: " "});
  const decimal: SafeTransform = {kind: "canonical-decimal", decimalSeparator: ".", groupingSeparator: null};
  const upper: SafeTransform[] = [{kind: "trim"}, {kind: "uppercase"}];
  const constant = (target: CanonicalMappingTarget, value: string): MappingEntry => ({target, input: {kind: "constant", value, confirmationRef: `preset:${target.replaceAll(".", ":")}`}, transforms: [], optional: false});
  const stamps = source.rows.map(row => row.cells[at("_timestamp")] ?? "");
  if (!stamps.every(value => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))) return null;
  const entries: MappingEntry[] = [
    {target: "timestamp", input: col("_timestamp"), transforms: [], optional: false},
    {target: "action", input: col("B/S"), transforms: [], optional: false},
    {target: "quantity", input: col("Quantity"), transforms: [decimal], optional: false},
    {target: "price", input: col("Price"), transforms: [decimal], optional: false},
    constant("instrument.market", "futures"), constant("quantityUnit", "contracts"), constant("instrument.settlementCurrency", "USD"),
    {target: "instrument.symbol", input: col("Contract"), transforms: upper, optional: false},
    {target: "instrument.root", input: col("Product"), transforms: upper, optional: false},
    {target: "instrument.contractMonth", input: join("Contract", "_tradeDate"), transforms: [{kind: "futures-contract-month"}], optional: false},
    {target: "instrument.tickSize", input: col("_tickSize"), transforms: [decimal], optional: true},
    {target: "instrument.tickValue", input: join("Product", "_tickSize"), transforms: [{kind: "futures-tick-value"}], optional: true},
    {target: "financial.commission", input: col("commission"), transforms: [decimal], optional: true},
  ];
  const draft = structuredClone(preset.draftTemplate);
  return {...draft, entries, financialSemantics: [{target: "financial.commission", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "partial"}], providerPreset: {presetId: preset.presetId, presetVersion: 1, structuralSchemaFingerprint: structural}};
}
export interface ApplyImportProviderPresetRequest {version: 1; accountId: string; sessionId: string; expectedRevision: number; presetId: ImportProviderPresetId; presetVersion: 1}
export function decodeApplyImportProviderPresetRequest(input: unknown): ApplyImportProviderPresetRequest | null {
  try {
    if (inspectBoundedJson(input) || !isPlainRecord(input) || !hasOnlyKeys(input, ["version", "accountId", "sessionId", "expectedRevision", "presetId", "presetVersion"]) || Object.keys(input).length !== 6 || input.version !== 1 || typeof input.accountId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(input.accountId) || typeof input.sessionId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(input.sessionId) || !Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 1 || input.presetVersion !== 1 || !IMPORT_PROVIDER_PRESETS.some(preset => preset.presetId === input.presetId)) return null;
    const preset = IMPORT_PROVIDER_PRESETS.find(value => value.presetId === input.presetId)!;
    return {version: 1, accountId: input.accountId, sessionId: input.sessionId, expectedRevision: Number(input.expectedRevision), presetId: preset.presetId, presetVersion: 1};
  } catch { return null; }
}
