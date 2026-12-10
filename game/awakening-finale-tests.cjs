const test=require('node:test');
const assert=require('node:assert/strict');
const { Expedition }=require('./expedition.js');

test('the boarding count shown before departure agrees with the radio and the saved roll call',async()=>{
  const {finaleObjective,stepFinale}=await import('./awakening-finale.js');
  for(const crew of [[],[5,5.5],[5,5.6],[15,19]]) {
    const e=new Expedition(12);
    e.setAwakeningRise(1);
    const berth=e.dockById('abyss:pier').foot, workers={},actors={};
    for(const [i,distance] of crew.entries()) {
      const role=['guard','porter'][i];
      workers[role]={field:{health:80,selected:true}};
      actors[role]={role,x:berth.x+distance,y:berth.y,z:berth.z};
    }
    const outpost={workers,sortie:{active:true,actors,landing:berth,rescued:[],missing:[]}};
    const run={status:'evacuation'},messages=[];
    const g={campaign:{day:20,story:{run,awakened:true,rise:1},outpost},expedition:e,survival:{health:100,announce:text=>messages.push(text)}};
    e.boat.mooredAt='abyss:pier';e.afloat=true;
    const waiting=crew.filter(n=>n>5.5).length;
    const hint=finaleObjective(g);
    if(crew.length)assert.ok(hint.includes((crew.length-waiting)+'/'+crew.length),hint);
    else assert.match(hint,/возвращайтесь к маяку/i);
    if(waiting)assert.match(hint,/останутся на острове/);
    stepFinale(g,.02);e.boat.mooredAt=null;stepFinale(g,.02);
    assert.equal(run.status,'returning');
    assert.equal(run.evacuation.missing.length,waiting);
    assert.equal(run.evacuation.rescued.length,crew.length-waiting);
    const radio=messages.at(-1);
    if(!crew.length)assert.match(radio,/Лодка отошла от пирса/);
    else if(waiting)assert.ok(radio.includes('Остались на острове — '+waiting),radio);
    else assert.match(radio,/Весь отряд на борту/);
  }
});

test('the risen coast is persistent, charted and reachable through an actual berth',()=>{
  const e=new Expedition(12);
  assert.equal(e.islandById('abyss'),null);
  assert.equal(typeof e.setAwakeningRise,'function','the campaign must register its final island');
  e.setAwakeningRise(.34);
  assert.equal(e.mapData().docks.some(d=>d.id==='abyss:pier'),false);
  assert.equal(e.mooringCandidates().some(d=>d.id==='abyss:pier'),false);
  e.setAwakeningRise(1);
  const i=e.islandById('abyss'), d=i.dock;
  assert.equal(e.mapData().docks.some(b=>b.id===d.id),true);
  assert.equal(e.canSail(d.boat.x,d.boat.z,d.heading+Math.PI),true);
  assert.equal(e.landHeight('abyss',d.foot.x,d.foot.z),.9);
  assert.equal(e.landHeight('abyss',94,121),null,'keeper collides with the basal stalk of the heart');
  assert.ok(e.clearWaterPath(d.approach,d.boat,d.heading+Math.PI));
  e.setAwakeningRise(1);
  assert.equal(e.islands.filter(v=>v.id==='abyss').length,1);
  e.setAwakeningRise(0);
  assert.equal(e.islandById('abyss'),null);
  assert.equal(e.mapData().docks.some(b=>b.id===d.id),false);
});

