import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { exemptEmails, isBillingExempt } from "../lib/billing/exempt.ts";

/* BILL-EXEMPT-001. Placeholder addresses only; real ones live in the Vercel env. */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const env = { BILLING_EXEMPT_EMAILS: "exempt@example.test, Second@Example.TEST " };

describe("billing exemption", () => {
  it("exempts a verified listed address", () => {
    assert.equal(isBillingExempt("exempt@example.test", true, env), true);
  });

  it("matches with mixed case and spaces on either side", () => {
    assert.equal(isBillingExempt("  EXEMPT@Example.Test ", true, env), true);
    assert.equal(isBillingExempt("second@example.test", true, env), true);
    assert.deepEqual([...exemptEmails(env)], ["exempt@example.test", "second@example.test"]);
  });

  it("does not exempt a listed address that is unverified", () => {
    assert.equal(isBillingExempt("exempt@example.test", false, env), false);
    assert.equal(isBillingExempt("exempt@example.test", undefined, env), false);
  });

  it("does not exempt an address that is not listed, or a near match", () => {
    assert.equal(isBillingExempt("other@example.test", true, env), false);
    assert.equal(isBillingExempt("exempt+tag@example.test", true, env), false);
    assert.equal(isBillingExempt("xexempt@example.test", true, env), false);
    assert.equal(isBillingExempt(null, true, env), false);
  });

  it("exempts nobody when the list is unset or empty", () => {
    for (const e of [{}, { BILLING_EXEMPT_EMAILS: "" }, { BILLING_EXEMPT_EMAILS: " , ,, " }]) {
      assert.equal(exemptEmails(e).size, 0);
      assert.equal(isBillingExempt("exempt@example.test", true, e), false);
      assert.equal(isBillingExempt("", true, e), false);
    }
  });

  it("is applied once in getBillingState, before any trial start is recorded", () => {
    const access = read("lib/billing/access.ts");
    assert.match(access, /if \(!billingEnabled\(\)\) return [^\n]*\n\s*\/\*[^\n]*\*\/\n\s*if \(await billingExempt\(uid\)\) return \{ access: \{ kind: "open", hasPaidAccess: true \}, notice: null \};\n\s*const record = await getBillingRecord\(uid\);/u);
    assert.match(access, /return isBillingExempt\(user\.email, user\.emailVerified\);/u, "verified flag from the Auth record");
    /* Every paid-action check and the gate go through getBillingState. */
    assert.match(access, /export async function requirePaidAccess[\s\S]*?await getBillingAccess\(uid\)/u);
    assert.match(access, /export async function paidAccessRefusal[\s\S]*?await getBillingAccess\(uid\)/u);
    assert.match(read("app/app/layout.tsx"), /const billing = await getBillingState\(user\.uid\);/u);
  });

  it("leaves checkout and the webhook unchanged, and keeps real addresses out of the repo", () => {
    for (const f of ["app/api/billing/checkout/route.ts", "app/api/stripe/webhook/route.ts"]) assert.doesNotMatch(read(f), /exempt/iu, f);
    for (const f of ["lib/billing/exempt.ts", "lib/billing/access.ts", "tests/billing-exempt.test.ts"]) {
      const emails = read(f).match(/[\w.+-]+@[\w-]+\.[\w.-]+/gu) ?? [];
      assert.ok(emails.every((e) => e.toLowerCase().endsWith(".test")), f);
    }
  });
});
