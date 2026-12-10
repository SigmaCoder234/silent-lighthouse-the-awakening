const TAU = Math.PI * 2;
const TAU_SEGMENTS = 24;
const RINGS = [0, 0.38, 0.69, 0.78, 0.91, 1, 1.07];
const DISTANCE = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const box = (x, z, w, d, kind, name, content = {}) => ({ x, z, w, d, kind, name, ...content });
const goods = (kind, count, id = kind) => ({ kind, count, id });
const note = (id, title, text) => ({ id, title, text });
const room = (id, name, x, z, w, d, style, doors, fixtures, extra = {}) => ({
  id, name, x, z, w, d, style, doors, fixtures, ...extra,
});

// Every shore, berth, wall, door, route, and fixed item is authored in metres.
const SITES = [
  {
    id: 'pine', name: 'Сосновая бухта', x: 1, z: 169, w: 45, d: 35, h: 2.12,
    outline: [1, 1.02, .94, 1.03, .96, 1.02, 1, .94, 1, 1.04, .97, 1, 1.01, 1, 1.02, 1.02, .96, .86, .8, .86, .98, 1.03, .96, 1.04],
    berths: [
      ['pier', 'Рыбацкий пирс', 18, false, 'wood', 8.5],
      ['lee', 'Запасной фал под соснами', 20, true, 'wood', 6.4],
    ],
    buildings: [
      room('fish', 'Рыбный сарай', 0, -17, 12, 8, 'fish', [
        ['north', 0, 2.2], ['west', -0.55, 1.65],
      ], [
        box(0, -1.25, 1.3, .64, 'cabinet', 'Масляный шкаф', { items: [goods('oil', 5)] }),
        box(3.9, 2.9, 2.2, .75, 'bench', 'Разделочный стол', {
          note: note('fish-mark', 'Кладовщик', 'Бочка в шкафу полная. Запасной фитиль лежит у косяка, ключ от навеса под верстаком.'),
        }),
        box(-2.5, -2.95, .7, .6, 'crate', 'Жестяная коробка', { items: [goods('wick', 1)] }),
        box(-4.7, 2.8, 1.4, .65, 'shelf', 'Верстак', { key: ['shed-key', 'Ключ от лодочного навеса'] }),
        box(4.8, -1.4, 1.5, 1.4, 'pallet', 'Сети'),
      ], { windows: [['east', -1.7], ['north', 2.7]] }),
      room('house', 'Дом рыбака', -15, 5, 13, 10, 'house', [
        ['north', -2.8, 1.65], ['east', 2.25, 1.5],
      ], [
        box(-4.35, 1.25, 1.4, .75, 'chest', 'Сундук под окном', { items: [goods('oil', 4)] }),
        box(4.75, 1.15, 1.0, 1.5, 'cabinet', 'Платяной шкаф', { items: [goods('board', 2)] }),
        box(2.4, -3.85, 2.5, .7, 'bench', 'Стол у окна', {
          note: note('fish-letter', 'Тронутая солью записка', 'За сараем тише. Держись каменной стены, пока не увидишь пирс через деревья.'),
        }),
        box(-4.9, -1.35, 2.35, .85, 'cot', 'Кровать'),
      ], { divider: ['x', .7, 1.25, 2.0], windows: [['south', 3.15], ['west', 1.35], ['north', 2.2]] }),
      room('shed', 'Лодочный навес', 18, 8, 15, 11, 'shed', [
        ['north', -2.2, 3.5], ['west', 2.15, 1.7],
      ], [
        box(5.3, 3.9, 2.25, .75, 'chest', 'Запертый ящик с крепежом', {
          lock: 'shed-key', items: [goods('parts', 1), goods('board', 3)],
        }),
        box(-1.35, 3.75, 2.4, .85, 'shelf', 'Стеллаж с инструментом', { items: [goods('line', 1)] }),
        box(4.4, -2.7, 4, 1.2, 'hull', 'Лодочный остов'),
        box(-5.4, -3.65, 1.4, .65, 'bench', 'Складка брезента', {
          note: note('pine-prints', 'Следы у навеса', 'В нише видно, кто идёт от воды. Тяжёлая бочка выдаёт себя на настиле.'),
        }),
      ], { windows: [['north', 2.5], ['east', 0.8]] }),
    ],
    paths: [
      { width: 2.4, points: [[0,-27],[0,-22],[-5,-23],[-11,-18],[-17,-8],[-18,-1]] },
      { width: 1.75, points: [[-6,-17],[-10,-14],[-10,-9],[-7,-4],[-8,1],[-6,9],[5,12],[10,10]] },
      { width: 2.2, points: [[-6,-24],[10,-24],[19,-14],[22,-7],[16,2]] },
      { width: 1.7, points: [[16,2],[18,-6],[22,-12],[19,-19],[16,-23]] },
    ],
    patrol: [[-16,-19],[-10,-23],[-6,-25],[7,-26],[11,-21],[7,-17],[8,-9.5],[1,-11],[-8,-11]],
    landmarks: [
      [-25,-5,'stone'],[-10,-14,'wall'],[8,-11,'stone'],[12,15,'wall'],[29,7,'stone'],
    ],
    wayposts: [[-7,-23,'fish','shed'],[8,-6,'shed','house']],
    hint: 'Шкаф в рыбном сарае рядом с пирсом. Дальний проход идёт вдоль задней стены.',
  },
  {
    id: 'quarantine', name: 'Карантинный мыс', x: 232, z: 81, w: 75, d: 55, h: 5.35,
    outline: [1,.94,.96,.9,1,1.02,.95,1.01,1.08,1.02,1,.97,.91,.89,.97,1,1.05,.94,1,.98,1.01,.98,.93,1.01],
    berths: [
      ['pier', 'Пирс лазарета', 12, false, 'wood', 10.5],
      ['lee', 'Служебная лестница', 14, true, 'stone', 9.5],
    ],
    buildings: [
      room('ward', 'Красный лазарет', -25, -4, 31, 19, 'brick', [
        ['west', 0, 2.5], ['south', 5, 1.8], ['north', -10.8, 1.8, 'latch'],
      ], [
        box(-10.05, -4.8, 2.2, .83, 'cabinet', 'Шкаф перевязочной', { items: [goods('medical', 2)] }),
        box(9.6, 6.35, 2.5, .9, 'shelf', 'Стеллаж подсобного крыла', { items: [goods('parts', 2), goods('oil', 8)] }),
        box(7.9, -7.6, 2.4, .85, 'bench', 'Журнал дежурного', {
          note: note('ward-duty', 'Запись дежурного', 'На северной двери засов изнутри. К лестнице ведёт тропа между прачечной и оградой.'),
        }),
        box(-10.9, 7.4, 2.8, .93, 'cot', 'Пустая койка'),
        box(-4.5, 7.45, 2.8, .93, 'cot', 'Соседняя койка'),
        box(2.45, -5.4, 2.8, .93, 'cot', 'Накрытая койка'),
      ], { divider: ['z', -2.25, 0, 2.8, 'metal'], windows: [['west', -5], ['north', -3.5], ['north', 7.8], ['south', -6.8], ['east', 4.7]] }),
      room('wash', 'Каменная прачечная', -13, 21, 15, 12, 'stone', [
        ['south', 0, 2.0], ['west', -1, 1.65],
      ], [
        box(-3.7, -4.35, 2.15, .75, 'shelf', 'Льняной стеллаж', { items: [goods('wick', 2)] }),
        box(3.6, 3.15, 2.0, 1.0, 'basin', 'Чугунная ванна', {
          note: note('wash-pipes', 'Пустые трубы', 'Металлические трубы передают каждый удар в лазарет. Двор гасит шаги сильнее.'),
        }),
        box(1.1, -4.2, 2.2, .75, 'bench', 'Щит фидера радиорубки', { station: 'breaker' }),
      ], { windows: [['north', 3.35], ['east', -1.9]] }),
      room('radio', 'Радиорубка', 11, -18, 17, 11, 'radio', [
        ['west', -1, 1.65], ['south', -1, 1.6],
      ], [
        box(2.8, -3.35, 3.2, .85, 'radio', 'Приёмник и схема пеленгов', {
          station: 'quarantine-radio', items: [goods('chart', 1)],
          note: note('radio-pass', 'Последний пеленг', '«Красная крыша… за северной дверью лестница… обходи двор со стороны прачечной…»'),
        }),
        box(-4.2, 2.4, 1.6, .8, 'chest', 'Ящик связиста', { items: [goods('parts', 1)] }),
        box(6.1, 2.95, 2.5, .85, 'shelf', 'Полка приёмников'),
      ], { windows: [['north', -3.65], ['east', 1.8]] }),
    ],
    paths: [
      { width: 2.9, points: [[-67,0],[-57,0],[-47,-3],[-41,-4]] },
      { width: 2.1, points: [[-56,0],[-55,12],[-47,19],[-32,24],[-22,20],[-20,20]] },
      { width: 2.2, points: [[-13,28],[-8,29],[5,22],[11,10],[11,-13]] },
      { width: 2.0, points: [[-33,-17],[-35,-22],[-42,-25],[-51,-29],[-62,-35]] },
      { width: 1.8, points: [[-22,6],[-17,12],[-13,13],[-5,5],[-1,-12],[2,-19]] },
    ],
    patrol: [[-44,-4],[-44,-15],[-39,-17],[-23,-17],[-8,-17],[-6,-9],[-7,3],[-14,8],[-29,8],[-42,8]],
    landmarks: [[-45,12,'wall'],[-31,18,'wall'],[-2,12,'well'],[6,-28,'stone'],[-37,-19,'stone']],
    wayposts: [[-54,6,'wash','ward'],[-4,9,'radio','wash']],
    hint: 'В лазарет ведут двор и технический вход. Северный засов открывается изнутри.',
  },
  {
    id: 'breakwater', name: 'Чёрный волнолом', x: -260, z: 122, w: 100, d: 72.5, h: 4.45,
    outline: [.93,.99,1.04,1,.96,1.01,1,1.02,1,.98,1.02,.98,1.02,.97,.95,.92,1,.98,1,.94,1,.96,.88,.84],
    berths: [
      ['pier', 'Открытый пирс дока', 0, false, 'stone', 11.5],
      ['lee', 'Тихий причал за базальтом', 22, false, 'wood', 10.5],
    ],
    buildings: [
      room('drydock', 'Сухой док', 54, -2, 29, 17, 'dock', [
        ['east', 0, 3.5], ['west', 1.0, 2.6], ['north', -7, 1.85, 'latch'],
      ], [
        box(8.9, -5.85, 3.3, 1.15, 'chest', 'Тяжёлый ящик с деталями корпуса', { items: [goods('parts', 3)] }),
        box(-10.75, 5.8, 2.4, .85, 'shelf', 'Катушка на стеллаже', { items: [goods('line', 2)] }),
        box(-8.55, -5.2, 3.5, 1.3, 'hull', 'Ремонтируемый киль'),
        box(5.85, 5.5, 2.2, .81, 'bench', 'Ведомость дока', {
          station: 'dynamo', note: note('dock-cargo', 'Ведомость дока', 'Динамо питает станцию на склоне. Позывной на сегодня оставлен у дозорного в форте.'),
        }),
      ], { windows: [['north', 6], ['south', -4], ['south', 6.7]] }),
      room('fort', 'Базальтовый форт', 0, 10, 28, 21, 'fort', [
        ['east', -2, 2.45], ['north', -4.5, 1.95],
      ], [
        box(-10.2, 6.55, 2.6, .85, 'chest', 'Сундук под бойницей', { items: [goods('oil', 7), goods('board', 3)] }),
        box(4.4, 7.9, 2.4, .82, 'bench', 'Стол дозорного', {
          note: note('fort-watch', 'Журнал дозора', 'Позывной «Скат». Селектор на УКРЫТЫЙ канал, затем вызов с рабочего стола. Лодку ставить за базальтом.'),
        }),
        box(-6.65, -6.65, 2.9, .9, 'shelf', 'Полка дозорного'),
      ], { divider: ['x', -1.2, 1.4, 2.4], windows: [['north', 5.55], ['east', 5.65], ['south', -5.55]] }),
      room('signal', 'Сигнальная станция', 0, -22, 17, 13, 'signal', [
        ['south', 0, 2.1], ['east', -.5, 1.62],
      ], [
        box(3.25, -4.25, 3.1, .85, 'radio', 'Стол сигнальщика', {
          station: 'signal-radio', items: [goods('chart', 1)],
          note: note('signal-log', 'Запись о сигналах', 'Один длинный всполох зовёт судно к форту. Два коротких отмечают наш тихий проход вдоль базальта.'),
        }),
        box(-5.1, 3.55, 1.55, .82, 'shelf', 'Запасное весло', { items: [goods('parts', 1, 'spare-oar')] }),
        box(-2.2, 4.65, 1.4, .65, 'bench', 'Переключатель каналов', { station: 'selector' }),
      ], { windows: [['north', -3.4], ['north', 3.4], ['west', 1.65]] }),
      room('store', 'Склад у затопленного тоннеля', 31, 25, 20, 12, 'stone', [
        ['south', -2.2, 1.85], ['west', .65, 2.2],
      ], [
        box(7.0, 3.55, 2.3, .82, 'cabinet', 'Шкаф припасов', { items: [goods('wick', 2), goods('oil', 5)] }),
        box(-5.95, -4.25, 2.4, .85, 'bench', 'Затопленная горловина', {
          note: note('flood-mark', 'Отметка уровня воды', 'Тоннель закрыт водой. Сухая тропа уходит к форту и сигнальной станции.'),
        }),
      ], { windows: [['south', 3.7], ['east', 1.35]] }),
    ],
    paths: [
      { width: 3.3, points: [[87,0],[75,0],[68,-2],[63,-2]] },
      { width: 2.5, points: [[40,-1],[26,2],[16,7],[14,8]] },
      { width: 2.15, points: [[24,2],[22,-8],[18,-19],[8,-22]] },
      { width: 2.1, points: [[48,-10],[52,-19],[60,-25],[68,-29],[76,-29]] },
      { width: 2.0, points: [[12,11],[17,19],[20,25],[23,25],[30,32]] },
      { width: 1.8, points: [[-4,-1],[-12,-7],[-11,-13],[0,-15]] },
    ],
    patrol: [[17,9],[18,0],[13,-8],[11,-18],[20,-21],[27,-14],[35,-7],[39,0],[28,8],[20,16]],
    landmarks: [[15,-6,'wall'],[22,-14,'wall'],[12,15,'wall'],[35,17,'stone'],[72,-20,'stone'],[7,-11,'lookout']],
    wayposts: [[70,-6,'drydock','signal'],[21,5,'fort','signal']],
    hint: 'От сигнальной станции видна дорога к обоим причалам. Укрытый берег длиннее и тише.',
  },
];

