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
export interface PreN1aBundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;sourceBaselineSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_N1A_PIN={"package": ".agent/coach-named-journal-successor/history/pre-n1a-sources.json.gz", "packageSha256": "a0b291ca969acf85d5f003b64cbe7b4cf89f9808cf4cb8aa48a69d57b5a2ff42", "treeSha256": "7afbc4b930ddd8eb88a82cc3fe28cdd8d46e39f12845440d0a4e717d6fc581bf", "baselineSha256": "9a90bd4f1de9d68297dbb657bed7ac69400b4a44d8d72424ed3c5bbd80491026", "externalMetadataSha256": "eb59a67c725493b3480ba8b1cfdb1b8fd3ef71c96a8f957306dbc5644eabc8fc", "sourceMetadataSha256": "34461e7f817cbebff26b6804babcc4869ab9dacbcd04af5144a8e01ca2a99123"} as const;
const ROOT_BINDINGS={".agent/coach-journal-successor/AUTHORITY.json": "9cf6575557b6d09474bb61bb0bb8797fb2dec93fad15b6acc0d32f37113eb57a", "tests/fixtures/coach-journal-successor-hashes.json": "9cf6575557b6d09474bb61bb0bb8797fb2dec93fad15b6acc0d32f37113eb57a", "tests/helpers/coach-journal-successor.ts": "c2149ae81da138d941192a6fcf5f359275fe8ea9b22bb78b7d6a4b03b45c04db", "tests/helpers/coach-journal-history.ts": "3c1c71f1a380211179c474d2b20813ae2944434ea71fe9a969089196ea572819", ".agent/trades-checkpoint-successor/AUTHORITY.json": "269c7f3ec8d3d18a13ffc480b9fe104a0f500a1e49147626a45767cfb115950f", "tests/fixtures/trades-checkpoint-successor-hashes.json": "269c7f3ec8d3d18a13ffc480b9fe104a0f500a1e49147626a45767cfb115950f", "tests/helpers/trades-checkpoint-successor.ts": "2a19818c521d0e1821b40638fc4505ece9274d6b26d4fbbbcdd1323c7f518a07", "tests/helpers/trades-checkpoint-history.ts": "9cccd5e2500bfca42f120744e12f4abd3db7ad8e16af80484c4270ba546ca40d"};
export const PRE_N1A_TEST_GROUPS={NAMED_JOURNAL_PREDECESSOR_FULL:["tests/coach-account-scope.test.ts", "tests/coach-facts.test.ts", "tests/coach-evidence-contract.test.ts", "tests/coach-reply-pipeline.test.ts", "tests/coach-memory.test.ts", "tests/coach-journal-successor.test.ts"]} as const;
export const PRE_N1A_RESULT_PINS={NAMED_JOURNAL_PREDECESSOR_FULL:{"leaves": 170, "leafNamesSha256": "dbd42696f37b1cdb489806657e8f85fc7bd88256bc7c14d23a473ace60a866aa"}};
export const PRE_N1A_FILE_RESULT_PINS:Record<string,{leaves:number;leafNamesSha256:string}>={"tests/coach-account-scope.test.ts": {"leaves": 28, "leafNamesSha256": "8c6a2ba2a7519e81b10a6bdae26774d1b3259c9bddac06b5762c0a719cf3d085"}, "tests/coach-facts.test.ts": {"leaves": 15, "leafNamesSha256": "ae4d19f86e54132e3603313d05a3632af4a25d52ef78bbb53c9e9adf56d3782d"}, "tests/coach-evidence-contract.test.ts": {"leaves": 13, "leafNamesSha256": "94d346efbc0e8708c2f6d755190c25fe9688227ed4af47ccb1760ca84220a802"}, "tests/coach-reply-pipeline.test.ts": {"leaves": 48, "leafNamesSha256": "626ed18a0648ad4b8bd28de984955b8248ec0e4d6ff66c8cf1636fa3db627c22"}, "tests/coach-memory.test.ts": {"leaves": 61, "leafNamesSha256": "283d9c48dcb7e69bcea8a6283dbd5098d5752840dd4013e81afe3c41da1b0c54"}, "tests/coach-journal-successor.test.ts": {"leaves": 5, "leafNamesSha256": "61d1972243b0dfaa8d2f153c202c937fbcfa490a480bf03d7bdd4c1db416ee7c"}};
export const PRE_N1A_LEAF_EVIDENCE_SHA256="0bba6bee58f17abda1d5811f4f9f2660a10be68f27066fe519772ec18a8d5d67";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export function combinedPreN1aMetadata(bundle:PreN1aBundle):SourceMetadata[]{return [...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
export function preN1aTreeDigest(files:SourceMetadata[]):string{return sha256(files.map(file=>`${file.path}\t${file.mode}\t${file.sha256}\n`).join(""));}
export function validatePreN1aBundle(bundle:PreN1aBundle):void{
  assert.equal(bundle.version,1);assert.equal(bundle.profile,"COACH_JOURNAL_PRE_N1A_SOURCE_HISTORY");assert.equal(bundle.fileCount,2181);assert.equal(bundle.files.length,871);assert.equal(bundle.externalImmutableFiles.length,1310);
  assert.equal(bundle.sourceBaselineSha256,PRE_N1A_PIN.baselineSha256);
  assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_N1A_PIN.externalMetadataSha256,"closed immutable external metadata");
  const combined=combinedPreN1aMetadata(bundle);assert.equal(new Set(combined.map(file=>file.path)).size,2181);
  for(const file of combined){assert.ok(!file.path.startsWith("/")&&!file.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(file.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["100644","100755"].includes(file.mode));assert.ok(Number.isSafeInteger(file.bytes)&&file.bytes>=0);assert.match(file.sha256,/^[a-f0-9]{64}$/);}
  for(const file of bundle.externalImmutableFiles)assert.ok(file.path.startsWith(".agent/importer/")||file.path.startsWith(".agent/trades-checkpoint-successor/")||file.path.startsWith(".agent/coach-journal-successor/"));
  for(const file of bundle.files){assert.ok(!file.path.startsWith(".agent/importer/")&&!file.path.startsWith(".agent/trades-checkpoint-successor/")&&!file.path.startsWith(".agent/coach-journal-successor/"));const bytes=Buffer.from(file.contentBase64,"base64");assert.equal(bytes.length,file.bytes);assert.equal(sha256(bytes),file.sha256);}
  assert.equal(bundle.canonicalTreeSha256,PRE_N1A_PIN.treeSha256);assert.equal(preN1aTreeDigest(combined),PRE_N1A_PIN.treeSha256);
  for(const [path,hash]of Object.entries(ROOT_BINDINGS))assert.equal(combined.find(file=>file.path===path)?.sha256,hash);
}
let cached:PreN1aBundle|undefined;
export function readPreN1aBundle():PreN1aBundle{if(!cached){const bytes=readFileSync(resolve(root,PRE_N1A_PIN.package));assert.equal(sha256(bytes),PRE_N1A_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString("utf8")) as PreN1aBundle;}validatePreN1aBundle(cached);
  const baselineBytes=readFileSync(resolve(root,".agent/coach-named-journal-successor/history/"+PRE_N1A_PIN.baselineSha256+".json"));assert.equal(sha256(baselineBytes),PRE_N1A_PIN.baselineSha256);
  const baseline=JSON.parse(baselineBytes.toString()) as {records:{path:string;mode:string;bytes:number;sha256:string}[]};
  const metadata=baseline.records.map(file=>({...file,mode:(Number.parseInt(file.mode.slice(2),8)&0o111)?"100755":"100644"})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.deepEqual(metadata,combinedPreN1aMetadata(cached),"independently captured full preN1a source baseline");return cached;}
function readExactFile(directory:string,file:SourceMetadata):Buffer{const path=resolve(directory,file.path),stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),file.path);assert.equal((stat.mode&0o111)?"100755":"100644",file.mode,file.path);const bytes=readFileSync(path);assert.equal(bytes.length,file.bytes,file.path);assert.equal(sha256(bytes),file.sha256,file.path);return bytes;}
export function materializePreN1aBundle(directory:string,bundle:PreN1aBundle):void{
  validatePreN1aBundle(bundle);
  for(const file of bundle.files){const path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,Buffer.from(file.contentBase64,"base64"));chmodSync(path,file.mode==="100755"?0o755:0o644);}
  for(const file of bundle.externalImmutableFiles){const bytes=readExactFile(root,file),path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);chmodSync(path,file.mode==="100755"?0o755:0o644);}
  verifyPreN1aTree(directory,bundle);
}
export function verifyPreN1aTree(directory:string,bundle:PreN1aBundle):void{
  const paths:string[]=[];
  function walk(relative:string){for(const name of readdirSync(resolve(directory,relative)).sort()){const path=relative?`${relative}/${name}`:name,stat=lstatSync(resolve(directory,path));if(path==="node_modules"){assert.ok(stat.isSymbolicLink());continue;}assert.ok(!stat.isSymbolicLink(),path);if(stat.isDirectory())walk(path);else{assert.ok(stat.isFile());paths.push(path);}}}
  walk("");const metadata=combinedPreN1aMetadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const file of metadata)readExactFile(directory,file);
}
interface ReportEvent {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreN1aResult {group:keyof typeof PRE_N1A_TEST_GROUPS;profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;leaves:string[];events:ReportEvent[]}
export function validatePreN1aResult(result:PreN1aResult,group:keyof typeof PRE_N1A_TEST_GROUPS,bundle:PreN1aBundle):void{
  assert.ok(Object.hasOwn(PRE_N1A_TEST_GROUPS,group));assert.equal(result.group,group);assert.equal(result.profile,"COACH_JOURNAL_PRE_N1A_SOURCE_HISTORY");assert.equal(result.treeSha256,PRE_N1A_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);
  const files=PRE_N1A_TEST_GROUPS[group];assert.deepEqual(Object.keys(PRE_N1A_FILE_RESULT_PINS).sort(),[...files].sort(),"exact per-file original coverage pins");assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...files]);assert.deepEqual(result.sourceHashes,Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])));
  assert.ok(!result.events.some(event=>event.type==="test:fail"));for(const event of result.events){assert.ok(!event.data.skip);assert.ok(!event.data.todo);}
  const leaves=result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);assert.deepEqual(result.leaves,leaves);
  const namesByFile:Record<string,string[]>={};
  for(const event of result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite")) {
    assert.ok(event.data.file);const file=relative(result.restoredRoot,event.data.file);assert.ok((files as readonly string[]).includes(file),"exact original pass-event source location");(namesByFile[file]??=[]).push(event.data.name!);
  }
  assert.deepEqual(Object.keys(namesByFile).sort(),[...files].sort());
  for(const file of files){const expected=PRE_N1A_FILE_RESULT_PINS[file];assert.ok(expected);assert.equal(namesByFile[file].length,expected.leaves);assert.equal(sha256(JSON.stringify([...namesByFile[file]].sort())),expected.leafNamesSha256);
    const summary=result.events.find(event=>event.type==="test:summary"&&event.data.file&&relative(result.restoredRoot,event.data.file)===file);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,expected.leaves);assert.equal(summary.data.counts?.passed,expected.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
  }
  const pin=PRE_N1A_RESULT_PINS[group];assert.equal(leaves.length,pin.leaves);assert.equal(sha256(JSON.stringify([...leaves].sort())),pin.leafNamesSha256);
  const summary=result.events.filter(event=>event.type==="test:summary").at(-1);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,pin.leaves);assert.equal(summary.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
const runs=new Map<string,Promise<PreN1aResult>>();
export async function runOriginalPreN1aGuard(group:keyof typeof PRE_N1A_TEST_GROUPS):Promise<PreN1aResult>{
  assert.ok(Object.hasOwn(PRE_N1A_TEST_GROUPS,group));const bundle=readPreN1aBundle();
  if(!runs.has(group))runs.set(group,(async()=>{const directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-authenticated-preN1a-")));try{
    materializePreN1aBundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreN1aTree(directory,bundle);
    assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);
    const files=PRE_N1A_TEST_GROUPS[group],argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...files];
    const executed=await new Promise<{exitCode:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_DISABLE_COLORS:"1",NODE_ENV:"test"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",chunk=>{stdout+=chunk;});child.stderr.on("data",chunk=>{stderr+=chunk;});child.on("error",reject);child.on("close",code=>done({exitCode:code??-1,stdout,stderr}));});
    assert.equal(executed.exitCode,0,`Original preN1a ${group}: ${executed.stderr}\n${executed.stdout}`);const events=executed.stdout.trim().split("\n").map(line=>JSON.parse(line) as ReportEvent);const leaves=events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);
    const result:PreN1aResult={group,profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:executed.exitCode,leaves,events};validatePreN1aResult(result,group,bundle);verifyPreN1aTree(directory,bundle);return result;
  }finally{rmSync(directory,{recursive:true,force:true});}})());const result=await runs.get(group)!;validatePreN1aResult(result,group,bundle);return result;
}
