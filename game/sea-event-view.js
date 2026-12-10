import { visibleSeaMail } from './sea-event.js';

// A painted spar, a heaving line and the removable chart case. Vertex colours
// keep the silhouette readable in unlit mode and allow the hull to use one draw.
export function createSeaMailView(T,parent) {
  const positions=[],colors=[],indices=[];
  const part=(geometry,color,x,y,z,rx=0,ry=0,rz=0)=>{
    geometry.rotateX(rx);geometry.rotateY(ry);geometry.rotateZ(rz);geometry.translate(x,y,z);
    const attr=geometry.getAttribute('position'),index=geometry.index?.array;
    const tint=new T.Color(color),base=positions.length/3;
    for(let n=0;n<attr.count;n++){
      const shade=.79+.17*Math.min(1,Math.max(0,attr.getY(n)))+.04*Math.cos(attr.getX(n)*2);
      positions.push(attr.getX(n),attr.getY(n),attr.getZ(n));
      colors.push(Math.round(tint.r*shade*255),Math.round(tint.g*shade*255),Math.round(tint.b*shade*255));
    }
    for(let i=0;i<(index?.length??attr.count);i++)indices.push(base+(index?index[i]:i));
    geometry.dispose();
  };
  const ring=(radius,tube,y,color,sides,cross)=>part(new T.TorusGeometry(radius,tube,cross,sides),color,0,y,0,Math.PI/2);
  const drum=(top,bottom,height,y,color,sides,open=false)=>part(new T.CylinderGeometry(top,bottom,height,sides,1,open),color,0,y,0);
  const iron='#263832',vermilion='#c54c2f',ivory='#edddb5',bronze='#a4854e';
  // Keep the outside shoulders sealed. The walls overlap at the other seams.
  drum(.36,.22,.33,-.03,iron,14);drum(.39,.36,.25,.23,vermilion,14,true);
  ring(.38,.035,.28,iron,14,4);drum(.19,.39,.22,.46,ivory,14);
  drum(.09,.15,.61,.85,vermilion,12,true);drum(.089,.093,.13,1.08,ivory,12,true);
  drum(.16,.095,.09,1.20,bronze,10);drum(.09,.09,.15,1.32,'#dabb64',8,true);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2;
    part(new T.CylinderGeometry(.012,.012,.22,5,1,true),iron,.11*Math.cos(a),1.31,.11*Math.sin(a));
  }
  drum(.06,.15,.09,1.43,iron,10);
  const roll=(radius,length,x,y,z,color,open=false)=>part(new T.CylinderGeometry(radius,radius,length,8,1,open),color,x,y,z,0,0,Math.PI/2);
  roll(.10,.51,0,.49,.28,'#71452c');
  for(const x of [-.24,-.16,.16,.24])roll(.108,.025,x,.49,.28,bronze,true);
  for(let i=0;i<3;i++)ring(.215,.018,.50+i*.031,'#ad9570',12,3);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Uint8BufferAttribute(colors,3,true));
  geometry.setIndex(indices);geometry.computeBoundingSphere();
  const group=new T.Group();group.name='Почтовый буй';group.visible=false;
  const body=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true}));group.add(body);
  const lens=new T.Mesh(new T.SphereGeometry(.092,8,4),new T.MeshBasicMaterial({color:'#fff1ad'}));
  lens.position.y=1.32;group.add(lens);parent.add(group);
  return {group,update(e){
    const s=visibleSeaMail(e);group.visible=Boolean(s);
    if(!s)return;
    const phase=e.elapsed+s.state.day;
    group.position.set(s.point.x,.075+.065*Math.sin(phase*1.6),s.point.z);
    group.rotation.set(.062*Math.sin(phase*1.32),.58,.075*Math.cos(phase*1.47));
    const beat=phase%2.8;
    lens.visible=beat<.16||(beat>.36&&beat<.52);
  }};
}