export const ARCHIPELAGO_IDS = SITES.map(({ id }) => id);

// Generated islands have fixed geometry for the life of this layout. A door's
// open state stays dynamic and is checked against the live set on every query.
const collisionGrids = new WeakMap();
export function hasStaticIslandGeometry(island) { return collisionGrids.has(island); }
const CELL_SIZE = 6;
const bucketKey = (column, row) => column + row * 65536;
function buildCollisionGrid(island) {
  const cells = new Map();
  function insert(rect, padding, group) {
    const left = Math.floor((rect.x - rect.w / 2 - padding) / CELL_SIZE);
    const right = Math.floor((rect.x + rect.w / 2 + padding) / CELL_SIZE);
    const near = Math.floor((rect.z - rect.d / 2 - padding) / CELL_SIZE);
    const far = Math.floor((rect.z + rect.d / 2 + padding) / CELL_SIZE);
    for (let z = near; z <= far; z++) for (let x = left; x <= right; x++) {
      const key = bucketKey(x,z);
      let cell = cells.get(key);
      if (!cell) {
        cell = { floorSolid:[], floorDoors:[], buildings:[], ramps:[], solid:[], doors:[], fixtures:[] };
        cells.set(key,cell);
      }
      cell[group].push(rect);
    }
  }
  for (const obstacle of island.obstacles) {
    insert(obstacle,1,'floorSolid');
    insert(obstacle,0,'solid');
  }
  for (const building of island.buildings) {
    insert(building,3,'buildings');
    for (const wall of building.walls) {
      insert(wall,0,'solid');
      if (wall.y <= building.floor + .15) insert(wall,1,'floorSolid');
    }
    for (const door of building.entries) { insert(door,0,'doors'); insert(door,1,'floorDoors'); }
    for (const fixture of building.fixtures) { insert(fixture,0,'fixtures'); insert(fixture,1,'floorSolid'); }
  }
  for (const dock of island.docks) {
    for (const ramp of [dock.ramp,dock.runway]) {
      const { from, to } = ramp;
      const bound = { x:(from.x+to.x)/2, z:(from.z+to.z)/2,
        w:Math.abs(to.x-from.x)+ramp.width, d:Math.abs(to.z-from.z)+ramp.width, ramp };
      insert(bound,1,'ramps');
    }
  }
  collisionGrids.set(island,cells);
}

