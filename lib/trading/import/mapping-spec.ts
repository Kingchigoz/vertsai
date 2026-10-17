import { digest } from "./event-identity.ts";
import { isCurrency } from "../money.ts";
import { isMarket } from "../markets.ts";
import { BoundedDiagnostics, hasOnlyKeys, inspectBoundedJson, nonNegativeSafeInteger, PHASE_2_RUNTIME_LIMITS, positiveSafeInteger } from "./contract-runtime.ts";
import { confirmationMatches, validateMappingConfirmations, type MappingConfirmation } from "./provenance.ts";
import { isValidIanaTimezone, type CanonicalTimestamp } from "./time-contract.ts";
import { resolveCanonicalTimestamp } from "./time-contract.ts";
import { compareDecimal, decimalFromInt, decimalToString, normalizeDecimal, parseDecimal } from "../decimal.ts";
import { futuresContractMonth, futuresTickValue } from "./futures-contracts.ts";
import { isCanonicalImportOrigin, isProviderPresetId } from "./origin-contract.ts";
import {
  decodeExecutionCostTotalDeclaration,
  EXECUTION_COST_COMPONENT_TARGETS,
  EXECUTION_COST_TOTAL_CONFIRMATION_REF,
  EXECUTION_COST_TOTAL_TARGET,
  executionCostTotalConfirmationValue,
  type ExecutionCostTotalDeclaration,
} from "./execution-cost-contract.ts";

export const MAPPING_SPEC_LIMITS = { entries: 128, compositionInputs: 8, actionMappings: 128, ignoredColumns: 128, serializedBytes: 200_000 } as const;
export type CanonicalMappingTarget =
  | "timestamp" | "timestamp.date" | "timestamp.time"
  | "instrument.symbol" | "instrument.market" | "instrument.venue" | "instrument.securityId" | "instrument.settlementCurrency"
  | "instrument.underlying" | "instrument.expiry" | "instrument.strike" | "instrument.optionRight" | "instrument.multiplier"
  | "instrument.root" | "instrument.contractMonth" | "instrument.tickSize" | "instrument.tickValue"
  | "instrument.base" | "instrument.quote" | "instrument.lotSize" | "instrument.contractSize" | "instrument.underlyingKind" | "instrument.settlement" | "instrument.pnlModel"
  | "action" | "quantity" | "quantityUnit" | "price" | "price.denomination" | "currency"
  | "external.executionId" | "external.orderId" | "external.accountRef"
  | "financial.commission" | "financial.executionFee" | "financial.otherFee" | "financial.totalExecutionCost" | "financial.reportedGrossPnl" | "financial.reportedNetPnl";
export type SafeTransform =
  | { kind: "trim" } | { kind: "uppercase" } | { kind: "lowercase" }
  | { kind: "canonical-decimal"; decimalSeparator: "." | ","; groupingSeparator: "," | "." | " " | null }
  | { kind: "canonical-money"; decimalSeparator: "." | ","; groupingSeparator: "," | "." | " " | null; currency: string }
  | { kind: "absolute-decimal" } | { kind: "negate-decimal" }
  /* Futures from Tradovate/NinjaTrader fills: read through the checked list in futures-contracts.ts. */
  | { kind: "futures-contract-month" } | { kind: "futures-tick-value" };
export type MappingInput =
  | { kind: "column"; ordinal: number; header: string }
  | { kind: "constant"; value: string; confirmationRef: string }
  | { kind: "compose"; operation: "date-time" | "join"; inputs: readonly { ordinal: number; header: string }[]; separator: string }
  | { kind: "unavailable"; state: "missing" | "unknown"; reason: string };
export interface MappingEntry { target: CanonicalMappingTarget; input: MappingInput; transforms: readonly SafeTransform[]; optional: boolean }
export interface ActionMappingEntry { sourceValue: string; side: "buy" | "sell"; positionEffect: "unspecified" | "open" | "close" }
export type FinancialMappingSemantics =
  | { target: Exclude<Extract<CanonicalMappingTarget, `financial.${string}`>, "financial.totalExecutionCost">; scope: "execution" | "reconstructed-trade" | "financial-group" | "source-file"; basis: "source-reported" | "user-confirmed"; authority: "authoritative" | "advisory"; completeness: "complete" | "partial" | "unknown" }
  | { target: "financial.totalExecutionCost"; scope: "execution"; basis: "source-reported" | "user-confirmed"; authority: "authoritative" | "advisory"; completeness: "complete" | "partial" | "unknown"; executionCostTotal: ExecutionCostTotalDeclaration };
export interface MoneyDenominationBinding { target: "financial.commission"; column: { ordinal: number; header: string } }
export const COMMISSION_DENOMINATION_TARGET = "financial.commission.denomination";
export const COMMISSION_DENOMINATION_CONFIRMATION_REF = "draft:commission-denomination";
export function moneyDenominationConfirmationValue(binding: MoneyDenominationBinding): string { return digest(["vertsai.mapping.money-denomination", 1, binding]); }
export function isMoneyDenominationBindings(value: unknown): value is readonly MoneyDenominationBinding[] {
  return Array.isArray(value) && value.length <= 1 && value.every(binding => hasOnlyKeys(binding, ["target", "column"]) && binding.target === "financial.commission" && hasOnlyKeys(binding.column, ["ordinal", "header"]) && nonNegativeSafeInteger(binding.column.ordinal) && binding.column.ordinal < 128 && typeof binding.column.header === "string" && binding.column.header.length <= 512);
}
export interface GenericMappingSpecification {
  version: 1;
  schemaFingerprint: string;
  origin: { kind: "generic" } | { kind: "provider-preset"; presetId: string; presetVersion: number } | { kind: "saved-mapping"; mappingId: string; mappingVersion: number };
  entries: readonly MappingEntry[];
  ignoredColumns: readonly number[];
  ordering: { sourceOrdinal: "row-order"; equalTimestamp: "preserve-source-order" };
  action: { mappings: readonly ActionMappingEntry[]; quantitySign: "unsigned" | "signed-positive-buy" | "signed-positive-sell"; contradiction: "block"; confirmationRef: string };
  time: { format: string; formatConfirmationRef: string; timezone: { kind: "from-source" } | { kind: "confirmed"; value: string; confirmationRef: string }; dstFold: "require-per-value" | "earlier" | "later"; dstFoldConfirmationRef?: string };
  currency: { source: "row" | "file"; value?: string; confirmationRef?: string; allowMixed: boolean; fx: "none" };
  feeSemantics: { sign: "cost-positive" | "cost-negative"; includes: "commission" | "execution-fee" | "other-fee" | "total-execution-cost"; confirmationRef?: string };
  externalIdentifiers?: Partial<Record<"execution" | "order" | "provider-account", { issuer: string; scope: string | null; confirmationRef: string }>>;
  financialSemantics?: readonly FinancialMappingSemantics[];
  moneyDenominations?: readonly MoneyDenominationBinding[];
}
export interface SavedMappingDefinition { version: 1; mappingId: string; ownerUid: string; revision: number; structuralSchemaFingerprint: string; specification: GenericMappingSpecification }
export interface ProviderMappingPreset { version: 1; presetId: string; presetVersion: number; structuralSchemaFingerprints: readonly string[]; specification: GenericMappingSpecification }
export interface MappingSpecIssue { code: "mapping-financial-decomposition-incomplete" | "mapping-resource-limit" | "mapping-runtime-invalid" | "mapping-target-conflict" | "mapping-column-invalid" | "mapping-required-target-missing" | "mapping-confirmation-required" | "mapping-action-conflict" | "mapping-transform-invalid" | "mapping-schema-mismatch" | "diagnostic-limit"; target?: string; message: string }

