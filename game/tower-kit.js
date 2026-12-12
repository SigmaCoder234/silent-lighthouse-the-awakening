import * as THREE from 'three';
import {TOWER,towerWallRadius} from './tower-layout.js';
import {levelForDistance,isRoomOccluded} from './tower-rendering.js';
import {masonryCourses} from './tower-masonry.js';
import {towerOcclusion,towerLightUV} from './tower-occlusion.js';
import {fixSceneryTransforms} from './static-transforms.js';
import {watchFloorMark} from './coastal-service-marks.js';

const noRaycast=()=>{};
const shelfTop=TOWER.floorBase+TOWER.floorRise*3;
const floorOf=y=>Math.max(1,Math.min(4,1+Math.floor((y-TOWER.floorBase+.08)/TOWER.floorRise)));
const interior=new Set(['stairs','storage','furniture','optics','optical-glass']);

// Structure meshes are already generated from the same analytic plan used by
// the walk and interaction systems. Partition their visible triangles by floor
// and material. The original interaction objects retain their identity and pose.
function batchArchitecture(renderer) {
  const tower=renderer.tower;
  const stock=Object.values(renderer.towerStock?.stocks??{}).flat(2);
  const dynamic=new Set([...stock,renderer.towerStock?.weight,renderer.consoleTarget]);
  const cells=new Map(),normalMatrix=new THREE.Matrix3(),point=new THREE.Vector3(),normal=new THREE.Vector3();
  for(const source of tower.children){
    if(!source.isMesh)continue;
    let role=source.userData.towerKitModule;
    if(!role && !dynamic.has(source) && source.material!==renderer.lampMat &&
        source.material.isMeshStandardMaterial && !source.material.transparent &&
        Math.hypot(source.position.x,source.position.z)<towerWallRadius(source.position.y)-TOWER.wallDepth-.10)
      role='furniture';
    if(!role)continue;
    // Layer 30 has no camera. The CPU picking index calls Mesh.raycast directly.
    source.layers.set(30);
    if(source.userData.nativeBench)continue;
    const geometry=source.geometry,{position,normal:directions,uv}=geometry.attributes;
    const floorEntries=new Map(),index=geometry.index?.array;
    const matrix=source.matrixWorld;
    normalMatrix.getNormalMatrix(matrix);
    const xyz=new Float32Array(position.count*3);
    for(let i=0;i<position.count;i++){
      point.fromBufferAttribute(position,i).applyMatrix4(matrix).toArray(xyz,i*3);
    }
    // Keep windows, handrails and decorative fittings to middle distance. Small
    // fixtures inside the opaque shell have no far silhouette.
    const maxLevel=interior.has(role) ? (role==='stairs'?1:0) :
      geometry.type==='BoxGeometry' && role!=='glazing' ? 1 : 2;
    for(let t=0;t<(index?.length??position.count);t+=3){
      const a=index?index[t]:t,b=index?index[t+1]:t+1,c=index?index[t+2]:t+2;
      const y=(xyz[a*3+1]+xyz[b*3+1]+xyz[c*3+1])/3;
      const floor=floorOf(y);
      let entry=floorEntries.get(floor);
      if(!entry){
        const key=role+'/'+floor+'/'+source.material.id+'/'+maxLevel;
        if(!cells.has(key))cells.set(key,{role,floor,maxLevel,material:source.material,position:[],normal:[],uv:[],indices:[]});
        entry={cell:cells.get(key),vertices:new Map()};
        floorEntries.set(floor,entry);
      }
      const {cell,vertices}=entry;
      for(let k=0;k<3;k++){
        const i=k===0?a:k===1?b:c;
        let out=vertices.get(i);
        if(out===undefined){
          out=cell.position.length/3;vertices.set(i,out);
          cell.position.push(xyz[i*3],xyz[i*3+1],xyz[i*3+2]);
          normal.fromBufferAttribute(directions,i).applyNormalMatrix(normalMatrix);
          cell.normal.push(normal.x,normal.y,normal.z);
          // Hand-sized stone flags and narrow floorboards keep their metre scale.
          const grain=role==='decks'?(source.material.userData.surfaceFamily==='deck'?2.35:1.55):
            source.material.userData.surfaceFamily==='plaster'?1.85:1;
          cell.uv.push(uv.getX(i)*grain,uv.getY(i)*grain);
        }
        cell.indices.push(out);
      }
    }
  }
  const entries=[];
  const occlusion=towerOcclusion(THREE);
  for(const cell of cells.values()){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(cell.position,3));
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(cell.normal,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(cell.uv,2));
    if(cell.material.userData.towerMaterial==='lime' ||
        (cell.role==='decks' && ['slab','deck'].includes(cell.material.userData.towerMaterial))) {
      const uv=[];
      for(let i=0;i<cell.position.length;i+=3)
        uv.push(...towerLightUV(cell,cell.position[i],cell.position[i+1],cell.position[i+2]));
      geometry.setAttribute('uv1',new THREE.Float32BufferAttribute(uv,2));
      cell.material.aoMap=occlusion;
    }
    geometry.setIndex(cell.indices);geometry.computeBoundingBox();geometry.computeBoundingSphere();
    const mesh=new THREE.Mesh(geometry,cell.material);
    mesh.name=cell.role+' · '+cell.floor;
    mesh.userData.towerKitModule=cell.role;
    mesh.raycast=noRaycast;
    mesh.castShadow=mesh.receiveShadow=!cell.material.transparent;
    entries.push({mesh,floor:cell.floor,maxLevel:cell.maxLevel,bounds:geometry.boundingBox,clip:interior.has(cell.role)});
  }
  return entries;
}

