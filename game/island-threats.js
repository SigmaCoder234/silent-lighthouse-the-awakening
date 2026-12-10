import { hasStaticIslandGeometry } from './archipelago.js';

const PROFILES = {
  pine: {
    title: 'Береговик', cue: 'Плеск у берега', attackCue: 'Береговик пригнулся перед броском',
    health: 52, tint: 0x8ca492, patrol: 1.05, speed: 2.85, hearing: 22, wallHearing: .32,
    sight: 8, viewCos: .25, memory: 5.5, alert: .33, leash: 22,
    windup: .72, active: .28, dash: 3.8, recover: .90, reach: 1.13, trigger: 1.8, arc: .58, damage: 12,
    stalk: 1.25, breakaway: 1.05, corpseTime: 16,
  },
  quarantine: {
    title: 'Слухач', cue: 'Неровный стук по трубам', attackCue: 'Слухач перестал стучать и замахнулся',
    health: 68, tint: 0x9d8c97, patrol: .92, speed: 2.17, hearing: 34, wallHearing: .53,
    sight: 3.6, viewCos: .1, memory: 8.5, alert: .57, leash: 28,
    windup: .81, active: .19, dash: 0, recover: 1.48, reach: 1.43, trigger: 1.31, arc: .31, damage: 15,
  },
  breakwater: {
    title: 'Смотрящий', cue: 'Шорох тяжёлых шагов', attackCue: 'Смотрящий поднял обе руки',
    health: 92, tint: 0x9d9f83, patrol: 1.13, speed: 2.42, hearing: 15, wallHearing: .26,
    sight: 16, viewCos: .52, memory: 6, alert: .4, leash: 26,
    windup: 1.05, active: .24, dash: 0, recover: 1.82, reach: 2.03, trigger: 1.82, arc: .08, damage: 21,
  },
};

const AWAKENING_PROFILES = {
  blind: { ...PROFILES.quarantine, title:'Слепой', cue:'Из лазарета доносится щёлканье языка',
    attackCue:'Слепой резко вытянул руки на последний звук', hearing:39, sight:0, speed:2.55, memory:9 },
  rooted: { ...PROFILES.pine, title:'Корневой', cue:'Сухая ветка шевельнулась без ветра',
    attackCue:'Корневой раскрыл венец и занёс корни', health:78, sight:8, hearing:11, speed:2.55,
    stalk:0, breakaway:0, windup:.93, arc:.34, reach:1.55, damage:16, memory:5.5 },
  diver: { ...PROFILES.breakwater, title:'Водолаз', cue:'Глухое дыхание за стеклом. Металл скрипит под шагом',
    attackCue:'Водолаз остановился и поднял тяжёлую рукавицу', health:132, sight:14, hearing:24,
    patrol:.66, speed:1.48, memory:16, leash:36, windup:1.28, recover:2.15, damage:22 },
};
const AWAKENING_ZONES = {pine:'rooted',quarantine:'blind',breakwater:'diver'};
export function islandArchetype(campaign,zone) {
  return campaign?.story && campaign.day%4!==0 ? AWAKENING_ZONES[zone] ?? null : null;
}

const GRID = .65;
const PATH_MARGIN = 8;
const MAX_EXPANSIONS = 1800;
const NODES_PER_TICK = 120;
const MAX_CORRIDORS_PER_TICK = 240;
const MAX_CACHED_ROUTES = 32;
const SEARCH_TIME_MS = 1.65;
const BODY_RADIUS = .23;
const PATH_RADIUS = .315;
const NAV_RETRY = .65;
const ARRIVAL = .15;
const STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
const LOCKED = new Set(['windup', 'strike', 'recover', 'stunned', 'defeated', 'stalk', 'breakaway']);
const horizontal = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const point = ({ x, y, z, zone }) => ({ x, y, z, zone });
const headingTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const forward = (from, target, heading) =>
  Math.sin(heading) * (target.x - from.x) + Math.cos(heading) * (target.z - from.z);
