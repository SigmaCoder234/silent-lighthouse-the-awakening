// The Below is an observation, with no collision volume, enemy target or combat state.
const clamp01 = n => Math.min(1,Math.max(0,n));
function sample(seed, day, index) {
  let n = (seed|0) ^ Math.imul(day,747796405) ^ Math.imul(index+1,2891336453);
  n=Math.imul(n^(n>>>16),2246822507);
  return ((n^(n>>>13))>>>0)/4294967296;
}

export function newBelowSchedule(expedition) {
  const day=expedition.awakeningCampaign?.day ?? 1;
  return {day,sequence:0,nextAt:44+sample(expedition.seed,day,0)*90,pass:null};
}

export function startBelow(survival,kind,point,preview=false) {
  const e=survival.islandThreats?.expedition, state=survival.belowEvent;
  if (!e || !state || !['underwater','distant'].includes(kind) || e.awakeningCampaign?.story?.awakened) return false;
  if (!preview && (!point.afloat || e.boat.mooredAt)) return false;
  const angle=(Number.isFinite(point.yaw)?point.yaw:0)+Math.PI;
  const direction=sample(e.seed,state.day,state.sequence+3)>.5 ? 1 : -1;
  const underwater=kind==='underwater';
  const lateral=underwater ? 2.8*direction : 16*direction;
  const ahead=underwater ? 7.8 : 61;
  // Cross the real course of a moving boat when the body is nearest the surface.
  const speed=e.boat.speed||0, seconds=underwater?9.8:5;
  const drive=e.boat.pulling?((e.boat.oars.left.drive+e.boat.oars.right.drive)*.5):0;
  let distance=speed*seconds;
  if(drive>0 && speed>=0){
    const effort=survival.rowEffort??1,target=e.cruiseSpeed()*drive*(.72+.28*effort);
    const ramp=Math.min(seconds,Math.abs(target-speed)/(2*(.6+.4*effort)));
    distance=target*seconds-.5*(target-speed)*ramp;
  }
  const lead=Math.min(85,Math.max(-15,distance));
  const x=point.x + Math.sin(angle)*ahead + Math.cos(angle)*lateral+Math.sin(e.boat.heading||0)*lead;
  const z=point.z + Math.cos(angle)*ahead - Math.sin(angle)*lateral+Math.cos(e.boat.heading||0)*lead;
  const heading=angle+direction*(Math.PI*.40+sample(e.seed,state.day,state.sequence+9)*.35);
  const variant=Math.floor(3*sample(e.seed,state.day,state.sequence+13));
  if (!preview && e.islands.some(i=>((x-i.x)/(i.w+5))**2+((z-i.z)/(i.d+5))**2<1)) return false;
  state.sequence++;
  state.pass={kind,x,z,heading,started:survival.time,duration:underwater ? 21 : 18,direction,variant};
  const echo=state.day>=15 && variant!==0;
  const caption=echo ? 'Из глубины дважды ответил низкий гул' :
    underwater ? 'Под килем медленно прошла огромная тень' : 'За волнами показалась тёмная спина';
  survival.audioCue(echo?'belowEcho':'below',point,underwater?.72:.46,caption);
  state.nextAt=survival.time+Math.max(155,310-state.day*4)+sample(e.seed,state.day,state.sequence)*170;
  return true;
}

export function belowPose(state,time) {
  const pass=state?.pass;
  if (!pass) return null;
  const phase=clamp01((time-pass.started)/pass.duration);
  const offset=(phase-.50)*(pass.kind==='underwater'?62:32);
  return {kind:pass.kind,x:pass.x+Math.sin(pass.heading)*offset,z:pass.z+Math.cos(pass.heading)*offset,
    heading:pass.heading,variant:pass.variant??0,phase,strength:Math.sin(Math.PI*phase)**.75};
}

export function stepBelow(s,point) {
  const world=s.islandThreats?.expedition, story=world?.awakeningCampaign?.story;
  if (!story) return;
  const state=s.belowEvent ??=newBelowSchedule(world);
  if (state.pass && (story.awakened || s.time>=state.pass.started+state.pass.duration)) state.pass=null;
  if (!state.pass && !story.awakened && s.time>=state.nextAt && point.afloat && !world.boat.mooredAt) {
    const coin=sample(world.seed,state.day,state.sequence+7);
    if (!startBelow(s,coin>.47?'underwater':'distant',point)) state.nextAt=s.time+32;
  }
  s.belowPose=belowPose(state,s.time);
  s.belowShadow=s.belowPose?.kind==='underwater' ? s.belowPose : null;
  const pose=s.belowPose;
  if(pose?.kind==='distant' && pose.variant===2 && pose.phase>=.61 && !state.pass.impactHeard){
    state.pass.impactHeard=true;
    s.audioCue('belowFall',{x:pose.x,y:0,z:pose.z,zone:'sea'},.94,'С моря донёсся тяжёлый плеск');
  }
}
