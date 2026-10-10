import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentF08Successor,protectedF08Metadata,F08_ROW_PINS,F08_ADDED_PINS} from "./trades-f08-successor.ts";
import {readPreR8Bundle,combinedPreR8Metadata,PRE_R8_PIN,type SourceMetadata} from "./trades-r8-history.ts";
export interface R8Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface R8Manifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};rows:Record<string,R8Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const R8_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "components/app/trades/TradesNavigation.tsx": {
    "old": "87ca517f185d7ba93d7887b6f7a05009bb5f57dc6c355e741f00e6c83fe8225e",
    "current": "027d2fddb55966ebf62ddc9770ae884be34a48e92e0d38e0c85d815436f366fc",
    "diffSha256": "c5c6a66d40d5b1c2d3e31b495c8eeecc27d6c3e34f424a059397c284829f7a00"
  },
  "components/app/trades/TradeJournalForm.tsx": {
    "old": "11d05718f0e7ee2e23ef9f9a70e0a3d13b3e44882202a5ea19093fc6f2aeb0d7",
    "current": "670ab8dc6c40dc3d235e57be86aa83b674ca4d750b79f43d5f6c5941d7e600c0",
    "diffSha256": "5d154c37ebcf6391f582f02a904ef22c42b2ed8453fd0f23e54fe9696675ac27"
  },
  "components/app/trades/TradeOverview.tsx": {
    "old": "3d9909023748a6a904beeafa3addfd03a53e7b6c063dbfddcf24e871210ba03e",
    "current": "0e254964f9a813dabb647869c86b7d38cb3cca146e40ef58d7c8c4ed243df433",
    "diffSha256": "a215e81de636921b166116db7d6ec016073e37618b5c3fc60931ae926398e1ba"
  },
  "app/app/trades/[tradeId]/page.tsx": {
    "old": "bb5a2ea457e838d3f0e194ae64e04e01d9ac707afa9b96bbc1956acde15ca238",
    "current": "49fb703c5c235a69d70a0603b4c4b0aa5f4dc0263c01e3a7cdd8122e86bf29bb",
    "diffSha256": "3554ffa6a598a1a901a62c852a85711e030eef5bfcbfa43c98763b5cf0c11af2"
  },
  "tests/trades-navigation.test.ts": {
    "old": "3757f6a7a8ca097e12e02f7c59518b0af70d9ab1750e401e29c51edf18d3a4c5",
    "current": "45a7310158808b2011b3ea7042ff3535fec9e99bd3a04af3a2c8c5827b2ff6a8",
    "diffSha256": "d439d202d87cb84a2a0b9466e7aa37409d5eb0053e51889bab0588d6747f2c55"
  },
  "tests/trades-f08-successor.test.ts": {
    "old": "b216bf34c99e675bb873b9cf0fa1681e87e8e779733a384270cb5d609241348e",
    "current": "94c4f5e26bdafa88590238660585229bbe86c08f54bdf6bc77661ed9e60eb593",
    "diffSha256": "faeb8bd335e0d026f6d32af8285e27d4d13a59be53df6dcacf6c68a4fe5092d0"
  },
  "tests/trade-overview-presentation-successor.test.ts": {
    "old": "33bed3a01571f2a16a6cfce117d5db3e363f46a7a0133d95c4c5edf664102bb5",
    "current": "55f20c77a392efa9d899f449cfeb4a8fba5480c074c16f8d0b74a473374a325b",
    "diffSha256": "8830ca4a31946c2adf6954b91d6f305b5f9c0ac644e4acc5cbf70d39a5be3035"
  }
};
export const R8_ADDED_PINS:Record<string,string>={
  "tests/trades-r8-display.test.ts": "1f0a758dcc5592426a94688d4d292ed1f999c66c29991ffcdbd3aac9f39b313c",
  "tests/trades-r8-successor.test.ts": "751551e608df3baed49c9d3bf6342ced719b560ceeb1a42bc9f29a414821e7ed",
  "docs/trades-r8-checkpoint.md": "bd534c089dde06ca5557e6706d6e4cc7af6d61b61174b62d9a3735beed0367cb"
};
const PARENT_PINS:Record<string,string>={
  "tests/helpers/trades-f08-successor.ts": "80f616732a3805098faf8150bf77236312c5b350d6e418f9e22f78722f66a169",
  "tests/helpers/trades-f08-history.ts": "99ec64a982842c3714252ee0fa490f3d246f0d1347c7412d4a0e6b6274a2dac1",
  "tests/fixtures/trades-f08-successor-hashes.json": "24ddb8d4fdb77c61e8bc692ddeac9d09844fc70567c6fdf2d2e876149a350e94",
  ".agent/trades-f08-successor/AUTHORITY.json": "24ddb8d4fdb77c61e8bc692ddeac9d09844fc70567c6fdf2d2e876149a350e94"
};
const ROOT=".agent/trades-r8-successor/",FIXTURE="tests/fixtures/trades-r8-successor-hashes.json";
export function validateR8Documents(manifest:R8Manifest,authority:R8Manifest):void {
 assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_TRADES_R8_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_TRADES_R8_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_R8_PIN.package,sha256:PRE_R8_PIN.packageSha256,treeSha256:PRE_R8_PIN.treeSha256});assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-review-pending");
 assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(R8_ROW_PINS).sort(),"closed R8 continuation scope");assert.deepEqual(manifest.addedSources,R8_ADDED_PINS,"closed R8 additions");
 for(const [path,pin]of Object.entries(R8_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const k of ["old","current","diffSha256"] as const)assert.equal(row[k],pin[k]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateR8Row(path:string,row:R8Row,read:(path:string)=>Buffer):Buffer {
 const pin=R8_ROW_PINS[path];assert.ok(pin,"closed R8 row");assert.equal(row.path,path);for(const k of ["old","current","diffSha256"] as const)assert.equal(row[k],pin[k]);
 const actual=read(path),old=read(row.oldArchive);assert.equal(sha256(actual),pin.current,"actual current R8 source bytes before projection");assert.equal(sha256(old),pin.old,"authentic preR8 predecessor bytes");assert.deepEqual(actual,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact registered R8 diff");assert.deepEqual(inverseSuccessorProjection(actual,row.reconstruction),old,"exact R8 predecessor inverse");return old;
}
export function protectedR8Metadata(read:(path:string)=>Buffer):SourceMetadata[] {
 const bundle=readPreR8Bundle(),byPath=new Map(combinedPreR8Metadata(bundle).map(f=>[f.path,f]));
 const paths=new Set([...protectedF08Metadata(read).map(f=>f.path),...bundle.externalImmutableFiles.map(f=>f.path),...Object.keys(F08_ROW_PINS),...Object.keys(F08_ADDED_PINS),...Object.keys(PARENT_PINS),...Object.keys(R8_ROW_PINS)]);
 return [...paths].sort().map(path=>{const f=byPath.get(path);assert.ok(f,path+": authentic inherited protection");return f;});
}
export function validateProtectedR8File(root:string,f:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(f.path)),f.sha256,f.path+": protected predecessor bytes");const stat=lstatSync(resolve(root,f.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),f.mode,f.path+": exact protected mode");
}
export function validateCurrentR8Successor(root=process.cwd(),supplied?:R8Manifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as R8Manifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as R8Manifest;validateR8Documents(manifest,authority);
 const bundle=readPreR8Bundle(),metadata=new Map(combinedPreR8Metadata(bundle).map(f=>[f.path,f])),predecessors=new Map<string,Buffer>();
 // Every live changed/added byte and mode is authenticated before any inversion.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,metadata.get(path)?.sha256);predecessors.set(path,validateR8Row(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),metadata.get(path)!.mode,path+": exact current mode");}
 for(const [path,pin]of Object.entries(R8_ADDED_PINS)){assert.equal(metadata.has(path),false);assert.equal(sha256(read(path)),pin,"actual R8 added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const prior=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,pin]of Object.entries(PARENT_PINS))assert.equal(sha256(prior(path)),pin,"unchanged F08 and earlier helper/authority/fixture");
 const files=protectedR8Metadata(prior);for(const f of files)validateProtectedR8File(root,f,prior);
 const inherited=validateCurrentF08Successor(root,undefined,prior);
 return {inherited,continuedPaths:7,addedSources:3,protectedPredecessorPaths:files.length,historicalFiles:2564,frozenExternalArtifacts:1639};
}
