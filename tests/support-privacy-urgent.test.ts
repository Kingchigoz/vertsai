/**
 * SUP-001 F3 (Nora): a privacy request in a critical category stays urgent AND keeps CR-012's
 * receivedAt, 30-day due date, privacy flag and Privacy Officer routing.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import * as S from "../lib/support/service.ts";
import { PRIVACY_RESPONSE_DAYS, SUPPORT_COLLECTIONS as C, URGENT_RESPONSE_HOURS, type SupportIssue } from "../lib/support/model.ts";
import { DAY, admin, memoryContext } from "./helpers/support-memory.ts";

const trader = { uid: "trader-1", email: "trader@example.test" };
const HOUR = 3_600_000;

describe("SUP-001 F3: urgent privacy requests", () => {
  it("Talk to a person: a critical category with a privacy request stays urgent and gets receivedAt, the 30-day due date and the privacy flag", async () => {
    const m = memoryContext();
    const t0 = m.now;
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "login failure", summary: "can't log in, delete my data?" });
    assert.equal(i.category, "login failure");
    assert.equal(i.urgent, true);
    assert.equal(i.receivedAt?.getTime(), t0.getTime());
    assert.equal(i.privacyRequest, true);
    assert.equal(i.privacyDueAt?.getTime(), t0.getTime() + PRIVACY_RESPONSE_DAYS * DAY);
    assert.equal(i.deadlineAt.getTime(), t0.getTime() + URGENT_RESPONSE_HOURS * HOUR, "keeps the 4h acceptance deadline");
    const stored = m.col(C.issues).get(i.id) as unknown as SupportIssue;
    assert.equal(stored.privacyRequest, true);
    assert.ok(stored.privacyDueAt instanceof Date);

    const incident = await S.listQueue(m.ctx, "incident");
    const privacy = await S.listQueue(m.ctx, "privacy");
    assert.deepEqual(incident.rows.map((r) => r.id), [i.id]);
    assert.deepEqual(privacy.rows.map((r) => r.id), [i.id], "also in the privacy queue");
    assert.equal(privacy.rows[0]!.privacyRequest, true);
    assert.equal(privacy.rows[0]!.receivedAt?.getTime(), t0.getTime());
    assert.equal(privacy.counts.privacyOpen, 1);
    assert.equal(privacy.counts.urgentOpen, 1);

    // A plain critical report is not a privacy request.
    const plain = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "login failure", summary: "the login button does nothing" });
    assert.deepEqual([plain.receivedAt, plain.privacyRequest, plain.privacyDueAt], [null, false, null]);
  });

  it("overdue: 4h to accept, and still overdue after 30 days unanswered even once accepted", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "security", summary: "I want a copy of my personal data, I think I was hacked" });
    assert.equal(i.urgent, true);
    assert.equal(i.privacyRequest, true);
    m.advance(5 * HOUR);
    assert.equal((await S.listQueue(m.ctx)).rows[0]!.overdue, true, "not accepted within 4h");
    await S.applyAdminOp(m.ctx, admin(), i.id, { op: "accept" });
    assert.equal((await S.listQueue(m.ctx)).rows[0]!.overdue, false, "accepted");
    m.advance(PRIVACY_RESPONSE_DAYS * DAY);
    assert.equal((await S.listQueue(m.ctx)).rows[0]!.overdue, true, "30-day due date passed");
  });

  it("Ask Sophia: a critical privacy report (critical-first) keeps the privacy fields and Privacy Officer routing", async () => {
    const m = memoryContext();
    const r = await S.askSophia(m.ctx, trader, { chatId: null, question: "Someone hacked my account, put me through to your privacy officer" }, { privacyOfficer: "po@example.test", articles: [] });
    const i = m.col(C.issues).get(r.issueId!) as unknown as SupportIssue;
    assert.equal(i.category, "security");
    assert.equal(i.urgent, true);
    assert.equal(i.privacyRequest, true);
    assert.equal(i.privacyOfficer, true);
    assert.equal(i.routedTo, "po@example.test");
    assert.ok(i.receivedAt instanceof Date);
    assert.ok(i.privacyDueAt instanceof Date);
    const view = await S.traderIssueView(m.ctx, trader.uid, i.id);
    assert.ok(!("privacyDueAt" in view.issue) && !("receivedAt" in view.issue) && !("deadlineAt" in view.issue), "trader view has no dates of ours");
  });
});
