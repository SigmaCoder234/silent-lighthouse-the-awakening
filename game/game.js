import * as THREE from 'three';
import { Expedition, RESOURCE_NAMES, STORAGE_LIMITS, STORE_KEYS, ROW_PERIOD, expeditionNight } from './expedition.js';
import { GameUI } from './game-ui.js';
import { VoyageLog } from './voyage-log.js';
import { boardInReach, loadDispatchBoard } from './dispatch-board.js';
import { TOWER, passesTowerDoor, towerGround, towerWallRadius, towerFixtureBlocks, towerStairFlight, towerServiceRoute } from './tower-layout.js';
import { buildTower, updateTowerStock, towerWindowAngles } from './tower-view.js';
import { Campaign, TowerAssistant, UPGRADES } from './campaign.js';
import { coastalMaterials, makeAssistantView, scaleBoxTexture } from './coastal-view.js';
import { ExpeditionView } from './expedition-view.js';
import { WorldVisibilityManager } from './world-visibility.js';
import { Survival, WEAPONS, cargoLoad } from './survival.js';
import { SurvivalAudio, SurvivalView } from './survival-view.js';
import { PostFX } from './postfx.js';
import { RenderBudget, renderedDelta } from './render-budget.js';
import { TowerInteractionIndex } from './tower-interaction.js';
import { reflectionAtlas, CoastalReflections } from './reflection-atlas.js';
import { PerformanceDebugger } from './performance-debugger.js';
import { HarborLighting } from './harbor-lighting.js';
import { displayOptions, effectiveGraphicsSettings } from './graphics-options.js';
import { ShaderManager } from './shader-manager.js';
import { bindMarineMist, CoastalRain, updateMarineWeather } from './coastal-rain.js';
import { bindBeamFootprint, makeMarineShaft } from './marine-shaft.js';
import { interactionSound, soundCaption } from './harbor-audio.js';
import { OutpostLedger } from './outpost-ledger.js';
import { beginFinalVoyage, holdStoryWeather, replayFinalVoyage, tickStory, watchCamera } from './awakening-watch.js';
import { openStoryDebrief } from './awakening-journal.js';
import { finaleObjective, finalePrompt, interactFinale, strikeFinale, syncFinalIsland } from './awakening-finale.js';
import { updateSquadView } from './squad-view.js';
import { baseCrew } from './squad-equipment.js';
import { FIELD_RECORDS } from './awakening-story.js';
import { beginOutpostShift, stepOutpost } from './outpost-operations.js';
import { harborTradeInReach } from './harbor-art-layout.js';
import { createHarborArt, excludeHarborInterior } from './harbor-art.js';
import { preparePrograms, consoleFeedPrograms, paint, waitForSubmittedFrame } from './program-readiness.js';
import { createSky } from './sky.js';
import { createOcean } from './ocean.js';
import { upgradeSurfaceMaterials } from './materials.js';
import { createCoastalReflection, createWeatherMaps } from './procedural-textures.js';
import { preloadSurfaceTiles } from './surface-pack.js';
import { palette } from './stylized-surfaces.js';

// ============================================================================
// CONFIG — every tunable number of the game lives here.
// Coordinates: sea plane XZ, metres. +X = east (right), +Z = south (toward camera).
// ============================================================================
const CONFIG = {
  seed: 20241115,

  sim: {
    step: 1 / 60,
    maxStepsPerFrame: 5,
    maxFrameDt: 0.25,
  },

  map: { width: 120, depth: 80 },

  island: { x: 0, z: 0, radius: 8, avoidMargin: 1.5 },
  port: { x: 0, z: 13, radius: 4 },

  rocks: [
    { x: -38, z: -22, r: 2.5 },
    { x: -20, z: -30, r: 2.0 },
    { x: 5, z: -24, r: 3.0 },
    { x: 28, z: -29, r: 2.0 },
    { x: 45, z: -12, r: 2.5 },
    { x: 37, z: 14, r: 2.0 },
    { x: 20, z: 27, r: 3.0 },
    { x: -15, z: 25, r: 2.5 },
    { x: -43, z: 10, r: 2.0 },
    { x: -26, z: -5, r: 1.5 },
  ],
  rockAvoidMargin: 1.2,

  currents: {
    zones: [
      { x0: -55, x1: 22, z0: -38, z1: -20, dx: 1.0, dz: 0.18, strength: 1.0 },
      { x0: 30, x1: 58, z0: -22, z1: 32, dx: -0.25, dz: 1.0, strength: 1.0 },
      { x0: -58, x1: -30, z0: -32, z1: 32, dx: 0.25, dz: -1.0, strength: 1.0 },
    ],
    defaultStrength: 0.35, // weak current toward the nearest map edge
  },

  fog: {
    cellSize: 4,
    hazeKf: 1.0,
    denseKf: 0.7,
    // Dense fog blobs (ellipses); they slowly breathe around their centre.
    blobs: [
      { x: -30, z: -14, rx: 18, rz: 13, driftX: 4, driftZ: 3, period: 70, phase: 0.0 },
      { x: 30, z: -6, rx: 16, rz: 15, driftX: 3, driftZ: 4, period: 90, phase: 2.1 },
      { x: -4, z: 29, rx: 22, rz: 9, driftX: 5, driftZ: 2, period: 80, phase: 4.2 },
    ],
  },

  beam: {
    origin: { x: 0, z: 0 },
    initialAngleDeg: -90,
    omegaMaxDeg: 90,
    omegaBase: 0.2,
    omegaMechanism: 0.8,
    aimDeadzone: 1.0,
    R0: 40,
    kl: 1, // oil lamp
    rayCount: 30, // rays cast across the sector
    rayStep: 1, // metres per march step; a metre in fog costs 1/kf metres of range
    modes: {
      wide: { angleDeg: 50, km: 1.0, consumption: 0.04 },
      narrow: { angleDeg: 16, km: 1.8, consumption: 0.07 },
    },
    tankCapacity: 10, // wide ≈ 250 s, narrow ≈ 143 s
    tankInitial: 10,
    storageCapacity: 30,
    storageInitial: 15,
  },

  ships: {
    driftSpeed: 1.2,
    guidedTurnRateDeg: 60,
    driftTurnRateDeg: 25,
    accel: 3.0,
    bounceDistance: 2,
    hitCooldown: 1.0,
    spawnInset: 3, // keep spawns at least this far inside the map
    spawnRadiusMin: 55, // distance from the lighthouse, on the schedule's map edge
    spawnRadiusMax: 65,
    spawnRockClearance: 7,
    spawnEntrySpeedFactor: 0.6,
    spawnRetries: 12,
    lookahead: 14,
  },

  shipTypes: {
    boat: { name: 'Рыбацкая лодка', speed: 4.0, hp: 1, radius: 1.0, flag: '#6FC3A0', cargo: 'part' },
    barge: { name: 'Баржа', speed: 2.4, hp: 2, radius: 1.6, flag: '#C9A45C', cargo: 'oil', oil: 5 },
    lifeboat: { name: 'Шлюпка с детьми', speed: 2.8, hp: 1, radius: 1.0, flag: '#F2F2F2', cargo: 'people', people: 5 },
  },

  night: {
    duration: 240,
    winRescued: 4,
    spawnWindow: 150, // every ship appears within this many seconds
    schedule: [
      { t: 4, type: 'boat', edge: 'N' },
      { t: 24, type: 'barge', edge: 'W' },
      { t: 48, type: 'boat', edge: 'E' },
      { t: 72, type: 'lifeboat', edge: 'N' },
      { t: 104, type: 'barge', edge: 'E' },
      { t: 140, type: 'boat', edge: 'S' },
    ],
  },

  keeper: {
    name: 'Ольм', floors: 4, startFloor: 4, floorTravelTime: 1.5,
    floorBase: 1.55, floorRise: 2.55, eyeHeight: 1.65,
    walkSpeed: 3.5, runSpeed: 5, radius: 0.28,
    roomLimit: 4.72, stairRailX: 2.62, stairDividerX: 3.77,
    stairStartZ: 2.625, stairLandingZ: 2.71,
  }, // seconds per floor retained for deterministic legacy tests

  lighthouse: {
    windWearTime: 60, // seconds of beam rotation for winding w: 1 -> 0
    windPerCircle: 0.25, // one full mouse circle over the winch
    glassDirtyTime: 90, // seconds of burning for cleanliness c: 1 -> 0
    kgBase: 0.4, // kg = kgBase + kgScale * c
    kgScale: 0.6,
    glassCleanTime: 2, // seconds of wiping
    wickSmokeMin: 60, // wick starts smoking every 60–90 s
    wickSmokeMax: 90,
    wickSmokeOilMult: 1.5,
    wickServiceLight: 0.5, // beam strength while the lamp close-up is open
    canisterLiters: 5,
    sparesWicksInitial: 2,
    sparesBoardsInitial: 0,
    sparesCapacity: 9, // max wicks / boards on floor 2
    rngSalt: 0x5bd1e995,
    turnHintDeg: 3, // the "beam not controlled" hint shows when the cursor is this far off the beam
  },

  creatures: {
    tentacle: {
      appearAt: 40,
      radius: 4.5,
      retreatLitTime: 3, // continuous light needed to drive it away
      returnDelay: 30,
      avoidMargin: 1.5,
      straits: [
        { x: -13, z: -15 },
        { x: 23, z: 9 },
        { x: 2, z: 27 },
      ],
    },
    falseLight: {
      lureRadius: 15,
      lureSpeed: 1.6,
      arriveRadius: 1.5,
      extinguishLitTime: 2, // continuous light needed to put it out
      lifetime: 30,
      schedule: [
        { t: 80, x: -22, z: -7 },
        { t: 130, x: 31, z: 19 },
      ],
    },
  },

  tutorial: {
    storageKey: 'tihiy-mayak-tutorial-done',
    turnDoneDeg: 25,
    mechTriggerW: 0.6,
    oilTriggerLiters: 3,
  },

  panel: {
    winchMinRadiusPx: 8,
    cleanMoveWindowMs: 150,
    cleanMoveMinPx: 2,
    wickPullPx: 45, // drag the old wick this far up to pull it out
    wickSnapPx: 34, // the new wick snaps into the burner within this distance
    wickDoneMs: 900, // flame animation after lighting
    wickWarnSeconds: 4, // "take a wick first" hint duration
  },

  input: { lookSensitivity: 0.0022 },

  camera: {
    fov: 75, near: 0.06, far: 600,
    beamView: { forwardOffset: 1.5, heightOffset: 2.05, pitch: -0.36, minPitch: -1.1, maxPitch: 0.2 },
  },
  console: { x: -1.6, z: 3.0, reach: 2, zoomMin: 30, zoomMax: 75 },

  render: {
    colors: {
      sea: '#254455',
      haze: '#3e505a',
      denseFog: '#a1b4b8',
      lamp: '#FFD49A',
      hull: '#EEF0EA',
      silhouette: '#081017',
      wood: '#6B5038',
      vest: '#E8833A',
      streak: '#7FB2D0',
    },
    sceneFogNear: 38,
    sceneFogFar: 146,
    ambient: 0.92,
    moon: 1.05,
    spotIntensity: 4,
    lampPointIntensity: 3.3,
    lampPointDistance: 24,
    beamSteps: 36, // samples along each ray
    beamDenseOpacity: 0.45, // beam opacity multiplier inside dense fog cells
    beamTipFade: 3, // metres over which a ray end fades out
    beamRenderOrder: 10, // drawn after the fog layers
    beamAlpha: 0.24,
    beamFalloff: 0.75,
    beamEdgeSoftness: 0.25,
    lighthouseHeight: 11,
    fogLayers: [
      { y: 0.85, size: 9.5, opacity: 0.27, spin: 0.05 },
      { y: 2.0, size: 12.5, opacity: 0.14, spin: -0.03 },
    ],
    fogFadeRate: 1.2,
    streakCount: 260,
    streakSpeed: 2.6,
    streakLength: 2.6,
    streakBrightness: 0.14,
    streakLifeMin: 1.6,
    streakLifeMax: 3.6,
    renderSeedSalt: 0x9e3779b9,
    shipSpawnFade: 1.2,
    rescueAnim: 1.6,
    wreckAnim: 3.2,
    hitFlash: 0.45,
    labelHeight: 2.6,
    maxPixelRatio: 2,
    outerSea: '#294350',
    outerSeaSize: 900,
    mapBorderOpacity: 0.12,
    smokePuffs: 7,
    smokeRise: 3.5,
    smokePeriod: 2.2,
    creature: '#10161C',
    creatureOpacity: 0.82,
    tentacleArms: 5,
    tentacleSegments: 7,
    tentacleSegLength: 0.8,
    falseLight: '#9BFFB0',
    falseLightIntensity: 3,
    falseLightDistance: 14,
    creatureFadeRate: 2.5,
  },

  hud: {
    lowOilLiters: 2,
    glassWarn: 0.5, glassBroken: 0.2,
    windWarn: 0.5,
    lampWarnLiters: 2,
  },
};

const DEG = Math.PI / 180;
const STATE = { IN_FOG: 'IN_FOG', DRIFT: 'DRIFT', GUIDED: 'GUIDED', RESCUED: 'RESCUED', WRECKED: 'WRECKED' };

// ---------------------------------------------------------------------------
// Math helpers (pure)
// ---------------------------------------------------------------------------
function directionFor(listener, source) {
  if (Math.abs(source.y - listener.y) > 2.2 && Math.hypot(source.x - listener.x, source.z - listener.z) < 8) {
    return source.y > listener.y ? 'сверху' : 'снизу';
  }
  const dx = source.x - listener.x, dz = source.z - listener.z;
  if (Math.hypot(dx, dz) < 1.4) return 'рядом';
  const side = Math.cos(listener.yaw) * dx - Math.sin(listener.yaw) * dz;
  const facing = -Math.sin(listener.yaw) * dx - Math.cos(listener.yaw) * dz;
  return Math.abs(side) > Math.abs(facing) ? (side > 0 ? 'справа' : 'слева') : (facing > 0 ? 'впереди' : 'позади');
}

function wrapAngle(a) {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}
function turnToward(current, target, maxDelta) {
  const d = wrapAngle(target - current);
  if (Math.abs(d) <= maxDelta) return wrapAngle(target);
  return wrapAngle(current + Math.sign(d) * maxDelta);
}
function consoleInReach(keeper, point = {
  x: CONFIG.console.x,
  y: CONFIG.keeper.floorBase + 3 * CONFIG.keeper.floorRise + 1.62,
  z: CONFIG.console.z - 0.425,
}) {
  const c = CONFIG.console;
  return keeper.isOn(4) && Math.abs(keeper.x) <= CONFIG.keeper.roomLimit &&
    Math.abs(keeper.z) <= CONFIG.keeper.roomLimit &&
    Math.hypot(keeper.x - point.x, keeper.y + CONFIG.keeper.eyeHeight - point.y, keeper.z - point.z) <= c.reach;
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// ============================================================================
// SeededRandom — mulberry32
// ============================================================================
class SeededRandom {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.state = this.seed;
  }
  reset() { this.state = this.seed; }
  next() {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
}

// ============================================================================
// SIMULATION (no DOM, no Three.js)
// ============================================================================

class FogField {
  constructor(cfg, map) {
    this.cfg = cfg;
    this.map = map;
    this.cols = Math.ceil(map.width / cfg.cellSize);
    this.rows = Math.ceil(map.depth / cfg.cellSize);
    this.cells = new Uint8Array(this.cols * this.rows);
    this.blobs = cfg.blobs.map((b) => ({ ...b, cx: b.x, cz: b.z }));
    this.reset();
  }
  reset() { this.update(0); }
  update(time) {
    for (const b of this.blobs) {
      const ph = (time / b.period) * 2 * Math.PI + b.phase;
      b.cx = b.x + b.driftX * Math.sin(ph);
      b.cz = b.z + b.driftZ * Math.cos(ph * 0.8);
    }
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const p = this.cellCenter(c, r);
        let dense = 0;
        for (const b of this.blobs) {
          const dx = (p.x - b.cx) / b.rx, dz = (p.z - b.cz) / b.rz;
          if (dx * dx + dz * dz <= 1) { dense = 1; break; }
        }
        this.cells[r * this.cols + c] = dense;
      }
    }
  }
  cellCenter(c, r) {
    const s = this.cfg.cellSize;
    return { x: -this.map.width / 2 + (c + 0.5) * s, z: -this.map.depth / 2 + (r + 0.5) * s };
  }
  cellIndexAt(x, z) {
    const s = this.cfg.cellSize;
    const c = Math.floor((x + this.map.width / 2) / s);
    const r = Math.floor((z + this.map.depth / 2) / s);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }
  isDense(x, z) {
    const i = this.cellIndexAt(x, z);
    return i >= 0 && this.cells[i] === 1;
  }
  kf(x, z) { return this.isDense(x, z) ? this.cfg.denseKf : this.cfg.hazeKf; }
  denseFraction() {
    let n = 0;
    for (const v of this.cells) n += v;
    return n / this.cells.length;
  }
}

class Beam {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }
  reset() {
    const c = this.cfg;
    this.angle = c.initialAngleDeg * DEG;
    this.targetAngle = this.angle;
    this.mode = 'wide';
    this.tank = clamp(c.tankInitial, 0, c.tankCapacity);
    this.storage = clamp(c.storageInitial, 0, c.storageCapacity);
    this.lampOn = this.tank > 0;
    this.kg = 1; // glass coefficient, set by the lighthouse every step
    this.kService = 1; // 0.5 while Ольм has the lamp open
    this.rays = new Float64Array(c.rayCount); // endpoint distance of each ray
  }
  get modeCfg() { return this.cfg.modes[this.mode]; }
  get halfAngle() { return (this.modeCfg.angleDeg * DEG) / 2; }
  toggleMode() { this.mode = this.mode === 'wide' ? 'narrow' : 'wide'; }
  aimAt(x, z) {
    const dx = x - this.cfg.origin.x, dz = z - this.cfg.origin.z;
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) return;
    if (Math.hypot(dx, dz) < this.cfg.aimDeadzone) return;
    this.targetAngle = Math.atan2(dz, dx);
  }
  nudgeTarget(delta) { if (Number.isFinite(delta)) this.targetAngle = wrapAngle(this.targetAngle + delta); }
  holdCurrent() { this.targetAngle = this.angle; }
  // w: rotation mechanism winding, controllable: Ольм is at the lamp; returns the angle turned.
  update(dt, w, controllable, oilMult) {
    const c = this.cfg;
    let turned = 0;
    if (controllable && w > 0) {
      const omega = c.omegaMaxDeg * DEG * (c.omegaBase + c.omegaMechanism * w);
      const prev = this.angle;
      this.angle = turnToward(this.angle, this.targetAngle, omega * dt);
      turned = Math.abs(wrapAngle(this.angle - prev));
    }
    if (this.lampOn) {
      this.tank = clamp(this.tank - this.modeCfg.consumption * oilMult * dt, 0, c.tankCapacity);
      if (this.tank <= 0) this.lampOn = false;
    }
    return turned;
  }
  takeFromStorage(liters) {
    const got = clamp(liters, 0, this.storage);
    this.storage = clamp(this.storage - got, 0, this.cfg.storageCapacity);
    return got;
  }
  // Pours into the tank; returns how much fit. Relights an empty lamp.
  pour(liters) {
    const fit = clamp(liters, 0, this.cfg.tankCapacity - this.tank);
    this.tank = clamp(this.tank + fit, 0, this.cfg.tankCapacity);
    if (this.tank > 0) this.lampOn = true;
    return fit;
  }
  addStorage(liters) { this.storage = clamp(this.storage + liters, 0, this.cfg.storageCapacity); }
  baseRange() { return this.cfg.R0 * this.modeCfg.km * this.kg * this.cfg.kl * this.kService; }
  rayAngle(i) {
    const n = this.cfg.rayCount, half = this.halfAngle;
    return this.angle - half + (2 * half * i) / (n - 1);
  }
  // March every ray through the fog: each metre costs 1/kf metres of the range budget.
  castRays(fog) {
    const c = this.cfg, o = c.origin, budget = this.baseRange(), step = c.rayStep;
    for (let i = 0; i < c.rayCount; i++) {
      const a = this.rayAngle(i), ca = Math.cos(a), sa = Math.sin(a);
      let used = 0, d = 0;
      while (used < budget) {
        const cost = 1 / fog.kf(o.x + ca * (d + step / 2), o.z + sa * (d + step / 2));
        if (used + step * cost >= budget) { d += (budget - used) / cost; break; }
        used += step * cost;
        d += step;
      }
      this.rays[i] = d;
    }
  }
  // Ray endpoint distance at an angle inside the sector (interpolated between rays).
  reachAt(angle) {
    const n = this.cfg.rayCount, half = this.halfAngle;
    const f = clamp((wrapAngle(angle - this.angle) + half) / (2 * half), 0, 1) * (n - 1);
    const i0 = Math.floor(f), i1 = Math.min(n - 1, i0 + 1);
    return this.rays[i0] + (this.rays[i1] - this.rays[i0]) * (f - i0);
  }
  // Geometry only (ignores lamp state): inside the sector and within its ray's reach.
  containsPoint(x, z) {
    const dx = x - this.cfg.origin.x, dz = z - this.cfg.origin.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return true;
    const a = Math.atan2(dz, dx);
    if (Math.abs(wrapAngle(a - this.angle)) > this.halfAngle) return false;
    return d <= this.reachAt(a);
  }
  isLit(x, z) { return this.lampOn && this.containsPoint(x, z); }
}

class ShipManager {
  constructor(cfg) {
    this.cfg = cfg;
    this.ships = [];
    this._v = { x: 0, z: 0 };
  }
  reset(rng, schedule) {
    this.ships = schedule.map((entry, i) => {
      const T = CONFIG.shipTypes[entry.type];
      let cargo;
      if (T.cargo === 'part') cargo = { kind: 'part', item: rng.pick(['wick', 'plank']) };
      else if (T.cargo === 'oil') cargo = { kind: 'oil', liters: T.oil };
      else cargo = { kind: 'people', count: T.people };
      return {
        id: `S${i + 1}`,
        type: entry.type,
        state: STATE.IN_FOG,
        spawnAt: entry.t,
        edge: entry.edge,
        x: 0, z: 0, vx: 0, vz: 0, heading: 0,
        hp: T.hp,
        radius: T.radius,
        cargo,
        hitCooldown: 0,
        lastHitTime: -1,
        spawnTime: -1,
        endTime: -1,
      };
    });
  }

  spawn(ship, rng, time, origin = CONFIG.beam.origin) {
    const m = CONFIG.map, S = this.cfg, O = origin;
    const hw = m.width / 2 - S.spawnInset, hd = m.depth / 2 - S.spawnInset;
    const ns = ship.edge === 'N' || ship.edge === 'S';
    const edge = ship.edge === 'N' ? -hd : ship.edge === 'S' ? hd : ship.edge === 'W' ? -hw : hw;
    let x = 0, z = 0;
    for (let tries = 0; tries < S.spawnRetries; tries++) {
      // a point on the edge line about r metres from the lighthouse, on a random side
      const r = rng.range(S.spawnRadiusMin, S.spawnRadiusMax);
      const side = rng.next() < 0.5 ? -1 : 1;
      const c = Math.abs(edge - (ns ? O.z : O.x));
      const along = side * Math.sqrt(Math.max(0, r * r - c * c));
      if (ns) { z = edge; x = clamp(O.x + along, -hw, hw); }
      else { x = edge; z = clamp(O.z + along, -hd, hd); }
      if (!CONFIG.rocks.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + ship.radius + S.spawnRockClearance)) break;
    }
    const T = CONFIG.shipTypes[ship.type];
    const inward = Math.atan2(O.z - z, O.x - x);
    ship.x = x; ship.z = z;
    ship.spawnX = x; ship.spawnZ = z;
    ship.heading = inward;
    ship.vx = Math.cos(inward) * T.speed * S.spawnEntrySpeedFactor;
    ship.vz = Math.sin(inward) * T.speed * S.spawnEntrySpeedFactor;
    ship.state = STATE.DRIFT;
    ship.spawnTime = time;
  }

  // Aim point for a guided ship: the port, or the side of the nearest obstacle on the way.
  steerTarget(s, world) {
    const P = CONFIG.port;
    let dx = P.x - s.x, dz = P.z - s.z;
    const dist = Math.hypot(dx, dz) || 1;
    dx /= dist; dz /= dist;
    const reach = Math.min(dist, this.cfg.lookahead);
    let best = null, bestT = Infinity;
    const consider = (ox, oz, r) => {
      const rx = ox - s.x, rz = oz - s.z;
      const t = rx * dx + rz * dz;
      if (t <= 0 || t > reach + r) return;
      const perp = Math.abs(rx * dz - rz * dx);
      if (perp < r && t < bestT) { bestT = t; best = { x: ox, z: oz, r }; }
    };
    const I = CONFIG.island;
    consider(I.x, I.z, I.radius + I.avoidMargin + s.radius);
    for (const r of CONFIG.rocks) consider(r.x, r.z, r.r + CONFIG.rockAvoidMargin + s.radius);
    for (const b of world.creatures.blockers()) consider(b.x, b.z, b.r + CONFIG.creatures.tentacle.avoidMargin + s.radius);
    if (!best) return { x: P.x, z: P.z };
    const px = -dz, pz = dx;
    const off = (s.x - best.x) * px + (s.z - best.z) * pz;
    const side = off >= 0 ? 1 : -1;
    const clear = best.r + 1.5;
    return { x: best.x + px * side * clear, z: best.z + pz * side * clear };
  }

  update(dt, time, world, events) {
    for (const s of this.ships) {
      if (s.state === STATE.DRIFT || s.state === STATE.GUIDED) this.updateShip(s, dt, time, world, events);
    }
  }

  updateShip(s, dt, time, world, events) {
    const S = this.cfg, T = CONFIG.shipTypes[s.type];
    s.hitCooldown = Math.max(0, s.hitCooldown - dt);

    const lit = world.beam.isLit(s.x, s.z);
    s.state = lit ? STATE.GUIDED : STATE.DRIFT;

    let tvx, tvz;
    if (lit) {
      const aim = this.steerTarget(s, world);
      s.heading = turnToward(s.heading, Math.atan2(aim.z - s.z, aim.x - s.x), S.guidedTurnRateDeg * DEG * dt);
      tvx = Math.cos(s.heading) * T.speed;
      tvz = Math.sin(s.heading) * T.speed;
    } else {
      const lure = world.creatures.lureFor(s);
      if (lure) {
        // a false light pulls unlit ships toward itself
        const F = CONFIG.creatures.falseLight;
        const dx = lure.x - s.x, dz = lure.z - s.z, d = Math.hypot(dx, dz) || 1;
        const k = d > F.arriveRadius ? F.lureSpeed / d : 0;
        tvx = dx * k; tvz = dz * k;
      } else {
        const c = world.currentAt(s.x, s.z, this._v);
        tvx = c.x * S.driftSpeed;
        tvz = c.z * S.driftSpeed;
      }
      if (Math.hypot(tvx, tvz) > 1e-3) {
        s.heading = turnToward(s.heading, Math.atan2(tvz, tvx), S.driftTurnRateDeg * DEG * dt);
      }
    }

    // Smooth velocity change (no teleporting)
    let dvx = tvx - s.vx, dvz = tvz - s.vz;
    const dv = Math.hypot(dvx, dvz), maxDv = S.accel * dt;
    if (dv > maxDv) { dvx *= maxDv / dv; dvz *= maxDv / dv; }
    s.vx += dvx; s.vz += dvz;
    s.x += s.vx * dt; s.z += s.vz * dt;

    // Island: solid shore, no damage
    const I = CONFIG.island;
    {
      const ix = s.x - I.x, iz = s.z - I.z, d = Math.hypot(ix, iz) || 1e-6, minD = I.radius + s.radius;
      if (d < minD) {
        const nx = ix / d, nz = iz / d;
        s.x = I.x + nx * minD; s.z = I.z + nz * minD;
        const vn = s.vx * nx + s.vz * nz;
        if (vn < 0) { s.vx -= vn * nx; s.vz -= vn * nz; }
      }
    }

    // Tentacles block their strait: solid, no damage
    for (const b of world.creatures.blockers()) {
      const bx = s.x - b.x, bz = s.z - b.z, d = Math.hypot(bx, bz) || 1e-6, minD = b.r + s.radius;
      if (d < minD) {
        const nx = bx / d, nz = bz / d;
        s.x = b.x + nx * minD; s.z = b.z + nz * minD;
        const vn = s.vx * nx + s.vz * nz;
        if (vn < 0) { s.vx -= vn * nx; s.vz -= vn * nz; }
      }
    }

    // Rocks
    for (const r of CONFIG.rocks) {
      const rx = s.x - r.x, rz = s.z - r.z, d = Math.hypot(rx, rz) || 1e-6;
      if (d < r.r + s.radius) {
        const nx = rx / d, nz = rz / d;
        s.x = r.x + nx * (r.r + s.radius + S.bounceDistance);
        s.z = r.z + nz * (r.r + s.radius + S.bounceDistance);
        s.vx = 0; s.vz = 0;
        if (s.hitCooldown <= 0) {
          s.hp = Math.max(0, s.hp - 1);
          s.hitCooldown = S.hitCooldown;
          s.lastHitTime = time;
          if (s.hp === 0) {
            s.state = STATE.WRECKED;
            s.endTime = time;
            events.push({ type: 'wrecked', ship: s });
            return;
          }
        }
      }
    }

    // Map bounds
    const hw = CONFIG.map.width / 2 - s.radius, hd = CONFIG.map.depth / 2 - s.radius;
    if (s.x < -hw) { s.x = -hw; s.vx = Math.max(0, s.vx); }
    if (s.x > hw) { s.x = hw; s.vx = Math.min(0, s.vx); }
    if (s.z < -hd) { s.z = -hd; s.vz = Math.max(0, s.vz); }
    if (s.z > hd) { s.z = hd; s.vz = Math.min(0, s.vz); }

    // Port
    const P = CONFIG.port;
    if (Math.hypot(s.x - P.x, s.z - P.z) <= P.radius) {
      s.state = STATE.RESCUED;
      s.endTime = time;
      events.push({ type: 'rescued', ship: s });
    }
  }

  counts() {
    const c = { pending: 0, atSea: 0, rescued: 0, wrecked: 0, total: this.ships.length };
    for (const s of this.ships) {
      if (s.state === STATE.IN_FOG) c.pending++;
      else if (s.state === STATE.DRIFT || s.state === STATE.GUIDED) c.atSea++;
      else if (s.state === STATE.RESCUED) c.rescued++;
      else if (s.state === STATE.WRECKED) c.wrecked++;
    }
    return c;
  }
}

// Ольм moves between floors in whole simulation ticks so travel time is exact.
class Keeper {
  constructor(cfg, layout = null) {
    this.cfg = cfg;
    this.layout = layout;
    this.ticksPerFloor = Math.round(cfg.floorTravelTime / CONFIG.sim.step);
    this.reset();
  }
  reset() {
    this.pos = this.cfg.startFloor * this.ticksPerFloor;
    this.target = this.cfg.startFloor;
    this.physical = false;
    this.x = -1.6; this.z = 1.3;
    this.y = this.floorY(this.cfg.startFloor);
    this.yaw = Math.PI; this.pitch = 0;
    this.stairFlight = 0;
  }
  floorY(floor) { return this.cfg.floorBase + (floor - 1) * this.cfg.floorRise; }
  enableWalking() {
    this.physical = true;
    this.x = -1.6; this.z = 1.3;
    this.y = this.floorY(this.cfg.startFloor);
    this.yaw = Math.PI; this.pitch = 0;
    this.stairFlight = 0;
    if (this.layout) Object.assign(this, this.layout.stations.console.wait);
    this.pos = this.cfg.startFloor * this.ticksPerFloor;
  }
  goTo(floor) {
    const n = Math.round(Number(floor));
    if (n >= 1 && n <= this.cfg.floors) this.target = n;
  }
  update() {
    const goal = this.target * this.ticksPerFloor;
    if (this.pos < goal) this.pos++;
    else if (this.pos > goal) this.pos--;
  }
  get floorPos() { return this.physical ? 1 + (this.y - this.cfg.floorBase) / this.cfg.floorRise : this.pos / this.ticksPerFloor; }
  get moving() { return this.physical ? this.stairFlight !== 0 : this.pos !== this.target * this.ticksPerFloor; }
  isOn(floor) { return this.physical ? Math.abs(this.y - this.floorY(floor)) < 0.045 : this.pos === floor * this.ticksPerFloor; }

