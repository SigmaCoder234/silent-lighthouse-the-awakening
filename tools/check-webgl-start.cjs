// Run against the same single HTML file Websim downloads. No external calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require(require.resolve('playwright', {paths:[process.cwd(),
  path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node')]}));

async function test() {
  const html = fs.readFileSync(process.argv[2] || 'websim/index.html');
  const server = http.createServer((req,res)=>{
    if(req.url!=='/') return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(html);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  server.unref();
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({channel:process.env.SL_BROWSER || 'chrome',headless:true});
  try {
    for(const mode of ['blocked','transient','normal']) {
      const page = await browser.newPage({viewport:{width:1280,height:720}});
      const errors = [];
      page.on('pageerror', e=>errors.push(e.message));
      page.on('console', m=>{if(m.type()==='error')errors.push(m.text());});
      await page.addInitScript(mode=>{
        window.issue = mode;
        window.attempts = [];
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type,opts){
          if (type.includes('webgl')) {
            attempts.push([type,opts?.powerPreference]);
            if (window.issue==='blocked' ||
                (window.issue==='transient' && opts?.powerPreference==='high-performance')) return null;
          }
          return original.call(this,type,opts);
        };
      },mode);
      await page.goto(url);
      const status = text=>page.waitForFunction(text=>document.getElementById('boot-status')?.textContent===text,
        text,{timeout:90000});
      if(mode==='blocked') {
        await status('WebGL недоступен');
        assert.equal(await page.locator('#canvas-host canvas').count(),0);
        assert.equal(await page.locator('#btn-start').textContent(),'Проверить снова');
        assert.match(await page.locator('#gpu-acceleration-warning').innerText(),/WebGL 2/);
        await page.locator('#btn-start').click();
        await status('WebGL недоступен');
        assert.equal(await page.evaluate(()=>attempts.length),8);
        await page.evaluate(()=>window.issue='normal');
        await page.locator('#btn-start').click();
      }
      await status('Маяк готов');
      const attempts = await page.evaluate(()=>window.attempts);
      assert.equal(attempts[0][1],'high-performance');
      if(mode==='transient')assert.deepEqual(attempts[1],['webgl2','default']);
      if(mode==='normal')assert(!attempts.some(([,pref])=>pref==='default'));
      assert.equal(await page.locator('#canvas-host canvas').count(),1);
      assert.equal(await page.locator('#btn-start').textContent(),'Начать утро');
      assert(await page.locator('#campaign-checkpoint').isVisible());
      await page.locator('#btn-start').click();
      await page.waitForFunction(()=>__game.mode==='WALK');
      assert.deepEqual(errors,[]);
      console.log(mode, 'WALK', attempts.length, 'context requests, 1 canvas, no errors');
      await page.close();
    }
  } finally { await browser.close(); server.close(); }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
