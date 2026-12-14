const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeSettings}=require('./game-ui.js');
const {displayOptions}=require('./graphics-options.js');
const {RenderBudget}=require('./render-budget.js');
test('Exam and Balanced clamp a Retina drawing buffer and retain their distinct shading',()=>{
  for(const [quality,pixels,shading] of [['exam',1280*720,'basic'],['balanced',1600*900,'diffuse']]){
    const settings=normalizeSettings({quality,reducedFlashes:true});
    assert.equal(settings.quality,quality);
    assert.equal(settings.reducedFlashes,true);
    const budget=new RenderBudget();
    budget.configure(quality,1,2,2560,1440,'off');
    assert.ok(2560*1440*budget.pixelRatio**2<=pixels+1);
    assert.equal(displayOptions(settings).shading,shading);
    assert.equal(displayOptions({...settings,shaders:'off'}).post,false);
  }
});

test('Packed relief maps match the fallback recipes on both finishes',()=>{
  const {readFileSync}=require('node:fs');
  const {join}=require('node:path');
  const {gunzipSync}=require('node:zlib');
  const {decodeSurfacePack}=require('./surface-pack.js');
  const {renderSurfaceTile,surfaceVariants}=require('./stylized-surfaces.js');
  const bytes=gunzipSync(readFileSync(join(__dirname,'assets/surfaces/coast-tiles.bin.gz')));
  const pack=decodeSurfacePack(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  for (const id of ['oak','plaster','flags','iron','bronze','deck','hull','enamel']) {
    for (const variant of surfaceVariants) {
      const tile=pack.get(id+'/'+variant);
      const expected=renderSurfaceTile(id,variant);
      assert.ok(tile.strength>0 && tile.strength===expected.strength);
      assert.equal(tile.normal.length,4*tile.size**2);
      assert.ok(Buffer.from(tile.normal).equals(expected.normal));
      assert.ok(Buffer.from(tile.color).equals(expected.color));
      assert.deepEqual(tile.finish,expected.finish);
      assert.equal(tile.finish.length,4*tile.size**2);
      assert.ok(new Set(tile.finish.filter((_,i)=>i%4===1)).size>3);
      if(id==='deck'&&variant==='weathered')assert.equal(tile.size,512);
    }
  }
});

test('Surface pack rejects obsolete headers and truncated finish planes',()=>{
  const {decodeSurfacePack}=require('./surface-pack.js');
  const header=Buffer.from(JSON.stringify({test:{size:1,roughness:.5,metalness:0,strength:0,color:0,finish:4,normal:null}}));
  const packet=Buffer.alloc(8+header.length+7);
  packet.write('SLT1');packet.writeUInt32LE(header.length,4);header.copy(packet,8);
  assert.throws(()=>decodeSurfacePack(packet.buffer),/заголовок/);
  packet.write('SLT2');
  assert.throws(()=>decodeSurfacePack(packet.buffer),/Неполная/);
});

test('Finish is linear, shared, survives quality switches and leaves baked AO intact',()=>{
  const T=require('./vendor/three-0.160.0.js');
  const {ShaderManager}=require('./shader-manager.js');
  const {setSurfaceFactory,bindSurface,setCoastalWetness,exposeToRain}=require('./surface-library.js');
  const {createSurfaceMaps}=require('./procedural-textures.js');
  const manager=new ShaderManager(T,{renderBufferDirect(){}});
  const ao=new T.Texture();ao.channel=1;
  const source=new T.MeshStandardMaterial({aoMap:ao});
  setSurfaceFactory((id,v)=>createSurfaceMaps(T,id,v));
  bindSurface(source,'bronze','test');
  const finish=source.roughnessMap,full=finish.source;
  assert.equal(finish,source.metalnessMap);
  assert.equal(finish.colorSpace,T.NoColorSpace);
  assert.equal(source.map.colorSpace,T.SRGBColorSpace);
  assert.equal(source.aoMap,ao);
  assert.equal(bindSurface(new T.MeshStandardMaterial(),'bronze').roughnessMap,finish);
  exposeToRain(source,.19);setCoastalWetness(1);
  bindSurface(source,'bronze');
  assert(Math.abs(source.roughness-.19)<1e-6);
  setCoastalWetness(0);
  const select=quality=>{manager.options=displayOptions({quality});return manager.material(source);};
  manager.textureLimit=64;
  assert.equal(select('high'),source);
  assert.equal(finish.image.width,64);
  assert(select('exam').isMeshBasicMaterial);
  const low=select('balanced');
  assert(low.isMeshLambertMaterial);
  assert.equal(select('balanced'),low);
  assert.equal(low.roughnessMap,undefined);
  manager.textureLimit=Infinity;
  assert.equal(select('high').roughnessMap.source,full);
  assert.equal(source.aoMap.channel,1);
  let released=false;
  low.addEventListener('dispose',()=>{released=true;});
  source.dispose();assert(released);
});

test('Each creature LOD and Below reuse the warmed program and packed finish attribute',()=>{
  const {createArchetypeModel,creatureProgramSource,createBelowModel,poseArchetype}=require('./awakening-creature-view.js');
  const mat=creatureProgramSource().material;
  for(const kind of ['blind','rooted','diver','below']){
    const model=kind==='below'?createBelowModel():createArchetypeModel(kind);
    for(const mesh of model.children){
      const {finish,position}=mesh.geometry.attributes;
      assert.equal(finish.count,position.count);
      assert(finish.normalized && finish.itemSize===3 && finish.array instanceof Uint8Array);
      assert.equal(mesh.material,mat);
      assert(position.array.every(Number.isFinite));
    }
    if(kind==='below')continue;
    for(const far of [true,false])for(const stage of ['awakening','chase','windup','strike']){
      poseArchetype(model,{x:0,y:.9,z:0,stage,stageStarted:3},3.7,far);
      model.updateMatrixWorld(true);
      assert(model.children.every(m=>m.matrixWorld.elements.every(Number.isFinite)));
      assert.equal(model.children.filter(m=>m.visible).length,far?1:5);
    }
  }
});

test('One articulated foot stays on the deck throughout each gait and wind-up',()=>{
  const T=require('./vendor/three-0.160.0.js');
  const {createArchetypeModel,poseArchetype}=require('./awakening-creature-view.js');
  for(const kind of ['blind','rooted','diver']){
    const model=createArchetypeModel(kind);
    for(const stage of ['chase','windup','strike'])for(let i=0;i<50;i++){
      poseArchetype(model,{x:1,y:.9,z:0,heading:.8,stage},i/24);
      model.updateMatrixWorld(true);
      const low=Math.min(...[1,3].map(j=>new T.Box3().setFromObject(model.children[j],true).min.y));
      assert(Math.abs(low-.9)<.004,kind+' '+stage+' '+low);
    }
  }
});

test('At eye height the fully open shell clears the visual centre from every bearing',()=>{
  const T=require('./vendor/three-0.160.0.js');
  const {buildAwakeningView,updateAwakeningView}=require('./awakening-island-view.js');
  const {ABYSS_PLACES:{core}}=require('./awakening-island.js');
  const group=new T.Group(),view=buildAwakeningView(T,group);
  for(const phase of [1,3]){
    updateAwakeningView(view,{elapsed:phase,awakeningRun:{status:'arena',boss:{phase,phaseAge:1}}},core);
    group.updateMatrixWorld(true);
    const aim=view.core.getWorldPosition(new T.Vector3());
    for(let i=0;i<24;i++){
      const angle=i*Math.PI/12;
      const eye=new T.Vector3(core.x+7*Math.cos(angle),core.y+1.65,core.z+7*Math.sin(angle));
      const ray=new T.Raycaster(eye,aim.clone().sub(eye).normalize(),0,eye.distanceTo(aim));
      assert.equal(ray.intersectObjects(view.shells,true).length===0,phase===3);
    }
  }
});

test('Weather maps retain droplet and cloud detail without a directional bias in distant water',()=>{
  const THREE=require('./vendor/three-0.160.0.js');
  const {createWeatherMaps}=require('./procedural-textures.js');
  const {water,density}=createWeatherMaps(THREE);
  for(const texture of [water,density]){
    assert.equal(texture.wrapS,THREE.RepeatWrapping);
    assert.equal(texture.wrapT,THREE.RepeatWrapping);
    assert.ok(texture.generateMipmaps);
    const {data,width,height}=texture.image;
    const alpha=new Set();
    let x=0,y=0;
    for(let i=0;i<data.length;i+=4){
      alpha.add(data[i+3]);
      x+=data[i]; y+=data[i+1];
    }
    assert.ok(alpha.size>100);
    if(texture===water)for(const total of [x,y])assert.ok(Math.abs(total/(width*height)-127.5)<2);
  }
});
