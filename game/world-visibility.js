import {behindDivider,islandRoom,prepareDivider,safelyInside,seesOpening,shopRoom} from './world-visibility-portals.js';
import {vegetationLevel} from './world-visibility-vegetation.js';

const defaultFeatures=Object.freeze({frustum:true,distance:true,rooms:true,lod:true});
const isDrawObject=node=>node.isMesh||node.isSprite||node.isPoints||node.isLine;
const hiddenLayer=1<<30;

function measureSection(T,node,children=[]) {
  const box=new T.Box3(),temp=new T.Box3();
  let count=0,casts=false,unbounded=false;
  node.updateWorldMatrix(true,false);
  const known=new Map(children.map(section=>[section.node,section]));
  function inspect(child) {
    const section=known.get(child);
    if(section){
      count+=section.count;casts ||= section.casts;
      unbounded ||= section.unbounded;box.union(section.box);
      return;
    }
    if(child.matrixAutoUpdate||child.matrixWorldAutoUpdate)child.updateWorldMatrix(false,false);
    if(child.isLight)unbounded=true;
    if(isDrawObject(child)&&child.layers.mask!==hiddenLayer) {
      count++;
      casts ||= child.castShadow;
      const shape=child.isInstancedMesh?child:child.geometry;
      if(!shape || !child.frustumCulled)unbounded=true;
      else {
        if(!shape.boundingBox)shape.computeBoundingBox();
        if(shape.boundingBox)box.union(temp.copy(shape.boundingBox).applyMatrix4(child.matrixWorld));
        else unbounded=true;
      }
    }
    for(const nested of child.children)inspect(nested);
  }
  inspect(node);
  return {box,count,casts,unbounded};
}

function record(T,node,label,kind,options={}) {
  const bounds=measureSection(T,node,options.children);
  // Picking up loot and swinging lids can leave their resting AABB. The
  // room's walls are the conservative boundary for its animated contents.
  if(options.room)bounds.box.union(options.room.box).expandByScalar(.35);
  return {node,label,kind,children:[],...bounds,...options,active:true,lod:0};
}

// Draw a prefix of each static instance buffer. Sorting happens once while the
// island is loading. Keep exterior walls, apertures and broad roof panels at
// every level; remove progressively smaller brackets, trim and seam strips.
function buildingLevels(shell) {
  const result=[];
  shell.traverse(mesh=>{
    if(!mesh.isInstancedMesh||mesh.count<3)return;
    const source=mesh.instanceMatrix.array,order=[[],[],[],[]];
    for(let i=0;i<mesh.count;i++){
      const p=i*16;
      const x=Math.hypot(source[p],source[p+1],source[p+2]);
      const y=Math.hypot(source[p+4],source[p+5],source[p+6]);
      const z=Math.hypot(source[p+8],source[p+9],source[p+10]);
      const min=Math.min(x,y,z),max=Math.max(x,y,z),mid=x+y+z-min-max;
      const level=mid<.12?3:mid<.20?2:mid<.31&&min<.13?1:0;
      order[level].push(i);
    }
    if(order[0].length===mesh.count)return;
    const copy=source.slice(),colors=mesh.instanceColor?.array,originalColors=colors?.slice();
    const counts=[];
    let dest=0;
    for(const bucket of order){
      for(const src of bucket){
        source.set(copy.subarray(src*16,src*16+16),dest*16);
        if(colors)colors.set(originalColors.subarray(src*3,src*3+3),dest*3);
        dest++;
      }
      counts.push(dest);
    }
    mesh.instanceMatrix.needsUpdate=true;
    if(colors)mesh.instanceColor.needsUpdate=true;
    result.push({mesh,counts:counts.reverse()});
  });
  return result;
}

function whollyInWing(d,part) {
  const {box}=part;
  return !part.unbounded && !box.isEmpty() && d.box.containsBox(box) &&
    (box.max[d.axis]<d.plane-.15 || box.min[d.axis]>d.plane+.15);
}

