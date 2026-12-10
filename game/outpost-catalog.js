import { restoreSeaMail } from './sea-event.js';
import {restoreField,restoreSquadStores,restoreSquadSold} from './squad-equipment.js';
import {restoreSortie} from './squad-field.js';

// Quantities are per delivery. Prices use the campaign's existing port currency.
export const GOODS = {
  prybar: { label:'Монтировка', icon:'↗', price:18, limit:1, detail:'Тихий инструмент ближнего боя. Быстрый замах, короткая дистанция.', stat:'34 урона · 1,7 м · клавиша 3' },
  carbine: { label:'Палубный карабин', icon:'⌖', price:38, limit:1, rank:1, detail:'Казённый карабин с деревянным ложем. Громкий выстрел привлекает береговых тварей. При выдаче заряжены 3 патрона.', stat:'62 урона · 26 м · клавиша 4' },
  rounds: { label:'Сигнальные заряды', icon:'✴', price:7, limit:3, detail:'Два заряда к штатной ракетнице. Яркая вспышка надолго оглушает цель.', stat:'2 заряда · максимум 12' },
  cartridges: { label:'Патроны карабина', icon:'▥', price:9, limit:3, rank:1, detail:'Три патрона. Остаток закреплён за вашим оружейным шкафом между рейсами.', stat:'3 патрона · максимум 18' },
  medical: { label:'Перевязочный пакет', icon:'✚', price:7, limit:3, detail:'Выдаётся в свободную руку. Клавиша J останавливает кровотечение, F укладывает пакет в лодку.', stat:'+35 здоровья · 1 место в руках' },
  oil: { label:'Канистра масла', icon:'◒', price:5, limit:4, detail:'Кладовщик передаёт два литра в общий резерв маяка. У причала масло можно перелить в бак.', stat:'2 л · общий склад' },
  parts: { label:'Ремонтная заплата', icon:'⚙', price:11, limit:3, detail:'Деталь отправляют на верстак для обслуживания снаряжения или на причал для ремонта корпуса.', stat:'1 деталь · ремонт корпуса до 35%' },
};

// Service affects the time until the next action. Both tools remain usable throughout.
export const GEAR_WEAR=Object.freeze({prybar:4,carbine:5});
export function gearCondition(armory,id){
  const saved=armory?.gearCondition?.[id];
  return Number.isFinite(saved)?Math.min(100,Math.max(0,Math.round(saved))):100;
}
export function gearRecoveryPenalty(armory,id){
  return Object.hasOwn(GEAR_WEAR,id)?Math.round((100-gearCondition(armory,id))*.25):0;
}
export function wearGear(armory,id){
  if(!armory?.weapons?.includes(id)||!Object.hasOwn(GEAR_WEAR,id))return;
  const before=gearCondition(armory,id);
  if(before<=0)return;
  armory.gearCondition??={};
  armory.gearCondition[id]=Math.max(0,before-GEAR_WEAR[id]);
  armory.revision=(armory.revision??0)+1;
}

export const TRADE = {
  oil: { label:'Масло', unit:'л', price:1, reserve:5, icon:'◒' },
  boards: { label:'Доски', unit:'шт.', price:3, reserve:1, icon:'▤' },
  parts: { label:'Запчасти', unit:'шт.', price:6, reserve:1, icon:'⚙' },
  line: { label:'Трос', unit:'шт.', price:5, reserve:0, icon:'∞' },
  wicks: { label:'Фитили', unit:'шт.', price:3, reserve:1, icon:'✴' },
  medical: { label:'Перевязочные пакеты', unit:'шт.', price:4, reserve:0, icon:'✚' },
};

