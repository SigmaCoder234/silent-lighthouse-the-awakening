import * as THREE from 'three';
import {supplyRoom} from './room-art.js';
import {fixSceneryTransforms} from './static-transforms.js';
import {prepareLandSections} from './world-visibility-vegetation.js';
import {prepareIslandVisibility} from './world-visibility.js';
import {indexIslandPrograms} from './program-readiness.js';
import { terrainAt } from './archipelago.js';
import { assembleAwakeningView, updateAwakeningView } from './awakening-island-view.js';
import { createArchetypeModel, poseArchetype } from './awakening-creature-view.js';
import { stationReading } from './island-missions.js';
import { addInstrumentMarkings, prepareInstrumentAtlas } from './instrument-markings.js';
import { coastalMaterials, SURFACE_TILE_METERS } from './coastal-view.js';
import { maritimeWind } from './coastal-rain.js';
import { upgradeSurfaceMaterials } from './materials.js';
import { palette } from './stylized-surfaces.js';

import { bindSurface, bindEffect, getSurfaceMaterial, getFinishMaterial, exposeToRain } from './surface-library.js';
const islandFinishes={shale:'ledge',basalt:'slate',gravel:'scree',mud:'scree',meadow:'foliage',
  pine:'foliage',grass:'reed',trim:'oak',dark:'pitch',lightWood:'oak',cloth:'cloth',
  amber:'bronze',rust:'iron',ink:'ink',plaster:'plaster',roof:'enamel',glass:'glass',
  bark:'bark',wood:'oak',deck:'deck',stone:'masonry',iron:'iron',brick:'brick',
  tarmac:'flags',damp:'oak',concrete:'plaster',shingle:'deck',drape:'cloth',mattress:'cloth',lantern:'glass'};
const weathered = new Set(['damp', 'rust', 'shingle']);
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const rock = new THREE.DodecahedronGeometry(.5);
const basalt = new THREE.CylinderGeometry(.5, .62, 1, 6);
const stem = new THREE.CylinderGeometry(.34, .5, 1, 7);
// Each branch starts on the same trunk axis. Its paired lateral twigs curl down
// in different planes; the cutout carries the needles, not the crown silhouette.
function pineCrown() {
  const pos=[],uv=[],indices=[];
  const point=(angle,out,height,side=0)=>[
    Math.cos(angle)*out-Math.sin(angle)*side,height,Math.sin(angle)*out+Math.cos(angle)*side];
  function spray(a,b,width,roll) {
    const dir=new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a)).normalize();
    const across=new THREE.Vector3(-dir.z,0,dir.x).normalize().applyAxisAngle(dir,roll);
    const start=pos.length/3;
    for(const [t,span,dip] of [[0,width*.17,0],[.44,width,-width*.12],[1,width*.48,0]]) {
      for(const sign of [-1,1]) {
        pos.push(a[0]+(b[0]-a[0])*t+across.x*span*sign,a[1]+(b[1]-a[1])*t+across.y*span*sign+dip,a[2]+(b[2]-a[2])*t+across.z*span*sign);
        uv.push(sign<0?0:1,1-t);
      }
    }
    for (const n of [0,2]) indices.push(start+n,start+n+2,start+n+1,start+n+1,start+n+2,start+n+3);
  }
  for(let tier=0;tier<10;tier++) {
    const count=tier<6?7:5, fraction=tier/10;
    for(let arm=0;arm<count;arm++) {
      const k=tier*9+arm, a=arm*Math.PI*2/count+tier*2.39+.13*Math.sin(k*7.61);
      const len=(1.03-.90*Math.pow(fraction,1.22))*(1+.18*Math.sin(k*4.9));
      const y=1.42+tier*.275+.08*Math.sin(k*5.22);
      const origin=point(a,.035,y), tip=point(a,len,y-.20*len+.13*fraction);
      spray(origin,tip,len*.22,.29*Math.sin(k*6.7));
      for(const t of [.29,.50,.70]) for(const side of [-1,1]) {
        const extent=len*(1-t)*.63;
        const start=point(a,len*t,y-.20*len*t);
        const end=point(a,len*t+extent*.84,start[1]-extent*(.44+.13*Math.sin(k+side)),side*extent*.68);
        spray(start,end,extent*.33,side*(.4+.22*Math.cos(k+t)));
      }
    }
  }
  spray([0,3.8,0],[.015,4.14,.02],.068,.3);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();
  return g;
}

function needleMaterial() {
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=256;
  const c=canvas.getContext('2d');
  c.fillStyle='#625442';
  c.fillRect(61,5,6,242);
  const tones=['#324837','#3d5641','#4f6549','#5c7053'];
  for(let i=0;i<12;i++) {
    const t=i/12, y=13+t*211, span=10+49*Math.sin(Math.PI*(.09+.86*t));
    for (const side of [-1,1]) {
      c.fillStyle=tones[(i+(side>0?1:0))%tones.length];
      c.beginPath();
      c.moveTo(64,y);
      c.lineTo(64+side*span*.42,y+4);
      c.lineTo(64+side*span,y+12+span*.23);
      c.lineTo(64+side*span*.67,y+11+span*.30);
      c.lineTo(64+side*span*.36,y+13+span*.22);
      c.lineTo(64,y+12);
      c.fill();
      c.fillStyle='#819070';
      c.beginPath();
      c.moveTo(64,y+2);
      c.lineTo(64+side*span*.42,y+5);
      c.lineTo(64+side*span*.79,y+12+span*.18);
      c.lineTo(64+side*span*.4,y+7);
      c.fill();
    }
  }
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  const material=new THREE.MeshStandardMaterial({map,roughness:.93,alphaTest:.32,side:THREE.DoubleSide});
  material.onBeforeCompile=shader=>{
    shader.uniforms.uCanopyWind=maritimeWind;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\n uniform vec4 uCanopyWind;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        #ifdef USE_INSTANCING
          if(uCanopyWind.z>.015) {
            vec3 treeOrigin=(modelMatrix*instanceMatrix[3]).xyz;
            vec2 localWind=vec2(dot(normalize(instanceMatrix[0].xyz).xz,uCanopyWind.xy),
              dot(normalize(instanceMatrix[2].xyz).xz,uCanopyWind.xy));
            float tip=smoothstep(.09,.86,length(position.xz))+.32*smoothstep(3.80,4.14,position.y);
            float gust=.57+.28*sin(dot(treeOrigin.xz,vec2(.16,.12))+uCanopyWind.w*1.7)
              +.15*sin(position.y*3.1+uCanopyWind.w*3.0);
            transformed.xz+=localWind*tip*gust*(.045+.15*uCanopyWind.z);
            transformed.y-=tip*gust*uCanopyWind.z*.025;
          }
        #endif`);
  };
  material.customProgramCacheKey=()=> 'maritime-spruce-wind-v1';
  return material;
}

