// Deterministic accelerated balance study. All currency enters through the
// actual counter, the night director or a verified story commission.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {run:makeEngine,cmd,Campaign}=require('./audit-overhaul-progression.cjs');
const {HOME,TIMING}=require('../game/expedition.js');
const {stepOutpost}=require('../game/outpost-work.js');
const {advanceAwakening,claimCommission,finishStory}=require('../game/awakening-story.js');
const {launchFinale,stepFinale,interactFinale,syncFinalIsland,strikeFinale}=require('../game/awakening-finale.js');
const {ABYSS_PLACES}=require('../game/awakening-island.js');
const {commandSquad,damageSquad,helpSquad}=require('../game/squad-field.js');
const mainSource=fs.readFileSync(path.join(__dirname,'../game/game.js'),'utf8');
const configSource=mainSource.slice(mainSource.indexOf('const CONFIG ='),mainSource.indexOf('const DEG ='));
const rocks=require('node:vm').runInNewContext(configSource+';CONFIG.rocks');
function run(campaign){
  const engine=makeEngine(campaign);engine.expedition.rocks=rocks;return engine;
}
const plans=[
  {id:'solo',roles:[],visits:d=>d===1 || d%5===0,personal:true},
  {id:'equipped_pair',roles:['guard','mechanic'],visits:d=>d%5!==0,personal:false},
  {id:'all_hands',roles:['guard','porter','keeper','mechanic'],visits:d=>d%6!==0,personal:false},
  {id:'base_supply',roles:['mechanic','porter'],visits:d=>d%4!==0,personal:true,baseFirst:true},
];
const dockRoute=[[.62,15.08],[-1.24,15.11],[-1.25,18.75],[-1.4,20.1],[-4.67,20.1]];
const round=n=>Math.round(n*100)/100;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function walk(g,target,stop=.24) {
  const e=g.expedition;
  for(let n=0;n<1500 && dist(e.player,target)>stop;n++) {
    e.player.yaw=Math.atan2(e.player.x-target.x,e.player.z-target.z);
    e.step(.05,{forward:1,running:false});stepOutpost(g,.05);
    if(g.campaign.story.run)stepFinale(g,.05);
  }
  assert.ok(dist(e.player,target)<stop+.02,'footpath blocked: '+JSON.stringify(target));
}
function visitCounter(g,enter) {
  const list=enter?dockRoute:[...dockRoute].reverse();
  for(const [x,z] of list)walk(g,{x,z},.145);
  if(enter)g.expedition.player.yaw=Math.PI;
  else walk(g,HOME.foot,.14);
}
function ship(g,id,final=false){
  const e=g.expedition,d=e.dockById(id);
  assert.ok(e.chooseDestination(id));
  assert.equal(e.interact(),'board');
  if(final)stepFinale(g,.02);
  assert.equal(e.cargoAction(),'untie');
  // With a nearly empty tank, reserve it and row the entire leg.
  if(!final && e.availableFuel>1.3)e.toggleEngine();
  for(let n=0;n<4700 && e.nearMooring()?.id!==id;n++) {
    const b=e.boat,aim=e.navigationTarget(d),yaw=Math.atan2(aim.x-b.x,aim.z-b.z);
    const turn=Math.atan2(Math.sin(yaw-b.heading),Math.cos(yaw-b.heading));
    const near=dist(b,d.boat)<5.9,turning=Math.abs(turn)>.38;
    const forward=near||turning?(b.speed>1.1?-1:Number(!turning&&b.speed<.73)):1;
    e.step(.05,{forward,right:Math.abs(turn)>.065?-Math.sign(turn):0,rowEffort:.83});
    stepOutpost(g,.05);if(final)stepFinale(g,.05);
  }
  assert.equal(e.nearMooring()?.id,id,'mooring '+id+' from '+JSON.stringify({x:e.boat.x,z:e.boat.z,heading:e.boat.heading}));
  assert.equal(e.cargoAction(),'moor');assert.equal(e.interact(),'land');
  return final?stepFinale(g,.02):null;
}
function save(g,disk) {
  assert.ok(g.campaign.captureRun(g));assert.ok(g.campaign.save(disk),g.campaign.storageNotice);
}
function makeStorage() {
  const data=new Map();
  return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
}
function daily(plan,g,log) {
  const c=g.campaign,e=g.expedition,day=c.day;
  const act=(type,id,role,extra={})=>{
    const before=c.balance,r=cmd(g,type,id,{role,...extra});
    (r.ok?log.transactions:log.denied).push({type,id,role,...extra,delta:c.balance-before,message:r.message});
    return r.ok;
  };
  function prepare(){
    if(plan.baseFirst && !c.outpost.upgrades.includes('stationDynamo')){
      while(g.stock().parts<2 && act('buy','parts')){}
      if(!act('upgrade','stationDynamo'))return;
    }
    if(plan.baseFirst && !c.outpost.reserveCharge && g.stock().oil>5)act('chargeStation');
    for(const role of plan.roles){
      if(!c.outpost.workers[role] && day>=(plan.hireDay?.[role]??1))act('hire',role);
    }
    if(plan.baseFirst && c.outpost.workers.mechanic && c.outpost.workers.mechanic.task!=='generator')
      act('assign','mechanic',undefined,{task:'generator'});
    const medic=plan.medic??(plan.baseFirst?'porter':null);
    if(medic && c.outpost.workers[medic] && c.outpost.fieldMedic!==medic)act('squadMedic',undefined,medic);
    if(plan.personal && c.outpost.reputation>0&&!c.outpost.weapons.includes('carbine'))act('buy','carbine');
    if(plan.baseFirst && c.outpost.weapons.includes('carbine') && g.survival.cartridges<6)act('buy','cartridges');
    for(const role of plan.roles){
      const field=c.outpost.workers[role]?.field;if(!field)continue;
      const preferred=plan.fieldWeapons?.[role]??(role==='guard'||(role==='mechanic'&&plan.id==='equipped_pair')?'carbine':'prybar');
      if(field.weapon!==preferred)act('squadBuy',preferred,role);
      if(field.weapon==='carbine'&&field.ammo<12)act('squadBuy','ammo',role);
      if(!field.armor)act('squadBuy','armor',role);
      if(medic===role){
        if(field.medical<2){
          if(!g.stock().medical)act('squadBuy','medical','locker');
          if(g.stock().medical)act('squadIssue','medical',role);
        }
      }else if(!field.medical)act('squadBuy','medical',role);
      if(role==='keeper'&&!field.lamp)act('squadBuy','lamp',role);
    }
    if(c.balance<14 && day%3===0 && g.stock().oil>6)act('sell','oil');
  }
  visitCounter(g,true);
  if(day===1)assert.ok(act('advance'));
  prepare();
  if(day<20 && plan.visits(day)){
    assert.ok(act('accept','survey-pine'));
    visitCounter(g,false);
    const fuelBefore=e.availableFuel,stock=g.stock();
    if(stock.oil>5 && e.availableFuel<1.3 && e.serviceBoat('fuel',stock)==='fuel')g.applyStock(stock);
    const departure=e.elapsed;
    ship(g,'pine:pier');
    // The survey contract needs an actual on-foot landing and one observation tick.
    for(let i=0;i<20;i++){e.step(.1,{});stepOutpost(g,.1);}
    assert.ok(c.outpost.contract.observed);
    ship(g,'home');visitCounter(g,true);
    assert.ok(e.morning,'the return has to fit the 360-second daylight window');
    log.trip={elapsed:round(e.elapsed-departure),returnedAt:round(e.elapsed),fuelStart:round(fuelBefore),fuelLeft:round(e.availableFuel)};
    assert.ok(act('claim'));prepare();
  }
  if(day>=16) {
    const result=claimCommission(c,'outfit',e.worldDelta());
    if(result.ok)log.transactions.push({type:'commission',id:'outfit',delta:result.pay});
  }
  visitCounter(g,false);
}
function night(g){
  const e=g.expedition,w=g.world;
  // The keeper spends the remainder of daylight at home. No extra cargo or
  // monetary return is inferred for that idle time.
  while(e.elapsed<TIMING.morning){const dt=Math.min(.5,TIMING.morning-e.elapsed);e.step(dt,{});stepOutpost(g,dt);}
  g.mode='WALK';
  for(let i=0;i<5800&&!w.finished;i++){
    const target=w.ships.ships.find(s=>s.state==='DRIFT'||s.state==='GUIDED');
    w.step(.1,{aim:target,goFloor:4,windDelta:0,reserveOil:0});
    stepOutpost(g,.1);
  }
  assert.ok(w.finished);const out=w.director.outcome;
  assert.ok(g.campaign.settle(out,g.stock(),e.worldDelta()));
  return {reason:out.reason,seconds:round(out.time),rescued:out.rescued,actualPayout:g.campaign.report.reward};
}
function finish(g,disk){
  const c=g.campaign,s=c.outpost;
  assert.equal(advanceAwakening(c,.1),'start');advanceAwakening(c,20);
  syncFinalIsland(g);save(g,disk);assert.ok(c.anchorFinale());
  const before=structuredClone(s.workers),coins=c.balance,usage=s.squadConsumption;
  assert.ok(launchFinale(g));
  ship(g,'abyss:pier',true);
  const member=Object.values(s.sortie?.actors??{}).find(a=>s.workers[a.role].field.medical);
  if(member){
    damageSquad(s,member,.2,75);
    assert.ok(helpSquad(s,member).ok);
    assert.ok(s.squadConsumption>usage,'the failed attempt really spent a dressing');
  }
  g.survival.health=0;assert.equal(stepFinale(g,.05).type,'failed');
  assert.ok(c.retryFinale());assert.equal(c.balance,coins);
  assert.deepEqual(c.outpost.workers,before);assert.equal(c.outpost.squadConsumption,usage);
  g=run(c);syncFinalIsland(g);assert.ok(launchFinale(g));
  ship(g,'abyss:pier',true);
  const r=c.story.run;
  for(const p of [ABYSS_PLACES.camp,ABYSS_PLACES.relay,ABYSS_PLACES.gate]){walk(g,p,1.8);assert.ok(interactFinale(g));}
  assert.equal(r.status,'arena');
  const x=g.expedition;
  for(let i=0;i<800 && r.boss.phase===1;i++){
    const h=r.boss.hazard;
    if(h && dist(x.player,h)<h.radius+.4){x.player.yaw=x.player.x>94?-Math.PI/2:Math.PI/2;x.step(.035,{forward:1,running:true});}
    stepFinale(g,.035);
  }
  let personalShots=0,personalHits=0;
  for(const [i,p] of ABYSS_PLACES.sources.entries()){
    if(r.boss.sources[i]===0)continue;
    if(c.outpost.weapons.includes('carbine') && !personalShots){
      walk(g,p,5);
      const surv=g.survival,actor=x.player,dx=p.x-actor.x,dz=p.z-actor.z;
      const point={...actor,yaw:Math.atan2(-dx,-dz),pitch:Math.atan2(p.y+1.04-actor.y-1.65,Math.hypot(dx,dz))};
      const before=surv.cartridges;
      assert.ok(surv.equip('carbine') && surv.startAttack());
      const dt=surv.attack.contact-surv.time+.001;
      stepFinale(g,dt);surv.time+=dt;
      surv.finishAttack(point,false,{allowed:true,strikeFinale:(from,w)=>{
        const hit=strikeFinale(g,from,w);if(hit)personalHits++;return hit;
      }});
      personalShots=before-surv.cartridges;
      assert.equal(personalShots,1);assert.equal(personalHits,1,'real carbine must hit a live target');
      if(r.boss.sources[i]===0)continue;
    }
    walk(g,p,.65);
    if(r.boss.sources[i]>0)assert.ok(interactFinale(g));
  }
  if(r.status==='arena')walk(g,ABYSS_PLACES.core,2.1);
  for(let n=0;n<600&&r.status==='arena';n++){stepFinale(g,.045);interactFinale(g);}
  assert.equal(r.status,'evacuation');
  const landing=x.dockById('abyss:pier').foot;
  commandSquad(c.outpost,'retreat',{player:x.player});
  for(const p of [{x:104,z:127},{x:105,z:102},{x:100,z:82},{x:94,z:70},landing])walk(g,p,.65);
  for(let i=0;i<180;i++)stepFinale(g,.1);
  const outcome=ship(g,'home',true);assert.equal(outcome.type,'home');
  const result=finishStory(c,outcome,g.world.beam.tank>0);assert.ok(result);
  assert.ok(c.save(disk),c.storageNotice);const loaded=Campaign.load(disk);
  assert.equal(loaded.story.ending.kind,result.kind);
  return {kind:result.kind,participants:result.participants,rescued:outcome.rescued,missing:outcome.missing,
    savedWounded:outcome.saved,gearUsed:c.outpost.squadConsumption,personalShots,personalHits,retryPreservedBalanceAndEquipment:true,endingReloaded:true};
}
function replay(plan){
  const disk=makeStorage(),days=[];
  let c=Campaign.load(disk);assert.equal(c.balance,0);
  for(let day=1;day<=20;day++){
    const opening=c.balance,g=run(c);
    if(c.stores)g.applyStock(c.stores);
    const log={day,opening,wages:opening-c.balance,transactions:[],denied:[]};
    daily(plan,g,log);
    if(day===20){
      const prepared=Object.fromEntries(Object.entries(c.outpost.workers).map(([id,w])=>[id,{...w.field}]));
      const closing=c.balance;log.closing=closing;days.push(log);
      const base={upgrades:[...c.outpost.upgrades],reserveCharge:c.outpost.reserveCharge,mechanicTask:c.outpost.workers.mechanic?.task,
        mechanicCycles:c.outpost.workers.mechanic?.cycles,fieldMedic:c.outpost.fieldMedic,personalCartridges:g.survival.cartridges};
      if(plan.baseFirst){
        assert.ok(base.upgrades.includes('stationDynamo'));assert.equal(base.mechanicTask,'generator');
        assert.equal(base.fieldMedic,'porter');assert.ok(prepared.porter.medical>=2 && base.personalCartridges>=6);
      }
      return {id:plan.id,initialBalance:0,closing,prepared,base,days,finale:finish(g,disk)};
    }
    log.night=night(g);if(c.balance>=30&&!c.owned.includes('oars')){
      const before=c.balance;
      if(c.buy('oars'))log.transactions.push({type:'harborUpgrade',id:'oars',delta:c.balance-before});
    }
    log.closing=c.balance;assert.ok(c.balance>=0);
    log.unpaid=Object.keys(c.outpost.workers).filter(id=>c.outpost.workers[id].paidDay!==day);
    const change=log.transactions.reduce((n,t)=>n+t.delta,0)+log.night.actualPayout-log.wages;
    assert.equal(opening+change,log.closing,'day '+day+' must reconcile all real cash flow');
    days.push(log);assert.ok(c.depart());assert.ok(c.save(disk),c.storageNotice);
    c=Campaign.load(disk);assert.equal(c.day,day+1);
  }
}
function main(){
  const selected=process.argv[2],choices=selected?plans.filter(p=>p.id===selected):plans;
  assert.ok(choices.length,'unknown strategy');
  const runs=choices.map(plan=>{
    const report=replay(plan);console.log(plan.id,report.closing,report.finale);return report;
  });
  if(selected)return;
  const result={method:'Zero-balance new campaigns, live world rock map and hull collisions, neutral fixed weather, physical boat and walking inputs, one optional Pine survey per 360-second morning. No granted money or equipment. Nights use the actual director, 0.1-second steps, aim only and no lighthouse maintenance. A forced failed attempt after landing verifies rollback of supplies, pay and personnel. Each day is loaded through storage, and the final ending is reloaded. Headless economic simulation, without rendering, ordinary coastal monster AI or player difficulty measurements.',runs};
  const folder=path.join(__dirname,'../outputs/awakening');fs.mkdirSync(folder,{recursive:true});
  fs.writeFileSync(path.join(folder,'balance.json'),JSON.stringify(result,null,2)+'\n');
}
if(require.main===module)main();
module.exports={finish,makeStorage,run,visitCounter,ship,walk,daily,night};
