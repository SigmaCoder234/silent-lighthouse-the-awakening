const TAU = 2 * Math.PI;
const BASE = 6.55;
const RISE = 3.4;
const CENTER = { x: 0.78, z: -0.58 };
const INNER = 0.72;
const OUTER = 2.26;
const LINE = (INNER + OUTER) / 2;
const LANDING = 0.46;
const FLOOR_COUNT = 4;
const TOP = BASE + RISE * (FLOOR_COUNT - 1);
const ENTRANCE = { x: 0, y: BASE, z: 4.72 };
const INSIDE = { x: 0, y: BASE, z: 3.28 };
const DOOR_PLANE = 4.35;
const WALKER_RADIUS = 0.28;
const HUT_WALLS = [
  // Local centre and full footprint of the two side walls, rear wall and front jambs.
  [-1.08, 0, 0.14, 2.28], [1.08, 0, 0.14, 2.28], [0, -1.08, 2.28, 0.14],
  [-0.81, 1.075, 0.62, 0.14], [0.82, 1.075, 0.61, 0.14],
];
const HOME_LANDING = { minX: -0.92, maxX: 0.92, minZ: 3.89, maxZ: 5.04 };
const HOME_APPROACH = [
  { x: 0.10, y: 0.90, z: 14.55, halfWidth: 1.05 },
  { x: 0.10, y: 0.90, z: 10.75, halfWidth: 1.05 },
  { x: -4.42, y: 2.77, z: 9.50, halfWidth: 0.82 },
  // Both ends of the switchback share the keeper's porch elevation.
  { x: -5.677, y: 4.05, z: 8.083, halfWidth: 0.82 },
  { x: -6.30, y: 4.05, z: 7.38, halfWidth: 0.82 },
  { x: -5.289, y: 4.05, z: 6.899, halfWidth: 0.82 },
  { x: -3.78, y: 5.05, z: 6.18, halfWidth: 0.82 },
  { x: -0.68, y: BASE, z: 5.14, halfWidth: 0.97 },
  { ...ENTRANCE, halfWidth: 0.97 },
];

export function towerFloorY(floor) { return BASE + (floor - 1) * RISE; }

function station(floor, x, z, waitX, waitZ, halfX, halfZ, circular = false) {
  const y = towerFloorY(floor);
  return { x, y, z, floor, halfX, halfZ, circular, wait: { x: waitX, y, z: waitZ } };
}

function stairPosition(angle, y, radius = LINE) {
  return { x: CENTER.x + Math.sin(angle) * radius, y, z: CENTER.z + Math.cos(angle) * radius };
}

function stairHeight(flight, angle) {
  const progress = (angle - LANDING) / (TAU - 2 * LANDING);
  return towerFloorY(flight) + Math.min(1, Math.max(0, progress)) * RISE;
}

const STAIR_GATE_ANGLE = 0.62;
const stairGate = stairPosition(STAIR_GATE_ANGLE, stairHeight(1, STAIR_GATE_ANGLE));
const STATIONS = {
  oil: station(1, -2.80, -0.42, -2.05, 0.52, 0.58, 0.68),
  boards: station(1, -2.50, 2.11, -1.68, 2.21, 0.49, 0.39),
  workbench: station(2, -2.73, -0.43, -1.98, 0.58, 0.55, 0.70),
  winch: station(3, -2.53, -0.43, -1.86, 0.61, 0.57, 0.57, true),
  lamp: station(4, CENTER.x, CENTER.z, CENTER.x, 0.46, 0.50, 0.50, true),
  console: station(4, -2.10, 0.58, -2.10, 1.66, 0.57, 0.42),
};

const WALL_PANELS = [1.04, 2.10, 1.78].map((angle, index) => {
  const radius = 4.35 - index * 0.27 - 0.47;
  return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius, y: towerFloorY(index + 1),
    angle, halfX: 0.27, halfZ: 0.16 };
});
const STORE_RACK = { x: -0.60, z: -3.47, y: BASE, angle: 0, halfX: 0.81, halfZ: 0.29 };
const ROOM_FIXTURES = [STORE_RACK, ...WALL_PANELS];

export function towerFixtureBlocks(y, x, z, radius) {
  return ROOM_FIXTURES.some(item => {
    if (Math.abs(y - item.y) > 0.38) return false;
    const dx = x - item.x, dz = z - item.z;
    const c = Math.cos(item.angle), s = Math.sin(item.angle);
    const side = Math.abs(dx * c - dz * s);
    const depth = Math.abs(dx * s + dz * c);
    return Math.hypot(Math.max(0, side - item.halfX), Math.max(0, depth - item.halfZ)) < radius;
  });
}

