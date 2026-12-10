import {TOWER,towerWallRadius} from './tower-layout.js';

const count = TOWER.floorCount;
const floors = Array.from({length:count}, (_,i)=>TOWER.floorBase+i*TOWER.floorRise);
export function levelForDistance(distance, previous = -1, quality = 'high') {
  const factor = quality === 'low' ? 0.74 : quality === 'medium' ? 0.92 : quality === 'ultra' ? 1.42 : 1;
  const near = 24*factor, far = 58*factor;
  const margin = 2.0*factor;
  if (previous < 0) return distance < near ? 0 : distance < far ? 1 : 2;
  if (previous === 0 && distance <= near+margin) return 0;
  if (previous === 2 && distance >= far-margin) return 2;
  if (distance < near-margin) return 0;
  if (distance > far+margin) return 2;
  return 1;
}

const distanceFromInterval = (lo,hi,center) => Math.max(lo-center,center-hi,0);

// Intersect the eye-to-bounds cone with each solid deck. Because the stairwell
// is conservatively enclosed by a disk, keeping that entire disk cannot trim
// stair views, even when a visible column is farther than the next floor.
export function isRoomOccluded(eye, bounds) {
  const { min, max } = bounds;
  const { center, outer } = TOWER.stairs;
  for (let i=1;i<floors.length;i++) {
    const floor = floors[i];
    if (eye.y < floor-.045 ? min.y <= floor+.045 :
        eye.y > floor+.045 ? max.y >= floor-.045 : true) continue;
    const lo = (floor-eye.y)/(min.y-eye.y);
    const hi = (floor-eye.y)/(max.y-eye.y);
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for (const t of [lo,hi]) {
      x0=Math.min(x0, eye.x+(min.x-eye.x)*t);
      x1=Math.max(x1, eye.x+(max.x-eye.x)*t);
      z0=Math.min(z0, eye.z+(min.z-eye.z)*t);
      z1=Math.max(z1, eye.z+(max.z-eye.z)*t);
    }
    const radius=i===floors.length-1 ? TOWER.lantern.galleryRadius : towerWallRadius(floor)-.15;
    if (Math.hypot(Math.max(Math.abs(x0),Math.abs(x1)),Math.max(Math.abs(z0),Math.abs(z1)))>radius-.06) continue;
    const dx=distanceFromInterval(x0,x1,center.x), dz=distanceFromInterval(z0,z1,center.z);
    if(dx*dx+dz*dz>(outer+.09)**2) return true;
  }
  return false;
}

