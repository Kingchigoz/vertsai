import assert from "node:assert/strict";
import { test } from "node:test";
import { phase6Fixture } from "./helpers/import-phase-6.ts";
import { evaluateGenericImport } from "../lib/trading/import/generic-evaluation.ts";
import { readFileSync } from "node:fs";
import { buildImportProviderPresetDraft } from "../lib/trading/import/provider-presets.ts";
import { evaluateImportMappingDraft } from "../lib/trading/import/mapping-workflow.ts";
import { parseRetainedImportSource } from "../lib/trading/import/retained-source.ts";
import { buildGenericImportEvidence } from "../lib/trading/import/generic-provenance.ts";
import { validateCanonicalImportContract } from "../lib/trading/import/canonical-validation.ts";
import { bridgeCanonicalExecutionsToLegacy } from "../lib/trading/import/legacy-bridge.ts";
import { reconstructFinancialSourceUnits } from "../lib/trading/import/financial-reconstruction.ts";
import { deriveFinancialTrade } from "../lib/trading/trade-derivation.ts";
import type { CanonicalExecutionEvent } from "../lib/trading/import/canonical.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import { testAccount } from "./helpers/import-firestore.ts";

function ok<T>(value: { ok: true; value: T } | { ok: false; code: string }): T {
  if (!value.ok) assert.fail(JSON.stringify(value));
  return value.value;
}

function futuresFixture(noCosts = false) {
  const source = ok(parseRetainedImportSource({ text: readFileSync("tests/fixtures/import-tradovate-fills.csv", "utf8"), filename: "Fills.csv", delimiter: null }));
  const draft = buildImportProviderPresetDraft(source, "tradovate/fills", 1)!;
  draft.time = { ...draft.time!, timezone: { kind: "from-source" } };
  draft.workflowContext = { version: 1, rowGranularity: "execution", sourcePrecision: { pricesAreExact: true, priceScale: 2 }, reportedPnlSplit: "unavailable" };
  if (noCosts) {
    draft.entries = draft.entries.filter(entry => entry.target !== "financial.commission");
    draft.financialSemantics = [];
    draft.ignoredColumns = [...draft.ignoredColumns, source.headers.indexOf("commission")];
  }
  const pending = ok(evaluateImportMappingDraft({ version: 1, source, draft, confirmations: [] }));
  const confirmations = pending.confirmationRequests.map(request => ({ ...request, confirmedAt: "2026-10-16T12:00:00Z" }));
  const mapping = ok(evaluateImportMappingDraft({ version: 1, source, draft, confirmations }));
  assert.equal(mapping.readiness, "executable-mapping");
  const account = { ...structuredClone(testAccount), id: "account", markets: ["futures"] } as TradingAccount;
  const input = { version: 1 as const, source, mapping, confirmations, workflowContext: draft.workflowContext, account, knownFingerprints: [], now: "2026-10-16T12:00:00.000Z" };
  const evidence = ok(buildGenericImportEvidence({ source, specification: mapping.specification!, confirmations, workflowContext: draft.workflowContext }));
  const canonical = validateCanonicalImportContract({ candidates: evidence.candidates, observations: evidence.observations, financialGroups: [], provenanceRefs: new Set(evidence.provenance.map(p => p.provenanceRef)), accountScope: account.id });
  assert.equal(canonical.events.length, 2);
  return { input, evidence, events: structuredClone(canonical.events), account };
}

function refuses(events: CanonicalExecutionEvent[], code: string) {
  const account = { id: "account", currency: "USD" };
  assert.throws(() => reconstructFinancialSourceUnits(events, [], account), { code });
  const result = bridgeCanonicalExecutionsToLegacy({ events, observations: [], financialGroups: [], context: { accountCurrency: "USD" } });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.issues.some(issue => issue.code === code), JSON.stringify(result));
}

