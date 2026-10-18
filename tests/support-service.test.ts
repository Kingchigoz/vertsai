import { describe, it } from "node:test";
import assert from "node:assert/strict";

import * as S from "../lib/support/service.ts";
import { maskEmail } from "../lib/support/mask.ts";
import { ISSUE_CHILD_COLLECTIONS, URGENT_CATEGORIES, SUPPORT_COLLECTIONS as C, type SupportIssue } from "../lib/support/model.ts";
import { SOPHIA_NO_ANSWER, SOPHIA_NO_TRADING_ADVICE, SOPHIA_PRIVACY_HANDOFF } from "../lib/support/copy.ts";
import { usageId } from "../lib/support/rate-limit.ts";
import type { KbArticle } from "../lib/support/kb.ts";
import { DAY, admin, memoryContext, memoryLog } from "./helpers/support-memory.ts";

const trader = { uid: "trader-1", email: "trader@example.test" };
const other = { uid: "trader-2", email: "other@example.test" };
const A = admin();
const ARTICLE: KbArticle = { id: "reset-password", version: 1, title: "Resetting your password", body: "Use Forgot password on the sign-in page.", keywords: ["password", "reset", "forgot"], approved: true, approvedBy: "Ava", approvedAt: "2026-10-17" };

const issueOf = (m: ReturnType<typeof memoryContext>, id: string) => m.col(C.issues).get(id) as unknown as SupportIssue;

/** Every child of the issue carries the issue's expireAt exactly (or none). */
function childrenMatch(m: ReturnType<typeof memoryContext>, id: string) {
  const parent = issueOf(m, id).expireAt?.getTime() ?? null;
  let n = 0;
  for (const c of ISSUE_CHILD_COLLECTIONS) {
    for (const d of m.docs(c).filter((d) => d.issueId === id)) {
      n++;
      assert.equal((d.expireAt as Date | undefined)?.getTime() ?? null, parent, `${c}/${d.id} expireAt differs from its issue`);
    }
  }
  assert.ok(n > 0);
}