test('the shield, destructible sources and exposed heart form three distinct phases with avoidable attacks',async()=>{
  const b=await import('./awakening-boss.js').catch(()=>({}));
  assert.equal(typeof b.createHeart,'function','the arena must create a serializable encounter');
  const state=b.createHeart(), point={x:94,y:2.7,z:115}, hits=[], warnings=[];
  const events={warn:h=>warnings.push({...h}),impact:h=>hits.push({...h})};
  assert.equal(b.hitHeart(state,'core',100),false);
  for(let n=0;n<1600 && state.phase===1;n++)b.stepHeart(state,.05,point,events);
  assert.equal(state.phase,2);
  assert.ok(warnings.length>=2 && hits.length>=2);
  assert.ok(hits.every(h=>warnings.some(w=>w.serial===h.serial && w.delay>=1.15)));
  assert.equal(b.hitHeart(state,'core',100),false);
  for(let i=0;i<3;i++) assert.ok(b.hitHeart(state,'source-'+i,100));
  assert.equal(state.phase,3);
  let vulnerable=false, guarded=false;
  for(let n=0;n<600;n++) {
    b.stepHeart(state,.05,point,events);
    if(b.coreOpen(state))vulnerable=true;else guarded=true;
  }
  assert.ok(vulnerable && guarded);
  while(!b.coreOpen(state))b.stepHeart(state,.05,point,events);
  assert.ok(b.hitHeart(state,'core',300));
  assert.equal(state.destroyed,true);
  assert.equal(b.hitHeart(state,'core',300),false);
  assert.deepEqual(JSON.parse(JSON.stringify(state)),state);
});

test('a solo keeper can sail, explore, break the sources by hand, evacuate and return home',async()=>{
  const f=await import('./awakening-finale.js').catch(()=>({}));
  assert.equal(typeof f.launchFinale,'function','the port must be able to launch a final voyage');
  const {ABYSS_PLACES:p}=require('./awakening-island.js');
  const {Survival}=require('./survival.js'), {Campaign}=require('./campaign.js');
  const g={expedition:new Expedition(71),survival:new Survival(),campaign:new Campaign(),mode:'EXPEDITION'};
  const e=g.expedition;
  g.campaign.story={awakened:true,rise:1,run:null,ending:null};
  f.syncFinalIsland(g);
  assert.equal(f.launchFinale(g),true);
  assert.equal(f.launchFinale(g),false);
  const run=g.campaign.story.run;
  function sail(id){
    const d=e.dockById(id);
    for(let n=0;n<10000 && !e.nearMooring();n++){
      const aim=e.navigationTarget(d),yaw=Math.atan2(aim.x-e.boat.x,aim.z-e.boat.z);
      const turn=Math.atan2(Math.sin(yaw-e.boat.heading),Math.cos(yaw-e.boat.heading));
      const near=Math.hypot(e.boat.x-d.boat.x,e.boat.z-d.boat.z)<5.9, turning=Math.abs(turn)>.38;
      const forward=near||turning?(e.boat.speed>1.1?-1:Number(!turning && e.boat.speed<.73)):1;
      e.step(1/60,{forward,right:Math.abs(turn)>.065?-Math.sign(turn):0});
      f.stepFinale(g,1/60);
    }
    assert.equal(e.nearMooring()?.id,id);
  }
  function leave(d){
    assert.equal(e.interact(),'board');
    f.stepFinale(g,.02);
    assert.equal(e.cargoAction(),'untie');
    for(let n=0;n<130;n++){e.step(1/60,{forward:1});f.stepFinale(g,1/60);}
    sail(d);
    assert.equal(e.cargoAction(),'moor');
    assert.equal(e.interact(),'land');
    return f.stepFinale(g,.02);
  }
  function walk(target,stop=.65){
    for(let n=0;n<1500 && Math.hypot(e.player.x-target.x,e.player.z-target.z)>stop;n++){
      e.player.yaw=Math.atan2(e.player.x-target.x,e.player.z-target.z);
      e.step(1/60,{forward:1,running:true});f.stepFinale(g,1/60);
    }
    assert.ok(Math.hypot(e.player.x-target.x,e.player.z-target.z)<stop+.06,'walkable '+JSON.stringify(target));
  }
  leave('abyss:pier');
  assert.equal(run.status,'landing');
  for(const place of [p.camp,p.relay,p.gate]){
    walk(place);
    assert.ok(f.finalePrompt(g));assert.ok(f.interactFinale(g));
  }
  assert.equal(run.status,'arena');
  // Move away from actual marked impact positions after they appear.
  for(let n=0;n<800 && run.boss.phase===1;n++){
    const h=run.boss.hazard;
    if(h && Math.hypot(e.player.x-h.x,e.player.z-h.z)<h.radius+.4){
      e.player.yaw=e.player.x>94?-Math.PI/2:Math.PI/2;
      e.step(.035,{forward:1,running:true});
    }
    f.stepFinale(g,.035);
  }
  for(const source of p.sources){
    walk(source);assert.ok(f.interactFinale(g));
  }
  assert.equal(run.boss.phase,3);
  walk(p.core,2.1);
  for(let n=0;n<600 && run.status==='arena';n++){
    f.stepFinale(g,.045);f.interactFinale(g);
  }
  assert.equal(run.status,'evacuation');
  assert.ok(g.survival.health>0);
  walk({x:104,z:127});
  walk({x:105,z:102});
  walk({x:100,z:82});
  walk({x:94,z:70});
  walk(e.dockById('abyss:pier').foot);
  const outcome=leave('home');
  assert.equal(outcome.type,'home');
  assert.equal(run.status,'returned');
  assert.equal(run.submerged,1,'the island sank during the voyage away from the rescue pier');
  assert.equal(f.stepFinale(g,.1),null);
  g.campaign.story.ending={kind:'good'};
  f.syncFinalIsland(g);
  assert.equal(e.islandById('abyss'),null,'free play must no longer expose the freed host as a berth');
  assert.deepEqual(outcome.missing,[]);
});

