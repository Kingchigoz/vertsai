import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as jsx from "react/jsx-runtime";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import * as S from "../lib/support/service.ts";
import * as queuePage from "../lib/support/queue-page.ts";
import * as queueCounts from "../lib/support/queue-counts.ts";
import * as supportModel from "../lib/support/model.ts";
import type { CountFilter, CountQuery } from "../lib/support/queue-counts.ts";
import * as holdStatus from "../lib/support/hold-status.ts";
import * as copy from "../lib/support/copy.ts";
import type { HoldCopy } from "../lib/support/deletion-log.ts";
import type { SupportIssue } from "../lib/support/model.ts";
import type { SupportDoc } from "../lib/support/store.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { DAY, memoryContext } from "./helpers/support-memory.ts";

async function seed(count = 120, waiting = false) {
  const m = memoryContext();
  const template = await S.talkToPerson(m.ctx, { uid: "seed", email: null }, { chatId: null, category: "other", summary: "Queue seed" });
  m.col("supportIssues").clear();
  m.col("supportMessages").clear();
  m.col("supportAudit").clear();
  for (let i = 0; i < count; i++) {
    // Equal timestamps exercise the document-id tiebreak across page boundaries.
    const at = new Date(m.now.getTime() + Math.floor(i / 3) * 1000);
    m.put("supportIssues", { ...template, id: `queue-${String(i).padStart(3, "0")}`, createdAt: at, updatedAt: at,
      ...(waiting ? { status: "waiting on trader", waitingSince: at } : {}),
    });
  }
  if (waiting) m.advance(15 * DAY);
  m.writes.length = 0;
  m.reads.length = 0;
  return m;
}
const ids = (docs: { id: string }[]) => docs.map((d) => d.id);
const expected = (start: number, count: number) => Array.from({ length: count }, (_, n) => `queue-${String(start - n).padStart(3, "0")}`);

async function renderQueue(m: Awaited<ReturnType<typeof seed>>, params = {}) {
  const loaded = loadLearningAction("app/app/admin/support/page.tsx", {
    "react/jsx-runtime": jsx,
    "next/link": { default: "a" },
    "@/components/layout/AppPage": { AppPage: "main" },
    "@/lib/support/admin-gate": { requireSupportAdminPage: async () => {} },
    "@/lib/support/firestore-store": { supportContext: () => m.ctx },
    "@/lib/deletion/tombstone-log": { firestoreTombstoneLog: () => ({ listHolds: async () => new Map() }) },
    "@/lib/support/copy": copy,
    "@/lib/support/hold-status": holdStatus,
    "@/lib/support/model": supportModel,
    "@/lib/support/service": S,
    "@/lib/support/queue-page": queuePage,
  }) as unknown as { default: (props: unknown) => Promise<ReactElement> };
  return renderToStaticMarkup(await loaded.default({ searchParams: Promise.resolve(params) }));
}

