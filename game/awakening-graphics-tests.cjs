const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeSettings}=require('./game-ui.js');
const {displayOptions}=require('./graphics-options.js');
const {RenderBudget}=require('./render-budget.js');
test('Exam and Balanced clamp a Retina drawing buffer and retain their distinct shading',()=>{
  for(const [quality,pixels,shading] of [['exam',1280*720,'basic'],['balanced',1600*900,'diffuse']]){
    const settings=normalizeSettings({quality,reducedFlashes:true});
    assert.equal(settings.quality,quality);
    assert.equal(settings.reducedFlashes,true);
    const budget=new RenderBudget();
    budget.configure(quality,1,2,2560,1440,'off');
    assert.ok(2560*1440*budget.pixelRatio**2<=pixels+1);
    assert.equal(displayOptions(settings).shading,shading);
    assert.equal(displayOptions({...settings,shaders:'off'}).post,false);
  }
});

test('Packed relief maps match the fallback recipes on both finishes',()=>{
  const {readFileSync}=require('node:fs');
  const {join}=require('node:path');
  const {gunzipSync}=require('node:zlib');
  const {decodeSurfacePack}=require('./surface-pack.js');
  const {renderSurfaceTile,surfaceVariants}=require('./stylized-surfaces.js');
  const bytes=gunzipSync(readFileSync(join(__dirname,'assets/surfaces/coast-tiles.bin.gz')));
  const pack=decodeSurfacePack(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  for (const id of ['oak','plaster','flags','iron','bronze']) {
    for (const variant of surfaceVariants) {
      const tile=pack.get(id+'/'+variant);
      const expected=renderSurfaceTile(id,variant);
      assert.ok(tile.strength>0 && tile.strength===expected.strength);
      assert.equal(tile.normal.length,4*tile.size**2);
      assert.ok(Buffer.from(tile.normal).equals(expected.normal));
      assert.ok(Buffer.from(tile.color).equals(expected.color));
    }
  }
});

test('Weather maps retain droplet and cloud detail without a directional bias in distant water',()=>{
  const THREE=require('./vendor/three-0.160.0.js');
  const {createWeatherMaps}=require('./procedural-textures.js');
  const {water,density}=createWeatherMaps(THREE);
  for(const texture of [water,density]){
    assert.equal(texture.wrapS,THREE.RepeatWrapping);
    assert.equal(texture.wrapT,THREE.RepeatWrapping);
    assert.ok(texture.generateMipmaps);
    const {data,width,height}=texture.image;
    const alpha=new Set();
    let x=0,y=0;
    for(let i=0;i<data.length;i+=4){
      alpha.add(data[i+3]);
      x+=data[i]; y+=data[i+1];
    }
    assert.ok(alpha.size>100);
    if(texture===water)for(const total of [x,y])assert.ok(Math.abs(total/(width*height)-127.5)<2);
  }
});
