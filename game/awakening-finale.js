import { ABYSS_PLACES as map, HEART_BODY } from './awakening-island.js';
import { coreOpen, createHeart, hearHeartAdds, heartTargets, hitHeart, spawnHeartAdd, stepAdds, stepHeart } from './awakening-boss.js';
import { deploySquad, damageSquad, stepSquad, recoverSquad, helpSquad, squadHelpPrompt, withinBoardingReach } from './squad-field.js';

const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const storyOf=g=>g.campaign?.story;
const arenaRun=g=>storyOf(g)?.run;
const onIsland=e=>!e.afloat && e.player.zone==='abyss';
const consumedNoise=new WeakMap();
const objectives={
  voyage:'Остров Пробуждения · следуйте по курсу к белым огням, привяжите лодку и сойдите на пирс.',
  landing:'Сбор у пирса. Найдите журнал под брезентом заброшенного лагеря.',
  ruins:'Зажгите приёмник у расколотой радиомачты, затем пройдите под каменную арку.',
  evacuation:'Сердце уничтожено. Подберите раненых, соберите отряд у пирса и отвяжите лодку.',
  returning:'Возвращайтесь к маяку. Привяжите лодку у домашнего причала и сойдите на берег.'
};
const landingMessage='Тихая частота. Белые фонари ведут к палатке первой экспедиции.';
function say(g,text,seconds=4,kind='creak',point=g.expedition.player){
  g.survival?.announce?.(text,seconds);
  g.survival?.audioCue?.(kind,point,.6,text);
}

export function syncFinalIsland(g){
  const e=g.expedition,s=storyOf(g);
  if(!e)return;
  const rise=s?.awakened && !s.ending?s.rise*(1-(s.run?.submerged??0)):0;
  e.prepareAwakening=!!(g.campaign?.day>=16 && !s?.ending);
  if(e.awakeningRise!==rise)e.setAwakeningRise(rise);
  e.awakeningRun=s?.run??null;
  e.awakeningOutpost=g.campaign?.outpost??null;
}

export function launchFinale(g){
  const s=storyOf(g),e=g.expedition;
  if(!s?.awakened || s.rise<1 || s.ending || s.run || !e || e.afloat || e.player.zone!=='home')return false;
  syncFinalIsland(g);
  if(!e.chooseDestination('abyss:pier'))return false;
  s.run={status:'voyage',relay:false,boss:null,skirmish:null,embarked:false,evacuation:null};
  e.awakeningRun=s.run;
  say(g,'Частота записана. Курс проложен к северному пирсу Острова Пробуждения.');
  return true;
}

export function finaleObjective(g){
  const r=arenaRun(g);
  if(!r)return '';
  if(r.status==='evacuation'){
    const e=g.expedition, berth=e.dockById('abyss:pier')?.foot;
    if(berth && e.boat.mooredAt==='abyss:pier' && (e.afloat || dist(e.player,berth)<9)){
      const crew=Object.values(g.campaign.outpost.sortie?.actors??{});
      if(!crew.length)return 'Отвяжите лодку и возвращайтесь к маяку.';
      const ready=crew.filter(actor=>withinBoardingReach(actor,berth)).length;
      return 'У сходней '+ready+'/'+crew.length+'. '+(ready===crew.length
        ?'Можно отвязывать лодку.':'После отвязки отставшие останутся на острове. U → 6 — вызвать к сходням.');
    }
  }
  if(r.status==='ruins' && r.relay)return 'Приёмник настроен. Пройдите под каменную арку к Сердцу.';
  if(r.status!=='arena')return objectives[r.status]??'';
  const b=r.boss;
  if(b.hazard)return b.hazard.label+' · выйдите из отмеченного круга!';
  if(b.phase===1)return 'I · Пробуждение. Панцирь закрыт. Следите за землёй и переживите два удара.';
  if(b.phase===2)return 'II · Опоры панциря. Отключите светящиеся узлы · '+b.sources.filter(h=>h===0).length+'/3.';
  return coreOpen(b)?'III · Ядро открыто. Атакуйте или сорвите жилу вблизи · '+b.health+' из 210.':
    'III · Створки сомкнулись. Смените позицию и дождитесь пульса.';
}

