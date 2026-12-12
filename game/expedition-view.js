import * as THREE from 'three';
import { HOME, ROW_PERIOD } from './expedition.js';
import { beginIslandView, disposeIslandView, islandProgramSources, makeSupply, prepareIslandPalette, retireIslandView, updateIslandView } from './archipelago-view.js';
import { IslandStreaming } from './island-streaming.js';
import { islandLandmark } from './island-landmark.js';
import { awakeningWarmup, makeTideLights } from './awakening-island-view.js';
import { creatureProgramSource } from './awakening-creature-view.js';
import { riseOffset } from './awakening-island.js';
import { createSeaMailView } from './sea-event-view.js';

import { bindSurface, bindEffect, getSurfaceMaterial, exposeToRain } from './surface-library.js';
import { scaleBoxTexture } from './coastal-view.js';
import { boatFittings } from './native-coastal-layout.js';
const boatFinishes = {
  wood:['oak','#dfc09e'], paint:['painted-board','#598783'], darkWood:['oak','#90816d','weathered'],
  oar:['oak','#bd9c7d'], newOar:['oak','#e1bf8c'], leather:['leather','#8f7561'],
  cloth:['cloth','#a3a890'], metal:['iron','#939e9c'], gold:['bronze','#d3ac69'],
  rope:['rope','#c1ab84'],
};
const wetFinishes={wood:.39,paint:.31,metal:.34,gold:.28,darkWood:.38,oar:.43,newOar:.40};
const materials = Object.fromEntries(Object.entries(boatFinishes).map(([slot,[family,color,variant]])=>{
  const lacquered=Object.hasOwn(wetFinishes,slot);
  const material=getSurfaceMaterial(THREE,family,{color,variant,standard:lacquered});
  return [slot,lacquered?exposeToRain(material,wetFinishes[slot]):material];
}));
materials.chart = bindSurface(new THREE.MeshStandardMaterial({
  color:'#f1dcb8', emissive:'#b36c32', emissiveIntensity:.12,
}), 'paper', 'boat.chart');
function mesh(geometry, material, x, y, z) {
  if (geometry.type === 'BoxGeometry' && ['wood','darkWood','oar','newOar','paint'].includes(material)) {
    const {width,height,depth}=geometry.parameters;
    scaleBoxTexture(geometry,width*2.7,height*2.7,depth*2.7,true);
  }
  const result = new THREE.Mesh(geometry, materials[material]);
  result.position.set(x, y, z);
  return result;
}
const box = (width, height, length, color, x, y, z) => mesh(new THREE.BoxGeometry(width, height, length), color, x, y, z);
const cylinder = (top,bottom,height,material,x,y,z) => mesh(new THREE.CylinderGeometry(top,bottom,height,16),material,x,y,z);
const torus = (radius, thickness, material, x, y, z) => mesh(new THREE.TorusGeometry(radius,thickness,5,16),material,x,y,z);

function outline(sx = 1, sz = 1) {
  const trace = new THREE.Shape();
  trace.moveTo(0, 1.67*sz);
  trace.quadraticCurveTo(.64*sx, 1.18*sz, .63*sx, .18*sz);
  trace.quadraticCurveTo(.59*sx, -.95*sz, .40*sx, -1.28*sz);
  trace.lineTo(-.40*sx, -1.28*sz);
  trace.quadraticCurveTo(-.59*sx, -.95*sz, -.63*sx, .18*sz);
  trace.quadraticCurveTo(-.64*sx, 1.18*sz, 0, 1.67*sz);
  return trace;
}

function strake(width, length, height, y, color, inset) {
  const shell = outline(width,length);
  shell.holes.push(outline(width*inset,length*inset));
  const geometry = new THREE.ExtrudeGeometry(shell, { depth: height, bevelEnabled: false, curveSegments: 10 });
  geometry.rotateX(Math.PI / 2);
  return mesh(geometry,color,0,y,0);
}

// Width, length and height of each horizontal hull section, from keel to gunwale.
const hullSections = [[.36, .70, -.24], [.76, .85, -.04], [.80, .89, .08],
  [.86, .93, .17], [.95, .97, .285], [.99, .995, .355]];