function angular(index) { return TAU * index / TAU_SEGMENTS; }

function makeTerrain(site) {
  const rings = RINGS.map((fraction, ri) => {
    const height = [site.h, site.h, site.h, site.h - .27, site.h * .53, .16, -1.25][ri];
    return site.outline.map((contour, index) => {
      const angle = angular(index);
      const y = height + (ri >= 3 && ri <= 4 ? Math.sin(angle * 3 + 0.45) * .16 : 0);
      return { x: site.x + Math.cos(angle) * site.w * contour * fraction, y,
        z: site.z + Math.sin(angle) * site.d * contour * fraction };
    });
  });
  const wedges = site.outline.map((_, index) => {
    const next = (index + 1) % TAU_SEGMENTS;
    return rings.slice(1).flatMap((outer, i) => {
      const inner = rings[i];
      return i === 0 ? [[inner[index], outer[index], outer[next], i]]
        : [[inner[index], outer[index], outer[next], i], [inner[index], outer[next], inner[next], i]];
    });
  });
  return { rings, wedges };
}

export function terrainAt(island, x, z) {
  const angle = Math.atan2((z - island.z) / island.d, (x - island.x) / island.w);
  const wedge = Math.min(TAU_SEGMENTS - 1, Math.floor((angle < 0 ? angle + TAU : angle) / angular(1)));
  for (const [a, b, c] of island.terrain.wedges[wedge]) {
    const area = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / area;
    const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / area;
    const w = 1 - u - v;
    if (Math.min(u, v, w) >= -1e-7) return u * a.y + v * b.y + w * c.y;
  }
  return null;
}

