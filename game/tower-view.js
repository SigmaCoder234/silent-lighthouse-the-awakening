import { scaleBoxTexture, SURFACE_TILE_METERS } from './coastal-view.js';
import { TOWER, towerFloorY, towerWallRadius } from './tower-layout.js';
import { applyWeathering } from './materials.js';
import { fixSceneryTransforms } from './static-transforms.js';

const TAU = 2 * Math.PI;
const { stairs, stations, lantern } = TOWER;
const top = towerFloorY(4);

let cachedGlowTexture = null;
function glowTexture(THREE) {
  if (cachedGlowTexture || typeof document==='undefined') return cachedGlowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,244,214,1)');
  gradient.addColorStop(0.16, 'rgba(255,216,150,0.85)');
  gradient.addColorStop(0.48, 'rgba(255,184,96,0.22)');
  gradient.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  cachedGlowTexture = new THREE.CanvasTexture(canvas);
  cachedGlowTexture.colorSpace = THREE.SRGBColorSpace;
  return cachedGlowTexture;
}

function surface(THREE, material, positions, uv, parent) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = !material.transparent;
  parent.add(mesh);
  return mesh;
}

// Cylinders built from quads get one normal per facet, which reads as vertical
// planking. Replace the side normals with a true radial normal.
function smoothRadialNormals(mesh) {
  const position = mesh.geometry.attributes.position;
  const normal = mesh.geometry.attributes.normal;
  for (let i = 0; i < position.count; i++) {
    const ny = normal.getY(i);
    if (Math.abs(ny) > 0.86) continue;
    const x = position.getX(i), z = position.getZ(i);
    const length = Math.hypot(x, z) || 1;
    const horizontal = Math.sqrt(1 - ny * ny);
    const side = Math.sign(normal.getX(i) * x + normal.getZ(i) * z);
    normal.setXYZ(i, side * x / length * horizontal, ny, side * z / length * horizontal);
  }
  normal.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
  return mesh;
}

function batch(THREE, material, parent, planarDeck = false) {
  const positions = [], uv = [];
  return {
    quad(a, b, c, d, width = 1, height = 1, u = 0, v = 0) {
      const vertices = [a, b, c, a, c, d];
      positions.push(...vertices.flat());
      if (planarDeck && vertices.every((p) => p[1] === a[1])) {
        for (const [x, , z] of vertices) uv.push(x / SURFACE_TILE_METERS, z / SURFACE_TILE_METERS);
        return;
      }
      uv.push(u, v, u + width, v, u + width, v + height, u, v, u + width, v + height, u, v + height);
    },
    deckTriangle(a, b, c) {
      for (const [x, y, z] of [a, b, c]) {
        positions.push(x, y, z);
        uv.push(x / SURFACE_TILE_METERS, z / SURFACE_TILE_METERS);
      }
    },
    finish() { return surface(THREE, material, positions, uv, parent); },
  };
}

function polar(angle, radius, y, center = null) {
  return [(center?.x ?? 0) + Math.sin(angle) * radius, y, (center?.z ?? 0) + Math.cos(angle) * radius];
}

