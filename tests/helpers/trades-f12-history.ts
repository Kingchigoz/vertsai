import assert from "node:assert/strict";
import {checkpointArtifactPath,readCheckpointArchive} from "./checkpoint-archive.ts";
import {spawn} from "node:child_process";
import {chmodSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {dirname,resolve,relative} from "node:path";
import {fileURLToPath} from "node:url";
import {gunzipSync} from "node:zlib";
import {sha256} from "./trades-checkpoint-history.ts";
const root=fileURLToPath(new URL("../..",import.meta.url));
export interface SourceMetadata {path:string;mode:string;bytes:number;sha256:string}
export interface PreF12Bundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_F12_PIN={
  "package": ".agent/trades-f12-successor/history/df9bf5f5d8f81c93dcf5f1b8b6385b6b26435ec53d068339524a6561f49bca2d.json.gz",
  "packageSha256": "df9bf5f5d8f81c93dcf5f1b8b6385b6b26435ec53d068339524a6561f49bca2d",
  "treeSha256": "c9b5dd4d7f7f8e3cb6360cfff9b25d5a678a6cc69da026697b416049e8adc849",
  "sourceMetadataSha256": "ae56d0cad6a847f41c49980b8d06e3685e9afb10026ff205dbc7b9a94e4b3f05",
  "externalMetadataSha256": "41e92287f9df3e68a421af7dcf23ffeec9b1beb41530c77205b03a20f44094f2"
} as const;
export const PRE_F12_FILES=["tests/trades-r8-successor.test.ts","tests/trades-r8-display.test.ts","tests/execution-language.test.ts"] as const;
export const PRE_F12_FILE_PINS:Record<string,{sourceSha256:string;leaves:number;leafNamesSha256:string}>={
  "tests/trades-r8-successor.test.ts": {
    "sourceSha256": "751551e608df3baed49c9d3bf6342ced719b560ceeb1a42bc9f29a414821e7ed",
    "leaves": 6,
    "leafNamesSha256": "eb76186330444450d767f823b6b13b83d8eceb12b212bfab2c2f4ceb5e94b0ef"
  },
  "tests/trades-r8-display.test.ts": {
    "sourceSha256": "1f0a758dcc5592426a94688d4d292ed1f999c66c29991ffcdbd3aac9f39b313c",
    "leaves": 6,
    "leafNamesSha256": "8692cc5ee525602bb18c1ccaef1b566da5aa5687f77927184031595c09e0d849"
  },
  "tests/execution-language.test.ts": {
    "sourceSha256": "88ca65f5bb22efb558035cb2ce1d2b958e0146ee98fb48083fc8258fb89bd237",
    "leaves": 17,
    "leafNamesSha256": "b0dd4405a236cafbaf33e02da9bce64a694afb7afddb4260a2a64aeeba900dcd"
  }
};
export const PRE_F12_CAPTURE_SHA256="8817d59b4a508d52efcc4f4ed1f41096d7714c02030ae8e11f0b046b01f6deb3";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export const combinedPreF12Metadata=(bundle:PreF12Bundle):SourceMetadata[]=>[...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const tree=(files:SourceMetadata[])=>sha256([...files].sort((a,b)=>a.path.localeCompare(b.path,"en")).map(f=>`${f.path}\t${f.mode}\t${f.sha256}\n`).join(""));
export function validatePreF12Bundle(bundle:PreF12Bundle):void {
 assert.equal(bundle.version,1);assert.equal((bundle as PreF12Bundle & {head:string}).head,"148fa4e5bf8738b9b5e37b381c21428ebafd6f99");assert.equal(bundle.profile,"PRE_TRADES_F12_SUCCESSOR_HISTORY");assert.equal(bundle.fileCount,2609);assert.equal(bundle.files.length,931);assert.equal(bundle.externalImmutableFiles.length,1678);
 assert.equal(sha256(JSON.stringify(bundle.files.map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})))),PRE_F12_PIN.sourceMetadataSha256);assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_F12_PIN.externalMetadataSha256);
 const all=combinedPreF12Metadata(bundle);assert.equal(new Set(all.map(f=>f.path)).size,2609);for(const f of all){assert.ok(!f.path.startsWith("/")&&!f.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(f.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["600","644","755"].includes(f.mode));assert.ok(Number.isSafeInteger(f.bytes)&&f.bytes>=0);assert.match(f.sha256,/^[a-f0-9]{64}$/);}
 for(const f of bundle.files){assert.ok(!f.path.startsWith(".agent/"));const b=Buffer.from(f.contentBase64,"base64");assert.equal(b.length,f.bytes);assert.equal(sha256(b),f.sha256);}for(const f of bundle.externalImmutableFiles)assert.ok(f.path.startsWith(".agent/"));assert.equal(bundle.canonicalTreeSha256,PRE_F12_PIN.treeSha256);assert.equal(tree(all),PRE_F12_PIN.treeSha256);
}
function exact(directory:string,f:SourceMetadata):Buffer {const p=directory===root?checkpointArtifactPath(directory,f.path):resolve(directory,f.path),s=lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink());assert.equal((s.mode&0o777).toString(8),f.mode,f.path);const b=readFileSync(p);assert.equal(b.length,f.bytes,f.path);assert.equal(sha256(b),f.sha256,f.path);return b;}
let cached:PreF12Bundle|undefined;
export function readPreF12Bundle():PreF12Bundle {if(!cached){const bytes=readCheckpointArchive(root,PRE_F12_PIN.package,PRE_F12_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString()) as PreF12Bundle;}validatePreF12Bundle(cached);return cached;}
export function verifyPreF12Tree(directory:string,bundle:PreF12Bundle):void {validatePreF12Bundle(bundle);const paths:string[]=[];function walk(rel:string){for(const name of readdirSync(resolve(directory,rel)).sort()){const p=rel?`${rel}/${name}`:name,s=lstatSync(resolve(directory,p));if(p==="node_modules"){assert.ok(s.isSymbolicLink());assert.equal(realpathSync(resolve(directory,p)),realpathSync(resolve(root,"node_modules")));continue;}assert.ok(!s.isSymbolicLink());if(s.isDirectory())walk(p);else{assert.ok(s.isFile());paths.push(p);}}}walk("");const metadata=combinedPreF12Metadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const f of metadata)exact(directory,f);}
export function materializePreF12Bundle(directory:string,bundle:PreF12Bundle):void {validatePreF12Bundle(bundle);for(const f of bundle.files){const p=resolve(directory,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,Buffer.from(f.contentBase64,"base64"));chmodSync(p,Number.parseInt(f.mode,8));}for(const f of bundle.externalImmutableFiles){const p=resolve(directory,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,exact(root,f));chmodSync(p,Number.parseInt(f.mode,8));}verifyPreF12Tree(directory,bundle);}
interface Event {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreF12Result {profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;events:Event[];leaves:string[]}
export function validatePreF12Result(result:PreF12Result,bundle:PreF12Bundle):void {
 validatePreF12Bundle(bundle);assert.equal(result.profile,bundle.profile);assert.equal(result.treeSha256,PRE_F12_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...PRE_F12_FILES]);assert.deepEqual(result.sourceHashes,Object.fromEntries(PRE_F12_FILES.map(f=>[f,PRE_F12_FILE_PINS[f].sourceSha256])));
 assert.ok(!result.events.some(e=>e.type==="test:fail"));for(const e of result.events){assert.ok(!e.data.skip);assert.ok(!e.data.todo);}const leaves=result.events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite");assert.deepEqual(result.leaves,leaves.map(e=>e.data.name!));assert.equal(leaves.length,29);
 for(const e of leaves){assert.ok(e.data.file);assert.ok((PRE_F12_FILES as readonly string[]).includes(relative(result.restoredRoot,e.data.file)));}
 for(const file of PRE_F12_FILES){const names=leaves.filter(e=>relative(result.restoredRoot,e.data.file!)===file).map(e=>e.data.name!);const pin=PRE_F12_FILE_PINS[file];assert.equal(names.length,pin.leaves);assert.equal(sha256(JSON.stringify(names.sort())),pin.leafNamesSha256);const s=result.events.find(e=>e.type==="test:summary"&&e.data.file&&relative(result.restoredRoot,e.data.file)===file);assert.ok(s);assert.equal(s.data.success,true);assert.equal(s.data.counts?.tests,pin.leaves);assert.equal(s.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(s.data.counts?.[key],0);}
 const summary=result.events.filter(e=>e.type==="test:summary").at(-1)!;assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,29);assert.equal(summary.data.counts?.passed,29);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
export function readPreF12CaptureResult():PreF12Result {const bytes=readFileSync(resolve(root,`.agent/trades-f12-successor/history/${PRE_F12_CAPTURE_SHA256}.json`));assert.equal(sha256(bytes),PRE_F12_CAPTURE_SHA256);const saved=JSON.parse(bytes.toString()) as {status:string;profile:string;root:string;treeSha256:string;fileResultPins:typeof PRE_F12_FILE_PINS;reporterSha256:string;files:string[];argv:string[];exitCode:number;events:Event[];eventsSha256:string;beforeAfterExactSourceVerification:boolean;originalWholeFilesNoOverlayOrFilter:boolean};assert.equal(saved.status,"PASS");assert.equal(saved.beforeAfterExactSourceVerification,true);assert.equal(saved.originalWholeFilesNoOverlayOrFilter,true);assert.deepEqual(saved.files,PRE_F12_FILES);assert.deepEqual(saved.fileResultPins,PRE_F12_FILE_PINS);assert.equal(saved.eventsSha256,"e4367386e241a14fecaaa43f50bab3b34d7a595e8cd1538ebf7fed5dec24d815");assert.equal(sha256(JSON.stringify(saved.events)),saved.eventsSha256);assert.equal(saved.argv[0],"node");const result={profile:saved.profile,restoredRoot:saved.root,treeSha256:saved.treeSha256,sourceHashes:Object.fromEntries(PRE_F12_FILES.map(f=>[f,saved.fileResultPins[f].sourceSha256])),reporterSha256:saved.reporterSha256,argv:saved.argv.slice(1),exitCode:saved.exitCode,events:saved.events,leaves:saved.events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite").map(e=>e.data.name!)};validatePreF12Result(result,readPreF12Bundle());return result;}
let run:Promise<PreF12Result>|undefined;
export async function runOriginalPreF12Guard():Promise<PreF12Result> {if(!run)run=(async()=>{mkdirSync(resolve(root,".next/f12-verification"),{recursive:true});const bundle=readPreF12Bundle(),directory=realpathSync(mkdtempSync(resolve(root,".next/f12-verification/preF12-replay-")));try{materializePreF12Bundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreF12Tree(directory,bundle);const argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...PRE_F12_FILES];assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);const result=await new Promise<{code:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_ENV:"test",NODE_DISABLE_COLORS:"1"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",b=>{stdout+=b;});child.stderr.on("data",b=>{stderr+=b;});child.on("error",reject);child.on("close",code=>done({code:code??-1,stdout,stderr}));});assert.equal(result.code,0,result.stderr+"\n"+result.stdout);const events=result.stdout.trim().split("\n").map(line=>JSON.parse(line) as Event),record={profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(PRE_F12_FILES.map(f=>[f,PRE_F12_FILE_PINS[f].sourceSha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:result.code,events,leaves:events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite").map(e=>e.data.name!)};validatePreF12Result(record,bundle);verifyPreF12Tree(directory,bundle);return record;}finally{rmSync(directory,{recursive:true,force:true});}})();const result=await run;validatePreF12Result(result,readPreF12Bundle());return result;}