  // Each flight occupies one of two lanes. Landings connect the lanes and the room.
  flightAt(x, z) {
    const floor = clamp(Math.round(this.floorPos), 1, this.cfg.floors);
    const lane = x < this.cfg.stairDividerX ? 1 : 2;
    const side = z > 0 ? 1 : -1;
    if (lane === 1 && side === 1 && floor === 1) return 1;
    if (lane === 1 && side === -1 && floor === 2) return 1;
    if (lane === 2 && side === -1 && floor === 2) return 2;
    if (lane === 2 && side === 1 && floor === 3) return 2;
    if (lane === 1 && side === 1 && floor === 3) return 3;
    if (lane === 1 && side === -1 && floor === 4) return 3;
    return 0;
  }
  tryWalkTo(x, z) {
    const c = this.cfg, r = c.radius, limit = c.roomLimit - r;
    if (this.layout) {
      if (this.blocked?.(x, z)) return false;
      const y = towerGround(this, x, z, r);
      if (y === null) return false;
      Object.assign(this, { x, y, z });
      this.stairFlight = towerStairFlight(this);
      this.pos = this.floorPos * this.ticksPerFloor;
      this.target = clamp(Math.round(this.floorPos), 1, c.floors);
      return true;
    }
    if (Math.abs(x) > limit || Math.abs(z) > limit || this.blocked?.(x, z)) return false;
    const inRun = Math.abs(z) < c.stairLandingZ;
    if (inRun && x > c.stairRailX - r && x < c.stairRailX + r) return false;
    if (inRun && x > c.stairDividerX - r && x < c.stairDividerX + r) return false;

    const inStairs = x > c.stairRailX + r && Math.abs(z) < c.stairStartZ;
    let flight = this.stairFlight;
    if (inStairs && !flight) flight = this.flightAt(x, z);
    if (inStairs && !flight) return false;

    if (!inStairs && !this.stairFlight) {
      const floor = clamp(Math.round(this.floorPos), 1, c.floors);
      const obstacles = floor === 1 ? [[-2.3, -1.8, 0.8], [-1.8, 1.7, 0.7]]
        : floor === 2 ? [[-2.2, -1.5, 1.0]]
        : floor === 3 ? [[-1.8, -1.3, 0.8]]
        : [[0, 0, 1.0], [CONFIG.console.x, CONFIG.console.z, 0.65]];
      if (obstacles.some(([ox, oz, or]) => Math.hypot(x - ox, z - oz) < r + or)) return false;
    }

    this.x = x; this.z = z;
    if (inStairs) {
      this.stairFlight = flight;
      const upFromPositive = flight % 2 === 1;
      const t = clamp((upFromPositive ? c.stairStartZ - z : z + c.stairStartZ) / (2 * c.stairStartZ), 0, 1);
      this.y = this.floorY(flight) + t * c.floorRise;
    } else if (this.stairFlight) {
      const upperAtPositive = this.stairFlight % 2 === 0;
      const upper = (z > 0) === upperAtPositive;
      this.y = this.floorY(this.stairFlight + (upper ? 1 : 0));
      this.stairFlight = 0;
    }
    this.pos = this.floorPos * this.ticksPerFloor;
    this.target = clamp(Math.round(this.floorPos), 1, c.floors);
    return true;
  }
  walk(dt, move) {
    this.yaw = wrapAngle(this.yaw - (move.lookX || 0) * CONFIG.input.lookSensitivity);
    this.pitch = clamp(this.pitch - (move.lookY || 0) * CONFIG.input.lookSensitivity, -1.4, 1.4);
    let forward = (move.forward || 0), right = (move.right || 0);
    const length = Math.hypot(forward, right);
    if (!length) return;
    forward /= length; right /= length;
    // The horizontal stair run is walkSpeed * floorTravelTime; running stays at walking pace on steps.
    const onSteps = this.stairFlight || !this.layout &&
      this.x > this.cfg.stairRailX + this.cfg.radius && Math.abs(this.z) < this.cfg.stairStartZ + 0.3;
    const speed = (move.running && !onSteps ? this.cfg.runSpeed : this.cfg.walkSpeed) * (move.speedFactor ?? 1);
    const dx = (-Math.sin(this.yaw) * forward + Math.cos(this.yaw) * right) * speed * dt;
    const dz = (-Math.cos(this.yaw) * forward - Math.sin(this.yaw) * right) * speed * dt;
    const parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
    for (let i = 0; i < parts; i++) {
      this.tryWalkTo(this.x + dx / parts, this.z);
      this.tryWalkTo(this.x, this.z + dz / parts);
    }
  }
}

// Wear, breakdowns and repairs of the tower's nodes.
class Lighthouse {
  constructor(cfg, seed) {
    this.cfg = cfg;
    this.rng = new SeededRandom((seed ^ cfg.rngSalt) >>> 0);
    this.reset();
  }
  reset() {
    const c = this.cfg;
    this.rng.reset();
    this.w = 1; // rotation weight winding
    this.windAcc = 0; // radians wound toward the next +0.25
    this.c = 1; // glass cleanliness
    this.glassProgress = 0; // seconds wiped
    this.smoking = false;
    this.wickOpen = false; // lamp close-up is open (Ольм busy at the burner)
    this.wickStage = 0; // finished replacement steps: 0 none, 1 old wick out, 2 new wick in
    this.nextSmokeAt = this.rng.range(c.wickSmokeMin, c.wickSmokeMax);
    this.wicks = clamp(c.sparesWicksInitial, 0, c.sparesCapacity);
    this.boards = clamp(c.sparesBoardsInitial, 0, c.sparesCapacity);
    this.carriedOil = 0;
    this.carryingWick = false;
    this.repairing = false;
    this.activity = null;
  }
  get kg() { return this.cfg.kgBase + this.cfg.kgScale * this.c; }
  get oilMult() { return this.smoking ? this.cfg.wickSmokeOilMult : 1; }
  get handsEmpty() { return this.carriedOil <= 0 && !this.carryingWick; }
  get hands() { return this.carriedOil > 0 ? 'canister' : this.carryingWick ? 'wick' : null; }
  get serviceK() { return this.wickOpen ? this.cfg.wickServiceLight : 1; }
  addPart(item) {
    const cap = this.cfg.sparesCapacity;
    if (item === 'wick') this.wicks = Math.min(cap, this.wicks + 1);
    else if (item === 'plank') this.boards = Math.min(cap, this.boards + 1);
  }

  addWind(delta, stats) {
    if (!Number.isFinite(delta) || this.w >= 1) return;
    this.windAcc += delta;
    const full = 2 * Math.PI;
    while (Math.abs(this.windAcc) >= full && this.w < 1) {
      this.windAcc -= Math.sign(this.windAcc) * full;
      this.w = Math.min(1, this.w + this.cfg.windPerCircle);
      stats.windCircles++;
    }
    if (this.w >= 1) this.windAcc = 0;
  }

  update(dt, time, cmd, world, activeNight = true) {
    const L = this.cfg, k = world.keeper, beam = world.beam, eps = 1e-9;
    this.repairing = false;
    this.activity = null;

    // one-shot actions; each only works on its floor. Ольм holds ONE item at a time.
    const a = cmd.action;
    if (a === 'takeCanister' && k.isOn(1) && this.handsEmpty) {
      this.carriedOil = beam.takeFromStorage(L.canisterLiters);
    } else if (a === 'pour' && k.isOn(4) && this.carriedOil > 0) {
      const fit = beam.pour(this.carriedOil);
      this.carriedOil = Math.max(0, this.carriedOil - fit);
      if (fit > 0) world.stats.refills++;
    } else if (a === 'takeWick' && k.isOn(2) && this.handsEmpty && this.wicks >= 1) {
      this.wicks -= 1;
      this.carryingWick = true;
    } else if (a === 'wickOpen' && k.isOn(4) && this.smoking && (this.carryingWick || this.wickStage >= 2)) {
      this.wickOpen = true;
    } else if (a === 'wickClose') {
      this.wickOpen = false;
    } else if (a === 'wickPull' && this.wickOpen && this.wickStage === 0) {
      this.wickStage = 1; // charred wick pulled out
    } else if (a === 'wickInsert' && this.wickOpen && this.wickStage === 1 && this.carryingWick) {
      this.carryingWick = false; // the new wick is consumed here, and only here
      this.wickStage = 2;
    } else if (a === 'wickLight' && this.wickOpen && this.wickStage === 2) {
      this.smoking = false;
      this.wickStage = 0;
      this.wickOpen = false;
      world.stats.wicksReplaced++;
      this.nextSmokeAt = time + this.rng.range(L.wickSmokeMin, L.wickSmokeMax);
    }
    // leaving the lamp closes the close-up; finished steps are kept
    if (!k.isOn(4)) this.wickOpen = false;
    if (this.wickOpen) { this.repairing = true; this.activity = 'wick'; }

    // floor 3: winding the weight by circling over the winch
    if (k.isOn(3) && cmd.windDelta && Number.isFinite(cmd.windDelta) && this.w < 1) {
      this.activity = 'wind';
      this.addWind(cmd.windDelta, world.stats);
    }

    // floor 4: wiping the glass
    if (k.isOn(4) && cmd.cleaning && this.c < 1) {
      this.repairing = true;
      this.activity = 'clean';
      this.glassProgress += dt;
      if (this.glassProgress >= L.glassCleanTime - eps) { this.c = 1; this.glassProgress = 0; }
    }

    // wear
    if (activeNight && beam.lampOn) this.c = Math.max(0, this.c - dt / L.glassDirtyTime);
    if (activeNight && !this.smoking && time >= this.nextSmokeAt) this.smoking = true;
  }

  applyRotationWear(turned, dt) {
    if (turned > 0) this.w = Math.max(0, this.w - dt / this.cfg.windWearTime);
  }
}

class CreatureManager {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }
  reset() {
    const T = this.cfg.tentacle;
    this.tentacle = { active: false, strait: 0, x: T.straits[0].x, z: T.straits[0].z, r: T.radius, litTime: 0, nextAt: T.appearAt };
    this.lights = this.cfg.falseLight.schedule.map((e, i) => ({
      id: `L${i + 1}`, x: e.x, z: e.z, appearAt: e.t, state: 'pending', litTime: 0,
    }));
  }
  update(dt, time, world) {
    const T = this.cfg.tentacle, F = this.cfg.falseLight, eps = 1e-9;
    const t = this.tentacle;
    if (!t.active && time >= t.nextAt) {
      const st = T.straits[t.strait];
      t.active = true; t.x = st.x; t.z = st.z; t.litTime = 0;
    }
    if (t.active) {
      if (world.beam.isLit(t.x, t.z)) {
        t.litTime += dt;
        if (t.litTime >= T.retreatLitTime - eps) {
          t.active = false;
          t.litTime = 0;
          t.nextAt = time + T.returnDelay;
          t.strait = (t.strait + 1) % T.straits.length;
          world.stats.repelled++;
        }
      } else t.litTime = 0;
    }
    for (const l of this.lights) {
      if (l.state === 'pending' && time >= l.appearAt) l.state = 'active';
      if (l.state !== 'active') continue;
      if (world.beam.isLit(l.x, l.z)) {
        l.litTime += dt;
        if (l.litTime >= F.extinguishLitTime - eps) { l.state = 'out'; world.stats.repelled++; }
      } else l.litTime = 0;
      if (l.state === 'active' && time >= l.appearAt + F.lifetime) l.state = 'out';
    }
  }
  blockers() { return this.tentacle.active ? [this.tentacle] : []; }
  anyActive() { return this.tentacle.active || this.lights.some((l) => l.state === 'active'); }
  lureFor(ship) {
    let best = null, bestD = this.cfg.falseLight.lureRadius;
    for (const l of this.lights) {
      if (l.state !== 'active') continue;
      const d = Math.hypot(l.x - ship.x, l.z - ship.z);
      if (d <= bestD) { bestD = d; best = l; }
    }
    return best;
  }
}

class NightDirector {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }
  reset() {
    this.time = 0;
    this.outcome = null;
    this.cargo = { oil: 0, wick: 0, plank: 0, people: 0 };
  }
  get remaining() { return Math.max(0, this.cfg.duration - this.time); }

  spawnDue(world) {
    for (const s of world.ships.ships) {
      if (s.state === STATE.IN_FOG && this.time >= s.spawnAt) world.ships.spawn(s, world.rng, this.time, world.beam.cfg.origin);
    }
  }

  onRescued(ship, world) {
    const c = ship.cargo;
    if (c.kind === 'oil') { this.cargo.oil += c.liters; world.beam.addStorage(c.liters); }
    else if (c.kind === 'part') { this.cargo[c.item] += 1; world.lighthouse.addPart(c.item); }
    else if (c.kind === 'people') this.cargo.people += c.count;
  }

  // Decides the result exactly once.
  evaluate(world, reserveOil = 0) {
    if (this.outcome) return;
    const c = world.ships.counts();
    const lifeboat = world.ships.ships.find((s) => s.type === 'lifeboat');
    const b = world.beam;
    let result = null;
    if (lifeboat && lifeboat.state === STATE.WRECKED) result = { win: false, reason: 'lifeboat' };
    else if (!b.lampOn && b.tank <= 0 && b.storage <= 0 && world.lighthouse.carriedOil <= 0 && reserveOil <= 0) result = { win: false, reason: 'oil' };
    else if (c.rescued + c.atSea + c.pending < this.cfg.winRescued) result = { win: false, reason: 'count' };
    else if (this.time >= this.cfg.duration) {
      const lifeOk = lifeboat && lifeboat.state === STATE.RESCUED;
      if (c.rescued >= this.cfg.winRescued && lifeOk) result = { win: true, reason: 'dawn' };
      else result = { win: false, reason: lifeOk ? 'count' : 'lifeboatLate' };
    }
    if (result) this.finish(world, result);
  }

  finish(world, result) {
    if (this.outcome) return;
    const { rescued, wrecked } = world.ships.counts();
    this.outcome = { ...result, time: this.time, rescued, wrecked, cargo: { ...this.cargo } };
  }
}

// The whole simulated night. Deterministic: (seed, commands) -> state.
class World {
  constructor(seed, night = CONFIG.night, layout = null) {
    this.seed = seed;
    this.layout = layout;
    this.rng = new SeededRandom(seed);
    this.fog = new FogField(CONFIG.fog, CONFIG.map);
    const extended = night.duration > CONFIG.night.duration;
    const lamp = extended ? {
      ...CONFIG.beam,
      modes: {
        wide: { ...CONFIG.beam.modes.wide, consumption: 0.03 },
        narrow: { ...CONFIG.beam.modes.narrow, consumption: 0.05 },
      },
    } : CONFIG.beam;
    const maintenance = extended ? {
      ...CONFIG.lighthouse, windWearTime: 90, glassDirtyTime: 135, wickSmokeMin: 95, wickSmokeMax: 140,
    } : CONFIG.lighthouse;
    this.beam = new Beam(layout ? { ...lamp, origin: layout.beamOrigin } : lamp);
    this.ships = new ShipManager(CONFIG.ships);
    this.director = new NightDirector(night);
    const keeper = layout ? { ...CONFIG.keeper, floorBase: layout.floorBase, floorRise: layout.floorRise } : CONFIG.keeper;
    this.keeper = new Keeper(keeper, layout);
    this.lighthouse = new Lighthouse(maintenance, seed);
    this.creatures = new CreatureManager(CONFIG.creatures);
    this.reset();
  }
  reset() {
    this.rng.reset();
    this.fog.reset();
    this.beam.reset();
    this.keeper.reset();
    this.lighthouse.reset();
    this.creatures.reset();
    this.beam.kg = this.lighthouse.kg;
    this.beam.kService = this.lighthouse.serviceK;
    this.beam.castRays(this.fog);
    this.ships.reset(this.rng, this.director.cfg.schedule);
    this.director.reset();
    this.stats = { turned: 0, narrowUsed: false, windCircles: 0, refills: 0, repelled: 0, wicksReplaced: 0 };
    this.beamLocked = false;
    this.stepCount = 0;
    this.invariantViolations = 0;
  }
  get time() { return this.director.time; }
  get finished() { return this.director.outcome !== null; }

  currentAt(x, z, out = { x: 0, z: 0 }) {
    for (const zone of CONFIG.currents.zones) {
      if (x >= zone.x0 && x <= zone.x1 && z >= zone.z0 && z <= zone.z1) {
        const l = Math.hypot(zone.dx, zone.dz) || 1;
        out.x = (zone.dx / l) * zone.strength;
        out.z = (zone.dz / l) * zone.strength;
        return out;
      }
    }
    const hw = CONFIG.map.width / 2, hd = CONFIG.map.depth / 2, k = CONFIG.currents.defaultStrength;
    const dW = x + hw, dE = hw - x, dN = z + hd, dS = hd - z;
    const m = Math.min(dW, dE, dN, dS);
    out.x = 0; out.z = 0;
    if (m === dW) out.x = -k; else if (m === dE) out.x = k; else if (m === dN) out.z = -k; else out.z = k;
    return out;
  }

  prepare(dt, cmd) {
    if (cmd.move) this.keeper.walk(dt, cmd.move);
    this.lighthouse.update(dt, 0, cmd, this, false);
    this.beam.kg = this.lighthouse.kg;
    this.beam.kService = this.lighthouse.serviceK;
  }

  // cmd: { aim: {x,z} | null, toggleMode, goFloor: 1..4 | null, action: 'takeCanister'|'pour'|'takeWick' | null,
  //        'wickOpen'|'wickPull'|'wickInsert'|'wickLight'|'wickClose', windDelta: radians, cleaning: bool }
  step(dt, cmd = {}) {
    if (this.finished) return [];
    if (cmd.toggleMode) {
      this.beam.toggleMode();
      if (this.beam.mode === 'narrow') this.stats.narrowUsed = true;
    }
    if (cmd.aim) this.beam.aimAt(cmd.aim.x, cmd.aim.z);
    if (cmd.aimDelta) this.beam.nudgeTarget(cmd.aimDelta);

    this.director.time += dt;
    this.stepCount++;
    const time = this.director.time;
    this.fog.update(time);

    if (cmd.move) {
      if (!this.keeper.physical) this.keeper.enableWalking();
      this.keeper.walk(dt, cmd.move);
    } else {
      if (cmd.goFloor != null) this.keeper.goTo(cmd.goFloor);
      this.keeper.update();
    }
    this.lighthouse.update(dt, time, cmd, this);

    // Legacy simulation commands omit beamControl; live input supplies it explicitly.
    const controllable = cmd.beamControl !== false && this.keeper.isOn(4) && !this.lighthouse.repairing;
    this.beamLocked = !controllable;
    this.beam.kg = this.lighthouse.kg;
    this.beam.kService = this.lighthouse.serviceK;
    const turned = this.beam.update(dt, this.lighthouse.w, controllable, this.lighthouse.oilMult);
    this.lighthouse.applyRotationWear(turned, dt);
    this.stats.turned += turned;
    this.beam.castRays(this.fog);

    this.director.spawnDue(this);
    this.creatures.update(dt, time, this);

    const events = [];
    this.ships.update(dt, this.director.time, this, events);
    for (const e of events) if (e.type === 'rescued') this.director.onRescued(e.ship, this);

    this.director.evaluate(this, cmd.reserveOil);
    if (!this.checkInvariant()) this.invariantViolations++;
    return events;
  }

  checkInvariant() {
    const c = this.ships.counts();
    const b = this.beam, bc = CONFIG.beam;
    const L = this.lighthouse;
    return c.rescued + c.wrecked + c.atSea + c.pending === c.total &&
      b.tank >= 0 && b.tank <= bc.tankCapacity && b.storage >= 0 && b.storage <= bc.storageCapacity &&
      L.carriedOil >= 0 && L.carriedOil <= CONFIG.lighthouse.canisterLiters && !(L.carriedOil > 0 && L.carryingWick) &&
      L.wicks >= 0 && L.boards >= 0 && L.wicks <= CONFIG.lighthouse.sparesCapacity && L.boards <= CONFIG.lighthouse.sparesCapacity;
  }

  snapshot() {
    return {
      seed: this.seed,
      step: this.stepCount,
      time: this.director.time,
      rng: this.rng.state,
      beam: { angle: this.beam.angle, target: this.beam.targetAngle, mode: this.beam.mode, tank: this.beam.tank, storage: this.beam.storage, lampOn: this.beam.lampOn },
      fog: Array.from(this.fog.cells).join(''),
      ships: this.ships.ships.map((s) => ({ id: s.id, type: s.type, state: s.state, x: s.x, z: s.z, vx: s.vx, vz: s.vz, heading: s.heading, hp: s.hp, cargo: s.cargo })),
      cargo: { ...this.director.cargo },
      outcome: this.director.outcome,
      keeper: { pos: this.keeper.pos, target: this.keeper.target },
      lighthouse: (({ rng, cfg, ...rest }) => ({ ...rest, rng: rng.state }))(this.lighthouse),
      creatures: { tentacle: { ...this.creatures.tentacle }, lights: this.creatures.lights.map((l) => ({ ...l })) },
      stats: { ...this.stats },
    };
  }
}

// ============================================================================
// INPUT
// ============================================================================
class InputManager {
  constructor(target, handlers) {
    this.target = target;
    this.handlers = handlers;
    this.toggleQueued = false;
    this.interactQueued = false;
    this.cargoQueued = false;
    this.wheelQueued = 0;
    this.held = new Set();
    this.actionHeld = new Set();
    this.lookX = 0; this.lookY = 0;
    this.rightDown = false;
    this.lastPointer = null;
    this.repairGesture = null;
    this.windQueued = 0;
    this.locked = false;
    this.unlockIntentional = false;

    target.addEventListener('pointerdown', (e) => {
      if (handlers.onBoat?.()) return;
      if (e.button === 2) {
        e.preventDefault();
        this.rightDown = true;
        this.lastPointer = { x: e.clientX, y: e.clientY };
      } else if (e.button === 0 && handlers.onStageClick()) {
        const kind = handlers.onRepairPress();
        if (kind) {
          e.preventDefault();
          this.repairGesture = {
            kind, pointerId: e.pointerId, x: e.clientX, y: e.clientY,
            dx: 0, dy: 0, lastMove: -Infinity, angle: null,
          };
          this.lookX = 0; this.lookY = 0;
        } else {
          if (this.locked || this.rightDown) handlers.onAttack?.();
          this.requestLock();
        }
      }
    });
    target.addEventListener('mousedown', (e) => {
      if (!handlers.onBoat?.() || (e.button !== 0 && e.button !== 2)) return;
      e.preventDefault();
      if (!handlers.onStageClick()) return;
      handlers.onStroke(e.button === 0 ? 'left' : 'right');
      if (e.button === 0) this.requestLock();
    });
    document.addEventListener('pointermove', (e) => this.onPointerMove(e));
    document.addEventListener('pointerup', (e) => {
      if (e.button === 0 && this.repairGesture?.pointerId === e.pointerId) this.repairGesture = null;
      if (e.button === 2) { this.rightDown = false; this.lastPointer = null; }
    });
    document.addEventListener('pointercancel', (e) => {
      if (this.repairGesture?.pointerId === e.pointerId) this.cancelRepairGesture();
    });
    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.locked;
      this.locked = document.pointerLockElement === this.target;
      this.target.classList.toggle('locked', this.locked);
      if (wasLocked && !this.locked && !this.unlockIntentional) {
        this.clearHeld();
        handlers.onFocusLost();
      }
      this.unlockIntentional = false;
    });
    target.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => { this.held.delete(e.code); this.actionHeld.delete(e.code); });
    window.addEventListener('blur', () => { this.actionHeld.clear(); this.clearHeld(); this.releaseLock(); handlers.onFocusLost(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.actionHeld.clear(); this.clearHeld(); this.releaseLock(); handlers.onFocusLost(); } });
  }
  requestLock() {
    if (!this.target.requestPointerLock || this.locked) return;
    try { Promise.resolve(this.target.requestPointerLock()).catch(() => {}); } catch { /* right-button drag remains available */ }
  }
  releaseLock() {
    if (document.pointerLockElement === this.target) {
      this.unlockIntentional = true;
      document.exitPointerLock?.();
    }
  }
  clearHeld() {
    this.held.clear();
    this.lookX = 0; this.lookY = 0;
    this.toggleQueued = false;
    this.interactQueued = false;
    this.cargoQueued = false;
    this.wheelQueued = 0;
    this.rightDown = false;
    this.lastPointer = null;
    this.cancelRepairGesture();
  }
  cancelRepairGesture() {
    this.repairGesture = null;
    this.windQueued = 0;
  }
  glassMovedRecently(now) {
    const gesture = this.repairGesture;
    return gesture?.kind === 'glass' && now - gesture.lastMove < CONFIG.panel.cleanMoveWindowMs;
  }
  consumeWind() {
    const delta = this.windQueued;
    this.windQueued = 0;
    return delta;
  }
  onPointerMove(e) {
    const gesture = this.repairGesture;
    if (gesture && gesture.pointerId === e.pointerId) {
      if (!(e.buttons & 1)) {
        this.cancelRepairGesture();
        return;
      }
      gesture.dx += this.locked ? e.movementX : e.clientX - gesture.x;
      gesture.dy += this.locked ? e.movementY : e.clientY - gesture.y;
      gesture.x = e.clientX;
      gesture.y = e.clientY;
      const distance = Math.hypot(gesture.dx, gesture.dy);
      if (gesture.kind === 'winch') {
        const angle = distance >= CONFIG.panel.winchMinRadiusPx ? Math.atan2(gesture.dy, gesture.dx) : null;
        if (angle !== null && gesture.angle !== null) this.windQueued += wrapAngle(angle - gesture.angle);
        gesture.angle = angle;
      } else if (distance >= CONFIG.panel.cleanMoveMinPx) {
        gesture.lastMove = performance.now();
        gesture.dx = 0; gesture.dy = 0;
      }
      return;
    }
    if (this.locked) {
      this.lookX += e.movementX;
      this.lookY += e.movementY;
    } else if (this.rightDown && this.lastPointer) {
      this.lookX += e.clientX - this.lastPointer.x;
      this.lookY += e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    }
  }
  onWheel(e) {
    e.preventDefault();
    this.wheelQueued += e.deltaY;
  }
  consumeToggle() {
    const t = this.toggleQueued;
    this.toggleQueued = false;
    return t;
  }
  consumeInteract() {
    const pressed = this.interactQueued;
    this.interactQueued = false;
    return pressed;
  }
  consumeCargo() {
    const pressed = this.cargoQueued;
    this.cargoQueued = false;
    return pressed;
  }
  consumeWheel() {
    const delta = this.wheelQueued;
    this.wheelQueued = 0;
    return delta;
  }
  consumeLook() {
    const look = { lookX: this.lookX, lookY: this.lookY };
    this.lookX = 0; this.lookY = 0;
    return look;
  }
  movement() {
    const down = (code) => this.held.has(code);
    return {
      forward: Number(down('KeyW')) - Number(down('KeyS')),
      right: Number(down('KeyD')) - Number(down('KeyA')),
      running: down('ShiftLeft') || down('ShiftRight'),
    };
  }
  onKey(e) {
    const h = this.handlers;
    if (h.isPlaying && !h.isPlaying()) return;
    if (e.target?.closest?.('#panel') && e.code !== 'Escape') return;
    if (!e.repeat && e.code === 'KeyI') { h.onGear?.(); return; }
    if (!e.repeat && (e.code==='KeyK'||e.code==='KeyL')) { h.onBoatSystem?.(e.code==='KeyL'); return; }
    if (!e.repeat && e.code === 'KeyM') { h.onMap?.(); return; }
    if (!e.repeat && e.code === 'KeyN') { h.onShift?.(); return; }
    if (!e.repeat && e.code === 'KeyC') { h.onCargoSelect?.(); return; }
    if (!e.repeat && e.code === 'KeyZ') { h.onAttack?.(); return; }
    if (!e.repeat && e.code === 'KeyO') { h.onOutpost?.(); return; }
    if (!e.repeat && ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit0'].includes(e.code)) {
      h.onEquip?.({ Digit1: 'hook', Digit2: 'signal', Digit3:'prybar', Digit4:'carbine', Digit0: null }[e.code]);
      return;
    }
    if (/^(Key[WASD]|ShiftLeft|ShiftRight)$/.test(e.code)) { this.held.add(e.code); return; }
    if (e.code === 'KeyE' || e.code === 'KeyQ' || e.code === 'KeyF') {
      // Keep the physical key latch across mode/pause input clearing, until keyup.
      const first = !e.repeat && !this.actionHeld.has(e.code);
      this.actionHeld.add(e.code);
      if (first) {
        if (e.code === 'KeyE') this.interactQueued = true;
        else if (e.code === 'KeyF') this.cargoQueued = true;
        else this.toggleQueued = true;
      }
      return;
    }
    if (/^Key[GTBXVJ]$/.test(e.code) && !e.repeat) h.onSurvivalAction?.(e.code);
    if (e.code === 'Tab' && (this.locked || !e.target?.closest?.('button, input, select, a, [tabindex]'))) {
      e.preventDefault();
      this.clearHeld();
      this.releaseLock();
      h.onPanel?.();
      return;
    }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) h.onPause(); }
    else if (e.code === 'KeyR' && e.shiftKey) { if (!e.repeat) h.onRestart(); }
    else if (e.code === 'KeyH') { if (!e.repeat) h.onHints(); }
    else if (e.code === 'Escape') { if (!e.repeat) { this.clearHeld(); this.releaseLock(); h.onEscape(); } }
  }
}

// ============================================================================
// RENDERER (reads world state only)
// ============================================================================
import { bindSurface, bindEffect, getSurfaceMaterial, isSharedSurface, publishWeather, setCoastalWetness } from './surface-library.js';
function std(color, extra = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...extra }); }

