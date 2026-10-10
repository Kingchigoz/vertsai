from pathlib import Path
import json,hashlib,datetime,subprocess
root=Path.cwd(); base=root/'.agent/importer'; sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
snap=json.loads((base/'PHASE_6_PRE_CORRECTION_SNAPSHOT.json').read_text()); auth=json.loads((base/'PHASE_6_CORRECTION_AUTHORIZATION.json').read_text()); allowed={x['path'] for x in auth['existing_paths']}; assert not auth['new_paths']
backupbad=[]; outside=[]; changed=[]
for row in snap['files']:
 if sha(row['backup'])!=row['sha256']: backupbad.append(row['backup'])
 p=Path(row['path'])
 try: rel=str(p.relative_to(root))
 except ValueError: continue
 if rel.startswith('.agent/'): continue
 if p.exists() and sha(p)!=row['sha256']:
  changed.append({'path':rel,'before':row['sha256'],'after':sha(p)})
  if rel not in allowed: outside.append(rel)
 elif not p.exists(): outside.append(rel)
for row in auth['existing_paths']:
 p=root/row['path']; saved=next(x for x in snap['files'] if x['path']==str(p)); assert saved['sha256']==row['pre_correction_sha256'],str(p)
stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'); r={'at_utc':stamp,'status':'PASS' if not backupbad and not outside else 'FAIL','snapshot_sha256':sha(base/'PHASE_6_PRE_CORRECTION_SNAPSHOT.json'),'correction_authorization_sha256':sha(base/'PHASE_6_CORRECTION_AUTHORIZATION.json'),'backups_verified':len(snap['files']),'backup_mismatches':backupbad,'correction_allowed_count':len(allowed),'changed':changed,'outside_correction_deltas':outside,'HEAD':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'staging':subprocess.check_output(['git','diff','--cached','--name-only'],text=True).strip() or 'EMPTY','semantic_acceptance':False}
out=base/f'PHASE_6_CORRECTION_SCOPE_ROOT_{stamp}.json';out.write_text(json.dumps(r,indent=2)+'\n');print(json.dumps({'report':str(out.relative_to(root)),'status':r['status'],'changed':len(changed),'backup_mismatches':backupbad,'outside_correction_deltas':outside,'HEAD':r['HEAD'],'staging':r['staging']},indent=2));assert not backupbad and not outside
