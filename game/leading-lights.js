import * as THREE from 'three';
import {ISLAND_MISSIONS} from './island-missions.js';

function flareMap(){
  const c=document.createElement('canvas');c.width=c.height=64;
  const g=c.getContext('2d'),r=g.createRadialGradient(32,32,1,32,32,32);
  r.addColorStop(0,'rgba(255,244,198,1)');r.addColorStop(.14,'rgba(255,205,127,.72)');r.addColorStop(.52,'rgba(255,162,70,.15)');r.addColorStop(1,'rgba(255,162,70,0)');
  g.fillStyle=r;g.fillRect(0,0,64,64);return new THREE.CanvasTexture(c);
}
export async function loadLeadingLights(renderer) {
  await renderer.harborArt.ready;
  const lensGeometry=new THREE.LatheGeometry([[.079,-.161],[.104,-.12],[.095,-.103],[.116,-.048],
    [.106,-.034],[.122,.016],[.105,.054],[.11,.07],[.083,.137]].map(([r,h])=>new THREE.Vector2(r,h)),10);
  const image=flareMap(),marker=new THREE.SpriteMaterial({map:image,transparent:true,opacity:.8,depthWrite:false,blending:THREE.AdditiveBlending});
  const lights=Array.from({length:4},()=>{
    const root=new THREE.Group(),model=renderer.harborArt.worldModel('leading-housing'),halo=new THREE.Sprite(marker);
    const lens=new THREE.MeshLambertMaterial({color:'#e4bd7c',emissive:'#ffad48',emissiveIntensity:0});
    lens.userData.surfaceEffect='leading-lens';
    const glass=new THREE.Mesh(lensGeometry,lens);
    glass.position.y=1.335;model.add(glass);
    halo.position.y=1.38;halo.scale.setScalar(.60);root.add(model,halo);root.visible=false;renderer.scene.add(root);
    return {root,model,lens,halo};
  });
  renderer.updateLeadingLights=(expedition,clock,visible)=>{
    for(let i=0;i<lights.length;i++){
      const {root,model,halo,lens}=lights[i], island=expedition?.islands[i-1];
      if(!visible||!expedition||(i&&!island)){root.visible=false;continue;}
      if(i){
        const {foot,post}=island.dock;
        root.position.set(foot.x-(post.x-foot.x)*.77,foot.y,foot.z-(post.z-foot.z)*.77);
      }else root.position.set(-.71,.9,13.18);
      const distance=renderer.camera.position.distanceTo(root.position);
      root.visible=distance<220;
      if(!root.visible)continue;
      model.visible=distance<58;
      const active=!i || expedition.deposited.has(ISLAND_MISSIONS[island.id]?.rewardId);
      const phase=(clock+i*.9)%5.2;
      const beam=active && (phase<.77 || i>0 && phase>1.10 && phase<1.38);
      if(lens)lens.emissiveIntensity=beam?2.3:.015;
      halo.visible=beam;halo.scale.setScalar(Math.min(2.9,.52+distance*.013));
    }
  };
}
