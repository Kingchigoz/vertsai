import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

/*
 * Finance must never make the page wider than the viewport.
 *
 * The failure this guards against was invisible at rest: screen-reader-only content
 * (Tailwind's `sr-only` is `position: absolute`) sat inside a table's sideways-scroll
 * wrapper that was not itself positioned. An absolutely positioned box is clipped only by
 * scroll containers between it and its containing block, so those labels escaped the
 * wrapper and widened the whole page — on a 390px phone Transactions could be dragged
 * 350px sideways. Separately, a `<table>` given `sr-only` ignores its 1px width (a table
 * is always at least as wide as its content), so a hidden chart table was 375px wide.
 *
 * No browser runs in this suite, so the invariant is checked on the component tree
 * itself: every Finance source file is parsed as TSX and its JSX walked structurally.
 * Measured widths at 390 and 834 are verified in the browser on the production build.
 */

const ROOT = new URL("..", import.meta.url).pathname;

function tsxFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) return tsxFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

const FINANCE_SOURCES = [
  ...tsxFiles("components/app/finance"),
  ...tsxFiles("app/app/finance"),
  "components/app/FinanceFirstRun.tsx",
];

type Node = {
  tag: string;
  classes: Set<string>;
  /** Identifiers rendered directly as text children, e.g. `{label}`. */
  renders: string[];
  children: Node[];
  line: number;
};

/**
 * Every class token an element may carry. `cn(...)`, ternaries and template literals are
 * read by collecting each string literal in the expression, so a token that is present
 * on any branch counts.
 */
function classTokens(attrs: ts.JsxAttributes): Set<string> {
  const tokens = new Set<string>();
  for (const attr of attrs.properties) {
    if (!ts.isJsxAttribute(attr) || attr.name.getText() !== "className" || !attr.initializer) continue;
    const visit = (n: ts.Node) => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
        for (const t of n.text.split(/\s+/)) if (t) tokens.add(t);
      }
      n.forEachChild(visit);
    };
    visit(attr.initializer);
  }
  return tokens;
}

/** Parse source into one JSX forest per top-level function (component) name. */
function parse(fileName: string, source: string): Map<string, Node[]> {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const components = new Map<string, Node[]>();

  const build = (n: ts.Node, into: Node[]) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const opening = ts.isJsxElement(n) ? n.openingElement : n;
      const node: Node = {
        tag: opening.tagName.getText(),
        classes: classTokens(opening.attributes),
        renders: ts.isJsxElement(n)
          ? n.children.flatMap((c) => (ts.isJsxExpression(c) && c.expression && ts.isIdentifier(c.expression) ? [c.expression.text] : []))
          : [],
        children: [],
        line: file.getLineAndCharacterOfPosition(n.getStart()).line + 1,
      };
      into.push(node);
      if (ts.isJsxElement(n)) n.children.forEach((c) => build(c, node.children));
      // Attribute expressions can hold JSX too (e.g. `icon={<X />}`); they render inside.
      opening.attributes.forEachChild((a) => build(a, node.children));
      return;
    }
    n.forEachChild((c) => build(c, into));
  };

  const name = (n: ts.Node): string | null => {
    if (ts.isFunctionDeclaration(n) && n.name) return n.name.text;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) return n.name.text;
    return null;
  };
  const collect = (n: ts.Node) => {
    const component = name(n);
    if (component) {
      const forest: Node[] = [];
      build(n, forest);
      components.set(component, forest);
      return;
    }
    n.forEachChild(collect);
  };
  collect(file);
  return components;
}

// Tokens are read without responsive prefixes only where the rule must hold at the
// smallest width: a wrapper that is `relative` only from `sm:` up still leaks on a phone.
const POSITIONED = new Set(["relative", "absolute", "fixed", "sticky"]);
const OUT_OF_FLOW = new Set(["absolute", "sr-only"]);
const isPositioned = (n: Node) => [...n.classes].some((t) => POSITIONED.has(t));
const isOutOfFlow = (n: Node, leaky: Set<string>) =>
  [...n.classes].some((t) => OUT_OF_FLOW.has(t.split(":").at(-1)!)) || leaky.has(n.tag);
const scrollsSideways = (n: Node) =>
  [...n.classes].some((t) => /^overflow(-x)?-(auto|scroll|hidden|clip)$/.test(t.split(":").at(-1)!));

/** Out-of-flow boxes under `n` whose containing block lies outside `n`. */
function escaping(nodes: Node[], leaky: Set<string>): Node[] {
  return nodes.flatMap((n) => {
    const self = isOutOfFlow(n, leaky) ? [n] : [];
    // A positioned element contains everything below it.
    return isPositioned(n) ? self : [...self, ...escaping(n.children, leaky)];
  });
}

