const test = require('node:test');
const assert = require('node:assert/strict');
const { Survival, WEAPONS } = require('./survival.js');
const { TOWER, homeLandHeight } = require('./tower-layout.js');
const { Expedition } = require('./expedition.js');

function encounter(zone) {
  const world = new Expedition(42);
  world.awakeningCampaign = { day: 1, story: { awakened: false, rise: 0 } };
  const survival = new Survival(TOWER);
  survival.connectIslands(world);
  const ai = survival.islandThreats, mob = ai.actor(zone);
  return { world, survival, ai, mob };
}
function tick(s, p, seconds) {
  for (let i=0; i<Math.ceil(seconds*60); i++) s.step(1/60,p);
}

test('Слепой помнит источник шума и не приобретает цель от одного взгляда', () => {
  const { survival:s, ai, mob:m } = encounter('quarantine');
  assert.equal(m.archetype,'blind');
  const p={...m.route[0],x:m.x+.65,zone:m.zone};
  tick(s,p,.45);
  assert.equal(m.lastSight,-Infinity);
  assert.equal(m.target,null);
  const decoy=m.route[1];
  ai.hear('drop',decoy,1.3,s.time);
  assert.equal(m.target.x,decoy.x);
  tick(s,p,.75);
  assert.equal(m.target.z,decoy.z);
  assert.equal(m.lastSight,-Infinity);
});

test('Корневой без движения ждёт, предупреждает, затем пробуждается', () => {
  const { survival:s, mob:m }=encounter('pine');
  assert.equal(m.archetype,'rooted');
  const p={...m.route[0],x:m.x+15};
  const original=[m.x,m.z];
  tick(s,p,2);
  assert.equal(m.stage,'dormant');
  assert.deepEqual([m.x,m.z],original);
  Object.assign(p,m.route[0]);
  tick(s,p,.15);
  assert.equal(m.stage,'awakening');
  assert.equal(s.health,100);
  assert.ok(s.events.some(e=>e.kind==='rooted'));
  tick(s,p,2.4);
  assert.notEqual(m.stage,'dormant');
});

test('Водолаз проходит сухим маршрутом на маяк и выдерживает оглушение', () => {
  const { survival:s, ai,mob:m }=encounter('breakwater');
  assert.equal(m.archetype,'diver');
  ai.hit(m,2,2,s);
  assert.ok(m.until-s.time<2);
  const p={x:0,y:5,z:5,zone:'home',indoor:true,floor:1};
  s.noise('barrel',p,1,true,true);
  assert.ok(s.enemies.every(x=>x.archetype==='diver' && x.stage!=='emerge' && Number.isFinite(homeLandHeight(x.x,x.z))));
});

test('Обa редких прохода Бездны оставляют здоровье, движение и корпус под управлением игрока', () => {
  const {survival:s,world:w}=encounter('pine');
  Object.assign(w.boat,{x:34,z:64,mooredAt:null,speed:1,hull:72});
  w.afloat=true;
  const p={x:34,z:64,y:.2,yaw:0,zone:'sea',afloat:true};
  for (const kind of ['distant','underwater']) {
    assert.ok(s.forceBelow(kind,p));
    tick(s,p,2);
    assert.equal(s.belowEvent.pass.kind,kind);
    if(kind==='underwater') assert.ok(s.belowShadow.strength>0);
    assert.equal(s.enemies.length,0);
    assert.equal(s.health,100);
    assert.equal(w.boat.hull,72);
    assert.equal(w.boat.speed,1);
    tick(s,p,28);
    assert.equal(s.belowEvent.pass,null);
  }
});

test('центр подводного прохода пересекает курс идущей лодки в момент максимальной видимости',()=>{
  const {world:w,survival:s}=encounter('pine');
  const {belowPose}=require('./awakening-creature-events.js');
  const p={x:22,z:63,y:.2,yaw:Math.PI,afloat:true};
  Object.assign(w.boat,p,{speed:3.5,heading:0,mooredAt:null});
  assert.ok(s.forceBelow('underwater',p));
  const middle=belowPose(s.belowEvent,s.time+10.5),early=belowPose(s.belowEvent,s.time+6);
  const boatAtPeak=p.z+w.boat.speed*10.5;
  assert.ok(middle.z>boatAtPeak && middle.z-boatAtPeak<7);
  assert.ok(Math.abs(middle.x-p.x)<3);
  assert.ok(Math.hypot(middle.x-early.x,middle.z-early.z)>12);
  Object.assign(w.boat,p,{speed:1.75,heading:0,mooredAt:null});
  w.afloat=true;w.setOarDrive(1,1);s.forceBelow('underwater',p);
  const crossing=belowPose(s.belowEvent,s.time+9.8);
  for(let n=0;n<588;n++)w.stepBoat(1/60,1,0,1);
  assert.ok(crossing.z>w.boat.z && crossing.z-w.boat.z<12);
  assert.ok(Math.abs(crossing.x-w.boat.x)<8);
});

