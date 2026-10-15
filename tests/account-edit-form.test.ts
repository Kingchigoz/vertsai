import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL("../components/app/AccountForm.tsx", import.meta.url),
  "utf8",
);
const actions = readFileSync(
  new URL("../app/app/accounts/actions.ts", import.meta.url),
  "utf8",
);
const field = readFileSync(
  new URL("../components/ui/Field.tsx", import.meta.url),
  "utf8",
);
const styles = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const newAccountPage = readFileSync(
  new URL("../app/app/accounts/new/page.tsx", import.meta.url),
  "utf8",
);
const editAccountPage = readFileSync(
  new URL("../app/app/accounts/[accountId]/edit/page.tsx", import.meta.url),
  "utf8",
);
const dashboardView = readFileSync(
  new URL("../components/app/AccountPro.tsx", import.meta.url),
  "utf8",
);
const accountDetailPage = readFileSync(
  new URL("../app/app/accounts/[accountId]/page.tsx", import.meta.url),
  "utf8",
);

describe("Account picker hydration", () => {
  it("renders one server-owned option snapshot in the client form", () => {
    assert.match(source, /currencies: CurrencyOptions/);
    assert.match(source, /zones: TimezoneOptions/);
    assert.doesNotMatch(source, /\bcurrencyOptions\(\)/);
    assert.doesNotMatch(source, /\btimezoneOptions\(\)/);

    // The Common / All grouping still renders directly from that snapshot (the currency
    // picker receives it as `options`).
    assert.match(source, /options=\{currencies\}/);
    assert.match(source, /options\.common\.filter/);
    assert.match(source, /options\.others\.filter/);
    assert.match(source, /zones\.common\.map/);
    assert.match(source, /zones\.others\.map/);
  });

  it("resolves the snapshot in both Account Server Components", () => {
    for (const page of [newAccountPage, editAccountPage]) {
      assert.match(page, /const currencies = currencyOptions\(\);/);
      assert.match(page, /const zones = timezoneOptions\(\);/);
      assert.match(page, /currencies=\{currencies\}/);
      assert.match(page, /zones=\{zones\}/);
    }
  });
});

describe("Account Edit frozen-field submission", () => {
  it("submits every disabled financial identity field through a hidden control", () => {
    assert.match(source, /disabled=\{frozen\}/);

    for (const name of ["category", "currency", "timezone", "dayBoundary"]) {
      assert.match(
        source,
        new RegExp(`<input type="hidden" name="${name}"`),
        `${name} must still reach the Account Edit Server Action when its visible control is disabled`,
      );
    }
  });

  it("keeps the repository transaction as the authority for frozen fields", () => {
    const repository = readFileSync(
      new URL("../lib/firestore/accounts.ts", import.meta.url),
      "utf8",
    );

    assert.match(repository, /runTransaction/);
    assert.match(repository, /checkAccountEdit\(existing, draft, usage\)/);
  });

  it("passes the submitted category to strict validation without coercing it", () => {
    assert.match(actions, /category: value\("category"\) as AccountCategory/);
    assert.doesNotMatch(actions, /value\("category"\) === "cash" \? "cash" : "prop"/);
  });
});

