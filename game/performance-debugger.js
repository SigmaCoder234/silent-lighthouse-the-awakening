import { paintVisibilityMap } from './visibility-map.js';

const softwareWarning='Возможно, аппаратное ускорение браузера отключено. Это может значительно снижать производительность игры. Проверьте настройки графического ускорения браузера';

export function graphicsEnvironment(gl) {
  const debug=gl.getExtension('WEBGL_debug_renderer_info');
  const renderer=(debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '';
  const version=gl.getParameter(gl.VERSION) || '';
  const software=/swiftshader|llvmpipe|softpipe|swrast|software rasterizer|software renderer|microsoft basic render driver|\bWARP\b/i.test(renderer);
  const namedGpu=/nvidia|geforce|quadro|radeon|amd|intel|apple (?:gpu|[am]\d)|adreno|mali|powervr|videocore|xclipse/i.test(renderer);
  return {renderer,version,webgl2:/WebGL 2/i.test(version),acceleration:software?'software':namedGpu?'hardware-reported':'unknown'};
}

// Times are monotonic milliseconds from performance.timeOrigin. A drawn frame
// acquires its interval at the next draw, preserving FPS caps and skipped rAFs.
class Ring {
  constructor(capacity) { this.slots=new Array(capacity); this.count=0; this.next=0; }
  push(value) {
    this.slots[this.next]=value;
    this.next=(this.next+1)%this.slots.length;
    this.count=Math.min(this.count+1,this.slots.length);
  }
  values() {
    const first=this.count===this.slots.length ? this.next : 0;
    return Array.from({length:this.count},(_,i)=>this.slots[(first+i)%this.slots.length]);
  }
}

export class FrameHistory {
  constructor(capacity=600) {
    this.recent=new Ring(capacity);
    this.long=new Ring(120);
    this.previous=null;
  }
  breakCadence() { this.previous=null; }
  submit(frame) {
    const previous=this.previous;
    this.previous=frame;
    if (!previous || frame.at<=previous.at) return;
    previous.frameMs=frame.at-previous.at;
    this.recent.push(previous);
    if (previous.frameMs>=50) this.long.push(previous);
  }
  snapshot() {
    const frames=this.recent.values(), count=frames.length;
    const times=frames.map(f=>f.frameMs).sort((a,b)=>a-b);
    const sum=times.reduce((a,b)=>a+b,0);
    const worstCount=Math.ceil(count*.01);
    const worstSum=times.slice(-worstCount).reduce((a,b)=>a+b,0);
    const latest=frames.at(-1);
    const stats={count,currentFps:latest ? 1000/latest.frameMs : null,
      averageFps:count ? count*1000/sum : null, low1Fps:count>=100 ? 1000*worstCount/worstSum : null,
      p95Ms:count?times[Math.ceil(count*.95)-1]:null, p99Ms:count?times[Math.ceil(count*.99)-1]:null,
      maximumMs:times.at(-1)??null, longFrameCount:times.filter(t=>t>=50).length};
    return {frames,stats,longFrames:this.long.values()};
  }
}

export class GpuTimer {
  constructor(gl,limit=6) {
    this.gl=gl;
    this.ext=gl?.createQuery && gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.limit=limit;
    this.pending=[];
    this.active=null;
  }
  begin(frame) {
    const {gl,ext}=this;
    if (!ext || this.active || this.pending.length>=this.limit || gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY)) return;
    const query=gl.createQuery();
    if (!query) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
    this.active={query,frame};
  }
  end() {
    if (!this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active=null;
  }
  poll() {
    if (!this.pending.length) return;
    const {gl,ext}=this;
    const disjoint=gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (this.pending.length) {
      const {query,frame}=this.pending[0];
      if (!disjoint && !gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)) break;
      if (!disjoint) {
        frame.gpuMs=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
        this.latestMs=frame.gpuMs;this.latestAt=performance.now();
      }else this.latestMs=null;
      gl.deleteQuery(query);
      this.pending.shift();
    }
  }
  dispose() {
    this.end();
    for (const {query} of this.pending) this.gl.deleteQuery(query);
    this.pending.length=0;
  }
}

