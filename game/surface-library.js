// Surface maps are shared. Object-owned materials can bind the same maps without owning them.
const surfaces = new Map();
const waiting = new Map();
const shared = new WeakMap();
const sharedMaterials = new WeakSet();
let factory;
const exposed = new Map();
let rainfall = 0;
export const coastalRain={value:0};

// Only explicitly exposed finishes take on rain. Shared indoor timber keeps
// its dry response. Changes affect standard material uniforms, not programs.
export function exposeToRain(material, wetRoughness) {
  if (!material.isMeshStandardMaterial || exposed.has(material)) return material;
  const record={dry:material.roughness,wet:wetRoughness};
  exposed.set(material,record);
  material.roughness=record.dry+(record.wet-record.dry)*rainfall;
  material.addEventListener('dispose',()=>exposed.delete(material));
  return material;
}

export function setCoastalWetness(amount) {
  const next=Number.isFinite(amount)?Math.min(1,Math.max(0,amount)):0;
  if (Math.abs(next-rainfall)<.009 && next!==0 && next!==1 || next===rainfall) return;
  rainfall=coastalRain.value=next;
  for (const [material,{dry,wet}] of exposed) material.roughness=dry+(wet-dry)*rainfall;
}

function apply(material, {color, normal, finish, roughness, metalness, strength}) {
  material.map = color;
  material.normalMap = normal;
  material.bumpMap = null;
  material.normalScale?.setScalar(strength);
  // The tower has its own UV1 occlusion atlas. Do not overwrite it on rebind.
  if(material.isMeshStandardMaterial){
    material.roughnessMap=finish??null;
    material.metalnessMap=metalness>0 && finish ? finish : null;
  }
  if ('roughness' in material) {
    const record=exposed.get(material);
    if(record)record.dry=roughness;
    material.roughness=record?roughness+(record.wet-roughness)*rainfall:roughness;
  }
  if ('metalness' in material) material.metalness = metalness;
  material.needsUpdate = true;
}

const surfaceKey = (family, variant) => family + '/' + variant;

export function surfaceMaps(family, variant = 'default') {
  const key = surfaceKey(family, variant);
  if (!surfaces.has(key) && factory) surfaces.set(key, factory(family, variant));
  return surfaces.get(key);
}

export function setSurfaceFactory(create) {
  if (factory) return;
  factory = create;
  for (const materials of waiting.values()) {
    for (const material of materials) {
      material.removeEventListener('dispose', forgetPending);
      const {surfaceFamily, surfaceVariant} = material.userData;
      apply(material, surfaceMaps(surfaceFamily, surfaceVariant));
    }
  }
  waiting.clear();
}

function forgetPending({target}) {
  const {surfaceFamily, surfaceVariant} = target.userData;
  waiting.get(surfaceKey(surfaceFamily, surfaceVariant))?.delete(target);
  target.removeEventListener('dispose', forgetPending);
}

export function bindSurface(material, family, slot, variant = 'default') {
  forgetPending({target:material});
  if (slot) material.userData.surfaceSlot = slot;
  material.userData.surfaceFamily = family;
  material.userData.surfaceVariant = variant;
  const maps = surfaceMaps(family, variant);
  if (maps) apply(material, maps);
  else {
    const key = surfaceKey(family, variant);
    if (!waiting.has(key)) waiting.set(key, new Set());
    waiting.get(key).add(material);
    material.addEventListener('dispose', forgetPending);
  }
  return material;
}

// Shared materials are for static opaque surfaces. Keep cloned variants with the object
// if the renderer changes opacity, color or shader hooks during play.
export function getSurfaceMaterial(THREE, family, options = {}) {
  const {variant = 'default', color = '#ffffff', flatShading = false,
    side = THREE.FrontSide, standard = false, vertexColors = false} = options;
  if (!shared.has(THREE)) shared.set(THREE, new Map());
  const materials = shared.get(THREE);
  const key = JSON.stringify([family, variant, color, flatShading, side, standard, vertexColors]);
  if (!materials.has(key)) {
    const Material = standard ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial;
    const material = new Material({color, flatShading, side, vertexColors});
    sharedMaterials.add(material);
    materials.set(key, bindSurface(material, family, undefined, variant));
  }
  return materials.get(key);
}

export function isSharedSurface(material) { return sharedMaterials.has(material); }

