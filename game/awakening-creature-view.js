import * as T from './vendor/three-0.160.0.js';

const tau=Math.PI*2;
const cache=new Map();
const coat=new T.MeshStandardMaterial({vertexColors:true,flatShading:false});
const bark='#584833',sap='#a78352',lichen='#879473',pitch='#262f29';
const skin='#939889',fold='#656c66',marrow='#b7ad92',wound='#422d32';
const brass='#bb9865',patina='#647f70',iron='#384950',canvas='#68674f',glass='#182e35';

// Linear roughness, metallic fraction and grazing response. All sections,
// including the travelling silhouette and the island back, use one layout.
const scute='#48595e',abyssHide='#243840',shellEdge='#91aba3';
const finishes=new Map([
  [skin,[.42,0,.39]], [fold,[.62,0,.26]], [wound,[.26,0,.14]], [marrow,[.56,.02,.56]],
  [bark,[.89,0,.21]], [sap,[.49,0,.31]], [lichen,[.97,0,.42]], [pitch,[.26,.03,.13]],
  [brass,[.30,.72,.83]], [patina,[.66,.35,.37]], [iron,[.48,.55,.44]],
  [canvas,[.93,0,.15]], [glass,[.12,.15,1]], [abyssHide,[.39,.03,.18]],
  [scute,[.53,.08,.54]], [shellEdge,[.31,.10,.89]]
]);
coat.customProgramCacheKey=()=> 'awakening-finishes-v1';
coat.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nattribute vec3 finish; varying vec3 vFinish;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvFinish=finish;');
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nvarying vec3 vFinish;')
    .replace('#include <roughnessmap_fragment>','float roughnessFactor=vFinish.x;')
    .replace('#include <metalnessmap_fragment>','float metalnessFactor=vFinish.y;')
    .replace('#include <opaque_fragment>',`
      // Only upward and seaward grazing faces catch the cold sky.
      vec3 worldN=inverseTransformDirection(normal,viewMatrix);
      float rim=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
      float exposed=smoothstep(-.28,.88,dot(worldN,vec3(.46,.79,-.40)));
      outgoingLight+=vec3(.12,.21,.25)*vFinish.z*rim*rim*exposed;
      #include <opaque_fragment>`);
};

// Each articulated section owns one indexed buffer: differently pigmented ribs, claws, rings,
// bolts and barnacles remain part of the same draw. Construction runs once per species and LOD.
class Section {
  constructor(far=false){this.far=far;this.positions=[];this.colors=[];this.indices=[];this.finishes=[];}
  ringSurface(rows,sides,color,vertex) {
    const base=this.positions.length/3, tint=new T.Color(color);
    const [rough,metal,rim]=finishes.get(color)??[.79,.02,.18];
    for(let i=0;i<rows;i++)for(let j=0;j<sides;j++){
      const a=j*tau/sides;
      const p=vertex(i,a),shade=.88+.085*Math.cos(a+.62)+.065*i/Math.max(1,rows-1)
        +.035*Math.sin(i*3.7+j*5.7);
      const grain=Math.sin(a*3.0+1.6*i);
      this.finishes.push(Math.round(255*Math.min(1,rough*(1+grain*.061))),Math.round(255*metal),Math.round(255*rim));
      this.positions.push(...p);
      this.colors.push(tint.r*shade,tint.g*shade,tint.b*shade);
      if(i+1<rows){
        const k=base+i*sides+j,next=base+i*sides+(j+1)%sides;
        this.indices.push(k,k+sides,next, next,k+sides,next+sides);
      }
    }
  }
  // An asymmetric horizontal loft, from foot to crown.
  hull(rows,color,sides=10) {
    sides=this.far?Math.max(5,Math.round(sides*.55)):sides;
    this.ringSurface(rows.length,sides,color,(i,a)=>{
      const [x,y,z,rx,rz]=rows[i];
      return [x+rx*Math.cos(a),y,z+rz*Math.sin(a)];
    });
  }
  oval(x,y,z,rx,ry,rz,color,sides=10,rings=6) {
    if(this.far)rings=Math.max(3,Math.floor(rings*.58));
    const rows=[];
    for(let i=0;i<=rings;i++){
      const a=Math.PI*i/rings, r=Math.max(.012,Math.sin(a));
      rows.push([x,y-ry*Math.cos(a),z,rx*r,rz*r]);
    }
    this.hull(rows,color,sides);
  }
  // A parallel-transported section along a polyline; points are [x,y,z,radius].
  tube(points,color,sides=7) {
    sides=this.far?Math.max(4,Math.floor(sides*.66)):sides;
    const frames=[];
    const path=points.map(p=>new T.Vector3(...p.slice(0,3)));
    let ref=new T.Vector3(0,0,1);
    for(let i=0;i<path.length;i++){
      const axis=path[Math.min(i+1,path.length-1)].clone().sub(path[Math.max(0,i-1)]).normalize();
      if(Math.abs(ref.dot(axis))>.96) ref=Math.abs(axis.x)<.8?new T.Vector3(1,0,0):new T.Vector3(0,1,0);
      const u=ref.clone().addScaledVector(axis,-ref.dot(axis)).normalize(), v=u.clone().cross(axis);
      frames.push([u,v]);ref=u;
    }
    this.ringSurface(points.length,sides,color,(i,a)=>{
      const [u,v]=frames[i], r=points[i][3];
      return path[i].clone().addScaledVector(u,r*Math.cos(a)).addScaledVector(v,r*Math.sin(a)).toArray();
    });
  }
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    g.setAttribute('finish',new T.Uint8BufferAttribute(this.finishes,3,true));
    g.setIndex(this.indices);g.computeVertexNormals();g.computeBoundingSphere();
    return g;
  }
}

