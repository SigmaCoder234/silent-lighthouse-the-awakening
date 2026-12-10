// The imported visual LODs are separate from the authored tower collision shell.
// Index the shell once, before the visual kit is attached. Large architectural
// batches keep their openings; spatial cells refer only to nearby faces.
const CELL = 1.8;
const bucket = value => Math.floor(value / CELL);
const cellKey = (x,y,z) => (x + 128) * 65536 + (y + 128) * 256 + z + 128;

export class TowerInteractionIndex {
  constructor(three, tower, targets, moving = []) {
    this.three = three;
    this.cells = new Map();
    this.targets = [];
    this.moving = [];
    this.seq = 0;
    this.hits = [];
    this.hit = new three.Vector3();
    this.end = new three.Vector3();
    const wanted = new Set(targets);
    const dynamic = new Set(moving);
    tower.updateWorldMatrix(true, true);
    tower.traverse(mesh => {
      if (!mesh.isMesh || mesh.raycast !== three.Mesh.prototype.raycast || !mesh.geometry) return;
      const geometry = mesh.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const bounds = geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      const entry = { mesh, bounds, target: wanted.has(mesh), stamp: -1 };
      if (entry.target) this.targets.push(entry);
      if (dynamic.has(mesh)) {
        this.moving.push(entry);
        return;
      }
      const count = geometry.index?.count ?? geometry.attributes.position.count;
      if (count > 450 && geometry.type === 'BufferGeometry' && !Array.isArray(mesh.material)) {
        this.indexShell(mesh, geometry, entry.target);
      } else {
        // Decorative handles, coils and canisters use a small collision proxy.
        // Keep the exact faces for boxes, the console face and thin window panes.
        entry.boxProxy = count > 900 && geometry.type !== 'BufferGeometry';
        this.insert(bounds, entry);
      }
    });
  }

  insert(bounds, entry) {
    for (let x=bucket(bounds.min.x); x<=bucket(bounds.max.x); x++)
      for (let y=bucket(bounds.min.y); y<=bucket(bounds.max.y); y++)
        for (let z=bucket(bounds.min.z); z<=bucket(bounds.max.z); z++) {
          const key = cellKey(x,y,z);
          let items = this.cells.get(key);
          if (!items) this.cells.set(key,items=[]);
          items.push(entry);
        }
  }

  indexShell(mesh, geometry, target) {
    const { Vector3, Box3 } = this.three;
    const positions = geometry.attributes.position;
    const vertices = Array.from({length:positions.count}, (_,i) =>
      new Vector3().fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld));
    const indices = geometry.index?.array;
    const bounds = new Box3();
    for (let i=0; i<(indices?.length ?? vertices.length); i+=3) {
      const a=vertices[indices ? indices[i] : i], b=vertices[indices ? indices[i+1] : i+1];
      const c=vertices[indices ? indices[i+2] : i+2];
      bounds.min.copy(a).min(b).min(c);
      bounds.max.copy(a).max(b).max(c);
      this.insert(bounds, {mesh,target,a,b,c,stamp:-1});
    }
  }

  nearest(caster, targetOnly) {
    const ray = caster.ray;
    for (const entry of this.moving) {
      entry.mesh.updateWorldMatrix(true,false);
      entry.bounds.copy(entry.mesh.geometry.boundingBox).applyMatrix4(entry.mesh.matrixWorld);
    }
    if (targetOnly && !this.targets.some(({mesh,bounds}) => mesh.visible &&
        bounds.distanceToPoint(ray.origin) <= caster.far && ray.intersectsBox(bounds))) return null;
    const end = ray.at(caster.far,this.end), start = ray.origin;
    const stamp = ++this.seq;
    let nearest = null, distance = caster.far;
    const visit = entry => {
      if (entry.stamp === stamp || !entry.mesh.visible) return;
      entry.stamp = stamp;
      let found;
      if (entry.a) {
        const {a,b,c,mesh} = entry;
        const side = mesh.material.side;
        const intersection = side === this.three.BackSide
          ? ray.intersectTriangle(c,b,a,true,this.hit)
          : ray.intersectTriangle(a,b,c,side !== this.three.DoubleSide,this.hit);
        if (intersection) found = start.distanceTo(intersection);
      } else if (ray.intersectBox(entry.bounds,this.hit)) {
        if (entry.boxProxy) found = start.distanceTo(this.hit);
        else {
          this.hits.length = 0;
          entry.mesh.raycast(caster,this.hits);
          for (const hit of this.hits) if (found === undefined || hit.distance < found) found = hit.distance;
        }
      }
      if (found >= caster.near && found <= distance) { distance = found; nearest = entry; }
    };
    for (let x=bucket(Math.min(start.x,end.x)); x<=bucket(Math.max(start.x,end.x)); x++)
      for (let y=bucket(Math.min(start.y,end.y)); y<=bucket(Math.max(start.y,end.y)); y++)
        for (let z=bucket(Math.min(start.z,end.z)); z<=bucket(Math.max(start.z,end.z)); z++) {
          const items = this.cells.get(cellKey(x,y,z));
          if (items) for (const entry of items) visit(entry);
        }
    for (const entry of this.moving) visit(entry);
    return nearest && (!targetOnly || nearest.target) ? nearest.mesh : null;
  }

  pick(caster) { return this.nearest(caster, true); }
}