function berth(site, [suffix, label, ray, extra, style, rampLength]) {
  const inner = site.terrain.rings[3][ray], shore = site.terrain.rings[5][ray];
  const length = DISTANCE(inner, shore);
  const dx = (shore.x - inner.x) / length, dz = (shore.z - inner.z) / length;
  const from = (ahead, side = 0) => ({ x: shore.x + dx * ahead - dz * side, z: shore.z + dz * ahead + dx * side });
  const ramp = { from: from(-Math.min(length, rampLength)), to: from(.64), width: 2.6, top: .9 };
  ramp.bottom = terrainAt(site, ramp.from.x, ramp.from.z);
  const runway = { from: ramp.to, to: from(4.7), width: 2.6, top: .9, bottom: .9 };
  const yaw = Math.atan2(dx, dz);
  const foot = { ...from(3.55), y: .9 };
  const post = { ...from(4.09, 1.02), y: 1.44 };
  return {
    id: site.id + ':' + suffix, islandId: site.id, label, extra, style, yaw,
    heading: yaw + Math.PI, ramp, runway, foot, post, boat: from(7.22), approach: from(20),
  };
}

const SKIN = .25;
const SIDES = ['north', 'south', 'west', 'east'];
function buildHouse(island, definition) {
  const { x, z, w, d } = definition;
  const building = { ...definition, id: island.id + '/' + definition.id, x: island.x + x, z: island.z + z };
  const compass = (side, t, offset = 0) => ({
    x: building.x + (side === 'west' ? -w / 2 - offset : side === 'east' ? w / 2 + offset : t),
    z: building.z + (side === 'north' ? -d / 2 - offset : side === 'south' ? d / 2 + offset : t),
  });
  const samples = [-1, 0, 1].flatMap((sx) => [-1, 0, 1].map((sz) =>
    terrainAt(island, building.x + sx * w / 2, building.z + sz * d / 2) ?? 0));
  const floor = Math.max(...samples) + .075;
  const wallHeight = definition.style === 'fort' || definition.style === 'dock' ? 3.75 : 3.26;
  Object.assign(building, { floor, wallHeight, walls: [], ramps: [], entries: [], windows: [] });
  const wall = (x, z, w, d, y = floor, height = wallHeight) => ({ x, z, w, d, y, height });

  for (const side of SIDES) {
    const parallelX = side === 'north' || side === 'south';
    const length = parallelX ? w : d;
    const openings = building.doors.filter(([face]) => face === side).map(([, t, span, lock]) => ({
      t, span, lock, window: false,
    }));
    for (const [, t] of (definition.windows ?? []).filter(([face]) => face === side)) {
      openings.push({ t, span: 1.13, window: true });
    }
    const segment = (start, end, y, height) => {
      const span = end - start;
      if (span <= 0.001) return;
      const p = compass(side, (start + end) / 2);
      building.walls.push(wall(p.x, p.z, parallelX ? span : SKIN, parallelX ? SKIN : span, y, height));
    };
    let edge = -length / 2;
    for (const { t, span, lock, window } of openings.sort((a, b) => a.t - b.t)) {
      segment(edge, t - span / 2);
      edge = t + span / 2;
      const p = compass(side, t);
      if (window) {
        segment(t - span / 2, edge, floor, 1.11);
        segment(t - span / 2, edge, floor + 2.48, wallHeight - 2.48);
        building.windows.push({ ...p, side, width: span, yaw: parallelX ? 0 : Math.PI / 2 });
      } else {
        segment(t - span / 2, edge, floor + 2.23, wallHeight - 2.23);
        const from = compass(side, t, 2.5);
        const to = compass(side, t, -.27);
        building.ramps.push({ from, to, width: span, bottom: terrainAt(island, from.x, from.z) ?? floor, top: floor });
        building.entries.push({
          ...wall(p.x, p.z, parallelX ? span : .14, parallelX ? .14 : span, floor, 2.23),
          id: building.id + '/' + side, side, width: span, lock,
          inside: compass(side, t, -1.05), outside: compass(side, t, 1.05),
          handle: { ...p, y: floor + 1.04 },
        });
      }
    }
    segment(edge, length / 2);
  }

  if (definition.divider) {
    const [axis, fixed, at, width, style] = definition.divider;
    const alongX = axis === 'z';
    const span = (alongX ? w : d) / 2;
    for (const [a, b] of [[-span, at - width / 2], [at + width / 2, span]]) {
      const pos = (a + b) / 2, length = b - a;
      building.walls.push(wall(building.x + (alongX ? pos : fixed), building.z + (alongX ? fixed : pos),
        alongX ? length : SKIN, alongX ? SKIN : length));
    }
    if (style === 'metal') {
      const pos = { x: building.x + (alongX ? at : fixed), z: building.z + (alongX ? fixed : at) };
      const clearance = 2.22;
      building.walls.push(wall(pos.x, pos.z, alongX ? width : SKIN, alongX ? SKIN : width,
        floor + clearance, wallHeight - clearance));
      building.entries.push({
        ...wall(pos.x, pos.z, alongX ? width : .14, alongX ? .14 : width, floor, clearance),
        id: building.id + '/divider', side: alongX ? 'north' : 'west', width, lock: 'metal',
        inside: pos, outside: pos, handle: { ...pos, y: floor + 1.1 },
      });
    }
  }

  building.fixtures = definition.fixtures.map((f, i) => {
    const id = building.id + '/fixture-' + i;
    const pos = { x: building.x + f.x, z: building.z + f.z };
    const height = ({ cabinet: 1.55, shelf: 1.18, crate: .58, chest: .64, hull: .58, cot: .61, pallet: .44 })[f.kind] ?? .9;
    return {
      ...f, ...pos, id, buildingId: building.id, y: floor, height, lock: f.lock ? island.id + '/' + f.lock : null,
      target: { ...pos, y: floor + height * .84 },
      key: f.key ? { id: island.id + '/' + f.key[0], title: f.key[1] } : null,
      note: f.note ? { ...f.note, id: island.id + '/' + f.note.id, islandId: island.id } : null,
      items: (f.items ?? []).map(({id: suffix, kind, count}, slot) => ({
        id: id + '/' + suffix, kind, count, x: pos.x + (slot - (f.items.length - 1) / 2) * .44,
        y: floor + Math.min(height * .73, .85), z: pos.z, containerId: id,
        container: kind === 'oil' ? 'barrel' : undefined,
      })),
    };
  });
  return building;
}