test('preparation spreads detached shader and geometry prototypes across multiple frames',async()=>{
  const m=await import('./awakening-island-view.js');
  assert.equal(typeof m.awakeningWarmup,'function','the days before the rise can prepare the art');
  const T=require('./vendor/three-0.160.0.js'),groups=[...m.awakeningWarmup(T)].filter(x=>x?.isObject3D);
  assert.ok(groups.length>=3);
  assert.ok(groups.every(g=>!g.parent && g.children.length<=6));
  assert.ok(groups.some(g=>g.children.some(o=>o.isInstancedMesh)));
  assert.ok(groups.some(g=>g.children.some(o=>o.geometry.hasAttribute('color'))));
});

test('a keeper behind a real broken buttress is shielded from an arena pulse, an exposed keeper is injured',()=>{
  const {stepFinale}=require('./awakening-finale.js'),{createHeart}=require('./awakening-boss.js');
  const {Campaign}=require('./campaign.js'),{Survival}=require('./survival.js');
  const g={campaign:new Campaign(),expedition:new Expedition(71),survival:new Survival()};
  const e=g.expedition;e.setAwakeningRise(1);
  const b=createHeart();b.phase=2;
  Object.assign(g.campaign.story,{awakened:true,rise:1,run:{status:'arena',boss:b}});
  const impact=(x,z)=>{
    Object.assign(e.player,{x,y:2.7,z,zone:'abyss'});
    b.hazard={x,y:2.7,z,delay:1.75,remaining:.001,damage:19,radius:3,serial:3};
    stepFinale(g,.02);
  };
  impact(87.3,110);
  assert.equal(g.survival.health,100);
  impact(98,115);
  assert.equal(g.survival.health,81);
});

