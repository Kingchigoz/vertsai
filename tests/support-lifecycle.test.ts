import { describe, it } from "node:test";
import assert from "node:assert/strict";

import * as L from "../lib/support/lifecycle.ts";
import { AUTO_RESOLVED_REASON, ISSUE_STATUSES, type SupportIssue } from "../lib/support/model.ts";
import { DAY, admin } from "./helpers/support-memory.ts";

const T0 = new Date("2026-10-01T12:00:00Z");
const at = (days: number, ms = 0) => new Date(T0.getTime() + days * DAY + ms);
const A = admin();
const trader = { kind: "trader" as const, uid: "trader-1" };

function issue(over: Partial<SupportIssue> = {}): SupportIssue {
  return {
    id: "i1", uid: "trader-1", traderMasked: "t***@e***", category: "other", urgent: false, status: "recorded", summary: "help",
    receivedAt: null, privacyOfficer: false, routedTo: null, chatId: null, ownerEmail: null, duplicateOf: null, evidence: null,
    kingApproval: null, waitingSince: null, resolvedAt: null, resolution: null, holdReason: null, holdStartedAt: null,
    holdPlacedBy: null, holdReviewedAt: null, createdAt: T0, updatedAt: T0, deadlineAt: at(2), ...over,
  };
}
const waiting = (since = T0) => L.teamReply(L.accept(issue(), A, since).issue, A, true, since).issue;

