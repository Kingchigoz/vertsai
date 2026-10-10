import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildDataset, type SourceTrade } from "../lib/insights/dataset.ts";
import { buildInterpretationPrompt, interpretationVersion, readInterpretation, readSummary, SUMMARY_MIN_FINDINGS } from "../lib/insights/interpret.ts";
import { investigate, publish } from "../lib/insights/orchestrator.ts";
import { decideWording } from "../lib/insights/reservation.ts";
import type { StoredInsights } from "../lib/insights/stored.ts";
import { readStoredInsights } from "../lib/insights/stored.ts";
import { runTraderInsights } from "../lib/insights/trader.ts";
import type { InsightsReport } from "../lib/insights/types.ts";
import { briefingText, insightsView } from "../lib/insights/view.ts";
import { history, noise } from "./helpers/insights-data.ts";

/*
 * "What Vertsai sees": the model connects findings Vertsai already published, in the same request
 * that words them. It never sees a trade, never states a figure, never joins findings by cause,
 * and never lets one account's finding pass for the trader's whole trading.
 */

const NOW = new Date("2026-10-07T12:00:00Z");
const zone = (id: string) => ({ id, timezone: "America/New_York" });
const afterLoss = (accountId: string, seed: number, extra: Partial<Parameters<typeof history>[0]> = {}) =>
  history({ seed, days: 70, perDay: [3, 5], accountId, outcome: (i, r) => (i.afterLoss ? (r() < 0.22 ? 1 : -1) * (6_000 + Math.round(r() * 6_000)) : noise(r)), ...extra });

/** All accounts over two accounts: a pattern across both, and each account's own findings. */
function allAccounts(): InsightsReport {
  const byAccount: Record<string, SourceTrade[]> = { A: afterLoss("A", 11), B: afterLoss("B", 21, { currency: "CAD", start: "2026-04-06" }) };
  const runs = Object.entries(byAccount).map(([id, trades]) => {
    const options = { scope: { kind: "account" as const, accountId: id }, datasetVersion: `v-${id}`, now: NOW };
    const investigated = investigate(buildDataset(trades, [zone(id)], {}, { truncated: false }), options, { kind: "account", accountId: id });
    return { accountId: id, investigated, report: publish(investigated, options) };
  });
  const pooled = buildDataset([...byAccount.A!, ...byAccount.B!], [zone("A"), zone("B")], {}, { truncated: false });
  return runTraderInsights(pooled, runs, { scope: { kind: "all" }, datasetVersion: "v-all", now: NOW });
}

const report = allAccounts();
const prompt = buildInterpretationPrompt(report)!;
const accountFinding = report.insights.find((i) => i.origin.kind === "account")!;
const acrossFinding = report.insights.find((i) => i.origin.kind === "accounts")!;
const letterOf = (accountId: string) => Object.entries(prompt.accounts).find(([, id]) => id === accountId)![0];

const gemini = (json: unknown) => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(json) }] } }] });
const summarise = (text: string, uses = [acrossFinding.id, accountFinding.id]) => readSummary({ text, uses }, report, prompt);
const good = () =>
  `Separately, trades right after a loss have done worse in two of your accounts, and that is an area worth attention. In {${letterOf((accountFinding.origin as { accountId: string }).accountId)}}, ${accountFinding.polarity === "strength" ? "one pattern is working for you" : "another area is worth a look"}.`;