const spruce = pineCrown();
const pineTrunk = new THREE.CylinderGeometry(.025, .5, 1, 8);
function coastalSedge() {
  const positions=[],colors=[],uv=[],indices=[];
  for(let i=0;i<11;i++){
    const a=i*2.39996, h=.21+.33*(.5+.5*Math.sin(i*12.23)),r=.16+.18*(.5+.5*Math.cos(i*4.74));
    const dx=Math.cos(a),dz=Math.sin(a),w=.023+.013*(i%3),start=positions.length/3;
    for (const [out,y,width] of [[.055,0,w*.51],[r*.52,h*.72,w],[r,h,0]]) {
      for (const edge of [-1,0,1]) {
        const rib=edge===0?width*.38:0;
        positions.push(dx*(out+rib)-dz*width*edge,y,dz*(out+rib)+dx*width*edge);
        const t=y/h,k=.50+.45*t+(edge===-1?.085:0);
        colors.push(k*.98,k,k*(.70+.14*(i%2)));
        uv.push(edge*.5+.5,t);
      }
    }
    for(const n of [0,1,3,4]){
      indices.push(start+n,start+n+3,start+n+1);
      if(n<3)indices.push(start+n+1,start+n+3,start+n+4);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}
const sedge=coastalSedge();
const hoop = new THREE.TorusGeometry(.5, .08, 6, 18);
const temporary = new THREE.Object3D();
const colors = {
  gravel: '#a6a797', meadow: '#a0ae8e', pine: '#818e78', basalt: '#b9c1c6', mud: '#879386',
  grass: '#a3b080', trim: '#e1c49b', dark: '#57493d', lightWood: '#d8b48a', cloth: '#c2aa8d',
  wave: '#9eafb4', amber: '#ffd49a', rust: '#a8816b', ink: '#495356',
  plaster: '#d7d6bf', roof: '#5e746b', glass: '#7c9a98', bark: '#ab987e',
};
const terrainBands = {
  pine:['#738366','#596d50','#636b51','#817c61','#aeaa86','#535a53'],
  quarantine:['#818675','#686e61','#7f6d5f','#897c6b','#a6a08b','#4f5b5c'],
  breakwater:['#686b62','#595e56','#586064','#4a555e','#747b79','#424e56'],
  abyss:['#ac9d9c','#9da6a0','#889895','#a49e95','#c0bbb0','#687882'],
};

const standard = (color, special = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, ...special });
let library;
function materials() {
  if (library) return library;
  const base = upgradeSurfaceMaterials(THREE, coastalMaterials(THREE));
  library = Object.fromEntries(Object.entries(colors).map(([id, color]) => [id, standard(color)]));
  Object.assign(library, {
    needles: needleMaterial(),
    wood: base.wood,
    deck: base.deck,
    stone: base.stone,
    iron: base.metal,
    shale: base.shore,
    brick: base.stone.clone(),
    tarmac: base.shore.clone(),
    damp: base.wood.clone(),
    concrete: base.trim.clone(),
    shingle: base.shore.clone(),
    lantern: standard('#ffe1a1', { emissive: '#d0822f', emissiveIntensity: 1.1 }),
    drape: standard('#71836a'),
    mattress: standard('#b6b096'),
    earth: getSurfaceMaterial(THREE,'ground',{vertexColors:true,flatShading:true}),
    sedge: getSurfaceMaterial(THREE,'reed',{color:'#b8b596',vertexColors:true,side:THREE.DoubleSide}),
    oil: getSurfaceMaterial(THREE,'enamel',{color:palette.oilContainer,flatShading:true}),
    corrugated:getFinishMaterial(THREE,'corrugated-metal'),
    weatherboard:getFinishMaterial(THREE,'painted-boards'),
    plywood:getFinishMaterial(THREE,'plywood'),
    tiled:getFinishMaterial(THREE,'ceramic-tile'),
    warning:getFinishMaterial(THREE,'warning-stripes'),
    foam: new THREE.MeshBasicMaterial({ color: colors.wave, transparent: true, opacity: .34, side: THREE.DoubleSide, depthWrite: false }),
  });
  for (const [id, color] of Object.entries({
    brick: '#9e5344', tarmac: '#bbb3a2', damp: '#9ea092', concrete: '#a7b0aa', shingle: '#707874',
  })) library[id].color.set(color);
  for (const [slot,family] of Object.entries(islandFinishes)) {
    bindSurface(library[slot], family, 'archipelago.'+slot, weathered.has(slot)?'weathered':'default');
  }
  for(const [id,minimum] of [['roof',.32],['shingle',.38],['shale',.46],['basalt',.39]])exposeToRain(library[id],minimum);
  bindEffect(library.foam,'archipelago.foam','shore');
  return library;
}

const boxMaterials = new Map();

function projectedBoxMaterial(id, palette) {
  if (!palette.userData.surfaceFamily && !palette.map) return palette;
  if (boxMaterials.has(id)) return boxMaterials.get(id);
  const result = palette.clone();
  if(id==='roof'||id==='shingle'||id==='basalt')exposeToRain(result,id==='roof'?.32:.39);
  const grain = palette.userData.directionalGrain||['oak','deck','veneer','painted-board'].includes(palette.userData.surfaceFamily);
  const repeat = id==='brick'?'vec2(1.80, 1.24)':grain?'vec2(2.6, 1.18)':`vec2(${SURFACE_TILE_METERS})`;
  result.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      {
        #ifdef USE_INSTANCING
        vec3 stage8Box = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vec2 joinOffset=instanceMatrix[3].xz;
        #else
        vec3 stage8Box=vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));
        vec2 joinOffset=modelMatrix[3].xz;
        #endif
        vec2 stage8Surface = abs(normal.y) > .5 ? stage8Box.xz : abs(normal.x) > .5 ? stage8Box.zy : stage8Box.xy;
        vec2 materialUV = uv * stage8Surface;
        ${grain ? 'if (stage8Surface.y > stage8Surface.x) materialUV = materialUV.yx;' : ''}
        materialUV /= ${repeat};
        ${grain ? 'materialUV += fract(joinOffset * vec2(0.32, 0.61));' : ''}
        #ifdef USE_MAP
          vMapUv = (mapTransform * vec3(materialUV, 1.0)).xy;
        #endif
        #ifdef USE_BUMPMAP
          vBumpMapUv = (bumpMapTransform * vec3(materialUV, 1.0)).xy;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = (normalMapTransform * vec3(materialUV, 1.0)).xy;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = (roughnessMapTransform * vec3(materialUV, 1.0)).xy;
        #endif
        #ifdef USE_METALNESSMAP
          vMetalnessMapUv = (metalnessMapTransform * vec3(materialUV, 1.0)).xy;
        #endif
        #ifdef USE_AOMAP
          vAoMapUv = (aoMapTransform * vec3(materialUV, 1.0)).xy;
        #endif
      }
    `);
  };
  result.customProgramCacheKey = () => `island-box-${repeat}-${grain ?? false}`;
  boxMaterials.set(id, result);
  return result;
}

class Batch {
  constructor(group) {
    this.group = group;
    this.meshes = new Map();
  }

  shape(geometry, material, x, y, z, sx, sy, sz, yaw = 0, pitch = 0, roll = 0) {
    const source = materials()[material];
    const palette = geometry === unitBox ? projectedBoxMaterial(material, source) : source;
    const key = geometry.uuid + palette.uuid;
    if (!this.meshes.has(key)) this.meshes.set(key, { geometry, palette, matrices: [] });
    temporary.position.set(x, y, z);
    temporary.rotation.set(pitch, yaw, roll, 'YXZ');
    temporary.scale.set(sx, sy, sz);
    temporary.updateMatrix();
    this.meshes.get(key).matrices.push(temporary.matrix.clone());
  }

  box(x, y, z, w, h, d, material, yaw = 0, pitch = 0, roll = 0) {
    this.shape(unitBox, material, x, y, z, w, h, d, yaw, pitch, roll);
  }

  finish() {
    for(const _ of this.flush()){}
  }

  *flush() {
    for (const {geometry, palette, matrices} of this.meshes.values()) {
      const mesh = new THREE.InstancedMesh(geometry, palette, matrices.length);
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      yield 'instance buffers';
    }
  }
}

function piece(group, geometry, material, x, y, z, sx, sy, sz, yaw = 0) {
  const palette=materials()[material];
  const mesh = new THREE.Mesh(geometry,geometry===unitBox?projectedBoxMaterial(material,palette):palette);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.rotation.y = yaw;
  group.add(mesh);
  return mesh;
}

function ownedMesh(group, geometry, mat) {
  const mesh = new THREE.Mesh(geometry, materials()[mat]);
  mesh.userData.ownGeometry = true;
  group.add(mesh);
  return mesh;
}

function faces(positions, colors = [], gable = false) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colors.length) {
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  const uv = [];
  for (let i = 0; i < positions.length; i += 3) {
    if (gable) uv.push(positions[i+2] / SURFACE_TILE_METERS, positions[i+1] / SURFACE_TILE_METERS);
    else uv.push(positions[i] / 4.3, positions[i+2] / 4.3);
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

function* terrain(group, island) {
  const shades = terrainBands[island.id].map(value=>new THREE.Color(value));
  const vertices = [], pigment = [];
  const rings=new Map();
  island.terrain.rings.forEach((ring,i)=>ring.forEach(p=>rings.set(p,i)));
  for(const [wedge,triangles] of island.terrain.wedges.entries()) {
    for (const [a,b,c] of triangles) {
      for (const p of [a,c,b]) {
        const ring=rings.get(p),shade=shades[Math.min(shades.length-1,ring)];
        const inland=ring<4, variation=Math.sin(.21*p.x+.17*p.z)+.68*Math.cos(.15*p.z-.09*p.x);
        const factor=(inland?.98:.89)+(inland?.073:.050)*variation;
        vertices.push(p.x, p.y, p.z);
        pigment.push(shade.r*factor, shade.g*factor, shade.b*factor);
      }
    }
    if(wedge%8===7)yield 'terrain wedges';
  }
  const surface = faces(vertices, pigment);
  const uv = surface.getAttribute('uv');
  for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*1.25,uv.getY(i)*1.25);
  ownedMesh(group, surface, 'earth');
  yield 'terrain surface';

  const foam = [];
  const outline = island.outline;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (island.docks.some((d) => Math.hypot(a.x - d.post.x, a.z - d.post.z) < 10)) continue;
    const x = (a.x - island.x) * .024, z = (a.z - island.z) * .024;
    const f = .5 + .26 * Math.sin(i * 7.4);
    foam.push(a.x+x*f, .035, a.z+z*f, b.x+x*f, .035, b.z+z*f, a.x+x*(f+.46), .035, a.z+z*(f+.46));
    foam.push(a.x+x*(f+.46), .035, a.z+z*(f+.46), b.x+x*f, .035, b.z+z*f, b.x+x*(f+.82), .035, b.z+z*(f+.82));
  }
  const strip = faces(foam);
  const band = strip.getAttribute('uv');
  const corners = [[0,0],[1,0],[0,1],[0,1],[1,0],[1,1]];
  for(let i=0;i<band.count;i++) band.setXY(i,...corners[i%6]);
  ownedMesh(group, strip, 'foam');
}

function* trail(group, island) {
  if(island.id==='abyss')return; // The drowned causeway uses individual eroded flagstones.
  const vertices = [], pigment = [];
  const stone = new THREE.Color(island.id === 'breakwater' ? '#777d76' : '#938d73');
  for (const { points, width } of island.paths) {
    for (let n = 1; n < points.length; n++) {
      const a = points[n-1], b = points[n];
      const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
      const pieces = Math.ceil(length / .85);
      const point = (i, edge) => {
        const spread = width * .5 * (.87 + .13 * Math.cos((i + n * 8) * 1.33));
        const x = a.x + dx * i / pieces + dz / length * spread * edge;
        const z = a.z + dz * i / pieces - dx / length * spread * edge;
        const y = terrainAt(island, x, z);
        return y === null || y < .15 ? null : [x, y + .026, z];
      };
      let r=point(0,-1),s=point(0,1);
      for (let i = 0; i < pieces; i++) {
        const p=r,q=s;
        r=point(i+1,-1);s=point(i+1,1);
        if (!p || !q || !r || !s) continue;
        const shade = stone.clone().multiplyScalar(.72 + .17 * Math.sin(i + n * 7.1));
        for (const vertex of [p,r,q,r,s,q]) {
          vertices.push(...vertex);
          pigment.push(shade.r, shade.g, shade.b);
        }
      }
      yield 'trail section';
    }
  }
  ownedMesh(group, faces(vertices, pigment), 'earth');
}

function rampVisual(batch, ramp, material) {
  const { from, to, bottom, top, width } = ramp;
  const dx = to.x - from.x, dz = to.z - from.z, length = Math.hypot(dx, dz);
  const depth = Math.hypot(length, top - bottom);
  batch.box((from.x + to.x) / 2, (top + bottom) / 2 - .09, (from.z + to.z) / 2,
    width, .16, depth, material, Math.atan2(dx, dz), -Math.atan2(top - bottom, length));
}

function pier(batch, item) {
  const { ramp, runway, post, style, yaw } = item;
  const stone = style === 'stone';
  for (const deck of [ramp, runway]) rampVisual(batch, deck, stone ? 'stone' : 'deck');
  const local = (ahead, side, y) => ({
    x: runway.to.x - Math.sin(yaw) * ahead + Math.cos(yaw) * side,
    z: runway.to.z - Math.cos(yaw) * ahead - Math.sin(yaw) * side, y,
  });
  for (const ahead of [.19, 2.1, 3.8, 6.2]) {
    for (const side of [-1.05, 1.05]) {
      const f = local(ahead, side, .21);
      batch.box(f.x, f.y, f.z, stone ? .31 : .20, 1.68, .32, stone ? 'stone' : 'dark', yaw);
    }
  }
  for (let i = 0; i < 12; i++) {
    const f = local(.1 + i * .34, 0, .901);
    batch.box(f.x, f.y, f.z, 2.59, .025, .315, i % 3 ? (stone ? 'concrete' : 'wood') : 'damp', yaw);
  }
  batch.shape(stem, stone ? 'iron' : 'dark', post.x, post.y - .34, post.z, .31, .82, .31);
  batch.shape(hoop, 'iron', post.x, post.y - .08, post.z - .01, .35, .35, .45);
  const beacon = local(.27, -1.05, 1.8);
  batch.box(beacon.x, 1.17, beacon.z, .16, 1.15, .15, 'dark');
  batch.box(beacon.x, 1.76, beacon.z, .22, .18, .22, 'iron');
  batch.box(beacon.x, 1.88, beacon.z, .14, .14, .14, 'lantern');
  batch.box(beacon.x, 1.97, beacon.z, .24, .065, .24, 'iron');
}

const SURFACES = {
  fish: ['wood','dark','corrugated'], house: ['plaster','wood','shingle'], shed: ['damp','dark','corrugated'],
  brick: ['brick','stone','roof'], stone: ['stone','concrete','shingle'], radio: ['plaster','stone','iron'],
  dock: ['damp','concrete','shingle'], fort: ['shale','concrete','basalt'], signal: ['plaster','concrete','iron'],
};

function roof(group, batch, building, material) {
  const { x, z, w, d, floor, wallHeight, style } = building;
  const eave = floor + wallHeight;
  if (style === 'fort') {
    batch.box(x, eave + .13, z, w + .52, .26, d + .52, material);
    for (let t = -.46; t <= .48; t += .09) {
      for (const nose of [-1, 1]) {
        batch.box(x + t*w, eave + .49, z + nose*d*.5, w*.051, .58, .72, material);
      }
    }
    for (let t = -.38; t <= .43; t += .12) {
      for (const nose of [-1, 1]) {
        batch.box(x + nose*w*.5, eave + .49, z + t*d, .72, .58, d*.062, material);
      }
    }
    return;
  }
  const over = .47, half = d / 2 + over, rise = style === 'dock' ? 2.15 : style === 'brick' ? 3.18 : 1.67;
  const slope = Math.atan2(rise, half);
  for (const sign of [-1,1]) {
    batch.box(x, eave + rise / 2, z + sign * half / 2, w + .94, .17, Math.hypot(half, rise),
      material, 0, slope * sign);
    for (let row = -Math.floor(w / 1.16); row <= Math.floor(w / 1.16); row++) {
      batch.box(x + row * .57, eave + rise / 2 + .11, z + sign * half / 2, .046, .036,
        Math.hypot(half, rise), style === 'brick' ? 'iron' : 'dark', 0, slope * sign);
    }
  }
  const triangles = [];
  const endRise = rise * (d/2) / half;
  for (const sign of [-1,1]) {
    const endZ = z + sign*d*.5;
    batch.box(x,eave+.13,endZ,w+.28,.36,.27,SURFACES[style][0]);
    const a = [x+sign*w/2,eave,z-d/2], b = [x+sign*w/2,eave+endRise+.12,z], c = [x+sign*w/2,eave,z+d/2];
    triangles.push(...[a,b,c,c,b,a].flat());
  }
  ownedMesh(group, faces(triangles, [], true), style === 'brick' ? 'rust' : 'dark');
  if (style === 'house' || style === 'brick') {
    for (const sideways of style === 'brick' ? [-.29,.31] : [.26]) {
      const cx = x + sideways * w;
      batch.box(cx, eave + rise, z - 1.0, .78, 3.1, .85, 'brick');
      batch.box(cx, eave + rise + 1.47, z - 1.0, .93, .15, .98, 'stone');
    }
  }
  if (style === 'signal' || style === 'radio') {
    const top = eave + rise + 4.8;
    batch.shape(stem, 'iron', x+1.35, top - 2.45, z, .22, 5, .24);
    batch.box(x+1.35, top - .60, z, 4.6, .095, .095, 'iron');
    batch.box(x+1.35, top - 1.70, z, .095, .095, 3.6, 'iron');
    batch.box(x+1.35, top, z, .15, .16, .15, 'lantern');
  }
  if(building.id==='quarantine/ward'){
    // Narrow blue-green glazing admits daylight above the ward beds.
    const cy=eave+rise+.37,span=w*.53;
    batch.box(x,cy,z,span,.82,1.43,'plaster');
    for(const s of [-1,1]){
      batch.box(x,cy+.04,z+s*.73,span-.26,.43,.031,'glass');
      for(let i=-3;i<=3;i++)batch.box(x+span*i/8,cy+.04,z+s*.75,.083,.46,.05,'iron');
    }
    batch.box(x,cy+.49,z,span+.56,.15,1.91,'iron');
  }
  if(building.id==='breakwater/drydock'){
    const span=w*.48, cy=eave+rise+2.35;
    for(const xx of [x-span*.5,x+span*.5]){
      batch.box(xx,cy-1.42,z,.24,2.85,.27,'rust');
      for(const s of [-1,1]) batch.box(xx,cy-1.62,z+s*.68,.16,3.55,.19,'iron',0,s*.34);
    }
    for(const dy of [-.28,.27])batch.box(x,cy+dy,z,span+.84,.16,.34,'rust');
    for(let i=0;i<8;i++)batch.box(x+span*((i+.5)/8-.5),cy,z,.092,.82,.16,'iron',0,0,i%2?.69:-.69);
    batch.box(x+span*.14,cy-.43,z,1.13,.53,.58,'iron');
    batch.box(x+span*.14,cy-.99,z,.041,.86,.041,'dark');
  }
  if(building.id==='pine/fish'){
    const xx=x+w*.27;
    batch.box(xx,eave+rise+.15,z,.84,1.17,.77,'brick');
    for(const offset of [-.20,.20]){
      batch.shape(stem,'rust',xx+offset,eave+rise+.94,z,.31,.65,.31);
      batch.box(xx+offset,eave+rise+1.30,z,.44,.075,.43,'iron',0,.12);
    }
  }
}

function windows(batch, building) {
  for (const window of building.windows) {
    const { x,z,yaw,width } = window;
    const floor = building.floor;
    const pane = building.style === 'fort' ? 'ink' : 'glass';
    batch.box(x, floor + 1.805, z, width, 1.26, .06, pane, yaw);
    for (const h of [1.13,1.82,2.47]) {
      batch.box(x, floor + h, z, width + .29, h === 1.13 ? .13 : .075, .34, 'dark', yaw);
    }
    for (const i of [-1,0,1]) {
      const u = i * width * .49;
      batch.box(x + Math.cos(yaw)*u, floor + 1.805, z - Math.sin(yaw)*u,
        i === 0 ? .042 : .12, 1.35, .27, 'wood', yaw);
    }
  }
}

let haulingGear;
function dockWinchShapes() {
  if(haulingGear)return haulingGear;
  const profile=[[0,-.5],[.45,-.5],[.5,-.35],[.5,.35],[.45,.5],[0,.5]]
    .map(([r,y])=>new THREE.Vector2(r,y));
  // The repeated turn is measured in rope diameters. Its instance therefore
  // falls into the fine-detail LOD just like a real strand of this diameter.
  class HawserTurn extends THREE.Curve {
    getPoint(t,point=new THREE.Vector3()) {
      const a=t*Math.PI*2;
      return point.set((t-.5)*1.03,4*Math.sin(a),-4*Math.cos(a));
    }
    computeFrenetFrames(segments) {
      const tangents=[],normals=[],binormals=[];
      for(let i=0;i<=segments;i++) {
        const a=i/segments*Math.PI*2;
        const tangent=new THREE.Vector3(1.03,8*Math.PI*Math.cos(a),8*Math.PI*Math.sin(a)).normalize();
        const normal=new THREE.Vector3(0,Math.sin(a),-Math.cos(a));
        tangents.push(tangent);normals.push(normal);
        binormals.push(new THREE.Vector3().crossVectors(tangent,normal));
      }
      return {tangents,normals,binormals};
    }
  }
  haulingGear={
    casting:new THREE.LatheGeometry(profile,28),
    turn:new THREE.TubeGeometry(new HawserTurn(),20,.49,5,false),
    handRim:new THREE.TorusGeometry(.5,.042,6,36),
  };
  return haulingGear;
}

// Wall-mounted fittings stay in the shell's material batches and instance LOD.
function northFacade(batch, building) {
  const {x,z,d,floor,w,wallHeight}=building;
  const ward=building.id==='quarantine/ward';
  if(!ward && building.id!=='breakwater/drydock')return;
  const front=z-d*.5;
  const entry=building.entries.find(e=>e.side==='north');
  const opening=entry.x-x;
  const part=(u,y,out,width,height,depth,material,pitch=0,roll=0)=>
    batch.box(x+u,floor+y,front-out,width,height,depth,material,0,pitch,roll);

  // The wall segments already stop at every real door jamb. Continue the
  // damp course beneath a window, but never across the ramp or threshold.
  for(const wall of building.walls) {
    if(Math.abs(wall.z-front)>.01 || Math.abs(wall.y-floor)>.01 || wall.w<wall.d)continue;
    part(wall.x-x,ward?.29:.20,.155,wall.w,ward?.58:.40,.115,ward?'stone':'concrete');
    part(wall.x-x,ward?.59:.43,.195,wall.w,ward?.082:.095,.18,ward?'concrete':'dark');
  }
  if(ward) {
    // Folded standing-seam shelter for the stretcher landing. Cantilevered
    // brackets leave the full bedside trolley route open to the service door.
    const awning=entry.width+1.48;
    part(opening,2.69,.87,awning,.086,1.71,'roof',-.14);
    part(opening,2.54,1.71,awning+.08,.14,.12,'iron');
    part(opening,2.83,.17,awning+.14,.12,.17,'iron');
    for(let i=-2;i<=2;i++)part(opening+i*awning/5,2.744,.87,.035,.038,1.71,'roof',-.14);
    for(const side of [-1,1]) {
      const u=opening+side*(awning/2-.23);
      part(u,2.17,.20,.13,.92,.16,'iron');
      part(u,2.29,.89,.085,.095,1.53,'iron',.48);
      part(u,2.61,.91,.085,.10,1.51,'iron',-.14);
    }

    for(const pane of building.windows.filter(win=>win.side==='north')) {
      const u=pane.x-x,leaf=pane.width*.51;
      part(u,2.52,.185,pane.width+.40,.16,.33,'concrete');
      part(u,1.09,.24,pane.width+.48,.12,.45,'concrete',-.10);
      for(const side of [-1,1]) {
        const shutter=u+side*(pane.width*.5+leaf*.5+.13);
        part(shutter,1.805,.188,leaf,1.28,.074,'roof');
        for(let l=0;l<5;l++)part(shutter,1.38+l*.205,.246,leaf-.11,.13,.075,'roof',-.41);
        for(const y of [1.32,2.23])part(shutter-side*(leaf*.31),y,.265,leaf*.42,.056,.055,'iron');
      }
    }

    // Wall-hung glazed washing trough with two real bowls and waste pipes.
    const wash=opening+3.46;
    part(wash,1.11,.171,2.09,1.05,.092,'plaster');
    part(wash,1.66,.214,2.17,.077,.14,'roof');
    part(wash,.78,.46,2.07,.11,.62,'plaster');
    part(wash,.877,.75,2.15,.22,.11,'plaster');
    for(const du of [-1,0,1])part(wash+du,.876,.47,.105,.20,.53,'plaster');
    for(const du of [-.50,.50]) {
      part(wash+du,1.27,.334,.062,.07,.29,'iron');
      part(wash+du,1.21,.46,.075,.153,.073,'iron');
      part(wash+du,.846,.48,.12,.024,.10,'iron');
      part(wash+du,.51,.46,.092,.48,.092,'iron');
      part(wash+du,.275,.34,.094,.084,.30,'iron');
      part(wash+du*.82,.64,.42,.09,.09,.59,'iron',.48);
    }
    // Two eaves outlets share the rainwater pipe profile with the gutter.
    part(0,wallHeight+.035,.38,w+.57,.16,.18,'roof');
    for(const u of [-1.25,w*.43]) {
      part(u,wallHeight-.16,.29,.145,.16,.34,'iron',-.62);
      part(u,wallHeight*.5,.23,.145,wallHeight-.26,.14,'roof');
      for(const y of [.51,1.81,2.80])part(u,y,.24,.20,.064,.185,'iron');
      part(u,.115,.31,.16,.11,.34,'iron',-.29);
    }
    return;
  }

  // The hauling head hangs on two timber knees; the central hawser drum
  // and its outboard chain wheel sit clear of the cargo doorway.
  const centre=opening+6.35;
  for(const u of [centre-1.11,centre+1.11]) {
    part(u,.105,.44,.49,.47,.71,'concrete');
    part(u,.75,.30,.24,1.22,.25,'dark');
    part(u,.86,.54,.21,.18,.83,'iron');
    part(u,.62,.56,.14,.17,.83,'rust',.63);
    part(u,1.00,.75,.31,.35,.23,'iron');
  }
  const drumY=1.05;
  const gear=dockWinchShapes();
  const casting=(u,y,out,diameter,length,alongWall)=>
    batch.shape(gear.casting,'rust',x+u,floor+y,front-out,diameter,length,diameter,
      0,alongWall?0:Math.PI*.5,alongWall?-Math.PI*.5:0);
  casting(centre,drumY,.73,.595,1.93,true);
  for(const du of [-.98,.98]) {
    casting(centre+du,drumY,.73,1.00,.112,true);
    casting(centre+du*1.10,drumY,.73,.25,.24,true);
  }
  const strand=.083,pitch=strand*1.03,turnCount=21;
  const palette=materials();
  palette.hawser??=getSurfaceMaterial(THREE,'rope',{color:'#b6a48a'});
  for(let i=0;i<turnCount;i++) {
    const along=(i-(turnCount-1)/2)*pitch;
    batch.shape(gear.turn,'hawser',x+centre+along,floor+drumY,front-.73,strand,strand,strand);
  }
  const drive=centre-2.0,axleY=1.55,rad=.64;
  part(drive,axleY,.21,.84,.83,.145,'damp');
  casting(drive,axleY,.37,.54,.27,false);
  casting(drive,axleY,.58,.21,.30,false);
  batch.shape(gear.handRim,'rust',x+drive,floor+axleY,front-.71,2*rad,2*rad,1.05);
  for(let n=0;n<5;n++) {
    const a=Math.PI*(.18+n*.4),reach=.36;
    part(drive+Math.cos(a)*reach,axleY+Math.sin(a)*reach,.69,.61,.056,.067,'iron',0,a);
  }
  casting(drive,axleY,.71,.24,.14,false);
  casting(drive+rad*.81,axleY-rad*.56,.82,.094,.23,false);
  // Running cable, high wall saddles and the raised return lead give the
  // winch a visible connection to the eaves rail, above the loading lane.
  part(centre+.75,2.105,.934,.052,2.15,.052,'dark',.12,.132);
  part(centre+.61,3.21,.54,.26,.38,.72,'iron');
  part(centre+.61,3.16,.81,.21,.24,.11,'rust');
  part(centre+3.19,3.20,.43,5.25,.092,.095,'iron');
  for(const u of [centre+1.11,centre+3.32,centre+5.73])part(u,3.20,.275,.16,.25,.30,'rust');
  for(const u of [opening-1.29,opening+1.29,centre+3.27,w*.45]) {
    part(u,1.83,.177,.235,3.63,.19,'dark');
    part(u,.40,.245,.29,.79,.19,'iron');
    part(u,2.84,.216,.39,.39,.16,'rust');
  }
}

function createDoor(group, forDoor) {
  const { x, y, z, side, width, lock } = forDoor;
  const pivot = new THREE.Group();
  const yaw = ['east','west'].includes(side) ? Math.PI / 2 : 0;
  pivot.position.set(x - Math.cos(yaw)*width*.5, y, z + Math.sin(yaw)*width*.5);
  pivot.rotation.y = yaw;
  const metal = lock === 'metal';
  piece(pivot, unitBox, metal ? 'iron' : 'wood', width*.5, 1.115, 0, width-.045, 2.21, .10);
  for (const h of [.47,1.71]) piece(pivot, unitBox, metal ? 'ink' : 'dark', width*.5, h, 0, width-.02, .095, .137);
  piece(pivot, unitBox, 'amber', width * .82, 1.035, 0, .16, .061, .225);
  group.add(pivot);
  return { id: forDoor.id, pivot, yaw };
}

function furniture(batch, fixture) {
  const { x,y,z,w,d,kind,height } = fixture;
  const line = (lx, ly, lz, sw, sh, sd, mat) => batch.box(x+lx, y+ly, z+lz, sw, sh, sd, mat);
  switch (kind) {
    case 'cabinet':
      line(0,height*.5,-d*.485,w,height,.07,'damp');
      for (const shelf of [.08,.58,height-.035]) line(0,shelf,0,w+.06,.065,d+.035,'plywood');
      for (const support of [-1,1]) line(support*w*.469,height*.5,0,.076,height,d+.04,'wood');
      break;
    case 'crate':
    case 'chest': {
      const shell = kind === 'crate' ? 'iron' : 'wood';
      line(0,.085,0,w,.16,d,shell);
      for (const side of [-1,1]) {
        line(side*w*.46,height*.5,0,.078,height,d+.02,shell);
        line(0,height*.5,side*d*.46,w,.96*height,.073,shell);
        line(side*w*.35,height*.51,side*d*.50,.077,height,.028,'dark');
      }
      break;
    }
    case 'shelf':
      for (const h of [.11,height*.46,height]) line(0, h, 0, w, .072, d, 'wood');
      for (const ix of [-1,1]) for (const iz of [-1,1]) {
        line(ix*w*.469, height*.5, iz*d*.43, .10, height, .10, 'dark');
      }
      break;
    case 'bench':
    case 'radio':
      line(0, height-.062, 0, w, .09, d, 'wood');
      for (const ix of [-1,1]) for (const iz of [-1,1]) {
        line(ix*w*.4, height*.43, iz*d*.40, .134, height*.87, .12, 'dark');
      }
      if (kind === 'radio') {
        line(.12, height+.22, -.125, w*.49, .46, d*.60, 'iron');
        line(.21, height+.25, -.13+d*.31, w*.36, .13, .022, 'lantern');
        line(-w*.17, height+.085, .21, w*.16, .06, .19, 'dark');
        line(w*.245, height+.29, -.19, .025, .59, .027, 'iron');
      }
      break;
    case 'cot':
      line(0, height*.6, 0, w, .115, d, 'iron');
      line(0, height*.82, 0, w*.95, .17, d*.93, 'mattress');
      line(w*.32, height+.015, 0, w*.25, .12, d*.70, 'drape');
      for (const e of [-1, 1]) line(e*w*.46, height*.45, 0, .096, height*.90, d, 'iron');
      break;
    case 'basin':
      line(0, height*.43, 0, w*.6, height*.86, d*.75, 'iron');
      line(0, height*.80, 0, w, .17, d, 'iron');
      line(0, height*.91, 0, w*.76, .021, d*.72, 'ink');
      break;
    case 'hull':
      batch.shape(rock, 'damp', x, y + .39, z, w, .84, d);
      for (let k = 0; k < 5; k++) line((k-2)*w*.19, .42, 0, .061, .13, d, 'wood');
      break;
    default:
      for (let i = 0; i < 4; i++) line((i-1.5)*w*.23, .10+i*.09, 0, w*.60, .14, d*.76, i % 2 ? 'damp' : 'dark');
  }
}

export function makeSupply(item) {
  const group = new THREE.Group();
  const batch = new Batch(group);
  const block = (x,y,z,w,h,d,mat,angle = 0) => batch.box(x,y,z,w,h,d,mat,angle);
  switch (item.kind) {
    case 'oil':
      batch.shape(basalt, 'oil', 0,.30,0,.37,.60,.37);
      for (const y of [.13,.46]) batch.shape(basalt, 'ink', 0,y,0,.39,.048,.39);
      batch.shape(stem, 'amber', .088,.615,.008,.061,.047,.061);
      block(0,.38,.18,.14,.16,.028,'trim');
      break;
    case 'board':
      for (let i = 0; i < Math.min(5, item.count); i++) block(0,.045+i*.067,0,1.04,.065,.21,'wood',i*.083);
      break;
    case 'parts':
      block(0,.11,0,.50,.22,.34,'wood');
      block(0,.235,0,.51,.05,.361,'rust');
      for (const x of [-.14,.14]) block(x,.13,.18,.052,.23,.032,'iron');
      break;
    case 'line':
      for (let i = 0; i < 3; i++) batch.shape(hoop, 'cloth', 0,.058+i*.047,0,.32,.32,.32,0,Math.PI/2);
      break;
    case 'chart':
      block(0,.025,0,.35,.047,.29,'trim',-.16);
      block(-.032,.053,.03,.28,.022,.226,'cloth',.18);
      break;
    case 'medical':
      block(0,.105,0,.35,.21,.25,'mattress');
      block(0,.218,0,.037,.018,.15,'rust');
      block(0,.225,0,.14,.024,.037,'rust');
      break;
    default:
      block(0,.073,0,.31,.145,.228,'trim');
      block(0,.15,0,.25,.05,.186,'cloth',.15);
  }
  batch.finish();
  return group;
}

function* interior(group, building) {
  const contents=new THREE.Group(),detail=new THREE.Group(),loot=[];
  group.add(contents);contents.add(detail);
  const batch = new Batch(detail);
  const { x, z, floor, style } = building;
  const fixtures = [];
  const work={operation:'fixture',subject:null};
  // Cut each lining from its actual wall segment so the door and window
  // openings retain their complete clear width. Only the inner face is painted.
  const clinical=building.id.startsWith('quarantine/');
  const industrial=building.id.startsWith('breakwater/');
  for(const wall of building.walls){
    if(Math.abs(wall.y-floor)>.01 || wall.height<.8)continue;
    const alongX=wall.w>wall.d, thin=alongX?wall.d:wall.w;
    const inner=(thin*.5+.016)*Math.sign(alongX?z-wall.z:x-wall.x);
    const cx=wall.x+(alongX?0:inner),cz=wall.z+(alongX?inner:0);
    const height=clinical?1.03:industrial?.83:.91;
    const lining=clinical?'roof':industrial?'iron':'weatherboard';
    batch.box(cx,floor+height*.5,cz,alongX?wall.w:.025,height,alongX?.025:wall.d,lining);
    batch.box(cx,floor+height+.022,cz,alongX?wall.w:.047,.044,alongX?.047:wall.d,clinical?'plaster':'wood');
  }
  work.operation='wall linings';yield work;
  for (const fixture of building.fixtures) {
    work.subject=fixture.id;
    furniture(batch, fixture);
    let cover = null;
    if (['crate','chest','cabinet'].includes(fixture.kind)) {
      const { x,y,z,w,d,height,kind } = fixture;
      cover = new THREE.Group();
      if (kind === 'cabinet') {
        cover.position.set(x-w*.47,y,z+d*.515);
        piece(cover,unitBox,'damp',w*.47,height*.50,0,.93*w,.96*height,.081);
        piece(cover,unitBox,'wood',w*.47,height*.12,.035,.92*w,.10,.025);
        piece(cover,unitBox,'amber',w*.80,height*.59,.066,.113,.052,.087);
      } else {
        cover.position.set(x,y+height,z-d*.46);
        piece(cover,unitBox,kind === 'crate' ? 'iron' : 'wood',0,.015,d*.46,w+.027,.083,d+.04);
        piece(cover,unitBox,'amber',0,-.01,d*.97,.17,.12,.034);
      }
      detail.add(cover);
    }
    work.operation='furniture and hinges';yield work;
    let instrument = null;
    if (fixture.station) {
      const {x,y,z,height} = fixture, top = y+height;
      const lever = fixture.station === 'breaker', crank = fixture.station === 'dynamo';
      const dial = fixture.station === 'selector';
      const panelX = x + (lever || crank || dial ? 0 : .58);
      const front=crank ? -1 : 1;
      batch.box(panelX,top+.23,z,.65,.42,.3,'roof');
      batch.box(panelX,top+.23,z+front*.158,.54,.33,.024,'plaster');
      addInstrumentMarkings(THREE,detail,batch,stem,fixture.station,panelX,top,z,front);
      work.operation='instrument markings';yield work;
      for (const sx of [-.23,.23]) for (const sy of [.11,.35]) {
        batch.box(panelX+sx,top+sy,z+front*.179,.027,.027,.015,'iron');
      }
      const needle = new THREE.Group();
      needle.position.set(panelX,top+.24,z+front*.20);
      needle.rotation.y=crank ? Math.PI : 0;
      if (crank) {
        piece(needle,hoop,'rust',0,0,.03,.44,.44,.44);
        piece(needle,unitBox,'iron',0,0,.03,.41,.035,.038);
        piece(needle,stem,'dark',.15,0,.095,.075,.16,.075).rotation.x = Math.PI/2;
        // Windings and shaft housing sit on a footed base next to the handle.
        batch.box(panelX-.48,top+.046,z,.59,.08,.42,'iron');
        for(let i=0;i<7;i++) batch.shape(basalt,'iron',panelX-.29-i*.054,top+.205,z,.31,.043,.31,0,0,Math.PI/2);
        for(const offset of [-.72,-.26]) batch.box(panelX+offset,top+.13,z,.069,.17,.27,'rust');
      } else {
        piece(needle,unitBox,lever ? 'rust' : 'ink',0,.069,0,lever ? .073 : .017,.16,.031);
        if (lever) piece(needle,unitBox,'dark',0,.13,0,.17,.052,.082);
        for (const ang of [-.88,0,.88]) batch.box(panelX + .133*Math.sin(ang), top+.24+.133*Math.cos(ang), z+.18,.019,.042,.016,'ink',0,0,-ang);
      }
      const indicator = piece(detail,unitBox,'lantern',panelX+.22,top+.31,z+front*.188,.054,.054,.025);
      detail.add(needle);
      instrument = {needle,indicator};
      work.operation='instrument and indicators';yield work;
    }
    const items=[];
    for (const item of fixture.items) {
      const view = makeSupply(item);
      const shelf = fixture.kind === 'cabinet' ? .615 : fixture.kind === 'shelf' ? fixture.height*.46+.04 :
        (fixture.kind === 'chest' || fixture.kind === 'crate') ? fixture.height*.61 : fixture.height+.025;
      view.position.set(item.x,fixture.y+shelf,item.z);
      if (fixture.kind === 'cabinet') view.position.z += fixture.d*.18;
      contents.add(view);
      loot.push(view);
      items.push({item,view});
      work.operation='supply item';work.subject=item.id;yield work;
    }
    if (fixture.key) {
      batch.shape(hoop,'amber',fixture.x,fixture.y+fixture.height+.025,fixture.z+.14,.12,.12,.12,0,Math.PI/2);
      batch.box(fixture.x+.10,fixture.y+fixture.height+.026,fixture.z+.14,.14,.026,.031,'amber');
      batch.box(fixture.x+.155,fixture.y+fixture.height+.026,fixture.z+.163,.039,.026,.069,'amber');
    } else if (fixture.note) {
      batch.box(fixture.x, fixture.y + fixture.height + .025, fixture.z + .09, .33, .036, .23, 'trim', -.17);
    }
    fixtures.push({ fixture, cover, items, instrument });
    work.operation='fixture';work.subject=fixture.id;yield work;
  }
  const beam = floor + building.wallHeight - .21;
  if (style === 'brick' || style === 'house' || style === 'radio') {
    batch.box(x,beam + .15,z,building.w - .2,.10,building.d - .2,style === 'brick' ? 'plaster' : 'damp');
  }
  for (let i = -1; i <= 1; i++) {
    batch.box(x + i * building.w*.26, beam, z, .14, .21, building.d-.39, 'dark');
    const cx=x+i*building.w*.26;
    batch.box(cx,beam-.24,z,.028,.44,.028,'iron');
    batch.shape(stem,'iron',cx,beam-.48,z,.59,.16,.59);
    batch.box(cx,beam-.571,z,.28,.05,.28,'lantern');
  }
  if (style === 'brick') {
    batch.shape(stem,'rust',x+building.w*.44,floor+1.55,z-building.d*.433,.16,3.1,.16);
    batch.box(x,floor+2.73,z-building.d*.425,building.w*.90,.13,.15,'rust');
  }
  yield* batch.flush();
  return {detail:contents,furnishings:detail,fixtures,items:loot};
}

function* building(group, spec) {
  const shell = new THREE.Group();
  group.add(shell);
  const batch = new Batch(shell);
  const { x,z,w,d,floor,style } = spec;
  const [wall, skirting, roofing] = SURFACES[style];
  const foundation = floor - Math.min(.65, floor*.22);
  batch.box(x,(floor + foundation)/2,z,w+.15,floor-foundation,d+.17,skirting);
  const floorFinish=spec.id==='quarantine/wash' ? 'tiled' : style==='fort' || style==='brick' ? 'concrete' : 'damp';
  batch.box(x,floor-.03,z,w,.08,d,floorFinish);
  for (const piece of spec.walls) {
    batch.box(piece.x,piece.y+piece.height/2,piece.z,piece.w,piece.height,piece.d,wall);
  }
  for (const ramp of spec.ramps) rampVisual(batch, ramp, skirting);
  for (const entry of spec.entries) {
    const yaw = ['east','west'].includes(entry.side) ? Math.PI/2 : 0;
    for (const side of [-1,1]) {
      batch.box(entry.x+Math.cos(yaw)*side*entry.width*.52, floor+1.135,
        entry.z-Math.sin(yaw)*side*entry.width*.52, .13, 2.27, .36, skirting, yaw);
    }
    batch.box(entry.x,floor+2.25,entry.z,entry.width+.30,.16,.40,skirting,yaw);
  }
  for (const [sx,sz] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
    batch.box(x+sx*w*.5, floor+spec.wallHeight*.5, z+sz*d*.5,.32,spec.wallHeight,.32,skirting);
  }
  yield 'structure';
  windows(batch, spec);
  northFacade(batch,spec);
  yield 'windows';
  const main = spec.entries.find((door) => door.side !== 'divider');
  if (main) {
    const dx = main.outside.x - main.x, dz = main.outside.z - main.z;
    batch.box(main.x + dx*.24,floor + 2.65,main.z + dz*.24,.18,.20,.18,'lantern');
    batch.box(main.x + dx*.24,floor + 2.78,main.z + dz*.24,.27,.09,.27,'iron');
  }
  roof(shell, batch, spec, roofing);
  yield 'roof';
  yield* batch.flush();
  fixSceneryTransforms(shell);
  yield 'building shell';
  const contents = yield* interior(group, spec);
  const entryways=new THREE.Group();
  group.add(entryways);
  const doors = spec.entries.map((entry) => createDoor(entryways, entry));
  return {spec,shell,...contents,entryways,doors};
}

function* landDecor(group, island) {
  const batch = new Batch(group);
  for (const { x,y,z,kind,size,angle } of island.decor) {
    if (kind === 'tree') {
      const lean=.035+.09*Math.sin(angle*2.7),h=size*4.05;
      // YXZ rotation about the root applies exactly the same tilt to wood and leaves.
      const offset=-Math.sin(lean)*h*.5;
      batch.shape(pineTrunk,'bark',x+offset*Math.cos(angle),y-.07+h*.5*Math.cos(lean),z-offset*Math.sin(angle),
        size*.22,h,size*.23,angle,0,lean);
      batch.shape(spruce,'needles',x,y-.07,z,size,size,size,angle,0,lean);
    } else {
      const volcanic = island.id === 'breakwater';
      batch.shape(volcanic ? basalt : rock, volcanic ? 'basalt' : 'shale', x,y+size*.27,z,
        size*(volcanic ? 1.74 : 1.38),size*(volcanic ? 1.6 : .73),size*1.15,angle,.08,-.12);
    }
    // Grass gathers against existing trunks and the lee of boulders. The
    // island's authored clearances already keep these roots outside buildings.
    const count=island.id==='pine'?4:island.id==='quarantine'?3:1;
    for(let i=0;i<count;i++){
      const direction=angle+i*2.39996,reach=size*(.46+.15*i);
      const px=x+Math.sin(direction)*reach,pz=z+Math.cos(direction)*reach;
      const base=terrainAt(island,px,pz);
      if(base===null||base<.3)continue;
      const scale=.77+.28*Math.sin(angle+i*4.1);
      batch.shape(sedge,'sedge',px,base-.035,pz,scale,scale,scale,direction);
    }
  }
  for (const {x,z,kind} of island.landmarks) {
    const y = terrainAt(island,x,z);
    if (y === null) continue;
    if (kind === 'wall') {
      for (let i=0;i<7;i++) {
        const px = x+(i-3)*.51, pz = z+(i-3)*.29;
        const h = terrainAt(island,px,pz) ?? y;
        batch.box(px,h+.39,pz,.62,.82+Math.sin(i*3.5)*.1,.61,island.id === 'breakwater' ? 'basalt' : 'stone',-.51);
      }
    } else if (kind === 'well') {
      batch.shape(basalt,'stone',x,y+.44,z,1.42,.88,1.42);
      batch.shape(basalt,'ink',x,y+.892,z,1.03,.024,1.03);
    } else if (kind === 'lookout') {
      batch.box(x,y+.06,z,3.65,.12,2.9,'stone');
      for (const t of [-1.72,1.72]) batch.box(x+t,y+.69,z-1.33,.30,1.25,.3,'basalt');
      batch.box(x,y+1.07,z-1.33,3.42,.18,.27,'basalt');
    } else {
      batch.shape(rock,'shale',x,y+.60,z,2.5,1.84,1.74,1.2);
    }
  }
  yield* batch.flush();
}

// Painted direction boards. All lettering on the archipelago shares one atlas.
const legends = [
  'ПРИЧАЛ', 'РЫБНЫЙ САРАЙ', 'ЛОДОЧНЫЙ НАВЕС', 'ДОМ РЫБАКА', 'ПРАЧЕЧНАЯ',
  'ЛАЗАРЕТ', 'РАДИОРУБКА', 'СУХОЙ ДОК', 'ФОРТ', 'СИГНАЛЬНАЯ', 'СКЛАД',
];
let lettering;
function signMaterial() {
  if (lettering) return lettering;
  const atlas = document.createElement('canvas');
  atlas.width = 512; atlas.height = 1024;
  const ctx = atlas.getContext('2d');
  for (const [i,text] of legends.entries()) {
    ctx.fillStyle = '#303d3b';
    ctx.fillRect(0,i*80,512,80);
    ctx.strokeStyle = '#a59b79';
    ctx.lineWidth = 2;
    ctx.strokeRect(7,i*80+7,498,66);
    ctx.fillStyle = '#efe3bc';
    ctx.font = 'bold 43px Georgia, serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text,256,i*80+42,468);
  }
  const map = new THREE.CanvasTexture(atlas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  lettering = new THREE.MeshStandardMaterial({map, roughness:.84});
  return lettering;
}

const placeLabels = {
  fish:1,shed:2,house:3,wash:4,ward:5,radio:6,drydock:7,fort:8,signal:9,store:10,
};

// Shared by all visits to all islands of a seed. Font rasterization and the
// surface palette's first expansion belong to initial scene preparation.
export function prepareIslandPalette() {
  materials();
  signMaterial();
  prepareInstrumentAtlas(THREE);
}

let programSources;
export function islandProgramSources() {
  if(!programSources) {
    const palette=materials();
    programSources=new THREE.Group();
    // Both shipping geometries use position, UV and normal, without vertex
    // colours or morph targets. r160 compiles two sides of transparent foam.
    // These meshes never enter a scene or allocate a buffer for drawing.
    programSources.add(new THREE.InstancedMesh(spruce,palette.needles,0),new THREE.Mesh(spruce,palette.foam));
  }
  return programSources;
}

function wayfinding(group, island, batch) {
  const vertices = [], uvs = [];
  function face(x,y,z,yaw,width,h,legend) {
    const r = Math.cos(yaw), s = Math.sin(yaw);
    for (const [u,v] of [[0,0],[1,0],[0,1],[1,0],[1,1],[0,1]]) {
      vertices.push(x+(u-.5)*width*r, y+(v-.5)*h, z-(u-.5)*width*s);
      uvs.push(.008+.984*u,1-(legend*80+77-v*74)/1024);
    }
  }
  const sideYaw = {north:Math.PI,south:0,east:Math.PI/2,west:-Math.PI/2};
  for (const building of island.buildings) {
    const door = building.entries.find(d => d.side !== 'divider');
    const yaw = sideYaw[door.side], y = building.floor+2.97;
    const dx=Math.sin(yaw),dz=Math.cos(yaw);
    batch.box(door.x+dx*.17,y,door.z+dz*.17,1.94,.37,.11,'dark',yaw);
    face(door.x+dx*.232,y,door.z+dz*.232,yaw,1.85,.29,placeLabels[building.id.split('/')[1]]);
  }
  for (const {x,z,keys} of island.wayposts) {
    const y=terrainAt(island,x,z);
    batch.box(x,y+.9,z,.14,1.85,.14,'wood');
    for (const [index,key] of ['pier',...keys].entries()) {
      const target = key === 'pier' ? island.dock.foot : island.buildings.find(b => b.id.endsWith('/'+key));
      const yaw = -Math.atan2(target.z-z,target.x-x);
      const cx=x+.61*Math.cos(yaw),cz=z-.61*Math.sin(yaw), cy=y+1.67-index*.32;
      batch.box(cx,cy,cz,1.38,.29,.12,'wood',yaw);
      for (const sign of [-1,1]) {
        face(cx+Math.sin(yaw)*.065*sign,cy,cz+Math.cos(yaw)*.065*sign,
          yaw+(sign===1?0:Math.PI),1.31,.252,placeLabels[key]??0);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry,signMaterial());
  mesh.userData.ownGeometry = true;
  group.add(mesh);
}

function* assembleIsland(view,island,nativeArt) {
  const {group,buildings,decor}=view;
  yield* terrain(group, island);
  yield 'terrain';
  yield* trail(group, island);
  yield 'trail';
  group.add(decor);
  yield* landDecor(decor, island);
  yield 'land decor';
  yield* prepareLandSections(THREE,decor,island,{spruce,pineTrunk,sedge,rock,basalt});
  const docking = new Batch(group);
  for (const berth of island.docks) {
    pier(docking, berth);
    yield 'pier';
  }
  wayfinding(group,island,docking);
  yield 'wayfinding';
  yield* docking.flush();
  for(const child of group.children) fixSceneryTransforms(child);
  yield 'docks + wayfinding';
  if(island.id==='abyss'){
    view.awakening=yield* assembleAwakeningView(THREE,group,{create:createArchetypeModel,pose:poseArchetype},island);
  }
  for(const spec of island.buildings) {
    const room=yield* building(group,spec);
    buildings.push(room);
    if(nativeArt) {
      room.nativeArt=nativeArt;
      supplyRoom(THREE,room,spec);
      yield room.supply?.userData.ready;
    }
  }
  yield* prepareIslandVisibility(THREE,island.id,view);
  view.programInputs=yield* indexIslandPrograms(view.group);
}

export function beginIslandView(island,nativeArt) {
  const group=new THREE.Group(),decor=new THREE.Group();
  group.name=island.name;
  group.matrixAutoUpdate=false;
  const view={group,buildings:[],decor};
  return {view,steps:assembleIsland(view,island,nativeArt)};
}

export function makeIslandView(island) {
  const {view,steps}=beginIslandView(island);
  for(const _ of steps) {} // Synchronous construction for offline asset inspection.
  return view;
}

function moveIslandHinge(mesh,axis,target,time,duration,snap) {
  let motion=mesh.userData.hingeMotion;
  if(motion && motion.target===target && mesh.rotation[axis]===target)return;
  if(!motion) {
    mesh.rotation[axis]=target;
    mesh.userData.hingeMotion={start:time,from:target,target};
    return;
  }
  if(snap){
    mesh.rotation[axis]=target;motion.start=time;motion.from=motion.target=target;
    return;
  }
  if(motion.target!==target) {
    motion.start=time;motion.from=mesh.rotation[axis];motion.target=target;
  }
  if(mesh.rotation[axis]===target)return;
  const u=Math.min(1,Math.max(0,(time-motion.start)/duration));
  mesh.rotation[axis]=motion.from+(target-motion.from)*u*u*(3-2*u);
  if(u===1)mesh.rotation[axis]=target;
}

function showPickedSupply(entry,available,opened,expedition,position,time,snap) {
  const mesh=entry.view;
  if(entry.restY===undefined) {
    entry.restY=mesh.position.y;entry.restX=mesh.position.x;entry.restZ=mesh.position.z;
    entry.restTilt=mesh.rotation.z;
  }
  if(snap||available||!opened)entry.pickTime=undefined;
  else if(entry.wasAvailable&&expedition.collected.has(entry.item.id))entry.pickTime=time;
  entry.wasAvailable=available;
  if(entry.pickTime!==undefined) {
    const u=Math.min(1,(time-entry.pickTime)/.19);
    if(u<1) {
      mesh.visible=true;
      mesh.position.x=entry.restX+(position.x-entry.restX)*.12*u;
      mesh.position.z=entry.restZ+(position.z-entry.restZ)*.12*u;
      mesh.position.y=entry.restY+.23*u;
      mesh.rotation.z=entry.restTilt-.14*u;
      return;
    }
    entry.pickTime=undefined;
  }
  mesh.visible=available;
  if(mesh.position.y!==entry.restY){
    mesh.position.set(entry.restX,entry.restY,entry.restZ);
    mesh.rotation.z=entry.restTilt;
  }
}

export function updateIslandView(view, expedition, position) {
  const time=expedition.elapsed;
  if(view.awakening)updateAwakeningView(view.awakening,expedition,position);
  for (const room of view.buildings) {
    const {spec,fixtures,doors}=room;
    supplyRoom(THREE,room,position);
    // The visibility manager chooses geometry per render pass, including the
    // monitor and shadow cameras. Only the animation cadence uses player range.
    const animated=Math.abs(position.x-spec.x)<spec.w*.5+28 && Math.abs(position.z-spec.z)<spec.d*.5+28;
    const dt=time-room.lastAnimationTime;
    const snap=!animated || room.wasAnimated===false || !Number.isFinite(dt) || dt<0 || dt>1;
    if(!animated && room.wasAnimated===false && dt>=0 && dt<.25 &&
       room.openCount===expedition.opened.size && room.lootCount===expedition.collected.size)continue;
    room.wasAnimated=animated;room.lastAnimationTime=time;
    room.openCount=expedition.opened.size;room.lootCount=expedition.collected.size;
    for (const { id,pivot,yaw } of doors) {
      const open=expedition.opened.has(id);
      moveIslandHinge(pivot,'y',yaw+(open ? Math.PI*.57 : 0),time,open ? .34 : .26,snap);
    }
    for (const { fixture, cover, items, instrument } of fixtures) {
      const opened = expedition.opened.has(fixture.id);
      if (instrument) {
        const setting = stationReading(expedition,fixture);
        if(fixture.station==='dynamo'&&setting){
          if(!instrument.powered||snap)instrument.startup=time-(snap?1:0);
          const speed=Math.min(1,(time-instrument.startup)/.74);
          if(!snap)instrument.needle.rotation.z=(instrument.needle.rotation.z-Math.min(dt,.18)*speed*6.2)%(2*Math.PI);
          instrument.powered=true;
        }else{
          instrument.powered=false;
          moveIslandHinge(instrument.needle,'z',.85-setting*(fixture.station==='selector'?.85:1.65),time,.22,snap);
        }
        instrument.indicator.visible = setting > 0;
      }
      if (cover) {
        const axis = fixture.kind === 'cabinet' ? 'y' : 'x';
        moveIslandHinge(cover,axis,opened ? -1.34 : 0,time,opened ? .31 : .22,snap);
      }
      for (const entry of items)showPickedSupply(entry,opened&&expedition.resourceAvailable(entry.item),opened,expedition,position,time,snap);
    }
  }
}

export function disposeIslandView(group) {
  group.traverse((object) => {
    object.userData.retired=true;
    if (object.userData.ownGeometry) object.geometry.dispose();
    if (object.isInstancedMesh) object.dispose();
  });
}

export function retireIslandView(view) {
  for(const room of view.buildings)room.detail.userData.retired=true;
  return releaseNodes(view.group);
}

function* releaseNodes(group) {
  const nodes=[group];
  let count=0;
  while(nodes.length) {
    const node=nodes.pop();
    nodes.push(...node.children);
    node.userData.retired=true;
    if(node.userData.ownGeometry)node.geometry.dispose();
    if(node.isInstancedMesh)node.dispose();
    if(++count%24===0)yield;
  }
}
