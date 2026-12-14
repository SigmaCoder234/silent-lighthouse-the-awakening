import * as THREE from 'three';
import { MARINE_SKY, marineDerivativeOptions } from './sky.js';
import { ABYSS_SITE } from './awakening-island.js';
import { HARBOR } from './harbor-art-layout.js';

export const MARINE_SWELL = /* glsl */`
uniform float uTime;
uniform float uStorm;

void addWave(inout vec3 sum, vec2 point, vec2 dir, float wavelength, float height, float speed, float footprint) {
  float frequency = 6.2831853 / wavelength;
  float phase = dot(point, dir) * frequency - uTime * speed;
  float amplitude = height * (1.0 - smoothstep(wavelength * 0.18, wavelength * 0.5, footprint));
  sum += amplitude * vec3(sin(phase), dir * (frequency * cos(phase)));
}

vec3 swell(vec2 point, float footprint) {
  vec3 sum = vec3(0.0);
  addWave(sum, point, vec2( 0.86,  0.51), 25.0, 0.150, 1.22, footprint);
  addWave(sum, point, vec2(-0.62,  0.78), 16.0, 0.085, 1.63, footprint);
  addWave(sum, point, vec2( 0.34, -0.94),  9.2, 0.048, 2.17, footprint);
  return sum * (0.83 + uStorm * 1.23);
}
`;

// Match the wave mesh and the projected beam to the boat's rolling
// waterline. The simulation owns the pose, including when bob is disabled.
export const HULL_SWELL = /* glsl */`
uniform vec2 uBoatCenter;
uniform mat4 uWorldToHull;
float hullSwell(vec3 world, float height) {
  vec2 delta = world.xz-uBoatCenter;
  if (dot(delta,delta) > 16.) return height;
  vec3 local = (uWorldToHull * vec4(world.x, height, world.z, 1.)).xyz;
  vec2 gap = max(abs(local.xz-vec2(0.,.16))-vec2(.72,1.63),0.);
  float weight = 1.-smoothstep(.0,1.45,length(gap));
  return height + weight*(clamp(local.y,-.16,.19)-local.y);
}
`;

const VERT = /* glsl */`
${MARINE_SWELL}
${HULL_SWELL}
attribute float sampleSpacing;
varying vec3 vWorld;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  world.xz += cameraPosition.xz;
  float fade = 1.0 - smoothstep(130.0, 360.0, length(position.xz));
  world.y += hullSwell(world.xyz, swell(world.xz, sampleSpacing).x * fade);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const HULL_MASK = /* glsl */`
  vec2 toBoat = point - uBoatCenter;
  if (dot(toBoat, toBoat) < 3.3) {
    vec3 local = (uWorldToHull * vec4(vWorld, 1.0)).xyz;
    vec2 section = uHullSections[0].xy;
    for (int i = 1; i < 6; i++) {
      vec3 lower = uHullSections[i - 1], upper = uHullSections[i];
      section = mix(section, upper.xy, clamp((local.y - lower.z) / (upper.z - lower.z), 0.0, 1.0));
    }
    vec2 p = local.xz / (section * .992);
    bool inside = local.y >= uHullSections[0].z && local.y <= uHullSections[5].z;
    vec2 start = uBoatWaterline[23];
    for (int i = 0; i < 24; i++) {
      vec2 end = uBoatWaterline[i];
      vec2 edge = end - start;
      vec2 offset = p - start;
      if (edge.x * offset.y > edge.y * offset.x) {
        inside = false;
        break;
      }
      start = end;
    }
    if (inside) discard;
  }
