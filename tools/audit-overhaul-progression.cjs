// Independent campaign replay through the real ledger, combat and storage entry points.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const lib=name=>require('../game/'+name+'.js');
const {Campaign}=lib('campaign'),{Expedition,expeditionNight}=lib('expedition'),{Survival}=lib('survival');
const {TOWER,towerGround,towerStairFlight}=lib('tower-layout');
const {beginOutpostShift,outpostAction,stepOutpost}=lib('outpost-operations');
const {CREW}=lib('outpost-catalog');
const root=path.resolve(__dirname,'..');
const sim=vm.createContext({TOWER,towerGround,towerStairFlight});
const source=fs.readFileSync(path.join(root,'game/game.js'),'utf8').split('class InputManager')[0].replace(/^import .*;\r?\n/gm,'');
vm.runInContext(source+'\nthis.World=World;this.config=CONFIG;',sim);
const disk=new Map(),storage={getItem:id=>disk.get(id)??null,setItem:(id,data)=>disk.set(id,data)};
function run(campaign){
  const seed=campaign.worldDelta.seed,world=new sim.World(seed,expeditionNight(sim.config.night),TOWER);
  world.keeper.enableWalking();
  const expedition=new Expedition(seed),survival=new Survival(TOWER),effects=campaign.effects;
  expedition.reset(effects.cargoSlots,campaign.worldDelta,effects);survival.reset(effects);survival.connectIslands(expedition);
  const engine={campaign,world,survival,expedition,mode:'EXPEDITION',expeditionStarted:true,auxStores:{medical:0,parts:0,line:0,chart:0},
    stock(){return {...this.auxStores,oil:world.beam.storage,wicks:world.lighthouse.wicks,boards:world.lighthouse.boards};},
    applyStock({oil,wicks,boards,...aux}){world.beam.storage=oil;Object.assign(world.lighthouse,{wicks,boards});this.auxStores=aux;}};
  campaign.restoreRun(engine);beginOutpostShift(engine);return engine;
}
function counter(engine){Object.assign(engine.expedition.player,{x:-4.7,y:.9,z:20.25,yaw:Math.PI,zone:'home'});}
function cmd(e,type,id,extra={}){return outpostAction(e,{type,id,revision:e.campaign.outpost.revision,...extra});}
function accept(e,type,id,extra){const r=cmd(e,type,id,extra);assert.ok(r.ok,r.message);}
function ledgerSnapshot(e){
  const {campaign:c,expedition:x,survival:s}=e;
  return {balance:c.balance,contract:c.outpost.contract,workers:c.outpost.workers,clock:c.outpost.clock,weapon:s.weapon,
    charges:s.cartridges,shots:c.outpost.shotsInClip,attackReady:s.attackReady,reloadUntil:s.reloadUntil,reloadDuration:s.reloadDuration,
    condition:c.outpost.gearCondition,rounds:s.rounds,
    oil:e.stock().oil,fuel:x.availableFuel,weather:x.weather,position:x.player,receipts:c.outpost.receipts};
}
function save(e){assert.ok(e.campaign.captureRun(e));assert.ok(e.campaign.save(storage),e.campaign.storageNotice);}

