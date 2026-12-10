import { IslandThreats } from './island-threats.js';
import {newBelowSchedule,startBelow,stepBelow} from './awakening-creature-events.js';
import {gearRecoveryPenalty,wearGear} from './outpost-catalog.js';
import { towerGround, towerRoute, towerRouteBetween, crossesTowerBarrier } from './tower-layout.js';

const TAU = 2 * Math.PI;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const horizontal = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const floorHeight = (floor) => 1.55 + 2.55 * (floor - 1);

export const BARRIERS = {
  door: { id: 'door', name: 'вход', x: 0, y: 1.55, z: 4.83, width: 1.13 },
  stair: { id: 'stair', name: 'лестница', x: 3.2, y: 1.55, z: 2.82, width: 0.86 },
};

const NODES = [
  [0, 0.9, 8.35], [0, 1.22, 6.55], [0, 1.55, 5.28],
  [0, 1.55, 4.15], [0.6, 1.55, 3.15], [3.2, 1.55, 3.05],
  [3.2, 4.1, -3.05], [4.28, 4.1, -3.05], [4.28, 6.65, 3.05],
  [3.2, 6.65, 3.05], [3.2, 9.2, -3.05],
].map(([x, y, z]) => ({ x, y, z }));
const FLOOR_NODE = [0, 4, 6, 8, 10];
const STAIR_STARTS = [null, null, { x: 1.65, z: -3.05 }, { x: 1.65, z: 3.05 }, { x: 1.65, z: -3.05 }];
const BOARD_HEALTH = 28;
const MAX_BOARDS = 3;

export function cargoLoad(item) {
  if (!item) return 0;
  if (item.kind === 'oil') return item.container === 'barrel' ? 0.65 + item.count * 0.035 : 0.2 + item.count * 0.04;
  if (item.kind === 'board') return Math.min(0.6, item.count * 0.22);
  return 0.08;
}

function inFront(point, target) {
  const d = horizontal(point, target);
  return d < 0.2 || (-Math.sin(point.yaw) * (target.x - point.x) - Math.cos(point.yaw) * (target.z - point.z)) / d >= 0.44;
}

function advanceTo(mob, target, step) {
  const dx = target.x - mob.x, dy = target.y - mob.y, dz = target.z - mob.z;
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 0.035) return true;
  const factor = Math.min(1, step / distance);
  if (Math.abs(dx) + Math.abs(dz) > 0.045) mob.heading = Math.atan2(dx, dz);
  mob.x += dx * factor;
  mob.y += dy * factor;
  mob.z += dz * factor;
  return factor >= 1;
}

export const WEAPONS = {
  hook: { label: 'Багор', startup: 0.22, recovery: 0.72, cost: 16, damage: 42, range: 2.35, stun:2.5, noise:.58 },
  signal: { label: 'Сигнальный пистолет', startup: 0.12, recovery: 1.1, cost: 0, damage: 94, range: 18, stun:2, noise:.92, ammo:'rounds' },
  prybar: { label:'Монтировка', startup:.13, recovery:.48, cost:10, damage:34, range:1.70, stun:1.15, noise:.34, purchased:true },
  carbine: { label:'Палубный карабин', startup:.09, recovery:.58, cost:0, damage:62, range:26, stun:.85, noise:1.12, ammo:'cartridges', purchased:true },
};

function facingShot(point, target) {
  const pitch = point.pitch ?? 0;
  const dx = target.x - point.x, dz = target.z - point.z;
  const dy = target.y + 0.98 - point.y - 1.65;
  const distance = Math.hypot(dx, dy, dz);
  const along = (-Math.sin(point.yaw) * dx - Math.cos(point.yaw) * dz) * Math.cos(pitch) + dy * Math.sin(pitch);
  return along > 0 && distance * distance - along * along < 0.45 ** 2 ? distance : Infinity;
}

export class Survival {
  constructor(layout = null) {
    this.layout = layout;
    this.barrierLayout = layout?.barriers ?? BARRIERS;
    this.reset();
  }

