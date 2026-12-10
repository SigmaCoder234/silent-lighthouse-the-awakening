import { ARCHIPELAGO_IDS, createArchipelago, islandSight, islandSurface, rampAt, segmentDistance, terrainAt } from './archipelago.js';
import { ABYSS_SITE } from './awakening-island.js';
import { TOWER, homeBoatBlocked, homeLandHeight } from './tower-layout.js';
import { capeRouteHint, operateStation, stationInteraction } from './island-missions.js';
import { chartSeaMail, mailJournal, mailPrompt, interactSeaMail, receiveSeaMail, stepSeaMail } from './sea-event.js';

export const TIMING = { morning: 360, night: 480 };
export const STORAGE_LIMITS = { oil: 30, wicks: 9, boards: 9, parts: 12, line: 8, chart: 4, medical: 8 };
export const HOME = { id: 'home', islandId: 'home', name: 'Причал маяка', label: 'Причал маяка',
  heading: Math.PI, approach: { x: 3.45, z: 20.35 }, ...TOWER.home };
export { ARCHIPELAGO_IDS };

// This leg keeps both approaches clear of the rocks to either side of the lighthouse.
const HOME_CHANNEL = { x: HOME.boat.x, z: 38 };
const CHUNK_SIZE = 64;
const SEA_LIMIT = 390;
const LAND_REACH = 1.8;
const INTERACTION_REACH = 2.42;
const POCKET_SLOTS = 3;
export const CARGO_SLOTS = 4;
export const ROW_PERIOD = .8;
const ROW_COOLDOWN = .38;
const BOAT_STEP = 1 / 60;
const FORWARD_SPEED = 3.8;
export const VESSEL = Object.freeze({
  mainTank: 3, initialFuel: 2.4, reserveTank: 2, motorSpeed: 6.4, tunedSpeed: 7.7,
  idleBurn: .005, runningBurn: .037, lampBurn: .0018, repairPerPart: 35, engineHullLimit: 18,
});
const MOORING_SPEED = 1.35;
const HULL_SAMPLES = [[0, 0], [0, 1.45], [-.34, -1.16], [.34, -1.16],
  [-.51, .9], [.51, .9], [-.59, -.12], [.59, -.12]];
const TWO_PI = 2 * Math.PI;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const restingOar = () => ({ drive: 0, manualAt: -Infinity, effort: 1 });
const restBoat = () => ({ speed: 0, turnRate: 0, oarTurn: 0, pulling: false, rowingSince: null,
  oars: { left: restingOar(), right: restingOar() }, blockedFor: 0, lastStroke: -Infinity, side: null });

export const RESOURCE_DEFS = {
  oil: { label: 'масло', key: 'oil', unit: 'л', mass: .09, baseMass: .36, noise: .77, keep: 1 },
  wick: { label: 'фитиль', key: 'wicks', unit: 'шт.', mass: .06, baseMass: .05, noise: .13, keep: 1 },
  board: { label: 'доски', key: 'boards', unit: 'шт.', mass: .22, baseMass: .23, noise: .82, keep: 1 },
  parts: { label: 'запчасти', key: 'parts', unit: 'шт.', mass: .19, baseMass: .18, noise: .87, keep: 1 },
  line: { label: 'катушка троса', key: 'line', unit: 'шт.', mass: .2, baseMass: .1, noise: .25, keep: 1 },
  chart: { label: 'схема пеленгов', key: 'chart', unit: 'шт.', mass: .02, baseMass: .04, noise: .11, keep: 1 },
  medical: { label: 'перевязочный комплект', key: 'medical', unit: 'шт.', mass: .06, baseMass: .12, noise: .14, keep: 1 },
};
export const RESOURCE_NAMES = Object.fromEntries(Object.entries(RESOURCE_DEFS).map(([kind, def]) => [kind, def.label]));
export const STORE_KEYS = Object.fromEntries(Object.entries(RESOURCE_DEFS).map(([kind, def]) => [kind, def.key]));

export function expeditionNight(base) {
  const ratio = TIMING.night / base.duration;
  return {
    ...base, duration: TIMING.night, spawnWindow: base.spawnWindow * ratio,
    schedule: base.schedule.map((ship) => ({ ...ship, t: ship.t * ratio })),
  };
}

export class Expedition {
  constructor(seed, rocks = []) {
    this.seed = seed;
    this.rocks = rocks;
    this.islands = createArchipelago(seed);
    this.islandsById = new Map(this.islands.map((island) => [island.id, island]));
    this.docks = [HOME, ...this.islands.flatMap((island) => island.docks)];
    this.resourceStock = new Map(this.islands.flatMap((island) => island.resources.map((item) => [item.id, item.count])));
    this.reset();
  }

  reset(cargoSlots = CARGO_SLOTS, delta = {}, effects = {}) {
    if (!delta || (delta.seed != null && delta.seed !== this.seed)) delta = {};
    this.effects = effects;
    this.seaMail = null;
    this.cargoSlots = cargoSlots;
    this.elapsed = 0;
    this.morning = true;
    this.afloat = false;
    this.player = { ...HOME.foot, y: homeLandHeight(HOME.foot.x, HOME.foot.z) ?? .9, yaw: -Math.PI * .60, pitch: -.50, zone: HOME.id };
    this.boat = { ...HOME.boat, heading: 0, mooredAt: HOME.id, lookYaw: 0, ...restBoat(),
      fuel: VESSEL.initialFuel, reserveFuel: 0, hull: 100, engineOn: false, lightOn: false,
      deckSide: 0, deckAlong: -.38 };
    this.boatEvents = [];
    this.motorSoundIn = 0;
    this.cargo = [];
    this.carried = null;
    this.pocket = Array(POCKET_SLOTS).fill(null);
    this.deposited = new Set(delta.collected ?? []);
    this.collected = new Set(this.deposited);
    this.opened = new Set(delta.opened ?? []);
    this.notes = new Set(delta.notes ?? []);
    this.visited = new Set(delta.visited ?? []);
    this.visited.add(HOME.id);
    this.remainingStock = new Map(Object.entries(delta.remaining ?? {}));
    this.lastAction = null;
    this.destination = null;
    this.setWeather();
    this.activeChunks = new Map();
    this.visibleIslands = [];
    this.currentChunk = null;
    if(delta.vessel) this.restoreVessel(delta.vessel);
    this.stream(this.player.x, this.player.z);
  }

