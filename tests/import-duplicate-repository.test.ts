import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importHarness } from "./helpers/import-firestore.ts";
import { reconstruct } from "../lib/trading/import/reconstruct.ts";
import type { SourceExecution } from "../lib/trading/import/source.ts";
import type { ImportWorkItem } from "../lib/trading/import/jobs.ts";
import { IMPORT_BUDGET, validateWork } from "../lib/trading/import/jobs.ts";

function work(accountId = "account", rounds = 2, sameSecond = true): ImportWorkItem[] {
  const rows: SourceExecution[] = Array.from({ length: rounds * 2 }, (_, sequence) => ({
    sequence, symbol: "SYNTH", side: sequence % 2 ? "sell" : "buy", quantity: "1", price: sequence % 2 ? "11" : "10",
    at: sameSecond ? "2026-09-01T14:00:00Z" : new Date(Date.parse("2026-09-01T14:00:00Z") + sequence * 60_000).toISOString(),
    feeMinor: 0, externalId: null, orderId: null, reportedPnlMinor: null, sourceAccountRef: null, line: sequence + 2, raw: {},
  }));
  return reconstruct(rows, accountId, "stocks", {}).trades.map((t) => ({ tradeId: t.tradeId, identities: t.sourceIdentities,
    input: { accountId, symbol: t.symbol, market: "stocks", instrument: { market: "stocks", settlementCurrency: "USD" }, executions: t.executions, reportedNetPnlMinor: null, source: "import", grouping: { strategy: "flat-to-flat", version: 1 } },
  }));
}
function workFromRounds(rounds: readonly number[], accountId = "account"): ImportWorkItem[] {
  const base = Date.parse("2026-09-01T14:00:00Z");
  const rows: SourceExecution[] = rounds.flatMap((round, position) => ([
    { side: "buy" as const, price: "10", at: new Date(base + round * 120_000).toISOString() },
    { side: "sell" as const, price: "11", at: new Date(base + round * 120_000 + 60_000).toISOString() },
  ].map((value, offset) => ({
    sequence: position * 2 + offset,
    symbol: "SYNTH",
    quantity: "1",
    feeMinor: 0,
    externalId: null,
    orderId: null,
    reportedPnlMinor: null,
    sourceAccountRef: null,
    line: position * 2 + offset + 2,
    raw: {},
    ...value,
  }))));
  return reconstruct(rows, accountId, "stocks", {}).trades.map((t) => ({
    tradeId: t.tradeId,
    identities: t.sourceIdentities,
    input: { accountId, symbol: t.symbol, market: "stocks", instrument: { market: "stocks", settlementCurrency: "USD" }, executions: t.executions, reportedNetPnlMinor: null, source: "import", grouping: { strategy: "flat-to-flat", version: 1 } },
  }));
}
const candidates = (items: ImportWorkItem[]) => items.map((i) => ({ tradeId: i.tradeId, sourceIdentities: i.identities }));
async function prepare(h: ReturnType<typeof importHarness>, items: ImportWorkItem[], uid = "owner", account = "account") {
  return h.jobs.prepareImportJob(uid, account, items, {});
}
const tradeDocs = (h: ReturnType<typeof importHarness>) => [...h.store.keys()].filter((p) => /^users\/[^/]+\/trades\/[^/]+$/.test(p));

