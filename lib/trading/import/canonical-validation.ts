import { compareDecimal, decimalFromInt, parseDecimal } from "../decimal.ts";
import { isCurrency } from "../money.ts";
import { isMarket } from "../markets.ts";
import {
  CANONICAL_IMPORT_LIMITS,
  type CanonicalExecutionEvent,
  type CanonicalInstrument,
  type CanonicalSourceEventCandidate,
  type Evidence,
} from "./canonical.ts";
import { validateFinancialObservations, type FinancialObservation } from "./financial-observations.ts";
import { validateFinancialGroups, type CanonicalFinancialGroup, type FinancialAllocationProvenanceBinding, type FinancialGroupMemberContext, type FinancialGroupTradingDayPolicy } from "./financial-groups.ts";
import { isCanonicalTimestamp } from "./time-contract.ts";
import { BoundedDiagnostics, hasOnlyKeys, isPlainRecord, inspectBoundedJson, inspectBoundedMap, inspectBoundedSet, PHASE_2_RUNTIME_LIMITS } from "./contract-runtime.ts";
import type { MappingConfirmation } from "./provenance.ts";
import { isCanonicalImportOrigin } from "./origin-contract.ts";

export type ImportDiagnosticScope =
  | { kind: "file" }
  | { kind: "mapping"; target?: string }
  | { kind: "row"; eventRef: string; field?: string }
  | { kind: "capability"; capability: string };

export interface ImportDiagnostic {
  severity: "warning" | "blocking";
  category: "needs-input" | "insufficient-data" | "invalid-data" | "unsupported-capability" | "resource-limit";
  code: string;
  scope: ImportDiagnosticScope;
  message: string;
}

export type CanonicalValidationResult =
  | { status: "valid"; value: CanonicalExecutionEvent; diagnostics: ImportDiagnostic[] }
  | { status: "needs-input" | "insufficient" | "invalid" | "unsupported"; diagnostics: ImportDiagnostic[] };

const SYMBOL = /^[A-Z0-9._/-]{1,64}$/;
const REF = /^[A-Za-z0-9:_-]{1,160}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
// External namespaces have their own contract, independent of preset IDs.
const EXTERNAL_NAMESPACE = /^[A-Za-z0-9:._/-]{1,160}$/;

/** Called only after descriptor-safe structural inspection of the input. */
function evidenceShape(value: unknown): value is Evidence<unknown> {
  if (!isPlainRecord(value) || typeof value.state !== "string") return false;
  switch (value.state) {
    case "known": return hasOnlyKeys(value, ["state", "value"]) && Object.hasOwn(value, "value");
    case "missing": return hasOnlyKeys(value, ["state"]);
    case "unknown": return hasOnlyKeys(value, ["state", "reason"]) && (value.reason === undefined || (typeof value.reason === "string" && value.reason.length <= PHASE_2_RUNTIME_LIMITS.scalarLength));
    case "unresolved":
    case "malformed": return hasOnlyKeys(value, ["state", "reason"]) && typeof value.reason === "string" && value.reason.length > 0 && value.reason.length <= PHASE_2_RUNTIME_LIMITS.scalarLength;
    default: return false;
  }
}

function evidenceDiagnostic(
  value: Evidence<unknown>,
  eventRef: string,
  field: string,
): ImportDiagnostic | null {
  if (value.state === "known") return null;
  const category = value.state === "missing"
    ? "insufficient-data"
    : value.state === "malformed"
      ? "invalid-data"
      : "needs-input";
  return {
    severity: "blocking",
    category,
    code: `${field}-${value.state}`,
    scope: { kind: "row", eventRef, field },
    message: value.state === "missing"
      ? `${field} is missing.`
      : "reason" in value && value.reason
        ? value.reason
        : `${field} is unresolved.`,
  };
}

function validDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || year > 9999) return false;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function instrumentDiagnostics(instrument: CanonicalInstrument, eventRef: string): ImportDiagnostic[] {
  const issues: ImportDiagnostic[] = [];
  const invalid = (field: string, message: string) => issues.push({ severity: "blocking", category: "invalid-data", code: "instrument-invalid", scope: { kind: "row", eventRef, field }, message });
  const decimal = (value: string, field: string, positive = true) => {
    if (typeof value !== "string" || value.length > PHASE_2_RUNTIME_LIMITS.decimalLength) { invalid(field, `${field} is not a valid bounded decimal.`); return; }
    const parsed = parseDecimal(value);
    if (parsed === null || (positive && compareDecimal(parsed, decimalFromInt(0)) <= 0)) invalid(field, `${field} is not a valid positive decimal.`);
  };
  const currencyEvidence = (value: Evidence<string>, field: string) => {
    const evidence = evidenceDiagnostic(value, eventRef, field);
    if (evidence) issues.push(evidence);
    else if (value.state === "known" && (!isCurrency(value.value) || value.value !== value.value.toUpperCase())) invalid(field, `${field} must be an uppercase ISO currency.`);
  };
  const optionalEvidence = (value: Evidence<string>, field: string, validate: (known: string) => boolean, message: string) => {
    if (value.state === "malformed") invalid(field, value.reason);
    if (value.state === "known" && !validate(value.value)) invalid(field, message);
  };
  const stringEvidence = (value: unknown): value is Evidence<string> => {
    return evidenceShape(value) && (value.state !== "known" || (typeof value.value === "string" && value.value.length <= PHASE_2_RUNTIME_LIMITS.scalarLength));
  };
  if (!isMarket(instrument.market)) invalid("instrument.market", "Instrument market is invalid.");
  const allowedByMarket: Record<CanonicalInstrument["market"], readonly string[]> = {
    stocks: ["market", "symbol", "venue", "securityId", "settlementCurrency"],
    options: ["market", "symbol", "underlying", "expiry", "strike", "right", "multiplier", "settlementCurrency"],
    futures: ["market", "symbol", "root", "contractMonth", "tickSize", "tickValue", "settlementCurrency"],
    forex: ["market", "symbol", "base", "quote", "lotSize"],
    cfds: ["market", "symbol", "underlyingKind", "underlyingSymbol", "contractSize", "settlementCurrency"],
    crypto: ["market", "symbol", "base", "quote", "settlement", "pnlModel"],
  };
  if (isMarket(instrument.market) && !hasOnlyKeys(instrument as unknown as Record<string, unknown>, allowedByMarket[instrument.market])) invalid("instrument", "Instrument contains unsupported fields.");
  switch (instrument.market) {
    case "stocks":
      if (typeof instrument.symbol !== "string" || !stringEvidence(instrument.venue) || !stringEvidence(instrument.securityId) || !stringEvidence(instrument.settlementCurrency)) { invalid("instrument", "Stock instrument shape is invalid."); break; }
      if (!SYMBOL.test(instrument.symbol)) invalid("instrument.symbol", "Stock symbol is invalid.");
      optionalEvidence(instrument.venue, "instrument.venue", (value) => SYMBOL.test(value), "Stock venue is invalid.");
      optionalEvidence(instrument.securityId, "instrument.securityId", (value) => value.length > 0 && value.length <= 128, "Stock security identifier is invalid.");
      currencyEvidence(instrument.settlementCurrency, "instrument.settlementCurrency");
      break;
    case "options":
      if (typeof instrument.underlying !== "string" || typeof instrument.expiry !== "string" || typeof instrument.strike !== "string" || !["call", "put"].includes(instrument.right) || !stringEvidence(instrument.symbol) || !stringEvidence(instrument.multiplier) || !stringEvidence(instrument.settlementCurrency)) { invalid("instrument", "Option instrument shape is invalid."); break; }
      if (!SYMBOL.test(instrument.underlying)) invalid("instrument.underlying", "Option underlying is invalid.");
      if (!validDate(instrument.expiry)) invalid("instrument.expiry", "Option expiry is invalid.");
      decimal(instrument.strike, "instrument.strike");
      optionalEvidence(instrument.symbol, "instrument.symbol", (value) => SYMBOL.test(value), "Option display symbol is invalid.");
      optionalEvidence(instrument.multiplier, "instrument.multiplier", (value) => {
        if (value.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return false;
        const parsed = parseDecimal(value);
        return parsed !== null && compareDecimal(parsed, decimalFromInt(0)) > 0;
      }, "Option multiplier is invalid.");
      currencyEvidence(instrument.settlementCurrency, "instrument.settlementCurrency");
      break;
    case "futures":
      if (typeof instrument.root !== "string" || typeof instrument.contractMonth !== "string" || !stringEvidence(instrument.symbol) || !stringEvidence(instrument.tickSize) || !stringEvidence(instrument.tickValue) || !stringEvidence(instrument.settlementCurrency)) { invalid("instrument", "Futures instrument shape is invalid."); break; }
      if (!SYMBOL.test(instrument.root)) invalid("instrument.root", "Futures root is invalid.");
      if (!MONTH.test(instrument.contractMonth)) invalid("instrument.contractMonth", "Futures contract month is invalid.");
      optionalEvidence(instrument.symbol, "instrument.symbol", (value) => SYMBOL.test(value), "Futures display symbol is invalid.");
      for (const [field, value] of [["instrument.tickSize", instrument.tickSize], ["instrument.tickValue", instrument.tickValue]] as const) {
        optionalEvidence(value, field, (known) => {
          if (known.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return false;
          const parsed = parseDecimal(known);
          return parsed !== null && compareDecimal(parsed, decimalFromInt(0)) > 0;
        }, `${field} is invalid.`);
      }
      currencyEvidence(instrument.settlementCurrency, "instrument.settlementCurrency");
      break;
    case "forex":
      if (typeof instrument.base !== "string" || typeof instrument.quote !== "string" || !stringEvidence(instrument.symbol) || !stringEvidence(instrument.lotSize)) { invalid("instrument", "Forex instrument shape is invalid."); break; }
      if (!SYMBOL.test(instrument.base)) invalid("instrument.base", "Base instrument code is invalid.");
      if (!SYMBOL.test(instrument.quote)) invalid("instrument.quote", "Quote instrument code is invalid.");
      if (instrument.base === instrument.quote) invalid("instrument", "Base and quote instruments must differ.");
      optionalEvidence(instrument.symbol, "instrument.symbol", (value) => SYMBOL.test(value), "Forex display symbol is invalid.");
      optionalEvidence(instrument.lotSize, "instrument.lotSize", (value) => {
        if (value.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return false;
        const parsed = parseDecimal(value);
        return parsed !== null && compareDecimal(parsed, decimalFromInt(0)) > 0;
      }, "Forex lot size is invalid.");
      break;
    case "cfds":
      if (typeof instrument.underlyingKind !== "string" || typeof instrument.underlyingSymbol !== "string" || !stringEvidence(instrument.symbol) || !stringEvidence(instrument.contractSize) || !stringEvidence(instrument.settlementCurrency)) { invalid("instrument", "CFD instrument shape is invalid."); break; }
      if (!SYMBOL.test(instrument.underlyingSymbol)) invalid("instrument.underlyingSymbol", "CFD underlying is invalid.");
      optionalEvidence(instrument.symbol, "instrument.symbol", (value) => SYMBOL.test(value), "CFD display symbol is invalid.");
      optionalEvidence(instrument.contractSize, "instrument.contractSize", (value) => {
        if (value.length > PHASE_2_RUNTIME_LIMITS.decimalLength) return false;
        const parsed = parseDecimal(value);
        return parsed !== null && compareDecimal(parsed, decimalFromInt(0)) > 0;
      }, "CFD contract size is invalid.");
      currencyEvidence(instrument.settlementCurrency, "instrument.settlementCurrency");
      break;
    case "crypto":
      if (typeof instrument.base !== "string" || typeof instrument.quote !== "string" || !["spot", "perp"].includes(instrument.settlement) || !stringEvidence(instrument.symbol) || !instrument.pnlModel || typeof instrument.pnlModel !== "object" || !("state" in instrument.pnlModel)) { invalid("instrument", "Crypto instrument shape is invalid."); break; }
      if (!SYMBOL.test(instrument.base)) invalid("instrument.base", "Base asset code is invalid.");
      if (!SYMBOL.test(instrument.quote)) invalid("instrument.quote", "Quote asset code is invalid.");
      if (instrument.base === instrument.quote) invalid("instrument", "Base and quote assets must differ.");
      optionalEvidence(instrument.symbol, "instrument.symbol", (value) => SYMBOL.test(value), "Crypto display symbol is invalid.");
      if (!stringEvidence(instrument.pnlModel) || (instrument.pnlModel.state === "known" && instrument.pnlModel.value !== "linear")) invalid("instrument.pnlModel", "Crypto P&L model evidence is invalid.");
      else if (instrument.pnlModel.state === "malformed") invalid("instrument.pnlModel", instrument.pnlModel.reason);
      break;
  }
  return issues;
}

function terminalStatus(diagnostics: readonly ImportDiagnostic[]): Exclude<CanonicalValidationResult["status"], "valid"> {
  if (diagnostics.some((item) => item.category === "invalid-data" || item.category === "resource-limit")) return "invalid";
  if (diagnostics.some((item) => item.category === "insufficient-data")) return "insufficient";
  if (diagnostics.some((item) => item.category === "unsupported-capability")) return "unsupported";
  return "needs-input";
}

export function validateCanonicalExecutionCandidate(
  candidate: CanonicalSourceEventCandidate,
): CanonicalValidationResult {
  const structural = inspectBoundedJson(candidate);
  if (structural) return { status: "invalid", diagnostics: [{ severity: "blocking", category: structural.code === "resource-limit" ? "resource-limit" : "invalid-data", code: structural.code, scope: { kind: "file" }, message: structural.message }] };
  if (!isPlainRecord(candidate) || !isCanonicalImportOrigin(candidate.origin)) return { status: "invalid", diagnostics: [{ severity: "blocking", category: "invalid-data", code: "origin-invalid", scope: { kind: "file" }, message: "Canonical mapping origin is invalid." }] };
  if (!candidate || !hasOnlyKeys(candidate as unknown as Record<string, unknown>, ["version", "eventRef", "eventKind", "ordering", "timestamp", "instrument", "action", "quantity", "quantityUnit", "price", "externalIdentifiers", "financialObservationRefs", "provenanceRefs", "origin", "extensions"]) || candidate.version !== 1 || typeof candidate.eventRef !== "string" || candidate.eventKind !== "execution" || !candidate.ordering || !hasOnlyKeys(candidate.ordering as unknown as Record<string, unknown>, ["sequence", "sourceOrdinal"]) || !evidenceShape(candidate.timestamp) || !evidenceShape(candidate.instrument) || !evidenceShape(candidate.action) || !evidenceShape(candidate.quantity) || !evidenceShape(candidate.quantityUnit) || !evidenceShape(candidate.price) || !Array.isArray(candidate.externalIdentifiers) || !Array.isArray(candidate.financialObservationRefs) || !Array.isArray(candidate.provenanceRefs) ||
    (candidate.timestamp.state === "known" && (!candidate.timestamp.value || typeof candidate.timestamp.value !== "object")) ||
    (candidate.instrument.state === "known" && (!candidate.instrument.value || typeof candidate.instrument.value !== "object" || typeof candidate.instrument.value.market !== "string")) ||
    (candidate.action.state === "known" && (!candidate.action.value || typeof candidate.action.value !== "object")) ||
    (candidate.quantity.state === "known" && typeof candidate.quantity.value !== "string") ||
    (candidate.quantityUnit.state === "known" && typeof candidate.quantityUnit.value !== "string") ||
    (candidate.price.state === "known" && (!candidate.price.value || typeof candidate.price.value !== "object" || typeof candidate.price.value.value !== "string" || !evidenceShape(candidate.price.value.denomination)))) {
    return { status: "invalid", diagnostics: [{ severity: "blocking", category: "invalid-data", code: "canonical-runtime-invalid", scope: { kind: "file" }, message: "Canonical execution candidate has an invalid runtime shape." }] };
  }
  if (candidate.action.state === "known" && (!hasOnlyKeys(candidate.action.value as unknown as Record<string, unknown>, ["side", "positionEffect", "sourceValue"]) || (candidate.action.value.sourceValue !== undefined && (typeof candidate.action.value.sourceValue !== "string" || candidate.action.value.sourceValue.length > CANONICAL_IMPORT_LIMITS.textLength)))) return { status: "invalid", diagnostics: [{ severity: "blocking", category: "invalid-data", code: "canonical-runtime-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Canonical action contains unsupported or unbounded source evidence." }] };
  if (candidate.price.state === "known" && !hasOnlyKeys(candidate.price.value as unknown as Record<string, unknown>, ["value", "denomination"])) return { status: "invalid", diagnostics: [{ severity: "blocking", category: "invalid-data", code: "canonical-runtime-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Canonical price contains unsupported fields." }] };
  const diagnostics = new BoundedDiagnostics<ImportDiagnostic>({ severity: "blocking", category: "resource-limit", code: "diagnostic-limit", scope: { kind: "file" }, message: "Additional canonical diagnostics were suppressed after the bounded limit." });
  if (!REF.test(candidate.eventRef)) {
    diagnostics.push({ severity: "blocking", category: "invalid-data", code: "event-ref-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Event reference is invalid." });
  }
  if (!Number.isSafeInteger(candidate.ordering.sequence) || candidate.ordering.sequence < 0 || !Number.isSafeInteger(candidate.ordering.sourceOrdinal) || candidate.ordering.sourceOrdinal < 0) {
    diagnostics.push({ severity: "blocking", category: "invalid-data", code: "event-order-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Event ordering must use non-negative safe integers." });
  }
  for (const [field, evidence] of [
    ["timestamp", candidate.timestamp],
    ["instrument", candidate.instrument],
    ["action", candidate.action],
    ["quantity", candidate.quantity],
    ["quantityUnit", candidate.quantityUnit],
    ["price", candidate.price],
  ] as const) {
    const issue = evidenceDiagnostic(evidence, candidate.eventRef, field);
    if (issue) diagnostics.push(issue);
  }
  if (candidate.instrument.state === "known") diagnostics.pushAll(instrumentDiagnostics(candidate.instrument.value, candidate.eventRef));
  if (candidate.timestamp.state === "known" && !isCanonicalTimestamp(candidate.timestamp.value)) {
    diagnostics.push({ severity: "blocking", category: "invalid-data", code: "timestamp-inconsistent", scope: { kind: "row", eventRef: candidate.eventRef, field: "timestamp" }, message: "Canonical timestamp instant, precision, and source evidence are inconsistent." });
  }
  if (candidate.action.state === "known" && (!["buy", "sell"].includes(candidate.action.value.side) || !["unspecified", "open", "close"].includes(candidate.action.value.positionEffect))) {
    diagnostics.push({ severity: "blocking", category: "invalid-data", code: "action-invalid", scope: { kind: "row", eventRef: candidate.eventRef, field: "action" }, message: "Canonical action side or position effect is invalid." });
  }
  if (candidate.quantityUnit.state === "known" && !["shares", "contracts", "lots", "units", "base-units", "asset-units"].includes(candidate.quantityUnit.value)) {
    diagnostics.push({ severity: "blocking", category: "invalid-data", code: "quantity-unit-invalid", scope: { kind: "row", eventRef: candidate.eventRef, field: "quantityUnit" }, message: "Canonical quantity unit is invalid." });
  }
  if (candidate.quantity.state === "known") {
    const quantity = candidate.quantity.value.length <= PHASE_2_RUNTIME_LIMITS.decimalLength ? parseDecimal(candidate.quantity.value) : null;
    if (quantity === null || compareDecimal(quantity, decimalFromInt(0)) <= 0) {
      diagnostics.push({ severity: "blocking", category: "invalid-data", code: "quantity-invalid", scope: { kind: "row", eventRef: candidate.eventRef, field: "quantity" }, message: "Quantity must be a positive canonical decimal." });
    }
  }
  if (candidate.price.state === "known") {
    const price = candidate.price.value.value.length <= PHASE_2_RUNTIME_LIMITS.decimalLength ? parseDecimal(candidate.price.value.value) : null;
    if (price === null || compareDecimal(price, decimalFromInt(0)) < 0) {
      diagnostics.push({ severity: "blocking", category: "invalid-data", code: "price-invalid", scope: { kind: "row", eventRef: candidate.eventRef, field: "price" }, message: "Price must be a non-negative canonical decimal." });
    }
    const denomination = evidenceDiagnostic(candidate.price.value.denomination, candidate.eventRef, "price.denomination");
    if (denomination) diagnostics.push(denomination);
    else if (candidate.price.value.denomination.state === "known") {
      const value = candidate.price.value.denomination.value;
      const valid = !!value && typeof value === "object" && (value.kind === "currency"
        ? hasOnlyKeys(value as unknown as Record<string, unknown>, ["kind", "code"]) && typeof value.code === "string" && isCurrency(value.code) && value.code === value.code.toUpperCase()
        : value.kind === "asset" && hasOnlyKeys(value as unknown as Record<string, unknown>, ["kind", "symbol"]) && typeof value.symbol === "string" && SYMBOL.test(value.symbol) && value.symbol === value.symbol.toUpperCase());
      if (!valid) diagnostics.push({ severity: "blocking", category: "invalid-data", code: "price-denomination-invalid", scope: { kind: "row", eventRef: candidate.eventRef, field: "price.denomination" }, message: "Price denomination must be a canonical currency or asset code." });
    }
  }
  if (candidate.instrument.state === "known" && candidate.quantityUnit.state === "known") {
    const expected: Record<CanonicalInstrument["market"], string> = {
      stocks: "shares",
      options: "contracts",
      futures: "contracts",
      forex: "lots",
      cfds: "units",
      crypto: "asset-units",
    };
    if (candidate.quantityUnit.value !== expected[candidate.instrument.value.market]) {
      diagnostics.push({ severity: "blocking", category: "invalid-data", code: "quantity-unit-mismatch", scope: { kind: "row", eventRef: candidate.eventRef, field: "quantityUnit" }, message: "Quantity unit does not match the instrument market." });
    }
  }
  if (candidate.externalIdentifiers.length > CANONICAL_IMPORT_LIMITS.externalIdentifiersPerEvent || candidate.provenanceRefs.length > CANONICAL_IMPORT_LIMITS.provenancePerValue || candidate.financialObservationRefs.length > CANONICAL_IMPORT_LIMITS.observationsPerEvent) {
    diagnostics.push({ severity: "blocking", category: "resource-limit", code: "event-evidence-limit", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Event evidence exceeds its resource bound." });
  }
  const external = new Set<string>();
  for (const id of candidate.externalIdentifiers) {
    if (!hasOnlyKeys(id, ["kind", "value", "issuer", "scope"]) || typeof id.kind !== "string" || !["execution", "order", "source-event", "provider-account"].includes(id.kind) || typeof id.value !== "string" || typeof id.issuer !== "string" || (id.scope !== null && typeof id.scope !== "string") || !id.value || id.value.length > 512 || !EXTERNAL_NAMESPACE.test(id.issuer) || (id.scope !== null && !EXTERNAL_NAMESPACE.test(id.scope))) {
      diagnostics.push({ severity: "blocking", category: "invalid-data", code: "external-id-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "External identifiers require a bounded value and explicit issuer." });
      continue;
    }
    const key = `${id.kind}|${id.issuer}|${id.scope ?? ""}|${id.value}`;
    if (external.has(key)) {
      diagnostics.push({ severity: "blocking", category: "invalid-data", code: "external-id-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "External identifiers require a bounded value and explicit issuer." });
    }
    external.add(key);
  }
  if (new Set(candidate.financialObservationRefs).size !== candidate.financialObservationRefs.length || new Set(candidate.provenanceRefs).size !== candidate.provenanceRefs.length || candidate.financialObservationRefs.some((ref) => typeof ref !== "string" || !REF.test(ref)) || candidate.provenanceRefs.some((ref) => typeof ref !== "string" || !REF.test(ref))) {
    diagnostics.push({ severity: "blocking", category: "invalid-data", code: "event-evidence-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Event evidence references must be unique bounded identifiers." });
  }
  if (Object.hasOwn(candidate, "extensions")) {
    if (!isPlainRecord(candidate.extensions)) return { status: "invalid", diagnostics: [{ severity: "blocking", category: "invalid-data", code: "canonical-runtime-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Extensions must be a bounded record of scalar values." }] };
    const invalidValue = Object.values(candidate.extensions).some(
      (value) => value !== null && (!(["string", "number", "boolean"] as string[]).includes(typeof value) || (typeof value === "number" && !Number.isFinite(value)) || (typeof value === "string" && value.length > PHASE_2_RUNTIME_LIMITS.scalarLength)),
    );
    if (invalidValue || Object.keys(candidate.extensions).length > CANONICAL_IMPORT_LIMITS.extensionEntries) return { status: "invalid", diagnostics: [{ severity: "blocking", category: "resource-limit", code: "extension-limit", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Extension metadata contains invalid values or exceeds its bound." }] };
    const encodedBytes = Object.entries(candidate.extensions).reduce((sum, [key, value]) => sum + new TextEncoder().encode(key).byteLength + new TextEncoder().encode(String(value ?? "null")).byteLength + 8, 2);
    if (encodedBytes > CANONICAL_IMPORT_LIMITS.extensionBytes) {
      diagnostics.push({ severity: "blocking", category: "resource-limit", code: "extension-limit", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Provider extension metadata exceeds its bound." });
    }
  }
  if (diagnostics.values.some((item) => item.severity === "blocking")) return { status: terminalStatus(diagnostics.values), diagnostics: diagnostics.values };
  const timestamp = candidate.timestamp.state === "known" ? candidate.timestamp.value : null;
  const instrument = candidate.instrument.state === "known" ? candidate.instrument.value : null;
  const action = candidate.action.state === "known" ? candidate.action.value : null;
  const quantity = candidate.quantity.state === "known" ? candidate.quantity.value : null;
  const quantityUnit = candidate.quantityUnit.state === "known" ? candidate.quantityUnit.value : null;
  const price = candidate.price.state === "known" ? candidate.price.value : null;
  if (!timestamp || !instrument || !action || !quantity || !quantityUnit || !price) {
    throw new Error("Canonical validation reached an impossible unresolved state.");
  }
  return { status: "valid", diagnostics: diagnostics.values, value: { ...candidate, timestamp, instrument, action, quantity, quantityUnit, price } };
}

export function validateCanonicalExecutionSet(
  candidates: readonly CanonicalSourceEventCandidate[],
): { events: CanonicalExecutionEvent[]; diagnostics: ImportDiagnostic[] } {
  const structural = inspectBoundedJson(candidates);
  if (structural || !Array.isArray(candidates)) return { events: [], diagnostics: [{ severity: "blocking", category: structural?.code === "resource-limit" ? "resource-limit" : "invalid-data", code: structural?.code ?? "canonical-runtime-invalid", scope: { kind: "file" }, message: structural?.message ?? "Canonical execution set must be an array." }] };
  if (candidates.length > CANONICAL_IMPORT_LIMITS.events) {
    return { events: [], diagnostics: [{ severity: "blocking", category: "resource-limit", code: "event-limit", scope: { kind: "file" }, message: "Import contains too many canonical events." }] };
  }
  const events: CanonicalExecutionEvent[] = [];
  const diagnostics = new BoundedDiagnostics<ImportDiagnostic>({ severity: "blocking", category: "resource-limit", code: "diagnostic-limit", scope: { kind: "file" }, message: "Additional canonical diagnostics were suppressed after the bounded limit." });
  const refs = new Set<string>();
  const sequences = new Set<number>();
  for (const candidate of candidates) {
    const result = validateCanonicalExecutionCandidate(candidate);
    diagnostics.pushAll(result.diagnostics);
    if (!candidate || typeof candidate !== "object" || typeof candidate.eventRef !== "string" || !candidate.ordering) continue;
    if (refs.has(candidate.eventRef) || sequences.has(candidate.ordering.sequence)) {
      diagnostics.push({ severity: "blocking", category: "invalid-data", code: "event-order-conflict", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Event references and accepted sequence values must be unique." });
    }
    refs.add(candidate.eventRef);
    sequences.add(candidate.ordering.sequence);
    if (result.status === "valid") events.push(result.value);
  }
  return { events, diagnostics: diagnostics.values };
}

/** Revalidates normalized events at public projection boundaries. */
export function validateCanonicalExecutionEvent(event: CanonicalExecutionEvent): CanonicalValidationResult {
  const structural = inspectBoundedJson(event);
  if (structural || !event || typeof event !== "object") return { status: "invalid", diagnostics: [{ severity: "blocking", category: structural?.code === "resource-limit" ? "resource-limit" : "invalid-data", code: structural?.code ?? "canonical-runtime-invalid", scope: { kind: "file" }, message: structural?.message ?? "Canonical execution event has an invalid runtime shape." }] };
  return validateCanonicalExecutionCandidate({
    ...event,
    timestamp: { state: "known", value: event.timestamp },
    instrument: { state: "known", value: event.instrument },
    action: { state: "known", value: event.action },
    quantity: { state: "known", value: event.quantity },
    quantityUnit: { state: "known", value: event.quantityUnit },
    price: { state: "known", value: event.price },
  });
}

export function validateCanonicalImportContract(args: {
  candidates: readonly CanonicalSourceEventCandidate[];
  observations: readonly FinancialObservation[];
  financialGroups: readonly CanonicalFinancialGroup[];
  provenanceRefs: ReadonlySet<string>;
  allocationProvenanceBindings?: ReadonlyMap<string, FinancialAllocationProvenanceBinding>;
  accountScope: string;
  financialGroupMembers?: readonly FinancialGroupMemberContext[];
  validatedFinancialGroupTradeMembers?: ReadonlyMap<string, FinancialGroupMemberContext>;
  financialGroupTradingDayPolicy?: FinancialGroupTradingDayPolicy;
  allocationConfirmations?: ReadonlyMap<string, MappingConfirmation>;
  allocationConfirmationContext?: { schemaFingerprint: string; mappingDigest: string; mappingRevision: number };
}): { events: CanonicalExecutionEvent[]; diagnostics: ImportDiagnostic[] } {
  if (!hasOnlyKeys(args, ["candidates", "observations", "financialGroups", "provenanceRefs", "allocationProvenanceBindings", "accountScope", "financialGroupMembers", "validatedFinancialGroupTradeMembers", "financialGroupTradingDayPolicy", "allocationConfirmations", "allocationConfirmationContext"])) return { events: [], diagnostics: [{ severity: "blocking", category: "invalid-data", code: "canonical-runtime-invalid", scope: { kind: "file" }, message: "Canonical import arguments have an invalid runtime shape." }] };
  const structural = inspectBoundedJson({ candidates: args.candidates, observations: args.observations, financialGroups: args.financialGroups, financialGroupMembers: args.financialGroupMembers ?? [], financialGroupTradingDayPolicy: args.financialGroupTradingDayPolicy ?? null });
  if (structural) return { events: [], diagnostics: [{ severity: "blocking", category: structural.code === "resource-limit" ? "resource-limit" : "invalid-data", code: structural.code, scope: { kind: "file" }, message: structural.message }] };
  const indexIssue = inspectBoundedSet(args.provenanceRefs, CANONICAL_IMPORT_LIMITS.provenanceRecords)
    ?? (args.allocationProvenanceBindings === undefined ? null : inspectBoundedMap(args.allocationProvenanceBindings, CANONICAL_IMPORT_LIMITS.provenanceRecords))
    ?? (args.validatedFinancialGroupTradeMembers === undefined ? null : inspectBoundedMap(args.validatedFinancialGroupTradeMembers, CANONICAL_IMPORT_LIMITS.financialGroupMembers))
    ?? (args.allocationConfirmations === undefined ? null : inspectBoundedMap(args.allocationConfirmations, PHASE_2_RUNTIME_LIMITS.confirmations));
  if (!Array.isArray(args.candidates) || !Array.isArray(args.observations) || !Array.isArray(args.financialGroups) || (args.financialGroupMembers !== undefined && !Array.isArray(args.financialGroupMembers)) || indexIssue) return { events: [], diagnostics: [{ severity: "blocking", category: indexIssue?.code === "resource-limit" ? "resource-limit" : "invalid-data", code: indexIssue?.code ?? "canonical-runtime-invalid", scope: { kind: "file" }, message: indexIssue?.message ?? "Canonical import collections or authority indexes have an invalid runtime shape." }] };
  const execution = validateCanonicalExecutionSet(args.candidates);
  const diagnostics = new BoundedDiagnostics<ImportDiagnostic>({ severity: "blocking", category: "resource-limit", code: "diagnostic-limit", scope: { kind: "file" }, message: "Additional canonical import diagnostics were suppressed after the bounded limit." });
  diagnostics.pushAll(execution.diagnostics);
  const eventRefs = new Set(execution.events.map((event) => event.eventRef));
  const observations = new Map(args.observations.filter((observation) => observation && typeof observation === "object" && typeof observation.observationRef === "string").map((observation) => [observation.observationRef, observation]));
  for (const issue of validateFinancialObservations(args.observations)) {
    diagnostics.push({ severity: "blocking", category: issue.code === "resource-limit" ? "resource-limit" : "invalid-data", code: issue.code, scope: { kind: "file" }, message: issue.message });
  }
  for (const candidate of args.candidates) {
    if (!candidate || typeof candidate !== "object" || typeof candidate.eventRef !== "string" || !Array.isArray(candidate.financialObservationRefs) || !Array.isArray(candidate.provenanceRefs)) continue;
    for (const ref of candidate.financialObservationRefs) {
      const observation = observations.get(ref);
      if (!observation || !observation.scope || typeof observation.scope !== "object" || (observation.scope.kind === "execution" && observation.scope.eventRef !== candidate.eventRef)) {
        diagnostics.push({ severity: "blocking", category: "invalid-data", code: "financial-reference-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Event financial observation reference is missing or scoped to another execution." });
      }
    }
    for (const ref of candidate.provenanceRefs) {
      if (!args.provenanceRefs.has(ref)) {
        diagnostics.push({ severity: "blocking", category: "invalid-data", code: "provenance-reference-invalid", scope: { kind: "row", eventRef: candidate.eventRef }, message: "Event provenance reference does not exist." });
      }
    }
  }
  for (const observation of args.observations) {
    if (!observation || typeof observation !== "object" || !observation.scope || typeof observation.scope !== "object" || !Array.isArray(observation.provenanceRefs)) continue;
    if (observation.scope.kind === "execution" && !eventRefs.has(observation.scope.eventRef)) {
      diagnostics.push({ severity: "blocking", category: "invalid-data", code: "financial-scope-invalid", scope: { kind: "file" }, message: "Financial observation references a missing execution." });
    }
    if (observation.provenanceRefs.some((ref: string) => !args.provenanceRefs.has(ref))) {
      diagnostics.push({ severity: "blocking", category: "invalid-data", code: "provenance-reference-invalid", scope: { kind: "file" }, message: "Financial observation references missing provenance." });
    }
  }
  for (const issue of validateFinancialGroups({
    groups: args.financialGroups,
    observations: args.observations,
    members: args.financialGroupMembers ?? [],
    executionEvents: execution.events,
    validatedTradeMembers: args.validatedFinancialGroupTradeMembers,
    tradingDayPolicy: args.financialGroupTradingDayPolicy,
    accountScope: args.accountScope,
    provenanceRefs: args.provenanceRefs,
    provenanceBindings: args.allocationProvenanceBindings,
    confirmations: args.allocationConfirmations ?? new Map(),
    confirmationContext: args.allocationConfirmationContext,
  })) {
    diagnostics.push({ severity: "blocking", category: issue.code === "resource-limit" ? "resource-limit" : "invalid-data", code: issue.code, scope: { kind: "file" }, message: issue.message });
  }
  return { events: execution.events, diagnostics: diagnostics.values };
}
