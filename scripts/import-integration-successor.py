#!/usr/bin/env python3
"""sophia-fix-001 successor step. Explicit offline preparation for the new, not-yet-accepted import successor only.
Never executes tests or changes historical evidence. Refuses approved source drift.
"""
import argparse,base64,hashlib,json,os,re,stat,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
BASE='4ccc7217dc145b19af768dc6c7c6eb2df33421c5'
TREE='b4f3470c56d82bdf3813b6d6c09a577b7775ad33'
APPROVED='90113a6214f7deed808004d61f660bc9eadfac6a44ff65c00fc3766e1f9032fb' # sophia-fix-001: reviewed-source-sophia-fix-001 sha256 printed by `inventory`, here and in the helper
PREFIX='.agent/import-integration-successor/'
HELPER='tests/helpers/import-integration-successor.ts'
FIXTURE='tests/fixtures/import-integration-successor-hashes.json'
AUTHORITY=PREFIX+'AUTHORITY.json'
SELF={HELPER,FIXTURE,AUTHORITY}
OLD_SELF={'tests/helpers/release-change-successor.ts':'88868f7456478609344d906f1e69b20e73a57b31e0c24baebb58af3e43954cdf','tests/fixtures/release-change-successor-hashes.json':'841337e235e9367d809b98cdbd41125639428a5671ab1f8ee49cfe4e2a41aac3','.agent/release-change-successor/AUTHORITY.json':'841337e235e9367d809b98cdbd41125639428a5671ab1f8ee49cfe4e2a41aac3'}
TESTS=['tests/'+name+'-successor.test.ts' for name in ['accounts-1440','accounts-grid','accounts-name','checkpoint-storage','trade-overview-presentation','trades-f08','trades-f12','trades-r8']]+['tests/release-change-successor.test.ts']
REVIEWED=PREFIX+'history/reviewed-source-sophia-fix-001.json'
AUTHORIZATION=PREFIX+'history/authorization-sophia-fix-001.txt'
STATIC_ARTIFACTS=['docs/import-integration-checkpoint.md','scripts/import-integration-successor.py','tests/import-integration-successor.test.ts',REVIEWED,AUTHORIZATION,PREFIX+'history/reviewed-source.json',PREFIX+'history/authorization.txt',PREFIX+'history/reviewed-source-v2.json',PREFIX+'history/authorization-v2.txt',PREFIX+'history/registered-v2-authority.json',PREFIX+'history/registration-v3.json']
EXCEPTIONS={'public/brand/team-king-logo.webp','public/brand/team-nora-logo.webp','public/brand/team-sophia.webp','public/brand/team-theo-logo.webp'}
ARCHIVE='.agent/release-change-successor/history/pre-release-head.json.gz'
def sha(data):return hashlib.sha256(data).hexdigest()
def dumps(value):return json.dumps(value,ensure_ascii=False,indent=2)+'\n'
def safe(path):
 assert path and not path.startswith('/') and '\\' not in path and '\0' not in path,path
 assert all(p not in ('','.','..','.git','.next','node_modules') and not(p.startswith('.env') and p!='.env.example') and not re.search(r'credentials|service[-_]?account|firebase-adminsdk|\.pem$|\.tsbuildinfo$',p,re.I) for p in path.split('/')),path

def meta(path):
 safe(path);p=ROOT/path;s=p.lstat();assert stat.S_ISREG(s.st_mode) and not p.is_symlink(),path
 permission=stat.S_IMODE(s.st_mode)
 if path in EXCEPTIONS:assert permission in (0o600,0o644),path;permission=0o644
 assert permission in (0o644,0o755),path
 h=hashlib.sha256();g=hashlib.sha1(('blob '+str(s.st_size)+'\0').encode())
 with p.open('rb') as f:
  while chunk:=f.read(1024*1024):h.update(chunk);g.update(chunk)
 return dict(path=path,mode='100'+format(permission,'o'),bytes=s.st_size,sha256=h.hexdigest(),gitBlob=g.hexdigest())
def metadata_bytes(path,data,mode='100644'):
 return dict(path=path,mode=mode,bytes=len(data),sha256=sha(data),gitBlob=hashlib.sha1(('blob '+str(len(data))+'\0').encode()+data).hexdigest())
def canonical(files):return sha(''.join(f"{f['path']}\t{f['mode']}\t{f['bytes']}\t{f['sha256']}\t{f['gitBlob']}\n" for f in files).encode())
def write(path,data):
 safe(path);p=ROOT/path;assert not p.exists() and not p.is_symlink(),(path,'new artifacts only, never overwrite')
 p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data if isinstance(data,bytes) else data.encode());p.chmod(0o644)