const TARGETS = new Set<CanonicalMappingTarget>(["timestamp", "timestamp.date", "timestamp.time", "instrument.symbol", "instrument.market", "instrument.venue", "instrument.securityId", "instrument.settlementCurrency", "instrument.underlying", "instrument.expiry", "instrument.strike", "instrument.optionRight", "instrument.multiplier", "instrument.root", "instrument.contractMonth", "instrument.tickSize", "instrument.tickValue", "instrument.base", "instrument.quote", "instrument.lotSize", "instrument.contractSize", "instrument.underlyingKind", "instrument.settlement", "instrument.pnlModel", "action", "quantity", "quantityUnit", "price", "price.denomination", "currency", "external.executionId", "external.orderId", "external.accountRef", "financial.commission", "financial.executionFee", "financial.otherFee", "financial.totalExecutionCost", "financial.reportedGrossPnl", "financial.reportedNetPnl"]);
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const EXTERNAL_IDENTIFIER_NAMESPACE_PATTERN = /^[A-Za-z0-9:._/-]{1,160}$/;
const FORMAT = /^(?:yyyy[-/.]MM[-/.]dd|dd[-/.]MM[-/.]yyyy|MM[-/.]dd[-/.]yyyy)(?:(?:T| {1,2})(?:HH:mm:ss(?:\.S{1,9})?|hh:mm:ss(?:\.S{1,9})? a)(?:XXX|xxx|X|Z)?)?$/;
const marker: MappingSpecIssue = { code: "diagnostic-limit", message: "Additional mapping diagnostics were suppressed after the bounded limit." };
function revision(spec: GenericMappingSpecification): number { return spec.origin.kind === "generic" ? 1 : spec.origin.kind === "provider-preset" ? spec.origin.presetVersion : spec.origin.mappingVersion }
function expectedConfirmation(byRef: ReadonlyMap<string, MappingConfirmation>, ref: string | undefined, expected: Parameters<typeof confirmationMatches>[1]): boolean { return !!ref && confirmationMatches(byRef.get(ref), expected) }
function normalizeActionToken(value: string): string { return value.normalize("NFKC").trim().toLocaleLowerCase("en-US") }
const escapePattern = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function dateFormatLiteralsValid(format: string): boolean {
  const match = /^(yyyy|dd|MM)([-/.])(MM|dd)([-/.])(dd|yyyy)$/.exec(format.slice(0, 10));
  return !!match && match[2] === match[4] && (match[1] === "yyyy" ? match[3] === "MM" && match[5] === "dd" : match[1] === "dd" ? match[3] === "MM" && match[5] === "yyyy" : match[3] === "dd" && match[5] === "yyyy");
}
function calendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return !!match && resolveCanonicalTimestamp({ kind: "offset", value: `${value}T00:00:00Z` }).ok;
}
function constantDateIsValid(value: string, format: string): boolean {
  const dateFormat = format.slice(0, 10);
  if (!dateFormatLiteralsValid(format)) return false;
  const separator = dateFormat[4] === "-" || dateFormat[4] === "/" || dateFormat[4] === "." ? dateFormat[4] : dateFormat[2];
  const order = dateFormat.startsWith("yyyy") ? "ymd" : dateFormat.startsWith("dd") ? "dmy" : "mdy";
  const expression = order === "ymd" ? `^(\\d{4})${escapePattern(separator)}(\\d{2})${escapePattern(separator)}(\\d{2})$` : `^(\\d{2})${escapePattern(separator)}(\\d{2})${escapePattern(separator)}(\\d{4})$`;
  const match = new RegExp(expression).exec(value);
  if (!match) return false;
  const [year, month, day] = order === "ymd" ? [match[1], match[2], match[3]] : order === "dmy" ? [match[3], match[2], match[1]] : [match[3], match[1], match[2]];
  return calendarDate(`${year}-${month}-${day}`);
}
function representativeDate(format: string): string | null {
  const dateFormat = format.slice(0, 10);
  if (!dateFormatLiteralsValid(format)) return null;
  const separator = dateFormat.startsWith("yyyy") ? dateFormat[4] : dateFormat[2];
  if (!separator) return null;
  if (dateFormat.startsWith("yyyy")) return `2026${separator}01${separator}02`;
  if (dateFormat.startsWith("dd")) return `02${separator}01${separator}2026`;
  if (dateFormat.startsWith("MM")) return `01${separator}02${separator}2026`;
  return null;
}
function validTransform(transform: unknown): transform is SafeTransform {
  if (!transform || typeof transform !== "object" || !hasOnlyKeys(transform, ["kind", "decimalSeparator", "groupingSeparator", "currency"])) return false;
  const candidate = transform as Partial<SafeTransform>;
  if (candidate.kind === "canonical-money") return hasOnlyKeys(transform,["kind","decimalSeparator","groupingSeparator","currency"]) && typeof candidate.currency === "string" && isCurrency(candidate.currency) && /^[A-Z]{3}$/.test(candidate.currency) && (candidate.decimalSeparator === "." || candidate.decimalSeparator === ",") && (candidate.groupingSeparator === null || candidate.groupingSeparator === "." || candidate.groupingSeparator === "," || candidate.groupingSeparator === " ") && candidate.decimalSeparator !== candidate.groupingSeparator;
  if (candidate.kind === "canonical-decimal") return hasOnlyKeys(transform, ["kind", "decimalSeparator", "groupingSeparator"]) && (candidate.decimalSeparator === "." || candidate.decimalSeparator === ",") && (candidate.groupingSeparator === null || candidate.groupingSeparator === "." || candidate.groupingSeparator === "," || candidate.groupingSeparator === " ") && candidate.decimalSeparator !== candidate.groupingSeparator;
  return typeof candidate.kind === "string" && ["trim", "uppercase", "lowercase", "absolute-decimal", "negate-decimal", "futures-contract-month", "futures-tick-value"].includes(candidate.kind) && hasOnlyKeys(transform, ["kind"]);
}

/** Each futures step produces exactly one target, so it can never stand in for another value. */
function futuresTransformMisplaced(transform: SafeTransform, target: unknown): boolean {
  return transform.kind === "futures-contract-month" && target !== "instrument.contractMonth" || transform.kind === "futures-tick-value" && target !== "instrument.tickValue";
}

export function isMappedMoneyTarget(target: unknown): boolean {
  return target === "price" || target === "instrument.strike" || target === "instrument.tickValue" || typeof target === "string" && ["financial.commission","financial.executionFee","financial.otherFee","financial.totalExecutionCost","financial.reportedGrossPnl","financial.reportedNetPnl"].includes(target);
}
/** Only denomination evidence: never rewrites source or supplies missing currency. */
export function readMappedMoneyTag(raw: string): {kind:"absent"} | {kind:"explicit";currency:string} | {kind:"malformed"} {
  if (typeof raw !== "string" || raw.length > PHASE_2_RUNTIME_LIMITS.scalarLength) return {kind:"malformed"};
  const text=raw.trim();
  if (!text || /^[+-]?\d[\d., ]*$/.test(text)) return {kind:"absent"};
  const tagged=/^(?:(.+) )?([A-Za-z]{3})$/.exec(text);
  if (!tagged || !isCurrency(tagged[2].toUpperCase()) || /[$€£¥₹]/.test(tagged[1] ?? "")) return {kind:"malformed"};
  const priorTag=/(?:^| )([A-Za-z]{3})(?: |$)/.exec(tagged[1] ?? "");
  if(priorTag && ((tagged[1] ?? "").trim() !== priorTag[1] || isCurrency(priorTag[1].toUpperCase()))) return {kind:"malformed"};
  return {kind:"explicit",currency:tagged[2].toUpperCase()};
}

export function isCanonicalMappingTarget(value: unknown): value is CanonicalMappingTarget {
  return typeof value === "string" && TARGETS.has(value as CanonicalMappingTarget);
}

export function isValidExternalIdentifierNamespace(value: unknown): value is { issuer: string; scope: string | null; confirmationRef: string } {
  if (!hasOnlyKeys(value, ["issuer", "scope", "confirmationRef"])) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.issuer === "string"
    && EXTERNAL_IDENTIFIER_NAMESPACE_PATTERN.test(candidate.issuer)
    && (candidate.scope === null || (typeof candidate.scope === "string" && EXTERNAL_IDENTIFIER_NAMESPACE_PATTERN.test(candidate.scope)))
    && typeof candidate.confirmationRef === "string"
    && /^[A-Za-z0-9:_-]{1,160}$/.test(candidate.confirmationRef);
}

export function isMappingEntryRuntimeValid(value: unknown): value is MappingEntry {
  if (inspectBoundedJson(value) || !value || typeof value !== "object" || !hasOnlyKeys(value, ["target", "input", "transforms", "optional"])) return false;
  const entry = value as Partial<MappingEntry>;
  if (!isCanonicalMappingTarget(entry.target) || typeof entry.optional !== "boolean" || !Array.isArray(entry.transforms) || entry.transforms.length > PHASE_2_RUNTIME_LIMITS.transformsPerMapping || entry.transforms.some((transform) => !validTransform(transform) || transform.kind === "canonical-money" && !isMappedMoneyTarget(entry.target) || futuresTransformMisplaced(transform, entry.target))) return false;
  const input = entry.input;
  if (!input || typeof input !== "object") return false;
  if (input.kind === "column") return hasOnlyKeys(input, ["kind", "ordinal", "header"]) && nonNegativeSafeInteger(input.ordinal) && typeof input.header === "string" && input.header.length <= PHASE_2_RUNTIME_LIMITS.scalarLength;
  if (input.kind === "constant") return hasOnlyKeys(input, ["kind", "value", "confirmationRef"]) && typeof input.value === "string" && input.value.length <= PHASE_2_RUNTIME_LIMITS.scalarLength && typeof input.confirmationRef === "string" && input.confirmationRef.length <= 160;
  if (input.kind === "compose") return hasOnlyKeys(input, ["kind", "operation", "inputs", "separator"]) && (input.operation === "date-time" || input.operation === "join") && Array.isArray(input.inputs) && input.inputs.length >= 2 && input.inputs.length <= MAPPING_SPEC_LIMITS.compositionInputs && input.inputs.every((part) => hasOnlyKeys(part, ["ordinal", "header"]) && nonNegativeSafeInteger(part.ordinal) && typeof part.header === "string" && part.header.length <= PHASE_2_RUNTIME_LIMITS.scalarLength) && typeof input.separator === "string" && input.separator.length <= 16;
  return input.kind === "unavailable" && hasOnlyKeys(input, ["kind", "state", "reason"]) && (input.state === "missing" || input.state === "unknown") && typeof input.reason === "string" && input.reason.length <= PHASE_2_RUNTIME_LIMITS.scalarLength;
}

function isCompositionInputRuntimeDecodable(value: unknown): boolean {
  if (!hasOnlyKeys(value, ["ordinal", "header"])) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.ordinal === "number" && typeof candidate.header === "string";
}

function isFinancialSemanticsRuntimeDecodable(
  item: unknown,
  strict: boolean,
): item is FinancialMappingSemantics {
  if (!item || typeof item !== "object") return false;
  const candidate = item as Record<string, unknown>;
  if (candidate.target === EXECUTION_COST_TOTAL_TARGET) {
    return hasOnlyKeys(candidate, ["target", "scope", "basis", "authority", "completeness", "executionCostTotal"])
      && candidate.scope === "execution"
      && (candidate.basis === "source-reported" || candidate.basis === "user-confirmed")
      && (candidate.authority === "authoritative" || candidate.authority === "advisory")
      && (candidate.completeness === "complete" || candidate.completeness === "partial" || candidate.completeness === "unknown")
      && decodeExecutionCostTotalDeclaration(candidate.executionCostTotal).ok;
  }
  if (!hasOnlyKeys(candidate, ["target", "scope", "basis", "authority", "completeness"])
    || typeof candidate.target !== "string"
    || typeof candidate.scope !== "string"
    || typeof candidate.basis !== "string"
    || typeof candidate.authority !== "string"
    || typeof candidate.completeness !== "string") return false;
  if (!strict) return true;
  return isCanonicalMappingTarget(candidate.target)
    && candidate.target.startsWith("financial.")
    && candidate.target !== EXECUTION_COST_TOTAL_TARGET
    && ["execution", "reconstructed-trade", "financial-group", "source-file"].includes(candidate.scope)
    && ["source-reported", "user-confirmed"].includes(candidate.basis)
    && ["authoritative", "advisory"].includes(candidate.authority)
    && ["complete", "partial", "unknown"].includes(candidate.completeness);
}

