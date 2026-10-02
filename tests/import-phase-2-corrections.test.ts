import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { canonicalInstrumentIdentity, known, type CanonicalExecutionEvent, type CanonicalSourceEventCandidate } from "../lib/trading/import/canonical.ts";
import { validateCanonicalExecutionCandidate, validateCanonicalExecutionEvent, validateCanonicalExecutionSet, validateCanonicalImportContract } from "../lib/trading/import/canonical-validation.ts";
import { hasOnlyKeys, inspectBoundedJson, inspectBoundedMap, inspectBoundedSet, PHASE_2_RUNTIME_LIMITS } from "../lib/trading/import/contract-runtime.ts";
import { digest } from "../lib/trading/import/event-identity.ts";
import { financialAllocationDigest, financialGroupIdentity, validateFinancialGroups, type CanonicalFinancialGroup } from "../lib/trading/import/financial-groups.ts";
import { additiveFinancialObservations, resolveCompleteAuthoritativeObservation, validateFinancialObservations, type FinancialObservation } from "../lib/trading/import/financial-observations.ts";
import { bridgeCanonicalExecutionsToLegacy } from "../lib/trading/import/legacy-bridge.ts";
import { actionSemanticsDigest, applyMappingTransforms, interpretMappedValue, mappingSpecificationDigest, resolveMappedAction, resolveMappedTimestamp, validateMappingSpecification, validateProviderMappingPreset, validateSavedMappingDefinition, type GenericMappingSpecification } from "../lib/trading/import/mapping-spec.ts";
import { validateMappingConfirmations, validateProvenance, type MappingConfirmation } from "../lib/trading/import/provenance.ts";
import { CANONICAL_TIME_MAX, CANONICAL_TIME_MIN, isCanonicalTimestamp, resolveCanonicalTimestamp } from "../lib/trading/import/time-contract.ts";
import { isCanonicalImportOrigin, isProviderPresetId, isSavedMappingId } from "../lib/trading/import/origin-contract.ts";

const resolved = resolveCanonicalTimestamp({ kind: "offset", value: "2026-01-02T15:30:00Z" });
assert.ok(resolved.ok);
const timestamp = resolved.value;

describe("remaining canonical runtime and preset grammar contract", () => {
  const malformed = [null, 123, true, [], {}, Object.create(null), undefined];
  function rejectedCandidate(candidate: CanonicalSourceEventCandidate) {
    const result = validateCanonicalExecutionCandidate(candidate);
    assert.equal(result.status, "invalid");
    assert.ok(result.diagnostics.some((issue) => issue.severity === "blocking"));
    const collection = validateCanonicalExecutionSet([candidate]);
    assert.equal(collection.events.length, 0);
    assert.ok(collection.diagnostics.some((issue) => issue.severity === "blocking"));
    assert.ok(collection.diagnostics.length <= 257);
    const aggregate = validateCanonicalImportContract({ candidates: [candidate], observations: [financial()], financialGroups: [], provenanceRefs: new Set(), accountScope: "account:1" });
    assert.ok(aggregate.diagnostics.some((issue) => issue.severity === "blocking"));
    assert.equal(aggregate.events.length, 0);
  }
  function rejectedEvent(value: CanonicalExecutionEvent) {
    assert.equal(validateCanonicalExecutionEvent(value).status, "invalid");
    const bridge = bridgeCanonicalExecutionsToLegacy({ events: [value], observations: [financial()], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.equal(bridge.ok, false);
    assert.ok(!("executions" in bridge));
  }
  function rejectBoth(mutate: (value: Record<string, unknown>) => void) {
    const candidate = event();
    const normalized = canonicalEvent();
    mutate(candidate as unknown as Record<string, unknown>);
    mutate(normalized as unknown as Record<string, unknown>);
    assert.doesNotThrow(() => rejectedCandidate(candidate));
    assert.doesNotThrow(() => rejectedEvent(normalized));
  }

  it("rejects malformed origins at candidate, event, collection, aggregate and bridge boundaries", () => {
    for (const bad of malformed) {
      rejectBoth((v) => { v.origin = { kind: "provider-preset", presetId: bad, presetVersion: 1 }; });
      rejectBoth((v) => { v.origin = { kind: "saved-mapping", mappingId: bad, mappingVersion: 1 }; });
      rejectBoth((v) => { v.origin = bad; });
    }
    for (const origin of [{ kind: "unknown" }, { kind: "generic", extra: true }, { kind: "provider-preset", presetId: "valid", presetVersion: 0 }, { kind: "saved-mapping", mappingId: "valid", mappingVersion: 1.1 }]) rejectBoth((v) => { v.origin = origin; });
  });

  it("decodes every evidence discriminant without coercion", () => {
    for (const field of ["timestamp", "instrument", "action", "quantity", "quantityUnit", "price"] as const) {
      for (const state of [...malformed, "not-a-state"]) {
        const candidate = event();
        candidate[field] = { state } as never;
        assert.doesNotThrow(() => rejectedCandidate(candidate));
      }
    }
    for (const state of malformed) {
      rejectedCandidate(event({ price: known({ value: "100", denomination: { state } as never }) }));
      const instrument = canonicalEvent().instrument;
      if (instrument.market !== "stocks") throw Error("test stock expected");
      rejectBoth((v) => { v.instrument = "state" in (v.instrument as object) ? known({ ...instrument, venue: { state } }) : { ...instrument, venue: { state } }; });
    }
  });

  it("rejects malformed external identifiers before key construction and extensions before sizing", () => {
    for (const bad of malformed) {
      for (const field of ["kind", "issuer", "value", "scope"]) {
        if (field === "scope" && bad === null) continue;
        rejectBoth((v) => { v.externalIdentifiers = [{ kind: "execution", issuer: "broker", scope: null, value: "fill-1", [field]: bad }]; });
      }
      rejectBoth((v) => { v.externalIdentifiers = [bad]; });
      if (bad === null || typeof bad !== "object" || Array.isArray(bad)) rejectBoth((v) => { v.extensions = bad; });
    }
    for (const bad of [[], {}, Object.create(null), { nested: Object.create(null) }]) rejectBoth((v) => { v.extensions = { some: bad }; });
    for (const bad of ["", " ", "invalid@namespace", "x".repeat(161)]) {
      for (const field of ["issuer", "scope"]) rejectBoth((v) => { v.externalIdentifiers = [{ kind: "execution", issuer: "broker", scope: null, value: "fill-1", [field]: bad }]; });
    }
    rejectBoth((v) => { v.externalIdentifiers = [{ kind: "execution", issuer: "broker", scope: null, value: "fill-1", forbidden: 1 }]; });
  });

  it("never executes outer or nested accessors", () => {
    let getters = 0;
    const accessor = () => ({ enumerable: true, get() { getters++; throw Error("must not execute"); } });
    rejectBoth((v) => { Object.defineProperty(v, "origin", accessor()); });
    rejectBoth((v) => { v.origin = Object.defineProperty({ kind: "provider-preset", presetVersion: 1 }, "presetId", accessor()); });
    rejectBoth((v) => { v.extensions = Object.defineProperty({}, "secret", accessor()); });
    rejectBoth((v) => { v.externalIdentifiers = [Object.defineProperty({ kind: "execution", scope: null, value: "e1" }, "issuer", accessor())]; });
    const candidate = event();
    candidate.quantity = Object.defineProperty({}, "state", accessor()) as never;
    rejectedCandidate(candidate);
    assert.equal(getters, 0);
  });

  it("preserves independent valid records, uniqueness, financial evidence and valid origins", () => {
    const invalid = event({ eventRef: "event:bad", ordering: { sequence: 1, sourceOrdinal: 1 }, origin: { kind: "provider-preset", presetId: 123 as never, presetVersion: 1 } });
    const collection = validateCanonicalExecutionSet([event(), invalid]);
    assert.deepEqual(collection.events.map((v) => v.eventRef), ["event:1"]);
    assert.ok(collection.diagnostics.some((v) => v.severity === "blocking"));
    for (const duplicate of [event(), event({ eventRef: "event:2" })]) {
      assert.ok(validateCanonicalExecutionSet([event(), duplicate]).diagnostics.some((v) => v.code === "event-order-conflict"));
    }
    for (const origin of [{ kind: "generic" }, { kind: "saved-mapping", mappingId: "saved-one", mappingVersion: 2 }, { kind: "provider-preset", presetId: "provider.one", presetVersion: 3 }] as const) {
      const candidate = event({ origin, extensions: Object.assign(Object.create(null), { text: "value", number: 1, flag: false, absent: null }) });
      const validated = validateCanonicalExecutionCandidate(candidate);
      assert.equal(validated.status, "valid");
      if (validated.status !== "valid") throw Error("valid control expected");
      assert.equal(bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [financial()], financialGroups: [], context: { accountCurrency: "USD" } }).ok, true);
    }
  });

  function presetContext(id: string) {
    const mapping = spec(); mapping.origin = { kind: "provider-preset", presetId: id, presetVersion: 3 };
    const preset = { version: 1 as const, presetId: id, presetVersion: 3, structuralSchemaFingerprints: [mapping.schemaFingerprint], specification: mapping };
    const mappingDigest = mappingSpecificationDigest(mapping);
    const provenance = { version: 1 as const, provenanceRef: "p:price", target: "price", location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [4] }, sourceLexemes: ["100"], normalizedValue: "100", mapping: { digest: mappingDigest, version: 3 }, preset: { id, version: 3 }, confirmationRefs: [] };
    const args = { provenance: [provenance], confirmations: [] as MappingConfirmation[], artifactDigests: new Set(["e".repeat(64)]), schemaFingerprint: mapping.schemaFingerprint, mappingDigest, mappingRevision: 3, mappingSpecification: mapping, sourceColumnCount: 5, expectedPreset: { id, version: 3 }, confirmationRefsByTarget: new Map<string, Set<string>>() };
    return { mapping, preset, args };
  }
  it("accepts the one preset grammar through definition, mapping, provenance and canonical origin", () => {
    for (const id of ["provider.one", "provider/one", "provider:one", "provider_one", "provider-one", "p".repeat(160)]) {
      const { mapping, preset, args } = presetContext(id);
      assert.equal(isProviderPresetId(id), true);
      assert.deepEqual(validateProviderMappingPreset(preset), []);
      assert.deepEqual(validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: confirmations(mapping).map((v) => ({ ...v, mappingRevision: 3 })) }), []);
      assert.deepEqual(validateProvenance(args), []);
      assert.equal(validateCanonicalExecutionCandidate(event({ origin: mapping.origin })).status, "valid");
      assert.equal(mappingSpecificationDigest(mapping), mappingSpecificationDigest(spec()));
    }
  });
  it("rejects invalid preset IDs consistently while retaining narrower reference contracts", () => {
    for (const bad of [...malformed, "", " ", " provider", "provider ", "provider@one", "p".repeat(161)]) {
      assert.equal(isProviderPresetId(bad), false);
      const { mapping, preset, args } = presetContext(bad as never);
      assert.ok(validateProviderMappingPreset(preset).length);
      assert.ok(validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: [] }).length);
      assert.ok(validateProvenance(args).length);
      assert.notEqual(validateCanonicalExecutionCandidate(event({ origin: mapping.origin })).status, "valid");
    }
    assert.equal(isSavedMappingId("provider.one"), false);
    assert.equal(isCanonicalImportOrigin({ kind: "generic", presetId: "valid" }), false);
    assert.equal(validateCanonicalExecutionCandidate(event({ eventRef: "event.one" })).status, "invalid");
    const c = confirmations(spec())[0];
    assert.ok(validateMappingConfirmations({ confirmations: [{ ...c, confirmationRef: "c.one" }], schemaFingerprint: c.schemaFingerprint, mappingDigest: c.mappingDigest, mappingRevision: 1 }).issues.length);
  });
  it("preserves exact current origin authority after sharing the preset grammar", () => {
    const { args } = presetContext("provider.one");
    assert.deepEqual(validateProvenance(args), []);
    for (const preset of [null, { id: "wrong.one", version: 3 }, { id: "provider.one", version: 2 }]) {
      assert.ok(validateProvenance({ ...args, expectedPreset: preset, provenance: [{ ...args.provenance[0], preset }] }).length);
    }
    assert.ok(validateProvenance({ ...args, provenance: [{ ...args.provenance[0], preset: null }] }).length);
    assert.ok(validateProvenance({ ...args, mappingRevision: 2, provenance: [{ ...args.provenance[0], mapping: { digest: args.mappingDigest, version: 2 } }] }).length);
  });

  it("rejects accessor-backed preset IDs consistently without reading them", () => {
    let reads = 0;
    const descriptor = { enumerable: true, get() { reads++; throw Error("must not read preset ID"); } };
    const { mapping, preset, args } = presetContext("provider.one");
    Object.defineProperty(preset, "presetId", descriptor);
    assert.ok(validateProviderMappingPreset(preset).length);
    Object.defineProperty(mapping.origin, "presetId", descriptor);
    assert.equal(isCanonicalImportOrigin(mapping.origin), false);
    assert.ok(validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: [] }).length);
    const clean = presetContext("provider.one");
    Object.defineProperty(clean.args.expectedPreset, "id", descriptor);
    assert.ok(validateProvenance(clean.args).length);
    Object.defineProperty(args.provenance[0].preset, "id", descriptor);
    assert.ok(validateProvenance({ ...args, mappingSpecification: spec() }).length);
    assert.equal(reads, 0);
  });
});