const close = (a, b, range, height) => horizontal(a, b) <= range && Math.abs(a.y - b.y) <= height;
const turnToward = (mob, target, dt) => {
  if (horizontal(mob, target) < .01) return;
  const difference = headingTo(mob, target) - mob.heading;
  const delta = Math.atan2(Math.sin(difference), Math.cos(difference));
  mob.heading += Math.max(-9 * dt, Math.min(9 * dt, delta));
};

// Binary min-heap for the A* frontier. Duplicate entries are discarded when
// their recorded cost is stale, so relaxing an edge never scans the frontier.
function enqueue(queue, node) {
  let index = queue.length;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if (queue[parent].priority <= node.priority) break;
    queue[index] = queue[parent];
    index = parent;
  }
  queue[index] = node;
}
function dequeue(queue) {
  const first = queue[0], last = queue.pop();
  if (!queue.length) return first;
  let index = 0;
  while (index * 2 + 1 < queue.length) {
    let child = index * 2 + 1;
    if (child + 1 < queue.length && queue[child + 1].priority < queue[child].priority) child++;
    if (last.priority <= queue[child].priority) break;
    queue[index] = queue[child];
    index = child;
  }
  queue[index] = last;
  return first;
}

function* shortestPath(from, goal, traverse) {
  if (traverse(from, goal)) return [goal];
  const left = Math.min(from.x, goal.x) - PATH_MARGIN;
  const right = Math.max(from.x, goal.x) + PATH_MARGIN;
  const north = Math.min(from.z, goal.z) - PATH_MARGIN;
  const south = Math.max(from.z, goal.z) + PATH_MARGIN;
  const minX = Math.floor((left - from.x) / GRID), minZ = Math.floor((north - from.z) / GRID);
  const width = Math.ceil((right - from.x) / GRID) - minX + 1;
  const height = Math.ceil((south - from.z) / GRID) - minZ + 1;
  const initial = { ...point(from), ix: 0, iz: 0, key: -minZ*width-minX, cost: 0, priority: horizontal(from, goal) };
  const frontier = [initial];
  // An unusually distant custom goal still has the same exploration limit.
  const cells = width * height;
  const costs = cells <= 65536 ? new Float64Array(cells).fill(Infinity) : Object.create(null);
  costs[initial.key] = 0;
  for (let expanded = 0; frontier.length && expanded < MAX_EXPANSIONS; expanded++) {
    yield;
    const node = dequeue(frontier);
    if (node.cost > costs[node.key]) continue;
    if (horizontal(node, goal) <= GRID * 1.65 && traverse(node, goal)) {
      const path = [goal];
      for (let step = node; step.previous; step = step.previous) path.push(step);
      path.reverse();
      const compact = [];
      let anchor = from;
      for (let i = 0; i < path.length; i++) {
        yield;
        let far = Math.min(i + 9, path.length - 1);
        while (far > i && !traverse(anchor, path[far])) far--;
        compact.push(path[far]);
        anchor = path[far];
        i = far;
      }
      return compact;
    }
    for (const [dx, dz] of STEPS) {
      const ix = node.ix + dx, iz = node.iz + dz;
      const x = from.x + ix * GRID, z = from.z + iz * GRID;
      if (x < left || x > right || z < north || z > south) continue;
      const key = (iz-minZ)*width + ix-minX;
      const cost = node.cost + GRID * (dx && dz ? Math.SQRT2 : 1);
      if (cost >= costs[key]) continue;
      const ground = traverse(node, { x, z });
      if (!ground) continue;
      costs[key] = cost;
      enqueue(frontier,{ ...ground, ix, iz, key, cost, priority: cost + horizontal(ground, goal), previous: node });
    }
  }
  return null;
}

export class IslandThreats {
  constructor(expedition) {
    this.expedition = expedition;
    this.actors = new Map();
    this.visible = [];
    this.activeActor = null;
    this.coastalActor = null;
    this.coastalUntil = 0;
    this.doorStates = new Map();
  }

