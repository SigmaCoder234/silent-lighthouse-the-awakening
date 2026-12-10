import { recoverSavedHomeFoot } from './tower-layout.js';

// The session contains simulation data. Scene resources, input devices and pathfinding
// caches are reconstructed by the same reset routines used for a new expedition.
const boatFields = ['x', 'z', 'heading', 'speed', 'turnRate', 'lookYaw', 'oarTurn', 'lastStroke', 'side', 'mooredAt', 'blockedFor', 'deckAlong', 'deckSide'];
const keeperFields = ['x', 'y', 'z', 'yaw', 'pitch', 'pos', 'target', 'stairFlight', 'physical'];
const beamFields = ['angle', 'targetAngle', 'mode', 'tank', 'storage', 'lampOn', 'kg', 'kService'];
const lampFields = ['w', 'windAcc', 'c', 'glassProgress', 'smoking', 'wickOpen', 'wickStage',
  'nextSmokeAt', 'wicks', 'boards', 'carriedOil', 'carryingWick'];
const survivalFields = ['time', 'stamina', 'health', 'lastEffort', 'nextFootstep', 'nextIncursion',
  'nextSwing', 'swingTime', 'weapon', 'rounds', 'attack', 'attackReady', 'reloadUntil', 'reloadDuration', 'flashUntil', 'hitUntil',
  'heardUntil', 'heardLevel', 'serial', 'barriers', 'drops', 'enemies','belowEvent'];
const islandActorFields = ['zone', 'x', 'y', 'z', 'index', 'heading', 'stage', 'stageStarted', 'until',
  'health', 'target', 'seen', 'lastSight', 'nextCue', 'blockedSince', 'blockedTarget', 'blockedVersion',
  'blockedUntil', 'attackHit', 'attackStopped', 'retreatAttempts','archetype','soundUntil'];
const assistantFields = ['duty', 'x', 'y', 'z', 'index', 'heading', 'oil', 'walking', 'status'];
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const finitePoint = p => record(p) && Number.isFinite(p.x) && Number.isFinite(p.z);
const fields = (obj, keys) => Object.fromEntries(keys.filter(key => obj[key] !== undefined).map(key => [key, obj[key]]));
const copy = data => JSON.parse(JSON.stringify(data, (_key, value) =>
  value === -Infinity ? -1e12 : value === Infinity ? 1e12 : value));

function resumeRowing(expedition, saved) {
  const {boat,elapsed}=expedition;
  if (!expedition.afloat || boat.mooredAt || !boat.oars) return;
  const validTime=t=>Number.isFinite(t) && t>=0 && t<=elapsed;
  const rowing=!boat.engineOn && validTime(saved.rowingSince);
  for (const side of ['left','right']) {
    const src=saved.oars?.[side], dst=boat.oars[side];
    const oldClick=saved.side===side && validTime(saved.lastStroke) ? saved.lastStroke : -Infinity;
    dst.manualAt=validTime(src?.manualAt) ? src.manualAt : oldClick;
    dst.effort=Number.isFinite(src?.effort) ? Math.min(1,Math.max(0,src.effort)) : 1;
    dst.drive=rowing && Number.isFinite(src?.drive) ? Math.min(1,Math.max(-1,src.drive)) : 0;
  }
  boat.pulling=Boolean(boat.oars.left.drive || boat.oars.right.drive);
  boat.rowingSince=boat.pulling ? saved.rowingSince : null;
}

export function makeCheckpoint(engine, day) {
  const { expedition: e, world: w, survival: s } = engine;
  if (!engine.expeditionStarted || !['WALK','BEAM_CONTROL','EXPEDITION'].includes(engine.mode) || w.finished) return null;
  const snapshot = copy({
    format: 1, day, seed: e.seed, mode: engine.mode === 'BEAM_CONTROL' ? 'WALK' : engine.mode,
    expedition: { player: e.player, boat: {...fields(e.boat, boatFields),oars:e.boat.oars,rowingSince:e.boat.rowingSince}, vessel: e.vesselSave?.(),
      afloat: e.afloat, cargo: e.cargo, pocket: e.pocket, carried: e.carried, collected: [...e.collected],
      delta: e.worldDelta(), elapsed: e.elapsed, morning: e.morning, weather: e.weather, destination: e.destination },
    world: { keeper: fields(w.keeper, keeperFields), beam: fields(w.beam, beamFields),
      lamp: fields(w.lighthouse, lampFields), lampRng: w.lighthouse.rng.state, rng: w.rng.state,
      time: w.time, directorCargo: w.director.cargo, ships: w.ships.ships,
      tentacle: w.creatures.tentacle, lights: w.creatures.lights, stats: w.stats, stepCount: w.stepCount },
    survival: { ...fields(s, survivalFields), coastalZone: s.islandThreats?.coastalActor?.zone ?? null,
      coastalUntil: s.islandThreats?.coastalUntil ?? 0, islandActors: [...(s.islandThreats?.actors.values() ?? [])]
      .map(mob => fields(mob, islandActorFields)) },
    stores: engine.auxStores, assistant: engine.assistant ? fields(engine.assistant, assistantFields) : null,
    duskWarned: engine.duskWarned, weatherBand: engine.weatherBand, nextAtmosphereAt: engine.nextAtmosphereAt,
  });
  return validCheckpoint(snapshot, day, e.seed) ? snapshot : null;
}

