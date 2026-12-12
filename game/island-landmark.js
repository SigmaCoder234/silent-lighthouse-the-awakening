import * as THREE from 'three';

// Keep the coastline, village rooflines and tree heights visible even when the
// island's rooms, fixtures and instance buffers are not resident.
const paint=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
export const terrainBands = {
  pine:['#738366','#596d50','#636b51','#817c61','#aeaa86','#535a53'],
  quarantine:['#818675','#686e61','#7f6d5f','#897c6b','#a6a08b','#4f5b5c'],
  breakwater:['#686b62','#595e56','#586064','#4a555e','#747b79','#424e56'],
  abyss:['#766966','#79837e','#667979','#727777','#a7a593','#687882'],
};

// Extend only existing outer boulders, already excluded from paths and rooms.
// Identical facets are folded into each LOD's terrain buffer.
export function coastalFacets(island,face) {
  const block=island.id==='breakwater',spire=island.id==='abyss',fir=island.id==='pine';
  const rock=spire?['#394953','#58636c','#898682']:['#495458','#676f70','#93958c'];
  for(const {kind,x,y,z,size:s,angle} of island.decor){
    if(kind!=='stone'||s<1.04||y>island.h*.82||
       island.docks.some(d=>Math.hypot(d.ramp.to.x-x,d.ramp.to.z-z)<7))continue;
    const h=s*(spire?3.5:block?2.45:fir?1.67:2.9)*(.84+.16*Math.cos(angle*4));
    const radius=block?.74:spire?.19:fir?.46:.28;
    const lean=spire?-Math.sign(x-island.x)*.69:block?.08:-.33;
    const bed=[],cap=[];
    for(let i=0;i<5;i++){
      const a=i*Math.PI*.4+angle,dx=Math.cos(a)*s*.88,dz=Math.sin(a)*s*.72;
      bed.push([x+dx,y-.67*s,z+dz]);
      cap.push([x+dx*radius+lean,y+h*(.9+.1*Math.cos(a)),z+dz*radius-.14]);
    }
    for(let i=0;i<5;i++){
      const j=(i+1)%5;
      face(bed[i],cap[i],bed[j],rock[i%2]);
      face(bed[j],cap[i],cap[j],rock[i===1&&spire?2:i%2]);
      if(i>0&&i<4)face(cap[0],cap[j],cap[i],rock[2]);
    }
  }
}
const palette=new Map();
function pigment(hex) {
  if(!palette.has(hex))palette.set(hex,new THREE.Color(hex));
  return palette.get(hex);
}

