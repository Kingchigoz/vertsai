import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import * as adminConfig from "../lib/support/admin-config.ts";
import * as lifecycle from "../lib/support/lifecycle.ts";
import * as service from "../lib/support/service.ts";
import * as holdStatus from "../lib/support/hold-status.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { memoryContext, memoryLog } from "./helpers/support-memory.ts";
import type { TombstoneLog } from "../lib/support/deletion-log.ts";

const ADMIN_ACTIONS = "app/app/admin/support/actions.ts";
const ADMIN_EMAIL = "admin@example.test";
const ENV = { SUPPORT_ADMIN_EMAILS: `${ADMIN_EMAIL}, second@example.test` };

class Redirect extends Error {
  href: string;
  constructor(href: string) {
    super(href);
    this.href = href;
  }
}

type Session = { uid: string; email: string | null; emailVerified: boolean } | null;

function gate(session: Session) {
  return loadLearningAction("lib/support/admin-gate.ts", {
    "server-only": {},
    "next/navigation": { redirect: (href: string) => { throw new Redirect(href); } },
    "@/lib/auth/session": { getSessionUser: async () => session },
    "./admin-config.ts": adminConfig,
  }) as unknown as typeof import("../lib/support/admin-gate.ts");
}

function actions(session: Session, ctx: unknown, log: TombstoneLog | null = null) {
  return loadLearningAction(ADMIN_ACTIONS, {
    "next/cache": { revalidatePath: () => {} },
    "@/lib/support/admin-gate": gate(session),
    "@/lib/support/admin-config": adminConfig,
    "@/lib/deletion/tombstone-log": { firestoreTombstoneLog: () => (log === null ? assert.fail("a refused request must not reach the deletion log") : log) },
    "@/lib/support/firestore-store": { supportContext: () => (ctx === null ? assert.fail("a refused request must not reach the store") : ctx) },
    "@/lib/support/lifecycle": lifecycle,
    "@/lib/support/hold-status": holdStatus,
    "@/lib/support/service": service,
  });
}