  connectIslands(expedition) {
    this.islandThreats = new IslandThreats(expedition);
    if(expedition.awakeningCampaign?.story)this.belowEvent=newBelowSchedule(expedition);
  }
  forceBelow(kind,point) {
    const e=this.islandThreats?.expedition;
    if(!e)return false;
    return startBelow(this,kind,point ?? {...(e.afloat?e.boat:e.player),yaw:e.player.yaw,afloat:e.afloat},true);
  }
  get islandEnemies() { return this.islandThreats?.visible ?? []; }
  get storyStats() { return this.islandThreats?.expedition?.awakeningCampaign?.story?.stats; }

  audioCue(kind, point, level, caption) {
    if (this.events.length < 24) this.events.push({ kind, level, point: { ...point }, caption });
  }

  reset(effects = {}) {
    this.rowCost = effects.rowCost ?? 1;
    this.cargoNoise = effects.cargoNoise ?? 1;
    this.boardStrength = effects.boardStrength ?? BOARD_HEALTH;
    this.stamina = 100;
    this.health = 100;
    this.time = 0;
    this.lastEffort = -Infinity;
    this.nextFootstep = 0;
    this.nextIncursion = 0;
    this.nextSwing = 0;
    this.swingTime = -Infinity;
    this.weapon = 'hook';
    this.rounds = 3;
    this.armory = null;
    this.looseCartridges = 0;
    this.reloadUntil = 0;
    this.reloadDuration = 1.6;
    this.attack = null;
    this.attackReady = 0;
    this.flashUntil = 0;
    this.hitUntil = 0;
    this.heardUntil = 0;
    this.lastNoise=null;
    this.heardLevel = 0;
    this.alert = null;
    this.events = [];
    this.enemies = [];
    this.belowEvent=null;
    this.belowPose=null;
    this.belowShadow=null;
    this.drops = [];
    this.serial = 0;
    this.barriers = Object.fromEntries(Object.keys(this.barrierLayout).map((id) => [id, { boards: 0, health: 0, maxHealth: 0 }]));
  }

  movement(move, carried) {
    const load = cargoLoad(carried);
    return {
      ...move, running: Boolean(move.running && this.stamina >= 12),
      speedFactor: 1 - Math.min(0.32, load * 0.24) - (this.stamina < 8 ? 0.13 : 0),
    };
  }

  get rowEffort() { return 0.48 + 0.52 * Math.min(1, this.stamina / 38); }
  get noiseLevel() { return this.time < this.heardUntil ? this.heardLevel : 0; }

  useStamina(amount) {
    this.stamina = Math.max(0, this.stamina - amount);
    this.lastEffort = this.time;
  }

  row(point, night = false, cargo = []) {
    const burden = cargo.reduce((sum, item) => sum + cargoLoad(item), 0);
    this.useStamina((4.2 + Math.min(2.4, burden)) * this.rowCost);
    this.noise('row', point, 0.42 + Math.min(0.2, burden * 0.06 * this.cargoNoise), night);
  }

  announce(text, seconds = 4) { this.alert = { text, until: this.time + seconds }; }
  message() { return this.alert?.until > this.time ? this.alert.text : null; }
  playEvents() { return this.events.splice(0); }

