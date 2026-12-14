// Runs in a disposable Playwright page. No tour hooks in the game bundle.
module.exports=async function install(){
  const {syncFinalIsland}=await import('/awakening-finale.js');
  const {createHeart}=await import('/awakening-boss.js');
  const g=window.__game,r=g.renderer,e=g.expedition,s=g.survival,w=g.world;
  const boat=structuredClone(e.boat),story=g.campaign.story,baseEffects=e.effects;
  const mobs=['blind','rooted','diver'].map(archetype=>({archetype,id:archetype,x:.08,y:.90,z:11.92,heading:.15,health:100}));
  const night=420,day=143;
  // Eye XYZ, aim XYZ, elapsed seconds, wind strength, rain.
  const scenes={
    day:[12,1.65,26,0,7.9,7,day,.64,.14],
    night:[12,1.65,26,0,7.9,7,night,.64,.14],
    dusk:[10,1.5,31,-1,7.2,6,317,.22,0],
    storm:[13,1.4,26,0,6,7,night,.98,.89],
    dock:[.2,2.38,14.28,1.55,.88,12.58,day,.73,.52],
    hull:[4.12,1.13,14.94,1.87,.57,12.78,316,.44,.28],
    fittings:[2.15,1.34,12.06,2.1,.56,13.89,day,.55,.31],
    harbor:[-.85,2.55,14.12,-3.9,2.31,20,night,.47,.29],
    stairs:[.38,8.2,1.83,2.26,8.25,-.25,night,.47,0],
    bench:[-1.42,11.6,1.21,-2.61,11.08,-.42,night,.47,0],
    lantern:[-1.24,18.4,1.32,.78,18.62,-.58,night,.47,0],
    far:[5,2.3,17,1,4,162,day,.27,0],
    middle:[1,1.55,83,1,4,162,day,.27,0],
    near:[1,1.58,124,1,3,150,day,.27,0],
    blind:[.17,2.43,14.55,.06,1.92,11.94,night,.53,.18],
    rooted:[.17,2.43,14.55,.06,1.92,11.94,310,.53,.18],
    diver:[.17,2.43,14.55,.06,1.92,11.94,night,.53,.18],
    below:[6,1.55,45,5,4,68,night,.35,.08],
    rise:[30,9.6,75,81,2.7,104,10,.04,0],
    heart:[94,4.35,110,94,6,121,day,.46,.12]
  };
  window.tourNames=Object.keys(scenes);
  window.tourFrame=(name,t=0,motion=false,dt=0,extra={})=>{
    let [x,y,z,tx,ty,tz,time,wind,rain]=extra.scene??scenes[name];
    const inside=['stairs','bench','lantern'].includes(name);
    const final=name==='rise'||name==='heart';
    const mob=mobs.find(m=>m.archetype===name);
    const clock=56+t*4;
    Object.assign(e.boat,boat);
    e.effects=baseEffects;e.afloat=false;
    if(name==='fittings'){
      e.effects={...baseEffects,keel:true,navigation:true,hullPlate:true,workLight:true,reserveTank:true,propeller:true};
      e.boat.lightOn=true;
    }
    if(motion){
      if(name==='night'){x-=5*t;z+=5*t;wind+=.28*t;rain+=.58*t;}
      if(name==='storm'){
        Object.assign(e.boat,{x:6+3*t*t,z:16+9*t,mooredAt:null,speed:2.6,heading:t*.65,pulling:true,rowingSince:time-2});
        for(const oar of Object.values(e.boat.oars))oar.drive=1;
        x=e.boat.x+3.4;y=1.36;z=e.boat.z+3.3;tx=e.boat.x;ty=.65;tz=e.boat.z;
      }
      if(name==='stairs'){
        const a=.46+5.36*t;
        x=.78+Math.sin(a)*1.49;z=-.58+Math.cos(a)*1.49;y=8.2+3.4*t;
        tx=.78+Math.sin(a+1.25)*1.49;tz=-.58+Math.cos(a+1.25)*1.49;ty=y-.47;
      }
      if(name==='middle'){z=17+107*t;x=5-4*t;}
    }
    if(mob){
      mob.stage=!motion?'windup':t>.84?'strike':t>.69?'windup':name==='rooted'&&t<.42?'awakening':'chase';
      mob.stageStarted=56;
      mob.z=motion?11.05+1.17*Math.min(1,t/.69):11.92;
    }
    s.enemies=mob?[mob]:[];
    s.belowPose=name==='below'?{kind:'distant',phase:motion?.16+t*.64:.39,variant:2,x:6,z:68,heading:1.28}:null;
    s.time=clock;
    g.campaign.day=final?20:name==='below'?18:1;
    story.awakened=final;story.rise=final?(motion&&name==='rise'?.35+t*.65:1):0;
    story.run=name==='heart'?{status:'arena',boss:createHeart(),relay:true}:null;
    syncFinalIsland(g);
    const pose={x,y:y-1.65,z,yaw:Math.atan2(x-tx,z-tz),pitch:Math.atan2(ty-y,Math.hypot(tx-x,tz-z)),floorPos:1+(y-8.2)/3.4};
    if(extra.boss)Object.assign(story.run.boss,extra.boss);
    if(extra.helm)Object.assign(e.boat,extra.helm);
    if(name==='rise')pose.watchRise=story.rise;
    Object.assign(e.player,pose,{zone:name==='heart'?'abyss':'home'});
    e.elapsed=time+t*4;e.morning=time!==night;
    e.stream(x,z);
    e.setWeather({strength:wind,rain,windX:.52*wind,windZ:-.26*wind});
    g.mode=inside?'WALK':'EXPEDITION';
    w.beam.angle=extra.angle??(motion?.24+2.01*t:.68);
    w.beam.castRays(w.fog);
    r.environment.windStrength=wind;r.environment.rain=rain;
    r.lastRender=r.lightingAt=r.fogAt=r.shadowAt=-Infinity;
    r.environment.drift.set(clock*(.0011+.01*e.weather.windX),clock*(.00036+.01*e.weather.windZ));
    r.motionClock=clock-dt;
    r.render(w,dt,clock,null,e,!inside,s,null,null,pose);
    return {pose,weather:e.weather,day:g.campaign.day,time:e.elapsed,clock,beam:w.beam.angle,boat:[e.boat.x,e.boat.z,e.boat.heading],
      active:[...r.expeditionView.islands.keys()],programs:r.gl.info.programs.length};
  };
  window.checkStreaming=async ()=>{
    // Real streaming pump, no prepareIslands fast path. Let day 18 warm
    // the future shore, then measure publication and the first complete view.
    const stream=r.expeditionView,events=[],start=performance.now();
    const next=()=>new Promise(requestAnimationFrame);
    let last='',peak=0,mounted=false;
    for(let i=0;i<800;i++){
      await next();
      mounted||=stream.abyssReady&&stream.islands.has('pine');
      const n=mounted?'rise':'below';
      const time=performance.now(),before=r.gl.info.programs.length;
      const meta=tourFrame(n,.6,n==='rise',1/60);
      const state=[n,...meta.active].join('/');
      const ms=performance.now()-time;
      peak=Math.max(peak,ms);
      if(last!==state){
        events.push({state,i,submitMs:ms,added:meta.programs-before,elapsedMs:time-start});
        last=state;
      }
      if(meta.active.includes('abyss')&&mounted){
        await next();
        const at=performance.now(),count=r.gl.info.programs.length;
        const full=tourFrame('rise');
        events.push({state:'full',submitMs:performance.now()-at,added:full.programs-count});
        return {events,peak};
      }
    }
    throw Error('Streaming incomplete '+last);
  };
  window.captureFrame=async (name)=>{
    window.tourFrame(name);
    await r.expeditionView.prepareIslands(e,()=>{});
    const before=r.gl.info.programs.length,start=performance.now();
    const meta=window.tourFrame(name);
    meta.submitMs=performance.now()-start;meta.newPrograms=meta.programs-before;
    meta.data=r.gl.domElement.toDataURL('image/jpeg',.965);
    return meta;
  };
  window.measureTour=async name=>{
    const d=g.performanceDebugger;
    const next=()=>new Promise(requestAnimationFrame);
    window.tourFrame(name);
    await r.expeditionView.prepareIslands(e,()=>{});
    for(let i=0;i<30;i++){await next();window.tourFrame(name,i/180,true,1/60);}
    d.configure(true,false);
    d.history=new d.history.constructor();
    for(let i=0;i<=180;i++){
      await next();
      d.beginTick(g,performance.now());
      window.tourFrame(name,i/180,true,1/60);
      d.endTick(g);
    }
    const {environment,frames,stats,gpuTimer}=d.snapshot();
    d.configure(false,false);
    const avg=key=>{const a=frames.map(f=>f[key]).filter(Number.isFinite);return a.length?a.reduce((s,n)=>s+n,0)/a.length:null;};
    return {name,environment,gpuTimer,stats,...Object.fromEntries(['calls','triangles','programs','textures','cpuMs','gpuMs'].map(k=>[k,avg(k)])),
      samples:frames.map(f=>[+f.frameMs.toFixed(2),f.gpuMs,f.calls,f.triangles,f.programs,f.textures])};
  };
};