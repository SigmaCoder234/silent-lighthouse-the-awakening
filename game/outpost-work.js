import { HOME, CARGO_SLOTS, STORAGE_LIMITS, STORE_KEYS, VESSEL } from './expedition.js';
import { ISLAND_MISSIONS } from './island-missions.js';
import { CONTRACTS, CREW, GOODS, recordOutpostReceipt, restoreOutpost, watchCost } from './outpost-catalog.js';
import { bindSeaMail } from './sea-event.js';
import {awayFromBase} from './squad-equipment.js';
import { chargeStation, tickStationPower } from './station-power.js';

const ready = text => ({ status:'idle', text });
const blocked = text => ({ status:'blocked', text });
const done = text => ({ status:'working', text, done:true });

export function applyOutpostFittings(engine) {
  const {campaign,expedition,survival} = engine;
  const state=campaign.outpost;
  survival.armory=state;
  expedition.stationPower=state;
  const capacity=CARGO_SLOTS+Number(campaign.installed.includes('hold'))+Number(state.upgrades.includes('deckCradle'));
  expedition.applyBoatEffects({...campaign.effects,cargoSlots:capacity});
}

export function beginOutpostShift(engine) {
  const campaign=engine.campaign;
  if (!campaign.outpost) campaign.outpost=restoreOutpost();
  const state=campaign.outpost;
  bindSeaMail(engine,recordOutpostReceipt);
  applyOutpostFittings(engine);
  if (state.day===campaign.day) return;
  state.day=campaign.day;
  for(const id of Object.keys(GOODS)) state.sold[id]=0;
  for(const id of Object.keys(state.squadSold))state.squadSold[id]=0;
  const crew=Object.entries(state.workers).sort(([,a],[,b])=>Number(b.priority==='high')-Number(a.priority==='high'));
  for (const [id,worker] of crew) {
    if(worker.field?.result==='missing')continue;
    if(worker.paidDay===campaign.day) continue;
    const cost=watchCost(state,id);
    if(campaign.balance<cost) {
      worker.status='unpaid';
      worker.lastResult='Смена приостановлена до оплаты.';
      continue;
    }
    campaign.balance-=cost;
    recordOutpostReceipt(state,campaign.day,-cost,'Жалованье · '+CREW[id].name);
    worker.paidDay=campaign.day;
    worker.status=worker.task==='off' ? 'off' : 'idle';
    worker.nextAt=state.clock+CREW[id].seconds;
    worker.lastResult='Вахта оплачена.';
  }
  state.revision++;
}

function fuelBoat(engine) {
  const {expedition:e}=engine;
  if(e.boat.mooredAt!==HOME.id) return ready('Лодка в море.');
  const stock=engine.stock();
  const amount=Math.min(1,e.tankCapacity-e.availableFuel,stock.oil-5);
  if(amount<=.001) return e.tankCapacity-e.availableFuel<.001 ? ready('Баки заполнены.') : blocked('Осталось только дежурное масло маяка.');
  const main=Math.min(amount,VESSEL.mainTank-e.boat.fuel);
  e.boat.fuel+=main;
  e.boat.reserveFuel+=amount-main;
  stock.oil-=amount;
  engine.applyStock(stock);
  return done('Передано в бак '+amount.toFixed(1)+' л со склада.');
}

function repairBoat(engine) {
  const {boat}=engine.expedition;
  if(boat.mooredAt!==HOME.id) return ready('Лодка в море.');
  if(boat.hull>=100) return ready('Корпус проверен, течей нет.');
  const stock=engine.stock();
  if(stock.parts<1) return blocked('Нужна одна запчасть на складе.');
  stock.parts--; engine.applyStock(stock);
  boat.hull=Math.min(100,boat.hull+VESSEL.repairPerPart);
  return done('Поставлена заплата. Корпус '+Math.round(boat.hull)+'%.');
}

function unload(engine) {
  const e=engine.expedition;
  if(e.boat.mooredAt!==HOME.id) return ready('Ожидает лодку у причала.');
  if(!e.cargo.length) return ready('Трюм разгружен.');
  const stock=engine.stock();
  for(const [index,item] of e.cargo.entries()) {
    const key=STORE_KEYS[item.kind];
    if(!key) continue;
    const amount=Math.min(item.count,STORAGE_LIMITS[key]-(stock[key]??0));
    if(!(amount>0)) continue;
    stock[key]=(stock[key]??0)+amount;
    engine.applyStock(stock);
    e.recordDeposit(item,amount);
    item.count-=amount;
    if(item.count<=1e-8) e.cargo.splice(index,1);
    return done('Груз принят на склад. Осталось мест с грузом: '+e.cargo.length+'.');
  }
  return blocked('Нет свободного места для оставшегося груза.');
}