test('real add and Heart deaths count once across repeated strikes, reloaded bosses and source interactions',()=>{
  const {Campaign}=require('./campaign.js'),{Survival,WEAPONS}=require('./survival.js');
  const {createHeart,spawnHeartAdd}=require('./awakening-boss.js'),{ABYSS_PLACES:p}=require('./awakening-island.js');
  const f=require('./awakening-finale.js');
  const g={campaign:new Campaign(),expedition:new Expedition(71),survival:new Survival()};
  const e=g.expedition;e.setAwakeningRise(1);
  const b=createHeart();b.phase=2;
  const run={status:'arena',boss:b};
  Object.assign(g.campaign.story,{awakened:true,rise:1,run});
  const pt=e.player;Object.assign(pt,{zone:'abyss',x:94,y:2.7,z:115,yaw:0});
  spawnHeartAdd(b,'blind',{x:94,y:2.7,z:113.5});b.adds[0].stage='pursuing';
  assert.ok(f.strikeFinale(g,pt,WEAPONS.hook));assert.ok(f.strikeFinale(g,pt,WEAPONS.hook));
  assert.equal(g.campaign.story.stats.kills,1);
  assert.equal(f.strikeFinale(g,pt,WEAPONS.hook),false);
  run.boss=structuredClone(run.boss);
  for(const s of p.sources){Object.assign(pt,s);assert.ok(f.interactFinale(g));}
  assert.equal(g.campaign.story.stats.kills,1);
  Object.assign(pt,{x:p.core.x,z:p.core.z+2.1,yaw:0});
  for(let i=0;i<5;i++)assert.ok(f.strikeFinale(g,pt,WEAPONS.hook));
  assert.equal(g.campaign.story.stats.kills,2);
  assert.equal(f.strikeFinale(g,pt,WEAPONS.hook),false);
  assert.equal(g.campaign.story.stats.kills,2);
});

test('a shot lined up with the visible upper lobe hits the open core',()=>{
  const {Campaign}=require('./campaign.js'),{Survival,WEAPONS}=require('./survival.js'),{createHeart}=require('./awakening-boss.js');
  const {ABYSS_PLACES:p}=require('./awakening-island.js'),f=require('./awakening-finale.js');
  const g={campaign:new Campaign(),expedition:new Expedition(71),survival:new Survival()};
  g.expedition.setAwakeningRise(1);
  const b=createHeart();b.phase=3;
  Object.assign(g.campaign.story,{awakened:true,rise:1,run:{status:'arena',boss:b}});
  const player=g.expedition.player,range=7;
  Object.assign(player,{zone:'abyss',x:p.core.x,y:p.core.y,z:p.core.z+range,yaw:0,pitch:Math.atan2(5.25-1.65,range)});
  assert.ok(f.strikeFinale(g,player,WEAPONS.carbine));
  assert.equal(b.health,210-WEAPONS.carbine.damage);
});

test('Blind summons follow a real acoustic point around a buttress and cannot sense a silent keeper',()=>{
  const {Campaign}=require('./campaign.js'),{Survival}=require('./survival.js'),{createHeart,spawnHeartAdd}=require('./awakening-boss.js');
  const f=require('./awakening-finale.js');
  const g={campaign:new Campaign(),expedition:new Expedition(71),survival:new Survival()};
  const e=g.expedition;e.setAwakeningRise(1);
  const b=createHeart();Object.assign(g.campaign.story,{awakened:true,rise:1,run:{status:'ruins',skirmish:b}});
  const p=e.player;Object.assign(p,{zone:'abyss',x:96,y:2.7,z:115});
  spawnHeartAdd(b,'blind',{x:89,y:2.7,z:110.4});const a=b.adds[0];
  const tick=()=>{g.survival.time+=.05;f.stepFinale(g,.05);};
  for(let i=0;i<60;i++)tick();
  assert.equal(a.x,89);assert.equal(a.z,110.4,'silent movement does not create an acoustic target');
  let lateral=0;
  for(let i=0;i<160;i++){
    if(i%18===0)g.survival.noise('carbine',{x:89,y:2.7,z:115.6,zone:'abyss'},1.1,false);
    tick();lateral=Math.max(lateral,Math.abs(a.x-89));
    assert.ok(e.landHeight('abyss',a.x,a.z,.24)!==null);
  }
  assert.ok(lateral>1.1 && a.z>114,'a grounded detour around the solid buttress reaches the noise');
  assert.equal(a.target.x,89);assert.equal(a.target.z,115.6);
});