function event(overrides: Partial<CanonicalSourceEventCandidate> = {}): CanonicalSourceEventCandidate {
  return {
    version: 1, eventRef: "event:1", eventKind: "execution", ordering: { sequence: 0, sourceOrdinal: 0 }, timestamp: known(timestamp),
    instrument: known({ market: "stocks", symbol: "AAPL", venue: { state: "missing" }, securityId: { state: "missing" }, settlementCurrency: known("USD") }),
    action: known({ side: "buy", positionEffect: "unspecified" }), quantity: known("1"), quantityUnit: known("shares"),
    price: known({ value: "100", denomination: known({ kind: "currency", code: "USD" }) }), externalIdentifiers: [], financialObservationRefs: ["fee"], provenanceRefs: [], origin: { kind: "generic" }, ...overrides,
  };
}
function canonicalEvent(overrides: Partial<CanonicalSourceEventCandidate> = {}): CanonicalExecutionEvent {
  const result = validateCanonicalExecutionCandidate(event(overrides));
  assert.equal(result.status, "valid");
  if (result.status !== "valid") throw new Error("test canonical event is invalid");
  return result.value;
}
function financial(overrides: Partial<FinancialObservation> = {}): FinancialObservation {
  return { version: 1, observationRef: "fee", factRef: "fee-total", relationship: "total", metric: "total-execution-cost", scope: { kind: "execution", eventRef: "event:1" }, amount: known({ value: "1", denomination: { kind: "currency", code: "USD" } }), basis: "source-reported", authority: "authoritative", completeness: "complete", includesObservationRefs: [], provenanceRefs: [], ...overrides };
}
function spec(): GenericMappingSpecification {
  return {
    version: 1, schemaFingerprint: "a".repeat(64), origin: { kind: "generic" },
    entries: [
      { target: "timestamp", input: { kind: "column", ordinal: 0, header: "Time" }, transforms: [{ kind: "trim" }], optional: false },
      { target: "instrument.market", input: { kind: "constant", value: "stocks", confirmationRef: "c:market" }, transforms: [], optional: false },
      { target: "instrument.symbol", input: { kind: "column", ordinal: 1, header: "Symbol" }, transforms: [{ kind: "uppercase" }], optional: false },
      { target: "action", input: { kind: "column", ordinal: 2, header: "Action" }, transforms: [{ kind: "trim" }], optional: false },
      { target: "quantity", input: { kind: "column", ordinal: 3, header: "Qty" }, transforms: [{ kind: "canonical-decimal", decimalSeparator: ".", groupingSeparator: "," }], optional: false },
      { target: "price", input: { kind: "column", ordinal: 4, header: "Price" }, transforms: [{ kind: "canonical-decimal", decimalSeparator: ".", groupingSeparator: "," }], optional: false },
      { target: "quantityUnit", input: { kind: "constant", value: "shares", confirmationRef: "c:unit" }, transforms: [], optional: false },
    ], ignoredColumns: [], ordering: { sourceOrdinal: "row-order", equalTimestamp: "preserve-source-order" },
    action: { mappings: [{ sourceValue: "B", side: "buy", positionEffect: "unspecified" }, { sourceValue: "S", side: "sell", positionEffect: "unspecified" }], quantitySign: "unsigned", contradiction: "block", confirmationRef: "c:action" },
    time: { format: "yyyy-MM-dd HH:mm:ss", formatConfirmationRef: "c:date", timezone: { kind: "confirmed", value: "UTC", confirmationRef: "c:tz" }, dstFold: "require-per-value" },
    currency: { source: "file", value: "USD", confirmationRef: "c:currency", allowMixed: false, fx: "none" },
    feeSemantics: { sign: "cost-positive", includes: "total-execution-cost", confirmationRef: "c:fee" },
  };
}
function confirmations(mapping: GenericMappingSpecification): MappingConfirmation[] {
  const common = { version: 1 as const, schemaFingerprint: mapping.schemaFingerprint, mappingDigest: mappingSpecificationDigest(mapping), mappingRevision: 1, context: null, confirmedAt: "2026-01-01T00:00:00Z" };
  return [
    { ...common, confirmationRef: "c:action", kind: "action-semantics", target: "action", acceptedValue: actionSemanticsDigest(mapping.action) },
    { ...common, confirmationRef: "c:date", kind: "date-format", target: "timestamp", acceptedValue: mapping.time.format },
    { ...common, confirmationRef: "c:tz", kind: "timezone", target: "timestamp.timezone", acceptedValue: "UTC" },
    { ...common, confirmationRef: "c:currency", kind: "currency", target: "currency", acceptedValue: "USD" },
    { ...common, confirmationRef: "c:fee", kind: "fee-semantics", target: "financial", acceptedValue: digest({ sign: mapping.feeSemantics.sign, includes: mapping.feeSemantics.includes }) },
    { ...common, confirmationRef: "c:market", kind: "mapping", target: "instrument.market", acceptedValue: "stocks" },
    { ...common, confirmationRef: "c:unit", kind: "mapping", target: "quantityUnit", acceptedValue: "shares" },
  ];
}

describe("Phase 2 correction: bounded runtime validation", () => {
  it("blocks invalid runtime discriminants and non-JSON numeric values", () => {
    const badAction = structuredClone(event()) as unknown as { action: { state: string; value: { side: string; positionEffect: string } } };
    badAction.action.value.side = "hold";
    assert.equal(validateCanonicalExecutionCandidate(badAction as CanonicalSourceEventCandidate).status, "invalid");
    const badExtension = event({ extensions: { confidence: Number.NaN } });
    assert.equal(validateCanonicalExecutionCandidate(badExtension).status, "invalid");
    const badNestedEvidence = event({ instrument: known({ market: "stocks", symbol: "AAPL", venue: { state: "surprise" } as never, securityId: { state: "missing" }, settlementCurrency: known("USD") }) });
    assert.equal(validateCanonicalExecutionCandidate(badNestedEvidence).status, "invalid");
    const numericSourceAction = event({ action: known({ side: "buy", positionEffect: "unspecified", sourceValue: 42 as never }) });
    assert.equal(validateCanonicalExecutionCandidate(numericSourceAction).status, "invalid");
  });

  it("handles a 10,000-observation chain iteratively and fails at the depth bound", () => {
    const observations = Array.from({ length: 10_000 }, (_, index) => financial({ observationRef: `o:${index}`, includesObservationRefs: index + 1 < 10_000 ? [`o:${index + 1}`] : [] }));
    const issues = validateFinancialObservations(observations);
    assert.ok(issues.some((issue) => issue.code === "resource-limit"));
    assert.ok(!issues.some((issue) => /stack/i.test(issue.message)));
  });
});

describe("Astra Phase 2 re-audit reproductions", () => {
  it("uses native collection contents, rejects custom properties and prototypes, and bounds aggregate traversal", () => {
    const atCap = new Map(Array.from({ length: PHASE_2_RUNTIME_LIMITS.confirmations }, (_, index) => [`c:${index}`, index]));
    assert.equal(inspectBoundedMap(atCap, PHASE_2_RUNTIME_LIMITS.confirmations), null);
    const masked = new Map([...atCap, ["extra", 1]]);
    Object.defineProperty(masked, "size", { value: 0 });
    assert.equal(inspectBoundedMap(masked, PHASE_2_RUNTIME_LIMITS.confirmations)?.code, "resource-limit");
    assert.ok(validateFinancialGroups({ groups: [], observations: [], members: [], accountScope: "a:1", provenanceRefs: new Set(), confirmations: masked as never }).some((issue) => issue.code === "resource-limit"));
    const set = new Set(["a", "b"]);
    Object.defineProperty(set, "size", { value: 0 });
    assert.equal(inspectBoundedSet(set, 1)?.code, "resource-limit");
    assert.equal(inspectBoundedSet(new Set(["a"]), 1), null);
    assert.equal(inspectBoundedSet(new Set(["a", "b"]), 1)?.code, "resource-limit");
    assert.equal(inspectBoundedMap(new Map(), -1)?.code, "runtime-shape-invalid");
    assert.equal(inspectBoundedSet(new Set(), Number.NaN)?.code, "runtime-shape-invalid");
    let getters = 0; const accessorMap = new Map([["a", 1]]);
    Object.defineProperty(accessorMap, "size", { get: () => { getters += 1; throw new Error("getter ran"); } });
    assert.equal(inspectBoundedMap(accessorMap, 2)?.code, "runtime-shape-invalid");
    assert.equal(getters, 0);
    let iterators = 0; const iteratorMap = new Map([["a", 1]]);
    Object.defineProperty(iteratorMap, Symbol.iterator, { value: () => { iterators += 1; throw new Error("iterator ran"); } });
    assert.equal(inspectBoundedMap(iteratorMap, 2)?.code, "runtime-shape-invalid");
    assert.equal(iterators, 0);
    const iteratorSet = new Set(["a"]);
    Object.defineProperty(iteratorSet, Symbol.iterator, { value: () => { iterators += 1; throw new Error("iterator ran"); } });
    assert.equal(inspectBoundedSet(iteratorSet, 2)?.code, "runtime-shape-invalid");
    assert.equal(iterators, 0);
    assert.equal(inspectBoundedMap(Object.create(Map.prototype), 1)?.code, "runtime-shape-invalid");
    assert.equal(inspectBoundedSet(Object.create(Set.prototype), 1)?.code, "runtime-shape-invalid");
    assert.equal(hasOnlyKeys(Object.assign({ a: 1 }, { [Symbol("hidden")]: 1 }), ["a"]), false);
    const sharedSet = new Set(Array.from({ length: 1_024 }, (_, index) => index));
    const nested = new Map(Array.from({ length: 257 }, (_, index) => [`n:${index}`, sharedSet]));
    assert.equal(inspectBoundedMap(nested, 257, 1_024)?.code, "resource-limit");
  });

  it("returns invalid results for malformed public helpers without executing accessors", () => {
    assert.equal(financialAllocationDigest({ attribution: { state: "allocated", allocations: [] } } as never, []), "");
    assert.equal(financialAllocationDigest({ attribution: { state: "allocated", allocations: [] } } as never, [null] as never, { members: [], executionEvents: [], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 } }), "");
    assert.doesNotThrow(() => assert.ok(validateFinancialGroups({ groups: [], observations: [], members: [], accountScope: "a:1", provenanceRefs: new Set(), confirmations: Object.create(Map.prototype) as never }).length > 0));
    assert.equal(mappingSpecificationDigest({ ...spec(), action: { ...spec().action, mappings: [null] } } as never), digest({ invalid: "mapping-specification" }));
    assert.equal(actionSemanticsDigest({ ...spec().action, mappings: [null] } as never), digest({ invalid: "action-semantics" }));
    assert.equal(bridgeCanonicalExecutionsToLegacy({ events: null as never, observations: [], financialGroups: [], context: { accountCurrency: "USD" } }).ok, false);
    const malformedTimestamp = { ...canonicalEvent(), timestamp: { ...timestamp, epochNanoseconds: "invalid" } } as unknown as CanonicalExecutionEvent;
    assert.doesNotThrow(() => assert.equal(validateCanonicalExecutionEvent(malformedTimestamp).status, "invalid"));
    assert.doesNotThrow(() => assert.equal(bridgeCanonicalExecutionsToLegacy({ events: [malformedTimestamp], observations: [financial()], financialGroups: [], context: { accountCurrency: "USD" } }).ok, false));
    assert.doesNotThrow(() => assert.ok(validateFinancialGroups({ groups: [], observations: [], members: [{ kind: "execution", ref: "event:1", accountScope: "a:1", timestamp: malformedTimestamp.timestamp, tradingDay: "2026-01-02" }], executionEvents: [malformedTimestamp], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 }, accountScope: "a:1", provenanceRefs: new Set(), confirmations: new Map() }).length > 0));
  });

  it("blocks impossible confirmed split timestamps and enforces format literals", () => {
    const base = spec();
    base.entries = base.entries.filter((entry) => entry.target !== "timestamp").concat([
      { target: "timestamp.date", input: { kind: "constant", value: "not-a-date", confirmationRef: "c:split-date" }, transforms: [], optional: false },
      { target: "timestamp.time", input: { kind: "constant", value: "not-a-time", confirmationRef: "c:split-time" }, transforms: [], optional: false },
    ]);
    const approved = confirmations(base);
    const common = { version: 1 as const, schemaFingerprint: base.schemaFingerprint, mappingDigest: mappingSpecificationDigest(base), mappingRevision: 1, context: null, confirmedAt: "2026-01-01T00:00:00Z" };
    approved.push({ ...common, confirmationRef: "c:split-date", kind: "mapping", target: "timestamp.date", acceptedValue: "not-a-date" }, { ...common, confirmationRef: "c:split-time", kind: "mapping", target: "timestamp.time", acceptedValue: "not-a-time" });
    const check = (mapping: GenericMappingSpecification, decisions: MappingConfirmation[]) => validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: decisions });
    assert.ok(check(base, approved).some((issue) => issue.code === "mapping-transform-invalid" && issue.target?.startsWith("timestamp")));
    for (const [date, time] of [["2026-02-30", "12:00:00"], ["2026-01-02", "25:00:00"], ["2026-01-02", "12:00:00 PM"]]) {
      const mapping = structuredClone(base);
      mapping.entries = mapping.entries.map((entry) => entry.target === "timestamp.date" && entry.input.kind === "constant" ? { ...entry, input: { ...entry.input, value: date } } : entry.target === "timestamp.time" && entry.input.kind === "constant" ? { ...entry, input: { ...entry.input, value: time } } : entry);
      const decisions = confirmations(mapping);
      const binding = { ...common, mappingDigest: mappingSpecificationDigest(mapping) };
      decisions.push({ ...binding, confirmationRef: "c:split-date", kind: "mapping", target: "timestamp.date", acceptedValue: date }, { ...binding, confirmationRef: "c:split-time", kind: "mapping", target: "timestamp.time", acceptedValue: time });
      assert.ok(check(mapping, decisions).some((issue) => issue.code === "mapping-transform-invalid" && issue.target?.startsWith("timestamp")));
    }
    const validSplit = structuredClone(base);
    validSplit.entries = validSplit.entries.map((entry) => entry.target === "timestamp.date" && entry.input.kind === "constant" ? { ...entry, input: { ...entry.input, value: "2026-01-02" } } : entry.target === "timestamp.time" && entry.input.kind === "constant" ? { ...entry, input: { ...entry.input, value: "12:00:00" } } : entry);
    const validSplitDecisions = confirmations(validSplit);
    const splitBinding = { ...common, mappingDigest: mappingSpecificationDigest(validSplit) };
    validSplitDecisions.push({ ...splitBinding, confirmationRef: "c:split-date", kind: "mapping", target: "timestamp.date", acceptedValue: "2026-01-02" }, { ...splitBinding, confirmationRef: "c:split-time", kind: "mapping", target: "timestamp.time", acceptedValue: "12:00:00" });
    assert.ok(!check(validSplit, validSplitDecisions).some((issue) => issue.code === "mapping-transform-invalid" && issue.target?.startsWith("timestamp")));
    const dotted = spec(); dotted.time.format = "yyyy.MM.dd HH:mm:ss";
    dotted.entries = dotted.entries.map((entry) => entry.target === "timestamp" ? { ...entry, input: { kind: "constant", value: "2026x01x02 12:00:00", confirmationRef: "c:dotted" } } : entry);
    const dottedDecisions = confirmations(dotted);
    dottedDecisions.push({ ...common, mappingDigest: mappingSpecificationDigest(dotted), confirmationRef: "c:dotted", kind: "mapping", target: "timestamp", acceptedValue: "2026x01x02 12:00:00" });
    assert.ok(check(dotted, dottedDecisions).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "timestamp"));
    const valid = structuredClone(dotted); valid.entries = valid.entries.map((entry) => entry.target === "timestamp" ? { ...entry, input: { kind: "constant", value: "2026.01.02 12:00:00", confirmationRef: "c:dotted" } } : entry);
    const validDecisions = confirmations(valid);
    validDecisions.push({ ...common, mappingDigest: mappingSpecificationDigest(valid), confirmationRef: "c:dotted", kind: "mapping", target: "timestamp", acceptedValue: "2026.01.02 12:00:00" });
    assert.ok(!check(valid, validDecisions).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "timestamp"));
  });

  it("rejects EUR source to USD canonical output even with a valid matching USD confirmation", () => {
    const mapping = spec();
    mapping.currency = { source: "row", allowMixed: false, fx: "none" };
    mapping.entries = [...mapping.entries, { target: "currency", input: { kind: "column", ordinal: 5, header: "Currency" }, transforms: [], optional: false }];
    const mappingDigest = mappingSpecificationDigest(mapping); const artifactDigest = "b".repeat(64);
    const currency = confirmations(mapping).find((item) => item.kind === "currency")!;
    const provenance = { version: 1 as const, provenanceRef: "p:eur", target: "currency", location: { artifactDigest, sourceOrdinal: 0, line: 1, columns: [5] }, sourceLexemes: ["EUR"], normalizedValue: "USD", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [currency.confirmationRef] };
    const common = { provenance: [provenance], confirmations: [currency], artifactDigests: new Set([artifactDigest]), schemaFingerprint: mapping.schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: mapping, sourceColumnCount: 6, expectedPreset: null, confirmationRefsByTarget: new Map([["currency", new Set([currency.confirmationRef])]]), confirmationExpectationsByTarget: new Map([["currency", [{ kind: "currency" as const, target: "currency", acceptedValue: "USD" }]]]) };
    assert.ok(validateProvenance(common).some((issue) => issue.code === "provenance-invalid"));
    assert.ok(validateProvenance({ ...common, provenance: [{ ...provenance, confirmationRefs: [] }], confirmations: [], confirmationRefsByTarget: new Map(), confirmationExpectationsByTarget: new Map() }).some((issue) => issue.code === "provenance-invalid"));
    assert.deepEqual(validateProvenance({ ...common, provenance: [{ ...provenance, sourceLexemes: ["ｕｓｄ"] }] }), []);
    assert.ok(validateProvenance({ ...common, provenance: [{ ...provenance, sourceLexemes: [""] }] }).some((issue) => issue.code === "provenance-invalid"));
    assert.ok(validateProvenance({ ...common, provenance: [{ ...provenance, sourceLexemes: [""], confirmationRefs: [] }], confirmations: [], confirmationRefsByTarget: new Map(), confirmationExpectationsByTarget: new Map() }).some((issue) => issue.code === "reference-missing"));
    assert.ok(validateProvenance({ ...common, mappingSpecification: { ...mapping, currency: { ...mapping.currency, source: "file", value: "EUR" } } }).some((issue) => issue.code === "provenance-invalid"));
  });

  it("keeps authoritative component facts when an advisory total names an alias", () => {
    const charge = financial({ observationRef: "charge:main", factRef: "charge:one", relationship: "charge", metric: "commission" });
    const alias = financial({ observationRef: "charge:alias", factRef: "charge:one", relationship: "charge", metric: "commission", authority: "advisory" });
    const total = financial({ observationRef: "total:advisory", factRef: "total:one", authority: "advisory", includesObservationRefs: [alias.observationRef] });
    for (const order of [[charge, alias, total], [total, alias, charge], [alias, charge, total]]) {
      const resolved = additiveFinancialObservations(order);
      assert.equal(resolved.ok, true);
      if (resolved.ok) assert.deepEqual(resolved.observations.map((item) => item.observationRef), [charge.observationRef]);
    }
    const authoritativeTotal = { ...total, authority: "authoritative" as const };
    const resolved = additiveFinancialObservations([alias, authoritativeTotal, charge]);
    assert.equal(resolved.ok, true);
    if (resolved.ok) assert.deepEqual(resolved.observations.map((item) => item.observationRef), [authoritativeTotal.observationRef]);
    const inner = financial({ observationRef: "nested:inner", factRef: "nested:inner", relationship: "total", metric: "reported-net-pnl", includesObservationRefs: [alias.observationRef] });
    const outer = financial({ observationRef: "nested:outer", factRef: "nested:outer", relationship: "total", metric: "reported-net-pnl", includesObservationRefs: [inner.observationRef] });
    for (const order of [[charge, alias, inner, outer], [outer, inner, alias, charge]]) {
      const nested = additiveFinancialObservations(order);
      assert.equal(nested.ok, true);
      if (nested.ok) assert.deepEqual(nested.observations.map((item) => item.observationRef), [outer.observationRef]);
    }
    const overlapping = financial({ observationRef: "nested:sibling", factRef: "nested:sibling", relationship: "total", metric: "reported-net-pnl", includesObservationRefs: [charge.observationRef] });
    assert.equal(additiveFinancialObservations([charge, alias, inner, outer, overlapping]).ok, false);
  });

  it("invalidates allocation authority when a middle resolved member changes without changing group extent", () => {
    const at = (clock: string) => {
      const result = resolveCanonicalTimestamp({ kind: "offset", value: `2026-01-02T${clock}Z` });
      assert.ok(result.ok); if (!result.ok) throw new Error("timestamp fixture invalid"); return result.value;
    };
    const times = [at("10:00:00"), at("12:00:00"), at("14:00:00")];
    const events = times.map((time, index) => canonicalEvent({ eventRef: `event:${index + 1}`, ordering: { sequence: index, sourceOrdinal: index }, timestamp: known(time) }));
    const members = events.map((item) => ({ kind: "execution" as const, ref: item.eventRef, accountScope: "a:1", timestamp: item.timestamp, tradingDay: "2026-01-02" }));
    const observation = financial({ observationRef: "group:middle:pnl", factRef: "middle:pnl", relationship: "measurement", metric: "reported-net-pnl", scope: { kind: "financial-group", groupRef: "group:middle" } });
    const draft: Omit<CanonicalFinancialGroup, "identityDigest"> = { version: 1, groupRef: "group:middle", accountScope: "a:1", relationship: "provider-reporting-group", memberEventRefs: events.map((item) => item.eventRef), memberTradeRefs: [], observationRefs: [observation.observationRef], membership: "complete", temporalExtent: { firstInstant: times[0]!.instant, lastInstant: times[2]!.instant }, tradingDays: ["2026-01-02"], accountingDay: { state: "known", value: "2026-01-02" }, attribution: { state: "allocated", authority: { basis: "source-reported", allocationDigest: "", provenanceRefs: ["p:allocation"] }, allocations: [{ observationRef: observation.observationRef, target: { kind: "execution", eventRef: "event:2" }, tradingDay: "2026-01-02", amount: "1" }] } };
    const policy = { timezone: "UTC", dayBoundaryMinutes: 0 };
    const group = { ...draft, identityDigest: financialGroupIdentity(draft) } as CanonicalFinancialGroup;
    if (group.attribution.state !== "allocated" || group.attribution.authority.basis !== "source-reported") assert.fail("allocated fixture expected");
    const originalDigest = financialAllocationDigest(group, [observation], { members, executionEvents: events, tradingDayPolicy: policy });
    assert.match(originalDigest, /^[a-f0-9]{64}$/);
    assert.equal(financialAllocationDigest(group, [observation], { members: [...members].reverse(), executionEvents: [...events].reverse(), tradingDayPolicy: policy }), originalDigest);
    group.attribution.authority.allocationDigest = originalDigest;
    const base = { groups: [group], observations: [observation], members, executionEvents: events, tradingDayPolicy: policy, accountScope: "a:1", provenanceRefs: new Set(["p:allocation"]), provenanceBindings: new Map([["p:allocation", { target: "financial-allocation:group:middle", normalizedValue: originalDigest }]]), confirmations: new Map<string, MappingConfirmation>() };
    assert.deepEqual(validateFinancialGroups(base), []);
    const changedTime = at("13:00:00");
    const changedEvents = [...events]; changedEvents[1] = canonicalEvent({ eventRef: "event:2", ordering: { sequence: 1, sourceOrdinal: 1 }, timestamp: known(changedTime) });
    const changedMembers = [...members]; changedMembers[1] = { ...members[1]!, timestamp: changedTime };
    const changed = { ...base, members: changedMembers, executionEvents: changedEvents };
    const changedDigest = financialAllocationDigest(group, [observation], { members: changedMembers, executionEvents: changedEvents, tradingDayPolicy: policy });
    assert.notEqual(changedDigest, originalDigest);
    assert.ok(validateFinancialGroups(changed).some((issue) => issue.code === "allocation-authority-missing"));
    const reauthorized = structuredClone(group);
    if (reauthorized.attribution.state !== "allocated" || reauthorized.attribution.authority.basis !== "source-reported") assert.fail("allocated fixture expected");
    reauthorized.attribution.authority.allocationDigest = changedDigest;
    assert.deepEqual(validateFinancialGroups({ ...changed, groups: [reauthorized], provenanceBindings: new Map([["p:allocation", { target: "financial-allocation:group:middle", normalizedValue: changedDigest }]]) }), []);
    assert.ok(validateFinancialGroups({ ...base, tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 900 } }).some((issue) => issue.code === "allocation-authority-missing"));
    const changedIdentityEvents = [...events]; changedIdentityEvents[1] = canonicalEvent({ eventRef: "event:2", ordering: { sequence: 1, sourceOrdinal: 1 }, price: known({ value: "101", denomination: known({ kind: "currency", code: "USD" }) }) });
    assert.ok(validateFinancialGroups({ ...base, executionEvents: changedIdentityEvents }).some((issue) => issue.code === "allocation-authority-missing"));
    const withTrade = structuredClone(group);
    withTrade.memberTradeRefs = ["trade:1"];
    withTrade.identityDigest = financialGroupIdentity(withTrade);
    if (withTrade.attribution.state !== "allocated" || withTrade.attribution.authority.basis !== "source-reported") assert.fail("allocated fixture expected");
    const trade = { kind: "reconstructed-trade" as const, ref: "trade:1", accountScope: "a:1", timestamp: times[1]!, tradingDay: "2026-01-02" };
    const tradeContext = { members: [...members, trade], executionEvents: events, validatedTradeMembers: new Map([[trade.ref, trade]]), tradingDayPolicy: policy };
    const tradeDigest = financialAllocationDigest(withTrade, [observation], tradeContext);
    assert.match(tradeDigest, /^[a-f0-9]{64}$/);
    withTrade.attribution.authority.allocationDigest = tradeDigest;
    const tradeBase = { ...base, groups: [withTrade], members: tradeContext.members, validatedTradeMembers: tradeContext.validatedTradeMembers, provenanceBindings: new Map([["p:allocation", { target: "financial-allocation:group:middle", normalizedValue: tradeDigest }]]) };
    assert.deepEqual(validateFinancialGroups(tradeBase), []);
    const movedTrade = { ...trade, timestamp: changedTime };
    assert.ok(validateFinancialGroups({ ...tradeBase, members: [...members, movedTrade], validatedTradeMembers: new Map([[trade.ref, movedTrade]]) }).some((issue) => issue.code === "allocation-authority-missing"));
  });
});

