// Developer-only. Run from the checkout with Playwright available on NODE_PATH.
// node tools/graphics-tour.cjs before high probe
const {chromium}=require(require.resolve('playwright',{paths:[process.cwd(),
  require('node:path').join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node')]}));
const fs=require('node:fs'),path=require('node:path');
const [label='after',quality='high',task='all',filter='']=process.argv.slice(2);
let url=process.env.SL_URL;
const dir=path.resolve('docs/graphics',label,quality);
const write=(file,data)=>fs.writeFileSync(path.join(dir,file),data);
const json=(name,data)=>write(name+'.json',JSON.stringify(data,null,2)+'\n');
async function run(){
  if(!url){
    const server=require('./release-http.cjs').createGameServer(path.resolve(process.argv[6]||process.env.SL_GAME||'game'));
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    url='http://127.0.0.1:'+server.address().port+'/';
    server.unref();
  }
  const browser=await chromium.launch({channel:process.env.SL_BROWSER||'chrome',headless:true,
    args:['--enable-gpu','--ignore-gpu-blocklist','--disable-background-timer-throttling']});
  try {
    fs.mkdirSync(dir,{recursive:true});
    const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
    const errors=[];
    page.on('pageerror',err=>{errors.push(err.stack);console.error(err.stack);});
    page.on('console',m=>{if(['warning','error'].includes(m.type())){
      if(m.type()==='error')errors.push(m.text());console.log(m.text().slice(0,2000));
    }});
    await page.addInitScript(quality=>{
      localStorage.setItem('silent-lighthouse-settings-v1',JSON.stringify({quality:quality==='off'?'high':quality,
        shaders:quality==='off'?'off':'auto',renderScale:1,dynamicOptimization:false,adaptiveResolution:false,fps:'120'}));
      let seed=38121;
      Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    },quality);
    if(task==='play'&&process.env.SL_PREVIOUS){
      const old=require('./release-http.cjs').createGameServer(path.resolve(process.env.SL_PREVIOUS));
      await new Promise(resolve=>old.listen(0,'127.0.0.1',resolve));
      old.unref();
      // Same disposable browser, but different origin. Carry only the versioned
      // save entry to the new server. No user browser data is read or written.
      await page.goto('http://127.0.0.1:'+old.address().port+'/');
      const original=await page.evaluate(async ()=>{
        const g=__game;await g.ready;await g.requestVoyage();
        for(let i=0;i<8;i++)g.world.keeper.walk(1/90,{forward:1});
        const receipt=g.saveVoyage(),p=g.world.keeper;
        return {x:p.x,y:p.y,z:p.z,receipt,raw:localStorage.getItem('silent-lighthouse-campaign-v3')};
      });
      if(!original.raw)throw Error('Missing source save');
      await page.goto(url);
      await page.evaluate(raw=>localStorage.setItem('silent-lighthouse-campaign-v3',raw),original.raw);
      await page.reload();
      const restored=await page.evaluate(async ()=>{
        await __game.ready;
        const {x,y,z}=__game.world.keeper;
        return {x,y,z};
      });
      delete original.raw;
      json('migration',{original,restored});
      if(Math.hypot(restored.x-original.x,restored.y-original.y,restored.z-original.z)>.001)
        throw Error('Legacy position did not round-trip');
      old.close();
    }else await page.goto(url);
    const info=await page.evaluate(async interactive=>{
      const g=window.__game;
      if(!await g.ready)throw Error('Boot failed');
      if(!interactive)g.frame=()=>{};
      const r=g.renderer,e=g.expedition;
      if(!interactive)await g.requestVoyage();
      return {environment:g.performanceDebugger.environment,seed:e.seed,day:g.campaign.day,mode:g.mode,
        settings:g.ui.settings,effects:r.shaderManager.options,buffer:[r.gl.domElement.width,r.gl.domElement.height],
        camera:r.camera.fov,boat:e.boat,islands:e.islands.map(({id,x,z,w,d,docks})=>[id,x,z,w,d,docks[0]?.boat]),
        story:g.campaign.story,light:g.world.beam.baseRange()};
    },task==='play');
    info.browser=browser.version();info.cpu=require('node:os').cpus()[0].model;
    console.log(info.environment,info.mode,info.buffer);json('setup',info);
    if(task==='probe')await page.screenshot({path:path.join(dir,'boot.png')});
    if(!['probe','play'].includes(task)){
      await page.evaluate(require('./graphics-scenes.cjs'));
      if(task==='inspect'){
        const result=await page.evaluate(()=>window.checkStreaming());
        json('stream',result);console.log(result);
        // Same player camera, vary the sight line and receiver geometry.
        const views={
          wall:{scene:[.1,8.35,1.92,-.6,8.8,4,420,.58,.23],angle:1.75},
          shop:{scene:[-4.4,1.65,28,-4.4,6,16,420,.54,.07],angle:1.80},
          rock:{scene:[23,1.35,32,14,4,19,420,.71,.29],angle:.95},
          gunwale:{scene:[9,1.57,32,4,.9,28,420,.62,.34],angle:1.45,helm:{x:4,z:28,heading:.36,mooredAt:null}},
          sources:{scene:[94,4.35,109,91,3.3,117,143,.46,.12],boss:{phase:2,
            hazard:{remaining:1,delay:1.75,x:94,y:2.7,z:114,radius:2.65}}},
          open:{scene:[94,4.35,114,94,6.6,121,143,.46,.12],boss:{phase:3,phaseAge:1,sources:[0,0,0]}}
        };
        json('views',views);
        for(const [id,value] of Object.entries(views).reverse()){
          const data=await page.evaluate(v=>{
            for(let i=0;i<5;i++)tourFrame(v.boss?'heart':'night',i/5,false,.16,v);
            return __game.renderer.gl.domElement.toDataURL('image/jpeg',.965);
          },value);
          write(id+'.jpg',Buffer.from(data.split(',')[1],'base64'));
        }
      }
      if(['stills','all'].includes(task)){
        const route={};
        for(const name of await page.evaluate(()=>window.tourNames)){
          if(filter&&!filter.split(',').includes(name))continue;
          const {data,...meta}=await page.evaluate(n=>window.captureFrame(n),name);
          write(name+'.jpg',Buffer.from(data.split(',')[1],'base64'));route[name]=meta;
          console.log(name,meta.active,meta.programs);
        }
        json(filter?'subset':'route',route);
      }
      if(['bench','all'].includes(task)){
        for(const name of (filter||'night').split(',')){
          const {samples,...result}=await page.evaluate(n=>window.measureTour(n),name);
          json('perf-'+name,{...result,samples});console.log(result);
        }
      }
      if(task==='video'){
        const {spawn}=require('node:child_process'),{once}=require('node:events');
        const ffmpeg=process.env.FFMPEG||'ffmpeg';
        const clips={coast:['night','storm','stairs','middle'],creatures:['blind','rooted','diver','below','rise']};
        for(const [clip,names] of Object.entries(clips)){
          if(filter&&filter!==clip)continue;
          const child=spawn(ffmpeg,['-hide_banner','-loglevel','error','-y','-f','image2pipe','-r','15','-vcodec','mjpeg','-i','-',
            '-an','-vcodec','libx264','-preset','veryfast','-threads','3','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',path.join(dir,clip+'.mp4')],
            {stdio:['pipe','ignore','inherit'],windowsHide:true});
          const finished=once(child,'close');
          try{
            for(const name of names){
              await page.evaluate(n=>window.captureFrame(n).then(()=>true),name);
              for(let i=0;i<60;i++){
                const data=await page.evaluate(([n,i])=>{
                  window.tourFrame(n,i/59,true,1/15);
                  return __game.renderer.gl.domElement.toDataURL('image/jpeg',.93).split(',')[1];
                },[name,i]);
                if(!child.stdin.write(Buffer.from(data,'base64')))await once(child.stdin,'drain');
              }
              console.log('clip',name);
            }
          }finally{child.stdin.end();}
          if((await finished)[0]!==0)throw Error('ffmpeg failed');
        }
      }
    }
    if(task==='play')await require('./graphics-play.cjs')(page,json,dir);
    if(errors.length){json('errors',errors);throw Error('Browser errors: '+errors.length);}
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
