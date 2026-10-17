import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildImportProviderPresetDraft } from "../lib/trading/import/provider-presets.ts";
import { evaluateImportMappingDraft } from "../lib/trading/import/mapping-workflow.ts";
import { parseRetainedImportSource } from "../lib/trading/import/retained-source.ts";
import { buildGenericImportEvidence } from "../lib/trading/import/generic-provenance.ts";
import { validateCanonicalImportContract } from "../lib/trading/import/canonical-validation.ts";
import { bridgeCanonicalExecutionsToLegacy } from "../lib/trading/import/legacy-bridge.ts";
import { evaluateGenericImport } from "../lib/trading/import/generic-evaluation.ts";
import type { CanonicalInstrument, QuantityUnit } from "../lib/trading/import/canonical.ts";
import { buildFinancialTrade, type FinancialTradeInput } from "../lib/trading/trades.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import { projectTradeRow, projectTradeBase, projectTradeFills } from "../lib/trading/trades-presentation.ts";
import { parseTradesContext } from "../lib/trades-navigation.ts";
import { testAccount } from "./helpers/import-firestore.ts";
import { renderComponent } from "./helpers/trades-ux-behavior.ts";
import { slice10Fixture } from "./helpers/import-phase-3-slice-10.ts";

function ok<T>(value: { ok: true; value: T } | { ok: false; code: string }): T {
  if (!value.ok) assert.fail(JSON.stringify(value));
  return value.value;
}

