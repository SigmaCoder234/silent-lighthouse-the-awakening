import * as THREE from 'three';
import { BARRIERS } from './survival.js';
import { CargoDropBatches } from './cargo-drop-batches.js';
import { palette } from './stylized-surfaces.js';
import {createArchetypeModel,poseArchetype,setCreatureDetail,prepareCreatureModels,BelowView} from './awakening-creature-view.js';
import {ABYSS_SITE,riseOffset} from './awakening-island.js';

import { bindSurface, bindEffect, getSurfaceMaterial } from './surface-library.js';
const shaded = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.83, flatShading: true });
const plank = shaded('#ccb18b');
const wood = shaded('#b98f69');
const metal = shaded('#8ba49c');
const band = shaded('#72807d');
const hide = shaded('#729085');
const steel = new THREE.MeshStandardMaterial({ color: '#9da4a1', metalness: 0.28, roughness: 0.55 });
const grip = shaded(palette.paintedGrip);
const glove = shaded('#786b5d');
const sleeve = shaded('#677775');
const fin = shaded('#3b5757');
const glowing = new THREE.MeshBasicMaterial({ color: '#c4bca3' });
const medicalMark = getSurfaceMaterial(THREE,'enamel',{color:palette.warning,flatShading:true});
const oilCoat = getSurfaceMaterial(THREE,'enamel',{color:palette.oilContainer,flatShading:true});
const signalCoat = getSurfaceMaterial(THREE,'enamel',{color:palette.warning,flatShading:true});
const wickMark = getSurfaceMaterial(THREE,'porcelain',{color:'#e4c891',flatShading:true});

bindEffect(glowing, 'survival.glowing','light');
const cord = shaded('#a29476');
const parchment = shaded('#e8d9b7');
const survivalSlots = {plank,wood,metal,band,hide,steel,grip,glove,sleeve,fin,cord,parchment};
const survivalFinishes = {"plank":"oak","wood":"oak","metal":"enamel","band":"iron","hide":"hide","steel":"iron","grip":"leather","glove":"leather","sleeve":"cloth","fin":"hide","cord":"rope","parchment":"paper"};
for (const [slot,material] of Object.entries(survivalSlots)) bindSurface(material,survivalFinishes[slot],'survival.'+slot);

function mesh(geometry, material, x, y, z) {
  const item = new THREE.Mesh(geometry, material);
  item.position.set(x, y, z);
  return item;
}

function box(w, h, d, material, x, y, z) {
  return mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z);
}

function cylinder(top, bottom, h, material, x, y, z) {
  return mesh(new THREE.CylinderGeometry(top, bottom, h, 9), material, x, y, z);
}