function seeded(seed) {
  let n = seed >>> 0;
  return () => {
    n = (n + 0x6D2B79F5) | 0;
    let v = Math.imul(n ^ n >>> 15, 1 | n);
    v = Math.imul(v ^ v >>> 7, 61 | v) ^ v;
    return ((v ^ v >>> 14) >>> 0) / 4294967296;
  };
}

export function createArchipelago(seed, sites=SITES) {
  return sites.map((site, index) => {
    const random = seeded(seed ^ Math.imul(index + 1, 839821));
    const island = { ...site, r: Math.max(site.w, site.d), terrain: makeTerrain(site) };
    island.docks = site.berths.map((def) => berth(island, def));
    island.dock = island.docks[0];
    island.buildings = site.buildings.map((def) => buildHouse(island, def));
    island.paths = site.paths.map(({width, points}) => ({
      width, points: points.map(([x,z]) => {
        const p = { x: site.x + x, z: site.z + z };
        return { ...p, y: terrainAt(island, p.x, p.z) };
      }),
    }));
    island.resources = island.buildings.flatMap(({ fixtures }) => fixtures.flatMap(({ items }) => items));
    island.notes = island.buildings.flatMap(({ fixtures }) => fixtures.map(({ note }) => note).filter(Boolean));
    island.outline = island.terrain.rings[5];
    island.patrol = site.patrol.map(([x, z]) => ({ x: site.x + x, z: site.z + z, y: terrainAt(island, site.x + x, site.z + z) ?? site.h }));
    if (random() > .5) island.patrol.reverse();
    island.landmarks = site.landmarks.map(([x,z,kind]) => ({ x: site.x+x, z: site.z+z, kind }));
    island.decor = [];
    if (site.id === 'pine') {
      for (const [ox,oz,size] of [[-16,-22,1.6],[-14,-19,1.2],[-22,-16,1.88],[8,-22,1.68],[11,-19,1.66],
        [17,-16,1.84],[21,-17,1.3],[28,-10,1.72],[-15,-11,1.48],[-9,-16,1.5]]) {
        const x = site.x+ox,z = site.z+oz,y = terrainAt(island,x,z);
        if (y !== null && y > .3) island.decor.push({x,y,z,size,kind:'tree',angle:Math.atan2(ox,oz)});
      }
    }
    for (let i = 0; i < 108; i++) {
      const p = { x: site.x + (random() - .5) * site.w * 2, z: site.z + (random() - .5) * site.d * 2 };
      const y = terrainAt(island, p.x, p.z);
      if (y === null || y < .42 || island.buildings.some((b) => Math.abs(p.x - b.x) < b.w / 2 + 4 &&
        Math.abs(p.z - b.z) < b.d / 2 + 4) || island.paths.some((path) =>
        path.points.some((next, k) => k && segmentDistance(p, path.points[k-1], next) < path.width + .65))) continue;
      if(site.id==='abyss' && Math.abs(p.x-site.x)<16 && p.z>site.z-28 && p.z<site.z+28)continue;
      const kind = i % 3 !== 0 && site.id !== 'breakwater' && site.id!=='abyss' && y > site.h * .84 ? 'tree' : 'stone';
      const size = .55 + random() * 1.18;
      island.decor.push({ ...p, y, kind, size, angle: random() * TAU });
    }
    const obstacle = (x,z,w,d,height) => ({
      x, z, w, d, height, y: terrainAt(island,x,z) ?? island.h,
    });
    island.obstacles = island.landmarks.flatMap(({x,z,kind}) => {
      if (kind === 'lookout') return [];
      if (kind === 'wall') return Array.from({length:7}, (_, i) => obstacle(x + (i-3)*.51,z + (i-3)*.29,.55,.55,.82));
      return [obstacle(x,z,kind === 'well' ? 1.15 : 1.36,kind === 'well' ? 1.15 : .99,kind === 'well' ? .92 : 1.24)];
    });
    for(const [x,z,width,depth,height] of site.solids??[])
      island.obstacles.push(obstacle(site.x+x,site.z+z,width,depth,height));
    island.wayposts = site.wayposts.map(([ox,oz,...keys])=>({x:site.x+ox,z:site.z+oz,keys}));
    for (const post of island.wayposts) island.obstacles.push(obstacle(post.x,post.z,.14,.14,1.85));
    buildCollisionGrid(island);
    return island;
  });
}