export function islandLandmark(island) {
  const positions=[],colors=[];
  function face(a,b,c,hex) {
    const color=pigment(hex);
    for (const p of [a,b,c]) {
      positions.push(p[0]-island.x,p[1],p[2]-island.z);
      colors.push(color.r,color.g,color.b);
    }
  }
  const palette=terrainBands[island.id];
  coastalFacets(island,face);
  function block(x,y,z,w,h,d,color){
    const base=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[x+u*w/2,y-h/2,z+v*d/2]);
    const top=base.map(([a,,b])=>[a,y+h/2,b]);
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      face(base[i],top[i],base[j],color);face(base[j],top[i],top[j],color);
    }
    face(top[0],top[2],top[1],color);face(top[0],top[3],top[2],color);
  }
  for(const dock of island.docks){
    for(const {from,to,width,bottom,top} of [dock.ramp,dock.runway]){
      const corner=(p,y,s)=>[p.x+Math.cos(dock.yaw)*s*width/2,y,p.z-Math.sin(dock.yaw)*s*width/2];
      const a=corner(from,bottom,1),b=corner(from,bottom,-1),c=corner(to,top,1),d=corner(to,top,-1);
      face(a,b,c,'#6a5946');face(c,b,d,'#6a5946');
      if(to===dock.runway.to)for(const p of [c,d])block(p[0],.52,p[2],.24,1.26,.24,'#43443e');
    }
  }
  for(const wedge of island.terrain.wedges)for(const [a,b,c,band] of wedge)
    face([a.x,a.y,a.z],[c.x,c.y,c.z],[b.x,b.y,b.z],palette[band]);
  for(const b of island.buildings) {
    const halfW=b.w/2,halfD=b.d/2,eave=b.floor+b.wallHeight;
    const base=[[-halfW,-halfD],[halfW,-halfD],[halfW,halfD],[-halfW,halfD]].map(([x,z])=>[b.x+x,b.floor-.25,b.z+z]);
    const top=base.map(([x,,z])=>[x,eave,z]);
    const wall=b.style==='brick'?'#9e6252':b.style==='house'?'#aa9172':'#908981';
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      face(base[i],top[i],top[j],wall);
      face(base[i],top[j],base[j],wall);
    }
    const rise=b.style==='fort'?.15:b.style==='brick'?3.18:b.style==='dock'?2.15:1.67;
    const left=[b.x-halfW,eave+rise,b.z],right=[b.x+halfW,eave+rise,b.z];
    const roofing=b.style==='brick'?'#79584b':'#63726c';
    face(top[0],left,right,roofing);face(top[0],right,top[1],roofing);
    face(top[2],right,left,roofing);face(top[2],left,top[3],roofing);
    face(top[0],top[3],left,wall);face(top[1],right,top[2],wall);
    const ridge=eave+rise;
    if(b.style==='house'||b.style==='brick')for(const s of b.style==='brick'?[-.29,.31]:[.26])
      block(b.x+s*b.w,ridge,b.z-1,.85,3.1,.9,'#744941');
    if(b.id==='pine/fish')block(b.x+.27*b.w,ridge+.42,b.z,.84,1.76,.77,'#594e4a');
    if(b.id==='quarantine/ward')block(b.x,ridge+.42,b.z,b.w*.53,.92,1.62,'#717a76');
    if(b.id==='breakwater/drydock'){
      for(const s of [-1,1])block(b.x+s*.24*b.w,ridge+.93,b.z,.3,2.85,.35,'#684739');
      block(b.x,ridge+2.35,b.z,b.w*.48+.84,.63,.36,'#684739');
    }
    if(b.style==='radio'||b.style==='signal'){
      const x=b.x+1.35,y=eave+rise;
      block(x,y+4.2,b.z,4.6,.12,.12,'#50534b');
      block(x,y+3.1,b.z,.12,.12,3.6,'#50534b');
      face([x-.17,y,b.z],[x+.17,y,b.z],[x,y+4.8,b.z],'#50534b');
    }
  }
  for(const tree of island.decor){
    if(tree.kind!=='tree')continue;
    const {x,y,z,size:s,angle}=tree,lean=.035+.09*Math.sin(angle*2.7);
    function point(h,a,r){
      return [x+s*(r*Math.cos(a)-h*Math.sin(lean)*Math.cos(angle)),y-.07+s*h*Math.cos(lean),
        z+s*(r*Math.sin(a)+h*Math.sin(lean)*Math.sin(angle))];
    }
    for(let layer=0;layer<2;layer++){
      const tip=point(3.21+.93*layer,0,0);
      const base=Array.from({length:5},(_,i)=>point(1.12+layer*1.06+.19*Math.sin(i+angle),
        angle+layer+i*1.257,.87-.24*layer));
      for(let i=0;i<5;i++)face(base[i],tip,base[(i+1)%5],i%2?'#364c43':'#4d614e');
    }
  }
  if(island.id==='abyss'){
    const spike=(x,z,height,radius,tint,lean=0)=>{
      const top=[x+lean,island.h+height,z],y=island.h;
      for(let k=0;k<6;k++){
        const a=k*Math.PI/3,b=(k+1)*Math.PI/3;
        face([x+radius*Math.cos(a),y,z+radius*Math.sin(a)],top,
          [x+radius*Math.cos(b),y,z+radius*Math.sin(b)],tint);
      }
    };
    for(let i=0;i<7;i++){
      const a=i*Math.PI*2/7;
      spike(island.x+Math.cos(a)*1.6,island.z+17+Math.sin(a)*1.6,4.3+(i%3)*.33,.89,'#6d585f',-.48*Math.cos(a));
    }
    for(const sign of [-1,1])spike(island.x+sign*2.9,island.z+3,4.14,.91,'#66616a',-sign*.95);
    spike(island.x,island.z-7,5.1,.37,'#826a5a');
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh=new THREE.Mesh(geometry,paint);
  mesh.name=island.name+' · дальний берег';
  mesh.position.set(island.x,0,island.z);mesh.updateMatrix();mesh.matrixAutoUpdate=false;
  mesh.userData.ownGeometry=true;
  return mesh;
}
