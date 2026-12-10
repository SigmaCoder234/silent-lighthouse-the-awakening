import { ABYSS_PLACES as island } from './awakening-island.js';

const sourceHealth=75, coreHealth=210;
const attacks=[
  {label:'Плита под ногами трескается',delay:2.1,radius:3.3,damage:19},
  {label:'Корни сходятся у светлого разлома',delay:1.75,radius:2.65,damage:16},
  {label:'Сердце втягивает воздух',delay:2.45,radius:4.15,damage:24}
];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const spot=p=>({x:p.x,y:p.y,z:p.z});

export function createHeart(){
  return {phase:1,health:coreHealth,sources:[sourceHealth,sourceHealth,sourceHealth],
    age:0,phaseAge:0,serial:0,next:2.4,hazard:null,waves:0,adds:[],addSerial:0,destroyed:false};
}

export function coreOpen(b){
  return b.phase===3 && !b.destroyed && b.phaseAge%9<5.4;
}

export function spawnHeartAdd(b,kind,position){
  if(b.adds.filter(a=>a.health>0).length>=2)return;
  b.adds=b.adds.filter(a=>a.health>0);
  b.adds.push({id:'summon-'+(++b.addSerial),kind,x:position.x,y:position.y,z:position.z,
    heading:0,health:44,stage:'emerge',stageStarted:b.age,until:b.age+1.6,target:null});
}

export function heartTargets(b){
  if(!b || b.destroyed)return [];
  const targets=b.adds.filter(a=>a.health>0 && a.stage!=='emerge');
  if(b.phase===2)for(let i=0;i<b.sources.length;i++){
    if(b.sources[i]>0)targets.push({id:'source-'+i,...island.sources[i]});
  }
  if(coreOpen(b))targets.push({id:'core',...island.core});
  return targets;
}

export function hitHeart(b,id,force){
  if(!b || b.destroyed || !Number.isFinite(force) || force<=0)return false;
  const add=b.adds.find(a=>a.id===id && a.health>0 && a.stage!=='emerge');
  if(add){
    add.health=Math.max(0,add.health-force);
    const wake=add.kind==='rooted' && ['dormant','awakening'].includes(add.stage);
    add.stage=add.health?(wake?'awakening':'stunned'):'defeated';
    add.stageStarted=b.age;add.until=b.age+(wake?1.42:.65);
    return true;
  }
  const index=['source-0','source-1','source-2'].indexOf(id);
  if(b.phase===2 && index!==-1 && b.sources[index]>0){
    b.sources[index]=Math.max(0,b.sources[index]-force);
    if(b.sources.every(n=>n===0)){
      b.phase=3;b.phaseAge=0;b.next=1.1;b.hazard=null;
    }
    return true;
  }
  if(id!=='core' || !coreOpen(b))return false;
  b.health=Math.max(0,b.health-force);
  if(!b.health){b.destroyed=true;b.hazard=null;b.adds.length=0;}
  return true;
}

export function hearHeartAdds(b,source,radius,attackTime,sight){
  if(!(radius>0) || !source)return;
  for(const a of b.adds){
    if(a.kind!=='blind' || a.health<=0)continue;
    const d=distance(a,source);
    if(d>radius || d>radius*.58 && sight && !sight(a,source))continue;
    a.heard={...spot(source),until:b.age+9,attackUntil:b.age+attackTime};
  }
}

function moveAdd(a,to,dt,ground){
  const d=distance(a,to),step=Math.min(.22,d,dt*(a.kind==='rooted'?1:1.45));
  if(step<.012)return;
  const direct=Math.atan2(to.x-a.x,to.z-a.z);
  const advance=angle=>{
    const x=a.x+Math.sin(angle)*step,z=a.z+Math.cos(angle)*step;
    const y=ground?ground(x,z):a.y;
    if(!Number.isFinite(y) || Math.abs(y-a.y)>.34)return false;
    Object.assign(a,{x,y,z,heading:angle});return true;
  };
  if(advance(direct)){a.skirt=null;return;}
  // Keep the first viable side of the obstruction. The bounded fan follows
  // its face until the direct heading clears a corner, without path searches.
  const side=a.skirt??1;
  for(const turn of [.82,1.56,2.18]){
    if(advance(direct+side*turn)){a.skirt=side;return;}
    if(!a.skirt && advance(direct-side*turn)){a.skirt=-side;return;}
  }
}

