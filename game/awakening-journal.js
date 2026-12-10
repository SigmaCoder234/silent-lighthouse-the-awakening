import {chapterFor, dispatchesFor, COMMISSIONS, claimCommission, FIELD_RECORDS} from './awakening-story.js';
import {CREW} from './outpost-catalog.js';

const make = (tag,text,className) => {
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  if(className) node.className=className;
  return node;
};
function action(label,fn,disabled=false) {
  const button=make('button',label);
  button.type='button';button.disabled=disabled;button.addEventListener('click',fn);
  return button;
}
const endings={
  best:['Все огни дома','На рассвете вахтенный пересчитал людей дважды. Все на причале. Там, где стоял остров, осталась полоса тёплой воды.'],
  normal:['Свободный фарватер','Берег медленно ушёл под воду. Старый передатчик умолк, и впервые за двадцать вахт никто не ответил из глубины.'],
  dark:['Имена на переборке','Лодка добралась до маяка. У причала оставили огонь для тех, кого не удалось вернуть. Море больше не повторяло их голоса.']
};
const names=roles=>roles.map(role=>CREW[role]?.name??role).join(', ');

function embarkationRoster(outpost) {
  const chosen=Object.entries(outpost.workers).filter(([,w])=>w.field?.selected && w.field.health>0 && w.field.result!=='missing');
  const box=make('section',undefined,'story-roster');
  box.append(make('h4','К выходу готовы'));
  if(!chosen.length) {
    box.append(make('p','Ольм выходит один. У опор и ядра придётся работать без прикрытия.'));
    return box;
  }
  const supplies=chosen.map(([,w])=>w.field);
  box.append(make('p',names(chosen.map(([role])=>role))),
    make('p','Карабины '+supplies.filter(f=>f.weapon==='carbine').length+' · патроны '+supplies.reduce((n,f)=>n+f.ammo,0)+
      ' · бронежилеты '+supplies.filter(f=>f.armor).length+' · перевязки '+supplies.reduce((n,f)=>n+f.medical,0)));
  if(supplies.some(f=>f.weapon==='carbine'&&!f.ammo))box.append(make('small','У стрелка пустой патронташ. Патроны выдаются в лавке.'));
  if(supplies.every(f=>!f.medical))box.append(make('small','У группы нет перевязок. Тяжелораненых придётся вести к сходням.'));
  return box;
}

export function writeStoryJournal(log) {
  const g=log.game,c=g.campaign,s=c.story,e=g.expedition,chapter=chapterFor(c.day);
  const atHome=e.boat.mooredAt==='home' && !e.afloat && (g.mode==='WALK' || (g.mode==='EXPEDITION' && e.nearBoat()));
  const signature=[c.day,s.commissions.join(),s.awakened,s.rise===1,s.run?.status,s.ending?.kind,
    e.notes.size,e.visited.size,c.owned.length,c.outpost.upgrades.length,c.outpost.revision,atHome].join('|');
  if(log.key===signature) return;
  log.key=signature;
  const root=document.getElementById('story-folio');
  const plot=make('div',undefined,'story-entry');
  const date=c.day<=20?'Вахта '+String(c.day).padStart(2,'0')+' / 20':'Вахта '+c.day+' · после Пробуждения';
  plot.append(make('p',date,'story-date'),make('h3',chapter.name),
    make('p',s.ending?endings[s.ending.kind][1]:chapter.aim));
  if(c.day>=16 && !s.run && !s.ending)plot.append(embarkationRoster(c.outpost));
  if(s.awakened && !s.ending) {
    const already=Boolean(s.run);
    plot.append(action(already?'Курс к месту высадки':'Начать финальную экспедицию',()=>{
      if(already) {e.destination='abyss:pier';log.note('Курс проложен к Острову Пробуждения.');return;}
      const message=g.beginFinalVoyage();
      if(message) log.note(message);
    },s.rise<1 || (!already&&!atHome)));
    if(!already) plot.append(make('small',atHome?'Состав и снаряжение выбираются в портовом реестре. Перед выходом будет сохранена контрольная точка.':'Для выхода вернитесь к лодке у домашнего причала.'));
  }
  const tasks=make('div',undefined,'story-orders');
  for(const order of COMMISSIONS.filter(o=>c.day>=o.day)) {
    const claimed=s.commissions.includes(order.id);
    const card=make('section');card.append(make('h4',order.name),make('p',order.task),
      action(claimed?'Оплачено':('Сдать донесение · '+order.pay+' мон.'),()=>{
        const result=claimCommission(c,order.id,e.worldDelta());
        if(result.ok) log.note('Порт принял донесение. +'+result.pay+' мон. · '+g.saveVoyage());
      },claimed || !order.ready(c,e.worldDelta())));
    tasks.append(card);
  }
  const notes=dispatchesFor(c.day), calendar=make('nav',undefined,'watch-calendar');
  calendar.setAttribute('aria-label','Календарь радиовахт');
  const channel=make('article',undefined,'radio-message');
  channel.setAttribute('aria-live','polite');
  function tune(day) {
    const note=notes[day-1];
    for(const button of calendar.children)button.setAttribute('aria-pressed',String(Number(button.value)===day));
    channel.replaceChildren(make('small','Вахта '+String(day).padStart(2,'0')+' · '+note.source),make('p',note.text));
  }
  for(let day=1;day<=20;day++) {
    const b=action(String(day).padStart(2,'0'),()=>tune(day),day>notes.length);
    b.value=String(day);b.setAttribute('aria-label','Вахта '+day+(day<=notes.length?' · '+notes[day-1].source:' · впереди'));
    calendar.append(b);
  }
  tune(notes.length);
  const archives=Object.entries(FIELD_RECORDS).filter(([id])=>e.notes.has(id));
  const papers=make('div',undefined,'story-orders');
  if(archives.length) {
    papers.append(make('h3','Архив пропавшей экспедиции'));
    for(const [,record] of archives) {
      const item=make('section');item.append(make('h4',record.title),make('p',record.text));papers.append(item);
    }
  }
  root.replaceChildren(plot,make('h3','Радиожурнал'),calendar,channel,tasks,papers);
}