  setWeather({ windX = .10, windZ = -.03, strength, rain=0, label = 'Переменный береговой ветер' } = {}) {
    this.weather = {
      windX: Number.isFinite(windX) ? clamp(windX, -.8, .8) : 0,
      windZ: Number.isFinite(windZ) ? clamp(windZ, -.8, .8) : 0,
      label, rain:Number.isFinite(rain) ? clamp(rain,0,1) : 0,
    };
    this.weather.strength = Number.isFinite(strength) ? clamp(strength, 0, 1) :
      clamp(Math.hypot(this.weather.windX, this.weather.windZ) / .7, 0, 1);
  }

  worldDelta() {
    const remaining = {};
    const collected = [...this.deposited];
    for (const [id, count] of this.remainingStock) {
      if (count > 1e-8) remaining[id] = count;
    }
    return { seed: this.seed, visited: [...this.visited], opened: [...this.opened],
      collected, notes: [...this.notes], remaining, vessel: this.vesselSave() };
  }

  recordDeposit(item, amount) {
    if (receiveSeaMail(this,item,amount)) return;
    if (amount <= 0 || !this.resourceStock.has(item.id)) return;
    const before = this.remainingStock.get(item.id) ?? this.resourceStock.get(item.id);
    const remaining = before - amount;
    if (remaining > 1e-8) this.remainingStock.set(item.id, remaining);
    else {
      this.deposited.add(item.id);
      this.remainingStock.delete(item.id);
    }
  }

  get remaining() { return this.morning ? Math.max(0, TIMING.morning - this.elapsed) : 0; }

  startNight() {
    if (!this.morning) return false;
    this.morning = false;
    return true;
  }

  islandById(id) {
    return this.islandsById.get(id) ?? (id === '0:1' ? this.islands[0] : null);
  }

  setAwakeningRise(value) {
    const rise=Math.max(0,Math.min(1,Number(value)||0));
    this.awakeningRise=rise;
    const previous=this.islandById('abyss');
    if(rise>0 && !previous){
      const [island]=createArchipelago(this.seed,[ABYSS_SITE]);
      this.islands=[...this.islands,island];
      this.islandsById.set(island.id,island);
      this.docks.push(...island.docks);
    }else if(!rise && previous){
      this.islands=this.islands.filter(i=>i!==previous);
      this.islandsById.delete('abyss');
      this.activeChunks.delete('abyss');
      this.docks=this.docks.filter(d=>d.islandId!=='abyss');
      if(this.destination===previous.dock.id)this.destination=null;
    }else return;
    this.currentChunk=null;
    const eye=this.afloat?this.boat:this.player;
    this.stream(eye.x,eye.z);
  }

  dockById(id) {
    return this.docks.find((dock) => dock.id === id) ?? this.islandById(id)?.dock ?? null;
  }

  stream(x, z) {
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const key = cx + ':' + cz;
    if (this.currentChunk === key) return;
    this.currentChunk = key;
    const anchor = { x: (cx + .5) * CHUNK_SIZE, z: (cz + .5) * CHUNK_SIZE };
    for (const island of this.islands) {
      const current = this.activeChunks.has(island.id);
      const pinned = this.player.zone === island.id || this.dockById(this.boat.mooredAt)?.islandId === island.id;
      if (pinned || distance(anchor, island) <= island.r + (current ? 255 : 215)) {
        this.activeChunks.set(island.id, island);
      } else {
        this.activeChunks.delete(island.id);
      }
    }
    this.visibleIslands = [...this.activeChunks.values()];
  }

  waterAt(x, z) {
    if (Math.abs(x) > SEA_LIMIT || Math.abs(z) > SEA_LIMIT || homeBoatBlocked(x, z)) return false;
    if (this.rocks.some((rock) => Math.hypot(x - rock.x, z - rock.z) < rock.r + .28)) return false;
    return this.islands.every((island) => {
      if(island.id==='abyss' && this.awakeningRise<1)return true;
      if (Math.abs(island.x - x) > island.w * 1.25 || Math.abs(island.z - z) > island.d * 1.25) return true;
      const y = terrainAt(island, x, z);
      return (y === null || y < -.25) && !island.docks.some((dock) => rampAt(dock.runway, x, z) !== null);
    });
  }

  canSail(x, z, heading = 0) {
    const dx = Math.sin(heading), dz = Math.cos(heading);
    return HULL_SAMPLES.every(([side, along]) =>
      this.waterAt(x + dx * along + dz * side, z + dz * along - dx * side));
  }

  clearWaterPath(from, to, heading) {
    const samples = Math.ceil(distance(from, to) / .45);
    for (let n = 1; n <= samples; n++) {
      const t = n / samples;
      if (!this.canSail(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, heading)) return false;
    }
    return true;
  }

  landHeight(zone, x, z, radius = .26) {
    if(zone==='abyss' && this.awakeningRise<1)return null;
    if (zone === HOME.id) return homeLandHeight(x, z);
    const island = this.islandById(zone);
    return island ? islandSurface(island, x, z, this.opened, radius) : null;
  }

  lineOfSight(zone, from, to) {
    const island = this.islandById(zone);
    return Boolean(island && islandSight(island, from, to, this.opened));
  }

  // Returns the roof/floor and surface the camera, footsteps and sound mix use.
  location(point = this.player) {
    if (this.afloat) return { indoor: false, surface: 'wood', building: null };
    const { x, z, y } = point;
    if (point.zone === 'home' && y<HARBOR.y+HARBOR.eaves && harborInside(x,z)) {
      return {indoor:true,surface:'wood',building:{id:'chandlery',name:'Оружейная у причала',floor:HARBOR.y}};
    }
    const island = this.islandById(point.zone);
    if (!island) return { indoor: false, surface: y < 1.05 ? 'wood' : 'stone', building: null };
    const building = island.buildings.find((b) => Math.abs(b.x - x) < b.w / 2 &&
      Math.abs(b.z - z) < b.d / 2 && Math.abs(b.floor - y) < .35);
    if (building) return { indoor: true, surface: ['brick', 'stone', 'fort'].includes(building.style) ? 'stone' : 'wood', building };
    const dock = island.docks.find((d) => rampAt(d.runway, x, z) !== null || rampAt(d.ramp, x, z) !== null);
    const path = island.paths.some(({points,width}) => points.some((next,i) =>
      i && segmentDistance(point, points[i-1], next) < width*.5));
    return { indoor: false, surface: dock ? dock.style : path || y < island.h * .6 ? 'gravel' : 'grass', building: null };
  }

