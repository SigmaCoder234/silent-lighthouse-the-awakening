import * as THREE from 'three';
import {getSurfaceMaterial,exposeToRain} from './surface-library.js';

// Each ring follows the same tilted bedding planes. The three angular resolutions
// keep the silhouette aligned when the instanced scree bank changes detail.
export function tidalSlate(segments) {
  const positions=[],colors=[],uv=[],indices=[];
  const rings=[[.04,-.96],[.82,-.82],[1,.09],[.86,.52],[.56,.86],[.055,.99]];
  for(let row=0;row<rings.length;row++) {
    const [radius,height]=rings[row];
    for(let i=0;i<=segments;i++){
      const a=i/segments*Math.PI*2;
      const grain=.90+.11*Math.cos(3*a+.5)+.07*Math.sin(5*a-.8);
      const x=Math.cos(a)*radius*grain,z=Math.sin(a)*radius*grain;
      positions.push(x+.11*height,height-.17*x+.09*z,z+.085*height);
      const t=.65+.26*row/(rings.length-1)+.055*Math.cos(3*a+row*.45);
      // Salt at the last high-water line sits above a darker, olive intertidal belt.
      // Pigment is baked into the same six rings on every distance version.
      const wet=row<2 ? .14 : 0, salt=row===3 ? .13+.055*Math.cos(2*a+.41) : 0;
      const algae=row===2 ? .10+.08*Math.sin(3*a+.84) : 0;
      colors.push(t*.88-wet-.55*algae+salt,t-wet-.16*algae+salt*.93,t*.97-.81*wet-.75*algae+salt*.73);
      uv.push(i/segments*2,(height+1)*.52);
      if(i===segments || row===rings.length-1)continue;
      const low=row*(segments+1)+i,high=low+segments+1;
      indices.push(low,high,low+1,high,high+1,low+1);
    }
  }
  for(let i=1;i<segments-1;i++){
    const top=(rings.length-1)*(segments+1);
    indices.push(0,i,i+1,top,top+i+1,top+i);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingBox();
  const center=geometry.boundingBox.getCenter(new THREE.Vector3()),size=geometry.boundingBox.getSize(new THREE.Vector3());
  geometry.translate(-center.x,-center.y,-center.z);geometry.scale(2/size.x,2/size.y,2/size.z);
  return geometry;
}

export async function loadCoastArt(renderer) {
  const rocks=renderer.scene.getObjectByName('Каменные обломки у подошвы утёса');
  if(!rocks)return false;
  const original=rocks.geometry,levels=[18,11,7].map(tidalSlate);
  rocks.material=exposeToRain(getSurfaceMaterial(THREE,'slate',{color:'#acb4a9',variant:'weathered',vertexColors:true}),.43);
  let active=-1;
  const prior=new WeakMap();
  // All three meshes are normalized to the same bounds; combine once so the
  // bounding sphere stays conservative when either camera changes geometry.
  const bounds=new THREE.Sphere();
  for(const geom of levels) {
    rocks.geometry=geom;
    rocks.computeBoundingSphere();
    bounds.union(rocks.boundingSphere);
  }
  rocks.boundingSphere.copy(bounds);
  renderer.updateTidalRocks=camera=>{
    const scale=renderer.worldVisibility?.features.lod===true ?
      Math.tan((camera.getEffectiveFOV?.()??65)*Math.PI/360)/Math.tan(65*Math.PI/360):1;
    const range=Math.hypot(camera.position.x,camera.position.z)*scale;
    let next=range<18 ? 0 : range<42 ? 1 : 2;
    const previous=prior.get(camera);
    if(renderer.worldVisibility?.features.lod && previous!==undefined) {
      if(previous===0 && range<20)next=0;
      if(previous===1 && range>=16 && range<=45)next=1;
      if(previous===2 && range>39)next=2;
    }
    prior.set(camera,next);
    if(active===next)return;
    active=next;rocks.geometry=levels[next];
  };
  renderer.updateTidalRocks(renderer.camera);
  original.dispose();renderer.shadowAt=-Infinity;
  return true;
}
