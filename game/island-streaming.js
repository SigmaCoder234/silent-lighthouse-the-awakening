// Only presentation resources live here. The Expedition owns island layout,
// inventory, doors, contracts, enemies and saves even for an unloaded island.
const KEEP_MS=12000;
const MAX_RESIDENT=2;

export class IslandStreaming {
  constructor({build,release,warm,activate,deactivate}) {
    Object.assign(this,{build,release,warm,activate,deactivate});
    this.records=[];
    this.retiring=[];
    this.lastPlan=-Infinity;
    this.lastPump=-Infinity;
    this.loads=0;
    this.evictions=0;
    this.queueMs=0;
    this.peakSliceMs=0;
    this.operation=null;
    this.operationIsland=null;
    this.peakStep=null;
    this.operationPeaks=Object.create(null);
    this.pinAll=false;
  }

  reset(islands) {
    if(islands===this.layout)return;
    for(const entry of this.records) {
      entry.obsolete=true;entry.token=null;
      if(entry.state==='ACTIVE')this.deactivate(entry);
      if(entry.state==='EVICTING'){
        this.retiring.push({steps:entry.steps,id:entry.island.id});
      }else if(entry.view){
        entry.steps?.return();
        this.retiring.push({steps:this.release(entry.view),id:entry.island.id});
      }
    }
    this.layout=islands;
    this.records=islands.map(island=>({island,state:'UNLOADED',distance:Infinity,wanted:false,near:false,lastWanted:-Infinity}));
    this.lastPlan=-Infinity;
  }

  plan(expedition,eye,profile,now=performance.now(),force=false) {
    this.reset(expedition.islands);
    if(!force && now-this.lastPlan<120 && this.zone===expedition.player.zone &&
       this.destination===expedition.destination && Math.hypot(eye.x-this.x,eye.z-this.z)<4)return;
    this.lastPlan=now;this.x=eye.x;this.z=eye.z;this.zone=expedition.player.zone;this.destination=expedition.destination;
    const b=expedition.boat,route=expedition.dockById(expedition.destination)?.islandId;
    const look=expedition.afloat ? b.heading+(b.lookYaw||0) : expedition.player.yaw+Math.PI;
    const forecast=expedition.afloat ? Math.min(42,Math.abs(b.speed)*6) : 0;
    const travel=b.heading+(b.speed<0?Math.PI:0);
    const px=eye.x+Math.sin(travel)*forecast,pz=eye.z+Math.cos(travel)*forecast;
    // Rooms and individual fittings lose their silhouette long before the
    // navigational landmark does. Always preserve detail under the player's feet.
    const horizon=profile?.islands??750;
    const range=Math.min(horizon,100,Math.max(28,profile?.buildings??100));
    for(const e of this.records) {
      const {island}=e,dx=island.x-eye.x,dz=island.z-eye.z,centre=Math.hypot(dx,dz);
      const radius=island.r;
      const distance=Math.max(0,centre-radius);
      const predicted=Math.max(0,Math.hypot(island.x-px,island.z-pz)-radius);
      e.distance=distance;
      e.pinned=this.pinAll || (!expedition.afloat && expedition.player.zone===island.id);
      e.near=e.pinned || distance<=Math.min(horizon,range+(e.state==='ACTIVE'?17:0));
      const ahead=(dx*Math.sin(look||0)+dz*Math.cos(look||0))/Math.max(centre,1);
      e.priority=(e.pinned?-10000:e.near?-1000:0)+predicted-(route===island.id?26:0)-ahead*6;
      e.wanted=e.pinned || Math.min(distance,predicted)<=range+26+(route===island.id?18:0);
    }
    this.records.sort((a,b)=>a.priority-b.priority);
    let remaining=this.pinAll?this.records.length:MAX_RESIDENT;
    for(const e of this.records) {
      e.wanted=e.wanted && remaining>0;
      e.near=e.near && e.wanted;
      if(e.wanted){remaining--;e.lastWanted=now;}
      if(e.state==='ACTIVE' && !e.near){this.deactivate(e);e.state='INACTIVE';}
      if(e.state==='INACTIVE' && e.wanted)e.state='READY';
      if(e.state==='READY' && e.near){this.activate(e);e.state='ACTIVE';}
      if(e.state==='READY' && !e.wanted)e.state='INACTIVE';
      if(e.state==='UNLOADED' && e.wanted && !(now<e.retryAt))e.state='PREFETCHING';
      if(e.state==='PREFETCHING' && !e.wanted)e.state='UNLOADED';
    }
  }

  evict(e) {
    if(e.state==='ACTIVE')this.deactivate(e);
    e.state='EVICTING';
    e.steps?.return();
    e.steps=this.release(e.view);
    // Keep an outstanding native-art callback from publishing into a retired
    // generation. A fresh request builds a fresh view and promise.
    e.token=null;e.waiting=false;
  }