/** The real Firestore adapter over a query fake; no SDK initialisation or network. */
export function firestorePageStore(docs: SupportDoc[]) {
  const calls: { orders: [unknown, string][]; after: unknown[]; take: number; filters: CountQuery; projection?: string }[] = [];
  const countCalls: CountQuery[] = [];
  const existenceCalls: string[][] = [];
  class FakeTimestamp {
    readonly date: Date;
    constructor(date: Date) { this.date = date; }
    static fromDate(date: Date) { return new FakeTimestamp(date); }
    toDate() { return this.date; }
  }
  const and = (...queries: CountQuery[]): CountQuery => queries.reduce<CountQuery>((left, right) => left.flatMap((a) => right.map((b) => [...a, ...b])), [[]]);
  const Filter = {
    where: (field: string, op: CountFilter[1], value: unknown): CountQuery => [[[field, op, value]]],
    and,
    or: (...queries: CountQuery[]): CountQuery => queries.flat(),
  };
  const matches = (d: SupportDoc, filters: CountQuery) => filters.some((clause) => clause.every(([field, op, raw]) => {
    const value = raw instanceof FakeTimestamp ? raw.toDate() : raw;
    const actual = d[field];
    if (actual === undefined) return false;
    if (op === "==") return actual === value;
    if (op === "in") return (value as readonly unknown[]).includes(actual);
    return actual instanceof Date && value instanceof Date && (op === "<" ? actual < value : actual <= value);
  }));
  const query = (orders: [unknown, string][] = [], after: unknown[] = [], take = Infinity, filters: CountQuery = [[]], projection?: string) => ({
    orderBy(field: unknown, direction: string) { return query([...orders, [field, direction]], after, take, filters, projection); },
    startAfter(...values: unknown[]) { return query(orders, values, take, filters, projection); },
    limit(n: number) { return query(orders, after, n, filters, projection); },
    where(field: string | CountQuery, op?: CountFilter[1], value?: unknown) {
      return query(orders, after, take, and(filters, typeof field === "string" ? Filter.where(field, op!, value) : field), projection);
    },
    select(field: string) { return query(orders, after, take, filters, field); },
    doc(id: string) { return { id }; },
    count() {
      return { async get() {
        countCalls.push(filters);
        return { data: () => ({ count: docs.filter((d) => matches(d, filters)).length }) };
      } };
    },
    async get() {
      if (projection) {
        assert.equal(projection, "holdReason");
      } else {
        assert.ok(take === 50 || take === 1, "every issue-content read is bounded");
        assert.ok(orders[0]?.[0] === "createdAt");
      }
      calls.push({ orders, after, take, filters, projection });
      const time = (d: SupportDoc) => (d.createdAt as Date).getTime();
      const [at, id] = after as [FakeTimestamp | undefined, string | undefined];
      const direction = orders[0]?.[1] === "asc" ? 1 : -1;
      const page = docs.filter((d) => matches(d, filters)).sort((a, b) => direction * (time(a) - time(b) || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id))))
        .filter((d) => !at || time(d) < at.date.getTime() || (time(d) === at.date.getTime() && Buffer.compare(Buffer.from(d.id), Buffer.from(id!)) < 0))
        .slice(0, take);
      return { empty: !page.length, docs: page.map((d) => ({ id: d.id, data: () => ({ ...d, createdAt: FakeTimestamp.fromDate(d.createdAt as Date) }) })) };
    },
  });
  const db = {
    collection(name: string) { assert.equal(name, "supportIssues"); return query(); },
    async getAll(...args: unknown[]) {
      const options = args.pop();
      assert.deepEqual(options, { fieldMask: ["holdReason"] });
      const refs = args as { id: string }[];
      assert.ok(refs.length <= 100);
      existenceCalls.push(refs.map((r) => r.id));
      return refs.map(({ id }) => ({ id, exists: docs.some((d) => d.id === id) }));
    },
  };
  const mod = loadLearningAction("lib/support/firestore-store.ts", {
    "server-only": {},
    "firebase-admin/firestore": { Timestamp: FakeTimestamp, FieldPath: { documentId: () => "__name__" }, Filter },
    "@/lib/firestore/admin": { getAdminDb: () => assert.fail("must use the supplied database") },
    "./queue-page.ts": queuePage,
    "./queue-counts.ts": queueCounts,
    "./model.ts": supportModel,
  }) as unknown as typeof import("../lib/support/firestore-store.ts");
  return { store: mod.firestoreSupportStore(db as never), calls, countCalls, existenceCalls };
}

