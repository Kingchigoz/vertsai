import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { parsePresence, presenceFor, serializePresence } from "../lib/presence.ts";
import { insightsEntryFrame } from "../app/app/insights/insights-loading.ts";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import ts from "typescript";
export function relativeModuleClosure(paths: string[]): void {
 const all = new Set(paths);
 for (const path of paths.filter(p => /\.[cm]?[jt]sx?$/u.test(p))) {
  const ast = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  const check = (node: ts.Node): void => {
   let spec: string | null = null;
   if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) spec = node.moduleSpecifier.text;
   if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === "require") && node.arguments.length && ts.isStringLiteral(node.arguments[0]!)) spec = node.arguments[0]!.text;
   if (spec && (spec.startsWith("@/") || spec.startsWith("."))) {
    const base = relative(process.cwd(), spec.startsWith("@/") ? resolve(spec.slice(2)) : resolve(dirname(path), spec));
    assert.ok(!base.startsWith("lib/development/"), `${path}: forbidden Development dependency`);
    assert.ok([base, base + ".ts", base + ".tsx", base + ".js", base + ".mjs", base + "/index.ts", base + "/index.tsx"].some(p => all.has(p)), `${path}: unresolved ${spec}`);
   }
   ts.forEachChild(node, check);
  };
  check(ast);
 }
}
test("all 285 original accepted hashes remain raw current bytes or exactly seven reversible historical projections", async () => {
 const {runOriginalHistoricalHashGuard}=await import("./helpers/trades-checkpoint-history.ts");
 await runOriginalHistoricalHashGuard({id:"DB-285"});
});
test("36 exact full-byte prerequisites and 11 reversible projections exclude 18 unrelated changes", async () => {
 const {runOriginalHistoricalHashGuard}=await import("./helpers/trades-checkpoint-history.ts");
 await runOriginalHistoricalHashGuard({id:"DB-PREREQUISITES"});
});
test("negative controls reject eighth overrides, wrong old hashes, changed financial core, archive and projection tampering, and forbidden imports", async () => {
 const {runOriginalHistoricalHashGuard}=await import("./helpers/trades-checkpoint-history.ts");
 await runOriginalHistoricalHashGuard({id:"DB-NEGATIVE"});
});

test("DB-C2 actual loading branches preserve owner confinement, neutral hints and HEAD first-run", () => {
 type Element = {type: unknown; props: Record<string, unknown>};
 const jsx = (type: unknown, props: Record<string, unknown>): Element => ({type, props});
 const modules: Record<string,unknown> = {
  "react/jsx-runtime": {jsx,jsxs:jsx},
  "@/app/app/insights/insights-loading": {insightsEntryFrame},
  "@/components/app/CalendarAccountSelect": {AccountSelectPlaceholder:"AccountSelectPlaceholder"},
  "@/components/app/InsightsFirstRun": {InsightsFirstRun:"HEADFirstRun"},
  "@/components/app/PresenceStamp": {usePresenceRaw:(value: string|null)=>value},
  "@/lib/presence": {parsePresence,presenceFor},
 };
 const loaded = {} as {InsightsEntryLoading:(props: Record<string,unknown>)=>Element};
 const code = ts.transpileModule(readFileSync("components/app/InsightsEntryLoading.tsx","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 runInNewContext(code,{exports:loaded,require:(name:string)=>{assert.ok(name in modules,`unexpected loading harness import ${name}`);return modules[name];}});
 const owner="0123456789abcdef",workspace={literalWorkspaceSentinel:true};
 const hint=(accounts:boolean|null)=>serializePresence({tag:owner,accounts,finance:null,setups:null,financeWrites:0});
 const render=(raw:string,sessionTag:string|null=owner,theme:string|null="dark")=>loaded.InsightsEntryLoading({theme,presence:raw,sessionTag,workspace});
 const owned=render(hint(true));assert.equal((owned.props.children as unknown[])[1],workspace);
 const noAccount=render(hint(false));const first=(noAccount.props.children as Element[])[1]!;
 assert.equal(first.type,"HEADFirstRun");assert.equal(first.props.chooser,undefined);assert.equal(first.props.account,undefined);assert.equal(first.props.theme,"dark");assert.equal((first.props.accountHref as ()=>string)(),"/app/insights");
 for (const neutral of [render(hint(null)),render(hint(true),"fedcba9876543210"),render(hint(true),null),render(hint(true),owner,null),render("malformed-fixture-hint")]) {
  assert.equal(neutral.props.role,"status");const status=neutral.props.children as Element;assert.equal(status.type,"span");assert.equal(status.props.children,"Loading Insights…");
 }
});
