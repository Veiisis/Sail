#!/usr/bin/python3
import sys,os,json,re,subprocess as sp,shutil,tempfile,time,fcntl,urllib.request as http
from pathlib import Path
os.umask(0o077)
B=Path(os.environ['SAIL_STATE']).resolve()
tools=Path(__file__).resolve().parents[1]
bind=os.environ.get('SAIL_BIND','127.0.0.1:8090')
C=B.parent/'compose.yaml'
R=B/'releases'
repo='ghcr.io/silo-server/silo-server'
binary='/usr/local/bin/silo'
url='http://'+bind
oldname='silo-pre-compose'
def need(ok,msg):
 if not ok: raise RuntimeError(msg)
def call(*args):return sp.check_output(args,text=True).strip()
def run(*args):sp.run(args,check=True)
def sha(p):return call('sha256sum',p).split()[0]
def inspect(*args):return json.loads(call('docker',*args))[0]
def live():return inspect('inspect','silo')
def image(ref):return inspect('image','inspect',ref)
def atomic(p,data):
 with tempfile.NamedTemporaryFile(dir=p.parent,delete=False) as f:
  f.write(data); f.flush(); os.fsync(f.fileno())
 os.replace(f.name,p)
def save(p,obj):atomic(p,(json.dumps(obj,indent=2)+'\n').encode())
def meta(path):return json.loads((path/'release.json').read_text())
def current():return R/json.loads(C.read_text())['services']['silo']['labels']['org.sail.release']
def compose(*args):run('docker','compose','-f',C,*args)
def retain(ref):
 digest=ref.split('@sha256:')[-1]
 need(re.fullmatch('[0-9a-f]{64}',digest),'Expected an immutable release digest')
 run('docker','image','tag',ref,repo+':sail-'+digest)
def make(path):
 m=meta(path)
 mounts=[(str(B.parent/'transcode'),'/tmp/silo-transcode'),(str(B.parent/'config'),'/config')]
 for key,dst in [('MOVIES','/media/movies'),('SERIES','/media/series'),('EXTRA_MOVIES','/extras/movies'),('EXTRA_SERIES','/extras/series')]:
  if os.environ.get('SAIL_'+key):mounts.append((os.environ['SAIL_'+key],dst))
 mounts.append((str(path/'silo'),binary))
 vols=[]
 for i,(src,dst) in enumerate(mounts):
  need(Path(src).exists(),'Missing '+src)
  vols.append(dict(type='bind',source=src,target=dst,read_only=i>=2,bind=dict(create_host_path=False)))
 if os.environ.get('SAIL_AVATARS'):
  vols.append(dict(type='bind',source=os.environ['SAIL_AVATARS'],target='/config/silo/artwork/profile-avatars',read_only=False,bind=dict(create_host_path=False)))
 svc=dict(container_name='silo',hostname=os.environ.get('SAIL_HOSTNAME','silo'),image=m['image'],restart='unless-stopped',
  network_mode='bridge',ports=[bind+':8080'],
  volumes=vols,stop_grace_period='2m',labels={'org.sail.release':path.name},
  env_file=[dict(path=str(B/'runtime.env'),format='raw')])
 if os.environ.get('SAIL_RENDER_DEVICE'):
  device=os.environ['SAIL_RENDER_DEVICE']
  svc.update(devices=[device+':'+device+':rwm'],group_add=[os.environ['SAIL_RENDER_GROUP']])
 save(path/'compose.yaml',dict(name='sail-silo',services=dict(silo=svc)))
def validate(path):
 m=meta(path)
 need(sha(path/'silo')==m['binary'],'Executable checksum mismatch')
 info=image(m['image'])
 need(info['Config']['Labels']['org.opencontainers.image.revision']==m['rev'],'Image revision mismatch')
 cfg=json.loads(call('docker','compose','-f',path/'compose.yaml','config','--format','json'))['services']['silo']
 need(cfg['image']==m['image'],'Image mismatch')
 env=dict(x.split('=',1) for x in live()['Config']['Env'])
 need(set(cfg['environment'])=={'PUID','PGID','SECRET_KEY','ENABLE_REDIS'} and all(env[k]==v for k,v in cfg['environment'].items()),'Silo environment mismatch')
 run('docker','run','--rm','--network=none','--memory=128m','--entrypoint','/bin/sh','-v',str(path/'silo')+':'+binary+':ro',m['image'],'-ec','test -x /usr/local/bin/silo && ldd /usr/local/bin/silo >/tmp/linkcheck && ! grep -q "not found" /tmp/linkcheck')
