import {Group} from 'three';
import {predatorPivots} from './native-coastal-layout.js';

export async function loadShorePredator(art) {
  await art.ready;
  const rig=new Group();
  for (const [part,pivot] of Object.entries(predatorPivots)) {
    const mesh=art.worldModel('predator-'+part);
    mesh.name=part;
    mesh.position.set(...pivot);
    mesh.castShadow=true;
    rig.add(mesh);
  }
  const distant=art.worldModel('predator-distance');
  distant.visible=false;rig.add(distant);
  rig.userData.limbIndices=[0,1,2,3];
  rig.userData.shorePredator=true;
  return rig;
}