  surfaceAt(point) { return this.location(point).surface; }

  resourceAvailable(item) {
    return !this.collected.has(item.id) && (this.remainingStock.get(item.id) ?? item.count ?? 1) > 1e-8;
  }

  canSee(target, omit) {
    const { x, y, z, yaw, pitch, zone } = this.player;
    const island = this.islandById(zone);
    if (!island) return false;
    const eye = { x, y: y + 1.65, z };
    const dx = target.x - x, dy = target.y - eye.y, dz = target.z - z;
    const horizontal = Math.hypot(dx, dz);
    const dot = (dx * -Math.sin(yaw) * Math.cos(pitch) + dy * Math.sin(pitch) -
      dz * Math.cos(yaw) * Math.cos(pitch)) / Math.hypot(dx, dy, dz);
    return horizontal <= INTERACTION_REACH && dot > .82 && islandSight(island, eye, target, this.opened, omit);
  }

  targeted() {
    const island = this.islandById(this.player.zone);
    if (!island) return null;
    let target = null, nearest = Infinity;
    for (const building of island.buildings) {
      if (distance(this.player, building) > Math.hypot(building.w, building.d) / 2 + 4) continue;
      for (const entity of [...building.entries, ...building.fixtures]) {
        if (entity.target && !entity.station && !entity.items.length && !entity.note && !entity.key) continue;
        const point = entity.target ?? this.doorHandle(entity);
        const reach = distance(this.player, point);
        if (reach < nearest && this.canSee(point, entity.id)) {
          target = entity;
          nearest = reach;
        }
      }
    }
    return target;
  }

  doorHandle(door) {
    if (!this.opened.has(door.id)) return door.handle;
    const yaw = ['east','west'].includes(door.side) ? Math.PI / 2 : 0;
    const hingeX = door.x - Math.cos(yaw) * door.width * .5;
    const hingeZ = door.z + Math.sin(yaw) * door.width * .5;
    const angle = yaw + Math.PI * .57;
    return {
      x: hingeX + Math.cos(angle) * door.width * .82,
      z: hingeZ - Math.sin(angle) * door.width * .82,
      y: door.handle.y,
    };
  }

  get pocketCount() { return this.pocket.filter(Boolean).length; }
  get pocketGoods() { return this.pocket.filter((item) => item?.kind); }

  nearResource() {
    if (this.player.zone === HOME.id || this.carried) return null;
    const target = this.targeted();
    return target && this.opened.has(target.id) ? target.items?.find((item) => this.resourceAvailable(item)) ?? null : null;
  }

  nearBoat() {
    const dock = this.dockById(this.boat.mooredAt);
    return Boolean(!this.afloat && dock?.islandId === this.player.zone && distance(this.player, dock.foot) < LAND_REACH);
  }

  mooringCandidates() {
    return this.docks.filter((dock) => (!dock.extra || this.effects.extraLine) &&
      (dock.islandId!=='abyss' || this.awakeningRise===1));
  }

  nearMooring() {
    if (this.boat.mooredAt) return null;
    const { boat } = this;
    if (Math.abs(boat.speed) > MOORING_SPEED) return null;
    let closest = null, bestDistance = Infinity;
    for (const dock of this.mooringCandidates()) {
      const reach = distance(boat, dock.boat);
      if (reach >= bestDistance || reach > (dock.extra ? 5.5 : 4.3) ||
        this.landHeight(dock.islandId, dock.foot.x, dock.foot.z) === null ||
        !this.canSail(dock.boat.x, dock.boat.z, dock.heading + Math.PI) ||
        !this.clearWaterPath(boat, dock.boat, dock.heading + Math.PI)) continue;
      closest = dock;
      bestDistance = reach;
    }
    return closest;
  }

  atEntrance() {
    return !this.afloat && this.player.zone === HOME.id && distance(this.player, HOME.entrance) < 1.15 &&
      Math.abs(this.player.y - (HOME.entrance.y ?? 1.55)) < .55;
  }

  voyageEstimate() {
    const pos = this.afloat ? this.boat : this.player;
    const direct = distance(pos, HOME.boat);
    const course = Math.atan2(HOME.boat.x - pos.x, HOME.boat.z - pos.z);
    const headwind = this.weather.windX * Math.sin(course) + this.weather.windZ * Math.cos(course);
    const precision = this.effects.navigation ? 1 : 1.43;
    const current = this.player.zone !== HOME.id && !this.afloat ? distance(this.player, this.dockById(this.boat.mooredAt)?.foot ?? this.boat) / 2.9 : 0;
    const motoring = this.boat.engineOn ? Math.min(direct, this.motorRange()) : 0;
    const rowingSpeed = Math.max(1.3, this.cruiseSpeed(false) + headwind * .52 - .32);
    const motorSpeed = Math.max(1.3, this.cruiseSpeed(true) + headwind * .52 - .32);
    const required = motoring / motorSpeed + (direct-motoring) / rowingSpeed + current;
    const spread = (.12 + this.weather.strength * .27) * precision;
    return { min: Math.max(0, Math.round(required * (1 - spread))), max: Math.ceil(required * (1 + spread) + current * .32) };
  }

  get headingDegrees() { return ((180 - Math.round(this.boat.heading * 180 / Math.PI)) % 360 + 360) % 360; }

