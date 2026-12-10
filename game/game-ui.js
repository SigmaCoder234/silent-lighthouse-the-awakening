import { EFFECTS, GRAPHICS, QUALITY_TIERS, SHADERS, TONE_MAPPINGS, displayOptions } from './graphics-options.js';
import { DISTANCE_MODES, DISTANCE_LABELS, normalizeDistances, resolveDrawDistance } from './draw-distance.js';
const SETTINGS_KEY = 'silent-lighthouse-settings-v1';
const numberOptions = {
  sensitivity: { initial: 1, min: 0.3, max: 2 },
  fov: { initial: 75, min: 48, max: 92 },
  brightness: { initial: 1, min: 0.7, max: 1.65 },
  bob: { initial: 1, min: 0, max: 1 },
  renderScale: { initial: 1, min: 0.45, max: 1 },
  ambient: { initial: 0.8, min: 0, max: 1 },
  warning: { initial: 1, min: 0, max: 1 },
  music: { initial: 0.3, min: 0, max: 1 },
};

export function normalizeSettings(saved) {
  const settings = Object.fromEntries(Object.entries(numberOptions).map(([key, { initial, min, max }]) => {
    const value = saved?.[key];
    return [key, Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : initial];
  }));
  settings.quality = GRAPHICS.includes(saved?.quality) ? saved.quality : 'auto';
  settings.shaders = SHADERS.includes(saved?.shaders) ? saved.shaders : 'auto';
  settings.effects = Object.fromEntries(Object.keys(EFFECTS).filter(k => typeof saved?.effects?.[k] === 'boolean').map(k => [k,saved.effects[k]]));
  for (const [key, choices] of Object.entries(sceneOptions)) {
    settings[key] = choices.includes(saved?.[key]) ? saved[key] : choices[0];
  }
  // Before water had its own control, a manually selected mesh quality also set the ocean mesh.
  if (saved?.waterQuality===undefined && QUALITY_TIERS.includes(settings.detail)) settings.waterQuality=settings.detail;
  settings.effectProfile = ['off',...QUALITY_TIERS].includes(saved?.effectProfile) ? saved.effectProfile : 'auto';
  settings.captions = typeof saved?.captions === 'boolean' ? saved.captions : true;
  settings.reducedFlashes = saved?.reducedFlashes===true;
  settings.showPerformance = saved?.showPerformance === true;
  settings.detailedPerformance = saved?.detailedPerformance === true;
  settings.visibilityOverlay = saved?.visibilityOverlay === true;
  settings.customDistances = normalizeDistances(saved?.customDistances);
  settings.customDistanceEdited = saved?.customDistanceEdited===true || saved?.drawDistance==='custom';
  settings.dynamicOptimization = typeof saved?.dynamicOptimization==='boolean' ? saved.dynamicOptimization : saved?.adaptive==='on';
  settings.adaptiveResolution = typeof saved?.adaptiveResolution==='boolean' ? saved.adaptiveResolution : saved?.adaptive==='on';
  settings.adaptive = settings.adaptiveResolution ? 'on' : 'off';
  settings.targetFps = [30,45,60,90,120].includes(Number(saved?.targetFps)) ? Number(saved.targetFps) : 60;
  return settings;
}

const sceneOptions = {
  antialias:['auto','0','fxaa','2','4','8'], shadowSize:['auto','512','1024','2048','4096'],
  distance:['auto','160','300','600'], detail:['auto','low','medium','high','ultra'],
  texture:['auto','1','2','4','8'], fps:['auto','30','45','60','90','120'],
  textureSize:['auto','64','128','256','512','1024'], smallRange:['auto','0.6','1','1.5'], lodRange:['auto','0.6','1','1.5'],
  surfaceModel:['auto','basic','diffuse','standard'],
  toneMapping:TONE_MAPPINGS, waterQuality:['auto',...QUALITY_TIERS],
  drawDistance:['high',...DISTANCE_MODES.filter(mode=>mode!=='high')],
};

export function loadSettings() {
  try {
    return normalizeSettings(JSON.parse(globalThis.localStorage.getItem(SETTINGS_KEY)));
  } catch {
    return normalizeSettings();
  }
}

const $ = (id) => document.getElementById(id);
const degrees = (heading) => (Math.round(heading * 180 / Math.PI) % 360 + 360) % 360;
const isPoint = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.z);
const bearing = (from, to) => degrees(Math.atan2(to.x - from.x, from.z - to.z));
const formatTime = (seconds) => {
  const whole = Math.max(0, Math.ceil(seconds));
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
};