function gloveFingers(){
  const positions=[],indices=[],uv=[];
  for(let finger=0;finger<5;finger++){
    const thumb=finger===4,r=thumb?.0165:.0132,offset=thumb?.036:.037-finger*.020;
    const joints=thumb?[[.063,.017,-.011],[.055,.038,-.038],[.035,.051,-.041],[.024,.049,-.038]]:
      [[.009,offset,.027],[-.016,offset,.011],[-.023,offset,-.018],[-.010,offset,-.039],[.010,offset,-.040]];
    const start=positions.length/3;
    for(let i=0;i<joints.length;i++){
      const [x,y,z]=joints[i],a=joints[Math.max(0,i-1)],b=joints[Math.min(joints.length-1,i+1)];
      const angle=Math.atan2(b[2]-a[2],b[0]-a[0]),radius=i===joints.length-1?r*.51:r;
      for(let j=0;j<7;j++){
        const phase=j*Math.PI*2/7,across=radius*Math.cos(phase);
        positions.push(x-across*Math.sin(angle),y+radius*.80*Math.sin(phase),z+across*Math.cos(angle));
        uv.push(i/(joints.length-1),j/7);
        if(i===joints.length-1)continue;
        const p=start+i*7+j,q=start+i*7+(j+1)%7;
        indices.push(p,p+7,q,p+7,q+7,q);
      }
    }
    const tip=start+(joints.length-1)*7;
    for(let j=1;j<6;j++)indices.push(tip,tip+j+1,tip+j);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}
const glovedKnuckles=gloveFingers();

function weaponHand() {
  const hand = new THREE.Group();
  const cuff = cylinder(0.073, 0.09, 0.23, sleeve, 0.047, -0.12, 0.033);
  cuff.rotation.set(0.35, 0, 0.33);
  hand.add(cuff);
  const palm = mesh(new THREE.SphereGeometry(0.063, 10, 7), glove, 0.039, -0.01, 0.012);
  palm.scale.set(0.93, 1.14, 1.02);
  hand.add(palm);
  const fingers = mesh(glovedKnuckles,glove,0,0,0);
  hand.add(fingers);
  return hand;
}

function flareCasting() {
  const outline=new THREE.Shape();
  outline.moveTo(-.131,-.030);
  for(const [x,y] of [[-.101,-.052],[-.039,-.055],[-.012,-.040],[.12,-.031],[.139,-.010],
    [.138,.033],[.10,.054],[-.097,.054],[-.132,.028]])outline.lineTo(x,y);
  outline.closePath();
  const g=new THREE.ExtrudeGeometry(outline,{depth:.097,bevelEnabled:true,bevelSegments:1,bevelSize:.006,bevelThickness:.006});
  g.translate(0,0,-.0485);g.rotateY(Math.PI/2);
  return g;
}

function makeCreature(color = null, zone = '') {
  const skin = color ? bindSurface(shaded(color),'hide','survival.skin-'+zone) : hide;
  const ward=zone==='quarantine',breakwater=zone==='breakwater';
  const root = new THREE.Group();
  const shoulders = mesh(new THREE.SphereGeometry(0.36, 13, 9), skin, 0, 0.86, 0.035);
  shoulders.scale.set(ward?.94:breakwater?1.49:1.28,ward?.92:1,breakwater?.82:.68);
  root.add(shoulders);
  const ribs = mesh(new THREE.CapsuleGeometry(0.21, 0.39, 4, 10), skin, 0, 0.54, -0.045);
  ribs.rotation.x = -0.22;
  ribs.scale.z = 0.71;
  root.add(ribs);
  for (let i = 0; i < 5; i++) {
    const ridge = mesh(new THREE.ConeGeometry(0.08 + i * 0.009,breakwater?.34:.25,5),fin,
      ward?(i%2?.055:-.055):0,.62+i*.098,-.23);
    ridge.rotation.x = -0.54;
    if(breakwater){ridge.scale.set(1.60,.83,.72);ridge.rotation.z=.16*Math.sin(i*1.73);}
    root.add(ridge);
  }
  const head = mesh(new THREE.SphereGeometry(0.23, 12, 8), skin, 0, 1.16, 0.18);
  head.scale.set(ward?.90:breakwater?1.39:1.16,ward?1.18:breakwater?.82:.93,ward?1.40:1.23);
  root.add(head);
  const jaw = mesh(new THREE.SphereGeometry(0.12, 10, 6), fin, 0, 1.04, 0.33);
  jaw.scale.z = 1.18;
  root.add(jaw);
  const eyes = new THREE.SphereGeometry(0.027, 7, 5);
  const limbs = [];
  for (const side of [-1, 1]) {
    root.add(mesh(eyes, glowing, side * 0.115, 1.22, 0.402));
    const gill = mesh(new THREE.ConeGeometry(0.14, 0.44, 3), fin, side * 0.24, 1.08, 0);
    gill.rotation.z = -side * 1.24;
    if(ward){gill.scale.set(.70,side<0?1.37:.87,.48);gill.rotation.x=-.48;}
    if(breakwater){gill.position.y=.99;gill.scale.set(1.38,1.18,.78);gill.rotation.x=-.27;}
    root.add(gill);
    const arm = new THREE.Group();
    arm.position.set(side * 0.3, 0.92, 0);
    const shoulder = mesh(new THREE.CapsuleGeometry(0.08, 0.28, 4, 8), skin, side * 0.08, -0.16, 0);
    shoulder.rotation.z = side * 0.38;
    arm.add(shoulder);
    const forearm = mesh(new THREE.CapsuleGeometry(0.069, 0.25, 4, 8), fin, side * 0.17, -0.43, 0.11);
    forearm.rotation.x = 0.42;
    arm.add(forearm);
    arm.add(mesh(new THREE.DodecahedronGeometry(0.11, 0), fin, side * 0.1, -0.62, 0.02));
    arm.rotation.z = side * 0.2;
    root.add(arm);
    const leg = new THREE.Group();
    leg.position.set(side * 0.14, 0.51, 0);
    leg.add(cylinder(0.10, 0.075, 0.48, fin, 0, -0.25, 0));
    leg.add(box(0.19, 0.075, 0.29, hide, 0, -0.47, 0.06));
    root.add(leg);
    limbs.push(arm, leg);
  }
  root.userData.limbIndices = limbs.map((part) => root.children.indexOf(part));
  return root;
}

function makeCargo(type) {
  const root = new THREE.Group();
  if (type === 'barrel') {
    root.add(cylinder(0.25, 0.28, 0.64, oilCoat, 0, 0.32, 0));
    for (const y of [0.15, 0.49]) root.add(cylinder(0.291, 0.291, 0.065, band, 0, y, 0));
    root.add(cylinder(0.053, 0.053, 0.045, plank, 0.1, 0.66, 0));
  } else if (type === 'canister') {
    root.add(box(0.36, 0.43, 0.24, oilCoat, 0, 0.22, 0));
    root.add(box(0.17, 0.05, 0.08, band, 0, 0.48, 0));
  } else if (type === 'board') {
    for (const y of [0.05, 0.135]) root.add(box(0.79, 0.075, 0.25, plank, 0, y, 0));
  } else if (type === 'line') {
    for (const y of [0.05, 0.11, 0.17]) {
      const coil = mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 18), cord, 0, y, 0);
      coil.rotation.x = Math.PI / 2;
      root.add(coil);
    }
  } else if (type === 'medical') {
    root.add(box(0.38, 0.22, 0.27, band, 0, 0.11, 0));
    root.add(box(0.19, 0.015, 0.05, medicalMark, 0, 0.23, 0));
    root.add(box(0.05, 0.015, 0.17, medicalMark, 0, 0.23, 0));
  } else if (type === 'chart') {
    const paper = cylinder(0.065, 0.065, 0.33, parchment, 0, 0.075, 0);
    paper.rotation.z = Math.PI / 2;
    root.add(paper);
  } else if (type === 'parts') {
    root.add(box(0.55, 0.31, 0.42, wood, 0, 0.155, 0));
    for (const x of [-0.195, 0.195]) root.add(box(0.08, 0.015, 0.43, metal, x, 0.318, 0));
  } else {
    root.add(box(0.31, 0.14, 0.28, wood, 0, 0.07, 0));
    root.add(box(0.22, 0.05, 0.06, wickMark, 0, 0.17, 0));
  }
  return root;
}

