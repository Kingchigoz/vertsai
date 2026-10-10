import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

export type HistoricalProfile = "RAW_PHASE6_HISTORY" | "PROJECTED_IMPORTER_CHECKPOINT_HISTORY";
interface SourceFile { path: string; mode: string; byteLength: number; sha256: string; contentBase64: string }
export interface HistoricalBundle { version: number; profile: HistoricalProfile; canonicalTreeSha256: string; fileCount: number; immutableRootBindings: Record<string,string>; files: SourceFile[] }
const root = fileURLToPath(new URL("../..", import.meta.url));
const archive = ".agent/trades-checkpoint-successor/history/";
export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
// Independently sealed source packages. These are original historical integrity,
// never evidence that the current runtime financial behavior passed.
export const HISTORICAL_PACKAGE_PINS: Record<HistoricalProfile,{ filename: string; packageSha256: string; treeSha256: string; files: number }> = {
  RAW_PHASE6_HISTORY: { filename: "raw-phase6-sources.json.gz", packageSha256: "df0ac94fbf207dc85bdd562344cd194d998f8dbb1f811bf77fe3d80570013292", treeSha256: "56fb59573af2d38632a2a39ab54f511880d315adee49b9113efd2953f52ce976", files: 855 },
  PROJECTED_IMPORTER_CHECKPOINT_HISTORY: { filename: "projected-importer-sources.json.gz", packageSha256: "bf0adff0bcc8b82ec2787562240bb7ae541cedbbfffd09f56046e32e4f128695", treeSha256: "722ed96bde5182f9a2b89527626cc22204b0c47192f439733bd9f41b0784f5d1", files: 855 },
};
export const HISTORICAL_GUARDS = {
  "U1.05": { profile: "RAW_PHASE6_HISTORY", file: "tests/import-phase-3-ui-state.test.ts", leaf: "U1.05 immutable accepted inventories and explicit Slice12 supersessions protect all prior engines", leaves: 8 },
  "W1.05": { profile: "RAW_PHASE6_HISTORY", file: "tests/import-phase-4-hashes.test.ts", leaf: "W1.05 frozen Phase3 exact128 baseline and exact allowlist Phase4 supersessions/new candidate hashes", leaves: 1 },
  "F5-11.02": { profile: "RAW_PHASE6_HISTORY", file: "tests/import-phase-5-hashes.test.ts", leaf: "F5-11.02 exact159 accepted union and closed base/addendum supersession chain preserve historical values and retired guards", leaves: 1 },
  "F6-10.01": { profile: "RAW_PHASE6_HISTORY", file: "tests/import-phase-6-hashes.test.ts", leaf: "F6-10.01 immutable256 accepted union, exact53/29 authority and individual supersessions preserve every protected byte and ten retired guards", leaves: 1 },
  "DB-285": { profile: "PROJECTED_IMPORTER_CHECKPOINT_HISTORY", file: "tests/import-checkpoint-boundary.test.ts", leaf: "all 285 original accepted hashes remain raw current bytes or exactly seven reversible historical projections", leaves: 4 },
  "DB-PREREQUISITES": { profile: "PROJECTED_IMPORTER_CHECKPOINT_HISTORY", file: "tests/import-checkpoint-boundary.test.ts", leaf: "36 exact full-byte prerequisites and 11 reversible projections exclude 18 unrelated changes", leaves: 4 },
  "DB-NEGATIVE": { profile: "PROJECTED_IMPORTER_CHECKPOINT_HISTORY", file: "tests/import-checkpoint-boundary.test.ts", leaf: "negative controls reject eighth overrides, wrong old hashes, changed financial core, archive and projection tampering, and forbidden imports", leaves: 4 },
} as const;
const ORIGINAL_LEAVES: Record<string,string[]> = {
  "tests/import-phase-3-ui-state.test.ts": [
    "U1.01 bounded owned scalar query hints generic default and invalid mode/account/session safely ignored",
    "U1.02 deferred account/session/mode reads cannot contaminate changed selection and URL hints publish only selectors",
    "U1.03 conflicting mutation is rejected while deferred server write can finish without entering new selection",
    "U6.02 checkbox/freshness reset on new snapshot/refusal/mismatch and stale token remains available only for explicit return",
    "U6.03 display page current-read refusal clears approval freshness and checkbox",
    "U1.04 route reads accounts once and preserves unchanged legacy wiring, async hints and popstate",
    "U6.04 production port runtime binds exact actions and resume has precisely three fields and no file",
    "U1.05 immutable accepted inventories and explicit Slice12 supersessions protect all prior engines"
  ],
  "tests/import-phase-4-hashes.test.ts": [
    "W1.05 frozen Phase3 exact128 baseline and exact allowlist Phase4 supersessions/new candidate hashes"
  ],
  "tests/import-phase-5-hashes.test.ts": [
    "F5-11.02 exact159 accepted union and closed base/addendum supersession chain preserve historical values and retired guards"
  ],
  "tests/import-phase-6-hashes.test.ts": [
    "F6-10.01 immutable256 accepted union, exact53/29 authority and individual supersessions preserve every protected byte and ten retired guards"
  ],
  "tests/import-checkpoint-boundary.test.ts": [
    "all 285 original accepted hashes remain raw current bytes or exactly seven reversible historical projections",
    "36 exact full-byte prerequisites and 11 reversible projections exclude 18 unrelated changes",
    "negative controls reject eighth overrides, wrong old hashes, changed financial core, archive and projection tampering, and forbidden imports",
    "DB-C2 actual loading branches preserve owner confinement, neutral hints and HEAD first-run"
  ]
};
const REPORTER_SHA256 = "268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export function canonicalTreeDigest(files: Pick<SourceFile,"path"|"mode"|"byteLength"|"sha256">[]): string {
  return sha256(files.map(file => `${file.path}\t${file.mode}\t${file.byteLength}\t${file.sha256}\n`).join(""));
}
export function validateHistoricalBundle(bundle: HistoricalBundle, expected: HistoricalProfile): void {
  const pin = HISTORICAL_PACKAGE_PINS[expected];
  assert.equal(bundle.version, 1); assert.equal(bundle.profile, expected);
  assert.equal(bundle.fileCount, pin.files); assert.equal(bundle.files.length, pin.files);
  const paths = bundle.files.map(file => file.path);
  assert.equal(new Set(paths).size, pin.files);
  assert.deepEqual(paths, [...paths].sort());
  for (const file of bundle.files) {
    assert.ok(!file.path.startsWith("/") && !file.path.split("/").some(segment => ["", ".", "..", "node_modules", ".git", ".next"].includes(segment)), file.path);
    assert.doesNotMatch(file.path, /(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);
    assert.ok(["100644", "100755"].includes(file.mode));
    const bytes = Buffer.from(file.contentBase64, "base64");
    assert.equal(bytes.length, file.byteLength, file.path); assert.equal(sha256(bytes), file.sha256, file.path);
  }
  assert.equal(canonicalTreeDigest(bundle.files), pin.treeSha256);
  assert.equal(bundle.canonicalTreeSha256, pin.treeSha256);
  for (const [path, hash] of Object.entries(bundle.immutableRootBindings)) assert.equal(bundle.files.find(file => file.path === path)?.sha256, hash);
  assert.equal(bundle.immutableRootBindings[".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json"], "e242c8164a25a309ce7d0b8598deb746874dbf15a944a3a5dfdb0c91f350aae6");
}
export function readHistoricalBundle(profile: HistoricalProfile): HistoricalBundle {
  const pin = HISTORICAL_PACKAGE_PINS[profile], bytes = readFileSync(resolve(root, archive, pin.filename));
  assert.equal(sha256(bytes), pin.packageSha256, "independently pinned historical source package");
  const bundle = JSON.parse(gunzipSync(bytes).toString("utf8")) as HistoricalBundle;
  validateHistoricalBundle(bundle, profile); return bundle;
}
function verifyRestoredTree(directory: string, bundle: HistoricalBundle): void {
  const actual: SourceFile[] = [];
  function walk(path: string) {
    for (const name of readdirSync(resolve(directory, path)).sort()) {
      const local = path ? `${path}/${name}` : name;
      if (local === "node_modules") { assert.equal(lstatSync(resolve(directory, local)).isSymbolicLink(), true); continue; }
      const stat = lstatSync(resolve(directory, local)); assert.equal(stat.isSymbolicLink(), false, local);
      if (stat.isDirectory()) walk(local);
      else { const bytes = readFileSync(resolve(directory, local)); actual.push({ path: local, mode: stat.mode & 0o111 ? "100755" : "100644", byteLength: bytes.length, sha256: sha256(bytes), contentBase64: "" }); }
    }
  }
  walk(""); actual.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  assert.deepEqual(actual.map(({contentBase64:_,...file}) => { void _; return file; }), bundle.files.map(({contentBase64:_,...file}) => { void _; return file; }));
  assert.equal(canonicalTreeDigest(actual), bundle.canonicalTreeSha256);
}
interface ReportEvent { type: string; data: { name?: string; skip?: boolean; todo?: boolean; details?: { type?: string }; counts?: Record<string,number> } }
export interface HistoryResult { profile: HistoricalProfile; file: string; treeSha256: string; sourceSha256: string; reporterSha256: string; argv: string[]; exitCode: number; leaves: string[]; events: ReportEvent[] }
export function validateHistoryResult(result: HistoryResult, id: keyof typeof HISTORICAL_GUARDS, bundle: HistoricalBundle) {
  const guard = HISTORICAL_GUARDS[id];
  assert.equal(result.profile, guard.profile); assert.equal(result.file, guard.file); assert.equal(result.treeSha256, bundle.canonicalTreeSha256);
  assert.equal(result.sourceSha256, bundle.files.find(file => file.path === guard.file)!.sha256);
  const eventLeaves = result.events.filter(event => event.type === "test:pass" && event.data.details?.type !== "suite").map(event => event.data.name);
  assert.deepEqual(eventLeaves, result.leaves, "reported leaves must derive from actual pass events");
  assert.equal(result.exitCode, 0); assert.equal(result.leaves.length, guard.leaves);
  assert.deepEqual([...result.leaves].sort(), [...ORIGINAL_LEAVES[guard.file]].sort());
  assert.equal(result.reporterSha256, REPORTER_SHA256);
  assert.deepEqual(result.argv, ["--experimental-strip-types", "--test", `--test-reporter=${resolve(root,".agent/trades-checkpoint-successor/reporter.mjs")}`, guard.file]);
  assert.ok(result.leaves.includes(guard.leaf)); assert.equal(new Set(result.leaves).size, guard.leaves);
  assert.equal(result.events.filter(event => event.type === "test:fail").length, 0);
  for (const event of result.events) { assert.ok(!event.data.skip); assert.ok(!event.data.todo); }
  const summary = result.events.filter(event => event.type === "test:summary").at(-1)!;
  assert.ok(summary);
  assert.equal(summary.data.counts?.tests, guard.leaves); assert.equal(summary.data.counts?.passed, guard.leaves);
  for (const key of ["failed", "cancelled", "skipped", "todo"]) assert.equal(summary.data.counts?.[key], 0);
}
const runs = new Map<string,Promise<HistoryResult>>();
export async function runOriginalHistoricalHashGuard({id}: {id: keyof typeof HISTORICAL_GUARDS}): Promise<HistoryResult> {
  assert.ok(Object.hasOwn(HISTORICAL_GUARDS,id), "closed original historical guard ID");
  const guard = HISTORICAL_GUARDS[id], profile = guard.profile, bundle = readHistoricalBundle(profile);
  const key = `${profile}:${HISTORICAL_PACKAGE_PINS[profile].packageSha256}:${bundle.files.find(file => file.path === guard.file)!.sha256}`;
  if (!runs.has(key)) runs.set(key, (async () => {
    const directory = mkdtempSync(resolve(tmpdir(), "vertsai-sealed-original-history-"));
    try {
      for (const file of bundle.files) { const path = resolve(directory,file.path); mkdirSync(dirname(path), {recursive:true}); writeFileSync(path,Buffer.from(file.contentBase64,"base64")); chmodSync(path,file.mode === "100755" ? 0o755 : 0o644); }
      symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");
      verifyRestoredTree(directory,bundle);
      const reporter = resolve(root,".agent/trades-checkpoint-successor/reporter.mjs");
      const reporterSha256 = sha256(readFileSync(reporter)); assert.equal(reporterSha256,"268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f");
      const argv = ["--experimental-strip-types","--test",`--test-reporter=${reporter}`,guard.file];
      const executed = await new Promise<{exitCode:number;stdout:string;stderr:string}>((done,reject) => {
        const child = spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH ?? "",NODE_DISABLE_COLORS:"1",NODE_ENV:"test"},stdio:["ignore","pipe","pipe"]});
        let stdout="",stderr="";
        child.stdout.on("data",chunk => { stdout+=chunk; }); child.stderr.on("data",chunk => { stderr+=chunk; }); child.on("error",reject);
        child.on("close",code => done({exitCode:code ?? -1,stdout,stderr}));
      });
      assert.equal(executed.exitCode,0,`Original historical ${profile}/${guard.file}: ${executed.stderr}\n${executed.stdout}`);
      const events = executed.stdout.trim().split("\n").map(line => JSON.parse(line) as ReportEvent);
      const leaves = events.filter(event => event.type === "test:pass" && event.data.details?.type !== "suite").map(event => event.data.name!);
      const result: HistoryResult = { profile,file:guard.file,treeSha256:bundle.canonicalTreeSha256,sourceSha256:bundle.files.find(file => file.path === guard.file)!.sha256,reporterSha256,argv,exitCode:executed.exitCode,leaves,events };
      validateHistoryResult(result,id,bundle); verifyRestoredTree(directory,bundle); return result;
    } finally { rmSync(directory,{recursive:true,force:true}); }
  })());
  const result = await runs.get(key)!; validateHistoryResult(result,id,bundle); return result;
}
