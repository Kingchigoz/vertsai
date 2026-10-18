import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { buildImportProviderPresetDraft } from "../lib/trading/import/provider-presets.ts";
import { evaluateImportMappingDraft } from "../lib/trading/import/mapping-workflow.ts";
import { parseRetainedImportSource } from "../lib/trading/import/retained-source.ts";
import { evaluateGenericImport } from "../lib/trading/import/generic-evaluation.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import { financialNumber } from "../lib/trading/financial-knowledge.ts";
import { isFinancialTradeInput } from "../lib/trading/trades.ts";
import { testAccount } from "./helpers/import-firestore.ts";

function ok<T>(value: { ok: true; value: T } | { ok: false; code: string }): T { if (!value.ok) assert.fail(JSON.stringify(value)); return value.value; }

test("TD01 Tradovate demo fills import through the real v2 pipeline as exactly one ES short trade", () => {
  const source = ok(parseRetainedImportSource({ text: readFileSync("tests/fixtures/import-tradovate-fills.csv", "utf8"), filename: "Fills.csv", delimiter: null }));
  const built = buildImportProviderPresetDraft(source, "tradovate/fills", 1)!;
  assert.ok(built);
  const draft = { ...built, time: { ...built.time!, timezone: { kind: "from-source" as const } }, workflowContext: { version: 1 as const, rowGranularity: "execution" as const, sourcePrecision: { pricesAreExact: true, priceScale: 2 }, reportedPnlSplit: "unavailable" as const } };
  const first = ok(evaluateImportMappingDraft({ version: 1, source, draft, confirmations: [] }));
  const confirmations = first.confirmationRequests.map(r => ({ ...r, confirmedAt: "2026-10-16T12:00:00Z" }));
  const mapping = ok(evaluateImportMappingDraft({ version: 1, source, draft, confirmations }));
  assert.equal(mapping.readiness, "executable-mapping");
  const account = { ...structuredClone(testAccount), markets: ["futures"], id: "account" } as TradingAccount;
  const result = evaluateGenericImport({ version: 1, source, mapping, confirmations, workflowContext: draft.workflowContext, account, knownFingerprints: [], now: "2026-10-16T12:00:00.000Z" }, 2);
  assert.equal(result.trades.length, 1, JSON.stringify({ eligibility: result.importEligibility, diagnostics: result.diagnostics }));
  assert.equal(result.candidateWork.length, 1);
  const trade = result.trades[0]!, input = result.candidateWork[0]!.input;
  assert.ok(isFinancialTradeInput(input));
  assert.equal(trade.symbol, "ES");
  assert.equal(trade.direction, "short");
  assert.equal(Number(trade.quantity), 1);
  assert.deepEqual(input.executions.map((e) => Number(e.price)), [7803.0, 7803.5], "entry 7803.00, exit 7803.50");
  assert.ok(trade.financial);
  assert.equal(trade.financial.computedGrossMinor, -2500);
  assert.equal(financialNumber(input.financial.commission), 118);
  assert.notEqual(input.financial.totalCost.state, "known", "total cost must be partial or unavailable");
});
