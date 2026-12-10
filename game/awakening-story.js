import {ARCHIPELAGO_IDS} from './archipelago.js';

// The watch counter is the campaign clock. Optional salvage commissions never gate the radio story.
const chapters = [
  {from:1, id:'survival', name:'Первая вахта', aim:'Освойте причал, возьмите заказ и доставьте груз до заката.'},
  {from:6, id:'signal', name:'Чужая частота', aim:'Проверьте записи на островах. Сверьте услышанное с журналом радиорубки.'},
  {from:11, id:'warning', name:'Предупреждение', aim:'Доставьте схемы и детали. Соберите команду и подготовьте лодку к дальнему рейсу.'},
  {from:16, id:'preparation', name:'Последние приготовления', aim:'Выдайте людям оружие, патроны и перевязки. Оставьте топливо на обратную дорогу.'},
  {from:20, id:'awakening', name:'Пробуждение', aim:'На карте появился Остров Пробуждения. Проверьте отряд и назначьте выход в журнале.'},
];
const radio = [
  ['Портовая контора','Маяк снова в работе. До темноты проверьте лодку. В конторе ждёт первый заказ.'],
  ['Рыбацкий канал','Под Сосновым прошёл чёрный вал. Сети целы, хотя вода поднялась до самой палубы.'],
  ['Журнал смены','Из лазарета пришла несущая без позывных. На берегу ещё должны храниться записи дежурного.'],
  ['Вахтенный','Море гладкое, а швартов тянет ко дну. Это уже второй раз за неделю.'],
  ['Оружейная','Сухие патроны храним под прилавком. Если берёшь людей, не забудь про их снаряжение.'],
  ['Неизвестный передатчик','…экспедиция «Нерпа»… глубина меняется… берег движется вместе с нами…'],
  ['Радиорубка','Частота совпала с журналом лазарета. Нужны две полевые записи — любые, где можно сверить почерк смены.'],
  ['Лоцман','За полосой буёв видели спину. Катер не задело. Шкипер говорит, что под нами шла целая отмель.'],
  ['Архив экспедиции','Сутки тринадцатые. Мы поставили бур на камень. На следующем отливе след от бура затянулся.'],
  ['Оператор маяка','В эфире два ритма. Один редкий и глубокий. Второй быстрее, будто отвечает из-под скал.'],
  ['Предупреждение порта','Скалы растут на спине живого носителя. Более быстрый сигнал идёт от организма внутри руин.'],
  ['Мастерская','На Волнорезе сохранились детали приводов. Корабельная схема поможет проложить обратный фарватер.'],
  ['Архив экспедиции','Оболочка не поддавалась, пока работали боковые узлы. Когда один погас, в панцире открылась щель.'],
  ['Смотритель','Людей можно брать всех. Каждому нужен приказ и место в шлюпке. Проверь их в портовой конторе.'],
  ['Оружейная','Не всё решает выстрел. При остановке узлов оставьте кому-нибудь прикрывать отход.'],
  ['Лоцман','Подъём ожидается на двадцатом рассвете. И после него можно закончить ремонт и только тогда выйти.'],
  ['Радиорубка','В старой записи перед каждым ударом слышен один низкий тон. Ищите сухое место за границей вспышки.'],
  ['Медицинский пост','У пирса нужен сборный пункт. Сначала найдите раненых, потом отдавайте приказ на отход.'],
  ['Последняя вахта','Буй лёг на бок. Течение остановилось. До рассвета оставляем частоту открытой.'],
  ['Аварийный канал','Поднимается берег. Сигнал паразита идёт из центральных руин. Координаты переданы на лоцманский планшет.'],
];

export function chapterFor(day) { return chapters.findLast(chapter => day >= chapter.from) ?? chapters[0]; }
export function dispatchesFor(day) {
  return radio.slice(0, Math.max(1,day)).map(([source,text],i) => ({day:i+1,source,text}));
}
export const radioFor = day => radio[Math.min(Math.max(1,day),radio.length)-1];

export const FIELD_RECORDS = {
  'pine/fish-letter':{title:'Письмо с кордона',text:'«Миша, у нас оторвался якорь. Тот остров на рассвете был южнее. Я перепроверил буссоль и не стал спорить с капитаном». К письму пришита чешуйка чёрного камня.'},
  'quarantine/radio-pass':{title:'Плёнка Н-04',text:'На обороте пеленга спрятана запись врача. «Когда под нами проходит большой пульс, вода спокойна. Только второй ритм заставляет больных вставать и идти к двери». '},
  'breakwater/fort-watch':{title:'Поправка к вахтенному журналу',text:'«Это не скала. Мы стоим у него на спине. Второе существо пустило три питающих корня под панцирь. Перережьте их, когда отступит первая волна». Ниже — три круга у северного разлома.'},
};

