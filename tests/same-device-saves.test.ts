import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Preserve offsets while hiding comments and literals: a quoted/commented call is not evidence.
function codeOnly(source: string): string {
  return source.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/gu,
    (literal) => literal.replace(/[^\n]/gu, " "),
  );
}

// Match delimiters rather than slicing at the next declaration or the first closing brace.
function closing(code: string, start: number, open: string, close: string): number {
  assert.equal(code[start], open, `expected ${open} at ${start}`);
  let depth = 0;
  for (let i = start; i < code.length; i += 1) {
    if (code[i] === open) depth += 1;
    if (code[i] === close && --depth === 0) return i;
  }
  assert.fail(`unclosed ${open} at ${start}`);
}

function blockAfter(code: string, start: number): string {
  const open = code.indexOf("{", start);
  assert.ok(open >= 0, "expected a block");
  return code.slice(open + 1, closing(code, open, "{", "}"));
}

function functions(source: string, path = "source") {
  const code = codeOnly(source);
  // Parse syntax only: no imports are resolved or action modules executed.
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  type Callable = { name: string; exportedAction: boolean; body: string };
  const declared = new Map<string, Callable>();
  const exports: { local: string; name: string }[] = [];
  const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
    ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((modifier) => modifier.kind === kind);
  const fail = (detail: string): never => assert.fail(`${path}: unclassifiable action export: ${detail}`);
  const register = (name: string, body: ts.ConciseBody | undefined) => {
    if (!body) return;
    const start = body.getStart(parsed);
    declared.set(name, {
      name,
      exportedAction: false,
      body: ts.isBlock(body) ? code.slice(start + 1, body.end - 1) : code.slice(start, body.end),
    });
  };

  for (const statement of parsed.statements) {
    if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword) || ts.isExportAssignment(statement)) {
      fail("default export requires an explicit named, classifiable action");
    }
    const exported = hasModifier(statement, ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(statement)) {
      const name = statement.name?.text;
      if (name) {
        register(name, statement.body);
        if (exported) exports.push({ local: name, name });
      } else if (exported) fail("anonymous function");
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) {
          if (exported) fail("destructured variable declaration");
          continue;
        }
        const name = declaration.name.text;
        let initializer = declaration.initializer;
        while (initializer && ts.isParenthesizedExpression(initializer)) initializer = initializer.expression;
        if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) {
          register(name, initializer.body);
        }
        if (exported) exports.push({ local: name, name });
      }
    } else if (ts.isExportDeclaration(statement)) {
      if (statement.moduleSpecifier) fail("re-export from another module cannot be classified locally");
      const clause = statement.exportClause;
      if (!clause || !ts.isNamedExports(clause)) return fail("export must name local callable declarations");
      for (const specifier of clause.elements) {
        if (specifier.name.text === "default") fail("default export alias cannot be classified");
        exports.push({ local: (specifier.propertyName ?? specifier.name).text, name: specifier.name.text });
      }
    } else if (exported && !ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement)) {
      fail(`unsupported declaration: ${ts.SyntaxKind[statement.kind]}`);
    }
  }

  // Resolve lists after collecting declarations, so aliases and forward exports are covered.
  const actions = exports.map(({ local, name }) => {
    const callable = declared.get(local);
    if (!callable) return fail(`${name} (local ${local}) is not declared as a classifiable function`);
    return { ...callable, name, exportedAction: true };
  });
  const exportedLocals = new Set(exports.map(({ local }) => local));
  return [...declared.values()].filter(({ name }) => !exportedLocals.has(name)).concat(actions);
}

type ActionFile = { path: string; allowlist: Record<string, string> };

const files: ActionFile[] = [
  {
    path: "app/app/trades/actions.ts",
    allowlist: {
      reserveScreenshotAction: "Reserves an unpublished upload slot; finalization publishes and revalidates it.",
      abandonScreenshotAction: "Releases an unpublished failed-upload slot; no saved screenshot changes.",
      signScreenshotOriginalAction: "Mints a read URL for an existing original; no tab-visible data is saved.",
    },
  },
  {
    path: "app/app/trades/[tradeId]/journal-actions.ts",
    allowlist: {
      loadJournalAction: "Reads an existing journal without saving data.",
    },
  },
  { path: "app/app/accounts/actions.ts", allowlist: {} },
  {
    path: "app/app/playbook/actions.ts",
    allowlist: {
      reserveExampleAction: "Reserves an unpublished upload slot; finalization publishes and revalidates it.",
      abandonExampleAction: "Releases an unpublished failed-upload slot; no saved example changes.",
      signExampleAction: "Mints a read URL for an existing chart; no tab-visible data is saved.",
    },
  },
  { path: "app/app/finance/actions.ts", allowlist: {} },
];

