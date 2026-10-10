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
export interface PreF1Bundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_F1_PIN={"package": ".agent/tradingview-external-link-successor/history/pre-f1a-sources.json.gz", "packageSha256": "33514547156537e33fc4ecaaf43ebe3d3c0f9b43d343b4dfc1b96b615da63e7d", "treeSha256": "19413ac58812324c1c0e93eb9a0819b0b6f672d8b9e9a3914c3156a59429a729", "baselineSha256": "bec1fa5bf403a22ac099bd68252babd68115c2e01b8d0f92508e428616cdd131", "externalMetadataSha256": "6d7f42a4fda9f747df8f71810e4349178ce2d363fed2145a368de2e67ac04051", "sourceMetadataSha256": "25adc23e7a909c886a7e4028772df5a0a4ea69a9595f35fff283b6106fccbed8"} as const;
export const PRE_F1_TEST_GROUPS={TRADINGVIEW_EXTERNAL_LINK_PREDECESSOR_FULL:["tests/trade-form-reset-successor.test.ts"]} as const;
export const PRE_F1_RESULT_PINS={TRADINGVIEW_EXTERNAL_LINK_PREDECESSOR_FULL:{leaves:6,leafNamesSha256:"3f3b04a3582490f55110903bb67921a4fe25358dac5d21d4cbbd587479aa69a8"}};
export const PRE_F1_FILE_RESULT_PINS:Record<string,{leaves:number;leafNamesSha256:string}>={"tests/trade-form-reset-successor.test.ts":{leaves:6,leafNamesSha256:"3f3b04a3582490f55110903bb67921a4fe25358dac5d21d4cbbd587479aa69a8"}};
export const PRE_F1_LEAF_EVIDENCE_SHA256="fba1785210be06563576766a064842ad14c018552d1e9ca53896dcf86a08b406";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export function combinedPreF1Metadata(bundle:PreF1Bundle):SourceMetadata[]{return [...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
export function preF1TreeDigest(files:SourceMetadata[]):string{return sha256(files.map(file=>`${file.path}\t${file.mode}\t${file.sha256}\n`).join(""));}
export function validatePreF1Bundle(bundle:PreF1Bundle):void{
  assert.equal(bundle.version,1);assert.equal(bundle.profile,"PRE_TRADINGVIEW_EXTERNAL_LINK_SUCCESSOR_HISTORY");assert.equal(bundle.fileCount,2269);assert.equal(bundle.files.length,894);assert.equal(bundle.externalImmutableFiles.length,1375);
  assert.equal(sha256(JSON.stringify(bundle.files.map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})))),PRE_F1_PIN.sourceMetadataSha256,"closed literal source metadata");
  assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_F1_PIN.externalMetadataSha256,"closed immutable external metadata");
  const combined=combinedPreF1Metadata(bundle);assert.equal(new Set(combined.map(file=>file.path)).size,2269);
  for(const file of combined){assert.ok(!file.path.startsWith("/")&&!file.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(file.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["600","644","755"].includes(file.mode));assert.ok(Number.isSafeInteger(file.bytes)&&file.bytes>=0);assert.match(file.sha256,/^[a-f0-9]{64}$/);}
  for(const file of bundle.externalImmutableFiles)assert.ok(file.path.startsWith(".agent/importer/")||file.path.startsWith(".agent/trades-checkpoint-successor/")||file.path.startsWith(".agent/coach-journal-successor/")||file.path.startsWith(".agent/coach-named-journal-successor/")||file.path.startsWith(".agent/trade-form-reset-successor/"));
  for(const file of bundle.files){assert.ok(!file.path.startsWith(".agent/importer/")&&!file.path.startsWith(".agent/trades-checkpoint-successor/")&&!file.path.startsWith(".agent/coach-journal-successor/")&&!file.path.startsWith(".agent/coach-named-journal-successor/")&&!file.path.startsWith(".agent/trade-form-reset-successor/"));const bytes=Buffer.from(file.contentBase64,"base64");assert.equal(bytes.length,file.bytes);assert.equal(sha256(bytes),file.sha256);}
  assert.equal(bundle.canonicalTreeSha256,PRE_F1_PIN.treeSha256);assert.equal(preF1TreeDigest(combined),PRE_F1_PIN.treeSha256);
}
let cached:PreF1Bundle|undefined;
export function readPreF1Bundle():PreF1Bundle{if(!cached){const bytes=readFileSync(resolve(root,PRE_F1_PIN.package));assert.equal(sha256(bytes),PRE_F1_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString("utf8")) as PreF1Bundle;}validatePreF1Bundle(cached);
  const baselineBytes=readFileSync(resolve(root,".agent/tradingview-external-link-successor/history/"+PRE_F1_PIN.baselineSha256+".json"));assert.equal(sha256(baselineBytes),PRE_F1_PIN.baselineSha256);
  const baseline=JSON.parse(baselineBytes.toString()) as {records:{path:string;mode:string;bytes:number;sha256:string}[]};
  const metadata=baseline.records.map(file=>({...file,mode:Number.parseInt(file.mode,8).toString(8)})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.deepEqual(metadata,combinedPreF1Metadata(cached),"independently captured full preF1 source baseline");return cached;}
function readExactFile(directory:string,file:SourceMetadata):Buffer{const path=resolve(directory,file.path),stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),file.path);assert.equal((stat.mode&0o777).toString(8),file.mode,file.path);const bytes=readFileSync(path);assert.equal(bytes.length,file.bytes,file.path);assert.equal(sha256(bytes),file.sha256,file.path);return bytes;}
export function materializePreF1Bundle(directory:string,bundle:PreF1Bundle):void{
  validatePreF1Bundle(bundle);
  for(const file of bundle.files){const path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,Buffer.from(file.contentBase64,"base64"));chmodSync(path,Number.parseInt(file.mode,8));}
  for(const file of bundle.externalImmutableFiles){const bytes=readExactFile(root,file),path=resolve(directory,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);chmodSync(path,Number.parseInt(file.mode,8));}
  verifyPreF1Tree(directory,bundle);
}
export function verifyPreF1Tree(directory:string,bundle:PreF1Bundle):void{
  const paths:string[]=[];
  function walk(relative:string){for(const name of readdirSync(resolve(directory,relative)).sort()){const path=relative?`${relative}/${name}`:name,stat=lstatSync(resolve(directory,path));if(path==="node_modules"){assert.ok(stat.isSymbolicLink());continue;}assert.ok(!stat.isSymbolicLink(),path);if(stat.isDirectory())walk(path);else{assert.ok(stat.isFile());paths.push(path);}}}
  walk("");const metadata=combinedPreF1Metadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const file of metadata)readExactFile(directory,file);
}
interface ReportEvent {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreF1Result {group:keyof typeof PRE_F1_TEST_GROUPS;profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;leaves:string[];events:ReportEvent[]}
export function validatePreF1Result(result:PreF1Result,group:keyof typeof PRE_F1_TEST_GROUPS,bundle:PreF1Bundle):void{
  assert.ok(Object.hasOwn(PRE_F1_TEST_GROUPS,group));assert.equal(result.group,group);assert.equal(result.profile,"PRE_TRADINGVIEW_EXTERNAL_LINK_SUCCESSOR_HISTORY");assert.equal(result.treeSha256,PRE_F1_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);
  const files=PRE_F1_TEST_GROUPS[group];assert.deepEqual(Object.keys(PRE_F1_FILE_RESULT_PINS).sort(),[...files].sort(),"exact per-file original coverage pins");assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...files]);assert.deepEqual(result.sourceHashes,Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])));
  assert.ok(!result.events.some(event=>event.type==="test:fail"));for(const event of result.events){assert.ok(!event.data.skip);assert.ok(!event.data.todo);}
  const leaves=result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);assert.deepEqual(result.leaves,leaves);
  const namesByFile:Record<string,string[]>={};
  for(const event of result.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite")) {
    assert.ok(event.data.file);const file=relative(result.restoredRoot,event.data.file);assert.ok((files as readonly string[]).includes(file),"exact original pass-event source location");(namesByFile[file]??=[]).push(event.data.name!);
  }
  assert.deepEqual(Object.keys(namesByFile).sort(),[...files].sort());
  for(const file of files){const expected=PRE_F1_FILE_RESULT_PINS[file];assert.ok(expected);assert.equal(namesByFile[file].length,expected.leaves);assert.equal(sha256(JSON.stringify([...namesByFile[file]].sort())),expected.leafNamesSha256);
    const summary=result.events.find(event=>event.type==="test:summary"&&event.data.file&&relative(result.restoredRoot,event.data.file)===file);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,expected.leaves);assert.equal(summary.data.counts?.passed,expected.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
  }
  const pin=PRE_F1_RESULT_PINS[group];assert.equal(leaves.length,pin.leaves);assert.equal(sha256(JSON.stringify([...leaves].sort())),pin.leafNamesSha256);
  const summary=result.events.filter(event=>event.type==="test:summary").at(-1);assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,pin.leaves);assert.equal(summary.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
const runs=new Map<string,Promise<PreF1Result>>();
export async function runOriginalPreF1Guard(group:keyof typeof PRE_F1_TEST_GROUPS="TRADINGVIEW_EXTERNAL_LINK_PREDECESSOR_FULL"):Promise<PreF1Result>{
  assert.ok(Object.hasOwn(PRE_F1_TEST_GROUPS,group));const bundle=readPreF1Bundle();
  if(!runs.has(group))runs.set(group,(async()=>{const directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-authenticated-preF1-")));try{
    materializePreF1Bundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreF1Tree(directory,bundle);
    assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);
    const files=PRE_F1_TEST_GROUPS[group],argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...files];
    const executed=await new Promise<{exitCode:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_DISABLE_COLORS:"1",NODE_ENV:"test"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",chunk=>{stdout+=chunk;});child.stderr.on("data",chunk=>{stderr+=chunk;});child.on("error",reject);child.on("close",code=>done({exitCode:code??-1,stdout,stderr}));});
    assert.equal(executed.exitCode,0,`Original preF1 ${group}: ${executed.stderr}\n${executed.stdout}`);const events=executed.stdout.trim().split("\n").map(line=>JSON.parse(line) as ReportEvent);const leaves=events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!);
    const result:PreF1Result={group,profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(files.map(path=>[path,bundle.files.find(f=>f.path===path)!.sha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:executed.exitCode,leaves,events};validatePreF1Result(result,group,bundle);verifyPreF1Tree(directory,bundle);return result;
  }finally{rmSync(directory,{recursive:true,force:true});}})());const result=await runs.get(group)!;validatePreF1Result(result,group,bundle);return result;
}

export const PRE_F1_CAPTURE_RESULT_SHA256="a9c88ce13f27be9f7801d14763c953604ab6de9d26658adba67502292cdd4788";
export function readPreF1CaptureResult(): PreF1Result {
 const bytes=readFileSync(resolve(root,".agent/tradingview-external-link-successor/history/"+PRE_F1_CAPTURE_RESULT_SHA256+".json"));assert.equal(sha256(bytes),PRE_F1_CAPTURE_RESULT_SHA256);
 const saved=JSON.parse(bytes.toString()) as {status:string;profile:string;root:string;treeSha256:string;files:string[];fileResultPins:Record<string,{sourceSha256:string}>;reporterSha256:string;argv:string[];exitCode:number;events:PreF1Result["events"];eventsSha256:string;beforeAfterExactSourceVerification:boolean;originalWholeFilesNoOverlayOrFilter:boolean};
 assert.equal(saved.status,"PASS");assert.equal(saved.beforeAfterExactSourceVerification,true);assert.equal(saved.originalWholeFilesNoOverlayOrFilter,true);assert.equal(saved.eventsSha256,"d4c95a7864faf7eae4c021ec8c0d9931e2a7efa2b8ea8cfec3a6d087a894ef2a");assert.deepEqual(saved.files,["tests/trade-form-reset-successor.test.ts"]);assert.equal(saved.argv[0],"node");
 const result:PreF1Result={group:"TRADINGVIEW_EXTERNAL_LINK_PREDECESSOR_FULL",profile:saved.profile,restoredRoot:saved.root,treeSha256:saved.treeSha256,sourceHashes:Object.fromEntries(saved.files.map(file=>[file,saved.fileResultPins[file].sourceSha256])),reporterSha256:saved.reporterSha256,argv:saved.argv.slice(1),exitCode:saved.exitCode,events:saved.events,leaves:saved.events.filter(event=>event.type==="test:pass"&&event.data.details?.type!=="suite").map(event=>event.data.name!)};validatePreF1Result(result,result.group,readPreF1Bundle());return result;
}