function partitionFurnishings(T,room,d) {
  if(!d)return [];
  const parts=[];
  function add(owner,node) {
    const part=record(T,node,node.name||room.spec.id,'partition-detail');
    if(whollyInWing(d,part)){part.partition=d;owner.push(part);}
  }
  // All these transforms are static. Hinges and animated instrumentation
  // stay in the normal furniture list; shared batches are never split.
  for(const node of room.furnishings.children) {
    if(node.isInstancedMesh)add(parts,node);
    if(node===room.supply) {
      const models=[];
      for(const model of node.children)add(models,model);
      if(models.length)parts.push(record(T,node,node.name,'partition-container',{children:models,partitionContainer:d}));
    }
  }
  return parts;
}

export function* prepareIslandVisibility(T,id,island) {
  if(island.visibilitySection)return;
  const children=[],rooms=[];
  for(const room of island.buildings) {
    const enclosure=islandRoom(T,room);
    rooms.push(enclosure);
    const root=new T.Group();
    root.name=room.spec.name??room.spec.id;
    root.matrixAutoUpdate=false;
    island.group.add(root);
    if(room.shell)root.add(room.shell);
    if(room.entryways)root.add(room.entryways);
    root.add(room.detail);
    const parts=[];
    if(room.shell)parts.push(record(T,room.shell,room.spec.id,'building-shell',{
      instanceLod:buildingLevels(room.shell),
    }));
    const contents=[];
    if(room.furnishings)contents.push(record(T,room.furnishings,room.spec.id+' · мебель','furnishings',{
      category:'furniture',children:partitionFurnishings(T,room,enclosure.divider),
    }));
    for(const item of room.items??[]) {
      const part=record(T,item,item.name||room.spec.id,'item',{category:'items'});
      if(enclosure.divider && whollyInWing(enclosure.divider,part)) {
        part.partition=enclosure.divider;
        part.restY=item.position.y;
      }
      contents.push(part);
    }
    parts.push(record(T,room.detail,room.spec.id+' · интерьер','room',{
      room:enclosure,category:room.furnishings?null:'furniture',children:contents,
    }));
    const building=record(T,root,room.spec.id,'building',{children:parts,category:'buildings'});
    building.box.expandByScalar(.35);
    children.push(building);
    yield;
  }
  if(island.decor) {
    const sectors=(island.decor.userData.visibilitySectors??[]).map(node=>
      record(T,node,node.name,'island-sector',{
        category:node.userData.drawCategory,lodMeshes:node.userData.lodMeshes,
        treeScale:node.userData.treeScale??1,
      }));
    children.push(record(T,island.decor,id+' · берег','island-decor',{children:sectors}));
    yield;
  }
  const section=record(T,island.group,id,'island',{children,rooms,category:'islands'});
  section.box.expandByScalar(3);
  island.visibilitySection=section;
}

function counters() {
  return {totalObjects:0,visibleObjects:0,frustumCulled:0,occlusionCulled:0,distanceCulled:0,
    inheritedHidden:0,sectorsTested:0,skippedPickingProxies:0,skippedMatrixBranches:0,lodCounts:[0,0,0,0,0]};
}

function reset(stats) {
  for(const key of Object.keys(stats)) {
    if(key==='lodCounts')stats.lodCounts.fill(0);
    else stats[key]=0;
  }
}

function gridForCoast(T,coast) {
  const cells=new Map();
  coast.updateWorldMatrix(true,true);
  const point=new T.Vector3();
  for(const child of coast.children.slice()) {
    if(!child.isMesh || child.children.length || child.matrixAutoUpdate || child.layers.mask===hiddenLayer)continue;
    const {box,unbounded}=measureSection(T,child);
    if(unbounded||box.isEmpty())continue;
    box.getCenter(point);
    const key=Math.floor(point.x/8)+','+Math.floor(point.z/8);
    let group=cells.get(key);
    if(!group) {
      group=new T.Group();
      group.name='Сектор мыса '+key;
      group.matrixAutoUpdate=false;
      coast.add(group);
      cells.set(key,group);
    }
    // Both parents have the same transform. Keep the existing local matrix,
    // picking identity, material, and any shared instance attributes.
    group.add(child);
  }
  return [...cells.values()].map(group=>record(T,group,group.name,'coast-sector'));
}