test("TI01 stock fingerprints, trade ID and identity bytes match f8f07b5", () => {
  const result = evaluateGenericImport(phase6Fixture().input, 2);
  assert.equal(result.trades.length, 1);
  const work = result.candidateWork[0]!;
  // Captured by executing this existing IBKR stock fixture before implementation,
  // with HEAD and both implementation files at f8f07b5572b2cb8bdb51076f3cac22cccb6023e6.
  assert.equal(work.tradeId, "import-b2dd39424d159b05c229c8d404a8cc812e1b094f");
  assert.equal(JSON.stringify(work.input.executions.map(e => e.fingerprint)), '["account|SYNZ|2026-09-18T13:30:00.000Z|buy|10e-0|20e-0|","account|SYNZ|2026-09-18T14:30:00.000Z|sell|10e-0|21e-0|"]');
  assert.equal(JSON.stringify(work.identities), '[{"version":1,"family":"8968de445912f94020d2a8326a0ba27d8ce1a6bac96a2f60faf60d469e0612d2","event":"2367ca3b3c48039870f6adc1e1b58aeec9f70f7720423e9dbcb3c7e8047d7128","stream":"a5c31973fe54c69f147e13ffc1ec5e9fbc020bbcab093526c153128e23dc10d8","occurrence":0,"multiplicity":1,"allocationIds":["import-b2dd39424d159b05c229c8d404a8cc812e1b094f"]},{"version":1,"family":"29bfeb25fb117f1c5c99bc1ae2b7f311612a3a5d7b0f233f7f0d9cade57e7779","event":"8622e39b24563734572a6536ae58f7dc2671c817617da107e917cf94271cc71d","stream":"a5c31973fe54c69f147e13ffc1ec5e9fbc020bbcab093526c153128e23dc10d8","occurrence":0,"multiplicity":1,"allocationIds":["import-b2dd39424d159b05c229c8d404a8cc812e1b094f"]}]');
});

test("TI02 unknown futures root refuses without a default multiplier", () => {
  const { events } = futuresFixture();
  for (const event of events) if (event.instrument.market === "futures") event.instrument.root = "ZZ";
  refuses(events, "futures-contract-unknown");
});

test("TI03 unknown or unparseable futures contract month refuses", () => {
  for (const month of ["", "ESZ6", "2026-13", "2026-00", "0000-12"]) {
    const { events } = futuresFixture();
    for (const event of events) if (event.instrument.market === "futures") event.instrument.contractMonth = month;
    refuses(events, "futures-contract-unknown");
  }
});

test("TI04 other market still refuses legacy-market-unsupported", () => {
  const { events } = futuresFixture();
  for (const event of events) {
    event.instrument = { market: "forex", symbol: { state: "missing" }, base: "EUR", quote: "USD", lotSize: { state: "known", value: "100000" } };
    event.quantityUnit = "lots";
  }
  refuses(events, "legacy-market-unsupported");
});

test("TI05 stock missing fee retains strict legacy-fee-unavailable behavior", () => {
  const fixture = phase6Fixture();
  const evidence = ok(buildGenericImportEvidence(fixture.authority));
  const canonical = validateCanonicalImportContract({ candidates: evidence.candidates, observations: evidence.observations, financialGroups: [], provenanceRefs: new Set(evidence.provenance.map(p => p.provenanceRef)), accountScope: "account" });
  const result = bridgeCanonicalExecutionsToLegacy({ events: canonical.events, observations: evidence.observations, financialGroups: [], context: { accountCurrency: "USD" } });
  assert.equal(result.ok, false);
  if (!result.ok) assert.deepEqual(result.issues.map(issue => issue.code), ["legacy-fee-unavailable", "legacy-fee-unavailable"]);
  assert.equal(evaluateGenericImport(fixture.input).importEligibility, "blocked");
});

test("TI06 futures without cost data retain null execution fees and exact ES gross", () => {
  const { events, evidence, account } = futuresFixture(true);
  const trades = reconstructFinancialSourceUnits(events, evidence.observations, account);
  assert.equal(trades.length, 1);
  assert.deepEqual(trades[0]!.executions.map(e => e.feeMinor), [null, null]);
  const derived = deriveFinancialTrade(trades[0]!.executions, { market: "futures", instrument: { market: "futures", root: "ES", contractMonth: "2026-12", settlementCurrency: "USD", tickSize: "0.25", tickValue: "12.5" }, currency: "USD" });
  assert.ok(derived.ok);
  if (derived.ok) { assert.equal(derived.trade.grossPnlMinor, -2500); assert.equal(derived.trade.commissionMinor, null); }
});

test("TI07 known authoritative futures cost parts sum without double-counting reports", () => {
  const { events, evidence, account } = futuresFixture();
  const observations = structuredClone([...evidence.observations]);
  const first = observations[0]!;
  const extra = { ...structuredClone(first), observationRef: "obs:execution-fee", factRef: "fact:execution-fee", metric: "execution-fee" as const };
  extra.amount = { state: "known", value: { value: "0.10", denomination: { kind: "currency", code: "USD" } } };
  observations.push(extra, { ...structuredClone(first), observationRef: "obs:duplicate-commission" });
  const units = reconstructFinancialSourceUnits(events, observations, account);
  assert.deepEqual(units[0]!.executions.map(e => e.feeMinor), [69, 59]);
});

