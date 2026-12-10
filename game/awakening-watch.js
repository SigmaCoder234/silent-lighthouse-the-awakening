import {advanceAwakening, finishStory, radioFor} from './awakening-story.js';
import {launchFinale, stepFinale, syncFinalIsland} from './awakening-finale.js';
import {openStoryDebrief} from './awakening-journal.js';

const reveal=[
  'Маяк всем постам. Волна пропала. Слышите низкий тон?',
  'Оружейная в эфире. Тень идёт вверх. Смотрите за внешние буи.',
  'Это не мель. На спине — скалы, мачта и целый берег.',
  'Частота паразита исходит из руин. Курс отмечен в журнале.'
];
export function watchCamera(g) {
  const c=g.campaign,e=g.expedition;
  if(g.mode==='DEBRIEF' && c?.story?.ending) {
    const kind=c.story.ending.kind;
    const duration=g.homecomingStarted===undefined ? 1 : Math.min(1,(g.clock-g.homecomingStarted)/8);
    const t=(g.renderer?.bob??g.ui?.settings?.bob)===0 ? 1 : duration*duration*(3-2*duration);
    const x=13-5*t, z=39-6*t, y=2.2+.65*t;
    // The empty berth remains in frame for losses. A safe return ends looking up at the lamp.
    const target=kind==='dark' ? {x:2,y:1.1,z:16} : {x:0,y:kind==='best'?9:6,z:0};
    return {x,y:y-1.65,z,yaw:Math.atan2(x-target.x,z-target.z),
      pitch:Math.atan2(target.y-y,Math.hypot(x-target.x,z-target.z)),watchShot:true};
  }
  if(!g.watchingRise || g.mode!=='EXPEDITION' || !c?.story?.awakened) return null;
  const rise=c.story.rise;
  if(rise<1) g.watchFullAt=undefined;
  else g.watchFullAt??=g.clock;
  if(e.afloat || g.input.held.size || g.input.lookX || g.input.lookY ||
    Math.abs(e.player.yaw-g.watchYaw)>.001 || Math.abs(e.player.pitch-.03)>.001 ||
    g.interfaceOpen || g.clock-g.watchFullAt>=3.2) {
    g.watchingRise=false;g.watchFullAt=undefined;return null;
  }
  // From the western quarter the nearest flipper breaks the water separately from the ruins.
  // The lens reaches its mark before the highest rocks clear the sea and holds there.
  const t=(g.renderer?.bob??g.ui?.settings?.bob)===0 ? 1 : Math.min(1,rise/.85);
  const glide=t*t*(3-2*t);
  const x=18+12*glide,z=62+13*glide,eye=3.0+6.6*glide;
  const targetX=72+9*glide,targetZ=94+10*glide,targetY=.35+2.35*glide;
  return {x,y:eye-1.65,z,yaw:Math.atan2(x-targetX,z-targetZ),
    pitch:Math.atan2(targetY-eye,Math.hypot(targetX-x,targetZ-z)),watchShot:true,watchRise:rise};
}
function transmit(g,text,sound='bell') {
  g.expeditionNotice={text,until:g.clock+7};
  g.ui?.caption(text);
  if(g.watchingRise && typeof document!=='undefined') {
    const channel=document.querySelector('#dawn-radio p');
    if(channel)channel.textContent=text;
  }
  g.survival?.audioCue(sound,g.survivalPlayer(),.58,text);
}
const emergenceCalm={windX:0,windZ:0,strength:.04,rain:0,label:'Затишье перед подъёмом'};
const homeCalm={windX:0,windZ:0,strength:.07,rain:0,label:'Тихий рассвет'};
const frontCalls=[
  'Маяк, это мастерская. Волна идёт поперёк ветра. Выйдите на причал, посмотрите в сторону северного фарватера.',
  'Смотритель на связи. В полосе дождя три зелёных гребня. Буй на карте один.',
  'Лоцманская служба. Держите малый ход в перекрёстной зыби. Чужой сигнал пробивается сквозь наш.',
  'Последняя вахта. Огни снова на том же пеленге. Ветер развернуло, а гребни держатся на месте.'
];
export function holdStoryWeather(g) {
  const c=g.campaign,e=g.expedition,story=c?.story;
  const index=(c?.day??0)-16;
  if(index>=0 && index<4 && e.morning && story && !story.awakened && !story.ending){
    const age=e.elapsed-(52-index*6), duration=37+index*5;
    if(age>=0 && age<duration){
      e.signalFront=Math.min(1,age/6,(duration-age)/9);
      const band='cross-sea-'+index;
      if(g.weatherBand!==band){
        e.setWeather({windX:index%2?.51:-.49,windZ:.37,strength:.87+index*.024,
          rain:.76+index*.045,label:'Перекрёстный шквал · северный фарватер'});
        g.weatherBand=band;
        transmit(g,frontCalls[index],'static');
      }
      return true;
    }
  }
  if(e.signalFront)e.signalFront=0;
  if(!story || !e.morning) return false;
  const returned=story.ending && e.boat.mooredAt==='home' && e.elapsed<55;
  const rising=c.day===20 && !story.ending && !story.run &&
    ((story.awakened && story.rise<1) || e.elapsed<30);
  if(!returned && !rising)return false;
  const band=returned?'homecoming':'awakening';
  if(g.weatherBand!==band){
    e.setWeather?.(returned?homeCalm:emergenceCalm);
    g.weatherBand=band;
  }
  return true;
}
export function beginFinalVoyage(g) {
  const c=g.campaign,e=g.expedition;
  if(c.story.run || c.story.ending || c.story.rise<1) return 'Экспедиция сейчас недоступна.';
  if(e.boat.mooredAt!=='home' || e.afloat || !(g.mode==='WALK' || (e.player.zone==='home' && e.nearBoat())))
    return 'Начните выход из маяка или с домашнего причала, до посадки.';
  if(!c.captureRun(g) || !c.anchorFinale() || !g.writeCheckpoint())
    return c.storageNotice || 'Не удалось сохранить подготовку к выходу.';
  if(!launchFinale(g)) return 'Проверьте швартовку на домашнем причале.';
  g.saveVoyage();g.ui.closeOverlay();
  transmit(g,'Финальный рейс открыт. Садитесь в лодку, отвяжите фал и следуйте по курсу.');
  return '';
}

