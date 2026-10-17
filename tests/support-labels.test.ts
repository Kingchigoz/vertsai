import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import * as S from "../lib/support/service.ts";
import { TRADER_AUTO_RESOLVED_LABEL } from "../lib/support/copy.ts";
import { AUTO_RESOLVED_REASON } from "../lib/support/model.ts";
import { DAY, admin, memoryContext } from "./helpers/support-memory.ts";

const A = admin();
const T = { uid: "trader-lbl", email: "trader@example.test" };

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe("SUP-001 the 14-day label (Marco)", () => {
  it("admin label is \"Closed: no reply in 14 days\"; traders see exactly \"Closed. Reply here anytime to reopen it.\"", async () => {
    assert.equal(AUTO_RESOLVED_REASON, "Closed: no reply in 14 days");
    assert.equal(TRADER_AUTO_RESOLVED_LABEL, "Closed. Reply here anytime to reopen it.");
    for (const label of [AUTO_RESOLVED_REASON, TRADER_AUTO_RESOLVED_LABEL]) assert.doesNotMatch(label, /resolved|fixed/i);
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, T, { chatId: null, category: "other", summary: "waiting" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "reply", message: "Can you send more?", waitForTrader: true });
    m.advance(14 * DAY + 1);
    const view = await S.traderIssueView(m.ctx, T.uid, i.id);
    assert.equal(view.issue.statusLabel, TRADER_AUTO_RESOLVED_LABEL);
    assert.equal((await S.listTraderIssues(m.ctx, T.uid))[0]!.statusLabel, TRADER_AUTO_RESOLVED_LABEL);
    const row = (await S.listQueue(m.ctx)).rows[0]!;
    assert.equal(row.resolution, AUTO_RESOLVED_REASON);
    assert.equal(row.nextAction, "None (closed: no reply in 14 days)");
    const traderText = JSON.stringify(view) + JSON.stringify(await S.listTraderIssues(m.ctx, T.uid));
    assert.doesNotMatch(traderText.replace(/"resolved":(true|false)/g, ""), /resolved|fixed/i, "no 'resolved' or 'fixed' in what the trader is shown");
  });

  it("the old label appears nowhere in app, lib, components or docs (any form: auto-resolve, auto-resolves, auto-resolved)", () => {
    const banned = ["auto", "resolv"].join("-");
    for (const file of ["app", "lib", "components", "docs"].flatMap(walk)) {
      assert.ok(!readFileSync(file, "utf8").toLowerCase().includes(banned), `${file} contains the old label`);
    }
  });
});
