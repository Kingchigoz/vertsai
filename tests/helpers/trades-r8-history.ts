import assert from "node:assert/strict";
import {checkpointArtifactPath,readCheckpointArchive} from "./checkpoint-archive.ts";
import {spawn} from "node:child_process";
import {chmodSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {dirname,resolve,relative} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {gunzipSync} from "node:zlib";
import {sha256} from "./trades-checkpoint-history.ts";
const root=fileURLToPath(new URL("../..",import.meta.url));
export interface SourceMetadata {path:string;mode:string;bytes:number;sha256:string}
export interface PreR8Bundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_R8_PIN={
  "package": ".agent/trades-r8-successor/history/pre-r8-sources.json.gz",
  "packageSha256": "1824e14508519e482bb169642e4fc9a64e92fd7304badd7a5e057ae59716eaf6",
  "treeSha256": "83a87c1b886d583a17f991462a43988136ea63e9c9b99c41735388547d4b395b",
  "sourceMetadataSha256": "b3610f44060ea06d38fcbed901e871b858d6c7aa50e164935348209f0ffedbb7",
  "externalMetadataSha256": "9d2376b86d7ba168eb53a7dfabb59b8d25092a9366dae51a9567696946560092",
  "baselineSha256": "d5c33b300e5eca49a0655ca753226aa84fd75f6cc8550fa3b08868ae8d2b57ab"
} as const;
export const PRE_R8_FILES=["tests/trades-f08-successor.test.ts","tests/trades-navigation.test.ts","tests/trade-overview-presentation-successor.test.ts"] as const;
export const PRE_R8_FILE_PINS:Record<string,{sourceSha256:string;leaves:number;leafNamesSha256:string}>={
  "tests/trades-f08-successor.test.ts": {
    "sourceSha256": "b216bf34c99e675bb873b9cf0fa1681e87e8e779733a384270cb5d609241348e",
    "leaves": 6,
    "leafNamesSha256": "5d36133c72d2c4bfd247355c1cfa19284a17d3707c1cfc7054c16bbebad816a7"
  },
  "tests/trades-navigation.test.ts": {
    "sourceSha256": "3757f6a7a8ca097e12e02f7c59518b0af70d9ab1750e401e29c51edf18d3a4c5",
    "leaves": 9,
    "leafNamesSha256": "fa3ffdfee5dc99985e1be8aeac9bde59f4141991ab0beb0c0f68638fb4090db3"
  },
  "tests/trade-overview-presentation-successor.test.ts": {
    "sourceSha256": "33bed3a01571f2a16a6cfce117d5db3e363f46a7a0133d95c4c5edf664102bb5",
    "leaves": 6,
    "leafNamesSha256": "c9a5d044bc601555e48af7fab13cd2a7218f00638204b67d2af7500b71bf3886"
  }
};
export const PRE_R8_CAPTURE_SHA256="e15ca0de9bdd1d2631b3ac71cb45b5a678fd06dd8c78bfae0e690fd5045d5afc";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export const combinedPreR8Metadata=(bundle:PreR8Bundle):SourceMetadata[]=>[...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const tree=(files:SourceMetadata[])=>sha256(files.map(f=>`${f.path}\t${f.mode}\t${f.sha256}\n`).join(""));
export function validatePreR8Bundle(bundle:PreR8Bundle):void {
 assert.equal(bundle.version,1);assert.equal(bundle.profile,"PRE_TRADES_R8_SUCCESSOR_HISTORY");assert.equal(bundle.fileCount,2564);assert.equal(bundle.files.length,925);assert.equal(bundle.externalImmutableFiles.length,1639);
 assert.equal(sha256(JSON.stringify(bundle.files.map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})))),PRE_R8_PIN.sourceMetadataSha256);assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_R8_PIN.externalMetadataSha256);
 const all=combinedPreR8Metadata(bundle);assert.equal(new Set(all.map(f=>f.path)).size,2564);for(const f of all){assert.ok(!f.path.startsWith("/")&&!f.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(f.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["600","644","755"].includes(f.mode));assert.ok(Number.isSafeInteger(f.bytes)&&f.bytes>=0);assert.match(f.sha256,/^[a-f0-9]{64}$/);}
 for(const f of bundle.files){assert.ok(!f.path.startsWith(".agent/"));const b=Buffer.from(f.contentBase64,"base64");assert.equal(b.length,f.bytes);assert.equal(sha256(b),f.sha256);}for(const f of bundle.externalImmutableFiles)assert.ok(f.path.startsWith(".agent/"));assert.equal(bundle.canonicalTreeSha256,PRE_R8_PIN.treeSha256);assert.equal(tree(all),PRE_R8_PIN.treeSha256);
}
function exact(directory:string,f:SourceMetadata):Buffer {const p=directory===root?checkpointArtifactPath(directory,f.path):resolve(directory,f.path),s=lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink());assert.equal((s.mode&0o777).toString(8),f.mode,f.path);const b=readFileSync(p);assert.equal(b.length,f.bytes,f.path);assert.equal(sha256(b),f.sha256,f.path);return b;}
let cached:PreR8Bundle|undefined;
export function readPreR8Bundle():PreR8Bundle {if(!cached){const bytes=readCheckpointArchive(root,PRE_R8_PIN.package,PRE_R8_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString()) as PreR8Bundle;}validatePreR8Bundle(cached);const baseline=readFileSync(resolve(root,`.agent/trades-r8-successor/history/${PRE_R8_PIN.baselineSha256}.json`));assert.equal(sha256(baseline),PRE_R8_PIN.baselineSha256);assert.deepEqual((JSON.parse(baseline.toString()) as {records:SourceMetadata[]}).records.slice().sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),combinedPreR8Metadata(cached));return cached;}
export function verifyPreR8Tree(directory:string,bundle:PreR8Bundle):void {validatePreR8Bundle(bundle);const paths:string[]=[];function walk(rel:string){for(const name of readdirSync(resolve(directory,rel)).sort()){const p=rel?`${rel}/${name}`:name,s=lstatSync(resolve(directory,p));if(p==="node_modules"){assert.ok(s.isSymbolicLink());assert.equal(realpathSync(resolve(directory,p)),realpathSync(resolve(root,"node_modules")));continue;}assert.ok(!s.isSymbolicLink());if(s.isDirectory())walk(p);else{assert.ok(s.isFile());paths.push(p);}}}walk("");const metadata=combinedPreR8Metadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const f of metadata)exact(directory,f);}
export function materializePreR8Bundle(directory:string,bundle:PreR8Bundle):void {validatePreR8Bundle(bundle);for(const f of bundle.files){const p=resolve(directory,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,Buffer.from(f.contentBase64,"base64"));chmodSync(p,Number.parseInt(f.mode,8));}for(const f of bundle.externalImmutableFiles){const p=resolve(directory,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,exact(root,f));chmodSync(p,Number.parseInt(f.mode,8));}verifyPreR8Tree(directory,bundle);}
interface Event {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreR8Result {profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;events:Event[];leaves:string[]}
export function validatePreR8Result(result:PreR8Result,bundle:PreR8Bundle):void {
 validatePreR8Bundle(bundle);assert.equal(result.profile,bundle.profile);assert.equal(result.treeSha256,PRE_R8_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...PRE_R8_FILES]);assert.deepEqual(result.sourceHashes,Object.fromEntries(PRE_R8_FILES.map(f=>[f,PRE_R8_FILE_PINS[f].sourceSha256])));
 assert.ok(!result.events.some(e=>e.type==="test:fail"));for(const e of result.events){assert.ok(!e.data.skip);assert.ok(!e.data.todo);}const leaves=result.events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite");assert.deepEqual(result.leaves,leaves.map(e=>e.data.name!));assert.equal(leaves.length,21);
 for(const e of leaves){assert.ok(e.data.file);assert.ok((PRE_R8_FILES as readonly string[]).includes(relative(result.restoredRoot,e.data.file)));}
 for(const file of PRE_R8_FILES){const names=leaves.filter(e=>relative(result.restoredRoot,e.data.file!)===file).map(e=>e.data.name!);const pin=PRE_R8_FILE_PINS[file];assert.equal(names.length,pin.leaves);assert.equal(sha256(JSON.stringify(names.sort())),pin.leafNamesSha256);const s=result.events.find(e=>e.type==="test:summary"&&e.data.file&&relative(result.restoredRoot,e.data.file)===file);assert.ok(s);assert.equal(s.data.success,true);assert.equal(s.data.counts?.tests,pin.leaves);assert.equal(s.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(s.data.counts?.[key],0);}
 const summary=result.events.filter(e=>e.type==="test:summary").at(-1)!;assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,21);assert.equal(summary.data.counts?.passed,21);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
export function readPreR8CaptureResult():PreR8Result {const bytes=readFileSync(resolve(root,`.agent/trades-r8-successor/history/${PRE_R8_CAPTURE_SHA256}.json`));assert.equal(sha256(bytes),PRE_R8_CAPTURE_SHA256);const saved=JSON.parse(bytes.toString()) as {status:string;profile:string;root:string;treeSha256:string;fileResultPins:typeof PRE_R8_FILE_PINS;reporterSha256:string;files:string[];argv:string[];exitCode:number;events:Event[];eventsSha256:string;beforeAfterExactSourceVerification:boolean;originalWholeFilesNoOverlayOrFilter:boolean};assert.equal(saved.status,"PASS");assert.equal(saved.beforeAfterExactSourceVerification,true);assert.equal(saved.originalWholeFilesNoOverlayOrFilter,true);assert.deepEqual(saved.files,PRE_R8_FILES);assert.deepEqual(saved.fileResultPins,PRE_R8_FILE_PINS);assert.equal(saved.eventsSha256,"4629be36da53e5483a75aa72c0838a2097858159ec6af152ebaa1c1f5570ce77");assert.equal(sha256(JSON.stringify(saved.events)),saved.eventsSha256);assert.equal(saved.argv[0],"node");const result={profile:saved.profile,restoredRoot:saved.root,treeSha256:saved.treeSha256,sourceHashes:Object.fromEntries(PRE_R8_FILES.map(f=>[f,saved.fileResultPins[f].sourceSha256])),reporterSha256:saved.reporterSha256,argv:saved.argv.slice(1),exitCode:saved.exitCode,events:saved.events,leaves:saved.events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite").map(e=>e.data.name!)};validatePreR8Result(result,readPreR8Bundle());return result;}
let run:Promise<PreR8Result>|undefined;
export async function runOriginalPreR8Guard():Promise<PreR8Result> {if(!run)run=(async()=>{const bundle=readPreR8Bundle(),directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-preR8-replay-")));try{materializePreR8Bundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreR8Tree(directory,bundle);const argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...PRE_R8_FILES];assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);const result=await new Promise<{code:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_ENV:"test",NODE_DISABLE_COLORS:"1"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",b=>{stdout+=b;});child.stderr.on("data",b=>{stderr+=b;});child.on("error",reject);child.on("close",code=>done({code:code??-1,stdout,stderr}));});assert.equal(result.code,0,result.stderr+"\n"+result.stdout);const events=result.stdout.trim().split("\n").map(line=>JSON.parse(line) as Event),record={profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(PRE_R8_FILES.map(f=>[f,PRE_R8_FILE_PINS[f].sourceSha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:result.code,events,leaves:events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite").map(e=>e.data.name!)};validatePreR8Result(record,bundle);verifyPreR8Tree(directory,bundle);return record;}finally{rmSync(directory,{recursive:true,force:true});}})();const result=await run;validatePreR8Result(result,readPreR8Bundle());return result;}