  doorVersion(zone) {
    const layout = this.expedition.islandById(zone);
    let state = this.doorStates.get(zone);
    if (!state || state.layout !== layout) {
      const doors = layout?.buildings?.flatMap(b => b.entries) ?? [];
      state = { layout, doors, open: new Uint8Array(doors.length), version: (state?.version ?? -1) + 1,
        routes: hasStaticIslandGeometry(layout) ? new Map() : null };
      this.doorStates.set(zone, state);
    }
    for (let i = 0; i < state.doors.length; i++) {
      const open = Number(this.expedition.opened?.has(state.doors[i].id) ?? false);
      if (state.open[i] !== open) {
        state.open[i] = open;
        state.version++;
        state.routes?.clear();
      }
    }
    return state.version;
  }

  safe(zone, position) {
    return this.expedition.isSafeLanding?.(zone, position) ??
      Boolean(this.expedition.islandById(zone)?.docks?.some((dock) => horizontal(position, dock.foot) < 4));
  }

  previewArchetype(zone, kind) {
    if (!AWAKENING_PROFILES[kind] || !AWAKENING_ZONES[zone]) return null;
    this.actors.delete(zone);
    return this.actor(zone,kind);
  }

  actor(zone, savedKind) {
    if (!zone || zone === 'home' || zone === 'sea') return null;
    const current=this.actors.get(zone);
    if(current && (savedKind===undefined || current.archetype===savedKind))return current;
    const island = this.expedition.islandById(zone);
    if (!island?.patrol?.length) return null;
    // The finale has a separately directed arena. Other authored patrol routes keep their
    // historical listener fallback, including custom archipelago ids in saved expeditions.
    if (zone==='abyss') return null;
    const campaign = this.expedition.awakeningCampaign;
    // Original patrols return on every fourth day. Older saves can restore the exact profile by ID.
    const kind = savedKind === undefined ? islandArchetype(campaign,zone) : savedKind;
    const profile = AWAKENING_PROFILES[kind] ?? PROFILES[zone] ?? PROFILES.quarantine;
    const route = island.patrol.flatMap((anchor) => {
      const y = this.expedition.landHeight(zone, anchor.x, anchor.z, BODY_RADIUS);
      return Number.isFinite(y) && !this.safe(zone, anchor) ? [{ ...anchor, y, zone }] : [];
    });
    if (!route.length) return null;
    const spawn = route[0];
    const index = 1 % route.length;
    const mob = {
      ...spawn, id: 'island-' + zone + (kind ? '-' + kind : ''), profile, archetype:kind ?? null, route, index, heading: headingTo(spawn, route[index]),
      stage: kind==='rooted' ? 'dormant' : 'patrol', stageStarted: 0, until: 0, health: profile.health, maxHealth: profile.health,
      target: null, seen: -Infinity, lastSight: -Infinity, nextCue: 0, nav: null, blockedSince: null, blockedTarget: null,
      blockedVersion: null, blockedUntil: 0, attackHit: false, attackStopped: false, retreatAttempts: 0,
    };
    this.actors.set(zone, mob);
    return mob;
  }

  setStage(mob, stage, now, duration = 0) {
    mob.stage = stage;
    mob.stageStarted = now;
    mob.until = now + duration;
    mob.nav = null;
    mob.blockedSince = null;
  }

  canSee(mob, target) {
    return Math.abs(mob.y - target.y) <= 1.2 && this.expedition.lineOfSight(mob.zone,
      { x: mob.x, z: mob.z, y: mob.y + 1.08 }, { x: target.x, z: target.z, y: target.y + 1.08 });
  }

  withinLeash(mob, target) {
    return mob.route.some((anchor) => horizontal(anchor, target) <= mob.profile.leash);
  }

  canTrack(mob, target, now) {
    return this.withinLeash(mob, target) &&
      (!mob.blockedTarget || now >= mob.blockedUntil || this.doorVersion(mob.zone) !== mob.blockedVersion ||
        !close(mob.blockedTarget, target, 1.15, .45));
  }