describe("Phase 2 correction: strict time agreement", () => {
  it("uses one inclusive year 0001 through 9999 range for offset and epoch inputs", () => {
    const min = resolveCanonicalTimestamp({ kind: "offset", value: CANONICAL_TIME_MIN });
    const max = resolveCanonicalTimestamp({ kind: "offset", value: CANONICAL_TIME_MAX });
    assert.ok(min.ok && max.ok);
    if (min.ok && max.ok) { assert.ok(isCanonicalTimestamp(min.value)); assert.ok(isCanonicalTimestamp(max.value)); }
    assert.equal(resolveCanonicalTimestamp({ kind: "epoch", value: "253402300800", unit: "seconds" }).ok, false);
    assert.equal(resolveCanonicalTimestamp({ kind: "epoch", value: "-62135596801", unit: "seconds" }).ok, false);
  });

  it("requires retained fold evidence for an ambiguous local timestamp", () => {
    const fold = resolveCanonicalTimestamp({ kind: "local", timezone: "America/New_York", fold: "earlier", value: { year: 2026, month: 11, day: 1, hour: 1, minute: 30, second: 0 } });
    assert.ok(fold.ok);
    if (!fold.ok || fold.value.source.kind !== "local") return;
    assert.equal(isCanonicalTimestamp({ ...fold.value, source: { ...fold.value.source, fold: null } }), false);
    const historical = resolveCanonicalTimestamp({ kind: "local", timezone: "Asia/Kolkata", value: { year: 1900, month: 1, day: 1, hour: 12, minute: 0, second: 0 } });
    assert.deepEqual(historical.ok ? null : historical.code, "timezone-offset-unsupported");
  });
});

describe("Phase 2 correction: semantic confirmations and mapping readiness", () => {
  it("does not let a EUR currency confirmation authorize unrelated semantics or USD", () => {
    const mapping = spec();
    const reused = confirmations(mapping).map((item) => ({ ...item, confirmationRef: "one", kind: "currency" as const, target: "currency", acceptedValue: "EUR" }));
    mapping.action.confirmationRef = "one"; mapping.time.formatConfirmationRef = "one"; mapping.time.timezone = { kind: "confirmed", value: "UTC", confirmationRef: "one" }; mapping.currency.confirmationRef = "one"; mapping.feeSemantics.confirmationRef = "one";
    assert.ok(validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: reused }).filter((issue) => issue.code === "mapping-confirmation-required").length >= 4);
  });

  it("rejects unavailable required fields, unknown formats, separator conflicts, and conflicting timestamp forms", () => {
    const mapping = spec();
    (mapping.entries[3] as { input: unknown }).input = { kind: "unavailable", state: "unknown", reason: "not provided" };
    mapping.time.format = "bananas";
    mapping.entries = [...mapping.entries, { target: "timestamp.date", input: { kind: "column", ordinal: 0, header: "Time" }, transforms: [], optional: false }];
    const transform = mapping.entries[4]!.transforms[0]; if (transform.kind === "canonical-decimal") transform.groupingSeparator = ".";
    const issues = validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: [] });
    assert.ok(issues.some((issue) => issue.code === "mapping-required-target-missing"));
    assert.ok(issues.some((issue) => issue.code === "mapping-target-conflict"));
    assert.ok(issues.some((issue) => issue.code === "mapping-transform-invalid"));
    const optionalMarket = spec();
    optionalMarket.entries = optionalMarket.entries.map((entry) => entry.target === "instrument.market" ? { ...entry, optional: true } : entry);
    assert.ok(validateMappingSpecification({ specification: optionalMarket, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: optionalMarket.schemaFingerprint, confirmations: confirmations(optionalMarket) }).some((issue) => issue.code === "mapping-required-target-missing" && issue.target === "instrument.market"));
  });

  it("binds provenance and saved mappings to positive current revisions and source columns", () => {
    const mapping = spec(); const mappingDigest = mappingSpecificationDigest(mapping); const confirmation = confirmations(mapping)[2]!;
    const provenance = { version: 1 as const, provenanceRef: "p:1", target: "timestamp", location: { artifactDigest: "b".repeat(64), sourceOrdinal: 0, line: -20, columns: [-1, 999] }, sourceLexemes: ["x", "y"], normalizedValue: "x", mapping: { digest: mappingDigest, version: -2 }, preset: null, confirmationRefs: [confirmation.confirmationRef] };
    assert.ok(validateProvenance({ provenance: [provenance], confirmations: [confirmation], artifactDigests: new Set(["b".repeat(64)]), schemaFingerprint: mapping.schemaFingerprint, mappingDigest, mappingRevision: 1, sourceColumnCount: 5, expectedPreset: null, confirmationRefsByTarget: new Map([["timestamp", new Set([confirmation.confirmationRef])]]) }).some((issue) => issue.code === "provenance-invalid"));
    const savedSpec = { ...mapping, origin: { kind: "saved-mapping" as const, mappingId: "m", mappingVersion: 1 } };
    assert.ok(validateSavedMappingDefinition({ version: 1, mappingId: "m", ownerUid: "u", revision: 2, structuralSchemaFingerprint: mapping.schemaFingerprint, specification: savedSpec }, "u").length > 0);
  });

  it("uses a semantic mapping digest and binds provenance confirmations to the relevant target", () => {
    const generic = spec();
    const renamedConfirmation = structuredClone(generic);
    renamedConfirmation.action.confirmationRef = "different:action";
    renamedConfirmation.time.formatConfirmationRef = "different:date";
    renamedConfirmation.time.timezone = { kind: "confirmed", value: "UTC", confirmationRef: "different:timezone" };
    renamedConfirmation.currency.confirmationRef = "different:currency";
    renamedConfirmation.feeSemantics.confirmationRef = "different:fee";
    assert.equal(mappingSpecificationDigest(generic), mappingSpecificationDigest(renamedConfirmation));
    const reordered = structuredClone(generic);
    reordered.entries = [...reordered.entries].reverse();
    reordered.action.mappings = [...reordered.action.mappings].reverse();
    assert.equal(mappingSpecificationDigest(generic), mappingSpecificationDigest(reordered));
    const changed = structuredClone(generic);
    changed.action.quantitySign = "signed-positive-buy";
    assert.notEqual(mappingSpecificationDigest(generic), mappingSpecificationDigest(changed));

    const mappingDigest = mappingSpecificationDigest(generic);
    const confirmation = confirmations(generic)[2]!;
    const dateConfirmation = confirmations(generic)[1]!;
    const provenance = { version: 1 as const, provenanceRef: "p:bound", target: "timestamp", location: { artifactDigest: "b".repeat(64), sourceOrdinal: 0, line: 1, columns: [0] }, sourceLexemes: ["2026-01-01 00:00:00"], normalizedValue: "2026-01-01T00:00:00Z", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [dateConfirmation.confirmationRef, confirmation.confirmationRef] };
    const common = { provenance: [provenance], confirmations: [dateConfirmation, confirmation], artifactDigests: new Set(["b".repeat(64)]), schemaFingerprint: generic.schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: generic, sourceColumnCount: 5, expectedPreset: null };
    assert.deepEqual(validateProvenance({ ...common, confirmationRefsByTarget: new Map([["timestamp", new Set([dateConfirmation.confirmationRef, confirmation.confirmationRef])]]), confirmationExpectationsByTarget: new Map([["timestamp", [{ kind: "timezone", target: "timestamp.timezone", acceptedValue: "UTC" }]]]) }), []);
    assert.ok(validateProvenance({ ...common, provenance: [{ ...provenance, confirmationRefs: [dateConfirmation.confirmationRef] }], confirmationRefsByTarget: new Map() }).some((issue) => issue.code === "reference-missing"));
  });
});