const pivots={
  blind:[[-.235,1.66,.08],[-.15,.88,-.02],[.235,1.69,.06],[.16,.91,.01]],
  rooted:[[-.34,.83,.21],[-.28,.52,-.19],[.32,.90,.05],[.24,.53,-.25]],
  diver:[[-.34,1.41,.016],[-.195,.80,0],[.34,1.41,.016],[.195,.80,0]],
};

function blindBody(b) {
  b.hull([[0,.83,-.045,.09,.11],[0,.94,-.045,.20,.14],[0,1.16,-.02,.12,.105],
    [0,1.39,.015,.21,.15],[-.015,1.56,.025,.27,.15],[-.025,1.68,.04,.22,.13],[-.04,1.76,.11,.08,.08]],fold,14);
  b.tube([[-.03,1.66,.05,.106],[-.06,1.79,.15,.09],[-.07,1.88,.21,.075]],skin);
  b.hull([[-.065,1.78,.26,.055,.055],[-.065,1.86,.24,.113,.10],[-.055,1.96,.21,.146,.14],
    [-.045,2.095,.185,.134,.12],[-.025,2.18,.15,.074,.07],[-.005,2.22,.13,.01,.01]],skin,14);
  // A continuous sealed brow above a narrow downturned cleft; there are no eyes.
  b.tube([[-.171,1.98,.275,.016],[-.12,1.965,.324,.019],[-.054,1.965,.345,.015],
    [.017,1.982,.324,.014],[.064,2.015,.264,.006]],marrow);
  b.oval(-.058,1.868,.331,.040,.072,.014,wound);
  for(const s of [-1,1]){
    b.tube([[s*.16,1.52,.07,.046],[s*.08,1.58,.16,.026],[s*.04,1.68,.16,.016]],marrow);
    b.tube([[s*.12-.05,1.91,.22,.04],[s*.19-.05,2.01,.16,.039],[s*.17-.05,2.09,.075,.011]],wound);
    b.tube([[s*.19,1.58,.05,.058],[s*.30,1.72,.016,.034],[s*.34,1.81,-.042,.006]],marrow,6);
    if(!b.far){
      // Fanned auditory cartilage tilts backwards alongside the sealed head.
      b.tube([[s*.13-.05,1.94,.205,.030],[s*.203-.05,2.029,.128,.045],
        [s*.233-.05,2.142,.052,.025],[s*.267-.05,2.245,-.058,.003]],fold,7);
      b.tube([[s*.119-.05,1.884,.194,.013],[s*.09,1.755,.146,.018],
        [s*.12,1.68,.125,.014],[s*.18,1.57,.097,.007]],marrow,6);
    }
    if(!b.far)for(let i=0;i<5;i++){
      const y=1.27+i*.049;
      b.tube([[s*(.14+i*.013),y+.042,.005,.021],[s*(.13+i*.011),y+.024,.106,.019],
        [s*.072,y-.014,.153,.016],[s*.025,y,.15,.009]],i%2?skin:marrow,6);
    }
  }
  if(!b.far) for(let i=0;i<7;i++) b.oval(-.024,1.17+i*.077,-.137+i*.002,.033,.039,.037,marrow,7,4);
}
function blindLimb(b,s,arm){
  if(arm){
    b.tube([[0,.02,0,.097],[s*.045,-.20,.015,.075],[s*.125,-.40,-.016,.057],
      [s*.09,-.63,.085,.064],[s*.055,-.88,.13,.037],[s*.052,-.96,.15,.048]],skin,9);
    const digits=b.far?2:4;
    for(let i=0;i<digits;i++){
      const x=s*(.008+i*.028);
      b.tube([[x,-.925,.137,.018],[x+s*.008,-1.03,.15+i*.009,.014],[x+s*.012,-1.115+i*.017,.214,.006]],marrow,6);
    }
    if(!b.far)b.tube([[0,-.06,.08,.015],[s*.08,-.37,.047,.021],[s*.025,-.80,.16,.008]],fold,6);
  }else{
    b.tube([[0,0,0,.116],[s*.018,-.22,.021,.095],[s*.037,-.42,.09,.068],
      [s*.058,-.60,-.04,.062],[s*.06,-.81,-.038,.036]],fold,10);
    b.oval(s*.06,-.82,.07,.063,.05,.155,skin,9,5);
  }
}
function rootedBody(b){
  b.hull([[0,.32,0,.30,.23],[-.035,.52,0,.43,.33],[.016,.73,.011,.35,.29],
    [-.073,.94,-.015,.28,.24],[-.10,1.11,-.04,.24,.21],[-.11,1.26,-.04,.21,.165],
    [-.11,1.31,-.04,.17,.13],[-.12,1.32,-.04,.015,.01]],bark,14);
  b.oval(-.11,1.302,-.04,.145,.028,.11,pitch);
  for(let i=0;i<(b.far?5:12);i++){
    const a=i*2.40, x=Math.cos(a),z=Math.sin(a), tall=i%3===0;
    b.tube([[x*.43,.39,z*.30,.083],[x*.32,.75,z*.29,.080],[-.08+x*.23,1.08,z*.23,.061],
      [-.1+x*(tall?.36:.29),1.3+(tall?.28:.06),z*.27,.037],
      [-.12+x*(tall?.53:.30),1.34+(tall?.54:.09),z*.30,.004]],i%3===0?lichen:i%3===1?sap:bark,7);
    if(tall&&!b.far)b.tube([[-.1+x*.32,1.38,z*.25,.042],[x*.50,1.48,z*.32,.023],[x*.55,1.57,z*.35,.003]],lichen,6);
  }
  if(!b.far)for(let i=0;i<6;i++)b.oval(-.13+.25*Math.sin(i*2.2),.67+i*.086,.24-i*.013,.10-i*.005,.027,.063,lichen,9,4);
  b.tube([[-.22,.91,.247,.023],[-.112,.802,.293,.058],[.018,.813,.296,.063],[.15,.896,.24,.011]],pitch);
  if(!b.far){
    b.tube([[-.216,.898,.263,.011],[-.122,.779,.301,.014],[.017,.787,.313,.010],[.146,.865,.257,.008]],'#9c6950',6);
    for(let i=0;i<4;i++)b.tube([[-.17+i*.072,.86+Math.abs(i-1)*.019,.289,.016],
      [-.161+i*.065,.80+Math.abs(i-1)*.025,.31,.003]],sap,5);
    b.tube([[.04,1.04,-.11,.104],[.16,1.32,-.17,.085],[.30,1.42,-.19,.052],[.46,1.56,-.30,.012]],bark,8);
    b.tube([[.17,1.32,-.17,.057],[.13,1.47,-.25,.04],[.18,1.66,-.29,.004]],sap,6);
  }
}
function rootedLimb(b,s,arm){
  const y=arm?.78:.49;
  b.tube([[0,0,0,.14],[s*.105,-y*.32,.035,.115],[s*.233,-y*.47,arm?.16:-.08,.085],
    [s*.29,-y*.68,arm?.24:-.11,.072],[s*.36,-y*.96,.14,.054]],bark,10);
  for(let i=0;i<(b.far?2:5);i++){
    const f=i*.067-.12;
    b.tube([[s*.295,-y*.72,.08,.054],[s*(.40+f),-y*.92,.17+f,.043],
      [s*(.45+f*1.6),-y,.23+f*1.7,.023],[s*(.48+f*1.7),-y+.025,.30+f*2.2,.004]],i%3===0?lichen:sap,7);
  }
  if(!b.far){
    b.tube([[s*.10,-.16,-.015,.057],[s*.23,-.08,-.09,.029],[s*.29,.02,-.16,.004]],lichen);
    b.tube([[s*.22,-y*.42,.105,.032],[s*.29,-y*.56,.19,.023],[s*.39,-y*.62,.155,.003]],sap,6);
  }
}
function diverBody(b){
  b.hull([[0,.69,-.02,.20,.14],[0,.80,-.02,.31,.215],[0,.94,-.02,.30,.22],
    [0,1.20,-.01,.35,.245],[0,1.37,0,.38,.20],[0,1.48,0,.26,.18]],canvas,14);
  b.hull([[0,.86,-.02,.314,.222],[0,.92,-.02,.315,.223]],iron,14);
  b.hull([[0,1.36,.015,.34,.23],[0,1.45,.025,.36,.25],[0,1.53,.036,.246,.21]],patina,16);
  b.oval(0,1.69,.035,.268,.272,.24,brass,16,10);
  b.oval(0,1.70,.23,.172,.158,.074,iron,14,7);
  b.oval(0,1.705,.266,.143,.131,.054,glass,14,7);
  for(const s of [-1,1]){
    // Riveted shoulder yoke, with a brighter rolled lip against the suit.
    b.oval(s*.299,1.389,.02,.163,.085,.195,iron,10,5);
    b.tube([[s*.192,1.433,.2,.022],[s*.31,1.412,.19,.021],[s*.44,1.38,.074,.016]],brass);
    b.oval(s*.239,1.71,.045,.047,.092,.09,patina,9,5);
    b.oval(s*.263,1.71,.045,.031,.065,.060,glass,8,5);
    b.tube([[s*.214,1.30,-.17,.064],[s*.22,1.49,-.23,.064],[s*.22,1.59,-.19,.06],
      [s*.23,1.64,-.10,.049]],iron,9);
    b.tube([[s*.24,.92,.11,.032],[s*.17,1.11,.225,.043],[s*.12,1.39,.21,.043]],patina,7);
    if(!b.far)for(let j=-1;j<=1;j++){
      const x=s*(.045+j*.08);
      b.tube([[x,1.60,.28,.012],[x,1.70,.32,.014],[x,1.80,.286,.012]],brass,6);
    }
    if(!b.far)b.oval(s*.145,1.09,-.231,.104,.28,.12,iron,10,7);
  }
  if(!b.far){
    for(let i=0;i<8;i++){
      const a=i*tau/8;
      b.oval(.164*Math.cos(a),1.7+.15*Math.sin(a),.270,.018,.018,.014,brass,6,4);
    }
    b.oval(-.09,.93,.205,.065,.052,.025,brass,9,5);
    // Breathing hose is deliberately on the left of the glass, asymmetrical like a repaired suit.
    b.tube([[-.23,1.64,.12,.038],[-.36,1.53,.145,.045],[-.399,1.36,.15,.043],
      [-.38,1.22,.176,.041],[-.30,1.14,.20,.039],[-.226,1.16,.205,.044]],iron,9);
    b.oval(-.20,1.16,.205,.082,.080,.035,brass,10,5);
    b.oval(-.20,1.16,.236,.055,.054,.010,'#b9b69e',9,4);
    b.tube([[-.20,1.16,.248,.007],[-.174,1.19,.249,.005]],iron,5);
    for(let i=0;i<5;i++){
      const a=i*Math.PI/4;
      b.oval(Math.cos(a)*.265,1.472,.04+Math.sin(a)*.186,.019,.016,.018,brass,6,3);
    }
  }
}
function diverLimb(b,s,arm){
  const y=arm?.64:.70, w=arm?.135:.144;
  b.hull([[s*.047,-y,0,w*.68,w*.69],[s*.074,-y*.80,0,w*.81,w*.86],
    [s*.095,-y*.49,-.017,w*.85,w*.88],[s*.052,-y*.26,-.02,w,w*.93],[0,.02,0,w,w]],canvas,12);
  b.hull([[s*.05,-y*.92,.01,w*.83,w*.86],[s*.05,-y*.79,.01,w*.87,w*.90]],patina,12);
  b.oval(s*.048,-y-.034,arm?.028:.071,w*(arm?.88:1),arm?.105:.09,arm?.09:.18,iron,11,6);
  if(!b.far)for(let j=0;j<3;j++){
    const k=.3+j*.11;
    b.hull([[s*.07,-y*k-.011,-.01,w*.96,w*.99],[s*.07,-y*k+.012,-.01,w*.96,w*.99]],j===1?patina:fold,10);
  }
}
const recipes={blind:[blindBody,blindLimb],rooted:[rootedBody,rootedLimb],diver:[diverBody,diverLimb]};
const movingStages=new Set(['patrol','approach','chase','investigate','retreat','pursuing','walk']);