function drawChart(canvas, { islands, home, player, heading, destination, distress }) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const coast = (island) => (island.outline ?? []).filter(isPoint);
  const points = [home, player, distress, ...islands, ...islands.flatMap(coast)].filter(isPoint);
  const xMin = Math.min(-10, ...points.map((point) => point.x));
  const xMax = Math.max(10, ...points.map((point) => point.x));
  const zMin = Math.min(-10, ...points.map((point) => point.z));
  const zMax = Math.max(10, ...points.map((point) => point.z));
  const { width, height } = canvas;
  const scale = Math.min((width - 104) / (xMax - xMin), (height - 94) / (zMax - zMin));
  const plot = ({ x, z }) => [width / 2 + (x - (xMin + xMax) / 2) * scale, height / 2 + (z - (zMin + zMax) / 2) * scale];
  ctx.fillStyle = '#182c35';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#334850';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 20; x < width; x += 28) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
  for (let y = 20; y < height; y += 28) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
  ctx.stroke();
  ctx.font = '14px system-ui';
  ctx.textBaseline = 'middle';

  if(isPoint(player) && isPoint(destination)){
    ctx.beginPath();ctx.setLineDash([6,5]);ctx.strokeStyle='#e6bd77';ctx.lineWidth=2;
    ctx.moveTo(...plot(player));ctx.lineTo(...plot(destination));ctx.stroke();ctx.setLineDash([]);ctx.lineWidth=1;
  }
  for (const island of islands) {
    if (!isPoint(island)) continue;
    const [x, y] = plot(island);
    const outline = coast(island);
    ctx.beginPath();
    if (outline.length >= 3) {
      ctx.moveTo(...plot(outline[0]));
      for (const point of outline.slice(1)) ctx.lineTo(...plot(point));
      ctx.closePath();
    } else ctx.ellipse(x, y, 15, 11, 0, 0, Math.PI * 2);
    ctx.fillStyle = island.visited ? '#536257' : '#354c4d';
    ctx.strokeStyle = island.visited ? '#a1a99a' : '#718880';
    ctx.setLineDash(island.visited ? [] : [4, 4]);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = island.visited ? '#f2ead9' : '#a6b8af';
    ctx.textAlign = 'center';
    ctx.fillText(island.name ?? '', Math.max(70,Math.min(width-70,x)), y, 130);
    for (const berth of island.berths ?? []) {
      if (!isPoint(berth) || (!island.visited && berth.extra)) continue;
      const [bx, by] = plot(berth);
      ctx.strokeStyle = '#ffd98a';
      ctx.strokeRect(bx - 3, by - 3, 6, 6);
      if (!berth.extra) {
        ctx.fillStyle = '#ffd98a';
        ctx.fillRect(bx - 2, by - 2, 4, 4);
      }
    }
  }

  if(isPoint(distress)){
    const [x,y]=plot(distress);
    ctx.save();ctx.translate(x,y);
    ctx.strokeStyle='#ffd598';ctx.lineWidth=2;ctx.beginPath();
    ctx.moveTo(0,-6);ctx.lineTo(5,0);ctx.lineTo(0,6);ctx.lineTo(-5,0);ctx.closePath();ctx.stroke();
    ctx.fillStyle='#ffe3b7';ctx.font='bold 11px system-ui';ctx.textAlign='left';ctx.fillText('ПОЧТА',8,-5);
    ctx.restore();
  }
  if (isPoint(home)) {
    const [x, y] = plot(home);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(x - 4, y - 4, 8, 8);
    ctx.fillText('Маяк', x + 10, y + 11);
  }
  if (isPoint(player)) {
    const [x, y] = plot(player);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Number.isFinite(heading) ? heading * Math.PI / 180 : 0);
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fillStyle = '#b4e0da';
    ctx.fill();
    ctx.strokeStyle = '#142b35';
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = '#ddc996';
  ctx.fillStyle = '#ddc996';
  ctx.textAlign = 'center';
  ctx.fillText('С', width - 24, 24);
  ctx.beginPath();
  ctx.moveTo(width - 30, 39);
  ctx.lineTo(width - 24, 33);
  ctx.lineTo(width - 18, 39);
  ctx.moveTo(width - 24, 33);
  ctx.lineTo(width - 24, 56);
  ctx.stroke();
  if (scale * 50 < width / 3) {
    const length = scale * 50;
    ctx.beginPath();
    ctx.moveTo(18, height - 17);
    ctx.lineTo(18 + length, height - 17);
    ctx.stroke();
    ctx.fillText('50 м', 18 + length / 2, height - 27);
  }
}

