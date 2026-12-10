const test = require('node:test');
const assert = require('node:assert/strict');
const { Expedition } = require('./expedition.js');
const { Campaign } = require('./campaign.js');
const { Survival } = require('./survival.js');
const { outpostAction, outpostView, beginOutpostShift } = require('./outpost-operations.js');
const { restoreOutpost } = require('./outpost-catalog.js');

function port() {
  const campaign = new Campaign({day:20,balance:600});
  const cargo = {oil:5,parts:3,wicks:1,boards:3,line:1,medical:2,chart:0};
  const engine = {campaign,expedition:new Expedition(20241115),survival:new Survival(),
    mode:'EXPEDITION',expeditionStarted:true,world:{finished:false,lighthouse:{c:1},beam:{tank:10,storage:5},stats:{}},
    stock:()=>({...cargo}),applyStock:s=>Object.assign(cargo,s)};
  Object.assign(engine.expedition.player,{x:-4.67,y:.9,z:20.1,yaw:Math.PI});
  beginOutpostShift(engine);
  return engine;
}
function send(e,type,id,role,extra={}) {
  return outpostAction(e,{type,id,role,revision:e.campaign.outpost.revision,...extra});
}
function ready(role='guard') {
  const e=port();
  assert.ok(send(e,'hire',role).ok);
  return e;
}
test('one purchased gun moves from locker to employee and back on dismissal, with stale receipts rejected',()=>{
  const e=ready(),state=e.campaign.outpost;
  assert.ok(outpostView(e,'guard').sections.some(s=>s.id==='squad'));
  const before=e.campaign.balance;
  const cmd={type:'squadBuy',id:'carbine',role:'locker',revision:state.revision};
  assert.ok(outpostAction(e,cmd).ok);
  assert.ok(e.campaign.balance<before);
  assert.equal(outpostAction(e,cmd).ok,false);
  assert.ok(send(e,'squadIssue','carbine','guard').ok);
  assert.equal(send(e,'squadIssue','carbine','guard').ok,false);
  assert.equal(state.workers.guard.field.weapon,'carbine');
  assert.equal(state.squadStores.carbine.length,0);
  assert.ok(send(e,'fire','guard').ok);
  assert.equal(state.squadStores.carbine.length,1);
  state.reputation=1;
  assert.ok(send(e,'squadIssue','carbine','player').ok);
  assert.equal(state.squadStores.carbine.length,0);
  assert.deepEqual(state.weapons,['carbine']);
});
test('crew consumes existing medical warehouse stock and purchases fail atomically with full or unaffordable loadouts',()=>{
  const e=ready(),state=e.campaign.outpost,w=state.workers.guard;
  assert.ok(send(e,'squadIssue','medical','guard').ok);
  assert.equal(e.stock().medical,1);
  assert.ok(send(e,'squadBuy','armor','guard').ok);
  const before=JSON.stringify(state);
  assert.equal(send(e,'squadBuy','armor','guard').ok,false);
  assert.equal(JSON.stringify(state),before);
  e.campaign.balance=0;
  assert.equal(send(e,'squadBuy','carbine','guard').ok,false);
  assert.equal(w.field.weapon,null);
  const restored=restoreOutpost(JSON.parse(JSON.stringify(state)));
  assert.equal(restored.workers.guard.field.medical,1);
  assert.equal(restored.workers.guard.field.armor,true);
});
test('old staff migrate to a unique selectable unarmed roster and can deploy without purchases',()=>{
  const saved={version:1,workers:{guard:{task:'watch',paidDay:20},porter:{task:'off',paidDay:19}}};
  const state=restoreOutpost(saved);
  assert.equal(state.workers.guard.field?.selected,true);
  const {deploySquad}=require('./squad-field.js');
  const landing={x:2,y:1,z:4};
  deploySquad(state,landing);
  assert.deepEqual(Object.keys(state.sortie.actors).sort(),['guard','porter']);
  const once=JSON.stringify(state.sortie);
  deploySquad(state,{x:40,y:1,z:10});
  assert.equal(JSON.stringify(state.sortie),once);
});
test('formation follows real terrain, consumes finite ammunition, resumes in place and rescues a casualty',()=>{
  const e=ready(),s=e.campaign.outpost;
  assert.ok(send(e,'hire','porter').ok);
  assert.ok(send(e,'squadBuy','carbine','guard').ok);
  assert.ok(send(e,'squadBuy','ammo','guard').ok);
  assert.ok(send(e,'squadBuy','medical','porter').ok);
  const {deploySquad,stepSquad,damageSquad,commandSquad,recoverSquad}=require('./squad-field.js');
  const landing={x:0,y:1,z:0}, player={x:0,y:1,z:8,yaw:0};
  const ctx={landing,player,ground:(x,z)=>Math.abs(x)>8 || z< -2?null:1,
    targets:[{x:0,y:1,z:11,id:'heart'}],hit:()=>true};
  deploySquad(s,landing);
  const starting=s.workers.guard.field.ammo;
  for(let i=0;i<36;i++) stepSquad(s,.1,ctx);
  assert.ok(s.sortie.actors.guard.z>landing.z+1);
  assert.ok(s.workers.guard.field.ammo<starting);
  const reloaded=restoreOutpost(JSON.parse(JSON.stringify(s)));
  assert.equal(reloaded.sortie.actors.guard.z,s.sortie.actors.guard.z);
  assert.equal(reloaded.workers.guard.field.ammo,s.workers.guard.field.ammo);
  damageSquad(s,s.sortie.actors.guard,.02,150);
  assert.equal(s.workers.guard.field.health,0);
  ctx.targets=[];
  assert.ok(commandSquad(s,'help',ctx).ok);
  for(let i=0;i<100;i++) stepSquad(s,.1,ctx);
  assert.ok(s.workers.guard.field.health>0);
  assert.equal(s.workers.porter.field.medical,0);
  assert.ok(commandSquad(s,'retreat',ctx).ok);
  for(let i=0;i<120;i++) stepSquad(s,.1,ctx);
  assert.deepEqual(recoverSquad(s,landing,landing).rescued.sort(),['guard','porter']);
});

