import assert from "node:assert/strict";
import {chmodSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {describe,it} from "node:test";
import {validateCurrentF12Successor,validateF12Documents,validateF12Row,F12_ROW_PINS,F12_ADDED_PINS,type F12Manifest} from "./helpers/trades-f12-successor.ts";
import {readPreF12Bundle,validatePreF12Bundle,readPreF12CaptureResult,type PreF12Bundle} from "./helpers/trades-f12-history.ts";
const read=(path:string)=>readFileSync(path);
const manifest=JSON.parse(read("tests/fixtures/trades-f12-successor-hashes.json").toString()) as F12Manifest;
const authority=JSON.parse(read(".agent/trades-f12-successor/AUTHORITY.json").toString()) as F12Manifest;
describe("F-12 shared quantity grammar append-only successor",()=>{
 it("authenticates actual sources and modes before exact projection into unchanged R8 and earlier contracts",()=>{
  validateF12Documents(manifest,authority);const result=validateCurrentF12Successor();assert.equal(result.continuedPaths,8);assert.equal(result.addedSources,3);assert.equal(result.historicalFiles,2609);assert.equal(result.frozenExternalArtifacts,1678);assert.equal(result.inherited.continuedPaths,7);
  const row=manifest.rows["tests/trades-r8-successor.test.ts"],old=read(row.oldArchive).toString(),current=read(row.path).toString(),tail='\n it("seals authentic';assert.equal(current.slice(current.indexOf(tail)),old.slice(old.indexOf(tail)));assert.equal((current.match(/await runOriginalPreF12Guard\(\)/g)??[]).length,4);
 });
 it("rejects manifest scope, changed current bytes, predecessor/current archives, exact diffs and forged inverses",()=>{
  for(const path of Object.keys(F12_ROW_PINS))for(const key of ["old","current","diffSha256"] as const){const bad=structuredClone(manifest);bad.rows[path][key]="0".repeat(64);assert.throws(()=>validateF12Documents(bad,structuredClone(bad)));}
  const extra=structuredClone(manifest);extra.rows["lib/trading/instruments.ts"]=structuredClone(Object.values(manifest.rows)[0]);assert.throws(()=>validateF12Documents(extra,structuredClone(extra)),/closed/);
  for(const [path,row]of Object.entries(manifest.rows)){validateF12Row(path,row,read);for(const changed of [path,row.oldArchive,row.newArchive,row.diff])assert.throws(()=>validateF12Row(path,row,p=>p===changed?Buffer.concat([read(p),Buffer.from("tamper")]):read(p)));const bad=structuredClone(row);bad.reconstruction.oldMiddle=Buffer.from("forged").toString("base64");assert.throws(()=>validateF12Row(path,bad,read));}
  for(const path of Object.keys(F12_ADDED_PINS))assert.throws(()=>validateCurrentF12Successor(process.cwd(),manifest,p=>p===path?Buffer.concat([read(p),Buffer.from("tamper")]):read(p)));
 });
 it("keeps parent authorities, immutable history and financial sources protected while unrelated current files remain independent",()=>{
  for(const path of ["tests/helpers/trades-r8-successor.ts","tests/helpers/trades-r8-history.ts","tests/fixtures/trades-r8-successor-hashes.json",".agent/trades-r8-successor/AUTHORITY.json","lib/firestore/trades.ts","lib/trading/trade-entry.ts","lib/trading/import/canonical-validation.ts","components/app/AccountsWorkspace.tsx"]){assert.throws(()=>validateCurrentF12Successor(process.cwd(),manifest,p=>p===path?Buffer.concat([read(p),Buffer.from("tamper")]):read(p)),path);}
  const unrelated="components/app/trades/TradeDetail.tsx";assert.deepEqual(validateCurrentF12Successor(process.cwd(),manifest,p=>p===unrelated?Buffer.concat([read(p),Buffer.from("independent")]):read(p)),validateCurrentF12Successor());
 });
 it("rejects changed actual modes, missing paths and symlinks before inherited validation",()=>{
  mkdirSync(".next/f12-verification",{recursive:true});const sources=[...Object.keys(F12_ROW_PINS),...Object.keys(F12_ADDED_PINS)];
  for(const first of sources){const directory=mkdtempSync(resolve(".next/f12-verification/f12-mode-"));try{for(const path of sources){const p=resolve(directory,path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,read(path));chmodSync(p,0o644);}const p=resolve(directory,first);chmodSync(p,0o755);assert.throws(()=>validateCurrentF12Successor(directory,manifest,read),/exact (current|added) mode/);rmSync(p);assert.throws(()=>validateCurrentF12Successor(directory,manifest,read));symlinkSync(resolve(first),p);assert.throws(()=>validateCurrentF12Successor(directory,manifest,read));}finally{rmSync(directory,{recursive:true,force:true});}}
 });
 it("authenticates the clean predecessor and complete original focused replay receipt without weakening historical contracts",()=>{
  const bundle=readPreF12Bundle();validatePreF12Bundle(bundle);const result=readPreF12CaptureResult();assert.equal(result.leaves.length,29);
  for(const mutate of [(b:PreF12Bundle)=>{b.files=b.files.slice(1);},(b:PreF12Bundle)=>{b.externalImmutableFiles=b.externalImmutableFiles.slice(1);},(b:PreF12Bundle)=>{b.files[0].contentBase64=Buffer.from("forged").toString("base64");},(b:PreF12Bundle)=>{b.files[0].mode="755";},(b:PreF12Bundle)=>{b.canonicalTreeSha256="0".repeat(64);}]){const bad=structuredClone(bundle);mutate(bad);assert.throws(()=>validatePreF12Bundle(bad));}
 });
});