// Sample the lowest point of each actual sole/root at build time. The
// mirrored limbs have different pivots. A small LUT per shared geometry
// avoids vertex scans, terrain queries or extra transforms during play.
const soleDepth=new WeakMap();
function indexSole(geometry){
  const pos=geometry.attributes.position,depth=new Float32Array(65);
  for(let i=0;i<depth.length;i++){
    const angle=(i-32)/48,c=Math.cos(angle),s=Math.sin(angle);
    for(let j=0;j<pos.count;j++)depth[i]=Math.max(depth[i],s*pos.getZ(j)-c*pos.getY(j));
  }
  soleDepth.set(geometry,depth);
}
function plantLeg(leg,lean,lift){
  const depth=soleDepth.get(leg.geometry);
  const position=Math.max(0,Math.min(64,32+48*(leg.rotation.x+lean)));
  const i=Math.min(63,Math.floor(position));
  const reach=depth[i]+(depth[i+1]-depth[i])*(position-i);
  leg.position.y=(reach+lift+Math.sin(lean)*leg.position.z)/Math.cos(lean);
}

function prototypeFor(kind){
  const group=new T.Group(), [body,limb]=recipes[kind], locations=[...pivots[kind],[0,0,0]];
  const distant=new Section(true);
  for(let i=0;i<5;i++){
    const build=b=>i===4?body(b):limb(b,i<2?-1:1,i%2===0);
    const b=new Section();build(b);
    const mesh=new T.Mesh(b.geometry(),coat);mesh.position.set(...locations[i]);mesh.castShadow=true;
    if(i===1||i===3)indexSole(mesh.geometry);
    group.add(mesh);
    const part=new Section(true);build(part);const base=distant.positions.length/3;
    for(let j=0;j<part.positions.length;j++)distant.positions.push(part.positions[j]+locations[i][j%3]);
    distant.colors.push(...part.colors);distant.finishes.push(...part.finishes);
    for(const n of part.indices)distant.indices.push(n+base);
  }
  const lod=new T.Mesh(distant.geometry(),coat);lod.visible=false;group.add(lod);
  group.userData.archetype=kind;group.name={blind:'Слепой',diver:'Водолаз',rooted:'Корневой'}[kind];
  return group;
}