  mapData() {
    const mark = (dock) => ({ id: dock.id, islandId: dock.islandId, x: dock.post.x, z: dock.post.z, label: dock.label, extra: !!dock.extra });
    const known = (dock) => dock.islandId==='abyss' ? this.awakeningRise===1 : this.visited.has(dock.id) ||
      (this.effects.navigation && this.visited.has(dock.islandId) && dock === this.islandById(dock.islandId)?.dock);
    return {
      islands: this.islands.map((island) => {
        const visited = this.visited.has(island.id);
        return {
          id: island.id, name: island.name, x: island.x, z: island.z, visited,
          outline: visited ? island.outline.map(({x,z}) => ({ x, z })) : [],
          berths: island.docks.filter(known).map(mark),
          hint: visited ? island.hint : 'Берег не обследован',
        };
      }),
      docks: this.docks.filter(known).map(mark),
      distress:chartSeaMail(this),
      notes: this.islands.flatMap((island) => island.notes.filter((note) => this.notes.has(note.id))).concat(mailJournal(this) ?? []),
      heading: this.headingDegrees,
      returnTime: this.voyageEstimate(),
      motorRange: Math.floor(this.motorRange()),
      weather: this.weather,
      position: { x: (this.afloat ? this.boat : this.player).x, z: (this.afloat ? this.boat : this.player).z },
    };
  }

  navigation() {
    if (!this.afloat && this.player.zone===HOME.id && this.location().indoor)
      return 'Подойдите к верстаку · E — снабжение, поручения и наём';
    if (!this.afloat && this.player.zone === 'quarantine') {
      const hint = capeRouteHint(this);
      if (hint) return hint;
    }
    if (!this.afloat) return this.player.zone === HOME.id
      ? 'WASD — берег и тропа к маяку · F — выгрузка'
      : 'E — обыск и действия · F — погрузка у лодки';
    if (this.boat.mooredAt) return 'F — отвязаться · E — сойти на берег';
    const dock = this.navigationDock();
    const route = this.navigationTarget(dock);
    const delta = angleDelta(Math.atan2(route.x - this.boat.x, route.z - this.boat.z), this.boat.heading);
    const side = Math.abs(delta) < .18 ? 'прямо' : Math.abs(delta) > 2.8 ? 'позади' : delta > 0 ? 'слева' : 'справа';
    const metres = Math.round(distance(this.boat, dock.boat));
    const heading = this.effects.navigation ? ' · курс ' + this.headingDegrees + '°' : '';
    const reserve = this.boat.engineOn && this.motorRange() < metres ? ' · топлива до берега не хватит' : '';
    const leg = route === dock.boat ? metres + ' м, ' + side : metres + ' м · по фарватеру ' + side;
    const controls = this.availableFuel <= 0 || this.boat.hull < VESSEL.engineHullLimit
      ? ' · W — грести · A/D — поворот' : ' · K — мотор';
    const light = this.effects.workLight && this.availableFuel > 0 ? ' · L — фара' : '';
    return dock.label + ' · ' + leg + heading + reserve + controls + light;
  }

  navigationDock() {
    const pine = this.islands[0];
    const selected = this.dockById(this.destination);
    if (selected && (!selected.extra || this.effects.extraLine)) return selected;
    if (!this.morning || this.cargo.length >= this.cargoSlots || this.cargo.length > 0) return HOME;
    if (!this.visited.has(pine.id)) return pine.dock;
    const candidates = this.mooringCandidates().filter((dock) => dock !== HOME);
    return candidates.reduce((best, dock) => distance(this.boat, dock.boat) < distance(this.boat, best.boat) ? dock : best, pine.dock);
  }

  navigationTarget(dock = this.navigationDock()) {
    const { boat } = this;
    const crossTrack = Math.abs(boat.x - HOME.boat.x);
    if (dock === HOME) {
      if (boat.z > HOME_CHANNEL.z + 2 || (crossTrack > 4.8 && boat.z > HOME.approach.z + 8)) {
        return HOME_CHANNEL;
      }
      if (boat.z > HOME.approach.z + .9 || (boat.x < 1.05 && boat.z < 18) ||
        (boat.z < HOME.boat.z - 1 && crossTrack > 3)) return HOME.approach;
      return dock.boat;
    }
    if (crossTrack < 12 && boat.z >= HOME.boat.z - 2 && boat.z < HOME_CHANNEL.z - 1.45) return HOME_CHANNEL;
    const approach = dock.approach ?? dock.boat;
    if (distance(boat, approach) < 7.7 || distance(boat, dock.boat) < 15) return dock.boat;
    return approach;
  }

  survey(point) {
    for (const dock of this.docks) {
      if (distance(dock.post, point) < 17) {
        this.visited.add(dock.id);
      }
    }
  }

  chooseDestination(id) {
    const dock = this.dockById(id);
    if (!dock || (dock.extra && !this.effects.extraLine) || (dock.islandId==='abyss' && this.awakeningRise!==1)) return false;
    this.destination = dock.id;
    return true;
  }

  action(type, entity, text = '', noise = 0) {
    this.lastAction = { type, id:entity?.id, station:entity?.station, handle:Boolean(entity?.handle), lock:entity?.lock, text, noise };
    return type;
  }

  moor() {
    const dock = this.nearMooring();
    if (!dock) return null;
    const heading = angleDelta(dock.heading + Math.PI, 0);
    Object.assign(this.boat, dock.boat, restBoat(), { heading, mooredAt: dock.id, lookYaw: 0 });
    this.boat.engineOn = this.boat.lightOn = false;
    this.player.yaw = (heading + Math.PI) % TWO_PI;
    this.player.pitch = -.10;
    this.visited.add(dock.id);
    return this.action('moor', dock, 'Лодка привязана', .19);
  }

