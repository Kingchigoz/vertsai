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
export interface PreF04Bundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_F04_PIN={"package": ".agent/trades-f04-successor/history/pre-f04-sources.json.gz", "packageSha256": "1f9d1dbbbc33e85f979a1063d0a6a22a4709351128814cccd414c85f25688b96", "treeSha256": "a49202eeded13bd5b61b05f4357e80bc2851177ebbbc965ee8da9c0eb55b611d", "baselineSha256": "c407c19372b08ed4f906f70f2b07c1184e93e2664366e745058acf4474af5f22", "externalMetadataSha256": "2b0ca99c5aeee21bd365092358b3831d68acc9fb44512c2e910b77b1c0e5fc8d", "sourceMetadataSha256": "86250f5d2ec47620d4a51831a9cecc2d0fcb642894732680a242ef4ac37f4d49"} as const;
export const PRE_F04_TEST_GROUPS={TRADES_F04_PREDECESSOR_FULL:["tests/trades-r4-successor.test.ts"],TRADES_F04_CHECKPOINT_PREDECESSOR_FULL:["tests/trades-checkpoint-successor.test.ts"]} as const;
export const PRE_F04_RESULT_PINS={TRADES_F04_PREDECESSOR_FULL:{leaves:6,leafNamesSha256:"eb98e5aa286211e77209d2d7440b198f391ecdcd5a4819f40b47f1ecfda46778"},TRADES_F04_CHECKPOINT_PREDECESSOR_FULL:{leaves:6,leafNamesSha256:"1ca553ceeb4365ee18585690fdc0547864fc720ca6d9a3ab7d74baa598c0cbc5"}};
export const PRE_F04_FILE_RESULT_PINS:Record<string,{leaves:number;leafNamesSha256:string}>={"tests/trades-r4-successor.test.ts":{leaves:6,leafNamesSha256:"eb98e5aa286211e77209d2d7440b198f391ecdcd5a4819f40b47f1ecfda46778"},"tests/trades-checkpoint-successor.test.ts":{leaves:6,leafNamesSha256:"1ca553ceeb4365ee18585690fdc0547864fc720ca6d9a3ab7d74baa598c0cbc5"}};
export const PRE_F04_LEAF_EVIDENCE_SHA256="5527953eb51498fc7405b312ae3e327afd4a8b3c301a052cc1e5911ccebd398d";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export function combinedPreF04Metadata(bundle:PreF04Bundle):SourceMetadata[]{return [...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
export function preF04TreeDigest(files:SourceMetadata[]):string{return sha256(files.map(file=>`${file.path}\t${file.mode}\t${file.sha256}\n`).join(""));}
export function validatePreF04Bundle(bundle:PreF04Bundle):void{
  assert.equal(bundle.version,1);assert.equal(bundle.profile,"PRE_TRADES_F04_SUCCESSOR_HISTORY");assert.equal(bundle.fileCount,2422);assert.equal(bundle.files.length,912);assert.equal(bundle.externalImmutableFiles.length,1510);
  assert.equal(sha256(JSON.stringify(bundle.files.map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})))),PRE_F04_PIN.sourceMetadataSha256,"closed literal source metadata");
  assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_F04_PIN.externalMetadataSha256,"closed immutable external metadata");
  const combined=combinedPreF04Metadata(bundle);assert.equal(new Set(combined.map(file=>file.path)).size,2422);
  for(const file of combined){assert.ok(!file.path.startsWith("/")&&!file.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(file.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["600","644","755"].includes(file.mode));assert.ok(Number.isSafeInteger(file.bytes)&&file.bytes>=0);assert.match(file.sha256,/^[a-f0-9]{64}$/);}
  for(const file of bundle.externalImmutableFiles)assert.ok(file.path.startsWith(".agent/importer/")||file.path.startsWith(".agent/trades-checkpoint-successor/")||file.path.startsWith(".agent/coach-journal-successor/")||file.path.startsWith(".agent/coach-named-journal-successor/")||file.path.startsWith(".agent/trade-form-reset-successor/")||file.path.startsWith(".agent/tradingview-external-link-successor/")||file.path.startsWith(".agent/trade-overview-presentation-successor/")||file.path.startsWith(".agent/trades-r4-successor/"));
  for(const file of bundle.files){assert.ok(!file.path.startsWith(".agent/importer/")&&!file.path.startsWith(".agent/trades-checkpoint-successor/")&&!file.path.startsWith(".agent/coach-journal-successor/")&&!file.path.startsWith(".agent/coach-named-journal-successor/")&&!file.path.startsWith(".agent/trade-form-reset-successor/")&&!file.path.startsWith(".agent/tradingview-external-link-successor/")&&!file.path.startsWith(".agent/trade-overview-presentation-successor/")&&!file.path.startsWith(".agent/trades-r4-successor/"));const bytes=Buffer.from(file.contentBase64,"base64");assert.equal(bytes.length,file.bytes);assert.equal(sha256(bytes),file.sha256);}
  assert.equal(bundle.canonicalTreeSha256,PRE_F04_PIN.treeSha256);assert.equal(preF04TreeDigest(combined),PRE_F04_PIN.treeSha256);
}
let cached:PreF04Bundle|undefined;
export function readPreF04Bundle():PreF04Bundle{if(!cached){const bytes=readFileSync(resolve(root,PRE_F04_PIN.package));assert.equal(sha256(bytes),PRE_F04_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString("utf8")) as PreF04Bundle;}validatePreF04Bundle(cached);
  const baselineBytes=readFileSync(resolve(root,".agent/trades-f04-successor/history/"+PRE_F04_PIN.baselineSha256+".json"));assert.equal(sha256(baselineBytes),PRE_F04_PIN.baselineSha256);
  const baseline=JSON.parse(baselineBytes.toString()) as {records:{path:string;mode:string;bytes:number;sha256:string}[]};
  const metadata=baseline.records.map(file=>({...file,mode:Number.parseInt(file.mode,8).toString(8)})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.deepEqual(metadata,combinedPreF04Metadata(cached),"independently captured full preF04 source baseline");return cached;}
function readExactFile(directory:string,file:SourceMetadata):Buffer{const path=resolve(directory,file.path),stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),file.path);assert.equal((stat.mode&0o777).toString(8),file.mode,file.path);const bytes=readFileSync(path);assert.equal(bytes.length,file.bytes,file.path);assert.equal(sha256(bytes),file.sha256,file.path);return bytes;}
export function materializePreF04Bundle(directory:string,bundle:PreF04Bundle):void{
  validatePreF04Bundle(bundle);
  for(const file of bundle.files){const path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,Buffer.from(file.contentBase64,"base64"));chmodSync(path,Number.parseInt(file.mode,8));}
  for(const file of bundle.externalImmutableFiles){const bytes=readExactFile(root,file),path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);chmodSync(path,Number.parseInt(file.mode,8));}
  verifyPreF04Tree(directory,bundle);
}
export function verifyPreF04Tree(directory:string,bundle:PreF04Bundle):void{
  const paths:string[]=[];
  function walk(relative:string){for(const name of readdirSync(resolve(directory,relative)).sort()){const path=relative?`${relative}/${name}`:name,stat=lstatSync(resolve(directory,path));if(path==="node_modules"){assert.ok(stat.isSymbolicLink());continue;}assert.ok(!stat.isSymbolicLink(),path);if(stat.isDirectory())walk(path);else{assert.ok(stat.isFile());paths.push(path);}}}
  walk("");const metadata=combinedPreF04Metadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const file of metadata)readExactFile(directory,file);
}
interface ReportEvent {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreF04Result {group:keyof typeof PRE_F04_TEST_GROUPS;profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;leaves:string[];events:ReportEvent[]}
export function validatePreF04Result(result:PreF04Result,group:keyof typeof PRE_F04_TEST_GROUPS,bundle:PreF04Bundle):void{
  assert.ok(Object.hasOwn(PRE_F04_TEST_GROUPS,group));assert.equal(result.group,group);assert.equal(result.profile,"PRE_TRADES_F04_SUCCESSOR_HISTORY");assert.equal(result.treeSha256,PRE_F04_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);
  const files=PRE_F04_TEST_GROUPS[group];assert.deepEqual(Object.keys(PRE_F04_FILE_RESULT_PINS).sort(),Object.values(PRE_F04_TEST_GROUPS).flat().sort(),"closed per-file original coverage pins");assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...files]);assert.deepEqual(result.sourceHashes,Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])));
  assert.ok(!result.events.some(event=>event.type==="test:fail"));for(const event of result.events){assert.ok(!event.data.skip);assert.ok(!event.data.todo);}
  const leaves=result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);assert.deepEqual(result.leaves,leaves);
  const namesByFile:Record<string,string[]>={};
  for(const event of result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite")) {
    assert.ok(event.data.file);const file=relative(result.restoredRoot,event.data.file);assert.ok((files as readonly string[]).includes(file),"exact original pass-event source location");(namesByFile[file]??=[]).push(event.data.name!);
  }
  assert.deepEqual(Object.keys(namesByFile).sort(),[...files].sort());
  for(const file of files){const expected=PRE_F04_FILE_RESULT_PINS[file];assert.ok(expected);assert.equal(namesByFile[file].length,expected.leaves);assert.equal(sha256(JSON.stringify([...namesByFile[file]].sort())),expected.leafNamesSha256);
    const summary=result.events.find(event=>event.type==="test:summary"&&event.data.file&&relative(result.restoredRoot,event.data.file)===file);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,expected.leaves);assert.equal(summary.data.counts?.passed,expected.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
  }
  const pin=PRE_F04_RESULT_PINS[group];assert.equal(leaves.length,pin.leaves);assert.equal(sha256(JSON.stringify([...leaves].sort())),pin.leafNamesSha256);
  const summary=result.events.filter(event=>event.type==="test:summary").at(-1);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,pin.leaves);assert.equal(summary.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
const runs=new Map<string,Promise<PreF04Result>>();
export async function runOriginalPreF04Guard(group:keyof typeof PRE_F04_TEST_GROUPS="TRADES_F04_PREDECESSOR_FULL"):Promise<PreF04Result>{
  assert.ok(Object.hasOwn(PRE_F04_TEST_GROUPS,group));const bundle=readPreF04Bundle();
  if(!runs.has(group))runs.set(group,(async()=>{const directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-authenticated-preF04-")));try{
    materializePreF04Bundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreF04Tree(directory,bundle);
    assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);
    const files=PRE_F04_TEST_GROUPS[group],argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...files];
    const executed=await new Promise<{exitCode:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_DISABLE_COLORS:"1",NODE_ENV:"test"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",chunk=>{stdout+=chunk;});child.stderr.on("data",chunk=>{stderr+=chunk;});child.on("error",reject);child.on("close",code=>done({exitCode:code??-1,stdout,stderr}));});
    assert.equal(executed.exitCode,0,`Original preF04 ${group}: ${executed.stderr}\n${executed.stdout}`);const events=executed.stdout.trim().split("\n").map(line=>JSON.parse(line) as ReportEvent);const leaves=events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);
    const result:PreF04Result={group,profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:executed.exitCode,leaves,events};validatePreF04Result(result,group,bundle);verifyPreF04Tree(directory,bundle);return result;
  }finally{rmSync(directory,{recursive:true,force:true});}})());const result=await runs.get(group)!;validatePreF04Result(result,group,bundle);return result;
}

