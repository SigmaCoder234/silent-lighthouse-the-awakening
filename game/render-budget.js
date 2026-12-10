import { resolveDrawDistance } from './draw-distance.js';

const PIXEL_BUDGET = 1920 * 1080;
const SAMPLE_WINDOW_MS = 950;
const SLOW_FRAME_MS = 22;

export function renderedDelta(state,dt,clock,limit,paused=false) {
  if (paused && state.pausedFrame && Number.isFinite(state.lastRender)) return -1;
  if (paused || state.pausedFrame) state.lastRender=-Infinity;
  state.pausedFrame=paused;
  const interval=dt>0 ? limit : .065;
  state.pendingVisualTime=dt>0 ? (state.pendingVisualTime || 0)+dt : 0;
  const continuing=interval>0 && state.renderInterval===interval && Number.isFinite(state.lastRender) && clock>=state.lastRender;
  if (continuing && clock+.00025<state.drawDue) return -1;
  state.drawDue=continuing ? state.drawDue+interval*(1+Math.floor((clock+.00025-state.drawDue)/interval)) : clock+interval;
  state.renderInterval=interval;
  state.lastRender=clock;
  const elapsed=state.pendingVisualTime;
  state.pendingVisualTime=0;
  return elapsed;
}

export class RenderBudget {
  configureWorld(enabled,targetFps,allowResolution) {
    const target=[30,45,60,90,120].includes(targetFps)?targetFps:60;
    if(this.dynamicOptimization===enabled && this.targetFps===target && this.allowResolution===allowResolution)return false;
    this.dynamicOptimization=enabled;
    this.targetFps=target;
    this.allowResolution=allowResolution;
    this.worldScale=1;
    this.scaleStep=0;
    this.worldChanged=true;
    this.gpuMs=null;
    this.clearSamples();
    return true;
  }

  drawDistances(settings) {
    if (this.distances && this.distanceMode===settings.drawDistance && this.distanceOverrides===settings.customDistances &&
        this.distanceScale===this.worldScale) return this.distances;
    this.distanceMode=settings.drawDistance;
    this.distanceOverrides=settings.customDistances;
    this.distanceScale=this.worldScale;
    this.distances=resolveDrawDistance(this.distanceMode,this.distanceOverrides,this.worldScale);
    return this.distances;
  }

  configure(mode, scale, dpr, width, height, adaptiveMode = 'auto') {
    if (!this.worldChanged && this.mode === mode && this.scale === scale && this.dpr === dpr &&
        this.width === width && this.height === height && this.adaptiveMode === adaptiveMode) return;
    const keepAdaptation = !this.worldChanged && this.adaptive && this.mode===mode && this.scale===scale && this.adaptiveMode===adaptiveMode;
    this.worldChanged=false;
    const previousRatio = this.pixelRatio;
    this.mode = mode;
    this.scale = scale;
    this.dpr = dpr;
    this.width = width;
    this.height = height;
    this.adaptiveMode = adaptiveMode;

    const legacy=this.dynamicOptimization===undefined;
    const auto = legacy ? adaptiveMode === 'on' || (mode === 'auto' && adaptiveMode !== 'off') : this.dynamicOptimization;
    this.adaptive = auto;
    this.quality = mode === 'auto' ? keepAdaptation ? this.quality : 'medium' : mode;
    const ceiling = scale * dpr;
    this.pixelRatio = mode === 'potato' || mode === 'exam' ? Math.min(ceiling, Math.sqrt(1280*720 / (width*height))) :
      mode==='balanced' ? Math.min(ceiling,Math.sqrt(1600*900/(width*height))) :
      auto && legacy ? Math.min(ceiling, Math.sqrt(PIXEL_BUDGET / (width * height))) : ceiling;
    this.ceiling=this.pixelRatio;
    if (keepAdaptation && this.reduced) this.pixelRatio=Math.min(this.pixelRatio,previousRatio);
    if (!keepAdaptation) this.reduced=false;
    this.floor = Math.min(this.pixelRatio, .45);
    this.clearSamples();
  }

  clearSamples() {
    this.elapsed = 0;
    this.slow = 0;
    this.samples=0;this.pressure=0;this.headroom=0;
  }

  sample(frameMs) {
    if (!this.adaptive) return false;
    if (!Number.isFinite(frameMs) || frameMs <= 0) return false;
    if(this.dynamicOptimization!==undefined)return this.sampleWorld(frameMs);
    // A single shader compile or window move must not trigger a downgrade.
    const weight = Math.min(frameMs, 100);
    this.elapsed += weight;
    if (frameMs > SLOW_FRAME_MS) this.slow += weight;
    if (this.elapsed < SAMPLE_WINDOW_MS) return false;
    const overloaded = this.slow > this.elapsed * .55;
    this.clearSamples();
    if (!overloaded) return false;

    if (this.pixelRatio > this.floor) {
      this.reduced=true;
      this.pixelRatio = Math.max(this.floor, Math.round(this.pixelRatio * .83 * 100) / 100);
      return true;
    }
    if (this.quality === 'low' || this.mode !== 'auto') return false;
    this.quality = 'low';
    return true;
  }

  sampleWorld(frameMs) {
    const budget=1000/this.targetFps;
    // Clip isolated tab/driver stalls; require several consistent windows.
    this.elapsed+=Math.min(frameMs,budget*3);
    this.samples++;
    if(this.elapsed<1000 || this.samples<12)return false;
    const mean=this.elapsed/this.samples;
    this.elapsed=0;this.samples=0;
    this.pressure=mean>budget*1.14 ? this.pressure+1 : 0;
    this.headroom=mean<budget*.85 ? this.headroom+1 : 0;
    if(this.pressure>=2){
      this.pressure=0;
      if(this.scaleStep<4){
        this.worldScale=1-.12*++this.scaleStep;
        return true;
      }
      if(this.allowResolution && this.pixelRatio>this.floor && this.gpuMs>budget*.9 &&
          performance.now()-this.gpuSampleAt<2000){
        this.pixelRatio=Math.max(this.floor,this.pixelRatio*.9);
        this.reduced=true;
        return true;
      }
    }else if(this.headroom>=4){
      this.headroom=0;
      if(this.reduced && this.allowResolution){
        this.pixelRatio=Math.min(this.ceiling,this.pixelRatio/.9);
        this.reduced=this.pixelRatio<this.ceiling;
        return true;
      }
      if(this.scaleStep>0){
        this.worldScale=1-.12*--this.scaleStep;
        return true;
      }
    }
    return false;
  }
}
