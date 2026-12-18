#!/usr/bin/env node
'use strict';
// Compare fresh worlds at one common age. Run one world at a time, keeping
// that comparison separate from each population's subsequent history.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {fork}=require('node:child_process'),assert=require('node:assert/strict');
const L=require('../kernel/engine.js');
const seeds=['Прилив','Отмель','Риф','Лагуна','Залив','Устье','Дельта','Течение','Архипелаг','Атолл'];
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const engine=require.resolve('../kernel/engine.js');
// A paused panel series must finish on the exact same engine, including
// worlds still in its queue. A new series always uses the current engine.
const fixed=path.join(__dirname,'../kernel/engine-v6-fixed.js');
const cycleEngine=path.join(__dirname,'../kernel/v6-cycle/engine.js');
const powerEngine=path.join(__dirname,'../kernel/engine-v6-power.js');
function compatible(version){
  return version===hash(engine)||version===hash(fixed)||version===hash(cycleEngine)||version===hash(powerEngine);
}
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const idOf=i=>String(i+1).padStart(2,'0');
function plan({count=10,until=100000,scale=2,food=L.RESOURCE_DEFAULTS.food,key='',single='',highPower=false}={},panel=false){
  if(typeof highPower!=='boolean')throw Error('Неизвестный режим управления');
  if(!Number.isInteger(count)||count<1||count>1000)throw Error('Укажите от 1 до 1 000 миров');
  if(!Number.isInteger(until)||until<1||until>1000000)throw Error('Укажите от 1 до 1 000 000 эпох');
  if(!L.OCEAN_SCALES.includes(scale))throw Error('Неизвестный размер мира');
  if(!Number.isInteger(food)||food<0||food>200)throw Error('Укажите ресурсы от 0 до 200%');
  if(typeof key!=='string'||!/^[\p{L}\p{N} _-]{0,20}$/u.test(key))throw Error('Для ключа используйте до 20 букв, цифр, пробелов, дефисов или подчёркиваний');
  if(typeof single!=='string'||!/^[\p{L}\p{N} ·_-]{0,50}$/u.test(single)||single&&count!==1)throw Error('Для одного мира укажите его название и ключ');
  single=single.trim();
  key=single?'classic':key.trim()||(panel?crypto.randomBytes(3).toString('hex'):'classic');
  const worlds=Array.from({length:count},(_,i)=>{
    const name=seeds[i%seeds.length],round=Math.floor(i/seeds.length)+1;
    const seed=name+(round>1?' '+round:'')+(key==='classic'?'':' · '+key);
    return {id:idOf(i),seed:single||seed};
  });
  return {checkpoint:Math.min(2*L.YEAR,until),until,scale,key,panel,roaming:true,cycle:true,...(highPower?{highPower:true}:{}),created:Date.now(),
    settings:{...L.RESOURCE_DEFAULTS,food},engine:hash(engine),worlds,stage:'selection',active:null,selected:null};
}
function verify(dir,entry,data){
  const job=read(path.join(dir,'job.json')),cp=read(path.join(dir,'checkpoint.json'));
  const start=path.join(dir,'initial.json'),w=read(start),p=read(path.join(dir,'progress.json'));
  const scale=data.scale??2,initial=data.roaming?L.founders(scale):168*scale*scale;
  assert.equal(!!w.roaming,!!data.roaming);
  if(data.cycle)assert.equal(w.cycle,true);
  assert.equal(!!w.highPower,!!data.highPower);
  assert.equal(!!job.highPower,!!data.highPower);
  assert.equal(job.source,hash(start));assert.equal(job.versions['engine.js'],data.engine);
  assert.ok(job.fresh&&job.from===0&&w.seed===entry.seed&&w.tick===0&&w.competition&&w.metabolism&&(w.scale??1)===scale);
  for(const [k,v] of Object.entries(data.settings))assert.equal(w.settings[k],v);
  assert.ok(w.bugs.length===initial&&w.bugs.every(b=>b.gen===1&&b.parent===0&&!b.coParent&&!b.trace.length&&!b.budget.solar));
  assert.ok(Object.values(w.stats).every(v=>v===0));
  assert.equal(cp.sha256,hash(path.join(dir,cp.name)));
  assert.equal(p.tick,cp.tick);assert.equal(job.target,data.until);
  assert.ok((p.state==='extinct'&&p.pop===0)||(['done','paused'].includes(p.state)&&p.pop>0&&p.epoch===data.checkpoint));
  const rows=fs.readFileSync(path.join(dir,'history.csv'),'utf8').trim().split('\n').slice(1).map(l=>l.split(',').map(Number));
  for(const [i,r] of rows.entries()){
    assert.ok(r[0]===i||i===rows.length-1&&!p.pop&&r[0]===i-1);
    assert.equal(r[1],initial+r[9]-r[10]);assert.equal(r[1],r[2]+r[3]+r[4]);assert.equal(r[9],r[13]+r[15]);
  }
  assert.equal(rows.at(-1)[1],p.pop);
  const pop=rows.map(r=>r[1]);
  return {epoch:p.epoch,tick:p.tick,pop:p.pop,roles:p.roles,species:p.species,peak:Math.max(...pop),
    minimum:Math.min(...pop),limitHits:pop.filter(n=>n===600*scale*scale).length,
    crosses:p.crosses,sha256:cp.sha256,initial:job.source};
}
function loadPlan(root,next=false){
  const data=read(path.join(root,'series.json'));
  if(!compatible(data.engine))throw Error('Версия движка изменилась. Создайте новую серию с нуля.');
  if(next){
    assert.ok(!data.panel&&data.stage==='finished'&&data.worlds.some(w=>w.id===data.selected));
    assert.equal(read(path.join(root,data.selected,'progress.json')).state,'extinct');
    data.followSurvivors=true;
  }else if(!['paused','error'].includes(data.stage))throw Error('Серия не приостановлена');
  assert.ok(data.worlds.every((e,i)=>e.id===idOf(i)));
  return data;
}
function execute(root,data,{signal,checkSpace}={}){
  const file=path.join(root,'series.json');
  function save(){
    fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2));fs.renameSync(file+'.tmp',file);
  }
  delete data.error;
  data.stage='selection';data.active=null;data.selected=null;save();
  async function run(entry,compare){
    assert.ok(compatible(data.engine),'Изменился движок. Серия остановлена.');
    checkSpace?.();
    const dir=path.join(root,entry.id),cp=path.join(dir,'checkpoint.json');
    data.active=entry.id;save();
    const flags=['--dir',dir];
    if(data.engine===hash(fixed))flags.push('--fixed-v6');
    if(data.engine===hash(cycleEngine))flags.push('--cycle-v6');
    if(data.engine===hash(powerEngine))flags.push('--power-v6');
    const native=data.roaming&&require('../kernel/runtime.cjs').nativeRuntime(true);
    if(native)flags.push('--v6-native');
    if(!fs.existsSync(cp)){
      assert.ok(compare&&!fs.existsSync(path.join(dir,'job.json')),'Нет контрольной точки');
      if(data.highPower)flags.push('--high-power');
      flags.push('--fresh','--seed',entry.seed,'--scale',String(data.scale??2),'--until',String(data.until),'--food',String(data.settings.food));
    }
    if(compare&&data.checkpoint<data.until){
      flags.push('--pause-at',String(data.checkpoint));
      if(data.panel&&data.roaming&&data.worlds.length===1)flags.push('--single-world');
    }
    await new Promise((resolve,reject)=>{
      const child=fork(path.join(__dirname,'marathon.cjs'),flags,{execPath:native||process.execPath,execArgv:[],stdio:['ignore',data.panel?'ignore':'inherit','pipe','ipc']});
      const pause=()=>{if(child.connected)child.send('pause',()=>{})};
      signal?.addEventListener('abort',pause,{once:true});
      let error='',sampleError;
      child.on('message',message=>{
        if(message!=='sample'||!child.connected)return;
        try{
          entry.result=verify(dir,entry,data);
          data.stage='continuation';data.selected=entry.id;save();
          child.send(signal?.aborted?'pause':'continue',()=>{});
        }catch(e){sampleError=e;pause();}
      });
      child.stderr.on('data',buf=>{error=(error+buf).slice(-4096)});
      child.once('error',reject);
      child.once('close',code=>{
        signal?.removeEventListener('abort',pause);
        if(sampleError)reject(sampleError);
        else if(code===0)resolve();
        else reject(Error(error.split('\n')[0]||'Расчёт прерван ('+code+')'));
      });
    });
    const p=read(path.join(dir,'progress.json'));
    if(compare&&!entry.result&&(p.epoch>=data.checkpoint||p.state==='extinct'))entry.result=verify(dir,entry,data);
    else if(!signal?.aborted)assert.ok(['done','extinct'].includes(p.state));
    data.active=null;save();
  }
  return (async()=>{
    try{
      for(const entry of data.worlds){
        if(signal?.aborted)break;
        if(!entry.result)await run(entry,true);
      }
      if(!signal?.aborted&&data.checkpoint<data.until){
        data.stage='continuation';
        for(const entry of data.worlds){
          if(signal?.aborted)break;
          if(!entry.result.pop)continue;
          const progress=path.join(root,entry.id,'progress.json');
          if(['extinct','done'].includes(read(progress).state))continue;
          data.selected=entry.id;
          await run(entry,false);
          if(!data.panel&&(!data.followSurvivors||read(progress).state!=='extinct'))break;
        }
      }
      data.stage=signal?.aborted?'paused':'finished';
    }catch(error){data.stage='error';data.error=error.message;throw error;}
    finally{data.active=null;save();}
  })();
}
module.exports={plan,execute,loadPlan,hash,compatible};
if(require.main===module){
  const root=path.resolve(process.argv[2]),mode=process.argv[3],control=new AbortController();
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>control.abort());
  const resume=mode==='--resume'||mode==='--next';
  if(!resume)fs.mkdirSync(root);
  execute(root,resume?loadPlan(root,mode==='--next'):plan(),{signal:control.signal})
    .catch(e=>{console.error(e);process.exitCode=1});
}
