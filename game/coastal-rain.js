import { weatherDensity } from './surface-library.js';

export const maritimeWind={value:new Float32Array(4)};

export function bindMarineMist(material,drift) {
  material.userData.surfaceSlot='night.denseFog';
  material.userData.surfaceFamily='weather-density';
  material.onBeforeCompile=shader=>{
    shader.uniforms.uMistField=weatherDensity;
    shader.uniforms.uMistFlow={value:drift};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vMistWorld;')
      .replace('#include <project_vertex>',`#include <project_vertex>
        vec4 mistPosition=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          mistPosition=instanceMatrix*mistPosition;
        #endif
        vMistWorld=(modelMatrix*mistPosition).xyz;`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vMistWorld;
      uniform vec2 uMistFlow;
      uniform sampler2D uMistField;`)
      .replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
        vec2 uvMist=vMistWorld.xz*.052 + vMistWorld.y*vec2(.064,-.048)-uMistFlow;
        vec3 eddies=texture2D(uMistField,uvMist).rgb;
        float local=distance(cameraPosition,vMistWorld);
        diffuseColor.a*= (.28+.97*smoothstep(.22,.80,eddies.r*.71+eddies.b*.29))
          *smoothstep(.75,5.8,local)*smoothstep(-.4,.42,vMistWorld.y);`);
  };
  material.customProgramCacheKey=()=> 'maritime-fog-bank-v1';
}

export function maritimeFlash(time,weather) {
  const rain=weather?.rain ?? 0, wind=weather?.strength ?? 0;
  if (rain<.72 || wind<.65) return 0;
  // One diffuse intracloud pulse per distant cell. No camera-wide strobe.
  const cycle=Math.floor(time/25);
  const at=6+8*(.5+.5*Math.sin(cycle*12.7+.3));
  const age=time-cycle*25-at;
  if(age<0 || age>1.3) return 0;
  const peak=Math.min(1,age/.20);
  return peak*peak*(3-2*peak)*Math.exp(-3.1*Math.max(0,age-.20))*
    Math.min(1,(rain-.72)*4)*Math.min(1,(wind-.65)*4.7);
}

export function updateMarineWeather(T,env,weather,dt,clock,enabled,motion) {
  const blend=dt>0 && env.drift ? 1-Math.exp(-dt*.78) : 1;
  const rain=enabled ? weather?.rain ?? 0 : 0;
  const wind=enabled ? weather?.strength ?? 0 : 0;
  env.rain=enabled ? (env.rain ?? rain)+(rain-(env.rain ?? rain))*blend : 0;
  env.windStrength=enabled ? (env.windStrength ?? wind)+(wind-(env.windStrength ?? wind))*blend : 0;
  env.lightning=enabled && motion>0 ? maritimeFlash(clock,weather)*Math.min(1,motion) : 0;
  env.drift ??= new T.Vector2();
  env.drift.x+=dt*(.0011+(enabled ? weather?.windX ?? 0 : 0)*.010);
  env.drift.y+=dt*(.00036+(enabled ? weather?.windZ ?? 0 : 0)*.010);
  const gust=maritimeWind.value;
  gust[0]=enabled ? weather?.windX ?? 0 : 0;
  gust[1]=enabled ? weather?.windZ ?? 0 : 0;
  gust[2]=env.windStrength;gust[3]=clock;
}

