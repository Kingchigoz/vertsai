import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { digest, sourceEventIdentities } from "../lib/trading/import/event-identity.ts";
import { known, type CanonicalExecutionEvent, type CanonicalSourceEventCandidate } from "../lib/trading/import/canonical.ts";
import { validateCanonicalExecutionCandidate } from "../lib/trading/import/canonical-validation.ts";
import { resolveCanonicalTimestamp } from "../lib/trading/import/time-contract.ts";
import {
  additiveFinancialObservations,
  sumKnownAmounts,
  validateFinancialObservations,
  type FinancialObservation,
} from "../lib/trading/import/financial-observations.ts";
import { financialAllocationDigest, financialGroupIdentity, validateFinancialGroups, type CanonicalFinancialGroup, type FinancialGroupMemberContext } from "../lib/trading/import/financial-groups.ts";
import {
  actionSemanticsDigest,
  mappingSpecificationDigest,
  resolveMappedAction,
  validateSavedMappingDefinition,
  validateProviderMappingPreset,
  validateMappingSpecification,
  type GenericMappingSpecification,
} from "../lib/trading/import/mapping-spec.ts";
import {
  fingerprintSourceSchema,
  schemaReuseDecision,
} from "../lib/trading/import/schema-fingerprint.ts";
import { validateProvenance, type MappingConfirmation } from "../lib/trading/import/provenance.ts";
import { bridgeCanonicalExecutionsToLegacy } from "../lib/trading/import/legacy-bridge.ts";

const timestamp = (() => {
  const result = resolveCanonicalTimestamp({ kind: "offset", value: "2026-09-27T10:15:30.123-06:00" });
  assert.ok(result.ok);
  return result.value;
})();

function candidate(overrides: Partial<CanonicalSourceEventCandidate> = {}): CanonicalSourceEventCandidate {
  return {
    version: 1,
    eventRef: "event:1",
    eventKind: "execution",
    ordering: { sequence: 0, sourceOrdinal: 0 },
    timestamp: known(timestamp),
    instrument: known({
      market: "stocks",
      symbol: "AAPL",
      venue: { state: "missing" },
      securityId: { state: "missing" },
      settlementCurrency: known("USD"),
    }),
    action: known({ side: "buy", positionEffect: "unspecified" }),
    quantity: known("10"),
    quantityUnit: known("shares"),
    price: known({ value: "100.25", denomination: known({ kind: "currency", code: "USD" }) }),
    externalIdentifiers: [],
    financialObservationRefs: ["fee:1"],
    provenanceRefs: [],
    origin: { kind: "generic" },
    ...overrides,
  };
}
function canonicalCandidate(overrides: Partial<CanonicalSourceEventCandidate> = {}): CanonicalExecutionEvent {
  const result = validateCanonicalExecutionCandidate(candidate(overrides));
  assert.equal(result.status, "valid");
  if (result.status !== "valid") throw new Error("test canonical event is invalid");
  return result.value;
}

function observation(overrides: Partial<FinancialObservation> = {}): FinancialObservation {
  return {
    version: 1,
    observationRef: "fee:1",
    factRef: "fee-total",
    relationship: "total",
    metric: "total-execution-cost",
    scope: { kind: "execution", eventRef: "event:1" },
    amount: known({ value: "1.25", denomination: { kind: "currency", code: "USD" } }),
    basis: "source-reported",
    authority: "authoritative",
    completeness: "complete",
    includesObservationRefs: [],
    provenanceRefs: [],
    ...overrides,
  };
}

