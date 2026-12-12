import { renderSurfaceTile } from './stylized-surfaces.js';
import { packedTile } from './surface-pack.js';

const fract = (x) => x - Math.floor(x);
const blend = (a, b, t) => a + (b - a) * t;


function hash(x, y) {
  const n = Math.imul(x + 19, 374761393) ^ Math.imul(y + 137, 668265263);
  return ((Math.imul(n ^ (n >>> 13), 1274126177) >>> 0) / 4294967296);
}

function noise(u, v, nx, ny = nx) {
  const x = fract(u) * nx, y = fract(v) * ny;
  const i = Math.floor(x), j = Math.floor(y);
  const a = x - i, b = y - j;
  const t = a * a * (3 - 2 * a), s = b * b * (3 - 2 * b);
  return blend(
    blend(hash(i, j), hash((i + 1) % nx, j), t),
    blend(hash(i, (j + 1) % ny), hash((i + 1) % nx, (j + 1) % ny), t), s,
  );
}

function map(THREE, data, width, height, color = false, anisotropy = 4) {
  const texture = new THREE.DataTexture(data, width, height);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createSurfaceMaps(THREE, family, variant = 'default') {
  const {color, normal, finish, size, roughness, metalness, strength} = packedTile(family,variant) ?? renderSurfaceTile(family,variant);
  return {
    color: map(THREE, color, size, size, true),
    // Broad masks can use trilinear filtering. Reserve grazing-angle taps for the grain.
    finish: finish ? map(THREE,finish,size,size,false,1) : null,
    normal: normal ? map(THREE, normal, size, size, false, 2) : null,
    roughness, metalness, strength,
  };
}

export function createWeatherMaps(THREE) {
  const size = 256;
  const density = new Uint8Array(size * size * 4);
  const water = new Uint8Array(density.length);
  const cells=16, sites=[];
  for(let y=0;y<cells;y++) for(let x=0;x<cells;x++) {
    sites.push([.15+.7*hash(x+41,y),.15+.7*hash(x,y+47)]);
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = (y * size + x) * 4;
    density[i] = 255 * (.74 * noise(u,v,5,7) + .26 * noise(u,v,15,19));
    density[i+1] = 255 * Math.min(1, .16 + .71 * noise(u,v,11,13) + .36 * noise(u,v,27,25));
    density[i+2] = 255 * noise(u,v,8,9);
    // Fine cloud breaks in the unused alpha channel. All frequencies close
    // on the tile, including the distortion, so drifting banks have no seam.
    const wx=u+.047*noise(u,v,6,9), wy=v+.035*noise(u,v,8,5);
    density[i+3]=255*(.45*noise(wx,wy,21,24)+.34*noise(wx,wy,45,57)+.21*noise(wx,wy,97,103));
    const phase = 2*Math.PI*(u*2+v*5+.89*noise(u,v,3,5)+.28*noise(u,v,9,7));
    const second = 2*Math.PI*(u*4-v*3+.52*noise(u,v,4,3));
    // Short, oblique wave trains ride the larger swell. Keep the two
    // slope channels centred, so distant mip levels converge to flat water.
    const ripples=2*Math.PI*(u*11+v*24+1.6*noise(u,v,6,8)+.53*noise(u,v,15,19));
    const facets=2*Math.PI*(u*37-v*13+1.9*noise(u,v,13,16));
    const fine=noise(u,v,83,97)-.5;
    water[i] = 128+29*Math.sin(phase)+19*Math.sin(second)+14*Math.sin(ripples)+26*Math.sin(facets)+36*fine;
    water[i+1] = 128+37*Math.sin(phase)-16*Math.sin(second)+31*Math.sin(ripples)-11*Math.sin(facets)-37*fine;
    // Ocean reads normal XY only. Pack cellular foam edges and distance from a
    // droplet centre alongside those normals in the existing repeating tile.
    const px=(u+.040*(noise(u,v,7,5)-.5))*cells;
    const py=(v+.052*(noise(u,v,5,8)-.5))*cells;
    const cx=Math.floor(px),cy=Math.floor(py);
    let nearest=Infinity,secondNearest=Infinity;
    for(let oy=-1;oy<=1;oy++) for(let ox=-1;ox<=1;ox++) {
      const sx=cx+ox,sy=cy+oy;
      const site=sites[((sy+cells)%cells)*cells+(sx+cells)%cells];
      const dx=sx+site[0]-px,dy=sy+site[1]-py,distance=dx*dx+dy*dy;
      if(distance<nearest) { secondNearest=nearest;nearest=distance; }
      else if(distance<secondNearest) secondNearest=distance;
    }
    const radial=Math.sqrt(nearest);
    const separation=Math.sqrt(secondNearest)-radial;
    const breakUp=noise(u+.17,v-.12,19,23);
    const creamer=Math.min(1,Math.max(0,(breakUp-.51)*4.5));
    const fringe=Math.max(0,1-separation*9);
    const bubble=Math.max(0,1-radial*(4.4+3.1*breakUp));
    water[i+2]=255*Math.min(1,creamer*(.28+.58*fringe)+bubble*(.12+.68*breakUp));
    water[i+3]=255*Math.min(1,radial);
  }
  // The ocean shader already fades high frequencies by their projected
  // footprint. Limit filtering on these frequently sampled noise fields.
  return { density: map(THREE,density,size,size,false,1), water: map(THREE,water,size,size,false,2) };
}

export function createCoastalReflection(THREE, strength) {
  const width = 128, height = 64, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const v = (y + .5) / height, u = x / width, i = (y * width + x) * 4;
    const horizon = Math.exp(-80 * (v - .53) ** 2);
    const clouds = noise(u, v, 7, 5) * .55 + noise(u, v, 19, 11) * .45;
    const sky = v > .5 ? .27 + .41 * horizon + .16 * clouds : .105 + .36 * horizon;
    data[i] = Math.round(255 * strength * sky * .92);
    data[i+1] = Math.round(255 * strength * sky);
    data[i+2] = Math.round(255 * strength * sky * 1.13);
    data[i+3] = 255;
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