  noise(kind, point, level, night, force = false) {
    const acoustic={kind,point:{...point},level,emittedAt:this.time,expiresAt:this.time+Math.min(3.2,.7+level*2),
      radius:level*39*(point.afloat?1.7:1)};
    this.lastNoise=acoustic;
    if(this.events.length<24)this.events.push(acoustic);
    this.islandThreats?.hear(kind, acoustic.point, level, this.time, acoustic);
    this.heardLevel = Math.max(this.noiseLevel, level);
    this.heardUntil = this.time + (force ? 3.1 : 0.8);
    const target = { x: point.x, y: point.y, z: point.z, indoor: point.indoor, floor: point.floor, zone: point.zone };
    for (const mob of this.enemies) {
      if (mob.stage === 'retreat' || mob.stage === 'defeated') continue;
      const obstruction = mob.indoor !== point.indoor ? 0.68 : 1;
      const roomSeparation = Math.abs(mob.y - point.y) * 2.2;
      if (force || horizontal(mob, point) + roomSeparation <= level * 26 * obstruction) {
        mob.target = target;
        mob.interestUntil = this.time + 19;
      }
    }
    const nearLighthouse = point.indoor || (point.zone === 'home' || point.zone === 'sea' || !point.zone) &&
      Math.hypot(point.x, point.z) < 19;
    if (force) {
      this.spawnGroup(target, 2);
      this.nextIncursion = Math.max(this.nextIncursion, this.time + 24);
      this.announce('Удар бочки услышали на причале', 5);
    } else if (night && level >= 0.79 && nearLighthouse && this.time >= this.nextIncursion && this.enemies.length < 5) {
      this.spawnGroup(target, 1);
      this.nextIncursion = this.time + 34;
      this.announce('У причала послышались тяжёлые шаги', 4);
    }
  }

  spawnGroup(target, count) {
    for (let i = 0; i < count; i++) {
      const id = ++this.serial;
      const side = id % 2 ? 1 : -1;
      const start=this.layout?.homeApproach?.[0] ?? NODES[0];
      this.enemies.push({
        id, archetype:'diver', x:start.x+side*.31, y:start.y, z:start.z-i*.40,
        navFloor: 0, path: null, pathGoal: 0, health: 84, windupUntil: 0, recoverUntil: 0,
        heading: Math.PI, stage: 'approach', indoor: false, index: -1, branch: false, branchNode: false,
        target, interestUntil: this.time + 43, born: this.time + i * 0.55,
        nextHit: 0, nextBash: 0, stunnedUntil: 0,
      });
    }
  }

  drop(item, point) {
    this.dropCount=-1;
    this.drops.push({
      ...item, id: item.id ?? 'drop-' + (++this.serial), zone: point.zone, indoor: point.indoor, floor: point.floor,
      x: point.x, z: point.z, y: point.y + 0.62, ground: point.y, velocity: 0,
      impacted: false, settled: false,
    });
  }

  indexDrops() {
    if (this.dropList===this.drops && this.dropCount===this.drops.length) return;
    this.dropList=this.drops;
    this.dropCount=this.drops.length;
    this.movingDrops=new Set();
    this.dropCells=new Map();
    for (const item of this.drops) {
      if (!item.settled) this.movingDrops.add(item);
      if (this.dropCount<=32) continue;
      const key=Math.floor(item.x/8)+','+Math.floor(item.z/8);
      let cell=this.dropCells.get(key);
      if (!cell) this.dropCells.set(key,cell=[]);
      cell.push(item);
    }
  }

  nearDrop(point, clear = () => true) {
    this.indexDrops();
    let nearest = null, best = 1.75;
    let candidates=this.drops;
    if (this.dropCells.size && this.simulationCulling!==false) {
      candidates=[];
      for (let x=Math.floor((point.x-best)/8);x<=Math.floor((point.x+best)/8);x++)
        for (let z=Math.floor((point.z-best)/8);z<=Math.floor((point.z+best)/8);z++) {
          const cell=this.dropCells.get(x+','+z);
          if (cell) candidates.push(...cell);
        }
    }
    for (const item of candidates) {
      if (!item.impacted || item.indoor !== point.indoor || item.zone !== point.zone ||
          Math.abs(item.ground - point.y) > 1.1 || !inFront(point, item)) continue;
      const d = horizontal(point, item);
      if (d < best && clear(item)) { nearest = item; best = d; }
    }
    return nearest;
  }

  pickup(point, clear) {
    const item = this.nearDrop(point, clear);
    if (!item) return null;
    this.drops.splice(this.drops.indexOf(item), 1);
    this.dropCount=-1;
    return { id: item.id, kind: item.kind, container: item.container, count: item.count };
  }