describe("Phase 2 correction: deterministic financial resolution", () => {
  it("rejects conflicting totals independent of input order and never treats malformed P&L as missing", () => {
    const one = financial({ observationRef: "total:1" }); const two = financial({ observationRef: "total:2", amount: known({ value: "2", denomination: { kind: "currency", code: "USD" } }) });
    for (const values of [[one, two], [two, one]]) assert.ok(validateFinancialObservations(values).some((issue) => issue.code === "observation-conflict"));
    const malformed = financial({ observationRef: "pnl", metric: "reported-net-pnl", amount: { state: "malformed", reason: "bad money" } });
    assert.ok(validateFinancialObservations([malformed]).some((issue) => issue.code === "amount-invalid"));
    const euro = financial({ observationRef: "total:eur", amount: known({ value: "1", denomination: { kind: "currency", code: "EUR" } }) });
    assert.ok(validateFinancialObservations([one, euro]).some((issue) => issue.code === "observation-conflict"));
  });

  it("preserves distinct equal component charges and refuses component-only fee completeness", () => {
    const a = financial({ observationRef: "commission:a", factRef: "charge:a", relationship: "charge", metric: "commission" }); const b = financial({ observationRef: "commission:b", factRef: "charge:b", relationship: "charge", metric: "commission" });
    const additive = additiveFinancialObservations([a, b]); assert.ok(additive.ok); if (additive.ok) assert.equal(additive.observations.length, 2);
    const validated = validateCanonicalExecutionCandidate(event({ financialObservationRefs: ["commission:a", "commission:b"] })); assert.equal(validated.status, "valid");
    if (validated.status === "valid") assert.equal(bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [a, b], financialGroups: [], context: { accountCurrency: "USD" } }).ok, false);
  });
});

describe("Phase 2 correction: group authority and instrument projection", () => {
  it("preserves group-only evidence with unknown membership but blocks allocation", () => {
    const groupObservation = financial({ observationRef: "g:unknown:pnl", metric: "reported-net-pnl", scope: { kind: "financial-group", groupRef: "g:unknown" } });
    const draft: Omit<CanonicalFinancialGroup, "identityDigest"> = { version: 1, groupRef: "g:unknown", accountScope: "a:1", relationship: "provider-reporting-group", memberEventRefs: ["event:1"], memberTradeRefs: [], observationRefs: ["g:unknown:pnl"], membership: "unknown", temporalExtent: { firstInstant: timestamp.instant, lastInstant: timestamp.instant }, tradingDays: ["2026-01-02"], accountingDay: { state: "unattributed", reason: "membership is not complete" }, attribution: { state: "group-only", reason: "individual allocation is not established" } };
    const group = { ...draft, identityDigest: financialGroupIdentity(draft) };
    const members = [{ kind: "execution" as const, ref: "event:1", accountScope: "a:1", timestamp, tradingDay: "2026-01-02" }];
    const common = { observations: [groupObservation], members, executionEvents: [canonicalEvent()], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 }, accountScope: "a:1", provenanceRefs: new Set<string>(), confirmations: new Map<string, MappingConfirmation>() };
    assert.deepEqual(validateFinancialGroups({ ...common, groups: [group] }), []);
    const allocatedDraft: Omit<CanonicalFinancialGroup, "identityDigest"> = { ...draft, attribution: { state: "allocated", authority: { basis: "source-reported", allocationDigest: "", provenanceRefs: [] }, allocations: [{ observationRef: "g:unknown:pnl", target: { kind: "execution", eventRef: "event:1" }, tradingDay: "2026-01-02", amount: "1" }] } };
    if (allocatedDraft.attribution.state === "allocated" && allocatedDraft.attribution.authority.basis === "source-reported") allocatedDraft.attribution.authority.allocationDigest = financialAllocationDigest(allocatedDraft, [groupObservation]);
    const allocated = { ...allocatedDraft, identityDigest: financialGroupIdentity(allocatedDraft) };
    assert.ok(validateFinancialGroups({ ...common, groups: [allocated] }).some((issue) => issue.code === "group-invalid"));
  });

  it("blocks fake trade members and exact allocation without authority", () => {
    const groupObservation = financial({ observationRef: "g:pnl", metric: "reported-net-pnl", scope: { kind: "financial-group", groupRef: "g:1" } });
    const draft: Omit<CanonicalFinancialGroup, "identityDigest"> = { version: 1, groupRef: "g:1", accountScope: "a:1", relationship: "provider-reporting-group", memberEventRefs: [], memberTradeRefs: ["fake"], observationRefs: ["g:pnl"], membership: "complete", temporalExtent: { firstInstant: timestamp.instant, lastInstant: timestamp.instant }, tradingDays: ["2026-01-02"], accountingDay: { state: "known", value: "2099-01-01" }, attribution: { state: "allocated", authority: { basis: "source-reported", allocationDigest: "", provenanceRefs: [] }, allocations: [{ observationRef: "g:pnl", target: { kind: "reconstructed-trade", tradeRef: "fake" }, tradingDay: "2099-01-01", amount: "1" }] } };
    if (draft.attribution.state === "allocated" && draft.attribution.authority.basis === "source-reported") draft.attribution.authority.allocationDigest = financialAllocationDigest(draft, [groupObservation]);
    const group = { ...draft, identityDigest: financialGroupIdentity(draft) };
    const issues = validateFinancialGroups({ groups: [group], observations: [groupObservation], members: [], accountScope: "a:1", provenanceRefs: new Set(), confirmations: new Map() });
    assert.ok(issues.some((issue) => issue.code === "reference-missing"));
    assert.ok(issues.some((issue) => issue.code === "allocation-authority-missing"));
    assert.ok(issues.some((issue) => issue.code === "cross-day-attribution"));
  });

  it("requires source allocation provenance to bind the exact group and allocation digest", () => {
    const groupObservation = financial({ observationRef: "g:pnl", metric: "reported-net-pnl", scope: { kind: "financial-group", groupRef: "g:bound" } });
    const draft: Omit<CanonicalFinancialGroup, "identityDigest"> = { version: 1, groupRef: "g:bound", accountScope: "a:1", relationship: "provider-reporting-group", memberEventRefs: ["event:1"], memberTradeRefs: [], observationRefs: ["g:pnl"], membership: "complete", temporalExtent: { firstInstant: timestamp.instant, lastInstant: timestamp.instant }, tradingDays: ["2026-01-02"], accountingDay: { state: "known", value: "2026-01-02" }, attribution: { state: "allocated", authority: { basis: "source-reported", allocationDigest: "", provenanceRefs: ["p:allocation"] }, allocations: [{ observationRef: "g:pnl", target: { kind: "execution", eventRef: "event:1" }, tradingDay: "2026-01-02", amount: "1" }] } };
    const members = [{ kind: "execution" as const, ref: "event:1", accountScope: "a:1", timestamp, tradingDay: "2026-01-02" }];
    const allocationContext = { members, executionEvents: [canonicalEvent()], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 } };
    if (draft.attribution.state === "allocated" && draft.attribution.authority.basis === "source-reported") draft.attribution.authority.allocationDigest = financialAllocationDigest(draft, [groupObservation], allocationContext);
    const group = { ...draft, identityDigest: financialGroupIdentity(draft) };
    const base = { groups: [group], observations: [groupObservation], members, executionEvents: [canonicalEvent()], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 }, accountScope: "a:1", provenanceRefs: new Set(["p:allocation"]), confirmations: new Map<string, MappingConfirmation>() };
    assert.deepEqual(validateFinancialGroups({ ...base, provenanceBindings: new Map([["p:allocation", { target: "financial-allocation:g:bound", normalizedValue: financialAllocationDigest(group, [groupObservation], allocationContext) }]]) }), []);
    assert.ok(validateFinancialGroups({ ...base, provenanceBindings: new Map([["p:allocation", { target: "financial-allocation:other", normalizedValue: financialAllocationDigest(group, [groupObservation], allocationContext) }]]) }).some((issue) => issue.code === "allocation-authority-missing"));
    assert.ok(validateFinancialGroups({ ...base, provenanceBindings: new Map([["p:allocation", { target: "financial-allocation:g:bound", normalizedValue: "wrong" }]]) }).some((issue) => issue.code === "allocation-authority-missing"));
  });

  it("canonicalizes equivalent contract decimals and refuses lossy stock identity projection", () => {
    const option = (strike: string) => canonicalInstrumentIdentity({ market: "options", symbol: { state: "missing" }, underlying: "AAPL", expiry: "2026-01-16", strike, right: "call", multiplier: known("100"), settlementCurrency: known("USD") });
    assert.deepEqual(option("100"), option("100.0"));
    const adjusted = canonicalInstrumentIdentity({ market: "options", symbol: { state: "missing" }, underlying: "AAPL", expiry: "2026-01-16", strike: "100", right: "call", multiplier: known("10"), settlementCurrency: known("USD") });
    assert.notDeepEqual(option("100"), adjusted);
    const validated = validateCanonicalExecutionCandidate(event({ instrument: known({ market: "stocks", symbol: "ABC", venue: known("XNYS"), securityId: known("ID1"), settlementCurrency: known("USD") }) }));
    assert.equal(validated.status, "valid");
    if (validated.status === "valid") {
      const result = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [financial()], financialGroups: [], context: { accountCurrency: "USD" } });
      assert.equal(result.ok, false); if (!result.ok) assert.ok(result.issues.some((issue) => issue.code === "legacy-instrument-identity-unsupported"));
    }
  });
});