function mapping(): GenericMappingSpecification {
  return {
    version: 1,
    schemaFingerprint: "a".repeat(64),
    origin: { kind: "generic" },
    entries: [
      { target: "timestamp", input: { kind: "column", ordinal: 0, header: "Time" }, transforms: [{ kind: "trim" }], optional: false },
      { target: "instrument.market", input: { kind: "constant", value: "stocks", confirmationRef: "confirm:market" }, transforms: [], optional: false },
      { target: "instrument.symbol", input: { kind: "column", ordinal: 1, header: "Symbol" }, transforms: [{ kind: "uppercase" }], optional: false },
      { target: "action", input: { kind: "column", ordinal: 2, header: "Action" }, transforms: [{ kind: "trim" }], optional: false },
      { target: "quantity", input: { kind: "column", ordinal: 3, header: "Qty" }, transforms: [{ kind: "canonical-decimal", decimalSeparator: ".", groupingSeparator: "," }], optional: false },
      { target: "price", input: { kind: "column", ordinal: 4, header: "Price" }, transforms: [{ kind: "canonical-decimal", decimalSeparator: ".", groupingSeparator: "," }], optional: false },
      { target: "quantityUnit", input: { kind: "constant", value: "shares", confirmationRef: "confirm:unit" }, transforms: [], optional: false },
    ],
    ignoredColumns: [],
    ordering: { sourceOrdinal: "row-order", equalTimestamp: "preserve-source-order" },
    action: {
      mappings: [
        { sourceValue: "BOT", side: "buy", positionEffect: "unspecified" },
        { sourceValue: "SLD", side: "sell", positionEffect: "unspecified" },
      ],
      quantitySign: "unsigned",
      contradiction: "block",
      confirmationRef: "confirm:action",
    },
    time: { format: "yyyy-MM-dd HH:mm:ss", formatConfirmationRef: "confirm:date", timezone: { kind: "confirmed", value: "America/New_York", confirmationRef: "confirm:tz" }, dstFold: "require-per-value" },
    currency: { source: "file", value: "USD", confirmationRef: "confirm:currency", allowMixed: false, fx: "none" },
    feeSemantics: { sign: "cost-positive", includes: "total-execution-cost", confirmationRef: "confirm:fee" },
  };
}

function mappingConfirmations(spec: GenericMappingSpecification): MappingConfirmation[] {
  const mappingDigest = mappingSpecificationDigest(spec);
  const common = { version: 1 as const, schemaFingerprint: spec.schemaFingerprint, mappingDigest, mappingRevision: 1, context: null, confirmedAt: "2026-09-27T00:00:00Z" };
  return [
    { ...common, confirmationRef: "confirm:action", kind: "action-semantics", target: "action", acceptedValue: actionSemanticsDigest(spec.action) },
    { ...common, confirmationRef: "confirm:date", kind: "date-format", target: "timestamp", acceptedValue: spec.time.format },
    { ...common, confirmationRef: "confirm:tz", kind: "timezone", target: "timestamp.timezone", acceptedValue: spec.time.timezone.kind === "confirmed" ? spec.time.timezone.value : "from-source" },
    { ...common, confirmationRef: "confirm:currency", kind: "currency", target: "currency", acceptedValue: spec.currency.value ?? "row" },
    { ...common, confirmationRef: "confirm:fee", kind: "fee-semantics", target: "financial", acceptedValue: digest({ sign: spec.feeSemantics.sign, includes: spec.feeSemantics.includes }) },
    { ...common, confirmationRef: "confirm:market", kind: "mapping", target: "instrument.market", acceptedValue: "stocks" },
    { ...common, confirmationRef: "confirm:unit", kind: "mapping", target: "quantityUnit", acceptedValue: "shares" },
  ];
}

