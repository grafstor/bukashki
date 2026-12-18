(async function(){
'use strict';
const $=q=>document.querySelector(q), all=q=>[...document.querySelectorAll(q)];
const {World,EPOCH,TAU,DEFAULTS,TYPES,clamp,build}=Life;
const ROLES=Life.ROLES.slice();
const amount=n=>n.toLocaleString("ru-RU",{minimumFractionDigits:2,maximumFractionDigits:2});
const {Scene,thumbnail,COLORS}=Art;
const icons={
 branch:'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
 eye:'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12',
 brain:'M6 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0M6 20a2 2 0 1 1-4 0 2 2 0 1 1 4 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M22 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M22 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0M5.5 5.5l5 5m0 3-5 5m8-5 5 4m-5-7 5-4',
 cells:'M17 7.7a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 16.3a5 5 0 1 1-10 0 5 5 0 1 1 10 0M22 16.3a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
 planet:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 9h18M3 15h18M12 3c-6 5-6 13 0 18 6-5 6-13 0-18Z',
 down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',minus:'M5 12h14',plus:'M4 12h16M12 4v16',x:'M6 6l12 12M18 6 6 18',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3M12 17h.01',
 sliders:'M3 5h4m4 0h10M3 12h10m4 0h4M3 19h4m4 0h10M11 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m-6 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 layers:'M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
 expand:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',shrink:'M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5',
 pause:'M6 4h4v16H6zM14 4h4v16h-4z',play:'M6 4v16l13-8z',step:'m5 5 10 7-10 7zM19 5v14',fast:'m3 5 9 7-9 7zm9 0 9 7-9 7z',
 aim:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 2v4m0 12v4M2 12h4m12 0h4m-9 0a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
 chart:'M3 3v17h18M6 15l4-5 4 3 6-8',scan:'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
 moon:'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
 uptrend:'m2 17 7-7 4 4 8-9m-6 0h6v6',downtrend:'m2 7 7 7 4-4 8 9m-6 0h6v-6',
 dna:'M5 2c0 12 14 8 14 20M19 2C19 14 5 10 5 22M6 5h12M6 19h12M9 9h6m-6 6h6',
 save:'M4 3h12l5 5v13H3V3ZM7 3v6h9V3M7 21v-8h10v8',
 folder:'M2 6a2 2 0 0 1 2-2h6l3 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
 download:'M4 15v5h16v-5M12 3v13m-5-5 5 5 5-5',upload:'M4 15v5h16v-5M12 3v13m-5-8 5-5 5 5'
};
function icon(key) {
 return '<svg data-icon="'+key+'" viewBox="0 0 24 24" fill="'+(['pause','play'].includes(key)?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(key==='pause'?1:1.8)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[key]+'"/></svg>';
}
all('[data-icon]').forEach(i=>i.outerHTML=icon(i.dataset.icon));
const fmt=n=>n.toLocaleString('ru-RU'), sum=a=>a.reduce((s,n)=>s+n,0);
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const formN=(n,a,b,c)=>n%10===1 && n%100!==11?a:n%10>=2 && n%10<=4 && !(n%100>=12&&n%100<=14)?b:c;
const cells=n=>n+' '+formN(n,'клетка','клетки','клеток');
const connections=b=>b.genome.brain.filter(Boolean).length+(b.genome.senses?.filter(Boolean).length||0);
const info=(label,value)=>'<div class="data">'+label+'<strong>'+value+'</strong></div>';
const dot=i=>'<span class="dot" style="--color:'+COLORS[i]+'"></span>';
const SLOT='bukashki-world-v1';
const habitat=$('#habitat'), dialog=$('dialog'), base=$('.dialog-body');
const initial=$('#initial');
const featured=$('meta[name="world-snapshot"]');
const observing=window.frameElement?.id==='run-view'&&!!$('#series-api');
let localMotion=false;
if(observing)document.body.classList.add('observing');
let w;
if(initial)w=World.restore(JSON.parse((observing&&window.frameElement.replaySnapshot)||initial.textContent));
else if(location.hash==='#giant')w=new World('Прилив',{scale:8,ocean:true},2688);
else if(featured&&new URLSearchParams(location.search).get('epoch')!=='0'){
  const epoch=Number(featured.dataset.epoch);
  const cover=document.createElement('section');
  cover.id='world-loading';
  cover.setAttribute('role','status');
  cover.innerHTML='<img src="web/logo.svg" width="48" height="48" alt=""><strong>Открываем мир</strong><span>Эпоха '+fmt(epoch)+'</span>';
  document.body.append(cover);
  try{
    const response=await fetch(featured.content,{signal:AbortSignal.timeout(60000)});
    if(!response.ok)throw Error('HTTP '+response.status);
    const bytes=new Uint8Array(await response.arrayBuffer());
    // Some hosts already decode the file using Content-Encoding: gzip.
    const data=bytes[0]===31&&bytes[1]===139?
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')):bytes;
    w=World.restore(await new Response(data).json());
    if(w.epoch!==epoch)throw Error('Неверная эпоха');
    cover.remove();
  }catch(error){
    console.error('Не удалось открыть снимок',error);
    cover.querySelector('strong').textContent='Не удалось открыть мир';
    cover.querySelector('span').innerHTML='<button class="primary">Повторить</button> <a href="?epoch=0">Начать с нуля</a>';
    cover.querySelector('button').onclick=()=>location.reload();
    return;
  }
}else w=new World('Прилив',{scale:8,climate:true});
if(observing)window.frameElement.replaySnapshot=null;
const startEpoch=w.epoch;
const scene=new Scene(habitat,w);
const atlas=$('#atlas'),mini=atlas.querySelector('canvas');
let lastAtlas=0;
function mapSize(){
  document.body.classList.toggle('ocean',w.ocean);
  $('#seed').textContent=w.seed;
  $('#chronicle').hidden=!w.ocean;
  $('#cycle').hidden=!w.ecology;
  $('#weather').hidden=$('#pairs').hidden=!w.climate;
  $('#weather').setAttribute('aria-label',w.cycle?'Ресурсы и круговорот веществ':'Карта условий');
  $('[data-range="192"]').hidden=!w.climate;
  scene.layers.water=null;
  ROLES[0]=w.cycle?'Без питания':Life.ROLES[0];
  const role=$('#legend [data-role="0"] .role-name');
  if(role)role.textContent=ROLES[0];
  const leaf=$('#cell-key [data-cell="1"]');
  if(leaf)leaf.hidden=!!w.cycle;
  $('#seed').title=w.highPower?'Повышенная мощность · v6':w.cycle?'Круговорот веществ · v6':w.steady?'Конкуренция · v6':w.climate?'Муссоны v6':w.ecology?'Экосистема v5':w.balanced?'Океан v4':'';
  $('#ocean-tools').hidden=$('#flow-layer').hidden=!w.ocean;
  $('#legacy-sight').hidden=w.ocean;
  $('#retina').hidden=true;$('#vision').setAttribute('aria-pressed','false');
  $('[data-layer="sight"]').checked=false;$('[data-layer="flow"]').checked=true;
  scene.layers.minimap=w.ocean||w.scale>1;
  $('[data-layer="minimap"]').checked=scene.layers.minimap;
  $('#atlas small').textContent=fmt(w.W)+' × '+fmt(w.H);
}
function moveCamera(e){
  const box=mini.getBoundingClientRect();
  scene.x=clamp((e.clientX-box.left)/box.width,0,.999999)*w.W;
  scene.y=clamp((e.clientY-box.top)/box.height,0,.999999)*w.H;
  scene.follow=false;pointer=null;lastAtlas=0;dirty=true;
}
mini.onpointerdown=e=>{mini.setPointerCapture(e.pointerId);moveCamera(e);};
mini.onpointermove=e=>{if(mini.hasPointerCapture(e.pointerId))moveCamera(e);};
mapSize();
let running=true, speed=1, skip=0, period=30, selected=null, currentTab='overview';
let dirty=true, lastPanel=0, last=performance.now(), elapsed=0, timeout, readAt=null;
let lastProfile='',lastLeaders='',inspectedSpecies=null;
const small=()=>matchMedia('(max-width:850px)').matches;
function toast(message) {
  $('#toast').textContent=message;$('#toast').hidden=false;
  clearTimeout(timeout);timeout=setTimeout(()=>$('#toast').hidden=true,3200);
}
function closeMenus() {
  all('.menu').forEach(el=>el.hidden=true);
  all('[data-menu]').forEach(el=>el.setAttribute('aria-expanded','false'));
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-menu]');
  if(button) {
    const menu=$('#'+button.dataset.menu),visible=!menu.hidden;
    closeMenus();
    if(!visible){menu.hidden=false;button.setAttribute('aria-expanded','true');}
  } else if(!e.target.closest('#layers,#compute')) closeMenus();
});
function modal(title,html) {
  base.innerHTML='<h2>'+esc(title)+'</h2>'+html;
  if(!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
}
$('#close').onclick=()=>dialog.close();
dialog.onclick=e=>{
  const r=dialog.getBoundingClientRect();
  if(e.target===dialog && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close();
};
dialog.onclose=()=>{last=performance.now();dirty=true;};
function resetClock() {
  last=performance.now();elapsed=0;dirty=true;
  for(const b of w.bugs){b.prevX=b.x;b.prevY=b.y;b.prevA=b.angle;}
}
function playback(run) {
  running=run&&w.bugs.length>0;
  if(observing&&running)localMotion=true;
  if(!running)skip=0;
  const btn=$('#play');
  btn.title=(running?'Пауза':'Продолжить')+' (пробел)';
  btn.setAttribute('aria-label',running?'Пауза':'Продолжить');
  btn.innerHTML=icon(running?'pause':'play');
  $('#live').classList.toggle('paused',!running);
  $('#live').title=running?'Симуляция идёт':'Пауза';
  $('.player').hidden=!!skip;
  $('#progress').hidden=!skip;
  for(const key of ['#new','#settings','#world','#step','#labs'])$(key).disabled=!!skip;
  resetClock();
}
function chooseSpeed(n,play=true) {
  speed=n; all('[data-speed]').forEach(btn=>btn.classList.toggle('on',+btn.dataset.speed===n));
  playback(play);
}
$('#play').onclick=()=>playback(!running);
$('#step').onclick=()=>{playback(false);if(observing)localMotion=true;w.run(EPOCH);panel();};
all('[data-speed]').forEach(btn=>btn.onclick=()=>chooseSpeed(+btn.dataset.speed));
// Only occasional snapshots cross the UI boundary. The coordinator and
// the Rust workers share a single ocean. Legacy saves use the JS rules.
function batchWorker(){
  let world,target,stopping=false,previous=0,lastState=0,fast,save;
  const alive=()=>fast?fast.alive:world.bugs.length>0;
  function run(){
    const until=performance.now()+85;
    while(!stopping&&world.tick<target&&alive()&&performance.now()<until)
      (fast||world).run(Math.min(world.roaming&&fast?48:world.scale>=8?4:16,target-world.tick));
    const now=performance.now(),done=stopping||world.tick>=target||!alive();
    if(done||now-previous>=240){
      const state=done||save&&now-lastState>=60000?(fast?fast.sync():world).snapshot():null;
      postMessage({tick:world.tick,state,done,threads:fast?.threads||(fast?1:0)});
      previous=now;
      if(state)lastState=now;
    }
    if(!done)setTimeout(run,0);else fast?.close();
  }
  self.onmessage=async({data})=>{
    if(data.stop){stopping=true;return;}
    world=self.Life.World.restore(data.state);
    target=data.target;save=data.save;
    if(data.fastOcean&&world.roaming){
      try{
        if(!self.Shoals)importScripts(data.base+'shoals.js');
        if(self.Shoals.supports(world)){
          const bytes=data.shoals?Uint8Array.from(atob(data.shoals),ch=>ch.charCodeAt(0)):
            await (await fetch(data.base+'shoals.wasm')).arrayBuffer();
          fast=self.Shoals.create(self.Life,world,bytes);
        }
      }catch(error){console.warn('Rust v6',error)}
    }else if(data.threads&&world.ocean&&!world.ecology){
      for(const threads of new Set([data.threads,1])){
        try{
          if(!self.OceanKernel)importScripts(data.base+'bridge.js');
          const bytes=data.embedded?Uint8Array.from(atob(data.embedded),ch=>ch.charCodeAt(0)):
            await (await fetch(data.base+(threads>1?'parallel':'ocean')+'.wasm')).arrayBuffer();
          fast=await self.OceanKernel.create(self.Life,world,threads,bytes);
          break;
        }catch(error){console.warn('Rust',error)}
      }
    }
    lastState=performance.now();
    setTimeout(run,0);
  };
}
// One rolling checkpoint, separate from the user's manual save. Large worlds
// can outgrow localStorage. Do not block simulation if storage is unavailable.
let checkpointDb,autoSave=false,lastSave=0,resumeEpoch=0;
async function checkpoint(entry,slot='last'){
  checkpointDb??=new Promise((resolve,reject)=>{
    const request=indexedDB.open('bukashki-runs',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('runs');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  const db=await checkpointDb;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('runs',entry?'readwrite':'readonly');
    const store=tx.objectStore('runs');
    const req=entry?store.put(entry,slot):store.get(slot);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  });
}
function saveProgress(final=false){
  if(!autoSave||(!final&&lastSave&&performance.now()-lastSave<60000))return;
  lastSave=performance.now();
  checkpoint({state:JSON.stringify(w.snapshot()),target:skip/EPOCH}).catch(()=>{
    autoSave=false;
    toast('Автосохранение недоступно. После прогона скачайте JSON.');
  });
}
$('#world').onclick=async()=>{
  const button=$('#recover');
  button.hidden=true;
  try{
    const record=await checkpoint();
    if(!record)return;
    const state=JSON.parse(record.state);
    button.querySelector('span').textContent='Открыть прогон · '+fmt(Math.floor(state.tick/EPOCH));
    button.title=state.seed+' · цель '+fmt(record.target);
    button.onclick=()=>{
      if(skip)return;
      try{
        changeWorld(World.restore(state),false);
        resumeEpoch=record.target;
        toast(resumeEpoch>w.epoch?'Продолжить прогон можно через ⏩':'Прогон открыт · Пауза');
      }catch{toast('Не удалось открыть автосохранение');}
    };
    button.hidden=false;
  }catch{ /* Manual save and JSON export still work. */ }
};
const resumeButton=$('#continue-skip');
const bundled=$('#rust-wasm')?.textContent;
const parallel=globalThis.crossOriginIsolated&&typeof SharedArrayBuffer!=='undefined'&&!bundled;
const rust=!!bundled||location.protocol!=='file:'&&!!$('#kernel-url');
for(const o of $('#threads').options)o.disabled=+o.value>1&&!parallel;
$('#skip').onclick=()=>{
  $('#compute').hidden=!w.ocean||!rust||w.ecology;
  resumeButton.hidden=!w.bugs.length||resumeEpoch<=w.epoch;
  resumeButton.textContent='До эпохи '+fmt(resumeEpoch);
};
resumeButton.onclick=()=>startBatch(resumeEpoch-w.epoch,true);
let batch=null,started=0,firstTick=0,compute='',parked=false;
function releaseWorker(){
  batch?.terminate();batch=null;
  if(parked){parked=false;requestAnimationFrame(frame);}
}
function progress(tick){
  const elapsed=(performance.now()-started)/1000;
  const rate=(tick-firstTick)/EPOCH/Math.max(.01,elapsed);
  const secs=rate>0?Math.ceil((skip-tick)/EPOCH/rate):0;
  const mins=Math.ceil(secs/60),hours=Math.floor(mins/60);
  const eta=hours?hours+' ч'+(mins%60?' '+mins%60+' мин':''):secs>=60?mins+' мин':secs+' с';
  $('#epoch').textContent='Карта на паузе';
  $('#progress span').textContent=fmt(Math.floor(tick/EPOCH))+' / '+fmt(skip/EPOCH)+' эпох · без отрисовки';
  $('#progress small').textContent=compute+(rate>0&&elapsed>.4?fmt(Math.round(rate))+' эпох/с · '+fmt(Math.round(rate*EPOCH/20))+'× · '+eta:'Подготовка расчёта');
  $('#progress progress').value=clamp((tick-firstTick)/(skip-firstTick),0,1);
}
function finishBatch(){
  const done=w.tick>=skip;
  saveProgress(true);
  releaseWorker();
  playback(false);panel();
  toast(!w.bugs.length?'Популяция вымерла':(done?'Прогон завершён':'Прогон остановлен')+' · Эпоха '+fmt(w.epoch));
}
function startBatch(n,resuming=false){
  if(skip||!w.bugs.length||n<=0)return;
  skip=(w.epoch+n)*EPOCH;
  autoSave=n>=10000||resuming;lastSave=0;
  resumeEpoch=autoSave?skip/EPOCH:0;
  firstTick=w.tick;started=performance.now();compute='';
  $('#progress button').disabled=false;
  playback(true);progress(w.tick);
  try{
    const value=$('#threads').value;
    const threads=w.ocean&&!w.ecology&&rust?(value==='auto'?(parallel?Math.min(4,navigator.hardwareConcurrency||2):1):+value):0;
    const blob=new Blob([Life.workerSource(),'\n',$('#rust-bridge')?.textContent||'','\n',$('#shoals-bridge')?.textContent||'','\n(',batchWorker.toString(),')();'],{type:'text/javascript'});
    const url=URL.createObjectURL(blob);
    try{batch=new Worker(url);}finally{URL.revokeObjectURL(url);}
    batch.onmessage=({data})=>{
      compute=data.threads?'Rust · '+data.threads+' '+formN(data.threads,'поток','потока','потоков')+' · ':'JS · ';
      progress(data.tick);
      if(data.state&&!data.done){
        // Keep the canvas and its World asleep. Persist only the worker's snapshot.
        checkpoint({state:JSON.stringify(data.state),target:skip/EPOCH}).catch(()=>toast('Автосохранение недоступно'));
      }else if(data.state){
        w=World.restore(data.state);
        scene.setWorld(w,true);
        if(selected)selected=w.bugs.find(b=>b.id===selected.id)||selected;
        lastLeaders='';lastProfile='';panel();
      }
      if(data.done)finishBatch();
    };
    batch.onerror=()=>{
      releaseWorker();
      if($('#progress button').disabled)finishBatch();
      else toast('Продолжаю расчёт в текущей вкладке');
    };
    batch.postMessage({state:w.snapshot(),target:skip,threads,embedded:bundled,fastOcean:rust,save:autoSave,
      shoals:$('#shoals-wasm')?.textContent,base:new URL('kernel/',location.href).href});
  }catch{
    releaseWorker();
  }
}
all('[data-skip]').forEach(btn=>btn.onclick=()=>startBatch(Number(btn.dataset.skip)));
$('#progress button').onclick=()=>{
  if(batch){$('#progress button').disabled=true;batch.postMessage({stop:true});}
  else finishBatch();
};
// The local lab runs an isolated copy. Closing this dialog or the tab does
// not cancel any server work. Old standalone files have no lab endpoint.
const labs=$('#labs');
const series=$('#series-api');
if(series){
  const link=document.createElement('a');
  link.id='series-link';link.className='secondary';
  link.href='/series'+(series.content?'?id='+encodeURIComponent(series.content):'');
  link.title='Прогресс расчёта';link.setAttribute('aria-label',link.title);
  link.innerHTML=icon('chart')+'<span>Прогресс</span>';
  labs.before(link);
}
if($('#lab-api')){
  labs.hidden=false;
  labs.onclick=showLab;
  if(series)$('#files').append(labs);
}
async function labRequest(action='',body){
  const res=await fetch('/lab'+(action?'/'+action:''),body?{
    method:'POST',headers:{'Content-Type':'application/json','X-Bukashki':'1'},body:JSON.stringify(body)
  }:{cache:'no-store'});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'Сервер отклонил запрос');
  return data;
}
function showLab(){
  if(skip)return;
  playback(false);
  modal('Фоновые прогоны','<section id="experiments"><div id="lab-message" role="status">Подключаюсь к серверу…</div>'+
    '<div id="lab-results"></div><details id="lab-config"><summary>Новый запуск</summary>'+
    '<form id="lab-form"><div class="lab-grid">'+
    '<label>Что запустить<select name="mode"><option value="current" '+(!w.ocean||!w.bugs.length?'disabled':'')+'>Копия текущего мира</option><option value="seeds">Новые миры</option></select></label>'+
    '<label>Сколько эпох добавить<input name="epochs" min="1" max="1000000" type="number" required value="1000"></label>'+
    '<label id="lab-seeds">Ключи миров через запятую<input type="text" name="seeds" value="Прилив" maxlength="166"></label>'+
    '<label id="lab-size">Площадь каждого мира<select name="scale">'+(w.climate?Life.OCEAN_SCALES:Life.SCALES).map(s=>'<option value="'+s+'" '+(s===(w.climate?8:2)?'selected':'')+'>×'+s*s+' · '+fmt(s*Life.W)+' × '+fmt(s*Life.H)+'</option>').join('')+'</select></label>'+
    '</div><div class="lab-grid options"><label>Движок<select name="engine"><option value="auto">Авто</option><option value="native">Rust Native</option><option value="rust">Rust / Wasm</option></select></label>'+
    '<label>Всего потоков<select name="threads"><option>1</option><option>2</option><option selected>4</option><option>8</option></select></label>'+
    '<label>Столкновения<select name="physics"><option value="auto">Авто</option><option value="serial">По порядку</option><option value="parallel">Параллельно</option></select></label></div>'+
    '<p id="lab-hint"></p><button class="primary" type="submit">'+icon('play')+'<span>Запустить</span></button></form></details>'+
    '<p class="lab-note">Расчёт продолжается при закрытой вкладке. Снимки хранятся в памяти локального сервера до следующего запуска или остановки сервера. Для хранения на диске скачайте JSON.</p></section>');
  const root=$('#experiments'),form=$('#lab-form'),fields=form.elements,results=$('#lab-results'),config=$('#lab-config'),message=$('#lab-message');
  const submit=form.querySelector('button');
  let first=true,timer=0,busy=false,running=false,previous=false;
  if(w.climate||!w.ocean||!w.bugs.length)fields.mode.value='seeds';
  if(w.climate){fields.seeds.value=w.seed;fields.scale.value=String(w.scale);fields.threads.value='1';}
  const names=()=>fields.seeds.value.split(',').map(s=>s.trim()).filter(Boolean);
  function options(){
    const fresh=fields.mode.value==='seeds',n=fresh?names().length:1;
    $('#lab-seeds').hidden=$('#lab-size').hidden=!fresh;
    const threads=Math.floor(+fields.threads.value/Math.max(1,n));
    const valid=n&&n<=4&&threads>0&&new Set(names()).size===names().length;
    if(w.ecology){
      fields.engine.value='auto';fields.physics.value='serial';
      fields.engine.closest('.options').hidden=true;
    }
    const canRun=(!fresh||valid)&&(fields.physics.value!=='parallel'||threads>=2);
    $('#lab-hint').textContent=fresh&&!valid?'Нужны разные ключи, до четырёх миров. На каждый мир нужен минимум один поток.':
      !canRun?'Для параллельной физики нужно минимум два потока на мир.':
      (fresh?(w.climate?'Экосистема v6 с нулевой эпохи · новые основатели, текущие настройки среды.':w.ecology?'Новые экосистемы v5 · JavaScript.':'Новые океаны с текущими настройками среды. Потоков на мир — '+threads+'.'):
      w.seed+' · с эпохи '+fmt(w.epoch)+'. Открытый мир сохранит своё состояние.')+
      (previous?' Запуск заменит предыдущие результаты.':'');
    submit.disabled=busy||running||!canRun;
    submit.querySelector('span').textContent=fresh?'Запустить '+n+' '+formN(n,'мир','мира','миров'):'Запустить копию';
  }
  form.oninput=options;
  options();
  const labels={starting:'Подготовка',running:'Идёт расчёт',stopping:'Останавливается',paused:'Пауза',extinct:'Вымирание',done:'Готово',error:'Ошибка'};
  const active=j=>['starting','running','stopping'].includes(j.state);
  function card(j){
    const count=j.total||0,parts=j.counts||[0,0,0],link='/world-'+j.id;
    const action=active(j)?'stop':j.state==='paused'?'resume':'';
    const rate=j.rate?j.rate.toLocaleString('ru-RU',{maximumFractionDigits:1})+' эпох/с':'';
    return '<article class="lab-world"><div class="line"><strong>'+esc(j.seed)+'</strong><span class="lab-state '+j.state+'">'+labels[j.state]+'</span></div>'+
      '<div class="line lab-epoch"><span>Эпоха <b>'+fmt(j.epoch)+'</b> / '+fmt(j.target)+'</span><span>'+rate+'</span></div>'+
      '<progress value="'+(j.epoch-j.from)+'" max="'+(j.target-j.from)+'"></progress>'+
      (j.error?'<p>'+esc(j.error)+'</p>':'')+
      '<div class="lab-totals">'+[['Особи',count],['Виды',j.species],['С глазами',count?pct(j.eyes/count):'—'],['Поколение',j.generation]].map(([k,v])=>'<span>'+k+'<b>'+(v==null?'—':fmt(v))+'</b></span>').join('')+'</div>'+
      '<div class="lab-bar">'+parts.map((n,i)=>'<i style="width:'+100*n/(count||1)+'%;background:'+COLORS[i]+'"></i>').join('')+'</div>'+
      '<div class="lab-pop">'+parts.map((n,i)=>'<span title="'+ROLES[i]+'">'+dot(i)+fmt(n)+'</span>').join('')+'</div>'+
      '<div class="lab-engine">'+(j.engine==='wasm-v6'?'Океан v6 · Rust / Wasm':j.climate?'Экосистема v6 · JavaScript':j.engine==='js'?'Экосистема v5 · JavaScript':j.engine==='native'?'Rust Native':'Rust / Wasm')+' · '+j.threads+' '+formN(j.threads,'поток','потока','потоков')+' · '+(j.parallel?'параллельные столкновения':'столкновения по порядку')+'</div>'+
      '<footer>'+(j.saved!=null?'<a target="_blank" rel="noopener" title="Открыть снимок эпохи '+j.saved+'" href="'+link+'">Открыть '+fmt(j.saved)+'</a><a href="'+link+'#tree" target="_blank" rel="noopener">Древо</a><a href="/lab/'+j.id+'" download>JSON</a>':'')+
      (action?'<button class="secondary" data-job="'+j.id+'" data-action="'+action+'" '+(j.state==='stopping'?'disabled':'')+'>'+(action==='stop'?'Стоп':'Продолжить')+'</button>':'')+'</footer></article>';
  }
  function display(state){
    const jobs=state.jobs;
    previous=!!jobs.length;running=jobs.some(active);
    if(first){
      config.open=!previous;first=false;
      fields.engine.querySelector('[value=native]').disabled=!state.native;
      fields.engine.options[0].textContent='Авто · '+(state.native?'Rust Native':'Rust / Wasm');
    }
    config.hidden=running;
    if(running)config.open=false;
    message.textContent=previous?'':w.climate?'Экосистема v6 · один поток на мир, без отрисовки.':w.ecology?'Экосистема v5 · один поток JavaScript на мир.':state.native?'Доступен нативный Rust. Можно продолжить текущий мир или сравнить до четырёх новых.':'Доступен Rust / Wasm. Можно запустить до четырёх миров.';
    const action=running?'stop':jobs.some(j=>j.state==='paused')?'resume':'';
    results.innerHTML=previous?'<div class="lab-top">'+ROLES.map((name,i)=>'<span>'+dot(i)+name+'</span>').join('')+
      (action&&jobs.length>1?'<button class="secondary" data-job="all" data-action="'+action+'">'+(running?'Остановить все':'Продолжить все')+'</button>':'')+
      '</div><div class="lab-cards">'+jobs.map(card).join('')+'</div>':'';
    options();
  }
  async function update(action,body){
    if(!root.isConnected||!dialog.open||busy)return;
    clearTimeout(timer);busy=true;submit.disabled=true;
    try{
      const data=await labRequest(action,body);
      if(root.isConnected)display(data);
    }catch(error){message.textContent=error.message}
    finally{
      busy=false;
      if(root.isConnected&&dialog.open){
        options();
        timer=setTimeout(()=>update(),running?900:4000);
      }
    }
  }
  results.onclick=e=>{
    const button=e.target.closest('[data-job]');
    if(button)update(button.dataset.action,{id:button.dataset.job});
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const data={epochs:+fields.epochs.value,threads:+fields.threads.value,physics:fields.physics.value,engine:fields.engine.value};
    if(fields.mode.value==='current')data.snapshot=w.snapshot();
    else Object.assign(data,{seeds:names(),scale:+fields.scale.value,settings:w.settings,ecology:w.ecology,climate:w.climate});
    update('start',data);
  };
  dialog.addEventListener('close',()=>clearTimeout(timer),{once:true});
  update();
}

function season() {
  const phase=Math.sin(w.tick*.00078),summer=phase>=0;
  if(w.ocean){
    const time=(w.tick/Life.DAY+.5)%1,day=time>=.25&&time<.75;
    const clock=[Math.floor(time*24),Math.floor(time*1440)%60].map(n=>String(n).padStart(2,'0')).join(':');
    $('#season').innerHTML=icon(day||!w.settings.dayCycle?'sun':'moon')+(w.settings.dayCycle?clock:'День');
    if(w.climate){
      const {phase,remaining}=Life.calendar(w),name=Life.SEASONS[phase]?.[0]||'Без сезонов';
      $('#weather span').textContent=w.cycle||w.steady?'Ресурсы':w.famine>.55?'Голод':name;
      $('#weather').classList.toggle('famine',w.famine>.55);
      $('#weather').title=w.cycle?'Круговорот веществ':w.steady?'Карта ресурсов':'Карта условий · '+name+(w.famine>.55?' · нехватка пищи':'');
      $('#weather').setAttribute('aria-pressed',String(!!scene.layers.water));
      if(w.steady&&!w.settings.dayCycle)$('#season').innerHTML=icon('sun')+'Постоянный свет';
      $('#season').title=name+(phase<0?'':' · осталось эпох '+remaining);
      return;
    }
    $('#season').title=(w.settings.seasons?(summer?'Лето':'Зима'):'Без сезонов')+' · '+(w.settings.dayCycle?'36 эпох в сутках':'Постоянный день');
    return;
  }
  $('#season').innerHTML=icon(summer?'sun':'moon')+(w.settings.seasons?(summer?'Лето':'Зима'):'Без сезонов');
  $('#season').title=w.settings.seasons?'Сезонное изменение солнечной энергии '+(summer?'+':'')+Math.round(33*phase)+'%':'Освещённость постоянна';
}
function chart() {
  const c=$('#chart canvas'),g=c.getContext('2d'), r=devicePixelRatio||1;
  const width=c.clientWidth,height=c.clientHeight;
  if(!width || !height)return;
  if(c.width!==Math.round(width*r)||c.height!==Math.round(height*r)){
    c.width=Math.round(width*r);c.height=Math.round(height*r);
  }
  g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,width,height);
  let history=period?w.history.slice(-period-1):w.epoch<1201?w.history.slice():w.timeline.slice();
  if(!period && history.at(-1)?.epoch!==w.epoch) history.push(w.history.at(-1));
  if(w.tick%EPOCH && history.length) history[history.length-1]={epoch:w.epoch,counts:w.census().counts};
  const stride=period===Life.YEAR?1:Math.ceil(history.length/90);
  if(stride>1) {
    const samples=[];
    for(let i=0;i<history.length;i+=stride) {
      const bucket=history.slice(i,i+stride);
      const counts=COLORS.map((_,j)=>Math.round(sum(bucket.map(h=>h.counts[j]))/bucket.length));
      samples.push({start:bucket[0].epoch,epoch:bucket.at(-1).epoch,counts});
    }
    history=samples;
  }
  const n=history.length,h=height-27;
  if(!n)return;
  const max=Math.max(20,...history.flatMap(e=>e.counts));
  const top=Math.ceil(max/30)*30;
  const left=29,right=width-5, y=v=>9+h*(1-v/top),x=i=>left+(right-left)*i/Math.max(1,n-1);
  if(w.climate&&period===Life.YEAR){
    g.fillStyle='#ffae641b';
    const lean=new Set(w.conditions.filter(v=>v.famine>.55).map(v=>v.epoch));
    for(let i=0;i<n;i++){
      if(lean.has(history[i].epoch))g.fillRect(x(i),9,x(i+1)-x(i),h);
    }
  }
  g.font='11px -apple-system, BlinkMacSystemFont, Arial, sans-serif';g.lineWidth=1;
  g.fillStyle='#8491a6';g.textAlign='left';
  for(let i=0;i<4;i++) {
    const t=i*top/3;
    g.fillText(String(t),0,y(t)+3.5);
    g.strokeStyle='#27313e';g.beginPath();g.moveTo(left,y(t));g.lineTo(width,y(t));g.stroke();
  }
  const freq=Math.min(n-1,w.epoch>999?3:4);
  for(let i=0;i<=freq;i++){
    const j=Math.round(i*(n-1)/(freq||1));
    g.textAlign=i===0?'left':i===freq?'right':'center';
    g.fillText(fmt(i===0?history[j].start??history[j].epoch:history[j].epoch),x(j),height-1);
  }
  for(const [role,color] of COLORS.entries()){
    g.beginPath();
    for(let i=0;i<n;i++) {
      const cy=y(history[i].counts[role]);
      if(!i)g.moveTo(x(i),cy);
      else {
        const mx=(x(i-1)+x(i))/2;
        g.bezierCurveTo(mx,y(history[i-1].counts[role]),mx,cy,x(i),cy);
      }
    }
    g.strokeStyle=color;g.lineWidth=2;g.lineJoin='round';g.stroke();
    g.lineTo(x(n-1),y(0));g.lineTo(left,y(0));g.closePath();
    const grad=g.createLinearGradient(0,y(top),0,y(0));
    grad.addColorStop(0,color+'2a');grad.addColorStop(1,color+'02');g.fillStyle=grad;g.fill();
    g.beginPath();g.arc(x(n-1),y(history[n-1].counts[role]),2.8,0,TAU);g.fillStyle=color;g.fill();
  }
  const out=$('#readout');out.hidden=readAt===null;
  if(readAt!==null) {
    const i=clamp(Math.round((readAt-left)/(right-left)*(n-1)),0,n-1),e=history[i];
    g.lineWidth=1;g.strokeStyle='#ffffff55';g.beginPath();g.moveTo(x(i),0);g.lineTo(x(i),y(0));g.stroke();
    const label=stride>1?'Среднее · '+fmt(e.start)+'–'+fmt(e.epoch):'Эпоха '+fmt(e.epoch);
    out.innerHTML=label+'<br>'+e.counts.map((v,j)=>dot(j)+' '+v).join(' &nbsp;')+' · '+fmt(sum(e.counts));
    out.style.left=clamp(x(i)-out.offsetWidth/2,0,width-out.offsetWidth)+'px';
  }
}
$('#chart canvas').onpointermove=e=>{readAt=e.offsetX;chart();};
$('#chart canvas').onpointerleave=()=>{readAt=null;chart();};
all('[data-range]').forEach(btn=>btn.onclick=()=>{
  period=+btn.dataset.range;$('#range span').textContent=btn.textContent;panel();
});
function filter(role) {
  scene.filter=scene.filter===role?-1:role;
  const f=$('#filter');f.hidden=scene.filter===-1;
  if(!f.hidden) f.innerHTML=dot(role)+ROLES[role]+icon('x');
  all('[data-role]').forEach(el=>el.setAttribute('aria-pressed',String(+el.dataset.role===scene.filter)));
  document.body.classList.remove('side');dirty=true;
}
$('#filter').onclick=()=>filter(-1);
$('#legend').innerHTML=ROLES.map((name,i)=>'<button data-role="'+i+'" style="--color:'+COLORS[i]+'" title="Выделить на карте">'+dot(i)+'<span class="role-name">'+name+'</span><span class="spacer"></span><strong></strong><span></span></button>').join('');
all('[data-role]').forEach(el=>el.onclick=()=>filter(+el.dataset.role));
function row(s){
 return '<button class="row" data-bug="'+s.sample.id+'" data-group="'+s.id+'"><canvas class="avatar" width="128" height="128" style="--color:'+COLORS[s.role]+'"></canvas><div><span class="name">'+esc(s.name)+'</span><small>'+cells(s.sample.body.n)+' · Поколение '+s.sample.gen+'</small></div><div class="spacer"></div><span class="amount">'+s.count+'</span>'+icon('right')+'</button>';
}
function showRows(el,list) {
  el.innerHTML=list.map(row).join('');
  el.querySelectorAll('button').forEach((btn,i)=>{
    const g=list[i];
    thumbnail(btn.querySelector('canvas'),g.sample,.82);
    btn.onclick=()=>{
      const b=w.bugs.find(b=>b.id===g.sample.id)||w.bugs.find(b=>b.sp===g.id);
      if(!b)return;
      if(dialog.open)dialog.close();
      select(b,true);
    };
  });
}
function overview(census) {
  const {counts,ranked,maxGen,avg}=census;
  $('#total').textContent=fmt(w.bugs.length);
  $('#oldest').hidden=!w.bugs.length;
  const past=period?w.history[Math.max(0,w.history.length-period-1)]:(w.timeline[0]||w.history[0]),base=sum(past.counts);
  const percent=base?Math.round((w.bugs.length-base)/base*100):0;
  const ch=$('#change');
  ch.title='Изменение с эпохи '+past.epoch;
  ch.innerHTML=icon(percent<0?'downtrend':'uptrend')+(percent>0?'+':'')+percent+'%';
  ch.classList.toggle('loss',percent<0);
  chart();
  all('[data-role]').forEach((el,i)=>{
    el.querySelector('strong').textContent=counts[i];
    el.lastElementChild.textContent=Math.round(100*counts[i]/(w.bugs.length||1))+'%';
  });
  $('#variety').textContent=ranked.length;
  $('#brain-sample').hidden=!w.neural||!w.bugs.length;
  $('#reactions').hidden=!w.neural||w.ocean;
  $('#region-stats').hidden=!w.ocean;
  const list=ranked.slice(0,5), code=list.map(s=>s.id+'-'+s.sample.id+'-'+s.count).join();
  if(lastLeaders!==code){showRows($('#leaders'),list);lastLeaders=code;}
  $('#metrics').innerHTML=info('Старшее поколение',fmt(maxGen))+info('Клеток в среднем',avg.toFixed(1).replace('.',','))+
    (w.ocean?info('С глазами',fmt(w.bugs.filter(b=>b.body.eyes.length).length)+' из '+fmt(w.bugs.length)):'')+
    info('Родилось',fmt(w.stats.born))+info('Мутаций',fmt(w.stats.mutations))+
    (w.neural?info('Из них с изменением мозга',fmt(w.stats.brainMutations)):'')+info('Успешных охот',fmt(w.stats.kills));
  if(w.climate)$('#pairs .badge').textContent=fmt(w.stats.crosses);
  if(w.ecology)$('#cycle').innerHTML=(w.climate?(w.highPower?'<h3>Повышенная мощность · v6</h3>':w.cycle?'<h3>Круговорот веществ</h3>':w.steady?'<h3>Конкуренция · v6</h3>':'<h3>Муссоны · v6</h3>')+
    info('Скрещиваний',fmt(w.stats.crosses))+info('Между видами',fmt(w.stats.outcrosses))+
    info('Делений',fmt(w.stats.divisions)):'<h3>Пищевая цепочка · v5</h3>')+
    (w.cycle?info('Съедено водорослей',fmt(w.stats.grazed))+info('Съедено планктона',fmt(w.stats.harvested)):
      info('Частиц с листьев',fmt(w.stats.shed))+info('Съедено частиц',fmt(w.stats.harvested))+info('Укусов листьев',fmt(w.stats.grazed)))+
    info('Съедено останков',fmt(w.stats.scavenged))+
    info(w.cycle?'Частиц перешло в детрит':'Разложилось частиц',fmt(w.stats.recycled))+info('Ударов в броню',fmt(w.stats.blocked)+' из '+fmt(w.stats.strikes))+
    info('Закрыто проливов',w.closed.length+' из '+w.gates.length);
}
// A trail contains recorded poses of a single animal. Never advance the
// simulation while playing it back, and unwrap seams before fitting a view.
function showTrace(el,event){
  const {trace,id,genome}=event.individual;
  const b={id,sp:event.species.id,body:build(genome)};
  const points=[];
  for(const [tick,x,y,angle,energy,window,kills,omega,power] of trace){
    const last=points.at(-1);
    points.push({tick,x,y,angle,energy,window,kills,omega,power,
      u:last?last.u+Life.delta(x-last.x,w.W):0,v:last?last.v+Life.delta(y-last.y,w.H):0});
  }
  // Align the replay with the journey, rotating the animal by exactly
  // the same amount. This makes long vertical paths legible on a phone.
  const end=points.at(-1),axis=Math.atan2(end.v,end.u);
  for(const p of points){
    const {u,v}=p;
    p.u=u*Math.cos(axis)+v*Math.sin(axis);p.v=v*Math.cos(axis)-u*Math.sin(axis);
    p.angle-=axis;
  }
  const xs=points.map(p=>p.u),ys=points.map(p=>p.v);
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  el.innerHTML='<div class="line"><strong>Путь особи № '+fmt(id)+'</strong><span>Шаг 6 тактов</span></div>'+
    '<canvas width="860" height="276" aria-label="Записанные положения букашки"></canvas>'+
    '<div class="line"><button class="secondary" type="button" aria-label="Воспроизвести путь">'+icon('play')+'</button>'+
    '<div class="trace-control"><input aria-label="Такт записи" type="range" min="0" max="'+(trace.length-1)+'" value="0">'+
    points.map((p,i)=>i&&points[i-1].kills<p.kills?'<i style="left:'+100*i/(points.length-1)+'%"></i>':'').join('')+
    '</div></div><small></small>';
  const canvas=el.querySelector('canvas'),ctx=canvas.getContext('2d'),slider=el.querySelector('input'),button=el.querySelector('button');
  let timer=0;
  function draw(){
    const k=+slider.value,p=points[k];
    const h=canvas.clientWidth<410?390:250;
    if(canvas.height!==h)canvas.height=h;
    const pad=2*b.body.radius+86,z=Math.min(3.2,canvas.width/(right-left+pad),h/(bottom-top+pad));
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.save();
    ctx.translate(canvas.width/2,canvas.height/2);ctx.scale(z,z);ctx.translate(-(left+right)/2,-(top+bottom)/2);
    ctx.lineWidth=3/z;ctx.strokeStyle='#6be1c8';ctx.beginPath();
    for(let i=0;i<points.length;i++){
      const {u,v}=points[i];ctx.lineTo(u,v);
      const kill=i&&points[i-1].kills<points[i].kills;
      ctx.fillStyle=kill?'#ffb087':i<=k?'#96efc4':'#44666c';
      const size=(kill?6:2.6)/z;
      ctx.fillRect(u-size,v-size,2*size,2*size);
      if(i===k)ctx.stroke();
    }
    ctx.translate(p.u,p.v);b.window=p.window;Art.drawBug(ctx,b,p.tick,p.angle);ctx.restore();
    const kill=k>0&&points[k-1].kills<p.kills;
    el.querySelector('small').textContent='Такт '+fmt(p.tick)+' · энергия '+p.energy+' · тяга '+pct(p.power)+' · жертв '+p.kills+(kill?' · добыча поймана':p.window?' · атака':'');
    el.classList.toggle('caught',kill);
  }
  function stop(){
    clearInterval(timer);timer=0;button.innerHTML=icon('play');button.setAttribute('aria-label','Воспроизвести путь');
  }
  button.onclick=()=>{
    if(timer){stop();return;}
    if(+slider.value===points.length-1)slider.value=0;
    draw();button.innerHTML=icon('pause');button.setAttribute('aria-label','Приостановить запись');
    timer=setInterval(()=>{
      if(!el.isConnected||!dialog.open||+slider.value>=points.length-1){stop();return;}
      slider.value=+slider.value+1;draw();
    },160);
  };
  slider.oninput=()=>{stop();draw();};draw();
}
function showChronicle(){
  const events=Life.events(w);
  const role=[w.cycle?'Без питания':'Фототроф','Собиратель','Хищник'];
  const title=e=>({
    start:'Переход к экосистеме v5',tide:'Изменились проливы',absent:'Исчезли '+ROLES[e.role]?.toLowerCase(),
    branch:'Смена питания',majority:'Новый лидер',arrival:'Первое наблюдение',hunt:'Успешная охота',
    vision:e.eyes>e.total*.8?'Преобладает зрение':'Преобладают слепые'
  })[e.kind];
  const label=e=>e.species?e.species.name+' · '+ROLES[e.role].toLowerCase():title(e);
  modal('Летопись эволюции','<div id="logbook"><div class="log-list" aria-label="События">'+events.map((e,i)=>
    '<button data-log="'+i+'"><small>Эпоха '+fmt(e.epoch)+'</small><b>'+(e.species?dot(e.role):'')+esc(title(e))+'</b>'+
    (e.species?'<span>'+esc(label(e))+'</span>':'')+'</button>').join('')+
    '</div><div class="log-focus"></div></div>');
  const focus=$('.log-focus');
  if(!events.length){
    focus.textContent='В этом снимке пока нет сохранившихся ветвей со сменой питания. Для записи новых событий откройте экосистему v5.';
    return;
  }
  function choose(i){
    const e=events[i],s=e.species,origin=e.source;
    all('[data-log]').forEach((el,k)=>el.setAttribute('aria-pressed',String(i===k)));
    focus.innerHTML='<small>Эпоха '+fmt(e.epoch)+'</small><h3>'+esc(title(e))+'</h3>';
    if(!s){
      focus.insertAdjacentHTML('beforeend','<p>'+(e.kind==='start'?'Перенесены тела и нейросети. Началась запись местных условий, повреждений и пищевой цепочки.':
        e.kind==='tide'?'Закрыто проходов в рифах — '+e.count+'. Поток и доступ к пище могут измениться.':
        'В эту эпоху в группе нет живых особей. Новая ветвь может появиться за счёт мутаций.')+'</p>');
      return;
    }
    const cards=[origin,s].filter(Boolean);
    const brains=p=>p.genome.brain.concat(p.genome.senses||[]);
    let changes='';
    if(origin){
      const at=new Map(origin.genome.genes.map(([x,y,t])=>[x+','+y,t]));
      let replaced=0,added=0;
      for(const [x,y,t] of s.genome.genes){
        const key=x+','+y;
        if(!at.has(key))added++;else if(t!==at.get(key))replaced++;
        at.delete(key);
      }
      const initial=brains(origin),weights=brains(s);
      changes=info('Смена типа · добавлено · утрачено',[replaced,added,at.size].join(' · '))+
        info('Различающихся весов мозга',weights.filter((v,k)=>v!==initial[k]).length+' из '+weights.length);
    }
    focus.insertAdjacentHTML('beforeend','<p>'+(e.kind==='hunt'?
      'За время записи число жертв выросло с '+e.individual.trace[0][6]+' до '+e.individual.trace.at(-1)[6]+'. '+(e.individual.genome.genes.some(g=>g[2]===Life.EYE)?'У охотника есть глаза.':'Охотник обходится без глаз.'):
      e.kind==='branch'?
      'Вид сменил способ питания. Сейчас в этой ветви '+fmt(e.count)+' '+formN(e.count,'особь','особи','особей')+'.':
      ROLES[e.role]+' · у '+fmt(e.eyes)+' из '+fmt(e.total)+' есть глаза. Ведущий вид насчитывает '+fmt(e.count)+' '+formN(e.count,'особь','особи','особей')+'.')+
      '</p><div class="log-pair">'+cards.map((p,j)=>(j?icon('right'):'')+'<div><canvas width="380" height="254" aria-label="'+esc(p.name)+'"></canvas>'+
        '<b>'+esc(p.name)+'</b><small>'+role[p.role]+' · '+cells(p.genome.genes.length)+'</small></div>').join('')+
      '</div><small>'+(origin?'Основатели родительского и дочернего видов':'Основатель вида')+'</small>'+changes+
      (e.individual?.trace.length>1?'<div class="log-trace"></div>':'')+
      (w.species.has(s.id)?'<button id="log-tree" class="link">'+icon('branch')+'Открыть ветвь в древе '+icon('right')+'</button>':''));
    all('.log-pair canvas').forEach((c,j)=>{
      const p=cards[j];thumbnail(c,{id:p.id,sp:p.id,body:build(p.genome)},.9);
    });
    if($('#log-tree'))$('#log-tree').onclick=()=>showLineage(s.id);
    if($('.log-trace'))showTrace($('.log-trace'),e);
  }
  all('[data-log]').forEach((el,i)=>el.onclick=()=>choose(i));
  const first=events.findIndex(e=>e.individual?.trace.length>1||e.kind==='branch');
  choose(Math.max(0,first));
  const current=$('[data-log][aria-pressed=true]');
  current?.scrollIntoView({block:'nearest',inline:'nearest'});
}
$('#chronicle').onclick=showChronicle;
function commonOrigin(a,b) {
  const lineage=new Set();
  for(let s=a;s;s=w.species.get(s.parent))lineage.add(s.id);
  for(let s=b;s;s=w.species.get(s.parent))if(lineage.has(s.id))return s;
}
function compare(){
  const {ranked}=w.census();
  if(ranked.length<2)return toast('Для сравнения нужны два живых вида');
  let pair,score=0;
  // Compare established branches with different diets before rare single mutants.
  for(const a of ranked)for(const b of ranked){
    const weight=a.count*b.count;
    if(weight>score && b.role!==a.role && commonOrigin(a,b)) {pair=[a,b];score=weight;}
  }
  pair??=[ranked[0],ranked[1]];
  const options=ranked.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('');
  const columns=i=>'<div class="branch"><select aria-label="Вид '+(i+1)+'">'+options+'</select><div></div></div>';
  modal('Сравнение видов','<div id="origin"></div><div class="branches">'+columns(0)+columns(1)+'</div><div id="traits"></div><p class="muted">Сравниваются особи самого позднего поколения в каждом виде. Нажмите на букашку, чтобы найти её на карте.</p>');
  function draw(){
    const common=commonOrigin(...pair);
    const origin=$('#origin');
    if(common){
      origin.innerHTML='<canvas width="250" height="190"></canvas><div><small>Общий предковый вид</small><b>'+esc(common.name)+'</b><small>Эпоха '+fmt(common.origin)+' · '+cells(common.genome.genes.length)+'</small></div>';
      thumbnail(origin.querySelector('canvas'),{id:common.id,sp:common.id,body:build(common.genome)},.94,true);
    }else origin.innerHTML='<p>Виды происходят от разных основателей мира.</p>';
    all('.branch').forEach((el,i)=>{
      const s=pair[i],b=s.sample, selectEl=el.querySelector('select');
      selectEl.value=s.id;
      for(const o of selectEl.options)o.disabled=+o.value===pair[1-i].id;
      el.lastElementChild.innerHTML='<button title="Найти особь на карте" aria-label="Найти особь на карте"><canvas width="350" height="280"></canvas></button><b style="color:'+COLORS[s.role]+'">'+ROLES[s.role]+'</b><small>Поколение '+b.gen+'</small>';
      thumbnail(el.querySelector('canvas'),b,.94,true);
      el.querySelector('button').onclick=()=>{
        const live=w.bugs.find(o=>o.id===b.id)||w.bugs.find(o=>o.sp===s.id);
        dialog.close();
        if(live)select(live,true);
        else toast('За время прогона этот вид исчез');
      };
    });
    function line(name,from) {
      return '<div><strong>'+from(pair[0])+'</strong><span>'+name+'</span><strong>'+from(pair[1])+'</strong></div>';
    }
    $('#traits').innerHTML=line('Особей',s=>s.count)+line('Клеток',s=>s.sample.body.n)+
      TYPES.map((name,i)=>pair.some(s=>s.sample.body.counts[i])?line(Art.symbol(i)+name,s=>s.sample.body.counts[i]||'—'):'').join('')+
      (w.neural?line('Связей мозга',s=>connections(s.sample)):'')+
      line('Скорость',s=>s.sample.body.speed.toFixed(2))+line(w.ecology?'При полной тяге':w.balanced?'Полный ход прямо':w.neural?'Расход при 100%':'Расход за такт',s=>s.sample.body.cost.toFixed(2));
  }
  all('.branch select').forEach((el,i)=>el.onchange=()=>{
    pair[i]=ranked.find(s=>s.id===+el.value);draw();
  });
  draw();
}
$('#compare').onclick=compare;

$('#all').onclick=()=>{
  const {ranked}=w.census();
  modal('Виды в мире · '+ranked.length,'<p>Для каждого вида показан представитель самого позднего поколения. Выберите его, чтобы рассмотреть строение и родословную.</p><button id="compare-all" class="link">Сравнить виды '+icon('right')+'</button><div class="catalog"></div>');
  $('#compare-all').onclick=compare;
  showRows($('.catalog'),ranked);
};
function tab(which) {
  currentTab=which; $('#overview').hidden=which!=='overview';$('#inspect').hidden=which!=='inspect';
  all('[data-tab]').forEach(btn=>btn.classList.toggle('active',btn.dataset.tab===which));
  $('.scroll').scrollTop=0;
  document.body.classList.add('side');panel();
}
all('[data-tab]').forEach(btn=>btn.onclick=()=>tab(btn.dataset.tab));
$('#close-side').onclick=()=>document.body.classList.remove('side');
$('#mobile-stats').onclick=()=>tab('overview');
function select(b,focus=false) {
  if(w.ocean)endVision();
  selected=b;scene.selected=b?.id||0;scene.follow=!!b && focus;
  inspectedSpecies=b?w.species.get(b.sp):null;
  if(b) {
    if(focus){scene.focus(b);scene.zoom=Math.max(scene.zoom,1.65);}
    if(document.body.classList.contains('full'))expand();
    tab('inspect');
  } else tab('overview');
  dirty=true;
}
// The viewport shows a bounded number of cards. The index covers every
// species retained in the snapshot, including ancestors with no survivors.
function showLineage(startId=0){
  const world=w,{nodes,roots,living}=Life.lineages(world);
  if(!nodes.size)return toast('В мире пока нет видов');
  const role=[w.cycle?'Без питания':'Фототроф','Собиратель','Хищник'];
  let active=nodes.get(startId)||nodes.get(world.census().ranked[0]?.id)||roots[0];
  let extinct=!living||!active.living,focus=null,offset=0,zoom=1,wide=0,tall=0;
  let previous=[],unfold=new Set(),shown=[],drag=null;
  const title=v=>esc(v.species.name);
  const number=n=>fmt(n)+' '+formN(n,'особь','особи','особей');
  const children=v=>extinct?v.children:v.children.filter(o=>o.living);
  const allRoots=()=>extinct?roots:roots.filter(o=>o.living);
  const button=(v,sub='')=>'<button class="tree-result" data-find="'+v.species.id+'">'+dot(v.species.role)+
    '<span>'+title(v)+'</span><small>'+(sub||number(v.count))+'</small>'+icon('right')+'</button>';
  const treePicture=(canvas,v,scale)=>{
    const s=v.species;
    thumbnail(canvas,{id:s.id,sp:s.id,body:build(s.genome)},scale,true);
  };
  modal('Древо видов','<div id="families">'+
    '<div class="tree-controls"><span class="tree-summary">Эпоха '+fmt(world.epoch)+' · Живых видов '+fmt(living)+' из '+fmt(nodes.size)+'</span>'+
    '<label class="tree-archive"><input id="show-extinct" type="checkbox" '+(extinct?'checked':'')+'>Вымершие ветви</label>'+
    '<div class="tree-search"><input type="search" autocomplete="off" id="find-species" placeholder="Название или № вида" aria-label="Найти вид"><div id="tree-results" hidden></div></div></div>'+
    '<div class="tree-body"><div class="tree-left">'+
    '<div class="tree-nav"><button id="tree-back" class="icon" title="Назад" aria-label="Назад">'+icon('right')+'</button>'+
    '<button id="tree-home">Все линии</button><strong id="tree-scope"></strong><div class="spacer"></div>'+
    '<div id="tree-pages"><button class="icon" aria-label="Предыдущие ветви" id="prev-branches">'+icon('right')+'</button><span></span>'+
    '<button class="icon" aria-label="Следующие ветви" id="next-branches">'+icon('right')+'</button></div></div>'+
    '<div id="tree-window" tabindex="0" aria-label="Ветви видов от предков к потомкам"><div id="tree-plane"><div id="tree-chart"></div></div></div>'+
    '<div class="tree-footer"><div class="tree-key">'+ROLES.map((name,i)=>'<span>'+dot(i)+name+'</span>').join('')+
    '<span><i></i>Вымерший вид</span></div><div class="spacer"></div>'+
    '<button class="icon" id="tree-less" aria-label="Уменьшить">'+icon('minus')+'</button><button id="tree-fit" title="Вписать древо"></button>'+
    '<button class="icon" id="tree-more" aria-label="Увеличить">'+icon('plus')+'</button></div></div>'+
    '<section id="tree-details"></section></div></div>');
  const viewport=$('#tree-window'),plane=$('#tree-plane'),chart=$('#tree-chart'),details=$('#tree-details');
  const search=$('#find-species'),results=$('#tree-results');
  const pageSize=()=>Math.min(10,Math.max(viewport.clientWidth<365?2:3,Math.floor(viewport.clientWidth/155)));
  const matter=v=>v.count?number(v.count):'Вымер';
  function remember(){
    previous.push({active,focus,offset,extinct,unfold:new Set(unfold)});
    if(previous.length>100)previous.shift();
  }
  function home(){
    focus=null;offset=0;unfold.clear();previous=[];
    active=allRoots()[0];
    draw(true);
  }
  function branch(v,skip=0){
    remember();focus=v;active=v;offset=skip;unfold.clear();draw();
  }
  function find(v,save=true){
    if(!v)return;
    if(save)remember();
    if(!v.living)extinct=true;
    active=v;focus=v.parent;unfold.clear();
    const siblings=focus?children(focus):allRoots();
    offset=Math.floor(siblings.indexOf(v)/pageSize())*pageSize();
    draw();
  }
  function inspect(){
    const s=active.species;
    const kids=children(active);
    const path=new Set();
    for(let n=active;n;n=n.parent)path.add(n.species.id);
    for(const card of chart.querySelectorAll('[data-species]')){
      card.setAttribute('aria-pressed',String(+card.dataset.species===s.id));
      card.classList.toggle('ancestor',path.has(+card.dataset.species));
    }
    for(const edge of chart.querySelectorAll('[data-edge]'))edge.classList.toggle('trail',path.has(+edge.dataset.edge));
    details.innerHTML='<div class="tree-name"><div><h3>'+title(active)+'</h3><span>'+dot(s.role)+role[s.role]+' · № '+s.id+'</span></div>'+
      '<span class="tree-state '+(active.count?'alive':'')+'">'+matter(active)+'</span></div>'+
      '<canvas width="410" height="236" title="Строение основателя вида"></canvas>'+
      '<div class="tree-data">'+info('Возник в эпоху',fmt(s.origin))+info('Пик численности',fmt(Math.max(1,s.peak,active.count)))+
      info('Клеток у основателя',s.genome.genes.length)+info('Живых видов в ветви',fmt(active.living))+
      info('Всего особей в ветви',fmt(active.total))+'</div>'+
      '<div class="tree-actions">'+(active.sample?'<button class="primary" id="tree-locate">'+icon('aim')+'На карте</button>':'')+
      (kids.length?'<button class="secondary" id="tree-branch">'+icon('branch')+'Вся ветвь</button>':'')+'</div>'+
      (active.parent?'<h4>Родительский вид</h4>'+button(active.parent,matter(active.parent)):s.parent?'<p>Родительский вид не сохранился.</p>':'<h4>Вид-основатель</h4>')+
      (s.donor?'<h4>Вторая родительская ветвь</h4>'+(nodes.has(s.donor)?button(nodes.get(s.donor),matter(nodes.get(s.donor))):'<p>Вид № '+s.donor+' вышел из архива.</p>')+
        '<p class="tree-note">Численность учтена только в основной ветви.</p>':'')+
      (kids.length?'<h4>Прямые потомки · '+kids.length+'</h4><div id="tree-kids"></div>':'')+
      '<p class="tree-note">Портреты показывают основателей видов. '+(world.lastSpecies>nodes.size?
        'В снимке осталось '+fmt(nodes.size)+' из '+fmt(world.lastSpecies)+' видов. Часть вымерших ветвей уже удалена движком.':'В снимке сохранены все виды, всего '+fmt(nodes.size)+'.')+'</p>';
    treePicture(details.querySelector('canvas'),active,.88);
    if(active.sample)$('#tree-locate').onclick=()=>{
      const b=w.bugs.find(b=>b.id===active.sample.id)||w.bugs.find(b=>b.sp===s.id);
      if(!b)return toast('Вид больше не встречается в мире');
      dialog.close();select(b,true);document.body.classList.remove('side');
    };
    if(kids.length){
      $('#tree-branch').onclick=()=>branch(active);
      const list=$('#tree-kids');
      let limit=0;
      function more(){
        list.querySelector('.link')?.remove();
        list.insertAdjacentHTML('beforeend',kids.slice(limit,limit+24).map(v=>button(v,matter(v))).join(''));
        limit+=24;
        if(limit<kids.length){
          list.insertAdjacentHTML('beforeend','<button class="link">Ещё потомки</button>');
          list.querySelector('.link').onclick=more;
        }
      }
      more();
    }
    details.scrollTop=0;
  }
  function scale(value,anchor){
    const vw=viewport.clientWidth,vh=viewport.clientHeight;
    const x=anchor?.x??vw/2,y=anchor?.y??vh/2;
    const oldX=(viewport.scrollLeft+x-chart.offsetLeft)/zoom,oldY=(viewport.scrollTop+y-chart.offsetTop)/zoom;
    zoom=clamp(value,.28,2.25);
    plane.style.width=Math.max(vw,wide*zoom)+'px';plane.style.height=Math.max(vh,tall*zoom)+'px';
    chart.style.left=Math.max(0,(vw-wide*zoom)/2)+'px';chart.style.top=Math.max(0,(vh-tall*zoom)/2)+'px';
    chart.style.transform='scale('+zoom+')';
    $('#tree-fit').textContent=Math.round(zoom*100)+'%';
    viewport.scrollLeft=oldX*zoom+chart.offsetLeft-x;
    viewport.scrollTop=oldY*zoom+chart.offsetTop-y;
  }
  function fit(){
    scale(Math.min(viewport.clientWidth/wide,viewport.clientHeight/tall,1.12));
    viewport.scrollTop=0;viewport.scrollLeft=0;
  }
  function draw(pick=false){
    $('#show-extinct').checked=extinct;
    $('#tree-back').disabled=!previous.length;
    $('#tree-scope').textContent=focus?' / '+focus.species.name:'';
    const cols=pageSize(),forest=allRoots();
    const first=focus?children(focus):forest;
    offset=clamp(offset,0,Math.max(0,first.length-1));
    const page=first.slice(offset,offset+cols);
    $('#tree-pages').hidden=first.length<=cols&&!offset;
    $('#tree-pages span').textContent=(offset+1)+'–'+(offset+page.length)+' из '+first.length;
    $('#prev-branches').disabled=!offset;$('#next-branches').disabled=offset+page.length>=first.length;
    const pitch=174,height=166,cardH=103,margin=14;
    const edges=[],cards=[],pills=[];
    shown=[];let maxY=0;
    function arrange(group,budget,level,x,parent){
      // Divide the available width between branches. Give unused columns
      // back to the branches that actually have multiple descendants.
      const widths=group.map(()=>1);
      const capacities=group.map(v=>{
        let kids=children(v),n=v;
        while(kids.length===1){n=kids[0];kids=children(n)}
        return Math.max(1,kids.length);
      });
      for(let free=budget-group.length;free>0;free--){
        let best=-1;
        widths.forEach((v,i)=>{if(v<capacities[i]&&(best<0||v<widths[best]))best=i});
        if(best<0)break;
        widths[best]++;
      }
      let at=x+(budget-sum(widths))*.5;
      for(let i=0;i<group.length;i++){
        add(group[i],widths[i],level,at,parent);at+=widths[i];
      }
    }
    function add(v,budget,level,x,parent,chain=0){
      const s=v.species,cx=(x+budget/2)*pitch,top=margin+level*height;
      const coords={x:cx,y:top+cardH,id:s.id};
      if(parent){
        const mid=(parent.y+top)/2;
        const path=parent.x===cx?'M'+cx+' '+parent.y+'V'+top:
          'M'+parent.x+' '+parent.y+'V'+(mid-8)+'Q'+parent.x+' '+mid+' '+(parent.x+Math.sign(cx-parent.x)*8)+' '+mid+
          'H'+(cx-Math.sign(cx-parent.x)*8)+'Q'+cx+' '+mid+' '+cx+' '+(mid+8)+'V'+top;
        edges.push('<path data-edge="'+s.id+'" d="'+path+'"/>');
        if(chain)pills.push('<button data-chain="'+parent.id+'" style="left:'+cx+'px;top:'+mid+'px">+ '+chain+' '+formN(chain,'предок','предка','предков')+'</button>');
      }
      shown.push(v);maxY=Math.max(maxY,coords.y);
      cards.push('<button data-species="'+s.id+'" class="tree-card '+(v.count?'':'gone')+'" style="left:'+cx+'px;top:'+top+'px;--kind:'+COLORS[s.role]+'" title="'+title(v)+' · № '+s.id+'">'+
        '<span class="tree-card-head">'+dot(s.role)+'<strong>'+title(v)+'</strong></span>'+
        '<canvas width="232" height="98"></canvas><span class="tree-card-bottom"><span>Эп. '+fmt(s.origin)+'</span><b>'+matter(v)+'</b></span></button>');
      const kids=focus===v?page:children(v);
      if(!kids.length)return;
      const take=level>=7?0:Math.min(budget,kids.length);
      if(take===1&&kids.length===1&&focus!==v&&!unfold.has(s.id)){
        let next=kids[0],n=0;
        while(!next.count&&next!==active&&children(next).length===1){
          next=children(next)[0];n++;
        }
        add(next,budget,level+1,x,coords,n);return;
      }
      if(take)arrange(kids.slice(0,take),budget,level+1,x,coords);
      if(take<kids.length){
        pills.push('<button data-expand="'+s.id+'" data-offset="'+take+'" style="left:'+cx+'px;top:'+(coords.y+17)+'px">'+
          (take?'Ещё '+(kids.length-take):'Раскрыть · '+kids.length)+' →</button>');
        maxY=Math.max(maxY,coords.y+32);
      }
    }
    if(focus)add(focus,cols,0,0,null);
    else arrange(page,cols,0,0,null);
    wide=pitch*cols;tall=maxY+margin;
    chart.style.width=wide+'px';chart.style.height=tall+'px';
    chart.innerHTML='<svg width="'+wide+'" height="'+tall+'" aria-hidden="true">'+edges.join('')+'</svg>'+cards.join('')+pills.join('');
    if(pick||!shown.includes(active))active=shown.find(v=>v.count)||shown[0];
    chart.querySelectorAll('canvas').forEach((el,i)=>treePicture(el,shown[i],.94));
    fit();
    if(zoom<.72){
      scale(Math.min(.78,viewport.clientWidth/wide));
      chart.querySelector('[data-species="'+active.species.id+'"]')?.scrollIntoView({block:'center',inline:'center'});
    }
    inspect();
  }
  chart.onclick=e=>{
    const el=e.target.closest('button');
    if(!el)return;
    if(el.dataset.species){active=nodes.get(+el.dataset.species);inspect()}
    if(el.dataset.expand)branch(nodes.get(+el.dataset.expand),+el.dataset.offset);
    if(el.dataset.chain){
      remember();
      let n=nodes.get(+el.dataset.chain);
      // One click reveals the entire compressed chain up to the next fork.
      do{
        unfold.add(n.species.id);n=children(n)[0];
      }while(n&&!n.count&&children(n).length===1);
      draw();
    }
  };
  $('#tree-home').onclick=home;
  $('#tree-back').onclick=()=>{
    if(!previous.length)return;
    ({active,focus,offset,extinct,unfold}=previous.pop());draw();
  };
  $('#prev-branches').onclick=()=>{remember();offset=Math.max(0,offset-pageSize());draw(true)};
  $('#next-branches').onclick=()=>{remember();offset+=pageSize();draw(true)};
  $('#show-extinct').onchange=e=>{extinct=e.target.checked;home()};
  $('#tree-fit').onclick=fit;
  $('#tree-more').onclick=()=>scale(zoom*1.25);
  $('#tree-less').onclick=()=>scale(zoom/1.25);
  viewport.onwheel=e=>{
    if(!e.ctrlKey&&!e.metaKey)return;
    e.preventDefault();
    const b=viewport.getBoundingClientRect();
    scale(zoom*Math.exp(-e.deltaY*.008),{x:e.clientX-b.left,y:e.clientY-b.top});
  };
  viewport.onpointerdown=e=>{
    if(e.pointerType!=='mouse'||e.target.closest('button'))return;
    viewport.setPointerCapture(e.pointerId);
    drag={x:e.clientX+viewport.scrollLeft,y:e.clientY+viewport.scrollTop};
  };
  viewport.onpointermove=e=>{if(drag){viewport.scrollLeft=drag.x-e.clientX;viewport.scrollTop=drag.y-e.clientY}};
  viewport.onlostpointercapture=()=>drag=null;
  function showResults(){
    const q=search.value.trim().toLowerCase().replace(/^№\s*/,'');
    if(!q){results.hidden=true;return}
    const matches=[...nodes.values()].filter(v=>v.species.name.toLowerCase().includes(q)||String(v.species.id)===q)
      .sort((a,b)=>b.count-a.count||b.total-a.total||b.species.id-a.species.id);
    results.hidden=false;
    results.innerHTML=matches.slice(0,40).map(v=>button(v,'№ '+v.species.id+' · '+matter(v))).join('')||
      '<p>Такого вида в снимке нет</p>';
  }
  search.oninput=search.onfocus=showResults;
  search.onkeydown=e=>{
    if(e.key==='Escape'&&!results.hidden){e.preventDefault();results.hidden=true}
    if(e.key==='Enter'){e.preventDefault();results.querySelector('button')?.click()}
  };
  $('#families').onclick=e=>{
    const go=e.target.closest('[data-find]');
    if(go){
      results.hidden=true;search.value='';find(nodes.get(+go.dataset.find));
    }else if(!e.target.closest('.tree-search'))results.hidden=true;
  };
  if(startId&&nodes.has(startId))find(active,false);else draw();
  let size=viewport.clientWidth+'x'+viewport.clientHeight;
  const resize=new ResizeObserver(()=>{
    if(!viewport.isConnected||!dialog.open){resize.disconnect();return}
    const next=viewport.clientWidth+'x'+viewport.clientHeight;
    if(size!==next){size=next;draw()}
  });
  resize.observe(viewport);
  dialog.addEventListener('close',()=>resize.disconnect(),{once:true});
}
$('#lineage').onclick=()=>showLineage();

function ancestry() {
  const list=[];
  for(let s=inspectedSpecies;s;s=w.species.get(s.parent))list.push(s);
  // Keep the entire lineage reachable without allocating thousands of canvases.
  const size=32,lastPage=Math.floor((list.length-1)/size);
  function show(page){
    const start=page*size,rows=list.slice(start,start+size);
    const pager=lastPage?'<div class="line ancestors"><button id="recent" class="secondary" aria-label="Ближе к выбранному виду">←</button>'+
      '<span>'+fmt(start+1)+'–'+fmt(start+rows.length)+' из '+fmt(list.length)+'</span>'+
      '<button id="older" class="secondary" aria-label="К более ранним предкам">→</button>'+
      '<button id="jump" class="link">'+(page===lastPage?'К виду':list.at(-1).parent?'К началу':'К основателю')+'</button></div>':'';
    modal('Происхождение вида','<p>От выбранного вида к его предкам. Изображено строение первой особи каждого вида.</p>'+pager+
      rows.map(s=>'<div class="ancestry"><canvas width="170" height="170"></canvas><div>'+dot(s.role)+' &nbsp;'+esc(s.name)+'<small>Эпоха '+fmt(s.origin)+' · '+cells(s.genome.genes.length)+'<br>Пик численности — '+s.peak+'</small></div></div>').join(''));
    if(lastPage){
      $('#recent').disabled=!page;$('#older').disabled=page===lastPage;
      $('#recent').onclick=()=>show(page-1);$('#older').onclick=()=>show(page+1);
      $('#jump').onclick=()=>show(page===lastPage?0:lastPage);
    }
    all('.ancestry canvas').forEach((c,i)=>{
      const s=rows[i];thumbnail(c,{id:s.id,sp:s.id,body:build(s.genome)},.92,true);
    });
  }
  show(0);
}
const parentColors=['#60edd0','#ffb96a','#f192fa'];
function showPairs(){
  const {crosses,outcrosses,divisions}=w.stats,records=w.families.slice().reverse();
  const tile=(key,value)=>'<div><strong>'+fmt(value)+'</strong><span>'+key+'</span></div>';
  modal('Скрещивания','<section id="inheritance"><div class="family-totals">'+
    tile('От двух родителей',crosses)+tile('Из них между видами',outcrosses)+tile('Делением',divisions)+'</div>'+
    (records.length?'<div class="birth-picker"><label for="birth">Последние семьи</label><select id="birth">'+
      records.map((f,i)=>'<option value="'+i+'">'+fmt(f.epoch)+' · '+esc(f.a.name)+' × '+esc(f.b.name)+' → № '+f.child.id+'</option>').join('')+
      '</select></div><div id="trio"></div><div id="heredity"></div>':
      '<p>Здесь появятся первые семьи. Сейчас '+(w.settings.reproduction==='divide'?'включено только деление. Изменить режим можно в настройках мира.':'потомков от двух родителей ещё нет.')+'</p>')+
    '<details><summary>Как выбирается пара</summary><p>Оба родителя должны быть старше 130 тактов и дать сигнал к размножению. Каждый копит 112% стоимости своего тела. Из соседей в радиусе двух тел и ещё 44 единиц выбирается ближайший совместимый партнёр. Прямые родители, дети, братья и сёстры исключены.</p>'+
    '<p>Для разных видов нужно совпадение не менее 45% позиций и типов клеток относительно ядра. Каждый родитель платит половину стоимости тела потомка. Для деления нужно накопить 148%. В настройках можно включить только один способ.</p></details></section>');
  if(!records.length)return;
  const picker=$('#birth');
  // Open on a recent between-species example when one is available.
  picker.selectedIndex=Math.max(0,records.findIndex(f=>f.a.sp!==f.b.sp&&f.origins.includes(0)&&f.origins.includes(1)));
  function render(){
    const f=records[+picker.value],members=[f.a,f.b,f.child];
    $('#trio').innerHTML=members.map((b,i)=>{
      const live=w.bugs.some(v=>v.id===b.id),known=w.species.has(b.sp)||w.archive.some(v=>v[0]===b.sp);
      return '<article style="--source:'+(i===2?'#ecf6f7':parentColors[i])+'"><h3>'+['Родитель А','Родитель Б','Потомок'][i]+'</h3>'+
        '<canvas width="410" height="297"></canvas><button class="link" data-kind="'+b.sp+'" '+(known?'':'disabled')+' title="Открыть в древе видов">'+esc(b.name)+'</button>'+
        '<small>№ '+b.id+' · '+cells(b.genome.genes.length)+'</small>'+
        (live?'<button class="link" data-follow="'+b.id+'">'+icon('aim')+'На карте</button>':'<small>Погибла</small>')+'</article>';
    }).join('');
    for(const [i,b] of members.entries()){
      const markers=i===2?f.origins.map(n=>parentColors[n]):null;
      thumbnail(all('#trio canvas')[i],{id:b.id,sp:b.sp,body:build(b.genome)},.84,false,-1,markers);
    }
    const marks=f.neurons.map((n,i)=>'<i style="background:'+parentColors[n]+'" title="'+
      (i<5?'Память '+(i+1):i===9?'Размножение':Life.BRAIN.ACTIONS[i-5])+' · родитель '+(n?'Б':'А')+'"></i>').join('');
    $('#heredity').innerHTML='<div class="inherit-key">'+
      ['А','Б','Мутация'].map((name,i)=>{const count=f.origins.filter(n=>n===i).length;
        return i===2&&!count?'':'<span style="color:'+parentColors[i]+'">● '+name+' · '+cells(count)+'</span>';}).join('')+'</div>'+
      '<div class="inherit-rows"><strong>Нейроны</strong><div>'+marks+'</div><span>А × '+f.rows[0]+' · Б × '+f.rows[1]+'</span></div>'+
      '<p>Точки на потомке показывают источник клеток. Ядро общее. Первые пять полосок показывают нейроны памяти, остальные пять — команды. '+
        (f.mutated?'После скрещивания сработала мутация. Полоски показывают наследование до неё.':'В этот раз мутации не было.')+'</p>';
    for(const el of all('#trio [data-kind]'))el.onclick=()=>showLineage(+el.dataset.kind);
    for(const el of all('#trio [data-follow]'))el.onclick=()=>{
      dialog.close();select(w.bugs.find(b=>b.id===+el.dataset.follow),true);document.body.classList.remove('side');
    };
  }
  picker.onchange=render;render();
}
$('#pairs').onclick=showPairs;
function massChart(){
  const m=Life.mineralBudget(w);
  const parts=Art.reservoirs.map(([k,label,color])=>{
    const value=m[k],share=m.total?value/m.total:0;
    return {color,label,value,share};
  });
  return (w.highPower?'<p><b>Повышенная мощность.</b> Жгутики и повороты вдвое быстрее, клыки бьют вдвое сильнее. При той же команде каждое действие стоит вчетверо дороже. В покое букашка тратит вдвое меньше. Планктон и побеги водорослей встречаются реже и дают вдвое больше энергии.</p>':'')+
    '<div class="mass"><div class="mass-head"><b>Запас вещества</b><span>'+amount(m.total)+' ед.</span></div>'+
    '<div class="mass-bar">'+parts.map(v=>'<i style="width:'+100*v.share+'%;background:'+v.color+'"></i>').join('')+'</div>'+
    '<div class="mass-list">'+parts.map(v=>'<div title="'+amount(v.share*100)+'%"><i style="background:'+v.color+'"></i>'+v.label+'<b>'+amount(v.value)+'</b></div>').join('')+'</div></div>'+
    '<p>Свет даёт энергию водорослям и планктону. С пищей вещество попадает в тела букашек. Отходы и несъеденные остатки образуют детрит, который постепенно возвращает минералы в воду.</p>';
}
function showWeather(){
  const {year,phase,remaining}=Life.calendar(w),current=Life.SEASONS[phase];
  const layers=w.cycle?{forage:['Корм','Нет','3 ед. и более'],algae:['Водоросли','Нет','2 ед. и более'],
    carrion:['Останки','Нет','1 ед. и более'],detritus:['Детрит','Нет','1 ед. и более'],
    stock:['Минералы','Нет','4 ед. и более'],light:['Свет','Темно','Светло']}:w.steady?{stock:['Минералы','Истощено','Полный запас'],forage:['Корм','Нет','Много'],light:['Свет','Темно','Светло']}:{oxygen:['Кислород','Мало','Много'],bloom:['Цветение','Слабое','Сильное'],
    flow:['Течение','Штиль','Быстрое'],light:['Свет','Темно','Светло']};
  if(w.cycle&&!w.steady)Object.assign(layers,{oxygen:['Кислород','Мало','Много'],bloom:['Цветение','Слабое','Сильное'],flow:['Течение','Штиль','Быстрое']});
  let key=Object.hasOwn(layers,scene.layers.water)?scene.layers.water:w.cycle?'algae':w.steady?(w.roaming?'forage':'stock'):w.famine>.55?'light':'oxygen';
  const samples=w.history.filter(h=>h.epoch>=Math.max(Math.floor(w.climateStart/EPOCH),w.epoch-Life.YEAR));
  const low=samples.reduce((min,h)=>!min||sum(h.counts)<sum(min.counts)?h:min,null);
  const recent=w.conditions.at(-1);
  const point={x:Life.wrap(scene.x,w.W),y:Life.wrap(scene.y,w.H)};
  modal(w.cycle?'Круговорот веществ':w.steady?'Карта ресурсов':'Карта условий','<section id="weather-map">'+
    (w.cycle?massChart():'')+(w.cycle&&w.steady?'':w.steady?'<p>Листья делят местный запас минералов. '+(w.roaming?'Золотые точки показывают, где появляется планктон. Корм остаётся на пути скопления около десяти эпох. ':w.metabolism?'Планктон растёт пятнами. Глаза и жгутики требуют больше энергии, чем дают листья. ':'На истощённых участках прирост энергии замедляется. ')+'Слой «Корм» показывает доступные частицы и останки.</p>':'<div class="quarters">'+
    Life.SEASONS.map(([s],i)=>'<span class="'+(phase===i?'now':'')+'">'+s+'</span>').join('')+'</div>'+
    '<p>'+(current?'<b>Год '+fmt(year)+' · до смены сезона '+remaining+' '+formN(remaining,'эпоха','эпохи','эпох')+'.</b> '+
      (w.famine>.55?'Голод. Ищи светлые участки, где ещё растёт планктон.':current[1]):'Сезоны выключены. Обитатели продолжают менять состав воды.')+'</p>')+
    '<div class="water-tabs">'+Object.entries(layers).map(([v,[s]])=>'<button data-water="'+v+'">'+s+'</button>').join('')+'</div>'+
    '<div class="water-grid"><div><canvas width="960" height="640" aria-label="Выберите участок воды"></canvas><div id="water-scale"></div></div>'+
    '<div><h3>В точке на карте</h3><div id="readings"></div><p>Нажми на карту, чтобы выбрать участок. Белые точки — живые особи.</p>'+
    '<label class="switch">Слой на поле<input id="overlay" type="checkbox" '+(scene.layers.water?'checked':'')+'></label>'+
    '<button class="primary" id="visit-water">'+icon('aim')+'Перейти</button></div></div>'+
    '<div id="water-history"><h3>Условия · '+Math.max(0,w.conditions.length-1)+' '+formN(w.conditions.length-1,'эпоха','эпохи','эпох')+'</h3>'+
    (low?'<div class="water-numbers"><span>Минимум в эпоху '+fmt(low.epoch)+' <b>'+fmt(sum(low.counts))+'</b></span>'+
      '<span>Сейчас <b>'+fmt(w.bugs.length)+'</b></span>'+
      (recent?.eligible?'<span title="Доля особей с тягой выше 95% во всех 16 последних замерах">Постоянный полный ход <b>'+pct(recent.constant/recent.eligible)+'</b></span>':'')+'</div>':'')+
    '<canvas width="1400" height="104"></canvas><div class="history-key"><span>Вода с кислородом ниже 40%</span><span>Букашки с запасом сил ниже 40%</span></div></div></section>');
  const map=$('.water-grid canvas'),ctx=map.getContext('2d');
  function draw(){
    for(const el of all('[data-water]'))el.setAttribute('aria-pressed',String(key===el.dataset.water));
    Art.waterMap(ctx,w,key);
    ctx.save();ctx.scale(map.width/w.W,map.height/w.H);
    const unit=w.W/map.width;
    ctx.fillStyle='#edffffa8';
    for(const b of w.bugs)ctx.fillRect(b.x-unit,b.y-unit,2.4*unit,2.4*unit);
    ctx.beginPath();ctx.arc(point.x,point.y,13*unit,0,TAU);
    for(const [color,width] of [['#09232a',8],['white',4]]){
      ctx.strokeStyle=color;ctx.lineWidth=width*unit;ctx.stroke();
    }
    ctx.restore();
    const p=w.patches[Life.index(point.x,point.y,w.NX)];
    $('#readings').innerHTML=w.cycle?
      [['stock','Минералы'],['algae','Водоросли'],['plankton','Планктон'],['carrion','Останки'],['detritus','Детрит']].map(([k,s])=>info(s,amount(Art.tileMass(p,k)))).join('')+
        info('Свет',pct(clamp(p.light*w.settings.sun/100,0,1)))+
        (w.steady?'':info('Кислород',pct(p.oxygen))+info('Цветение',pct(p.bloom))+info('Сила течения',pct(p.flow))):
      (w.steady?info('Частиц пищи',p.items.filter(o=>!o.rich).length)+info('Останков',p.items.filter(o=>o.rich).length):
      info('Кислород',pct(p.oxygen))+info('Цветение',pct(p.bloom))+info('Сила течения',pct(p.flow)))+info('Свет',pct(clamp(p.light*w.settings.sun/100,0,1)))+info('Минералы',pct(p.stock));
    const gradient=Art.waterColors[key].map(c=>'rgb('+c.join(',')+')').join(',');
    $('#water-scale').innerHTML=layers[key][1]+'<i style="background:linear-gradient(to right,'+gradient+')"></i>'+layers[key][2];
  }
  for(const el of all('[data-water]'))el.onclick=()=>{key=el.dataset.water;draw();};
  map.onclick=e=>{
    const r=map.getBoundingClientRect();
    point.x=clamp((e.clientX-r.left)/r.width*w.W,0,w.W-.001);
    point.y=clamp((e.clientY-r.top)/r.height*w.H,0,w.H-.001);
    draw();
  };
  $('#visit-water').onclick=()=>{
    scene.layers.water=$('#overlay').checked?key:null;
    dialog.close();select(null);scene.focus(point);scene.zoom=Math.max(.85,scene.zoom);
    document.body.classList.remove('side');lastAtlas=0;panel();
  };
  draw();
  const chart=$('#water-history canvas'),g=chart.getContext('2d'),n=w.conditions.length;
  $('#water-history').hidden=w.steady||n<2;
  if(w.steady)return;
  for(const [k,color] of [['low','#f19e7f'],['spent','#72ddf0']]){
    g.strokeStyle=color;g.lineWidth=3.5;g.beginPath();
    w.conditions.forEach((v,i)=>g.lineTo(i*chart.width/(n-1),chart.height-3-v[k]*(chart.height-6)));
    g.stroke();
  }
}
$('#weather').onclick=showWeather;
function cameraZone(){
  const x=Life.wrap(scene.x,w.W),y=Life.wrap(scene.y,w.H);
  return w.patches[Life.index(x,y,w.NX)].zone;
}
function visitBiome(id){
  const dist=p=>Life.delta(p.x-scene.x,w.W)**2+Life.delta(p.y-scene.y,w.H)**2;
  const centre=w.centres.filter(p=>p.id===id).sort((a,b)=>dist(a)-dist(b))[0];
  let target=centre,best=Infinity;
  for(let i=0;i<w.N;i++)if(w.patches[i].zone===id){
    const x=(i%w.NX+.5)*Life.TILE,y=(Math.floor(i/w.NX)+.5)*Life.TILE;
    const d=(x-centre.x)**2+(y-centre.y)**2;
    if(d<best&&!Life.solid(w,x,y,10)){target={x,y};best=d;}
  }
  dialog.close();select(null);scene.focus(target);scene.zoom=1.05;
  document.body.classList.remove('side');lastAtlas=0;panel();
}
function showBiomes(){
  if(!w.ocean)return;
  const rows=Life.regions(w);
  const dec=n=>n.toFixed(1).replace('.',',');
  modal('Биомы · эпоха '+fmt(w.epoch),'<div id="biome-report">'+
    '<p>Нажми на биом, чтобы перейти к нему. Линии показывают численность за последние '+Math.max(0,w.epoch-(w.zones[0]?.epoch??w.epoch))+' эпох.</p>'+
    '<div class="guilds">'+ROLES.map((name,i)=>'<span>'+dot(i)+name+'</span>').join('')+'</div>'+
    '<div id="habitats">'+Life.BIOMES.map((zone,i)=>{
      const r=rows[i];
      return '<button data-zone="'+i+'" style="--zone:'+zone.color+'"><span class="line"><strong>'+zone.name+'</strong><b>'+fmt(r.pop)+'</b></span>'+
        '<span class="biome-desc">'+zone.description+'</span><canvas width="540" height="74"></canvas>'+
        '<span class="guilds">'+r.counts.map((n,k)=>'<span>'+dot(k)+fmt(n)+'</span>').join('')+'</span>'+
        '<span class="eco-values">Видов '+r.species+' · Поколение '+fmt(r.gen)+'<br>Клеток '+(r.pop?dec(r.cells/r.pop):'—')+' · Глаз '+(r.pop?dec(r.eyes/r.pop):'—')+' в среднем<br>Ночная чувствительность '+(r.eyes?pct(r.night/r.eyes):'—')+'</span></button>';
    }).join('')+'</div></div>');
  all('[data-zone]').forEach((el,i)=>{
    const history=w.zones.map(z=>z.pop[i]),max=Math.max(...history,1);
    const canvas=el.querySelector('canvas'),ctx=canvas.getContext('2d');
    ctx.strokeStyle=Life.BIOMES[i].color;ctx.lineWidth=3;ctx.lineJoin='round';
    ctx.beginPath();
    history.forEach((v,j)=>ctx.lineTo(j*540/Math.max(1,history.length-1),69-v/max*63));
    ctx.stroke();ctx.lineTo(540,74);ctx.lineTo(0,74);ctx.closePath();
    ctx.fillStyle=ctx.strokeStyle+'20';ctx.fill();
    el.onclick=()=>visitBiome(i);
  });
}
$('#zones').onclick=$('#region-stats').onclick=showBiomes;
let stripKey='';
function endVision(){
  if(!w.ocean)return;
  scene.layers.sight=false;$('#vision').setAttribute('aria-pressed','false');
  $('#retina').hidden=true;dirty=true;
}
function startVision(b){
  if(!w.ocean)return;
  scene.eyeNumber=0;scene.rayNumber=-1;
  if(!b||!w.bugs.includes(b)){
    // Sample a few nearby views. An eye can be entirely inside the body.
    const nearby=[],zone=cameraZone();
    for(const o of w.bugs)if(o.body.eyes.length){
      const d=Math.hypot(Life.delta(o.x-scene.x,w.W),Life.delta(o.y-scene.y,w.H));
      nearby.push({o,d:d+(w.patches[Life.index(o.x,o.y,w.NX)].zone===zone?0:280)});
    }
    let best=-Infinity;
    for(const {o,d} of nearby.sort((a,b)=>a.d-b.d).slice(0,24)){
      w.see(o).forEach(({rays},i)=>{
        const open=rays.filter(r=>!r.own&&r.d>20);
        const hits=new Set(open.filter(r=>r.type>=0).map(r=>r.type));
        const score=open.length*7+sum(open.map(r=>r.d))*.06+hits.size*22-d*.08;
        if(score>best){best=score;b=o;scene.eyeNumber=i;}
      });
    }
  }
  if(!b||!w.bugs.includes(b))return toast('В мире нет живых особей с глазами');
  select(b,true);scene.layers.sight=true;
  scene.zoom=clamp(Math.min(scene.w,scene.h*.78)/(2*(b.body.radius+b.body.sight)),.65,2.55);
  $('#vision').setAttribute('aria-pressed','true');
  // Reveal the strip only once the selected eye's first frame is ready.
  $('#retina').hidden=true;
  document.body.classList.remove('side');stripKey='';panel();
}
$('#vision').onclick=()=>scene.layers.sight?endVision():startVision(selected);
$('#vision-close').onclick=endVision;
$('#next-eye').onclick=()=>{scene.eyeNumber=(scene.eyeNumber+1)%Math.max(1,scene.retina.length);scene.rayNumber=-1;dirty=true;};
function opticsPanel(){
  const zone=Life.BIOMES[cameraZone()];
  if($('#zones span').textContent!==zone.name){
    $('#zones span').textContent=zone.name;$('#zones i').style.background=zone.color;
  }
  if(!scene.layers.sight)return;
  if(!selected||!scene.poses.has(selected.id)){endVision();return;}
  $('#retina').hidden=false;
  if(scene.eyeNumber>=scene.retina.length){scene.eyeNumber=0;scene.rayNumber=-1;}
  const {eyeNumber,rayNumber}=scene;
  const eye=scene.retina[eyeNumber]||scene.retina[0];
  const next=$('#next-eye'),strip=$('#ray-strip'),note=$('#retina small');
  $('#retina strong').textContent=inspectedSpecies.name;
  next.hidden=!eye;
  if(!eye){
    strip.replaceChildren();stripKey='';
    note.textContent=w.ecology?(selected.body.eyes.length?'Повреждённые глаза восстанавливаются.':'Глаз нет. Работают местные чувства.'):'Глаз нет. Доступны свет, энергия и касание.';return;
  }
  next.disabled=scene.retina.length<2;
  next.textContent='Глаз '+(eyeNumber+1)+' / '+scene.retina.length+(next.disabled?'':' →');
  const key=selected.id+'-'+eyeNumber+'-'+eye.eye.cell+'-'+eye.rays.length;
  if(key!==stripKey){
    stripKey=key;
    strip.innerHTML=eye.rays.map((_,j)=>'<button data-ray="'+j+'"></button>').join('');
    for(const button of strip.children)button.onclick=()=>{
      const i=+button.dataset.ray;scene.rayNumber=scene.rayNumber===i?-1:i;dirty=true;
    };
  }
  const names=[...TYPES,'Пища','Камень'];
  if(w.cycle)names[Life.LEAF]='Водоросли';
  const label=r=>r.own?'Своё тело':names[r.type]||'Чистая вода';
  eye.rays.forEach((r,j)=>{
    const btn=strip.children[j];
    btn.title='Луч '+(j+1)+' · '+label(r)+' · '+Math.round(r.d)+' ед.';
    btn.setAttribute('aria-label',btn.title);
    btn.style.background=r.own?'#64717e':Life.OPTIC_COLORS[r.type]||'#234048';
    btn.setAttribute('aria-pressed',String(j===rayNumber));
  });
  const hit=eye.rays[rayNumber];
  note.textContent=hit?'Луч '+(rayNumber+1)+' · '+label(hit)+' · '+Math.round(hit.d)+' ед.'+
    (hit.type<0||hit.own?'':hit.approach>.02?' · ближе':hit.approach<-.02?' · дальше':' · рядом'):
    Math.round(eye.eye.fov)+'° · до '+Math.round(eye.range)+' ед. · '+eye.rays.length+' лучей';
}

const pct=n=>Math.round(n*100)+'%';
function reactionDialog(){
  if(!w.neural)return;
  const labels=['Собиратель поворачивает к пище','Хищник поворачивает к особи без клыков','Собиратель отворачивает от особи с клыками'];
  const bar=(label,r)=>{
    const proportion=r.total?r.passed/r.total:0;
    const percent=(100*proportion).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%';
    return '<div class="trial"><span>'+label+'</span><i><em style="width:'+100*proportion+'%"></em></i>'+
      '<span>'+(r.total?fmt(r.passed)+' из '+fmt(r.total):'Нет особей')+'</span><b>'+(r.total?percent:'—')+'</b></div>';
  };
  modal('Проверка реакций','<div id="trials"><p>Для каждой букашки сеть дважды выбирает поворот. Сначала объект слева, затем справа. Учитываем особей, которые повернули в указанную сторону оба раза.</p>'+
    Life.reactions(w.bugs).map((r,i)=>'<section><h3>'+labels[i]+'</h3>'+
      (w.baseline?bar('Старт',w.baseline[i]):'')+bar('Эпоха '+fmt(w.epoch),r)+'</section>').join('')+
    '<p class="muted">Условия одинаковые. Объект под углом 45° на расстоянии 60% радиуса обзора, свет и энергия на 50%, память пуста. Проверяем только первый поворот. Мир остаётся без изменений.</p></div>');
}
$('#reactions').onclick=reactionDialog;
function turnLabel(n){
  return Math.abs(n)<.005?'Прямо':(n<0?'← ':'→ ')+pct(Math.abs(n));
}
function actionLabel(b,i){
  const out=b.mind.output;
  if(!b.mind.last)return '—';
  if(!i)return turnLabel(out[0]);
  if(i<3)return pct(Math.max(0,out[i]));
  return out[i]>0?'Да':'Нет';
}
function actionHint(b,i){
  const out=b.mind.output;
  if(!b.mind.last)return 'Особь ещё не успела принять первое решение.';
  if(!i)return w.ecology?'Сеть задаёт направление руля. Поворот тела также зависит от расположения и состояния жгутиков.':'Знак задаёт направление поворота, величина — долю максимальной скорости поворота.';
  if(i<3)return 'Тормоз вычитается из тяги. Итоговая мощность движения — '+pct(Life.throttle(out))+'.';
  if(i===3){
    if(!b.body.cutting)return 'У этой особи нет открытого клыка. Сигнал укуса не действует.';
    if(w.ecology)return b.window?'До конца атаки осталось тактов — '+b.window+'. Укус расходует энергию даже при промахе.':
      b.cool?'Идёт восстановление. До новой попытки осталось тактов — '+b.cool+'.':'Положительный сигнал начинает короткую атаку. При постоянном сигнале окно атаки сокращается.';
    if(out[3]<=0)return 'Сеть запретила укус даже при касании клыком.';
    return b.cool?'Укус разрешён. До следующей попытки осталось тактов — '+b.cool+'.':'Укус разрешён при контакте клыка с добычей.';
  }
  if(w.climate&&w.settings.reproduction!=='divide'){
    if(out[4]<=0)return 'Сеть отклонила размножение.';
    return 'Сеть готова к размножению. Нужны возраст от 131 такта, энергия от '+Math.ceil(1.12*b.body.birth)+
      ' и подходящий партнёр рядом.'+(w.settings.reproduction==='mixed'?' Без пары можно делиться при энергии от '+Math.ceil(1.48*b.body.birth)+'.':'');
  }
  if(out[4]<=0)return 'Сеть отклонила деление, даже если энергии достаточно.';
  return 'Деление разрешено. Нужны возраст от 131 такта, энергия от '+Math.ceil(1.48*b.body.birth)+' и место в популяции.';
}
function brainDialog(b){
  const {SENSORS,HIDDEN,MEMORY,WIDTH,UNIT,DECISION}=Life.BRAIN;
  const ACTIONS=Life.BRAIN.ACTIONS.slice();
  if(w.climate)ACTIONS[4]='Потомство';
  const {brain}=b.genome, {signals:s,output}=b.mind;
  const name=esc(inspectedSpecies.name);
  const changed=brain.reduce((n,v,i)=>n+(v!==inspectedSpecies.genome.brain[i]),0)+
    (b.genome.senses?.reduce((n,v,i)=>n+(v!==inspectedSpecies.genome.senses[i]),0)||0);
  const hidden=Array.from({length:HIDDEN},(_,i)=>'Нейрон '+(i+1));
  const labels=[...(w.ocean?Life.RETINA_LABELS:SENSORS),'Смещение',...hidden];
  const signed=x=>(x>0?'+':'')+x.toFixed(2).replace('.',',');
  let action=0;
  modal('Мозг · '+name,'<div id="neural">'+
    '<div class="line decision-meta"><span>№ '+fmt(b.id)+' · '+connections(b)+' связей · <span id="brain-tick"></span></span>'+
    '<button id="brain-step" class="secondary">'+icon('step')+'Следующее решение</button></div>'+
    '<h3>Что чувствует букашка</h3><div id="senses"></div>'+
    '<h3>Команды</h3><div id="commands">'+ACTIONS.map((label,i)=>'<button data-action="'+i+'">'+label+'<b></b></button>').join('')+'</div>'+
    '<p class="muted" id="command-hint"></p><div class="line"><h3>Из чего сложилась команда</h3><strong id="response"></strong></div>'+
    '<div id="effects"></div><details><summary>Наследование и память</summary><p>У основателя этого вида и выбранной особи различаются '+changed+' из '+(brain.length+(b.genome.senses?.length||0))+' весов. Нулевой вес отключает связь.</p>'+
    '<p>Пять нейронов учитывают сигналы среды и своё предыдущее состояние. Их активность в момент решения</p><div id="memory"></div>'+
    '<p>'+(w.ocean?'Каналы A, B и C объединяют сигналы глаз. Их чувствительность наследуется. ':'Стрелка вверх означает «впереди». ')+
    'Каждая полоска показывает вклад сигнала до применения функции tanh. Зелёный цвет означает положительный вклад, розовый — отрицательный.</p></details>'+
    '<button class="link" id="test-population">Проверить реакции популяции '+icon('right')+'</button></div>');
  $('#test-population').hidden=w.ocean;
  $('#test-population').onclick=reactionDialog;
  function draw(){
    const alive=w.bugs.includes(b);
    $('#brain-step').disabled=!alive||!!skip;
    $('#brain-tick').textContent=(b.mind.last?'такт '+fmt(b.mind.last):'ожидает решения')+(alive?'':' · погибла');
    const sense=(label,v)=>'<div><span>'+label+'</span><b>'+v+'</b></div>';
    function near(label,i){
      if(!s[i+2])return sense(label,'—');
      const angle=Math.atan2(s[i+1],s[i])*180/Math.PI;
      return sense(label,'<i style="transform:rotate('+angle+'deg)">↑</i> '+Math.round((1-s[i+2])*b.body.sight)+' ед.');
    }
    $('#senses').innerHTML=b.mind.last?sense('Свет',pct(s[0]))+sense('Энергия',pct(s[3]))+sense('Касание',s[4]?'Есть':'Нет')+
      (w.ocean?['A','B','C'].map((name,i)=>sense('Канал '+name,signed(s[7+i*3]))).join('')+
        (w.ecology?Life.LOCAL.map((label,j)=>sense(label,signed(b.mind.local[j]))).join(''):''):
      near('Пища',5)+near('Без клыков',8)+near('С клыками',11)):'<span>Пока нет сигналов</span>';
    all('[data-action]').forEach((el,i)=>{
      el.setAttribute('aria-pressed',String(i===action));
      el.querySelector('b').textContent=actionLabel(b,i);
    });
    $('#command-hint').textContent=actionHint(b,action);
    const terms=labels.concat(w.ecology?Life.LOCAL:[]).map((label,j)=>{
      const k=j-WIDTH;
      const weight=(k<0?brain[(HIDDEN+action)*WIDTH+j]:b.genome.senses[(HIDDEN+action)*Life.LOCAL.length+k])/UNIT;
      const x=k<0?s[j]:b.mind.local[k];
      return {label,weight,x,v:x*weight};
    }).filter(t=>t.weight).sort((a,b)=>Math.abs(b.v)-Math.abs(a.v));
    const max=Math.max(.01,Math.abs(terms[0]?.v||0));
    $('#effects').innerHTML=!b.mind.last?'—':terms.map(({label,weight,x,v})=>
      '<div title="'+signed(x)+' × '+signed(weight)+'"><span>'+label+'</span><i><em style="width:'+Math.abs(v)/max*50+'%;'+
        (v<0?'right:50%;background:#ff967f':'left:50%')+'"></em></i><b>'+signed(v)+'</b></div>').join('')||'У команды нет входящих связей.';
    $('#response').textContent=signed(output[action]);
    $('#memory').innerHTML=hidden.map((label,i)=>sense(label,signed(s[MEMORY+i]))).join('');
  }
  all('[data-action]').forEach((el,i)=>el.onclick=()=>{action=i;draw();});
  $('#brain-step').onclick=()=>{
    if(observing)localMotion=true;
    const last=b.mind.last;
    for(let i=0;i<DECISION&&last===b.mind.last&&w.bugs.includes(b);i++)w.step();
    if(!w.bugs.length)playback(false);
    resetClock();panel();draw();
  };
  draw();
}
function sampleBrain(){
  if(!w.neural||!w.bugs.length)return;
  const b=w.bugs.find(b=>b.kills&&b.mind.last)||w.bugs.find(b=>b.mind.last)||w.bugs[0];
  select(b,true);
  brainDialog(b);
}
$('#brain-sample').onclick=sampleBrain;
$('#oldest').onclick=()=>{
  if(!w.bugs.length)return;
  // Resolve on click. The leading individual can change between panel paints.
  const oldest=w.bugs.reduce((a,b)=>a.age>b.age||a.age===b.age&&a.id<b.id?a:b);
  select(oldest,true);
  if(small())document.body.classList.remove('side');
};
function inspect() {
  const d=$('#inspect'),b=selected;
  if(!b) {
    if(d.querySelector('.empty'))return;
    d.innerHTML='<div class="empty">'+icon('scan')+'<h2>Выберите букашку</h2><p class="muted">Нажмите на особь на карте или откройте её из списка видов.</p><button class="secondary">К списку видов</button></div>';
    d.querySelector('button').onclick=()=>$('#all').click();lastProfile='';return;
  }
  const alive=w.bugs.includes(b),id=b.id+'-'+alive;
  if(id!==lastProfile) {
    lastProfile=id;
    const c=COLORS[b.body.role];
    d.innerHTML='<div class="block profile" style="--glow:'+c+'17"><canvas class="avatar" width="340" height="340"></canvas>'+
      '<div class="line">'+dot(b.body.role)+'<h2>'+esc(inspectedSpecies.name)+'</h2><span class="badge">№ '+b.id+'</span></div>'+
      '<p>'+[w.cycle?'Без питания':'Фототроф','Собиратель','Хищник'][b.body.role]+' · Поколение '+b.gen+'</p>'+
      (w.ecology?'<div id="condition"></div>':'')+
      '<div id="vitals"></div><div class="actions">'+(alive?'<button class="secondary" id="follow">'+icon('aim')+'<span></span></button>':'<button class="secondary" id="heir">Найти потомка</button>')+
      '<button class="secondary icon" id="clear" title="Снять выделение" aria-label="Снять выделение">'+icon('x')+'</button></div></div>'+
      (w.balanced&&alive?'<div class="block" id="energy-budget"><div class="line"><h3>Расход за такт</h3><span class="badge"></span></div><div class="breakdown"></div></div>':'')+
      (w.ocean&&alive?'<div class="block optics"><div class="line"><h3>Зрение</h3><span class="badge">'+b.body.eyes.length+' '+formN(b.body.eyes.length,'глаз','глаза','глаз')+'</span></div>'+
        (b.body.eyes.length?b.body.eyes.map((e,i)=>info('Глаз '+(i+1)+' · '+e.rays+' лучей',Math.round(e.fov)+'° · ночь '+pct(e.night))).join(''):'<p class="muted">У этой особи нет глаз.</p>')+
        '<button id="see" class="link">'+icon('eye')+'Глазами букашки</button></div>':'')+
      (b.mind?'<div class="block brain-block"><div class="line"><h3>Мозг</h3><span class="badge">'+connections(b)+' связей</span></div>'+
        '<div id="thought"></div><button id="brain-detail" class="link">'+icon('brain')+'Разобрать решение '+icon('right')+'</button></div>':'')+
      '<div class="block"><div class="line"><h3>Строение · '+cells(b.body.n)+'</h3></div>'+
      b.body.counts.map((n,i)=>n?'<button class="data cell-row" data-cell="'+i+'" title="'+Art.functions[i]+'">'+Art.symbol(i)+TYPES[i]+'<span class="spacer"></span><strong>'+n+'</strong></button>':'').join('')+
      '<p class="muted" id="trait-info"></p>'+
      '<br><button class="link" id="species-tree">'+icon('branch')+'Древо видов '+icon('right')+'</button><button class="link" id="tree">'+icon('dna')+'Происхождение вида '+icon('right')+'</button></div>'+
      '<div class="block"><h3>Наследуемые признаки</h3>'+info('Скорость при полной тяге',b.body.speed.toFixed(2))+info(w.ocean?'Предельная дальность':'Радиус обзора',Math.round(b.body.sight))+
      info(w.ecology?'Расход при полной тяге':w.balanced?'Расход на полном ходу прямо':b.mind?'Расход при полной тяге':'Расход за такт',b.body.cost.toFixed(2))+
      (b.mind?'':info('Осторожность',pct(b.genome.fear))+info('Смена курса',pct(b.genome.wander))+info('Тяга к свету',pct(b.genome.affinity)))+'</div>';
    thumbnail(d.querySelector('canvas'),b,.8,true,scene.highlight);
    all('.cell-row').forEach(el=>el.onclick=()=>highlight(+el.dataset.cell));
    updateTrait();
    $('#species-tree').onclick=()=>showLineage(b.sp);
    $('#tree').onclick=ancestry;
    if(w.ocean&&alive)$('#see').onclick=()=>startVision(b);
    if(b.mind)$('#brain-detail').onclick=()=>brainDialog(b);
    $('#clear').onclick=()=>select(null);
    if(alive)$('#follow').onclick=()=>{scene.follow=!scene.follow;dirty=true;panel();};
    else {
      scene.follow=false;
      $('#heir').onclick=()=>{
        const child=w.bugs.find(o=>o.parent===b.id||o.coParent===b.id),relative=child||w.bugs.find(o=>o.sp===b.sp);
        if(relative){select(relative,true);toast(child?'Найден прямой потомок':'Найдена другая особь этого вида');}
        else toast('Прямых потомков и особей этого вида в мире больше нет');
      };
    }
  }
  const energy=Math.max(0,Math.round(b.energy)),birth=Math.round(b.body.birth*(w.climate?1.7:1.48));
  const units=v=>v>0&&v<.0005?'&lt;0,001':v.toFixed(3).replace('.',',');
  if(w.balanced&&alive){
    const budget=w.ecology?b.budget:Life.energyBudget(b.body,b.mind.output);
    const vision=b.body.visionCost||0,fins=b.body.finCost||0;
    const mouth=b.body.mouthCost||0,gut=b.body.gutCost||0,fang=b.body.fangCost||0;
    $('#energy-budget .badge').innerHTML=units(budget.total);
    $('#energy-budget .breakdown').innerHTML=info('Обмен веществ',units(budget.basal-vision-fins-mouth-gut-fang))+
      (mouth?info('Содержание ртов',units(mouth)):'')+(gut?info('Нагрузка на пищеварение',units(gut)):'')+
      (fang?info('Содержание клыков',units(fang)):'')+
      (vision?info('Зрение',units(vision)):'')+(fins?info('Содержание жгутиков',units(fins)):'')+
      info(w.ecology?'Работа жгутиков':'Движение вперёд',units(budget.movement))+info('Поворот',units(budget.rotation))+
      (w.climate&&!w.steady?info('Нехватка кислорода',units(budget.respiration)):'')+
      (w.ecology?info('Атака',units(budget.attack))+info('Заживление',units(budget.healing)):'');
  }
  if(w.ecology){
    const wounds=b.repair.map((n,i)=>n?TYPES[b.body.cells[i].t]+' · '+n:'').filter(Boolean);
    $('#condition').innerHTML=(w.climate?
      (w.cycle?info('Вещество в теле',amount(b.minerals))+info('Минералы рядом',amount(w.patches[Life.index(b.x,b.y,w.NX)].stock)):
      w.steady?info('Минералы рядом',pct(w.patches[Life.index(b.x,b.y,w.NX)].stock)):
      info('Кислород в воде',pct(w.patches[Life.index(b.x,b.y,w.NX)].oxygen))+info('Запас сил',pct(b.breath)))+
      (b.coParent?info('Родители','№ '+b.parent+' и № '+b.coParent):''):'')+
      (w.metabolism&&b.body.exposed?info('От света за такт',units(b.budget.solar)+' из '+units(b.body.photoLimit))+
        (b.body.photoLimit<b.body.basal?info('Питание',b.body.role?'Нужна ещё и пища':'Запас убывает'):''):'')+
      (w.metabolism&&!b.body.fins.length?info('Движение','Нет тяги'):info('Текущий поворот',(b.budget.omega*180/Math.PI).toFixed(1)+'° за такт'))+
      (b.body.cutting?info('Клыки',b.window?'Атака · '+b.window:b.cool?'Пауза · '+b.cool:'Готовы'):'')+
      (w.cycle||b.body.role===1?info('Склонность к падали',pct(b.genome.gut)):'')+
      info('Повреждения',wounds.length?wounds.join(', ')+' такт.':'Нет');
    thumbnail(d.querySelector('canvas'),b,.8,true,scene.highlight);
  }
  if(b.mind)$('#thought').innerHTML=info('Поворот',actionLabel(b,0))+info('Мощность движения',pct(Life.throttle(b.mind.output)))+
    (b.body.cutting?info('Разрешён укус',actionLabel(b,3)):'')+info(w.climate?'Размножение':'Разрешено деление',actionLabel(b,4));
  $('#vitals').innerHTML=(alive?info('Энергия',energy+' / '+birth)+'<meter value="'+energy+'" max="'+birth+'"></meter>':'<p>Особь погибла</p>')+
     info('Возраст в эпохах',(b.age/EPOCH).toFixed(1))+info('Потомков',b.kids)+(b.body.role===2?info('Добыто жертв',b.kills):'')+
     info('Особей этого вида',w.bugs.filter(o=>o.sp===b.sp).length);
  if(alive) {
    $('#follow').classList.toggle('following',scene.follow);
    $('#follow span').textContent=scene.follow?'Не следить':'Следить';
  }
}
function panel() {
  $('#epoch').textContent=(observing?(localMotion?'Копия · ':'Снимок · '):'')+'Эпоха '+fmt(w.epoch);season();
  if(observing&&$('#unpin')){
    $('#unpin').hidden=!selected&&!localMotion;
    $('#unpin').textContent=localMotion?(window.frameElement?.dataset.replay?'Вернуться в историю':'Вернуться к снимку'):'Открепить снимок';
  }
  $('#zoom').textContent=Math.round(scene.zoom*100)+'%';
  if(currentTab==='overview')overview(w.census());else inspect();
  lastPanel=performance.now();dirty=true;
}
function updateTrait(){
  all('[data-cell]').forEach(btn=>{
    const active=Number(btn.dataset.cell)===scene.highlight;
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-pressed',String(active));
  });
  if($('#trait-info')) {
    $('#trait-info').textContent=scene.highlight<0?'':Art.functions[scene.highlight];
    if(selected)thumbnail($('#inspect canvas'),selected,.8,true,scene.highlight);
  }
  dirty=true;
}
function types(on) {
  scene.layers.types=on;
  $('#types').setAttribute('aria-pressed',String(on));
  $('#cell-key').hidden=!on;
  if(!on)scene.highlightCell(-1);
  updateTrait();
}
function highlight(t) {
  scene.highlightCell(scene.highlight===t?-1:t);
  types(true);
}
$('#types').onclick=()=>types(!scene.layers.types);
$('#cell-key').innerHTML=TYPES.map((name,i)=>'<button data-cell="'+i+'" title="'+Art.functions[i]+'">'+Art.symbol(i)+name+'</button>').join('');
$('#cell-key [data-cell="1"]').hidden=!!w.cycle;
all('#cell-key button').forEach(el=>el.onclick=()=>highlight(+el.dataset.cell));
all('[data-layer]').forEach(el=>el.onchange=()=>{scene.layers[el.dataset.layer]=el.checked;lastAtlas=0;dirty=true;});

function zoom(factor,x,y) {
  scene.magnify(scene.zoom*factor,x,y);
  $('#zoom').textContent=Math.round(scene.zoom*100)+'%';dirty=true;
}
$('#plus').onclick=()=>zoom(1.25);
$('#minus').onclick=()=>zoom(.8);
$('#zoom').onclick=()=>zoom(1/scene.zoom);
$('#center').onclick=()=>{scene.reset();panel();};
function expand(){
  const full=document.body.classList.toggle('full');
  $('#expand').innerHTML=icon(full?'shrink':'expand');
  $('#expand').title=full?'Вернуть панели (F)':'Развернуть карту (F)';
  $('#expand').setAttribute('aria-label',$('#expand').title);
  dirty=true;
}
$('#expand').onclick=expand;
let pointer=null, drag=null, pinch=0, contacts=new Map();
const local=e=>{const box=habitat.getBoundingClientRect();return [e.clientX-box.left,e.clientY-box.top];};
habitat.addEventListener('wheel',e=>{
  e.preventDefault();zoom(Math.exp(-clamp(e.deltaY,-150,150)*(e.ctrlKey?.009:.002)),...local(e));
},{passive:false});
habitat.onpointerdown=e=>{
  closeMenus();habitat.setPointerCapture(e.pointerId);
  const p=local(e);
  contacts.set(e.pointerId,p);
  drag={p,moved:contacts.size>1};pointer=null;
  if(contacts.size===2) {
    const [a,b]=[...contacts.values()];pinch=Math.hypot(a[0]-b[0],a[1]-b[1]);
  }
  habitat.classList.add('drag');dirty=true;
};
habitat.onpointermove=e=>{
  const p=local(e);
  if(drag && contacts.has(e.pointerId)) {
    contacts.set(e.pointerId,p);
    if(contacts.size>=2) {
      const [a,b]=[...contacts.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);
      if(pinch>0)zoom(d/pinch,(a[0]+b[0])/2,(a[1]+b[1])/2);
      pinch=d;
    } else {
      const dx=p[0]-drag.p[0],dy=p[1]-drag.p[1];
      if(drag.moved||Math.hypot(dx,dy)>3){scene.pan(dx,dy);drag={p,moved:true};}
    }
  } else pointer=p;
  dirty=true;
};
habitat.onpointerup=e=>{
  if(drag && !drag.moved) {
    const b=scene.pick(...local(e));
    if(b)select(b);
    else if(selected){select(null);document.body.classList.remove('side');}
  }
  contacts.delete(e.pointerId);
  drag=contacts.size?{p:[...contacts.values()][0],moved:true}:null;
  if(!drag)habitat.classList.remove('drag');
  dirty=true;
};
habitat.onpointercancel=()=>{contacts.clear();drag=null;habitat.classList.remove('drag');};
habitat.onpointerleave=()=>{pointer=null;dirty=true;};
function hover() {
  const hit=pointer && !drag && !dialog.open && scene.hit(...pointer);
  scene.hover=hit?.bug.id||0;
  habitat.style.cursor=hit?'pointer':'grab';
  const tip=$('#cell-tip');
  tip.hidden=!hit;
  if(!hit)return;
  const t=hit.cell.t;
  if(tip.dataset.t!==String(t)) {
    tip.dataset.t=t;
    tip.innerHTML='<b>'+Art.symbol(t)+TYPES[t]+'</b>'+Art.functions[t];
  }
  tip.style.left=(pointer[0]+tip.offsetWidth+20>scene.w?Math.max(0,pointer[0]-tip.offsetWidth-18):pointer[0]+18)+'px';
  tip.style.top=Math.max(0,Math.min(pointer[1]+18,scene.h-tip.offsetHeight-10))+'px';
}
document.addEventListener('keydown',e=>{
  if(dialog.open||e.altKey||e.ctrlKey||e.metaKey||e.target.matches('input,select'))return;
  if(e.code==='Escape'){
    if($('.menu:not([hidden])'))closeMenus();
    else if(document.body.classList.contains('full'))expand();
    else if(small()&&document.body.classList.contains('side'))document.body.classList.remove('side');
    else if(scene.layers.types)types(false);
    else if(selected)select(null);
    else filter(-1);
    return;
  }
  if(e.code==='Space'){e.preventDefault();if(skip)$('#progress button').click();else playback(!running);}
  if(e.code==='KeyF')expand();
  if(e.code==='KeyC')types(!scene.layers.types);
  if(e.code==='KeyV'&&w.ocean)$('#vision').click();
  if(e.code==='ArrowRight')$('#step').click();
  if(e.code==='Equal'||e.code==='NumpadAdd')zoom(1.25);
  if(e.code==='Minus'||e.code==='NumpadSubtract')zoom(.8);
  if(e.code==='Digit0')$('#center').click();
});
function changeWorld(next,resume) {
  w=next;selected=null;lastProfile='';lastLeaders='';scene.selected=0;resumeEpoch=0;
  scene.setWorld(w);scene.hover=0;pointer=null;skip=0;
  mapSize();lastAtlas=0;
  filter(-1);types(false);
  $('#seed').textContent=w.seed;
  period=w.climate?Life.YEAR:30;$('#range span').textContent=period+(w.climate?' эпохи':' эпох');
  tab('overview');document.body.classList.remove('side');
  startView(resume);
}
function startView(autoplay){
  if(autoplay&&w.climate&&w.seed==='Прилив'&&w.scale===8&&w.bugs.length>1){
    // The shallow bay between the reefs in the million-epoch world.
    scene.focus({x:8042.5,y:2766.5});
  }else focusSurvivor();
  if(autoplay&&w.bugs.length>1)scene.zoom=.9128;
  chooseSpeed(1,autoplay);
  panel();
}
function focusSurvivor(){
  if(w.climate&&w.bugs.length>1){
    // Centre a populated neighbourhood, favouring encounters between roles.
    const density=new Uint16Array(w.N),roles=new Uint8Array(w.N);
    for(const b of w.bugs){
      const tile=Life.index(b.x,b.y,w.NX);
      density[tile]++;roles[tile]|=1<<b.body.role;
    }
    let best=-1,target;
    for(const b of w.bugs){
      const tiles=w.around[Life.index(b.x,b.y,w.NX)];
      let n=0,mask=0;
      for(let j=0;j<9;j++){n+=density[tiles[j]];mask|=roles[tiles[j]];}
      const score=(mask===7?10:mask&(mask-1)?5:0)-Math.abs(n-8);
      if(score>best||!target){target=b;best=score;}
    }
    scene.focus(target);scene.zoom=w.bugs.length<60*w.scale?.87:1.28;
  }
  if(w.bugs.length!==1)return;
  const [b]=w.bugs;
  scene.focus(b);
  scene.zoom=clamp(Math.min(scene.w,scene.h)/(2*b.body.radius+100),.55,2.4);
  selected=b;inspectedSpecies=w.species.get(b.sp);
  scene.selected=b.id;scene.follow=true;
}
const fields={mutation:['Вероятность мутации',100],sun:['Солнечная энергия',180],food:['Появление пищи',200],prey:['Успех укуса',180]};
function settings(fresh){
  const defaults={...DEFAULTS,...(fresh||w.competition?Life.RESOURCE_DEFAULTS:{})};
  const cfg=fresh?defaults:w.settings;
  const seed=['Риф','Атолл','Арка','Залив','Дельта'][Math.floor(Math.random()*5)]+' '+Math.floor(Math.random()*900+100);
  const areas=(fresh||w.roaming?Life.OCEAN_SCALES:Life.SCALES).filter(s=>fresh||s>=w.scale);
  const sizePicker='<label for="world-size">Площадь мира</label><select name="scale" id="world-size">'+
    areas.map(s=>'<option value="'+s+'" '+(s===(fresh?8:w.scale)?'selected':'')+'>'+({1:'Базовая',2:'Большая',4:'Огромная',8:'Гигантская',16:'Открытый океан'})[s]+' · ×'+s*s+' · '+fmt(Life.W*s)+' × '+fmt(Life.H*s)+'</option>').join('')+'</select>';
  modal(fresh?'Новый мир':'Настройки мира','<form>'+
    (fresh?'<label>Название и ключ генерации</label><input name="seed" aria-label="Название и ключ генерации" type="text" maxlength="40" required value="'+seed+'">'+
      '<label for="controller">Среда и поведение</label><select name="controller" id="controller"><option value="ocean-v6">Океан v6 · круговорот веществ</option><option value="ocean-v5">Экосистема v5 · физика клеток</option><option value="ocean">Океан v4 · ускоренный</option><option value="ocean-v3">Океан v3 · прежние правила</option><option value="brain">Нейросеть · круговой обзор</option><option value="classic">Инстинкты · исходные правила</option></select>'+
      sizePicker+
      '<label>Начальная популяция</label><input name="count" aria-label="Начальная популяция" type="number" min="24" required><small id="density"></small>'+
      '<label class="switch" id="sparse-start" hidden>Разреженный старт<input type="checkbox" name="sparse"></label>':
      '<p>Поведение — '+(w.cycle?'круговорот веществ · v6':w.steady?'конкуренция за ресурсы · v6':w.climate?'муссоны v6 · расчёт в JavaScript':w.ecology?'экосистема v5 · расчёт в JavaScript':w.balanced?'океан v4':w.ocean?'океан с прежними правилами':w.neural?'нейросеть с круговым обзором':'инстинкты')+'. Популяция и родословные сохранятся.</p>'+
      (w.balanced&&!w.ecology?'<label class="switch">Перенести копию в экосистему v5<input type="checkbox" name="adapt"></label><small>У особей появятся новые чувства. Копия откроется на паузе. Исходный файл и фоновый прогон сохранятся.</small>':'')+
      (w.ecology&&!w.climate?'<label class="switch">Перенести копию в экосистему v6<input type="checkbox" name="climate"></label><small>Сохранятся тела и нейросети. Начнётся первый сезонный цикл.</small>':'')+
      (areas.length>1?sizePicker+'<small id="density">'+(w.ocean?'При расширении меняются границы биомов и рифы. История биомов начнётся заново.':'При расширении меняются зоны света.')+' Сохраните мир, чтобы вернуться к прежним границам.</small>':''))+
    Object.entries(fields).map(([k,[name,max]])=>'<label class="line" for="slider-'+k+'">'+(k==='food'&&(fresh||w.competition)?'Ресурсы':name)+'<output>'+cfg[k]+'%</output></label><input type="range" id="slider-'+k+'" name="'+k+'" min="0" max="'+max+'" value="'+cfg[k]+'">').join('')+
    (fresh||w.ecology?'<div id="breeding" '+(!fresh&&!w.climate?'hidden':'')+'><label for="reproduction">Размножение</label><select name="reproduction" id="reproduction">'+
      Life.MODES.map((v,i)=>'<option value="'+v+'" '+(cfg.reproduction===v?'selected':'')+'>'+['Скрещивание и деление','Только скрещивание','Только деление'][i]+'</option>').join('')+
      '</select><small>В смешанном режиме пара может дать потомство раньше. Одинокие особи копят больше энергии для деления.</small></div>':'')+
    '<label class="switch">Смена сезонов<input type="checkbox" name="seasons" '+(cfg.seasons?'checked':'')+'></label>'+
    '<div id="ocean-settings" '+(!fresh&&!w.ocean?'hidden':'')+'>'+
    '<label class="switch">День и ночь · 36 эпох<input type="checkbox" name="dayCycle" '+(cfg.dayCycle!==false?'checked':'')+'></label>'+
    '<label class="switch">Течения<input type="checkbox" name="currents" '+(cfg.currents!==false?'checked':'')+'></label></div>'+
    (fresh?'<p>Симуляция начнётся с эпохи 0 на скорости 1×. Одинаковые ключ и настройки воспроизводят стартовые условия. Текущий мир будет заменён. Можно сохранить его через меню мира.</p>':
      '<button class="link" id="defaults" type="button">Вернуть стандартные значения</button>')+
    '<button class="primary">'+(fresh?'Создать мир':'Применить')+'</button></form>');
  const form=$('dialog form');
  if(fresh){
    const {scale,count,sparse}=form.elements;
    form.elements.controller.onchange=()=>{
      $('#ocean-settings').hidden=!form.elements.controller.value.startsWith('ocean');
      const resourceMode=form.elements.controller.value==='ocean-v6';
      $('#breeding').hidden=!resourceMode;
      const largest=scale.querySelector('[value="16"]');
      largest.disabled=largest.hidden=!resourceMode;
      if(!resourceMode&&+scale.value===16)scale.value='8';
      scale.onchange();
      for(const k of ['seasons','dayCycle','currents'])form.elements[k].checked=!resourceMode;
      form.elements.food.value=resourceMode?Life.RESOURCE_DEFAULTS.food:DEFAULTS.food;
      values();
    };
    const sparseCount=()=>form.elements.controller.value==='ocean-v6'?Life.founders(+scale.value):42*Number(scale.value)**2;
    function resize(){
      const area=Number(scale.value)**2;
      $('#sparse-start').hidden=area<16;
      if(area<16)sparse.checked=false;
      count.max=360*area;count.value=sparse.checked?sparseCount():168*area;
      $('#density').textContent='До '+fmt(600*area)+' особей. '+(area>=16?'Меньше особей — быстрее расчёт и реже встречи.':'Чем больше мир, тем дольше расчёт.');
    }
    count.oninput=()=>sparse.checked=+scale.value>=4&&+count.value===sparseCount();
    sparse.onchange=resize;
    scale.onchange=()=>{sparse.checked=+scale.value>=4&&form.elements.controller.value==='ocean-v6';resize();};
    scale.onchange();
  }
  if(form.elements.climate)form.elements.climate.onchange=()=>$('#breeding').hidden=!form.elements.climate.checked;
  function values(){all('dialog input[type=range]').forEach(i=>i.previousElementSibling.querySelector('output').textContent=i.value+'%');}
  form.oninput=values;
  if(!fresh)$('#defaults').onclick=()=>{
    for(const k of Object.keys(fields))form.elements[k].value=defaults[k];
    if(form.elements.reproduction)form.elements.reproduction.value='mixed';
    for(const k of ['seasons','dayCycle','currents'])form.elements[k].checked=defaults[k]!==false;
    values();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const settings={seasons:form.elements.seasons.checked};
    const ocean=fresh?form.elements.controller.value.startsWith('ocean'):w.ocean;
    if(ocean)for(const k of ['dayCycle','currents'])settings[k]=form.elements[k].checked;
    for(const k of Object.keys(fields))settings[k]=Number(form.elements[k].value);
    const climate=fresh?form.elements.controller.value==='ocean-v6':w.climate||form.elements.climate?.checked;
    if(climate)settings.reproduction=form.elements.reproduction.value;
    if(fresh)changeWorld(new World(form.elements.seed.value.trim()||'Прилив',{...settings,scale:+form.elements.scale.value,ocean,climate,ecology:climate||form.elements.controller.value==='ocean-v5',balanced:form.elements.controller.value!=='ocean-v3',neural:form.elements.controller.value!=='classic'},+form.elements.count.value),true);
    else if(form.elements.adapt?.checked||form.elements.climate?.checked){
      let next=climate?Life.climatize(w):Life.adapt(w);
      if(+form.elements.scale?.value>w.scale)next=next.expand(+form.elements.scale.value);
      next.settings=settings;
      changeWorld(next,false);
    }
    else if(+form.elements.scale?.value>w.scale){
      const {x,y,zoom}=scene;
      const next=w.expand(+form.elements.scale.value);
      next.settings=settings;
      changeWorld(next,running);
      Object.assign(scene,{x,y,zoom});
    }else w.settings=settings;
    if(w.climate){Life.weather(w);scene.layers.water=null;scene.fieldTick=-1;lastAtlas=0;}
    else if(ocean)for(const p of w.patches)p.light=p.base*(settings.dayCycle?Life.daylight(w.tick):1);
    dialog.close();panel();toast(fresh?'Новый мир создан':'Настройки применены');
  };
}
$('#settings').onclick=()=>settings(false);
$('#new').onclick=()=>settings(true);
$('#help').onclick=()=>modal('Как наблюдать за миром',
 '<p>Это замкнутый мир. За краем карты он продолжается с противоположной стороны. На старте этой версии показана эпоха '+startEpoch+'.</p>'+
 '<h3>Управление</h3><p>Перетаскивайте карту, меняйте масштаб колесом или щипком. Для перехода в другую зону нажмите на мини-карту. Её можно включить в «Слоях». Выберите букашку и нажмите «Следить». Нажмите на группу в обзоре, чтобы выделить её на карте.</p>'+
 '<p>Пробел — пауза, → — одна эпоха, C — типы клеток, F — карта на весь экран. Двойная стрелка внизу запускает расчёт до миллиона эпох за раз. Можно остановить его пробелом. Перед закрытием вкладки остановите прогон и сохраните мир.</p>'+
 (w.ocean?'<h3>Океан</h3><p>Нажми на название биома, чтобы сравнить зоны и перейти к одной из них. Стрелки показывают направление потока. Течение перемещает пищу и тела. Сутки длятся 36 эпох. В настройках можно отключить течение и ночь.</p>'+
 '<h3>Глазами букашки</h3><p>Выбери особь и нажми «Зрение» или V. Без выбора камера найдёт зрячую особь. Луч останавливается на первой клетке, еде или камне. Цветные деления под картой показывают, что сейчас видно. Выбери деление для подробностей. Серый цвет означает, что обзор закрывает собственное тело.</p>'+
 '<p>Глаза наследуют угол, направление, дальность, число лучей, ночную чувствительность и веса обработки сигналов. Ближние клетки заслоняют дальние. В мозг поступают три канала A, B и C, смысл которых меняется в ходе эволюции. Даже без глаз остаются чувство света, касания и запас энергии.</p>':
 '<h3>Кто чем питается</h3><p>Фототрофы с зелёными листьями лучше растут на светлых участках. Там быстрее иссякают питательные вещества, если рядом много соседей. Собиратели подбирают ртом золотистые частицы, которых больше в тени. Хищники кусают добычу клыками и медленнее движутся на свету.</p>')+
 (w.balanced?'<h3>Расход энергии</h3><p>Откройте карточку букашки, чтобы увидеть затраты за такт. '+(w.cycle?'Глаза и жгутики требуют энергии даже в покое. Для движения и поворота нужен рабочий жгутик.':w.metabolism?'Зрение и содержание жгутиков оплачиваются каждый такт. Без рабочего жгутика букашка не может сама плыть или поворачивать. Листья делят мощность одного ядра. При наличии глаза, жгутика, рта или клыка одной энергии света не хватает даже в покое.':'Обмен веществ включает содержание глаз.')+' Для движения вперёд и поворота цена растёт с квадратом скорости. При вращении клетки на длинных отростках проходят больший путь. Течение переносит тело бесплатно.</p>'+
 '<p>Первые глаза чувствительны к еде, клеткам, клыкам и камням. Связи с поворотом наследуются и могут исчезнуть при мутации. Хищники могут кусать друг друга. Панцирь защищает себя и соседние клетки.'+(w.cycle?'':' Рот и клык снижают отдачу от листьев.')+'</p>':'')+
 (w.steady?'<h3>Ресурсы</h3><p>Откройте «Ресурсы», чтобы найти корм, свет и запасы минералов. Букашки истощают свой участок и могут переселиться на свободный. Для рождения нужно свободное место рядом. В «Скрещиваниях» можно сравнить родителей и потомка.</p>':w.climate?'<h3>Муссоны и размножение</h3><p>Нажми название сезона, чтобы найти корм и кислород. На полном ходу рот успевает подобрать меньше пищи. В застойной воде быстрее кончаются силы. Каждый сезон длится 48 эпох. В «Скрещиваниях» можно сравнить тела семьи и увидеть, от кого потомок унаследовал каждый нейрон.</p>':'')+
 (w.ecology?(w.cycle?'<h3>Пищевая цепочка</h3><p>Зелёные водоросли закреплены на дне. Золотой планктон появляется на пути движущихся скоплений. Оранжевые останки питательнее для тех, кто лучше переваривает мясо. Эта особенность наследуется, как и способность усваивать водоросли. Чем лучше удаётся одно, тем хуже другое. На полном ходу рот успевает подобрать меньше пищи.</p>':'<h3>Пищевая цепочка</h3><p>Жгутики прикладывают силу в точке крепления. Вытянутое тело легче движется вдоль своей оси. Лист использует свет и запас веществ прямо под собой. Листья выделяют пищу. Рот может обкусывать живые листья или подбирать частицы и останки. Если их никто не съел, при разложении они обогащают воду. Часть планктона растёт на свету самостоятельно.</p>')+
 '<p>Атака длится 12 тактов, при удержании команды следующие атаки длятся 9 тактов. Важны скорость сближения, угол и число попавших в цель клыков. Броня прикрывает соседей со своей стороны. Повреждённые органы помечены трещиной и временно не работают. Заживление расходует энергию.</p>'+
 '<p>'+(w.steady?'':'Раз в 240 эпох меняются проходы в рифах. ')+'В зарослях труднее нанести укус. Откройте летопись рядом с древом, чтобы увидеть смену лидеров, питания и распространённости глаз, сравнить основателей и проиграть путь особи.</p>':'')+
 (w.neural?'<h3>Мозг</h3><p>Раз в шесть тактов нейросеть получает '+(w.ecology?19:14)+' сигналов, обновляет пять нейронов с памятью и выбирает поворот, тягу, торможение, укус и размножение. Для укуса нужен контакт клыка с добычей, для размножения — возраст и запас энергии. Потомки наследуют связи и их веса. При мутации связи могут возникать, исчезать или менять силу. Откройте «Мозг» в обзоре или выберите особь и нажмите «Разобрать решение».</p>':'<h3>Инстинкты</h3><p>Здесь действуют исходные правила. Для эволюции нейросетей выберите «Новый мир».</p>')+
 '<h3>Строение тела</h3>'+TYPES.map((n,i)=>w.cycle&&i===Life.LEAF?'':'<p class="line" style="justify-content:flex-start">'+Art.symbol(i)+'<span><b>'+n+'</b> · '+Art.functions[i]+'</span></p>').join('')+
 '<h3>Эволюция</h3><p>В эпохе 48 тактов. Особь с достаточным запасом энергии делится. Потомок наследует схему клеток и поведение, иногда с мутациями. При смене питания или значительном изменении строения появляется новый вид. Численность видов не поддерживается искусственно.</p>'+
 '<p>В меню с названием мира можно сохранить эксперимент или скачать JSON. Для прогонов от 10 000 эпох есть отдельное автосохранение. Чтобы вернуться к нему после перезагрузки, выберите «Открыть прогон» в том же меню.</p>');
function openSnapshot(str){
  try{
    const next=World.restore(JSON.parse(str));
    if(!next.history.length)throw Error();
    changeWorld(next,false);toast('Мир загружен · Пауза');
  }catch{toast('Не удалось открыть сохранение. Проверьте файл.');}
}
$('#save').onclick=async()=>{
  const state=JSON.stringify(w.snapshot());
  try{
    // Keep old local saves readable. Large neural populations can exceed the
    // localStorage quota, so the small marker points at a separate IDB slot.
    try{localStorage.setItem(SLOT,state);}
    catch{
      await checkpoint({state},'manual');
      localStorage.setItem(SLOT,'idb:manual');
    }
    toast('Мир сохранён в этом браузере');
  }catch{toast('Хранилище недоступно. Скачайте мир в JSON.');}
};
$('#load').onclick=async()=>{
  try{
    const value=localStorage.getItem(SLOT);
    const data=value==='idb:manual'?(await checkpoint(null,'manual'))?.state:value;
    if(skip)return;
    if(data)openSnapshot(data);else toast('Сохранений пока нет');
  }
  catch{toast('Хранилище браузера недоступно');}
};
$('#download').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(w.snapshot())],{type:'application/json'}));
  link.download='bukashki-'+w.seed.replace(/[^\p{L}\d_-]/gu,'_')+'-'+w.epoch+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);
};
$('#upload').onclick=()=>$('#file').click();
$('#file').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  e.target.value='';
  if(file.size>192e6)return toast('Файл больше 192 МБ');
  try{openSnapshot(await file.text());}catch{toast('Ошибка чтения файла');}
};