const cargoType = (item) => item.kind === 'oil' ? item.container ?? 'barrel' : item.kind;

class ContactParticles {
  constructor(parent){
    this.capacity=24;
    this.mesh=new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1),new THREE.MeshBasicMaterial(),this.capacity);
    this.mesh.name='Щепа, пыль и искры контакта';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.color=new THREE.Color();
    this.mesh.setColorAt(0,this.color);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count=0;this.mesh.visible=false;
    this.mesh.raycast=()=>{};
    this.cursor=0;
    this.slots=Array.from({length:this.capacity},()=>({until:-Infinity}));
    this.pose=new THREE.Object3D();
    parent.add(this.mesh);
  }
  clear(){
    if(this.mesh.visible)for(const p of this.slots)p.until=-Infinity;
    this.mesh.visible=false;this.mesh.count=0;
  }
  emit(x,y,z,kind,now){
    const spark=kind==='spark',count=kind==='soft'?3:spark?7:5;
    for(let i=0;i<count;i++){
      const index=this.cursor, p=this.slots[index];
      this.cursor=(index+1)%this.capacity;
      const a=i*2.39996+index*.17,speed=.33+.22*(i%3);
      Object.assign(p,{x,y,z,dx:Math.sin(a)*speed,dz:Math.cos(a)*speed,dy:.58+(spark?.28:.12)*(i%4),
        start:now,until:now+(spark?.29:.37)+.024*(i%3),radius:spark?.018:.025+.005*(i%3),
        stretch:spark?2.45:1.04, color:spark?(i%2?0xffbd66:0xf9df9e):kind==='hide'?(i%2?0x9aa48c:0x61776c):kind==='wood'?0xc1a381:0xb0a792});
    }
    this.mesh.visible=true;
  }
  update(now){
    if(!this.mesh.visible)return;
    let active=0;
    for(const p of this.slots){
      if(p.until<=now || p.start>now)continue;
      const age=now-p.start,scale=p.radius*Math.max(.04,1-age/(p.until-p.start));
      this.pose.position.set(p.x+p.dx*age,p.y+p.dy*age-1.6*age*age,p.z+p.dz*age);
      this.pose.scale.set(scale,scale*p.stretch,scale);
      this.pose.rotation.set(age*4,p.dx+age*7,-p.dx*.6);
      this.pose.updateMatrix();
      this.mesh.setMatrixAt(active,this.pose.matrix);
      this.mesh.setColorAt(active++,this.color.setHex(p.color));
    }
    this.mesh.count=active;this.mesh.visible=active>0;
    if(active){
      this.mesh.instanceMatrix.needsUpdate=this.mesh.instanceColor.needsUpdate=true;
      this.mesh.computeBoundingSphere();
    }
  }
}