export const CREW = {
  mechanic: { name:'Лида Орлова', label:'Механик', icon:'⚙', skill:'Судовой моторист II класса', hire:12, wage:4, seconds:14, tasks:{ repair:'Латать корпус', fuel:'Заправлять лодку', generator:'Обслуживать динамо' } },
  keeper: { name:'Глеб Рощин', label:'Смотритель', icon:'☼', skill:'Оптик маячной службы', hire:10, wage:3, seconds:12, tasks:{ glass:'Чистить линзу', lamp:'Пополнять лампу' } },
  guard: { name:'Вера Штиль', label:'Охранник', icon:'◇', skill:'Береговой дозор', hire:14, wage:4, seconds:16, tasks:{ watch:'Патрулировать вход', barricade:'Укреплять дверь' } },
  porter: { name:'Яков Ким', label:'Грузчик', icon:'▦', skill:'Старший стропальщик', hire:9, wage:3, seconds:10, tasks:{ unload:'Разгружать трюм', fuel:'Подавать топливо' } },
};

export const FITTINGS = {
  dryLocker: {label:'Сухой рундук',icon:'▤',price:18,parts:0,boards:1,detail:'Два отдельных места для запасных фитилей и перевязок. Перекладывайте их у портового прилавка.'},
  crewQuarters: {label:'Вахтенный кубрик',icon:'⌂',price:28,parts:1,boards:2,detail:'Четыре койки на станции. Береговые суточные снижаются на 1 мон. для каждого сотрудника с ближайшей оплаты.'},
  stationDynamo: {label:'Станционная динамо-машина',icon:'⚙',price:28,parts:2,boards:0,detail:'Один литр масла заряжает привод. Ночью при заводе 12% или меньше он автоматически поднимает гирю прожектора на 50 процентных пунктов. Заряженный резерв питает огни на сходнях у лавки.'},
  reserveBank: {label:'Вторая резервная батарея',icon:'▥',price:18,parts:1,boards:1,requires:'stationDynamo',detail:'Вместе с динамо запасает второй заряд. Можно уйти из машинной на две автоматические подмотки.'},
  deckCradle: {label:'Палубная люлька',icon:'▦',price:24,parts:1,boards:1,detail:'Крепления принимают ещё одно грузовое место. Складывается с грузовой решёткой мастерской.'},
  infirmary: {label:'Перевязочная',icon:'✚',price:20,parts:0,boards:1,detail:'Лечение у конторы восстанавливает 60 здоровья за один перевязочный комплект со склада.'},
  radio: {label:'Усилитель приёмника',icon:'≋',price:30,parts:1,boards:0,detail:'Открывает дальние радиозаказы Волнореза. Заказчик оплачивает регистрацию сигнала на острове.'},
};

export const CONTRACTS = {
  'survey-pine': {label:'Проверить рыбацкий пирс', place:'Сосновая бухта', zone:'pine', reward:24, icon:'⌖', detail:'Сойдите на берег Сосновой бухты и вернитесь к конторе с отметкой осмотра.'},
  'medical-cape': {label:'Посылка в лазарет', place:'Карантинный мыс', zone:'quarantine', reward:39, icon:'✚', detail:'Доставьте перевязочный пакет на берег Карантинного мыса в руках или кармане. Передача расходует один пакет.'},
  'radio-fort': {label:'Позывной дозорного', place:'Волнорез', zone:'breakwater', reward:57, rank:1, upgrade:'radio', icon:'≋', detail:'Прочитайте в форте вахтенный журнал. Оставаясь на берегу, передайте позывной через усилитель и вернитесь за платой.'},
  'invoice-pine': {label:'Пропавший ящик крепежа', place:'Сосновая бухта', zone:'pine', reward:47, once:true, icon:'▤', detail:'Отоприте ящик крепежа в навесе Сосновой бухты и сдайте его груз на склад маяка. Заказ оплачивается однократно.'},
};

const bounded = (value, limit=1e9) => Number.isSafeInteger(value) ? Math.min(limit,Math.max(0,value)) : 0;
const finite = value => Number.isFinite(value) && value>=0 ? Math.min(value,1e9) : 0;
export const DRY_SLOTS=2;
export function watchCost(state,role) {
  return CREW[role].wage-Number(state.upgrades.includes('crewQuarters'));
}

