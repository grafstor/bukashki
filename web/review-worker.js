'use strict';
// Runs only for an opened highlight or a requested missing frame. No drawing or writes.
importScripts('engine.js','kernel/shoals.js','review-data.js');
self.onmessage=async({data:{start,target,scan}})=>{
  let core;
  try{
    if(scan){
      const report=Review.encounters(Life,Life.World.restore(scan),target);
      postMessage({report});
      return;
    }
    const response=await fetch('frame-'+start.key+'.json');
    if(!response.ok)throw Error('Снимок недоступен');
    const w=Life.World.restore(await response.json());
    if(w.tick!==start.tick||!Shoals.supports(w))throw Error('Эта версия мира поддерживает только сохранённые снимки');
    const bytes=await (await fetch('kernel/shoals.wasm')).arrayBuffer();
    core=Shoals.create(Life,w,bytes);
    let time=0;
    while(w.tick<target.tick&&core.alive){
      core.run(Math.min(240,target.tick-w.tick));
      if(performance.now()-time>180){postMessage({tick:w.tick});time=performance.now();}
    }
    core.sync();
    if(!Review.matches(w,target))throw Error('Расчёт расходится с журналом. Откройте сохранённый снимок.');
    postMessage({world:w.snapshot()});
  }catch(e){postMessage({error:e.message});}
  finally{core?.close();}
};
