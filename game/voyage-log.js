import { BASE_MODULES } from './base-workshop.js';
import { islandMissionStatus } from './island-missions.js';
import { HOME, RESOURCE_DEFS } from './expedition.js';
import { writeStoryJournal } from './awakening-journal.js';

const labels = { oil:'Масло', wicks:'Фитили', boards:'Доски', parts:'Детали', line:'Трос', chart:'Схемы', medical:'Перевязка' };
const nameOf = item => item && !item.kind ? (item.title || item.name || 'Ключ от помещения') : item ? (RESOURCE_DEFS[item.kind]?.label || item.kind)+' × '+item.count : 'Свободно';
const el = (tag,text) => {const node=document.createElement(tag);node.textContent=text;return node;};
const button = (text, click, disabled=false) => {
  const b=el('button',text);b.type='button';b.disabled=disabled;b.addEventListener('click',click);return b;
};
function row(title, detail, action) {
  const li=el('li',''), block=el('div','');
  block.append(el('strong',title),el('span',detail));li.append(block);
  if(action)li.append(action);
  return li;
}

export class VoyageLog {
  constructor(game) {
    this.game=game;
    this.tab='course';
    this.status=document.getElementById('voyage-status');
    this.tabs=document.querySelectorAll('[data-log-tab]');
    this.tabs.forEach(b=>b.addEventListener('click',()=>this.switchTab(b.dataset.logTab)));
    document.getElementById('log-save').addEventListener('click',()=>this.note(game.saveVoyage()));
    document.getElementById('log-home').addEventListener('click',()=>this.setDestination(HOME));
    this.switchTab('course');
  }
  switchTab(name) {
    this.tab=name;
    for(const b of this.tabs)b.setAttribute('aria-pressed',String(b.dataset.logTab===name));
    for(const panel of document.querySelectorAll('[data-log-page]'))panel.hidden=panel.dataset.logPage!==name;
    this.key='';
    this.status.textContent='';
    this.update();
  }
  note(text) {this.status.textContent=text;this.key='';this.update();}
  setDestination(dock) {
    this.game.expedition.destination=dock.id;
    this.note('Проложен курс · '+(dock.label||dock.name));
  }
  update() {
    const g=this.game,e=g.expedition;
    if(g.ui?.overlay!=='map' || !g.expeditionStarted)return;
    if(this.tab==='story') {writeStoryJournal(this);return;}
    const stores=g.stock(), atPier=g.mode==='EXPEDITION' && e.boat.mooredAt==='home' && (e.afloat||e.nearBoat());
    const atBase=atPier || (g.mode==='WALK' && (g.world.keeper.isOn(1)||g.world.keeper.isOn(2)));
    const missions=e.islands.map(island=>islandMissionStatus(e,island.id) ?? {
      title:'Остров Пробуждения',objective:'Пришвартуйтесь у чёрной гряды.',hint:'От места сбора следуйте по огням лагеря к руинам.',
      risk:'Путь домой начинается у той же лодки.',upgrade:''});
    const signature=JSON.stringify([this.tab,e.destination,missions,stores,e.carried,e.pocket,e.cargo,g.campaign.installed,g.campaign.owned,e.boatStatus(),atPier,atBase,e.nearBoat(),g.campaign.routeProgress]);
    if(signature===this.key)return;
    this.key=signature;
    if(this.tab==='course'){
      const chosen=e.dockById(e.destination);
      document.getElementById('log-course').textContent=chosen?'Курс · '+(chosen.label||chosen.name):'Выберите место высадки';
      document.getElementById('voyage-routes').replaceChildren(...e.islands.map((i,n)=>{
        const m=missions[n], d=Math.round(Math.hypot(i.dock.boat.x-HOME.boat.x,i.dock.boat.z-HOME.boat.z));
        const li=row(i.name+' · '+d+' м',m.title+' · '+m.objective+'\n'+m.hint+'\n'+m.risk+' '+m.upgrade,button(e.destination===i.dock.id?'Выбран':'Проложить курс',()=>this.setDestination(i.dock),e.destination===i.dock.id));
        li.dataset.island=i.id;return li;
      }));
      return;
    }
    const list=document.getElementById(this.tab==='gear'?'voyage-gear':'voyage-work');
    if(this.tab==='gear'){
      const entries=[row('В руках',nameOf(g.heldCargo()),null)];
      const canMove=e.nearBoat() && !e.afloat && g.mode==='EXPEDITION';
      e.pocket.forEach((v,i)=>{
        const controls=el('div','');
        if(v?.kind){
          controls.className='cargo-actions';
          controls.append(button('В руки',()=>this.toHand(i),!!g.heldCargo()||e.afloat));
          if(canMove)controls.append(button('В трюм',()=>this.transfer('pocket',i),e.cargo.length>=e.cargoSlots));
        }
        entries.push(row('Карман '+(i+1),nameOf(v),controls));
      });
      e.cargo.forEach((v,i)=>entries.push(row('Трюм '+(i+1),nameOf(v),button('В руки',()=>this.transfer('hold',i),!canMove||!!g.heldCargo()))));
      entries.push(row('Трюм · '+e.cargo.length+' / '+e.cargoSlots,'У борта можно переложить груз. На причале маяка F выгружает его на склад.',null));
      entries.push(row('Склад маяка',Object.entries(stores).map(([k,v])=>labels[k]+' '+Number(v.toFixed(1))).join(' · '),null));
      list.replaceChildren(...entries);
    }else{
      const progress=g.campaign.routeProgress;
      const rows=[row('Береговая сеть · '+progress.completed+' / '+progress.total,progress.active?'Фарватер открыт. Можно продолжать свободные рейсы.':progress.stops.map(s=>s.label+(s.delivered?' ✓':'')).join(' · '),null)];
      for(const module of BASE_MODULES){
        const s=g.campaign.moduleStatus(module.id,stores,e.cargo.length);
        const b=button(s.label||'Собрать',()=>this.fit(module.id,s.action),!atBase||!s.canBuy);
        b.dataset.module=module.id;
        rows.push(row(module.label,[module.description,s.requirements,atBase?s.reason:'Доступно на нижних этажах маяка или у домашнего причала'].filter(Boolean).join(' · '),b));
      }
      rows.push(row('Судовое обслуживание',e.boatStatus()+' · у домашнего причала',null));
      rows.push(row('Топливо','До 1 л масла со склада',button('Заправить',()=>this.service('fuel'),!atPier)));
      rows.push(row('Заплата','1 деталь со склада',button('Починить корпус',()=>this.service('repair'),!atPier)));
      list.replaceChildren(...rows);
    }
  }
  fit(id, action) {
    const g=this.game,e=g.expedition;
    const atPier=g.mode==='EXPEDITION'&&e.boat.mooredAt==='home'&&(e.afloat||e.nearBoat());
    if(!atPier && !(g.mode==='WALK'&&(g.world.keeper.isOn(1)||g.world.keeper.isOn(2))))return this.note('Вернитесь в мастерскую маяка');
    const result=g.campaign.fitAtBase(id,g.stock(),action,e.cargo.length);
    if(!result.ok)return this.note(result.message);
    g.applyStock(result.stores);e.applyBoatEffects(result.effects);
    const saved=g.saveVoyage();
    this.note(result.message+' · '+saved);
  }
  service(kind) {
    const g=this.game,stock=g.stock(),e=g.expedition;
    if(g.mode!=='EXPEDITION')return this.note('Подойдите к лодке у причала');
    const code=e.serviceBoat(kind,stock);
    if(code!=='blocked')g.applyStock(stock);
    this.note(e.lastAction.text);
  }
  toHand(index) {
    const g=this.game,e=g.expedition,item=e.pocket[index];
    if(e.afloat||g.heldCargo()||!item?.kind)return;
    e.carried=item;e.pocket[index]=null;
    this.note('В руках · '+nameOf(item)+' · G положить на землю');
  }
  transfer(from,index) {
    const g=this.game,e=g.expedition;
    if(g.mode!=='EXPEDITION'||!e.nearBoat()||e.afloat)return;
    if(from==='hold'){
      if(g.heldCargo()||!e.takeCargo(index))return;
    }else{
      const item=e.pocket[index];
      if(!item?.kind||e.cargo.length>=e.cargoSlots)return;
      e.cargo.push(item);e.pocket[index]=null;
    }
    this.note('Груз переложен');
  }
}