describe("Phase 2 re-audit: public runtime and resource boundaries", () => {
  it("rejects malformed nested values without throwing and revalidates the bridge", () => {
    const malformed = [
      event({ price: known({ value: "1", denomination: known(null as never) }) }),
      event({ price: known({ value: "1", denomination: known({ kind: "banana" } as never) }) }),
      event({ eventRef: 123 as never }),
    ];
    for (const value of malformed) assert.doesNotThrow(() => assert.equal(validateCanonicalExecutionCandidate(value).status, "invalid"));
    assert.doesNotThrow(() => assert.ok(validateCanonicalExecutionSet([null as never]).diagnostics.length > 0));

    const badMapping = spec();
    badMapping.entries = badMapping.entries.map((entry) => entry.target === "timestamp" ? { ...entry, input: { kind: "compose", operation: "date-time", inputs: null, separator: " " } as never } : entry);
    assert.doesNotThrow(() => assert.ok(validateMappingSpecification({ specification: badMapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: badMapping.schemaFingerprint, confirmations: [] }).length > 0));
    assert.doesNotThrow(() => assert.ok(validateFinancialGroups({ groups: [{} as never], observations: [], members: [], executionEvents: [], accountScope: "a:1", provenanceRefs: new Set(), confirmations: new Map() }).length > 0));

    const valid = canonicalEvent();
    const invalidEvent = { ...valid, action: { ...valid.action, side: "hold" } } as never;
    const bridged = bridgeCanonicalExecutionsToLegacy({ events: [invalidEvent], observations: [financial()], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.equal(bridged.ok, false);

    const accessorEvent = canonicalEvent() as CanonicalExecutionEvent;
    Object.defineProperty(accessorEvent, "action", { enumerable: true, get: () => { throw new Error("must not execute"); } });
    assert.doesNotThrow(() => assert.equal(validateCanonicalExecutionEvent(accessorEvent).status, "invalid"));
    assert.doesNotThrow(() => assert.equal(bridgeCanonicalExecutionsToLegacy({ events: [accessorEvent], observations: [financial()], financialGroups: [], context: { accountCurrency: "USD" } }).ok, false));
    assert.deepEqual(resolveMappedAction({ rawAction: "B", rawQuantity: "1", specification: null as never }), { ok: false, code: "mapping-invalid" });
    assert.doesNotThrow(() => assert.ok(validateFinancialGroups({ groups: [], observations: [], members: [], executionEvents: [null as never], accountScope: "a:1", provenanceRefs: new Set(), confirmations: new Map() }).length > 0));
  });

  it("enforces semantic graph depth independent of representation order", () => {
    const chain = Array.from({ length: PHASE_2_RUNTIME_LIMITS.graphDepth + 1 }, (_, index) => financial({ observationRef: `depth:${index}`, factRef: `depth-fact:${index}`, relationship: "total", includesObservationRefs: index + 1 <= PHASE_2_RUNTIME_LIMITS.graphDepth ? [`depth:${index + 1}`] : [] }));
    for (const representation of [chain, [...chain].reverse(), [...chain.slice(20), ...chain.slice(0, 20)]]) {
      assert.ok(validateFinancialObservations(representation).some((issue) => issue.code === "resource-limit"));
    }
    const within = chain.slice(1).map((item, index, values) => ({ ...item, includesObservationRefs: index + 1 < values.length ? [values[index + 1]!.observationRef] : [] }));
    assert.ok(!validateFinancialObservations(within).some((issue) => issue.code === "resource-limit"));
  });

  it("counts escaped JSON bytes, bounds decimals, and caps aggregate diagnostics", () => {
    const escaped = "\0".repeat(3_000_000);
    assert.equal(inspectBoundedJson(escaped)?.code, "resource-limit");
    assert.equal(validateCanonicalExecutionCandidate(event({ quantity: known("1".repeat(PHASE_2_RUNTIME_LIMITS.decimalLength + 1)) })).status, "invalid");
    const invalid = Array.from({ length: 1_000 }, (_, index) => event({ eventRef: `bad:${index}`, action: known({ side: "hold" as never, positionEffect: "unspecified" }) }));
    const diagnostics = validateCanonicalExecutionSet(invalid).diagnostics;
    assert.ok(diagnostics.length <= PHASE_2_RUNTIME_LIMITS.diagnostics + 1);
    assert.equal(diagnostics.at(-1)?.code, "diagnostic-limit");
  });
});

describe("Phase 2 re-audit: strict mapping and semantic authority", () => {
  it("keeps drafts with unavailable or ambiguous time evidence non-executable", () => {
    const cases: GenericMappingSpecification[] = [];
    const unavailable = spec(); unavailable.entries = unavailable.entries.map((entry) => entry.target === "timestamp" ? { ...entry, optional: true, input: { kind: "unavailable", state: "missing", reason: "not present" } } : entry); cases.push(unavailable);
    const ambiguousClock = spec(); ambiguousClock.time.format = "yyyy-MM-dd hh:mm:ss"; cases.push(ambiguousClock);
    const unresolvedZone = spec(); unresolvedZone.time.timezone = { kind: "from-source" }; cases.push(unresolvedZone);
    for (const mapping of cases) {
      const issues = validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: confirmations(mapping) });
      assert.ok(issues.some((issue) => issue.target === "timestamp"));
    }
  });

  it("keeps semantically equivalent action ordering confirmed", () => {
    const original = spec(); const approved = confirmations(original);
    const reordered = structuredClone(original); reordered.action.mappings = [...reordered.action.mappings].reverse();
    assert.equal(mappingSpecificationDigest(original), mappingSpecificationDigest(reordered));
    assert.ok(!validateMappingSpecification({ specification: reordered, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: reordered.schemaFingerprint, confirmations: approved }).some((issue) => issue.target === "action"));
  });

  it("does not let an allowlist turn a currency decision into timestamp provenance", () => {
    const mapping = spec(); const currency = confirmations(mapping).find((item) => item.kind === "currency")!; const mappingDigest = mappingSpecificationDigest(mapping);
    const provenance = { version: 1 as const, provenanceRef: "p:wrong", target: "timestamp", location: { artifactDigest: "b".repeat(64), sourceOrdinal: 0, line: 1, columns: [0] }, sourceLexemes: ["2026-01-01 00:00:00"], normalizedValue: "2026-01-01T00:00:00Z", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [currency.confirmationRef] };
    const issues = validateProvenance({ provenance: [provenance], confirmations: [currency], artifactDigests: new Set(["b".repeat(64)]), schemaFingerprint: mapping.schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: mapping, sourceColumnCount: 5, expectedPreset: null, confirmationRefsByTarget: new Map([["timestamp", new Set([currency.confirmationRef])]]), confirmationExpectationsByTarget: new Map([["timestamp", [{ kind: "currency", target: "currency", acceptedValue: "USD" }]]]) });
    assert.ok(issues.some((issue) => issue.code === "reference-missing"));

    const omitted = { ...provenance, confirmationRefs: [] };
    const omittedIssues = validateProvenance({ provenance: [omitted], confirmations: [currency], artifactDigests: new Set(["b".repeat(64)]), schemaFingerprint: mapping.schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: mapping, sourceColumnCount: 5, expectedPreset: null, confirmationRefsByTarget: new Map([["timestamp", new Set([currency.confirmationRef])]]), confirmationExpectationsByTarget: new Map([["timestamp", [{ kind: "timezone", target: "timestamp.timezone", acceptedValue: "UTC" }]]]) });
    assert.ok(omittedIssues.some((issue) => issue.code === "reference-missing"));
  });

  it("rejects unavailable row currency and unresolved dynamic instrument identity", () => {
    const mapping = spec();
    mapping.currency = { source: "row", allowMixed: true, fx: "none" };
    mapping.entries = mapping.entries.filter((entry) => entry.target !== "instrument.symbol").map((entry) => entry.target === "instrument.market" ? { ...entry, input: { kind: "column" as const, ordinal: 1, header: "Symbol" } } : entry);
    mapping.entries = [...mapping.entries, { target: "currency", input: { kind: "unavailable", state: "unknown", reason: "not supplied" }, transforms: [], optional: true }];
    const issues = validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: confirmations(mapping) });
    assert.ok(issues.some((issue) => issue.code === "mapping-required-target-missing" && issue.target === "instrument.symbol"));
    assert.ok(issues.some((issue) => issue.code === "mapping-required-target-missing" && issue.target === "currency"));
  });
});

describe("Phase 2 re-audit: financial facts and validated group membership", () => {
  it("deduplicates repeated reports of one fact while retaining distinct equal or unequal charges", () => {
    const first = financial({ observationRef: "report:a", factRef: "total:fact" });
    const second = financial({ observationRef: "report:b", factRef: "total:fact" });
    for (const values of [[first, second], [second, first]]) {
      const additive = additiveFinancialObservations(values); assert.ok(additive.ok); if (additive.ok) assert.deepEqual(additive.observations.map((item) => item.observationRef), ["report:a"]);
    }
    const charges = [financial({ observationRef: "charge:a", factRef: "charge:a", relationship: "charge", metric: "commission" }), financial({ observationRef: "charge:b", factRef: "charge:b", relationship: "charge", metric: "commission", amount: known({ value: "2", denomination: { kind: "currency", code: "USD" } }) })];
    const additive = additiveFinancialObservations(charges); assert.ok(additive.ok); if (additive.ok) assert.equal(additive.observations.length, 2);

    const repeatedChildren = [
      financial({ observationRef: "child:a", factRef: "charge:one", relationship: "charge", metric: "commission" }),
      financial({ observationRef: "child:b", factRef: "charge:one", relationship: "charge", metric: "commission" }),
      financial({ observationRef: "parent:a", factRef: "total:one", includesObservationRefs: ["child:a"] }),
      financial({ observationRef: "parent:b", factRef: "total:one", includesObservationRefs: ["child:b"] }),
    ];
    const repeatedAdditive = additiveFinancialObservations(repeatedChildren);
    assert.ok(repeatedAdditive.ok);
    if (repeatedAdditive.ok) assert.deepEqual(repeatedAdditive.observations.map((item) => item.observationRef), ["parent:a"]);
    const reusedFact = financial({ observationRef: "wrong:metric", factRef: "charge:one", relationship: "charge", metric: "other-fee" });
    assert.ok(validateFinancialObservations([repeatedChildren[0]!, reusedFact]).some((issue) => issue.code === "observation-conflict"));
  });

  it("blocks cross-scope totals and never resolves invalid graphs", () => {
    const child = financial({ observationRef: "child", factRef: "charge", relationship: "charge", metric: "commission", scope: { kind: "execution", eventRef: "event:2" } });
    const total = financial({ observationRef: "total", factRef: "total", includesObservationRefs: ["child"] });
    assert.ok(validateFinancialObservations([total, child]).some((issue) => issue.code === "observation-conflict"));
    const cycle = financial({ observationRef: "cycle", factRef: "cycle", includesObservationRefs: ["cycle"] });
    assert.deepEqual(resolveCompleteAuthoritativeObservation({ observations: [cycle], scope: cycle.scope, metric: cycle.metric }), { ok: false, reason: "conflict" });
  });

  it("does not let repeated reports of one charge feed unrelated totals and retains the strongest report", () => {
    const advisory = financial({ observationRef: "charge:advisory", factRef: "charge:one", relationship: "charge", metric: "commission", authority: "advisory" });
    const authoritative = financial({ observationRef: "charge:authoritative", factRef: "charge:one", relationship: "charge", metric: "commission" });
    const firstTotal = financial({ observationRef: "total:first", factRef: "total:first", includesObservationRefs: [advisory.observationRef] });
    const secondTotal = financial({ observationRef: "total:second", factRef: "total:second", includesObservationRefs: [authoritative.observationRef] });
    assert.ok(validateFinancialObservations([firstTotal, secondTotal, advisory, authoritative]).some((issue) => issue.code === "observation-conflict"));

    const additive = additiveFinancialObservations([advisory, authoritative]);
    assert.ok(additive.ok);
    if (additive.ok) assert.deepEqual(additive.observations.map((item) => item.observationRef), ["charge:authoritative"]);
  });

  it("cannot manufacture group members or accounting days beside the canonical event set", () => {
    const groupObservation = financial({ observationRef: "fake:pnl", factRef: "fake:pnl", metric: "reported-net-pnl", scope: { kind: "financial-group", groupRef: "fake:group" } });
    const draft: Omit<CanonicalFinancialGroup, "identityDigest"> = { version: 1, groupRef: "fake:group", accountScope: "a:1", relationship: "provider-reporting-group", memberEventRefs: ["fake:event"], memberTradeRefs: [], observationRefs: ["fake:pnl"], membership: "complete", temporalExtent: { firstInstant: timestamp.instant, lastInstant: timestamp.instant }, tradingDays: ["2099-01-01"], accountingDay: { state: "known", value: "2099-01-01" }, attribution: { state: "group-only", reason: "not allocated" } };
    const group = { ...draft, identityDigest: financialGroupIdentity(draft) };
    const result = validateCanonicalImportContract({ candidates: [], observations: [groupObservation], financialGroups: [group], provenanceRefs: new Set(), accountScope: "a:1", financialGroupMembers: [{ kind: "execution", ref: "fake:event", accountScope: "a:1", timestamp, tradingDay: "2099-01-01" }], financialGroupTradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 } });
    assert.ok(result.diagnostics.some((issue) => issue.code === "group-runtime-invalid" || issue.code === "reference-missing" || issue.code === "cross-day-attribution"));

    const adjacentDraft: Omit<CanonicalFinancialGroup, "identityDigest"> = { version: 1, groupRef: "adjacent", accountScope: "a:1", relationship: "provider-reporting-group", memberEventRefs: ["event:1"], memberTradeRefs: [], observationRefs: [], membership: "complete", temporalExtent: { firstInstant: timestamp.instant, lastInstant: timestamp.instant }, tradingDays: ["2026-01-03"], accountingDay: { state: "known", value: "2026-01-03" }, attribution: { state: "group-only", reason: "not allocated" } };
    const adjacent = { ...adjacentDraft, identityDigest: financialGroupIdentity(adjacentDraft) };
    const adjacentIssues = validateFinancialGroups({ groups: [adjacent], observations: [], members: [{ kind: "execution", ref: "event:1", accountScope: "a:1", timestamp, tradingDay: "2026-01-03" }], executionEvents: [canonicalEvent()], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 }, accountScope: "a:1", provenanceRefs: new Set(), confirmations: new Map() });
    assert.ok(adjacentIssues.some((issue) => issue.code === "group-runtime-invalid" || issue.code === "group-invalid" || issue.code === "cross-day-attribution"));
  });

  it("requires fully validated allocation confirmations", () => {
    const groupObservation = financial({ observationRef: "confirmed:pnl", factRef: "confirmed:pnl", metric: "reported-net-pnl", scope: { kind: "financial-group", groupRef: "confirmed:group" } });
    const draft: Omit<CanonicalFinancialGroup, "identityDigest"> = { version: 1, groupRef: "confirmed:group", accountScope: "a:1", relationship: "provider-reporting-group", memberEventRefs: ["event:1"], memberTradeRefs: [], observationRefs: ["confirmed:pnl"], membership: "complete", temporalExtent: { firstInstant: timestamp.instant, lastInstant: timestamp.instant }, tradingDays: ["2026-01-02"], accountingDay: { state: "known", value: "2026-01-02" }, attribution: { state: "allocated", authority: { basis: "user-confirmed", confirmationRef: "bad:allocation", provenanceRefs: ["p:allocation"] }, allocations: [{ observationRef: "confirmed:pnl", target: { kind: "execution", eventRef: "event:1" }, tradingDay: "2026-01-02", amount: "1" }] } };
    const group = { ...draft, identityDigest: financialGroupIdentity(draft) };
    const invalidConfirmation = { version: 99, confirmationRef: "bad:allocation", kind: "financial-allocation", target: "confirmed:group", context: null, schemaFingerprint: "a".repeat(64), mappingDigest: "b".repeat(64), mappingRevision: 1, acceptedValue: financialAllocationDigest(group, [groupObservation]), confirmedAt: "invalid" } as never;
    const issues = validateFinancialGroups({ groups: [group], observations: [groupObservation], members: [{ kind: "execution", ref: "event:1", accountScope: "a:1", timestamp, tradingDay: "2026-01-02" }], executionEvents: [canonicalEvent()], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 }, accountScope: "a:1", provenanceRefs: new Set(["p:allocation"]), confirmations: new Map([["bad:allocation", invalidConfirmation]]), confirmationContext: { schemaFingerprint: "a".repeat(64), mappingDigest: "b".repeat(64), mappingRevision: 1 } });
    assert.ok(issues.some((issue) => issue.code === "allocation-authority-missing"));
  });
});

describe("Phase 2 re-audit: timestamp semantic equality", () => {
  it("accepts property-order changes but rejects unsupported timestamp fields", () => {
    const original = resolveCanonicalTimestamp({ kind: "offset", value: "2026-01-02T15:30:00.123456789+05:45" }); assert.ok(original.ok); if (!original.ok) return;
    const source = original.value.source; assert.equal(source.kind, "offset"); if (source.kind !== "offset") return;
    const reordered = { source: { fold: source.fold, offsetMinutes: source.offsetMinutes, timezone: source.timezone, original: source.original, kind: source.kind }, precision: original.value.precision, epochNanoseconds: original.value.epochNanoseconds, instant: original.value.instant };
    assert.equal(isCanonicalTimestamp(reordered), true);
    assert.equal(isCanonicalTimestamp({ ...reordered, extra: true } as never), false);
    assert.equal(isCanonicalTimestamp({ ...reordered, source: { ...reordered.source, extra: true } } as never), false);
  });
});