describe("SAZ-02 bounded admin queue", () => {
  it("pages 120 issues as 50/50/20 in createdAt/id order, reproducibly and without overlap", async () => {
    const m = await seed();
    const first = await m.store.issuePage();
    assert.deepEqual(ids(first.issues), expected(119, 50));
    assert.ok(first.nextCursor);
    const second = await m.store.issuePage(first.nextCursor);
    assert.deepEqual(ids(second.issues), expected(69, 50));
    assert.deepEqual(await m.store.issuePage(first.nextCursor), second);
    assert.ok(second.nextCursor);
    const third = await m.store.issuePage(second.nextCursor);
    assert.deepEqual(ids(third.issues), expected(19, 20));
    assert.equal(third.nextCursor, null);
    assert.equal(new Set([...first.issues, ...second.issues, ...third.issues].map((d) => d.id)).size, 120);
    assert.deepEqual(await m.store.issuePage("garbage"), first);
  });

  it("settles only the selected 50, counts the whole queue, and keeps the existing priority sort within it", async () => {
    const m = await seed(120, true);
    const selected = await m.store.issuePage();
    m.reads.length = 0;
    const page = await S.listQueue(m.ctx);
    assert.equal(page.rows.length, 50);
    assert.deepEqual(ids(page.rows), ids([...selected.issues].sort((a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime())), "oldest first within equal priority (id ties retain query order)");
    assert.equal(page.counts.total, 120);
    assert.equal(page.nextCursor, selected.nextCursor);
    const selectedIds = new Set(ids(selected.issues));
    for (const issue of m.docs("supportIssues")) assert.equal(Boolean(issue.resolvedAt), selectedIds.has(issue.id));
    assert.ok(m.writes.length > 0);
    assert.ok(m.writes.every((w) => w.startsWith("set supportIssues/") ? selectedIds.has(w.split("/")[1]!) : w.startsWith("set supportAudit/")));
    assert.ok(m.docs("supportAudit").every((d) => selectedIds.has(d.issueId as string)));
    assert.equal(m.reads.filter((r) => r.startsWith("supportIssues/")).length, 100, "50 page reads and 50 settle reads");
    const next = await S.listQueue(m.ctx, "all", undefined, page.nextCursor);
    assert.equal(next.rows.length, 50);
    assert.ok(next.rows.every((r) => !selectedIds.has(r.id)));
    const last = await S.listQueue(m.ctx, "all", undefined, next.nextCursor);
    assert.equal(last.rows.length, 20);
    assert.equal(last.nextCursor, null);
    assert.equal((await S.listQueue(m.ctx, "all", undefined, "garbage")).rows.length, 50);

    const priority = await seed();
    const urgent = priority.col("supportIssues").get("queue-119")!;
    priority.put("supportIssues", { ...urgent, urgent: true, category: "security" });
    const holds = new Map([["queue-000", { kind: "supportIssue" as const, holdReason: "chargeback" as const, holdStartedAt: priority.now, liftedAt: null }]]);
    const sorted = await S.listQueue(priority.ctx, "all", holds);
    assert.equal(sorted.rows[0]!.id, urgent.id, "urgent takes priority within the page");
    assert.equal(sorted.counts.activeHoldCopiesWithoutRecord, 0, "an off-page record is found by whole-queue hold comparison");
    const incident = await S.listQueue(priority.ctx, "incident");
    assert.equal(incident.rows.length, 1);
    assert.equal(incident.counts.total, 120, "whole-queue counts are before view filtering");
    assert.ok(incident.nextCursor, "filtered pages retain navigation even if few rows match");
  });

  it("the Firestore adapter uses bounded ordered queries and returns no cursor for full final pages", async () => {
    const m = await seed();
    const f = firestorePageStore(m.docs("supportIssues"));
    const first = await f.store.issuePage();
    const second = await f.store.issuePage(first.nextCursor);
    const third = await f.store.issuePage(second.nextCursor);
    assert.deepEqual(ids(first.issues), expected(119, 50));
    assert.deepEqual(ids(second.issues), expected(69, 50));
    assert.deepEqual(ids(third.issues), expected(19, 20));
    assert.equal(third.nextCursor, null);
    assert.deepEqual(f.calls.map((c) => c.take), [50, 1, 50, 1, 50]);
    assert.deepEqual(await f.store.issuePage(first.nextCursor), second);
    assert.deepEqual(await f.store.issuePage("garbage"), first);
    const full = firestorePageStore(m.docs("supportIssues").slice(0, 50));
    assert.equal((await full.store.issuePage()).nextCursor, null);
    assert.deepEqual(full.calls.map((c) => c.take), [50, 1]);
    assert.deepEqual(await firestorePageStore([]).store.issuePage(), { issues: [], nextCursor: null });
  });

  it("pins an urgent issue older than 60 normal issues only on page one, without duplicates", async () => {
    const m = await seed(120);
    m.put("supportIssues", { ...m.col("supportIssues").get("queue-000")!, urgent: true, category: "security" });
    m.put("supportIssues", { ...m.col("supportIssues").get("queue-001")!, urgent: true, category: "security", resolvedAt: m.now, resolution: "fixed" });
    const first = await S.listQueue(m.ctx);
    assert.deepEqual(ids(first.pinnedRows), ["queue-000"]);
    assert.equal(first.rows[0]!.id, "queue-000");
    assert.equal(first.rows.filter((r) => r.id === "queue-000").length, 1);
    const second = await S.listQueue(m.ctx, "all", undefined, first.nextCursor);
    const third = await S.listQueue(m.ctx, "all", undefined, second.nextCursor);
    for (const page of [second, third]) {
      assert.deepEqual(page.pinnedRows, []);
      assert.ok(page.rows.every((r) => r.id !== "queue-000"));
    }
    assert.ok(third.rows.some((r) => r.id === "queue-001" && r.resolved));
    assert.deepEqual(ids((await S.listQueue(m.ctx, "incident")).pinnedRows), ["queue-000"]);
    assert.deepEqual((await S.listQueue(m.ctx, "privacy")).pinnedRows, []);
    assert.deepEqual(ids((await S.listQueue(m.ctx, "all", undefined, "garbage")).pinnedRows), ["queue-000"]);

    m.put("supportIssues", { ...m.col("supportIssues").get("queue-119")!, urgent: true, category: "security" });
    const overlap = await S.listQueue(m.ctx);
    assert.equal(overlap.rows.filter((r) => r.id === "queue-119").length, 1, "a pin occupying a raw page slot is excluded there too");
    const html = await renderQueue(m);
    assert.match(html, /Open urgent issues — pinned/);
    assert.equal((html.match(/href="\/app\/admin\/support\/queue-000"/g) ?? []).length, 1);
    assert.doesNotMatch(await renderQueue(m, { cursor: first.nextCursor }), /Open urgent issues — pinned/);
  });

  it("caps pins and settle work at 50 + 50, filters auto-resolved candidates and reports overflow", async () => {
    const m = await seed(120, true);
    for (const doc of m.docs("supportIssues").slice(0, 60)) m.put("supportIssues", { ...doc, urgent: true, category: "security", status: "recorded", waitingSince: null });
    const page = await S.listQueue(m.ctx);
    assert.equal(page.pinnedRows.length, 50);
    assert.equal(page.counts.urgentOpen, 60);
    assert.equal(m.writes.filter((w) => w.startsWith("set supportIssues/")).length, 50, "only 50 auto-closed normal page records are settled");
    assert.match(await renderQueue(m), /Showing 50 of 60 open urgent issues/);
    const next = await S.listQueue(m.ctx, "incident", undefined, page.nextCursor);
    assert.deepEqual(new Set(ids(next.rows)), new Set(expected(59, 10)), "overflow incidents remain in the paged list");

    const stale = await seed(120, true);
    for (const doc of stale.docs("supportIssues").slice(0, 60)) stale.put("supportIssues", { ...doc, urgent: true, category: "security" });
    const closed = await S.listQueue(stale.ctx);
    assert.deepEqual(closed.pinnedRows, []);
    assert.equal(closed.counts.urgentOpen, 0);
    assert.equal(stale.writes.filter((w) => w.startsWith("set supportIssues/")).length, 100, "50 pin candidates + 50 page records, no unbounded settling");
  });

  it("counts all 120 mixed issues identically across three pages, including off-page holds", async () => {
    const m = await seed(120);
    const holds = new Map<string, HoldCopy>();
    const old = new Date(m.now.getTime() - 100 * DAY);
    const due = new Date(m.now.getTime() - 1);
    for (const [i, doc] of m.docs("supportIssues").entries()) {
      const kind = i % 12;
      const patch: Partial<SupportIssue> = {};
      if ([0, 4, 6, 9].includes(kind)) Object.assign(patch, { urgent: true, category: "security" });
      if ([1, 5].includes(kind)) Object.assign(patch, { category: "privacy_request", deadlineAt: due });
      if ([1, 9].includes(kind)) Object.assign(patch, { privacyDueAt: due, ownerEmail: "admin@example.test" });
      if ([2, 9].includes(kind)) Object.assign(patch, { deadlineAt: due });
      if (kind === 9) Object.assign(patch, { privacyRequest: true, ownerEmail: null }); // overlapping overdue branches count once
      if ([4, 5].includes(kind)) Object.assign(patch, { resolvedAt: m.now, resolution: "fixed", status: "fixed" });
      if (kind === 6) Object.assign(patch, { status: "waiting on trader", waitingSince: new Date(m.now.getTime() - 14 * DAY), deadlineAt: due });
      if ([3, 5, 8, 10, 11].includes(kind)) Object.assign(patch, { holdReason: "chargeback", holdStartedAt: old, holdReviewedAt: [8, 11].includes(kind) ? m.now : null });
      if (kind === 10) patch.holdStartedAt = new Date(m.now.getTime() - 90 * DAY);
      if (kind === 11) Object.assign(patch, { status: "waiting on trader", waitingSince: new Date(m.now.getTime() - 13 * DAY), ownerEmail: "admin@example.test", deadlineAt: m.now });
      const updated: SupportDoc = { ...doc, ...patch };
      if ([1, 5].includes(kind)) delete updated.privacyRequest; // legacy categories still count
      if ([1, 2].includes(kind)) delete updated.privacyDueAt; // acceptance overdue must not require this optional field
      m.put("supportIssues", updated);
      if ([5, 7, 8, 11].includes(kind)) holds.set(doc.id, { kind: "supportIssue", holdReason: "chargeback", holdStartedAt: old, liftedAt: kind === 8 ? m.now : null });
    }
    holds.set("gone", { kind: "supportIssue", holdReason: "chargeback", holdStartedAt: old, liftedAt: null });
    const original = m.docs("supportIssues");
    const first = await S.listQueue(m.ctx, "all", holds);
    const second = await S.listQueue(m.ctx, "all", holds, first.nextCursor);
    const third = await S.listQueue(m.ctx, "all", holds, second.nextCursor);
    assert.deepEqual(second.counts, first.counts);
    assert.deepEqual(third.counts, first.counts);
    assert.deepEqual(first.counts, {
      total: 120, open: 90, urgentOpen: 20, privacyOpen: 20, overdue: 30, onHold: 50,
      holdsDueForReview: 30, holdsOutOfSync: 40, activeHoldCopiesWithoutRecord: 1,
      byStatus: { recorded: 80, "team on it": 0, "waiting on trader": 20, "waiting on engineering": 0, fixed: 20, reopened: 0 },
    });
    const oracle = original.map((doc) => S.queueRow(doc as unknown as SupportIssue, m.now, holds));
    assert.equal(first.counts.open, oracle.filter((r) => !r.resolved).length);
    assert.equal(first.counts.overdue, oracle.filter((r) => r.overdue).length);
    const f = firestorePageStore(original);
    assert.deepEqual(await f.store.issueCounts(m.now), await m.store.issueCounts(m.now));
    assert.equal(f.calls.length, 0, "counts use aggregates, never issue-content reads");
    assert.equal(f.countCalls.length, 22);
    const state = await f.store.issueHoldState([...holds].filter(([, c]) => c.liftedAt === null).map(([id]) => id));
    assert.equal(state.heldIds.size, 50);
    assert.equal(state.existingCopyIds.size, 30);
    assert.equal(state.existingCopyIds.has("gone"), false);
    assert.equal(f.calls[0]!.projection, "holdReason");
    assert.deepEqual(f.existenceCalls[0], [...holds].filter(([id, c]) => c.liftedAt === null && !state.heldIds.has(id)).map(([id]) => id));
  });

  it("the Firestore pinned query is separate, ordered, limited to 50, and composite indexes cover all aggregate clauses", async () => {
    const m = await seed(120);
    for (const doc of m.docs("supportIssues")) m.put("supportIssues", { ...doc, urgent: true });
    const f = firestorePageStore(m.docs("supportIssues"));
    assert.deepEqual(ids(await f.store.urgentIssues()), Array.from({ length: 50 }, (_, n) => `queue-${String(n).padStart(3, "0")}`));
    assert.deepEqual(f.calls[0], { orders: [["createdAt", "asc"]], after: [], take: 50, filters: [[["urgent", "==", true], ["resolvedAt", "==", null]]], projection: undefined });
    await f.store.issueCounts(m.now);
    assert.ok(f.countCalls.some((q) => q[0]?.length === 0), "whole-collection total count()");
    assert.ok(f.countCalls.some((query) => query.some((clause) => clause.some(([field]) => field === "waitingSince"))), "aggregates subtract lazy auto-resolution");
    const indexes = JSON.parse(readFileSync("firestore.indexes.json", "utf8")).indexes as { collectionGroup: string; fields: { fieldPath: string; order: string }[] }[];
    assert.ok(indexes.some((i) => i.collectionGroup === "supportIssues" && JSON.stringify(i.fields) === JSON.stringify(["urgent", "resolvedAt", "createdAt"].map((fieldPath) => ({ fieldPath, order: "ASCENDING" })))), "pinned query composite");
    await queueCounts.countQueue(m.now, async (clauses) => {
      for (const clause of clauses) {
        const equality = clause.filter(([, op]) => op === "==" || op === "in").map(([field]) => field).sort();
        const range = clause.filter(([, op]) => op === "<" || op === "<=").map(([field]) => field).sort();
        const fields = [...equality, ...range].map((fieldPath) => ({ fieldPath, order: "ASCENDING" }));
        // Equality-only clauses use Firestore's single-field index merging.
        if (fields.length > 1 && range.length > 0) assert.ok(indexes.some((i) => i.collectionGroup === "supportIssues" && JSON.stringify(i.fields) === JSON.stringify(fields)), JSON.stringify(fields));
      }
      return 0;
    });
    await f.store.issueHoldState(Array.from({ length: 205 }, (_, i) => `absent-${i}`));
    assert.deepEqual(f.existenceCalls.map((ids) => ids.length), [100, 100, 5]);
  });

  it("validates cursor shape, timestamps and document ids before querying", () => {
    const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    for (const bad of ["garbage", "!", "a".repeat(4097), encode(null), encode({}), encode([1]), encode([1, "ok", 2]), encode(["1", "ok"]), encode([null, "ok"]), encode([1.1, "ok"]), encode([9e15, "ok"]), encode([0, ""]), encode([0, "a/b"]), encode([0, "."]), encode([0, ".."]), encode([0, "__bad__"]), encode([0, "a".repeat(1501)])]) {
      assert.equal(queuePage.decodeIssueCursor(bad), null, bad);
    }
    const now = new Date("2026-10-18T12:00:00Z");
    assert.deepEqual(queuePage.decodeIssueCursor(queuePage.encodeIssueCursor(now, "queue-001")), { createdAt: now, id: "queue-001" });
  });

  it("admin navigation preserves view and uses whole-queue wording", () => {
    const source = readFileSync("app/app/admin/support/page.tsx", "utf8");
    assert.match(source, /typeof params.cursor === "string"/);
    assert.match(source, /listQueue\([^\n]+, cursor\)/);
    assert.match(source, /URLSearchParams\(\{ view,/);
    assert.doesNotMatch(source, /On this page:/);
    assert.match(source, /active hold copies with no record/);
    assert.match(source, /nextCursor \? <Link[^\n]+Next 50/);
    assert.match(source, /cursor \? <Link[^\n]+First page/);
  });
});