  interactionFor(entity) {
    if (!entity) return null;
    if (entity.station) {
      const operation = stationInteraction(this, entity);
      if (operation) return operation;
    }
    const open = this.opened.has(entity.id);
    const { player } = this;
    if (entity.handle) {
      const metal = entity.lock === 'metal';
      const closedLatch = entity.lock === 'latch' && !this.opened.has(entity.id + '/unlatched');
      if (open) {
        if (Math.abs(player.x - entity.x) < entity.w / 2 + .36 &&
            Math.abs(player.z - entity.z) < entity.d / 2 + .36) return null;
        return { type: 'close', text: 'Закрыть дверь', noise: metal ? .68 : .25 };
      }
      if (closedLatch && distance(player, entity.inside) >= distance(player, entity.outside)) {
        return { type: 'blocked', text: 'Засов открывается изнутри' };
      }
      return closedLatch ? { type: 'unlock', text: 'Отодвинуть засов', noise: .57 } :
        { type: 'open', text: 'Открыть дверь', noise: metal ? .82 : .22 };
    }
    const hasContents = entity.items.length || entity.note || entity.key;
    if (!hasContents) return null;
    if (!open && entity.lock && !this.pocket.some((key) => key?.id === entity.lock)) {
      return { type: 'blocked', text: 'Нужен ключ · ' + entity.name };
    }
    if (!open) return { type: entity.lock ? 'unlock' : 'open', text: 'Открыть: ' + entity.name, noise: .24 };
    if (entity.key && !this.pocket.some((key) => key?.id === entity.key.id)) {
      if (this.pocketCount >= POCKET_SLOTS) return { type: 'blocked', text: 'Карманы заняты' };
      return { type: 'key', text: 'Взять ключ' };
    }
    if (entity.note && !this.notes.has(entity.note.id)) return { type: 'read', text: 'Прочитать: ' + entity.note.title };
    const item = entity.items.find((candidate) => this.resourceAvailable(candidate));
    if (!item) return { type: 'blocked', text: entity.note ? entity.note.title + ' · прочитано' : entity.name + ' · пусто' };
    const amount = this.remainingStock.get(item.id) ?? item.count;
    const fitsPocket = item.kind === 'chart' || (item.kind === 'parts' && amount === 1);
    const pocket = fitsPocket && this.pocketCount < POCKET_SLOTS;
    if (fitsPocket && !pocket && this.carried) return { type: 'blocked', text: 'Карман (' + POCKET_SLOTS + '/' + POCKET_SLOTS + ') и рука заняты' };
    if (!pocket && this.carried) return { type: 'blocked', text: 'Руки заняты' };
    return { type: 'collect', text: 'Взять: ' + RESOURCE_NAMES[item.kind] + ' (' + amount + ' ' + RESOURCE_DEFS[item.kind].unit + ')' +
      (pocket ? ' · карман ' + this.pocketCount + '/' + POCKET_SLOTS : ''), noise: RESOURCE_DEFS[item.kind].noise * .28, item, pocket };
  }

  interact() {
    this.lastAction = null;
    if (this.afloat) {
      if (!this.boat.mooredAt) return interactSeaMail(this) ?? this.moor();
      const dock = this.dockById(this.boat.mooredAt);
      if (!dock) return null;
      const y = this.landHeight(dock.islandId, dock.foot.x, dock.foot.z);
      if (y === null) return this.action('blocked', dock, 'Берег здесь недоступен');
      Object.assign(this.player, dock.foot, {
        zone: dock.islandId, y, yaw: dock === HOME ? 0 : dock.yaw, pitch: 0,
      });
      this.visited.add(dock.islandId);
      this.visited.add(dock.id);
      this.afloat = false;
      return this.action('land', dock);
    }
    if (this.nearBoat()) {
      if (this.carried) return this.action('blocked', null, 'Погрузите припасы или освободите руки');
      this.afloat = true;
      this.boat.lookYaw = 0;
      this.player.yaw = (this.boat.heading + Math.PI) % TWO_PI;
      this.player.pitch = -.10;
      return this.action('board', this.dockById(this.boat.mooredAt));
    }
    const entity = this.targeted();
    const interaction = this.interactionFor(entity);
    if (!interaction) return null;
    const { type, item, text, noise, pocket } = interaction;
    if (interaction.result) {
      operateStation(this, interaction);
      return this.action(type, entity, interaction.result, noise);
    }
    if (type === 'open' || type === 'unlock') this.opened.add(entity.id);
    if (type === 'close') this.opened.delete(entity.id);
    if (type === 'unlock' && entity.lock === 'latch') {
      this.opened.add(entity.id + '/unlatched');
      const exit = this.islandById(this.player.zone)?.docks[1];
      if (exit) this.visited.add(exit.id);
    }
    if (type === 'read') {
      this.notes.add(entity.note.id);
      return this.action(type, entity.note, entity.note.text, noise);
    }
    if (type === 'key') this.pocket[this.pocket.indexOf(null)] = entity.key;
    if (type === 'collect') {
      this.collected.add(item.id);
      const count = this.remainingStock.get(item.id) ?? item.count;
      if (pocket) this.pocket[this.pocket.indexOf(null)] = { ...item, count };
      else this.carried = { ...item, count };
      const where = pocket ? 'В кармане (' + this.pocketCount + '/' + POCKET_SLOTS + ')' : 'В руках';
      return this.action(type, item, where + ' · ' + RESOURCE_NAMES[item.kind] + ' × ' + count, noise);
    }
    return this.action(type, item ?? entity, text, noise);
  }

  cargoAction(inventory) {
    this.lastAction = null;
    if (this.afloat) {
      if (!this.boat.mooredAt) return this.moor();
      this.boat.mooredAt = null;
      Object.assign(this.boat, restBoat());
      return this.action('untie', null, 'Фал отвязан', .1);
    }
    if (!this.nearBoat()) return this.carried ? this.action('blocked', null, 'Погрузка доступна у привязанной лодки') : null;
    if (this.carried) {
      if (this.cargo.length >= this.cargoSlots) return this.action('full', this.carried, 'Трюм полон');
      this.cargo.push(this.carried);
      this.carried = null;
      return this.action('load', this.cargo.at(-1), 'Груз уложен в трюм', .25);
    }
    if (this.player.zone !== HOME.id) return null;
    const smallItems = this.pocketGoods;
    if (!inventory || this.cargo.length + smallItems.length === 0) return null;
    let unloaded = 0;
    for (const item of [...this.cargo, ...smallItems]) {
      const key = STORE_KEYS[item.kind];
      if (!key || !Number.isFinite(item.count) || item.count <= 0) continue;
      const stored = Number.isFinite(inventory[key]) ? Math.max(0, inventory[key]) : 0;
      const amount = Math.min(item.count, STORAGE_LIMITS[key] - stored);
      if (amount > 0) {
        inventory[key] = stored + amount;
        item.count -= amount;
        unloaded += amount;
        this.recordDeposit(item, amount);
      }
    }
    this.cargo = this.cargo.filter((item) => item.count > 1e-8);
    this.pocket = this.pocket.map((item) => item?.kind && item.count <= 1e-8 ? null : item);
    return this.action(unloaded > 0 ? 'unload' : 'full', null, unloaded > 0 ? 'Груз принят на склад' : 'Склад заполнен');
  }

