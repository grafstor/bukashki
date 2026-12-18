'use strict';
const {fork}=require('node:child_process');
const {join}=require('node:path');
const {randomUUID}=require('node:crypto');
const {nativeRuntime}=require('../kernel/runtime.cjs');
const Life=require('../kernel/engine.js');
const active=job=>['starting','running','stopping'].includes(job.state);
const check=(condition,message)=>{if(!condition)throw Error(message)};
function createLab(){
  const native=nativeRuntime();
  let jobs=[];
  function status(){
    return {native:!!native,jobs:jobs.map(({child,snapshot,...info})=>info)};
  }
  function launch(job,settings){
    const child=fork(join(__dirname,'lab-worker.cjs'),[],{
      execPath:job.engine==='native'?native:process.execPath,execArgv:[],stdio:['ignore','ignore','inherit','ipc']});
    job.child=child;job.state='starting';job.rate=0;
    const fail=e=>{
      if(job.child===child&&active(job)){job.state='error';job.error=e.message}
    };
    child.on('error',fail);
    child.once('exit',code=>{
      fail(Error('Процесс завершился до сохранения мира ('+code+')'));
      if(job.child===child)job.child=null;
    });
    child.on('message',data=>{
      if(job.child!==child)return;
      if(job.state==='stopping'&&data.state==='running')data.state='stopping';
      if(data.snapshot)job.saved=data.epoch;
      Object.assign(job,data);
    });
    child.send({seed:job.seed,snapshot:job.snapshot,scale:job.scale,threads:job.threads,
      target:job.target,physics:job.physics,engine:job.engine,settings},e=>{if(e)fail(e)});
  }
  function start(body){
    check(!jobs.some(active),'Сначала остановите активные миры');
    const {epochs,threads,physics='auto'}=body;
    check(Number.isInteger(epochs)&&epochs>0&&epochs<=1000000,'Укажите от 1 до 1 000 000 эпох');
    check([1,2,4,8].includes(threads),'Выберите количество потоков');
    check(['auto','parallel','serial'].includes(physics),'Неизвестный режим физики');
    check(['auto','native','rust'].includes(body.engine),'Неизвестное ядро');
    const climate=body.snapshot?body.snapshot.version===6:body.climate===true;
    const eco=climate||(body.snapshot?body.snapshot.version===5:body.ecology===true);
    const engine=eco?'js':body.engine==='auto'?(native?'native':'rust'):body.engine;
    check(engine!=='native'||native,'Нативное ядро недоступно');
    let seeds,settings,scale,from=0,snapshot;
    if(body.snapshot){
      // Validate before replacing the previous batch. Deserialize a private
      // copy in the child too, since the renderer may have been closed.
      const w=Life.World.restore(body.snapshot);
      check(w.ocean&&w.bugs.length,'Выберите населённый океан');
      seeds=[w.seed];scale=w.scale;from=w.epoch;
      snapshot=JSON.stringify(w.snapshot());
    }else{
      seeds=body.seeds;scale=body.scale;
      check(Array.isArray(seeds)&&seeds.length>=1&&seeds.length<=4&&
        seeds.every(v=>typeof v==='string'&&v.trim()&&v.length<=40)&&
        new Set(seeds).size===seeds.length,'Укажите от одного до четырёх разных ключей');
      check((climate?Life.OCEAN_SCALES:Life.SCALES).includes(scale),'Неизвестная площадь');
      settings={};
      if(eco)settings.ecology=true;
      if(climate){
        settings.climate=true;
        settings.reproduction=body.settings?.reproduction??'mixed';
        check(Life.MODES.includes(settings.reproduction),'Неизвестный режим размножения');
      }
      for(const key of ['sun','food','prey','mutation']){
        const v=body.settings?.[key]??(climate?Life.RESOURCE_DEFAULTS[key]:undefined)??Life.DEFAULTS[key];
        check(Number.isFinite(v)&&v>=0&&v<=200,'Проверьте параметры среды');
        settings[key]=v;
      }
      for(const key of ['seasons','dayCycle','currents'])
        settings[key]=body.settings?.[key]===undefined?!climate:body.settings[key]===true;
    }
    check(threads>=seeds.length,'Выберите не меньше потоков, чем миров');
    const lanes=eco?1:Math.floor(threads/seeds.length);
    check(physics!=='parallel'||lanes>=2,'Для параллельной физики нужно минимум два потока на мир');
    jobs=seeds.map(seed=>({id:randomUUID(),seed,scale,engine,physics,threads:lanes,from,climate,
      target:from+epochs,state:'starting',epoch:from,snapshot,saved:snapshot?from:null}));
    for(const job of jobs)launch(job,settings);
  }
  function stop(job){
    if(['starting','running'].includes(job.state)){
      job.state='stopping';
      job.child.send('stop',error=>{if(error&&job.state==='stopping')job.error=error.message});
    }
  }
  function command(action,body){
    if(action==='start')start(body);
    else{
      const selected=jobs.filter(j=>body.id===j.id||body.id==='all');
      check(selected.length,'Прогон не найден');
      if(action==='stop')selected.forEach(stop);
      else if(action==='resume'){
        for(const job of selected)if(job.state==='paused'&&job.snapshot)launch(job);
      }else throw Error('Неизвестное действие');
    }
    return status();
  }
  return {status,command,snapshot:id=>jobs.find(j=>j.id===id)?.snapshot,
    close(){for(const j of jobs)if(j.child?.connected)j.child.disconnect()}};
}
module.exports={createLab};