describe("SUP-001 Sophia service", () => {
  it("with no approved article Sophia says she can't answer; no model call", async () => {
    const m = memoryContext();
    let calls = 0;
    const r = await S.askSophia(m.ctx, trader, { chatId: null, question: "How do I reset my password?" }, { articles: [], rephrase: async () => (calls++, "x") });
    assert.equal(r.answer!.kind, "no-answer");
    assert.equal(r.answer!.text, SOPHIA_NO_ANSWER);
    assert.equal(calls, 0);
  });

  it("answers only from an approved article, never citing it; the model may only reword that article", async () => {
    const m = memoryContext();
    const prompts: string[] = [];
    const r = await S.askSophia(m.ctx, trader, { chatId: null, question: "I forgot my password, how do I reset it?" }, { articles: [ARTICLE], rephrase: async (p) => (prompts.push(p.user), "Tap Forgot password when you sign in.") });
    assert.equal(r.answer!.kind, "article");
    /* King: Sophia never mentions help articles or sources; the reply is the plain answer. */
    assert.equal(r.answer!.text, "Tap Forgot password when you sign in.");
    assert.doesNotMatch(r.answer!.text, /help article|Resetting your password/i);
    assert.equal(prompts.length, 1);
    assert.match(prompts[0]!, /Use Forgot password on the sign-in page\./);
    const failing = await S.askSophia(m.ctx, trader, { chatId: r.chatId, question: "reset forgot password" }, { articles: [ARTICLE], rephrase: async () => null });
    assert.match(failing.answer!.text, /^Use Forgot password on the sign-in page\./, "model refusal falls back to the article's own text");
    const unapproved = await S.askSophia(m.ctx, trader, { chatId: null, question: "reset forgot password" }, { articles: [{ ...ARTICLE, approved: false }] });
    assert.equal(unapproved.answer!.kind, "no-answer");
  });

  it("stores the approved article fallback when an injected rephrase cites its source", async () => {
    const m = memoryContext();
    let modelCalls = 0;
    const r = await S.askSophia(m.ctx, trader, { chatId: null, question: "I forgot my password, how do I reset it?" }, {
      articles: [ARTICLE], rephrase: async () => (modelCalls++, "From the help article: Resetting your password. Use Forgot password."),
    });
    assert.equal(modelCalls, 1);
    assert.equal(r.answer!.kind, "article");
    assert.equal(r.answer!.articleId, ARTICLE.id);
    assert.equal(r.answer!.text, ARTICLE.body.trim());
    const stored = m.docs(C.messages).find((d) => d.from === "sophia")!;
    assert.equal(stored.articleId, ARTICLE.id);
    assert.equal(stored.text, ARTICLE.body.trim());

    const quotedTitle = await S.askSophia(m.ctx, trader, { chatId: r.chatId, question: "How do I reset my password?" }, {
      articles: [ARTICLE], rephrase: async () => (modelCalls++, `Read “${ARTICLE.title}” first.`),
    });
    assert.equal(quotedTitle.answer!.text, ARTICLE.body.trim());
    const apostropheTitle = await S.askSophia(m.ctx, trader, { chatId: quotedTitle.chatId, question: "How do I reset my password?" }, {
      articles: [ARTICLE], rephrase: async () => (modelCalls++, `Read '${ARTICLE.title}' first.`),
    });
    assert.equal(apostropheTitle.answer!.text, ARTICLE.body.trim());

    const plain = "Choose the CSV source file. Your source of income is unrelated.";
    const accepted = await S.askSophia(m.ctx, trader, { chatId: apostropheTitle.chatId, question: "How do I reset my password?" }, {
      articles: [ARTICLE], rephrase: async () => (modelCalls++, plain),
    });
    assert.equal(accepted.answer!.text, plain);
    assert.equal(modelCalls, 4);
  });

  it("refuses trading advice, with no model call", async () => {
    const m = memoryContext();
    let calls = 0;
    for (const q of ["Should I buy NQ here?", "What stop loss should I use?", "Was my trade on Tuesday a good trade?", "predict the market tomorrow"]) {
      const r = await S.askSophia(m.ctx, trader, { chatId: null, question: q }, { articles: [ARTICLE], rephrase: async () => (calls++, "x") });
      assert.equal(r.answer!.kind, "refused", q);
      assert.equal(r.answer!.text, SOPHIA_NO_TRADING_ADVICE);
    }
    assert.equal(calls, 0);
  });

  it("privacy requests and complaints: never answered by Sophia, an issue for a person, receivedAt set, no model call", async () => {
    const phrasings = [
      "Can I get a copy of all my data?",
      "I want to access my personal information",
      "Please correct my personal details, my email is wrong",
      "Delete my account",
      "please delete all my data",
      "delete my support chats",
      "Can you delete my conversations sooner?",
      "I want to make a complaint",
      "What information do you have about me stored?",
    ];
    for (const q of phrasings) {
      const m = memoryContext();
      let calls = 0;
      const r = await S.askSophia(m.ctx, trader, { chatId: null, question: q }, { articles: [ARTICLE], limit: 0, rephrase: async () => (calls++, "x") });
      assert.equal(r.answer!.kind, "privacy", q);
      assert.equal(r.answer!.text, SOPHIA_PRIVACY_HANDOFF);
      assert.equal(calls, 0, q);
      const issue = issueOf(m, r.issueId!);
      assert.equal(issue.category, "privacy_request");
      assert.deepEqual(issue.receivedAt, m.now);
      assert.equal(issue.status, "recorded");
      assert.equal(issue.ownerEmail, null, "unassigned: a person picks it up");
      assert.deepEqual(issue.deadlineAt, new Date(m.now.getTime() + 30 * DAY));
      assert.equal(m.docs(C.usage).filter((d) => (d.day as string).startsWith("sophia-mt-")).length, 0, "not counted against Sophia's limit");
      const q2 = await S.listQueue(m.ctx, "privacy");
      assert.equal(q2.rows.length, 1);
      assert.equal(q2.rows[0]!.privacyRequest, true);
      m.advance(30 * DAY);
      assert.equal((await S.listQueue(m.ctx)).rows[0]!.overdue, false, "not overdue at exactly 30 days");
      m.advance(1);
      assert.equal((await S.listQueue(m.ctx)).rows[0]!.overdue, true, "overdue after 30 days");
    }
  });

  it("a Privacy Officer request is a privacy request with privacyOfficer, routed to the configured holder or left unassigned", async () => {
    for (const q of ["I'd like to speak to your Privacy Officer", "privacy contact please", "Who is your privacy officer?"]) {
      const m = memoryContext();
      let calls = 0;
      const routed = await S.askSophia(m.ctx, trader, { chatId: null, question: q }, { privacyOfficer: "po@example.test", rephrase: async () => (calls++, "x") });
      const i = issueOf(m, routed.issueId!);
      assert.deepEqual([i.category, i.privacyOfficer, i.routedTo, i.ownerEmail, i.status], ["privacy_request", true, "po@example.test", null, "recorded"], q);
      assert.ok(i.receivedAt);
      assert.equal(calls, 0);
      const row = (await S.listQueue(m.ctx)).rows[0]!;
      assert.equal(row.privacyOfficer, true);
      assert.equal(row.routedTo, "p***@e***");
      m.advance(30 * DAY + 1);
      assert.equal((await S.listQueue(m.ctx)).rows[0]!.overdue, true);
      const unset = await S.askSophia(m.ctx, trader, { chatId: null, question: q }, {});
      assert.equal(issueOf(m, unset.issueId!).routedTo, null);
    }
  });

  it("Talk to a person: a privacy request in the form becomes privacy_request unless the category is critical", async () => {
    const m = memoryContext();
    const a = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "please delete my account" });
    assert.equal(a.category, "privacy_request");
    const b = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "privacy_request", summary: "anything at all" });
    assert.equal(b.category, "privacy_request");
    assert.ok(b.receivedAt);
    const c = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "login failure", summary: "can't log in, delete my data?" });
    assert.equal(c.category, "login failure");
    assert.equal(c.urgent, true);
  });

  it("critical categories are urgent and in the Incident Response queue; others are not", async () => {
    const m = memoryContext();
    for (const category of URGENT_CATEGORIES) {
      const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category, summary: "it broke badly" });
      assert.equal(i.urgent, true, category);
      assert.equal(i.status, "recorded");
    }
    const normal = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "importing trades", summary: "how do I import" });
    assert.equal(normal.urgent, false);
    const incident = await S.listQueue(m.ctx, "incident");
    assert.equal(incident.rows.length, URGENT_CATEGORIES.length);
    assert.ok(incident.rows.every((r) => r.urgent));
    const all = await S.listQueue(m.ctx);
    assert.equal(all.rows.at(-1)!.id, normal.id, "urgent first");
    assert.equal(all.counts.urgentOpen, URGENT_CATEGORIES.length);
    const audit = m.docs(C.audit).filter((a) => a.issueId !== normal.id);
    assert.ok(audit.every((a) => String(a.action).includes("incident response")));
    await assert.rejects(S.talkToPerson(m.ctx, trader, { chatId: null, category: "not a category", summary: "x x x" }), /category/);
  });

  it("Sophia's daily limit is her own: per trader, per Mountain day", async () => {
    const m = memoryContext(new Date("2026-10-17T12:00:00-06:00"));
    for (let i = 0; i < 3; i++) assert.equal((await S.askSophia(m.ctx, trader, { chatId: null, question: "hello there" }, { articles: [], limit: 3 })).limited, false);
    assert.equal((await S.askSophia(m.ctx, trader, { chatId: null, question: "hello there" }, { articles: [], limit: 3 })).limited, true);
    assert.equal((await S.askSophia(m.ctx, other, { chatId: null, question: "hello there" }, { articles: [], limit: 3 })).limited, false, "another trader's count is separate");
    assert.ok(m.col(C.usage).has(usageId(trader.uid, m.now)));
    assert.match(usageId(trader.uid, m.now), /__sophia-mt-2026-10-17$/);
    m.at(new Date("2026-10-18T00:00:01-06:00"));
    assert.equal((await S.askSophia(m.ctx, trader, { chatId: null, question: "hello there" }, { articles: [], limit: 3 })).limited, false, "resets at midnight Mountain time");
  });

  it("internal notes, audit, owner, evidence and hold never reach a trader view", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "the page is odd" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "note", text: "SECRET-NOTE internal only" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "handOff", evidence: "SECRET-EVIDENCE stack trace" });
    await S.placeIssueHold(m.ctx, memoryLog().log, A, i.id, "chargeback");
    const view = await S.traderIssueView(m.ctx, trader.uid, i.id);
    const list = await S.listTraderIssues(m.ctx, trader.uid);
    const text = JSON.stringify([view, list]);
    for (const secret of ["SECRET-NOTE", "SECRET-EVIDENCE", "chargeback", A.email, "hold", "audit", "owner"]) assert.ok(!text.includes(secret), `trader view leaks ${secret}`);
    assert.deepEqual(Object.keys(view).sort(), ["issue", "messages", "shared"]);
    assert.deepEqual(Object.keys(view.issue).sort(), ["category", "createdAt", "id", "resolved", "status", "statusLabel", "summary", "updatedAt"]);
    assert.ok(m.docs(C.notes).length === 1 && m.docs(C.messages).every((d) => !String(d.text).includes("SECRET")), "notes are their own collection");
    const adminView = await S.adminIssueView(m.ctx, i.id);
    assert.equal(adminView.notes.length, 1);
  });

  it("a trader can only see and act on their own records", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "mine only" });
    await assert.rejects(S.traderIssueView(m.ctx, other.uid, i.id), S.SupportNotFound);
    await assert.rejects(S.traderReplyToIssue(m.ctx, other.uid, i.id, "hi"), S.SupportNotFound);
    await assert.rejects(S.traderReopenIssue(m.ctx, other.uid, i.id), S.SupportNotFound);
    await assert.rejects(S.shareTrade(m.ctx, other.uid, { issueId: i.id }, "trade1", async () => true), S.SupportNotFound);
    assert.deepEqual(await S.listTraderIssues(m.ctx, other.uid), []);
    const chat = await S.askSophia(m.ctx, trader, { chatId: null, question: "hello there" }, { articles: [] });
    await assert.rejects(S.traderChatView(m.ctx, other.uid, chat.chatId!), S.SupportNotFound);
  });

  it("sharing stores one trade reference only; nothing reads the trade fields", async () => {
    const m = memoryContext();
    const chat = await S.askSophia(m.ctx, trader, { chatId: null, question: "hello there" }, { articles: [] });
    await S.shareTrade(m.ctx, trader.uid, { chatId: chat.chatId }, "abcTRADE_1", async () => true);
    await assert.rejects(S.shareTrade(m.ctx, trader.uid, { chatId: chat.chatId }, "../trades/x", async () => assert.fail("malformed ids must not reach the ownership check")), /reference/);
    const shared = m.docs(C.sharedItems);
    assert.equal(shared.length, 1);
    assert.deepEqual({ kind: shared[0]!.kind, itemId: shared[0]!.itemId, uid: shared[0]!.uid }, { kind: "trade", itemId: "abcTRADE_1", uid: trader.uid });
    assert.ok(m.reads.every((r) => /^support[A-Z]/.test(r)), "only Sophia's own collections were read");
  });

  for (const path of ["chat", "issue"] as const) {
    it(`sharing via ${path} checks ownership before any write; foreign and missing ids have the same refusal`, async () => {
      const m = memoryContext();
      const target = path === "chat"
        ? { chatId: (await S.askSophia(m.ctx, trader, { chatId: null, question: "hello there" }, { articles: [] })).chatId }
        : { issueId: (await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "sharing a trade" })).id };
      const trades = new Set([`users/${trader.uid}/trades/own`, `users/${other.uid}/trades/foreign`]);
      const checked: string[] = [];
      const ownsTrade = async (uid: string, tradeId: string) => {
        const key = `users/${uid}/trades/${tradeId}`;
        checked.push(key);
        return trades.has(key);
      };
      const before = [...m.writes];
      const refusals: Error[] = [];
      for (const tradeId of ["foreign", "missing"]) {
        await assert.rejects(S.shareTrade(m.ctx, trader.uid, target, tradeId, ownsTrade), (error: unknown) => {
          assert.ok(error instanceof S.SupportNotFound);
          refusals.push(error);
          return true;
        });
        assert.equal(m.docs(C.sharedItems).length, 0);
        assert.deepEqual(m.writes, before, "refused shares must not write anything");
      }
      assert.equal(refusals[0]!.constructor, refusals[1]!.constructor);
      assert.equal(refusals[0]!.message, refusals[1]!.message);
      assert.equal(refusals[0]!.message, "not found");
      await S.shareTrade(m.ctx, trader.uid, target, "own", ownsTrade);
      assert.deepEqual(checked, ["foreign", "missing", "own"].map((id) => `users/${trader.uid}/trades/${id}`));
      const shared = m.docs(C.sharedItems);
      assert.equal(shared.length, 1);
      assert.equal(shared[0]!.uid, trader.uid);
      assert.equal(shared[0]!.itemId, "own");
      assert.equal(m.writes.length, before.length + 1);
    });
  }

  it("expireAt: set on resolve, cleared on reopen, unset while open; every child matches its issue", async () => {
    const m = memoryContext();
    const chat = await S.askSophia(m.ctx, trader, { chatId: null, question: "hello there" }, { articles: [] });
    await S.shareTrade(m.ctx, trader.uid, { chatId: chat.chatId }, "t1", async () => true);
    const i = await S.talkToPerson(m.ctx, trader, { chatId: chat.chatId, category: "other", summary: "joined from chat" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "note", text: "internal" });
    assert.ok(!("expireAt" in issueOf(m, i.id)));
    childrenMatch(m, i.id);
    const t = m.now.getTime();
    await S.applyAdminOp(m.ctx, A, i.id, { op: "markFixed", kingApproved: true, reference: "Whisky 2026-10-17" });
    assert.equal(issueOf(m, i.id).expireAt!.getTime(), t + 30 * DAY);
    childrenMatch(m, i.id);
    assert.ok(m.docs(C.chats).every((c) => (c.expireAt as Date).getTime() === t + 30 * DAY), "the chat it came from too");
    await S.traderReopenIssue(m.ctx, trader.uid, i.id);
    assert.ok(!("expireAt" in issueOf(m, i.id)));
    childrenMatch(m, i.id);
  });

  it("auto-resolve: written back on the first read past day 14 (resolvedAt = since+14d, expireAt = since+44d), audit once, children match", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "waiting case" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "reply", message: "Can you send a screenshot?", waitForTrader: true });
    const since = m.now.getTime();
    childrenMatch(m, i.id);
    assert.equal(issueOf(m, i.id).expireAt!.getTime(), since + 44 * DAY);
    m.at(new Date(since + 14 * DAY - 1));
    await S.listQueue(m.ctx);
    assert.equal(issueOf(m, i.id).resolvedAt, null, "not at 13d23h59m");
    m.at(new Date(since + 14 * DAY + 5 * 3_600_000));
    const row = (await S.listQueue(m.ctx)).rows[0]!;
    assert.equal(row.resolved, true);
    assert.equal(row.resolution, "Closed: no reply in 14 days");
    const stored = issueOf(m, i.id);
    assert.equal(stored.resolvedAt!.getTime(), since + 14 * DAY);
    assert.equal(stored.expireAt!.getTime(), since + 44 * DAY);
    assert.equal(stored.status, "waiting on trader");
    childrenMatch(m, i.id);
    await S.listQueue(m.ctx);
    await S.traderIssueView(m.ctx, trader.uid, i.id);
    await S.listTraderIssues(m.ctx, trader.uid);
    const sys = m.docs(C.audit).filter((a) => a.actor === "system");
    assert.equal(sys.length, 1, "one system audit entry");
    assert.equal(sys[0]!.action, "closed (no reply in 14 days)");
    assert.equal((await S.traderIssueView(m.ctx, trader.uid, i.id)).issue.statusLabel, "Closed. Reply here anytime to reopen it.");
  });

  it("a trader reply at day 10 resets the clock: waitingSince and expireAt cleared on the issue and children", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "reply case" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "reply", message: "More detail?", waitForTrader: true });
    m.advance(10 * DAY);
    await S.traderReplyToIssue(m.ctx, trader.uid, i.id, "Here it is");
    const s = issueOf(m, i.id);
    assert.equal(s.status, "team on it");
    assert.equal(s.waitingSince, null);
    assert.ok(!("expireAt" in s));
    childrenMatch(m, i.id);
  });

  it("hold during waiting: expireAt cleared on issue and children; lift restores since+44d", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "hold case" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "reply", message: "More detail?", waitForTrader: true });
    const since = m.now.getTime();
    const { log } = memoryLog();
    await S.placeIssueHold(m.ctx, log, A, i.id, "refund_dispute");
    assert.ok(!("expireAt" in issueOf(m, i.id)));
    childrenMatch(m, i.id);
    m.advance(20 * DAY);
    await S.listQueue(m.ctx);
    assert.ok(issueOf(m, i.id).resolvedAt, "auto-resolve still records resolution under hold");
    assert.ok(!("expireAt" in issueOf(m, i.id)), "but sets no expireAt");
    assert.deepEqual(await S.liftIssueHold(m.ctx, log, A, i.id), { deleted: false });
    assert.equal(issueOf(m, i.id).expireAt!.getTime(), since + 44 * DAY);
    childrenMatch(m, i.id);
    const actions = m.docs(C.audit).filter((a) => a.issueId === i.id).map((a) => a.action);
    assert.ok(actions.includes("place hold") && actions.includes("lift hold") && actions.includes("closed (no reply in 14 days)"));
  });

  it("dashboard rows: masked trader and owner, counts from the records", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "counts" });
    await S.talkToPerson(m.ctx, other, { chatId: null, category: "app down", summary: "down" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    const q = await S.listQueue(m.ctx);
    const row = q.rows.find((r) => r.id === i.id)!;
    assert.equal(row.trader, "t***@e***");
    assert.equal(row.owner, "a***@e***");
    assert.deepEqual(Object.keys(row).filter((k) => ["id", "trader", "category", "createdAt", "status", "owner", "nextAction", "deadlineAt"].includes(k)).length, 8);
    assert.deepEqual([q.counts.total, q.counts.open, q.counts.urgentOpen], [2, 2, 1]);
    assert.ok(!JSON.stringify(q).includes("trader@example.test"));
    m.advance(49 * 3_600_000);
    assert.equal((await S.listQueue(m.ctx)).counts.overdue, 1, "only the unaccepted one: deadlines are for acceptance (Marco)");
  });

  it("masking", () => {
    assert.equal(maskEmail("trader@example.test"), "t***@e***");
    assert.equal(maskEmail("T@E.x"), "t***@e***");
    for (const bad of [null, undefined, "", "no-at", "@x", "x@"]) assert.equal(maskEmail(bad), "unknown");
  });

  it("duplicate linking needs a real other issue", async () => {
    const m = memoryContext();
    const a = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "first one" });
    const b = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "second one" });
    await assert.rejects(S.applyAdminOp(m.ctx, A, a.id, { op: "linkDuplicate", otherId: "nope" }), S.SupportNotFound);
    await assert.rejects(S.applyAdminOp(m.ctx, A, a.id, { op: "linkDuplicate", otherId: a.id }), /itself/);
    await S.applyAdminOp(m.ctx, A, a.id, { op: "linkDuplicate", otherId: b.id });
    assert.equal(issueOf(m, a.id).duplicateOf, b.id);
  });

  it("every admin change is in the audit trail with actor, time, from and to", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "audit me" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "reassign", toEmail: "second@example.test" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "handOff", evidence: "evidence is long enough" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "markFixed", kingApproved: true, reference: "King via Whisky" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "reopen" });
    const audit = (await S.adminIssueView(m.ctx, i.id)).audit;
    assert.deepEqual(audit.map((a) => a.action), ["recorded", "accept", "reassign", "hand off to engineering", "mark fixed (King approved)", "reopen"]);
    for (const a of audit.slice(1)) {
      assert.equal(a.actor, A.email);
      assert.ok(a.at instanceof Date);
      assert.ok("from" in a && "to" in a);
    }
  });
});
