// Weapons in the locker are individual items. The number in each slot is its
// remaining condition, so handing a worn weapon to another person never repairs it.
export const SUPPLY = {
  prybar:{label:'Монтировка',price:12,pack:1,limit:8,description:'Для ближнего боя. Боеприпасы не требуются.'},
  carbine:{label:'Палубный карабин',price:32,pack:1,limit:8,description:'Для огневой поддержки. Боеприпасы выдаются отдельно.'},
  ammo:{label:'Патроны',price:9,pack:6,limit:18,description:'Пачка из шести патронов для карабина.'},
  armor:{label:'Спасательный бронежилет',price:17,pack:1,limit:8,description:'Снижает получаемый работником урон на 40%.'},
  medical:{label:'Перевязочный пакет',price:7,pack:1,limit:12,description:'Поднимает раненого или восстанавливает здоровье в поле.'},
  lamp:{label:'Сигнальный фонарь',price:8,pack:1,limit:8,description:'Обозначает стрелкам дальнюю цель. У смотрителя шире сектор подсветки.'},
};
export const ROLE_SKILLS={
  guard:'Прикрытие · быстрая перезарядка',
  keeper:'Сигнальщик · дальнее освещение',
  porter:'Снабжение · двойной запас патронов и перевязок',
  mechanic:'Инженер · обслуживание механизмов острова',
};
const own=(o,k)=>Object.hasOwn(o,k);
const cap=(value,max,initial=0)=>Number.isFinite(value)?Math.min(max,Math.max(0,Math.floor(value))):initial;
const gun=id=>id==='prybar'||id==='carbine';
const toggle=id=>id==='armor'||id==='lamp';
const receiverLimit=(role,id)=>id==='ammo'?(role==='porter'?36:18):(role==='porter'?4:2);
const storeLimit=id=>id==='ammo'?72:id==='medical'?8:12;

export function awayFromBase(state,role) {
  if(state.workers[role]?.field?.result==='missing')return 'Сотрудник не вернулся с острова';
  return state.sortie?.active && state.sortie.actors[role]?'Сотрудник находится на острове':'';
}
const nobody=Object.freeze({});
export function baseCrew(state) {
  if(!state?.workers)return nobody;
  let visible=state.workers;
  for(const role in state.workers)if(awayFromBase(state,role)) {
    if(visible===state.workers)visible={...visible};
    delete visible[role];
  }
  return visible;
}

