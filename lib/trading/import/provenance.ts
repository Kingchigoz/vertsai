import { COMMISSION_DENOMINATION_TARGET, COMMISSION_DENOMINATION_CONFIRMATION_REF, moneyDenominationConfirmationValue } from "./mapping-spec.ts";
import { CANONICAL_IMPORT_LIMITS } from "./canonical.ts";
import { BoundedDiagnostics, hasOnlyKeys, inspectBoundedJson, inspectBoundedMap, inspectBoundedSet, nonNegativeSafeInteger, PHASE_2_RUNTIME_LIMITS, positiveSafeInteger } from "./contract-runtime.ts";
import { parseCanonicalInstant } from "./time-contract.ts";
import { isCurrency } from "../money.ts";
import { isMappedMoneyTarget, readMappedMoneyTag, actionSemanticsDigest, interpretMappedValue, isMappingSpecificationRuntimeValid, isValidExternalIdentifierNamespace, mappingSpecificationDigest, type GenericMappingSpecification, type MappingEntry } from "./mapping-spec.ts";
import { compareDecimal, parseDecimal } from "../decimal.ts";
import { digest } from "./event-identity.ts";
import { isProviderPresetId } from "./origin-contract.ts";
import {
  EXECUTION_COST_TOTAL_CONFIRMATION_REF,
  EXECUTION_COST_TOTAL_TARGET,
  executionCostTotalConfirmationValue,
} from "./execution-cost-contract.ts";

export interface SourceLocation { artifactDigest: string; sourceOrdinal: number; line: number | null; columns: readonly number[] }
export interface CanonicalValueProvenance {
  version: 1;
  provenanceRef: string;
  target: string;
  location: SourceLocation;
  sourceLexemes: readonly string[];
  normalizedValue: string | null;
  mapping: { digest: string; version: number };
  preset: { id: string; version: number } | null;
  confirmationRefs: readonly string[];
}
export type MappingConfirmationKind = "mapping" | "timezone" | "currency" | "action-semantics" | "fee-semantics" | "date-format" | "external-identifier" | "financial-allocation";
export interface MappingConfirmation {
  version: 1;
  confirmationRef: string;
  kind: MappingConfirmationKind;
  target: string;
  context: string | null;
  schemaFingerprint: string;
  mappingDigest: string;
  mappingRevision: number;
  acceptedValue: string;
  confirmedAt: string;
}
export interface ProvenanceIssue { code: "provenance-invalid" | "confirmation-invalid" | "reference-missing" | "resource-limit" | "diagnostic-limit"; ref: string; message: string }
export interface ConfirmationExpectation { kind: MappingConfirmationKind; target: string; context?: string | null; acceptedValue: string }

const REF = /^[A-Za-z0-9:_-]{1,160}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const CONFIRMATION_KINDS = new Set<MappingConfirmationKind>(["mapping", "timezone", "currency", "action-semantics", "fee-semantics", "date-format", "external-identifier", "financial-allocation"]);
const marker: ProvenanceIssue = { code: "diagnostic-limit", ref: "", message: "Additional provenance diagnostics were suppressed after the bounded limit." };