describe("Phase 2 canonical evidence and validation", () => {
  it("distinguishes missing, unknown, malformed, and known zero", () => {
    const missing = validateCanonicalExecutionCandidate(candidate({ quantity: { state: "missing" } }));
    const unknown = validateCanonicalExecutionCandidate(candidate({ quantity: { state: "unknown", reason: "not supplied" } }));
    const malformed = validateCanonicalExecutionCandidate(candidate({ quantity: { state: "malformed", reason: "not numeric" } }));
    const zero = validateCanonicalExecutionCandidate(candidate({ quantity: known("0") }));
    assert.equal(missing.status, "insufficient");
    assert.equal(unknown.status, "needs-input");
    assert.equal(malformed.status, "invalid");
    assert.equal(zero.status, "invalid", "zero is an actual value and is invalid as execution quantity, not missing");
  });

  it("keeps distinct derivatives contracts distinct and gates them at the legacy bridge", () => {
    const optionA = candidate({ instrument: known({ market: "options", symbol: known("AAPL260116C00100000"), underlying: "AAPL", expiry: "2026-01-16", strike: "100", right: "call", multiplier: known("100"), settlementCurrency: known("USD") }), quantityUnit: known("contracts") });
    const optionB = candidate({ instrument: known({ market: "options", symbol: known("AAPL260116C00105000"), underlying: "AAPL", expiry: "2026-01-16", strike: "105", right: "call", multiplier: known("100"), settlementCurrency: known("USD") }), quantityUnit: known("contracts") });
    const a = validateCanonicalExecutionCandidate(optionA);
    const b = validateCanonicalExecutionCandidate(optionB);
    assert.equal(a.status, "valid");
    assert.equal(b.status, "valid");
    assert.notEqual(digest(a.status === "valid" ? a.value.instrument : null), digest(b.status === "valid" ? b.value.instrument : null));
    if (a.status === "valid") {
      const bridged = bridgeCanonicalExecutionsToLegacy({ events: [a.value], observations: [observation()], financialGroups: [], context: { accountCurrency: "USD" } });
      assert.equal(bridged.ok, false);
      if (!bridged.ok) assert.equal(bridged.issues[0]!.code, "legacy-market-unsupported");
    }
  });

  it("validates the extension boundary for all declared asset classes", () => {
    const instruments: Array<[CanonicalSourceEventCandidate["instrument"], CanonicalSourceEventCandidate["quantityUnit"]]> = [
      [known({ market: "futures", symbol: known("ESZ6"), root: "ES", contractMonth: "2026-12", tickSize: known("0.25"), tickValue: known("12.5"), settlementCurrency: known("USD") }), known("contracts")],
      [known({ market: "forex", symbol: known("EUR/USD"), base: "EUR", quote: "USD", lotSize: known("100000") }), known("lots")],
      [known({ market: "cfds", symbol: known("US500"), underlyingKind: "index", underlyingSymbol: "SPX", contractSize: known("1"), settlementCurrency: known("USD") }), known("units")],
      [known({ market: "crypto", symbol: known("BTC/USD"), base: "BTC", quote: "USD", settlement: "spot", pnlModel: { state: "missing" } }), known("asset-units")],
    ];
    for (const [instrument, quantityUnit] of instruments) {
      assert.equal(validateCanonicalExecutionCandidate(candidate({ instrument, quantityUnit })).status, "valid");
    }
    assert.equal(validateCanonicalExecutionCandidate(candidate({ instrument: instruments[0]![0], quantityUnit: known("shares") })).status, "invalid");
  });
});

describe("Phase 2 time contract", () => {
  it("requires explicit offset or confirmed timezone and preserves nanoseconds", () => {
    const invalid = resolveCanonicalTimestamp({ kind: "offset", value: "2026-09-27 10:15:30" });
    assert.deepEqual(invalid.ok ? null : invalid.code, "timestamp-invalid");
    const exact = resolveCanonicalTimestamp({ kind: "offset", value: "2026-09-27T10:15:30.123456789+05:45" });
    assert.ok(exact.ok);
    if (exact.ok) {
      assert.equal(exact.value.precision, "nanosecond");
      assert.match(exact.value.instant, /\.123456789Z$/);
    }
  });

  it("rejects DST gaps and requires a fold decision", () => {
    const gap = resolveCanonicalTimestamp({ kind: "local", timezone: "America/New_York", value: { year: 2026, month: 3, day: 8, hour: 2, minute: 30, second: 0 } });
    assert.deepEqual(gap.ok ? null : gap.code, "local-time-nonexistent");
    const fold = resolveCanonicalTimestamp({ kind: "local", timezone: "America/New_York", value: { year: 2026, month: 11, day: 1, hour: 1, minute: 30, second: 0 } });
    assert.deepEqual(fold.ok ? null : fold.code, "local-time-ambiguous");
    const earlier = resolveCanonicalTimestamp({ kind: "local", timezone: "America/New_York", fold: "earlier", value: { year: 2026, month: 11, day: 1, hour: 1, minute: 30, second: 0 } });
    const later = resolveCanonicalTimestamp({ kind: "local", timezone: "America/New_York", fold: "later", value: { year: 2026, month: 11, day: 1, hour: 1, minute: 30, second: 0 } });
    assert.ok(earlier.ok && later.ok);
    if (earlier.ok && later.ok) assert.equal(BigInt(later.value.epochNanoseconds) - BigInt(earlier.value.epochNanoseconds), 3_600_000_000_000n);
  });

  it("detects a non-hour DST fold", () => {
    const fold = resolveCanonicalTimestamp({ kind: "local", timezone: "Australia/Lord_Howe", value: { year: 2026, month: 4, day: 5, hour: 1, minute: 45, second: 0 } });
    assert.deepEqual(fold.ok ? null : fold.code, "local-time-ambiguous");
    if (!fold.ok) assert.equal(fold.candidates?.length, 2);
  });

  it("rejects impossible calendar values and inconsistent serialized timestamps", () => {
    const invalid = resolveCanonicalTimestamp({ kind: "offset", value: "2026-02-29T25:00:00Z" });
    assert.deepEqual(invalid.ok ? null : invalid.code, "timestamp-invalid");
    assert.equal(validateCanonicalExecutionCandidate(candidate({ timestamp: known({ ...timestamp, epochNanoseconds: "1" }) })).status, "invalid");
  });
});