def get(route):
 with http.urlopen(url+route,timeout=6) as r:return r.read().decode()
def skin():return json.loads(get('/api/v2/theme/branding')).get('web_skin') or 'default'
def verify(path):
 d=live()
 need(d['State']['Health']['Status']=='healthy','Waiting for health check')
 need(d['Config']['Labels'].get('org.sail.release')==path.name and d['Image']==image(meta(path)['image'])['Id'],'Unexpected running release')
 need(any(x['Source']==str(path/'silo') and x['Destination']==binary and not x['RW'] for x in d['Mounts']),'Picker mount missing')
 need(call('docker','exec','silo','sha256sum',binary).split()[0]==meta(path)['binary'],'Wrong live executable')
 html=get('/admin/settings/appearance')
 for asset,mark in meta(path).get('assets',{}).items():
  need(mark in get('/assets/'+asset),'Missing '+mark)
 need('assets/index-' in html,'Web UI unavailable')
 for asset in meta(path).get('assets',{}):
  if asset.startswith('index-'):need(asset in html,'Unexpected web bundle')
 return skin()
def idle():
 need(call('docker','exec','-u','silo','silo','psql','-U','silo','-XAt','-h','/run/postgresql','-d','silo','-c',"select count(*) from playback_session_lifecycle where state in ('playing','paused')")=='0','Playback in progress. Retry later.')
def release(root,exe,ref,info,path):
 labels=info['Config']['Labels']
 assets={}
 for glob,mark in [('AppearanceSettings-*.js','branding.web_skin'),('index-*.js','abyss-links'),('index-*.css','data-abyss-home'),('AdminUserDetail-*.js','Save picture'),('ProfileEditorDialog-*.js','custom-upload')]:
  asset=next(a for a in (root/'web/dist/assets').glob(glob) if mark in a.read_text())
  assets[asset.name]=mark
 path.mkdir()
 shutil.copyfile(exe,path/'silo')
 (path/'silo').chmod(0o755)
 save(path/'release.json',dict(image=ref,version=labels['org.opencontainers.image.version'],rev=labels['org.opencontainers.image.revision'],patch=sha(B/'skin.patch'),binary=sha(path/'silo'),assets=assets))
 make(path)
def activate(path,initial=False):
 validate(path)
 prev=R/'3569-original' if initial else current()
 if initial:
  need(not C.exists() and live()['Id']==os.environ['SAIL_INITIAL_ID'],'Changed initial deployment')
  need(meta(path)['image']==meta(prev)['image'],'Unexpected initial image')
 else:
  need(C.read_bytes()==(prev/'compose.yaml').read_bytes(),'Compose has local changes. Review before updating.')
  verify(prev)
 change=meta(prev)['image']!=meta(path)['image']
 chosen=None if 'picker' in meta(path) or 'picker' in meta(prev) else skin()
 idle()
 backup=None
 if change:
  backup=B/'backups'/time.strftime('%Y%m%d-%H%M%S')
  backup.mkdir(parents=True)
  shutil.copy2(C,backup/'compose.yaml')
  shutil.copy2(B/'runtime.env',backup/'runtime.env')
  print('Cold recovery copy',backup,flush=True)
 started=False
 renamed=False
 try:
  run('docker','stop','-t','120','silo')
  need(live()['State']['ExitCode']!=137,'Shutdown timed out')
  if initial:
   run('docker','rename','silo',oldname)
   renamed=True
   run('docker','update','--restart=no',oldname)
  if change:
   for name in ('postgres','redis','meilisearch'):
    run('cp','-a','--reflink=auto',B.parent/'config'/name,backup)
  atomic(C,(path/'compose.yaml').read_bytes())
  compose('create','--force-recreate','silo')
  started=True
  compose('start','silo')
  deadline=time.monotonic()+300
  while True:
   try:
    got=verify(path)
    need(chosen is None or got==chosen,'Saved skin differs')
    print('Healthy',path.name,got)
    return
   except Exception:
    if time.monotonic()>deadline:raise
    time.sleep(4)
 except BaseException:
  if started and change:
   print('New version started but checks failed. Inspect Silo logs before any downgrade. Recovery files:',backup,file=sys.stderr)
  elif initial:
   if renamed:
    if C.exists():compose('down')
    run('docker','rename',oldname,'silo')
    run('docker','update','--restart=unless-stopped','silo')
   run('docker','start','silo')
   if C.exists():os.replace(C,B/'failed-initial.yaml')
  else:
   atomic(C,(prev/'compose.yaml').read_bytes())
   compose('up','-d')
  raise

