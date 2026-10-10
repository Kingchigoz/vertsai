import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentR3Successor,protectedR3Metadata,R3_ROW_PINS,R3_ADDED_PINS} from "./trade-overview-presentation-successor.ts";
import {readPreR3Bundle} from "./trade-overview-presentation-history.ts";
import {readPreR4Bundle,combinedPreR4Metadata,PRE_R4_PIN,type PreR4Bundle,type SourceMetadata} from "./trades-r4-history.ts";
interface Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface R4Manifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};priorAuthority:{path:string;sha256:string};rows:Record<string,Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const R4_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "lib/coach-journal-intent.ts": {
    "old": "43730ace1c17278495c4e6fb255a0745178e4ed62b3ba6ca61c94425ccf132d2",
    "current": "ed02cc0a85ea14b503601a1fd36f89b61951d66429566b5980fc23ed546575e6",
    "diffSha256": "e73951e6ff6585ee77ebaaacfb2d076259c2ef5f4ffc6b5a7668fd769a12f6bc"
  },
  "components/app/TradeForm.tsx": {
    "old": "3603a7b61cd39638b2b9511a89c9d4e94f19d29ef5509757890c4999885746e9",
    "current": "a0c4810c0a38571c938c810010a8cf6259fb26ff474b8287043683051f193123",
    "diffSha256": "7dfbe6c030f8f70c4f94612f84784b6775293115fd2cd4a054e3f9cd0cb141d7"
  },
  "lib/trading/trade-entry.ts": {
    "old": "57606093f786e86393c52acb5ad6b817fa66b99daccad3de5a270ba4af271cad",
    "current": "16e39a9420cb4a3a85ff0c36f6b57a390c0ac3b5da3c168adbdebca2035271f7",
    "diffSha256": "8f688f74a61a21fc914ee5ab80fd2aaae5a37686d2bf3a054652686dcdf1e30a"
  },
  "tests/trade-overview-presentation-successor.test.ts": {
    "old": "3b89b81f11440255bda6381f0f95dd7a1f015a4dec4d2c19a0bf66605f81fdab",
    "current": "33bed3a01571f2a16a6cfce117d5db3e363f46a7a0133d95c4c5edf664102bb5",
    "diffSha256": "bd11f3d5fdb242edf63f6f0df49bb8e2d974b7af7310029b11cf7ecead94247a"
  }
};
export const R4_ADDED_PINS:Record<string,string>={
  "tests/trades-r4-successor.test.ts": "e60186b03bee637c4d5cbf369ad69359f0db4bef05ae964e5991ebcf456438db",
  "tests/coach-subject-journal-r4.test.ts": "5db7d569bad9cc04181a3c59c5e2fe0b8d9cf3c34f17209bafceac1cf508304b",
  "tests/trade-form-width-r4.test.ts": "59c5cfd0b05ba83051c13fe87ab3624a02eb03dac7a5e4dad3c42e9c95f9a254",
  "tests/trade-entry-fees-r4.test.ts": "50a1b9c32ae1d71dfe388309b55d3ff4788c14d7b0958f34e88cc0bf81b1ca12",
  "docs/trades-r4-checkpoint.md": "7bc49d2db344cfdfad92a5b8cf6e516bed7aca9cd103fbb0fa0e8b785f91ec1a"
};
const PRIOR_BINDINGS:Record<string,string>={
  ".agent/trade-overview-presentation-successor/AUTHORITY.json": "28047e441d3826210b5704f929782c7eaaaefe7f3ee540cddbf4a8d0d3c749b6",
  "tests/fixtures/trade-overview-presentation-successor-hashes.json": "28047e441d3826210b5704f929782c7eaaaefe7f3ee540cddbf4a8d0d3c749b6",
  "tests/helpers/trade-overview-presentation-history.ts": "a4c1dad4ce65f997f59a3855863a7f0e9cd1af44b062679e89d44e8f183f4312",
  "tests/helpers/trade-overview-presentation-successor.ts": "6e05e1920e41136227388fc817d2c46fde04eda51a821e38b175ab86f9f7d614"
};
const ROOT=".agent/trades-r4-successor/",FIXTURE="tests/fixtures/trades-r4-successor-hashes.json";
export function validateR4Documents(manifest:R4Manifest,authority:R4Manifest):void {
 assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_TRADES_R4_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_TRADES_R4_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_R4_PIN.package,sha256:PRE_R4_PIN.packageSha256,treeSha256:PRE_R4_PIN.treeSha256});assert.deepEqual(manifest.priorAuthority,{path:".agent/trade-overview-presentation-successor/AUTHORITY.json",sha256:PRIOR_BINDINGS[".agent/trade-overview-presentation-successor/AUTHORITY.json"]});
 assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-review-pending");assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(R4_ROW_PINS).sort(),"closed R4 continuation paths");assert.deepEqual(manifest.addedSources,R4_ADDED_PINS,"closed R4 added guard, behavior and checkpoint paths");
 for(const [path,pin]of Object.entries(R4_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateR4Row(path:string,row:Row,read:(path:string)=>Buffer):Buffer {
 const pin=R4_ROW_PINS[path];assert.ok(pin,"closed R4 row");assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const current=read(path),old=read(row.oldArchive);assert.equal(sha256(current),pin.current,"actual current source bytes before projection");assert.equal(sha256(old),pin.old,"authentic accepted R3 source bytes");assert.deepEqual(current,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact R4 presentation/guard diff");assert.deepEqual(inverseSuccessorProjection(current,row.reconstruction),old,"exact inverse R4 successor");return old;
}
export function validateCurrentR4Successor(root=process.cwd(),supplied?:R4Manifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as R4Manifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as R4Manifest;validateR4Documents(manifest,authority);
 const bundle=readPreR4Bundle(),byPath=new Map(combinedPreR4Metadata(bundle).map(file=>[file.path,file])),predecessors=new Map<string,Buffer>();
 // Authenticate all four actual R4 sources before substituting any exact predecessor.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,byPath.get(path)?.sha256);predecessors.set(path,validateR4Row(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),byPath.get(path)!.mode,path+": exact current mode");}
 for(const [path,hash]of Object.entries(R4_ADDED_PINS)){assert.equal(byPath.has(path),false,"new R4 source absent from accepted R3 predecessor");assert.equal(sha256(read(path)),hash,"actual current added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const priorRead=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,hash]of Object.entries(PRIOR_BINDINGS))assert.equal(sha256(priorRead(path)),hash,"unchanged R3 helper/fixture/authority bytes");
 const protectedFiles=protectedR4Metadata(bundle,priorRead);for(const file of protectedFiles)validateProtectedR4File(root,file,priorRead);
 const inherited=validateCurrentR3Successor(root,undefined,priorRead);
 return {inherited,continuedPaths:4,addedSources:5,protectedPredecessorPaths:protectedFiles.length,frozenExternalArtifacts:1397,historicalFiles:2301};
}
// Preserve the inherited financial/evidence union, including every old artifact,
// without freezing unrelated sources merely because they occur in the snapshot.
export function protectedR4Metadata(bundle:PreR4Bundle,read:(path:string)=>Buffer):SourceMetadata[] {
 const byPath=new Map(combinedPreR4Metadata(bundle).map(file=>[file.path,file]));
 const protectedPaths=new Set([...protectedR3Metadata(readPreR3Bundle(),read).map(file=>file.path),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(PRIOR_BINDINGS),...Object.keys(R3_ROW_PINS),...Object.keys(R3_ADDED_PINS),...Object.keys(R4_ROW_PINS)]);
 return [...protectedPaths].sort().map(path=>{const file=byPath.get(path);assert.ok(file,path+": inherited protected metadata");return file;});
}
export function validateProtectedR4File(root:string,file:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(file.path)),file.sha256,`${file.path}: inherited bytes or exact predecessor`);
 const stat=lstatSync(resolve(root,file.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),file.mode,`${file.path}: exact inherited mode`);
}