  hear(kind, source, volume, now, acoustic) {
    if (volume <= 0) return;
    const mob = this.actor(source.zone);
    if (!mob || LOCKED.has(mob.stage) || ['retreat','awakening','dormant'].includes(mob.stage) ||
        (!source.afloat && (this.safe(mob.zone, source) || !this.canTrack(mob, source, now)))) return;
    if (source.afloat) {
      if (!['motor','engineStart','hullImpact'].includes(kind)) return;
      if (horizontal(mob,source) > volume*mob.profile.hearing*1.7) return;
      // Investigate the nearest accessible patrol point overlooking the noise.
      // The deep-water origin and safety apron of a landing cannot be AI goals.
      const bank = mob.route.reduce((a,b) => horizontal(source,a)<horizontal(source,b)?a:b);
      this.coastalActor=mob;
      this.coastalUntil=now+mob.profile.memory;
      if (mob.stage==='patrol' || mob.stage==='search') this.setStage(mob,'alert',now,mob.profile.alert);
      mob.target=point(bank);
      mob.seen=now;
      return;
    }
    // The listener can be led away from a lost sighting by deliberately dropping cargo.
    // Ordinary footsteps cannot pull it off a chase, or overwrite fresh visual contact.
    const distraction = mob.zone === 'quarantine' && ['drop','barrel'].includes(kind) && volume >= .6;
    if (mob.stage === 'chase' && mob.archetype!=='blind' && !(distraction && now-mob.lastSight > .7)) return;
    const profile = mob.profile;
    if (kind === 'step' && volume < (mob.archetype === 'blind' ? .27 : mob.zone === 'quarantine' ? .18 : .35)) return;
    const permeation = this.canSee(mob, source) ? 1 : profile.wallHearing;
    if (horizontal(mob, source) + Math.abs(mob.y - source.y) * 3 > volume * profile.hearing * permeation) return;
    if (mob.stage === 'patrol' || mob.stage === 'search') this.setStage(mob, 'alert', now, profile.alert);
    if (mob.archetype==='blind') {
      if (mob.stage==='investigate' && !distraction) this.setStage(mob,'chase',now);
      if (mob.stage==='chase' && distraction) this.setStage(mob,'investigate',now);
      // Record the acoustic event separately from visual memory. Later steps only know this point.
      mob.soundUntil=acoustic?.expiresAt ?? now+Math.min(3.2,.7+volume*2);
    } else if (mob.stage === 'chase') this.setStage(mob, 'investigate', now);
    mob.target = point(source);
    mob.seen = now;
  }

  // Sample the body corridor against the same terrain, doors and fixtures as walking.
  walkable(zone, from, to, radius = BODY_RADIUS) {
    const count = Math.max(1, Math.ceil(horizontal(from, to) / .23));
    let y = from.y;
    for (let i = 1; i <= count; i++) {
      const fraction = i / count;
      const x = from.x + (to.x - from.x) * fraction;
      const z = from.z + (to.z - from.z) * fraction;
      const next = this.expedition.landHeight(zone, x, z, radius);
      if (!Number.isFinite(next) || Math.abs(y - next) > .34 || this.safe(zone, { x, y: next, z, zone })) return null;
      y = next;
    }
    if (Number.isFinite(to.y) && Math.abs(to.y - y) > .42) return null;
    if (!this.expedition.lineOfSight(zone, { x: from.x, z: from.z, y: from.y + .62 },
      { x: to.x, z: to.z, y: y + .62 })) return null;
    return { x: to.x, y, z: to.z, zone };
  }

  move(mob, destination, distance, dt, turn = true) {
    const gap = horizontal(mob, destination);
    if (gap < .001 || distance <= 0) return true;
    const t = Math.min(1, distance / gap);
    const next = this.walkable(mob.zone, mob, {
      x: mob.x + (destination.x - mob.x) * t,
      z: mob.z + (destination.z - mob.z) * t,
    });
    if (!next) return false;
    if (turn) turnToward(mob, destination, dt);
    Object.assign(mob, next);
    return true;
  }