export function validateMappingConfirmations(args: {
  confirmations: readonly MappingConfirmation[];
  schemaFingerprint: string;
  mappingDigest: string;
  mappingRevision: number;
}): { byRef: ReadonlyMap<string, MappingConfirmation>; issues: ProvenanceIssue[] } {
  const output = new BoundedDiagnostics(marker);
  if (!hasOnlyKeys(args, ["confirmations", "schemaFingerprint", "mappingDigest", "mappingRevision"])) return { byRef: new Map(), issues: [{ code: "confirmation-invalid", ref: "", message: "Confirmation arguments have an invalid runtime shape." }] };
  const structural = inspectBoundedJson(args);
  if (structural) return { byRef: new Map(), issues: [{ code: structural.code === "resource-limit" ? "resource-limit" : "confirmation-invalid", ref: "", message: structural.message }] };
  if (!Array.isArray(args.confirmations) || typeof args.schemaFingerprint !== "string" || !DIGEST.test(args.schemaFingerprint) || typeof args.mappingDigest !== "string" || !DIGEST.test(args.mappingDigest) || !positiveSafeInteger(args.mappingRevision)) return { byRef: new Map(), issues: [{ code: "confirmation-invalid", ref: "", message: "Confirmation bindings are malformed." }] };
  if (args.confirmations.length > PHASE_2_RUNTIME_LIMITS.confirmations) return { byRef: new Map(), issues: [{ code: "resource-limit", ref: "", message: "Confirmation set exceeds its bound." }] };
  const byRef = new Map<string, MappingConfirmation>();
  for (const confirmation of args.confirmations) {
    const valid = confirmation?.version === 1 && hasOnlyKeys(confirmation as unknown as Record<string, unknown>, ["version", "confirmationRef", "kind", "target", "context", "schemaFingerprint", "mappingDigest", "mappingRevision", "acceptedValue", "confirmedAt"]) && typeof confirmation.confirmationRef === "string" && REF.test(confirmation.confirmationRef) && !byRef.has(confirmation.confirmationRef) && CONFIRMATION_KINDS.has(confirmation.kind) &&
      typeof confirmation.target === "string" && confirmation.target.length > 0 && confirmation.target.length <= 160 &&
      (confirmation.context === null || (typeof confirmation.context === "string" && confirmation.context.length <= PHASE_2_RUNTIME_LIMITS.scalarLength)) &&
      typeof confirmation.schemaFingerprint === "string" && confirmation.schemaFingerprint === args.schemaFingerprint && DIGEST.test(confirmation.schemaFingerprint) && typeof confirmation.mappingDigest === "string" && confirmation.mappingDigest === args.mappingDigest && DIGEST.test(confirmation.mappingDigest) &&
      confirmation.mappingRevision === args.mappingRevision && positiveSafeInteger(confirmation.mappingRevision) &&
      typeof confirmation.acceptedValue === "string" && confirmation.acceptedValue.length <= PHASE_2_RUNTIME_LIMITS.scalarLength && typeof confirmation.confirmedAt === "string" && parseCanonicalInstant(confirmation.confirmedAt) !== null;
    if (!valid) output.push({ code: "confirmation-invalid", ref: typeof confirmation?.confirmationRef === "string" ? confirmation.confirmationRef : "", message: "Confirmation is malformed, stale, or bound to another schema, mapping revision, target, or context." });
    else byRef.set(confirmation.confirmationRef, confirmation);
  }
  return { byRef, issues: output.values };
}

export function confirmationMatches(confirmation: MappingConfirmation | undefined, expected: { kind: MappingConfirmationKind; target: string; context?: string | null; acceptedValue: string }): boolean {
  return !inspectBoundedJson({ confirmation, expected })
    && hasOnlyKeys(expected, ["kind", "target", "context", "acceptedValue"])
    && typeof expected.kind === "string" && CONFIRMATION_KINDS.has(expected.kind) && typeof expected.target === "string" && expected.target.length > 0 && expected.target.length <= 160 && typeof expected.acceptedValue === "string" && expected.acceptedValue.length <= PHASE_2_RUNTIME_LIMITS.scalarLength && (expected.context === undefined || expected.context === null || (typeof expected.context === "string" && expected.context.length <= PHASE_2_RUNTIME_LIMITS.scalarLength))
    && !!confirmation && hasOnlyKeys(confirmation, ["version", "confirmationRef", "kind", "target", "context", "schemaFingerprint", "mappingDigest", "mappingRevision", "acceptedValue", "confirmedAt"])
    && confirmation.version === 1 && typeof confirmation.confirmationRef === "string" && REF.test(confirmation.confirmationRef) && typeof confirmation.kind === "string" && CONFIRMATION_KINDS.has(confirmation.kind) && typeof confirmation.target === "string" && confirmation.target.length > 0 && confirmation.target.length <= 160 && typeof confirmation.acceptedValue === "string" && confirmation.acceptedValue.length <= PHASE_2_RUNTIME_LIMITS.scalarLength && (confirmation.context === null || (typeof confirmation.context === "string" && confirmation.context.length <= PHASE_2_RUNTIME_LIMITS.scalarLength)) && typeof confirmation.schemaFingerprint === "string" && DIGEST.test(confirmation.schemaFingerprint) && typeof confirmation.mappingDigest === "string" && DIGEST.test(confirmation.mappingDigest) && positiveSafeInteger(confirmation.mappingRevision) && typeof confirmation.confirmedAt === "string" && parseCanonicalInstant(confirmation.confirmedAt) !== null
    && confirmation.kind === expected.kind && confirmation.target === expected.target && confirmation.context === (expected.context ?? null) && confirmation.acceptedValue === expected.acceptedValue;
}