export class WorldVisibilityManager {
  constructor(T,renderer) {
    this.T=T;
    this.renderer=renderer;
    this.features={...defaultFeatures};
    this.distances={};
    this.frustum=new T.Frustum();
    this.projection=new T.Matrix4();
    this.eye=new T.Vector3();
    this.shop=shopRoom(T);
    this.rooms=[this.shop];
    this.home=[];
    this.port=[];
    this.tower=[];
    this.islands=[];
    this.landmarks=[];
    this.landmarkCache=new WeakMap();
    this.islandSections=new Map();
    this.coast=renderer.scene.getObjectByName('Мыс и причал');
    if(this.coast) {
      const sectors=gridForCoast(T,this.coast);
      this.home.push(record(T,this.coast,'Мыс и причал','coast',{children:sectors}));
    }
    this.passes={main:counters(),beam:counters()};
    this.changed=[];
    this.exposed=[];
    this.lodChanged=[];
    this.instanceChanges=[];
    this.shadowCasters=[];
    this.transitions=new WeakMap();
    this.lodTransitions=new WeakMap();
    this.matrixGuards=new WeakSet();
    const gl=renderer.gl;
    if(gl) {
      const render=gl.render;
      const manager=this;
      gl.render=function(scene,camera) {
        if(scene!==renderer.scene||(camera!==renderer.camera&&camera!==renderer.beamCamera))
          return render.call(this,scene,camera);
        return manager.renderPass(render,this,scene,camera);
      };
    }
  }

  setFeatures(values) {
    for(const key of Object.keys(defaultFeatures)) {
      if(typeof values?.[key]==='boolean')this.features[key]=values[key];
    }
  }

  set distances(value) {
    this._distances=value;
    if(this.renderer.harborArt)this.renderer.harborArt.drawDistances=value;
  }
  get distances(){return this._distances;}

  sync() {
    const T=this.T,r=this.renderer,kit=r.towerKit;
    if(this.sceneChildren!==r.scene.children.length) {
      this.sceneChildren=r.scene.children.length;
      this.indexMatrixGroups(r.scene);
    }
    if(kit && this.kit!==kit) {
      this.kit=kit;
      const floors=(r.towerRendering?.sectors??[]).map(node=>record(T,node,node.name,'tower-floor'));
      this.tower=[record(T,kit,kit.name,'tower',{children:floors})];
      this.proxySource=null;
    }
    const cells=r.harborArt?.spatialCells;
    if(cells && this.portCells!==cells) {
      this.portCells=cells;
      this.port=[];
      for(const [id,node] of cells) {
        this.port.push(record(T,node,id,'port-sector',{
          room:id==='interior'?this.shop:null,
          category:id==='interior'?'furniture':id.startsWith('tower-')?'decor':null,
          baseLod:id==='distance'?2:0,
        }));
      }
      this.indexMatrixGroups(r.harborArt.group);
    }
    const view=r.expeditionView;
    if(!view?.islands)return;
    if(this.revision===view.islandRevision && this.map===view.islands &&
        this.islandSections.size===view.islands.size)return;
    this.map=view.islands;this.revision=view.islandRevision;
    this.rooms=[this.shop];
    this.islands=[];
    this.landmarks=[];
    for(const key of this.islandSections.keys())if(!view.islands.has(key))this.islandSections.delete(key);
    for(const [id,island] of view.islands) {
      let section=this.islandSections.get(id);
      if(section?.node!==island.group) {
        // Synchronous path supports existing host fixtures created without the
        // streaming scheduler. Production islands arrive with the index ready.
        if(!island.visibilitySection)for(const _ of prepareIslandVisibility(T,id,island)){}
        section=island.visibilitySection;
        this.indexMatrixGroups(island.group);
        this.islandSections.set(id,section);
      }
      this.islands.push(section);
      this.rooms.push(...section.rooms);
    }
    for(const entry of view.streaming?.records??[]) {
      const island=entry.island,node=view.landmarks?.get(island.id);
      if(!node)continue;
      let mark=this.landmarkCache.get(node);
      if(!mark) {
        mark=record(T,node,island.id+' · ориентир','landmark',{baseLod:3});
        mark.height=node.position.y;
        this.landmarkCache.set(node,mark);
      }
      const detail=this.islandSections.get(island.id);
      if(detail){detail.islandPlan=island;detail.marker=mark;}
      mark.islandPlan=island;mark.detail=detail;
      this.landmarks.push(mark);
    }
  }