describe("Phase 2 financial observations and groups", () => {
  it("prevents total/component double counting and detects authoritative conflicts", () => {
    const commission = observation({ observationRef: "commission", factRef: "commission-charge", relationship: "charge", metric: "commission", amount: known({ value: "1", denomination: { kind: "currency", code: "USD" } }) });
    const total = observation({ amount: known({ value: "1", denomination: { kind: "currency", code: "USD" } }), includesObservationRefs: ["commission"] });
    const additive = additiveFinancialObservations([commission, total]);
    assert.ok(additive.ok);
    if (additive.ok) assert.deepEqual(additive.observations.map((item) => item.observationRef), ["fee:1"]);
    const conflict = additiveFinancialObservations([total, observation({ observationRef: "fee:2", amount: known({ value: "2", denomination: { kind: "currency", code: "USD" } }) })]);
    assert.equal(conflict.ok, false);
  });

  it("rejects negative canonical costs while allowing negative P&L", () => {
    const badCost = observation({ amount: known({ value: "-1", denomination: { kind: "currency", code: "USD" } }) });
    assert.ok(validateFinancialObservations([badCost]).some((issue) => issue.code === "amount-invalid"));
    const loss = observation({ metric: "reported-net-pnl", amount: known({ value: "-1", denomination: { kind: "currency", code: "USD" } }) });
    assert.deepEqual(validateFinancialObservations([loss]), []);
  });

  it("refuses mixed denominations rather than applying implicit FX", () => {
    const sum = sumKnownAmounts([
      { value: "1", denomination: { kind: "currency", code: "USD" } },
      { value: "1", denomination: { kind: "currency", code: "CAD" } },
    ]);
    assert.deepEqual(sum, { ok: false, reason: "denomination-mismatch" });
  });

  it("conserves exact allocations and refuses invented cross-day attribution", () => {
    const groupObservation = observation({ observationRef: "group:pnl", metric: "reported-net-pnl", scope: { kind: "financial-group", groupRef: "group:1" }, amount: known({ value: "10", denomination: { kind: "currency", code: "USD" } }) });
    const first = resolveCanonicalTimestamp({ kind: "offset", value: "2026-01-01T23:00:00Z" });
    const last = resolveCanonicalTimestamp({ kind: "offset", value: "2026-01-02T01:00:00Z" });
    assert.ok(first.ok && last.ok);
    if (!first.ok || !last.ok) return;
    const members: FinancialGroupMemberContext[] = [
      { kind: "execution", ref: "event:1", accountScope: "account:1", timestamp: first.value, tradingDay: "2026-01-01" },
      { kind: "execution", ref: "event:2", accountScope: "account:1", timestamp: last.value, tradingDay: "2026-01-02" },
    ];
    const draft: Omit<CanonicalFinancialGroup, "identityDigest"> = {
      version: 1,
      groupRef: "group:1",
      accountScope: "account:1",
      relationship: "source-position-cycle",
      memberEventRefs: ["event:1", "event:2"],
      memberTradeRefs: [],
      observationRefs: ["group:pnl"],
      membership: "complete",
      temporalExtent: { firstInstant: "2026-01-01T23:00:00Z", lastInstant: "2026-01-02T01:00:00Z" },
      tradingDays: ["2026-01-01", "2026-01-02"],
      accountingDay: { state: "unattributed", reason: "cross-day" },
      attribution: { state: "allocated", authority: { basis: "source-reported", allocationDigest: "", provenanceRefs: ["prov:allocation"] }, allocations: [
        { observationRef: "group:pnl", target: { kind: "execution", eventRef: "event:1" }, tradingDay: "2026-01-01", amount: "4" },
        { observationRef: "group:pnl", target: { kind: "execution", eventRef: "event:2" }, tradingDay: "2026-01-02", amount: "6" },
      ] },
    };
    const allocationContext = { members, executionEvents: [canonicalCandidate({ eventRef: "event:1", timestamp: known(first.value), ordering: { sequence: 0, sourceOrdinal: 0 } }), canonicalCandidate({ eventRef: "event:2", timestamp: known(last.value), ordering: { sequence: 1, sourceOrdinal: 1 } })], tradingDayPolicy: { timezone: "UTC", dayBoundaryMinutes: 0 } };
    if (draft.attribution.state === "allocated" && draft.attribution.authority.basis === "source-reported") draft.attribution.authority.allocationDigest = financialAllocationDigest(draft, [groupObservation], allocationContext);
    const base: CanonicalFinancialGroup = { ...draft, identityDigest: financialGroupIdentity(draft) };
    const validate = (group: CanonicalFinancialGroup) => validateFinancialGroups({
      groups: [group], observations: [groupObservation], members, accountScope: "account:1", provenanceRefs: new Set(["prov:allocation"]), confirmations: new Map(),
      tradingDayPolicy: allocationContext.tradingDayPolicy,
      executionEvents: allocationContext.executionEvents,
      provenanceBindings: new Map([["prov:allocation", { target: "financial-allocation:group:1", normalizedValue: group.attribution.state === "allocated" ? financialAllocationDigest(group, [groupObservation], allocationContext) : null }]]),
    });
    assert.deepEqual(validate(base), []);
    const unproven = { ...base, attribution: { ...base.attribution, authority: { basis: "source-reported" as const, allocationDigest: base.attribution.state === "allocated" ? financialAllocationDigest(base, [groupObservation], allocationContext) : "", provenanceRefs: [] } } } as CanonicalFinancialGroup;
    assert.ok(validate(unproven).some((issue) => issue.code === "allocation-authority-missing"));
    const bad = { ...base, attribution: { state: "allocated" as const, authority: { basis: "source-reported" as const, allocationDigest: "", provenanceRefs: ["prov:allocation"] }, allocations: [
      { observationRef: "group:pnl", target: { kind: "execution" as const, eventRef: "event:1" }, tradingDay: "2026-01-01", amount: "4" },
      { observationRef: "group:pnl", target: { kind: "execution" as const, eventRef: "event:2" }, tradingDay: "2026-01-02", amount: "5" },
    ] } };
    if (bad.attribution.authority.basis === "source-reported") bad.attribution.authority.allocationDigest = financialAllocationDigest(bad, [groupObservation], allocationContext);
    assert.ok(validate(bad).some((issue) => issue.code === "allocation-not-conserved"));
    const invented = { ...base, accountingDay: { state: "known" as const, value: "2026-01-01" }, attribution: { state: "group-only" as const, reason: "not attributable" } };
    assert.ok(validate(invented).some((issue) => issue.code === "cross-day-attribution"));
  });
});