def paths():
 found=[]
 for directory,dirs,files in os.walk(ROOT,followlinks=False):
  local=Path(directory).relative_to(ROOT)
  if local==Path('.'):dirs[:]=[d for d in dirs if d not in ('.git','.next','node_modules')]
  for d in dirs:assert not (Path(directory)/d).is_symlink(),str(Path(directory)/d)
  for name in files:
   path=str(local/name)
   if name=='.DS_Store' or path in ('.git','.env.local','next-env.d.ts','tsconfig.tsbuildinfo'):continue
   safe(path);found.append(path)
 return sorted(found)
def dispatcher(file):
 name=('current integration authentication plus complete released controls: '+file) if file.endswith('/release-change-successor.test.ts') else ('current-release authentication plus original whole-file replay: '+file)
 return ('// Append-only current authentication; the complete released test is replayed unchanged.\n'
  'import { it } from "node:test";\n'
  'import { runReleasedTest } from "./helpers/import-integration-successor.ts";\n'
  f'it("{name}", async () => {{\n'
  f'  await runReleasedTest("{file}");\n'
  '});\n').encode()
def inverse(before,after):
 prefix=0
 while prefix<min(len(before),len(after)) and before[prefix]==after[prefix]:prefix+=1
 suffix=0
 while suffix<min(len(before),len(after))-prefix and before[len(before)-suffix-1]==after[len(after)-suffix-1]:suffix+=1
 return dict(prefixBytes=prefix,suffixBytes=suffix,oldMiddle=base64.b64encode(before[prefix:len(before)-suffix if suffix else len(before)]).decode(),newMiddle=base64.b64encode(after[prefix:len(after)-suffix if suffix else len(after)]).decode())
