import { bindSurface, setSurfaceFactory } from './surface-library.js';
import { createSurfaceMaps } from './procedural-textures.js';
import { palette } from './stylized-surfaces.js';

const libraries = new WeakMap();
export const SURFACE_TILE_METERS = 3.4;

export function coastalMaterials(THREE) {
  if (!libraries.has(THREE)) {
    setSurfaceFactory((family, variant) => createSurfaceMaps(THREE, family, variant));
    const families = { stone:'masonry', trim:'ledge', wood:'oak', deck:'deck', metal:'iron', shore:'scree' };
    const library = Object.fromEntries(Object.entries(families).map(([name, family]) =>
      [name, bindSurface(new THREE.MeshStandardMaterial(), family, 'coast.'+name)]));
    library.wood.userData.directionalGrain = true;
    libraries.set(THREE, library);
  }
  return Object.fromEntries(Object.entries(libraries.get(THREE)).map(([id, material]) => [id, material.clone()]));
}

export function scaleBoxTexture(geometry, width, height, depth, directionalGrain = false) {
  const uv = geometry.attributes.uv;
  for (const [face, [w, h]] of [
    [depth, height], [depth, height], [width, depth], [width, depth], [width, height], [width, height],
  ].entries()) {
    for (let vertex = face * 4; vertex < face * 4 + 4; vertex++) {
      const u = uv.getX(vertex) * w / SURFACE_TILE_METERS;
      const v = uv.getY(vertex) * h / SURFACE_TILE_METERS;
      if (directionalGrain && h > w) uv.setXY(vertex, v + face / 11, u);
      else uv.setXY(vertex, u + (directionalGrain ? face / 11 : 0), v);
    }
  }
}

function makeWatchkeeper(THREE,art){
  const person=new THREE.Group(),near=new THREE.Group();
  person.name='Дежурный смотритель';person.visible=false;
  person.add(near);
  let head,arms,legs,can,handle,distant,lastTime,look=0;
  const ready=art.ready.then(()=>{
    const part=(parent,id,x,y,z)=>{
      const mesh=art.worldModel(id);
      mesh.castShadow=true;mesh.position.set(x,y,z);parent.add(mesh);
      return mesh;
    };
    part(near,'watch-coat',0,0,0);
    head=part(near,'watch-head',0,1.436,.008);
    arms=[part(near,'watch-arm-left',.177,1.354,.006),part(near,'watch-arm-right',-.177,1.354,.006)];
    legs=[part(near,'watch-leg-left',.083,.837,0),part(near,'watch-leg-right',-.083,.837,0)];
    handle=new THREE.Group();
    handle.position.set(.03,-.51,.075);arms[0].add(handle);
    can=part(handle,'can',0,-.42,0);
    distant=part(person,'watch-distance',0,0,0);distant.visible=false;
  });
  return {group:person,ready,update(assistant,clock,eye){
    person.visible=Boolean(assistant && head);
    if(!person.visible)return;
    person.position.set(assistant.x,assistant.y,assistant.z);person.rotation.y=assistant.heading;
    const dx=(eye?.x??assistant.x)-assistant.x,dz=(eye?.z??assistant.z)-assistant.z;
    const distance=Math.hypot(dx,dz,(eye?.y??assistant.y)-assistant.y-1.6);
    near.visible=distance<(near.visible?24:21);distant.visible=!near.visible;
    if(!near.visible)return;
    const walking=Boolean(assistant.walking),carrying=assistant.oil>0;
    const stride=walking?Math.sin(clock*8.6):0,breathe=Math.sin(clock*1.72);
    legs[0].rotation.x=stride*.40;legs[1].rotation.x=-stride*.40;
    near.position.y=Math.abs(stride)*.024+breathe*.004;
    near.rotation.z=stride*.016+(carrying?-.015:0);
    arms[0].rotation.set(carrying?-.14-.072*stride:-.07-.29*stride,.04,carrying?.17:.09);
    arms[1].rotation.set(-.12+.31*stride+.022*breathe,-.04,-.09);
    can.visible=carrying;handle.rotation.set(-arms[0].rotation.x*.85,0,-arms[0].rotation.z*.84);
    const bearing=Math.atan2(dx,dz)-assistant.heading;
    const angle=Math.atan2(Math.sin(bearing),Math.cos(bearing));
    const attentive=eye&&!walking&&distance<5.4&&Math.abs(angle)<1.70;
    const desired=attentive?THREE.MathUtils.clamp(angle,-.62,.62):.082*Math.sin(clock*.51);
    const dt=lastTime===undefined?1:THREE.MathUtils.clamp(clock-lastTime,0,.24);
    look+=(desired-look)*(1-Math.exp(-7*dt));
    head.rotation.y=look;
    head.rotation.x=(attentive?THREE.MathUtils.clamp(-Math.atan2(eye.y-assistant.y-1.58,Math.max(.4,Math.hypot(dx,dz))),-.20,.23):.046)+breathe*.012;
    head.rotation.z=.019+.011*stride;
    lastTime=clock;
  }};
}

export function makeAssistantView(THREE,nativeArt) {
  if(nativeArt)return makeWatchkeeper(THREE,nativeArt);
  const person = new THREE.Group();
  const coat = new THREE.MeshStandardMaterial({ color: '#849d92', roughness: 0.93 });
  const boots = new THREE.MeshStandardMaterial({ color: '#786b5c', roughness: 0.88 });
  const skin = new THREE.MeshStandardMaterial({ color: '#c5ad94', roughness: 0.84 });
  const oil = new THREE.MeshStandardMaterial({ color: palette.oilContainer, roughness: 0.76 });
  for (const [slot, material] of Object.entries({coat,boots,skin,oil})) {
    bindSurface(material, {coat:'cloth',boots:'leather',skin:'skin',oil:'enamel'}[slot], 'assistant.'+slot);
  }
  const part = (geometry, material, x, y, z, parent = person) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  part(new THREE.CylinderGeometry(0.25, 0.3, 0.74, 9), coat, 0, 0.98, 0);
  part(new THREE.SphereGeometry(0.16, 12, 8), skin, 0, 1.49, 0);
  part(new THREE.CylinderGeometry(0.15, 0.175, 0.12, 10), boots, 0, 1.6, 0);
  part(new THREE.BoxGeometry(0.28, 0.045, 0.18), boots, 0, 1.56, 0.12);
  const limbs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.13, 0.66, 0);
    part(new THREE.CylinderGeometry(0.105, 0.075, 0.64, 8), boots, 0, -0.30, 0, leg);
    part(new THREE.BoxGeometry(0.16, 0.13, 0.25), boots, 0, -0.59, 0.045, leg);
    person.add(leg);
    limbs.push(leg);
    const arm = part(new THREE.CylinderGeometry(0.09, 0.075, 0.56, 8), coat, side * 0.28, 1.00, 0);
    arm.rotation.z = side * 0.16;
  }
  const can = part(new THREE.BoxGeometry(0.24, 0.33, 0.17), oil, 0.36, 0.66, 0.095);
  const handle = part(new THREE.BoxGeometry(0.13, 0.05, 0.06), boots, 0.36, 0.85, 0.095);
  person.visible = false;
  return {
    group: person,
    update(assistant, clock) {
      person.visible = Boolean(assistant);
      if (!assistant) return;
      person.position.set(assistant.x, assistant.y, assistant.z);
      person.rotation.y = assistant.heading;
      const swing = assistant.walking ? Math.sin(clock * 9) * 0.48 : 0;
      limbs[0].rotation.x = swing;
      limbs[1].rotation.x = -swing;
      can.visible = handle.visible = assistant.oil > 0;
    },
  };
}
