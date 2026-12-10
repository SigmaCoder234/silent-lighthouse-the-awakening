// Local, original Web Audio score. Every one-shot is mixed into one short mono
// sample, so footsteps and complex actions consume the same number of voices.
const SAMPLE_RATE=16000;
const TAU=Math.PI*2;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export const MAX_FOLEY_VOICES=14;

const captions={
  barrel:'Глухой удар бочки',hurt:'Ольм ранен',bell:'Колокол маяка',signal:'Сигнальный выстрел',
  carbine:'Выстрел карабина',reload:'Перезарядка карабина',creature:'Рык поблизости',
  engineStart:'Двигатель завёлся',engineStop:'Двигатель остановился',engineDry:'Двигатель заглох',
  lowFuel:'Предупреждение о малом остатке топлива',
  hullImpact:'Удар по корпусу',door:'Скрип двери',latch:'Стук засова',hatch:'Звякнула металлическая дверь',
  switch:'Щёлкнул рубильник',dynamo:'Динамо набирает обороты',radio:'Позывной по радио',static:'Помехи в приёмнике',
  mailSignal:'Береговой дозор передаёт координаты буя',mailAboard:'Почтовый тубус поднят на борт',mailPaid:'Порт выплатил почтовый сбор',
  heartWake:'Под сводом стукнули две створки',heartDraw:'Зона удара загорается. Слышен двойной вдох',
  heartPulse:'Импульс прошёл по камню',heartFeed:'Зазвучали три питающие опоры',
  heartOpen:'Панцирь раскрылся, слышен звон ядра',heartSplit:'Ядро раскололось, пульс затих',
};
export const soundCaption=kind=>captions[kind]??null;

export function interactionSound(action,record={}){
  if(action==='blocked'||!action)return null;
  if(action==='static')return 'static';
  if(action==='tune'||action==='signal')return 'radio';
  if(record.station==='dynamo'&&action==='operate')return 'dynamo';
  if(record.station?.endsWith('radio')&&['operate','open','unlock'].includes(action))return 'radio';
  if(action==='operate')return 'switch';
  if(['open','close','unlock'].includes(action)){
    if(record.handle)return record.lock==='metal'?'hatch':action==='unlock'?'latch':'door';
    return 'container';
  }
  if(action==='collect'||action==='key')return 'pickup';
  if(action==='mailLift'||action==='mailRelease')return 'row';
  if(action==='read')return 'paper';
  return 'container';
}

// Each layer gives its oscillator or noise source, duration and frequency sweep.
// The low-pass component of noise is computed per layer at build time.
const tone=(a,b,d,g=.5,t=0,shape='sine')=>({a,b,d,g,t,shape});
const noise=(a,b,d,g=.5,t=0,shape='noise')=>({a,b,d,g,t,shape});
const tick=(hz,d=.047,g=.48,t=0)=>tone(hz,hz*.57,d,g,t,'triangle');
const thud=(hz,d=.13,g=.68,t=0)=>tone(hz,hz*.44,d,g,t);
const hiss=(hz,d=.15,g=.48,t=0)=>noise(hz,hz*.45,d,g,t,'high');

