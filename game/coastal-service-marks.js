// Painted enamel, brass screws and instrument graduations share one indexed draw per
// mounting surface. Dimensions are metres; the face points toward local positive Z.
const materials=new WeakMap();
const cream='#e6d5ab',ink='#303c3c',ochre='#c59652',green='#496b61',red='#994e3a';
const noRaycast=()=>{};

class Plate {
  constructor(T){this.T=T;this.points=[];this.colors=[];this.indices=[];}
  polygon(vertices,color,z){
    const first=this.points.length/3, c=new this.T.Color(color);
    for (const [x,y] of vertices){this.points.push(x,y,z);this.colors.push(c.r,c.g,c.b);}
    for (let i=1;i<vertices.length-1;i++)this.indices.push(first,first+i,first+i+1);
  }
  rect(x,y,w,h,color,z=.008){
    this.polygon([[x,y],[x+w,y],[x+w,y+h],[x,y+h]],color,z);
  }
  disc(x,y,r,color,z=.009){
    this.polygon(Array.from({length:10},(_,i)=>[x+r*Math.cos(i*.62831853),y+r*Math.sin(i*.62831853)]),color,z);
  }
  backing(w,h,paint) {
    const edge=.047,x=-w/2,y=-h/2;
    this.polygon([[x+edge,y],[x+w-edge,y],[x+w,y+edge],[x+w,y+h-edge],
      [x+w-edge,y+h],[x+edge,y+h],[x,y+h-edge],[x,y+edge]],ink,.002);
    this.rect(x+.018,y+.018,w-.036,h-.036,paint,.006);
    for(const sx of [-1,1])for(const sy of [-1,1]){
      const px=sx*(w/2-.057),py=sy*(h/2-.052);
      this.disc(px,py,.018,ochre,.011);
      this.rect(px-.008,py-.002,.016,.004,ink,.013);
    }
    // Chipped lower corners, an exposed rim and two runs below the lowest fixings.
    for(const sx of [-1,1]){
      const px=sx*(w/2-.073);
      this.polygon([[px-.011,y-.01],[px+.012,y-.006],[px+.006,y-.086]],'#79674f',.003);
    }
    this.rect(-w*.37,y+.019,w*.18,.008,'#a4a295',.010);
  }
  mesh(name){
    const T=this.T,g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.points,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    g.setIndex(this.indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
    const box=g.boundingBox,positions=g.attributes.position,uv=[];
    for(let i=0;i<positions.count;i++) {
      uv.push((positions.getX(i)-box.min.x)/(box.max.x-box.min.x),(positions.getY(i)-box.min.y)/(box.max.y-box.min.y));
    }
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    if(!materials.has(T))materials.set(T,new T.MeshLambertMaterial({vertexColors:true,emissive:'#191a17'}));
    const m=new T.Mesh(g,materials.get(T));m.name=name;m.raycast=noRaycast;
    m.receiveShadow=true;m.userData.ownGeometry=true;return m;
  }
}

function gauge(p,x,y,n,color,z=.011) {
  for(let i=0;i<n;i++)p.rect(x,y+i*.036,i%5===0?.104:i%2===0?.067:.043,.011,color,z);
}

export function roomServiceMarks(T,spec) {
  const district=spec.id.split('/')[0];
  if(!['pine','quarantine','breakwater'].includes(district))return null;
  // Use solid outer masonry above typical furniture height, outside authored windows/doors.
  const panel=spec.walls.find(w=>w.w>1.45 && w.d<.4 && w.height>=2.8 && Math.abs(w.z-spec.z)>spec.d/2-.27);
  if(!panel)return null;
  const p=new Plate(T);
  if(district==='pine'){
    p.backing(.78,.38,green);
    p.polygon([[-.24,-.02],[-.13,-.09],[.01,-.065],[.12,.01],[.01,.087],[-.13,.089]],cream,.011);
    p.polygon([[.105,.015],[.235,-.075],[.235,.10]],ochre,.012);
    p.disc(-.152,.035,.014,ink,.013);
    for(let i=0;i<5;i++)p.rect(-.23+i*.093,-.126,.04,.008,cream,.012);
  }else if(district==='quarantine'){
    p.backing(.79,.48,'#d7cba7');
    p.rect(-.245,-.039,.26,.083,red,.010);p.rect(-.157,-.13,.081,.27,red,.011);
    gauge(p,.126,-.13,8,green);p.rect(.10,-.139,.012,.287,green,.011);
  }else{
    p.backing(.82,.46,ink);
    for(let i=0;i<3;i++){
      const x=-.30+i*.155;
      p.polygon([[x,-.12],[x+.07,-.12],[x+.16,0],[x+.07,.12],[x,.12],[x+.09,0]],ochre,.011);
    }
    p.rect(.25,-.13,.025,.26,cream,.012);
  }
  const mesh=p.mesh('Знак береговой службы · '+spec.name);
  const north=panel.z<spec.z;
  mesh.position.set(panel.x,spec.floor+2.01,panel.z+(north?1:-1)*.142);
  mesh.rotation.y=north?0:Math.PI;
  return mesh;
}

export function watchFloorMark(T,floor) {
  const p=new Plate(T);
  p.backing(.81,.42,'#45655d');
  // Four watch stations carry matching landing numerals, visible under the work light.
  p.rect(-.30,-.113,.30,.017,ochre); p.rect(-.30,.106,.30,.017,ochre);
  for(let i=0;i<floor;i++)p.rect(-.254+i*.064,-.096,.031,.20,cream,.012);
  p.polygon([[.08,-.105],[.14,-.105],[.24,.015],[.28,-.015],[.28,.117],[.14,.117],[.19,.079]],cream,.012);
  return p.mesh('Лестничная марка · '+floor);
}

export function quayTideScale(T) {
  const p=new Plate(T);
  p.backing(.23,1.35,'#c7c4a3');
  for(let i=0;i<24;i++){
    const y=-.60+i*.051,alternate=Math.floor(i/5)%2;
    p.rect(-.081,y,i%5===0?.14:i%2===0?.079:.042,.015,alternate?red:ink,.012);
    if(i%5===0)p.rect(.069,y,.014,.031,alternate?red:ink,.012);
  }
  return p.mesh('Водомерная рейка на внешней свае');
}