export class SurvivalView {
  constructor(scene, barrierLayout = BARRIERS, nativeArt) {
    this.group = new THREE.Group();
    this.mobs = new Map();
    this.species = new Map();
    this.belowView=new BelowView(this.group);
    if (nativeArt) {
      this.predatorReady = import('./shore-predator.js').then(m => m.loadShorePredator(nativeArt)).then(rig => {
        this.species.set('pine', rig);
        for (const [id, model] of this.mobs) {
          if (model.userData.zone !== 'pine') continue;
          this.group.remove(model);
          this.mobs.delete(id);
        }
        return rig;
      }).catch(error => console.warn('Береговик:', error));
    }
    this.predatorReady=Promise.all([this.predatorReady,prepareCreatureModels()]);
    this.items = Object.fromEntries(['barrel', 'canister', 'board', 'wick', 'parts', 'line', 'chart', 'medical'].map((kind) => [kind, makeCargo(kind)]));
    this.dropBatches = new CargoDropBatches(THREE,this.group,this.items);
    this.contacts=new ContactParticles(this.group);
    this.contactTick=0;
    this.contactHealth=new WeakMap();
    this.dropContact=item=>{
      if(!this.impactEffects || !this.contactEye || this.contactEye.distanceToSquared(item)>32*32)return;
      const metal=item.kind==='parts'||item.container==='barrel';
      const hard=item.zone==='breakwater'||(item.indoor&&item.floor===1);
      const kind=metal&&hard?'spark':item.kind==='board'?'wood':item.kind==='chart'||item.kind==='medical'?'soft':'dust';
      this.contacts.emit(item.x,item.ground+.04,item.z,kind,this.actorState.time);
    };
    this.drops = this.dropBatches.visible;
    this.group.visible = false;
    scene.add(this.group);
    this.barriers = Object.fromEntries(Object.entries(barrierLayout).map(([id, barrier]) => {
      const group = new THREE.Group();
      group.position.set(barrier.x, barrier.y, barrier.z);
      group.rotation.y = barrier.angle ?? 0;
      for (let i = 0; i < 3; i++) {
        const slat = box(barrier.width, 0.18, 0.105, plank, 0, 0.45 + i * 0.34, 0);
        slat.rotation.z = [0.07, -0.055, 0.045][i];
        group.add(slat);
      }
      this.group.add(group);
      return [id, group];
    }));

    this.hands = new THREE.Group();
    this.group.add(this.hands);
    this.handsCargo = Object.fromEntries(Object.entries(this.items).map(([type, model]) => {
      const item = model.clone(true);
      item.scale.setScalar(0.65);
      item.position.set(0.48, -0.83, -1.08);
      item.rotation.y = -0.2;
      this.hands.add(item);
      return [type, item];
    }));
    this.hook = new THREE.Group();
    this.hook.add(cylinder(0.03, 0.039, 1.06, wood, 0, 0, 0));
    this.hook.add(cylinder(0.038, 0.031, 0.24, steel, 0, 0.58, 0));
    this.hook.add(cylinder(0.045, 0.046, 0.23, grip, 0, -0.30, 0));
    const hookHand = weaponHand();
    hookHand.position.y = -0.30;
    this.hook.add(hookHand);
    this.hook.scale.setScalar(0.82);
    const curve = mesh(new THREE.TorusGeometry(0.11, 0.020, 7, 16, Math.PI * 0.78), steel, 0.1, 0.62, 0);
    curve.rotation.z = 1.45;
    this.hook.add(curve);
    this.hands.add(this.hook);
    this.signal = new THREE.Group();
    this.signal.add(mesh(flareCasting(),signalCoat,0,-.005,-.115));
    for(const side of [-1,1]){
      const plate=mesh(new THREE.CircleGeometry(.033,12),band,side*.055,.008,-.068);
      plate.rotation.y=side*Math.PI/2;this.signal.add(plate);
    }
    const handle = box(0.091, 0.19, 0.105, grip, 0, -0.101, 0.025);
    handle.rotation.x = -0.26;
    this.signal.add(handle);
    const signalHand = weaponHand();
    signalHand.position.set(0.004, -0.115, 0.046);
    this.signal.add(signalHand);
    const barrel = cylinder(0.054, 0.059, 0.28, steel, 0, 0.035, -0.25);
    barrel.rotation.x = Math.PI / 2;
    this.signal.add(barrel);
    const muzzle = mesh(new THREE.TorusGeometry(0.040, 0.008, 8, 16), steel, 0, 0.035, -0.396);
    this.signal.add(muzzle);
    this.signal.add(mesh(new THREE.CircleGeometry(0.038, 16), glove, 0, 0.035, -0.391));
    this.signal.add(box(0.016, 0.022, 0.019, steel, 0, 0.085, -0.352));
    this.burst = mesh(new THREE.SphereGeometry(0.064, 10, 6),
      new THREE.MeshBasicMaterial({ color: '#ffd89d', toneMapped: false }), 0, 0.038, -0.43);
    bindEffect(this.burst.material,'survival.muzzle-flash','light');
    this.signal.add(this.burst);
    this.hands.add(this.signal);
    this.prybar=new THREE.Group();
    this.carbine=new THREE.Group();
    this.prybar.visible=this.carbine.visible=false;
    this.prybarHand=hookHand.clone();
    this.prybarHand.position.y=-.12;
    this.prybar.add(this.prybarHand);
    this.carbine.add(signalHand.clone());
    this.supportHand=weaponHand();
    this.supportHand.name='Опорная перчатка';
    this.supportHand.scale.set(-.86,.86,.86);
    this.supportHand.position.set(-.048,-.073,-.33);
    this.carbine.add(this.supportHand);
    this.carbineFlash=this.burst.clone();
    this.carbineFlash.position.set(0,.045,-.69);
    this.carbine.add(this.carbineFlash);
    this.hands.add(this.prybar,this.carbine);
  }

