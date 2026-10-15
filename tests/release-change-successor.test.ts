import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { runInNewContext } from "node:vm";
import { it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { assertSafePath, hash, inverseContinuation, readPredecessor, RELEASE_PINS, requireAbsent, validateCurrentRelease, validatePackage, validateReleaseFile, validateReplayResult, type ReleaseReplay } from "./helpers/release-change-successor.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import type { AccountPerformance } from "../lib/trading/performance.ts";

// This successful fresh full validation is deliberately first. Every focused tamper
// below uses the same per-file validator as full closure, without repeatedly cloning
// or buffering hundreds of megabytes of immutable history on a laptop.
it("authenticates the unmodified approved current closure before any negative control", () => {
  validateCurrentRelease();
  assert.equal(Object.keys(RELEASE_PINS.originals).length,8);
  assert.equal(Object.values(RELEASE_PINS.originals).reduce((n,p)=>n+p.leafNames.length,0),51);
});
it("rejects tampering in every continued, added and inherited file at the implicated path", () => {
  for (const file of [...RELEASE_PINS.unchanged,...RELEASE_PINS.continued.map(r=>r.current),...RELEASE_PINS.added]) {
    assert.throws(()=>validateReleaseFile(process.cwd(),file,{read:()=>Buffer.from("tampered")}), error => error instanceof Error && error.message.includes(file.path));
    const invalidMode=Object.hasOwn(RELEASE_PINS.localPermissionExceptions,file.path)?0o755:0o600;
    assert.throws(()=>validateReleaseFile(process.cwd(),file,{stat:()=>({mode:invalidMode,isFile:()=>true,isSymbolicLink:()=>false})}),new RegExp(file.path.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+": mode"));
    assert.throws(()=>validateReleaseFile(process.cwd(),file,{stat:()=>({mode:0o644,isFile:()=>false,isSymbolicLink:()=>true})}),/regular file required/);
    const missing=Object.assign(new Error(`${file.path}: missing control`),{code:"ENOENT"});
    assert.throws(()=>validateReleaseFile(process.cwd(),file,{stat:()=>{throw missing;}}),error=>error===missing);
  }
});
it("accepts only the four named new assets with original0600 or portable0644 permissions",()=>{
  const expected=["public/brand/team-king-logo.webp","public/brand/team-nora-logo.webp","public/brand/team-sophia.webp","public/brand/team-theo-logo.webp"];
  assert.deepEqual(Object.keys(RELEASE_PINS.localPermissionExceptions).sort(),expected.sort());
  for(const path of expected){
    const file=RELEASE_PINS.added.find(f=>f.path===path);assert.ok(file,`${path}: new asset only`);assert.equal(file.mode,"100644");
    assert.deepEqual(RELEASE_PINS.localPermissionExceptions[path],{original:"600",allowed:["600","644"],canonical:"100644"});
    for(const mode of [0o600,0o644])validateReleaseFile(process.cwd(),file,{stat:()=>({mode,isFile:()=>true,isSymbolicLink:()=>false}),read:()=>readFileSync(path)});
    assert.throws(()=>validateReleaseFile(process.cwd(),file,{stat:()=>({mode:0o755,isFile:()=>true,isSymbolicLink:()=>false})}),error=>error instanceof Error&&error.message.includes(`${path}: mode`));
  }
});
it("rejects changed new helper and both identical literal authorities",()=>{
  for(const path of ["tests/helpers/release-change-successor.ts","tests/fixtures/release-change-successor-hashes.json",".agent/release-change-successor/AUTHORITY.json"]){
    assert.throws(()=>validateCurrentRelease(process.cwd(),{read:name=>name===path?Buffer.concat([readFileSync(path),Buffer.from("tampered")]):undefined}),error=>error instanceof Error && (error.message.includes(path)||error instanceof SyntaxError));
  }
});
it("rejects valid JSON authority scope and continued-row mutations against the closed literal",()=>{
  for(const path of ["tests/fixtures/release-change-successor-hashes.json",".agent/release-change-successor/AUTHORITY.json"]){
    for(const mutate of [
      (pins:typeof RELEASE_PINS)=>{pins.added.push({...pins.added[0],path:"app/undeclared-release-scope.ts"});},
      (pins:typeof RELEASE_PINS)=>{pins.continued[0].current.sha256="0".repeat(64);},
    ]){
      const bad=structuredClone(RELEASE_PINS);mutate(bad);const bytes=Buffer.from(JSON.stringify(bad,null,2)+"\n");
      assert.doesNotThrow(()=>JSON.parse(bytes.toString()),"control retains valid JSON");
      assert.throws(()=>validateCurrentRelease(process.cwd(),{read:name=>name===path?bytes:undefined}),error=>error instanceof Error&&error.message.includes(`${path}: exact literal authority`));
    }
  }
});
function boundedMessage(error:unknown,label:string):boolean {
  return error instanceof Error&&error.message.includes(label)&&Buffer.byteLength(error.message,"utf8")<=512&&(!("actual" in error)||typeof error.actual==="boolean");
}
it("keeps large authority, serialized-string and inverse mismatch diagnostics bounded",()=>{
  const path="tests/fixtures/release-change-successor-hashes.json",pins=structuredClone(RELEASE_PINS);pins.continued[0].current.sha256="0".repeat(64);
  const changed=Buffer.from(JSON.stringify(pins,null,2)+"\n");assert.ok(changed.length>512*1024,"exercise the complete large authority");
  assert.throws(()=>validateCurrentRelease(process.cwd(),{read:name=>name===path?changed:undefined}),error=>boundedMessage(error,`${path}: exact literal authority`));
  const noncanonical=Buffer.concat([readFileSync(path),Buffer.from("\n")]);
  assert.throws(()=>validateCurrentRelease(process.cwd(),{read:name=>name===path?noncanonical:undefined}),error=>boundedMessage(error,`${path}: canonical authority bytes`));
  const current=Buffer.alloc(512*1024,0x61),original=Buffer.alloc(512*1024,0x62),forged=Buffer.alloc(512*1024,0x63);
  const diff={prefixBytes:0,suffixBytes:0,oldMiddle:original.toString("base64"),newMiddle:current.toString("base64")};
  assert.ok(inverseContinuation(current,diff,original,"bounded-inverse").equals(original),"unmodified large binary inverse succeeds");
  assert.throws(()=>inverseContinuation(current,{...diff,oldMiddle:forged.toString("base64")},original,"bounded-inverse"),error=>boundedMessage(error,"bounded-inverse: exact authenticated inverse bytes"));
  assert.throws(()=>inverseContinuation(current,{...diff,newMiddle:forged.toString("base64")},original,"bounded-inverse"),error=>boundedMessage(error,"bounded-inverse: current inverse middle"));
});
it("rejects same-length mutation of a small pinned source at the SHA256 check",()=>{
  const file=RELEASE_PINS.unchanged.find(f=>f.path==="lib/cn.ts");assert.ok(file);
  const original=readFileSync(file.path);assert.ok(original.length>0&&original.length<=4096,"bounded small-source control");
  const changed=Buffer.from(original);changed[0]^=1;assert.equal(changed.length,file.bytes);
  assert.throws(()=>validateReleaseFile(process.cwd(),file,{read:()=>changed}),error=>error instanceof Error&&error.message.includes(`${file.path}: SHA256`));
});
it("rejects private, traversal, duplicate, metadata and embedded predecessor corruption",()=>{
  const bundle=readPredecessor();
  for(const path of ["/outside","a/../outside","a//outside","a\\outside",".env.local","a/service-account.json","node_modules/x",".next/x"]){assert.throws(()=>assertSafePath(path),/path/);}
  for(const mutate of [
    (b:typeof bundle)=>{b.files=[...b.files,b.files[0]];},
    (b:typeof bundle)=>{b.files[0]={...b.files[0],path:"../outside"};},
    (b:typeof bundle)=>{b.files[0]={...b.files[0],mode:"100755"};},
    (b:typeof bundle)=>{b.files=b.files.slice(1);},
    (b:typeof bundle)=>{b.supplemental=b.supplemental.slice(1);},
    (b:typeof bundle)=>{const i=b.files.findIndex(f=>f.storage==="embedded");b.files[i]={...b.files[i],contentBase64:Buffer.from("tampered").toString("base64")};},
  ]){
    // Only metadata arrays and the single touched record are copied; source strings
    // and immutable archive metadata remain shared, never full-tree base64 clones.
    const bad={...bundle,files:[...bundle.files],supplemental:[...bundle.supplemental]};mutate(bad);assert.throws(()=>validatePackage(bad));
  }
});
it("authenticates binary-safe inverse content against exact original bytes rather than a supplied old hash",()=>{
  const bundle=readPredecessor(),old=new Map(bundle.files.map(f=>[f.path,f]));
  for(const row of RELEASE_PINS.continued){
    const prior=old.get(row.before.path)!;assert.equal(prior.storage,"embedded");const original=Buffer.from(prior.contentBase64!,"base64"),current=readFileSync(row.current.path),diff=JSON.parse(readFileSync(row.diff.path).toString());
    assert.deepEqual(inverseContinuation(current,diff,original,row.before.path),original);
    assert.throws(()=>inverseContinuation(current,{...diff,oldMiddle:Buffer.from("forged predecessor").toString("base64")},original,row.before.path),/exact authenticated inverse bytes/);
  }
});
it("requires actual ENOENT for removals and all 42 excluded preview sources",()=>{
  const directory=mkdtempSync(resolve(tmpdir(),"release-removal-control-"));
  try{for(const {path} of [...RELEASE_PINS.removed,...RELEASE_PINS.exclusions]){
    requireAbsent(directory,path);const target=resolve(directory,path);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,"reappeared");assert.throws(()=>requireAbsent(directory,path),/must remain absent/);rmSync(target);symlinkSync(resolve(directory,"missing-target"),target);assert.throws(()=>requireAbsent(directory,path),/must remain absent/);rmSync(target);
  }}finally{rmSync(directory,{recursive:true,force:true});}
});
it("rejects unlisted source deletion and a new undeclared source without excluding application trees",()=>{
  const file=RELEASE_PINS.unchanged.find(f=>f.path==="lib/trading/trade-entry.ts")!;assert.ok(file);
  const missing=Object.assign(new Error(file.path+": unlisted source deletion"),{code:"ENOENT"});
  assert.throws(()=>validateReleaseFile(process.cwd(),file,{stat:()=>{throw missing;}}),error=>error===missing);
  const extra="app/release-undeclared-source-control.txt";assert.equal(existsSync(extra),false);
  try{writeFileSync(extra,"undeclared source");assert.throws(()=>validateCurrentRelease(),/current closure: extra or missing source\/evidence/);}finally{rmSync(extra,{force:true});}
});
function synchronizeReceipt(result:ReleaseReplay):void {
  result.stdout=result.events.map(e=>JSON.stringify(e)).join("\n")+"\n";
  result.rawStdout=result.events.map(e=>JSON.stringify({...e,data:{...e.data,...(e.data.file?{file:resolve(result.restoredRoot,e.data.file)}:{})}})).join("\n")+"\n";
}
it("authentic capture receipts reject forged argv, events, summaries, source, reporter and tree",()=>{
  assert.equal(RELEASE_PINS.state,"sealed","real parent-run capture receipts required for final acceptance");
  for(const pin of Object.values(RELEASE_PINS.captures)){
    const receipt=JSON.parse(readFileSync(pin.path).toString()) as ReleaseReplay;validateReplayResult(receipt);
    for(const [mutate,category] of [
      [(r:ReleaseReplay)=>{r.argv.push("--test-name-pattern=filtered");},/exact unfiltered single-file argv/],
      [(r:ReleaseReplay)=>{r.exitCode=1;},/successful process exit/],
      [(r:ReleaseReplay)=>{r.sourceSha256="0".repeat(64);},/original source/],
      [(r:ReleaseReplay)=>{r.reporterSha256="0".repeat(64);},/replay: reporter/],
      [(r:ReleaseReplay)=>{r.treeSha256="0".repeat(64);},/replay: tracked tree/],
      [(r:ReleaseReplay)=>{r.afterClosureSha256="0".repeat(64);},/replay: after closure/],
    ] as const){const bad=structuredClone(receipt);mutate(bad);assert.throws(()=>validateReplayResult(bad),category);}
    // Keep normalization/serialization controls distinct from semantic-event checks.
    const unsynchronized=structuredClone(receipt);unsynchronized.events[0].data.name="events-only forgery";
    assert.throws(()=>validateReplayResult(unsynchronized),/events derived from complete stdout/);
    const wrongNormalization=structuredClone(receipt);wrongNormalization.stdout+="{}\n";
    assert.throws(()=>validateReplayResult(wrongNormalization),/only verified source-root normalization/);
    const leaf=(r:ReleaseReplay)=>r.events.find(e=>e.type==="test:pass"&&e.data.details?.type!=="suite")!;
    const summary=(r:ReleaseReplay)=>r.events.find(e=>e.type==="test:summary")!;
    for(const [mutate,category] of [
      [(r:ReleaseReplay)=>{leaf(r).data.skip=true;},/no skipped\/todo leaves/],
      [(r:ReleaseReplay)=>{leaf(r).data.todo=true;},/no skipped\/todo leaves/],
      [(r:ReleaseReplay)=>{leaf(r).type="test:fail";},/failed\/unknown event/],
      [(r:ReleaseReplay)=>{const leaves=r.events.filter(e=>e.type==="test:pass"&&e.data.details?.type!=="suite");leaves[1].data.name=leaves[0].data.name;},/duplicate leaf/],
      [(r:ReleaseReplay)=>{const first=leaf(r);r.events=r.events.filter(e=>e!==first);},/complete leaf count/],
      [(r:ReleaseReplay)=>{leaf(r).data.name="forged but consistently serialized";},/exact original leaf names/],
      [(r:ReleaseReplay)=>{leaf(r).data.file="tests/foreign.test.ts";},/exact original raw event source/],
      [(r:ReleaseReplay)=>{summary(r).data.counts!.passed=0;},/summary passed/],
      [(r:ReleaseReplay)=>{summary(r).data.counts!.tests=0;},/summary tests/],
      [(r:ReleaseReplay)=>{summary(r).data.counts!.cancelled=1;},/summary cancelled/],
      [(r:ReleaseReplay)=>{summary(r).data.success=false;},/successful summary/],
    ] as const){const bad=structuredClone(receipt);mutate(bad);synchronizeReceipt(bad);assert.throws(()=>validateReplayResult(bad),category);}
    const relocated=structuredClone(receipt);relocated.restoredRoot="/tmp/relocated-checkout/.next/release-change-verification/head-replay-ABC123";synchronizeReceipt(relocated);validateReplayResult(relocated);
    const traversing=structuredClone(relocated);traversing.restoredRoot="/tmp/relocated-checkout/../elsewhere/.next/release-change-verification/head-replay-ABC123";synchronizeReceipt(traversing);assert.throws(()=>validateReplayResult(traversing),/canonical historical scratch-root boundary/);
    const escaped=structuredClone(relocated);escaped.rawStdout=escaped.rawStdout.replace(resolve(escaped.restoredRoot,escaped.file),"/tmp/foreign-source.test.ts");assert.throws(()=>validateReplayResult(escaped),/foreign raw source path/);
  }
});

