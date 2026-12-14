// Bake the browser's fallback recipes in the format read by surface-pack.js.
const fs = require('node:fs');
const path = require('node:path');
const {gzipSync, gunzipSync} = require('node:zlib');
const {surfaceIds, surfaceVariants, renderSurfaceTile} = require('../game/stylized-surfaces.js');
const {decodeSurfacePack} = require('../game/surface-pack.js');

const {createHash} = require('node:crypto');
const root = path.join(__dirname, '../game');
const resource = 'assets/surfaces/coast-tiles.bin.gz';
const target = path.join(root, resource);
const entries = {};
const chunks = [];
let offset = 0;
function append(bytes) {
  if (!bytes) return null;
  chunks.push(bytes);
  const start = offset;
  offset += bytes.length;
  return start;
}
for (const family of surfaceIds) {
  for (const variant of surfaceVariants) {
    const {size, roughness, metalness, strength, color, normal, finish} = renderSurfaceTile(family, variant);
    entries[family + '/' + variant] = {
      size, roughness, metalness, strength, color:append(color), normal:append(normal), finish:append(finish),
    };
  }
}
const header = Buffer.from(JSON.stringify(entries));
const prefix = Buffer.from('SLT2\0\0\0\0');
prefix.writeUInt32LE(header.length, 4);
const pack = Buffer.concat([prefix, header, ...chunks]);
const tiles = decodeSurfacePack(pack.buffer.slice(pack.byteOffset, pack.byteOffset + pack.length));
if (process.argv.includes('--write')) {
  fs.writeFileSync(target, gzipSync(pack, {level:9}));
  const manifest = path.join(root, 'runtime-release.json');
  const release = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  for (const name of [resource, 'stylized-surfaces.js']) {
    const bytes = fs.readFileSync(path.join(root, name));
    release.files[name] = {bytes:bytes.length, sha256:createHash('sha256').update(bytes).digest('hex')};
  }
  fs.writeFileSync(manifest, JSON.stringify(release, null, 2)+'\n');
} else if (!gunzipSync(fs.readFileSync(target)).equals(pack)) {
  throw Error('Surface pack is stale. Run node tools/build-surfaces.cjs --write');
}
console.log(tiles.size + ' tiles, ' + pack.length + ' bytes raw, ' + fs.statSync(target).size + ' bytes packed.');
