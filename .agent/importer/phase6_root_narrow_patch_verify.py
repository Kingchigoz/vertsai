from pathlib import Path
import json,hashlib,tempfile,shutil,subprocess,datetime
root=Path.cwd();b=root/'.agent/importer';sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=b/'PHASE_6_CORRECTION_FILES.json';d=b/'PHASE_6_CORRECTION_FILES.diff';s=json.loads(f.read_text());a=json.loads((b/'PHASE_6_CORRECTION_AUTHORIZATION.json').read_text());allowed={r['path']:r['pre_correction_sha256'] for r in a['existing_paths']};assert s['count']==len(s['files'])==18
w=Path(tempfile.mkdtemp(prefix='vertsai-phase6-root-narrow-correction-',dir='/private/tmp'));checked=[]
for r in s['files']:
 p=r['path'];assert p in allowed and r['old']==allowed[p]==sha(r['base']);assert r['new']==sha(root/p);target=w/p;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(r['base'],target)
r=subprocess.run(['patch','-p1','-t','-i',str(d)],cwd=w,capture_output=True);assert r.returncode==0,r.stderr
for row in s['files']:
 assert sha(w/row['path'])==row['new']==sha(root/row['path']),row['path'];checked.append({'path':row['path'],'old':row['old'],'new':row['new'],'private_reconstructed':sha(w/row['path'])})
report={'at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'PASS_NARROW18_EXACT_PRIVATE_RECONSTRUCTION','files_sha256':sha(f),'diff_sha256':sha(d),'authorization_sha256':sha(b/'PHASE_6_CORRECTION_AUTHORIZATION.json'),'private_workspace':str(w),'patch_exit_code':r.returncode,'patch_stdout_sha256':hashlib.sha256(r.stdout).hexdigest(),'patch_stderr_sha256':hashlib.sha256(r.stderr).hexdigest(),'files':checked,'root_repository_source_or_Git_mutation':False,'phase_acceptance':False};out=b/'PHASE_6_CORRECTION_NARROW_PATCH_ROOT_VERIFICATION.json';out.write_text(json.dumps(report,indent=2)+'\n');print('PASS18exact bytes/22scope; privatepatch',str(w))
