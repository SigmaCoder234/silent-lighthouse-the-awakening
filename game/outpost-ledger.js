import { outpostAction, outpostView } from './outpost-operations.js';

const sectionInfo={
  shop:{title:'Склад снаряжения',icon:'case'}, contracts:{title:'Судовые поручения',icon:'paper'},
  trade:{title:'Приёмная ведомость',icon:'scales'}, crew:{title:'Штатная книга',icon:'crew'},
  squad:{title:'Подготовка отряда',icon:'crew'},
  upgrades:{title:'Оборудование станции',icon:'gear'}, accounts:{title:'Кассовая книга',icon:'book'},
};

const marks={
  case:'M3 8h18v12H3z M8 8V5h8v3 M3 12c5 2 13 2 18 0 M10 13h4',
  paper:'M5 3h11l3 3v15H5z M15 3v5h4 M8 11h8 M8 15h8 M8 18h4',
  scales:'M12 3v16 M8 21h8 M4 7l16-2 M6 7l-4 8h8L6 7 M18 6l-4 8h8l-4-8',
  crew:'M7 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M2 20v-3c0-5 10-5 10 0v3 M15 6c5-2 7 6 1 6 M16 14c4 0 6 2 6 6',
  gear:'M4 20l8-8 M8 17l-2-2 M12 11c-2-4 1-9 5-8l-2 4 3 2 3-3c2 4-2 8-6 7L6 22z',
  book:'M4 5h15v16H4z M7 5V3h13v15 M8 10h7 M8 14h7',
  oil:'M6 7h10l3 3v10H5V9z M8 7V4h5v3 M15 6l2-2 2 2-2 2 M8 11l7 6m0-6-7 6',
  medical:'M3 8h18v12H3z M8 8V5h8v3 M10 14h4 M12 12v4',
  rounds:'M4 18V8l2-4 2 4v10z M11 18V8l2-4 2 4v10z M18 18V8l2-4 2 4v10z M3 20h19',
  prybar:'M4 19l11-12c0-4 3-5 6-4l-3 3 2 2 2-2c0 3-2 5-5 5L6 22z',
  carbine:'M3 17l6-5 5-2 6-6 2 2-6 7-6 2-4 6z M10 15l2 2 2-3',
  coin:'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M9 13l3-6 3 6-3 4z',
  crate:'M3 7l9-4 9 4-9 4z M3 7v11l9 4 9-4V7 M12 11v11 M7 5l10 4',
};
const itemMarks={advance:'coin',rounds:'rounds',cartridges:'rounds',medical:'medical',oil:'oil',parts:'gear',prybar:'prybar',carbine:'carbine'};
const svgNS='http://www.w3.org/2000/svg';
function icon(id) {
  const svg=document.createElementNS(svgNS,'svg'), path=document.createElementNS(svgNS,'path');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',marks[id]??marks.crate); svg.append(path);
  return svg;
}
function node(tag,cls,text) {
  const el=document.createElement(tag);
  if(cls) el.className=cls;
  if(text!==undefined) el.textContent=text;
  return el;
}
function button(cls,label,click) {
  const el=node('button',cls,label);
  el.type='button';
  el.addEventListener('click',event=>{ if(event.detail<2) click(event); });
  return el;
}
function accounts(view) {
  const rows=view.receipts?.map((entry,i)=>({
    id:String(i),label:entry.label,detail:'Смена '+entry.day,
    meta:(entry.amount>0?'+':'')+entry.amount+' мон.',actions:[]
  }))??[];
  return {id:'accounts',label:'Расчёты',rows};
}

