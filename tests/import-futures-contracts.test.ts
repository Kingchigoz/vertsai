import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { FUTURES_CONTRACTS, futuresContractMonth, futuresTickValue } from "../lib/trading/import/futures-contracts.ts";
import { applyMappingTransforms, isMappingEntryRuntimeValid } from "../lib/trading/import/mapping-spec.ts";
import { buildImportProviderPresetDraft, listImportProviderPresets } from "../lib/trading/import/provider-presets.ts";
import { evaluateImportMappingDraft } from "../lib/trading/import/mapping-workflow.ts";
import { parseRetainedImportSource } from "../lib/trading/import/retained-source.ts";
import { suggestImportDatePatterns } from "../lib/trading/import/format-questions.ts";
import { contractMultiplier } from "../lib/trading/instruments.ts";
import { decimalToString } from "../lib/trading/decimal.ts";

function ok<T>(value: { ok: true; value: T } | { ok: false; code: string }): T { if (!value.ok) assert.fail(JSON.stringify(value)); return value.value; }

test("FC01 contract months from coded, two-digit and dashed names", () => {
  assert.equal(futuresContractMonth("ESZ6 2026-10-16"), "2026-12");
  assert.equal(futuresContractMonth("MNQH7 2026-12-20"), "2027-03");
  assert.equal(futuresContractMonth("M2KZ6 2026-10-16"), "2026-12");
  assert.equal(futuresContractMonth("MGCG7 2026-12-01"), "2027-02");
  assert.equal(futuresContractMonth("6EZ6 2026-10-16"), "2026-12");
  assert.equal(futuresContractMonth("ESZ26"), "2026-12");
  assert.equal(futuresContractMonth("MNQ 12-26"), "2026-12");
  assert.equal(futuresContractMonth("esz6 2026-10-16"), "2026-12");
  /* A one-digit year rolls to the next decade only when the fill's year is past it. */
  assert.equal(futuresContractMonth("ESH0 2029-12-30"), "2030-03");
});

test("FC02 contract months are refused rather than guessed", () => {
  assert.equal(futuresContractMonth("ESZ6"), null, "one-digit year needs the trading date");
  assert.equal(futuresContractMonth("ESH6 2026-10-16"), null, "a fill cannot trade an expired contract");
  assert.equal(futuresContractMonth("ES 2026-10-16"), null);
  assert.equal(futuresContractMonth("MNQ 13-26"), null);
  assert.equal(futuresContractMonth("ESZ6 16/10/2026"), null);
  assert.equal(futuresContractMonth(""), null);
  assert.equal(futuresContractMonth("x".repeat(80)), null);
});

test("FC03 tick values come only from the checked list and must match the file's tick size", () => {
  assert.equal(futuresTickValue("ES"), "12.5");
  assert.equal(futuresTickValue("ES 0.25"), "12.5");
  assert.equal(futuresTickValue("es 0.250"), "12.5");
  assert.equal(futuresTickValue("MNQ 0.25"), "0.5");
  assert.equal(futuresTickValue("ES 0.5"), null, "tick size disagrees");
  assert.equal(futuresTickValue("ZZ 0.25"), null, "not listed");
  assert.equal(futuresTickValue("constructor"), null);
  assert.equal(futuresTickValue("__proto__"), null);
});

test("FC04 every listed contract has a positive tick and the multiplier its exchange publishes", () => {
  const points: Record<string, string> = { ES: "50", MES: "5", NQ: "20", MNQ: "2", RTY: "50", M2K: "5", YM: "5", MYM: "0.5", CL: "1000", MCL: "100", NG: "10000", GC: "100", MGC: "10", SI: "5000", HG: "25000", "6E": "125000", ZC: "50", ZS: "50", ZW: "50", BTC: "5", MBT: "0.1" };
  assert.deepEqual(Object.keys(FUTURES_CONTRACTS).sort(), Object.keys(points).sort());
  for (const [root, spec] of Object.entries(FUTURES_CONTRACTS)) {
    const multiplier = contractMultiplier({ market: "futures", symbol: root, root, contractMonth: "2026-12", tickSize: spec.tickSize, tickValue: spec.tickValue, settlementCurrency: "USD" } as never);
    assert.equal(Number(decimalToString(multiplier)), Number(points[root]), root);
  }
});

test("FC05 futures steps only produce their own target", () => {
  assert.equal(applyMappingTransforms("ESZ6 2026-10-16", [{ kind: "futures-contract-month" }]), "2026-12");
  assert.equal(applyMappingTransforms("ES 0.25", [{ kind: "futures-tick-value" }]), "12.5");
  const column = { kind: "column" as const, ordinal: 0, header: "Contract" };
  assert.equal(isMappingEntryRuntimeValid({ target: "instrument.contractMonth", input: column, transforms: [{ kind: "futures-contract-month" }], optional: false }), true);
  assert.equal(isMappingEntryRuntimeValid({ target: "price", input: column, transforms: [{ kind: "futures-contract-month" }], optional: false }), false);
  assert.equal(isMappingEntryRuntimeValid({ target: "quantity", input: column, transforms: [{ kind: "futures-tick-value" }], optional: false }), false);
});

test("FC06 UTC times written with a space need no timezone", () => {
  assert.deepEqual(suggestImportDatePatterns(["2026-10-16 05:15:05.681Z", "2026-10-16 05:15:09.442Z"]).map(c => [c.format, c.timezoneRequired]), [["yyyy-MM-dd HH:mm:ss.SSSXXX", false]]);
  assert.deepEqual(suggestImportDatePatterns(["2026-10-16 05:15:05.681Z", "2026-10-16T05:15:09.442Z"]), []);
});

test("FC07 King's real Tradovate fills are recognized and ready to preview once confirmed", () => {
  const source = ok(parseRetainedImportSource({ text: readFileSync("tests/fixtures/import-tradovate-fills.csv", "utf8"), filename: "Fills.csv", delimiter: null }));
  assert.deepEqual(listImportProviderPresets(source).map(p => p.presetId), ["tradovate/fills"]);
  const built = buildImportProviderPresetDraft(source, "tradovate/fills", 1)!;
  assert.ok(built);
  const draft = { ...built, time: { ...built.time!, timezone: { kind: "from-source" as const } }, workflowContext: { version: 1 as const, rowGranularity: "execution" as const, sourcePrecision: { pricesAreExact: true, priceScale: 2 }, reportedPnlSplit: "unavailable" as const } };
  const first = ok(evaluateImportMappingDraft({ version: 1, source, draft, confirmations: [] }));
  const confirmed = ok(evaluateImportMappingDraft({ version: 1, source, draft, confirmations: first.confirmationRequests.map(r => ({ ...r, confirmedAt: "2026-10-16T12:00:00Z" })) }));
  assert.equal(confirmed.readiness, "executable-mapping", JSON.stringify(confirmed).slice(0, 600));
  const target = (name: string) => draft.entries.find(e => e.target === name)!;
  assert.equal(draft.financialSemantics[0]!.completeness, "partial", "Fills commission leaves exchange, clearing and NFA fees out");
  assert.deepEqual(target("instrument.tickValue").transforms, [{ kind: "futures-tick-value" }]);
});