export function restoreField(saved,role) {
  return {health:cap(saved?.health,100,100),selected:saved?.selected!==false,
    weapon:gun(saved?.weapon)?saved.weapon:null,condition:cap(saved?.condition,100,100),
    ammo:cap(saved?.ammo,receiverLimit(role,'ammo')),medical:cap(saved?.medical,receiverLimit(role,'medical')),
    armor:saved?.armor===true,lamp:saved?.lamp===true,
    result:['rescued','missing'].includes(saved?.result)?saved.result:null};
}
export function restoreSquadStores(src) {
  return Object.fromEntries(Object.keys(SUPPLY).filter(id=>id!=='medical').map(id=>[id,gun(id)?
    (Array.isArray(src?.[id])?src[id].slice(0,storeLimit(id)).map(c=>cap(c,100,100)):[]):cap(src?.[id],storeLimit(id))]));
}
export function restoreSquadSold(src) {
  return Object.fromEntries(Object.entries(SUPPLY).map(([id,item])=>[id,cap(src?.[id],item.limit)]));
}
function lockerCount(ctx,id) {
  if(id==='medical')return ctx.stock.medical;
  const stored=ctx.state.squadStores[id];
  return gun(id)?stored.length:stored;
}
function shiftLocker(ctx,id,units,condition=100) {
  if(id==='medical') {ctx.stock.medical+=units;ctx.engine.applyStock(ctx.stock);return;}
  const bag=ctx.state.squadStores;
  if(gun(id)) {if(units<0)return bag[id].pop();bag[id].push(condition);}
  else bag[id]+=units;
}
function countHeld(ctx,role,id) {
  if(role==='locker')return lockerCount(ctx,id);
  if(role==='player')return gun(id)?Number(ctx.state.weapons.includes(id)):ctx.state.cartridges;
  const field=ctx.state.workers[role].field;
  return gun(id)?Number(field.weapon===id):Number(field[id]);
}
function capacity(ctx,role,id) {
  if(role==='locker')return storeLimit(id)-lockerCount(ctx,id);
  if(role==='player')return gun(id)?1-countHeld(ctx,role,id):18-ctx.state.cartridges;
  const field=ctx.state.workers[role].field;
  if(gun(id))return field.weapon===id?0:1;
  if(toggle(id))return Number(!field[id]);
  return receiverLimit(role,id)-field[id];
}
function give(ctx,role,id,units,condition=100) {
  if(role==='locker') {shiftLocker(ctx,id,units,condition);return;}
  if(role==='player') {
    if(gun(id)) {ctx.state.weapons.push(id);ctx.state.gearCondition[id]=condition;}
    else ctx.state.cartridges+=units;
    return;
  }
  const field=ctx.state.workers[role].field;
  if(gun(id)) {
    if(field.weapon)shiftLocker(ctx,field.weapon,1,field.condition);
    field.weapon=id;field.condition=condition;
  } else if(toggle(id))field[id]=true;
  else field[id]+=units;
}
function take(ctx,role,id,units) {
  if(role==='player') {
    if(!gun(id)) {ctx.state.cartridges-=units;return;}
    const condition=ctx.state.gearCondition[id];
    ctx.state.weapons=ctx.state.weapons.filter(w=>w!==id);
    if(ctx.survival.weapon===id)ctx.survival.weapon=null;
    return condition;
  }
  const field=ctx.state.workers[role].field;
  if(gun(id)) {field.weapon=null;return field.condition;}
  if(toggle(id))field[id]=false;
  else field[id]-=units;
}
function unitsFor(ctx,cmd) {
  const {type,id,role}=cmd;
  if(type==='squadBuy')return SUPPLY[id].pack;
  return Math.min(SUPPLY[id].pack,
    type==='squadIssue'?lockerCount(ctx,id):countHeld(ctx,role,id),
    type==='squadIssue'?capacity(ctx,role,id):capacity(ctx,'locker',id));
}
export function squadReason(ctx,cmd) {
  const {type,id,role}=cmd,worker=own(ctx.state.workers,role)?ctx.state.workers[role]:null;
  if(worker && awayFromBase(ctx.state,role))return awayFromBase(ctx.state,role);
  if(ctx.state.sortie?.active)return 'Отряд уже на острове';
  if(type==='squadSelect')return worker?.field.health>0?'':'Сотрудник недоступен';
  if(type==='squadMedic')return worker?.field.health>0 && worker.field.selected?'':'Включите доступного работника в отряд';
  if(type==='squadTreat')return !worker?'Сотрудник недоступен':worker.field.health>=100?'Здоровье полное':
    ctx.stock.medical>0?'':'Нужна перевязка на складе';
  if(!own(SUPPLY,id)||(!worker&&role!=='player'&&role!=='locker'))return 'Выберите получателя';
  if(role==='player' && !gun(id)&&id!=='ammo')return 'Предмет предназначен работнику';
  if(role==='player' && type!=='squadReturn' && (id==='carbine'||id==='ammo') && ctx.state.reputation<1)return 'Завершите первый контракт';
  if(role==='player' && type!=='squadReturn' && id==='ammo' && !ctx.state.weapons.includes('carbine'))return 'Сначала получите карабин';
  if(type!=='squadBuy' && role==='locker')return 'Выберите получателя со склада';
  if(role==='player' && type==='squadReturn' && ctx.survival.attack)return 'Завершите действие с оружием';
  if(type==='squadReturn') {
    if(!countHeld(ctx,role,id))return 'Предмет не выдан';
    return capacity(ctx,'locker',id)>0?'':'Склад заполнен';
  }
  if(gun(id)&&worker?.field.weapon && worker.field.weapon!==id && capacity(ctx,'locker',worker.field.weapon)<1)
    return 'На складе нет места для прежнего оружия';
  const available=capacity(ctx,role,id);
  if(available<(type==='squadBuy'?SUPPLY[id].pack:1))return 'Нет свободного места';
  if(type==='squadIssue')return lockerCount(ctx,id)>0?'':'Склад пуст';
  if(type!=='squadBuy')return 'Неизвестная операция';
  if(ctx.state.squadSold[id]>=SUPPLY[id].limit)return 'Партия этой смены распродана';
  return ctx.campaign.balance>=SUPPLY[id].price?'':'Не хватает монет';
}
export function squadApply(ctx,cmd) {
  const {type,id,role}=cmd;
  if(type==='squadSelect') {
    const field=ctx.state.workers[role].field;field.selected=!field.selected;
    if(!field.selected && ctx.state.fieldMedic===role)ctx.state.fieldMedic=null;
    return field.selected?'Сотрудник включён в отряд':'Сотрудник останется на маяке';
  }
  if(type==='squadMedic') {
    ctx.state.fieldMedic=ctx.state.fieldMedic===role?null:role;
    return ctx.state.fieldMedic?'Санитар будет подходить к раненым с перевязками':'Назначение санитара снято';
  }
  if(type==='squadTreat') {
    shiftLocker(ctx,'medical',-1);
    const f=ctx.state.workers[role].field;f.health=Math.min(100,f.health+55);f.result=null;
    return 'Перевязка выполнена';
  }
  const units=unitsFor(ctx,cmd);
  if(type==='squadReturn') {
    const condition=take(ctx,role,id,units);shiftLocker(ctx,id,units,condition);
    return SUPPLY[id].label+' · возвращено на склад ×'+units;
  }
  const condition=type==='squadIssue'?shiftLocker(ctx,id,-units):100;
  if(type==='squadBuy') {ctx.campaign.balance-=SUPPLY[id].price;ctx.state.squadSold[id]++;}
  give(ctx,role,id,units,condition);
  return SUPPLY[id].label+' · '+(type==='squadBuy'?'куплено':'выдано')+' ×'+units;
}
export function dismissalReason(ctx,role) {
  const field=ctx.state.workers[role]?.field;
  if(!field)return '';
  return Object.keys(SUPPLY).some(id=>countHeld(ctx,role,id)>capacity(ctx,'locker',id))?
    'Освободите место на складе для вещей сотрудника':'';
}
export function returnKit(ctx,role) {
  for(const id of Object.keys(SUPPLY)) {
    const n=countHeld(ctx,role,id);
    if(n)shiftLocker(ctx,id,n,take(ctx,role,id,n));
  }
}
export function readiness(field) {
  if(field.health===0)return 'Требуется помощь';
  const missing=[];
  if(field.health<50)missing.push('ранен');
  if(!field.weapon)missing.push('без оружия');
  if(field.weapon==='carbine'&&!field.ammo)missing.push('нет патронов');
  if(!field.medical)missing.push('без аптечки');
  return missing.length?missing.join(' · '):'Готов к экспедиции';
}
export function squadRows(ctx,roleSpec,action,chosen) {
  const {state,expedition:e}=ctx, roles=Object.keys(state.workers);
  const role=['locker','player',...roles].includes(chosen)?chosen:roles[0]??'locker';
  const options=[...roles.map(id=>({id,label:roleSpec[id].name})),{id:'locker',label:'Общий склад'},{id:'player',label:'Игрок'}];
  const roster=roles.filter(id=>state.workers[id].field.selected).length;
  const rows=[{id:'manifest',label:'Экспедиционная ведомость',detail:
    'В отряде '+roster+' из '+roles.length+' · корпус лодки '+Math.round(e.boat.hull)+'% · топливо '+e.availableFuel.toFixed(1)+' л',
    meta:'На складе · патроны '+state.squadStores.ammo+' · перевязки '+ctx.stock.medical,actions:[],options,role}];
  if(state.workers[role]) {
    const f=state.workers[role].field,spec=roleSpec[role];
    rows.push({id:'person-'+role,label:spec.name+' · '+spec.label,detail:ROLE_SKILLS[role]+' · '+spec.skill,
      meta:'Здоровье '+Math.ceil(f.health)+'% · '+(f.weapon?SUPPLY[f.weapon].label:'Без оружия')+' · '+f.ammo+' патр. · '+(f.armor?'в жилете':'без жилета')+' · аптечки '+f.medical+' · '+(awayFromBase(state,role)||readiness(f)),
      actions:[action(f.selected?'Оставить на базе':'Включить в отряд','squadSelect',undefined,{role}),action('Перевязать','squadTreat',undefined,{role}),
        action(state.fieldMedic===role?'Снять назначение санитара':'Назначить санитаром','squadMedic',undefined,{role})]});
  }
  for(const [id,item] of Object.entries(SUPPLY)) {
    if(role==='player' && !gun(id)&&id!=='ammo')continue;
    const actions=[action('Купить ×'+item.pack+' · '+item.price+' мон.','squadBuy',id,{role})];
    if(role!=='locker')actions.push(action('Выдать со склада','squadIssue',id,{role}),action('Вернуть на склад','squadReturn',id,{role}));
    rows.push({id:'kit-'+id,label:item.label,detail:item.description,meta:'На складе '+lockerCount(ctx,id)+
      (role==='locker'?'':' · выдано '+countHeld(ctx,role,id))+' · партий в продаже '+(item.limit-state.squadSold[id]),actions});
  }
  return rows;
}
