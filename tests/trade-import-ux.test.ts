import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const component = read("components/app/TradeImport.tsx");
const page = read("app/app/trades/import/page.tsx");
const actions = read("app/app/trades/import/actions.ts");

/** Source with comments stripped, so a test reads what ships rather than what is said. */
const markup = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const code = markup(component);

/**
 * The import screen, checked at the source.
 *
 * Two properties here are worth more than they look, and both are regressions that
 * actually happened. The file a trader chose has to still be there when they confirm —
 * React empties the input once an action completes, so it cannot live in the DOM. And the
 * page must not become a Trade The Pool page: the broker's name is written nowhere in it,
 * and every mention a trader sees arrives from the adapter registry.
 */

describe("the file survives to the import", () => {
  it("ties explicit currency confirmation to this file and destination on every submission", () => {
    assert.match(code, /currencyConfirmation\?\.file === file/);
    assert.match(code, /currencyConfirmation\.accountId === accountId/);
    assert.match(code, /currencyConfirmation\.currency === chosen\?\.currency/);
    assert.match(code, /data\.set\("confirmedCurrency", currencyConfirmation\.currency\)/);
    assert.match(code, /else data\.delete\("confirmedCurrency"\)/);
  });

  it("keeps Node import hashing out of the browser-visible manual request module", () => {
    assert.doesNotMatch(read("lib/trading/trade-request.ts"), /node:crypto|import\/identity/);
    assert.match(read("lib/trading/import/reconstruct.ts"), /from "\.\/identity\.ts"/);
  });

  /*
   * The regression. The preview read the file, React reset the form, the input emptied,
   * and a separate piece of state went on showing the filename — so the page displayed a
   * chosen file and posted none, and the server said "Choose a file to import."
   */
  it("holds the File itself in state, not in the input", () => {
    assert.match(code, /useState<File \| null>\(null\)/, "the File is the state");
    assert.match(code, /setFile\(event\.target\.files\?\.\[0\] \?\? null\)/);
    assert.match(code, /setFile\(dropped\)/, "a drop sets the same state");
  });

  it("shows the filename from that File, so the two cannot disagree", () => {
    assert.match(code, /\{file \? \(\s*file\.name/, "the name is read from the File");
    assert.doesNotMatch(code, /setFileName/, "there is no second copy of it to go stale");
  });

  it("builds each submission's payload from state rather than from the form", () => {
    assert.match(code, /function onSubmit\(data: FormData\)/);
    assert.match(code, /if \(file\) data\.set\("file", file\)/, "the same File, both times");
    assert.match(code, /else data\.delete\("file"\)/, "and never a stale one from the DOM");
  });

  it("names the step it is asking for, and the server routes on it", () => {
    assert.match(code, /data\.set\("intent", intentRef\.current\)/);
    assert.match(code, /name="intent"\s+value="preview"/);
    assert.match(code, /name="intent"\s+value="commit"/);
    assert.match(markup(actions), /intent === "commit"/);
    assert.match(markup(actions), /intent === "resume"/);
  });

  it("still re-reads the file on commit rather than trusting the preview", () => {
    assert.match(markup(actions), /previewImportAction\(EMPTY_IMPORT_STATE, formData\)/);
  });

  /*
   * The freeze. The dispatch was hand-rolled — startTransition(() => dispatch(data)) from
   * a submit handler — and after a successful import nothing in the application responded:
   * not this page, not the sidebar, not sign out. Next routes with <Link>, and a <Link>
   * navigates inside a React transition, so a transition left open queues every later one
   * behind it. The DOM stays painted and nothing commits, which reads as a frozen app.
   *
   * Handing the action to <form action> puts its lifecycle where React can close it, which
   * is what every other form in this product already does.
   */
  it("lets React own the action, like every other form in the product", () => {
    assert.match(code, /<form\s*\n?\s*action=\{onSubmit\}/, "the action belongs to the form");
    assert.doesNotMatch(code, /startTransition/, "nothing starts a transition by hand");
    assert.doesNotMatch(code, /event\.preventDefault\(\)[\s\S]{0,80}submitter/, "no hand-rolled submit");
    assert.match(code, /function onSubmit\(data: FormData\)/);
    assert.match(code, /dispatch\(data\)/);
  });

  /* An action must never settle into a tree that no longer contains its own form. */
  it("keeps the form mounted through the finished state", () => {
    const form = code.indexOf("<form");
    const close = code.indexOf("</form>");
    assert.ok(form > 0 && close > form);
    const inside = code.slice(form, close);
    assert.match(inside, /\{done \? \(/, "the success state renders inside the form");
    assert.match(inside, /\} imported/, "including the sentence that reports it");
    assert.match(inside, /View trades/);
    assert.doesNotMatch(code, /if \(done\) \{\s*\n?\s*return/, "and is not an early return");
  });

  it("records which step each button asks for, without inferring it", () => {
    assert.match(code, /const intentRef = useRef<"preview" \| "commit" \| "resume">/);
    assert.match(code, /intentRef\.current = "preview"/);
    assert.match(code, /intentRef\.current = "commit"/);
    assert.match(code, /data\.set\("intent", intentRef\.current\)/);
  });

  it("can resume durable work without reposting the CSV", () => {
    assert.match(code, /data\.set\("jobId", resumeRef\.current\.jobId\)/);
    assert.match(code, /data\.delete\("file"\)/);
    assert.match(code, /Resume import/);
    assert.match(code, /!state\.importId && selected\(shown, excluded\) === 0/);
    assert.match(code, /The approved plan is already stored\. The CSV is not needed again\./);
  });

  it("leaves the finished state entirely navigable", () => {
    const start = code.indexOf("{done ? (");
    const done = code.slice(start, code.indexOf("Import another file", start) + 60);
    assert.match(done, /href="\/app\/trades"/, "View trades navigates away");
    assert.match(done, /onClick=\{onRestart\}/, "Import another file restarts in place");
    assert.doesNotMatch(done, /disabled/, "nothing on it is disabled");
    /*
     * The select's chevron is pointer-events-none so a click reaches the control under it,
     * which is the opposite of a blocker. What must not exist is anything that covers the
     * page — so the check is for a full-bleed layer, not for the property.
     */
    assert.doesNotMatch(code, /\bfixed\b/, "nothing on this screen is pinned over the viewport");
    assert.doesNotMatch(code, /inset-0/, "and nothing is stretched across it");
    for (const match of code.match(/className="[^"]*pointer-events-none[^"]*"/g) ?? []) {
      assert.match(match, /absolute/, `pointer-events-none only on a positioned mark: ${match}`);
    }
  });

  it("keeps one form and one state, so no result can outrank another", () => {
    assert.equal((code.match(/<form[\s>]/g) ?? []).length, 1, "one form for the whole screen");
    assert.equal((code.match(/useActionState\(/g) ?? []).length, 1);
    assert.doesNotMatch(code, /FileAgain/);
    assert.doesNotMatch(code, /commit\.stage === "done" \?/);
  });

  it("cannot submit without a file", () => {
    assert.match(code, /disabled=\{pending \|\| !file\}/);
    assert.match(code, /Choose a file to continue/);
  });
});

describe("what the trader is asked", () => {
  it("asks about the account as a sentence rather than a shouted label", () => {
    assert.match(code, /Which account are these trades from\?/);
    assert.doesNotMatch(code, /these trades for\?/i);
  });

  it("names an account from the account's own fields, inventing nothing", () => {
    assert.match(code, /function accountLabel/);
    assert.match(
      code,
      /account\.firm \? `\$\{account\.firm\} — \$\{account\.name\}` : account\.name/,
      "an account with no firm simply has none in its label",
    );
    assert.match(code, /\$\{account\.currency\}/);
  });

  it("takes a dropped file as well as a chosen one", () => {
    assert.match(code, /onDrop=\{/);
    assert.match(code, /onDragOver=\{/);
    assert.match(code, /Choose a file/);
    assert.match(code, /or drag it here/);
  });

  it("keeps the clock visible and explained, without a container of its own", () => {
    assert.match(code, /Times in this file/);
    assert.match(code, /place each fill on a trading day/);
    assert.match(code, /Change/);
  });
});

describe("starting another import", () => {
  /*
   * The bug. "Import another file" was a link to the route it was already on, which Next
   * correctly treats as going nowhere — so the component never unmounted and every piece
   * of state from the finished import survived. The screen redrew itself identically,
   * which from the outside is a button that does nothing.
   */
  it("restarts the workflow rather than navigating to the page it is on", () => {
    assert.doesNotMatch(
      code,
      /href="\/app\/trades\/import"/,
      "no link back to this same route",
    );
    assert.match(code, /onClick=\{onRestart\}[\s\S]{0,120}Import another file/);
    assert.match(
      code,
      /<Button\s+type="button"\s+onClick=\{onRestart\}/,
      'type="button", because it sits inside the form and would otherwise submit',
    );
  });

  it("remounts the workflow, which is what actually clears the state", () => {
    assert.match(code, /const \[attempt, setAttempt\] = useState\(0\)/);
    assert.match(code, /onRestart=\{\(\) => setAttempt\(\(n\) => n \+ 1\)\}/);
    assert.match(code, /<ImportWorkflow\s*\n?\s*key=\{attempt\}/, "keyed, so React rebuilds it");
  });

  /*
   * The substance of the reset. A remount only clears what is declared inside the thing
   * being remounted, so every piece of per-file state has to live in ImportWorkflow and
   * not in the wrapper that survives it.
   */
  it("declares every per-file piece of state inside the remounted workflow", () => {
    const wrapper = code.slice(code.indexOf("export function TradeImport("), code.indexOf("function ImportWorkflow("));
    const workflow = code.slice(code.indexOf("function ImportWorkflow("));

    for (const held of [
      "useActionState(importAction",
      "useState<File | null>(null)",
      "useState<Set<string>>(new Set())",
      "useRef<HTMLInputElement>(null)",
    ]) {
      assert.ok(workflow.includes(held), `inside the workflow: ${held}`);
      assert.ok(!wrapper.includes(held), `not in the wrapper: ${held}`);
    }
  });

  /* The destination and the clock are answers about the trader, not about one file. */
  it("keeps the account and the clock across a restart", () => {
    const wrapper = code.slice(code.indexOf("export function TradeImport("), code.indexOf("function ImportWorkflow("));
    assert.match(wrapper, /const \[accountId, setAccountId\] = useState/);
    assert.match(wrapper, /const \[timezone, setTimezone\] = useState/);
    assert.match(wrapper, /accountId=\{accountId\}/);
    assert.match(wrapper, /timezone=\{timezone\}/);
  });

  it("gives the fresh workflow a fresh file input, so the same file can be chosen again", () => {
    const workflow = code.slice(code.indexOf("function ImportWorkflow("));
    assert.match(workflow, /ref=\{fileRef\}\s*\n?\s*type="file"/);
    assert.match(workflow, /onChange=\{\(event\) => setFile\(event\.target\.files\?\.\[0\] \?\? null\)\}/);
  });
});

describe("getting back to Trades", () => {
  /* Import is something done to trades, not a place. The sidebar cannot say that. */
  it("offers a contextual way back, above the heading", () => {
    assert.match(code, /function BackToTrades/);
    const back = code.slice(code.indexOf("function BackToTrades"));
    assert.match(back, /href="\/app\/trades"/, "it goes to Trades");
    assert.match(back, /<ArrowLeft/);
    assert.match(back, /\n      Trades\n/, "and says so");
    assert.ok(
      code.indexOf("<BackToTrades />") < code.indexOf("Import trades"),
      "it comes before the heading",
    );
  });

  /* Rendered once, above every state, so it is there whatever the import did. */
  it("offers it from the finished state too", () => {
    assert.equal((code.match(/<BackToTrades \/>/g) ?? []).length, 1);
    assert.ok(
      code.indexOf("<BackToTrades />") < code.indexOf("{done ? ("),
      "and outside the branch that renders the outcome",
    );
  });
});

describe("nothing here is a Trade The Pool screen", () => {
  it("never writes the broker's name in the page or the component", () => {
    for (const [name, source] of Object.entries({ component, page })) {
      assert.doesNotMatch(markup(source), /Trade The Pool|trade-the-pool/, name);
    }
  });

  it("takes every source it names from the registry", () => {
    assert.match(markup(page), /IMPORT_ADAPTERS/);
    assert.match(code, /sources\.map\(\(source\) => source\.label\)/);
    assert.match(code, /providerLabel/, "and from the detection, once a file is read");
  });

  it("gives no source a card of its own beside the title", () => {
    assert.doesNotMatch(code, /Supported sources?"/);
    assert.doesNotMatch(code, /More sources will be added/);
    assert.match(code, /CSV exports from/);
  });
});

describe("what the preview must not lose", () => {
  it("still names the account, source, clock, range and counts", () => {
    for (const fragment of [
      "shown.providerLabel",
      "shown.timezone",
      "shown.fromTradingDay",
      "shown.fills",
      "shown.counts.total",
      "selected(shown, excluded)",
    ]) {
      assert.ok(code.includes(fragment), fragment);
    }
  });

  it("still carries both reconciliation messages", () => {
    assert.match(code, /counts\.reconciled/);
    assert.match(code, /counts\.unexplained/);
  });

  it("still lets a trade be left out, and the whole thing be abandoned", () => {
    assert.match(code, /type="checkbox"/);
    assert.match(code, /data\.append\("exclude", key\)/);
    assert.match(code, /Cancel/);
    assert.match(code, /Nothing has been saved yet/);
  });

  it("always renders whatever the last submission returned", () => {
    assert.match(code, /\{state\.message \?/);
    assert.match(code, /role="status"/);
    assert.match(markup(actions), /catch \(error\)/);
    assert.match(markup(actions), /Nothing was imported/);
  });

  it("formats prices at the market's own scale rather than printing the average raw", () => {
    assert.match(code, /formatPrice\(value, trade\.input\.market, trade\.input\.instrument\)/);
  });
});

describe("the visual language it borrows from", () => {
  it("uses the product's own surfaces and lines, and no colour of its own", () => {
    assert.doesNotMatch(code, /#[0-9a-fA-F]{3,6}/, "no hard-coded colour");
    assert.doesNotMatch(code, /bg-(?:blue|green|red|indigo|purple|slate|gray|zinc)-\d/);
  });

  /* One panel, not a row of widgets. The workflow is small; the page should be too. */
  it("puts the whole workflow in one panel rather than a set of cards", () => {
    assert.equal(
      (code.match(/rounded-2xl border/g) ?? []).length,
      1,
      "one bordered panel; everything inside it is divided by rules, not boxed again",
    );
    assert.match(code, /border-t px-6 py/, "sections are separated by a rule");
  });

  it("spends the accent on actions and states, never on decoration", () => {
    const accents = code.match(/text-accent|border-accent|bg-accent/g) ?? [];
    assert.ok(accents.length <= 16, `accent used ${accents.length} times`);
    assert.match(code, /focus:border-accent/, "focus");
    assert.match(code, /dragging\s*\n?\s*\? "border-accent bg-accent\/5"/, "the live drop target");
    assert.match(code, /hover:text-accent/, "links, on hover");
  });

  /*
   * The sequence is drawn with the rail Home already uses for the getting started steps,
   * rather than a progress device invented for this page.
   */
  it("draws the sequence on the product's own rail", () => {
    assert.match(code, /function Rail/);
    assert.match(code, /aria-label="Import steps"/);
    assert.match(code, /size-\[15px\][\s\S]{0,120}rounded-full border/, "the same node");
    assert.match(code, /bg-accent size-\[5px\] rounded-full/, "and the same mark when done");
    for (const label of ["Account", "File", "Review", "Import"]) {
      assert.ok(code.includes(`label: "${label}"`), label);
    }
  });

  /* Nothing on it counts down, fills up, or asks for another trade. */
  it("makes no step into a target", () => {
    assert.doesNotMatch(code, /progress|remaining|to unlock|step \d of/i);
    assert.doesNotMatch(code, /<Rail[^>]*current/, "there is no goal, only where you are");
  });

  it("says something happened when a file is chosen, beyond the text changing", () => {
    assert.match(code, /file\s*\n?\s*\? "border-line bg-bg"/, "the dashes close up");
    assert.match(code, /\{file \? \(\s*<Check/, "and the mark turns");
    assert.match(code, /kilobytes\(file\.size\)/, "and it says what it is holding");
  });
});