// Smooth, indexed radial rock body. Unlike batch() this shares vertices between
// rings so the normals interpolate and the silhouette reads as weathered stone
// instead of a faceted polygon.
function rockBody(THREE, material, parent, options) {
  const SEG = options.segments ?? 96;
  const profile = options.profile;
  const rows = profile.length;
  const cols = SEG + 1;
  const topY = profile[rows - 1].y;
  const rough = options.roughness ?? 1;
  const uRepeat = options.uRepeat ?? 7;
  const vScale = options.vScale ?? 0.20;
  const pos = [], uv = [], idx = [], colors = [];
  for (let j = 0; j < rows; j++) {
    const p = profile[j];
    const edgeFade = j === 0 || j === rows - 1 ? 0 : 1;
    const highFade = 1 - Math.max(0, Math.min(1, (p.y - (topY - 1.4)) / 1.4)) * 0.55;
    for (let i = 0; i < cols; i++) {
      const a = (i % SEG) / SEG * TAU;
      const n = Math.sin(a * 3.0 + 0.6) * 0.42 + Math.sin(a * 7.0 - 1.1) * 0.25
        + Math.sin(a * 12.0 + 2.2) * 0.16 + Math.sin(a * 21.0 - 0.7) * 0.085;
      const ledge = Math.sin(p.y * 2.55 + Math.sin(a * 2.4 + 0.9) * 1.15) * 0.5 + 0.5;
      const strata = (Math.min(.75, Math.max(.25, ledge)) - 0.5) * 0.85;
      const groove = (Math.sin(a * 9.0 + Math.sin(a * 2.5) * 1.6) * 0.5 + 0.5) * 0.16;
      const buttress = Math.sin(a * 2.0 + 1.1) * 0.5 + Math.sin(a * 4.0 - 0.4) * 0.32
        + Math.sin(a * 1.3 + 2.4) * 0.22;
      const r = p.r * (1 + n * 0.082 * rough * highFade + strata * 0.045 * rough * highFade)
        - groove * rough * highFade + buttress * 0.42 * rough * Math.max(0, 1 - p.y / topY);
      const elevation = Math.max(0, Math.min(1, p.y / topY));
      const headland = Math.max(0, Math.sin(a - .6)) * Math.pow(Math.sin(Math.PI * elevation), 1.5);
      // Displaced beds end against oblique faults. The raised blocks expose
      // pale cleavage faces above the dark, tide-washed foot of the cliff.
      const fault = Math.sin(3*a-.48+.062*p.y) + .47*Math.sin(5*a+.81-.11*p.y);
      const block = THREE.MathUtils.smoothstep(fault,-.15,.16);
      const joint = 1-THREE.MathUtils.smoothstep(Math.abs(fault),.05,.34);
      const dip = .77*Math.sin(2*a+.26) + .63*Math.sin(4*a-1.10)
        + .41*Math.cos(3*a+.57) + .85*block;
      const thickness = .77+.21*Math.cos(3*a-.48)+.09*block;
      const bedding = (p.y-dip)*thickness;
      const bed = Math.cos(bedding*3.76);
      const shelf = headland*.25 + edgeFade * (.25*bed*(1-.76*joint)-.36*joint) * rough;
      const y = p.y + edgeFade * (Math.sin(a * 5 + j * 1.7) * 0.09 + strata * 0.23) * rough * highFade;
      pos.push(Math.sin(a) * (r+shelf), y, Math.cos(a) * (r+shelf));
      uv.push(i/SEG*uRepeat+.047*Math.sin(y*.62+3*a), (y-dip)*thickness*vScale);
      const tideLine = .34+.22*Math.sin(3*a);
      const dry = THREE.MathUtils.smoothstep(y,tideLine,tideLine+1.23);
      const exposure = THREE.MathUtils.smoothstep(.72*Math.cos(2*a-.52)+.38*Math.sin(5*a+.41)+.23*bed,-.76,.92);
      const face = .68*(1-dry) + dry*(1.20+.68*exposure+.13*bed-.39*joint);
      colors.push(face*(.90+.06*dry),face*(.99+.09*dry),face*(1.05+.14*dry));
    }
  }
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < SEG; i++) {
      const a = j * cols + i, b = a + 1, c = (j + 1) * cols + i, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  // Separate cap vertices keep the vertical rock wall's normals and UVs off the plateau.
  const last = (rows - 1) * cols;
  const cap = pos.length / 3;
  for (let i = 0; i < SEG; i++) {
    const [x, y, z] = pos.slice((last + i) * 3, (last + i) * 3 + 3);
    pos.push(x, y, z);
    colors.push(1,1,1);
    uv.push(x / SURFACE_TILE_METERS, z / SURFACE_TILE_METERS);
  }
  const center = pos.length / 3;
  pos.push(0, topY + 0.015, 0);
  colors.push(1,1,1);
  uv.push(0, 0);
  for (let i = 0; i < SEG; i++) idx.push(center, cap + i, cap + (i + 1) % SEG);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  const sideCount = (rows - 1) * SEG * 6;
  geometry.addGroup(0, sideCount, 0);
  geometry.addGroup(sideCount, SEG * 3, 1);
  geometry.computeVertexNormals();
  const normal = geometry.attributes.normal;
  const shared = new THREE.Vector3();
  for (let j = 0; j < rows; j++) {
    const first = j * cols, end = first + SEG;
    shared.set(normal.getX(first) + normal.getX(end), normal.getY(first) + normal.getY(end),
      normal.getZ(first) + normal.getZ(end)).normalize();
    normal.setXYZ(first, shared.x, shared.y, shared.z);
    normal.setXYZ(end, shared.x, shared.y, shared.z);
  }
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, [material, options.capMaterial]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function ring(batch, a, b, inner, outer, y, thickness, center = null) {
  const innerA = polar(a, inner, y, center), innerB = polar(b, inner, y, center);
  const outerA = polar(a, outer, y, center), outerB = polar(b, outer, y, center);
  const lowerInnerA = polar(a, inner, y - thickness, center), lowerInnerB = polar(b, inner, y - thickness, center);
  const lowerOuterA = polar(a, outer, y - thickness, center), lowerOuterB = polar(b, outer, y - thickness, center);
  const u = a * (inner + outer) * 0.22;
  const width = (b - a) * (inner + outer) * 0.22;
  batch.quad(innerA, outerA, outerB, innerB, width, outer - inner, u);
  batch.quad(lowerInnerA, lowerInnerB, lowerOuterB, lowerOuterA, width, outer - inner, u);
  batch.quad(lowerOuterA, lowerOuterB, outerB, outerA, width, thickness, u);
  if (inner > 0) batch.quad(lowerInnerB, lowerInnerA, innerA, innerB, width, thickness, u);
}

function shellPanel(batch, a, b, low, high, r0, r1, thickness) {
  const a0 = polar(a, r0, low), b0 = polar(b, r0, low);
  const a1 = polar(a, r1, high), b1 = polar(b, r1, high);
  const ai0 = polar(a, r0 - thickness, low), bi0 = polar(b, r0 - thickness, low);
  const ai1 = polar(a, r1 - thickness, high), bi1 = polar(b, r1 - thickness, high);
  const around = 7 / TAU;
  const u = a * around, v = low / SURFACE_TILE_METERS;
  const width = (b - a) * around, height = (high - low) / SURFACE_TILE_METERS;
  batch.quad(a0, b0, b1, a1, width, height, u, v);
  batch.quad(bi0, ai0, ai1, bi1, width, height, -u - width, v);
  batch.quad(a1, b1, bi1, ai1, width, thickness / SURFACE_TILE_METERS, u, v + height);
  batch.quad(ai0, bi0, b0, a0, width, thickness / SURFACE_TILE_METERS, u, v);

}

function uniqueAngles(extra,segments=48) {
  return [...new Set([...Array.from({ length: segments+1 }, (_, i) => i * TAU / segments), ...extra])].sort((a, b) => a - b);
}

function arcIn(a, center, width) {
  const distance = Math.abs(a - center);
  return Math.min(distance, TAU - distance) < width;
}

function makeLabels(THREE, parent) {
  return (heading, width, height, x, y, z, rotationY = 0) => {
    if (typeof document === 'undefined') return { text() {} };
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { text() {} };
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    parent.add(mesh);
    let previous = null;
    const text = (value = '') => {
      if (value === previous) return;
      previous = value;
      ctx.fillStyle = '#252822';
      ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#6b665a';
      ctx.lineWidth = 4;
      ctx.strokeRect(11, 11, 490, 106);
      ctx.fillStyle = '#e3daba';
    ctx.font = '600 39px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(value ? heading + ' · ' + value : heading, 256, 66, 471);
      texture.needsUpdate = true;
    };
    text();
    return { mesh, text };
  };
}

function towerTools(THREE, parent) {
  const boxes=new Map(),cylinders=new Map();
  const mesh = (geometry, material, x, y, z) => {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  };
  const box = (w, h, d, material, x, y, z) => {
    const mapped=Boolean(material.userData.surfaceFamily || material.map || material.bumpMap);
    const key=[w,h,d,mapped,mapped&&Boolean(material.userData.directionalGrain)].join('/');
    let geometry=boxes.get(key);
    if(!geometry){
      geometry=new THREE.BoxGeometry(w,h,d);
      if(mapped)scaleBoxTexture(geometry,w,h,d,material.userData.directionalGrain);
      boxes.set(key,geometry);
    }
    return mesh(geometry, material, x, y, z);
  };
  const cylinder = (a, b, h, material, x, y, z, sides = 16) => {
    const key=[a,b,h,sides].join('/');
    if(!cylinders.has(key))cylinders.set(key,new THREE.CylinderGeometry(a,b,h,sides));
    return mesh(cylinders.get(key), material, x, y, z);
  };
  const strut = (a, b, width, material) => {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const m = p.clone().lerp(q, 0.5);
    const beam = box(width, p.distanceTo(q), width, material, m.x, m.y, m.z);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
    return beam;
  };
  return { mesh, box, cylinder, strut, label: makeLabels(THREE, parent) };
}

export const towerWindowAngles=[[1.71,4.69],[2.53,4.42],[1.40,4.58]];

function buildShell(THREE, tower, tools, mat) {
  const lime = batch(THREE, mat.lime, tower);
  const relief = batch(THREE, mat.plinth, tower);
  const sills = batch(THREE, mat.trim, tower);
  const windows=towerWindowAngles;
  const gap = Math.asin(TOWER.barriers.door.width / 2 / (TOWER.radiusBase - TOWER.wallDepth / 2));
  for (let floor = 1; floor <= 3; floor++) {
    const y = towerFloorY(floor);
    const width = 0.105;
    const angles = uniqueAngles([gap, TAU - gap, ...windows[floor - 1].flatMap((angle) => [angle - width, angle + width])]);
    for (let i = 1; i < angles.length; i++) {
      const a = angles[i - 1], b = angles[i], mid = (a + b) / 2;
      const door = floor === 1 && arcIn(mid, 0, gap);
      const win = windows[floor - 1].some((angle) => arcIn(mid, angle, width));
      const intervals = door ? [[y + 2.49, y + TOWER.floorRise]] :
        win ? [[y, y + 1.25], [y + 2.72, y + TOWER.floorRise]] : [[y, y + TOWER.floorRise]];
      for (const [low, high] of intervals) {
        shellPanel(lime, a, b, low, high, towerWallRadius(low), towerWallRadius(high), TOWER.wallDepth);
      }
      if (floor === 1) shellPanel(relief, a, b, TOWER.plinthY, y - 0.02, TOWER.radiusBase + 0.19, TOWER.radiusBase + 0.12, 0.28);
      if (!door) shellPanel(sills, a, b, y + 0.01, y + 0.13, towerWallRadius(y) + 0.08, towerWallRadius(y) + 0.07, 0.21);
      if (win) {
        shellPanel(sills, a, b, y + 1.18, y + 1.27, towerWallRadius(y + 1.25) + 0.13, towerWallRadius(y + 1.25) + 0.13, 0.42);
        shellPanel(sills, a, b, y + 2.70, y + 2.76, towerWallRadius(y + 2.72) + 0.08, towerWallRadius(y + 2.72) + 0.08, 0.34);
      }
    }
    for (const [i, angle] of windows[floor - 1].entries()) {
      const r = towerWallRadius(y + 1.8) - 0.13;
      const [x,,z] = polar(angle, r, y);
      const panel = tools.box(0.59, 1.46, 0.055, mat.glass, x, y + 1.98, z);
      panel.rotation.y = angle;
      const [gx,,gz] = polar(angle, r - 0.11, y);
      const glow = tools.box(0.53, 1.38, 0.02, mat.windowGlow, gx, y + 1.98, gz);
      glow.rotation.y = angle;
      glow.castShadow = false;
      glow.receiveShadow = false;
      for (const yy of [y + 1.57, y + 2.16]) {
        const sash = tools.box(0.69, 0.046, 0.08, mat.dark, x, yy, z);
        sash.rotation.y = angle;
      }
      const mullion = tools.box(0.03, 1.39, 0.08, mat.dark, x, y + 1.98, z);
      mullion.rotation.y = angle;
      for(const side of [-1,1]){
        const jamb=tools.box(.068,1.46,.096,mat.wood,x+side*.315*Math.cos(angle),y+1.98,z-side*.315*Math.sin(angle));
        jamb.rotation.y=angle;
      }
      const [sx,,sz] = polar(angle + 0.15 + i * 0.06, r + 0.08, y);
      const stain = tools.box(0.035, 0.52 + i * 0.18, 0.013, mat.salt, sx, y + 0.93, sz);
      stain.rotation.set(0, angle, -0.10);
    }
  }
  const doorway = TOWER.barriers.door;
  for (const x of [-0.85, 0.85]) tools.box(0.24, 2.49, 0.52, mat.trim, x, doorway.y + 1.245, doorway.z - 0.01);
  tools.box(1.91, 0.21, 0.64, mat.trim, 0, doorway.y + 2.47, doorway.z - 0.015);
  tools.box(1.59, 0.15, 1.32, mat.trim, 0, doorway.y - 0.095, doorway.z + 0.04);
  const openedDoor = tools.box(1.44, 2.27, 0.10, mat.darkWood, 0.69, doorway.y + 1.135, 3.48);
  openedDoor.rotation.y = Math.PI / 2;
  for (const yy of [doorway.y + 0.49, doorway.y + 1.83]) {
    const strap = tools.box(1.24, 0.089, 0.12, mat.dark, 0.69, yy, 3.48);
    strap.rotation.y = openedDoor.rotation.y;
  }
  tools.label('МАЯК', 1.42, 0.29, 0, doorway.y + 2.70, doorway.z + 0.13);
  lime.finish().name = 'Известковые стены';
  relief.finish().name = 'Тёмный цоколь';
  sills.finish().name = 'Каменные откосы';
  for (const child of tower.children) {
    if (child.name === 'Известковые стены' || child.name === 'Тёмный цоколь' || child.name === 'Каменные откосы') {
      smoothRadialNormals(child);
    }
  }
}

function buildDecks(THREE, tower, tools, mat) {
  const solid = batch(THREE, mat.slab, tower, true), wood = batch(THREE, mat.deck, tower, true);
  const holeR = stairs.outer;
  const cut = stairs.landing;
  const angles = uniqueAngles([cut, TAU - cut],36);
  for (let floor = 1; floor <= 4; floor++) {
    const y = towerFloorY(floor);
    const deck = floor === 1 ? solid : wood;
    if (floor === 1) {
      for (let i = 1; i < angles.length; i++) ring(deck, angles[i - 1], angles[i], 0, TOWER.radiusBase - 0.13, y, 0.23);
      continue;
    }
    const edge = floor === 4 ? lantern.galleryRadius + 0.04 : towerWallRadius(y) - 0.105;
    for (let i = 1; i < angles.length; i++) {
      const a = angles[i - 1], b = angles[i];
      if (arcIn((a + b) / 2, 0, cut)) {
        ring(deck, a, b, stairs.inner, holeR, y, 0.22, stairs.center);
      }
      ring(deck, a, b, 0, stairs.inner, y, 0.22, stairs.center);
      // Intersect a ray from the offset stair column with the circular building.
      const limit = (angle) => {
        const { x, z } = stairs.center;
        const align = x * Math.sin(angle) + z * Math.cos(angle);
        return -align + Math.sqrt(edge * edge - x * x - z * z + align * align);
      };
      const p = polar(a, holeR, y, stairs.center), q = polar(b, holeR, y, stairs.center);
      const u = polar(a, limit(a), y, stairs.center), v = polar(b, limit(b), y, stairs.center);
      deck.quad(p, u, v, q, (b - a) * 2, 1.4, a);
      const [p0, q0, u0, v0] = [p, q, u, v].map(([x, h, z]) => [x, h - 0.22, z]);
      deck.quad(p0, q0, v0, u0, (b - a) * 2, 1.4, a);
      deck.quad(q0, p0, p, q, (b - a) * 2, 0.22, a);
      deck.quad(u0, v0, v, u, (b - a) * 2, 0.22, a);
    }
    for (const angle of [cut, TAU - cut]) {
      const a = polar(angle, stairs.inner, y, stairs.center);
      const b = polar(angle, holeR, y, stairs.center);
      deck.quad([a[0], y - 0.22, a[2]], [b[0], y - 0.22, b[2]], b, a, holeR - stairs.inner, 0.22);
    }
  }
  solid.finish().name = 'Каменный пол склада';
  wood.finish().name = 'Круглые перекрытия с лестничным проёмом';
  tools.cylinder(0.22, 0.27, top - TOWER.floorBase + 0.30, mat.dark,
    stairs.center.x, (top + TOWER.floorBase) / 2, stairs.center.z, 16);
  for (let floor = 1; floor <= 4; floor++) {
    const y = towerFloorY(floor);
    tools.cylinder(0.32, 0.39, 0.18, mat.dark, stairs.center.x, y + 0.09, stairs.center.z, 12);
  }
}


function addBar(THREE, iron, start, end, width, grainAlong = false, capped = true) {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const direction = b.clone().sub(a).normalize();
  const ref = Math.abs(direction.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = direction.clone().cross(ref).normalize().multiplyScalar(width / 2);
  const v = direction.clone().cross(u).normalize().multiplyScalar(width / 2);
  const corners = (at) => [
    at.clone().add(u).add(v).toArray(), at.clone().sub(u).add(v).toArray(),
    at.clone().sub(u).sub(v).toArray(), at.clone().add(u).sub(v).toArray(),
  ];
  const p = corners(a), q = corners(b);
  const tile = SURFACE_TILE_METERS;
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    if (grainAlong) iron.quad(q[i], p[i], p[next], q[next], a.distanceTo(b) / tile, width / tile);
    else iron.quad(p[i], p[next], q[next], q[i], width / tile, a.distanceTo(b) / tile);
  }
  if(capped){
    iron.quad(p[3], p[2], p[1], p[0]);
    iron.quad(q[0], q[1], q[2], q[3]);
  }
}

function buildStairs(THREE, tower, mat) {
  const steps = batch(THREE, mat.cast, tower);
  const worn = batch(THREE, mat.worn, tower);
  const rails = batch(THREE, mat.dark, tower);
  const handrail = batch(THREE, mat.wood, tower);
  const cut = stairs.landing;
  const span = TAU - cut * 2;
  for (let flight = 1; flight <= 3; flight++) {
    const y = towerFloorY(flight);
    for (let step = 0; step < stairs.steps; step++) {
      const p = step / stairs.steps;
      const q = (step + 1) / stairs.steps;
      const a = cut + p * span, b = cut + q * span;
      const tread = y + (p + q) * TOWER.floorRise / 2;
      ring(steps, a - 0.003, b + 0.003, stairs.inner, stairs.outer, tread, 0.145, stairs.center);
      const cap = (angle) => [
        polar(angle, stairs.inner, tread, stairs.center), polar(angle, stairs.outer, tread, stairs.center),
        polar(angle, stairs.outer, tread - 0.145, stairs.center), polar(angle, stairs.inner, tread - 0.145, stairs.center),
      ];
      steps.quad(...cap(a - 0.003).reverse(), stairs.outer - stairs.inner, 0.145);
      steps.quad(...cap(b + 0.003), stairs.outer - stairs.inner, 0.145);
      const ta=a+.008,tb=a+Math.min(.050,(b-a)/3),yy=tread+.004;
      worn.quad(polar(ta,stairs.inner+.15,yy,stairs.center),polar(ta,stairs.outer-.16,yy,stairs.center),
        polar(tb,stairs.outer-.16,yy,stairs.center),polar(tb,stairs.inner+.15,yy,stairs.center));
      for (const [r, width, anchorR] of [[stairs.inner + 0.026, 0.036, 0.30], [stairs.outer - 0.026, 0.047, 2.54]]) {
        const from = polar(a, r, y + p * TOWER.floorRise + 1.04, stairs.center);
        const to = polar(b, r, y + q * TOWER.floorRise + 1.04, stairs.center);
        addBar(THREE, handrail, from, to, 0.058, true, false);
        const middle = (a + b) / 2;
        const floor = polar(middle, r, tread, stairs.center);
        const railing = polar(middle, r, tread + 1.03, stairs.center);
        if(step%2===0)addBar(THREE, rails, floor, railing, width,false,false);
        addBar(THREE, rails, polar(a, r, y + p * TOWER.floorRise - 0.20, stairs.center),
          polar(b, r, y + q * TOWER.floorRise - 0.20, stairs.center), 0.089,false,false);
        if (step % 3 === 0) {
          const anchor = polar(middle, anchorR, tread - 0.16, stairs.center);
          addBar(THREE, rails, floor, anchor, 0.091);
        }
      }
    }
  }
  const barrier = TOWER.barriers.stair;
  const c = Math.cos(barrier.angle), s = Math.sin(barrier.angle);
  for (const side of [-1, 1]) {
    const x = barrier.x + side * c * barrier.width / 2;
    const z = barrier.z - side * s * barrier.width / 2;
    addBar(THREE, rails, [x, barrier.y, z], [x, barrier.y + 1.38, z], 0.073);
  }
  steps.finish().name = 'Чугунная винтовая лестница';
  worn.finish().name = 'Кромки ступеней';
  rails.finish().name = 'Прутья и кронштейны спирали';
  handrail.finish().name = 'Поручни спирали';
}

function buildLantern(THREE, tower, tools, mat) {
  const rail = batch(THREE, mat.dark, tower);
  const base = batch(THREE, mat.trim, tower);
  const glazing = batch(THREE, mat.gallery, tower);
  const gate = Math.asin(lantern.galleryGateX / lantern.radius);
  const half = Math.asin(lantern.gateHalfWidth / lantern.radius);
  const threshold = (angle) => ((angle % TAU) + TAU) % TAU;
  const lowGate = threshold(gate - half), highGate = threshold(gate + half);
  const angles = [...new Set([...Array.from({ length: 25 }, (_, i) => i * TAU / 24), lowGate, highGate])].sort((a, b) => a - b);
  const gap = (angle) => arcIn(angle, threshold(gate), half);
  const wallTop = lantern.eavesY - 0.12;
  for (let i = 1; i < angles.length; i++) {
    const a = angles[i - 1], b = angles[i];
    if (!gap((a + b) / 2)) {
      shellPanel(base, a, b, top, top + 0.92, lantern.radius, lantern.radius, 0.14);
      shellPanel(glazing, a, b, top + 0.92, wallTop, lantern.radius, lantern.radius, 0.02);
      for(const y of [top+2.28,top+3.46])addBar(THREE,rail,polar(a,lantern.radius-.026,y),polar(b,lantern.radius-.026,y),.027,false,false);
    }
    const rim = lantern.galleryRadius;
    const r0 = polar(a, rim, top + 1.09), r1 = polar(b, rim, top + 1.09);
    addBar(THREE, rail, r0, r1, 0.060,false,false);
    addBar(THREE, rail, polar(a, rim, top + 0.52), polar(b, rim, top + 0.52), 0.033,false,false);
    addBar(THREE, rail, polar(a, rim, top), r0, 0.054);
  }
  for (const angle of [...Array.from({ length: 12 }, (_, i) => (i + 0.5) * TAU / 12), lowGate, highGate]) {
    if (gap(angle) && angle !== lowGate && angle !== highGate) continue;
    addBar(THREE, rail, polar(angle, lantern.radius, top), polar(angle, lantern.radius, wallTop), 0.071);
  }
  tools.cylinder(3.51, 3.64, 0.18, mat.dark, 0, lantern.eavesY - 0.06, 0, 12).rotation.y = Math.PI / 12;
  const roof = tools.cylinder(0.32, 3.60, lantern.roofY - lantern.eavesY, mat.roof, 0,
    (lantern.eavesY + lantern.roofY) / 2, 0, 12);
  roof.rotation.y = Math.PI / 12;
  for (let i = 0; i < 12; i++) {
    const angle = (i + 0.5) * TAU / 12;
    addBar(THREE, rail, polar(angle, 3.47, lantern.eavesY + 0.06), [0, lantern.roofY, 0], 0.042);
  }
  const [rx, rz] = [0, 0];
  tools.cylinder(0.038, 0.06, 1.31, mat.dark, rx, lantern.roofY + 0.45, rz, 10);
  tools.mesh(new THREE.SphereGeometry(0.083, 12, 8), mat.brass, rx, lantern.roofY + 1.09, rz);
  tools.box(0.035, 0.62, 0.035, mat.dark, rx, lantern.roofY + 1.35, rz);
  tools.box(0.56, 0.035, 0.035, mat.brass, rx + 0.10, lantern.roofY + 1.60, rz);
  const vane = tools.mesh(new THREE.ConeGeometry(0.085, 0.26, 6), mat.brass, rx + 0.36, lantern.roofY + 1.60, rz);
  vane.rotation.z = -Math.PI / 2;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(THREE), color: '#ffd98a', transparent: true, opacity: 0.34,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  glow.raycast=()=>{};
  bindEffect(glow.material,'tower.lampSprite','light');
  glow.name = 'lampGlow';
  glow.position.set(0, TOWER.beamY, 0);
  glow.scale.setScalar(6.8);
  tower.add(glow);
  rail.finish().name = 'Ограждение открытой галереи';
  base.finish().name = 'Парапет фонарной';
  glazing.finish().name = 'Панорамное остекление';
  roof.name = 'Колпак фонарной';
}

function buildWorkstations(THREE, tower, tools, mat, renderer) {
  const oil = stations.oil, boards = stations.boards, bench = stations.workbench;
  const winch = stations.winch, lamp = stations.lamp, console = stations.console;
  const stocks = { oil: [], boards: [], wicks: [] };
  const labels = {};
  const pickup = (floor, action, meshes) => {
    for (const mesh of meshes) mesh.userData.pickupAction = action;
    return { floor, action, mesh: meshes[0], meshes };
  };
  const oilRack = tools.box(1.10, 0.77, 1.28, mat.darkWood, oil.x, oil.y + 0.385, oil.z);
  const oilTop = tools.box(1.13, 0.11, 1.33, mat.wood, oil.x, oil.y + 0.81, oil.z);
  const oilParts = [oilRack, oilTop];
  for (const mesh of oilParts) {
    mesh.userData.towerKitModule = 'storage';
    mesh.userData.nativeBench = 'oil-bench';
  }
  const canProfile=[[0,0],[.165,0],[.183,.045],[.177,.31],[.15,.347],[.07,.364],[.051,.39],[0,.39]];
  const canBody=new THREE.LatheGeometry(canProfile.map(([r,h])=>new THREE.Vector2(r,h)),14);
  const canHandle=new THREE.TorusGeometry(.069,.014,4,12,Math.PI);
  for (let i = 0; i < 6; i++) {
    const x = oil.x + (i % 2 - 0.5) * 0.46;
    const z = oil.z + (Math.floor(i / 2) - 1) * 0.40;
    const y = oil.y + .865;
    const can = tools.mesh(canBody,mat.oil,x,y,z);
    const cap = tools.cylinder(.046, .05, .045, mat.brass, x, y+.415, z, 14);
    const handle = tools.mesh(canHandle,mat.dark,x+.064,y+.364,z);
    handle.rotation.y = .28;
    stocks.oil.push([can, cap, handle]);
    oilParts.push(can, cap, handle);
  }
  labels.oil = tools.label('МАСЛО', 0.99, 0.24, oil.x, oil.y + 0.66, oil.z + 0.648);
  if (labels.oil.mesh) oilParts.push(labels.oil.mesh);

  const boardCrate = tools.box(0.92, 0.45, 0.72, mat.darkWood, boards.x, boards.y + 0.225, boards.z);
  for (let i = 0; i < 9; i++) {
    const item = tools.box(0.84, 0.064, 0.125, mat.wood, boards.x, boards.y + 0.49 + Math.floor(i / 4) * 0.068,
      boards.z + (i % 4 - 1.5) * 0.143);
    stocks.boards.push([item]);
  }
  // The removable stock and its crate have independent lifetimes.
  tools.box(.96,.042,.76,mat.wood,boards.x,boards.y+.433,boards.z);
  for (const sign of [-1,1]) {
    tools.box(.042,.405,.73,mat.darkWood,boards.x+sign*.456,boards.y+.21,boards.z);
    tools.box(.924,.405,.035,mat.wood,boards.x,boards.y+.21,boards.z+sign*.361);
  }
  tools.cylinder(.025,.025,.13,mat.dark,boards.x-.51,boards.y+.37,boards.z,8).rotation.z=Math.PI/2;
  for(let turn=0;turn<3;turn++){
    const coil=tools.mesh(new THREE.TorusGeometry(.098+turn*.012,.013,5,16),mat.rope,
      boards.x-.502-turn*.012,boards.y+.234,boards.z);
    coil.rotation.y=Math.PI/2;coil.scale.y=1.36;
  }
  labels.boards = tools.label('ДОСКИ', 0.82, 0.19, boards.x, boards.y + 0.28, boards.z + 0.368);
  boardCrate.name = 'Ящик сортировки досок';
  boardCrate.userData.towerKitModule = 'storage';

  const workbench = tools.box(1.10, 0.88, 1.37, mat.wood, bench.x, bench.y + 0.44, bench.z);
  workbench.userData.nativeBench = 'wick-bench';
  const wickBox = tools.box(0.42, 0.16, 0.62, mat.olive, bench.x + 0.20, bench.y + 0.96, bench.z + 0.22);
  const wickParts = [workbench, wickBox];
  for (const mesh of wickParts) mesh.userData.towerKitModule = 'furniture';
  for (let i = 0; i < 9; i++) {
    const wickX = bench.x + 0.18 + (i % 3 - 1) * 0.078;
    const wickZ = bench.z + 0.22 + (Math.floor(i / 3) - 1) * 0.126;
    const roll = tools.cylinder(0.030, 0.030, 0.13, mat.fabric, wickX, bench.y + 1.062, wickZ, 6);
    roll.rotation.x = Math.PI / 2;
    stocks.wicks.push([roll]);
    wickParts.push(roll);
  }
  const vise = tools.box(0.22, 0.17, 0.21, mat.dark, bench.x + 0.30, bench.y + 0.96, bench.z - 0.47);
  const draw = tools.box(0.40, 0.022, 0.38, mat.fabric, bench.x - 0.25, bench.y + 0.901, bench.z - 0.27);
  draw.rotation.y = 0.15;
  vise.name = 'Струбцина';
  labels.wicks = tools.label('ФИТИЛИ', 0.87, 0.21, bench.x, bench.y + 0.69, bench.z + 0.69);
  if (labels.wicks.mesh) wickParts.push(labels.wicks.mesh);
  renderer.pickupStations = [pickup(1, 'takeCanister', oilParts), pickup(2, 'takeWick', wickParts)];

  renderer.winchBody = tools.cylinder(0.54, 0.56, 1.14, mat.dark, winch.x, winch.y + 0.57, winch.z, 18);
  const winchRim = tools.cylinder(0.60, 0.58, 0.13, mat.cast, winch.x, winch.y + 1.12, winch.z, 18);
  renderer.winchCrank = new THREE.Group();
  renderer.winchCrank.position.y = 0.65;
  const crank = towerTools(THREE, renderer.winchCrank);
  crank.box(0.69, 0.082, 0.12, mat.cast, 0.19, 0, 0);
  crank.cylinder(0.078, 0.078, 0.29, mat.darkWood, 0.54, 0.143, 0, 10);
  crank.cylinder(0.139, 0.148, 0.071, mat.brass, 0, -0.01, 0, 12);
  renderer.winchBody.add(renderer.winchCrank);
  renderer.winchInteractives = [renderer.winchBody, winchRim, ...renderer.winchCrank.children];
  const gear = tools.mesh(new THREE.TorusGeometry(.32,.048,4,16), mat.cast, winch.x, winch.y+.61, winch.z+.565);
  for (let tooth = 0; tooth < 12; tooth++) {
    const a = tooth * TAU / 12;
    const toothMesh = tools.box(0.096, 0.12, 0.08, mat.brass,
      winch.x + Math.sin(a) * 0.359, winch.y + 0.61 + Math.cos(a) * 0.359, winch.z + 0.587);
    toothMesh.rotation.z = -a;
    renderer.winchInteractives.push(toothMesh);
  }
  renderer.winchInteractives.push(gear);
  const shaftY=winch.y+.61;
  // The wheel sits proud of the bearing. Its exposed brass lip catches the
  // work light while the recessed casting and the spaces between spokes stay dark.
  const lip=tools.mesh(new THREE.TorusGeometry(.323,.017,3,16),mat.brass,winch.x,shaftY,winch.z+.609);
  for(let i=0;i<4;i++){
    const a=Math.PI*(.17+i*.5);
    const spoke=tools.cylinder(.031,.061,.251,mat.brass,
      winch.x+Math.sin(a)*.198,shaftY+Math.cos(a)*.198,winch.z+.598,5);
    spoke.scale.z=.64;
    spoke.rotation.z=-a;
    renderer.winchInteractives.push(spoke);
  }
  const bearing=tools.cylinder(.104,.140,.109,mat.cast,winch.x,shaftY,winch.z+.600,10);
  const nut=tools.cylinder(.058,.068,.054,mat.brass,winch.x,shaftY,winch.z+.669,6);
  bearing.rotation.x=nut.rotation.x=Math.PI/2;
  renderer.winchInteractives.push(lip,bearing,nut);
  for(const sign of [-1,1]){
    const footX=winch.x+sign*.395;
    const foot=tools.box(.205,.074,.55,mat.cast,footX,winch.y+.040,winch.z+.211);
    const bolt=tools.cylinder(.045,.054,.041,mat.brass,footX,winch.y+.093,winch.z+.418,6);
    renderer.winchInteractives.push(foot,bolt);
  }
  tools.cylinder(0.043, 0.043, 3.29, mat.rope, winch.x - 0.19, winch.y + 1.62, winch.z - 0.21, 8);
  for (const x of [winch.x - 0.44, winch.x - 0.21, winch.x + 0.025]) {
    tools.box(0.032, 2.23, 0.040, mat.cast, x, winch.y + 1.62, winch.z - 0.295);
  }
  const weight = tools.box(0.37, 0.31, 0.25, mat.olive, winch.x - 0.20, winch.y + 2.18, winch.z - 0.30);
  tools.box(0.81, 0.24, 0.26, mat.dark, winch.x, winch.y + 1.86, winch.z - 0.16);
  labels.wind = tools.label('ЗАВОД', 0.79, 0.22, winch.x, winch.y + 1.86, winch.z - 0.025);

  tools.cylinder(0.40, 0.49, 1.00, mat.dark, lamp.x, lamp.y + 0.50, lamp.z, 18);
  const dish = tools.cylinder(0.565, 0.52, 0.16, mat.copper, lamp.x, lamp.y + 1.05, lamp.z, 24);
  const pedestal = tools.cylinder(0.24, 0.34, 0.89, mat.brass, lamp.x, lamp.y + 1.49, lamp.z, 20);
  const filler = tools.cylinder(0.100, 0.125, 0.20, mat.copper, lamp.x, lamp.y + 1.21, lamp.z + 0.43, 12);
  const wick = tools.cylinder(0.17, 0.22, 0.20, mat.dark, lamp.x, lamp.y + 1.92, lamp.z, 16);
  renderer.lampMat = new THREE.MeshStandardMaterial({ color: '#ffd98a', emissive: '#ffd98a', emissiveIntensity: 2, roughness: 0.29 });
  bindSurface(renderer.lampMat,'porcelain','tower.lampEmitter');
  const flame = tools.cylinder(0.20, 0.24, 0.42, renderer.lampMat, lamp.x, TOWER.beamY, lamp.z, 20);
  const shape = [[0.32, -0.48], [0.42, -0.42], [0.44, -0.39], [0.50, -0.29], [0.47, -0.26],
    [0.55, -0.15], [0.51, -0.12], [0.57, -0.055], [0.57, 0.055], [0.51, 0.12], [0.55, 0.15], [0.47, 0.26],
    [0.50, 0.29], [0.44, 0.39], [0.42, 0.42], [0.32, 0.48]];
  renderer.lampGlass = tools.mesh(new THREE.LatheGeometry(shape.map(([x, y]) => new THREE.Vector2(x, y)), 24),
    mat.lens, lamp.x, TOWER.beamY, lamp.z);
  renderer.lampGlass.name = 'Линза Френеля';
  renderer.lampGlass.userData.towerKitModule = 'optical-glass';
  tools.cylinder(0.41, 0.40, 0.11, mat.copper, lamp.x, TOWER.beamY + 0.51, lamp.z, 20);
  for (const sign of [-1,1]) {
    const collar=tools.cylinder(.43,.43,.042,mat.brass,lamp.x,TOWER.beamY+sign*.435,lamp.z,24);
    collar.userData.towerKitModule='optics';
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3 + 0.25) * TAU;
    tools.cylinder(0.023, 0.025, 1.01, mat.copper, lamp.x + Math.sin(a) * 0.43,
      TOWER.beamY, lamp.z + Math.cos(a) * 0.43, 8);
  }
  renderer.lampServiceMeshes = [dish, pedestal, filler, wick, renderer.lampGlass, flame];
  for (const mesh of [dish, pedestal, filler, wick]) mesh.userData.towerKitModule = 'optics';
  tools.label('ГОРЕЛКА · МАСЛО', 0.83, 0.18, lamp.x, lamp.y + 0.83, lamp.z + 0.44);

  tools.box(1.10, 0.90, 0.76, mat.olive, console.x, console.y + 0.45, console.z);
  tools.box(1.14, 0.12, 0.84, mat.darkWood, console.x, console.y + 0.96, console.z);
  const face = tools.box(1.08, 0.68, 0.22, mat.dark, console.x, console.y + 1.57, console.z + 0.14);
  // The same face displays a render target. Preserve its full 0..1 video UV.
  renderer.consoleTarget = tools.mesh(new THREE.BoxGeometry(0.96, 0.54, 0.032), bindSurface(new THREE.MeshStandardMaterial({ color: '#5d7164', emissive: '#16231e', emissiveIntensity: .24 }),'glass','tower.consoleIdle'),
    console.x, console.y + 1.57, console.z + 0.264);
  renderer.consoleTarget.name = 'Пульт фонаря';
  tools.box(0.75, 0.08, 0.14, mat.cast, console.x + 0.04, console.y + 1.06, console.z + 0.28);
  tools.label('ПУЛЬТ ФОНАРЯ', 1.06, 0.17, console.x, console.y + 0.75, console.z + 0.391);
  renderer.consoleBlockers = [face, renderer.lampGlass];
  renderer.towerStock = { stocks, labels, weight, weightBase: winch.y + 1.44 };
}