describe("Phase 2 mapping, fingerprints, and provenance", () => {
  it("requires current confirmations, detects conflicting targets, and rejects executable transforms", () => {
    const spec = mapping();
    const valid = validateMappingSpecification({ specification: spec, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: spec.schemaFingerprint, confirmations: mappingConfirmations(spec) });
    assert.deepEqual(valid, []);
    const unsafe = structuredClone(spec) as GenericMappingSpecification;
    (unsafe.entries as Array<unknown>).push({ ...unsafe.entries[0], transforms: [{ kind: "javascript", source: "return value" }] });
    const issues = validateMappingSpecification({ specification: unsafe, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: spec.schemaFingerprint, confirmations: [] });
    assert.ok(issues.some((issue) => issue.code === "mapping-target-conflict"));
    assert.ok(issues.some((issue) => issue.code === "mapping-transform-invalid"));
    assert.ok(issues.some((issue) => issue.code === "mapping-confirmation-required"));
  });

  it("blocks side/sign contradictions", () => {
    const action = mapping().action;
    assert.deepEqual(resolveMappedAction({ rawAction: "BOT", rawQuantity: "-10", specification: action }), { ok: false, code: "action-quantity-contradiction" });
    assert.deepEqual(resolveMappedAction({ rawAction: "UNKNOWN", rawQuantity: "10", specification: action }), { ok: false, code: "action-unresolved" });
  });

  it("fingerprints exact ordered structure and exposes normalized-header ambiguity", () => {
    const a = fingerprintSourceSchema({ version: 1, delimiter: ",", columns: [{ ordinal: 0, header: "Order ID" }, { ordinal: 1, header: "Price" }] });
    const reordered = fingerprintSourceSchema({ version: 1, delimiter: ",", columns: [{ ordinal: 0, header: "Price" }, { ordinal: 1, header: "Order ID" }] });
    const ambiguous = fingerprintSourceSchema({ version: 1, delimiter: ",", columns: [{ ordinal: 0, header: "Order ID" }, { ordinal: 1, header: "order_id" }] });
    assert.notEqual(a.structural, reordered.structural);
    assert.equal(schemaReuseDecision(a, reordered), "reconfirm");
    assert.deepEqual(ambiguous.ambiguousMatchingHeaders, ["orderid"]);
  });

  it("invalidates confirmations when schema or mapping changes", () => {
    const spec = mapping();
    const mappingDigest = mappingSpecificationDigest(spec);
    const confirmation = { version: 1 as const, confirmationRef: "confirm:tz", kind: "timezone" as const, target: "timestamp.timezone", context: null, schemaFingerprint: spec.schemaFingerprint, mappingDigest, mappingRevision: 1, acceptedValue: "America/New_York", confirmedAt: "2026-09-27T00:00:00.000Z" };
    const dateConfirmation = { ...confirmation, confirmationRef: "confirm:date", kind: "date-format" as const, target: "timestamp", acceptedValue: spec.time.format };
    const provenance = { version: 1 as const, provenanceRef: "prov:1", target: "timestamp", location: { artifactDigest: "b".repeat(64), sourceOrdinal: 0, line: 2, columns: [0] }, sourceLexemes: ["2026-01-01 09:30:00"], normalizedValue: "2026-01-01T14:30:00Z", mapping: { digest: mappingDigest, version: 1 }, preset: null, confirmationRefs: ["confirm:date", "confirm:tz"] };
    const confirmationRefsByTarget = new Map([["timestamp", new Set(["confirm:date", "confirm:tz"])]]);
    const confirmationExpectationsByTarget = new Map([["timestamp", [{ kind: "timezone" as const, target: "timestamp.timezone", acceptedValue: "America/New_York" }]]]);
    assert.deepEqual(validateProvenance({ provenance: [provenance], confirmations: [confirmation, dateConfirmation], artifactDigests: new Set(["b".repeat(64)]), schemaFingerprint: spec.schemaFingerprint, mappingDigest, mappingRevision: 1, mappingSpecification: spec, sourceColumnCount: 5, expectedPreset: null, confirmationRefsByTarget, confirmationExpectationsByTarget }), []);
    assert.ok(validateProvenance({ provenance: [provenance], confirmations: [confirmation, dateConfirmation], artifactDigests: new Set(["b".repeat(64)]), schemaFingerprint: "c".repeat(64), mappingDigest, mappingRevision: 1, mappingSpecification: spec, sourceColumnCount: 5, expectedPreset: null, confirmationRefsByTarget, confirmationExpectationsByTarget }).some((issue) => issue.code === "provenance-invalid"));
  });

  it("binds saved mappings to their owner, identity, revision, and exact schema", () => {
    const spec = { ...mapping(), origin: { kind: "saved-mapping" as const, mappingId: "desktop-export", mappingVersion: 2 } };
    const definition = { version: 1 as const, mappingId: "desktop-export", ownerUid: "user-a", revision: 2, structuralSchemaFingerprint: spec.schemaFingerprint, specification: spec };
    assert.deepEqual(validateSavedMappingDefinition(definition, "user-a"), []);
    assert.ok(validateSavedMappingDefinition(definition, "user-b").length > 0);
  });

  it("keeps provider knowledge a versioned preset of the same mapping contract", () => {
    const spec = { ...mapping(), origin: { kind: "provider-preset" as const, presetId: "known-format", presetVersion: 4 } };
    const preset = { version: 1 as const, presetId: "known-format", presetVersion: 4, structuralSchemaFingerprints: [spec.schemaFingerprint], specification: spec };
    assert.deepEqual(validateProviderMappingPreset(preset), []);
    assert.ok(validateProviderMappingPreset({ ...preset, presetVersion: 5 }).length > 0);
  });

  it("can explicitly map an unavailable fee without turning it into zero", () => {
    const spec = mapping();
    spec.entries = [...spec.entries, { target: "financial.executionFee", input: { kind: "unavailable", state: "unknown", reason: "source does not provide fees" }, transforms: [], optional: true }];
    spec.financialSemantics = [{ target: "financial.executionFee", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "unknown" }];
    const issues = validateMappingSpecification({ specification: spec, headers: ["Time", "Symbol", "Action", "Qty", "Price"], structuralFingerprint: spec.schemaFingerprint, confirmations: mappingConfirmations(spec) });
    assert.deepEqual(issues, []);
  });
});

