import subprocess,json,pathlib,hashlib,base64,tarfile,io,re
R=pathlib.Path('/Users/king/Documents/vertsai');O=pathlib.Path('/private/tmp/vertsai-boundary-astra-final');P='.agent/importer/';H=lambda b:hashlib.sha256(b).hexdigest()
def git(*args):return subprocess.check_output(['git',*args],cwd=R)
def raw(p):return git('show',':'+p)
def j(p):return json.loads(raw(P+p))
idx={}
for x in git('ls-files','-s','-z').split(b'\0'):
 if not x:continue
 m,p=x.decode().split('\t');mode,blob,stage=m.split();assert stage=='0';idx[p]={'path':p,'mode':mode,'blob':blob,'sha256':H(git('cat-file','blob',blob))}
e=j('DEPENDENCY_BOUNDARY_EXECUTION.json');a=j('DEPENDENCY_BOUNDARY_FINAL_COORDINATION_ADDENDUM.json');man=j('dependency-boundary-proof/tested-index-manifest.json');auth=j('DEPENDENCY_BOUNDARY_AUTHORITY.json');checks={}
assert len(idx)==971;assert git('rev-parse','HEAD').decode().strip()==e['HEAD'];assert H(raw(P+'DEPENDENCY_BOUNDARY_EXECUTION.json'))=='fcb6495fe0d95c611d4e75b5e9af5b22bcef908bd4fb826531f2650cfd063f4e'
changed=git('diff','--cached','--name-only','-z').decode().strip('\0').split('\0');assert sorted(changed)==sorted(a['exactFinalChangedPathsIncludingThisAddendum']);assert len(changed)==499
for row in a['parentExactEntries']:
 if row['path']==P+'DEPENDENCY_BOUNDARY_FINAL_COORDINATION_ADDENDUM.json':continue
 assert idx[row['path']]==row,row['path']
assert H(raw(P+'DEPENDENCY_BOUNDARY_FINAL_COORDINATION_ADDENDUM.json'))=='f258f7978bed455cd2ba1af82a6fdf644f78b8e05ad3fef9b8fe2be8be84f13a'
for row in man['entries']:
 p=row['path'];assert row['sha256']==H(git('show',man['indexTree']+':'+p));assert p==P+'STATE.json' or idx[p]==row,p
extras=set(idx)-{x['path'] for x in man['entries']};assert len(extras)==92 and all(x.startswith(P) for x in extras)
checks['index']={'entries':len(idx),'changed':len(changed),'tested':len(man['entries']),'additionalEvidence':len(extras),'onlyTestedDelta':'STATE.json'}
for p,h in e['proofArtifacts'].items():assert idx[p]['sha256']==h,p
for p,h in auth['immutablePriorArtifacts'].items():assert idx[p]['sha256']==h,p
checks['immutablePins']=len(auth['immutablePriorArtifacts'])
for row in j('DEPENDENCY_BOUNDARY_PROPOSAL_INPUT.json')['files']:assert H((R/row['path']).read_bytes())==row['sha256'],row['path']
base=j('DEPENDENCY_BOUNDARY_BASELINE.json');drifts=[]
for row in base['status']:
 p=R/row['path'];h=H(p.read_bytes()) if p.is_file() else None
 if h!=row['sha256']:drifts.append(row['path'])
assert len(drifts)==7;assert set(drifts)=={P+'STATE.json',*[x['path'] for x in a['sourcePreservation']['concurrentSourcesPreservedUntouchedAndUnstaged']]}
checks['preservation']={'baseline':len(base['status']),'exact':len(base['status'])-len(drifts),'disclosedDrifts':drifts,'proposal65Exact':True}
gates={x['name']:x for x in e['gates']};spec=j('PHASE_6_GATES.json')['gates'];summ=[]
for name,s in spec.items():assert gates[name]['argv']==s['command'],name
assert len(spec)==24 and len(gates)==27
for name,g in gates.items():
 t=json.loads(raw(g['durableTranscriptPath']));b=base64.b64decode(t['logBytesBase64']);assert H(b)==g['logSha256']==t['logSha256'];assert t['argv']==g['argv'];assert g['indexTree']==man['indexTree'];assert g['treeManifestSha256']==man['manifestSha256'];assert g['exit']==(1 if name=='full' else 129 if name=='whitespace' else 0),(name,g['exit'])
 for count in ['tests','pass','fail','cancelled','skipped','todo']:
  if count in g['counts']:
   found=re.findall(r'^# '+count+r' (\d+)\s*$',b.decode(),re.M);assert found and int(found[-1])==g['counts'][count],(name,count)
 assert not any(g['counts'].get(k,0) for k in ['skipped','cancelled','todo'])
 summ.append({'name':name,'exit':g['exit'],'counts':g['counts'],'logSha256':g['logSha256']})
 if name=='full':(O/'full-failure-excerpt.txt').write_text('\n'.join(b.decode().splitlines()[max(0,b.decode().splitlines().index(next(l for l in b.decode().splitlines() if 'not ok' in l))-8):][:65]))
assert gates['post-full-types']['startedUtc']>gates['full']['finishedUtc'];assert gates['phase6-post-full-types']['startedUtc']>gates['full']['finishedUtc']
checks['gates']=summ
reb=j('dependency-boundary-proof/browser-source-rebind-r7.json')
for p,h in reb['runtimeHashes'].items():assert idx[p]['sha256']==h,p
load=j('DEPENDENCY_BOUNDARY_LOADING_CHROME_BROWSER_PASS.json')
for key in ['runtime_modules','infrastructure_original_modules']:
 for p,h in load[key].items():assert idx[p]['sha256']==h,p
for c in load['captures']:
 b=raw(c['path']);assert H(b)==c['sha256'];assert list(__import__('struct').unpack('>II',b[16:24]))==c['png_dimensions']
checks['browser']={'financialModules':len(reb['runtimeHashes']),'loadingModules':len(load['runtime_modules']),'loadingCaptures':len(load['captures']),'wholeRuntimeUnchanged':False}
ws=subprocess.run(a['finalCoordinationWhitespace']['argv'],cwd=R,capture_output=True);assert ws.returncode==0;checks['scopedWhitespace']=0
# Fresh private export from tested Git tree. No mutable worktree input.
W=O/'export';W.mkdir(exist_ok=True);archive=tarfile.open(fileobj=io.BytesIO(git('archive',man['indexTree'])))
for m in archive.getmembers():assert not m.name.startswith('/') and '..' not in pathlib.PurePosixPath(m.name).parts and not m.issym() and not m.islnk()
archive.extractall(W)
(W/'node_modules').symlink_to(R/'node_modules',target_is_directory=True)
for row in man['entries']:assert H((W/row['path']).read_bytes())==row['sha256']
checks['export']='fresh git archive '+man['indexTree']
(O/'actual-index-manifest.json').write_text(json.dumps(list(idx.values()),indent=2)+'\n');(O/'verification.json').write_text(json.dumps(checks,indent=2)+'\n');print(json.dumps({k:v for k,v in checks.items() if k!='gates'},indent=2))