const cues={
  wood:[thud(152,.15,.72),tick(482,.06,.36,.017),noise(1550,270,.116,.26)],
  stone:[thud(223,.094,.6),hiss(1320,.06,.54),tick(782,.031,.26,.007)],
  iron:[tick(928,.10,.39),tone(363,331,.211,.49,.005),hiss(1770,.049,.46)],
  gravel:[thud(156,.095,.35),noise(3600,1100,.159,.74),hiss(2340,.07,.37,.075)],
  grass:[noise(2100,450,.205,.74),thud(126,.094,.32),hiss(1580,.083,.32,.066)],
  row:[noise(670,1440,.22,.71),noise(1700,330,.245,.56,.11),tick(326,.055,.17)],
  drop:[thud(203,.16),tick(376,.057,.36,.063)],
  barrel:[thud(116,.46,.88),tone(207,122,.24,.25,.006),tick(156,.087,.33,.15)],
  board:[thud(193,.19),tick(472,.055,.59),noise(2230,510,.11,.44,.03)],
  swing:[noise(620,2480,.136,.8),hiss(1700,.073,.40,.101)],
  signal:[noise(4600,1340,.055,.94),thud(222,.31,.89),noise(1400,270,.31,.42,.074)],
  carbine:[hiss(1720,.036,.99),noise(5500,700,.097,.96),thud(198,.206,.93),noise(1240,250,.273,.32,.083)],
  reload:[tick(1260,.058,.69),noise(1910,510,.099,.60,.09),tick(774,.088,.7,.21)],
  impact:[thud(144,.14,.67),noise(2420,530,.115,.59)],
  hurt:[tone(261,111,.23,.49,0,'triangle'),thud(148,.22,.46),noise(800,280,.14,.39)],
  creature:[tone(85,55,.51,.73,0,'rough'),noise(550,250,.49,.58),tone(131,76,.38,.27,.11,'rough')],
  blind:[tick(1370,.043,.52),tick(1060,.031,.45,.125),noise(1700,420,.28,.45,.23),tone(247,141,.30,.24,.31,'rough')],
  rooted:[noise(1800,410,.13,.67),tone(166,109,.24,.36,.065,'rough'),tick(662,.095,.48,.21),
    noise(1050,275,.37,.45,.35),thud(84,.23,.29,.49)],
  diver:[thud(82,.39,.79),tick(442,.18,.44,.037),noise(770,310,.60,.48,.19),
    tone(117,84,.58,.34,.23,'rough'),thud(68,.27,.35,.82)],
  below:[tone(49,32,2.4,.60,0,'rough'),tone(99,66,2.0,.38,.08),noise(245,110,1.1,.29,.37),
    tone(70,47,1.7,.26,.68),tone(139,91,1.8,.13,.84)],
  belowEcho:[tone(52,36,1.64,.52,0,'rough'),tone(112,76,1.47,.31,.05),
    tone(41,32,1.85,.61,1.37),tone(88,63,1.36,.34,1.48),noise(227,103,.74,.15,1.70)],
  belowFall:[thud(60,.85,.77),noise(1080,180,1.1,.69,.045),noise(2700,340,.71,.40,.19),
    tone(114,52,.73,.32,.13),noise(740,258,1.26,.33,.62)],
  creak:[tone(203,277,.32,.43,0,'rough'),tone(308,196,.24,.33,.16,'rough')],
  door:[tone(221,147,.31,.40,0,'rough'),noise(980,540,.18,.38,.025),thud(160,.11,.57,.265)],
  latch:[noise(2650,760,.14,.62),tick(1080,.074,.61,.094),thud(320,.105,.32,.14)],
  hatch:[tick(1030,.15,.56),noise(1920,670,.23,.58,.02),thud(182,.22,.68,.19)],
  container:[thud(243,.145,.56),noise(1260,550,.137,.55,.055),tick(540,.07,.36,.12)],
  bell:[tone(391,390,1.30,.65),tone(1048,1038,.64,.27),tone(645,644,.96,.29,.012)],
  engineStart:[tone(41,76,.51,.65,0,'rough'),noise(750,430,.41,.42),tick(374,.064,.30)],
  engineStop:[tone(73,27,.56,.65,0,'rough'),thud(131,.13,.47,.39)],
  engineDry:[tone(69,35,.157,.61,0,'rough'),tone(59,25,.142,.54,.22,'rough'),thud(102,.17,.37,.41)],
  lowFuel:[tone(672,672,.10,.41),tone(508,508,.17,.37,.15)],
  hullImpact:[thud(94,.42,.84),noise(1030,270,.24,.60),tone(178,119,.21,.33,.10,'rough')],
  switch:[tick(1160,.045,.67),thud(470,.097,.59,.032)],
  dynamo:[tick(690,.07,.46),tone(45,133,.78,.70,.031,'rough'),noise(760,1460,.58,.24,.10)],
  radio:[hiss(1040,.12,.43),tone(875,884,.10,.42,.073),tone(1134,1136,.15,.43,.211),hiss(1150,.112,.36,.34)],
  static:[noise(1890,1300,.31,.77),hiss(1270,.138,.42,.13),tick(688,.04,.3,.28)],
  pickup:[noise(1310,380,.13,.51),thud(254,.084,.43,.04)],
  paper:[hiss(900,.135,.62),noise(2550,870,.112,.44,.093)],
  coins:[tick(1850,.12,.44),tone(2410,2340,.14,.28,.05),tick(1640,.14,.43,.109)],
  stamp:[thud(185,.108,.73),noise(1760,670,.061,.46),hiss(750,.09,.26,.09)],
  ratchet:[tick(974,.042,.56),tick(786,.047,.39,.066),noise(1450,560,.12,.41)],
  wipe:[noise(1620,650,.225,.66),hiss(1100,.087,.24,.126)],
  wick:[noise(1870,700,.148,.49),tick(594,.07,.28,.11)],
  tension:[tone(58,52,1.70,.52),tone(87,78,1.44,.22,.08)],
  heartWake:[thud(152,.27,.68),tone(283,202,.29,.45,.06,'rough'),thud(103,.48,.78,.28),noise(1240,260,.44,.28,.37)],
  heartDraw:[tone(248,383,.32,.50,0,'triangle'),thud(139,.19,.53,.04),tone(319,546,.42,.49,.33,'triangle'),
    noise(420,1220,.35,.30,.39)],
  heartPulse:[thud(181,.26,.88),noise(2150,380,.21,.56,.035),tone(126,65,.41,.42,.09,'rough')],
  heartFeed:[tone(297,320,.31,.52),tone(383,407,.34,.47,.16),tone(483,514,.54,.42,.33),hiss(1570,.21,.20,.43)],
  heartOpen:[tone(629,764,.47,.47),noise(1880,770,.30,.40,.03),tone(884,900,.65,.31,.13),thud(119,.20,.38,.07)],
  heartSplit:[noise(3220,1190,.15,.68),tone(457,211,.31,.52,.06,'rough'),tick(1020,.14,.42,.18),tick(729,.19,.37,.31),
    thud(135,.68,.67,.40),noise(525,155,.78,.29,.49)],
};
export const heartCues=['heartWake','heartDraw','heartPulse','heartFeed','heartOpen','heartSplit'];
const critical=new Set(['barrel','creature','blind','rooted','diver','bell','hurt','board','signal','carbine','impact','hullImpact','engineDry','lowFuel',...heartCues]);
// Broadcasts and receipts have no acoustic loudness in the AI simulation.
const broadcastSounds={mailSignal:'radio',mailAboard:'pickup',mailPaid:'coins'};
const payActions=new Set(['buy','sell','pay','claim','hire']);
const layers=['surf','wind','rain','engine','generator'];