const callsRevalidate = (body: string) => /\brevalidatePath\s*\(/u.test(body);

describe("TAB-FLASH-001: same-device saves invalidate every kept page", () => {
  for (const kind of ["const", "let", "var"]) {
    for (const initializer of ["async () => {}", "async function () {}", "async function named() {}", "async () => revalidatePath('/app')"]) {
      it(`enumerates exported ${kind} callables: ${initializer}`, () => {
        const extracted = functions(`export ${kind} save = ${initializer};`);
        assert.deepEqual(extracted.map(({ name, exportedAction }) => ({ name, exportedAction })), [
          { name: "save", exportedAction: true },
        ]);
        assert.equal(callsRevalidate(extracted[0].body), initializer.includes("revalidatePath"));
      });
    }
  }

  it("resolves export lists, aliases and declarations after the export", () => {
    const extracted = functions(`
export { a, b as c };
const a = async () => {};
async function b() { revalidatePath('/app'); }
const decoy = 'export const fake = async () => {}';
// export default async function () {}
`);
    assert.deepEqual(extracted.map(({ name, exportedAction }) => ({ name, exportedAction })), [
      { name: "a", exportedAction: true }, { name: "c", exportedAction: true },
    ]);
    assert.equal(callsRevalidate(extracted[0].body), false);
    assert.equal(callsRevalidate(extracted[1].body), true);
  });

  for (const source of [
    'export { x } from "./elsewhere";',
    'export * from "./elsewhere";',
    "export { missing };",
    "const value = 1; export { value as save };",
    "export const save = importedFunction;",
    "export default async function () {}",
    "export default async function named() {}",
    "export default (() => {});",
    "const save = async () => {}; export { save as default };",
  ]) {
    it(`rejects unclassifiable exports: ${source}`, () => {
      assert.throws(() => functions(source, "example/actions.ts"), /example\/actions\.ts: unclassifiable action export:/u);
    });
  }

  it("extracts complete nested bodies independently of object types, literals and comments", () => {
    const extracted = functions(`
export async function nested(input: { value: string }): Promise<{ ok: boolean }> {
  const text = "} revalidatePath(";
  // } revalidatePath(
  if (input.value) { const result = { ok: true }; void result; }
  revalidatePath("/app/trades");
}
export async function next() { /* revalidatePath( */ return { message: "revalidatePath(" }; }
`);
    assert.deepEqual(extracted.map(({ name }) => name), ["nested", "next"]);
    assert.ok(callsRevalidate(extracted[0].body));
    assert.ok(!callsRevalidate(extracted[1].body));
  });

  for (const { path, allowlist } of files) {
    describe(path, () => {
      let declared: ReturnType<typeof functions>;
      try {
        declared = functions(read(path), path);
      } catch (error) {
        // Report unsupported syntax as a test failure without cancelling unrelated suites.
        it("has only classifiable action exports", () => { throw error; });
        return;
      }
      const actions = declared.filter(({ exportedAction }) => exportedAction);
      const helpers = declared.filter(({ exportedAction, body }) => !exportedAction && callsRevalidate(body));

      it("has exported actions and no obsolete allowlist entries", () => {
        assert.ok(actions.length > 0, `${path}: action enumeration must not be empty`);
        for (const [name, reason] of Object.entries(allowlist)) {
          assert.ok(actions.some((action) => action.name === name), `${path}: stale allowlist entry ${name}`);
          assert.ok(reason.trim().length > 0 && !reason.includes("\n"), `${name}: give a one-line reason`);
        }
      });

      for (const action of actions) {
        const helper = helpers.find(({ name }) => new RegExp(`\\b${name}\\s*\\(`, "u").test(action.body));
        const via = callsRevalidate(action.body) ? "revalidatePath" : helper?.name;
        const reason = Object.hasOwn(allowlist, action.name) ? allowlist[action.name] : undefined;
        it(`${action.name}: ${via ? `save via ${via}()` : reason ?? "UNCLASSIFIED"}`, () => {
          assert.ok(
            via || reason,
            `${path}: ${action.name} must call revalidatePath(), call a local revalidating helper, or have an explicit non-save allowlist reason`,
          );
          assert.ok(!(via && reason), `${path}: ${action.name} now revalidates; remove its non-save allowlist entry`);
        });
      }
    });
  }

  it("Next evicts BFCache and the entire prefetch cache in the Server Action revalidation branch", () => {
    const reducer = codeOnly(read("node_modules/next/dist/client/components/router-reducer/reducers/server-action-reducer.js"));
    const condition = /if\s*\(revalidationKind\s*!==\s*\w+\.ActionDidNotRevalidate\)\s*\{/u.exec(reducer);
    assert.ok(condition, "Next must handle revalidating Server Action responses");
    const branch = blockAfter(reducer, condition.index);
    assert.match(branch, /\.invalidateBfCache\)\(\)/u, "evict all previously visited pages");
    assert.match(branch, /action\.didRevalidate\s*=\s*true/u);
    const fullRevalidation = /if\s*\(revalidationKind\s*===\s*\w+\.ActionDidRevalidateStaticAndDynamic\)\s*\{/u.exec(branch);
    assert.ok(fullRevalidation, "revalidatePath's full revalidation must evict prefetches too");
    assert.match(
      blockAfter(branch, fullRevalidation.index),
      /\.invalidateEntirePrefetchCache\)\(nextUrl,\s*state\.tree\)/u,
      "evict the entire prefetch cache, independent of the paths named by the save",
    );
    const serverFunctions = functions(read("node_modules/next/dist/server/web/spec-extension/revalidate.js"));
    const revalidatePath = serverFunctions.find(({ name }) => name === "revalidatePath");
    const revalidate = serverFunctions.find(({ name }) => name === "revalidate");
    assert.ok(revalidatePath);
    assert.ok(revalidate);
    assert.match(revalidatePath.body, /return revalidate\(tags,/u);
    assert.match(revalidate.body, /store\.pathWasRevalidated\s*=\s*\w+\.ActionDidRevalidateStaticAndDynamic/u);
  });

  it("RouteFreshness has no time-based refresh fallback after F1", () => {
    const freshness = read("components/app/RouteFreshness.tsx");
    assert.doesNotMatch(freshness, /\bREFRESH_AFTER_MS\b/u);
    assert.doesNotMatch(codeOnly(freshness), /\b(?:setTimeout|setInterval)\s*\(/u);
  });
});