class Renderer {
  constructor(host, labelsHost, contextRenderer, initialSettings = {}) {
    this.host = host;
    this.labelsHost = labelsHost;
    this.layout = TOWER;
    const C = CONFIG.render.colors;

    // The default framebuffer only receives the fullscreen composite. Scene AA is in PostFX.
    this.gl = contextRenderer ?? new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.shaderManager = new ShaderManager(THREE,this.gl);
    this.shaderManager.maxAnisotropy = this.gl.capabilities.getMaxAnisotropy();
    this.budget = new RenderBudget();
    this.graphicsMode = 'auto';
    this.renderScale = 1;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.toneMappingExposure = 1;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.shadowMap.autoUpdate = false;
    this.shadowAt = -Infinity;
    host.appendChild(this.gl.domElement);
    this.quality = 'medium';
    this.exposure = 1;

    this.scene = new THREE.Scene();
    this.scene.matrixAutoUpdate = false;
    this.scene.background = new THREE.Color(C.haze);
    this.scene.fog = new THREE.Fog(C.haze, CONFIG.render.sceneFogNear, CONFIG.render.sceneFogFar);

    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, CONFIG.camera.near, CONFIG.camera.far);
    this.camera.rotation.order = 'YXZ';
    this.consoleFeedTarget = new THREE.WebGLRenderTarget(384, 192);
    this.beamCamera = new THREE.PerspectiveCamera(
      CONFIG.camera.fov, this.consoleFeedTarget.width / this.consoleFeedTarget.height,
      CONFIG.camera.near, CONFIG.camera.far,
    );
    this.consoleFeedMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.consoleFeedTarget.texture },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tDiffuse;
        void main() {
          // Keep the live feed in the scene's linear color pipeline.
          vec3 scene = texture2D(tDiffuse, vUv).rgb;
          gl_FragColor = vec4(scene * 0.92, 1.0);
          #include <colorspace_fragment>
        }`,
      toneMapped: false,
    });

    const bootQuality=initialSettings.quality==='auto' ? 'medium' : initialSettings.quality??'medium';
    const bootFeatures=displayOptions(initialSettings,bootQuality);
    this.post = new PostFX(this.gl, {quality:bootFeatures.profile,effects:bootFeatures});
    this.environment = this.makeEnvironment();

    this.raycaster = new THREE.Raycaster();
    this.seaPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.tmpV = new THREE.Vector3();
    this.tmpV2 = new THREE.Vector2();
    this.dummy = new THREE.Object3D();
    this.vrng = new SeededRandom(CONFIG.seed ^ CONFIG.render.renderSeedSalt);
    this.views = new Map();
    this.world = null;
    this.consoleBlockers = [];

    this.materials = coastalMaterials(THREE);
    upgradeSurfaceMaterials(THREE, this.materials);
    this.buildLights();
    this.buildSea(bootFeatures.waterQuality,!bootFeatures.richWater);
    this.reflections = new CoastalReflections(() => Promise.all(['day','night'].map((name,i) =>
      reflectionAtlas(THREE,name)
        .catch(() => createCoastalReflection(THREE,i ? .15 : .55))
    )).then(([daylight,afterDark]) => this.coastReflection = {daylight,afterDark}));
    this.buildIsland();
    this.interactionIndex();
    this.consoleIdleMaterial = this.consoleTarget.material;
    this.buildRocks();
    this.harborArt = createHarborArt(THREE,this.scene);
    this.expeditionView = new ExpeditionView(this.scene,this.harborArt);
    this.expeditionView.warmIsland = async (roots,isCurrent=()=>true,inputs) => {
      let options;
      do {
        options = this.shaderManager.options;
        await preparePrograms(THREE,this,roots,()=>{}, {
          streamed:true,inputs,resume() {},cancelled:()=>!isCurrent() || options!==this.shaderManager.options,
        });
      } while (isCurrent() && options!==this.shaderManager.options);
    };
    this.enableShadows(this.scene);
    this.towerKitReady = import('./tower-kit.js')
      .then(({ loadTowerKit }) => loadTowerKit(this))
      .catch(error => {
        console.warn('Lighthouse model: using built-in geometry.', error);
        return null;
      });
    this.dispatchReady = this.towerKitReady.then(() => loadDispatchBoard(this)).catch(error => { console.warn('Лоцманский планшет:', error); return null; });
    this.leadingReady=this.towerKitReady.then(()=>import('./leading-lights.js')).then(m=>m.loadLeadingLights(this)).catch(err=>console.warn('Береговые огни:',err));
    this.coastArtReady = import('./coast-art.js')
      .then(({ loadCoastArt }) => loadCoastArt(this))
      .catch(error => {
        console.warn('Coast art: using local fallback materials.', error);
        return false;
      });
    this.survivalView = new SurvivalView(this.scene,this.layout.barriers,this.harborArt);
    this.assistantView = makeAssistantView(THREE,this.harborArt);
    this.scene.add(this.assistantView.group);
    this.buildBeam();
    this.buildFog();
    this.buildStreaks();
    this.rain=new CoastalRain(THREE,this.scene);
    this.buildSmoke();
    this.buildCreatures();
    this.lightRig = new HarborLighting(THREE,this.scene);
    this.harborReady = this.harborArt.ready.then(() => {
      this.lightRig.register(this.harborArt.group);
      this.survivalView?.setOutpostPropModels?.(id => this.harborArt.meshFor(id));
    });
    this.silhouetteMat = bindEffect(new THREE.MeshBasicMaterial({ color: C.silhouette }), 'night.silhouette','mist');

    this.worldVisibility = new WorldVisibilityManager(THREE,this);
    if (initialSettings.quality) this.applySettings(initialSettings);
    if (!this.width) this.resize();
    window.addEventListener('resize', () => this.resize());
    if (window.ResizeObserver) new ResizeObserver(() => this.resize()).observe(host);
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.width = w; this.height = h;
    const dpr = Math.min(window.devicePixelRatio || 1, CONFIG.render.maxPixelRatio);
    this.budget.configure(this.graphicsMode, this.renderScale, dpr, w, h, this.adaptiveMode);
    this.applyRenderBudget();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  async prepare(world, expedition, notify, view = {}) {
    const transition=view.transition;
    notify('Оборудование маяка',0,1);
    await Promise.all([this.reflections.prepare((transition?.features ?? this.shaderManager.options).reflections),this.towerKitReady,this.coastArtReady,this.leadingReady,
      this.dispatchReady,this.harborReady,this.expeditionView.fittingsReady,this.survivalView.predatorReady]);
    this.worldVisibility?.prepare();
    let islands = 0;
    const offshore = await this.expeditionView.prepareIslands(expedition,() =>
      notify('Карты островов',++islands,expedition.islands.length));
    if (transition?.cancelled()) return;
    transition?.stage();
    this.expeditionView.update(expedition);
    this.setMorningLighting(expedition.morning,expedition.elapsed,expedition.weather.strength);
    this.scene.environment = this.shaderManager.options.reflections && this.coastReflection ?
      (this.environment.night > .55 ? this.coastReflection.afterDark : this.coastReflection.daylight) : null;
    // The title opens at the chart table on floor one. Its props, first-person
    // equipment and shadow casters differ from the legacy console spawn.
    const pose = view.atBoard ? Object.assign(Object.create(world.keeper),this.layout.inside,BOARD_START) : null;
    this.updateCamera(pose ?? (view.outside ? expedition.camera() : world.keeper));
    this.lightRig.update(this.camera.position,this.shaderManager.options.lights);
    const cargoPrograms=this.survivalView.dropBatches.programSources();
    let feedJobs=[];
    if(transition || view.titleScreen && view.beamPitch==null) {
      this.prepareConsoleFeed(world.beam,!view.outside,()=>{feedJobs=consoleFeedPrograms(THREE,this);});
    }
    await preparePrograms(THREE,this,[this.scene,cargoPrograms,...offshore],(done,total) =>
      notify('Подготовка материалов',done,total),transition,feedJobs);
    transition?.commit();
    if (transition?.cancelled()) return;
    if (transition && this.gl.shadowMap.enabled) {
      // r160's first shadow draw consumes the scene's previous light state.
      // Install the requested light counts before that draw reaches the driver.
      this.gl.compile(new THREE.Group(),this.camera,this.scene);
    }
    notify('Проверка первого кадра',0,1);
    if (transition && !view.titleScreen) {
      // The player can move during compilation. Present from the normal loop
      // using its current camera, clock and inventory before signalling ready.
      this.lastRender=-Infinity;
      await paint();
      await paint();
      notify('Маяк готов',1,1);
      return;
    }
    await paint();
    this.lastRender = -Infinity;
    this.render(world,0,view.clock ?? 0,view.beamPitch ?? null,expedition,Boolean(view.outside),
      view.survival,view.carried,view.assistant,pose);
    if (view.titleScreen && view.beamPitch==null) this.prepareConsoleFeed(world.beam,!view.outside);
    if (view.firstContract) await waitForSubmittedFrame(this.gl.getContext());
    this.lastRender = -Infinity;
    notify('Маяк готов',1,1);
  }

  applyRenderBudget() {
    this.setQuality(this.budget.quality);
    const ratio = this.budget.pixelRatio;
    const w = this.width, h = this.height;
    if (this.gl.getPixelRatio() !== ratio) this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h, false);
    this.post.resize(w, h, ratio);
    this.lastRender = -Infinity;
  }

  enableShadows(root) {
    root.traverse((object) => {
      if (!object.isMesh || object.isInstancedMesh) return;
      const material = object.material;
      if (!material || material.isShaderMaterial || material.isMeshBasicMaterial) return;
      if (material.transparent && (material.opacity ?? 1) < 0.55) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
  }

  setQuality(quality) {
    if (quality === this.quality && this.graphicsApplied) return;
    this.quality = quality;
    this.graphicsApplied = true;
    const options = displayOptions(this.worldSettings ?? {},quality);
    this.shaderManager.options = options;
    this.detailQuality = this.geometryDetail && this.geometryDetail !== 'auto' ? this.geometryDetail :
      quality === 'potato' || quality==='exam' ? 'low' : quality==='balanced'?'medium' : quality === 'custom' ? 'high' : quality === 'cinematic' ? 'ultra' : quality;
    const shaderTier = options.profile;
    this.post.setQuality(shaderTier, options, this.antialias ?? 'auto');
    this.ocean?.setQuality(options.waterQuality);
    this.ocean?.setSimple(!options.richWater);
    this.ocean?.setFeatures?.(options);
    const usesWeather=options.sky || options.richWater || options.fog || options.volume || options.shading==='standard';
    if (usesWeather && !this.weatherMaps) {
      this.weatherMaps=createWeatherMaps(THREE);
      this.ocean.setDetail(this.weatherMaps.water,this.weatherMaps.density);
    }
    publishWeather(usesWeather ? this.weatherMaps.density : null);
    if (options.sky && !this.sky) {
      this.sky=createSky(THREE,this.gl);
      this.sky.setDensity(this.weatherMaps.density);
      this.scene.add(this.sky.mesh);
    }
    if (this.sky) {
      this.sky.mesh.visible=options.sky;
      this.sky.setQuality?.(options);
    }
    for (const layer of this.fogLayers ?? []) layer.mesh.visible = options.fog;
    if (this.streakLines) this.streakLines.visible = options.particles;
    if (!options.particles) for (const puff of this.smoke ?? []) puff.mesh.visible = false;
    if (this.sun) {
      this.sun.castShadow = options.shadows;
      const desired = this.shadowSize && this.shadowSize !== 'auto' ? Number(this.shadowSize) :
        shaderTier === 'ultra' || options.cinematic ? 4096 : shaderTier === 'high' ? 2048 : 1024;
      const size=Math.min(desired,this.gl.capabilities.maxTextureSize);
      const shadow=this.sun.shadow;
      // Keep rail posts and feet in contact on the dense near shadow map.
      shadow.bias=options.cinematic ? -.00016 : -.00055;
      shadow.normalBias=options.cinematic ? .018 : .035;
      if (shadow.mapSize.x!==size || !options.shadows) {
        shadow.mapSize.set(size,size);
        shadow.dispose();
        shadow.map=null;
        shadow.mapPass=null;
      }
    }
    this.gl.shadowMap.enabled = options.shadows;
    this.shadowAt = -Infinity;
    const feedWidth = ['exam','potato','low','balanced'].includes(quality) ? 256 : quality === 'medium' ? 384 : 512;
    this.consoleFeedTarget.setSize(feedWidth, feedWidth / 2);
    this.feedAt = -Infinity;
  }

  applySettings(settings) {
    settings=effectiveGraphicsSettings(settings);
    if (this.camera.fov !== settings.fov) {
      this.camera.fov = settings.fov;
      this.camera.updateProjectionMatrix();
    }
    this.bob = settings.bob;
    this.exposure = settings.brightness;
    const mode = settings.quality ?? 'auto';
    const scale = settings.renderScale ?? 1;
    this.worldSettings = settings;
    const policyChanged = this.budget.configureWorld(settings.dynamicOptimization===true,Number(settings.targetFps)||60,settings.adaptiveResolution===true);
    this.applyWorldDistances();
    const changed = this.shaderMode !== settings.shaders || this.manualEffects !== settings.effects || this.surfaceModel !== settings.surfaceModel ||
      this.geometryDetail !== settings.detail || this.surfaceSize !== settings.textureSize ||
      this.antialias !== settings.antialias || this.shadowSize !== settings.shadowSize ||
      this.effectProfile !== settings.effectProfile || this.waterQuality !== settings.waterQuality ||
      this.toneMapping !== settings.toneMapping;
    if (changed) {
      this.shaderMode = settings.shaders;
      this.manualEffects = settings.effects;
      this.geometryDetail = settings.detail;
      this.surfaceSize = settings.textureSize;
      this.surfaceModel = settings.surfaceModel;
      this.shaderManager.textureLimit = Number(settings.textureSize) || Infinity;
      this.antialias = settings.antialias;
      this.shadowSize = settings.shadowSize;
      this.effectProfile = settings.effectProfile;
      this.waterQuality = settings.waterQuality;
      this.toneMapping = settings.toneMapping;
      this.graphicsApplied = false;
    }
    const cinematic = mode==='cinematic';
    const texture = settings.texture ?? 'auto';
    this.shaderManager.anisotropy = cinematic && texture==='auto' ? '8' : texture;
    const detailControls=this.detailControls ??= {};
    detailControls.lodRange=Number(settings.lodRange) || (cinematic ? 1.2 : 1);
    detailControls.smallRange=Number(settings.smallRange) || (cinematic ? 1.2 : 1);
    detailControls.coarseModels=settings.detail==='low';
    if (this.expeditionView) this.expeditionView.detailControls=detailControls;
    this.frameInterval = settings.fps && settings.fps !== 'auto' ? 1/Number(settings.fps) : 0;
    const far = settings.distance && settings.distance !== 'auto' ? Number(settings.distance) : CONFIG.camera.far;
    if (this.camera.far !== far) { this.camera.far = far; this.camera.updateProjectionMatrix(); }
    if (this.graphicsMode !== mode || this.renderScale !== scale || changed || policyChanged || this.adaptiveMode !== settings.adaptive) {
      this.graphicsMode = mode;
      this.renderScale = scale;
      this.adaptiveMode = settings.adaptive;
      this.resize();
    }
  }

  applyWorldDistances() {
    const distances=this.budget.drawDistances(this.worldSettings);
    this.drawDistances=distances;
    if (this.worldVisibility) this.worldVisibility.distances=distances;
    if (this.expeditionView) this.expeditionView.drawDistance=distances;
    if (this.survivalView) this.survivalView.drawDistance=distances;
  }

  sampleFrameTime(ms, active) {
    const ratio=this.budget.pixelRatio;
    if (!active) this.budget.clearSamples();
    else if (this.budget.sample(ms)) {
      const previous = this.quality;
      if (this.budget.pixelRatio!==ratio || previous!==this.budget.quality) this.applyRenderBudget();
      if (this.worldSettings) this.applyWorldDistances();
      return this.quality !== previous;
    }
    return false;
  }

  setZoom(delta) {
    if (!delta) return;
    const camera = this.beamCamera;
    camera.fov = clamp(camera.fov + Math.sign(delta) * 5, CONFIG.console.zoomMin, CONFIG.console.zoomMax);
    camera.updateProjectionMatrix();
    this.feedAt = -Infinity;
  }
  resetZoom() {
    this.beamCamera.fov = CONFIG.camera.fov;
    this.beamCamera.updateProjectionMatrix();
    this.feedAt = -Infinity;
  }
  updateCamera(keeper) {
    this.camera.position.set(keeper.x, keeper.y + CONFIG.keeper.eyeHeight, keeper.z);
    this.camera.rotation.set(keeper.pitch, keeper.yaw, 0, 'YXZ');
    this.camera.updateMatrixWorld();
  }
  updateBeamCamera(beam, pitch) {
    const { forwardOffset, heightOffset } = CONFIG.camera.beamView;
    const { x, z } = this.layout?.beamOrigin ?? CONFIG.beam.origin;
    const offset = this.layout?.beamForwardOffset ?? forwardOffset;
    this.beamCamera.position.set(
      x + Math.cos(beam.angle) * offset,
      this.layout?.beamY ?? CONFIG.render.lighthouseHeight + heightOffset,
      z + Math.sin(beam.angle) * offset,
    );
    this.beamCamera.rotation.set(pitch, -beam.angle - Math.PI / 2, 0, 'YXZ');
    this.beamCamera.updateMatrixWorld();
  }
  canUseConsole(keeper) {
    const c = CONFIG.console;
    // Use the existing display's centre, measured in 3D from the keeper's eyes.
    this.consoleTarget.getWorldPosition(this.tmpV);
    const inReach = this.layout
      ? keeper.isOn(4) && Math.hypot(keeper.x - this.tmpV.x, keeper.y + CONFIG.keeper.eyeHeight - this.tmpV.y,
        keeper.z - this.tmpV.z) <= c.reach
      : consoleInReach(keeper, this.tmpV);
    if (!inReach) return false;
    return this.towerObjectInView(keeper, c.reach) === this.consoleTarget;
  }
  pickupAction(keeper) {
    const station = this.pickupStations.find(({ floor }) => keeper.isOn(floor));
    if (!station) return null;
    const hit = this.towerObjectInView(keeper, 2);
    return hit && (hit === station.mesh || station.meshes?.includes(hit)) ? station.action : null;
  }
  canServiceLamp(keeper) {
    return keeper.isOn(4) && this.lampServiceMeshes.includes(this.towerObjectInView(keeper, 2));
  }
  canWipeGlass(keeper) {
    return keeper.isOn(4) && this.towerObjectInView(keeper, 2) === this.lampGlass;
  }
  canWindWinch(keeper) {
    if (!keeper.isOn(3)) return false;
    const hit = this.towerObjectInView(keeper, 2);
    return hit === this.winchBody || hit?.parent === this.winchCrank || Boolean(this.winchInteractives?.includes(hit));
  }
  beginFrame() {
    this.towerHit = null;
    this.cacheTowerHit = true;
  }

  interactionIndex() {
    const tower = this.tower ?? this.consoleTarget.parent;
    const count = tower.children.length - (this.towerKit?.parent === tower ? 1 : 0);
    if (this.indexRoot !== tower || this.indexChildren !== count) {
      const moving = [...(this.winchCrank?.children ?? []),this.towerStock?.weight].filter(Boolean);
      const targets = [...this.pickupStations.flatMap(s => s.meshes ?? [s.mesh]),
        ...(this.winchInteractives ?? [this.winchBody,...moving]), ...this.lampServiceMeshes, this.consoleTarget];
      this.towerIndex = new TowerInteractionIndex(THREE,tower,targets,moving);
      this.indexRoot = tower;
      this.indexChildren = count;
      this.towerHit = null;
    }
    return this.towerIndex;
  }

  towerObjectInView(keeper, reach) {
    const index = this.interactionIndex();
    const last = this.cacheTowerHit && this.towerHit;
    if (last && last.x === keeper.x && last.y === keeper.y && last.z === keeper.z &&
        last.yaw === keeper.yaw && last.pitch === keeper.pitch && last.reach === reach) return last.target;
    this.updateCamera(keeper);
    this.raycaster.setFromCamera(this.tmpV2.set(0, 0), this.camera);
    this.raycaster.far = reach;
    const target = index.pick(this.raycaster);
    this.towerHit = {x:keeper.x,y:keeper.y,z:keeper.z,yaw:keeper.yaw,pitch:keeper.pitch,reach,target};
    return target;
  }

  clearTowerPath(from, to) {
    const start = new THREE.Vector3(from.x, from.y + CONFIG.keeper.eyeHeight, from.z);
    const end = new THREE.Vector3(to.x, to.y + 0.30, to.z);
    const delta = end.sub(start);
    const distance = delta.length();
    if (distance < 0.10) return true;
    const ray = new THREE.Raycaster(start, delta.normalize(), 0.03, distance - 0.06);
    return !this.interactionIndex().nearest(ray, false);
  }

  buildLights() {
    const R = CONFIG.render, C = R.colors;
    this.ambient = new THREE.HemisphereLight(0xbcd2df, 0x5c4f42, R.ambient);
    this.sun = new THREE.DirectionalLight(0xa5c0d9, R.moon);
    this.sun.position.set(-45, 70, -60);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const shadowCamera = this.sun.shadow.camera;
    shadowCamera.left = -38;
    shadowCamera.right = 38;
    shadowCamera.top = 44;
    shadowCamera.bottom = -38;
    shadowCamera.near = 1;
    shadowCamera.far = 220;
    shadowCamera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00055;
    this.sun.shadow.normalBias = 0.035;
    this.sun.target.position.set(0, 6, 0);
    this.scene.add(this.sun.target);
    this.morningLighting = false;
    this.scene.add(this.ambient, this.sun);
    if (this.layout) {
      this.roomFill = new THREE.PointLight('#9bbbd2', 0, 6.8, 1.8);
      this.roomFill.visible = false;
      this.scene.add(this.roomFill);
    }

    const H = this.layout?.beamY ?? R.lighthouseHeight;
    const origin = this.layout?.beamOrigin ?? CONFIG.beam.origin;
    this.spot = new THREE.SpotLight(C.lamp, R.spotIntensity, 60, 0.4, 0.35, 1);
    this.spot.position.set(origin.x, H, origin.z);
    this.scene.add(this.spot, this.spot.target);
    this.lampPoint = new THREE.PointLight(C.lamp, R.lampPointIntensity, R.lampPointDistance, 1);
    this.lampPoint.position.set(origin.x, H, origin.z);
    this.scene.add(this.lampPoint);
  }

  buildSea(quality,simple) {
    this.ocean = createOcean(THREE, {quality,simple,size:1200,renderer:this.gl});
    this.ocean.mesh.position.y = 0;
    this.scene.add(this.ocean.mesh);
    this.water = this.ocean.mesh;
    this.outerWater = null;
    this.seaBorder = null;
  }

  buildIsland() {
    if (this.layout) {
      buildTower(THREE, this.materials, this);
      return;
    }
    const C = CONFIG.render.colors, I = CONFIG.island, K = CONFIG.keeper;
    const g = new THREE.Group();
    g.position.set(I.x, 0, I.z);
    this.materials ??= coastalMaterials(THREE);
    const { shore: coastalRock, stone: wall, trim: band, wood: floorMat, metal: railMat } = this.materials;
    const shore = new THREE.Mesh(new THREE.CylinderGeometry(I.radius, I.radius + 0.6, 0.6, 28), coastalRock);
    shore.position.y = 0.3;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(I.radius - 1.6, I.radius - 0.4, 1.2, 24), coastalRock);
    top.position.y = 1.0;
    g.add(shore, top);
    // boulders on the shore
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + 0.16;
      if (Math.abs(a - Math.PI / 2) < 0.3) continue;
      const size = 0.58 + (i % 5) * 0.24;
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), coastalRock);
      b.position.set(Math.cos(a) * (I.radius - 0.25), 0.38 + 0.08 * (i % 4), Math.sin(a) * (I.radius - 0.25));
      b.scale.set(1.4, 0.72 + (i % 3) * 0.17, 0.83);
      b.rotation.set(a * 0.17, a + i, a * 0.27);
      g.add(b);
    }
    // Four walkable storeys. The floor slabs leave a continuous two-lane stairwell.
    const box = (w, h, d, x, y, z, mat, rotX = 0) => {
      const geometry = new THREE.BoxGeometry(w, h, d);
      if (mat.map || mat.bumpMap) scaleBoxTexture(geometry, w, h, d);
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z); mesh.rotation.x = rotX; g.add(mesh);
      return mesh;
    };
    const brass = std('#614a30', { roughness: 0.54, metalness: 0.40 });
    const fixture = std('#c9a870', { emissive: '#a86926', emissiveIntensity: 0.55 });
    this.wallLights = [];
    const masonryBetween = (openings, visit) => {
      let start = -5.08;
      for (const [left, right] of [...openings, [5.08, 5.08]]) {
        visit(left - start, (start + left) / 2);
        start = right;
      }
    };
    const windowSlots = [[-2.9, -2.02], [2.02, 2.9]];
    // The exterior plinth and framing sit outside the four playable rooms.
    for (const side of [-1, 1]) {
      box(0.25, 7.65, 0.38, side * 5.06, K.floorBase + 3.825, -5.06, band);
      box(0.25, 7.65, 0.38, side * 5.06, K.floorBase + 3.825, 5.06, band);
      box(0.4, 0.52, 10.32, side * 4.97, 1.43, 0, band);
    }
    box(10.4, 0.52, 0.4, 0, 1.43, -4.97, band);
    for (const x of [-2.9, 2.9]) box(4.6, 0.52, 0.4, x, 1.43, 4.97, band);

    for (let floor = 1; floor <= 4; floor++) {
      const y = K.floorBase + (floor - 1) * K.floorRise;
      for (const side of [-1, 1]) {
        box(0.21, 0.14, 10.24, side * 5.08, y + 0.10, 0, band);
        if (floor !== 1 || side < 0) box(10.34, 0.14, 0.21, 0, y + 0.10, side * 5.08, band);
      }
      if (floor < 4) {
        box(0.13, 0.44, 0.27, -4.79, y + 1.73, -3.68, brass);
        box(0.08, 0.24, 0.16, -4.68, y + 1.73, -3.68, fixture);
        const sconce = new THREE.PointLight('#ffc486', 4.2, 8, 1.7);
        sconce.position.set(-4.52, y + 1.73, -3.68);
        this.wallLights.push(sconce);
        g.add(sconce);
      }
      box(7.62, 0.18, 10, -1.19, y - 0.09, 0, floorMat);
      const landingDepth = 5 - K.stairStartZ;
      for (const side of [-1, 1]) box(2.38, 0.18, landingDepth, 3.81, y - 0.09, side * (5 + K.stairStartZ) / 2, floorMat);
      // Low solid parapets and generous window openings keep the sea visible at eye height.
      const lowH = floor === 4 ? 0.95 : 0.7;
      const mat = floor % 2 ? wall : band;
      for (const z of [-4.98, 4.98]) {
        const doorway = floor === 1 && z > 0;
        if (doorway) {
          for (const x of [-2.81, 2.81]) box(4.38, lowH, 0.16, x, y + lowH / 2, z, mat);
        } else {
          const parapet = box(10, lowH, 0.16, 0, y + lowH / 2, z, mat);
          if (floor === 4) this.consoleBlockers.push(parapet);
        }
        if (floor < 4) {
          box(10, 0.37, 0.16, 0, y + 2.37, z, wall);
          const openings = doorway ? [windowSlots[0], [-0.69, 0.69], windowSlots[1]] : windowSlots;
          masonryBetween(openings, (width, x) => box(width, 1.58, 0.31, x, y + 1.47, z * 1.027, wall));
          for (const [left, right] of windowSlots) {
            box(right - left + 0.19, 0.13, 0.36, (left + right) / 2, y + 0.75, z * 1.031, band);
            box(right - left, 0.19, 0.30, (left + right) / 2, y + 2.13, z * 1.027, band);
          }
        } else for (const x of [-4.65, 0, 4.65]) this.consoleBlockers.push(box(0.22, 1.05, 0.22, x, y + 1.46, z, railMat));
      }
      for (const x of [-4.98, 4.98]) {
        const parapet = box(0.16, lowH, 10, x, y + lowH / 2, 0, mat);
        if (floor === 4) this.consoleBlockers.push(parapet);
        if (floor < 4) {
          box(0.16, 0.37, 10, x, y + 2.37, 0, wall);
          masonryBetween(windowSlots, (width, z) => box(0.31, 1.58, width, x * 1.027, y + 1.47, z, wall));
          for (const [left, right] of windowSlots) {
            box(0.36, 0.13, right - left + 0.19, x * 1.031, y + 0.75, (left + right) / 2, band);
            box(0.30, 0.19, right - left, x * 1.027, y + 2.13, (left + right) / 2, band);
          }
        } else for (const z of [-4.65, 0, 4.65]) this.consoleBlockers.push(box(0.22, 1.05, 0.22, x, y + 1.46, z, railMat));
      }
    }
    for (let flight = 1; flight <= 3; flight++) {
      const upFromPositive = flight % 2 === 1;
      const x = upFromPositive ? 3.2 : 4.28;
      const y = K.floorBase + (flight - 1) * K.floorRise;
      const run = 2 * K.stairStartZ;
      const angle = Math.atan(K.floorRise / run) * (upFromPositive ? 1 : -1);
      const length = Math.hypot(run, K.floorRise);
      box(0.88, 0.12, length, x, y + K.floorRise / 2 - 0.08, 0, floorMat, angle);
      for (let step = 0; step <= 14; step++) {
        const t = step / 14, z = upFromPositive ? K.stairStartZ - run * t : -K.stairStartZ + run * t;
        box(0.9, 0.12, 0.28, x, y + K.floorRise * t + 0.03, z, railMat);
      }
      for (const edge of [-0.51, 0.51]) {
        box(0.08, 0.6, length, x + edge, y + K.floorRise / 2 + 0.54, 0, railMat, angle);
      }
    }
    // Existing resource and repair stations gain visible counterparts away from the stair landing.
    const equipment = floorMat, metal = railMat;
    const oilCrate = box(1.15, 1.05, 1.15, -2.3, K.floorBase + 0.53, -1.8, equipment);
    box(1.1, 0.8, 1.1, -1.8, K.floorBase + 0.4, 1.7, equipment);
    const workbench = box(2.0, 0.82, 1.1, -2.2, K.floorBase + K.floorRise + 0.41, -1.5, equipment);
    this.pickupStations = [
      { floor: 1, mesh: oilCrate, action: 'takeCanister' },
      { floor: 2, mesh: workbench, action: 'takeWick' },
    ];
    const winch = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 1.15, 16), metal);
    winch.position.set(-1.8, K.floorBase + 2 * K.floorRise + 0.58, -1.3); g.add(winch);
    this.winchBody = winch;
    this.winchCrank = new THREE.Group();
    this.winchCrank.position.y = 0.61;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.085, 0.1), metal);
    arm.position.x = 0.23;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.069, 0.069, 0.23, 10), equipment);
    grip.position.set(0.52, 0.115, 0);
    this.winchCrank.add(arm, grip);
    winch.add(this.winchCrank);
    box(0.25, 1.1, 0.25, 0, K.floorBase + 3 * K.floorRise + 0.55, 0, metal);
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.04, 1.04, 0.18, 20), metal);
    gallery.position.y = K.floorBase + 3 * K.floorRise + 1.13;
    this.lampMat = std(C.lamp, { emissive: new THREE.Color(C.lamp), emissiveIntensity: 2 });
    const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.8, 16), this.lampMat);
    lampRoom.position.y = gallery.position.y + 0.49;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.40, 1.82, 8), metal);
    roof.position.y = 14.44;
    roof.rotation.y = Math.PI / 8;
    const roofFlashing = new THREE.Mesh(new THREE.CylinderGeometry(5.37, 5.42, 0.15, 8), brass);
    roofFlashing.position.y = 13.53;
    roofFlashing.rotation.y = Math.PI / 8;
    const support = new THREE.CylinderGeometry(0.062, 0.092, 3.43, 8);
    for (let i = 0; i < 8; i++) {
      const angle = (i + 0.5) * Math.PI / 4;
      const post = new THREE.Mesh(support, metal);
      post.position.set(Math.sin(angle) * 5.12, 11.81, Math.cos(angle) * 5.12);
      g.add(post);
    }
    g.add(gallery, lampRoom, roof, roofFlashing);
    this.lampGlass = lampRoom;
    this.lampServiceMeshes = [gallery, lampRoom];
    this.consoleBlockers.push(gallery, lampRoom, roof);
    // A physical operating desk, with its display facing the walkable room.
    const deskY = K.floorBase + 3 * K.floorRise;
    box(1.25, 0.9, 0.85, CONFIG.console.x, deskY + 0.45, CONFIG.console.z, metal);
    box(1.4, 0.12, 1.05, CONFIG.console.x, deskY + 0.94, CONFIG.console.z, equipment);
    const face = box(1.15, 0.68, 0.12, CONFIG.console.x, deskY + 1.62, CONFIG.console.z - 0.35, metal);
    this.consoleBlockers.push(face);
    this.consoleTarget = box(0.98, 0.48, 0.04, CONFIG.console.x, deskY + 1.62, CONFIG.console.z - 0.425,
      new THREE.MeshBasicMaterial({ color: '#8DA9A5' }));
    this.consoleTarget.name = 'Пульт фонаря';
    // keeper's hut
    const hut = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 1.8), wall);
    hut.position.set(-6.6, 2.3, 0);
    const hutRoof = new THREE.Mesh(new THREE.ConeGeometry(1.8, 1, 4), std('#5A3A2C'));
    hutRoof.position.set(-6.6, 3.5, 0);
    hutRoof.rotation.y = Math.PI / 4;
    g.add(hut, hutRoof);
    this.scene.add(g);

    // pier = port
    const P = CONFIG.port;
    const pierLen = P.z - I.z - I.radius + 2.5;
    const pierGeometry = new THREE.BoxGeometry(2.2, 0.3, pierLen);
    scaleBoxTexture(pierGeometry, 2.2, 0.3, pierLen);
    const pier = new THREE.Mesh(pierGeometry, floorMat);
    pier.position.set(P.x, 0.75, I.z + I.radius - 1 + pierLen / 2);
    this.scene.add(pier);
    for (let i = 0; i < 4; i++) {
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.4, 6), std('#4A3828'));
        post.position.set(P.x + sx * 1.1, 0.5, I.z + I.radius + (i / 3) * (pierLen - 1.5));
        this.scene.add(post);
      }
    }
  }

  buildRocks() {
    const mat = this.materials.shore;
    const geometry = new THREE.DodecahedronGeometry(1, 0);
    const sectors = [[], [], [], []];
    const stone = new THREE.Object3D();
    for (const r of CONFIG.rocks) {
      const sector = sectors[(r.x >= 0 ? 1 : 0) + (r.z >= 0 ? 2 : 0)];
      const n = 3 + Math.floor(this.vrng.next() * 3);
      for (let i = 0; i < n; i++) {
        const a = this.vrng.next() * Math.PI * 2, d = i === 0 ? 0 : r.r * this.vrng.range(0.35, 0.65);
        const rr = i === 0 ? r.r * 0.75 : r.r * this.vrng.range(0.3, 0.5);
        stone.scale.set(rr, rr * this.vrng.range(0.47, 0.98), rr * 0.74);
        stone.position.set(r.x + Math.cos(a) * d, rr * 0.28, r.z + Math.sin(a) * d);
        stone.rotation.y = this.vrng.next() * Math.PI;
        stone.updateMatrix();
        sector.push(stone.matrix.clone());
      }
    }
    for (const matrices of sectors) {
      if (!matrices.length) continue;
      const cluster = new THREE.InstancedMesh(geometry, mat, matrices.length);
      matrices.forEach((matrix, index) => cluster.setMatrixAt(index, matrix));
      cluster.castShadow = cluster.receiveShadow = true;
      cluster.computeBoundingSphere();
      this.scene.add(cluster);
    }
  }

  buildBeam() {
    const R = CONFIG.render, N = CONFIG.beam.rayCount - 1, M = R.beamSteps;
    const vcount = (N + 1) * (M + 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vcount * 3), 3));
    const color = new THREE.BufferAttribute(new Float32Array(vcount * 4), 4);
    geo.setAttribute('color', color);
    const idx = [];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const a = i * (M + 1) + j, b = (i + 1) * (M + 1) + j;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    geo.setIndex(idx);
    this.beamGeo = geo;
    this.beamColor = new THREE.Color(R.colors.lamp);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
    }));
    mesh.position.y = 0.06;
    mesh.frustumCulled = false;
    mesh.renderOrder = R.beamRenderOrder;
    bindBeamFootprint(mesh.material,this.ocean.uniforms);
    this.beamMesh = mesh;
    this.scene.add(mesh);
    this.lanternShaft=makeMarineShaft(THREE,R.colors.lamp);
    this.volumeMesh=this.lanternShaft.mesh;
    this.volumeMesh.renderOrder = R.beamRenderOrder - 1;
    this.bowShaft=makeMarineShaft(THREE,'#ffcb86',18);
    this.bowShaft.mesh.renderOrder=this.volumeMesh.renderOrder;
    this.scene.add(this.volumeMesh,this.bowShaft.mesh);
  }

  buildFog() {
    const R = CONFIG.render;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const ctx = cv.getContext('2d');
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    const fogCfg = CONFIG.fog;
    const count = Math.ceil(CONFIG.map.width / fogCfg.cellSize) * Math.ceil(CONFIG.map.depth / fogCfg.cellSize);
    this.fogDensity = new Float32Array(count);
    this.fogSeeds = new Float32Array(count).map(() => this.vrng.next() * Math.PI * 2);
    this.fogDrift=new THREE.Vector2();
    this.fogLayers = R.fogLayers.map((L) => {
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: R.colors.denseFog, transparent: true, opacity: L.opacity, depthWrite: false });
      bindMarineMist(mat,this.fogDrift);
      excludeHarborInterior(mat);
      const mesh = new THREE.InstancedMesh(plane, mat, count);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return { mesh, cfg: L };
    });
    this.fogInit = false;
  }

  buildStreaks() {
    const R = CONFIG.render, n = R.streakCount;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    this.streakGeo = geo;
    this.streaks = [];
    for (let i = 0; i < n; i++) {
      const s = { x: 0, z: 0, age: 0, life: 1 };
      this.respawnStreak(s);
      s.age = this.vrng.next() * s.life;
      this.streaks.push(s);
    }
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    bindEffect(lines.material,'night.seaStreak','foam');
    lines.position.y = 0.03;
    lines.frustumCulled = false;
    this.scene.add(lines);
    this.streakLines = lines;
    this.streakColor = new THREE.Color(R.colors.streak);
    this.tmpCur = { x: 0, z: 0 };
  }

  respawnStreak(s) {
    const R = CONFIG.render;
    s.x = this.vrng.range(-CONFIG.map.width / 2, CONFIG.map.width / 2);
    s.z = this.vrng.range(-CONFIG.map.depth / 2, CONFIG.map.depth / 2);
    s.age = 0;
    s.life = this.vrng.range(R.streakLifeMin, R.streakLifeMax);
  }


  buildSmoke() {
    const R = CONFIG.render;
    const mat = new THREE.MeshBasicMaterial({ color: '#2a2f33', transparent: true, opacity: 0.5, depthWrite: false });
    this.smoke = [];
    for (let i = 0; i < R.smokePuffs; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), mat.clone());
      m.visible = false;
      this.scene.add(m);
      bindEffect(m.material,'night.smoke','mist');
      this.smoke.push({ mesh: m, phase: i / R.smokePuffs, drift: this.vrng.range(-1, 1) });
    }
  }

  radialTexture() {
    if (this.radialTex) return this.radialTex;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const ctx = cv.getContext('2d');
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    this.radialTex = new THREE.CanvasTexture(cv);
    return this.radialTex;
  }

  buildCreatures() {
    const R = CONFIG.render, T = CONFIG.creatures.tentacle;
    const mat = new THREE.MeshStandardMaterial({ color: '#799185', roughness: .88, transparent: true, opacity: R.creatureOpacity, depthWrite: false });

    bindSurface(mat,'hide','night.tentacle');
    // tentacle: arms built from tapered cylinder chains
    const root = new THREE.Group();
    const arms = [];
    for (let a = 0; a < R.tentacleArms; a++) {
      const base = new THREE.Group();
      const ang = (a / R.tentacleArms) * Math.PI * 2;
      base.position.set(Math.cos(ang) * T.radius * 0.45, 0, Math.sin(ang) * T.radius * 0.45);
      base.rotation.y = -ang;
      root.add(base);
      let parent = base;
      const segs = [];
      for (let j = 0; j < R.tentacleSegments; j++) {
        const rb = 0.5 * (1 - j / R.tentacleSegments) + 0.08, rt = 0.5 * (1 - (j + 1) / R.tentacleSegments) + 0.06;
        const seg = new THREE.Group();
        seg.position.y = j === 0 ? 0 : R.tentacleSegLength;
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, R.tentacleSegLength, 7), mat);
        mesh.position.y = R.tentacleSegLength / 2;
        seg.add(mesh);
        parent.add(seg);
        parent = seg;
        segs.push(seg);
      }
      arms.push({ segs, phase: a * 1.3 });
    }
    const zone = new THREE.Mesh(
      new THREE.CircleGeometry(T.radius, 32),
      new THREE.MeshBasicMaterial({ color: R.creature, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    bindEffect(zone.material,'night.tentacleZone','water');
    zone.rotation.x = -Math.PI / 2;
    zone.position.y = 0.04;
    root.add(zone);
    root.visible = false;
    this.scene.add(root);
    this.tentacleView = { root, arms, emerge: 0, strait: -1 };

    // false lights
    this.lightViews = CONFIG.creatures.falseLight.schedule.map((e) => {
      const g = new THREE.Group();
      g.position.set(e.x, 0, e.z);
      const wisp = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.4, 8, 1, true), mat);
      wisp.position.y = 1.2;
      wisp.rotation.x = Math.PI;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshBasicMaterial({ color: R.falseLight, transparent: true }));
      orb.position.y = 2.6;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.radialTexture(), color: R.falseLight, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.position.y = 2.6;
      halo.scale.setScalar(5);
      const light = new THREE.PointLight(R.falseLight, 0, R.falseLightDistance, 1);
      light.position.y = 2.6;
      bindEffect(orb.material,'night.falseOrb','light');
      bindEffect(halo.material,'night.falseHalo','light');
      g.add(wisp, orb, halo, light);
      // the group (and its light) stays in the scene so lights never recompile shaders
      for (const m of [wisp, orb, halo]) m.visible = false;
      this.scene.add(g);
      return { g, parts: [wisp, orb, halo], orb, halo, light, vis: 0 };
    });
  }

  updateCreatures(world, dt, clock) {
    const R = CONFIG.render, C = world.creatures, rate = Math.min(1, dt * R.creatureFadeRate);
    const t = C.tentacle, v = this.tentacleView;
    if (v.strait !== t.strait && v.emerge < 0.02) { v.strait = t.strait; }
    const target = t.active ? 1 : 0;
    v.emerge = dt > 0 ? v.emerge + (target - v.emerge) * rate : target;
    // move only while submerged, so it never slides across the sea
    if (v.emerge < 0.02 || !v.root.visible) v.root.position.set(t.x, 0, t.z);
    v.root.visible = v.emerge > 0.01;
    v.root.position.y = -(1 - v.emerge) * 2;
    v.root.scale.set(1, Math.max(0.01, v.emerge), 1);
    const shake = t.litTime > 0 ? 0.25 * (t.litTime / CONFIG.creatures.tentacle.retreatLitTime) : 0;
    for (const arm of v.arms) {
      arm.segs.forEach((seg, j) => {
        seg.rotation.z = (j === 0 ? 0.35 : 0) + 0.22 * Math.sin(clock * 1.7 + arm.phase + j * 0.6) + shake * Math.sin(clock * 30 + j);
        seg.rotation.x = 0.12 * Math.sin(clock * 1.1 + arm.phase * 2 + j * 0.5);
      });
    }

    C.lights.forEach((l, i) => {
      const lv = this.lightViews[i];
      const target = l.state === 'active' ? 1 : 0;
      lv.vis = dt > 0 ? lv.vis + (target - lv.vis) * rate : target;
      for (const m of lv.parts) m.visible = lv.vis > 0.01;
      const fade = 1 - l.litTime / CONFIG.creatures.falseLight.extinguishLitTime;
      const pulse = 0.85 + 0.15 * Math.sin(clock * 3 + i);
      const k = lv.vis * fade * pulse;
      lv.light.intensity = R.falseLightIntensity * k;
      lv.halo.material.opacity = k;
      lv.orb.material.opacity = Math.max(0.15, k);
      lv.g.position.y = 0.2 * Math.sin(clock * 1.3 + i);
    });
  }

  updateSmoke(world, clock) {
    const R = CONFIG.render;
    const top = (this.layout?.beamY ?? R.lighthouseHeight) + 1.2;
    const o = this.layout?.beamOrigin ?? CONFIG.beam.origin;
    const on=world.lighthouse.smoking && world.beam.lampOn &&
      this.effectInRange(o.x,o.z,(this.drawDistances?.particles??Infinity)+R.smokeRise+3);
    for (const p of this.smoke) {
      p.mesh.visible = on;
      if (!on) continue;
      const k = (clock / R.smokePeriod + p.phase) % 1;
      p.mesh.position.set(o.x + p.drift * k * 1.5 + k * 1.2, top + k * R.smokeRise, o.z - k * 0.8);
      p.mesh.scale.setScalar(0.6 + k * 1.6);
      p.mesh.material.opacity = 0.55 * (1 - k);
    }
  }

  // ---- ships ----
  makeShipView(ship) {
    const C = CONFIG.render.colors, T = CONFIG.shipTypes[ship.type];
    const group = new THREE.Group();
    const body = new THREE.Group();
    group.add(body);
    const coats = {boat:'#7e9290',barge:'#757d8a',lifeboat:'#af7557'};
    const hullMat = std(coats[ship.type] ?? C.hull, {roughness:.89, emissive:new THREE.Color(0x000000)});
    const flagMat = std(T.flag, {emissive:new THREE.Color(T.flag), emissiveIntensity:.16});
    const darkMat = getSurfaceMaterial(THREE,'iron',{color:'#7c878a'});
    const woodMat = getSurfaceMaterial(THREE,'oak',{color:'#bb9d7d'});
    bindSurface(hullMat,'hull','ship.hull','weathered');
    bindSurface(flagMat,'cloth','ship.flag-'+ship.type);
    const parts = [];
    const add = (geo, mat, x, y, z) => {
      if (geo.isBufferGeometry && geo.type === 'BoxGeometry' && mat === woodMat) {
        const {width,height,depth}=geo.parameters;
        scaleBoxTexture(geo,width,height,depth,true);
      }
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.userData.mat = mat;
      body.add(m);
      parts.push(m);
      return m;
    };
    let mastX = 0, mastH = 1.6;
    if (ship.type === 'boat') {
      add(new THREE.BoxGeometry(2.0, 0.55, 1.0), hullMat, -0.2, 0.28, 0);
      const bow = add(new THREE.ConeGeometry(0.62, 0.9, 4), hullMat, 1.25, 0.28, 0);
      bow.rotation.set(Math.PI / 4, 0, -Math.PI / 2);
      bow.scale.set(1, 1, 0.75);
      add(new THREE.BoxGeometry(0.7, 0.55, 0.7), hullMat, -0.5, 0.82, 0);
      mastX = 0.35; mastH = 1.7;
    } else if (ship.type === 'barge') {
      add(new THREE.BoxGeometry(5.0, 0.42, 1.8), hullMat, 0, 0.21, 0);
      add(new THREE.BoxGeometry(5.1, 0.08, 1.9), darkMat, 0, 0.45, 0);
      for (let i = 0; i < 3; i++) {
        const barrel = add(new THREE.CylinderGeometry(0.32, 0.32, 0.6, 10), i === 1 ? woodMat : darkMat, 0.2 + i * 0.9, 0.79, (i % 2 ? 0.35 : -0.35));
        barrel.rotation.z = 0;
      }
      add(new THREE.BoxGeometry(0.9, 0.7, 1.3), hullMat, -1.9, 0.84, 0);
      mastX = -2.25; mastH = 1.5;
    } else {
      add(new THREE.CylinderGeometry(1.1, 0.85, 0.55, 18), hullMat, 0, 0.28, 0);
      const canopy = add(new THREE.SphereGeometry(0.78, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hullMat, 0, 0.55, 0);
      canopy.scale.y = 0.75;
      add(new THREE.TorusGeometry(1.05, 0.09, 6, 20).rotateX(Math.PI / 2), getSurfaceMaterial(THREE,'leather',{color:C.vest}), 0, 0.45, 0);
      mastX = -0.2; mastH = 1.6;
    }
    add(new THREE.CylinderGeometry(0.05, 0.05, mastH, 6), darkMat, mastX, 0.4 + mastH / 2, 0);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.04), flagMat);
    flag.position.set(mastX - 0.38, 0.4 + mastH - 0.22, 0);
    flag.userData.mat = flagMat;
    body.add(flag);
    parts.push(flag);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(ship.radius + 0.5, ship.radius + 0.9, 32),
      new THREE.MeshBasicMaterial({ color: C.lamp, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    group.add(ring);

    // debris raft with the rescued crew (shown after a wreck)
    const debris = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.3), woodMat);
      plank.position.set(0, 0.06, -0.5 + i * 0.34);
      plank.rotation.y = (i - 1.5) * 0.08;
      debris.add(plank);
    }
    for (let i = 0; i < 2; i++) {
      const person = new THREE.Group();
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.45, 8), getSurfaceMaterial(THREE,'cloth',{color:C.vest}));
      torso.position.y = 0.35;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), getSurfaceMaterial(THREE,'skin',{color:'#e4c9a9'}));
      head.position.y = 0.7;
      person.add(torso, head);
      person.position.set(-0.35 + i * 0.7, 0.1, i ? 0.15 : -0.15);
      debris.add(person);
    }
    debris.visible = false;
    this.scene.add(debris);

    const label = document.createElement('div');
    label.className = 'cargo';
    label.textContent = ship.cargo.kind === 'oil' ? '🛢' : ship.cargo.kind === 'part' ? '🔧' : '👶';
    this.labelsHost.appendChild(label);

    for (const part of parts) {
      part.castShadow = true;
      part.receiveShadow = true;
    }
    this.scene.add(group);
    return { group, body, parts, hullMat, flag, ring, debris, label, silhouette: false, lastHit: -1, seed: this.vrng.next() * 10, labelLit: null };
  }

  disposeViews() {
    const geometries = new Set();
    const materials = new Set();
    const collect = mesh => {
      if (!mesh.isMesh) return;
      geometries.add(mesh.geometry);
      // Fog can temporarily put the renderer's shared silhouette on this mesh.
      materials.add(mesh.userData.mat ?? mesh.material);
    };
    for (const v of this.views.values()) {
      v.group.traverse(collect);
      v.debris.traverse(collect);
      this.scene.remove(v.group, v.debris);
      v.label.remove();
    }
    this.views.clear();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) if (!isSharedSurface(material)) material.dispose();
  }

  setWorld(world) {
    if (this.world !== world) this.world = world;
    this.disposeViews();
  }

  project(x, y, z) {
    this.tmpV.set(x, y, z).project(this.camera);
    return { x: (this.tmpV.x * 0.5 + 0.5) * this.width, y: (-this.tmpV.y * 0.5 + 0.5) * this.height,
      visible: this.tmpV.z > -1 && this.tmpV.z < 1 && Math.abs(this.tmpV.x) < 1.1 && Math.abs(this.tmpV.y) < 1.1 };
  }

  // ---- per-frame ----
  render(world, realDt, clock, beamViewPitch = null, expedition = null, outside = false, survival = null, carried = null, assistant = null, viewPose = null, paused = false) {
    if (this.world !== world) this.setWorld(world);
    if (this.dispatchBoard) this.dispatchBoard.visible = !outside && (viewPose ?? world.keeper).floorPos < 2.25;
    realDt=renderedDelta(this,realDt,clock,this.frameInterval || 0,paused);
    if (realDt<0) return;
    this.performanceDebugger?.beginRender();
    this.motionClock = (this.motionClock ?? 0) + realDt;
    this.updateCamera(viewPose ?? (outside ? expedition.camera() : world.keeper));
    if (this.worldVisibility) this.worldVisibility.expedition=expedition;
    this.effectMonitor=beamViewPitch!==null;
    const graphics = this.shaderManager.options;
    updateMarineWeather(THREE,this.environment,expedition?.weather,realDt,this.motionClock,
      graphics.weather!==false,this.bob ?? 1);
    setCoastalWetness(this.environment.rain);
    if (outside && expedition.afloat && this.bob > 0) {
      const motion = (0.025 + (expedition.weather?.strength ?? 0) * 0.035) * this.bob;
      this.camera.rotation.z = Math.sin(this.motionClock * 2) * motion * 0.38;
      this.camera.updateMatrixWorld();
    }
    this.updateLeadingLights?.(expedition,this.motionClock,outside || beamViewPitch!==null);
    this.expeditionView?.update(expedition);
    this.expeditionView?.applyFittingView?.(this.camera);
    if(this.survivalView){
      this.survivalView.motionScale=this.bob??1;
      this.survivalView.impactEffects=graphics.particles;
    }
    this.ocean?.setBelowShadow?.(survival?.belowShadow);
    this.survivalView?.update(survival, this.camera, carried, beamViewPitch === null && !viewPose?.watchShot, !outside || !expedition.afloat);
    if (this.performanceDebugger?.enabled) {
      const island=survival?.islandThreats, mob=island?.activeActor;
      const active=mob && mob.stage!=='defeated' ? 1 : 0;
      const simplified=active && island.distantPatrol ? 1 : 0;
      this.simulationStats={
        full:(survival?.enemies.filter(m=>m.stage!=='defeated').length??0)+active-simplified,
        simplified,
        discrete:(island?.actors.size??0)-active+Object.keys(this.crew??{}).length,
      };
    }
    this.assistantView?.update(assistant, clock, this.camera.position);
    const morning = expedition?.morning ?? false;
    const story=expedition?.awakeningCampaign?.story;
    const riseWatch=Number.isFinite(viewPose?.watchRise);
    const awakeningDawn=morning && outside && story?.awakened && !story.ending && !story.run &&
      (riseWatch || story.rise<1 || expedition.elapsed<55);
    const surfaceRise=awakeningDawn && (riseWatch || story.rise<1) ? story.rise : -1;
    if (this.ambient && (this.morningLighting !== morning || this.lastVisualWeather!==graphics.weather ||
        this.awakeningDawn!==awakeningDawn ||
        clock - (this.lightingAt ?? -Infinity) > 0.18)) {
      this.lightingAt = clock;
      this.lastVisualWeather=graphics.weather;
      this.awakeningDawn=awakeningDawn;
      this.setMorningLighting(morning, expedition?.elapsed ?? 0, this.environment.windStrength);
      if(awakeningDawn) {
        const env=this.environment;
        const clear=riseWatch || story.rise<1 ? 1 : 1-THREE.MathUtils.smoothstep(expedition.elapsed,30,55);
        env.fogNear=THREE.MathUtils.lerp(env.fogNear,36,clear);
        env.fogFar=THREE.MathUtils.lerp(env.fogFar,258,clear);
        env.horizon.lerp(this.hue('#839ca8'),.69*clear);
        env.fogColor.copy(env.horizon).multiplyScalar(.82);
        env.deep.lerp(this.hue('#184253'),.55*clear);
        this.scene.background.copy(env.horizon).multiplyScalar(.92);
        this.scene.fog.color.copy(env.fogColor);
        this.scene.fog.near=env.fogNear;this.scene.fog.far=env.fogFar;
      }
    }
    if (!morning) this.updateBeam(world, clock);
    else {
      this.beamMesh.visible = false;
      this.volumeMesh.visible = false;
      this.spot.visible = false;
      this.lampPoint.visible = false;
      this.lampMat.emissiveIntensity = 0;
      if (this.lampGlow) this.lampGlow.material.opacity = 0.10;
      if(this.galleryGlass)this.galleryGlass.emissiveIntensity=0;
    }
    this.updateCreatures(world, realDt, clock);
    if (graphics.particles) this.updateSmoke(world, clock);
    if (graphics.fog && clock - (this.fogAt ?? -Infinity) >= 0.040) {
      const elapsed = Math.min(0.1, clock - (this.fogAt ?? (clock - realDt)));
      this.fogAt = clock;
      this.updateFog(world, realDt ? elapsed : 0, clock);
    }
    if (graphics.particles) this.updateStreaks(world, realDt);
    this.updateShips(world, clock);
    this.winchCrank.rotation.y = -world.lighthouse.windAcc;
    if (this.layout) updateTowerStock(this, { oil: world.beam.storage, boards: world.lighthouse.boards, wicks: world.lighthouse.wicks }, world.lighthouse.w);
    const env = this.environment;
    if(this.worldSettings?.reducedFlashes || this.quality==='exam') env.lightning=0;
    if (this.coastReflection) {
      this.scene.environment = graphics.reflections ? (env.night > .55 ? this.coastReflection.afterDark : this.coastReflection.daylight) : null;
    }
    if (graphics.sky) {
      this.sky?.setTime(clock);
      this.sky?.update(env);
    }
    if (this.ocean) {
      const origin = this.layout?.beamOrigin ?? CONFIG.beam.origin;
      const beamY = this.layout?.beamY ?? CONFIG.render.lighthouseHeight;
      this.oceanLamp ??= new THREE.Vector3();
      this.oceanLamp.set(origin.x, beamY, origin.z);
      this.ocean.update({
        time: clock,
        awakeningRise:surfaceRise,
        storm: env.storm,
        rain: env.rain,
        lightning: env.lightning,
        drift: env.drift,
        night: env.night,
        cloud: env.cloud,
        ground: env.ground,
        moonDir: env.moonDir,
        sunDir: env.sunDir,
        sunColor: env.sunColor,
        sunGlow: env.sunGlow,
        skyZenith: env.zenith,
        skyHorizon: env.horizon,
        deep: env.deep,
        shallow: env.shallow,
        foam: env.foam,
        fogColor: env.fogColor,
        fogNear: env.fogNear,
        fogFar: env.fogFar,
        lampPos: this.oceanLamp,
        lampOn: world.beam.lampOn && !morning ? 1 : 0,
        islands: this.oceanIslands(),
        boat: expedition ? this.expeditionView.boat : null,
        vessel: expedition?.boat,
        // The hull displaces water even when the player disables camera sway.
        motion: 1,
        deckLamp: this.expeditionView?.workLamp,
        boatWaterline: this.expeditionView?.waterline,
        hullSections: this.expeditionView?.hullSections,
      });
      if(graphics.richWater && this.expeditionView?.wake) this.expeditionView.wake.visible=false;
      const water=this.ocean.uniforms;
      this.bowShaft.mesh.visible=graphics.volume && water.uDeckRange.value>0;
      if(this.bowShaft.mesh.visible) {
        const origin=water.uDeckOrigin.value,axis=water.uDeckAxis.value;
        const flat=Math.max(.001,Math.hypot(axis.x,axis.z));
        this.bowShaft.mesh.material.opacity=.16;
        this.bowShaft.update(origin.x,origin.y,origin.z,axis.x/flat,axis.z/flat,.40,.19,axis.y/flat,
          water.uDeckRange.value,.14,.40+.62*env.night,env,this.motionClock,graphics.profile ?? graphics.tier);
      }
    }
    if (this.roomFill) {
      const floor = clamp(Math.floor((this.camera.position.y - CONFIG.keeper.eyeHeight -
        this.layout.floorBase + .05) / this.layout.floorRise), 0, this.layout.floorCount - 1);
      this.windowDirection??=new THREE.Vector3();
      this.windowDirection.copy(env.sunDir).lerp(env.moonDir,env.night).normalize();
      const direction=this.windowDirection;
      const windows=towerWindowAngles[floor];
      let angle=-.73;
      if(windows){
        const [a,b]=windows;
        const left=Math.sin(a)*direction.x+Math.cos(a)*direction.z;
        const right=Math.sin(b)*direction.x+Math.cos(b)*direction.z;
        angle=left>right?a:b;
      }
      this.windowNormal??=new THREE.Vector2();
      const normal=this.windowNormal.set(Math.sin(angle),Math.cos(angle));
      const windowY=this.layout.floorBase+floor*this.layout.floorRise+1.98;
      const radius=towerWallRadius(windowY)-.24;
      this.roomFill.position.set(normal.x*(radius-.32),windowY,normal.y*(radius-.32));
      this.roomFill.visible = !outside;
      this.roomFill.color.copy(this.hue(env.night>.7?'#8eb8df':'#b8d5e0'));
      this.roomFill.intensity = (8.2-3.1*env.night)*(1-.38*env.storm);
      this.windowCentre??=new THREE.Vector3();
      this.windowCentre.set(normal.x*radius,windowY,normal.y*radius);
      const incident=normal.x*direction.x+normal.y*direction.z;
      this.windowStrength=!outside && windows && graphics.ao && graphics.volume && graphics.lights ?
        Math.max(0,incident)*(.53-.38*env.night)*(1-.7*env.storm) : 0;
      if(this.windowGlassGlow){
        this.windowGlassGlow.color.copy(outside?this.hue('#ffc484'):env.horizon);
        this.windowGlassGlow.opacity=outside ? .18+.36*env.night : .075;
      }
    }
    if (this.volumeMesh?.material) this.volumeMesh.material.opacity = outside ? .41 : .13;
    if (this.volumeMesh) this.volumeMesh.visible = this.volumeMesh.visible && graphics.volume;
    this.shaderManager.updateLights(this,world,expedition);
    const indoors=!outside || Boolean(expedition?.location().indoor);
    this.rain?.update(this.camera.position,expedition?.weather,this.motionClock,
      graphics.particles && graphics.weather!==false && !indoors,this.budget.worldScale,this.drawDistances,
      env,expedition?.motionScale===0 ? null : expedition?.boat,this.ocean?.uniforms,this.spot);
    this.harborArt?.update(this.camera.position,clock,this.crew ?? {},graphics.shading==='basic' ? 'off' : graphics.tier,
      1-env.night,this.detailControls,expedition?.stationPower?.reserveCharge>0);
    this.lightRig.update(this.camera.position,graphics.lights);
    if (beamViewPitch !== null) {
      const feedHz = this.quality === 'low' ? 12 : this.quality === 'medium' ? 18 : 24;
      if (this.consoleTarget.material !== this.consoleFeedMaterial || clock - (this.feedAt ?? -Infinity) >= 1 / feedHz) {
        this.renderConsoleFeed(world.beam, beamViewPitch);
        this.feedAt = clock;
      }
      this.consoleTarget.material = this.consoleFeedMaterial;
    } else {
      this.consoleTarget.material = this.consoleIdleMaterial;
    }
    this.towerRendering?.apply(this.camera, !outside, this.detailQuality,this.detailControls);
    this.updateTidalRocks?.(this.camera);
    const movingCasters = Boolean(survival?.enemies?.length || survival?.islandThreats?.visible?.length ||
      (outside && expedition.afloat && !expedition.boat.mooredAt));
    this.scheduleSunShadows(clock, movingCasters, outside);
    if (!this.post) {
      this.gl.render(this.scene, this.camera);
      return;
    }
    this.post.render(this.scene, this.camera, {
      shaft:outside && ['high','ultra','cinematic'].includes(graphics.profile) ? this.lanternShaft : null,
      exposure: env.exposure*(graphics.cinematic ? (indoors?1.04:1-.23*env.night) : 1),
      time: clock,
      night: env.night,
      damage: this.damageLevel(survival),
      vignette: morning ? 0.37 : 0.45,
      interior: indoors,
      fogColor: env.fogColor,
      storm:env.storm,
      focusDistance:beamViewPitch!==null ? 2.2 : paused ? 4.5 : 0,
      windowStrength:this.windowStrength, windowCentre:this.windowCentre, windowDirection:this.windowDirection, windowNormal:this.windowNormal,
      windowColor:env.sunColor,
    });
  }

  scheduleSunShadows(clock, movingCasters, outside) {
    const shadow = this.gl.shadowMap;
    if (!shadow?.enabled) return;
    const eye = this.camera.position;
    const shift = this.shadowEye ? this.shadowEye.distanceToSquared(eye) : Infinity;
    const distance=this.drawDistances?.shadows??100,range=Math.min(38,distance);
    const switched = this.shadowOutside !== outside || this.shadowRange!==range || shift > 9;
    const moving = movingCasters || shift > .01;
    // At rest the sky direction updates every 180 ms. Reuse its depth map between updates.
    const profile=this.shaderManager?.options?.profile ?? this.quality;
    const fineShadows = profile==='ultra' || profile==='cinematic';
    const actionPeriod = fineShadows ? .033 : profile === 'high' ? .050 : .083;
    const period = moving ? actionPeriod : fineShadows ? .10 : .18;
    const previous = this.shadowAt ?? -Infinity;
    if (!switched && clock >= previous && clock - previous < period) return;
    // Crop the receiver region in light space. Casters on the same light ray
    // remain in the depth pass even when they are behind the viewing camera.
    const light=this.sun;
    if (light?.shadow && this.shadowRange!==range) {
      const c=light.shadow.camera;
      c.left=c.bottom=-range;c.right=range;c.top=range*44/38;
      c.updateProjectionMatrix();this.shadowRange=range;
    }
    if (light) {
      // The authored map contains the tower, its stairs, quay and foreground
      // rocks. Preserve that light-space projection when viewing the home coast.
      // A narrower user range and a landing on another island follow the player.
      const shoreDistance=Math.hypot(eye.x,eye.z);
      const voyage=this.worldVisibility?.expedition;
      const ashoreElsewhere=outside && voyage && !voyage.afloat && voyage.player.zone!=='home';
      let home=range===38 && !ashoreElsewhere && shoreDistance<=38;
      if(!home && range===38 && !ashoreElsewhere && shoreDistance<=distance){
        this.shadowHomeBounds??=new THREE.Sphere(new THREE.Vector3(0,6,0),38);
        this.shadowProjection??=new THREE.Matrix4();
        this.shadowFrustum??=new THREE.Frustum();
        this.shadowProjection.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse);
        this.shadowFrustum.setFromProjectionMatrix(this.shadowProjection);
        home=this.shadowFrustum.intersectsSphere(this.shadowHomeBounds);
      }
      const target=light.target.position;
      this.sunOffset??=new THREE.Vector3();
      if(home)this.sunOffset.set(0,6,0);
      else if(profile==='cinematic'){
        // Anchor the map to its texel grid on the two light-space axes.
        this.shadowForward??=new THREE.Vector3();
        this.shadowRight??=new THREE.Vector3();
        this.shadowUp??=new THREE.Vector3();
        const forward=this.shadowForward.subVectors(light.position,target).normalize();
        const right=this.shadowRight.set(forward.z,0,-forward.x).normalize();
        const up=this.shadowUp.crossVectors(forward,right);
        const dx=2*range/light.shadow.mapSize.x,dy=(range+range*44/38)/light.shadow.mapSize.y;
        const x=eye.dot(right),y=eye.dot(up);
        this.sunOffset.copy(eye).addScaledVector(right,Math.round(x/dx)*dx-x).addScaledVector(up,Math.round(y/dy)*dy-y);
      }else this.sunOffset.set(Math.round(eye.x),Math.round(eye.y),Math.round(eye.z));
      this.sunOffset.sub(target);
      if(this.sunOffset.lengthSq()>0){
        target.add(this.sunOffset);light.position.add(this.sunOffset);
        light.target.updateMatrixWorld();light.updateMatrixWorld();
      }
    }
    this.shadowEye ??= new THREE.Vector3();
    this.shadowEye.copy(eye);
    this.shadowOutside = outside;
    this.shadowAt = clock;
    shadow.needsUpdate = true;
  }

  oceanIslands() {
    const islands=this.expeditionView?.streaming?.layout ?? this.expeditionView?.lastIslands;
    if (this._oceanIslands && this._oceanLayout===islands) return this._oceanIslands;
    this._oceanLayout=islands;
    const list=this._oceanIslands=[{x:0,z:0,radius:8}];
    for (const island of islands??[]) {
      if (list.length >= 5) break;
      list.push(island);
    }
    return list;
  }

  damageLevel(survival) {
    const health = survival?.health ?? survival?.stats?.health;
    if (!Number.isFinite(health)) return 0;
    return clamp(1 - health / 45, 0, 1) * 0.9;
  }

  hue(hex) {
    if (!this._hues) this._hues = new Map();
    let color = this._hues.get(hex);
    if (!color) { color = new THREE.Color(hex); this._hues.set(hex, color); }
    return color;
  }

  makeEnvironment() {
    return {
      sunDir: new THREE.Vector3(-0.5, 0.4, -0.75).normalize(),
      moonDir: new THREE.Vector3(0.42, 0.55, 0.72).normalize(),
      zenith: new THREE.Color('#4f7ea6'),
      horizon: new THREE.Color('#c9d6d4'),
      ground: new THREE.Color('#32444b'),
      sunColor: new THREE.Color('#ffe6bd'),
      deep: new THREE.Color(palette.deep),
      shallow: new THREE.Color(palette.sea),
      foam: new THREE.Color('#b6c8c0'),
      fogColor: new THREE.Color('#8fa6aa'),
      night: 0,
      storm: 0,
      cloud: 0.42,
      exposure: 1,
      fogNear: 40,
      fogFar: 180,
    };
  }

  setMorningLighting(morning, elapsed = 0, wind = 0) {
    const env=this.environment, mix=THREE.MathUtils.lerp, ease=THREE.MathUtils.smoothstep;
    const storm=this.shaderManager?.options?.weather===false?0:clamp(wind,0,1);
    const dusk=ease(elapsed,247,351);
    const dawn=(1-ease(elapsed,0,55))*Number(morning);
    let night=ease(elapsed,335,385);
    if(this.morningLighting!==morning){
      this.shadowAt=-Infinity;
      this.earlyNight=!morning && elapsed<335?{elapsed,night:env.night}:null;
    }
    if(!morning && this.earlyNight)night=mix(this.earlyNight.night,1,ease(elapsed-this.earlyNight.elapsed,0,27));
    if(!morning && !this.earlyNight && elapsed<335)night=1;
    this.morningLighting=morning;
    const warm=clamp(dusk*(1-night)+.47*dawn,0,1);
    const day=1-night;
    env.sunDir.set(-.84-.18*dusk,.53-.49*dusk-.24*dawn-.28*night,.34-.16*dusk).normalize();
    env.night=night;
    env.storm=storm;
    env.sunGlow=(1-storm*.68)*(1-night);
    env.cloud=clamp(.42+.24*warm+.57*storm-.13*night,.18,1);
    env.zenith.set('#326080').lerp(this.hue('#50557a'),warm).lerp(this.hue('#101f29'),night);
    env.horizon.set('#aac6ca').lerp(this.hue('#ffa467'),warm).lerp(this.hue('#526d7c'),night);
    env.ground.set('#40514c').lerp(this.hue('#0d1d23'),night);
    env.sunColor.set('#ffefd2').lerp(this.hue('#ffac69'),warm).lerp(this.hue('#b6d2f3'),night);
    env.zenith.lerp(this.hue('#2a3a44'),storm*(.70-.49*night));
    env.horizon.lerp(this.hue('#708890'),storm*(.80-.65*night));
    env.sunColor.lerp(this.hue('#c3d6e0'),storm*.67);
    env.deep.set('#163341').lerp(this.hue('#234554'),warm*.35).lerp(this.hue('#0f2330'),night);
    env.shallow.set('#426b6c').lerp(this.hue('#566d61'),warm*.5).lerp(this.hue('#2b4149'),night);
    env.foam.set('#d1ded7').lerp(this.hue('#8daeb9'),night);
    env.exposure=(1.03+.25*night+.04*storm)*(this.exposure??1);
    env.fogNear=mix(32,23,night)-storm*10;
    env.fogFar=mix(269,CONFIG.render.sceneFogFar,night)-storm*(104-66*night);
    env.fogColor.copy(env.horizon).multiplyScalar(.82);
    this.ambient.intensity=(1.07-.27*night-.19*warm)*(1-.24*storm);
    this.ambient.color.set('#ccdee5').lerp(this.hue('#b0bfd8'),warm*.72).lerp(this.hue('#9ab6c5'),night);
    this.ambient.groundColor.set('#68746e').lerp(this.hue('#54626a'),night);
    this.sun.intensity=(2.95*day+.70*night-.67*warm)*(1-storm*.61);
    this.sun.color.set('#fff0d6').lerp(this.hue('#ffac66'),warm).lerp(this.hue('#afcbea'),night);
    this.sun.position.copy(env.sunDir).lerp(env.moonDir,ease(night,.28,.90)).normalize().multiplyScalar(110).add(this.sun.target.position);
    for(const light of this.wallLights){
      light.userData.nightIntensity??=light.intensity;
      const task=light.userData.workFloor!==undefined;
      light.intensity=light.userData.nightIntensity*((task ? 1.05 : .50)+warm*.24+(task ? .23 : .61)*night);
    }

    this.scene.background.copy(env.horizon).multiplyScalar(0.92);
    this.scene.fog.color.copy(env.fogColor);
    this.scene.fog.near = env.fogNear;
    this.scene.fog.far = env.fogFar;
  }

  prepareConsoleFeed(beam, inside, collectPrograms) {
    // The operator's display has a linear framebuffer. Its shoreline, ocean and
    // two-sided night beam therefore use different programs from the main view.
    // Draw the real feed on the loading screen to initialize vertex buffers and
    // textures as well. The title may be showing daylight while the lamp is lit.
    const surfaceVisible=this.beamMesh.visible,volumeVisible=this.volumeMesh.visible;
    try {
      this.beamMesh.visible=true;
      this.volumeMesh.visible=this.shaderManager.options.volume;
      this.renderConsoleFeed(beam,CONFIG.camera.beamView.pitch,collectPrograms);
    } finally {
      this.beamMesh.visible=surfaceVisible;
      this.volumeMesh.visible=volumeVisible;
      this.towerRendering?.apply(this.camera,inside,this.detailQuality,this.detailControls);
    }
  }

  renderConsoleFeed(beam, pitch, collectPrograms) {
    this.updateBeamCamera(beam, pitch);
    const target = this.gl.getRenderTarget();
    const wasVisible = this.consoleTarget.visible;
    const hands = this.survivalView?.hands, handsVisible = hands?.visible;
    if (hands) hands.visible = false;
    // The monitor samples this target, so exclude it from its own render pass.
    this.consoleTarget.visible = false;
    const shadowMap = this.gl.shadowMap;
    const autoShadows = shadowMap?.autoUpdate, updateShadows = shadowMap?.needsUpdate;
    const fillVisible = this.roomFill?.visible;
    const beamMaterial = this.volumeMesh?.material, opacity = beamMaterial?.opacity;
    try {
      if (this.roomFill) this.roomFill.visible = false;
      this.harborArt?.beginWorkerView?.(this.beamCamera.position);
      this.survivalView?.beginEnemyView?.(this.beamCamera);
      this.lightRig.update(this.beamCamera.position,this.shaderManager.options.lights);
      if (beamMaterial) beamMaterial.opacity = .22;
      this.towerRendering?.apply(this.beamCamera, false, this.detailQuality,this.detailControls);
      this.expeditionView?.applyFittingView?.(this.beamCamera);
      if (shadowMap) {
        shadowMap.autoUpdate = false;
        shadowMap.needsUpdate = false;
      }
      this.gl.setRenderTarget(this.consoleFeedTarget);
      if(collectPrograms)collectPrograms();
      else this.gl.render(this.scene, this.beamCamera);
    } finally {
      this.survivalView?.endEnemyView?.();
      this.harborArt?.endWorkerView?.();
      if (shadowMap) {
        shadowMap.autoUpdate = autoShadows;
        shadowMap.needsUpdate = updateShadows;
      }
      if (this.roomFill) this.roomFill.visible = fillVisible;
      this.lightRig.update(this.camera.position,this.shaderManager.options.lights);
      if (beamMaterial) beamMaterial.opacity = opacity;
      this.gl.setRenderTarget(target);
      this.expeditionView?.applyFittingView?.(this.camera);
      this.consoleTarget.visible = wasVisible;
      if (hands) hands.visible = handsVisible;
    }
  }

  updateBeam(world, clock) {
    const R = CONFIG.render, beam = world.beam, on = beam.lampOn;
    // a smoking wick makes the lamp flicker
    const flicker = (world.lighthouse.smoking ? 0.55 + 0.45 * Math.abs(Math.sin(clock * 23) * Math.sin(clock * 7.3 + 1)) : 1) * world.lighthouse.serviceK;
    this.beamMesh.visible = on;
    this.volumeMesh.visible = on;
    this.spot.visible = on;
    this.lampPoint.visible = on;
    this.lampMat.emissiveIntensity = on ? 3.8 * flicker : 0;
    this.spot.intensity = R.spotIntensity * flicker * 3.8;
    this.lampPoint.intensity = R.lampPointIntensity * flicker * (this.towerKit ? 0.36 : 1);
    this.lampPoint.distance = this.towerKit ? 12 : R.lampPointDistance;
    this.lampMat.color.set(on ? R.colors.lamp : '#555048');
    if (this.lampGlow) {
      const source=beam.cfg.origin,eye=this.camera.position;
      const dx=eye.x-source.x,dz=eye.z-source.z;
      const facing=Math.max(0,(dx*Math.cos(beam.angle)+dz*Math.sin(beam.angle))/Math.max(.01,Math.hypot(dx,dz)));
      this.lampGlow.position.set(source.x,this.layout?.beamY ?? R.lighthouseHeight,source.z);
      // Keep the glass ridges readable within arm's reach of the burner.
      const exterior=THREE.MathUtils.smoothstep(eye.distanceTo(this.lampGlow.position),2,7);
      this.lampGlow.scale.setScalar(2.2+2.6*exterior);
      this.lampGlow.material.opacity=on ? (.18+.13*exterior+.47*facing**4)*flicker : 0;
    }
    if(this.galleryGlass)this.galleryGlass.emissiveIntensity=on ?
      flicker*THREE.MathUtils.smoothstep(this.camera.position.distanceTo(this.spot.position),5,16)*2.15 : 0;
    if (!on) return;

    const o = beam.cfg.origin, maxR = beam.baseRange(), half = beam.halfAngle;
    const N = CONFIG.beam.rayCount - 1, M = R.beamSteps;
    const pos = this.beamGeo.attributes.position.array, col = this.beamGeo.attributes.color.array;
    const fog = world.fog, c = this.beamColor;
    let minReach = Infinity;
    for (let i = 0; i <= N; i++) {
      const u = i / N, a = beam.rayAngle(i), end = beam.rays[i];
      const ca = Math.cos(a), sa = Math.sin(a);
      const edge = THREE.MathUtils.smoothstep(Math.min(u,1-u),0,R.beamEdgeSoftness);
      minReach = Math.min(minReach, end);
      for (let j = 0; j <= M; j++) {
        const r = (end * j) / M, k = i * (M + 1) + j;
        const x = o.x + ca * r, z = o.z + sa * r;
        pos[k * 3] = x; pos[k * 3 + 1] = 0; pos[k * 3 + 2] = z;
        const t = r / maxR;
        const tip = clamp((end - r) / R.beamTipFade, 0, 1);
        const dense = fog.isDense(x, z) ? R.beamDenseOpacity : 1;
        // Keep a weak navigational cue in the inner sector. The bright
        // receiver starts where the lower half of the cone reaches sea level.
        const pool=THREE.MathUtils.smoothstep(t,.48,.83);
        const alpha=R.beamAlpha*(.27+pool*1.36)*(1-.32*t*t)*edge*tip*dense*flicker;
        col[k * 4] = c.r; col[k * 4 + 1] = c.g; col[k * 4 + 2] = c.b; col[k * 4 + 3] = alpha;
      }
    }
    this.beamGeo.attributes.position.needsUpdate = true;
    this.beamGeo.attributes.color.needsUpdate = true;

    const H=this.layout?.beamY ?? R.lighthouseHeight;
    const options=this.shaderManager.options;
    if(options.volume) this.lanternShaft.update(o.x,H,o.z,Math.cos(beam.angle),Math.sin(beam.angle),
      Math.tan(half),H*.52/maxR,-H*.84/maxR,maxR,2.95,flicker,this.environment,clock,options.profile ?? options.tier,beam.rays);

    // The spotlight only reaches as far as the shortest ray, so it never lights water past the fog.
    const reach = Math.max(1, minReach);
    const tx = o.x + Math.cos(beam.angle) * reach * .91, tz = o.z + Math.sin(beam.angle) * reach * .91;
    this.spot.target.position.set(tx, 0, tz);
    this.spot.target.updateMatrixWorld();
    this.spot.angle = half;
    this.spot.penumbra=.62;
    this.spot.distance = Math.hypot(reach, H) * 1.05;
  }

  effectInRange(x,z,range) {
    const p=this.camera.position;
    if ((p.x-x)**2+(p.z-z)**2<=range*range) return true;
    const origin=this.layout?.beamOrigin??CONFIG.beam.origin;
    return this.effectMonitor && (origin.x-x)**2+(origin.z-z)**2<=range*range;
  }

  updateFog(world, dt, clock) {
    const fog = world.fog, R = CONFIG.render, rate = this.fogInit ? Math.min(1, dt * R.fogFadeRate) : 1;
    this.fogInit = true;
    if (this.environment?.drift) this.fogDrift.copy(this.environment.drift).multiplyScalar(3.2);
    for (let i = 0; i < fog.cells.length; i++) this.fogDensity[i] += (fog.cells[i] - this.fogDensity[i]) * rate;
    for (const layer of this.fogLayers) {
      const L = layer.cfg;
      const env = this.environment;
      if (env) layer.mesh.material.color.copy(env.fogColor);
      layer.mesh.material.opacity = L.opacity * (.81+.24*(env?.rain??0)) * (1 - 0.45 * (env?.night ?? 0));
      const upper=L.y>1;
      let drawn=0;
      for (let r = 0; r < fog.rows; r++) {
        for (let c = 0; c < fog.cols; c++) {
          const i = r * fog.cols + c, d = this.fogDensity[i], p = fog.cellCenter(c, r), s = this.fogSeeds[i];
          if (d<.01 || !this.effectInRange(p.x,p.z,(this.drawDistances?.atmosphere??Infinity)+L.size+1)) continue;
          this.dummy.position.set(p.x + Math.sin(clock * 0.3 + s) * 0.8, L.y + Math.sin(clock * 0.5 + s) * 0.2, p.z + Math.cos(clock * 0.25 + s) * 0.8);
          const sc = d < 0.01 ? 0 : L.size * (0.5 + 0.5 * d) * (0.9 + 0.1 * Math.sin(clock * 0.7 + s * 2));
          if(upper) {
            const facing=Math.atan2(this.camera.position.x-p.x,this.camera.position.z-p.z);
            this.dummy.rotation.set(.74,facing+.17*Math.sin(s),0,'YXZ');
            this.dummy.scale.set(sc,1,sc*.42);
          } else {
            this.dummy.rotation.set(0,s+clock*L.spin,0,'YXZ');
            this.dummy.scale.set(sc,1,sc);
          }
          this.dummy.updateMatrix();
          layer.mesh.setMatrixAt(drawn++, this.dummy.matrix);
        }
      }
      layer.mesh.count=drawn;
      layer.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  updateStreaks(world, dt) {
    const R = CONFIG.render, pos = this.streakGeo.attributes.position.array, col = this.streakGeo.attributes.color.array;
    const hw = CONFIG.map.width / 2, hd = CONFIG.map.depth / 2, c = this.streakColor;
    let drawn=0;
    this.streaks.forEach(s => {
      const cur = world.currentAt(s.x, s.z, this.tmpCur);
      s.x += cur.x * R.streakSpeed * dt;
      s.z += cur.z * R.streakSpeed * dt;
      s.age += dt;
      if (s.age > s.life || s.x < -hw || s.x > hw || s.z < -hd || s.z > hd) this.respawnStreak(s);
      if (!this.effectInRange(s.x,s.z,(this.drawDistances?.particles??Infinity)+R.streakLength*2)) return;
      const i=drawn++;
      const strength = Math.hypot(cur.x, cur.z);
      const len = R.streakLength * (0.4 + strength);
      const nx = strength > 0 ? cur.x / strength : 0, nz = strength > 0 ? cur.z / strength : 0;
      const tx = clamp(s.x - nx * len, -hw, hw), tz = clamp(s.z - nz * len, -hd, hd);
      const fade = Math.sin(Math.PI * clamp(s.age / s.life, 0, 1)) * R.streakBrightness * (0.35 + 0.65 * strength);
      pos[i * 6] = s.x; pos[i * 6 + 1] = 0; pos[i * 6 + 2] = s.z;
      pos[i * 6 + 3] = tx; pos[i * 6 + 4] = 0; pos[i * 6 + 5] = tz;
      col[i * 6] = c.r * fade; col[i * 6 + 1] = c.g * fade; col[i * 6 + 2] = c.b * fade;
      col[i * 6 + 3] = 0; col[i * 6 + 4] = 0; col[i * 6 + 5] = 0;
    });
    this.streakGeo.setDrawRange(0,drawn*2);
    this.streakGeo.attributes.position.needsUpdate = true;
    this.streakGeo.attributes.color.needsUpdate = true;
  }

  updateShips(world, clock) {
    const R = CONFIG.render, t = world.time, P = CONFIG.port;
    for (const ship of world.ships.ships) {
      if (ship.state === STATE.IN_FOG) continue;
      let v = this.views.get(ship.id);
      if (!v) { v = this.makeShipView(ship); this.views.set(ship.id, v); }
      const g = v.group, atSea = ship.state === STATE.DRIFT || ship.state === STATE.GUIDED;

      g.position.set(ship.x, Math.sin(clock * 2 + v.seed) * 0.06, ship.z);
      g.rotation.set(0, -ship.heading, 0);
      v.body.rotation.set(Math.sin(clock * 1.6 + v.seed) * 0.05, 0, 0);
      v.body.position.y = 0;
      v.flag.rotation.y = Math.sin(clock * 6 + v.seed) * 0.25;
      let scale = clamp((t - ship.spawnTime) / R.shipSpawnFade, 0, 1);
      g.visible = true;
      v.ring.visible = ship.state === STATE.GUIDED;
      v.ring.material.opacity = 0.35 + 0.25 * Math.sin(clock * 5);

      if (ship.state === STATE.RESCUED) {
        const k = clamp((t - ship.endTime) / R.rescueAnim, 0, 1);
        g.position.x += (P.x - ship.x) * k;
        g.position.z += (P.z - ship.z) * k;
        scale = 1 - k;
        g.visible = k < 1;
      } else if (ship.state === STATE.WRECKED) {
        const k = clamp((t - ship.endTime) / R.wreckAnim, 0, 1);
        v.body.rotation.x = k * 0.9;
        v.body.position.y = -k * 1.6;
        g.visible = k < 1;
        if (!v.debris.visible) {
          v.debris.visible = true;
          v.debris.position.set(ship.x, 0, ship.z);
          v.debris.rotation.y = -ship.heading;
        }
      }
      if (v.debris.visible) v.debris.position.y = Math.sin(clock * 1.8 + v.seed) * 0.05;
      g.scale.setScalar(Math.max(0.001, scale));

      // silhouettes in dense fog
      const sil = atSea && world.fog.isDense(ship.x, ship.z);
      if (sil !== v.silhouette) {
        v.silhouette = sil;
        for (const m of v.parts) m.material = sil ? this.silhouetteMat : m.userData.mat;
      }
      // hit flash
      const sinceHit = t - ship.lastHitTime;
      const flash = ship.lastHitTime >= 0 && sinceHit < R.hitFlash ? 1 - sinceHit / R.hitFlash : 0;
      v.hullMat.emissive.setRGB(flash * 0.9, flash * 0.2, flash * 0.1);
      if (ship.lastHitTime !== v.lastHit && ship.lastHitTime >= 0) {
        v.lastHit = ship.lastHitTime;
        v.label.classList.remove('hit');
        void v.label.offsetWidth;
        v.label.classList.add('hit');
      }

      // cargo icon
      if (atSea && scale > 0.2) {
        const s = this.project(ship.x, R.labelHeight, ship.z);
        v.label.style.display = s.visible ? '' : 'none';
        v.label.style.transform = `translate(${(s.x - 13).toFixed(1)}px, ${(s.y - 30).toFixed(1)}px)`;
        const lit = ship.state === STATE.GUIDED;
        if (lit !== v.labelLit) { v.labelLit = lit; v.label.classList.toggle('lit', lit); }
      } else {
        v.label.style.display = 'none';
      }
    }
  }
}

// ============================================================================
// HUD (reads world state only)
// ============================================================================
function carryName(item) {
  if (!item) return 'пусто';
  if (item.container === 'barrel') return 'бочка';
  if (item.container === 'canister') return 'канистра';
  return RESOURCE_NAMES[item.kind];
}

function fmtLiters(v, alwaysDecimal) {
  const r = Math.round(v * 10) / 10;
  if (!alwaysDecimal && Number.isInteger(r)) return `${r} л`;
  return `${r.toFixed(1).replace('.', ',')} л`;
}

function fmtCoins(value) {
  const last = value % 10, teens = value % 100 >= 11 && value % 100 <= 14;
  const word = teens || last === 0 || last > 4 ? 'монет' : last === 1 ? 'монета' : 'монеты';
  return value + ' ' + word;
}

class HUD {
  constructor(actions) {
    const $ = (id) => document.getElementById(id);
    this.el = {
      floor: $('hud-floor'), time: $('hud-time'), rescued: $('hud-rescued'), lost: $('hud-lost'), atSea: $('hud-atsea'),
      oil: $('hud-oil'), storage: $('hud-storage'), mode: $('hud-mode'),
      stamina: $('hud-stamina'), health: $('hud-health'), noise: $('hud-noise'),
      day: $('hud-day'), assistant: $('hud-assistant'),
      hint: $('hint'), warn: $('warn'), pause: $('pause'), interact: $('interact'), direction: $('beam-direction'),
      menu: $('screen-menu'), rules: $('screen-rules'), result: $('screen-result'),
      resultTitle: $('result-title'), resultReason: $('result-reason'), resultStats: $('result-stats'),
    };
    this.cache = {};
    this.defaultHint = this.el.hint.textContent;
    $('btn-start').addEventListener('click', () => actions.start());
    $('btn-rules').addEventListener('click', () => this.showScreen('rules'));
    $('btn-rules-back').addEventListener('click', () => this.showScreen('menu'));
    $('btn-again').addEventListener('click', () => actions.next());
    $('btn-menu').addEventListener('click', () => actions.menu());
    this.harbor = $('harbor');
    this.shopButtons = new Map(UPGRADES.map((item) => {
      const row = document.createElement('li');
      const description = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = item.label;
      const detail = document.createElement('span');
      detail.textContent = item.description;
      description.append(name, detail);
      const button = document.createElement('button');
      button.type = 'button';
      button.addEventListener('click', () => actions.buy(item.id));
      row.append(description, button);
      $('shop-items').appendChild(row);
      return [item.id, button];
    }));
    $('assist-duty').addEventListener('change', (event) => actions.duty(event.target.value));
  }

  set(key, text) {
    if (this.cache[key] === text) return;
    this.cache[key] = text;
    this.el[key].textContent = text;
  }

  showScreen(name) {
    this.el.menu.classList.toggle('hidden', name !== 'menu');
    this.el.rules.classList.toggle('hidden', name !== 'rules');
    this.el.result.classList.toggle('hidden', name !== 'result');
  }

  updateCampaign(campaign, notice = '') {
    const $ = (id) => document.getElementById(id);
    const port = campaign.phase === 'harbor';
    const watch = $('menu-watch'), note = $('campaign-checkpoint');
    if (watch) watch.textContent = 'Вахта ' + String(campaign.day).padStart(2,'0');
    if (note) note.textContent = campaign.storageNotice || (port ? 'Рассвет. Проверьте ночную выплату и подготовьте следующую смену.' :
      campaign.checkpoint ? 'Положение лодки, трюм и поручения сохранены в журнале.' :
      'До двадцатого рассвета подготовьте маяк, лодку и людей. Дневные сообщения ищите на карте в разделе «Кампания».');
    $('btn-start').textContent = port ? 'Открыть магазин' : campaign.checkpoint ? 'Продолжить сохранённый рейс' : campaign.day > 1 ? 'Продолжить вылазку' : 'Начать утро';
    if(campaign.story?.ending && !campaign.story.freeplay) $('btn-start').textContent='Итоги экспедиции';
    $('btn-again').textContent = port ? 'Следующее утро' : 'Ещё раз';
    this.harbor.classList.toggle('hidden', !port);
    if (!port) return;
    $('harbor-heading').textContent = 'Магазин · ночь ' + campaign.day;
    $('harbor-balance').textContent = fmtCoins(campaign.balance);
    $('harbor-reward').textContent = 'Выплата за суда +' + campaign.report.reward;
    $('harbor-notice').textContent = notice;
    for (const item of UPGRADES) {
      const button = this.shopButtons.get(item.id);
      const details = campaign.purchaseStatus?.(item);
      const owned = details?.owned ?? campaign.owned.includes(item.id);
      button.disabled = !(details?.canBuy ?? campaign.canBuy(item));
      button.textContent = owned ? 'Приобретено' : fmtCoins(item.price);
      const info = [item.description, details?.requirements, details?.reason, details?.activation]
        .flat().filter(Boolean).join(' · ');
      button.closest('li').querySelector('span').textContent = info;
      button.title = info;
      button.setAttribute('aria-label', item.label + ' · ' + button.textContent);
    }
    $('assist-job').classList.toggle('hidden', !campaign.owned.includes('helper'));
    $('assist-duty').value = campaign.helperDuty;
  }

  setPaused(p) { this.el.pause.classList.toggle('hidden', !p); }
  toggleHints() { this.el.hint.classList.toggle('hidden'); }

  // warning: text or null (always visible); tutorial: text or null (falls back to the default hint)
  setHints(warning, tutorial) {
    this.el.warn.classList.toggle('hidden', !warning);
    if (warning) this.set('warn', warning);
    this.set('hint', tutorial || this.defaultHint);
  }

  update(world, expedition = null, survival = null, carried = null, assistant = null, day = 1, timeline = expedition, mode = '') {
    const c = world.ships.counts(), b = world.beam;
    const floor = clamp(Math.round(world.keeper.floorPos), 1, 4);
    const floorNames = world.layout?.floorNames ?? ['Склад', 'Мастерская', 'Механизм', 'Фонарь'];
    this.set('floor', expedition?.zoneName ?? `${floor} · ${floorNames[floor - 1]}`);
    this.el.day.classList.toggle('hidden', !survival);
    if (survival) this.set('day', 'День ' + day);
    this.el.assistant.classList.toggle('hidden', !assistant);
    if (assistant) {
      const status = {
        walking: assistant.oil > 0 ? 'несёт масло' : 'в пути',
        winding: 'заводит ворот',
        ready: 'на посту',
        empty: 'нет масла на складе',
        blocked: 'ждёт у баррикады',
      };
      this.set('assistant', 'Помощник · ' + status[assistant.status]);
    }
    const morning = timeline?.morning;
    const sec = Math.ceil(morning ? timeline.remaining : world.director.remaining);
    this.set('time', `${morning ? 'До заката' : 'До рассвета'}: ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    if (expedition) {
      this.set('rescued', expedition.boat.mooredAt ? 'Лодка привязана' : 'Лодка отвязана');
      this.set('lost', `В лодке: ${expedition.cargo.length}/${expedition.cargoSlots}`);
      this.set('atSea', `В руках: ${carryName(carried ?? expedition.carried)}`);
    } else {
      this.set('rescued', `Спасено: ${c.rescued}`);
      this.set('lost', `Потеряно: ${c.wrecked}`);
      this.set('atSea', `В море: ${c.atSea}`);
    }
    this.set('oil', `Масло в лампе: ${fmtLiters(b.tank, true)}`);
    this.el.oil.classList.toggle('low', b.tank <= CONFIG.hud.lowOilLiters);
    this.set('storage', `Склад: ${fmtLiters(b.storage, false)}`);
    this.set('mode', expedition ? (morning ? 'Утренняя вылазка' : 'Ночь уже началась') : morning ? 'Подготовка к ночи' : `Луч: ${b.mode === 'wide' ? 'широкий' : 'узкий'}`);
    const control = mode === 'BEAM_CONTROL';
    this.el.mode.classList.toggle('hidden', !control);
    this.el.oil.classList.toggle('hidden', !control && !(survival && b.tank <= CONFIG.hud.lowOilLiters));
    this.el.rescued.classList.toggle('hidden', !expedition?.afloat && !control);
    this.el.lost.classList.toggle('hidden', !expedition?.afloat);
    if (survival) {
      const noise = survival.noiseLevel;
      this.el.stamina.classList.toggle('hidden', survival.stamina >= 98);
      this.el.health.classList.toggle('hidden', survival.health >= 100);
      this.el.noise.classList.toggle('hidden', noise < 0.32);
      this.set('stamina', `Силы: ${Math.round(survival.stamina)}%`);
      this.set('health', `Здоровье: ${Math.round(survival.health)}%`);
      this.set('noise', `Шум: ${noise >= 0.79 ? 'громко' : noise >= 0.35 ? 'слышно' : 'тихо'}`);
      this.el.stamina.classList.toggle('low', survival.stamina < 18);
      this.el.health.classList.toggle('low', survival.health <= 36);
      this.el.noise.classList.toggle('low', noise >= 0.79);
    } else {
      for (const key of ['stamina', 'health', 'noise']) this.el[key].classList.add('hidden');
    }
  }

  updateInteraction(mode, reachable, beam, repairHint) {
    const active = mode === 'BEAM_CONTROL';
    let prompt = repairHint;
    if (active) prompt = 'E — отойти от пульта';
    else if (reachable) prompt = 'E — управлять фонарём';
    this.el.interact.classList.toggle('hidden', !prompt);
    if (prompt) this.set('interact', prompt);
    this.el.direction.classList.toggle('hidden', !active);
    if (active) {
      const deg = (a) => String(Math.round(((a / DEG) % 360 + 360) % 360)).padStart(3, '0');
      this.set('direction', `Азимут луча ${deg(beam.angle)}° · цель ${deg(beam.targetAngle)}°`);
    }
  }

  showResult(outcome) {
    const reasons = {
      dawn: 'Рассвет. Шлюпка с детьми в порту.',
      lifeboat: 'Шлюпка с детьми разбилась о скалы. Детей сняли с обломков, но до порта она не дошла.',
      lifeboatLate: 'Рассвет наступил, а шлюпка с детьми так и не дошла до порта.',
      oil: 'Лампа погасла — масла не осталось.',
      monsters: 'Монстры настигли Ольма.',
      count: 'Слишком мало кораблей дошло до порта.',
    };
    const k = outcome.cargo;
    this.harbor.classList.add('hidden');
    this.el.resultTitle.textContent = outcome.win ? 'Ночь пережита!' : 'Маяк не справился';
    this.el.resultReason.textContent = reasons[outcome.reason] || '';
    this.el.resultStats.innerHTML = '';
    const lines = [
      `Спасено кораблей: ${outcome.rescued}`,
      `Потеряно кораблей: ${outcome.wrecked}`,
      `Получено: 🛢 масло ${fmtLiters(k.oil, false)}, 🔧 фитили ${k.wick}, доски ${k.plank}, 👶 люди ${k.people}`,
    ];
    for (const l of lines) {
      const d = document.createElement('div');
      d.textContent = l;
      this.el.resultStats.appendChild(d);
    }
    this.showScreen('result');
  }
}

