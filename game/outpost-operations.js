import { HOME, STORAGE_LIMITS } from './expedition.js';
import { harborTradeInReach } from './harbor-art-layout.js';
import { CONTRACTS, CREW, DRY_SLOTS, FITTINGS, GOODS, TRADE, GEAR_WEAR, gearCondition, gearRecoveryPenalty, market, recordOutpostReceipt, watchCost } from './outpost-catalog.js';
import { applyOutpostFittings } from './outpost-work.js';
import { reserveCapacity, chargeReason, chargeStation } from './station-power.js';
import {restoreField,squadApply,squadReason,squadRows,dismissalReason,returnKit,awayFromBase} from './squad-equipment.js';
export { restoreOutpost } from './outpost-catalog.js';
export { recordOutpostReceipt } from './outpost-catalog.js';
export { beginOutpostShift, stepOutpost } from './outpost-work.js';

const ADVANCE=44;
const statusNames={ idle:'На посту', working:'Ведёт работу', blocked:'Нужны припасы', unpaid:'Смена не оплачена', off:'Свободная вахта' };
const own=(table,id)=>Object.hasOwn(table,id);
const eligible=(stock,id)=>Math.max(0,Math.floor((stock[id]??0)-TRADE[id].reserve));
const charge=(campaign,amount)=>{ campaign.balance-=amount; };
const credit=(campaign,amount)=>{ campaign.balance=Math.min(Number.MAX_SAFE_INTEGER,campaign.balance+amount); };

function inPort(engine) {
  return engine.expeditionStarted && !engine.world.finished && engine.mode==='EXPEDITION' &&
    !engine.expedition.afloat && harborTradeInReach(engine.expedition.player);
}

function snapshot(engine) {
  const {campaign,expedition,survival}=engine;
  const atBoard=engine.expeditionStarted && !engine.world.finished && engine.mode==='WALK' && Boolean(engine.atOutpostBoard?.());
  const lamp=engine.world.lighthouse;
  const handsBusy=Boolean(expedition.carried || lamp.carriedOil || lamp.carryingWick);
  return {engine,campaign,state:campaign.outpost,expedition,survival,atCounter:inPort(engine),atBoard,handsBusy,stock:engine.stock(),...market(campaign.day)};
}