  setOutpostPropModels(meshFor) {
    if(this.heldCarbine || typeof meshFor!=='function') return;
    const prybar=meshFor('prybar'), carbine=meshFor('held-carbine');
    if(!prybar || !carbine) return;
    prybar.position.set(0,-.3,0);
    prybar.rotation.y=.35;
    this.prybar.add(prybar);
    carbine.rotation.set(-1.51,Math.PI/2,0);
    carbine.position.set(0,-.045,.26);
    this.carbine.add(carbine);
    this.heldCarbine=carbine;
  }

  syncViews(entries, collection, create, camera) {
    const range=this.drawDistance?.enemies??82;
    const seen=new Set(entries.map(entry=>entry.id));
    for (const [id, item] of collection) {
      if (seen.has(id)) continue;
      this.group.remove(item);
      collection.delete(id);
    }
    const poses=[];
    for (const entry of entries) {
      let item = collection.get(entry.id);
      const limit=range*(item?.visible ? 1.06 : 1);
      if ((entry.x-camera.position.x)**2+(entry.z-camera.position.z)**2>limit*limit) {
        if (item) item.visible=false;
        continue;
      }
      if (!item) {
        item = create(entry);
        collection.set(entry.id, item);
        this.group.add(item);
      }
      item.visible=true;
      poses.push([entry,item]);
    }
    return poses;
  }

