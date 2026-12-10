import { CARGO_SLOTS, STORAGE_LIMITS } from './expedition.js';
import { makeCheckpoint, resumeCheckpoint, validCheckpoint } from './run-checkpoint.js';
import { readCampaign, storeCampaign, SAVE_VERSION } from './campaign-storage.js';
import { BASE_MODULES, chartProgress, moduleStatus } from './base-workshop.js';
import { restoreOutpost, recordOutpostReceipt } from './outpost-catalog.js';
import { restoreStory, validStory } from './awakening-story.js';
export { BASE_MODULES } from './base-workshop.js';

export const SHIP_REWARD = 12;
export const UPGRADES = [
  { id: 'hold', label: 'Расширенный трюм', description: '4 → 5 грузовых мест под кормовой банкой.', price: 24 },
  { id: 'oars', label: 'Лёгкие вёсла', description: 'Гребки расходуют на 28% меньше сил.', price: 30 },
  { id: 'lashings', label: 'Мягкие ремни', description: 'На 58% меньше шума груза при переноске и гребле.', price: 30 },
  { id: 'keel', label: 'Накладной киль', description: 'На 42% меньше бокового сноса.', price: 44, material: 'parts', units: 1 },
  { id: 'navigation', label: 'Навигационный комплект', description: 'Пеленги к открытым причалам и более точная оценка возвращения.', price: 36, material: 'chart', units: 1 },
  { id: 'extra-line', label: 'Дополнительный фал', description: 'Позволяет швартоваться к запасным опорам.', price: 24, material: 'line', units: 1 },
  { id: 'braces', label: 'Стальные скобы', description: 'Баррикады выдерживают больше ударов.', price: 36 },
  { id: 'helper', label: 'Помощник на маяке', description: 'Заводит ворот или носит масло из общего склада.', price: 42 },
];

const equipmentIds = [...new Set([...UPGRADES, ...BASE_MODULES].map(item => item.id))];
const DEFAULT_SEED = 20241115;
const DUTIES = ['wind', 'oil'];
const MATERIAL_LABELS = { parts: 'деталь', chart: 'схема', line: 'катушка троса' };
const integer = (value) => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const capacity = (value, limit) => Number.isFinite(value) ? Math.min(limit, Math.max(0, value)) : 0;
const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
const worldIds = (value) => Array.isArray(value)
  ? [...new Set(value.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 140))]
  : [];

// On disk the accounting state is already present in the campaign envelope.
// In the running tab a checkpoint can be rewound after field deliveries or crew jobs.
const runAccounts=new WeakMap();
function rememberRunAccounts(campaign) {
  if(campaign.checkpoint) runAccounts.set(campaign.checkpoint,{
    balance:campaign.balance, outpost:structuredClone(campaign.outpost), story:structuredClone(campaign.story), effects:campaign.effects
  });
}

function normalizeDelta(delta) {
  const { seed, visited, opened, collected, notes, remaining, vessel } = record(delta) ? delta : {};
  return {
    seed: Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff ? seed : DEFAULT_SEED,
    ...(record(vessel) && [vessel.fuel,vessel.reserveFuel,vessel.hull].every(Number.isFinite) ? {vessel:{fuel:vessel.fuel,reserveFuel:vessel.reserveFuel,hull:vessel.hull,engineOn:false,lightOn:false}} : {}),
    visited: worldIds(visited),
    opened: worldIds(opened),
    collected: worldIds(collected),
    notes: worldIds(notes),
    remaining: record(remaining) ? Object.fromEntries(Object.entries(remaining).filter(([id, value]) =>
      id.length > 0 && id.length <= 140 && Number.isFinite(value) && value >= 0)) : {},
  };
}

function normalizeReport(report) {
  const cargo = record(report.cargo) ? report.cargo : {};
  return {
    ...report,
    win: report.win === true,
    rescued: integer(report.rescued),
    wrecked: integer(report.wrecked),
    reward: integer(report.reward),
    cargo: {
      ...cargo, oil: Number.isFinite(cargo.oil) ? Math.max(0, cargo.oil) : 0,
      wick: integer(cargo.wick), plank: integer(cargo.plank), people: integer(cargo.people),
    },
  };
}

