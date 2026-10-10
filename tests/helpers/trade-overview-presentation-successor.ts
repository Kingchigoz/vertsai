import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentF1Successor,protectedF1Metadata,F1_CURRENT_PINS,F1_ADDED_PINS} from "./tradingview-external-link-successor.ts";
import {readPreF1Bundle} from "./tradingview-external-link-history.ts";
import {readPreR3Bundle,combinedPreR3Metadata,PRE_R3_PIN,type PreR3Bundle,type SourceMetadata} from "./trade-overview-presentation-history.ts";
interface Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface R3Manifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};priorAuthority:{path:string;sha256:string};rows:Record<string,Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const R3_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "components/app/trades/TradeOverview.tsx": {
    "old": "549de32af9d000a1e388ec504d4271769e8b3eabd8bb082a02a12120389db304",
    "current": "3d9909023748a6a904beeafa3addfd03a53e7b6c063dbfddcf24e871210ba03e",
    "diffSha256": "1f4547f6e4b95622608d7511b55d25326cc1a0806eabe44d3e35e69ff75a1308"
  },
  "tests/tradingview-external-link-successor.test.ts": {
    "old": "eb65103e5206db64a4667fd1c877a7cb1af8c4988a3695992e070a49317525ba",
    "current": "fe517ee8c12fb1849f49e295d58d11b0677b976db077ca4287a134b7a87d8ceb",
    "diffSha256": "e967c40a434f050b788f3f408b187df709cef792546d24ed566d4434904b1bf6"
  }
};
export const R3_ADDED_PINS:Record<string,string>={
  "tests/trade-overview-presentation-successor.test.ts": "3b89b81f11440255bda6381f0f95dd7a1f015a4dec4d2c19a0bf66605f81fdab",
  "tests/trade-overview-presentation.test.ts": "82ea439923f6003cd4177fab10e3ee1563bd766e6ca922b06a926002dc931a45",
  "docs/trade-overview-r3-checkpoint.md": "e17ce3916fb0eb998e81030cb6638937d633964b7b2db07a2853012f9502bd1c"
};
const PRIOR_BINDINGS:Record<string,string>={
  ".agent/tradingview-external-link-successor/AUTHORITY.json": "f88cb23ed0d45a388a551e4bd26d6ee436a01bb2636bc33cc6c8849b58d814cb",
  "tests/fixtures/tradingview-external-link-successor-hashes.json": "f88cb23ed0d45a388a551e4bd26d6ee436a01bb2636bc33cc6c8849b58d814cb",
  "tests/helpers/tradingview-external-link-history.ts": "f111cceb1554f9efb9410e60836c212f7dab94150eb5f41d54ce4c5a953c9b85",
  "tests/helpers/tradingview-external-link-successor.ts": "7b8b24e3cac99460aa4d86224a891ad41c5497011c4200c5c9512063a0f85818"
};
const ROOT=".agent/trade-overview-presentation-successor/",FIXTURE="tests/fixtures/trade-overview-presentation-successor-hashes.json";
export function validateR3Documents(manifest:R3Manifest,authority:R3Manifest):void {
 assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_TRADES_OVERVIEW_R3_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_TRADES_OVERVIEW_R3_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_R3_PIN.package,sha256:PRE_R3_PIN.packageSha256,treeSha256:PRE_R3_PIN.treeSha256});assert.deepEqual(manifest.priorAuthority,{path:".agent/tradingview-external-link-successor/AUTHORITY.json",sha256:PRIOR_BINDINGS[".agent/tradingview-external-link-successor/AUTHORITY.json"]});
 assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-review-pending");assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(R3_ROW_PINS).sort(),"closed R3 continuation paths");assert.deepEqual(manifest.addedSources,R3_ADDED_PINS,"closed R3 added guard, behavior and checkpoint paths");
 for(const [path,pin]of Object.entries(R3_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateR3Row(path:string,row:Row,read:(path:string)=>Buffer):Buffer {
 const pin=R3_ROW_PINS[path];assert.ok(pin,"closed R3 row");assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const current=read(path),old=read(row.oldArchive);assert.equal(sha256(current),pin.current,"actual current source bytes before projection");assert.equal(sha256(old),pin.old,"authentic accepted F1-a source bytes");assert.deepEqual(current,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact R3 presentation/guard diff");assert.deepEqual(inverseSuccessorProjection(current,row.reconstruction),old,"exact inverse R3 successor");return old;
}
export function validateCurrentR3Successor(root=process.cwd(),supplied?:R3Manifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as R3Manifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as R3Manifest;validateR3Documents(manifest,authority);
 const bundle=readPreR3Bundle(),byPath=new Map(combinedPreR3Metadata(bundle).map(file=>[file.path,file])),predecessors=new Map<string,Buffer>();
 // Authenticate both actual R3 sources before substituting any exact predecessor.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,byPath.get(path)?.sha256);predecessors.set(path,validateR3Row(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),byPath.get(path)!.mode,path+": exact current mode");}
 for(const [path,hash]of Object.entries(R3_ADDED_PINS)){assert.equal(byPath.has(path),false,"new R3 source absent from accepted F1-a predecessor");assert.equal(sha256(read(path)),hash,"actual current added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const priorRead=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,hash]of Object.entries(PRIOR_BINDINGS))assert.equal(sha256(priorRead(path)),hash,"unchanged F1-a helper/fixture/authority bytes");
 const protectedFiles=protectedR3Metadata(bundle,priorRead);for(const file of protectedFiles)validateProtectedR3File(root,file,priorRead);
 const inherited=validateCurrentF1Successor(root,undefined,priorRead);
 return {inherited,continuedPaths:2,addedSources:3,protectedPredecessorPaths:protectedFiles.length,frozenExternalArtifacts:1386,historicalFiles:2284};
}
// Continue the precise inherited financial/evidence union, including Accounts and
// Overview, rather than freezing unrelated historical sources from the snapshot.
export function protectedR3Metadata(bundle:PreR3Bundle,read:(path:string)=>Buffer):SourceMetadata[] {
 const byPath=new Map(combinedPreR3Metadata(bundle).map(file=>[file.path,file]));
 const protectedPaths=new Set([...protectedF1Metadata(readPreF1Bundle(),read).map(file=>file.path),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(PRIOR_BINDINGS),...Object.keys(F1_CURRENT_PINS),...Object.keys(F1_ADDED_PINS),...Object.keys(R3_ROW_PINS)]);
 return [...protectedPaths].sort().map(path=>{const file=byPath.get(path);assert.ok(file,path+": inherited protected metadata");return file;});
}
export function validateProtectedR3File(root:string,file:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(file.path)),file.sha256,`${file.path}: inherited bytes or exact predecessor`);
 const stat=lstatSync(resolve(root,file.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),file.mode,`${file.path}: exact inherited mode`);
}
