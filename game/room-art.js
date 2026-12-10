import {roomServiceMarks} from './coastal-service-marks.js';
// Each placement rests on an existing collidable fixture. The remaining half of
// the work surface stays clear for its key, document, handle or electrical control.
const fittings={
  'pine/fish':[[0,'fish-scale',-.06,0,.08],[1,'creel',.32,0,-.17],[3,'rigging',-.29,0,.08]],
  'pine/house':[[3,'bedding',-.20,0,.025],[2,'signals',.45,0,-.12]],
  'pine/shed':[[1,'rigging',-.48,0,.09],[3,'creel',.15,0,-.11]],
  'quarantine/ward':[[1,'infirmary',-.44,0,-.04],[3,'bedding',-.26,0,.06],[4,'bedding',.06,0,-.10],[5,'bedding',-.31,0,-.06]],
  'quarantine/wash':[[0,'infirmary',.47,0,.1],[2,'infirmary',.69,0,-.08]],
  'quarantine/radio':[[0,'signals',-.92,0,.08],[2,'signals',.55,0,-.14]],
  'breakwater/drydock':[[1,'rigging',.49,0,-.08],[3,'rigging',.57,0,-.04]],
  'breakwater/fort':[[2,'signals',.41,0,-.13]],
  'breakwater/signal':[[2,'signals',-.72,0,.11],[1,'rigging',.35,0,.08]],
  'breakwater/store':[[1,'rigging',-.55,0,.09]],
};
// Horizontal offsets use the authored local plan (X on N/S walls, Z on E/W).
// The back of each fixture rests just inside the 0.25 m stone or timber wall.
const wallFittings = {
  'pine/fish': ['net-loft', 'north', -3.48, .86],
  'pine/house': ['gearwall', 'west', -1.72, .87],
  'pine/shed': ['gearwall', 'south', -1.88, 1.06],
  'quarantine/ward': ['wardwall', 'south', -12.46, .83],
  'quarantine/wash': ['wardwall', 'north', 1.38, 1.00],
  'quarantine/radio': ['cablewall', 'north', 3.60, 1.05],
  'breakwater/drydock': ['gearwall', 'west', 6.62, .96],
  'breakwater/fort': ['cablewall', 'north', -9.35, .91],
  'breakwater/signal': ['cablewall', 'south', -3.72, 1.05],
  'breakwater/store': ['gearwall', 'north', -7.52, .89],
};

function wallMount(spec) {
  const [kind, side, across, height] = wallFittings[spec.id];
  const wallFace = .132;
  const northSouth = side === 'north' || side === 'south';
  const edge = northSouth ? spec.d / 2 : spec.w / 2;
  const sign = side === 'north' || side === 'west' ? -1 : 1;
  const normalYaw = {north:0, south:Math.PI, west:Math.PI/2, east:-Math.PI/2};
  return {
    kind, side, x:spec.x+(northSouth ? across : sign*(edge-wallFace)),
    y:spec.floor+height, z:spec.z+(northSouth ? sign*(edge-wallFace) : across),
    yaw:normalYaw[side],
  };
}
export function supplyRoom(THREE, room, observer) {
  const {spec,detail}=room,dx=Math.abs(observer.x-spec.x),dz=Math.abs(observer.z-spec.z);
  const near=dx<spec.w*.5+3 && dz<spec.d*.5+3;
  if(room.supply)return;
  if(!near || !fittings[spec.id] || !room.nativeArt)return;
  const shelf=room.supply=new THREE.Group();
  shelf.name='Оснащение · '+spec.name;(room.furnishings??detail).add(shelf);
  const marks=roomServiceMarks(THREE,spec);
  if(marks)shelf.add(marks);
  const placements=fittings[spec.id].map(([index,kind,x,z,yaw])=>{
    const f=spec.fixtures[index];
    const top=f.kind==='cot'?f.height*.82+.085:f.kind==='shelf'?f.height+.036:f.height-.017;
    return {kind,x:f.x+x,y:f.y+top,z:f.z+z,yaw};
  });
  placements.push(wallMount(spec));
  shelf.userData.ready=room.nativeArt.ready.then(()=>{
    if(detail.userData.retired)return;
    for(const p of placements){
      const model=room.nativeArt.worldModel(p.kind);
      model.name=spec.id+' / '+p.kind;
      model.position.set(p.x,p.y,p.z);model.rotation.y=p.yaw;shelf.add(model);
    }
  });
}