  wait(e,promise) {
    const token=e.token={};
    e.waiting=true;
    Promise.resolve(promise).then(()=>{if(e.token===token)e.waiting=false;},error=>{
      if(e.token===token && !e.obsolete) {
        this.failed(e,error);
      }
    });
  }

  failed(e,error) {
    e.error=error;
    e.retryAt=performance.now()+2000;
    if(e.view)this.evict(e);
    else e.state='UNLOADED';
  }

  step(now,preparing) {
    this.operation=null;this.subject=null;
    if(this.retiring.length){
      const old=this.retiring[0];
      this.operation='retire previous seed';this.operationIsland=old.id;
      if(old.steps.next().done){this.retiring.shift();this.evictions++;}
      return true;
    }
    let e=this.records.find(record=>record.state==='EVICTING');
    if(e){
      this.operation='release buffers';this.operationIsland=e.island.id;
      if(e.steps.next().done) {
        e.view=null;e.steps=null;e.state='UNLOADED';this.evictions++;
        if(e.wanted && !(now<e.retryAt))e.state='PREFETCHING';
      }
      return true;
    }
    const building=this.records.find(record=>record.state==='LOADING');
    const next=this.records.find(record=>record.state==='PREFETCHING' && (!preparing||record.near));
    if(building && !building.wanted && (next || now-building.lastWanted>KEEP_MS)){
      this.operation='cancel prefetch';this.operationIsland=building.island.id;
      this.evict(building);return true;
    }
    if(!building && next) {
      const resident=this.records.filter(record=>record.view);
      if(resident.length>=(this.pinAll?this.records.length:MAX_RESIDENT)) {
        const victim=resident.filter(record=>!record.wanted).sort((a,b)=>a.lastWanted-b.lastWanted)[0];
        if(!victim)return false;
        this.operation='evict inactive';this.operationIsland=victim.island.id;
        this.evict(victim);return true;
      }
      try{
        this.operation='begin island';this.operationIsland=next.island.id;
        const created=this.build(next.island);
        next.state='LOADING';next.view=created.view;next.steps=created.steps;next.error=null;next.warmed=false;
      }catch(error){this.failed(next,error);}
      return true;
    }
    if(building && !building.waiting) {
      e=building;
      this.operationIsland=e.island.id;
      try {
        const result=e.steps.next();
        if(!result.done){
          this.operation=typeof result.value==='string'?result.value:result.value?.operation??
            (result.value?.then?'native fittings':'sector bounds or LOD');
          this.subject=result.value?.subject??null;
          if(result.value?.then)this.wait(e,result.value);
          return true;
        }
        if(!preparing && !e.warmed && this.warm){
          if(this.compiling)return false;
          e.warmed=true;
          const current=e.view;
          this.operation='submit GPU warmup';
          const ready=this.warm([current.group],()=>e.view===current && e.state==='LOADING' && !e.obsolete,current.programInputs);
          if(ready?.then){
            this.compiling=ready;
            const clear=()=>{if(this.compiling===ready)this.compiling=null;};
            ready.then(clear,clear);
            this.wait(e,ready);return true;
          }
        }
      }catch(error){this.failed(e,error);return true;}
      this.operation='publish island';
      e.steps=null;e.state=e.wanted?'READY':'INACTIVE';this.loads++;
      if(e.near){this.activate(e);e.state='ACTIVE';}
      return true;
    }
    e=this.records.find(record=>record.state==='INACTIVE' && now-record.lastWanted>KEEP_MS);
    if(e){this.operation='expire inactive';this.operationIsland=e.island.id;this.evict(e);return true;}
    return false;
  }

  pump(now=performance.now(),preparing=false) {
    // A renderer preparation and the normal scene may share the same tick.
    if(!preparing && now-this.lastPump<1)return;
    const gap=now-this.lastPump;
    const budget=gap>22?1:gap>13?2:3;
    this.lastPump=now;
    const start=performance.now();
    let tick=start;
    do {
      if(!this.step(now,preparing))break;
      const end=performance.now(),ms=end-tick;
      if(this.operation && ms>(this.operationPeaks[this.operation]?.ms??-1)){
        const sample={operation:this.operation,island:this.operationIsland,subject:this.subject,ms,start:tick};
        this.operationPeaks[this.operation]=sample;
        if(!this.peakStep || ms>this.peakStep.ms)this.peakStep=sample;
      }
      tick=end;
    } while(tick-start<budget);
    this.queueMs=performance.now()-start;
    this.peakSliceMs=Math.max(this.peakSliceMs,this.queueMs);
  }

  snapshot(){
    const states={active:0,ready:0,inactive:0,unloaded:0,loading:0,prefetching:0,evicting:this.retiring.length};
    for(const e of this.records)states[e.state.toLowerCase()]++;
    return {...states,loads:this.loads,evictions:this.evictions,queueMs:this.queueMs,
      queueSize:states.prefetching+states.loading+states.evicting,peakSliceMs:this.peakSliceMs,
      peakStep:this.peakStep,operationPeaks:{...this.operationPeaks}};
  }
}