export function createArchetypeModel(kind) {
  if(!recipes[kind]) return null;
  if(!cache.has(kind))cache.set(kind,prototypeFor(kind));
  return cache.get(kind).clone(true);
}

let coatSource;
export function creatureProgramSource(){
  if(!coatSource){
    // Both LODs and all three species use this material and vertex layout.
    // Retain a detached caster so the first real draw can reuse its lit program.
    const body=cache.get('rooted')??createArchetypeModel('rooted');
    coatSource=body.children[0].clone(false);
  }
  return coatSource;
}

export async function prepareCreatureModels(){
  for(const kind of Object.keys(recipes)){
    if(cache.has(kind))continue;
    await new Promise(resolve=>globalThis.requestIdleCallback ? requestIdleCallback(resolve,{timeout:850}) : setTimeout(resolve,0));
    if(!cache.has(kind))cache.set(kind,prototypeFor(kind));
  }
}

export function setCreatureDetail(model,far){
  if(model.children[5].visible===far)return;
  for(let i=0;i<5;i++)model.children[i].visible=!far;
  model.children[5].visible=far;
}

export function poseArchetype(model,mob,time,far=false){
  model.position.set(mob.x,mob.y,mob.z);
  const kind=model.userData.archetype, root=kind==='rooted', diver=kind==='diver',blind=kind==='blind';
  const age=Math.max(0,time-(mob.stageStarted??time));
  const ease=n=>{n=Math.max(0,Math.min(1,n));return n*n*(3-2*n);};
  const fold=root ? mob.stage==='dormant'?1:mob.stage==='awakening'?1-ease(age/1.42):0 : 0;
  const dead=mob.stage==='defeated', hit=mob.stage==='strike', ready=mob.stage==='windup';
  model.scale.y=1-fold*.46;
  model.rotation.order='YXZ';
  model.rotation.set(dead?.35:hit?-.21:ready?.12:0,mob.heading??0,dead?1.18:mob.stage==='stunned'?.15:0,'YXZ');
  setCreatureDetail(model,far);
  if(far)return;
  const walking=movingStages.has(mob.stage);
  const phase=time*(diver?3.5:root?6.6:8.1), gait=walking?Math.sin(phase):0;
  const [a,l,b,r,body]=model.children;
  const swing=diver?Math.tanh(gait*1.52):gait;
  const weight=walking?Math.cos(phase):0;
  a.rotation.x=swing*(diver?.19:.42)-(ready?.88:hit?1.24:0);
  b.rotation.x=-swing*(diver?.21:.51)-(ready?.67:hit?.99:0);
  const reach=diver?.28:root?.21:.38;
  l.rotation.x=-swing*reach;r.rotation.x=swing*reach;
  // Counter the shortened stance leg. Only the free foot rises. Keep
  // world position and the wind-up / strike state entirely in simulation.
  const hips=pivots[kind];
  const lift=diver?.058:.061;
  plantLeg(l,model.rotation.x,Math.max(0,weight)*lift);
  plantLeg(r,model.rotation.x,Math.max(0,-weight)*lift);
  a.rotation.z=-fold*.67; b.rotation.z=fold*.75;
  body.rotation.y=blind&&!walking&&!dead ? Math.sin(time*1.65)*.12 : 0;
  body.rotation.z=walking?weight*(diver?.048:.024):root&&!dead?Math.sin(time*1.1)*.012:0;
  body.position.y=walking?-swing*swing*(diver?.032:.019):0;
  body.rotation.x=root?fold*.21:blind&&walking?.057:0;
  for(const arm of [a,b])arm.position.y=hips[arm===a?0:2][1]+body.position.y+arm.position.x*body.rotation.z;
}

