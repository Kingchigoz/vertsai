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
  it("orders the Trading group the same way", () => {
    assert.deepEqual(
      areasInGroup("trading").map((area) => area.label),
      CANONICAL_TRADING,
    );
  });

  /* The dropdown, /product, the group page and the breadcrumbs all map this. */
  it("is the order every derived surface inherits", () => {
    const slugs = areasInGroup("trading").map((area) => area.slug);
    assert.deepEqual(slugs, ["accounts", "trades", "playbook"]);
  });

  it("leaves the other two groups alone", () => {
    assert.deepEqual(
      areasInGroup("intelligence").map((area) => area.label),
      ["Insights", "Vertsai Coach"],
    );
    assert.deepEqual(
      areasInGroup("growth").map((area) => area.label),
      ["Development", "Trading Memory"],
    );
  });

  it("still has every area exactly once", () => {
    const slugs = PRODUCT_AREAS.map((area) => area.slug);
    assert.equal(new Set(slugs).size, slugs.length);
    assert.equal(slugs.length, 7);
  });

  it("routes Accounts where the app teaches it", () => {
    const accounts = PRODUCT_AREAS.find((area) => area.slug === "accounts");
    assert.equal(accounts?.group, "trading");
    assert.equal(accounts?.segment, "accounts");
  });
});

/**
 * The homepage composition is the deliberate exception, and it was reviewed and
 * approved as it stands. It is hand-laid by cell size rather than derived, so a change
 * to the registry order must not move it — this reads the file to prove the approved
 * sequence survived.
 */
describe("the approved homepage composition", () => {
  const source = readFileSync(new URL("../components/marketing/ProductBento.tsx", import.meta.url), "utf8");
  const layout = source.slice(source.indexOf("const LAYOUT"), source.indexOf("function Cell"));

  it("keeps its own order, led by Trades", () => {
    const keys = [...layout.matchAll(/^ {2}"?([a-z-]+)"?: \{$/gm)].map((match) => match[1]);
    assert.deepEqual(keys, [
      "trades",
      "accounts",
      "playbook",
      "insights",
      "coach",
      "development",
      "trading-memory",
    ]);
  });

  it("keeps the approved geometry", () => {
    for (const fragment of [
      "lg:col-span-4 lg:h-[21rem]",
      "lg:col-span-2 lg:h-[21rem]",
      "object-[72%_center]",
      "sm:col-span-2 lg:col-span-4 lg:h-[15rem]",
    ]) {
      assert.equal(layout.includes(fragment), true, fragment);
    }
  });

  it("still shows every area the registry has", () => {
    const keys = [...layout.matchAll(/^ {2}"?([a-z-]+)"?: \{$/gm)].map((match) => match[1]);
    assert.deepEqual([...keys].sort(), PRODUCT_AREAS.map((area) => area.slug).sort());
  });
});