test('проезд останавливается у острова, держит кульминацию и сразу отдаёт управление при вводе',()=>{
  const {watchCamera}=require('./awakening-watch.js');
  const g={campaign:{story:{awakened:true,rise:0}},expedition:{player:{yaw:.7,pitch:.03}},clock:3,
    mode:'EXPEDITION',watchingRise:true,watchYaw:.7,input:{held:new Set(),lookX:0,lookY:0}};
  const open=watchCamera(g);
  g.campaign.story.rise=.88;
  const end=watchCamera(g);
  assert.ok(end.y>open.y+5 && end.x>open.x+10);
  g.campaign.story.rise=1;
  assert.equal(watchCamera(g).x,end.x);
  g.clock+=3.1;assert.equal(watchCamera(g).x,end.x);
  g.clock+=.2;assert.equal(watchCamera(g),null);
  g.campaign.story.rise=.4;g.watchingRise=true;g.input.lookX=1;
  assert.equal(watchCamera(g),null);
  g.input.lookX=0;g.watchingRise=true;g.expedition.player.pitch+=.01;
  assert.equal(watchCamera(g),null);
  g.watchingRise=true;g.expedition.player.pitch=.03;g.ui={settings:{bob:0}};
  assert.equal(watchCamera(g).x,end.x);
});

test('удачный контакт с финальной целью расходует боеприпас один раз', () => {
  const s=new Survival(),point={x:0,y:0,z:0,zone:'abyss',yaw:0};
  let contacts=0;
  const combat={allowed:true,strikeFinale(p,weapon){assert.equal(p,point);assert.equal(weapon,WEAPONS.signal);contacts++;return true;}};
  s.startAttack('signal');
  s.step(.05,point,{combat});
  assert.equal(contacts,0);
  s.step(.13,point,{combat});
  s.step(.1,point,{combat});
  assert.equal(contacts,1);
  assert.equal(s.rounds,2);
  assert.ok(s.hitUntil>s.time);
});

test('кампания считает добивание каждого вида и выстрел ровно один раз',()=>{
  const {world,survival:s,mob}=encounter('breakwater');
  const stats=world.awakeningCampaign.story.stats={kills:0,gearUsed:0};
  s.damageTarget(mob,200,0);s.damageTarget(mob,200,0);
  const raider={health:12,stage:'chase'};
  s.damageTarget(raider,30,0);s.damageTarget(raider,30,0);
  assert.equal(stats.kills,2);
  const p={x:0,y:0,z:0,zone:'abyss',yaw:0};
  s.startAttack('signal');s.step(.3,p,{combat:{allowed:true}});s.step(.4,p,{combat:{allowed:true}});
  assert.equal(stats.gearUsed,1);
});

test('звуковая приманка вызывает удар вслепую по пустому месту',()=>{
  const {survival:s,mob:m,ai}=encounter('quarantine');
  const bait={...m.route[0]},player={...bait,x:bait.x+9};
  s.noise('drop',bait,1.1,false);
  assert.ok(s.lastNoise.radius>8 && s.lastNoise.expiresAt>s.time);
  tick(s,player,1.1);
  assert.equal(m.stage,'windup');
  assert.equal(m.target.x,bait.x);
  tick(s,player,1.1);
  assert.equal(s.health,100);
  assert.equal(ai.activeActor,m);
});

test('после потери цели и отхода Корневой вновь маскируется',()=>{
  const {survival:s,world:w,mob:m}=encounter('pine'),p={...m.route[0]};
  tick(s,p,1.7);
  assert.notEqual(m.stage,'dormant');
  Object.assign(p,w.islandById('pine').dock.foot,{zone:'pine'});
  tick(s,p,5);
  assert.equal(m.stage,'dormant');
});

function session(){
    const {survival,world:expedition}=encounter('pine');
    return {survival,expedition,mode:'EXPEDITION',expeditionStarted:true,auxStores:{},
      world:{finished:false,keeper:{x:0,y:0,z:0},beam:{mode:'wide',castRays(){}},lighthouse:{rng:{state:1}},
        rng:{state:1},time:0,director:{cargo:{}},ships:{ships:[]},creatures:{tentacle:{},lights:[]},stats:{},fog:{update(){}}}};
}
test('редкое природное событие переживает контрольную точку и завершается при Пробуждении',()=>{
  const {makeCheckpoint,resumeCheckpoint}=require('./run-checkpoint.js');
  const g=session(),s=g.survival,e=g.expedition;
  const p={x:-59,y:.2,z:58,afloat:true,yaw:0,zone:'sea'};
  Object.assign(e.boat,{x:p.x,z:p.z,mooredAt:null});
  e.afloat=true;
  s.time=s.belowEvent.nextAt+.5;
  tick(s,p,.1);
  assert.ok(s.belowEvent.pass);
  const data=makeCheckpoint(g,1), restored=session();
  assert.ok(resumeCheckpoint(data,restored,{},1));
  assert.deepEqual(restored.survival.belowEvent,s.belowEvent);
  restored.expedition.awakeningCampaign.story.awakened=true;
  tick(restored.survival,p,.1);
  assert.equal(restored.survival.belowEvent.pass,null);
  const old=structuredClone(data);
  delete old.survival.belowEvent;
  delete old.survival.islandActors[0].archetype;
  old.survival.islandActors[0].stage='patrol';
  const legacy=session();
  assert.ok(resumeCheckpoint(old,legacy,{},1));
  assert.equal(legacy.survival.islandThreats.actor('pine').profile.title,'Береговик');
});