  doorApproach(mob, goal) {
    const buildings = this.expedition.islandById(mob.zone)?.buildings ?? [];
    for (const building of buildings) {
      const inside = (p) => Math.abs(p.x - building.x) < building.w / 2 &&
        Math.abs(p.z - building.z) < building.d / 2;
      const here = inside(mob), there = inside(goal);
      if (here === there) continue;
      const entries = building.entries.filter((door) => horizontal(door.inside, door.outside) > .1);
      if (!entries.length || entries.some((door) => this.expedition.opened?.has(door.id))) continue;
      const key = here ? 'inside' : 'outside';
      const nearest = entries.reduce((a, b) => horizontal(mob, a[key]) <= horizontal(mob, b[key]) ? a : b);
      return nearest[key];
    }
    return goal;
  }

  navigate(mob, goal, dt, speed, now) {
    if (close(mob, goal, ARRIVAL, .42)) return 'arrived';
    const version = this.doorVersion(mob.zone);
    let nav = mob.nav;
    if (!nav || version !== nav.version ||
        !nav.search && now >= nav.retry && (!nav.path?.length || !close(goal, nav.goal, .85, .42))) {
      const destination = this.doorApproach(mob, goal);
      const height = this.expedition.landHeight(mob.zone, destination.x, destination.z, BODY_RADIUS);
      const matchesFloor = !Number.isFinite(destination.y) || Math.abs(height - destination.y) <= .42;
      nav = mob.nav = { search: null, path: null, goal: point(goal), version, retry: now + NAV_RETRY };
      if (Number.isFinite(height) && matchesFloor && !close(mob, { ...destination, y:height }, ARRIVAL, .42)) {
        const routes = this.doorStates.get(mob.zone).routes;
        nav.routeKey = [mob.x,mob.y,mob.z,destination.x,height,destination.z].join('/');
        if (routes?.has(nav.routeKey)) nav.path = routes.get(nav.routeKey)?.slice() ?? null;
        else nav.search = shortestPath(point(mob), { ...destination,y:height }, (from,to) => {
          nav.corridors++;
          return this.walkable(mob.zone,from,to,PATH_RADIUS);
        });
      }
    }
    if (nav.search) {
      const deadline = performance.now() + SEARCH_TIME_MS;
      nav.corridors = 0;
      for (let i = 0; i < NODES_PER_TICK; i++) {
        const step = nav.search.next();
        if (step.done) {
          nav.path = step.value?.map(point) ?? null;
          const routes = this.doorStates.get(mob.zone).routes;
          if (routes) {
            if (routes.size >= MAX_CACHED_ROUTES) routes.delete(routes.keys().next().value);
            routes.set(nav.routeKey,nav.path?.slice() ?? null);
          }
          nav.search = null;
          nav.retry = now + NAV_RETRY;
          break;
        }
        if (nav.corridors >= MAX_CORRIDORS_PER_TICK || performance.now() >= deadline) break;
      }
      if (nav.search) return 'planning';
    }
    const path = nav.path;
    if (!path?.length) return 'blocked';
    const destination = path[0];
    if (!this.move(mob, destination, speed * dt, dt)) {
      mob.nav.path = null;
      mob.nav.retry = Math.min(mob.nav.retry, now + .24);
      return 'blocked';
    }
    if (close(mob, destination, .015, .42)) path.shift();
    if (close(mob, goal, ARRIVAL, .42)) return 'arrived';
    if (!path.length) mob.nav.retry = now;
    return 'moving';
  }

  cue(game, mob, loudness = .55, caption = mob.profile.cue) {
    if (game.time < mob.nextCue) return;
    mob.nextCue = game.time + 5;
    if (game.events.length < 24) game.events.push({ kind: mob.archetype ?? 'creature', level: loudness, point: point(mob), caption });
  }