const root=process.cwd(),native=createRequire(import.meta.url);
function renderWorkspace(look:"cards"|"rows",accounts:TradingAccount[],performance:Record<string,AccountPerformance>,tradingDays:Record<string,number|null>){
  let state=0;const cache=new Map<string,Record<string,unknown>>();
  function load(file:string):Record<string,unknown>{
    const path=[resolve(root,file),resolve(root,file)+".tsx",resolve(root,file)+".ts"].find(existsSync);assert.ok(path,file);assert.match(relative(root,path),/^(components\/|lib\/)/);
    if(cache.has(path))return cache.get(path)!;const exports:Record<string,unknown>={};cache.set(path,exports);
    const code=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
    runInNewContext(code,{exports,Intl,Date,console,require(id:string):unknown{
      if(id==="react")return {...native("react"),useState:(initial:unknown)=>[state++===3?look:initial,()=>{}],useEffect:()=>{},useMemo:(f:()=>unknown)=>f(),useId:()=>"fixture-id"};
      if(id==="next/link")return {__esModule:true,default:({children,prefetch,scroll,...props}:Record<string,unknown>)=>{void prefetch;void scroll;return createElement("a",props,children as import("react").ReactNode);}};
      if(id.endsWith(".module.css"))return {__esModule:true,default:new Proxy({},{get:(_,key)=>String(key)})};
      if(id.startsWith("@/"))return load(id.slice(2));if(id.startsWith("."))return load(resolve(dirname(path),id));
      assert.ok(["react/jsx-runtime","lucide-react"].includes(id),id);return native(id);
    }},{filename:path});return exports;
  }
  const {AccountsWorkspace}=load("components/app/AccountsWorkspace.tsx") as typeof import("../components/app/AccountsWorkspace");
  const props={accounts,performance,tradingDays,newAccountHref:"/app/accounts/new"},before=JSON.stringify(props);
  const html=renderToStaticMarkup(createElement(AccountsWorkspace,props));assert.equal(JSON.stringify(props),before,"render preserves account-local server projections");return html;
}
function account(id:string,name:string,archived=false,rules:TradingAccount["rules"]=null):TradingAccount{return {id,name,capitalKind:"cash",currency:"USD",markets:["stocks"],status:archived?"archived":"active",createdAt:"2026-10-10T00:00:00.000Z",broker:null,propFirm:null,rules} as TradingAccount;}
function available(minor:number):AccountPerformance{return {totalsStatus:"available",currency:"USD",currentBalance:{minor,currency:"USD"},startingBalance:{minor:0,currency:"USD"},netPnl:{minor:0,currency:"USD"},trades:2} as AccountPerformance;}
function row(html:string,id:string):string{const found=html.match(new RegExp(`<a[^>]*href="/app/accounts/${id}"[^>]*>([\\s\\S]*?)</a>`));assert.ok(found,`owned account link ${id}`);return found[0];}
it("renders current list/card state, long names, archive state, real rules and account-local zero versus unavailable money",()=>{
  const name="A deliberately long account name "+"LongName".repeat(15),a=account("zero",name,true,{profitTargetMinor:null,dailyLossLimitMinor:120000,maxLossMinor:340000,minTradingDays:5}),b=account("unknown","Other account");
  for(const look of ["cards","rows"] as const){
    const html=renderWorkspace(look,[a,b],{zero:available(0),unknown:{totalsStatus:"unavailable"} as AccountPerformance},{zero:3,unknown:99}),zero=row(html,"zero"),unknown=row(html,"unknown");
    assert.ok(zero.includes(name));assert.match(zero,/Archived/);assert.match(zero,/\$0/);assert.match(zero,/\$1,200/);assert.match(zero,/\$3,400/);assert.match(zero,/>3<span[^>]*> \/ 5/);
    assert.doesNotMatch(unknown,/\$0|\$1,200|\$3,400|>3<span/);assert.match(unknown,/—/);
    assert.match(zero,/min-w-0/);assert.match(zero,/block truncate/);
    const label=look==="rows"?"List":"Grid";assert.ok(new RegExp(`<button[^>]*aria-pressed="true"[^>]*>(?:(?!</button>)[\\s\\S])*${label}</button>`).test(html));
    if(look==="rows"){
      assert.match(zero,/class="[^"]*group grid items-center/);assert.match(zero,/md:grid-cols-\[minmax\(14rem,1\.3fr\)_minmax\(10rem,1fr\)_minmax\(13rem,1\.2fr\)\]/);assert.match(zero,/xl:grid-cols-\[minmax\(15rem,1\.3fr\)_minmax\(10rem,1fr\)_minmax\(14rem,1\.2fr\)_minmax\(16rem,1\.2fr\)_auto\]/);const anchorClass=zero.match(/^<a[^>]*class="([^"]*)"/)![1];assert.doesNotMatch(anchorClass,/(?:^| )grid-cols-/);assert.equal((zero.match(/max-xl:hidden/g)??[]).length,2);assert.match(unknown,/No firm rules/);
    }else{assert.match(zero,/flex min-h-\[15rem\] flex-col/);assert.match(html,/md:grid-cols-2 xl:grid-cols-3/);assert.doesNotMatch(unknown,/Daily loss|Max loss|No firm rules/);}
  }
});