describe("SUP-001 issue lifecycle", () => {
  it("has exactly the six statuses", () => {
    assert.deepEqual([...ISSUE_STATUSES], ["recorded", "team on it", "waiting on trader", "waiting on engineering", "fixed", "reopened"]);
  });

  it("team on it only by an admin accepting; the owner is whoever accepted", () => {
    assert.throws(() => L.accept(issue(), trader, T0), /support admin/);
    assert.throws(() => L.accept(issue(), { kind: "system" }, T0), /support admin/);
    const c = L.accept(issue(), A, T0);
    assert.equal(c.issue.status, "team on it");
    assert.equal(c.issue.ownerEmail, A.email);
    assert.deepEqual({ actor: c.audit[0]!.actor, from: c.audit[0]!.from, to: c.audit[0]!.to }, { actor: A.email, from: "recorded", to: "team on it" });
  });

  it("fixed only with King's approval recorded, and it starts the 30-day clock", () => {
    const owned = L.accept(issue(), A, T0).issue;
    assert.throws(() => L.markFixed(owned, A, { kingApproved: false, reference: "Whisky msg" }, T0), /King's approval/);
    assert.throws(() => L.markFixed(owned, A, { kingApproved: true, reference: "" }, T0), /King's approval/);
    assert.throws(() => L.markFixed(issue(), A, { kingApproved: true, reference: "Whisky msg" }, T0), /not allowed/);
    assert.throws(() => L.markFixed(owned, trader, { kingApproved: true, reference: "Whisky msg" }, T0), /support admin/);
    const fixed = L.markFixed(owned, A, { kingApproved: true, reference: "Whisky msg" }, at(1)).issue;
    assert.equal(fixed.status, "fixed");
    assert.equal(fixed.resolution, "fixed");
    assert.deepEqual(fixed.kingApproval, { recordedBy: A.email, recordedAt: at(1), reference: "Whisky msg" });
    assert.deepEqual(fixed.expireAt, at(31));
  });

  it("reopen from fixed -> reopened, clearing resolution and expireAt", () => {
    const fixed = L.markFixed(L.accept(issue(), A, T0).issue, A, { kingApproved: true, reference: "Whisky ok" }, T0).issue;
    const r = L.reopen(fixed, A, at(3)).issue;
    assert.equal(r.status, "reopened");
    assert.equal(r.resolvedAt, null);
    assert.equal(r.kingApproval, null);
    assert.ok(!("expireAt" in r));
    assert.throws(() => L.reopen(issue(), A, T0), /resolved/);
    assert.throws(() => L.reopen(fixed, { kind: "trader", uid: "someone-else" }, T0), /own trader/);
  });

  it("hand-off to Engineering needs evidence and sets waiting on engineering", () => {
    const owned = L.accept(issue(), A, T0).issue;
    assert.throws(() => L.handOffToEngineering(owned, A, "short", T0), /evidence/);
    const h = L.handOffToEngineering(owned, A, "Steps: open Home, see 500 at 10:02 MT", T0).issue;
    assert.equal(h.status, "waiting on engineering");
    assert.equal(h.evidence, "Steps: open Home, see 500 at 10:02 MT");
  });

  it("waiting on trader pre-sets expireAt = waitingSince + 44d; open statuses have none", () => {
    assert.ok(!("expireAt" in L.accept(issue(), A, T0).issue));
    const w = waiting();
    assert.deepEqual(w.waitingSince, T0);
    assert.deepEqual(w.expireAt, at(44));
  });

  it("auto-resolves exactly at day 14, not at day 13 or 13d23h", () => {
    const w = waiting();
    assert.equal(L.autoResolve(w, at(13)), null);
    assert.equal(L.autoResolve(w, at(13, 23 * 3_600_000)), null);
    assert.equal(L.isResolved(w, at(14, -1)), false);
    const r = L.autoResolve(w, at(14))!;
    assert.deepEqual(r.issue.resolvedAt, at(14));
    assert.equal(r.issue.resolution, AUTO_RESOLVED_REASON);
    assert.equal(r.issue.status, "waiting on trader", "no seventh status");
    assert.deepEqual(r.issue.expireAt, at(44));
    assert.deepEqual(r.audit.map((a) => [a.actor, a.action]), [["system", "closed (no reply in 14 days)"]]);
    assert.equal(L.autoResolve(r.issue, at(20)), null, "written back once only");
  });

  it("a trader reply on day 13 clears waitingSince and expireAt; at day 10 too", () => {
    for (const day of [10, 13]) {
      const r = L.traderReply(waiting(), trader, at(day)).issue;
      assert.equal(r.status, "team on it");
      assert.equal(r.waitingSince, null);
      assert.ok(!("expireAt" in r));
    }
  });

  it("an admin status change out of waiting clears the clock", () => {
    const h = L.handOffToEngineering(L.accept(waiting(), A, at(2)).issue, A, "evidence enough here", at(2)).issue;
    assert.equal(h.waitingSince, null);
    assert.ok(!("expireAt" in h));
  });

  it("a trader reply after auto-resolution reopens the issue", () => {
    const r = L.traderReply(waiting(), trader, at(15)).issue;
    assert.equal(r.status, "reopened");
    assert.equal(r.resolvedAt, null);
    assert.ok(!("expireAt" in r));
  });

  it("hold: only an admin; reason must be one of the four (400 otherwise)", () => {
    assert.throws(() => L.placeHold(issue(), trader, "chargeback", T0), /support admin/);
    for (const bad of ["legal requirement", "Chargeback", "", null, "other"]) {
      assert.throws(() => L.placeHold(issue(), A, bad, T0), (e: unknown) => e instanceof L.SupportBadRequest && (e as L.SupportBadRequest).status === 400);
    }
    for (const ok of ["legal_requirement", "chargeback", "refund_dispute", "suspected_fraud"]) {
      const h = L.placeHold(issue(), A, ok, T0);
      assert.equal(h.issue.holdReason, ok);
      assert.deepEqual([h.issue.holdStartedAt, h.issue.holdReviewedAt, h.issue.holdPlacedBy], [T0, T0, A.email]);
      assert.equal(h.audit[0]!.action, "place hold");
    }
  });

  it("a hold placed while waiting clears expireAt; auto-resolve past day 14 under hold leaves it unset", () => {
    const held = L.placeHold(waiting(), A, "chargeback", at(2)).issue;
    assert.ok(!("expireAt" in held));
    assert.deepEqual(held.waitingSince, T0, "waitingSince stays put");
    const r = L.autoResolve(held, at(15))!;
    assert.deepEqual(r.issue.resolvedAt, at(14));
    assert.ok(!("expireAt" in r.issue));
  });

  it("lifting a hold recomputes expireAt from the current state", () => {
    const wHeld = L.placeHold(waiting(), A, "chargeback", at(1)).issue;
    assert.deepEqual(L.liftHold(wHeld, A, at(5)).issue.expireAt, at(44), "waiting -> waitingSince + 44d");
    const fixed = L.markFixed(L.accept(issue(), A, T0).issue, A, { kingApproved: true, reference: "Whisky ok" }, at(3)).issue;
    assert.deepEqual(L.liftHold(L.placeHold(fixed, A, "refund_dispute", at(4)).issue, A, at(9)).issue.expireAt, at(33), "resolved -> resolvedAt + 30d");
    const open = L.liftHold(L.placeHold(L.accept(issue(), A, T0).issue, A, "suspected_fraud", T0).issue, A, at(1));
    assert.ok(!("expireAt" in open.issue), "open -> unset");
    assert.equal(open.issue.holdReason, null);
    assert.equal(open.audit[0]!.action, "lift hold");
    assert.throws(() => L.liftHold(issue(), A, T0), /not on hold/);
    assert.throws(() => L.liftHold(wHeld, trader, T0), /support admin/);
  });

  it("the 90-day hold review flag: at 90 days, not at 89; mark reviewed resets it", () => {
    const held = L.placeHold(issue(), A, "legal_requirement", T0).issue;
    assert.equal(L.holdDueForReview(held, at(89)), false);
    assert.equal(L.holdDueForReview(held, at(90, -1)), false);
    assert.equal(L.holdDueForReview(held, at(90)), true);
    const reviewed = L.markHoldReviewed(held, A, at(90));
    assert.deepEqual(reviewed.issue.holdReviewedAt, at(90));
    assert.equal(reviewed.audit[0]!.action, "hold reviewed");
    assert.equal(L.holdDueForReview(reviewed.issue, at(179)), false);
    assert.throws(() => L.markHoldReviewed(held, trader, T0), /support admin/);
    assert.equal(L.holdDueForReview(held, at(400)), true, "a hold never lifts on its own");
    assert.equal(held.holdReason, "legal_requirement");
  });

  it("retention boundaries: deleted by TTL only once resolved 30 days (29d no, 30d at expiry, 31d past); unresolved never", () => {
    const fixed = L.markFixed(L.accept(issue(), A, T0).issue, A, { kingApproved: true, reference: "Whisky ok" }, T0).issue;
    const expires = fixed.expireAt!.getTime();
    assert.ok(at(29).getTime() < expires);
    assert.equal(at(30).getTime(), expires);
    assert.ok(at(31).getTime() > expires);
    const oldOpen = L.accept(issue({ createdAt: at(-400) }), A, at(-400)).issue;
    assert.ok(!("expireAt" in oldOpen));
  });

  it("deadlines: privacy requests receivedAt + 30d; overdue only after it", () => {
    const p = issue({ category: "privacy_request", receivedAt: T0, deadlineAt: L.deadlineFor("privacy_request", false, T0) });
    assert.deepEqual(p.deadlineAt, at(30));
    assert.equal(L.isOverdue(p, at(30)), false);
    assert.equal(L.isOverdue(p, at(30, 1)), true);
    assert.equal(L.isOverdue(p, at(29)), false);
  });
});