function validCampaign(data) {
  return data.version === SAVE_VERSION && (data.outpost == null || data.outpost.version === 1) &&
    validStory(data.story) && (!data.story?.anchor || (!data.story.anchor.story?.anchor && validCampaign(data.story.anchor))) &&
    Number.isSafeInteger(data.day) && data.day >= 1 &&
    Number.isSafeInteger(data.balance) && data.balance >= 0 && Array.isArray(data.owned) && Array.isArray(data.installed) &&
    record(data.worldDelta) && Number.isInteger(data.worldDelta.seed) &&
    ((data.phase === 'harbor' && record(data.report) && record(data.report.cargo) && typeof data.report.reason === 'string') ||
      (data.phase === 'sailing' && data.report === null)) &&
    (data.checkpoint === null || (data.phase === 'sailing' && validCheckpoint(data.checkpoint, data.day, data.worldDelta.seed)));
}

export class Campaign {
  constructor(saved = {}) {
    if (!record(saved)) saved = {};
    this.version = SAVE_VERSION;
    this.day = Math.max(1, integer(saved.day));
    this.story = restoreStory(saved.story);
    this.balance = integer(saved.balance);
    this.outpost = restoreOutpost(saved.outpost);
    this.owned = equipmentIds.filter(id => Array.isArray(saved.owned) && saved.owned.includes(id));
    const installed = Array.isArray(saved.installed) ? saved.installed : this.owned;
    this.installed = this.owned.filter(id => installed.includes(id) && BASE_MODULES.some(m => m.id === id));
    Object.defineProperty(this, 'storageNotice', { value: '', writable: true });
    this.helperDuty = DUTIES.includes(saved.helperDuty) ? saved.helperDuty : 'wind';
    this.stores = record(saved.stores) ? this.normalizeStores(saved.stores) : null;
    this.worldDelta = normalizeDelta(saved.worldDelta);
    const report = saved.report;
    this.report = saved.phase === 'harbor' && record(report) && record(report.cargo) && typeof report.reason === 'string'
      ? normalizeReport(report)
      : null;
    this.phase = this.report ? 'harbor' : 'sailing';
    this.checkpoint = this.phase === 'sailing' && validCheckpoint(saved.checkpoint, this.day, this.worldDelta.seed)
      ? structuredClone(saved.checkpoint) : null;
    rememberRunAccounts(this);
  }

  normalizeStores(stores = {}) {
    return Object.fromEntries(Object.entries(STORAGE_LIMITS).map(([key, limit]) => [
      key, capacity(key === 'oil' ? stores?.[key] : integer(stores?.[key]), limit),
    ]));
  }

  setWorldDelta(delta) {
    this.worldDelta = normalizeDelta(delta);
  }

  settle(outcome, stores, worldDelta = this.worldDelta) {
    if (this.phase !== 'sailing' || !record(outcome) || typeof outcome.reason !== 'string') return false;
    const reward = Math.min(Number.MAX_SAFE_INTEGER-this.balance, integer(outcome.rescued) * SHIP_REWARD);
    this.balance += reward;
    this.story.stats.earned += reward;
    if (reward) recordOutpostReceipt(this.outpost,this.day,reward,'Спасение судов');
    if(outcome.reason==='monsters' && this.outpost.contract?.id==='survey-pine') this.outpost.contract.observed=false;
    this.stores = this.normalizeStores(stores);
    this.setWorldDelta(worldDelta);
    this.report = normalizeReport({ ...outcome, reward });
    this.phase = 'harbor';
    this.checkpoint = null;
    return true;
  }

  purchaseStatus(item) {
    const owned = this.owned.includes(item.id);
    const counts = item.material ? integer(this.stores?.[item.material]) : 0;
    const needsMaterial = item.material && counts < item.units;
    const requirements = item.material ? `${item.units} · ${MATERIAL_LABELS[item.material]} (на складе ${counts})` : '';
    let reason = '';
    if (owned) reason = 'Уже приобретено';
    else if (this.phase !== 'harbor') reason = 'Магазин откроется в конце смены';
    else if (this.balance < item.price) reason = `Нужно ещё ${item.price - this.balance} мон.`;
    else if (needsMaterial) reason = `Нужно на складе: ${MATERIAL_LABELS[item.material]}`;
    return { canBuy: !reason, owned, requirements, reason, activation: 'Со следующего утра' };
  }

