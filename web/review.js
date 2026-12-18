'use strict';
const $=q=>document.querySelector(q),fmt=n=>n.toLocaleString('ru-RU');
const forms=new Intl.PluralRules('ru');
const count=(n,one,few,many)=>fmt(n)+' '+({one,few,many})[forms.select(n)];
const animals=n=>count(n,'особь','особи','особей'),kinds=n=>count(n,'вид','вида','видов');
const bySeries=location.pathname.match(/^\/series\/((?:Series|Selection)-\d+)\/(\d+)\//);
const embedded=window.frameElement?.id==='run-view';
if(embedded)document.body.classList.add('embedded');
const field=$('#ocean'),chart=$('#chart'),plot=$('#plot'),strip=$('#strip');
let meta,rows,points,frames,scene,selected=0,metric='total',lower=0,trim=0;
let job,request,revision=0,playing=false,timer,drag,autoFocus=0,ready=false;
const cache=new Map(),colors=Art.COLORS,roleKeys=['photos','foragers','hunters'];
const get=async(url,signal)=>{
  const response=await fetch(url,{signal,cache:'no-store'});
  if(!response.ok)throw Error('Не удалось открыть '+url);
  return response.json();
};
const isEnd=i=>i===rows.length-1&&!rows[i].total;
const epochName=i=>isEnd(i)?'Финал':fmt(rows[i].epoch);
function tell(text){$('#error').textContent=text;$('#error').hidden=!text;}
function shade(heading,note='',seek='',nearest=false){
  $('#shade').hidden=!heading;
  $('#shade h2').textContent=heading;
  $('#shade p').textContent=note;
  $('#seek').hidden=!seek;$('#seek').textContent=seek;
  $('#nearest').hidden=!nearest;
}
let clips=[],film=null,podium,recordKey='age',recordPinned=false;
const headline=c=>c.role==='hunters'?'Хищники вышли вперёд':'Собиратели вышли вперёд';
const share=(i,key)=>rows[i].total?fmt(Math.round(1000*rows[i][key]/rows[i].total)/10)+'%':'—';
const endIndex=()=>film?film.clip.to:rows.length-1;
function stories(highlights){
  $('#chapters').hidden=!highlights;$('#chronology').hidden=highlights;
  $('#turns').setAttribute('aria-pressed',String(highlights));
  $('#other').setAttribute('aria-pressed',String(!highlights));
}
function makeChapters(){
  clips=Review.highlights(rows,frames);
  $('#turns').hidden=$('#reel').hidden=!clips.length;
  $('#turns').textContent='Хайлайты · '+clips.length;
  stories(!!clips.length);
  const items=clips.map((c,k)=>{
    const b=document.createElement('button');
    b.className=c.role;b.dataset.chapter=k;
    b.innerHTML='<i>'+(k+1)+'</i><span>'+headline(c)+'<small>Эпоха '+fmt(rows[c.i].epoch)+
      ' · '+share(c.from,c.role)+' → '+share(c.to,c.role)+'</small></span><b>›</b>';
    b.title='Доля в популяции с эпохи '+fmt(rows[c.from].epoch)+' по '+fmt(rows[c.to].epoch)+
      '. Смена лидера подтверждена средней долей от 60% за '+c.span+' эп.';
    b.onclick=()=>beginClip(k);
    return b;
  });
  $('#chapters').replaceChildren(...items);
}
let compact=true;
function filmLayout(){
  const cinema=!!film&&compact;
  document.body.classList.toggle('cinema',cinema);
  if(embedded)window.frameElement.toggleAttribute('data-cinema',cinema);
  const layout=$('#layout');
  layout.hidden=!film;
  layout.querySelector('span').textContent=cinema?'Детали':'Крупно';
  layout.title=cinema?'Открыть ход сцены и график':'Развернуть карту';
  layout.setAttribute('aria-label',layout.title);
  layout.setAttribute('aria-expanded',String(!cinema));
  $('#reel').title=film?'Все снимки':'Смотреть хайлайты';
  $('#reel').setAttribute('aria-label',$('#reel').title);
}
$('#layout').onclick=()=>{
  compact=!compact;
  if(embedded&&window.frameElement.clipState)window.frameElement.clipState.compact=compact;
  filmLayout();
  if(film?.copy)frameClip(true);
  if(compact)revealScene();
};
// Space the stops evenly so consecutive births and bites remain tappable.
// Between stops the cursor advances by the actual elapsed tick fraction.
function trackPosition(story,t){
  const ticks=story.stops;
  const i=ticks.findIndex(x=>x>t);
  if(i<0)return 1;
  return (i-1+(t-ticks[i-1])/(ticks[i]-ticks[i-1]))/(ticks.length-1);
}
function trackButtons(story){
  const track=$('#track');
  story.stops=[...new Set([story.from,...story.beats.map(b=>b.tick),story.end])];
  track.replaceChildren(...story.beats.map((b,i)=>{
    const button=document.createElement('button');
    button.style.left=100*trackPosition(story,b.tick)+'%';
    button.style.setProperty('--actor',b.child?'#84e8c5':story.cast.get(b.actor.id).color);
    const row=$('#beats').children[i];
    button.title='Такт '+b.tick+' · '+[...row.querySelector('span').childNodes].map(n=>(n.nodeName==='SMALL'?' · ':'')+n.textContent).join('');
    button.setAttribute('aria-label',button.title);
    button.onclick=e=>{e.stopPropagation();jumpAction(b.tick);};
    return button;
  }),document.createElement('i'));
}
$('#track').onclick=event=>{
  const story=film?.event;
  if(!story)return;
  const r=event.currentTarget.getBoundingClientRect();
  const ticks=story.stops,x=Life.clamp((event.clientX-r.left)/r.width,0,1)*(ticks.length-1);
  const i=Math.min(ticks.length-2,Math.floor(x));
  jumpAction(ticks[i]+Math.round((ticks[i+1]-ticks[i])*(x-i)));
};
$('#again').onclick=()=>repeat();
$('#another').onclick=()=>repeat(true);
function setMode(){
  filmLayout();
  const active=!!film;
  if(embedded)window.frameElement.clipState=null;
  $('#strip').hidden=active;$('#clip').hidden=!active;
  $('#trim').hidden=active||!trim;
  $('.controls').classList.toggle('film',active);
  $('#reel span').textContent=active?'Все снимки':'Смотреть хайлайты';
  $('#reel').setAttribute('aria-pressed',String(active));
  for(const key of ['prev','next']){
    const b=$('#'+key);
    b.title=(key==='prev'?'Предыдущий':'Следующий')+(film?' хайлайт':' снимок');
    b.setAttribute('aria-label',b.title);
  }
  for(const b of document.querySelectorAll('[data-chapter]')){
    const active=+b.dataset.chapter===film?.k;
    b.classList.toggle('on',active);
    if(active)b.parentElement.scrollTop=b.offsetTop-b.parentElement.offsetTop-4;
  }
}
// A chapter always opens on its pivot. The map, inspector and chart all
// use selected. Only the explicit playlist may go on to another chapter.
function beginClip(k,auto=true,position,playlist=false,resume={}){
  const c=clips[k];
  if(!c){stop();return;}
  stop();stories(true);
  const i=position??c.i;
  if(!film)compact=resume.compact??true;
  film={k,clip:c,playlist,index:resume.index||0,elapsed:resume.elapsed};clearRecord();
  lower=c.from;metric='total';
  setMode();graph();
  if(auto)playIcon();
  show(i,auto,true);
  revealScene();
}
function revealScene(){
  if(matchMedia('(max-width:800px)').matches)$('#map').scrollIntoView({block:'start'});
}
function closeClip(){
  stop();film=null;lower=0;setMode();graph();
}
function moment(){
  const i=selected,c=film.clip,r=rows[i],key=c.role;
  if(embedded)window.frameElement.clipState={pivot:c.i,pos:i,compact};
  const name=key==='hunters'?'Хищники':'Собиратели';
  $('#clip-name').className=key;
  $('#clip-name').innerHTML='<strong>'+name+' · '+share(i,key)+'</strong><span>Старт · '+fmt(r.epoch)+
    ' · '+fmt(r[key])+' из '+fmt(r.total)+'</span>';
  for(const b of document.querySelectorAll('[data-stage]')){
    const step=c[b.dataset.stage];
    b.disabled=b.dataset.stage==='to'&&c.to===c.i;
    b.classList.toggle('on',i===step&&!b.disabled);
    b.setAttribute('aria-pressed',String(i===step&&!b.disabled));
    b.querySelector('small').textContent=fmt(rows[step].epoch);
    b.title='Эпоха '+fmt(rows[step].epoch)+' · '+name+' '+share(step,key);
  }
  $('#cursor').style.left=((i-c.from)/Math.max(1,c.to-c.from)*100)+'%';
}
function clipLabel(){
  const c=film.clip;
  return selected===c.i?'Перелом':selected<c.i?'До перелома':'После перелома';
}
const reports=new WeakMap();
function findLabel(label){
  const b=$('#find');
  b.querySelector('span').textContent=b.title=label;b.setAttribute('aria-label',label);
}
function prepareClip(base){
  $('#again').disabled=$('#another').disabled=true;
  $('#track').replaceChildren();$('#track').style.setProperty('--progress','0%');
  const current=film,checks=[];
  for(const row of rows.slice(selected+1,selected+5)){
    if(!row.total||row.tick!==base.tick+(checks.length+1)*Life.EPOCH)break;
    checks.push(row);
  }
  if(!meta.compatible||!checks.length){
    $('#play').disabled=true;
    $('#source').textContent=clipLabel()+' · только снимок';
    return finishClip(2400);
  }
  function ready(report){
    current.duration=report.duration;
    current.choices=Review.sequences(report,current.clip.role,Life);
    if(!current.choices.length){
      current.choices=Review.scenes(report,current.clip.role,Life).map(b=>({
        kind:'single',from:Math.max(0,b.tick-24),end:Math.min(report.duration,b.tick+20),
        beats:[{...b,child:undefined}]
      }));
    }
    current.kills=report.kills;
    current.index=Math.min(current.index||0,Math.max(0,current.choices.length-1));
    shade('');$('#play').disabled=false;
    if(playing||current.choices.length)runClip();
    else draw();
    if(!playing&&current.event&&current.elapsed)jumpAction(current.elapsed);
  }
  if(reports.has(base))return ready(reports.get(base));
  // The worker gets an isolated copy. Cancel it on navigation, and never
  // accept analysis from an earlier visit to the same epoch.
  shade('Ищу связанные события…','Проверяю по журналу '+checks.length*Life.EPOCH+' тактов');
  $('#play').disabled=true;
  const worker=job=new Worker('review-worker.js');
  function done(report,error){
    if(worker!==job||film!==current)return;
    worker.terminate();job=null;
    if(!report){
      stop();shade('');tell(error||'Не удалось проверить эпизод. Открыт исходный снимок.');
      return;
    }
    reports.set(base,report);ready(report);
  }
  worker.onmessage=({data})=>done(data.report,data.error);
  worker.onerror=()=>done(null);
  worker.postMessage({scan:base.snapshot(),target:checks});
}
// The same id keeps its colour and name through every change of hunter.
function cast(story){
  const actors=new Map(),types=new Map();
  for(const beat of story.beats)for(const b of [beat.actor,beat.victim]){
    if(!b||actors.has(b.id))continue;
    const name=b.name.replace(/\s+\d+$/,'');
    types.set(name,(types.get(name)||0)+1);
    actors.set(b.id,{...b,short:name,ordinal:types.get(name)});
  }
  const palette=['#ffaf77','#96d7ff','#f2acff','#78efc3','#ffe080','#a8b7ff'];
  let i=0;
  for(const b of actors.values()){
    b.color=palette[i++%palette.length];
    if(types.get(b.short)>1)b.short+=' '+'АБВГДЕЖЗ'[b.ordinal-1];
  }
  story.cast=actors;
  story.kills=story.beats.filter(b=>b.victim&&!b.injury);
  story.births=story.beats.filter(b=>b.child);
  let streak=1,record=1;
  for(let i=1;i<story.kills.length;i++){
    streak=story.kills[i].actor.id===story.kills[i-1].actor.id?streak+1:1;
    record=Math.max(streak,record);
  }
  story.title=story.kind==='family'?'Как растёт семья':record>=3?count(record,'победа','победы','побед')+' подряд':
    story.turns?'Охотник стал добычей':story.kills.length>1?'Один охотник, несколько целей':story.kills.length?'Охота':'В поисках еды';
}
function lens(show,stats=false){
  $('#lens').hidden=!show;
  $('#sequence').hidden=!show||stats;
  $('#numbers').hidden=show&&!stats;
  $('#view-scene').setAttribute('aria-pressed',String(!stats));
  $('#view-stats').setAttribute('aria-pressed',String(stats));
}
$('#view-scene').onclick=()=>lens(true);
$('#view-stats').onclick=()=>lens(true,true);
function describe(story){
  cast(story);
  lens(true);
  $('#encounter').hidden=false;
  $('#story-title').textContent=story.title;
  $('#part').textContent='Сцена '+(film.index+1)+' из '+film.choices.length+' · '+(story.from?'такты '+story.from+'–'+story.end:count(story.end,'такт','такта','тактов'));
  $('#drama').textContent=story.kills.length?
    count(story.cast.size,'участник','участника','участников')+' · '+count(story.kills.length,'охота','охоты','охот')+' · Охотник → цель':
    'Следим за одной особью и её потомством';
  const person=p=>{
    const v=story.cast.get(p.id),b=document.createElement('b');
    b.textContent=v.short;b.style.color=v.color;b.title=v.name+' · №'+fmt(v.id);
    return b;
  };
  $('#beats').replaceChildren(...story.beats.map((b,i)=>{
    const row=document.createElement('button'),at=document.createElement('time'),text=document.createElement('span'),sub=document.createElement('small');
    row.dataset.beat=i;at.textContent=b.tick;
    row.title='Остановить на такте '+b.tick;
    text.append(person(b.actor));
    if(b.victim){
      text.append(' → ',person(b.victim));
      sub.textContent=b.injury?'Ранение · '+Math.round(b.before)+' → '+Math.round(b.after)+' энергии':'Цель погибла · +'+Math.round(b.energy)+' энергии';
    }else if(b.child){
      text.append(' + потомок');
      sub.textContent='Рождение · №'+fmt(b.child.id);
    }else{
      sub.textContent='Сбор пищи · +'+Math.round(b.bites.reduce((n,x)=>n+x.gain,0))+' энергии';
    }
    text.append(sub);row.append(at,text);
    row.onclick=()=>{jumpAction(b.tick);revealScene();};
    return row;
  }));
  const first=story.kills[0]||story.beats[0],counts=first.species;
  $('#evidence').hidden=!counts;
  if(counts){
    $('#evidence').textContent=first.actor.name+' · '+counts.size+' → '+counts.now+' за '+film.duration+' тактов. '+
      (story.kills.length?'На долю вида пришлось '+counts.wins+' из '+film.kills+' успешных охот.':
        'Поели '+counts.fed+' из '+animals(counts.size)+' на старте.');
  }
  trackButtons(story);
  $('#again').disabled=false;
  $('#another').disabled=film.choices.length<2;
  $('#another span').textContent='Сцена '+(film.index+1)+' / '+film.choices.length;
  if(film.choices.length>1)findLabel('Другая сцена');
  if(embedded)window.frameElement.clipState.index=film.index;
}
function shotAt(story,t){
  const beats=story.beats;
  let index=0;
  // Stay with the last winner before introducing the next encounter.
  while(index+1<beats.length&&t>beats[index].tick&&
    t>=Math.min(beats[index+1].tick,Math.max(beats[index].tick+6,beats[index+1].tick-33)))index++;
  return index;
}
function caption(story,t){
  const i=film.shot,b=story.beats[i],prev=story.beats[i-1];
  const a=story.cast.get(b.actor.id).short,v=b.victim&&story.cast.get(b.victim.id).short;
  const before=t<b.tick,alive=id=>scene.world.bugs.some(x=>x.id===id);
  let title,cue;
  if(t===story.end&&story.kills.length>1){
    const survivors=[...story.cast.values()].filter(x=>alive(x.id));
    title=survivors.length===1?'Из '+story.cast.size+' участников выживает '+survivors[0].short:'В живых '+survivors.length+' из '+story.cast.size+' участников';
    cue=story.turns===story.kills.length-1?'Каждый предыдущий победитель стал следующей жертвой.':
      count(story.kills.length,'успешная охота','успешные охоты','успешных охот')+' · '+count(story.turns,'смена охотника','смены охотника','смен охотника');
  }else if(t===story.end&&story.births.length){
    title='Уцелело потомков — '+story.births.filter(e=>alive(e.child.id)).length+' из '+story.births.length;
    cue=a+' · за сцену получено от еды '+Math.round(story.beats.reduce((n,e)=>n+(e.bites||[]).reduce((k,x)=>k+x.gain,0),0))+' энергии';
  }else if(b.bites){
    const gain=b.bites.reduce((n,x)=>n+(x.tick<=t?x.gain:0),0);
    title=before?'В поисках пищи':a+' питается';
    cue=before?'Следим за собирателем. В кадре — '+a+'.':'От еды получено +'+Math.round(gain)+' энергии';
  }else if(b.child){
    title=before?'После '+(prev?.victim?'охоты':'кормления'):'Рождается потомок';
    cue=before?'Следим за особью '+a:'Родитель — '+a+'. Новорождённый отмечен зелёным.';
  }else if(before){
    const previous=story.kills.filter(x=>x.tick<t).at(-1);
    if(prev?.injury&&prev.victim.id===b.victim.id){
      title='Повторная атака';cue=a+' и '+v+' снова сходятся после ранения.';
    }else if(previous?.actor.id===b.victim.id){
      title='Победитель теперь сам под ударом';cue='Новый охотник — '+a+'. Его цель — '+v+'.';
    }else{
      title=i?'Охота продолжается':'Начало схватки';
      cue='Охотник — '+a+'. Цель — '+v+'.';
    }
  }else if(b.injury){
    title=v+' получает ранение';
    cue='После удара энергия падает с '+Math.round(b.before)+' до '+Math.round(b.after)+'.';
  }else{
    title=v+' погибает';
    cue=a+' получает '+Math.round(b.energy)+' энергии.';
    if(b.cool>0&&b.victim.role===Life.HUNTER)cue+=' До готовности клыков жертвы — '+count(b.cool,'такт','такта','тактов')+'.';
  }
  if(compact){
    if(before&&b.victim)title=a+' → '+v;
    else if(b.injury)title='Ранение · '+v;
    else if(t===story.end&&story.kills.length>1)title='В живых '+[...story.cast.values()].filter(x=>alive(x.id)).length+' из '+story.cast.size;
  }
  $('#pair').textContent=title;$('#cue').textContent=cue;
  $('#rewind').disabled=t<=story.from;
  $('#advance').disabled=t>=story.end;
  const progress=100*(t-story.from)/(story.end-story.from)+'%';
  $('#encounter').style.setProperty('--progress',progress);
  $('#track').style.setProperty('--progress',100*trackPosition(story,t)+'%');
  for(const [k,beat] of story.beats.entries())$('#track').children[k].setAttribute('aria-current',String(k===i));
  for(const row of $('#beats').children){
    const beat=story.beats[+row.dataset.beat];
    row.classList.toggle('on',+row.dataset.beat===i);
    row.classList.toggle('past',beat.tick<=t);
  }
}
function subjects(story,t){
  const b=story.beats[film.shot],w=scene.world;
  const a=w.bugs.find(x=>x.id===b.actor.id);
  const partner=b.victim||b.child;
  const other=partner&&w.bugs.find(x=>x.id===partner.id);
  const impact=b.victim&&!b.injury&&t>=b.tick&&t<b.tick+7;
  return {a,other,b,impact};
}
function trackScene(story,t,initial){
  const w=scene.world,{a,other,b,impact}=subjects(story,t);
  if(!a)return;
  const partner=other||(impact?b:null);
  const dx=partner?Life.delta(partner.x-a.x,w.W):0,dy=partner?Life.delta(partner.y-a.y,w.H):0;
  const top=compact?54:scene.w<530?58:14,bottom=scene.h-$('#encounter').offsetTop+5;
  const free=scene.h-top-bottom;
  const radius=Math.max(a.body.radius,other?.body.radius||0)+10;
  const zoom=Life.clamp(Math.min(scene.w/(Math.abs(dx)+radius*2.8),(free-32)/(Math.abs(dy)+radius*2)),.48,compact?2.75:1.8);
  scene.selected=a.id;
  if(initial||!film.manualZoom)scene.zoom=initial?zoom:scene.zoom+(zoom-scene.zoom)*.16;
  const x=a.x+dx*.5,y=a.y+dy*.5+(bottom-top)/2/scene.zoom;
  const f=initial?1:(b.child&&t===b.tick ? .82 : .33);
  scene.x=Life.wrap(scene.x+Life.delta(x-scene.x,w.W)*f,w.W);
  scene.y=Life.wrap(scene.y+Life.delta(y-scene.y,w.H)*f,w.H);
}
// Labels and the event list refer to individuals, even for identical bodies.
function labels(story,t){
  const {world:w,ctx,zoom:z,dpr,w:width,h:height}=scene;
  const {a,other,b,impact}=subjects(story,t);
  if(!a)return;
  ctx.save();ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.font='600 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
  function label(b,text,color,side){
    const h=ctx.measureText(text).width/2+9;
    const px=width/2+Life.delta(b.x-scene.x,w.W)*z,py=height/2+Life.delta(b.y-scene.y,w.H)*z;
    if(px<0||py<0||px>width||py>height)return;
    if(b!==a){
      ctx.beginPath();ctx.arc(px,py,(b.body.radius+5)*z,0,Math.PI*2);
      ctx.strokeStyle=color;ctx.lineWidth=1.3;ctx.stroke();
    }
    const x=Life.clamp(px,h+4,width-h-4),y=Life.clamp(py+side*(b.body.radius*z+16),width<530?68:14,$('#encounter').offsetTop-14);
    ctx.beginPath();ctx.roundRect(x-h,y-11,2*h,22,7);
    ctx.fillStyle='#06171deb';ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=1;ctx.stroke();
    ctx.fillStyle=color;ctx.fillText(text,x,y);
  }
  const partner=other||(impact?b:null),side=partner&&Life.delta(partner.y-a.y,w.H)<0?1:-1;
  const hero=story.cast.get(a.id),target=b.victim&&story.cast.get(b.victim.id);
  if(impact){
    const x=width/2+Life.delta(b.x-scene.x,w.W)*z,y=height/2+Life.delta(b.y-scene.y,w.H)*z;
    ctx.save();ctx.globalAlpha=(7+b.tick-t)/7;
    ctx.strokeStyle=target.color;ctx.fillStyle=target.color+'38';ctx.lineWidth=1.5;
    for(let i=0;i<b.outline.length;i+=2){
      ctx.beginPath();ctx.arc(x+b.outline[i]*z,y+b.outline[i+1]*z,Life.R*z,0,Math.PI*2);ctx.fill();ctx.stroke();
    }
    ctx.restore();
  }
  const gain=b.bites?b.bites.reduce((n,x)=>n+(x.tick<=t?x.gain:0),0):impact?b.energy:0;
  label(a,hero.short+(gain?'  +'+Math.round(gain):''),hero.color,side);
  if(other)label(other,target?target.short+(b.injury&&t>=b.tick?'  −'+Math.round(b.before-b.after):''):'Потомок',target?.color||'#84e8c5',-side);
  ctx.restore();
}
function frameClip(initial=false){
  const w=film.copy,t=w.tick-rows[selected].tick,story=film.event;
  if(story){
    film.shot=shotAt(story,t);
    if(embedded)window.frameElement.clipState.elapsed=t;
    caption(story,t);
    if(film.tracking)trackScene(story,t,initial);
  }
  if(initial||t%Life.EPOCH===0)displayStats(rows[selected+Math.floor(t/Life.EPOCH)]);
  $('#source').textContent=compact&&story?'Хайлайт '+(film.k+1)+' / '+clips.length:
    clipLabel()+' · такт '+t+' / '+(story?.end||film.duration);
  $('#when').textContent='Эпоха '+fmt(w.epoch);
  draw();
}
function startMotion(){
  const base=cache.get(rows[selected].tick);
  clearRecord();$('#bug').hidden=true;
  film.event=film.choices[film.index];
  film.copy=Life.World.restore(structuredClone(base.snapshot()));
  scene.setWorld(film.copy,true);
  film.tracking=true;film.manualZoom=false;
  if(film.event){
    describe(film.event);
    scene.resize();
    film.copy.run(film.event.from);
  }
  frameClip(true);
}
function finishClip(delay){
  if(playing&&compact&&!film.playlist&&film.event?.kind!=='single'&&film.index+1<film.choices?.length){
    timer=setTimeout(()=>repeat(true),delay);
  }else if(playing&&film.playlist&&film.k+1<clips.length){
    timer=setTimeout(()=>beginClip(film.k+1,true,undefined,true),delay);
  }else pause();
}
function runClip(){
  if(!film?.choices||!$('#shade').hidden)return;
  const current=film,base=rows[selected].tick;
  if(!film.copy||film.copy.tick>=base+(film.event?.end||film.duration))startMotion();
  const w=film.copy,story=film.event;
  if(!$('#bug').hidden){
    $('#bug').hidden=true;film.tracking=true;
  }
  function step(){
    if(!playing||film!==current)return;
    if(document.hidden){timer=setTimeout(step,250);return;}
    w.step();
    const t=w.tick-base;
    if(!w.bugs.length||t%Life.EPOCH===0&&!Review.matches(w,rows[selected+t/Life.EPOCH])){
      stop();tell('Воспроизведение расходится с журналом. Открыт исходный снимок.');return;
    }
    frameClip();
    if(t===(story?.end||film.duration))return finishClip(1700);
    const beat=story?.beats[film.shot],gap=beat?.tick-t;
    const delay=!beat?40:!gap?(compact?640:1240):gap>0&&gap<=5?79:gap<0&&gap>=-4?57:29;
    timer=setTimeout(step,delay);
  }
  if(playing)timer=setTimeout(step,250);
}
function jumpAction(t){
  if(!film?.copy||!film.event)return;
  pause();film.playlist=false;
  $('#bug').hidden=true;
  t=Life.clamp(t,film.event.from,film.event.end);
  if(film.copy.tick-rows[selected].tick>t)startMotion();
  film.tracking=true;
  film.copy.run(rows[selected].tick+t-film.copy.tick);
  frameClip(true);
}
$('#rewind').onclick=()=>{
  const t=film.copy.tick-rows[selected].tick;
  jumpAction(film.event.beats.findLast(b=>b.tick<t)?.tick??film.event.from);
};
$('#advance').onclick=()=>{
  const t=film.copy.tick-rows[selected].tick;
  jumpAction(film.event.beats.find(b=>b.tick>t)?.tick??film.event.end);
};
function repeat(other=false){
  if(!film?.choices?.length)return;
  clearTimeout(timer);
  film.playlist=false;film.copy=null;
  if(other)film.index=(film.index+1)%film.choices.length;
  playIcon();runClip();
}
$('#restart').onclick=()=>repeat();
function resetMotion(){
  if(!film?.copy)return;
  film.copy=null;
  scene.setWorld(cache.get(rows[selected].tick),true);
  lens(false);scene.spotlight=null;
  $('#again').disabled=$('#another').disabled=true;$('#track').replaceChildren();
  displayStats(rows[selected]);
  $('#when').textContent='Эпоха '+fmt(rows[selected].epoch);
  $('#encounter').hidden=$('#evidence').hidden=true;
  findLabel('Другая группа');
  $('#source').textContent=clipLabel();
  draw();
}
$('#turns').onclick=()=>stories(true);
$('#other').onclick=()=>stories(false);
$('#reel').onclick=()=>{
  if(film)show(selected);
  else beginClip(0,true,undefined,true);
};
for(const b of document.querySelectorAll('[data-stage]'))b.onclick=()=>{
  if(film)beginClip(film.k,true,film.clip[b.dataset.stage]);
};
function drawMarks(width){
  const marks=$('#marks'),span=Math.max(1,endIndex()-lower);
  marks.replaceChildren();
  if(metric!=='total'&&!film)return;
  // Keep the list complete even if two markers would overlap on a phone.
  const edges=[-Infinity,-Infinity,-Infinity];
  for(const [k,c] of clips.entries()){
    if(film&&k!==film.k||c.i<lower||c.i>endIndex())continue;
    const x=Life.clamp((width-1)*(c.i-lower)/span,12,width-12);
    const lane=edges.findIndex(edge=>x>=edge);
    if(lane===-1)continue;
    const b=document.createElement('button');
    b.className=c.role;b.style.left=x+'px';
    b.style.top=(lane*27+6)+'px';edges[lane]=x+25;
    b.textContent=k+1;b.title=headline(c)+' · эпоха '+fmt(rows[c.i].epoch);
    b.setAttribute('aria-label',b.title);
    b.onclick=e=>{e.stopPropagation();beginClip(k)};
    marks.append(b);
  }
}
function stop(){
  pause();resetMotion();
}
function pause(){
  playing=false;clearTimeout(timer);
  $('#play').title=film?'Воспроизвести сцену':'Листать снимки';
  $('#play').setAttribute('aria-label',$('#play').title);
  $('#play path').setAttribute('d','M7 4v16l13-8z');
}
function navigate(key){
  const at=frames.findIndex(f=>f.tick>rows[selected].tick);
  const next=at<0?frames.length:at;
  return key>0?frames[next]:frames[next-(frames[next-1]?.tick===rows[selected].tick?2:1)];
}
function move(step,auto=false){
  if(film)return beginClip(film.k+step);
  const f=navigate(step);
  if(f)show(f.i,auto);else stop();
}
function playIcon(){
  playing=true;$('#play path').setAttribute('d','M6 4h4v16H6z M14 4h4v16h-4z');
  $('#play').title='Остановить показ';
  $('#play').setAttribute('aria-label',$('#play').title);
}
function play(){
  if(!ready||$('#play').disabled)return;
  if(playing){pause();return;}
  playIcon();
  if(film){film.playlist=false;runClip();return;}
  if(!navigate(1))show(0,true);else move(1,true);
}
function displayStats(r){
  $('#pop').textContent=fmt(r.total);$('#species').textContent=fmt(r.species);$('#gen').textContent=r.gen?fmt(r.gen):'—';
  $('#at').textContent='Эпоха '+fmt(r.epoch);
  const row=(name,value,i)=>'<div>'+(i!=null?'<i style="background:'+colors[i]+'"></i>':'')+name+'<b>'+fmt(value)+'</b></div>';
  $('#roles').innerHTML=roleKeys.map((key,i)=>row(meta.cycle&&!i?'Без питания':Life.ROLES[i],r[key],i)).join('');
  $('#mix').innerHTML=roleKeys.map((key,i)=>r[key]?'<i style="flex:'+r[key]+';background:'+colors[i]+'"></i>':'').join('');
  if(film){
    const {from,to}=film.clip,a=rows[from],b=rows[to];
    const change=k=>fmt(a[k])+' → '+fmt(b[k]);
    $('#extra').innerHTML='<div>Эпохи '+fmt(a.epoch)+' → '+fmt(b.epoch)+'</div>'+
      row('Хищники',change('hunters'),2)+row('Собиратели',change('foragers'),1)+
      row('Успешных охот за период',b.kills-a.kills);
  }else $('#extra').innerHTML=row('С глазами',r.sighted)+row('Успешных охот к эпохе',r.kills)+row('Скрещиваний к эпохе',r.crosses);
}
function story(){
  const last=rows.at(-1);
  $('#duration').textContent=fmt(last.epoch)+' эп.';
  $('#summary').textContent=(last.total?'На эпохе '+fmt(last.epoch)+' в мире '+animals(last.total)+'. ':'Мир вымер на эпохе '+fmt(last.epoch)+'. ')+
    'За весь прогон — '+count(last.born,'рождение','рождения','рождений')+' и '+kinds(last.ever)+'.';
  $('#events').replaceChildren();
  for(const p of points){
    const button=document.createElement('button'),v=p.value;
    const desc=p.kind==='growth'?fmt(v[0])+' → '+animals(v[1]):
      p.kind==='hunt'?fmt(v[0])+' за '+fmt(v[1])+' эп.':p.kind==='gen'?'Поколение '+fmt(v):
      p.kind==='return'?fmt(v)+' эп. без хищников':
      p.kind==='cross'?'Всего к эпохе — '+fmt(v):p.kind==='hunters'?'Осталось хищников — '+fmt(v):
      p.kind==='end'&&!v?'Живых особей нет':'Численность — '+fmt(v);
    button.innerHTML='<time>'+fmt(rows[p.i].epoch)+'</time><i></i><span>'+p.label+'<small>'+desc+'</small></span>';
    button.dataset.i=p.i;button.onclick=()=>show(p.i);
    $('#events').append(button);
  }
}
function controls(){
  const index=frames.findIndex(f=>f.i===selected);
  $('#count').textContent=index>=0?'Снимок '+(index+1)+' / '+frames.length:'Между снимками';
  $('#prev').disabled=!navigate(-1);$('#next').disabled=!navigate(1);
  $('#play').disabled=frames.length<2;
  $('#jump').value=rows[selected].epoch;
  for(const b of document.querySelectorAll('#strip button,#events button')){
    const active=+b.dataset.i===selected;
    b.classList.toggle('on',active);
    b.setAttribute('aria-current',active?'true':'false');
    if(active){
      const parent=b.parentElement;
      const rect=b.getBoundingClientRect(),outer=parent.getBoundingClientRect();
      if(parent===strip&&(rect.left<outer.left||rect.right>outer.right))
        parent.scrollLeft+=rect.left-outer.left-outer.width/2+rect.width/2;
      if(parent!==strip&&parent.scrollHeight>parent.clientHeight&&(rect.top<outer.top||rect.bottom>outer.bottom))
        parent.scrollTop+=rect.top-outer.top-outer.height/2;
    }
  }
  if(film){
    $('#count').textContent='Хайлайт '+(film.k+1)+' / '+clips.length;
    $('#prev').disabled=!film.k;$('#next').disabled=film.k===clips.length-1;
    moment();return;
  }
  if(selected<lower){lower=0;graph();}
  $('#cursor').style.left=((selected-lower)/Math.max(1,rows.length-1-lower)*100)+'%';
}
function draw(){
  if(!scene)return;
  scene.spotlight=null;
  if(film?.copy&&film.event&&$('#bug').hidden&&film.tracking){
    const b=film.event.beats[film.shot];
    scene.spotlight=new Set([b.actor.id,b.victim?.id,b.child?.id]);
  }
  scene.prepare(1);scene.draw(1);
  if(film?.copy&&film.event&&$('#bug').hidden)labels(film.event,film.copy.tick-rows[selected].tick);
  scene.overview($('#mini'));
}
function clearRecord(){
  recordPinned=false;
  $('#award').setAttribute('aria-pressed','false');
}
function inspect(b,award=false){
  if(!award)clearRecord();
  const box=$('#bug');
  box.hidden=!b;scene.selected=b?.id||0;
  if(b){
    const h=document.createElement('strong');
    h.textContent=scene.world.species.get(b.sp).name+' · №'+fmt(b.id);
    const line=document.createElement('div');
    line.textContent=fmt(Math.floor(b.age/Life.EPOCH))+' эп. '+fmt(b.age%Life.EPOCH)+' такт. · охот '+fmt(b.kills)+' · потомков '+fmt(b.kids);
    const cells=b.body.counts.map((n,k)=>n?Life.TYPES[k]+' ×'+n:'').filter(Boolean).join(' · ');
    box.replaceChildren(h,line,cells);
    box.title='Поколение '+fmt(b.gen)+' · '+fmt(b.age)+' тактов';
    if(award){
      scene.focus(b);
      scene.zoom=Life.clamp(Math.min(scene.w,scene.h)/(2*b.body.radius+116),.65,2.45);
      if(scene.w<680){
        scene.zoom=Math.min(scene.zoom,(scene.w*.39)/(2*b.body.radius+36));
        scene.pan(scene.w*.20,-scene.h*.035);
      }
    }
  }
  draw();
}
function chooseRecord(key,manual=true){
  const b=podium?.[key];
  if(!b)return;
  if(manual)stop();
  recordKey=key;recordPinned=true;
  const label=$('[data-record="'+key+'"]').textContent;
  $('#award span').textContent=label;
  $('#award').title=label+' среди живых в этом снимке';
  $('#award').setAttribute('aria-pressed','true');
  inspect(b,true);
}
function records(w,f){
  podium=Review.records(w.bugs);
  $('#records').hidden=!podium.age;
  $('#watch').hidden=!embedded||!w.bugs.length;
  $('#watch span').textContent=film?'Играть в мире':'Оживить';
  $('#watch').title=film?'Продолжить с этого такта в копии мира':'Запустить копию мира с эпохи '+fmt(w.epoch);
  $('#watch').onclick=()=>{
    // Continue from the exact tick on screen, even for a newborn.
    const inspected=!!film?.copy;
    const source=inspected?film.copy:w;
    pause();
    // A rotating checkpoint might have been replaced since the user opened
    // history. Carry that exact snapshot, or a reconstructed one, with us.
    const key=f?.key??'last',follow=scene.selected;
    const snapshot=key==='last'||inspected?JSON.stringify(source.snapshot()):null;
    window.frameElement.dispatchEvent(new CustomEvent('watch-record',{detail:{key,follow,snapshot}}));
  };
  for(const b of document.querySelectorAll('[data-record]')){
    const key=b.dataset.record,bug=podium[key];
    b.disabled=!bug;
    b.dataset.score=bug?(key==='age'?fmt(Math.floor(bug.age/Life.EPOCH))+' эп.':fmt(bug[key])):'—';
  }
  if(!podium[recordKey]){
    clearRecord();recordKey='age';$('#award span').textContent='Долгожитель';
  }
  if(recordPinned)chooseRecord(recordKey,false);
}
function recordList(open){
  $('#record-list').hidden=!open;
  $('#awards').setAttribute('aria-expanded',String(open));
}
$('#award').onclick=()=>chooseRecord(recordKey);
$('#awards').onclick=()=>recordList($('#record-list').hidden);
for(const b of document.querySelectorAll('[data-record]'))b.onclick=()=>{recordList(false);chooseRecord(b.dataset.record)};
document.addEventListener('click',e=>{if(!e.target.closest('#records'))recordList(false)});
function focus(){
  if(!scene)return;
  clearRecord();
  const w=scene.world;
  if(!w.bugs.length)return;
  // Prioritise encounters of different kinds, then cycle across distant groups.
  const groups=new Map();
  for(const b of w.bugs){
    const key=Math.floor(b.x/300)+Math.ceil(w.W/300)*Math.floor(b.y/300);
    if(!groups.has(key))groups.set(key,{bugs:[],roles:new Set(),kills:0});
    const g=groups.get(key);g.bugs.push(b);g.roles.add(b.body.role);g.kills+=b.kills;
  }
  const score=g=>g.roles.size*8+Math.min(3,g.kills)-Math.abs(g.bugs.length-6);
  const a=[...groups.values()].sort((a,b)=>score(b)-score(a));
  const group=a[autoFocus++%a.length];
  const mid=k=>group.bugs.reduce((n,b)=>n+b[k],0)/group.bugs.length;
  scene.focus({x:mid('x'),y:mid('y')});
  scene.zoom=group.bugs.length===1?2.1:Life.clamp(Math.min(scene.w,scene.h)/405,.75,1.65);
  scene.selected=0;$('#bug').hidden=true;draw();
}
function remember(tick,w){
  if(cache.size>=4&&!cache.has(tick))cache.delete(cache.keys().next().value);
  cache.set(tick,w);
}
function render(w,f){
  const r=rows[selected];
  if(w.tick!==r.tick||w.bugs.length!==r.total)throw Error('Карта не совпала с журналом. Обновите страницу.');
  remember(r.tick,w);
  const panel=$('#nutrients');
  panel.hidden=!w.cycle||!!film;
  if(w.cycle){
    const m=Life.mineralBudget(w),number=x=>x.toLocaleString('ru-RU',{maximumFractionDigits:2});
    panel.querySelector('div').innerHTML=Art.reservoirs.map(([k,name,color])=>
      '<p><i style="background:'+color+'"></i>'+name+'<b>'+number(m[k])+'</b></p>').join('')+
      '<p>Всего, ед.<b>'+number(m.total)+'</b></p>'+
      '<h3>Съедено частиц с начала прогона</h3>'+
      '<p>Водоросли<b>'+fmt(w.stats.grazed)+'</b></p>'+
      '<p>Планктон<b>'+fmt(w.stats.harvested)+'</b></p>'+
      '<p>Останки<b>'+fmt(w.stats.scavenged)+'</b></p>';
  }
  if(!scene){scene=new Art.Scene(field,w);scene.resize();}
  else scene.setWorld(w,true);
  scene.selected=0;autoFocus=0;
  $('#play').disabled=frames.length<2;
  records(w,f);
  if(w.bugs.length){if(!recordPinned)focus();shade('');}
  else{
    draw();
    shade('Популяция вымерла','Эпоха '+fmt(r.epoch)+' · '+fmt(r.born)+' рождений · '+fmt(r.kills)+' успешных охот','',selected>0);
    $('#nearest').textContent='К последним живым';
  }
  $('#source').textContent=f?.source==='verified'?'Восстановлено и проверено':f?'Сохранённый снимок':'Восстановлено по журналу';
  const open=$('#open');
  open.hidden=!f;
  if(f)open.href=f.key==='last'?'./':f.key;
  if(film){
    $('#source').textContent=clipLabel();
    prepareClip(w);return;
  }
  if(playing&&navigate(1))timer=setTimeout(()=>move(1,true),1900);else stop();
}
async function show(i,auto=false,highlight=false){
  if(film&&!highlight)closeClip();
  if(!auto)stop();
  recordList(false);
  $('#records').hidden=$('#watch').hidden=true;
  clearTimeout(timer);
  const id=++revision;
  job?.terminate();job=null;request?.abort();
  const r=rows[i],f=frames.find(v=>v.i===i);selected=i;
  history.replaceState(null,'','?tick='+r.tick);
  $('#when').textContent='Эпоха '+fmt(r.epoch);
  $('#source').textContent=f?'Снимок':'По журналу';
  $('#nutrients').hidden=true;
  $('#open').hidden=true;$('#bug').hidden=true;$('#nearest').textContent='Ближайший снимок';
  displayStats(r);controls();tell('');
  if(!f&&!cache.has(r.tick)){
    const recover=meta.compatible&&(meta.done||meta.state==='paused');
    if(recover&&bySeries&&film&&i===film.clip.i&&auto){
      $('#play').disabled=true;
      shade('Проверяю доступность снимка…');
      return seek();
    }
    stop();
    $('#play').disabled=true;
    shade('Эпоха '+fmt(r.epoch),'В журнале есть численность, но карта не сохранена.'+
      (recover?' Восстановление с предыдущего снимка может занять несколько минут.':''),
      recover?'Восстановить карту':'',true);
    return;
  }
  try{
    if(cache.has(r.tick)){render(cache.get(r.tick),f);return;}
    shade('Открываю снимок…');
    request=new AbortController();
    const data=await get('frame-'+f.key+'.json',request.signal);
    if(id===revision)render(Life.World.restore(data),f);
  }catch(e){if(id===revision){stop();shade('Не удалось открыть снимок',e.message);}}
}
async function seek(){
  const id=++revision;
  const target=rows[selected],start=navigate(-1);
  if(!start)return;
  try{
    if(bySeries){
      const state=await get('/series/state?id='+bySeries[1]);
      if(state.current)throw Error('Сейчас идёт другой расчёт. Сохранённые снимки остаются доступны.');
    }
    if(id!==revision)return;
    job=new Worker('review-worker.js');
    const fail=text=>{if(id===revision){stop();job.terminate();job=null;shade('Карта недоступна',text,'',true);}};
    job.onerror=()=>fail('Не удалось запустить восстановление.');
    job.onmessage=({data})=>{
      if(id!==revision)return;
      if(data.error){fail(data.error);return;}
      if(data.world){
        const w=Life.World.restore(data.world);job.terminate();job=null;render(w);return;
      }
      $('#shade p').textContent='Готово '+Math.round(100*(data.tick-start.tick)/(target.tick-start.tick))+'% · можно перейти к другому снимку';
    };
    shade('Восстанавливаю карту…','От эпохи '+fmt(Math.floor(start.tick/Life.EPOCH)),'',true);
    $('#nearest').textContent='Отменить и открыть ближайший снимок';
    job.postMessage({start,target});
  }catch(e){if(id===revision){stop();shade('Карта недоступна',e.message,'',true);}}
}
function nearest(){
  const living=frames.filter(f=>f.i!==selected&&rows[f.i].total);
  if(isEnd(selected)&&selected>0&&$('#nearest').textContent==='К последним живым')return show(selected-1);
  const f=living.sort((a,b)=>Math.abs(a.i-selected)-Math.abs(b.i-selected))[0];
  if(f)show(f.i);
}
function value(i){
  const r=rows[i];
  if(metric==='sighted')return r.total?Math.round(100*r.sighted/r.total):0;
  return ['kills','born'].includes(metric)?r[metric]-(rows[i-1]?.[metric]??0):r[metric];
}
function graph(){
  if(!ready)return;
  $('#trim').setAttribute('aria-pressed',String(!!lower));
  for(const b of document.querySelectorAll('[data-metric]'))b.classList.toggle('on',b.dataset.metric===metric);
  const W=plot.clientWidth,H=plot.clientHeight,d=Math.min(devicePixelRatio||1,2);
  if(!W||!H)return;
  chart.width=W*d;chart.height=H*d;
  const ctx=chart.getContext('2d');ctx.scale(d,d);
  const span=endIndex()+1-lower;
  // Preserve the peak of each pixel bucket and its exact role composition.
  const points=[];
  let max=metric==='sighted'?100:1;
  for(let i=lower;i<=endIndex();i++){
    const x=Math.floor((i-lower)*(W-1)/Math.max(1,span-1)),n=value(i);
    if(!points[x]||points[x].n<n)points[x]={i,n};
    if(n>max)max=n;
  }
  const compressed=metric==='total'&&!lower&&max>200;
  const y=n=>H-(H-10)*(compressed?Math.sqrt(n/max):n/max);
  const list=points.flatMap((p,x)=>p?[{...p,x}]:[]);
  if(metric==='total'){
    for(let k=2;k>=0;k--){
      ctx.beginPath();ctx.moveTo(0,H);
      for(const {x,i} of list){
        const r=rows[i];
        ctx.lineTo(x,y(r.photos+(k>0?r.foragers:0)+(k>1?r.hunters:0)));
      }
      ctx.lineTo(W,H);ctx.closePath();ctx.fillStyle=colors[k]+'df';ctx.fill();
    }
  }else{
    ctx.beginPath();ctx.moveTo(0,H);
    for(const {x,n} of list)ctx.lineTo(x,y(n));
    ctx.lineTo(W,H);ctx.closePath();ctx.fillStyle=metric==='kills'?'#ff9877':'#6dcfb2';ctx.fill();
  }
  ctx.font='11px system-ui';ctx.textBaseline='top';
  const label=fmt(max)+(compressed?' · √ шкала':metric==='sighted'?'% с глазами':'');
  ctx.fillStyle='#06171dc9';ctx.fillRect(0,0,ctx.measureText(label).width+8,17);
  ctx.fillStyle='#b8cdd0';ctx.fillText(label,4,2);
  for(const f of frames)if(f.i>=lower&&f.i<=endIndex()){
    const x=(W-1)*(f.i-lower)/Math.max(1,span-1);
    ctx.fillStyle='#e3f7ef50';ctx.fillRect(x,0,1,H);
    ctx.fillStyle='#d5fff2';ctx.beginPath();ctx.arc(x,H-3,2.4,0,Math.PI*2);ctx.fill();
  }
  drawMarks(W);
  const n=Math.min(span,Math.max(2,Math.floor(W/125)));
  $('#axis').innerHTML=Array.from({length:n},(_,i)=>'<span>'+fmt(rows[lower+Math.round(i*(span-1)/Math.max(1,n-1))].epoch)+'</span>').join('');
}
function hitIndex(e){
  const x=Life.clamp((e.clientX-plot.getBoundingClientRect().left)/plot.clientWidth,0,1);
  const i=lower+x*(endIndex()-lower);
  if(film){
    const c=film.clip;
    return Review.chapterStop(c,i);
  }
  const snap=frames.filter(f=>f.i>=lower).sort((a,b)=>Math.abs(a.i-i)-Math.abs(b.i-i))[0];
  return snap&&Math.abs(snap.i-i)*plot.clientWidth/Math.max(1,rows.length-1-lower)<4?snap.i:Math.round(i);
}
plot.onpointermove=e=>{
  if(!ready)return;
  const i=hitIndex(e),r=rows[i],tip=$('#tooltip');
  tip.hidden=false;
  tip.innerHTML='<strong>Эпоха '+fmt(r.epoch)+'</strong><br>'+animals(r.total)+' · '+kinds(r.species)+'<br>'+
    (metric==='total'?roleKeys.map((k,j)=>'<span style="color:'+colors[j]+'">● '+fmt(r[k])+'</span>').join(' &nbsp; '):
      (metric==='species'?'Видов':metric==='sighted'?'С глазами':metric==='kills'?'Охот за эпоху':'Рождений за эпоху')+' — '+fmt(value(i))+(metric==='sighted'?'%':''));
  tip.style.left=Life.clamp(e.clientX-plot.getBoundingClientRect().left+10,0,Math.max(0,plot.clientWidth-tip.offsetWidth))+'px';
};
plot.onpointerleave=()=>$('#tooltip').hidden=true;
plot.onclick=e=>{
  if(!ready)return;
  const i=hitIndex(e);
  if(film)return beginClip(film.k,true,i);
  if(metric==='total'&&!frames.some(f=>f.i===i)){
    const k=clips.findIndex(c=>i>=c.from&&i<=c.to);
    if(k>=0)return beginClip(k);
  }
  show(i);
};
$('#metrics').onclick=e=>{if(ready&&e.target.dataset.metric){metric=e.target.dataset.metric;graph();}};
$('#trim').onclick=()=>{if(!ready)return;lower=lower?0:trim;graph();if(selected<lower)show(frames.find(f=>f.i>=lower&&rows[f.i].total)?.i??lower);else controls();};
$('form').onsubmit=e=>{e.preventDefault();if(ready)show(Review.indexAt(rows,+$('#jump').value*Life.EPOCH));};
$('#prev').onclick=()=>move(-1);$('#next').onclick=()=>move(1);$('#play').onclick=play;
$('#seek').onclick=seek;$('#nearest').onclick=nearest;$('#find').onclick=()=>{
  if(film?.copy&&film.choices.length>1)return repeat(true);
  stop();focus();
};
document.addEventListener('keydown',e=>{
  if(!ready||e.altKey||e.ctrlKey||e.metaKey||e.target.matches('input,select'))return;
  if(e.code==='Escape'){
    if(!$('#record-list').hidden)recordList(false);
    else if(film)show(selected);
    else if(scene)inspect(null);
  }
  if(e.code==='ArrowRight'||e.code==='ArrowLeft'){e.preventDefault();move(e.code==='ArrowLeft'?-1:1);}
  if(e.code==='Space'&&!e.target.matches('button,a')){e.preventDefault();play();}
});
$('#mini').onclick=e=>{
  if(film)film.tracking=false;
  const r=e.target.getBoundingClientRect();
  scene.x=(e.clientX-r.left)/r.width*scene.world.W;scene.y=(e.clientY-r.top)/r.height*scene.world.H;draw();
};
field.onwheel=e=>{if(!scene)return;e.preventDefault();if(film)film.manualZoom=true;scene.magnify(scene.zoom*Math.exp(-e.deltaY*.0015),e.offsetX,e.offsetY);draw();};
for(const id of ['plus','minus'])$('#'+id).onclick=()=>{if(film)film.manualZoom=true;scene.magnify(scene.zoom*(id==='plus'?1.3:1/1.3));draw();};
field.onpointerdown=e=>{field.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,moved:false};};
field.onpointermove=e=>{
  if(!drag||!scene)return;
  const x=e.clientX-drag.x,y=e.clientY-drag.y;
  if(drag.moved||Math.abs(x)+Math.abs(y)>3){if(film)film.tracking=false;scene.pan(x,y);drag={x:e.clientX,y:e.clientY,moved:true};draw();}
};
field.onpointercancel=()=>drag=null;
field.onpointerup=e=>{
  if(!drag?.moved&&scene){
    const b=scene.pick(e.offsetX,e.offsetY);
    if(film?.copy){
      pause();
      film.tracking=false;
      inspect(b);
      if(!b){scene.selected=film.event?.beats[film.shot].actor.id||0;film.tracking=true;draw();}
    }else inspect(b);
  }
  drag=null;
};
new ResizeObserver(()=>{if(scene){
  scene.resize();
  if(film?.copy&&film.tracking&&film.event)trackScene(film.event,film.copy.tick-rows[selected].tick,true);
  draw();
}graph();}).observe($('#map'));
async function init(){
  const world=$('#world');
  meta=await get('review.json');
  if(bySeries&&!embedded){
    const [,id,num]=bySeries;
    $('#back').href='/series?id='+id;$('#back span').textContent='Прогресс';
    const {run}=await get('/series/state?id='+id);
    world.replaceChildren(...run.worlds.filter(v=>v.live).map(v=>new Option(v.seed.split(' · ')[0]+' · '+v.id,v.id,false,v.id===num)));
    world.onchange=()=>location.assign('../'+world.value+'/history');
  }else{world.replaceChildren(new Option(meta.seed));$('#back').href='../';}
  document.title=meta.seed+' · История прогона';
  $('#seed').textContent=meta.seed.split(' · ')[1]||'';
  const csv=await fetch('history.csv',{cache:'no-store'});
  if(!csv.ok)throw Error('Нет истории этого мира');
  rows=Review.parse(await csv.text(),meta.tick,Life.EPOCH);
  frames=meta.frames.map(f=>({...f,i:Review.indexAt(rows,f.tick)})).filter(f=>rows[f.i]?.tick===f.tick);
  if(!frames.length)throw Error('Нет доступных карт в этом прогоне');
  points=Review.moments(rows);
  story();makeChapters();
  $('#jump').min=rows[0].epoch;$('#jump').max=rows.at(-1).epoch;
  trim=Math.min(192,Math.floor((rows.length-1)/5));
  $('#trim').hidden=!trim;$('#trim').textContent='С '+fmt(rows[trim].epoch)+'-й';
  for(const f of frames){
    const b=document.createElement('button');
    b.dataset.i=f.i;b.textContent=f.i===0?'Старт':epochName(f.i);
    b.title='Эпоха '+fmt(rows[f.i].epoch)+' · '+animals(rows[f.i].total);
    b.onclick=()=>show(f.i);strip.append(b);
  }
  const key=new URLSearchParams(location.search);
  const best=points.find(p=>p.kind==='growth'&&frames.some(f=>f.i===p.i));
  const fallback=best?.i??frames.filter(f=>rows[f.i].total).at(-1)?.i??0;
  const i=key.has('tick')?Review.indexAt(rows,Number(key.get('tick'))):
    key.has('epoch')?Review.indexAt(rows,Number(key.get('epoch'))*Life.EPOCH):fallback;
  ready=true;
  const resume=embedded&&window.frameElement.clipState;
  const clip=resume?clips.findIndex(c=>c.i===resume.pivot&&resume.pos>=c.from&&resume.pos<=c.to):-1;
  const requested=Number(key.get('highlight'))-1;
  if(clips[requested])beginClip(requested);
  else if(clip>=0)beginClip(clip,false,Review.chapterStop(clips[clip],resume.pos),false,resume);
  else{graph();await show(i);}
}
init().catch(e=>{tell(e.message);shade('Не удалось открыть историю','Вернитесь в серию и выберите мир с сохранёнными данными.');});
