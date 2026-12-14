// The payload contains the exact RGBA8 output of the authored surface recipes.
// SLT2 adds an optional linear roughness (G) / metalness (B) map.
export function decodeSurfacePack(buffer) {
  const view=new DataView(buffer);
  const header=view.getUint32(4,true);
  if (view.getUint32(0,true)!==0x32544c53 || header<16 || header>65536 || header+8>buffer.byteLength)
    throw Error('Неверный заголовок береговых материалов');
  const definitions=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,8,header)));
  const start=header+8;
  const result=new Map();
  for (const [key,entry] of Object.entries(definitions)) {
    const {size,roughness,metalness,strength}=entry;
    if (!Number.isInteger(size) || size<=0 || size>1024 || ![roughness,metalness,strength].every(Number.isFinite))
      throw Error('Неверные параметры поверхности '+key);
    const length=size*size*4;
    const pixels=offset=>{
      if (!Number.isSafeInteger(offset) || offset<0 || start+offset+length>buffer.byteLength)
        throw Error('Неполная карта поверхности '+key);
      return new Uint8Array(buffer,start+offset,length);
    };
    result.set(key,{size,roughness,metalness,strength,color:pixels(entry.color),normal:entry.normal===null ? null : pixels(entry.normal),
      finish:entry.finish===null ? null : pixels(entry.finish)});
  }
  return result;
}

let tiles;
export async function preloadSurfaceTiles() {
  if (tiles) return;
  const response=await fetch(new URL('./assets/surfaces/coast-tiles.bin.gz',import.meta.url));
  if (!response.ok) throw Error('HTTP '+response.status);
  let buffer=await response.arrayBuffer();
  if (new Uint8Array(buffer,0,2)[0]===0x1f) {
    const expanded=new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    buffer=await new Response(expanded).arrayBuffer();
  }
  tiles=decodeSurfacePack(buffer);
}

export function packedTile(family,variant) { return tiles?.get(family+'/'+variant); }
