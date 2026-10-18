import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { it } from "node:test";
import ts from "typescript";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
// Exhaustive F4 render-file inventory; keep sub-pages explicit.
const renderFiles = [
  "app/app/layout.tsx",
  "app/app/(home)/page.tsx",
  "app/app/accounts/[accountId]/edit/page.tsx",
  "app/app/accounts/[accountId]/page.tsx",
  "app/app/accounts/new/page.tsx",
  "app/app/accounts/page.tsx",
  "app/app/trades/[tradeId]/edit/page.tsx",
  "app/app/trades/[tradeId]/page.tsx",
  "app/app/trades/import/page.tsx",
  "app/app/trades/new/page.tsx",
  "app/app/trades/page.tsx",
  "app/app/playbook/[setupId]/edit/page.tsx",
  "app/app/playbook/[setupId]/page.tsx",
  "app/app/playbook/new/page.tsx",
  "app/app/playbook/page.tsx",
  "app/app/insights/page.tsx",
  "app/app/development/history/page.tsx",
  "app/app/development/new/page.tsx",
  "app/app/development/page.tsx",
  "app/app/development/review/page.tsx",
  "app/app/calendar/page.tsx",
  "app/app/settings/page.tsx",
  "app/app/support/issues/[issueId]/page.tsx",
  "app/app/support/page.tsx",
  "app/app/support/person/page.tsx"
] as const;