export const TOWER = {
  floorBase: BASE, floorRise: RISE, floorCount: FLOOR_COUNT,
  floorNames: ['Тамбур и склад', 'Мастерская', 'Машинная', 'Фонарная'],
  plinthY: 5.25, radiusBase: 4.35, radiusTop: 3.54, wallDepth: 0.26,
  beamY: TOP + 2.42, beamOrigin: CENTER, beamForwardOffset: 5.9,
  entrance: ENTRANCE, inside: INSIDE,
  home: {
    id: 'home', name: 'Причал маяка',
    boat: { x: 2.15, z: 12.75 }, foot: { x: 0.65, z: 12.75 },
    post: { x: 1.1, z: 12.75 }, entrance: ENTRANCE,
  },
  homeApproach: HOME_APPROACH,
  homeLanding: HOME_LANDING,
  wallPanels: WALL_PANELS, storeRack: STORE_RACK,
  homeHut: { x: -7.73, y: 4.05, z: 5.14, walls: HUT_WALLS },
  stairs: { center: CENTER, inner: INNER, outer: OUTER, line: LINE, landing: LANDING, steps: 19 },
  lantern: {
    radius: 3.28, galleryRadius: 4.33, galleryGateX: -0.43, gateHalfWidth: 0.72,
    eavesY: TOP + 4.48, roofY: TOP + 6.46,
  },
  stations: STATIONS,
  barriers: {
    door: { id: 'door', name: 'вход', x: 0, y: BASE, z: 4.18, width: 1.52, angle: 0, depth: 0.15, height: 2.30 },
    stair: { id: 'stair', name: 'лестница', ...stairGate, width: OUTER - INNER, angle: Math.PI / 2 + STAIR_GATE_ANGLE, depth: 0.14, height: 1.52 },
  },
};

export function towerWallRadius(y) {
  const t = Math.min(1, Math.max(0, (y - BASE) / (TOP - BASE)));
  return TOWER.radiusBase + (TOWER.radiusTop - TOWER.radiusBase) * t;
}

export function passesTowerDoor(previousZ, point, entering, radius) {
  if (Math.abs(point.y - BASE) > 0.045 || Math.abs(point.x) + radius > TOWER.barriers.door.width / 2) return false;
  // Both controllers share this strip, including positions in saves made at the old doorway.
  if (Math.abs(previousZ - DOOR_PLANE) > 0.35) return false;
  return entering ? point.z < previousZ && point.z < DOOR_PLANE : point.z > previousZ && point.z > DOOR_PLANE;
}

function polar(x, z) {
  const dx = x - CENTER.x;
  const dz = z - CENTER.z;
  return { r: Math.hypot(dx, dz), angle: (Math.atan2(dx, dz) + TAU) % TAU };
}

function onLanding(angle) { return angle <= LANDING || angle >= TAU - LANDING; }

function inEntrancePassage(x, z, radius) {
  // Start inside the tapered wall collider so even short diagonal or loaded steps reach the sill.
  return Math.abs(x) + radius <= TOWER.barriers.door.width / 2 && z > 3.4 && z + radius <= ENTRANCE.z + 0.09;
}

export function towerDeckContains(floor, x, z, radius = 0) {
  const y = towerFloorY(floor);
  const shell = Math.hypot(x, z);
  const edge = floor === FLOOR_COUNT ? TOWER.lantern.galleryRadius : towerWallRadius(y) - TOWER.wallDepth;
  const doorRecess = floor === 1 && inEntrancePassage(x,z,radius);
  if (shell + radius > edge && !doorRecess) return false;
  if (floor === 1) return true;
  const p = polar(x, z);
  return onLanding(p.angle) || p.r + radius <= INNER || p.r - radius >= OUTER;
}

function validInsideAt(y, x, z, radius) {
  if (y >= TOP - 0.01) return Math.hypot(x, z) + radius <= TOWER.lantern.galleryRadius;
  const door = y < BASE + 0.3 && inEntrancePassage(x,z,radius);
  return door || Math.hypot(x, z) + radius <= towerWallRadius(y + 1.65) - TOWER.wallDepth;
}

function galleryWallBlocks(previous, x, z, radius) {
  const { radius: shell, galleryGateX, gateHalfWidth } = TOWER.lantern;
  const fromRadius = Math.hypot(previous.x, previous.z);
  const toRadius = Math.hypot(x, z);
  const goingOut = toRadius > fromRadius && fromRadius < shell && toRadius > shell - radius;
  const goingIn = toRadius < fromRadius && fromRadius > shell && toRadius < shell + radius;
  if (!goingOut && !goingIn) return false;
  return !(z > 0 && Math.abs(x - galleryGateX) + radius <= gateHalfWidth);
}

