const test = require('node:test');
const assert = require('node:assert/strict');
const {Campaign} = require('./campaign.js');
const {advanceAwakening, chapterFor, finishStory, dispatchesFor, claimCommission} = require('./awakening-story.js');
const {createHeart}=require('./awakening-boss.js');
const mainKey='silent-lighthouse-campaign-v3';
function memoryStorage(){
  const data=new Map();
  return {data,getItem:key=>data.get(key)??null,setItem:(key,raw)=>data.set(key,raw)};
}

test('nineteen shifts reach one dawn event, including interrupted reveals and old saves past day twenty', () => {
  const campaign = new Campaign();
  for (let day=1;day<20;day++) {
    assert.equal(campaign.day,day);
    assert.equal(advanceAwakening(campaign,1),null);
    assert.ok(campaign.settle({win:true,reason:'dawn',rescued:2,cargo:{}}, {oil:8}));
    assert.ok(campaign.depart());
  }
  assert.equal(advanceAwakening(campaign,0),'start');
  advanceAwakening(campaign,4);
  const restored = new Campaign(JSON.parse(JSON.stringify(campaign)));
  assert.ok(restored.story.rise>0 && restored.story.rise<1);
  assert.equal(advanceAwakening(restored,45),'risen');
  assert.equal(advanceAwakening(restored,45),null);
  assert.equal(advanceAwakening(new Campaign({day:31}),0),'start');
  assert.equal(chapterFor(9).id,'signal');
  assert.equal(dispatchesFor(19).length,19);
});

test('a genuine pre-Awakening v3 is archived byte-for-byte, even after postponing a departure',()=>{
  const disk=memoryStorage(),old=Campaign.load(disk);
  old.day=24;old.balance=39;delete old.story;
  assert.ok(old.save(disk));const bytes=disk.getItem(mainKey);
  let c=Campaign.load(disk);
  assert.equal(advanceAwakening(c,0),'start');advanceAwakening(c,21);
  assert.ok(c.settle({win:true,reason:'dawn',rescued:1,cargo:{}},{}));
  assert.ok(c.save(disk));assert.ok(c.depart());assert.ok(c.save(disk));
  c=Campaign.load(disk);assert.equal(c.day,25);assert.equal(c.balance,51);
  assert.equal(advanceAwakening(c,10),null);assert.equal(c.story.rise,1);
  const archived=[...disk.data].find(([key])=>key.startsWith(mainKey+'-before-awakening-'));
  assert.equal(archived[1],bytes);
});

test('browser-storage checkpoints preserve a live encounter, consumables, awards and a reusable departure',()=>{
  const disk=memoryStorage(),c=Campaign.load(disk);
  c.day=20;c.balance=65;c.outpost.cartridges=12;
  c.setWorldDelta({notes:['pine/letter','quarantine/slip'],visited:['home','pine','pine:pier','pine/hut/door','abyss:pier']});
  advanceAwakening(c,0);advanceAwakening(c,20);
  assert.ok(claimCommission(c,'signal',c.worldDelta).ok);
  assert.ok(c.anchorFinale());assert.ok(c.save(disk));
  const b=createHeart();Object.assign(b,{phase:2,age:30,phaseAge:5});b.sources[1]=0;
  c.story.run={status:'arena',boss:b};c.outpost.cartridges=3;c.balance=6;
  assert.ok(c.save(disk));
  const restored=Campaign.load(disk);
  assert.deepEqual(restored.story.run.boss,b);assert.equal(restored.outpost.cartridges,3);
  assert.equal(claimCommission(restored,'signal',restored.worldDelta).ok,false);
  for(let n=0;n<3;n++) {
    assert.ok(restored.retryFinale());assert.equal(restored.story.run,null);
    assert.equal(restored.outpost.cartridges,12);assert.equal(restored.balance,93);
    assert.equal(restored.story.stats.contracts,1);assert.ok(restored.save(disk));
  }
  restored.story.run={status:'returned',evacuation:{rescued:[],missing:[],saved:[]}};
  const end=finishStory(restored,restored.story.run.evacuation);
  assert.equal(end.islands,2);
  restored.story.freeplay=true;restored.story.run=null;assert.ok(restored.save(disk));
  const free=Campaign.load(disk);assert.deepEqual(free.story.ending,end);
  assert.equal(advanceAwakening(free,100),null);assert.equal(free.anchorFinale(),false);
  free.startNewCampaign();assert.ok(free.save(disk));const fresh=Campaign.load(disk);
  assert.equal(fresh.day,1);assert.equal(fresh.story.ending,null);assert.equal(fresh.story.anchor,null);
});

test('an incomplete boss cannot overwrite a valid save and corrupt main bytes keep a recoverable voyage',()=>{
  const disk=memoryStorage(),c=Campaign.load(disk);
  c.day=20;advanceAwakening(c,0);advanceAwakening(c,25);assert.ok(c.save(disk));
  const first=disk.getItem(mainKey);assert.ok(c.anchorFinale());
  c.story.run={status:'arena',boss:{phase:2}};assert.equal(c.save(disk),false);
  assert.equal(disk.getItem(mainKey),first);
  c.story.run={status:'voyage'};assert.ok(c.save(disk));
  const broken=disk.getItem(mainKey).slice(0,320);disk.setItem(mainKey,broken);
  const recovered=Campaign.load(disk);
  assert.equal(recovered.day,20);assert.equal(recovered.story.rise,1);
  assert.ok(recovered.save(disk));assert.equal(disk.getItem(mainKey),broken);
  assert.equal(Campaign.load(disk).day,20);
});

test('the pre-expedition checkpoint restores resources and crew repeatedly and preserves the storage session', () => {
  const c = new Campaign({day:21,balance:120});
  advanceAwakening(c,0);advanceAwakening(c,60);
  c.outpost.cartridges=10;
  assert.ok(c.anchorFinale());
  c.story.run={status:'arena'};c.outpost.cartridges=1;c.balance=0;
  assert.equal(c.anchorFinale(),false);
  assert.ok(c.retryFinale());
  assert.equal(c.outpost.cartridges,10);assert.equal(c.balance,120);
  assert.equal(c.story.run,null);assert.equal(c.story.rise,1);
  assert.equal(c.story.anchor.story.anchor, null);
});

test('commission pays only once and a recorded return produces stable endings', () => {
  const c=new Campaign({day:11});
  assert.equal(claimCommission(c,'signal',{}).ok,false);
  assert.ok(claimCommission(c,'signal',{notes:['a','b']}).ok);
  const balance=c.balance;
  assert.equal(claimCommission(c,'signal',{notes:['a','b']}).ok,false);
  assert.equal(c.balance,balance);
  assert.equal(finishStory(c,{rescued:['guard'],missing:[]}),null);
  for (const [rescued,missing,expected] of [
    [['guard','keeper'],[],'best'],[['guard'],[],'normal'],[['keeper'],['guard','porter'],'dark']
  ]) {
    const run=new Campaign({day:21});run.story.run={status:'returned'};
    run.outpost.workers={guard:{},keeper:{}};
    const result=finishStory(run,{rescued,missing},true);
    assert.equal(result.kind,expected);
    assert.deepEqual(finishStory(run,{rescued:[],missing:[]},true),result);
  }
});