  makeEnemyModel(mob) {
    if (mob.archetype || !mob.profile) return createArchetypeModel(mob.archetype ?? 'diver');
    if (!this.species.has(mob.zone)) this.species.set(mob.zone, makeCreature(mob.profile.tint,mob.zone));
    const model = this.species.get(mob.zone).clone(true);
    model.userData.zone = mob.zone;
    if (model.userData.shorePredator) return model;
    if (mob.zone === 'pine') model.scale.set(0.94, 0.82, 1.22);
    else if (mob.zone === 'quarantine') model.scale.set(0.87, 1.27, 0.88);
    else model.scale.set(1.40, 1.12, 1.22);
    return model;
  }

  posePredator(model, mob, time) {
    const age = Math.max(0, time - (mob.stageStarted ?? time));
    const ease = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
    const fallen = mob.stage === 'defeated' ? ease(age / .88) : 0;
    const crouch = mob.stage === 'windup' ? ease(age / .55) : 0;
    const leap = mob.stage === 'strike' ? Math.sin(Math.PI * Math.min(1, age / .28)) : 0;
    const moving = ['chase', 'patrol', 'stalk', 'investigate', 'retreat', 'breakaway'].includes(mob.stage);
    const reverse = mob.stage === 'breakaway' || mob.stage === 'retreat';
    const cycle = time * (mob.stage === 'stalk' ? 5 : 8) * (reverse ? -1 : 1);
    const gait = moving ? Math.sin(cycle) * .28 : 0;
    const [armL, legL, armR, legR, body] = model.children;
    model.rotation.order = 'YXZ';
    model.rotation.z = fallen * .86 + (mob.stage === 'stunned' ? .13 : 0);
    model.rotation.x = .18 * crouch - .13 * leap;
    model.position.y += (moving ? Math.abs(Math.sin(cycle)) * .019 : 0) - .07 * crouch + .08 * leap - .10 * fallen;
    const breath=Math.sin(time*2.35)*.012*(1-fallen)*(1-crouch);
    body.rotation.x = -.07 * crouch + .15 * fallen + breath;
    body.rotation.z = moving?Math.sin(cycle*.5)*.022:breath*.44;
    armL.rotation.x = gait - .24 * crouch - .52 * leap - .38 * fallen;
    armR.rotation.x = -gait - .24 * crouch - .52 * leap - .25 * fallen;
    legL.rotation.x = -gait + .33 * crouch + .22 * leap + .36 * fallen;
    legR.rotation.x = gait + .33 * crouch + .22 * leap + .25 * fallen;
    armL.rotation.z = .15 * fallen;
    armR.rotation.z = .45 * fallen;
  }

  setPredatorDetail(model,far) {
    const distant=model.children[5];
    if(distant.visible===far)return;
    distant.visible=far;
    for(let i=0;i<5;i++)model.children[i].visible=!far;
  }

  poseEnemy(model,mob,survival,far) {
    if(model.userData.archetype) {
      poseArchetype(model,mob,survival.time,far);return;
    }
    model.position.set(mob.x,mob.y,mob.z);
    model.rotation.y=mob.heading;
    if(model.userData.shorePredator) {
      this.setPredatorDetail(model,far);
      if(!far || survival.simulationCulling===false)this.posePredator(model,mob,survival.time);
      return;
    }
    const walking = ['chase', 'investigate', 'retreat', 'approach', 'patrol'].includes(mob.stage);
    const cycle = survival.time * 7.2 + (typeof mob.id === 'number' ? mob.id * 1.3 : 0);
    const stunned = mob.stage === 'stunned' || survival.time < mob.stunnedUntil;
    const gait = walking && !stunned ? Math.sin(cycle) * 0.47 : 0;
    const [a, b, c, d] = model.userData.limbIndices;
    model.children[a].rotation.x = gait;model.children[b].rotation.x = -gait;
    model.children[c].rotation.x = -gait;model.children[d].rotation.x = gait;
    const fallen = mob.stage === 'defeated', winding = mob.stage === 'windup' || mob.windup;
    model.rotation.z = fallen ? 1.22 : stunned ? 0.19 : 0;
    model.rotation.x = winding ? -0.29 : mob.stage === 'strike' ? 0.21 : 0;
    if(winding){model.children[a].rotation.x=-1.1;model.children[c].rotation.x=-.88;}
    if(walking)model.position.y+=Math.abs(Math.sin(cycle))*.035;
  }