function walk(nodes: Node[], visit: (n: Node) => void) {
  for (const n of nodes) {
    visit(n);
    walk(n.children, visit);
  }
}

type Violation = { file: string; line: number; rule: string };

function check(files: { file: string; source: string }[]): Violation[] {
  const parsed = files.map(({ file, source }) => ({ file, components: parse(file, source) }));

  // A component "leaks" when what it renders has an out-of-flow box with no positioned
  // element of its own above it (e.g. a cell that renders an `sr-only` span). Its call
  // sites are then treated as out-of-flow. Resolved to a fixed point for nesting.
  const leaky = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const { components } of parsed) {
      for (const [name, forest] of components) {
        if (!leaky.has(name) && escaping(forest, leaky).length > 0) {
          leaky.add(name);
          changed = true;
        }
      }
    }
  }

  const violations: Violation[] = [];
  for (const { file, components } of parsed) {
    for (const forest of components.values()) {
      walk(forest, (n) => {
        if (scrollsSideways(n) && !isPositioned(n) && escaping(n.children, leaky).length > 0) {
          violations.push({ file, line: n.line, rule: "sideways scroller holds out-of-flow content but is not a containing block" });
        }
        if (n.tag === "table" && n.classes.has("sr-only")) {
          violations.push({ file, line: n.line, rule: "a <table> cannot be hidden with sr-only; hide it with a wrapping element" });
        }
      });
    }
  }
  return violations;
}

/*
 * A metric's label and detail, and a panel's title, say what the money is. Cut off with an
 * ellipsis ("Cost per funded acco…") the figure beside them loses its meaning, and there
 * is no tooltip to recover it, so they wrap instead — at every breakpoint.
 */
const MUST_STAY_READABLE: Record<string, string[]> = {
  FinanceMetric: ["label", "detail"],
  FinancePanel: ["title"],
};
const CUTS_TEXT_OFF = (t: string) => /^(truncate|text-ellipsis|text-clip|line-clamp-\d+)$/.test(t.split(":").at(-1)!);

function unreadable(files: { file: string; source: string }[]): Violation[] {
  const violations: Violation[] = [];
  for (const { file, source } of files) {
    for (const [component, forest] of parse(file, source)) {
      const props = MUST_STAY_READABLE[component];
      if (!props) continue;
      walk(forest, (n) => {
        const shown = n.renders.filter((r) => props.includes(r));
        const cut = [...n.classes].filter(CUTS_TEXT_OFF);
        if (shown.length && cut.length) violations.push({ file, line: n.line, rule: `${component} ${shown.join("/")} can be cut off by ${cut.join(" ")}` });
      });
    }
  }
  return violations;
}

describe("Finance labels stay readable", () => {
  const chrome = "components/app/finance/FinanceChrome.tsx";

  it("never truncates a metric label, a metric detail or a panel title", () => {
    const source = readFileSync(join(ROOT, chrome), "utf8");
    const components = parse(chrome, source);
    for (const name of Object.keys(MUST_STAY_READABLE)) assert.ok(components.has(name), `${name} is not being checked`);
    // Each guarded prop is actually rendered somewhere, so the rule cannot pass vacuously.
    for (const [name, props] of Object.entries(MUST_STAY_READABLE)) {
      const rendered = new Set<string>();
      walk(components.get(name)!, (n) => n.renders.forEach((r) => rendered.add(r)));
      for (const prop of props) assert.ok(rendered.has(prop), `${name} no longer renders {${prop}}`);
    }
    assert.deepEqual(unreadable([{ file: chrome, source }]), []);
  });

  it("detects the original truncated label and a breakpoint-only truncation", () => {
    const metric = (cls: string) => `export function FinanceMetric({ label, detail }) { return <div><p className="${cls}">{label}</p><p>{detail}</p></div>; }`;
    assert.equal(unreadable([{ file: "fixture.tsx", source: metric("text-muted truncate") }]).length, 1);
    assert.equal(unreadable([{ file: "fixture.tsx", source: metric("line-clamp-2 sm:truncate") }]).length, 1);
    assert.deepEqual(unreadable([{ file: "fixture.tsx", source: metric("text-muted text-pretty") }]), []);
  });
});

/*
 * The mountain arrives with Finance's loading boundary, not after it. A cold visit paints
 * the boundary first; if the boundary drew no mountain, the header's image was requested
 * only when the page streamed in and appeared after the header. Both places now draw the
 * one FinanceMountain component, as a direct child of a full-width `relative isolate` box,
 * so the geometry and the requested image are the same by construction. Paint timing is
 * measured in production Chrome, not here.
 */
