// The roster owns all health and supplies. A sortie only adds spatial and
// command state to the existing employees; a checkpoint cannot clone an item.
export const ORDERS={
  follow:'Следовать за мной',hold:'Удерживать позицию',attack:'Атаковать цель',
  guard:'Защищать игрока',rally:'Собраться в точке',retreat:'К сходням',help:'Помочь раненому',
};
const roles=['guard','mechanic','keeper','porter'];
const layouts=[[-1.3,1.3],[1.3,1.3],[-1.8,2.7],[1.8,2.7]];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z);
const point=p=>({x:p.x,y:p.y,z:p.z});
const limit=(n,max,fallback=0)=>Number.isFinite(n)?Math.max(0,Math.min(max,n)):fallback;
const live=new WeakMap();
export function squadContext(state){return live.get(state)?.ctx;}

function actorAt(p,role,index) {
  return {...point(p),role,index,yaw:0,walking:false,cooldown:0,magazine:3,flash:0,pace:0,drag:null,hold:null,wasDown:false};
}
export function restoreSortie(saved,workers) {
  if(!saved || !valid(saved.landing))return null;
  const actors={};
  for(const role of roles) {
    const a=saved.actors?.[role];
    if(!workers[role]||!valid(a))continue;
    actors[role]={...actorAt(a,role,Object.keys(actors).length),yaw:Number.isFinite(a.yaw)?a.yaw:0,
      cooldown:limit(a.cooldown,30),magazine:Math.floor(limit(a.magazine,3,3)),pace:limit(a.pace,10000),
      flash:limit(a.flash,.16),walking:a.walking===true && workers[role].field.health>0,
      drag:roles.includes(a.drag)?a.drag:a.drag==='player'?'player':null,hold:valid(a.hold)?point(a.hold):null,
      wasDown:a.wasDown===true || (a.wasDown==null && saved.active===true && workers[role].field.health===0)};
  }
  const list=k=>Array.isArray(saved[k])?roles.filter(r=>saved[k].includes(r)):[];
  return {active:saved.active===true,landing:point(saved.landing),actors,
    command:Object.hasOwn(ORDERS,saved.command)?saved.command:'follow',point:valid(saved.point)?point(saved.point):null,
    target:typeof saved.target==='string'?saved.target:null,rescued:list('rescued'),missing:list('missing')};
}
function landingSlot(landing,site,index,actors) {
  const forward=site?.inland?Math.atan2(site.inland.x-landing.x,site.inland.z-landing.z):0;
  const dx=Math.sin(forward),dz=Math.cos(forward),side=index%2?.62:-.62;
  const rank=Math.floor(index/2),ground=site?.ground;
  for(const ahead of [2.4+rank*1.65,4.2+rank*1.65,6.1+rank*1.65,8.2+rank*1.65]) {
    for(const offset of [side,-side,0]) {
      const x=landing.x+dx*ahead+dz*offset,z=landing.z+dz*ahead-dx*offset;
      const y=ground?ground(x,z):landing.y;
      if(Number.isFinite(y) && Object.values(actors).every(a=>distance(a,{x,z})>.95))return {x,y,z};
    }
  }
  return point(landing);
}
export function deploySquad(state,landing,site) {
  if(!state||!valid(landing))return null;
  if(state.sortie?.active)return state.sortie;
  const actors={};
  for(const role of roles) {
    const field=state.workers[role]?.field;
    if(!field?.selected || !field.health || field.result==='missing')continue;
    field.result=null;
    const index=Object.keys(actors).length;
    actors[role]=actorAt(landingSlot(landing,site,index,actors),role,index);
  }
  state.sortie={active:true,landing:point(landing),actors,command:'follow',point:null,target:null,rescued:[],missing:[]};
  live.delete(state);
  return state.sortie;
}
const nearest=(from,objects)=>objects.reduce((best,p)=>!best||distance(from,p)<distance(from,best)?p:best,null);
function aimed(player,targets) {
  const x=-Math.sin(player.yaw||0),z=-Math.cos(player.yaw||0);
  const visible=targets.filter(t=>{
    const d=Math.max(.001,distance(player,t));return ((t.x-player.x)*x+(t.z-player.z)*z)/d>.52;
  });
  return nearest(player,visible);
}
export function commandSquad(state,order,ctx=squadContext(state)) {
  const s=state?.sortie;
  if(!s?.active || !Object.keys(s.actors).length || !Object.hasOwn(ORDERS,order))return {ok:false,message:'Отряд недоступен'};
  if(order==='attack') {
    const target=ctx?.target??(ctx?.player && aimed(ctx.player,(ctx.targets??[]).filter(t=>!ctx.sight||ctx.sight(ctx.player,t))));
    if(!target)return {ok:false,message:'Наведите взгляд на видимую цель'};
    s.target=target.id;
  }
  if(order==='rally') {
    const p=ctx?.player;
    if(!p)return {ok:false,message:'Место сбора недоступно'};
    let dest=ctx.rally;
    if(!dest)for(let meters=6;meters>=1;meters--) {
      const x=p.x-Math.sin(p.yaw||0)*meters,z=p.z-Math.cos(p.yaw||0)*meters,y=ctx.ground?.(x,z);
      if(Number.isFinite(y)) {dest={x,y,z};break;}
    }
    if(!valid(dest))return {ok:false,message:'Выберите проходимую площадку'};
    s.point=point(dest);
  }
  if(order==='hold')for(const a of Object.values(s.actors))a.hold=point(a);
  s.command=order;
  return {ok:true,message:ORDERS[order]};
}
function formation(p,a,close=1) {
  const [offset,back]=layouts[a.index%4],c=Math.cos(p.yaw||0),s=Math.sin(p.yaw||0);
  return {x:p.x+(offset*c+back*s)*close,y:p.y,z:p.z+(-offset*s+back*c)*close};
}
function plot(ctx,a,dest,travel) {
  const d=distance(a,dest);
  if(d<.12)return false;
  const dx=(dest.x-a.x)/d,dz=(dest.z-a.z)/d,step=Math.min(travel,d);
  for(const [x,z] of [[a.x+dx*step,a.z+dz*step],[a.x+dx*step,a.z],[a.x,a.z+dz*step]]) {
    if(Math.hypot(x-a.x,z-a.z)<step*.25)continue;
    const y=ctx.ground(x,z);
    if(!Number.isFinite(y)||Math.abs(y-a.y)>.62)continue;
    a.yaw=Math.atan2(x-a.x,z-a.z);a.x=x;a.y=y;a.z=z;return true;
  }
  return false;
}
// One reverse search from a destination feeds the whole formation. It runs
// only on a blocked step, and shares a fixed expansion budget per squad tick.
function detour(run,ctx,a,dest,travel) {
  const unit=1.1,key=(x,z)=>x+','+z;
  const tx=Math.round(dest.x/unit),tz=Math.round(dest.z/unit),goal=key(tx,tz);
  let flow=run.paths.get(goal);
  if(!flow) {
    if(run.paths.size>=6)run.paths.delete(run.paths.keys().next().value);
    const initial={x:tx,z:tz,y:ctx.ground(tx*unit,tz*unit)};
    if(!Number.isFinite(initial.y))return;
    flow={queue:[initial],head:0,seen:new Map([[goal,null]])};run.paths.set(goal,flow);
  }
  const ax=Math.round(a.x/unit),az=Math.round(a.z/unit),here=key(ax,az);
  while(!flow.seen.has(here)&&flow.head<flow.queue.length&&run.budget>0&&flow.seen.size<1250) {
    const p=flow.queue[flow.head++];run.budget--;
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const x=p.x+dx,z=p.z+dz,k=key(x,z);
      if(flow.seen.has(k)||Math.abs(x-tx)>29||Math.abs(z-tz)>29)continue;
      const y=ctx.ground(x*unit,z*unit);
      if(!Number.isFinite(y)||Math.abs(y-p.y)>.56)continue;
      const mid=ctx.ground((x+p.x)*unit*.5,(z+p.z)*unit*.5);
      if(!Number.isFinite(mid)||Math.abs(mid-y)>.56)continue;
      flow.seen.set(k,p);flow.queue.push({x,y,z});
    }
  }
  const via=flow.seen.get(here);
  if(via)return plot(ctx,a,{x:via.x*unit,y:via.y,z:via.z*unit},travel);
  if(here===goal)return plot(ctx,a,dest,travel);
  // The actor can stand just outside a wall whose grid centre is solid.
  for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const x=(ax+dx)*unit,z=(az+dz)*unit,y=ctx.ground(x,z);
    if(flow.seen.has(key(ax+dx,az+dz)) && Number.isFinite(y) && plot(ctx,a,{x,y,z},travel))return true;
  }
  return false;
}
function steer(run,ctx,a,dest,travel) {
  if(!dest || distance(a,dest)<.26)return false;
  let route=run.routes.get(a.role);
  if(route && (distance(dest,route.final)>4 || distance(a,route.via)<.85)) {
    run.routes.delete(a.role);route=null;
  }
  if(route)return Boolean(detour(run,ctx,a,route.via,travel));
  if(plot(ctx,a,dest,travel))return true;
  // Short shared detours keep searches local even when retreating 70 m.
  const length=distance(a,dest),factor=Math.min(1,8.8/length);
  const via={x:a.x+(dest.x-a.x)*factor,y:dest.y,z:a.z+(dest.z-a.z)*factor};
  if(!Number.isFinite(ctx.ground(via.x,via.z)))return Boolean(detour(run,ctx,a,dest,travel));
  run.routes.set(a.role,{via,final:point(dest)});
  return Boolean(detour(run,ctx,a,via,travel));
}
function firstAid(state,patient,medical) {
  if(!medical || medical.medical<1)return false;
  medical.medical--;state.squadConsumption=(state.squadConsumption||0)+1;
  patient.health=Math.min(100,patient.health+42);
  return true;
}
function nearbyPatient(state,player) {
  if(!state?.sortie?.active||!valid(player))return null;
  const candidates=Object.values(state.sortie.actors).filter(a=>distance(player,a)<2.6&&state.workers[a.role].field.health<70);
  return nearest(player,candidates);
}
export function squadHelpPrompt(state,player,carryingMedical=false) {
  const a=nearbyPatient(state,player);
  if(!a)return '';
  const field=state.workers[a.role].field;
  if(field.medical>0 || carryingMedical)return 'E — перевязать раненого';
  if(field.health>0)return '';
  return a.drag==='player'?'E — оставить раненого на месте':'E — сопроводить раненого к сходням';
}
export function helpSquad(state,player,useDressing) {
  const a=nearbyPatient(state,player);
  if(!a)return {ok:false,message:'Нет раненого рядом'};
  const f=state.workers[a.role].field;
  let treated=firstAid(state,f,f);
  if(!treated && useDressing?.()) {
    f.health=Math.min(100,f.health+42);state.squadConsumption=(state.squadConsumption||0)+1;treated=true;
  }
  if(treated){
    a.drag=null;return {ok:true,message:'Перевязка наложена'};
  }
  if(f.health>0)return {ok:false,message:'Для перевязки нужна аптечка'};
  a.drag=a.drag==='player'?null:'player';
  return {ok:true,message:a.drag?'Поддерживайте раненого до сходней':'Раненый оставлен на месте'};
}
function rescue(state,a,ctx,run,dt,reach=Infinity) {
  const s=state.sortie,team=Object.values(s.actors);
  const helper=state.workers[a.role].field;
  const nearby=team.filter(b=>b!==a&&!b.drag&&distance(a,b)<=reach);
  const fallen=nearest(a,nearby.filter(b=>state.workers[b.role].field.health===0)) ??
    nearest(a,nearby.filter(b=>{
      const field=state.workers[b.role].field;
      return field.health<70 && (helper.medical>0 || field.medical>0);
    }));
  if(!fallen)return false;
  if(distance(a,fallen)>1.5)a.walking=steer(run,ctx,a,fallen,3.8*dt);
  else {
    const field=state.workers[fallen.role].field;
    if(!firstAid(state,field,helper)&&!firstAid(state,field,field)&&field.health===0)fallen.drag=a.role;
  }
  return true;
}
function chooseTarget(s,a,ctx) {
  let targets=(ctx.targets??[]).filter(t=>valid(t)&&(!ctx.sight||ctx.sight(a,t)));
  if(s.command==='attack') {
    const selected=targets.find(t=>t.id===s.target);
    if(selected)return selected;
  }
  if(a.role==='guard'){
    const threat=targets.find(t=>t.stage==='windup' && valid(t.target) &&
      (distance(ctx.player,t.target)<=1.55 || Object.values(s.actors).some(ally=>distance(ally,t.target)<=1.55)));
    if(threat)return threat;
  }
  return nearest(s.command==='guard'?ctx.player:a,targets);
}
function evade(a,hazard) {
  let dx=a.x-hazard.x,dz=a.z-hazard.z;
  if(Math.abs(dx)+Math.abs(dz)<.1)dx=a.index%2?1:-1;
  const d=Math.hypot(dx,dz),r=hazard.radius+1.45;
  return {x:hazard.x+dx/d*r,y:a.y,z:hazard.z+dz/d*r};
}
function tick(state,dt,ctx,run) {
  const s=state.sortie,team=Object.values(s.actors);
  run.budget=40;
  const light=team.reduce((reach,a)=>Math.max(reach,state.workers[a.role].field.lamp && state.workers[a.role].field.health>0?(a.role==='keeper'?7:3):0),0);
  for(const a of team) {
    const role=a.role,f=state.workers[role].field;
    a.walking=false;a.cooldown=Math.max(0,a.cooldown-dt);a.flash=Math.max(0,a.flash-dt);
    if(f.health===0) {
      const carrier=a.drag==='player'?ctx.player:s.actors[a.drag];
      if(carrier && (a.drag==='player'||state.workers[a.drag].field.health>0)){
        if(distance(a,carrier)>1.05)steer(run,ctx,a,carrier,4.35*dt);
      }else a.drag=null;
      continue;
    }
    const danger=(ctx.hazards??[]).find(h=>distance(a,h)<h.radius+.45);
    const carrying=team.some(b=>b.drag===role);
    if(!carrying && !danger) {
      if(s.command==='help' && rescue(state,a,ctx,run,dt))continue;
      if(state.fieldMedic===role && s.command!=='retreat' && rescue(state,a,ctx,run,dt,8))continue;
    }
    if(!danger && !carrying && f.health<50 && firstAid(state,f,f))a.cooldown=Math.max(a.cooldown,.8);
    const target=chooseTarget(s,a,ctx),ranged=f.weapon==='carbine'&&f.ammo>0;
    let dest=formation(ctx.player,a,s.command==='guard'?.68:1);
    if(ctx.ground(dest.x,dest.z)==null)dest=ctx.player;
    if(s.command==='hold')dest=a.hold;
    if(s.command==='rally')dest=s.point;
    if(s.command==='retreat'||carrying)dest=s.landing;
    if(target&&f.weapon && !['hold','rally','retreat'].includes(s.command) && !carrying &&
      (s.command==='attack'||(!ranged&&distance(a,target)<4))) {
      if(distance(a,target)>(ranged?11:1.55))dest=target;else dest=null;
    }
    if(danger)dest=evade(a,danger);
    a.walking=steer(run,ctx,a,dest,(carrying?2.45:f.health<35?2.8:4.15)*dt);
    if(a.walking)a.pace=(a.pace+dt*6.4)%10000;
    if(role==='porter' && !danger && !carrying && f.ammo && a.cooldown<=0) {
      const empty=team.find(b=>b!==a && distance(a,b)<3.15 && state.workers[b.role].field.health>0 &&
        state.workers[b.role].field.weapon==='carbine' && state.workers[b.role].field.ammo===0);
      if(empty) {
        const rounds=Math.min(6,f.ammo);f.ammo-=rounds;
        state.workers[empty.role].field.ammo+=rounds;a.cooldown=1;
      }
    }
    if(!danger && !carrying && role==='mechanic'&&a.cooldown<=0&&ctx.assist?.(role,a))a.cooldown=2.4;
    if(!target||!f.weapon||a.cooldown>0||danger||carrying||s.command==='retreat'||
      distance(a,target)>(ranged?17+light:1.95))continue;
    const rangedHit=ranged&&f.weapon==='carbine';
    const damage=rangedHit?(role==='guard'?20:14):(f.weapon==='prybar'?14:6);
    if(rangedHit){f.ammo--;a.magazine--;a.flash=.16;state.squadConsumption=(state.squadConsumption||0)+1;}
    f.condition=Math.max(0,f.condition-(rangedHit?2:1));
    a.yaw=Math.atan2(target.x-a.x,target.z-a.z);
    ctx.hit?.(target.id,damage,role);
    a.cooldown=(role==='guard'?.82:1.18)*(1+(100-f.condition)*.002);
    if(rangedHit && a.magazine<=0){a.cooldown+=role==='guard'?1.25:1.9;a.magazine=3;}
  }
}
export function stepSquad(state,dt,ctx) {
  if(!state?.sortie?.active||!(dt>0)||!Number.isFinite(dt)||!valid(ctx?.player)||typeof ctx.ground!=='function')return;
  let run=live.get(state);
  if(!run){run={remaining:0,paths:new Map(),routes:new Map()};live.set(state,run);}
  run.ctx=ctx;run.remaining+=Math.min(.5,dt);
  while(run.remaining+.000001>=.1){tick(state,.1,ctx,run);run.remaining-=.1;}
}
export function damageSquad(state,center,radius,damage,exposed) {
  if(!state?.sortie?.active||!Number.isFinite(damage)||damage<=0||!center)return 0;
  let affected=0;
  for(const a of Object.values(state.sortie.actors)) {
    const f=state.workers[a.role].field;
    if(f.health>0 && distance(a,center)<=radius && (!exposed || exposed(a))) {
      f.health=Math.max(0,f.health-Math.ceil(damage*(f.armor?.6:1)));affected++;
      if(!f.health){a.walking=false;a.wasDown=true;}
    }
  }
  return affected;
}
export const withinBoardingReach=(actor,berth)=>distance(actor,berth)<=5.5;

export function recoverSquad(state,player,landing=state?.sortie?.landing) {
  const s=state?.sortie;
  if(!s)return {rescued:[],missing:[],saved:[]};
  if(s.active && valid(landing)) {
    for(const a of Object.values(s.actors)) {
      const f=state.workers[a.role].field;
      const safe=withinBoardingReach(a,landing);
      f.result=safe?'rescued':'missing';
      if(safe)f.health=Math.max(25,f.health);
      else {f.health=0;f.selected=false;}
      (safe?s.rescued:s.missing).push(a.role);
    }
    s.active=false;live.delete(state);
  }
  return {rescued:[...s.rescued],missing:[...s.missing],saved:s.rescued.filter(role=>s.actors[role]?.wasDown)};
}
export function recallSquad(state) {
  if(!state?.sortie?.active)return;
  for(const a of Object.values(state.sortie.actors)) {
    const f=state.workers[a.role].field;f.health=Math.max(25,f.health);f.result=null;
  }
  state.sortie=null;live.delete(state);
}