describe("Phase 2 legacy compatibility boundary", () => {
  it("preserves explicit zero but refuses unknown fees", () => {
    const validated = validateCanonicalExecutionCandidate(candidate());
    assert.equal(validated.status, "valid");
    if (validated.status !== "valid") return;
    const zero = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [observation({ amount: known({ value: "0", denomination: { kind: "currency", code: "USD" } }) })], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.ok(zero.ok);
    if (zero.ok) assert.equal(zero.executions[0]!.feeMinor, 0);
    const unknown = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [observation({ amount: { state: "unknown", reason: "not supplied" } })], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.issues[0]!.code, "legacy-fee-unavailable");
  });

  it("can retain known reported net while fees remain a separate requirement", () => {
    const report = observation({ observationRef: "pnl:1", factRef: "reported-net:1", relationship: "measurement", metric: "reported-net-pnl", amount: known({ value: "12.34", denomination: { kind: "currency", code: "USD" } }) });
    const validated = validateCanonicalExecutionCandidate(candidate({ financialObservationRefs: ["fee:1", "pnl:1"] }));
    assert.equal(validated.status, "valid");
    if (validated.status !== "valid") return;
    const bridged = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [observation(), report], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.ok(bridged.ok);
    if (bridged.ok) assert.equal(bridged.executions[0]!.reportedPnlMinor, 1234);
    const unavailableReport = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [observation(), { ...report, amount: { state: "unknown" } }], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.ok(unavailableReport.ok);
    if (unavailableReport.ok) {
      assert.equal(unavailableReport.executions[0]!.reportedPnlMinor, null);
      assert.equal(unavailableReport.warnings[0]!.code, "incomplete-report");
    }
    const unknownFee = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [observation({ amount: { state: "unknown", reason: "not supplied" } }), report], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.equal(unknownFee.ok, false, "known reported net does not authorize fabricating an execution fee");
  });

  it("rejects financial groups and sub-millisecond precision", () => {
    const nano = resolveCanonicalTimestamp({ kind: "offset", value: "2026-09-27T10:15:30.123456Z" });
    assert.ok(nano.ok);
    if (!nano.ok) return;
    const validated = validateCanonicalExecutionCandidate(candidate({ timestamp: known(nano.value) }));
    assert.equal(validated.status, "valid");
    if (validated.status !== "valid") return;
    const bridged = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [observation()], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.equal(bridged.ok, false);
    if (!bridged.ok) assert.equal(bridged.issues[0]!.code, "legacy-time-precision-unsupported");
    const ordinary = validateCanonicalExecutionCandidate(candidate());
    assert.equal(ordinary.status, "valid");
    if (ordinary.status === "valid") {
      const groupDraft: Omit<CanonicalFinancialGroup, "identityDigest"> = {
        version: 1,
        groupRef: "group:legacy-block",
        accountScope: "account:1",
        relationship: "reconstruction-sequence",
        memberEventRefs: ["event:1"],
        memberTradeRefs: [],
        observationRefs: [],
        membership: "complete",
        temporalExtent: { firstInstant: ordinary.value.timestamp.instant, lastInstant: ordinary.value.timestamp.instant },
        tradingDays: ["2026-09-27"],
        accountingDay: { state: "known", value: "2026-09-27" },
        attribution: { state: "group-only", reason: "not individually attributable" },
      };
      const group: CanonicalFinancialGroup = { ...groupDraft, identityDigest: financialGroupIdentity(groupDraft) };
      const grouped = bridgeCanonicalExecutionsToLegacy({ events: [ordinary.value], observations: [observation()], financialGroups: [group], context: { accountCurrency: "USD" } });
      assert.equal(grouped.ok, false);
      if (!grouped.ok) assert.equal(grouped.issues[0]!.code, "legacy-financial-group-unsupported");
    }
  });

  it("refuses to erase issuer/scope from canonical external identifiers", () => {
    const validated = validateCanonicalExecutionCandidate(candidate({ externalIdentifiers: [{ kind: "execution", value: "exec-1", issuer: "source-system", scope: "fills" }] }));
    assert.equal(validated.status, "valid");
    if (validated.status !== "valid") return;
    const bridged = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [observation()], financialGroups: [], context: { accountCurrency: "USD" } });
    assert.equal(bridged.ok, false);
    if (!bridged.ok) assert.equal(bridged.issues[0]!.code, "legacy-external-id-unsupported");
  });

  it("makes generic, preset, and saved-mapping equivalents converge on Phase 1 identity", () => {
    const origins: CanonicalSourceEventCandidate["origin"][] = [
      { kind: "generic" },
      { kind: "provider-preset", presetId: "known-format", presetVersion: 1 },
      { kind: "saved-mapping", mappingId: "user-map", mappingVersion: 3 },
    ];
    const identities = origins.map((origin) => {
      const validated = validateCanonicalExecutionCandidate(candidate({ origin }));
      assert.equal(validated.status, "valid");
      if (validated.status !== "valid") throw new Error("unreachable");
      const bridged = bridgeCanonicalExecutionsToLegacy({ events: [validated.value], observations: [observation()], financialGroups: [], context: { accountCurrency: "USD" } });
      assert.ok(bridged.ok);
      if (!bridged.ok) throw new Error("unreachable");
      return sourceEventIdentities(bridged.executions, "stocks").get(0)!;
    });
    assert.deepEqual(identities[0], identities[1]);
    assert.deepEqual(identities[1], identities[2]);
  });

  it("has deterministic digests and stable JSON semantics", () => {
    const value = candidate();
    const roundTrip = JSON.parse(JSON.stringify(value));
    assert.deepEqual(roundTrip, value);
    assert.equal(digest({ b: 2, a: { d: 4, c: 3 } }), digest({ a: { c: 3, d: 4 }, b: 2 }));
  });

  it("validates financial observation references structurally", () => {
    assert.deepEqual(validateFinancialObservations([observation()]), []);
    const cyclic = observation({ includesObservationRefs: ["fee:1"] });
    assert.ok(validateFinancialObservations([cyclic]).some((issue) => issue.code === "observation-cycle"));
  });
});