function rootedTarget(b,a,player,events){
  if(a.stage==='emerge')a.stage='dormant';
  const dormant=a.stage==='dormant',reach=dormant?4.8:8;
  if(b.age<(a.nextLook??0))return !dormant && a.lastSeen?.until>b.age?a.lastSeen:null;
  a.nextLook=b.age+.14;
  let visible=null,best=reach;
  const consider=person=>{
    const d=distance(a,person);
    if(d<=best && (!events.sight || events.sight(a,person))){visible=person;best=d;}
  };
  consider(player);
  events.visitSquad?.(consider);
  if(visible)a.lastSeen={...spot(visible),until:b.age+5.5};
  if(dormant && visible){
    a.stage='awakening';a.stageStarted=b.age;a.until=b.age+1.42;events.addWake?.(a);
    return null;
  }
  if(dormant)return null;
  if(visible)return visible;
  if(a.lastSeen?.until>b.age && distance(a,a.lastSeen)>.25)return a.lastSeen;
  a.stage='dormant';a.stageStarted=b.age;return null;
}

export function stepAdds(b,dt,player,events){
  for(const a of b.adds){
    if(a.health<=0)continue;
    if(a.stage==='windup'){
      if(b.age<a.until)continue;
      if(a.target && (!events.sight || events.sight(a,a.target)))
        events.impact?.({...a.target,origin:spot(a),radius:1.55,damage:9,serial:a.id});
      a.stage='recover';a.stageStarted=b.age;a.until=b.age+2.6;
      continue;
    }
    if(b.age<a.until)continue;
    const blind=a.kind==='blind';
    const to=blind?(a.heard?.until>b.age?a.heard:null):rootedTarget(b,a,player,events);
    if(!to){
      if(blind)a.stage='listen';
      continue;
    }
    const d=distance(a,to);
    if(d<1.6 && (!blind || to.attackUntil>b.age) && (!events.sight || events.sight(a,to))){
      a.stage='windup';a.stageStarted=b.age;a.until=b.age+1.25;
      a.heading=Math.atan2(to.x-a.x,to.z-a.z);a.target=spot(to);
      events.addWarn?.(a);
      continue;
    }
    a.stage=d>.2?'pursuing':'listen';
    if(d>.2)moveAdd(a,to,dt,events.ground);
  }
}

export function stepHeart(b,dt,player,events={}){
  if(!b || b.destroyed || !(dt>0))return;
  b.age+=dt;b.phaseAge+=dt;
  stepAdds(b,dt,player,events);
  if(b.hazard){
    b.hazard.remaining-=dt;
    if(b.hazard.remaining>0)return;
    const impact=b.hazard;
    events.impact?.(impact);
    b.hazard=null;b.waves++;b.next=b.phase===3?1.85:2.7;
    if(b.phase===1 && b.waves===2){b.phase=2;b.phaseAge=0;}
    if(b.waves===1 || b.waves===4){
      const spawn=island.sources[b.waves===1?0:1];
      spawnHeartAdd(b,b.waves===1?'blind':'rooted',spawn);
    }
    hearHeartAdds(b,impact,13,2.1,events.sight);
    return;
  }
  b.next-=dt;
  if(b.next>0)return;
  const spec=attacks[b.serial%attacks.length];
  b.hazard={...spec,x:player.x,y:player.y,z:player.z,remaining:spec.delay,serial:++b.serial};
  events.warn?.(b.hazard);
}
