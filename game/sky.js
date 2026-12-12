// Procedural maritime sky: gradient, sun, moon, stars, drifting FBM clouds.
// Output is linear HDR; the post pipeline applies exposure and ACES.

import * as THREE from 'three';

// Three r160 adds the GLSL extension directive from the material flag alone.
export function marineDerivativeOptions(renderer) {
  const enable=renderer?.capabilities?.isWebGL2===false && renderer.extensions.has('OES_standard_derivatives');
  return enable ? {extensions:{derivatives:true},defines:{MARINE_OES_DERIVATIVES:1}} : {};
}

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = clip.xyww;
}
`;

export const MARINE_SKY = /* glsl */`
vec2 coastPanoramaUV(vec3 d) {
  return vec2(atan(d.z, d.x) * 0.15915494309189535 + .5, asin(clamp(d.y,-1.0,1.0)) * 0.3183098861837907 + .5);
}

// Optical density of a low marine cloud deck projected in direction space.
// The ocean samples the same field for reflected clouds without rendering another view.
vec2 marineCloudUV(vec3 d, vec2 drift) {
  return d.xz / (max(d.y, 0.0) + .16) * vec2(.32, .19) - drift;
}

float cloudBank(vec2 uv, sampler2D sheet) {
  vec4 cells = texture2D(sheet, uv);
  return cells.r * .68 + cells.b * .32 + (cells.a - .5) * .38;
}
vec3 marineStormLight() {return normalize(vec3(.48,.23,-.85));}

