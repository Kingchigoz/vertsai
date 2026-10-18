import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as S from "../lib/support/service.ts";
import * as queuePage from "../lib/support/queue-page.ts";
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

/** The real Firestore adapter over a query fake; no SDK initialisation or network. */
function firestorePageStore(docs: SupportDoc[]) {
  const calls: { orders: [unknown, string][]; after: unknown[]; take: number }[] = [];
  class FakeTimestamp {
    readonly date: Date;
    constructor(date: Date) { this.date = date; }
    static fromDate(date: Date) { return new FakeTimestamp(date); }
    toDate() { return this.date; }
  }
  const query = (orders: [unknown, string][] = [], after: unknown[] = [], take = Infinity) => ({
    orderBy(field: unknown, direction: string) { return query([...orders, [field, direction]], after, take); },
    startAfter(...values: unknown[]) { return query(orders, values, take); },
    limit(n: number) { return query(orders, after, n); },
    async get() {
      assert.deepEqual(orders, [["createdAt", "desc"], ["__name__", "desc"]]);
      assert.ok(take === 50 || take === 1, "every read is bounded");
      calls.push({ orders, after, take });
      const time = (d: SupportDoc) => (d.createdAt as Date).getTime();
      const [at, id] = after as [FakeTimestamp | undefined, string | undefined];
      const page = [...docs].sort((a, b) => time(b) - time(a) || Buffer.compare(Buffer.from(b.id), Buffer.from(a.id)))
        .filter((d) => !at || time(d) < at.date.getTime() || (time(d) === at.date.getTime() && Buffer.compare(Buffer.from(d.id), Buffer.from(id!)) < 0))
        .slice(0, take);
      return { empty: !page.length, docs: page.map((d) => ({ id: d.id, data: () => ({ ...d, createdAt: FakeTimestamp.fromDate(d.createdAt as Date) }) })) };
    },
  });
  const db = { collection(name: string) { assert.equal(name, "supportIssues"); return query(); } };
  const mod = loadLearningAction("lib/support/firestore-store.ts", {
    "server-only": {},
    "firebase-admin/firestore": { Timestamp: FakeTimestamp, FieldPath: { documentId: () => "__name__" } },
    "@/lib/firestore/admin": { getAdminDb: () => assert.fail("must use the supplied database") },
    "./queue-page.ts": queuePage,
  }) as unknown as typeof import("../lib/support/firestore-store.ts");
  return { store: mod.firestoreSupportStore(db as never), calls };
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

  it("settles only the selected 50, counts the page, and keeps the existing priority sort within it", async () => {
    const m = await seed(120, true);
    const selected = await m.store.issuePage();
    m.reads.length = 0;
    const page = await S.listQueue(m.ctx);
    assert.equal(page.rows.length, 50);
    assert.deepEqual(ids(page.rows), ids([...selected.issues].sort((a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime())), "oldest first within equal priority (id ties retain query order)");
    assert.equal(page.counts.total, 50);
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
    assert.equal(sorted.counts.activeHoldCopiesOutsidePage, 1, "outside-page hold copies are not claimed to be missing records");
    const incident = await S.listQueue(priority.ctx, "incident");
    assert.equal(incident.rows.length, 1);
    assert.equal(incident.counts.total, 50, "counts are before view filtering");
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

  it("validates cursor shape, timestamps and document ids before querying", () => {
    const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    for (const bad of ["garbage", "!", "a".repeat(4097), encode(null), encode({}), encode([1]), encode([1, "ok", 2]), encode(["1", "ok"]), encode([null, "ok"]), encode([1.1, "ok"]), encode([9e15, "ok"]), encode([0, ""]), encode([0, "a/b"]), encode([0, "."]), encode([0, ".."]), encode([0, "__bad__"]), encode([0, "a".repeat(1501)])]) {
      assert.equal(queuePage.decodeIssueCursor(bad), null, bad);
    }
    const now = new Date("2026-10-18T12:00:00Z");
    assert.deepEqual(queuePage.decodeIssueCursor(queuePage.encodeIssueCursor(now, "queue-001")), { createdAt: now, id: "queue-001" });
  });

  it("admin navigation preserves view and labels counts as page-local", () => {
    const source = readFileSync("app/app/admin/support/page.tsx", "utf8");
    assert.match(source, /typeof params.cursor === "string"/);
    assert.match(source, /listQueue\([^\n]+, cursor\)/);
    assert.match(source, /URLSearchParams\(\{ view,/);
    assert.match(source, /On this page:/);
    assert.match(source, /nextCursor \? <Link[^\n]+Next 50/);
    assert.match(source, /cursor \? <Link[^\n]+First page/);
  });
});