  hit(mob, damage, stun, game) {
    if (!mob || this.actors.get(mob.zone) !== mob || mob.health <= 0 ||
        !Number.isFinite(damage) || damage < 0 || !Number.isFinite(stun) || stun < 0 || (!damage && !stun)) return false;
    mob.health = Math.max(0, mob.health - damage);
    if (!mob.health) {
      mob.target = null;
      mob.attackStopped = true;
      this.setStage(mob, 'defeated', game.time, mob.profile.corpseTime ?? 1.25);
      game.announce(mob.profile.title + ' повержен', 2.5);
    } else if (stun > 0) {
      if (mob.target) delete mob.target.foothold;
      const remaining = mob.stage === 'stunned' ? mob.until - game.time : 0;
      this.setStage(mob, 'stunned', game.time, Math.max(mob.archetype==='diver' ? stun*.47 : stun, remaining));
      game.announce(mob.profile.title + ' оглушён', 1.35);
    }
    return true;
  }

  repel(player, game) {
    const mob = this.visible.find((actor) => actor.zone === player.zone);
    if (!mob || !close(mob, player, 2.3, .83) || !this.canSee(mob, player) ||
        !this.walkable(mob.zone, mob, player)) return false;
    const distance = horizontal(mob, player);
    if (distance > .25 && forward(player, mob, player.yaw + Math.PI) < distance * .42) return false;
    return this.hit(mob, 0, 1.6, game);
  }

  sight(mob, player, moving, distance) {
    const { profile } = mob;
    const range = profile.sight * (moving ? 1 : .84);
    return distance <= range && (distance <= 2.1 ||
      forward(mob, player, mob.heading) >= distance * profile.viewCos) && this.canSee(mob, player);
  }

  beginAttack(mob, player, game) {
    if (horizontal(mob, player) > .01) mob.heading = headingTo(mob, player);
    mob.attackHit = false;
    mob.attackStopped = false;
    this.setStage(mob, 'windup', game.time, mob.profile.windup);
    game.events.push({ kind: mob.archetype ?? 'creature', level: .84, point: point(mob), caption: mob.profile.attackCue });
    mob.nextCue = game.time + 3;
    game.announce(mob.profile.attackCue, mob.profile.windup + .25);
  }

  shoreFooting(mob, heading, along, lateral) {
    const dx=Math.sin(heading), dz=Math.cos(heading);
    // Alternate the preferred shoulder along the existing patrol; bail out if both
    // are blocked by rocks, closed doors, an abrupt drop, or the protected landing.
    const side=mob.index%2 ? 1 : -1;
    for (const offset of [side*lateral, -side*lateral, 0]) {
      const step=this.walkable(mob.zone,mob,{x:mob.x+along*dx+offset*dz,z:mob.z+along*dz-offset*dx},PATH_RADIUS);
      if (step) return step;
    }
    return null;
  }

  startPursuit(mob, player, now) {
    const duration=mob.profile.stalk;
    if (duration && horizontal(mob,player)>mob.profile.trigger+.9) {
      const foothold=this.shoreFooting(mob, headingTo(mob,player), 1.15, 1.38);
      if (foothold) {
        mob.target={...point(player),foothold};
        this.setStage(mob,'stalk',now,duration);
        return;
      }
    }
    this.setStage(mob,'chase',now);
  }

  attack(mob, player, dt, game) {
    const { profile } = mob;
    const now = game.time;
    if (mob.stage === 'windup') {
      if (now < mob.until) return;
      this.setStage(mob, 'strike', now, profile.active);
    } else if (now >= mob.until) {
      if (profile.breakaway && mob.target) {
        mob.target.foothold=this.shoreFooting(mob,mob.heading,-1.7,.52);
      }
      this.setStage(mob, 'recover', now, profile.recover);
      return;
    }
    if (profile.dash && !mob.attackStopped && !mob.attackHit) {
      const destination = { x: mob.x + Math.sin(mob.heading), z: mob.z + Math.cos(mob.heading) };
      mob.attackStopped = !this.move(mob, destination, Math.min(dt, mob.until - now) * profile.dash, dt, false);
    }
    const distance = horizontal(mob, player);
    if (mob.attackHit || player.afloat || this.safe(mob.zone, player) || !close(mob, player, profile.reach, .78) ||
        forward(mob, player, mob.heading) < distance * profile.arc || !this.canSee(mob, player) ||
        !this.walkable(mob.zone, mob, player)) return;
    mob.attackHit = true;
    game.health = Math.max(0, game.health - profile.damage);
    game.events.push({ kind: 'hurt', level: .78, point: point(mob) });
    game.announce(mob.profile.title + ' ранил Ольма', 2);
  }

