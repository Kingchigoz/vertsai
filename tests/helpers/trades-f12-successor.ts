import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentR8Successor,protectedR8Metadata,R8_ROW_PINS,R8_ADDED_PINS} from "./trades-r8-successor.ts";
import {readPreF12Bundle,combinedPreF12Metadata,PRE_F12_PIN,type SourceMetadata} from "./trades-f12-history.ts";
export interface F12Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface F12Manifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};rows:Record<string,F12Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const F12_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "lib/trading/execution-language.ts": {
    "old": "58935a08d2916b4b4cbe7c5101ee09b90c8c73254eb736dd38ab6270369c964f",
    "current": "eb6a4dbb871b44d605d30cb6218ac91ff7f7324e463f4da46409a797074f5a38",
    "diffSha256": "92247cde3131b74b1756e26322dc1011a065e92451f243461628831365bf84bf"
  },
  "components/app/trades/TradesList.tsx": {
    "old": "b76a2dff72a0e66649e096b41ee08185735aa5859e5e5ace8e56d015954e3201",
    "current": "f671c418d52e3e51aba020a8c9f82c74720c348a96ccee0b78222f9f580a4f93",
    "diffSha256": "fe8b34ddbc6455651120520800b3843a8e79b1ee7f687f3af054103b05bb4cdb"
  },
  "app/app/trades/[tradeId]/page.tsx": {
    "old": "49fb703c5c235a69d70a0603b4c4b0aa5f4dc0263c01e3a7cdd8122e86bf29bb",
    "current": "c58527ce2d171070ed29d1da949d343805ffdde8579baea936a55a16cfb8f510",
    "diffSha256": "b39537ca073c88515b76fe692688bcad331c3616387fa2fe3c95342c1ab6fbfb"
  },
  "components/app/trades/TradeFills.tsx": {
    "old": "58f2c211d7d6772c4b5059ad3b2b12d1b8b3dcb0e2ad581fbb4c60bda77c7884",
    "current": "4ac1e59f64bfd160c2329345f197267d33b2d3f32f7564a408446a82ea8b8c40",
    "diffSha256": "9e21fa4b1277fd4e4c13a06744c07c01af7b1cdd301ea2f849e0e6a56f1b0711"
  },
  "components/app/trades/TradeOverview.tsx": {
    "old": "0e254964f9a813dabb647869c86b7d38cb3cca146e40ef58d7c8c4ed243df433",
    "current": "4080eef5103cbcf09de9931bee2235d9b5ed51c962c02d93e9f0748f67f6ca84",
    "diffSha256": "ee111ece14119340730de7090e1cdc9faf51335f04e62f3262611e9c13d3ff17"
  },
  "tests/execution-language.test.ts": {
    "old": "88ca65f5bb22efb558035cb2ce1d2b958e0146ee98fb48083fc8258fb89bd237",
    "current": "c1e04f0d56bb5f9025248290a010da6f2e01fcf1814795e5903d7b85bb65ee4a",
    "diffSha256": "5706051a56c5f9786f24a0ffc8ead5290f4488ced4cd56b6c224684b9ba95f37"
  },
  "tests/trades-r8-display.test.ts": {
    "old": "1f0a758dcc5592426a94688d4d292ed1f999c66c29991ffcdbd3aac9f39b313c",
    "current": "56b5849b3ea4e2e20b33349e0b5c6e75f0d7cc8905d516ed4e77956fecca3a2a",
    "diffSha256": "91f1580bc8672448091124e2e93c731ce376a4b47b63a1d8547dbc66cb5645cf"
  },
  "tests/trades-r8-successor.test.ts": {
    "old": "751551e608df3baed49c9d3bf6342ced719b560ceeb1a42bc9f29a414821e7ed",
    "current": "218674d942ea7921f5142cd691e43637eb1a1c61ec35ddad02a93774dfa7055c",
    "diffSha256": "ee4fe06b3d966a909b864e832b585d8aeb791e33ac68ea51b992feae474301d1"
  }
};
export const F12_ADDED_PINS:Record<string,string>={
  "tests/trades-f12-display.test.ts": "78c3073c514a7f1f693103c2a4b6e44dae159290244fbcaf62b67c3c6767f4e6",
  "tests/trades-f12-successor.test.ts": "254749d5c301dac8ec9c7ba422347f370d64422b1e4fa47dd6fa3e293353ce47",
  "docs/trades-f12-checkpoint.md": "ac7b209052e0f0c4f66bb46e637fc142d5c5dd38beff9d25c887185dfd81c844"
};
const PARENT_PINS:Record<string,string>={
  "tests/helpers/trades-r8-successor.ts": "a5af0ce7436e0f9442071bfa65efb6548844253971a7ef199215c5501a82b935",
  "tests/helpers/trades-r8-history.ts": "4faa1875d776cec316c990aad41b8ed467b91bc3c04e7aadda641baee02a122f",
  "tests/fixtures/trades-r8-successor-hashes.json": "c9d7546d0bc169ccaeb779b1d75d9e2d3b2fae5c9c839b3d4fcae8820821e674",
  ".agent/trades-r8-successor/AUTHORITY.json": "c9d7546d0bc169ccaeb779b1d75d9e2d3b2fae5c9c839b3d4fcae8820821e674"
};
const ROOT=".agent/trades-f12-successor/",FIXTURE="tests/fixtures/trades-f12-successor-hashes.json";
export function validateF12Documents(manifest:F12Manifest,authority:F12Manifest):void {
 assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_TRADES_F12_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_TRADES_F12_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_F12_PIN.package,sha256:PRE_F12_PIN.packageSha256,treeSha256:PRE_F12_PIN.treeSha256});assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-review-pending");
 assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(F12_ROW_PINS).sort(),"closed F12 continuation scope");assert.deepEqual(manifest.addedSources,F12_ADDED_PINS,"closed F12 additions");
 for(const [path,pin]of Object.entries(F12_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const k of ["old","current","diffSha256"] as const)assert.equal(row[k],pin[k]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateF12Row(path:string,row:F12Row,read:(path:string)=>Buffer):Buffer {
 const pin=F12_ROW_PINS[path];assert.ok(pin,"closed F12 row");assert.equal(row.path,path);for(const k of ["old","current","diffSha256"] as const)assert.equal(row[k],pin[k]);
 const actual=read(path),old=read(row.oldArchive);assert.equal(sha256(actual),pin.current,"actual current F12 source bytes before projection");assert.equal(sha256(old),pin.old,"authentic preF12 predecessor bytes");assert.deepEqual(actual,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact registered F12 diff");assert.deepEqual(inverseSuccessorProjection(actual,row.reconstruction),old,"exact F12 predecessor inverse");return old;
}
export function protectedF12Metadata(read:(path:string)=>Buffer):SourceMetadata[] {
 const bundle=readPreF12Bundle(),byPath=new Map(combinedPreF12Metadata(bundle).map(f=>[f.path,f]));
 const paths=new Set([...protectedR8Metadata(read).map(f=>f.path),...bundle.externalImmutableFiles.map(f=>f.path),...Object.keys(R8_ROW_PINS),...Object.keys(R8_ADDED_PINS),...Object.keys(PARENT_PINS),...Object.keys(F12_ROW_PINS)]);
 return [...paths].sort().map(path=>{const f=byPath.get(path);assert.ok(f,path+": authentic inherited protection");return f;});
}
export function validateProtectedF12File(root:string,f:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(f.path)),f.sha256,f.path+": protected predecessor bytes");const stat=lstatSync(resolve(root,f.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),f.mode,f.path+": exact protected mode");
}
export function validateCurrentF12Successor(root=process.cwd(),supplied?:F12Manifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as F12Manifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as F12Manifest;validateF12Documents(manifest,authority);
 const bundle=readPreF12Bundle(),metadata=new Map(combinedPreF12Metadata(bundle).map(f=>[f.path,f])),predecessors=new Map<string,Buffer>();
 // Every live changed/added byte and mode is authenticated before any inversion.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,metadata.get(path)?.sha256);predecessors.set(path,validateF12Row(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),metadata.get(path)!.mode,path+": exact current mode");}
 for(const [path,pin]of Object.entries(F12_ADDED_PINS)){assert.equal(metadata.has(path),false);assert.equal(sha256(read(path)),pin,"actual F12 added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const prior=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,pin]of Object.entries(PARENT_PINS))assert.equal(sha256(prior(path)),pin,"unchanged R8 and earlier helper/authority/fixture");
 const files=protectedF12Metadata(prior);for(const f of files)validateProtectedF12File(root,f,prior);
 const inherited=validateCurrentR8Successor(root,undefined,prior);
 return {inherited,continuedPaths:8,addedSources:3,protectedPredecessorPaths:files.length,historicalFiles:2609,frozenExternalArtifacts:1678};
}