function reason(ctx,command) {
  const {campaign,state,expedition:e,survival:s,stock}=ctx;
  const {type,id,task}=command;
  if(!ctx.atCounter && !(ctx.atBoard && type==='accept')) return type==='accept'
    ? 'Заказ принимают у лоцманского планшета и у прилавка' : 'Подойдите к прилавку портовой лавки';
  const worker=own(CREW,id) ? state.workers[id] : null;
  if(typeof type==='string' && type.startsWith('squad'))return squadReason(ctx,command);
  if(worker && awayFromBase(state,id))return awayFromBase(state,id);
  switch(type) {
    case 'advance':
      return state.advance ? 'Аванс уже получен' : '';
    case 'buy': {
      if(!own(GOODS,id)) return 'Товар неизвестен';
      const item=GOODS[id];
      if(state.weapons.includes(id)) return 'Есть в оружейном шкафу';
      if((item.rank??0)>state.reputation) return 'Завершите первый контракт';
      if(id==='cartridges' && !state.weapons.includes('carbine')) return 'Сначала получите карабин';
      if(state.sold[id]>=item.limit) return 'Новая партия следующей сменой';
      if(campaign.balance<item.price) return 'Не хватает '+(item.price-campaign.balance)+' мон.';
      if(id==='medical' && ctx.handsBusy) return 'Сначала освободите руки';
      if(id==='rounds' && s.rounds+2>12 || id==='cartridges' && state.cartridges+3>18) return 'Подсумок полон';
      if(id==='oil' && stock.oil+2>STORAGE_LIMITS.oil || id==='parts' && stock.parts+1>STORAGE_LIMITS.parts) return 'Склад заполнен';
      return '';
    }
    case 'service':
      if(!own(GEAR_WEAR,id)||!state.weapons.includes(id))return 'Предмет ещё не приобретён';
      if(gearCondition(state,id)===100)return 'Предмет полностью исправен';
      return stock.parts>=1 ? '' : 'Для ремонта нужна одна деталь со склада';
    case 'equip':
      if(!state.weapons.includes(id)) return 'Оружие не приобретено';
      if(ctx.handsBusy || s.attack) return 'Сначала освободите руки';
      return s.weapon===id ? 'В руках' : '';
    case 'sell': {
      if(id==='all') return Object.keys(TRADE).some(key=>eligible(stock,key)>0) ? '' : 'Нет свободных излишков';
      return own(TRADE,id) && eligible(stock,id)>0 ? '' : 'Нет свободного остатка';
    }
    case 'accept': {
      if(!own(CONTRACTS,id)) return 'Заказ неизвестен';
      const spec=CONTRACTS[id];
      if(state.contract) return 'Есть открытый заказ';
      if(spec.once && state.delivered[id]>0) return 'Груз принят заказчиком';
      if(state.delivered[id]===campaign.day) return 'Заказ на эту смену закрыт';
      if((spec.rank??0)>state.reputation) return 'Нужна репутация 1';
      if(spec.upgrade && !state.upgrades.includes(spec.upgrade)) return 'Нужен усилитель приёмника';
      return '';
    }
    case 'claim':
      return state.contract?.observed ? '' : 'Сначала выполните условие на острове';
    case 'cancel':
      return state.contract && !state.contract.observed ? '' : 'Заказ передан в расчёт';
    case 'hire':
      if(!own(CREW,id)) return 'Неизвестная специальность';
      if(worker) return 'Сотрудник уже принят';
      return campaign.balance<CREW[id].hire+watchCost(state,id) ? 'Не хватает на найм и вахту' : '';
    case 'assign':
      if(!worker || !(task==='off' || own(CREW[id].tasks,task))) return 'Задача недоступна';
      if(task==='generator' && !reserveCapacity(state)) return 'Сначала установите станционную динамо-машину';
      return worker.task===task ? 'Назначено' : '';
    case 'priority':
      return worker ? '' : 'Сотрудник не нанят';
    case 'fire': return worker ? dismissalReason(ctx,id) : 'Сотрудник не нанят';
    case 'pay':
      if(!worker || worker.paidDay===campaign.day) return 'Вахта уже оплачена';
      return campaign.balance<watchCost(state,id) ? 'Не хватает на зарплату' : '';
    case 'stowDry':
    case 'takeDry':
      if(!state.upgrades.includes('dryLocker')) return 'Сначала установите сухой рундук';
      if(!own(state.dryStock,id)) return 'Рундук принимает фитили и перевязки';
      if(type==='takeDry') {
        if(state.dryStock[id]<1)return 'Этот запас в рундуке исчерпан';
        return stock[id]>=STORAGE_LIMITS[id] ? 'На основном складе нет места' : '';
      }
      if(state.dryStock.wicks+state.dryStock.medical>=DRY_SLOTS)return 'Оба места рундука заняты';
      return eligible(stock,id)<1 ? 'Нет свободного остатка на основном складе' : '';
    case 'upgrade': {
      if(!own(FITTINGS,id)) return 'Неизвестное улучшение';
      const spec=FITTINGS[id];
      if(state.upgrades.includes(id)) return 'Установлено';
      if(spec.requires && !state.upgrades.includes(spec.requires)) return 'Сначала установите '+FITTINGS[spec.requires].label.toLowerCase();
      if(campaign.balance<spec.price) return 'Не хватает '+(spec.price-campaign.balance)+' мон.';
      return stock.parts<spec.parts || stock.boards<spec.boards ? 'Нужны материалы на складе' : '';
    }
    case 'chargeStation': return chargeReason(state,stock.oil);
    case 'treat':
      if(!state.upgrades.includes('infirmary')) return 'Сначала оборудуйте перевязочную';
      if(stock.medical<1) return 'На складе нужен перевязочный комплект';
      return s.health>=100 ? 'Здоровье полное' : '';
    case 'craft':
      if(id!=='wicks') return 'Рецепт неизвестен';
      if(stock.line<1) return 'Нужна катушка троса со склада';
      return stock.wicks+2>STORAGE_LIMITS.wicks ? 'Нужны два свободных места для фитилей' : '';
    case 'issue':
      if(id!=='medical' || stock.medical<1) return 'На складе нужен перевязочный комплект';
      return ctx.handsBusy ? 'Сначала освободите руки' : '';
    case 'relief':
      if(state.reliefDay===campaign.day) return 'Аварийный резерв выдан на эту смену';
      if(e.boat.mooredAt!==HOME.id || e.availableFuel>.01) return 'Доступно для пустого бака у родного причала';
      return campaign.balance>=GOODS.oil.price ? 'Для пополнения доступна канистра в лавке' : '';
    default: return 'Неизвестное поручение';
  }
}