test("TI08 full futures no-cost preview reports unavailable totals, never zero", () => {
  const { input } = futuresFixture(true);
  const result = evaluateGenericImport(input, 2);
  assert.equal(result.trades.length, 1, JSON.stringify(result.diagnostics));
  assert.equal(result.trades[0]!.feesTotalMinor, null);
  assert.equal(result.trades[0]!.feesAvailability, "unavailable");
  const work = result.candidateWork[0]!;
  assert.ok("financial" in work.input);
  assert.equal(work.input.financial.totalCost.state, "unavailable");
});

test("TI09 futures bridge accepts contracts and refuses shares", () => {
  const { events, evidence } = futuresFixture();
  const project = () => bridgeCanonicalExecutionsToLegacy({ events, observations: evidence.observations, financialGroups: [], context: { accountCurrency: "USD" } });
  const accepted = project();
  assert.ok(accepted.ok, JSON.stringify(accepted));
  if (accepted.ok) assert.deepEqual(accepted.executions.map(e => e.feeMinor), [59, 59]);
  events[0]!.quantityUnit = "shares";
  assert.equal(project().ok, false);
});

test("TI10 partial futures fees preserve currency, position-effect and external-ID refusals", () => {
  for (const code of ["legacy-currency-mismatch", "legacy-action-semantics-unsupported", "legacy-external-id-unsupported"] as const) {
    const { events, evidence } = futuresFixture();
    const observations = structuredClone([...evidence.observations]);
    if (code === "legacy-currency-mismatch") {
      const cost = observations[0]!;
      assert.ok(cost.amount.state === "known");
      cost.amount.value.denomination = { kind: "currency", code: "EUR" };
    } else if (code === "legacy-action-semantics-unsupported") events[0]!.action.positionEffect = "open";
    else events[0]!.externalIdentifiers = [{ kind: "execution", value: "fill", issuer: "provider", scope: null }];
    const result = bridgeCanonicalExecutionsToLegacy({ events, observations, financialGroups: [], context: { accountCurrency: "USD" } });
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.some(issue => issue.code === code), JSON.stringify(result));
  }
});

test("TI11 identical fills in different futures contract months have distinct, stable identities", () => {
  const { events, evidence, account } = futuresFixture(true);
  for (const event of events) {
    assert.equal(event.instrument.market, "futures");
    if (event.instrument.market === "futures") event.instrument.symbol = { state: "known", value: event.instrument.root };
  }
  const nextMonth = structuredClone(events);
  for (const event of nextMonth) {
    event.eventRef += ":next-month";
    event.ordering.sequence += events.length;
    event.ordering.sourceOrdinal += events.length;
    if (event.instrument.market === "futures") event.instrument.contractMonth = "2027-03";
  }
  const reconstruct = (fills: CanonicalExecutionEvent[]) => reconstructFinancialSourceUnits(fills, evidence.observations, account);
  const trades = reconstruct([...events, ...nextMonth]);
  assert.equal(trades.length, 2);
  assert.deepEqual(trades.map(trade => trade.executions.length), [2, 2]);
  assert.notEqual(trades[0]!.tradeId, trades[1]!.tradeId);
  const fingerprints = trades.flatMap(trade => trade.executions.map(fill => fill.fingerprint));
  assert.ok(fingerprints.every(fingerprint => typeof fingerprint === "string"));
  assert.equal(new Set(fingerprints).size, 4, "contract months must not share fill fingerprints");
  assert.notEqual(trades[0]!.identities[0]!.family, trades[1]!.identities[0]!.family);
  for (const [index, fills] of [events, nextMonth].entries()) {
    const alone = reconstruct(fills);
    assert.equal(alone.length, 1);
    assert.equal(alone[0]!.tradeId, trades[index]!.tradeId, "trade ID must not depend on another contract's presence");
    assert.deepEqual(alone[0]!.executions.map(fill => fill.fingerprint), trades[index]!.executions.map(fill => fill.fingerprint));
  }
  assert.deepEqual(reconstruct([...nextMonth, ...events]).map(trade => trade.tradeId).sort(), trades.map(trade => trade.tradeId).sort());
});