describe("Phase 1 claims and durable import jobs", () => {
  it("rejects invalid plan identities, destinations and oversized positions before job writes", async () => {
    const h = importHarness(); h.seed();
    const items = work("account", 1);
    assert.throws(() => validateWork([...items, ...items], "account"), /same identity/);
    assert.throws(() => validateWork(items, "other"), /destination/);
    const oversized = structuredClone(items);
    oversized[0]!.identities = Array.from({ length: IMPORT_BUDGET.claimsPerItem + 1 }, () => items[0]!.identities[0]!);
    await assert.rejects(prepare(h, oversized), /budget/);
    assert.equal(h.writes.length, 0);
  });
  it("keeps cross-source identity conflicts explicit when richer IDs change the evidence", async () => {
    const h = importHarness(); h.seed(); const items = work("account", 1);
    await h.jobs.runImportJob("owner", "account", await prepare(h, items));
    const changed = structuredClone(items);
    changed[0]!.identities[0]!.event = "a".repeat(64);
    await assert.rejects(h.imports.knownFingerprints("owner", "account", candidates(changed)), /overlaps/);
    assert.equal(tradeDocs(h).length, 1);
  });
  it("bounds each manifest/apply pass and never calls an unfinished job completed", async () => {
    const h = importHarness(); h.seed(); const items = work("account", 51, false);
    const id = await prepare(h, items);
    let job = await h.jobs.runImportJob("owner", "account", id);
    assert.equal(job.state, "preparing"); assert.equal(job.prepared, 50); assert.equal(job.processed, 0);
    assert.equal(tradeDocs(h).length, 0);
    assert.equal(await prepare(h, items), id);
    job = await h.jobs.runImportJob("owner", "account", id);
    assert.equal(job.state, "applying"); assert.equal(job.processed, 50); assert.equal(job.completedAt, null);
    job = await h.jobs.runImportJob("owner", "account", id);
    assert.equal(job.state, "completed"); assert.equal(job.committed, 51);
  });
  it("recovers a manifest interrupted before any trade could be written", async () => {
    const h = importHarness(); h.seed(); const items = work();
    let once = true;
    h.failure((paths) => { if (once && paths.some((p) => p.endsWith("/items/000001"))) { once = false; throw new Error("manifest interruption"); } });
    await assert.rejects(prepare(h, items), /manifest interruption/);
    assert.equal(tradeDocs(h).length, 0);
    h.failure(null); const id = await prepare(h, items);
    const job = await h.jobs.runImportJob("owner", "account", id);
    assert.equal(job.expected, 2); assert.equal(job.committed, 2);
  });
  it("preserves repeated partial fills and a crossing execution shared by two trades", async () => {
    for (const crossing of [false, true]) {
      const h = importHarness(); h.seed();
      const rows: SourceExecution[] = (crossing ? ["buy", "sell", "buy"] : ["buy", "buy", "sell"]).map((side, sequence) => ({
        sequence, side: side as "buy" | "sell", symbol: "SYNTH", quantity: (crossing ? sequence === 1 : sequence === 2) ? "2" : "1", price: "10",
        at: crossing ? new Date(Date.parse("2026-09-01T14:00:00Z") + sequence * 1000).toISOString() : "2026-09-01T14:00:00Z",
        feeMinor: 0, externalId: null, orderId: null, reportedPnlMinor: null, sourceAccountRef: null, line: sequence + 2, raw: {},
      }));
      const items = reconstruct(rows, "account", "stocks", {}).trades.map((t) => ({ tradeId: t.tradeId, identities: t.sourceIdentities, input: { ...work("account", 1)[0]!.input, executions: t.executions } }));
      const id = await prepare(h, items); const result = await h.jobs.runImportJob("owner", "account", id);
      assert.equal(result.committed, crossing ? 2 : 1);
      assert.equal((await h.imports.knownFingerprints("owner", "account", candidates(items))).size, items.length);
    }
  });
  it("preserves identical same-second round trips and retries exactly once", async () => {
    const h = importHarness(); h.seed(); const items = work();
    assert.equal(new Set(items.map((i) => i.tradeId)).size, 2);
    const id = await prepare(h, items);
    const done = await h.jobs.runImportJob("owner", "account", id);
    assert.equal(done.state, "completed"); assert.equal(done.committed, 2); assert.equal(done.processed, done.expected);
    assert.equal(tradeDocs(h).length, 2);
    assert.equal(await prepare(h, items), id);
    assert.equal((await h.jobs.runImportJob("owner", "account", id)).committed, 2);
    assert.equal(tradeDocs(h).length, 2);
    const known = await h.imports.knownFingerprints("owner", "account", candidates(items));
    assert.equal(known.size, 2);
    assert.ok(h.queries.every((q) => !q.path.endsWith("/trades") || q.limit === 1), "normal path never scans history");
    for (const path of tradeDocs(h)) assert.equal(h.store.get(path)?.tradingDay, "2026-09-01");
  });
  it("serializes racing requests for the same job without double counting", async () => {
    const h = importHarness(); h.seed(); const items = work(); const id = await prepare(h, items);
    const race=await Promise.allSettled([h.jobs.runImportJob("owner", "account", id), h.jobs.runImportJob("owner", "account", id)]);
    assert.equal(race.filter(result=>result.status==="fulfilled").length,1);assert.equal((race.find(result=>result.status==="rejected") as PromiseRejectedResult).reason.code,"worker-busy");
    await h.jobs.resumeImportJob("owner","account",id);
    const job = await h.jobs.getImportJob("owner", "account", id);
    assert.equal(job?.committed, 2); assert.equal(job?.processed, 2); assert.equal(tradeDocs(h).length, 2);
    assert.ok(h.conflicts() > 0);
  });
  it("prevents different overlapping jobs racing into duplicate executions", async () => {
    const h = importHarness(); h.seed(); const all = work("account", 2, false);
    const first = await prepare(h, all), second = await prepare(h, [all[0]!]);
    const race=await Promise.allSettled([h.jobs.runImportJob("owner", "account", first), h.jobs.runImportJob("owner", "account", second)]);
    assert.equal(race.filter(result=>result.status==="fulfilled").length,1);assert.equal((race.find(result=>result.status==="rejected") as PromiseRejectedResult).reason.code,"worker-busy");
    await h.jobs.resumeImportJob("owner","account",first);await h.jobs.resumeImportJob("owner","account",second);
    assert.equal(tradeDocs(h).length, 2);
    const jobs = [await h.jobs.getImportJob("owner", "account", first), await h.jobs.getImportJob("owner", "account", second)];
    assert.equal(jobs.reduce((n, j) => n + j!.committed, 0), 2);
    assert.equal(jobs.reduce((n, j) => n + j!.duplicates, 0), 1);
  });
  it("coalesces singleton aliases across independently reconstructed overlapping files", async () => {
    for (const [firstRounds, secondRounds] of [
      [[0], [0, 1]],
      [[0, 1], [0]],
      [[0, 1], [1, 2]],
    ] as const) {
      const h = importHarness(); h.seed();
      const first = workFromRounds(firstRounds), second = workFromRounds(secondRounds);
      await h.jobs.runImportJob("owner", "account", await prepare(h, first));
      const secondId = await prepare(h, second);
      await h.jobs.runImportJob("owner", "account", secondId);
      const before = tradeDocs(h).length;
      const known = await h.imports.knownFingerprints("owner", "account", candidates(second));
      assert.equal(known.size, second.length);
      assert.equal(await prepare(h, second), secondId);
      assert.equal((await h.jobs.runImportJob("owner", "account", secondId)).state, "completed");
      assert.equal(tradeDocs(h).length, before);
    }
  });
  it("preserves ambiguity when a shorter file cannot identify repeated observations", async () => {
    const h = importHarness(); h.seed(); const id = await prepare(h, work()); await h.jobs.runImportJob("owner", "account", id);
    await assert.rejects(h.imports.knownFingerprints("owner", "account", candidates(work("account", 1))), /overlaps existing executions/);
    assert.equal(tradeDocs(h).length, 2);
  });
  it("records a partial failure atomically and resumes the original manifest", async () => {
    const h = importHarness(); h.seed(); const items = work("account", 3, false); const id = await prepare(h, items);
    let committed = 0;
    h.failure((paths) => { if (paths.some((p) => p.includes("/trades/")) && ++committed === 2) throw new Error("injected storage failure"); });
    await assert.rejects(h.jobs.runImportJob("owner", "account", id), /injected/);
    let job = await h.jobs.getImportJob("owner", "account", id);
    assert.equal(job?.state, "retryable-failure"); assert.equal(job?.committed, 1); assert.equal(job?.processed, 1); assert.equal(job?.completedAt, null);
    assert.equal(tradeDocs(h).length, 1);
    h.failure(null); job = await h.jobs.runImportJob("owner", "account", id);
    assert.equal(job.committed, 3); assert.equal(job.processed, 3); assert.equal(job.state, "completed"); assert.equal(tradeDocs(h).length, 3);
  });
  it("recovers an interrupted request from durable pending items without an HTTP result", async () => {
    const h = importHarness(); h.seed(); const id = await prepare(h, work());
    await h.jobs.applyImportItem("owner", "account", id, 0);
    assert.equal((await h.jobs.getImportJob("owner", "account", id))?.processed, 1);
    assert.equal((await h.jobs.runImportJob("owner", "account", id)).processed, 2);
  });
  it("isolates independent accounts and users, and denies foreign destinations", async () => {
    const h = importHarness(); h.seed(); h.seed("owner", "second"); h.seed("other", "account");
    const runs = [["owner", "account"], ["owner", "second"], ["other", "account"]];
    await Promise.all(runs.map(async ([uid, account]) => { const id = await prepare(h, work(account, 1), uid, account); await h.jobs.runImportJob(uid!, account!, id); }));
    assert.equal(tradeDocs(h).length, 3);
    await assert.rejects(prepare(h, work("foreign", 1), "owner", "foreign"), /unavailable/);
    const id = await prepare(h, work("account", 1));
    assert.equal(await h.jobs.getImportJob("owner", "second", id), null);
  });
  it("blocks richer financial evidence instead of overwriting or duplicating", async () => {
    const h = importHarness(); h.seed(); const items = work("account", 1);
    await h.jobs.runImportJob("owner", "account", await prepare(h, items));
    const changed = structuredClone(items); changed[0]!.input.executions[0]!.feeMinor = 1;
    assert.equal(changed[0]!.tradeId, items[0]!.tradeId);
    const id = await prepare(h, changed);
    await assert.rejects(h.jobs.runImportJob("owner", "account", id), /financial/);
    assert.equal((await h.jobs.getImportJob("owner", "account", id))?.state, "failed");
    assert.equal(tradeDocs(h).length, 1);
  });
  it("backfills legacy records explicitly without rewriting trades or money", async () => {
    const h = importHarness(); h.seed(); const items = work("account", 1);
    await h.trades.createTrade("owner", items[0]!.input, undefined, items[0]!.tradeId);
    const before = JSON.stringify(h.store.get(tradeDocs(h)[0]!));
    await assert.rejects(h.imports.knownFingerprints("owner", "account", candidates(items)), /index prepared/);
    const coverage = await h.coverage.backfillImportCoveragePage("owner", "account");
    assert.equal(coverage.state, "complete");
    assert.equal(JSON.stringify(h.store.get(tradeDocs(h)[0]!)), before);
    assert.equal((await h.imports.knownFingerprints("owner", "account", candidates(items))).size, 1);
  });
  it("preserves modern source evidence through an explicit coverage rebuild", async () => {
    const h = importHarness(); h.seed(); const items = work();
    await h.jobs.runImportJob("owner", "account", await prepare(h, items));
    let coverage = await h.coverage.backfillImportCoveragePage("owner", "account", true);
    while (coverage.state !== "complete") coverage = await h.coverage.backfillImportCoveragePage("owner", "account");
    assert.equal((await h.imports.knownFingerprints("owner", "account", candidates(work()))).size, 2);
  });
  it("keeps coverage valid for metadata edits and refuses to publish guessed claims after identity edits", async () => {
    const h = importHarness(); h.seed(); const items = work("account", 1);
    await h.jobs.runImportJob("owner", "account", await prepare(h, items));
    const accountPath = "users/owner/accounts/account";
    const token = h.store.get(accountPath)?.tradeMutationToken;
    const financialToken = h.store.get(accountPath)?.tradeFinancialMutationToken;
    const trade = items[0]!;
    assert.ok(!("financial" in trade.input),"This accepted legacy fixture retains numeric input.");
    await h.trades.updateTrade("owner", trade.tradeId, {
      ...trade.input,
      journal: { notes: "Identity-neutral note", reflection: "Reviewed", tags: ["reviewed"], screenshots: ["users/owner/private/example.png"] },
    }, 1);
    assert.equal(h.store.get(accountPath)?.tradeMutationToken, token);
    assert.equal(h.store.get(accountPath)?.tradeFinancialMutationToken, financialToken);
    assert.equal((await h.imports.knownFingerprints("owner", "account", candidates(items))).size, 1);

    const feeChanged = {
      ...trade.input,
      executions: trade.input.executions.map((execution, index) =>
        index === 0 ? { ...execution, feeMinor: execution.feeMinor + 1 } : execution),
    };
    await h.trades.updateTrade("owner", trade.tradeId, feeChanged, 2);
    assert.equal(h.store.get(accountPath)?.tradeMutationToken, token);
    assert.notEqual(h.store.get(accountPath)?.tradeFinancialMutationToken, financialToken);
    assert.equal((await h.imports.knownFingerprints("owner", "account", candidates(items))).size, 1);

    const changed = { ...trade.input, executions: trade.input.executions.map((execution, index) => index === 0 ? { ...execution, at: "2026-09-01T13:59:59Z" } : execution) };
    await h.trades.updateTrade("owner", trade.tradeId, changed, 3);
    assert.notEqual(h.store.get(accountPath)?.tradeMutationToken, token);
    await assert.rejects(h.imports.knownFingerprints("owner", "account", candidates(items)), /index prepared/);
    await assert.rejects(h.coverage.backfillImportCoveragePage("owner", "account", true), /claim review/);
    assert.notEqual(h.store.get(`${accountPath}/importIdentity/coverage`)?.token, h.store.get(accountPath)?.tradeMutationToken);
  });
  it("invalidates historical coverage after a manual mutation instead of trusting stale claims", async () => {
    const h = importHarness(); h.seed(); const items = work("account", 1); await h.jobs.runImportJob("owner", "account", await prepare(h, items));
    await h.trades.createTrade("owner", { ...items[0]!.input, symbol: "OTHER" });
    await assert.rejects(h.imports.knownFingerprints("owner", "account", candidates(items)), /index prepared/);
  });
  it("keeps legacy backfill unpublished across pages and detects concurrent account changes", async () => {
    const h = importHarness(); h.seed(); const items = work("account", 2, false);
    for (const i of items) await h.trades.createTrade("owner", i.input, undefined, i.tradeId);
    assert.equal((await h.coverage.backfillImportCoveragePage("owner", "account")).state, "building");
    await assert.rejects(h.imports.knownFingerprints("owner", "account", candidates(items)), /index prepared/);
    await h.trades.createTrade("owner", { ...items[0]!.input, symbol: "NEW" });
    await assert.rejects(h.coverage.backfillImportCoveragePage("owner", "account"), /changed/);
    let coverage = await h.coverage.backfillImportCoveragePage("owner", "account", true);
    while (coverage.state !== "complete") coverage = await h.coverage.backfillImportCoveragePage("owner", "account");
    assert.equal(coverage.scanned, 3);
    assert.ok(h.queries.filter((q) => q.path.endsWith("/trades")).every((q) => q.limit <= 2));
  });
  it("indexes work independently of history size once coverage is published", async () => {
    const h = importHarness(); h.seed();
    h.put("users/owner/accounts/account/importIdentity/coverage", { version: 1, generation: "covered", token: null, state: "complete", cursor: null, scanned: 10_000 });
    const before = h.reads.length;
    const known = await h.imports.knownFingerprints("owner", "account", candidates(work("account", 1)));
    assert.equal(known.size, 0); assert.equal(h.reads.length - before, 4);
    assert.equal(h.queries.length, 0);
  });
  it("resumes manifest and application passes from the durable plan without source work", async () => {
    const h = importHarness(); h.seed(); const items = workFromRounds(Array.from({ length: 51 }, (_, i) => i));
    const id = await prepare(h, items);
    assert.ok([...h.store.keys()].some((path) => path.includes(`/imports/${id}/plan/`)));
    let job = await h.jobs.resumeImportJob("owner", "account", id);
    while (job.state !== "completed") job = await h.jobs.resumeImportJob("owner", "account", id);
    assert.equal(job.committed, 51);
    assert.equal(tradeDocs(h).length, 51);
  });
  it("discovers and resumes a duplicate-only job after a lost response without repeating completed items", async () => {
    const h = importHarness(); h.seed();
    const rounds = Array.from({ length: 51 }, (_, i) => i);
    const original = workFromRounds(rounds);
    const originalId = await prepare(h, original);
    let originalJob = await h.jobs.resumeImportJob("owner", "account", originalId);
    while (originalJob.state !== "completed") originalJob = await h.jobs.resumeImportJob("owner", "account", originalId);

    // Same executions, independently reconstructed in another source order: a distinct
    // immutable plan whose every item resolves to an existing Trade.
    const duplicatePlan = workFromRounds([...rounds].reverse());
    const duplicateId = await prepare(h, duplicatePlan);
    const discovered = await h.jobs.listResumableImportJobs("owner", ["account"]);
    assert.ok(discovered.some((job) => job.id === duplicateId));
    let duplicateJob = await h.jobs.resumeImportJob("owner", "account", duplicateId);
    const firstProcessed = duplicateJob.processed;
    assert.ok(firstProcessed > 0 && firstProcessed < duplicateJob.expected);
    while (duplicateJob.state !== "completed") duplicateJob = await h.jobs.resumeImportJob("owner", "account", duplicateId);
    assert.equal(duplicateJob.committed, 0);
    assert.equal(duplicateJob.duplicates, 51);
    assert.equal(tradeDocs(h).length, 51);
    assert.equal((await h.jobs.resumeImportJob("owner", "account", duplicateId)).processed, 51);
  });
  it("discovers unfinished jobs by owned Account before applying bounded limits", async () => {
    const h = importHarness();
    h.seed("owner", "active-a");
    h.seed("owner", "active-b");
    h.seed("owner", "excluded");
    h.seed("other", "active-a");
    const job = (accountId: string, state: string, startedAt: string) => ({
      version: 1, accountId, state, expected: 1, prepared: 1, processed: 0,
      committed: 0, duplicates: 0, startedAt,
    });
    for (let index = 0; index < 25; index += 1) {
      h.put(
        `users/owner/imports/excluded-${String(index).padStart(2, "0")}`,
        job("excluded", "applying", `2026-09-${String(index + 1).padStart(2, "0")}T00:00:00Z`),
      );
    }
    h.put("users/owner/imports/active-a-job", job("active-a", "applying", "2026-09-27T01:00:00Z"));
    h.put("users/owner/imports/active-b-job", job("active-b", "retryable-failure", "2026-09-27T02:00:00Z"));
    h.put("users/owner/imports/completed", job("active-a", "completed", "2026-09-27T03:00:00Z"));
    h.put("users/other/imports/foreign", job("active-a", "applying", "2026-09-27T04:00:00Z"));

    const writesBefore = h.writes.length;
    const discovered = await h.jobs.listResumableImportJobs("owner", ["active-a", "active-b"]);
    assert.deepEqual(Array.from(discovered, ({ id }) => id), ["active-b-job", "active-a-job"]);
    assert.equal(h.writes.length, writesBefore, "discovery cannot create another logical import");
    assert.equal(h.queries.length, 2, "one bounded query per active Account");
    assert.ok(h.queries.every(({ limit }) => limit === 20));
    assert.equal((await h.jobs.listResumableImportJobs("other", ["active-a"]))[0]?.id, "foreign");
  });
});