  // r160 visits forced descendants even when visible=false, including ships
  // below the waterline and hidden hands. Only suppress a render-owned walk.
  // Outside render, CPU queries and explicit forced updates retain semantics.
  indexMatrixGroups(node) {
    if(!node || !node.matrixWorldAutoUpdate)return;
    if(node.isGroup && node.children.length>0 && !this.matrixGuards.has(node)) {
      this.matrixGuards.add(node);
      const owner=this;
      let dirty=false;
      // Resolve the inherited implementation at call time so renderer profiling
      // can still instrument Object3D.prototype after the scene has loaded.
      const original=Object.hasOwn(node,'updateMatrixWorld')?node.updateMatrixWorld:null;
      node.updateMatrixWorld=function(force) {
        if(owner.matrixPass && !this.visible) {
          dirty=true;owner.matrixPass.skippedMatrixBranches++;
          return;
        }
        const catchUp=dirty;dirty=false;
        return (original??Object.getPrototypeOf(this).updateMatrixWorld).call(this,force||catchUp);
      };
    }
    for(const child of node.children)this.indexMatrixGroups(child);
  }

  // Kept explicitly callable at load time, prior to handing control to the player.
  prepare() {
    this.sync();
    this.refreshProxies();
  }

  refreshProxies() {
    const tower=this.renderer.tower;
    if(!this.kit || !tower)return;
    if(this.proxySource===tower.children && this.proxyLength===tower.children.length)return;
    this.proxySource=tower.children;
    this.proxyLength=tower.children.length;
    this.colorChildren=tower.children.filter(node=>!(node.isMesh && !node.children.length && node.layers.mask===hiddenLayer));
  }

  mark(section,reason,lod) {
    if(this.mainPass) {
      section.active=!reason;
      section.lod=lod;
      section.reason=reason;
    }
  }