/**
 * Decodes the complete data shape needed by the diagnostic validator without
 * deciding whether the decoded semantics are executable. This lets a hostile
 * runtime value fail safely while a well-shaped draft still receives all of
 * its semantic diagnostics (conflicts, unsupported transforms, and missing
 * required evidence).
 */
function isMappingSpecificationRuntimeDecodable(value: unknown): value is GenericMappingSpecification {
  if (inspectBoundedJson(value) || !value || !hasOnlyKeys(value, ["version", "schemaFingerprint", "origin", "entries", "ignoredColumns", "ordering", "action", "time", "currency", "feeSemantics", "externalIdentifiers", "financialSemantics", "moneyDenominations"])) return false;
  const specification = value as Partial<GenericMappingSpecification>;
  if (specification.version !== 1 || typeof specification.schemaFingerprint !== "string") return false;
  const origin = specification.origin;
  if (!origin || typeof origin !== "object" || typeof origin.kind !== "string") return false;
  if (origin.kind === "generic") { if (!hasOnlyKeys(origin, ["kind"])) return false; }
  else if (origin.kind === "provider-preset") { if (!hasOnlyKeys(origin, ["kind", "presetId", "presetVersion"]) || typeof origin.presetId !== "string" || typeof origin.presetVersion !== "number") return false; }
  else if (origin.kind === "saved-mapping") { if (!hasOnlyKeys(origin, ["kind", "mappingId", "mappingVersion"]) || typeof origin.mappingId !== "string" || typeof origin.mappingVersion !== "number") return false; }
  else return false;
  if (!Array.isArray(specification.entries) || !Array.isArray(specification.ignoredColumns) || specification.ignoredColumns.some((ordinal) => typeof ordinal !== "number")) return false;
  for (const candidate of specification.entries) {
    if (!candidate || !hasOnlyKeys(candidate, ["target", "input", "transforms", "optional"]) || typeof candidate.target !== "string" || typeof candidate.optional !== "boolean" || !Array.isArray(candidate.transforms)) return false;
    const input = candidate.input;
    if (!input || typeof input !== "object" || typeof input.kind !== "string") return false;
    if (input.kind === "column") { if (!hasOnlyKeys(input, ["kind", "ordinal", "header"]) || typeof input.ordinal !== "number" || typeof input.header !== "string") return false; }
    else if (input.kind === "constant") { if (!hasOnlyKeys(input, ["kind", "value", "confirmationRef"]) || typeof input.value !== "string" || typeof input.confirmationRef !== "string") return false; }
    else if (input.kind === "compose") { if (!hasOnlyKeys(input, ["kind", "operation", "inputs", "separator"]) || typeof input.operation !== "string" || !Array.isArray(input.inputs) || input.inputs.some((part: unknown) => !isCompositionInputRuntimeDecodable(part)) || typeof input.separator !== "string") return false; }
    else if (input.kind === "unavailable") { if (!hasOnlyKeys(input, ["kind", "state", "reason"]) || typeof input.state !== "string" || typeof input.reason !== "string") return false; }
    else return false;
  }
  const ordering = specification.ordering;
  if (!ordering || !hasOnlyKeys(ordering, ["sourceOrdinal", "equalTimestamp"]) || typeof ordering.sourceOrdinal !== "string" || typeof ordering.equalTimestamp !== "string") return false;
  const action = specification.action;
  if (!action || !hasOnlyKeys(action, ["mappings", "quantitySign", "contradiction", "confirmationRef"]) || !Array.isArray(action.mappings) || typeof action.quantitySign !== "string" || typeof action.contradiction !== "string" || typeof action.confirmationRef !== "string" || action.mappings.some((item) => !item || !hasOnlyKeys(item, ["sourceValue", "side", "positionEffect"]) || typeof item.sourceValue !== "string" || typeof item.side !== "string" || typeof item.positionEffect !== "string")) return false;
  const time = specification.time;
  if (!time || !hasOnlyKeys(time, ["format", "formatConfirmationRef", "timezone", "dstFold", "dstFoldConfirmationRef"]) || typeof time.format !== "string" || typeof time.formatConfirmationRef !== "string" || typeof time.dstFold !== "string" || (time.dstFoldConfirmationRef !== undefined && typeof time.dstFoldConfirmationRef !== "string") || !time.timezone || typeof time.timezone !== "object") return false;
  if (time.timezone.kind === "confirmed") { if (!hasOnlyKeys(time.timezone, ["kind", "value", "confirmationRef"]) || typeof time.timezone.value !== "string" || typeof time.timezone.confirmationRef !== "string") return false; }
  else if (time.timezone.kind !== "from-source" || !hasOnlyKeys(time.timezone, ["kind"])) return false;
  const currency = specification.currency;
  if (!currency || !hasOnlyKeys(currency, ["source", "value", "confirmationRef", "allowMixed", "fx"]) || typeof currency.source !== "string" || (currency.value !== undefined && typeof currency.value !== "string") || (currency.confirmationRef !== undefined && typeof currency.confirmationRef !== "string") || typeof currency.allowMixed !== "boolean" || typeof currency.fx !== "string") return false;
  const fee = specification.feeSemantics;
  if (!fee || !hasOnlyKeys(fee, ["sign", "includes", "confirmationRef"]) || typeof fee.sign !== "string" || typeof fee.includes !== "string" || (fee.confirmationRef !== undefined && typeof fee.confirmationRef !== "string")) return false;
  if (specification.externalIdentifiers !== undefined) {
    if (!hasOnlyKeys(specification.externalIdentifiers, ["execution", "order", "provider-account"])) return false;
    for (const semantics of Object.values(specification.externalIdentifiers)) if (semantics !== undefined && (!hasOnlyKeys(semantics, ["issuer", "scope", "confirmationRef"]) || typeof semantics.issuer !== "string" || (semantics.scope !== null && typeof semantics.scope !== "string") || typeof semantics.confirmationRef !== "string")) return false;
  }
  if (specification.financialSemantics !== undefined && (!Array.isArray(specification.financialSemantics) || specification.financialSemantics.some((item) => !isFinancialSemanticsRuntimeDecodable(item, false)))) return false;
  if (specification.moneyDenominations !== undefined && (!isMoneyDenominationBindings(specification.moneyDenominations) || specification.moneyDenominations.length > 0 && !specification.entries.some(entry => entry.target === "financial.commission"))) return false;
  return true;
}

export function isMappingSpecificationRuntimeValid(value: unknown): value is GenericMappingSpecification {
  if (inspectBoundedJson(value) || !value || !hasOnlyKeys(value, ["version", "schemaFingerprint", "origin", "entries", "ignoredColumns", "ordering", "action", "time", "currency", "feeSemantics", "externalIdentifiers", "financialSemantics", "moneyDenominations"])) return false;
  const specification = value as Partial<GenericMappingSpecification>;
  if (specification.version !== 1 || typeof specification.schemaFingerprint !== "string" || !DIGEST_PATTERN.test(specification.schemaFingerprint)) return false;
  if (!isCanonicalImportOrigin(specification.origin)) return false;
  if (!Array.isArray(specification.entries) || specification.entries.length > MAPPING_SPEC_LIMITS.entries || specification.entries.some((entry) => !isMappingEntryRuntimeValid(entry))) return false;
  if (!Array.isArray(specification.ignoredColumns) || specification.ignoredColumns.length > MAPPING_SPEC_LIMITS.ignoredColumns || specification.ignoredColumns.some((column) => !nonNegativeSafeInteger(column))) return false;
  const ordering = specification.ordering;
  if (!ordering || !hasOnlyKeys(ordering, ["sourceOrdinal", "equalTimestamp"]) || ordering.sourceOrdinal !== "row-order" || ordering.equalTimestamp !== "preserve-source-order") return false;
  const action = specification.action;
  if (!action || !hasOnlyKeys(action, ["mappings", "quantitySign", "contradiction", "confirmationRef"]) || !Array.isArray(action.mappings) || action.mappings.length > MAPPING_SPEC_LIMITS.actionMappings || typeof action.confirmationRef !== "string" || !["unsigned", "signed-positive-buy", "signed-positive-sell"].includes(action.quantitySign) || action.contradiction !== "block" || action.mappings.some((item) => !hasOnlyKeys(item, ["sourceValue", "side", "positionEffect"]) || typeof item.sourceValue !== "string" || !["buy", "sell"].includes(item.side) || !["unspecified", "open", "close"].includes(item.positionEffect))) return false;
  const time = specification.time;
  if (!time || !hasOnlyKeys(time, ["format", "formatConfirmationRef", "timezone", "dstFold", "dstFoldConfirmationRef"]) || typeof time.format !== "string" || typeof time.formatConfirmationRef !== "string" || !["require-per-value", "earlier", "later"].includes(time.dstFold) || (time.dstFoldConfirmationRef !== undefined && typeof time.dstFoldConfirmationRef !== "string")) return false;
  if (!time.timezone || typeof time.timezone !== "object") return false;
  if (time.timezone.kind === "confirmed") {
    if (!hasOnlyKeys(time.timezone, ["kind", "value", "confirmationRef"]) || typeof time.timezone.value !== "string" || typeof time.timezone.confirmationRef !== "string") return false;
  } else if (time.timezone.kind !== "from-source" || !hasOnlyKeys(time.timezone, ["kind"])) return false;
  const currency = specification.currency;
  if (!currency || !hasOnlyKeys(currency, ["source", "value", "confirmationRef", "allowMixed", "fx"]) || !["row", "file"].includes(currency.source) || (currency.value !== undefined && typeof currency.value !== "string") || (currency.confirmationRef !== undefined && typeof currency.confirmationRef !== "string") || typeof currency.allowMixed !== "boolean" || currency.fx !== "none") return false;
  const fee = specification.feeSemantics;
  if (!fee || !hasOnlyKeys(fee, ["sign", "includes", "confirmationRef"]) || !["cost-positive", "cost-negative"].includes(fee.sign) || !["commission", "execution-fee", "other-fee", "total-execution-cost"].includes(fee.includes) || (fee.confirmationRef !== undefined && typeof fee.confirmationRef !== "string")) return false;
  if (specification.externalIdentifiers !== undefined) {
    if (!hasOnlyKeys(specification.externalIdentifiers, ["execution", "order", "provider-account"])) return false;
    for (const semantics of Object.values(specification.externalIdentifiers)) if (semantics !== undefined && !isValidExternalIdentifierNamespace(semantics)) return false;
  }
  if (specification.financialSemantics !== undefined && (!Array.isArray(specification.financialSemantics) || specification.financialSemantics.length > MAPPING_SPEC_LIMITS.entries || specification.financialSemantics.some((item) => !isFinancialSemanticsRuntimeDecodable(item, true)))) return false;
  if (specification.moneyDenominations !== undefined && (!isMoneyDenominationBindings(specification.moneyDenominations) || specification.moneyDenominations.length > 0 && !specification.entries.some(entry => entry.target === "financial.commission"))) return false;
  return true;
}