function confirmationCanAuthorizeCanonicalTarget(confirmation: MappingConfirmation, canonicalTarget: string): boolean {
  if (canonicalTarget === COMMISSION_DENOMINATION_TARGET) return confirmation.kind === "currency" && confirmation.target === COMMISSION_DENOMINATION_TARGET;
  if (confirmation.kind === "mapping" && confirmation.target === canonicalTarget) return true;
  if (canonicalTarget === "timestamp" || canonicalTarget.startsWith("timestamp.")) return (confirmation.kind === "date-format" && confirmation.target === "timestamp") || (confirmation.kind === "timezone" && (confirmation.target === "timestamp.timezone" || confirmation.target === "timestamp.dstFold"));
  if (canonicalTarget === "currency" || canonicalTarget === "price.denomination" || canonicalTarget === "instrument.settlementCurrency") return confirmation.kind === "currency" && confirmation.target === "currency";
  if (canonicalTarget === "action") return confirmation.kind === "action-semantics" && confirmation.target === "action";
  if (canonicalTarget === EXECUTION_COST_TOTAL_TARGET) {
    return confirmation.kind === "fee-semantics"
      && (confirmation.target === "financial" || confirmation.target === EXECUTION_COST_TOTAL_TARGET);
  }
  if (canonicalTarget.startsWith("financial.")) return confirmation.kind === "fee-semantics" && confirmation.target === "financial";
  if (canonicalTarget.startsWith("external.")) return confirmation.kind === "external-identifier" && confirmation.target === canonicalTarget;
  return false;
}

function validConfirmationIndexes(args: {
  confirmationRefsByTarget: ReadonlyMap<string, ReadonlySet<string>>;
  confirmationExpectationsByTarget?: ReadonlyMap<string, readonly ConfirmationExpectation[]>;
}): boolean {
  for (const [target, refs] of Map.prototype.entries.call(args.confirmationRefsByTarget) as MapIterator<[unknown, unknown]>) {
    if (typeof target !== "string" || target.length > PHASE_2_RUNTIME_LIMITS.scalarLength || inspectBoundedSet(refs, PHASE_2_RUNTIME_LIMITS.confirmationRefsPerValue)) return false;
    for (const ref of Set.prototype.values.call(refs) as SetIterator<unknown>) if (typeof ref !== "string" || !REF.test(ref)) return false;
  }
  if (args.confirmationExpectationsByTarget) for (const [target, expectations] of Map.prototype.entries.call(args.confirmationExpectationsByTarget) as MapIterator<[unknown, unknown]>) {
    if (typeof target !== "string" || target.length > PHASE_2_RUNTIME_LIMITS.scalarLength || !Array.isArray(expectations) || expectations.length > PHASE_2_RUNTIME_LIMITS.confirmationRefsPerValue) return false;
    for (const expected of expectations) if (!expected || !hasOnlyKeys(expected, ["kind", "target", "context", "acceptedValue"]) || !["mapping", "timezone", "currency", "action-semantics", "fee-semantics", "date-format", "external-identifier", "financial-allocation"].includes(expected.kind) || typeof expected.target !== "string" || expected.target.length > PHASE_2_RUNTIME_LIMITS.scalarLength || (expected.context !== undefined && expected.context !== null && typeof expected.context !== "string") || typeof expected.acceptedValue !== "string" || expected.acceptedValue.length > PHASE_2_RUNTIME_LIMITS.scalarLength) return false;
  }
  return true;
}

function mappedValue(entry: MappingEntry, lexemes: readonly string[], specification: GenericMappingSpecification): string | null {
  const input = entry.input;
  if (input.kind === "unavailable") return null;
  const raw = input.kind === "constant" ? input.value : input.kind === "column" ? lexemes[0] : input.kind === "compose" ? lexemes.join(input.separator) : null;
  if (typeof raw !== "string") return null;
  return interpretMappedValue({ target: entry.target, rawValue: raw, transforms: entry.transforms, specification });
}

interface RequiredConfirmation extends ConfirmationExpectation { ref: string }
interface ConfirmationRequirements { required: RequiredConfirmation[]; missing: string[] }

function confirmationMatchesRequired(confirmation: MappingConfirmation | undefined, expected: RequiredConfirmation): boolean {
  return confirmationMatches(confirmation, expected.context === undefined
    ? { kind: expected.kind, target: expected.target, acceptedValue: expected.acceptedValue }
    : { kind: expected.kind, target: expected.target, context: expected.context, acceptedValue: expected.acceptedValue });
}

