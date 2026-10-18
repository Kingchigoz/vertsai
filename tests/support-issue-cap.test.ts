import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as S from "../lib/support/service.ts";
import * as adminConfig from "../lib/support/admin-config.ts";
import { SUPPORT_ISSUE_LIMIT_REACHED } from "../lib/support/copy.ts";
import { deleteSupportUserData } from "../lib/support/deletion.ts";
import { issueDay, issueUsageId, SUPPORT_ISSUE_DAILY_LIMIT, usageExpireAt } from "../lib/support/rate-limit.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { memoryContext } from "./helpers/support-memory.ts";

const T = { uid: "trader-issue-cap", email: "trader@example.test" };
type Mem = ReturnType<typeof memoryContext>;
const create = (m: Mem, chatId: string | null = null) => S.talkToPerson(m.ctx, T, { chatId, category: "other", summary: "Please help with my theme" });
async function fill(m: Mem, count = SUPPORT_ISSUE_DAILY_LIMIT) {
  for (let i = 0; i < count; i++) await create(m);
}
async function refusedWithoutWrites(m: Mem, work: () => Promise<unknown>) {
  const before = m.snapshot();
  const writes = [...m.writes];
  await assert.rejects(work(), (error: unknown) => error instanceof S.SupportIssueLimitReached && error.message === SUPPORT_ISSUE_LIMIT_REACHED && error.status === 429);
  assert.deepEqual(m.writes, writes, "no issue, message, audit, usage or chat writes");
  assert.equal(m.snapshot(), before, "all records unchanged");
}