function apply(ctx,cmd) {
  const {engine,campaign,state,expedition:e,survival:s,stock,prices}=ctx;
  const {id,task}=cmd;
  if(cmd.type.startsWith('squad'))return squadApply(ctx,cmd);
  switch(cmd.type) {
    case 'advance':
      credit(campaign,ADVANCE); state.advance=true;
      return 'Выдан аванс береговой службы · +'+ADVANCE+' мон.';
    case 'buy': {
      const item=GOODS[id];
      if(id==='medical') issueDressing(ctx);
      else if(id==='rounds') s.rounds+=2;
      else if(id==='cartridges') state.cartridges+=3;
      else if(id==='oil' || id==='parts') {
        stock[id]+=id==='oil' ? 2 : 1;
        engine.applyStock(stock);
      } else {
        state.weapons.push(id);
        state.gearCondition??={};
        state.gearCondition[id]=100;
        if(id==='carbine') state.cartridges+=3;
      }
      charge(campaign,item.price); state.sold[id]++;
      return item.label+' · покупка оформлена';
    }
    case 'service':
      stock.parts--;engine.applyStock(stock);
      state.gearCondition[id]=100;
      return GOODS[id].label+' · состояние 100%. Израсходована одна деталь со склада.';
    case 'equip':
      s.equip(id); return 'В руках · '+GOODS[id].label;
    case 'sell': {
      let total=0;
      for(const key of (id==='all' ? Object.keys(TRADE) : [id])) {
        const n=id==='all' ? eligible(stock,key) : 1;
        stock[key]-=n;
        total+=prices[key]*n;
      }
      engine.applyStock(stock); credit(campaign,total);
      return 'Излишки переданы торговому судну · +'+total+' мон.';
    }
    case 'accept':
      state.contract={id,observed:false};
      return 'Принят заказ · '+CONTRACTS[id].label;
    case 'cancel':
      state.contract=null; return 'Заказ возвращён в эфир.';
    case 'claim': {
      const contract=CONTRACTS[state.contract.id];
      credit(campaign,contract.reward);
      state.delivered[state.contract.id]=campaign.day;
      state.reputation++; state.contract=null;
      return 'Заказ сдан · +'+contract.reward+' мон. · +1 репутация';
    }
    case 'hire': {
      const spec=CREW[id];
      charge(campaign,spec.hire+watchCost(state,id));
      state.workers[id]={task:'off',priority:'normal',status:'off',lastResult:'Готов к назначению.',paidDay:campaign.day,nextAt:state.clock+spec.seconds,cycles:0,field:restoreField(null,id)};
      return spec.name+' принят. Текущая вахта оплачена.';
    }
    case 'assign': {
      const worker=state.workers[id];
      worker.task=task; worker.nextAt=state.clock+CREW[id].seconds;
      worker.status=worker.paidDay!==campaign.day ? 'unpaid' : task==='off' ? 'off' : 'working';
      worker.lastResult=task==='off' ? 'Снят с поста.' : 'Поручение принято.';
      return CREW[id].name+' · '+(CREW[id].tasks[task]??'Отдых');
    }
    case 'priority': {
      const worker=state.workers[id]; worker.priority=worker.priority==='high' ? 'normal' : 'high';
      return worker.priority==='high' ? 'При нехватке средств эта вахта оплачивается первой.' : 'Обычная очередь оплаты.';
    }
    case 'pay': {
      charge(campaign,watchCost(state,id));
      const worker=state.workers[id]; worker.paidDay=campaign.day;
      worker.nextAt=state.clock+CREW[id].seconds;
      worker.status=worker.task==='off' ? 'off' : 'working';
      return 'Вахта оплачена.';
    }
    case 'fire':
      returnKit(ctx,id);
      if(state.fieldMedic===id)state.fieldMedic=null;
      delete state.workers[id]; return CREW[id].name+' покинул смену.';
    case 'upgrade': {
      const spec=FITTINGS[id];
      stock.parts-=spec.parts; stock.boards-=spec.boards;
      engine.applyStock(stock); charge(campaign,spec.price); state.upgrades.push(id);
      applyOutpostFittings(engine);
      return spec.label+' · установлено';
    }
    case 'stowDry':
    case 'takeDry': {
      const direction=cmd.type==='stowDry'?1:-1;
      state.dryStock[id]+=direction;stock[id]-=direction;engine.applyStock(stock);
      return TRADE[id].label+' · '+(direction===1?'1 шт. отложена в рундук':'1 шт. возвращена на склад');
    }
    case 'chargeStation': return chargeStation(engine).text;
    case 'treat':
      stock.medical--; engine.applyStock(stock); s.health=Math.min(100,s.health+60);
      return 'Перевязка завершена · здоровье '+Math.round(s.health)+'%';
    case 'craft':
      stock.line--; stock.wicks+=2; engine.applyStock(stock);
      return 'Фитили изготовлены · 2 шт. переданы в кладовую.';
    case 'issue':
      stock.medical--; engine.applyStock(stock); issueDressing(ctx);
      return 'Перевязочный комплект выдан со склада.';
    case 'relief':
      state.reliefDay=campaign.day; e.boat.fuel=1;
      return 'Аварийный литр в баке. Вёсла также доступны без топлива.';
  }
}