const currentEncounter=r=>r?.status==='arena'?r.boss:r?.status==='ruins'?r.skirmish:null;
export function finaleTargets(g){
  return heartTargets(currentEncounter(arenaRun(g)));
}

function usable(g){
  const e=g.expedition,r=arenaRun(g);
  if(!r || !onIsland(e))return null;
  const p=e.player, near=(target,reach=2.7)=>dist(p,target)<=reach;
  if(r.status==='landing' && near(map.camp))return ['camp','E — прочитать полевой журнал'];
  if(r.status==='ruins' && !r.relay && near(map.relay))return ['relay','E — настроить исследовательский приёмник'];
  if(r.status==='ruins' && r.relay && near(map.gate,4.2))return ['gate','E — пройти под свод и разбудить Сердце'];
  if(r.status==='arena'){
    const b=r.boss;
    if(b.phase===2){
      const i=map.sources.findIndex((s,i)=>b.sources[i]>0 && near(s,2.4));
      if(i>=0)return ['source-'+i,'E — сорвать соединение опоры'];
    }
    if(coreOpen(b) && near(map.core,2.85))return ['core','E — потянуть за открытую жилу'];
  }
  return null;
}

export function finalePrompt(g){
  if(!arenaRun(g) || !onIsland(g.expedition))return '';
  const e=g.expedition;
  return usable(g)?.[1]??squadHelpPrompt(g.campaign.outpost,e.player,e.carried?.kind==='medical' && e.carried.count>0);
}

function defeat(g,r){
  if(!r.boss?.destroyed || r.status!=='arena')return;
  r.status='evacuation';
  g.expedition.chooseDestination('home');
  say(g,'Пульс оборвался. Носитель уходит в глубину. Заберите людей и возвращайтесь на маяк.',7,'heartSplit',map.core);
}

function bossHit(g,id,damage){
  const r=arenaRun(g),b=currentEncounter(r);
  const lastPhase=b?.phase;
  if(!hitHeart(b,id,damage))return false;
  if((id==='core' && b.destroyed) || b.adds.some(a=>a.id===id && a.health===0)){
    const stats=storyOf(g).stats;
    if(stats)stats.kills=(stats.kills??0)+1;
  }
  if(b.phase!==lastPhase)say(g,'Все опоры погасли. Створки расходятся — ждите светлого пульса!',5,'heartOpen',map.core);
  defeat(g,r);
  return true;
}

export function strikeFinale(g,point,weapon){
  if(!weapon || !arenaRun(g) || !onIsland(g.expedition))return false;
  const e=g.expedition,targets=finaleTargets(g);
  const yaw=point.yaw,pitch=point.pitch??0,eyeY=point.y+1.65;
  let best=null, nearest=Infinity;
  for(const t of targets){
    const height=t.id==='core'?HEART_BODY.height*(HEART_BODY.coreBase+HEART_BODY.coreCentre):
      t.id.startsWith('source-')?1.37:1.04;
    const dx=t.x-point.x,dz=t.z-point.z,dy=t.y+height-eyeY;
    const d=Math.hypot(dx,dz),radius=t.id==='core'?2.2:t.id.startsWith('source-')?.85:.57;
    const along=-Math.sin(yaw)*dx-Math.cos(yaw)*dz;
    if(d>weapon.range+radius || d>=nearest || along<0)continue;
    if(weapon.ammo){
      const projection=along*Math.cos(pitch)+dy*Math.sin(pitch);
      if(projection<0 || d*d+dy*dy-projection*projection>radius*radius)continue;
    }else if(d>.45 && along/d<.48)continue;
    if(!e.lineOfSight('abyss',{...point,y:eyeY},{...t,y:t.y+height}))continue;
    best=t;nearest=d;
  }
  if(!best || !bossHit(g,best.id,weapon.damage))return false;
  g.survival.hitUntil=g.survival.time+.22;
  g.survival.audioCue?.('impact',best,.55);
  return true;
}

