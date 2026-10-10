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
export interface PreR3Bundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_R3_PIN={"package": ".agent/trade-overview-presentation-successor/history/pre-r3-sources.json.gz", "packageSha256": "b352200646af59ae170fee6ed8b5d02fbaf31ff84bc20df6effda9a34b053969", "treeSha256": "824fd9dfaacd175605de0f251b17860d116dd060ae2445eecd68201f2632e69c", "baselineSha256": "e4e74f8fc16df6ebf11c74db9a9ca149124ac7e0d39079aee20f013bebf53312", "externalMetadataSha256": "9b09851fc38086b11b54a39eda50e31cbe7dbf8c88497214132c839baed34073", "sourceMetadataSha256": "bda6d13f85ef3bd5653d95e4e1638269412c8b138c62e9ae7f6590e5bb5811ed"} as const;
export const PRE_R3_TEST_GROUPS={TRADES_OVERVIEW_R3_PREDECESSOR_FULL:["tests/tradingview-external-link-successor.test.ts"]} as const;
export const PRE_R3_RESULT_PINS={TRADES_OVERVIEW_R3_PREDECESSOR_FULL:{leaves:6,leafNamesSha256:"c8a0c3974296ce20e3f68e5279ab0a2d80b217fb8b03f54682fb9f5c9e47b743"}};
export const PRE_R3_FILE_RESULT_PINS:Record<string,{leaves:number;leafNamesSha256:string}>={"tests/tradingview-external-link-successor.test.ts":{leaves:6,leafNamesSha256:"c8a0c3974296ce20e3f68e5279ab0a2d80b217fb8b03f54682fb9f5c9e47b743"}};
export const PRE_R3_LEAF_EVIDENCE_SHA256="fccbc7e9b1c9104d0f13b822d3f17471344bf7231730731be8a2a03ce4cfbe48";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export function combinedPreR3Metadata(bundle:PreR3Bundle):SourceMetadata[]{return [...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
export function preR3TreeDigest(files:SourceMetadata[]):string{return sha256(files.map(file=>`${file.path}\t${file.mode}\t${file.sha256}\n`).join(""));}
export function validatePreR3Bundle(bundle:PreR3Bundle):void{
  assert.equal(bundle.version,1);assert.equal(bundle.profile,"PRE_TRADES_OVERVIEW_R3_SUCCESSOR_HISTORY");assert.equal(bundle.fileCount,2284);assert.equal(bundle.files.length,898);assert.equal(bundle.externalImmutableFiles.length,1386);
  assert.equal(sha256(JSON.stringify(bundle.files.map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})))),PRE_R3_PIN.sourceMetadataSha256,"closed literal source metadata");
  assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_R3_PIN.externalMetadataSha256,"closed immutable external metadata");
  const combined=combinedPreR3Metadata(bundle);assert.equal(new Set(combined.map(file=>file.path)).size,2284);
  for(const file of combined){assert.ok(!file.path.startsWith("/")&&!file.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(file.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["600","644","755"].includes(file.mode));assert.ok(Number.isSafeInteger(file.bytes)&&file.bytes>=0);assert.match(file.sha256,/^[a-f0-9]{64}$/);}
  for(const file of bundle.externalImmutableFiles)assert.ok(file.path.startsWith(".agent/importer/")||file.path.startsWith(".agent/trades-checkpoint-successor/")||file.path.startsWith(".agent/coach-journal-successor/")||file.path.startsWith(".agent/coach-named-journal-successor/")||file.path.startsWith(".agent/trade-form-reset-successor/")||file.path.startsWith(".agent/tradingview-external-link-successor/"));
  for(const file of bundle.files){assert.ok(!file.path.startsWith(".agent/importer/")&&!file.path.startsWith(".agent/trades-checkpoint-successor/")&&!file.path.startsWith(".agent/coach-journal-successor/")&&!file.path.startsWith(".agent/coach-named-journal-successor/")&&!file.path.startsWith(".agent/trade-form-reset-successor/")&&!file.path.startsWith(".agent/tradingview-external-link-successor/"));const bytes=Buffer.from(file.contentBase64,"base64");assert.equal(bytes.length,file.bytes);assert.equal(sha256(bytes),file.sha256);}
  assert.equal(bundle.canonicalTreeSha256,PRE_R3_PIN.treeSha256);assert.equal(preR3TreeDigest(combined),PRE_R3_PIN.treeSha256);
}
let cached:PreR3Bundle|undefined;
export function readPreR3Bundle():PreR3Bundle{if(!cached){const bytes=readFileSync(resolve(root,PRE_R3_PIN.package));assert.equal(sha256(bytes),PRE_R3_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString("utf8")) as PreR3Bundle;}validatePreR3Bundle(cached);
  const baselineBytes=readFileSync(resolve(root,".agent/trade-overview-presentation-successor/history/"+PRE_R3_PIN.baselineSha256+".json"));assert.equal(sha256(baselineBytes),PRE_R3_PIN.baselineSha256);
  const baseline=JSON.parse(baselineBytes.toString()) as {records:{path:string;mode:string;bytes:number;sha256:string}[]};
  const metadata=baseline.records.map(file=>({...file,mode:Number.parseInt(file.mode,8).toString(8)})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.deepEqual(metadata,combinedPreR3Metadata(cached),"independently captured full preR3 source baseline");return cached;}
function readExactFile(directory:string,file:SourceMetadata):Buffer{const path=resolve(directory,file.path),stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),file.path);assert.equal((stat.mode&0o777).toString(8),file.mode,file.path);const bytes=readFileSync(path);assert.equal(bytes.length,file.bytes,file.path);assert.equal(sha256(bytes),file.sha256,file.path);return bytes;}
export function materializePreR3Bundle(directory:string,bundle:PreR3Bundle):void{
  validatePreR3Bundle(bundle);
  for(const file of bundle.files){const path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,Buffer.from(file.contentBase64,"base64"));chmodSync(path,Number.parseInt(file.mode,8));}
  for(const file of bundle.externalImmutableFiles){const bytes=readExactFile(root,file),path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);chmodSync(path,Number.parseInt(file.mode,8));}
  verifyPreR3Tree(directory,bundle);
}
export function verifyPreR3Tree(directory:string,bundle:PreR3Bundle):void{
  const paths:string[]=[];
  function walk(relative:string){for(const name of readdirSync(resolve(directory,relative)).sort()){const path=relative?`${relative}/${name}`:name,stat=lstatSync(resolve(directory,path));if(path==="node_modules"){assert.ok(stat.isSymbolicLink());continue;}assert.ok(!stat.isSymbolicLink(),path);if(stat.isDirectory())walk(path);else{assert.ok(stat.isFile());paths.push(path);}}}
  walk("");const metadata=combinedPreR3Metadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const file of metadata)readExactFile(directory,file);
}
interface ReportEvent {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreR3Result {group:keyof typeof PRE_R3_TEST_GROUPS;profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;leaves:string[];events:ReportEvent[]}
export function validatePreR3Result(result:PreR3Result,group:keyof typeof PRE_R3_TEST_GROUPS,bundle:PreR3Bundle):void{
  assert.ok(Object.hasOwn(PRE_R3_TEST_GROUPS,group));assert.equal(result.group,group);assert.equal(result.profile,"PRE_TRADES_OVERVIEW_R3_SUCCESSOR_HISTORY");assert.equal(result.treeSha256,PRE_R3_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);
  const files=PRE_R3_TEST_GROUPS[group];assert.deepEqual(Object.keys(PRE_R3_FILE_RESULT_PINS).sort(),[...files].sort(),"exact per-file original coverage pins");assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...files]);assert.deepEqual(result.sourceHashes,Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])));
  assert.ok(!result.events.some(event=>event.type==="test:fail"));for(const event of result.events){assert.ok(!event.data.skip);assert.ok(!event.data.todo);}
  const leaves=result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);assert.deepEqual(result.leaves,leaves);
  const namesByFile:Record<string,string[]>={};
  for(const event of result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite")) {
    assert.ok(event.data.file);const file=relative(result.restoredRoot,event.data.file);assert.ok((files as readonly string[]).includes(file),"exact original pass-event source location");(namesByFile[file]??=[]).push(event.data.name!);
  }
  assert.deepEqual(Object.keys(namesByFile).sort(),[...files].sort());
  for(const file of files){const expected=PRE_R3_FILE_RESULT_PINS[file];assert.ok(expected);assert.equal(namesByFile[file].length,expected.leaves);assert.equal(sha256(JSON.stringify([...namesByFile[file]].sort())),expected.leafNamesSha256);
    const summary=result.events.find(event=>event.type==="test:summary"&&event.data.file&&relative(result.restoredRoot,event.data.file)===file);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,expected.leaves);assert.equal(summary.data.counts?.passed,expected.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
  }
  const pin=PRE_R3_RESULT_PINS[group];assert.equal(leaves.length,pin.leaves);assert.equal(sha256(JSON.stringify([...leaves].sort())),pin.leafNamesSha256);
  const summary=result.events.filter(event=>event.type==="test:summary").at(-1);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,pin.leaves);assert.equal(summary.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
const runs=new Map<string,Promise<PreR3Result>>();
export async function runOriginalPreR3Guard(group:keyof typeof PRE_R3_TEST_GROUPS="TRADES_OVERVIEW_R3_PREDECESSOR_FULL"):Promise<PreR3Result>{
  assert.ok(Object.hasOwn(PRE_R3_TEST_GROUPS,group));const bundle=readPreR3Bundle();
  if(!runs.has(group))runs.set(group,(async()=>{const directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-authenticated-preR3-")));try{
    materializePreR3Bundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreR3Tree(directory,bundle);
    assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);
    const files=PRE_R3_TEST_GROUPS[group],argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...files];
    const executed=await new Promise<{exitCode:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_DISABLE_COLORS:"1",NODE_ENV:"test"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",chunk=>{stdout+=chunk;});child.stderr.on("data",chunk=>{stderr+=chunk;});child.on("error",reject);child.on("close",code=>done({exitCode:code??-1,stdout,stderr}));});
    assert.equal(executed.exitCode,0,`Original preR3 ${group}: ${executed.stderr}\n${executed.stdout}`);const events=executed.stdout.trim().split("\n").map(line=>JSON.parse(line) as ReportEvent);const leaves=events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);
    const result:PreR3Result={group,profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:executed.exitCode,leaves,events};validatePreR3Result(result,group,bundle);verifyPreR3Tree(directory,bundle);return result;
  }finally{rmSync(directory,{recursive:true,force:true});}})());const result=await runs.get(group)!;validatePreR3Result(result,group,bundle);return result;
}