describe("Finance mountain is drawn by the loading boundary and the shell alike", () => {
  const loadingFile = "app/app/finance/loading.tsx";
  const chromeFile = "components/app/finance/FinanceChrome.tsx";
  const loadingSource = readFileSync(join(ROOT, loadingFile), "utf8");
  const chromeSource = readFileSync(join(ROOT, chromeFile), "utf8");

  const drawsMountainAtRoot = (forest: Node[]) => {
    const root = forest[0];
    return Boolean(
      root && root.classes.has("relative") && root.classes.has("isolate") && root.children.some((c) => c.tag === "FinanceMountain"),
    );
  };

  it("draws FinanceMountain in the same kind of box in both places", () => {
    const loading = parse(loadingFile, loadingSource).get("FinanceLoading");
    const shell = parse(chromeFile, chromeSource).get("FinanceShell");
    assert.ok(loading && shell, "FinanceLoading and FinanceShell are both checked");
    assert.ok(drawsMountainAtRoot(loading), "the loading boundary draws the mountain at its root");
    assert.ok(drawsMountainAtRoot(shell), "the shell draws the mountain at its root");
  });

  it("keeps a single definition of the mountain image", () => {
    const components = parse(chromeFile, chromeSource);
    const imagesIn = (name: string) => {
      let count = 0;
      walk(components.get(name) ?? [], (n) => (count += n.tag === "Image" ? 1 : 0));
      return count;
    };
    assert.equal(imagesIn("FinanceMountain"), 1);
    assert.equal(imagesIn("FinanceShell"), 0, "the shell must not draw a second mountain of its own");
  });

  it("reads only the theme cookie in the loading boundary, never the database", () => {
    const file = ts.createSourceFile(loadingFile, loadingSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const imports = file.statements.filter(ts.isImportDeclaration).map((d) => (d.moduleSpecifier as ts.StringLiteral).text);
    assert.ok(imports.every((m) => !m.includes("firestore") && !m.includes("firebase")), `unexpected import in ${imports.join(", ")}`);
    assert.ok(imports.includes("next/headers") && imports.includes("@/lib/theme"));
  });
});

describe("Finance responsive containment", () => {
  it("keeps out-of-flow content inside every Finance scroll container", () => {
    const files = FINANCE_SOURCES.map((file) => ({ file, source: readFileSync(join(ROOT, file), "utf8") }));
    for (const view of ["TransactionsView", "PayoutsView", "EvaluationsView", "AllocationView", "FinanceCharts"]) {
      assert.ok(files.some(({ file }) => file.endsWith(`/${view}.tsx`)), `${view} is not being checked`);
    }
    assert.deepEqual(check(files), []);
  });

  it("detects the original escaping table label", () => {
    const source = `
      export function Ledger() {
        return (
          <div className="overflow-x-auto">
            <table><thead><tr><th><span className="sr-only">Actions</span></th></tr></thead></table>
          </div>
        );
      }`;
    assert.equal(check([{ file: "fixture.tsx", source }]).length, 1);
    assert.deepEqual(check([{ file: "fixture.tsx", source: source.replace('"overflow-x-auto"', '"relative overflow-x-auto"') }]), []);
  });

  it("follows a hidden label rendered by another component", () => {
    const source = `
      function Missing() { return <span className="text-muted">—<span className="sr-only">Not recorded</span></span>; }
      export function Payouts() {
        return <div className="overflow-x-auto"><table><tbody><tr><td><Missing /></td></tr></tbody></table></div>;
      }`;
    assert.equal(check([{ file: "fixture.tsx", source }]).length, 1);
  });

  it("does not accept a containing block that exists only on larger screens", () => {
    const source = `export function A() { return <div className="sm:relative overflow-x-auto"><span className="absolute" /></div>; }`;
    assert.equal(check([{ file: "fixture.tsx", source }]).length, 1);
  });

  it("rejects a hidden table, and accepts the same table hidden by its wrapper", () => {
    const table = `<table><caption>Net cash flow</caption><tbody><tr><td>1</td></tr></tbody></table>`;
    const hiddenTable = `export function Chart() { return <div>${table.replace("<table>", '<table className="sr-only">')}</div>; }`;
    const hiddenWrapper = `export function Chart() { return <div><div className="sr-only">${table}</div></div>; }`;
    assert.equal(check([{ file: "fixture.tsx", source: hiddenTable }]).length, 1);
    assert.deepEqual(check([{ file: "fixture.tsx", source: hiddenWrapper }]), []);
  });
});
