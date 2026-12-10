// Fixed counts keep WebGL program keys stable across the tower, islands and
// searchlight feed. Authored local sources still follow their gameplay objects.
export class HarborLighting {
  constructor(three, scene) {
    this.three = three;
    this.points = [];
    this.spots = [];
    this.register(scene);
    this.pointSlots = Array.from({length:5}, () => new three.PointLight(0xffffff,0));
    this.spotSlots = Array.from({length:2}, () => new three.SpotLight(0xffffff,0));
    for (const light of [...this.pointSlots,...this.spotSlots]) {
      light.userData.lightSlot = true;
      scene.add(light);
      if (light.target) scene.add(light.target);
    }
  }

  register(root) {
    root.traverse(light => {
      if (light.userData.lightSlot || !(light.isPointLight || light.isSpotLight)) return;
      const entries = light.isSpotLight ? this.spots : this.points;
      if (entries.some(e => e.light === light)) return;
      entries.push({light,position:new this.three.Vector3(),score:0});
      light.layers.set(31);
    });
  }

  update(eye, local = true) {
    this.fill(this.points,this.pointSlots,eye,local);
    this.fill(this.spots,this.spotSlots,eye,true);
  }

  fill(sources, slots, eye, enabled) {
    if (!enabled) {
      for (const slot of slots) slot.intensity=0;
      return;
    }
    for (const entry of sources) {
      const light = entry.light;
      let active = light.intensity > 0;
      const floorY=light.userData.workY;
      if(floorY!==undefined && (eye.y<floorY-.10 || eye.y>floorY+3.6))active=false;
      for (let p = light; p && active; p = p.parent) active = p.visible;
      entry.score = 0;
      if (!active) continue;
      light.getWorldPosition(entry.position);
      const d2 = entry.position.distanceToSquared(eye);
      entry.score = light.intensity / (1 + d2);
    }
    sources.sort((a,b) => b.score-a.score);
    for (let i=0; i<slots.length; i++) {
      const entry = sources[i], slot = slots[i];
      if (!entry?.score) {slot.intensity = 0; continue;}
      const light = entry.light;
      slot.position.copy(entry.position);
      slot.color.copy(light.color);
      slot.intensity = light.intensity;
      slot.distance = light.distance;
      slot.decay = light.decay;
      if (slot.isSpotLight) {
        slot.angle = light.angle;
        slot.penumbra = light.penumbra;
        light.target.getWorldPosition(slot.target.position);
      }
    }
  }
}
