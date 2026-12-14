import {decodeHarborKit} from './harbor-art-format.js';
import {fixSceneryTransforms} from './static-transforms.js';
import {HARBOR,harborInside} from './harbor-art-layout.js';
import {quayTideScale} from './coastal-service-marks.js';

const geomURL=new URL('./assets/harbor/harbor-kit.bin',import.meta.url);
const atlasURL=new URL('./assets/harbor/harbor-atlas.png',import.meta.url);
const islands=['pine','quarantine','breakwater'];
const roles=['mechanic','keeper','guard','porter'];
const noRaycast=()=>{};
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const smooth=t=>t*t*(3-2*t);

// The open-sea fog sheets pass through shore structures. Clip this interior in
// world space so fog outside the open door and window is still visible.
export function excludeHarborInterior(material) {
  const prior=material.onBeforeCompile,priorKey=material.customProgramCacheKey?.bind(material);
  const baseKey=priorKey?.()??'';
  material.onBeforeCompile=function(shader,renderer){
    prior?.call(this,shader,renderer);
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vHarborFogWorld;')
      .replace('#include <project_vertex>',`#include <project_vertex>
        vec4 harborFogVertex=vec4(transformed,1.0);
        #ifdef USE_INSTANCING
          harborFogVertex=instanceMatrix*harborFogVertex;
        #endif
        vHarborFogWorld=(modelMatrix*harborFogVertex).xyz;`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vHarborFogWorld;')
      .replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
        vec3 harborRoomDelta=abs(vHarborFogWorld-vec3(${HARBOR.x.toFixed(3)},${(HARBOR.y+HARBOR.eaves/2).toFixed(3)},${HARBOR.z.toFixed(3)}));
        if(all(lessThan(harborRoomDelta,vec3(${(HARBOR.width/2+.065).toFixed(3)},${(HARBOR.eaves/2+.065).toFixed(3)},${(HARBOR.depth/2+.065).toFixed(3)})))) discard;`);
  };
  material.customProgramCacheKey=()=>baseKey+'-harbor-fog-room-v1';
}

// The shop shares a baked, unlit atlas with its interior. Tint only the
// outward-facing cladding, leaving the indoor lamp pools and signs intact.
function shadeCladding(geometry) {
  const {position, normal, color} = geometry.attributes;
  for (let i=0; i<position.count; i++) {
    const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
    const side=x*normal.getX(i)>HARBOR.width/2-.13;
    const end=z*normal.getZ(i)>HARBOR.depth/2-.13;
    if (!side && !end) continue;
    const eave=smooth(clamp((y-1.10)/(HARBOR.eaves-1.10),0,1));
    const wet=1-smooth(clamp(y/.72,0,1));
    const grain=.5+.5*Math.sin(17.7*(side?z:x)+3.6*Math.sin(x*5.8+z*2.7));
    const gain=.93-.38*eave-.32*wet+.07*grain;
    color.setXYZ(i,color.getX(i)*gain, color.getY(i)*(gain+.04*eave), color.getZ(i)*(gain+.12*eave));
  }
}

function realizeGeometry(T,entry) {
  const geometry=new T.BufferGeometry();
  geometry.name='port/'+entry.id;
  for(const [name,array,size,normalized] of [
    ['position',entry.positions,3,false],['normal',entry.normals,3,true],
    ['color',entry.colors,3,true],['uv',entry.uv,2,true],
  ])geometry.setAttribute(name,new T.BufferAttribute(array,size,normalized));
  if(entry.id==='shop-shell') shadeCladding(geometry);
  geometry.setIndex(new T.BufferAttribute(entry.indices,1));
  geometry.boundingBox=new T.Box3(new T.Vector3(...entry.min),new T.Vector3(...entry.max));
  geometry.boundingSphere=geometry.boundingBox.getBoundingSphere(new T.Sphere());
  return geometry;
}

function tag(mesh,name) {
  mesh.name=name;mesh.raycast=noRaycast;
  mesh.castShadow=false;mesh.receiveShadow=false;
  mesh.userData.harborShared=true;
  return mesh;
}

// Battery-powered lenses sit on the caps of the existing bridge railings.
// Unlit materials preserve the approach marks on the lowest graphics tier.
function makeQuayLights(T) {
  const geometry=new T.SphereGeometry(1,8,4);
  const lamp=new T.MeshBasicMaterial({color:0xffffff,toneMapped:false});
  const lights=tag(new T.InstancedMesh(geometry,lamp,4),'Огни подхода · резервная сеть');
  const fixture=new T.Object3D();
  fixture.scale.set(.088,.063,.088);
  let index=0;
  for (const z of [15.63,18.16]) for (const x of [-2.016,-.485]) {
    fixture.position.set(x,HARBOR.y+1.082,z);
    fixture.updateMatrix();
    lights.setMatrixAt(index,fixture.matrix);
    lights.setColorAt(index++,new T.Color(x < -1 ? '#ffb65c' : '#9eecc9'));
  }
  lights.visible=false;
  return lights;
}

function buildCells(T,kit,group,geometryFor,mat) {
  const cells=new Map(),templates=new Map();
  for(const p of kit.placements){
    if(!cells.has(p.cell)){
      const cell=new T.Group();cell.name='Порт • '+p.cell;cell.visible=false;group.add(cell);cells.set(p.cell,cell);
      if(['distance','exterior','interior'].includes(p.cell)){
        cell.position.set(HARBOR.x,HARBOR.y,HARBOR.z);cell.rotation.y=Math.PI;
      }else if(p.cell==='bridge')cell.position.y=HARBOR.y;
    }
    const key=p.cell+'/'+p.id;
    if(!templates.has(key)) templates.set(key,[]);
    templates.get(key).push(p);
  }
  const dummy=new T.Object3D(),lit=[];
  for(const placements of templates.values()){
    const first=placements[0],geometry=geometryFor(first.id);
    // Inside the shop, the working lamps, contact and bounced light are already baked.
    const dimmable=first.cell==='interior'||first.id==='shop-shell';
    const material=dimmable?mat.room:mat.outside;
    const hasTint=placements.some(p=>p.tint);
    let mesh;
    if(placements.length===1 && !hasTint){
      mesh=new T.Mesh(geometry,material);
      mesh.position.set(first.x,first.y,first.z);mesh.rotation.set(0,first.yaw,first.roll||0);mesh.scale.setScalar(first.scale??1);
    }else{
      mesh=new T.InstancedMesh(geometry,material,placements.length);
      const color=hasTint ? new T.Color() : null;
      placements.forEach((p,i)=>{
        dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,p.yaw,p.roll||0);dummy.scale.setScalar(p.scale??1);dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
        if(color)mesh.setColorAt(i,p.tint ? color.fromArray(p.tint) : color.setRGB(1,1,1));
      });
      mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();
    }
    cells.get(first.cell).add(tag(mesh,first.id));
    if(first.cell==='exterior') mesh.castShadow=true;
    if(!dimmable && ['exterior','bridge','dock'].includes(first.cell)) mesh.receiveShadow=true;
    if(!dimmable)lit.push(mesh);
  }
  const islandBounds={};
  for(const id of islands){
    const node=cells.get(id);
    const b=new T.Box3().setFromObject(node);
    islandBounds[id]={base:b,visible:b.clone()};
  }
  group.matrixAutoUpdate=false;
  for(const cell of cells.values()) fixSceneryTransforms(cell);
  return {cells,lit,islandBounds};
}

function workerModel(T,role,geometryFor,material) {
  const group=new T.Group(),near=new T.Group();
  group.name='Сотрудник • '+role;group.visible=false;
  const part=(name,target)=>{
    const mesh=tag(new T.Mesh(geometryFor(role+'-'+name),material),role+'-'+name);
    target.add(mesh);return mesh;
  };
  group.add(near);
  const distant=part('distance',group);
  part('body',near);
  const left=part('arm-left',near),right=part('arm-right',near);
  left.position.set(.173,1.352,.005);right.position.set(-.173,1.352,.005);
  const leftLeg=part('leg-left',near),rightLeg=part('leg-right',near);
  leftLeg.position.set(.082,.841,-.004);rightLeg.position.set(-.082,.841,-.004);
  let freight=null;
  if(role==='porter'){
    freight=tag(new T.Mesh(geometryFor('crate'),material),'Ящик грузчика');
    freight.position.set(0,.957,.25);freight.scale.setScalar(.71);freight.visible=false;near.add(freight);
  }
  return {group,near,distant,left,right,leftLeg,rightLeg,freight};
}

function workerPose(role,active,t,crew,point,eye,detailRange){
  let stride=0,work=0,heading=0;
  if(role==='keeper'){
    point.set(-1.12,16.75,1.83);heading=2.53;
    if(active)work=(1+Math.sin(t*1.17))*.5;
  }else if(role==='mechanic'){
    point.set(-2.67,.9,15.91);heading=-Math.PI*.53;
    if(active)work=(1+Math.sin(t*2.35))*.5;
  }else if(role==='porter'){
    const cycle=t*.14%2, step=active?smooth(cycle>1?2-cycle:cycle):0;
    point.set(-.48+.38*step,.9,12.23+2.35*step);
    heading=active?.16+Math.PI*(smooth(clamp((cycle-.89)/.22,0,1))-smooth(clamp((cycle-1.89)/.11,0,1))):Math.PI*.42;
    stride=active?Math.sin(t*6.4)*.36:0;
    work=active?.43:0;
    crew.freight.visible=active;
  }else{
    const cycle=t*.085%2, step=active?smooth(cycle>1?2-cycle:cycle):0;
    point.set(-1.63,.90,16.02+1.50*step);
    heading=active?Math.PI*(smooth(clamp((cycle-.9)/.2,0,1))-smooth(clamp((cycle-1.9)/.1,0,1))):.85;
    stride=active?Math.sin(t*4.83)*.28:0;
  }
  crew.group.position.copy(point);crew.group.rotation.y=heading;
  crew.limbsCurrent=point.distanceToSquared(eye)<detailRange*detailRange;
  if(crew.limbsCurrent){
    crew.left.rotation.x=-stride-.13-work*.53;
    crew.right.rotation.x=stride-.10-work*(role==='mechanic'?.98:.32);
    if(role==='porter' && active){crew.left.rotation.x=-.59;crew.right.rotation.x=-.59;}
    const breathing=Math.sin(t*1.89);
    const reach=role==='mechanic'&&active?Math.sin(t*2.35-.46)*.060:0;
    crew.left.rotation.z=-.075-reach;crew.right.rotation.z=.075+reach;
    crew.leftLeg.rotation.x=stride;crew.rightLeg.rotation.x=-stride;
    crew.near.position.y=Math.abs(stride)*.039+breathing*.004;
    crew.near.rotation.z=stride*.039+breathing*.003;
    crew.near.rotation.x=role==='mechanic'&&active?.068+.038*work:role==='porter'&&active?.048:0;
  }
}

async function loadKit(){
  const response=await fetch(geomURL);
  if(!response.ok)throw new Error('Портовые модели: HTTP '+response.status);
  return response.arrayBuffer();
}

// Each worker has up to five draw calls nearby, one in the middle distance, none offshore.
// The scene owns the atlas, materials and geometries. Borrowed held-item meshes do not dispose them.
export function createHarborArt(T,scene,resources={}) {
  const group=new T.Group();group.name='Портовая служба';group.visible=false;scene.add(group);
  let disposed=false,cache=null,atlas=null,material=null,prepared=null,crew=null,visibleFrame=false;
  let priorOff=null,lastDay=-2,lastPower=null,lastSmallRange=-1,modelRange=1;
  let quayLights,tideScale;
  const point=new T.Vector3();
  const shellLevels=new WeakMap();
  const geometryFor=id=>cache?.get(id);
  const api={
    group,ready:null,
    get spatialCells(){return prepared?.cells;},
    beginWorkerView(eye){
      if(!visibleFrame||!crew)return;
      const max=api.drawDistances?.npc??64;
      const district=(eye.x-HARBOR.x)**2+(eye.z-HARBOR.z)**2;
      for(const role of roles){
        const member=crew[role];
        if(!member.hired)continue;
        member.playerVisible=member.group.visible;
        member.playerNear=member.near.visible;
        member.playerFar=member.distant.visible;
        const inRange=district<(max+24)**2 && (role!=='keeper'||eye.x*eye.x+eye.z*eye.z<55);
        if(!inRange){member.group.visible=false;continue;}
        const close=17*modelRange*(member.monitorNear===undefined?1:member.monitorNear?1.08:.92);
        const needsLimbs=!member.limbsCurrent && member.group.position.distanceToSquared(eye)<close*close;
        if(!member.playerVisible||needsLimbs)workerPose(role,member.working,member.phase,member,point,eye,close);
        const sq=member.group.position.distanceToSquared(eye);
        member.group.visible=sq<max*max;
        member.monitorNear=member.near.visible=sq<close*close;
        member.distant.visible=!member.near.visible;
      }
    },
    endWorkerView(){
      if(!visibleFrame||!crew)return;
      for(const role of roles){
        const member=crew[role];
        if(!member.hired||member.playerVisible===undefined)continue;
        member.group.visible=member.playerVisible;
        member.near.visible=member.playerNear;
        member.distant.visible=member.playerFar;
        member.playerVisible=undefined;
      }
    },
    cameraCell(id,eye,distances,features,camera) {
      if(!prepared)return;
      const dx=eye.x-HARBOR.x,dz=eye.z-HARBOR.z;
      const range=dx*dx+dz*dz;
      if(id==='exterior'||id==='distance') {
        const fov=camera.getEffectiveFOV?.()??65;
        const pitchScale=features.lod?Math.tan(65*Math.PI/360)/Math.tan(fov*Math.PI/360):1;
        const last=shellLevels.get(camera);
        const switchAt=36*modelRange*pitchScale;
        const threshold=features.lod&&last!==undefined?switchAt*(last?1.08:.92):switchAt;
        const near=range<threshold*threshold;
        shellLevels.set(camera,near);
        return id==='exterior'?near:!near&&range<Math.max(230,distances?.buildings??230)**2;
      }
      if(id==='interior' && (features.rooms||features.distance)) {
        const max=features.distance?(distances?.furniture??40):40;
        return range<(max+Math.max(HARBOR.width,HARBOR.depth)/2)**2 && eye.y<HARBOR.y+HARBOR.eaves+max;
      }
      // The quay and connecting bridge are navigation landmarks. Retain the
      // deck even when the small-object distance is short.
      if(id==='bridge'||id==='dock') {
        const max=Math.min(170,Math.max(68,distances?.buildings??68));
        return range<max*max;
      }
      if(id.startsWith('tower-')) {
        const floor=6.55+(Number(id.slice(6))-1)*3.4;
        return eye.x*eye.x+eye.z*eye.z<55 && eye.y>=floor-.10 && eye.y<floor+3.46;
      }
      const bounds=prepared.islandBounds[id];
      return bounds?.visible.containsPoint(eye);
    },
    meshFor(id){
      const geometry=geometryFor(id);
      return geometry?tag(new T.Mesh(geometry,material.held),'Предмет • '+id):null;
    },
    worldModel(id) {
      const geometry=geometryFor(id);
      if(!geometry)throw new Error('В комплекте прибрежных моделей отсутствует '+id);
      const mesh=tag(new T.Mesh(geometry,material.outside),id);
      mesh.receiveShadow=true;
      return mesh;
    },
    update(position,time=0,workers=[],shaderQuality='MEDIUM',daylight=1,detailControls,powerOn=false){
      if(!prepared||!position||disposed)return;
      group.visible=true;
      const {x,y,z}=position,dx=x-HARBOR.x,dz=z-HARBOR.z;
      const smallRange=Number.isFinite(detailControls?.smallRange)?clamp(detailControls.smallRange,.6,1.5):1;
      const lodRange=Number.isFinite(detailControls?.lodRange)?clamp(detailControls.lodRange,.6,1.5):1;
      modelRange=lodRange;
      const range=dx*dx+dz*dz,near=range<(36*lodRange)**2;
      const inside=harborInside(x,z) && y>=.63 && y<=HARBOR.y+HARBOR.eaves+.08;
      const {cells,islandBounds}=prepared;
      cells.get('distance').visible=!near&&range<230*230;
      cells.get('exterior').visible=near;
      cells.get('interior').visible=inside||(range<13*13 && z<HARBOR.z && y<5.4);
      cells.get('bridge').visible=range<(68*smallRange)**2;cells.get('dock').visible=range<(63*smallRange)**2;
      const inTower=x*x+z*z<55;
      for(let f=1;f<=4;f++){
        const floor=6.55+(f-1)*3.4;
        cells.get('tower-'+f).visible=inTower&&y>=floor-.10&&y<floor+3.46;
      }
      if(smallRange!==lastSmallRange){
        for(const bounds of Object.values(islandBounds))bounds.visible.copy(bounds.base).expandByScalar(46*smallRange);
        lastSmallRange=smallRange;
      }
      for(const id of islands) cells.get(id).visible=islandBounds[id].visible.containsPoint(position);
      const off=typeof shaderQuality==='string' && shaderQuality.toUpperCase()==='OFF';
      if(off!==priorOff){
        const next=off?material.fallback:material.outside;
        for(const m of prepared.lit)m.material=next;
        priorOff=off;
      }
      const day=clamp(Number.isFinite(daylight)?daylight:1,0,1);
      quayLights.visible=Boolean(powerOn && day < .65 && range < 145*145);
      if(Math.abs(day-lastDay)>.007 || lastPower!==powerOn){
        // The shop's baked contact and lamp pools remain legible on unlit hardware.
        // Window fill becomes blue-grey at night, while the reserve circuit restores warm work light.
        const night=1-day;
        const warm=powerOn?night:0;
        material.room.color.setRGB(.97*day+.35*night+.48*warm,.98*day+.43*night+.22*warm,day+.52*night-.09*warm);
        material.outside.color.setRGB(1-.24*night,1-.16*night,1-.10*night);
        material.fallback.color.setRGB(.22+.78*day,.26+.74*day,.31+.69*day);
        material.held.color.setRGB(.38+.62*day,.39+.61*day,.40+.60*day);
        lastDay=day;lastPower=powerOn;
      }
      for(let i=0;i<roles.length;i++){
        const role=roles[i],member=crew[role];
        const state=Array.isArray(workers)?workers.find(w=>w && (w.role===role||w.id===role)):workers?.[role];
        const workerRange=api.drawDistances?.npc??64;
        member.hired=Boolean(state);member.working=state?.status==='working';
        member.phase=time+i*1.31;member.limbsCurrent=false;
        member.group.visible=member.hired&&range<(workerRange+24)**2;
        if(!member.group.visible)continue;
        const band=api.drawDistances && member.lastNear!==undefined?(member.lastNear?1.08:.92):1;
        const close=17*lodRange*band;
        workerPose(role,member.working,member.phase,member,point,position,close);
        const sq=point.distanceToSquared(position);
        member.group.visible=sq<workerRange*workerRange && (role!=='keeper'||inTower);
        member.near.visible=sq<close*close;member.distant.visible=!member.near.visible;
        member.lastNear=member.near.visible;
      }
      visibleFrame=true;
    },
    dispose(){
      if(disposed)return;disposed=true;group.removeFromParent();
      group.traverse(mesh=>{if(mesh.isInstancedMesh)mesh.dispose();});
      if(cache)for(const geometry of new Set(cache.values()))geometry.dispose();
      if(quayLights){quayLights.geometry.dispose();quayLights.material.dispose();}
      tideScale?.geometry.dispose();
      if(material)for(const mat of Object.values(material))mat.dispose();
      if(atlas)atlas.dispose();cache=prepared=crew=null;
    },
  };
  api.ready=(async()=>{
    const texturePromise=resources.loadAtlas?resources.loadAtlas():new T.TextureLoader().loadAsync(atlasURL.href);
    const loaded=await Promise.allSettled([(resources.loadKit??loadKit)(),texturePromise]);
    if(loaded[1].status==='fulfilled')atlas=loaded[1].value;
    if(disposed){atlas?.dispose();return api;}
    const failure=loaded.find(result=>result.status==='rejected');
    if(failure){api.dispose();throw failure.reason;}
    try {
      const kit=decodeHarborKit(loaded[0].value);
      atlas.colorSpace=T.SRGBColorSpace;atlas.anisotropy=2;atlas.name='Порт • общий атлас';
      const shared={map:atlas,vertexColors:true};
      material={room:new T.MeshBasicMaterial(shared),held:new T.MeshBasicMaterial(shared),
        outside:new T.MeshLambertMaterial({...shared,emissive:0x171b18}),fallback:new T.MeshBasicMaterial(shared)};
      for(const [id,mat] of Object.entries(material)){mat.name='harbor/'+id;mat.userData.harborShared=true;}
      cache=new Map();
      for(const [id,model] of kit.models) cache.set(id,model.sharedWith?cache.get(model.sharedWith):realizeGeometry(T,model));
      prepared=buildCells(T,kit,group,geometryFor,material);
      tideScale=quayTideScale(T);tideScale.position.set(-.485,.26,15.567);tideScale.rotation.y=Math.PI;
      prepared.cells.get('bridge').add(tideScale);
      quayLights=makeQuayLights(T);group.add(quayLights);
      crew=Object.fromEntries(roles.map(role=>[role,workerModel(T,role,geometryFor,material.held)]));
      for(const role of roles)group.add(crew[role].group);
      group.visible=visibleFrame;
      return api;
    } catch(error){api.dispose();throw error;}
  })();
  return api;
}