export class OutpostLedger {
  constructor(engine) {
    this.engine=engine; this.section='shop'; this.lastPaint=-Infinity; this.signature='';
    this.root=node('dialog','outpost-ledger');
    this.root.id='outpost-ledger'; this.root.setAttribute('aria-labelledby','outpost-ledger-title');
    this.root.innerHTML='<header class="outpost-binding"><div><h2 id="outpost-ledger-title">Портовая контора</h2><p class="outpost-port"></p></div><div class="outpost-amount"><span>В кассе</span><strong></strong></div><button class="outpost-close" type="button" aria-label="Закрыть журнал">×</button></header><div class="outpost-pages"><nav class="outpost-index" aria-label="Разделы журнала"></nav><main class="outpost-paper"><header class="outpost-sheet-head"><h3></h3><span></span></header><div class="outpost-rows" role="tabpanel"></div></main></div><footer class="outpost-foot"><span class="outpost-feedback" role="status" aria-live="polite"></span><span class="outpost-rep"></span></footer>';
    this.tabs=this.root.querySelector('nav'); this.tabs.setAttribute('role','tablist');
    this.rows=this.root.querySelector('.outpost-rows');
    this.rows.id='outpost-ledger-panel';
    this.root.querySelector('.outpost-close').addEventListener('click',()=>this.close());
    this.root.addEventListener('cancel',e=>{ e.preventDefault(); this.close(); });
    this.root.addEventListener('close',()=>{ this.signature=''; this.pending=null; });
    for(const event of ['pointerdown','pointerup','mousedown','mouseup','click','wheel']) this.root.addEventListener(event,e=>e.stopPropagation());
    this.keyHandler=e=>{
      if(!this.isOpen) return;
      if(e.repeat && (e.key==='Enter' || e.code==='Space')) { e.preventDefault(); e.stopPropagation(); return; }
      if(e.key==='Escape') {
        e.preventDefault();
        if(this.pending) { this.pending=null; this.refresh(true); }
        else this.close();
      } else if(this.tabs.contains(e.target) && ['ArrowDown','ArrowRight','ArrowUp','ArrowLeft','Home','End'].includes(e.key)) {
        e.preventDefault();
        const tabs=[...this.tabs.children], index=tabs.indexOf(e.target), count=tabs.length;
        const next=e.key==='Home'?0:e.key==='End'?count-1:(index+(['ArrowDown','ArrowRight'].includes(e.key)?1:-1)+count)%count;
        this.select(tabs[next].dataset.section,true);
      }
      e.stopPropagation();
    };
    document.addEventListener('keydown',this.keyHandler,true);
    (document.getElementById('stage')??document.body).append(this.root);
  }
  get isOpen() { return this.root.open; }
  prepareFirstContract(actions) {
    // Populate the actual first page without opening a dialog, taking focus,
    // accepting a contract, or starting the campaign clock.
    const previous=this.section;
    this.section='contracts';
    try { this.renderPage(true); } finally { this.section=previous; }
    const elements=[this.root,actions];
    const inert=elements.map(element=>element.inert);
    for(const element of elements){
      element.inert=true;
      element.classList.add('preparing-first-contract');
    }
    return ()=>{
      elements.forEach((element,index)=>{
        element.classList.remove('preparing-first-contract');
        element.inert=inert[index];
      });
    };
  }
  open(section='shop') {
    if(!this.engine.expeditionStarted || !this.engine.campaign?.outpost) return false;
    this.engine.focusInterface?.();
    this.section=Object.hasOwn(sectionInfo,section)?section:'shop';
    this.pending=null; this.feedback='';
    if(!this.isOpen) this.root.showModal();
    this.refresh(true);
    this.tabs.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});
    return true;
  }
  close() {
    if(!this.isOpen) return false;
    this.root.close();
    this.engine.input?.clearHeld();
    const stage=document.getElementById('stage');
    if(stage && !stage.hasAttribute('tabindex')) stage.tabIndex=-1;
    stage?.focus({preventScroll:true});
    this.onClose?.();
    return true;
  }
  select(id,focus=false) {
    this.section=id; this.feedback=''; this.pending=null; this.rows.scrollTop=0; this.refresh(true);
    if(focus) {
      const selected=this.tabs.querySelector('[aria-selected="true"]');
      selected?.focus({preventScroll:true});
      selected?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
  refresh(force=false) {
    if(this.isOpen)this.renderPage(force);
  }
  renderPage(force) {
    const now=performance.now();
    if(!force && now-this.lastPaint<850) return;
    this.lastPaint=now;
    const view=outpostView(this.engine,this.selectedWorker);
    const sections=[...view.sections,accounts(view)];
    const section=sections.find(entry=>entry.id===this.section)??sections[0];
    const signature=JSON.stringify([section,view.balance,view.reputation,view.atCounter,view.atBoard]);
    if(!force && this.signature===signature) return;
    this.signature=signature;
    const focused=this.root.contains(document.activeElement)?document.activeElement.dataset.focus:null;
    const offset=this.rows.scrollTop;
    this.root.querySelector('.outpost-port').textContent='Маячная служба · смена '+this.engine.campaign.day;
    this.root.querySelector('.outpost-amount strong').textContent=view.balance+' мон.';
    this.root.querySelector('.outpost-rep').textContent='Репутация '+view.reputation;
    this.root.querySelector('.outpost-sheet-head h3').textContent=sectionInfo[section.id].title;
    const crewCost=view.payroll??0;
    this.root.querySelector('.outpost-sheet-head span').textContent=section.id==='trade'?view.headline:
      section.id==='crew' || section.id==='accounts' ? 'Жалованье за смену · '+crewCost+' мон.' :
      section.id==='contracts' ? (view.contract?'В рейсе · '+view.contract.place:'Заказов в работе нет') : section.id==='shop'?'Выдача у прилавка':section.id==='squad'?'Финальная экспедиция':'Маяк и лодка';
    this.root.querySelector('.outpost-feedback').textContent=this.feedback || (view.atCounter ? 'Прилавок портовой лавки' :
      view.atBoard ? 'Лоцманский планшет · приём поручений. Расчёты и выдача — в лавке у причала.' : 'Заказы принимает лоцманский планшет. Расчёты и выдача — в лавке у причала.');
    this.tabs.replaceChildren();
    for(const entry of sections) {
      const tab=button('outpost-tab','',()=>this.select(entry.id,true));
      tab.append(icon(sectionInfo[entry.id].icon),node('span','',entry.label));
      tab.dataset.section=entry.id; tab.dataset.focus='tab-'+entry.id;
      tab.id='outpost-tab-'+entry.id; tab.setAttribute('aria-controls',this.rows.id);
      tab.setAttribute('role','tab'); tab.setAttribute('aria-selected',String(entry===section));
      tab.tabIndex=entry===section?0:-1; this.tabs.append(tab);
    }
    this.rows.setAttribute('aria-labelledby','outpost-tab-'+section.id);
    this.rows.replaceChildren();
    if(!section.rows.length) this.rows.append(node('p','outpost-empty','В кассовой книге пока нет записей. Расчёты появятся после первой операции.'));
    for(const row of section.rows) this.drawRow(row,section.id);
    this.rows.scrollTop=offset;
    if(focused) {
      const target=[...this.root.querySelectorAll('[data-focus]')].find(el=>el.dataset.focus===focused && !el.disabled);
      if(target) target.focus({preventScroll:true});
      else if(this.root.open) this.tabs.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});
    }
  }
  drawRow(row,section) {
    const item=node('article','outpost-entry');
    if(section==='shop') {
      const mark=node('span','outpost-item-mark'); mark.append(icon(itemMarks[row.id])); item.append(mark);
    }
    const body=node('div','outpost-entry-body');
    body.append(node('h4','',row.label),node('p','',row.detail),node('span','outpost-meta',row.meta));
    item.append(body);
    const controls=node('div','outpost-controls');
    if(row.options) {
      const label=node('label','outpost-recipient','Получатель');
      const select=node('select');
      select.dataset.focus='squad-recipient';
      for(const option of row.options) {
        const el=node('option','',option.label);el.value=option.id;el.selected=option.id===row.role;select.append(el);
      }
      select.addEventListener('change',()=>{this.selectedWorker=select.value;this.pending=null;this.refresh(true);});
      label.append(select);controls.append(label);
    }
    for(const [index,entry] of row.actions.entries()) {
      const key=section+'-'+row.id+'-'+index;
      const pending=this.pending?.key===key;
      const ctrl=button('outpost-act',pending?'Подтвердить':entry.label,()=>{
        if(entry.disabled) return;
        if(!pending && (entry.command.type==='fire' || entry.command.type==='cancel' || (entry.command.type==='sell' && entry.command.id==='all'))) {
          this.pending={key,command:entry.command};
          this.feedback=entry.command.type==='fire'?'Закрыть вахту сотрудника? Оплаченная смена не возмещается.':
            entry.command.type==='cancel'?'Вернуть текущее поручение заказчику?':'Передать торговому судну все указанные излишки?';
          this.refresh(true); return;
        }
        const result=outpostAction(this.engine,pending?this.pending.command:entry.command);
        if(result.ok) this.engine.survivalAudio?.confirm?.(entry.command.type,this.engine.ui?.settings);
        this.pending=null;
        const saved=result.ok ? this.engine.saveVoyage() : '';
        this.feedback=result.message+(result.ok && saved!=='Рейс сохранён' ? ' · '+saved : '');
        this.refresh(true);
      });
      ctrl.dataset.focus=key; ctrl.disabled=entry.disabled; ctrl.title=entry.reason;
      controls.append(ctrl);
      if(pending) controls.append(button('outpost-back','Отмена',()=>{this.pending=null;this.feedback='';this.refresh(true);}));
    }
    const disabledReason=row.actions.length && row.actions.every(a=>a.disabled) && row.actions[0].reason;
    if(disabledReason && disabledReason!=='Подойдите к прилавку портовой лавки') controls.append(node('small','outpost-disabled',disabledReason));
    if(controls.children.length) item.append(controls);
    this.rows.append(item);
  }
}