// L08 stays sealed as historical evidence; this successor admits only checked futures.
test("L08-S1 futures are accepted with partial costs labelled; other unsupported markets and unknown contracts refuse", () => {
  const source = ok(parseRetainedImportSource({ text: readFileSync("tests/fixtures/import-tradovate-fills.csv", "utf8"), filename: "Fills.csv", delimiter: null }));
  const draft = buildImportProviderPresetDraft(source, "tradovate/fills", 1);
  assert.ok(draft);
  draft.time = { ...draft.time!, timezone: { kind: "from-source" } };
  draft.workflowContext = { version: 1, rowGranularity: "execution", sourcePrecision: { pricesAreExact: true, priceScale: 2 }, reportedPnlSplit: "unavailable" };
  const pending = ok(evaluateImportMappingDraft({ version: 1, source, draft, confirmations: [] }));
  const confirmations = pending.confirmationRequests.map(request => ({ ...request, confirmedAt: "2026-10-16T12:00:00Z" }));
  const mapping = ok(evaluateImportMappingDraft({ version: 1, source, draft, confirmations }));
  assert.equal(mapping.readiness, "executable-mapping");
  const account = { ...structuredClone(testAccount), id: "account", markets: ["futures"] } as TradingAccount;
  const evidence = ok(buildGenericImportEvidence({ source, specification: mapping.specification!, confirmations, workflowContext: draft.workflowContext }));
  const canonical = validateCanonicalImportContract({ candidates: evidence.candidates, observations: evidence.observations, financialGroups: [], provenanceRefs: new Set(evidence.provenance.map(p => p.provenanceRef)), accountScope: account.id });
  assert.equal(canonical.events.length, 2);
  const bridge = (events = canonical.events) => bridgeCanonicalExecutionsToLegacy({ events, observations: evidence.observations, financialGroups: [], context: { accountCurrency: "USD" } });
  const accepted = bridge();
  assert.ok(accepted.ok, JSON.stringify(accepted));
  assert.deepEqual(accepted.executions.map(e => e.feeMinor), [59, 59]);

  const result = evaluateGenericImport({ version: 1, source, mapping, confirmations, workflowContext: draft.workflowContext, account, knownFingerprints: [], now: "2026-10-16T12:00:00.000Z" }, 2);
  assert.equal(result.trades.length, 1, JSON.stringify(result.diagnostics));
  const input = result.candidateWork[0]!.input as FinancialTradeInput;
  assert.equal(input.financial.commission.state, "known");
  assert.equal(input.financial.commission.state === "known" && input.financial.commission.amountMinor, 118);
  assert.equal(input.financial.totalCost.state, "unavailable");
  assert.equal(input.financial.totalCost.state === "unavailable" && input.financial.totalCost.reason, "partial");
  assert.equal(input.financial.effectiveNet.state, "unavailable");
  const built = buildFinancialTrade(input, account);
  assert.ok(built.ok);
  const trade = { ...built.trade, id: result.candidateWork[0]!.tradeId, setup: null };
  const row = projectTradeRow(trade, account, parseTradesContext({ account: account.id }).context, null);
  const base = projectTradeBase(trade, row, "fills", "/app/trades?account=account", { state: "matched", previousId: null, nextId: null });
  const view = projectTradeFills(trade, row, base, undefined);
  const html = renderComponent("components/app/trades/TradeFills.tsx", "TradeFills", { view, market: "futures", quantityUnit: "contracts", resultLabel: row.resultLabel });
  assert.match(html, /Fill fees \(partial\)/);
  assert.match(html, /1\.18/);

  const markets: readonly [CanonicalInstrument, QuantityUnit][] = [
    [{ market: "forex", symbol: { state: "missing" }, base: "EUR", quote: "USD", lotSize: { state: "missing" } }, "lots"],
    [{ market: "crypto", symbol: { state: "missing" }, base: "BTC", quote: "USD", settlement: "spot", pnlModel: { state: "missing" } }, "asset-units"],
    [{ market: "options", symbol: { state: "missing" }, underlying: "AAPL", expiry: "2026-03-20", strike: "100", right: "call", multiplier: { state: "missing" }, settlementCurrency: { state: "known", value: "USD" } }, "contracts"],
    [{ market: "cfds", symbol: { state: "missing" }, underlyingKind: "equity", underlyingSymbol: "AAPL", contractSize: { state: "missing" }, settlementCurrency: { state: "known", value: "USD" } }, "units"],
  ];
  for (const [instrument, quantityUnit] of markets) {
    const events = structuredClone(canonical.events);
    events[0]!.instrument = instrument;
    events[0]!.quantityUnit = quantityUnit;
    const refused = bridge(events);
    assert.equal(refused.ok, false, instrument.market);
    if (!refused.ok) assert.ok(refused.issues.some(i => i.code === "legacy-market-unsupported"), JSON.stringify(refused));
  }
  for (const [root, contractMonth] of [["ZZ", "2026-12"], ["ES", "2026-13"], ["ES", "ESZ6"], ["ES", ""], ["ES", "0000-12"]]) {
    const events = structuredClone(canonical.events);
    assert.equal(events[0]!.instrument.market, "futures");
    if (events[0]!.instrument.market === "futures") Object.assign(events[0]!.instrument, { root, contractMonth });
    const refused = bridge(events);
    assert.equal(refused.ok, false, `${root}:${contractMonth}`);
    if (!refused.ok) assert.ok(refused.issues.some(i => i.code === "futures-contract-unknown"), JSON.stringify(refused));
  }

  // Preserve L08's independent stock identity and position-effect refusals too.
  const stock = ok(buildGenericImportEvidence(slice10Fixture().authority));
  const stocks = validateCanonicalImportContract({ candidates: stock.candidates, observations: stock.observations, financialGroups: [], provenanceRefs: new Set(stock.provenance.map(p => p.provenanceRef)), accountScope: "account" }).events;
  assert.equal(stocks.length, 2);
  const stockBridge = (events = stocks) => bridgeCanonicalExecutionsToLegacy({ events, observations: stock.observations, financialGroups: [], context: { accountCurrency: "USD" } });
  assert.ok(stockBridge().ok);
  const refusals: readonly [string, (e: typeof stocks[number]) => void][] = [
    ["legacy-external-id-unsupported", e => { e.externalIdentifiers = [{ kind: "execution", value: "x", issuer: "broker", scope: null }]; }],
    ["legacy-instrument-identity-unsupported", e => { if (e.instrument.market === "stocks") e.instrument.venue = { state: "known", value: "NYSE" }; }],
    ["legacy-instrument-identity-unsupported", e => { if (e.instrument.market === "stocks") e.instrument.securityId = { state: "known", value: "US0378331005" }; }],
    ["legacy-action-semantics-unsupported", e => { e.action.positionEffect = "open"; }],
  ];
  for (const [code, mutate] of refusals) {
    const events = structuredClone(stocks);
    mutate(events[0]!);
    const refused = stockBridge(events);
    assert.equal(refused.ok, false);
    if (!refused.ok) assert.deepEqual(refused.issues.map(issue => issue.code), [code]);
  }
});
