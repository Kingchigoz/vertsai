import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ALWAYS_OPEN_PATHS, isAlwaysOpen } from "../lib/billing/entitlement.ts";
import * as adminConfig from "../lib/support/admin-config.ts";
import * as service from "../lib/support/service.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { memoryContext } from "./helpers/support-memory.ts";

/** SUP-001 (Atlas #9): a locked or expired trader can always reach support; paid areas stay gated. */
describe("SUP-001 support stays open for a locked trader", () => {
  it("/app/support and everything under it is always open; Coach and the other paid screens are still gated", () => {
    assert.deepEqual([...ALWAYS_OPEN_PATHS], ["/app/settings", "/app/support"]);
    for (const path of ["/app/support", "/app/support/person", "/app/support/issues/abc123"]) assert.equal(isAlwaysOpen(path), true, path);
    for (const path of ["/app", "/app/ai-coach", "/app/trades", "/app/insights", "/app/calendar", "/app/finance", "/app/playbook", "/app/development", "/app/accounts", "/app/supportx", "/app/support-old", "/app/admin/support"]) {
      assert.equal(isAlwaysOpen(path), false, path);
    }
    assert.match(readFileSync("components/app/trial/PaidAccessGate.tsx", "utf8"), /if \(style && !isAlwaysOpen\(pathname\)\) \{/u, "the gate still dims everything not always open");
  });

  it("the support server actions never consult paid access; a locked trader can reach a person and share an owned trade", async () => {
    const source = readFileSync("app/app/support/actions.ts", "utf8");
    assert.doesNotMatch(source, /paidAccessRefusal|@\/lib\/billing/u);
    const m = memoryContext();
    let ownershipChecks = 0;
    let entitlementChecks = 0;
    class Redirect extends Error {}
    const locked = loadLearningAction("app/app/support/actions.ts", {
      "next/cache": { revalidatePath: () => {} },
      "next/navigation": { redirect: (href: string) => { throw Object.assign(new Redirect(href), { href }); } },
      "@/lib/auth/session": { getSessionUser: async () => ({ uid: "locked-trader", email: "trader@example.test", emailVerified: true }) },
      "@/lib/billing/access": { paidAccessRefusal: async () => (entitlementChecks++, "Your trial has ended.") },
      "@/lib/firestore/admin": { getAdminDb: () => ({
        doc: (path: string) => ({ get: async () => {
          ownershipChecks++;
          assert.match(path, /^users\/locked-trader\/trades\/(own-trade|foreign|missing)$/, "ownership uses the session uid in the main database");
          return { exists: path.endsWith("/own-trade"), data: () => assert.fail("support must not read trade fields") };
        } }),
      }) },
      "@/lib/support/admin-config": adminConfig,
      "@/lib/support/provider": { sophiaRephraser: async () => null },
      "@/lib/support/firestore-store": { supportContext: () => m.ctx },
      "@/lib/support/service": service,
    });
    const form = new FormData();
    form.set("category", "other");
    form.set("summary", "My trial ended and I need help");
    await assert.rejects(locked.talkToPersonAction!(form), (e: unknown) => e instanceof Redirect && /\/app\/support\/issues\//.test((e as unknown as { href: string }).href));
    assert.equal(m.docs("supportIssues").filter((i) => i.uid === "locked-trader").length, 1);
    // Lock/expiry is not modelled in the service: support must never consult entitlement.
    const share = new FormData();
    share.set("issueId", m.docs("supportIssues")[0]!.id);
    share.set("tradeId", "own-trade");
    share.set("uid", "another-trader");
    const before = [...m.writes];
    for (const tradeId of ["foreign", "missing"]) {
      share.set("tradeId", tradeId);
      await assert.rejects(locked.shareTradeAction!(share), { name: "SupportNotFound", message: "not found" });
      assert.equal(m.docs("supportSharedItems").length, 0);
      assert.deepEqual(m.writes, before);
    }
    share.set("tradeId", "own-trade");
    await locked.shareTradeAction!(share);
    assert.equal(ownershipChecks, 3);
    assert.equal(entitlementChecks, 0);
    assert.equal(m.docs("supportSharedItems").length, 1);
    assert.equal(m.docs("supportSharedItems")[0]!.uid, "locked-trader");
  });

  it("a paid action is still refused for a locked trader (Coach)", () => {
    const coach = readFileSync("app/app/ai-coach/conversation-actions.ts", "utf8");
    assert.match(coach, /const refusal = await paidAccessRefusal\(uid\);/u);
  });
});