function buildApproach(THREE, outside, tools, mat, renderer) {
  const cliffProfile = [
    { r: 8.62, y: -1.30 },
    { r: 8.44, y: -0.48 },
    { r: 8.20, y: 0.44 },
    { r: 7.88, y: 1.34 },
    { r: 7.44, y: 2.24 },
    { r: 6.84, y: 3.14 },
    { r: 6.14, y: 3.99 },
    { r: 5.46, y: 4.80 },
    { r: 5.04, y: 5.44 },
    { r: 4.76, y: 5.92 },
    { r: 4.54, y: 6.04 },
  ];
  const cliff = rockBody(THREE, mat.cliff, outside, {
    segments: 96, profile: cliffProfile, roughness: 1, uRepeat: 8, vScale: 0.25,
    capMaterial: mat.sod,
  });
  cliff.name = 'Прибойный утёс';

  const rockMatrices = [], rock = new THREE.Object3D();
  // Preserve each outcrop's silhouette and material in one instanced batch.
  for (let i = 0; i < 22; i++) {
    const a = (i + 0.34) * TAU / 22;
    if (a < 0.34 || a > 5.44) continue;
    const h = 0.9 + (i % 5) * 0.9;
    const r = 8.4 - h * 0.58 + Math.sin(i * 2.87) * 0.32;
    const [x,,z] = polar(a, r, 0);
    const radius = 0.62 + (i % 3) * 0.22;
    rock.position.set(x, h * 0.5, z);
    rock.scale.set(1.34 * radius, (0.62 + (i % 4) * 0.20) * radius, 1.02 * radius);
    rock.rotation.set(a * 0.3, a + i, a * 0.19);
    rock.updateMatrix();
    rockMatrices.push(rock.matrix.clone());
  }
  for (let i = 0; i < 27; i++) {
    const a = (i + 0.34) * TAU / 27;
    if (a < 0.40 || a > 5.40) continue;
    const r = 7.06 + Math.sin(i * 2.87) * 0.45;
    const [x,,z] = polar(a, r, 0);
    rock.position.set(x, 0.63, z);
    rock.scale.set(1.16 * 1.06, (0.58 + (i % 4) * 0.16) * 1.06, 0.85 * 1.06);
    rock.rotation.set(a * 0.3, a + i, a * 0.19);
    rock.updateMatrix();
    rockMatrices.push(rock.matrix.clone());
  }
  const outcrops = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat.shore, rockMatrices.length);
  outcrops.name = 'Каменные обломки у подошвы утёса';
  rockMatrices.forEach((matrix, index) => outcrops.setMatrixAt(index, matrix));
  outcrops.castShadow = outcrops.receiveShadow = true;
  outcrops.computeBoundingSphere();
  outside.add(outcrops);

  const path = TOWER.homeApproach;
  const walk = batch(THREE, mat.trim, outside, true);
  const walls = batch(THREE, mat.path, outside);
  const parapet = batch(THREE, mat.trim, outside, true);
  const plank = batch(THREE, mat.pierDeck, outside, true);
  const pierBands=batch(THREE,mat.cast,outside);
  const fascia = batch(THREE, mat.darkWood, outside);
  // Each cross section is shared by the treads, retaining walls and coping.
  // Round the two offset rails together so an inside corner cannot overlap the next flight.
  const stations = [...path, {x: 0, y: TOWER.floorBase, z: 3.93, halfWidth: .80}];
  const frames = stations.map((p, i) => {
    const normal = (a,b) => {
      const len = Math.hypot(b.x-a.x,b.z-a.z);
      return [(b.z-a.z)/len, (a.x-b.x)/len];
    };
    const incoming = normal(stations[Math.max(0,i-1)], i ? p : stations[1]);
    const outgoing = i === stations.length-1 ? incoming : normal(p,stations[i+1]);
    const dot = incoming[0]*outgoing[0]+incoming[1]*outgoing[1];
    const nx = (incoming[0]+outgoing[0])/(1+dot);
    const nz = (incoming[1]+outgoing[1])/(1+dot);
    return {x:p.x,z:p.z,y:p.y, wx:nx*p.halfWidth,wz:nz*p.halfWidth};
  });
  const lerp = (a,b,t) => Object.fromEntries(Object.keys(a).map(k=>[k,a[k]+(b[k]-a[k])*t]));
  const route = [frames[0]];
  for(let i=1;i<frames.length-1;i++){
    const a=frames[i-1], b=frames[i], c=frames[i+1];
    const turn=(b.x-a.x)*(c.z-b.z)-(b.z-a.z)*(c.x-b.x);
    if(Math.abs(turn)<.005){route.push(b);continue;}
    const cut = Math.min(.95, .34*Math.hypot(a.x-b.x,a.z-b.z), .34*Math.hypot(c.x-b.x,c.z-b.z));
    const lo=lerp(b,a,cut/Math.hypot(a.x-b.x,a.z-b.z));
    const hi=lerp(b,c,cut/Math.hypot(c.x-b.x,c.z-b.z));
    route.push(lo);
    for(let n=1;n<=8;n++){
      const t=n/8;
      route.push(lerp(lerp(lo,b,t),lerp(b,hi,t),t));
    }
  }
  route.push(frames.at(-1));
  const edge=(f,side,y)=>[f.x+side*f.wx,y,f.z+side*f.wz];
  const tile=SURFACE_TILE_METERS, bottom=cliffProfile[0].y;
  const length=(a,b)=>Math.hypot(b[0]-a[0],b[2]-a[2]);
  let leftU=0,rightU=0,lastTop=route[0].y;
  const porchY = TOWER.homeHut.y;
  // End each flight at its surveyed landing height with uniform risers within that flight.
  const levels = [route[0].y];
  for (const end of [porchY,TOWER.floorBase]) {
    const start=levels.at(-1), count=Math.ceil((end-start)/.16);
    for(let n=1;n<=count;n++)levels.push(n===count?end:start+(end-start)*n/count);
  }
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i];
    // Split at fixed height intervals, including fillet samples on the same tread.
    const cuts=[0,1];
    for(let n=1;n<levels.length;n++){
      const h=(levels[n-1]+levels[n])/2;
      if(h>a.y+1e-6 && h<b.y-1e-6)cuts.push((h-a.y)/(b.y-a.y));
    }
    cuts.sort((p,q)=>p-q);
    for(let j=1;j<cuts.length;j++){
      const p=lerp(a,b,cuts[j-1]), q=lerp(a,b,cuts[j]);
      const midHeight=(p.y+q.y)*.5;
      const level=levels.reduce((closest,h)=>Math.abs(h-midHeight)<Math.abs(closest-midHeight)?h:closest);
      const top=Math.min(TOWER.floorBase-.014,level);
      const pier=top<=route[0].y+.001;
      const base=pier?route[0].y-.19:bottom;
      const l=edge(p,1,top),r=edge(p,-1,top),ll=edge(q,1,top),rr=edge(q,-1,top);
      const at=(v,y)=>[v[0],y,v[2]];
      const deck=pier?plank:walk, side=pier?fascia:walls;
      deck.quad(l,r,rr,ll,length(l,r)/tile,length(l,ll)/tile,0,leftU);
      if(top-lastTop>.001)walk.quad(at(l,lastTop),at(r,lastTop),r,l,length(l,r)/tile,(top-lastTop)/tile,0,lastTop/tile);
      side.quad(at(ll,base),at(l,base),l,ll,length(l,ll)/tile,(top-base)/tile,-leftU-length(l,ll)/tile,base/tile);
      side.quad(at(r,base),at(rr,base),rr,r,length(r,rr)/tile,(top-base)/tile,rightU,base/tile);
      // A low continuous stone coping stops before the flat top landing.
      if(!pier){
        const height=f=>.29*Math.min(1,Math.abs(f.y-porchY)/.19,Math.max(0,(TOWER.floorBase-f.y)/.35),Math.max(0,(f.y-route[0].y)/.28));
        const external=1;
        const outerP=edge(p,external,p.y),outerQ=edge(q,external,q.y);
        const innerP=edge(p,external*.77,p.y),innerQ=edge(q,external*.77,q.y);
        const hp=height(p), hq=height(q);
        if(hp+hq>1e-6){
          const upP=at(outerP,p.y+hp),upQ=at(outerQ,q.y+hq);
          const inP=at(innerP,p.y+hp),inQ=at(innerQ,q.y+hq);
          const face=(verts,w,h,u=0,v=0)=>parapet.quad(...(external>0?verts:verts.reverse()),w,h,u,v);
          face([upP,inP,inQ,upQ],length(upP,inP)/tile,length(upP,upQ)/tile,0,leftU);
          face([outerQ,outerP,upP,upQ],length(outerP,outerQ)/tile,(hp+hq)/2/tile,-leftU-length(outerP,outerQ)/tile,p.y/tile);
          face([innerP,innerQ,inQ,inP],length(innerP,innerQ)/tile,(hp+hq)/2/tile,leftU,p.y/tile);
        }
      }
      leftU+=length(l,ll)/tile;rightU+=length(r,rr)/tile;lastTop=top;
    }
  }
  for(const z of [11.05,12.58,14.18])for(const x of [-.90,1.10]){
    tools.cylinder(.087,.105,2.0,mat.darkWood,x,.44,z,8);
    for(let i=0;i<8;i++){
      const a=i*TAU/8,b=a+TAU/8;
      const at=(t,h)=>[x+.096*Math.sin(t),h,z+.096*Math.cos(t)];
      pierBands.quad(at(a,1.323),at(b,1.323),at(b,1.397),at(a,1.397),.18,.18,i*.18);
    }
  }
  for(let i=0;i<4;i++){
    const a=TAU*(i+.35)/4,x=1.10+.083*Math.cos(a),z=14.18+.083*Math.sin(a);
    addBar(THREE,pierBands,[x,1.57,z],[x,1.80,z],.009,false,false);
  }
  pierBands.finish().name='Обручи свай';
  walk.finish().name = 'Каменная тропа к маяку';
  walls.finish().name = 'Подпорная стена тропы';
  parapet.finish().name = 'Парапет тропы';
  const pierTop=plank.finish();
  pierTop.name='Дощатый настил у воды';
  const pierUV=pierTop.geometry.attributes.uv;
  // Seven planks in a 1.53 m repeat. Share the phase across the cargo landing.
  for(let i=0;i<pierUV.count;i++)pierUV.setXY(i,pierUV.getX(i)*1.32,pierUV.getY(i)*2.22);
  fascia.finish().name = 'Торцы причала';
  for (const [segment,t] of [[1,.32],[2,.36],[path.length-3,.34]]) {
    const base=lerp(frames[segment],frames[segment+1],t);
    const x=base.x+base.wx*.88, z=base.z+base.wz*.88;
    const low=base.y-.28, y=base.y+.98;
    tools.cylinder(.049,.073,y-.18-low,mat.dark,x,(low+y-.18)*.5,z,10);
    tools.box(0.21, 0.39, 0.22, mat.dark, x, y, z);
    tools.box(0.118, 0.17, 0.24, mat.light, x, y + 0.018, z);
  }
  tools.label('МАЯК ←', 0.77, 0.22, -0.68, 1.66, 10.98);
  // An oil lantern on the existing outer pile gives the boat a warm
  // reference independent of the electric lights on the shop circuit.
  const pilot=new THREE.PointLight('#ffbb73',3.65,5.9,1.82);
  pilot.position.set(1.10,1.84,14.18);
  renderer.wallLights.push(pilot);outside.add(pilot);
  tools.cylinder(.063,.086,.16,mat.brass,1.10,1.505,14.18,8);
  tools.cylinder(.074,.074,.20,mat.light,1.10,1.685,14.18,8);
  tools.cylinder(.038,.106,.08,mat.cast,1.10,1.825,14.18,8);
  const pier = TOWER.home.post;
  tools.cylinder(0.14, 0.15, 1.62, mat.darkWood, pier.x, 0.82, pier.z, 8);
  for (const y of [1.18, 1.35]) {
    const rope = tools.mesh(new THREE.TorusGeometry(0.145, 0.021, 6, 12), mat.rope, pier.x, y, pier.z);
    rope.rotation.x = Math.PI / 2;
  }

  const shedX = -2.23, shedZ = 12.42;
  const deckStart = TOWER.homeApproach[0];
  const joinX = deckStart.x - deckStart.halfWidth;
  const shedLeft = -3.105;
  const shedDeck = tools.box(joinX - shedLeft, 0.26, 2.44, mat.pierDeck, (shedLeft + joinX) / 2, 0.77, shedZ);
  shedDeck.name = 'Настил приёмки груза';
  const { position, uv } = shedDeck.geometry.attributes;
  // BoxGeometry's top uses the same world-based grain direction as the main pier.
  for (let i = 8; i < 12; i++) {
    const x = position.getX(i) + shedDeck.position.x;
    const z = position.getZ(i) + shedZ;
    uv.setXY(i, x * 1.32 / SURFACE_TILE_METERS, z * 2.22 / SURFACE_TILE_METERS);
  }
  for (const x of [-2.94, -1.48]) {
    for (const z of [11.66, 13.18]) {
      tools.box(0.12, 1.92, 0.12, mat.darkWood, x, 1.86, z);
      tools.cylinder(0.12, 0.14, 1.04, mat.darkWood, x, 0.38, z, 6);
    }
  }
  tools.box(0.12, 1.38, 1.59, mat.darkWood, -2.94, 1.59, shedZ);
  tools.box(1.56, 1.35, 0.12, mat.wood, shedX, 1.59, 11.66);
  const cap = tools.box(1.84, 0.17, 1.88, mat.dark, shedX, 2.86, shedZ);
  cap.rotation.z = -0.14;
  tools.box(0.61, 0.50, 0.49, mat.wood, -2.51, 1.15, 12.64);
  tools.box(0.53, 0.48, 0.45, mat.oil, -2.56, 1.14, 12.06);
  tools.label('ПРИЁМ ГРУЗА', 1.38, 0.26, shedX, 2.42, 13.20);

  const { x: hutX, y: hutY, z: hutZ } = TOWER.homeHut;
  const footing=-1.52;
  tools.box(2.37,hutY-footing,2.38,mat.plinth,hutX,(hutY+footing)/2,hutZ);
  tools.box(2.72,hutY-.12-footing,1.34,mat.path,-7.3,(hutY-.12+footing)/2,6.92);
  const porch = tools.box(2.72,.12,1.34,mat.trim,-7.3,hutY-.063,6.92);
  const pv=porch.geometry.attributes.position, puv=porch.geometry.attributes.uv;
  for(let i=8;i<12;i++){
    puv.setXY(i,(pv.getX(i)+porch.position.x)/tile,(pv.getZ(i)+porch.position.z)/tile);
  }
  tools.box(2.28, 0.14, 2.28, mat.wood, hutX, hutY - 0.07, hutZ);
  for (const [cx,cz,w,d] of TOWER.homeHut.walls) {
    tools.box(w,1.95,d,mat.wood,hutX+cx,hutY+.975,hutZ+cz);
  }
  tools.box(1.04, 0.29, 0.14, mat.darkWood, hutX, hutY + 1.805, hutZ + 1.075);
  const hutRoof = tools.cylinder(0.15, 1.85, 0.87, mat.dark, hutX, hutY + 2.31, hutZ, 4);
  hutRoof.rotation.y = Math.PI / 4;
  const hutDoor = tools.box(0.89, 1.57, 0.075, mat.darkWood, hutX + 0.55, hutY + 0.785, hutZ + 1.42);
  hutDoor.rotation.y = Math.PI * 0.45;
  tools.box(0.42, 0.57, 0.11, mat.glass, hutX - 0.77, hutY + 1.23, hutZ + 1.155);
  tools.label('ДОМ СМОТРИТЕЛЯ', 1.68, 0.25, hutX, hutY + 1.71, hutZ + 1.19);
  const coil = tools.mesh(new THREE.TorusGeometry(0.17, 0.024, 8, 32), mat.rope, hutX - 0.76, hutY + 0.025, hutZ + 1.54);
  coil.rotation.x = Math.PI / 2;
}