function randomStream(seed){
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2147483648-1;};
}

export function synthesizeCue(name){
  const score=cues[name];
  if(!score)return null;
  const length=Math.ceil((Math.max(...score.map(layer=>layer.t+layer.d))+.008)*SAMPLE_RATE);
  const data=new Float32Array(length),random=randomStream(84391+name.length*373);
  for(const {a,b,d,g,t,shape} of score){
    const count=Math.floor(d*SAMPLE_RATE),offset=Math.floor(t*SAMPLE_RATE);
    const transient=shape==='noise'||shape==='high' ? .007 : .0035;
    const attack=Math.max(2,Math.floor(SAMPLE_RATE*transient));
    let phase=0,low=0;
    for(let i=0;i<count;i++){
      const progress=i/count,hz=a+(b-a)*progress;
      const envelope=Math.min(1,i/attack)*Math.exp(-3.45*progress)*Math.min(1,(count-i)/48);
      let sample;
      if(shape==='noise'||shape==='high'){
        const white=random(),alpha=clamp(TAU*hz/SAMPLE_RATE,.007,.93);
        low+=(white-low)*alpha;
        sample=shape==='high'?(white-low)*1.3:low*1.35;
      }else{
        phase+=hz/SAMPLE_RATE;
        const oscillator=Math.sin(TAU*phase);
        sample=shape==='triangle' ? 1-4*Math.abs(phase-Math.floor(phase+.5)) :
          shape==='rough' ? oscillator*(.55+.45*Math.sin(phase*TAU*.39))+.13*Math.sin(2.98*phase*TAU) : oscillator;
      }
      data[offset+i]+=envelope*sample*g;
    }
  }
  let peak=0;
  for(const value of data)peak=Math.max(peak,Math.abs(value));
  const gain=.84/Math.max(1,peak);
  for(let i=0;i<data.length;i++)data[i]*=gain;
  return data;
}

