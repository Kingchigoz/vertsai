import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createSectionRegistry } from "../components/app/useSectionEntered.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("section entrance memory", () => {
  it("keeps the first mount's snapshot false and marks the next mount entered", () => {
    const sections = createSectionRegistry();
    const firstMount = sections.hasEntered("home");
    assert.equal(firstMount, false);
    assert.equal(sections.hasEntered("home"), false, "rendering does not record a visit");
    sections.markEntered("home");
    sections.markEntered("home");
    assert.equal(firstMount, false, "recording a visit cannot interrupt that mount's animation");
    assert.equal(sections.hasEntered("home"), true);
  });

  it("keeps sections and individual accounts independent, and resets with a fresh registry", () => {
    const sections = createSectionRegistry();
    sections.markEntered("accounts");
    sections.markEntered("account:first");
    assert.equal(sections.hasEntered("accounts"), true);
    assert.equal(sections.hasEntered("account:first"), true);
    for (const key of ["home", "account:second", "finance", "finance-months", "finance-categories"]) {
      assert.equal(sections.hasEntered(key), false, key);
    }
    assert.equal(createSectionRegistry().hasEntered("accounts"), false, "a full load starts empty");
  });

  it("snapshots once per mount and records only in an effect without setting state", () => {
    const source = read("components/app/useSectionEntered.ts");
    assert.match(source, /^"use client";/u);
    assert.match(source, /const \[entered\] = useState\(\(\) => sections\.hasEntered\(key\)\);/u);
    assert.match(source, /useEffect\(\(\) => \{ sections\.markEntered\(key\); \}, \[key\]\);/u);
    assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie|setEntered/u);
  });
});

describe("entrance-only final frames", () => {
  it("suppresses only the six entrance selectors with zero duration and delay", () => {
    const source = read("components/app/TransitionStyles.tsx");
    const rules = source.match(/const RULES = `([\s\S]*?)`;/u)?.[1];
    assert.ok(rules);
    const entrance = rules.match(/\[data-entered\][^{}]+\{([^}]+)\}/u);
    assert.ok(entrance);
    assert.deepEqual(entrance[0].slice(0, entrance[0].indexOf("{")).trim().split(/,\s*/u),
      ["hd-in", "il-in", "pb-draw", "fn-fill", "fn-grow", "motion-entry"].map((name) => `[data-entered] .${name}`));
    assert.match(entrance[1], /animation-delay: 0s !important;/u);
    assert.match(entrance[1], /animation-duration: 0s !important;/u);
    assert.doesNotMatch(rules, /cf-swap|pb-pop|fn-pop|il-open|skeleton|loading/u);
  });

  it("stamps the four existing client content roots from their mount snapshots", () => {
    for (const path of [
      "AccountsWorkspace.tsx", "PlaybookList.tsx",
      "finance/FinanceHeader.tsx", "insights/InsightsLedger.tsx",
    ]) {
      const source = read(`components/app/${path}`);
      assert.match(source, /^"use client";/u, path);
      assert.match(source, /const entered = useSectionEntered\(/u, path);
      assert.match(source, /<(?:div|section) data-entered=\{entered \? "" : undefined\}/u, path);
    }
    assert.match(read("components/app/finance/FinanceHeader.tsx"), /useSectionEntered\(loading \? "finance-loading" : "finance"\)/u,
      "a loading header cannot consume the content's first entrance");
  });

  it("keeps Home and Account server components with only root attributes and children crossing the boundary", () => {
    const home = read("components/app/home/HomeDashboard.tsx");
    const account = read("components/app/AccountPro.tsx");
    for (const source of [home, account]) {
      assert.doesNotMatch(source, /["']use client["']/u);
      assert.doesNotMatch(source, /\buse[A-Z]\w*\s*\(/u);
      assert.match(source, /import \{ SectionEntered \} from "@\/components\/app\/useSectionEntered";/u);
      assert.match(source, /<\/SectionEntered>/u);
    }
    assert.match(home, /return \(\s*<SectionEntered as="section" sectionKey="home" className="relative pt-6 pb-16">/u);
    assert.match(account, /return \(\s*<SectionEntered sectionKey=\{`account:\$\{accountId\}`\} className="-mx-5 -mb-24 px-5 sm:-mx-10 sm:px-6">/u);
  });

  it("keeps Finance server helpers while replacing existing animated roots with client roots", () => {
    const parts = read("components/app/finance/OverviewParts.tsx");
    assert.doesNotMatch(parts, /^"use client";/u);
    assert.match(parts, /import \{ SectionEntered \} from "@\/components\/app\/useSectionEntered";/u);
    assert.match(parts, /<SectionEntered sectionKey="finance-months"/u);
    assert.match(parts, /<SectionEntered as="ul" sectionKey="finance-categories"/u);
    const hook = read("components/app/useSectionEntered.ts");
    assert.match(hook, /as = "div"/u);
    assert.match(hook, /as\?: "div" \| "ul" \| "section"/u);
    assert.match(hook, /const entered = useSectionEntered\(sectionKey\);/u);
    assert.match(hook, /createElement\(as, \{ \.\.\.props, "data-entered": entered \? "" : undefined \}\)/u);
  });

  it("marks every hashed entrance class, including the dial, sweep and bars", () => {
    for (const path of ["AccountsWorkspace.tsx", "AccountPro.tsx"]) {
      const source = read(`components/app/${path}`);
      const entrances = [...source.matchAll(/styles\.(?:rise|reveal|bar|dial|needle)\b/gu)];
      assert.ok(entrances.length, path);
      for (const entrance of entrances) {
        assert.match(source.slice(entrance.index), /^styles\.\w+, "motion-entry"/u, path);
      }
    }
  });

  it("retains both fill mode on every suppressed animation and has no animated pseudo-elements", () => {
    for (const [path, classes] of [
      ["home/HomeDashboard.tsx", ["hd-in"]],
      ["PlaybookList.tsx", ["pb-draw"]],
      ["finance/FinanceHeader.tsx", ["fn-fill", "fn-grow"]],
      ["insights/InsightsLedger.tsx", ["il-in"]],
      ["AccountPro.module.css", ["rise", "reveal", "dial", "needle", "bar"]],
    ] as const) {
      const source = read(`components/app/${path}`);
      for (const name of classes) {
        assert.match(source, new RegExp(`\\.${name} \\{[^}]*animation: [^;]* both;`, "u"), `${path}: ${name}`);
        assert.doesNotMatch(source, new RegExp(`\\.${name}::(?:before|after)[^}]*animation:`, "u"));
      }
    }
  });
});
