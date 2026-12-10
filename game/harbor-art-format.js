// Minimal, versioned geometry-only container. Angles, dimensions and positions use metres/radians.
export const HARBOR_KIT_MAGIC=0x32484c53;
export const HARBOR_KIT_VERSION=1;
export const align4=value=>(value+3)&~3;
export function decodeHarborKit(bytes) {
  const view=new DataView(bytes);
  if(bytes.byteLength<20 || view.getUint32(0,true)!==HARBOR_KIT_MAGIC ||
      view.getUint32(4,true)!==HARBOR_KIT_VERSION) throw new Error('Unsupported harbor kit');
  const jsonSize=view.getUint32(8,true),base=align4(16+jsonSize);
  if(jsonSize===0 || base+view.getUint32(12,true)!==bytes.byteLength)throw new Error('Incomplete harbor kit');
  const description=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,16,jsonSize)));
  const models=new Map();
  for(const entry of description.models){
    if(models.has(entry.id))throw new Error('Duplicate model '+entry.id);
    const n=entry.vertices, count=entry.triangles*3, o=entry.offsets;
    models.set(entry.id,{...entry,
      positions:new Float32Array(bytes,base+o[0],n*3),
      normals:new Int8Array(bytes,base+o[1],n*3),
      colors:new Uint8Array(bytes,base+o[2],n*3),
      uv:new Uint16Array(bytes,base+o[3],n*2),
      indices:new Uint16Array(bytes,base+o[4],count),
    });
  }
  return {models,placements:description.placements};
}