export function interactFinale(g){
  const r=arenaRun(g),e=g.expedition;
  if(!r || !onIsland(e))return false;
  const action=usable(g)?.[0];
  if(!action){
    const help=helpSquad(g.campaign.outpost,e.player,()=>{
      if(e.carried?.kind!=='medical' || !(e.carried.count>0))return false;
      if(--e.carried.count<=0)e.carried=null;
      return true;
    });
    if(help?.ok)say(g,help.message);
    return !!help?.ok;
  }
  if(action==='camp'){
    r.status='ruins';r.skirmish=createHeart();
    spawnHeartAdd(r.skirmish,'blind',{x:map.relay.x+3,y:map.relay.y,z:map.relay.z-3});
    say(g,'«Под нами спит живое существо. В камнях — чужой пульс». На полях нарисована сломанная радиомачта.',6);
  }else if(action==='relay'){
    r.relay=true;
    say(g,'Запись экспедиции: «Это паразит. Три питающие опоры держат панцирь. Выдерните их, когда загорятся».',6,'bell');
  }else if(action==='gate'){
    r.status='arena';r.boss=createHeart();
    r.boss.adds=r.skirmish.adds.filter(a=>a.health>0).map(a=>({...a,stage:'emerge',stageStarted:0,until:1.6,heard:null,lastSeen:null,target:null,skirt:null,nextLook:0}));
    r.boss.addSerial=r.skirmish.addSerial;r.skirmish=null;
    say(g,'Сердце Бездны · Панцирь закрыт. Камень светлеет перед ударом.',5,'heartWake',map.core);
  }else if(action==='core'){
    if(r.boss.age>=(r.boss.nextPull??0)){
      r.boss.nextPull=r.boss.age+1.5;
      bossHit(g,'core',35);
      g.survival?.audioCue?.('impact',map.core,.6);
    }
  }else{
    bossHit(g,action,100);
    g.survival?.audioCue?.('impact',map.sources[Number(action.slice(-1))],.65);
  }
  return true;
}