vec3 marineSkyColor(vec3 direction, vec3 zenith, vec3 horizon, vec3 ground,
    vec3 sunDir, vec3 sunColor, float night, float storm, float sunGlow) {
  float height = max(direction.y, 0.0);
  vec3 color = mix(horizon, zenith, pow(height, 0.54));
  color = mix(ground, color, smoothstep(-0.27, -0.025, direction.y));
  float sun = max(dot(direction, sunDir), 0.0);
  float airMass = exp(-height * 6.0);
  vec3 antiSolar = horizon * vec3(1.05, .69, .86);
  float belt = airMass * (1.0 - sun) * (1.0 - smoothstep(.06, .48, sunDir.y));
  color = mix(color, antiSolar, belt * .34 * (1.0 - night));
  float glow = pow(sun, 15.0) * (0.18 + .21 * airMass) + pow(sun, 4.0) * 0.085;
  color += sunColor * glow * sunGlow * (1.0 - night) * (1.0 - storm * 0.82);
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  return mix(color, vec3(luma) * vec3(0.82, 0.91, 0.99), storm * 0.55) * (1.0 - storm * 0.22);
}
`;

const FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;

uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunColor;
uniform float uNight;
uniform float uStorm;
uniform float uTime;
uniform float uCloud;
uniform float uSunGlow;
uniform sampler2D uCoastPanorama;
uniform float uUsePanorama;
uniform sampler2D uCloudSheet;
uniform float uCloudSheetReady;
uniform float uCloudsOn, uCloudDetail, uLightning;
uniform vec2 uDrift;

${MARINE_SKY}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.62, 1.18, -1.18, 1.62);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = m * p;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 col = marineSkyColor(d, uZenith, uHorizon, uGround, uSunDir, uSunColor, uNight, uStorm, uSunGlow);
  float sd = max(dot(d, uSunDir), 0.0);
  float disc = smoothstep(0.99986, 0.99996, sd);
  col += uSunColor * disc * 8.0 * uSunGlow * (1.0 - uNight) * (1.0 - uStorm * 0.97);

  float md = max(dot(d, uMoonDir), 0.0);
  float moon = smoothstep(0.99977, 0.99991, md);
  col += vec3(0.54, 0.64, 0.78) * (moon * 2.8 + pow(md, 55.0) * 0.19) * uNight * (1.0 - uStorm * 0.92);

  // stars: one point per grid cell, never a whole cell
  if (uNight > 0.01 && d.y > 0.0) {
    vec2 sp = d.xz / (d.y + 0.38) * 34.0;
    vec2 cell = floor(sp);
    vec2 local = fract(sp) - 0.5;
    float seed = hash(cell);
    vec2 offset = vec2(hash(cell + 3.7), hash(cell + 8.1)) - 0.5;
    float radius = mix(0.035, 0.115, hash(cell + 1.3));
    float dist = length(local - offset * 0.72);
    #if __VERSION__ >= 300 || defined(MARINE_OES_DERIVATIVES)
      float spread = min(0.04, fwidth(sp.x) + fwidth(sp.y));
    #else
      float spread = .025;
    #endif
    float core = 1.0 - smoothstep(0.0, radius + spread, dist);
    float star = core * step(0.90, seed);
    float twinkle = 0.82 + 0.18 * sin(uTime * 1.0 + hash(cell + 4.3) * 31.0);
    float horizon = smoothstep(0.0, 0.26, d.y);
    col += vec3(0.74, 0.86, 1.0) * star * twinkle * uNight * horizon
      * (0.10 + 0.30 * hash(cell + 9.1)) * (1.0 - uStorm);
  }

  if (uUsePanorama > .5) {
    vec3 plate = texture2D(uCoastPanorama, coastPanoramaUV(d)).rgb;
    vec3 subdued = log2(1.0 + plate * 0.43) * vec3(.36, .43, .51);
    float weight = smoothstep(-.035, .34, d.y) * mix(.76, .27, uNight);
    col = mix(col, subdued * mix(1.0, .078, uNight), weight * mix(1.0, .65, uStorm));
  }
  if (uCloudsOn > .5 && d.y > -.014) {
    vec2 uv = marineCloudUV(d, uDrift);
    float base = uCloudSheetReady > .5 ? cloudBank(uv, uCloudSheet) : fbm(uv * 4.0);
    float density = base;
    float threshold = mix(.68, .285, uCloud);
    vec3 lightDir = mix(uSunDir, uMoonDir, uNight);
    float edgeLight = .35;
    vec4 curl = vec4(.5);
    if (uCloudDetail > .25 && uCloudSheetReady > .5) {
      curl = texture2D(uCloudSheet, uv * 2.73 + uDrift * .31);
      density += (curl.a - .5) * .31 + (curl.g - .55) * .25;
      float neighbor = cloudBank(uv + lightDir.xz * .039, uCloudSheet);
      edgeLight = clamp(.54 + (base - neighbor) * 2.15 - (density - threshold) * 1.65, .04, .98);
    }
    if (uCloudDetail > .5 && uCloudSheetReady > .5) {
      vec3 billows = curl.rgb;
      float shreds = texture2D(uCloudSheet, uv*vec2(4.37,7.23)+billows.rb*.09-uDrift*.64).b;
      density += (shreds-.5)*.15;
      edgeLight = clamp(edgeLight + (billows.r-.5)*.23+(shreds-.5)*.17, .04, .98);
      float veil = texture2D(uCloudSheet, d.xz / (max(d.y,.0) + .30) * vec2(.35,.07) - uDrift * .30).b;
      col = mix(col, mix(uHorizon * 1.22, uHorizon * .72, uNight),
        smoothstep(.52,.84,veil) * smoothstep(.0,.28,d.y) * (.13 + uCloud * .16));
    }
    float optical = smoothstep(threshold - .05, threshold + .15, density);
    float altitude = smoothstep(.008, .22, d.y);
    vec3 belly = mix(uHorizon * vec3(.54,.62,.72), uHorizon * vec3(.14,.25,.38), uStorm);
    vec3 rim = mix(uHorizon * 1.24, uSunColor, .18 + .54 * pow(sd, 4.0));
    rim = mix(rim, uHorizon*vec3(.54,.74,1.04), uStorm*.81);
    rim = mix(rim, uHorizon * .90 + vec3(.09,.13,.20) * pow(md, 10.0), uNight);
    // A warm fringe catches the grazing sun. At night the same edge
    // faces the moon and the optically thick underside stays dark.
    float silver = pow(mix(sd,md,uNight), 9.) * (1.-uStorm);
    vec3 cloud = mix(belly * mix(.81,.55,uNight), rim, edgeLight);
    cloud += mix(uSunColor,vec3(.11,.18,.27),uNight) * silver * (1.-optical) * .95;
    // Broad intracloud illumination stays localized behind the offshore squall.
    float flashPatch = max(0., dot(d, marineStormLight()));
    cloud += vec3(.42,.52,.70) * uLightning * pow(flashPatch, 6.) * (.45 + density);
    col = mix(col, cloud, optical * altitude * mix(.76,.94,uCloud));
    float lowHaze=(1.-smoothstep(.015,.26,d.y))*(.26+.4*uStorm);
    col=mix(col,uHorizon*(.80+.20*base),lowHaze);
    if(uLightning>.08 && flashPatch>.96 && d.y>.035 && d.y<.24) {
      float x=dot(d,normalize(vec3(.85,0.,.48)));
      float y=d.y;
      float kink=abs(fract(y*22.4)*2.-1.)-.5;
      float fine=abs(fract(y*76.2+.63)*2.-1.)-.5;
      float leader=x-(y-.14)*.23-kink*.013-fine*.0047;
      float branch=abs(leader+(y-.124)*.68)*1.5;
      float line=min(abs(leader),y>.084 && y<.124 ? branch : 1.);
      #if __VERSION__ >= 300 || defined(MARINE_OES_DERIVATIVES)
        float aa=max(.0004,fwidth(x));
      #else
        float aa=.00065;
      #endif
      float stroke=1.-smoothstep(.00035,.00068+aa,line);
      float shroud=(1.-optical*.72)*smoothstep(.035,.075,y)*(1.-smoothstep(.174,.236,y));
      col+=vec3(.58,.76,1.)*uLightning*shroud*(2.1*stroke+.24*exp(-line*220.));
    }
  }

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSky(THREE_REF = THREE,renderer) {
  const uniforms = {
    uSunDir: { value: new THREE_REF.Vector3(-0.55, 0.36, -0.75).normalize() },
    uMoonDir: { value: new THREE_REF.Vector3(0.45, 0.62, 0.65).normalize() },
    uZenith: { value: new THREE_REF.Color('#557fa3') },
    uHorizon: { value: new THREE_REF.Color('#c4d2d2') },
    uGround: { value: new THREE_REF.Color('#2c3c44') },
    uSunColor: { value: new THREE_REF.Color('#ffe8c2') },
    uNight: { value: 0 },
    uStorm: { value: 0 },
    uTime: { value: 0 },
    uCloud: { value: 0.42 },
    uSunGlow: { value: 1 },
    uCoastPanorama: { value: null },
    uUsePanorama: { value: 0 },
    uCloudSheet:{value:null},uCloudSheetReady:{value:0},
    uCloudsOn:{value:1},uCloudDetail:{value:1},uLightning:{value:0},
    uDrift:{value:new THREE_REF.Vector2()},
  };
  const material = new THREE_REF.ShaderMaterial({
    ...marineDerivativeOptions(renderer),
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    side: THREE_REF.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: false,
  });
  const mesh = new THREE_REF.Mesh(new THREE_REF.SphereGeometry(430, 48, 28), material);
  mesh.name = 'Небо';
  mesh.frustumCulled = false;
  // The sky is at the far plane. Opaque geometry can depth-reject its expensive clouds.
  mesh.renderOrder = 100;

  return {
    mesh,
    uniforms,
    setQuality(options) {
      uniforms.uCloudsOn.value = options.clouds === false ? 0 : 1;
      uniforms.uCloudDetail.value = ['high', 'ultra', 'cinematic'].includes(options.profile ?? options.tier) ? 1 :
        (options.profile ?? options.tier) === 'medium' ? .5 : 0;
    },
    setDensity(texture) {
      uniforms.uCloudSheet.value=texture; uniforms.uCloudSheetReady.value=1;
      material.userData.surfaceSlot='sky.atmosphere'; material.userData.surfaceFamily='weather-density';
    },
    setPanorama(texture) {
      uniforms.uCoastPanorama.value = texture;
      uniforms.uUsePanorama.value = texture ? 1 : 0;
    },
    update(state) {
      if (state) {
        if (state.sunDir) uniforms.uSunDir.value.copy(state.sunDir).normalize();
        if (state.moonDir) uniforms.uMoonDir.value.copy(state.moonDir).normalize();
        if (state.zenith) uniforms.uZenith.value.copy(state.zenith);
        if (state.horizon) uniforms.uHorizon.value.copy(state.horizon);
        if (state.ground) uniforms.uGround.value.copy(state.ground);
        if (state.sunColor) uniforms.uSunColor.value.copy(state.sunColor);
        if (state.night !== undefined) uniforms.uNight.value = state.night;
        if (state.storm !== undefined) uniforms.uStorm.value = state.storm;
        if (state.cloud !== undefined) uniforms.uCloud.value = state.cloud;
        if (state.sunGlow !== undefined) uniforms.uSunGlow.value = state.sunGlow;
        if (state.drift) uniforms.uDrift.value.copy(state.drift);
        uniforms.uLightning.value = state.lightning ?? 0;
      }
    },
    setTime(t) { uniforms.uTime.value = t; },
  };
}
