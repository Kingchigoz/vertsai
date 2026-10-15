import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as accounts from "../lib/trading/accounts.ts";

function harness(financeRecordCount?: number) {
  const calls: string[] = [];
  const account = { id: "account", name: "Personal", sourceAccountId: null };
  const imports: Record<string, unknown> = {
    "next/cache": { revalidatePath: () => { calls.push("revalidate"); } },
    "next/navigation": { redirect: (path: string) => { throw new Error(`redirect:${path}`); } },
    "@/lib/auth/session": { getSessionUser: async () => ({ uid: "owner" }) },
    "@/lib/billing/access": {},
    "@/lib/presence-server": { markPresence: async () => { calls.push("presence"); } },
    "@/lib/firestore/accounts": {
      listAccounts: async (uid: string) => { assert.equal(uid, "owner"); return [account]; },
      getAccountUsage: async (uid: string, id: string) => {
        assert.equal(uid, "owner"); assert.equal(id, "account");
        return { tradeCount: 0, marketsInUse: [], financeRecordCount };
      },
      deleteAccount: async () => { calls.push("delete"); },
    },
    "@/lib/firestore/account-days": {},
    "@/lib/firestore/preferences": { getScopePreference: async () => ({ kind: "all" }) },
    "@/lib/trading/accounts": accounts,
    "@/lib/trading/account-lifecycle": {},
    "@/lib/trading/external-ids": {},
    "@/lib/trading/scope": {},
    "@/lib/trading/onboarding": {},
  };
  const source = readFileSync(new URL("../app/app/accounts/actions.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: { deleteAccountAction?: (previous: object, form: FormData) => Promise<{ message: string }> } = {};
  runInNewContext(code, { exports, require: (name: string) => { assert.ok(name in imports, name); return imports[name]; } });
  const form = new FormData();
  form.set("accountId", "account"); form.set("confirmName", "Personal");
  return { run: () => exports.deleteAccountAction!({}, form), calls };
}

test("Finance-only account deletion returns the approved refusal before mutation", async () => {
  const h = harness(2);
  const result = await h.run();
  assert.equal(result.message, "This account still holds records (Finance records), so it cannot be deleted. Archive it instead.");
  assert.deepEqual(h.calls, []);
});

for (const count of [0, undefined]) {
  test(`empty account remains deletable with Finance count ${count}`, async () => {
    const h = harness(count);
    await assert.rejects(h.run(), /redirect:\/app\/accounts/);
    assert.deepEqual(h.calls, ["delete", "presence", "revalidate"]);
  });
}
