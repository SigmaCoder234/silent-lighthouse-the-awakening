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