// ============================================================================
// Tutorial (first night) — reads world state only
// ============================================================================
class Tutorial {
  constructor() {
    const T = CONFIG.tutorial;
    this.steps = [
      { text: 'На 4-м этаже наведитесь на пульт и нажмите E; мышь поворачивает луч', trigger: () => true, done: (w) => w.stats.turned >= T.turnDoneDeg * DEG },
      { text: 'У пульта Q переключает ширину луча', trigger: () => true, done: (w) => w.stats.narrowUsed },
      { text: 'Механизм ослаб! Спуститесь на 3-й этаж и вращайте ворот', trigger: (w) => w.lighthouse.w <= T.mechTriggerW, done: (w) => w.stats.windCircles > 0 },
      { text: 'Масло кончается: возьмите канистру на 1-м этаже и залейте на 4-м', trigger: (w) => w.beam.tank <= T.oilTriggerLiters, done: (w) => w.stats.refills > 0 },
      { text: 'Свет отгоняет щупальца и гасит огни-обманки', trigger: (w) => w.creatures.anyActive(), done: (w) => w.stats.repelled > 0 },
    ];
    this.doneFlags = this.steps.map(() => false);
    let stored = false;
    try { stored = localStorage.getItem(T.storageKey) === '1'; } catch { /* storage unavailable */ }
    this.finished = stored;
  }
  // Returns the hint to show now (or null). Steps are shown in order, each until done.
  current(world) {
    if (this.finished) return null;
    this.steps.forEach((st, i) => { if (!this.doneFlags[i] && st.done(world)) this.doneFlags[i] = true; });
    if (this.doneFlags.every(Boolean)) {
      this.finished = true;
      try { localStorage.setItem(CONFIG.tutorial.storageKey, '1'); } catch { /* ignore */ }
      return null;
    }
    const i = this.steps.findIndex((st, k) => !this.doneFlags[k] && st.trigger(world));
    return i >= 0 ? this.steps[i].text : null;
  }
}