function issueDressing({expedition,campaign,state}) {
  expedition.carried={id:'outpost/medical/'+campaign.day+'/'+state.revision,kind:'medical',count:1};
}

export function outpostAction(engine,command) {
  if(!command || !engine.expeditionStarted || engine.world.finished) return {ok:false,message:'Операции доступны во время вахты.'};
  const ctx=snapshot(engine);
  if(!ctx.state || command.revision!==ctx.state.revision) return {ok:false,message:'Запись изменилась. Выберите действие ещё раз.'};
  const error=reason(ctx,command);
  if(error) return {ok:false,message:error};
  const before=ctx.campaign.balance;
  const message=apply(ctx,command);
  const stats=ctx.campaign.story?.stats;
  if(stats) {
    if(command.type==='hire')stats.hired=(stats.hired??0)+1;
    if(command.type==='claim')stats.contracts=(stats.contracts??0)+1;
    if(command.type==='claim'||command.type==='sell')stats.earned=(stats.earned??0)+Math.max(0,ctx.campaign.balance-before);
  }
  recordOutpostReceipt(ctx.state,ctx.campaign.day,ctx.campaign.balance-before,message);
  ctx.state.revision++;
  return {ok:true,message};
}

export function outpostView(engine,selectedWorker) {
  const ctx=snapshot(engine);
  const {state,campaign,stock,prices,demand}=ctx;
  function action(label,type,id,extra={}) {
    const command={type,id,revision:state.revision,...extra};
    const why=reason(ctx,command);
    return {label,command,disabled:Boolean(why),reason:why};
  }
  const crew=Object.entries(state.workers).map(([role,worker])=>({id:role,role,name:CREW[role].name,...worker}));
  const payroll=crew.reduce((sum,w)=>sum+(w.field?.result==='missing'?0:watchCost(state,w.role)),0);
  const conditionLabel=id=>{
    const penalty=gearRecoveryPenalty(state,id);
    return 'Состояние '+gearCondition(state,id)+'% · '+(penalty?'пауза между действиями +'+penalty+'%':'штатный темп');
  };
  const serviceAction=id=>action('Обслужить · 1 деталь','service',id);
  const shop=Object.entries(GOODS).map(([id,item])=>{
    const owned=state.weapons.includes(id);
    return {id,label:item.label,icon:item.icon,detail:item.detail,
      meta:item.stat+' · '+(owned?conditionLabel(id):'партия '+(item.limit-state.sold[id])+'/'+item.limit),
      actions:owned?[action('Взять в руки','equip',id),serviceAction(id)]:[action('Купить · '+item.price+' мон.','buy',id)]};
  });
  if(!state.advance) shop.unshift({id:'advance',label:'Подъёмные смотрителя',icon:'◈',detail:'Единовременный аванс на снаряжение и первую рабочую вахту.',meta:'Береговая служба',actions:[action('Получить 44 мон.','advance')]});
  const contracts=Object.entries(CONTRACTS).map(([id,spec])=>{
    const active=state.contract?.id===id;
    const observed=active && state.contract.observed;
    return {id,label:spec.label,icon:spec.icon,detail:spec.detail,
      meta:spec.place+' · '+spec.reward+' мон. · '+(active ? observed ? 'К оплате' : 'В работе' : spec.once ? 'Разовый заказ' : 'Раз в смену'),
      actions:active ? [observed ? action('Получить плату','claim') : action('Вернуть заказ','cancel')] : [action('Принять заказ','accept',id)]};
  });
  const trade=Object.entries(TRADE).map(([id,spec])=>({id,label:spec.label,icon:spec.icon,
    detail:'На складе '+Number((stock[id]??0).toFixed(2))+' '+spec.unit+' · резерв '+spec.reserve+' '+spec.unit,
    meta:prices[id]+' мон. за '+spec.unit+(id===demand ? ' · повышенный спрос' : ''),
    actions:[action('Продать 1','sell',id)]}));
  trade.push({id:'all',label:'Сдать все излишки',icon:'▦',detail:'Дежурный запас остаётся на складе. Документы и схемы остаются у маяка.',meta:'Расчёт по текущему прейскуранту',actions:[action('Продать излишки','sell','all')]});
  const staff=Object.entries(CREW).map(([id,spec])=>{
    const worker=state.workers[id];
    const cost=watchCost(state,id);
    const actions=worker ? Object.entries(spec.tasks).map(([task,label])=>action(label,'assign',id,{task})) : [action('Нанять · '+(spec.hire+cost)+' мон.','hire',id)];
    if(worker) {
      actions.push(action('Отдых','assign',id,{task:'off'}), action(worker.priority==='high'?'Снизить приоритет':'Первая очередь','priority',id));
      if(worker.paidDay!==campaign.day) actions.push(action('Оплатить · '+cost,'pay',id));
      actions.push(action('Уволить','fire',id));
    }
    return {id,label:spec.name+' · '+spec.label,icon:spec.icon,meta:spec.skill+' · '+cost+' мон./смена'+(cost<spec.wage?' · койка в кубрике':''),
      detail:worker ? awayFromBase(state,id) || statusNames[worker.status]+' · '+(spec.tasks[worker.task]??'Отдых')+' · '+worker.lastResult+' Выполнено: '+worker.cycles : 'Найм '+spec.hire+' мон. и оплата первой вахты.',actions};
  });
  const upgrades=Object.entries(FITTINGS).map(([id,spec])=>({id,label:spec.label,icon:spec.icon,detail:spec.detail,
    meta:[spec.price+' мон.',spec.parts ? 'детали × '+spec.parts : '',spec.boards ? 'доски × '+spec.boards : ''].filter(Boolean).join(' · '),
    actions:[action('Установить','upgrade',id)]}));
  if(state.upgrades.includes('dryLocker')) for(const id of Object.keys(state.dryStock)) {
    const item=TRADE[id],used=state.dryStock.wicks+state.dryStock.medical;
    upgrades.push({id:'dry-'+id,label:item.label+' · сухой запас',icon:item.icon,
      detail:'В рундуке '+state.dryStock[id]+' шт. · на основном складе '+stock[id]+' шт.',
      meta:'Свободных мест в рундуке · '+(DRY_SLOTS-used)+'/'+DRY_SLOTS,
      actions:[action('Отложить 1','stowDry',id),action('Вернуть 1','takeDry',id)]});
  }
  for(const id of state.weapons)upgrades.push({id:'service-'+id,label:GOODS[id].label+' · верстак',icon:GOODS[id].icon,
    detail:'Мастерская возвращает снаряжение к полной готовности. Деталей на складе: '+stock.parts+'.',
    meta:conditionLabel(id),actions:[serviceAction(id)]});
  upgrades.push(
    {id:'wicks',label:'Нарезать фитили',icon:'✴',detail:'Верстак принимает одну катушку троса. Готовые фитили поступают в кладовую лампы.',meta:'1 трос → 2 фитиля',actions:[action('Изготовить','craft','wicks')]},
    {id:'field-dressing',label:'Получить полевую перевязку',icon:'✚',detail:'Кладовщик выдаёт добытый перевязочный комплект в руку для следующего рейса.',meta:'На складе · '+stock.medical,actions:[action('Взять со склада','issue','medical')]}
  );
  if(reserveCapacity(state)) upgrades.push({id:'charge-dynamo',label:'Заряд резервного привода',icon:'☼',
    detail:'Зарядить вручную за 1 л масла или поручить обслуживание механику. Дежурные 5 л остаются на складе.',
    meta:'Заряд · '+state.reserveCharge+'/'+reserveCapacity(state),actions:[action('Запустить динамо','chargeStation')]});
  if(state.upgrades.includes('infirmary')) upgrades.push({id:'treat',label:'Лечение у санитара',icon:'✚',detail:'Списывается один комплект с общего склада.',meta:'+60 здоровья',actions:[action('Перевязаться','treat')]});
  if(engine.expedition.availableFuel<=.01) upgrades.push({id:'relief',label:'Аварийный резерв',icon:'◒',detail:'Дежурный отдаёт один литр для пустой лодки при нехватке денег на топливо.',meta:'Одна выдача за смену',actions:[action('Получить 1 л','relief')]});
  return {
    balance:campaign.balance,reputation:state.reputation,revision:state.revision,prices,crew,atCounter:ctx.atCounter,atBoard:ctx.atBoard,payroll,receipts:state.receipts,
    headline:'Торговый рейд · спрос на '+TRADE[demand].label.toLowerCase(),
    contract:state.contract ? {...CONTRACTS[state.contract.id],...state.contract} : null,
    sections:[{id:'shop',label:'Снаряжение',rows:shop},{id:'contracts',label:'Контракты',rows:contracts},{id:'trade',label:'Сбыт',rows:trade},{id:'crew',label:'Команда',rows:staff},{id:'squad',label:'Отряд',rows:squadRows(ctx,CREW,action,selectedWorker)},{id:'upgrades',label:'Оснащение',rows:upgrades}]
  };
}
