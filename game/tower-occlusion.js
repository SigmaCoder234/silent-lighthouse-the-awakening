import { TOWER, towerFloorY, towerWallRadius } from './tower-layout.js';
import { BOARD } from './dispatch-board.js';

// One R8 atlas for the static architecture. Four 128px floor plans across
// the bottom, two 256px wall strips above (with and without the chart).
const size = 128, span = 10, turn = 2*Math.PI;
const chartAngle = Math.atan2(BOARD.x, BOARD.z) + turn;
const clamp = x => Math.max(0, Math.min(1, x));
const shade = (gap, reach) => (1-clamp(gap / reach)) ** 2;
const { oil, boards, workbench, winch, console: desk } = TOWER.stations;
const fixtures = [[oil, boards, TOWER.storeRack], [workbench], [winch], [desk]];

function floorLight(x, z, floor, radius) {
  const edge = radius - Math.hypot(x, z);
  const doorway = floor === 1 && z > 0 && Math.abs(x) < TOWER.barriers.door.width / 2;
  let light = doorway ? 1 : 1 - .52 * shade(edge, .76);
  const centre = TOWER.stairs.center;
  const r = Math.hypot(x-centre.x, z-centre.z);
  light *= 1 - .76 * shade(r - (floor === 4 ? .49 : .38), .53);
  for (const item of fixtures[floor-1]) {
    const dx = Math.max(0, Math.abs(x-item.x)-item.halfX);
    const dz = Math.max(0, Math.abs(z-item.z)-item.halfZ);
    light *= 1 - .68 * shade(Math.hypot(dx,dz), .48);
  }
  return light;
}

export function towerOcclusion(T) {
  const width = 4*size, height = 2*size;
  const data = new Uint8Array(width*height);
  for (let floor=1; floor<=4; floor++) {
    const radius = floor === 4 ? TOWER.lantern.radius : towerWallRadius(towerFloorY(floor))-TOWER.wallDepth;
    for (let j=0; j<size; j++) for (let i=0; i<size; i++) {
      const x = ((i+.5)/size-.5)*span, z = ((j+.5)/size-.5)*span;
      data[j*width+(floor-1)*size+i] = Math.round(255*floorLight(x, z, floor, radius));
    }
  }
  for (let j=0; j<size; j++) for (let i=0; i<width; i++) {
    const h = j/(size-1)*TOWER.floorRise;
    const edge = Math.min(h, TOWER.floorRise-.21-h);
    let light = 1 - .51*shade(edge,.55);
    if (i<width/2) {
      const x = ((i+.5)/(width/2)*turn-chartAngle)*Math.hypot(BOARD.x,BOARD.z);
      const dx = Math.max(0, Math.abs(x)-.85);
      const dy = Math.max(0, Math.abs(h-(BOARD.y-TOWER.floorBase+.42))-.51);
      light *= 1 - .76*shade(Math.hypot(dx,dy),.25);
    }
    data[(size+j)*width+i] = Math.round(255*light);
  }
  const map = new T.DataTexture(data, width, height, T.RedFormat);
  map.name = 'Tower indirect shadow';
  map.channel = 1;
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function towerLightUV(cell, x, y, z) {
  if (cell.role === 'decks') {
    return [(cell.floor-.5+x/span)/4, (.5+z/span)/2];
  }
  // The shell panels have separate end vertices at the doorway (angle zero).
  const a = Math.atan2(x,z);
  const u = (a < 0 ? a+turn : a)/turn;
  const v = clamp((y-towerFloorY(cell.floor))/TOWER.floorRise);
  return [(cell.floor === 1 ? 0 : .5)+u/2, .5+(.5+(size-1)*v)/(2*size)];
}
