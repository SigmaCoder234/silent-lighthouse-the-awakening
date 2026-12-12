import { weatherDensity, exposeToRain, coastalRain } from './surface-library.js';

// Procedural surface upgrades shared by the tower, island and props.
// - height -> tangent-space normal maps
// - world-space weathering injected into MeshStandardMaterial:
//   moss, salt bloom, wet base, rust.

const bakedNormals = new WeakMap();

function wrap(value, size) {
  return ((value % size) + size) % size;
}

export function heightToNormal(THREE_REF, texture, strength = 2.2) {
  const image = texture?.image;
  if (!image?.data || !image.width || !image.height) return null;
  const { width, height } = image;
  const src = image.data;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const l = src[(y * width + wrap(x - 1, width)) * 4] / 255;
      const r = src[(y * width + wrap(x + 1, width)) * 4] / 255;
      const u = src[(wrap(y - 1, height) * width + x) * 4] / 255;
      const d = src[(wrap(y + 1, height) * width + x) * 4] / 255;
      let nx = (l - r) * strength;
      let ny = (u - d) * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const result = new THREE_REF.DataTexture(data, width, height, THREE_REF.RGBAFormat);
  result.wrapS = result.wrapT = THREE_REF.RepeatWrapping;
  result.magFilter = THREE_REF.LinearFilter;
  result.minFilter = THREE_REF.LinearMipmapLinearFilter;
  result.generateMipmaps = true;
  result.anisotropy = 4;
  result.needsUpdate = true;
  return result;
}

export function upgradeSurfaceMaterials(THREE_REF, library) {
  if (!library) return library;
  for (const material of Object.values(library)) {
    if (!material?.isMeshStandardMaterial || material.userData.normalUpgraded) continue;
    material.userData.normalUpgraded = true;
    if (material.bumpMap && !material.normalMap) {
      const height = material.bumpMap;
      if (!bakedNormals.has(height)) bakedNormals.set(height, heightToNormal(THREE_REF, height, 1.85));
      const normal = bakedNormals.get(height);
      if (normal) {
        material.normalMap = normal;
        material.normalScale.setScalar(Math.min(1, material.bumpScale * 15));
      }
    }
    material.envMapIntensity = 0.85;
    material.needsUpdate = true;
  }
  return library;
}

const WEATHER_VARYINGS = /* glsl */`
varying vec3 vWPos;
varying vec3 vWNormal;
`;

const WEATHER_PARS = /* glsl */`
${WEATHER_VARYINGS}
uniform float uMossAmount;
uniform float uSaltAmount;
uniform float uWetAmount,uRainFilm;
uniform float uRustAmount;

uniform sampler2D uWeatherDensity;
`;

const WEATHER_COLOR = /* glsl */`
  float wUp = clamp(vWNormal.y, 0.0, 1.0);
  vec3 weather = texture2D(uWeatherDensity, vWPos.xz * .142 + vec2(.11, -.079) * vWPos.y).rgb;
  float wMoss = smoothstep(0.43, 0.70, weather.r) * (1.0 - smoothstep(4.5, 8.4, vWPos.y))
    * (0.35 + 0.65 * smoothstep(0.15, 0.75, wUp)) * uMossAmount;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.61, 0.78, 0.43), wMoss * 0.78);


  float wSalt = smoothstep(0.58, 0.92, weather.g) * uSaltAmount
    * smoothstep(4.4, 10.5, vWPos.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.48, 0.40), wSalt * 0.20);

  float wWet = (1.0 - smoothstep(0.3, 3.0, vWPos.y)) * uWetAmount;
  float puddle=smoothstep(.35,.68,weather.g*.65+weather.b*.35)*wUp;
  wWet=clamp(wWet+uWetAmount*uRainFilm*(.32+.94*puddle),0.,1.);
  diffuseColor.rgb *= 1.0 - wWet * (.29+.23*puddle);


  float wRust = smoothstep(0.52, 0.86, weather.b) * uRustAmount;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.29, 0.125, 0.048), wRust * 0.66);
`;