describe("Phase 2 final correction invariants", () => {
  it("rejects reproduced malformed public-boundary inputs without throwing or invoking accessors", () => {
    const malformedMapping = spec() as unknown as Record<string, unknown>;
    (malformedMapping.entries as Array<Record<string, unknown>>)[1]!.target = 4;
    assert.doesNotThrow(() => validateMappingSpecification({ specification: malformedMapping as never, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: "a".repeat(64), confirmations: [] }));
    const malformedFinancial = spec() as unknown as Record<string, unknown>; malformedFinancial.financialSemantics = [null];
    assert.doesNotThrow(() => validateMappingSpecification({ specification: malformedFinancial as never, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: "a".repeat(64), confirmations: [] }));
    assert.doesNotThrow(() => validateSavedMappingDefinition({ version: 1, mappingId: "m", ownerUid: "u", revision: 1, structuralSchemaFingerprint: "a".repeat(64), specification: {} } as never, "u"));
    assert.equal(bridgeCanonicalExecutionsToLegacy({ events: null, observations: [], financialGroups: [], context: {} } as never).ok, false);
    assert.equal(bridgeCanonicalExecutionsToLegacy({ events: [canonicalEvent(), canonicalEvent()], observations: [financial()], financialGroups: [], context: { accountCurrency: "USD" } }).ok, false);
    let calls = 0;
    assert.equal(bridgeCanonicalExecutionsToLegacy({ get events() { calls += 1; return []; }, observations: [], financialGroups: [], context: { accountCurrency: "USD" } } as never).ok, false);
    assert.equal(calls, 0);
    const invalidScope = validateCanonicalImportContract({ candidates: [event()], observations: [financial({ scope: null as never })], financialGroups: [], provenanceRefs: new Set(), accountScope: "a:1" });
    assert.ok(invalidScope.diagnostics.some((item) => item.severity === "blocking"));
  });

  it("requires confirmed constants to satisfy canonical target semantics", () => {
    for (const [target, value] of [["timestamp", ""], ["quantity", "0"], ["price", "not-a-price"]] as const) {
      const mapping = spec();
      (mapping.entries.find((item) => item.target === target)! as { input: unknown }).input = { kind: "constant", value, confirmationRef: `constant:${target}` };
      const current = confirmations(mapping);
      current.push({ ...current[0]!, confirmationRef: `constant:${target}`, kind: "mapping", target, acceptedValue: value });
      const issues = validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: mapping.schemaFingerprint, confirmations: current });
      assert.ok(issues.some((item) => item.code === "mapping-transform-invalid" && item.target === target));
    }
  });

  it("uses one normalized action token for semantic digesting and interpretation", () => {
    const ascii = spec(); const fullWidth = structuredClone(ascii);
    fullWidth.action = { ...fullWidth.action, mappings: fullWidth.action.mappings.map((item, index) => index === 0 ? { ...item, sourceValue: "Ｂ" } : item) };
    assert.equal(mappingSpecificationDigest(ascii), mappingSpecificationDigest(fullWidth));
    assert.deepEqual(resolveMappedAction({ rawAction: "B", rawQuantity: "1", specification: fullWidth.action }), { ok: true, side: "buy", positionEffect: "unspecified", quantity: "1" });
  });

  it("rejects provenance whose normalized currency contradicts its confirmation", () => {
    const mapping = spec(); const schemaFingerprint = mapping.schemaFingerprint; const mappingDigest = mappingSpecificationDigest(mapping); const artifactDigest = "c".repeat(64);
    const confirmation: MappingConfirmation = { version: 1, confirmationRef: "currency:eur", kind: "currency", target: "currency", context: null, schemaFingerprint, mappingDigest, mappingRevision: 1, acceptedValue: "EUR", confirmedAt: "2026-01-01T00:00:00Z" };
    const issues = validateProvenance({
      provenance: [{ version: 1, provenanceRef: "p:currency", target: "currency", location: { artifactDigest, sourceOrdinal: 0, line: 1, columns: [0] }, sourceLexemes: ["EUR"], normalizedValue: "USD", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [confirmation.confirmationRef] }],
      confirmations: [confirmation], artifactDigests: new Set([artifactDigest]), schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: mapping, sourceColumnCount: 1, expectedPreset: null,
      confirmationRefsByTarget: new Map([["currency", new Set([confirmation.confirmationRef])]]),
      confirmationExpectationsByTarget: new Map([["currency", [{ kind: "currency", target: "currency", acceptedValue: "EUR" }]]]),
    });
    assert.ok(issues.some((item) => item.code === "reference-missing"));
  });

  it("enforces decimal and caller-supplied index ceilings before semantic work", () => {
    const option = event({ instrument: known({ market: "options", symbol: { state: "missing" }, underlying: "ABC", expiry: "2026-12-31", strike: "1", right: "call", multiplier: known("1".repeat(PHASE_2_RUNTIME_LIMITS.decimalLength + 1)), settlementCurrency: known("USD") }), quantityUnit: known("contracts") });
    assert.equal(validateCanonicalExecutionCandidate(option).status, "invalid");
    const confirmationMap = new Map(Array.from({ length: PHASE_2_RUNTIME_LIMITS.confirmations + 1 }, (_, index) => [`c:${index}`, { version: 1, confirmationRef: `c:${index}` }]));
    assert.ok(validateFinancialGroups({ groups: [], observations: [], members: [], accountScope: "a:1", provenanceRefs: new Set(), confirmations: confirmationMap as never }).some((item) => item.code === "resource-limit"));
  });

  it("rejects malformed local fractions without throwing", () => {
    for (const fraction of [0, 1, null, {}, "1234567890"] as const) {
      let result: ReturnType<typeof resolveCanonicalTimestamp> | undefined;
      assert.doesNotThrow(() => { result = resolveCanonicalTimestamp({ kind: "local", timezone: "UTC", value: { year: 2026, month: 1, day: 2, hour: 0, minute: 0, second: 0, fraction } } as never); });
      assert.equal(result?.ok, false);
    }
  });

  it("allocates only additive facts and invalidates authority when membership changes", () => {
    const member = { kind: "execution" as const, ref: "event:1", accountScope: "a:1", timestamp, tradingDay: "2026-01-02" };
    const component = financial({ observationRef: "group:component", factRef: "charge:one", relationship: "charge", metric: "commission", scope: { kind: "financial-group", groupRef: "group:bound" } });
    const total = financial({ observationRef: "group:total", factRef: "total:one", scope: { kind: "financial-group", groupRef: "group:bound" }, includesObservationRefs: [component.observationRef] });
    const observations = [component, total];
    const draft: Omit<CanonicalFinancialGroup, "identityDigest"> = { version: 1, groupRef: "group:bound", accountScope: "a:1", relationship: "provider-reporting-group", memberEventRefs: ["event:1"], memberTradeRefs: [], observationRefs: observations.map((item) => item.observationRef), membership: "complete", temporalExtent: { firstInstant: timestamp.instant, lastInstant: timestamp.instant }, tradingDays: ["2026-01-02"], accountingDay: { state: "known", value: "2026-01-02" }, attribution: { state: "allocated", authority: { basis: "source-reported", allocationDigest: "", provenanceRefs: ["p:allocation"] }, allocations: observations.map((item) => ({ observationRef: item.observationRef, target: { kind: "execution" as const, eventRef: "event:1" }, tradingDay: "2026-01-02", amount: "1" })) } };
    const group = { ...draft, identityDigest: financialGroupIdentity(draft) } as CanonicalFinancialGroup;
    if (group.attribution.state !== "allocated" || group.attribution.authority.basis !== "source-reported") assert.fail("allocated group expected");
    const allocationContext = { members: [member], executionEvents: [canonicalEvent()], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 } };
    group.attribution.authority.allocationDigest = financialAllocationDigest(group, observations, allocationContext);
    const base = { observations, members: [member], executionEvents: [canonicalEvent()], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 }, accountScope: "a:1", provenanceRefs: new Set(["p:allocation"]), provenanceBindings: new Map([["p:allocation", { target: "financial-allocation:group:bound", normalizedValue: financialAllocationDigest(group, observations, allocationContext) }]]), confirmations: new Map<string, MappingConfirmation>() };
    assert.ok(validateFinancialGroups({ ...base, groups: [group] }).some((item) => item.code === "allocation-invalid"));

    const onlyTotal = structuredClone(group);
    if (onlyTotal.attribution.state !== "allocated" || onlyTotal.attribution.authority.basis !== "source-reported") assert.fail("allocated group expected");
    onlyTotal.attribution.allocations = [onlyTotal.attribution.allocations.find((item) => item.observationRef === total.observationRef)!];
    onlyTotal.attribution.authority.allocationDigest = financialAllocationDigest(onlyTotal, observations, allocationContext);
    const validBase = { ...base, provenanceBindings: new Map([["p:allocation", { target: "financial-allocation:group:bound", normalizedValue: financialAllocationDigest(onlyTotal, observations, allocationContext) }]]) };
    assert.deepEqual(validateFinancialGroups({ ...validBase, groups: [onlyTotal] }), []);
    const oversizedAllocation = structuredClone(onlyTotal);
    if (oversizedAllocation.attribution.state !== "allocated") assert.fail("allocated fixture expected");
    oversizedAllocation.attribution.allocations = [{ ...oversizedAllocation.attribution.allocations[0]!, amount: "9".repeat(PHASE_2_RUNTIME_LIMITS.decimalLength + 1) }];
    assert.equal(financialAllocationDigest(oversizedAllocation, observations, allocationContext), "");
    assert.ok(validateFinancialGroups({ ...validBase, groups: [oversizedAllocation] }).some((item) => item.code === "allocation-invalid"));

    const expanded = structuredClone(onlyTotal); expanded.memberEventRefs = [...expanded.memberEventRefs, "event:2"]; expanded.identityDigest = financialGroupIdentity(expanded);
    assert.ok(validateFinancialGroups({ ...validBase, groups: [expanded], members: [member, { ...member, ref: "event:2" }], executionEvents: [canonicalEvent(), canonicalEvent({ eventRef: "event:2", ordering: { sequence: 1, sourceOrdinal: 1 } })] }).some((item) => item.code === "allocation-authority-missing"));
  });
});

describe("Phase 2 mapping and provenance source-binding regressions", () => {
  const headers = ["Time", "Symbol", "Action", "Qty", "Price", "Currency"];
  const check = (mapping: GenericMappingSpecification, extra: MappingConfirmation[] = []) => validateMappingSpecification({ specification: mapping, headers, structuralFingerprint: mapping.schemaFingerprint, confirmations: [...confirmations(mapping), ...extra] });
  const confirmConstant = (mapping: GenericMappingSpecification, target: string, value: string): MappingConfirmation => ({ ...confirmations(mapping)[0]!, confirmationRef: `constant:${target}`, kind: "mapping", target, acceptedValue: value });

  it("rejects malformed transforms before interpreting constants and rejects malformed grouping", () => {
    const malformed = spec();
    malformed.entries = malformed.entries.map((entry) => entry.target === "quantity" ? { ...entry, input: { kind: "constant", value: "12", confirmationRef: "constant:quantity" }, transforms: [null as never] } : entry);
    assert.doesNotThrow(() => check(malformed, [confirmConstant(malformed, "quantity", "12")]));
    assert.ok(check(malformed, [confirmConstant(malformed, "quantity", "12")]).some((issue) => issue.code === "mapping-transform-invalid"));
    for (const value of ["1,2", "12,34", "1,234,56", "1,234.5,6"]) {
      const mapping = spec();
      mapping.entries = mapping.entries.map((entry) => entry.target === "quantity" ? { ...entry, input: { kind: "constant", value, confirmationRef: "constant:quantity" }, transforms: [{ kind: "canonical-decimal", decimalSeparator: ".", groupingSeparator: "," }] } : entry);
      assert.ok(check(mapping, [confirmConstant(mapping, "quantity", value)]).some((issue) => issue.code === "mapping-transform-invalid"), value);
    }
    const valid = spec();
    valid.entries = valid.entries.map((entry) => entry.target === "quantity" ? { ...entry, input: { kind: "constant", value: "1,234.56", confirmationRef: "constant:quantity" }, transforms: [{ kind: "canonical-decimal", decimalSeparator: ".", groupingSeparator: "," }] } : entry);
    assert.ok(!check(valid, [confirmConstant(valid, "quantity", "1,234.56")]).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "quantity"));
    const european = spec();
    european.entries = european.entries.map((entry) => entry.target === "quantity" ? { ...entry, input: { kind: "constant", value: "1.234,56", confirmationRef: "constant:quantity" }, transforms: [{ kind: "canonical-decimal", decimalSeparator: ",", groupingSeparator: "." }] } : entry);
    assert.ok(!check(european, [confirmConstant(european, "quantity", "1.234,56")]).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "quantity"));
    const malformedEuropean = structuredClone(european);
    malformedEuropean.entries = malformedEuropean.entries.map((entry) => entry.target === "quantity" && entry.input.kind === "constant" ? { ...entry, input: { ...entry.input, value: "1.23,45" } } : entry);
    assert.ok(check(malformedEuropean, [confirmConstant(malformedEuropean, "quantity", "1.23,45")]).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "quantity"));
    let getterRan = false;
    const hostileTransform = Object.defineProperty({}, "kind", { enumerable: true, get() { getterRan = true; return "trim"; } });
    assert.equal(applyMappingTransforms("10", [hostileTransform] as never), null);
    assert.equal(getterRan, false);
  });

  it("interprets confirmed timestamp constants with their declared offset format, not generic ISO", () => {
    const mapping = spec();
    mapping.time = { ...mapping.time, format: "dd.MM.yyyy HH:mm:ssXXX", timezone: { kind: "from-source" } };
    mapping.entries = mapping.entries.map((entry) => entry.target === "timestamp" ? { ...entry, input: { kind: "constant", value: "2026-01-02T12:00:00Z", confirmationRef: "constant:timestamp" }, transforms: [] } : entry);
    assert.ok(check(mapping, [confirmConstant(mapping, "timestamp", "2026-01-02T12:00:00Z")]).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "timestamp"));
    const valid = structuredClone(mapping);
    valid.entries = valid.entries.map((entry) => entry.target === "timestamp" ? { ...entry, input: { kind: "constant", value: "02.01.2026 12:00:00Z", confirmationRef: "constant:timestamp" } } : entry);
    assert.ok(!check(valid, [confirmConstant(valid, "timestamp", "02.01.2026 12:00:00Z")]).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "timestamp"));
    let getterRan = false;
    const hostileSpec = Object.defineProperty({}, "time", { enumerable: true, get() { getterRan = true; return mapping.time; } });
    assert.equal(resolveMappedTimestamp("02.01.2026 12:00:00Z", hostileSpec as never), null);
    assert.equal(getterRan, false);
  });

  it("requires provenance columns and normalized numeric values to follow the declared mapping", () => {
    const mapping = spec(); const artifactDigest = "d".repeat(64); const mappingDigest = mappingSpecificationDigest(mapping);
    const provenance = { version: 1 as const, provenanceRef: "p:price", target: "price", location: { artifactDigest, sourceOrdinal: 0, line: 1, columns: [4] }, sourceLexemes: ["100.00"], normalizedValue: "100", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [] };
    const args = { provenance: [provenance], confirmations: [] as MappingConfirmation[], artifactDigests: new Set([artifactDigest]), schemaFingerprint: mapping.schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: mapping, sourceColumnCount: 5, expectedPreset: null, confirmationRefsByTarget: new Map<string, Set<string>>(), confirmationExpectationsByTarget: new Map() };
    assert.deepEqual(validateProvenance(args), []);
    assert.ok(validateProvenance({ ...args, provenance: [{ ...provenance, location: { ...provenance.location, columns: [3] } }] }).some((issue) => issue.code === "provenance-invalid"));
    assert.ok(validateProvenance({ ...args, provenance: [{ ...provenance, normalizedValue: "999" }] }).some((issue) => issue.code === "provenance-invalid"));
  });

  it("allows confirmed file-level currency without inventing a row source column", () => {
    const mapping = spec(); const artifactDigest = "d".repeat(64); const mappingDigest = mappingSpecificationDigest(mapping);
    const confirmation = confirmations(mapping).find((item) => item.kind === "currency")!;
    const provenance = { version: 1 as const, provenanceRef: "p:file-currency", target: "currency", location: { artifactDigest, sourceOrdinal: 0, line: null, columns: [] }, sourceLexemes: [], normalizedValue: "USD", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [confirmation.confirmationRef] };
    const args = { provenance: [provenance], confirmations: [confirmation], artifactDigests: new Set([artifactDigest]), schemaFingerprint: mapping.schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: mapping, sourceColumnCount: 5, expectedPreset: null, confirmationRefsByTarget: new Map([["currency", new Set([confirmation.confirmationRef])]]), confirmationExpectationsByTarget: new Map([["currency", [{ kind: "currency" as const, target: "currency", acceptedValue: "USD" }]]]) };
    assert.deepEqual(validateProvenance(args), []);
    assert.ok(validateProvenance({ ...args, provenance: [{ ...provenance, location: { ...provenance.location, columns: [0] }, sourceLexemes: ["USD"] }] }).some((issue) => issue.code === "provenance-invalid"));
  });

  it("rejects malformed caller-supplied confirmation indexes without throwing", () => {
    const mapping = spec(); const artifactDigest = "d".repeat(64); const mappingDigest = mappingSpecificationDigest(mapping);
    const provenance = { version: 1 as const, provenanceRef: "p:price", target: "price", location: { artifactDigest, sourceOrdinal: 0, line: 1, columns: [4] }, sourceLexemes: ["100"], normalizedValue: "100", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [] };
    const base = { provenance: [provenance], confirmations: [] as MappingConfirmation[], artifactDigests: new Set([artifactDigest]), schemaFingerprint: mapping.schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: mapping, sourceColumnCount: 5, expectedPreset: null, confirmationRefsByTarget: new Map<string, Set<string>>() };
    const badRefs = new Map([["price", "not-a-set"]]);
    assert.doesNotThrow(() => validateProvenance({ ...base, confirmationRefsByTarget: badRefs as never }));
    assert.ok(validateProvenance({ ...base, confirmationRefsByTarget: badRefs as never }).length > 0);
    const badExpectations = new Map([["price", [null]]]);
    assert.doesNotThrow(() => validateProvenance({ ...base, confirmationExpectationsByTarget: badExpectations as never }));
    assert.ok(validateProvenance({ ...base, confirmationExpectationsByTarget: badExpectations as never }).length > 0);
  });
});