`;

// Project a submerged body into transmitted water colour. Reflections, spray, and the hull
// keep their existing depth and draw order on both render paths.
const BELOW_SILHOUETTE = /* glsl */`
uniform vec4 uBelowAxis;
uniform float uBelowStrength;
float belowPresence(vec2 point) {
  if (uBelowStrength <= 0.) return 0.;
  vec2 world = point-uBelowAxis.xy;
  if (dot(world,world)>850.) return 0.;
  vec2 local=vec2(dot(world,vec2(uBelowAxis.w,-uBelowAxis.z)),dot(world,uBelowAxis.zw));
  float x=abs(local.x), z=local.y;
  float body=length((local-vec2(0.,2.2))/vec2(4.5,17.4));
  float fins=length(vec2((x-5.7)/6.7,(z-3.1+(x-5.)*.90)/2.6));
  float tail=length(vec2(x/7.9,(z+15.0+x*.47)/2.3));
  return (1.-smoothstep(.76,1.08,min(body,min(fins,tail))))*uBelowStrength;
}
uniform vec3 uAwakeningSite;
// x is the rising animal's subsurface mass, y is the band of broken water pushed ahead of it.
vec2 emergingWater(vec2 point,float time,float grain) {
  float rise=uAwakeningSite.z;
  if(rise<0.)return vec2(0.);
  vec2 sea=point-uAwakeningSite.xy;
  if(dot(sea,sea)>13225.)return vec2(0.);
  float mass=length((sea-vec2(0.,-13.*(1.-rise)))/vec2(29.,53.));
  float fin=length(vec2((abs(sea.x)-34.)/24.,(sea.y+4.+abs(sea.x)*.45)/8.));
  float rim=min(mass,fin);
  float penumbra=(1.-smoothstep(.78,1.10,rim))*smoothstep(0.,.20,rise)*(1.-smoothstep(.79,1.,rise));
  float distance=length(sea*vec2(1.,.72));
  float disturbed=distance-(15.+39.*rise)+2.5*sin(atan(sea.y,sea.x)*4.);
  float crest=exp(-abs(disturbed)*.29)+.42*exp(-abs(disturbed+5.4)*.68);
  // Break the pressure ring along the swell. Crossing periodic waves at
  // right angles made a square grid across the whole reveal shot.
  float bend=sin(dot(sea,vec2(.17,-.23))+.31*time+1.6*grain);
  float surge=sin(disturbed*1.73+1.8*bend+dot(sea,vec2(.26,.12))-.56*time);
  float lace=.12+.81*smoothstep(.15,.80,grain+.24*surge+.14*bend);
  float foam=crest*lace*smoothstep(.04,.25,rise)*(1.-smoothstep(.91,1.,rise));
  return vec2(penumbra,min(1.,foam));
}
`;

// The custom water materials do not receive Three's scene lights. Project the
// real deck spotlight onto the surface so the helm can read its reach at night.
const DECK_LIGHT = /* glsl */`
uniform vec3 uDeckOrigin, uDeckAxis, uDeckColor;
uniform vec2 uDeckCone;
uniform float uDeckRange;
vec3 deckReflection(vec3 surface, float ripple) {
  if (uDeckRange <= 0.0) return vec3(0.0);
  vec3 ray = surface - uDeckOrigin;
  float dist2 = dot(ray, ray);
  if (dist2 >= uDeckRange * uDeckRange) return vec3(0.0);
  float along = dot(ray, uDeckAxis) * inversesqrt(max(.001, dist2));
  float cone = smoothstep(uDeckCone.x, uDeckCone.y, along);
  float falloff = (1.0 - smoothstep(.44, 1.0, dist2 / (uDeckRange * uDeckRange))) / (1.0 + .045 * dist2);
  return uDeckColor * cone * falloff * mix(.27, .73, ripple);
}
`;

const FRAG = /* glsl */`
${MARINE_SWELL}
${MARINE_SKY}
${DECK_LIGHT}
${BELOW_SILHOUETTE}
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uMoonDir;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyGround;
uniform float uNight;
uniform float uSunGlow;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoamColor;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uLampPos;
uniform vec3 uLampColor;
uniform float uLampOn;
uniform vec4 uIslands[5];
uniform sampler2D uShoreProfile;
uniform vec2 uDrift;
uniform float uRain, uLightning, uCloud, uWaterDetail, uReflections, uReflectClouds;
#if __VERSION__ < 300 && !defined(MARINE_OES_DERIVATIVES)
  uniform float uPixelScale;
#endif
uniform int uWakeCount;
uniform vec4 uWake[8], uWakeBounds;
uniform vec2 uBoatCenter;
uniform mat4 uWorldToHull;
uniform vec3 uHullSections[6];
uniform vec2 uBoatWaterline[24];
uniform sampler2D uCoastPanorama;
uniform float uUsePanorama;
uniform float uSurfaceDetail;
uniform sampler2D uWaveNormal;
uniform sampler2D uSurfMask;

varying vec3 vWorld;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float waveFoam(vec2 position, float phase, float footprint) {
  float a = noise(position * 0.71 + vec2(phase * 0.12, 0.0));
  float b = noise(position * 2.27 - vec2(0.0, phase * 0.28));
  return a * 0.64 + mix(b, 0.5, smoothstep(0.12, 0.6, footprint)) * 0.36;
}

vec3 skyAt(vec3 direction) {
  return marineSkyColor(direction, uSkyZenith, uSkyHorizon, uSkyGround,
    uSunDir, uSunColor, uNight, uStorm, uSunGlow);
}

float wakeFoam(vec2 point, float grain) {
  if (uWakeCount < 2 || any(lessThan(point, uWakeBounds.xy)) || any(greaterThan(point, uWakeBounds.zw))) return 0.;
  float nearest=10000., age=0., power=0., endFade=1.;
  for (int i = 1; i < 8; i++) {
    if (i >= uWakeCount) break;
    vec4 head = uWake[i-1], tail = uWake[i];
    vec2 path = tail.xy - head.xy;
    float length2=dot(path,path);
    if(length2<.0001)continue;
    float projection=dot(point-head.xy,path)/length2;
    float along=clamp(projection,0.,1.);
    vec2 offset=point-mix(head.xy,tail.xy,along);
    float distance2=dot(offset,offset);
    if(distance2<nearest) {
      nearest=distance2;
      age=max(0.,uTime-mix(head.z,tail.z,along));
      power=mix(head.w,tail.w,along);
      float beyond=i==1 ? max(0.,-projection) : 0.;
      if(i==uWakeCount-1) beyond=max(beyond,projection-1.);
      endFade=1.-smoothstep(0.,.55,beyond*sqrt(length2));
    }
  }
  float lateral=sqrt(nearest);
  float wing=.36+age*(.58+power*.40),width=.18+age*.14;
  float fringe=1.-smoothstep(width*.18,width,abs(lateral-wing+(grain-.5)*.49));
  float churn=(1.-smoothstep(.18,wing*.88,lateral))*(1.-smoothstep(.2,2.4,age));
  return power*(fringe*.88+churn*.56)*(1.-smoothstep(.2,5.4,age))*endFade*smoothstep(.22,.71,grain);
}