  takeCargo(index) {
    if (!this.nearBoat() || this.carried || !Number.isInteger(index) || !this.cargo[index]) return false;
    this.carried = this.cargo.splice(index, 1)[0];
    this.action('take', this.carried, 'Груз снят с лодки', .24);
    return true;
  }

  loadFactor() {
    return this.cargo.reduce((total, item) => {
      const def = RESOURCE_DEFS[item.kind];
      return total + (def ? def.baseMass + item.count * def.mass : .2);
    }, 0);
  }

  get availableFuel() {
    return this.boat.fuel + (this.effects.reserveTank ? this.boat.reserveFuel : 0);
  }

  get tankCapacity() { return VESSEL.mainTank + (this.effects.reserveTank ? VESSEL.reserveTank : 0); }

  applyBoatEffects(effects = {}) {
    const capacity = effects.cargoSlots ?? CARGO_SLOTS;
    if (!Number.isInteger(capacity) || capacity < this.cargo.length || capacity < 1) return false;
    this.effects = effects;
    this.cargoSlots = capacity;
    if (!effects.workLight) this.boat.lightOn = false;
    if (this.availableFuel <= 0) this.boat.engineOn = this.boat.lightOn = false;
    return true;
  }

  vesselSave() {
    const { fuel, reserveFuel, hull, engineOn, lightOn } = this.boat;
    return { fuel, reserveFuel, hull, engineOn, lightOn };
  }

  restoreVessel(data) {
    if (!data || ![data.fuel, data.reserveFuel, data.hull].every(Number.isFinite)) return false;
    const b = this.boat;
    b.fuel = clamp(data.fuel, 0, VESSEL.mainTank);
    b.reserveFuel = clamp(data.reserveFuel, 0, VESSEL.reserveTank);
    b.hull = clamp(data.hull, 0, 100);
    const underWay = this.afloat && !b.mooredAt && this.availableFuel > 0;
    b.engineOn = underWay && b.hull >= VESSEL.engineHullLimit && data.engineOn === true;
    b.lightOn = underWay && !!this.effects.workLight && data.lightOn === true;
    this.boatEvents.length = 0;
    this.motorSoundIn = 0;
    return true;
  }

  boatEvent(type, text, noise) {
    if (this.boatEvents.length >= 16) this.boatEvents.shift();
    const berth = this.docks.find(dock => distance(this.boat,dock.foot) <= 17);
    this.boatEvents.push({ type, text, noise, x: this.boat.x, y: .2, z: this.boat.z, zone: berth?.islandId ?? 'sea' });
  }

  drainBoatEvents() { return this.boatEvents.splice(0); }

  toggleEngine() {
    if (!this.afloat || this.boat.mooredAt) return this.action('blocked', null, 'Сначала сядьте в лодку и отдайте фал');
    const b = this.boat;
    if (!b.engineOn && b.hull < VESSEL.engineHullLimit) return this.action('blocked', null, 'Крепление мотора повреждено. Вёсла работают');
    if (!b.engineOn && this.availableFuel <= 0) return this.action('blocked', null, 'Бак пуст. Возвращайтесь на вёслах');
    b.engineOn = !b.engineOn;
    this.setOarDrive(0, 0);
    this.motorSoundIn = .65;
    this.boatEvent(b.engineOn ? 'engineStart' : 'engineStop', '', b.engineOn ? .72 : .17);
    return this.action('engine', null, b.engineOn ? 'Мотор запущен' : 'Мотор заглушён. Лодка идёт на вёслах');
  }

  toggleWorkLight() {
    if (!this.afloat || this.boat.mooredAt) return this.action('blocked', null, 'Поисковый огонь доступен на ходу');
    if (!this.effects.workLight) return this.action('blocked', null, 'Установите носовой фонарь в мастерской');
    if (!this.boat.lightOn && this.availableFuel <= 0) return this.action('blocked', null, 'Для фонаря нужно масло в баке');
    this.boat.lightOn = !this.boat.lightOn;
    return this.action('lamp', null, this.boat.lightOn ? 'Носовой фонарь зажжён' : 'Носовой фонарь погашен');
  }

  serviceBoat(kind, inventory) {
    const atDock = this.boat.mooredAt === HOME.id && (this.afloat || this.nearBoat());
    if (!atDock || !inventory) return this.action('blocked', null, 'Обслуживание у причала маяка');
    const b = this.boat;
    if (kind === 'fuel') {
      const room = this.tankCapacity - this.availableFuel;
      if (room < .001) return this.action('blocked', null, 'Баки полны');
      if (!(Number.isFinite(inventory.oil) && inventory.oil > 0)) return this.action('blocked', null, 'На складе закончилось масло');
      const litres = Math.min(1, room, inventory.oil);
      const main = Math.min(litres, VESSEL.mainTank - b.fuel);
      b.fuel += main;
      b.reserveFuel += litres - main;
      inventory.oil -= litres;
      return this.action('fuel', null, 'В бак перелито ' + litres.toFixed(2) + ' л со склада');
    }
    if (kind !== 'repair') return this.action('blocked', null, 'Неизвестный вид обслуживания');
    if (b.hull >= 100) return this.action('blocked', null, 'Корпус исправен');
    if (!(Number.isFinite(inventory.parts) && inventory.parts >= 1)) return this.action('blocked', null, 'Для заплаты нужна одна запчасть на складе');
    inventory.parts--;
    b.hull = Math.min(100, b.hull + VESSEL.repairPerPart);
    return this.action('repair', null, 'Заплата установлена · корпус ' + Math.round(b.hull) + '%');
  }

  boatStatus() {
    const b = this.boat;
    return (b.engineOn ? 'Мотор' : 'Вёсла') + ' · ' + this.availableFuel.toFixed(1) + '/' + this.tankCapacity +
      ' л · корпус ' + Math.ceil(b.hull) + '%' + (b.lightOn ? ' · огонь' : '');
  }

  cruiseSpeed(motor = this.boat.engineOn) {
    const base = motor ? (this.effects.propeller ? VESSEL.tunedSpeed : VESSEL.motorSpeed) : FORWARD_SPEED;
    const hullFactor = .54 + .46 * this.boat.hull / 100;
    const plateMass = this.effects.hullPlate ? .14 : 0;
    const payload = this.loadFactor() + (this.effects.reserveTank ? this.boat.reserveFuel * .18 : 0);
    return Math.max(1.7, base * hullFactor - payload * .20 - plateMass);
  }

