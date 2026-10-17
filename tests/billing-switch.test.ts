import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { billingEnabled, trialFloorMs } from "../lib/billing/enabled.ts";

/*
 * King (2026-10-14): ship the rest first, billing later. Until BILLING_ENABLED is "true", nothing
 * about billing may run: the first billing read fixes a trader's trial start for good.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("the billing switch", () => {
  it("is off unless BILLING_ENABLED is exactly true", () => {
    assert.equal(billingEnabled({}), false);
    assert.equal(billingEnabled({ BILLING_ENABLED: "1" }), false);
    assert.equal(billingEnabled({ BILLING_ENABLED: "TRUE" }), false);
    assert.equal(billingEnabled({ BILLING_ENABLED: "true", BILLING_TRIAL_FLOOR: "2026-11-01" }), true);
  });

  it("refuses BILLING_ENABLED=true unless BILLING_TRIAL_FLOOR parses", () => {
    for (const floor of [undefined, "", "  ", "soon", "Nov 1 2026", "2026-13-01", "2026-02-30", "2026-11-1", "1730419200000", "2026-11-01T00:00", "2026-02-30T00:00Z", "2026-04-31T00:00Z", "2026-01-01T24:00Z", "2026-11-01T12:60Z", "2026-11-01T12:00:60Z", "2026-11-01T12:00+24:00", "2026-00-10"]) {
      assert.equal(billingEnabled({ BILLING_ENABLED: "true", BILLING_TRIAL_FLOOR: floor }), false, String(floor));
      assert.equal(trialFloorMs({ BILLING_TRIAL_FLOOR: floor }), null, String(floor));
    }
    assert.equal(billingEnabled({ BILLING_ENABLED: "true", BILLING_TRIAL_FLOOR: "2026-11-01T06:00:00-06:00" }), true);
    assert.equal(billingEnabled({ BILLING_ENABLED: "true", BILLING_TRIAL_FLOOR: "2026-11-01T12:00:00Z" }), true);
    assert.equal(trialFloorMs({ BILLING_TRIAL_FLOOR: "2026-11-01" }), Date.UTC(2026, 10, 1));
    assert.equal(trialFloorMs({ BILLING_TRIAL_FLOOR: "2028-02-29" }), Date.UTC(2028, 1, 29), "leap day is real");
    assert.equal(trialFloorMs({ BILLING_TRIAL_FLOOR: "2026-02-29" }), null, "not a leap year");
    assert.equal(trialFloorMs({ BILLING_TRIAL_FLOOR: "2026-11-01T23:59:59-06:00" }), Date.UTC(2026, 10, 2, 5, 59, 59));
    assert.equal(billingEnabled({ BILLING_TRIAL_FLOOR: "2026-11-01" }), false, "a floor alone never turns billing on");
  });

  it("uses the same strict floor for trial starts", () => {
    const access = read("lib/billing/access.ts");
    assert.match(access, /const floor = trialFloorMs\(\);/u);
    assert.doesNotMatch(access, /Date\.parse\(process\.env\.BILLING_TRIAL_FLOOR/u);
    assert.match(access, /if \(floor === null\) throw new Error\(/u, "never falls back to account creation");
    assert.match(access, /const start = Math\.max\(base, floor\);/u);
  });

  it("closes the Stripe routes and records nothing while off", () => {
    for (const route of ["app/api/billing/checkout/route.ts", "app/api/billing/portal/route.ts", "app/api/stripe/webhook/route.ts"]) {
      assert.match(read(route), /export async function POST\(request: NextRequest\) \{\n\s*\/\*[^\n]*\*\/\n\s*if \(!billingEnabled\(\)\) return new NextResponse\(null, \{ status: 404 \}\);/u, route);
    }
    assert.match(read("lib/billing/access.ts"), /cache\(async \(uid: string\): Promise<BillingState> => \{\n\s*\/\*[^\n]*\*\/\n\s*if \(!billingEnabled\(\)\) return \{ access: \{ kind: "open", hasPaidAccess: true \}, notice: null \};\n\s*\/\*[^\n]*\*\/\n\s*if \(await billingExempt\(uid\)\) return [^\n]*\n\s*const record = await getBillingRecord\(uid\);/u, "no read or write before the switch");
    assert.match(read("lib/billing/actions.ts"), /if \(!billingEnabled\(\)\) return;\n\s*const user = await getSessionUser\(\);/u);
  });

  it("keeps Settings' Billing section hidden while off, and its loading box only while on", () => {
    const page = read("app/app/settings/page.tsx");
    assert.match(page, /case "open":\n\s*return null;/u, "billing off: no section");
    assert.match(page, /\{plan \? \(\s*<SettingsBilling>\s*<BillingPanel view=\{plan\} result=\{billingResult\(params\)\} \/>/u);
    assert.match(read("app/app/settings/loading.tsx"), /\{billingEnabled\(\) \? \(\s*<SettingsBilling>\s*<BillingPanelPlaceholder \/>/u);
  });

  it("locks every page but Settings for an ended trial, and refuses AI for it", () => {
    const layout = read("app/app/layout.tsx");
    assert.match(layout, /const billing = await getBillingState\(user\.uid\);/u, "the shell asks once (nothing is read while billing is off)");
    assert.match(layout, /const locked = !access\.hasPaidAccess;/u);
    const gate = read("components/app/trial/PaidAccessGate.tsx");
    assert.match(gate, /const style = preview \?\? \(locked \? LOCK_STYLE : null\);/u);
    assert.match(gate, /export const LOCK_STYLE: LockStyle = "both";/u, "King: Home shows the full screen, every other page the dimmed one");
    assert.match(gate, /if \(style && !isAlwaysOpen\(pathname\)\) \{/u);
    assert.match(gate, /const DEV = process\.env\.NODE_ENV === "development";/u, "the ?lock= preview is development only");
    for (const action of ["app/app/insights/actions.ts", "app/app/(home)/day-note-actions.ts"]) {
      assert.match(read(action), /if \(!\(await getBillingAccess\(user\.uid\)\)\.hasPaidAccess\) return \{ ok: false, reason: "unavailable" \};/u, action);
    }
  });
});
