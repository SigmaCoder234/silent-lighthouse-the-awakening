import { weatherDensity } from './surface-library.js';
import { HARBOR } from './harbor-art-layout.js';
import { MARINE_SWELL, HULL_SWELL } from './ocean.js';

const harborShadow=/* glsl */`
  float harborBlocks(vec3 origin,vec3 p) {
    vec3 travel=p-origin;
    vec3 safe=mix(vec3(.00001),travel,step(vec3(.00001),abs(travel)));
    vec3 a=(vec3(${HARBOR.x-HARBOR.width/2},${HARBOR.y},${HARBOR.z-HARBOR.depth/2})-origin)/safe;
    vec3 b=(vec3(${HARBOR.x+HARBOR.width/2},${HARBOR.y+HARBOR.eaves},${HARBOR.z+HARBOR.depth/2})-origin)/safe;
    vec3 enter=min(a,b), leave=max(a,b);
    return step(max(0.,max(max(enter.x,enter.y),enter.z)),min(1.,min(min(leave.x,leave.y),leave.z)));
  }
`;

export function bindBeamFootprint(material,water) {
  material.userData.surfaceSlot='night.beamSurface';
  material.userData.surfaceFamily='water';
  material.onBeforeCompile=shader=>{
    for(const name of ['uTime','uStorm','uRichWater','uLampPos','uWaveNormal','uSurfaceDetail','uBoatCenter','uWorldToHull']) {
      shader.uniforms[name]=water[name];
    }
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
      ${MARINE_SWELL}
      ${HULL_SWELL}
      uniform float uRichWater;
      varying vec3 vWaterReceiver;
      varying vec2 vReceiverSlope;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vec3 p=(modelMatrix*vec4(transformed,1.)).xyz;
        vec3 wave=vec3(0.);
        if(uRichWater>.5) {
          wave=swell(p.xz,0.);
          wave.x=hullSwell(p,wave.x);
        }
        transformed.y+=wave.x;
        vWaterReceiver=p+vec3(0.,wave.x,0.);vReceiverSlope=wave.yz;`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      uniform float uTime,uRichWater,uSurfaceDetail;
      uniform sampler2D uWaveNormal;
      uniform vec3 uLampPos;
      uniform mat4 uWorldToHull;
      uniform vec2 uBoatCenter;
      varying vec3 vWaterReceiver;
      varying vec2 vReceiverSlope;
      ${harborShadow}`)
      .replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
        if(harborBlocks(uLampPos,vWaterReceiver)>.5) discard;
        // The hull is a moving occluder, even during a tight turn. Intersect
        // the light ray with the gunwale plane in the boat's rolling frame.
        if(distance(uBoatCenter,vWaterReceiver.xz)<3.){
          vec3 a=(uWorldToHull*vec4(uLampPos,1.)).xyz;
          vec3 b=(uWorldToHull*vec4(vWaterReceiver,1.)).xyz;
          vec2 cut=mix(b.xz,a.xz,clamp((.36-b.y)/max(.001,a.y-b.y),0.,1.));
          diffuseColor.a*=smoothstep(.85,1.12,length((cut-vec2(0.,.16))/vec2(.65,1.55)));
        }
        if(uRichWater>.5 && uSurfaceDetail>.5) {
          vec4 wave=texture2D(uWaveNormal,vWaterReceiver.xz*.107+vec2(.012,-.009)*uTime);
          vec2 slope=vReceiverSlope+(wave.rg*2.-1.)*.3;
          vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
          vec3 lamp=normalize(uLampPos-vWaterReceiver),eye=normalize(cameraPosition-vWaterReceiver);
          float glint=pow(max(0.,dot(n,normalize(lamp+eye))),57.);
          diffuseColor.a*=.15+.54*wave.b+1.65*glint;
        }`);
  };
  material.customProgramCacheKey=()=> 'maritime-beam-footprint-v1';
}

export const shaftFunctions=/* glsl */`
  uniform float uShaftRays[30];
  uniform vec3 uShaftOrigin;
  uniform vec2 uShaftForward;
  // horizontal spread, vertical spread, vertical slope, length
  uniform vec4 uShaftSize;
  uniform float uShaftNear,uShaftPower,uShaftDensity,uShaftDetail,uShaftClock;
  uniform sampler2D uShaftNoise;
  ${harborShadow}
  vec3 beamSpace(vec3 p) {
    float z=dot(p.xz,uShaftForward);
    return vec3(dot(p.xz,vec2(uShaftForward.y,-uShaftForward.x))/uShaftSize.x,
      (p.y-z*uShaftSize.z)/uShaftSize.y,z);
  }

  // Intersection of a view ray with the positive half of an elliptical cone,
  // bounded by its lens and by this pixel's fog-truncated far surface.
  float integratedShaft(vec3 eye,vec3 hit) {
    vec3 toSurface=hit-eye;
    float farT=length(toSurface);
    vec3 ray=toSurface/max(.0001,farT);
    vec3 e=beamSpace(eye-uShaftOrigin),d=beamSpace(ray);
    float low=0.,high=farT;
    if(abs(d.z)>.00001) {
      vec2 ends=(vec2(uShaftNear,uShaftSize.w)-e.z)/d.z;
      low=max(low,min(ends.x,ends.y));high=min(high,max(ends.x,ends.y));
    } else if(e.z<uShaftNear || e.z>uShaftSize.w) return 0.;
    float a=dot(d.xy,d.xy)-d.z*d.z, b=dot(e.xy,d.xy)-e.z*d.z;
    float c=dot(e.xy,e.xy)-e.z*e.z;
    if(abs(a)<.00001) {
      if(abs(b)>.00001) {
        float boundary=-c/(2.*b);
        if(b>0.) high=min(high,boundary);else low=max(low,boundary);
      } else if(c>0.)return 0.;
    } else {
      float discriminant=b*b-a*c;
      if(discriminant<=0.) {if(a>0.)return 0.;}
      else {
        float root=sqrt(discriminant);
        vec2 t=vec2(-b-root,-b+root)/a;
        float first=min(t.x,t.y),last=max(t.x,t.y);
        if(a>0.) {low=max(low,first);high=min(high,last);}
        else if(low<first)high=min(high,first);
        else low=max(low,last);
      }
    }
    if(high<=low)return 0.;
    float middle=.5*(low+high);
    vec3 mean=e+d*middle;
    vec3 midWorld=eye+ray*middle;
    float radius=length(mean.xy)/max(.001,mean.z);
    float radial=(1.-smoothstep(.05,.94,radius))*(1.-.44*radius);
    float range=uShaftSize.w;
    if(uShaftRays[0]>0.) {
      float lane=clamp(.5-.5*atan(mean.x*uShaftSize.x,max(mean.z,.001))/atan(uShaftSize.x),0.,1.)*29.;
      int bin=min(int(lane),28);
      range=mix(uShaftRays[bin],uShaftRays[bin+1],lane-float(bin));
    }
    float travel=length(midWorld.xz-uShaftOrigin.xz);
    float axial=travel/max(range,.01);
    float phase=max(0.,-dot(ray.xz,uShaftForward));
    float path=exp(-(.004+.007*uShaftDensity)*(travel+middle));
    float falloff=(1.-smoothstep(.66,1.,axial))*(1.22+.66*exp(-axial*6.))*path
      *(1.+.48*phase*phase)/(1.+.0017*mean.z*mean.z);
    float noise=1.;
    if(uShaftDetail>.5) {
      vec2 wind=vec2(uShaftClock*.004,-uShaftClock*.0029);
      vec2 uv=midWorld.xz*.052+midWorld.y*vec2(.032,-.041)+wind;
      noise=.70+.62*texture2D(uShaftNoise,uv).r;
      if(uShaftDetail>1.5) noise*=.85+.29*texture2D(uShaftNoise,uv*2.7-wind*1.6).b;
    }
    float lengthFactor=1.-exp(-(high-low)*.24);
    return uShaftPower*(.48+uShaftDensity*.93)*lengthFactor*falloff*radial*noise*(1.-harborBlocks(uShaftOrigin,midWorld));
  }
`;

export function shaftUniforms(T) {
  return {
    uShaftRays:{value:new Float32Array(30)},
    uShaftOrigin:{value:new T.Vector3()},uShaftForward:{value:new T.Vector2(0,1)},
    uShaftSize:{value:new T.Vector4(.3,.12,0,32)},uShaftNear:{value:.04},
    uShaftPower:{value:0},uShaftDensity:{value:0},uShaftDetail:{value:0},
    uShaftClock:{value:0},uShaftNoise:weatherDensity,
  };
}

export function makeMarineShaft(T,color,segments=32) {
  const uniforms=shaftUniforms(T);
  const material=new T.MeshBasicMaterial({color,opacity:.27,transparent:true,side:T.BackSide,
    depthTest:true,depthWrite:false,blending:T.AdditiveBlending,fog:false});
  material.userData.surfaceSlot='night.beamVolume';
  material.userData.surfaceFamily='weather-density';
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vShaftWorld;')
      .replace('#include <project_vertex>','#include <project_vertex>\n vShaftWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vShaftWorld;\n'+shaftFunctions)
      .replace('#include <alphatest_fragment>','#include <alphatest_fragment>\n diffuseColor.a*=integratedShaft(cameraPosition,vShaftWorld);');
  };
  material.customProgramCacheKey=()=> 'maritime-elliptical-shaft-v1';
  const geometry=new T.BufferGeometry();
  const positions=new T.Float32BufferAttribute(new Float32Array((segments+2)*3),3);
  positions.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',positions);
  const rings=[],indices=[];
  for(let i=0;i<segments;i++) {
    const phi=2*Math.PI*i/segments;
    rings.push([Math.cos(phi),Math.sin(phi)]);
    const current=i+2,next=(i+1)%segments+2;
    indices.push(0,next,current,1,current,next);
  }
  geometry.setIndex(indices);
  const mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;
  mesh.visible=false;
  mesh.name='Рассеяние света в морской дымке';
  return {
    mesh,uniforms,
    update(x,y,z,dx,dz,spread,height,slope,length,near,power,env,clock,quality,rays) {
      uniforms.uShaftOrigin.value.set(x,y,z);
      uniforms.uShaftForward.value.set(dx,dz);
      uniforms.uShaftSize.value.set(spread,height,slope,length);
      uniforms.uShaftNear.value=near;
      if(rays)uniforms.uShaftRays.value.set(rays);
      else uniforms.uShaftRays.value[0]=0;
      uniforms.uShaftPower.value=power;
      uniforms.uShaftDensity.value=Math.min(1,.17+(env?.storm??0)*.48+(env?.rain??0)*.55);
      uniforms.uShaftDetail.value=!weatherDensity.value ? 0 : quality==='cinematic' ? 2 :
        quality==='ultra' || quality==='high' ? 1 : 0;
      uniforms.uShaftClock.value=clock;
      const last=rays ? rays.length-1 : 0;
      const central=rays ? rays[Math.floor(last*.5)] : length;
      const halfAngle=Math.atan(spread);
      positions.setXYZ(0,x,y,z);
      positions.setXYZ(1,x+central*dx,y+slope*central,z+central*dz);
      for(let i=0;i<segments;i++) {
        const [cx,cy]=rings[i],lateral=cx*spread;
        let along=length;
        if(rays) {
          const index=Math.max(0,Math.min(last,(Math.atan(lateral)/halfAngle*.5+.5)*last));
          // Positive right in this basis is decreasing simulation azimuth.
          const lo=Math.floor(index),blend=index-lo;
          along=(rays[last-lo]*(1-blend)+rays[last-Math.min(last,lo+1)]*blend)/Math.hypot(1,lateral);
        }
        positions.setXYZ(i+2,x+along*(dx+dz*lateral),y+along*(slope+height*cy),z+along*(dz-dx*lateral));
      }
      positions.needsUpdate=true;
    }
  };
}
