// The signed chart tube occupies one ordinary cargo slot. A station clerk can pay
// its postage only when the tube actually enters the physical home warehouse.
const channels=[{x:-9,z:53},{x:17,z:52},{x:-14,z:61}];
const stages=['floating','lifting','aboard','paid','missed'];
const liftTime=5, reach=3.65, reward=14;
const receivers=new WeakMap();

export function restoreSeaMail(saved) {
  if(!saved || !Number.isSafeInteger(saved.day) || saved.day<2) return null;
  const stage=stages.includes(saved.stage)?saved.stage:'missed';
  return {day:saved.day,stage,announced:saved.announced===true,
    progress:stage==='lifting'&&Number.isFinite(saved.progress)?Math.max(0,Math.min(liftTime,saved.progress)):0};
}

export function bindSeaMail(engine,receipt) {
  const {campaign,expedition:e}=engine;
  if(campaign.day<2){e.seaMail=null;receivers.delete(e);return;}
  const log=campaign.outpost;
  if(log.seaMail?.day!==campaign.day) log.seaMail={day:campaign.day,stage:'floating',progress:0,announced:false};
  const index=((e.seed>>>0)%channels.length+(campaign.day-2)%channels.length)%channels.length;
  receivers.set(e,{engine,receipt});
  e.seaMail={state:log.seaMail,point:channels[index],id:'sea/post/'+campaign.day,
    expires:150+15*(campaign.day%3)};
}

export function visibleSeaMail(e) {
  const signal=e?.seaMail;
  return signal && (signal.state.stage==='floating'||signal.state.stage==='lifting') &&
    e.morning && e.elapsed<signal.expires ? signal : null;
}

export function chartSeaMail(e) {
  const signal=visibleSeaMail(e);
  if(!signal)return null;
  return {...signal.point,expires:signal.expires,title:'Аварийная почта',
    text:'Шквал сорвал почтовый тубус. Рыбаки пометили его полосатым буем. Подойдите малым ходом и удержите лодку рядом 5 с. '+
      'Одно место в трюме. Порт платит '+reward+' мон. за доставку. До смены прилива '+Math.ceil(signal.expires-e.elapsed)+' с.'};
}

export function mailJournal(e) {
  if(!e.seaMail)return null;
  const signal=chartSeaMail(e),stage=e.seaMail.state.stage;
  if(signal)return {id:e.seaMail.id,title:signal.title,text:signal.text};
  const text=stage==='aboard'?'Тубус поднят. Для оплаты доставьте схемы на склад домашнего причала.':
    stage==='paid'?'Схемы приняты портом. Почтовый сбор '+reward+' мон. проведён по кассовой книге.':
    'Прилив унёс тубус. Сегодня береговой дозор снял отметку.';
  return {id:e.seaMail.id,title:'Почтовая радиограмма',text};
}

function alongside(e,signal) {
  return e.afloat && !e.boat.mooredAt && Math.hypot(e.boat.x-signal.point.x,e.boat.z-signal.point.z)<=reach;
}

export function mailPrompt(e) {
  const signal=visibleSeaMail(e);
  if(!signal || !alongside(e,signal))return '';
  if(signal.state.stage==='lifting')return 'Подъём почты · '+Math.max(1,Math.ceil(liftTime-signal.state.progress))+' с · E — отпустить конец';
  if(Math.abs(e.boat.speed)>1.1)return 'Почтовый буй · сбавьте ход';
  if(e.cargo.length>=e.cargoSlots)return 'Почтовый буй · нужно свободное место в трюме';
  return 'E — поднять аварийную почту · 5 с у буя';
}

export function interactSeaMail(e) {
  const signal=visibleSeaMail(e);
  if(!signal||!alongside(e,signal))return null;
  const state=signal.state;
  if(state.stage==='lifting') {
    state.stage='floating';state.progress=0;
    return e.action('mailRelease',null,'Конец отпущен. Тубус остался у буя.');
  }
  if(Math.abs(e.boat.speed)>1.1 || e.cargo.length>=e.cargoSlots)return e.action('blocked',null,mailPrompt(e));
  state.stage='lifting';state.progress=0;
  return e.action('mailLift',null,'Конец зацеплен. Держите лодку у буя пять секунд.');
}

export function stepSeaMail(e,dt) {
  const signal=e.seaMail;
  if(!signal)return;
  const s=signal.state;
  if(s.stage!=='lifting'&&s.stage!=='floating')return;
  if(!visibleSeaMail(e)){s.stage='missed';s.progress=0;return;}
  if(!s.announced && e.afloat && !e.boat.mooredAt) {
    e.boatEvent('mailSignal','Радиодозор: шлюпка потеряла почту. Положение буя отмечено на карте M.',0);
    s.announced=true;
  }
  if(s.stage!=='lifting')return;
  if(!alongside(e,signal)||Math.abs(e.boat.speed)>1.35||e.cargo.length>=e.cargoSlots) {
    s.stage='floating';s.progress=0;
    e.boatEvent('mailRelease','Конец соскользнул: подойдите к почтовому бую снова.',0);
    return;
  }
  s.progress+=dt;
  if(s.progress+1e-8<liftTime)return;
  s.stage='aboard';s.progress=0;
  e.cargo.push({id:signal.id,kind:'chart',count:1,title:'Почтовый тубус со схемами'});
  e.boatEvent('mailAboard','Почтовый тубус в трюме. В порту примут схемы и выплатят '+reward+' мон.',0);
}

export function receiveSeaMail(e,item,amount) {
  const signal=e.seaMail;
  if(!signal||signal.state.stage!=='aboard'||item?.id!==signal.id||item.kind!=='chart'||amount!==1)return false;
  const {engine,receipt}=receivers.get(e), c=engine.campaign;
  if(c.phase!=='sailing'||c.day!==signal.state.day || (e.boat.mooredAt!=='home' && !(engine.mode==='WALK' && e.player.zone==='home')))return false;
  signal.state.stage='paid';
  const paid=Math.min(reward,Number.MAX_SAFE_INTEGER-c.balance);
  c.balance+=paid;c.outpost.revision++;
  receipt(c.outpost,c.day,paid,'Почтовый сбор · схемы доставлены');
  e.boatEvent('mailPaid','Почта доставлена · +'+paid+' мон. в кассу.',0);
  return true;
}