// ============================================================================
// LighthousePanel — cross-section of the tower; reads state, emits commands
// ============================================================================
class LighthousePanel {
  constructor(root, send) {
    this.root = root;
    this.send = send; // { action(name, floor), wind(delta), lampClick() }
    this.tower = root.querySelector('#tower');
    this.keeperEl = root.querySelector('#keeper');
    this.floors = {};
    for (const el of root.querySelectorAll('.floor')) {
      const n = Number(el.dataset.floor);
      this.floors[n] = { el, nodes: el.querySelector('.nodes'), bar: el.querySelector('.bar i') };
    }
    for (const btn of root.querySelectorAll('button.act[data-action]')) {
      btn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this.send.action(btn.dataset.action, Number(btn.dataset.floor));
      });
    }
    this.el = {
      lamp: root.querySelector('#lh-lamp'), glass: root.querySelector('#lh-glass'), dirt: root.querySelector('#lh-glass .dirt'),
      pour: root.querySelector('#lh-pour'), winch: root.querySelector('#lh-winch'), arm: root.querySelector('#lh-winch .arm'),
      w: root.querySelector('#lh-w'), wicks: root.querySelector('#lh-wicks'), boards: root.querySelector('#lh-boards'), cans: root.querySelector('#lh-cans'),
      hands: root.querySelector('#hands-item'), takeWickWrap: root.querySelector('#lh-takewick-wrap'),
      cu: root.querySelector('#wick-closeup'), cuStep: root.querySelector('#wc-step'), cuClose: root.querySelector('#wc-close'),
      cuScene: root.querySelector('#wc-scene'), cuBurner: root.querySelector('#wc-burner'), cuOld: root.querySelector('#wc-old'),
      cuNew: root.querySelector('#wc-new'), cuTray: root.querySelector('#wc-tray'), cuMatch: root.querySelector('#wc-match'),
      cuArrow: root.querySelector('#wc-arrow'), cuSmoke: root.querySelector('#wc-smoke'),
      rope: root.querySelector('.weight .rope'), mass: root.querySelector('.weight .mass'),
      carry: root.querySelector('#keeper .carry'),
      takeWick: root.querySelector('[data-action="takeWick"]'), takeCan: root.querySelector('[data-action="takeCanister"]'),
    };
    this.cache = {};

    // continuous inputs (sampled by the engine every step)
    this.cleaning = false;
    this.glassDown = false;
    this.lastClean = -Infinity;
    this.lastGlass = null;
    const P = CONFIG.panel;
    const g = this.el.glass;
    g.addEventListener('pointerdown', (e) => { this.glassDown = true; this.lastGlass = { x: e.clientX, y: e.clientY }; g.setPointerCapture?.(e.pointerId); });
    g.addEventListener('pointermove', (e) => {
      if (!this.glassDown || !this.lastGlass) return;
      if (Math.hypot(e.clientX - this.lastGlass.x, e.clientY - this.lastGlass.y) >= P.cleanMoveMinPx) {
        this.lastClean = performance.now();
        this.lastGlass = { x: e.clientX, y: e.clientY };
      }
    });
    const glassUp = () => { this.glassDown = false; this.lastGlass = null; };
    g.addEventListener('pointerup', glassUp);
    g.addEventListener('pointercancel', glassUp);
    g.addEventListener('lostpointercapture', glassUp);

    // floor 4: clicking the lamp opens the close-up (the simulation checks Ольм and the wick)
    this.el.lamp.addEventListener('click', () => this.send.lampClick());
    this.setupCloseup();

    // winch: circular movement over it (button not required)
    this.winchAngle = null;
    this.armAngle = 0;
    const w = this.el.winch;
    w.addEventListener('pointermove', (e) => {
      const r = w.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      if (Math.hypot(dx, dy) < P.winchMinRadiusPx) { this.winchAngle = null; return; }
      const a = Math.atan2(dy, dx);
      if (this.winchAngle !== null) {
        const d = wrapAngle(a - this.winchAngle);
        this.send.wind(d);
        this.armAngle += d;
      }
      this.winchAngle = a;
    });
    w.addEventListener('pointerleave', () => { this.winchAngle = null; });
    window.addEventListener('blur', () => this.releaseAll());
  }

  // ---- lamp close-up: pull the old wick, insert the new one, light the match ----
  setupCloseup() {
    const P = CONFIG.panel, e = this.el;
    this.drag = null;
    this.pendingStage = -1; // stage we already asked for; shown until the simulation catches up
    this.doneUntil = 0;
    this.lastReplaced = 0;
    e.cuClose.addEventListener('click', (ev) => { ev.currentTarget.blur(); this.send.action('wickClose', 4); });
    e.cuMatch.addEventListener('click', () => {
      if (this.shownStage === 2) { this.send.action('wickLight', 4); this.pendingStage = 3; }
    });
    const start = (kind) => (ev) => {
      if ((kind === 'old' && this.shownStage !== 0) || (kind === 'new' && this.shownStage !== 1)) return;
      ev.preventDefault();
      const el = kind === 'old' ? e.cuOld : e.cuNew;
      el.setPointerCapture?.(ev.pointerId);
      el.classList.add('dragging');
      this.drag = { kind, el, x0: ev.clientX, y0: ev.clientY };
    };
    e.cuOld.addEventListener('pointerdown', start('old'));
    e.cuNew.addEventListener('pointerdown', start('new'));
    const move = (ev) => {
      const d = this.drag;
      if (!d) return;
      const dx = ev.clientX - d.x0, dy = ev.clientY - d.y0;
      if (d.kind === 'old') {
        const up = Math.min(0, dy);
        d.el.style.transform = `translate(${dx * 0.3}px, ${up}px)`;
        if (-up >= P.wickPullPx) { this.send.action('wickPull', 4); this.pendingStage = 1; this.endDrag(); }
      } else {
        d.el.style.transform = `translate(${dx}px, ${dy}px)`;
        const w = d.el.getBoundingClientRect(), b = e.cuBurner.getBoundingClientRect();
        const dist = Math.hypot(w.left + w.width / 2 - (b.left + b.width / 2), w.bottom - (b.top + 6));
        if (dist <= P.wickSnapPx) { this.send.action('wickInsert', 4); this.pendingStage = 2; this.endDrag(); }
      }
    };
    for (const el of [e.cuOld, e.cuNew]) {
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', () => this.endDrag());
      el.addEventListener('pointercancel', () => this.endDrag());
    }
  }

  endDrag() {
    if (!this.drag) return;
    this.drag.el.classList.remove('dragging');
    this.drag.el.style.transform = '';
    this.drag = null;
  }

  updateCloseup(world) {
    const L = world.lighthouse, e = this.el, now = performance.now();
    if (world.stats.wicksReplaced > this.lastReplaced) { this.doneUntil = now + CONFIG.panel.wickDoneMs; }
    this.lastReplaced = world.stats.wicksReplaced;
    const done = now < this.doneUntil;
    const open = L.wickOpen || done;
    e.cu.classList.toggle('hidden', !open);
    if (!L.wickOpen && !done) { this.endDrag(); this.pendingStage = -1; }
    if (!open) return;

    let stage = done ? 3 : L.wickStage;
    if (this.pendingStage > stage) stage = this.pendingStage; else this.pendingStage = -1;
    this.shownStage = stage;
    const steps = ['1/3 · Вытяните старый фитиль', '2/3 · Вставьте новый фитиль', '3/3 · Зажгите', 'Готово — фитиль горит ровно'];
    this.set('cuStep', e.cuStep, 'text', steps[stage]);

    e.cuOld.style.display = stage === 0 ? '' : 'none';
    const inBurner = stage >= 2;
    e.cuNew.style.display = inBurner || L.carryingWick ? '' : 'none';
    if (inBurner && e.cuNew.parentElement !== e.cuScene) e.cuScene.appendChild(e.cuNew);
    if (!inBurner && e.cuNew.parentElement !== e.cuTray) e.cuTray.appendChild(e.cuNew);
    e.cuNew.classList.toggle('inburner', inBurner);
    if (inBurner) { e.cuNew.style.left = 'calc(50% - 5px)'; e.cuNew.style.top = 'auto'; e.cuNew.style.bottom = 'calc(18% + 20px)'; }
    else { e.cuNew.style.left = ''; e.cuNew.style.top = ''; e.cuNew.style.bottom = ''; }

    e.cuOld.classList.toggle('target', stage === 0 && !this.drag);
    e.cuNew.classList.toggle('target', stage === 1 && !this.drag);
    e.cuBurner.classList.toggle('target', stage === 1);
    e.cuMatch.classList.toggle('target', stage === 2);
    e.cuBurner.classList.toggle('lit', stage === 3);
    e.cuSmoke.classList.toggle('on', stage < 3 && L.smoking);

    // arrow next to the current target
    const a = e.cuArrow;
    a.style.display = stage < 3 && !this.drag ? '' : 'none';
    if (stage === 0) { this.set('cuA', a, 'text', '⬆'); a.style.left = 'calc(50% + 12px)'; a.style.top = ''; a.style.right = ''; a.style.bottom = 'calc(18% + 40px)'; a.style.setProperty('--nx', '0px'); a.style.setProperty('--ny', '-8px'); }
    else if (stage === 1) { this.set('cuA', a, 'text', '➜'); a.style.left = '78px'; a.style.top = '34px'; a.style.right = ''; a.style.bottom = ''; a.style.setProperty('--nx', '8px'); a.style.setProperty('--ny', '6px'); }
    else if (stage === 2) { this.set('cuA', a, 'text', '➜'); a.style.left = ''; a.style.right = '56px'; a.style.top = '14px'; a.style.bottom = ''; a.style.setProperty('--nx', '6px'); a.style.setProperty('--ny', '0px'); }
  }

  releaseAll() {
    this.endDrag?.();
    this.glassDown = false;
    this.lastGlass = null;
    this.winchAngle = null;
  }

  sample() {
    this.cleaning = this.glassDown && performance.now() - this.lastClean < CONFIG.panel.cleanMoveWindowMs;
    return { cleaning: this.cleaning };
  }

  set(key, el, prop, value) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    if (prop === 'text') el.textContent = value;
    else if (prop === 'html') el.innerHTML = value;
    else if (prop === 'title') el.title = value;
    else el.style[prop] = value;
  }

  nodesHtml(list) {
    const icon = { ok: '✔', warn: '⚠', broken: '✖' };
    return list.map(([name, st]) => `<span class="node ${st}">${icon[st]} ${name}</span>`).join('');
  }

  update(world, cargo = null) {
    const L = world.lighthouse, b = world.beam, k = world.keeper, H = CONFIG.hud, LC = CONFIG.lighthouse;

    // node states: ok / warn / broken — colour AND icon
    const glassSt = L.c >= H.glassWarn ? 'ok' : L.c >= H.glassBroken ? 'warn' : 'broken';
    const wickSt = L.smoking ? 'warn' : 'ok';
    const wickName = L.smoking ? '🕯 Фитиль коптит' : 'Фитиль';
    const lampSt = !b.lampOn ? 'broken' : b.tank <= H.lampWarnLiters ? 'warn' : 'ok';
    const windSt = L.w <= 0 ? 'broken' : L.w < H.windWarn ? 'warn' : 'ok';
    const partsSt = L.wicks >= 1 ? 'ok' : 'warn';
    const oilSt = b.storage >= LC.canisterLiters ? 'ok' : b.storage > 0 ? 'warn' : 'broken';
    this.set('n4', this.floors[4].nodes, 'html', this.nodesHtml([['Лампа', lampSt], ['Стекло', glassSt], [wickName, wickSt]]));
    this.set('n3', this.floors[3].nodes, 'html', this.nodesHtml([['Ворот', windSt]]));
    this.set('n2', this.floors[2].nodes, 'html', this.nodesHtml([['Запчасти', partsSt]]));
    this.set('n1', this.floors[1].nodes, 'html', this.nodesHtml([['Масло', oilSt]]));

    // floor 4
    this.el.lamp.classList.toggle('off', !b.lampOn);
    this.el.lamp.classList.toggle('smoking', L.smoking && b.lampOn);
    this.set('dirt', this.el.dirt, 'opacity', String((1 - L.c) * 0.9));
    this.el.pour.disabled = !k.isOn(4) || !(L.carriedOil > 0);
    const p4 = L.glassProgress / LC.glassCleanTime;
    this.set('bar4', this.floors[4].bar, 'width', `${Math.round(clamp(p4, 0, 1) * 100)}%`);

    // floor 3
    this.set('w', this.el.w, 'text', `Завод: ${Math.round(L.w * 100)}%`);
    this.set('bar3', this.floors[3].bar, 'width', `${Math.round(clamp(Math.abs(L.windAcc) / (2 * Math.PI), 0, 1) * 100)}%`);
    this.set('rope', this.el.rope, 'height', `${Math.round((1 - L.w) * 70 + 10)}%`);
    this.set('mass', this.el.mass, 'top', `${Math.round((1 - L.w) * 70 + 10)}%`);
    this.el.arm.style.transform = `rotate(${this.armAngle.toFixed(3)}rad)`;

    // floor 2
    this.set('wicks', this.el.wicks, 'text', `Фитили: ${L.wicks}`);
    this.set('boards', this.el.boards, 'text', `Доски: ${L.boards}`);
    const busy = Boolean(cargo) || !L.handsEmpty;
    this.el.takeWick.disabled = !k.isOn(2) || busy || L.wicks < 1;
    const wickTip = L.wicks < 1 ? 'Фитилей нет — их привозят рыбацкие лодки' : busy ? 'Руки заняты — Ольм несёт одну вещь за раз' : '';
    this.set('wickTip', this.el.takeWickWrap, 'title', wickTip);
    this.el.takeWick.title = wickTip;

    // floor 1
    const cans = Math.ceil(b.storage / LC.canisterLiters - 1e-9);
    this.set('cans', this.el.cans, 'text', `${'🛢'.repeat(Math.max(0, cans)) || '—'}  ${fmtLiters(b.storage, false)}`);
    this.el.takeCan.disabled = !k.isOn(1) || busy || b.storage <= 0;
    this.el.takeCan.title = busy ? 'Руки заняты — Ольм несёт одну вещь за раз' : b.storage <= 0 ? 'Склад пуст' : '';
    const handNames = { canister: 'Канистра', wick: 'Фитиль', board: 'Доска' };
    this.set('hands', this.el.hands, 'text', cargo ? carryName(cargo) : handNames[L.hands] || 'пусто');
    this.updateCloseup(world);

    // keeper position (floor 4 at the top)
    const fh = this.tower.clientHeight / CONFIG.keeper.floors;
    const y = (CONFIG.keeper.floors - k.floorPos) * fh + fh - 40;
    this.keeperEl.style.transform = `translateY(${y.toFixed(1)}px)`;
    const carry = (L.carriedOil > 0 ? '🛢' : '') + (L.carryingWick ? '🕯' : '');
    this.set('carry', this.el.carry, 'text', carry);
    for (let n = 1; n <= CONFIG.keeper.floors; n++) this.floors[n].el.classList.toggle('here', k.isOn(n));
  }
}