function requiredConfirmations(specification: GenericMappingSpecification, entry: MappingEntry | undefined, target: string, fileCurrency: boolean): ConfirmationRequirements {
  const required: RequiredConfirmation[] = [];
  const missing: string[] = [];
  if (entry?.input.kind === "constant") required.push({ ref: entry.input.confirmationRef, kind: "mapping", target: entry.target, acceptedValue: entry.input.value });
  if (target === "timestamp" || target === "timestamp.date" || target === "timestamp.time") {
    required.push({ ref: specification.time.formatConfirmationRef, kind: "date-format", target: "timestamp", acceptedValue: specification.time.format });
    if (specification.time.timezone.kind === "confirmed") required.push({ ref: specification.time.timezone.confirmationRef, kind: "timezone", target: "timestamp.timezone", acceptedValue: specification.time.timezone.value });
    if (specification.time.dstFold !== "require-per-value") {
      if (specification.time.dstFoldConfirmationRef) required.push({ ref: specification.time.dstFoldConfirmationRef, kind: "timezone", target: "timestamp.dstFold", acceptedValue: specification.time.dstFold });
      else missing.push("DST-fold semantics lack a confirmation reference");
    }
  }
  if (target === "action") required.push({ ref: specification.action.confirmationRef, kind: "action-semantics", target: "action", acceptedValue: actionSemanticsDigest(specification.action) });
  if (fileCurrency) {
    if (specification.currency.confirmationRef && specification.currency.value) required.push({ ref: specification.currency.confirmationRef, kind: "currency", target: "currency", acceptedValue: specification.currency.value });
    else missing.push("file-currency semantics are incomplete");
  }
  if (target === COMMISSION_DENOMINATION_TARGET) {
    const binding = specification.moneyDenominations?.[0];
    if (!binding) missing.push("commission denomination lacks its declared column binding");
    else required.push({ref: COMMISSION_DENOMINATION_CONFIRMATION_REF, kind: "currency", target: COMMISSION_DENOMINATION_TARGET, acceptedValue: moneyDenominationConfirmationValue(binding)});
  }
  if (target.startsWith("financial.") && target !== COMMISSION_DENOMINATION_TARGET) {
    if (specification.feeSemantics.confirmationRef) required.push({ ref: specification.feeSemantics.confirmationRef, kind: "fee-semantics", target: "financial", acceptedValue: digest({ sign: specification.feeSemantics.sign, includes: specification.feeSemantics.includes }) });
    else missing.push("financial fee semantics lack a confirmation reference");
    const matching = specification.financialSemantics?.filter((item) => item.target === target) ?? [];
    if (matching.length !== 1) missing.push("financial scope, authority, and completeness semantics are not declared exactly once");
    if (target === EXECUTION_COST_TOTAL_TARGET) {
      required.push({
        ref: EXECUTION_COST_TOTAL_CONFIRMATION_REF,
        kind: "fee-semantics",
        target: EXECUTION_COST_TOTAL_TARGET,
        acceptedValue: executionCostTotalConfirmationValue(mappingSpecificationDigest(specification)),
      });
    }
  }
  const externalKind = target === "external.executionId" ? "execution" : target === "external.orderId" ? "order" : target === "external.accountRef" ? "provider-account" : null;
  if (externalKind) {
    const semantics = specification.externalIdentifiers?.[externalKind];
    if (isValidExternalIdentifierNamespace(semantics)) required.push({ ref: semantics.confirmationRef, kind: "external-identifier", target, acceptedValue: digest({ issuer: semantics.issuer, scope: semantics.scope }) });
    else missing.push("external-identifier issuer and scope semantics are absent");
  }
  return { required, missing };
}

function isRuntimeProvenanceRecord(value: unknown): value is CanonicalValueProvenance {
  if (!value || !hasOnlyKeys(value, ["version", "provenanceRef", "target", "location", "sourceLexemes", "normalizedValue", "mapping", "preset", "confirmationRefs"])) return false;
  const record = value as Partial<CanonicalValueProvenance>;
  if (record.version !== 1 || typeof record.provenanceRef !== "string" || typeof record.target !== "string" || (record.normalizedValue !== null && typeof record.normalizedValue !== "string") || !Array.isArray(record.sourceLexemes) || !Array.isArray(record.confirmationRefs)) return false;
  const location = record.location;
  const mapping = record.mapping;
  const preset = record.preset;
  if (!location || !hasOnlyKeys(location, ["artifactDigest", "sourceOrdinal", "line", "columns"]) || typeof location.artifactDigest !== "string" || !Array.isArray(location.columns)) return false;
  if (!mapping || !hasOnlyKeys(mapping, ["digest", "version"]) || typeof mapping.digest !== "string") return false;
  if (preset !== null && (preset === undefined || !hasOnlyKeys(preset, ["id", "version"]) || typeof preset.id !== "string")) return false;
  return true;
}

