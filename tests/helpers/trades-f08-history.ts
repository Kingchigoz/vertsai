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
export interface PreF08Bundle {version:number;profile:string;fileCount:number;canonicalTreeSha256:string;files:(SourceMetadata&{contentBase64:string})[];externalImmutableFiles:SourceMetadata[]}
export const PRE_F08_PIN={
  "package": ".agent/trades-f08-successor/history/pre-f08-sources.json.gz",
  "packageSha256": "4f589a3b8ea4cca84c1747371e235bbf8f71083f3184f1de1ec14a95773bfc38",
  "treeSha256": "730982cdca001b95773c052ca3165335d8f9a9069bf83e35e80c3baf3a20747a",
  "sourceMetadataSha256": "690c3eb7b3e4f7f9f2d9f24d69668939441d8c5c066e3dad2727269db89145ae",
  "externalMetadataSha256": "fc98ded25b6d10726ce8e5a1d60780c374f06e0ba1bbbce21f687f70b8f1f3fb",
  "baselineSha256": "4856674ac97658bcae8fde4cd1ff402b2b3c76a1e21d9d799011106fd701347d"
} as const;
export const PRE_F08_FILES=["tests/trades-f04-successor.test.ts","tests/tradingview-symbols.test.ts"] as const;
export const PRE_F08_FILE_PINS:Record<string,{sourceSha256:string;leaves:number;leafNamesSha256:string}>={
  "tests/trades-f04-successor.test.ts": {
    "sourceSha256": "fbbaa486ed5bcd0e61c7874d5b8c6a8a427761ede5aca05e6d15a3767605bc9b",
    "leaves": 7,
    "leafNamesSha256": "fa644ea1850e25fdf0c4ee087687fd748784e0ac39df8aa827e2f91d3aed16ac"
  },
  "tests/tradingview-symbols.test.ts": {
    "sourceSha256": "627237731bd4a7b1e80cacc4dca7cbc0a87e72e1528fe4d3a2a1460ce07272de",
    "leaves": 13,
    "leafNamesSha256": "3797c9df976b9e24aa1f6d94a40ae4cfa0a037b9fa960effa2dd4845127e9f40"
  }
};
export const PRE_F08_CAPTURE_SHA256="7ac3577fb24c40503f812f7947b14cb52a381958f5fb30ee0355f1ea181bfb28";
const REPORTER=".agent/trades-checkpoint-successor/reporter.mjs",REPORTER_SHA256="268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f";
export const combinedPreF08Metadata=(bundle:PreF08Bundle):SourceMetadata[]=>[...bundle.files,...bundle.externalImmutableFiles].map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const tree=(files:SourceMetadata[])=>sha256(files.map(f=>`${f.path}\t${f.mode}\t${f.sha256}\n`).join(""));
export function validatePreF08Bundle(bundle:PreF08Bundle):void {
 assert.equal(bundle.version,1);assert.equal(bundle.profile,"PRE_TRADES_F08_SUCCESSOR_HISTORY");assert.equal(bundle.fileCount,2526);assert.equal(bundle.files.length,919);assert.equal(bundle.externalImmutableFiles.length,1607);
 assert.equal(sha256(JSON.stringify(bundle.files.map(({path,mode,bytes,sha256})=>({path,mode,bytes,sha256})))),PRE_F08_PIN.sourceMetadataSha256);assert.equal(sha256(JSON.stringify(bundle.externalImmutableFiles)),PRE_F08_PIN.externalMetadataSha256);
 const all=combinedPreF08Metadata(bundle);assert.equal(new Set(all.map(f=>f.path)).size,2526);for(const f of all){assert.ok(!f.path.startsWith("/")&&!f.path.split("/").some(s=>["",".","..","node_modules",".git",".next"].includes(s)));assert.doesNotMatch(f.path,/(^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|credentials[^/]*|service-account[^/]*|tsconfig\.tsbuildinfo)$/);assert.ok(["600","644","755"].includes(f.mode));assert.ok(Number.isSafeInteger(f.bytes)&&f.bytes>=0);assert.match(f.sha256,/^[a-f0-9]{64}$/);}
 for(const f of bundle.files){assert.ok(!f.path.startsWith(".agent/"));const b=Buffer.from(f.contentBase64,"base64");assert.equal(b.length,f.bytes);assert.equal(sha256(b),f.sha256);}for(const f of bundle.externalImmutableFiles)assert.ok(f.path.startsWith(".agent/"));assert.equal(bundle.canonicalTreeSha256,PRE_F08_PIN.treeSha256);assert.equal(tree(all),PRE_F08_PIN.treeSha256);
}
function exact(directory:string,f:SourceMetadata):Buffer {const p=resolve(directory,f.path),s=lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink());assert.equal((s.mode&0o777).toString(8),f.mode,f.path);const b=readFileSync(p);assert.equal(b.length,f.bytes,f.path);assert.equal(sha256(b),f.sha256,f.path);return b;}
let cached:PreF08Bundle|undefined;
export function readPreF08Bundle():PreF08Bundle {if(!cached){const bytes=readFileSync(resolve(root,PRE_F08_PIN.package));assert.equal(sha256(bytes),PRE_F08_PIN.packageSha256);cached=JSON.parse(gunzipSync(bytes).toString()) as PreF08Bundle;}validatePreF08Bundle(cached);const baseline=readFileSync(resolve(root,`.agent/trades-f08-successor/history/${PRE_F08_PIN.baselineSha256}.json`));assert.equal(sha256(baseline),PRE_F08_PIN.baselineSha256);assert.deepEqual((JSON.parse(baseline.toString()) as {records:SourceMetadata[]}).records.slice().sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),combinedPreF08Metadata(cached));return cached;}
export function verifyPreF08Tree(directory:string,bundle:PreF08Bundle):void {validatePreF08Bundle(bundle);const paths:string[]=[];function walk(rel:string){for(const name of readdirSync(resolve(directory,rel)).sort()){const p=rel?`${rel}/${name}`:name,s=lstatSync(resolve(directory,p));if(p==="node_modules"){assert.ok(s.isSymbolicLink());assert.equal(realpathSync(resolve(directory,p)),realpathSync(resolve(root,"node_modules")));continue;}assert.ok(!s.isSymbolicLink());if(s.isDirectory())walk(p);else{assert.ok(s.isFile());paths.push(p);}}}walk("");const metadata=combinedPreF08Metadata(bundle);assert.deepEqual(paths.sort(),metadata.map(f=>f.path));for(const f of metadata)exact(directory,f);}
export function materializePreF08Bundle(directory:string,bundle:PreF08Bundle):void {validatePreF08Bundle(bundle);for(const f of bundle.files){const p=resolve(directory,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,Buffer.from(f.contentBase64,"base64"));chmodSync(p,Number.parseInt(f.mode,8));}for(const f of bundle.externalImmutableFiles){const p=resolve(directory,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,exact(root,f));chmodSync(p,Number.parseInt(f.mode,8));}verifyPreF08Tree(directory,bundle);}
interface Event {type:string;data:{name?:string;file?:string;success?:boolean;details?:{type?:string};skip?:unknown;todo?:unknown;counts?:Record<string,number>}}
export interface PreF08Result {profile:string;restoredRoot:string;treeSha256:string;sourceHashes:Record<string,string>;reporterSha256:string;argv:string[];exitCode:number;events:Event[];leaves:string[]}
export function validatePreF08Result(result:PreF08Result,bundle:PreF08Bundle):void {
 validatePreF08Bundle(bundle);assert.equal(result.profile,bundle.profile);assert.equal(result.treeSha256,PRE_F08_PIN.treeSha256);assert.equal(result.exitCode,0);assert.equal(result.reporterSha256,REPORTER_SHA256);assert.deepEqual(result.argv,["--experimental-strip-types","--test",`--test-reporter=${resolve(result.restoredRoot,REPORTER)}`,...PRE_F08_FILES]);assert.deepEqual(result.sourceHashes,Object.fromEntries(PRE_F08_FILES.map(f=>[f,PRE_F08_FILE_PINS[f].sourceSha256])));
 assert.ok(!result.events.some(e=>e.type==="test:fail"));for(const e of result.events){assert.ok(!e.data.skip);assert.ok(!e.data.todo);}const leaves=result.events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite");assert.deepEqual(result.leaves,leaves.map(e=>e.data.name!));assert.equal(leaves.length,20);
 for(const e of leaves){assert.ok(e.data.file);assert.ok((PRE_F08_FILES as readonly string[]).includes(relative(result.restoredRoot,e.data.file)));}
 for(const file of PRE_F08_FILES){const names=leaves.filter(e=>relative(result.restoredRoot,e.data.file!)===file).map(e=>e.data.name!);const pin=PRE_F08_FILE_PINS[file];assert.equal(names.length,pin.leaves);assert.equal(sha256(JSON.stringify(names.sort())),pin.leafNamesSha256);const s=result.events.find(e=>e.type==="test:summary"&&e.data.file&&relative(result.restoredRoot,e.data.file)===file);assert.ok(s);assert.equal(s.data.success,true);assert.equal(s.data.counts?.tests,pin.leaves);assert.equal(s.data.counts?.passed,pin.leaves);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(s.data.counts?.[key],0);}
 const summary=result.events.filter(e=>e.type==="test:summary").at(-1)!;assert.ok(summary);assert.equal(summary.data.success,true);assert.equal(summary.data.counts?.tests,20);assert.equal(summary.data.counts?.passed,20);for(const key of ["failed","cancelled","skipped","todo"])assert.equal(summary.data.counts?.[key],0);
}
export function readPreF08CaptureResult():PreF08Result {const bytes=readFileSync(resolve(root,`.agent/trades-f08-successor/history/${PRE_F08_CAPTURE_SHA256}.json`));assert.equal(sha256(bytes),PRE_F08_CAPTURE_SHA256);const saved=JSON.parse(bytes.toString()) as {status:string;profile:string;root:string;treeSha256:string;fileResultPins:typeof PRE_F08_FILE_PINS;reporterSha256:string;files:string[];argv:string[];exitCode:number;events:Event[];eventsSha256:string;beforeAfterExactSourceVerification:boolean;originalWholeFilesNoOverlayOrFilter:boolean};assert.equal(saved.status,"PASS");assert.equal(saved.beforeAfterExactSourceVerification,true);assert.equal(saved.originalWholeFilesNoOverlayOrFilter,true);assert.deepEqual(saved.files,PRE_F08_FILES);assert.deepEqual(saved.fileResultPins,PRE_F08_FILE_PINS);assert.equal(sha256(JSON.stringify(saved.events)),saved.eventsSha256);assert.equal(saved.argv[0],"node");const result={profile:saved.profile,restoredRoot:saved.root,treeSha256:saved.treeSha256,sourceHashes:Object.fromEntries(PRE_F08_FILES.map(f=>[f,saved.fileResultPins[f].sourceSha256])),reporterSha256:saved.reporterSha256,argv:saved.argv.slice(1),exitCode:saved.exitCode,events:saved.events,leaves:saved.events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite").map(e=>e.data.name!)};validatePreF08Result(result,readPreF08Bundle());return result;}
let run:Promise<PreF08Result>|undefined;
export async function runOriginalPreF08Guard():Promise<PreF08Result> {if(!run)run=(async()=>{const bundle=readPreF08Bundle(),directory=realpathSync(mkdtempSync(resolve(tmpdir(),"vertsai-preF08-replay-")));try{materializePreF08Bundle(directory,bundle);symlinkSync(resolve(root,"node_modules"),resolve(directory,"node_modules"),"dir");verifyPreF08Tree(directory,bundle);const argv=["--experimental-strip-types","--test",`--test-reporter=${resolve(directory,REPORTER)}`,...PRE_F08_FILES];assert.equal(sha256(readFileSync(resolve(directory,REPORTER))),REPORTER_SHA256);const result=await new Promise<{code:number;stdout:string;stderr:string}>((done,reject)=>{const child=spawn(process.execPath,argv,{cwd:directory,env:{PATH:process.env.PATH??"",NODE_ENV:"test",NODE_DISABLE_COLORS:"1"},stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",b=>{stdout+=b;});child.stderr.on("data",b=>{stderr+=b;});child.on("error",reject);child.on("close",code=>done({code:code??-1,stdout,stderr}));});assert.equal(result.code,0,result.stderr+"\n"+result.stdout);const events=result.stdout.trim().split("\n").map(line=>JSON.parse(line) as Event),record={profile:bundle.profile,restoredRoot:directory,treeSha256:bundle.canonicalTreeSha256,sourceHashes:Object.fromEntries(PRE_F08_FILES.map(f=>[f,PRE_F08_FILE_PINS[f].sourceSha256])),reporterSha256:REPORTER_SHA256,argv,exitCode:result.code,events,leaves:events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite").map(e=>e.data.name!)};validatePreF08Result(record,bundle);verifyPreF08Tree(directory,bundle);return record;}finally{rmSync(directory,{recursive:true,force:true});}})();const result=await run;validatePreF08Result(result,readPreF08Bundle());return result;}