export const PRE_R3_CAPTURE_RESULT_SHA256="49b3b718b0ec6538c9f7e0e23573c0af909c695a4a2799863458f5a0c0e33e04";
export function readPreR3CaptureResult(): PreR3Result {
 const bytes=readFileSync(resolve(root,".agent/trade-overview-presentation-successor/history/"+PRE_R3_CAPTURE_RESULT_SHA256+".json"));assert.equal(sha256(bytes),PRE_R3_CAPTURE_RESULT_SHA256);
 const saved=JSON.parse(bytes.toString()) as {status:string;profile:string;root:string;treeSha256:string;files:string[];fileResultPins:Record<string,{sourceSha256:string}>;reporterSha256:string;argv:string[];exitCode:number;events:PreR3Result["events"];eventsSha256:string;beforeAfterExactSourceVerification:boolean;originalWholeFilesNoOverlayOrFilter:boolean};
 assert.equal(saved.status,"PASS");assert.equal(saved.beforeAfterExactSourceVerification,true);assert.equal(saved.originalWholeFilesNoOverlayOrFilter,true);assert.equal(saved.eventsSha256,"bf28755bed166593c18b8de18ddea5473fac993709c6838c0aa12549fa01a113");assert.deepEqual(saved.files,["tests/tradingview-external-link-successor.test.ts"]);assert.equal(saved.argv[0],"node");
 const result:PreR3Result={group:"TRADES_OVERVIEW_R3_PREDECESSOR_FULL",profile:saved.profile,restoredRoot:saved.root,treeSha256:saved.treeSha256,sourceHashes:Object.fromEntries(saved.files.map(file=>[file,saved.fileResultPins[file].sourceSha256])),reporterSha256:saved.reporterSha256,argv:saved.argv.slice(1),exitCode:saved.exitCode,events:saved.events,leaves:saved.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!)};validatePreR3Result(result,result.group,readPreR3Bundle());return result;
}
