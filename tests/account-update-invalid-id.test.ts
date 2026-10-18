import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { AccountFormState } from "../lib/trading/accounts.ts";

function harness(user: { uid: string } | null = { uid: "owner" }) {
  const calls: string[] = [];
  const imports: Record<string, unknown> = {
    "next/cache": {},
    "next/navigation": { redirect: (href: string) => { throw new Error(`redirect:${href}`); } },
    "@/lib/auth/session": { getSessionUser: async () => user },
    "@/lib/billing/access": { paidAccessRefusal: async () => null },
    "@/lib/presence-server": {},
    "@/lib/firestore/accounts": {
      getAccount: async (uid: string, id: unknown) => {
        calls.push("getAccount");
        assert.equal(uid, "owner");
        if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
          throw new Error("documentPath is not a valid resource path");
        }
        return null;
      },
      getAccountUsage: async () => { calls.push("getAccountUsage"); },
      listAccounts: async () => { calls.push("listAccounts"); return []; },
      updateAccount: async () => { calls.push("updateAccount"); },
    },
    "@/lib/firestore/account-days": {},
    "@/lib/firestore/preferences": {},
    "@/lib/trading/accounts": {},
    "@/lib/trading/account-lifecycle": {},
    "@/lib/trading/external-ids": {},
    "@/lib/trading/scope": {},
    "@/lib/trading/onboarding": {},
  };
  const source = readFileSync(new URL("../app/app/accounts/actions.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports: {
    updateAccountAction?: (id: unknown, previous: AccountFormState, form: FormData) => Promise<AccountFormState>;
  } = {};
  runInNewContext(code, {
    exports,
    require: (name: string) => { assert.ok(name in imports, name); return imports[name]; },
  });
  return {
    run: (id: unknown) => exports.updateAccountAction!(id, { errors: {}, message: "" }, new FormData()),
    calls,
  };
}

const notFound = { errors: {}, message: "That account no longer exists." };

for (const id of [undefined, "", "a/b", "../x", "a".repeat(65)]) {
  test(`account update rejects unsafe id ${JSON.stringify(id)} before repository access`, async () => {
    const h = harness();
    // Normalize VM objects into this realm for strict deep equality.
    assert.deepEqual(JSON.parse(JSON.stringify(await h.run(id))), notFound);
    assert.deepEqual(h.calls, []);
  });
}

test("account update still looks up a safe id and returns not found for a missing account", async () => {
  const h = harness();
  assert.deepEqual(JSON.parse(JSON.stringify(await h.run("Account_01-safe"))), notFound);
  assert.deepEqual(h.calls, ["getAccount"]);
});

for (const id of ["a/b", undefined]) {
  test(`unauthenticated account update redirects before validating unsafe id ${JSON.stringify(id)}`, { timeout: 5000 }, async () => {
    const h = harness(null);
    await assert.rejects(h.run(id), { message: "redirect:/login?next=%2Fapp%2Faccounts" });
    assert.deepEqual(h.calls, []);
  });
}