function tendLamp(engine) {
  const {beam,lighthouse,stats}=engine.world;
  if(lighthouse.wickOpen) return blocked('На лампе работают вручную.');
  if(beam.tank>5) return ready('Уровень масла проверен.');
  const amount=Math.min(2,beam.storage,beam.cfg.tankCapacity-beam.tank);
  if(amount<.01) return blocked('В масляной кладовой пусто.');
  const poured=beam.pour(amount);
  beam.takeFromStorage(poured);
  if(poured>0) stats.refills++;
  return done('Лампа заправлена. Перенесено '+poured.toFixed(1)+' л.');
}

function cleanGlass(engine) {
  const lamp=engine.world.lighthouse;
  if(lamp.c>.8) return ready('Линза чистая.');
  lamp.c=1;
  lamp.glassProgress=0;
  return done('Соль и копоть сняты. Прозрачность линзы 100%.');
}

function fortify(engine) {
  const s=engine.survival;
  if(s.barriers.door.boards>=3) return ready('Дверь полностью укреплена.');
  const stock=engine.stock();
  if(stock.boards<1) return blocked('Требуется доска для входа.');
  if(!s.addBoard('door')) return blocked('Вход недоступен.');
  stock.boards--; engine.applyStock(stock);
  return done('Установлена доска на дверь маяка.');
}

function standWatch(engine) {
  const s=engine.survival;
  const door=s.barrierLayout.door;
  const enemy=s.enemies.find(mob=> !['defeated','gone','emerge','retreat'].includes(mob.stage) &&
    Math.abs(mob.y-door.y)<2 && Math.hypot(mob.x-door.x,mob.z-door.z)<5);
  if(!enemy) return {status:'working',text:'Патрулирует вход. На берегу тихо.'};
  s.damageTarget(enemy,12,2.4);
  s.announce('Дозор: у входа твари! Охранник задержал одну.',4);
  return done('Подан сигнал тревоги. У входа задержана тварь.');
}

const jobs={ repair:repairBoat, fuel:fuelBoat, generator:chargeStation, unload, glass:cleanGlass, lamp:tendLamp, barricade:fortify, watch:standWatch };

function surveyContract(engine) {
  const {expedition:e,campaign}=engine;
  const contract=campaign.outpost.contract;
  if(!contract || contract.observed) return;
  const spec=CONTRACTS[contract.id];
  if(contract.id==='invoice-pine') {
    contract.observed=e.deposited.has(ISLAND_MISSIONS.pine.rewardId);
  } else if(engine.mode==='EXPEDITION' && !e.afloat && e.player.zone===spec.zone) {
    if(contract.id==='medical-cape') {
      const pack=[e.carried,...e.pocket].find(item=>item?.kind==='medical' && item.count>=1);
      if(!pack) return;
      e.recordDeposit(pack,1);
      if(--pack.count<=0) {
        if(e.carried===pack) e.carried=null;
        else e.pocket[e.pocket.indexOf(pack)]=null;
      }
      contract.observed=true;
    } else {
      contract.observed=contract.id==='survey-pine' || e.notes.has('breakwater/fort-watch');
    }
  }
  if(contract.observed) {
    campaign.outpost.revision++;
    engine.survival.announce('Контора · задание выполнено. Вернитесь за оплатой.',4);
  }
}

// Fractional frame time remains transient. The persisted clock and next due dates use whole simulated seconds.
const remainders=new WeakMap();
export function stepOutpost(engine,dt) {
  const state=engine.campaign?.outpost;
  if(!state || !engine.expeditionStarted || engine.world.finished || engine.paused || !(dt>0) || !Number.isFinite(dt)) return;
  const elapsed=(remainders.get(state)??0)+Math.min(dt,1);
  if(elapsed+1e-8<1) { remainders.set(state,elapsed); return; }
  remainders.set(state,Math.max(0,elapsed-1));
  state.clock++;
  tickStationPower(engine);
  for (const [role,worker] of Object.entries(state.workers)) {
    if(awayFromBase(state,role) || worker.field?.health===0)continue;
    if(worker.task==='off' || worker.paidDay!==engine.campaign.day || worker.nextAt>state.clock) continue;
    const result=jobs[worker.task](engine);
    worker.status=result.status;
    worker.lastResult=result.text;
    worker.nextAt=state.clock+CREW[role].seconds;
    if(result.done) {
      worker.cycles++;
      state.revision++;
    }
  }
  surveyContract(engine);
}