function frame(now) {
  if(batch){parked=true;return;}
  const dt=clamp(now-last,0,100);last=now;
  let alpha=1;
  if(running && !batch && !dialog.open) {
    if(skip) {
      const until=performance.now()+12;
      do { w.run(Math.min(4,skip-w.tick)); } while(w.bugs.length && w.tick<skip && performance.now()<until);
      progress(w.tick);
      if(w.tick>=skip||!w.bugs.length)finishBatch();
      else if(performance.now()-started>2500)saveProgress();
    } else {
      elapsed+=dt*.02*speed;
      let ticks=Math.floor(elapsed);
      if(speed===1) {
        if(ticks)for(const b of w.bugs){b.prevX=b.x;b.prevY=b.y;b.prevA=b.angle;}
        alpha=elapsed-ticks;
      }
      // On very large maps even one step can take longer than a frame.
      // Yield to input between steps instead of accumulating catch-up work.
      elapsed-=ticks;
      if(ticks>1&&speed>1){
        const until=performance.now()+14;
        do{w.step();}while(--ticks&&w.bugs.length&&performance.now()<until);
      }else w.run(ticks);
    }
    if(!w.bugs.length){playback(false);panel();toast('Популяция вымерла. Создайте новый мир или загрузите сохранение.');}
    if(!skip&&now-lastPanel>160)panel();
    if(!skip)dirty=true;
  }
  if(!skip&&(dirty||scene.pulsing)) {
    scene.prepare(alpha);hover();scene.draw(alpha);
    if(w.ocean)opticsPanel();
    atlas.hidden=!scene.layers.minimap;
    if(!atlas.hidden&&(!running||batch||now-lastAtlas>125||!lastAtlas)){scene.overview(mini);lastAtlas=now;}
    dirty=false;
  }
  requestAnimationFrame(frame);
}
new ResizeObserver(()=>{scene.resize();panel();}).observe(habitat);
if(initial||w.climate) {
  $('#seed').textContent=w.seed;
  period=w.climate?Life.YEAR:0;
  $('#range span').textContent=w.climate?'192 эпохи':'Всё время';
}
scene.resize();
if(initial&&w.seed==='Лагуна'&&startEpoch===104){
  // The actual patch of the lagoon used for the anatomy preview.
  scene.x=905;scene.y=470;
  scene.zoom=clamp(Math.min(scene.w/555,scene.h/386),1.1,2.4);
}
// Embedded history and run snapshots must stay at the recorded tick.
startView(!initial&&!observing);
requestAnimationFrame(frame);
if($('#review-api')){
  const link=document.createElement('a');
  link.id='to-history';link.className='secondary';
  link.title='История прогона';link.setAttribute('aria-label',link.title);
  link.href='history?tick='+w.tick;
  link.innerHTML=icon('chart')+'<span>История</span>';
  $('#help').before(link);
}
if(observing){
  const unpin=document.createElement('button');
  unpin.id='unpin';unpin.className='glass';
  unpin.title='Воспроизведение меняет только локальную копию';
  unpin.onclick=()=>{
    if(localMotion){
      playback(false);
      window.frameElement.dispatchEvent(new CustomEvent('reset-copy'));
    }else{select(null);document.body.classList.remove('side');}
  };
  $('.transport').append(unpin);
  const {replay,follow}=window.frameElement.dataset;
  if(replay){
    const bug=w.bugs.find(b=>b.id===Number(follow));
    if(bug){select(bug,true);document.body.classList.remove('side');}
    playback(true);
  }
  panel();
}
if($('#marathon')){
  const link=document.createElement('button');
  link.id='run-watch';link.className='secondary';link.innerHTML=icon('chart')+'<span>Прогон</span>';
  $('#help').before(link);
  let live=w,tick=w.tick,settings=JSON.stringify(w.settings),latest;
  const attached=()=>live===w&&tick===w.tick&&!running&&!skip&&settings===JSON.stringify(w.settings);
  const title=p=>p.stale?'Нет обновлений':({running:'Идёт расчёт',done:'Завершён',paused:'Пауза',extinct:'Популяция вымерла'})[p.state];
  const canRefresh=()=>!localMotion&&attached()&&!selected&&!dialog.open&&!document.hidden&&!drag;
  const refresh=async()=>{
    if(!latest||!canRefresh()||latest.saved<=w.epoch)return;
    const state=await (await fetch('./current.json',{cache:'no-store'})).json();
    if(!canRefresh()||state.tick<=w.tick)return;
    live=w=World.restore(state);tick=w.tick;settings=JSON.stringify(w.settings);
    scene.setWorld(w,true);
    if(observing&&w.bugs.length>1&&!w.bugs.some(b=>
      Math.abs(Life.delta(b.x-scene.x,w.W))*scene.zoom<scene.w*.42&&
      Math.abs(Life.delta(b.y-scene.y,w.H))*scene.zoom<scene.h*.42))focusSurvivor();
    lastLeaders='';lastProfile='';resetClock();panel();
  };
  if(observing){
    // Reuse the parent panel's heartbeat until the user plays a local copy.
    let fetching=false;
    window.addEventListener('run-progress',async e=>{
      latest=e.detail;
      if(fetching)return;
      fetching=true;
      try{await refresh()}catch{toast('Не удалось получить снимок. Повторю автоматически.')}
      finally{fetching=false;}
    });
  }
  function details(){
    const d=$('#run-details'),p=latest;
    if(!d||!p)return;
    d.innerHTML=info('Состояние',title(p))+info('Эпоха',fmt(p.epoch)+' / '+fmt(p.target))+
      '<progress value="'+p.epoch+'" max="'+p.target+'"></progress>'+
      info('Средняя скорость',p.rate.toLocaleString('ru-RU')+' эпох/с')+
      info('Расчёт',p.engine==='js'?'JavaScript · один мир':p.engine==='wasm-v6'?'Rust / Wasm':p.engine==='native-v6'?(p.parallel?'Rust · до '+p.threads+' потоков':'Rust · один поток'):'Rust Native · '+p.threads+' потоков')+
      (p.crosses!=null?info('Скрещиваний',fmt(p.crosses))+info('Делений',fmt(p.divisions)):'')+
      info('Живых особей',fmt(p.pop))+info('Видов',fmt(p.species))+info('С глазами',fmt(p.sighted))+
      p.roles.map((n,i)=>info(ROLES[i],fmt(n))).join('')+
      info('Старшее поколение',fmt(p.gen))+info('Снимок на диске','Эпоха '+fmt(p.saved));
  }
  link.onclick=()=>{
    modal('Прогон «'+w.seed+'»','<section id="run-details"></section>'+
      '<p>Сервер считает без отрисовки. Пока идёт расчёт, обновляются только числа. Откройте «Свежую карту» для просмотра последнего снимка. Воспроизведение запускает локальную копию.</p>'+
      '<div class="run-links"><a href="./start" target="_blank" rel="noopener">Старт</a><a href="./" target="_blank" rel="noopener">Свежая карта</a><a href="./current.json" download>JSON</a><a href="./history.csv" download>История CSV</a></div>');
    details();
  };
  async function poll(){
    try{
      const data=await (await fetch('./status',{cache:'no-store'})).json();
      latest=data;
      link.querySelector('span').textContent=(data.stale||data.state!=='running'?title(data):'Прогон')+' · '+fmt(data.epoch);
      link.title=title(data)+' · '+fmt(data.epoch)+' / '+fmt(data.target)+' · '+fmt(data.rate)+' эпох/с';
      link.setAttribute('aria-label',link.title);
      details();
      if(!document.hidden&&!skip&&data.state!=='running')await refresh();
    }catch{link.querySelector('span').textContent='Нет связи'}
    setTimeout(poll,5000);
  }
  if(!observing)poll();
}

if(location.hash==='#climate'&&w.climate)showWeather();
if(location.hash==='#pairs'&&w.climate)showPairs();
if(location.hash==='#tree')showLineage();
if(location.hash==='#chronicle'&&w.ocean)showChronicle();
if(location.hash==='#lab'&&!labs.hidden)showLab();
if(location.hash==='#brain')sampleBrain();
if(location.hash==='#reactions'&&!w.ocean)reactionDialog();
if(location.hash==='#vision'&&w.ocean)startVision();
if(location.hash==='#biomes'&&w.ocean)showBiomes();
})();