test('earnings, contract and hiring totals are recorded once, and consumed expedition stock survives reloading',()=>{
  const e=port();
  e.campaign.story={stats:{hired:0,earned:0,contracts:0}};
  assert.ok(send(e,'hire','guard').ok);
  assert.equal(e.campaign.story.stats.hired,1);
  e.campaign.outpost.contract={id:'survey-pine',observed:true};
  assert.ok(send(e,'claim').ok);
  assert.equal(send(e,'claim').ok,false);
  assert.deepEqual(e.campaign.story.stats,{hired:1,earned:24,contracts:1});
  e.campaign.outpost.squadConsumption=9;
  assert.equal(restoreOutpost(e.campaign.outpost).squadConsumption,9);
});
test('field actors use the baked crew rigs, show personal equipment and switch to shared distant geometry',async()=>{
  const fs=require('node:fs/promises'),path=require('node:path');
  const T=require('./vendor/three-0.160.0.js');
  const {createHarborArt}=require('./harbor-art.js');
  const {deploySquad}=require('./squad-field.js');
  const hasView=require('node:fs').existsSync(path.join(__dirname,'squad-view.js'));
  assert.ok(hasView,'field formation is visible through the game renderer');
  const {updateSquadView}=require('./squad-view.js');
  const e=ready();assert.ok(send(e,'squadBuy','carbine','guard').ok);
  const bytes=await fs.readFile(path.join(__dirname,'assets/harbor/harbor-kit.bin'));
  const scene=new T.Scene(),camera=new T.PerspectiveCamera();
  const art=createHarborArt(T,scene,{loadKit:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),loadAtlas:async()=>new T.Texture()});
  await art.ready;
  e.renderer={scene,camera,harborArt:art};
  Object.assign(e.expedition.player,{zone:'abyss',x:0,y:1,z:0});
  deploySquad(e.campaign.outpost,e.expedition.player);
  updateSquadView(e,T);
  const visual=scene.getObjectByName('squad/guard');
  assert.ok(visual?.visible);
  assert.ok(visual.getObjectByName('squad/near').visible);
  assert.ok(visual.getObjectByName('squad/carbine').visible);
  camera.position.z=43;
  updateSquadView(e,T);
  const far=visual.getObjectByName('squad/far');
  assert.ok(far.visible);assert.equal(far.geometry,art.meshFor('guard-distance').geometry);
  e.campaign.outpost.sortie.active=false;updateSquadView(e,T);
  assert.equal(scene.getObjectByName('squad/guard'),undefined);
  art.dispose();
});

