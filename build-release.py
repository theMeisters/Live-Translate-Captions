import pathlib as pl,zipfile,hashlib,json,re,subprocess,tempfile
p=pl.Path
import os
os.chdir(p(__file__).resolve().parent)
base=p('../releases'); base.mkdir(exist_ok=True)
files=[p(x) for x in 'LICENSE NOTICE README.md PRIVACY.md manifest.json service-worker.js offscreen.js offscreen.html'.split()]
for d in '_locales audio content data icons lib popup'.split():
 files+=sorted(f for f in p(d).rglob('*') if f.is_file() and f.suffix in {'.html','.css','.js','.csv','.png','.json'})
z=base/'hachi-archive-captions.zip'
with zipfile.ZipFile(z,'w',zipfile.ZIP_DEFLATED) as o:
 for f in files:
  if f.suffix=='.js':subprocess.run(['node','--check',str(f)],check=True)
  if f.suffix=='.json':json.loads(f.read_text('utf8'))
  if f.suffix!='.png':assert not re.search(rb'AIza[\w-]{35}|gh[pousr]_[\w-]{25}|-----BEGIN .*PRIVATE KEY|C:\\Users\\|@gmail\.com',f.read_bytes()),f
  o.writestr(zipfile.ZipInfo(f.as_posix()),f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(z) as o,tempfile.TemporaryDirectory() as d:
 assert o.testzip() is None
 o.extractall(d)
 for f in files:assert (p(d)/f).read_bytes()==f.read_bytes()
 m=json.loads((p(d)/'manifest.json').read_text('utf8'))
 for name in [m['background']['service_worker'],m['options_page'],*m['icons'].values(),*m['content_scripts'][0]['js']]:assert (p(d)/name).exists()
 assert m['version'] in p('content/lab-launcher.js').read_text('utf8')
 for n,path in m['icons'].items():
  assert o.read(path)[16:24]==int(n).to_bytes(4,'big')*2
 print(len(files),len([f for f in files if f.suffix=='.js']),m['version'],z.stat().st_size)
sha=hashlib.sha256(z.read_bytes()).hexdigest()
(base/'SHA256SUMS.txt').write_bytes((sha+'  '+z.name+'\n').encode())
print(sha)