test('Rooted summons wait to unfold in sight, retain their warning on reload and cannot hit through solid cover',()=>{
  const {Campaign}=require('./campaign.js'),{Survival}=require('./survival.js'),boss=require('./awakening-boss.js');
  const f=require('./awakening-finale.js'),g={campaign:new Campaign(),expedition:new Expedition(71),survival:new Survival()};
  const e=g.expedition;e.setAwakeningRise(1);
  const b=boss.createHeart(),run={status:'ruins',skirmish:b};
  Object.assign(g.campaign.story,{awakened:true,rise:1,run});
  const p=e.player;Object.assign(p,{x:89,y:2.7,z:114.2,zone:'abyss'});
  boss.spawnHeartAdd(b,'rooted',{x:89,y:2.7,z:111.85});
  for(let i=0;i<70;i++)f.stepFinale(g,.05);
  assert.equal(b.adds[0].stage,'dormant','hidden keeper does not wake the Rooted');
  Object.assign(p,{x:90.7,z:110.9});f.stepFinale(g,.1);
  assert.equal(b.adds[0].stage,'awakening');
  assert.ok(g.survival.playEvents().some(e=>e.kind==='rooted'));
  run.skirmish=structuredClone(b);
  f.stepFinale(g,.7);assert.equal(run.skirmish.adds[0].stage,'awakening');
  for(let i=0;i<24;i++)f.stepFinale(g,.05);
  const a=run.skirmish.adds[0];assert.notEqual(a.stage,'dormant');
  Object.assign(a,{x:89,z:112,stage:'windup',until:run.skirmish.age+.02,target:{x:89,y:2.7,z:112.2}});
  Object.assign(p,{x:89,z:113.7});f.stepFinale(g,.06);
  assert.equal(g.survival.health,100,'the buttress intercepts the committed swipe');
});

test('a deployed guard spends a real round and Blind hears the guard instead of the keeper',()=>{
  const {Campaign}=require('./campaign.js'),{Survival}=require('./survival.js'),{createHeart,spawnHeartAdd}=require('./awakening-boss.js');
  const {restoreOutpost}=require('./outpost-catalog.js'),{deploySquad}=require('./squad-field.js'),f=require('./awakening-finale.js');
  const g={campaign:new Campaign(),expedition:new Expedition(71),survival:new Survival()};
  const e=g.expedition;e.setAwakeningRise(1);
  const b=createHeart();Object.assign(g.campaign.story,{awakened:true,rise:1,run:{status:'ruins',skirmish:b}});
  const out=g.campaign.outpost=restoreOutpost({version:1,workers:{guard:{task:'watch',paidDay:20}}});
  const field=out.workers.guard.field;Object.assign(field,{weapon:'carbine',ammo:5,condition:100});
  const p=e.player;Object.assign(p,{x:102,y:2.7,z:111,zone:'abyss'});
  const gun={x:97,y:2.7,z:115};deploySquad(out,gun);
  const guard=out.sortie.actors.guard;Object.assign(guard,gun,{hold:gun});out.sortie.command='hold';
  spawnHeartAdd(b,'blind',{x:94,y:2.7,z:115});
  for(let i=0;i<32 && !b.adds[0].heard;i++){g.survival.time+=.1;f.stepFinale(g,.1);}
  assert.equal(field.ammo,4);assert.equal(g.survival.lastNoise.kind,'carbine');
  assert.deepEqual([b.adds[0].heard.x,b.adds[0].heard.z],[gun.x,gun.z]);
});

