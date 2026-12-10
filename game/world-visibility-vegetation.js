// The crown generator emits one main spray plus three pairs of lateral
// sprays per branch. Retain all branch tips and silhouettes in the first
// reduction. In the distance the main spray carries the same needle atlas.
const crownLibrary=new WeakMap();
const sedgeLibrary=new WeakMap();

function sedgeLevels(T,geometry){
  if(sedgeLibrary.has(geometry))return sedgeLibrary.get(geometry);
  const levels=[geometry];
  for(const blades of [6,3,1]){
    const lod=new T.BufferGeometry();
    for(const [name,attribute] of Object.entries(geometry.attributes))lod.setAttribute(name,attribute);
    lod.setIndex(geometry.index);
    // The golden-angle arrangement retains the footprint when a few leaves remain.
    lod.setDrawRange(0,blades*18);
    levels.push(lod);
  }
  sedgeLibrary.set(geometry,levels);
  return levels;
}

export function crownLevels(T,geometry) {
  const cached=crownLibrary.get(geometry);
  if(cached)return cached;
  const source=geometry.index.array;
  const sprays=(source.length-12)/12;
  if(!Number.isInteger(sprays)||sprays%7!==0)return [geometry];
  const levels=[geometry];
  for(let level=1;level<=3;level++) {
    const indices=[];
    for(let i=0;i<sprays;i++) {
      const twig=i%7,branch=Math.floor(i/7);
      if(level===1 ? twig!==0&&twig!==3&&twig!==4 :
          twig!==0||(level===3&&(branch%2!==0)))continue;
      for(let j=0;j<12;j++)indices.push(source[i*12+j]);
    }
    for(let j=sprays*12;j<source.length;j++)indices.push(source[j]);
    const lod=new T.BufferGeometry();
    for(const [name,attribute] of Object.entries(geometry.attributes))lod.setAttribute(name,attribute);
    lod.setIndex(indices);
    if(!geometry.boundingSphere)geometry.computeBoundingSphere();
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    lod.boundingSphere=geometry.boundingSphere;
    lod.boundingBox=geometry.boundingBox;
    levels.push(lod);
  }
  crownLibrary.set(geometry,levels);
  return levels;
}

export function vegetationLevel(distance,previous,rangeScale) {
  const range=distance/rangeScale;
  if(previous===0 && range<32)return 0;
  if(previous===1 && range>=26 && range<62)return 1;
  if(previous===2 && range>=53 && range<102)return 2;
  if(previous===3 && range>=89)return 3;
  return range<29?0:range<57?1:range<95?2:3;
}

export function* prepareLandSections(T,decor,island,shapes) {
  const groups=new Map(),matrix=new T.Matrix4(),color=new T.Color();
  for(const mesh of decor.children.slice()) {
    if(!mesh.isInstancedMesh)continue;
    const geometry=mesh.geometry;
    const vegetation=geometry===shapes.spruce||geometry===shapes.pineTrunk||geometry===shapes.sedge;
    if(!vegetation && geometry!==shapes.rock && (geometry!==shapes.basalt||mesh.count<3))continue;
    const category=vegetation?'vegetation':'rocks';
    const bins=new Map();
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix);
      // Few instances cost less as a single draw. Subdivide only dense batches.
      const tile=mesh.count<10?'all':(matrix.elements[12]>=island.x?'e':'w')+(matrix.elements[14]>=island.z?'s':'n');
      if(!bins.has(tile))bins.set(tile,[]);
      bins.get(tile).push(i);
    }
    for(const [tile,indices] of bins) {
      const key=category+' '+tile;
      let group=groups.get(key);
      if(!group){
        group=new T.Group();
        group.name=island.id+' · '+key;
        group.userData.drawCategory=category;
        group.userData.lodMeshes=[];
        groups.set(key,group);decor.add(group);
      }
      let part=mesh;
      if(bins.size>1) {
        part=new T.InstancedMesh(geometry,mesh.material,indices.length);
        part.castShadow=mesh.castShadow;part.receiveShadow=mesh.receiveShadow;
        indices.forEach((source,index)=>{
          mesh.getMatrixAt(source,matrix);part.setMatrixAt(index,matrix);
          if(mesh.instanceColor){mesh.getColorAt(source,color);part.setColorAt(index,color);}
        });
        part.computeBoundingSphere();
      }
      group.add(part);
      if(geometry===shapes.sedge)group.userData.lodMeshes.push({mesh:part,levels:sedgeLevels(T,geometry)});
      if(geometry===shapes.spruce){
        const levels=crownLevels(T,geometry);
        if(levels.length>1)group.userData.lodMeshes.push({mesh:part,levels});
        for(const source of indices) {
          mesh.getMatrixAt(source,matrix);
          group.userData.treeScale=Math.max(group.userData.treeScale??.5,matrix.getMaxScaleOnAxis());
        }
      }
    }
    if(bins.size>1){decor.remove(mesh);mesh.dispose();}
    yield;
  }
  decor.userData.visibilitySectors=[...groups.values()];
}
