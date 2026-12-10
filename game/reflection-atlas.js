// Preconvolved from the original day and night environments by Three's PMREM
// generator. Row order is the GPU readback order, so neither axis is flipped.
export async function reflectionAtlas(three, name) {
  const url = new URL('./assets/environment/coast-' + name + '.pmrem',import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Reflection atlas HTTP ' + response.status);
  const buffer = await response.arrayBuffer();
  const header = new DataView(buffer);
  const w = header.getUint32(0,true), h = header.getUint32(4,true);
  if (w !== 336 || h !== 128 || buffer.byteLength !== 8 + w*h*8) throw new Error('Invalid reflection atlas');
  const texture = new three.DataTexture(new Uint16Array(buffer,8),w,h,three.RGBAFormat,three.HalfFloatType);
  texture.mapping = three.CubeUVReflectionMapping;
  texture.colorSpace = three.LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = three.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export class CoastalReflections {
  constructor(load) { this.load=load; this.ready=null; }

  prepare(enabled) {
    if (!enabled) return null;
    if (!this.ready) this.ready=Promise.resolve().then(this.load).catch(error=>{
      this.ready=null;
      throw error;
    });
    return this.ready;
  }
}