export class GameUI {
  constructor({ onModal, onPanelChange, onSettingsChange, onPerformanceExport } = {}) {
    this.onModal = onModal;
    this.onPanelChange = onPanelChange;
    this.onSettingsChange = onSettingsChange;
    this.settings = loadSettings();
    this.overlay = null;
    this.panelOpen = false;
    this.captionTimer = 0;
    this.mapSignature = '';

    $('btn-settings').addEventListener('click', () => this.openOverlay('settings'));
    $('btn-rules').addEventListener('click', () => $('btn-rules-back').focus());
    $('btn-rules-back').addEventListener('click', () => $('btn-rules').focus());
    const pauseSettings = $('btn-pause-settings');
    for (const type of ['pointerdown', 'mousedown']) pauseSettings.addEventListener(type, (event) => event.stopPropagation());
    pauseSettings.addEventListener('click', () => this.openOverlay('settings'));
    $('btn-open-map').addEventListener('click', () => this.toggleMap());
    $('btn-toggle-panel').addEventListener('click', () => this.togglePanel());
    $('btn-close-panel').addEventListener('click', () => this.setPanel(false));
    for (const name of ['settings', 'map']) $(`btn-close-${name}`).addEventListener('click', () => this.closeOverlay());
    document.addEventListener('keydown', (event) => this.handleOverlayKeys(event), true);

    for (const key of Object.keys(numberOptions)) {
      const input = $(`opt-${key}`);
      input.addEventListener('input', () => {
        this.settings[key] = Number(input.value);
        this.updateOption(key);
        this.onSettingsChange?.(this.settings);
      });
      input.addEventListener('change', () => this.saveSettings());
    }
    $('opt-quality').addEventListener('change', (event) => {
      this.settings.quality = event.target.value;
      this.updateOption('renderScale');
      this.updateGraphics();
      this.onSettingsChange?.(this.settings);
      this.saveSettings();
    });
    for (const [key, title] of Object.entries(EFFECTS)) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = 'effect-' + key;
      input.addEventListener('change', () => {
        this.editEffects();
        this.settings.effects = {...this.settings.effects,[key]:input.checked};
        this.updateGraphics();
        this.onSettingsChange?.(this.settings);
        this.saveSettings();
      });
      label.append(input, document.createTextNode(title));
      const group = ['post','ao','bloom','motionBlur','depthOfField'].includes(key) ? 'opt-post-effects' :
        ['sky','clouds','richWater','particles','fog','weather'].includes(key) ? 'opt-coast-effects' : 'opt-surface-effects';
      $(group).append(label);
    }
    for (const key of ['shaders',...Object.keys(sceneOptions)]) {
      $('opt-' + key).addEventListener('change', e => {
        if (key==='surfaceModel' || (key==='shaders' && e.target.value==='custom' && !Object.keys(this.settings.effects).length))
          this.editEffects();
        if(key==='drawDistance' && e.target.value==='custom' && !this.settings.customDistanceEdited) {
          this.settings.customDistances={...resolveDrawDistance(this.settings.drawDistance)};
          this.settings.customDistanceEdited=true;
        }
        this.settings[key] = e.target.value;
        this.updateGraphics();
        this.onSettingsChange?.(this.settings);
        this.saveSettings();
      });
    }
    $('opt-captions').addEventListener('change', (event) => {
      this.settings.captions = event.target.checked;
      if (!this.settings.captions) this.clearCaption();
      this.onSettingsChange?.(this.settings);
      this.saveSettings();
    });
    $('opt-reducedFlashes')?.addEventListener('change',event=>{
      this.settings.reducedFlashes=event.target.checked;
      this.onSettingsChange?.(this.settings);this.saveSettings();
    });
    for (const [key,labelText] of Object.entries(DISTANCE_LABELS)) {
      const label=document.createElement('label'),input=document.createElement('input');
      label.htmlFor=input.id='distance-'+key;
      label.textContent=labelText+' (м)';
      input.type='number'; input.min='1';input.max='800';input.step='1';
      input.addEventListener('change',()=>{
        const value=input.valueAsNumber;
        if(Number.isFinite(value)){
          this.settings.customDistances=normalizeDistances({...this.settings.customDistances,[key]:value});
          this.settings.customDistanceEdited=true;
          this.onSettingsChange?.(this.settings);
          this.saveSettings();
        }
        input.value=this.settings.customDistances[key];
      });
      $('custom-distances').append(label,input);
    }
    $('opt-targetFps').addEventListener('change',event=>{
      this.settings.targetFps=Number(event.target.value);
      this.onSettingsChange?.(this.settings);
      this.saveSettings();
    });
    for (const key of ['showPerformance','detailedPerformance','visibilityOverlay','dynamicOptimization','adaptiveResolution']) {
      $('opt-'+key).addEventListener('change',event=>{
        this.settings[key]=event.target.checked;
        if(key==='adaptiveResolution')this.settings.adaptive=event.target.checked?'on':'off';
        if(key==='visibilityOverlay' && event.target.checked)this.settings.showPerformance=true;
        this.updateSettings();
        this.onSettingsChange?.(this.settings);
        this.saveSettings();
      });
    }
    $('btn-performance-export').addEventListener('click',()=>onPerformanceExport?.());
    $('btn-reset-settings').addEventListener('click', () => {
      Object.assign(this.settings, normalizeSettings());
      this.updateSettings();
      this.onSettingsChange?.(this.settings);
      this.saveSettings();
    });
    this.updateSettings();
  }

  updateOption(key) {
    const value = this.settings[key];
    const output = $(`value-${key}`);
    if (key === 'fov') output.textContent = `${Math.round(value)}°`;
    else {
      const label = key === 'renderScale' && this.settings.quality === 'auto' ? 'до ' : '';
      output.textContent = `${label}${Math.round(value * 100)}%`;
    }
  }

  updateSettings() {
    for (const key of Object.keys(numberOptions)) {
      $(`opt-${key}`).value = this.settings[key];
      this.updateOption(key);
    }
    $('opt-quality').value = this.settings.quality;
    $('opt-captions').checked = this.settings.captions;
    if($('opt-reducedFlashes')) $('opt-reducedFlashes').checked=this.settings.reducedFlashes;
    $('opt-showPerformance').checked=this.settings.showPerformance;
    $('opt-detailedPerformance').checked=this.settings.detailedPerformance;
    $('opt-detailedPerformance').disabled=!this.settings.showPerformance;
    $('opt-visibilityOverlay').checked=this.settings.visibilityOverlay && this.settings.showPerformance;
    $('opt-dynamicOptimization').checked=this.settings.dynamicOptimization;
    $('opt-adaptiveResolution').checked=this.settings.adaptiveResolution;
    $('opt-adaptiveResolution').disabled=!this.settings.dynamicOptimization;
    $('opt-targetFps').disabled=!this.settings.dynamicOptimization;
    $('opt-targetFps').value=this.settings.targetFps;
    this.updateGraphics();
  }

  updateGraphics() {
    for (const key of ['shaders',...Object.keys(sceneOptions)]) $('opt-' + key).value = this.settings[key];
    $('custom-distances').hidden=this.settings.drawDistance!=='custom';
    for(const key of Object.keys(DISTANCE_LABELS)) $('distance-'+key).value=this.settings.customDistances[key];
    const opts = displayOptions(this.settings);
    $('opt-shaders').disabled=this.settings.quality==='exam';
    if(this.settings.quality==='exam') $('opt-shaders').value='off';
    if (this.settings.shaders!=='custom') $('opt-surfaceModel').value=opts.shading;
    for (const key of Object.keys(EFFECTS)) $('effect-' + key).checked = opts[key];
    $('opt-toneMapping').disabled=!opts.post;
    $('opt-waterQuality').disabled=!opts.richWater;
    $('opt-shadowSize').disabled=!opts.shadows;
  }

  editEffects() {
    if (this.settings.shaders==='custom') return;
    const before=displayOptions(this.settings);
    this.settings.surfaceModel=before.shading;
    this.settings.effectProfile=before.tier;
    this.settings.effects=Object.fromEntries(Object.keys(EFFECTS).map(key=>[key,before[key]]));
    this.settings.shaders='custom';
  }

  saveSettings() {
    const status = $('settings-status');
    try {
      globalThis.localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
      status.classList.add('hidden');
    } catch {
      status.textContent = 'Настройки действуют до закрытия страницы.';
      status.classList.remove('hidden');
    }
  }

  setPanel(open) {
    if (this.panelOpen === open || (open && this.overlay)) return;
    const panel = $('panel');
    const hadFocus = panel.contains(document.activeElement);
    this.panelOpen = open;
    panel.classList.toggle('hidden', !open);
    $('app').classList.toggle('panel-open', open);
    const toggle = $('btn-toggle-panel');
    toggle.setAttribute('aria-expanded', String(open));
    this.onPanelChange?.(open);
    if (open) $('btn-close-panel').focus();
    else if (hadFocus) toggle.focus();
  }

  togglePanel() { this.setPanel(!this.panelOpen); }

  toggleMap() {
    if (this.overlay === 'map') this.closeOverlay();
    else if (!this.overlay) this.openOverlay('map');
  }

  openOverlay(name) {
    if (this.overlay || (name !== 'map' && name !== 'settings')) return false;
    this.setPanel(false);
    this.overlay = name;
    this.returnFocus = document.activeElement;
    this.inertScreens = ['app', 'screen-menu', 'screen-rules', 'screen-result'].map((id) => [$(id), $(id).inert]);
    for (const [screen] of this.inertScreens) screen.inert = true;
    $(`screen-${name}`).classList.remove('hidden');
    this.onModal?.(true);
    if (name === 'map' && this.mapData) this.updateMap(this.mapData);
    $(`btn-close-${name}`).focus();
    return true;
  }

  closeOverlay() {
    if (!this.overlay) return false;
    $(`screen-${this.overlay}`).classList.add('hidden');
    this.overlay = null;
    for (const [screen, wasInert] of this.inertScreens) screen.inert = wasInert;
    this.returnFocus?.focus();
    this.onModal?.(false);
    return true;
  }

  handleOverlayKeys(event) {
    if (!this.overlay && event.code==='Escape' && !$('screen-rules').classList.contains('hidden')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      $('btn-rules-back').click();
      return;
    }
    if (!this.overlay) return;
    if (event.code === 'Escape' || (this.overlay === 'map' && event.code === 'KeyM' && !event.repeat)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.closeOverlay();
      return;
    }
    if (event.code !== 'Tab') { if(event.code==='KeyI'&&this.overlay==='map'){this.closeOverlay();event.preventDefault();} event.stopPropagation(); return; }
    const dialog = $(`screen-${this.overlay}`);
    const stops = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex="0"]')]
      .filter(node=>node.getClientRects().length);
    const first = stops[0], last = stops.at(-1);
    if (event.shiftKey ? document.activeElement !== first : document.activeElement !== last) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }

  updateMap(data) {
    this.mapData = data;
    if (this.overlay !== 'map') return;
    const { islands = [], player = data.position, heading, returnTime, weather, notes = [], navigation } = data;
    const home = data.home?.boat ?? data.home?.foot ?? data.home;
    const signature = JSON.stringify([islands, home?.x, home?.z, player?.x, player?.z, heading, returnTime, weather, notes, navigation, data.destination, data.motorRange, data.distress]);
    if (signature === this.mapSignature) return;
    this.mapSignature = signature;
    drawChart($('sea-map'), { islands, home, player, heading, destination:data.destination, distress:data.distress });
    const weatherLabel = typeof weather === 'string' ? weather : weather?.label;
    $('map-weather').textContent = weatherLabel ? `Прогноз · ${weatherLabel}` : '';
    $('map-return').textContent = Number.isFinite(returnTime?.min) && Number.isFinite(returnTime?.max)
      ? `До маяка · ${formatTime(returnTime.min)}–${formatTime(returnTime.max)}${Number.isFinite(data.motorRange) ? ' · запас хода '+data.motorRange+' м' : ''}` : '';
    $('map-heading-value').textContent = Number.isFinite(heading) ? `Курс · ${Math.round(heading)}°` : '';
    const destinations = islands.flatMap((island) => (island.berths ?? [])
      .filter((berth) => island.visited || !berth.extra)
      .map((berth) => ({ ...berth, island: island.name })));
    const entries = destinations.map((berth) => {
      const li = document.createElement('li');
      const direction = navigation && isPoint(player) && isPoint(berth) ? ` · ${bearing(player, berth)}°` : '';
      li.textContent = `${berth.island} · ${berth.label ?? 'Причал'}${berth.extra ? ' (запасная опора)' : ''}${direction}`;
      return li;
    });
    if (!entries.length) {
      const empty = document.createElement('li');
      empty.textContent = 'Открытые причалы появятся после высадки.';
      entries.push(empty);
    }
    $('map-berths').replaceChildren(...entries);
    const journals = notes.map((note) => {
      const li = document.createElement('li');
      if (typeof note === 'string') li.textContent = note;
      else {
        const title = document.createElement('strong');
        title.textContent = note.title;
        li.append(title, ` · ${note.text}`);
      }
      return li;
    });
    $('map-notes').replaceChildren(...journals);
    $('map-journal').classList.toggle('hidden', !journals.length);
  }

  clearCaption() {
    clearTimeout(this.captionTimer);
    $('sound-captions').classList.add('hidden');
  }

  caption(description, direction = '') {
    if (!this.settings.captions || !description) return;
    clearTimeout(this.captionTimer);
    const element = $('sound-captions');
    element.textContent = direction ? `${description} · ${direction}` : description;
    element.classList.remove('hidden');
    this.captionTimer = setTimeout(() => this.clearCaption(), 2850);
  }
}