export function synthesizeAmbience(name){
  const duration=name==='engine'||name==='generator'?1.5:5.0;
  const data=new Float32Array(duration*SAMPLE_RATE);
  const random=randomStream({wind:1491,surf:8165,rain:3291,engine:1325,generator:9843}[name]);
  let slow=0,fast=0,drop=0;
  for(let i=0;i<data.length;i++){
    const phase=i/data.length*TAU,t=i/SAMPLE_RATE,white=random();
    slow+=(white-slow)*.022;fast+=(white-fast)*.26;drop=white>.994?.3+.65*Math.abs(fast):drop*.951;
    if(name==='wind')data[i]=slow*2.9*(.75+.21*Math.sin(phase*2)+.04*Math.sin(phase*5));
    else if(name==='surf')data[i]=(fast*.57+slow*.65)*(.13+.81*(.5+.5*Math.cos(phase))**2.0);
    else if(name==='rain')data[i]=(white-fast)*.11+drop*(.52*white+.28*Math.sin(t*TAU*1380));
    else if(name==='generator')data[i]=.34*Math.sin(phase*75)+.10*Math.sin(phase*150)+.09*Math.sin(phase*225)+slow*.31;
    else data[i]=(.32*Math.sin(phase*54)+.13*Math.sin(phase*108)+fast*.16)*(.77+.23*Math.cos(phase*27));
  }
  // Smooth the loop seam without an audible silence or a runtime crossfade hierarchy.
  const cross=Math.min(512,Math.floor(data.length/16));
  for(let i=0;i<cross;i++){
    const f=i/cross,head=data[i],tail=data[data.length-cross+i];
    data[i]=head*f+tail*(1-f);
  }
  return data.subarray(0,data.length-cross);
}

const ambienceNames=new Set(layers);
const relativeLevel={bell:.45,carbine:.61,signal:.58,creature:.44,barrel:.53,hullImpact:.46,
  heartWake:.52,heartDraw:.50,heartPulse:.58,heartFeed:.49,heartOpen:.48,heartSplit:.57,
  wood:.28,stone:.28,iron:.24,gravel:.27,grass:.21,radio:.36,static:.31,row:.31,tension:.15};

export class SurvivalAudio {
  constructor(){
    this.context=null;this.buffers=new Map();this.loops=new Map();this.voices=new Set();
    this.steps=0;this.nextRepair=0;this.nextMusic=0;this.lastActive=false;this.lastConfirmation=-Infinity;
    this.wickOpen=false;this.worker=null;
  }

  unlock(){
    const Context=globalThis.AudioContext??globalThis.webkitAudioContext;
    if(!Context)return;
    try{
      if(!this.context||this.context.state==='closed')this.initialize(new Context());
      if(this.context.state==='suspended'||this.context.state==='interrupted')this.context.resume()?.catch?.(()=>{});
    }catch{this.dispose();}
  }

  initialize(context){
    if(this.context)this.dispose();
    this.context=context;this.main=context.createGain();this.main.gain.value=.8;
    this.main.connect(context.destination);
    if(typeof Worker==='function'){
      try{
        const worker=new Worker(new URL('./harbor-audio-prep.js',import.meta.url),{type:'module'});
        this.worker=worker;
        const finish=()=>{worker.terminate();if(this.worker===worker)this.worker=null;};
        worker.onmessage=({data})=>{
          if(!data||this.context!==context){finish();return;}
          if(!this.buffers.has(data.name))this.storeSamples(data.name,data.samples);
        };
        worker.onerror=finish;
      }catch{this.worker=null;}
    }
  }