  beginEnemyView(camera) {
    if(!this.actorState)return;
    this.feedChanges??=[];
    const eye=camera.position,range=this.drawDistance?.enemies??82;
    for(const mob of this.frameEnemies){
      let model=this.mobs.get(mob.id);
      const state=model?.userData.feedView;
      const dx=mob.x-eye.x,dz=mob.z-eye.z;
      const show=dx*dx+dz*dz<=(range*(state?.visible?1.06:1))**2;
      if(!show && !model)continue;
      if(!model){
        model=this.makeEnemyModel(mob);model.visible=false;
        this.mobs.set(mob.id,model);this.group.add(model);
      }
      const pass=model.userData.feedView??={};
      const predator=Boolean(model.userData.shorePredator || model.userData.archetype);
      const far=predator && dx*dx+dz*dz+(mob.y-eye.y)**2>(pass.far?25:29)**2;
      pass.visible=show;pass.far=far;
      const playerFar=predator&&model.children[5].visible;
      if(show===model.visible && (!show||far===playerFar))continue;
      pass.playerVisible=model.visible;pass.playerFar=playerFar;
      pass.y=model.position.y;pass.rx=model.rotation.x;pass.rz=model.rotation.z;pass.order=model.rotation.order;
      this.feedChanges.push(model);
      if(show && (!model.visible||predator&&!far))this.poseEnemy(model,mob,this.actorState,far);
      else if(show && predator)setCreatureDetail(model,far);
      model.visible=show;
    }
  }

  endEnemyView() {
    if(!this.feedChanges)return;
    for(const model of this.feedChanges){
      const pass=model.userData.feedView;
      model.visible=pass.playerVisible;
      if(model.userData.shorePredator || model.userData.archetype)setCreatureDetail(model,pass.playerFar);
      if(pass.playerVisible){
        model.position.y=pass.y;
        model.rotation.set(pass.rx,model.rotation.y,pass.rz,pass.order);
      }
    }
    this.feedChanges.length=0;
  }