function canonicalDecimalLexeme(value: string, decimalSeparator: "." | ",", groupingSeparator: "," | "." | " " | null): string | null {
  if (value.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return null;
  const sign = value.startsWith("-") || value.startsWith("+") ? value[0] : "";
  const unsigned = sign ? value.slice(1) : value;
  const sections = unsigned.split(decimalSeparator);
  if (sections.length > 2 || !sections[0]) return null;
  const integer = sections[0];
  if (groupingSeparator && integer.includes(groupingSeparator)) {
    const chunks = integer.split(groupingSeparator);
    if (!/^\d{1,3}$/.test(chunks[0]) || chunks.length < 2 || chunks.slice(1).some((chunk) => !/^\d{3}$/.test(chunk))) return null;
  } else if (!/^\d+$/.test(integer)) return null;
  if (sections.length === 2 && !/^\d+$/.test(sections[1])) return null;
  const ungrouped = `${sign}${groupingSeparator ? integer.split(groupingSeparator).join("") : integer}${sections.length === 2 ? `.${sections[1]}` : ""}`;
  return ungrouped.length <= PHASE_2_RUNTIME_LIMITS.decimalLength ? ungrouped : null;
}

export function applyMappingTransforms(value: string, transforms: readonly SafeTransform[]): string | null {
  if (typeof value !== "string" || value.length > PHASE_2_RUNTIME_LIMITS.scalarLength || inspectBoundedJson(transforms) || !Array.isArray(transforms) || transforms.length > PHASE_2_RUNTIME_LIMITS.transformsPerMapping || transforms.some((transform) => !validTransform(transform))) return null;
  let result = value;
  for (const transform of transforms) {
    if (transform.kind === "trim") result = result.trim();
    else if (transform.kind === "uppercase") result = result.toLocaleUpperCase("en-US");
    else if (transform.kind === "lowercase") result = result.toLocaleLowerCase("en-US");
    else if (transform.kind === "canonical-money") {
      const tagged=/^(.+) ([A-Z]{3})$/.exec(result);
      if (!tagged || tagged[2] !== transform.currency) return null;
      const normalized=canonicalDecimalLexeme(tagged[1],transform.decimalSeparator,transform.groupingSeparator);
      if (normalized === null) return null;
      const parsed=parseDecimal(normalized); if(!parsed)return null; result=decimalToString(normalizeDecimal(parsed));
    }
    else if (transform.kind === "canonical-decimal") {
      const normalized = canonicalDecimalLexeme(result, transform.decimalSeparator, transform.groupingSeparator);
      if (normalized === null) return null;
      const parsed = parseDecimal(normalized); if (!parsed) return null; result = decimalToString(parsed);
    } else if (transform.kind === "absolute-decimal" || transform.kind === "negate-decimal") {
      if (result.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return null;
      const parsed = parseDecimal(result); if (!parsed) return null;
      result = decimalToString({ ...parsed, units: transform.kind === "absolute-decimal" ? (parsed.units < 0n ? -parsed.units : parsed.units) : -parsed.units });
    } else if (transform.kind === "futures-contract-month") { const month = futuresContractMonth(result); if (month === null) return null; result = month; }
    else if (transform.kind === "futures-tick-value") { const tick = futuresTickValue(result); if (tick === null) return null; result = tick; }
    else return null;
    if (result.length > PHASE_2_RUNTIME_LIMITS.scalarLength) return null;
  }
  return result;
}
export function actionSemanticsDigest(action: GenericMappingSpecification["action"]): string {
  const structural = inspectBoundedJson(action);
  if (structural || !action || !hasOnlyKeys(action, ["mappings", "quantitySign", "contradiction", "confirmationRef"]) || !Array.isArray(action.mappings) || action.mappings.length > MAPPING_SPEC_LIMITS.actionMappings || action.mappings.some((item) => !hasOnlyKeys(item, ["sourceValue", "side", "positionEffect"]) || typeof item.sourceValue !== "string" || !normalizeActionToken(item.sourceValue) || !["buy", "sell"].includes(item.side) || !["unspecified", "open", "close"].includes(item.positionEffect))) return digest({ invalid: "action-semantics" });
  const mappings = Array.isArray(action?.mappings) ? action.mappings.map((item) => ({ sourceValue: typeof item?.sourceValue === "string" ? normalizeActionToken(item.sourceValue) : "", side: item?.side, positionEffect: item?.positionEffect })).sort((a, b) => a.sourceValue.localeCompare(b.sourceValue) || String(a.side).localeCompare(String(b.side)) || String(a.positionEffect).localeCompare(String(b.positionEffect))) : [];
  return digest({ mappings, quantitySign: action?.quantitySign, contradiction: action?.contradiction });
}

/** Literal declaration only: never collapse or guess source whitespace. */
export function mappedTimestampConnector(format:string):"T"|" "|"  "|null {
 if(typeof format!=="string"||format.length>PHASE_2_RUNTIME_LIMITS.scalarLength||!FORMAT.test(format)||!dateFormatLiteralsValid(format)||!/(?:HH|hh):mm:ss/.test(format))return null;
 const connector=format.slice(10).match(/^(T| {1,2})(?:HH|hh):/);return connector?(connector[1] as "T"|" "|"  "):null;
}
export function resolveMappedTimestamp(value: string, specification: GenericMappingSpecification): CanonicalTimestamp | null {
  if (typeof value !== "string" || value.length === 0 || value.length > PHASE_2_RUNTIME_LIMITS.scalarLength || !hasOnlyKeys(specification, ["version", "schemaFingerprint", "origin", "entries", "ignoredColumns", "ordering", "action", "time", "currency", "feeSemantics", "externalIdentifiers", "financialSemantics", "moneyDenominations"])) return null;
  const time = specification.time;
  if (inspectBoundedJson(time) || !hasOnlyKeys(time, ["format", "formatConfirmationRef", "timezone", "dstFold", "dstFoldConfirmationRef"]) || typeof time.format !== "string" || !FORMAT.test(time.format) || !dateFormatLiteralsValid(time.format) || !/(?:HH|hh):mm:ss/.test(time.format)) return null;
  const timezone = time.timezone;
  if (!timezone || typeof timezone !== "object" || inspectBoundedJson(timezone)) return null;
  if (timezone.kind === "confirmed") {
    if (!hasOnlyKeys(timezone, ["kind", "value", "confirmationRef"]) || typeof timezone.value !== "string" || typeof timezone.confirmationRef !== "string") return null;
  } else if (timezone.kind === "from-source") {
    if (!hasOnlyKeys(timezone, ["kind"])) return null;
  } else return null;
  if (!["require-per-value", "earlier", "later"].includes(time.dstFold)) return null;
  const format = time.format;
  const dateOrder = format.startsWith("yyyy") ? "ymd" : format.startsWith("dd") ? "dmy" : "mdy";
  const separator = format[dateOrder === "ymd" ? 4 : 2];
  const connector = mappedTimestampConnector(format);if(connector===null)return null;
  const twelveHour = format.includes("hh:mm:ss");
  const fractionDigits = format.match(/\.S+/)?.[0].length ?? 0;
  const literalSeparator = escapePattern(separator);
  const datePattern = dateOrder === "ymd"
    ? `(\\d{4})${literalSeparator}(\\d{2})${literalSeparator}(\\d{2})`
    : `(\\d{2})${literalSeparator}(\\d{2})${literalSeparator}(\\d{4})`;
  const fractionPattern = fractionDigits > 0 ? `\\.(\\d{${fractionDigits - 1}})` : "";
  const offsetToken = format.match(/(XXX|xxx|X|Z)$/)?.[0];
  const offsetPattern = offsetToken === "XXX" || offsetToken === "xxx" ? "(Z|[+-]\\d{2}:\\d{2})" : offsetToken === "X" ? "(Z|[+-]\\d{2}(?::?\\d{2})?)" : offsetToken === "Z" ? "(Z|[+-]\\d{4})" : "";
  const expression = new RegExp(`^${datePattern}${escapePattern(connector)}(\\d{${twelveHour ? "1,2" : "2"}}):(\\d{2}):(\\d{2})${fractionPattern}${twelveHour ? " ([AaPp][Mm])" : ""}${offsetPattern}$`);
  const match = expression.exec(value);
  if (!match) return null;
  let year: number; let month: number; let day: number;
  if (dateOrder === "ymd") [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if (dateOrder === "dmy") [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else [month, day, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  let hour = Number(match[4]); const minute = Number(match[5]); const second = Number(match[6]);
  const fraction = fractionDigits > 0 ? match[7] ?? "" : "";
  const meridiem = twelveHour ? match[fractionDigits > 0 ? 8 : 7]?.toUpperCase() : null;
  if (twelveHour) {
    if (hour < 1 || hour > 12 || !meridiem) return null;
    hour = hour % 12 + (meridiem === "PM" ? 12 : 0);
  }
  const pad = (number: number): string => String(number).padStart(2, "0");
  const date = `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
  const clock = `${pad(hour)}:${pad(minute)}:${pad(second)}${fraction ? `.${fraction}` : ""}`;
  if (timezone.kind === "from-source") {
    if (!offsetToken) return null;
    const rawOffset = match[match.length - 1];
    const offset = rawOffset === "Z" ? "Z" : /^[-+]\d{2}$/.test(rawOffset) ? `${rawOffset}:00` : /^[-+]\d{4}$/.test(rawOffset) ? `${rawOffset.slice(0, 3)}:${rawOffset.slice(3)}` : rawOffset;
    const result = resolveCanonicalTimestamp({ kind: "offset", value: `${date}T${clock}${offset}` });
    return result.ok ? result.value : null;
  }
  if (offsetToken || timezone.kind !== "confirmed") return null;
  const local = { year, month, day, hour, minute, second, ...(fraction ? { fraction } : {}) };
  const result = resolveCanonicalTimestamp({
    kind: "local",
    value: local,
    timezone: timezone.value,
  });
  if (result.ok) return result.value;
  if (result.code !== "local-time-ambiguous" || time.dstFold === "require-per-value") return null;
  const folded = resolveCanonicalTimestamp({ kind: "local", value: local, timezone: timezone.value, fold: time.dstFold });
  return folded.ok ? folded.value : null;
}

function constantTimestampIsValid(value: string, specification: GenericMappingSpecification): boolean { return resolveMappedTimestamp(value, specification) !== null }

function constantTimeIsValid(value: string, specification: GenericMappingSpecification): boolean {
  const date = representativeDate(specification.time.format);
  if (!date) return false;
  const connector = mappedTimestampConnector(specification.time.format);
  return connector!==null && resolveMappedTimestamp(`${date}${connector}${value}`, specification) !== null;
}

function mappedValueIsSemanticallyValid(target: CanonicalMappingTarget, value: string, specification: GenericMappingSpecification): boolean {
  if (target === "timestamp") return constantTimestampIsValid(value, specification);
  if (target === "timestamp.date") return constantDateIsValid(value, specification.time.format);
  if (target === "timestamp.time") return constantTimeIsValid(value, specification);
  if (target === "instrument.expiry") return calendarDate(value);
  if (target === "instrument.contractMonth") return /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value);
  if (target === "instrument.market") return isMarket(value.trim().toLocaleLowerCase("en-US"));
  if (target === "action") return specification.action.mappings.some((item) => normalizeActionToken(item.sourceValue) === normalizeActionToken(value));
  if (target === "quantity" || target === "price" || target === "instrument.strike" || target === "instrument.multiplier" || target === "instrument.tickSize" || target === "instrument.tickValue" || target === "instrument.lotSize" || target === "instrument.contractSize") {
    if (value.length === 0 || value.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return false;
    const parsed = parseDecimal(value);
    if (!parsed) return false;
    if (target === "quantity" && specification.action.quantitySign !== "unsigned") return compareDecimal(parsed, decimalFromInt(0)) !== 0;
    return target === "price" ? compareDecimal(parsed, decimalFromInt(0)) >= 0 : compareDecimal(parsed, decimalFromInt(0)) > 0;
  }
  if (target.startsWith("financial.")) {
    if (value.length === 0 || value.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return false;
    const parsed = parseDecimal(value);
    return !!parsed && (target === "financial.reportedGrossPnl" || target === "financial.reportedNetPnl" || compareDecimal(parsed, decimalFromInt(0)) >= 0);
  }
  if (target === "quantityUnit") return ["shares", "contracts", "lots", "units", "base-units", "asset-units"].includes(value);
  if (target === "currency" || target === "price.denomination" || target === "instrument.settlementCurrency") return isCurrency(value) && value === value.toUpperCase();
  if (target === "instrument.optionRight") return value === "call" || value === "put";
  if (target === "instrument.settlement") return value === "spot" || value === "perp";
  if (target === "instrument.pnlModel") return value === "linear";
  return value.trim().length > 0;
}

export function interpretMappedValue(args: { target: CanonicalMappingTarget; rawValue: string; transforms: readonly SafeTransform[]; specification: GenericMappingSpecification }): string | null {
  if (inspectBoundedJson(args) || !hasOnlyKeys(args, ["target", "rawValue", "transforms", "specification"]) || !isCanonicalMappingTarget(args.target) || typeof args.rawValue !== "string") return null;
  const specification = args.specification;
  if (!isMappingSpecificationRuntimeValid(specification)) return null;
  if(args.transforms.some(t => t.kind === "canonical-money" && !isMappedMoneyTarget(args.target) || futuresTransformMisplaced(t, args.target))) return null;
  const interpreted = applyMappingTransforms(args.rawValue, args.transforms);
  if (interpreted === null) return null;
  if (args.target === "timestamp") return resolveMappedTimestamp(interpreted, specification)?.instant ?? null;
  if (args.target === "action") {
    const actionConfig = specification.action;
    if (!actionConfig || actionSemanticsDigest(actionConfig) === digest({ invalid: "action-semantics" })) return null;
    const token = normalizeActionToken(interpreted);
    const action = actionConfig.mappings.find((item) => normalizeActionToken(item.sourceValue) === token);
    return action ? action.side : null;
  }
  const normalized = ["currency", "price.denomination", "instrument.settlementCurrency"].includes(args.target)
    ? interpreted.normalize("NFKC").trim().toUpperCase()
    : args.target === "instrument.market"
      ? interpreted.trim().toLocaleLowerCase("en-US")
      : interpreted;
  if (!mappedValueIsSemanticallyValid(args.target, normalized, specification)) return null;
  if (["quantity", "price", "instrument.strike", "instrument.multiplier", "instrument.tickSize", "instrument.tickValue", "instrument.lotSize", "instrument.contractSize"].includes(args.target) || args.target.startsWith("financial.")) {
    const parsed = parseDecimal(normalized);
    return parsed ? decimalToString(args.target === "quantity" && specification.action.quantitySign !== "unsigned" && parsed.units < 0n ? {...parsed, units: -parsed.units} : parsed) : null;
  }
  return normalized;
}

export function validateMappingSpecification(args: { specification: GenericMappingSpecification; headers: readonly string[]; structuralFingerprint: string; confirmations: readonly MappingConfirmation[] }): MappingSpecIssue[] {
  const output = new BoundedDiagnostics(marker);
  if (!hasOnlyKeys(args, ["specification", "headers", "structuralFingerprint", "confirmations"])) return [{ code: "mapping-runtime-invalid", message: "Mapping arguments have an invalid runtime shape." }];
  const structural = inspectBoundedJson(args);
  if (structural) return [{ code: structural.code === "resource-limit" ? "mapping-resource-limit" : "mapping-runtime-invalid", message: structural.message }];
  if (!Array.isArray(args.headers) || args.headers.some((header) => typeof header !== "string" || header.length > PHASE_2_RUNTIME_LIMITS.scalarLength) || typeof args.structuralFingerprint !== "string" || !Array.isArray(args.confirmations)) return [{ code: "mapping-runtime-invalid", message: "Mapping source schema or confirmation collection is malformed." }];
  const specification = args.specification;
  if (!specification || !hasOnlyKeys(specification as unknown as Record<string, unknown>, ["version", "schemaFingerprint", "origin", "entries", "ignoredColumns", "ordering", "action", "time", "currency", "feeSemantics", "externalIdentifiers", "financialSemantics", "moneyDenominations"]) || specification.version !== 1 || !specification.origin || !["generic", "provider-preset", "saved-mapping"].includes(specification.origin.kind) || !Array.isArray(specification.entries) || !Array.isArray(specification.ignoredColumns) || !specification.action || !Array.isArray(specification.action.mappings) || !specification.time || !specification.time.timezone || !specification.currency || !specification.feeSemantics || !specification.ordering || !hasOnlyKeys(specification.ordering as unknown as Record<string, unknown>, ["sourceOrdinal", "equalTimestamp"]) || !hasOnlyKeys(specification.action as unknown as Record<string, unknown>, ["mappings", "quantitySign", "contradiction", "confirmationRef"]) || !hasOnlyKeys(specification.time as unknown as Record<string, unknown>, ["format", "formatConfirmationRef", "timezone", "dstFold", "dstFoldConfirmationRef"]) || !hasOnlyKeys(specification.currency as unknown as Record<string, unknown>, ["source", "value", "confirmationRef", "allowMixed", "fx"]) || !hasOnlyKeys(specification.feeSemantics as unknown as Record<string, unknown>, ["sign", "includes", "confirmationRef"])) return [{ code: "mapping-runtime-invalid", message: "Mapping specification has an invalid runtime shape or unsupported fields." }];
  if (specification.entries.length > MAPPING_SPEC_LIMITS.entries || specification.ignoredColumns.length > MAPPING_SPEC_LIMITS.ignoredColumns || specification.action.mappings.length > MAPPING_SPEC_LIMITS.actionMappings) return [{ code: "mapping-resource-limit", message: "Mapping specification exceeds its resource bound." }];
  if (!isMappingSpecificationRuntimeDecodable(specification)) return [{ code: "mapping-runtime-invalid", message: "Mapping specification contains an invalid nested runtime shape." }];
  if (!/^[a-f0-9]{64}$/.test(specification.schemaFingerprint) || specification.schemaFingerprint !== args.structuralFingerprint) output.push({ code: "mapping-schema-mismatch", message: "Mapping was confirmed for a different source schema." });
  if ((specification.origin.kind === "generic" && !hasOnlyKeys(specification.origin, ["kind"])) || (specification.origin.kind === "provider-preset" && !hasOnlyKeys(specification.origin, ["kind", "presetId", "presetVersion"])) || (specification.origin.kind === "saved-mapping" && !hasOnlyKeys(specification.origin, ["kind", "mappingId", "mappingVersion"]))) output.push({ code: "mapping-runtime-invalid", message: "Mapping origin contains unsupported fields." });
  const currentRevision = revision(specification);
  if (!isCanonicalImportOrigin(specification.origin)) return [{ code: "mapping-schema-mismatch", message: "Mapping origin identity or revision is invalid." }];
  const mappingDigest = mappingSpecificationDigest(specification);
  const confirmationResult = validateMappingConfirmations({ confirmations: args.confirmations, schemaFingerprint: args.structuralFingerprint, mappingDigest, mappingRevision: currentRevision });
  for (const issue of confirmationResult.issues) output.push({ code: issue.code === "resource-limit" ? "mapping-resource-limit" : "mapping-confirmation-required", message: issue.message });
  const confirmations = confirmationResult.byRef;
  const targets = new Set<CanonicalMappingTarget>(); const ignored = new Set<number>();
  for (const ordinal of specification.ignoredColumns) {
    if (!nonNegativeSafeInteger(ordinal) || ordinal >= args.headers.length || ignored.has(ordinal)) output.push({ code: "mapping-column-invalid", message: "Ignored source columns must be unique valid ordinals." });
    ignored.add(ordinal);
  }
  const columnValid = (ordinal: number, header: string) => nonNegativeSafeInteger(ordinal) && ordinal < args.headers.length && typeof header === "string" && header === args.headers[ordinal];
  for (const entry of specification.entries) {
    if (!entry || !hasOnlyKeys(entry as unknown as Record<string, unknown>, ["target", "input", "transforms", "optional"]) || !TARGETS.has(entry.target) || typeof entry.optional !== "boolean" || !Array.isArray(entry.transforms) || entry.transforms.length > PHASE_2_RUNTIME_LIMITS.transformsPerMapping) { output.push({ code: "mapping-runtime-invalid", target: entry?.target, message: "Mapping entry shape or transform count is invalid." }); continue; }
    if (targets.has(entry.target)) output.push({ code: "mapping-target-conflict", target: entry.target, message: "A canonical field cannot have multiple mappings." });
    targets.add(entry.target);
    const input = entry.input;
    if (!input || typeof input !== "object" || !["column", "constant", "compose", "unavailable"].includes(input.kind)) { output.push({ code: "mapping-runtime-invalid", target: entry.target, message: "Mapping input discriminant is invalid." }); continue; }
    if (input.kind === "column" && (!hasOnlyKeys(input as unknown as Record<string, unknown>, ["kind", "ordinal", "header"]) || !columnValid(input.ordinal, input.header) || ignored.has(input.ordinal))) output.push({ code: "mapping-column-invalid", target: entry.target, message: "Mapped source column does not match the confirmed schema or is ignored." });
    if (input.kind === "compose") {
      const validOperation = (input.operation === "date-time" || input.operation === "join") && (input.operation !== "date-time" || entry.target === "timestamp");
      if (!hasOnlyKeys(input as unknown as Record<string, unknown>, ["kind", "operation", "inputs", "separator"]) || !validOperation || !Array.isArray(input.inputs) || input.inputs.length < 2 || input.inputs.length > MAPPING_SPEC_LIMITS.compositionInputs || input.inputs.some((part: { ordinal: number; header: string }) => !columnValid(part.ordinal, part.header)) || typeof input.separator !== "string" || input.separator.length > 16) output.push({ code: "mapping-column-invalid", target: entry.target, message: "Composed mapping is unsupported, invalid, or exceeds its bound." });
    }
    const transformsValid = entry.transforms.every((transform: unknown) => validTransform(transform) && (transform.kind !== "canonical-money" || isMappedMoneyTarget(entry.target)));
    if (input.kind === "constant") {
      if (!hasOnlyKeys(input as unknown as Record<string, unknown>, ["kind", "value", "confirmationRef"]) || typeof input.value !== "string" || input.value.length > PHASE_2_RUNTIME_LIMITS.scalarLength || !expectedConfirmation(confirmations, input.confirmationRef, { kind: "mapping", target: entry.target, acceptedValue: input.value })) output.push({ code: "mapping-confirmation-required", target: entry.target, message: "A constant interpretation requires a current semantic confirmation for this target and value." });
      else {
        const interpreted = transformsValid ? interpretMappedValue({ target: entry.target, rawValue: input.value, transforms: entry.transforms, specification }) : null;
        if (interpreted === null) output.push({ code: "mapping-transform-invalid", target: entry.target, message: "The confirmed constant cannot satisfy this canonical field's semantics." });
      }
    }
    if (input.kind === "unavailable") {
      if (!hasOnlyKeys(input as unknown as Record<string, unknown>, ["kind", "state", "reason"]) || !["missing", "unknown"].includes(input.state) || typeof input.reason !== "string" || input.reason.trim() === "" || input.reason.length > PHASE_2_RUNTIME_LIMITS.scalarLength) output.push({ code: "mapping-transform-invalid", target: entry.target, message: "Unavailable evidence requires a valid state and bounded reason." });
      if (!entry.optional) output.push({ code: "mapping-required-target-missing", target: entry.target, message: "A required execution field cannot be approved as unavailable." });
    }
    if (!transformsValid) output.push({ code: "mapping-transform-invalid", target: entry.target, message: "Mapping contains malformed, executable, or unsupported transformation configuration." });
  }
  for (const binding of specification.moneyDenominations ?? []) {
    if (!isMoneyDenominationBindings(specification.moneyDenominations) || !specification.entries.some(entry => entry.target === binding.target) || !columnValid(binding.column.ordinal, binding.column.header) || ignored.has(binding.column.ordinal)) output.push({ code: "mapping-column-invalid", target: COMMISSION_DENOMINATION_TARGET, message: "Commission denomination must bind one current, non-ignored source column and a mapped commission." });
    if (!expectedConfirmation(confirmations, COMMISSION_DENOMINATION_CONFIRMATION_REF, { kind: "currency", target: COMMISSION_DENOMINATION_TARGET, acceptedValue: moneyDenominationConfirmationValue(binding) })) output.push({ code: "mapping-confirmation-required", target: COMMISSION_DENOMINATION_TARGET, message: "Commission denomination column requires exact current confirmation." });
  }
  const entriesByTarget = new Map(specification.entries.map((entry) => [entry.target, entry]));
  const isAvailableRequiredEntry = (entry: MappingEntry | undefined): entry is MappingEntry => !!entry && !entry.optional && entry.input.kind !== "unavailable";
  const splitDate = entriesByTarget.get("timestamp.date");
  const splitTime = entriesByTarget.get("timestamp.time");
  if (splitDate?.input.kind === "constant" && splitTime?.input.kind === "constant") {
    const date = interpretMappedValue({ target: "timestamp.date", rawValue: splitDate.input.value, transforms: splitDate.transforms, specification });
    const time = interpretMappedValue({ target: "timestamp.time", rawValue: splitTime.input.value, transforms: splitTime.transforms, specification });
    const connector = mappedTimestampConnector(specification.time.format);
    if (date === null || time === null || connector===null || resolveMappedTimestamp(`${date}${connector}${time}`, specification) === null) output.push({ code: "mapping-transform-invalid", target: "timestamp", message: "Confirmed split date/time constants do not form a valid canonical instant under the declared timezone semantics." });
  }
  for (const required of ["instrument.market", "action", "quantity", "quantityUnit", "price"] as const) {
    const entry = entriesByTarget.get(required);
    if (!entry || entry.optional || entry.input.kind === "unavailable") output.push({ code: "mapping-required-target-missing", target: required, message: "A required execution mapping is unresolved or marked optional." });
  }
  const marketEntry = entriesByTarget.get("instrument.market");
  const constantMarket = marketEntry?.input.kind === "constant" ? interpretMappedValue({ target: "instrument.market", rawValue: marketEntry.input.value, transforms: marketEntry.transforms, specification }) : null;
  const instrumentRequirements: Partial<Record<string, readonly CanonicalMappingTarget[]>> = {
    stocks: ["instrument.symbol"],
    options: ["instrument.underlying", "instrument.expiry", "instrument.strike", "instrument.optionRight"],
    futures: ["instrument.root", "instrument.contractMonth"],
    forex: ["instrument.base", "instrument.quote"],
    cfds: ["instrument.underlyingKind", "instrument.underlying"],
    crypto: ["instrument.base", "instrument.quote", "instrument.settlement"],
  };
  if (constantMarket !== null && !isMarket(constantMarket)) {
    output.push({ code: "mapping-transform-invalid", target: "instrument.market", message: "The confirmed market constant is not a supported canonical market." });
  } else if (constantMarket && instrumentRequirements[constantMarket]) {
    for (const required of instrumentRequirements[constantMarket]!) {
      const entry = entriesByTarget.get(required);
      if (!isAvailableRequiredEntry(entry)) output.push({ code: "mapping-required-target-missing", target: required, message: `The confirmed ${constantMarket} instrument interpretation requires this field.` });
    }
  } else if (constantMarket === null && !isAvailableRequiredEntry(entriesByTarget.get("instrument.symbol"))) {
    output.push({ code: "mapping-required-target-missing", target: "instrument.symbol", message: "A row-mapped market requires available instrument identity evidence; unsupported per-row contracts will still fail canonical row validation." });
  }
  const combined = targets.has("timestamp"); const split = targets.has("timestamp.date") || targets.has("timestamp.time");
  if (!combined) {
    const date = entriesByTarget.get("timestamp.date"); const time = entriesByTarget.get("timestamp.time");
    if (date?.input.kind === "constant" && time?.input.kind === "constant") {
      const dateValue = applyMappingTransforms(date.input.value, date.transforms);
      const timeValue = applyMappingTransforms(time.input.value, time.transforms);
      const connector = mappedTimestampConnector(specification.time.format);
      if (dateValue === null || timeValue === null || connector===null || !constantTimestampIsValid(`${dateValue}${connector}${timeValue}`, specification)) output.push({ code: "mapping-transform-invalid", target: "timestamp", message: "Confirmed split timestamp constants do not form a valid instant." });
    }
  }
  if ((combined && split) || (!combined && !(targets.has("timestamp.date") && targets.has("timestamp.time")))) output.push({ code: "mapping-target-conflict", target: "timestamp", message: "Map either one timestamp or exactly one date and one time, never both forms." });
  for (const target of combined ? ["timestamp"] : ["timestamp.date", "timestamp.time"]) {
    const entry = entriesByTarget.get(target as CanonicalMappingTarget);
    if (!entry || entry.optional || entry.input.kind === "unavailable") output.push({ code: "mapping-required-target-missing", target, message: "Executable mappings require available, non-optional timestamp evidence." });
  }
  if (specification.ordering.sourceOrdinal !== "row-order" || specification.ordering.equalTimestamp !== "preserve-source-order") output.push({ code: "mapping-transform-invalid", target: "ordering", message: "Phase 2 requires deterministic row ordering for equal timestamps." });
  const actionKeys = new Set<string>();
  if (specification.action.mappings.length === 0 || !["unsigned", "signed-positive-buy", "signed-positive-sell"].includes(specification.action.quantitySign) || specification.action.contradiction !== "block") output.push({ code: "mapping-action-conflict", target: "action", message: "Action mappings, quantity-sign semantics, and contradiction policy must be explicit." });
  for (const action of specification.action.mappings) {
    const key = typeof action.sourceValue === "string" ? normalizeActionToken(action.sourceValue) : "";
    if (!hasOnlyKeys(action as unknown as Record<string, unknown>, ["sourceValue", "side", "positionEffect"]) || !key || key.length > PHASE_2_RUNTIME_LIMITS.scalarLength || actionKeys.has(key) || !["buy", "sell"].includes(action.side) || !["unspecified", "open", "close"].includes(action.positionEffect)) output.push({ code: "mapping-action-conflict", target: "action", message: "Action mappings must be unique and use supported semantics." });
    actionKeys.add(key);
  }
  const actionDigest = actionSemanticsDigest(specification.action);
  if (!expectedConfirmation(confirmations, specification.action.confirmationRef, { kind: "action-semantics", target: "action", acceptedValue: actionDigest })) output.push({ code: "mapping-confirmation-required", target: "action", message: "Action/sign semantics require a current, exact confirmation." });
  const formatValid = typeof specification.time.format === "string" && FORMAT.test(specification.time.format) && dateFormatLiteralsValid(specification.time.format);
  const hasClock = typeof specification.time.format === "string" && /(?:HH|hh):mm:ss/.test(specification.time.format);
  const hasOffset = typeof specification.time.format === "string" && /(?:XXX|xxx|X|Z)$/.test(specification.time.format);
  if (!formatValid || !hasClock || !expectedConfirmation(confirmations, specification.time.formatConfirmationRef, { kind: "date-format", target: "timestamp", acceptedValue: specification.time.format })) output.push({ code: "mapping-confirmation-required", target: "timestamp", message: "Date/time format is unsupported, incomplete, ambiguous, or not semantically confirmed." });
  if (!["require-per-value", "earlier", "later"].includes(specification.time.dstFold)) output.push({ code: "mapping-transform-invalid", target: "timestamp", message: "DST fold policy is invalid." });
  if (specification.time.timezone.kind === "confirmed") {
    if (hasOffset || !hasOnlyKeys(specification.time.timezone, ["kind", "value", "confirmationRef"]) || !isValidIanaTimezone(specification.time.timezone.value) || !expectedConfirmation(confirmations, specification.time.timezone.confirmationRef, { kind: "timezone", target: "timestamp.timezone", acceptedValue: specification.time.timezone.value })) output.push({ code: "mapping-confirmation-required", target: "timestamp", message: "Local source time requires a current confirmation for the exact IANA zone and must not also declare an offset." });
  } else if (specification.time.timezone.kind !== "from-source" || !hasOnlyKeys(specification.time.timezone, ["kind"]) || !hasOffset) output.push({ code: "mapping-runtime-invalid", target: "timestamp", message: "Source timezone is unresolved because the timestamp format does not carry an explicit offset." });
  if (specification.time.dstFold !== "require-per-value" && !expectedConfirmation(confirmations, specification.time.dstFoldConfirmationRef, { kind: "timezone", target: "timestamp.dstFold", acceptedValue: specification.time.dstFold })) output.push({ code: "mapping-confirmation-required", target: "timestamp", message: "A global DST fold policy requires exact confirmation." });
  if (specification.currency.fx !== "none" || typeof specification.currency.allowMixed !== "boolean" || (specification.currency.source === "file" && specification.currency.allowMixed)) output.push({ code: "mapping-transform-invalid", target: "currency", message: "Currency policy is invalid or contradictory; implicit FX conversion is not supported." });
  if (!["cost-positive", "cost-negative"].includes(specification.feeSemantics.sign) || !["commission", "execution-fee", "other-fee", "total-execution-cost"].includes(specification.feeSemantics.includes)) output.push({ code: "mapping-transform-invalid", target: "financial", message: "Fee sign or inclusion semantics are invalid." });
  if (specification.currency.source === "file") {
    if (!specification.currency.value || !isCurrency(specification.currency.value) || specification.currency.value !== specification.currency.value.toUpperCase() || !expectedConfirmation(confirmations, specification.currency.confirmationRef, { kind: "currency", target: "currency", acceptedValue: specification.currency.value ?? "" })) output.push({ code: "mapping-confirmation-required", target: "currency", message: "File currency requires exact current confirmation." });
  } else if (specification.currency.source !== "row" || !isAvailableRequiredEntry(entriesByTarget.get("currency")) && !isAvailableRequiredEntry(entriesByTarget.get("price.denomination"))) output.push({ code: "mapping-required-target-missing", target: "currency", message: "Row currency requires an available, non-optional mapped denomination field." });
  const financialMappings = [...targets].filter((target): target is Extract<CanonicalMappingTarget, `financial.${string}`> => target.startsWith("financial."));
  const financialMappingSet = new Set(financialMappings);
  if (financialMappings.length > 0) {
    const feeDigest = digest({ sign: specification.feeSemantics.sign, includes: specification.feeSemantics.includes });
    if (!expectedConfirmation(confirmations, specification.feeSemantics.confirmationRef, { kind: "fee-semantics", target: "financial", acceptedValue: feeDigest })) output.push({ code: "mapping-confirmation-required", target: "financial", message: "Financial sign/inclusion semantics require exact current confirmation." });
  }
  const identifierTargets = [["external.executionId", "execution"], ["external.orderId", "order"], ["external.accountRef", "provider-account"]] as const;
  for (const [target, kind] of identifierTargets) if (targets.has(target)) {
    const semantics = specification.externalIdentifiers?.[kind]; const accepted = semantics ? digest({ issuer: semantics.issuer, scope: semantics.scope }) : "";
    if (!isValidExternalIdentifierNamespace(semantics) || !expectedConfirmation(confirmations, semantics.confirmationRef, { kind: "external-identifier", target, acceptedValue: accepted })) output.push({ code: "mapping-confirmation-required", target, message: "External identifier issuer/scope requires exact current confirmation." });
  }
  const semantics = specification.financialSemantics ?? []; const declared = new Set(semantics.map((item) => item.target));
  if (semantics.length > MAPPING_SPEC_LIMITS.entries || declared.size !== semantics.length || semantics.some((item) => !isFinancialSemanticsRuntimeDecodable(item, true) || !financialMappingSet.has(item.target))) output.push({ code: "mapping-target-conflict", target: "financial", message: "Financial semantics must be bounded, valid, and one-to-one with mapped fields." });
  for (const target of financialMappings) if (!declared.has(target)) output.push({ code: "mapping-confirmation-required", target, message: "A financial column requires explicit scope, authority, and completeness semantics." });
  if (financialMappingSet.has(EXECUTION_COST_TOTAL_TARGET)) {
    const total = semantics.find((item) => item.target === EXECUTION_COST_TOTAL_TARGET);
    const decoded = total?.target === EXECUTION_COST_TOTAL_TARGET
      ? decodeExecutionCostTotalDeclaration(total.executionCostTotal)
      : { ok: false as const };
    const mappedComponents = EXECUTION_COST_COMPONENT_TARGETS.filter((target) => financialMappingSet.has(target));
    const includedComponents = decoded.ok ? decoded.value.includesComponentTargets : [];
    const componentsMatch = mappedComponents.length === includedComponents.length
      && mappedComponents.every((target) => includedComponents.includes(target));
    const includedAreExecutionScoped = includedComponents.every((target) =>
      semantics.some((item) => item.target === target && item.scope === "execution"));
    if (includedComponents.some((target) => {
      const matches = semantics.filter((item) => item.target === target);
      return matches.length !== 1 || matches[0]!.completeness !== "complete";
    })) output.push({ code: "mapping-financial-decomposition-incomplete", target: EXECUTION_COST_TOTAL_TARGET, message: "Every included execution-cost component must declare complete evidence." });
    const reusedColumns = new Set<number>();
    let sourceReuse = false;
    for (const target of [...mappedComponents, EXECUTION_COST_TOTAL_TARGET]) {
      const entry = entriesByTarget.get(target);
      const columns = entry?.input.kind === "column"
        ? [entry.input.ordinal]
        : entry?.input.kind === "compose"
          ? entry.input.inputs.map((input: { ordinal: number }) => input.ordinal)
          : [];
      for (const column of columns) {
        if (reusedColumns.has(column)) sourceReuse = true;
        reusedColumns.add(column);
      }
    }
    if (!decoded.ok || !componentsMatch || !includedAreExecutionScoped || sourceReuse) {
      output.push({ code: "mapping-target-conflict", target: EXECUTION_COST_TOTAL_TARGET, message: "The execution-cost total requires an exact, exhaustive, nonoverlapping execution-component declaration." });
    }
    const totalEntry = entriesByTarget.get(EXECUTION_COST_TOTAL_TARGET);
    if (totalEntry?.input.kind === "constant" && total?.basis !== "user-confirmed") {
      output.push({ code: "mapping-target-conflict", target: EXECUTION_COST_TOTAL_TARGET, message: "A constant execution-cost total requires a user-confirmed basis." });
    }
    if (!expectedConfirmation(confirmations, EXECUTION_COST_TOTAL_CONFIRMATION_REF, {
      kind: "fee-semantics",
      target: EXECUTION_COST_TOTAL_TARGET,
      acceptedValue: executionCostTotalConfirmationValue(mappingDigest),
    })) {
      output.push({ code: "mapping-confirmation-required", target: EXECUTION_COST_TOTAL_TARGET, message: "The complete authoritative execution-cost total interpretation requires exact current confirmation." });
    }
  }
  return output.values;
}

export function validateSavedMappingDefinition(definition: SavedMappingDefinition, authenticatedUid: string): MappingSpecIssue[] {
  const structural = inspectBoundedJson(definition); if (structural) return [{ code: structural.code === "resource-limit" ? "mapping-resource-limit" : "mapping-runtime-invalid", message: structural.message }];
  const valid = typeof authenticatedUid === "string" && authenticatedUid.length > 0 && authenticatedUid.length <= PHASE_2_RUNTIME_LIMITS.scalarLength && !!definition && hasOnlyKeys(definition, ["version", "mappingId", "ownerUid", "revision", "structuralSchemaFingerprint", "specification"]) && definition.version === 1 && typeof definition.ownerUid === "string" && definition.ownerUid === authenticatedUid && typeof definition.mappingId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(definition.mappingId) && positiveSafeInteger(definition.revision) && typeof definition.structuralSchemaFingerprint === "string" && DIGEST_PATTERN.test(definition.structuralSchemaFingerprint) && isMappingSpecificationRuntimeValid(definition.specification) && definition.specification.origin.kind === "saved-mapping" && definition.specification.origin.mappingId === definition.mappingId && definition.specification.origin.mappingVersion === definition.revision && definition.specification.schemaFingerprint === definition.structuralSchemaFingerprint;
  return valid ? [] : [{ code: "mapping-schema-mismatch", message: "Saved mapping ownership, revision, identity, or schema binding is invalid." }];
}
export function validateProviderMappingPreset(preset: ProviderMappingPreset): MappingSpecIssue[] {
  const structural = inspectBoundedJson(preset); if (structural) return [{ code: structural.code === "resource-limit" ? "mapping-resource-limit" : "mapping-runtime-invalid", message: structural.message }];
  if (!hasOnlyKeys(preset, ["version", "presetId", "presetVersion", "structuralSchemaFingerprints", "specification"]) || typeof preset.presetId !== "string" || !positiveSafeInteger(preset.presetVersion) || !Array.isArray(preset.structuralSchemaFingerprints) || !isMappingSpecificationRuntimeValid(preset.specification)) return [{ code: "mapping-runtime-invalid", message: "Provider preset runtime shape is invalid." }];
  const fingerprints = preset.structuralSchemaFingerprints;
  const valid = preset.version === 1 && isProviderPresetId(preset.presetId) && fingerprints.length > 0 && fingerprints.length <= 32 && new Set(fingerprints).size === fingerprints.length && fingerprints.every((value) => typeof value === "string" && DIGEST_PATTERN.test(value)) && preset.specification.origin.kind === "provider-preset" && preset.specification.origin.presetId === preset.presetId && preset.specification.origin.presetVersion === preset.presetVersion && fingerprints.includes(preset.specification.schemaFingerprint);
  return valid ? [] : [{ code: "mapping-schema-mismatch", message: "Provider preset identity, version, or structural schema binding is invalid." }];
}
export function mappingSpecificationDigest(specification: GenericMappingSpecification): string {
  if (!isMappingSpecificationRuntimeValid(specification)) return digest({ invalid: "mapping-specification" });
  const entries = (Array.isArray(specification.entries) ? specification.entries : []).map((entry) => ({
    target: entry.target,
    input: entry.input?.kind === "constant"
      ? { kind: entry.input.kind, value: entry.input.value }
      : entry.input?.kind === "compose"
        ? { kind: entry.input.kind, operation: entry.input.operation, inputs: (Array.isArray(entry.input.inputs) ? entry.input.inputs : []).map((input: { ordinal?: unknown; header?: unknown }) => ({ ordinal: input?.ordinal, header: input?.header })), separator: entry.input.separator }
        : { ...entry.input },
    transforms: Array.isArray(entry.transforms) ? [...entry.transforms] : [],
    optional: entry.optional,
  })).sort((a, b) => a.target.localeCompare(b.target));
  const actionMappings = (Array.isArray(specification.action?.mappings) ? specification.action.mappings : []).map((item) => ({
    sourceValue: typeof item.sourceValue === "string" ? normalizeActionToken(item.sourceValue) : "",
    side: item.side,
    positionEffect: item.positionEffect,
  })).sort((a, b) => a.sourceValue.localeCompare(b.sourceValue));
  const externalIdentifiers = specification.externalIdentifiers
    ? Object.fromEntries(Object.entries(specification.externalIdentifiers).sort(([a], [b]) => a.localeCompare(b)).map(([kind, semantics]) => [kind, semantics ? { issuer: semantics.issuer, scope: semantics.scope } : semantics]))
    : undefined;
  const financialSemantics = specification.financialSemantics
    ? [...specification.financialSemantics].map((item) => item.target === EXECUTION_COST_TOTAL_TARGET
      ? {
          ...item,
          executionCostTotal: {
            version: item.executionCostTotal.version,
            includesComponentTargets: [...item.executionCostTotal.includesComponentTargets].sort(),
          },
        }
      : { ...item }).sort((a, b) => a.target.localeCompare(b.target))
    : undefined;
  return digest({
    version: specification.version,
    schemaFingerprint: specification.schemaFingerprint,
    entries,
    ignoredColumns: [...specification.ignoredColumns].sort((a, b) => a - b),
    ordering: specification.ordering,
    action: { mappings: actionMappings, quantitySign: specification.action.quantitySign, contradiction: specification.action.contradiction },
    time: { format: specification.time.format, timezone: specification.time.timezone.kind === "confirmed" ? { kind: "confirmed", value: specification.time.timezone.value } : { kind: "from-source" }, dstFold: specification.time.dstFold },
    currency: { source: specification.currency.source, value: specification.currency.value, allowMixed: specification.currency.allowMixed, fx: specification.currency.fx },
    feeSemantics: { sign: specification.feeSemantics.sign, includes: specification.feeSemantics.includes },
    externalIdentifiers,
    financialSemantics,
    ...(specification.moneyDenominations !== undefined ? { moneyDenominations: specification.moneyDenominations.map(binding => ({target: binding.target, column: {...binding.column}})) } : {}),
  });
}
export function resolveMappedAction(args: { rawAction: string; rawQuantity: string; specification: GenericMappingSpecification["action"] }): { ok: true; side: "buy" | "sell"; positionEffect: "unspecified" | "open" | "close"; quantity: string } | { ok: false; code: "mapping-invalid" | "action-unresolved" | "action-quantity-contradiction" | "quantity-invalid" } {
  const structural = inspectBoundedJson(args);
  if (structural || !hasOnlyKeys(args, ["rawAction", "rawQuantity", "specification"])) return { ok: false, code: "mapping-invalid" };
  const specification = args?.specification;
  if (!args || typeof args !== "object" || typeof args.rawAction !== "string" || typeof args.rawQuantity !== "string" || !specification || !hasOnlyKeys(specification as unknown as Record<string, unknown>, ["mappings", "quantitySign", "contradiction", "confirmationRef"]) || !Array.isArray(specification.mappings) || specification.mappings.length === 0 || specification.mappings.length > MAPPING_SPEC_LIMITS.actionMappings || !["unsigned", "signed-positive-buy", "signed-positive-sell"].includes(specification.quantitySign) || specification.contradiction !== "block" || specification.mappings.some((entry) => !entry || !hasOnlyKeys(entry as unknown as Record<string, unknown>, ["sourceValue", "side", "positionEffect"]) || typeof entry.sourceValue !== "string" || entry.sourceValue.length > PHASE_2_RUNTIME_LIMITS.scalarLength || !["buy", "sell"].includes(entry.side) || !["unspecified", "open", "close"].includes(entry.positionEffect))) return { ok: false, code: "mapping-invalid" };
  if (args.rawAction.length > PHASE_2_RUNTIME_LIMITS.scalarLength || args.rawQuantity.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return { ok: false, code: "quantity-invalid" };
  const action = args.specification.mappings.find((entry) => normalizeActionToken(entry.sourceValue) === normalizeActionToken(args.rawAction));
  if (!action) return { ok: false, code: "action-unresolved" };
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(args.rawQuantity.trim())) return { ok: false, code: "quantity-invalid" };
  const negative = args.rawQuantity.trim().startsWith("-");
  if (args.specification.quantitySign === "unsigned" && negative) return { ok: false, code: "action-quantity-contradiction" };
  if (args.specification.quantitySign === "signed-positive-buy" && ((negative && action.side !== "sell") || (!negative && action.side !== "buy"))) return { ok: false, code: "action-quantity-contradiction" };
  if (args.specification.quantitySign === "signed-positive-sell" && ((negative && action.side !== "buy") || (!negative && action.side !== "sell"))) return { ok: false, code: "action-quantity-contradiction" };
  return { ok: true, side: action.side, positionEffect: action.positionEffect, quantity: negative ? args.rawQuantity.trim().slice(1) : args.rawQuantity.trim() };
}
