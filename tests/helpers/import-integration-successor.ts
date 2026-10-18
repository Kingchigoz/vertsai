import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync,closeSync,copyFileSync,lstatSync,mkdirSync,mkdtempSync,openSync,readFileSync,readSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,normalize,relative,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';

export interface IntegrationFile {path:string;mode:'100644'|'100755';bytes:number;sha256:string;gitBlob:string}
interface Continuation {before:IntegrationFile;current:IntegrationFile;inverse:IntegrationFile}
interface IntegrationPins {version:1;base:{commit:string;gitTree:string;count:number;closureSha256:string;self:IntegrationFile[]};reviewedSource:IntegrationFile;authorization:IntegrationFile;continued:Continuation[];added:IntegrationFile[];artifacts:IntegrationFile[];releasedTests:Record<string,{sourceSha256:string;leafNames:string[]}>;pendingAcceptance:{path:string;status:'pending-acceptance';reason:string}[];helperSha256:string}
interface OldPins {unchanged:IntegrationFile[];continued:{current:IntegrationFile}[];added:IntegrationFile[]}
export interface IntegrationIO {read?:(path:string)=>Buffer|undefined;stat?:(path:string)=>{mode:number;isFile():boolean;isSymbolicLink():boolean};paths?:()=>string[]}
const ROOT=fileURLToPath(new URL('../..',import.meta.url));
export const RELEASED_COMMIT='4ccc7217dc145b19af768dc6c7c6eb2df33421c5';
const RELEASED_TREE='b4f3470c56d82bdf3813b6d6c09a577b7775ad33';
/** sophia-fix-001: exact reviewed-source-sophia-fix-001 sha256 from the clean registration commit. */
const APPROVED_SOURCE_SHA='90113a6214f7deed808004d61f660bc9eadfac6a44ff65c00fc3766e1f9032fb';
const V15_RC_FIX1_SOURCE_SHA='953eeab33197f8dda5aa290055f64ca64f37d8aa48e6f05387b7616f076c10af',V15_RC_FIX1_AUTHORITY_SHA='3219bbec08424dfb8e4a5d25a3023ec4ab055b51b51e6ead51c33d6308b26679';
const V15_RC_SOURCE_SHA='ef55b4e5073b4598534e4ed3effb604dcadb4a5b9c58ac3957843cb98fa76ea4',V15_RC_AUTHORITY_SHA='33e66fead27fa0a946bd7214b86343873575564e00b65fbf666ae5c1512cb32d';
const V15_FIX1_SOURCE_SHA='be15ae782f28b737d0d1932e45a01520cbacc240203e73e9458e4d43dbf8446b',V15_FIX1_AUTHORITY_SHA='1f2de76f987d5d1b18de9dca9f5433dce77b787dd579285ef40e67e2776af06e';
const V15_SOURCE_SHA='5bfb7cf31eb0a8b3303873b4dfb18b850ada50eb9029902dfe2ad4efac5fed8a',V15_AUTHORITY_SHA='79d79129d63a325f12c0ada59610715a737d60d2b3a08b74442b609befc53d43';
const V14_SOURCE_SHA='9490b17660d8a11a2c36230f4ee094172885bc8d5a9422c6bf007ceecef4726d',V14_AUTHORITY_SHA='0f2b67baf2a1cdf0b38f2748f60fec9f9528d6f603574c0787258ea508b6530a';
const V13_SOURCE_SHA='3f81513a788c69405ac55552aa41802b005c96421da455b21dcbb75addc912b1',V13_AUTHORITY_SHA='f3659efef7a5d985ec24db7acf8d9509014ee7d79a26efee64b4d42cfe7e8cb9';
const V12_SOURCE_SHA='e2a59ba6fa725037ff129f3ede5aa818017c68b56cd8a877041ca9ea1f540d78',V12_AUTHORITY_SHA='eeb1e8f4210d58bd4d19d96e6db8c1678eb5624d60b7230a8f46a16276eb49b7';
const V11_SOURCE_SHA='5cb4b4af4837ac72b31a008dac8025a6c14d33e48d2f3d47a4fffade953d4fb4',V11_AUTHORITY_SHA='097a1e70fe5d57e5d6e35ca62fac30541b0016f40e7a5c4bb839c5065485720d';
const V10_SOURCE_SHA='d504db91f416d19617732626f11a49248fa787548f80879a1b67ae65e7933510',V10_AUTHORITY_SHA='c13a3e83ff8b33a3af926efcb8de0b2ebdf4425156c7c3b4c8051733c023a713';
const V9_SOURCE_SHA='6619fd2db39504c5452cd1f15bfb4b33eefd52bc9841a2861faf35eb44d405bd',V9_AUTHORITY_SHA='22648ddc7258532d9ffe724e1b664881e3418e0cdd3fab0ad6977554b3b5ed8f';
const V8_SOURCE_SHA='81e555bf5432e9dfe0ede14f9ab711e9ea29fb1b9592635f76618b9b9afa209f',V8_AUTHORITY_SHA='6d329aefbf7ecc5be17e2203c8c98a09d3b437b9247964c02c52f36620fe355d';
const V7_SOURCE_SHA='99b20d09c405ffc1276d4d8d8cb2779ae6798a32794d156691b0a39d3465e064',V7_AUTHORITY_SHA='c863c74e01d84c554c0a787f0f498acfd00e5ab19ca98a8b77961e80cb4df975';
const V6_SOURCE_SHA='5f36b1c78c437459d24050677f623f52f0df1312bd028d3349a295dd31e37dba',V6_AUTHORITY_SHA='b75b10d8ef5502d875aafb9ad11a850172fa232e99d6b832d657d00c7be27cda';
const V5_SOURCE_SHA='23236783e8a7780e36286367bed1e9b10bdccc33126438a6728ad2f971bc3f7a',V5_AUTHORITY_SHA='b50c8205fc231b59ba85dedf32fc8572655ba45609460092a19c79edc679cc0b';
const V4_SOURCE_SHA='38a0b47d4ad79e3b8ed27fc3c1635120c562521ba54edebfe40a2635012f1061',V4_AUTHORITY_SHA='c6b31937dd6c06aa2862389c6a69e3e1cb598eb8a16670af873e00b59d596f94';
const V3_SOURCE_SHA='cf5cd3fca02386e78ba1ecf6ee308bb70557793314bd4e5191dc4bf1d7efd5ec',V3_AUTHORITY_SHA='7fe384bf43e3ec6c26b61475ab15911ef3a23fc10471bbb08e3ca5581834a360';
/** v4: registered by path only (bytes unpinned) until the futures-fix step pins it. Only this exact list is accepted. */
export const PENDING_ACCEPTANCE=[] as const; // v6: TD01 pinned; no pending allowance remains
export const V4_CONTINUED=146,V4_ADDED=169,V4_SOURCE=306; // sophia-fix-001: exact reviewed current source inventory
const PREFIX='.agent/import-integration-successor/';
const HELPER='tests/helpers/import-integration-successor.ts',FIXTURE='tests/fixtures/import-integration-successor-hashes.json',AUTHORITY=PREFIX+'AUTHORITY.json';
const SELF=[HELPER,FIXTURE,AUTHORITY];
const OLD_SELF={
 'tests/helpers/release-change-successor.ts':'88868f7456478609344d906f1e69b20e73a57b31e0c24baebb58af3e43954cdf',
 'tests/fixtures/release-change-successor-hashes.json':'841337e235e9367d809b98cdbd41125639428a5671ab1f8ee49cfe4e2a41aac3',
 '.agent/release-change-successor/AUTHORITY.json':'841337e235e9367d809b98cdbd41125639428a5671ab1f8ee49cfe4e2a41aac3',
} as const;
export const RELEASED_TESTS=['tests/accounts-1440-successor.test.ts','tests/accounts-grid-successor.test.ts','tests/accounts-name-successor.test.ts','tests/checkpoint-storage-successor.test.ts','tests/trade-overview-presentation-successor.test.ts','tests/trades-f08-successor.test.ts','tests/trades-f12-successor.test.ts','tests/trades-r8-successor.test.ts','tests/release-change-successor.test.ts'] as const;
const REPORTER='.agent/trades-checkpoint-successor/reporter.mjs';
const ENVIRONMENT={NODE_ENV:'test',NODE_DISABLE_COLORS:'1',NODE_NO_WARNINGS:'1',PATH:'/usr/bin:/bin:/usr/sbin:/sbin'} as const;
const PERMISSION_EXCEPTIONS=new Set(['public/brand/team-king-logo.webp','public/brand/team-nora-logo.webp','public/brand/team-sophia.webp','public/brand/team-theo-logo.webp']);
export const integrationHash=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
const exact=(actual:unknown,expected:unknown,label:string)=>assert.ok(isDeepStrictEqual(actual,expected),label);
const ordered=(files:readonly IntegrationFile[],label:string)=>{const paths=files.map(f=>f.path);exact(paths,[...paths].sort(),label+': order');assert.equal(new Set(paths).size,paths.length,label+': unique');files.forEach(validateRecord);};
export const integrationCanonical=(files:readonly IntegrationFile[])=>integrationHash(files.map(f=>`${f.path}\t${f.mode}\t${f.bytes}\t${f.sha256}\t${f.gitBlob}\n`).join(''));
function safe(path:string):void{assert.ok(typeof path==='string'&&path.length>0&&!path.startsWith('/')&&!path.includes('\\')&&!path.includes('\0'),'integration: unsafe path');assert.ok(!path.split('/').some(p=>['','.','..','.git','.next','node_modules'].includes(p)||p.startsWith('.env')&&p!=='.env.example'||/(?:credentials|service[-_]?account|firebase-adminsdk|\.pem$|\.tsbuildinfo$)/i.test(p)),path+': private/generated path');}
function keys(object:object,names:string[],label:string):void{exact(Object.keys(object).sort(),names.sort(),label+': closed keys');}
function validateRecord(file:IntegrationFile):void{keys(file,['path','mode','bytes','sha256','gitBlob'],'file');safe(file.path);assert.ok(['100644','100755'].includes(file.mode),file.path+': mode');assert.ok(Number.isSafeInteger(file.bytes)&&file.bytes>=0,file.path+': bytes');assert.match(file.sha256,/^[a-f0-9]{64}$/);assert.match(file.gitBlob,/^[a-f0-9]{40}$/);}
export function validateIntegrationFile(directory:string,file:IntegrationFile,io:IntegrationIO={}):void{
 validateRecord(file);const target=resolve(directory,file.path),stat=io.stat?.(file.path)??lstatSync(target);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),file.path+': regular file required');
 const mode=stat.mode&0o777;assert.ok(mode===parseInt(file.mode.slice(-3),8)||file.mode==='100644'&&mode===0o600&&PERMISSION_EXCEPTIONS.has(file.path),file.path+': mode');
 const supplied=io.read?.(file.path);let length=0;const sha=createHash('sha256'),blob=createHash('sha1').update(`blob ${file.bytes}\0`);
 if(supplied!==undefined){length=supplied.length;sha.update(supplied);blob.update(supplied);}else{const fd=openSync(target,'r'),buffer=Buffer.allocUnsafe(1024*1024);try{for(;;){const n=readSync(fd,buffer,0,buffer.length,null);if(!n)break;length+=n;sha.update(buffer.subarray(0,n));blob.update(buffer.subarray(0,n));}}finally{closeSync(fd);}}
 assert.equal(length,file.bytes,file.path+': byte length');assert.equal(sha.digest('hex'),file.sha256,file.path+': SHA256');assert.equal(blob.digest('hex'),file.gitBlob,file.path+': Git blob');
}
function sourcePaths(directory:string):string[]{const paths:string[]=[];function walk(local:string):void{for(const name of readdirSync(resolve(directory,local)).sort()){const path=local?`${local}/${name}`:name;if(!local&&path==='node_modules'){const stat=lstatSync(resolve(directory,path));assert.ok(stat.isDirectory()||stat.isSymbolicLink(),'node_modules: dependency directory');assert.equal(realpathSync(resolve(directory,path)),realpathSync(resolve(ROOT,'node_modules')),'node_modules: exact dependency target');continue;}if(!local&&path==='.next')continue;if(!local&&['.git','.env.local','next-env.d.ts','tsconfig.tsbuildinfo'].includes(path)||name==='.DS_Store')continue;safe(path);const stat=lstatSync(resolve(directory,path));assert.ok(!stat.isSymbolicLink(),path+': unexpected symlink');if(stat.isDirectory())walk(path);else{assert.ok(stat.isFile(),path+': regular source required');paths.push(path);}}}walk('');return paths.sort();}
function helperDigest(bytes:Buffer):string{const source=bytes.toString(),begin='// BEGIN IMPORT INTEGRATION LITERAL\n',end='// END IMPORT INTEGRATION LITERAL\n',start=source.indexOf(begin),finish=source.indexOf(end);assert.ok(start>=0&&finish>start,'helper: literal boundaries');assert.equal(source.indexOf(begin,start+1),-1,'helper: unique start');assert.equal(source.indexOf(end,finish+1),-1,'helper: unique end');return integrationHash(source.slice(0,start)+'// IMPORT INTEGRATION SELF REFERENCE\n'+source.slice(finish+end.length));}
function baseFiles(directory:string,io:IntegrationIO):IntegrationFile[]{
 exact(IMPORT_INTEGRATION_PINS.base.self.map(f=>f.path).sort(),Object.keys(OLD_SELF).sort(),'released: exact old self');
 for(const file of IMPORT_INTEGRATION_PINS.base.self){assert.equal(file.sha256,OLD_SELF[file.path as keyof typeof OLD_SELF],file.path+': immutable old self');validateIntegrationFile(directory,file,io);}
 const old=JSON.parse((io.read?.('tests/fixtures/release-change-successor-hashes.json')??readFileSync(resolve(directory,'tests/fixtures/release-change-successor-hashes.json'))).toString()) as OldPins;
 const files=[...old.unchanged,...old.continued.map(r=>r.current),...old.added,...IMPORT_INTEGRATION_PINS.base.self].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);ordered(files,'released closure');assert.equal(files.length,IMPORT_INTEGRATION_PINS.base.count,'released: count');assert.equal(integrationCanonical(files),IMPORT_INTEGRATION_PINS.base.closureSha256,'released: exact closure');return files;
}
export function inverseIntegrationBytes(current:Buffer,input:unknown,before:IntegrationFile):Buffer{
 assert.ok(input&&typeof input==='object'&&!Array.isArray(input),'inverse: object');keys(input,['prefixBytes','suffixBytes','oldMiddle','newMiddle'],'inverse');const diff=input as {prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string};
 assert.ok(Number.isSafeInteger(diff.prefixBytes)&&diff.prefixBytes>=0&&Number.isSafeInteger(diff.suffixBytes)&&diff.suffixBytes>=0&&diff.prefixBytes+diff.suffixBytes<=current.length,'inverse: bounds');assert.equal(typeof diff.oldMiddle,'string');assert.equal(typeof diff.newMiddle,'string');
 const old=Buffer.from(diff.oldMiddle,'base64'),next=Buffer.from(diff.newMiddle,'base64');assert.ok(old.toString('base64')===diff.oldMiddle,'inverse: canonical old bytes');assert.ok(next.toString('base64')===diff.newMiddle,'inverse: canonical new bytes');const end=current.length-diff.suffixBytes;assert.ok(current.subarray(diff.prefixBytes,end).equals(next),'inverse: exact current middle');const restored=Buffer.concat([current.subarray(0,diff.prefixBytes),old,current.subarray(end)]);assert.equal(restored.length,before.bytes,'inverse: released length');assert.equal(integrationHash(restored),before.sha256,'inverse: released SHA256');assert.equal(createHash('sha1').update(`blob ${restored.length}\0`).update(restored).digest('hex'),before.gitBlob,'inverse: released Git blob');return restored;
}
function v3InversePaths(read:(path:string)=>Buffer):string[]{return ['registered-v3-authority.json','registered-v4-authority.json','registered-v5-authority.json','registered-v6-authority.json','registered-v7-authority.json','registered-v8-authority.json','registered-v9-authority.json','registered-v10-authority.json','registered-v11-authority.json','registered-v12-authority.json','registered-v13-authority.json','registered-v14-authority.json','registered-v15-authority.json','registered-v15-fix1-authority.json','registered-v15-rc-authority.json'].flatMap(name=>(JSON.parse(read(PREFIX+'history/'+name).toString()) as {continued:{inverse:IntegrationFile}[]}).continued.map(r=>r.inverse.path));}
/** Pending acceptance: exact hardcoded path list, closed keys, regular non-symlink file, never also registered or self. Bytes deliberately unpinned. */
export function validatePending(directory:string,pins:IntegrationPins,io:IntegrationIO):void{exact(pins.pendingAcceptance.map(p=>p.path),[...PENDING_ACCEPTANCE],'pending: exact acceptance list');for(const row of pins.pendingAcceptance){keys(row,['path','status','reason'],'pending');safe(row.path);assert.equal(row.status,'pending-acceptance',row.path+': pending status');assert.ok(typeof row.reason==='string'&&row.reason.length>0,row.path+': pending reason');assert.ok(!SELF.includes(row.path)&&!pins.added.some(f=>f.path===row.path)&&!pins.continued.some(r=>r.current.path===row.path)&&!pins.artifacts.some(f=>f.path===row.path),row.path+': pending must not be pinned');const stat=io.stat?.(row.path)??lstatSync(resolve(directory,row.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink(),row.path+': pending regular file');}}
/** Exact approved current closure; no runtime Git lookup, regeneration, or historical repinning. */
export function validateCurrentImportIntegration(directory=ROOT,io:IntegrationIO={}):IntegrationFile[]{
 const read=(path:string)=>io.read?.(path)??readFileSync(resolve(directory,path));
 for(const path of SELF){const stat=io.stat?.(path)??lstatSync(resolve(directory,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink(),path+': regular file');assert.equal(stat.mode&0o777,0o644,path+': mode');}
 assert.equal(helperDigest(read(HELPER)),IMPORT_INTEGRATION_PINS.helperSha256,HELPER+': normalized helper SHA256');
 for(const path of [FIXTURE,AUTHORITY]){exact(JSON.parse(read(path).toString()),IMPORT_INTEGRATION_PINS,path+': exact literal authority');assert.ok(read(path).toString()===JSON.stringify(IMPORT_INTEGRATION_PINS,null,2)+'\n',path+': canonical authority bytes');}
 const pins=IMPORT_INTEGRATION_PINS;keys(pins,['version','base','reviewedSource','authorization','continued','added','artifacts','releasedTests','pendingAcceptance','helperSha256'],'integration pins');assert.equal(pins.version,1);keys(pins.base,['commit','gitTree','count','closureSha256','self'],'released base');assert.equal(pins.base.commit,RELEASED_COMMIT,'released: fixed approved commit');assert.equal(pins.base.gitTree,RELEASED_TREE,'released: exact approved tree');assert.equal(pins.reviewedSource.sha256,APPROVED_SOURCE_SHA,'reviewed: fixed approved source manifest');
 const baseline=baseFiles(directory,io),old=new Map(baseline.map(f=>[f.path,f]));
 ordered(pins.added,'integration added');ordered(pins.artifacts,'integration artifacts');ordered(pins.continued.map(r=>r.current),'integration continued');
 const continuations=new Map(pins.continued.map(r=>[r.current.path,r]));assert.equal(continuations.size,V4_CONTINUED,'integration: exactly 137 reviewed Sophia continuations and nine dispatchers');assert.equal(pins.added.length,V4_ADDED,'integration: exactly 169 reviewed Sophia additions');
 const artifactMap=new Map(pins.artifacts.map(f=>[f.path,f]));exact(pins.reviewedSource,artifactMap.get(pins.reviewedSource.path),'reviewed: exact artifact metadata');exact(pins.authorization,artifactMap.get(pins.authorization.path),'authorization: exact artifact metadata');
 const requiredArtifacts=['docs/import-integration-checkpoint.md','scripts/import-integration-successor.py','tests/import-integration-successor.test.ts',pins.reviewedSource.path,pins.authorization.path,PREFIX+'history/reviewed-source.json',PREFIX+'history/authorization.txt',PREFIX+'history/reviewed-source-v2.json',PREFIX+'history/authorization-v2.txt',PREFIX+'history/registered-v2-authority.json',PREFIX+'history/registration-v3.json',PREFIX+'history/reviewed-source-v3.json',PREFIX+'history/authorization-v3.txt',PREFIX+'history/registered-v3-authority.json',PREFIX+'history/registration-v4.json',PREFIX+'history/superseded-v4.json',PREFIX+'history/reviewed-source-v4.json',PREFIX+'history/authorization-v4.txt',PREFIX+'history/registered-v4-authority.json',PREFIX+'history/registration-v5.json',PREFIX+'history/reviewed-source-v5.json',PREFIX+'history/authorization-v5.txt',PREFIX+'history/registered-v5-authority.json',PREFIX+'history/registration-v6.json',PREFIX+'history/superseded-v6.json',PREFIX+'history/reviewed-source-v6.json',PREFIX+'history/authorization-v6.txt',PREFIX+'history/registered-v6-authority.json',PREFIX+'history/registration-v7.json',PREFIX+'history/supersession-v7.json',PREFIX+'history/reviewed-source-v7.json',PREFIX+'history/authorization-v7.txt',PREFIX+'history/registered-v7-authority.json',PREFIX+'history/registration-v8.json',PREFIX+'history/approvals-v8.json',PREFIX+'history/reviewed-source-v8.json',PREFIX+'history/authorization-v8.txt',PREFIX+'history/registered-v8-authority.json',PREFIX+'history/registration-v9.json',PREFIX+'history/approvals-v9.json',PREFIX+'history/reviewed-source-v9.json',PREFIX+'history/authorization-v9.txt',PREFIX+'history/registered-v9-authority.json',PREFIX+'history/registration-v10.json',PREFIX+'history/approvals-v10.json',PREFIX+'history/reviewed-source-v10.json',PREFIX+'history/authorization-v10.txt',PREFIX+'history/registered-v10-authority.json',PREFIX+'history/registration-v11.json',PREFIX+'history/approvals-v11.json',PREFIX+'history/reviewed-source-v11.json',PREFIX+'history/authorization-v11.txt',PREFIX+'history/registered-v11-authority.json',PREFIX+'history/registration-v12.json',PREFIX+'history/approvals-v12.json',PREFIX+'history/reviewed-source-v12.json',PREFIX+'history/authorization-v12.txt',PREFIX+'history/registered-v12-authority.json',PREFIX+'history/registration-v13.json',PREFIX+'history/approvals-v13.json',PREFIX+'history/reviewed-source-v13.json',PREFIX+'history/authorization-v13.txt',PREFIX+'history/registered-v13-authority.json',PREFIX+'history/registration-v14.json',PREFIX+'history/approvals-v14.json',PREFIX+'history/reviewed-source-v14.json',PREFIX+'history/authorization-v14.txt',PREFIX+'history/registered-v14-authority.json',PREFIX+'history/registration-v15.json',PREFIX+'history/approvals-v15.json',PREFIX+'history/reviewed-source-v15.json',PREFIX+'history/authorization-v15.txt',PREFIX+'history/registered-v15-authority.json',PREFIX+'history/reviewed-source-v15-fix1.json',PREFIX+'history/authorization-v15-fix1.txt',PREFIX+'history/registration-v15-fix1.json',PREFIX+'history/approvals-v15-fix1.json',PREFIX+'history/registered-v15-fix1-authority.json',PREFIX+'history/reviewed-source-v15-rc.json',PREFIX+'history/authorization-v15-rc.txt',PREFIX+'history/registration-v15-rc.json',PREFIX+'history/approvals-v15-rc.json',PREFIX+'history/registered-v15-rc-authority.json',PREFIX+'history/registration-v15-rc-fix1.json',PREFIX+'history/approvals-v15-rc-fix1.json',...v3InversePaths(read),...pins.continued.map(r=>r.inverse.path)];requiredArtifacts.push(PREFIX+'history/reviewed-source-v15-rc-fix1.json',PREFIX+'history/authorization-v15-rc-fix1.txt',PREFIX+'history/registration-v15-rc-fix1.json',PREFIX+'history/approvals-v15-rc-fix1.json',PREFIX+'history/registered-v15-rc-fix1-authority.json',PREFIX+'history/registration-sophia-fix-001.json',PREFIX+'history/approvals-sophia-fix-001.json');exact(pins.artifacts.map(f=>f.path),[...new Set(requiredArtifacts)].sort(),'integration: exact declared layer artifacts');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source.json')?.sha256,'3d4dc736b9560b544ee4fc134b1db803cc52654af4608cb326f8611177d94bdd','reviewed: original inventory preserved');
 assert.equal(artifactMap.get(PREFIX+'history/authorization.txt')?.sha256,'ac9a279cf8519f69ac0fbbbe24d30e42fa35bfdd4c3805da4bccbaf9267e3f03','authorization: original evidence preserved');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v2.json')?.sha256,'3c1c83bed64fc6036e34736535ca9aae4bcde42bb8a0ed4a2e79483fdb031f85','reviewed: v2 inventory preserved');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v2.txt')?.sha256,'a17d1089c550dd53da43efc3707a272fccac6bd47e43cc55a96cc751079bc120','authorization: v2 evidence preserved');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v2-authority.json')?.sha256,'672c7fb929228717311ba188839474ea2723293202967ae07e3643b5c9420f31','authority: exact previous v2 registration');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v3.json')?.sha256,V3_SOURCE_SHA,'reviewed: v3 inventory preserved');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v3.txt')?.sha256,'150813bc69a3b90374d0f4a6d0c81e5965e827f3ce576d72e60bcda84070b425','authorization: v3 evidence preserved');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v3.json')?.sha256,'c93aab36eef358c8612ba34cc095be6df143f0e6e2451cdd2bb0a97c3ff68c8a','registration: v3 provenance preserved');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v3-authority.json')?.sha256,V3_AUTHORITY_SHA,'authority: exact previous v3 registration');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v4.json')?.sha256,V4_SOURCE_SHA,'reviewed: v4 inventory preserved');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v4.txt')?.sha256,'2d33acfb22db5e43e2164c44cfd0c3e0bf78272ddc8b8ed29ed5e1971f24a56d','authorization: v4 evidence preserved');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v4.json')?.sha256,'7c842af0997a641790acf20cf36d5e6fa42e62c03a22fab5ac6575fcf8b66c3f','registration: v4 provenance preserved');
 assert.equal(artifactMap.get(PREFIX+'history/superseded-v4.json')?.sha256,'30bc690eef1a9e83bd7bb42fdcd53bb1fe7eb7f2be72f9279b8b4b309832e652','superseded: v4 record preserved');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v4-authority.json')?.sha256,V4_AUTHORITY_SHA,'authority: exact previous v4 registration');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v5.json')?.sha256,V5_SOURCE_SHA,'reviewed: v5 inventory preserved');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v5.txt')?.sha256,'396b5f3ab0a10c1a83cabe822f76da9c14616671ef0e25e12494f26d1e4373f3','authorization: v5 evidence preserved');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v5.json')?.sha256,'700a81567e9484581b7effd48064d41139180ae0c7b8e2d0bf7895f4d7c6610f','registration: v5 provenance preserved');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v5-authority.json')?.sha256,V5_AUTHORITY_SHA,'authority: exact previous v5 registration');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v6.json')?.sha256,'5f36b1c78c437459d24050677f623f52f0df1312bd028d3349a295dd31e37dba','v6 history preserved: reviewed-source-v6.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v6.txt')?.sha256,'6dff781ea65dd29e5fa07b3c02bc912129b50104e71098b35fdf3a7c06eeafaa','v6 history preserved: authorization-v6.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v6.json')?.sha256,'fd4135edda92f6490b2a881b6268ed1e8c30556027cdb944697ac5e43d88dcfc','v6 history preserved: registration-v6.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v6-authority.json')?.sha256,'b75b10d8ef5502d875aafb9ad11a850172fa232e99d6b832d657d00c7be27cda','v6 history preserved: registered-v6-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/superseded-v6.json')?.sha256,'3bf11c886624809c4fdcd3d4c986957bbe00a8790b356d291ec4fe1ab0c9dc28','v6 history preserved: superseded-v6.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v7.json')?.sha256,'99b20d09c405ffc1276d4d8d8cb2779ae6798a32794d156691b0a39d3465e064','v7 history preserved: reviewed-source-v7.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v7.txt')?.sha256,'6da6d3fa634644519e631041afaea3ea0b438ffdc22678d1498e9c4bf08ac001','v7 history preserved: authorization-v7.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v7.json')?.sha256,'255191931e806b57c4895f58b8137023c4a4b75afa5f5b998b1e57861c2c969e','v7 history preserved: registration-v7.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v7-authority.json')?.sha256,'c863c74e01d84c554c0a787f0f498acfd00e5ab19ca98a8b77961e80cb4df975','v7 history preserved: registered-v7-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/supersession-v7.json')?.sha256,'a52b9c1ea17fbef1acecb2617add66931751766524aa03986e4e508fe043db54','v7 history preserved: supersession-v7.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v8.json')?.sha256,'81e555bf5432e9dfe0ede14f9ab711e9ea29fb1b9592635f76618b9b9afa209f','v8 history preserved: reviewed-source-v8.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v8.txt')?.sha256,'b6cc8417236d4728c2a82f060066b106756b9c3d7a0049b983651e2ab1148a06','v8 history preserved: authorization-v8.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v8.json')?.sha256,'0c88902ba51b2a46aa6145ff9a653358f903cc3834519cfe11b62207a73bdcd3','v8 history preserved: registration-v8.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v8-authority.json')?.sha256,'6d329aefbf7ecc5be17e2203c8c98a09d3b437b9247964c02c52f36620fe355d','v8 history preserved: registered-v8-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v8.json')?.sha256,'96f08e5b77a9e9cd50d1843d481b484e3d44b04e97f5569bfe5f38dc47354864','v8 history preserved: approvals-v8.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v9.json')?.sha256,'6619fd2db39504c5452cd1f15bfb4b33eefd52bc9841a2861faf35eb44d405bd','v9 history preserved: reviewed-source-v9.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v9.txt')?.sha256,'c4f7a384c1559bc72a9dcd095280a8f233de4fdd35ba0572ee6ebcb36194e43b','v9 history preserved: authorization-v9.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v9.json')?.sha256,'199a3e27b4da7ec0e1d6444723849a4255ef7ab431b64d1d595c04fbc87515d7','v9 history preserved: registration-v9.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v9-authority.json')?.sha256,'22648ddc7258532d9ffe724e1b664881e3418e0cdd3fab0ad6977554b3b5ed8f','v9 history preserved: registered-v9-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v9.json')?.sha256,'ad0d3176059c607d4002c76e75131b5677f7985c4a76ac32f4ca13635be966cf','v9 history preserved: approvals-v9.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v10.json')?.sha256,'d504db91f416d19617732626f11a49248fa787548f80879a1b67ae65e7933510','v10 history preserved: reviewed-source-v10.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v10.txt')?.sha256,'3bafc5574776472da4da64a300678edc4b2cf9abe3c0b63f1af577bc3945c7c8','v10 history preserved: authorization-v10.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v10.json')?.sha256,'0892f78b788fe23c50f2934f7115f19ef8128a3160c0d58b3ff18519a25556f1','v10 history preserved: registration-v10.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v10-authority.json')?.sha256,'c13a3e83ff8b33a3af926efcb8de0b2ebdf4425156c7c3b4c8051733c023a713','v10 history preserved: registered-v10-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v10.json')?.sha256,'d34b6ee7aa03b1af435d8ba979e250f16b6f536169237db4634383208943448c','v10 history preserved: approvals-v10.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v11.json')?.sha256,'5cb4b4af4837ac72b31a008dac8025a6c14d33e48d2f3d47a4fffade953d4fb4','v11 history preserved: reviewed-source-v11.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v11.txt')?.sha256,'f75c6d316f5accf36896a4f2b7ee9d27c955c0f58d3ca6fafeb37cd96167a25f','v11 history preserved: authorization-v11.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v11.json')?.sha256,'a83b53d8655274c3fe5013701753c118887709df86bbaaac9cbeca75bc4a71de','v11 history preserved: registration-v11.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v11-authority.json')?.sha256,'097a1e70fe5d57e5d6e35ca62fac30541b0016f40e7a5c4bb839c5065485720d','v11 history preserved: registered-v11-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v11.json')?.sha256,'82e0230e97d6da4f958c283b0234a856d731107b735f2ece49caa434821d21b4','v11 history preserved: approvals-v11.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v12.json')?.sha256,'e2a59ba6fa725037ff129f3ede5aa818017c68b56cd8a877041ca9ea1f540d78','v12 history preserved: reviewed-source-v12.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v12.txt')?.sha256,'6245824c6e740b7fc40bb067b614fa582e75e0ebacbf954e3bd554926522c8e4','v12 history preserved: authorization-v12.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v12.json')?.sha256,'77d114feb5d92e1467b1a2d8d74e4680fddd1b27765d964e5309cc26b13d9e71','v12 history preserved: registration-v12.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v12-authority.json')?.sha256,'eeb1e8f4210d58bd4d19d96e6db8c1678eb5624d60b7230a8f46a16276eb49b7','v12 history preserved: registered-v12-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v12.json')?.sha256,'5e2e7b71c69e9ba586d30e93265a13b2ceee4f32e01d9c83263fe7d5d2b0bf4e','v12 history preserved: approvals-v12.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v13.json')?.sha256,'3f81513a788c69405ac55552aa41802b005c96421da455b21dcbb75addc912b1','v13 history preserved: reviewed-source-v13.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v13.txt')?.sha256,'59b48a9526677886273bc99ce5c70cd270561f77de2f666a01c733da2f541fc7','v13 history preserved: authorization-v13.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v13.json')?.sha256,'c08459864ad711b1b9a7a2c996781826122024b597523f842b2947e6dd9813b9','v13 history preserved: registration-v13.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v13-authority.json')?.sha256,'f3659efef7a5d985ec24db7acf8d9509014ee7d79a26efee64b4d42cfe7e8cb9','v13 history preserved: registered-v13-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v13.json')?.sha256,'91b1c10fda8d47ec6670a5beec42ac57cecdcc20eab5f58e8ee2051571b22718','v13 history preserved: approvals-v13.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v14.json')?.sha256,'9490b17660d8a11a2c36230f4ee094172885bc8d5a9422c6bf007ceecef4726d','v14 history preserved: reviewed-source-v14.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v14.txt')?.sha256,'82cf23324ed02e2faba734dedd20d79cfb68b65321e87632fd932b9b5b438400','v14 history preserved: authorization-v14.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v14.json')?.sha256,'d78b50360c307327ba1868b00dc1d874110825e5ab9f65e349a0b631658b9d07','v14 history preserved: registration-v14.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v14-authority.json')?.sha256,'0f2b67baf2a1cdf0b38f2748f60fec9f9528d6f603574c0787258ea508b6530a','v14 history preserved: registered-v14-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v14.json')?.sha256,'82a1f2ceb64be3bcf9b990e172ea6c22785639f58431d51ae872a78807a69526','v14 history preserved: approvals-v14.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v15.json')?.sha256,'5bfb7cf31eb0a8b3303873b4dfb18b850ada50eb9029902dfe2ad4efac5fed8a','v15 history preserved: reviewed-source-v15.json');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v15.txt')?.sha256,'0b35b5ef0a3d2f5521d70703ed6830144e1688df206b05c0c8ee644c519307e8','v15 history preserved: authorization-v15.txt');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v15.json')?.sha256,'6db0f8bbd1b3fbc554b6c0995056126fa249f819e2a58908a4f3cd4425077f4b','v15 history preserved: registration-v15.json');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v15-authority.json')?.sha256,'79d79129d63a325f12c0ada59610715a737d60d2b3a08b74442b609befc53d43','v15 history preserved: registered-v15-authority.json');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v15.json')?.sha256,'2c44a458a50f60fcaaa4a5f339bd271c62db39b4a43242ae3e0d63504680b260','v15 history preserved: approvals-v15.json');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v15-fix1.json')?.sha256,V15_FIX1_SOURCE_SHA,'v15-fix1 history preserved: reviewed source');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v15-fix1.txt')?.sha256,'6b3e0ed1ccaee5cd500877a9b51ecd1bbb9e31d5a9b94c41d8f32579ad8d8358','v15-fix1 history preserved: authorization');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v15-fix1.json')?.sha256,'7b0ad4f7757bbc4f8236b1d55a353cc203d9dac2d91792f08054686492beaad5','v15-fix1 history preserved: registration');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v15-fix1.json')?.sha256,'3279ea171e047d81121aac0e01cb9c4f3d2be948c6a64f150a36e731337eefe3','v15-fix1 history preserved: approvals');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v15-fix1-authority.json')?.sha256,V15_FIX1_AUTHORITY_SHA,'v15-fix1 history preserved: authority');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v15-rc.json')?.sha256,V15_RC_SOURCE_SHA,'v15-rc history preserved: reviewed source');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v15-rc.txt')?.sha256,'80b9a72ede169074dd9a910976171892f68bfb9f3cc675c89ac3ab109abd781d','v15-rc history preserved: authorization');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v15-rc.json')?.sha256,'f49d3e2aae261a78fe636f3de8b40cc8e86e81f2478bb80cbe2fc2e5c6c87d4f','v15-rc history preserved: registration');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v15-rc.json')?.sha256,'1fc95fde52505fc3b46a83607bfdb701160cd051651ea7bffe76e580ce8005f0','v15-rc history preserved: approvals');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v15-rc-authority.json')?.sha256,V15_RC_AUTHORITY_SHA,'v15-rc history preserved: authority');
 assert.equal(artifactMap.get(PREFIX+'history/reviewed-source-v15-rc-fix1.json')?.sha256,V15_RC_FIX1_SOURCE_SHA,'v15-rc-fix1 history preserved: reviewed source');
 assert.equal(artifactMap.get(PREFIX+'history/authorization-v15-rc-fix1.txt')?.sha256,'acd84ec3fae39c1636fc970b4affd4546bf9b3c0523797c8a1f3554255f1e5c4','v15-rc-fix1 history preserved: authorization');
 assert.equal(artifactMap.get(PREFIX+'history/registration-v15-rc-fix1.json')?.sha256,'4a2d800f99c472a7481e35a057aae78d6906c92791ac7b2fdd4aebf2465b9d60','v15-rc-fix1 history preserved: registration');
 assert.equal(artifactMap.get(PREFIX+'history/approvals-v15-rc-fix1.json')?.sha256,'1c2b9b5e2fb841dba33f0980422ece2ebee7925a4e4c076afa1360c8413e3b41','v15-rc-fix1 history preserved: approvals');
 assert.equal(artifactMap.get(PREFIX+'history/registered-v15-rc-fix1-authority.json')?.sha256,V15_RC_FIX1_AUTHORITY_SHA,'v15-rc-fix1 history preserved: authority');
 const current=[...baseline.map(f=>continuations.get(f.path)?.current??f),...pins.added,...pins.artifacts];ordered([...current].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),'integration current');assert.ok(!current.some(f=>SELF.includes(f.path)),'integration: self partition');
 for(const row of pins.continued){keys(row,['before','current','inverse'],'continuation');assert.equal(row.before.path,row.current.path,'continuation: same path');exact(row.before,old.get(row.before.path),row.before.path+': exact released metadata');assert.ok(!row.before.path.startsWith('.agent/')&&!row.before.path.startsWith('tests/fixtures/'),'historical evidence immutable');assert.equal(row.inverse.path,PREFIX+'diffs/'+row.inverse.sha256+'.json','inverse: content-addressed artifact');exact(row.inverse,artifactMap.get(row.inverse.path),'inverse: exact artifact metadata');}
 for(const file of pins.added)assert.ok(!old.has(file.path),file.path+': genuinely new');
 for(const file of current)validateIntegrationFile(directory,file,io);
 for(const row of pins.continued)inverseIntegrationBytes(read(row.current.path),JSON.parse(read(row.inverse.path).toString()),row.before);
 const reviewed=JSON.parse(read(pins.reviewedSource.path).toString()) as {version:number;baseCommit:string;headCommit?:string;files:{path:string;mode:string;bytes:number;sha256:string;gitBlob:string}[]};keys(reviewed,['version','baseCommit','headCommit','files'],'reviewed');assert.match(reviewed.headCommit??'',/^[0-9a-f]{40}$/,'reviewed: recorded inventory HEAD');assert.equal(reviewed.version,1);assert.equal(reviewed.baseCommit,RELEASED_COMMIT);assert.equal(reviewed.files.length,V4_SOURCE,'reviewed: exact source count');
 const v3=JSON.parse(read(PREFIX+'history/reviewed-source-v3.json').toString()) as typeof reviewed;assert.equal(v3.files.length,45,'v3: exact historical source count');
 const previous=JSON.parse(read(PREFIX+'history/reviewed-source-v2.json').toString()) as typeof reviewed;
 exact(previous.files.map(file=>file.path),v3.files.map(file=>file.path),'v3: unchanged source membership');
 const changes=v3.files.flatMap((after,index)=>isDeepStrictEqual(after,previous.files[index])?[]:[{before:previous.files[index],after}]);
 exact(changes.map(row=>row.after.path),['components/app/import-flow/MatchStep.tsx','tests/import-flow-review-actions.test.ts','tests/import-flow-simple-matcher.test.ts'],'v3: exactly three approved copy/assertion changes');
 exact(JSON.parse(read(PREFIX+'history/registration-v3.json').toString()),{version:1,previousAuthoritySha256:'672c7fb929228717311ba188839474ea2723293202967ae07e3643b5c9420f31',previousSourceSha256:'3c1c83bed64fc6036e34736535ca9aae4bcde42bb8a0ed4a2e79483fdb031f85',currentSourceSha256:V3_SOURCE_SHA,changes},'v3: exact recorded provenance');
 const v4=JSON.parse(read(PREFIX+'history/reviewed-source-v4.json').toString()) as typeof reviewed;keys(v4,['version','baseCommit','files'],'v4 reviewed');
 const before4=new Map(v3.files.map(f=>[f.path,f])),after4=new Map(v4.files.map(f=>[f.path,f]));const changes4=[...new Set([...before4.keys(),...after4.keys()])].sort().flatMap(path=>isDeepStrictEqual(before4.get(path),after4.get(path))?[]:[{path,before:before4.get(path)??null,after:after4.get(path)??null}]);
 validatePending(directory,pins,io);
 exact(JSON.parse(read(PREFIX+'history/registration-v4.json').toString()),{version:1,previousAuthoritySha256:V3_AUTHORITY_SHA,previousSourceSha256:V3_SOURCE_SHA,currentSourceSha256:V4_SOURCE_SHA,changes:changes4,pendingAcceptance:(JSON.parse(read(PREFIX+'history/registered-v4-authority.json').toString()) as IntegrationPins).pendingAcceptance},'v4: exact recorded provenance');
 const v5=JSON.parse(read(PREFIX+'history/reviewed-source-v5.json').toString()) as typeof reviewed;const v5Authority=JSON.parse(read(PREFIX+'history/registered-v5-authority.json').toString()) as IntegrationPins;
 const before5=new Map(v4.files.map(f=>[f.path,f])),after5=new Map(v5.files.map(f=>[f.path,f]));const changes5=[...new Set([...before5.keys(),...after5.keys()])].sort().flatMap(path=>isDeepStrictEqual(before5.get(path),after5.get(path))?[]:[{path,before:before5.get(path)??null,after:after5.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v5.json').toString()),{version:1,previousAuthoritySha256:V4_AUTHORITY_SHA,previousSourceSha256:V4_SOURCE_SHA,currentSourceSha256:V5_SOURCE_SHA,headCommit:v5.headCommit,changes:changes5,pendingAcceptance:v5Authority.pendingAcceptance},'v5: exact recorded provenance');
 const v6=JSON.parse(read(PREFIX+'history/reviewed-source-v6.json').toString()) as typeof reviewed;const v6Authority=JSON.parse(read(PREFIX+'history/registered-v6-authority.json').toString()) as IntegrationPins;
 const before6=new Map(v5.files.map(f=>[f.path,f])),after6=new Map(v6.files.map(f=>[f.path,f]));const changes6=[...new Set([...before6.keys(),...after6.keys()])].sort().flatMap(path=>isDeepStrictEqual(before6.get(path),after6.get(path))?[]:[{path,before:before6.get(path)??null,after:after6.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v6.json').toString()),{version:1,previousAuthoritySha256:V5_AUTHORITY_SHA,previousSourceSha256:V5_SOURCE_SHA,currentSourceSha256:V6_SOURCE_SHA,headCommit:v6.headCommit,changes:changes6,pendingAcceptance:v6Authority.pendingAcceptance},'v6: exact recorded provenance');
 const v7=JSON.parse(read(PREFIX+'history/reviewed-source-v7.json').toString()) as typeof reviewed;const v7Authority=JSON.parse(read(PREFIX+'history/registered-v7-authority.json').toString()) as IntegrationPins;
 const before7=new Map(v6.files.map(f=>[f.path,f])),after7=new Map(v7.files.map(f=>[f.path,f]));const changes7=[...new Set([...before7.keys(),...after7.keys()])].sort().flatMap(path=>isDeepStrictEqual(before7.get(path),after7.get(path))?[]:[{path,before:before7.get(path)??null,after:after7.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v7.json').toString()),{version:1,previousAuthoritySha256:V6_AUTHORITY_SHA,previousSourceSha256:V6_SOURCE_SHA,currentSourceSha256:V7_SOURCE_SHA,headCommit:v7.headCommit,changes:changes7,pendingAcceptance:v7Authority.pendingAcceptance},'v7: exact recorded provenance');
 const v8=JSON.parse(read(PREFIX+'history/reviewed-source-v8.json').toString()) as typeof reviewed;const v8Authority=JSON.parse(read(PREFIX+'history/registered-v8-authority.json').toString()) as IntegrationPins;
 const before8=new Map(v7.files.map(f=>[f.path,f])),after8=new Map(v8.files.map(f=>[f.path,f]));const changes8=[...new Set([...before8.keys(),...after8.keys()])].sort().flatMap(path=>isDeepStrictEqual(before8.get(path),after8.get(path))?[]:[{path,before:before8.get(path)??null,after:after8.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v8.json').toString()),{version:1,previousAuthoritySha256:V7_AUTHORITY_SHA,previousSourceSha256:V7_SOURCE_SHA,currentSourceSha256:V8_SOURCE_SHA,headCommit:v8.headCommit,changes:changes8,pendingAcceptance:v8Authority.pendingAcceptance},'v8: exact recorded provenance');
 const v9=JSON.parse(read(PREFIX+'history/reviewed-source-v9.json').toString()) as typeof reviewed;const v9Authority=JSON.parse(read(PREFIX+'history/registered-v9-authority.json').toString()) as IntegrationPins;
 const before9=new Map(v8.files.map(f=>[f.path,f])),after9=new Map(v9.files.map(f=>[f.path,f]));const changes9=[...new Set([...before9.keys(),...after9.keys()])].sort().flatMap(path=>isDeepStrictEqual(before9.get(path),after9.get(path))?[]:[{path,before:before9.get(path)??null,after:after9.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v9.json').toString()),{version:1,previousAuthoritySha256:V8_AUTHORITY_SHA,previousSourceSha256:V8_SOURCE_SHA,currentSourceSha256:V9_SOURCE_SHA,headCommit:v9.headCommit,changes:changes9,pendingAcceptance:v9Authority.pendingAcceptance},'v9: exact recorded provenance');
 const v10=JSON.parse(read(PREFIX+'history/reviewed-source-v10.json').toString()) as typeof reviewed;const v10Authority=JSON.parse(read(PREFIX+'history/registered-v10-authority.json').toString()) as IntegrationPins;
 const before10=new Map(v9.files.map(f=>[f.path,f])),after10=new Map(v10.files.map(f=>[f.path,f]));const changes10=[...new Set([...before10.keys(),...after10.keys()])].sort().flatMap(path=>isDeepStrictEqual(before10.get(path),after10.get(path))?[]:[{path,before:before10.get(path)??null,after:after10.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v10.json').toString()),{version:1,previousAuthoritySha256:V9_AUTHORITY_SHA,previousSourceSha256:V9_SOURCE_SHA,currentSourceSha256:V10_SOURCE_SHA,headCommit:v10.headCommit,changes:changes10,pendingAcceptance:v10Authority.pendingAcceptance},'v10: exact recorded provenance');
 const v11=JSON.parse(read(PREFIX+'history/reviewed-source-v11.json').toString()) as typeof reviewed;const v11Authority=JSON.parse(read(PREFIX+'history/registered-v11-authority.json').toString()) as IntegrationPins;
 const before11=new Map(v10.files.map(f=>[f.path,f])),after11=new Map(v11.files.map(f=>[f.path,f]));const changes11=[...new Set([...before11.keys(),...after11.keys()])].sort().flatMap(path=>isDeepStrictEqual(before11.get(path),after11.get(path))?[]:[{path,before:before11.get(path)??null,after:after11.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v11.json').toString()),{version:1,previousAuthoritySha256:V10_AUTHORITY_SHA,previousSourceSha256:V10_SOURCE_SHA,currentSourceSha256:V11_SOURCE_SHA,headCommit:v11.headCommit,changes:changes11,pendingAcceptance:v11Authority.pendingAcceptance},'v11: exact recorded provenance');
 const v12=JSON.parse(read(PREFIX+'history/reviewed-source-v12.json').toString()) as typeof reviewed;const v12Authority=JSON.parse(read(PREFIX+'history/registered-v12-authority.json').toString()) as IntegrationPins;
 const before12=new Map(v11.files.map(f=>[f.path,f])),after12=new Map(v12.files.map(f=>[f.path,f]));const changes12=[...new Set([...before12.keys(),...after12.keys()])].sort().flatMap(path=>isDeepStrictEqual(before12.get(path),after12.get(path))?[]:[{path,before:before12.get(path)??null,after:after12.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v12.json').toString()),{version:1,previousAuthoritySha256:V11_AUTHORITY_SHA,previousSourceSha256:V11_SOURCE_SHA,currentSourceSha256:V12_SOURCE_SHA,headCommit:v12.headCommit,changes:changes12,pendingAcceptance:v12Authority.pendingAcceptance},'v12: exact recorded provenance');
 const v13=JSON.parse(read(PREFIX+'history/reviewed-source-v13.json').toString()) as typeof reviewed;const v13Authority=JSON.parse(read(PREFIX+'history/registered-v13-authority.json').toString()) as IntegrationPins;
 const before13=new Map(v12.files.map(f=>[f.path,f])),after13=new Map(v13.files.map(f=>[f.path,f]));const changes13=[...new Set([...before13.keys(),...after13.keys()])].sort().flatMap(path=>isDeepStrictEqual(before13.get(path),after13.get(path))?[]:[{path,before:before13.get(path)??null,after:after13.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v13.json').toString()),{version:1,previousAuthoritySha256:V12_AUTHORITY_SHA,previousSourceSha256:V12_SOURCE_SHA,currentSourceSha256:V13_SOURCE_SHA,headCommit:v13.headCommit,changes:changes13,pendingAcceptance:v13Authority.pendingAcceptance},'v13: exact recorded provenance');
 const v14=JSON.parse(read(PREFIX+'history/reviewed-source-v14.json').toString()) as typeof reviewed;const v14Authority=JSON.parse(read(PREFIX+'history/registered-v14-authority.json').toString()) as IntegrationPins;
 const before14=new Map(v13.files.map(f=>[f.path,f])),after14=new Map(v14.files.map(f=>[f.path,f]));const changes14=[...new Set([...before14.keys(),...after14.keys()])].sort().flatMap(path=>isDeepStrictEqual(before14.get(path),after14.get(path))?[]:[{path,before:before14.get(path)??null,after:after14.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v14.json').toString()),{version:1,previousAuthoritySha256:V13_AUTHORITY_SHA,previousSourceSha256:V13_SOURCE_SHA,currentSourceSha256:V14_SOURCE_SHA,headCommit:v14.headCommit,changes:changes14,pendingAcceptance:v14Authority.pendingAcceptance},'v14: exact recorded provenance');
 const v15=JSON.parse(read(PREFIX+'history/reviewed-source-v15.json').toString()) as typeof reviewed;const v15Authority=JSON.parse(read(PREFIX+'history/registered-v15-authority.json').toString()) as IntegrationPins;
 const before15=new Map(v14.files.map(f=>[f.path,f])),after15=new Map(v15.files.map(f=>[f.path,f]));const changes15=[...new Set([...before15.keys(),...after15.keys()])].sort().flatMap(path=>isDeepStrictEqual(before15.get(path),after15.get(path))?[]:[{path,before:before15.get(path)??null,after:after15.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v15.json').toString()),{version:1,previousAuthoritySha256:V14_AUTHORITY_SHA,previousSourceSha256:V14_SOURCE_SHA,currentSourceSha256:V15_SOURCE_SHA,headCommit:v15.headCommit,changes:changes15,pendingAcceptance:v15Authority.pendingAcceptance},'v15: exact recorded provenance');
 const fix1=JSON.parse(read(PREFIX+'history/reviewed-source-v15-fix1.json').toString()) as typeof reviewed;
 const fix1Authority=JSON.parse(read(PREFIX+'history/registered-v15-fix1-authority.json').toString()) as IntegrationPins;
 assert.equal(fix1Authority.reviewedSource.sha256,V15_FIX1_SOURCE_SHA,'v15-fix1: registered authority source');
 const before16=new Map(v15.files.map(f=>[f.path,f])),after16=new Map(fix1.files.map(f=>[f.path,f]));const changes16=[...new Set([...before16.keys(),...after16.keys()])].sort().flatMap(path=>isDeepStrictEqual(before16.get(path),after16.get(path))?[]:[{path,before:before16.get(path)??null,after:after16.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v15-fix1.json').toString()),{version:1,previousAuthoritySha256:V15_AUTHORITY_SHA,previousSourceSha256:V15_SOURCE_SHA,currentSourceSha256:V15_FIX1_SOURCE_SHA,headCommit:fix1.headCommit,changes:changes16,pendingAcceptance:fix1Authority.pendingAcceptance},'v15-fix1: exact recorded provenance');
 const rc=JSON.parse(read(PREFIX+'history/reviewed-source-v15-rc.json').toString()) as typeof reviewed;
 const rcAuthority=JSON.parse(read(PREFIX+'history/registered-v15-rc-authority.json').toString()) as IntegrationPins;
 assert.equal(rcAuthority.reviewedSource.sha256,V15_RC_SOURCE_SHA,'v15-rc: registered authority source');
 const before17=new Map(fix1.files.map(f=>[f.path,f])),after17=new Map(rc.files.map(f=>[f.path,f]));const changes17=[...new Set([...before17.keys(),...after17.keys()])].sort().flatMap(path=>isDeepStrictEqual(before17.get(path),after17.get(path))?[]:[{path,before:before17.get(path)??null,after:after17.get(path)??null}]);
 exact(JSON.parse(read(PREFIX+'history/registration-v15-rc.json').toString()),{version:1,previousAuthoritySha256:V15_FIX1_AUTHORITY_SHA,previousSourceSha256:V15_FIX1_SOURCE_SHA,currentSourceSha256:V15_RC_SOURCE_SHA,headCommit:rc.headCommit,changes:changes17,pendingAcceptance:rcAuthority.pendingAcceptance},'v15-rc: exact recorded provenance');
 exact(JSON.parse(read(PREFIX+'history/approvals-v15-rc.json').toString()),{version:1,step:'v15 local release candidate',qaFixCommit:'8b76bc81ec4a8a32792ed8b2fe5ee6908d0e4e9e',sophiaFixCommit:'565687129ccf160b71d43286c6a6740ea5a22390',integrationCommit:'6f41e0f226e8477f39d8f57f70f07d6e96a48b82',authorization:'King authorized local RC registration, one full suite and nine historical replays. Nora independently reviewed the source fixes. No push or deployment is authorized.',state:'registered-not-executed'},'v15-rc: exact approved source tips');
 const rcFix1=JSON.parse(read(PREFIX+'history/reviewed-source-v15-rc-fix1.json').toString()) as typeof reviewed;
 const rcFix1Authority=JSON.parse(read(PREFIX+'history/registered-v15-rc-fix1-authority.json').toString()) as IntegrationPins;
 assert.equal(rcFix1Authority.reviewedSource.sha256,V15_RC_FIX1_SOURCE_SHA,'v15-rc-fix1: registered authority source');
 const before18=new Map(rc.files.map(f=>[f.path,f])),after18=new Map(rcFix1.files.map(f=>[f.path,f]));const changes18=[...new Set([...before18.keys(),...after18.keys()])].sort().flatMap(path=>isDeepStrictEqual(before18.get(path),after18.get(path))?[]:[{path,before:before18.get(path)??null,after:after18.get(path)??null}]);
 exact(changes18.map(row=>row.path),['tests/trades-summary-integration.test.ts'],'v15-rc-fix1: one approved current test successor');
 exact(JSON.parse(read(PREFIX+'history/registration-v15-rc-fix1.json').toString()),{version:1,previousAuthoritySha256:V15_RC_AUTHORITY_SHA,previousSourceSha256:V15_RC_SOURCE_SHA,currentSourceSha256:V15_RC_FIX1_SOURCE_SHA,headCommit:rcFix1.headCommit,changes:changes18,pendingAcceptance:rcFix1Authority.pendingAcceptance},'v15-rc-fix1: exact recorded provenance');
 exact(JSON.parse(read(PREFIX+'history/approvals-v15-rc-fix1.json').toString()),{version:1,step:'v15 local release candidate fix round 1',priorSealedCommit:'1aeb4a4f9d60b0c008bf99966c3123b6616a9019',testFixCommit:'094bf1419f913f53ca2709174647d6cae5d082e4',approval:'King authorized the single stale Firestore index assertion repair and one final full suite. Nora independently reviewed the exact test assertion. All nine historical replays passed on the prior sealed candidate; no replay rerun is authorized.',state:'registered-not-executed'},'v15-rc-fix1: exact approval');
 const before19=new Map(rcFix1.files.map(f=>[f.path,f])),after19=new Map(reviewed.files.map(f=>[f.path,f]));const changes19=[...new Set([...before19.keys(),...after19.keys()])].sort().flatMap(path=>isDeepStrictEqual(before19.get(path),after19.get(path))?[]:[{path,before:before19.get(path)??null,after:after19.get(path)??null}]);
 exact(changes19.map(row=>row.path),['app/app/support/actions.ts','components/app/support/SophiaAskForm.tsx','lib/support/answer.ts','lib/support/copy.ts','lib/support/kb.ts','lib/support/prompt.ts','lib/support/provider.ts','lib/support/service.ts','tests/support-kb.test.ts','tests/support-popup-recovery.test.ts','tests/support-provider.test.ts','tests/support-selector.test.ts'],'sophia-fix-001: exact twelve approved source paths');
 exact(JSON.parse(read(PREFIX+'history/registration-sophia-fix-001.json').toString()),{version:1,previousAuthoritySha256:V15_RC_FIX1_AUTHORITY_SHA,previousSourceSha256:V15_RC_FIX1_SOURCE_SHA,currentSourceSha256:APPROVED_SOURCE_SHA,headCommit:reviewed.headCommit,changes:changes19,pendingAcceptance:pins.pendingAcceptance},'sophia-fix-001: exact recorded provenance');
 exact(JSON.parse(read(PREFIX+'history/approvals-sophia-fix-001.json').toString()),{version:1,step:'Sophia interaction fix 001',priorReleasedCommit:'e7216e432c4903215e9a6772b3553fcdde4ae882',sophiaFixCommit:'8693e879b49d7a94845612c0e0b58417bee0b792',approval:'King authorized the local Sophia interaction changes and one ordinary full suite before local seal. Nora independently reviewed the exact source and actual-component UI. All nine historical replays previously passed; no replay rerun, push, deployment, production release, or configuration change is authorized.',state:'registered-not-executed'},'sophia-fix-001: exact approval');
 const superseded6=JSON.parse(read(PREFIX+'history/superseded-v6.json').toString()) as {superseded:{file:string;fileSha256:string;skipPattern:string;skipPatternFile:string}[]};assert.equal(superseded6.superseded.length,1,'v6: one superseded test');for(const row of superseded6.superseded){assert.equal(integrationHash(read(row.file)),row.fileSha256,row.file+': superseded evidence unchanged');assert.ok(read(row.skipPatternFile).toString().split('\n').includes(row.skipPattern),'v6: recorded skip pattern is the shared pattern');}
 const superseded=JSON.parse(read(PREFIX+'history/superseded-v4.json').toString()) as {superseded:{file:string;fileSha256:string;helper:string;helperSha256:string;skipPattern:string;skipPatternFile:string}[]};assert.equal(superseded.superseded.length,1,'v4: one superseded test');for(const row of superseded.superseded){assert.equal(integrationHash(read(row.file)),row.fileSha256,row.file+': superseded evidence unchanged');assert.equal(integrationHash(read(row.helper)),row.helperSha256,row.helper+': superseded evidence unchanged');assert.ok(read(row.skipPatternFile).toString().split('\n').includes(row.skipPattern),'v4: recorded skip pattern is the shared pattern');}
 const expectedSource=reviewed.files.map(f=>({...f,mode:('100'+f.mode) as IntegrationFile['mode']}));ordered(expectedSource,'reviewed source');exact([...pins.continued.filter(r=>!RELEASED_TESTS.includes(r.current.path as typeof RELEASED_TESTS[number])).map(r=>r.current),...pins.added].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),expectedSource,'reviewed: no app-source drift');
 exact(pins.continued.filter(r=>RELEASED_TESTS.includes(r.current.path as typeof RELEASED_TESTS[number])).map(r=>r.current.path).sort(),[...RELEASED_TESTS].sort(),'dispatch: exact nine paths');exact(Object.keys(pins.releasedTests).sort(),[...RELEASED_TESTS].sort(),'replay: exact nine allowlist');
 for(const file of RELEASED_TESTS){assert.equal(pins.releasedTests[file].sourceSha256,old.get(file)?.sha256,file+': released test source');assert.equal(pins.releasedTests[file].leafNames.length,file==='tests/release-change-successor.test.ts'?13:1,file+': complete released leaf count');}
 const actual=io.paths?.()??sourcePaths(directory);exact(actual,[...current.map(f=>f.path),...SELF,...pins.pendingAcceptance.map(p=>p.path)].sort(),'integration closure: extra or missing source/evidence');return baseline;
}
function verifyBase(directory:string,files:IntegrationFile[]):void{exact(sourcePaths(directory),files.map(f=>f.path),'released: reconstructed exact closure');for(const file of files)validateIntegrationFile(directory,file);}
async function materializeBase(directory:string,files:IntegrationFile[]):Promise<void>{
 const continued=new Map(IMPORT_INTEGRATION_PINS.continued.map(r=>[r.current.path,r]));
 for(const file of files){const target=resolve(directory,file.path);mkdirSync(dirname(target),{recursive:true});const row=continued.get(file.path);if(row)writeFileSync(target,inverseIntegrationBytes(readFileSync(resolve(ROOT,row.current.path)),JSON.parse(readFileSync(resolve(ROOT,row.inverse.path)).toString()),row.before));else copyFileSync(resolve(ROOT,file.path),target);chmodSync(target,parseInt(file.mode.slice(-3),8));}
 symlinkSync(realpathSync(resolve(ROOT,'node_modules')),resolve(directory,'node_modules'),'dir');verifyBase(directory,files);
 const historical=await import(pathToFileURL(resolve(directory,'tests/helpers/release-change-successor.ts')).href) as {validateCurrentRelease():void};historical.validateCurrentRelease();
}
interface Event {type:string;data:{name?:string;file?:string;skip?:unknown;todo?:unknown;success?:boolean;details?:{type?:string};counts?:Record<string,number>}}
export interface ReleasedIntegrationReplay {version:1;file:string;commit:string;sourceSha256:string;reporterSha256:string;argv:string[];environment:Record<string,string>;restoredRoot:string;exitCode:number;stdout:string;rawStdout:string;stderr:string;events:Event[];beforeClosureSha256:string;afterClosureSha256:string}
const argvFor=(file:string)=>['--experimental-strip-types','--experimental-test-isolation=none','--test-concurrency=1','--test',`--test-reporter=./${REPORTER}`,file];
export function validateReleasedIntegrationReplay(result:ReleasedIntegrationReplay):void{
 assert.ok(Object.hasOwn(IMPORT_INTEGRATION_PINS.releasedTests,result.file),'replay: closed released file');const test=IMPORT_INTEGRATION_PINS.releasedTests[result.file];assert.ok(Buffer.byteLength(result.rawStdout)<=16*1024*1024,'replay: bounded raw stdout');assert.equal(result.version,1);assert.equal(result.commit,RELEASED_COMMIT);assert.equal(result.sourceSha256,test.sourceSha256,'replay: exact released source');assert.equal(result.reporterSha256,baseFiles(ROOT,{}).find(f=>f.path===REPORTER)?.sha256,'replay: unchanged reporter');exact(result.argv,argvFor(result.file),'replay: complete unfiltered serial argv');exact(result.environment,ENVIRONMENT,'replay: exact environment');assert.equal(result.exitCode,0,'replay: successful child exit');assert.equal(result.stderr,'','replay: empty stderr');assert.equal(result.beforeClosureSha256,IMPORT_INTEGRATION_PINS.base.closureSha256,'replay: before closure');assert.equal(result.afterClosureSha256,result.beforeClosureSha256,'replay: after closure');
 assert.ok(isAbsolute(result.restoredRoot)&&normalize(result.restoredRoot)===result.restoredRoot&&!result.restoredRoot.includes('\\')&&!result.restoredRoot.includes('\0')&&!result.restoredRoot.split(sep).some(p=>p==='.'||p==='..')&&/\/\.next\/import-integration-verification\/released-[A-Za-z0-9]{6}$/.test(result.restoredRoot),'replay: canonical released scratch root');assert.ok(result.rawStdout.endsWith('\n'),'replay: complete stdout');
 const events=result.rawStdout.slice(0,-1).split('\n').map(line=>{const event=JSON.parse(line) as Event;if(event.data.file){assert.ok(isAbsolute(event.data.file)&&normalize(event.data.file)===event.data.file&&event.data.file.startsWith(result.restoredRoot+sep),'replay: exact raw event root');event.data.file=relative(result.restoredRoot,event.data.file);assert.equal(event.data.file,result.file,'replay: exact raw test source');}return event;});assert.ok(result.stdout===events.map(e=>JSON.stringify(e)).join('\n')+'\n','replay: stdout root normalization only');exact(result.events,events,'replay: events derived from actual stdout');
 for(const event of events){assert.ok(['test:pass','test:summary','test:diagnostic'].includes(event.type),'replay: failed/unknown event');assert.ok(!event.data.skip&&!event.data.todo,'replay: no skipped/todo tests');}
 const leaves=events.filter(e=>e.type==='test:pass'&&e.data.details?.type!=='suite');assert.equal(leaves.length,test.leafNames.length,'replay: complete leaf count');assert.equal(new Set(leaves.map(e=>e.data.name)).size,leaves.length,'replay: unique leaves');exact(leaves.map(e=>e.data.name).sort(),[...test.leafNames].sort(),'replay: exact released leaf names');for(const event of events.filter(e=>e.type==='test:pass'))assert.equal(event.data.file,result.file,'replay: exact event source');const summaries=events.filter(e=>e.type==='test:summary');assert.equal(summaries.length,1,'replay: one summary');assert.equal(summaries[0].data.success,true,'replay: successful summary');assert.equal(summaries[0].data.counts?.tests,test.leafNames.length,'replay: summary tests');assert.equal(summaries[0].data.counts?.passed,test.leafNames.length,'replay: summary passes');for(const key of ['failed','cancelled','skipped','todo'])assert.equal(summaries[0].data.counts?.[key],0,'replay: summary '+key);
}
export interface ChildCapture {stdout:Buffer;stderr:Buffer;exitCode:number;failure:string|null;stopped:boolean}
function signalGroup(pid:number|undefined,signal:NodeJS.Signals|0):boolean{
 if(!pid)return false;
 try{process.kill(-pid,signal);return true;}catch(error){if((error as NodeJS.ErrnoException).code==='ESRCH')return false;throw error;}
}
async function groupStopped(pid:number|undefined):Promise<boolean>{
 signalGroup(pid,'SIGKILL');
 for(let attempt=0;attempt<100;attempt++){if(!signalGroup(pid,0))return true;await new Promise<void>(done=>setTimeout(done,50));}
 return false;
}
/** New operational ceiling, independent of unchanged historical helper policy. */
export const IMPORT_REPLAY_MAX_MS=20*60*1000;
/** Low-level isolated process executor; short limits are injectable for real process-control tests. */
export async function executeIsolatedReplayProcess(argv:readonly string[],directory:string,timeoutMs=IMPORT_REPLAY_MAX_MS):Promise<ChildCapture>{
 assert.ok(Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=IMPORT_REPLAY_MAX_MS,'replay: bounded timeout');
 assert.ok(process.platform==='darwin'||process.platform==='linux','replay: POSIX process-group isolation required; unsupported platform');
 const child=spawn(process.execPath,[...argv],{cwd:directory,env:ENVIRONMENT,stdio:['ignore','pipe','pipe'],detached:true});
 const chunks:{stdout:Buffer[];stderr:Buffer[]}={stdout:[],stderr:[]},sizes={stdout:0,stderr:0};let failure:string|null=null,killTimer:ReturnType<typeof setTimeout>|undefined;
 const kill=()=>{try{signalGroup(child.pid,'SIGKILL');}catch{failure??='replay: process group kill failed';}};
 const requestStop=()=>{try{signalGroup(child.pid,'SIGTERM');}catch{failure??='replay: process group termination failed';kill();}killTimer??=setTimeout(kill,1000);};
 const terminate=(reason:string)=>{failure??=reason;requestStop();};
 const timeout=setTimeout(()=>terminate('replay: bounded operational timeout exceeded'),timeoutMs);
 const interrupt=()=>{kill();process.exit(130);},terminateParent=()=>{kill();process.exit(143);};
 process.once('exit',kill);process.once('SIGINT',interrupt);process.once('SIGTERM',terminateParent);
 const collect=(stream:'stdout'|'stderr',chunk:Buffer)=>{
  const room=16*1024*1024-sizes[stream];if(room>0){const retained=chunk.subarray(0,room);chunks[stream].push(retained);sizes[stream]+=retained.length;}
  if(chunk.length>room)terminate('replay: bounded 16MiB '+stream+' exceeded');
 };
 child.stdout.on('data',chunk=>collect('stdout',chunk));child.stderr.on('data',chunk=>collect('stderr',chunk));
 child.once('error',()=>{failure??='replay: child could not start';});
 // A completed leader must not leave background descendants holding the pipes open.
 child.once('exit',requestStop);
 const exitCode=await new Promise<number>(done=>child.once('close',code=>done(code??-1)));
 clearTimeout(timeout);if(killTimer)clearTimeout(killTimer);
 let stopped=false;
 try{stopped=await groupStopped(child.pid);}catch{failure??='replay: process group termination failed';}finally{process.removeListener('exit',kill);process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',terminateParent);}
 return {stdout:Buffer.concat(chunks.stdout),stderr:Buffer.concat(chunks.stderr),exitCode,failure,stopped};
}
function preserveFailure(phase:string,error:unknown,capture:ChildCapture|undefined):string{
 const directory=resolve(ROOT,'.next/import-integration-verification/failures');mkdirSync(directory,{recursive:true});const target=mkdtempSync(resolve(directory,'actual-'));
 writeFileSync(resolve(target,'stdout.log'),capture?.stdout??Buffer.alloc(0));writeFileSync(resolve(target,'stderr.log'),capture?.stderr??Buffer.alloc(0));
 writeFileSync(resolve(target,'diagnostic.txt'),`phase: ${phase}\nchildExit: ${capture?.exitCode??'not started'}\ngroupStopped: ${capture?.stopped??'not started'}\n${String(error).slice(0,4096)}\n`);
 return target;
}
/** Uncertain termination requires operator/process restart, never another same-process replay. */
export class IntegrationReplayGuard {
 private active=false;
 private poisoned=false;
 enter(){assert.ok(!this.poisoned,'replay: termination uncertain; restart process before replay');assert.ok(!this.active,'replay: only one child at a time');this.active=true;}
 finish(stopped:boolean){if(!stopped)this.poisoned=true;this.active=false;}
}
const replayGuard=new IntegrationReplayGuard();
/** One actual complete released test per normal entrypoint; never a replay-all batch. */
export async function runReleasedTest(file:typeof RELEASED_TESTS[number]):Promise<ReleasedIntegrationReplay>{
 assert.ok(RELEASED_TESTS.includes(file),'replay: allowlist');assert.ok(process.platform==='darwin'||process.platform==='linux','replay: POSIX process-group isolation required; unsupported platform');replayGuard.enter();
 let directory:string|undefined,capture:ChildCapture|undefined,phase='current closure',safeToCleanup=true;
 try{
  const files=validateCurrentImportIntegration();const scratch=resolve(ROOT,'.next/import-integration-verification');mkdirSync(scratch,{recursive:true});directory=realpathSync(mkdtempSync(resolve(scratch,'released-')));
  phase='released materialization';await materializeBase(directory,files);phase='actual released child';safeToCleanup=false;capture=await executeIsolatedReplayProcess(argvFor(file),directory);safeToCleanup=capture.stopped;
  assert.ok(capture.stopped,'replay: process group termination not confirmed; scratch retained');assert.equal(capture.failure,null,capture.failure??'replay: child execution');
  phase='after closure';verifyBase(directory,files);validateCurrentImportIntegration();
  const decoder=new TextDecoder('utf-8',{fatal:true}),rawStdout=decoder.decode(capture.stdout),stderr=decoder.decode(capture.stderr);
  assert.ok(rawStdout.endsWith('\n'),'replay: complete actual stdout');
  const events=rawStdout.slice(0,-1).split('\n').map(line=>{const event=JSON.parse(line) as Event;if(event.data.file){assert.ok(event.data.file.startsWith(directory!+sep),'replay: raw child root');event.data.file=relative(directory!,event.data.file);}return event;});
  const result:ReleasedIntegrationReplay={version:1,file,commit:RELEASED_COMMIT,sourceSha256:IMPORT_INTEGRATION_PINS.releasedTests[file].sourceSha256,reporterSha256:files.find(f=>f.path===REPORTER)!.sha256,argv:argvFor(file),environment:{...ENVIRONMENT},restoredRoot:directory,exitCode:capture.exitCode,stdout:events.map(e=>JSON.stringify(e)).join('\n')+'\n',rawStdout,stderr,events,beforeClosureSha256:integrationCanonical(files),afterClosureSha256:integrationCanonical(files)};
  phase='actual replay acceptance';validateReleasedIntegrationReplay(result);return result;
 }catch(error){const logs=preserveFailure(phase,error,capture);throw new Error(`Import integration replay failed during ${phase}; actual bounded diagnostics: ${logs}`,{cause:error});}
 finally{replayGuard.finish(safeToCleanup);if(directory&&safeToCleanup)rmSync(directory,{recursive:true,force:true});}
}
// BEGIN IMPORT INTEGRATION LITERAL
export const IMPORT_INTEGRATION_PINS:IntegrationPins = {
  "version": 1,
  "base": {
    "commit": "4ccc7217dc145b19af768dc6c7c6eb2df33421c5",
    "gitTree": "b4f3470c56d82bdf3813b6d6c09a577b7775ad33",
    "count": 3143,
    "closureSha256": "c9fa9ed8b4a20998a5aebf4ab90143d7e64ee61d7c85640b0ed2089bd0e5faf1",
    "self": [
      {
        "path": ".agent/release-change-successor/AUTHORITY.json",
        "mode": "100644",
        "bytes": 1072208,
        "sha256": "841337e235e9367d809b98cdbd41125639428a5671ab1f8ee49cfe4e2a41aac3",
        "gitBlob": "7f5b616f04dbb974104fc4e362a90520c6b46960"
      },
      {
        "path": "tests/fixtures/release-change-successor-hashes.json",
        "mode": "100644",
        "bytes": 1072208,
        "sha256": "841337e235e9367d809b98cdbd41125639428a5671ab1f8ee49cfe4e2a41aac3",
        "gitBlob": "7f5b616f04dbb974104fc4e362a90520c6b46960"
      },
      {
        "path": "tests/helpers/release-change-successor.ts",
        "mode": "100644",
        "bytes": 1101944,
        "sha256": "88868f7456478609344d906f1e69b20e73a57b31e0c24baebb58af3e43954cdf",
        "gitBlob": "6120a31182adb22369c3257d7140c6ce369127f9"
      }
    ]
  },
  "reviewedSource": {
    "path": ".agent/import-integration-successor/history/reviewed-source-sophia-fix-001.json",
    "mode": "100644",
    "bytes": 76445,
    "sha256": "90113a6214f7deed808004d61f660bc9eadfac6a44ff65c00fc3766e1f9032fb",
    "gitBlob": "89615c6ce90bd04520f3e1e00d61037f6dd9dce9"
  },
  "authorization": {
    "path": ".agent/import-integration-successor/history/authorization-sophia-fix-001.txt",
    "mode": "100644",
    "bytes": 1004,
    "sha256": "0e5f26f078c45bab7574131dbc3e7241e6744fd2e417f21022f8facea98a8c8c",
    "gitBlob": "00f8950df56dfb074a17f7188d470928d93c582f"
  },
  "continued": [
    {
      "before": {
        "path": ".gitignore",
        "mode": "100644",
        "bytes": 1503,
        "sha256": "63dce46e1ecba2ff91c8123af1ea0b8a91719532953d5930b40ccdb2a89d3ac7",
        "gitBlob": "24c2d89c10c8c6693e39f6b72557bbf9dc3d1fdf"
      },
      "current": {
        "path": ".gitignore",
        "mode": "100644",
        "bytes": 1781,
        "sha256": "9501cb0906820cf5a1d510d954c640cf16ced938136c2416bca1adb25774c822",
        "gitBlob": "664551d0999995c3d3d7c3bdb1b17c8e7e8b02ad"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/2c827720fd2d35b6322ac28213c5399436514d4796ff9c8f159094ce28d23f40.json",
        "mode": "100644",
        "bytes": 456,
        "sha256": "2c827720fd2d35b6322ac28213c5399436514d4796ff9c8f159094ce28d23f40",
        "gitBlob": "bf7e09d2e314521a431b887c4488f7ff7c8d2973"
      }
    },
    {
      "before": {
        "path": "app/(marketing)/about/page.tsx",
        "mode": "100644",
        "bytes": 6682,
        "sha256": "26bf1286a256fea4bedd063ced915134da026d5e42d3e2a8d74a5a2a77f474bd",
        "gitBlob": "11f68f58c825172db8003976a850e9fb8be91904"
      },
      "current": {
        "path": "app/(marketing)/about/page.tsx",
        "mode": "100644",
        "bytes": 6519,
        "sha256": "07644fd7b069e082e3e7d8b85431d9694cc790b66b620a21060273ac815429ff",
        "gitBlob": "426258d87a3b1c0f80d66d1b7c6b9a2ec68f9761"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/2af9631d9f685c5d6f79740daa66cc2f5a444b2daf2c11a8a614f143e71e95bd.json",
        "mode": "100644",
        "bytes": 7574,
        "sha256": "2af9631d9f685c5d6f79740daa66cc2f5a444b2daf2c11a8a614f143e71e95bd",
        "gitBlob": "c863274d4284dc5e9de2b17232a66489786b1d95"
      }
    },
    {
      "before": {
        "path": "app/(marketing)/page.tsx",
        "mode": "100644",
        "bytes": 5780,
        "sha256": "b004eaf02d6ac2712aaa69c06e218a76e671097591d74b5a12151b6d875c527b",
        "gitBlob": "6086febb2568e6c9394259912755b3a5547c1f9c"
      },
      "current": {
        "path": "app/(marketing)/page.tsx",
        "mode": "100644",
        "bytes": 5058,
        "sha256": "119f54c98f25fb7fec867564cf2bff4bab134b6074b3dfdff4c09c3ab7d46ba9",
        "gitBlob": "4451a7bd683ef3fd6b0ef113297bb3bce8636ebb"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/1a8f83bc163b3b1d4cd68de37eaa6a8c4e774b6e35bf356b60568b6bbdc89b89.json",
        "mode": "100644",
        "bytes": 7242,
        "sha256": "1a8f83bc163b3b1d4cd68de37eaa6a8c4e774b6e35bf356b60568b6bbdc89b89",
        "gitBlob": "de4c95fa29a54a5ed5258556be6574f7a1894bd3"
      }
    },
    {
      "before": {
        "path": "app/(marketing)/pricing/page.tsx",
        "mode": "100644",
        "bytes": 5522,
        "sha256": "d34445e9d1c954435d1c98d318a7ad982d437a2d8c14aca6d84e4f3c1acb2742",
        "gitBlob": "498e4907f1dc587346269f17a81709c1d772ba2c"
      },
      "current": {
        "path": "app/(marketing)/pricing/page.tsx",
        "mode": "100644",
        "bytes": 5590,
        "sha256": "c188963e2f50b47ba69f5bcb98e6eb66a304e084c60f9738168d3a8ad582be62",
        "gitBlob": "66e41e9c9d1179529e8b8789eddd9f52b0cb7df3"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/563e74a63b375ff4b285076e21475e056f9168e984aa6b51b2c7d9b1d3e42669.json",
        "mode": "100644",
        "bytes": 6370,
        "sha256": "563e74a63b375ff4b285076e21475e056f9168e984aa6b51b2c7d9b1d3e42669",
        "gitBlob": "e8a62b53b266c01b8aa3c1fe4ec3c66d0050e7d5"
      }
    },
    {
      "before": {
        "path": "app/(marketing)/privacy/page.tsx",
        "mode": "100644",
        "bytes": 11973,
        "sha256": "b7831712521fadbc39a37214cb8a2e5364f3ba12676698424a19aeb68acd6078",
        "gitBlob": "911cca20a751560fb3eb115d27461340c33c43b5"
      },
      "current": {
        "path": "app/(marketing)/privacy/page.tsx",
        "mode": "100644",
        "bytes": 16329,
        "sha256": "466335bc5e86a92a4e94ac4453e416dbddcb25e0e29fe63e97364131d4c3ab20",
        "gitBlob": "487f923678dd36c8264f997b010188342a9af59c"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/136bfd697663a2795dbf5e3344c6f2f630b4ae17a45be1c27ac94777c0fe2501.json",
        "mode": "100644",
        "bytes": 33590,
        "sha256": "136bfd697663a2795dbf5e3344c6f2f630b4ae17a45be1c27ac94777c0fe2501",
        "gitBlob": "d33fe436bf2e67e58f527f5df33750058582d25c"
      }
    },
    {
      "before": {
        "path": "app/(marketing)/product/intelligence/coach/page.tsx",
        "mode": "100644",
        "bytes": 3714,
        "sha256": "18c87c2cd0248939247e9bb51ab37cb86f7b47e47637676eeb8d65fdda6ae424",
        "gitBlob": "36b5ff66d73e083bec113a59b0da77c7b3f60aa2"
      },
      "current": {
        "path": "app/(marketing)/product/intelligence/coach/page.tsx",
        "mode": "100644",
        "bytes": 3793,
        "sha256": "48cf201bf587fa1586dcfea2162cf784a1941109879a96047ae06d88f4342649",
        "gitBlob": "ed59d675258e65d7617eb47fb6c8888fb09ebc2e"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/f6362426cfc624e0e1acac18dd236b96dfbe5038abc345c30b73da991ac1f194.json",
        "mode": "100644",
        "bytes": 6665,
        "sha256": "f6362426cfc624e0e1acac18dd236b96dfbe5038abc345c30b73da991ac1f194",
        "gitBlob": "7971706de62c783ce7fd5ceb7700b4f93c2b27eb"
      }
    },
    {
      "before": {
        "path": "app/(marketing)/terms/page.tsx",
        "mode": "100644",
        "bytes": 9583,
        "sha256": "940cba8ce7a3d5e712d391699ca0d88b5ae2062166be437dc0c0599d13048153",
        "gitBlob": "980f88129a2dff17c87a590f67f2a39a15fe9304"
      },
      "current": {
        "path": "app/(marketing)/terms/page.tsx",
        "mode": "100644",
        "bytes": 10046,
        "sha256": "b8b4a5a0fb5a1df903784c42e5e74fabcf0996de0555625e34c663b53634e12a",
        "gitBlob": "8a20aaed16d7878749f7b1b5f06db4e7a8d349ca"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/2647bc28f79b1ee02c848545544c3f98a378ccc402e2812eabfff3f3d7cb73a7.json",
        "mode": "100644",
        "bytes": 17894,
        "sha256": "2647bc28f79b1ee02c848545544c3f98a378ccc402e2812eabfff3f3d7cb73a7",
        "gitBlob": "af97e4fffd0c127439e3786d6676f62abdc738aa"
      }
    },
    {
      "before": {
        "path": "app/api/auth/session/route.ts",
        "mode": "100644",
        "bytes": 4179,
        "sha256": "c834334c3726ad8a86bd4256399098822c82d753d3fdf9bc988f08ca5218d406",
        "gitBlob": "b610be6db6206897752449c95c4c7b7fc6cf4ea8"
      },
      "current": {
        "path": "app/api/auth/session/route.ts",
        "mode": "100644",
        "bytes": 4747,
        "sha256": "b35f5c8aabc20e3b176b0486bb46a7e7c4644234a46dbf1da78906c1b4db57ca",
        "gitBlob": "eeb67f24057eb32a06fd2bfa6aa5a9a2ef1ad6b2"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/15937013a4c6d9e88bddae6f8e713351a76e078b15e4f3fb2453b32acf3082a3.json",
        "mode": "100644",
        "bytes": 9433,
        "sha256": "15937013a4c6d9e88bddae6f8e713351a76e078b15e4f3fb2453b32acf3082a3",
        "gitBlob": "3f691409ec69098fd60fb4f67e684c5cb2a53b62"
      }
    },
    {
      "before": {
        "path": "app/api/billing/checkout/route.ts",
        "mode": "100644",
        "bytes": 2784,
        "sha256": "c05e63172875db5a54b9297740d0be89bf50808ad70de4669773987152782ae4",
        "gitBlob": "02bba124bd096a22f5eee0bdeefdaeff910ae9ed"
      },
      "current": {
        "path": "app/api/billing/checkout/route.ts",
        "mode": "100644",
        "bytes": 6320,
        "sha256": "52d622ba4fd61af3db3b9058589ffd16ffab2b6cdc94536f8780e2477a185c4b",
        "gitBlob": "aaaedd6a5e642e5a34f632ef1c1b097ab8f5e018"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/313279a13fe75cc4d6e728f23e014ad0a13473822b0183428775a013d7b32ae5.json",
        "mode": "100644",
        "bytes": 11223,
        "sha256": "313279a13fe75cc4d6e728f23e014ad0a13473822b0183428775a013d7b32ae5",
        "gitBlob": "6c4725ec0d49f4177404e169d7b9926334562474"
      }
    },
    {
      "before": {
        "path": "app/app/(home)/day-note-actions.ts",
        "mode": "100644",
        "bytes": 5563,
        "sha256": "de554d8405f165c30354fe267a761d38cff0375045cecb2a35bfa9cca297357f",
        "gitBlob": "5655edb76ec8bf6cbffbcdbea6a515c142791e1a"
      },
      "current": {
        "path": "app/app/(home)/day-note-actions.ts",
        "mode": "100644",
        "bytes": 5644,
        "sha256": "57fa4b568a0e2edceb6e4fea7b704fa6c48f4aa4c573c52c257e57d37f3d5148",
        "gitBlob": "5d5e1ba5092b7821d1cfbe9f9a7984f56fab022c"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/2b16cef6b6e51a9836422d850027a298c6d0dfdf15e40f89ebd517fe515ccb08.json",
        "mode": "100644",
        "bytes": 14631,
        "sha256": "2b16cef6b6e51a9836422d850027a298c6d0dfdf15e40f89ebd517fe515ccb08",
        "gitBlob": "9b347e38073946a7622ed5de2e14b61e0551660b"
      }
    },
    {
      "before": {
        "path": "app/app/(home)/page.tsx",
        "mode": "100644",
        "bytes": 17517,
        "sha256": "d9383fcc7e40c40ac9ad8067e24b0e2e7955bf8bf10c4a32a6d450033d5eddff",
        "gitBlob": "9ade39b345b38091302790f844f2c61f2e9ea05c"
      },
      "current": {
        "path": "app/app/(home)/page.tsx",
        "mode": "100644",
        "bytes": 17673,
        "sha256": "6adbe564447c63d4220d227fae17aa6abbcd0c0eb62e42a1569f9f247dc3e5f5",
        "gitBlob": "fb892cbe231b8b15362c623f74ab2f8faae42d67"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/5c4ffeae94d6fa91ce070559b1d657374209834119011d23a8b485dbef67749c.json",
        "mode": "100644",
        "bytes": 26174,
        "sha256": "5c4ffeae94d6fa91ce070559b1d657374209834119011d23a8b485dbef67749c",
        "gitBlob": "449a329333f4474dfe4ba73e8f7f5ffc890d0934"
      }
    },
    {
      "before": {
        "path": "app/app/accounts/[accountId]/edit/page.tsx",
        "mode": "100644",
        "bytes": 3392,
        "sha256": "a56aced3cc28711b63e53e12dc73e2f9c7c328cc0ba723728398f49ccf3b9e0c",
        "gitBlob": "916ef2dcc6b8a19733242bbc6f226acf3b13b618"
      },
      "current": {
        "path": "app/app/accounts/[accountId]/edit/page.tsx",
        "mode": "100644",
        "bytes": 3406,
        "sha256": "e64b3dad577b5d13a2c5cb8785ce069c6b0f85795116cbb2ede5b731f0f0dc27",
        "gitBlob": "571dd8dffbfdd18b876fb6a2bac667c8f4d9143b"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c22217f622a85af83d718c8bcf2f8406ad4074f15a215366e84d6454272a08bf.json",
        "mode": "100644",
        "bytes": 2530,
        "sha256": "c22217f622a85af83d718c8bcf2f8406ad4074f15a215366e84d6454272a08bf",
        "gitBlob": "95a23a6ac33b08d5b761cf514eb6fba5edea4825"
      }
    },
    {
      "before": {
        "path": "app/app/accounts/[accountId]/page.tsx",
        "mode": "100644",
        "bytes": 28229,
        "sha256": "35fa7642a2fd33fae92f3cf4e62097c249142533a211523a6f4664460b4d74b4",
        "gitBlob": "6a21704c9cd995cdad7afe42fcf4bce3c8392392"
      },
      "current": {
        "path": "app/app/accounts/[accountId]/page.tsx",
        "mode": "100644",
        "bytes": 28237,
        "sha256": "7a8a4f9733b53338e365cd0ef743641cafdee08172d3aa84d01acbd595783d2d",
        "gitBlob": "7d6b3116eb485c137981f6916869cba12b15b764"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/284fd97fc98a47cdd8f34f2153b4c3e8759b68ecf47ed725ef4e7f9ba4d3d275.json",
        "mode": "100644",
        "bytes": 45655,
        "sha256": "284fd97fc98a47cdd8f34f2153b4c3e8759b68ecf47ed725ef4e7f9ba4d3d275",
        "gitBlob": "9fe2e7053f07123709ae6ef519f24e9bc918f080"
      }
    },
    {
      "before": {
        "path": "app/app/accounts/actions.ts",
        "mode": "100644",
        "bytes": 13815,
        "sha256": "8e20fa24e43a7ff95afaf95dc8773e48ec42f2adc7f252cd4bb05a84e8521d73",
        "gitBlob": "ee802dd3b857c4003b711cddaa626cd16cd4eebe"
      },
      "current": {
        "path": "app/app/accounts/actions.ts",
        "mode": "100644",
        "bytes": 14041,
        "sha256": "3c9d610c2092bf2a196fafe870c90e456e36f1282dc43a903a92f7dc40144f54",
        "gitBlob": "0c8e50af50bf30f993eeda93fda6f60e21900e5a"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/7834ea84d306ef1ee9065d033b5009bb40eb92462a346b41fda5be042e89bcef.json",
        "mode": "100644",
        "bytes": 12559,
        "sha256": "7834ea84d306ef1ee9065d033b5009bb40eb92462a346b41fda5be042e89bcef",
        "gitBlob": "9601b969d10e0067f9069478e490c757cb98fee1"
      }
    },
    {
      "before": {
        "path": "app/app/accounts/loading.tsx",
        "mode": "100644",
        "bytes": 2009,
        "sha256": "2b0c2955ce63d304254134aeba08d1947b2b22c9d61ac9138b72e96b2e068288",
        "gitBlob": "3ef8cd35d3c710d7c904f3094c5aa648211aa0f2"
      },
      "current": {
        "path": "app/app/accounts/loading.tsx",
        "mode": "100644",
        "bytes": 2095,
        "sha256": "4db6922bfae3fe8a84174bfb4e9989089ea22e2914a7403384be59702196144c",
        "gitBlob": "24a727f479b0df429daab14d0355192834ff41a8"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/9ebd7de13c5bf0c49d4bffa7991b2a11c31297d90e4c1643f10fcaf87437c29b.json",
        "mode": "100644",
        "bytes": 2745,
        "sha256": "9ebd7de13c5bf0c49d4bffa7991b2a11c31297d90e4c1643f10fcaf87437c29b",
        "gitBlob": "1aad124baa1cb437135cc36f040865283f4e6609"
      }
    },
    {
      "before": {
        "path": "app/app/accounts/new/page.tsx",
        "mode": "100644",
        "bytes": 4299,
        "sha256": "90c5d2e7c23a6402875e385b27bb8b73103312f9404a872e36f8f2aa7cc4b791",
        "gitBlob": "1a7b6e4c4e1e810cc12accfd4aae586c4660f824"
      },
      "current": {
        "path": "app/app/accounts/new/page.tsx",
        "mode": "100644",
        "bytes": 4313,
        "sha256": "df43ff16d4a89b274c38cda387f5debb72bdb317c05b051b3d818243cda2ad62",
        "gitBlob": "7da050b6f4fb24c1ff5e8dcf044ac44b93e94d2d"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/de6df7a486d137cb4b3f1ac91e30764793449d494e0e5ff3559b5fc7b34107b6.json",
        "mode": "100644",
        "bytes": 4602,
        "sha256": "de6df7a486d137cb4b3f1ac91e30764793449d494e0e5ff3559b5fc7b34107b6",
        "gitBlob": "d971ba0621b3ef3a8111279ae59c1aa4452a59b9"
      }
    },
    {
      "before": {
        "path": "app/app/accounts/page.tsx",
        "mode": "100644",
        "bytes": 4759,
        "sha256": "8c0b933218724e88db5379e90dca095e26d02b2396594e9406026f9c27fcb1a2",
        "gitBlob": "32041d37942dbbaa913e16a4b7709f4bdc2e552d"
      },
      "current": {
        "path": "app/app/accounts/page.tsx",
        "mode": "100644",
        "bytes": 4773,
        "sha256": "d4876788336c81e312f37c735f2679729a5a5964355ef585e9ac751b1d239348",
        "gitBlob": "e3ea2c88189cc4dd298e34febe51ba7e51581293"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/622d2b2a0b951aff1befaa4af968054c5db09c92516e743b55f74c958be39f01.json",
        "mode": "100644",
        "bytes": 3554,
        "sha256": "622d2b2a0b951aff1befaa4af968054c5db09c92516e743b55f74c958be39f01",
        "gitBlob": "83eebe7ab2751bd06a3c513765434fb78be3e99b"
      }
    },
    {
      "before": {
        "path": "app/app/ai-coach/(workspace)/conversations/[id]/page.tsx",
        "mode": "100644",
        "bytes": 3379,
        "sha256": "0d2e03dc2c899f4d67c92eeebcd4c666a4e9dcfd6d57e189b8e43dd746809ea9",
        "gitBlob": "36253d6a9985ffb56e0a785bcbcfdf05e8a84ec6"
      },
      "current": {
        "path": "app/app/ai-coach/(workspace)/conversations/[id]/page.tsx",
        "mode": "100644",
        "bytes": 3635,
        "sha256": "7ff3e6ed990dc1aa9be2d1db2511b267de43cb5cb179de24e77b356c5ac6b23c",
        "gitBlob": "b15d57bb497f76337f0e2fa58e923c8d7a917379"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/5b36a6bbe66a924d35e5fcaaaac3705cdef98ffeec343644702a3b4e96105c94.json",
        "mode": "100644",
        "bytes": 7301,
        "sha256": "5b36a6bbe66a924d35e5fcaaaac3705cdef98ffeec343644702a3b4e96105c94",
        "gitBlob": "dec8b08deac44bc23f708f111ba46b2b991743da"
      }
    },
    {
      "before": {
        "path": "app/app/ai-coach/conversation-actions.ts",
        "mode": "100644",
        "bytes": 14965,
        "sha256": "f6342b62f3db09a69dcd8889cd063f382db3460f80f9b7f4d802cc8b97bbbd66",
        "gitBlob": "2161aa7b3c3b6ae3bf7a51f0e688b03246e03ad9"
      },
      "current": {
        "path": "app/app/ai-coach/conversation-actions.ts",
        "mode": "100644",
        "bytes": 15438,
        "sha256": "0e0239ca5e2ccb0754d2386e0c4328ce1b8150fd9e99175ac35f5c60036e3511",
        "gitBlob": "f7c405226aec8e50473e261648906b6c28750e36"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/8d69027ff3007fdf0308015467e68369210651d6485a690bd9807ef3f4b3c466.json",
        "mode": "100644",
        "bytes": 28286,
        "sha256": "8d69027ff3007fdf0308015467e68369210651d6485a690bd9807ef3f4b3c466",
        "gitBlob": "da0a9b5fbd9321a80d9ae8859590449d3b556382"
      }
    },
    {
      "before": {
        "path": "app/app/calendar/page.tsx",
        "mode": "100644",
        "bytes": 19893,
        "sha256": "0af11f7861e67ce0cb6199ce73365ac76a383cba31158daa0644c5b7e2cee922",
        "gitBlob": "9f4425ad54da27c1ab251a2320b8b40a0e0ccb6d"
      },
      "current": {
        "path": "app/app/calendar/page.tsx",
        "mode": "100644",
        "bytes": 19907,
        "sha256": "a57955e06baa45e68693a946af5e4ea91d59349a7f330035de28bf83ce0c8c5e",
        "gitBlob": "3cf3c98757bc57c043942d8a57c437fbeda340d7"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/25eb7361f5805135d1d5386d440e4fc2157555478d41e9ff048a7d95de3408dc.json",
        "mode": "100644",
        "bytes": 12998,
        "sha256": "25eb7361f5805135d1d5386d440e4fc2157555478d41e9ff048a7d95de3408dc",
        "gitBlob": "9bafc543177f6f0187ce331f32470e6f8614526f"
      }
    },
    {
      "before": {
        "path": "app/app/development/history/page.tsx",
        "mode": "100644",
        "bytes": 11936,
        "sha256": "3aae1709b3d19c9ef9f988032be3ba94b532a9d189354840591bbfa0eaf237b4",
        "gitBlob": "7e0de84108be060515167bf5441c7515c3592d67"
      },
      "current": {
        "path": "app/app/development/history/page.tsx",
        "mode": "100644",
        "bytes": 11950,
        "sha256": "ddc9b9829bb75252ed0e97e67565dcf071d8c233ca765f28cbecc772a93c2e3f",
        "gitBlob": "c33f37a42b490bc9d713f7324827b79a00a4c67e"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c740bedb712e2bd8023d30606b3b482e448afc2450b2fd6848946e5678468dbf.json",
        "mode": "100644",
        "bytes": 4599,
        "sha256": "c740bedb712e2bd8023d30606b3b482e448afc2450b2fd6848946e5678468dbf",
        "gitBlob": "01c4598bb328472101a7bc0f5b06cac7bd1285bf"
      }
    },
    {
      "before": {
        "path": "app/app/development/new/page.tsx",
        "mode": "100644",
        "bytes": 20537,
        "sha256": "a19ce9066c1b4ba585d181a638549c40bcbac7e3ceeb570597a3710f2fb8fbca",
        "gitBlob": "b60fecde69f941f5dfda89238f21b0b83245f758"
      },
      "current": {
        "path": "app/app/development/new/page.tsx",
        "mode": "100644",
        "bytes": 20551,
        "sha256": "bf41e6d3c6617f87dc519ca099601670833fe8ce4adca19377cfa3422fef5562",
        "gitBlob": "7021bbdb72486f2872480b56b1033b38a266075e"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/3ced1e02fcd829c4444ac4d5137405dea34cdbd986e02766f7dfaaeecccc642c.json",
        "mode": "100644",
        "bytes": 8707,
        "sha256": "3ced1e02fcd829c4444ac4d5137405dea34cdbd986e02766f7dfaaeecccc642c",
        "gitBlob": "d56e72164ddb0dadde80ae06f9dfc171b9d36439"
      }
    },
    {
      "before": {
        "path": "app/app/development/page.tsx",
        "mode": "100644",
        "bytes": 5791,
        "sha256": "bcfa10c8298147c793910ca289384fae50b14acf09dc2346c3b9e22ea739e775",
        "gitBlob": "c9d8724c8c5584b8b89e5d637be850725ec8244f"
      },
      "current": {
        "path": "app/app/development/page.tsx",
        "mode": "100644",
        "bytes": 5805,
        "sha256": "326c24adf011a511775925a8dc15dbe98eccc79663f07663daa9d2b477293099",
        "gitBlob": "495a601b10a42798faf79e87438f027e07ee7462"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c47f0615e8ec8e2142e6deb774e05d884f0914a72fbd4103dc5a74f2c56d9beb.json",
        "mode": "100644",
        "bytes": 6493,
        "sha256": "c47f0615e8ec8e2142e6deb774e05d884f0914a72fbd4103dc5a74f2c56d9beb",
        "gitBlob": "e1a35ed3f5ec23cca51205d961e0e7c74e3bf90e"
      }
    },
    {
      "before": {
        "path": "app/app/development/review/page.tsx",
        "mode": "100644",
        "bytes": 2956,
        "sha256": "e48183fb01b08fbb4670eaadd5cbd1ce9819ecfa2d4abb1028cf2784c1345568",
        "gitBlob": "91670302e584937e6ca77c627f93e0ebd44ea670"
      },
      "current": {
        "path": "app/app/development/review/page.tsx",
        "mode": "100644",
        "bytes": 2970,
        "sha256": "61207c73a618558e6c9070c0ca8fe069ffbdb8f23ba7146af1237bd1962c3b55",
        "gitBlob": "1fb56fa73dd2e369de96897b9b01d92582ba0560"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/dc031b61cececa4dbfc5fd3744fc50166104ecc17ff0ba2d2cce30f4ef85f9f7.json",
        "mode": "100644",
        "bytes": 3573,
        "sha256": "dc031b61cececa4dbfc5fd3744fc50166104ecc17ff0ba2d2cce30f4ef85f9f7",
        "gitBlob": "fcfc4fbc46de69b508cc1258e5e1adad788b67f3"
      }
    },
    {
      "before": {
        "path": "app/app/insights/actions.ts",
        "mode": "100644",
        "bytes": 6855,
        "sha256": "7952585c644ca6642ba4f8963e86974a777197fd88c9cc5c41101d11670c0cd7",
        "gitBlob": "27f5556f0a44aee313f82944e5fe0649ec764637"
      },
      "current": {
        "path": "app/app/insights/actions.ts",
        "mode": "100644",
        "bytes": 6946,
        "sha256": "978a19903afe5afafc5abc1148bfb88af2cde9ea9f4245ec6db9afb74d5c9dd0",
        "gitBlob": "1f0648b761e8751a01401e7d01bd2ec10ff73dcd"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/b0d9ffa195ff4413443d24dbb138712fdab90a17262d6014589804709a8fd2fe.json",
        "mode": "100644",
        "bytes": 18060,
        "sha256": "b0d9ffa195ff4413443d24dbb138712fdab90a17262d6014589804709a8fd2fe",
        "gitBlob": "e475835daba3047da67f6a312ddd4d5196afd842"
      }
    },
    {
      "before": {
        "path": "app/app/insights/loading.tsx",
        "mode": "100644",
        "bytes": 1311,
        "sha256": "e7cafd2fa2ef16f3cf2803baf3ae0a92798a6c226e0ebda429e7537f17216a8e",
        "gitBlob": "8ab395911c27ac8557e3c3b03c56caf49c84978a"
      },
      "current": {
        "path": "app/app/insights/loading.tsx",
        "mode": "100644",
        "bytes": 1397,
        "sha256": "51f631bb6d5c023dc791a036101d2c8c0edffd94b2eb3789ea23764bd5224ee2",
        "gitBlob": "0ae5e6b8b82c4cd67ac2be75fa30b2fe87f407ba"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/43a9229d43421b8cddd00bc508269a4f9aa6b706949bfcf8add1125061e59a8c.json",
        "mode": "100644",
        "bytes": 2149,
        "sha256": "43a9229d43421b8cddd00bc508269a4f9aa6b706949bfcf8add1125061e59a8c",
        "gitBlob": "3bb11d9c346c988f1a3bc3e427802ac404d6002f"
      }
    },
    {
      "before": {
        "path": "app/app/insights/page.tsx",
        "mode": "100644",
        "bytes": 11310,
        "sha256": "ed201d3e21d563ad1a19110c686b72ee9caec61251082389d46ac4274d34a95b",
        "gitBlob": "7bbc4a8f25dea4c3fff5ce759c7ea5dfb99913f3"
      },
      "current": {
        "path": "app/app/insights/page.tsx",
        "mode": "100644",
        "bytes": 11324,
        "sha256": "0c694d5afe6aa92d9d344ffb6dd92a1ad353815924d56df26d57456ff5d8e0ad",
        "gitBlob": "1a8265c21034e34bce22df47496153c01dc9ed24"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/e358b47223a2d4a1f1081ee1761c5649d0d931ec443049bc0e78b3b64d9db8e8.json",
        "mode": "100644",
        "bytes": 10174,
        "sha256": "e358b47223a2d4a1f1081ee1761c5649d0d931ec443049bc0e78b3b64d9db8e8",
        "gitBlob": "83349f546a4a3fc10a20d2a74b89c15bde8114d2"
      }
    },
    {
      "before": {
        "path": "app/app/layout.tsx",
        "mode": "100644",
        "bytes": 6327,
        "sha256": "de05d19ca0b626e7986f3659e71917ee4cac7d5f43ae87a21c9216b3d5125b97",
        "gitBlob": "e17c3381128e13e3fd03ddb9f37e0e26821ad39e"
      },
      "current": {
        "path": "app/app/layout.tsx",
        "mode": "100644",
        "bytes": 6519,
        "sha256": "f17c1e738877bb394c817eaf56568ad0ae40fe87a31660ad593cacf54eb7dfa9",
        "gitBlob": "93073262626c90ebf444c1136641013f9721a826"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/d1b5873474ea8a162405edd1435755254c4bb5362c1aa978ee3e35328829ddd6.json",
        "mode": "100644",
        "bytes": 15532,
        "sha256": "d1b5873474ea8a162405edd1435755254c4bb5362c1aa978ee3e35328829ddd6",
        "gitBlob": "3447b54bfc13f3b88423df08f0c8e89cef79f2e4"
      }
    },
    {
      "before": {
        "path": "app/app/playbook/[setupId]/edit/page.tsx",
        "mode": "100644",
        "bytes": 3364,
        "sha256": "b08623295dc76d7ef46bb6d6a6966f1e1c1a52b797c1d2d98ed33518776b8446",
        "gitBlob": "e247ec2c7a6b7a3ea2445432d382e78e8d4c5097"
      },
      "current": {
        "path": "app/app/playbook/[setupId]/edit/page.tsx",
        "mode": "100644",
        "bytes": 3378,
        "sha256": "fc9fef9bf1ace942232638a702698684edec4b8b6adda4fbe7a0fc9c545956e7",
        "gitBlob": "b8decb8d681bb7b6d4acc21f0deaa8d2f97e9990"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/fd3267cd5027353db0f7c2583a303d0710b500ea6dc642ab2ac40d2c13813e30.json",
        "mode": "100644",
        "bytes": 2938,
        "sha256": "fd3267cd5027353db0f7c2583a303d0710b500ea6dc642ab2ac40d2c13813e30",
        "gitBlob": "1a08d6f5382b5e7cd4b5e6d6eda6f35fb7aa4870"
      }
    },
    {
      "before": {
        "path": "app/app/playbook/[setupId]/page.tsx",
        "mode": "100644",
        "bytes": 9852,
        "sha256": "25356d3b6392c585935d5a40e27aa1fb95a792f5c8d2e1502c084ae6d1de3b6c",
        "gitBlob": "385210a7c0421125e316962f3f21a503398c5dfb"
      },
      "current": {
        "path": "app/app/playbook/[setupId]/page.tsx",
        "mode": "100644",
        "bytes": 9866,
        "sha256": "d04a7852681281a3a387b0dc91cbeaef06f9a5a41fb23fd8879050ddad9eb51e",
        "gitBlob": "8bfad49bdd156e7829eb481f93d73fefa40ca42c"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/52b1305824e816ed98ec04581c0531658163ef4551e20b379a563d166fd2ea77.json",
        "mode": "100644",
        "bytes": 6314,
        "sha256": "52b1305824e816ed98ec04581c0531658163ef4551e20b379a563d166fd2ea77",
        "gitBlob": "f22472ae559cc735733935faca02b628bb4aee40"
      }
    },
    {
      "before": {
        "path": "app/app/playbook/loading.tsx",
        "mode": "100644",
        "bytes": 2911,
        "sha256": "650ae9e989d25ca40305bd2621b3eb20b17d6f13e6b2f54be4d678a8edce3288",
        "gitBlob": "3efe20fbee28cddb890484c0b6607819dd5f146a"
      },
      "current": {
        "path": "app/app/playbook/loading.tsx",
        "mode": "100644",
        "bytes": 2997,
        "sha256": "b63da4c2432544a1e180b7631f4746917c41688bdeb0c2b8489c320ce3670455",
        "gitBlob": "180def4e96cfc81794f228f61141f72fa33ce295"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/1f252e725d84770f05b823b966fc6d1d69ae52fce92180d1d41574e9f46a6cd4.json",
        "mode": "100644",
        "bytes": 4737,
        "sha256": "1f252e725d84770f05b823b966fc6d1d69ae52fce92180d1d41574e9f46a6cd4",
        "gitBlob": "ef36936de5dbd3bb6eb343b2dd5794b6218467d5"
      }
    },
    {
      "before": {
        "path": "app/app/playbook/new/page.tsx",
        "mode": "100644",
        "bytes": 1489,
        "sha256": "2fba944e14d1868fb819be1165897858e827080d9b765d4371c037738aa2c392",
        "gitBlob": "69b7a65304234a93a9ed857b2aab2f8be4519715"
      },
      "current": {
        "path": "app/app/playbook/new/page.tsx",
        "mode": "100644",
        "bytes": 1503,
        "sha256": "ba15e9ab0eec3e83af85b806dfe0dbf114bb2ac5820148633bea50c72cb7191a",
        "gitBlob": "f7e9d58c93708d120acb0506f378146b1ce7be1a"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/5f302bfcd359185f59e1a28e8c5b4786bbf408d4e24fae3c80d342fde5598eb1.json",
        "mode": "100644",
        "bytes": 1593,
        "sha256": "5f302bfcd359185f59e1a28e8c5b4786bbf408d4e24fae3c80d342fde5598eb1",
        "gitBlob": "748f914cc0c0116bc56b18a74ab3267129966c77"
      }
    },
    {
      "before": {
        "path": "app/app/playbook/page.tsx",
        "mode": "100644",
        "bytes": 6800,
        "sha256": "fb9098a08a3908d55b17945429a998b8bf2d24cf43f29c0c3919eaf57b161c0c",
        "gitBlob": "64fa406dbea88e0e9f3d332a21d7ae4345fab357"
      },
      "current": {
        "path": "app/app/playbook/page.tsx",
        "mode": "100644",
        "bytes": 6814,
        "sha256": "f9d0b540f9475341fa40cdbac631288fa9be2823be754116d15da7c623a947bd",
        "gitBlob": "02c887f8bf3d894aedad0e47cd18eb2a12a8063c"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/b940f2d0674dbee481d3fbdc023715f643d3e9f3d56b5e2b2d091ad7ce46735a.json",
        "mode": "100644",
        "bytes": 6578,
        "sha256": "b940f2d0674dbee481d3fbdc023715f643d3e9f3d56b5e2b2d091ad7ce46735a",
        "gitBlob": "16497d8f9a90bb3c43bca530d6537154c7b64c7d"
      }
    },
    {
      "before": {
        "path": "app/app/settings/loading.tsx",
        "mode": "100644",
        "bytes": 1855,
        "sha256": "68a60bbae62647220d7ba26dd6c6c455ccfd1e8f8aada718acccc7f91245b9b3",
        "gitBlob": "12a55266e0a41cc702e79434d689479deee2b61d"
      },
      "current": {
        "path": "app/app/settings/loading.tsx",
        "mode": "100644",
        "bytes": 1792,
        "sha256": "ec96831a5242bd77ff5c1a8263ff00ffeb0446533f792fb2aadaddb3a29c861c",
        "gitBlob": "d32bbae6962edd65b64563fa921c2eb099b2a86f"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/35517f95622889f3455281e4f418dd630a38671c6e78d53cd2af679758dca164.json",
        "mode": "100644",
        "bytes": 2375,
        "sha256": "35517f95622889f3455281e4f418dd630a38671c6e78d53cd2af679758dca164",
        "gitBlob": "299387d30b36ce28a6f7ecabb3e3823c6a6ed1ae"
      }
    },
    {
      "before": {
        "path": "app/app/settings/page.tsx",
        "mode": "100644",
        "bytes": 4552,
        "sha256": "157db679edba7e887c3acd84336417618f545eaed1e0024b4d40dfcdfabca936",
        "gitBlob": "fb51644dc0912b5596d19180f0a897c43169f5b1"
      },
      "current": {
        "path": "app/app/settings/page.tsx",
        "mode": "100644",
        "bytes": 4566,
        "sha256": "a8ac0d94e22e8daaea0bf02def650c40a2d0e080a82e4a1b54c2e0c53cd6f3ae",
        "gitBlob": "d9da65a0f21b2f5805509b77fd3e6df94e2d43ab"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/38c1f074a1de74a04f1c1087509ba779ecdf0706984e67d4c0bb1a4bb3d56910.json",
        "mode": "100644",
        "bytes": 7458,
        "sha256": "38c1f074a1de74a04f1c1087509ba779ecdf0706984e67d4c0bb1a4bb3d56910",
        "gitBlob": "8a8bcecfc901e47f167fd35bd7bdad0dee3ddbb7"
      }
    },
    {
      "before": {
        "path": "app/app/settings/settings-screen.tsx",
        "mode": "100644",
        "bytes": 14772,
        "sha256": "2fd5b4ebe73d8594bb724c20ca3bbb366ebdc9f68c642110f41e7e15526c3f24",
        "gitBlob": "785b02bedb88f30b79621a3ad27f8e5306621933"
      },
      "current": {
        "path": "app/app/settings/settings-screen.tsx",
        "mode": "100644",
        "bytes": 15808,
        "sha256": "0af45dab810a05eff418b357df0b06e462ef17bf744bc3a674ea547a4a8283d6",
        "gitBlob": "8f67eb34102dfcfac1850e39157c400a6cf84710"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/4070648142bffbf24a3c7156c0977e9aa03fbefed7551f183e9846db92cf291c.json",
        "mode": "100644",
        "bytes": 38669,
        "sha256": "4070648142bffbf24a3c7156c0977e9aa03fbefed7551f183e9846db92cf291c",
        "gitBlob": "92ed16d8f24c8973dfdb361954103ccae1d40403"
      }
    },
    {
      "before": {
        "path": "app/app/trades/[tradeId]/edit/page.tsx",
        "mode": "100644",
        "bytes": 6289,
        "sha256": "75a1d5e41ad2a4984be1ce834adfcd87f45c08cad0b8fc577139bae9fa75a93a",
        "gitBlob": "a4b1846a833213217b7c925bef65882f36a3f7b4"
      },
      "current": {
        "path": "app/app/trades/[tradeId]/edit/page.tsx",
        "mode": "100644",
        "bytes": 6303,
        "sha256": "3a10b31a0b67273bd7d8c29d4316f68627c64b39c2234be5d581796217120d2c",
        "gitBlob": "0a7ac322023155313093c8735c540c9aec4b2009"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/42e7fafa1670c55d83284d010c5c87aab29523b19b35e67a7bf71dcd988a3246.json",
        "mode": "100644",
        "bytes": 5538,
        "sha256": "42e7fafa1670c55d83284d010c5c87aab29523b19b35e67a7bf71dcd988a3246",
        "gitBlob": "a9369b1afe0cf934de810a017d34638bdc5b93e5"
      }
    },
    {
      "before": {
        "path": "app/app/trades/[tradeId]/page.tsx",
        "mode": "100644",
        "bytes": 12146,
        "sha256": "323ffd782c6e8cfc1d251b8f395f0effaf9fdc3c86601b0a3930a59e654c5df5",
        "gitBlob": "f6585248a0fa55013d3eaf033fa1117bd44450d7"
      },
      "current": {
        "path": "app/app/trades/[tradeId]/page.tsx",
        "mode": "100644",
        "bytes": 12160,
        "sha256": "8e5b5a982c9cf38b2d6cf6c73f99c4e4e075e2cf85897d9ea15495d8de40042c",
        "gitBlob": "f1b974f22d77c23394d864f85a2fc9c66dc0cec2"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/a37fbf62f3c5efb134df9aadb9c63af4130f2e732d33bc0e3ce6b1349865e128.json",
        "mode": "100644",
        "bytes": 17770,
        "sha256": "a37fbf62f3c5efb134df9aadb9c63af4130f2e732d33bc0e3ce6b1349865e128",
        "gitBlob": "b6746ddf5e3afe5e7ea27294ebd643271413ff5a"
      }
    },
    {
      "before": {
        "path": "app/app/trades/import/page.tsx",
        "mode": "100644",
        "bytes": 2992,
        "sha256": "3a754669418ad970e18c209f4a0621c5a6d3826d00f8b86413ea97aeb25166c1",
        "gitBlob": "a914c95b6c9ace460180530594a1ed941ec4bfeb"
      },
      "current": {
        "path": "app/app/trades/import/page.tsx",
        "mode": "100644",
        "bytes": 3006,
        "sha256": "0299d23d809ed540c6f0b28333bab0f6595381ccb7e641f458c14f36a4334a52",
        "gitBlob": "954f236835d0d79be00ca142306ee401a9dacc0f"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/6310a941683d90a8ba0f0ee033d58c9eaa20879fd1120e70fc571fc5808f787a.json",
        "mode": "100644",
        "bytes": 2506,
        "sha256": "6310a941683d90a8ba0f0ee033d58c9eaa20879fd1120e70fc571fc5808f787a",
        "gitBlob": "c6c98fc5b70f822cfceb82837598517b8c298a64"
      }
    },
    {
      "before": {
        "path": "app/app/trades/loading.tsx",
        "mode": "100644",
        "bytes": 2619,
        "sha256": "6511075a2617262db4ef708a185a3946d5c25a444dd0cff2dc8def1e780c6d44",
        "gitBlob": "c3ddd7e10b3a99485291de25288f2da4ac217fff"
      },
      "current": {
        "path": "app/app/trades/loading.tsx",
        "mode": "100644",
        "bytes": 2705,
        "sha256": "0ea80dbb88889ce3c691f74a568ec14ca092ed365eac64c38dbb1c0c20c1abd2",
        "gitBlob": "1c07bb97ece996f52986cefe585c0c472c092e6d"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/022b2433401cfd7e26646822187b4f042b387eb6ac29d816c38a1a669be01a51.json",
        "mode": "100644",
        "bytes": 5864,
        "sha256": "022b2433401cfd7e26646822187b4f042b387eb6ac29d816c38a1a669be01a51",
        "gitBlob": "9fd82e2cd7b007ad80beb3a723f94c3958427999"
      }
    },
    {
      "before": {
        "path": "app/app/trades/new/page.tsx",
        "mode": "100644",
        "bytes": 6628,
        "sha256": "4d7cab55bee2c5d61ff6d8702c64197f833e50c2ce4870d760d985af45380ada",
        "gitBlob": "147b90716054fe18c6b6032e8cc084e2dc5464bc"
      },
      "current": {
        "path": "app/app/trades/new/page.tsx",
        "mode": "100644",
        "bytes": 6642,
        "sha256": "3302c7d22b4c155f13eb952a856634940538c34fe3752f419ff22121cef89f41",
        "gitBlob": "fd2daeef6aae4182c7d66908ffa80032617e7fb6"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/fc40eeb7d6a98aadc9d67fd8a0c8e77d294190b168136ffe63a16988f724c42a.json",
        "mode": "100644",
        "bytes": 6858,
        "sha256": "fc40eeb7d6a98aadc9d67fd8a0c8e77d294190b168136ffe63a16988f724c42a",
        "gitBlob": "0642dfcd2b7f0974ccbed4437fe2c2592b99a18a"
      }
    },
    {
      "before": {
        "path": "app/app/trades/page.tsx",
        "mode": "100644",
        "bytes": 6517,
        "sha256": "98ef0ee5927ebe38c090dbc7e9cc22cc72f59bb8efe173e228f4af0d37ce932a",
        "gitBlob": "541e4ab45dd9f650c3bc299ec83dbcfe8ec22963"
      },
      "current": {
        "path": "app/app/trades/page.tsx",
        "mode": "100644",
        "bytes": 6531,
        "sha256": "3d91303a6f5ed3c8581957c0606c24ad2176ffa8888f46988e1b362459a5344e",
        "gitBlob": "5fe8d3747c045392cde8e99a78681c0b2751b86e"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/02524162015a12e30ff86e422a324db9701826f28e24c442efe1e3b2d95b82cb.json",
        "mode": "100644",
        "bytes": 9438,
        "sha256": "02524162015a12e30ff86e422a324db9701826f28e24c442efe1e3b2d95b82cb",
        "gitBlob": "396b4d57958f6bc134b0e77a584055c402fea3f6"
      }
    },
    {
      "before": {
        "path": "app/app/trial-note-actions.ts",
        "mode": "100644",
        "bytes": 4490,
        "sha256": "b31b18fe883266c96d66a334d997eb12de4f44b0c1f8584959f16dbcbc9305e1",
        "gitBlob": "8d86b92048ed8b535ecc24aac809f420c129ef70"
      },
      "current": {
        "path": "app/app/trial-note-actions.ts",
        "mode": "100644",
        "bytes": 4561,
        "sha256": "1bedb0305815c6867dbb67dfe369691bf0906504f5138eda41651a3322806575",
        "gitBlob": "0e76df6d5c5c658d6b3776ea8bbf8cc360a11a10"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/038e07907e3be8af5ec37ec10ef7acb56f1055ad1b02cc50071d1b1fbeda27b3.json",
        "mode": "100644",
        "bytes": 11755,
        "sha256": "038e07907e3be8af5ec37ec10ef7acb56f1055ad1b02cc50071d1b1fbeda27b3",
        "gitBlob": "bb991e3779c7b458975a1c2566430836d179e877"
      }
    },
    {
      "before": {
        "path": "app/layout.tsx",
        "mode": "100644",
        "bytes": 2373,
        "sha256": "e28de7ad0b4244f171b965e6fae0a4eb7e58f88330ed13e6d92418b233983ab6",
        "gitBlob": "f8f1fa9ef3c014c181d0d1d5e827f7b5b87d6f6b"
      },
      "current": {
        "path": "app/layout.tsx",
        "mode": "100644",
        "bytes": 2388,
        "sha256": "75ad0a2dcbf90c1bfea0258649148bd6904a39ee87f700c6fd8702940ca34085",
        "gitBlob": "ed4b8dece1ed605c6bc04dbdba08fb237c5ee4cb"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/e65531ab531225a4d058ad831d8e5108a1979d36be10f18f94f2ee5a40d79d29.json",
        "mode": "100644",
        "bytes": 122,
        "sha256": "e65531ab531225a4d058ad831d8e5108a1979d36be10f18f94f2ee5a40d79d29",
        "gitBlob": "4c3901da5e4a55abfaf0d7a3a2dc13e65cbd0066"
      }
    },
    {
      "before": {
        "path": "components/app/AccountPro.tsx",
        "mode": "100644",
        "bytes": 35968,
        "sha256": "6b5315961ccf74f77bff0c2774288191b1024d0af15e9e8027f118974c546533",
        "gitBlob": "2629ac112dd14ef33379439deb9c3746e3c75b8b"
      },
      "current": {
        "path": "components/app/AccountPro.tsx",
        "mode": "100644",
        "bytes": 36247,
        "sha256": "95d3e12d02900bfebb72fbefd8f9204308c8a5f221aa06bea6aea7503f34dfa9",
        "gitBlob": "38184e2e587940959bde6b623afa9668fef822c2"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/3ba07fed27e3cc11946728500a4033ee75420467dd8d5f5ce94798046f8fb146.json",
        "mode": "100644",
        "bytes": 92986,
        "sha256": "3ba07fed27e3cc11946728500a4033ee75420467dd8d5f5ce94798046f8fb146",
        "gitBlob": "995d9380964cb70d8dd24adcd3f5ed5410667b87"
      }
    },
    {
      "before": {
        "path": "components/app/AccountsWorkspace.tsx",
        "mode": "100644",
        "bytes": 29158,
        "sha256": "e1c8e2e6ef6ab75865357df15f056a0ee187c244dec47a874c5ec97ea1e5f19d",
        "gitBlob": "6947f52602232b6c2cd83ac2dae0409ef5807b5d"
      },
      "current": {
        "path": "components/app/AccountsWorkspace.tsx",
        "mode": "100644",
        "bytes": 29212,
        "sha256": "b03657272ed1dd6f9c1c5bf26248b649c80dc12243b37497ab87c031557dfa94",
        "gitBlob": "4d8024ba43521ccbd8b190b52b1831c2da1128ca"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/a7704f9960bde677edbccfc5ca2cf39ce5ae06cdcaf29a9c7d466d1482afcd71.json",
        "mode": "100644",
        "bytes": 56397,
        "sha256": "a7704f9960bde677edbccfc5ca2cf39ce5ae06cdcaf29a9c7d466d1482afcd71",
        "gitBlob": "853e3c448de3cec7175c5e2e9a5bcf238007902f"
      }
    },
    {
      "before": {
        "path": "components/app/CalendarFirstRun.tsx",
        "mode": "100644",
        "bytes": 14931,
        "sha256": "9238456f8feaa1297f3f5f235d573c794a7ff9126d7477a7e5eaad7243fea036",
        "gitBlob": "9f995cf2effb76e4fec33323f59892a39fc89442"
      },
      "current": {
        "path": "components/app/CalendarFirstRun.tsx",
        "mode": "100644",
        "bytes": 14928,
        "sha256": "2712b9c85c1fcefec153c0d151be281feaa94e1596e142094c3ae178fafa0c8c",
        "gitBlob": "c25870c559c6e77c7be34aa9ba5cd4a3e57ffab5"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/0755eaa736c9729ddaa2a7c436cc9ed664ed0d8252d5a9f0d3c64855b39e31ba.json",
        "mode": "100644",
        "bytes": 123,
        "sha256": "0755eaa736c9729ddaa2a7c436cc9ed664ed0d8252d5a9f0d3c64855b39e31ba",
        "gitBlob": "6dbb088d9bee6ec4cdc0c8ad7702984733394e9d"
      }
    },
    {
      "before": {
        "path": "components/app/InsightsFirstRun.tsx",
        "mode": "100644",
        "bytes": 16399,
        "sha256": "481c42a4ccddaabb602a8b70d8879f0b3e4219dcb28b7177787fd912e5bb25eb",
        "gitBlob": "ffe8d9c8e9f3dea3d43723fa3fd90975e456a080"
      },
      "current": {
        "path": "components/app/InsightsFirstRun.tsx",
        "mode": "100644",
        "bytes": 16396,
        "sha256": "5bef13aa1c8ba3bf9014df020f8fafccd84fe0b77b8e389b27975788571902fd",
        "gitBlob": "111ae9a1b1fa739ed0d46d8534db4550e6e18055"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c6864a91a966ec9785f16a3cf8b3e45c4a6d380ebe4435664f40435ddae92b52.json",
        "mode": "100644",
        "bytes": 123,
        "sha256": "c6864a91a966ec9785f16a3cf8b3e45c4a6d380ebe4435664f40435ddae92b52",
        "gitBlob": "6f2768dffcd17ed33db17406ab02d624f6d5f89c"
      }
    },
    {
      "before": {
        "path": "components/app/PlaybookList.tsx",
        "mode": "100644",
        "bytes": 30242,
        "sha256": "7f73f1461f32958df46d26fefbb7189562e0342ddcdc8ae929239fac369eab50",
        "gitBlob": "b2abc28a035f2d3de171c68d2a570266b80b97cb"
      },
      "current": {
        "path": "components/app/PlaybookList.tsx",
        "mode": "100644",
        "bytes": 30341,
        "sha256": "0cee677a8eb09d500c138d874a36a0dfbb134ab2383a39cc1517bb1c417138c9",
        "gitBlob": "86c894051d6af5abe12da0f70ff877df91f5fa68"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/40b1b716cab44f82688a4967c1de1d237a204d854f29c17894fc7dd973303e02.json",
        "mode": "100644",
        "bytes": 15652,
        "sha256": "40b1b716cab44f82688a4967c1de1d237a204d854f29c17894fc7dd973303e02",
        "gitBlob": "868f6d2229d7473358d4fe1297335da4822b092e"
      }
    },
    {
      "before": {
        "path": "components/app/RouteFreshness.tsx",
        "mode": "100644",
        "bytes": 2466,
        "sha256": "51953e59449d3810cf6937496cdbe3df8ac1f8f1c579628ca6b5beba0d99cd39",
        "gitBlob": "467ccc4154b8db9102223a7baff02154af1459be"
      },
      "current": {
        "path": "components/app/RouteFreshness.tsx",
        "mode": "100644",
        "bytes": 2566,
        "sha256": "a2c2191e30031fcefd7e1575dfd4c57455581c0e8d26bdc6e97c065e4b0a8e39",
        "gitBlob": "6ab85076680436e5db5dec39bbcbf426380173ca"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/f0aebc2bcce6c2b53fef5b1cc34efa433eeca4383888a31fd1e62bdd7b4df76c.json",
        "mode": "100644",
        "bytes": 6368,
        "sha256": "f0aebc2bcce6c2b53fef5b1cc34efa433eeca4383888a31fd1e62bdd7b4df76c",
        "gitBlob": "e50b18b54121977de8a0080b51d504d94214f0ca"
      }
    },
    {
      "before": {
        "path": "components/app/TradesChrome.tsx",
        "mode": "100644",
        "bytes": 2660,
        "sha256": "30e5ba7bcb50b4e094fcc562041367536c33c13c01ec427755a72685fc68a79c",
        "gitBlob": "b5e28879731207cb7bc0416ab90f2d51eabcee6f"
      },
      "current": {
        "path": "components/app/TradesChrome.tsx",
        "mode": "100644",
        "bytes": 2657,
        "sha256": "bd98289f8a62f27bd7a1937618a91993b584ab97f2da355fb07637d450548c90",
        "gitBlob": "6ac4935874260418ca682192dd64839f37a9e9ab"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/9d1739dadfdb0a0fb657758b6d684688c5c1c230cd17529705e8fef0b7dcefab.json",
        "mode": "100644",
        "bytes": 122,
        "sha256": "9d1739dadfdb0a0fb657758b6d684688c5c1c230cd17529705e8fef0b7dcefab",
        "gitBlob": "93380df8dc88108321b008ed8b483b8e57ea71e3"
      }
    },
    {
      "before": {
        "path": "components/app/TransitionStyles.tsx",
        "mode": "100644",
        "bytes": 1208,
        "sha256": "cfcd280d62acaa8f8b916f623b5c5c90817449fc1ac1438729896a5e02a501e0",
        "gitBlob": "9734719ea7ee1a9863e7c6bdbbeeff001c9ff343"
      },
      "current": {
        "path": "components/app/TransitionStyles.tsx",
        "mode": "100644",
        "bytes": 1611,
        "sha256": "f5428c239685d600728e06c8b3527be6d639080bd8aa144b030135041eed575a",
        "gitBlob": "35597e39e2915c8c241f1eb10137ac94d64f48d7"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/b8da6fd27fe24142973a0686230843520e71f6c94812a5161142629da61feb0a.json",
        "mode": "100644",
        "bytes": 1357,
        "sha256": "b8da6fd27fe24142973a0686230843520e71f6c94812a5161142629da61feb0a",
        "gitBlob": "e39d350a5715cade88403b9e8e649ba622547c44"
      }
    },
    {
      "before": {
        "path": "components/app/WorkspaceLoadingBackdrop.tsx",
        "mode": "100644",
        "bytes": 842,
        "sha256": "f13dc6a35fa12c73d764027fae735f6ecc96fa003c91e9b9896053f9dbf6282d",
        "gitBlob": "990a629fb0726a63466340f798cb2ad8580a579b"
      },
      "current": {
        "path": "components/app/WorkspaceLoadingBackdrop.tsx",
        "mode": "100644",
        "bytes": 800,
        "sha256": "14abe2038e9b9d68d2bcf331a0a714fb130905a68362f845f98fccc43e7af3f6",
        "gitBlob": "a8b4a430db7c912a86b004412cbd461c50c5107d"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/87af4e157c4952d95f9fe90bbee70f27b9100edc01037819092de1b7714cb142.json",
        "mode": "100644",
        "bytes": 1979,
        "sha256": "87af4e157c4952d95f9fe90bbee70f27b9100edc01037819092de1b7714cb142",
        "gitBlob": "3b7444d24a9661beae4aebcc9fc55ec17d133b05"
      }
    },
    {
      "before": {
        "path": "components/app/coach/room/ConversationView.tsx",
        "mode": "100644",
        "bytes": 17747,
        "sha256": "80176785fda47df3ce2620fc7bfd6a6f20d5781b1874682c68aed6ad1dcb31bc",
        "gitBlob": "036f393093322ae3c6a07109b0d199a281b26c94"
      },
      "current": {
        "path": "components/app/coach/room/ConversationView.tsx",
        "mode": "100644",
        "bytes": 18973,
        "sha256": "4c591fdf2cdcfc00a43846f03c282dfa2dfeb46e9e0807fecbd6cf9e4dc80987",
        "gitBlob": "c697dc3e1a60e020ce4d72c12d5d5ad330d47355"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/37343a6eb1451d49dbb4087d1706131719533b602c070156fd20944148212403.json",
        "mode": "100644",
        "bytes": 36526,
        "sha256": "37343a6eb1451d49dbb4087d1706131719533b602c070156fd20944148212403",
        "gitBlob": "07b2c6688bfc6d44f2f727cb901a57f9758f4209"
      }
    },
    {
      "before": {
        "path": "components/app/finance/FinanceHeader.tsx",
        "mode": "100644",
        "bytes": 17433,
        "sha256": "cfe003d38d2afbebaa7a26fe0bbada8975523ebf5eb05dd96c41946d937c4369",
        "gitBlob": "5c41a14937d887ea8ed1db03002bb5c936db121d"
      },
      "current": {
        "path": "components/app/finance/FinanceHeader.tsx",
        "mode": "100644",
        "bytes": 17623,
        "sha256": "5ab249b1b4c96b0af8fe48f40e4783629e446459382f278733b6d1a2462ea2e0",
        "gitBlob": "6ae10dbcd9f9b9921e6eb3835a88c02694f54714"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/a9a9c0f38a4575f232d6fcb8d834079df0eefcf3c41739661af7b16f3d5954f9.json",
        "mode": "100644",
        "bytes": 10123,
        "sha256": "a9a9c0f38a4575f232d6fcb8d834079df0eefcf3c41739661af7b16f3d5954f9",
        "gitBlob": "9e5ca348f337b484ef466b36e37190d41970c00c"
      }
    },
    {
      "before": {
        "path": "components/app/finance/OverviewParts.tsx",
        "mode": "100644",
        "bytes": 12227,
        "sha256": "23908696118fa2d6fa85b846b81b4510000206a9a12cebc03115e82842c86189",
        "gitBlob": "aa44894dac13d79a78e6a2c0ba57732bc6ced6ea"
      },
      "current": {
        "path": "components/app/finance/OverviewParts.tsx",
        "mode": "100644",
        "bytes": 12410,
        "sha256": "bf05db67cbcf4eeb3cafd95e42cba479f798ac66255215d2cde8cd60cf87b9cc",
        "gitBlob": "415547952d24382dfa6742009bd218c869237a82"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/d0ef21515d58612cda8594feb0fa4ad9ba10d67eb42a42d6984b03cb7f4dc924.json",
        "mode": "100644",
        "bytes": 17425,
        "sha256": "d0ef21515d58612cda8594feb0fa4ad9ba10d67eb42a42d6984b03cb7f4dc924",
        "gitBlob": "c86fbf428fa2c1ef6c97191a8a856d798e3d2dcd"
      }
    },
    {
      "before": {
        "path": "components/app/home/HomeDashboard.tsx",
        "mode": "100644",
        "bytes": 29737,
        "sha256": "f0a87fe6465d71f2ba90f27a063947c1471bdaac5a37ca24455e79f2c5aae6dc",
        "gitBlob": "7e9e7656e2dfe610a3b6b6654bc4a5ba2367525d"
      },
      "current": {
        "path": "components/app/home/HomeDashboard.tsx",
        "mode": "100644",
        "bytes": 29848,
        "sha256": "76fc292f96c1dc583a52c4ad7781fb34ea4ddcd5d2dd131575cf0c67d08571b7",
        "gitBlob": "8a9e324ed07811097cd89ebd21aef731c87eec19"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/35f2e31bc2938c4f307646f4fe52f94c39fa77cec5083f3919ca679478b51327.json",
        "mode": "100644",
        "bytes": 15571,
        "sha256": "35f2e31bc2938c4f307646f4fe52f94c39fa77cec5083f3919ca679478b51327",
        "gitBlob": "198c5978c06baa3981f39c4f7cfea4bfbfab9b26"
      }
    },
    {
      "before": {
        "path": "components/app/home/HomeFirstRun.tsx",
        "mode": "100644",
        "bytes": 22077,
        "sha256": "b1b3c603369839831b8d71512922bd1104902089a40fe655d17d3b8297753e18",
        "gitBlob": "c9fd1b9fd9aad6bdbfce97715e474af73c6e75ba"
      },
      "current": {
        "path": "components/app/home/HomeFirstRun.tsx",
        "mode": "100644",
        "bytes": 22074,
        "sha256": "1a8c50cc2cd90d6db88e9fe18a8a3fb28d658ee4eece582eae0c3b570245850e",
        "gitBlob": "c4aad3b960208c87ccfe8cc9b9bc5eccf53b36ed"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/bf211efadd10cec1cf610b03f65089111406c80921b1d0664b53c80f5b57b0a8.json",
        "mode": "100644",
        "bytes": 125,
        "sha256": "bf211efadd10cec1cf610b03f65089111406c80921b1d0664b53c80f5b57b0a8",
        "gitBlob": "13932a5723937d071bc38dc5661a305d5634012c"
      }
    },
    {
      "before": {
        "path": "components/app/import/TradeImportEntry.tsx",
        "mode": "100644",
        "bytes": 4180,
        "sha256": "a5675dae4e20ffcc9a8f54c8034824ba245a6466d296b5df5672eb7318b91c0a",
        "gitBlob": "a47466e508caec9077048580792e4ccd630da5a7"
      },
      "current": {
        "path": "components/app/import/TradeImportEntry.tsx",
        "mode": "100644",
        "bytes": 4372,
        "sha256": "7e363c7215fc16dab2417c48824dcc9bb8b8b43ba9f84bb7bef550e2d40d1b81",
        "gitBlob": "a05c2b65df02a98e1932a90cc8fb7d4414d27ea5"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/dab0a0758d1ff1566b248a839264bac74da56622fd9af88a8538914078614f21.json",
        "mode": "100644",
        "bytes": 4949,
        "sha256": "dab0a0758d1ff1566b248a839264bac74da56622fd9af88a8538914078614f21",
        "gitBlob": "261884004eda8fc44a67f9b9534d7a7497d87e54"
      }
    },
    {
      "before": {
        "path": "components/app/import/import-client-port.ts",
        "mode": "100644",
        "bytes": 7425,
        "sha256": "64db7bb4de7bce13081a3c4926af019a2b8e8d1eb2f4a8fa25110510d4f2c76a",
        "gitBlob": "af8003ce7cebe132f222924232849c6da65323cd"
      },
      "current": {
        "path": "components/app/import/import-client-port.ts",
        "mode": "100644",
        "bytes": 7906,
        "sha256": "04964a206d93c192dbe17f55c431358792cbcb56729e63cdbf5b4ff0c192b097",
        "gitBlob": "dce38a8832947406e4e20ae27fd6d7c2507d4365"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/53621e6bd5e581f416cce0f066a1c5ed0fd14a11f0ca215dbbeab4fa7bdc3b23.json",
        "mode": "100644",
        "bytes": 15573,
        "sha256": "53621e6bd5e581f416cce0f066a1c5ed0fd14a11f0ca215dbbeab4fa7bdc3b23",
        "gitBlob": "87d724a998334cd9cc0f7d86a5ea635381aa2cc2"
      }
    },
    {
      "before": {
        "path": "components/app/insights/InsightsLedger.tsx",
        "mode": "100644",
        "bytes": 32118,
        "sha256": "5509b02dd12e61efe60ec94dc2420713e9916e4daffbb9a62d1bc8324dea34e4",
        "gitBlob": "00f81012f8b13a72377663e2e7abf03a4061e28d"
      },
      "current": {
        "path": "components/app/insights/InsightsLedger.tsx",
        "mode": "100644",
        "bytes": 32279,
        "sha256": "d5357604505613c191e5d92e9c852e0d34faee2e248626472c2dc8d73d2bbc37",
        "gitBlob": "0eb55bdf22c7d2a776bff1fd53132ad8f6f3740c"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/d64a3e45452c57bd7386bfa3856cab0616bfc27b7439d68038c56e4646ece6b3.json",
        "mode": "100644",
        "bytes": 13524,
        "sha256": "d64a3e45452c57bd7386bfa3856cab0616bfc27b7439d68038c56e4646ece6b3",
        "gitBlob": "ead0eb943c0439a4efa4807259d89b451f9bd493"
      }
    },
    {
      "before": {
        "path": "components/app/insights/InsightsScreen.tsx",
        "mode": "100644",
        "bytes": 51741,
        "sha256": "417d98995998ef117a6a9b0311f1cf721541e0ff1af7391974e938c409332a03",
        "gitBlob": "daf277f304a59fe69fb713ca35f17729d9be19c2"
      },
      "current": {
        "path": "components/app/insights/InsightsScreen.tsx",
        "mode": "100644",
        "bytes": 51738,
        "sha256": "80245cb143e44aaec24764630034689092d1b17973a0be612ad8f24aa08c7bde",
        "gitBlob": "d6547443c2697a2f43221c5682523fe521c3d37d"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/5f5f0cb6e74a62053b31623b28819db90abb4f266c798663aa3b1b3eac7e5652.json",
        "mode": "100644",
        "bytes": 125,
        "sha256": "5f5f0cb6e74a62053b31623b28819db90abb4f266c798663aa3b1b3eac7e5652",
        "gitBlob": "363c5f67b4705e251f2926a6c9fc59ed2370cc62"
      }
    },
    {
      "before": {
        "path": "components/app/trades/TradeFills.tsx",
        "mode": "100644",
        "bytes": 10954,
        "sha256": "0286d0c9027efefa42e75e0b69f4295c3ff9c67d34c32bc83299b0148e54d226",
        "gitBlob": "73f76e893c8a5c419968bf14170b279009f00ea3"
      },
      "current": {
        "path": "components/app/trades/TradeFills.tsx",
        "mode": "100644",
        "bytes": 11270,
        "sha256": "77860a6fe4c6ba8f2e28c077ef19305f50a5195142781a610efcdb9d2dcfc05e",
        "gitBlob": "ae5d080d682fd2d2bef7cc782ee40296c282beca"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/30c71a4b0b07478b0d61e34259a60493aa3f3d65fb96fb2d7a273ac183f14731.json",
        "mode": "100644",
        "bytes": 991,
        "sha256": "30c71a4b0b07478b0d61e34259a60493aa3f3d65fb96fb2d7a273ac183f14731",
        "gitBlob": "6c01331a30020576fcf08413350baaa905dc3782"
      }
    },
    {
      "before": {
        "path": "components/app/trades/TradesList.tsx",
        "mode": "100644",
        "bytes": 25314,
        "sha256": "c98a25a8e3f6794adc6c6523af1a4cf7793e5842770fcc282aadb5f6cafc03c8",
        "gitBlob": "bf7ce9db61c19404565c8cbd7e7a1a4f346596d9"
      },
      "current": {
        "path": "components/app/trades/TradesList.tsx",
        "mode": "100644",
        "bytes": 25308,
        "sha256": "8cbf2e8aa4a51f5cd8cbe6f9e213b4854eb50954d4f3052d94fb2c9b761c45aa",
        "gitBlob": "5f73ce75d37f72b8009e30e3fb68ca05ce072c48"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c40e55989cf26897b4b761769c2d11c8ca0c0171795fdc3ebda3950c1fde393c.json",
        "mode": "100644",
        "bytes": 31103,
        "sha256": "c40e55989cf26897b4b761769c2d11c8ca0c0171795fdc3ebda3950c1fde393c",
        "gitBlob": "4e485277e876e4c2fb7b3be7230b0576366d45f9"
      }
    },
    {
      "before": {
        "path": "components/app/trial/BillingScreen.tsx",
        "mode": "100644",
        "bytes": 9789,
        "sha256": "1c4eea4ef614115a39cb2821fad8034583d5758a67423b21c4c0b779cc80c790",
        "gitBlob": "617f7b8340520b0c546f89e378ae612437a988ac"
      },
      "current": {
        "path": "components/app/trial/BillingScreen.tsx",
        "mode": "100644",
        "bytes": 9771,
        "sha256": "3f11d4b8595970cad2ff3d1cfe1cf8dbc26127a2b5516911375d41294b7e929f",
        "gitBlob": "029f61fc24af8cbec0d86ec92e9bcb4d7202ee87"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/2a4babfcad04f3d00c6a16c144518b015754ef42c2483d501bd6913129999400.json",
        "mode": "100644",
        "bytes": 111,
        "sha256": "2a4babfcad04f3d00c6a16c144518b015754ef42c2483d501bd6913129999400",
        "gitBlob": "8f5fec7d3f57908a603675a17dd1decf4d019da0"
      }
    },
    {
      "before": {
        "path": "components/app/trial/PaidAccessGate.tsx",
        "mode": "100644",
        "bytes": 4839,
        "sha256": "3ca13a2d4d521525f0f5c3a2c95bef92ed2516cd3038af4fbfcffe4ceededd66",
        "gitBlob": "eea588701eaa6e9fdc55fd23d6dcb9ced711d9c2"
      },
      "current": {
        "path": "components/app/trial/PaidAccessGate.tsx",
        "mode": "100644",
        "bytes": 4836,
        "sha256": "10a6f1fe332825de02546f817e0965a1841a5aeafae451d94c7481e83318f263",
        "gitBlob": "204a479d927a30e48c4bb00b269cabbd1651cfec"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/194c33f30ec082df834a7d49a74d440350eb08c05f907e75d6b9154cc16392bd.json",
        "mode": "100644",
        "bytes": 122,
        "sha256": "194c33f30ec082df834a7d49a74d440350eb08c05f907e75d6b9154cc16392bd",
        "gitBlob": "6a94bd53413c75555cb6c8266efdc7215dabfd7e"
      }
    },
    {
      "before": {
        "path": "components/app/trial/TrialNotices.tsx",
        "mode": "100644",
        "bytes": 25709,
        "sha256": "c4f4f799913da01d4936ae140dce9c7eb3d586e3e47a2651bd3b26b6d92e6c5f",
        "gitBlob": "4319167a6552257ed6e6b4c3530c5630b3ebf85b"
      },
      "current": {
        "path": "components/app/trial/TrialNotices.tsx",
        "mode": "100644",
        "bytes": 24398,
        "sha256": "eb9114b2e6bc58f89be7b9dfccba09ae00000218997b654f7706009f169176b6",
        "gitBlob": "7876b65458adcad07e963bcae835507a416e1708"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/176f9a9ce578fcb14ab28553d28f2ea26aa26ab0a84bb32b2bccec1664ff0034.json",
        "mode": "100644",
        "bytes": 51392,
        "sha256": "176f9a9ce578fcb14ab28553d28f2ea26aa26ab0a84bb32b2bccec1664ff0034",
        "gitBlob": "b48fc5c5ea55334fb532ff70eb63ca8e1cc724f9"
      }
    },
    {
      "before": {
        "path": "components/app/workspace-theme.ts",
        "mode": "100644",
        "bytes": 694,
        "sha256": "5d03bec4791698991f7554d3314991fdbe87725abccbb155a144a511e73ddc7e",
        "gitBlob": "618150342df19f6ba2993217d51a8fbb527b1b44"
      },
      "current": {
        "path": "components/app/workspace-theme.ts",
        "mode": "100644",
        "bytes": 1598,
        "sha256": "4a6b87bea5f74b63ce455b18bbdfa0c0f8aafe1af550d7d8f94eda0b6efa8568",
        "gitBlob": "dd144b7f13a1fb2e27f43f2d253b59739439acbb"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/0d957702f4ff0a03b1cc96e5c4e500eaf509ebcfded50a12ffb4a04bcea1261f.json",
        "mode": "100644",
        "bytes": 2990,
        "sha256": "0d957702f4ff0a03b1cc96e5c4e500eaf509ebcfded50a12ffb4a04bcea1261f",
        "gitBlob": "1c34fc07ee6de9beb1f35eaf7ec220fe5b8c8d7b"
      }
    },
    {
      "before": {
        "path": "components/auth/AuthAside.tsx",
        "mode": "100644",
        "bytes": 4070,
        "sha256": "6f91667f26ae5400ee9f80123100aa40ea532e11bb8835fd95b79e32fdda6ad9",
        "gitBlob": "24d1bcd45ef9283c6303154f19309a9f81ec9218"
      },
      "current": {
        "path": "components/auth/AuthAside.tsx",
        "mode": "100644",
        "bytes": 4159,
        "sha256": "8d480b889467c92b099f44a835196f89e41d71e780ca9b756f6e0f278cb4e486",
        "gitBlob": "990cf2b70ef6c597ad042ee8e6988462d2e1fe1a"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/56bd264e3f63797184f2e84224da001bf9c517f08222700896169157f2990223.json",
        "mode": "100644",
        "bytes": 7070,
        "sha256": "56bd264e3f63797184f2e84224da001bf9c517f08222700896169157f2990223",
        "gitBlob": "c040018126db249589eb967946d8c6949a5b6d04"
      }
    },
    {
      "before": {
        "path": "components/site/AreaDemo.tsx",
        "mode": "100644",
        "bytes": 13895,
        "sha256": "7479cae105d43c046e397773068be3b52a251cf414f39d9f22944ef7d8c62d04",
        "gitBlob": "774067937415ea99d947906389af797dcd5e7d72"
      },
      "current": {
        "path": "components/site/AreaDemo.tsx",
        "mode": "100644",
        "bytes": 13897,
        "sha256": "c9abe81b83d74369060fc18cd4d42092cb9fd48e1019fcf3c911d98a98770b0c",
        "gitBlob": "62d4ee38c406c4e5ed05b15a4b0f2756faa49119"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/94f1c27934bfc283515c27b609685a2aa6fd50abed0806ec2f670092b9e2820f.json",
        "mode": "100644",
        "bytes": 104,
        "sha256": "94f1c27934bfc283515c27b609685a2aa6fd50abed0806ec2f670092b9e2820f",
        "gitBlob": "20d4bfe9fec75bb6b6c5dd341e14e7020a95ff45"
      }
    },
    {
      "before": {
        "path": "components/site/HeroStage.tsx",
        "mode": "100644",
        "bytes": 6241,
        "sha256": "944e83ec74723598abe5e4a68d531767224f783b1571b957aa9f6000e39b6bd6",
        "gitBlob": "86e3bd8285751297e82850d5c0ea629904174423"
      },
      "current": {
        "path": "components/site/HeroStage.tsx",
        "mode": "100644",
        "bytes": 6250,
        "sha256": "d8976700510def60417208c2d74f7400731e49ea43025b1788ecc8b9b72350bc",
        "gitBlob": "c747fda3c132facc57579dbc0e729070c862fe20"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/5de97acb42396efcbceaefb9a1e3f3ff1b6e9de82dc8dda299af6b2e5c390fb1.json",
        "mode": "100644",
        "bytes": 13281,
        "sha256": "5de97acb42396efcbceaefb9a1e3f3ff1b6e9de82dc8dda299af6b2e5c390fb1",
        "gitBlob": "9996ca28df2509936bb5576caedb8f5b286be813"
      }
    },
    {
      "before": {
        "path": "components/site/HomeHero.tsx",
        "mode": "100644",
        "bytes": 4029,
        "sha256": "dd569ef3985390b13323dd82197e7bb49e08babf434373cdf825d0e7bf34a45c",
        "gitBlob": "25fb4117f4db4dc4ac506e6fb6d847ad52a928b2"
      },
      "current": {
        "path": "components/site/HomeHero.tsx",
        "mode": "100644",
        "bytes": 4065,
        "sha256": "2d59b410f95eee90a909a0f9d0674db5d4171af41186dc2fffea604bd68969c5",
        "gitBlob": "1a47b977f84e8e904f47bb389b59188e2f568575"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/312ae49955da97e9c72b360bcf8e978227008eaf20fae13fecc8344b13a5d825.json",
        "mode": "100644",
        "bytes": 367,
        "sha256": "312ae49955da97e9c72b360bcf8e978227008eaf20fae13fecc8344b13a5d825",
        "gitBlob": "a1d2fa58de9e26450b32ea18745ba132999de8c1"
      }
    },
    {
      "before": {
        "path": "components/site/IntroVisuals.tsx",
        "mode": "100644",
        "bytes": 3841,
        "sha256": "98274da82228ae7419b42d1d082203c2f3c424861eac1e202ff19c11b4c9ddb3",
        "gitBlob": "0c5450db2ecdf1d0e610d1290a8ce3da6f61007c"
      },
      "current": {
        "path": "components/site/IntroVisuals.tsx",
        "mode": "100644",
        "bytes": 3776,
        "sha256": "e5173674e23a1160fe7a5054e29f12abb6129f51dbb6d428f043c37c1cfa1a4e",
        "gitBlob": "e65f179e0a76ea472e3998a861f6b693b6d5a7ed"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/e05bf21fab3a8712674337d3ffb007ede3d1cd3152a6d94b474077105b419bf3.json",
        "mode": "100644",
        "bytes": 175,
        "sha256": "e05bf21fab3a8712674337d3ffb007ede3d1cd3152a6d94b474077105b419bf3",
        "gitBlob": "ff7709eb2c99c697482fc62ee5ae28030713918c"
      }
    },
    {
      "before": {
        "path": "components/site/Parts.tsx",
        "mode": "100644",
        "bytes": 2425,
        "sha256": "aa91471d6883b1b18cda463d432e6ce13a84ba166d40f8312e87ab2a2f4bc5bc",
        "gitBlob": "224deea35782ba61b1db8e7629b605009f8d1f9b"
      },
      "current": {
        "path": "components/site/Parts.tsx",
        "mode": "100644",
        "bytes": 2505,
        "sha256": "c09a81028067a90e0c4960fd47dc7647db456c07f0b22c97e4ef0174dc0d4dc6",
        "gitBlob": "94518003a9a5e87d360d67afdb9a0309812c907f"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/f1efae5b26a50e1b6c99b90a8b27c030873725a93977a6fbe84c9f5fd2cd6eb6.json",
        "mode": "100644",
        "bytes": 4392,
        "sha256": "f1efae5b26a50e1b6c99b90a8b27c030873725a93977a6fbe84c9f5fd2cd6eb6",
        "gitBlob": "27c866e2ea1e511bd8208371206f10c08259e084"
      }
    },
    {
      "before": {
        "path": "components/site/Sections.tsx",
        "mode": "100644",
        "bytes": 3141,
        "sha256": "5b506ff1e78147b5b026cc0a8e920ea7cec22ae24037f60c4f328828874bee53",
        "gitBlob": "90fe630c7b334bb0a0304afbb6f8ac197efba942"
      },
      "current": {
        "path": "components/site/Sections.tsx",
        "mode": "100644",
        "bytes": 2822,
        "sha256": "b61113c838039ceb54d49e425cb2235572ee07c44c72bda633a4902710eea734",
        "gitBlob": "19409435d21a38b7b08589a1c57a9e67fd786a6e"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/e1fb690f73bd5086c3ab30371c1d8045d8747c812f64a08f2cf19532722a21e7.json",
        "mode": "100644",
        "bytes": 3738,
        "sha256": "e1fb690f73bd5086c3ab30371c1d8045d8747c812f64a08f2cf19532722a21e7",
        "gitBlob": "232986d57157c64170a65013b0b16f137c3248c1"
      }
    },
    {
      "before": {
        "path": "components/site/SiteFooter.tsx",
        "mode": "100644",
        "bytes": 2534,
        "sha256": "174fa1f5f74bd5d4d571f65bccbe289861e5ace62609612fcb79de1f1be57298",
        "gitBlob": "ebe5f1abff6dd8462ff9af44b9a2599a677cf1b6"
      },
      "current": {
        "path": "components/site/SiteFooter.tsx",
        "mode": "100644",
        "bytes": 2677,
        "sha256": "7635d7e203184cfb73cd9674ec35398dd9b5fc9a47a49872fe60ac07d77a4706",
        "gitBlob": "1d34db64c9f49add7607510d191514626f9fd5ae"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/0e1e6d2f9881fd2d466f0666f346919f93cd4bc7d89382d0d3ce44484807cb3c.json",
        "mode": "100644",
        "bytes": 278,
        "sha256": "0e1e6d2f9881fd2d466f0666f346919f93cd4bc7d89382d0d3ce44484807cb3c",
        "gitBlob": "9439b134db4c1f9789e9af6890ec6d72945f0cb4"
      }
    },
    {
      "before": {
        "path": "components/site/SiteHeader.tsx",
        "mode": "100644",
        "bytes": 11949,
        "sha256": "96124edd1e3699c72319de9b85bc59826e6d7e21386b39e2692d8a8d460c00bb",
        "gitBlob": "4b254ac237029bf8d0cfabcaae204e527487ac23"
      },
      "current": {
        "path": "components/site/SiteHeader.tsx",
        "mode": "100644",
        "bytes": 12378,
        "sha256": "48b9e0586a191db376212cd5322fd58ddc9f29fba9f5ea5ed6eabbeaedf15a2f",
        "gitBlob": "044264d49b1a1fc09a1cf1d5f444a4747984c694"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/4ef43b4f49c55614b442a30eb392cc7ce556c274e72a031dee41d2d36ed40bf8.json",
        "mode": "100644",
        "bytes": 22738,
        "sha256": "4ef43b4f49c55614b442a30eb392cc7ce556c274e72a031dee41d2d36ed40bf8",
        "gitBlob": "8064ac5e57d55650b24498855b4b308150cc9e88"
      }
    },
    {
      "before": {
        "path": "components/site/Window.tsx",
        "mode": "100644",
        "bytes": 1181,
        "sha256": "9bad08c51d38c63041b35ebcdff397077080b3678b5412f984def51f3f53a10a",
        "gitBlob": "96a8201c320df7373819f472a69a4b21fc3e6bce"
      },
      "current": {
        "path": "components/site/Window.tsx",
        "mode": "100644",
        "bytes": 1183,
        "sha256": "982aac4a67c154ec34305791590c680c456c7d9709b90d6adbe2b3ef184b990f",
        "gitBlob": "a0ebfbfffd6ec35bd4072051d029483ff7f83501"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/7e937e7aa136a05dda09b0ecbaef32fcaf7316e340819725e668c826f99c84f4.json",
        "mode": "100644",
        "bytes": 101,
        "sha256": "7e937e7aa136a05dda09b0ecbaef32fcaf7316e340819725e668c826f99c84f4",
        "gitBlob": "022af593e69d4464b8d4d9901e4c9d30dc0e7390"
      }
    },
    {
      "before": {
        "path": "components/site/about/AboutHero.tsx",
        "mode": "100644",
        "bytes": 2949,
        "sha256": "13b7649f6966287a30d72e3bfb3d0629204fe032bcc16f89ee72d83b96310e48",
        "gitBlob": "0f6a4738df8f37e40b434db195480640447bad0a"
      },
      "current": {
        "path": "components/site/about/AboutHero.tsx",
        "mode": "100644",
        "bytes": 3263,
        "sha256": "2e3e4c03ab5bc5f8b12690c3553142999750e468b6a97795d3821a5e350ce31c",
        "gitBlob": "6699ac4547e3a2da2afbb79d5afe2343e9e76183"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/d54d137c46fed555b55dedca920ffeea843b137df66ad1de3e6d37cbe443293b.json",
        "mode": "100644",
        "bytes": 506,
        "sha256": "d54d137c46fed555b55dedca920ffeea843b137df66ad1de3e6d37cbe443293b",
        "gitBlob": "e10c50af50ee4293a0422e798e4e00cc3c98e01f"
      }
    },
    {
      "before": {
        "path": "components/site/about/FounderBill.tsx",
        "mode": "100644",
        "bytes": 3014,
        "sha256": "1ae4ebb35b66e3586482057904a4648761c70a2a6386a441daa018deb81d62c6",
        "gitBlob": "ebfbe4ad3afc1b3ea2dfce659f0fc92d10c3fe2d"
      },
      "current": {
        "path": "components/site/about/FounderBill.tsx",
        "mode": "100644",
        "bytes": 2997,
        "sha256": "e1323de9af628f75097dc60936712cb150fc6d0935c297fbe2b521f4558c3e3f",
        "gitBlob": "57369d86af0997111a1a4fef8835ede5948bedf9"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/394bb790ec20bbf402d55e35a46e5bee186a4ed5176364b47e79e64e45bd2d6a.json",
        "mode": "100644",
        "bytes": 5045,
        "sha256": "394bb790ec20bbf402d55e35a46e5bee186a4ed5176364b47e79e64e45bd2d6a",
        "gitBlob": "8c265d9fbcec937a6117e6bd6b7b98d91807d37e"
      }
    },
    {
      "before": {
        "path": "components/site/intelligence/IntelHeroes.tsx",
        "mode": "100644",
        "bytes": 4952,
        "sha256": "406f3169b1aef82e1c095bdabd84d72fcf197d1d21285844aa84734d7c0a7f8e",
        "gitBlob": "b0f644de80b738decfb231bc7fd1b8bb46c13c9e"
      },
      "current": {
        "path": "components/site/intelligence/IntelHeroes.tsx",
        "mode": "100644",
        "bytes": 4914,
        "sha256": "4d4abdd2efdb6627affdd92cc9f50c561d5907031e39cee721de78fdc31fe6b2",
        "gitBlob": "496a361df0fde0108680b5e11bfe4ef821ae5270"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/de40ee0d48f4416e0114ff8e25177c9fbca0b3f6548ae0baf55a9d02e5540fd5.json",
        "mode": "100644",
        "bytes": 139,
        "sha256": "de40ee0d48f4416e0114ff8e25177c9fbca0b3f6548ae0baf55a9d02e5540fd5",
        "gitBlob": "1bdb2fecb96ff252cfefc18b4a046954e333919d"
      }
    },
    {
      "before": {
        "path": "components/site/pricing/PricingHero.tsx",
        "mode": "100644",
        "bytes": 3778,
        "sha256": "fd7ed004020d5bfe391a03fb697eb11f8a51f48496f485f3d2e870c75cd76131",
        "gitBlob": "5c3647bd34a8a36dcd811d73b5f139b43a710176"
      },
      "current": {
        "path": "components/site/pricing/PricingHero.tsx",
        "mode": "100644",
        "bytes": 3882,
        "sha256": "28396b25ec09941722053c0e8300c74660f44921efde18e3d73cb88a5f5180e3",
        "gitBlob": "8be28328f35f11761b81d42552f6f14650b95e0e"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/a21b640291ffc98065d8877afcbc160cf8cab5c2435a8ae44444f43839eecdc5.json",
        "mode": "100644",
        "bytes": 7648,
        "sha256": "a21b640291ffc98065d8877afcbc160cf8cab5c2435a8ae44444f43839eecdc5",
        "gitBlob": "8ba2b863dfcf8054481b4e2fb61e36b4b623c957"
      }
    },
    {
      "before": {
        "path": "components/site/principles/CoachExchange.tsx",
        "mode": "100644",
        "bytes": 3852,
        "sha256": "d8ffd41aa0b5d23e3fbcb0bdc2687f98d3ea739d2be39f7838f2a96282392cf2",
        "gitBlob": "78294b115f36d81ec6acd95e2f92eff6dace6ff8"
      },
      "current": {
        "path": "components/site/principles/CoachExchange.tsx",
        "mode": "100644",
        "bytes": 3799,
        "sha256": "500198625629fa8d4fa1043e0d71e92ad4a73decd87514aa555768f066d9c1b4",
        "gitBlob": "e81813828609868380c9f1caa007cdf50385e0f3"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/e2c29766a8284ef87a825ab25d463255d9c6e647883a44feaa670aadb21b59f5.json",
        "mode": "100644",
        "bytes": 158,
        "sha256": "e2c29766a8284ef87a825ab25d463255d9c6e647883a44feaa670aadb21b59f5",
        "gitBlob": "04b93ffb932139c8073902666424ced5fc365a74"
      }
    },
    {
      "before": {
        "path": "docs/billing/stripe-plan.md",
        "mode": "100644",
        "bytes": 7377,
        "sha256": "a1688935f66dcf830e1f9379f4fd9d2367d962da8e557dcbf38971fd9c87b54a",
        "gitBlob": "7c5ef633c8618da2b34b47ee2655fae222631c41"
      },
      "current": {
        "path": "docs/billing/stripe-plan.md",
        "mode": "100644",
        "bytes": 7368,
        "sha256": "503d7985f486309c9a11266c88727ae5a7100bc7c5fbabde8ab2e8252a1d19fd",
        "gitBlob": "6cb7ab13aae8dbd51680d71f19251f1c2b176e80"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/7b9d58dd1392b926a1cdd49a3a7b9020d70cf66bd950fcf4d57f7b936b5a6000.json",
        "mode": "100644",
        "bytes": 15897,
        "sha256": "7b9d58dd1392b926a1cdd49a3a7b9020d70cf66bd950fcf4d57f7b936b5a6000",
        "gitBlob": "ea995a35edbcd9a061deff414c0b9d6a051a8faa"
      }
    },
    {
      "before": {
        "path": "firestore.indexes.json",
        "mode": "100644",
        "bytes": 19877,
        "sha256": "53f8a21c200b6abe3a2d4a780d818fcb3a5c6fad84de32a344774c1a86670f70",
        "gitBlob": "caea6109acd42ba9cb7ec71a3dae9f12db0a1562"
      },
      "current": {
        "path": "firestore.indexes.json",
        "mode": "100644",
        "bytes": 21497,
        "sha256": "bf43b597488fbac1c2a974f25fe38ca0b9408cd0201ac04b233f4c8dfcb8425d",
        "gitBlob": "20bf3090341e4d229196f94fb8d9dad364c247d3"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/7341c7c6d63a8a6078aa40172c1e9f3a652e16ad731d7a0998333ab623af0367.json",
        "mode": "100644",
        "bytes": 2246,
        "sha256": "7341c7c6d63a8a6078aa40172c1e9f3a652e16ad731d7a0998333ab623af0367",
        "gitBlob": "212f221d36dbd2220e86176219297224304020ee"
      }
    },
    {
      "before": {
        "path": "firestore.rules",
        "mode": "100644",
        "bytes": 916,
        "sha256": "66909aac03230846ff48df37c019ce1b8c245c94b897afc1b2243e751865cd8d",
        "gitBlob": "0689aaaaa51c6b3a664834fa8658b9496add885c"
      },
      "current": {
        "path": "firestore.rules",
        "mode": "100644",
        "bytes": 2330,
        "sha256": "664c9cdf394488a05fc440d9338c1caafe42a46d34565cda2509582717e8e6ba",
        "gitBlob": "8fcce6780b0450fa1ad9ea82bbbdc95d632e06a4"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c32888742643506b6200550bd6616f8e3873b1fac2f8d2d400238730bb8ba388.json",
        "mode": "100644",
        "bytes": 1971,
        "sha256": "c32888742643506b6200550bd6616f8e3873b1fac2f8d2d400238730bb8ba388",
        "gitBlob": "3c033e44e5a4f2922db3dbc6450e088fae7dcb57"
      }
    },
    {
      "before": {
        "path": "lib/billing/access.ts",
        "mode": "100644",
        "bytes": 5727,
        "sha256": "c7595c7a64d3738b68e2891c411805a83526f6d1603b003d73f7c9c4720f24c1",
        "gitBlob": "0d8e4add388ac451a79eaaf010ada4c190e3fd08"
      },
      "current": {
        "path": "lib/billing/access.ts",
        "mode": "100644",
        "bytes": 10889,
        "sha256": "84855b55b8b38ca0d1c10c81b14f630ee34f742c17414ea7fc0a62451a59711c",
        "gitBlob": "4d232d34001b868a96dae66624161f11a9471f91"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/64c08975762d2894d4a99573e78a6c52660c6fd633dda41626cab3e7915c67f8.json",
        "mode": "100644",
        "bytes": 21059,
        "sha256": "64c08975762d2894d4a99573e78a6c52660c6fd633dda41626cab3e7915c67f8",
        "gitBlob": "205833b57c119e3d8a1649dc162481124ad1385c"
      }
    },
    {
      "before": {
        "path": "lib/billing/actions.ts",
        "mode": "100644",
        "bytes": 675,
        "sha256": "e0287e3cb008f55376db79a12042844fdda5785f1c0c0e3e7318de06429ac8ab",
        "gitBlob": "01f588f3c13007eda1b51b2fd72e4d67533ca32d"
      },
      "current": {
        "path": "lib/billing/actions.ts",
        "mode": "100644",
        "bytes": 965,
        "sha256": "72d8e3df13d55c7a8da790a5a2641d377173243c4a069bab7fed56ea4bc4d178",
        "gitBlob": "86b093ac42dcd0a365604c48c48f4c68d2e596c6"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/e06b20d28b6793110b9c2070638ed15718816c906c42cf0676cfda2e7d1030d9.json",
        "mode": "100644",
        "bytes": 2194,
        "sha256": "e06b20d28b6793110b9c2070638ed15718816c906c42cf0676cfda2e7d1030d9",
        "gitBlob": "ef2d4f78834ccbf4000b5ad8940f1afcb969497e"
      }
    },
    {
      "before": {
        "path": "lib/billing/enabled.ts",
        "mode": "100644",
        "bytes": 692,
        "sha256": "edfe331a5c011dcb2f9aae82dce8873ea046bbe0f7020e00afb111d4f86eb9d1",
        "gitBlob": "68a79ce2bc2a734aa95a091d07f39d059da928a4"
      },
      "current": {
        "path": "lib/billing/enabled.ts",
        "mode": "100644",
        "bytes": 2513,
        "sha256": "ed47798b3cae2ed36acf5c73c1765f5154c787c2910b1fa212ad00db0aa998ee",
        "gitBlob": "c4695b0f5b084e1bd70f75f7c00a91b0d852cad2"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/806edf5efcdb1923ad91eb84d0e0e1f5ba9c48e77686dce3caec79db21709b0d.json",
        "mode": "100644",
        "bytes": 2879,
        "sha256": "806edf5efcdb1923ad91eb84d0e0e1f5ba9c48e77686dce3caec79db21709b0d",
        "gitBlob": "8dbfed24f41f294b37e4aa23897df6a38d969c78"
      }
    },
    {
      "before": {
        "path": "lib/billing/entitlement.ts",
        "mode": "100644",
        "bytes": 6538,
        "sha256": "5b8b2361926b7ee34b80e658cfe484cdbe1cd2dbc1926fd3ef85fb8c497ea5cf",
        "gitBlob": "71357f3456f825fbc25257456e255b85694147e7"
      },
      "current": {
        "path": "lib/billing/entitlement.ts",
        "mode": "100644",
        "bytes": 6736,
        "sha256": "5c06c0ea563f88b5e6c760134f495fa19b0a2533f5860dfc378e71f03c700dfa",
        "gitBlob": "9268fb5c427e0c5af85806617ce0730e2daa3ed5"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/769af989cfc8383179738cef6dcc46d939d8b2ff70b4ac3d579e0fc4b94df512.json",
        "mode": "100644",
        "bytes": 574,
        "sha256": "769af989cfc8383179738cef6dcc46d939d8b2ff70b4ac3d579e0fc4b94df512",
        "gitBlob": "60dfe013401671590917f97bed2e609359ffd975"
      }
    },
    {
      "before": {
        "path": "lib/billing/sync.ts",
        "mode": "100644",
        "bytes": 3892,
        "sha256": "3c8e9ad1c5f4205cb7e446c77550d1f5b6cb52fcb5e4c0016245372c1e598303",
        "gitBlob": "3f7231a35591e42f80e7d5ae06084a6556551b1f"
      },
      "current": {
        "path": "lib/billing/sync.ts",
        "mode": "100644",
        "bytes": 5511,
        "sha256": "1036d37d71759771c3e7da7d96aebad3324596de416f60ce9cb98151681fdcfe",
        "gitBlob": "c28f922653188b67c280c183c16a2560858944ee"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/0bc60c2aa9138f25dbc66a4257000c70c4cab60cc2ef4545b028a9c84118a7f6.json",
        "mode": "100644",
        "bytes": 9657,
        "sha256": "0bc60c2aa9138f25dbc66a4257000c70c4cab60cc2ef4545b028a9c84118a7f6",
        "gitBlob": "05b43226ec3ea0db8a5dc3a2652c3475a167d753"
      }
    },
    {
      "before": {
        "path": "lib/coach-errors.ts",
        "mode": "100644",
        "bytes": 4702,
        "sha256": "370eef8bfcacfb539954e34f644418a3e25bef6a81ee0336540308dfd1efbc13",
        "gitBlob": "2c1b49e46f7789c9f5bb4e3a31ff1ab2bfa142e5"
      },
      "current": {
        "path": "lib/coach-errors.ts",
        "mode": "100644",
        "bytes": 4787,
        "sha256": "d7c93ebd8b36f5ef7dbbbb73a8efca7f238634b9fe335e207abc488549b4280b",
        "gitBlob": "e1a53e8cc8a2dc1d5debe9a8951e778a0326c9e6"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c307406084eeca210ec7bd56aa71dd7f5db88802f47ee768c60b4fe79f45784b.json",
        "mode": "100644",
        "bytes": 1815,
        "sha256": "c307406084eeca210ec7bd56aa71dd7f5db88802f47ee768c60b4fe79f45784b",
        "gitBlob": "3d310de4488b93dd9b0ddfa61b39dfb8aa1ddbfb"
      }
    },
    {
      "before": {
        "path": "lib/coach-provider.ts",
        "mode": "100644",
        "bytes": 4482,
        "sha256": "c41a6b8dd6565e732243a7a0d8ba0370fde8360a5bf24d5f56b65d91978aac9e",
        "gitBlob": "cf35ec157c2b1a8102d74c6731fe0c4fe7cc9440"
      },
      "current": {
        "path": "lib/coach-provider.ts",
        "mode": "100644",
        "bytes": 4533,
        "sha256": "0eaddca46cb60e27161643bdc5af7d4b3562476ca96a4b5bc2beb994fa636e6f",
        "gitBlob": "b1c18f46bf78aa5d2f0459c2d01cb2e8dffa61e4"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/83134addc8c07d7f9507f501db1b34ae1b7fce59454bdb7ca24b32d2be279647.json",
        "mode": "100644",
        "bytes": 163,
        "sha256": "83134addc8c07d7f9507f501db1b34ae1b7fce59454bdb7ca24b32d2be279647",
        "gitBlob": "396765687f38e0e9d987a389cba03fb8103242e7"
      }
    },
    {
      "before": {
        "path": "lib/coach-reply.ts",
        "mode": "100644",
        "bytes": 13313,
        "sha256": "a4ed58d37245c2b7476efbcbc35a0afaae1f6fd800bfa4ddca9c90086439979d",
        "gitBlob": "c7a1b1ef8ff41a160e57c16596379d58caa244bc"
      },
      "current": {
        "path": "lib/coach-reply.ts",
        "mode": "100644",
        "bytes": 16395,
        "sha256": "f5b1721e13f4c1d6817f4b9fb329020226b0f3d23287283d2cfb178878b78947",
        "gitBlob": "98c3f7267a1684fb12a8beee69ec44b408739898"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/0ebd75b2f84e95049125ce1cda2ad52ce27edb6e23166a61c6bb49a8200e4387.json",
        "mode": "100644",
        "bytes": 33546,
        "sha256": "0ebd75b2f84e95049125ce1cda2ad52ce27edb6e23166a61c6bb49a8200e4387",
        "gitBlob": "cb68ea54b49ab797da1535cca148239ffd6f93da"
      }
    },
    {
      "before": {
        "path": "lib/firestore/billing.ts",
        "mode": "100644",
        "bytes": 3183,
        "sha256": "0458e18108e8135833d7193dc6cee87e56318f58d39cb3481674c85ad329f0c5",
        "gitBlob": "10563ae962279f7319f6448980f70f3d62de7333"
      },
      "current": {
        "path": "lib/firestore/billing.ts",
        "mode": "100644",
        "bytes": 3292,
        "sha256": "c17b27238628bd22e2e749f4379aa84f72c2ff780fc76ed0917358f40ddc4c23",
        "gitBlob": "1dea812d41e831afcb6f5e54ff0d88bc4e2c576a"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/8d31fffcee8fc67425eaddbcd2bbf45ccb0e238cbc9f7b3cf8dc06e4c9ad4868.json",
        "mode": "100644",
        "bytes": 235,
        "sha256": "8d31fffcee8fc67425eaddbcd2bbf45ccb0e238cbc9f7b3cf8dc06e4c9ad4868",
        "gitBlob": "b2f3513f1d549016ba7a2b4274693d65e1808af5"
      }
    },
    {
      "before": {
        "path": "lib/firestore/coach-conversations.ts",
        "mode": "100644",
        "bytes": 21353,
        "sha256": "debe22b5c035a9a29f1454f418e0aa6f1e5a6cd29a6acd5ead94e9475d7dc895",
        "gitBlob": "da9242db3ca6b664123db51305dc1e6d90f5996c"
      },
      "current": {
        "path": "lib/firestore/coach-conversations.ts",
        "mode": "100644",
        "bytes": 23796,
        "sha256": "9ab40a36c7725cd3f00cf85e864b6d373af357acbec40c49c2107d5d110d829a",
        "gitBlob": "7394d07fe8c23c36d6735e8e18bcd7072736201e"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/475a5cf25a766179f09c24e60a3bba700a85f28d740ab4dc61c720df98d0406f.json",
        "mode": "100644",
        "bytes": 57508,
        "sha256": "475a5cf25a766179f09c24e60a3bba700a85f28d740ab4dc61c720df98d0406f",
        "gitBlob": "3edc67d99dd5a922e9c153404594e255c352fe67"
      }
    },
    {
      "before": {
        "path": "lib/firestore/import-session-internals.ts",
        "mode": "100644",
        "bytes": 29786,
        "sha256": "3463334b247c74347fc4726613cc12adf5e745ea75cd06a88bdfaa532966c6ba",
        "gitBlob": "a3060052ef08b95dce39c56f594571e31fdb6d35"
      },
      "current": {
        "path": "lib/firestore/import-session-internals.ts",
        "mode": "100644",
        "bytes": 30168,
        "sha256": "36724e2e62f84865033ab70d87526c7183a26ad6e49408d710ae3862b4a7ca08",
        "gitBlob": "df9622d431e7d8425302f1906effafe35569b66d"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/9c18fd2a83275e926f7d61f625ecd8db0e63b0110eadd1a6d336d55d19c9a1e7.json",
        "mode": "100644",
        "bytes": 15313,
        "sha256": "9c18fd2a83275e926f7d61f625ecd8db0e63b0110eadd1a6d336d55d19c9a1e7",
        "gitBlob": "871e00f01b7acc101e53d2bb8a2efb10c1948fe0"
      }
    },
    {
      "before": {
        "path": "lib/firestore/import-sessions.ts",
        "mode": "100644",
        "bytes": 34598,
        "sha256": "977a35608bee3dbdf972ec907a3080eea5261e38226dd0608684ed718e4da822",
        "gitBlob": "aae79d975f7bc0319b90c3940dd68558711c0877"
      },
      "current": {
        "path": "lib/firestore/import-sessions.ts",
        "mode": "100644",
        "bytes": 35964,
        "sha256": "173162458468b3a1ce6df481cde07f9900ae12e929bc7532ce60bc0432b625f5",
        "gitBlob": "02f053f2fb62231cf862f26958d4c8b1c1a840b0"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/61f96f4912a8b12941f2b8abcea619e3fa5b1a644435ceb1d89cae502e5f06dd.json",
        "mode": "100644",
        "bytes": 86424,
        "sha256": "61f96f4912a8b12941f2b8abcea619e3fa5b1a644435ceb1d89cae502e5f06dd",
        "gitBlob": "332ede948f6746f0fcf201a3620c88cec13de1bf"
      }
    },
    {
      "before": {
        "path": "lib/firestore/import-worker-control.ts",
        "mode": "100644",
        "bytes": 11077,
        "sha256": "aab54e995e1decb93d46997d07cbac63735bde19ebb8647629b2b0d06f7ac407",
        "gitBlob": "1494e884f93be3881782de22f376747fb52f0ce5"
      },
      "current": {
        "path": "lib/firestore/import-worker-control.ts",
        "mode": "100644",
        "bytes": 11309,
        "sha256": "671ff6a1117729fb33c32e76222958addc580bbcb563989bdeee6915d3aff51e",
        "gitBlob": "aa8ebdafcfa619d05ba7b193c177997612be0599"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/8cae7680cc364d3f312b944762f23021f43b0f407455f684b477e828eaa0c240.json",
        "mode": "100644",
        "bytes": 2770,
        "sha256": "8cae7680cc364d3f312b944762f23021f43b0f407455f684b477e828eaa0c240",
        "gitBlob": "0a46b09e0751e6b620a8eb80819d902fe999e6de"
      }
    },
    {
      "before": {
        "path": "lib/navigation.ts",
        "mode": "100644",
        "bytes": 6261,
        "sha256": "190c23e058644df7a2ff11762587d50470b9fd78e2690a6ad536d399fa7d4c71",
        "gitBlob": "2f55ecbec59877311ad9723739cdba4cbb0cb2ad"
      },
      "current": {
        "path": "lib/navigation.ts",
        "mode": "100644",
        "bytes": 6245,
        "sha256": "53ad2538aaf2407449104c3e3e886ba5f35ac4de941fb16b6e49d8cfa299b729",
        "gitBlob": "ec554c7924764873cac7a98e7f59bef102815f71"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/d32e23bcaf59c6aacea91d0a6a624639da9b8ca9c672793643a3ebb49a572fea.json",
        "mode": "100644",
        "bytes": 179,
        "sha256": "d32e23bcaf59c6aacea91d0a6a624639da9b8ca9c672793643a3ebb49a572fea",
        "gitBlob": "d7f8e573c0dc10fc311e48a968a0604c791bb399"
      }
    },
    {
      "before": {
        "path": "lib/pricing.ts",
        "mode": "100644",
        "bytes": 3443,
        "sha256": "065f0c2f75385c48702c5d4fd5560afa17b6b53a301a69a923133d806522ad60",
        "gitBlob": "8ecb4dec69fc14fa8346c5e57a6e3964a86d06c7"
      },
      "current": {
        "path": "lib/pricing.ts",
        "mode": "100644",
        "bytes": 3311,
        "sha256": "d4fbc7dab0f8354fac0d175214a735eaa013d0fefcaaf39129f7eac96129c1a4",
        "gitBlob": "e63725ffc8a08f219c99047ed56b57c6adef21aa"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/551680c13e3a2c9467988c132ab0a1ae100327654cc2a119892efada83e02ab8.json",
        "mode": "100644",
        "bytes": 4525,
        "sha256": "551680c13e3a2c9467988c132ab0a1ae100327654cc2a119892efada83e02ab8",
        "gitBlob": "ade378603e59453371030a4dfbc845b27de7e11d"
      }
    },
    {
      "before": {
        "path": "lib/product-content.ts",
        "mode": "100644",
        "bytes": 16049,
        "sha256": "970fa7fed6aa571bc33c6188d89d08c72f4e0f3a574a99cd181a190dc0f4b98b",
        "gitBlob": "02bafdd3a667371f15afda4b69500035d4eccd7c"
      },
      "current": {
        "path": "lib/product-content.ts",
        "mode": "100644",
        "bytes": 15650,
        "sha256": "6a1e834b6cc68451227419abbe6e5b8a94a733f2d13bf28fc987d31818ffb788",
        "gitBlob": "dd230ca9f261a8380c373650d69327f3eb863344"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/8870a504ceea967de84908d02025ab759132c170fd6113eea3c224f2dd1f33ce.json",
        "mode": "100644",
        "bytes": 21595,
        "sha256": "8870a504ceea967de84908d02025ab759132c170fd6113eea3c224f2dd1f33ce",
        "gitBlob": "701917cf96fab0526a05601d5bf290ddbca6102b"
      }
    },
    {
      "before": {
        "path": "lib/server/import-worker.ts",
        "mode": "100644",
        "bytes": 6634,
        "sha256": "c869f40058667d99ef63cf583a7fe8d47a7211f7d6f18e20171dd6a8b2ac61b2",
        "gitBlob": "e61f8bc1868b5bb3f5654b2d8dad46ad5646e38d"
      },
      "current": {
        "path": "lib/server/import-worker.ts",
        "mode": "100644",
        "bytes": 6834,
        "sha256": "b0115719b8eea38cb5f811bbce7a8c0f2e0b6ba37f195d16e91a0b63d047e93e",
        "gitBlob": "88f60edbd1be2dd61462f53c00751847d5bfef2b"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/8ab49265464b35c1b886675064dc89d8872d46f206f2e8267fdff106f83ac196.json",
        "mode": "100644",
        "bytes": 5163,
        "sha256": "8ab49265464b35c1b886675064dc89d8872d46f206f2e8267fdff106f83ac196",
        "gitBlob": "e3ad0a5faeb97a13cd10da22200e2b633694d416"
      }
    },
    {
      "before": {
        "path": "lib/theme.ts",
        "mode": "100644",
        "bytes": 2727,
        "sha256": "804211b8c926f270210a70bb0c7e649a0c9f48972fc73eee76439e8c1eb993c5",
        "gitBlob": "dbfe5f00bd1989bc3aeb19f54173284f4b8419d7"
      },
      "current": {
        "path": "lib/theme.ts",
        "mode": "100644",
        "bytes": 3335,
        "sha256": "b1f0baea7794e61e708f9a2fa35cd22d5cd4a7d8248061818fac46fc759998b7",
        "gitBlob": "8fd41b1636b9dd65c205408bf894065f4dbde703"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c157673325d1c3700cdc352a1e8c5a52056696bb74549f63b65918b628283103.json",
        "mode": "100644",
        "bytes": 896,
        "sha256": "c157673325d1c3700cdc352a1e8c5a52056696bb74549f63b65918b628283103",
        "gitBlob": "a5f32c6125b395b8678efcb90fc1e57cd774dc34"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/financial-plan.ts",
        "mode": "100644",
        "bytes": 15603,
        "sha256": "41a3f73445c7dbbca5be6cb17c07ba28ec447381b01336730dc7f47f2a819342",
        "gitBlob": "a59db092bf38856c0dc82da448b1a43617c8fc11"
      },
      "current": {
        "path": "lib/trading/import/financial-plan.ts",
        "mode": "100644",
        "bytes": 16248,
        "sha256": "6238f3ba9169c400e2c2c4e6079656ad8c3de963072b2a4f470ecc008e9fa725",
        "gitBlob": "b48c9151a0a97262572a65f466e0fd1093accaf0"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c48eed36dbb881fb9ffef5670bbecac2324427675dd11271d7912adab9520b22.json",
        "mode": "100644",
        "bytes": 31755,
        "sha256": "c48eed36dbb881fb9ffef5670bbecac2324427675dd11271d7912adab9520b22",
        "gitBlob": "7fba2326dfd148be5046ff6d90b8dc5d69628b11"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/financial-reconstruction.ts",
        "mode": "100644",
        "bytes": 19173,
        "sha256": "1979880aafc811ee45f27c85f81c4e6e92c150bf978eae9f5ff804488383aafa",
        "gitBlob": "604265665a6790df12b3a7a98eefe4577ec9b388"
      },
      "current": {
        "path": "lib/trading/import/financial-reconstruction.ts",
        "mode": "100644",
        "bytes": 21635,
        "sha256": "6f4f90c95179879e2673cc877ad8878c24927d5e4836019dca0cedd4c3407636",
        "gitBlob": "ba3b93357f5dc3e3b9e3a018e5652595f049301f"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/360bca698c29b940307eb417fdd9d3e55317fdc75da0d983665a06d6623b43f7.json",
        "mode": "100644",
        "bytes": 52532,
        "sha256": "360bca698c29b940307eb417fdd9d3e55317fdc75da0d983665a06d6623b43f7",
        "gitBlob": "ce5ce31e9877e4b4b2990cc2f8be13952522a63b"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/generic-provenance.ts",
        "mode": "100644",
        "bytes": 33590,
        "sha256": "b3a20790d25fe8b7a47473c67055cf7ab95e8bd8a631c17a5eb984848799b1b0",
        "gitBlob": "816f6b6f02247989b46981eb6be08bf6a9817d35"
      },
      "current": {
        "path": "lib/trading/import/generic-provenance.ts",
        "mode": "100644",
        "bytes": 34287,
        "sha256": "5d45f2d3155340f5142570e0e00968dd6e3f47107e09d76a150966aed900882f",
        "gitBlob": "b7d06f9e215e873692fd68737c9d57ac333876f2"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/23944a7df6fbd7aa6618e2201b5a0f52513f2d905251b76936a05bcc68932408.json",
        "mode": "100644",
        "bytes": 25512,
        "sha256": "23944a7df6fbd7aa6618e2201b5a0f52513f2d905251b76936a05bcc68932408",
        "gitBlob": "8a2b99214e8f2b29f45f84b7463a0168e9243c58"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/import-ui-state.ts",
        "mode": "100644",
        "bytes": 38092,
        "sha256": "fe5eef82c2808dc8ea4cf53b8d9a3bcd6a21685b71eb51a7fe6a162820cf5227",
        "gitBlob": "f578340a048ce692c2d309fec304d507d43cfbc2"
      },
      "current": {
        "path": "lib/trading/import/import-ui-state.ts",
        "mode": "100644",
        "bytes": 42771,
        "sha256": "fe173362646718e5f133e83c21166bfef3f941ad1ba7d125dbe16168297fcdd8",
        "gitBlob": "8f63e16ac237af81dc98e645b657901d1239a5df"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/47d52c8be78ae656e27d00bde031ab6ae4cb6b62a1f262500f8491291007be31.json",
        "mode": "100644",
        "bytes": 102900,
        "sha256": "47d52c8be78ae656e27d00bde031ab6ae4cb6b62a1f262500f8491291007be31",
        "gitBlob": "3e9e7b557157a0b073d320b756c4b27efa1a7914"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/legacy-bridge.ts",
        "mode": "100644",
        "bytes": 13461,
        "sha256": "6339ddf69dcf8bfa7c57b209f31d835071cab019e20c40e1e8c12c4ece75953f",
        "gitBlob": "9151f6e9407c4e0144b12ae9760a0c9924f24ab3"
      },
      "current": {
        "path": "lib/trading/import/legacy-bridge.ts",
        "mode": "100644",
        "bytes": 18006,
        "sha256": "975de72ad5d38aaa99e4c52b8e8672037354433f18c0414de140ec595ad2eccf",
        "gitBlob": "59f7cb72f8acc59112dcdda175b4516a16971e47"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/852746732004734cc74d4888aeca29450e2f17b464716f74b46dcc3ee3077791.json",
        "mode": "100644",
        "bytes": 39961,
        "sha256": "852746732004734cc74d4888aeca29450e2f17b464716f74b46dcc3ee3077791",
        "gitBlob": "f4e453414144e4c7aa595afc4478f6aacbe925af"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/mapping-draft.ts",
        "mode": "100644",
        "bytes": 14269,
        "sha256": "535a61550a1b42b4edaf47cdf24bfa2ed501e2fac16360cee3061462ee903cd5",
        "gitBlob": "6cd720424d0d1b94f1433df947255979ca531c01"
      },
      "current": {
        "path": "lib/trading/import/mapping-draft.ts",
        "mode": "100644",
        "bytes": 14288,
        "sha256": "f5c7fd1177c2f60f5e54481f46937a06f663a801b0e8c74cfe4bca9f456aa399",
        "gitBlob": "bf183bfcf022f02b1194d2c3ad2454158ba6526c"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/ddbb97c16090083e3c742249473b914fd6793951aaceeb869323be4f327bf638.json",
        "mode": "100644",
        "bytes": 116,
        "sha256": "ddbb97c16090083e3c742249473b914fd6793951aaceeb869323be4f327bf638",
        "gitBlob": "d60823810e1583788385f0f1b9428bf8bd620f7c"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/mapping-spec.ts",
        "mode": "100644",
        "bytes": 78683,
        "sha256": "70ceed2f46308a536d1cea6a6bb3d8ad388869298f04f972a34143db7c7e2c11",
        "gitBlob": "7b155be6e2e9d9334e5d9628dca1d26b388c2412"
      },
      "current": {
        "path": "lib/trading/import/mapping-spec.ts",
        "mode": "100644",
        "bytes": 79752,
        "sha256": "1d94c4c7e10adec2f357127c6d18f8c580bf42584ccbc609535204f2a2f4422d",
        "gitBlob": "e3fe9c03321a721f38bf3c9a29ac93e1cea5185a"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/38a59a28466ccd6f0bba4e5d377085324622fb6e8f6cce8dbfd73c622c4c6984.json",
        "mode": "100644",
        "bytes": 112651,
        "sha256": "38a59a28466ccd6f0bba4e5d377085324622fb6e8f6cce8dbfd73c622c4c6984",
        "gitBlob": "bf58a868a73eb06350e189dc16910add46888171"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/provenance.ts",
        "mode": "100644",
        "bytes": 36150,
        "sha256": "603971a39a2ba14471c48c795e6048fa17334590da8a5a4ff3a489ee8afcfa16",
        "gitBlob": "940ac1996344b4c964b556d1db799e1ff8f6a86f"
      },
      "current": {
        "path": "lib/trading/import/provenance.ts",
        "mode": "100644",
        "bytes": 36439,
        "sha256": "d5b90b640d45ed91af2c09799cb1d2ca24d7914ce9d193b1798828cc662789fb",
        "gitBlob": "b5e06f834269f6bf1fbd325f96d6eb6e484926a4"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/d9e270053128fdfa9cbddb01098aa0c1fdf823425b2afebe78568b38612e51b9.json",
        "mode": "100644",
        "bytes": 484,
        "sha256": "d9e270053128fdfa9cbddb01098aa0c1fdf823425b2afebe78568b38612e51b9",
        "gitBlob": "d746d76f18a59bef08a9eae15a6779cc7b2e3759"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/provider-presets.ts",
        "mode": "100644",
        "bytes": 11082,
        "sha256": "ac9d48906a38565f1c60a20794a40dd602765a86f4d7855f94a09e3c9d9e4397",
        "gitBlob": "3b0fac080b13abee3c14c283bdbf35f7f912f5f4"
      },
      "current": {
        "path": "lib/trading/import/provider-presets.ts",
        "mode": "100644",
        "bytes": 15846,
        "sha256": "9a1e9eb32923eb3b0b11199533726baba1594de147920ecea9227fb60ba04b95",
        "gitBlob": "445a4ef5d6a49f815d81ca9ea38dadfbbaebe820"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/387e8f8b070d78deca98019cf3b81699d50c99157ad2e178f9f982ddbbbea20b.json",
        "mode": "100644",
        "bytes": 31158,
        "sha256": "387e8f8b070d78deca98019cf3b81699d50c99157ad2e178f9f982ddbbbea20b",
        "gitBlob": "ec2b6d3e27134afce6948845e6eeb9fdbf737615"
      }
    },
    {
      "before": {
        "path": "lib/trading/import/workflow-contract.ts",
        "mode": "100644",
        "bytes": 13284,
        "sha256": "e29775fbdd24b8a707508e988d70a182e858609a2b4682ad96aa26b397965bbb",
        "gitBlob": "6d577db8b205680f6b67048671fb37fa847d0fef"
      },
      "current": {
        "path": "lib/trading/import/workflow-contract.ts",
        "mode": "100644",
        "bytes": 13485,
        "sha256": "a5ac5d4f718e9c3cd5e00c030c9209d352557068978f9c5d046d73c906c8cd7a",
        "gitBlob": "1245c1ab9f84ee87b69132aeb9d62608e0837dda"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/b5c6b0991c45e2f27167ce4e74d47931f6f09c621d2acc03b8385211bc7141da.json",
        "mode": "100644",
        "bytes": 10152,
        "sha256": "b5c6b0991c45e2f27167ce4e74d47931f6f09c621d2acc03b8385211bc7141da",
        "gitBlob": "f83ff6e803b128700e0e563a86cba6332b83a41b"
      }
    },
    {
      "before": {
        "path": "next.config.ts",
        "mode": "100644",
        "bytes": 980,
        "sha256": "62b0f5f92c09fedb3f75d0420d0c2c9dbc21ddf5d514de5331a499fd55df86f5",
        "gitBlob": "5e1ff8e87950c63e92e9cd79d24b6b8f6ed0e276"
      },
      "current": {
        "path": "next.config.ts",
        "mode": "100644",
        "bytes": 1454,
        "sha256": "9a0414522ff80f39c1ebe604d18240e29ed5b5f73ad7c057641a635dbfa7cdf4",
        "gitBlob": "bbe39d3c619025c3ecd935dd44b091374fce2b9b"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/96fb7ccd7d14d53317a1fd9d088f679f08296584a4359d25c471fa432f8c1d54.json",
        "mode": "100644",
        "bytes": 716,
        "sha256": "96fb7ccd7d14d53317a1fd9d088f679f08296584a4359d25c471fa432f8c1d54",
        "gitBlob": "514152b6ee34b17b9f4a8cb9f52e78bfeac098c3"
      }
    },
    {
      "before": {
        "path": "package-lock.json",
        "mode": "100644",
        "bytes": 344613,
        "sha256": "835aaa97e6baebf0939ba400a3f328d886ea953c9bb267a9ee21177b21dc5696",
        "gitBlob": "6761557bf1f9794fbe8f7b9e320034781fe23d8b"
      },
      "current": {
        "path": "package-lock.json",
        "mode": "100644",
        "bytes": 344613,
        "sha256": "e1116a091985934a6eeaf7110dd37054a9dcc0cf9ea68af2cf2a94e8d79cacba",
        "gitBlob": "700a25bd3bac21f57ea2a293ef8df0f23be473bf"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/12fe79ec260ed7951a26202c37be323ff2edf26be30686970527c6ce67e11e31.json",
        "mode": "100644",
        "bytes": 712271,
        "sha256": "12fe79ec260ed7951a26202c37be323ff2edf26be30686970527c6ce67e11e31",
        "gitBlob": "0968b0647992eacb1e10ec6fd904b120679d9f26"
      }
    },
    {
      "before": {
        "path": "package.json",
        "mode": "100644",
        "bytes": 932,
        "sha256": "d8755d334c2e46d44785b73052e326f1c6f0f31f22305c3a8dc6240faa4836e5",
        "gitBlob": "fe8e692c5e6150836972b371f52a7dded732655a"
      },
      "current": {
        "path": "package.json",
        "mode": "100644",
        "bytes": 926,
        "sha256": "1e0e8f0c49effb4f888f2f32b71b3e03da55354c26d59c9f00cc8a3ec64ed924",
        "gitBlob": "40a1631824f513e68941898b26ecc92936fc37c7"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/d3f68beff06834f33087b5d86dc51635bda4a1537955d5918749fa5cdda226ec.json",
        "mode": "100644",
        "bytes": 1756,
        "sha256": "d3f68beff06834f33087b5d86dc51635bda4a1537955d5918749fa5cdda226ec",
        "gitBlob": "585cbdbacbeb03dbd44fd24924e299c579548e33"
      }
    },
    {
      "before": {
        "path": "tests/accounts-1440-successor.test.ts",
        "mode": "100644",
        "bytes": 527,
        "sha256": "b7241ef249f6ab8fc2727dca900707dac51165c8836c3aa855e7bced816331b2",
        "gitBlob": "ed1e35d56b4d043b992361c68a3e148435d1ebd5"
      },
      "current": {
        "path": "tests/accounts-1440-successor.test.ts",
        "mode": "100644",
        "bytes": 390,
        "sha256": "48dbdeae0dbeb5407d559f5282ea7fba6a33091fc67dceed879967c3c7121e72",
        "gitBlob": "03ac0b34b920c95de221dd1c80603005428e126b"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/19a2d3a89deaebf61415e005ab946e8df911aa018674a2d75aa7e32b961d0f53.json",
        "mode": "100644",
        "bytes": 1281,
        "sha256": "19a2d3a89deaebf61415e005ab946e8df911aa018674a2d75aa7e32b961d0f53",
        "gitBlob": "320e8a7a97213be7797f1ce3fe513e531af6a94a"
      }
    },
    {
      "before": {
        "path": "tests/accounts-grid-successor.test.ts",
        "mode": "100644",
        "bytes": 527,
        "sha256": "4d2a32085f2938beec9603fae93c6025ca5fd3797b6034694b1ce2a6711a3430",
        "gitBlob": "080a99dfc7c472d798466568d0c9f3d8840ea3dd"
      },
      "current": {
        "path": "tests/accounts-grid-successor.test.ts",
        "mode": "100644",
        "bytes": 390,
        "sha256": "d0c0c1a4a344b1d3e5722d44ce345faf1dc79b6d693aa0cd820f87e29cd966b6",
        "gitBlob": "dc2489fc163c9303a2c13b2447cf6fd1a3e75874"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/af199384b9a224634ee48651e72211cea435ea772900e526ceca64d4313b6168.json",
        "mode": "100644",
        "bytes": 1281,
        "sha256": "af199384b9a224634ee48651e72211cea435ea772900e526ceca64d4313b6168",
        "gitBlob": "482edfbb1e390c560cfb78aaad0218e6f48bff3f"
      }
    },
    {
      "before": {
        "path": "tests/accounts-name-successor.test.ts",
        "mode": "100644",
        "bytes": 527,
        "sha256": "0ca73f25ec4b4da5df67c76b961a172121a7738c9d818e1c6f208945454bb4ea",
        "gitBlob": "23e5efef672c5bbaa89ff93d9b6cf3654e63aba3"
      },
      "current": {
        "path": "tests/accounts-name-successor.test.ts",
        "mode": "100644",
        "bytes": 390,
        "sha256": "6fd6d1edc00694f062af9c93e555dc462f18181d23a842e0aa81addde4487459",
        "gitBlob": "8dda3ab36d249716bf96a1e92cd1998a383c7617"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/f02937c9b355804e963f308ffb1925221d0357068574dbe5cda3a2262bfc1b3a.json",
        "mode": "100644",
        "bytes": 1281,
        "sha256": "f02937c9b355804e963f308ffb1925221d0357068574dbe5cda3a2262bfc1b3a",
        "gitBlob": "c500f872a86d507ee9fcc02621c47f6b051866b4"
      }
    },
    {
      "before": {
        "path": "tests/billing-entitlement.test.ts",
        "mode": "100644",
        "bytes": 8101,
        "sha256": "0d734fb29f20d24d0a279130e0fc0a81ab922be80b47eaba57e4d4c04ed7366e",
        "gitBlob": "ae9afe9d0ee287d0bec0e5ef414e79898bf4d251"
      },
      "current": {
        "path": "tests/billing-entitlement.test.ts",
        "mode": "100644",
        "bytes": 8169,
        "sha256": "9bd8f28842ed82dd31a5f5f8e8bd45bfad87ca8a6849963ecf1b332a8478df47",
        "gitBlob": "92bf57ac49af0dbb2fb39fa69aebb01b90b88a6a"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/de9451cc4a22536604563aa101407e698ae9963a97885712977fe17eae841455.json",
        "mode": "100644",
        "bytes": 1610,
        "sha256": "de9451cc4a22536604563aa101407e698ae9963a97885712977fe17eae841455",
        "gitBlob": "274512614741ad6497e904e5d0bd9c397bf0419e"
      }
    },
    {
      "before": {
        "path": "tests/billing-switch.test.ts",
        "mode": "100644",
        "bytes": 3325,
        "sha256": "8208a460054f81e704601138ae1acf99850129e6d3234acf8cb760d4e1bb57ec",
        "gitBlob": "67ec1e5f931cb23db7d4ce64a0ce732a67666d84"
      },
      "current": {
        "path": "tests/billing-switch.test.ts",
        "mode": "100644",
        "bytes": 5256,
        "sha256": "c9756346b2580e672c29e24e9e5e9d82e708cc64a6ec0e7ef165082e864ca2b3",
        "gitBlob": "d0f3fc86712c6d7514e4b1060cca96f287b8c95c"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/a989dae14e0d1cdc09c4a4a15ef81aecef9781320192df7f891d794fc418e68f.json",
        "mode": "100644",
        "bytes": 6190,
        "sha256": "a989dae14e0d1cdc09c4a4a15ef81aecef9781320192df7f891d794fc418e68f",
        "gitBlob": "36c3d23330f52c2a258621029f3f70d13f003d20"
      }
    },
    {
      "before": {
        "path": "tests/checkpoint-storage-successor.test.ts",
        "mode": "100644",
        "bytes": 537,
        "sha256": "18c1c4e5934ea1429027d72bf4b36fe427201cd0231b593a4a8a723ed78bbcf0",
        "gitBlob": "786d0b53e9b65f622d4c47074e5c6542df0bd131"
      },
      "current": {
        "path": "tests/checkpoint-storage-successor.test.ts",
        "mode": "100644",
        "bytes": 400,
        "sha256": "8b974ccf8623c82be3df38ecf4d7d600c355311e1858afe67e8f761b783ac3d6",
        "gitBlob": "8c323dd5d24662c5bae0b45ec49ca6d4342d2493"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/177c941a2d4d145c6e9aaea4d32f03622beb76cb307fa6def9a46de2816e3b41.json",
        "mode": "100644",
        "bytes": 1305,
        "sha256": "177c941a2d4d145c6e9aaea4d32f03622beb76cb307fa6def9a46de2816e3b41",
        "gitBlob": "c66e7e4be1eb141340d7134f02b141da2cf3ccb5"
      }
    },
    {
      "before": {
        "path": "tests/coach-conversations-repository.test.ts",
        "mode": "100644",
        "bytes": 18313,
        "sha256": "58c04a2968ebf435a6f66acb6d4e835e493eedc52f9afa07018ebef3ebf4d2a3",
        "gitBlob": "9178dd78b67503280b55bff428060ce26388347e"
      },
      "current": {
        "path": "tests/coach-conversations-repository.test.ts",
        "mode": "100644",
        "bytes": 18436,
        "sha256": "65e2a709056f5e28c352eababcda36439c43ca7dd48af71b4ae1bf25a072df56",
        "gitBlob": "6505abf3f228627266796c86fcbe8e33b03e25f5"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/dc76dd6600e8965b9f2f827b7d59ff04d6ed53f874b7949ecf6ddd95697b5a7f.json",
        "mode": "100644",
        "bytes": 450,
        "sha256": "dc76dd6600e8965b9f2f827b7d59ff04d6ed53f874b7949ecf6ddd95697b5a7f",
        "gitBlob": "13d00da47be4e05ae8107efb015944ae26e4b001"
      }
    },
    {
      "before": {
        "path": "tests/coach-reply-pipeline.test.ts",
        "mode": "100644",
        "bytes": 42374,
        "sha256": "a704ee62da48d2eb198812d5a00bfd5052c7b5096d90ae30e082444210687bc9",
        "gitBlob": "8fff51ce7374a15834de56246c4cfca7915f3b86"
      },
      "current": {
        "path": "tests/coach-reply-pipeline.test.ts",
        "mode": "100644",
        "bytes": 43488,
        "sha256": "437b8d9e92c1ccf7840ebd299d903c43a2a98caa8f0ed307ee69eae312603a39",
        "gitBlob": "14228dffbf56cc0ac9b802bce709600fe374db93"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/0ec97328f8c58424fdd5858e4b98bd1c8bf95687de8de061b6ccd2f842b418d1.json",
        "mode": "100644",
        "bytes": 94930,
        "sha256": "0ec97328f8c58424fdd5858e4b98bd1c8bf95687de8de061b6ccd2f842b418d1",
        "gitBlob": "5445f043f8088d0b71eb78f8d54dd6f853304919"
      }
    },
    {
      "before": {
        "path": "tests/helpers/import-phase-5.ts",
        "mode": "100644",
        "bytes": 24289,
        "sha256": "6fffee9ba932147f7dd4a0aecb4b35c8406969132dbfd30cb2397ca866baaf89",
        "gitBlob": "fbfde8fff6236c73fd044978b953f955a3ef8259"
      },
      "current": {
        "path": "tests/helpers/import-phase-5.ts",
        "mode": "100644",
        "bytes": 28237,
        "sha256": "e8c420070061edb2fcefb40f048b2a5b0e289a5a09031c7eb38eede0a21e47d9",
        "gitBlob": "5d23d953c00415626b78e0f11f7e4e4963033a82"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c00a2b0c8a95712115d642537441bde035552ad868fc868153e151b6b319e805.json",
        "mode": "100644",
        "bytes": 12309,
        "sha256": "c00a2b0c8a95712115d642537441bde035552ad868fc868153e151b6b319e805",
        "gitBlob": "6eb70d31470f523366d30da2af8460b649590bdd"
      }
    },
    {
      "before": {
        "path": "tests/helpers/trades-ux-behavior.ts",
        "mode": "100644",
        "bytes": 23679,
        "sha256": "3902a029051a56a48b1319484a86afe63cdb360a914e049d790b1aa882d27a5c",
        "gitBlob": "a935a0099aeb627fa3e7ec4bc859dfa3d829978a"
      },
      "current": {
        "path": "tests/helpers/trades-ux-behavior.ts",
        "mode": "100644",
        "bytes": 23771,
        "sha256": "6a45be68adda8ee25662f6495044686bd8a1dc7b054f2c17ac7f95a55eae6640",
        "gitBlob": "d0ec6512936c5ba144189be75fc859c50ba70c73"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/80c51129d5b3dc0555854099e3a32be162e3b635af9c5513b166325bcc47fe0c.json",
        "mode": "100644",
        "bytes": 11640,
        "sha256": "80c51129d5b3dc0555854099e3a32be162e3b635af9c5513b166325bcc47fe0c",
        "gitBlob": "a036e8e62b87dc507d73ee24983f69c91bcc518a"
      }
    },
    {
      "before": {
        "path": "tests/import-phase-3-session-repository.test.ts",
        "mode": "100644",
        "bytes": 34536,
        "sha256": "bbed41ec07847e45cd5a17f4b41383c0a967c8f797ed4b37c4b2207af8636530",
        "gitBlob": "678e5854530c237419bfaa5a4a0281e87c489ee1"
      },
      "current": {
        "path": "tests/import-phase-3-session-repository.test.ts",
        "mode": "100644",
        "bytes": 34741,
        "sha256": "692adce6208b7fbb23140f5423be6d2b9405c7c08e864e93d5980d1d681d8e70",
        "gitBlob": "6e9825849663799680dc3a4364fcf12839023a48"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/0f5af22cb93e821991a81b7c8068ccf0f8a62fa67bf9d47ffe077238f90e3717.json",
        "mode": "100644",
        "bytes": 656,
        "sha256": "0f5af22cb93e821991a81b7c8068ccf0f8a62fa67bf9d47ffe077238f90e3717",
        "gitBlob": "bb243191018ebf5e037497ad3b7e189c5dc1514f"
      }
    },
    {
      "before": {
        "path": "tests/import-phase-3-ui-state.test.ts",
        "mode": "100644",
        "bytes": 6560,
        "sha256": "08e46abd1ccba4baba0e717a05db9b54bb2e3abb9bbd4b90f8a0df5645a483e9",
        "gitBlob": "2cc0a16df11368dd70c92a9d5bb9874bab351cb7"
      },
      "current": {
        "path": "tests/import-phase-3-ui-state.test.ts",
        "mode": "100644",
        "bytes": 6568,
        "sha256": "edb89207b6c39b48d0f01c341f29920e6b70961b9818da6c45519f52ef0243fd",
        "gitBlob": "40c3aa4574eae0697aa892c3c97455f0d9e3a528"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/eb89c04f0991f2802a077629f54856ed1930c233e15a676bfcb519e568ef3d26.json",
        "mode": "100644",
        "bytes": 99,
        "sha256": "eb89c04f0991f2802a077629f54856ed1930c233e15a676bfcb519e568ef3d26",
        "gitBlob": "8f640a7abe5be7ed1aca29906fc94922f359a186"
      }
    },
    {
      "before": {
        "path": "tests/import-phase-4-worker-repository.test.ts",
        "mode": "100644",
        "bytes": 21056,
        "sha256": "eaca35b3980d94893453809d0511bae9ddf0c4baea78ac6fb49815408d08e068",
        "gitBlob": "b885fc0ef36c7f86041e8242b7cba28766dd6ec5"
      },
      "current": {
        "path": "tests/import-phase-4-worker-repository.test.ts",
        "mode": "100644",
        "bytes": 28970,
        "sha256": "38a3929336ab0eede3c96853457b18edee058dd271af0d16573074d7ef040bbe",
        "gitBlob": "c4aadbf97c8805ed12f7f7e83e0e44d46bede719"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/f367ed99dca0abbbe925f57eba7fb50aecb17484b22cecff4def28a30adc3ce8.json",
        "mode": "100644",
        "bytes": 66307,
        "sha256": "f367ed99dca0abbbe925f57eba7fb50aecb17484b22cecff4def28a30adc3ce8",
        "gitBlob": "88cd72b6007b51647472499d04a746aca092c520"
      }
    },
    {
      "before": {
        "path": "tests/paid-actions.test.ts",
        "mode": "100644",
        "bytes": 10188,
        "sha256": "e04da3b7061b0136955c233a7c47a1174f45f8c16fba05815e4fd1f32b56241b",
        "gitBlob": "130c64a62e86d4e634756d1deb784681d59dc57d"
      },
      "current": {
        "path": "tests/paid-actions.test.ts",
        "mode": "100644",
        "bytes": 14774,
        "sha256": "d85bc7dc54abf6247b5f0fabef90fc49f68ca291d7a4d284f3f173ac069935a8",
        "gitBlob": "38f47021a683c79bc43fe8b782bbb5e1e7bc4045"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/041420882d6ba5efb7dd28da60037e735c7e7c8b5281fbf4b834d74d707bc407.json",
        "mode": "100644",
        "bytes": 23594,
        "sha256": "041420882d6ba5efb7dd28da60037e735c7e7c8b5281fbf4b834d74d707bc407",
        "gitBlob": "21648ef1b25e6bb09732ff469d985a0b117cff48"
      }
    },
    {
      "before": {
        "path": "tests/playbook-presentation.test.ts",
        "mode": "100644",
        "bytes": 8033,
        "sha256": "daa629f822fc03ed179633dd5bd9c2843301751164b07f8f1a55206d3c9d1146",
        "gitBlob": "7594ebe74d3b257d418dd9af0e9deaf3fc76b5d6"
      },
      "current": {
        "path": "tests/playbook-presentation.test.ts",
        "mode": "100644",
        "bytes": 8153,
        "sha256": "43efb9a76a315820a5f7fdb6dfb869a18bc1ea67c5d76d5c22ecb7a7c69e495b",
        "gitBlob": "6a82443236e7b0dd253f08f79c32f0262a94c3e8"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/a48141f7aaea90a23d60dfc9fb838713185dcc6af096c58631f842377bf17f29.json",
        "mode": "100644",
        "bytes": 543,
        "sha256": "a48141f7aaea90a23d60dfc9fb838713185dcc6af096c58631f842377bf17f29",
        "gitBlob": "94a3c05ff8ba9f64ccfae05343a6fdf27b287195"
      }
    },
    {
      "before": {
        "path": "tests/release-change-successor.test.ts",
        "mode": "100644",
        "bytes": 19251,
        "sha256": "82f7a06639bcd9954bf7cec98d1636e23126283fe197baf31ce6dd248a0104ab",
        "gitBlob": "e55fa977b4aea736d3cd3bec1088cbb95e2d53cf"
      },
      "current": {
        "path": "tests/release-change-successor.test.ts",
        "mode": "100644",
        "bytes": 396,
        "sha256": "b29ebe817405c8c1a717fa9c4386facedd15eb693673d17bd827f3faa4efa5cc",
        "gitBlob": "527d6f0dbee0a5805f2bd3e1473979739564120f"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/a736cc98976af05af6496dd9f2ae4b33aad55a617c346723df490111a9d55678.json",
        "mode": "100644",
        "bytes": 26269,
        "sha256": "a736cc98976af05af6496dd9f2ae4b33aad55a617c346723df490111a9d55678",
        "gitBlob": "d2e4800c47d903c59ea38960418a7a31eef062c4"
      }
    },
    {
      "before": {
        "path": "tests/screen-loading-state.test.ts",
        "mode": "100644",
        "bytes": 10884,
        "sha256": "02fbef0c1fe9ff372b1c3ce32fa8eeb13c7a5e9d5706639945f13c4fdb841781",
        "gitBlob": "9e4370a8b0ef79d67dcdf08e13a551c374e196cd"
      },
      "current": {
        "path": "tests/screen-loading-state.test.ts",
        "mode": "100644",
        "bytes": 10842,
        "sha256": "75de787ef14a1d9b0e9338c4577ecc639af13829ff80c82007fb4ad51642ae38",
        "gitBlob": "756a365d35a3b185c944dcb5d18f9d1bca999364"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/718783ca39e8ad8cc0f0e3c6d04b648873f46591f0d3a1a4eb8bfc7d1d427198.json",
        "mode": "100644",
        "bytes": 199,
        "sha256": "718783ca39e8ad8cc0f0e3c6d04b648873f46591f0d3a1a4eb8bfc7d1d427198",
        "gitBlob": "caa689cc5e94ea8c89b9e03a6005671990f4852e"
      }
    },
    {
      "before": {
        "path": "tests/screen-transitions.test.ts",
        "mode": "100644",
        "bytes": 3979,
        "sha256": "e478c1bf7ca69a3768676c0d70d108198da7ef7905579cdd0144dd2d2b4257ba",
        "gitBlob": "fe077e28829afe3a1322e14eb02d62a5f9f7fbbe"
      },
      "current": {
        "path": "tests/screen-transitions.test.ts",
        "mode": "100644",
        "bytes": 3988,
        "sha256": "e9f09c3d3cafe1dfa785093dd746d92f35c5318ac4a8c7e6f48b039e074b5cc7",
        "gitBlob": "d8ec1c52a84f09a168780f5d2c32826aa93d0867"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/ff5c4b892b9b1e915a8ec56fb834e5b7fc702dfb9da6716d7baf0e9106066789.json",
        "mode": "100644",
        "bytes": 403,
        "sha256": "ff5c4b892b9b1e915a8ec56fb834e5b7fc702dfb9da6716d7baf0e9106066789",
        "gitBlob": "fe1daa40d066b74396f03b021eb80bd2bb101390"
      }
    },
    {
      "before": {
        "path": "tests/theme-sign-in.test.ts",
        "mode": "100644",
        "bytes": 1873,
        "sha256": "171bc46c9b61115fe65c7f324f88b4a0f7823484b4f269a7fa48b7b8f1dd0688",
        "gitBlob": "0822c2989151e06fbcc8e1a49e19e64804ddb932"
      },
      "current": {
        "path": "tests/theme-sign-in.test.ts",
        "mode": "100644",
        "bytes": 1953,
        "sha256": "0463949425a353a7481407b94bcbd54e94458c9d89ad0d2937594f3c4f25f37e",
        "gitBlob": "6d424806045dd9b7fe0da521fe1bb7a7ef71156f"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/ae04c9a4befeeacf967b2f9bf79bea880fe291d60038e6995ca04a0c43ca0f22.json",
        "mode": "100644",
        "bytes": 398,
        "sha256": "ae04c9a4befeeacf967b2f9bf79bea880fe291d60038e6995ca04a0c43ca0f22",
        "gitBlob": "682542542df0682f6231da5c6f810cfd636176aa"
      }
    },
    {
      "before": {
        "path": "tests/theme.test.ts",
        "mode": "100644",
        "bytes": 14574,
        "sha256": "377032e50a476590b041ad1e21f5527e2288997ef5ece47701e6e511bdd8b000",
        "gitBlob": "bda85a3066ae87b68c2dc3ac7a02957ff84aa52a"
      },
      "current": {
        "path": "tests/theme.test.ts",
        "mode": "100644",
        "bytes": 14591,
        "sha256": "a1ec486100024c4956faf42ee57bb046b9d6de3421e0a298054f84346ccd5eab",
        "gitBlob": "b0ec30cd2005871927b16ad6e261c27dc75c818a"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/7aafdd3ee1f0266a267a542a6cc551ee82d186df4b0077efe0833acc44f91488.json",
        "mode": "100644",
        "bytes": 159,
        "sha256": "7aafdd3ee1f0266a267a542a6cc551ee82d186df4b0077efe0833acc44f91488",
        "gitBlob": "c9603abd9066bd8458fd564b7ac638563d76f905"
      }
    },
    {
      "before": {
        "path": "tests/trade-overview-presentation-successor.test.ts",
        "mode": "100644",
        "bytes": 555,
        "sha256": "f25574e0295dced62da5bb8609f37748ad7e8ac2f63530228a99c1885c2bd728",
        "gitBlob": "c12803e2090453a88bf821eb67aef5fb9e8cbe86"
      },
      "current": {
        "path": "tests/trade-overview-presentation-successor.test.ts",
        "mode": "100644",
        "bytes": 418,
        "sha256": "0961a1e7990be8a2090579cbafe86f1ba4618c6949e562241e33b76948eaa758",
        "gitBlob": "a24c54688a2b76f3bb770a78172284b0142b2255"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/14b278314095b971a24474efb40b95a86337b8d24ac282b4ac7c6560d93a8305.json",
        "mode": "100644",
        "bytes": 1353,
        "sha256": "14b278314095b971a24474efb40b95a86337b8d24ac282b4ac7c6560d93a8305",
        "gitBlob": "55634479d2f0c7ca63009f7ff59628fc6892a603"
      }
    },
    {
      "before": {
        "path": "tests/trades-detail-context.test.ts",
        "mode": "100644",
        "bytes": 5884,
        "sha256": "56a4a34bc1a4d3c3602bbd3624c0701dcadc90fbbce220c24ce4cfdd511d7725",
        "gitBlob": "b5ed672329e31eb518579db98868d1b066430ab9"
      },
      "current": {
        "path": "tests/trades-detail-context.test.ts",
        "mode": "100644",
        "bytes": 5931,
        "sha256": "c736942e61d2325abf03560d2f9cb660745bc8498e271e3571d71f56bd1c9b37",
        "gitBlob": "660f290eda004a694d98510a645a7f92c9089d1f"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/c0dccbca344bab5d72389b4d7af0addc629416568f0363cf415a0803a46e5635.json",
        "mode": "100644",
        "bytes": 151,
        "sha256": "c0dccbca344bab5d72389b4d7af0addc629416568f0363cf415a0803a46e5635",
        "gitBlob": "f1ae85dd133484129dc5aca64e3b336847b6f822"
      }
    },
    {
      "before": {
        "path": "tests/trades-f08-successor.test.ts",
        "mode": "100644",
        "bytes": 521,
        "sha256": "934657ea0f09824398c159e648e37842d918551f876bd63c5f8d64d0245f98c7",
        "gitBlob": "fd6a088798c838bae48ff33b51548a0733406421"
      },
      "current": {
        "path": "tests/trades-f08-successor.test.ts",
        "mode": "100644",
        "bytes": 384,
        "sha256": "01ced26e21f734c607f81d3245b5d6d213cc050f2488b9d7e4e731353e18cc33",
        "gitBlob": "a6d4982fae09ce2d136ceb07dab35cdcd39fb1d2"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/171a4836e74996e63b5ebb92ab7461b0964f1ce10c4fdea8c500fd6bd3be318b.json",
        "mode": "100644",
        "bytes": 1265,
        "sha256": "171a4836e74996e63b5ebb92ab7461b0964f1ce10c4fdea8c500fd6bd3be318b",
        "gitBlob": "12cae14b905bed6fdb59c65db0be0aa7c3408e27"
      }
    },
    {
      "before": {
        "path": "tests/trades-f12-display.test.ts",
        "mode": "100644",
        "bytes": 10447,
        "sha256": "78c3073c514a7f1f693103c2a4b6e44dae159290244fbcaf62b67c3c6767f4e6",
        "gitBlob": "36d8332a8d638b2c7b24e5c51657373bca8f4268"
      },
      "current": {
        "path": "tests/trades-f12-display.test.ts",
        "mode": "100644",
        "bytes": 10502,
        "sha256": "603ce8cf32b9db919aac5164d1d59487cd569d0f9b8c2252852dd4cf96db0c8f",
        "gitBlob": "029cc120cb2ac56fac9d4ffde2115a1d15337e95"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/d69f7402eef39d0c5a7279e4df4f8c1563595f2491f93e15232c18623feef208.json",
        "mode": "100644",
        "bytes": 163,
        "sha256": "d69f7402eef39d0c5a7279e4df4f8c1563595f2491f93e15232c18623feef208",
        "gitBlob": "735c5b74cb2af9cc28d706f74ccb1d4567e3a4ff"
      }
    },
    {
      "before": {
        "path": "tests/trades-f12-successor.test.ts",
        "mode": "100644",
        "bytes": 521,
        "sha256": "e2451a170272eb6ae4a898ab62ba1c99597f35599406c89d99839be9b191e5c0",
        "gitBlob": "65e3fa160368a035f5196b1e712ea3cea271f0dc"
      },
      "current": {
        "path": "tests/trades-f12-successor.test.ts",
        "mode": "100644",
        "bytes": 384,
        "sha256": "110f8478f1763237ddd175ad831915c658ef24fd6af828876dda95c0d4a93802",
        "gitBlob": "a857c78e792b6f39cac684fb2c224a93a744a497"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/038cdf4b7fe5f28cf8d0570b059feb485060553510ed4f9868ca248a8a262c4f.json",
        "mode": "100644",
        "bytes": 1265,
        "sha256": "038cdf4b7fe5f28cf8d0570b059feb485060553510ed4f9868ca248a8a262c4f",
        "gitBlob": "4917489a2aed34a33344b5fbd0d60f3e9bf67dac"
      }
    },
    {
      "before": {
        "path": "tests/trades-loading-state.test.ts",
        "mode": "100644",
        "bytes": 15030,
        "sha256": "97df6d58f9b24ee902889b51609eac6d57d537043feefa471c73ef7a81134086",
        "gitBlob": "95a5cc1c187c9b7707be43e579cae7a8a4c097c1"
      },
      "current": {
        "path": "tests/trades-loading-state.test.ts",
        "mode": "100644",
        "bytes": 15004,
        "sha256": "8f5b05d76334ab0d3b6ae37e4314d5da7650e02e9bb10bb56d0d413b7f2d76c7",
        "gitBlob": "8992a20d34f6e6311b7e5e804e4571f322d044e6"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/701a6f685de4690d425a696d4b6197b0c0938667a4231a66ec929cca06f00ff4.json",
        "mode": "100644",
        "bytes": 179,
        "sha256": "701a6f685de4690d425a696d4b6197b0c0938667a4231a66ec929cca06f00ff4",
        "gitBlob": "4ec194adb6e122301056b3f474646ae584c02524"
      }
    },
    {
      "before": {
        "path": "tests/trades-r8-successor.test.ts",
        "mode": "100644",
        "bytes": 519,
        "sha256": "fe35df5f7151870b761012d79dd82b96e39c62c960676cdf0653129cf2efa808",
        "gitBlob": "86e4b0ca0f349480ea7b53685c6e860466fbcb3b"
      },
      "current": {
        "path": "tests/trades-r8-successor.test.ts",
        "mode": "100644",
        "bytes": 382,
        "sha256": "488f3c7c61b1da9d9b76a49e5fef1049c8530da62604fa02b698924e585b2f8b",
        "gitBlob": "efac473ad2b7e0801680e009d518f0c11ec256ad"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/b3d22a6ef12d619fe5a644a84acb568da66271cd5396d402afa3f44e94f64fdf.json",
        "mode": "100644",
        "bytes": 1257,
        "sha256": "b3d22a6ef12d619fe5a644a84acb568da66271cd5396d402afa3f44e94f64fdf",
        "gitBlob": "b59e6d41fb2b5655820ee58079412bfabe317980"
      }
    },
    {
      "before": {
        "path": "tests/trades-summary-integration.test.ts",
        "mode": "100644",
        "bytes": 3319,
        "sha256": "ac30b0b3db78ae29d9603990e30161e48f09166a2da9233821be11545ddd1cb3",
        "gitBlob": "1b5bdd252e75fa59153b83fd2ad14580b7f5b5d7"
      },
      "current": {
        "path": "tests/trades-summary-integration.test.ts",
        "mode": "100644",
        "bytes": 3929,
        "sha256": "0526ff109a48b4a15eaddabc5b667f00b1c7b0156b9047dc7d14f7f885e7291b",
        "gitBlob": "93aa6729c5a9472b576382c0b1801e6aadba3aff"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/f251a10c20f83b9b6a25e980a6fc7b4ef54b370c451b7131b85048e6519532c1.json",
        "mode": "100644",
        "bytes": 998,
        "sha256": "f251a10c20f83b9b6a25e980a6fc7b4ef54b370c451b7131b85048e6519532c1",
        "gitBlob": "a6da23cc4ad3d3627f9d108a49e0ed111c9acc76"
      }
    },
    {
      "before": {
        "path": "tests/workspace-mountain.test.ts",
        "mode": "100644",
        "bytes": 6885,
        "sha256": "d6454231b367a5734c6164d536e19ddb81c412aca114ca4abe1b9f0edbfe42a1",
        "gitBlob": "011c94976c100c00011e08eb3381d68daa9d5c06"
      },
      "current": {
        "path": "tests/workspace-mountain.test.ts",
        "mode": "100644",
        "bytes": 7781,
        "sha256": "1be88793d82ff9741a822f5c2acf5b14bf6ae3f740f55a5b7ed8138cf7bcdb0f",
        "gitBlob": "478f123ebe1a8f02d42d6f4c1df48ed5d0f77a32"
      },
      "inverse": {
        "path": ".agent/import-integration-successor/diffs/9b3ac753903d2498e1550c2a52efc3f669399f75503aac29306ccb9fe8a1ef66.json",
        "mode": "100644",
        "bytes": 2114,
        "sha256": "9b3ac753903d2498e1550c2a52efc3f669399f75503aac29306ccb9fe8a1ef66",
        "gitBlob": "748c52b54ef409e18145d1d7cf2adf74d58ba5f3"
      }
    }
  ],
  "added": [
    {
      "path": "app/app/admin/support/[issueId]/page.tsx",
      "mode": "100644",
      "bytes": 9336,
      "sha256": "acbf7416da239ec7eb1ede9b163ae40126900f69f4e62b089ac3e782f9029cb8",
      "gitBlob": "f0798eeb7edbe382c51c197f4d80517c35ecb1eb"
    },
    {
      "path": "app/app/admin/support/actions.ts",
      "mode": "100644",
      "bytes": 5830,
      "sha256": "753214feb2d3dd8973978fe6845a0ab178f23e662147712515776d7f36e4bf90",
      "gitBlob": "5b30b071fd4fdfc61761197df62acc305165ee2b"
    },
    {
      "path": "app/app/admin/support/page.tsx",
      "mode": "100644",
      "bytes": 7778,
      "sha256": "cc41f043a46bb70c9238624a89b8a490478364c81ba883da4906628740831052",
      "gitBlob": "181495f7ad5590273eae431b8e33eca263bc8ec7"
    },
    {
      "path": "app/app/import-new/page.tsx",
      "mode": "100644",
      "bytes": 1422,
      "sha256": "5ea074c86e964269e92b86438f3ac2012354652e858c19270557568756566c91",
      "gitBlob": "6cfca4b513c20890e53de5935c638039864b3744"
    },
    {
      "path": "app/app/support/actions.ts",
      "mode": "100644",
      "bytes": 6086,
      "sha256": "dadd4d719e2cad85b8f2f9591630ac0d1067143c9d528b619d560acdf39a3382",
      "gitBlob": "07b1dd3633636c3cb2856b78bf8858e1cbe83904"
    },
    {
      "path": "app/app/support/issues/[issueId]/page.tsx",
      "mode": "100644",
      "bytes": 3034,
      "sha256": "2032b779561a2c24f5416c4c64cc403b849c2f90fa2ca2685c3929600e6bc6ec",
      "gitBlob": "ce2f782111fc995404046bce8325a0d027168d1a"
    },
    {
      "path": "app/app/support/page.tsx",
      "mode": "100644",
      "bytes": 4455,
      "sha256": "9d3d7d354f40de42a69725d585021558b3519bea46fb336f3cd4def35ae7c03e",
      "gitBlob": "4df13f81f6f39e7c7a9f8890cb22721a01a264f9"
    },
    {
      "path": "app/app/support/person/page.tsx",
      "mode": "100644",
      "bytes": 2424,
      "sha256": "9d24ab4017ba05a26c0d12bec16013ddb54606bf0b4c5bf0713d4d4a2a8b59fb",
      "gitBlob": "ba5354ccfcd51663dfe0818e8bd6225838ac92fd"
    },
    {
      "path": "app/app/trades/import/batch-actions.ts",
      "mode": "100644",
      "bytes": 1018,
      "sha256": "26b847efa20ce5ce084ba0a21d9db170a30f7cd85769531c0fe527c9c7010429",
      "gitBlob": "c9bff1a37f44998130b21c07f6303723e2314b9d"
    },
    {
      "path": "app/app/trades/import/learning-actions.ts",
      "mode": "100644",
      "bytes": 554,
      "sha256": "6f59dc6078457420a4ff97cf915723812397de6fa2a0810ed1c951faf7cf2953",
      "gitBlob": "88cdff86d2d62e3bf4218c5d6693a478ad6eb2a2"
    },
    {
      "path": "app/app/trades/import/platform-actions.ts",
      "mode": "100644",
      "bytes": 755,
      "sha256": "71242687312c9841909b114206b703105a03e485304fb50592f90d519de34dc4",
      "gitBlob": "c9a94f30ad8b8de586181e0b8404f933b7acdece"
    },
    {
      "path": "components/app/import-flow/ImportFlow.tsx",
      "mode": "100644",
      "bytes": 25552,
      "sha256": "ea5842d7bee2cfcf7eb725e4fb9e345783732295f13e61a2a160893706974e40",
      "gitBlob": "9e7c89148edfe941566b08cfdb4e4ba5e1bd7f1b"
    },
    {
      "path": "components/app/import-flow/MatchStep.tsx",
      "mode": "100644",
      "bytes": 41107,
      "sha256": "e19587d3db7551e03f15587bd16d13eacea9f2c09f6251728d1556710f6f0a11",
      "gitBlob": "64187b4b568a4d9d584527d4221c30e48329cc72"
    },
    {
      "path": "components/app/import-flow/PlatformPicker.tsx",
      "mode": "100644",
      "bytes": 8662,
      "sha256": "a584a584fe7aa16355dcad62ebe9ebeca13666433a3c3fcd9dbf2d08422504a7",
      "gitBlob": "0ce7ab206988f5b5ae61599e33d661dc7c4713d0"
    },
    {
      "path": "components/app/import-flow/PreviewStep.tsx",
      "mode": "100644",
      "bytes": 11685,
      "sha256": "44fc119542120856c4dc524351df08b1889ee86bccade26a3c4d2219d354feb9",
      "gitBlob": "d052023a05d7a6136b2b1cca5ce1e1c2f2e7dea4"
    },
    {
      "path": "components/app/import-flow/SelectBox.tsx",
      "mode": "100644",
      "bytes": 1114,
      "sha256": "46772bd8cb2775c515650e69e18977bc15c15e9c539e775f39a2cfefc24925d8",
      "gitBlob": "a212958f193ed105e5b1744152c5c15e43f50184"
    },
    {
      "path": "components/app/import-flow/TimezoneSelect.tsx",
      "mode": "100644",
      "bytes": 2184,
      "sha256": "6985a3feb33e1522b60302cf8e856f0f0450582acdb76ed3f076a5581c744346",
      "gitBlob": "eea49eed27a9cb7e6674c2c882028c17dca364d8"
    },
    {
      "path": "components/app/import-flow/flow-hooks.ts",
      "mode": "100644",
      "bytes": 9802,
      "sha256": "4ddca0db0dcb71ac56855cc233d69382d8a3c63bdf6a22ef512489793d0bd63b",
      "gitBlob": "0b15526200ac909326a0a202bcb47fe010750454"
    },
    {
      "path": "components/app/import-flow/header-inspection.ts",
      "mode": "100644",
      "bytes": 2885,
      "sha256": "83dd67ebe9d5a0a392726ccfc239f1f60b628370fee124c602f4284fd1d7381d",
      "gitBlob": "9245c5525e3989ef3a0ee398a9be4a2c38ddc67b"
    },
    {
      "path": "components/app/import-flow/platforms.ts",
      "mode": "100644",
      "bytes": 11278,
      "sha256": "a61b5fdc5ceabb3a3a473af67ed37bb10b65e3e71bcff5ea9c9eebc49eb90838",
      "gitBlob": "ce19291fa75cba0b74ecfcf52993bb760e6d36eb"
    },
    {
      "path": "components/app/import-flow/read-file.ts",
      "mode": "100644",
      "bytes": 3072,
      "sha256": "a5fa7b6deede4c96f28b13405199466cc44675bc916a17b58e14560be5a82df7",
      "gitBlob": "c7b1cf8578222d498591ba316ca4c783fbee8c51"
    },
    {
      "path": "components/app/import-flow/read-summary.ts",
      "mode": "100644",
      "bytes": 11728,
      "sha256": "63c8b96363ccc0324aa2582a6dae3e39183a9405fdd4a7e553ced3be216b7b96",
      "gitBlob": "f5240c9e6c8c1a78c7d597668ebb21dcbe4ad348"
    },
    {
      "path": "components/app/import-flow/review-actions.ts",
      "mode": "100644",
      "bytes": 5924,
      "sha256": "96b2f9d1dda010b49cb8c442c0a7ba919bc9a6bf591be5bb9c03da36820810c8",
      "gitBlob": "6f4313f4768809d3f8385ff08c6167ea17adb189"
    },
    {
      "path": "components/app/import-flow/simple-mapping.ts",
      "mode": "100644",
      "bytes": 7199,
      "sha256": "c5265699006d28f05bfc9bde506923938a15e4dab8f0a3dccee948eb3146bbf2",
      "gitBlob": "a1e76354c33cb914600fe5560e6a800490e29d6e"
    },
    {
      "path": "components/app/import/useImportCloseRefresh.ts",
      "mode": "100644",
      "bytes": 823,
      "sha256": "e6552992502fefd80647f1dd2f34d67e6371b239ef650c034fef786a1acff18c",
      "gitBlob": "b0cba00b5f642c7e6935b4c93ec056ef05795efc"
    },
    {
      "path": "components/app/support/AskSophiaButton.tsx",
      "mode": "100644",
      "bytes": 2285,
      "sha256": "25661f90c22a32b083df55754a973de60ba35b223968c2a8c4527bdc55018c4e",
      "gitBlob": "b5ee357051dcd311b35140573ffd599a3bde3519"
    },
    {
      "path": "components/app/support/ShareItemForm.tsx",
      "mode": "100644",
      "bytes": 1137,
      "sha256": "81bed351ef22a2872e3a58082126d87814427d6cdaf8857a6c9d553b48df5539",
      "gitBlob": "6b845087633ca273158350d7645444e40122373d"
    },
    {
      "path": "components/app/support/SophiaAskForm.tsx",
      "mode": "100644",
      "bytes": 5780,
      "sha256": "88a04c1a6a07c051d33d26b051d299d1172a37454a595c44a3e6683003f123d4",
      "gitBlob": "d691b26e461d18924c24645a76d50c4a43f6ccca"
    },
    {
      "path": "components/app/support/SophiaBadge.tsx",
      "mode": "100644",
      "bytes": 398,
      "sha256": "be6aa6face00c90e5f39a74747d859dbd01f99784579848e06b650367fd0e888",
      "gitBlob": "2b5aa54cd504c7cb55e13c8618fcceb5c4983747"
    },
    {
      "path": "components/app/support/SophiaHeader.tsx",
      "mode": "100644",
      "bytes": 1284,
      "sha256": "af48c2564c7d22f4cb1332eb35bdb510b2f533f2e14497e0efffbd755e537dc7",
      "gitBlob": "c96ed1c86094e2f8553054a3ac4767353b0b329e"
    },
    {
      "path": "components/app/support/SophiaMessages.tsx",
      "mode": "100644",
      "bytes": 1640,
      "sha256": "3501f47656f126ee5d545263c3d75a5fc633a2cc93e0a48033650c5e86b6eda0",
      "gitBlob": "456a5843e4feb05a02cadbefac188b2d5192d3d9"
    },
    {
      "path": "components/app/support/SophiaPopup.tsx",
      "mode": "100644",
      "bytes": 6448,
      "sha256": "6c582e6b5493eda6b7ce9a6631caac822547d0285850fd47b44324c531b39606",
      "gitBlob": "a706a66c20323feedbbee2fd6dfb14cb7ec0bf57"
    },
    {
      "path": "components/app/support/SupportAdminButton.tsx",
      "mode": "100644",
      "bytes": 635,
      "sha256": "ff72d5386c6ae4ca1bb2b4b5c50cf5fdb44b162992071edec053d7a1ecdab585",
      "gitBlob": "dea6d7a15ec6951af0000f3283674b9f95c3fb95"
    },
    {
      "path": "components/app/support/SupportEmailFallback.tsx",
      "mode": "100644",
      "bytes": 330,
      "sha256": "4ee70cd4eb81125fe94eaf3f2a16a0539832644ddc61b6ae01f87fba78944287",
      "gitBlob": "f35f8b914624613d4c5da3461b9d9a9468031ab9"
    },
    {
      "path": "components/app/useSectionEntered.ts",
      "mode": "100644",
      "bytes": 1092,
      "sha256": "6740c2b5ea0d7163e57caf9734b9985f43f05c1a27813bc23d4d60ea8d0b0d91",
      "gitBlob": "b236834099784ca4c33a9d07c814d653e6e0f24e"
    },
    {
      "path": "docs/runbooks/account-deletion-request.md",
      "mode": "100644",
      "bytes": 13330,
      "sha256": "915ff5423115691517ad3aed5209ae4b694d9ad91b645f39275d221601ad9cd7",
      "gitBlob": "115a3e81ea2f5f3c467ac14fa73da3e8df5afee7"
    },
    {
      "path": "docs/runbooks/privacy-export.md",
      "mode": "100644",
      "bytes": 11965,
      "sha256": "f1fecbdaf3d27a7151b8c438b4dc7d64be6585d319c5d1c0f6029556de33db15",
      "gitBlob": "ab8a5b5b4bbdcc8889c16ae1a8f08eb0cb50012a"
    },
    {
      "path": "docs/runbooks/support-urgent-issues.md",
      "mode": "100644",
      "bytes": 1557,
      "sha256": "9631a8354aaa38ddc5292baf8cd30b4138da6f48208f895624239aa6c68ed38b",
      "gitBlob": "28382996435ea19572bf4f1819feb73a167f01cc"
    },
    {
      "path": "docs/support-kb-v0.2.8-approval.md",
      "mode": "100644",
      "bytes": 1203,
      "sha256": "aa738fb10a93ffacab74a6da9c3b92b40ac3ecfb5cf74e37fcf32640aa77e140",
      "gitBlob": "30ef81764720b52006d5b169107f5412110eaa3d"
    },
    {
      "path": "lib/billing/checkout-guard.ts",
      "mode": "100644",
      "bytes": 295,
      "sha256": "f764595ece17d36810c6ee949b3c95418c2f91a11729d573154594ccfd985ecf",
      "gitBlob": "43266751bb55695389a52e4ae422155ae54b98ed"
    },
    {
      "path": "lib/billing/exempt.ts",
      "mode": "100644",
      "bytes": 1036,
      "sha256": "d0bb4dcb0a7b37ded61a75fd674243db6acc8f2a0cd9bedd16dd051bf7d70b46",
      "gitBlob": "cbd3297ca094680481ef507b98945f431b8caa20"
    },
    {
      "path": "lib/coach-cap-copy.ts",
      "mode": "100644",
      "bytes": 1954,
      "sha256": "d50e8136c65cd1a5e8db4d3771f98752654ebf1b847e9a7191e46bebdfc03ab7",
      "gitBlob": "3ef81af67642d42df8ea4799512d2f2d378a8bb6"
    },
    {
      "path": "lib/coach-cap.ts",
      "mode": "100644",
      "bytes": 3296,
      "sha256": "305671c626f384615607aeee8e57f017a63d8b3e55928929a99984c6d078765c",
      "gitBlob": "51f9828a88a0aee43dee9872437542d97f2b9f9a"
    },
    {
      "path": "lib/deletion/account.ts",
      "mode": "100644",
      "bytes": 1561,
      "sha256": "213e8bdb7370da7e6584af2139506bfc8716af18ea3774052d7787afbfbc8140",
      "gitBlob": "4c87d9f3126ffa6d4cf330be10460afdf3f174da"
    },
    {
      "path": "lib/deletion/redelete.ts",
      "mode": "100644",
      "bytes": 5345,
      "sha256": "627ece7fc55123480b176fa4a7977131c79790f2b532e5ad9b71afc3728b889f",
      "gitBlob": "a2d70c4fc3123794ffe52fbfe643822132dc9f61"
    },
    {
      "path": "lib/deletion/server.ts",
      "mode": "100644",
      "bytes": 3261,
      "sha256": "0b7424e5665ab3ffbf025e820619532f812c7a75429a357d371a79274c66c151",
      "gitBlob": "cb75e1a779416b29802d1226ac57f73fc5f00de5"
    },
    {
      "path": "lib/deletion/steps.ts",
      "mode": "100644",
      "bytes": 1977,
      "sha256": "353a94a062445e5f3d5be2b2158f43d4ef11c3befd66bc13641921df27518918",
      "gitBlob": "fc9213d21025f72ff95d80418f852c7e24f5639d"
    },
    {
      "path": "lib/deletion/stripe.ts",
      "mode": "100644",
      "bytes": 5484,
      "sha256": "4bf12a0396d0efe4922743fb994a3f7960501c19e8f1febb4a74fef2262e4648",
      "gitBlob": "49bc148ba3100675a12b31ecc8be0b305683e5fd"
    },
    {
      "path": "lib/deletion/tombstone-log.ts",
      "mode": "100644",
      "bytes": 3900,
      "sha256": "a9a0ab232a6b256a5bba85457452d6752506cabe9e2529c825645ad29cf46e5a",
      "gitBlob": "a2e6401068d531dda5d32c26dd0755c4cb1d2ad5"
    },
    {
      "path": "lib/deletion/uid.ts",
      "mode": "100644",
      "bytes": 360,
      "sha256": "1a2bc96c41df7afbbd825adbb9c3e4235a8f1263b8d8c286dc13fa29648c8f9c",
      "gitBlob": "e79ed00a5dc0123bf5d82983a78fce47f1b461af"
    },
    {
      "path": "lib/deletion/user-data.ts",
      "mode": "100644",
      "bytes": 6851,
      "sha256": "4fe9dc0c5e7b20f444355ce4689d9eb19a017eaa1535d67db700f9181007ebd4",
      "gitBlob": "584fcdede29f7dbc1ef80b09f0b6e8bfec950445"
    },
    {
      "path": "lib/firestore/import-learning.ts",
      "mode": "100644",
      "bytes": 13925,
      "sha256": "00734c0c8bfa2c97374e871ebe42f8aa41cb87c55e7c55385414a16d3aeed114",
      "gitBlob": "8c407c92a25b1f0d675718c4f7d0f5e9454f1fa0"
    },
    {
      "path": "lib/firestore/import-platform.ts",
      "mode": "100644",
      "bytes": 2551,
      "sha256": "af2d230e07e2865d3bb913b646b95744747652a88143431a474334f110d93860",
      "gitBlob": "22180bdab24e51c773dc76e5d6e7b9e97c525fe1"
    },
    {
      "path": "lib/firestore/import-review-batch.ts",
      "mode": "100644",
      "bytes": 3020,
      "sha256": "f3c1fc9cb7642cebf1bcf3ca49eb9dc1b8eb81218e192daf8a79fac971bede9c",
      "gitBlob": "ddbc04a1243f1cd5863b6669e38cafa43151c8ac"
    },
    {
      "path": "lib/privacy/export.ts",
      "mode": "100644",
      "bytes": 33736,
      "sha256": "6535a57aaa173ddf07e3ba30de4e084780b81ec56e1a94a0b6c550ef8cc2531b",
      "gitBlob": "14e12143acbb012bbf6fed6866cae8907fadf8b8"
    },
    {
      "path": "lib/route-freshness.ts",
      "mode": "100644",
      "bytes": 4043,
      "sha256": "ed98a973ea9bde754bff2c1a59eae4ead282f8ad1d181b2a0cae1d5bac16462b",
      "gitBlob": "1dd36e10d58d1ce92cbd85f19b26998547e1afce"
    },
    {
      "path": "lib/saved-view.ts",
      "mode": "100644",
      "bytes": 1667,
      "sha256": "40a4c2b0df56cbe45236d40495f51fc487382c10e4efbd633328b28fda9bdb90",
      "gitBlob": "5ee4809d40ec5ac834e9a218fd67c7f2d5c61903"
    },
    {
      "path": "lib/server/import-review-batch.ts",
      "mode": "100644",
      "bytes": 1857,
      "sha256": "5bfb437cc629a5da31fbbd4cbb960c44672a0c897471b209419802c56cb2306c",
      "gitBlob": "a3618c8e194e80b34a5161a93017a4945fe2d9e7"
    },
    {
      "path": "lib/support/admin-config.ts",
      "mode": "100644",
      "bytes": 1540,
      "sha256": "37f311b0a843308b69f37f6ac8d126c771b34a5e1a42e4985d5c2dd828aba4d0",
      "gitBlob": "f17c6bf2ab58c6dd8c878eca41a9dbe02202f12b"
    },
    {
      "path": "lib/support/admin-gate.ts",
      "mode": "100644",
      "bytes": 1584,
      "sha256": "e20117640007cf2fb0b98a8a56db5b49f66a3219d30542bfb9470fa98f04f69a",
      "gitBlob": "0e5b40452027c778f4149f67b8da63f629170f24"
    },
    {
      "path": "lib/support/answer.ts",
      "mode": "100644",
      "bytes": 9166,
      "sha256": "e9141925ab6a61193d9d311ad1118c387a7c9f1d879693b99032e067df6fe60a",
      "gitBlob": "80c4d9e5e0fe009399f8ce860bff21b2a1ce93ea"
    },
    {
      "path": "lib/support/copy.ts",
      "mode": "100644",
      "bytes": 3767,
      "sha256": "b53c865d468aa4d10557ebe0e94aa47c18815a285c8b965e12a8491c9b55b61b",
      "gitBlob": "6e2f5c7dd40803fb0dc8b4f76015875b173f4fa8"
    },
    {
      "path": "lib/support/deletion-log.ts",
      "mode": "100644",
      "bytes": 4735,
      "sha256": "c8da4441c7d9a37575e9193d008c3fcb8deb63c50adce4ca20189d4a6bf81f95",
      "gitBlob": "76e45a291c9e22b165ba95cd0e64762b813c2fa8"
    },
    {
      "path": "lib/support/deletion.ts",
      "mode": "100644",
      "bytes": 8188,
      "sha256": "535ad46b38770e6ad04ac7b46e4661a4f3753c8a59c5a54faaa959cbac1a3ba2",
      "gitBlob": "c5574d49902878351c5aba45754f858d8edf86f4"
    },
    {
      "path": "lib/support/firestore-store.ts",
      "mode": "100644",
      "bytes": 7197,
      "sha256": "268253ff0e2d2d1366172c01414ef620ac276cfe250f218f194ef694a462f67c",
      "gitBlob": "64f0b42e497ef067992101cbc03fba22f631156b"
    },
    {
      "path": "lib/support/hold-status.ts",
      "mode": "100644",
      "bytes": 1714,
      "sha256": "efef0397c9598b72f185ded9d530c1638de6651200a255be07f0d1e1dba52934",
      "gitBlob": "744f97e621ed864ebe0399f298356934f7f93b61"
    },
    {
      "path": "lib/support/incident.ts",
      "mode": "100644",
      "bytes": 852,
      "sha256": "9280bd6b0b829b7d06446557371c7e94aa39b754ef07fb0565f85ed6b2737399",
      "gitBlob": "2880bc74e3bd70f625f610e7d5055f02a4c26bfd"
    },
    {
      "path": "lib/support/inline-code.ts",
      "mode": "100644",
      "bytes": 1355,
      "sha256": "9d4cfddea04f315e6bd4e2c7e9da071af792434a92d92e313691365adb26123a",
      "gitBlob": "490ae5cd3ba0d3bee56f6cf667749725a30cc809"
    },
    {
      "path": "lib/support/kb-articles.ts",
      "mode": "100644",
      "bytes": 997,
      "sha256": "906faba42b68a07ea33c744e45718ccba90623d66fb52699df6f242995ab4854",
      "gitBlob": "1a814ab281d5e0d22c85ff5cd3ea0761859f53dc"
    },
    {
      "path": "lib/support/kb-filter.ts",
      "mode": "100644",
      "bytes": 14721,
      "sha256": "fe2b04e8a516c9f4874be1901128c8c3d01a1acdea6e207e34357d8412189a05",
      "gitBlob": "c87cedfcbfb8214d82bc87f7ffb368d48f5498ef"
    },
    {
      "path": "lib/support/kb-snapshot.ts",
      "mode": "100644",
      "bytes": 53915,
      "sha256": "60ed3af88e7d0aa993487d29f1a568f96bb3123fd41d22d9346de74b3439dcb0",
      "gitBlob": "0ad8ea5c39306fd1db6655273d90853f47d36216"
    },
    {
      "path": "lib/support/kb.ts",
      "mode": "100644",
      "bytes": 6771,
      "sha256": "51f1c22368780d5a469965cd1e14a526c83b055393e6e450a862b1c42c5b7d21",
      "gitBlob": "d9df26f52339808f7420c2b995f3ba65df5c31dd"
    },
    {
      "path": "lib/support/lifecycle.ts",
      "mode": "100644",
      "bytes": 17140,
      "sha256": "cd3c0696522af9dbfeef8495cb750ba17f93a24ba8f5c74a3a9925df43c0ef3f",
      "gitBlob": "1b78b58fa554afb1b3db6b4348463ae54067e0eb"
    },
    {
      "path": "lib/support/mask.ts",
      "mode": "100644",
      "bytes": 513,
      "sha256": "c25c2576be0b366d5bfced0d112ff707e26297c22a78243ea4e0f3f90fed4abb",
      "gitBlob": "251c7e345bb3c1dcc4268111ae072c3680bbc3db"
    },
    {
      "path": "lib/support/model.ts",
      "mode": "100644",
      "bytes": 9327,
      "sha256": "c6c28374336d46aa2b29d144d81489f88656ee753296e3b27c0dcffea2673735",
      "gitBlob": "50669b30caf9be5e10d30eea8734440a4f35c766"
    },
    {
      "path": "lib/support/prompt.ts",
      "mode": "100644",
      "bytes": 4900,
      "sha256": "6263a404e0f72b98901edeeac1de28883d104a23f195aa9d0ab69347dda9ca01",
      "gitBlob": "98de62e9f7ec6bf589743b0757e0670faf760b84"
    },
    {
      "path": "lib/support/provider.ts",
      "mode": "100644",
      "bytes": 5895,
      "sha256": "cb1ab88dc3a9762328dd6737d147c4ee2c988f7ee391b888e6400afa13b6d143",
      "gitBlob": "dea56802c5b335c055cdce7f70970f240a94ea22"
    },
    {
      "path": "lib/support/queue-counts.ts",
      "mode": "100644",
      "bytes": 1945,
      "sha256": "15ada0a35c78ce17f077c2ed5f964ab65f1f78a1813f47df361daeb3a3d9f74d",
      "gitBlob": "9e65bac23b02697554d7bf4ad5733e353b87c76b"
    },
    {
      "path": "lib/support/queue-page.ts",
      "mode": "100644",
      "bytes": 1171,
      "sha256": "f7e65e36be32d33f4886f574a42c7df2eb49c601c034f784e784163fb7a9935f",
      "gitBlob": "46e28bc6ae6e667107cd1f2a25dcadecc18e8650"
    },
    {
      "path": "lib/support/rate-limit.ts",
      "mode": "100644",
      "bytes": 1881,
      "sha256": "1e868d63e129d05ec6dad1d084ae61c05a72917457ae546429f9c0d0fd3cb5db",
      "gitBlob": "efdb6156bf6135341beb4a75e684b778dac3edfb"
    },
    {
      "path": "lib/support/service.ts",
      "mode": "100644",
      "bytes": 44266,
      "sha256": "043a52b00e8d010e793068ec0de9b3d0ee0d021ece139ec82ce105d971f6e4c2",
      "gitBlob": "378da7339b0aebdc8a231a951d6cef1dacf8fe03"
    },
    {
      "path": "lib/support/store.ts",
      "mode": "100644",
      "bytes": 2059,
      "sha256": "6e73203b627abc44f956305238b3ca0709323e6d6c8bf16276fb1d0ed61399d8",
      "gitBlob": "4ccb8d7ed5e70adaf64d210cc83369fb09d03ecb"
    },
    {
      "path": "lib/time/mountain-day.ts",
      "mode": "100644",
      "bytes": 805,
      "sha256": "82fe9eaf68063cec96de8f8d28f3d429d56a5c3a3f2345096f7cd675cd7e010a",
      "gitBlob": "1c4993b5188ee7c5b7d5502bfd8ae87a8897aa90"
    },
    {
      "path": "lib/trading/import/cash-history.ts",
      "mode": "100644",
      "bytes": 2661,
      "sha256": "58f689974e541243a8347a5acc84e0465e3a618bd0642f92616613563c33cedb",
      "gitBlob": "4acc13bf589b50c92126a823d436ab8c3b426f03"
    },
    {
      "path": "lib/trading/import/format-questions.ts",
      "mode": "100644",
      "bytes": 4432,
      "sha256": "2f635bcdc75dd7d595ac2a1921dfea0d164db131f85ab6f287b5a01f0f41decd",
      "gitBlob": "cfb0b55f3f85766bcc2eaf9a1738facb4c595bc5"
    },
    {
      "path": "lib/trading/import/futures-contracts.ts",
      "mode": "100644",
      "bytes": 5444,
      "sha256": "432261fd27a3ef47fa7773767d704eef0ee9988092383c2b9ff87d03751ffd2f",
      "gitBlob": "65f9e58738621ae7054bdfc62e435a265d49a88c"
    },
    {
      "path": "lib/trading/import/learning-contract.ts",
      "mode": "100644",
      "bytes": 1270,
      "sha256": "7b0bb835f5c97064447559fea56bcd0c8a2d9739c2496a601370e17093c496d9",
      "gitBlob": "f4f5f6ad3fa3e06b5208d63907ff6ac94219453c"
    },
    {
      "path": "lib/trading/import/learning-tally.ts",
      "mode": "100644",
      "bytes": 7528,
      "sha256": "67fca383b89c3de4fd2e3ea93f7312d8d34681071eae8a82a272b3f4a6b15dce",
      "gitBlob": "c64a613488a7614d43eadc5f5033a78c6c3d075a"
    },
    {
      "path": "lib/trading/import/platform-context.ts",
      "mode": "100644",
      "bytes": 1492,
      "sha256": "1720c80b7d20d2913deec46d7443d91a3440b3bd7ff332981c05840e7f300108",
      "gitBlob": "53ab263a9f6f0f201e6aaed5ed19a50399f960a5"
    },
    {
      "path": "lib/trading/import/platforms.ts",
      "mode": "100644",
      "bytes": 2126,
      "sha256": "edf5d0b52543327f88ed042c90a7939843e1ca8dd8370b95177112dfb8182afa",
      "gitBlob": "ea071bcde4c4af40e76916cd20969a65fa7d2556"
    },
    {
      "path": "lib/trading/import/review-batch.ts",
      "mode": "100644",
      "bytes": 10119,
      "sha256": "cefff715da94fa3847ec93b5f3d7281dd10df666e07335948dfa27e5036ddcce",
      "gitBlob": "fbeee61bffac1075054367f379651af922ba0eb6"
    },
    {
      "path": "lib/trading/import/shared-layout.ts",
      "mode": "100644",
      "bytes": 8082,
      "sha256": "83a483a245396f87714b9f30a35cf0b5ef25820271836a9e937ff15ba076eddb",
      "gitBlob": "1b9cffe6fbff12af9edd0e048a9cd60cf6a28cb2"
    },
    {
      "path": "scripts/build-support-kb-snapshot.mts",
      "mode": "100644",
      "bytes": 3613,
      "sha256": "fb56792650506faff70702ce42402c2f7d2699d1c47c05e899384e28c45f6589",
      "gitBlob": "7581699189b42ab151fdc857736be3c08df15992"
    },
    {
      "path": "scripts/migrate-import-learning-private.mjs",
      "mode": "100644",
      "bytes": 1933,
      "sha256": "f6200eaec33cf374785873ac72df1fec7cf12dc34e90309ec71b680196b6021a",
      "gitBlob": "0da2faac713d06a3509bf1a09673a9836d425ef8"
    },
    {
      "path": "scripts/node-test.sh",
      "mode": "100644",
      "bytes": 688,
      "sha256": "8eadc406ab60348c6c2bc96fbf93fa45bc333514084ff261fcd6f324b03f1f65",
      "gitBlob": "54a08c49505205feb81627b3461507b341fae3c0"
    },
    {
      "path": "scripts/privacy-export.ts",
      "mode": "100644",
      "bytes": 4238,
      "sha256": "a6a01d56f97793d080a2f510c1e8fdc12cf668bcac18ef24832373f4a54ef8b7",
      "gitBlob": "d7ea0791b96fe0e98d1a90cdd4449b9c6071d5c1"
    },
    {
      "path": "scripts/redelete-after-restore.mts",
      "mode": "100644",
      "bytes": 4153,
      "sha256": "008357b9842414f2e07829cdc12270c272873898d589f652257dd0759b44dc12",
      "gitBlob": "b8807ea78f0d2f5577a8f506aa6c4180deae0c43"
    },
    {
      "path": "scripts/test-skip-patterns.txt",
      "mode": "100644",
      "bytes": 601,
      "sha256": "efd34b5baf49cf4ee45753e0e20b87b67999518bb696979e6ed97dfbffc283ff",
      "gitBlob": "b9d5084ddd68f48d7b4fc5c4adb8960482259a83"
    },
    {
      "path": "tests/account-update-invalid-id.test.ts",
      "mode": "100644",
      "bytes": 3252,
      "sha256": "45d82596fa424a5b61b64ebf647086d8765108b4e7ed6674e2fd249f7c2c5d55",
      "gitBlob": "24b836605318759621e9ed24a4d350bf32159fe4"
    },
    {
      "path": "tests/billing-exempt.test.ts",
      "mode": "100644",
      "bytes": 3332,
      "sha256": "8c7c4a31fd3ba61c5d00d6cdbd446623f8cde73e69b09baa4d20b6aaa515c362",
      "gitBlob": "b49f42288371d8c79d28c9f9fcaf6f66992d3f3c"
    },
    {
      "path": "tests/coach-cap-001.test.ts",
      "mode": "100644",
      "bytes": 34271,
      "sha256": "f66b7b2b17d3e85923fd5b3be812fe5c2b465b95e580a4282ed275073e828712",
      "gitBlob": "2e72a2e5367d278a88b5a763f5b301da3251982d"
    },
    {
      "path": "tests/cr-011-email-fallback.test.ts",
      "mode": "100644",
      "bytes": 5334,
      "sha256": "3a1d57597b9e400f73779661740ff3f5cf31f3bd5aea367c7ee0fe302fca78d7",
      "gitBlob": "205f0d51fa3a711bb2c0aa174a882cabb6e4cde3"
    },
    {
      "path": "tests/entrance-once.test.ts",
      "mode": "100644",
      "bytes": 6500,
      "sha256": "a52a531a1690685f256699d9533605c69f9983f5bf1bfdc40e720ceb5fb58005",
      "gitBlob": "d717841806366ddff835302e07a4a81e0006f44e"
    },
    {
      "path": "tests/export-001.test.ts",
      "mode": "100644",
      "bytes": 47949,
      "sha256": "95091d92f03b11e8779dfcf7b65a364f64d6e93862a6c03fa7fdbb5697e12044",
      "gitBlob": "5efaa0922fce1ef5cfbcb7b4e9244d564cfa754c"
    },
    {
      "path": "tests/fixtures/cr-013-section-c-letter.txt",
      "mode": "100644",
      "bytes": 1370,
      "sha256": "4025635e6d3225182e55b46eecbd8fcb2651b34609124fd79700977f8d7409b2",
      "gitBlob": "fc493948329061bf123ecc2ec71fe0c01af47499"
    },
    {
      "path": "tests/fixtures/imp-v6-fix-supersessions.json",
      "mode": "100644",
      "bytes": 1169,
      "sha256": "aaed2664e8f1d41ea3fb31221630b9687414a171e4b9f99952b462b281b1ae08",
      "gitBlob": "f1a1d9a03541380524cd2c25e38ce76ef1726687"
    },
    {
      "path": "tests/fixtures/import-tradovate-fills.csv",
      "mode": "100644",
      "bytes": 667,
      "sha256": "f197ea67f1abb695a48d4aaed256c397fe5234c6370ffa3c0fa36d983ea558e0",
      "gitBlob": "c0d48ed2b3a2df34a7052413eb5c2eb2d090a52c"
    },
    {
      "path": "tests/fu-webhook-deleted-account.test.ts",
      "mode": "100644",
      "bytes": 10466,
      "sha256": "5e8593320fdc1d9b1b8772e3f4663e7447c38aab48e3a9bd8431c736de2db704",
      "gitBlob": "435ef5f86749839ba78f3d83850101183307ac87"
    },
    {
      "path": "tests/helpers/import-learning-harness.ts",
      "mode": "100644",
      "bytes": 3923,
      "sha256": "4f91da0bfed6c2311b81ba73de14da6ce3f25cfd19f3a37ae96b0707f67a411f",
      "gitBlob": "291cf981557c35887bf07db47082251d58520630"
    },
    {
      "path": "tests/helpers/import-phase-6-successor.ts",
      "mode": "100644",
      "bytes": 748,
      "sha256": "7cea2dc84280ae22f9f935ffeb1cc75cf5339d241a11b7d9e9d850a641926075",
      "gitBlob": "652029ee66f53e25d3c0cfe4698c2049468fadaf"
    },
    {
      "path": "tests/helpers/privacy-fake-firestore.ts",
      "mode": "100644",
      "bytes": 3106,
      "sha256": "b476c1214e639341c7bcf20c5cd4a5579cf3ded83f19e45c929ad59aa649bd75",
      "gitBlob": "764305983a18da7f221b2bfb7e960561b5fe0e05"
    },
    {
      "path": "tests/helpers/register-test-paths.mjs",
      "mode": "100644",
      "bytes": 1162,
      "sha256": "d7634e4299d15117ad002d6733a86d1f10658e310161c0fe1267cd1374ecd2ea",
      "gitBlob": "ba2b2922c0ad781fe348131effd72c533044dcc6"
    },
    {
      "path": "tests/helpers/shared-layout-fixture.ts",
      "mode": "100644",
      "bytes": 2595,
      "sha256": "7f30200a3c6ce3463dad1bb3b45731bb9aa81efc92152fde1fe56a8ddda482fb",
      "gitBlob": "88365cd526bf982157ed46a7ae5fae9dbc6d3fbc"
    },
    {
      "path": "tests/helpers/support-memory.ts",
      "mode": "100644",
      "bytes": 7796,
      "sha256": "8977d62a8389ca369e5f220dbc5c22dbb0de17b44a2fe9bdce60a5d383af0e52",
      "gitBlob": "4d9c0488f7219af38c7439b3acc6cd954a83f42c"
    },
    {
      "path": "tests/imp-v6-fix-supersession.test.ts",
      "mode": "100644",
      "bytes": 5622,
      "sha256": "a62963c61c52a2b6dc32b455a2c143b07cd0a1cf965de247e33a66f731983d15",
      "gitBlob": "f3daeb9dfded4522ca92c10e45a745123926e595"
    },
    {
      "path": "tests/import-close-refresh.test.ts",
      "mode": "100644",
      "bytes": 13323,
      "sha256": "7bb61615ff7fd1fb8ca1503b1916f803d3017cae8b0baf1989156e37260568d5",
      "gitBlob": "b917f0a832dc3f05a5e6e0daa8ee702f96cd5d58"
    },
    {
      "path": "tests/import-flow-header.test.ts",
      "mode": "100644",
      "bytes": 3713,
      "sha256": "5d4875f5924061b119fab3195429a31c649ce3b2e783482d74576f0e419f90b5",
      "gitBlob": "4fc1c6bf3ef7fe97f6e9f24a15e3dcc3126b3909"
    },
    {
      "path": "tests/import-flow-review-actions.test.ts",
      "mode": "100644",
      "bytes": 31249,
      "sha256": "5297d73f8126c6f4923f2d37b839c7293ecc80262572110580c2ece84d73f96f",
      "gitBlob": "48a904ff64a63aa57cefb72ec49910d1ee6aa2ae"
    },
    {
      "path": "tests/import-flow-simple-matcher.test.ts",
      "mode": "100644",
      "bytes": 11580,
      "sha256": "075e35c996c9343ecd52bc4c4dfb81f02dce001aaff361d8ccc14d21de82dc08",
      "gitBlob": "245390b9f9782f688a74842777ce8e2a7fa00ea0"
    },
    {
      "path": "tests/import-flow-wiring.test.ts",
      "mode": "100644",
      "bytes": 13937,
      "sha256": "e3228f47218b1c4b0d6ea9aae1d5a3c0be03b74da39304c37326de5a1b2f43b0",
      "gitBlob": "88eaf4aaa6d99c273edfb8bd8a62e9ab98a2147a"
    },
    {
      "path": "tests/import-futures-contracts.test.ts",
      "mode": "100644",
      "bytes": 6362,
      "sha256": "9df14a5fe50987426f72109977a3a3e6dd28de50d26aaae2896ec69170ac9959",
      "gitBlob": "0f7fd61a1a1339b4769c38e29a8007ae64717e21"
    },
    {
      "path": "tests/import-learning-deletion.test.ts",
      "mode": "100644",
      "bytes": 10882,
      "sha256": "375914aa3ff50e1ac39047b6ce4f558becd9fde9d877e14cbbe5ac8ffd9ff177",
      "gitBlob": "3286b41bbc857350373c1aced350769d948e5910"
    },
    {
      "path": "tests/import-learning-persistence.test.ts",
      "mode": "100644",
      "bytes": 13727,
      "sha256": "ca20378076ba4471afbdc6088e2c910ff88c46afa145cc62d7fe0db730416359",
      "gitBlob": "47486b8ffaaa0d077b7e4e5c3aee6a9da8b7ef2f"
    },
    {
      "path": "tests/import-learning-privacy.test.ts",
      "mode": "100644",
      "bytes": 7920,
      "sha256": "7c4bcb4c1db2c0f0a561b3bc19cc24f0f5a6661acb399311ec9d120e6ae6441a",
      "gitBlob": "a7e110ae6b30f4c408a4efd8d742c53ccb356331"
    },
    {
      "path": "tests/import-phase-3-legacy-bridge-successor.test.ts",
      "mode": "100644",
      "bytes": 8338,
      "sha256": "b6d62c3ad161d684c4c913c39d00a2d64eeec17aadac7ada0658d0698f981cc0",
      "gitBlob": "f49ad64a889b75c5eda9705f191875079dcccafa"
    },
    {
      "path": "tests/import-phase-6-presets-successor.test.ts",
      "mode": "100644",
      "bytes": 1894,
      "sha256": "823c1673b9906c16769b26ed6f95324622ed66586b0718706de2939f62ae52c3",
      "gitBlob": "e2c41f0fc3d834c3bd5c2d90b05d5b82d9818cd7"
    },
    {
      "path": "tests/import-platform.test.ts",
      "mode": "100644",
      "bytes": 6179,
      "sha256": "a3b068adc28f33468df318ff4497ab623d7a6165f8d6ec0bbe2d36a6ecafa8f9",
      "gitBlob": "6bed6dc4628077796e68265c95541754ac7db4d1"
    },
    {
      "path": "tests/import-review-batch.test.ts",
      "mode": "100644",
      "bytes": 15959,
      "sha256": "ee91ae3bfae48b78c67db1491345661822fbea97907d27b81d9c5b54f3d29a77",
      "gitBlob": "0cdff69e44e0c004d807d44df31acb675e92458d"
    },
    {
      "path": "tests/import-shared-layout.test.ts",
      "mode": "100644",
      "bytes": 9050,
      "sha256": "556e6e72c70bcd8308de0d369cf86c8cbc2a47e848d9bbabcea0a29e64b97ade",
      "gitBlob": "30c5dcd8685486579b90ba877b9d3192e18d7b3c"
    },
    {
      "path": "tests/import-tradovate-demo-trade.test.ts",
      "mode": "100644",
      "bytes": 3007,
      "sha256": "fc89ad8e88286d7bb67537cf6539c190f3e8285d5ca8fdcd1808fad09117c902",
      "gitBlob": "a62c7b5f995493d4406958b9ee0dd170f887bc3d"
    },
    {
      "path": "tests/import-tradovate-integration.test.ts",
      "mode": "100644",
      "bytes": 12722,
      "sha256": "ace9d931c11070937a68c1c690d2c660423e56aaf7b10b6973f42e43d2061ade",
      "gitBlob": "95c4347583035315c8b78a596fec56e0549138d8"
    },
    {
      "path": "tests/mobile-glitch-001.test.ts",
      "mode": "100644",
      "bytes": 6591,
      "sha256": "2fcdc3ef2c595fd84a346b2b44ee03e50d8dde7cf82e4eb62361bcafba208919",
      "gitBlob": "fc9caad613c7aa44c9d27e78c31219cdbd90f21a"
    },
    {
      "path": "tests/route-freshness.test.ts",
      "mode": "100644",
      "bytes": 13516,
      "sha256": "91d1dc2ef07be4a3afaaec42b063321a551abc436896f9921b7cc1e7807e9b0b",
      "gitBlob": "d57b3e18137a4a272fcc05c041fb7b5465adea4d"
    },
    {
      "path": "tests/same-device-saves.test.ts",
      "mode": "100644",
      "bytes": 40519,
      "sha256": "d68e55c0c0c7e14f62979fb1ac87ab8c01b120b394c6ded966dbeac6024640df",
      "gitBlob": "e875dca20e80d137e0b08e4170e06a7a212300b8"
    },
    {
      "path": "tests/saved-view.test.ts",
      "mode": "100644",
      "bytes": 6837,
      "sha256": "d8553e31c22015cb429d3e35acd8021e523800b730626fe70e1bb46c47246f64",
      "gitBlob": "5b279ba601bc9737c7850b528cd47e813dba401e"
    },
    {
      "path": "tests/scan-02-account-deletion.test.ts",
      "mode": "100644",
      "bytes": 40686,
      "sha256": "8e30bca58328277dc1bb966646f9aa71161fbef7e48b310c03a9c0b98347a6c0",
      "gitBlob": "db689ff4812fd461a90470774d62f7a313f443e6"
    },
    {
      "path": "tests/scan-02-checkout-expiry.test.ts",
      "mode": "100644",
      "bytes": 5274,
      "sha256": "d2e1222e80a444e873a12ce8c6650d11832f1a5e6161620ca489ef8adb633d20",
      "gitBlob": "4009950c780a86184fbebea6d076c33f166c4686"
    },
    {
      "path": "tests/scan-03-security-headers.test.ts",
      "mode": "100644",
      "bytes": 1077,
      "sha256": "0f834538404a1a644f749665c3e29b1691d83fc9bab3b32de7b33d22a96eba44",
      "gitBlob": "dfebfb8086e682c67350e1fe8bf8e5812f787b70"
    },
    {
      "path": "tests/scan-04-checkout-once.test.ts",
      "mode": "100644",
      "bytes": 19905,
      "sha256": "6af631a2fbb312d1e462a7ad3aef43de136f5b668fcaf8b1a34e6b6e1af35453",
      "gitBlob": "eaafb9c83b1e53c7b4bb7cb123187e2f9ae3b3e6"
    },
    {
      "path": "tests/session-dedupe.test.ts",
      "mode": "100644",
      "bytes": 13758,
      "sha256": "1c79961346b1b269baf95dddd24ad3e2fed5ac7c67cf90275a7bb71f715ea3c9",
      "gitBlob": "2c4a311be657168ef93a7fc7979946114ee898c0"
    },
    {
      "path": "tests/support-access.test.ts",
      "mode": "100644",
      "bytes": 4552,
      "sha256": "cdcf7d3e361556d28e54fb94a293f2e1cbec570758232fb4a3bea702bff9737c",
      "gitBlob": "ca83477c8641f027e54ed1caaad17a49ed7a61aa"
    },
    {
      "path": "tests/support-admin.test.ts",
      "mode": "100644",
      "bytes": 9709,
      "sha256": "a93eabc8da17112e817dccaf7c479561c7ed4886420864e2c253bb8641e8c7bb",
      "gitBlob": "b232e2873cc1ad0dda4cbed74005b90ec38c8622"
    },
    {
      "path": "tests/support-deadlines.test.ts",
      "mode": "100644",
      "bytes": 3988,
      "sha256": "beb214ad4a8dcd804eff2d38737b28e291c976778c1262b1321b0d48f5e030d0",
      "gitBlob": "e0d63361d89a1cd6b8dd23fbd67bcc2aabe03a91"
    },
    {
      "path": "tests/support-deletion.test.ts",
      "mode": "100644",
      "bytes": 14877,
      "sha256": "1f0c399693e8543593b7be61133b5a20a89b2cb6b3f21e1adac2a535090bcb7b",
      "gitBlob": "64e2990f91cb7fa793f9daa494eceb6e4621bb08"
    },
    {
      "path": "tests/support-held-notes.test.ts",
      "mode": "100644",
      "bytes": 5824,
      "sha256": "a6e7325752363b1511644a639cb090dbc8ae7c1373356d489d3bc0dea5f39aae",
      "gitBlob": "114180f8f9991c85557fa4180cba23a114179fee"
    },
    {
      "path": "tests/support-hold-failures.test.ts",
      "mode": "100644",
      "bytes": 15698,
      "sha256": "f290e3ab7b7a1f5d8a47b68c64086101a9cac8c2456772190d83520ded653765",
      "gitBlob": "eb7285665590beee64c12891ad03bf153893a400"
    },
    {
      "path": "tests/support-hold-unavailable.test.ts",
      "mode": "100644",
      "bytes": 11250,
      "sha256": "32f0068a6b5d73029208bd7a4c207956f0913e237ab298c72e6ad60908d77284",
      "gitBlob": "a97f40c992179e756bf72ab6965ce654eaa584f8"
    },
    {
      "path": "tests/support-holds.test.ts",
      "mode": "100644",
      "bytes": 18872,
      "sha256": "1931016fbea1cea3dccd12662b077303545806969f3d3360c2953aa059058ba4",
      "gitBlob": "3a8a2b821bc46a40927a9eb0c12e263cb3db6412"
    },
    {
      "path": "tests/support-issue-cap.test.ts",
      "mode": "100644",
      "bytes": 11397,
      "sha256": "75dd418215ad0b2e7bf988c4ad0af106eec3095a367d903879fab3dfec4c0754",
      "gitBlob": "64446722837891a1d60f8fe402d0585dff468a72"
    },
    {
      "path": "tests/support-issue-fields.test.ts",
      "mode": "100644",
      "bytes": 8066,
      "sha256": "add09bd5926dc0cb1d2967437cb61da80d742e70e7f4b1b376710308defb4079",
      "gitBlob": "616a1ca43c5b7a8af0111126cf0e25f33d3ba0f0"
    },
    {
      "path": "tests/support-kb.test.ts",
      "mode": "100644",
      "bytes": 18129,
      "sha256": "4698a80f0c0f06c2e5374fd6a445cc752f55c63ce11e09d49569e63d3d5fdaf1",
      "gitBlob": "6d786e6e43dd3ece54ce519793e96fb3440e3318"
    },
    {
      "path": "tests/support-labels.test.ts",
      "mode": "100644",
      "bytes": 2648,
      "sha256": "cf43428d11bb0f3483f0314627deca2e76cdb388fdf9a18bb6afefa58cbf629d",
      "gitBlob": "06ccedb4d3c7b79aee819892af8d4a2c8d9d714c"
    },
    {
      "path": "tests/support-legal-pages.test.ts",
      "mode": "100644",
      "bytes": 6075,
      "sha256": "d411f7d7f83add27cf5eb5254406ee5a3980d4bae7844cfe02324e6d13ee9791",
      "gitBlob": "b68722db7398bf1b12bc3872c692374b4f845194"
    },
    {
      "path": "tests/support-lifecycle.test.ts",
      "mode": "100644",
      "bytes": 9779,
      "sha256": "04289729a49eb9971cf5904a6c278239d2c0a15bb853c15c3ede885adaea9845",
      "gitBlob": "57f1e85697a998ba3563639af82920c9de39c309"
    },
    {
      "path": "tests/support-limit.test.ts",
      "mode": "100644",
      "bytes": 4849,
      "sha256": "001508fa9cf00603af4d7fe9a9363e792f54e193f39db8bdd10db263007ae4c9",
      "gitBlob": "2cfd24243ff4d8575d4387fdefbd8f0b97a6f256"
    },
    {
      "path": "tests/support-message-links.test.ts",
      "mode": "100644",
      "bytes": 4610,
      "sha256": "35d4b55df0d476fd8934dec976f0672f6a782c9685a221220b29fcc0d74a0b06",
      "gitBlob": "13ca6f07fc28fdb9c5edb4485b8085b24f410ac2"
    },
    {
      "path": "tests/support-popup-recovery.test.ts",
      "mode": "100644",
      "bytes": 10594,
      "sha256": "bf4a08585777cb0c2295459dce8e90716e306035c90c212ad8db3cc18cd94a82",
      "gitBlob": "2948ae701dfeb177095b8b3b349a29803e319f06"
    },
    {
      "path": "tests/support-popup-request-id.test.ts",
      "mode": "100644",
      "bytes": 7064,
      "sha256": "122a8af548ce2a47c578a4a76cbd733181842d24a49e00808faeafca5413b845",
      "gitBlob": "0bbee9415073322718b34856faf12be9ca15dad5"
    },
    {
      "path": "tests/support-popup.test.ts",
      "mode": "100644",
      "bytes": 5594,
      "sha256": "1ee75ceaabaf2178be49d922d863dc63c5401ace967e0918672452ab7cdee4aa",
      "gitBlob": "a858884b53e7228cabac9b225c41795846b60dd3"
    },
    {
      "path": "tests/support-privacy-urgent.test.ts",
      "mode": "100644",
      "bytes": 4131,
      "sha256": "614d0ffcd21161945e4576d8b502542a1a5eea9d3bdbd943f6b7bd5dc04e450f",
      "gitBlob": "26128b7ef95ce53ad0f127c23713063e70453f1d"
    },
    {
      "path": "tests/support-provider.test.ts",
      "mode": "100644",
      "bytes": 15530,
      "sha256": "b34b7e252d2c5ba02c2a0986be2ea73ac361cfed2339dac9fae54323480555af",
      "gitBlob": "89233a12e5cab7c589e52b4b14d8e1b8d2b7c1f3"
    },
    {
      "path": "tests/support-queue-pagination.test.ts",
      "mode": "100644",
      "bytes": 29997,
      "sha256": "1b4a5e1505e46eae57db8309629c54cf5a933ee2bb6508fa34c22f16a7b8be2a",
      "gitBlob": "3979da39e9b7f907827e4546f8ee61f42fc7f90c"
    },
    {
      "path": "tests/support-request-id.test.ts",
      "mode": "100644",
      "bytes": 17755,
      "sha256": "a17600bf8653e5dc6c709bee7f15c707f4e3d30f1c3917c4329911b9631a8b77",
      "gitBlob": "b9ddf6d381cd5bffcb262b0b2994007e7334a0ce"
    },
    {
      "path": "tests/support-rules.test.ts",
      "mode": "100644",
      "bytes": 6952,
      "sha256": "8335c0b4b8c754606ad89cd09c066807e8d9b070cc323499a622b0c5cbcd876c",
      "gitBlob": "9db3cc332fc80ed591fd4bca71ec38ffa9afcdb7"
    },
    {
      "path": "tests/support-screens.test.ts",
      "mode": "100644",
      "bytes": 5486,
      "sha256": "212b56c8bda91dd145b8319fbf9b8a8d4c212c7617b770c93b2c7679729fa6e7",
      "gitBlob": "716934b61a95b2c2da9b3ee8e6b634dd9b557d7e"
    },
    {
      "path": "tests/support-selector.test.ts",
      "mode": "100644",
      "bytes": 6024,
      "sha256": "0764fe25fb6097803c6bf947121d071a1ee777c88984edc80b5f591dee67fe11",
      "gitBlob": "a3d3d3499a14fbd60c0581a8e079861a7075e61a"
    },
    {
      "path": "tests/support-separation.test.ts",
      "mode": "100644",
      "bytes": 7694,
      "sha256": "55a5b65b0b420546da64d93401248a1fe948494d91ac19d9365df787d9e53379",
      "gitBlob": "f3e9c8478d98cb8d783438b4b25fbead8a2a5a41"
    },
    {
      "path": "tests/support-service.test.ts",
      "mode": "100644",
      "bytes": 24851,
      "sha256": "fbb46f40c79d9347b97cf2311c90e3b3379f0966e23474e24ca55dac764d5dcd",
      "gitBlob": "4fdf91f0a03e19fd66b24bee529c4d5b3b2e55d7"
    },
    {
      "path": "tests/trade-fills-cost-label.test.ts",
      "mode": "100644",
      "bytes": 2608,
      "sha256": "8c7c874509fb846cbeb3101752ef81fdb76c4cf616bfed9beb4893a9759701f1",
      "gitBlob": "f4639bece2672b567181610c9d0f8ef135327531"
    }
  ],
  "artifacts": [
    {
      "path": ".agent/import-integration-successor/diffs/01975d2a95e0ca937b133b54ba09e43437095848522f5e1c9872a376c161f3d1.json",
      "mode": "100644",
      "bytes": 678,
      "sha256": "01975d2a95e0ca937b133b54ba09e43437095848522f5e1c9872a376c161f3d1",
      "gitBlob": "6f560d7ef60e5862741e26abd5c358b847404c2b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/022b2433401cfd7e26646822187b4f042b387eb6ac29d816c38a1a669be01a51.json",
      "mode": "100644",
      "bytes": 5864,
      "sha256": "022b2433401cfd7e26646822187b4f042b387eb6ac29d816c38a1a669be01a51",
      "gitBlob": "9fd82e2cd7b007ad80beb3a723f94c3958427999"
    },
    {
      "path": ".agent/import-integration-successor/diffs/02524162015a12e30ff86e422a324db9701826f28e24c442efe1e3b2d95b82cb.json",
      "mode": "100644",
      "bytes": 9438,
      "sha256": "02524162015a12e30ff86e422a324db9701826f28e24c442efe1e3b2d95b82cb",
      "gitBlob": "396b4d57958f6bc134b0e77a584055c402fea3f6"
    },
    {
      "path": ".agent/import-integration-successor/diffs/038cdf4b7fe5f28cf8d0570b059feb485060553510ed4f9868ca248a8a262c4f.json",
      "mode": "100644",
      "bytes": 1265,
      "sha256": "038cdf4b7fe5f28cf8d0570b059feb485060553510ed4f9868ca248a8a262c4f",
      "gitBlob": "4917489a2aed34a33344b5fbd0d60f3e9bf67dac"
    },
    {
      "path": ".agent/import-integration-successor/diffs/038e07907e3be8af5ec37ec10ef7acb56f1055ad1b02cc50071d1b1fbeda27b3.json",
      "mode": "100644",
      "bytes": 11755,
      "sha256": "038e07907e3be8af5ec37ec10ef7acb56f1055ad1b02cc50071d1b1fbeda27b3",
      "gitBlob": "bb991e3779c7b458975a1c2566430836d179e877"
    },
    {
      "path": ".agent/import-integration-successor/diffs/041420882d6ba5efb7dd28da60037e735c7e7c8b5281fbf4b834d74d707bc407.json",
      "mode": "100644",
      "bytes": 23594,
      "sha256": "041420882d6ba5efb7dd28da60037e735c7e7c8b5281fbf4b834d74d707bc407",
      "gitBlob": "21648ef1b25e6bb09732ff469d985a0b117cff48"
    },
    {
      "path": ".agent/import-integration-successor/diffs/07483fcb0fdc20a775302ee00bedb25373603f699b1bf88872408634287ad505.json",
      "mode": "100644",
      "bytes": 94898,
      "sha256": "07483fcb0fdc20a775302ee00bedb25373603f699b1bf88872408634287ad505",
      "gitBlob": "31460329bf578b5bf5f5571d8146a649d7727f8a"
    },
    {
      "path": ".agent/import-integration-successor/diffs/0755eaa736c9729ddaa2a7c436cc9ed664ed0d8252d5a9f0d3c64855b39e31ba.json",
      "mode": "100644",
      "bytes": 123,
      "sha256": "0755eaa736c9729ddaa2a7c436cc9ed664ed0d8252d5a9f0d3c64855b39e31ba",
      "gitBlob": "6dbb088d9bee6ec4cdc0c8ad7702984733394e9d"
    },
    {
      "path": ".agent/import-integration-successor/diffs/0bc60c2aa9138f25dbc66a4257000c70c4cab60cc2ef4545b028a9c84118a7f6.json",
      "mode": "100644",
      "bytes": 9657,
      "sha256": "0bc60c2aa9138f25dbc66a4257000c70c4cab60cc2ef4545b028a9c84118a7f6",
      "gitBlob": "05b43226ec3ea0db8a5dc3a2652c3475a167d753"
    },
    {
      "path": ".agent/import-integration-successor/diffs/0d957702f4ff0a03b1cc96e5c4e500eaf509ebcfded50a12ffb4a04bcea1261f.json",
      "mode": "100644",
      "bytes": 2990,
      "sha256": "0d957702f4ff0a03b1cc96e5c4e500eaf509ebcfded50a12ffb4a04bcea1261f",
      "gitBlob": "1c34fc07ee6de9beb1f35eaf7ec220fe5b8c8d7b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/0e1e6d2f9881fd2d466f0666f346919f93cd4bc7d89382d0d3ce44484807cb3c.json",
      "mode": "100644",
      "bytes": 278,
      "sha256": "0e1e6d2f9881fd2d466f0666f346919f93cd4bc7d89382d0d3ce44484807cb3c",
      "gitBlob": "9439b134db4c1f9789e9af6890ec6d72945f0cb4"
    },
    {
      "path": ".agent/import-integration-successor/diffs/0ebd75b2f84e95049125ce1cda2ad52ce27edb6e23166a61c6bb49a8200e4387.json",
      "mode": "100644",
      "bytes": 33546,
      "sha256": "0ebd75b2f84e95049125ce1cda2ad52ce27edb6e23166a61c6bb49a8200e4387",
      "gitBlob": "cb68ea54b49ab797da1535cca148239ffd6f93da"
    },
    {
      "path": ".agent/import-integration-successor/diffs/0ec97328f8c58424fdd5858e4b98bd1c8bf95687de8de061b6ccd2f842b418d1.json",
      "mode": "100644",
      "bytes": 94930,
      "sha256": "0ec97328f8c58424fdd5858e4b98bd1c8bf95687de8de061b6ccd2f842b418d1",
      "gitBlob": "5445f043f8088d0b71eb78f8d54dd6f853304919"
    },
    {
      "path": ".agent/import-integration-successor/diffs/0f5af22cb93e821991a81b7c8068ccf0f8a62fa67bf9d47ffe077238f90e3717.json",
      "mode": "100644",
      "bytes": 656,
      "sha256": "0f5af22cb93e821991a81b7c8068ccf0f8a62fa67bf9d47ffe077238f90e3717",
      "gitBlob": "bb243191018ebf5e037497ad3b7e189c5dc1514f"
    },
    {
      "path": ".agent/import-integration-successor/diffs/12fe79ec260ed7951a26202c37be323ff2edf26be30686970527c6ce67e11e31.json",
      "mode": "100644",
      "bytes": 712271,
      "sha256": "12fe79ec260ed7951a26202c37be323ff2edf26be30686970527c6ce67e11e31",
      "gitBlob": "0968b0647992eacb1e10ec6fd904b120679d9f26"
    },
    {
      "path": ".agent/import-integration-successor/diffs/136bfd697663a2795dbf5e3344c6f2f630b4ae17a45be1c27ac94777c0fe2501.json",
      "mode": "100644",
      "bytes": 33590,
      "sha256": "136bfd697663a2795dbf5e3344c6f2f630b4ae17a45be1c27ac94777c0fe2501",
      "gitBlob": "d33fe436bf2e67e58f527f5df33750058582d25c"
    },
    {
      "path": ".agent/import-integration-successor/diffs/14b278314095b971a24474efb40b95a86337b8d24ac282b4ac7c6560d93a8305.json",
      "mode": "100644",
      "bytes": 1353,
      "sha256": "14b278314095b971a24474efb40b95a86337b8d24ac282b4ac7c6560d93a8305",
      "gitBlob": "55634479d2f0c7ca63009f7ff59628fc6892a603"
    },
    {
      "path": ".agent/import-integration-successor/diffs/15937013a4c6d9e88bddae6f8e713351a76e078b15e4f3fb2453b32acf3082a3.json",
      "mode": "100644",
      "bytes": 9433,
      "sha256": "15937013a4c6d9e88bddae6f8e713351a76e078b15e4f3fb2453b32acf3082a3",
      "gitBlob": "3f691409ec69098fd60fb4f67e684c5cb2a53b62"
    },
    {
      "path": ".agent/import-integration-successor/diffs/171a4836e74996e63b5ebb92ab7461b0964f1ce10c4fdea8c500fd6bd3be318b.json",
      "mode": "100644",
      "bytes": 1265,
      "sha256": "171a4836e74996e63b5ebb92ab7461b0964f1ce10c4fdea8c500fd6bd3be318b",
      "gitBlob": "12cae14b905bed6fdb59c65db0be0aa7c3408e27"
    },
    {
      "path": ".agent/import-integration-successor/diffs/176f9a9ce578fcb14ab28553d28f2ea26aa26ab0a84bb32b2bccec1664ff0034.json",
      "mode": "100644",
      "bytes": 51392,
      "sha256": "176f9a9ce578fcb14ab28553d28f2ea26aa26ab0a84bb32b2bccec1664ff0034",
      "gitBlob": "b48fc5c5ea55334fb532ff70eb63ca8e1cc724f9"
    },
    {
      "path": ".agent/import-integration-successor/diffs/177c941a2d4d145c6e9aaea4d32f03622beb76cb307fa6def9a46de2816e3b41.json",
      "mode": "100644",
      "bytes": 1305,
      "sha256": "177c941a2d4d145c6e9aaea4d32f03622beb76cb307fa6def9a46de2816e3b41",
      "gitBlob": "c66e7e4be1eb141340d7134f02b141da2cf3ccb5"
    },
    {
      "path": ".agent/import-integration-successor/diffs/194c33f30ec082df834a7d49a74d440350eb08c05f907e75d6b9154cc16392bd.json",
      "mode": "100644",
      "bytes": 122,
      "sha256": "194c33f30ec082df834a7d49a74d440350eb08c05f907e75d6b9154cc16392bd",
      "gitBlob": "6a94bd53413c75555cb6c8266efdc7215dabfd7e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/19a2d3a89deaebf61415e005ab946e8df911aa018674a2d75aa7e32b961d0f53.json",
      "mode": "100644",
      "bytes": 1281,
      "sha256": "19a2d3a89deaebf61415e005ab946e8df911aa018674a2d75aa7e32b961d0f53",
      "gitBlob": "320e8a7a97213be7797f1ce3fe513e531af6a94a"
    },
    {
      "path": ".agent/import-integration-successor/diffs/1a5c6eca7072447c36f28be043e53772bf3787df7cfaeeb565c58676025853e5.json",
      "mode": "100644",
      "bytes": 1055,
      "sha256": "1a5c6eca7072447c36f28be043e53772bf3787df7cfaeeb565c58676025853e5",
      "gitBlob": "bcf427a890a6a492731ee2edc734b3ed3475909d"
    },
    {
      "path": ".agent/import-integration-successor/diffs/1a8f83bc163b3b1d4cd68de37eaa6a8c4e774b6e35bf356b60568b6bbdc89b89.json",
      "mode": "100644",
      "bytes": 7242,
      "sha256": "1a8f83bc163b3b1d4cd68de37eaa6a8c4e774b6e35bf356b60568b6bbdc89b89",
      "gitBlob": "de4c95fa29a54a5ed5258556be6574f7a1894bd3"
    },
    {
      "path": ".agent/import-integration-successor/diffs/1d5472b7767dda1c83c50fe48e8359398b037f7ae0241d07f34cee6dbd0f5af3.json",
      "mode": "100644",
      "bytes": 159,
      "sha256": "1d5472b7767dda1c83c50fe48e8359398b037f7ae0241d07f34cee6dbd0f5af3",
      "gitBlob": "f0554eb652cbac7af0bee3d948d808bdf56916bb"
    },
    {
      "path": ".agent/import-integration-successor/diffs/1f252e725d84770f05b823b966fc6d1d69ae52fce92180d1d41574e9f46a6cd4.json",
      "mode": "100644",
      "bytes": 4737,
      "sha256": "1f252e725d84770f05b823b966fc6d1d69ae52fce92180d1d41574e9f46a6cd4",
      "gitBlob": "ef36936de5dbd3bb6eb343b2dd5794b6218467d5"
    },
    {
      "path": ".agent/import-integration-successor/diffs/23944a7df6fbd7aa6618e2201b5a0f52513f2d905251b76936a05bcc68932408.json",
      "mode": "100644",
      "bytes": 25512,
      "sha256": "23944a7df6fbd7aa6618e2201b5a0f52513f2d905251b76936a05bcc68932408",
      "gitBlob": "8a2b99214e8f2b29f45f84b7463a0168e9243c58"
    },
    {
      "path": ".agent/import-integration-successor/diffs/2401c10ef0ca1fec1e34703bb338dbe41e8f0cf8e01884a8fbff2887807af688.json",
      "mode": "100644",
      "bytes": 430,
      "sha256": "2401c10ef0ca1fec1e34703bb338dbe41e8f0cf8e01884a8fbff2887807af688",
      "gitBlob": "017dc49e6404ef1b2ed9d6d1afa9840600714bd0"
    },
    {
      "path": ".agent/import-integration-successor/diffs/25eb7361f5805135d1d5386d440e4fc2157555478d41e9ff048a7d95de3408dc.json",
      "mode": "100644",
      "bytes": 12998,
      "sha256": "25eb7361f5805135d1d5386d440e4fc2157555478d41e9ff048a7d95de3408dc",
      "gitBlob": "9bafc543177f6f0187ce331f32470e6f8614526f"
    },
    {
      "path": ".agent/import-integration-successor/diffs/2647bc28f79b1ee02c848545544c3f98a378ccc402e2812eabfff3f3d7cb73a7.json",
      "mode": "100644",
      "bytes": 17894,
      "sha256": "2647bc28f79b1ee02c848545544c3f98a378ccc402e2812eabfff3f3d7cb73a7",
      "gitBlob": "af97e4fffd0c127439e3786d6676f62abdc738aa"
    },
    {
      "path": ".agent/import-integration-successor/diffs/284fd97fc98a47cdd8f34f2153b4c3e8759b68ecf47ed725ef4e7f9ba4d3d275.json",
      "mode": "100644",
      "bytes": 45655,
      "sha256": "284fd97fc98a47cdd8f34f2153b4c3e8759b68ecf47ed725ef4e7f9ba4d3d275",
      "gitBlob": "9fe2e7053f07123709ae6ef519f24e9bc918f080"
    },
    {
      "path": ".agent/import-integration-successor/diffs/2a4babfcad04f3d00c6a16c144518b015754ef42c2483d501bd6913129999400.json",
      "mode": "100644",
      "bytes": 111,
      "sha256": "2a4babfcad04f3d00c6a16c144518b015754ef42c2483d501bd6913129999400",
      "gitBlob": "8f5fec7d3f57908a603675a17dd1decf4d019da0"
    },
    {
      "path": ".agent/import-integration-successor/diffs/2af9631d9f685c5d6f79740daa66cc2f5a444b2daf2c11a8a614f143e71e95bd.json",
      "mode": "100644",
      "bytes": 7574,
      "sha256": "2af9631d9f685c5d6f79740daa66cc2f5a444b2daf2c11a8a614f143e71e95bd",
      "gitBlob": "c863274d4284dc5e9de2b17232a66489786b1d95"
    },
    {
      "path": ".agent/import-integration-successor/diffs/2b16cef6b6e51a9836422d850027a298c6d0dfdf15e40f89ebd517fe515ccb08.json",
      "mode": "100644",
      "bytes": 14631,
      "sha256": "2b16cef6b6e51a9836422d850027a298c6d0dfdf15e40f89ebd517fe515ccb08",
      "gitBlob": "9b347e38073946a7622ed5de2e14b61e0551660b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/2bce432c737aebdf03d095f6269fec53b735fc7c814360b9b45791b687dc1f31.json",
      "mode": "100644",
      "bytes": 1295,
      "sha256": "2bce432c737aebdf03d095f6269fec53b735fc7c814360b9b45791b687dc1f31",
      "gitBlob": "8de08d0b489b88cee806aeea7202b88bc176889d"
    },
    {
      "path": ".agent/import-integration-successor/diffs/2c827720fd2d35b6322ac28213c5399436514d4796ff9c8f159094ce28d23f40.json",
      "mode": "100644",
      "bytes": 456,
      "sha256": "2c827720fd2d35b6322ac28213c5399436514d4796ff9c8f159094ce28d23f40",
      "gitBlob": "bf7e09d2e314521a431b887c4488f7ff7c8d2973"
    },
    {
      "path": ".agent/import-integration-successor/diffs/30c71a4b0b07478b0d61e34259a60493aa3f3d65fb96fb2d7a273ac183f14731.json",
      "mode": "100644",
      "bytes": 991,
      "sha256": "30c71a4b0b07478b0d61e34259a60493aa3f3d65fb96fb2d7a273ac183f14731",
      "gitBlob": "6c01331a30020576fcf08413350baaa905dc3782"
    },
    {
      "path": ".agent/import-integration-successor/diffs/312ae49955da97e9c72b360bcf8e978227008eaf20fae13fecc8344b13a5d825.json",
      "mode": "100644",
      "bytes": 367,
      "sha256": "312ae49955da97e9c72b360bcf8e978227008eaf20fae13fecc8344b13a5d825",
      "gitBlob": "a1d2fa58de9e26450b32ea18745ba132999de8c1"
    },
    {
      "path": ".agent/import-integration-successor/diffs/313279a13fe75cc4d6e728f23e014ad0a13473822b0183428775a013d7b32ae5.json",
      "mode": "100644",
      "bytes": 11223,
      "sha256": "313279a13fe75cc4d6e728f23e014ad0a13473822b0183428775a013d7b32ae5",
      "gitBlob": "6c4725ec0d49f4177404e169d7b9926334562474"
    },
    {
      "path": ".agent/import-integration-successor/diffs/35517f95622889f3455281e4f418dd630a38671c6e78d53cd2af679758dca164.json",
      "mode": "100644",
      "bytes": 2375,
      "sha256": "35517f95622889f3455281e4f418dd630a38671c6e78d53cd2af679758dca164",
      "gitBlob": "299387d30b36ce28a6f7ecabb3e3823c6a6ed1ae"
    },
    {
      "path": ".agent/import-integration-successor/diffs/35f2e31bc2938c4f307646f4fe52f94c39fa77cec5083f3919ca679478b51327.json",
      "mode": "100644",
      "bytes": 15571,
      "sha256": "35f2e31bc2938c4f307646f4fe52f94c39fa77cec5083f3919ca679478b51327",
      "gitBlob": "198c5978c06baa3981f39c4f7cfea4bfbfab9b26"
    },
    {
      "path": ".agent/import-integration-successor/diffs/360bca698c29b940307eb417fdd9d3e55317fdc75da0d983665a06d6623b43f7.json",
      "mode": "100644",
      "bytes": 52532,
      "sha256": "360bca698c29b940307eb417fdd9d3e55317fdc75da0d983665a06d6623b43f7",
      "gitBlob": "ce5ce31e9877e4b4b2990cc2f8be13952522a63b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/37343a6eb1451d49dbb4087d1706131719533b602c070156fd20944148212403.json",
      "mode": "100644",
      "bytes": 36526,
      "sha256": "37343a6eb1451d49dbb4087d1706131719533b602c070156fd20944148212403",
      "gitBlob": "07b2c6688bfc6d44f2f727cb901a57f9758f4209"
    },
    {
      "path": ".agent/import-integration-successor/diffs/387e8f8b070d78deca98019cf3b81699d50c99157ad2e178f9f982ddbbbea20b.json",
      "mode": "100644",
      "bytes": 31158,
      "sha256": "387e8f8b070d78deca98019cf3b81699d50c99157ad2e178f9f982ddbbbea20b",
      "gitBlob": "ec2b6d3e27134afce6948845e6eeb9fdbf737615"
    },
    {
      "path": ".agent/import-integration-successor/diffs/38a59a28466ccd6f0bba4e5d377085324622fb6e8f6cce8dbfd73c622c4c6984.json",
      "mode": "100644",
      "bytes": 112651,
      "sha256": "38a59a28466ccd6f0bba4e5d377085324622fb6e8f6cce8dbfd73c622c4c6984",
      "gitBlob": "bf58a868a73eb06350e189dc16910add46888171"
    },
    {
      "path": ".agent/import-integration-successor/diffs/38c1f074a1de74a04f1c1087509ba779ecdf0706984e67d4c0bb1a4bb3d56910.json",
      "mode": "100644",
      "bytes": 7458,
      "sha256": "38c1f074a1de74a04f1c1087509ba779ecdf0706984e67d4c0bb1a4bb3d56910",
      "gitBlob": "8a8bcecfc901e47f167fd35bd7bdad0dee3ddbb7"
    },
    {
      "path": ".agent/import-integration-successor/diffs/394bb790ec20bbf402d55e35a46e5bee186a4ed5176364b47e79e64e45bd2d6a.json",
      "mode": "100644",
      "bytes": 5045,
      "sha256": "394bb790ec20bbf402d55e35a46e5bee186a4ed5176364b47e79e64e45bd2d6a",
      "gitBlob": "8c265d9fbcec937a6117e6bd6b7b98d91807d37e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/3ba07fed27e3cc11946728500a4033ee75420467dd8d5f5ce94798046f8fb146.json",
      "mode": "100644",
      "bytes": 92986,
      "sha256": "3ba07fed27e3cc11946728500a4033ee75420467dd8d5f5ce94798046f8fb146",
      "gitBlob": "995d9380964cb70d8dd24adcd3f5ed5410667b87"
    },
    {
      "path": ".agent/import-integration-successor/diffs/3ced1e02fcd829c4444ac4d5137405dea34cdbd986e02766f7dfaaeecccc642c.json",
      "mode": "100644",
      "bytes": 8707,
      "sha256": "3ced1e02fcd829c4444ac4d5137405dea34cdbd986e02766f7dfaaeecccc642c",
      "gitBlob": "d56e72164ddb0dadde80ae06f9dfc171b9d36439"
    },
    {
      "path": ".agent/import-integration-successor/diffs/4070648142bffbf24a3c7156c0977e9aa03fbefed7551f183e9846db92cf291c.json",
      "mode": "100644",
      "bytes": 38669,
      "sha256": "4070648142bffbf24a3c7156c0977e9aa03fbefed7551f183e9846db92cf291c",
      "gitBlob": "92ed16d8f24c8973dfdb361954103ccae1d40403"
    },
    {
      "path": ".agent/import-integration-successor/diffs/40b1b716cab44f82688a4967c1de1d237a204d854f29c17894fc7dd973303e02.json",
      "mode": "100644",
      "bytes": 15652,
      "sha256": "40b1b716cab44f82688a4967c1de1d237a204d854f29c17894fc7dd973303e02",
      "gitBlob": "868f6d2229d7473358d4fe1297335da4822b092e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/42e7fafa1670c55d83284d010c5c87aab29523b19b35e67a7bf71dcd988a3246.json",
      "mode": "100644",
      "bytes": 5538,
      "sha256": "42e7fafa1670c55d83284d010c5c87aab29523b19b35e67a7bf71dcd988a3246",
      "gitBlob": "a9369b1afe0cf934de810a017d34638bdc5b93e5"
    },
    {
      "path": ".agent/import-integration-successor/diffs/43a9229d43421b8cddd00bc508269a4f9aa6b706949bfcf8add1125061e59a8c.json",
      "mode": "100644",
      "bytes": 2149,
      "sha256": "43a9229d43421b8cddd00bc508269a4f9aa6b706949bfcf8add1125061e59a8c",
      "gitBlob": "3bb11d9c346c988f1a3bc3e427802ac404d6002f"
    },
    {
      "path": ".agent/import-integration-successor/diffs/475a5cf25a766179f09c24e60a3bba700a85f28d740ab4dc61c720df98d0406f.json",
      "mode": "100644",
      "bytes": 57508,
      "sha256": "475a5cf25a766179f09c24e60a3bba700a85f28d740ab4dc61c720df98d0406f",
      "gitBlob": "3edc67d99dd5a922e9c153404594e255c352fe67"
    },
    {
      "path": ".agent/import-integration-successor/diffs/47d52c8be78ae656e27d00bde031ab6ae4cb6b62a1f262500f8491291007be31.json",
      "mode": "100644",
      "bytes": 102900,
      "sha256": "47d52c8be78ae656e27d00bde031ab6ae4cb6b62a1f262500f8491291007be31",
      "gitBlob": "3e9e7b557157a0b073d320b756c4b27efa1a7914"
    },
    {
      "path": ".agent/import-integration-successor/diffs/4ef43b4f49c55614b442a30eb392cc7ce556c274e72a031dee41d2d36ed40bf8.json",
      "mode": "100644",
      "bytes": 22738,
      "sha256": "4ef43b4f49c55614b442a30eb392cc7ce556c274e72a031dee41d2d36ed40bf8",
      "gitBlob": "8064ac5e57d55650b24498855b4b308150cc9e88"
    },
    {
      "path": ".agent/import-integration-successor/diffs/52b1305824e816ed98ec04581c0531658163ef4551e20b379a563d166fd2ea77.json",
      "mode": "100644",
      "bytes": 6314,
      "sha256": "52b1305824e816ed98ec04581c0531658163ef4551e20b379a563d166fd2ea77",
      "gitBlob": "f22472ae559cc735733935faca02b628bb4aee40"
    },
    {
      "path": ".agent/import-integration-successor/diffs/52d8a3c7da9b7327df2de040dfe68706d23c0afc34b8a20364b501051a20692c.json",
      "mode": "100644",
      "bytes": 15512,
      "sha256": "52d8a3c7da9b7327df2de040dfe68706d23c0afc34b8a20364b501051a20692c",
      "gitBlob": "a8918bba7c174ca0439982c877248275e3db9dfb"
    },
    {
      "path": ".agent/import-integration-successor/diffs/53621e6bd5e581f416cce0f066a1c5ed0fd14a11f0ca215dbbeab4fa7bdc3b23.json",
      "mode": "100644",
      "bytes": 15573,
      "sha256": "53621e6bd5e581f416cce0f066a1c5ed0fd14a11f0ca215dbbeab4fa7bdc3b23",
      "gitBlob": "87d724a998334cd9cc0f7d86a5ea635381aa2cc2"
    },
    {
      "path": ".agent/import-integration-successor/diffs/54cec19866d3cba8e5ec29214d57d378f32595bed5b4f359b6c3700fc069f892.json",
      "mode": "100644",
      "bytes": 115,
      "sha256": "54cec19866d3cba8e5ec29214d57d378f32595bed5b4f359b6c3700fc069f892",
      "gitBlob": "b982773ac1bb4586ec0f26f0d7874f46cc9d4d8b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/551680c13e3a2c9467988c132ab0a1ae100327654cc2a119892efada83e02ab8.json",
      "mode": "100644",
      "bytes": 4525,
      "sha256": "551680c13e3a2c9467988c132ab0a1ae100327654cc2a119892efada83e02ab8",
      "gitBlob": "ade378603e59453371030a4dfbc845b27de7e11d"
    },
    {
      "path": ".agent/import-integration-successor/diffs/563e74a63b375ff4b285076e21475e056f9168e984aa6b51b2c7d9b1d3e42669.json",
      "mode": "100644",
      "bytes": 6370,
      "sha256": "563e74a63b375ff4b285076e21475e056f9168e984aa6b51b2c7d9b1d3e42669",
      "gitBlob": "e8a62b53b266c01b8aa3c1fe4ec3c66d0050e7d5"
    },
    {
      "path": ".agent/import-integration-successor/diffs/56bd264e3f63797184f2e84224da001bf9c517f08222700896169157f2990223.json",
      "mode": "100644",
      "bytes": 7070,
      "sha256": "56bd264e3f63797184f2e84224da001bf9c517f08222700896169157f2990223",
      "gitBlob": "c040018126db249589eb967946d8c6949a5b6d04"
    },
    {
      "path": ".agent/import-integration-successor/diffs/5b36a6bbe66a924d35e5fcaaaac3705cdef98ffeec343644702a3b4e96105c94.json",
      "mode": "100644",
      "bytes": 7301,
      "sha256": "5b36a6bbe66a924d35e5fcaaaac3705cdef98ffeec343644702a3b4e96105c94",
      "gitBlob": "dec8b08deac44bc23f708f111ba46b2b991743da"
    },
    {
      "path": ".agent/import-integration-successor/diffs/5c1a65a8369f44dc366c0ae52fe7bce18e7e895866b382b91d1ed3d11d5dbe96.json",
      "mode": "100644",
      "bytes": 195,
      "sha256": "5c1a65a8369f44dc366c0ae52fe7bce18e7e895866b382b91d1ed3d11d5dbe96",
      "gitBlob": "cef8abfa98151f00bae95afa60290e860ba418f5"
    },
    {
      "path": ".agent/import-integration-successor/diffs/5c4ffeae94d6fa91ce070559b1d657374209834119011d23a8b485dbef67749c.json",
      "mode": "100644",
      "bytes": 26174,
      "sha256": "5c4ffeae94d6fa91ce070559b1d657374209834119011d23a8b485dbef67749c",
      "gitBlob": "449a329333f4474dfe4ba73e8f7f5ffc890d0934"
    },
    {
      "path": ".agent/import-integration-successor/diffs/5de97acb42396efcbceaefb9a1e3f3ff1b6e9de82dc8dda299af6b2e5c390fb1.json",
      "mode": "100644",
      "bytes": 13281,
      "sha256": "5de97acb42396efcbceaefb9a1e3f3ff1b6e9de82dc8dda299af6b2e5c390fb1",
      "gitBlob": "9996ca28df2509936bb5576caedb8f5b286be813"
    },
    {
      "path": ".agent/import-integration-successor/diffs/5f0b0525b75cee303659e3138786e57a2e737eae697df453af111c97df39f837.json",
      "mode": "100644",
      "bytes": 1753,
      "sha256": "5f0b0525b75cee303659e3138786e57a2e737eae697df453af111c97df39f837",
      "gitBlob": "10f49e44c376d4d8f48750797b1cd1a9edab865a"
    },
    {
      "path": ".agent/import-integration-successor/diffs/5f302bfcd359185f59e1a28e8c5b4786bbf408d4e24fae3c80d342fde5598eb1.json",
      "mode": "100644",
      "bytes": 1593,
      "sha256": "5f302bfcd359185f59e1a28e8c5b4786bbf408d4e24fae3c80d342fde5598eb1",
      "gitBlob": "748f914cc0c0116bc56b18a74ab3267129966c77"
    },
    {
      "path": ".agent/import-integration-successor/diffs/5f5f0cb6e74a62053b31623b28819db90abb4f266c798663aa3b1b3eac7e5652.json",
      "mode": "100644",
      "bytes": 125,
      "sha256": "5f5f0cb6e74a62053b31623b28819db90abb4f266c798663aa3b1b3eac7e5652",
      "gitBlob": "363c5f67b4705e251f2926a6c9fc59ed2370cc62"
    },
    {
      "path": ".agent/import-integration-successor/diffs/61f96f4912a8b12941f2b8abcea619e3fa5b1a644435ceb1d89cae502e5f06dd.json",
      "mode": "100644",
      "bytes": 86424,
      "sha256": "61f96f4912a8b12941f2b8abcea619e3fa5b1a644435ceb1d89cae502e5f06dd",
      "gitBlob": "332ede948f6746f0fcf201a3620c88cec13de1bf"
    },
    {
      "path": ".agent/import-integration-successor/diffs/622d2b2a0b951aff1befaa4af968054c5db09c92516e743b55f74c958be39f01.json",
      "mode": "100644",
      "bytes": 3554,
      "sha256": "622d2b2a0b951aff1befaa4af968054c5db09c92516e743b55f74c958be39f01",
      "gitBlob": "83eebe7ab2751bd06a3c513765434fb78be3e99b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/6310a941683d90a8ba0f0ee033d58c9eaa20879fd1120e70fc571fc5808f787a.json",
      "mode": "100644",
      "bytes": 2506,
      "sha256": "6310a941683d90a8ba0f0ee033d58c9eaa20879fd1120e70fc571fc5808f787a",
      "gitBlob": "c6c98fc5b70f822cfceb82837598517b8c298a64"
    },
    {
      "path": ".agent/import-integration-successor/diffs/64c08975762d2894d4a99573e78a6c52660c6fd633dda41626cab3e7915c67f8.json",
      "mode": "100644",
      "bytes": 21059,
      "sha256": "64c08975762d2894d4a99573e78a6c52660c6fd633dda41626cab3e7915c67f8",
      "gitBlob": "205833b57c119e3d8a1649dc162481124ad1385c"
    },
    {
      "path": ".agent/import-integration-successor/diffs/701a6f685de4690d425a696d4b6197b0c0938667a4231a66ec929cca06f00ff4.json",
      "mode": "100644",
      "bytes": 179,
      "sha256": "701a6f685de4690d425a696d4b6197b0c0938667a4231a66ec929cca06f00ff4",
      "gitBlob": "4ec194adb6e122301056b3f474646ae584c02524"
    },
    {
      "path": ".agent/import-integration-successor/diffs/718783ca39e8ad8cc0f0e3c6d04b648873f46591f0d3a1a4eb8bfc7d1d427198.json",
      "mode": "100644",
      "bytes": 199,
      "sha256": "718783ca39e8ad8cc0f0e3c6d04b648873f46591f0d3a1a4eb8bfc7d1d427198",
      "gitBlob": "caa689cc5e94ea8c89b9e03a6005671990f4852e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/7341c7c6d63a8a6078aa40172c1e9f3a652e16ad731d7a0998333ab623af0367.json",
      "mode": "100644",
      "bytes": 2246,
      "sha256": "7341c7c6d63a8a6078aa40172c1e9f3a652e16ad731d7a0998333ab623af0367",
      "gitBlob": "212f221d36dbd2220e86176219297224304020ee"
    },
    {
      "path": ".agent/import-integration-successor/diffs/769af989cfc8383179738cef6dcc46d939d8b2ff70b4ac3d579e0fc4b94df512.json",
      "mode": "100644",
      "bytes": 574,
      "sha256": "769af989cfc8383179738cef6dcc46d939d8b2ff70b4ac3d579e0fc4b94df512",
      "gitBlob": "60dfe013401671590917f97bed2e609359ffd975"
    },
    {
      "path": ".agent/import-integration-successor/diffs/7834ea84d306ef1ee9065d033b5009bb40eb92462a346b41fda5be042e89bcef.json",
      "mode": "100644",
      "bytes": 12559,
      "sha256": "7834ea84d306ef1ee9065d033b5009bb40eb92462a346b41fda5be042e89bcef",
      "gitBlob": "9601b969d10e0067f9069478e490c757cb98fee1"
    },
    {
      "path": ".agent/import-integration-successor/diffs/7aafdd3ee1f0266a267a542a6cc551ee82d186df4b0077efe0833acc44f91488.json",
      "mode": "100644",
      "bytes": 159,
      "sha256": "7aafdd3ee1f0266a267a542a6cc551ee82d186df4b0077efe0833acc44f91488",
      "gitBlob": "c9603abd9066bd8458fd564b7ac638563d76f905"
    },
    {
      "path": ".agent/import-integration-successor/diffs/7b9d58dd1392b926a1cdd49a3a7b9020d70cf66bd950fcf4d57f7b936b5a6000.json",
      "mode": "100644",
      "bytes": 15897,
      "sha256": "7b9d58dd1392b926a1cdd49a3a7b9020d70cf66bd950fcf4d57f7b936b5a6000",
      "gitBlob": "ea995a35edbcd9a061deff414c0b9d6a051a8faa"
    },
    {
      "path": ".agent/import-integration-successor/diffs/7e937e7aa136a05dda09b0ecbaef32fcaf7316e340819725e668c826f99c84f4.json",
      "mode": "100644",
      "bytes": 101,
      "sha256": "7e937e7aa136a05dda09b0ecbaef32fcaf7316e340819725e668c826f99c84f4",
      "gitBlob": "022af593e69d4464b8d4d9901e4c9d30dc0e7390"
    },
    {
      "path": ".agent/import-integration-successor/diffs/806edf5efcdb1923ad91eb84d0e0e1f5ba9c48e77686dce3caec79db21709b0d.json",
      "mode": "100644",
      "bytes": 2879,
      "sha256": "806edf5efcdb1923ad91eb84d0e0e1f5ba9c48e77686dce3caec79db21709b0d",
      "gitBlob": "8dbfed24f41f294b37e4aa23897df6a38d969c78"
    },
    {
      "path": ".agent/import-integration-successor/diffs/80c51129d5b3dc0555854099e3a32be162e3b635af9c5513b166325bcc47fe0c.json",
      "mode": "100644",
      "bytes": 11640,
      "sha256": "80c51129d5b3dc0555854099e3a32be162e3b635af9c5513b166325bcc47fe0c",
      "gitBlob": "a036e8e62b87dc507d73ee24983f69c91bcc518a"
    },
    {
      "path": ".agent/import-integration-successor/diffs/83134addc8c07d7f9507f501db1b34ae1b7fce59454bdb7ca24b32d2be279647.json",
      "mode": "100644",
      "bytes": 163,
      "sha256": "83134addc8c07d7f9507f501db1b34ae1b7fce59454bdb7ca24b32d2be279647",
      "gitBlob": "396765687f38e0e9d987a389cba03fb8103242e7"
    },
    {
      "path": ".agent/import-integration-successor/diffs/852746732004734cc74d4888aeca29450e2f17b464716f74b46dcc3ee3077791.json",
      "mode": "100644",
      "bytes": 39961,
      "sha256": "852746732004734cc74d4888aeca29450e2f17b464716f74b46dcc3ee3077791",
      "gitBlob": "f4e453414144e4c7aa595afc4478f6aacbe925af"
    },
    {
      "path": ".agent/import-integration-successor/diffs/86a4146096b51052b173d2ec9321f425c1a6e6736c959b5389a8fbcd299267ca.json",
      "mode": "100644",
      "bytes": 124,
      "sha256": "86a4146096b51052b173d2ec9321f425c1a6e6736c959b5389a8fbcd299267ca",
      "gitBlob": "b851662c563753c5b2812976ca89a157e3e553bc"
    },
    {
      "path": ".agent/import-integration-successor/diffs/87af4e157c4952d95f9fe90bbee70f27b9100edc01037819092de1b7714cb142.json",
      "mode": "100644",
      "bytes": 1979,
      "sha256": "87af4e157c4952d95f9fe90bbee70f27b9100edc01037819092de1b7714cb142",
      "gitBlob": "3b7444d24a9661beae4aebcc9fc55ec17d133b05"
    },
    {
      "path": ".agent/import-integration-successor/diffs/8870a504ceea967de84908d02025ab759132c170fd6113eea3c224f2dd1f33ce.json",
      "mode": "100644",
      "bytes": 21595,
      "sha256": "8870a504ceea967de84908d02025ab759132c170fd6113eea3c224f2dd1f33ce",
      "gitBlob": "701917cf96fab0526a05601d5bf290ddbca6102b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/88ba578d8bd1f4cf17d37245bdb1bbf70ec285da59a9a4fcb02f6ee47e8b86e9.json",
      "mode": "100644",
      "bytes": 26158,
      "sha256": "88ba578d8bd1f4cf17d37245bdb1bbf70ec285da59a9a4fcb02f6ee47e8b86e9",
      "gitBlob": "3097d7b8c55dfbf62f88a6c4d2025c4ef39c85a7"
    },
    {
      "path": ".agent/import-integration-successor/diffs/8a5bf467e4ef556759850108c6acc6c875ffeb459b67c1e8d581f93c140090c4.json",
      "mode": "100644",
      "bytes": 200,
      "sha256": "8a5bf467e4ef556759850108c6acc6c875ffeb459b67c1e8d581f93c140090c4",
      "gitBlob": "00d459d411beab7b7821c995864a7d51711da46b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/8ab49265464b35c1b886675064dc89d8872d46f206f2e8267fdff106f83ac196.json",
      "mode": "100644",
      "bytes": 5163,
      "sha256": "8ab49265464b35c1b886675064dc89d8872d46f206f2e8267fdff106f83ac196",
      "gitBlob": "e3ad0a5faeb97a13cd10da22200e2b633694d416"
    },
    {
      "path": ".agent/import-integration-successor/diffs/8cae7680cc364d3f312b944762f23021f43b0f407455f684b477e828eaa0c240.json",
      "mode": "100644",
      "bytes": 2770,
      "sha256": "8cae7680cc364d3f312b944762f23021f43b0f407455f684b477e828eaa0c240",
      "gitBlob": "0a46b09e0751e6b620a8eb80819d902fe999e6de"
    },
    {
      "path": ".agent/import-integration-successor/diffs/8d31fffcee8fc67425eaddbcd2bbf45ccb0e238cbc9f7b3cf8dc06e4c9ad4868.json",
      "mode": "100644",
      "bytes": 235,
      "sha256": "8d31fffcee8fc67425eaddbcd2bbf45ccb0e238cbc9f7b3cf8dc06e4c9ad4868",
      "gitBlob": "b2f3513f1d549016ba7a2b4274693d65e1808af5"
    },
    {
      "path": ".agent/import-integration-successor/diffs/8d69027ff3007fdf0308015467e68369210651d6485a690bd9807ef3f4b3c466.json",
      "mode": "100644",
      "bytes": 28286,
      "sha256": "8d69027ff3007fdf0308015467e68369210651d6485a690bd9807ef3f4b3c466",
      "gitBlob": "da0a9b5fbd9321a80d9ae8859590449d3b556382"
    },
    {
      "path": ".agent/import-integration-successor/diffs/906ef4328ce662eed552f57e142128d31e9495849547227fd5097d1809fc2d31.json",
      "mode": "100644",
      "bytes": 8918,
      "sha256": "906ef4328ce662eed552f57e142128d31e9495849547227fd5097d1809fc2d31",
      "gitBlob": "4a87f1e8e16c9a8a866c8f75bd41cd4688ec473e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/94f1c27934bfc283515c27b609685a2aa6fd50abed0806ec2f670092b9e2820f.json",
      "mode": "100644",
      "bytes": 104,
      "sha256": "94f1c27934bfc283515c27b609685a2aa6fd50abed0806ec2f670092b9e2820f",
      "gitBlob": "20d4bfe9fec75bb6b6c5dd341e14e7020a95ff45"
    },
    {
      "path": ".agent/import-integration-successor/diffs/96fb7ccd7d14d53317a1fd9d088f679f08296584a4359d25c471fa432f8c1d54.json",
      "mode": "100644",
      "bytes": 716,
      "sha256": "96fb7ccd7d14d53317a1fd9d088f679f08296584a4359d25c471fa432f8c1d54",
      "gitBlob": "514152b6ee34b17b9f4a8cb9f52e78bfeac098c3"
    },
    {
      "path": ".agent/import-integration-successor/diffs/9b3ac753903d2498e1550c2a52efc3f669399f75503aac29306ccb9fe8a1ef66.json",
      "mode": "100644",
      "bytes": 2114,
      "sha256": "9b3ac753903d2498e1550c2a52efc3f669399f75503aac29306ccb9fe8a1ef66",
      "gitBlob": "748c52b54ef409e18145d1d7cf2adf74d58ba5f3"
    },
    {
      "path": ".agent/import-integration-successor/diffs/9c18fd2a83275e926f7d61f625ecd8db0e63b0110eadd1a6d336d55d19c9a1e7.json",
      "mode": "100644",
      "bytes": 15313,
      "sha256": "9c18fd2a83275e926f7d61f625ecd8db0e63b0110eadd1a6d336d55d19c9a1e7",
      "gitBlob": "871e00f01b7acc101e53d2bb8a2efb10c1948fe0"
    },
    {
      "path": ".agent/import-integration-successor/diffs/9d1739dadfdb0a0fb657758b6d684688c5c1c230cd17529705e8fef0b7dcefab.json",
      "mode": "100644",
      "bytes": 122,
      "sha256": "9d1739dadfdb0a0fb657758b6d684688c5c1c230cd17529705e8fef0b7dcefab",
      "gitBlob": "93380df8dc88108321b008ed8b483b8e57ea71e3"
    },
    {
      "path": ".agent/import-integration-successor/diffs/9ebd7de13c5bf0c49d4bffa7991b2a11c31297d90e4c1643f10fcaf87437c29b.json",
      "mode": "100644",
      "bytes": 2745,
      "sha256": "9ebd7de13c5bf0c49d4bffa7991b2a11c31297d90e4c1643f10fcaf87437c29b",
      "gitBlob": "1aad124baa1cb437135cc36f040865283f4e6609"
    },
    {
      "path": ".agent/import-integration-successor/diffs/a21b640291ffc98065d8877afcbc160cf8cab5c2435a8ae44444f43839eecdc5.json",
      "mode": "100644",
      "bytes": 7648,
      "sha256": "a21b640291ffc98065d8877afcbc160cf8cab5c2435a8ae44444f43839eecdc5",
      "gitBlob": "8ba2b863dfcf8054481b4e2fb61e36b4b623c957"
    },
    {
      "path": ".agent/import-integration-successor/diffs/a37fbf62f3c5efb134df9aadb9c63af4130f2e732d33bc0e3ce6b1349865e128.json",
      "mode": "100644",
      "bytes": 17770,
      "sha256": "a37fbf62f3c5efb134df9aadb9c63af4130f2e732d33bc0e3ce6b1349865e128",
      "gitBlob": "b6746ddf5e3afe5e7ea27294ebd643271413ff5a"
    },
    {
      "path": ".agent/import-integration-successor/diffs/a48141f7aaea90a23d60dfc9fb838713185dcc6af096c58631f842377bf17f29.json",
      "mode": "100644",
      "bytes": 543,
      "sha256": "a48141f7aaea90a23d60dfc9fb838713185dcc6af096c58631f842377bf17f29",
      "gitBlob": "94a3c05ff8ba9f64ccfae05343a6fdf27b287195"
    },
    {
      "path": ".agent/import-integration-successor/diffs/a736cc98976af05af6496dd9f2ae4b33aad55a617c346723df490111a9d55678.json",
      "mode": "100644",
      "bytes": 26269,
      "sha256": "a736cc98976af05af6496dd9f2ae4b33aad55a617c346723df490111a9d55678",
      "gitBlob": "d2e4800c47d903c59ea38960418a7a31eef062c4"
    },
    {
      "path": ".agent/import-integration-successor/diffs/a7704f9960bde677edbccfc5ca2cf39ce5ae06cdcaf29a9c7d466d1482afcd71.json",
      "mode": "100644",
      "bytes": 56397,
      "sha256": "a7704f9960bde677edbccfc5ca2cf39ce5ae06cdcaf29a9c7d466d1482afcd71",
      "gitBlob": "853e3c448de3cec7175c5e2e9a5bcf238007902f"
    },
    {
      "path": ".agent/import-integration-successor/diffs/a824035e7f7d8010786e803dd07dfe1b5bdd425399bec23bd9833aa1475715e7.json",
      "mode": "100644",
      "bytes": 53561,
      "sha256": "a824035e7f7d8010786e803dd07dfe1b5bdd425399bec23bd9833aa1475715e7",
      "gitBlob": "ca67f311b6ea57e9e4bab74bfd6450ae7d101f28"
    },
    {
      "path": ".agent/import-integration-successor/diffs/a989dae14e0d1cdc09c4a4a15ef81aecef9781320192df7f891d794fc418e68f.json",
      "mode": "100644",
      "bytes": 6190,
      "sha256": "a989dae14e0d1cdc09c4a4a15ef81aecef9781320192df7f891d794fc418e68f",
      "gitBlob": "36c3d23330f52c2a258621029f3f70d13f003d20"
    },
    {
      "path": ".agent/import-integration-successor/diffs/a9a9c0f38a4575f232d6fcb8d834079df0eefcf3c41739661af7b16f3d5954f9.json",
      "mode": "100644",
      "bytes": 10123,
      "sha256": "a9a9c0f38a4575f232d6fcb8d834079df0eefcf3c41739661af7b16f3d5954f9",
      "gitBlob": "9e5ca348f337b484ef466b36e37190d41970c00c"
    },
    {
      "path": ".agent/import-integration-successor/diffs/ae04c9a4befeeacf967b2f9bf79bea880fe291d60038e6995ca04a0c43ca0f22.json",
      "mode": "100644",
      "bytes": 398,
      "sha256": "ae04c9a4befeeacf967b2f9bf79bea880fe291d60038e6995ca04a0c43ca0f22",
      "gitBlob": "682542542df0682f6231da5c6f810cfd636176aa"
    },
    {
      "path": ".agent/import-integration-successor/diffs/ae3fd25740a9071c1bcc292de68c5cfe3c7300a4047e59d554850d6c8a3c0b33.json",
      "mode": "100644",
      "bytes": 23178,
      "sha256": "ae3fd25740a9071c1bcc292de68c5cfe3c7300a4047e59d554850d6c8a3c0b33",
      "gitBlob": "f4d67b694fb870e84a2dc11e1498d53b592673eb"
    },
    {
      "path": ".agent/import-integration-successor/diffs/af199384b9a224634ee48651e72211cea435ea772900e526ceca64d4313b6168.json",
      "mode": "100644",
      "bytes": 1281,
      "sha256": "af199384b9a224634ee48651e72211cea435ea772900e526ceca64d4313b6168",
      "gitBlob": "482edfbb1e390c560cfb78aaad0218e6f48bff3f"
    },
    {
      "path": ".agent/import-integration-successor/diffs/b0d9ffa195ff4413443d24dbb138712fdab90a17262d6014589804709a8fd2fe.json",
      "mode": "100644",
      "bytes": 18060,
      "sha256": "b0d9ffa195ff4413443d24dbb138712fdab90a17262d6014589804709a8fd2fe",
      "gitBlob": "e475835daba3047da67f6a312ddd4d5196afd842"
    },
    {
      "path": ".agent/import-integration-successor/diffs/b3d22a6ef12d619fe5a644a84acb568da66271cd5396d402afa3f44e94f64fdf.json",
      "mode": "100644",
      "bytes": 1257,
      "sha256": "b3d22a6ef12d619fe5a644a84acb568da66271cd5396d402afa3f44e94f64fdf",
      "gitBlob": "b59e6d41fb2b5655820ee58079412bfabe317980"
    },
    {
      "path": ".agent/import-integration-successor/diffs/b48361a750f65e23de45ff3c9597173527e384c4d2264e325fc90c0c7352292f.json",
      "mode": "100644",
      "bytes": 229,
      "sha256": "b48361a750f65e23de45ff3c9597173527e384c4d2264e325fc90c0c7352292f",
      "gitBlob": "47eb0af033d762482b75c41694de0602e171f153"
    },
    {
      "path": ".agent/import-integration-successor/diffs/b5c6b0991c45e2f27167ce4e74d47931f6f09c621d2acc03b8385211bc7141da.json",
      "mode": "100644",
      "bytes": 10152,
      "sha256": "b5c6b0991c45e2f27167ce4e74d47931f6f09c621d2acc03b8385211bc7141da",
      "gitBlob": "f83ff6e803b128700e0e563a86cba6332b83a41b"
    },
    {
      "path": ".agent/import-integration-successor/diffs/b824da90a6cafd7fce96703c394440677ed3fc2dac499c1e0b11b98c0c85bf52.json",
      "mode": "100644",
      "bytes": 2313,
      "sha256": "b824da90a6cafd7fce96703c394440677ed3fc2dac499c1e0b11b98c0c85bf52",
      "gitBlob": "23c6b55cc59b56aa8802bb935a36a9a2bcf834dc"
    },
    {
      "path": ".agent/import-integration-successor/diffs/b8da6fd27fe24142973a0686230843520e71f6c94812a5161142629da61feb0a.json",
      "mode": "100644",
      "bytes": 1357,
      "sha256": "b8da6fd27fe24142973a0686230843520e71f6c94812a5161142629da61feb0a",
      "gitBlob": "e39d350a5715cade88403b9e8e649ba622547c44"
    },
    {
      "path": ".agent/import-integration-successor/diffs/b940f2d0674dbee481d3fbdc023715f643d3e9f3d56b5e2b2d091ad7ce46735a.json",
      "mode": "100644",
      "bytes": 6578,
      "sha256": "b940f2d0674dbee481d3fbdc023715f643d3e9f3d56b5e2b2d091ad7ce46735a",
      "gitBlob": "16497d8f9a90bb3c43bca530d6537154c7b64c7d"
    },
    {
      "path": ".agent/import-integration-successor/diffs/bf211efadd10cec1cf610b03f65089111406c80921b1d0664b53c80f5b57b0a8.json",
      "mode": "100644",
      "bytes": 125,
      "sha256": "bf211efadd10cec1cf610b03f65089111406c80921b1d0664b53c80f5b57b0a8",
      "gitBlob": "13932a5723937d071bc38dc5661a305d5634012c"
    },
    {
      "path": ".agent/import-integration-successor/diffs/bf7fa81848246677230e85b416d3ec2cd0859eedd10aa96310ec5bf4c1f69019.json",
      "mode": "100644",
      "bytes": 155,
      "sha256": "bf7fa81848246677230e85b416d3ec2cd0859eedd10aa96310ec5bf4c1f69019",
      "gitBlob": "629caf58dcc64f312cc5a1d6f04033c67616bc23"
    },
    {
      "path": ".agent/import-integration-successor/diffs/bfdc976dc442449fa229197f9d253cbf60f27a60c45a19908947e44e28e250a9.json",
      "mode": "100644",
      "bytes": 22214,
      "sha256": "bfdc976dc442449fa229197f9d253cbf60f27a60c45a19908947e44e28e250a9",
      "gitBlob": "67e535c5372c19e27bc161bfd68a1c0e654f72ad"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c00a2b0c8a95712115d642537441bde035552ad868fc868153e151b6b319e805.json",
      "mode": "100644",
      "bytes": 12309,
      "sha256": "c00a2b0c8a95712115d642537441bde035552ad868fc868153e151b6b319e805",
      "gitBlob": "6eb70d31470f523366d30da2af8460b649590bdd"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c0dccbca344bab5d72389b4d7af0addc629416568f0363cf415a0803a46e5635.json",
      "mode": "100644",
      "bytes": 151,
      "sha256": "c0dccbca344bab5d72389b4d7af0addc629416568f0363cf415a0803a46e5635",
      "gitBlob": "f1ae85dd133484129dc5aca64e3b336847b6f822"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c157673325d1c3700cdc352a1e8c5a52056696bb74549f63b65918b628283103.json",
      "mode": "100644",
      "bytes": 896,
      "sha256": "c157673325d1c3700cdc352a1e8c5a52056696bb74549f63b65918b628283103",
      "gitBlob": "a5f32c6125b395b8678efcb90fc1e57cd774dc34"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c22217f622a85af83d718c8bcf2f8406ad4074f15a215366e84d6454272a08bf.json",
      "mode": "100644",
      "bytes": 2530,
      "sha256": "c22217f622a85af83d718c8bcf2f8406ad4074f15a215366e84d6454272a08bf",
      "gitBlob": "95a23a6ac33b08d5b761cf514eb6fba5edea4825"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c307406084eeca210ec7bd56aa71dd7f5db88802f47ee768c60b4fe79f45784b.json",
      "mode": "100644",
      "bytes": 1815,
      "sha256": "c307406084eeca210ec7bd56aa71dd7f5db88802f47ee768c60b4fe79f45784b",
      "gitBlob": "3d310de4488b93dd9b0ddfa61b39dfb8aa1ddbfb"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c32888742643506b6200550bd6616f8e3873b1fac2f8d2d400238730bb8ba388.json",
      "mode": "100644",
      "bytes": 1971,
      "sha256": "c32888742643506b6200550bd6616f8e3873b1fac2f8d2d400238730bb8ba388",
      "gitBlob": "3c033e44e5a4f2922db3dbc6450e088fae7dcb57"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c3bff12a4f9bd43e7b629a21ba96e1c9827a6a5ac02a536843145b26456138ff.json",
      "mode": "100644",
      "bytes": 1368,
      "sha256": "c3bff12a4f9bd43e7b629a21ba96e1c9827a6a5ac02a536843145b26456138ff",
      "gitBlob": "db023b32a9c1b9b7172528eacaa2f91a6612f68d"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c40e55989cf26897b4b761769c2d11c8ca0c0171795fdc3ebda3950c1fde393c.json",
      "mode": "100644",
      "bytes": 31103,
      "sha256": "c40e55989cf26897b4b761769c2d11c8ca0c0171795fdc3ebda3950c1fde393c",
      "gitBlob": "4e485277e876e4c2fb7b3be7230b0576366d45f9"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c47f0615e8ec8e2142e6deb774e05d884f0914a72fbd4103dc5a74f2c56d9beb.json",
      "mode": "100644",
      "bytes": 6493,
      "sha256": "c47f0615e8ec8e2142e6deb774e05d884f0914a72fbd4103dc5a74f2c56d9beb",
      "gitBlob": "e1a35ed3f5ec23cca51205d961e0e7c74e3bf90e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c48eed36dbb881fb9ffef5670bbecac2324427675dd11271d7912adab9520b22.json",
      "mode": "100644",
      "bytes": 31755,
      "sha256": "c48eed36dbb881fb9ffef5670bbecac2324427675dd11271d7912adab9520b22",
      "gitBlob": "7fba2326dfd148be5046ff6d90b8dc5d69628b11"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c5818eb5b1d1de4fa2105bf5db2ec7b606aaf72c3a62196d31c80d53bd7ed185.json",
      "mode": "100644",
      "bytes": 4453,
      "sha256": "c5818eb5b1d1de4fa2105bf5db2ec7b606aaf72c3a62196d31c80d53bd7ed185",
      "gitBlob": "682e03b52b0661b396b9654115ab1595eb44a6ad"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c6864a91a966ec9785f16a3cf8b3e45c4a6d380ebe4435664f40435ddae92b52.json",
      "mode": "100644",
      "bytes": 123,
      "sha256": "c6864a91a966ec9785f16a3cf8b3e45c4a6d380ebe4435664f40435ddae92b52",
      "gitBlob": "6f2768dffcd17ed33db17406ab02d624f6d5f89c"
    },
    {
      "path": ".agent/import-integration-successor/diffs/c740bedb712e2bd8023d30606b3b482e448afc2450b2fd6848946e5678468dbf.json",
      "mode": "100644",
      "bytes": 4599,
      "sha256": "c740bedb712e2bd8023d30606b3b482e448afc2450b2fd6848946e5678468dbf",
      "gitBlob": "01c4598bb328472101a7bc0f5b06cac7bd1285bf"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d0ef21515d58612cda8594feb0fa4ad9ba10d67eb42a42d6984b03cb7f4dc924.json",
      "mode": "100644",
      "bytes": 17425,
      "sha256": "d0ef21515d58612cda8594feb0fa4ad9ba10d67eb42a42d6984b03cb7f4dc924",
      "gitBlob": "c86fbf428fa2c1ef6c97191a8a856d798e3d2dcd"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d1b5873474ea8a162405edd1435755254c4bb5362c1aa978ee3e35328829ddd6.json",
      "mode": "100644",
      "bytes": 15532,
      "sha256": "d1b5873474ea8a162405edd1435755254c4bb5362c1aa978ee3e35328829ddd6",
      "gitBlob": "3447b54bfc13f3b88423df08f0c8e89cef79f2e4"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d32e23bcaf59c6aacea91d0a6a624639da9b8ca9c672793643a3ebb49a572fea.json",
      "mode": "100644",
      "bytes": 179,
      "sha256": "d32e23bcaf59c6aacea91d0a6a624639da9b8ca9c672793643a3ebb49a572fea",
      "gitBlob": "d7f8e573c0dc10fc311e48a968a0604c791bb399"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d3f68beff06834f33087b5d86dc51635bda4a1537955d5918749fa5cdda226ec.json",
      "mode": "100644",
      "bytes": 1756,
      "sha256": "d3f68beff06834f33087b5d86dc51635bda4a1537955d5918749fa5cdda226ec",
      "gitBlob": "585cbdbacbeb03dbd44fd24924e299c579548e33"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d54d137c46fed555b55dedca920ffeea843b137df66ad1de3e6d37cbe443293b.json",
      "mode": "100644",
      "bytes": 506,
      "sha256": "d54d137c46fed555b55dedca920ffeea843b137df66ad1de3e6d37cbe443293b",
      "gitBlob": "e10c50af50ee4293a0422e798e4e00cc3c98e01f"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d64a3e45452c57bd7386bfa3856cab0616bfc27b7439d68038c56e4646ece6b3.json",
      "mode": "100644",
      "bytes": 13524,
      "sha256": "d64a3e45452c57bd7386bfa3856cab0616bfc27b7439d68038c56e4646ece6b3",
      "gitBlob": "ead0eb943c0439a4efa4807259d89b451f9bd493"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d69f7402eef39d0c5a7279e4df4f8c1563595f2491f93e15232c18623feef208.json",
      "mode": "100644",
      "bytes": 163,
      "sha256": "d69f7402eef39d0c5a7279e4df4f8c1563595f2491f93e15232c18623feef208",
      "gitBlob": "735c5b74cb2af9cc28d706f74ccb1d4567e3a4ff"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d9e270053128fdfa9cbddb01098aa0c1fdf823425b2afebe78568b38612e51b9.json",
      "mode": "100644",
      "bytes": 484,
      "sha256": "d9e270053128fdfa9cbddb01098aa0c1fdf823425b2afebe78568b38612e51b9",
      "gitBlob": "d746d76f18a59bef08a9eae15a6779cc7b2e3759"
    },
    {
      "path": ".agent/import-integration-successor/diffs/d9fa1b98b1c26b2b653d2416eb9ceda7b8307e72478cb28bca7291ac497d0183.json",
      "mode": "100644",
      "bytes": 4970,
      "sha256": "d9fa1b98b1c26b2b653d2416eb9ceda7b8307e72478cb28bca7291ac497d0183",
      "gitBlob": "1a9760f51ebe4bfeb38e8aa87efee0a00bcb361e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/dab0a0758d1ff1566b248a839264bac74da56622fd9af88a8538914078614f21.json",
      "mode": "100644",
      "bytes": 4949,
      "sha256": "dab0a0758d1ff1566b248a839264bac74da56622fd9af88a8538914078614f21",
      "gitBlob": "261884004eda8fc44a67f9b9534d7a7497d87e54"
    },
    {
      "path": ".agent/import-integration-successor/diffs/dc031b61cececa4dbfc5fd3744fc50166104ecc17ff0ba2d2cce30f4ef85f9f7.json",
      "mode": "100644",
      "bytes": 3573,
      "sha256": "dc031b61cececa4dbfc5fd3744fc50166104ecc17ff0ba2d2cce30f4ef85f9f7",
      "gitBlob": "fcfc4fbc46de69b508cc1258e5e1adad788b67f3"
    },
    {
      "path": ".agent/import-integration-successor/diffs/dc76dd6600e8965b9f2f827b7d59ff04d6ed53f874b7949ecf6ddd95697b5a7f.json",
      "mode": "100644",
      "bytes": 450,
      "sha256": "dc76dd6600e8965b9f2f827b7d59ff04d6ed53f874b7949ecf6ddd95697b5a7f",
      "gitBlob": "13d00da47be4e05ae8107efb015944ae26e4b001"
    },
    {
      "path": ".agent/import-integration-successor/diffs/ddbb97c16090083e3c742249473b914fd6793951aaceeb869323be4f327bf638.json",
      "mode": "100644",
      "bytes": 116,
      "sha256": "ddbb97c16090083e3c742249473b914fd6793951aaceeb869323be4f327bf638",
      "gitBlob": "d60823810e1583788385f0f1b9428bf8bd620f7c"
    },
    {
      "path": ".agent/import-integration-successor/diffs/de40ee0d48f4416e0114ff8e25177c9fbca0b3f6548ae0baf55a9d02e5540fd5.json",
      "mode": "100644",
      "bytes": 139,
      "sha256": "de40ee0d48f4416e0114ff8e25177c9fbca0b3f6548ae0baf55a9d02e5540fd5",
      "gitBlob": "1bdb2fecb96ff252cfefc18b4a046954e333919d"
    },
    {
      "path": ".agent/import-integration-successor/diffs/de6df7a486d137cb4b3f1ac91e30764793449d494e0e5ff3559b5fc7b34107b6.json",
      "mode": "100644",
      "bytes": 4602,
      "sha256": "de6df7a486d137cb4b3f1ac91e30764793449d494e0e5ff3559b5fc7b34107b6",
      "gitBlob": "d971ba0621b3ef3a8111279ae59c1aa4452a59b9"
    },
    {
      "path": ".agent/import-integration-successor/diffs/de9451cc4a22536604563aa101407e698ae9963a97885712977fe17eae841455.json",
      "mode": "100644",
      "bytes": 1610,
      "sha256": "de9451cc4a22536604563aa101407e698ae9963a97885712977fe17eae841455",
      "gitBlob": "274512614741ad6497e904e5d0bd9c397bf0419e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/e05bf21fab3a8712674337d3ffb007ede3d1cd3152a6d94b474077105b419bf3.json",
      "mode": "100644",
      "bytes": 175,
      "sha256": "e05bf21fab3a8712674337d3ffb007ede3d1cd3152a6d94b474077105b419bf3",
      "gitBlob": "ff7709eb2c99c697482fc62ee5ae28030713918c"
    },
    {
      "path": ".agent/import-integration-successor/diffs/e06b20d28b6793110b9c2070638ed15718816c906c42cf0676cfda2e7d1030d9.json",
      "mode": "100644",
      "bytes": 2194,
      "sha256": "e06b20d28b6793110b9c2070638ed15718816c906c42cf0676cfda2e7d1030d9",
      "gitBlob": "ef2d4f78834ccbf4000b5ad8940f1afcb969497e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/e1fb690f73bd5086c3ab30371c1d8045d8747c812f64a08f2cf19532722a21e7.json",
      "mode": "100644",
      "bytes": 3738,
      "sha256": "e1fb690f73bd5086c3ab30371c1d8045d8747c812f64a08f2cf19532722a21e7",
      "gitBlob": "232986d57157c64170a65013b0b16f137c3248c1"
    },
    {
      "path": ".agent/import-integration-successor/diffs/e2c29766a8284ef87a825ab25d463255d9c6e647883a44feaa670aadb21b59f5.json",
      "mode": "100644",
      "bytes": 158,
      "sha256": "e2c29766a8284ef87a825ab25d463255d9c6e647883a44feaa670aadb21b59f5",
      "gitBlob": "04b93ffb932139c8073902666424ced5fc365a74"
    },
    {
      "path": ".agent/import-integration-successor/diffs/e33f32225c96bd1e443eb7cad8297da43005eb11f13077e6f41acfe9fd300f6a.json",
      "mode": "100644",
      "bytes": 21599,
      "sha256": "e33f32225c96bd1e443eb7cad8297da43005eb11f13077e6f41acfe9fd300f6a",
      "gitBlob": "c84ecd987dd3d17a12c99d74c050b51d433f19a3"
    },
    {
      "path": ".agent/import-integration-successor/diffs/e358b47223a2d4a1f1081ee1761c5649d0d931ec443049bc0e78b3b64d9db8e8.json",
      "mode": "100644",
      "bytes": 10174,
      "sha256": "e358b47223a2d4a1f1081ee1761c5649d0d931ec443049bc0e78b3b64d9db8e8",
      "gitBlob": "83349f546a4a3fc10a20d2a74b89c15bde8114d2"
    },
    {
      "path": ".agent/import-integration-successor/diffs/e65531ab531225a4d058ad831d8e5108a1979d36be10f18f94f2ee5a40d79d29.json",
      "mode": "100644",
      "bytes": 122,
      "sha256": "e65531ab531225a4d058ad831d8e5108a1979d36be10f18f94f2ee5a40d79d29",
      "gitBlob": "4c3901da5e4a55abfaf0d7a3a2dc13e65cbd0066"
    },
    {
      "path": ".agent/import-integration-successor/diffs/e6806acbdf4c8a0c0a1bc2b88921235f98be24527f058842e6bc1b5790727810.json",
      "mode": "100644",
      "bytes": 495,
      "sha256": "e6806acbdf4c8a0c0a1bc2b88921235f98be24527f058842e6bc1b5790727810",
      "gitBlob": "b684e489793ee8b52039f452264aab47390ce89e"
    },
    {
      "path": ".agent/import-integration-successor/diffs/eb89c04f0991f2802a077629f54856ed1930c233e15a676bfcb519e568ef3d26.json",
      "mode": "100644",
      "bytes": 99,
      "sha256": "eb89c04f0991f2802a077629f54856ed1930c233e15a676bfcb519e568ef3d26",
      "gitBlob": "8f640a7abe5be7ed1aca29906fc94922f359a186"
    },
    {
      "path": ".agent/import-integration-successor/diffs/ebc5b8681b6aa54f17f2a35536c74ca38d457be6a435517b73832e4087b8d1fe.json",
      "mode": "100644",
      "bytes": 13078,
      "sha256": "ebc5b8681b6aa54f17f2a35536c74ca38d457be6a435517b73832e4087b8d1fe",
      "gitBlob": "2117c47f36f84afd228a2d3ec123cb1e27276aa0"
    },
    {
      "path": ".agent/import-integration-successor/diffs/f02937c9b355804e963f308ffb1925221d0357068574dbe5cda3a2262bfc1b3a.json",
      "mode": "100644",
      "bytes": 1281,
      "sha256": "f02937c9b355804e963f308ffb1925221d0357068574dbe5cda3a2262bfc1b3a",
      "gitBlob": "c500f872a86d507ee9fcc02621c47f6b051866b4"
    },
    {
      "path": ".agent/import-integration-successor/diffs/f0aebc2bcce6c2b53fef5b1cc34efa433eeca4383888a31fd1e62bdd7b4df76c.json",
      "mode": "100644",
      "bytes": 6368,
      "sha256": "f0aebc2bcce6c2b53fef5b1cc34efa433eeca4383888a31fd1e62bdd7b4df76c",
      "gitBlob": "e50b18b54121977de8a0080b51d504d94214f0ca"
    },
    {
      "path": ".agent/import-integration-successor/diffs/f1efae5b26a50e1b6c99b90a8b27c030873725a93977a6fbe84c9f5fd2cd6eb6.json",
      "mode": "100644",
      "bytes": 4392,
      "sha256": "f1efae5b26a50e1b6c99b90a8b27c030873725a93977a6fbe84c9f5fd2cd6eb6",
      "gitBlob": "27c866e2ea1e511bd8208371206f10c08259e084"
    },
    {
      "path": ".agent/import-integration-successor/diffs/f251a10c20f83b9b6a25e980a6fc7b4ef54b370c451b7131b85048e6519532c1.json",
      "mode": "100644",
      "bytes": 998,
      "sha256": "f251a10c20f83b9b6a25e980a6fc7b4ef54b370c451b7131b85048e6519532c1",
      "gitBlob": "a6da23cc4ad3d3627f9d108a49e0ed111c9acc76"
    },
    {
      "path": ".agent/import-integration-successor/diffs/f367ed99dca0abbbe925f57eba7fb50aecb17484b22cecff4def28a30adc3ce8.json",
      "mode": "100644",
      "bytes": 66307,
      "sha256": "f367ed99dca0abbbe925f57eba7fb50aecb17484b22cecff4def28a30adc3ce8",
      "gitBlob": "88cd72b6007b51647472499d04a746aca092c520"
    },
    {
      "path": ".agent/import-integration-successor/diffs/f6362426cfc624e0e1acac18dd236b96dfbe5038abc345c30b73da991ac1f194.json",
      "mode": "100644",
      "bytes": 6665,
      "sha256": "f6362426cfc624e0e1acac18dd236b96dfbe5038abc345c30b73da991ac1f194",
      "gitBlob": "7971706de62c783ce7fd5ceb7700b4f93c2b27eb"
    },
    {
      "path": ".agent/import-integration-successor/diffs/fbc07790518948b01b4d95fd805b61c96d1e9e7d32fd44b2adc90163ab373b44.json",
      "mode": "100644",
      "bytes": 1407,
      "sha256": "fbc07790518948b01b4d95fd805b61c96d1e9e7d32fd44b2adc90163ab373b44",
      "gitBlob": "7b3c8cf93d80697e1c588d78c47b6dcac05b15ba"
    },
    {
      "path": ".agent/import-integration-successor/diffs/fc40eeb7d6a98aadc9d67fd8a0c8e77d294190b168136ffe63a16988f724c42a.json",
      "mode": "100644",
      "bytes": 6858,
      "sha256": "fc40eeb7d6a98aadc9d67fd8a0c8e77d294190b168136ffe63a16988f724c42a",
      "gitBlob": "0642dfcd2b7f0974ccbed4437fe2c2592b99a18a"
    },
    {
      "path": ".agent/import-integration-successor/diffs/fd3267cd5027353db0f7c2583a303d0710b500ea6dc642ab2ac40d2c13813e30.json",
      "mode": "100644",
      "bytes": 2938,
      "sha256": "fd3267cd5027353db0f7c2583a303d0710b500ea6dc642ab2ac40d2c13813e30",
      "gitBlob": "1a08d6f5382b5e7cd4b5e6d6eda6f35fb7aa4870"
    },
    {
      "path": ".agent/import-integration-successor/diffs/feb9a69bb172dab08542a9e4388a5b21b23772351094b4fe837db4f74f0bf341.json",
      "mode": "100644",
      "bytes": 22534,
      "sha256": "feb9a69bb172dab08542a9e4388a5b21b23772351094b4fe837db4f74f0bf341",
      "gitBlob": "8b8c0bddb3c587ecde16002b313b7c76e2a38766"
    },
    {
      "path": ".agent/import-integration-successor/diffs/ff5c4b892b9b1e915a8ec56fb834e5b7fc702dfb9da6716d7baf0e9106066789.json",
      "mode": "100644",
      "bytes": 403,
      "sha256": "ff5c4b892b9b1e915a8ec56fb834e5b7fc702dfb9da6716d7baf0e9106066789",
      "gitBlob": "fe1daa40d066b74396f03b021eb80bd2bb101390"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-sophia-fix-001.json",
      "mode": "100644",
      "bytes": 559,
      "sha256": "4154cedcf1c2c19bb019d023e676139a048358fb03fe8bf7790f2847db653236",
      "gitBlob": "3c527b55290d77a31a6ad4a553099dff9086a863"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v10.json",
      "mode": "100644",
      "bytes": 364,
      "sha256": "d34b6ee7aa03b1af435d8ba979e250f16b6f536169237db4634383208943448c",
      "gitBlob": "a9b41d2505b23a260e605646a7d8257ebd9a34ad"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v11.json",
      "mode": "100644",
      "bytes": 329,
      "sha256": "82e0230e97d6da4f958c283b0234a856d731107b735f2ece49caa434821d21b4",
      "gitBlob": "fe376c2a7237a2025d531dcc425b99f30536a8a0"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v12.json",
      "mode": "100644",
      "bytes": 247,
      "sha256": "5e2e7b71c69e9ba586d30e93265a13b2ceee4f32e01d9c83263fe7d5d2b0bf4e",
      "gitBlob": "fb33dc376950c590df55119a65c3f4e294f88532"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v13.json",
      "mode": "100644",
      "bytes": 314,
      "sha256": "91b1c10fda8d47ec6670a5beec42ac57cecdcc20eab5f58e8ee2051571b22718",
      "gitBlob": "0b0cfe3011d8df57c0d76c56afea7e610b80db04"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v14.json",
      "mode": "100644",
      "bytes": 562,
      "sha256": "82a1f2ceb64be3bcf9b990e172ea6c22785639f58431d51ae872a78807a69526",
      "gitBlob": "af2cd44076ea4d38485cc17297b5a6224a1010b6"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v15-fix1.json",
      "mode": "100644",
      "bytes": 376,
      "sha256": "3279ea171e047d81121aac0e01cb9c4f3d2be948c6a64f150a36e731337eefe3",
      "gitBlob": "296b3e9b6b2cb6ac5663ef206b128cab81207dad"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v15-rc-fix1.json",
      "mode": "100644",
      "bytes": 500,
      "sha256": "1c2b9b5e2fb841dba33f0980422ece2ebee7925a4e4c076afa1360c8413e3b41",
      "gitBlob": "deb3ea1ad096556b0fbf1ec5991e1d9dd6f9ee5b"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v15-rc.json",
      "mode": "100644",
      "bytes": 479,
      "sha256": "1fc95fde52505fc3b46a83607bfdb701160cd051651ea7bffe76e580ce8005f0",
      "gitBlob": "0afbb169f892a0f83b244e3c4b5f93db82a924f6"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v15.json",
      "mode": "100644",
      "bytes": 415,
      "sha256": "2c44a458a50f60fcaaa4a5f339bd271c62db39b4a43242ae3e0d63504680b260",
      "gitBlob": "8d1113fd4a77c02e3044ea8e30f8c8a5f00fbfdc"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v8.json",
      "mode": "100644",
      "bytes": 136,
      "sha256": "96f08e5b77a9e9cd50d1843d481b484e3d44b04e97f5569bfe5f38dc47354864",
      "gitBlob": "48efb53e9561f03e16b01b5494e8c5733f356d53"
    },
    {
      "path": ".agent/import-integration-successor/history/approvals-v9.json",
      "mode": "100644",
      "bytes": 290,
      "sha256": "ad0d3176059c607d4002c76e75131b5677f7985c4a76ac32f4ca13635be966cf",
      "gitBlob": "7af84aae8130ec364b227bfd61472dcc1e58fdbf"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-sophia-fix-001.txt",
      "mode": "100644",
      "bytes": 1004,
      "sha256": "0e5f26f078c45bab7574131dbc3e7241e6744fd2e417f21022f8facea98a8c8c",
      "gitBlob": "00f8950df56dfb074a17f7188d470928d93c582f"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v10.txt",
      "mode": "100644",
      "bytes": 1139,
      "sha256": "3bafc5574776472da4da64a300678edc4b2cf9abe3c0b63f1af577bc3945c7c8",
      "gitBlob": "783d6d9d6de35679a9eb57905e7dbbb739edf3f3"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v11.txt",
      "mode": "100644",
      "bytes": 1124,
      "sha256": "f75c6d316f5accf36896a4f2b7ee9d27c955c0f58d3ca6fafeb37cd96167a25f",
      "gitBlob": "e3a048718191ae8ee4f44f84a090d83129f2da04"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v12.txt",
      "mode": "100644",
      "bytes": 713,
      "sha256": "6245824c6e740b7fc40bb067b614fa582e75e0ebacbf954e3bd554926522c8e4",
      "gitBlob": "2313c00144322ce62cd653ef3ccf94fa09b1ea00"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v13.txt",
      "mode": "100644",
      "bytes": 692,
      "sha256": "59b48a9526677886273bc99ce5c70cd270561f77de2f666a01c733da2f541fc7",
      "gitBlob": "a27bc5fb7dcd8f226fc1c1b8ba26db12c5f034fb"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v14.txt",
      "mode": "100644",
      "bytes": 3048,
      "sha256": "82cf23324ed02e2faba734dedd20d79cfb68b65321e87632fd932b9b5b438400",
      "gitBlob": "ea39eb09c633dabafa482ca618ced6b7e7933e74"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v15-fix1.txt",
      "mode": "100644",
      "bytes": 647,
      "sha256": "6b3e0ed1ccaee5cd500877a9b51ecd1bbb9e31d5a9b94c41d8f32579ad8d8358",
      "gitBlob": "feb09f57e23ddc834cc7238fe6ac2179ebd6acbe"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v15-rc-fix1.txt",
      "mode": "100644",
      "bytes": 1043,
      "sha256": "acd84ec3fae39c1636fc970b4affd4546bf9b3c0523797c8a1f3554255f1e5c4",
      "gitBlob": "405aceb8d0339a041843bcc200bf0458a4c26ce1"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v15-rc.txt",
      "mode": "100644",
      "bytes": 741,
      "sha256": "80b9a72ede169074dd9a910976171892f68bfb9f3cc675c89ac3ab109abd781d",
      "gitBlob": "8fbfd67365407972fa0f96997a1bbbb9207fb641"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v15.txt",
      "mode": "100644",
      "bytes": 607,
      "sha256": "0b35b5ef0a3d2f5521d70703ed6830144e1688df206b05c0c8ee644c519307e8",
      "gitBlob": "101685a8563d3f8486b459e0f6953041cac833b8"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v2.txt",
      "mode": "100644",
      "bytes": 1608,
      "sha256": "a17d1089c550dd53da43efc3707a272fccac6bd47e43cc55a96cc751079bc120",
      "gitBlob": "2fe047b31959209034f9b5565bc3fa524c3a23e1"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v3.txt",
      "mode": "100644",
      "bytes": 1292,
      "sha256": "150813bc69a3b90374d0f4a6d0c81e5965e827f3ce576d72e60bcda84070b425",
      "gitBlob": "34dd5c497bfd70a2604867344bbed90ddd638244"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v4.txt",
      "mode": "100644",
      "bytes": 1987,
      "sha256": "2d33acfb22db5e43e2164c44cfd0c3e0bf78272ddc8b8ed29ed5e1971f24a56d",
      "gitBlob": "3d6753c3cb51d4550ddd4ac6a090626c284b8381"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v5.txt",
      "mode": "100644",
      "bytes": 1042,
      "sha256": "396b5f3ab0a10c1a83cabe822f76da9c14616671ef0e25e12494f26d1e4373f3",
      "gitBlob": "e5fa3edd36b23dc5274628cac28b9a19a9ad6d81"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v6.txt",
      "mode": "100644",
      "bytes": 2529,
      "sha256": "6dff781ea65dd29e5fa07b3c02bc912129b50104e71098b35fdf3a7c06eeafaa",
      "gitBlob": "40d087062014dabf621451dabad50ad16f59ab45"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v7.txt",
      "mode": "100644",
      "bytes": 1185,
      "sha256": "6da6d3fa634644519e631041afaea3ea0b438ffdc22678d1498e9c4bf08ac001",
      "gitBlob": "269215b2b4466c3fc884e67833cb6f476931c8b7"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v8.txt",
      "mode": "100644",
      "bytes": 825,
      "sha256": "b6cc8417236d4728c2a82f060066b106756b9c3d7a0049b983651e2ab1148a06",
      "gitBlob": "c4a838b643c8ff1950e5b4486bff65893e4473b4"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization-v9.txt",
      "mode": "100644",
      "bytes": 1184,
      "sha256": "c4f7a384c1559bc72a9dcd095280a8f233de4fdd35ba0572ee6ebcb36194e43b",
      "gitBlob": "8439ccaa39b39e741a2ca1d316ed1994e3ded9cc"
    },
    {
      "path": ".agent/import-integration-successor/history/authorization.txt",
      "mode": "100644",
      "bytes": 1122,
      "sha256": "ac9a279cf8519f69ac0fbbbe24d30e42fa35bfdd4c3805da4bccbaf9267e3f03",
      "gitBlob": "bcfae82fbede9b4bfd21f8115cf474bade6c9fdb"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v10-authority.json",
      "mode": "100644",
      "bytes": 112178,
      "sha256": "c13a3e83ff8b33a3af926efcb8de0b2ebdf4425156c7c3b4c8051733c023a713",
      "gitBlob": "dffe272f240a7e93f20bd33f8701aa451c96a72f"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v11-authority.json",
      "mode": "100644",
      "bytes": 119949,
      "sha256": "097a1e70fe5d57e5d6e35ca62fac30541b0016f40e7a5c4bb839c5065485720d",
      "gitBlob": "5451c67ade1af2c2136ebcf8c39332d99179189a"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v12-authority.json",
      "mode": "100644",
      "bytes": 122970,
      "sha256": "eeb1e8f4210d58bd4d19d96e6db8c1678eb5624d60b7230a8f46a16276eb49b7",
      "gitBlob": "7884c994fd1c34af085963c02cf4bb99d151323e"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v13-authority.json",
      "mode": "100644",
      "bytes": 124736,
      "sha256": "f3659efef7a5d985ec24db7acf8d9509014ee7d79a26efee64b4d42cfe7e8cb9",
      "gitBlob": "7d759d160c5b731ced52f5c03043b9e71e6ddb30"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v14-authority.json",
      "mode": "100644",
      "bytes": 162859,
      "sha256": "0f2b67baf2a1cdf0b38f2748f60fec9f9528d6f603574c0787258ea508b6530a",
      "gitBlob": "85e3721d9c4e04f63d33711001ed69b75edd2656"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v15-authority.json",
      "mode": "100644",
      "bytes": 189632,
      "sha256": "79d79129d63a325f12c0ada59610715a737d60d2b3a08b74442b609befc53d43",
      "gitBlob": "e9ff58c5f2b7784c454b6674bf64c20340130ca7"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v15-fix1-authority.json",
      "mode": "100644",
      "bytes": 191430,
      "sha256": "1f2de76f987d5d1b18de9dca9f5433dce77b787dd579285ef40e67e2776af06e",
      "gitBlob": "464c4a51d8ffef3ccffc7e8b833734a8f3352dc1"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v15-rc-authority.json",
      "mode": "100644",
      "bytes": 261855,
      "sha256": "33e66fead27fa0a946bd7214b86343873575564e00b65fbf666ae5c1512cb32d",
      "gitBlob": "1516688c4b236b0e87b34b36a679d17c8d27fa3c"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v15-rc-fix1-authority.json",
      "mode": "100644",
      "bytes": 264601,
      "sha256": "3219bbec08424dfb8e4a5d25a3023ec4ab055b51b51e6ead51c33d6308b26679",
      "gitBlob": "e472efa65a2d580de5c8202da9edb3dfb2d53f4b"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v2-authority.json",
      "mode": "100644",
      "bytes": 36560,
      "sha256": "672c7fb929228717311ba188839474ea2723293202967ae07e3643b5c9420f31",
      "gitBlob": "62848882059435334482d928cef06e35b56f23c5"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v3-authority.json",
      "mode": "100644",
      "bytes": 37709,
      "sha256": "7fe384bf43e3ec6c26b61475ab15911ef3a23fc10471bbb08e3ca5581834a360",
      "gitBlob": "0a2cc561a81b4d3c150e54b97de62bf75a15d6e7"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v4-authority.json",
      "mode": "100644",
      "bytes": 59290,
      "sha256": "c6b31937dd6c06aa2862389c6a69e3e1cb598eb8a16670af873e00b59d596f94",
      "gitBlob": "e6e985929e977c2968eb0f9eb481e9761e921520"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v5-authority.json",
      "mode": "100644",
      "bytes": 60438,
      "sha256": "b50c8205fc231b59ba85dedf32fc8572655ba45609460092a19c79edc679cc0b",
      "gitBlob": "d3622b1bc62879ff2605eb0e79538c9ad58fcb10"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v6-authority.json",
      "mode": "100644",
      "bytes": 69903,
      "sha256": "b75b10d8ef5502d875aafb9ad11a850172fa232e99d6b832d657d00c7be27cda",
      "gitBlob": "b9cda65fd6a95243f6702e9a9a1350905c900cd0"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v7-authority.json",
      "mode": "100644",
      "bytes": 77152,
      "sha256": "c863c74e01d84c554c0a787f0f498acfd00e5ab19ca98a8b77961e80cb4df975",
      "gitBlob": "b21e65533b063c06abf6155fc1d34ed81966d344"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v8-authority.json",
      "mode": "100644",
      "bytes": 87315,
      "sha256": "6d329aefbf7ecc5be17e2203c8c98a09d3b437b9247964c02c52f36620fe355d",
      "gitBlob": "ee8ebeb04720e2204c9a79792299113fa113a958"
    },
    {
      "path": ".agent/import-integration-successor/history/registered-v9-authority.json",
      "mode": "100644",
      "bytes": 105318,
      "sha256": "22648ddc7258532d9ffe724e1b664881e3418e0cdd3fab0ad6977554b3b5ed8f",
      "gitBlob": "c312179abe54ccfc3e57241e33cdc2506cf69dc1"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-sophia-fix-001.json",
      "mode": "100644",
      "bytes": 7226,
      "sha256": "76f51c8e17161e7d98bbe691346aa622437851d284c0084dafd23e44bb1b6c7b",
      "gitBlob": "974c32d496170d54f745684383a3a109a4c5c782"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v10.json",
      "mode": "100644",
      "bytes": 2444,
      "sha256": "0892f78b788fe23c50f2934f7115f19ef8128a3160c0d58b3ff18519a25556f1",
      "gitBlob": "058e3040f43d848a71bb13b4185865df92a0d5e0"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v11.json",
      "mode": "100644",
      "bytes": 4208,
      "sha256": "a83b53d8655274c3fe5013701753c118887709df86bbaaac9cbeca75bc4a71de",
      "gitBlob": "2ca6c45f6b4d4dc29dd7e82c6fd502e81d55d7d5"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v12.json",
      "mode": "100644",
      "bytes": 1350,
      "sha256": "77d114feb5d92e1467b1a2d8d74e4680fddd1b27765d964e5309cc26b13d9e71",
      "gitBlob": "27becd260f4ba3742bc2a484c1d09120883a9fc8"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v13.json",
      "mode": "100644",
      "bytes": 1000,
      "sha256": "c08459864ad711b1b9a7a2c996781826122024b597523f842b2947e6dd9813b9",
      "gitBlob": "25007a003c3ff5a59e37788ec63eb3b9ca55d948"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v14.json",
      "mode": "100644",
      "bytes": 14839,
      "sha256": "d78b50360c307327ba1868b00dc1d874110825e5ab9f65e349a0b631658b9d07",
      "gitBlob": "8c7b09720aebee1c0640c276d719ded3ae66e8de"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v15-fix1.json",
      "mode": "100644",
      "bytes": 2201,
      "sha256": "7b0ad4f7757bbc4f8236b1d55a353cc203d9dac2d91792f08054686492beaad5",
      "gitBlob": "9963e2d8dbcbc8ed4b162f7c285b6228a761c4b9"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v15-rc-fix1.json",
      "mode": "100644",
      "bytes": 781,
      "sha256": "4a2d800f99c472a7481e35a057aae78d6906c92791ac7b2fdd4aebf2465b9d60",
      "gitBlob": "c9ad7f65ea00202b06bef9adaf4103f1cac8563a"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v15-rc.json",
      "mode": "100644",
      "bytes": 57271,
      "sha256": "f49d3e2aae261a78fe636f3de8b40cc8e86e81f2478bb80cbe2fc2e5c6c87d4f",
      "gitBlob": "bf05a325cfee4f25787ee7268b28cbe11c622960"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v15.json",
      "mode": "100644",
      "bytes": 28688,
      "sha256": "6db0f8bbd1b3fbc554b6c0995056126fa249f819e2a58908a4f3cd4425077f4b",
      "gitBlob": "2c0340e18d10cdb4cf1f4400c104a7d81f7f2c38"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v3.json",
      "mode": "100644",
      "bytes": 2047,
      "sha256": "c93aab36eef358c8612ba34cc095be6df143f0e6e2451cdd2bb0a97c3ff68c8a",
      "gitBlob": "800028c77fadf7954b4a39fac381054fe39e3cf2"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v4.json",
      "mode": "100644",
      "bytes": 12226,
      "sha256": "7c842af0997a641790acf20cf36d5e6fa42e62c03a22fab5ac6575fcf8b66c3f",
      "gitBlob": "7815a379f7d71e24c50531325491452ca78fe56f"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v5.json",
      "mode": "100644",
      "bytes": 789,
      "sha256": "700a81567e9484581b7effd48064d41139180ae0c7b8e2d0bf7895f4d7c6610f",
      "gitBlob": "2038959eeddc92769de7bb4018d5dd444b74b412"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v6.json",
      "mode": "100644",
      "bytes": 7081,
      "sha256": "fd4135edda92f6490b2a881b6268ed1e8c30556027cdb944697ac5e43d88dcfc",
      "gitBlob": "f8a7b5c2dcc765b71e42ea75ef9254c7eccf0f43"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v7.json",
      "mode": "100644",
      "bytes": 3543,
      "sha256": "255191931e806b57c4895f58b8137023c4a4b75afa5f5b998b1e57861c2c969e",
      "gitBlob": "8be1dd0ff75e172575d9d8a250b0122c956be6dc"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v8.json",
      "mode": "100644",
      "bytes": 2883,
      "sha256": "0c88902ba51b2a46aa6145ff9a653358f903cc3834519cfe11b62207a73bdcd3",
      "gitBlob": "d2ff9cb7c0b822ab29f38ab416c3e1583ffffe9b"
    },
    {
      "path": ".agent/import-integration-successor/history/registration-v9.json",
      "mode": "100644",
      "bytes": 5614,
      "sha256": "199a3e27b4da7ec0e1d6444723849a4255ef7ab431b64d1d595c04fbc87515d7",
      "gitBlob": "11933ee6296be57c93549d7f5d5bc7ba454aad9a"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-sophia-fix-001.json",
      "mode": "100644",
      "bytes": 76445,
      "sha256": "90113a6214f7deed808004d61f660bc9eadfac6a44ff65c00fc3766e1f9032fb",
      "gitBlob": "89615c6ce90bd04520f3e1e00d61037f6dd9dce9"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v10.json",
      "mode": "100644",
      "bytes": 28464,
      "sha256": "d504db91f416d19617732626f11a49248fa787548f80879a1b67ae65e7933510",
      "gitBlob": "3fe995615e061dbe151133707e4269e4a69708ec"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v11.json",
      "mode": "100644",
      "bytes": 29461,
      "sha256": "5cb4b4af4837ac72b31a008dac8025a6c14d33e48d2f3d47a4fffade953d4fb4",
      "gitBlob": "af69823e9500554354b24ebd88f9e4101057908c"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v12.json",
      "mode": "100644",
      "bytes": 29713,
      "sha256": "e2a59ba6fa725037ff129f3ede5aa818017c68b56cd8a877041ca9ea1f540d78",
      "gitBlob": "603b3f9771a6d963b5a478ae87788267808c296e"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v13.json",
      "mode": "100644",
      "bytes": 29713,
      "sha256": "3f81513a788c69405ac55552aa41802b005c96421da455b21dcbb75addc912b1",
      "gitBlob": "8fbe12abcf1f896c8edffe0b25c8b87789523984"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v14.json",
      "mode": "100644",
      "bytes": 37362,
      "sha256": "9490b17660d8a11a2c36230f4ee094172885bc8d5a9422c6bf007ceecef4726d",
      "gitBlob": "748c94bf1b85c0b7f492654367bd68512707e40c"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v15-fix1.json",
      "mode": "100644",
      "bytes": 55543,
      "sha256": "be15ae782f28b737d0d1932e45a01520cbacc240203e73e9458e4d43dbf8446b",
      "gitBlob": "97e0d6cd8db4ae47adebc97a76fad5d2e31880f2"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v15-rc-fix1.json",
      "mode": "100644",
      "bytes": 76197,
      "sha256": "953eeab33197f8dda5aa290055f64ca64f37d8aa48e6f05387b7616f076c10af",
      "gitBlob": "2d56e517abf2a925492bbdf58c0f37f99bf9c55d"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v15-rc.json",
      "mode": "100644",
      "bytes": 75940,
      "sha256": "ef55b4e5073b4598534e4ed3effb604dcadb4a5b9c58ac3957843cb98fa76ea4",
      "gitBlob": "2ffb40fbbeb617a53a0812edd8de61ccc648c64c"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v15.json",
      "mode": "100644",
      "bytes": 55543,
      "sha256": "5bfb7cf31eb0a8b3303873b4dfb18b850ada50eb9029902dfe2ad4efac5fed8a",
      "gitBlob": "3e53409f8582d24c80bb8598e7d6aab6d87cb429"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v2.json",
      "mode": "100644",
      "bytes": 11571,
      "sha256": "3c1c83bed64fc6036e34736535ca9aae4bcde42bb8a0ed4a2e79483fdb031f85",
      "gitBlob": "131a52da3c3cb44985471849d65a059b7a156390"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v3.json",
      "mode": "100644",
      "bytes": 11571,
      "sha256": "cf5cd3fca02386e78ba1ecf6ee308bb70557793314bd4e5191dc4bf1d7efd5ec",
      "gitBlob": "b43ade78a0eb1a68d17738f348387c120afbc331"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v4.json",
      "mode": "100644",
      "bytes": 16877,
      "sha256": "38a0b47d4ad79e3b8ed27fc3c1635120c562521ba54edebfe40a2635012f1061",
      "gitBlob": "182104fae5318992bc89f1a0d41920df7c48978f"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v5.json",
      "mode": "100644",
      "bytes": 16937,
      "sha256": "23236783e8a7780e36286367bed1e9b10bdccc33126438a6728ad2f971bc3f7a",
      "gitBlob": "95cea2fc76a8993d626512416406f19ae5a137b0"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v6.json",
      "mode": "100644",
      "bytes": 20280,
      "sha256": "5f36b1c78c437459d24050677f623f52f0df1312bd028d3349a295dd31e37dba",
      "gitBlob": "afe0243ac309370acd9002a916b87bcb6b55d49f"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v7.json",
      "mode": "100644",
      "bytes": 22061,
      "sha256": "99b20d09c405ffc1276d4d8d8cb2779ae6798a32794d156691b0a39d3465e064",
      "gitBlob": "d2a3055ddca00dca59b5893defb36ba58df0c8b5"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v8.json",
      "mode": "100644",
      "bytes": 23795,
      "sha256": "81e555bf5432e9dfe0ede14f9ab711e9ea29fb1b9592635f76618b9b9afa209f",
      "gitBlob": "a31435f5c98d9ecf0a5b2f1f0abaa4e57dcd68f4"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source-v9.json",
      "mode": "100644",
      "bytes": 27021,
      "sha256": "6619fd2db39504c5452cd1f15bfb4b33eefd52bc9841a2861faf35eb44d405bd",
      "gitBlob": "bd23c700cb2563ed89d11568a0c6579bf39fd0a6"
    },
    {
      "path": ".agent/import-integration-successor/history/reviewed-source.json",
      "mode": "100644",
      "bytes": 9278,
      "sha256": "3d4dc736b9560b544ee4fc134b1db803cc52654af4608cb326f8611177d94bdd",
      "gitBlob": "15a8dca3f881bb288afb6740452fd909a2b41d2f"
    },
    {
      "path": ".agent/import-integration-successor/history/superseded-v4.json",
      "mode": "100644",
      "bytes": 1833,
      "sha256": "30bc690eef1a9e83bd7bb42fdcd53bb1fe7eb7f2be72f9279b8b4b309832e652",
      "gitBlob": "63c51d5d316fe559f82866e0e70afd56edf121c2"
    },
    {
      "path": ".agent/import-integration-successor/history/superseded-v6.json",
      "mode": "100644",
      "bytes": 1137,
      "sha256": "3bf11c886624809c4fdcd3d4c986957bbe00a8790b356d291ec4fe1ab0c9dc28",
      "gitBlob": "117763f0573ad5df377b6aac63eb88bebf157e57"
    },
    {
      "path": ".agent/import-integration-successor/history/supersession-v7.json",
      "mode": "100644",
      "bytes": 1988,
      "sha256": "a52b9c1ea17fbef1acecb2617add66931751766524aa03986e4e508fe043db54",
      "gitBlob": "619ce97fba3ca1816a5f38f2df38eebfe3a69bee"
    },
    {
      "path": "docs/import-integration-checkpoint.md",
      "mode": "100644",
      "bytes": 4028,
      "sha256": "85272aa2d53aa93493fefd11517ca8f85ec76b8c0967ccbcaddad096f5a08109",
      "gitBlob": "5c958bc49871bd0bc27fd179ddc397cd88f7722d"
    },
    {
      "path": "scripts/import-integration-successor.py",
      "mode": "100644",
      "bytes": 28315,
      "sha256": "ba58abf3f976d552b92c5a833581a213a30d11d2be3f306411d7bb3722623e50",
      "gitBlob": "2164e0ac4df4be670ec7fefeb1a6ed0422e44004"
    },
    {
      "path": "tests/import-integration-successor.test.ts",
      "mode": "100644",
      "bytes": 16936,
      "sha256": "b9117079f43cce8a273f1472e866030bc7e39723f5bfd496a34b114cdcefc1c0",
      "gitBlob": "a673938c5213dba5aecfbcad8005671f11e7f1b3"
    }
  ],
  "releasedTests": {
    "tests/accounts-1440-successor.test.ts": {
      "sourceSha256": "b7241ef249f6ab8fc2727dca900707dac51165c8836c3aa855e7bced816331b2",
      "leafNames": [
        "current-release authentication plus original whole-file replay: tests/accounts-1440-successor.test.ts"
      ]
    },
    "tests/accounts-grid-successor.test.ts": {
      "sourceSha256": "4d2a32085f2938beec9603fae93c6025ca5fd3797b6034694b1ce2a6711a3430",
      "leafNames": [
        "current-release authentication plus original whole-file replay: tests/accounts-grid-successor.test.ts"
      ]
    },
    "tests/accounts-name-successor.test.ts": {
      "sourceSha256": "0ca73f25ec4b4da5df67c76b961a172121a7738c9d818e1c6f208945454bb4ea",
      "leafNames": [
        "current-release authentication plus original whole-file replay: tests/accounts-name-successor.test.ts"
      ]
    },
    "tests/checkpoint-storage-successor.test.ts": {
      "sourceSha256": "18c1c4e5934ea1429027d72bf4b36fe427201cd0231b593a4a8a723ed78bbcf0",
      "leafNames": [
        "current-release authentication plus original whole-file replay: tests/checkpoint-storage-successor.test.ts"
      ]
    },
    "tests/release-change-successor.test.ts": {
      "sourceSha256": "82f7a06639bcd9954bf7cec98d1636e23126283fe197baf31ce6dd248a0104ab",
      "leafNames": [
        "authenticates the unmodified approved current closure before any negative control",
        "rejects tampering in every continued, added and inherited file at the implicated path",
        "accepts only the four named new assets with original0600 or portable0644 permissions",
        "rejects changed new helper and both identical literal authorities",
        "rejects valid JSON authority scope and continued-row mutations against the closed literal",
        "keeps large authority, serialized-string and inverse mismatch diagnostics bounded",
        "rejects same-length mutation of a small pinned source at the SHA256 check",
        "rejects private, traversal, duplicate, metadata and embedded predecessor corruption",
        "authenticates binary-safe inverse content against exact original bytes rather than a supplied old hash",
        "requires actual ENOENT for removals and all 42 excluded preview sources",
        "rejects unlisted source deletion and a new undeclared source without excluding application trees",
        "authentic capture receipts reject forged argv, events, summaries, source, reporter and tree",
        "renders current list/card state, long names, archive state, real rules and account-local zero versus unavailable money"
      ]
    },
    "tests/trade-overview-presentation-successor.test.ts": {
      "sourceSha256": "f25574e0295dced62da5bb8609f37748ad7e8ac2f63530228a99c1885c2bd728",
      "leafNames": [
        "current-release authentication plus original whole-file replay: tests/trade-overview-presentation-successor.test.ts"
      ]
    },
    "tests/trades-f08-successor.test.ts": {
      "sourceSha256": "934657ea0f09824398c159e648e37842d918551f876bd63c5f8d64d0245f98c7",
      "leafNames": [
        "current-release authentication plus original whole-file replay: tests/trades-f08-successor.test.ts"
      ]
    },
    "tests/trades-f12-successor.test.ts": {
      "sourceSha256": "e2451a170272eb6ae4a898ab62ba1c99597f35599406c89d99839be9b191e5c0",
      "leafNames": [
        "current-release authentication plus original whole-file replay: tests/trades-f12-successor.test.ts"
      ]
    },
    "tests/trades-r8-successor.test.ts": {
      "sourceSha256": "fe35df5f7151870b761012d79dd82b96e39c62c960676cdf0653129cf2efa808",
      "leafNames": [
        "current-release authentication plus original whole-file replay: tests/trades-r8-successor.test.ts"
      ]
    }
  },
  "pendingAcceptance": [],
  "helperSha256": "2ae53e1a3bde2eb73459f058c985b8a89a8a7baa93422f3213e88089ee5c1964"
};
// END IMPORT INTEGRATION LITERAL