function frameContext(g) {
  const r=g.renderer, e=g.expedition, s=g.activeSurvival, options=r.shaderManager.options;
  const location=g.mode==='EXPEDITION' ? e.zoneName : 'Маяк · этаж '+Math.round(g.world.keeper.floorPos);
  const workers=Object.keys(g.campaign.outpost?.workers??{}).length;
  return {scene:g.mode, location, paused:g.paused || Boolean(g.interfaceOpen), daylight:Boolean(e.morning),
    preset:r.graphicsMode, quality:r.quality, shaders:options.tier, pixelRatio:r.gl.getPixelRatio(),
    drawDistance:g.ui?.settings?.drawDistance??null, dynamicOptimization:r.budget.dynamicOptimization??null,
    targetFps:r.budget.targetFps??null, detailScale:r.budget.worldScale??null,
    renderScale:r.budget.pixelRatio/r.budget.dpr, width:r.gl.domElement.width,height:r.gl.domElement.height,
    npcs:workers+(s?.enemies.length??0)+(s?.islandEnemies.length??0)+Number(Boolean(g.assistant)),
    subsystems:{simulation:g.isActiveMode() && !g.paused && !g.interfaceOpen, shadows:options.shadows,
      post:r.post.enabled,bloom:r.post.enabled && r.post.useBloom, ocean:options.richWater,monitor:g.mode==='BEAM_CONTROL'}};
}

const number=(n,d=1)=>Number.isFinite(n) ? n.toFixed(d) : '—';

export class PerformanceDebugger {
  constructor(output) {
    this.output=output;
    this.history=new FrameHistory();
    this.events=new Ring(180);
    this.longTasks=new Ring(120);
    this.visibleIds=new Set();
    this.lastUi=-Infinity;
    this.nextQuery=0;
  }
  setGraphicsContext(gl) {
    this.context=gl;
    this.environment=graphicsEnvironment(gl);
    const warning=globalThis.document?.getElementById?.('gpu-acceleration-warning');
    if(warning){
      warning.hidden=this.environment.acceleration!=='software';
      warning.textContent=warning.hidden?'':softwareWarning;
    }
  }
  configure(enabled,detailed,overlay=false) {
    this.overlay=Boolean(overlay && enabled);
    this.map=globalThis.document?.getElementById?.('visibility-map');
    if(this.map)this.map.hidden=!this.overlay;
    this.detailed=Boolean(detailed && enabled);
    if (!this.detailed) this.removeHooks();
    if (this.enabled===Boolean(enabled)) return;
    this.enabled=Boolean(enabled);
    this.output.hidden=!this.enabled;
    this.output.textContent=this.enabled ? 'Ожидание отрисовки…' : '';
    this.history.breakCadence();
    if (this.enabled)this.observeLongTasks();
    else {this.releaseTimer();this.removePassHooks();this.taskObserver?.disconnect();this.taskObserver=null;}
  }
  observeLongTasks() {
    const Observer=globalThis.PerformanceObserver;
    if(!Observer?.supportedEntryTypes?.includes('longtask'))return;
    this.taskObserver=new Observer(list=>{
      for(const entry of list.getEntries())
        this.longTasks.push({at:entry.startTime,durationMs:entry.duration,name:entry.name});
    });
    this.taskObserver.observe({type:'longtask'});
  }
  resource(label,done,total) {
    this.loading={at:performance.now(),label,done,total};
    if (this.enabled) {
      this.events.push(this.loading);
      if (this.history.previous) this.history.previous.loadingUntilNextDraw=this.loading;
    }
  }
  releaseTimer() {
    this.timer?.dispose();
    this.timer=null;
    this.gpuStatus='inactive';
  }
  suspend() {
    this.history.breakCadence();
    this.releaseTimer();
    this.removeHooks();
    this.removePassHooks();
  }
  removePassHooks() {
    for (const {target,method,wrapper,original} of this.passHooks??[]) if(target[method]===wrapper)target[method]=original;
    this.passHooks=null;this.passRenderer=null;
  }
  attachPassHooks(r) {
    if(this.passRenderer===r)return;
    this.removePassHooks();this.passRenderer=r;this.passHooks=[];
    const tracker=this,info=r.gl.info;
    const wrap=(target,method,classify)=>{
      const original=target?.[method];
      if(typeof original!=='function')return;
      function wrapper(...args){
        const passes=tracker.frame?.passes;
        if(!passes)return original.apply(this,args);
        const name=classify(args),beginCalls=info.render.calls,beginTriangles=info.render.triangles;
        const parent=tracker.pass,own={children:0,childTriangles:0};
        tracker.pass=own;
        try {return original.apply(this,args);}
        finally {
          const calls=info.render.calls-beginCalls,triangles=info.render.triangles-beginTriangles;
          if(parent){parent.children+=calls;parent.childTriangles+=triangles;}
          const p=passes[name]??={calls:0,triangles:0};
          p.calls+=calls-own.children;p.triangles+=triangles-own.childTriangles;
          tracker.pass=parent;
        }
      }
      target[method]=wrapper;this.passHooks.push({target,method,original,wrapper});
    };
    wrap(r.gl,'render',([scene,camera])=>camera===r.beamCamera?'monitor':scene===r.post?.scene?'post':scene===r.scene?'main':'other');
    wrap(r.gl.shadowMap,'render',()=>'shadows');
  }

