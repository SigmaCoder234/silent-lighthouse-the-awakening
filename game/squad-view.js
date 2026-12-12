import {CREW} from './outpost-catalog.js';
import {commandSquad,ORDERS} from './squad-field.js';

const views=new WeakMap();
const fallbackClock=()=>globalThis.performance?.now?.()??0;
const orderKeys=Object.keys(ORDERS);
function rig(T,art,role) {
  const body=art?.meshFor(role+'-body');
  if(!body)return null;
  const root=new T.Group(),near=new T.Group(),far=art.meshFor(role+'-distance');
  root.name='squad/'+role;near.name='squad/near';far.name='squad/far';
  root.add(near,far);near.add(body);
  function part(id,x,y,z,tag) {
    const mesh=art.meshFor(id);
    mesh.name='squad/'+tag;mesh.position.set(x,y,z);near.add(mesh);return mesh;
  }
  const legs=[part(role+'-leg-left',.082,.841,-.004,'leg-l'),part(role+'-leg-right',-.082,.841,-.004,'leg-r')];
  const arms=[part(role+'-arm-left',.173,1.352,.005,'arm-l'),part(role+'-arm-right',-.173,1.352,.005,'arm-r')];
  const carbine=part('held-carbine',-.12,1.04,-.02,'carbine');carbine.rotation.x=Math.PI*.48;carbine.scale.setScalar(.8);
  const prybar=part('prybar',-.197,.89,.06,'prybar');prybar.rotation.x=.64;
  const armor=part('vest',0,.932,.11,'armor');armor.scale.set(.86,.95,.8);
  const medical=part('med-pack',-.151,.87,-.085,'medical');medical.scale.setScalar(.62);
  const lamp=part('ceiling-lamp',.13,1.17,.125,'lamp');lamp.scale.setScalar(.38);lamp.rotation.x=-Math.PI*.5;
  const freight=role==='porter'?part('ammo-box',0,.95,-.13,'supply'):null;
  if(freight)freight.scale.setScalar(.7);
  return {root,near,far,legs,arms,carbine,prybar,armor,medical,lamp,freight};
}
function pose(v,actor,field,eye) {
  const root=v.root;
  // Smooth the 10 Hz simulation in presentation time. Snaps only on first
  // appearance and deliberate relocation (checkpoint, evacuation).
  const now=fallbackClock(),delta=Math.max(0,Math.min(.2,(now-(v.last??now))*.001));
  const snap=v.last==null || Math.hypot(root.position.x-actor.x,root.position.z-actor.z)>6;
  const alpha=snap?1:1-Math.exp(-delta*19);v.last=now;
  root.position.x+=(actor.x-root.position.x)*alpha;
  root.position.y+=(actor.y-root.position.y)*alpha;
  root.position.z+=(actor.z-root.position.z)*alpha;
  const turn=Math.atan2(Math.sin(actor.yaw-root.rotation.y),Math.cos(actor.yaw-root.rotation.y));
  root.rotation.y+=turn*alpha;
  const down=field.health===0;
  root.rotation.x=down?-1.31:field.health<35?-.14:0;
  const sq=eye?root.position.distanceToSquared(eye):0;
  const insideBody=eye && Math.hypot(eye.x-root.position.x,eye.z-root.position.z)<.43 &&
    eye.y>root.position.y+.05 && eye.y<root.position.y+1.91;
  root.visible=sq<95*95 && !insideBody;
  v.near.visible=sq<(v.near.visible?27:23)**2;v.far.visible=!v.near.visible;
  if(!v.near.visible)return;
  v.phase=(v.phase??actor.pace)+(actor.walking?delta*6.4:0);
  const stride=actor.walking?Math.sin(v.phase)*.40:0;
  // Match the arc of the boots to the ground without moving the group
  // used by proximity culling or changing the pose of a downed actor.
  v.near.position.y=down?0:-.78*(1-Math.cos(stride));
  v.near.rotation.z=actor.walking&&!down?.018*Math.cos(v.phase):0;
  v.legs[0].rotation.x=stride;v.legs[1].rotation.x=-stride;
  v.arms[0].rotation.x=field.weapon==='carbine'?-1.19:-.1-stride;
  v.arms[1].rotation.x=field.weapon==='carbine'?-1.04-(actor.flash>0?.13:0):-.12+stride;
  v.carbine.visible=field.weapon==='carbine';v.prybar.visible=field.weapon==='prybar';
  v.armor.visible=field.armor;v.medical.visible=field.medical>0;v.lamp.visible=field.lamp;
  if(v.freight)v.freight.visible=field.ammo>0;
}
const active=engine=>engine.mode==='EXPEDITION'&&!engine.expedition?.afloat&&engine.expedition?.player.zone==='abyss'&&Boolean(engine.campaign?.outpost?.sortie?.active);
const eligible=engine=>active(engine)&&!engine.paused&&!engine.interfaceOpen&&!document.querySelector('dialog[open]');
function setOpen(hud,open) {
  hud.open=open;hud.list.hidden=!open;hud.toggle.setAttribute('aria-expanded',String(open));
}
function makeHud(engine) {
  const root=document.createElement('aside');root.className='squad-radio';root.setAttribute('aria-label','Отряд');
  const toggle=document.createElement('button');toggle.type='button';toggle.className='squad-toggle';
  toggle.textContent='U · Команды отряда';toggle.setAttribute('aria-expanded','false');
  const summary=document.createElement('span');summary.className='squad-readout';
  const list=document.createElement('div');list.className='squad-orders';list.hidden=true;
  const status=document.createElement('span');status.className='squad-feedback';status.setAttribute('role','status');
  root.append(toggle,summary,list,status);
  (document.getElementById('stage')??document.body).append(root);
  const hud={root,list,toggle,summary,status,open:false,lastRead:-Infinity,clearAt:0};
  function issue(order) {
    const result=commandSquad(engine.campaign.outpost,order);
    status.textContent=result.message;hud.clearAt=fallbackClock()+3000;
    if(result.ok)setOpen(hud,false);
  }
  for(const [i,order] of orderKeys.entries()) {
    const b=document.createElement('button');b.type='button';b.textContent=(i+1)+' · '+ORDERS[order];
    b.addEventListener('click',()=>{if(eligible(engine))issue(order);});list.append(b);
  }
  toggle.addEventListener('click',()=>{if(eligible(engine))setOpen(hud,!hud.open);});
  for(const event of ['pointerdown','pointerup','mousedown','mouseup','click','wheel'])root.addEventListener(event,e=>e.stopPropagation());
  hud.handle=e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||!eligible(engine)||e.target?.closest?.('input,select,textarea,[contenteditable="true"]'))return;
    const match=hud.open&&/^(?:Digit|Numpad)([1-7])$/.exec(e.code);
    if(e.code!=='KeyU'&&!(hud.open&&e.code==='Escape')&&!match)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.repeat)return;
    if(match)issue(orderKeys[Number(match[1])-1]);else setOpen(hud,e.code==='KeyU'&&!hud.open);
  };
  window.addEventListener('keydown',hud.handle,true);
  return hud;
}
function hudUpdate(h,s,engine) {
  h.root.hidden=Boolean(engine.paused||engine.interfaceOpen);
  if(h.root.hidden)setOpen(h,false);
  const now=fallbackClock();
  if(now-h.lastRead<220)return;
  h.lastRead=now;
  if(now>h.clearAt)h.status.textContent='';
  const team=Object.values(s.sortie.actors),injured=team.filter(a=>s.workers[a.role].field.health<50);
  const line=ORDERS[s.sortie.command]+' · '+team.length+' чел.'+
    (injured.length?' · помощь: '+injured.map(a=>CREW[a.role].name.split(' ')[0]).join(', '):'');
  if(h.summary.textContent!==line)h.summary.textContent=line;
}
function dispose(v) {
  for(const member of v.models.values())member.root.removeFromParent();
  if(v.hud){window.removeEventListener('keydown',v.hud.handle,true);v.hud.root.remove();}
}
export function updateSquadView(engine,T) {
  let v=views.get(engine);
  const s=engine.campaign?.outpost;
  if(!active(engine)||!Object.keys(s.sortie.actors).length) {
    if(v){dispose(v);views.delete(engine);}return;
  }
  if(!v){v={models:new Map(),hud:typeof document==='undefined'?null:makeHud(engine)};views.set(engine,v);}
  if(v.hud)hudUpdate(v.hud,s,engine);
  const renderer=engine.renderer;
  if(!renderer?.scene)return;
  for(const [role,a] of Object.entries(s.sortie.actors)) {
    let m=v.models.get(role);
    if(!m){
      m=rig(T,renderer.harborArt,role);if(!m)continue;
      renderer.scene.add(m.root);v.models.set(role,m);
    }
    pose(m,a,s.workers[role].field,renderer.camera?.position);
  }
  for(const [role,m] of v.models)if(!s.sortie.actors[role]){m.root.removeFromParent();v.models.delete(role);}
}
