'use strict';
// The simulator opens directly from disk. Replays also use the original
// short URLs relative to each world, including inside the review worker.
const worldAssets=new Map();
for(const name of ['web/style.css','web/view.js','web/app.js','web/logo.svg','kernel/engine.js',
  'kernel/ocean.wasm','kernel/parallel.wasm','kernel/bridge.js','kernel/shoals.js','kernel/shoals.wasm']){
  worldAssets.set(name,name);
  if(name.startsWith('web/')||name==='kernel/engine.js')worldAssets.set(name.split('/')[1],name);
}
module.exports={worldAssets};