// Pigment and wear vary independently of the shared tile. A finish consumes
// texture storage only on first use; adjacent fixtures can reuse the material.
export const surfaceFinishes=Object.freeze({
  'light-timber':['oak','#ffead4'], 'dark-timber':['oak','#887463'],
  'old-boards':['deck','#bdada1','weathered'], 'painted-boards':['painted-board','#a8b7b0'],
  'marine-timber':['oak','#abada1','weathered'], plywood:['veneer','#dac8ac'],
  'structural-timber':['oak','#c2ad8d'], 'worn-furniture':['oak','#cfb99c','weathered'],
  steel:['iron','#b0c1c8'], 'painted-steel':['enamel','#93aaa1'], 'matte-metal':['iron','#afb4ae'],
  'worn-metal':['iron','#aca598','weathered'], 'rusty-metal':['iron','#bc9276','weathered'],
  'metal-panel':['hull','#a3afad'], 'corrugated-metal':['corrugation','#9ba89e'],
  concrete:['dressed','#c3c4b8'], brick:['brick','#cfaf9d'], stone:['masonry','#d0d4c9'],
  plaster:['plaster','#dcd9c8'], 'ceramic-tile':['ceramic','#d3d9ce'],
  'stone-floor':['flags','#d3d0bd'], roofing:['slate','#82948a'], 'painted-wall':['plaster','#a6b8af'],
  sand:['scree','#d4c3a1'], soil:['ground','#97836d'], grass:['foliage','#a1b394'],
  rock:['ledge','#bac2bd'], mud:['ground','#827967','weathered'], pebbles:['scree','#adb1aa'],
  bark:['bark','#bda78d'], fabric:['cloth','#b6aa98'], rubber:['pitch','#605d57'],
  plastic:['enamel','#a2aaa0'], leather:['leather','#aa967d'], paper:['paper','#eadfc2'],
  glass:['glass','#bdd3ce'], markings:['ink','#e4d7b6'], 'warning-stripes':['hazard','#eee1bb'],
});

export function getFinishMaterial(THREE,id) {
  const finish=surfaceFinishes[id];
  if (!finish) throw Error('Unknown surface finish: '+id);
  const [family,color,variant='default']=finish;
  return getSurfaceMaterial(THREE,family,{color,variant});
}

export const weatherDensity = {value:null};
const densityReady = {value:0};
export function publishWeather(texture) { weatherDensity.value=texture; densityReady.value=texture ? 1 : 0; }

// Keep the original opacity envelope and simulation. The same density field breaks
// up surf, spray and fog; the red, green and blue channels describe different scales.
export function bindEffect(material, slot, kind='mist') {
  material.userData.surfaceSlot=slot;
  material.userData.surfaceFamily='weather-density';
  const channel=(kind==='foam'||kind==='shore')?'g':(kind==='light'||kind==='beam')?'b':'r';
  const strength=kind==='light'?.24:kind==='foam'?.72:kind==='beam'?.14:.46;
  const scale=kind==='water'?.48:kind==='light'?1.62:kind==='beam'?.32:1.13;
  material.onBeforeCompile=shader=>{
    shader.uniforms.uSurfaceDensity=weatherDensity;
    shader.uniforms.uDensityReady=densityReady;
    shader.vertexShader=shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDensityUV;')
      .replace('void main() {', 'void main() {\n vDensityUV=vec2(position.x+.43*position.y,position.z+.87*position.y);');
    if(kind==='shore'){
      shader.vertexShader=shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFoamBand;')
        .replace('void main() {', 'void main() {\n vFoamBand=uv;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFoamBand;');
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec2 vDensityUV; uniform sampler2D uSurfaceDensity; uniform float uDensityReady;')
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        {
          float grain=.5;
          if (uDensityReady>.5) grain=texture2D(uSurfaceDensity,vDensityUV*${scale.toFixed(2)}).${channel};
          ${kind==='shore'?`float center=.47+.12*(grain-.5);
          float sheet=1.-smoothstep(.06,.42,abs(vFoamBand.y-center));
          float ends=smoothstep(0.,.16,vFoamBand.x)*(1.-smoothstep(.84,1.,vFoamBand.x));
          diffuseColor.a*=sheet*ends*smoothstep(.22,.80,grain);`:''}
          if (uDensityReady>.5) {
            #ifdef OPAQUE
              diffuseColor.rgb*=.84+.23*grain;
            #endif
            diffuseColor.a*=mix(1.0,.22+.95*grain,${strength.toFixed(2)});
          }
        }`);
  };
  material.customProgramCacheKey=()=> 'coastal-density-'+kind;
  return material;
}

export function surfaceAvailable(family, variant = 'default') { return surfaces.has(surfaceKey(family, variant)); }