// Same discovery boundary and first-statement rule as same-device-saves.test.ts.
function directive(statements: ts.NodeArray<ts.Statement>, value: string): boolean {
  const first = statements[0];
  return Boolean(first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === value);
}
function hasCacheDirective(statements: ts.NodeArray<ts.Statement>): boolean {
  for (const statement of statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    if (statement.expression.text === "use cache") return true;
  }
  return false;
}
function inspect(source: string, path: string) {
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const inline: ts.FunctionLikeDeclaration[] = [];
  const functions: ts.FunctionLikeDeclaration[] = [];
  const calls: ts.CallExpression[] = [];
  const identifiers: ts.Identifier[] = [];
  function visit(node: ts.Node) {
    if (ts.isIdentifier(node)) identifiers.push(node);
    if (ts.isCallExpression(node)) calls.push(node);
    if (ts.isFunctionLike(node) && "body" in node && node.body && ts.isBlock(node.body)) {
      const fn = node as ts.FunctionLikeDeclaration;
      functions.push(fn);
      if (directive(node.body.statements, "use server")) inline.push(fn);
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  // Strip comments and strings by retaining only AST identifiers at their original
  // offsets. Unlike a literal regex, this also preserves code in template/JSX expressions.
  const code: string[] = source.split("").map((char) => char === "\n" ? "\n" : " ");
  for (const identifier of identifiers) {
    const start = identifier.getStart(parsed);
    for (let i = start; i < identifier.end; i += 1) code[i] = source[i]!;
  }
  return { parsed, inline, functions, calls, code: code.join(""), serverModule: directive(parsed.statements, "use server") };
}
function discover() {
  const found = new Map<string, ReturnType<typeof inspect>>();
  const skipped = new Set(["node_modules", ".next", ".agent", "tests"]);
  function walk(directory: string) {
    for (const entry of readdirSync(new URL(`../${directory}`, import.meta.url), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (skipped.has(entry.name)) continue;
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && /\.[cm]?[jt]sx?$/u.test(entry.name)) found.set(path, inspect(read(path), path));
    }
  }
  for (const directory of ["app", "lib", "components"]) walk(directory);
  return found;
}
const sources = discover();
const namedCalls = (calls: ts.CallExpression[], name: string) => calls.filter((call) => ts.isIdentifier(call.expression) && call.expression.text === name);
const inside = (node: ts.Node, fn: ts.FunctionLikeDeclaration) => Boolean(fn.body && node.getStart() >= fn.body.getStart() && node.end <= fn.body.end);

// These three pages deliberately render a null-user fallback; the app layout gates access.
const nullUserPages = {
  "app/app/development/page.tsx": "Uses empty accounts and { current: null, past: [] }, skips suggestions and presence, and renders DevelopmentScreen (or an in-memory development preview).",
  "app/app/insights/page.tsx": "Uses empty accounts, skips stored-theme and populated insight reads and presence, and renders InsightsFirstRun with the cookie/default theme.",
  "app/app/settings/page.tsx": "Uses four null preference/profile/billing values, omits account and billing panels, and renders appearance, default coach/style and help settings.",
};

function hasRedirectAfterSession(source: ReturnType<typeof inspect>, call: ts.CallExpression) {
  // Inspect real AST statements in the same render body, not comments, strings or nested callbacks.
  const declaration = call.parent.parent;
  if (!ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name) || declaration.name.text !== "user") return false;
  const statement = declaration.parent.parent;
  if (!ts.isVariableStatement(statement) || !ts.isBlock(statement.parent)) return false;
  const redirects = (statement: ts.Statement | undefined) => statement !== undefined && ts.isExpressionStatement(statement) &&
    ts.isCallExpression(statement.expression) && ts.isIdentifier(statement.expression.expression) &&
    statement.expression.expression.text === "redirect";
  return statement.parent.statements.some(candidate => candidate.getStart(source.parsed) >= statement.end &&
    ts.isIfStatement(candidate) && ts.isPrefixUnaryExpression(candidate.expression) &&
    candidate.expression.operator === ts.SyntaxKind.ExclamationToken &&
    ts.isIdentifier(candidate.expression.operand) && candidate.expression.operand.text === "user" &&
    (ts.isBlock(candidate.thenStatement) ? redirects(candidate.thenStatement.statements[0]) : redirects(candidate.thenStatement)));
}

it("recognizes code-only null-user redirect guards after the session call regardless of whitespace", () => {
  for (const guard of ['if (!user) redirect("/login");', 'if(!user)redirect("/login");', 'if (!user) { /* gate */ redirect("/login"); }']) {
    const source = inspect(`async function Page() { const user = await getRequestSessionUser();${guard} }`, "page.tsx");
    assert.equal(hasRedirectAfterSession(source, namedCalls(source.calls, "getRequestSessionUser")[0]!), true);
  }
  for (const guard of ['// if (!user) redirect("/login");', 'const decoy = \'if (!user) redirect("/login");\';', 'function nested() { if (!user) redirect("/login"); }']) {
    const source = inspect(`async function Page() { const user = await getRequestSessionUser(); ${guard}\n }`, "page.tsx");
    assert.equal(hasRedirectAfterSession(source, namedCalls(source.calls, "getRequestSessionUser")[0]!), false);
  }
  const before = inspect('async function Page() { if (!user) redirect("/login"); const user = await getRequestSessionUser(); }', "page.tsx");
  assert.equal(hasRedirectAfterSession(before, namedCalls(before.calls, "getRequestSessionUser")[0]!), false);
});

it("keeps null-user exceptions limited to the three actual fallback pages", () => {
  assert.deepEqual(Object.keys(nullUserPages).sort(), ["app/app/development/page.tsx", "app/app/insights/page.tsx", "app/app/settings/page.tsx"]);
  for (const [path, source] of sources) {
    if (!path.endsWith("/page.tsx") && path !== "app/app/layout.tsx") continue;
    const calls = namedCalls(source.calls, "getRequestSessionUser").filter(call => !source.inline.some(fn => inside(call, fn)));
    for (const call of calls) {
      if (Object.hasOwn(nullUserPages, path)) {
        assert.equal(hasRedirectAfterSession(source, call), false, `${path}: remove obsolete null-user exception if it now redirects`);
        assert.ok(nullUserPages[path as keyof typeof nullUserPages].length > 40);
      } else assert.ok(hasRedirectAfterSession(source, call), `${path}: preserve if (!user) redirect(...) after getRequestSessionUser()`);
    }
  }
});

it("discovers actual module/function directives while stripping comments and strings", () => {
  const sample = inspect(`// "use server"; getRequestSessionUser unstable_cache
    const text = 'getRequestSessionUser unstable_cache';
    const misleading = "use server";
    async function normal() { const text = "use server"; }
    async function action() { /* comment */ 'use server'; await getSessionUser(); }
    const arrow = async () => { "use server"; await getSessionUser(); };
    const template = \`literal unstable_cache \${getRequestSessionUser()}\`;
  `, "sample.ts");
  assert.equal(sample.serverModule, false);
  assert.equal(sample.inline.length, 2);
  assert.doesNotMatch(sample.code, /\bunstable_cache\b/u);
  assert.match(sample.code, /\bgetRequestSessionUser\b/u);
  assert.equal(inspect(`/* comment */ 'use server'; export async function action() {}`, "action.ts").serverModule, true);
  assert.equal(hasCacheDirective(inspect(`const text = "use cache";`, "page.ts").parsed.statements), false);
  assert.equal(hasCacheDirective(inspect(`"use strict"; /* comment */ "use cache";`, "page.ts").parsed.statements), true);
});

it("keeps request-cached session references out of all server action modules and inline bodies", () => {
  for (const [path, source] of sources) {
    if (source.serverModule) assert.doesNotMatch(source.code, /\bgetRequestSessionUser\b/u, `${path}: server module`);
    for (const fn of source.inline) {
      assert.doesNotMatch(source.code.slice(fn.body!.getStart(), fn.body!.end), /\bgetRequestSessionUser\b/u, `${path}: inline server action ${fn.name?.getText() ?? "anonymous"}`);
    }
  }
});

it("forbids persistent cache identifiers and real use cache directives throughout app, lib and components", () => {
  for (const [path, source] of sources) {
    assert.doesNotMatch(source.code, /\bunstable_cache\b/u, `${path}: persistent cache identifier`);
    assert.equal(hasCacheDirective(source.parsed.statements), false, `${path}: module use cache`);
    for (const fn of source.functions) {
      assert.equal(hasCacheDirective((fn.body as ts.Block).statements), false, `${path}: function use cache`);
    }
  }
});

it("defines the request session as exactly React cache(getSessionUser)", () => {
  const parsed = sources.get("lib/auth/session.ts")!.parsed;
  const imports = parsed.statements.filter(ts.isImportDeclaration);
  assert.ok(imports.some((node) => ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === "react" &&
    node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings) &&
    !node.importClause.isTypeOnly && node.importClause.namedBindings.elements.some((specifier) =>
      !specifier.isTypeOnly && specifier.name.text === "cache" && (specifier.propertyName ?? specifier.name).text === "cache")));
  const declarations = parsed.statements.filter(ts.isVariableStatement).flatMap((node) => [...node.declarationList.declarations])
    .filter((node) => ts.isIdentifier(node.name) && node.name.text === "getRequestSessionUser");
  assert.equal(declarations.length, 1);
  const initializer = declarations[0]!.initializer;
  assert.ok(initializer && ts.isCallExpression(initializer));
  assert.equal(initializer.expression.getText(parsed), "cache");
  assert.equal(initializer.arguments.length, 1);
  assert.equal(initializer.arguments[0]!.getText(parsed), "getSessionUser");
});

