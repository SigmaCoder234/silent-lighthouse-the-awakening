// Cinematic post-processing for Silent Lighthouse.
// HDR scene -> bright pass -> 4-level separable bloom -> ACES + grade + vignette.
// Written without three/examples so the project keeps its single vendored module.

import * as THREE from 'three';
import { shaftFunctions, shaftUniforms } from './marine-shaft.js';

const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BRIGHT_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform float uThreshold;
uniform float uKnee;

void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 0.0001);
  float contrib = max(soft, l - uThreshold) / max(l, 0.0001);
  gl_FragColor = vec4(c * contrib, 1.0);
}
`;

const BLUR_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uDirection;

void main() {
  vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
  vec2 o1 = uDirection * 1.3846153846;
  vec2 o2 = uDirection * 3.2307692308;
  sum += (texture2D(tDiffuse, vUv + o1).rgb + texture2D(tDiffuse, vUv - o1).rgb) * 0.3162162162;
  sum += (texture2D(tDiffuse, vUv + o2).rgb + texture2D(tDiffuse, vUv - o2).rgb) * 0.0702702703;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// Edge-directed reconstruction in the scene buffer. The luminance bounds keep
// a bright sliver of rigging from bleeding over an unrelated dark surface.
const EDGE_AA = /* glsl */`
float edgeLuma(vec3 x) { return sqrt(max(0.0,dot(x,vec3(.2126,.7152,.0722)))); }
vec3 fxaa(sampler2D source, vec2 uv, vec2 stepUV, vec3 centre) {
  float nw=edgeLuma(texture2D(source,uv+vec2(-1.,1.)*stepUV).rgb);
  float ne=edgeLuma(texture2D(source,uv+stepUV).rgb);
  float sw=edgeLuma(texture2D(source,uv-stepUV).rgb);
  float se=edgeLuma(texture2D(source,uv+vec2(1.,-1.)*stepUV).rgb);
  float c=edgeLuma(centre),lo=min(c,min(min(nw,ne),min(sw,se))),hi=max(c,max(max(nw,ne),max(sw,se)));
  if(hi-lo<max(.04,hi*.12))return centre;
  vec2 dir=vec2(sw+se-nw-ne,nw+sw-ne-se);
  float reduce=max((nw+ne+sw+se)*.03125,.0078);
  dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-6.),vec2(6.))*stepUV;
  vec3 a=.5*(texture2D(source,uv-dir/6.).rgb+texture2D(source,uv+dir/6.).rgb);
  vec3 b=.5*a+.25*(texture2D(source,uv-dir*.5).rgb+texture2D(source,uv+dir*.5).rgb);
  float l=edgeLuma(b); return l<lo||l>hi?a:b;
}
`;

const COMPOSITE_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;

uniform sampler2D tScene;
uniform vec3 uBeamRadiance;
${shaftFunctions}
uniform sampler2D tBloom0;
uniform sampler2D tBloom1;
uniform sampler2D tBloom2;
uniform sampler2D tBloom3;
uniform vec2 uResolution;
uniform float uExposure;
uniform float uBloom;
uniform float uVignette;
uniform float uSaturation;
uniform float uContrast;
uniform float uLift;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uNight;
uniform float uDamage;
uniform float uInterior;
uniform sampler2D tDepth;
uniform mat4 uInverseProjection;
uniform mat4 uCameraWorld;
uniform float uNear;
uniform float uFar;
uniform float uAtmosphere;
uniform float uAO;
uniform vec3 uFogTint;
uniform float uClock;
uniform float uGrade;
uniform float uTone;
uniform float uFxaa;
uniform float uMotion;
uniform float uFocus;
uniform float uStorm;
uniform float uWindowStrength;
uniform vec3 uWindowCentre,uWindowDirection,uWindowColor;
uniform vec2 uWindowNormal;
uniform mat4 uPreviousViewProjection;
#include <tonemapping_pars_fragment>
${EDGE_AA}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float eyeDepth(float depth) {
  return uNear * uFar / max(0.00001, uFar - depth * (uFar - uNear));
}

float nearbyOcclusion(vec2 uv, float depth) {
  float size = clamp(51.0 / depth, 2.5, 19.0);
  float blocked = 0.0;
  const float turn = 2.39996323;
  float rotation = hash12(floor(gl_FragCoord.xy / 3.0)) * 6.2831853;
  vec2 direction = vec2(cos(rotation + turn), sin(rotation + turn));
  const mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  for (int i = 0; i < 12; i++) {
    if (i >= int(uAO)) break;
    float index = float(i) + 1.0;
    vec2 offset = direction * size * (.26 + .74 * index / uAO) / uResolution;
    float gap = depth - eyeDepth(texture2D(tDepth, uv + offset).r);
    blocked += smoothstep(.035, .14, gap) * (1.0 - smoothstep(.18, .61, gap));
    direction = spin * direction;
  }
  return 1.0 - .48 * blocked / max(1.0, uAO);
}

vec3 viewPosition(vec2 uv,float z) {
  vec4 p=uInverseProjection*vec4(uv*2.-1.,z*2.-1.,1.);
  return p.xyz/p.w;
}

// Transform the eye ray into the real window's aperture coordinates and
// integrate only up to the nearest opaque depth. The shaft ends inside the
// room, and the window mullion removes light from the centre of the bundle.
vec3 apertureBasis(vec3 v) {
  float inward=-dot(v.xz,uWindowNormal);
  vec2 tangent=vec2(uWindowNormal.y,-uWindowNormal.x);
  float incidence=max(.16,dot(uWindowDirection.xz,uWindowNormal));
  return vec3(dot(v.xz,tangent)+inward*dot(uWindowDirection.xz,tangent)/incidence,
    v.y+inward*uWindowDirection.y/incidence,inward);
}
float windowAir(vec3 opaquePoint){
  vec3 eye=uCameraWorld[3].xyz, path=opaquePoint-eye;
  float lengthToSurface=length(path);
  vec3 origin=apertureBasis(eye-uWindowCentre), ray=apertureBasis(path/max(.001,lengthToSurface));
  vec3 inverse=1./mix(vec3(-1.),vec3(1.),step(vec3(0.),ray))/max(vec3(.0001),abs(ray));
  vec3 s0=(vec3(-.31,-.71,0.)-origin)*inverse,s1=(vec3(.31,.71,2.4)-origin)*inverse;
  vec3 mins=min(s0,s1),maxs=max(s0,s1);
  float entry=max(0.,max(mins.x,max(mins.y,mins.z)));
  float finish=min(lengthToSurface,min(maxs.x,min(maxs.y,maxs.z)));
  if(finish<=entry)return 0.;
  float sum=0.;
  for(int i=0;i<4;i++){
    vec3 p=origin+ray*mix(entry,finish,(float(i)+.5)*.25);
    vec2 edge=smoothstep(vec2(0.),vec2(.11,.15),vec2(.31,.71)-abs(p.xy));
    float sash=mix(.35,1.,smoothstep(.007,.062,abs(p.x)));
    sum+=edge.x*edge.y*sash*(1.-smoothstep(.15,2.4,p.z));
  }
  return min(1.2,finish-entry)*sum*.25;
}

float contactOcclusion(vec2 uv,float depth) {
  #if __VERSION__ >= 300 || defined(GL_OES_standard_derivatives)
  vec3 p=viewPosition(uv,depth);
  vec3 n=normalize(cross(dFdx(p),dFdy(p)));
  const float radius=.40;
  float pixels=clamp(radius*uResolution.y/(2.*uInverseProjection[1][1]*max(.1,-p.z)),2.,52.);
  // Orient the same spiral at each pixel so subpixel camera pans stay stable.
  vec2 dir=vec2(.9135,.4067);float blocked=0.;
  for(int i=0;i<12;i++){
    float ring=(float(i)+.6)/12.;
    vec2 sampleUV=clamp(uv+dir*pixels*sqrt(ring)/uResolution,vec2(0.),vec2(1.));
    vec3 delta=viewPosition(sampleUV,texture2D(tDepth,sampleUV).r)-p;
    float distance2=dot(delta,delta);
    float horizon=max(dot(n,delta)-.014,0.)*inversesqrt(max(distance2,.00001));
    blocked+=horizon*(1.-smoothstep(.004,radius*radius,distance2));
    dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
  }
  return 1.-min(.29,blocked*.115);
  #else
  return nearbyOcclusion(uv,eyeDepth(depth));
  #endif
}

float coastalFog(vec2 uv, float depth) {
  vec4 view = uInverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 eye = uCameraWorld[3].xyz;
  vec3 ray = (uCameraWorld * vec4(view.xyz / view.w, 1.0)).xyz - eye;
  float distanceToEye = min(250.0, length(ray));
  ray = normalize(ray);
  float optical = 0.0;
  int samples = uAtmosphere > 2.5 ? 8 : 4;
  for (int i = 0; i < 8; i++) {
    if (i >= samples) break;
    vec3 p = eye + ray * distanceToEye * (float(i) + .5) / float(samples);
    float bank = exp(-max(0.0, p.y - 1.15) * .38);
    float drift = .72 + .28 * sin(dot(p.xz, vec2(.095, .039)) + uClock * .063 + 1.18 * sin(p.z * .131+p.y*.74));
    optical += bank * drift + .10 * exp(-max(p.y, 0.0) * .043);
  }
  optical *= max(0.,distanceToEye-3.) * mix(.009, .014, uNight)*(1.+.56*uStorm) / float(samples);
  return (1.0 - exp(-optical)) * .78;
}

void main() {
  vec2 uv = vUv;
  vec2 d = uv - 0.5;
  float r2 = dot(d, d);

  vec3 scene = texture2D(tScene, uv).rgb;
  if(uFxaa>.5)scene=fxaa(tScene,uv,1./uResolution,scene);
  bool air=uAtmosphere>.5 && uInterior<.5;
  bool contact=uAO>.5 && (uGrade>.5 || uInterior>.5);
  if (air || uShaftPower>0. || contact || uFocus>.0 || uMotion>.0 || uWindowStrength>.0) {
    float depth=texture2D(tDepth,uv).r;
    if(uMotion>.0){
      vec4 last=uPreviousViewProjection*uCameraWorld*vec4(viewPosition(uv,depth),1.);
      vec2 velocity=last.w>.001?(uv-(last.xy/last.w*.5+.5))*uResolution:vec2(0.);
      float speed=length(velocity);
      if(speed>.4){
        vec2 trail=velocity*(min(speed,7.)/max(speed,.01))*uMotion/uResolution;
        scene=scene*.4+.3*texture2D(tScene,uv-trail*.4).rgb+.3*texture2D(tScene,uv-trail*.85).rgb;
      }
    }
    if(uFocus>.0){
      float distanceToEye=eyeDepth(depth);
      float coc=clamp(abs(distanceToEye-uFocus)/max(distanceToEye,.25)-.13,0.,1.);
      if(coc>.01){
        vec2 spread=clamp(uResolution.y/500.,1.,3.)*coc/uResolution;
        scene=mix(scene,(texture2D(tScene,uv+spread).rgb+texture2D(tScene,uv-spread).rgb+
        texture2D(tScene,uv+vec2(spread.x,-spread.y)).rgb+texture2D(tScene,uv+vec2(-spread.x,spread.y)).rgb)*.25,coc*.76);
      }
    }
    if (contact && depth<.9994) {
      if(uGrade>.5)scene*=contactOcclusion(uv,depth);
      else if(uInterior>.5)scene*=nearbyOcclusion(uv,eyeDepth(depth));
    }
    if (air) scene=mix(scene,uFogTint,coastalFog(uv,depth));
    if(uShaftPower>0.){
      // Use the nearest opaque depth, including water, instead of the
      // back of the bounding cone. The console retains its own mesh.
      vec3 hit=(uCameraWorld*vec4(viewPosition(uv,depth),1.)).xyz;
      scene+=uBeamRadiance*integratedShaft(uCameraWorld[3].xyz,hit);
    }
    if(uWindowStrength>.0){
      vec3 hit=(uCameraWorld*vec4(viewPosition(uv,depth),1.)).xyz;
      scene+=uWindowColor*windowAir(hit)*uWindowStrength*.28;
    }
  }

  if (uBloom > 0.0) {
    vec3 bloom = texture2D(tBloom0, uv).rgb * 0.50
               + texture2D(tBloom1, uv).rgb * 0.28
               + texture2D(tBloom2, uv).rgb * 0.15
               + texture2D(tBloom3, uv).rgb * 0.07;
    scene += bloom * uBloom * mix(1.0, 0.52, uInterior);
  }

  scene *= uExposure;
  vec3 color = uTone>1.5 ? clamp(scene,0.,1.) : uTone>.5 ? AgXToneMapping(scene) : aces(scene);
  color = linearToSRGB(color);

  // filmic contrast around a soft pivot
  color = (color - 0.5) * uContrast + 0.5 + uLift;

  // split toning: cool shadows, warm highlights
  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  vec3 shadowTint = mix(vec3(1.0), uShadowTint, 1.0 - smoothstep(0.0, 0.55, luma));
  vec3 highlightTint = mix(vec3(1.0), uHighlightTint, smoothstep(0.45, 1.0, luma));
  color *= shadowTint * highlightTint;

  // saturation
  float g = dot(color, vec3(0.299, 0.587, 0.114));
  color = mix(vec3(g), color, uSaturation);
  if(uGrade>.5){
    float lows=1.-smoothstep(.08,.57,g),highs=smoothstep(.35,.91,g);
    color*=vec3(1.-.048*lows,.997+.012*lows,1.+.04*lows);
    color*=mix(vec3(1.),vec3(1.045,1.008,.968),highs*(.55+.45*uInterior)*(1.-uStorm*.6));
    color=mix(vec3(g)*vec3(.96,1.01,1.035),color,1.-uStorm*.14);
  }

  // vignette
  float vig = smoothstep(0.27, 0.52, r2);
  color *= 1.0 - vig * uVignette * 0.35;

  // damage / drowning red edge
  if (uDamage > 0.001) {
    float edge = smoothstep(0.06, 0.55, r2) * uDamage;
    color = mix(color, vec3(0.32, 0.02, 0.02), edge * 0.75);
  }

  // night coolness and lifted blacks
  color = mix(color, color * vec3(0.86, 0.94, 1.08), uNight * 0.35);
  color = max(color, vec3(0.0));

  color += (hash12(uv * uResolution) - 0.5) * (1.0 / 255.0);

  gl_FragColor = vec4(color, 1.0);
}
`;

