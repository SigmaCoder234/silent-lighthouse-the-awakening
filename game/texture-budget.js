// Textures can share a Three.Source. Keep one original image per source so a
// graphics change can restore full resolution without fetching the asset again.
export class SurfaceTextureBudget {
  constructor() {
    this.sources = new WeakMap();
    this.applied = new WeakMap();
  }

  apply(texture, limit) {
    if (!texture?.source || texture.isRenderTargetTexture || texture.isVideoTexture ||
        texture.isCompressedTexture || texture.isDepthTexture || this.applied.get(texture) === limit) return;
    const source = texture.source;
    // Canvas maps include live charts and lamps. Preserve their authored pixel grid.
    let record = this.sources.get(source);
    const image = (record?.original ?? source).data;
    const raster = Boolean(record) || image?.data instanceof Uint8Array && image.data.length === image.width*image.height*4 ||
      typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement ||
      typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap;
    if (!raster || !image.width || !image.height) return;
    if (!record) {
      record = { original:source, limited:null, limit:Infinity };
      this.sources.set(source,record);
    }
    const ratio = Math.min(1,limit/Math.max(image.width,image.height));
    let target = record.original;
    if (ratio < 1) {
      if (record.limit !== limit) {
        record.limited=new source.constructor(resizeImage(image,Math.max(1,Math.round(image.width*ratio)),
          Math.max(1,Math.round(image.height*ratio))));
        record.limit=limit;
        this.sources.set(record.limited,record);
      }
      target=record.limited;
    } else {
      record.limit=Infinity;
      record.limited=null;
    }
    if (source !== target) {
      // WebGL2 texture storage has immutable dimensions. Release the old
      // reference before Three uploads the new source at its real dimensions.
      texture.dispose();
      texture.source=target;
      texture.needsUpdate=true;
    }
    this.applied.set(texture,limit);
  }
}

function resizeImage(image,width,height) {
  if (!image.data) {
    const canvas=document.createElement('canvas');
    canvas.width=width;
    canvas.height=height;
    const context=canvas.getContext('2d');
    context.imageSmoothingQuality='high';
    context.drawImage(image,0,0,width,height);
    return canvas;
  }
  const data=new Uint8Array(width*height*4);
  for (let y=0;y<height;y++) {
    const top=Math.floor(y*image.height/height), bottom=Math.floor((y+1)*image.height/height);
    for (let x=0;x<width;x++) {
      const left=Math.floor(x*image.width/width), right=Math.floor((x+1)*image.width/width);
      let r=0,g=0,b=0,a=0;
      for (let sy=top;sy<bottom;sy++) for (let sx=left;sx<right;sx++) {
        const i=(sy*image.width+sx)*4;
        r+=image.data[i];g+=image.data[i+1];b+=image.data[i+2];a+=image.data[i+3];
      }
      const pixels=(right-left)*(bottom-top), i=(y*width+x)*4;
      data[i]=Math.round(r/pixels);data[i+1]=Math.round(g/pixels);
      data[i+2]=Math.round(b/pixels);data[i+3]=Math.round(a/pixels);
    }
  }
  return {data,width,height};
}