def main():
 need(os.getuid()==0,'Run as root on the deployment host')
 lock=(B/'update.lock').open('a')
 try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
 except BlockingIOError:sys.exit('Another Silo maintenance command is running. Try again when it finishes.')
 arg=sys.argv[1:]
 need(arg in ([],['--check'],['--status'],['--recreate'],['--stock'],['--restore-picker']),'Usage: silo-update [--check|--status|--recreate|--stock|--restore-picker]')
 prev=current()
 m=meta(prev)
 if arg==['--status']:
  print(prev.name,m['version'],m['rev'],verify(prev),'healthy')
  return
 if arg==['--recreate']:
  activate(prev)
  return
 if arg==['--stock']:
  need('picker' not in m,'Already on stock')
  target=R/(prev.name+'-stock')
  if not target.exists():
   target.mkdir()
   cid=call('docker','create',m['image'])
   try:run('docker','cp',cid+':'+binary,target/'silo')
   finally:run('docker','rm',cid)
   (target/'silo').chmod(0o755)
   save(target/'release.json',dict(m,assets={},picker=prev.name,binary=sha(target/'silo')))
   make(target)
  activate(target)
  return
 if arg==['--restore-picker']:
  need('picker' in m,'Picker already installed')
  activate(R/m['picker'])
  return
 need('picker' not in m,'Use --restore-picker before updating')
 verify(prev)
 retain(m['image'])
 run('docker','pull',repo+':latest')
 info=image(repo+':latest')
 ref=next(d for d in info['RepoDigests'] if d.startswith(repo+'@sha256:'))
 labels=info['Config']['Labels']
 rev=labels['org.opencontainers.image.revision']
 ver=labels['org.opencontainers.image.version']
 need(re.fullmatch('build-[0-9]+',ver) and re.fullmatch('[a-f0-9]{40}',rev),'Unexpected Silo release format')
 print('Installed',m['version'],'upstream',ver,flush=True)
 if arg==['--check']:return
 retain(ref)
 if m['image']==ref and m['patch']==sha(B/'skin.patch'):
  print('Already current. No restart.')
  return
 need(int(ver[6:])>=int(m['version'][6:]),'Refusing older release')
 idle()
 need(min(shutil.disk_usage(x).free for x in [B,'/var/lib/docker'])>10*1024**3,'Need 10 GiB free for build and backup')
 target=R/(ver+'-'+ref.split(':')[-1][:12]+'-'+sha(B/'skin.patch')[:12])
 if not target.exists():
  with tempfile.TemporaryDirectory(prefix='build-',dir=B/'builds') as folder:
   root=Path(folder)
   sp.run(['bash',tools/'low-memory-builder/build.sh',root,rev,ver[6:],info['Created']],check=True,env={**os.environ,'SAIL_PATCH':str(B/'skin.patch')})
   release(root,root/'silo-new',ref,info,target)
 need(meta(target)['image']==ref and meta(target)['patch']==sha(B/'skin.patch'),'Candidate mismatch')
 activate(target)
if __name__=='__main__':main()