  updateDrops(dt, night) {
    this.indexDrops();
    for (const item of this.simulationCulling===false || this.dropCount<=32 ? this.drops : this.movingDrops) {
      if (item.settled) continue;
      item.velocity -= dt * 9.81;
      item.y += item.velocity * dt;
      if (item.y > item.ground) continue;
      item.y = item.ground;
      if (!item.impacted) {
        item.impacted = true;
        const barrel = item.kind === 'oil' && item.container === 'barrel';
        this.noise(barrel ? 'barrel' : 'drop', item, barrel ? 1.6 : 0.33 + cargoLoad(item) * 0.55, night, barrel && item.indoor);
      }
      if (Math.abs(item.velocity) < 1) {
        item.settled = true;
        this.movingDrops.delete(item);
      } else {
        item.velocity *= -0.28;
      }
    }
  }

  nearBarrier(point) {
    if (!point.indoor || point.floor !== 1) return null;
    const candidates = Object.values(this.barrierLayout).filter((part) => horizontal(point, part) < 1.75 &&
      Math.abs(point.y - part.y) < 0.85 && inFront(point, part));
    return candidates.sort((a, b) => horizontal(point, a) - horizontal(point, b))[0]?.id ?? null;
  }

  addBoard(id) {
    const part = this.barriers[id];
    if (!part || part.boards >= MAX_BOARDS) return false;
    part.boards++;
    part.maxHealth += this.boardStrength;
    part.health += this.boardStrength;
    return true;
  }

  removeBoard(id) {
    const part = this.barriers[id];
    if (!part || !part.boards) return false;
    part.boards--;
    part.maxHealth -= this.boardStrength;
    part.health = Math.min(part.health, part.maxHealth);
    return true;
  }

  blocksStair(point, x, z) {
    if (this.layout) {
      return Object.entries(this.barrierLayout).some(([id, part]) => this.barriers[id].health > 0 &&
        crossesTowerBarrier(part, point, { x, y: point.y, z }, 0.16));
    }
    if (this.barriers.stair.health <= 0 || !(point.isOn?.(1) ?? point.floor === 1)) return false;
    const stair = BARRIERS.stair;
    const start = point.z - stair.z, end = z - stair.z;
    if (start === end || start * end > 0) return false;
    const intercept = point.x + (x - point.x) * start / (start - end);
    return Math.abs(intercept - stair.x) <= stair.width / 2;
  }

  bash(mob, id) {
    const part = this.barriers[id];
    if (part.health <= 0) return false;
    if (mob.stage !== 'retreat') mob.stage = 'bash';
    if (this.time >= mob.nextBash) {
      mob.nextBash = this.time + 1.3;
      part.health = Math.max(0, part.health - 7);
      part.boards = Math.ceil(part.health / this.boardStrength);
      part.maxHealth = part.boards * this.boardStrength;
      this.audioCue('board', this.barrierLayout[id], 0.58, 'Удар по баррикаде');
      if (!part.health) this.announce('Баррикада проломлена', 4);
    }
    return true;
  }

  equip(name) {
    if (!this.hasWeapon(name) || this.attack) return false;
    this.weapon = name;
    return true;
  }

  hasWeapon(name) {
    return Object.hasOwn(WEAPONS,name) && (!WEAPONS[name].purchased || this.armory?.weapons.includes(name));
  }

  get cartridges() { return this.armory?.cartridges ?? this.looseCartridges; }
  set cartridges(value) {
    const count=Number.isSafeInteger(value) ? Math.min(18,Math.max(0,value)) : 0;
    if(this.armory) this.armory.cartridges=count;
    else this.looseCartridges=count;
  }

