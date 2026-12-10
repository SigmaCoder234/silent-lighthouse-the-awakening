import { SurfaceTextureBudget } from './texture-budget.js';

// Material substitution is confined to the renderer draw boundary. Game logic,
// animation and streaming continue to own their original materials. Three r160
// uses renderBufferDirect for normal geometry, instancing and shadow passes.
export class ShaderManager {
  constructor(three, renderer) {
    this.three = three;
    this.renderer = renderer;
    this.variants = new WeakMap();
    this.maps = new WeakMap();
    this.textures = new SurfaceTextureBudget();
    this.textureLimit = Infinity;
    this.anisotropy = 'auto';
    this.originalDraw = renderer.renderBufferDirect.bind(renderer);
    this.uniforms = {
      shoreAmbient:{value:1}, shoreLamp:{value:new three.Vector3()}, shoreBeam:{value:new three.Vector3()},
      shoreBoat:{value:new three.Vector3()}, shoreBow:{value:new three.Vector3()}, shoreStrength:{value:new three.Vector2()},
    };
    renderer.renderBufferDirect = (camera,scene,geometry,source,object,group) =>
      this.originalDraw(camera,scene,geometry,this.material(source),object,group);
  }

  updateLights(r,world,expedition) {
    const u = this.uniforms;
    const night=r.environment.night??0;
    u.shoreAmbient.value = (.96-.74*night) * (r.exposure ?? 1);
    u.shoreLamp.value.copy(r.spot.position);
    u.shoreBeam.value.set(Math.cos(world.beam.angle),-.035,Math.sin(world.beam.angle));
    const boat = expedition?.boat;
    if (boat) {
      u.shoreBoat.value.set(boat.x,.9,boat.z);
      u.shoreBow.value.set(Math.sin(boat.heading),-.04,Math.cos(boat.heading));
    }
    u.shoreStrength.value.set(world.beam.lampOn ? night : 0, boat?.lightOn ? 1 : 0);
  }

  tuneTexture(map) {
    if (!map || !map.isTexture) return;
    this.textures.apply(map,this.textureLimit);
    if (!this.maps.has(map)) this.maps.set(map,map.anisotropy);
    const next = this.anisotropy === 'auto' ? this.maps.get(map) : Math.min(Number(this.anisotropy),this.maxAnisotropy);
    if (map.anisotropy !== next) { map.anisotropy = next; map.needsUpdate = true; }
  }

  material(source) {
    const opts = this.options;
    if (!source || !opts) return source;
    this.tuneTexture(source.map);
    if (opts.normals) this.tuneTexture(source.normalMap);
    if (opts.shading==='standard') {
      if (source.roughnessMap) this.tuneTexture(source.roughnessMap);
      if (source.metalnessMap && source.metalnessMap!==source.roughnessMap) this.tuneTexture(source.metalnessMap);
      if (source.aoMap && source.aoMap!==source.roughnessMap) this.tuneTexture(source.aoMap);
      if (source.emissiveMap) this.tuneTexture(source.emissiveMap);
    }
    if (!source.isMeshStandardMaterial && !source.isMeshPhongMaterial && !source.isMeshLambertMaterial) return source;
    const mode = opts.shading === 'basic' ? 'unlit' : opts.shading === 'diffuse' ? 'diffuse' :
      !opts.normals && source.normalMap ? 'flat' : null;
    if (!mode) return source;
    let variants = this.variants.get(source);
    if (!variants) {
      variants = new Map();
      this.variants.set(source,variants);
      source.addEventListener('dispose',() => {
        variants.forEach(m => m.dispose());
        variants.clear();
      });
    }
    let material = variants.get(mode);
    if (!material) {
      material = this.makeVariant(source,mode);
      variants.set(mode,material);
    }
    material.opacity = source.opacity;
    material.side = source.side;
    material.visible = source.visible;
    if (material.map !== source.map) { material.map = source.map; material.needsUpdate = true; }
    if (mode==='flat' && source.isMeshStandardMaterial) {
      material.roughness=source.roughness;
      material.metalness=source.metalness;
    }
    material.color.copy(source.color);
    if (source.emissive) {
      if (mode === 'unlit') {
        material.color.r += source.emissive.r * source.emissiveIntensity;
        material.color.g += source.emissive.g * source.emissiveIntensity;
        material.color.b += source.emissive.b * source.emissiveIntensity;
      }
      if (material.emissive) {
        material.emissive.copy(source.emissive);
        material.emissiveIntensity = source.emissiveIntensity;
      }
    }
    return material;
  }

  makeVariant(source, mode) {
    if (mode === 'flat') {
      const m = source.clone();
      m.normalMap = null;
      m.onBeforeCompile = source.onBeforeCompile;
      m.customProgramCacheKey = () => source.customProgramCacheKey() + '/no-normal';
      return m;
    }
    const parameters = {};
    for (const key of ['color','map','alphaMap','transparent','opacity','alphaTest','side','vertexColors',
      'depthTest','depthWrite','fog','blending','polygonOffset','polygonOffsetFactor','polygonOffsetUnits','toneMapped']) {
      if (source[key] !== undefined) parameters[key] = source[key];
    }
    if (mode === 'diffuse') return new this.three.MeshLambertMaterial(parameters);
    const m = new this.three.MeshBasicMaterial(parameters);
    m.customProgramCacheKey = () => 'shore-basic-light-v2';
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms,this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>',`#include <common>
        uniform float shoreAmbient; uniform vec3 shoreLamp, shoreBeam, shoreBoat, shoreBow;
        uniform vec2 shoreStrength; varying vec3 shoreLight;
        float beamLevel(vec3 delta, vec3 direction,float reach){
          float dist=length(delta);
          return smoothstep(.84,.96,dot(delta/max(.001,dist),direction))*(1.-smoothstep(1.,reach,dist));
        }`).replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
        #if !defined(USE_ENVMAP) && !defined(USE_SKINNING)
          #include <beginnormal_vertex>
          #include <morphnormal_vertex>
          #include <defaultnormal_vertex>
        #endif
        vec4 shoreP=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          shoreP=instanceMatrix*shoreP;
        #endif
        shoreP=modelMatrix*shoreP;
        float light=shoreStrength.x*beamLevel(shoreP.xyz-shoreLamp,shoreBeam,66.)
                   +shoreStrength.y*beamLevel(shoreP.xyz-shoreBoat,shoreBow,30.);
        vec3 shoreSun=mat3(viewMatrix)*normalize(vec3(-.6,.8,.25));
        float face=.68+.28*max(0.,dot(normalize(transformedNormal),shoreSun));
        shoreLight=vec3(shoreAmbient*face)+light*vec3(.98,.82,.59);`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 shoreLight;')
        .replace('#include <opaque_fragment>','outgoingLight *= shoreLight;\n#include <opaque_fragment>');
    };
    return m;
  }
}