// Longitudinal hull with a blunt split rostrum, a high asymmetric ridge and swept flukes.
// One surface is sufficient at seaward distances; the tail articulates as a second draw.
export function createBelowModel() {
  const body=new Section(), tail=new Section(), dark=abyssHide, ridge=scute, seam=shellEdge;
  const hull=[
    [-3.24,.02,-.05,.34,.29],[-2.8,.06,0,.68,.45],[-2.3,.05,.04,.94,.59],
    [-1.6,.02,.08,1.28,.75],[-.65,-.04,.13,1.47,.87],[.38,-.08,.14,1.61,.91],
    [1.50,-.05,.12,1.57,.82],[2.43,.04,.13,1.40,.73],[3.27,.09,.04,1.21,.57],
    [3.91,.07,-.04,.92,.44],[4.32,.04,-.11,.48,.30],[4.50,0,-.16,.038,.06],
  ];
  const lozenge=(b,sections,color,n)=>b.ringSurface(sections.length,n,color,(i,a)=>{
    const [z,x,y,w,h]=sections[i];
    return [x+w*Math.cos(a),y-h*Math.sin(a),z];
  });
  lozenge(body,hull,dark,16);
  lozenge(tail,[[-4.86,0,0,.06,.10],[-4.55,0,.04,.18,.16],[-4.20,0,.02,.23,.19],
    [-3.70,.015,-.03,.22,.21],[-3.20,.02,-.05,.35,.29],[-3.08,.018,-.04,.32,.27]],dark,12);
  const blade=(b,s,rows,color)=>b.ringSurface(rows.length,8,color,(i,a)=>{
    const [x,y,z,h,w]=rows[i];
    return [s*x,y+Math.cos(a)*h,z-s*Math.sin(a)*w];
  });
  for(const s of [-1,1]){
    const lifted=s<0;
    blade(body,s,[[.93,-.11,1.34,.22,.53],[1.60,-.04,1.11,.21,.56],[2.21,lifted?.32:-.24,.64,.14,.42],
      [2.83,lifted?.83:-.12,-.06,.08,.23],[3.21,lifted?1.27:.29,-.74,.01,.03]],ridge);
    blade(tail,s,[[.05,.02,-4.40,.14,.42],[.55,.10,-4.47,.16,.49],[1.12,.18,-4.61,.12,.43],
      [1.65,.25,-4.94,.075,.27],[2.06,.33,-5.30,.01,.03]],ridge);
    for(let i=0;i<4;i++){
      const z=1.77+i*.35;
      body.tube([[s*(1.46-i*.084),.12,z,.035],[s*(1.40-i*.078),-.17,z+.21,.029],
        [s*(1.14-i*.070),-.38,z+.34,.016]],seam,5);
    }
    for(let i=0;i<3;i++)body.tube([[s*(.54+i*.19),.73-i*.13,2.1,.045],[s*(.66+i*.15),.62-i*.09,2.76,.033],
      [s*(.57+i*.10),.42-i*.06,3.54,.012]],ridge,5);
  }
  for(let i=0;i<8;i++){
    const z=-2.62+i*.61,x=Math.sin(i*1.7)*.28, y=.55+.37*Math.sin((i+1)*Math.PI/10);
    const h=(i===3?1.04:.24+.34*Math.sin(i*2.7)**2);
    body.hull([[x,y-.16,z,.25,.32],[x+.07,y+.10,z+.02,.21,.24],
      [x+.13,y+h,z-.13,.055,.12],[x+.14,y+h+.08,z-.22,.012,.02]],i%2?ridge:seam,7);
  }
  // Paired blowholes and a chipped, encrusted crest distinguish the head from a submarine hull.
  for(const s of [-1,1]){
    // The eroded, pale leading edge continues the island's tilted beds.
    for(let i=0;i<5;i++){
      const z=2.92-i*.71,w=.85+i*.113;
      body.tube([[s*(w-.24),.62,z+.14,.016],[s*w,.47,z,.032],
        [s*(w+.18),.27,z-.15,.019],[s*(w+.22),.04,z-.12,.002]],seam,5);
    }
    body.oval(s*.22,.80,2.08,.115,.045,.20,'#253b40',8,3);
    body.tube([[s*.89,.41,3.55,.055],[s*1.04,.29,3.22,.082],[s*1.20,.20,2.91,.055]],ridge,8);
    body.tube([[s*1.22,.06,2.78,.036],[s*1.06,-.035,3.21,.049],[s*.76,-.099,3.81,.033]],'#273b40',6);
    for(let i=0;i<4;i++){
      const z=-1.85+i*.67,x=s*(.64+.13*Math.cos(i*1.67)),y=.73+.07*Math.sin(i*1.87+s);
      body.hull([[x,y-.13,z,.19,.22],[x+s*.045,y+.08,z+.01,.14,.18],
        [x+s*.073,y+.21+(i%2)*.10,z-.08,.043,.076]],i%3?ridge:seam,6);
    }
  }
  const group=new T.Group();
  for(const section of [body,tail])group.add(new T.Mesh(section.geometry(),coat));
  group.name='Бездна';return group;
}

