#!/usr/bin/env python3
"""Explicit offline release checkpoint preparation. Never invoked by runtime tests.
Reads fixed Git objects, streams artifact hashes, freezes exactly the approved snapshot,
and writes only the eight authorized dispatchers plus declared new successor artifacts.
Default is bootstrap only; --seal captures imports real parent-produced receipts.
"""
import argparse,base64,gzip,hashlib,json,os,re,shutil,stat,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PREFIX='.agent/release-change-successor/'
HISTORY=PREFIX+'history/'
HELPER='tests/helpers/release-change-successor.ts'
FIXTURE='tests/fixtures/release-change-successor-hashes.json'
AUTHORITY=PREFIX+'AUTHORITY.json'
SELF={HELPER,FIXTURE,AUTHORITY}
COMMIT='e5f435a6c34ed2b8269477c57fc802e6741ee2fa'
ORIGINALS=['tests/'+name+'-successor.test.ts' for name in ['accounts-1440','accounts-grid','accounts-name','checkpoint-storage','trade-overview-presentation','trades-f08','trades-f12','trades-r8']]
LOCAL_EXCEPTIONS={p:dict(original='600',allowed=['600','644'],canonical='100644') for p in ['public/brand/team-king-logo.webp','public/brand/team-nora-logo.webp','public/brand/team-sophia.webp','public/brand/team-theo-logo.webp']}
EXTERNAL={'.agent/trades-r8-successor/history/pre-r8-sources.json.gz':'1824e14508519e482bb169642e4fc9a64e92fd7304badd7a5e057ae59716eaf6','.agent/trades-f12-successor/history/df9bf5f5d8f81c93dcf5f1b8b6385b6b26435ec53d068339524a6561f49bca2d.json.gz':'df9bf5f5d8f81c93dcf5f1b8b6385b6b26435ec53d068339524a6561f49bca2d','.agent/accounts-grid-successor/history/pre-accounts-grid-sources.json.gz':'e598c783263094248205af5630c642d30fcf532d35d909f5f8eed69893b059a3','.agent/accounts-name-successor/history/pre-accounts-name-sources.json.gz':'c8fa2b07ede643092453beeb1724031bdd1fff0c292f17d307b7d143cfe1dba7'}
def safe(p):
 assert p and not p.startswith('/') and '\\' not in p and '\0' not in p,p
 assert all(s not in ('','.','..','.git','.next','node_modules') for s in p.split('/')),p
 assert all(not(s.startswith('.env') and s!='.env.example') and not re.search(r'credentials|service[-_]?account|firebase-adminsdk|\.pem$|\.tsbuildinfo$',s,re.I) for s in p.split('/')),p

def dumps(o):return json.dumps(o,ensure_ascii=False,indent=2)+'\n'
def write(p,b):
 t=ROOT/p;t.parent.mkdir(parents=True,exist_ok=True);t.write_bytes(b if isinstance(b,bytes) else b.encode());t.chmod(0o644)
def digest(b):return hashlib.sha256(b).hexdigest()
def meta(p,path=None):
 logical=path or str(p.relative_to(ROOT));safe(logical);s=p.lstat();assert stat.S_ISREG(s.st_mode),logical
 mode=stat.S_IMODE(s.st_mode);exception=LOCAL_EXCEPTIONS.get(logical)
 if exception:
  assert oct(mode)[2:] in exception['allowed'],(logical,oct(mode));mode=0o644
 else:assert mode in (0o644,0o755),(logical,oct(mode))
 h=hashlib.sha256();g=hashlib.sha1(('blob '+str(s.st_size)+'\0').encode())
 with p.open('rb') as f:
  while b:=f.read(1024*1024):h.update(b);g.update(b)
 return dict(path=logical,mode='100'+oct(mode)[2:],bytes=s.st_size,sha256=h.hexdigest(),gitBlob=g.hexdigest())
def canonical(files):return digest(''.join(f"{f['path']}\t{f['mode']}\t{f['bytes']}\t{f['sha256']}\t{f['gitBlob']}\n" for f in files).encode())
def bare(f):return {k:f[k] for k in ['path','mode','bytes','sha256','gitBlob']}
def ls_current():
 paths=[]
 for d,dirs,files in os.walk(ROOT,followlinks=False):
  rel=Path(d).relative_to(ROOT)
  if rel==Path('.'):
   dirs[:]=[x for x in dirs if x not in ('.git','.next','node_modules')]
  for x in dirs:
   p=Path(d)/x;assert not p.is_symlink(),str(p)
  for name in files:
   path=str(rel/name)
   if name=='.DS_Store' or path in ['.git','.env.local','next-env.d.ts','tsconfig.tsbuildinfo']:continue
   safe(path);paths.append(path)
 return sorted(paths)
def helper_digest(source):
 start=source.index('// BEGIN RELEASE LITERAL\n');end=source.index('// END RELEASE LITERAL\n')
 assert source.count('// BEGIN RELEASE LITERAL\n')==1 and source.count('// END RELEASE LITERAL\n')==1
 return digest((source[:start]+'// RELEASE LITERAL SELF REFERENCE\n'+source[end+len('// END RELEASE LITERAL\n'):]).encode())
