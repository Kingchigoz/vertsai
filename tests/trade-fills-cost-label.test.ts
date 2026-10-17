import assert from "node:assert/strict";
import { test } from "node:test";
import { projectTradeFills, type TradeFillsView } from "../lib/trading/trades-presentation.ts";
import { base, renderComponent, row, trade } from "./helpers/trades-ux-behavior.ts";

function fillFeeFact(view: TradeFillsView) {
  const before = JSON.stringify(view);
  const html = renderComponent("components/app/trades/TradeFills.tsx", "TradeFills", {
    view, market: row.market, quantityUnit: "shares", resultLabel: row.resultLabel,
  });
  assert.equal(JSON.stringify(view), before);
  const fact = html.match(/<dt[^>]*>(Fill fees[\s\S]*?)<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/);
  assert.ok(fact, "renders the fill fee fact");
  return { label: fact[1].replace(/<[^>]+>/g, ""), value: fact[2].replace(/<[^>]+>/g, "") };
}

function view(): TradeFillsView {
  return projectTradeFills(trade, row, base, undefined);
}

test("fill fees keep their ordinary label when total costs are complete, including explicit zero", () => {
  const projected = view();
  assert.equal(projected.costs.totalCosts.state, "known");
  const fact = fillFeeFact(projected);
  assert.equal(fact.label, "Fill fees");
  assert.doesNotMatch(fact.value, /partial|unavailable/i);
});

test("known per-fill components are labelled partial when trade total costs are partial", () => {
  const projected = view();
  projected.summary.fees = { state: "known", amountMinor: 118, knownCount: 2, unknownCount: 0 };
  projected.costs.totalCosts = { state: "unavailable", currency: "USD", reason: "partial" };
  const fact = fillFeeFact(projected);
  assert.match(fact.label, /partial/i);
  assert.match(fact.value, /1\.18/);
});

test("a fill fee subtotal with missing fill costs is labelled partial", () => {
  const projected = view();
  projected.summary.fees = { state: "unavailable", reason: "partial", knownSubtotalMinor: 59, knownCount: 1, unknownCount: 1 };
  projected.costs.totalCosts = { state: "unavailable", currency: "USD", reason: "partial" };
  const fact = fillFeeFact(projected);
  assert.match(fact.label, /partial/i);
  assert.match(fact.value, /0\.59/);
});

test("absent fill costs show unavailable without a zero known subtotal", () => {
  const projected = view();
  projected.summary.fees = { state: "unavailable", reason: "partial", knownSubtotalMinor: 0, knownCount: 0, unknownCount: 2 };
  projected.costs.totalCosts = { state: "unavailable", currency: "USD", reason: "not-provided" };
  const fact = fillFeeFact(projected);
  assert.match(`${fact.label} ${fact.value}`, /unavailable/i);
  assert.doesNotMatch(fact.value, /known|0\.00/i);
});
