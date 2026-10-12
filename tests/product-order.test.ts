import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { APP_NAV, navInGroup } from "../lib/navigation.ts";
import { PRODUCT_AREAS, areasInGroup } from "../lib/product-content.ts";

/**
 * One order, taught everywhere it is listed: Accounts, then Trades, then Playbook.
 *
 * It is not a preference. A trade belongs to an account, and the account is what
 * decides whose capital was at risk and which trading day the fills land on, so a rail
 * that put Trades first was teaching the product backwards.
 *
 * Two registries carry it — the app rail and the public product content — and every
 * surface reads from one of them. These assertions exist because the failure mode is
 * silent: nothing breaks when an order drifts, it just starts lying.
 */
const CANONICAL_TRADING = ["Accounts", "Trades", "Playbook"];
/* The public Trading group adds the two record views the app has: Calendar and Finance. */
const PUBLIC_TRADING = ["Accounts", "Trades", "Playbook", "Calendar", "Finance"];

describe("the authenticated rail", () => {
  it("puts Accounts before Trades", () => {
    const labels = navInGroup("product").map((item) => item.label);
    const trading = labels.filter((label) => CANONICAL_TRADING.includes(label));
    assert.deepEqual(trading, CANONICAL_TRADING);
  });

  it("still opens on Home", () => {
    assert.equal(navInGroup("product")[0].label, "Home");
  });

  it("keeps Settings out of the product block", () => {
    assert.deepEqual(
      APP_NAV.filter((item) => item.group === "account").map((item) => item.label),
      ["Settings"],
    );
  });
});

describe("the public product registry", () => {
  it("orders the Trading group the same way, then Calendar and Finance", () => {
    assert.deepEqual(
      areasInGroup("trading").map((area) => area.label),
      PUBLIC_TRADING,
    );
  });

  /* The dropdown, /product, the group page and the breadcrumbs all map this. */
  it("is the order every derived surface inherits", () => {
    const slugs = areasInGroup("trading").map((area) => area.slug);
    assert.deepEqual(slugs, ["accounts", "trades", "playbook", "calendar", "finance"]);
  });

  it("leaves the other two groups alone", () => {
    assert.deepEqual(
      areasInGroup("intelligence").map((area) => area.label),
      ["Insights", "Vertsai Coach"],
    );
    assert.deepEqual(
      areasInGroup("growth").map((area) => area.label),
      ["Development"],
    );
  });

  it("still has every area exactly once", () => {
    const slugs = PRODUCT_AREAS.map((area) => area.slug);
    assert.equal(new Set(slugs).size, slugs.length);
    assert.equal(slugs.length, 8);
  });

  it("routes Accounts where the app teaches it", () => {
    const accounts = PRODUCT_AREAS.find((area) => area.slug === "accounts");
    assert.equal(accounts?.group, "trading");
    assert.equal(accounts?.segment, "accounts");
  });
});

/**
 * The homepage shows the product through the explorer, which is derived from the
 * registry rather than hand-laid — so an area added to the registry appears there, and
 * one removed from it (as Trading Memory was) cannot linger on the homepage.
 */
describe("the homepage product explorer", () => {
  const source = readFileSync(new URL("../components/site/ProductExplorer.tsx", import.meta.url), "utf8");

  it("is derived from the registry's own groups", () => {
    assert.equal(source.includes("PRODUCT_GROUPS.flatMap"), true);
    assert.equal(source.includes("areasInGroup(group.slug)"), true);
  });

  it("has a demo for every area the registry has", () => {
    const demos = readFileSync(new URL("../components/site/AreaDemo.tsx", import.meta.url), "utf8");
    const block = demos.slice(demos.indexOf("export const AREA_DEMOS"), demos.indexOf("export function AreaDemo"));
    const keys = [...block.matchAll(/^ {2}"?([a-z-]+)"?: /gm)].map((match) => match[1]);
    assert.deepEqual([...keys].sort(), PRODUCT_AREAS.map((area) => area.slug).sort());
  });
});