function fight(g,r,dt){
  const b=currentEncounter(r),e=g.expedition,p=e.player,o=g.campaign.outpost;
  const landing=e.islandById('abyss').dock.foot;
  const ground=(x,z)=>e.landHeight('abyss',x,z,.24);
  const sight=(a,b)=>e.lineOfSight('abyss',{...a,y:a.y+1.05},{...b,y:b.y+1.05});
  const noise=g.survival?.lastNoise;
  if(b && noise && noise!==consumedNoise.get(b)){
    consumedNoise.set(b,noise);
    if(noise.point?.zone==='abyss' && noise.expiresAt>=g.survival.time && (noise.kind!=='step'||noise.level>=.27))
      hearHeartAdds(b,noise.point,noise.radius,noise.expiresAt-g.survival.time,sight);
  }
  const events={
    ground,sight,visitSquad:visit=>{
      if(o?.sortie?.active)for(const role in o.sortie.actors)if(o.workers[role]?.field.health>0)visit(o.sortie.actors[role]);
    },
    warn:h=>say(g,h.label+' · отойдите от кольца!',h.delay,'heartDraw',h),
    addWake:a=>g.survival?.audioCue?.('rooted',a,.70,'Корневой распрямляется со скрипом коры'),
    addWarn:a=>g.survival?.audioCue?.(a.kind,a,.42,'Существо замахнулось'),
    impact:h=>{
      // The pulse travels from the Heart. Fallen masonry breaks its path for
      // the keeper and companions alike. An add's close swipe uses its own reach.
      const exposed=Number.isInteger(h.serial)?a=>e.lineOfSight('abyss',
        {...map.core,y:map.core.y+1.48},{...a,y:a.y+1.05}):
        a=>h.origin && dist(h.origin,a)<=2.24 && sight(h.origin,a);
      damageSquad(o,h,h.radius,h.damage,exposed);
      if(dist(p,h)<=h.radius && (!exposed || exposed(p)) && g.survival){
        g.survival.health=Math.max(0,g.survival.health-h.damage);
        g.survival.audioCue?.('hurt',p,.8);
      }
      g.survival?.audioCue?.(Number.isInteger(h.serial)?'heartPulse':'impact',h,.7);
    }
  };
  if(b && (r.status==='arena'?dist(p,map.core)<24:dist(p,landing)>8)){
    if(r.status==='arena'){
      const previous=b.phase,wasOpen=coreOpen(b);stepHeart(b,dt,p,events);
      if(b.phase!==previous)say(g,'Опоры зажглись. Сломайте три узла вокруг Сердца.',4,'heartFeed',map.core);
      else if(!wasOpen && coreOpen(b))g.survival?.audioCue?.('heartOpen',map.core,.58);
    }else{b.age+=dt;stepAdds(b,dt,p,events);}
  }
  stepSquad(o,dt,{player:p,landing,ground,targets:heartTargets(b),hazards:b?.hazard?[b.hazard]:[],
    hit:(id,amount,role)=>{
      const a=o.sortie.actors[role];
      if(a)g.survival?.noise?.(a.flash>0?'carbine':'swing',{x:a.x,y:a.y,z:a.z,zone:'abyss'},a.flash>0?1.12:.45,!e.morning);
      return bossHit(g,id,amount);
    },sight,
    assist:(role,a)=>{
      if(role!=='mechanic' || b?.phase!==2 || b.destroyed)return false;
      const i=map.sources.findIndex((s,i)=>b.sources[i]>0 && dist(a,s)<2.2);
      return i!==-1 && bossHit(g,'source-'+i,25);
    }});
}

export function stepFinale(g,dt){
  syncFinalIsland(g);
  const r=arenaRun(g),e=g.expedition;
  if(!r || ['returned','failed'].includes(r.status) || !(dt>0))return null;
  if(g.survival && g.survival.health<=0){
    r.status='failed';return {type:'failed'};
  }
  if(r.status==='voyage' && onIsland(e)){
    r.status='landing';
    const berth=e.islandById('abyss').dock;
    deploySquad(g.campaign.outpost,berth.foot,{inland:berth.ramp.from,ground:(x,z)=>e.landHeight('abyss',x,z,.24)});
    say(g,landingMessage,5,'bell');
  }
  if(onIsland(e) && r.status!=='returning')fight(g,r,dt);
  if(r.status==='evacuation'){
    if(e.afloat && e.boat.mooredAt==='abyss:pier')r.embarked=true;
    else if(!e.afloat)r.embarked=false;
    if(r.embarked && e.afloat && !e.boat.mooredAt){
      const berth=e.islandById('abyss').dock.foot;
      r.evacuation=recoverSquad(g.campaign.outpost,e.player,berth);
      r.status='returning';e.chooseDestination('home');
      const {rescued,missing}=r.evacuation;
      const rollCall=missing.length?'На борту — '+rescued.length+'. Остались на острове — '+missing.length+'.':
        rescued.length?'Весь отряд на борту.':'Лодка отошла от пирса.';
      say(g,rollCall+' Держите курс на огонь маяка.',5,'bell',e.boat);
    }
  }else if(r.status==='returning'){
    const pier=e.islandById('abyss')?.dock;
    if(pier && e.afloat && dist(e.boat,pier.boat)>12){
      r.submerged=Math.min(1,(r.submerged??0)+dt/13);
      syncFinalIsland(g);
    }
    if(!e.afloat && e.player.zone==='home' && e.boat.mooredAt==='home'){
      r.submerged=1;syncFinalIsland(g);
      r.status='returned';return {type:'home',...r.evacuation};
    }
  }
  return null;
}
