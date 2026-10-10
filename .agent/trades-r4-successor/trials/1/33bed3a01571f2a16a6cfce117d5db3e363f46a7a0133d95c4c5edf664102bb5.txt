import assert from "node:assert/strict";
import {chmodSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,resolve} from "node:path";
import {describe,it} from "node:test";
import {sha256} from "./helpers/trades-checkpoint-history.ts";
import {validateCurrentR3Successor,protectedR3Metadata,validateProtectedR3File,type R3Manifest} from "./helpers/trade-overview-presentation-successor.ts";
import {readPreR3Bundle,validatePreR3Bundle,verifyPreR3Tree,runOriginalPreR3Guard,validatePreR3Result,readPreR3CaptureResult,PRE_R3_PIN,PRE_R3_LEAF_EVIDENCE_SHA256,type PreR3Bundle,type PreR3Result} from "./helpers/trade-overview-presentation-history.ts";
import {runOriginalPreR4Guard} from "./helpers/trades-r4-history.ts";
const manifest=JSON.parse(readFileSync("tests/fixtures/trade-overview-presentation-successor-hashes.json","utf8")) as R3Manifest;
const read=(path:string)=>readFileSync(path);

describe("R3 accepts only the approved Overview display and continues the unchanged financial/evidence boundary",()=>{
 it("authenticates both actual continuation sources before exact inversion into the unchanged F1-a guard",async()=>{
  await runOriginalPreR4Guard();
 });
 it("rejects self-authorized extra/wrong paths, changed actual sources, archives, diffs and forged inverse",async()=>{
  await runOriginalPreR4Guard();
 });
 it("retains Accounts, Overview and every inherited financial/evidence path while allowing unrelated current work",async()=>{
  await runOriginalPreR4Guard();
 });
 it("rejects actual changed modes, symlinks and missing files for both a continuation and inherited Accounts",()=>{
  const bundle=readPreR3Bundle(),first=Object.keys(manifest.rows)[0],row=manifest.rows[first];assert.equal(first,"components/app/trades/TradeOverview.tsx");const directory=mkdtempSync(resolve(tmpdir(),"vertsai-r3-mode-control-")),path=resolve(directory,first);
  try{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,read(first));chmodSync(path,0o755);assert.throws(()=>validateCurrentR3Successor(directory,manifest,read),/exact current mode/);rmSync(path);assert.throws(()=>validateCurrentR3Successor(directory,manifest,read));symlinkSync(resolve(first),path);assert.throws(()=>validateCurrentR3Successor(directory,manifest,read));assert.equal(sha256(read(row.newArchive)),row.current);}finally{rmSync(directory,{recursive:true,force:true});}
  const file=protectedR3Metadata(bundle,read).find(file=>file.path==="components/app/AccountsWorkspace.tsx")!;assert.ok(file);const inheritedDirectory=mkdtempSync(resolve(tmpdir(),"vertsai-r3-inherited-mode-")),inheritedPath=resolve(inheritedDirectory,file.path);
  try{mkdirSync(dirname(inheritedPath),{recursive:true});writeFileSync(inheritedPath,read(file.path));chmodSync(inheritedPath,Number.parseInt(file.mode,8));validateProtectedR3File(inheritedDirectory,file,read);chmodSync(inheritedPath,0o755);assert.throws(()=>validateProtectedR3File(inheritedDirectory,file,read),/mode/);rmSync(inheritedPath);assert.throws(()=>validateProtectedR3File(inheritedDirectory,file,read));symlinkSync(resolve(file.path),inheritedPath);assert.throws(()=>validateProtectedR3File(inheritedDirectory,file,read));}finally{rmSync(inheritedDirectory,{recursive:true,force:true});}
 });
 it("seals exactly2284 accepted-F1 predecessors,898 literals and1386 external artifacts without private environment",()=>{
  const bundle=readPreR3Bundle();validatePreR3Bundle(bundle);assert.equal(bundle.fileCount,2284);assert.equal(bundle.files.length,898);assert.equal(bundle.externalImmutableFiles.length,1386);
  for(const mutate of [(b:PreR3Bundle)=>{b.files=b.files.slice(1);},(b:PreR3Bundle)=>{b.files=[{...b.files[0],mode:"755"},...b.files.slice(1)];},(b:PreR3Bundle)=>{b.files=[{...b.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...b.files.slice(1)];},(b:PreR3Bundle)=>{b.externalImmutableFiles=[{...b.externalImmutableFiles[0],path:"lib/trading/trades.ts"},...b.externalImmutableFiles.slice(1)];},(b:PreR3Bundle)=>{b.files=[{...b.files[0],path:".env.local"},...b.files.slice(1)];},(b:PreR3Bundle)=>{b.canonicalTreeSha256="0".repeat(64);}]){const bad={...bundle};mutate(bad);assert.throws(()=>validatePreR3Bundle(bad));}
  const directory=mkdtempSync(resolve(tmpdir(),"vertsai-r3-closure-control-"));try{writeFileSync(resolve(directory,"unauthorized.txt"),"extra");assert.throws(()=>verifyPreR3Tree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("replays the whole authentic ORIGINAL F1-a six with exact leaf names, provenance and unfiltered runner",async()=>{
  const result=await runOriginalPreR3Guard(),bundle=readPreR3Bundle(),group="TRADES_OVERVIEW_R3_PREDECESSOR_FULL";validatePreR3Result(result,group,bundle);assert.equal(result.leaves.length,6);assert.equal(result.treeSha256,PRE_R3_PIN.treeSha256);assert.equal(result.sourceHashes["tests/tradingview-external-link-successor.test.ts"],"eb65103e5206db64a4667fd1c877a7cb1af8c4988a3695992e070a49317525ba");
  const captured=readPreR3CaptureResult();validatePreR3Result(captured,group,bundle);assert.deepEqual([...captured.leaves].sort(),[...result.leaves].sort());assert.equal(captured.treeSha256,result.treeSha256);assert.deepEqual(captured.sourceHashes,result.sourceHashes);assert.equal(captured.reporterSha256,result.reporterSha256);
  const bytes=read(`.agent/trade-overview-presentation-successor/history/${PRE_R3_LEAF_EVIDENCE_SHA256}.json`);assert.equal(sha256(bytes),PRE_R3_LEAF_EVIDENCE_SHA256);assert.deepEqual([...result.leaves].sort(),(JSON.parse(bytes.toString()) as Record<string,string[]>)["tests/tradingview-external-link-successor.test.ts"].sort());
  for(const mutate of [(r:PreR3Result)=>{r.events=r.events.slice(1);},(r:PreR3Result)=>{r.events[0].data.name="Forged pass";},(r:PreR3Result)=>{r.events[0].data.file=resolve(r.restoredRoot,"tests/foreign.test.ts");},(r:PreR3Result)=>{r.events[0].data.skip=true;},(r:PreR3Result)=>{r.events[0].type="test:fail";},(r:PreR3Result)=>{r.argv.push("--test-name-pattern=r3");},(r:PreR3Result)=>{r.sourceHashes["tests/tradingview-external-link-successor.test.ts"]="0".repeat(64);},(r:PreR3Result)=>{r.events.at(-1)!.data.counts!.passed=5;},(r:PreR3Result)=>{r.reporterSha256="0".repeat(64);},(r:PreR3Result)=>{r.leaves=r.leaves.slice(1);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreR3Result(bad,group,bundle));}
 });
});