  startAttack(name = this.weapon) {
    const weapon = WEAPONS[name];
    if (!this.hasWeapon(name) || this.attack || this.time < this.attackReady || this.time < this.nextSwing) return false;
    if (this.stamina < weapon.cost || weapon.ammo && this[weapon.ammo] <= 0) {
      this.announce(weapon.ammo ? name==='signal' ? 'Сигнальные заряды кончились' : 'Патроны кончились' : 'Нужно перевести дух', 1.5);
      return false;
    }
    this.attack = { name, started: this.time, contact: this.time + weapon.startup };
    this.attackReady = this.attack.contact + weapon.recovery*(1+gearRecoveryPenalty(this.armory,name)/100);
    if (weapon.cost > 0) this.useStamina(weapon.cost);
    return true;
  }

  finishAttack(point, night, combat) {
    const attack = this.attack;
    if (!attack || this.time < attack.contact) return;
    this.attack = null;
    if (point.afloat || !combat?.allowed) return;
    if (!this.hasWeapon(attack.name)) return;
    const weapon=WEAPONS[attack.name];
    if (!weapon.ammo) {
      this.swingTime = this.time;
      this.noise('swing', point, weapon.noise, night);
      if(combat.strikeFinale?.(point,weapon)) {
        this.hitUntil=this.time+.22;
        wearGear(this.armory,attack.name);
      } else if(this.strikeHook(point, combat.clear, weapon)==='hit')wearGear(this.armory,attack.name);
      return;
    }
    if(this[weapon.ammo]<=0) return;
    this[weapon.ammo]--;
    const stats=this.storyStats;
    if(stats)stats.gearUsed=(stats.gearUsed??0)+1;
    this.flashUntil = this.time + 0.14;
    this.noise(attack.name, point, weapon.noise, night);
    if(attack.name==='carbine') {
      wearGear(this.armory,attack.name);
      this.armory.shotsInClip=(this.armory.shotsInClip+1)%3;
      if(!this.armory.shotsInClip && this.cartridges) {
        this.reloadDuration=1.6*(1+gearRecoveryPenalty(this.armory,attack.name)/100);
        this.reloadUntil=this.attackReady=this.time+this.reloadDuration;
        this.audioCue('reload',point,.38,'Перезарядка карабина');
      }
    }
    if(combat.strikeFinale?.(point,weapon)) {
      this.hitUntil=this.time+.22;
      return;
    }
    const targets = [...this.enemies, ...this.islandEnemies]
      .filter((mob) => !['emerge', 'gone', 'defeated'].includes(mob.stage) &&
        (!mob.zone || mob.zone === point.zone) && (mob.profile || mob.indoor === point.indoor))
      .map((mob) => ({ mob, distance: facingShot(point, mob) }))
      .filter(({ distance }) => distance <= weapon.range)
      .sort((a, b) => a.distance - b.distance);
    const impact = targets.find(({ mob }) => (!point.indoor || !this.blocksStair(point, mob.x, mob.z)) &&
      (combat.clear?.(mob) ?? true));
    if (impact && this.damageTarget(impact.mob, weapon.damage, weapon.stun)) this.hitUntil = this.time + 0.22;
  }

  damageTarget(target, force, stun) {
    if(target.stage==='defeated' || target.health===0)return false;
    if (target.profile) {
      const applied=this.islandThreats?.hit?.(target,force,stun,this) ?? false;
      if(applied && target.stage==='defeated' && this.storyStats)this.storyStats.kills=(this.storyStats.kills??0)+1;
      return applied;
    }
    target.health = Math.max(0, (target.health ?? 84) - force);
    target.windupUntil = 0;
    target.windup = false;
    if (target.health <= 0) {
      if(this.storyStats)this.storyStats.kills=(this.storyStats.kills??0)+1;
      target.stage = 'defeated';
      target.despawnAt = this.time + 6;
      this.announce('Тварь повержена', 1.8);
    } else {
      target.stunnedUntil = this.time + stun;
      target.nextHit = target.stunnedUntil + 0.4;
      this.announce('Монстр отступил', 1.8);
    }
    this.audioCue('impact', target, 0.52);
    return true;
  }