const statKeys=['seconds','expeditions','earned','contracts','hired','kills','gearUsed'];
const count = n => Number.isFinite(n) ? Math.min(Number.MAX_SAFE_INTEGER,Math.max(0,n)) : 0;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
function validEncounter(b) {
  return object(b) && [1,2,3].includes(b.phase) && Number.isFinite(b.health) &&
    [b.age,b.phaseAge,b.next,b.waves,b.serial].every(Number.isFinite) &&
    Array.isArray(b.sources) && b.sources.length===3 && b.sources.every(Number.isFinite) &&
    Array.isArray(b.adds) && b.adds.every(a=>object(a) && typeof a.id==='string' && Number.isFinite(a.health)) &&
    (!b.hazard || Number.isFinite(b.hazard.remaining));
}
export function validStory(s) {
  if(s==null)return true; // Older v3 campaigns predate the radio story.
  if(!object(s) || s.version!==1 || !Number.isFinite(s.rise) || s.rise<0 || s.rise>1)return false;
  const r=s.run;
  if(r) {
    if(!['voyage','landing','ruins','arena','evacuation','returning','returned','failed'].includes(r.status))return false;
    if(r.status==='ruins' && !validEncounter(r.skirmish))return false;
    if(['arena','evacuation'].includes(r.status) && !validEncounter(r.boss))return false;
    if(['returning','returned'].includes(r.status) &&
      !(Array.isArray(r.evacuation?.rescued) && Array.isArray(r.evacuation?.missing)))return false;
  }
  const end=s.ending;
  return !end || (['best','normal','dark'].includes(end.kind) && object(end.stats) &&
    [end.rescued,end.missing,end.saved].every(Array.isArray) && Number.isSafeInteger(end.day));
}
export function restoreStory(saved) {
  const s=object(saved)?saved:{};
  return {version:1, awakened:s.awakened===true, rise:s.awakened===true ? Math.min(1,count(s.rise)) : 0,
    commissions:[...new Set((Array.isArray(s.commissions)?s.commissions:[]).filter(id=>COMMISSIONS.some(c=>c.id===id)))],
    stats:Object.fromEntries(statKeys.map(key=>[key,count(s.stats?.[key])])),
    run:object(s.run) ? structuredClone(s.run) : null,
    anchor:object(s.anchor) && !s.anchor.story?.anchor ? structuredClone(s.anchor) : null,
    ending:object(s.ending) && ['best','normal','dark'].includes(s.ending.kind) ? structuredClone(s.ending) : null,
    freeplay:s.freeplay===true, announcedDay:count(s.announcedDay)};
}

export function advanceAwakening(campaign,dt) {
  const story=campaign.story;
  if(campaign.day<20 || story.ending) return null;
  if(!story.awakened) {story.awakened=true;story.rise=0;return 'start';}
  if(story.rise>=1) return null;
  story.rise=Math.min(1,story.rise+Math.max(0,dt)/20);
  return story.rise===1 ? 'risen' : null;
}

export const COMMISSIONS=[
  {id:'signal',day:6,name:'Почерк экспедиции',task:'Найдите две записи в постройках архипелага.',pay:28,
    ready:(_campaign,delta)=>new Set(delta.notes).size>=2},
  {id:'survey',day:11,name:'Три пеленга',task:'Побывайте на Сосновом, Карантинном и Волнорезе.',pay:42,
    ready:(_campaign,delta)=>['pine','quarantine','breakwater'].every(zone=>(delta.visited??[]).some(id=>id===zone||id.startsWith(zone+':')))},
  {id:'outfit',day:16,name:'Резерв береговой службы',task:'Подготовьте хотя бы одно улучшение лодки или базы и наймите работника.',pay:36,
    ready:c=>c.owned.length+c.outpost.upgrades.length>0 && Object.keys(c.outpost.workers).length>0},
];
export function claimCommission(campaign,id,delta) {
  const c=COMMISSIONS.find(entry=>entry.id===id);
  if(!c || campaign.day<c.day || campaign.story.commissions.includes(id) || !c.ready(campaign,delta)) return {ok:false};
  campaign.story.commissions.push(id);
  campaign.balance+=c.pay;campaign.story.stats.earned+=c.pay;campaign.story.stats.contracts++;
  return {ok:true,pay:c.pay};
}

export function finishStory(campaign,evacuation,lighthouseWorking=true) {
  const s=campaign.story;
  if(s.ending) return s.ending;
  if(s.run?.status!=='returned' || !evacuation) return null;
  const rescued=[...new Set(evacuation.rescued??[])], missing=[...new Set(evacuation.missing??[])];
  const participants=rescued.length+missing.length;
  const allPresent=participants>0 && Object.keys(campaign.outpost.workers).every(role=>rescued.includes(role));
  const kind=missing.length && missing.length*2>=participants ? 'dark' :
    !missing.length && allPresent && lighthouseWorking ? 'best' : 'normal';
  s.ending={kind,day:campaign.day,participants,rescued,missing,saved:[...(evacuation.saved??[])],
    islands:[...ARCHIPELAGO_IDS,'abyss'].filter(island=>campaign.worldDelta.visited.some(id=>
      id===island || id.startsWith(island+':') || id.startsWith(island+'/'))).length,
    upgrades:campaign.owned.length+campaign.outpost.upgrades.length,
    stats:{...s.stats,gearUsed:s.stats.gearUsed+(campaign.outpost.squadConsumption||0)}};
  return s.ending;
}
