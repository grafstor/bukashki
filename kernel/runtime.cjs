'use strict';
// Probe in a child before assigning a long job. Some signed application
// runtimes disallow local add-ons, and not every Node exports V8's maths.
const {spawnSync}=require('node:child_process');
const {join,resolve}=require('node:path');
const fs=require('node:fs');
const detected=new Map();
function nativeRuntime(shoals=false){
  if(detected.has(shoals))return detected.get(shoals);
  const addon=join(__dirname,shoals?'shoals.node':'ocean.node');
  if(!fs.existsSync(addon))return null;
  const standalone=join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node');
  const candidates=[process.env.BUKASHKI_NODE,process.execPath];
  if(process.execPath.includes('/ChatGPT.app/'))candidates.push(standalone);
  for(const exe of new Set(candidates.filter(Boolean))){
    if(!fs.existsSync(exe))continue;
    const test=spawnSync(resolve(exe),['-e',`
      const L=require('../engine.js'),{createNative}=require('./bridge.js');
      (async()=>{
        const a=new L.World('Проверка',{ocean:true,climate:${!!shoals}},${shoals&&process.platform==='darwin'?288:32});
        const b=L.World.restore(structuredClone(a.snapshot()));
        const kernel=${!!shoals}?require('./shoals.js').create(L,b,null,true,4):await createNative(L,b);
        try{
          a.run(25);kernel.run(25);kernel.sync();
          if(JSON.stringify(a.snapshot())!==JSON.stringify(b.snapshot()))process.exitCode=1;
        }finally{kernel.close()}
      })().catch(()=>process.exitCode=1);
    `],{cwd:__dirname,stdio:'ignore',timeout:8000});
    if(test.status===0){detected.set(shoals,fs.realpathSync(exe));return detected.get(shoals);}
  }
  detected.set(shoals,null);return null;
}
module.exports={nativeRuntime};
