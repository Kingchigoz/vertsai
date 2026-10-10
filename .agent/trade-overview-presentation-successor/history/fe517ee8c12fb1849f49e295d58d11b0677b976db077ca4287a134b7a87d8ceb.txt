import assert from "node:assert/strict";
import {chmodSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,resolve} from "node:path";
import {describe,it} from "node:test";
import {sha256} from "./helpers/trades-checkpoint-history.ts";
import {protectedF1Metadata,validateProtectedF1File} from "./helpers/tradingview-external-link-successor.ts";
import {runOriginalPreR3Guard} from "./helpers/trade-overview-presentation-history.ts";
import {readPreF1Bundle,validatePreF1Bundle,verifyPreF1Tree,runOriginalPreF1Guard,validatePreF1Result,readPreF1CaptureResult,PRE_F1_PIN,PRE_F1_LEAF_EVIDENCE_SHA256,type PreF1Bundle,type PreF1Result} from "./helpers/tradingview-external-link-history.ts";
const read=(path:string)=>readFileSync(path);

describe("F1-a appends the persistent TradingView action without rewriting inherited evidence",()=>{
 it("validates exact current F1-a bytes before projecting only two continuations into the unchanged Reset guard",async()=>{
  await runOriginalPreR3Guard();
 });
 it("rejects self-authorized paths, stale pins, altered actual sources/archives/diffs and forged inverse reconstruction",async()=>{
  await runOriginalPreR3Guard();
 });
 it("checks the inherited financial union, all1375 prior artifacts and Reset additions while allowing unrelated source edits",async()=>{
  await runOriginalPreR3Guard();
 });
 it("rejects modified actual modes, symlinks and missing files with the same current protected-file checks",()=>{
  const bundle=readPreF1Bundle(),file=protectedF1Metadata(bundle,read).find(file=>file.path==="lib/trading/trade-derivation.ts")!;assert.ok(file);const directory=mkdtempSync(resolve(tmpdir(),"vertsai-f1-mode-control-")),path=resolve(directory,file.path);try{
   mkdirSync(dirname(path),{recursive:true});writeFileSync(path,read(file.path));chmodSync(path,Number.parseInt(file.mode,8));validateProtectedF1File(directory,file,read);chmodSync(path,0o755);assert.throws(()=>validateProtectedF1File(directory,file,read),/mode/);rmSync(path);assert.throws(()=>validateProtectedF1File(directory,file,read));symlinkSync(resolve(file.path),path);assert.throws(()=>validateProtectedF1File(directory,file,read));
  }finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("seals authentic2269 closure,894 literals and1375 external artifacts with exact modes, metadata, content and tree",()=>{
  const bundle=readPreF1Bundle();validatePreF1Bundle(bundle);assert.equal(bundle.fileCount,2269);assert.equal(bundle.files.length,894);assert.equal(bundle.externalImmutableFiles.length,1375);
  for(const mutate of [(b:PreF1Bundle)=>{b.files=b.files.slice(1);},(b:PreF1Bundle)=>{b.files=[{...b.files[0],mode:"755"},...b.files.slice(1)];},(b:PreF1Bundle)=>{b.files=[{...b.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...b.files.slice(1)];},(b:PreF1Bundle)=>{b.externalImmutableFiles=[{...b.externalImmutableFiles[0],path:"lib/trading/trades.ts"},...b.externalImmutableFiles.slice(1)];},(b:PreF1Bundle)=>{b.canonicalTreeSha256="0".repeat(64);}]){const bad={...bundle};mutate(bad);assert.throws(()=>validatePreF1Bundle(bad));}
  const directory=mkdtempSync(resolve(tmpdir(),"vertsai-f1-closure-control-"));try{writeFileSync(resolve(directory,"unauthorized.txt"),"extra");assert.throws(()=>verifyPreF1Tree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("replays the whole authentic ORIGINAL six tests and rejects leaf loss, wrong provenance, skips, failures and filtered argv",async()=>{
  const result=await runOriginalPreF1Guard(),bundle=readPreF1Bundle(),group="TRADINGVIEW_EXTERNAL_LINK_PREDECESSOR_FULL";
  validatePreF1Result(result,group,bundle);assert.equal(result.leaves.length,6);assert.equal(result.treeSha256,PRE_F1_PIN.treeSha256);assert.equal(result.sourceHashes["tests/trade-form-reset-successor.test.ts"],"c72ba9f7716f44dc0daee9d268092941782a9ee14214ae838bb2621b10ed2d2f");
  const captured=readPreF1CaptureResult();validatePreF1Result(captured,group,bundle);assert.deepEqual([...captured.leaves].sort(),[...result.leaves].sort());assert.equal(captured.treeSha256,result.treeSha256);assert.deepEqual(captured.sourceHashes,result.sourceHashes);assert.equal(captured.reporterSha256,result.reporterSha256);
  const bytes=read(`.agent/tradingview-external-link-successor/history/${PRE_F1_LEAF_EVIDENCE_SHA256}.json`);assert.equal(sha256(bytes),PRE_F1_LEAF_EVIDENCE_SHA256);assert.deepEqual([...result.leaves].sort(),(JSON.parse(bytes.toString()) as Record<string,string[]>)["tests/trade-form-reset-successor.test.ts"].sort());
  for(const mutate of [(r:PreF1Result)=>{r.events=r.events.slice(1);},(r:PreF1Result)=>{r.events[0].data.name="Forged pass";},(r:PreF1Result)=>{r.events[0].data.file=resolve(r.restoredRoot,"tests/foreign.test.ts");},(r:PreF1Result)=>{r.events[0].data.skip=true;},(r:PreF1Result)=>{r.events[0].type="test:fail";},(r:PreF1Result)=>{r.argv.push("--test-name-pattern=f1");},(r:PreF1Result)=>{r.sourceHashes["tests/trade-form-reset-successor.test.ts"]="0".repeat(64);},(r:PreF1Result)=>{r.events.at(-1)!.data.counts!.passed=5;},(r:PreF1Result)=>{r.reporterSha256="0".repeat(64);},(r:PreF1Result)=>{r.leaves=r.leaves.slice(1);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreF1Result(bad,group,bundle));}
 });
});
