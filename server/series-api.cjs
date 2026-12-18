'use strict';
const fs=require('node:fs'),path=require('node:path');
const {plan,execute,loadPlan,compatible}=require('../cli/selection.cjs');
const {worldFile}=require('../cli/watch-run.cjs');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const valid=id=>typeof id==='string'&&/^(Series|Selection)-\d{2,9}$/.test(id);
const final=s=>['done','extinct'].includes(s);
// A power loss can leave both the panel and world process markers behind.
// Only recover a queue when neither owner exists. Never auto-start a world.
function orphaned(file){
  if(!fs.existsSync(file))return false;
  const pid=Number(fs.readFileSync(file,'utf8'));
  if(!Number.isSafeInteger(pid)||pid<=0)return false;
  try{process.kill(pid,0);return false;}
  catch(e){return e.code==='ESRCH';}
}
function createSeries(root){
  fs.mkdirSync(root,{recursive:true});
  const lock=path.join(root,'.series.pid'),cached=new Map();
  let active=null;
  function checkSpace(){
    const disk=fs.statfsSync(root);
    if(disk.bavail*disk.bsize<21*1024**3)throw Error('Для следующего мира нужно оставить 20 ГиБ свободного места. Очередь остановлена.');
  }
  function dir(id){
    if(!valid(id))throw Error('Серия не найдена');
    const d=path.join(root,id);
    if(!fs.lstatSync(d).isDirectory())throw Error('Серия не найдена');
    return d;
  }
  function list(){
    return fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&valid(e.name)&&
      fs.existsSync(path.join(root,e.name,'series.json'))).map(e=>e.name).sort().reverse();
  }
  if(orphaned(lock)){
    const pending=[];
    for(const id of list().filter(id=>id.startsWith('Series-'))){
      const file=path.join(dir(id),'series.json'),data=read(file);
      if(!data.panel||!['selection','continuation'].includes(data.stage))continue;
      const pid=data.active&&/^\d{2,4}$/.test(data.active)?path.join(dir(id),data.active,'running.pid'):null;
      pending.push({data,file,pid});
    }
    if(pending.every(({pid})=>!pid||!fs.existsSync(pid)||orphaned(pid))){
      for(const {data,file,pid} of pending){
        if(pid&&orphaned(pid))fs.unlinkSync(pid);
        data.stage='paused';data.active=null;
        fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2));fs.renameSync(file+'.tmp',file);
      }
      fs.unlinkSync(lock);
    }
  }
  function world(id,n,key){
    if(!/^(0[1-9]|[1-9]\d{1,3})$/.test(n))throw Error('Неверный номер мира');
    const folder=path.join(dir(id),n);
    if(!fs.lstatSync(folder).isDirectory())throw Error('Нет снимка');
    return worldFile(folder,key,'<meta id="series-api" name="series" content="'+id+'">');
  }
  function progress(folder){
    if(cached.has(folder))return cached.get(folder);
    const file=path.join(folder,'progress.json');
    if(!fs.existsSync(file))return null;
    const p=read(file);
    if(p.saved<0)return null;
    p.samples=fs.readdirSync(folder).filter(n=>/^[1-9]\d{0,6}\.json$/.test(n)).map(n=>Number(n.split('.')[0])).sort((a,b)=>a-b);
    if(final(p.state))cached.set(folder,p);
    return p;
  }
  function status(selected){
    const ids=list(),current=active?.id||null,id=selected||current||ids[0];
    const state={ids,current,stopping:!!active?.control.signal.aborted};
    if(!id)return state;
    const folder=dir(id),data=read(path.join(folder,'series.json'));
    const worlds=data.worlds.map(({id,seed,result},i)=>{
      if(id!==String(i+1).padStart(2,'0'))throw Error('Некорректный номер мира');
      let live=progress(path.join(folder,id));
      if(live?.state==='running'&&data.stage==='paused')live={...live,state:'paused'};
      return {id,seed,result,live};
    });
    const supported=compatible(data.engine);
    state.run={...data,id,worlds,compatible:supported,
      resumable:data.panel&&supported&&['paused','error'].includes(data.stage)};
    return state;
  }
  function launch(id,data){
    checkSpace();
    if(active)throw Error('Сначала поставьте текущую серию на паузу');
    // Exclusive across local servers pointing to the same runs directory.
    try{fs.writeFileSync(lock,String(process.pid),{flag:'wx'});}
    catch(e){if(e.code==='EEXIST')throw Error('Другая панель уже ведёт расчёт');throw e;}
    try{
      const folder=path.join(root,id),control=new AbortController();
      if(!data) data=loadPlan(dir(id));
      else fs.mkdirSync(folder);
      if(!data.panel)throw Error('Эта серия доступна только для просмотра');
      const task=execute(folder,data,{signal:control.signal,checkSpace});
      active={id,control,done:task.catch(e=>console.error('Серия '+id,e.message)).finally(()=>{
        active=null;fs.unlinkSync(lock);
      })};
    }catch(error){fs.unlinkSync(lock);throw error;}
  }
  function command(action,body){
    if(action==='start'){
      const data=plan(body,true);
      const n=1+Math.max(0,...list().filter(id=>id.startsWith('Series-')).map(id=>Number(id.slice(7))));
      const id='Series-'+String(n).padStart(4,'0');
      launch(id,data);return {id};
    }
    const id=body.id;
    if(!valid(id))throw Error('Выберите серию');
    if(action==='pause'){
      if(active?.id!==id)throw Error('Эта серия сейчас не запущена');
      active.control.abort();
    }else if(action==='resume')launch(id);
    else throw Error('Неизвестное действие');
    return {id};
  }
  return {world,status,command,get busy(){return !!active},close(){active?.control.abort();return active?.done}};
}
module.exports={createSeries};
