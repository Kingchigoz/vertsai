import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

import { accountStatusBadge } from "../app/app/accounts/[accountId]/status-label.ts";
import { equityDateTicks } from "../components/app/equity-ticks.ts";

describe("the account status badge", () => {
  it("says a prop account's phase once, never 'Active — Active'", () => {
    assert.deepEqual(accountStatusBadge({ phase: "evaluation_active", status: "active" }), { label: "Evaluation — Active", tone: "active" });
    assert.deepEqual(accountStatusBadge({ phase: "funded_active", status: "active" }), { label: "Funded — Active", tone: "active" });
    assert.equal(accountStatusBadge({ phase: "evaluation_passed", status: "active" }).label, "Evaluation — Passed");
  });

  it("carries archiving in the tone, and gives a personal account Active or Archived", () => {
    assert.deepEqual(accountStatusBadge({ phase: "funded_closed", status: "archived" }), { label: "Funded — Closed", tone: "archived" });
    assert.deepEqual(accountStatusBadge({ phase: null, status: "active" }), { label: "Active", tone: "active" });
    assert.deepEqual(accountStatusBadge({ status: "archived" }), { label: "Archived", tone: "archived" });
  });
});

describe("the equity curve's date labels", () => {
  const phone = (count: number) => equityDateTicks(count).filter((t) => t.onPhone).map((t) => t.index);

  it("labels about four days on a phone, always including the last, for the span that collided", () => {
    // Seven days was the case that printed "Sep 16" over "Sep 17" at 390px.
    assert.deepEqual(phone(7), [0, 2, 4, 6]);
    for (let count = 1; count <= 60; count += 1) {
      const shown = phone(count);
      assert.ok(shown.length <= 5, `${count} days: ${shown.length} phone labels`);
      assert.equal(shown.at(-1), count - 1, `${count} days: the last day is labelled`);
      // Past four days, never two adjacent days: that spacing is what touches at phone width.
      // Four days or fewer sit about a hundred pixels apart even on a phone.
      for (let i = 1; i < shown.length; i += 1) assert.ok(shown[i] - shown[i - 1] >= 2 || count <= 4, `${count} days: ${shown}`);
    }
  });

  it("keeps the desktop axis exactly as it was", () => {
    // The previous rule, written out: every ceil(n/7)th day, the last always, a tick too close to it dropped.
    const before = (count: number) => {
      const every = Math.max(1, Math.ceil(count / 7));
      return [...Array(count).keys()].filter((i) => i === count - 1 || (i % every === 0 && count - 1 - i >= Math.max(2, Math.ceil(every / 2))));
    };
    for (let count = 1; count <= 60; count += 1) {
      assert.deepEqual(equityDateTicks(count).map((t) => t.index), before(count), `${count} days`);
    }
  });

  it("only ever hides a label on a phone that the regular cadence would show", () => {
    for (let count = 1; count <= 60; count += 1) {
      const ticks = equityDateTicks(count);
      const indices = new Set(ticks.map((t) => t.index));
      for (const t of ticks.filter((t) => t.onPhone)) assert.ok(indices.has(t.index));
    }
    assert.deepEqual(equityDateTicks(0), []);
  });
});

describe("the Account Detail header on a phone", () => {
  it("shows one unbroken status badge beside the name at every width", () => {
    const path = new URL("../components/app/AccountPro.tsx", import.meta.url);
    const file = ts.createSourceFile("AccountPro.tsx", readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const placements: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText() === "statusBadge" && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        placements.push(node.arguments[0].text);
      }
      node.forEachChild(visit);
    };
    visit(file);
    const tokens = placements.map((p) => new Set(p.split(/\s+/)));
    assert.equal(placements.length, 1, `one shared placement, found ${placements.length}`);
    assert.ok(tokens[0].has("whitespace-nowrap"), "the badge never breaks its label");
    assert.ok(!placements[0].split(/\s+/).some((token) => /(?:^|:)hidden$/.test(token)), "the single badge is visible at every breakpoint");
    const source = readFileSync(path, "utf8");
    assert.match(source, /<h1[^>]*>\{header\.title\}<\/h1>\s*\{statusBadge\("shrink-0 whitespace-nowrap"\)\}/, "the badge stays beside the account name");
  });
});
