import * as THREE from 'three';

// Keep the coastline, village rooflines and tree heights visible even when the
// island's rooms, fixtures and instance buffers are not resident.
const paint=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
const coast=['#637253','#697057','#77795e','#888066','#b0aa89','#535b54'];
const basalt=['#666b61','#5f635d','#586064','#4a555e','#747b79','#424e56'];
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
  const palette=island.id==='breakwater'||island.id==='abyss'?basalt:coast;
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
    if(b.style==='radio'||b.style==='signal'){
      const x=b.x+1.35,y=eave+rise;
      face([x-.17,y,b.z],[x+.17,y,b.z],[x,y+4.8,b.z],'#50534b');
    }
  }
  for(const tree of island.decor){
    if(tree.kind!=='tree')continue;
    const {x,y,z,size:s,angle}=tree,tip=[x,y+s*4.14,z];
    const base=Array.from({length:5},(_,i)=>[x+Math.cos(angle+i*1.257)*s*.86,y+s*1.24,z+Math.sin(angle+i*1.257)*s*.86]);
    for(let i=0;i<5;i++)face(base[i],tip,base[(i+1)%5],i%2?'#465b48':'#536750');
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