  motorBurn(throttle) {
    return VESSEL.idleBurn + VESSEL.runningBurn * Math.abs(throttle) *
      (1 + this.loadFactor() * .06) * (this.effects.propeller ? 1.24 : 1);
  }

  motorRange() {
    if (this.boat.hull < VESSEL.engineHullLimit) return 0;
    const burn = this.motorBurn(1) + (this.boat.lightOn ? VESSEL.lampBurn : 0);
    return this.cruiseSpeed(true) * this.availableFuel / burn;
  }

  powerStep(dt, throttle) {
    const b = this.boat;
    if (!b.engineOn && !b.lightOn) return;
    const burn = b.engineOn ? this.motorBurn(throttle) : 0;
    const priorFuel = this.availableFuel;
    const used = dt * (burn + (b.lightOn ? VESSEL.lampBurn : 0));
    const reserve = this.effects.reserveTank ? Math.min(used, b.reserveFuel) : 0;
    b.reserveFuel -= reserve;
    b.fuel = Math.max(0, b.fuel - (used - reserve));
    if (this.availableFuel <= 0) {
      b.engineOn = b.lightOn = false;
      this.boatEvent('engineDry', 'Бак пуст. До маяка можно дойти на вёслах', .38);
      return;
    }
    if (this.availableFuel < .45 && priorFuel >= .45) {
      this.boatEvent('lowFuel', 'Остаток масла меньше половины литра', .05);
    }
    if (b.engineOn) {
      this.motorSoundIn -= dt;
      if (this.motorSoundIn <= 0) {
        this.motorSoundIn += .82;
        this.boatEvent('motor', '', .38 + .47 * Math.abs(throttle));
      }
    }
  }

  stroke(side, effort = 1) {
    const { boat } = this;
    if (!this.afloat || boat.mooredAt || (side !== 'left' && side !== 'right')) return false;
    const oar = boat.oars[side];
    if (this.elapsed - oar.manualAt < ROW_COOLDOWN) return false;
    const impulse = clamp(effort, 0, 1) / (1 + this.loadFactor() * .11);
    // An oar pushes on its own side, turning the bow away from that side.
    const turn = (side === 'left' ? -.95 : .95) * impulse;
    boat.oarTurn = clamp(boat.oarTurn + turn, -1.05, 1.05);
    if (boat.speed < 1.12) boat.speed = Math.min(1.12, boat.speed + .55 * impulse);
    boat.side = side;
    boat.lastStroke = this.elapsed;
    oar.manualAt = this.elapsed;
    oar.effort = clamp(effort, 0, 1);
    return true;
  }

  setOarDrive(left, right) {
    const boat = this.boat;
    boat.oars.left.drive = left;
    boat.oars.right.drive = right;
    boat.pulling = Boolean(left || right);
    boat.rowingSince = boat.pulling ? boat.rowingSince ?? this.elapsed : null;
  }

  stepBoat(dt, throttle, steer, effort) {
    const { boat } = this;
    this.powerStep(dt, throttle);
    const motor = boat.engineOn, cruise = this.cruiseSpeed();
    if (motor) this.setOarDrive(0, 0);
    else {
      // Port (+X looking forward along +Z) drives a starboard turn; a pivot uses opposing strokes.
      const scale = Math.max(1, Math.abs(throttle) + Math.abs(steer));
      const left = (throttle + steer) / scale, right = (throttle - steer) / scale;
      this.setOarDrive(left, right);
      throttle = (left + right) * .5;
      steer = (left - right) * .5;
    }
    const targetSpeed = throttle >= 0 ? throttle * cruise * (motor ? 1 : .72 + effort * .28) : throttle * (motor ? 1.7 : 1.3);
    const braking = targetSpeed * boat.speed < 0;
    if (throttle) {
      const acceleration = braking ? (motor ? 4.7 : 3.6) : motor ? 2.6 : (throttle > 0 ? 2.0 : 1.05) * (.6 + effort * .4);
      // Brake to rest before engaging the opposite stroke.
      const target = braking ? 0 : targetSpeed;
      boat.speed += clamp(target - boat.speed, -acceleration * dt, acceleration * dt);
    } else {
      boat.speed *= Math.exp(-1.52 * dt);
      if (Math.abs(boat.speed) < .045) boat.speed = 0;
    }

    const targetTurn = -steer * (1.05 - .25 * Math.min(1, Math.abs(boat.speed) / cruise));
    boat.turnRate += (targetTurn - boat.turnRate) * -Math.expm1(-9 * dt);
    const oarDecay = -Math.expm1(-6 * dt);
    const yaw = boat.turnRate * dt + boat.oarTurn * oarDecay / 6;
    boat.oarTurn *= 1 - oarDecay;
    if (Math.abs(yaw) >= 1e-6) {
      const turn = angleDelta(boat.heading + yaw, 0);
      if (this.canSail(boat.x, boat.z, turn)) boat.heading = turn;
      else {
        boat.turnRate = 0;
        boat.oarTurn = 0;
      }
    }

    const { x, z, heading } = boat;
    const dx = Math.sin(heading), dz = Math.cos(heading);
    const regional = x < -95 ? -.19 : x > 100 ? .13 : .04;
    const drift = this.effects.driftFactor ?? (this.effects.keel ? .58 : 1);
    const windX = (this.weather.windX + regional) * .52, windZ = this.weather.windZ * .52;
    const along = (boat.speed + windX * dx + windZ * dz) * dt;
    const across = (windX * dz - windZ * dx) * drift * dt;
    const nextX = x + dx * along + dz * across;
    const nextZ = z + dz * along - dx * across;
    boat.blockedFor = Math.max(0, boat.blockedFor - dt);
    if (this.canSail(nextX, nextZ, heading)) {
      Object.assign(boat, { x: nextX, z: nextZ });
    } else if (this.canSail(x + dx * along, z + dz * along, heading)) {
      // Wind pushing against a pier should not prevent sliding along it.
      boat.x += dx * along;
      boat.z += dz * along;
    } else {
      if (Math.abs(boat.speed) > 2.3 && boat.blockedFor <= 0) {
        const damage = (Math.abs(boat.speed) - 2) * (this.effects.hullPlate ? 2.8 : 5.2);
        boat.hull = Math.max(0, boat.hull - damage);
        if (boat.hull < VESSEL.engineHullLimit) boat.engineOn = false;
        this.boatEvent('hullImpact', 'Удар о мель · корпус ' + Math.ceil(boat.hull) + '%', .92);
      }
      boat.blockedFor = .35;
      boat.speed = 0;
    }
  }

