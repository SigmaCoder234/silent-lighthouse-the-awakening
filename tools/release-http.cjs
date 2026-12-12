const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {createHash} = require('node:crypto');
function publicHtmlInputs(source) {
  const resources=[],maps=[];
  const tags=/<(script|img|link|source|video|audio|track|input)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  for(let tag; (tag=tags.exec(source)); ){
    const name=tag[1].toLowerCase(),attrs=Object.create(null);
    for(const attr of tag[2].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)){
      const key=attr[1].toLowerCase();
      if(!(key in attrs))attrs[key]=attr[2]??attr[3]??attr[4]??'';
    }
    if(name==='script'){
      const end=/<\/script\s*>/gi;
      end.lastIndex=tags.lastIndex;
      const close=end.exec(source);
      if(!close)throw Error('Unclosed production script');
      if(attrs.type?.toLowerCase()==='importmap')maps.push(source.slice(tags.lastIndex,close.index));
      tags.lastIndex=end.lastIndex;
    }
    for(const key of ['src','href','poster']){
      const value=attrs[key];
      if(!value)continue;
      if(name==='link' && attrs.rel?.toLowerCase().split(/\s+/).includes('icon') && value.startsWith('data:image/svg+xml,'))continue;
      resources.push(value);
    }
    for(const value of [attrs.srcset,attrs.imagesrcset]){
      if(!value)continue;
      for(const entry of value.split(',')){
        const candidate=entry.trim().match(/^(\S+)(?:\s+(?:\d+w|(?:\d*\.?\d+)x))?$/i);
        if(!candidate)throw Error('Unsupported responsive image candidate: '+entry);
        resources.push(candidate[1]);
      }
    }
  }
  return {resources,maps};
}
const mime = {
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
  '.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg',
  '.glb':'model/gltf-binary','.wasm':'application/wasm','.ktx2':'image/ktx2',
};

function createGameServer(root) {
  const release = JSON.parse(fs.readFileSync(path.join(root,'runtime-release.json'),'utf8'));
  if(release.version!==1 || release.entry!=='index.html' || !release.files?.['index.html'])
    throw Error('Invalid runtime-release.json');
  // The game is small enough to keep one immutable copy of its verified distribution.
  // This also makes a benchmark independent of source edits after server startup.
  const files=new Map();
  for(const [name,stamp] of Object.entries(release.files)){
    if(!/^[a-zA-Z0-9._/-]+$/.test(name) || name.startsWith('/') || path.posix.normalize(name)!==name ||
       name.split('/').some(part=>part.startsWith('.') || part==='development')) throw Error('Invalid release path '+name);
    const bytes=fs.readFileSync(path.join(root,...name.split('/')));
    if(bytes.length!==stamp.bytes || createHash('sha256').update(bytes).digest('hex')!==stamp.sha256)
      throw Error('Release content changed: '+name+'. In a trusted source checkout run node tools/verify-release.cjs --write '+name);
    files.set('/'+name,bytes);
  }
  const html=files.get('/'+release.entry).toString('utf8');
  const hashes=publicHtmlInputs(html).maps.map(body=>"'sha256-"+createHash('sha256').update(body.replace(/\r\n?/g,'\n')).digest('base64')+"'");
  const policy=["default-src 'self'","connect-src 'self'","script-src 'self' "+hashes.join(' '),
    "img-src 'self' data: blob:","style-src 'self' 'unsafe-inline'","worker-src 'self'","object-src 'none'","base-uri 'none'"].join('; ');
  return http.createServer((req,res)=>{
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
    let name;
    try { name=decodeURIComponent(new URL(req.url,'http://localhost').pathname); }
    catch { res.writeHead(400).end();return; }
    if(name==='/')name='/'+release.entry;
    const body=files.get(name);
    if(!body){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':mime[path.extname(name)]||'application/octet-stream',
      'Content-Length':body.length,'Cache-Control':'no-cache','Content-Security-Policy':policy});
    res.end(req.method==='HEAD'?undefined:body);
  });
}
module.exports={ createGameServer,publicHtmlInputs };