export function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const length = dx * dx + dz * dz;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

export function rampAt(ramp, x, z, margin = 0) {
  const { from, to, width } = ramp;
  const dx = to.x - from.x, dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  const along = ((x - from.x) * dx + (z - from.z) * dz) / length;
  const across = ((z - from.z) * dx - (x - from.x) * dz) / length;
  if (along < -margin || along > length + margin || Math.abs(across) > width / 2 - margin) return null;
  return ramp.bottom + (ramp.top - ramp.bottom) * Math.max(0, Math.min(1, along / length));
}

function overlap(rect, x, z, margin = 0) {
  return Math.abs(x - rect.x) < rect.w / 2 + margin && Math.abs(z - rect.z) < rect.d / 2 + margin;
}

export function islandSurface(island, x, z, opened, radius = .26) {
  const grid = radius <= 1 ? collisionGrids.get(island) : null;
  const cell = grid?.get(bucketKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
  const obstacles = grid ? cell?.floorSolid : island.obstacles;
  if (obstacles) for (const obstacle of obstacles) if (overlap(obstacle,x,z,radius)) return null;
  if (cell) for (const door of cell.floorDoors) if (!opened.has(door.id) && overlap(door,x,z,radius)) return null;
  let y = terrainAt(island, x, z);
  if (y !== null && y < .14) y = null;
  if (grid) {
    if (cell) for (const { ramp } of cell.ramps) {
      const h = rampAt(ramp,x,z,radius*.5);
      if (h !== null) y = Math.max(y ?? h,h);
    }
  } else for (const dock of island.docks) {
    for (const ramp of [dock.ramp, dock.runway]) {
      const h = rampAt(ramp, x, z, radius * .5);
      if (h !== null) y = Math.max(y ?? h, h);
    }
  }
  const buildings = grid ? cell?.buildings : island.buildings;
  if (!buildings) return y;
  for (const building of buildings) {
    if (!overlap(building, x, z, 3)) continue;
    if (!grid && (building.walls.some((wall) => wall.y <= building.floor + .15 && overlap(wall, x, z, radius)) ||
      building.entries.some((door) => !opened.has(door.id) && overlap(door, x, z, radius)) ||
      building.fixtures.some((fixture) => overlap(fixture, x, z, radius)))) return null;
    if (overlap(building, x, z)) y = building.floor;
    for (const ramp of building.ramps) {
      const h = rampAt(ramp, x, z, radius * .4);
      if (h !== null) y = Math.max(y ?? h, h);
    }
  }
  return y;
}

function segmentHitsRect(a, b, rect) {
  const left = rect.x - rect.w / 2, right = rect.x + rect.w / 2;
  const near = rect.z - rect.d / 2, far = rect.z + rect.d / 2;
  if ((a.x < left && b.x < left) || (a.x > right && b.x > right) ||
      (a.z < near && b.z < near) || (a.z > far && b.z > far)) return false;
  let min = 0, max = 1;
  const withHeight = Number.isFinite(a.y) && Number.isFinite(b.y);
  for (let i = 0; i < (withHeight ? 3 : 2); i++) {
    const axis = i === 0 ? 'x' : i === 1 ? 'z' : 'y';
    const low = i === 0 ? left : i === 1 ? near : rect.y;
    const high = i === 0 ? right : i === 1 ? far : rect.y + rect.height;
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-8) {
      if (a[axis] < low || a[axis] > high) return false;
      continue;
    }
    const t1 = (low - a[axis]) / delta, t2 = (high - a[axis]) / delta;
    min = Math.max(min, Math.min(t1, t2));
    max = Math.min(max, Math.max(t1, t2));
    if (max < min) return false;
  }
  return max > .005 && min < .995;
}