export const PRE_F04_CAPTURE_RESULT_SHA256="138fa1314c69cc2464687c27b677daa128f7751f99c25e4530d3bb41f273c6e7";
export const PRE_F04_CHECKPOINT_LEAF_EVIDENCE_SHA256="87c23cf3f499abfc13e93256befc2aba849bc07a15c229698efcd7c663c3a489";
const CAPTURE_PINS={
 TRADES_F04_PREDECESSOR_FULL:{sha256:PRE_F04_CAPTURE_RESULT_SHA256,eventsSha256:"a6896c98ddd15ee9f20bc6cc0de63e22b7fc4db221860d2c6c9133dbdb5cf2ea"},
 TRADES_F04_CHECKPOINT_PREDECESSOR_FULL:{sha256:"255f9851745e81a5dcc0c48236d7d76ad30bf4a35a67dd239bb43564e8344875",eventsSha256:"004c66fc6598b76c9a5f84371bdc5835d69b5efd5b2a5ddb21b62e200a629ef1"},
} as const;
export function readPreF04CaptureResult(group:keyof typeof PRE_F04_TEST_GROUPS="TRADES_F04_PREDECESSOR_FULL"): PreF04Result {
 assert.ok(Object.hasOwn(CAPTURE_PINS,group));const pin=CAPTURE_PINS[group];
 const bytes=readFileSync(resolve(root,".agent/trades-f04-successor/history/"+pin.sha256+".json"));assert.equal(sha256(bytes),pin.sha256);
 const saved=JSON.parse(bytes.toString()) as {status:string;profile:string;root:string;treeSha256:string;files:string[];fileResultPins:Record<string,{sourceSha256:string}>;reporterSha256:string;argv:string[];exitCode:number;events:PreF04Result["events"];eventsSha256:string;beforeAfterExactSourceVerification:boolean;originalWholeFilesNoOverlayOrFilter:boolean};
 assert.equal(saved.status,"PASS");assert.equal(saved.beforeAfterExactSourceVerification,true);assert.equal(saved.originalWholeFilesNoOverlayOrFilter,true);assert.equal(saved.eventsSha256,pin.eventsSha256);assert.deepEqual(saved.files,PRE_F04_TEST_GROUPS[group]);assert.equal(saved.argv[0],"node");
 const result:PreF04Result={group,profile:saved.profile,restoredRoot:saved.root,treeSha256:saved.treeSha256,sourceHashes:Object.fromEntries(saved.files.map(file=>[file,saved.fileResultPins[file].sourceSha256])),reporterSha256:saved.reporterSha256,argv:saved.argv.slice(1),exitCode:saved.exitCode,events:saved.events,leaves:saved.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!)};validatePreF04Result(result,result.group,readPreF04Bundle());return result;
}