  beginAdaptiveTick(g,now) {
    const r=g.renderer,b=r?.budget;
    if(!b?.dynamicOptimization || !b.allowResolution || !g.isActiveMode() || g.paused || g.interfaceOpen || document.hidden){
      if(this.timer)this.releaseTimer();
      return false;
    }
    if(now<this.nextQuery)return false;
    this.timer??=new GpuTimer(r.gl.getContext());
    this.timer.poll();this.copyGpuSample(b);
    this.nextQuery=now+250;
    if(!this.timer.ext)return false;
    this.adaptiveProbe={gpuMs:null};
    return true;
  }
  endAdaptiveTick() {this.timer?.end();this.adaptiveProbe=null;}
  copyGpuSample(budget) {
    if(budget?.dynamicOptimization && budget.allowResolution){
      budget.gpuMs=this.timer.latestMs;budget.gpuSampleAt=this.timer.latestAt;
    }
  }
  removeHooks() {
    for (const {target,method,wrapper,descriptor} of this.hooks??[]) {
      if (target[method]!==wrapper) continue;
      if (descriptor) Object.defineProperty(target,method,descriptor);
      else delete target[method];
    }
    this.hooks=null;
    this.hookRenderer=null;this.hookSurvival=null;this.hookThreats=null;
  }
  profileMethods(g) {
    const r=g.renderer, threats=g.survival?.islandThreats;
    if (this.hooks && this.hookRenderer===r && this.hookSurvival===g.survival && this.hookThreats===threats) return;
    this.removeHooks();
    this.hookRenderer=r; this.hookSurvival=g.survival; this.hookThreats=threats;
    this.hooks=[];
    const monitor=this;
    for (const [prefix,target,methods] of [
      ['GameEngine',g,['stepExpedition','updatePresentation']],['Renderer',r,['render','towerObjectInView']],
      ['Survival',g.survival,['step']],['IslandThreats',threats,['step','walkable']],
      ['PostFX',r.post,['render']],['ExpeditionView',r.expeditionView,['update']],
    ]) for (const method of methods) {
      const original=target?.[method];
      if (typeof original!=='function') continue;
      const name=prefix+'.'+method, descriptor=Object.getOwnPropertyDescriptor(target,method);
      function wrapper(...args) {
        const functions=monitor.frame?.functions;
        if (!functions) return original.apply(this,args);
        const start=performance.now(),outerChildren=monitor.childMs??0;
        monitor.childMs=0;
        try { return original.apply(this,args); }
        finally {
          const elapsed=performance.now()-start;
          const record=functions[name]??={calls:0,totalMs:0,selfMs:0};
          record.calls++;record.totalMs+=elapsed;record.selfMs+=Math.max(0,elapsed-monitor.childMs);
          monitor.childMs=outerChildren+elapsed;
        }
      }
      target[method]=wrapper;
      this.hooks.push({target,method,wrapper,descriptor});
    }
  }
  beginTick(g,now) {
    if (document.hidden || g.mode==='MENU') {
      this.history.breakCadence();
      return;
    }
    if (g.preparation && !g.livePreparation) return;
    const idle=Boolean(g.paused || g.interfaceOpen);
    if (idle!==this.idle) this.history.breakCadence();
    this.idle=idle;
    if (this.detailed) this.profileMethods(g);
    const {gl}=g.renderer;
    this.timer??=new GpuTimer(gl.getContext());
    this.gpuStatus=this.timer.ext ? 'supported' : 'unsupported';
    this.timer.poll();
    this.copyGpuSample(g.renderer.budget);
    this.attachPassHooks(g.renderer);
    this.frame={at:now,gpuMs:null,passes:{},loading:this.loading,sectionsMs:this.detailed ? {} : null,
      functions:this.detailed ? {} : null};
    this.childMs=0;
    this.markAt=this.start=performance.now();
    // Three normally resets counts at each render(), including the last
    // fullscreen pass. Temporarily accumulate all passes of this game tick.
    const info=gl.info;
    this.autoReset=info.autoReset;
    if (this.autoReset) info.reset();
    this.callsBefore=info.render.calls;
    this.trianglesBefore=info.render.triangles;
    info.autoReset=false;
  }
  section(name) {
    if (!this.frame?.sectionsMs) return;
    const now=performance.now();
    this.frame.sectionsMs[name]=now-this.markAt;
    this.markAt=now;
  }
  beginRender() {
    if(this.adaptiveProbe){this.timer.begin(this.adaptiveProbe);return;}
    if (this.frame && this.frame.at>=this.nextQuery) {
      this.timer.begin(this.frame);
      this.nextQuery=this.frame.at+(this.detailed ? 0 : 125);
    }
  }
  endTick(g) {
    const frame=this.frame;
    if (!frame) return;
    this.frame=null;
    this.timer.end();
    const gl=g.renderer.gl, info=gl.info;
    info.autoReset=this.autoReset;
    const calls=info.render.calls-this.callsBefore;
    frame.cpuMs=performance.now()-this.start;
    if (frame.sectionsMs) frame.sectionsMs.render=performance.now()-this.markAt;
    if (!calls) {
      // Simulation may keep ticking between draws under a frame cap. Its CPU
      // work belongs to the interval beginning at the preceding drawn frame.
      const previous=this.history.previous;
      if (!previous) return;
      previous.cpuMs+=frame.cpuMs;
      previous.skippedTicks=(previous.skippedTicks??0)+1;
      if (frame.sectionsMs) {
        previous.sectionsMs??={};
        for (const [phase,ms] of Object.entries(frame.sectionsMs))
          previous.sectionsMs[phase]=(previous.sectionsMs[phase]??0)+ms;
        previous.functions??={};
        for (const [name,call] of Object.entries(frame.functions)) {
          const sum=previous.functions[name]??={calls:0,totalMs:0,selfMs:0};
          sum.calls+=call.calls;sum.totalMs+=call.totalMs;sum.selfMs+=call.selfMs;
        }
      }
      return;
    }
    if (frame.at-this.lastUi>=500) {
      const items=gl.renderLists.get(g.renderer.scene,0);
      this.visibleIds.clear();
      for (const list of [items.opaque,items.transmissive,items.transparent]) {
        for (const {object} of list) this.visibleIds.add(object.id);
      }
      this.objectsAt=frame.at;
      const r=g.renderer;
      const visibility=r.worldVisibility?.snapshot();
      this.visibility=visibility?{...visibility,lodCounts:visibility.lodCounts?.slice()}:null;
      this.streaming=r.expeditionView?.streaming?.snapshot()??null;
      this.simulation=r.simulationStats?{...r.simulationStats}:null;
      this.heapBytes=performance.memory?.usedJSHeapSize??null;
      let total=0;r.scene.traverse(()=>{total++;});this.sceneNodes=total;
      if(this.overlay)paintVisibilityMap(this.map,r);
    }
    Object.assign(frame,frameContext(g),{calls,triangles:info.render.triangles-this.trianglesBefore,
      visibleObjects:this.visibleIds.size, objectsSampledAt:this.objectsAt,
      sceneNodes:this.sceneNodes,visibility:this.visibility,culledObjects:this.visibility?this.visibility.totalObjects-this.visibility.visibleObjects:null,
      streaming:this.streaming,simulation:this.simulation,heapBytes:this.heapBytes,
      geometries:info.memory.geometries,textures:info.memory.textures,programs:info.programs.length});
    this.history.submit(frame);
    if (frame.at-this.lastUi>=500) {
      this.lastUi=frame.at;
      this.updatePanel();
    }
  }
  snapshot() {
    const environment=this.context?{...this.environment,buffer:[this.context.drawingBufferWidth,this.context.drawingBufferHeight]}:null;
    return {version:2,timeOrigin:performance.timeOrigin,gpuTimer:this.gpuStatus,environment,
      longTaskSupport:globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')??false,longTasks:this.longTasks.values(),
      loadingEvents:this.events.values(),...this.history.snapshot()};
  }
  updatePanel() {
    const {frames,stats}=this.history.snapshot(),f=frames.at(-1);
    if (!f) return;
    const gpu=frames.findLast(sample=>sample.gpuMs!==null)?.gpuMs;
    const v=f.visibility,s=f.streaming,n=f.simulation;
    this.output.textContent=[
      f.location+' · '+f.preset+' / '+f.quality+' · шейдеры '+f.shaders,
      this.environment && this.environment.version+' · '+(this.environment.renderer||'GPU не указан браузером'),
      this.environment?.acceleration==='software' && softwareWarning,
      'FPS '+number(stats.currentFps)+'  ·  сред. '+number(stats.averageFps)+'  ·  1% low '+number(stats.low1Fps),
      'Кадр '+number(f.frameMs)+' мс  ·  CPU '+number(f.cpuMs)+'  ·  GPU '+number(gpu),
      'p95 '+number(stats.p95Ms)+'  ·  p99 '+number(stats.p99Ms)+' мс',
      'Вызовы '+f.calls+'  ·  треуг. '+Math.round(f.triangles).toLocaleString('ru')+'  ·  объектов '+f.visibleObjects,
      'Геометрии '+f.geometries+'  ·  текстуры '+f.textures+'  ·  программы '+f.programs,
      'NPC '+f.npcs+'  ·  буфер '+f.width+'×'+f.height+'  ·  масштаб '+number(f.renderScale*100,0)+'%',
      'Кадры ≥50 мс '+stats.longFrameCount+' / '+stats.count+'  ·  макс. '+number(stats.maximumMs)+' мс',
      v && 'Узлы сцены '+f.sceneNodes+'  ·  видимые / учтённые '+v.visibleObjects+' / '+v.totalObjects,
      v && 'Отсечено '+number(v.totalObjects-v.visibleObjects,0)+'  ·  ракурс '+number(v.frustumCulled,0)+'  ·  стены '+number(v.occlusionCulled,0)+'  ·  дальность '+number(v.distanceCulled,0),
      v?.lodCounts && 'LOD 0–4  '+v.lodCounts.join(' / '),
      s && 'Чанки: активны '+s.active+'  ·  загрузка '+s.loading+'  ·  выгружены '+s.unloaded,
      s && 'Очередь '+s.queueSize+'  ·  работа '+number(s.queueMs,2)+' мс',
      n && 'Симуляция: полная '+number(n.full,0)+'  ·  упрощённая '+number(n.simplified,0)+'  ·  событийная '+number(n.discrete,0),
      this.detailed && 'AI '+number(f.functions?.['IslandThreats.step']?.totalMs,2)+'  ·  луч взаимодействия '+number(f.functions?.['Renderer.towerObjectInView']?.totalMs,2)+' мс',
      f.passes && Object.entries(f.passes).filter(([,p])=>p.calls).map(([name,p])=>
        ({main:'Сцена',monitor:'Монитор',shadows:'Тени',post:'Эффекты',other:'Прочее'}[name]??name)+' '+p.calls+'/'+p.triangles).join('  ·  '),
      Number.isFinite(f.heapBytes) && 'JS-куча '+number(f.heapBytes/1048576,1)+' МиБ',
    ].filter(Boolean).join('\n');
  }
  download() {
    const blob=new Blob([JSON.stringify(this.snapshot())],{type:'application/json'});
    const url=URL.createObjectURL(blob), link=document.createElement('a');
    link.href=url;link.download='silent-lighthouse-performance.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
}