# ---- v6 successor step (IMPORT-INTEGRATION-REVIEW). v1-v5 history is retained byte-for-byte. ----
# Procedure: move AUTHORITY.json to history/registered-v5-authority.json, delete FIXTURE, write
# history/authorization-v6.txt + superseded-v6.json, commit; `inventory` (clean tree) writes reviewed-source-v6 + registration-v6, set APPROVED
# here and in the helper, commit; `seal` (clean tree) writes literal/FIXTURE/AUTHORITY; commit.
V3_REVIEWED=PREFIX+'history/reviewed-source-v3.json'
V3_AUTHORIZATION=PREFIX+'history/authorization-v3.txt'
V3_AUTHORITY=PREFIX+'history/registered-v3-authority.json'
V4_REVIEWED=PREFIX+'history/reviewed-source-v4.json'
V4_AUTHORITY=PREFIX+'history/registered-v4-authority.json'
REGISTRATION_V4=PREFIX+'history/registration-v4.json'
REGISTRATION_V5=PREFIX+'history/registration-v5.json'
V5_REVIEWED=PREFIX+'history/reviewed-source-v5.json'
V5_AUTHORITY=PREFIX+'history/registered-v5-authority.json'
REGISTRATION_V6=PREFIX+'history/registration-v6.json'
SUPERSEDED_V6=PREFIX+'history/superseded-v6.json'
SUPERSEDED_V4=PREFIX+'history/superseded-v4.json'
V6_REVIEWED=PREFIX+'history/reviewed-source-v6.json'
V6_AUTHORITY=PREFIX+'history/registered-v6-authority.json'
REGISTRATION_V7=PREFIX+'history/registration-v7.json'
EXTRA_V7=PREFIX+'history/supersession-v7.json'
V7_REVIEWED=PREFIX+'history/reviewed-source-v7.json'
V7_AUTHORITY=PREFIX+'history/registered-v7-authority.json'
REGISTRATION_V8=PREFIX+'history/registration-v8.json'
EXTRA_V8=PREFIX+'history/approvals-v8.json'
V8_REVIEWED=PREFIX+'history/reviewed-source-v8.json'
V8_AUTHORITY=PREFIX+'history/registered-v8-authority.json'
REGISTRATION_V9=PREFIX+'history/registration-v9.json'
EXTRA_V9=PREFIX+'history/approvals-v9.json'
V9_REVIEWED=PREFIX+'history/reviewed-source-v9.json'
V9_AUTHORITY=PREFIX+'history/registered-v9-authority.json'
REGISTRATION_V10=PREFIX+'history/registration-v10.json'
EXTRA_V10=PREFIX+'history/approvals-v10.json'
V10_REVIEWED=PREFIX+'history/reviewed-source-v10.json'
V10_AUTHORITY=PREFIX+'history/registered-v10-authority.json'
REGISTRATION_V11=PREFIX+'history/registration-v11.json'
EXTRA_V11=PREFIX+'history/approvals-v11.json'
V11_REVIEWED=PREFIX+'history/reviewed-source-v11.json'
V11_AUTHORITY=PREFIX+'history/registered-v11-authority.json'
REGISTRATION_V12=PREFIX+'history/registration-v12.json'
EXTRA_V12=PREFIX+'history/approvals-v12.json'
V12_REVIEWED=PREFIX+'history/reviewed-source-v12.json'
V12_AUTHORITY=PREFIX+'history/registered-v12-authority.json'
REGISTRATION_V13=PREFIX+'history/registration-v13.json'
EXTRA_V13=PREFIX+'history/approvals-v13.json'
V13_REVIEWED=PREFIX+'history/reviewed-source-v13.json'
V13_AUTHORITY=PREFIX+'history/registered-v13-authority.json'
REGISTRATION_V14=PREFIX+'history/registration-v14.json'
EXTRA_V14=PREFIX+'history/approvals-v14.json'
V14_REVIEWED=PREFIX+'history/reviewed-source-v14.json'
V14_AUTHORITY=PREFIX+'history/registered-v14-authority.json'
REGISTRATION_V15=PREFIX+'history/registration-v15.json'
EXTRA_V15=PREFIX+'history/approvals-v15.json'
V15_REVIEWED=PREFIX+'history/reviewed-source-v15.json'
V15_AUTHORITY=PREFIX+'history/registered-v15-authority.json'
REGISTRATION_V15_FIX1=PREFIX+'history/registration-v15-fix1.json'
EXTRA_V15_FIX1=PREFIX+'history/approvals-v15-fix1.json'
V15_FIX1_REVIEWED=PREFIX+'history/reviewed-source-v15-fix1.json'
V15_FIX1_AUTHORITY=PREFIX+'history/registered-v15-fix1-authority.json'
REGISTRATION_V15_RC=PREFIX+'history/registration-v15-rc.json'
EXTRA_V15_RC=PREFIX+'history/approvals-v15-rc.json'
V15_RC_REVIEWED=PREFIX+'history/reviewed-source-v15-rc.json'
V15_RC_AUTHORITY=PREFIX+'history/registered-v15-rc-authority.json'
REGISTRATION_V15_RC_FIX1=PREFIX+'history/registration-v15-rc-fix1.json'
EXTRA_V15_RC_FIX1=PREFIX+'history/approvals-v15-rc-fix1.json'
V15_RC_FIX1_REVIEWED=PREFIX+'history/reviewed-source-v15-rc-fix1.json'
V15_RC_FIX1_AUTHORITY=PREFIX+'history/registered-v15-rc-fix1-authority.json'
REGISTRATION_SOPHIA=PREFIX+'history/registration-sophia-fix-001.json'
EXTRA_SOPHIA=PREFIX+'history/approvals-sophia-fix-001.json'
SOPHIA_CHANGED={
 'app/app/support/actions.ts','components/app/support/SophiaAskForm.tsx',
 'lib/support/answer.ts','lib/support/copy.ts','lib/support/kb.ts',
 'lib/support/prompt.ts','lib/support/provider.ts','lib/support/service.ts',
 'tests/support-kb.test.ts','tests/support-popup-recovery.test.ts',
 'tests/support-provider.test.ts','tests/support-selector.test.ts',
}
PENDING={} # v6: TD01 pending acceptance closed; its bytes are pinned as an added source
PRESERVED={'history/reviewed-source.json':'3d4dc736b9560b544ee4fc134b1db803cc52654af4608cb326f8611177d94bdd','history/authorization.txt':'ac9a279cf8519f69ac0fbbbe24d30e42fa35bfdd4c3805da4bccbaf9267e3f03','history/reviewed-source-v2.json':'3c1c83bed64fc6036e34736535ca9aae4bcde42bb8a0ed4a2e79483fdb031f85','history/authorization-v2.txt':'a17d1089c550dd53da43efc3707a272fccac6bd47e43cc55a96cc751079bc120','history/registered-v2-authority.json':'672c7fb929228717311ba188839474ea2723293202967ae07e3643b5c9420f31','history/reviewed-source-v3.json':'cf5cd3fca02386e78ba1ecf6ee308bb70557793314bd4e5191dc4bf1d7efd5ec','history/authorization-v3.txt':'150813bc69a3b90374d0f4a6d0c81e5965e827f3ce576d72e60bcda84070b425','history/registration-v3.json':'c93aab36eef358c8612ba34cc095be6df143f0e6e2451cdd2bb0a97c3ff68c8a','history/registered-v3-authority.json':'7fe384bf43e3ec6c26b61475ab15911ef3a23fc10471bbb08e3ca5581834a360','history/reviewed-source-v4.json':'38a0b47d4ad79e3b8ed27fc3c1635120c562521ba54edebfe40a2635012f1061','history/authorization-v4.txt':'2d33acfb22db5e43e2164c44cfd0c3e0bf78272ddc8b8ed29ed5e1971f24a56d','history/registration-v4.json':'7c842af0997a641790acf20cf36d5e6fa42e62c03a22fab5ac6575fcf8b66c3f','history/superseded-v4.json':'30bc690eef1a9e83bd7bb42fdcd53bb1fe7eb7f2be72f9279b8b4b309832e652','history/registered-v4-authority.json':'c6b31937dd6c06aa2862389c6a69e3e1cb598eb8a16670af873e00b59d596f94','history/reviewed-source-v5.json':'23236783e8a7780e36286367bed1e9b10bdccc33126438a6728ad2f971bc3f7a','history/authorization-v5.txt':'396b5f3ab0a10c1a83cabe822f76da9c14616671ef0e25e12494f26d1e4373f3','history/registration-v5.json':'700a81567e9484581b7effd48064d41139180ae0c7b8e2d0bf7895f4d7c6610f','history/registered-v5-authority.json':'b50c8205fc231b59ba85dedf32fc8572655ba45609460092a19c79edc679cc0b','history/reviewed-source-v6.json':'5f36b1c78c437459d24050677f623f52f0df1312bd028d3349a295dd31e37dba','history/authorization-v6.txt':'6dff781ea65dd29e5fa07b3c02bc912129b50104e71098b35fdf3a7c06eeafaa','history/registration-v6.json':'fd4135edda92f6490b2a881b6268ed1e8c30556027cdb944697ac5e43d88dcfc','history/registered-v6-authority.json':'b75b10d8ef5502d875aafb9ad11a850172fa232e99d6b832d657d00c7be27cda','history/superseded-v6.json':'3bf11c886624809c4fdcd3d4c986957bbe00a8790b356d291ec4fe1ab0c9dc28','history/reviewed-source-v7.json':'99b20d09c405ffc1276d4d8d8cb2779ae6798a32794d156691b0a39d3465e064','history/authorization-v7.txt':'6da6d3fa634644519e631041afaea3ea0b438ffdc22678d1498e9c4bf08ac001','history/registration-v7.json':'255191931e806b57c4895f58b8137023c4a4b75afa5f5b998b1e57861c2c969e','history/registered-v7-authority.json':'c863c74e01d84c554c0a787f0f498acfd00e5ab19ca98a8b77961e80cb4df975','history/supersession-v7.json':'a52b9c1ea17fbef1acecb2617add66931751766524aa03986e4e508fe043db54','history/reviewed-source-v8.json':'81e555bf5432e9dfe0ede14f9ab711e9ea29fb1b9592635f76618b9b9afa209f','history/authorization-v8.txt':'b6cc8417236d4728c2a82f060066b106756b9c3d7a0049b983651e2ab1148a06','history/registration-v8.json':'0c88902ba51b2a46aa6145ff9a653358f903cc3834519cfe11b62207a73bdcd3','history/registered-v8-authority.json':'6d329aefbf7ecc5be17e2203c8c98a09d3b437b9247964c02c52f36620fe355d','history/approvals-v8.json':'96f08e5b77a9e9cd50d1843d481b484e3d44b04e97f5569bfe5f38dc47354864','history/reviewed-source-v9.json':'6619fd2db39504c5452cd1f15bfb4b33eefd52bc9841a2861faf35eb44d405bd','history/authorization-v9.txt':'c4f7a384c1559bc72a9dcd095280a8f233de4fdd35ba0572ee6ebcb36194e43b','history/registration-v9.json':'199a3e27b4da7ec0e1d6444723849a4255ef7ab431b64d1d595c04fbc87515d7','history/registered-v9-authority.json':'22648ddc7258532d9ffe724e1b664881e3418e0cdd3fab0ad6977554b3b5ed8f','history/approvals-v9.json':'ad0d3176059c607d4002c76e75131b5677f7985c4a76ac32f4ca13635be966cf','history/reviewed-source-v10.json':'d504db91f416d19617732626f11a49248fa787548f80879a1b67ae65e7933510','history/authorization-v10.txt':'3bafc5574776472da4da64a300678edc4b2cf9abe3c0b63f1af577bc3945c7c8','history/registration-v10.json':'0892f78b788fe23c50f2934f7115f19ef8128a3160c0d58b3ff18519a25556f1','history/registered-v10-authority.json':'c13a3e83ff8b33a3af926efcb8de0b2ebdf4425156c7c3b4c8051733c023a713','history/approvals-v10.json':'d34b6ee7aa03b1af435d8ba979e250f16b6f536169237db4634383208943448c','history/reviewed-source-v11.json':'5cb4b4af4837ac72b31a008dac8025a6c14d33e48d2f3d47a4fffade953d4fb4','history/authorization-v11.txt':'f75c6d316f5accf36896a4f2b7ee9d27c955c0f58d3ca6fafeb37cd96167a25f','history/registration-v11.json':'a83b53d8655274c3fe5013701753c118887709df86bbaaac9cbeca75bc4a71de','history/registered-v11-authority.json':'097a1e70fe5d57e5d6e35ca62fac30541b0016f40e7a5c4bb839c5065485720d','history/approvals-v11.json':'82e0230e97d6da4f958c283b0234a856d731107b735f2ece49caa434821d21b4','history/reviewed-source-v12.json':'e2a59ba6fa725037ff129f3ede5aa818017c68b56cd8a877041ca9ea1f540d78','history/authorization-v12.txt':'6245824c6e740b7fc40bb067b614fa582e75e0ebacbf954e3bd554926522c8e4','history/registration-v12.json':'77d114feb5d92e1467b1a2d8d74e4680fddd1b27765d964e5309cc26b13d9e71','history/registered-v12-authority.json':'eeb1e8f4210d58bd4d19d96e6db8c1678eb5624d60b7230a8f46a16276eb49b7','history/approvals-v12.json':'5e2e7b71c69e9ba586d30e93265a13b2ceee4f32e01d9c83263fe7d5d2b0bf4e','history/reviewed-source-v13.json':'3f81513a788c69405ac55552aa41802b005c96421da455b21dcbb75addc912b1','history/authorization-v13.txt':'59b48a9526677886273bc99ce5c70cd270561f77de2f666a01c733da2f541fc7','history/registration-v13.json':'c08459864ad711b1b9a7a2c996781826122024b597523f842b2947e6dd9813b9','history/registered-v13-authority.json':'f3659efef7a5d985ec24db7acf8d9509014ee7d79a26efee64b4d42cfe7e8cb9','history/approvals-v13.json':'91b1c10fda8d47ec6670a5beec42ac57cecdcc20eab5f58e8ee2051571b22718','history/reviewed-source-v14.json':'9490b17660d8a11a2c36230f4ee094172885bc8d5a9422c6bf007ceecef4726d','history/authorization-v14.txt':'82cf23324ed02e2faba734dedd20d79cfb68b65321e87632fd932b9b5b438400','history/registration-v14.json':'d78b50360c307327ba1868b00dc1d874110825e5ab9f65e349a0b631658b9d07','history/registered-v14-authority.json':'0f2b67baf2a1cdf0b38f2748f60fec9f9528d6f603574c0787258ea508b6530a','history/approvals-v14.json':'82a1f2ceb64be3bcf9b990e172ea6c22785639f58431d51ae872a78807a69526','history/reviewed-source-v15.json':'5bfb7cf31eb0a8b3303873b4dfb18b850ada50eb9029902dfe2ad4efac5fed8a','history/authorization-v15.txt':'0b35b5ef0a3d2f5521d70703ed6830144e1688df206b05c0c8ee644c519307e8','history/registration-v15.json':'6db0f8bbd1b3fbc554b6c0995056126fa249f819e2a58908a4f3cd4425077f4b','history/registered-v15-authority.json':'79d79129d63a325f12c0ada59610715a737d60d2b3a08b74442b609befc53d43','history/approvals-v15.json':'2c44a458a50f60fcaaa4a5f339bd271c62db39b4a43242ae3e0d63504680b260'}
PRESERVED.update({
 'history/reviewed-source-v15-fix1.json':'be15ae782f28b737d0d1932e45a01520cbacc240203e73e9458e4d43dbf8446b',
 'history/authorization-v15-fix1.txt':'6b3e0ed1ccaee5cd500877a9b51ecd1bbb9e31d5a9b94c41d8f32579ad8d8358',
 'history/registration-v15-fix1.json':'7b0ad4f7757bbc4f8236b1d55a353cc203d9dac2d91792f08054686492beaad5',
 'history/approvals-v15-fix1.json':'3279ea171e047d81121aac0e01cb9c4f3d2be948c6a64f150a36e731337eefe3',
 'history/registered-v15-fix1-authority.json':'1f2de76f987d5d1b18de9dca9f5433dce77b787dd579285ef40e67e2776af06e',
})
PRESERVED.update({
 'history/reviewed-source-v15-rc.json':'ef55b4e5073b4598534e4ed3effb604dcadb4a5b9c58ac3957843cb98fa76ea4',
 'history/authorization-v15-rc.txt':'80b9a72ede169074dd9a910976171892f68bfb9f3cc675c89ac3ab109abd781d',
 'history/registration-v15-rc.json':'f49d3e2aae261a78fe636f3de8b40cc8e86e81f2478bb80cbe2fc2e5c6c87d4f',
 'history/approvals-v15-rc.json':'1fc95fde52505fc3b46a83607bfdb701160cd051651ea7bffe76e580ce8005f0',
 'history/registered-v15-rc-authority.json':'33e66fead27fa0a946bd7214b86343873575564e00b65fbf666ae5c1512cb32d',
})
PRESERVED.update({
 'history/reviewed-source-v15-rc-fix1.json':'953eeab33197f8dda5aa290055f64ca64f37d8aa48e6f05387b7616f076c10af',
 'history/authorization-v15-rc-fix1.txt':'acd84ec3fae39c1636fc970b4affd4546bf9b3c0523797c8a1f3554255f1e5c4',
 'history/registration-v15-rc-fix1.json':'4a2d800f99c472a7481e35a057aae78d6906c92791ac7b2fdd4aebf2465b9d60',
 'history/approvals-v15-rc-fix1.json':'1c2b9b5e2fb841dba33f0980422ece2ebee7925a4e4c076afa1360c8413e3b41',
 'history/registered-v15-rc-fix1-authority.json':'3219bbec08424dfb8e4a5d25a3023ec4ab055b51b51e6ead51c33d6308b26679',
})
HISTORY_ARTIFACTS=[PREFIX+name for name in PRESERVED]+[REGISTRATION_SOPHIA,EXTRA_SOPHIA]
STATIC_ARTIFACTS=sorted(set(['docs/import-integration-checkpoint.md','scripts/import-integration-successor.py','tests/import-integration-successor.test.ts',REVIEWED,AUTHORIZATION]+HISTORY_ARTIFACTS))
def write_same(path,data):
 data=data if isinstance(data,bytes) else data.encode();p=ROOT/path
 if p.exists():assert p.read_bytes()==data,(path,'content-addressed artifact differs');return
 write(path,data)