void main() {
  vec2 point = vWorld.xz;
  vec3 toEye = cameraPosition - vWorld;
  float distanceToEye = length(toEye);
  vec3 V = toEye / max(distanceToEye, 0.01);
  #if __VERSION__ >= 300 || defined(MARINE_OES_DERIVATIVES)
    float footprint = max(length(dFdx(point)), length(dFdy(point)));
  #else
    // The projected area of a water pixel grows rapidly at grazing incidence.
    float footprint = distanceToEye*uPixelScale/max(.055,abs(V.y));
  #endif
${HULL_MASK}
  vec3 color;
  if (distanceToEye >= uFogFar * 1.42) {
    // At this distance the fog already replaces the water color with the sky.
    color = skyAt(-V);
  } else {
    // Beyond the resolvable swell, fade the three periodic wave trains
    // into the irregular wind field rather than repeating parallel stripes.
    vec3 waves = swell(point, footprint) * (1.-.74*smoothstep(.33,2.4,footprint));
    // Filter the shortest ripples first. Grazing pixels cover a long
    // strip of sea but still resolve variation across the strip.
    float detailFade = 1.0 - smoothstep(0.10, 0.65, footprint);
    vec2 chop = waves.yz * .12;
    float foamLace=.42, impact=0.;
    if(uSurfaceDetail>.5){
      vec2 swellUV=mat2(.026,.015,-.012,.021)*point+vec2(.006,-.008)*uTime;
      vec2 longWind=texture2D(uWaveNormal,swellUV).rg*2.-1.;
      vec4 field=texture2D(uWaveNormal,point*.107+vec2(.012,-.009)*uTime+.086*longWind);
      vec2 ribbon=field.rg*2.-1.;
      foamLace=field.b;
      // Crosswind only needs the second fine sample near the observer.
      float crossFade = uWaterDetail>.5 ? detailFade : 1.-smoothstep(.025,.14,footprint);
      if (crossFade>.01) {
        vec2 crossUV=vec2(point.y*.18+point.x*.054,-point.x*.135+point.y*.041)+ribbon*.068;
        vec4 crossField=texture2D(uWaveNormal,crossUV+vec2(-.017,.014)*uTime);
        vec2 crossWind=crossField.rg*2.-1.;
        ribbon+=vec2(-crossWind.y,crossWind.x)*(.48+.19*uStorm)*crossFade;
        foamLace=max(foamLace,crossField.b*.62*crossFade);
        if (uWaterDetail>.5 && uRain>.02) {
          float age=fract(uTime*1.41+dot(point,vec2(.21,-.18)));
          impact=(1.-smoothstep(.028,.12,abs(crossField.a-age*.75)))*(1.-age)*uRain*detailFade;
          ribbon+=crossWind*impact*.91;
        }
        if (uWaterDetail>.5 && distanceToEye<32.) {
          vec2 smallUV=vec2(dot(point,vec2(.371,.182)),dot(point,vec2(-.146,.398)));
          vec4 capillary=texture2D(uWaveNormal,smallUV+crossWind*.05+uTime*vec2(.031,.024));
          float nearFade=(1.-smoothstep(20.,32.,distanceToEye))*detailFade;
          ribbon+=(capillary.gr*2.-1.)*(.20+.28*uStorm)*nearFade;
          foamLace=max(foamLace,capillary.b*.51*nearFade);
          if (uWaterDetail>1.5 && uStorm>.44 && footprint<.074) {
            // Short wind ripples interrupt the reflection only inside gusts.
            vec2 blown=point-46.*uDrift;
            float crossWave=sin(dot(blown,vec2(-2.2,4.7))+6.2*capillary.r);
            float phase=dot(blown,vec2(23.1,10.4))+2.4*crossWave+5.7*capillary.g+2.6*crossWind.y;
            float facet=sin(phase);
            float gust=smoothstep(-.15,.22,.76*crossWind.x+.58*(field.g*2.-1.)+.31*(capillary.r*2.-1.));
            gust*=nearFade*smoothstep(.44,.82,uStorm)*(1.-smoothstep(.028,.074,footprint));
            ribbon+=gust*(vec2(.91,.41)*(.27*facet)+vec2(-.41,.91)*(.066*crossWave));
            foamLace*=1.-gust*.35*(1.-smoothstep(-.35,.72,facet));
          }
        }
      }
      chop+=ribbon*.31*detailFade*(.56+.61*uStorm+.15*uRain);
      // A broad, oblique swell breaks up the horizontal bands beyond
      // the fine normal map's footprint, without changing buoyancy.
      chop+=longWind*(.21+.08*uStorm)*(1.-smoothstep(.35,4.,footprint));
    }
    vec3 N = normalize(vec3(-waves.y - chop.x, 1.0, -waves.z - chop.y));

    float fresnel = 0.024 + 0.976 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    vec3 reflection = reflect(-V, N);
    vec3 reflectedSky = skyAt(normalize(vec3(reflection.x, abs(reflection.y) + 0.002, reflection.z)));
    if (uUsePanorama > .5 && uReflections > .5) {
      vec3 horizon = normalize(vec3(reflection.x, max(0.04, reflection.y), reflection.z));
      vec3 light = texture2D(uCoastPanorama, coastPanoramaUV(horizon)).rgb;
      reflectedSky = mix(reflectedSky, log2(1.0 + light * .43) * vec3(.36,.43,.51) * mix(1.0,.068,uNight),
        mix(.67,.15,uNight));
    }
    if (uReflectClouds>.5 && uSurfaceDetail>.5 && reflection.y>0.) {
      float cover = cloudBank(marineCloudUV(reflection,uDrift),uSurfMask);
      float threshold = mix(.68,.285,uCloud);
      reflectedSky = mix(reflectedSky,uSkyHorizon * mix(.91,.42,uStorm),
        smoothstep(threshold-.06,threshold+.19,cover) * smoothstep(0.,.20,reflection.y)*.72);
    }

    float shore = 0.0;
    float shoalDistance = 10000.0;
    for (int i = 0; i < 5; i++) {
      vec4 island = uIslands[i];
      if (island.z < 0.5) continue;
      vec2 offset = point-island.xy;
      vec2 relative = offset/island.zw;
      float radius = length(relative);
      if (radius > 1.14 + 17./min(island.z,island.w)) continue;
      float bearing = fract(atan(relative.y, relative.x)*.15915494+1.);
      float contour = texture2D(uShoreProfile, vec2((bearing*24.+.5)/25.,(float(i)+.5)*.20)).r*2.;
      float d = (radius-contour)*length(offset)/max(.001,radius);
      shore = max(shore, 1.0 - smoothstep(-.8, 15., d));
      shoalDistance = min(shoalDistance, abs(d));
    }

    float crest = smoothstep(-.17,.29,waves.x+.082*(foamLace-.5));
    float extinction = exp(-(.34 + 2.8*(1.-shore)) / max(.48,abs(V.y)));
    float scattering = min(1., shore * .60 + extinction*.50 + crest*.27);
    vec3 water = mix(uDeep, uShallow, scattering) * mix(.64, 1.12, crest);
    vec2 skylight=mix(uSunDir.xz,uMoonDir.xz,uNight);
    float face=dot(N.xz,skylight);
    water *= max(.28,.90+face*(1.33+uStorm*.84))*mix(vec3(1.),vec3(.62,.81,.88),uStorm*.68+uRain*.25);
    // Thin water on the face of a breaking swell scatters the cold skylight.
    float lip=smoothstep(.026,.22,face)*smoothstep(-.05,.34,waves.x);
    water+=vec3(.022,.095,.092)*lip*(.5+.55*uStorm)*(1.-.94*uNight);
    water*=mix(1.,.85,uNight);
    float passing=belowPresence(point+N.xz*.64);
    vec2 emergence=emergingWater(point,uTime,foamLace);
    float shadow=max(passing,emergence.x*.87);
    water *= 1.-.78*shadow;
    water+=vec3(.002,.011,.014)*shadow*(.32+.68*crest)*(1.-.85*uNight);
    // Wave roughness spreads the reflection over the water. Keep its body color
    // visible along the low viewing angles from the pier and from the boat.
    float reflectedWeight = mix(.39, .70, smoothstep(22.0, 155.0, distanceToEye)) * uReflections;
    reflectedWeight *= mix(1.0, 0.72, uStorm);
    reflectedWeight *= 1.-.74*shadow;
    color = mix(water, reflectedSky * vec3(0.65, 0.74, 0.84), fresnel * reflectedWeight);
    // The sea has no shadow sampler. Attenuate reflected skylight beneath
    // the pier with a soft footprint taken from the actual harbor plan.
    vec2 pier = abs(point-vec2(${HARBOR.x.toFixed(3)},${HARBOR.z.toFixed(3)}))
      - vec2(${(HARBOR.width/2).toFixed(3)},${(HARBOR.depth/2).toFixed(3)});
    float shelter = 1.-smoothstep(-.4,1.35,max(pier.x,pier.y)+N.x*.63);
    color *= 1.-.62*shelter;
    color+=uSkyHorizon * impact*(.018+.016*(1.-uNight));

    float sun = max(dot(reflection, uSunDir), 0.0);
    float sunGlint = pow(sun, mix(95.0, 54.0, uStorm)) * .42 + pow(sun, 25.0) * 0.026;
    float sparkle=pow(sun,mix(640.,206.,uStorm))*detailFade;
    sunGlint+=sparkle*(1.9-1.3*uStorm);
    color += uSunColor * sunGlint * (1.0 - uNight) * (1.0 - uStorm * 0.74) * uSunGlow;
    float moon = max(dot(reflection, uMoonDir), 0.0);
    color += vec3(.34,.48,.69) * (pow(moon, 132.)*.72+pow(moon,29.)*.09) * uNight * (1.0 - uStorm * 0.82);
    color += vec3(.16,.24,.35) * uLightning * pow(max(0.,dot(reflection,marineStormLight())),7.);

    if (uLampOn > 0.0) {
      vec3 toLamp = uLampPos - vWorld;
      float lampDistance = length(toLamp);
      if (lampDistance < 48.0) {
        vec3 H = normalize(toLamp / max(lampDistance, 0.01) + V);
        float facing=max(dot(N,H),0.);
        float lampGlint=(pow(facing,115.)*.46+pow(facing,26.)*.052)*(1.-smoothstep(19.,48.,lampDistance));
        color+=uLampColor*lampGlint*uLampOn*(.32+.68*foamLace)*(1.-shelter);
      }
    }

    float pattern = uSurfaceDetail>.5 ?
      .19+.65*texture2D(uSurfMask,point*.11+vec2(.018,-.024)*uTime).g :
      waveFoam(point, uTime, footprint);
    float swash = sin(uTime*.88 - shoalDistance*1.35 + pattern*3.1);
    float shoal = (1.0-smoothstep(.6,5.7,shoalDistance))*smoothstep(.29,.64,pattern);
    float breaking = shoal*smoothstep(.26,.88,swash);
    float slope = length(waves.yz);
    float whitecap = smoothstep(.25, .46, waves.x + .32*slope + (pattern-.5)*.24) * (.09+uStorm*.62);
    float foam = smoothstep(0.43, 0.65, pattern + breaking * .19 + whitecap * .13)
      * max(breaking * 0.55, whitecap) * (1.0 - smoothstep(0.35, 2.2, footprint));
    float brokenRim=smoothstep(.23,.71,foamLace);
    float froth=.16+.64*brokenRim+.20*smoothstep(.64,.77,pattern);
    foam *= mix(froth,.32,smoothstep(.04,.40,footprint));
    // On a storm crest the churned foam widens on its windward edge; the same physical
    // swell phase and existing lace sample drive the change without another texture fetch.
    float spindrift=uStorm*lip*brokenRim*smoothstep(.57,.77,pattern)*(1.-smoothstep(.11,.42,footprint));
    float wash=(1.-smoothstep(.24,3.8,shoalDistance))*smoothstep(.31,.77,pattern+.18*swash);
    float seam=1.-smoothstep(.05,.42+footprint,abs(shoalDistance-.47-.35*swash-.38*foamLace));
    wash=max(wash,seam*brokenRim*.92);
    color*=1.-.33*(1.-smoothstep(.12,1.8,shoalDistance));
    foam = max(foam+spindrift*.21+wash*(.14+.44*brokenRim),wakeFoam(point, pattern)*(.35+.57*brokenRim));
    // Local contact at the hull. Transform with the same rolling frame
    // as the cutout so both the dark water and the froth follow the boat.
    if(dot(toBoat,toBoat)<5.) {
      vec3 local=(uWorldToHull*vec4(vWorld,1.)).xyz;
      float edge=length((local.xz-vec2(0.,.12))/vec2(.54,1.43));
      float contact=1.-smoothstep(.91,1.42,edge);
      color*=1.-contact*.45;
      foam=max(foam,contact*(.06+.37*brokenRim)*smoothstep(.24,.62,pattern));
    }
    // Narrow surface boils outline the submerged fins; the moving body stays below the foam.
    float pressure=passing*(1.-passing)*4.*smoothstep(.32,.68,pattern);
    foam=max(foam,max(pressure*.19,emergence.y*.78));
    color = mix(color, uFoamColor * mix(.86, .31, uNight), clamp(foam,0.,.92));

    // Elongated, broken reflection of the pile lantern at the home berth.
    vec3 guide=vec3(1.10,1.685,14.18)-vWorld;
    if(dot(guide,guide)<225.){
      float catchLight=max(0.,dot(N,normalize(normalize(guide)+V)));
      float rolloff=1.-smoothstep(3.,15.,length(guide));
      color+=vec3(.99,.52,.21)*(.14+.86*uNight)*rolloff*
        (.78*pow(catchLight,83.)+.14*pow(catchLight,19.))*(.32+.92*foamLace);
    }
    color += deckReflection(vWorld, crest);
    float localFog = smoothstep(uFogNear * 1.08, uFogFar, distanceToEye) * 0.34;
    color = mix(color, uFogColor, localFog);
    float seaMist = (1.0 - exp(-distanceToEye * 0.0038)) * exp(-max(cameraPosition.y, 0.0) * 0.11);
    color = mix(color, uFogColor, seaMist * mix(0.24, 0.37, uStorm));
    if (distanceToEye > uFogNear * 1.5) {
      color = mix(color, skyAt(-V), smoothstep(uFogNear * 1.5, uFogFar * 1.42, distanceToEye));
    }
  }

  gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Sample the short waves close to the observer and progressively widen the grid
// towards the horizon. World-space phase keeps the ocean in place as the grid follows the camera.
function oceanGeometry(THREE_REF, size, segments) {
  const rings = Math.max(24, Math.round(segments * 0.46));
  const sides = Math.max(48, segments);
  const cols = sides + 1;
  const positions = [], spacing = [], indices = [];
  const radius = (ring) => size * 0.78 * Math.expm1(ring / rings * 7.2) / Math.expm1(7.2);
  for (let ring = 0; ring <= rings; ring++) {
    const r = radius(ring);
    const step = Math.max(radius(ring + 1) - r, r * 2 * Math.PI / sides);
    for (let side = 0; side <= sides; side++) {
      const angle = (side % sides) * 2 * Math.PI / sides;
      positions.push(Math.sin(angle) * r, 0, Math.cos(angle) * r);
      spacing.push(step);
      if (ring === rings || side === sides) continue;
      const a = ring * cols + side;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, d);
      if (ring > 0) indices.push(a, d, b);
    }
  }
  const geometry = new THREE_REF.BufferGeometry();
  geometry.setAttribute('position', new THREE_REF.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('sampleSpacing', new THREE_REF.Float32BufferAttribute(spacing, 1));
  geometry.setIndex(indices);
  return geometry;
}

const segmentsFor = quality => quality === 'ultra' || quality === 'cinematic' ? 238 : quality === 'high' ? 190 : quality === 'medium' ? 146 : 92;

// Keep a fixed history in world space so the wake describes the actual turn, even
// after the helm straightens. No geometry, particles or render targets are created.
class BoatWake {
  constructor(T) {
    this.points=Array.from({length:8},()=>new T.Vector4());
    this.bounds=new T.Vector4();
    this.count=0;
  }

  update(boat, time, motion) {
    const wake=this.points;
    if (!boat || !motion || time<this.lastTime || this.boat!==boat) this.count=0;
    this.lastTime=time;
    this.boat=boat;
    if (!boat || !motion) return 0;
    while (this.count>0 && time-wake[this.count-1].z>=5.4) this.count--;
    const direction=Math.sign(boat.speed);
    if (!boat.mooredAt && Math.abs(boat.speed)>.25) {
      const x=boat.x+Math.sin(boat.heading)*direction*.28;
      const z=boat.z+Math.cos(boat.heading)*direction*.28;
      const power=Math.min(.91,.16+Math.abs(boat.speed)*.14)*motion;
      const gap=this.count ? Math.hypot(x-wake[0].x,z-wake[0].y) : Infinity;
      if (gap>8 || direction!==this.direction) this.count=0;
      this.direction=direction;
      if (this.count<2) {
        wake[1].set(x,z,time,power);
        this.count=2;
      } else if (Math.hypot(x-wake[1].x,z-wake[1].y)>1.65 || time-wake[1].z>.82) {
        this.count=Math.min(wake.length,this.count+1);
        for(let i=this.count-1;i>1;i--) wake[i].copy(wake[i-1]);
        wake[1].copy(wake[0]);
      }
      if(gap>.0001) wake[0].set(x,z,time,power);
    }
    if (this.count<2) return 0;
    this.bounds.set(Infinity,Infinity,-Infinity,-Infinity);
    for(let i=0;i<this.count;i++) {
      const p=wake[i], b=this.bounds;
      b.x=Math.min(b.x,p.x-6);b.y=Math.min(b.y,p.y-6);
      b.z=Math.max(b.z,p.x+6);b.w=Math.max(b.w,p.y+6);
    }
    return this.count;
  }
}

export function createOcean(THREE_REF = THREE, options = {}) {
  let segments = options.segments ?? segmentsFor(options.quality ?? 'high');
  const size = options.size ?? 1200;
  const islandUniform = Array.from({ length: 5 }, () => new THREE_REF.Vector4());
  const wake=new BoatWake(THREE_REF);
  let islandLayout;
  const uniforms = {
    uPixelScale:{value:1.28/720},
    uTime: { value: 0 },
    uStorm: { value: 0 },
    uNight: { value: 0 },
    uSunGlow: { value: 1 },
    uSunDir: { value: new THREE_REF.Vector3(-0.55, 0.36, -0.75).normalize() },
    uMoonDir: { value: new THREE_REF.Vector3(0.45, 0.62, 0.65).normalize() },
    uSunColor: { value: new THREE_REF.Color('#ffe6bd') },
    uSkyZenith: { value: new THREE_REF.Color('#4a7599') },
    uSkyHorizon: { value: new THREE_REF.Color('#c4d2d2') },
    uSkyGround: { value: new THREE_REF.Color('#2c3c44') },
    uDeep: { value: new THREE_REF.Color('#102a36') },
    uShallow: { value: new THREE_REF.Color('#2c6a6d') },
    uFoamColor: { value: new THREE_REF.Color('#c8d8d4') },
    uFogColor: { value: new THREE_REF.Color('#8fa6aa') },
    uFogNear: { value: 40 },
    uFogFar: { value: 180 },
    uLampPos: { value: new THREE_REF.Vector3(0, 12, 0) },
    uLampColor: { value: new THREE_REF.Color('#ffd98a') },
    uLampOn: { value: 0 },
    uDeckOrigin: { value: new THREE_REF.Vector3() },
    uDeckAxis: { value: new THREE_REF.Vector3() },
    uDeckColor: { value: new THREE_REF.Color() },
    uDeckCone: { value: new THREE_REF.Vector2() },
    uDeckRange: { value: 0 },
    uIslands: { value: islandUniform },
    uBelowAxis:{value:new THREE_REF.Vector4(0,0,0,1)},uBelowStrength:{value:0},
    uAwakeningSite:{value:new THREE_REF.Vector3(ABYSS_SITE.x,ABYSS_SITE.z,-1)},
    uShoreProfile:{value:null},uDrift:{value:new THREE_REF.Vector2()},
    uRain:{value:0},uLightning:{value:0},uCloud:{value:.45},uWaterDetail:{value:options.quality==='cinematic' ? 2 : 1},
    uReflections:{value:1},uReflectClouds:{value:1},
    uRichWater:{value:options.simple ? 0 : 1},
    uWakeCount:{value:0},uWakeBounds:{value:wake.bounds},uWake:{value:wake.points},
    uBoatCenter: { value: new THREE_REF.Vector2(1e5, 1e5) },
    uWorldToHull: { value: new THREE_REF.Matrix4() },
    uHullSections: { value: Array.from({ length: 6 }, () => new THREE_REF.Vector3()) },
    uBoatWaterline: { value: Array.from({ length: 24 }, () => new THREE_REF.Vector2()) },
    uCoastPanorama: { value: null },
    uUsePanorama: { value: 0 },
    uInshoreDetail:{value:0}, uSurfaceDetail: {value:0}, uWaveNormal:{value:null}, uSurfMask:{value:null},
  };

  let material;
  function richMaterial() {
    if (!material) {
      material=new THREE_REF.ShaderMaterial({...marineDerivativeOptions(options.renderer),
        vertexShader:VERT,fragmentShader:FRAG,uniforms,fog:false,toneMapped:false});
      if(options.renderer?.capabilities?.isWebGL2===false && !material.extensions.derivatives) {
        material.onBeforeRender=(renderer,scene,camera)=>{
          const height=renderer.getRenderTarget()?.height ?? renderer.domElement.height;
          uniforms.uPixelScale.value=2/(Math.max(1,height)*camera.projectionMatrix.elements[5]);
        };
      }
      material.userData.surfaceFamily='water';
      material.userData.surfaceSlot='ocean.surface';
    }
    return material;
  }
  const simple = new THREE_REF.ShaderMaterial({
    uniforms, toneMapped:false,
    vertexShader:`varying vec3 vWorld;
      void main() {
        vec4 p=modelMatrix*vec4(position,1.0); p.xz+=cameraPosition.xz;
        vWorld=p.xyz; gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:`${DECK_LIGHT}
      ${BELOW_SILHOUETTE}
      varying vec3 vWorld;
      uniform vec3 uDeep,uShallow,uFogColor,uLampPos,uLampColor;
      uniform float uLampOn,uTime,uFogNear,uFogFar,uInshoreDetail,uStorm;
      uniform sampler2D uWaveNormal;
      uniform vec2 uBoatCenter,uBoatWaterline[24]; uniform vec3 uHullSections[6]; uniform mat4 uWorldToHull;
      void main(){
        vec2 point=vWorld.xz;
        ${HULL_MASK}
        float distanceToEye=length(cameraPosition-vWorld);
        float band=smoothstep(.35,.8,sin(dot(point,vec2(.31,.67))+uTime*.65));
        vec3 sea=mix(uDeep,uShallow,.19+.14*band);
        if(uInshoreDetail>.5){
          vec4 wind=texture2D(uWaveNormal,point*.082+vec2(.012,-.009)*uTime);
          vec2 ripple=texture2D(uWaveNormal,mat2(.17,.09,.075,-.14)*point+wind.rg*.12-.016*uTime).rg;
          vec3 n=normalize(vec3(wind.r-.5,1.5,wind.g-.5)+vec3(ripple.g-.5,0.,.5-ripple.r)*.76);
          vec3 v=normalize(cameraPosition-vWorld);
          float glancing=1.-clamp(dot(n,v),0.,1.);
          sea*=.78+.48*wind.g+.25*(ripple.r-.5);
          sea=mix(sea,uFogColor,glancing*glancing*(.14+.26*ripple.g));
          sea+=uLampColor*uLampOn*.29*pow(max(0.,dot(n,normalize(v+normalize(uLampPos-vWorld)))),75.)
            *(1.-smoothstep(16.,48.,length(uLampPos-vWorld)));
          sea+=vec3(.11,.14,.15)*smoothstep(.63,.9,wind.b)*smoothstep(.63,.87,ripple.r)*uStorm;
        }
        float passing=belowPresence(point);
        vec2 emergence=emergingWater(point,uTime,band);
        sea *= 1.-.82*max(passing,emergence.x*.86);
        float foam=max(passing*(1.-passing)*.85*band,emergence.y*.64);
        sea=mix(sea,mix(uShallow,uFogColor,.53),foam);
        sea+=uLampColor*uLampOn*.08/(1.0+.03*dot(point-uLampPos.xz,point-uLampPos.xz));
        sea+=deckReflection(vWorld,band);
        gl_FragColor=vec4(mix(sea,uFogColor,smoothstep(uFogNear,uFogFar,distanceToEye)),1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE_REF.Mesh(oceanGeometry(THREE_REF,size,segments),options.simple ? simple : richMaterial());
  let spareGeometry,spareSegments;
  mesh.name = 'Океан';
  mesh.frustumCulled = false;
  // Let coastal structures reject hidden pixels before evaluating swell and scattering.
  mesh.renderOrder = 90;

  return {
    mesh,
    get material() { return material; },
    uniforms,
    setBelowShadow(pose) {
      uniforms.uBelowStrength.value=pose?.strength ?? 0;
      if(pose)uniforms.uBelowAxis.value.set(pose.x,pose.z,Math.sin(pose.heading),Math.cos(pose.heading));
    },
    setSimple(enabled) {
      mesh.material = enabled ? simple : richMaterial();
      uniforms.uRichWater.value=enabled ? 0 : 1;
      if(enabled) {wake.count=0;uniforms.uWakeCount.value=0;}
    },
    setFeatures(options) {
      uniforms.uInshoreDetail.value=options.shading==='diffuse' && options.sky ? 1:0;
      uniforms.uReflections.value=options.reflections===false ? 0 : 1;
      uniforms.uReflectClouds.value=options.reflections!==false && options.clouds!==false &&
        ['ultra','cinematic'].includes(options.waterQuality ?? options.profile ?? options.tier) ? 1 : 0;
    },
    setDetail(normal,foam) {
      uniforms.uWaveNormal.value=normal; uniforms.uSurfMask.value=foam;
      uniforms.uSurfaceDetail.value=1;
    },
    setPanorama(texture) {
      uniforms.uCoastPanorama.value = texture;
      uniforms.uUsePanorama.value = texture ? 1 : 0;
    },
    setQuality(quality) {
      uniforms.uWaterDetail.value=quality==='cinematic' ? 2 : ['high','ultra'].includes(quality) ? 1 : 0;
      const next = segmentsFor(quality);
      if (next === segments) return;
      const previous=mesh.geometry;
      if(spareSegments===next) mesh.geometry=spareGeometry;
      else {
        spareGeometry?.dispose();
        mesh.geometry=oceanGeometry(THREE_REF,size,next);
      }
      spareGeometry=previous;
      spareSegments=segments;
      segments = next;
    },
    update(state) {
      uniforms.uTime.value = state.time ?? 0;
      uniforms.uAwakeningSite.value.z=state.awakeningRise ?? -1;
      if (mesh.material!==simple) {
        uniforms.uStorm.value = state.storm ?? 0;
        uniforms.uNight.value = state.night ?? 0;
        uniforms.uSunGlow.value = state.sunGlow ?? 1;
        uniforms.uRain.value=state.rain ?? 0;
        uniforms.uLightning.value=state.lightning ?? 0;
        uniforms.uCloud.value=state.cloud ?? .45;
        if(state.drift) uniforms.uDrift.value.copy(state.drift);
        uniforms.uWakeCount.value=wake.update(state.vessel,uniforms.uTime.value,state.motion ?? 1);
        if (state.sunDir) uniforms.uSunDir.value.copy(state.sunDir).normalize();
        if (state.moonDir) uniforms.uMoonDir.value.copy(state.moonDir).normalize();
        if (state.sunColor) uniforms.uSunColor.value.copy(state.sunColor);
        if (state.skyZenith) uniforms.uSkyZenith.value.copy(state.skyZenith);
        if (state.skyHorizon) uniforms.uSkyHorizon.value.copy(state.skyHorizon);
        if (state.ground) uniforms.uSkyGround.value.copy(state.ground);
        if (state.foam) uniforms.uFoamColor.value.copy(state.foam);
      }
      if (state.deep) uniforms.uDeep.value.copy(state.deep);
      if (state.shallow) uniforms.uShallow.value.copy(state.shallow);
      if (state.fogColor) uniforms.uFogColor.value.copy(state.fogColor);
      if (state.fogNear !== undefined) uniforms.uFogNear.value = state.fogNear;
      if (state.fogFar !== undefined) uniforms.uFogFar.value = state.fogFar;
      if (state.lampPos) uniforms.uLampPos.value.copy(state.lampPos);
      if (state.lampOn !== undefined) uniforms.uLampOn.value = state.lampOn;
      const boat = state.boat;
      const deck = state.deckLamp;
      uniforms.uDeckRange.value = 0;
      if (boat && state.boatWaterline && state.hullSections) {
        boat.updateWorldMatrix(true, false);
        if (deck?.visible && deck.intensity > 0) {
          const origin = uniforms.uDeckOrigin.value.copy(deck.position).applyMatrix4(boat.matrixWorld);
          uniforms.uDeckAxis.value.copy(deck.target.position).applyMatrix4(boat.matrixWorld).sub(origin).normalize();
          uniforms.uDeckRange.value = deck.distance;
          uniforms.uDeckCone.value.set(Math.cos(deck.angle), Math.cos(deck.angle * (1 - deck.penumbra)));
          uniforms.uDeckColor.value.copy(deck.color).multiplyScalar(deck.intensity / 34);
        }
        uniforms.uBoatCenter.value.set(boat.matrixWorld.elements[12], boat.matrixWorld.elements[14]);
        uniforms.uWorldToHull.value.copy(boat.matrixWorld).invert();
        uniforms.uBoatWaterline.value = state.boatWaterline;
        uniforms.uHullSections.value = state.hullSections;
      } else uniforms.uBoatCenter.value.set(1e5, 1e5);
      if (mesh.material!==simple && state.islands && state.islands!==islandLayout) {
        islandLayout=state.islands;
        let texture=uniforms.uShoreProfile.value;
        if(!texture) {
          texture=new THREE_REF.DataTexture(new Uint8Array(25*islandUniform.length*4),25,islandUniform.length);
          texture.minFilter=texture.magFilter=THREE_REF.LinearFilter;
          uniforms.uShoreProfile.value=texture;
        }
        for (let i = 0; i < islandUniform.length; i++) {
          const island = state.islands[i];
          if (!island) {islandUniform[i].set(0,0,0,0);continue;}
          const w=island.w ?? island.radius ?? 8, d=island.d ?? w;
          islandUniform[i].set(island.x,island.z,w,d);
          for(let k=0;k<=24;k++) {
            const p=island.outline?.[k%24];
            const radius=p ? Math.hypot((p.x-island.x)/w,(p.z-island.z)/d) : 1;
            texture.image.data[(i*25+k)*4]=Math.min(255,Math.round(radius*127.5));
          }
        }
        texture.needsUpdate=true;
      }
    },
  };
}
