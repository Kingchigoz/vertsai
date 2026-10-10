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
export interface PreR4Bundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_R4_PIN={"package": ".agent/trades-r4-successor/history/pre-r4-sources.json.gz", "packageSha256": "8f733327a4d0b1321d1a2519f38dc4c8699c8d855f8d913768e9f2eace60adfb", "treeSha256": "49c901355be07ce165c8cc97a1493b9b69505d2dc15201858be10ad5e6fbee9a", "baselineSha256": "f5989be92547032975cd153f4625b058a8f54b1d684af1f51d88e6ff56a27b40", "externalMetadataSha256": "9c8ffdf8727e25d76d1562caa0f145bcacd40b472114fc943838d31b16cedf0a", "sourceMetadataSha256": "11f3139a9bc7bf7da5682ae781774b07fbe9dd66daa4600e674d31dbd6fbc461"} as const;
export const PRE_R4_TEST_GROUPS={TRADES_R4_PREDECESSOR_FULL:["tests/trade-overview-presentation-successor.test.ts"]} as const;
export const PRE_R4_RESULT_PINS={TRADES_R4_PREDECESSOR_FULL:{leaves:6,leafNamesSha256:"c9a5d044bc601555e48af7fab13cd2a7218f00638204b67d2af7500b71bf3886"}};
export const PRE_R4_FILE_RESULT_PINS:Record<string,{leaves:number;leafNamesSha256:string}>={"tests/trade-overview-presentation-successor.test.ts":{leaves:6,leafNamesSha256:"c9a5d044bc601555e48af7fab13cd2a7218f00638204b67d2af7500b71bf3886"}};
export const PRE_R4_LEAF_EVIDENCE_SHA256="f895d1aed4515278644cc46dce13fcd712ed77c1c4cb169480ebff8e51341453";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export function combinedPreR4Metadata(bundle:PreR4Bundle):SourceMetadata[]{return [...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
export function preR4TreeDigest(files:SourceMetadata[]):string{return sha256(files.map(file=>`${file.path}\t${file.mode}\t${file.sha256}\n`).join(""));}
export function validatePreR4Bundle(bundle:PreR4Bundle):void{
  assert.equal(bundle.version,1);assert.equal(bundle.profile,"PRE_TRADES_R4_SUCCESSOR_HISTORY");assert.equal(bundle.fileCount,2301);assert.equal(bundle.files.length,904);assert.equal(bundle.externalImmutableFiles.length,1397);
  assert.equal(sha256(JSON.stringify(bundle.files.map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})))),PRE_R4_PIN.sourceMetadataSha256,"closed literal source metadata");
  assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_R4_PIN.externalMetadataSha256,"closed immutable external metadata");
  const combined=combinedPreR4Metadata(bundle);assert.equal(new Set(combined.map(file=>file.path)).size,2301);
  for(const file of combined){assert.ok(!file.path.startsWith("/")&&!file.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(file.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["600","644","755"].includes(file.mode));assert.ok(Number.isSafeInteger(file.bytes)&&file.bytes>=0);assert.match(file.sha256,/^[a-f0-9]{64}$/);}
  for(const file of bundle.externalImmutableFiles)assert.ok(file.path.startsWith(".agent/importer/")||file.path.startsWith(".agent/trades-checkpoint-successor/")||file.path.startsWith(".agent/coach-journal-successor/")||file.path.startsWith(".agent/coach-named-journal-successor/")||file.path.startsWith(".agent/trade-form-reset-successor/")||file.path.startsWith(".agent/tradingview-external-link-successor/")||file.path.startsWith(".agent/trade-overview-presentation-successor/"));
  for(const file of bundle.files){assert.ok(!file.path.startsWith(".agent/importer/")&&!file.path.startsWith(".agent/trades-checkpoint-successor/")&&!file.path.startsWith(".agent/coach-journal-successor/")&&!file.path.startsWith(".agent/coach-named-journal-successor/")&&!file.path.startsWith(".agent/trade-form-reset-successor/")&&!file.path.startsWith(".agent/tradingview-external-link-successor/")&&!file.path.startsWith(".agent/trade-overview-presentation-successor/"));const bytes=Buffer.from(file.contentBase64,"base64");assert.equal(bytes.length,file.bytes);assert.equal(sha256(bytes),file.sha256);}
  assert.equal(bundle.canonicalTreeSha256,PRE_R4_PIN.treeSha256);assert.equal(preR4TreeDigest(combined),PRE_R4_PIN.treeSha256);
}
let cached:PreR4Bundle|undefined;
export function readPreR4Bundle():PreR4Bundle{if(!cached){const bytes=readFileSync(resolve(root,PRE_R4_PIN.package));assert.equal(sha256(bytes),PRE_R4_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString("utf8")) as PreR4Bundle;}validatePreR4Bundle(cached);
  const baselineBytes=readFileSync(resolve(root,".agent/trades-r4-successor/history/"+PRE_R4_PIN.baselineSha256+".json"));assert.equal(sha256(baselineBytes),PRE_R4_PIN.baselineSha256);
  const baseline=JSON.parse(baselineBytes.toString()) as {records:{path:string;mode:string;bytes:number;sha256:string}[]};
  const metadata=baseline.records.map(file=>({...file,mode:Number.parseInt(file.mode,8).toString(8)})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.deepEqual(metadata,combinedPreR4Metadata(cached),"independently captured full preR4 source baseline");return cached;}
function readExactFile(directory:string,file:SourceMetadata):Buffer{const path=resolve(directory,file.path),stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),file.path);assert.equal((stat.mode&0o777).toString(8),file.mode,file.path);const bytes=readFileSync(path);assert.equal(bytes.length,file.bytes,file.path);assert.equal(sha256(bytes),file.sha256,file.path);return bytes;}
export function materializePreR4Bundle(directory:string,bundle:PreR4Bundle):void{
  validatePreR4Bundle(bundle);
  for(const file of bundle.files){const path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,Buffer.from(file.contentBase64,"base64"));chmodSync(path,Number.parseInt(file.mode,8));}
  for(const file of bundle.externalImmutableFiles){const bytes=readExactFile(root,file),path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);chmodSync(path,Number.parseInt(file.mode,8));}
  verifyPreR4Tree(directory,bundle);
}
export function verifyPreR4Tree(directory:string,bundle:PreR4Bundle):void{
  const paths:string[]=[];
  function walk(relative:string){for(const name of readdirSync(resolve(directory,relative)).sort()){const path=relative?`${relative}/${name}`:name,stat=lstatSync(resolve(directory,path));if(path==="node_modules"){assert.ok(stat.isSymbolicLink());continue;}assert.ok(!stat.isSymbolicLink(),path);if(stat.isDirectory())walk(path);else{assert.ok(stat.isFile());paths.push(path);}}}
  walk("");const metadata=combinedPreR4Metadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const file of metadata)readExactFile(directory,file);
}
interface ReportEvent {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreR4Result {group:keyof typeof PRE_R4_TEST_GROUPS;profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;leaves:string[];events:ReportEvent[]}
export function validatePreR4Result(result:PreR4Result,group:keyof typeof PRE_R4_TEST_GROUPS,bundle:PreR4Bundle):void{
  assert.ok(Object.hasOwn(PRE_R4_TEST_GROUPS,group));assert.equal(result.group,group);assert.equal(result.profile,"PRE_TRADES_R4_SUCCESSOR_HISTORY");assert.equal(result.treeSha256,PRE_R4_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);
  const files=PRE_R4_TEST_GROUPS[group];assert.deepEqual(Object.keys(PRE_R4_FILE_RESULT_PINS).sort(),[...files].sort(),"exact per-file original coverage pins");assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...files]);assert.deepEqual(result.sourceHashes,Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])));
  assert.ok(!result.events.some(event=>event.type==="test:fail"));for(const event of result.events){assert.ok(!event.data.skip);assert.ok(!event.data.todo);}
  const leaves=result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);assert.deepEqual(result.leaves,leaves);
  const namesByFile:Record<string,string[]>={};
  for(const event of result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite")) {
    assert.ok(event.data.file);const file=relative(result.restoredRoot,event.data.file);assert.ok((files as readonly string[]).includes(file),"exact original pass-event source location");(namesByFile[file]??=[]).push(event.data.name!);
  }
  assert.deepEqual(Object.keys(namesByFile).sort(),[...files].sort());
  for(const file of files){const expected=PRE_R4_FILE_RESULT_PINS[file];assert.ok(expected);assert.equal(namesByFile[file].length,expected.leaves);assert.equal(sha256(JSON.stringify([...namesByFile[file]].sort())),expected.leafNamesSha256);
    const summary=result.events.find(event=>event.type==="test:summary"&&event.data.file&&relative(result.restoredRoot,event.data.file)===file);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,expected.leaves);assert.equal(summary.data.counts?.passed,expected.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
  }
  const pin=PRE_R4_RESULT_PINS[group];assert.equal(leaves.length,pin.leaves);assert.equal(sha256(JSON.stringify([...leaves].sort())),pin.leafNamesSha256);
  const summary=result.events.filter(event=>event.type==="test:summary").at(-1);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,pin.leaves);assert.equal(summary.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
const runs=new Map<string,Promise<PreR4Result>>();
export async function runOriginalPreR4Guard(group:keyof typeof PRE_R4_TEST_GROUPS="TRADES_R4_PREDECESSOR_FULL"):Promise<PreR4Result>{
  assert.ok(Object.hasOwn(PRE_R4_TEST_GROUPS,group));const bundle=readPreR4Bundle();
  if(!runs.has(group))runs.set(group,(async()=>{const directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-authenticated-preR4-")));try{
    materializePreR4Bundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreR4Tree(directory,bundle);
    assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);
    const files=PRE_R4_TEST_GROUPS[group],argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...files];
    const executed=await new Promise<{exitCode:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_DISABLE_COLORS:"1",NODE_ENV:"test"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",chunk=>{stdout+=chunk;});child.stderr.on("data",chunk=>{stderr+=chunk;});child.on("error",reject);child.on("close",code=>done({exitCode:code??-1,stdout,stderr}));});
    assert.equal(executed.exitCode,0,`Original preR4 ${group}: ${executed.stderr}\n${executed.stdout}`);const events=executed.stdout.trim().split("\n").map(line=>JSON.parse(line) as ReportEvent);const leaves=events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);
    const result:PreR4Result={group,profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:executed.exitCode,leaves,events};validatePreR4Result(result,group,bundle);verifyPreR4Tree(directory,bundle);return result;
  }finally{rmSync(directory,{recursive:true,force:true});}})());const result=await runs.get(group)!;validatePreR4Result(result,group,bundle);return result;
}