export function replayFinalVoyage(g) {
  if(!g.campaign.retryFinale()) return;
  document.getElementById('screen-awakening').hidden=true;
  g.startExpedition({atBoard:true});
  g.writeCheckpoint();
  transmit(g,'Восстановлена подготовка на маяке. Состав и припасы можно изменить.');
}

export function tickStory(g,dt) {
  const c=g.campaign,s=c?.story,e=g.expedition;
  if(!s || !g.expeditionStarted || !g.isActiveMode() || g.paused || g.interfaceOpen || !(dt>0)) return;
  s.stats.seconds+=dt;
  if(!s.ending && s.announcedDay!==c.day) {
    s.announcedDay=c.day;
    if(c.day>1 && c.day!==20) transmit(g,radioFor(c.day).join(' · '));
  }
  const priorBeat=Math.floor(s.rise*3);
  const change=advanceAwakening(c,dt);
  if(change==='start') {
    // At a fresh dawn the keeper goes out onto the home pier for the radio call.
    // A migrated offshore voyage retains its vessel and position.
    if(g.mode==='WALK' && e.morning && e.elapsed<3 && e.boat.mooredAt==='home') {
      g.leaveLighthouse();
      const pier=e.dockById('home').foot;
      Object.assign(e.player,pier,{y:.9,zone:'home',yaw:Math.atan2(pier.x-94,pier.z-104),pitch:.03});
      g.watchingRise=true;g.watchYaw=e.player.yaw;
    }
    holdStoryWeather(g);
    transmit(g,reveal[0],'below');
    g.saveVoyage();
  }
  if(s.awakened && s.rise>0 && s.rise<1) syncFinalIsland(g);
  const beat=Math.floor(s.rise*3);
  if(beat>priorBeat) {
    transmit(g,reveal[beat],beat===3?'bell':'creak');
    g.saveVoyage();
  }
  const status=s.run?.status;
  if(!status) {if(change==='risen')syncFinalIsland(g);return;}
  const phase=s.run.boss?.phase;
  const event=stepFinale(g,dt);
  if(event?.type==='home' || s.run.status==='returned') {
    c.setWorldDelta(e.worldDelta());
    const outcome=finishStory(c,event??s.run.evacuation,g.world.beam.lampOn || g.world.beam.storage>0);
    if(outcome) {
      // The homecoming retains the real pier behind the results panel.
      e.morning=true;e.elapsed=0;e.setWeather({windX:0,windZ:0,strength:.07,rain:0,label:'Тихий рассвет'});
      e.player.yaw=.1;e.player.pitch=.08;
      g.saveVoyage();openStoryDebrief(g,false,true);
    }
    return;
  }
  if(event?.type==='failed' || s.run.status==='failed') {
    g.saveVoyage();openStoryDebrief(g,true);return;
  }
  if(s.run.status!==status || phase!==s.run.boss?.phase || g.clock>=(g.nextStorySave??0)) {
    g.nextStorySave=g.clock+25;
    g.saveVoyage();
  }
}