describe("What Vertsai sees: when it is asked for", () => {
  it("never with no findings: there is no request at all", () => {
    assert.equal(buildInterpretationPrompt({ insights: [] }), null);
  });

  it("never with one finding: it already explains itself, and a summary sent anyway is ignored", () => {
    const one = { ...report, insights: report.insights.slice(0, 1) };
    const single = buildInterpretationPrompt(one)!;
    assert.equal(single.summary, false);
    assert.doesNotMatch(single.system, /SUMMARY/u);
    assert.equal(readSummary({ text: "Separately, your trading shows one clear pattern worth a closer look this week.", uses: [one.insights[0]!.id, one.insights[0]!.id] }, one, single), null);
  });

  it("with two or more, in the same request as the per-finding wording", () => {
    assert.ok(report.insights.length >= SUMMARY_MIN_FINDINGS);
    assert.equal(prompt.summary, true);
    assert.match(prompt.system, /"summary":\{"text"/u, "one JSON reply carries both");
    assert.match(prompt.system, /"items":\[/u);
  });
});

describe("What Vertsai sees: it only ever sees published findings", () => {
  it("carries the published findings and nothing else: no trade, no account name", () => {
    for (const id of prompt.ids) assert.ok(report.insights.some((i) => i.id === id));
    assert.doesNotMatch(prompt.user, /\b[AB]-t\d{4}\b/u, "no trade ids");
    assert.doesNotMatch(prompt.user + prompt.system, /MAX50|Personal/u);
    assert.match(prompt.user, /Where: only in account \{[A-Z]\}/u, "an account's finding is marked as that account's");
    assert.match(prompt.user, /Where: separately in 2 accounts/u);
  });
});

describe("What Vertsai sees: checked before it is kept", () => {
  it("keeps a grounded, figure-free summary that keeps every finding to its scope", () => {
    const kept = summarise(good());
    assert.ok(kept, "a valid summary is kept");
    assert.deepEqual(Object.values(kept!.accounts), [(accountFinding.origin as { accountId: string }).accountId]);
  });

  it("refuses any figure", () => {
    assert.equal(summarise(good().replace("two of your accounts", "2 of your accounts")), null);
  });

  it("refuses causation, however it is phrased", () => {
    for (const joint of ["because of", "due to", "driven by", "which leads to", "resulting from", "as a result of", "caused by", "thanks to", "which explains"]) {
      assert.equal(summarise(`${good()} This is ${joint} how you trade after a loss.`), null, joint);
    }
  });

  it("refuses psychology, prediction and advice", () => {
    for (const phrase of ["You trade with more confidence now.", "Frustration shows after losses.", "This will continue next month.", "You should trade more on these days.", "Your discipline has improved."]) {
      assert.equal(summarise(`${good()} ${phrase}`), null, phrase);
    }
  });

  it("refuses findings it was not given, and a summary resting on fewer than two", () => {
    assert.equal(summarise(good(), [acrossFinding.id, "made-up"]), null);
    assert.equal(summarise(good(), [acrossFinding.id]), null);
    assert.equal(summarise(good(), [acrossFinding.id, acrossFinding.id]), null);
  });

  it("never lets one account's finding pass for the whole of the trader's trading", () => {
    const unnamed = good().replace(/In \{[A-Z]\}, /u, "");
    assert.equal(summarise(unnamed), null, "an account's finding must be named by its account");
    assert.equal(summarise(`${good()} Overall, your trading is improving.`), null, "no whole-trading claim without a whole-trading finding");
    assert.equal(summarise(good().replace(/\{[A-Z]\}/u, "{Z}")), null, "no account letter that was not given");
  });

  it("never turns a finding into a different quality: consistency only from a consistency finding", () => {
    const other = report.insights.find((i) => i.origin.kind === "account" && i.family !== "consistency")!;
    assert.ok(other, "the scenario has an account finding that is not about consistency");
    const named = `Separately, trades right after a loss have done worse in two of your accounts. In {${letterOf((other.origin as { accountId: string }).accountId)}}, another pattern stands out`;
    const uses = [acrossFinding.id, other.id];
    assert.ok(readSummary({ text: `${named}.`, uses }, report, prompt), "the plain version is kept");
    assert.equal(readSummary({ text: `${named} as your most consistent one.`, uses }, report, prompt), null);
    assert.equal(readSummary({ text: `${named}, and it has been steady.`, uses }, report, prompt), null);
  });

  it("connects findings and never re-ranks them: which finding leads is Vertsai's ranking, not the summary's", () => {
    assert.ok(summarise(good()), "\"an area worth attention\" is kept");
    for (const ranked of [
      "which most deserves attention",
      "and it is the most important finding",
      "and that is your biggest issue",
      "and it is your primary weakness",
      "and that is the main problem",
      "and it is the strongest concern",
      "and it matters most",
      "and it matters more than the rest",
      "and that should be the top priority",
      "and it is the clearest area worth attention",
      "where results slip the most",
    ]) {
      assert.equal(summarise(good().replace("and that is an area worth attention", ranked)), null, ranked);
    }
    assert.doesNotMatch(prompt.system, /most deserves attention/u, "the prompt no longer asks it to choose one");
  });

  it("still allows a finding's own superlative: \"strongest day\" is the finding, not a ranking", () => {
    const named = good().replace(/another area is worth a look|one pattern is working for you/u, "Fridays are your strongest day");
    assert.ok(summarise(named));
  });

  it("is too long, or shouts, and it is refused", () => {
    assert.equal(summarise(`${good()} ${"Separately, this stays worth a look. ".repeat(12)}`), null);
    assert.equal(summarise(`${good()} Great work!`), null);
  });

  it("a refused summary never costs the per-finding wording", () => {
    const body = gemini({ items: [{ id: prompt.ids[0], why: "This is worth a closer look at what your next trade after a loss looks like." }], summary: { text: "You won 63% lately.", uses: prompt.ids.slice(0, 2) } });
    const read = readInterpretation(body, report, prompt)!;
    assert.equal(Object.keys(read.items).length, 1);
    assert.equal(read.summary, null);
  });
});

describe("What Vertsai sees: on screen, and over time", () => {
  const names = { A: "MAX50", B: "Personal" };

  it("puts the account names back, and is not shown at all if an account is gone", () => {
    const kept = summarise(good())!;
    const text = briefingText(kept, names)!;
    assert.doesNotMatch(text, /[{}]/u);
    assert.match(text, /MAX50|Personal/u);
    assert.equal(briefingText(kept, {}), null);
    assert.equal(briefingText(null, names), null);
  });

  it("an unchanged report returns the stored summary; nothing is generated again", () => {
    const summary = summarise(good())!;
    const stored: StoredInsights = { report, hadPrevious: false, interpretation: { version: interpretationVersion(report), status: "ready", items: {}, summary, model: "m", at: NOW.toISOString() } };
    const decision = decideWording(readStoredInsights(JSON.parse(JSON.stringify(stored))), report.datasetVersion, 0, NOW);
    assert.equal(decision.kind, "cached");
    assert.deepEqual(decision.kind === "cached" && decision.summary, summary);
  });

  it("a changed report (new history, or a new prompt) gets one fresh attempt", () => {
    const stored: StoredInsights = { report, hadPrevious: false, interpretation: { version: "older:7:3", status: "ready", items: {}, summary: null, model: "m", at: NOW.toISOString() } };
    assert.equal(decideWording(stored, report.datasetVersion, 0, NOW).kind, "reserve");
  });

  it("without a summary (failed, refused, limit or no model) the page is exactly as before", () => {
    const view = insightsView(report, {}, names, false);
    assert.ok(view.all.length >= 2, "every finding still shows");
    assert.equal(briefingText(undefined, names), null);
    const failed: StoredInsights = { report, hadPrevious: false, interpretation: { version: interpretationVersion(report), status: "failed", items: {}, summary: null, model: "m", at: NOW.toISOString() } };
    assert.equal(decideWording(failed, report.datasetVersion, 0, NOW).kind, "failed", "never retried on its own");
  });
});
