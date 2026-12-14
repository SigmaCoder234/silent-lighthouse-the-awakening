// Both the shell and its branching seams use the same anatomical surface.
export function platePoint(t,u){
  const arch=Math.sin(Math.PI*t),rib=.098*Math.cos(t*11*Math.PI+u*.44);
  const width=(.08+Math.pow(arch,.63)*1.23)*(1+.055*Math.sin(t*23+u*4));
  return [-t*1.15+.57*Math.sin(t*Math.PI)-.82*(1-u*u)*arch-rib*arch,
    3.55*t-.28*u*u*arch,u*width+.19*t*t];
}

// Each organ's main vessels and tributaries share a single indexed mesh.
// Shading and taper follow the vessel along the surface, even on Low.
export function vascularNetwork(T,organ){
  const points=[],colors=[],idx=[],sides=5;
  const dark=new T.Color(organ==='plate'?'#523f48':'#a83f43');
  const lit=new T.Color(organ==='plate'?'#e79d7b':'#ffb37c'),shade=new T.Color();
  function vessel(curve,radius,strength,steps){
    const path=Array.from({length:steps+1},(_,i)=>new T.Vector3(...curve(i/steps)));
    const start=points.length/3,outer=new T.Vector3(),side=new T.Vector3(),axis=new T.Vector3(),v=new T.Vector3();
    for(let i=0;i<=steps;i++){
      const t=i/steps,p=path[i];
      axis.subVectors(path[Math.min(steps,i+1)],path[Math.max(0,i-1)]).normalize();
      outer.set(0,0,1);
      if(Math.abs(axis.z)>.88)outer.set(1,0,0);
      side.crossVectors(axis,outer).normalize();outer.crossVectors(side,axis).normalize();
      const r=radius*(.20+.80*(1-t*t));
      for(let j=0;j<sides;j++){
        const angle=j*Math.PI*2/sides;
        v.copy(p).addScaledVector(outer,r*Math.cos(angle)).addScaledVector(side,r*Math.sin(angle));
        points.push(v.x,v.y,v.z);
        shade.copy(dark).lerp(lit,strength*(.60+.30*Math.cos(angle)+.07*Math.sin(t*12)));
        colors.push(shade.r,shade.g,shade.b);
        if(i<steps){
          const a=start+i*sides+j,b=start+i*sides+(j+1)%sides;
          idx.push(a,a+sides,b,b,a+sides,b+sides);
        }
      }
    }
  }
  if(organ==='plate'){
    const spine=t=>.09*Math.sin(t*10)-.03,skin=(t,u)=>{
      const p=platePoint(t,u);p[0]+=.046;return p;
    };
    vessel(f=>{const t=.07+.85*f;return skin(t,spine(t));},.044,1,18);
    for(let n=0;n<6;n++){
      const start=.15+n*.091,dir=n%2?-1:1;
      vessel(f=>skin(start+f*.23,spine(start)+dir*(.18*f+.46*f*f)),.029,.78,7);
    }
  }else{
    const skin=(t,a)=>{
      const y=-.82+2.35*t,section=Math.sqrt(Math.max(.04,1-((y-.09)/1.69)**2));
      return [1.435*section*Math.cos(a),y,1.235*section*Math.sin(a)];
    };
    for(let n=0;n<6;n++){
      const base=n*Math.PI/3+.21,curve=t=>base+.24*Math.sin(t*5+n)+.25*t;
      vessel(t=>skin(t,curve(t)),.074,1,18);
      for(const h of [.19,.48,.68])vessel(f=>skin(h+.24*f,curve(h)+f*(n%2?.37:-.37)),.039,.86,6);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(idx);g.computeVertexNormals();return g;
}