// ============================================================================
// GameEngine — owns the loop, glues input -> simulation -> renderer/HUD
// ============================================================================
const BOARD_START = Object.freeze({x:-.27,z:2.28,yaw:2.32,pitch:-.09});
class GameEngine {
  constructor() {
    this.campaign = Campaign.load();
    const seed = this.campaign.worldDelta?.seed ?? CONFIG.seed;
    this.world = new World(seed, expeditionNight(CONFIG.night), TOWER);
    this.expedition = new Expedition(seed, CONFIG.rocks);
    this.survival = new Survival(TOWER);
    this.assistant = null;
    this.survivalAudio = new SurvivalAudio();
    this.performanceDebugger=new PerformanceDebugger(document.getElementById('performance-panel'));
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) this.performanceDebugger.suspend();
    });
    window.addEventListener('pagehide',event => {
      this.performanceDebugger.suspend();
      if (!event.persisted) this.survivalAudio?.dispose();
    });
    this.expeditionStarted = false;
    this.world.keeper.enableWalking();
    this.hud = new HUD({
      start: () => this.requestVoyage(),
      next: () => this.nextExpedition(),
      menu: () => this.toMenu(),
      buy: (id) => this.buyUpgrade(id),
      duty: (id) => this.assignAssistant(id),
    });
    this.tutorial = new Tutorial();
    this.ui = new GameUI({
      onModal: () => this.focusInterface(),
      onPanelChange: () => this.focusInterface(),
      onSettingsChange: () => this.settingsChanged(),
      onPerformanceExport: () => this.performanceDebugger.download(),
    });
    this.performanceDebugger.configure(this.ui.settings.showPerformance,this.ui.settings.detailedPerformance,this.ui.settings.visibilityOverlay);
    this.voyageLog = new VoyageLog(this);
    this.ledger = new OutpostLedger(this);
    document.getElementById('btn-outpost').addEventListener('click',() => this.openPortRegister());
    const pauseSave=document.getElementById('btn-pause-save');
    for (const kind of ['pointerdown','mousedown','click']) pauseSave.addEventListener(kind,event=>{ event.stopPropagation(); if(kind==='click') document.getElementById('pause-save-status').textContent=this.saveVoyage(); });
    document.getElementById('btn-start-shift')?.addEventListener('click', () => this.startShift());
    this.clearPending();
    this.panel = new LighthousePanel(document.getElementById('panel'), {
      action: (name, floor) => {
        if (!this.acceptsCommands()) return;
        if (this.expeditionStarted && this.expedition.carried && (name === 'takeCanister' || name === 'takeWick')) return;
        if (this.world.keeper.isOn(floor)) this.pending.actions.push(name);
      },
      wind: (d) => { if (this.acceptsCommands()) this.pending.windDelta += d; },
      lampClick: () => this.requestWickService(),
    });
    this.input = new InputManager(document.getElementById('stage'), {
      onStageClick: () => {
        if (!this.isActiveMode() || this.ui?.overlay) return false;
        if (this.ui?.panelOpen && !this.world.lighthouse.wickOpen) this.ui.setPanel(false);
        if (this.paused) this.setPaused(false);
        return !this.world.lighthouse.wickOpen;
      },
      onRepairPress: () => this.sceneRepairTarget(),
      onBoat: () => this.mode === 'EXPEDITION' && this.expedition.afloat,
      onStroke: (side) => this.rowBoat(side),
      onAttack: () => this.attackWeapon(),
      onEquip: (name) => this.equipWeapon(name),
      onSurvivalAction: (key) => this.survivalAction(key),
      onPause: () => this.togglePause(),
      onRestart: () => { if (this.isActiveMode() && this.paused) this.startExpedition({atBoard:true}); },
      onHints: () => this.hud.toggleHints(),
      isPlaying: () => this.isActiveMode(),
      onEscape: () => {
        if (this.ui.closeOverlay()) return;
        if (this.ui.panelOpen) { this.ui.setPanel(false); return; }
        if (this.world.lighthouse.wickOpen) {
          this.pending.actions.push('wickClose');
          return;
        }
        if (this.isActiveMode()) this.setPaused(true);
      },
      onMap: () => this.ui.toggleMap(),
      onOutpost: () => this.openPortRegister(),
      onPanel: () => this.ui.togglePanel(),
      onShift: () => this.startShift(),
      onGear: () => { if (!this.paused && !this.interfaceOpen) { this.ui.openOverlay('map'); this.voyageLog.switchTab('gear'); } },
      onBoatSystem: (lamp) => {
        if(this.mode!=='EXPEDITION'||!this.expedition.afloat||this.paused||this.interfaceOpen||this.usingPanel)return;
        if(lamp)this.expedition.toggleWorkLight();else this.expedition.toggleEngine();
        this.expeditionNotice={text:this.expedition.lastAction.text,until:this.clock+4};
      },
      onCargoSelect: () => {
        const count = this.expedition.cargo.length;
        if (!count || !this.expeditionStarted) return;
        this.selectedCargo = (this.selectedCargo + 1) % count;
        const item = this.expedition.cargo[this.selectedCargo];
        this.expeditionNotice = { text: 'Трюм · ' + carryName(item) + ' · T — забрать у причала', until: this.clock + 4 };
      },
      onFocusLost: () => { this.panel.releaseAll(); if (this.isActiveMode() && !this.paused) this.setPaused(true); },
    });
    this.mode = 'MENU';
    this.paused = false;
    this.acc = 0;
    this.clock = 0;
    this.last = performance.now();
    this.hud.showScreen('menu');
    this.hud.updateCampaign(this.campaign);
    if(this.campaign.storageNotice)document.getElementById('campaign-checkpoint').textContent=this.campaign.storageNotice;
    this.hud.update(this.world);
    this.ready = this.boot();
  }

  loadStatus(label, done, total) {
    this.performanceDebugger?.resource(label,done,total);
    const text = document.getElementById('boot-status'), bar = document.getElementById('boot-progress');
    text.textContent = total > 1 ? label + ' · ' + done + ' / ' + total : label;
    bar.max = total || 1;
    bar.value = done;
    const ready = done === total && label === 'Маяк готов';
    bar.parentElement.classList.toggle('is-ready', ready);
    const live = document.getElementById('graphics-pending');
    if (live) { live.hidden = this.mode === 'MENU' || ready; live.textContent = text.textContent; }
  }

  async createGraphics() {
    // Defer a single retry to allow the browser's GPU process to restart.
    // Probe on the actual rendering canvas. Three reuses its existing context
    // and keeps the r160 opaque renderer defaults (including clear alpha).
    for (const powerPreference of ['high-performance', 'default']) {
      const fallback = powerPreference === 'default';
      if (fallback) {
        this.loadStatus('Повторное подключение графики', 0, 1);
        await new Promise(resolve => setTimeout(resolve, 900));
      }
      const canvas = document.createElement('canvas');
      const options = {powerPreference, stencil: !fallback, antialias: false};
      const attributes = {...options, alpha: true};
      const types = fallback ? ['webgl2', 'webgl', 'experimental-webgl'] : ['webgl2'];
      for (const type of types) {
        let gl;
        try { gl = canvas.getContext(type, attributes); }
        catch (error) { console.warn('Создание ' + type, error); }
        if (gl && !gl.isContextLost()) return new THREE.WebGLRenderer({canvas,...options});
      }
    }
    return null;
  }

  async boot() {
    // Let the menu bind keyboard/mouse actions and paint before building WebGL.
    await paint();
    await paint();
    this.loadStatus('Оснащение маяка',0,1);
    let finishContractPaint;
    try {
      const graphics = await this.createGraphics();
      if (!graphics) {
        this.bootFailed = 'webgl';
        const warning = document.getElementById('gpu-acceleration-warning');
        warning.textContent = 'Для игры нужен WebGL 2. Проверьте графическое ускорение в настройках браузера и перезапустите его. Можно открыть игру в другом браузере.';
        warning.hidden = false;
        document.getElementById('campaign-checkpoint').hidden = !this.campaign.storageNotice;
        document.getElementById('btn-start').textContent = 'Проверить снова';
        this.loadStatus('WebGL недоступен', 0, 1);
        return false;
      }
      const tiles=preloadSurfaceTiles().catch(error=>console.warn('Береговые материалы будут построены из рецептов:',error));
      await Promise.all([tiles,paint()]);
      this.renderer = new Renderer(document.getElementById('canvas-host'),document.getElementById('labels'),graphics,this.ui.settings);
      this.renderer.performanceDebugger=this.performanceDebugger;
      this.performanceDebugger.setGraphicsContext(graphics.getContext());
      graphics.domElement.addEventListener('webglcontextrestored',()=>this.performanceDebugger.setGraphicsContext(graphics.getContext()));
      graphics.domElement?.addEventListener('webglcontextlost',()=>this.performanceDebugger.suspend());
      if (this.campaign.phase==='sailing' && this.campaign.checkpoint) {
        this.startExpedition({atBoard:true,stageForMenu:true});
      }
      const firstContract=this.campaign.phase==='sailing' && !this.campaign.checkpoint;
      if (firstContract) finishContractPaint=this.ledger.prepareFirstContract(document.getElementById('stage-actions'));
      await this.prepareDisplay(firstContract);
      this.last = performance.now();
      requestAnimationFrame(t => this.frame(t));
      return true;
    } catch (error) {
      console.error('Подготовка игры:',error);
      this.bootFailed=true;
      document.getElementById('btn-start').textContent='Повторить запуск';
      this.loadStatus('Ошибка запуска · ' + error.message,0,1);
      return false;
    } finally { finishContractPaint?.(); }
  }

  async requestVoyage() {
    if (this.startRequested) return;
    if (this.bootFailed === 'webgl') {
      // The world, input and downloaded resources are already available.
      // No renderer, simulation loop or campaign was started on this path.
      this.bootFailed = false;
      const button = document.getElementById('btn-start');
      button.disabled = true;
      button.textContent = 'Проверяем графику…';
      document.getElementById('gpu-acceleration-warning').hidden = true;
      try {
        this.ready = this.boot();
        if (await this.ready) {
          this.hud.updateCampaign(this.campaign);
          document.getElementById('campaign-checkpoint').hidden = false;
        }
      } finally { button.disabled = false; }
      return;
    }
    if (this.bootFailed) { window.location.reload(); return; }
    this.startRequested = true;
    const start=document.getElementById('btn-start');
    start.setAttribute('aria-busy','true');
    this.survivalAudio?.unlock();
    try {
      if (!await this.ready) return;
      if (this.preparation) await this.preparation;
      if (this.mode !== 'MENU' || this.ui.overlay || this.hud.el.menu.classList.contains('hidden')) return;
      if ((this.campaign.story?.ending && !this.campaign.story.freeplay) || this.campaign.story?.run?.status==='failed') {
        this.stagedMode=null;
        this.startExpedition({atBoard:false});
        openStoryDebrief(this,this.campaign.story.run?.status==='failed');
      }
      else if (this.campaign.phase === 'harbor') this.openHarbor();
      else if(this.stagedMode) {
        this.mode=this.stagedMode;
        this.stagedMode=null;
        this.expeditionStarted=true;
        this.acc=0;
        this.last=performance.now();
        if(this.expeditionNotice)this.expeditionNotice.until=this.clock+4;
        this.hud.showScreen('none');
      } else this.startExpedition({atBoard:true});
    } finally { this.startRequested = false; start.removeAttribute('aria-busy'); }
  }

  settingsChanged() {
    this.graphicsFailed=false;
    this.performanceDebugger?.configure(this.ui.settings.showPerformance,this.ui.settings.detailedPerformance,this.ui.settings.visibilityOverlay);
    const r = this.renderer;
    if (!r) return;
    if (this.preparation) { this.displayDirty=true; return; }
    const before = r.shaderManager.options;
    r.lastRender = -Infinity;
    const staged=this.upcomingEffects(this.ui.settings);
    if (!staged) r.applySettings(this.ui.settings);
    const active=r.shaderManager.options;
    const removedProgram=before!==active && ['post','shadows','reflections','shading','normals','richWater']
      .some(key=>before[key]!==active[key]);
    if (staged || removedProgram) this.prepareDisplay().catch(error =>
      this.loadStatus('Ошибка подготовки графики · ' + error.message,0,1));
    else {
      this.displaySettings={...this.ui.settings};
      this.displayFeatures=active;
    }
  }

  upcomingEffects(settings) {
    const active=this.displayFeatures;
    if (!active) return null;
    const quality=settings.quality==='auto' && this.renderer.graphicsMode==='auto' ?
      this.renderer.budget.quality : settings.quality;
    const features=displayOptions(settings,quality);
    const enablesProgram=['post','shadows','reflections','richWater','sky','fog','volume','particles']
      .some(key=>features[key] && !active[key]) ||
      features.post && features.bloom && !active.bloom ||
      features.shading==='standard' && (active.shading!=='standard' || features.normals && !active.normals);
    const newDirectAA=!features.post && (Number(settings.antialias)>0 || settings.antialias==='fxaa') &&
      (settings.antialias!==this.displaySettings?.antialias || active.post);
    return enablesProgram || newDirectAA ? features : null;
  }

  prepareDisplay(firstContract=false) {
    this.displayDirty = true;
    if (!this.preparation) this.preparation = (async () => {
      try {
        while (this.displayDirty) {
          this.displayDirty = false;
          const requested={...this.ui.settings}, previous=this.displaySettings;
          const features=this.upcomingEffects(requested);
          const previousBudget=this.renderer.budget;
          // Both profiles retain their own adaptive resolution while the
          // requested pipeline is staged against the same WebGL context.
          const requestedBudget=features ? Object.assign(new RenderBudget(),previousBudget) : null;
          const transition=features ? {
            features,
            cancelled:()=>this.displayDirty,
            stage:()=>{
              this.livePreparation=false;
              this.renderer.budget=requestedBudget;
              this.renderer.applySettings(requested);
            },
            resume:()=>{
              this.renderer.budget=previousBudget;
              this.renderer.applySettings(previous);
              this.livePreparation=true;
            },
            commit:()=>{
              this.livePreparation=true;
              this.renderer.budget=this.displayDirty ? previousBudget : requestedBudget;
              this.renderer.applySettings(this.displayDirty ? previous : requested);
            },
          } : null;
          this.livePreparation=Boolean(transition);
          if (!transition) this.renderer.applySettings(requested);
          const mode=this.stagedMode??this.mode;
          this.renderer.crew=baseCrew(this.campaign?.outpost);
          try {
            await this.renderer.prepare(this.world,this.expedition,(...args) => this.loadStatus(...args),{
              transition,firstContract,titleScreen:this.mode==='MENU',atBoard:mode==='MENU',outside:mode==='EXPEDITION',survival:this.survival,
              carried:this.expeditionStarted||this.stagedMode ? this.heldCargo() : null,assistant:this.assistant,clock:this.clock,
              beamPitch:mode==='BEAM_CONTROL' ? this.beamViewPitch : null,
            });
          } catch (error) {
            if (transition) {
              transition.resume();
              if (this.displayDirty) continue;
              this.graphicsFailed=true;
            }
            throw error;
          }
          this.livePreparation=false;
          if (!this.displayDirty) {
            this.displaySettings=requested;
            this.displayFeatures=this.renderer.shaderManager?.options;
          }
        }
      } finally { this.livePreparation=false; this.preparation = null; this.last = performance.now(); }
    })();
    return this.preparation;
  }

  isActiveMode() { return this.mode === 'EXPEDITION' || this.mode === 'WALK' || this.mode === 'BEAM_CONTROL'; }
  get interfaceOpen() { return Boolean(this.ui?.overlay || this.ledger?.isOpen); }
  atOutpostBoard() {
    return this.mode === 'WALK' && boardInReach(this.world.keeper,this.renderer);
  }
  openPortRegister() {
    if (!this.isActiveMode() || this.paused || this.ui.overlay || this.ledger.isOpen) return;
    const shop = !this.expedition.afloat && this.mode === 'EXPEDITION' && harborTradeInReach(this.expedition.player);
    this.ledger.open(shop ? 'shop' : 'contracts');
  }
  get usingPanel() { return Boolean(this.ui?.panelOpen); }
  acceptsCommands() { return !this.paused && !this.interfaceOpen && (this.mode === 'WALK' || this.mode === 'BEAM_CONTROL'); }
  focusInterface() {
    this.nextReadout=0;
    this.acc = 0;
    this.searchGesture=null;
    this.input?.clearHeld();
    this.input?.releaseLock();
    this.panel?.releaseAll();
  }
  movementLook(look) {
    const multiplier = this.ui?.settings.sensitivity ?? 1;
    return { lookX: look.lookX * multiplier, lookY: look.lookY * multiplier };
  }
  sceneRepairTarget() {
    if (this.mode !== 'WALK' || this.paused || this.interfaceOpen || this.usingPanel) return null;
    const { keeper, lighthouse } = this.world;
    if (!lighthouse.wickOpen && this.renderer.canWipeGlass(keeper)) return 'glass';
    if (lighthouse.w < 1 && this.renderer.canWindWinch(keeper)) return 'winch';
    return null;
  }
  requestWickService() {
    if (!this.acceptsCommands() || !this.world.keeper.isOn(4)) return;
    const L = this.world.lighthouse;
    if (!L.smoking || L.wickOpen) return;
    if (!L.carryingWick && L.wickStage < 2) this.wickWarnUntil = this.clock + CONFIG.panel.wickWarnSeconds;
    else this.pending.actions.push('wickOpen');
  }
  clearPending() {
    this.pending = { actions: [], windDelta: 0 };
    this.wickWarnUntil = -Infinity;
    this.wasOn4 = true;
  }

  startNight(stageForMenu=false) {
    this.expeditionStarted = false;
    this.clearPending();
    this.world.reset();
    this.world.keeper.blocked = null;
    this.world.keeper.enableWalking();
    this.renderer.setWorld(this.world);
    this.input.clearHeld();
    this.input.releaseLock();
    this.renderer.resetZoom();
    this.ui?.setPanel(false);
    this.acc = 0;
    this.mode = 'WALK';
    this.setPaused(false);
    if(!stageForMenu)this.hud.showScreen('none');
  }

  startExpedition({ atBoard = false, resume = true, stageForMenu = false } = {}) {
    this.startNight(stageForMenu);
    const effects = this.campaign?.effects;
    this.expedition.awakeningCampaign=this.campaign;
    this.expedition.reset(effects?.cargoSlots, this.campaign?.worldDelta, effects);
    if(this.campaign?.story) syncFinalIsland(this);
    this.nextBoatEffort = 0;
    this.survival?.reset(effects);
    this.survival?.connectIslands?.(this.expedition);
    this.assistant = effects?.helper ? new TowerAssistant(effects.helper) : null;
    if (this.assistant && this.world.layout) this.assistant.useRoute(towerServiceRoute(effects.helper === 'oil' ? 'lamp' : 'winch'), this.world.layout);
    const stores = this.campaign?.stores;
    this.auxStores = Object.fromEntries(['parts', 'line', 'chart', 'medical'].map((key) => [key, stores?.[key] ?? 0]));
    if (stores) {
      this.world.beam.storage = stores.oil;
      this.world.lighthouse.wicks = stores.wicks;
      this.world.lighthouse.boards = stores.boards;
    }
    if(!stageForMenu)this.survivalAudio?.unlock();
    if (this.survival) {
      const keeper = this.world.keeper;
      keeper.blocked = (x, z) => this.survival.blocksStair(keeper, x, z) ||
        Boolean(this.renderer.towerKit && towerFixtureBlocks(keeper.y, x, z, keeper.cfg.radius));
    }
    this.expeditionNotice = null;
    this.duskWarned = false;
    this.weatherBand = -1;
    this.nextAtmosphereAt = 105 + (this.campaign?.day ?? 1) * 17 % 32;
    this.selectedCargo = 0;
    this.expeditionStarted = true;
    this.mode = 'EXPEDITION';
    if (resume && this.campaign?.restoreRun?.(this)) {
      this.expeditionNotice={text:'Судовой журнал · рейс восстановлен',until:this.clock+4};
    } else if(atBoard){
      this.enterLighthouse();
      Object.assign(this.world.keeper,BOARD_START);
      this.expeditionNotice={text:'У планшета нажмите O и выберите контракт. Оружейная находится внизу, у причала.',until:this.clock+9};
    }
    if (this.campaign?.outpost) beginOutpostShift(this);
    if(this.campaign?.story) syncFinalIsland(this);
    if(stageForMenu) {
      // Retain the restored objects and camera used by readiness. The title still
      // owns input, and gameplay time begins only when the player starts.
      this.stagedMode=this.mode;
      this.mode='MENU';
      this.expeditionStarted=false;
    }
  }

  saveVoyage() {
    if (!this.campaign.captureRun(this)) return this.campaign.storageNotice || 'Рейс сейчас нельзя сохранить';
    return this.writeCheckpoint() ? 'Рейс сохранён' : this.campaign.storageNotice || 'Запись не удалась';
  }

  beginFinalVoyage() { return beginFinalVoyage(this); }
  replayFinalVoyage() { return replayFinalVoyage(this); }

  nextExpedition() {
    if (this.mode !== 'RESULT') return;
    if (this.campaign.depart()) this.writeCheckpoint();
    this.startExpedition({atBoard:true});
  }

  openHarbor() {
    this.mode = 'RESULT';
    this.hud.showResult(this.campaign.report);
    this.hud.updateCampaign(this.campaign);
  }

  buyUpgrade(id) {
    if (this.mode !== 'RESULT' || !this.campaign.buy(id)) return;
    const saved = this.writeCheckpoint();
    this.hud.updateCampaign(this.campaign, UPGRADES.find((item) => item.id === id).label +
      (saved === false ? ' · приобретено на эту сессию' : ' · приобретено'));
  }

  assignAssistant(id) {
    if (this.mode !== 'RESULT' || !this.campaign.assign(id)) return;
    const saved = this.writeCheckpoint();
    this.hud.updateCampaign(this.campaign, saved === false ? 'Поручение действует до закрытия страницы' : 'Поручение обновлено');
  }

  writeCheckpoint() {
    return this.campaign.save();
  }

  settleNight() {
    const outcome = this.world.director.outcome;
    if (this.expeditionStarted && this.campaign) {
      const { beam, lighthouse } = this.world;
      const remainingBoards = Object.values(this.survival.barriers).reduce((count, barrier) => count + barrier.boards, 0);
      const stores = {
        ...this.auxStores,
        oil: Math.max(5, beam.storage + (this.assistant?.oil ?? 0)),
        wicks: Math.max(1, lighthouse.wicks + Number(lighthouse.carryingWick)),
        boards: lighthouse.boards + remainingBoards,
      };
      const settled = this.campaign.settle(outcome, stores, this.expedition.worldDelta?.());
      const saved = settled ? this.writeCheckpoint() : true;
      this.openHarbor();
      if (saved === false) this.hud.updateCampaign(this.campaign, 'Прогресс этой смены хранится до закрытия страницы');
    } else {
      this.hud.showResult(outcome);
    }
  }

  helperStep(dt) {
    const { beam } = this.world;
    this.assistant?.step(dt, this.world, this.survival);
    if (beam.tank > 0.1 || beam.storage > 0) return 0;
    const e = this.expedition;
    const boatAvailable = e?.boat?.mooredAt || e?.afloat;
    const localOil = this.survival?.drops.filter((item) => item.zone === 'home') ?? [];
    const items = [e?.carried, ...(boatAvailable ? e.cargo : []), ...localOil];
    return items.reduce((oil, item) => oil + (item?.kind === 'oil' ? item.count : 0), this.assistant?.oil ?? 0);
  }

  enterLighthouse(pose) {
    const keeper = this.world.keeper;
    const spawn = this.world.layout?.inside ?? { x: 0, y: keeper.floorY(1), z: 3.7 };
    const {x,y,z,yaw=0,pitch=0} = pose ?? spawn;
    Object.assign(keeper, {
      x, y, z, yaw, pitch,
      pos: keeper.ticksPerFloor, target: 1, stairFlight: 0,
    });
    this.mode = 'WALK';
  }

  get doorwayOpen() {
    return this.expeditionStarted && !this.paused && !this.interfaceOpen && !this.usingPanel &&
      !(this.activeSurvival?.barriers.door.health > 0);
  }

  leaveLighthouse() {
    const {x,y,z,yaw,pitch} = this.world.keeper;
    Object.assign(this.expedition.player, {x,y,z,yaw,pitch,zone:'home'});
    this.expedition.stream(x,z);
    this.mode = 'EXPEDITION';
  }

  get activeSurvival() { return this.expeditionStarted ? this.survival : null; }

  heldCargo() {
    if (this.expedition?.carried) return this.expedition.carried;
    const lamp = this.world.lighthouse;
    if (lamp.carriedOil > 0) return { kind: 'oil', container: 'canister', count: lamp.carriedOil };
    return lamp.carryingWick ? { kind: 'wick', count: 1 } : null;
  }

  survivalPlayer() {
    if (this.mode === 'EXPEDITION') {
      const { player, boat, afloat } = this.expedition;
      if (afloat) return { x: boat.x, y: 0.2, z: boat.z, yaw: player.yaw, zone: 'sea', floor: 0, indoor: false, afloat };
      const location = this.expedition.location?.(player);
      return { ...player, floor: 0, indoor: false, room: location?.building ?? null, surface: location?.surface };
    }
    const keeper = this.world.keeper;
    return { x: keeper.x, y: keeper.y, z: keeper.z, yaw: keeper.yaw, pitch: keeper.pitch, zone: 'home',
      floor: clamp(Math.round(keeper.floorPos), 1, 4), indoor: true };
  }

  canUseWeapon() {
    return this.activeSurvival && !this.paused && !this.interfaceOpen && !this.usingPanel &&
      !this.world.lighthouse.wickOpen && !this.input.repairGesture &&
      (this.mode === 'WALK' || this.mode === 'EXPEDITION' && !this.expedition.afloat);
  }

  equipWeapon(name) {
    if (!this.canUseWeapon()) return;
    if (name === null) {
      if (!this.survival.attack) this.survival.weapon = null;
      return;
    }
    if (this.heldCargo()) {
      this.survival.announce('Сначала освободите руки', 1.6);
      return;
    }
    this.survival.equip(name);
  }

  attackWeapon(name = this.activeSurvival?.weapon) {
    if (!name || !this.canUseWeapon()) return;
    if (this.heldCargo()) {
      this.survival.announce('Сначала освободите руки', 1.6);
      return;
    }
    this.survivalAudio?.unlock();
    this.survival.startAttack(name);
  }

  rowBoat(side) {
    const survival = this.activeSurvival;
    if (this.paused || this.interfaceOpen || this.usingPanel || !this.expedition.stroke(side, survival?.rowEffort ?? 1)) return;
    survival?.row(this.survivalPlayer(), !this.expedition.morning, this.expedition.cargo);
  }

  advanceSurvival(dt, origin, move, carried) {
    const point = this.survivalPlayer();
    const moving = !point.afloat && origin.indoor === point.indoor &&
      Math.hypot(origin.x - point.x, origin.z - point.z) > 0.003;
    const running = move.running && !this.world.keeper.stairFlight;
    const survival = this.activeSurvival;
    if (survival.time >= this.nextAtmosphereAt && !point.afloat) {
      this.nextAtmosphereAt = survival.time + 146 + (this.campaign?.day ?? 1) * 11 % 29;
      if (!survival.message() && (point.indoor || point.room)) {
        const source = { ...point, x: point.x + 4.5, z: point.z - 3.5 };
        survival.audioCue('creak', source, 0.37, point.indoor ? 'Далёкий скрип в башне' : 'Далёкая дверь скрипнула');
      }
    }
    const surface = point.indoor ? (this.world.keeper.stairFlight ? 'iron' : point.floor === 1 ? 'stone' : 'wood')
      : this.expedition.surfaceAt?.(point) ?? (point.zone === 'home' ? 'wood' : 'gravel');
    const combat = survival.attack ? {
      allowed: this.canUseWeapon() && !this.heldCargo(),
      strikeFinale:(from,weapon)=>strikeFinale(this,from,weapon),
      clear: (mob) => point.indoor
        ? this.renderer.clearTowerPath?.(point, { ...mob, y: mob.y + 0.68 }) ?? true
        : this.expedition.lineOfSight?.(point.zone, { ...point, y: point.y + 1.65 },
          { ...mob, y: mob.y + 0.98 }) ?? true,
    } : null;
    survival.step(dt, { ...point, surface }, { moving, running, load: cargoLoad(carried), night: !this.expedition.morning, combat });
    if (survival.health <= 0 && !this.campaign?.story?.run) this.world.director.finish(this.world, { win: false, reason: 'monsters' });
  }

  atOilCrate() {
    return this.mode === 'WALK' && this.renderer.pickupAction(this.world.keeper) === 'takeCanister';
  }

  takeBarrel(point) {
    if (this.heldCargo()) return;
    if (!point.indoor) {
      if (point.zone !== 'home' || !this.expedition.nearBoat()) return;
      const cargo = this.expedition.cargo;
      const index = cargo.findIndex((item) => item.kind === 'oil' && item.container === 'barrel');
      if (index >= 0) this.expedition.carried = cargo.splice(index, 1)[0];
      return;
    }
    if (!this.atOilCrate()) return;
    const oil = this.world.beam.takeFromStorage(10);
    if (oil > 0) this.expedition.carried = { id:'warehouse-'+(++this.survival.serial), kind: 'oil', container: 'barrel', count: oil };
  }

  stock() {
    const { beam, lighthouse } = this.world;
    return { ...this.auxStores, oil: beam.storage, wicks: lighthouse.wicks, boards: lighthouse.boards };
  }

  applyStock(stock) {
    const { oil, wicks, boards, ...aux } = stock;
    this.world.beam.storage = oil;
    this.world.lighthouse.wicks = wicks;
    this.world.lighthouse.boards = boards;
    this.auxStores = aux;
  }

  storeFreight() {
    const cargo = this.expedition.carried;
    if (!cargo || !this.atOilCrate()) return;
    const key = STORE_KEYS[cargo.kind];
    if (!key) return;
    const stock = this.stock();
    const count = Math.min(cargo.count, STORAGE_LIMITS[key] - (stock[key] ?? 0));
    if (!(count > 0)) {
      this.survival.announce('На складе нет места для этого груза', 3);
      return;
    }
    stock[key] = (stock[key] ?? 0) + count;
    this.applyStock(stock);
    this.expedition.recordDeposit?.(cargo, count);
    cargo.count -= count;
    if (cargo.count <= 1e-8) this.expedition.carried = null;
    if(this.expeditionStarted && this.campaign){this.campaign.setWorldDelta(this.expedition.worldDelta());if(this.voyageLog)this.expeditionNotice={text:this.saveVoyage(),until:this.clock+3};}
  }

  pickDropped() {
    if (!this.activeSurvival || this.heldCargo()) return false;
    const point = this.survivalPlayer();
    if (point.afloat) return false;
    const clear = (item) => point.indoor
      ? this.renderer.clearTowerPath?.(point, item) ?? true
      : this.expedition.lineOfSight?.(point.zone, { ...point, y: point.y + 1.35 }, { ...item, y: item.y + 0.3 }) ?? true;
    const item = this.survival.pickup(point, clear);
    if (!item) return false;
    if (point.indoor && item.container === 'canister') this.world.lighthouse.carriedOil = item.count;
    else if (point.indoor && item.kind === 'wick') this.world.lighthouse.carryingWick = true;
    else this.expedition.carried = item;
    return true;
  }

  survivalAction(code) {
    const survival = this.activeSurvival;
    if (!survival || this.paused || this.interfaceOpen || this.usingPanel || this.input.repairGesture || this.world.lighthouse.wickOpen ||
        (this.mode !== 'WALK' && this.mode !== 'EXPEDITION')) return;
    const point = this.survivalPlayer();
    if (point.afloat) return;
    this.survivalAudio?.unlock();
    const cargo = this.heldCargo();
    if (code === 'KeyG') {
      if (!cargo) return;
      survival.drop(cargo, point);
      this.expedition.carried = null;
      this.world.lighthouse.carriedOil = 0;
      this.world.lighthouse.carryingWick = false;
    } else if (code === 'KeyT') {
      if (cargo) return;
      if (!point.indoor && this.expedition.takeCargo?.(this.selectedCargo)) {
        this.selectedCargo = Math.max(0, Math.min(this.selectedCargo, this.expedition.cargo.length - 1));
        return;
      }
      this.takeBarrel(point);
    } else if (code === 'KeyJ') {
      if (survival.health >= 100) return;
      const atStock = this.atOilCrate() && this.auxStores?.medical > 0;
      if (cargo?.kind === 'medical') {
        this.expedition.recordDeposit?.(cargo, 1);
        if (--cargo.count <= 0) this.expedition.carried = null;
      } else if (atStock) {
        this.auxStores.medical--;
      } else {
        survival.announce('Возьмите аптечку в руку или подойдите к складу', 2.5);
        return;
      }
      survival.health = Math.min(100, survival.health + 35);
      if(this.campaign?.story) this.campaign.story.stats.gearUsed++;
      survival.announce('Ольм перевязал рану', 2.5);
    } else if (code === 'KeyV') {
      this.attackWeapon('hook');
    } else {
      const barrier = survival.nearBarrier(point);
      if (!barrier) return;
      const inventory = this.world.lighthouse;
      if (cargo) {
        survival.announce('Освободите руки, чтобы работать с досками', 2);
      } else if (code === 'KeyB' && inventory.boards > 0 && survival.addBoard(barrier)) {
        inventory.boards--;
        survival.noise('board', point, 0.54, !this.expedition.morning);
      } else if (code === 'KeyB' && inventory.boards <= 0) {
        survival.announce('На складе нет досок', 2);
      } else if (code === 'KeyX' && survival.removeBoard(barrier)) {
        inventory.addPart('plank');
      }
    }
  }

  survivalPrompt() {
    const survival = this.activeSurvival;
    if (!survival || this.paused || this.mode === 'BEAM_CONTROL' || !this.isActiveMode()) return '';
    const point = this.survivalPlayer();
    if (point.afloat) return '';
    if (point.indoor) {
      const barrier = survival.nearBarrier(point);
      if (barrier) {
        const part = survival.barriers[barrier];
        if (part.health > 0) return 'Баррикада · ' + Math.ceil(part.health / part.maxHealth * 100) + '% · B — укрепить · X — снять доску';
        return 'B — поставить доску';
      }
    }
    const cargo = this.heldCargo();
    if (point.indoor && this.atOilCrate()) return cargo ? 'F — убрать груз на склад · G — уронить' : 'T — взять бочку с маслом';
    if (cargo) return 'G — уронить груз';
    if (survival.nearDrop(point)) return 'E — поднять груз';
    if (!point.indoor && point.zone === 'home' && this.expedition.nearBoat() &&
        this.expedition.cargo.some((item) => item.container === 'barrel')) return 'T — забрать бочку из лодки';
    if ([...survival.enemies, ...survival.islandEnemies].some((mob) => mob.stage !== 'defeated' &&
        (mob.profile || mob.indoor === point.indoor) && Math.abs(mob.y - point.y) < 2 &&
        Math.hypot(mob.x - point.x, mob.z - point.z) < 8)) return 'ЛКМ / Z — атака · 1 / 2 — оружие';
    return '';
  }

  startShift() {
    if (!this.expeditionStarted || this.mode !== 'WALK' || this.paused || this.interfaceOpen || !this.expedition.morning) return false;
    this.expedition.startNight();
    this.noteSunset();
    return true;
  }

  noteSunset() {
    this.expeditionNotice = { text: this.mode === 'EXPEDITION' ? 'Наступила ночь. Вернитесь к маяку' : 'Ночная смена началась', until: this.clock + 5 };
    this.ui?.caption('Прозвенел сигнал ночной смены');
  }

  advanceExpedition(dt, movement) {
    const e = this.expedition;
    const wasMorning = e.morning;
    const band = e.morning ? Math.floor(e.elapsed / 72) : 5;
    if (!holdStoryWeather(this) && this.weatherBand !== band) {
      this.weatherBand = band;
      const day = this.campaign?.day ?? 1;
      const stronger = day > 1 && (band + day) % 4 === 0;
      const rain = stronger ? .92 : band < 5 && (day+band)%4===3 ? .38 : 0;
      e.setWeather?.({
        windX: stronger ? -0.46 : 0.11 + 0.04 * Math.sin(band),
        windZ: stronger ? 0.36 : -0.08 + 0.04 * Math.cos(day),
        strength: stronger ? 0.86 : band === 5 ? 0.42 : 0.23,
        rain, label: stronger ? 'Шквал с юго-запада, дождь' : rain ? 'Мелкий дождь над рейдом' :
          band === 5 ? 'Ночная дымка, переменный ветер' : 'Слабый береговой ветер',
      });
    }
    e.step(dt, movement);
    for (const event of e.drainBoatEvents?.() || []) {
      const p={...this.survivalPlayer(),x:event.x,z:event.z,zone:event.zone};
      if(event.noise>0) this.activeSurvival?.noise(event.type,p,event.noise,!e.morning);
      else this.activeSurvival?.audioCue(event.type,p,.6);
      if(event.text)this.expeditionNotice={text:event.text,until:this.clock+4};
      if(event.type==='mailAboard' || event.type==='mailPaid') this.saveVoyage();
    }
    if (wasMorning && !e.morning) this.noteSunset();
    else if (e.morning && !this.duskWarned && e.remaining <= 65) {
      this.duskWarned = true;
      this.expeditionNotice = { text: 'Сумерки. До ночной смены около минуты', until: this.clock + 12 };
      this.ui?.caption('Сигнал скорого заката');
      this.activeSurvival?.audioCue('bell', this.survivalPlayer(), 0.65);
    }
  }

  completeIslandGesture(dt) {
    const pressed=this.input.consumeInteract(), e=this.expedition, held=this.input.actionHeld?.has('KeyE');
    if (!pressed && !this.searchGesture) return false;
    const entity=!e.afloat && e.player.zone!=='home' ? e.targeted() : null;
    const op=entity && e.interactionFor(entity);
    const slow=op && !entity.handle && ['open','unlock','operate'].includes(op.type);
    if (!slow || !this.input.actionHeld) { this.searchGesture=null; return pressed; }
    if (pressed) this.searchGesture={id:entity.id,elapsed:0};
    const s=this.searchGesture;
    if (!held || !s || s.id!==entity.id) {this.searchGesture=null;return false;}
    s.elapsed+=dt;
    if(s.elapsed<.65)return false;
    this.searchGesture=null;
    return true;
  }

  stepExpedition(dt) {
    const e = this.expedition, S = CONFIG.sim;
    if (!this.usingPanel && this.completeIslandGesture(dt) && !this.pickDropped()) {
      if(interactFinale(this)) return;
      if (!e.afloat && harborTradeInReach(e.player) && this.ledger?.open('shop')) return;
      const action = e.interact();
      if(action==='read' && FIELD_RECORDS[e.lastAction.id]) {
        e.lastAction.text+=' · Найден архив «'+FIELD_RECORDS[e.lastAction.id].title+'». M → Кампания.';
        this.saveVoyage();
      }
      if (action === 'board' || action === 'land') this.input.clearHeld();
      if (action && e.lastAction?.text) {
        this.expeditionNotice = { text: e.lastAction.text, until: this.clock + 4 };
        const sound=interactionSound(action,e.lastAction);
        if (sound && e.lastAction.noise>0) this.activeSurvival?.noise(sound,this.survivalPlayer(),e.lastAction.noise,!e.morning);
        else if (sound) this.activeSurvival?.audioCue(sound,this.survivalPlayer(),.38);
      }
    }
    if (!this.usingPanel && this.input.consumeCargo()) {
      const warehouse = this.stock();
      const departedFrom=e.boat.mooredAt;
      const action = e.cargoAction(warehouse);
      if(action==='untie' && departedFrom==='home' && this.campaign?.story) this.campaign.story.stats.expeditions++;
      if (action === 'unload') {
        this.applyStock(warehouse);
        this.campaign?.setWorldDelta?.(e.worldDelta());
        const receipt=this.voyageLog ? ' · '+this.saveVoyage() : '';
        this.selectedCargo = 0;
        this.expeditionNotice = { text: 'Припасы доставлены на склад'+receipt, until: this.clock + 4 };
      } else if (action === 'full') {
        this.expeditionNotice = { text: 'Склад заполнен. Остаток в лодке', until: this.clock + 3 };
      }
    }
    this.acc = Math.min(this.acc + dt, S.step * S.maxStepsPerFrame);
    while (this.acc >= S.step && !this.world.finished) {
      const survival = this.activeSurvival;
      const carried = survival ? this.heldCargo() : null;
      const origin = survival ? this.survivalPlayer() : null;
      const {x,y,z} = e.player;
      let movement = this.usingPanel ? {} : { ...this.input.movement(), ...this.movementLook(this.input.consumeLook()) };
      if (survival) movement = survival.movement(movement, carried);
      this.advanceExpedition(S.step, { ...movement, rowEffort: survival?.rowEffort ?? 1 });
      const atDoor = !e.afloat && e.player.zone === 'home' && this.world.layout &&
        passesTowerDoor(z, e.player, true, this.world.keeper.cfg.radius);
      const entering = atDoor && this.doorwayOpen;
      if (atDoor && !entering) Object.assign(e.player, {x,y,z});
      if (!e.morning && !this.campaign?.story?.run) this.world.step(S.step, { beamControl: false, reserveOil: this.helperStep(S.step) });
      if (survival) {
        if (e.boat.pulling && survival.time >= (this.nextBoatEffort ?? 0)) {
          this.nextBoatEffort = survival.time + ROW_PERIOD;
          survival.row(this.survivalPlayer(), !e.morning, e.cargo);
        } else if (!e.boat.pulling) this.nextBoatEffort = 0;
        this.advanceSurvival(S.step, origin, movement, carried);
      }
      this.acc -= S.step;
      if (entering) {
        this.enterLighthouse(e.player);
        break;
      }
    }
  }

  toMenu() {
    this.expeditionStarted = false;
    this.clearPending();
    this.mode = 'MENU';
    this.input.releaseLock();
    this.setPaused(false);
    this.world.reset();
    this.world.keeper.blocked = null;
    this.world.keeper.enableWalking();
    this.renderer.setWorld(this.world);
    this.renderer.resetZoom();
    this.hud.showScreen('menu');
    this.hud.updateCampaign(this.campaign);
    this.survivalAudio?.play([],{active:false});
    document.getElementById('stage-actions')?.classList.add('hidden');
  }

  setPaused(p) {
    this.paused = p;
    this.acc = 0;
    this.last = performance.now();
    this.hud.setPaused(p);
    this.input.clearHeld();
    this.searchGesture=null;
    if (p) { this.input.releaseLock(); this.panel.releaseAll(); }
  }

  togglePause() {
    if (this.isActiveMode()) this.setPaused(!this.paused);
  }

  updateHints() {
    const w = this.world;
    let warning = null, tutorial = null;
    if (this.mode === 'EXPEDITION') {
      const e = this.expedition;
      const notice = this.expeditionNotice;
      this.hud.setHints(this.activeSurvival?.message() ?? (notice && this.clock < notice.until ? notice.text : null), finaleObjective(this) || e.navigation());
      return;
    }
    if (this.isActiveMode()) {
      const off = Math.abs(wrapAngle(w.beam.targetAngle - w.beam.angle)) > CONFIG.lighthouse.turnHintDeg * DEG;
      if (off && w.beamLocked) {
        warning = w.keeper.isOn(4) ? 'Ольм чинит фонарь — луч не управляется' : 'Ольм не у фонаря — луч не управляется';
      }
      else if (off && w.lighthouse.w <= 0) warning = 'Механизм встал — спуститесь на 3-й этаж и вращайте ворот';
      // arriving at the lamp without a wick while it smokes
      const L = w.lighthouse, on4 = w.keeper.isOn(4), needWick = L.smoking && !L.carryingWick && L.wickStage < 2;
      if (on4 && !this.wasOn4 && needWick) this.wickWarnUntil = this.clock + CONFIG.panel.wickWarnSeconds;
      this.wasOn4 = on4;
      if (!warning && needWick && on4 && this.clock < this.wickWarnUntil) warning = 'Сначала возьмите фитиль в Мастерской (2)';
      if (!this.paused) tutorial = this.expeditionStarted && this.expedition.morning ? 'M — маршрут и снаряжение · O — портовый реестр' :
        L.smoking ? 'Фитиль коптит: возьмите новый в Мастерской (2) и замените у Фонаря (4)' : this.tutorial.current(w);
    }
    const notice = this.expeditionNotice;
    if (!warning && notice && this.clock < notice.until) warning = notice.text;
    this.hud.setHints(this.activeSurvival?.message() ?? warning, tutorial);
  }

  updatePresentation(survival) {
    if (!this.ui) return;
    const { settings } = this.ui;
    const active = this.isActiveMode() && !this.paused && !this.interfaceOpen;
    const point = survival && this.survivalPlayer();
    const events = survival?.playEvents() ?? [];
    if (active) {
      for (const event of events) {
        const text = event.caption ?? soundCaption(event.kind);
        if (!text) continue;
        const spatial=event.point && point && !event.kind.startsWith('mail');
        this.ui.caption(text, spatial ? directionFor(point,event.point) : '');
      }
    }
    this.survivalAudio?.play(events,{settings,active,point,weather:this.expedition.weather,boat:this.expedition.boat,
      generatorOn:point?.room?.id==='breakwater/drydock' && this.expedition.opened?.has('breakwater/circuit/signal'),
      repair:this.world.lighthouse?.activity});
    if (!this.livePreparation) this.renderer.applySettings?.(this.graphicsFailed ? this.displaySettings : settings);
    // Text instruments have a slower presentation rate than mouse look and
    // target acquisition. Modal changes and simulation events update immediately.
    if (this.readoutMode===this.mode && this.clock<this.nextReadout && !events.length) return false;
    this.readoutMode=this.mode;
    this.nextReadout=this.clock+.08;
    this.voyageLog?.update();
    this.ledger?.refresh();
    this.expedition.motionScale = settings.bob;
    document.getElementById('stage-actions')?.classList.toggle('hidden', !this.isActiveMode());
    if (this.ui.overlay === 'map') {
      const data = this.expedition.mapData?.();
      this.ui.updateMap({
        ...data, player: point, home: this.expedition.dockById('home').boat, destination:this.expedition.dockById(this.expedition.destination)?.boat, navigation: this.campaign.effects.navigation,
      });
    }
    const $ = (id) => document.getElementById(id);
    $('btn-start-shift')?.classList.toggle('hidden', !(this.mode === 'WALK' && this.expeditionStarted && this.expedition.morning && !this.paused));
    const controls = this.mode === 'BEAM_CONTROL';
    const playing = this.isActiveMode();
    const setHud = (id, value, show) => {
      const node = $(id);
      if (!node) return;
      node.classList.toggle('hidden', !show);
      if (show && node.textContent !== value) node.textContent = value;
    };
    const expeditionView = this.mode === 'EXPEDITION';
    const cargo = this.expedition.cargo[this.selectedCargo];
    const hand = this.heldCargo();
    const weapon = survival && WEAPONS[survival.weapon];
    const ammo = survival?.weapon === 'carbine' ? survival.cartridges : survival?.weapon === 'signal' ? survival.rounds : null;
    const weaponStatus = weapon && ammo != null ? weapon.label + ' · ' + ammo + ' зар.' : weapon?.label;
    setHud('hud-weapon', weaponStatus ?? '', playing && !controls && !this.expedition.afloat && !hand && Boolean(weapon));
    $('reticle')?.classList.toggle('confirmed-hit', Boolean(survival && survival.hitUntil > survival.time));
    setHud('hud-hands',hand ? 'Груз · '+carryName(hand) : 'Руки свободны',
      playing && !this.expedition.afloat && !controls && (Boolean(hand) || !weapon));
    const { boat, headingDegrees } = this.expedition;
    const speed = Math.abs(boat.speed).toFixed(1).replace('.', ',');
    const course = Number.isFinite(headingDegrees) ? `Курс ${headingDegrees}° · ${speed} м/с · ${this.expedition.boatStatus?.() ?? ''}` : '';
    setHud('hud-wind', controls ? 'Завод · ' + Math.round(this.world.lighthouse.w * 100) + '%' : course,
      controls || playing && expeditionView && this.expedition.afloat);
    const underway = active && expeditionView && Boolean(cargo);
    setHud('hud-cargo', underway ? 'Трюм · ' + carryName(cargo) : '', underway);
    setHud('hud-shift', this.expedition.weather?.label ?? '', playing && this.expedition.morning && expeditionView && !this.expedition.afloat);
    const next = controls && this.world.ships.ships.find((ship) => ship.spawnAt > this.world.time);
    setHud('hud-ship',next ? 'Следующее судно через '+Math.ceil(next.spawnAt-this.world.time)+' с' : 'Все суда вышли в море',controls);
    const range = controls && this.world.beam.rays[Math.floor(this.world.beam.rays.length/2)];
    setHud('hud-visibility','Видимость луча · '+Math.round(range)+' м',controls);
    return true;
  }

  frame(now) {
    const monitor=this.performanceDebugger;
    if (!monitor?.enabled) {
      if (!monitor?.beginAdaptiveTick(this,now)) return this.runFrame(now);
      try { return this.runFrame(now); }
      finally { monitor.endAdaptiveTick(); }
    }
    monitor.beginTick(this,now);
    try { this.runFrame(now); }
    finally { monitor.endTick(this); }
  }

  runFrame(now) {
    if (this.preparation && !this.livePreparation) { requestAnimationFrame(t => this.frame(t)); return; }
    if (this.mode==='MENU') {
      this.last=now;
      requestAnimationFrame(t=>this.frame(t));
      return;
    }
    this.renderer.beginFrame?.();
    const S = CONFIG.sim;
    const changedTier = this.renderer.sampleFrameTime?.(now - this.last, !this.livePreparation && this.isActiveMode() && !this.paused && !this.interfaceOpen && !document.hidden);
    if (changedTier) {
      this.prepareDisplay().catch(error => this.loadStatus('Ошибка подготовки графики · '+error.message,0,1));
      requestAnimationFrame(t => this.frame(t));
      return;
    }
    const dt = Math.min(S.maxFrameDt, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.clock += dt;
    if (this.expeditionStarted && this.campaign?.outpost && this.isActiveMode() && !this.paused && !this.interfaceOpen)
      stepOutpost(this,dt);

    if (this.mode === 'EXPEDITION' && !this.paused && !this.interfaceOpen) {
      this.stepExpedition(dt);
    } else if (this.isActiveMode() && !this.paused && !this.interfaceOpen) {
      const survival = this.activeSurvival;
      if (survival && this.mode === 'WALK' && this.input.consumeCargo?.()) this.storeFreight();
      const wasControlling = this.mode === 'BEAM_CONTROL';
      const togglePressed = this.input.consumeToggle();
      if (this.input.consumeInteract() && !this.input.repairGesture && !this.usingPanel) {
        if (this.mode === 'BEAM_CONTROL') {
          this.world.beam.holdCurrent();
          this.mode = 'WALK';
          this.renderer.resetZoom();
          this.input.clearHeld();
        } else if ((!this.expeditionStarted || !this.expedition.morning) && this.renderer.canUseConsole(this.world.keeper)) {
          this.world.beam.holdCurrent();
          this.mode = 'BEAM_CONTROL';
          this.beamViewPitch = CONFIG.camera.beamView.pitch;
          this.input.clearHeld();
        } else if (this.voyageLog && this.mode==='WALK' && boardInReach(this.world.keeper,this.renderer)) {
          this.ui.openOverlay('map');this.voyageLog.switchTab('course');
        } else if (this.renderer.canServiceLamp(this.world.keeper)) {
          const cargo = survival ? this.expedition.carried : null;
          if (cargo?.kind === 'oil') {
            const poured = this.world.beam.pour(cargo.count);
            this.expedition.recordDeposit?.(cargo, poured);
            cargo.count -= poured;
            if (poured > 0) this.world.stats.refills++;
            if (cargo.count <= 1e-8) this.expedition.carried = null;
          } else if (this.world.lighthouse.carriedOil > 0) this.pending.actions.push('pour');
          else this.requestWickService();
        } else if (!this.pickDropped() && !(survival && this.expedition.carried)) {
          const action = this.renderer.pickupAction(this.world.keeper);
          if (action) this.pending.actions.push(action);
        }
      }
      const wheel = this.input.consumeWheel();
      if (this.mode === 'BEAM_CONTROL') this.renderer.setZoom(wheel);
      this.acc += dt;
      let toggle = togglePressed && wasControlling && this.mode === 'BEAM_CONTROL';
      const gesture = this.input.repairGesture;
      if (gesture && gesture.kind !== this.sceneRepairTarget()) this.input.cancelRepairGesture();
      const cleaning = this.panel.sample().cleaning || this.input.glassMovedRecently(now);
      const P = this.pending;
      const wickWasOpen = this.world.lighthouse.wickOpen;
      let steps = 0;
      while (this.acc >= S.step && steps < S.maxStepsPerFrame && !this.world.finished) {
        const look = this.movementLook(this.input.consumeLook());
        const control = this.mode === 'BEAM_CONTROL';
        if (control && !this.usingPanel && look.lookY) {
          const { minPitch, maxPitch } = CONFIG.camera.beamView;
          this.beamViewPitch = clamp(this.beamViewPitch - look.lookY * CONFIG.input.lookSensitivity, minPitch, maxPitch);
        }
        const sceneWind = this.input.consumeWind();
        const windDelta = P.windDelta + (sceneWind && this.sceneRepairTarget() === 'winch' ? sceneWind : 0);
        const origin = survival ? this.survivalPlayer() : null;
        const previousZ = this.world.keeper.z;
        const carried = survival ? this.heldCargo() : null;
        let movement = control || this.usingPanel || this.input.repairGesture || this.mode === 'EXPEDITION' ? {} : { ...this.input.movement(), ...look };
        if (survival) movement = survival.movement(movement, carried);
        // one-shot commands go into the first step; one queued action per step
        if (this.expeditionStarted && this.mode !== 'EXPEDITION') this.advanceExpedition(S.step);
        const preparing = this.expeditionStarted && (this.expedition.morning || Boolean(this.campaign?.story?.run));
        const cmd = {
          beamControl: control,
          aimDelta: control && !this.usingPanel ? look.lookX * CONFIG.input.lookSensitivity : 0,
          toggleMode: toggle, cleaning,
          move: movement,
          action: P.actions.shift() || null, windDelta,
        };
        if (preparing) this.world.prepare(S.step, cmd);
        else this.world.step(S.step, { ...cmd, reserveOil: survival ? this.helperStep(S.step) : 0 });
        if (survival) this.advanceSurvival(S.step, origin, movement, carried);
        toggle = false;
        P.windDelta = 0;
        this.acc -= S.step;
        steps++;
        if (this.mode === 'WALK' && this.world.layout && this.doorwayOpen &&
            passesTowerDoor(previousZ, this.world.keeper, false, this.world.keeper.cfg.radius)) {
          this.leaveLighthouse();
          break;
        }
      }
      if (!wickWasOpen && this.world.lighthouse.wickOpen) {
        this.input.releaseLock();
        this.ui?.setPanel(true);
      } else if (wickWasOpen && !this.world.lighthouse.wickOpen) {
        this.ui?.setPanel(false);
      }
      if (steps >= S.maxStepsPerFrame) this.acc = Math.min(this.acc, S.step);
      if (toggle) this.input.toggleQueued = true; // not consumed this frame — keep for next
    } else {
      this.input.clearHeld();
    }
    tickStory(this,dt);
    const outside = this.mode === 'EXPEDITION' || this.mode==='DEBRIEF' && this.expedition?.player?.zone==='home';
    if (this.isActiveMode() && this.world.finished) {
      this.mode = 'RESULT';
      this.input.clearHeld();
      this.input.releaseLock();
      this.renderer.resetZoom();
      this.settleNight();
    }

    const survival = this.activeSurvival;
    const carried = survival ? this.heldCargo() : null;
    this.performanceDebugger?.section('simulation');
    const newReadout=this.updatePresentation(survival);
    if (newReadout!==false) this.hud.update(this.world, outside ? this.expedition : null, survival, carried,
      survival ? this.assistant : null, this.campaign?.day, this.expeditionStarted ? this.expedition : null, this.mode);
    this.performanceDebugger?.section('hud');
    const consoleReachable = this.mode === 'WALK' && !this.paused && !this.interfaceOpen &&
      (!this.expeditionStarted || !this.expedition.morning) && this.renderer.canUseConsole(this.world.keeper);
    let repairHint = null;
    const repair = this.input.repairGesture?.kind;
    const target = !repair && !consoleReachable ? this.sceneRepairTarget() : null;
    if (repair === 'glass') {
      const progress = Math.round(this.world.lighthouse.glassProgress / CONFIG.lighthouse.glassCleanTime * 100);
      repairHint = `Протирка стекла · ${progress}%`;
    } else if (repair === 'winch') {
      const winding = Math.round(this.world.lighthouse.w * 100);
      repairHint = `Ворот · завод ${winding}%`;
    } else if (target === 'glass') repairHint = 'Стекло — зажмите ЛКМ и двигайте мышью';
    else if (target === 'winch') repairHint = 'Ворот — зажмите ЛКМ и ведите мышь по кругу';
    let prompt = repairHint;
    if (outside && !this.paused && this.mode !== 'RESULT') prompt = this.expedition.prompt();
    if (outside && !this.paused && this.expedition.atEntrance() && this.activeSurvival?.barriers.door.health > 0)
      prompt = 'Вход перекрыт баррикадой';
    if (outside && !this.expedition.afloat && harborTradeInReach(this.expedition.player)) prompt = 'E — портовая лавка';
    if(this.mode==='EXPEDITION' && !this.expedition.afloat && this.expedition.player.zone!=='home' && prompt?.startsWith('E — ')) {
      const target=this.expedition.targeted(), op=this.expedition.interactionFor(target);
      if(target && !target.handle && ['open','unlock','operate'].includes(op?.type))prompt='Удерживайте E — '+op.text;
    }
    if (this.voyageLog && this.mode==='WALK' && boardInReach(this.world.keeper,this.renderer)) prompt='E — лоция · O — контракты';
    if (this.searchGesture) prompt='Ольм работает · '+Math.round(100*this.searchGesture.elapsed/.65)+'% · отпустите E для отмены';
    const defense = this.survivalPrompt();
    if (defense) prompt = prompt ? prompt + ' · ' + defense : defense;
    if(this.mode==='EXPEDITION') prompt=finalePrompt(this)||prompt;
    this.hud.updateInteraction(this.mode, consoleReachable, this.world.beam, prompt);
    if (!this.ui || this.usingPanel || this.world.lighthouse.wickOpen)
      this.panel.update(this.world, survival ? this.expedition.carried : null);
    this.updateHints();
    this.performanceDebugger?.section('interaction');
    const beamViewPitch = this.mode === 'BEAM_CONTROL' ? this.beamViewPitch : null;
    // The opaque CSS title screen fully covers the canvas. Avoid compiling and
    // drawing the night scene behind it before the player starts the morning.
    if (this.mode !== 'MENU') {
      this.renderer.crew = baseCrew(this.campaign?.outpost);
      updateSquadView(this,THREE);
      const shot=watchCamera(this);
      const observing=shot?.watchRise!==undefined;
      if(this.lastObserving!==observing) {
        this.lastObserving=observing;
        if(typeof document!=='undefined') document.body?.classList?.toggle('watching-rise',observing);
      }
      this.renderer.render(this.world, (this.isActiveMode() || this.mode==='DEBRIEF') && !this.paused ? dt : 0, this.clock,
        beamViewPitch, this.expeditionStarted ? this.expedition : null, outside, survival, carried, survival ? this.assistant : null, shot, this.paused);
    }
    requestAnimationFrame((t) => this.frame(t));
  }
}