function stationBlocks(y, x, z, radius) {
  if (Math.hypot(x - CENTER.x, z - CENTER.z) < 0.28 + radius) return true;
  return Object.values(STATIONS).some((item) => {
    if (Math.abs(item.y - y) > 0.38) return false;
    const dx = Math.abs(item.x - x);
    const dz = Math.abs(item.z - z);
    return item.circular ? Math.hypot(dx, dz) < item.halfX + radius :
      Math.hypot(Math.max(0, dx - item.halfX), Math.max(0, dz - item.halfZ)) < radius;
  });
}

export function towerStairFlight(point) {
  const p = polar(point.x, point.z);
  if (p.r < INNER || p.r > OUTER || onLanding(p.angle)) return 0;
  const flight = Math.floor((point.y - BASE) / RISE) + 1;
  if (flight < 1 || flight >= FLOOR_COUNT || Math.abs(stairHeight(flight, p.angle) - point.y) > 0.055) return 0;
  return flight;
}

export function towerGround(previous, x, z, radius = 0.28) {
  const maxStep = 0.30;
  const from = polar(previous.x, previous.z);
  const to = polar(x, z);
  const fromFlight = towerStairFlight(previous);
  const landing = onLanding(to.angle);
  const stairLane = to.r > INNER + radius && to.r < OUTER - radius;
  if (fromFlight && !landing && !stairLane) return null;

  let next = null;
  if (stairLane && !landing) {
    for (let flight = 1; flight < FLOOR_COUNT; flight++) {
      const height = stairHeight(flight, to.angle);
      if (Math.abs(height - previous.y) > maxStep) continue;
      const leavingLanding = onLanding(from.angle) && from.r >= INNER + radius && from.r <= OUTER - radius;
      if (flight === fromFlight || leavingLanding) next = height;
    }
  }
  if (next === null && (!fromFlight || landing)) {
    for (let floor = 1; floor <= FLOOR_COUNT; floor++) {
      const height = towerFloorY(floor);
      if (Math.abs(height - previous.y) <= maxStep && towerDeckContains(floor, x, z, radius)) next = height;
    }
  }
  if (next === null || !validInsideAt(next, x, z, radius) || stationBlocks(next, x, z, radius)) return null;
  if (next === TOP && galleryWallBlocks(previous, x, z, radius)) return null;
  return next;
}