  storeSamples(name,samples){
    const result=this.context.createBuffer(1,samples.length,SAMPLE_RATE);
    result.getChannelData(0).set(samples);this.buffers.set(name,result);
    return result;
  }

  buffer(name){
    if(this.buffers.has(name))return this.buffers.get(name);
    if(this.worker&&ambienceNames.has(name))return null;
    const samples=ambienceNames.has(name)?synthesizeAmbience(name):synthesizeCue(name);
    if(!samples)return null;
    return this.storeSamples(name,samples);
  }

  release(voice,stop=false){
    if(voice.released)return;
    voice.released=true;voice.source.onended=null;
    if(stop){try{voice.source.stop();}catch{}}
    for(const node of voice.nodes)node.disconnect();
    this.voices.delete(voice);
  }

  oneShot(name,level,pan=0,rate=1,channel='world',priority=false){
    if(!(level>.001)||this.context?.state!=='running')return false;
    if(this.voices.size>=MAX_FOLEY_VOICES){
      if(!priority)return false;
      const quiet=[...this.voices].find(voice=>!voice.priority);
      if(!quiet)return false;
      this.release(quiet,true);
    }
    const buffer=this.buffer(name);
    if(!buffer)return false;
    const ctx=this.context,source=ctx.createBufferSource(),gain=ctx.createGain(),stereo=ctx.createStereoPanner?.();
    source.buffer=buffer;source.playbackRate.value=rate;gain.gain.value=clamp(level,0,1.25)*(relativeLevel[name]??.36);
    source.connect(gain);
    if(stereo){stereo.pan.value=clamp(pan,-1,1);gain.connect(stereo);stereo.connect(this.main);}
    else gain.connect(this.main);
    const voice={source,nodes:stereo?[source,gain,stereo]:[source,gain],channel,priority,released:false};
    this.voices.add(voice);source.onended=()=>this.release(voice);source.start();
    return true;
  }

  loop(name,level,cutoff,rate=1){
    const ctx=this.context;
    let loop=this.loops.get(name);
    if(level<.001){
      if(loop){this.release(loop,true);this.loops.delete(name);}
      return;
    }
    if(!loop){
      const buffer=this.buffer(name);
      if(!buffer)return;
      const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
      source.loop=true;source.buffer=buffer;filter.type='lowpass';filter.Q.value=.4;
      gain.gain.value=0;source.connect(filter);filter.connect(gain);gain.connect(this.main);
      loop={source,filter,gain,nodes:[source,filter,gain],released:false};
      this.loops.set(name,loop);source.start();
    }
    // Discrete targets avoid queueing a new Web Audio automation event every frame.
    const volume=Math.round(level*200)/200,pitch=Math.round(rate*32)/32;
    if(loop.volume!==volume){loop.volume=volume;loop.gain.gain.setTargetAtTime(volume,ctx.currentTime,.14);}
    if(loop.cutoff!==cutoff){loop.cutoff=cutoff;loop.filter.frequency.setTargetAtTime(cutoff,ctx.currentTime,.21);}
    if(loop.rate!==pitch){loop.rate=pitch;loop.source.playbackRate.setTargetAtTime(pitch,ctx.currentTime,.18);}
  }

  stopWorld(){
    for(const loop of this.loops.values())this.release(loop,true);
    this.loops.clear();
    for(const voice of this.voices)if(voice.channel==='world')this.release(voice,true);
    this.nextRepair=0;this.nextMusic=0;this.lastActive=false;this.wickOpen=false;
  }

  confirm(action,settings={}){
    this.unlock();
    const ctx=this.context;
    if(ctx?.state!=='running'||ctx.currentTime-this.lastConfirmation<.12)return false;
    this.lastConfirmation=ctx.currentTime;
    const cue=payActions.has(action)?'coins':['upgrade','craft','issue'].includes(action)?'pickup':'stamp';
    return this.oneShot(cue,settings.ambient??.8,0,1,'interface',true);
  }