function breachFoam(){
  const spray=new Section();
  // One scalloped sheet and a broken ring of spray share a single transparent draw.
  for(let i=0;i<24;i++){
    const a=i*tau/24+.045*Math.sin(i*5.2),dx=Math.sin(a),dz=Math.cos(a);
    const long=.8+.24*Math.cos(i*2.25),height=1.5+2.6*(.5+.5*Math.sin(i*5.6));
    spray.hull([[dx*2.7,-.36,dz*2.7,1.38,.95],[dx*4.2,.56,dz*4.2,1.05,.86],
      [dx*5.0*long,height*.66,dz*5.0*long,.61,.55],[dx*6.4*long,height,dz*6.4*long,.07,.07]],
      i%3?'#afcfce':'#658d95',5);
    if(i%2===0)spray.oval(dx*7.4*long,height+.52,dz*7.4*long,.16,.28,.16,'#e1e6db',5,3);
    if(i%3!==0){
      const b=a+.17,ix=Math.sin(b),iz=Math.cos(b);
      spray.tube([[dx*7.25,.13,dz*7.25,.15],[ix*7.40,.17,iz*7.4,.22],
        [Math.sin(b+.12)*7.5,.12,Math.cos(b+.12)*7.5,.06]],'#d4ded0',4);
    }
  }
  const material=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,side:T.DoubleSide});
  material.forceSinglePass=true;
  const mesh=new T.Mesh(spray.geometry(),material);
  mesh.name='Борозда приводнения Бездны';mesh.renderOrder=92;return mesh;
}