  retreat(mob, dt, now) {
    if (!mob.target) {
      mob.target = mob.route.reduce((best, anchor) => horizontal(mob, anchor) < horizontal(mob, best) ? anchor : best);
      mob.index = mob.route.indexOf(mob.target);
    }
    const result = this.navigate(mob, mob.target, dt, mob.profile.patrol * 1.55, now);
    if (result === 'arrived' || mob.retreatAttempts >= mob.route.length) {
      mob.index = (mob.index + 1) % mob.route.length;
      mob.target = null;
      this.setStage(mob, mob.archetype==='rooted' ? 'dormant' : 'patrol', now);
    } else if (this.blockedFor(mob, result, now, 1.1)) {
      mob.retreatAttempts++;
      mob.index = (mob.index + 1) % mob.route.length;
      mob.target = mob.route[mob.index];
      mob.nav = null;
      mob.blockedSince = null;
    }
  }

  blockedFor(mob, result, now, seconds) {
    if (result !== 'blocked') {
      mob.blockedSince = null;
      return false;
    }
    mob.blockedSince ??= now;
    return now >= mob.blockedSince + seconds;
  }

  startRetreat(mob, now) {
    mob.target = null;
    mob.retreatAttempts = 0;
    this.setStage(mob, 'retreat', now);
  }

