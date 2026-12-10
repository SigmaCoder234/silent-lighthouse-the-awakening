import { ABYSS_COVER, ABYSS_LEDGES, ABYSS_SITE as island } from './awakening-island.js';

// Coordinates in the expedition's fixed local frame. Both variants keep the
// silhouettes and surface colours when reflections and post processing are off.
export function surveyCanvas(T){
  const positions=[],colors=[],uv=[],indices=[];
  const nx=26,nz=26;
  for(let j=0;j<=nz;j++){
    const v=j/nz,z=(v-.5)*4.45;
    for(let i=0;i<=nx;i++){
      const u=i/nx,x=(u-.5)*3.58,side=Math.abs(2*u-1);
      const seam=Math.sin(v*4*Math.PI),wrinkle=Math.sin(u*48+v*22)*.023+Math.sin(v*33-u*31)*.018;
      const loose=Math.sin(v*Math.PI)**2;
      const hem=Math.max(0,(side-.86)/.14);
      positions.push(x+.035*seam*side,2.38-1.34*side-.20*loose*(1-side*.55)+wrinkle+
        hem*(.095*Math.sin(26*v)+.08*Math.sin(47*v)),z);
      const salt=Math.max(0,hem*.7+.18*seam+.2*Math.sin(u*42+v*9)-.15);
      const stitched=(i===2||i===nx-2||j%13===0)?-.16:0;
      colors.push(.77+salt*.17+stitched,.74+salt*.21+stitched,.67+salt*.25+stitched);
      uv.push(u*2.35,v*2.8);
      if(i<nx && j<nz){const k=j*(nx+1)+i;indices.push(k,k+1,k+nx+1,k+1,k+nx+2,k+nx+1);}
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();return g;
}

export function chippedPierStone(T){
  const points=[[-.41,-.5],[.37,-.5],[.5,-.35],[.5,.36],[.36,.5],[-.38,.49],[-.5,.36],[-.49,-.38]];
  const vertex=(i,y,ring)=>[points[i][0]*ring,y,points[i][1]*ring];
  const positions=[],uv=[];
  const face=(a,b,c,top)=>{
    for(const p of [a,b,c]){positions.push(...p);uv.push(p[0]+p[2]*.49,top?p[2]:p[1]);}
  };
  for(let i=0;i<8;i++){
    const j=(i+1)%8,a=vertex(i,-.5,.94),b=vertex(j,-.5,.94),c=vertex(i,.31,1),d=vertex(j,.31,1);
    const e=vertex(i,.5,.89),f=vertex(j,.5,.89);
    face(a,c,b,false);face(b,c,d,false);face(c,e,d,false);face(d,e,f,false);face([0,.5,0],f,e,true);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
}

// Strata advance and recede at the same pressure planes; rain catches the lips.
export function tideLedge(T){
  const outline=[[-.47,-.24],[-.26,-.46],[.14,-.50],[.46,-.30],[.49,.02],
    [.31,.40],[-.06,.48],[-.37,.35],[-.49,.10]];
  const levels=[[0,1.02,'#35424c'],[.28,1,'#515a63'],[.34,1.05,'#8e98a0'],
    [.43,.91,'#495353'],[.66,.86,'#626569'],[.70,.92,'#abb0a4'],[.79,.81,'#697475'],[1,.65,'#a8a99a']];
  const positions=[],colors=[],uv=[],indices=[];
  const point=(i,j)=>{
    const [x,z]=outline[i],[y,r,color]=levels[j];
    return [x*r+.10*y,y+.075*Math.sin(2.4*i-.6)*Math.min(1,y*4)-x*.18*y,z*r+.055*y,color];
  };
  function face(a,b,c,light){
    const start=positions.length/3,ink=new T.Color();
    for(const [x,y,z,paint] of [a,b,c]){
      positions.push(x,y,z);uv.push(x*1.35+z*.27+y*.36,z*1.13+y*.73);
      ink.set(paint).multiplyScalar(light);colors.push(ink.r,ink.g,ink.b);
    }
    indices.push(start,start+1,start+2);
  }
  for(let i=0;i<outline.length;i++){
    const k=(i+1)%outline.length;
    for(let j=1;j<levels.length;j++){
      const a=point(i,j-1),b=point(k,j-1),c=point(i,j),d=point(k,j);
      const shade=.91+.12*Math.sin(i*2.7+j*.76);
      face(a,c,b,shade);face(b,c,d,shade);
    }
    face([.08,1.05,.05,'#a5a598'],point(k,levels.length-1),point(i,levels.length-1),1.04);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();return g;
}

export function* buildIslandRelics(part,sy){
  const X=island.x,Z=island.z,Y=island.h;
  const add=(shape,mat,x,y,z,...other)=>part(shape,mat,X+x,Y+y,Z+z,...other);
  for(const [i,[x,z,w,d,h,angle]] of ABYSS_LEDGES.entries()){
    const ground=sy(X+x,Z+z)??Y;
    part('shelf','shelf',X+x,ground-.17,Z+z,w,h,d,0,angle);
    // Naturally detached plates at the foot of the beds give the section a toe.
    for(let k=0;k<3;k++){
      const a=angle+.73+k*.98,xx=x+Math.cos(a)*w*.45,zz=z+Math.sin(a)*d*.50;
      const h0=sy(X+xx,Z+zz);if(h0===null)continue;
      part('shelf','shelf',X+xx,h0-.11,Z+zz,w*(.25+.06*k),.27+.24*k,d*(.28+.07*k),.04,angle+.26*k,.043);
    }
    if(i%3===2)yield 'coastal rock beds';
  }
  function timber(mat,a,b,width,depth=width){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],length=Math.hypot(dx,dy,dz);
    // YXZ rotation aligns local +Y with the segment; author every pole and
    // cable in the correct plane even when the path bends.
    const rz=-Math.asin(dx/length),rx=Math.atan2(dz,dy);
    add('box',mat,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,width,length,depth,rx,0,rz);
  }
  // Guy ropes, salt-eaten instrument trunks, field desk and spare cable reels.
  for(const z of [-24.12,-19.88]){
    timber('timber',[-7,.05,z],[-7,2.35,z],.085);
    timber('rope',[-7,2.32,z],[-7,.07,z+(z<-22?-1:1)*1.48],.035);
  }
  for(const side of [-1,1])for(const z of [-23.8,-20.3]){
    timber('rope',[-7+side*1.65,1.04,z],[-7+side*2.45,.09,z+.68],.033);
    add('post','rust',-7+side*2.45,.14,z+.68,.10,.34,.10,.15);
  }
  for(let i=0;i<4;i++){
    const x=-3.37+i%2*.77,z=-21.8+Math.floor(i/2)*.7;
    add('chipped','timber',x,.26,z,.73,.49,.59,0,i*.09);
    for(const s of [-1,1])add('box','metal',x+s*.21,.48,z,.041,.045,.58);
    add('box','paper',x,.28,z-.30,.25,.13,.025);
  }
  for(const x of [-5.47,-4.54])for(const z of [-22.23,-21.76])add('box','timber',x,.32,z,.08,.64,.08);
  for(let i=0;i<6;i++)add('box','dark',-5.15+i*.034,.756,-22.01+Math.sin(i)*.055,.019,.004,.18,0,i*.078);
  add('post','brass',-5.40,.87,-22.12,.17,.22,.17);
  add('bead','signal',-5.40,1.02,-22.12,.056,.091,.056);
  yield 'survey camp fittings';
  // A collapsed laboratory occupies the west shoulder. Exposed jambs, missing
  // roof boards, tilted doors and a screened receiver make it distinct from the temple.
  for(const [x,z,len,angle] of [[-12.5,-10,5.9,0],[-15.1,-7.7,4.2,Math.PI/2]]){
    for(let course=0;course<4;course++)for(let n=0;n<5;n++){
      if(course>1 && n===0 || course===3 && n===4)continue;
      const at=(n-2+(course%2)*.14)*len/5;
      add('chipped',course===2?'salt':'masonry',x+Math.cos(angle)*at,.32+course*.62,z+Math.sin(angle)*at,len/5,.60,.65,0,-angle);
    }
  }
  for(const x of [-13.48,-12.26])add('box','timber',x,1.06,-6.32,.16,2.14,.20,.05,0,.03);
  add('box','timber',-12.87,2.21,-6.3,1.50,.19,.22);
  for(let k=0;k<5;k++)add('box','boards',-13.32+k*.195,1.03,-6.18+k*.068,.184,1.91,.12,.19,.16,.038);
  for(const h of [.48,1.64])add('box','rust',-12.9,h,-6,.90,.09,.08,.15,.25,-.04);
  for(let k=0;k<4;k++)add('box','metal',-14.4+k*.68,2.49-.15*k,-8.33,.115,.14,3.8,.29,0,k*.017);
  for(let k=0;k<5;k++)add('box','boards',-14.68+k*.31,2.62-.10*k,-8.40,.30,.11,3.61,.29,0,-.085);
  // Ceramic insulators, a wired switchboard and moving-coil gauge faces.
  for(const s of [-1,1]){
    add('box','metal',-2.55+s*.34,1.22,-7.4,.08,.90,.13);
    for(let j=0;j<3;j++)add('post','salt',-2.54+s*.27,1.76+j*.10,-7,.16,.069,.16);
  }
  for(let j=0;j<2;j++){
    add('post','brass',-2.65+j*.28,1.06,-7.36,.25,.08,.25,Math.PI/2);
    add('post','paper',-2.65+j*.28,1.06,-7.413,.18,.025,.18,Math.PI/2);
    add('box','dark',-2.66+j*.28,1.082,-7.436,.018,.102,.018,0,0,.56-j);
  }
  for(let k=0;k<8;k++){
    const a=k/8,b=(k+1)/8;
    timber('rope',[2.2-15*a,3.45-2.12*Math.sin(a*Math.PI)-a*.61,-7-.94*a],
      [2.2-15*b,3.45-2.12*Math.sin(b*Math.PI)-b*.61,-7-.94*b],.055);
  }
  yield 'field laboratory';
  // The trade road was built from recovered column drums and fractured flags.
  const rnd=(id)=>{const a=Math.sin(id*43.13+13.6)*43758.5453;return a-Math.floor(a);};
  for(const [route,path] of island.paths.entries()){
    for(let i=1;i<path.points.length;i++){
      const [x0,z0]=path.points[i-1],[x1,z1]=path.points[i],dx=x1-x0,dz=z1-z0;
      const len=Math.hypot(dx,dz),steps=Math.ceil(len/1.26),angle=Math.atan2(dx,dz);
      for(let j=0;j<steps;j++)for(let lane=-1;lane<=1;lane++){
        const key=route*2100+i*193+j*13+lane+3;
        if(lane && rnd(key)<.15)continue;
        const t=(j+.5+rnd(key+5)*.11)/steps,side=lane*.78+(rnd(key+7)-.5)*.18;
        const x=x0+t*dx+side*dz/len,z=z0+t*dz-side*dx/len;
        const h=sy(X+x,Z+z);if(h===null)continue;
        part('chipped',rnd(key+4)>.67?'flags':'paving',X+x,h+.035,Z+z,.63+rnd(key+11)*.19,
          .075+rnd(key+8)*.04,len/steps*(.76+rnd(key+3)*.17),0,angle+(rnd(key+2)-.5)*.13);
      }
    }
    yield 'causeway '+route;
  }
  // Surviving vaults keep the full compression ring. Broken wings retain only
  // masonry supported by their springers, with the fallen crown at their feet.
  function arch(cx,cz,span,height,depth,angle,range){
    const radius=span*.5,spring=height-radius;
    const block=(mat,u,y,v,w,h,d,roll=0)=>
      add('chipped',mat,cx+u*Math.cos(angle)+v*Math.sin(angle),y,cz-u*Math.sin(angle)+v*Math.cos(angle),w,h,d,0,angle,roll);
    for(const side of [-1,1]){
      const u=side*radius,rows=Math.ceil(spring/.74),rowH=spring/rows;
      block('masonry',u,.21,0,1.84,.49,depth+.72);
      for(let row=0;row<rows;row++){
        block('masonry',u,(row+.5)*rowH,0,1.22-(row%2)*.08,rowH+.06,depth+.04);
      }
      block('salt',u,spring-.08,0,1.57,.26,depth+.39);
      block('masonry',u+side*.65,.58,.21,.76,1.17,depth*.83);
    }
    const count=15,step=Math.PI/count;
    for(let k=0;k<count;k++){
      if(range && k>=range[0] && k<=range[1])continue;
      const a=(k+.5)*step,keystone=k===7,mat=keystone?'salt':'masonry';
      block(mat,radius*Math.cos(a),spring+radius*Math.sin(a),0,2*(radius+.5)*Math.tan(step*.5)+.095,
        keystone?1.26:1.04,depth+(keystone?.19:0),a-Math.PI/2);
    }
  }
  arch(0,3,6.6,5.45,1.45,0,null);
  arch(-12.2,14,7.3,6.5,1.62,Math.PI*.39,[3,11]);
  arch(13.0,18.3,6.3,6.9,1.75,-Math.PI*.37,[3,10]);
  arch(-3,28.7,9.3,7.0,1.72,.13,null);
  // Bonded return walls give the entrance a threshold, thickness and human scale.
  for(const side of [-1,1])for(let row=0;row<4;row++)for(let n=0;n<4-row/2;n++){
    const z=3.64+.98*n+(row%2)*.32;
    add('chipped','masonry',side*(3.52+.16*n),.34+.62*row,z,1.08,.67,1.13,0,side*(.04+.03*n));
  }
  for(const [x,z,rot] of [[-8.6,24,-.31],[9.1,26,.42],[14.5,8,1.9],[-11.8,5.1,.2]]){
    for(let i=0;i<4;i++)add('chipped',i%3?'masonry':'salt',x+i*.67,.33+Math.sin(i*2.1)*.19,z+i*.47,.93,.64,1.27,.13*i,rot+i*.31,.18*i);
  }
  for(const [x,z,w,d,h] of ABYSS_COVER){
    for(let i=0;i<3;i++)add('chipped',i===1?'salt':'masonry',x,(i+.5)*h/3,z,w-i*.09,h/3,d-i*.07,0,.03*i);
    add('box','signal',x,h-.17,z-d/2-.012,.40,.057,.032);
  }
  yield 'broken vaults';
  // Water-torn flags mark the evacuation loop. A row of lenses points toward
  // the pier even if the player leaves the arena by the opposite side.
  for(const [x,z] of [[8,23],[12,8],[9,-4],[6,-17],[3,-29],[1.8,-36]]){
    add('chipped','masonry',x,.26,z,.82,.59,.79,0,.28);
    add('post','brass',x,.78,z,.26,.65,.26);
    add('bead','signal',x,1.18,z,.14,.21,.14);
    add('box','rust',x,1.40,z,.38,.07,.37,0,.2);
  }
}