// ============================================================================
// Self tests
// ============================================================================
function scriptedCommand(world, step) {
  // Aim at the at-sea ship that is closest to the port; toggle mode on a schedule;
  // a simple keeper routine refills oil, changes wicks, winds the weight and wipes the glass.
  let best = null, bestD = Infinity;
  for (const s of world.ships.ships) {
    if (s.state !== STATE.DRIFT && s.state !== STATE.GUIDED) continue;
    const d = Math.hypot(s.x - CONFIG.port.x, s.z - CONFIG.port.z);
    if (d < bestD) { bestD = d; best = s; }
  }
  const aim = best ? { x: best.x, z: best.z } : { x: Math.cos(step * 0.01) * 30, z: Math.sin(step * 0.01) * 30 };
  const toggleMode = step % 1800 === 900;
  const L = world.lighthouse, k = world.keeper, b = world.beam;
  const cmd = { aim, toggleMode, goFloor: null, action: null, windDelta: 0, cleaning: false };
  const at = (n) => { if (!k.isOn(n)) cmd.goFloor = n; return k.isOn(n); };
  if (L.carriedOil > 0) { if (at(4)) cmd.action = 'pour'; }
  else if (L.smoking && (L.carryingWick || L.wickStage >= 2)) {
    if (at(4)) cmd.action = L.wickOpen ? ['wickPull', 'wickInsert', 'wickLight'][L.wickStage] : 'wickOpen';
  }
  else if (b.tank < 1.2 && b.storage > 0) { if (at(1)) cmd.action = 'takeCanister'; }
  else if (L.smoking && L.handsEmpty && L.wicks > 0) { if (at(2)) cmd.action = 'takeWick'; }
  else if (L.w < 0.3) { if (at(3)) cmd.windDelta = 0.3; }
  else if (at(4) && L.c < 0.5) cmd.cleaning = true;
  return cmd;
}