  visit(section,stats) {
    stats.sectorsTested++;
    const {node,count,box}=section;
    let reason=null;
    let level=section.baseLod??0;
    const portState=section.kind==='port-sector' && this.renderer.harborArt?.cameraCell;
    if(portState && (this.features.distance||this.features.rooms||this.features.lod||!this.mainPass)) {
      const desired=portState(section.label,this.eye,this.distances,this.features,this.camera);
      if(desired===true && !node.visible){node.visible=true;this.exposed.push(node);}
      if(desired===false && node.visible && !(this.preserveCasters&&section.casts)){
        node.visible=false;this.changed.push(node);
      }
    }
    if(section.kind==='landmark' && (this.features.distance||!this.mainPass)) {
      const desired=section.showLandmark;
      if(desired && !node.visible){node.visible=true;this.exposed.push(node);}
      if(!desired && node.visible){node.visible=false;this.changed.push(node);}
    }
    if(this.features.rooms && section.room?.divider)prepareDivider(section.room,this.eye,this.frustum,this.expedition?.opened);
    if(!node.visible)reason='inheritedHidden';
    else if(section.marker?.showLandmark)reason='distanceCulled';
    else if(!section.unbounded && !box.isEmpty() && !(this.preserveCasters && section.casts)) {
      if(this.features.frustum && !this.frustum.intersectsBox(box))reason='frustumCulled';
      else if(this.features.rooms && this.closedRoom && this.closedRoom!==section.room &&
        !this.closedRoom.box.intersectsBox(box))reason='occlusionCulled';
      else if(this.features.rooms && section.room && !safelyInside(section.room,this.eye) &&
          !seesOpening(section.room,this.eye,this.frustum,this.expedition?.opened))reason='occlusionCulled';
      else if(this.features.rooms && section.partition &&
          (section.restY===undefined || section.restY===node.position.y) &&
          behindDivider(section.partition,box,this.eye))reason='occlusionCulled';
      else if(this.features.distance && section.category && !(section.kind==='island' && this.mainPass &&
        this.expedition?.player?.zone===section.label && !this.expedition.afloat)) {
        const limit=this.distances?.[section.category];
        if(Number.isFinite(limit)) {
          const margin=Math.max(1,limit*.08);
          const hidden=this.history.get(section)??false;
          const d=section.islandPlan ?
            Math.max(0,Math.hypot(this.eye.x-section.islandPlan.x,this.eye.z-section.islandPlan.z)-section.islandPlan.r):
            box.distanceToPoint(this.eye);
          const outside=d>(hidden?limit:limit+margin);
          this.history.set(section,outside);
          if(outside)reason='distanceCulled';
        }
      }
    }
    if(reason) {
      level=4;
      if(node.visible) {
        this.changed.push(node);node.visible=false;
        if(this.shadowRestore && section.casts)this.shadowCasters.push(node);
      }
      stats[reason]+=count;
      stats.lodCounts[4]+=count;
    }else{
      if(section.kind==='tower-floor'||section.kind==='tower')level=this.renderer.towerRendering?.level??0;
      if(this.features.lod && section.lodMeshes?.length && !(this.preserveCasters && section.casts)) {
        const distance=section.box.distanceToPoint(this.eye);
        level=vegetationLevel(distance,this.lodHistory.get(section),this.lodScale*section.treeScale);
        this.lodHistory.set(section,level);
        if(level>0)for(const item of section.lodMeshes){
          this.lodChanged.push(item);
          item.mesh.geometry=item.levels[level];
        }
      }
      if(this.features.lod && section.instanceLod?.length && !(this.preserveCasters && section.casts)) {
        level=vegetationLevel(section.box.distanceToPoint(this.eye),this.lodHistory.get(section),this.lodScale);
        this.lodHistory.set(section,level);
        if(level>0)for(const item of section.instanceLod){
          this.instanceChanges.push(item);item.mesh.count=item.counts[level];
        }
      }
      let owned=count;
      for(const child of section.children) {
        // Exterior/window views retain the existing batches and skip the
        // additional bounds tests for subdivisions of the furnishings.
        if((child.kind==='partition-detail'||child.partitionContainer) &&
            !(this.features.rooms && (child.partition??child.partitionContainer).active))continue;
        this.visit(child,stats);
        owned-=child.count;
      }
      stats.visibleObjects+=owned;
      stats.lodCounts[level]+=owned;
    }
    this.mark(section,reason,level);
  }

