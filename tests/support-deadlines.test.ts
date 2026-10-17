import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import * as S from "../lib/support/service.ts";
import { NORMAL_RESPONSE_HOURS, URGENT_RESPONSE_HOURS } from "../lib/support/model.ts";
import { DAY, admin, memoryContext } from "./helpers/support-memory.ts";

const A = admin();
const T = { uid: "trader-dl", email: "trader@example.test" };
const HOUR = 3_600_000;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe("SUP-001 response deadlines (Marco: internal only)", () => {
  it("critical issues must be accepted within 4h, others within 48h; a missed deadline is overdue on the dashboard until accepted", async () => {
    assert.deepEqual([URGENT_RESPONSE_HOURS, NORMAL_RESPONSE_HOURS], [4, 48]);
    const m = memoryContext();
    const start = m.now.getTime();
    const urgent = await S.talkToPerson(m.ctx, T, { chatId: null, category: "security", summary: "someone else signed in" });
    const locked = await S.talkToPerson(m.ctx, T, { chatId: null, category: "login failure", summary: "I'm locked out" });
    const normal = await S.talkToPerson(m.ctx, T, { chatId: null, category: "other", summary: "question" });
    assert.equal(urgent.deadlineAt.getTime() - start, 4 * HOUR);
    assert.equal(locked.deadlineAt.getTime() - start, 4 * HOUR);
    assert.equal(normal.deadlineAt.getTime() - start, 48 * HOUR);
    const overdue = async () => new Map((await S.listQueue(m.ctx)).rows.map((r) => [r.id, r.overdue]));
    m.at(new Date(start + 4 * HOUR));
    assert.deepEqual([...(await overdue()).values()], [false, false, false], "not overdue at exactly the deadline");
    m.at(new Date(start + 4 * HOUR + 1));
    assert.equal((await overdue()).get(urgent.id), true);
    assert.equal((await overdue()).get(normal.id), false);
    await S.applyAdminOp(m.ctx, A, urgent.id, { op: "accept" });
    assert.equal((await overdue()).get(urgent.id), false, "accepted: no longer waiting on the team");
    assert.equal((await overdue()).get(locked.id), true);
    m.at(new Date(start + 48 * HOUR + 1));
    assert.equal((await overdue()).get(normal.id), true);
    assert.equal((await S.listQueue(m.ctx)).counts.overdue, 2);
  });

  it("privacy requests keep their 30-day due date, even once accepted", async () => {
    const m = memoryContext();
    const p = await S.talkToPerson(m.ctx, T, { chatId: null, category: "privacy_request", summary: "please send me a copy of my data" });
    assert.equal(p.deadlineAt.getTime() - p.receivedAt!.getTime(), 30 * DAY);
    await S.applyAdminOp(m.ctx, A, p.id, { op: "accept" });
    m.advance(30 * DAY + 1);
    assert.equal((await S.listQueue(m.ctx)).rows[0]!.overdue, true);
  });

  it("trader screens and trader views never carry a deadline or due date", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, T, { chatId: null, category: "security", summary: "urgent thing" });
    m.advance(10 * DAY);
    const views = JSON.stringify([await S.traderIssueView(m.ctx, T.uid, i.id), await S.listTraderIssues(m.ctx, T.uid)]);
    assert.doesNotMatch(views, /deadline|due|overdue|receivedAt/i);
    const files = [...walk("app/app/support"), ...walk("components/app/support").filter((f) => !/SupportAdminButton/.test(f))];
    for (const file of files) assert.doesNotMatch(readFileSync(file, "utf8"), /deadline|\bdue\b|overdue|RESPONSE_HOURS|PRIVACY_RESPONSE_DAYS/i, file);
  });

  it("runbook: the admin tells Whisky when a deadline is missed", () => {
    const doc = readFileSync("docs/runbooks/support-urgent-issues.md", "utf8");
    assert.match(doc, /When a deadline is missed, the admin tells Whisky/);
    assert.match(doc, /accepted within 4 hours/);
    assert.match(doc, /accepted within 48 hours/);
  });
});
