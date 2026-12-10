// Dropped cargo keeps its simulation ID and independent tumble. Each occupied
// eight-metre cell draws the original model parts with shared instance buffers.
const CELL=8;

export class CargoDropBatches {
  constructor(three,parent,templates) {
    this.three=three;
    this.parent=parent;
    this.templates=templates;
    this.visible=new Map();
    this.cells=new Map();
    this.shapes=new Map();
    this.pose=new three.Object3D();
    this.matrix=new three.Matrix4();
    this.epoch=0;
  }

  shape(kind) {
    if(this.shapes.has(kind))return this.shapes.get(kind);
    const root=this.templates[kind]??this.templates.wick;
    root.updateMatrixWorld(true);
    const parts=[];
    let reach=0;
    const sphere=new this.three.Sphere();
    root.traverse(node=>{
      if(!node.isMesh)return;
      const {geometry,material}=node;
      const local=node.matrixWorld.clone();
      if(!geometry.boundingSphere)geometry.computeBoundingSphere();
      sphere.copy(geometry.boundingSphere).applyMatrix4(local);
      reach=Math.max(reach,sphere.center.length()+sphere.radius);
      parts.push({geometry,material,local});
    });
    const shape={parts,reach};
    this.shapes.set(kind,shape);
    return shape;
  }

  programSources() {
    if(this.compileGroup)return this.compileGroup;
    const root=new this.three.Group();
    for(const template of new Set(Object.values(this.templates))){
      template.traverse(node=>{
        if(node.isMesh)root.add(new this.three.InstancedMesh(node.geometry,node.material,0));
      });
    }
    this.compileGroup=root;
    return root;
  }

  getCell(kind,cx,cy,cz) {
    const key=[kind,cx,cy,cz].join('/');
    let cell=this.cells.get(key);
    if(cell)return cell;
    const shape=this.shape(kind);
    const center=new this.three.Vector3((cx+.5)*CELL,(cy+.5)*CELL,(cz+.5)*CELL);
    const bounds=new this.three.Sphere(center,Math.sqrt(3)*CELL/2+shape.reach);
    cell={key,kind,cx,cy,cz,shape,bounds,members:[],meshes:[],capacity:0};
    this.cells.set(key,cell);
    return cell;
  }

  grow(cell) {
    const capacity=Math.max(4,cell.capacity*2);
    const old=cell.meshes;
    cell.meshes=cell.shape.parts.map((part,index)=>{
      const mesh=new this.three.InstancedMesh(part.geometry,part.material,capacity);
      mesh.name='Груз · '+cell.key;
      mesh.count=cell.members.length;
      mesh.instanceMatrix.setUsage(this.three.DynamicDrawUsage);
      mesh.boundingSphere=cell.bounds;
      if(old[index]){
        mesh.instanceMatrix.array.set(old[index].instanceMatrix.array);
        old[index].removeFromParent();
        old[index].dispose();
      }
      this.parent.add(mesh);
      return mesh;
    });
    cell.capacity=capacity;
  }

  remove(id,record) {
    const {cell,index}=record;
    const last=cell.members.pop();
    if(last!==record){
      last.index=index;
      cell.members[index]=last;
    }
    for(const mesh of cell.meshes){
      if(last!==record){
        mesh.getMatrixAt(cell.members.length,this.matrix);
        mesh.setMatrixAt(index,this.matrix);
        mesh.instanceMatrix.needsUpdate=true;
      }
      mesh.count=cell.members.length;
      if(!mesh.count){mesh.removeFromParent();mesh.dispose();}
    }
    if(!cell.members.length)this.cells.delete(cell.key);
    this.visible.delete(id);
  }

  update(entries,eye,range=82,onContact) {
    const rangeSquared=range*range;
    const exitSquared=(range+Math.min(3,range*.06))**2;
    const epoch=++this.epoch;
    for(const entry of entries){
      const {id,x,y,z}=entry;
      let record=this.visible.get(id);
      if((x-eye.x)**2+(z-eye.z)**2>=(record?exitSquared:rangeSquared))continue;
      const type=entry.kind==='oil'?(entry.container??'barrel'):entry.kind;
      const kind=Object.hasOwn(this.templates,type)?type:'wick';
      const tilt=entry.settled&&entry.container==='barrel'?.06:0;
      if(record?.impacted===false && entry.impacted===true)onContact?.(entry);
      if(record?.cell.kind===kind && record.x===x && record.y===y && record.z===z && record.tilt===tilt){
        record.epoch=epoch;record.impacted=entry.impacted;
        continue;
      }
      const cx=Math.floor(x/CELL),cy=Math.floor(y/CELL),cz=Math.floor(z/CELL);
      if(!record || record.cell.kind!==kind || record.cell.cx!==cx || record.cell.cy!==cy || record.cell.cz!==cz){
        if(record)this.remove(id,record);
        const cell=this.getCell(kind,cx,cy,cz);
        if(cell.members.length===cell.capacity)this.grow(cell);
        record={cell,index:cell.members.length};
        cell.members.push(record);
        this.visible.set(id,record);
      }
      Object.assign(record,{epoch,x,y,z,tilt,impacted:entry.impacted});
      this.pose.position.set(x,y,z);
      this.pose.rotation.z=tilt;
      this.pose.updateMatrix();
      const {cell,index}=record;
      for(let i=0;i<cell.meshes.length;i++){
        const mesh=cell.meshes[i];
        this.matrix.multiplyMatrices(this.pose.matrix,cell.shape.parts[i].local);
        mesh.setMatrixAt(index,this.matrix);
        mesh.instanceMatrix.needsUpdate=true;
        mesh.count=cell.members.length;
      }
    }
    for(const [id,record] of this.visible){
      if(record.epoch!==epoch)this.remove(id,record);
    }
  }
}