function continuousHull() {
  const section = outline().getPoints(12);
  // Additional colour stops lie on the original straight panels. The
  // simulation and the water mask continue to share the six hull sections.
  const levels=hullSections.flatMap((panel,i)=>{
    const next=hullSections[i+1];
    if(!next)return [panel];
    const stops=[.018,.052,.149,.158,.268,.275,.315].filter(y=>y>panel[2]&&y<next[2]);
    return [panel,...stops.map(y=>panel.map((v,k)=>THREE.MathUtils.lerp(v,next[k],(y-panel[2])/(next[2]-panel[2]))))];
  });
  const positions = [], indices = [], uv = [];
  const count = section.length;
  const arc = [0];
  for (let i = 1; i < count; i++) arc.push(arc[i - 1] + section[i].distanceTo(section[i - 1]));
  const perimeter = arc[count - 1];
  const repeats = Math.max(1, Math.round(perimeter / 1.6));
  for (let level = 0; level < levels.length; level++) {
    const [width, length, height] = levels[level];
    for (let i = 0; i < count; i++) {
      positions.push(section[i].x * width, height, section[i].y * length);
      uv.push(arc[i] / perimeter * repeats, (height - levels[0][2]) * repeats / perimeter);
      if (level === levels.length - 1 || i === count - 1) continue;
      const here = level * count + i;
      const above = here + count;
      indices.push(here, here + 1, above, here + 1, above + 1, above);
    }
  }
  // A low wave can expose the underside below the cabin floor.
  const [keelWidth, keelLength, keelHeight] = levels[0];
  const center = positions.length / 3;
  positions.push(0, keelHeight, 0);
  uv.push(0, 0);
  for (let i = 0; i < count; i++) {
    const x = section[i].x * keelWidth, z = section[i].y * keelLength;
    positions.push(x, keelHeight, z);
    uv.push(x * repeats / perimeter, z * repeats / perimeter);
    if (i > 0) indices.push(center, center + i + 1, center + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  const finish = exposeToRain(getSurfaceMaterial(THREE,'hull',{color:'#c0c9bd',side:THREE.DoubleSide,vertexColors:true,standard:true}),.25);
  const pigment = [];
  for (let i=0;i<positions.length;i+=3) {
    const height=positions[i+1];
    const z=positions[i+2],x=positions[i];
    const tide=1-THREE.MathUtils.smoothstep(height+.009*Math.sin(12*z+4*x),-.04,.08);
    const stripe=height>.272&&height<.31;
    const seam=(Math.abs(height-.149)<.001 || Math.abs(height-.268)<.001)?.52:1;
    const wear=THREE.MathUtils.smoothstep(height,.18,.32)*Math.exp(-((z-.25)**2)*24);
    const salt=.046*Math.sin(z*9+height*4)+.19*wear;
    pigment.push(stripe?.91:seam*(.19-.08*tide+salt),stripe?.61:seam*(.46-.31*tide+salt),
      stripe?.27:seam*(.42-.25*tide+salt*.67));
  }
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(pigment,3));
  return new THREE.Mesh(geometry, finish);
}

function makeBoat() {
  const boat = new THREE.Group();
  boat.add(continuousHull());
  boat.add(strake(.81,.9,.12,.077,'darkWood',.68));
  boat.add(strake(.87,.94,.13,.17,'paint',.78));
  boat.add(strake(.965,.98,.12,.285,'paint',.83));
  boat.add(strake(1,1,.085,.36,'wood',.875));
  boat.add(strake(.96,.992,.026,.378,'darkWood',.955));
  const bottom = new THREE.ShapeGeometry(outline(.91, .955), 14);
  bottom.rotateX(-Math.PI / 2);
  bottom.rotateY(Math.PI);
  boat.add(mesh(bottom, 'darkWood', 0, .13, 0));
  for (let i = -2; i <= 2; i++) {
    boat.add(box(.145,.045,2.45-Math.abs(i)*.43,i % 2 ? 'wood' : 'darkWood',i*.147,.141,.01));
  }
  for (const z of [-.59,.52]) {
    boat.add(box(1.05,.075,.28,'wood',0,.266,z));
    for (const x of [-.46,.46]) boat.add(box(.12,.17,.14,'darkWood',x,.18,z));
  }
  boat.add(box(.44,.087,.24,'cloth',0,.329,-.59));
  const cleat = box(.19,.042,.045,'metal',0,.371,1.265);
  const sternCleat = box(.16,.044,.044,'metal',.27,.368,-1.23);
  boat.add(cleat,sternCleat);
  for (const sign of [-1,1]) {
    boat.add(box(.075,.11,.31,'darkWood',sign*.527,.337,-.91));
    boat.add(box(.077,.12,.18,'darkWood',sign*.52,.335,.91));
  }

  const keel = box(.110,.058,2.44,'metal',0,-.09,0);
  const nose = box(.09,.10,.33,'metal',0,.159,1.17);
  keel.name = 'Накладка киля';
  const hold = new THREE.Group();
  hold.name = 'Расширенная грузовая ячейка';
  hold.add(box(.71,.055,.38,'paint',0,.115,-.95),box(.78,.065,.065,'metal',0,.169,-1.14));
  const compass = new THREE.Group();
  compass.name = 'Компас';
  compass.position.set(.35,.303,.55);
  compass.add(cylinder(.096,.109,.084,'darkWood',0,0,0));
  compass.add(torus(.072,.01,'gold',0,.045,0));
  compass.children[1].rotation.x = Math.PI/2;
  compass.add(cylinder(.066,.066,.011,'chart',0,.04,0));
  const compassNeedle = box(.018,.010,.115,'paint',0,.052,0);
  compass.add(compassNeedle);
  for (let i = 0; i < 8; i++) {
    const theta = i*Math.PI/4, mark = box(.009,.009,.021,'darkWood', Math.sin(theta)*.057,.048,Math.cos(theta)*.057);
    mark.rotation.y = theta;
    compass.add(mark);
  }
  const lines = new THREE.Group();
  lines.name = 'Запасной фал';
  for (let i = 0; i < 4; i++) {
    const loop = torus(.088,.013,'rope',-.32,.17+i*.023,-.965);
    loop.rotation.set(Math.PI/2,.05,.1*i);
    lines.add(loop);
  }
  boat.add(keel,nose,hold,lines,compass);

  const oars = {};
  for (const [side, sign] of [['left',1],['right',-1]]) {
    const swivel = cylinder(.042,.055,.125,'metal',sign*.55,.355,.25);
    boat.add(swivel);
    // Worn bearing plates and flush fasteners stay with the hull when
    // the player upgrades the oars. The pin remains at the old pivot.
    boat.add(box(.095,.012,.31,'metal',sign*.557,.364,.25));
    for(const z of [.125,.375,-.59,.52]){
      boat.add(cylinder(.015,.018,.009,'gold',sign*(z<0||z>.45?.448:.552),z<0||z>.45?.307:.373,z));
    }
    const collar=torus(.049,.009,'gold',sign*.55,.397,.25);
    collar.rotation.x=Math.PI/2;boat.add(collar);
    const pivot = new THREE.Group();
    pivot.position.set(sign*.55,.423,.25);
    const shaft = box(1.39,.047,.054,'oar',sign*.29,0,0);
    const bladeProfile=[ [.033,-.22],[.047,-.15],[.086,-.035],[.102,.14],[.085,.205],[0,.225] ];
    const bladeGeometry=new THREE.LatheGeometry(bladeProfile.map(([r,y])=>new THREE.Vector2(r,y)),6);
    bladeGeometry.scale(.28,1,1);
    bladeGeometry.rotateZ(-sign*Math.PI/2);
    const blade=mesh(bladeGeometry,'oar',sign*1.06,0,0);
    blade.rotation.y = -.09 * sign;
    const grip = box(.30,.064,.060,'leather',sign*-.325,0,0);
    const pad = box(.14,.067,.067,'leather',0,0,0);
    pivot.add(shaft,blade,grip,pad);
    boat.add(pivot);
    oars[side] = { pivot,shaft,blade,pad, pose: {} };
  }
  // These fittings never move relative to their own assembly. Keep anchors,
  // controls, upgrade parts and oar pivots addressable by the simulation.
  instanceBoatFittings(boat,new Set([keel,nose,cleat,sternCleat]));
  instanceBoatFittings(compass,new Set([compassNeedle]));
  instanceBoatFittings(lines);
  return { boat, oars, keel, nose, hold, lines, compass, compassNeedle, cleat, sternCleat };
}

function instanceBoatFittings(parent,keep=new Set()) {
  const sets=new Map();
  for(const item of parent.children){
    if(!item.isMesh || keep.has(item) || !['BoxGeometry','CylinderGeometry','TorusGeometry'].includes(item.geometry.type))continue;
    const key=item.material.id+'/'+item.geometry.type+'/'+JSON.stringify(item.geometry.parameters);
    if(!sets.has(key))sets.set(key,[]);
    sets.get(key).push(item);
  }
  for(const items of sets.values()){
    if(items.length<2)continue;
    const first=items[0],batch=new THREE.InstancedMesh(first.geometry,first.material,items.length);
    for(let i=0;i<items.length;i++){
      const item=items[i];item.updateMatrix();batch.setMatrixAt(i,item.matrix);parent.remove(item);
      if(i)item.geometry.dispose();
    }
    batch.computeBoundingSphere();parent.add(batch);
  }
}

const fittingBits = { ReserveTank:1, HullPlate:2, TunedProp:4, Searchlight:8 };

async function loadFittings(view) {
  if(!view.nativeArt)return;
  await view.nativeArt.ready;
  const lens=new THREE.MeshLambertMaterial({color:'#dbcba0',emissive:'#ffb961',emissiveIntensity:0});
  const lensGeometry=new THREE.CircleGeometry(.098,12);
  view.lampLenses.add(lens);
  for (let level=0;level<3;level++) {
    const scene = new THREE.Group();
    scene.name='Workboat LOD'+level;
    const groups = {};
    for (const kind of boatFittings) {
      const model=view.nativeArt.worldModel('boat-'+kind+'-'+level);
      model.userData.fitting=kind;
      groups[kind]=model;
      scene.add(model);
      if(kind==='Searchlight'){
        const face=new THREE.Mesh(lensGeometry,lens);
        face.position.set(0,.526,1.259);
        model.add(face);
      }
    }
    scene.visible = false;
    view.fittingLevels[level] = {scene,groups};
    view.boat.add(scene);
  }
}

function makeMarker() {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(.21,.32,28),
    new THREE.MeshBasicMaterial({ color: '#f4c581', side: THREE.DoubleSide, opacity: .81, transparent: true, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI/2;
  return ring;
}

function makeWake() {
  const material = new THREE.MeshBasicMaterial({
    color: '#c1d0d1', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
  });
  const vertices = [-.18,0,1.6,-.76,0,-2.50,-.67,0,-2.32,-.18,0,1.6,-.67,0,-2.32,-.08,0,1.52,
    .18,0,1.6,.67,0,-2.32,.76,0,-2.50,.18,0,1.6,.08,0,1.52,.67,0,-2.32];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  return new THREE.Mesh(geometry,bindEffect(material,'boat.wake','foam'));
}

function makeRipple() {
  const effect = new THREE.Mesh(new THREE.RingGeometry(.45,.5,24),
    new THREE.MeshBasicMaterial({ color: '#bfd4d4', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  bindEffect(effect.material,'boat.ripple','foam');
  effect.rotation.x = -Math.PI/2;
  return effect;
}

const cargoPositions = [[-.25,.16,-.18],[.227,.16,-.20],[-.24,.16,.22],[.22,.16,.23],[0,.16,-.95]];
const ropeLength = 12;

const ease = t => t*t*(3-2*t);

// Each blade approaches the bow, catches, sweeps toward the stern while immersed,
// then lifts and feathers on recovery. Backing water reverses only the fore/aft sweep.
export function oarStrokePose(boat, side, now, pose = {}) {
  const oar = boat.oars[side];
  const age = now - oar.manualAt;
  const manual = age >= 0 && age < .52;
  const drive = manual ? oar.effort : oar.drive;
  pose.sweep = pose.dip = pose.feather = 0;
  pose.catchAt = null;
  if (!drive || boat.mooredAt || (!manual && boat.rowingSince == null)) return pose;
  const period = manual ? .52 : ROW_PERIOD;
  const elapsed = manual ? age : now - boat.rowingSince;
  const cycle = Math.floor(elapsed / period);
  const p = elapsed / period - cycle;
  const amplitude = Math.abs(drive);
  let sweep, dip;
  if (p < .18) {
    const t = ease(p/.18);
    sweep = -.44*t; dip = .52*t;
  } else if (p < .59) {
    const t = (p-.18)/.41;
    sweep = -.44 + .98*ease(t); dip = .52 + .08*Math.sin(Math.PI*t);
    pose.catchAt = (manual ? oar.manualAt : boat.rowingSince + cycle*period) + .18*period;
  } else if (p < .72) {
    const t = ease((p-.59)/.13);
    sweep = .54; dip = .52-.64*t; pose.feather = t;
  } else {
    const t = 1-ease((p-.72)/.28);
    sweep = .54*t; dip = -.12*t; pose.feather = t;
  }
  pose.sweep = sweep*drive;
  pose.dip = dip*amplitude;
  pose.feather *= amplitude;
  return pose;
}

export class ExpeditionView {
  constructor(scene,nativeArt) {
    this.nativeArt=nativeArt;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.mailView = createSeaMailView(THREE,this.group);
    this.tideLights=makeTideLights(THREE);
    this.group.add(this.tideLights);
    this.islands = new Map();
    this.landmarks=new Map();
    this.islandRevision=0;
    this.streaming=new IslandStreaming({
      build:island=>beginIslandView(island,this.nativeArt),
      release:retireIslandView,
      warm:(roots,current,inputs)=>this.warmIsland?.(roots,current,inputs),
      activate:({island,view})=>{
        this.islands.set(island.id,view);
        this.group.add(view.group);
        this.landmarks.get(island.id).visible=false;
        this.islandRevision++;
      },
      deactivate:({island,view})=>{
        this.islands.delete(island.id);
        this.group.remove(view.group);
        const landmark=this.landmarks.get(island.id);
        if(landmark)landmark.visible=true;
        this.islandRevision++;
      },
    });
    this.lastIslands = null;
    this.cargoModels = new Map();
    Object.assign(this,makeBoat());
    this.fittingLevels = [];
    this.fittingEye = new THREE.Vector3();
    this.fittingDetail = -1;
    this.fittingMask = -1;
    this.hasRenderCamera = false;
    this.lampLenses = new Set();
    this.workLamp = new THREE.SpotLight('#ffca88', 0, 29, .49, .6, 1.4);
    this.workLamp.position.set(0,.465,1.19);
    this.workLamp.target.position.set(0,.84,12);
    this.boat.add(this.workLamp, this.workLamp.target);
    this.fittingsReady = loadFittings(this).catch(err => {
      console.error('Лодочное оборудование: '+err.message);
    });
    this.waterline = outline().getSpacedPoints(24).slice(0, -1);
    this.hullSections = hullSections.map(section => new THREE.Vector3(...section));
    this.group.add(this.boat);

    this.marker = makeMarker();
    this.group.add(this.marker);
    this.ropePoints = new THREE.Vector3();
    this.wake = makeWake();
    this.group.add(this.wake);
    this.splash = { left: makeRipple(), right: makeRipple() };
    this.group.add(this.splash.left,this.splash.right);
    this.lastTime = -Infinity;
    const ropeGeometry = new THREE.BufferGeometry();
    ropeGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(ropeLength*3),3));
    this.rope = new THREE.Line(ropeGeometry,new THREE.LineBasicMaterial({ color: '#d3b381' }));
    bindEffect(this.rope.material,'boat.mooringLine','light');
    this.rope.material.transparent = true;
    this.rope.frustumCulled = false;
    this.group.add(this.rope);
    this.interiorLight = new THREE.PointLight('#ffcb91',0,9.5,2);
    this.group.add(this.interiorLight);
    this.group.visible = false;
    scene.add(this.group);
  }

  ensureLandmarks(expedition) {
    if(this.streaming.layout===expedition.islands)return;
    this.streaming.reset(expedition.islands);
    for(const mesh of this.landmarks.values()){this.group.remove(mesh);mesh.geometry.dispose();}
    this.landmarks.clear();
    for(const island of expedition.islands) {
      const mesh=islandLandmark(island);
      this.group.add(mesh);
      this.landmarks.set(island.id,mesh);
    }
    this.islandRevision++;
  }

  async prepareIslands(expedition, onIsland) {
    prepareIslandPalette();
    this.ensureLandmarks(expedition);
    const stream=this.streaming,eye=expedition.afloat?expedition.boat:expedition.player;
    stream.plan(expedition,eye,this.drawDistance,performance.now(),true);
    // On a cold save the island under the player must be ready before input.
    // Other shores always have a real contour and roofline in the main scene.
    while(stream.records.some(e=>e.near && e.state!=='ACTIVE')){
      const failed=stream.records.find(e=>e.near && e.error);
      if(failed)throw failed.error;
      stream.pump(performance.now(),true);
      await new Promise(requestAnimationFrame);
    }
    const tideSource=this.tideLights.clone(false);
    tideSource.visible=true;
    const roots=[islandProgramSources(),creatureProgramSource(),tideSource];
    for(const e of stream.records){
      onIsland(e.island);
      if(e.view && ['ACTIVE','READY','INACTIVE'].includes(e.state))roots.push(e.view.group);
    }
    return roots;
  }

  syncIslands(expedition, position) {
    this.ensureLandmarks(expedition);
    // Prime the real material variants without attaching the future shore to a
    // scene. Only one small batch is submitted per available streaming slot.
    if(expedition.prepareAwakening && !this.abyssReady && !this.abyssPreparing &&
        !this.streaming.compiling && this.warmIsland){
      this.abyssWarmup??=awakeningWarmup(THREE);
      const batch=this.abyssWarmup.next();
      if(batch.done)this.abyssReady=true;
      else{
        this.abyssPreparing=true;
        const done=()=>{this.abyssPreparing=false;batch.value.traverse(n=>{if(n.isInstancedMesh)n.dispose();});};
        Promise.resolve(this.warmIsland([batch.value],()=>expedition.prepareAwakening)).then(done,error=>{
          done();console.warn('Прогрев материалов финального острова:',error);
        });
      }
    }
    this.lastIslands=expedition.visibleIslands;
    this.streaming.plan(expedition,position,this.drawDistance);
    this.streaming.pump();
    const far=this.drawDistance?.islands??750;
    for(const e of this.streaming.records){
      const distant=this.landmarks.get(e.island.id);
      const moving=e.island.id==='abyss' && expedition.awakeningRise<1;
      distant.visible=(moving || e.state!=='ACTIVE') && e.distance<=far;
      if(e.island.id==='abyss'){
        const y=riseOffset(expedition.awakeningRise);
        if(distant.position.y!==y){distant.position.y=y;distant.updateMatrix();}
      }
      if(e.state==='ACTIVE' && e.island.id==='abyss')e.view.group.visible=!moving;
    }
    for (const view of this.islands.values()) if(view.group.visible)updateIslandView(view, expedition, position);
  }

  syncCargo(cargo, lashes) {
    const keys = new Set();
    cargo.forEach((item,index) => {
      const key = item.id ?? item.kind + '/' + index;
      keys.add(key);
      const current = this.cargoModels.get(key);
      if (current && current.index === index && current.count === item.count && current.lashes === lashes) return;
      if (current) {
        this.boat.remove(current.model);
        current.model.traverse((object) => {
          if (object.isInstancedMesh) object.dispose();
          if (object.userData.ownGeometry) object.geometry.dispose();
        });
      }
      const model = makeSupply(item);
      const [x,y,z] = cargoPositions[index] ?? [0,.28,-.99];
      model.position.set(x,y,z);
      if (item.kind === 'board') {
        model.rotation.y = Math.PI*.47;
        model.scale.setScalar(.63);
      } else if (item.kind === 'oil') model.scale.setScalar(.82);
      if (lashes) {
        const strap = box(.42,.020,.065,'leather',0,item.kind === 'oil' ? .57 : .26,.04);
        strap.rotation.z = -.17;
        strap.userData.ownGeometry = true;
        model.add(strap);
      }
      this.boat.add(model);
      this.cargoModels.set(key,{index,count:item.count,lashes,model});
    });
    for (const [key, value] of this.cargoModels) {
      if (keys.has(key)) continue;
      this.boat.remove(value.model);
      disposeIslandView(value.model);
      this.cargoModels.delete(key);
    }
  }

  drawRope(tied) {
    this.rope.visible = Boolean(tied);
    if (!tied) return;
    const source = tied.extra ? this.sternCleat : this.cleat;
    source.getWorldPosition(this.ropePoints);
    const endpoint = { x: tied.post.x, y: tied.post.y ?? 1.27, z: tied.post.z };
    const gap = this.ropePoints.distanceTo(endpoint);
    const data = this.rope.geometry.attributes.position;
    for (let i = 0; i < ropeLength; i++) {
      const t = i/(ropeLength-1);
      data.setXYZ(i,THREE.MathUtils.lerp(this.ropePoints.x,endpoint.x,t),
        THREE.MathUtils.lerp(this.ropePoints.y,endpoint.y,t)-Math.sin(t*Math.PI)*Math.min(.42,gap*.10),
        THREE.MathUtils.lerp(this.ropePoints.z,endpoint.z,t));
    }
    data.needsUpdate = true;
  }

  drawWater(expedition, tied, motion) {
    const state = expedition.boat;
    const now = expedition.elapsed;
    if (now < this.lastTime) {
      for (const ripple of Object.values(this.splash)) {
        ripple.visible = false;
        ripple.userData.at = -Infinity;
        ripple.userData.catchAt = null;
      }
    }
    this.lastTime = now;
    const speed = Math.abs(state.speed);
    this.wake.visible = !tied && speed > .25 && motion > .02;
    if (this.wake.visible) {
      this.wake.position.set(state.x,.038,state.z);
      this.wake.rotation.y = state.heading + (state.speed < 0 ? Math.PI : 0);
      this.wake.scale.z = .75 + speed*.35;
      this.wake.material.opacity = Math.min(.33,speed*.061)*motion;
    }
    for (const [side,ripple] of Object.entries(this.splash)) {
      const {pose, blade} = this.oars[side];
      if (!tied && pose.catchAt !== null && pose.catchAt !== ripple.userData.catchAt) {
        blade.getWorldPosition(ripple.position);
        ripple.position.y = .041;
        ripple.userData.catchAt = pose.catchAt;
        ripple.userData.at = now;
      }
      const age = Math.max(0,now-(ripple.userData.at ?? -Infinity));
      ripple.visible = age < .75 && motion > .02;
      if (ripple.visible) {
        ripple.scale.setScalar(.46+age*1.18);
        ripple.material.opacity = (.37-age*.47)*motion;
      }
    }
  }

  applyFittingView(camera) {
    if (camera) {
      camera.getWorldPosition(this.fittingEye);
      this.hasRenderCamera = true;
    }
    if (!this.fittingLevels.length) return;
    const distanceSq = this.fittingEye.distanceToSquared(this.boat.position);
    const lodRange=this.detailControls?.lodRange || 1;
    const scaledDistance=distanceSq/(lodRange*lodRange);
    const detail = scaledDistance < 11*11 && !this.detailControls?.coarseModels ? 0 : scaledDistance < 26*26 ? 1 : 2;
    // At 70 m the small fittings are only a few pixels. Keep the motor silhouette
    // and a burning lamp, which can still be seen when steering toward the berth.
    const fittingsRange=70*(this.detailControls?.smallRange || 1);
    const mask = distanceSq < fittingsRange*fittingsRange ? this.installedFittings : this.workLamp.visible ? fittingBits.Searchlight : 0;
    if (this.fittingDetail === detail && this.fittingMask === mask) return;
    this.fittingDetail = detail;
    this.fittingMask = mask;
    this.fittingLevels.forEach(({scene,groups}, level) => {
      scene.visible = level === detail;
      if (scene.visible) for (const [name,flag] of Object.entries(fittingBits)) {
        if (groups[name]) groups[name].visible = Boolean(mask & flag);
      }
    });
  }

  update(expedition) {
    this.group.visible = Boolean(expedition);
    if (!expedition) return;
    this.mailView.update(expedition);
    this.tideLights.visible=expedition.signalFront>0;
    if(this.tideLights.visible){
      this.tideLights.position.y=-1.7+expedition.signalFront*(1.8+.28*Math.sin(expedition.elapsed*.58));
      this.tideLights.rotation.y=.24+.035*Math.sin(expedition.elapsed*.19);
    }
    const state = expedition.boat;
    const effects = expedition.effects ?? {};
    const position = expedition.afloat ? state : expedition.player;
    this.syncIslands(expedition,position);
    this.syncCargo(expedition.cargo,effects.lashings || effects.cargoNoise < 1);
    this.hold.visible = Boolean(effects.hold || expedition.cargoSlots > 4);
    this.keel.visible = this.nose.visible = Boolean(effects.keel);
    this.compass.visible = Boolean(effects.navigation);
    this.lines.visible = Boolean(effects.extraLine);
    this.compassNeedle.rotation.y = -state.heading;
    this.installedFittings = (effects.reserveTank ? fittingBits.ReserveTank : 0) |
      (effects.hullPlate ? fittingBits.HullPlate : 0) | (effects.propeller ? fittingBits.TunedProp : 0) |
      (effects.workLight ? fittingBits.Searchlight : 0);
    this.workLamp.visible = !!state.lightOn;
    this.workLamp.intensity = state.lightOn ? 34 : 0;
    for (const m of this.lampLenses) m.emissiveIntensity = state.lightOn ? 2.7 : 0;

    const tied = expedition.dockById(state.mooredAt);
    const motion = expedition.motionScale ?? 1;
    const wave = motion*(tied ? .22 : .58 + expedition.weather.strength);
    this.boat.position.set(state.x,.066*wave*Math.sin(expedition.elapsed*2.1)-.032*expedition.loadFactor(),state.z);
    if (!this.hasRenderCamera) {
      this.fittingEye.set(position.x,(position.y ?? 0)+1.65,position.z);
      this.applyFittingView();
    }
    this.boat.rotation.set(.024*wave*Math.cos(expedition.elapsed*1.7),state.heading,
      .042*wave*Math.sin(expedition.elapsed*1.8) + .04*state.turnRate*motion,'YXZ');
    for (const [side,sign] of [['left',1],['right',-1]]) {
      const { pivot,shaft,blade,pad,pose } = this.oars[side];
      oarStrokePose(state,side,expedition.elapsed,pose);
      pivot.rotation.y = sign*pose.sweep;
      pivot.rotation.z = -sign*pose.dip;
      blade.rotation.x = sign*pose.feather*1.1;
      shaft.material = blade.material = effects.oars ? materials.newOar : materials.oar;
      pad.visible = Boolean(effects.oars);
    }
    this.drawWater(expedition,tied,motion);
    this.drawRope(tied);
    const dock = expedition.afloat ? tied || expedition.nearMooring() : null;
    this.marker.visible = Boolean(dock);
    if (dock) this.marker.position.set(dock.post.x,(dock.post.y ?? 1.36)+.19,dock.post.z);
    const { building } = expedition.location();
    this.interiorLight.intensity = building ? 7 : 0;
    if (building) this.interiorLight.position.set(position.x,building.floor+2.58,position.z-.8);
  }
}
