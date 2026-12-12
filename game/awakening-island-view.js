import { ABYSS_PLACES as place, ABYSS_SITE as site, HEART_BODY } from './awakening-island.js';
import { coreOpen } from './awakening-boss.js';
import { bindSurface, exposeToRain } from './surface-library.js';
import { terrainAt } from './archipelago.js';
import { buildIslandRelics, chippedPierStone, surveyCanvas, tideLedge } from './awakening-island-art.js';
import { platePoint, vascularNetwork } from './awakening-heart-art.js';

const cache=new WeakMap(), tau=Math.PI*2;

// Three broken bands of phosphorescent surf mark the position of the submerged island.
export function makeTideLights(T){
  const vertices=[],indices=[];
  for(let bank=0;bank<3;bank++){
    const base=vertices.length/3,sections=15;
    for(let i=0;i<=sections;i++){
      const u=i/sections,crest=Math.sin(Math.PI*u);
      const x=(bank-1)*11+(u-.5)*(7+bank);
      const z=bank*3.4+Math.sin(u*3.9+bank)*1.3;
      const y=.43+crest*(.5+bank*.16);
      vertices.push(x,y,z,x,y+.07+crest*.48,z+.18);
      if(i){const n=base+i*2;indices.push(n-2,n-1,n,n,n-1,n+1);}
    }
  }
  const geom=new T.BufferGeometry();
  geom.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geom.setIndex(indices);geom.computeBoundingSphere();
  const material=new T.MeshBasicMaterial({color:0xb6f4ce,side:T.DoubleSide});
  const mesh=new T.Mesh(geom,material);
  mesh.name='Огни под северным фарватером';
  mesh.position.set(site.x,0,site.z);mesh.visible=false;
  return mesh;
}
function armorPlate(T){
  // Crooked limpet-shell profile, ridged across the grain and chipped at the lips.
  const positions=[],colors=[],uv=[],indices=[], rows=21, across=20;
  for(let j=0;j<=rows;j++){
    const t=j/rows;
    for(let i=0;i<=across;i++){
      const u=i/across*2-1;
      positions.push(...platePoint(t,u));
      uv.push((u+1)*.65,t*2);
      const shade=.61+.27*t+.12*(1-Math.abs(u))+.13*Math.cos(t*11*Math.PI);
      const ridge=Math.max(0,Math.cos(t*11*Math.PI+u*.44))**4;
      colors.push(shade*(.81+.16*ridge),shade*(.75+.24*t+.41*ridge),shade*(.84+.24*t+.37*ridge));
      if(i<across && j<rows){
        const n=j*(across+1)+i;
        indices.push(n,n+across+1,n+1,n+1,n+across+1,n+across+2);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();return g;
}

function library(T){
  if(cache.has(T))return cache.get(T);
  const surface=(color,roughness=.84,extra={})=>new T.MeshStandardMaterial({color,roughness,...extra});
  const lamp=color=>new T.MeshBasicMaterial({color,toneMapped:false});
  const recipes={box:()=>new T.BoxGeometry(1,1,1),stone:()=>new T.DodecahedronGeometry(1,0),
    bead:()=>new T.IcosahedronGeometry(1,1),tissue:()=>new T.IcosahedronGeometry(1,2),
    post:()=>new T.CylinderGeometry(.42,.52,1,9),spike:()=>new T.ConeGeometry(1,1,8),plate:()=>armorPlate(T),
    tarp:()=>surveyCanvas(T),chipped:()=>chippedPierStone(T),shelf:()=>tideLedge(T),
    shellSeam:()=>vascularNetwork(T,'plate'),arteries:()=>vascularNetwork(T,'core'),
    feeder:()=>new T.TubeGeometry(new T.CatmullRomCurve3([
      new T.Vector3(0,.27,0),new T.Vector3(-.57,.21,1.8),new T.Vector3(.26,.16,3.8),
      new T.Vector3(.39,.20,5.7),new T.Vector3(-.26,.19,7.3),new T.Vector3(0,.66,8)
    ]),26,.058,5,false),
    ring:()=>new T.RingGeometry(.938,1,64).rotateX(-Math.PI/2),disc:()=>new T.CircleGeometry(1,48).rotateX(-Math.PI/2)};
  const g={};
  for(const [key,make] of Object.entries(recipes)){
    Object.defineProperty(g,key,{configurable:true,get(){
      const value=make();Object.defineProperty(g,key,{value});return value;
    }});
  }
  const m={basalt:surface('#a093a0'),salt:surface('#d0c3aa'),metal:surface('#a6aeb2',.52,{metalness:.33}),
    rust:surface('#c59378'),canvas:surface('#d5b999',.96,{side:T.DoubleSide,vertexColors:true}),
    dark:surface('#242833'),flesh:surface('#d6a0a4',.49,{emissive:'#78303c',emissiveIntensity:.42}),
    shell:surface('#b7c8c0',.70,{vertexColors:true,side:T.DoubleSide,emissive:'#422c3b',emissiveIntensity:.27}),
    timber:surface('#bba38a'),boards:surface('#93aaa8'),masonry:surface('#b5abb0'),brass:surface('#bb986e'),paper:surface('#e4d7b6'),
    rope:surface('#9f8d75'),paving:surface('#9a9392'),flags:surface('#c4bcb0'),
    root:surface('#987078',.75),scar:surface('#d99e83',.61,{emissive:'#803e38',emissiveIntensity:.26}),pulse:lamp('#ffab84'),
    shelf:surface('#e0d9ce',.7,{vertexColors:true}),vessel:new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),
    signal:lamp('#92fae0'),danger:lamp('#ffad75'),vein:lamp('#ff805d'),
    shadow:new T.MeshBasicMaterial({color:'#292330',opacity:.43,transparent:true,depthWrite:false})};
  for(const [id,family] of Object.entries({basalt:'ledge',salt:'dressed',metal:'iron',rust:'iron',canvas:'cloth',
    timber:'oak',boards:'painted-board',masonry:'masonry',brass:'bronze',paper:'paper',paving:'slate',flags:'flags',
    shelf:'ledge',shell:'ledge',rope:'rope',scar:'leather',flesh:'leather',root:'bark'})){
    bindSurface(m[id],family,'awakening.'+id,['rust','boards','root','timber'].includes(id)?'weathered':'default');
  }
  for(const [id,wet] of [['basalt',.30],['shelf',.26],['paving',.38],['flags',.42],['masonry',.46],['shell',.36]])exposeToRain(m[id],wet);
  m.flesh.roughness=.38;
  const value={g,m};cache.set(T,value);return value;
}

export function* awakeningWarmup(T){
  const {g,m}=library(T);
  const batches=[
    [['box','basalt',true],['stone','rust',true],['post','metal',true]],
    [['bead','flesh'],['tissue','root'],['spike','salt']],
    [['plate','shell']],
    [['ring','danger'],['disc','shadow'],['bead','signal',true]],
    [['tarp','canvas',true]], [['chipped','flags',true],['chipped','masonry',true],['shelf','shelf',true]],
    [['shellSeam','vessel'],['arteries','vessel'],['feeder','signal'],['spike','scar',true]]
  ];
  for(const batch of batches){
    const proxies=new T.Group();
    for(const [shape,paint,instanced] of batch){
      const mesh=instanced?new T.InstancedMesh(g[shape],m[paint],0):new T.Mesh(g[shape],m[paint]);
      proxies.add(mesh);
    }
    yield proxies;
  }
}

function* scenery(T,root,lib,layout){
  const {g,m}=lib, buckets=new Map(), dummy=new T.Object3D();
  function part(shape,paint,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0){
    const key=shape+'/'+paint;
    if(!buckets.has(key))buckets.set(key,{shape,paint,transforms:[]});
    dummy.position.set(x,y,z);dummy.rotation.set(rx,ry,rz);dummy.scale.set(sx,sy,sz);dummy.updateMatrix();
    buckets.get(key).transforms.push(dummy.matrix.clone());
  }
  // Survey camp: pitched canvas, cots, radio cases and two entrance lights.
  const camp=place.camp,cy=camp.y;
  part('tarp','canvas',camp.x-2,cy,camp.z,1,1,1);
  for(const s of [-1,1]){
    for(const z of [-1.6,1.6])part('post','metal',camp.x-2+s*1.32,cy+.65,camp.z+z,.10,1.34,.10);
    part('post','metal',site.x+s*1.9,1.68,site.z-39,.17,1.3,.17);
    part('bead','signal',site.x+s*1.9,2.38,site.z-39,.17,.22,.17);
  }
  for(let i=0;i<5;i++){
    part('box',i%2?'rust':'dark',camp.x+1.65+(i%2)*.7,cy+.24+Math.floor(i/3)*.42,camp.z+Math.floor(i/2)*.59,.66,.45,.52);
  }
  part('box','metal',camp.x,cy+.65,camp.z,1.12,.12,.65);
  part('box','salt',camp.x,cy+.736,camp.z,.49,.038,.36,0,-.3);
  yield 'expedition camp';
  // Corroded research frame and a broken fork antenna silhouette.
  const r=place.relay;
  for(const s of [-1,1]){
    part('post','rust',r.x+2.9+s*.61,r.y+2,r.z,.24,4.35,.24,0,0,-s*.13);
    part('box','metal',r.x+2.9,r.y+2.7,r.z,1.82,.12,.14,0,0,s*.71);
    part('box','rust',r.x+2.9,r.y+4.38,r.z+s*.81,.095,.13,2.55,s*.28);
  }
  part('box','metal',r.x+.46,r.y+.86,r.z,.86,1.48,.66);
  part('box','signal',r.x+.46,r.y+1.30,r.z-.355,.42,.18,.04);
  const gate=place.gate;
  for(const s of [-1,1]){
    part('box','signal',gate.x+s*2.83,gate.y+1.97,gate.z-.78,.13,.86,.09,0,0,s*.14);
  }
  yield 'ruined relay';
  // Repeated sandstone fins along the travel corridor and relict vertebrae near the arena.
  for(let i=0;i<15;i++){
    const s=i%2?1:-1,z=-27+i*3.5,x=s*(17+3*Math.sin(i*1.9)),h=.72+1.6*(.5+.5*Math.sin(i*3.3));
    part('stone','basalt',site.x+x,site.h+h*.18,site.z+z,2.3,h,1.8,.13,i*.8,-s*.27);
    if(i%3===0)part('stone','salt',site.x+x-.49*s,site.h+h*.52,site.z+z,.88,.50,.92,.17,i*.8,-s*.33);
  }
  for(let k=0;k<11;k++){
    const a=k*tau/11, cx=place.core.x,cz=place.core.z;
    for(let j=0;j<5;j++){
      const r=2.4+j*1.02,turn=a+.17*Math.sin(j*.72+a);
      part('bead','root',cx+r*Math.cos(turn),site.h+.14+.12*Math.sin(j+a),cz+r*Math.sin(turn),
        1.14-j*.115,.33-j*.04,.49-j*.05,0,-turn);
    }
    if(k%2===0)part('spike','salt',cx+4.1*Math.cos(a),site.h+1.05,cz+4.1*Math.sin(a),.3,1.95,.33,0,-a,.39);
  }
  yield* buildIslandRelics(part,layout?(x,z)=>terrainAt(layout,x,z):()=>site.h);
  for(const data of buckets.values()){
    const mesh=new T.InstancedMesh(g[data.shape],m[data.paint],data.transforms.length);
    data.transforms.forEach((v,i)=>mesh.setMatrixAt(i,v));
    mesh.computeBoundingSphere();mesh.receiveShadow=true;root.add(mesh);
    yield 'arena scenery batch';
  }
}

export function* assembleAwakeningView(T,group,creatures=null,layout=null){
  const {g,m}=library(T);
  const root=new T.Group();root.name='Остров Пробуждения · лагерь, руины и паразит';group.add(root);
  yield* scenery(T,root,{g,m},layout);
  const mesh=(parent,geometry,material,x,y,z,sx=1,sy=sx,sz=sx)=>{
    const n=new T.Mesh(g[geometry],m[material]);n.position.set(x,y,z);n.scale.set(sx,sy,sz);parent.add(n);return n;
  };
  const body=new T.Group(),shells=[],seams=[],sources=[];
  body.name='Сердце Бездны';body.position.set(place.core.x,place.core.y,place.core.z);root.add(body);
  body.scale.set(HEART_BODY.width,HEART_BODY.height,HEART_BODY.width);
  mesh(body,'disc','shadow',0,.044,0,4.1,1,3.7);
  mesh(body,'tissue','root',0,.71,0,2.2,.85,1.91);
  const core=new T.Group();body.add(core);core.position.y=HEART_BODY.coreBase;
  mesh(core,'tissue','flesh',0,HEART_BODY.coreCentre,0,1.38,1.69,1.17);
  mesh(core,'arteries','vessel',0,0,0).name='Венозная сеть';
  mesh(core,'bead','scar',-.46,.35,-.65,.78,1.18,.69);
  mesh(core,'bead','pulse',-.17,.25,-.97,.45,.83,.32);
  for(let i=0;i<5;i++){
    const angle=i*tau/5+.42;
    const socket=mesh(core,'bead','pulse',Math.cos(angle)*1.12,-.14+i%2*.25,Math.sin(angle)*.99,.23,.47,.23);
    socket.rotation.z=Math.sin(angle)*.41;
  }
  for(let k=0;k<7;k++){
    const a=k*tau/7+.15,anchor=new T.Group(),pivot=new T.Group();anchor.rotation.y=-a;
    anchor.position.set(Math.cos(a)*1.83,.42,Math.sin(a)*1.83);
    body.add(anchor);anchor.add(pivot);shells.push(pivot);
    mesh(pivot,'plate','shell',0,0,0,1,1+(k%3)*.12,.93);
    const seam=mesh(pivot,'shellSeam','vessel',0,0,0,1,1+(k%3)*.12,.93);
    seam.name='Минеральные швы';seams.push(seam);
    const barb=mesh(pivot,'spike','salt',-.19,2.25,.04,.32,1.54,.36);
    barb.rotation.z=-.42;
    if(k===3)yield 'heart armor';
  }
  for(const p of place.sources){
    const nest=new T.Group();nest.position.set(p.x,p.y,p.z);root.add(nest);
    mesh(nest,'stone','basalt',0,.56,0,.91,.85,.82);
    for(let i=0;i<3;i++){
      const a=i*tau/3+.6;
      const thorn=mesh(nest,'spike','scar',Math.cos(a)*.47,1.07,Math.sin(a)*.47,.15,1.65,.17);
      thorn.rotation.z=-Math.cos(a)*.42;thorn.rotation.x=Math.sin(a)*.42;
    }
    const light=mesh(nest,'bead','signal',0,1.37,0,.28,.46,.28);
    const dx=p.x-place.core.x,dz=p.z-place.core.z;
    const tract=mesh(root,'feeder','signal',place.core.x,place.core.y,place.core.z,1,1,Math.hypot(dx,dz)/8);
    tract.rotation.y=Math.atan2(dx,dz);tract.visible=false;
    sources.push({light,nest,tract});
  }
  const fracture=new T.InstancedMesh(g.spike,m.scar,16);
  fracture.name='Осколки ядра';fracture.visible=false;fracture.position.copy(body.position);
  fracture.boundingSphere=new T.Sphere(new T.Vector3(0,3,0),8);root.add(fracture);
  const warning=new T.Group();warning.name='Контур следующего удара';root.add(warning);warning.visible=false;
  mesh(warning,'ring','danger',0,0,0);
  const pulse=mesh(warning,'ring','vein',0,.011,0,.7,1,.7);
  const campLight=mesh(root,'bead','signal',place.camp.x,place.camp.y+.95,place.camp.z,.085,.15,.085);
  return {root,body,core,shells,seams,sources,warning,pulse,campLight,creatures,fracture,shard:new T.Object3D(),actors:new Map()};
}

export function buildAwakeningView(T,group,creatures){
  const steps=assembleAwakeningView(T,group,creatures);
  let step;
  do{step=steps.next();}while(!step.done);
  return step.value;
}

export function updateAwakeningView(v,e,eye){
  const r=e.awakeningRun,b=r?.boss,clock=e.elapsed,dead=!!b?.destroyed;
  const far=Math.hypot(eye.x-place.core.x,eye.z-place.core.z)>46;
  const elapsed=far?Math.floor(clock*3)/3:clock, heartbeat=1+.034*Math.pow(Math.sin(elapsed*3),8);
  const exposed=b && coreOpen(b);
  if(dead && v.deathTime===undefined)v.deathTime=clock;
  if(!dead)v.deathTime=undefined;
  const collapse=dead?Math.min(1,Math.max(0,clock-v.deathTime)/2.6):0;
  const broken=b?.phase===2?b.sources.filter(h=>h<=0).length:0;
  const open=dead?.82+.22*collapse:exposed?.88:b?.phase===3?.34:b?.phase===2?.18+broken*.17:.04;
  const progress=v.frameTime===undefined?1:1-Math.exp(-7*Math.max(0,clock-v.frameTime));
  v.aperture=(v.aperture??open)+(open-(v.aperture??open))*progress;v.frameTime=clock;
  // The ribs curl down and recede at full extension. From eye height
  // a simple outward tilt left the vulnerable core behind the near plate.
  const t=Math.max(0,Math.min(1,(v.aperture-.40)/.46)),unfurl=t*t*(3-2*t);
  for(const [i,shell] of v.shells.entries()){
    shell.rotation.z=-v.aperture*(.94+.14*Math.sin(i))*(1-unfurl)
      -(1.81+.05*Math.sin(i))*unfurl+.025*Math.sin(elapsed*1.2+i);
    shell.scale.setScalar(1-.41*unfurl);
    v.seams[i].visible=collapse<.28+i*.08;
  }
  v.core.scale.setScalar(dead?Math.max(.09,1-collapse*.92):heartbeat);
  v.core.position.y=HEART_BODY.coreBase-collapse*1.45;
  v.campLight.visible=!r || r.status==='landing';
  v.sources.forEach(({light,tract},i)=>{
    light.visible=!!(b?.phase===2 && b.sources[i]>0);
    tract.visible=light.visible;
    if(light.visible)light.scale.y=.45+.11*Math.sin(elapsed*4+i);
  });
  v.fracture.visible=dead && collapse<1;
  if(v.fracture.visible){
    const t=clock-v.deathTime,node=v.shard;
    for(let i=0;i<v.fracture.count;i++){
      const a=i*2.39996,r=.55+t*(1.15+.18*(i%6)),size=.17+(i%4)*.048;
      node.position.set(Math.sin(a)*r,Math.max(.18,2.4+i%4*.43+(2.2+i%3)*t-3.1*t*t),Math.cos(a)*r);
      node.scale.set(size,size*(2.5+.37*(i%4)),size*.73).multiplyScalar(Math.min(1,(1-collapse)*4));
      node.rotation.set(a+t*(.9+i%3),a*2,a-t*2);node.updateMatrix();v.fracture.setMatrixAt(i,node.matrix);
    }
    v.fracture.instanceMatrix.needsUpdate=true;
  }
  const h=b?.hazard;
  v.warning.visible=!!h && !dead;
  if(h){
    v.warning.position.set(h.x,h.y+.155,h.z);v.warning.scale.set(h.radius,1,h.radius);
    const k=1-.60*Math.max(0,h.remaining)/h.delay;v.pulse.scale.set(k,1,k);
  }
  const adds=(r?.status==='ruins'?r.skirmish:b)?.adds;
  if(v.creatures){
    const live=new Set();
    for(const a of adds??[]){
      if(a.health<=0)continue;
      live.add(a.id);
      let n=v.actors.get(a.id);
      if(!n){n=v.creatures.create(a.kind);v.root.add(n);v.actors.set(a.id,n);}
      n.position.set(a.x,a.y,a.z);n.rotation.y=a.heading;
      v.creatures.pose(n,a,(r?.status==='ruins'?r.skirmish:b).age,far);
    }
    for(const [id,n] of v.actors)if(!live.has(id)){v.root.remove(n);v.actors.delete(id);}
  }
}