def released():
 for path,pin in OLD_SELF.items():assert meta(path)['sha256']==pin,(path,'immutable historical self')
 old=json.loads((ROOT/'tests/fixtures/release-change-successor-hashes.json').read_bytes())
 old_self=[meta(path) for path in sorted(OLD_SELF)]
 basefiles=sorted(old['unchanged']+[r['current'] for r in old['continued']]+old['added']+old_self,key=lambda f:f['path'])
 basemap={f['path']:f for f in basefiles};assert len(basemap)==len(basefiles)
 listing={}
 for line in subprocess.check_output(['git','ls-tree','-rz','--full-tree',BASE],cwd=ROOT).split(b'\0'):
  if not line:continue
  header,name=line.split(b'\t',1);mode,kind,blob=header.decode().split();assert kind=='blob';listing[name.decode()]={'mode':mode,'gitBlob':blob}
 assert set(basemap)-set(listing)=={ARCHIVE} and not(set(listing)-set(basemap)),'exact released tree plus sole authentic external archive'
 for path,row in listing.items():assert row=={k:basemap[path][k] for k in ('mode','gitBlob')},(path,'old pins must authenticate exact released Git tree')
 return basefiles,basemap,old_self
def v3_diffs():
 """Inverse diffs referenced by every retained prior authority (v3, v4)."""
 return sorted({r['inverse']['path'] for a in (V3_AUTHORITY,V4_AUTHORITY,V5_AUTHORITY,V6_AUTHORITY,V7_AUTHORITY,V8_AUTHORITY,V9_AUTHORITY,V10_AUTHORITY,V11_AUTHORITY,V12_AUTHORITY,V13_AUTHORITY,V14_AUTHORITY,V15_AUTHORITY,V15_FIX1_AUTHORITY,V15_RC_AUTHORITY,V15_RC_FIX1_AUTHORITY) for r in json.loads((ROOT/a).read_bytes())['continued']})