  canBuy(item) {
    return this.purchaseStatus(item).canBuy;
  }

  buy(id) {
    const item = UPGRADES.find((entry) => entry.id === id);
    if (!item || !this.canBuy(item)) return false;
    this.balance -= item.price;
    recordOutpostReceipt(this.outpost,this.day,-item.price,item.label);
    if (item.material) this.stores[item.material] -= item.units;
    this.owned.push(id);
    if (BASE_MODULES.some(module => module.id === id)) this.installed.push(id);
    return true;
  }

  get routeProgress() {
    return chartProgress(this.worldDelta, this.owned.includes('chainBeacon'));
  }

  moduleStatus(id, stores, cargoCount = 0) {
    return moduleStatus(this, id, stores, cargoCount);
  }

  fitAtBase(id, currentStores, action = 'purchase', cargoCount = 0) {
    const stores = this.normalizeStores(currentStores);
    const status = this.moduleStatus(id, stores, cargoCount);
    if (!status.canBuy || action !== status.action) return { ok: false, message: status.reason || 'Состояние уже изменилось' };
    const equipment = BASE_MODULES.find(item => item.id === id);
    if (action === 'purchase') {
      for (const [resource, count] of Object.entries(equipment.materials)) stores[resource] -= count;
      this.owned.push(id);
    }
    if (action === 'remove') this.installed = this.installed.filter(item => item !== id);
    else this.installed.push(id);
    this.stores = stores;
    const message = equipment.permanent ? 'Створ зажжён. Три берега на карте. Архипелаг открыт для свободных рейсов.' :
      equipment.label + (action === 'remove' ? ' · снято и оставлено в мастерской' : ' · установлено');
    return { ok: true, message, stores: { ...stores }, effects: this.effects };
  }

  assign(duty) {
    if (this.phase !== 'harbor' || !this.owned.includes('helper') || !DUTIES.includes(duty)) return false;
    this.helperDuty = duty;
    return true;
  }

  depart() {
    if (this.phase !== 'harbor') return false;
    this.day++;
    this.checkpoint = null;
    this.phase = 'sailing';
    this.report = null;
    return true;
  }

  get effects() {
    return {
      cargoSlots: CARGO_SLOTS + Number(this.installed.includes('hold')) + Number(this.outpost.upgrades.includes('deckCradle')),
      rowCost: this.owned.includes('oars') ? 0.72 : 1,
      cargoNoise: this.owned.includes('lashings') ? 0.42 : 1,
      boardStrength: this.owned.includes('braces') ? 42 : 28,
      helper: this.owned.includes('helper') ? this.helperDuty : null,
      hold: this.installed.includes('hold'),
      reserveTank: this.installed.includes('reserveTank'),
      hullPlate: this.installed.includes('hullPlate'),
      propeller: this.installed.includes('propeller'),
      workLight: this.installed.includes('workLight'),
      oars: this.owned.includes('oars'),
      lashings: this.owned.includes('lashings'),
      keel: this.owned.includes('keel'),
      driftFactor: this.owned.includes('keel') ? 0.58 : 1,
      navigation: this.owned.includes('navigation') || this.owned.includes('chainBeacon'),
      extraLine: this.owned.includes('extra-line'),
    };
  }

  captureRun(engine) {
    const run = makeCheckpoint(engine, this.day);
    if (!run || this.phase !== 'sailing') {
      this.storageNotice = 'Контрольная точка сейчас недоступна.';
      return false;
    }
    this.checkpoint = run;
    this.setWorldDelta(run.expedition.delta);
    rememberRunAccounts(this);
    return true;
  }

  anchorFinale() {
    if(this.story.rise<1 || this.story.run || this.story.ending || this.phase!=='sailing') return false;
    // Keep an entire accounting and physical snapshot. Never nest an older attempt in it.
    const snapshot=structuredClone({...this,story:{...this.story,anchor:null}});
    this.story.anchor=snapshot;
    return true;
  }

  retryFinale() {
    const anchor=this.story.anchor;
    if(!anchor) return false;
    Object.assign(this,new Campaign(anchor));
    this.story.anchor=anchor;
    rememberRunAccounts(this);
    return true;
  }

  startNewCampaign() {
    Object.assign(this,new Campaign());
  }