function fullscreenTriangle() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return geometry;
}

export class PostFX {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.enabled = options.enabled !== false;
    this.quality = options.quality ?? 'high';
    this.width = 1;
    this.height = 1;
    this.pixelRatio = 1;
    this.mipCount = 4;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(fullscreenTriangle(), null);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    this.hdr = renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
    this.targetOptions = {
      type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      colorSpace: THREE.NoColorSpace,
    };
    this.sceneTarget = new THREE.WebGLRenderTarget(2, 2, {
      ...this.targetOptions,
      depthBuffer: true,
      samples: 4,
    });
    this.sceneTarget.texture.generateMipmaps = false;
    this.aaTarget = new THREE.WebGLRenderTarget(2,2,{
      type:THREE.UnsignedByteType,depthBuffer:true,stencilBuffer:false,
      minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,
    });
    this.aaMaterial = new THREE.MeshBasicMaterial({map:this.aaTarget.texture,depthTest:false,depthWrite:false,toneMapped:false});
    if (renderer.capabilities.isWebGL2) {
      this.sceneTarget.depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
    }

    this.blurA = [];
    this.blurB = [];
    this.setQuality(this.quality,options.effects);
  }

  createBloom() {
    this.brightTarget = new THREE.WebGLRenderTarget(2, 2, this.targetOptions);
    for (let i = 0; i < 4; i++) {
      this.blurA.push(new THREE.WebGLRenderTarget(2, 2, this.targetOptions));
      this.blurB.push(new THREE.WebGLRenderTarget(2, 2, this.targetOptions));
    }

    this.brightMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BRIGHT_FRAG,
      uniforms: {
        tDiffuse: { value: this.sceneTarget.texture },
        uThreshold: { value: 1.24 },
        uKnee: { value: 0.25 },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this.blurMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uDirection: { value: new THREE.Vector2() },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

  }

  createComposite() {
    this.compositeMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        ...shaftUniforms(THREE),
        uBeamRadiance:{value:new THREE.Color()},
        tScene: { value: this.sceneTarget.texture },
        tDepth: { value: this.sceneTarget.depthTexture ?? this.sceneTarget.texture },
        uInverseProjection: { value: new THREE.Matrix4() },
        uCameraWorld: { value: new THREE.Matrix4() },
        uNear: { value: .05 },
        uFar: { value: 800 },
        uAtmosphere: { value: 0 },
        uAO: { value: 0 },
        uFogTint: { value: new THREE.Color('#889a9c') },
        uClock: { value: 0 },
        tBloom0: { value: this.sceneTarget.texture },
        tBloom1: { value: this.sceneTarget.texture },
        tBloom2: { value: this.sceneTarget.texture },
        tBloom3: { value: this.sceneTarget.texture },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uExposure: { value: 1 },
        uBloom: { value: 0.34 },
        uVignette: { value: 0.43 },
        uSaturation: { value: 0.99 },
        uContrast: { value: 1.005 },
        uLift: { value: 0.004 },
        uShadowTint: { value: new THREE.Color(0.98, 0.99, 1.02) },
        uHighlightTint: { value: new THREE.Color(1.02, 1.00, 0.98) },
        uNight: { value: 0 },
        uDamage: { value: 0 },
        uInterior: { value: 0 },
        uGrade:{value:0},uTone:{value:0},uFxaa:{value:0},uMotion:{value:0},uFocus:{value:0},uStorm:{value:0},
        uWindowStrength:{value:0},uWindowCentre:{value:new THREE.Vector3()},uWindowDirection:{value:new THREE.Vector3()},
        uWindowNormal:{value:new THREE.Vector2()},uWindowColor:{value:new THREE.Color()},
        uPreviousViewProjection:{value:new THREE.Matrix4()}, toneMappingExposure:{value:1},
      },
      extensions:{derivatives:true},toneMapped:false,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

  }

  setQuality(quality, options = this.options, samples = this.sampleRequest ?? 'auto') {
    this.options = options;
    this.sampleRequest = samples;
    this.quality = quality;
    const cinematic=quality==='cinematic' || options?.cinematic===true;
    const ultra = quality === 'ultra' || cinematic;
    const high = quality === 'high';
    const medium = quality === 'medium';
    this.enabled = options?.post ?? true;
    this.useBloom = this.enabled && this.hdr && (options?.bloom ?? quality !== 'low');
    this.mipCount = ultra ? 4 : high ? 3 : medium ? 2 : 1;
    if (this.useBloom && !this.brightTarget) this.createBloom();
    if (this.enabled) {
      if (!this.compositeMaterial) this.createComposite();
      const uniforms = this.compositeMaterial.uniforms;
      uniforms.uGrade.value=cinematic?1:0;
      uniforms.uTone.value=options?.toneMapping==='linear'?2:options?.toneMapping==='filmic'?1:0;
      uniforms.uFxaa.value=samples==='fxaa'?1:0;
      uniforms.uBloom.value = this.useBloom ? (cinematic ? .21 : ultra || high ? 0.26 : 0.20) : 0;
      if(this.brightMaterial)this.brightMaterial.uniforms.uThreshold.value=cinematic?1.52:1.24;
      uniforms.uAtmosphere.value = this.sceneTarget.depthTexture && options?.fog!==false && (options?.volume ?? quality !== 'low') ? (ultra ? 3 : high ? 2 : 1) : 0;
      uniforms.uAO.value = this.sceneTarget.depthTexture && (options?.ao ?? (ultra || high)) ? ultra ? 12 : 6 : 0;
      for (let i = 0; i < 4; i++) {
        uniforms[`tBloom${i}`].value = this.useBloom ? this.blurB[Math.min(i, this.mipCount - 1)].texture : this.sceneTarget.texture;
      }
    }
    this.previousCameraValid=false;
    this.useFxaa=samples==='fxaa';
    if(this.useFxaa && !this.enabled && !this.directFxaaMaterial){
      this.directFxaaMaterial=new THREE.ShaderMaterial({vertexShader:QUAD_VERT,fragmentShader:`
        varying vec2 vUv;uniform sampler2D tScene;uniform vec2 pixel;
        ${EDGE_AA}
        void main(){vec3 c=texture2D(tScene,vUv).rgb;gl_FragColor=vec4(fxaa(tScene,vUv,pixel,c),1.);
        #include <colorspace_fragment>
        }`,uniforms:{tScene:{value:this.aaTarget.texture},pixel:{value:new THREE.Vector2()}},toneMapped:false,depthTest:false,depthWrite:false});
    }
    this.desiredSamples = this.useFxaa ? 0 : samples !== 'auto' ? Number(samples) : ultra ? 8 : high ? 4 : medium ? 2 : 0;
    this.resize(this.width, this.height, this.pixelRatio);
  }

  resize(width, height, pixelRatio) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = Math.max(0.25, pixelRatio || 1);
    const w = Math.max(2, Math.floor(this.width * this.pixelRatio));
    const h = Math.max(2, Math.floor(this.height * this.pixelRatio));
    this.renderWidth = w;
    this.renderHeight = h;
    const samples = sampleBudget(this.desiredSamples, this.renderer.capabilities.maxSamples ?? 0, w, h);
    this.directAA = !this.enabled && (this.useFxaa || this.sampleRequest !== 'auto' && samples > 0);
    this.directFxaaMaterial?.uniforms.pixel.value.set(1/w,1/h);
    const directSamples = this.directAA ? samples : 0;
    if (this.aaTarget.samples !== directSamples) {
      this.aaTarget.samples=directSamples;
      this.aaTarget.dispose();
    }
    this.aaTarget.setSize(this.directAA ? w : 2,this.directAA ? h : 2);
    if (this.sceneTarget.samples !== samples) {
      this.sceneTarget.samples = samples;
      this.sceneTarget.dispose();
    }
    this.sceneTarget.setSize(this.enabled ? w : 2,this.enabled ? h : 2);
    const bloomActive=this.enabled && this.useBloom;
    this.brightTarget?.setSize(bloomActive ? Math.max(2, w >> 1) : 2,bloomActive ? Math.max(2, h >> 1) : 2);
    for (let i = 0; i < this.blurA.length; i++) {
      const active = bloomActive && i < this.mipCount;
      const mw = active ? Math.max(2, w >> (i + 1)) : 2;
      const mh = active ? Math.max(2, h >> (i + 1)) : 2;
      this.blurA[i].setSize(mw, mh);
      this.blurB[i].setSize(mw, mh);
    }
    this.compositeMaterial?.uniforms.uResolution.value.set(w, h);
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  render(scene, camera, settings = {}) {
    const renderer = this.renderer;
    if (!this.enabled) {
      renderer.setRenderTarget(this.directAA ? this.aaTarget : null);
      renderer.render(scene, camera);
      if (this.directAA) this.pass(this.useFxaa?this.directFxaaMaterial:this.aaMaterial,null);
      return;
    }

    const uniforms = this.compositeMaterial.uniforms;
    const shaft=this.sceneTarget.depthTexture && settings.shaft;
    if(shaft?.mesh.visible){
      // Copy values, never mutate the console's uniform wrappers.
      for(const name in shaft.uniforms)uniforms[name].value=shaft.uniforms[name].value;
      uniforms.uBeamRadiance.value.copy(shaft.mesh.material.color).multiplyScalar(shaft.mesh.material.opacity);
    }else uniforms.uShaftPower.value=0;
    renderer.setRenderTarget(this.sceneTarget);
    if(shaft?.mesh.visible){
      shaft.mesh.visible=false;
      try{renderer.render(scene,camera);}finally{shaft.mesh.visible=true;}
    }else renderer.render(scene,camera);
    uniforms.uInverseProjection.value.copy(camera.projectionMatrixInverse);
    uniforms.uCameraWorld.value.copy(camera.matrixWorld);
    uniforms.uNear.value = camera.near;
    uniforms.uFar.value = camera.far;
    if (settings.fogColor) uniforms.uFogTint.value.copy(settings.fogColor);
    uniforms.uClock.value = settings.time ?? 0;
    uniforms.uExposure.value = settings.exposure ?? 1;
    uniforms.uNight.value = settings.night ?? 0;
    uniforms.uDamage.value = settings.damage ?? 0;
    uniforms.uInterior.value = settings.interior ? 1 : 0;
    if(uniforms.uGrade.value>.5){
      uniforms.uContrast.value=settings.interior?1.095:1.088+.036*(settings.night??0);
      uniforms.uSaturation.value=settings.interior?1.07:1.085;
      uniforms.uLift.value=settings.interior ? .008 : .004;
    }else{
      uniforms.uContrast.value=1.035;uniforms.uSaturation.value=settings.interior?.98:.89;
      uniforms.uLift.value=settings.interior?.018:.012;
    }
    uniforms.uStorm.value=settings.storm??0;
    uniforms.uWindowStrength.value=this.sceneTarget.depthTexture ? settings.windowStrength??0 : 0;
    if(uniforms.uWindowStrength.value>0){
      uniforms.uWindowCentre.value.copy(settings.windowCentre);uniforms.uWindowNormal.value.copy(settings.windowNormal);
      uniforms.uWindowDirection.value.copy(settings.windowDirection);uniforms.uWindowColor.value.copy(settings.windowColor);
    }
    uniforms.uFocus.value=this.options?.depthOfField && this.sceneTarget.depthTexture ? settings.focusDistance??0 : 0;
    uniforms.uMotion.value=0;
    if(this.options?.motionBlur && this.sceneTarget.depthTexture){
      this.previousEye??=new THREE.Vector3();this.previousRotation??=new THREE.Quaternion();
      const gap=(settings.time??0)-(this.previousTime??0);
      if(this.previousCameraValid && gap>0 && gap<.15 && camera.position.distanceToSquared(this.previousEye)<2.25 &&
        Math.abs(camera.quaternion.dot(this.previousRotation))>.985) uniforms.uMotion.value=.63;
      this.previousEye.copy(camera.position);this.previousRotation.copy(camera.quaternion);
      this.previousTime=settings.time;this.previousCameraValid=true;
    }
    uniforms.uVignette.value = settings.vignette ?? 0.43;

    if (this.useBloom) {
      this.brightMaterial.uniforms.tDiffuse.value = this.sceneTarget.texture;
      this.pass(this.brightMaterial, this.brightTarget);

      let input = this.brightTarget.texture;
      for (let i = 0; i < this.mipCount; i++) {
        const a = this.blurA[i];
        const b = this.blurB[i];
        this.blurMaterial.uniforms.tDiffuse.value = input;
        this.blurMaterial.uniforms.uDirection.value.set(1 / input.image.width, 0);
        this.pass(this.blurMaterial, a);
        this.blurMaterial.uniforms.tDiffuse.value = a.texture;
        this.blurMaterial.uniforms.uDirection.value.set(0, 1 / b.height);
        this.pass(this.blurMaterial, b);
        input = b.texture;
      }
    }

    this.quad.material = this.compositeMaterial;
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
    if(this.options?.motionBlur)uniforms.uPreviousViewProjection.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  }
}
import { sampleBudget } from './graphics-options.js';