  step(dt, player, game, moving = false) {
    const now = game.time;
    const mob = player.afloat ? (now<this.coastalUntil ? this.coastalActor : null) : this.actor(player.zone);
    if (this.activeActor !== mob) {
      const previous = this.activeActor;
      if (previous && !['patrol', 'dormant', 'stunned', 'defeated'].includes(previous.stage)) this.startRetreat(previous, now);
      this.activeActor = mob;
      this.patrolElapsed=0;
    }
    this.visible = mob && (mob.stage !== 'defeated' || now < mob.until) ? [mob] : [];
    if (!mob || mob.stage === 'defeated') return;

    const { profile } = mob;
    // Footsteps and shots enter hear() immediately. Only an unalerted patrol
    // beyond its furthest sight/cue range may coalesce locomotion ticks.
    const distance = horizontal(mob, player);
    if (mob.stage==='dormant') {
      if (distance>4.8 || player.afloat || this.safe(mob.zone,player) || !this.canSee(mob,player)) return;
      this.setStage(mob,'awakening',now,1.42);
      mob.target=point(player); mob.seen=now;
      this.cue(game,mob,.76,'Древесина треснула. Под корой разошлись корни');
      return;
    }
    if (mob.stage==='awakening') {
      if (now>=mob.until) this.setStage(mob,'investigate',now);
      return;
    }
    this.distantPatrol=game.simulationCulling!==false && mob.stage==='patrol' && distance>Math.max(14,profile.sight)+4;
    if (this.distantPatrol) {
      this.patrolElapsed=(this.patrolElapsed??0)+dt;
      if (this.patrolElapsed<.1) return;
      dt=this.patrolElapsed;
    }
    this.patrolElapsed=0;
    if (mob.stage === 'windup' || mob.stage === 'strike') {
      this.attack(mob, player, dt, game);
      return;
    }
    if (mob.stage === 'stunned' || mob.stage === 'recover') {
      if (now < mob.until) return;
      if (mob.stage === 'stunned') {
        this.setStage(mob, 'recover', now, .42);
      } else if (profile.breakaway && mob.target?.foothold) {
        this.setStage(mob,'breakaway',now,profile.breakaway);
      } else if (mob.target && now - mob.seen <= profile.memory) {
        this.setStage(mob, 'investigate', now);
      } else this.startRetreat(mob, now);
      return;
    }
    if (mob.stage === 'retreat') {
      this.retreat(mob, dt, now);
      return;
    }
    if (mob.stage === 'breakaway') {
      const to=mob.target?.foothold;
      if (!to || now>=mob.until || horizontal(mob,to)<ARRIVAL || !this.move(mob,to,2.1*dt,dt,false)) {
        if (mob.target) delete mob.target.foothold;
        if (mob.target && now-mob.seen<profile.memory) this.setStage(mob,'investigate',now);
        else this.startRetreat(mob,now);
      }
      return;
    }

    const safe = !player.afloat && this.safe(mob.zone, player);
    const sees = mob.archetype!=='blind' && distance<=profile.sight && !player.afloat && !safe && this.canTrack(mob, player, now) && this.sight(mob, player, moving, distance);
    if (safe && mob.stage !== 'patrol') {
      this.startRetreat(mob, now);
      return;
    }
    if (mob.stage==='stalk') {
      const foothold=mob.target?.foothold;
      if (!sees || !foothold) {
        // The last observed point survives loss of sight, including across reloads.
        if (mob.target) delete mob.target.foothold;
        this.setStage(mob,'investigate',now);
      } else {
        mob.target={...point(player),foothold};
        mob.seen=mob.lastSight=now;
        turnToward(mob,player,dt);
        if (distance<=profile.trigger || now>=mob.until || horizontal(mob,foothold)<ARRIVAL ||
            !this.move(mob,foothold,profile.patrol*1.52*dt,dt,false)) {
          delete mob.target.foothold;
          this.setStage(mob,'chase',now);
        }
      }
      return;
    }
    if (sees) {
      mob.target = point(player);
      mob.seen = now;
      mob.lastSight = now;
      if (mob.stage === 'patrol' || mob.stage === 'search') this.setStage(mob, 'alert', now, profile.alert);
      else if (mob.stage === 'investigate') this.setStage(mob, 'chase', now);
    }
    if (mob.stage === 'alert') {
      if (mob.target) turnToward(mob, mob.target, dt);
      this.cue(game, mob);
      if (now >= mob.until) {
        if (sees) this.startPursuit(mob,player,now);
        else this.setStage(mob,'investigate',now);
      }
      return;
    }
    if (mob.stage === 'chase' || mob.stage === 'investigate') {
      if (!mob.target || now - mob.seen > profile.memory) {
        this.startRetreat(mob, now);
        return;
      }
      const attackPoint = sees ? player : mob.archetype==='blind' && now<=mob.soundUntil ? mob.target : null;
      if (attackPoint && close(mob, attackPoint, profile.trigger, .78) && this.walkable(mob.zone, mob, attackPoint)) {
        this.beginAttack(mob, attackPoint, game);
        return;
      }
      const speed = profile.speed * (mob.stage === 'chase' ? 1 : .86);
      const result = this.navigate(mob, mob.target, dt, speed, now);
      const blocked = this.blockedFor(mob, result, now, 1.2);
      if (blocked) {
        mob.blockedTarget = mob.target;
        mob.blockedUntil = now + profile.memory;
        mob.blockedVersion = this.doorVersion(mob.zone);
      }
      if (result === 'arrived' || blocked) this.setStage(mob, 'search', now, blocked ? 1.35 : 1.75);
      return;
    }
    if (mob.stage === 'search') {
      const scan = Math.sin((now - mob.stageStarted) * 4);
      mob.heading += scan * dt * 2.4;
      if (now >= mob.until) this.startRetreat(mob, now);
      return;
    }

    if (distance < 14) this.cue(game, mob, .32);
    const result = this.navigate(mob, mob.route[mob.index], dt, profile.patrol, now);
    if (result === 'arrived' || this.blockedFor(mob, result, now, 1.2)) {
      mob.index = (mob.index + 1) % mob.route.length;
      mob.blockedSince = null;
      mob.nav = null;
    }
  }
}