export function islandSight(island, a, b, opened, omit) {
  const grid = collisionGrids.get(island);
  if (grid) {
    const left = Math.floor(Math.min(a.x,b.x)/CELL_SIZE), right = Math.floor(Math.max(a.x,b.x)/CELL_SIZE);
    const near = Math.floor(Math.min(a.z,b.z)/CELL_SIZE), far = Math.floor(Math.max(a.z,b.z)/CELL_SIZE);
    // Long sightlines are cheaper to test once against the original shape list.
    if ((right-left+1)*(far-near+1) <= 16) {
      for (let z=near; z<=far; z++) for (let x=left; x<=right; x++) {
        const cell = grid.get(bucketKey(x,z));
        if (!cell) continue;
        for (const solid of cell.solid) if (segmentHitsRect(a,b,solid)) return false;
        for (const door of cell.doors) if (door.id !== omit && !opened.has(door.id) && segmentHitsRect(a,b,door)) return false;
        for (const item of cell.fixtures) if (item.id !== omit && segmentHitsRect(a,b,item)) return false;
      }
      return true;
    }
  }
  return !island.obstacles.some((part) => segmentHitsRect(a,b,part)) && island.buildings.every((building) =>
    !building.walls.some((wall) => segmentHitsRect(a, b, wall)) &&
    !building.entries.some((door) => door.id !== omit && !opened.has(door.id) && segmentHitsRect(a, b, door)) &&
    !building.fixtures.some((item) => item.id !== omit && segmentHitsRect(a, b, item)));
}
