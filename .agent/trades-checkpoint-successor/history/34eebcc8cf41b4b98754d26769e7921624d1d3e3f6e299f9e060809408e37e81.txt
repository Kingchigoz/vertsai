import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { parsePresence, presenceFor, serializePresence } from "../lib/presence.ts";
import { insightsEntryFrame } from "../app/app/insights/insights-loading.ts";
import { test } from "node:test";
import { readFileSync, readdirSync, lstatSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import ts from "typescript";
import { HISTORICAL_PROJECTIONS, currentCheckpointHash, rawCheckpointHash, validateCheckpointDocuments, inverseCheckpointProjection, type BoundaryAuthority, type BoundaryManifest, type Reconstruction } from "./helpers/import-checkpoint-boundary.ts";
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const authority = json(".agent/importer/DEPENDENCY_BOUNDARY_AUTHORITY.json");
const manifest = json("tests/fixtures/import-checkpoint-boundary-hashes.json");
const classification = json(".agent/importer/DEPENDENCY_BOUNDARY_CLASSIFICATION.json");
const inventory = json(".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json");
function sources(dir = "."): string[] {
 return readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
  if (["node_modules", ".git", ".next", "tsconfig.tsbuildinfo", "next-env.d.ts"].includes(entry.name)) return [];
  const path = resolve(dir, entry.name);
  assert.equal(lstatSync(path).isSymbolicLink(), false, path);
  return entry.isDirectory() ? sources(path) : [relative(process.cwd(), path)];
 });
}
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
test("all 285 original accepted hashes remain raw current bytes or exactly seven reversible historical projections", () => {
 assert.equal(inventory.count, 285);assert.equal(Object.keys(inventory.files).length, 285);
 assert.equal(Object.keys(HISTORICAL_PROJECTIONS).length, 7);
 validateCheckpointDocuments(manifest, authority);
 for (const [path, old] of Object.entries(inventory.files)) assert.equal(rawCheckpointHash(path), currentCheckpointHash(path, old), path);
 for (const [path, sha] of Object.entries(authority.immutablePriorArtifacts)) assert.equal(rawCheckpointHash(path), sha, path);
});
test("36 exact full-byte prerequisites and 11 reversible projections exclude 18 unrelated changes", () => {
 assert.equal(classification.fullBytes.length, 36);assert.equal(classification.projections.length, 11);assert.equal(classification.excludeCurrentChange.length, 18);
 assert.deepEqual(Object.keys(authority.prerequisites).sort(), [...classification.fullBytes].sort());
 assert.deepEqual(Object.keys(authority.projections).sort(), [...classification.projections].sort());
 for (const path of classification.fullBytes) {
  const classified = classification.files.find((r: {path: string}) => r.path === path);
  assert.equal(rawCheckpointHash(path), classified.worktreeSha256, path);assert.equal(authority.prerequisites[path], classified.worktreeSha256, path);
 }
 for (const [path, value] of Object.entries(authority.projections)) {
  const row = value as {newSha256: string; proposalSha256: string; proposalBytesBase64: string; reconstruction: Reconstruction};
  assert.equal(rawCheckpointHash(path), row.newSha256, path);
  assert.deepEqual(inverseCheckpointProjection(readFileSync(path), row.reconstruction), Buffer.from(row.proposalBytesBase64, "base64"), path);
 }
 const gatePath = "tests/screen-loading-state.test.ts";
 assert.deepEqual(Object.keys(authority.gateCompatibility), [gatePath], "exactly one separately authorized gate compatibility projection");
 const gate = authority.gateCompatibility[gatePath];
 assert.equal(gate.authorityPath, ".agent/importer/DEPENDENCY_BOUNDARY_GATE_CLARIFICATION.json");
 assert.equal(rawCheckpointHash(gate.authorityPath), "363b15194f6876fb2dd01c788c3c0393ee86af8a04f965c9392ee01f4e93baf6");
 assert.equal(gate.authoritySha256, "363b15194f6876fb2dd01c788c3c0393ee86af8a04f965c9392ee01f4e93baf6");
 assert.equal(gate.oldSha256, "f02ebfbdd270f1b77d71b6384052cc0c7fc83f2e70c42386c99292c1875d1c7b");assert.equal(gate.newSha256, "c5e5242d986b53ab7879488e9986f678fbb2424633293b3d0ebc80d1a342a713");
 assert.equal(gate.normalWorktreeSha256MustRemain, "dd4be1f674a5f38037a9878b26ae815693c9eefce9faff41a1be261e0e23c006");
 assert.equal(gate.historicalOverride, false);assert.ok(!(gatePath in HISTORICAL_PROJECTIONS));assert.ok(!(gatePath in inventory.files));
 assert.equal(rawCheckpointHash(gatePath), gate.newSha256);
 assert.equal(createHash("sha256").update(inverseCheckpointProjection(readFileSync(gatePath), gate.reconstruction)).digest("hex"), gate.oldSha256, "inverse gate projection preserves every other HEAD byte");
 assert.deepEqual(json(".agent/importer/DEPENDENCY_BOUNDARY_HISTORY.json").gateCompatibility, authority.gateCompatibility);
 assert.deepEqual(json(gate.authorityPath).addedSourceScope, [Object.fromEntries(Object.entries(gate).filter(([key]) => !["authorityPath", "authoritySha256", "reconstruction", "historicalOverride"].includes(key)))]);
 const c2Paths = ["tests/coach-account-scope.test.ts", "tests/coach-room.test.ts", "tests/coach-reply-pipeline.test.ts", "app/app/insights/loading.tsx", "components/app/InsightsEntryLoading.tsx"];
 assert.deepEqual(Object.keys(authority.dbC2Compatibility), c2Paths, "exactly five separately authorized DB-C2 source projections");
 assert.equal(rawCheckpointHash(".agent/importer/DEPENDENCY_BOUNDARY_GATE_CLARIFICATION_2.json"), "d2e25ca68b9f07ea98357a56412c01f4497a95948c085bb88714a19cab26fe11");
 assert.equal(rawCheckpointHash(".agent/importer/DEPENDENCY_BOUNDARY_GATE_CONFLICT_2.json"), "88db59d9b46abbe5ae05810ec7f04c5907e541ae6ed55f98a6b24f37a36a1867");
 const fixedC2Pins = [{"path": "tests/coach-account-scope.test.ts", "HEADSha256": "c29d9358ce88f172d1ea8eaf7bc0fe06845136d1c201b559b1c5d1675346666d", "indexSha256": "c29d9358ce88f172d1ea8eaf7bc0fe06845136d1c201b559b1c5d1675346666d", "normalWorktreeSha256MustRemain": "710a3c776ab9ffec2a32d37aa77a0631f1b5b029dfa350f81509fbe6ff99456d", "prospectiveSha256": "9fdf270b05b256dcdb50d500ab66dc1b4ac219dbfc8488070fd638cfd928a4df", "mode": "100644", "patchSha256": "e84318065ebecf51eb08198194f2b3780794b8b3fb8b25dc3ea03825a9933130"}, {"path": "tests/coach-room.test.ts", "HEADSha256": "63cb0d335e9a90a8fe6c468b726b9bb17d779c5cb3ec02aa16bcc507b33a12c3", "indexSha256": "63cb0d335e9a90a8fe6c468b726b9bb17d779c5cb3ec02aa16bcc507b33a12c3", "normalWorktreeSha256MustRemain": "50cf32b5f3cac0564f4f713a2b35e426e58dd42edf1f9b75e53c473db64380b8", "prospectiveSha256": "5018516c5118e5440259ae160b93a56f906c4affb04a9ea2aee177eb3d34f65f", "mode": "100644", "patchSha256": "3e40c11db471822e89d28eb4b2a86ec9df5b7a094b017abac528b5a07f7e44af"}, {"path": "tests/coach-reply-pipeline.test.ts", "HEADSha256": "88a5b2c828c6a1557fa286b90d6419c461a333a2c279800e85afc4b3f0530b94", "indexSha256": "88a5b2c828c6a1557fa286b90d6419c461a333a2c279800e85afc4b3f0530b94", "normalWorktreeSha256MustRemain": "35124cb099a0c59bceda499964c261ec1761977b04c1fb2483448e6e40288043", "prospectiveSha256": "d1073345f9e1cfb28da77d82e4eba32a69ef407359bd87d1ee6bbb3df6d64aa6", "mode": "100644", "patchSha256": "9f9326476f474b41c3d60b5e17d922d6fc773611ab2809818110d14d8201cff0"}, {"path": "app/app/insights/loading.tsx", "HEADSha256": "6ffc8ee51e5fdb80e22b1ea81c2786989ed3ffcb4b94ab545f5b866c1364c6c1", "indexSha256": "6ffc8ee51e5fdb80e22b1ea81c2786989ed3ffcb4b94ab545f5b866c1364c6c1", "normalWorktreeSha256MustRemain": "53e2cc7777cd098577babc1c73eb6cbe297d6ba8dabb117354f067b793b3183a", "prospectiveSha256": "2672b70fb0e706b6fa1ebea5cdd0ec2065a45cdc47112805b8c917d065ee6aea", "mode": "100644", "patchSha256": "da8069599f7a5bae5ba3eb6e05f59bda377c040656336c38743abec60a06ce4c"}, {"path": "components/app/InsightsEntryLoading.tsx", "HEADSha256": "838005f47eaa3d17fa948f0cf118996ef5056bdd318fa4555c350c0280383b45", "indexSha256": "838005f47eaa3d17fa948f0cf118996ef5056bdd318fa4555c350c0280383b45", "normalWorktreeSha256MustRemain": "2dc584a66ae8f1ecd0706c0edff689c7fd2869709dc58598dd20bf20e064547b", "prospectiveSha256": "94d549fd60ce78781e7d9e76746dfd8d3c0649367a84725144722713e478bd7f", "mode": "100644", "patchSha256": "15ff2a58534392e4588150ac7a02be947b0c41a87c9d932709c17b73ed40e664"}];
 for (const fixed of fixedC2Pins) {
  const row = authority.dbC2Compatibility[fixed.path];
  for (const [key,value] of Object.entries(fixed)) assert.equal(row[key], value, fixed.path + ": " + key);
  assert.equal(row.authorityPath, ".agent/importer/DEPENDENCY_BOUNDARY_GATE_CLARIFICATION_2.json");assert.equal(row.authoritySha256, "d2e25ca68b9f07ea98357a56412c01f4497a95948c085bb88714a19cab26fe11");
  assert.equal(row.inputPath, ".agent/importer/DEPENDENCY_BOUNDARY_GATE_CONFLICT_2.json");assert.equal(row.inputSha256, "88db59d9b46abbe5ae05810ec7f04c5907e541ae6ed55f98a6b24f37a36a1867");
  assert.equal(row.historicalOverride,false);assert.ok(!(fixed.path in HISTORICAL_PROJECTIONS));assert.ok(!(fixed.path in inventory.files));
  assert.equal(rawCheckpointHash(fixed.path),fixed.prospectiveSha256);
  assert.equal(createHash("sha256").update(inverseCheckpointProjection(readFileSync(fixed.path),row.reconstruction)).digest("hex"),fixed.HEADSha256,"DB-C2 inverse preserves all other HEAD bytes");
  const pinned = json(row.inputPath).prospectiveProjections.find((p: {path:string})=>p.path===fixed.path);
  assert.deepEqual(row.reconstruction,pinned.reconstruction);assert.equal(pinned.prospectiveSha256,fixed.prospectiveSha256);
 }
 assert.deepEqual(json(".agent/importer/DEPENDENCY_BOUNDARY_HISTORY.json").dbC2Compatibility,authority.dbC2Compatibility);
 assert.deepEqual(json(".agent/importer/DEPENDENCY_BOUNDARY_GATE_CLARIFICATION_2.json").fixedAdditionalExistingSourcePaths,fixedC2Pins);
 assert.deepEqual(Object.keys(authority.dbC2BrowserSources),["scripts/import-checkpoint-loading-ui-preview.mjs", "tests/fixtures/import-checkpoint-loading-ui-preview.tsx"]);
 for (const [path,hash] of Object.entries(authority.dbC2BrowserSources)) assert.equal(rawCheckpointHash(path),hash,path);
 assert.equal(rawCheckpointHash("tests/workspace-mountain.test.ts"),"9b184043a5e457277c9127ca6c6f37c88d47bb5bab57c9e39a12e122c55038bb");
 assert.equal(lstatSync("components/app/insights").isDirectory(),true);
 assert.ok(!sources().includes("components/app/insights/InsightsSkeleton.tsx"),"dirty skeleton stays excluded");
 for (const [path, value] of Object.entries(authority.initialIndex)) {const row=value as {mode:string};assert.equal(lstatSync(path).isSymbolicLink(),false,path);assert.equal((lstatSync(path).mode & 0o111)!==0,row.mode==="100755",path);}
 const screen=readFileSync("components/app/insights/InsightsScreen.tsx","utf8");assert.doesNotMatch(screen,/insight\.calendar\.detail|View development focus|Work on this/u,"screen cannot promise excluded Calendar outlines or Development activation");
 const all = sources();
 for (const path of authority.excluded) if (path.startsWith("lib/development/")) assert.ok(!all.includes(path), path);
 assert.equal(rawCheckpointHash("components/app/InsightsFirstRun.tsx"), authority.excludedFirstRunHeadSha256);
 relativeModuleClosure(all);
 assert.equal(rawCheckpointHash("lib/firestore/accounts.ts"), "fccc70016dc821076a594e20045a4b5bd0dfb48c768f381e2585addfb46a3256");
 const account = json(".agent/importer/PHASE_5_TEST_NARROWING_AUTHORIZATION.json").frozen_account_case;
 assert.equal(account.utf8_bytes, 507);assert.equal(readFileSync("tests/trade-validation.test.ts", "utf8").split(account.exact_text).length, 2);
 for (const path of all) assert.doesNotMatch(path, /(^|\/)(?:\.env(?:\.(?!example)[^/]*)?|tsconfig\.tsbuildinfo|credentials[^/]*|service-account[^/]*|\.DS_Store)$/u, path);
});
test("negative controls reject eighth overrides, wrong old hashes, changed financial core, archive and projection tampering, and forbidden imports", () => {
 const eighth = structuredClone(manifest);eighth.supersessions["lib/insights/dataset.ts"] = structuredClone(Object.values(eighth.supersessions)[0]);
 assert.throws(() => validateCheckpointDocuments(eighth as BoundaryManifest, {historical: eighth.supersessions} as BoundaryAuthority));
 const wrong = structuredClone(manifest);const path = Object.keys(HISTORICAL_PROJECTIONS)[0]!;wrong.supersessions[path].old = "0".repeat(64);
 assert.throws(() => validateCheckpointDocuments(wrong, {historical: wrong.supersessions}));
 const temp = mkdtempSync(resolve(tmpdir(), "vertsai-boundary-negative-"));
 try {
  const needed = ["tests/fixtures/import-checkpoint-boundary-hashes.json", ".agent/importer/DEPENDENCY_BOUNDARY_AUTHORITY.json", ".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json", ".agent/importer/DEPENDENCY_BOUNDARY_CONTRACT.md", ".agent/importer/DEPENDENCY_BOUNDARY_CLASSIFICATION.json", path, manifest.supersessions[path].archive, "lib/insights/dataset.ts"];
  for (const name of needed) {mkdirSync(dirname(resolve(temp, name)), {recursive: true});copyFileSync(name, resolve(temp, name));}
  assert.equal(currentCheckpointHash(path, HISTORICAL_PROJECTIONS[path], temp), manifest.supersessions[path].new);
  writeFileSync(resolve(temp, manifest.supersessions[path].archive), "tampered archive");assert.throws(() => currentCheckpointHash(path, HISTORICAL_PROJECTIONS[path], temp));
  copyFileSync(manifest.supersessions[path].archive, resolve(temp, manifest.supersessions[path].archive));writeFileSync(resolve(temp, path), "tampered running projection");assert.throws(() => currentCheckpointHash(path, HISTORICAL_PROJECTIONS[path], temp));
  writeFileSync(resolve(temp, "lib/insights/dataset.ts"), "changed financial core");assert.notEqual(rawCheckpointHash("lib/insights/dataset.ts", temp), currentCheckpointHash("lib/insights/dataset.ts", inventory.files["lib/insights/dataset.ts"], temp));
  const reconstruction = structuredClone(manifest.supersessions[path].reconstruction);reconstruction.oldMiddle = Buffer.from("corrupt inverse").toString("base64");assert.notDeepEqual(inverseCheckpointProjection(readFileSync(path), reconstruction), readFileSync(manifest.supersessions[path].archive));
  copyFileSync(path, resolve(temp, path));const inverseBad=structuredClone(manifest);inverseBad.supersessions[path].reconstruction=reconstruction;writeFileSync(resolve(temp,"tests/fixtures/import-checkpoint-boundary-hashes.json"),JSON.stringify(inverseBad));writeFileSync(resolve(temp,".agent/importer/DEPENDENCY_BOUNDARY_AUTHORITY.json"),JSON.stringify({historical:inverseBad.supersessions}));assert.throws(()=>currentCheckpointHash(path,HISTORICAL_PROJECTIONS[path],temp));
  const forbiddenPath = resolve(temp, "forbidden.ts");writeFileSync(forbiddenPath, 'import "@/lib/development/store";');
  assert.throws(() => relativeModuleClosure([relative(process.cwd(), forbiddenPath)]), /forbidden Development/u);
 } finally {rmSync(temp, {recursive: true, force: true});}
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