export async function loadTowerKit(renderer) {
  const kit=new THREE.Group(),tower=renderer.tower;
  const art=renderer.harborArt;
  await art.ready;
  kit.name='Маяк Ольма · программные модули';
  tower.updateWorldMatrix(true,true);
  const entries=batchArchitecture(renderer);
  for(let floor=1;floor<=3;floor++){
    const mesh=watchFloorMark(THREE,floor),y=TOWER.floorBase+(floor-1)*TOWER.floorRise+1.62;
    const angle=.88, r=towerWallRadius(y)-TOWER.wallDepth-.075;
    mesh.position.set(Math.sin(angle)*r,y,Math.cos(angle)*r);
    mesh.rotation.y=angle+Math.PI;
    mesh.updateMatrix();
    entries.push({mesh,floor,maxLevel:0,bounds:mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix),clip:true});
  }
  const fixture=(id,x,y,z,yaw=0,maxLevel=1,clip=true,minLevel=0)=>{
    const mesh=art.worldModel(id);
    mesh.position.set(x,y,z);mesh.rotation.y=yaw;mesh.updateMatrix();
    entries.push({mesh,maxLevel,minLevel,bounds:mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix),clip});
  };
  for(const [id,station] of [['oil-bench',TOWER.stations.oil],['wick-bench',TOWER.stations.workbench],['watch-controls',TOWER.stations.console]])
    fixture(id,station.x,station.y,station.z);
  const wick=TOWER.stations.workbench;
  fixture('wick-patterns',wick.x+.21,wick.y+.886,wick.z-.27,-.11);
  const rack=TOWER.storeRack;
  fixture('tower-gallery-brackets',0,shelfTop,0,0,2,false);
  fixture('tower-daymark-distance',0,TOWER.floorBase+TOWER.floorRise,0,0,2,false,2);
  for(const id of ['stores-shelves','stores-ledger'])fixture(id,rack.x,rack.y,rack.z,rack.angle);
  for(const panel of TOWER.wallPanels) fixture('panel-cabinet',panel.x,panel.y,panel.z,panel.angle+Math.PI);
  const workY=TOWER.stations.workbench.y+1.57,workR=towerWallRadius(workY)-TOWER.wallDepth-.10,a=-1.42;
  fixture('base-toolboard',Math.sin(a)*workR,workY,Math.cos(a)*workR,a+Math.PI);
  for(const mesh of masonryCourses())entries.push({mesh,maxLevel:1,clip:false});
  const sectors=Array.from({length:TOWER.floorCount},(_,i)=>{
    const floor=new THREE.Group();
    floor.name='Архитектура этажа '+(i+1);
    kit.add(floor);
    return floor;
  });
  for(const entry of entries){
    if(!entry.floor){
      entry.bounds ??= new THREE.Box3().setFromObject(entry.mesh);
      entry.floor=floorOf((entry.bounds.min.y+entry.bounds.max.y)*.5);
    }
    sectors[entry.floor-1].add(entry.mesh);
  }
  tower.add(kit);fixSceneryTransforms(kit);
  renderer.towerKit=kit;
  const priorLevels=new WeakMap(),lastEye=new THREE.Vector3(Infinity,0,0);
  let lastInside,lastLevel;
  const state={kit,sectors,level:0,hidden:0,apply(camera,inside,quality,controls){
    const eye=camera.position,distance=Math.hypot(eye.x,eye.z);
    const inRoom=inside && distance<(eye.y>shelfTop?TOWER.lantern.radius-.12:towerWallRadius(eye.y)-.29);
    const minLevel=controls?.coarseModels&&!inRoom?1:0;
    const level=Math.max(minLevel,levelForDistance(distance/(controls?.lodRange||1),priorLevels.get(camera),quality));
    priorLevels.set(camera,level);
    if(lastEye.equals(eye)&&lastInside===inRoom&&lastLevel===level)return;
    lastEye.copy(eye);lastInside=inRoom;lastLevel=level;
    let hidden=0;
    for(const entry of entries) {
      entry.mesh.visible=level>=(entry.minLevel??0) && level<=entry.maxLevel && !(inRoom&&entry.clip&&isRoomOccluded(eye,entry.bounds));
      if(!entry.mesh.visible)hidden++;
    }
    state.level=level;state.hidden=hidden;
  }};
  renderer.towerRendering=state;renderer.shadowAt=-Infinity;
  return kit;
}
