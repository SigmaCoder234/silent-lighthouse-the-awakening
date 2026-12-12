// A disposable profile. Use the actual game loop, input handlers and save slots.
// Long journeys are accelerated by stepping the original movement controllers.
const path=require('node:path');
const assert=require('node:assert/strict');
module.exports=async function play(page,json,dir){
  const events=[];
  function log(step,info){
    console.log(step,step==='built-in'?info.self:info);events.push({step,info});json('play',events);
  }
  const shot=async n=>page.screenshot({path:path.join(dir,n+'.jpg'),quality:90});
  const wait=async n=>page.evaluate(async n=>{while(n-->0)await new Promise(requestAnimationFrame);},n);
  const press=async (key,condition)=>{
    await page.keyboard.press(key);
    await page.waitForFunction(condition,null,{timeout:4000});
  };
  const start=async mode=>{
    await page.evaluate(()=>__game.ready);
    await page.locator('#btn-start').click();
    await page.waitForFunction(m=>__game.mode===m,mode);
    await wait(6);
  };
  const position=()=>page.evaluate(()=>{
    const g=__game,p=g.mode==='WALK'?g.world.keeper:g.expedition.player;
    return {mode:g.mode,x:p.x,y:p.y,z:p.z,day:g.campaign.day,cargo:g.expedition.cargo};
  });
  const reload=async label=>{
    const before=await position();
    const receipt=await page.evaluate(()=>__game.saveVoyage());
    assert.match(receipt,/сохранён/);
    await page.reload();await start(before.mode);
    const after=await position();log(label,{before,receipt,after});
    assert.deepEqual(after.cargo,before.cargo);
    assert.equal(after.day,before.day);
    assert(Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z)<.06);
  };
  try{
    await start('WALK');
    const before=await position();
    await page.keyboard.down('w');await wait(9);await page.keyboard.up('w');await wait(2);
    const after=await position();log('walk',{before,after});
    assert(Math.hypot(before.x-after.x,before.z-after.z)>.02);
    await shot('start');await reload('tower-save');
    const labels=[];
    page.on('console',m=>{if(/^(PASS|FAIL|Self tests)/.test(m.text()))labels.push(m.text());});
    const self=await page.evaluate(()=>window.runSelfTests());
    log('built-in',{self,labels});
    for(const [quality,shaders,auto=false] of [['balanced','auto'],['exam','auto'],['high','off'],['high','auto'],['balanced','auto',true],['high','auto']]){
      const info=await page.evaluate(async ([quality,shaders,auto])=>{
        const g=__game,r=g.renderer,start=performance.now();
        Object.assign(g.ui.settings,{quality,shaders,dynamicOptimization:auto,adaptiveResolution:auto,targetFps:'120'});
        g.settingsChanged();
        if(g.preparation)await g.preparation;
        const b=r.budget,prepared=performance.now(),programs=r.gl.info.programs.length;
        await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
        const firstFrame=performance.now()-prepared;
        for(let i=0;i<(auto?200:8);i++)await new Promise(requestAnimationFrame);
        return {quality,shaders,prepareMs:prepared-start,firstTwoFramesMs:firstFrame,programs,live:r.gl.info.programs.length,
          shading:r.shaderManager.options.shading,failed:g.graphicsFailed,adaptive:b.dynamicOptimization,scale:b.worldScale,
          pixelRatio:b.pixelRatio,tex:r.gl.info.memory.textures};
      },[quality,shaders,auto]);
      log('profile',info);assert(!info.failed);
      assert.equal(info.shading,shaders==='off'||quality==='exam'?'basic':quality==='balanced'?'diffuse':'standard');
      assert.equal(info.adaptive,auto);
    }
    await page.evaluate(async ()=>{
      const {TOWER,towerRouteBetween}=await import('/tower-layout.js');
      const g=__game,k=g.world.keeper;
      window.walkTo=({x,z})=>{
        for(let n=0;n<420;n++){
          const p=g.mode==='WALK'?k:g.expedition.player;
          if(Math.hypot(x-p.x,z-p.z)<.05)return;
          p.yaw=Math.atan2(p.x-x,p.z-z);
          if(g.mode==='WALK')k.walk(1/90,{forward:1});
          else g.expedition.step(1/90,{forward:1});
        }
        throw Error('walk stalled at '+JSON.stringify([g.mode,k.x,k.y,k.z,g.expedition.player,x,z]));
      };
      window.towerPath=towerRouteBetween(1,2).slice(1,-1);
      window.pierPath=TOWER.homeApproach.slice(1,-1).reverse();
    });
    for(const reverse of [false,true]){
      await page.evaluate(async reverse=>{
        const path=reverse?[...towerPath].reverse():towerPath;
        for(const target of path){walkTo(target);await new Promise(requestAnimationFrame);}
      },reverse);
      const pos=await position();log(reverse?'descend':'climb',pos);
      assert(Math.abs(pos.y-(reverse?6.55:9.95))<.08);
      if(!reverse)await shot('workshop');
    }
    await page.evaluate(()=>{walkTo({x:0,z:3.3});__game.world.keeper.yaw=Math.PI;});
    await page.keyboard.down('w');
    await page.waitForFunction(()=>__game.mode==='EXPEDITION',null,{timeout:3500});
    await page.keyboard.up('w');
    await page.evaluate(async ()=>{
      for(const target of pierPath){walkTo(target);await new Promise(requestAnimationFrame);}
      walkTo({x:.65,z:12.75});
    });
    log('pier',await position());await shot('pier');
    await press('e',()=>__game.expedition.afloat);
    await press('f',()=>!__game.expedition.boat.mooredAt);
    await page.keyboard.down('w');await wait(16);await page.keyboard.up('w');
    const voyage=await page.evaluate(async ()=>{
      const e=__game.expedition,b=e.boat,goal=e.islandById('pine').dock.boat;
      let maxTurn=0,peak=0,n=0;
      for(;n<7200&&e.nearMooring()?.id!=='pine:pier';n++){
        const dx=goal.x-b.x,dz=goal.z-b.z;
        const delta=Math.atan2(dx,dz)-b.heading;
        e.step(1/60,{forward:Math.min(1,Math.hypot(dx,dz)/7),right:-Math.atan2(Math.sin(delta),Math.cos(delta))*2.4});
        peak=Math.max(peak,b.speed);maxTurn=Math.max(maxTurn,Math.abs(b.turnRate));
        if(n%45===0)await new Promise(requestAnimationFrame);
      }
      return {x:b.x,z:b.z,steps:n,maxTurn,peak,dock:e.nearMooring()?.id};
    });
    log('voyage',voyage);assert.equal(voyage.dock,'pine:pier');
    await press('f',()=>__game.expedition.boat.mooredAt==='pine:pier');
    await press('e',()=>__game.expedition.player.zone==='pine');
    await wait(30);await shot('land');
    const approach=async (z,pitch)=>{
      const target=await page.evaluate(([z,pitch])=>{
        walkTo({x:1,z});const e=__game.expedition;
        e.player.yaw=Math.PI;e.player.pitch=pitch;return e.targeted()?.id;
      },[z,pitch]);
      log('aim',target);assert(target);
    };
    await approach(146.95,-.35);
    await press('e',()=>__game.expedition.opened.has('pine/fish/north'));
    await approach(149.55,-.29);
    await page.keyboard.down('e');
    await page.waitForFunction(()=>__game.expedition.opened.has('pine/fish/fixture-0'),null,{timeout:5000});
    await page.keyboard.up('e');await wait(15);await shot('store');
    await press('e',()=>__game.expedition.carried?.kind==='oil');
    await page.evaluate(()=>walkTo({x:1,z:142}));
    await page.evaluate(()=>walkTo({x:1,z:137.45}));
    await press('f',()=>__game.expedition.cargo.length===1);
    await reload('cargo-save');await shot('cargo');
    assert(self,'Built-in checks failed');
  }catch(error){
    await shot('failure');
    console.log('failure',await position());throw error;
  }
};