  update(survival, camera, carried, viewHands, canShowWeapons = true) {
    this.group.visible = Boolean(survival);
    const resetContact=this.actorState!==survival||this.lastContactTime>survival?.time;
    if(resetContact||!this.impactEffects)this.contacts.clear();
    if(resetContact){
      this.contactHealth=new WeakMap();
      this.signalShot=-Infinity;
    }
    this.actorState=survival;
    this.belowView.update(survival,ABYSS_SITE,riseOffset);
    if (!survival){this.frameEnemies=null;return;}
    this.contactTick++;
    this.lastContactTime=survival.time;this.contactEye=camera.position;
    const enemies = [...survival.enemies, ...survival.islandEnemies];
    this.frameEnemies=enemies;
    for (const [mob, model] of this.syncViews(enemies, this.mobs, (actor) => this.makeEnemyModel(actor), camera)) {
      const far=(model.userData.shorePredator || model.userData.archetype) && camera.position.distanceToSquared(mob)>(model.children[5].visible?25:29)**2;
      this.poseEnemy(model,mob,survival,far);
      if(this.impactEffects){
        let sample=this.contactHealth.get(mob);
        if(!sample){sample={};this.contactHealth.set(mob,sample);}
        if(sample.tick===this.contactTick-1 && mob.health<sample.health && survival.hitUntil>survival.time && camera.position.distanceToSquared(mob)<32*32){
          const height=model.userData.shorePredator ? .68 : .89;
          this.contacts.emit(mob.x,mob.y+height,mob.z,'hide',survival.time);
        }
        sample.health=mob.health;sample.tick=this.contactTick;
      }
    }
    this.dropBatches.update(survival.drops,camera.position,this.drawDistance?.items,this.dropContact);
    this.contacts.update(survival.time);
    for (const [id, group] of Object.entries(this.barriers)) {
      const barrier = survival.barriers[id];
      group.children.forEach((item, i) => { item.visible = i < barrier.boards; });
    }

    this.hands.visible = viewHands;
    if (!viewHands) return;
    this.hands.position.copy(camera.position);
    this.hands.quaternion.copy(camera.quaternion);
    for (const [id, item] of Object.entries(this.handsCargo)) item.visible = Boolean(carried && cargoType(carried) === id);
    const fovScale = Math.min(1, Math.tan((camera.fov ?? 75) * Math.PI / 360) / 0.767);
    const widthScale = Math.min(1, (camera.aspect ?? 1.45) / 1.45 * fovScale);
    const age = survival.time - survival.swingTime;
    const prybarActive=survival.weapon==='prybar';
    const carbineActive=survival.weapon==='carbine';
    const preparingHook = survival.attack?.name==='hook' || survival.attack?.name==='prybar';
    const preparingSignal = survival.attack?.name === 'signal';
    const swing = age < 0.36 ? Math.sin(Math.PI * age / 0.36) : 0;
    const windup = preparingHook ? Math.min(1, (survival.time - survival.attack.started) / 0.22) : 0;
    this.hook.visible = canShowWeapons && !carried && !prybarActive &&
      (survival.weapon === 'hook' || preparingHook || swing > 0);
    this.hook.position.set(0.45 * widthScale ** 2 - swing * 0.68 + windup * 0.06, -0.59 * fovScale, -0.84 - swing * 0.14);
    this.hook.rotation.set(0.22 - swing * 0.42, 0.13, -0.62 * widthScale + swing * 1.48 - windup * 0.31);
    const flash = Math.max(0, survival.flashUntil - survival.time) / 0.14;
    if(flash>0 && survival.weapon==='signal'){
      this.signalShot=survival.flashUntil-.14;
      this.signalReady=survival.attackReady;
    }
    // The flare pistol has a shot recovery, while the carbine has a distinct
    // magazine reload. Follow the actual ready time for the flare's return.
    const recoveryLength=Math.max(.15,this.signalReady-this.signalShot);
    const returnPhase=THREE.MathUtils.clamp((survival.time-this.signalShot)/recoveryLength,0,1);
    const settle=Number.isFinite(returnPhase)?Math.sin(Math.PI*returnPhase)**2:0;
    this.signal.visible = canShowWeapons && !carried && !carbineActive && (survival.weapon === 'signal' || preparingSignal || flash > 0);
    this.signal.position.set(0.29 * widthScale, (preparingSignal ? -0.26 : -0.34) * fovScale-.047*settle, -0.52 + flash * 0.09);
    this.signal.rotation.set(flash * 0.23-.065*settle, 0.10, -0.08-.13*settle);
    this.burst.visible = flash > 0;
    this.burst.scale.setScalar(0.45 + flash);
    this.prybar.visible=canShowWeapons && !carried && prybarActive;
    this.prybar.position.set(.32*widthScale-swing*.39,-.38*fovScale,-.54-swing*.15);
    this.prybar.rotation.set(-.19-swing*.52,.24,-.26+swing*1.17-windup*.20);
    const reload=Math.sin(Math.PI*Math.min(1,Math.max(0,(survival.reloadUntil-survival.time)/(survival.reloadDuration||1.6))));
    this.carbine.visible=canShowWeapons && !carried && carbineActive;
    this.carbine.position.set(.25*widthScale,-.29*fovScale-reload*.12,-.49+flash*.075);
    this.carbine.rotation.set(.08+flash*.14,-.035,-.08-reload*.33);
    this.carbineFlash.visible=flash>0;
    this.carbineFlash.scale.copy(this.burst.scale);
    const motion=Math.max(0,Math.min(1,this.motionScale??1));
    const active=this.carbine.visible?this.carbine:this.signal.visible?this.signal:this.prybar.visible?this.prybar:this.hook;
    if(active.visible && motion>0){
      const inhale=Math.sin(survival.time*1.71),hold=1-Math.max(reload,Math.min(1,flash),swing,windup);
      active.position.y+=inhale*.006*hold*motion;
      active.rotation.z+=Math.sin(survival.time*.93)*.009*hold*motion;
    }
    if(this.carbine.visible){
      this.carbine.position.x-=reload*.042*motion;
      this.carbine.rotation.y-=reload*.14*motion;
      this.supportHand.position.z=-.33+.13*reload;
      this.supportHand.rotation.x=-.36-.61*reload;
    }
  }
}

export { SurvivalAudio } from './harbor-audio.js';