export function validCheckpoint(c, day, seed) {
  if (!record(c) || c.format !== 1 || c.day !== day || c.seed !== seed || !['WALK','EXPEDITION'].includes(c.mode)) return false;
  const e = c.expedition, w = c.world, s = c.survival;
  const inventory = x => x === null || (record(x) && typeof x.id === 'string' &&
    ((x.kind == null && typeof x.title === 'string') || (typeof x.kind === 'string' && Number.isFinite(x.count) && x.count > 0)));
  const list = (x, max) => Array.isArray(x) && x.length <= max;
  const ids = x => list(x, 4096) && x.every(id => typeof id === 'string' && id.length < 150);
  return record(e) && finitePoint(e.player) && Number.isFinite(e.player.y) && typeof e.player.zone === 'string' &&
    Number.isFinite(e.elapsed) && typeof e.morning === 'boolean' && typeof e.afloat === 'boolean' &&
    finitePoint(e.boat) && Number.isFinite(e.boat.heading) && record(e.weather) && record(e.delta) &&
    e.delta.seed === seed && ids(e.delta.visited) && ids(e.delta.opened) && ids(e.delta.notes) &&
    ids(e.delta.collected) && record(e.delta.remaining) && ids(e.collected) &&
    list(e.cargo, 12) && e.cargo.every(i => i && inventory(i)) && list(e.pocket, 12) && e.pocket.every(inventory) &&
    inventory(e.carried) && record(w) && finitePoint(w.keeper) && Number.isFinite(w.keeper.y) && record(w.beam) &&
    ['wide','narrow'].includes(w.beam.mode) && record(w.lamp) && Number.isFinite(w.time) && record(w.directorCargo) &&
    list(w.ships, 32) && w.ships.every(finitePoint) && record(w.tentacle) && list(w.lights, 32) &&
    record(w.stats) && record(c.stores) && record(s) && Number.isFinite(s.time) && Number.isFinite(s.health) &&
    list(s.enemies, 256) && s.enemies.every(finitePoint) && list(s.drops, 2048) && s.drops.every(finitePoint) &&
    record(s.barriers) && list(s.islandActors, 16) && s.islandActors.every(a => finitePoint(a) && typeof a.zone === 'string');
}

export function resumeCheckpoint(snapshot, engine, effects, day) {
  const { expedition: e, survival: s, world: w } = engine;
  if (!validCheckpoint(snapshot, day, e.seed)) return false;
  const c = copy(snapshot), x = c.expedition, y = c.world;
  e.reset(effects.cargoSlots, x.delta, effects);
  Object.assign(e.player, x.player);
  Object.assign(e.boat, fields(x.boat, boatFields));
  Object.assign(e, fields(x, ['afloat', 'cargo', 'pocket', 'carried', 'elapsed', 'morning', 'destination']));
  if (c.mode === 'EXPEDITION' && !e.afloat && e.player.zone === 'home') recoverSavedHomeFoot(e.player);
  e.collected = new Set(x.collected);
  e.setWeather(x.weather);
  if (x.vessel) e.restoreVessel?.(x.vessel);
  resumeRowing(e,x.boat);
  const position = e.afloat ? e.boat : e.player;
  e.stream(position.x, position.z);

  Object.assign(w.keeper, fields(y.keeper, keeperFields));
  Object.assign(w.beam, fields(y.beam, beamFields));
  Object.assign(w.lighthouse, fields(y.lamp, lampFields));
  w.rng.state = y.rng;
  w.lighthouse.rng.state = y.lampRng;
  w.director.time = y.time;
  w.director.cargo = y.directorCargo;
  w.ships.ships = y.ships;
  w.creatures.tentacle = y.tentacle;
  w.creatures.lights = y.lights;
  w.stats = y.stats;
  w.stepCount = y.stepCount;
  w.fog.update(y.time);
  w.beam.castRays(w.fog);

  Object.assign(s, fields(c.survival, survivalFields));
  // An old sentinel midway through the water entry resumes on the lower dock.
  for (const mob of s.enemies ?? []) {
    mob.archetype ??= 'diver';
    if(mob.stage==='emerge'){
      const dock=s.layout?.homeApproach?.[0] ?? {x:0,y:.9,z:8.35};
      Object.assign(mob,{x:dock.x,y:dock.y,z:dock.z,stage:'approach'});
    }
  }
  for (const savedMob of c.survival.islandActors) {
    const actor = s.islandThreats?.actor(savedMob.zone, savedMob.archetype ?? null);
    if (actor) Object.assign(actor, fields(savedMob, islandActorFields));
  }
  if (s.islandThreats) {
    const threats = s.islandThreats;
    threats.coastalActor = threats.actors.get(c.survival.coastalZone) ?? null;
    threats.coastalUntil = Number.isFinite(c.survival.coastalUntil) ? c.survival.coastalUntil : 0;
    threats.activeActor = e.afloat ? (s.time < threats.coastalUntil ? threats.coastalActor : null) :
      threats.actors.get(e.player.zone) ?? null;
  }
  if (c.assistant && engine.assistant?.duty === c.assistant.duty) Object.assign(engine.assistant, fields(c.assistant, assistantFields));
  Object.assign(engine, fields(c, ['duskWarned', 'weatherBand', 'nextAtmosphereAt', 'mode']));
  engine.auxStores = c.stores;
  return true;
}