function addWorkLights(THREE, tools, tower, mat, renderer) {
  renderer.wallLights = [];
  const lit = [
    [-1.6, towerFloorY(1) + 2.28, 2.66], [-1.48, towerFloorY(2) + 2.28, 2.52],
    [-1.48, towerFloorY(3) + 2.28, 2.40], [-1.73, top + 2.52, 2.48],
    [-1.05, towerFloorY(1) + 1.83, 4.56],
    [1.06, towerFloorY(1) + 2.02, 4.68, true],
  ];
  for (const [x, y, z, entrance] of lit) {
    const first = tower.children.length;
    const radius = Math.hypot(x,z);
    // The shell tapers. Place the backplate using the wall radius at
    // bracket height, with clearance for the faceted interior and stonework.
    const mountY = y+.32, exterior = radius>towerWallRadius(mountY);
    const wall = towerWallRadius(mountY) + (exterior ? .034 : -TOWER.wallDepth-.026);
    const mount = [x*wall/radius,mountY,z*wall/radius];
    const plate = tools.box(.17,.25,.085,mat.cast,...mount);
    plate.rotation.y = Math.atan2(x,z);
    tools.strut(mount,[x,mountY,z],.05,mat.dark);
    tools.cylinder(.025,.025,.17,mat.brass,x,y+.24,z,8);
    // A brass rain cap, frosted chimney and wire cage share the existing
    // floor batches and the same pooled point light.
    tools.cylinder(.061,.128,.077,mat.cast,x,y+.139,z,12);
    tools.cylinder(.075,.075,.221,mat.light,x,y-.009,z,12);
    tools.cylinder(.093,.081,.052,mat.brass,x,y-.144,z,12);
    for(let i=0;i<4;i++) {
      const angle=i*TAU/4+.37;
      tools.cylinder(.008,.008,.232,mat.dark,x+.083*Math.sin(angle),y-.009,z+.083*Math.cos(angle),5);
    }
    for (const mesh of tower.children.slice(first)) {
      mesh.userData.towerKitModule = exterior ? 'masonry' : 'furniture';
    }
    if (entrance) {
      // The entrance light also guides the approach in daylight fog.
      renderer.doorLight = new THREE.PointLight('#ffbe7a', 5.1, 9.0, 1.8);
      renderer.doorLight.position.set(x, y-.16, z+.34);
      tower.add(renderer.doorLight);
    } else {
      const light = new THREE.PointLight('#ffc88f', 4.1, 6.4, 1.90);
      light.position.set(x + 0.19, y - 0.07, z - 0.25);
      renderer.wallLights.push(light);
      tower.add(light);
    }
  }

  // These fittings use the same material batches and pooled light slots as the
  // existing wall lights. Position the emitter under its metal reflector.
  const taskLamps=[
    {station:TOWER.stations.oil, dx:-.18, dz:-.32, height:2.55, shade:mat.cast, tint:'#ffbc75', power:4.2},
    {station:TOWER.stations.workbench, dx:-.24, dz:-.40, height:1.75, shade:mat.olive, tint:'#ffd59b', power:5.7},
    {station:TOWER.stations.winch, dx:-.44, dz:-.33, height:2.38, shade:mat.brass, tint:'#f5b87b', power:4.7},
    {station:TOWER.stations.console, dx:-.50, dz:.08, height:1.48, shade:mat.dark, tint:'#b8dfd2', power:2.6},
  ];
  for(const [index,lamp] of taskLamps.entries()){
    const {station,dx,dz,height,shade,tint,power}=lamp;
    const x=station.x+dx,y=station.y+height,z=station.z+dz;
    if(index===1 || index===3){
      tools.cylinder(.14,.16,.042,mat.cast,x-.09,station.y+.97,z-.13,12);
      tools.strut([x-.09,station.y+.99,z-.13],[x-.15,y+.055,z-.10],.024,mat.brass);
      tools.strut([x-.15,y+.055,z-.10],[x,y+.035,z],.024,mat.brass);
    }else{
      tools.strut([x,station.y+3.06,z],[x,y+.07,z],.016,mat.dark);
    }
    tools.cylinder(.09,.215,.105,shade,x,y,z,14);
    tools.cylinder(.178,.151,.025,mat.light,x,y-.061,z,14);
    const source=new THREE.PointLight(tint,power,3.8,2);
    source.position.set(x,y-.16,z);
    source.userData.workFloor=station.floor;
    source.userData.workY=station.y;
    source.userData.nightIntensity=power;
    renderer.wallLights.push(source);
    tower.add(source);
  }
}