export const PRE_R4_CAPTURE_RESULT_SHA256="a4368a659f0c6f5b7c5526eb0abace50e44f0d02c4ef2e3ac6e46b8ca68f12bd";
export function readPreR4CaptureResult(): PreR4Result {
 const bytes=readFileSync(resolve(root,".agent/trades-r4-successor/history/"+PRE_R4_CAPTURE_RESULT_SHA256+".json"));assert.equal(sha256(bytes),PRE_R4_CAPTURE_RESULT_SHA256);
 const saved=JSON.parse(bytes.toString()) as {status:string;profile:string;root:string;treeSha256:string;files:string[];fileResultPins:Record<string,{sourceSha256:string}>;reporterSha256:string;argv:string[];exitCode:number;events:PreR4Result["events"];eventsSha256:string;beforeAfterExactSourceVerification:boolean;originalWholeFilesNoOverlayOrFilter:boolean};
 assert.equal(saved.status,"PASS");assert.equal(saved.beforeAfterExactSourceVerification,true);assert.equal(saved.originalWholeFilesNoOverlayOrFilter,true);assert.equal(saved.eventsSha256,"0199929eb898f8967cbd44e1141982c40f1306efbd568b4cde895729de3547bb");assert.deepEqual(saved.files,["tests/trade-overview-presentation-successor.test.ts"]);assert.equal(saved.argv[0],"node");
 const result:PreR4Result={group:"TRADES_R4_PREDECESSOR_FULL",profile:saved.profile,restoredRoot:saved.root,treeSha256:saved.treeSha256,sourceHashes:Object.fromEntries(saved.files.map(file=>[file,saved.fileResultPins[file].sourceSha256])),reporterSha256:saved.reporterSha256,argv:saved.argv.slice(1),exitCode:saved.exitCode,events:saved.events,leaves:saved.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!)};validatePreR4Result(result,result.group,readPreR4Bundle());return result;
}
