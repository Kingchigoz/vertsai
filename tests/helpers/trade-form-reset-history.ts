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
export interface PreResetBundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_RESET_PIN={"package": ".agent/trade-form-reset-successor/history/pre-reset-sources.json.gz", "packageSha256": "554fbad52e620c790581ecb7de7307edf8116476729624248755c0609e5d9399", "treeSha256": "c065f79c9bffa9e85a18e53d5a608040c5bebfde736b5366b54aec302e2499bd", "baselineSha256": "ba0b669efde44dc217588874aa247267705bdeedf4b28597408ce0fc4aad5bcf", "externalMetadataSha256": "eb1ef8a03192d558eb9c17607e5e0550bbe9b8bedd065da8886f9daf9aa91e49", "sourceMetadataSha256": "97577bd86f8d06d4a9d3c6cf8a569fe8ded7ae2c1d0ae49779d034cf272b237c"} as const;
export const PRE_RESET_TEST_GROUPS={TRADE_FORM_RESET_PREDECESSOR_FULL:["tests/coach-named-journal-successor.test.ts"]} as const;
export const PRE_RESET_RESULT_PINS={TRADE_FORM_RESET_PREDECESSOR_FULL:{leaves:5,leafNamesSha256:"bd1ceca8ccfabe4302886ea5dd0fc828b66ce993bb2a495e3c08a42425b41ea2"}};
export const PRE_RESET_FILE_RESULT_PINS:Record<string,{leaves:number;leafNamesSha256:string}>={"tests/coach-named-journal-successor.test.ts":{leaves:5,leafNamesSha256:"bd1ceca8ccfabe4302886ea5dd0fc828b66ce993bb2a495e3c08a42425b41ea2"}};
export const PRE_RESET_LEAF_EVIDENCE_SHA256="10c5058b9a23c6557d91d47845870948cec2cabc47ca2f5407a6a61f9ea45587";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export function combinedPreResetMetadata(bundle:PreResetBundle):SourceMetadata[]{return [...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
export function preResetTreeDigest(files:SourceMetadata[]):string{return sha256(files.map(file=>`${file.path}\t${file.mode}\t${file.sha256}\n`).join(""));}
export function validatePreResetBundle(bundle:PreResetBundle):void{
  assert.equal(bundle.version,1);assert.equal(bundle.profile,"PRE_TRADE_FORM_RESET_SUCCESSOR_HISTORY");assert.equal(bundle.fileCount,2221);assert.equal(bundle.files.length,878);assert.equal(bundle.externalImmutableFiles.length,1343);
  assert.equal(sha256(JSON.stringify(bundle.files.map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})))),PRE_RESET_PIN.sourceMetadataSha256,"closed literal source metadata");
  assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_RESET_PIN.externalMetadataSha256,"closed immutable external metadata");
  const combined=combinedPreResetMetadata(bundle);assert.equal(new Set(combined.map(file=>file.path)).size,2221);
  for(const file of combined){assert.ok(!file.path.startsWith("/")&&!file.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(file.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["600","644","755"].includes(file.mode));assert.ok(Number.isSafeInteger(file.bytes)&&file.bytes>=0);assert.match(file.sha256,/^[a-f0-9]{64}$/);}
  for(const file of bundle.externalImmutableFiles)assert.ok(file.path.startsWith(".agent/importer/")||file.path.startsWith(".agent/trades-checkpoint-successor/")||file.path.startsWith(".agent/coach-journal-successor/")||file.path.startsWith(".agent/coach-named-journal-successor/"));
  for(const file of bundle.files){assert.ok(!file.path.startsWith(".agent/importer/")&&!file.path.startsWith(".agent/trades-checkpoint-successor/")&&!file.path.startsWith(".agent/coach-journal-successor/")&&!file.path.startsWith(".agent/coach-named-journal-successor/"));const bytes=Buffer.from(file.contentBase64,"base64");assert.equal(bytes.length,file.bytes);assert.equal(sha256(bytes),file.sha256);}
  assert.equal(bundle.canonicalTreeSha256,PRE_RESET_PIN.treeSha256);assert.equal(preResetTreeDigest(combined),PRE_RESET_PIN.treeSha256);
}
let cached:PreResetBundle|undefined;
export function readPreResetBundle():PreResetBundle{if(!cached){const bytes=readFileSync(resolve(root,PRE_RESET_PIN.package));assert.equal(sha256(bytes),PRE_RESET_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString("utf8")) as PreResetBundle;}validatePreResetBundle(cached);
  const baselineBytes=readFileSync(resolve(root,".agent/trade-form-reset-successor/history/"+PRE_RESET_PIN.baselineSha256+".json"));assert.equal(sha256(baselineBytes),PRE_RESET_PIN.baselineSha256);
  const baseline=JSON.parse(baselineBytes.toString()) as {records:{path:string;mode:string;bytes:number;sha256:string}[]};
  const metadata=baseline.records.map(file=>({...file,mode:Number.parseInt(file.mode,8).toString(8)})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.deepEqual(metadata,combinedPreResetMetadata(cached),"independently captured full preReset source baseline");return cached;}
function readExactFile(directory:string,file:SourceMetadata):Buffer{const path=resolve(directory,file.path),stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),file.path);assert.equal((stat.mode&0o777).toString(8),file.mode,file.path);const bytes=readFileSync(path);assert.equal(bytes.length,file.bytes,file.path);assert.equal(sha256(bytes),file.sha256,file.path);return bytes;}
export function materializePreResetBundle(directory:string,bundle:PreResetBundle):void{
  validatePreResetBundle(bundle);
  for(const file of bundle.files){const path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,Buffer.from(file.contentBase64,"base64"));chmodSync(path,Number.parseInt(file.mode,8));}
  for(const file of bundle.externalImmutableFiles){const bytes=readExactFile(root,file),path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);chmodSync(path,Number.parseInt(file.mode,8));}
  verifyPreResetTree(directory,bundle);
}
export function verifyPreResetTree(directory:string,bundle:PreResetBundle):void{
  const paths:string[]=[];
  function walk(relative:string){for(const name of readdirSync(resolve(directory,relative)).sort()){const path=relative?`${relative}/${name}`:name,stat=lstatSync(resolve(directory,path));if(path==="node_modules"){assert.ok(stat.isSymbolicLink());continue;}assert.ok(!stat.isSymbolicLink(),path);if(stat.isDirectory())walk(path);else{assert.ok(stat.isFile());paths.push(path);}}}
  walk("");const metadata=combinedPreResetMetadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const file of metadata)readExactFile(directory,file);
}
interface ReportEvent {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreResetResult {group:keyof typeof PRE_RESET_TEST_GROUPS;profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;leaves:string[];events:ReportEvent[]}
export function validatePreResetResult(result:PreResetResult,group:keyof typeof PRE_RESET_TEST_GROUPS,bundle:PreResetBundle):void{
  assert.ok(Object.hasOwn(PRE_RESET_TEST_GROUPS,group));assert.equal(result.group,group);assert.equal(result.profile,"PRE_TRADE_FORM_RESET_SUCCESSOR_HISTORY");assert.equal(result.treeSha256,PRE_RESET_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);
  const files=PRE_RESET_TEST_GROUPS[group];assert.deepEqual(Object.keys(PRE_RESET_FILE_RESULT_PINS).sort(),[...files].sort(),"exact per-file original coverage pins");assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...files]);assert.deepEqual(result.sourceHashes,Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])));
  assert.ok(!result.events.some(event=>event.type==="test:fail"));for(const event of result.events){assert.ok(!event.data.skip);assert.ok(!event.data.todo);}
  const leaves=result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);assert.deepEqual(result.leaves,leaves);
  const namesByFile:Record<string,string[]>={};
  for(const event of result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite")) {
    assert.ok(event.data.file);const file=relative(result.restoredRoot,event.data.file);assert.ok((files as readonly string[]).includes(file),"exact original pass-event source location");(namesByFile[file]??=[]).push(event.data.name!);
  }
  assert.deepEqual(Object.keys(namesByFile).sort(),[...files].sort());
  for(const file of files){const expected=PRE_RESET_FILE_RESULT_PINS[file];assert.ok(expected);assert.equal(namesByFile[file].length,expected.leaves);assert.equal(sha256(JSON.stringify([...namesByFile[file]].sort())),expected.leafNamesSha256);
    const summary=result.events.find(event=>event.type==="test:summary"&&event.data.file&&relative(result.restoredRoot,event.data.file)===file);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,expected.leaves);assert.equal(summary.data.counts?.passed,expected.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
  }
  const pin=PRE_RESET_RESULT_PINS[group];assert.equal(leaves.length,pin.leaves);assert.equal(sha256(JSON.stringify([...leaves].sort())),pin.leafNamesSha256);
  const summary=result.events.filter(event=>event.type==="test:summary").at(-1);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,pin.leaves);assert.equal(summary.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
const runs=new Map<string,Promise<PreResetResult>>();
export async function runOriginalPreResetGuard(group:keyof typeof PRE_RESET_TEST_GROUPS="TRADE_FORM_RESET_PREDECESSOR_FULL"):Promise<PreResetResult>{
  assert.ok(Object.hasOwn(PRE_RESET_TEST_GROUPS,group));const bundle=readPreResetBundle();
  if(!runs.has(group))runs.set(group,(async()=>{const directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-authenticated-preReset-")));try{
    materializePreResetBundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreResetTree(directory,bundle);
    assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);
    const files=PRE_RESET_TEST_GROUPS[group],argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...files];
    const executed=await new Promise<{exitCode:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_DISABLE_COLORS:"1",NODE_ENV:"test"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",chunk=>{stdout+=chunk;});child.stderr.on("data",chunk=>{stderr+=chunk;});child.on("error",reject);child.on("close",code=>done({exitCode:code??-1,stdout,stderr}));});
    assert.equal(executed.exitCode,0,`Original preReset ${group}: ${executed.stderr}\n${executed.stdout}`);const events=executed.stdout.trim().split("\n").map(line=>JSON.parse(line) as ReportEvent);const leaves=events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);
    const result:PreResetResult={group,profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:executed.exitCode,leaves,events};validatePreResetResult(result,group,bundle);verifyPreResetTree(directory,bundle);return result;
  }finally{rmSync(directory,{recursive:true,force:true});}})());const result=await runs.get(group)!;validatePreResetResult(result,group,bundle);return result;
}