// Random button-mashing: any floor, any action, any time.
function abuseCommand(rng) {
  const actions = [null, 'takeCanister', 'pour', 'takeWick', 'wickOpen', 'wickPull', 'wickInsert', 'wickLight', 'wickClose', 'bogus'];
  return {
    aim: rng.next() < 0.5 ? { x: rng.range(-200, 200), z: rng.range(-200, 200) } : null,
    toggleMode: rng.next() < 0.02,
    goFloor: rng.next() < 0.05 ? Math.floor(rng.range(-1, 7)) : null,
    action: rng.pick(actions),
    windDelta: rng.next() < 0.3 ? rng.range(-1, 1) : 0,
    cleaning: rng.next() < 0.5,
  };
}

function runNight(seed, steps) {
  const w = new World(seed);
  for (let i = 0; i < steps; i++) w.step(CONFIG.sim.step, scriptedCommand(w, i));
  return w;
}

window.runSelfTests = function runSelfTests() {
  const results = [];
  const report = (name, ok, extra = '') => {
    results.push(ok);
    console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${extra ? ' — ' + extra : ''}`);
  };
  const nightSteps = Math.ceil(CONFIG.night.duration / CONFIG.sim.step) + 10;

  // 1. unique ids
  {
    const w = new World(CONFIG.seed);
    const ids = w.ships.ships.map((s) => s.id);
    report('unique ship ids', new Set(ids).size === ids.length && ids.length === CONFIG.night.schedule.length, ids.join(','));
  }

  // 2. invariant during a full simulated night
  {
    const w = new World(CONFIG.seed);
    let bad = 0, firstBad = -1, oilBad = 0;
    for (let i = 0; i < nightSteps; i++) {
      w.step(CONFIG.sim.step, scriptedCommand(w, i));
      const c = w.ships.counts();
      if (c.rescued + c.wrecked + c.atSea + c.pending !== c.total) { bad++; if (firstBad < 0) firstBad = i; }
      if (w.beam.tank < 0 || w.beam.tank > CONFIG.beam.tankCapacity || w.beam.storage < 0 || w.beam.storage > CONFIG.beam.storageCapacity) oilBad++;
    }
    const c = w.ships.counts();
    report(`invariant rescued+wrecked+atSea+pending == total (${CONFIG.night.duration} s)`, bad === 0 && w.invariantViolations === 0,
      `steps=${w.stepCount}, t=${w.time.toFixed(1)}s, rescued=${c.rescued}, wrecked=${c.wrecked}, atSea=${c.atSea}, pending=${c.pending}, outcome=${JSON.stringify(w.director.outcome && { win: w.director.outcome.win, reason: w.director.outcome.reason })}`);
    report('oil stays within [0, capacity]', oilBad === 0);
  }

  // 2b. oil, spare wicks and boards stay within [0, capacity] — scripted play, random mashing, and a flood of deliveries
  {
    const BC = CONFIG.beam, LC = CONFIG.lighthouse;
    const within = (w) => {
      const L = w.lighthouse, b = w.beam;
      return b.tank >= 0 && b.tank <= BC.tankCapacity && b.storage >= 0 && b.storage <= BC.storageCapacity &&
        L.carriedOil >= 0 && L.carriedOil <= LC.canisterLiters &&
        L.wicks >= 0 && L.wicks <= LC.sparesCapacity && L.boards >= 0 && L.boards <= LC.sparesCapacity;
    };
    let bad = 0;
    const rng = new SeededRandom(7);
    for (const mode of ['script', 'abuse']) {
      const w = new World(CONFIG.seed);
      for (let i = 0; i < nightSteps; i++) {
        w.step(CONFIG.sim.step, mode === 'script' ? scriptedCommand(w, i) : abuseCommand(rng));
        if (!within(w) || !w.checkInvariant()) bad++;
      }
    }
    // flood: far more deliveries than a night can bring, then drain everything
    const w = new World(CONFIG.seed), L = w.lighthouse, dt = CONFIG.sim.step;
    w.director.evaluate = () => {}; // this stress run outlasts the night; keep it from ending
    for (let i = 0; i < 50; i++) { L.addPart('wick'); L.addPart('plank'); w.beam.addStorage(CONFIG.shipTypes.barge.oil); if (!within(w)) bad++; }
    const full = { wicks: L.wicks, boards: L.boards, storage: w.beam.storage };
    for (let i = 0; i < 14; i++) {
      for (const [floor, action] of [[2, 'takeWick'], [1, 'takeCanister'], [4, 'pour']]) {
        w.step(dt, { goFloor: floor });
        for (let n = 0; !w.keeper.isOn(floor); n++) {
          if (n > 600) { bad++; break; }
          w.step(dt, {});
          if (!within(w)) bad++;
        }
        w.step(dt, { action }); w.step(dt, { action }); // double clicks
        if (!within(w)) bad++;
      }
      L.carryingWick = false; // pretend the wick was used so the next one can be taken
    }
    report('oil, spare wicks and boards never negative and never above capacity', bad === 0,
      `bad checks=${bad}; after flood wicks=${full.wicks}/${LC.sparesCapacity}, boards=${full.boards}/${LC.sparesCapacity}, storage=${fmtLiters(full.storage, false)}/${BC.storageCapacity} л; after draining wicks=${L.wicks}, storage=${fmtLiters(w.beam.storage, false)}`);
  }

  // 2c. beam direction is frozen while Ольм is not on floor 4 (and while he repairs there)
  {
    const w = new World(CONFIG.seed);
    let bad = 0, away = 0, repairing = 0;
    for (let i = 0; i < 640; i++) {
      const prev = w.beam.angle;
      const cmd = { aim: { x: Math.cos(i * 0.05) * 30, z: Math.sin(i * 0.05) * 30 } };
      if (i === 10) cmd.goFloor = 2; // leave the lamp
      if (i === 300) cmd.goFloor = 4; // come back
      if (i >= 500 && i < 560) cmd.cleaning = true; // repairing on floor 4: wiping the glass
      if (i === 560) { w.lighthouse.smoking = true; w.lighthouse.carryingWick = true; cmd.action = 'wickOpen'; } // lamp close-up
      if (i === 590) cmd.action = 'wickPull';
      if (i === 620) cmd.action = 'wickClose';
      w.step(CONFIG.sim.step, cmd);
      if (!w.keeper.isOn(4)) { away++; if (w.beam.angle !== prev) bad++; }
      else if (w.lighthouse.repairing) { repairing++; if (w.beam.angle !== prev) bad++; }
    }
    const turnedAfter = (() => { const a = w.beam.angle; w.step(CONFIG.sim.step, { aim: { x: -30, z: 5 } }); return w.beam.angle !== a; })();
    report('beam direction does not change while Ольм is not on floor 4 or is repairing', bad === 0 && away > 300 && repairing >= 100 && turnedAfter,
      `steps away=${away}, steps repairing=${repairing}, changed=${bad}, turns again when free=${turnedAfter}`);
  }

  // 2d. floor travel time: CONFIG.keeper.floorTravelTime (1.5 s) per floor
  {
    const w = new World(CONFIG.seed);
    const trips = [[4, 3], [3, 1], [1, 4], [4, 2]];
    const times = [];
    let ok = true;
    for (const [from, to] of trips) {
      if (!w.keeper.isOn(from)) ok = false;
      let n = 0;
      w.step(CONFIG.sim.step, { goFloor: to }); n++;
      while (!w.keeper.isOn(to) && n < 1000) { w.step(CONFIG.sim.step, {}); n++; }
      const t = n * CONFIG.sim.step, expect = Math.abs(to - from) * CONFIG.keeper.floorTravelTime;
      times.push(`${from}→${to}: ${t.toFixed(2)} s`);
      if (Math.abs(t - expect) > 1e-6) ok = false;
    }
    const t14 = times.find((t) => t.startsWith('1→4'));
    report('floor travel takes 1.5 s per floor (1 → 4 = 4.5 s)', ok && CONFIG.keeper.floorTravelTime === 1.5 && t14 === '1→4: 4.50 s', times.join(', '));
  }

  // 2e. a repair interrupted by leaving the floor keeps its progress
  {
    const w = new World(CONFIG.seed);
    const dt = CONFIG.sim.step, L = w.lighthouse, LC = CONFIG.lighthouse;
    for (let i = 0; i < 120; i++) w.step(dt, {}); // glass gets a little dirty
    for (let i = 0; i < 60; i++) w.step(dt, { cleaning: true }); // wipe 1 s
    const p1 = L.glassProgress;
    w.step(dt, { goFloor: 3, cleaning: true });
    for (let i = 0; i < 90; i++) w.step(dt, { cleaning: true }); // still "wiping" but away
    const pAway = L.glassProgress;
    w.step(dt, { goFloor: 4 });
    for (let k = 0; !w.keeper.isOn(4) && k < 600; k++) w.step(dt, {});
    let more = 0;
    do { w.step(dt, { cleaning: true }); more++; } while (L.glassProgress > 0 && more < 600); // progress resets when done
    const cleanNow = L.c >= 1 - dt / LC.glassDirtyTime - 1e-9; // wiped, minus this step's fresh soot
    const glassOk = Math.abs(p1 - 1) < 1e-6 && pAway === p1 && Math.abs(more * dt - (LC.glassCleanTime - p1)) < 2 * dt && cleanNow;

    // winch: half a circle, leave, come back, the other half completes +0.25
    L.w = 0.5;
    w.step(dt, { goFloor: 3 });
    for (let k = 0; !w.keeper.isOn(3) && k < 600; k++) w.step(dt, {});
    w.step(dt, { windDelta: Math.PI });
    const acc1 = L.windAcc;
    w.step(dt, { goFloor: 1 });
    for (let i = 0; i < 30; i++) w.step(dt, { windDelta: 0.5 });
    const accAway = L.windAcc;
    w.step(dt, { goFloor: 3 });
    for (let k = 0; !w.keeper.isOn(3) && k < 600; k++) w.step(dt, {});
    const wBefore = L.w;
    w.step(dt, { windDelta: Math.PI });
    const winchOk = Math.abs(acc1 - Math.PI) < 1e-9 && accAway === acc1 && Math.abs(L.w - (wBefore + LC.windPerCircle)) < 1e-9;
    report('repair interrupted by leaving keeps its progress', glassOk && winchOk,
      `glass ${p1.toFixed(2)}s → away ${pAway.toFixed(2)}s → finished after ${(more * dt).toFixed(2)}s more; winch ${acc1.toFixed(2)} → away ${accAway.toFixed(2)} → w ${wBefore.toFixed(2)}→${L.w.toFixed(2)}`);
  }

  // 2f. after refilling an empty lamp the light turns back on
  {
    const w = new World(CONFIG.seed), dt = CONFIG.sim.step, b = w.beam, L = w.lighthouse;
    b.tank = 0.01;
    let n = 0;
    while (b.lampOn && n < 600) { w.step(dt, {}); n++; }
    const wentOut = !b.lampOn && b.tank === 0;
    const walk = (f) => { w.step(dt, { goFloor: f }); for (let k = 0; !w.keeper.isOn(f) && k < 600; k++) w.step(dt, {}); };
    walk(1);
    const storageBefore = b.storage;
    w.step(dt, { action: 'takeCanister' });
    const took = L.carriedOil;
    walk(4);
    const stillOff = !b.lampOn;
    w.step(dt, { action: 'pour' });
    const relit = b.lampOn && b.tank > 0 && L.carriedOil === 0;
    w.step(dt, {});
    report('after refilling an empty lamp the light turns back on', wentOut && stillOff && relit && b.lampOn && took === CONFIG.lighthouse.canisterLiters,
      `went out=${wentOut}, carried ${fmtLiters(took, true)} from ${fmtLiters(storageBefore, true)}, off until poured=${stillOff}, on after pour=${relit}, tank=${fmtLiters(b.tank, true)}`);
  }

  // 2g. wick replacement: count, cancelling, when smoking stops, one item in hands
  {
    const dt = CONFIG.sim.step;
    const make = () => {
      const w = new World(CONFIG.seed);
      w.director.evaluate = () => {}; // keep the night going for the whole scenario
      const L = w.lighthouse;
      L.smoking = true; // the wick smokes
      const total = () => L.wicks + (L.carryingWick ? 1 : 0);
      const walk = (f) => { w.step(dt, { goFloor: f }); for (let k = 0; !w.keeper.isOn(f) && k < 600; k++) w.step(dt, {}); };
      const act = (a) => w.step(dt, { action: a });
      return { w, L, total, walk, act };
    };

    // (a) wick count decreases exactly once per replacement — even with repeated clicks
    {
      const { L, total, walk, act } = make();
      const t0 = total(), trace = [];
      walk(2); act('takeWick'); act('takeWick'); trace.push(total());
      walk(4); act('wickOpen'); act('wickPull'); act('wickPull'); trace.push(total());
      act('wickInsert'); act('wickInsert'); trace.push(total());
      act('wickLight'); act('wickLight'); act('wickInsert'); trace.push(total());
      const ok = trace[0] === t0 && trace[1] === t0 && trace[2] === t0 - 1 && trace[3] === t0 - 1 && !L.smoking && !L.carryingWick;
      report('wick count decreases exactly once per replacement', ok, `total wicks: start ${t0} → in hand ${trace[0]} → pulled ${trace[1]} → inserted ${trace[2]} → lit ${trace[3]}`);
    }

    // (b) cancelling before step 2 (Esc or leaving the floor) keeps the wick and finished steps
    {
      const { w, L, total, walk, act } = make();
      walk(2); act('takeWick');
      const t0 = total();
      walk(4); act('wickOpen'); act('wickPull');
      act('wickClose'); // Esc
      const afterEsc = { open: L.wickOpen, total: total(), inHand: L.carryingWick, stage: L.wickStage };
      act('wickOpen');
      walk(1); // leave the floor with the close-up open
      const afterLeave = { open: L.wickOpen, total: total(), inHand: L.carryingWick, stage: L.wickStage };
      walk(4); act('wickOpen');
      const resumed = L.wickOpen && L.wickStage === 1;
      const ok = !afterEsc.open && afterEsc.total === t0 && afterEsc.inHand && afterEsc.stage === 1 &&
        !afterLeave.open && afterLeave.total === t0 && afterLeave.inHand && afterLeave.stage === 1 && resumed && L.smoking && w.keeper.isOn(4);
      report('cancelling before step 2 does not consume a wick', ok,
        `after Esc: wicks ${afterEsc.total}/${t0}, in hand=${afterEsc.inHand}, step kept=${afterEsc.stage}; after leaving: wicks ${afterLeave.total}/${t0}, closed=${!afterLeave.open}; reopened at step ${L.wickStage + 1}`);
    }

    // (c) smoking stops only after step 3 (lighting before the new wick is in does nothing)
    {
      const { L, walk, act } = make();
      const seen = [];
      walk(2); act('takeWick');
      walk(4); act('wickLight'); seen.push(L.smoking);
      act('wickOpen'); act('wickLight'); seen.push(L.smoking);
      act('wickPull'); act('wickLight'); seen.push(L.smoking);
      act('wickInsert'); seen.push(L.smoking);
      act('wickLight'); seen.push(L.smoking);
      const ok = seen.slice(0, 4).every(Boolean) && seen[4] === false && !L.wickOpen && L.wickStage === 0;
      report('smoking stops only after step 3', ok, `smoking after: early light=${seen[0]}, open+light=${seen[1]}, pull+light=${seen[2]}, insert=${seen[3]}, light=${seen[4]}`);
    }

    // (d) Ольм never holds two items: explicit attempts + random mashing for a whole night
    {
      const { w, L, walk, act } = make();
      walk(2); act('takeWick');
      walk(1); act('takeCanister');
      const blocked1 = L.carryingWick && L.carriedOil === 0;
      L.carryingWick = false; // put it back
      L.wicks += 1;
      act('takeCanister');
      walk(2); act('takeWick');
      const blocked2 = L.carriedOil > 0 && !L.carryingWick;
      let both = 0;
      const rng = new SeededRandom(11), w2 = new World(CONFIG.seed);
      w2.director.evaluate = () => {};
      for (let i = 0; i < nightSteps; i++) {
        if (i % 600 === 0) w2.lighthouse.smoking = true;
        w2.step(dt, abuseCommand(rng));
        if (w2.lighthouse.carriedOil > 0 && w2.lighthouse.carryingWick) both++;
      }
      report('Ольм never holds two items', blocked1 && blocked2 && both === 0 && !(L.carriedOil > 0 && L.carryingWick),
        `canister refused while holding a wick=${blocked1}, wick refused while holding a canister=${blocked2}, steps with two items in random play=${both}`);
    }
  }

  // 3. restart gives identical initial state
  {
    const w = new World(CONFIG.seed);
    const a = JSON.stringify(w.snapshot());
    for (let i = 0; i < nightSteps / 2; i++) w.step(CONFIG.sim.step, scriptedCommand(w, i));
    w.reset();
    const b = JSON.stringify(w.snapshot());
    report('restart gives identical initial state', a === b);
  }

  // 4. night pacing: duration, spawn window and spawn distance from the lighthouse
  {
    const w = new World(CONFIG.seed);
    const sec = Math.ceil(w.director.remaining);
    const clock = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const spawnedBy = [];
    const spawnSteps = Math.ceil(CONFIG.night.spawnWindow / CONFIG.sim.step) + 1;
    for (let i = 0; i < spawnSteps; i++) {
      w.step(CONFIG.sim.step, {});
      for (const s of w.ships.ships) {
        if (s.spawnTime >= 0 && !spawnedBy.includes(s)) spawnedBy.push(s);
      }
    }
    const O = CONFIG.beam.origin, S = CONFIG.ships;
    const dists = spawnedBy.map((s) => Math.hypot(s.spawnX - O.x, s.spawnZ - O.z));
    const hw = CONFIG.map.width / 2, hd = CONFIG.map.depth / 2, eps = 1e-6;
    const onEdge = spawnedBy.every((s) => Math.abs(Math.abs(s.spawnX) - (hw - S.spawnInset)) < eps || Math.abs(Math.abs(s.spawnZ) - (hd - S.spawnInset)) < eps);
    const distOk = onEdge && dists.every((d) => d >= S.spawnRadiusMin - eps && d <= S.spawnRadiusMax + eps);
    report(`night pacing (clock starts at ${clock}, all ships spawn within ${CONFIG.night.spawnWindow} s, ${S.spawnRadiusMin}–${S.spawnRadiusMax} m out at the edges)`,
      clock === '4:00' && CONFIG.night.spawnWindow === 150 && spawnedBy.length === CONFIG.night.schedule.length && distOk,
      `spawned=${spawnedBy.length}, dist=${dists.map((d) => d.toFixed(1)).join('/')}`);
  }

  // 5. determinism
  {
    const a = JSON.stringify(runNight(CONFIG.seed, nightSteps).snapshot());
    const b = JSON.stringify(runNight(CONFIG.seed, nightSteps).snapshot());
    report('same seed + same commands = same final state', a === b);
  }

  const ok = results.every(Boolean);
  console.log(`Self tests: ${results.filter(Boolean).length}/${results.length} passed`);
  return ok;
};

window.__game = new GameEngine();
