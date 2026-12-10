// Top-down diagnostics use a separate 2D canvas. Debug geometry cannot enter
// a shadow pass or affect the world visibility counters.
const colours=['#ffdc84','#91e6ba','#77cdea','#bd9bec','#55616a'];

export function paintVisibilityMap(canvas,renderer) {
  const ctx=canvas?.getContext('2d'), manager=renderer.worldVisibility, camera=renderer.camera;
  if(!ctx || !manager || !camera)return;
  const bounds=manager.diagnosticBounds(), ranges=renderer.expeditionView?.drawDistance ?? {};
  const {width:w,height:h}=canvas, bottom=h-29,origin=camera.position;
  let radius=Math.max(50,ranges.decor||0);
  for(const entry of bounds) {
    const b=entry.box;
    if(b && Number.isFinite(b.min.x) && Number.isFinite(b.max.z))
      radius=Math.max(radius,Math.abs(b.min.x-origin.x),Math.abs(b.max.x-origin.x),Math.abs(b.min.z-origin.z),Math.abs(b.max.z-origin.z));
  }
  const s=Math.min(w,bottom)/(2.15*radius), x=v=>w/2+(v-origin.x)*s, z=v=>bottom/2+(v-origin.z)*s;
  ctx.clearRect(0,0,w,h);ctx.save();
  ctx.beginPath();ctx.rect(0,0,w,bottom);ctx.clip();
  const cx=x(origin.x),cz=z(origin.z),m=camera.matrixWorld.elements;
  const yaw=Math.atan2(-m[8],-m[10]);
  const half=Math.atan(Math.tan(camera.fov*Math.PI/360)*camera.aspect),far=Math.min(camera.far,radius*1.4)*s;
  ctx.beginPath();ctx.moveTo(cx,cz);
  for(const angle of [yaw-half,yaw+half])ctx.lineTo(cx+far*Math.sin(angle),cz+far*Math.cos(angle));
  ctx.closePath();ctx.fillStyle='#57a5db30';ctx.fill();ctx.strokeStyle='#7dbbd9';ctx.stroke();
  ctx.setLineDash([3,3]);ctx.strokeStyle='#e3ba70';
  for(const distance of [ranges.decor,ranges.buildings])if(Number.isFinite(distance)){
    ctx.beginPath();ctx.arc(cx,cz,distance*s,0,Math.PI*2);ctx.stroke();
  }
  ctx.setLineDash([]);
  for(const {box,active,lod,kind} of bounds){
    if(!box||!Number.isFinite(box.min.x)||!Number.isFinite(box.max.z))continue;
    ctx.strokeStyle=active ? colours[lod]??colours[0] : colours[4];
    ctx.lineWidth=kind==='island'||kind==='chunk'?2:1;
    ctx.strokeRect(x(box.min.x),z(box.min.z),Math.max(1,(box.max.x-box.min.x)*s),Math.max(1,(box.max.z-box.min.z)*s));
  }
  ctx.fillStyle='#fff';ctx.fillRect(cx-2,cz-2,4,4);ctx.restore();
  ctx.font='11px system-ui';ctx.fillStyle='#d5dedc';
  ctx.fillText('Секторы · камера · дальность декора и зданий',7,h-16);
  for(let i=0;i<5;i++){
    ctx.fillStyle=colours[i];ctx.fillText(i===4?'скрыто':'LOD '+i,7+i*58,h-3);
  }
}