import { bindSurface, bindEffect } from './surface-library.js';
import { palette } from './stylized-surfaces.js';
const towerFinishes = {
  "stone": "masonry",
  "trim": "ledge",
  "wood": "oak",
  "deck": "deck",
  "metal": "iron",
  "lime": "plaster",
  "plinth": "masonry",
  "path": "flags",
  "slab": "flags",
  "pierDeck": "deck",
  "cast": "iron",
  "worn": "enamel",
  "dark": "iron",
  "darkWood": "oak",
  "oil": "enamel",
  "brass": "bronze",
  "copper": "bronze",
  "olive": "enamel",
  "rope": "rope",
  "fabric": "cloth",
  "salt": "scree",
  "sod": "scree",
  "shingle": "deck",
  "roof": "enamel",
  "glass": "glass",
  "lens": "glass",
  "light": "porcelain"
};
const wornTowerSurfaces = new Set(['pierDeck','darkWood','cast','plinth']);

export function buildTower(THREE, materials, renderer) {
  const tower = new THREE.Group();
  const outside = new THREE.Group();
  tower.name = 'Маяк Ольма';
  outside.name = 'Мыс и причал';
  const mat = { ...materials };
  const paint = (color, opts) => new THREE.MeshStandardMaterial({ color, roughness: 0.77, ...opts });
  mat.cliff=bindSurface(paint('#d9e3e3',{vertexColors:true}),'slate','tower.cliff','weathered');
  applyWeathering(mat.cliff,{moss:.26,salt:.47,wet:.9,key:'shore'});
  const stoneMap = materials.stone.map;
  const stoneNormal = materials.stone.normalMap;
  mat.lime = paint('#eae6dc', {
    map: stoneMap,
    bumpMap: materials.stone.bumpMap,
    bumpScale: 0.035,
    normalMap: stoneNormal,
    normalScale: new THREE.Vector2(0.37, 0.37),
    roughness: 0.93,
  });
  mat.plinth = materials.stone.clone();
  mat.plinth.color.set('#8d9087');
  mat.plinth.map = stoneMap;
  mat.plinth.normalMap = stoneNormal;
  mat.plinth.normalScale.setScalar(0.62);
  mat.path = materials.stone.clone();
  mat.path.color.set('#a7a59a');
  mat.slab = materials.stone.clone();
  mat.slab.color.set('#b5b0a3');
  mat.pierDeck = materials.deck.clone();
  mat.pierDeck.color.set('#b2bdbb');
  mat.pierDeck.envMapIntensity=1.38;
  mat.cast = materials.metal.clone();
  mat.cast.color.set('#b1b3ab');
  mat.worn = paint('#cab890', { metalness: .22,roughness:.63,emissive:'#735234',emissiveIntensity:.24 });
  mat.dark = paint('#637178', { metalness: 0.33, roughness: 0.73 });
  mat.darkWood = materials.wood.clone();
  mat.darkWood.color.set('#9b8c7a');
  mat.oil = paint(palette.oilContainer, { metalness: 0.30 });
  mat.brass = paint('#a17b4d', { metalness: 0.57, roughness: 0.48 });
  mat.copper = paint('#a8734a', { metalness: 0.64, roughness: 0.52 });
  mat.olive = paint('#788779', { metalness: 0.25 });
  mat.rope = paint('#78664c');
  mat.fabric = paint('#e1ca94');
  mat.salt = paint('#766b55', { roughness: 0.91 });
  mat.sod = paint('#778463', {
    map: materials.shore.map,
    bumpMap: materials.shore.bumpMap,
    normalMap: materials.shore.normalMap,
    bumpScale: 0.028,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.95,
  });
  mat.shingle = paint('#4a4038', {
    map: materials.wood.map,
    bumpMap: materials.wood.bumpMap,
    normalMap: materials.wood.normalMap,
    roughness: 0.9,
  });
  mat.roof = paint('#47605a', {
    map: materials.metal.map,
    bumpMap: materials.metal.bumpMap,
    normalMap: materials.metal.normalMap,
    metalness: 0.45,
    roughness: 0.58,
  });
  mat.glass = paint('#b9d6dc', {
    transparent: true, opacity: 0.105, depthWrite: false, roughness: 0.08, metalness: 0.08,
    side: THREE.DoubleSide, envMapIntensity: 1.4,
  });
  // A separately batched pane catches the burner behind the ironwork
  // even when interior fixtures have been culled from the distant tower.
  mat.gallery=mat.glass.clone();
  mat.gallery.emissive.set('#ffca7e');mat.gallery.emissiveIntensity=0;
  mat.gallery.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying float vPaneHeight;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvPaneHeight=position.y;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vPaneHeight;')
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        float glassBand=abs(vPaneHeight-${TOWER.beamY.toFixed(3)});
        totalEmissiveRadiance*=.13+1.36*exp(-2.3*glassBand*glassBand);`);
  };
  mat.gallery.customProgramCacheKey=()=> 'lantern-aperture';
  renderer.galleryGlass=mat.gallery;
  mat.lens = paint('#e6c47c', {
    transparent: true, opacity: 0.58, depthWrite: false, roughness: 0.18, metalness: 0.14,
    side: THREE.DoubleSide,
  });
  mat.light = paint('#e4b37c', { emissive: '#ed9c4f', emissiveIntensity: 1.15, roughness: 0.5 });
  mat.windowGlow = new THREE.MeshBasicMaterial({
    color: '#ffb367', transparent: true, opacity: 0.22, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
  bindEffect(mat.windowGlow,'tower.windowGlow','light');
  renderer.windowGlassGlow=mat.windowGlow;
  applyWeathering(mat.lime, { moss: 0.52, salt: 0.58, wet: 0.40, key: 'lime' });
  applyWeathering(mat.plinth, { moss: 0.76, salt: 0.5, wet: 0.70, key: 'plinth' });
  applyWeathering(mat.path, { moss: 0.7, salt: 0.5, wet: 0.36, key: 'path' });
  applyWeathering(mat.cast, { rust: 0.75, salt: 0.6, key: 'cast' });
  applyWeathering(mat.dark, { rust: 0.55, salt: 0.45, key: 'dark' });
  applyWeathering(mat.copper, { rust: 0.35, salt: 0.7, key: 'copper' });
  applyWeathering(mat.brass, { rust: 0.3, salt: 0.4, key: 'brass' });
  applyWeathering(mat.trim, { moss: 0.55, salt: 0.65, key: 'trim' });
  applyWeathering(mat.wood, { moss: 0.5, wet: 0.5, key: 'wood' });
  applyWeathering(mat.darkWood, { moss: 0.35, wet: 0.5, key: 'darkwood' });
  applyWeathering(mat.pierDeck, { moss: 0.2, wet: 0.42, key: 'pier-deck' });
  applyWeathering(mat.shingle, { moss: 0.7, wet: 0.5, key: 'shingle' });
  applyWeathering(mat.roof, { rust: 0.6, salt: 0.7, key: 'roof' });
  applyWeathering(mat.shore, { moss: 1.0, salt: 0.75, wet: 1.0, key: 'shore' });
  applyWeathering(mat.sod, { moss: 0.5, wet: 0.4, key: 'sod' });
  for (const [role, material] of Object.entries(mat)) {
    material.userData.towerMaterial = role;
    const family = towerFinishes[role];
    if (family) bindSurface(material,family,(role in materials ? 'coast.' : 'tower.')+role,
      wornTowerSurfaces.has(role) ? 'weathered' : 'default');
  }
  // The shared glass recipe is clear. The thick optical rings hold a
  // tighter highlight than the salt-stained window panes.
  mat.lens.roughness=.12;
  mat.lens.envMapIntensity=1.35;
  const tools = towerTools(THREE, tower);
  const structures = [
    ['masonry', () => buildShell(THREE, tower, tools, mat)],
    ['decks', () => buildDecks(THREE, tower, tools, mat)],
    ['stairs', () => buildStairs(THREE, tower, mat)],
    ['gallery', () => buildLantern(THREE, tower, tools, mat)],
  ];
  for (const [module, build] of structures) {
    const first = tower.children.length;
    build();
    for (const child of tower.children.slice(first)) {
      if (child.isMesh && child.material.isMeshStandardMaterial) {
        child.userData.towerKitModule = child.material.transparent ? 'glazing' : module;
      }
    }
  }
  renderer.lampGlow = tower.getObjectByName('lampGlow');
  buildWorkstations(THREE, tower, tools, mat, renderer);
  addWorkLights(THREE, tools, tower, mat, renderer);
  for (let floor = 1; floor <= 4; floor++) {
    const y = towerFloorY(floor);
    if(floor===1) tools.label('ТАМБУР И СКЛАД', .76, .14, -1.52, y+1.99, 3.45, 2.72);
    else tools.label(TOWER.floorNames[floor - 1].toUpperCase(), 1.50, 0.28, -0.94, y + 1.96, 3.00, Math.PI);
  }
  buildApproach(THREE, outside, towerTools(THREE, outside), mat, renderer);
  renderer.scene.add(tower, outside);
  fixSceneryTransforms(outside);
  fixSceneryTransforms(tower, new Set([renderer.winchCrank,renderer.towerStock?.weight]));
  renderer.tower = tower;
  return tower;
}

export function updateTowerStock(renderer, inventory, winding) {
  if (!renderer.towerStock || !inventory) return;
  const { stocks, labels, weight, weightBase } = renderer.towerStock;
  const values = {
    oil: Math.max(0, Number(inventory.oil ?? inventory.storage) || 0),
    boards: Math.max(0, Number(inventory.boards) || 0),
    wicks: Math.max(0, Number(inventory.wicks) || 0),
  };
  for (const name of Object.keys(stocks)) {
    labels[name].text(name === 'oil' ? values[name].toFixed(1) + ' л' : String(values[name]));
    const amount = Math.ceil(name === 'oil' ? values.oil / 5 : values[name]);
    stocks[name].forEach((items, index) => { for (const mesh of items) mesh.visible = index < amount; });
  }
  if (Number.isFinite(winding)) {
    const percentage = Math.round(100 * Math.min(1, Math.max(0, winding)));
    weight.position.y = weightBase + percentage / 100 * 1.03;
    labels.wind.text(percentage + '%');
  }
}