test('arena displays the exact footprint of a pending hit and opens the armored petals in the final phase',async()=>{
  const m=await import('./awakening-island-view.js').catch(()=>({}));
  assert.equal(typeof m.buildAwakeningView,'function','the streamed island needs a visible arena');
  const T=require('./vendor/three-0.160.0.js'), {createHeart}=require('./awakening-boss.js');
  const scene=new T.Scene(),view=m.buildAwakeningView(T,scene), b=createHeart();
  const e={elapsed:1,awakeningRun:{status:'arena',boss:b}};
  b.hazard={x:94,y:2.7,z:114,radius:3.3,remaining:1.9,delay:2.1};
  m.updateAwakeningView(view,e,{x:94,z:115});
  assert.equal(view.warning.visible,true);
  assert.equal(view.warning.position.x,94);
  assert.equal(view.warning.scale.x,3.3);
  assert.ok(view.warning.children.some(c=>c.material?.isMeshBasicMaterial));
  assert.equal(view.shells.length,7);
  assert.ok(view.body.scale.y>=1.55,'the silhouette rises above the gate');
  const surfaces=new Set();scene.traverse(o=>{if(o.material?.userData.surfaceFamily)surfaces.add(o.material.userData.surfaceFamily);});
  for(const family of ['cloth','masonry','iron','ledge','flags'])assert.ok(surfaces.has(family),'missing island surface '+family);
  const closed=view.shells[1].rotation.z;
  b.phase=3;b.phaseAge=3;b.hazard=null;b.sources=[0,0,0];e.elapsed+=1;
  m.updateAwakeningView(view,e,{x:94,z:115});
  assert.ok(Math.abs(view.shells[1].rotation.z-closed)>.35);
  assert.equal(view.warning.visible,false);
  assert.ok(view.sources.every(v=>!v.light.visible));
  const geometry=new Set();let draws=0,triangles=0;
  scene.traverse(n=>{if(n.isMesh){draws++;geometry.add(n.geometry);triangles+=(n.geometry.index??n.geometry.attributes.position).count/3*(n.isInstancedMesh?n.count:1);}});
  assert.ok(geometry.size<=21,'shared geometry budget • '+geometry.size);
  assert.ok(draws<=105,'arena drawables • '+draws);
  assert.ok(triangles<65000,'arena triangles • '+triangles);
});

test('protected plates have branching mineral seams, broken sources peel them back and the dying veins extinguish',()=>{
  const T=require('./vendor/three-0.160.0.js'),m=require('./awakening-island-view.js'),{createHeart}=require('./awakening-boss.js');
  const v=m.buildAwakeningView(T,new T.Group()), b=createHeart(), e={elapsed:10,awakeningRun:{status:'arena',boss:b}};
  assert.ok(v.shells.every(p=>p.children.some(m=>m.name==='Минеральные швы' && m.geometry.getAttribute('color').count>150)));
  assert.ok(v.core.getObjectByName('Венозная сеть'));
  b.phase=2;m.updateAwakeningView(v,e,{x:94,z:115});
  assert.ok(v.sources.every(s=>s.tract.visible),'the shield is visibly fed by all three sources');
  const before=v.shells[1].rotation.z;
  b.sources[0]=0;e.elapsed+=1.2;m.updateAwakeningView(v,e,{x:94,z:115});
  assert.deepEqual(v.sources.map(s=>s.tract.visible),[false,true,true]);
  assert.ok(v.shells[1].rotation.z<before-.12);
  b.destroyed=true;e.elapsed+=1;m.updateAwakeningView(v,e,{x:94,z:115});
  e.elapsed+=.6;m.updateAwakeningView(v,e,{x:94,z:115});
  assert.ok(v.fracture.visible && v.fracture.count>=12,'the death sequence breaks the core into visible pieces');
  e.elapsed+=3;m.updateAwakeningView(v,e,{x:94,z:115});
  assert.equal(v.fracture.visible,false);
  assert.ok(v.shells.every(p=>!p.getObjectByName('Минеральные швы').visible));
});
