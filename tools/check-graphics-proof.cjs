// Validate comparable poses, raw timings and every frame in the paired clips.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../docs/graphics');
const read=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
let pairs=0;
for(const quality of ['high','balanced','exam','off']){
  const [a,b]=['before','after'].map(v=>read(v+'/'+quality+'/setup.json'));
  for(const key of ['environment','cpu','browser','seed','settings','buffer','camera']){
    assert.deepEqual(a[key],b[key],quality+' '+key);
  }
  const route=quality==='high'||quality==='balanced'?'route.json':'subset.json';
  const [old,now]=['before','after'].map(v=>read(v+'/'+quality+'/'+route));
  assert.deepEqual(Object.keys(now),Object.keys(old));
  for(const id in now){
    for(const key of ['pose','weather','day','time','clock','beam','boat']){
      assert.deepEqual(now[id][key],old[id][key],quality+'/'+id+' '+key);
    }
    for(const v of ['before','after'])assert(fs.statSync(path.join(root,v,quality,id+'.jpg')).size>10000);
    pairs++;
  }
  const scenes=quality==='high'?['night','dock','diver','middle']:['night'];
  for(const id of scenes)for(const v of ['before','after']){
    const perf=read(v+'/'+quality+'/perf-'+id+'.json');
    assert.equal(perf.samples.length,180);
    assert(perf.samples.every(s=>Number.isFinite(s[0])&&s[0]>0));
    assert.deepEqual(perf.environment.buffer,a.buffer);
  }
  console.log(quality,Object.keys(now).length,'pairs,',scenes.length,'paired benchmarks');
}
assert.equal(pairs,42);
const {spawnSync}=require('node:child_process');
for(const [clip,frames] of [['coast',240],['creatures',300]])for(const batch of ['before','after']){
  const file=path.join(root,batch,'high',clip+'.mp4');
  const res=spawnSync(process.env.FFMPEG||'ffmpeg',['-hide_banner','-nostdin','-xerror','-i',file,
    '-map','0:v:0','-f','framemd5','-'],{encoding:'utf8',windowsHide:true});
  if(res.error)throw res.error;
  assert.equal(res.status,0,res.stderr);
  assert.match(res.stderr,/1280x720.*15 fps/);
  const md5=res.stdout.split(/\r?\n/).filter(s=>/^0,/.test(s)).map(s=>s.split(',').pop().trim());
  assert.equal(md5.length,frames);assert.equal(new Set(md5).size,frames);
  console.log(batch,clip,frames,'distinct decoded frames, H.264, 1280x720, 15 fps');
}
