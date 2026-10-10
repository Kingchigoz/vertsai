import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentResetSuccessor,protectedResetMetadata,RESET_ADDED_PINS} from "./trade-form-reset-successor.ts";
import {readPreResetBundle} from "./trade-form-reset-history.ts";
import {readPreF1Bundle,combinedPreF1Metadata,PRE_F1_PIN,type PreF1Bundle,type SourceMetadata} from "./tradingview-external-link-history.ts";
interface Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface F1Manifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};priorAuthority:{path:string;sha256:string};rows:Record<string,Row>;currentSources:Record<string,string>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const F1_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "docs/trades-rebuild-contract.md": {
    "old": "9644d23cc0e85b934fe508e22ea5afabdc47b1201b732a6a2fd388ec0b903452",
    "current": "8e4cc6f9320b4cc5af32390dc4479392928caa9bdf86a6ab42a17cfdb587e9dd",
    "diffSha256": "c3bed37d2c1da9513a790ee31768d8ac2583263eafe48213644c7b02ab2b424e"
  },
  "tests/trade-form-reset-successor.test.ts": {
    "old": "c72ba9f7716f44dc0daee9d268092941782a9ee14214ae838bb2621b10ed2d2f",
    "current": "bc9301ae960cc66148ff32ba1e14a6cd1163e2d6a12281e9febbaba9c1756b1a",
    "diffSha256": "36a9c6074a1077e6574f945ac8fb3482fea694394405a6402491d252064972d7"
  }
};
export const F1_CURRENT_PINS:Record<string,string>={
  "components/app/trades/TradeChartPanel.tsx": "cc33767d574647dd41c2bd020ab4720d32f154caa7bc49c02dbacf84500016fe",
  "components/app/trades/TradingViewChart.tsx": "01dd0f0e9d8c0385cf19f1d4dde47e1444c71b51f9d212929ec6331178b72677",
  "tests/tradingview-symbols.test.ts": "627237731bd4a7b1e80cacc4dca7cbc0a87e72e1528fe4d3a2a1460ce07272de"
};
export const F1_ADDED_PINS:Record<string,string>={
  "tests/tradingview-external-link-successor.test.ts": "eb65103e5206db64a4667fd1c877a7cb1af8c4988a3695992e070a49317525ba"
};
const PRIOR_BINDINGS:Record<string,string>={
  ".agent/trade-form-reset-successor/AUTHORITY.json": "fee58e0a7ea932d2b84e91d12b62a321ac9985cf85d0e05fabd19d8e37eed581",
  "tests/fixtures/trade-form-reset-successor-hashes.json": "fee58e0a7ea932d2b84e91d12b62a321ac9985cf85d0e05fabd19d8e37eed581",
  "tests/helpers/trade-form-reset-history.ts": "c17a21dfe3ce0a25e0fc9f020b196d345f72ef2b3b8c95b3fd47b71ed35d8095",
  "tests/helpers/trade-form-reset-successor.ts": "ea6917f33781da07e3340d77401f0484bc2c7e0370cd441a0f0d3399898aee86"
};
const ROOT=".agent/tradingview-external-link-successor/",FIXTURE="tests/fixtures/tradingview-external-link-successor-hashes.json";
export function validateF1Documents(manifest:F1Manifest,authority:F1Manifest):void {
 assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_TRADINGVIEW_EXTERNAL_LINK_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_TRADINGVIEW_EXTERNAL_LINK_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_F1_PIN.package,sha256:PRE_F1_PIN.packageSha256,treeSha256:PRE_F1_PIN.treeSha256});assert.deepEqual(manifest.priorAuthority,{path:".agent/trade-form-reset-successor/AUTHORITY.json",sha256:PRIOR_BINDINGS[".agent/trade-form-reset-successor/AUTHORITY.json"]});
 assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-review-pending");assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(F1_ROW_PINS).sort(),"closed F1-a continuation paths");assert.deepEqual(manifest.currentSources,F1_CURRENT_PINS,"closed F1-a current source paths");assert.deepEqual(manifest.addedSources,F1_ADDED_PINS,"closed F1-a added guard path");
 for(const [path,pin]of Object.entries(F1_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateF1Row(path:string,row:Row,read:(path:string)=>Buffer):Buffer {
 const pin=F1_ROW_PINS[path];assert.ok(pin,"closed F1-a row");assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const current=read(path),old=read(row.oldArchive);assert.equal(sha256(current),pin.current,"actual current source bytes before projection");assert.equal(sha256(old),pin.old,"authentic pre-F1-a source bytes");assert.deepEqual(current,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact F1-a diff");assert.deepEqual(inverseSuccessorProjection(current,row.reconstruction),old,"exact inverse F1-a successor");return old;
}
export function validateCurrentF1Successor(root=process.cwd(),supplied?:F1Manifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as F1Manifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as F1Manifest;validateF1Documents(manifest,authority);
 const bundle=readPreF1Bundle(),byPath=new Map(combinedPreF1Metadata(bundle).map(file=>[file.path,file])),predecessors=new Map<string,Buffer>();
 // Authenticate every actual F1-a source before any inherited read is projected.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,byPath.get(path)?.sha256);predecessors.set(path,validateF1Row(path,row,read));}
 for(const [path,hash]of Object.entries({...F1_CURRENT_PINS,...F1_ADDED_PINS})){assert.equal(sha256(read(path)),hash,"actual current source bytes before projection");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact current mode");}
 for(const path of Object.keys(F1_ADDED_PINS))assert.equal(byPath.has(path),false,"new F1-a guard did not exist in predecessor");
 const priorRead=(path:string)=>Buffer.from(predecessors.get(path)??read(path));
 for(const [path,hash]of Object.entries(PRIOR_BINDINGS))assert.equal(sha256(priorRead(path)),hash,"unchanged Reset helper/fixture/authority bytes");
 const protectedFiles=protectedF1Metadata(bundle,priorRead);for(const file of protectedFiles)validateProtectedF1File(root,file,priorRead);
 const inherited=validateCurrentResetSuccessor(root,undefined,priorRead);
 return {inherited,continuedPaths:2,currentSources:3,addedSources:1,protectedPredecessorPaths:protectedFiles.length,frozenExternalArtifacts:1375,historicalFiles:2269};
}

// Protect the inherited financial union and prior immutable roots, plus precisely
// the F1-a contract/test continuations. Historical unrelated sources stay editable.
export function protectedF1Metadata(bundle:PreF1Bundle,read:(path:string)=>Buffer):SourceMetadata[] {
 const byPath=new Map(combinedPreF1Metadata(bundle).map(file=>[file.path,file]));
 const protectedPaths=new Set([...protectedResetMetadata(readPreResetBundle(),read).map(file=>file.path),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(PRIOR_BINDINGS),...Object.keys(RESET_ADDED_PINS),...Object.keys(F1_ROW_PINS)]);
 return [...protectedPaths].sort().map(path=>{const file=byPath.get(path);assert.ok(file,path+": inherited protected metadata");return file;});
}
export function validateProtectedF1File(root:string,file:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(file.path)),file.sha256,`${file.path}: inherited bytes or exact predecessor`);
 const stat=lstatSync(resolve(root,file.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),file.mode,`${file.path}: exact inherited mode`);
}
