'use strict';
const $=q=>document.querySelector(q);
const fmt=n=>n==null?'—':n.toLocaleString('ru-RU');
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const countLabel=n=>fmt(n)+' '+(n%10===1&&n%100!==11?'мир':n%10>=2&&n%10<=4&&!(n%100>=12&&n%100<=14)?'мира':'миров');
const nameOf=id=>id.startsWith('Series-')?'Серия №'+Number(id.slice(7)):'Отбор №'+Number(id.slice(10));
const pageSize=25;
let state,selected=new URLSearchParams(location.search).get('id')||'',pending=false,revision=0,page=0,timer;
const expanded=new Set();
function change(){
  const n=$('#count').valueAsNumber,until=$('#until').valueAsNumber;
  document.querySelectorAll('.choices button').forEach(button=>{
    button.setAttribute('aria-pressed',+button.innerText.replaceAll(' ','')===$('#'+button.parentElement.dataset.for).valueAsNumber);
  });
  const control=$('#food');
  if(control.validity.valid)$('#slider').value=control.value;
  $('#slider').style.setProperty('--fill',$('#slider').value/2+'%');
  $('#start span').textContent=$('#count').validity.valid?'Запустить '+countLabel(n):'Запустить серию';
  $('#one').hidden=n!==1;
  $('#power-info').hidden=!$('#power').checked;
  const exact=n===1&&$('#single').value.trim();
  $('#key').disabled=!!exact;
  $('#key-state').textContent=exact||$('#key').value.trim()||'Случайный';
  $('#method').textContent='С нуля, по одному на полной скорости. Планктон перемещается. '+(until>384&&n>1?
    'Сначала все до 384-й эпохи, затем выжившие до цели.':'Каждый мир до цели или полного вымирания.');
}
$('#setup').oninput=e=>{
  if(e.target.id==='slider')$('#food').value=e.target.value;
  change();
};
$('#setup').onclick=e=>{
  const b=e.target.closest('button');
  if(!b||b.type==='submit')return;
  if(b.id==='classic'){$('#key').value='classic';$('#single').value='';}
  if(b.dataset.step)$('#count').stepUp(+b.dataset.step);
  if(b.parentElement.dataset.for)$('#'+b.parentElement.dataset.for).value=b.textContent.replaceAll(' ','');
  change();
};
function notice(text){
  $('#warning').hidden=!text;
  $('#warning').textContent=text;
}
async function request(path,data){
  const res=await fetch('/series/'+path,data?{method:'POST',headers:{'X-Bukashki':'1','Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store',signal:AbortSignal.timeout(8000)});
  const body=await res.json();
  if(!res.ok)throw Error(body.error||'Ошибка сервера');
  return body;
}
const launch=$('#launch');
let member='',view='progress',offline=false;
const positions=new Map();
let initialHighlight=Number(new URLSearchParams(location.search).get('highlight'));
const views=document.querySelectorAll('[data-view]');
const set=(q,v)=>{const el=$(q),text=String(v);if(el.textContent!==text)el.textContent=text;};
const clock=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const day=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'});
function duration(seconds){
  if(seconds<60)return 'меньше минуты';
  const m=Math.ceil(seconds/60),h=Math.floor(m/60);
  return '≈ '+(h>=24?Math.floor(h/24)+' д '+(h%24)+' ч':(h?h+' ч ':'')+(m%60?m%60+' мин':'')).trim();
}
function buttons(){
  $('#start').disabled=!state||offline||pending||!!state.current;
  $('#control').disabled=offline||pending||!!state?.stopping;
  $('#archive').disabled=$('#member').disabled=pending;
  set('#busy',offline?'Нет связи с сервером.':state?.current?'Сейчас идёт расчёт. Для нового запуска сначала поставьте его на паузу.':'');
}
async function poll(){
  clearTimeout(timer);
  if(document.hidden&&state&&!pending)return;
  const mark=++revision;
  try{
    const value=await request('state'+(selected?'?id='+encodeURIComponent(selected):''));
    if(mark!==revision)return;
    if(state?.run?.id!==value.run?.id){member='';page=0;expanded.clear();$('#more').open=false;}
    state=value;offline=false;
    if($('#warning').dataset.kind==='offline')notice('');
    render();
    if(initialHighlight>0&&Number.isSafeInteger(initialHighlight)&&state.run&&focused().live){
      changeView('history');
      initialHighlight=0;
    }
  }catch(error){
    if(mark!==revision)return;
    offline=true;
    $('#warning').dataset.kind='offline';
    if(selected&&!state){selected='';history.replaceState(null,'','/series');notice('Серия недоступна. Открываю текущий прогон…');}
    else notice('Нет связи с сервером. Показаны последние данные. Повторяю подключение…');
    if(state?.run)render();
  }finally{
    if(mark===revision){
      buttons();
      timer=setTimeout(poll,offline?2500:state?.current?1000:5000);
    }
  }
}
function select(id){
  selected=id;member='';page=0;expanded.clear();changeView('progress');
  history.replaceState(null,'',id?'/series?id='+encodeURIComponent(id):'/series');
  notice('');return poll();
}
async function command(action,data){
  if(pending||offline)return;
  pending=true;clearTimeout(timer);revision++;buttons();notice('');
  try{
    const {id}=await request(action,data);
    if(action==='start'){launch.close();await select(id);window.scrollTo(0,0);}
    else await poll();
  }catch(e){
    $('#warning').dataset.kind='command';
    if(launch.open)set('#form-error',e.message);
    else{notice(e.message);$('#warning').scrollIntoView({block:'nearest'});}
    await poll();
  }finally{pending=false;buttons();}
}
function openSetup(){
  set('#form-error','');launch.showModal();launch.scrollTop=0;$('#count').focus();
}
$('#create').onclick=openSetup;
$('#close').onclick=()=>launch.close();
launch.onclick=e=>{if(e.target===launch)launch.close()};
$('#setup').onsubmit=e=>{
  e.preventDefault();
  if(!state||state.current||offline)return;
  command('start',{count:$('#count').valueAsNumber,until:$('#until').valueAsNumber,
    single:$('#count').valueAsNumber===1?$('#single').value.trim():'',
    highPower:$('#power').checked,scale:+$('#scale').value,food:$('#food').valueAsNumber,key:$('#key').value.trim()});
};
$('#archive').onchange=e=>select(e.target.value);
$('#order').onchange=()=>{page=0;rows()};
$('#banner button').onclick=()=>select('');
$('#control').onclick=()=>command(state.current?'pause':'resume',{id:state.run.id});
$('#copy').onclick=()=>copySettings();
function copySettings(world){
  const r=state.run;
  $('#single').value=world?.seed||(r.worlds.length===1?r.worlds[0].seed:'');
  $('#count').value=world?1:r.worlds.length;$('#until').value=r.until;
  $('#power').checked=!!r.highPower;
  $('#food').value=r.settings?.food??18;$('#scale').value=r.scale??2;
  $('#key').value=r.key||'classic';$('#seed-options').open=true;change();
  openSetup();
}
function shortName(seed){return seed.split(' · ')[0]}
function url(w,key){return '/series/'+state.run.id+'/'+w.id+'/'+key}
function focused(){
  const r=state.run,preferred=member||r.active||r.selected;
  return r.worlds.find(w=>w.id===preferred)||r.worlds.find(w=>w.live)||r.worlds[0];
}
function choose(id){
  member=id;
  if(view!=='progress')changeView(view);
  render();
}
$('#member').onchange=e=>choose(e.target.value);
$('#follow').onclick=()=>choose('');
for(const button of views)button.onclick=()=>changeView(button.dataset.view);
$('#begin').onclick=()=>changeView('history',true);
function changeView(next,begin=false,replay=null){
  if(next!=='progress'&&!focused().live)return;
  view=next;
  const viewer=$('#viewer'),reading=next!=='progress';
  const previous=viewer.querySelector('iframe');
  if(previous?.dataset.history){
    const tick=new URLSearchParams(previous.contentWindow.location.search).get('tick');
    if(tick!==null)positions.set(previous.dataset.history,{tick,clip:previous.clipState});
  }
  previous?.remove();
  document.body.classList.toggle('reading',reading);
  viewer.hidden=!reading;$('#overview').hidden=reading;
  views.forEach(b=>b.setAttribute('aria-current',b.dataset.view===view?'page':'false'));
  window.scrollTo(0,0);
  if(!reading)return;
  const world=focused(),history=next==='history';
  // A map or replay only exists while its tab is open. The overview polls
  // the small state endpoint and never downloads a world or its CSV.
  member=world.id;
  const frame=document.createElement('iframe');
  frame.dataset.member=url(world,'');
  frame.id='run-view';frame.title=history?'История мира':'Наблюдение за миром';
  if(history){
    const key=url(world,'history');
    frame.dataset.history=key;
    const remembered=positions.get(key);
    frame.clipState=begin?null:remembered?.clip;
    frame.src=key+(initialHighlight?'?highlight='+initialHighlight:begin?'?epoch=0':remembered?'?tick='+remembered.tick:'');
  }else if(replay){
    frame.dataset.replay='1';frame.dataset.follow=replay.follow||'';
    frame.replaySnapshot=replay.snapshot;
    frame.src=url(world,replay.key==='last'?'':replay.key);
  }else{
    // An extinct world's final checkpoint has no animals left to inspect.
    frame.src=url(world,world.live.state==='extinct'?world.live.samples.at(-1)??'start':'');
  }
  $('#loading').hidden=false;
  set('#loading',history?'Загружаю историю…':'Открываю последний снимок…');
  frame.onload=()=>{
    const ok=frame.contentDocument?.querySelector(history?'#ocean':'#habitat');
    $('#loading').hidden=!!ok;
    if(!ok)set('#loading','Не удалось открыть данные. Нажмите на вкладку ещё раз.');
  };
  frame.addEventListener('watch-record',e=>{
    if(history&&/^(start|last|slot-[01]|r?\d+)$/.test(e.detail.key))changeView('world',false,e.detail);
  });
  frame.addEventListener('reset-copy',()=>changeView(replay?'history':'world'));
  viewer.append(frame);
}
function options(select,html,value){
  if(select.dataset.list!==html){select.innerHTML=html;select.dataset.list=html;}
  select.value=value;
}
function render(){
  const {run:r,current,ids,stopping}=state;
  $('#empty').hidden=!!r;$('#dashboard').hidden=!r;$('#archive').hidden=!r;
  if(!r){
    $('#empty').innerHTML='<h2>Пока нет запусков</h2><p class="note">Нажмите «Новый запуск», чтобы начать с нулевой эпохи.</p>';
    return;
  }
  options($('#archive'),ids.map(id=>'<option value="'+id+'">'+(id===current?'● ':'')+nameOf(id)+'</option>').join(''),r.id);
  const active=current===r.id,world=focused(),p=world.live,total=r.worlds.length;
  if(view!=='progress'&&$('#run-view')?.dataset.member!==url(world,''))changeView('progress');
  const computing=active&&world.id===r.active,finished=['done','extinct'].includes(p?.state);
  const slow=computing&&p?.state==='running'&&Date.now()-p.updated>15000;
  const running=computing&&!stopping&&!offline&&!slow&&p?.state==='running';
  const target=p?.target||r.until,epoch=p?.epoch??0;
  let label=({done:'Цель достигнута',extinct:'Популяция вымерла',paused:'На паузе'})[p?.state]||'В очереди';
  if(!finished){
    if(r.stage==='error')label='Ошибка расчёта';
    else if(r.stage==='paused')label='На паузе';
    else if(computing)label=stopping?'Сохранение…':slow?'Нет обновлений':running?'Идёт расчёт':'Подготовка…';
    else if(active)label='В очереди';
    else if(r.stage==='finished')label='Завершён';
    else label='Остановлен';
  }
  if(offline)label='Нет связи';
  const status=$('#status');
  set('#status',label);
  status.className=offline||slow||r.error||p?.state==='extinct'?'problem':running?'running':finished?'done':'waiting';
  set('#title',shortName(world.seed));
  const pct=epoch/target*100;
  const percent=epoch===target?'100%':!epoch?'0%':pct<.01?'< 0,01%':fmt(Math.floor(epoch*10000/target)/100)+'%';
  document.title=shortName(world.seed)+' · '+percent+' · '+label+' · Букашки';
  set('#description','Площадь ×'+(r.scale??2)**2+(r.settings?' · ресурсы '+r.settings.food+'%':'')+
    (r.highPower?' · повышенная мощность':r.cycle?' · круговорот веществ':r.roaming?' · подвижный планктон':''));
  $('#control').hidden=active?!!r.active&&!computing:!r.resumable||!!current;
  set('#control',active?(stopping?'Сохраняю…':'Пауза'):'Продолжить');
  $('#control').className=active?'pause':'resume';
  $('#control').title=active?'Поставить серию на паузу с сохранением':'Продолжить серию с последнего снимка';
  set('#epoch',fmt(p?.epoch));set('#target',fmt(target));set('#percent',percent);
  $('#progress div').style.width=pct+'%';
  $('#progress').setAttribute('aria-valuenow',epoch);
  $('#progress').setAttribute('aria-valuemax',target);
  $('#progress').setAttribute('aria-valuetext',fmt(epoch)+' из '+fmt(target)+' эпох');
  set('#speed-label',finished?'Средняя скорость':'Скорость');
  set('#speed',(running||finished)&&p.rate?fmt(Math.round(p.rate*10)/10)+' эпох/с':'—');
  const eta=running&&p.rate>0&&target>epoch;
  set('#time-label',finished?'Последний этап':'Осталось до цели');
  set('#eta',finished&&p.seconds?(p.seconds<60?fmt(p.seconds)+' с':duration(p.seconds)):eta?duration((target-epoch)/p.rate):'—');
  $('#eta').title=eta?'Оценка для выбранного мира по средней скорости с начала текущего этапа':'';
  set('#saved',p?.saved>=0?'Эпоха '+fmt(p.saved):'—');
  const updated=p?.updated?new Date(p.updated):null;
  set('#updated',updated?(updated.toDateString()===new Date().toDateString()?'':day.format(updated)+' · ')+clock.format(updated):'—');
  $('#updated').title=updated?.toLocaleString('ru-RU')||'';
  $('#banner').hidden=!current||active;
  if(current)set('#banner span','Сейчас считается '+nameOf(current).toLowerCase());
  const message=r.error||(!r.compatible&&r.stage!=='finished'?'Эта версия доступна только для просмотра.':
    slow?'Сервер отвечает, но давно нет новых данных. Проверяю автоматически.':
    r.stage==='paused'&&r.resumable&&!current?'Состояние сохранено. Можно продолжить с места паузы.':
    p?.state==='extinct'?'Популяция вымерла на эпохе '+fmt(epoch)+'. В истории доступны предыдущие снимки.':'');
  $('#message').hidden=!message;$('#message').className=r.error?'error':'';set('#message',message);
  for(const button of views)if(button.dataset.view!=='progress')button.disabled=!p;
  $('#batch').hidden=$('#pick').hidden=total<2;
  if(total>1){
    options($('#member'),r.worlds.filter(v=>v.live||v.id===world.id).map(v=>'<option value="'+v.id+'">'+v.id+' · '+esc(shortName(v.seed))+(v.id===r.active?' · в работе':'')+'</option>').join(''),world.id);
    $('#follow').hidden=!active||computing||!r.active;
  }
  if(view==='world'&&p){
    const map=$('#run-view')?.contentWindow;
    map?.dispatchEvent(new CustomEvent('run-progress',{detail:p}));
  }
  if(view!=='progress')return;
  $('#insights').hidden=!p;
  if(p)population(p,r.cycle);
  const engine=p?.parallel?'До '+p.threads+' потоков · ':'';
  set('#compute',running?engine+'Расчёт идёт без отрисовки. Вкладку можно закрыть, пока работает локальный сервер.':
    p?.state==='extinct'?'Во вкладке «Мир» показан последний доступный снимок до вымирания. Во вкладке «История» можно листать весь прогон.':
    finished?'В «Истории» можно посмотреть весь прогон с нулевой эпохи.':p?'На экране последние полученные данные.':'Готовлю начальный снимок…');
  set('#params','Мир «'+world.seed+'» · '+nameOf(r.id)+(r.created?' · '+new Date(r.created).toLocaleString('ru-RU'):'')+' · '+countLabel(total));
  for(const [id,key] of [['#download','history.csv'],['#snapshot','current.json'],['#local','']]){
    $(id).hidden=!p;if(p)$(id).href=url(world,key);
  }
  $('#begin').hidden=!p;
  if(total>1)batch(r);
}
function population(p,cycle){
  set('#pop',fmt(p.pop));set('#species',fmt(p.species));set('#kills',fmt(p.kills));
  set('#crosses',fmt(p.crosses));set('#generation',fmt(p.gen));
  const roles=p.roles,labels=[cycle?'Без питания':'Фототрофы','Собиратели','Хищники'];
  const percent=i=>p.pop?100*roles[i]/p.pop:0;
  $('.ring').style.background=p.pop?'conic-gradient(var(--blue) '+percent(1)+'%,var(--coral) 0 '+(percent(1)+percent(2))+'%,var(--green) 0)':'var(--line)';
  $('#roles').innerHTML=[1,2,0].map(i=>'<div class="role r'+i+'"><i></i>'+labels[i]+'<strong>'+fmt(roles[i])+'</strong><span>'+fmt(Math.round(percent(i)*10)/10)+'%</span></div>').join('');
}
function batch(r){
  const at=r.checkpoint,done=r.worlds.filter(w=>['extinct','done'].includes(w.live?.state)).length;
  const compared=r.worlds.filter(w=>w.result).length,passed=r.worlds.filter(w=>w.result?.pop>0).length;
  const lost=r.worlds.filter(w=>w.live?.state==='extinct').length;
  set('#amount',fmt(r.worlds.length));set('#age','Особей на '+fmt(at)+'-й');
  set('#queue','Завершено миров '+fmt(done)+' из '+fmt(r.worlds.length)+' · Выжили к '+fmt(at)+'-й эпохе '+fmt(passed)+' из '+fmt(compared)+' · Вымерли '+fmt(lost));
  set('#foot','Состав популяции на '+fmt(at)+'-й эпохе. Зелёный цвет обозначает '+(r.cycle?'особей без рта и клыков':'фототрофов')+', синий — собирателей, оранжевый — хищников.');
  rows();
}
function detail(w){
  const p=w.live,r=w.result;
  const details=['Ключ мира — '+esc(w.seed)];
  if(p)details.push('Особей — '+fmt(p.pop),'Видов — '+fmt(p.species),'С глазами — '+fmt(p.sighted),'Успешных охот — '+fmt(p.kills));
  if(p?.rate)details.push((p.engine==='native-v6'?(p.parallel?'Rust · до '+p.threads+' потоков':'Rust'):p.engine==='wasm-v6'?'Wasm':p.engine==='js'?'JS':'Расчёт')+' · '+fmt(Math.round(p.rate))+' эпох/с · '+fmt(Math.round(p.rate*Life.EPOCH/20))+'× за последний этап');
  if(r)details.push('Пик за время сравнения — '+fmt(r.peak));
  const links='<button type="button" class="text" data-preset="'+w.id+'">Параметры этого мира</button>'+
    (p?'<button class="text" data-choose="'+w.id+'">Показать прогресс</button>':'');
  return '<tr class="more"><td colspan="6">'+details.join(' · ')+'<div>'+links+'</div></td></tr>';
}
function rows(){
  const r=state?.run;
  if(!r)return;
  const worlds=r.worlds.slice(),order=$('#order').value;
  if(order==='epoch')worlds.sort((a,b)=>(b.live?.epoch??-1)-(a.live?.epoch??-1));
  if(order==='pop')worlds.sort((a,b)=>(b.result?.pop??-1)-(a.result?.pop??-1));
  const max=r.until;
  const html=worlds.slice(page*pageSize,(page+1)*pageSize).map(w=>{
    const p=w.live,res=w.result,live=state.current===r.id&&w.id===r.active,open=expanded.has(w.id);
    const st=live?'running':p?.state==='paused'&&r.stage!=='paused'&&r.panel?'waiting':p?.state||'queued';
    const label={done:'Цель',extinct:'Вымер',running:'Расчёт',paused:'Пауза',waiting:'Ждёт',queued:'В очереди'}[st];
    const title=res?res.roles.map((n,i)=>(r.cycle&&!i?'Без питания':Life.ROLES[i])+' — '+n).join(' · '):'';
    const bar=res?.pop?'<b class="split">'+res.roles.map(n=>'<i style="width:'+n/res.pop*100+'%"></i>').join('')+'</b>':'';
    return '<tr class="'+(live?'active':'')+'"><td><button data-id="'+w.id+'" aria-expanded="'+open+'"><span class="chevron">›</span><span class="idx">'+w.id+'</span>'+esc(shortName(w.seed))+'</button></td>'+
      '<td><span class="state '+st+'">'+label+'</span></td><td><span class="age" style="--width:'+((p?.epoch||0)/max*100)+'%">'+fmt(p?.epoch)+'</span></td>'+
      '<td class="compare" title="'+title+'"><span>'+bar+fmt(res?.pop)+'</span></td><td class="extra">'+fmt(p?.crosses)+'</td>'+
      '<td>'+(p?('<button class="text" data-see="'+w.id+'">'+(live?'Мир':'История')+'</button>'):'—')+'</td></tr>'+(open?detail(w):'');
  }).join('');
  const table=$('tbody');
  if(table.dataset.cache!==html){
    const focus=document.activeElement?.dataset.id;
    table.innerHTML=html;table.dataset.cache=html;
    if(focus)$('[data-id="'+focus+'"]')?.focus({preventScroll:true});
  }
  $('#pager').hidden=worlds.length<=pageSize;
  $('#pager span').textContent=page+1+' / '+Math.ceil(worlds.length/pageSize);
  $('#prev').disabled=!page;$('#next').disabled=(page+1)*pageSize>=worlds.length;
}
$('tbody').onclick=e=>{
  const see=e.target.closest('[data-see]')?.dataset.see,focus=e.target.closest('[data-choose]')?.dataset.choose;
  if(see||focus){choose(see||focus);if(see)changeView(state.run.active===see?'world':'history');else window.scrollTo(0,0);return;}
  const preset=e.target.closest('[data-preset]')?.dataset.preset;
  if(preset)return copySettings(state.run.worlds.find(w=>w.id===preset));
  const id=e.target.closest('button')?.dataset.id;
  if(!id)return;
  if(expanded.has(id))expanded.delete(id);else expanded.add(id);
  rows();
};
for(const dir of [-1,1])$(dir<0?'#prev':'#next').onclick=()=>{page+=dir;rows();$('.tools').scrollIntoView({block:'nearest'})};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!pending)poll()});
change();poll();
// Draw two small specimens with the same cell renderer as the ocean.
const canvas=$('#specimens'),ctx=canvas.getContext('2d');
const random=new Life.Random('Серии');
for(let i=0;i<100;i++){
  ctx.beginPath();ctx.fillStyle='rgba(157,242,230,'+random.next()*.38+')';
  ctx.arc(random.next()*canvas.width,random.next()*canvas.height,random.next()*2.5,0,Life.TAU);ctx.fill();
}
function specimen(genes,sp,x,y,w,h,angle){
  const part=document.createElement('canvas');part.width=w;part.height=h;
  Art.thumbnail(part,{sp,id:sp,body:Life.build({genes,drive:1})},.98);
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.drawImage(part,-w/2,-h/2);ctx.restore();
}
specimen([[0,0,0],[1,0,3],[0,1,5],[-1,0,4],[-1,1,2]],2,263,104,245,166,-.38);
specimen([[0,0,0],[1,0,2],[0,1,5],[-1,0,4]],1,92,79,148,127,.38);