export function openStoryDebrief(g,failed=false,arrival=false) {
  const screen=document.getElementById('screen-awakening'),c=g.campaign,result=c.story.ending;
  if(!screen || (!failed&&!result)) return;
  g.mode='DEBRIEF';g.input.clearHeld();g.input.releaseLock();g.setPaused(false);
  g.ui.closeOverlay();g.hud.showScreen('none');
  screen.hidden=false;
  const body=document.getElementById('awakening-result-body');
  screen.classList.toggle('homecoming',arrival);
  if(arrival) {
    g.homecomingStarted=g.clock;
    const voice=result.kind==='best'?'Порт, это вахтенный. Пересчитал ещё раз. Все дома.':
      result.kind==='dark'?'Оставьте лампу у сходней. До следующей вахты пусть горит.':
      'Маяк, принимаете? Фарватер чист. Идём домой.';
    const showResults=()=>{
      if(g.mode!=='DEBRIEF' || screen.hidden || !screen.classList.contains('homecoming'))return;
      clearTimeout(g.homecomingTimer);
      openStoryDebrief(g);
    };
    const next=action('К итогам кампании',showResults);
    body.replaceChildren(make('p','Причал маяка · рассвет','story-date'),make('h1',endings[result.kind][0]),
      make('p',voice,'homecoming-radio'),next);
    g.homecomingTimer=setTimeout(showResults,8500);
    next.focus();
    return;
  }
  delete g.homecomingStarted;
  const title=failed?'Связь с группой потеряна':endings[result.kind][0];
  const grades={best:'Лучший финал',normal:'Обычный финал',dark:'Мрачный финал'};
  body.replaceChildren(make('p',failed?'Финальная экспедиция':grades[result.kind]+' · утро на маяке','story-date'),
    make('h1',title),make('p',failed?'На маяке осталась запись, сделанная перед выходом. Можно изменить состав, пополнить запасы и выйти снова.':endings[result.kind][1]));
  if(!failed) {
    const stats=result.stats,table=make('dl',undefined,'story-stats');
    for(const [label,value] of [
      ['Прожито дней',result.day],['Время в игре',Math.floor(stats.seconds/60)+' мин'],
      ['Рейсы',stats.expeditions],['Острова',result.islands],['Контракты',stats.contracts],
      ['Заработано',stats.earned+' мон.'],['Нанято за кампанию',stats.hired],['Вышли в рейс',result.participants],
      ['Вернулись',result.rescued.length],['Спасено раненых',result.saved.length],['Потери',result.missing.length],
      ['Побеждено существ',stats.kills],['Улучшения',result.upgrades],['Израсходовано снаряжения',stats.gearUsed]
    ]) table.append(make('dt',label),make('dd',String(value)));
    body.append(table);
    if(result.rescued.length)body.append(make('p','На причале — '+names(result.rescued)));
    if(result.missing.length)body.append(make('p','Не вернулись — '+names(result.missing)));
  }
  const controls=make('div',undefined,'story-actions');
  if(c.story.anchor) controls.append(action('Вернуться к подготовке',()=>g.replayFinalVoyage()));
  if(!failed) {
    controls.append(action('Продолжить свободное плавание',()=>{
      c.story.freeplay=true;c.story.run=null;screen.hidden=true;
      g.startExpedition({atBoard:true,resume:false});g.saveVoyage();
    }),action('Начать новую кампанию',()=>{
      c.startNewCampaign();g.writeCheckpoint();screen.hidden=true;g.startExpedition({atBoard:true,resume:false});
    }));
  }
  controls.append(action('Главное меню',()=>{screen.hidden=true;g.toMenu();}));
  body.append(controls);controls.querySelector('button')?.focus();
}