function main(){
  const tag=process.argv[2]??'current';
  if(!/^[a-z0-9-]+$/.test(tag))throw Error('Use an alphanumeric run name');
  const old=JSON.stringify({version:2,day:3,balance:125,phase:'sailing',worldDelta:{seed:20241115}});
  storage.setItem('silent-lighthouse-campaign-v2',old);
  let e=run(Campaign.load(storage));counter(e);
  const legacyDay=e.campaign.day;
  assert.equal(legacyDay,3);assert.equal(e.campaign.balance,125);
  accept(e,'accept','survey-pine');accept(e,'hire','mechanic');accept(e,'assign','mechanic',{task:'fuel'});
  e.expedition.boat.fuel=1;e.expedition.player.zone='pine';
  for(let second=0;second<CREW.mechanic.seconds;second++)stepOutpost(e,1);
  assert.ok(e.campaign.outpost.contract.observed);assert.ok(e.campaign.outpost.workers.mechanic.cycles>0);
  counter(e);accept(e,'claim');assert.equal(cmd(e,'claim').ok,false);
  accept(e,'buy','carbine');accept(e,'buy','cartridges');accept(e,'equip','carbine');accept(e,'accept','medical-cape');
  accept(e,'buy','medical');e.expedition.setWeather({windX:-.4,windZ:.31,rain:.72,strength:.86,label:'Порыв'});
  const s=e.survival,p={x:0,y:.9,z:0,pitch:0,yaw:0,zone:'home',indoor:false,floor:0};
  for(let n=0;n<3;n++){s.time+=2;assert.ok(s.startAttack('carbine'));s.time+=.21;s.finishAttack(p,false,{allowed:true,clear:()=>true});}
  assert.ok(s.reloadUntil>s.time);
  const before=structuredClone(ledgerSnapshot(e));save(e);
  const original=e;
  e=run(Campaign.load(storage));const after=ledgerSnapshot(e);
  const deltas=Object.keys(before).filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]));
  assert.ok([...disk.values()].includes(old));
  assert.equal(e.expedition.carried.kind,'medical');
  assert.ok(e.survival.time<e.survival.attackReady && !e.survival.startAttack('carbine'));
  e.expedition.player.zone='quarantine';stepOutpost(e,1);assert.equal(e.expedition.carried,null);
  assert.ok(e.campaign.outpost.contract.observed);save(e);
  e=run(Campaign.load(storage));assert.ok(e.campaign.outpost.contract.observed);counter(e);
  const initial=e.campaign.balance;accept(e,'claim');const payout=e.campaign.balance-initial;
  assert.equal(cmd(e,'claim').ok,false);save(e);
  e=run(Campaign.load(storage));assert.equal(e.campaign.balance,initial+payout);assert.equal(cmd(e,'claim').ok,false);
  const cost=e.campaign.outpost.receipts.filter(r=>r.day===legacyDay&&r.label.includes('принят')).length;
  const afterPayout=e.campaign.balance;
  const conditionBefore=e.campaign.outpost.gearCondition.carbine;
  assert.equal(conditionBefore,85);
  counter(e);accept(e,'buy','parts');
  const partsBefore=e.stock().parts,coinsBefore=e.campaign.balance;
  accept(e,'service','carbine');
  assert.equal(e.stock().parts,partsBefore-1);assert.equal(e.campaign.balance,coinsBefore);save(e);
  e=run(Campaign.load(storage));counter(e);
  const gearService={conditionBefore,conditionAfterReload:e.campaign.outpost.gearCondition.carbine,
    partsSpent:partsBefore-e.stock().parts,coinsSpent:coinsBefore-e.campaign.balance,
    repeatRefused:!cmd(e,'service','carbine').ok,activeReloadDuration:after.reloadDuration};
  assert.equal(gearService.conditionAfterReload,100);assert.ok(gearService.repeatRefused);
  const report={oldSaveVersion:2,restoredDay:legacyDay,shopReachable:true,initialBalance:125,hireReceipts:cost,
    originalBytesRetained:[...disk.values()].includes(old),payout,workerCycles:after.workers.mechanic.cycles,
    openContractPreserved:after.contract?.id==='medical-cape',cooldownPreserved:after.attackReady===before.attackReady,
    rain:after.weather.rain,checkpointDifferences:deltas.map(key=>({key,before:before[key],after:after[key]})),
    balances:{checkpoint:original.campaign.balance,afterPayout},gearService};
  const out=path.join(root,'outputs/overhaul-v2/review');fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'progression-'+tag+'.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));assert.deepEqual(deltas,[],'checkpoint should preserve all player-visible progression');
}
if(require.main===module)main();
module.exports={run,storage,cmd,accept,counter,save,Campaign,CREW};