export class BelowView{
  constructor(parent){this.parent=parent;this.model=null;}
  update(s,site,riseOffset) {
    const story=s?.islandThreats?.expedition?.awakeningCampaign?.story;
    const pose=s?.belowPose, submerged=story?.run?.submerged ?? 0;
    const host=Boolean(story?.awakened && !story.ending && submerged<1 && site);
    if(this.spray)this.spray.visible=false;
    if(!host && pose?.kind!=='distant'){
      if(this.model)this.model.visible=false;
      return;
    }
    if(!this.model){this.model=createBelowModel();this.parent.add(this.model);}
    const m=this.model;m.visible=true;
    if(host){
      const rise=Math.max(0,Math.min(1,(story.rise??0)*(1-submerged)));
      if(!m.userData.islandBack){
        // The playable soil rests on a lowered saddle in the back. Do this once at
        // the reveal, so even raised mineral plates never clip the camp or arena.
        for(const mesh of m.children){
          const pos=mesh.geometry.attributes.position;
          for(let i=0;i<pos.count;i++){
            const radius=Math.hypot(pos.getX(i)/1.49,pos.getZ(i)/3.80);
            if(radius<1.10){
              const edge=Math.min(1,Math.max(0,(radius-.91)/.19));
              const saddle=.32+Math.max(0,1-radius)*.12+edge*1.1;
              if(pos.getY(i)>saddle)pos.setY(i,saddle);
            }
          }
          pos.needsUpdate=true;mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingSphere();
        }
        m.userData.islandBack=true;
      }
      // The snout, tail and upturned western pectoral extend beyond the shoreline.
      m.position.set(site.x,-.74+riseOffset(rise),site.z+1);
      m.scale.set(site.w/1.49,3.7,site.d/3.80);
      m.rotation.set(0,0,0);
      m.children[1].rotation.x=0;
      m.children[1].rotation.y=Math.sin(s.time*.16)*.013;
      return;
    }
    if(m.userData.islandBack){
      for(const mesh of m.children)mesh.geometry.dispose();
      this.parent.remove(m);this.model=null;
      this.update(s,site,riseOffset);return;
    }
    const variant=pose.variant??0;
    m.scale.set(3.21,2.58,4.58);
    if(variant===2){
      // The centre clears the surface as the snout turns downward and the flukes follow it.
      const flight=Math.max(0,Math.min(1,(pose.phase-.15)/.59));
      const arc=4*flight*(1-flight),heading=pose.heading+.095*arc;
      const dive=T.MathUtils.smoothstep(pose.phase,.72,.95),arrival=T.MathUtils.smoothstep(pose.phase,0,.18);
      m.position.set(pose.x,-5.7+arc*7.12-5.0*dive,pose.z);
      m.rotation.set(((flight*1.14-.51)*(.5+.50*arc)+.17*arc)*arrival*(1-.82*dive),heading,-.24*arc,'YXZ');
      m.children[1].rotation.set(-.18*Math.sin(tau*flight),.125*Math.sin(Math.PI*flight),0);
      const impact=pose.phase>=.58;
      const at=impact?.58:.215,duration=impact?.38:.365;
      const wave=(pose.phase-at)/duration;
      if(wave>0 && wave<1){
        if(!this.spray){this.spray=breachFoam();this.parent.add(this.spray);}
        const mesh=this.spray,along=(at-pose.phase)*32+(impact?13:-6);
        const spread=(impact?.74:.43)+(impact?1.64:1.04)*wave;
        const crest=Math.sin(Math.PI*Math.pow(wave,.65));
        mesh.visible=true;mesh.rotation.y=pose.heading;
        mesh.position.set(pose.x+along*Math.sin(pose.heading),.08,pose.z+along*Math.cos(pose.heading));
        mesh.scale.set(spread,crest*(impact?1.17:.81),spread*.74);
        mesh.material.opacity=(impact?.85:.57)*Math.pow(crest,.54);
      }
      return;
    }
    const arch=Math.sin((variant===1?Math.pow(pose.phase,.80):pose.phase)*Math.PI);
    m.position.set(pose.x,-4.8+arch*4.12,pose.z);
    m.rotation.set(Math.cos(pose.phase*Math.PI)*.106,
      pose.heading+Math.sin(pose.phase*tau)*.039,arch*(variant===1?.29:.045),'YXZ');
    m.children[1].rotation.set(0,Math.sin(pose.phase*tau)*.075,0);
  }
}