// A single streamed line buffer follows the observer. Drop locations are in
// world space, so turning or walking does not drag the shower with the camera.
export class CoastalRain {
  constructor(T,scene) {
    const count=96, sprayCapacity=20;
    this.seeds=new Float32Array(count*3);
    let seed=0x5ea771;
    for(let i=0;i<this.seeds.length;i++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      this.seeds[i]=seed/4294967296;
    }
    this.positions=new T.BufferAttribute(new Float32Array((count+sprayCapacity)*6),3);
    this.positions.setUsage(T.DynamicDrawUsage);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',this.positions);
    this.light={
      uDropNight:{value:0},uDropFlash:{value:0},uShaftOrigin:{value:new T.Vector3()},
      uShaftAim:{value:new T.Vector3()},uShaftRange:{value:0},uShaftCos:{value:1},
      uBowOrigin:{value:new T.Vector3()},uBowAim:{value:new T.Vector3()},uBowRange:{value:0},
    };
    const material=new T.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.38,depthWrite:false});
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,this.light);
      shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
        uniform float uDropNight,uDropFlash,uShaftRange,uShaftCos,uBowRange;
        uniform vec3 uShaftOrigin,uShaftAim,uBowOrigin,uBowAim;
        varying vec3 vDropTint;
        float rainLamp(vec3 p,vec3 origin,vec3 aim,float reach,float cutoff) {
          vec3 ray=p-origin;float d=length(ray);
          if(d>=reach) return 0.;
          float facing=dot(ray/max(.001,d),aim);
          return smoothstep(cutoff,min(.999,cutoff+.052),facing)*(1.-smoothstep(reach*.36,reach,d));
        }`).replace('#include <project_vertex>',`#include <project_vertex>
        float tower=rainLamp(position,uShaftOrigin,uShaftAim,uShaftRange,uShaftCos);
        float deck=rainLamp(position,uBowOrigin,uBowAim,uBowRange,.865);
        vDropTint=mix(vec3(.48,.62,.67),vec3(.09,.15,.22),uDropNight)+
          vec3(1.,.72,.38)*(tower*.95+deck*1.35)+vec3(.51,.63,.81)*uDropFlash;`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vDropTint;')
        .replace('#include <color_fragment>','#include <color_fragment>\n diffuseColor.rgb *= vDropTint;');
    };
    this.mesh=new T.LineSegments(geometry,material);
    this.mesh.name='Дождь над рейдом';
    this.mesh.visible=false;
    this.mesh.frustumCulled=false;
    scene.add(this.mesh);
  }

  update(eye,weather,clock,exposed,detailScale=1,profile,environment,vessel,oceanUniforms,spot) {
    const rain=environment?.rain ?? weather?.rain ?? 0;
    const mesh=this.mesh;
    const speed=vessel && !vessel.mooredAt ? Math.abs(vessel.speed) : 0;
    const distanceToBoat=vessel ? Math.hypot(eye.x-vessel.x,eye.y,eye.z-vessel.z) : Infinity;
    const spray=speed>1.2 && distanceToBoat<Math.min(20,profile?.particles??20);
    mesh.visible=exposed && (rain>.008 || spray);
    if (!mesh.visible) return;
    // At full size the original volume fits inside a 16 m sphere, including
    // the tips of the drops. Keep its world-space pattern at normal ranges.
    const extent=Math.min(1,Math.max(0,profile?.particles??16)/16);
    const density=Math.min(1,Math.max(0,detailScale));
    const count=Math.ceil(Math.min(1,rain)*this.seeds.length/3*extent*extent*density);
    const sprayCount=spray ? Math.ceil(Math.min(1,speed*.13)*20*density*extent) : 0;
    if(!count && !sprayCount){mesh.visible=false;return;}
    if(this.updated===clock && this.eyeX===eye.x && this.eyeY===eye.y && this.eyeZ===eye.z
        && this.extent===extent && this.count===count && !environment)return;
    this.updated=clock;
    this.eyeX=eye.x;this.eyeY=eye.y;this.eyeZ=eye.z;this.extent=extent;this.count=count;
    const wrap=(v,size)=>v-size*Math.floor(v/size);
    const windX=(weather?.windX??0)*3,windZ=(weather?.windZ??0)*3;
    const width=20*extent,height=12*extent;
    const p=this.positions.array;
    for(let i=0;i<count;i++) {
      const idx=3*i;
      const x=eye.x+wrap(this.seeds[idx]*width+clock*windX-eye.x,width)-width/2;
      const y=eye.y+wrap(this.seeds[idx+1]*height-clock*(7+rain)-eye.y,height)-5*extent;
      const z=eye.z+wrap(this.seeds[idx+2]*width+clock*windZ-eye.z,width)-width/2;
      const j=6*i;
      p[j]=x;p[j+1]=y;p[j+2]=z;
      p[j+3]=x+windX*.035*extent;p[j+4]=y-(.25+rain*.15)*extent;p[j+5]=z+windZ*.035*extent;
    }
    if (sprayCount) {
      const direction=Math.sign(vessel.speed),dx=Math.sin(vessel.heading)*direction,dz=Math.cos(vessel.heading)*direction;
      for(let i=0;i<sprayCount;i++) {
        const seed=this.seeds[i*3],age=(clock*(1.9+seed)+this.seeds[i*3+1])%1,side=i%2 ? 1 : -1;
        const outward=side*(.35+age*(.49+speed*.075));
        const forward=1.0-age*(.80+speed*.12);
        const x=vessel.x+dx*forward+dz*outward, z=vessel.z+dz*forward-dx*outward;
        const y=.10+(2.2+speed*.17)*age*(1.-age)*(.35+seed*.5);
        const j=(i+count)*6;
        p[j]=x;p[j+1]=y;p[j+2]=z;
        p[j+3]=x+dz*side*.043;p[j+4]=y+.045*(1.-2.*age);p[j+5]=z-dx*side*.043;
      }
    }
    const light=this.light;
    light.uDropNight.value=environment?.night ?? 0;
    light.uDropFlash.value=environment?.lightning ?? 0;
    light.uShaftRange.value=spot?.visible ? spot.distance : 0;
    if(spot?.visible) {
      light.uShaftOrigin.value.copy(spot.position);
      light.uShaftAim.value.copy(spot.target.position).sub(spot.position).normalize();
      light.uShaftCos.value=Math.cos(spot.angle);
    }
    light.uBowRange.value=oceanUniforms?.uDeckRange.value ?? 0;
    if(light.uBowRange.value>0) {
      light.uBowOrigin.value.copy(oceanUniforms.uDeckOrigin.value);
      light.uBowAim.value.copy(oceanUniforms.uDeckAxis.value);
    }
    mesh.geometry.setDrawRange(0,(count+sprayCount)*2);
    this.positions.needsUpdate=true;
  }
}