  restoreRun(engine) {
    if(!this.checkpoint) return false;
    const accounts=runAccounts.get(this.checkpoint);
    if(!resumeCheckpoint(this.checkpoint,engine,accounts?.effects??this.effects,this.day)) return false;
    if(accounts) {
      this.balance=accounts.balance;
      this.outpost=structuredClone(accounts.outpost);
      this.story=structuredClone(accounts.story);
      if(engine.survival) engine.survival.armory=this.outpost;
    }
    return true;
  }

  static load(storage) {
    return readCampaign(data => new Campaign(data), validCampaign, storage);
  }

  save(storage) {
    return storeCampaign(this, validCampaign, storage);
  }
}

const ascent = [
  { x: -1.45, y: 1.55, z: -1.45 },
  { x: 1.75, y: 1.55, z: 3.12 },
  { x: 3.2, y: 1.55, z: 3.12 },
  { x: 3.2, y: 4.1, z: -3.05 },
  { x: 4.28, y: 4.1, z: -3.05 },
  { x: 4.28, y: 6.65, z: 3.05 },
];
const lampRoute = [
  ...ascent,
  { x: 3.2, y: 6.65, z: 3.05 },
  { x: 3.2, y: 9.2, z: -3.05 },
  { x: 1.68, y: 9.2, z: -3.05 },
  { x: -0.82, y: 9.2, z: -0.52 },
];
const windRoute = [
  ...ascent,
  { x: 1.65, y: 6.65, z: 3.05 },
  { x: -1.15, y: 6.65, z: -0.78 },
];

export class TowerAssistant {
  constructor(duty) {
    this.duty = duty;
    this.route = duty === 'oil' ? lampRoute : windRoute;
    Object.assign(this, this.route[0]);
    this.index = 0;
    this.heading = 0;
    this.oil = 0;
    this.walking = false;
    this.status = 'ready';
  }

  useRoute(route, layout) {
    if (!Array.isArray(route) || route.length < 2 || route.some((point) =>
      !Number.isFinite(point?.x) || !Number.isFinite(point?.y) || !Number.isFinite(point?.z))) return false;
    this.route = route;
    this.layout = layout;
    const { x, y, z } = route[0];
    Object.assign(this, { x, y, z, index: 0, heading: 0, walking: false, status: 'ready' });
    return true;
  }

  get floor() {
    const { floorBase = 1.55, floorRise = 2.55, floorCount = 4 } = this.layout ?? {};
    return Math.min(floorCount, Math.max(1, 1 + Math.floor((this.y - floorBase + 0.045) / floorRise)));
  }

  walk(dt, destination, survival) {
    const next = this.index + Math.sign(destination - this.index);
    const target = this.route[next];
    const dx = target.x - this.x, dy = target.y - this.y, dz = target.z - this.z;
    const remaining = Math.hypot(dx, dy, dz);
    const fraction = remaining ? Math.min(1, dt * 1.85 / remaining) : 1;
    const x = this.x + dx * fraction, z = this.z + dz * fraction;
    if (survival.blocksStair(this, x, z)) {
      this.status = 'blocked';
      return;
    }
    this.heading = Math.atan2(dx, dz);
    this.walking = true;
    this.status = 'walking';
    Object.assign(this, { x, y: this.y + dy * fraction, z });
    if (fraction === 1) this.index = next;
  }

  step(dt, world, survival) {
    const { beam, lighthouse, stats } = world;
    const top = this.route.length - 1;
    this.walking = false;
    const destination = this.duty === 'wind' || this.oil > 0 ? top : 0;
    if (this.index !== destination) {
      this.walk(dt, destination, survival);
      return;
    }
    if (this.duty === 'wind') {
      const working = lighthouse.w <= 0.82;
      this.status = working ? 'winding' : 'ready';
      if (working) lighthouse.addWind(dt * 1.9, stats);
    } else if (destination === 0) {
      this.status = beam.storage > 0 ? 'ready' : 'empty';
      if (beam.tank <= 5 && beam.storage > 0) this.oil = beam.takeFromStorage(lighthouse.cfg.canisterLiters);
    } else {
      this.status = 'ready';
      if (!lighthouse.wickOpen && beam.tank <= 5) {
        const poured = beam.pour(this.oil);
        this.oil = Math.max(0, this.oil - poured);
        if (poured > 0) stats.refills++;
      }
    }
  }
}