describe("Phase 2 final runtime, readiness, and provenance corrections", () => {
  const headers = ["Time", "Symbol", "Action", "Qty", "Price", "Currency"];
  const check = (mapping: GenericMappingSpecification, extra: MappingConfirmation[] = []) => validateMappingSpecification({ specification: mapping, headers, structuralFingerprint: mapping.schemaFingerprint, confirmations: [...confirmations(mapping), ...extra] });
  const confirmConstant = (mapping: GenericMappingSpecification, target: string, value: string): MappingConfirmation => ({ ...confirmations(mapping)[0]!, confirmationRef: `constant:${target}`, kind: "mapping", target, acceptedValue: value });
  const provenanceArgs = (mapping: GenericMappingSpecification, provenance: Record<string, unknown>, confirmationsForValue: MappingConfirmation[] = []) => ({
    provenance: [provenance] as never,
    confirmations: confirmationsForValue,
    artifactDigests: new Set(["e".repeat(64)]),
    schemaFingerprint: mapping.schemaFingerprint,
    mappingDigest: mappingSpecificationDigest(mapping),
    mappingRevision: 1,
    mappingSpecification: mapping,
    sourceColumnCount: 6,
    expectedPreset: null,
    confirmationRefsByTarget: new Map<string, Set<string>>(),
    confirmationExpectationsByTarget: new Map(),
  });

  it("rejects nested accessors and malformed confirmation/provenance references without coercion or throws", () => {
    const mapping = spec();
    let nestedGetterCalls = 0;
    mapping.time = Object.defineProperty({ format: mapping.time.format, formatConfirmationRef: mapping.time.formatConfirmationRef, dstFold: mapping.time.dstFold }, "timezone", {
      enumerable: true,
      get() { nestedGetterCalls += 1; throw new Error("must not execute"); },
    }) as never;
    assert.doesNotThrow(() => resolveMappedTimestamp("2026-01-02 12:00:00", mapping));
    assert.equal(resolveMappedTimestamp("2026-01-02 12:00:00", mapping), null);
    assert.equal(nestedGetterCalls, 0);

    const validMapping = spec(); const mappingDigest = mappingSpecificationDigest(validMapping);
    const baseConfirmation = confirmations(validMapping)[0]!;
    const invalidConfirmation = { ...baseConfirmation, confirmationRef: 123 };
    assert.doesNotThrow(() => validateMappingConfirmations({ confirmations: [invalidConfirmation] as never, schemaFingerprint: validMapping.schemaFingerprint, mappingDigest, mappingRevision: 1 }));
    assert.ok(validateMappingConfirmations({ confirmations: [invalidConfirmation] as never, schemaFingerprint: validMapping.schemaFingerprint, mappingDigest, mappingRevision: 1 }).issues.some((issue) => issue.code === "confirmation-invalid"));

    const base = { version: 1, provenanceRef: "p:runtime", target: "price", location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [4] }, sourceLexemes: ["100"], normalizedValue: "100", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [] };
    for (const malformed of [{ ...base, provenanceRef: 123 }, { ...base, confirmationRefs: [Object.create(null)] }]) {
      assert.doesNotThrow(() => validateProvenance(provenanceArgs(validMapping, malformed)));
      assert.ok(validateProvenance(provenanceArgs(validMapping, malformed)).some((issue) => issue.code === "provenance-invalid"));
    }
  });

  it("uses one semantic interpreter for transformed constants, timestamp formats, and DST fold defaults", () => {
    const unit = spec();
    unit.entries = unit.entries.map((entry) => entry.target === "quantityUnit" ? { ...entry, input: { kind: "constant", value: "SHARES", confirmationRef: "constant:quantityUnit" }, transforms: [{ kind: "lowercase" }] } : entry);
    const unitConfirmation = confirmConstant(unit, "quantityUnit", "SHARES");
    assert.ok(!check(unit, [unitConfirmation]).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "quantityUnit"));

    for (const fold of ["earlier", "later"] as const) {
      const mapping = spec();
      mapping.time = { ...mapping.time, dstFold: fold, dstFoldConfirmationRef: `c:fold:${fold}` };
      const common = confirmations(mapping)[0]!;
      const foldConfirmation: MappingConfirmation = { ...common, confirmationRef: `c:fold:${fold}`, kind: "timezone", target: "timestamp.dstFold", acceptedValue: fold };
      assert.ok(!validateMappingSpecification({ specification: mapping, headers, structuralFingerprint: mapping.schemaFingerprint, confirmations: [...confirmations(mapping), foldConfirmation] }).some((issue) => issue.target === "timestamp"));
      assert.equal(resolveMappedTimestamp("2026-01-02 12:00:00", mapping)?.instant, "2026-01-02T12:00:00Z");
    }

    const dateOnly = spec();
    dateOnly.time = { ...dateOnly.time, format: "yyyy-MM-dd" };
    assert.equal(resolveMappedTimestamp("2026-01-02", dateOnly), null);
    assert.equal(resolveMappedTimestamp("2026-01-02 12:00:00", dateOnly), null);
  });

  it("derives mandatory confirmations from the exact mapping and rejects duplicate or impossible provenance", () => {
    const constantPrice = spec();
    constantPrice.entries = constantPrice.entries.map((entry) => entry.target === "price" ? { ...entry, input: { kind: "constant", value: "100", confirmationRef: "constant:price" }, transforms: [] } : entry);
    const priceDigest = mappingSpecificationDigest(constantPrice);
    const priceProvenance = { version: 1, provenanceRef: "p:constant-price", target: "price", location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [] }, sourceLexemes: [], normalizedValue: "100", mapping: { digest: priceDigest, version: 1 }, preset: null, confirmationRefs: [] };
    assert.ok(validateProvenance(provenanceArgs(constantPrice, priceProvenance)).some((issue) => issue.code === "reference-missing"));

    const duplicate = structuredClone(constantPrice);
    duplicate.entries = [...duplicate.entries, structuredClone(duplicate.entries.find((entry) => entry.target === "price")!)];
    const duplicateProvenance = { ...priceProvenance, mapping: { digest: mappingSpecificationDigest(duplicate), version: 1 } };
    assert.ok(validateProvenance(provenanceArgs(duplicate, duplicateProvenance)).some((issue) => issue.code === "provenance-invalid"));

    const quantity = spec(); const quantityDigest = mappingSpecificationDigest(quantity);
    const zero = { version: 1, provenanceRef: "p:zero", target: "quantity", location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [3] }, sourceLexemes: ["0"], normalizedValue: "0", mapping: { digest: quantityDigest, version: 1 }, preset: null, confirmationRefs: [] };
    assert.ok(validateProvenance(provenanceArgs(quantity, zero)).some((issue) => issue.code === "provenance-invalid"));

    const symbol = spec();
    symbol.entries = symbol.entries.map((entry) => entry.target === "instrument.symbol" ? { ...entry, input: { kind: "constant", value: "aapl", confirmationRef: "constant:symbol" }, transforms: [{ kind: "uppercase" }] } : entry);
    const symbolDigest = mappingSpecificationDigest(symbol);
    const symbolConfirmation = { ...confirmConstant(symbol, "instrument.symbol", "aapl"), confirmationRef: "constant:symbol" };
    const symbolProvenance = { version: 1, provenanceRef: "p:symbol", target: "instrument.symbol", location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [] }, sourceLexemes: [], normalizedValue: "AAPL", mapping: { digest: symbolDigest, version: 1 }, preset: null, confirmationRefs: [symbolConfirmation.confirmationRef] };
    assert.deepEqual(validateProvenance(provenanceArgs(symbol, symbolProvenance, [symbolConfirmation])), []);
  });
});

describe("Phase 2 Astra remaining correction contract", () => {
  const provenanceArgs = (mapping: GenericMappingSpecification, provenance: unknown, decisions: MappingConfirmation[] = [], restrictions = new Map<string, Set<string>>(), expectations = new Map()) => ({
    provenance: [provenance] as never,
    confirmations: decisions,
    artifactDigests: new Set(["e".repeat(64)]),
    schemaFingerprint: mapping.schemaFingerprint,
    mappingDigest: mappingSpecificationDigest(mapping),
    mappingRevision: 1,
    mappingSpecification: mapping,
    sourceColumnCount: 6,
    expectedPreset: null,
    confirmationRefsByTarget: restrictions,
    confirmationExpectationsByTarget: expectations,
  });

  it("fully decodes public interpretation and provenance records before semantic access", () => {
    assert.doesNotThrow(() => interpretMappedValue({ target: "timestamp.date", rawValue: "2026-01-02", transforms: [], specification: {} as never }));
    assert.equal(interpretMappedValue({ target: "timestamp.date", rawValue: "2026-01-02", transforms: [], specification: {} as never }), null);

    const mapping = spec(); const mappingDigest = mappingSpecificationDigest(mapping);
    const base = { version: 1, provenanceRef: "p:runtime-shape", target: "price", location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [4] }, sourceLexemes: ["100"], normalizedValue: "100", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: [] };
    const malformed = [
      { ...base, location: { ...base.location, artifactDigest: Object.create(null) } },
      { ...base, confirmationRefs: null },
      { ...base, confirmationRefs: {} },
      { ...base, sourceLexemes: null },
      { ...base, location: { ...base.location, columns: null } },
    ];
    for (const record of malformed) {
      assert.doesNotThrow(() => validateProvenance(provenanceArgs(mapping, record)));
      assert.ok(validateProvenance(provenanceArgs(mapping, record)).some((issue) => issue.code === "provenance-invalid"));
    }
  });

  it("uses the combined strict timestamp interpreter for split twelve-hour offset values", () => {
    const mapping = spec();
    mapping.time = { format: "yyyy-MM-dd hh:mm:ss aXXX", formatConfirmationRef: "c:date", timezone: { kind: "from-source" }, dstFold: "require-per-value" };
    mapping.entries = [
      ...mapping.entries.filter((entry) => entry.target !== "timestamp"),
      { target: "timestamp.date", input: { kind: "constant", value: "2026-01-02", confirmationRef: "c:split-date" }, transforms: [], optional: false },
      { target: "timestamp.time", input: { kind: "constant", value: "01:30:00 PM+00:00", confirmationRef: "c:split-time" }, transforms: [], optional: false },
    ];
    const common = { version: 1 as const, schemaFingerprint: mapping.schemaFingerprint, mappingDigest: mappingSpecificationDigest(mapping), mappingRevision: 1, context: null, confirmedAt: "2026-01-01T00:00:00Z" };
    const decisions = [
      ...confirmations(mapping),
      { ...common, confirmationRef: "c:split-date", kind: "mapping" as const, target: "timestamp.date", acceptedValue: "2026-01-02" },
      { ...common, confirmationRef: "c:split-time", kind: "mapping" as const, target: "timestamp.time", acceptedValue: "01:30:00 PM+00:00" },
    ];
    const issues = validateMappingSpecification({ specification: mapping, headers: ["Time", "Symbol", "Action", "Qty", "Price", "Currency"], structuralFingerprint: mapping.schemaFingerprint, confirmations: decisions });
    assert.ok(!issues.some((issue) => issue.code === "mapping-transform-invalid" && issue.target?.startsWith("timestamp")));
    assert.equal(resolveMappedTimestamp("2026-01-02 01:30:00 PM+00:00", mapping)?.instant, "2026-01-02T13:30:00Z");
    for (const [clock, instant] of [["12:00:00 AM+00:00", "2026-01-02T00:00:00Z"], ["12:00:00 PM+00:00", "2026-01-02T12:00:00Z"]] as const) {
      assert.equal(interpretMappedValue({ target: "timestamp.time", rawValue: clock, transforms: [], specification: mapping }), clock);
      assert.equal(resolveMappedTimestamp(`2026-01-02 ${clock}`, mapping)?.instant, instant);
    }
    assert.equal(interpretMappedValue({ target: "timestamp.time", rawValue: "13:00:00 PM+00:00", transforms: [], specification: mapping }), null);

    const gap = structuredClone(mapping);
    gap.time = { format: "yyyy-MM-dd HH:mm:ss", formatConfirmationRef: "c:date", timezone: { kind: "confirmed", value: "America/New_York", confirmationRef: "c:tz" }, dstFold: "require-per-value" };
    gap.entries = gap.entries.map((entry) => entry.target === "timestamp.date" && entry.input.kind === "constant" ? { ...entry, input: { ...entry.input, value: "2026-03-08" } } : entry.target === "timestamp.time" && entry.input.kind === "constant" ? { ...entry, input: { ...entry.input, value: "02:30:00" } } : entry);
    const gapCommon = { ...common, mappingDigest: mappingSpecificationDigest(gap) };
    const gapDecisions = confirmations(gap).map((decision) => decision.kind === "timezone" && decision.target === "timestamp.timezone" ? { ...decision, acceptedValue: "America/New_York" } : decision);
    gapDecisions.push({ ...gapCommon, confirmationRef: "c:split-date", kind: "mapping", target: "timestamp.date", acceptedValue: "2026-03-08" }, { ...gapCommon, confirmationRef: "c:split-time", kind: "mapping", target: "timestamp.time", acceptedValue: "02:30:00" });
    assert.ok(validateMappingSpecification({ specification: gap, headers: ["Time", "Symbol", "Action", "Qty", "Price", "Currency"], structuralFingerprint: gap.schemaFingerprint, confirmations: gapDecisions }).some((issue) => issue.code === "mapping-transform-invalid" && issue.target === "timestamp"));
  });

  it("derives fee and external identifier authority from the mapping rather than caller assertions", () => {
    const fee = spec();
    fee.entries = [...fee.entries, { target: "financial.executionFee", input: { kind: "column", ordinal: 4, header: "Price" }, transforms: [], optional: true }];
    fee.financialSemantics = [{ target: "financial.executionFee", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete" }];
    fee.feeSemantics = { sign: "cost-positive", includes: "total-execution-cost" };
    const feeProvenance = { version: 1, provenanceRef: "p:fee", target: "financial.executionFee", location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [4] }, sourceLexemes: ["1"], normalizedValue: "1", mapping: { digest: mappingSpecificationDigest(fee), version: 1 }, preset: null, confirmationRefs: [] };
    assert.ok(validateProvenance(provenanceArgs(fee, feeProvenance)).some((issue) => issue.code === "reference-missing"));

    const arbitrary: MappingConfirmation = { version: 1, confirmationRef: "c:invented", kind: "fee-semantics", target: "financial", context: null, schemaFingerprint: fee.schemaFingerprint, mappingDigest: mappingSpecificationDigest(fee), mappingRevision: 1, acceptedValue: "invented", confirmedAt: "2026-01-01T00:00:00Z" };
    const withArbitrary = { ...feeProvenance, confirmationRefs: [arbitrary.confirmationRef] };
    assert.ok(validateProvenance(provenanceArgs(fee, withArbitrary, [arbitrary], new Map([["financial.executionFee", new Set([arbitrary.confirmationRef])]]), new Map([["financial.executionFee", [{ kind: "fee-semantics", target: "financial", acceptedValue: "invented" }]]]))).some((issue) => issue.code === "reference-missing"));

    const authorizedFee = structuredClone(fee);
    authorizedFee.feeSemantics.confirmationRef = "c:fee";
    const authorizedFeeDigest = mappingSpecificationDigest(authorizedFee);
    const feeDecision: MappingConfirmation = { version: 1, confirmationRef: "c:fee", kind: "fee-semantics", target: "financial", context: null, schemaFingerprint: authorizedFee.schemaFingerprint, mappingDigest: authorizedFeeDigest, mappingRevision: 1, acceptedValue: digest({ sign: authorizedFee.feeSemantics.sign, includes: authorizedFee.feeSemantics.includes }), confirmedAt: "2026-01-01T00:00:00Z" };
    const authorizedFeeProvenance = { ...feeProvenance, mapping: { digest: authorizedFeeDigest, version: 1 }, confirmationRefs: [feeDecision.confirmationRef] };
    assert.deepEqual(validateProvenance(provenanceArgs(authorizedFee, authorizedFeeProvenance, [feeDecision])), []);

    const external = spec();
    external.entries = [...external.entries, { target: "external.executionId", input: { kind: "column", ordinal: 4, header: "Price" }, transforms: [], optional: true }];
    const externalProvenance = { version: 1, provenanceRef: "p:external", target: "external.executionId", location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [4] }, sourceLexemes: ["execution-1"], normalizedValue: "execution-1", mapping: { digest: mappingSpecificationDigest(external), version: 1 }, preset: null, confirmationRefs: [] };
    assert.ok(validateProvenance(provenanceArgs(external, externalProvenance)).some((issue) => issue.code === "reference-missing"));

    const authorizedExternal = structuredClone(external);
    authorizedExternal.externalIdentifiers = { execution: { issuer: "broker", scope: "account", confirmationRef: "c:external" } };
    const authorizedExternalDigest = mappingSpecificationDigest(authorizedExternal);
    const externalDecision: MappingConfirmation = { version: 1, confirmationRef: "c:external", kind: "external-identifier", target: "external.executionId", context: null, schemaFingerprint: authorizedExternal.schemaFingerprint, mappingDigest: authorizedExternalDigest, mappingRevision: 1, acceptedValue: digest({ issuer: "broker", scope: "account" }), confirmedAt: "2026-01-01T00:00:00Z" };
    const authorizedExternalProvenance = { ...externalProvenance, mapping: { digest: authorizedExternalDigest, version: 1 }, confirmationRefs: [externalDecision.confirmationRef] };
    assert.deepEqual(validateProvenance(provenanceArgs(authorizedExternal, authorizedExternalProvenance, [externalDecision])), []);
  });
});