  renderPass(render,gl,scene,camera) {
    this.sync();
    this.refreshProxies();
    camera.updateWorldMatrix(true,false);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.camera=camera;
    this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection,camera.coordinateSystem);
    this.mainPass=camera===this.renderer.camera;
    const activeShadows=Boolean(gl.shadowMap?.enabled&&(gl.shadowMap.autoUpdate||gl.shadowMap.needsUpdate));
    const shadowRender=gl.shadowMap?.render;
    this.shadowRestore=Boolean(activeShadows && typeof shadowRender==='function');
    this.preserveCasters=activeShadows && !this.shadowRestore;
    this.closedRoom=null;
    if(this.features.rooms) {
      for(const room of this.rooms) {
        if(safelyInside(room,this.eye)&&!seesOpening(room,this.eye,this.frustum,this.expedition?.opened)) {
          this.closedRoom=room;break;
        }
      }
    }
    if(!this.transitions.has(camera))this.transitions.set(camera,new WeakMap());
    this.history=this.transitions.get(camera);
    if(!this.lodTransitions.has(camera))this.lodTransitions.set(camera,new WeakMap());
    this.lodHistory=this.lodTransitions.get(camera);
    const fov=camera.getEffectiveFOV?.()??65;
    this.lodScale=Math.tan(65*Math.PI/360)/Math.tan(fov*Math.PI/360);
    const stats=this.passes[this.mainPass?'main':'beam'];
    reset(stats);
    for(const mark of this.landmarks) {
      const island=mark.islandPlan;
      const d=Math.max(0,Math.hypot(this.eye.x-island.x,this.eye.z-island.z)-island.r);
      const pinned=this.mainPass && !this.expedition?.afloat && this.expedition?.player?.zone===island.id;
      const horizon=this.distances?.islands??750;
      const detailRange=Math.min(100,Math.max(28,this.distances?.buildings??100));
      const moving=island.id==='abyss' && this.expedition?.awakeningRise<1;
      if(moving || island.id==='abyss' && mark.height!==mark.node.position.y){
        const dy=mark.node.position.y-mark.height;
        mark.box.min.y+=dy;mark.box.max.y+=dy;mark.height=mark.node.position.y;
      }
      mark.showLandmark=(this.features.distance||!this.mainPass) && !pinned && d<=horizon &&
        (moving||!mark.detail||(!this.mainPass && d>detailRange+17));
    }
    const tower=this.renderer.tower;
    let source=null;
    try {
      for(const list of [this.home,this.port,this.tower,this.islands,this.landmarks])for(const section of list) {
        stats.totalObjects+=section.count;
        this.visit(section,stats);
      }
      if(this.features.frustum && this.colorChildren && !(camera.layers.mask & hiddenLayer)) {
        source=tower.children;
        tower.children=this.colorChildren;
        stats.skippedPickingProxies=source.length-this.colorChildren.length;
      }
      if(this.features.frustum)this.matrixPass=stats;
      if(this.shadowRestore && (this.shadowCasters.length||this.lodChanged.length||this.instanceChanges.length)) {
        const owner=this;
        gl.shadowMap.render=function(...args) {
          // The color list has already been collected. Restore casters only
          // for Three's shadow projection, including behind-camera casters.
          for(const node of owner.shadowCasters){
            node.visible=true;
            if(node.matrixWorldAutoUpdate)node.updateWorldMatrix(true,true);
          }
          for(const item of owner.lodChanged){item.shadowGeometry=item.mesh.geometry;item.mesh.geometry=item.levels[0];}
          for(const item of owner.instanceChanges){item.shadowCount=item.mesh.count;item.mesh.count=item.counts[0];}
          try{return shadowRender.apply(this,args);}
          finally{
            for(const node of owner.shadowCasters)node.visible=false;
            for(const item of owner.lodChanged)item.mesh.geometry=item.shadowGeometry;
            for(const item of owner.instanceChanges)item.mesh.count=item.shadowCount;
          }
        };
      }
      return render.call(gl,scene,camera);
    }finally{
      this.matrixPass=null;
      if(this.shadowRestore)gl.shadowMap.render=shadowRender;
      this.shadowCasters.length=0;
      if(source)tower.children=source;
      for(const node of this.changed)node.visible=true;
      this.changed.length=0;
      for(const node of this.exposed)node.visible=false;
      this.exposed.length=0;
      for(const item of this.lodChanged)item.mesh.geometry=item.levels[0];
      this.lodChanged.length=0;
      for(const item of this.instanceChanges)item.mesh.count=item.counts[0];
      this.instanceChanges.length=0;
    }
  }

  snapshot(){return this.passes.main;}
  lastPass(name){return this.passes[name];}
  diagnosticBounds() {
    const output=[];
    function collect(section,parentActive) {
      const active=parentActive&&section.active;
      output.push({box:section.box,active,lod:active?section.lod:4,kind:section.kind,label:section.label});
      for(const child of section.children)collect(child,active);
    }
    for(const list of [this.home,this.port,this.tower,this.islands,this.landmarks])for(const section of list)collect(section,true);
    return output;
  }
}
