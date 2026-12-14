// Build the standalone Websim edition from the verified release allowlist.
// node tools/build-websim.cjs [outputs/websim/index.html]
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const {createHash} = require('node:crypto');
const {createGameServer} = require('./release-http.cjs');
const root = path.resolve(__dirname, '../game');
const out = path.resolve(process.argv[2] || 'outputs/websim/index.html');
const read = file => fs.readFileSync(path.join(root, file));
const sha = data => createHash('sha256').update(data).digest('hex');
createGameServer(root).close();

const {files,entry} = JSON.parse(read('runtime-release.json'));
const input = read(entry).toString();
const aliases = JSON.parse(input.match(/<script type="importmap">([^<]+)<\/script>/)[1]).imports;
const assets = {}, modules = [], styles = [];
const stack = new Set(), done = new Set();
function visit(name) {
  if (done.has(name)) return;
  if (!Object.hasOwn(files, name) || stack.has(name)) throw Error('Invalid import ' + name);
  stack.add(name);
  // Only dependencies imported as JS need to precede their consumers.
  // Workers and assets are resolved at runtime, once all URLs are registered.
  const source = read(name).toString()
    .replace(/\b(from\s*|import\s*\(\s*|import\s+)(['"])(three|\.{1,2}\/[\w./-]+\.js)\2/g,
      (_, prefix, quote, rel) => {
        const dep = aliases[rel] ? path.posix.normalize(aliases[rel]) :
          path.posix.join(path.posix.dirname(name), rel);
        visit(dep);
        return prefix + quote + '__SL_MODULE_' + dep + '__' + quote;
      })
    .replace(/new URL\(([^()\n]+?),\s*import\.meta\.url\)/g,
      (_, expression) => 'new URL(globalThis.lighthouseResource(' + expression + '))');
  if (source.includes('import.meta.url')) throw Error('Unresolved URL in ' + name);
  stack.delete(name);
  done.add(name);
  modules.push([name, source]);
}
for (const name of Object.keys(files)) {
  if (name.endsWith('.js')) visit(name);
  else if (name.startsWith('assets/')) assets[name] = read(name).toString('base64');
  else if (name !== entry && !name.endsWith('.css')) throw Error('Unhandled file ' + name);
}

async function startLighthouse() {
  const block = document.getElementById('lighthouse-release');
  const bytes = raw => Uint8Array.fromBase64 ? Uint8Array.fromBase64(raw) :
    Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  const compressed = bytes(block.textContent);
  block.remove();
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const release = await new Response(stream).json();
  const urls = new Map();
  function resource(name) {
    const url = urls.get(name.replace(/^\.\//, ''));
    if (!url) throw Error('Отсутствует файл ' + name);
    return url;
  }
  globalThis.lighthouseResource = resource;
  for (const [name, content] of Object.entries(release.assets)) {
    const type = name.endsWith('.webp') ? 'image/webp' : name.endsWith('.png') ?
      'image/png' : 'application/octet-stream';
    urls.set(name, URL.createObjectURL(new Blob([bytes(content)], {type})));
  }
  for (const [name, source] of release.modules) {
    const code = source.replace(/__SL_MODULE_([\w./-]+?)__/g, (_, dep) => resource(dep));
    urls.set(name, URL.createObjectURL(new Blob([code], {type:'text/javascript'})));
  }
  for (const css of release.styles) {
    const tag = document.createElement('style');
    tag.textContent = css.replace(/url\("(assets\/[^"]+)"\)/g, (_, name) => 'url("' + resource(name) + '")');
    document.head.append(tag);
  }
  document.getElementById('loading-cover').remove();
  await import(resource('game.js'));
}

const template = input
  .replace(/<link rel="preload"[^>]+>/g, '')
  .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, name) => {
    if (!Object.hasOwn(files, name)) throw Error('Unknown stylesheet ' + name);
    styles.push(read(name).toString());
    return '';
  })
  .replace(/<script type="importmap">[^<]+<\/script>/, '<style id="loading-cover">body{background:#07151e;color:#ffe5b8;font:18px Georgia,serif}body>*{display:none!important}body::before{content:"Тихий маяк · Подготовка мира…";position:fixed;inset:0;display:grid;place-items:center}</style>');
const data = zlib.gzipSync(Buffer.from(JSON.stringify({modules,assets,styles})), {level:9});
const html = template.replace('<script type="module" src="game.js"></script>', () => [
  '<!-- Three.js\n' + read('vendor/three-LICENSE.txt') + '\n-->',
  '<script type="application/octet-stream" id="lighthouse-release">',
  data.toString('base64').match(/.{1,256}/g).join('\n'),
  '</script>',
  '<script>',
  '(' + startLighthouse.toString() + ')().catch(error => {',
  '  console.error(error); document.getElementById("loading-cover")?.remove();',
  '  document.body.textContent = "Не удалось открыть «Тихий маяк». " + error.message;',
  '});',
  '</script>'
].join('\n'));
if (!html.includes('id="lighthouse-release"') || styles.length !== 2 ||
    /<(script|link)\b[^>]+(?:src|href)="(?!data:)/i.test(html)) throw Error('Unexpected game template');
fs.mkdirSync(path.dirname(out), {recursive:true});
fs.writeFileSync(out, html);
console.log({modules:modules.length, assets:Object.keys(assets).length, styles:styles.length,
  bytes:Buffer.byteLength(html), sha256:sha(html), out});