# Nothing tracked or untracked may be dirty. v6 (Owen follow-up 1): gitignored files are refused too, except this exact allowlist.
CLEAN_ALLOWLIST=()
IGNORED_ALLOWLIST_DIRS=('node_modules/','.next/')
IGNORED_ALLOWLIST_FILES=('next-env.d.ts','tsconfig.tsbuildinfo')
IGNORED_ARCHIVE=re.compile(r'\.agent/(?:[^/]+/)+history/[^/]+\.json\.gz')
def ignored_allowed(path):
 return path in IGNORED_ALLOWLIST_FILES or any(path.startswith(d) for d in IGNORED_ALLOWLIST_DIRS) or IGNORED_ARCHIVE.fullmatch(path) is not None
def assert_clean(root):
 out=subprocess.check_output(['git','status','--porcelain','--untracked-files=all'],cwd=root).decode()
 dirty=[l for l in out.splitlines() if l and not any(l[3:].startswith(a) for a in CLEAN_ALLOWLIST)]
 assert not dirty,'dirty tree: commit or remove before inventory/seal: '+'; '.join(dirty[:10])
 ls=lambda *extra:[p for p in subprocess.check_output(['git','ls-files','--others','--ignored','--exclude-standard','-z',*extra],cwd=root).decode().split('\0') if p]
 refused=[]
 for p in ls('--directory'):
  if ignored_allowed(p):continue
  # v7: a worktree's node_modules may be a symlink to a dependency directory; git lists it without a trailing slash.
  if p=='node_modules' and (Path(root)/p).is_symlink() and (Path(root)/p).resolve().is_dir():continue
  # A collapsed ignored directory outside the allowlist dirs is expanded so each file is judged individually.
  refused+=[f for f in ls('--',p) if not ignored_allowed(f)] if p.endswith('/') else [p]
 assert not refused,'ignored file outside allowlist: '+'; '.join(sorted(refused)[:10])
 return subprocess.check_output(['git','rev-parse','HEAD'],cwd=root).decode().strip()
