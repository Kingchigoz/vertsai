import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { distinctWords, numberStyleOf, readDates, recognizeSide } from "../components/app/import-flow/read-file.ts";
import { simpleMappingEdits, type SimpleChoices } from "../components/app/import-flow/simple-mapping.ts";
import { createEmptyImportMappingDraft, type ImportMappingDraft } from "../lib/trading/import/mapping-draft.ts";
import { applyImportMappingDraftEdit, evaluateImportMappingDraft } from "../lib/trading/import/mapping-workflow.ts";
import { parseRetainedImportSource } from "../lib/trading/import/retained-source.ts";

/*
 * The new import's simple matcher (King approved the design, 2026-10-15; Astra's review the
 * same day). Its answers are sent as ordinary draft edits; once the trader confirms what the
 * screen lists, the importer must accept the draft as ready to preview. These tests run the
 * real draft and evaluation code, and pin each point of Astra's review.
 */
const CSV = [
  "Executed At,Ticker,Action,Shares,Fill,Commission,Realized",
  "10/03/2026 09:31:04,aapl,BTO,2,227.15,1.00,",
  "10/03/2026 09:44:10,AAPL,STC,2,229.40,1.00,4.50",
  "10/06/2026 13:12:55,msft, Buy,10,412.5,0.50,",
  "10/06/2026 13:30:00,MSFT,Sell,10,410.25,0.50,-22.50",
].join("\n");
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function source() {
  const parsed = parseRetainedImportSource({ text: CSV, filename: "my-trades.csv", delimiter: null });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw new Error("fixture");
  return parsed.value;
}

function choices(over: Partial<SimpleChoices> = {}): SimpleChoices {
  return {
    columns: source().headers.map((header, ordinal) => ({ ordinal, header })),
    timestamp: 0, symbol: 1, action: 2, quantity: 3, price: 4,
    fees: { ordinal: 5, meaning: "commission", sign: "cost-positive" }, pnl: { ordinal: 6, meaning: "net" },
    numbers: { decimalSeparator: ".", groupingSeparator: "," },
    sides: [{ word: "BTO", side: "buy" }, { word: "STC", side: "sell" }, { word: "Buy", side: "buy" }, { word: "Sell", side: "sell" }],
    quantitySign: "unsigned", dateFormat: "MM/dd/yyyy HH:mm:ss", timezone: "America/New_York", currency: "USD",
    precision: { pricesAreExact: true, priceScale: 2 }, existingTargets: [],
    ...over,
  };
}

function build(c: SimpleChoices): ImportMappingDraft {
  let draft: ImportMappingDraft = createEmptyImportMappingDraft();
  for (const edit of simpleMappingEdits(c)) {
    const next = applyImportMappingDraftEdit(draft, edit);
    assert.equal(next.ok, true, `edit ${edit.kind} was refused: ${JSON.stringify(next)}`);
    if (next.ok) draft = next.value;
  }
  return draft;
}

function evaluate(draft: ImportMappingDraft, confirmations: unknown[] = []) {
  const result = evaluateImportMappingDraft({ version: 1, source: source(), draft, confirmations });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("evaluation");
  return result.value;
}
const confirmAll = (draft: ImportMappingDraft) => evaluate(draft, evaluate(draft).confirmationRequests.map(r => ({ ...r, confirmedAt: "2026-10-15T12:00:00Z" })));

