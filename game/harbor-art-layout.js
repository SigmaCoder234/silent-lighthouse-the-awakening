// Metres, with (0,0) at the centre of the shop floor. The front door faces home.
// The same footprints drive the visual model, player support and boat collision.
export const HARBOR = Object.freeze({
  x:-4.4, y:.90, z:21.5, width:8.4, depth:6.4, eaves:3.05,
  doorX:-3.15, doorWidth:1.55,
  bench:{x:.27, z:-.10, w:2.48, d:1.04},
  backRacks:[-2.67,-.70,1.35], rackZ:-2.76, rackWidth:1.75, rackDepth:.55,
  cabinet:{x:3.76,z:-.55,w:.70,d:3.56},
  leftStore:{x:-3.82,z:.03,w:.56,d:2.24},
  bridge:{x:-1.25,z:16.80,w:1.50,d:3.40},
  head:{x:-.55,z:15.10,w:2.92,d:.96},
  fuelDeck:{x:-2.94,z:16.13,w:1.92,d:1.75},
});
const SHOP_FURNITURE=[HARBOR.bench,HARBOR.cabinet,HARBOR.leftStore];

export function harborInside(x, z) {
  return Math.abs(x - HARBOR.x) < HARBOR.width / 2 && Math.abs(z - HARBOR.z) < HARBOR.depth / 2;
}

function inRect(x,z,r,margin=0) {
  return Math.abs(x-r.x) <= r.w*.5+margin && Math.abs(z-r.z) <= r.d*.5+margin;
}

function touches(x,z,cx,cz,w,d,radius) {
  const dx=Math.max(0,Math.abs(x-cx)-w*.5), dz=Math.max(0,Math.abs(z-cz)-d*.5);
  return dx*dx+dz*dz < radius*radius;
}

export function harborLandHeight(x,z,previousY,radius=.28) {
  const h=HARBOR;
  if (previousY !== undefined && Math.abs(previousY-h.y) > .27) return null;
  if (z < 14.55 || z > h.z+h.depth*.5 || x < h.x-h.width*.5 || x > 1.0) return null;
  const lx=h.x-x, lz=h.z-z, halfW=h.width*.5, halfD=h.depth*.5;
  // Relax the end of each plank run at the elbow; both solid rails run along the outside.
  if (lz > halfD+.15) {
    if(inRect(x,z,h.fuelDeck)){
      if(x<h.fuelDeck.x-h.fuelDeck.w*.5+radius || Math.abs(z-h.fuelDeck.z)>h.fuelDeck.d*.5-radius ||
        touches(x,z,-3.38,15.83,.57,.72,radius)||Math.hypot(x+3.37,z-16.64)<.28+radius) return null;
      return h.y;
    }
    if(x>=-2.04 && x<=h.bridge.x && z>15.81 && z<16.45) return h.y;
    const bridge = Math.abs(x-h.bridge.x)<=h.bridge.w*.5-radius && Math.abs(z-h.bridge.z)<=h.bridge.d*.5+.02;
    const head = inRect(x,z,h.head) && x>h.head.x-h.head.w*.5+radius && x<h.head.x+h.head.w*.5-radius;
    return head || bridge ? h.y : null;
  }
  const openDoor = Math.abs(lx-h.doorX)<=h.doorWidth*.5-radius;
  if (Math.abs(lx)>halfW-.10-radius || lz < -halfD+.10+radius ||
      (lz>halfD-.10-radius && !openDoor)) return null;
  for (const prop of SHOP_FURNITURE) {
    if (touches(lx,lz,prop.x,prop.z,prop.w,prop.d,radius)) return null;
  }
  for (const rackX of h.backRacks) if (touches(lx,lz,rackX,h.rackZ,h.rackWidth,h.rackDepth,radius)) return null;
  return h.y;
}

export function harborBoatBlocked(x,z) {
  return (Math.abs(x-HARBOR.x)<=HARBOR.width*.5+.12 && Math.abs(z-HARBOR.z)<=HARBOR.depth*.5+.12) ||
    inRect(x,z,HARBOR.bridge,.10) || inRect(x,z,HARBOR.head,.06) || inRect(x,z,HARBOR.fuelDeck,.05);
}

export function harborTradeInReach(player) {
  if (!player || player.zone !== 'home' || Math.abs(player.y-HARBOR.y)>.4 || !harborInside(player.x,player.z)) return false;
  const dx=HARBOR.x-HARBOR.bench.x-player.x, dz=HARBOR.z-HARBOR.bench.z-player.z;
  const dist=Math.hypot(dx,dz);
  return dist<=2.28 && (dx*-Math.sin(player.yaw)+dz*-Math.cos(player.yaw)) > dist*.42;
}
