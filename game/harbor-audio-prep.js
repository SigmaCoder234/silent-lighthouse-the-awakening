// A local worker prepares frequently used PCM buffers away from the render thread.
// Browsers without module workers build the same samples lazily in SurvivalAudio.
import {synthesizeAmbience,synthesizeCue,heartCues} from './harbor-audio.js';

for(const name of ['surf','wind','rain','engine','generator']){
  const samples=synthesizeAmbience(name);
  self.postMessage({name,samples},[samples.buffer]);
}
for(const name of ['wood','iron','stone','gravel','grass','row','door','bell','creature','radio','diver','blind','rooted','below','belowEcho','belowFall',...heartCues]){
  const samples=synthesizeCue(name);
  self.postMessage({name,samples},[samples.buffer]);
}
self.postMessage(null);