describe("the simple matcher's answers", () => {
  it("produce a draft the importer accepts as ready to preview once its requests are confirmed", () => {
    assert.equal(confirmAll(build(choices())).readiness, "executable-mapping");
  });

  it("are not ready to preview before the trader confirms what the screen lists", () => {
    assert.notEqual(evaluate(build(choices())).readiness, "executable-mapping");
  });

  it("work without fees or profit columns, and never invent either", () => {
    const draft = build(choices({ fees: null, pnl: null }));
    assert.equal(draft.entries.some(e => e.target.startsWith("financial.")), false);
    assert.equal(confirmAll(draft).readiness, "executable-mapping");
  });

  it("send exactly what the fees column includes, never assuming it is commission", () => {
    for (const [meaning, target, includes] of [["commission", "financial.commission", "commission"], ["total", "financial.totalExecutionCost", "total-execution-cost"], ["other", "financial.otherFee", "other-fee"]] as const) {
      const draft = build(choices({ fees: { ordinal: 5, meaning, sign: "cost-negative" } }));
      assert.ok(draft.entries.some(e => e.target === target), meaning);
      assert.deepEqual(draft.feeSemantics, { sign: "cost-negative", includes });
      assert.equal(confirmAll(draft).readiness, "executable-mapping", meaning);
    }
  });

  it("send profit as before or after fees only as the trader answered", () => {
    assert.ok(build(choices({ pnl: { ordinal: 6, meaning: "gross" } })).entries.some(e => e.target === "financial.reportedGrossPnl"));
    assert.ok(build(choices({ pnl: { ordinal: 6, meaning: "net" } })).entries.some(e => e.target === "financial.reportedNetPnl"));
  });

  it("use the currency, number style, quantity sign and price precision the trader chose", () => {
    const draft = build(choices({ currency: "CAD", numbers: { decimalSeparator: ",", groupingSeparator: "." }, quantitySign: "signed-positive-buy", precision: { pricesAreExact: false, priceScale: 2 } }));
    assert.deepEqual(draft.currency, { source: "file", value: "CAD", allowMixed: false });
    assert.equal(draft.entries.find(e => e.target === "instrument.settlementCurrency")?.input.kind === "constant" && (draft.entries.find(e => e.target === "instrument.settlementCurrency")!.input as { value: string }).value, "CAD");
    assert.deepEqual(draft.entries.find(e => e.target === "price")?.transforms, [{ kind: "canonical-decimal", decimalSeparator: ",", groupingSeparator: "." }]);
    assert.equal(draft.action?.quantitySign, "signed-positive-buy");
    assert.deepEqual(draft.workflowContext?.sourcePrecision, { pricesAreExact: false, priceScale: 2 });
  });

  it("use the timezone the trader chose and never one taken from the file", () => {
    assert.deepEqual(build(choices({ timezone: "Europe/London" })).time?.timezone, { kind: "confirmed", value: "Europe/London" });
  });

  it("remove columns the trader no longer uses", () => {
    const edits = simpleMappingEdits(choices({ existingTargets: ["external.orderId", "price"] }));
    assert.ok(edits.some(e => e.kind === "remove-entry" && e.target === "external.orderId"));
    assert.ok(!edits.some(e => e.kind === "remove-entry" && e.target === "price"));
  });
});

describe("reading the file", () => {
  it("needs the trader to choose when day and month could swap, and shows each reading", () => {
    const readings = readDates(["10/03/2026 09:31:04", "10/06/2026 13:12:55"]);
    assert.deepEqual(readings.map(r => r.order), ["mdy", "dmy"]);
    assert.equal(readings[0]!.example, "3 Oct 2026, 9:31:04 AM");
    assert.equal(readings[1]!.example, "10 Mar 2026, 9:31:04 AM");
  });

  it("offers only the reading that fits every date", () => {
    assert.deepEqual(readDates(["10/03/2026 09:31:04", "25/03/2026 10:00:00"]).map(r => r.format), ["dd/MM/yyyy HH:mm:ss"]);
    assert.deepEqual(readDates(["2026-10-03T09:31:04"]).map(r => r.format), ["yyyy-MM-ddTHH:mm:ss"]);
    assert.deepEqual(readDates(["Oct 3 2026"]), []);
  });

  it("recognizes plain buy and sell words, and asks about Long, Short, BTO and the rest", () => {
    assert.equal(recognizeSide(" Sell"), "sell", "Tradovate and NinjaTrader pad B/S with a space");
    assert.equal(recognizeSide("bot"), "buy");
    for (const word of ["Long", "SHORT", "BTO", "STC", "X"]) assert.equal(recognizeSide(word), null, word);
  });

  it("lists each Buy/Sell word once, compared the way the importer compares them", () => {
    assert.deepEqual(distinctWords([" Sell", "sell", " Buy", "BUY", ""]), ["Sell", "Buy"]);
  });

  it("reads number style only when the samples settle it", () => {
    assert.deepEqual(numberStyleOf(["21,418.25", "4.12"]), { decimalSeparator: ".", groupingSeparator: "," });
    assert.deepEqual(numberStyleOf(["1.234,50", "4,12"]), { decimalSeparator: ",", groupingSeparator: "." });
    assert.equal(numberStyleOf(["1,234"]), null, "one thousand or 1.234: ask");
    assert.equal(numberStyleOf(["1.234"]), null);
  });
});