describe("Account field-validation presentation", () => {
  it("connects a specific error to its control and uses the validation colour", () => {
    assert.match(field, /error\?: string/);
    assert.match(field, /`\$\{id\}-error`/);
    assert.match(field, /"aria-describedby": descriptionIds/);
    assert.match(field, /"aria-invalid": error \? true/);
    assert.match(field, /aria-invalid:border-error/);
    assert.match(field, /className="text-error text-small"/);
    assert.match(styles, /--color-error:/);
  });

  it("marks ordinary, grouped and advanced Account errors at their own fields", () => {
    for (const mapping of [
      /const err = \(key: string\) => state\.errors\[key as keyof typeof state\.errors\]/,
      /error=\{err\("name"\)\}/,
      /error=\{amountError\("accountSize", err\("accountSize"\) \?\? undefined\)\}/,
      /\{err\("phase"\) \? <Err>\{err\("phase"\)\}<\/Err> : null\}/,
      /error=\{amountError\("startingBalance", err\("startingBalance"\) \?\? undefined\)\}/,
      /label="Currency" error=\{err\("currency"\)\}/,
      /error=\{err\("timezone"\)\}/,
      /error=\{err\("dayBoundary"\)\}/,
      /error=\{amountError\("dailyLossLimit", err\("rules\.dailyLossLimit"\) \?\? undefined\)\}/,
      /err\("sourceAccountId"\)/,
    ]) {
      assert.match(source, mapping);
    }

    for (const group of ["category", "markets", "externalIds"]) {
      assert.match(source, new RegExp(`aria-describedby=\\{err\\("${group}"\\) \\? "${group}-error"`));
      assert.match(source, new RegExp(`id="${group}-error"`));
    }
  });

  it("opens Advanced settings and moves focus to the first invalid field", () => {
    // Folded unless it holds an error (approved redesign, 2026-10-14).
    assert.match(source, /open=\{hasAdvancedErrors \|\| undefined\}/);
    assert.match(source, /querySelector<HTMLElement>\([\s\S]*aria-invalid/);
    assert.match(source, /invalid\.focus\(\{ preventScroll: true \}\)/);
    assert.match(source, /invalid\.scrollIntoView/);
  });

  it("shows the highlighted-fields message only with field errors", () => {
    assert.match(
      source,
      /state\.message === "Check the highlighted fields\." && !hasFieldErrors/,
    );
    assert.match(actions, /errors: result\.errors, message: "Check the highlighted fields\."/);
    assert.match(actions, /errors: \{\}, message: "That account no longer exists\."/);
    assert.match(actions, /return \{ errors: \{\}, message \};/);
  });
});

/*
 * The form's half of the two Accounts corrections: the balance is no longer advertised
 * as optional, and the rules section is named for the account it is on.
 */
describe("what the account form asks for", () => {
  const form = readFileSync(new URL("../components/app/AccountForm.tsx", import.meta.url), "utf8");

  it("no longer calls the starting balance optional", () => {
    assert.match(form, /label="Starting balance"/);
    assert.equal(form.includes("Starting balance (optional)"), false);

    const field = form.slice(form.indexOf('id="startingBalance"'), form.indexOf("</Field>", form.indexOf('id="startingBalance"')));
    assert.match(field, /\brequired\b/);

    assert.match(form, /The balance your firm's limits are measured from, if it differs from the account size\./);
    assert.match(form, /What this account held when you started trading it\./);
  });

  it("offers rules to every prop account, named for what it is", () => {
    assert.match(form, /const ruleCapitalKind =/);
    assert.match(form, /prop && phase !== "" \? deriveCapitalKind\(\{ category: "prop", phase \}\) : null/);
    assert.match(form, /capitalKind && capitalKind !== "cash" \? capitalKind : null/);
    assert.match(form, /const hasRules = ruleCapitalKind !== null;/);
    assert.match(form, /const ruleHeading = ruleCapitalKind \? rulesLabel\(ruleCapitalKind\) : "";/);
    assert.match(form, /const ruleDescription = ruleCapitalKind \? rulesDescription\(ruleCapitalKind\) : "";/);
    assert.match(form, /\{hasRules \? \(/);
    assert.match(form, /<Group title=\{ruleHeading\} note=\{ruleDescription\}>/);

    // The evaluation-only gate is gone, and no heading is hard-coded.
    assert.equal(form.includes("const isEvaluation ="), false);
    assert.equal(form.includes("Evaluation rules (optional)"), false);
    assert.match(form, /note=\{ruleDescription\}/);
    assert.equal(form.includes("rules.drawdownType"), false);
    assert.equal(form.includes("Drawdown type"), false);
  });

  it("describes advanced settings for the account in front of the trader", () => {
    // Rules have their own section now, so Advanced never advertises them, and a cash
    // account is not offered rules it cannot have.
    assert.match(form, /Timezone, when the trading day starts, broker account numbers\./);
    assert.equal(form.includes('", evaluation rules"'), false);
  });

  it("uses funded language throughout the fields around Funded rules", () => {
    assert.match(form, /isFunded \? "50K Funded #1" : "25K Evaluation #1"/);
    assert.match(form, /isFunded[\s\S]*?"Closed is set later, if it happens\."/);
    assert.match(
      form,
      /phase\.startsWith\("evaluation_"\)[\s\S]*?"Passed and failed are set later, as they happen\."/,
    );
  });

  it("puts a passed evaluation's starting balance into the Funded form", () => {
    assert.match(
      form,
      /account\?\.startingBalanceMinor \?\? seed\?\.startingBalanceMinor \?\? null/,
    );
  });
});

describe("Account Detail firm rules", () => {
  it("uses the shared contextual presentation instead of an Evaluation-only gate", () => {
    assert.match(accountDetailPage, /rulesDetailPresentation\(account\.capitalKind\)/);
    // The rows carry what the account has actually done, so the rules can say where it
    // stands — the same call, with the standing it is measured against.
    assert.match(accountDetailPage, /ruleDetailRows\(account\.rules, account\.currency, \{/);
    assert.match(accountDetailPage, /startingBalanceMinor: account\.startingBalanceMinor,/);
    assert.match(accountDetailPage, /tradingDays,/);
    assert.doesNotMatch(accountDetailPage, /account\.capitalKind === "evaluation" \? \(/);
  });

  /*
   * What must not move is where its words come from: a funded account's rules are not an
   * evaluation's. The target gauge uses that contextual title; accounts without a
   * target use the approved Standing heading while retaining their real rule rows.
   */
  it("keeps the rules panel contextual wherever it is drawn", () => {
    assert.match(accountDetailPage, /rulesTitle=\{rulesPresentation\?\.title/);
    assert.match(accountDetailPage, /rules=\{rulesPresentation \? rules : \[\]\}/,
      "a cash account supplies no firm rules to the standing panel");
    assert.match(dashboardView, /aria-label=\{rulesTitle \|\| "Standing"\}/);
    assert.match(dashboardView, /\{targetRule \? rulesTitle : "Standing"\}/);
  });

  it("renders the shared saved values rather than rewording them", () => {
    assert.match(accountDetailPage, /ruleRows\.map/);
    assert.match(accountDetailPage, /term: row\.term/);
    assert.match(accountDetailPage, /value: row\.value/);
    assert.match(accountDetailPage, /progress: row\.progress/);
    assert.match(accountDetailPage, /pending: row\.pending/);
    assert.match(dashboardView, /\{rule\.term\}/);
    assert.match(dashboardView, /\{rule\.value\}/);
  });
});

describe("Account Edit surfaces the Finance lock", () => {
  const form = readFileSync(new URL("../components/app/AccountForm.tsx", import.meta.url), "utf8");

  it("disables type and currency when Finance records exist, and carries their values", () => {
    assert.match(form, /const typeAndCurrencyFrozen = frozen \|\| hasFinanceRecords\(usage\);/);
    assert.equal(form.match(/disabled=\{typeAndCurrencyFrozen\}/g)?.length, 2);
    assert.match(form, /\{typeAndCurrencyFrozen \? \(\s*<>\s*<input type="hidden" name="category"/);
  });
});