export function validateProvenance(args: {
  provenance: readonly CanonicalValueProvenance[];
  confirmations: readonly MappingConfirmation[];
  artifactDigests: ReadonlySet<string>;
  schemaFingerprint: string;
  mappingDigest: string;
  mappingRevision: number;
  sourceColumnCount: number;
  /** The declarative interpretation whose semantic digest is recorded above. */
  mappingSpecification?: GenericMappingSpecification;
  expectedPreset: { id: string; version: number } | null;
  /** Exact semantic authorization required by each canonical target. */
  confirmationExpectationsByTarget?: ReadonlyMap<string, readonly ConfirmationExpectation[]>;
  /** Retained for source compatibility; membership alone never authorizes semantics. */
  confirmationRefsByTarget: ReadonlyMap<string, ReadonlySet<string>>;
}): ProvenanceIssue[] {
  const output = new BoundedDiagnostics(marker);
  if (!hasOnlyKeys(args, ["provenance", "confirmations", "artifactDigests", "schemaFingerprint", "mappingDigest", "mappingRevision", "mappingSpecification", "sourceColumnCount", "expectedPreset", "confirmationExpectationsByTarget", "confirmationRefsByTarget"])) return [{ code: "provenance-invalid", ref: "", message: "Provenance arguments have an invalid runtime shape." }];
  const structural = inspectBoundedJson({ provenance: args.provenance, confirmations: args.confirmations, mappingSpecification: args.mappingSpecification ?? null, expectedPreset: args.expectedPreset });
  if (structural) return [{ code: structural.code === "resource-limit" ? "resource-limit" : "provenance-invalid", ref: "", message: structural.message }];
  const indexIssue = inspectBoundedSet(args.artifactDigests, CANONICAL_IMPORT_LIMITS.provenanceRecords)
    ?? inspectBoundedMap(args.confirmationRefsByTarget, CANONICAL_IMPORT_LIMITS.provenanceRecords, PHASE_2_RUNTIME_LIMITS.confirmationRefsPerValue)
    ?? (args.confirmationExpectationsByTarget === undefined ? null : inspectBoundedMap(args.confirmationExpectationsByTarget, CANONICAL_IMPORT_LIMITS.provenanceRecords));
  if (!Array.isArray(args.provenance) || args.provenance.length > CANONICAL_IMPORT_LIMITS.provenanceRecords || !Array.isArray(args.confirmations) || !nonNegativeSafeInteger(args.sourceColumnCount) || indexIssue) return [{ code: "resource-limit", ref: "", message: indexIssue?.message ?? "Provenance set or source schema exceeds its bound." }];
  if (typeof args.schemaFingerprint !== "string" || !DIGEST.test(args.schemaFingerprint) || typeof args.mappingDigest !== "string" || !DIGEST.test(args.mappingDigest) || !positiveSafeInteger(args.mappingRevision) || (args.expectedPreset !== null && (!hasOnlyKeys(args.expectedPreset, ["id", "version"]) || !isProviderPresetId(args.expectedPreset.id) || !positiveSafeInteger(args.expectedPreset.version)))) return [{ code: "provenance-invalid", ref: "", message: "Provenance schema, mapping, revision, or preset binding is malformed." }];
  if (!validConfirmationIndexes(args)) return [{ code: "provenance-invalid", ref: "", message: "Confirmation indexes contain malformed targets, references, or semantic expectations." }];
  const specification = args.mappingSpecification;
  if (!isMappingSpecificationRuntimeValid(specification) || new Set(specification.entries.map((entry) => entry.target)).size !== specification.entries.length || specification.schemaFingerprint !== args.schemaFingerprint) return [{ code: "provenance-invalid", ref: "", message: "Provenance requires one unique, runtime-valid interpretation for every mapped canonical target." }];
  const authoritativeRevision = specification.origin.kind === "generic" ? 1 : specification.origin.kind === "saved-mapping" ? specification.origin.mappingVersion : specification.origin.presetVersion;
  const authoritativePreset = specification.origin.kind === "provider-preset" ? { id: specification.origin.presetId, version: specification.origin.presetVersion } : null;
  const presetBindingMatches = authoritativePreset === null
    ? args.expectedPreset === null
    : args.expectedPreset !== null && args.expectedPreset.id === authoritativePreset.id && args.expectedPreset.version === authoritativePreset.version;
  if (args.mappingRevision !== authoritativeRevision || !presetBindingMatches) return [{ code: "provenance-invalid", ref: "", message: "Provenance revision or provider preset does not match the mapping's authoritative origin." }];
  const specificationDigest = mappingSpecificationDigest(specification);
  if (specificationDigest === digest({ invalid: "mapping-specification" }) || specificationDigest !== args.mappingDigest) return [{ code: "provenance-invalid", ref: "", message: "Provenance mapping semantics do not match the current approved interpretation." }];
  const confirmationResult = validateMappingConfirmations({ confirmations: args.confirmations, schemaFingerprint: args.schemaFingerprint, mappingDigest: args.mappingDigest, mappingRevision: authoritativeRevision });
  output.pushAll(confirmationResult.issues);
  const refs = new Set<string>();
  for (const candidate of args.provenance as readonly unknown[]) {
    if (!isRuntimeProvenanceRecord(candidate)) {
      const ref = candidate && typeof candidate === "object" && typeof Object.getOwnPropertyDescriptor(candidate, "provenanceRef")?.value === "string" ? Object.getOwnPropertyDescriptor(candidate, "provenanceRef")!.value as string : "";
      output.push({ code: "provenance-invalid", ref, message: "Provenance record is malformed, stale, outside its source schema, or exceeds its bound." });
      continue;
    }
    const value = candidate;
    const columns: readonly unknown[] = value.location.columns;
    const lexemes: readonly unknown[] = value.sourceLexemes;
    const confirmationRefs: readonly unknown[] = value.confirmationRefs;
    const serializedLexemes = lexemes.reduce<number>((length, item) => length + (typeof item === "string" ? item.length : PHASE_2_RUNTIME_LIMITS.scalarLength + 1), 0);
    const valid = value.version === 1 && typeof value.provenanceRef === "string" && typeof value.target === "string" && value.target.length > 0 && value.target.length <= 160 && REF.test(value.provenanceRef) && !refs.has(value.provenanceRef) && DIGEST.test(value.location.artifactDigest) && args.artifactDigests.has(value.location.artifactDigest) &&
      nonNegativeSafeInteger(value.location.sourceOrdinal) && (value.location.line === null || positiveSafeInteger(value.location.line)) &&
      columns.length <= CANONICAL_IMPORT_LIMITS.provenancePerValue && columns.every((column: unknown) => nonNegativeSafeInteger(column) && column < args.sourceColumnCount) && new Set(columns).size === columns.length &&
      lexemes.length === columns.length && lexemes.every((lexeme: unknown) => typeof lexeme === "string" && lexeme.length <= PHASE_2_RUNTIME_LIMITS.scalarLength) && serializedLexemes <= PHASE_2_RUNTIME_LIMITS.scalarLength * CANONICAL_IMPORT_LIMITS.provenancePerValue &&
      (value.normalizedValue === null || (typeof value.normalizedValue === "string" && value.normalizedValue.length <= PHASE_2_RUNTIME_LIMITS.scalarLength)) &&
      value.mapping?.digest === args.mappingDigest && DIGEST.test(value.mapping.digest) && value.mapping.version === authoritativeRevision && positiveSafeInteger(value.mapping.version) &&
      ((value.preset === null && authoritativePreset === null) || (value.preset !== null && authoritativePreset !== null && value.preset.id === authoritativePreset.id && value.preset.version === authoritativePreset.version && isProviderPresetId(value.preset.id) && positiveSafeInteger(value.preset.version))) &&
      confirmationRefs.length <= PHASE_2_RUNTIME_LIMITS.confirmationRefsPerValue && confirmationRefs.every((ref) => typeof ref === "string") && new Set(confirmationRefs).size === confirmationRefs.length;
    if (!valid) {
      output.push({ code: "provenance-invalid", ref: typeof value?.provenanceRef === "string" ? value.provenanceRef : "", message: "Provenance record is malformed, stale, outside its source schema, or exceeds its bound." });
      continue;
    }
    const entry = valid ? specification.entries.find((item) => item.target === value.target) : undefined;
    const fileCurrency = valid && value.target === "currency" && specification.currency.source === "file";
    if(entry && isMappedMoneyTarget(entry.target) && entry.input.kind !== "unavailable") {
      const exact=entry.input.kind === "constant" ? entry.input.value : entry.input.kind === "compose" ? value.sourceLexemes.join(entry.input.separator) : value.sourceLexemes[0] ?? "";
      const tags=[...value.sourceLexemes,exact].map(readMappedMoneyTag);
      const currencies=new Set<string>();
      if(specification.currency.source === "file" && specification.currency.value)currencies.add(specification.currency.value);
      for(const record of args.provenance){if(isRuntimeProvenanceRecord(record) && record.location.sourceOrdinal === value.location.sourceOrdinal && ["currency","price.denomination","instrument.settlementCurrency"].includes(record.target) && record.normalizedValue !== null)currencies.add(record.normalizedValue);}
      for(const transform of entry.transforms)if(transform.kind === "canonical-money")currencies.add(transform.currency);
      /* A tick value from Vertsai's checked list is looked up by contract ("ES 0.25"), not read as an amount, and is always USD. */
      const listedTick=entry.transforms.some(transform=>transform.kind === "futures-tick-value");
      if(listedTick ? [...currencies].some(code=>code !== "USD") : tags.some(tag=>tag.kind === "malformed" || tag.kind === "explicit" && [...currencies].some(code=>code !== tag.currency)))output.push({code:"provenance-invalid",ref:value.provenanceRef,message:"Original mapped monetary denomination contradicts its bound currency interpretation or is malformed."});
    }
    const denominationBinding = value.target === COMMISSION_DENOMINATION_TARGET ? specification.moneyDenominations?.[0] : undefined;
    if (denominationBinding) {
      const code = typeof lexemes[0] === "string" ? lexemes[0].trim().toUpperCase() : null;
      const currencies = args.provenance.filter(record => record.location.sourceOrdinal === value.location.sourceOrdinal && ["currency", "price.denomination", "instrument.settlementCurrency"].includes(record.target)).map(record => record.normalizedValue).filter(currency => currency !== null);
      if (specification.currency.source === "file") currencies.push(specification.currency.value!);
      if (columns.length !== 1 || columns[0] !== denominationBinding.column.ordinal || lexemes.length !== 1 || !code || !/^[A-Z]{3}$/.test(code) || !isCurrency(code) || value.normalizedValue !== code || currencies.length === 0 || currencies.some(currency => currency !== code)) output.push({code: "provenance-invalid", ref: value.provenanceRef, message: "Commission currency does not follow its exact bound source column or contradicts current denomination."});
    }
    if (valid && !entry && !fileCurrency && !denominationBinding && !value.target.startsWith("financial-allocation:")) output.push({ code: "provenance-invalid", ref: value.provenanceRef, message: "Provenance target has no corresponding declarative mapping interpretation." });
    if (valid && (entry || fileCurrency)) {
      const expectedColumns = entry?.input.kind === "column" ? [entry.input.ordinal] : entry?.input.kind === "compose" ? entry.input.inputs.map((part: { ordinal: number }) => part.ordinal) : [];
      if (columns.length !== expectedColumns.length || columns.some((column, index) => column !== expectedColumns[index])) {
        output.push({ code: "provenance-invalid", ref: value.provenanceRef, message: "Provenance source columns do not match the declared mapping inputs." });
      } else if (entry?.input.kind === "unavailable" && value.normalizedValue !== null) {
        output.push({ code: "provenance-invalid", ref: value.provenanceRef, message: "Unavailable mapping evidence cannot produce a known canonical value." });
      } else if (entry && entry.input.kind !== "unavailable") {
        const expected = mappedValue(entry, lexemes as string[], specification);
        const decimalTarget = ["quantity", "price", "instrument.strike", "instrument.multiplier", "instrument.tickSize", "instrument.tickValue", "instrument.lotSize", "instrument.contractSize"].includes(entry.target) || entry.target.startsWith("financial.");
        const actualDecimal = decimalTarget && typeof value.normalizedValue === "string" && value.normalizedValue.length <= PHASE_2_RUNTIME_LIMITS.decimalLength ? parseDecimal(value.normalizedValue) : null;
        const expectedDecimal = decimalTarget && expected !== null ? parseDecimal(expected) : null;
        const optionalMissingFinancial = entry.optional && entry.target.startsWith("financial.") && value.normalizedValue === null && lexemes.every(lexeme=>typeof lexeme==="string" && lexeme.trim()==="");
        if (!optionalMissingFinancial && (entry.transforms.some(t=>t.kind === "canonical-money") && expected !== value.normalizedValue || expected === null || (decimalTarget ? !actualDecimal || !expectedDecimal || compareDecimal(actualDecimal, expectedDecimal) !== 0 : expected !== value.normalizedValue))) output.push({ code: "provenance-invalid", ref: value.provenanceRef, message: "Canonical value does not follow from the declared source lexeme and mapping interpretation." });
      } else if (fileCurrency && (value.normalizedValue !== specification.currency.value || lexemes.length !== 0)) {
        output.push({ code: "provenance-invalid", ref: value.provenanceRef, message: "File currency provenance must follow the confirmed file-level interpretation without fabricated row evidence." });
      }
    }
    if (valid && ["currency", "price.denomination", "instrument.settlementCurrency"].includes(value.target) && value.normalizedValue !== null) {
      const canonicalCurrency = value.normalizedValue.normalize("NFKC").trim().toUpperCase();
      const sourceCurrencies = lexemes.map((lexeme) => typeof lexeme === "string" ? lexeme.normalize("NFKC").trim().toUpperCase() : "").filter(Boolean);
      if (!isCurrency(canonicalCurrency) || value.normalizedValue !== canonicalCurrency || sourceCurrencies.some((currency) => !isCurrency(currency) || currency !== canonicalCurrency)) {
        output.push({ code: "provenance-invalid", ref: value.provenanceRef, message: "Explicit source currency contradicts the canonical currency; a generic confirmation cannot correct or convert source evidence." });
      } else if (specification.currency.source === "file" && specification.currency.value !== canonicalCurrency) {
        output.push({ code: "provenance-invalid", ref: value.provenanceRef, message: "Canonical currency contradicts the declarative file currency." });
      } else if (sourceCurrencies.length === 0 && !confirmationRefs.some((ref) => typeof ref === "string" && confirmationResult.byRef.get(ref)?.kind === "currency" && confirmationResult.byRef.get(ref)?.acceptedValue === canonicalCurrency)) {
        output.push({ code: "reference-missing", ref: value.provenanceRef, message: "Missing source currency requires an exact current currency confirmation." });
      }
    }
    refs.add(value.provenanceRef);
    const callerHasRestriction = args.confirmationRefsByTarget.has(value.target);
    const callerAllowedRefs = args.confirmationRefsByTarget.get(value.target) ?? new Set<string>();
    const callerExpectations = args.confirmationExpectationsByTarget?.get(value.target) ?? [];
    const requirements = requiredConfirmations(specification, entry, value.target, fileCurrency);
    for (const reason of requirements.missing) output.push({ code: "reference-missing", ref: value.provenanceRef, message: `Provenance cannot authorize ${value.target}: ${reason}.` });
    const derivedByRef = new Map(requirements.required.map((expectation) => [expectation.ref, expectation]));
    const mappingIndependentlyAuthorizesValue = requirements.missing.length === 0 && !!(entry || fileCurrency || denominationBinding) && entry?.input.kind !== "unavailable";
    for (const ref of confirmationRefs) {
      const confirmation = typeof ref === "string" ? confirmationResult.byRef.get(ref) : undefined;
      const derivedExpectation = typeof ref === "string" ? derivedByRef.get(ref) : undefined;
      const callerAllows = !callerHasRestriction || (typeof ref === "string" && callerAllowedRefs.has(ref));
      const callerRestrictionMatches = !!confirmation && callerExpectations.some((expectation) => confirmationMatches(confirmation, expectation));
      const semanticallyBound = !!confirmation && callerAllows && confirmationCanAuthorizeCanonicalTarget(confirmation, value.target) && ((!!derivedExpectation && confirmationMatchesRequired(confirmation, derivedExpectation)) || (mappingIndependentlyAuthorizesValue && callerRestrictionMatches));
      if (typeof ref !== "string" || !confirmation || !semanticallyBound) {
        output.push({ code: "reference-missing", ref: value.provenanceRef, message: `A supplied confirmation does not exist, is stale, or is not semantically bound to ${value.target}.` });
      }
    }
    for (const expectation of requirements.required) {
      const hasBoundConfirmation = confirmationRefs.some((ref) => {
        if (typeof ref !== "string") return false;
        const confirmation = confirmationResult.byRef.get(ref);
        const derivedExpectation = derivedByRef.get(ref);
        const callerAllows = !callerHasRestriction || callerAllowedRefs.has(ref);
        return !!confirmation && !!derivedExpectation && callerAllows && confirmationCanAuthorizeCanonicalTarget(confirmation, value.target) && confirmationMatchesRequired(confirmation, expectation);
      });
      if (!hasBoundConfirmation) {
        output.push({ code: "reference-missing", ref: value.provenanceRef, message: `Provenance is missing the required ${expectation.kind} confirmation for ${expectation.target}.` });
      }
    }
    for (const expectation of callerExpectations) {
      const hasRestrictiveMatch = confirmationRefs.some((ref) => {
        if (typeof ref !== "string" || (callerHasRestriction && !callerAllowedRefs.has(ref))) return false;
        const confirmation = confirmationResult.byRef.get(ref);
        const derivedExpectation = derivedByRef.get(ref);
        return !!confirmation && mappingIndependentlyAuthorizesValue && confirmationCanAuthorizeCanonicalTarget(confirmation, value.target) && confirmationMatches(confirmation, expectation) && (!derivedExpectation || confirmationMatchesRequired(confirmation, derivedExpectation));
      });
      if (!hasRestrictiveMatch) output.push({ code: "reference-missing", ref: value.provenanceRef, message: `Provenance does not satisfy the caller's additional ${expectation.kind} restriction for ${expectation.target}.` });
    }
  }
  return output.values;
}
