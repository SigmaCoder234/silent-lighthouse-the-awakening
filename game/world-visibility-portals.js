import {HARBOR} from './harbor-art-layout.js';

const margin=.14;

function box(T,x0,y0,z0,x1,y1,z1) {
  return new T.Box3(new T.Vector3(x0,y0,z0),new T.Vector3(x1,y1,z1));
}

function opening(T,x,z,width,bottom,top,side,door) {
  const acrossX=side==='north'||side==='south';
  const half=width*.5+margin;
  const dx=acrossX?half:margin,dz=acrossX?margin:half;
  return {box:box(T,x-dx,bottom-margin,z-dz,x+dx,top+margin,z+dz),door};
}

export function shopRoom(T) {
  const h=HARBOR,front=h.z-h.depth/2;
  return {
    box:box(T,h.x-h.width/2,h.y,h.z-h.depth/2,h.x+h.width/2,h.y+h.eaves,h.z+h.depth/2),
    openings:[
      opening(T,h.x-h.doorX,front,h.doorWidth,h.y,h.y+2.42,'north'),
      opening(T,h.x,front,2.7,h.y+.98,h.y+2.47,'north'),
    ],
  };
}

export function islandRoom(T,room) {
  const {spec}=room;
  const {x,z,w,d,floor,wallHeight}=spec;
  const openings=[];
  for(const entry of spec.entries) {
    // Internal dividers cannot connect the room to outdoors.
    if(Math.abs(entry.x-x)<w/2-.35 && Math.abs(entry.z-z)<d/2-.35)continue;
    const door=room.doors?.find(item=>item.id===entry.id);
    openings.push(opening(T,entry.x,entry.z,entry.width,floor,floor+2.30,entry.side,door));
  }
  for(const window of spec.windows) {
    openings.push(opening(T,window.x,window.z,window.width,floor+.97,floor+2.65,window.side));
  }
  const roomBox=box(T,x-w/2,floor,z-d/2,x+w/2,floor+wallHeight,z+d/2);
  const roomView={box:roomBox,openings};
  if(spec.divider){
    const [axis,fixed,offset,width,style]=spec.divider,across=axis==='z'?'x':'z';
    const plane=spec[axis]+fixed,center=spec[across]+offset;
    const gate=room.doors?.find(d=>d.id===spec.id+'/divider');
    const top=style==='metal'?floor+2.22:roomBox.max.y;
    const aperture=opening(T,axis==='z'?center:plane,axis==='z'?plane:center,width,
      floor,top,axis==='z'?'north':'west',gate);
    roomView.divider={axis,across,plane,center,half:width*.5,floor,aperture,box:roomBox,active:false};
  }
  return roomView;
}

// Keep the full aperture during both directions of hinge travel. Only a
// settled closed door seals the passage. Unknown doors remain open.
function allowsSight(portal,opened) {
  const door=portal.door;
  if(!door || !opened || !door.pivot.userData.hingeMotion)return true;
  return opened.has(door.id)||Math.abs(door.pivot.rotation.y-door.yaw)>.003;
}

// Evaluate the actual camera once for the room. Exterior observers can look
// through multiple windows. Around a wall/hinge keep the original render list.
export function prepareDivider(room,eye,frustum,opened) {
  const d=room.divider;
  d.active=safelyInside(room,eye) && Math.abs(eye[d.axis]-d.plane)>.25;
  if(!d.active)return;
  d.open=allowsSight(d.aperture,opened);
  d.seesGap=frustum.intersectsBox(d.aperture.box);
  if(d.open && d.seesGap)d.active=false;
}

// Both endpoints are inside a convex enclosure and on opposite sides of its
// wall. The intersection with the centre plane is enough to prove a blockage.
// The loose bounds include all eight corner rays without allocating vectors.
export function behindDivider(d,box,eye) {
  if(!d.active)return false;
  const axis=d.axis,side=eye[axis]<d.plane?-1:1;
  if(side<0?box.min[axis]<=d.plane+.15:box.max[axis]>=d.plane-.15)return false;
  if(!d.seesGap)return true;
  const t0=(d.plane-eye[axis])/(box.min[axis]-eye[axis]);
  const t1=(d.plane-eye[axis])/(box.max[axis]-eye[axis]);
  const near=Math.min(t0,t1),far=Math.max(t0,t1),cross=d.across;
  const left=box.min[cross]-eye[cross],right=box.max[cross]-eye[cross];
  const xmin=eye[cross]+left*(left<0?far:near),xmax=eye[cross]+right*(right>0?far:near);
  if(xmax<d.center-d.half-.06||xmin>d.center+d.half+.06)return true;
  // The door has clearance at the sill, jambs and lintel. Only the known
  // opaque central face of a settled leaf is used to seal a set of rays.
  if(d.open||xmin<d.center-d.half+.09||xmax>d.center+d.half-.09)return false;
  const bottom=box.min.y-eye.y,top=box.max.y-eye.y;
  return eye.y+bottom*(bottom<0?far:near)>d.floor+.08 &&
    eye.y+top*(top>0?far:near)<d.floor+2.15;
}

export function safelyInside(room,eye) {
  const {min,max}=room.box;
  return eye.x>min.x+margin && eye.x<max.x-margin &&
    eye.z>min.z+margin && eye.z<max.z-margin &&
    eye.y>min.y+margin && eye.y<max.y-margin;
}

export function seesOpening(room,eye,frustum,opened) {
  const {min,max}=room.box;
  // Near a wall either side is possible; a camera can straddle the doorway.
  if(room.box.distanceToPoint(eye)<margin && !safelyInside(room,eye))return true;
  for(const portal of room.openings) {
    if(!allowsSight(portal,opened)||!frustum.intersectsBox(portal.box))continue;
    const p=portal.box;
    // From outside a convex enclosure the first point of entry must
    // lie on a face that points towards the observer. Unknown faces stay.
    if(!room.box.containsPoint(eye)) {
      if(p.max.x<min.x+.35 && eye.x>min.x+margin)continue;
      if(p.min.x>max.x-.35 && eye.x<max.x-margin)continue;
      if(p.max.z<min.z+.35 && eye.z>min.z+margin)continue;
      if(p.min.z>max.z-.35 && eye.z<max.z-margin)continue;
    }
    return true;
  }
  return false;
}