  swing(point, night = false) {
    if (this.time < this.nextSwing || this.stamina < 16) return null;
    this.nextSwing = this.time + 0.72;
    this.swingTime = this.time;
    this.useStamina(16);
    this.noise('swing', point, 0.58, night);
    return this.strikeHook(point);
  }

  strikeHook(point, clear = () => true, weapon=WEAPONS.hook) {
    let target = null, best = weapon.range;
    for (const mob of this.enemies) {
      if (mob.indoor !== point.indoor || mob.stage === 'emerge' || mob.stage === 'gone' || mob.stage === 'defeated' ||
          Math.abs(mob.y - point.y) > 0.85 || !inFront(point, mob)) continue;
      if (point.indoor && this.blocksStair(point, mob.x, mob.z) || !clear(mob)) continue;
      const d = horizontal(point, mob);
      if (d < best) { target = mob; best = d; }
    }
    if (!target) {
      const mob = this.islandEnemies.find((actor) => actor.zone === point.zone && actor.stage !== 'defeated' &&
        horizontal(point, actor) < weapon.range && Math.abs(actor.y - point.y) < 0.85 && inFront(point, actor) && clear(actor));
      const hit = mob ? this.damageTarget(mob, weapon.damage, weapon.stun)
        : weapon===WEAPONS.hook && (this.islandThreats?.repel(point, this) ?? false);
      if (hit) this.hitUntil = this.time + 0.22;
      return hit ? 'hit' : 'miss';
    }
    const distance = Math.max(0.35, horizontal(point, target));
    const pushedX = target.x + (target.x - point.x) / distance * 0.86;
    const pushedZ = target.z + (target.z - point.z) / distance * 0.86;
    const safe = this.layout && target.indoor
      ? towerGround(target, pushedX, pushedZ, 0.16) !== null && !this.blocksStair(target, pushedX, pushedZ)
      : !target.indoor || Math.abs(pushedX) < 4.4 && Math.abs(pushedZ) < 4.4;
    if (safe) {
      target.x = pushedX;
      target.z = pushedZ;
    }
    this.damageTarget(target, weapon.damage, weapon.stun);
    this.hitUntil = this.time + 0.22;
    return 'hit';
  }

  travel(mob, desired, dt) {
    if (mob.index === desired) return true;
    if (mob.branch) {
      if (!advanceTo(mob, NODES[mob.index], dt * 1.63)) return false;
      mob.branch = false;
      mob.branchNode = false;
    }
    const next = mob.index + Math.sign(desired - mob.index);
    const crossing = Math.min(next, mob.index);
    if (crossing === 2 && this.bash(mob, 'door')) return false;
    if (crossing === 5 && this.bash(mob, 'stair')) return false;
    if (advanceTo(mob, NODES[next], dt * 1.63)) {
      mob.index = next;
      mob.indoor = mob.index >= 3;
    }
    return mob.index === desired;
  }