  play(events=[],{settings={},active=true,point,weather,boat,generatorOn=false,repair}={}){
    const ctx=this.context;
    if(!ctx)return;
    if(!active||ctx.state!=='running'){if(this.lastActive)this.stopWorld();return;}
    this.lastActive=true;
    const indoors=Boolean(point?.indoor||point?.room),afloat=Boolean(point?.afloat);
    const wind=clamp(weather?.strength??0,0,1);
    const rain=clamp(weather?.rain??0,0,1);
    const ambience=clamp(settings.ambient??.8,0,1);
    const exposure=indoors ? (point?.floor===4 ? .42 : .19) : 1;
    this.loop('wind',ambience*(.10+wind*.29)*exposure,indoors?580:2900);
    this.loop('surf',ambience*(afloat?.50:.25)*exposure*(.67+wind),indoors?420:afloat?4100:2200);
    this.loop('rain',ambience*rain*(indoors?.16:.53),indoors?1150:5900);
    this.loop('engine',afloat&&boat?.engineOn ? ambience*.34 : 0,1070,.84+Math.min(7,Math.abs(boat?.speed??0))*.12);
    this.loop('generator',generatorOn ? ambience*.23 : 0,860);
    if(indoors&&repair&&ctx.currentTime>=this.nextRepair){
      const cue={wind:'ratchet',clean:'wipe',wick:'wick'}[repair];
      if(cue && (repair!=='wick'||!this.wickOpen)){this.oneShot(cue,ambience*.79);this.nextRepair=ctx.currentTime+(repair==='wind'?.42:.81);}
    }
    this.wickOpen=indoors&&repair==='wick';
    // Keep at most seven cues per frame. A crowded formation's footsteps
    // cannot push a telegraph out before the voice-priority check gets it.
    let audible=events;
    if(events.length>7){
      const warnings=events.filter(event=>critical.has(event.kind)).slice(-7);
      audible=warnings.length===7?warnings:events.filter(event=>!critical.has(event.kind)).slice(warnings.length-7).concat(warnings);
    }
    for(const event of audible){
      const source=event.point??{},kind=event.kind,step=kind==='step'||kind==='run';
      const broadcast=broadcastSounds[kind];
      const sound=step?(cues[source.surface]?source.surface:'wood'):(broadcast??kind);
      if(!cues[sound])continue;
      const dx=(source.x??point?.x??0)-(point?.x??0),dz=(source.z??point?.z??0)-(point?.z??0);
      const dy=(source.y??point?.y??0)-(point?.y??0);
      const distance=Math.hypot(dx,dz,dy*1.6),yaw=point?.yaw??0;
      const pan=(Math.cos(yaw)*dx-Math.sin(yaw)*dz)/Math.max(2,distance);
      const muffled=Boolean(source.indoor||source.room)!==indoors && distance>2 ? .49 : 1;
      const priority=critical.has(kind),volume=priority?(settings.warning??1):ambience;
      const loudness=broadcast ? .83 : clamp((event.level??.7)+.2,0,1);
      let rate=1,side=broadcast ? 0 : pan;
      const falloff=kind==='belowFall'?.041:.11;
      let level=broadcast ? volume*loudness : volume*muffled*loudness/(1+distance*falloff);
      if(step){
        this.steps++;
        const leg=this.steps%2===0 ? 1 : -1;
        side+=leg*.08;rate=.94+leg*.046+(kind==='run' ? .095 : 0);
        level*=kind==='run' ? 1.22 : .90;
      }
      this.oneShot(sound,level,side,rate,'world',priority);
      if(kind==='creature'&&(settings.music??0)>0&&ctx.currentTime>=this.nextMusic){
        this.oneShot('tension',settings.music,0,1);this.nextMusic=ctx.currentTime+18;
      }
    }
  }

  dispose(){
    if(!this.context)return;
    if(this.worker){this.worker.terminate();this.worker=null;}
    this.stopWorld();
    for(const voice of this.voices)this.release(voice,true);
    this.main?.disconnect();this.buffers.clear();
    const old=this.context;this.context=null;this.main=null;
    this.lastConfirmation=-Infinity;this.steps=0;
    if(old.state!=='closed')old.close?.()?.catch?.(()=>{});
  }
}