test('a guard covers an ally caught in a telegraphed attack before engaging a nearer idle target',()=>{
  const e=ready(),s=e.campaign.outpost;
  assert.ok(send(e,'hire','porter').ok);
  assert.ok(send(e,'squadBuy','carbine','guard').ok);
  assert.ok(send(e,'squadBuy','ammo','guard').ok);
  const {deploySquad,stepSquad}=require('./squad-field.js');
  const player={x:0,y:1,z:0},actors=deploySquad(s,player).actors,shots=[];
  Object.assign(actors.guard,{x:0,z:0});Object.assign(actors.porter,{x:6,z:0});
  const targets=[{id:'near',x:1,y:1,z:0,stage:'pursuing'},
    {id:'threat',x:6,y:1,z:1,stage:'windup',target:{x:6,y:1,z:0}}];
  stepSquad(s,.1,{player,ground:()=>1,targets,hit:id=>shots.push(id)});
  assert.deepEqual(shots,['threat']);
});

test('porter shares actual rounds with an empty companion, without creating ammunition on a second tick',()=>{
  const e=ready(),s=e.campaign.outpost;
  assert.ok(send(e,'hire','porter').ok);
  assert.ok(send(e,'squadBuy','ammo','porter').ok);
  assert.ok(send(e,'squadBuy','carbine','guard').ok);
  const {deploySquad,stepSquad}=require('./squad-field.js');
  const p={x:0,y:1,z:0};
  deploySquad(s,p);
  const ctx={player:p,ground:()=>1,targets:[]};
  for(let n=0;n<12;n++)stepSquad(s,.1,ctx);
  assert.ok(s.workers.guard.field.ammo>0);
  assert.equal(s.workers.guard.field.ammo+s.workers.porter.field.ammo,6);
});
test('changing owners preserves gun condition and the original personal carbine reputation gate',()=>{
  const e=ready(),s=e.campaign.outpost;
  assert.equal(send(e,'squadBuy','carbine','player').ok,false);
  assert.ok(send(e,'squadBuy','carbine','guard').ok);
  s.workers.guard.field.condition=49;
  assert.ok(send(e,'squadReturn','carbine','guard').ok);
  assert.equal(send(e,'squadIssue','carbine','player').ok,false);
  s.reputation=1;
  assert.ok(send(e,'squadIssue','carbine','player').ok);
  assert.equal(s.gearCondition.carbine,49);
  assert.ok(send(e,'squadReturn','carbine','player').ok);
  assert.ok(send(e,'squadIssue','carbine','guard').ok);
  assert.equal(s.workers.guard.field.condition,49);
});
test('invalid recipients, exhausted daily batches and remote changes preserve money and storage',()=>{
  const e=ready(),s=e.campaign.outpost;
  for(const name of ['toString','__proto__',null,'outsider'])
    assert.equal(send(e,'squadBuy','armor',name).ok,false);
  for(let i=0;i<8;i++)assert.ok(send(e,'squadBuy','armor','locker').ok);
  let before=e.campaign.balance;
  assert.equal(send(e,'squadBuy','armor','locker').ok,false);
  assert.equal(s.squadStores.armor,8);assert.equal(e.campaign.balance,before);
  e.campaign.day++;beginOutpostShift(e);
  assert.ok(send(e,'squadBuy','armor','locker').ok);
  e.expedition.player.zone='pine';before=e.campaign.balance;
  assert.equal(send(e,'squadIssue','armor','guard').ok,false);
  assert.equal(s.squadStores.armor,9);assert.equal(e.campaign.balance,before);
});
test('orders hold, rally, attack and protect choose different positions and respect line of sight',()=>{
  const e=ready(),s=e.campaign.outpost;
  assert.ok(send(e,'squadBuy','prybar','guard').ok);
  const {deploySquad,stepSquad,commandSquad}=require('./squad-field.js');
  const p={x:0,y:1,z:0,yaw:Math.PI};
  const ctx={player:p,ground:()=>1,targets:[{id:'far',x:0,y:1,z:14},{id:'rear',x:0,y:1,z:-2}],sight:()=>true};
  deploySquad(s,p);
  const a=s.sortie.actors.guard;
  const held=pointOf(a);
  function pointOf(actor){return [actor.x,actor.z];}
  const run=n=>{for(let i=0;i<n;i++)stepSquad(s,.1,ctx);};
  assert.ok(commandSquad(s,'hold',ctx).ok);
  p.z=3;run(12);assert.deepEqual(pointOf(a),held);
  assert.ok(commandSquad(s,'rally',ctx).ok);
  run(35);assert.ok(Math.abs(a.z-9)<.6);
  ctx.sight=()=>false;
  assert.equal(commandSquad(s,'attack',ctx).ok,false);
  ctx.sight=()=>true;
  assert.ok(commandSquad(s,'attack',ctx).ok);
  assert.equal(s.sortie.target,'far');run(34);assert.ok(a.z>12);
  assert.ok(commandSquad(s,'guard',ctx).ok);ctx.targets=[];run(36);
  assert.ok(Math.hypot(a.x-p.x,a.z-p.z)<2);
});
test('player can evacuate an incapacitated employee with empty medical stores, after a checkpoint',()=>{
  const e=ready(),s=e.campaign.outpost;
  const {deploySquad,damageSquad,stepSquad,helpSquad,recoverSquad}=require('./squad-field.js');
  const landing={x:0,y:1,z:0},p={x:10,y:1,z:0};
  deploySquad(s,landing);Object.assign(s.sortie.actors.guard,p);
  damageSquad(s,p,1,100);assert.ok(helpSquad(s,p,()=>false).ok);
  const loaded=restoreOutpost(JSON.parse(JSON.stringify(s)));
  for(let i=0;i<50;i++){p.x=Math.max(0,p.x-.25);stepSquad(loaded,.1,{player:p,ground:()=>1});}
  const result=recoverSquad(loaded,p,landing);
  assert.deepEqual(result.rescued,['guard']);
  assert.deepEqual(result.saved,['guard']);
  assert.deepEqual(recoverSquad(loaded,p,landing),result);
});
test('deployed and missing staff cannot operate, appear, draw duplicate equipment or be dismissed at the base',()=>{
  const e=ready(),s=e.campaign.outpost;
  assert.ok(send(e,'hire','keeper').ok);
  assert.ok(send(e,'squadSelect',undefined,'keeper').ok);
  assert.ok(send(e,'squadBuy','carbine','guard').ok);
  const {deploySquad,recoverSquad}=require('./squad-field.js');
  const gear=require('./squad-equipment.js');
  deploySquad(s,{x:200,y:1,z:200});
  assert.equal(send(e,'assign','guard',undefined,{task:'watch'}).ok,false);
  assert.equal(send(e,'fire','guard').ok,false);
  assert.equal(typeof gear.baseCrew,'function');
  assert.deepEqual(Object.keys(gear.baseCrew(s)),['keeper']);
  const r=recoverSquad(s,{x:0,y:1,z:0},{x:0,y:1,z:0});
  assert.deepEqual(r.missing,['guard']);
  assert.deepEqual(Object.keys(gear.baseCrew(s)),['keeper']);
  const before=s.workers.guard.field.medical;
  assert.equal(send(e,'squadTreat',undefined,'guard').ok,false);
  assert.equal(send(e,'squadBuy','medical','guard').ok,false);
  assert.equal(send(e,'fire','guard').ok,false);
  assert.equal(s.squadStores.carbine.length,0);
  assert.equal(s.workers.guard.field.medical,before);
  const cash=e.campaign.balance;e.campaign.day++;beginOutpostShift(e);
  assert.equal(e.campaign.balance,cash-3);
});
test('heart pulses damage exposed employees while a solid buttress shields a worker in the same radius',()=>{
  const e=ready();assert.ok(send(e,'hire','porter').ok);
  const {deploySquad,damageSquad}=require('./squad-field.js');
  const s=e.campaign.outpost,origin={x:0,y:1,z:0};
  deploySquad(s,origin);s.sortie.actors.guard.x=2;s.sortie.actors.porter.x=-2;
  assert.equal(damageSquad(s,origin,4,30,a=>a.x>0),1);
  assert.equal(s.workers.guard.field.health,70);assert.equal(s.workers.porter.field.health,100);
});
test('a help order treats a walking wounded worker, consuming exactly one available dressing',()=>{
  const e=ready();assert.ok(send(e,'hire','porter').ok);assert.ok(send(e,'squadBuy','medical','porter').ok);
  const {deploySquad,damageSquad,commandSquad,stepSquad}=require('./squad-field.js');
  const s=e.campaign.outpost,player={x:0,y:1,z:0};
  deploySquad(s,player);s.sortie.actors.guard.x=.3;
  assert.equal(damageSquad(s,s.sortie.actors.guard,.02,36),1);
  const ctx={player,ground:()=>1};
  assert.ok(commandSquad(s,'help',ctx).ok);
  for(let n=0;n<10;n++)stepSquad(s,.1,ctx);
  assert.equal(s.workers.guard.field.health,100);assert.equal(s.workers.porter.field.medical,0);
  assert.equal(s.squadConsumption,1);
});
test('a designated first aider keeps their profession, spends a real dressing without a help order and survives reload',()=>{
  const e=ready();assert.ok(send(e,'hire','mechanic').ok);
  assert.ok(send(e,'squadBuy','medical','mechanic').ok);
  assert.ok(send(e,'squadMedic',undefined,'mechanic').ok);
  const s=restoreOutpost(JSON.parse(JSON.stringify(e.campaign.outpost)));
  assert.equal(s.fieldMedic,'mechanic');
  const {deploySquad,damageSquad,stepSquad}=require('./squad-field.js');
  const p={x:0,y:1,z:0};deploySquad(s,p);
  damageSquad(s,s.sortie.actors.guard,.02,36);
  for(let n=0;n<40;n++)stepSquad(s,.1,{player:p,ground:()=>1});
  assert.equal(s.sortie.command,'follow');
  assert.equal(s.workers.guard.field.health,100);
  assert.equal(s.workers.mechanic.field.medical,0);
  assert.equal(s.squadConsumption,1);
});
test('proximity help prompt matches the actual casualty, available supplies and towing state',()=>{
  const e=ready();const s=e.campaign.outpost,api=require('./squad-field.js');
  assert.equal(typeof api.squadHelpPrompt,'function');
  const p={x:0,y:1,z:0};api.deploySquad(s,p);
  assert.equal(api.squadHelpPrompt(s,p), '');
  api.damageSquad(s,s.sortie.actors.guard,1,100);
  assert.equal(api.squadHelpPrompt(s,{...p,x:5}), '');
  assert.match(api.squadHelpPrompt(s,p), /сопроводить/i);
  assert.match(api.squadHelpPrompt(s,p,true), /перевяз/i);
  assert.ok(api.helpSquad(s,p).ok);
  assert.match(api.squadHelpPrompt(s,p), /оставить/i);
});
test('all four workers occupy separate walkable pier positions on the very first landing frame',()=>{
  const e=port(),s=e.campaign.outpost,x=e.expedition;
  for(const role of ['guard','mechanic','keeper','porter'])assert.ok(send(e,'hire',role).ok);
  x.setAwakeningRise(1);
  const d=x.islandById('abyss').dock,ground=(ax,az)=>x.landHeight('abyss',ax,az,.24);
  const {deploySquad}=require('./squad-field.js');
  const actors=Object.values(deploySquad(s,d.foot,{inland:d.ramp.from,ground}).actors);
  for(const a of actors){
    assert.ok(Math.hypot(a.x-d.foot.x,a.z-d.foot.z)>=1.8);
    assert.equal(a.y,ground(a.x,a.z));
    for(const b of actors)if(a!==b)assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>=.9);
  }
});
test('all three live boss phases and a lost crew round-trip through campaign storage with reusable audited departure',()=>{
  const {run,visitCounter,ship,walk,makeStorage}=require('../tools/awakening-balance.cjs');
  const {advanceAwakening,finishStory}=require('./awakening-story.js');
  const {launchFinale,stepFinale,interactFinale,syncFinalIsland}=require('./awakening-finale.js');
  const {damageSquad,commandSquad}=require('./squad-field.js');
  const {stepOutpost}=require('./outpost-work.js');
  const {ABYSS_PLACES:p}=require('./awakening-island.js');
  const disk=makeStorage();
  let c=new Campaign({day:20,balance:600}),g=run(c);
  visitCounter(g,true);
  for(const role of ['guard','porter','mechanic'])assert.ok(send(g,'hire',role).ok);
  for(const [item,role] of [['carbine','guard'],['ammo','guard'],['prybar','porter'],['medical','porter'],
    ['lamp','mechanic'],['carbine','locker'],['ammo','locker']])assert.ok(send(g,'squadBuy',item,role).ok);
  assert.ok(send(g,'squadMedic',null,'porter').ok);
  for(let i=0;i<2;i++)assert.ok(send(g,'buy','parts').ok);
  assert.ok(send(g,'upgrade','stationDynamo').ok);
  assert.ok(send(g,'assign','mechanic',null,{task:'generator'}).ok);
  for(let i=0;i<18;i++)stepOutpost(g,1);
  assert.ok(c.outpost.workers.mechanic.cycles>0);
  visitCounter(g,false);
  advanceAwakening(c,0);advanceAwakening(c,20);syncFinalIsland(g);
  const account=g=>{
    const o=g.campaign.outpost;
    return structuredClone({balance:g.campaign.balance,receipts:o.receipts,hired:g.campaign.story.stats.hired,
      workers:o.workers,fieldMedic:o.fieldMedic,stock:g.stock(),locker:o.squadStores,warehouseSales:o.squadSold,
      weapons:o.weapons,wear:o.gearCondition,cartridges:o.cartridges,signal:g.survival.rounds,
      cycles:o.workers.mechanic.cycles,squadUsage:o.squadConsumption,stats:g.campaign.story.stats});
  };
  assert.ok(c.captureRun(g));assert.ok(c.anchorFinale());const original=account(g);
  let seen=0;
  function reloadAndRetry(label) {
    assert.ok(c.captureRun(g),label);assert.ok(c.save(disk),c.storageNotice);
    const current=account(g),sortie=structuredClone(c.outpost.sortie),encounter=structuredClone(c.story.run);
    const savedPlayer={...g.expedition.player};
    c=Campaign.load(disk);g=run(c);syncFinalIsland(g);
    assert.deepEqual(account(g),current,label+' crew and stores');
    assert.deepEqual(c.outpost.sortie,sortie,label+' actors and conditions');
    assert.deepEqual(c.story.run,encounter,label+' encounter');
    assert.deepEqual(g.expedition.player,savedPlayer,label+' player position');
    const fork=Campaign.load(disk);
    for(let i=0;i<2;i++){
      assert.ok(fork.retryFinale());const restarted=run(fork);
      assert.deepEqual(account(restarted),original,label+' retry accounting');
      assert.equal(fork.outpost.sortie,null);assert.equal(fork.story.run,null);
      assert.equal(restarted.expedition.player.zone,'home');
    }
    seen++;
  }
  assert.ok(launchFinale(g));ship(g,'abyss:pier',true);
  for(const site of [p.camp,p.relay,p.gate]){walk(g,site,1.8);assert.ok(interactFinale(g));}
  const spendSignal=()=>{
    const s=g.survival;
    assert.ok(s.startAttack('signal'));s.time=s.attack.contact;
    s.finishAttack({...g.expedition.player,afloat:false},false,{allowed:true});
    assert.equal(s.rounds,original.signal-1);
  };
  spendSignal();
  function witness(phase){
    assert.equal(c.story.run.boss.phase,phase);
    const a=c.outpost.sortie.actors.guard,f=c.outpost.workers.guard.field;
    if(f.health>0)damageSquad(c.outpost,a,.05,190,actor=>actor.role==='guard');
    assert.equal(f.health,0);
    reloadAndRetry('phase '+phase);
    assert.equal(c.outpost.workers.guard.field.health,0);
    assert.ok(c.outpost.sortie.actors.guard.wasDown);
  }
  witness(1);
  for(let i=0;i<800 && c.story.run.boss.phase===1;i++){
    const h=c.story.run.boss.hazard,actor=g.expedition.player;
    if(h && Math.hypot(actor.x-h.x,actor.z-h.z)<h.radius+.4){
      actor.yaw=actor.x>94?-Math.PI/2:Math.PI/2;
      g.expedition.step(.035,{forward:1,running:true});
    }
    stepFinale(g,.035);
  }
  witness(2);
  for(const [i,site] of p.sources.entries()){
    if(!c.story.run.boss.sources[i])continue;
    walk(g,site,.65);
    if(c.story.run.boss.sources[i])assert.ok(interactFinale(g));
  }
  witness(3);
  walk(g,p.core,2.1);
  for(let i=0;i<600 && c.story.run.status==='arena';i++){stepFinale(g,.045);interactFinale(g);}
  assert.equal(c.story.run.status,'evacuation');
  assert.ok(commandSquad(c.outpost,'hold').ok);
  reloadAndRetry('evacuation');
  const berth=g.expedition.dockById('abyss:pier').foot;
  for(const site of [{x:104,z:127},{x:105,z:102},{x:100,z:82},{x:94,z:70},berth])walk(g,site,.65);
  const returned=ship(g,'home',true);assert.ok(returned.missing.length>0);
  assert.equal(new Set(returned.missing).size,returned.missing.length);
  const ending=finishStory(c,returned,true);
  assert.deepEqual(ending.missing,returned.missing);assert.equal(ending.stats.hired,3);
  reloadAndRetry('losses');
  assert.equal(seen,5);
});