  updateMonster(mob, dt, player) {
    if (this.time < mob.born) return;
    if (mob.stage === 'emerge') {
      mob.y = -0.84 + 1.27 * clamp((this.time - mob.born) / 1.25, 0, 1);
      if (this.time - mob.born < 1.25) return;
      mob.stage = 'approach';
    }
    if (this.time < mob.stunnedUntil) return;

    const playerNear = horizontal(mob, player) < (player.indoor ? 8 : 9) && Math.abs(mob.y - player.y) < 0.92;
    if (playerNear && player.indoor === mob.indoor && mob.stage !== 'retreat') {
      mob.target = player;
      mob.interestUntil = this.time + 18;
    }
    if (this.time > mob.interestUntil || mob.stage === 'retreat') {
      mob.stage = 'retreat';
      if (mob.index > 0 && !this.travel(mob, 0, dt)) return;
      if (advanceTo(mob, { x: mob.id % 2 ? 4.8 : -4.8, y: -1, z: 12.7 }, dt * 1.84)) mob.stage = 'gone';
      return;
    }
    const target = mob.target;
    const desired = target.indoor ? FLOOR_NODE[clamp(target.floor, 1, 4)] : 0;
    mob.stage = playerNear && player.indoor === mob.indoor ? 'chase' : 'investigate';
    if (!this.travel(mob, desired, dt)) return;
    const upperFloor = target.indoor ? STAIR_STARTS[target.floor] : null;
    if (upperFloor && !mob.branchNode && !advanceTo(mob, { ...upperFloor, y: floorHeight(target.floor) }, dt * 1.6)) {
      mob.branch = true;
      return;
    }
    mob.branchNode = true;
    mob.branch = true;
    let destination = target;
    if (!target.indoor && Math.hypot(target.x, target.z) > 15) destination = NODES[0];
    if (target.indoor) {
      const walkSide = target.x <= 2.45 ? 2.42 : 4.39;
      destination = { ...target, x: clamp(target.x, -4.35, walkSide), z: clamp(target.z, -4.35, 4.35) };
      if (this.blocksStair(destination, mob.x, mob.z)) {
        const stair = BARRIERS.stair;
        const approach = { ...stair, z: stair.z + (mob.z < stair.z ? -0.26 : 0.26) };
        if (advanceTo(mob, approach, dt * 1.46)) this.bash(mob, 'stair');
        return;
      }
    }
    const canHit = !player.afloat && mob.indoor === player.indoor && Math.abs(mob.y - player.y) < 0.8 &&
      horizontal(mob, player) < 0.89;
    if (canHit) {
      if (this.time >= mob.nextHit) {
        this.health = Math.max(0, this.health - 12);
        mob.nextHit = this.time + 1.75;
        this.announce('Монстр добрался до Ольма', 2.5);
        if (this.events.length < 24) this.events.push({ kind: 'hurt', level: 0.58 });
      }
    } else {
      advanceTo(mob, destination, dt * 1.46);
    }
  }

  towerPath(mob, floor) {
    if (!mob.navFloor && floor > 0) return towerRoute(floor);
    if (mob.navFloor > 0 && floor > 0) return towerRouteBetween(mob.navFloor, floor);
    if (mob.navFloor > 0) return [...towerRouteBetween(mob.navFloor, 1), ...towerRoute(1).reverse()];
    return [];
  }

  towerMeleeClear(mob, target) {
    if (Math.abs(mob.y - target.y) > 0.65 || this.blocksStair(mob, target.x, target.z)) return false;
    if (!mob.indoor || !target.indoor) return mob.indoor === target.indoor;
    const middle = towerGround(mob, (mob.x + target.x) / 2, (mob.z + target.z) / 2, 0.10);
    return middle !== null && Math.abs(middle - mob.y) <= 0.32;
  }

