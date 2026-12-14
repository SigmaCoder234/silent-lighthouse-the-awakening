import { CanvasTexture, SRGBColorSpace, Mesh, PlaneGeometry, MeshLambertMaterial } from 'three';
import {createArchipelago} from './archipelago.js';

function compassRose(ctx, x, y) {
  ctx.save();
  ctx.translate(x,y);
  ctx.strokeStyle='#364b46';
  ctx.lineWidth=1.5;
  for (const radius of [28,33]) {
    ctx.beginPath();
    ctx.arc(0,0,radius,0,Math.PI*2);
    ctx.stroke();
  }
  for (let i=0;i<8;i++) {
    const length=i%2 ? 24 : 43;
    ctx.beginPath();
    ctx.moveTo(-6,-6);
    ctx.lineTo(0,-length);
    ctx.lineTo(6,-6);
    ctx.lineTo(0,0);
    ctx.closePath();
    ctx.fillStyle=i===0?'#95371f':'#e6d9b8';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle='#374d47';
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.lineTo(0,-length);
    ctx.lineTo(6,-6);
    ctx.fill();
    ctx.rotate(Math.PI/4);
  }
  ctx.textAlign='center';
  ctx.fillText('С',0,-49);
  ctx.restore();
}

function drawChart(seed) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 450;
  const ctx = canvas.getContext('2d');
  const plot = (x, z) => [446 + x * 1.01, 111 + z * 1.01];
  const paper=ctx.createRadialGradient(420,215,100,420,215,510);
  paper.addColorStop(0,'#e1d6b7');
  paper.addColorStop(.85,'#d7c69f');
  paper.addColorStop(1,'#b19b77');
  ctx.fillStyle=paper;
  ctx.fillRect(0, 0, 900, 450);
  ctx.fillStyle='#77999655';
  ctx.fillRect(25,55,850,338);
  ctx.strokeStyle = '#424c45';
  ctx.lineWidth = 2;
  ctx.strokeRect(11, 12, 878, 426);
  ctx.strokeStyle = '#77847b88';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 28; x < 874; x += 48) { ctx.moveTo(x, 54); ctx.lineTo(x, 394); }
  for (let y = 64; y < 394; y += 36) { ctx.moveTo(24, y); ctx.lineTo(874, y); }
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle='#48635b';
  ctx.strokeRect(25,55,850,338);
  ctx.font = 'bold 20px Georgia, serif';
  compassRose(ctx,670,333);
  for (const island of createArchipelago(seed)) {
    for (const scale of [1.32, 1.15, 1]) {
      ctx.beginPath();
      island.outline.forEach(({x, z}, i) => {
        const point = plot(island.x + (x-island.x)*scale, island.z +(z-island.z)*scale);
        if (i === 0) ctx.moveTo(...point);
        else ctx.lineTo(...point);
      });
      ctx.closePath();
      ctx.fillStyle = scale === 1 ? '#cabc8c' : '#74a59b50';
      ctx.fill();
      ctx.strokeStyle = scale === 1 ? '#36453e' : '#58776c';
      ctx.stroke();
    }
    const [x, y] = plot(island.x, island.z);
    ctx.lineWidth=3;
    ctx.beginPath(); ctx.moveTo(446, 111); ctx.lineTo(x, y);
    ctx.setLineDash([7, 6]); ctx.strokeStyle = '#8c4934'; ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#723b2a';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, 2*Math.PI); ctx.fill();
    ctx.textAlign = 'center';
    ctx.strokeStyle='#e2d4ad';
    ctx.lineWidth=5;
    ctx.strokeText(island.name, x, y + 29);
    ctx.fillStyle = '#203932';
    ctx.fillText(island.name, x, y + 29);
    ctx.lineWidth=2;
  }
  ctx.textAlign = 'start';
  ctx.fillStyle = '#692e22'; ctx.beginPath(); ctx.arc(446,111,6,0,2*Math.PI); ctx.fill();
  ctx.fillStyle = '#283d38';
  ctx.fillText('Маяк Ольма',460,107);
  ctx.fillText('ЛИСТ № 04',710,42);
  ctx.font = 'bold 25px Georgia, serif';
  ctx.fillText('ЛОЦИЯ ПРИБРЕЖНЫХ ВОД',28,43);
  ctx.font = 'bold 15px Georgia, serif';
  ctx.fillText('ГИДРОГРАФИЧЕСКАЯ СЛУЖБА   /   ПЕЛЕНГИ И БЕРЕГОВЫЕ ОГНИ',29,418);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export const BOARD={x:-1.48,y:7.55,z:3.41,angle:2.72};
export async function loadDispatchBoard(renderer) {
    await renderer.harborArt.ready;
    const scene=renderer.harborArt.worldModel('chart-frame');
    scene.name='Лоцманский планшет';
    scene.position.set(BOARD.x,BOARD.y,BOARD.z);scene.rotation.y=BOARD.angle;
    const paper=new MeshLambertMaterial({map:drawChart(renderer.world?.seed ?? 20241115)});
    paper.userData.surfaceEffect='chart';
    const chart=new Mesh(new PlaneGeometry(1.40,.70),paper);
    chart.position.set(0,.465,.041);
    scene.add(chart);
    renderer.scene.add(scene);
    renderer.dispatchBoard=scene;
    return scene;

}
export function boardInReach(keeper,renderer) {
  if(!keeper?.isOn(1))return false;
  const dx=BOARD.x-keeper.x,dy=BOARD.y+.47-(keeper.y+keeper.cfg.eyeHeight),dz=BOARD.z-keeper.z;
  const d=Math.hypot(dx,dy,dz);
  if(d<.05||d>2.3)return false;
  const h=Math.cos(keeper.pitch);
  if ((-Math.sin(keeper.yaw)*h*dx+Math.sin(keeper.pitch)*dy-Math.cos(keeper.yaw)*h*dz)/d <= .91) return false;
  // The target and tower walls are static. Turning the head changes the cone only.
  const last = renderer.boardSight;
  if (last && last.x === keeper.x && last.y === keeper.y && last.z === keeper.z &&
      last.tower === renderer.tower && last.kit === renderer.towerKit) return last.visible;
  const visible = renderer.clearTowerPath(keeper,{x:BOARD.x+.10,y:BOARD.y+.17,z:BOARD.z-.13});
  renderer.boardSight = {x:keeper.x,y:keeper.y,z:keeper.z,tower:renderer.tower,kit:renderer.towerKit,visible};
  return visible;
}