describe("the screens", () => {
  const match = read("components/app/import-flow/MatchStep.tsx"), preview = read("components/app/import-flow/PreviewStep.tsx"), flow = read("components/app/import-flow/ImportFlow.tsx");

  it("confirm only the requests shown on screen, and stop if they changed", () => {
    assert.match(match, /await confirmReviewedDetails\(controller, shownReview,/);
    assert.match(match, /captureReviewedDetails\(controller.getSnapshot\(\)\)/);
    assert.doesNotMatch(match, /for \(const request of shown\)/, "the bound sequence is covered by handler tests");
  });

  it("approve only the preview on screen, with its summary beside the button", () => {
    assert.match(preview, /if \(now\.preview\?\.previewDigest !== shownDigest \|\| !now\.previewCurrent\) return;/);
    assert.match(preview, /Importing adds exactly the trades shown here\./);
    assert.match(preview, /summary\.unknownTotalCost/, "fee warnings use the whole preview, not the visible page");
  });

  it("upload only after a recognized header or explicit checked column names", () => {
    assert.match(flow, /if \(!file \|\| !headerReady \|\| savingPlatform\) return;/);
    assert.match(flow, /await uploadSelectedFile\(controller, file,/);
  });
});

describe("King's Chrome QA fixes (2026-10-16)", () => {
  const flow = read("components/app/import-flow/ImportFlow.tsx"), match = read("components/app/import-flow/MatchStep.tsx");

  it("never resends answers that are already saved, so checking again is quick", async () => {
    const { unchangedEdit } = await import("../components/app/import-flow/simple-mapping.ts");
    const draft = build(choices());
    for (const edit of simpleMappingEdits(choices())) assert.equal(unchangedEdit(edit, draft), true, edit.kind);
    const changed = simpleMappingEdits(choices({ timezone: "Europe/London" })).filter(edit => !unchangedEdit(edit, draft));
    assert.deepEqual(changed.map(edit => edit.kind), ["set-time"]);
    assert.equal(unchangedEdit(simpleMappingEdits(choices())[0]!, null), false, "with no saved draft, everything is sent");
  });

  it("holds each step's place with a loading card, so the page never goes blank or shows an earlier step", () => {
    assert.match(flow, /const loadingSaved = !!state\.sessionId && \(!state\.session \|\| \(state\.session\.state === "preview-ready" && !state\.preview\)\);/);
    assert.match(flow, /screen === "loading" && <StepLoading/);
    assert.match(flow, /if \(!current\) return <StepLoading title="Reading your file"/);
    assert.match(flow, /screen === "match" && !\(account && context\?\.accountId === state\.accountId && context\.sessionId === state\.sessionId\) && <StepLoading/);
    assert.doesNotMatch(flow, /Reading your saved details\./);
  });

  it("shows progress while saving answers, and reads plainly", () => {
    assert.match(match, /progress\?\.total \? "Saving your answers" : "Checking"/);
    assert.doesNotMatch(match, /Saving your answers, \$\{/);
    assert.doesNotMatch(match, /in order: trim surrounding spaces|scope execution; basis/);
  });

  it("calls a file with no platform 'your file', never 'Other / my own spreadsheet'", () => {
    assert.match(flow, /useState\(initialPlatform === "other"\)/);
    assert.match(flow, /const platform = unsure \|\| platformId === "other" \? null : platformById\(platformId\);/);
  });
});