  updateTowerMonster(mob, dt, player) {
    if (this.time < mob.born || this.time < mob.stunnedUntil) return;
    if (mob.stage === 'emerge') {
      const progress = clamp((this.time - mob.born) / 1.25, 0, 1);
      mob.y = -0.84 + progress * 1.30;
      if (progress < 1) return;
      mob.stage = 'investigate';
    }
    const nearby = (player.indoor || player.zone === 'home') && horizontal(mob, player) < 5.3 &&
      this.towerMeleeClear(mob, player);
    if (mob.windupUntil) {
      mob.stage = 'windup';
      if (this.time < mob.windupUntil) return;
      mob.windupUntil = 0;
      mob.recoverUntil = this.time + 1.35;
      if (!player.afloat && nearby && horizontal(mob, player) <= 1.05) {
        this.health = Math.max(0, this.health - 12);
        this.announce('Монстр задел Ольма', 1.8);
        this.audioCue('hurt', mob, 0.7);
      }
      return;
    }
    if (this.time < mob.recoverUntil) { mob.stage = 'recover'; return; }
    if (nearby && mob.stage !== 'retreat') {
      mob.target = player;
      mob.interestUntil = this.time + 16;
    }
    const retreat = this.time > mob.interestUntil || mob.stage === 'retreat';
    mob.stage = retreat ? 'retreat' : nearby ? 'chase' : 'investigate';
    const target = mob.target;
    const goal = !retreat && target.indoor ? clamp(target.floor, 1, 4) : 0;
    if (!mob.path?.length && goal !== mob.navFloor) {
      mob.path = this.towerPath(mob, goal);
      mob.pathGoal = goal;
    }
    if (mob.path?.length) {
      const next = mob.path[0];
      const gate = next.gate ?? Object.entries(this.barrierLayout).find(([id, part]) => this.barriers[id].health > 0 &&
        horizontal(mob, part) < 0.7 && crossesTowerBarrier(part, mob, next, 0.10))?.[0];
      if (gate && this.barriers[gate].health > 0 && horizontal(mob, next) < 0.72 && this.bash(mob, gate)) return;
      if (advanceTo(mob, next, dt * 1.67)) {
        if (next.gate === 'door') mob.indoor = mob.pathGoal > 0;
        mob.path.shift();
        if (!mob.path.length) mob.navFloor = mob.pathGoal;
      }
      return;
    }
    if (retreat) {
      if (advanceTo(mob, this.layout.homeApproach[0], dt * 1.75)) mob.stage = 'gone';
      return;
    }
    if (!mob.indoor && !target.indoor) {
      const first = this.layout.homeApproach[1];
      const destination = target.zone === 'home' && horizontal(target, first) < 5.0 ? target : first;
      if (horizontal(mob, destination) > 0.84) advanceTo(mob, destination, dt * 1.62);
    } else if (mob.indoor && goal === mob.navFloor && Math.abs(mob.y - target.y) < 0.8 && !this.blocksStair(mob, target.x, target.z)) {
      const distance = horizontal(mob, target);
      if (distance > 0.88) {
        const ratio = Math.min(1, dt * 1.63 / distance);
        const x = mob.x + (target.x - mob.x) * ratio, z = mob.z + (target.z - mob.z) * ratio;
        const y = towerGround(mob, x, z, 0.16);
        if (y !== null) advanceTo(mob, { x, y, z }, dt * 1.8);
      }
    }
    if (!player.afloat && nearby && horizontal(mob, player) < 1.12 && this.time >= mob.nextHit &&
        !this.enemies.some((actor) => actor !== mob && actor.windupUntil > this.time)) {
      mob.windupUntil = this.time + 0.78;
      mob.stage = 'windup';
      this.audioCue('diver', mob, 0.82, 'Латунь скрипнула. Водолаз занёс рукавицу');
    }
  }

  step(dt, point, { moving = false, running = false, load = 0, night = false, combat = null } = {}) {
    this.time += dt;
    const exertion = moving ? (running ? 14 : 0) + 4.5 * load : 0;
    if (exertion > 0.03) this.useStamina(exertion * dt);
    else if (this.time - this.lastEffort >= 0.54) this.stamina = Math.min(100, this.stamina + (moving ? 5.5 : 12) * dt);
    if (moving && this.time >= this.nextFootstep) {
      this.nextFootstep = this.time + (running ? 0.3 : 0.53);
      const surface = { iron: 0.12, wood: 0.06, grass: -0.07, gravel: 0.04 }[point.surface] ?? 0;
      const level = Math.max(0.09, (running ? 0.69 : 0.16) + surface + load * (running ? 0.52 : 0.38) * this.cargoNoise);
      this.noise(running ? 'run' : 'step', point, level, night);
    }
    this.updateDrops(dt, night);
    this.finishAttack(point, night, combat);
    for (const mob of this.enemies) {
      if (mob.stage === 'defeated') {
        if (this.time >= mob.despawnAt) mob.stage = 'gone';
        continue;
      }
      if (this.layout) this.updateTowerMonster(mob, dt, point);
      else this.updateMonster(mob, dt, point);
    }
    this.islandThreats?.step(dt, point, this, moving);
    stepBelow(this,point);
    if (this.enemies.some(mob=>mob.stage==='gone')) this.enemies=this.enemies.filter(mob=>mob.stage!=='gone');
  }
}

