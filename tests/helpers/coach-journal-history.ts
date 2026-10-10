import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {chmodSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {dirname,resolve,relative} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {gunzipSync} from "node:zlib";
import {sha256} from "./trades-checkpoint-history.ts";

const root=fileURLToPath(new URL("../..",import.meta.url));
export interface SourceMetadata {path:string;mode:string;bytes:number;sha256:string}
export interface Phase1Bundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;sourceBaselineSha256:string;immutableRootBindings:Record<string,string>;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PHASE1_PIN={package:".agent/coach-journal-successor/history/phase1-sources.json.gz",packageSha256:"aef0c22d0853c08e7386c0c6efd5ddfe2145ee84b98a3613086e931bc4c25ce5",treeSha256:"c33ad726f72de04fc7eac9b130262707bc0bfcccce37467c57c41da51d94fe0b",externalMetadataSha256:"c482befccc69079cce2c5ae4a8bc3cb0f3fba17baf9c70405645e0d91bece62b",baselineSha256:"d4b4e2f3e6955949e3eff9218ab84da7acc985395ee93b2250df97ae629aaf41"} as const;
const ROOT_BINDINGS={".agent/trades-checkpoint-successor/AUTHORITY.json":"269c7f3ec8d3d18a13ffc480b9fe104a0f500a1e49147626a45767cfb115950f","tests/fixtures/trades-checkpoint-successor-hashes.json":"269c7f3ec8d3d18a13ffc480b9fe104a0f500a1e49147626a45767cfb115950f","tests/helpers/trades-checkpoint-successor.ts":"2a19818c521d0e1821b40638fc4505ece9274d6b26d4fbbbcdd1323c7f518a07","tests/helpers/trades-checkpoint-history.ts":"9cccd5e2500bfca42f120744e12f4abd3db7ad8e16af80484c4270ba546ca40d"};
export const PHASE1_TEST_GROUPS={
  JOURNAL_PREDECESSOR_FULL:["tests/coach-account-scope.test.ts","tests/coach-evidence-contract.test.ts","tests/coach-facts.test.ts","tests/coach-memory.test.ts","tests/import-phase-5-edits.test.ts","tests/trade-create-action.test.ts","tests/trade-draft.test.ts","tests/trade-entry.test.ts","tests/trade-list-actions.test.ts","tests/trade-playbook-ux.test.ts","tests/trade-review-ux.test.ts","tests/trades-checkpoint-successor.test.ts","tests/trades-ux.test.ts"],
} as const;
export const PHASE1_RESULT_PINS:Record<keyof typeof PHASE1_TEST_GROUPS,{leaves:number;leafNamesSha256:string}>={
  "JOURNAL_PREDECESSOR_FULL": {
    "leaves": 349,
    "leafNamesSha256": "29b44717519b007144865c1aea6f76e890a0f1371b28363c2e491413e3f73cbe"
  }
};
export const PHASE1_FILE_RESULT_PINS:Record<string,{leaves:number;leafNamesSha256:string}>={
  "tests/coach-account-scope.test.ts": {
    "leaves": 22,
    "leafNamesSha256": "925022df8ef088cf91590e8019fc8584a72b78cd78e4b577c29b3527e3826f6e"
  },
  "tests/coach-evidence-contract.test.ts": {
    "leaves": 13,
    "leafNamesSha256": "f9efc5f7083d1f9bc57a6f885582f067ef795adf52bc6c6f4c3ca9929637f2c0"
  },
  "tests/coach-facts.test.ts": {
    "leaves": 12,
    "leafNamesSha256": "d1835687b9b46742a635e1638b9ecae5800a9aeacef128c8cc690e5fa0e4cf6f"
  },
  "tests/coach-memory.test.ts": {
    "leaves": 60,
    "leafNamesSha256": "f4029dfbfc54ea93a5da39c3edea863dbc26a8656a2898e8bfae0d2cf818440e"
  },
  "tests/import-phase-5-edits.test.ts": {
    "leaves": 7,
    "leafNamesSha256": "0d82e25df8a5e4173612dab0a0ed0f1beb39c9fbf84971e40a9b178457676c88"
  },
  "tests/trade-create-action.test.ts": {
    "leaves": 4,
    "leafNamesSha256": "72bb45c200956539a3791d7f34fcf5e4386e26cdace21f1e02f29b4d874e658a"
  },
  "tests/trade-draft.test.ts": {
    "leaves": 17,
    "leafNamesSha256": "f29077e5f3f53a2445da94c0c97c4c9b145efd708fd29aeef2e7a6cd4444f094"
  },
  "tests/trade-entry.test.ts": {
    "leaves": 58,
    "leafNamesSha256": "dd3bd6cb466d369b62ba116f5f5375bdc66cf056a700701b050b5c55fe0f5d44"
  },
  "tests/trade-list-actions.test.ts": {
    "leaves": 28,
    "leafNamesSha256": "120eb04eea66999749843b637f15c410c4a6dc9d444e9a79242186114bc38d3d"
  },
  "tests/trade-playbook-ux.test.ts": {
    "leaves": 34,
    "leafNamesSha256": "26e76595a9176857e9e09186635ad5626ddf54414d64a2a9f878f0fa0b67a5a0"
  },
  "tests/trade-review-ux.test.ts": {
    "leaves": 33,
    "leafNamesSha256": "d262ebb9b153a24b2d9c199c30c820ffb2d14aa52d9dbbc3231d1c8c569fc231"
  },
  "tests/trades-checkpoint-successor.test.ts": {
    "leaves": 6,
    "leafNamesSha256": "1ca553ceeb4365ee18585690fdc0547864fc720ca6d9a3ab7d74baa598c0cbc5"
  },
  "tests/trades-ux.test.ts": {
    "leaves": 55,
    "leafNamesSha256": "e51725b2f91747642905d454e183c567ae1f20781e988514a3c45c83275e9cb0"
  }
};
export const PHASE1_LEAF_EVIDENCE_SHA256="cb45c3a030a22eca6b268c0d09c714a47192fe8619891b5ba16cd9ed8efba74f";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export function combinedPhase1Metadata(bundle:Phase1Bundle):SourceMetadata[]{return [...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
export function phase1TreeDigest(files:SourceMetadata[]):string{return sha256(files.map(file=>`${file.path}\t${file.mode}\t${file.sha256}\n`).join(""));}
export function validatePhase1Bundle(bundle:Phase1Bundle):void{
  assert.equal(bundle.version,1);assert.equal(bundle.profile,"PHASE1_CURRENT_SOURCE_HISTORY");assert.equal(bundle.fileCount,2075);assert.equal(bundle.files.length,866);assert.equal(bundle.externalImmutableFiles.length,1209);
  assert.equal(bundle.sourceBaselineSha256,PHASE1_PIN.baselineSha256);assert.deepEqual(bundle.immutableRootBindings,ROOT_BINDINGS);
  assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PHASE1_PIN.externalMetadataSha256,"closed immutable external metadata");
  const combined=combinedPhase1Metadata(bundle);assert.equal(new Set(combined.map(file=>file.path)).size,2075);
  for(const file of combined){assert.ok(!file.path.startsWith("/")&&!file.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(file.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["100644","100755"].includes(file.mode));assert.ok(Number.isSafeInteger(file.bytes)&&file.bytes>=0);assert.match(file.sha256,/^[a-f0-9]{64}$/);}
  for(const file of bundle.externalImmutableFiles)assert.ok(file.path.startsWith(".agent/importer/")||file.path.startsWith(".agent/trades-checkpoint-successor/"));
  for(const file of bundle.files){assert.ok(!file.path.startsWith(".agent/importer/")&&!file.path.startsWith(".agent/trades-checkpoint-successor/"));const bytes=Buffer.from(file.contentBase64,"base64");assert.equal(bytes.length,file.bytes);assert.equal(sha256(bytes),file.sha256);}
  assert.equal(bundle.canonicalTreeSha256,PHASE1_PIN.treeSha256);assert.equal(phase1TreeDigest(combined),PHASE1_PIN.treeSha256);
  for(const [path,hash]of Object.entries(ROOT_BINDINGS))assert.equal(combined.find(file=>file.path===path)?.sha256,hash);
}
let cached:Phase1Bundle|undefined;
export function readPhase1Bundle():Phase1Bundle{if(!cached){const bytes=readFileSync(resolve(root,PHASE1_PIN.package));assert.equal(sha256(bytes),PHASE1_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString("utf8")) as Phase1Bundle;}validatePhase1Bundle(cached);
  const baselineBytes=readFileSync(resolve(root,".agent/coach-journal-successor/history/"+PHASE1_PIN.baselineSha256+".json"));assert.equal(sha256(baselineBytes),PHASE1_PIN.baselineSha256);
  const baseline=JSON.parse(baselineBytes.toString()) as {records:{path:string;mode:string;bytes:number;sha256:string}[]};
  const metadata=baseline.records.map(file=>({...file,mode:(Number.parseInt(file.mode.slice(2),8)&0o111)?"100755":"100644"})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.deepEqual(metadata,combinedPhase1Metadata(cached),"independently captured full phase1 source baseline");return cached;}
function readExactFile(directory:string,file:SourceMetadata):Buffer{const path=resolve(directory,file.path),stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),file.path);assert.equal((stat.mode&0o111)?"100755":"100644",file.mode,file.path);const bytes=readFileSync(path);assert.equal(bytes.length,file.bytes,file.path);assert.equal(sha256(bytes),file.sha256,file.path);return bytes;}
export function materializePhase1Bundle(directory:string,bundle:Phase1Bundle):void{
  validatePhase1Bundle(bundle);
  for(const file of bundle.files){const path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,Buffer.from(file.contentBase64,"base64"));chmodSync(path,file.mode==="100755"?0o755:0o644);}
  for(const file of bundle.externalImmutableFiles){const bytes=readExactFile(root,file),path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);chmodSync(path,file.mode==="100755"?0o755:0o644);}
  verifyPhase1Tree(directory,bundle);
}
export function verifyPhase1Tree(directory:string,bundle:Phase1Bundle):void{
  const paths:string[]=[];
  function walk(relative:string){for(const name of readdirSync(resolve(directory,relative)).sort()){const path=relative?`${relative}/${name}`:name,stat=lstatSync(resolve(directory,path));if(path==="node_modules"){assert.ok(stat.isSymbolicLink());continue;}assert.ok(!stat.isSymbolicLink(),path);if(stat.isDirectory())walk(path);else{assert.ok(stat.isFile());paths.push(path);}}}
  walk("");const metadata=combinedPhase1Metadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const file of metadata)readExactFile(directory,file);
}
interface ReportEvent {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface Phase1Result {group:keyof typeof PHASE1_TEST_GROUPS;profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;leaves:string[];events:ReportEvent[]}
export function validatePhase1Result(result:Phase1Result,group:keyof typeof PHASE1_TEST_GROUPS,bundle:Phase1Bundle):void{
  assert.ok(Object.hasOwn(PHASE1_TEST_GROUPS,group));assert.equal(result.group,group);assert.equal(result.profile,"PHASE1_CURRENT_SOURCE_HISTORY");assert.equal(result.treeSha256,PHASE1_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);
  const files=PHASE1_TEST_GROUPS[group];assert.deepEqual(Object.keys(PHASE1_FILE_RESULT_PINS).sort(),[...files].sort(),"exact per-file original coverage pins");assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...files]);assert.deepEqual(result.sourceHashes,Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])));
  assert.ok(!result.events.some(event=>event.type==="test:fail"));for(const event of result.events){assert.ok(!event.data.skip);assert.ok(!event.data.todo);}
  const leaves=result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);assert.deepEqual(result.leaves,leaves);
  const namesByFile:Record<string,string[]>={};
  for(const event of result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite")) {
    assert.ok(event.data.file);const file=relative(result.restoredRoot,event.data.file);assert.ok((files as readonly string[]).includes(file),"exact original pass-event source location");(namesByFile[file]??=[]).push(event.data.name!);
  }
  assert.deepEqual(Object.keys(namesByFile).sort(),[...files].sort());
  for(const file of files){const expected=PHASE1_FILE_RESULT_PINS[file];assert.ok(expected);assert.equal(namesByFile[file].length,expected.leaves);assert.equal(sha256(JSON.stringify([...namesByFile[file]].sort())),expected.leafNamesSha256);
    const summary=result.events.find(event=>event.type==="test:summary"&&event.data.file&&relative(result.restoredRoot,event.data.file)===file);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,expected.leaves);assert.equal(summary.data.counts?.passed,expected.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
  }
  const pin=PHASE1_RESULT_PINS[group];assert.equal(leaves.length,pin.leaves);assert.equal(sha256(JSON.stringify([...leaves].sort())),pin.leafNamesSha256);
  const summary=result.events.filter(event=>event.type==="test:summary").at(-1);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,pin.leaves);assert.equal(summary.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
const runs=new Map<string,Promise<Phase1Result>>();
export async function runOriginalPhase1Guard(group:keyof typeof PHASE1_TEST_GROUPS):Promise<Phase1Result>{
  assert.ok(Object.hasOwn(PHASE1_TEST_GROUPS,group));const bundle=readPhase1Bundle();
  if(!runs.has(group))runs.set(group,(async()=>{const directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-authenticated-phase1-")));try{
    materializePhase1Bundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPhase1Tree(directory,bundle);
    assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);
    const files=PHASE1_TEST_GROUPS[group],argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...files];
    const executed=await new Promise<{exitCode:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_DISABLE_COLORS:"1",NODE_ENV:"test"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",chunk=>{stdout+=chunk;});child.stderr.on("data",chunk=>{stderr+=chunk;});child.on("error",reject);child.on("close",code=>done({exitCode:code??-1,stdout,stderr}));});
    assert.equal(executed.exitCode,0,`Original phase1 ${group}: ${executed.stderr}\n${executed.stdout}`);const events=executed.stdout.trim().split("\n").map(line=>JSON.parse(line) as ReportEvent);const leaves=events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);
    const result:Phase1Result={group,profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:executed.exitCode,leaves,events};validatePhase1Result(result,group,bundle);verifyPhase1Tree(directory,bundle);return result;
  }finally{rmSync(directory,{recursive:true,force:true});}})());const result=await runs.get(group)!;validatePhase1Result(result,group,bundle);return result;
}