export function crossesTowerBarrier(part, from, to, radius = 0) {
  const c = Math.cos(part.angle);
  const s = Math.sin(part.angle);
  const dx0 = from.x - part.x, dz0 = from.z - part.z;
  const dx1 = to.x - part.x, dz1 = to.z - part.z;
  const a = [dx0 * c - dz0 * s, from.y ?? part.y, dx0 * s + dz0 * c];
  const b = [dx1 * c - dz1 * s, to.y ?? a[1], dx1 * s + dz1 * c];
  const horizontalRadius = radius;
  const bounds = [
    [-(part.width / 2 + horizontalRadius), part.width / 2 + horizontalRadius],
    [part.y - 0.30, part.y + part.height],
    [-(part.depth / 2 + horizontalRadius), part.depth / 2 + horizontalRadius],
  ];
  let enter = 0, exit = 1;
  for (let axis = 0; axis < bounds.length; axis++) {
    const delta = b[axis] - a[axis];
    const [low, high] = bounds[axis];
    if (Math.abs(delta) < 1e-8) {
      if (a[axis] < low || a[axis] > high) return false;
      continue;
    }
    const t0 = (low - a[axis]) / delta;
    const t1 = (high - a[axis]) / delta;
    enter = Math.max(enter, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
    if (enter > exit) return false;
  }
  return true;
}

function waitPoint(floor) { return { x: -1.50, y: towerFloorY(floor), z: 2.08 }; }

function floorLanding(floor) {
  const y = towerFloorY(floor);
  return [{ x: CENTER.x, y, z: 2.12 }, stairPosition(0, y)];
}

function flightRoute(flight) {
  const count = 35;
  const points = [];
  const sections = [...Array.from({ length: count }, (_, i) => (i + 1) * TAU / count)];
  if (flight === 1) sections.push(STAIR_GATE_ANGLE);
  sections.sort((a, b) => a - b);
  for (const angle of sections) {
    const point = stairPosition(angle, stairHeight(flight, angle));
    if (angle === STAIR_GATE_ANGLE && flight === 1) point.gate = 'stair';
    points.push(point);
  }
  return points;
}

export function towerRouteBetween(fromFloor, toFloor) {
  const from = Math.max(1, Math.min(FLOOR_COUNT, fromFloor));
  const to = Math.max(1, Math.min(FLOOR_COUNT, toFloor));
  if (from === to) return [waitPoint(from)];
  if (from > to) return towerRouteBetween(to, from).reverse();
  const points = [waitPoint(from), ...floorLanding(from)];
  for (let flight = from; flight < to; flight++) points.push(...flightRoute(flight));
  points.push(floorLanding(to)[0], waitPoint(to));
  return points;
}

export function towerRoute(floor) {
  const y = BASE;
  return [
    ...HOME_APPROACH.map(({ x, y, z }) => ({ x, y, z })),
    { x: 0, y, z: TOWER.barriers.door.z, gate: 'door' }, { ...INSIDE },
    ...towerRouteBetween(1, floor),
  ];
}

function stationRoute(item) {
  if (item === STATIONS.lamp) return [...floorLanding(4), { ...item.wait }];
  return [{ x: -1.94, y: item.y, z: 1.14 }, { ...item.wait }];
}

export function towerServiceRoute(duty) {
  const item = STATIONS[duty];
  if (!item || (duty !== 'winch' && duty !== 'lamp')) return [];
  return [...stationRoute(STATIONS.oil).reverse(), ...towerRouteBetween(1, item.floor), ...stationRoute(item)];
}

function nearestApproach(x, z, previousY) {
  let nearest = null;
  for (let i = 1; i < HOME_APPROACH.length; i++) {
    const a = HOME_APPROACH[i - 1];
    const b = HOME_APPROACH[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    const distance = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    const y = a.y + (b.y - a.y) * t;
    if (canStepToHeight(y, previousY) && (nearest === null || distance < nearest.distance)) {
      nearest = { distance, y, halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * t };
    }
  }
  return nearest;
}

function canStepToHeight(y, previousY) {
  return previousY === undefined || Math.abs(y - previousY) <= 0.26;
}

function hutWallBlocks(hx, hz) {
  if (Math.abs(hx) > 1.15 + WALKER_RADIUS || Math.abs(hz) > 1.15 + WALKER_RADIUS) return false;
  for (const [cx, cz, width, depth] of HUT_WALLS) {
    const rx = Math.max(0, Math.abs(hx - cx) - width / 2);
    const rz = Math.max(0, Math.abs(hz - cz) - depth / 2);
    if (rx * rx + rz * rz < WALKER_RADIUS * WALKER_RADIUS) return true;
  }
  return false;
}

export function homeLandHeight(x, z, previousY) {
  if (z >= DOOR_PLANE - 0.25 && z <= DOOR_PLANE && Math.abs(x) < 1.15) {
    return canStepToHeight(BASE, previousY) && Math.abs(x) + WALKER_RADIUS <= TOWER.barriers.door.width / 2 ? BASE : null;
  }
  if (canStepToHeight(0.9, previousY) && x > -2.14 && x < 0.05 && z > 11.77 && z < 13.54) return 0.9;
  const hut = TOWER.homeHut;
  const hx = x - hut.x, hz = z - hut.z;
  if (hutWallBlocks(hx,hz)) return null;
  if (Math.abs(hx) <= 1.14 && Math.abs(hz) <= 1.14 && canStepToHeight(hut.y, previousY)) return hut.y;
  if (canStepToHeight(hut.y, previousY)) {
    if (z >= 6.25 && z <= 7.57 && x > -8.48 && x < -6.29) return hut.y;
  }
  const path = nearestApproach(x, z, previousY);
  if (path && path.distance <= path.halfWidth && z > 4.36) return path.y;
  const { minX, maxX, minZ, maxZ } = HOME_LANDING;
  if (canStepToHeight(BASE, previousY) && x >= minX && x <= maxX && z >= minZ && z <= maxZ &&
      Math.hypot(x, z) > 4.21) return BASE;
  return harborLandHeight(x,z,previousY);
}

export function recoverSavedHomeFoot(player) {
  const {x,y,z} = player, hut = TOWER.homeHut;
  const touchesHut = canStepToHeight(hut.y,y) && hutWallBlocks(x-hut.x,z-hut.z);
  const touchesSill = canStepToHeight(BASE,y) && Math.abs(x) < 1.15 && z >= DOOR_PLANE-.25 && z <= DOOR_PLANE;
  if ((!touchesHut && !touchesSill) || homeLandHeight(x,z,y) !== null) return;
  // Only for old on-foot positions embedded in the revised walls. Start on the nearest supported ring.
  for (let ring=1;ring<=40;ring++) {
    const radius=ring*.02;
    for (let i=0;i<16;i++) {
      const angle=i*Math.PI/8, px=x+Math.sin(angle)*radius, pz=z+Math.cos(angle)*radius;
      const ground=homeLandHeight(px,pz,y);
      if (ground===null) continue;
      Object.assign(player,{x:px,y:ground,z:pz});
      return;
    }
  }
}

export function homeBoatBlocked(x, z) {
  if (harborBoatBlocked(x,z)) return true;
  if (Math.hypot(x, z) < 8.8) return true;
  if (x > -3.11 && x < 0.10 && z > 11.10 && z < 13.76) return true;
  const approach = nearestApproach(x, z);
  return approach.y < 5.40 && approach.distance < approach.halfWidth + 0.37;
}





import { harborBoatBlocked, harborLandHeight } from './harbor-art-layout.js';