def predecessor():
 listing=subprocess.check_output(['git','ls-tree','-rz','--full-tree',COMMIT],cwd=ROOT)
 cat=subprocess.Popen(['git','cat-file','--batch'],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
 files=[];sources={}
 for line in listing.split(b'\0'):
  if not line:continue
  header,path=line.split(b'\t',1);mode,kind,blob=header.decode().split();path=path.decode();safe(path)
  assert mode in ['100644','100755'] and kind=='blob',(path,mode,kind)
  cat.stdin.write(blob.encode()+b'\n');cat.stdin.flush();returned=cat.stdout.readline().decode().split();assert returned[:2]==[blob,'blob']
  size=int(returned[2]);sha=hashlib.sha256();git=hashlib.sha1(('blob '+str(size)+'\0').encode());chunks=[];left=size
  while left:
   b=cat.stdout.read(min(left,1024*1024));assert b;sha.update(b);git.update(b);left-=len(b)
   if not path.startswith('.agent/'):chunks.append(b)
  assert cat.stdout.read(1)==b'\n';assert git.hexdigest()==blob
  row=dict(path=path,mode=mode,bytes=size,sha256=sha.hexdigest(),gitBlob=blob,storage='artifact' if path.startswith('.agent/') else 'embedded')
  if row['storage']=='embedded':
   b=b''.join(chunks);row['contentBase64']=base64.b64encode(b).decode()
   if path in ORIGINALS:sources[path]=b
  else:assert meta(ROOT/path)==bare(row),(path,'dirty inherited artifact')
  files.append(row)
 cat.stdin.close();assert cat.wait()==0
 files.sort(key=lambda r:r['path']);assert len(files)==2783
 supplemental=[]
 for path,pin in EXTERNAL.items():
  candidates=[ROOT/path]
  if os.environ.get('VERTSAI_CHECKPOINT_DIR'):candidates.append(Path(os.environ['VERTSAI_CHECKPOINT_DIR'])/path)
  candidates.append(Path.home()/'Developer/vertsai-checkpoints'/path)
  existing=[p for p in candidates if os.path.lexists(p)];assert existing,(path,'missing external archive')
  row=meta(existing[0],path);assert row['sha256']==pin,(path,'corrupt external archive: no fallback');supplemental.append(row)
 supplemental.sort(key=lambda r:r['path'])
 assert not set(r['path'] for r in files)&set(EXTERNAL)
 bundle=dict(version=1,commit=COMMIT,gitTree=subprocess.check_output(['git','rev-parse',COMMIT+'^{tree}'],cwd=ROOT).decode().strip(),files=files,supplemental=supplemental)
 return bundle,sources

def main():
 parser=argparse.ArgumentParser();parser.add_argument('--evidence',required=True,type=Path);parser.add_argument('--baseline',required=True,type=Path);parser.add_argument('--seal',type=Path);args=parser.parse_args()
 frozen=json.loads((args.evidence/'approved-start-snapshot.json').read_text())
 for path,pin in frozen.items():
  if path in ORIGINALS:continue
  actual=meta(ROOT/path);actual_permission=oct(stat.S_IMODE((ROOT/path).lstat().st_mode))
  assert actual['sha256']==pin['sha256'] and actual_permission==pin['mode'],(path,'approved snapshot changed')
 exact_new={HELPER,FIXTURE,AUTHORITY,'scripts/release-change-successor.py','scripts/capture-release-predecessor.mts','tests/release-change-successor.test.ts','docs/release-change-checkpoint.md'}
 history_new={HISTORY+n for n in ['pre-release-head.json.gz','approved-start-snapshot.json','start.patch','start-status.txt','authorization.txt','excluded-preview-paths.json']}
 history_new|={HISTORY+'captures/'+Path(p).name.removesuffix('.test.ts')+'.json' for p in ORIGINALS}
 for path in ls_current():
  assert path in frozen or path in exact_new or path in history_new or re.fullmatch(re.escape(PREFIX)+r'diffs/[a-f0-9]{64}\.json',path),(path,'undeclared addition before generation')
 bundle,sources=predecessor()
 package=HISTORY+'pre-release-head.json.gz'
 payload=json.dumps(bundle,ensure_ascii=False,separators=(',',':')).encode()
 write(package,gzip.compress(payload,compresslevel=6,mtime=0));del payload
 for name in ['approved-start-snapshot.json','start.patch','start-status.txt','authorization.txt']:
  write(HISTORY+name,(args.evidence/name).read_bytes())
 baseline=json.loads(args.baseline.read_text());excluded=[dict(path=p,sha256=v) for p,v in sorted(baseline.items()) if re.match(r'app/app/zz-[^/]+/',p)]
 assert len(excluded)==42
 for row in excluded:assert not os.path.lexists(ROOT/row['path']),(row['path'],'excluded preview reappeared')
 write(HISTORY+'excluded-preview-paths.json',dumps(excluded))
 originals={}
 for path in ORIGINALS:
  names=[json.loads('"'+s+'"') for s in re.findall(r'\bit\("([^"\\]*(?:\\.[^"\\]*)*)"',sources[path].decode())]
  originals[path]=dict(sourceSha256=digest(sources[path]),leafNames=names)
  wrapper='''// Current release authentication; the complete original file remains unchanged in the sealed Git predecessor.
import { it } from "node:test";
import { validateCurrentRelease, replayOriginal, validateReplayResult } from "./helpers/release-change-successor.ts";
it("current-release authentication plus original whole-file replay: %s", async () => {
  validateCurrentRelease();
  const result = await replayOriginal("%s");
  validateReplayResult(result);
});
'''%(path,path)
  write(path,wrapper)
 assert [len(originals[p]['leafNames']) for p in ORIGINALS]==[7,6,7,8,6,6,5,6]
 captures={}
 if args.seal:
  for path in ORIGINALS:
   filename=Path(path).name.removesuffix('.test.ts')+'.json';saved=args.seal/filename;receipt=json.loads(saved.read_text())
   assert receipt['file']==path and receipt['exitCode']==0 and receipt['commit']==COMMIT and receipt['sourceSha256']==originals[path]['sourceSha256'],(path,'invalid real receipt')
   dest=HISTORY+'captures/'+filename;write(dest,saved.read_bytes());captures[path]=meta(ROOT/dest)
 # Continue every exact predecessor path into the full approved current stack.
 old={f['path']:f for f in bundle['files']};unchanged=[];continued=[];removed=[]
 for path,prior in old.items():
  if not os.path.lexists(ROOT/path):removed.append(bare(prior));continue
  current=meta(ROOT/path)
  if current==bare(prior):unchanged.append(current);continue
  assert prior['storage']=='embedded',(path,'immutable evidence changed')
  before=base64.b64decode(prior['contentBase64']);after=(ROOT/path).read_bytes();prefix=0
  for a,b in zip(before,after):
   if a!=b:break
   prefix+=1
  suffix=0
  while suffix<min(len(before)-prefix,len(after)-prefix) and before[len(before)-suffix-1]==after[len(after)-suffix-1]:suffix+=1
  diff=dict(prefixBytes=prefix,suffixBytes=suffix,oldMiddle=base64.b64encode(before[prefix:len(before)-suffix if suffix else len(before)]).decode(),newMiddle=base64.b64encode(after[prefix:len(after)-suffix if suffix else len(after)]).decode())
  encoded=dumps(diff).encode();diffpath=PREFIX+'diffs/'+digest(encoded)+'.json';write(diffpath,encoded)
  continued.append(dict(before=bare(prior),current=current,diff=meta(ROOT/diffpath)))
 # Reject unrelated new-layer evidence; no implicit deletion or absorbed scope.
 wanted={r['diff']['path'] for r in continued}
 for p in (ROOT/(PREFIX+'diffs')).glob('*.json'):
  assert str(p.relative_to(ROOT)) in wanted,(str(p),'undeclared diff evidence')
 added=[meta(ROOT/path) for path in ls_current() if path not in old and path not in SELF]
 source=(ROOT/HELPER).read_text();start=source.index('// BEGIN RELEASE LITERAL\n');end=source.index('// END RELEASE LITERAL\n')
 manifest=dict(version=1,state='sealed' if args.seal else 'bootstrap-awaiting-authentic-captures',commit=COMMIT,gitTree=bundle['gitTree'],predecessor=dict(package=meta(ROOT/package),treeSha256=canonical(bundle['files']),count=len(bundle['files']),closureSha256=canonical(sorted(bundle['files']+bundle['supplemental'],key=lambda r:r['path'])),supplemental=bundle['supplemental']),snapshot=meta(ROOT/(HISTORY+'approved-start-snapshot.json')),exclusions=excluded,unchanged=unchanged,continued=continued,added=added,removed=removed,helperSha256=helper_digest(source),originals=originals,captures=captures,protectedTradesSha256=frozen['tests/fixtures/trades-checkpoint-successor-hashes.json']['sha256'],reporter=meta(ROOT/'.agent/trades-checkpoint-successor/reporter.mjs'),localPermissionExceptions=LOCAL_EXCEPTIONS)
 serialized=dumps(manifest)
 # Literal is JavaScript JSON; no external supplied manifest can authorize scope.
 write(HELPER,source[:start]+'// BEGIN RELEASE LITERAL\nexport const RELEASE_PINS: ReleaseManifest = '+serialized.rstrip()+';\n'+source[end:])
 write(FIXTURE,serialized);write(AUTHORITY,serialized)
 print(json.dumps(dict(state=manifest['state'],trackedPredecessor=len(bundle['files']),supplemental=len(bundle['supplemental']),unchanged=len(unchanged),continued=len(continued),added=len(added),removed=len(removed),originalLeaves=sum(len(v['leafNames']) for v in originals.values()),packageBytes=(ROOT/package).stat().st_size,captures=len(captures)),indent=2))
if __name__=='__main__':main()
