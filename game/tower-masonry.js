import * as THREE from 'three';
import {TOWER,towerFloorY,towerWallRadius} from './tower-layout.js';

import { bindSurface } from './surface-library.js';

const turn=Math.PI*2;
const windows=[[1.71,4.69],[2.53,4.42],[1.40,4.58]];
const faces=[
  [0,1,2,3], [1,6,2], [2,6,3],
];
function stoneFace() {
  // Two feathered arrises meet at the proud corner of each hand-dressed
  // stone. The three recessed corners bed directly into the continuous shell.
  const corners=[[-.49,-.48,.52],[.50,-.50,0],[.47,.43,1],[-.50,.50,0],
    [-.5,-.5,0],[.5,-.5,0],[.5,.5,0],[-.5,.5,0]];
  const p=[],uv=[],indices=[],colors=[];
  for(const [side,face] of faces.entries()){
    const first=p.length/3;
    for(const i of face){
      const [x,y,z]=corners[i];p.push(x,y,z);uv.push(x+.5,y+.5);
      const light=side===1?.83:side===2?.96:.92+.055*y+.024*x;
      colors.push(light,light,light);
    }
    indices.push(first,first+1,first+2);
    if(face.length===4)indices.push(first,first+2,first+3);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

export function masonryCourses() {
  const geometry=stoneFace(),material=new THREE.MeshLambertMaterial({color:'#e4e6d9',vertexColors:true,
    emissive:'#303937',emissiveIntensity:.23});
  // Each instance is a single dressed block. Keep the irregular faces
  // and use a grain tile without drawing a second set of mortar lines.
  bindSurface(material,'dressed','tower.limestone','weathered');
  material.color.set('#ffffff').multiplyScalar(3.1);
  material.name='Calcaire côtier';material.userData.surfaceSlot='tower.limestone';
  const unit=new THREE.Object3D(),color=new THREE.Color();
  return windows.map((openings,level)=>{
    const base=towerFloorY(level+1),count=28,step=turn/count;
    const edges=[0,.41,.83,1.25,1.67,2.08,2.49,2.72,3.07,TOWER.floorRise];
    const rowData=[];
    for(let row=1;row<edges.length;row++){
      const bottom=edges[row-1],top=edges[row],y=base+(bottom+top)/2;
      const r=towerWallRadius(y),offset=row%2*.5;
      const gaps=[];
      if(level===0&&top<=2.49)gaps.push([0,Math.asin(.76/(TOWER.radiusBase-TOWER.wallDepth/2))]);
      if(bottom>=1.25&&top<=2.72)for(const angle of openings)gaps.push([angle,.105]);
      for(let i=0;i<count;i++){
        const start=(i+offset)*step,end=start+step;
        const cuts=[start,end];
        for(const [angle,half] of gaps)for(const center of [angle,angle+turn])for(const x of [center-half,center+half])
          if(x>start&&x<end)cuts.push(x);
        cuts.sort((a,b)=>a-b);
        for(let j=1;j<cuts.length;j++){
          const a=cuts[j-1],b=cuts[j],mid=(a+b)/2;
          if(gaps.some(([center,half])=>Math.abs(Math.atan2(Math.sin(mid-center),Math.cos(mid-center)))<half))continue;
          const width=2*r*Math.sin((b-a)/2)-.009;
          if(width>.036)rowData.push({mid,y,width,height:top-bottom-.009,r,row,i});
        }
      }
    }
    const mesh=new THREE.InstancedMesh(geometry,material,rowData.length);
    mesh.name='Наружная кладка · '+(level+1);
    for(let n=0;n<rowData.length;n++){
      const {mid,y,width,height,r,row,i}=rowData[n];
      const noise=((i*43+row*71+level*37)%109)/109;
      unit.position.set(Math.sin(mid)*(r+.004),y,Math.cos(mid)*(r+.004));
      unit.rotation.y=mid;unit.scale.set(width,height,.022+.033*noise);unit.updateMatrix();
      mesh.setMatrixAt(n,unit.matrix);
      // The ochre oxide daymark marks the approach in daylight and fog. Salt
      // lifts the paint on the seaward face; lower courses hold tide stains.
      const seaward=.5+.5*Math.cos(mid-.38);
      const c=.77+.19*noise-.09*Math.max(0,Math.sin(mid*11+level*.38))**8;
      if(level===1 && row<=3){
        const chalk=.11*noise+.055*seaward;
        color.setRGB(.37+chalk,.078+chalk*.67,.049+chalk*.55);
      }else{
        const wet=level===0 && row<=2?(3-row)*(.055+.055*seaward):0;
        color.setRGB(c*(.98+.04*noise)-wet,c*(.985+.015*seaward)-wet*.66,c*(.95+.025*noise)-wet*.51);
      }
      mesh.setColorAt(n,color);
    }
    mesh.computeBoundingSphere();mesh.raycast=()=>{};mesh.receiveShadow=mesh.castShadow=true;
    return mesh;
  });
}