test('four preparation watches bring a timed cross sea, distant lights and one radio warning per front',()=>{
  const {holdStoryWeather}=require('./awakening-watch.js');
  for(const day of [15,16,17,18,19,20]){
    const g=session(),e=g.expedition,heard=[];
    g.campaign={day,story:{awakened:false},outpost:{workers:{}}};
    g.ui={caption:text=>heard.push(text)};g.survivalPlayer=()=>e.player;
    e.morning=true;e.elapsed=70;
    const active=holdStoryWeather(g);
    if(day<16||day>19){assert.equal(active,false);assert.equal(e.signalFront||0,0);continue;}
    assert.ok(active);assert.ok(e.signalFront>0);assert.ok(e.weather.rain>.7);assert.equal(heard.length,1);
    assert.equal(holdStoryWeather(g),true);assert.equal(heard.length,1);
    e.elapsed=160;assert.equal(holdStoryWeather(g),false);assert.equal(e.signalFront,0);
    e.elapsed=70;e.morning=false;assert.equal(holdStoryWeather(g),false);assert.equal(e.signalFront,0);
  }
});

test('штиль двадцатого дня переживает перезагрузку, заканчивается, затем возвращается у домашнего пирса',()=>{
  const {holdStoryWeather}=require('./awakening-watch.js');
  const {makeCheckpoint,resumeCheckpoint}=require('./run-checkpoint.js');
  const g=session(),e=g.expedition;
  const c=g.campaign={day:20,story:{awakened:true,rise:.58}};
  e.morning=true;e.elapsed=12;
  const storm={windX:-.46,windZ:.36,rain:.92,strength:.86};
  e.setWeather(storm);g.weatherBand=0;
  assert.ok(holdStoryWeather(g));assert.equal(e.weather.rain,0);
  const snapshot=makeCheckpoint(g,20),loaded=session();loaded.campaign=structuredClone(c);
  assert.ok(resumeCheckpoint(snapshot,loaded,{},20));
  const atSea=loaded.expedition.weather;
  assert.ok(holdStoryWeather(loaded));assert.equal(loaded.expedition.weather,atSea);
  loaded.campaign.story.rise=1;loaded.expedition.elapsed=33;
  assert.equal(holdStoryWeather(loaded),false);
  loaded.campaign.day=21;loaded.expedition.afloat=true;loaded.expedition.boat.mooredAt=null;
  loaded.expedition.setWeather(storm);
  const course=loaded.expedition.boat.heading,weather=loaded.expedition.weather;
  assert.equal(holdStoryWeather(loaded),false);
  assert.equal(loaded.expedition.weather,weather);assert.equal(loaded.expedition.boat.heading,course);
  loaded.campaign.story.ending={kind:'normal'};loaded.expedition.boat.mooredAt='home';loaded.expedition.elapsed=0;
  assert.ok(holdStoryWeather(loaded));assert.equal(loaded.expedition.weather.strength,.07);
  assert.equal(loaded.expedition.weather.rain,0);
});

test('всплеск дальней Бездны звучит один раз, включая продолжение сохранённого прыжка',()=>{
  const {stepBelow}=require('./awakening-creature-events.js');
  const {makeCheckpoint,resumeCheckpoint}=require('./run-checkpoint.js');
  const g=session(),s=g.survival,p={x:45,y:.2,z:62,zone:'sea',afloat:true,yaw:0};
  assert.ok(s.forceBelow('distant',p));
  const pass=s.belowEvent.pass;
  pass.variant=2;s.time=pass.started+pass.duration*.62;
  stepBelow(s,p);stepBelow(s,p);
  assert.equal(s.events.filter(ev=>ev.kind==='belowFall').length,1);
  assert.equal(s.enemies.length,0);assert.equal(s.health,100);
  const saved=makeCheckpoint(g,1),loaded=session();
  assert.ok(resumeCheckpoint(saved,loaded,{},1));
  stepBelow(loaded.survival,p);
  assert.equal(loaded.survival.events.filter(ev=>ev.kind==='belowFall').length,0);
});