export function restoreOutpost(saved) {
  const src=saved && typeof saved==='object' ? saved : {};
  const dry=Array.isArray(src.upgrades)&&src.upgrades.includes('dryLocker')?src.dryStock:null;
  const wicks=bounded(dry?.wicks,DRY_SLOTS);
  const workers={};
  for(const [role,spec] of Object.entries(CREW)) {
    const worker=src.workers?.[role];
    if(!worker || typeof worker!=='object') continue;
    workers[role]={
      field:restoreField(worker.field,role),
      task:Object.hasOwn(spec.tasks,worker.task) ? worker.task : 'off',
      priority:worker.priority==='high' ? 'high' : 'normal',
      status:['idle','working','blocked','unpaid','off'].includes(worker.status) ? worker.status : 'idle',
      lastResult:typeof worker.lastResult==='string' ? worker.lastResult.slice(0,140) : '',
      paidDay:bounded(worker.paidDay), nextAt:finite(worker.nextAt), cycles:bounded(worker.cycles),
    };
  }
  const contract=src.contract;
  const receipts=Array.isArray(src.receipts) ? src.receipts.filter(row=>row && typeof row.label==='string' &&
    Number.isSafeInteger(row.amount) && Number.isSafeInteger(row.day) && row.day>0).slice(0,40).map(row=>({
      day:row.day,amount:row.amount,label:row.label.slice(0,140)
    })) : [];
  return {
    dryStock:{wicks,medical:bounded(dry?.medical,DRY_SLOTS-wicks)},
    squadStores:restoreSquadStores(src.squadStores),squadSold:restoreSquadSold(src.squadSold),sortie:restoreSortie(src.sortie,workers),
    fieldMedic:Object.hasOwn(workers,src.fieldMedic)?src.fieldMedic:null,
    squadConsumption:bounded(src.squadConsumption),
    version:1, revision:bounded(src.revision), day:bounded(src.day), advance:src.advance===true, seaMail:restoreSeaMail(src.seaMail),
    reputation:bounded(src.reputation), reliefDay:bounded(src.reliefDay), clock:finite(src.clock),
    weapons:Object.keys(GEAR_WEAR).filter(id=>Array.isArray(src.weapons) && src.weapons.includes(id)),
    gearCondition:Object.fromEntries(Object.keys(GEAR_WEAR).map(id=>[id,gearCondition(src,id)])),
    cartridges:bounded(src.cartridges,18), shotsInClip:bounded(src.shotsInClip,2),
    upgrades:Object.keys(FITTINGS).filter(id=>Array.isArray(src.upgrades) && src.upgrades.includes(id) &&
      (!FITTINGS[id].requires || src.upgrades.includes(FITTINGS[id].requires))), workers, receipts,
    reserveCharge: Array.isArray(src.upgrades) && src.upgrades.includes('stationDynamo')
      ? bounded(src.reserveCharge,src.upgrades.includes('reserveBank') ? 2 : 1) : 0,
    sold:Object.fromEntries(Object.entries(GOODS).map(([id,spec])=>[id,bounded(src.sold?.[id],spec.limit)])),
    contract:contract && Object.hasOwn(CONTRACTS,contract.id) ? {id:contract.id,observed:contract.observed===true} : null,
    delivered:Object.fromEntries(Object.keys(CONTRACTS).map(id=>[id,bounded(src.delivered?.[id])])),
  };
}

export function recordOutpostReceipt(state,day,amount,label) {
  if(!state || !Number.isSafeInteger(amount) || !amount) return;
  state.receipts.unshift({day,amount,label});
  if(state.receipts.length>40) state.receipts.length=40;
}

export function market(day) {
  const rotation=['boards','parts','line','medical','wicks','oil'];
  const demand=rotation[(day-1)%rotation.length];
  const prices=Object.fromEntries(Object.entries(TRADE).map(([id,item])=>[
    id,item.price+(id===demand ? Math.max(1,Math.floor(item.price/2)) : 0)
  ]));
  return {demand,prices};
}