const WEATHER_ROUGH = /* glsl */`
  roughnessFactor = mix(roughnessFactor, 0.96, wMoss * 0.75);
  roughnessFactor *= 1.-wWet*(.16+.48*puddle);
  roughnessFactor = mix(roughnessFactor, 0.84, wRust * 0.55);
`;

export function applyWeathering(material, options = {}) {
  if (!material?.isMeshStandardMaterial) return material;
  const rainFinish={roof:.34,'pier-deck':.36,shore:.45,plinth:.46,path:.50}[options.key];
  if(rainFinish!==undefined)exposeToRain(material,rainFinish);
  const settings = {
    moss: options.moss ?? 0.0,
    salt: options.salt ?? 0.0,
    wet: options.wet ?? 0.0,
    rust: options.rust ?? 0.0,

  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWeatherDensity = weatherDensity;
    shader.uniforms.uRainFilm = rainFinish===undefined ? {value:0} : coastalRain;
    shader.uniforms.uMossAmount = { value: settings.moss };
    shader.uniforms.uSaltAmount = { value: settings.salt };
    shader.uniforms.uWetAmount = { value: settings.wet };
    shader.uniforms.uRustAmount = { value: settings.rust };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WEATHER_VARYINGS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec4 weatherPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    weatherPosition = instanceMatrix * weatherPosition;
  #endif
  vWPos = (modelMatrix * weatherPosition).xyz;
  vWNormal = inverseTransformDirection(transformedNormal, viewMatrix);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WEATHER_PARS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${WEATHER_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${WEATHER_ROUGH}`);
  };
  material.customProgramCacheKey = () => 'coastal-weather';
  material.needsUpdate = true;
  return material;
}

// A soft radial texture used for contact shadows, glows and foam sprites.
export function makeRadialTexture(THREE_REF, size = 128, inner = 0.0, power = 1.6) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = (x + 0.5) / size * 2 - 1;
      const dy = (y + 0.5) / size * 2 - 1;
      const r = Math.min(1, Math.hypot(dx, dy));
      const a = Math.pow(Math.max(0, 1 - r), power);
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.max(inner, a));
    }
  }
  const texture = new THREE_REF.DataTexture(data, size, size, THREE_REF.RGBAFormat);
  texture.magFilter = THREE_REF.LinearFilter;
  texture.minFilter = THREE_REF.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Crossed alpha-tested grass tufts; cheap and wind-animated.
export function makeGrassTexture(THREE_REF, size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const blades = 22;
  for (let i = 0; i < blades; i++) {
    const baseX = size * (0.12 + 0.76 * ((i * 37) % 100) / 100);
    const height = size * (0.42 + 0.5 * ((i * 53) % 100) / 100);
    const lean = (i % 2 ? 1 : -1) * size * (0.04 + 0.13 * ((i * 71) % 100) / 100);
    const width = 1.5 + (i % 3) * 0.9;
    const grad = ctx.createLinearGradient(0, size, 0, size - height);
    const tone = 52 + (i * 17) % 40;
    grad.addColorStop(0, `rgb(${tone - 12},${tone + 12},${tone - 26})`);
    grad.addColorStop(0.6, `rgb(${tone + 8},${tone + 26},${tone - 18})`);
    grad.addColorStop(1, `rgb(${tone + 34},${tone + 46},${tone - 4})`);
    ctx.strokeStyle = grad;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, size);
    ctx.quadraticCurveTo(baseX + lean * 0.4, size - height * 0.55, baseX + lean, size - height);
    ctx.stroke();
  }
  const texture = new THREE_REF.CanvasTexture(canvas);
  texture.colorSpace = THREE_REF.SRGBColorSpace;
  texture.magFilter = THREE_REF.LinearFilter;
  texture.minFilter = THREE_REF.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  return texture;
}