def inventory(basemap):
 layer=set(STATIC_ARTIFACTS)|SELF|set(PENDING)|set(TESTS)|set(v3_diffs())
 rows=[]
 for path in paths():
  if path in layer or path.startswith(PREFIX+'diffs/'):continue
  if path in basemap and meta(path)==basemap[path]:continue
  if path==ARCHIVE:continue
  rows.append(meta(path))
 for r in rows:
  if r['path'] in basemap:assert not r['path'].startswith('.agent/') and not r['path'].startswith('tests/fixtures/'),(r['path'],'historical evidence immutable')
 return [{**r,'mode':r['mode'][3:]} for r in rows]
def main():
 parser=argparse.ArgumentParser();parser.add_argument('mode',choices=['inventory','seal']);args=parser.parse_args()
 head=assert_clean(ROOT)
 assert subprocess.run(['git','merge-base','--is-ancestor',BASE,'HEAD'],cwd=ROOT).returncode==0,'released base must be an ancestor of HEAD'
 assert subprocess.check_output(['git','rev-parse',BASE+'^{tree}'],cwd=ROOT).decode().strip()==TREE
 for name,pin in PRESERVED.items():assert meta(PREFIX+name)['sha256']==pin,(name,'immutable registration history')
 basefiles,basemap,old_self=released()
 for path in TESTS:assert (ROOT/path).read_bytes()==dispatcher(path),(path,'exact minimal dispatcher required')
 for path,entry in PENDING.items():
  p=ROOT/path;assert p.is_file() and not p.is_symlink() and path not in basemap,(path,'pending acceptance file')
 files=inventory(basemap)
 if args.mode=='inventory':
  assert not (ROOT/REVIEWED).exists() and not (ROOT/REGISTRATION_SOPHIA).exists(),'sophia-fix-001 inventory already written'
  reviewed=dict(version=1,baseCommit=BASE,headCommit=head,files=files);data=dumps(reviewed).encode()
  prior=json.loads((ROOT/V15_RC_FIX1_REVIEWED).read_bytes());before={f['path']:f for f in prior['files']};after={f['path']:f for f in files}
  changes=[dict(path=p,before=before.get(p),after=after.get(p)) for p in sorted(set(before)|set(after)) if before.get(p)!=after.get(p)]
  assert {c['path'] for c in changes}==SOPHIA_CHANGED,'sophia-fix-001: only twelve approved source paths may change'
  write(REVIEWED,data)
  write(REGISTRATION_SOPHIA,dumps(dict(version=1,previousAuthoritySha256=PRESERVED['history/registered-v15-rc-fix1-authority.json'],previousSourceSha256=PRESERVED['history/reviewed-source-v15-rc-fix1.json'],currentSourceSha256=sha(data),headCommit=head,changes=changes,pendingAcceptance=[dict(path=p,**e) for p,e in sorted(PENDING.items())])))
  print(json.dumps(dict(state='sophia-fix-001-inventory-written',reviewedPaths=len(files),reviewedSha256=sha(data),headCommit=head,registrationSha256=meta(REGISTRATION_SOPHIA)['sha256'],changes=len(changes),changed=[c['path'] for c in changes]),indent=2));return
 reviewed_bytes=(ROOT/REVIEWED).read_bytes();assert sha(reviewed_bytes)==APPROVED,'approved sophia-fix-001 source manifest bytes changed (set APPROVED after inventory)'
 reviewed=json.loads(reviewed_bytes);assert reviewed==dict(version=1,baseCommit=BASE,headCommit=reviewed.get('headCommit'),files=files),'approved source drift: STOP, do not repin'
 assert re.fullmatch(r'[0-9a-f]{40}',reviewed['headCommit'] or '') and subprocess.run(['git','merge-base','--is-ancestor',reviewed['headCommit'],head],cwd=ROOT).returncode==0,'inventory HEAD must be an ancestor of seal HEAD'
 source={f['path']:{**f,'mode':'100'+f['mode']} for f in files}
 continued_paths=sorted(set(source)&set(basemap)|set(TESTS));added_paths=sorted(set(source)-set(basemap))
 for row in basefiles:
  if row['path'] not in continued_paths:assert meta(row['path'])==row,(row['path'],'historical/released bytes changed')
 assert not (ROOT/FIXTURE).exists() and not (ROOT/AUTHORITY).exists(),'refuse existing authority overwrite'
 continued=[];artifacts={path:meta(path) for path in STATIC_ARTIFACTS+v3_diffs()};released_tests={}
 for path in continued_paths:
  before=subprocess.check_output(['git','show',BASE+':'+path],cwd=ROOT);assert metadata_bytes(path,before,basemap[path]['mode'])==basemap[path]
  current=meta(path);delta=dumps(inverse(before,(ROOT/path).read_bytes())).encode();name=PREFIX+'diffs/'+sha(delta)+'.json';write_same(name,delta);diff=meta(name);artifacts[name]=diff;continued.append(dict(before=basemap[path],current=current,inverse=diff))
  if path in TESTS:
   leaves=re.findall(r'^it\("([^"\n]+)"',before.decode(),re.M);assert len(leaves)==(13 if path=='tests/release-change-successor.test.ts' else 1),(path,'complete released leaf names');released_tests[path]=dict(sourceSha256=sha(before),leafNames=leaves)
 artifacts=[artifacts[p] for p in sorted(artifacts)]
 code=(ROOT/HELPER).read_text();begin='// BEGIN IMPORT INTEGRATION LITERAL\n';end='// END IMPORT INTEGRATION LITERAL\n';assert code.count(begin)==1 and code.count(end)==1;start=code.index(begin);finish=code.index(end);normalized=code[:start]+'// IMPORT INTEGRATION SELF REFERENCE\n'+code[finish+len(end):]
 pins=dict(version=1,base=dict(commit=BASE,gitTree=TREE,count=len(basefiles),closureSha256=canonical(basefiles),self=old_self),reviewedSource=meta(REVIEWED),authorization=meta(AUTHORIZATION),continued=continued,added=[source[path] for path in added_paths],artifacts=artifacts,releasedTests={path:released_tests[path] for path in sorted(released_tests)},pendingAcceptance=[dict(path=p,**e) for p,e in sorted(PENDING.items())],helperSha256=sha(normalized.encode()))
 literal='export const IMPORT_INTEGRATION_PINS:IntegrationPins = '+json.dumps(pins,ensure_ascii=False,indent=2)+';\n'
 (ROOT/HELPER).write_text(code[:start]+begin+literal+end+code[finish+len(end):]);(ROOT/HELPER).chmod(0o644)
 write(FIXTURE,dumps(pins));write(AUTHORITY,dumps(pins))
 expected=sorted(set(basemap)|set(source)|set(TESTS)|{a['path'] for a in artifacts}|SELF|set(PENDING))
 actual=paths();assert actual==expected,('closure',sorted(set(actual)^set(expected))[:20])
 print(json.dumps(dict(state='sophia-fix-001-sealed-not-executed',headCommit=head,base=BASE,reviewedPaths=len(files),reviewedSha256=APPROVED,continued=len(continued),added=len(added_paths),releasedTests=len(released_tests),artifacts=len(artifacts),pendingAcceptance=sorted(PENDING),authoritySha256=meta(AUTHORITY)['sha256'],helperSha256=pins['helperSha256'],closureSha256=pins['base']['closureSha256'],historicalBytes='unchanged'),indent=2))
if __name__=='__main__':main()