describe("SAZ-02 new non-critical issue cap", () => {
  it("allows 10, refuses the 11th atomically, and resets at Edmonton midnight rather than UTC midnight", async () => {
    const m = memoryContext(new Date("2026-10-17T23:59:59Z")); // Oct 17, 5:59 PM MDT
    assert.equal(SUPPORT_ISSUE_DAILY_LIMIT, 10);
    await fill(m);
    assert.equal(m.docs("supportIssues").length, 10);
    assert.equal(m.docs("supportMessages").length, 10);
    assert.equal(m.docs("supportAudit").length, 10);
    const usage = m.col("supportUsage").get(issueUsageId(T.uid, m.now))!;
    assert.deepEqual(usage, { id: `${T.uid}__issues-mt-2026-10-17`, uid: T.uid, day: issueDay(m.now), count: 10, expireAt: usageExpireAt(m.now) });
    assert.equal(SUPPORT_ISSUE_LIMIT_REACHED, "You've opened 10 support issues today. Please reply in one of your open issues, or try again tomorrow.");
    await refusedWithoutWrites(m, () => create(m));
    m.at(new Date("2026-10-18T00:00:00Z"));
    await refusedWithoutWrites(m, () => create(m));
    m.at(new Date("2026-10-18T05:59:59Z"));
    await refusedWithoutWrites(m, () => create(m));
    m.at(new Date("2026-10-18T06:00:00Z"));
    await create(m);
    assert.equal(m.docs("supportIssues").length, 11);
    assert.equal(m.col("supportUsage").get(issueUsageId(T.uid, m.now))!.count, 1);
    assert.equal(issueDay(new Date("2026-11-02T06:59:59Z")), "issues-mt-2026-11-01");
    assert.equal(issueDay(new Date("2026-11-02T07:00:00Z")), "issues-mt-2026-11-02", "MST midnight after DST");
  });

  it("privacy routing and a chat handoff at the cap write nothing; existing issue replies still work", async () => {
    const m = memoryContext();
    const chat = await S.askSophia(m.ctx, T, { chatId: null, question: "How does the calendar work?" }, { articles: [] });
    await fill(m);
    await refusedWithoutWrites(m, () => S.askSophia(m.ctx, T, { chatId: chat.chatId, question: "Please delete my personal data" }, { articles: [] }));
    await refusedWithoutWrites(m, () => create(m, chat.chatId));
    assert.equal(m.col("supportChats").get(chat.chatId!)!.issueId, null);
    const issue = m.docs("supportIssues")[0]!;
    await S.traderReplyToIssue(m.ctx, T.uid, issue.id, "More detail about my problem");
    assert.ok(m.docs("supportMessages").some((d) => d.issueId === issue.id && d.text === "More detail about my problem"));
    assert.equal(m.docs("supportIssues").length, 10);
  });

  it("privacy issues below the cap use the same issue counter", async () => {
    const m = memoryContext();
    const result = await S.askSophia(m.ctx, T, { chatId: null, question: "Please delete my personal data" }, { articles: [] });
    assert.ok(result.issueId);
    assert.equal(m.col("supportIssues").get(result.issueId!)!.privacyRequest, true);
    assert.equal(m.col("supportUsage").get(issueUsageId(T.uid, m.now))!.count, 1);
  });

  it("critical Sophia reports and urgent picked categories bypass the cap without counting", async () => {
    const m = memoryContext();
    await fill(m);
    const usage = structuredClone(m.docs("supportUsage"));
    for (const question of ["I think my account was hacked", "I can see another trader's trades in my account", "I was charged twice this month", "I'm locked out of my account"]) {
      const r = await S.askSophia(m.ctx, T, { chatId: null, question }, { articles: [] });
      assert.ok(r.issueId);
      assert.equal(m.col("supportIssues").get(r.issueId!)!.urgent, true);
    }
    for (const category of ["security", "payment failure", "login failure"]) {
      assert.equal((await S.talkToPerson(m.ctx, T, { chatId: null, category, summary: "An urgent problem" })).urgent, true);
    }
    assert.deepEqual(m.docs("supportUsage"), usage);
    await refusedWithoutWrites(m, () => create(m));
  });

  it("N1: all seven critical routes leave issue usage unchanged at counts 0 through 9", async () => {
    for (let count = 0; count < 10; count++) {
      const m = memoryContext();
      await fill(m, count);
      const usage = structuredClone(m.docs("supportUsage"));
      const key = issueUsageId(T.uid, m.now);
      const counter = structuredClone(m.col("supportUsage").get(key));
      const unchanged = () => {
        assert.deepEqual(m.col("supportUsage").get(key), counter, `issue counter unchanged at ${count}`);
        assert.deepEqual(m.docs("supportUsage"), usage);
      };
      for (const [question, category] of [
        ["I think my account was hacked", "security"],
        ["I was charged twice this month", "payment failure"],
        ["I can see another trader's trades in my account", "security"],
        ["I'm locked out of my account", "login failure"],
      ]) {
        const result = await S.askSophia(m.ctx, T, { chatId: null, question }, { articles: [], rephrase: async () => assert.fail("no model call") });
        assert.ok(result.issueId);
        const issue = m.col("supportIssues").get(result.issueId)!;
        assert.equal(issue.urgent, true);
        assert.equal(issue.category, category);
        unchanged();
      }
      for (const category of ["security", "payment failure", "login failure"]) {
        const issue = await S.talkToPerson(m.ctx, T, { chatId: null, category, summary: "An urgent problem" });
        assert.equal(issue.urgent, true);
        assert.equal(issue.category, category);
        unchanged();
      }
      assert.equal(m.docs("supportIssues").length, count + 7, "each route creates an issue");
    }
  });

  it("N2: invalid chat handoffs below the cap leave usage, writes and issues unchanged", async () => {
    for (const kind of ["foreign", "missing", "ended/already linked"]) {
      const m = memoryContext();
      await fill(m, 3);
      const chat = await S.askSophia(m.ctx, T, { chatId: null, question: "How does the calendar work?" }, { articles: [] });
      let chatId = chat.chatId!;
      if (kind === "missing") chatId = "missing-chat";
      else {
        const doc = m.col("supportChats").get(chatId)!;
        m.put("supportChats", { ...doc, ...(kind === "foreign"
          ? { uid: "another-trader" }
          : { issueId: m.docs("supportIssues")[0]!.id, resolvedAt: m.now }) });
      }
      const usage = structuredClone(m.docs("supportUsage"));
      assert.equal(m.col("supportUsage").get(issueUsageId(T.uid, m.now))!.count, 3);
      const issues = structuredClone(m.docs("supportIssues"));
      const writes = [...m.writes];
      const snapshot = m.snapshot();
      await assert.rejects(create(m, chatId), (error: unknown) => kind === "ended/already linked"
        ? error instanceof Error && error.message === "this chat already has an issue"
        : error instanceof S.SupportNotFound);
      assert.deepEqual(m.docs("supportUsage"), usage, kind);
      assert.deepEqual(m.writes, writes, kind);
      assert.deepEqual(m.docs("supportIssues"), issues, kind);
      assert.equal(m.snapshot(), snapshot, `all records unchanged: ${kind}`);
    }
  });

  it("two parallel creations at count 9 cannot both succeed (the memory store serialises transactions)", async () => {
    const m = memoryContext();
    await fill(m, 9);
    const before = m.writes.length;
    const results = await Promise.allSettled([create(m), create(m)]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const rejected = results.find((r) => r.status === "rejected");
    assert.ok(rejected?.status === "rejected" && rejected.reason instanceof S.SupportIssueLimitReached);
    assert.equal(m.docs("supportIssues").length, 10);
    assert.equal(m.docs("supportMessages").length, 10);
    assert.equal(m.docs("supportAudit").length, 10);
    assert.equal(m.col("supportUsage").get(issueUsageId(T.uid, m.now))!.count, 10);
    assert.equal(m.writes.length - before, 4, "only the winning transaction's counter, issue, message and audit");
  });

  it("the issue counter is covered by existing account-data deletion and TTL", async () => {
    const m = memoryContext();
    await create(m);
    m.advance(3 * 86_400_000);
    assert.equal(await m.store.countExpired("supportUsage", m.now), 1);
    await deleteSupportUserData(m.ctx, T.uid);
    assert.equal(m.docs("supportUsage").length, 0);
  });

  it("both actions redirect capped traders, including locked traders, to the server-rendered message", async () => {
    const m = memoryContext();
    class Redirect extends Error {}
    // No billing dependency is supplied: the session remains sufficient after access expiry (LOCK-P).
    const actions = loadLearningAction("app/app/support/actions.ts", {
      "next/cache": { revalidatePath: () => {} },
      "next/navigation": { redirect: (href: string) => { throw new Redirect(href); } },
      "@/lib/auth/session": { getSessionUser: async () => T },
      "@/lib/firestore/admin": { getAdminDb: () => assert.fail("no trade reads") },
      "@/lib/support/admin-config": adminConfig,
      "@/lib/support/provider": { sophiaRephraser: async () => null },
      "@/lib/support/firestore-store": { supportContext: () => m.ctx },
      "@/lib/support/service": S,
    });
    const form = new FormData();
    form.set("category", "other");
    form.set("summary", "My trial expired and I need help");
    await assert.rejects(actions.talkToPersonAction!(form), (e: unknown) => e instanceof Redirect && e.message.startsWith("/app/support/issues/"));
    await fill(m, 9);
    const before = [...m.writes];
    form.set("question", "Please delete my personal data");
    for (const name of ["talkToPersonAction", "askSophiaAction"]) {
      await assert.rejects(actions[name]!(form), (e: unknown) => e instanceof Redirect && e.message === "/app/support?issueLimit=1");
    }
    assert.deepEqual(m.writes, before);
    const page = readFileSync("app/app/support/page.tsx", "utf8");
    assert.doesNotMatch(page, /["']use client["']/);
    assert.match(page, /params.issueLimit === "1".*\{SUPPORT_ISSUE_LIMIT_REACHED\}/);
  });
});
