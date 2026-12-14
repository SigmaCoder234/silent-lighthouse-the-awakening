export const QUALITY_TIERS = ['low','medium','high','ultra','cinematic'];
export const GRAPHICS = ['auto','exam','potato','low','balanced','medium','high','ultra','cinematic','custom'];
export const SHADERS = ['auto','off',...QUALITY_TIERS,'custom'];
export const TONE_MAPPINGS = ['auto','aces','filmic','linear'];
const examSettings=new WeakMap();
export function effectiveGraphicsSettings(settings) {
  if(settings.quality!=='exam')return settings;
  let effective=examSettings.get(settings);
  if(!effective) {
    effective=Object.assign(Object.create(settings),{shaders:'off',detail:'low',drawDistance:'veryLow',distance:'160',
      surfaceModel:'basic',textureSize:'256',texture:'1',antialias:'0',shadowSize:'512',waterQuality:'low',
      smallRange:'0.6',lodRange:'0.6',reducedFlashes:true,bob:0});
    examSettings.set(settings,effective);
  }
  return effective;
}
export const EFFECTS = {
  lights:'Местное освещение', shadows:'Динамические тени', volume:'Объёмный свет',
  reflections:'Отражения окружения', normals:'Карты нормалей',
  richWater:'Детализированная вода', sky:'Атмосферное небо', clouds:'Облачность',
  weather:'Визуальные эффекты погоды', fog:'Слои морского тумана', particles:'Частицы ветра, дыма и дождя',
  post:'Постобработка', ao:'Контактное затенение (AO)', bloom:'Свечение (Bloom)',
  motionBlur:'Размытие при повороте камеры', depthOfField:'Глубина резкости',
};

export function shaderOptions(mode, quality, custom = {}, surfaceModel = 'auto', settings = {}) {
  const inherited = quality === 'potato' || quality === 'exam' ? 'off' : quality==='balanced' ? 'low' : QUALITY_TIERS.includes(quality) ? quality : 'medium';
  const explicit = mode === 'custom' ? settings.effectProfile : mode;
  const tier = explicit === 'off' || QUALITY_TIERS.includes(explicit) ? explicit : inherited;
  const off = tier === 'off', rich = !off && tier !== 'low', cinematic = tier === 'cinematic';
  // Old custom saves used the High pass budget, including effects enabled over Shader OFF.
  const profile = mode === 'custom' && (!settings.effectProfile || settings.effectProfile==='auto' || off) && !cinematic ? 'high' : tier;
  const opts = {
    tier:mode==='custom' ? 'custom' : tier, profile, cinematic,
    shading:off ? 'basic' : rich ? 'standard' : 'diffuse',
    sky:!off, clouds:!off, weather:!off, shadows:rich, ao:['high','ultra','cinematic'].includes(tier),
    bloom:rich, reflections:rich, normals:rich, richWater:rich, volume:rich, fog:rich, particles:!off,
    post:rich, lights:!off, motionBlur:false, depthOfField:false,
    toneMapping:TONE_MAPPINGS.includes(settings.toneMapping) && settings.toneMapping!=='auto' ?
      settings.toneMapping : cinematic ? 'filmic' : 'aces',
    waterQuality:QUALITY_TIERS.includes(settings.waterQuality) ? settings.waterQuality :
      QUALITY_TIERS.includes(quality) ? quality : quality==='custom' ? 'high' : quality==='potato' ? 'low' : 'medium',
  };
  if (mode === 'custom') {
    if (['basic','diffuse','standard'].includes(surfaceModel)) opts.shading=surfaceModel;
    for (const key of Object.keys(EFFECTS)) if (typeof custom[key] === 'boolean') opts[key] = custom[key];
  }
  if(quality==='balanced' && mode==='auto') opts.fog=opts.volume=true;
  if (!opts.richWater) opts.waterQuality='low';
  return opts;
}

export function displayOptions(settings, quality = settings.quality) {
  return shaderOptions(quality==='exam'?'off':settings.shaders ?? 'auto',quality,settings.effects,settings.surfaceModel,settings);
}

export function sampleBudget(requested, hardware, width, height) {
  const pixels = width * height;
  return Math.min(hardware, requested, pixels > 2560*1440 ? 2 : pixels > 1920*1080 ? 4 : 8);
}