const exportedActions = (file: string) => [...readFileSync(file, "utf8").matchAll(/^export async function (\w+)\(/gm)].map((m) => m[1]!);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const NON_ADMINS: [string, Session][] = [
  ["signed out", null],
  ["a trader", { uid: "t1", email: "trader@example.test", emailVerified: true }],
  ["an admin address, unverified", { uid: "t2", email: ADMIN_EMAIL, emailVerified: false }],
  ["no email", { uid: "t3", email: null, emailVerified: true }],
];

const untouchable = new Proxy({}, { get() { assert.fail("input read before the admin check"); } }) as FormData;

describe("SUP-001 support admin: checked on the server for every request", () => {
  const saved = process.env.SUPPORT_ADMIN_EMAILS;
  process.env.SUPPORT_ADMIN_EMAILS = ENV.SUPPORT_ADMIN_EMAILS;

  it("the admin actions file exports only gated actions, each checking first", () => {
    const source = readFileSync(ADMIN_ACTIONS, "utf8");
    assert.doesNotMatch(source.replace(/^export async function/gm, ""), /^export /m, "only async server actions are exported");
    const names = exportedActions(ADMIN_ACTIONS);
    assert.deepEqual(names.sort(), [
      "acceptIssueAction", "addInternalNoteAction", "handOffToEngineeringAction", "liftHoldAction", "liftOutOfSyncHoldAction", "linkDuplicateAction",
      "markFixedAction", "markHoldReviewedAction", "placeHoldAction", "reapplyHoldAction", "reassignIssueAction", "reopenIssueAction", "replyToTraderAction",
    ]);
    for (const name of names) {
      const body = source.slice(source.indexOf(`export async function ${name}(`)).split("\n").slice(1, 3).join("\n");
      assert.match(body, /^\s+const admin = await requireSupportAdmin\(\);/, `${name} must check the admin role first`);
    }
  });

  for (const [who, session] of NON_ADMINS) {
    it(`every admin action refuses ${who} with 403 before reading input or the store`, async () => {
      const loaded = actions(session, null);
      const names = exportedActions(ADMIN_ACTIONS);
      assert.equal(Object.keys(loaded).filter((k) => typeof loaded[k] === "function").sort().join(), names.sort().join(), "every export is exercised");
      for (const name of names) {
        await assert.rejects(loaded[name]!(untouchable), (e: unknown) => (e as { status?: number }).status === 403, `${name} let ${who} through`);
      }
    });
  }

  it("no admin configured means nobody is an admin", async () => {
    process.env.SUPPORT_ADMIN_EMAILS = "";
    const loaded = actions({ uid: "a", email: ADMIN_EMAIL, emailVerified: true }, null);
    for (const name of exportedActions(ADMIN_ACTIONS)) await assert.rejects(loaded[name]!(untouchable), (e: unknown) => (e as { status?: number }).status === 403);
    process.env.SUPPORT_ADMIN_EMAILS = ENV.SUPPORT_ADMIN_EMAILS;
  });

  it("an admin can place, review and lift a hold; a bad reason is 400; reassign only to a configured admin", async () => {
    const m = memoryContext();
    const issue = await service.talkToPerson(m.ctx, { uid: "t1", email: "trader@example.test" }, { chatId: null, category: "other", summary: "hold me" });
    const holdLog = memoryLog();
    const loaded = actions({ uid: "a", email: ADMIN_EMAIL, emailVerified: true }, m.ctx, holdLog.log);
    const form = (fields: Record<string, string>) => {
      const f = new FormData();
      f.set("issueId", issue.id);
      for (const [k, v] of Object.entries(fields)) f.set(k, v);
      return f;
    };
    for (const bad of ["legal requirement", "other", ""]) {
      await assert.rejects(loaded.placeHoldAction!(form({ reason: bad })), (e: unknown) => (e as { status?: number }).status === 400, bad);
    }
    assert.equal(holdLog.holds.size, 0, "a refused reason writes no hold copy");
    await loaded.placeHoldAction!(form({ reason: "suspected_fraud" }));
    const held = m.col("supportIssues").get(issue.id)!;
    assert.deepEqual(holdLog.holds.get(issue.id), { kind: "supportIssue", holdReason: "suspected_fraud", holdStartedAt: held.holdStartedAt, liftedAt: null });
    assert.deepEqual([held.holdReason, held.holdPlacedBy], ["suspected_fraud", ADMIN_EMAIL]);
    assert.ok(held.holdStartedAt instanceof Date && held.holdReviewedAt instanceof Date);
    await loaded.markHoldReviewedAction!(form({}));
    await loaded.liftHoldAction!(form({}));
    assert.equal(m.col("supportIssues").get(issue.id)!.holdReason, null);
    assert.ok(holdLog.holds.get(issue.id)!.liftedAt instanceof Date, "copy lifted after the record");
    await assert.rejects(loaded.reapplyHoldAction!(form({})), /in sync/);
    await assert.rejects(loaded.liftOutOfSyncHoldAction!(form({})), /in sync/);
    const actionsLogged = m.docs("supportAudit").filter((a) => a.issueId === issue.id).map((a) => [a.actor, a.action]);
    assert.deepEqual(actionsLogged.slice(1), [[ADMIN_EMAIL, "place hold"], [ADMIN_EMAIL, "hold reviewed"], [ADMIN_EMAIL, "lift hold"]]);
    await loaded.acceptIssueAction!(form({}));
    await assert.rejects(loaded.reassignIssueAction!(form({ toEmail: "trader@example.test" })), /support admin/);
    await loaded.reassignIssueAction!(form({ toEmail: "Second@Example.test" }));
    assert.equal(m.col("supportIssues").get(issue.id)!.ownerEmail, "second@example.test");
  });

  it("every admin page checks the role on the server before reading anything; a non-admin is redirected", async () => {
    const pages = walk("app/app/admin").filter((f) => f.endsWith("page.tsx"));
    assert.ok(pages.length >= 2);
    for (const page of pages) {
      const source = readFileSync(page, "utf8");
      const body = source.slice(source.indexOf("export default async function"));
      const first = body.split("\n").slice(1).find((l) => l.trim())!;
      assert.match(first, /^\s+await requireSupportAdminPage\(\);$/, `${page} must check the admin role first`);
    }
    for (const [, session] of NON_ADMINS) {
      await assert.rejects(gate(session).requireSupportAdminPage(), (e: unknown) => e instanceof Redirect && e.href === "/app");
    }
    const ok = await gate({ uid: "a", email: " Admin@Example.test ", emailVerified: true }).requireSupportAdminPage();
    assert.deepEqual(ok, { kind: "admin", uid: "a", email: ADMIN_EMAIL });
  });

  it("Home's Admin button is drawn only when the server says the session is an admin", async () => {
    const home = readFileSync("app/app/(home)/page.tsx", "utf8");
    assert.equal(home.match(/<SupportAdminButton \/>/g)?.length, 2, "both Home layouts");
    assert.match(readFileSync("components/app/support/SupportAdminButton.tsx", "utf8"), /if \(!\(await sessionIsSupportAdmin\(\)\)\) return null;/);
    assert.equal(await gate({ uid: "t", email: "trader@example.test", emailVerified: true }).sessionIsSupportAdmin(), false);
    assert.equal(await gate({ uid: "a", email: ADMIN_EMAIL, emailVerified: true }).sessionIsSupportAdmin(), true);
  });

  it("admin and Privacy Officer identities come from config only", () => {
    assert.equal(adminConfig.isSupportAdmin(ADMIN_EMAIL, true, {}), false);
    assert.equal(adminConfig.isSupportAdmin(ADMIN_EMAIL, true, ENV), true);
    assert.equal(adminConfig.privacyOfficer({ ...ENV, SUPPORT_PRIVACY_OFFICER: "Second@example.test" }), "second@example.test");
    assert.equal(adminConfig.privacyOfficer({ ...ENV, SUPPORT_PRIVACY_OFFICER: "stranger@example.test" }), null, "must be a configured admin");
    assert.equal(adminConfig.privacyOfficer(ENV), null);
  });

  process.env.SUPPORT_ADMIN_EMAILS = saved;
});