test('the real final island accepts formations of zero, one and four and every deployed actor returns from the arena',t=>{
  const {ABYSS_PLACES}=require('./awakening-island.js');
  const {deploySquad,stepSquad,commandSquad,recoverSquad}=require('./squad-field.js');
  for(const count of [0,1,4]) {
    const e=port(),s=e.campaign.outpost,x=e.expedition;
    for(const role of ['guard','porter','keeper','mechanic'].slice(0,count))assert.ok(send(e,'hire',role).ok);
    x.setAwakeningRise(1);
    const d=x.islandById('abyss').dock;
    const p={...d.foot,yaw:Math.PI};
    const ground=(ax,az)=>x.landHeight('abyss',ax,az,.24);
    const ctx={player:p,ground,targets:[]};
    deploySquad(s,d.foot);
    const start=performance.now();let ticks=0;
    for(const dest of [ABYSS_PLACES.camp,ABYSS_PLACES.relay,ABYSS_PLACES.core]) {
      for(let j=0;j<390;j++){
        const dx=dest.x-p.x,dz=dest.z-p.z,r=Math.hypot(dx,dz);
        if(r>.32){p.x+=dx/r*.28;p.z+=dz/r*.28;p.y=ground(p.x,p.z)??p.y;p.yaw=Math.atan2(-dx,-dz);}
        stepSquad(s,.1,ctx);ticks++;
        if(r<=.32&&Object.values(s.sortie.actors).every(a=>Math.hypot(a.x-p.x,a.z-p.z)<4.5))break;
      }
      for(const a of Object.values(s.sortie.actors))assert.ok(Math.hypot(a.x-p.x,a.z-p.z)<5,a.role+' failed to follow on land');
    }
    if(count)assert.ok(commandSquad(s,'retreat',ctx).ok);
    for(let i=0;i<400;i++){stepSquad(s,.1,ctx);ticks++;}
    t.diagnostic('Native island, '+count+' workers: '+ticks+' AI ticks in '+(performance.now()-start).toFixed(2)+' ms');
    assert.equal(recoverSquad(s,d.foot,d.foot).rescued.length,count);
  }
});