for (const path of renderFiles) {
  it(`${path}: render uses the request session and no uncached session outside inline actions`, () => {
    const source = sources.get(path)!;
    assert.equal(source.serverModule, false);
    const renderCalls = source.calls.filter((call) => !source.inline.some((fn) => inside(call, fn)));
    assert.equal(namedCalls(renderCalls, "getRequestSessionUser").length, 1);
    assert.equal(namedCalls(renderCalls, "getSessionUser").length, 0);
    assert.ok(source.parsed.statements.filter(ts.isImportDeclaration).some((node) =>
      ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === "@/lib/auth/session" &&
      node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings) &&
      node.importClause.namedBindings.elements.some((specifier) => specifier.name.text === "getRequestSessionUser" &&
        (specifier.propertyName ?? specifier.name).text === "getRequestSessionUser")));
  });
}

it("preserves deleteInContext's original delegation to the uncached authenticated action", () => {
  const source = sources.get("app/app/trades/[tradeId]/page.tsx")!;
  const fn = source.inline.find((node) => node.name?.getText() === "deleteInContext");
  assert.ok(fn?.body && ts.isBlock(fn.body));
  // At 3bd1b38 this inline action has NO direct getSessionUser call; it delegates.
  assert.equal(fn.body.statements.length, 2);
  assert.equal(fn.body.statements[1]!.getText(source.parsed), "return deleteTradeAction(previous,formData,returnHref);");
  const actions = sources.get("app/app/trades/actions.ts")!;
  const remove = actions.functions.find((node) => node.name?.getText() === "deleteTradeAction");
  const guard = actions.functions.find((node) => node.name?.getText() === "requireUid");
  assert.ok(remove && guard);
  assert.ok(namedCalls(actions.calls, "requireUid").some((call) => inside(call, remove)));
  assert.ok(namedCalls(actions.calls, "getSessionUser").some((call) => inside(call, guard)));
});
