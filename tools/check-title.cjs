// Run with the same Playwright installation as graphics-tour.cjs, in a fresh profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require(require.resolve('playwright', {paths:[process.cwd(),
  path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node')]}));
const {createGameServer} = require('./release-http.cjs');

async function run() {
  const out = process.argv[2] || 'outputs/menu';
  const base = process.argv[3];
  fs.mkdirSync(out, {recursive:true});
  const browser = await chromium.launch({channel:process.env.SL_BROWSER || 'chrome', headless:true, args:['--enable-gpu']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}, deviceScaleFactor:1, reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
    async function menu(dir) {
      const server = createGameServer(path.resolve(dir));
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      server.unref();
      await page.goto('http://127.0.0.1:' + server.address().port + '/');
      await page.waitForFunction(() => document.getElementById('boot-status').textContent === 'Маяк готов',
        null, {timeout:90000});
      assert.deepEqual(errors, []);
      return server;
    }
    const capture = name => page.screenshot({path:path.join(out,name+'.jpg'), quality:94});
    if (base) {
      const old = await menu(base);
      await capture('before');
      old.close();
    }
    const current = await menu(process.env.SL_GAME || 'game');
    const check = () => page.evaluate(() => {
      const screen = document.querySelector('#screen-menu');
      const nodes = ['h1','.campaign-subtitle','#campaign-checkpoint','#btn-start','.title-links','.boot-readiness'];
      const boxes = nodes.map(sel => screen.querySelector(sel).getBoundingClientRect());
      return {
        outside: nodes.filter((sel,i) => boxes[i].left < -1 || boxes[i].right > innerWidth+1 ||
          boxes[i].top < -1 || boxes[i].bottom > innerHeight+1 || !boxes[i].width),
        overlap: nodes.filter((sel,i) => i>0 && boxes[i-1].bottom > boxes[i].top+1),
        overflow: [screen.scrollWidth-screen.clientWidth,screen.scrollHeight-screen.clientHeight]
      };
    });
    const dimensions = [[1440,900],[1280,720],[1920,1080],[1366,768],[1024,768],[2560,1080],[844,390],[390,844],[360,640],[768,1024],[320,568],[800,600],[568,320],[600,600],[600,581],[960,600],[1536,864],[1650,1016]];
    for (const [width,height] of dimensions) {
      await page.setViewportSize({width,height});
      const result = await check();
      console.log(width,height,result);
      await capture(width === 1440 ? 'after' : 'menu-'+width+'x'+height);
      if (result.outside.length || result.overlap.length || result.overflow.some(n => n>1))
        errors.push({width,height,result});
    }
    await page.setViewportSize({width:1280,height:720});
    const beacon = () => page.locator('.title-scene').evaluate(el => getComputedStyle(el, '::before').animationName);
    assert.equal(await beacon(), 'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.equal(await beacon(), 'title-beacon');
    assert.equal(await page.locator('.boot-readiness.is-ready').count(), 1);
    await page.locator('#btn-rules').click();
    await page.locator('#btn-rules-back').click();
    await page.locator('#btn-settings').click();
    await page.locator('#btn-close-settings').click();
    await page.locator('#btn-start').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => __game.mode==='WALK');
    console.log('Help, settings, Enter, WALK OK');
    const receipt = await page.evaluate(() => __game.saveVoyage());
    assert.match(receipt, /сохранён/);
    await page.reload();
    await page.locator('#btn-start').filter({hasText:'Продолжить сохранённый рейс'}).waitFor();
    await page.waitForFunction(() => document.getElementById('boot-status').textContent === 'Маяк готов');
    await capture('resume');
    await page.setViewportSize({width:360,height:640});
    assert.deepEqual(await check(), {outside:[],overlap:[],overflow:[0,0]});
    await capture('resume-mobile');
    await page.locator('#btn-start').click();
    await page.waitForFunction(() => __game.mode==='WALK');
    console.log('Save and resume OK');
    current.close();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