  step(dt, move = {}) {
    this.elapsed += dt;
    if (this.morning && this.elapsed >= TIMING.morning - 1e-8) this.startNight();
    if (this.seaMail) stepSeaMail(this,dt);
    const { player, boat } = this;
    const yawInput = (move.lookX || 0) * .0022;
    const pitchInput = (move.lookY || 0) * .0022;
    if (this.afloat) {
      boat.deckSide ??= 0;
      boat.deckAlong ??= -.38;
      if (!boat.mooredAt) {
        const throttle = clamp(move.forward || 0, -1, 1);
        const steer = clamp(move.right || 0, -1, 1);
        const effort = clamp(move.rowEffort ?? 1, 0, 1);
        const steps = Math.ceil(dt / BOAT_STEP);
        for (let n = 0; n < steps; n++) {
          this.stepBoat(dt / steps, throttle, steer, effort);
        }
        const seat = -Math.expm1(-6 * dt);
        boat.deckSide += (0 - boat.deckSide) * seat;
        boat.deckAlong += (-.38 - boat.deckAlong) * seat;
        if (!yawInput && steer) boat.lookYaw *= Math.exp(-1.35 * dt);
      } else {
        const fwd = move.forward || 0, side = move.right || 0;
        const stride = 1.15 * dt / Math.max(1, Math.hypot(fwd, side));
        const sn = Math.sin(boat.lookYaw), cs = Math.cos(boat.lookYaw);
        boat.deckAlong = clamp(boat.deckAlong + (cs*fwd+sn*side)*stride, -.80, .88);
        const beam = .30 - .13*Math.max(0, boat.deckAlong);
        boat.deckSide = clamp(boat.deckSide + (sn*fwd-cs*side)*stride, -beam, beam);
      }
      const lookLimit = boat.mooredAt ? Math.PI : 1.12;
      boat.lookYaw = clamp(boat.lookYaw - yawInput, -lookLimit, lookLimit);
      player.yaw = (boat.heading + Math.PI + boat.lookYaw) % TWO_PI;
      player.pitch = clamp(player.pitch - pitchInput, -.72, .65);
      this.survey(boat);
      this.stream(boat.x, boat.z);
      return;
    }
    player.yaw = (player.yaw - yawInput) % TWO_PI;
    player.pitch = clamp(player.pitch - pitchInput, -1.4, 1.4);
    const forward = move.forward || 0, right = move.right || 0;
    const norm = Math.hypot(forward, right);
    if (norm) {
      const speed = (player.zone === HOME.id ? 3.5 : 3.2) * (move.running ? 1.42 : 1);
      const travel = speed * (move.speedFactor ?? 1) * dt / norm;
      const dx = (-Math.sin(player.yaw) * forward + Math.cos(player.yaw) * right) * travel;
      const dz = (-Math.cos(player.yaw) * forward - Math.sin(player.yaw) * right) * travel;
      for (const [mx, mz] of [[dx, dz], [dx, 0], [0, dz]]) {
        const x = player.x + mx, z = player.z + mz;
        const y = player.zone === HOME.id ? homeLandHeight(x, z, player.y) : this.landHeight(player.zone, x, z);
        if (y === null || Math.abs(y - player.y) > .36) continue;
        Object.assign(player, { x, y, z });
        break;
      }
    }
    this.survey(player);
    this.stream(player.x, player.z);
  }

  camera() {
    if (!this.afloat) return this.player;
    const { x, z, heading } = this.boat;
    const swing = this.boat.mooredAt ? .28 : .58 + this.weather.strength;
    const bob = Math.sin(this.elapsed * 2.1) * .065 * swing * (this.motionScale ?? 1);
    const side = this.boat.deckSide ?? 0, along = this.boat.deckAlong ?? -.38;
    return {
      x: x + Math.sin(heading)*along + Math.cos(heading)*side,
      y: -.39 + bob - .029 * this.loadFactor(),
      z: z + Math.cos(heading)*along - Math.sin(heading)*side,
      yaw: this.player.yaw, pitch: this.player.pitch,
    };
  }

  get zoneName() {
    if (this.afloat) return 'Лодка Ольма';
    if (this.player.zone === HOME.id) return this.location().building?.name ?? HOME.name;
    return this.location().building?.name ?? this.islandById(this.player.zone)?.name ?? 'Остров';
  }

  prompt() {
    if (this.afloat) {
      if (this.boat.mooredAt) return 'WASD — по лодке · F — отвязать · E — сойти';
      const mail=mailPrompt(this);
      if(mail)return mail;
      const dock = this.nearMooring();
      if (dock) return 'F / E — привязать: ' + dock.label;
      const close = this.docks.find((berth) => distance(this.boat, berth.boat) < (berth.extra ? 7.5 : 6.3));
      if (close?.extra && !this.effects.extraLine) return 'Для этой опоры нужен дополнительный фал';
      if (close && Math.abs(this.boat.speed) > MOORING_SPEED) return 'Сбавьте ход для швартовки';
      if (this.boat.blockedFor > 0) return 'Мель · S — назад · A/D — повернуть';
      return '';
    }
    if (this.atEntrance()) return 'Вход в маяк';
    if (this.nearBoat()) {
      if (this.carried) return this.cargo.length < this.cargoSlots ? 'F — погрузить припасы' : 'Трюм полон';
      if (this.cargo.length || this.pocketGoods.length) return this.player.zone === HOME.id ? 'F — выгрузить на склад · E — сесть в лодку' : 'E — сесть в лодку';
      return 'E — сесть в лодку';
    }
    const next = this.interactionFor(this.targeted());
    if (next) return next.type === 'blocked' ? next.text : 'E — ' + next.text;
    return this.player.zone !== HOME.id && this.cargo.length >= this.cargoSlots ? 'Трюм полон · возвращайтесь к лодке' : '';
  }
}

import { harborInside, HARBOR } from './harbor-art-layout.js';