describe("Phase 2 final authority and runtime-boundary corrections", () => {
  const headers = ["Time", "Symbol", "Action", "Qty", "Price", "Currency"];
  const originAuthority = (mapping: GenericMappingSpecification) => mapping.origin.kind === "generic"
    ? { revision: 1, preset: null }
    : mapping.origin.kind === "saved-mapping"
      ? { revision: mapping.origin.mappingVersion, preset: null }
      : { revision: mapping.origin.presetVersion, preset: { id: mapping.origin.presetId, version: mapping.origin.presetVersion } };
  const priceProvenance = (mapping: GenericMappingSpecification, revision: number, preset: { id: string; version: number } | null = null) => ({
    version: 1 as const,
    provenanceRef: "p:price-authority",
    target: "price",
    location: { artifactDigest: "e".repeat(64), sourceOrdinal: 0, line: 1, columns: [4] },
    sourceLexemes: ["100"],
    normalizedValue: "100",
    mapping: { digest: mappingSpecificationDigest(mapping), version: revision },
    preset,
    confirmationRefs: [] as string[],
  });
  const provenanceArgs = (mapping: GenericMappingSpecification, provenance: unknown, revision: number, preset: { id: string; version: number } | null, decisions: MappingConfirmation[] = []) => ({
    provenance: [provenance] as never,
    confirmations: decisions,
    artifactDigests: new Set(["e".repeat(64)]),
    schemaFingerprint: mapping.schemaFingerprint,
    mappingDigest: mappingSpecificationDigest(mapping),
    mappingRevision: revision,
    mappingSpecification: mapping,
    sourceColumnCount: 6,
    expectedPreset: preset,
    confirmationRefsByTarget: new Map<string, Set<string>>(),
    confirmationExpectationsByTarget: new Map(),
  });

  it("fully decodes scalar bindings at mapping, confirmation, and provider-preset boundaries", () => {
    const mapping = spec();
    mapping.schemaFingerprint = Object.create(null) as never;
    assert.doesNotThrow(() => validateMappingSpecification({ specification: mapping, headers, structuralFingerprint: "a".repeat(64), confirmations: [] }));
    assert.ok(validateMappingSpecification({ specification: mapping, headers, structuralFingerprint: "a".repeat(64), confirmations: [] }).some((issue) => issue.code === "mapping-runtime-invalid"));

    const sharedFingerprint = Object.create(null);
    const malformedConfirmation = { ...confirmations(spec())[0]!, schemaFingerprint: sharedFingerprint };
    assert.doesNotThrow(() => validateMappingConfirmations({ confirmations: [malformedConfirmation] as never, schemaFingerprint: sharedFingerprint as never, mappingDigest: "b".repeat(64), mappingRevision: 1 }));
    assert.ok(validateMappingConfirmations({ confirmations: [malformedConfirmation] as never, schemaFingerprint: sharedFingerprint as never, mappingDigest: "b".repeat(64), mappingRevision: 1 }).issues.some((issue) => issue.code === "confirmation-invalid"));

    const providerMapping = spec();
    providerMapping.origin = { kind: "provider-preset", presetId: "provider", presetVersion: 1 };
    const malformedPreset = { version: 1, presetId: Object.create(null), presetVersion: 1, structuralSchemaFingerprints: [providerMapping.schemaFingerprint], specification: providerMapping };
    assert.doesNotThrow(() => validateProviderMappingPreset(malformedPreset as never));
    assert.ok(validateProviderMappingPreset(malformedPreset as never).some((issue) => issue.code === "mapping-runtime-invalid"));

    let getterCalls = 0;
    const accessorPreset = Object.defineProperty({ version: 1, presetVersion: 1, structuralSchemaFingerprints: [providerMapping.schemaFingerprint], specification: providerMapping }, "presetId", { enumerable: true, get() { getterCalls += 1; throw new Error("must not execute"); } });
    assert.doesNotThrow(() => validateProviderMappingPreset(accessorPreset as never));
    assert.equal(getterCalls, 0);
  });

  it("rejects invalid external identifier namespaces through provenance for every mapping origin", () => {
    const origins: GenericMappingSpecification["origin"][] = [
      { kind: "generic" },
      { kind: "saved-mapping", mappingId: "saved-one", mappingVersion: 2 },
      { kind: "provider-preset", presetId: "provider-one", presetVersion: 3 },
    ];
    const invalidNamespaces: Array<{ issuer: unknown; scope: unknown }> = [
      { issuer: "", scope: "account" },
      { issuer: "   ", scope: "account" },
      { issuer: "bad issuer", scope: "account" },
      { issuer: "x".repeat(161), scope: "account" },
      { issuer: 42, scope: "account" },
      { issuer: "broker", scope: "" },
      { issuer: "broker", scope: "   " },
      { issuer: "broker", scope: "bad scope" },
      { issuer: "broker", scope: "x".repeat(161) },
      { issuer: "broker", scope: 42 },
    ];
    for (const origin of origins) for (const namespace of invalidNamespaces) {
      const mapping = spec();
      mapping.origin = origin;
      mapping.entries = [...mapping.entries, { target: "external.executionId", input: { kind: "column", ordinal: 4, header: "Price" }, transforms: [], optional: true }];
      mapping.externalIdentifiers = { execution: { ...namespace, confirmationRef: "c:external" } as never };
      const authority = originAuthority(mapping);
      const record = { ...priceProvenance(mapping, authority.revision, authority.preset), provenanceRef: "p:external-namespace", target: "external.executionId", sourceLexemes: ["execution-1"], normalizedValue: "execution-1", confirmationRefs: ["c:external"] };
      const decision: MappingConfirmation = { version: 1, confirmationRef: "c:external", kind: "external-identifier", target: "external.executionId", context: null, schemaFingerprint: mapping.schemaFingerprint, mappingDigest: mappingSpecificationDigest(mapping), mappingRevision: authority.revision, acceptedValue: digest(namespace), confirmedAt: "2026-01-01T00:00:00Z" };
      assert.ok(validateProvenance(provenanceArgs(mapping, record, authority.revision, authority.preset, [decision])).length > 0, `${origin.kind} accepted ${JSON.stringify(namespace)}`);
    }
  });

  it("accepts valid named and null external identifier scopes without weakening the legacy gate", () => {
    const origins: GenericMappingSpecification["origin"][] = [
      { kind: "generic" },
      { kind: "saved-mapping", mappingId: "saved-one", mappingVersion: 2 },
      { kind: "provider-preset", presetId: "provider-one", presetVersion: 3 },
    ];
    for (const origin of origins) for (const scope of ["account", null] as const) {
      const mapping = spec();
      mapping.origin = origin;
      mapping.entries = [...mapping.entries, { target: "external.executionId", input: { kind: "column", ordinal: 4, header: "Price" }, transforms: [], optional: true }];
      mapping.externalIdentifiers = { execution: { issuer: "broker", scope, confirmationRef: "c:external" } };
      const authority = originAuthority(mapping);
      const record = { ...priceProvenance(mapping, authority.revision, authority.preset), provenanceRef: "p:external-valid", target: "external.executionId", sourceLexemes: ["execution-1"], normalizedValue: "execution-1", confirmationRefs: ["c:external"] };
      const decision: MappingConfirmation = { version: 1, confirmationRef: "c:external", kind: "external-identifier", target: "external.executionId", context: null, schemaFingerprint: mapping.schemaFingerprint, mappingDigest: mappingSpecificationDigest(mapping), mappingRevision: authority.revision, acceptedValue: digest({ issuer: "broker", scope }), confirmedAt: "2026-01-01T00:00:00Z" };
      assert.deepEqual(validateProvenance(provenanceArgs(mapping, record, authority.revision, authority.preset, [decision])), []);
    }
  });

  it("derives saved-mapping revision authority from the mapping origin", () => {
    const mapping = spec();
    mapping.origin = { kind: "saved-mapping", mappingId: "saved-one", mappingVersion: 2 };
    const stale = priceProvenance(mapping, 1);
    assert.ok(validateProvenance(provenanceArgs(mapping, stale, 1, null)).some((issue) => issue.code === "provenance-invalid"));

    const financial = structuredClone(mapping);
    financial.entries = [...financial.entries, { target: "financial.executionFee", input: { kind: "column", ordinal: 4, header: "Price" }, transforms: [], optional: true }];
    financial.financialSemantics = [{ target: "financial.executionFee", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete" }];
    const staleDecision: MappingConfirmation = { version: 1, confirmationRef: "c:fee", kind: "fee-semantics", target: "financial", context: null, schemaFingerprint: financial.schemaFingerprint, mappingDigest: mappingSpecificationDigest(financial), mappingRevision: 1, acceptedValue: digest({ sign: financial.feeSemantics.sign, includes: financial.feeSemantics.includes }), confirmedAt: "2026-01-01T00:00:00Z" };
    const staleFinancial = { ...priceProvenance(financial, 1), provenanceRef: "p:stale-fee", target: "financial.executionFee", sourceLexemes: ["1"], normalizedValue: "1", confirmationRefs: ["c:fee"] };
    assert.ok(validateProvenance(provenanceArgs(financial, staleFinancial, 1, null, [staleDecision])).some((issue) => issue.code === "provenance-invalid"));

    const current = priceProvenance(mapping, 2);
    assert.deepEqual(validateProvenance(provenanceArgs(mapping, current, 2, null)), []);
  });

  it("derives provider preset identity and version from the mapping origin", () => {
    const mapping = spec();
    mapping.origin = { kind: "provider-preset", presetId: "real-preset", presetVersion: 3 };
    const wrongPreset = { id: "wrong-preset", version: 1 };
    const wrong = priceProvenance(mapping, 1, wrongPreset);
    assert.ok(validateProvenance(provenanceArgs(mapping, wrong, 1, wrongPreset)).some((issue) => issue.code === "provenance-invalid"));
    assert.ok(validateProvenance(provenanceArgs(mapping, priceProvenance(mapping, 3, null), 3, null)).some((issue) => issue.code === "provenance-invalid"));
    assert.ok(validateProvenance(provenanceArgs(mapping, priceProvenance(mapping, 3, { id: "real-preset", version: 2 }), 3, { id: "real-preset", version: 2 })).some((issue) => issue.code === "provenance-invalid"));
    assert.ok(validateProvenance(provenanceArgs(mapping, priceProvenance(mapping, 3, { id: "substitute", version: 3 }), 3, { id: "substitute", version: 3 })).some((issue) => issue.code === "provenance-invalid"));

    const currentPreset = { id: "real-preset", version: 3 };
    assert.deepEqual(validateProvenance(provenanceArgs(mapping, priceProvenance(mapping, 3, currentPreset), 3, currentPreset)), []);
    const generic = spec();
    assert.deepEqual(validateProvenance(provenanceArgs(generic, priceProvenance(generic, 1), 1, null)), []);
  });
});
