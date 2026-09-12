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
      /error=\{state\.errors\.name\}/,
      /error=\{amountError\("accountSize", state\.errors\.accountSize\)\}/,
      /error=\{state\.errors\.phase\}/,
      /error=\{amountError\("startingBalance", state\.errors\.startingBalance\)\}/,
      /error=\{state\.errors\.currency\}/,
      /error=\{state\.errors\.timezone\}/,
      /error=\{state\.errors\.dayBoundary\}/,
      /error=\{amountError\([\s\S]*?"dailyLossLimit",[\s\S]*?state\.errors\["rules\.dailyLossLimit"\]/,
      /error=\{state\.errors\.sourceAccountId\}/,
    ]) {
      assert.match(source, mapping);
    }

    for (const group of ["category", "markets", "externalIds"]) {
      assert.match(source, new RegExp(`aria-describedby=\\{state\\.errors\\.${group}`));
      assert.match(source, new RegExp(`id="${group}-error"`));
    }
  });

  it("opens Advanced settings and moves focus to the first invalid field", () => {
    assert.match(source, /open=\{mode === "edit" \|\| hasAdvancedErrors\}/);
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
