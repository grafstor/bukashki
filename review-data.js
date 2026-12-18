// The last animal can die *inside* an epoch. Keep the two rows with that
// epoch number distinct by using the exact checkpoint tick for the last row.
(function(scope){
'use strict';
const fields=['epoch','total','photos','foragers','hunters','species','sighted','gen','ever','born','deaths','kills','mutations','crosses','outcrosses','divisions'];
function parse(csv,lastTick,step=48){
  const first=csv.indexOf('\n'),header=csv.slice(0,first).trim().split(',');
  if(first<0||fields.some((k,i)=>header[i]!==k))throw Error('Неизвестный формат истории');
  const end=csv.length,width=fields.length;
  const rows=[];
  let at=first+1;
  while(at<end){
    const nl=csv.indexOf('\n',at),next=nl<0?end:nl;
    const line=csv.slice(at,next).trim();at=next+1;
    if(!line)continue;
    const values=line.split(',',width).map(Number);
    const tick=values[0]*step;
    if(tick>lastTick)break;
    if(values.length!==width||values.some(n=>!Number.isSafeInteger(n)||n<0)||values[1]!==values[2]+values[3]+values[4])
      throw Error('Ошибка в истории на строке '+(rows.length+2));
    const r={tick};
    for(let i=0;i<width;i++)r[fields[i]]=values[i];
    if(rows.length&&tick<rows.at(-1).tick)throw Error('Нарушен порядок эпох');
    rows.push(r);
  }
  if(!rows.length)throw Error('Нет записей для просмотра');
  if(rows.at(-1).epoch===Math.floor(lastTick/step))rows.at(-1).tick=lastTick;
  return rows;
}
function indexAt(rows,tick){
  let a=0,b=rows.length-1;
  while(a<b){const m=(a+b)>>1;if(rows[m].tick<tick)a=m+1;else b=m;}
  return a;
}
function matches(w,r){
  const c=w.history.at(-1),s=w.stats;
  return w.tick===r.tick&&w.bugs.length===r.total&&s.born===r.born&&s.deaths===r.deaths&&s.kills===r.kills&&
    s.crosses===r.crosses&&s.outcrosses===r.outcrosses&&s.divisions===r.divisions&&s.mutations===r.mutations&&w.lastSpecies===r.ever&&
    (!r.total||c.species===r.species&&c.maxGen===r.gen&&c.counts[0]===r.photos&&c.counts[1]===r.foragers&&c.counts[2]===r.hunters&&
      w.bugs.reduce((n,b)=>n+Number(b.body.eyes.length>0),0)===r.sighted);
}
// Choose moments from observations only. Do not infer causes from a count.
function moments(rows){
  const events=new Map(),last=rows.length-1;
  function add(i,label,value,kind){
    if(i>=0&&!events.has(i))events.set(i,{i,label,value,kind});
  }
  const start=rows[0],end=rows[last];
  add(0,'Основатели',start.total,'start');
  if(!last)return [...events.values()];
  add(last,end.total?'Последняя запись':'Вымирание',end.total,'end');
  let peak=0,gen=0,lastHunter=-1,low=0,from=0,to=0,growth=0,killAt=0,kills=0,firstCross=-1;
  const span=Math.min(50,Math.max(1,Math.floor(last/10)));
  let returned=-1,absence=0;
  for(let i=0;i<=last;i++){
    const r=rows[i];
    if(r.hunters){
      const gap=i-lastHunter-1;
      if(lastHunter>=0&&gap>absence){absence=gap;returned=i;}
      lastHunter=i;
    }
    if(r.total>rows[peak].total)peak=i;
    if(r.gen>rows[gen].gen)gen=i;
    if(r.total<rows[low].total)low=i;
    if(i>low&&r.total-rows[low].total>growth){
      growth=r.total-rows[low].total;from=low;to=i;
    }
    const n=r.kills-rows[Math.max(0,i-span)].kills;
    if(n>kills){killAt=i;kills=n;}
    if(r.crosses&&firstCross<0)firstCross=i;
  }
  if(growth>0){
    add(from,'Перед ростом',rows[from].total,'low');
    add(to,'Самый большой рост',[rows[from].total,rows[to].total],'growth');
  }
  if(kills)add(killAt,'Пик охоты',[kills,Math.min(span,killAt)],'hunt');
  if(absence>=10)add(returned,'Возвращение хищников',absence,'return');
  if(lastHunter>=0&&lastHunter<last)add(lastHunter,'Последние хищники',rows[lastHunter].hunters,'hunters');
  if(!end.total&&last>1)add(last-1,'Перед вымиранием',rows[last-1].total,'low');
  if(gen>0)add(gen,'Рекорд поколения',rows[gen].gen,'gen');
  if(firstCross>0)add(firstCross,'Первое скрещивание',rows[firstCross].crosses,'cross');
  if(peak>0&&rows[peak].total>1.05*start.total)add(peak,'Пик численности',rows[peak].total,'peak');
  return [...events.values()].sort((a,b)=>a.i-b.i);
}
// A passing lead in a single census is common. Confirm a change only when
// the challenger's average share clears 60% over a full trailing window.
// The marked row is the start of the majority near that confirmation.
function highlights(rows,frames){
  const clips=[],span=Math.min(96,Math.max(8,Math.floor(rows.length/12)));
  const live=frames.filter(f=>rows[f.i]?.total),roles=['foragers','hunters'];
  if(live.length<2)return clips;
  let leader='',since=0,frame=0;
  const sum=[0,0];
  for(let i=0;i<rows.length&&rows[i].total;i++){
    for(let k=0;k<2;k++){
      const role=roles[k];
      sum[k]+=rows[i][role]/rows[i].total;
      if(i>=span)sum[k]-=rows[i-span][role]/rows[i-span].total;
    }
    if(i<span-1)continue;
    const role=sum[0]>=span*.6?'foragers':sum[1]>=span*.6?'hunters':'';
    if(!role||role===leader)continue;
    if(leader){
      const ahead=j=>rows[j][role]*2>rows[j].total;
      let pivot=i-span+1;
      while(pivot>since&&ahead(pivot-1))pivot--;
      while(pivot<=i&&!ahead(pivot))pivot++;
      while(frame<live.length&&live[frame].i<pivot)frame++;
      if(frame>0&&frame<live.length){
        // Inserting a restored pivot must not move either neighbouring stop.
        // Keep the map, the census and the chart on the very same row.
        const exact=live[frame].i===pivot;
        const before=live[frame-1].i;
        const after=live[frame+Number(exact)]?.i??pivot;
        clips.push({i:pivot,role,from:before,to:after,before,after,exact,confirmed:i,span});
      }
    }
    leader=role;since=i;
  }
  return clips;
}
// Scrub only among the three actual stops in chapter mode.
function chapterStop(c,i){
  return Math.abs(i-c.i)<=Math.min(Math.abs(i-c.from),Math.abs(i-c.to))?c.i:i<c.i?c.from:c.to;
}
// Rank living individuals by measured lifetime, kills and offspring. Use
// age then id to make ties deterministic, even if a snapshot is reordered.
function records(bugs){
  const result={age:null,kills:null,kids:null};
  for(const b of bugs)for(const key of ['age','kills','kids']){
    const best=result[key];
    if(key!=='age'&&!b[key])continue;
    if(!best||b[key]>best[key]||b[key]===best[key]&&
      (b.age>best.age||b.age===best.age&&b.id<best.id))result[key]=b;
  }
  return result;
}
// Observe one disposable replay only. The server and the cached world stay
// untouched. In strike/bite the victim loses energy, then the hunter gains
// energy and is credited with a kill. Require all three, even in a crowd.
function encounters(L,w,target){
  const start=w.tick,firstKills=w.stats.kills;
  const checks=Array.isArray(target)?target:[target];
  if(!checks.length||checks.some((c,i)=>c.tick!==start+(i+1)*L.EPOCH))
    throw Error('Для эпизода нужны последовательные полные эпохи.');
  const origin=new Map(w.bugs.map(b=>[b.id,{x:b.x,y:b.y}]));
  const battles=[],wounds=[],meals=new Map(),children=new Map(),species=new Map();
  const near=(a,b)=>Math.hypot(L.delta(a.x-b.x,w.W),L.delta(a.y-b.y,w.H));
  const tag=b=>({id:b.id,sp:b.sp,name:w.species.get(b.sp).name,role:b.body.role});
  for(const b of w.bugs){
    if(!species.has(b.sp))species.set(b.sp,{size:0,now:0,wins:0,own:0,fed:0});
    species.get(b.sp).size++;
  }
  function event(a){
    const group=w.bugs.filter(b=>b.energy>0&&b.body.role===a.body.role&&near(a,b)<=160);
    return {actor:tag(a),tick:w.tick-start,group:group.length,kin:group.filter(b=>b.sp===a.sp).length,
      approach:Math.round(near(a,origin.get(a.id))),species:species.get(a.sp)};
  }
  function observe(b,key,watch){
    let value=b[key];
    Object.defineProperty(b,key,{enumerable:true,configurable:true,get(){return value},
      set(next){const old=value;value=next;watch(old,next)}});
  }
  let loss,gain;
  // A non-lethal strike is also worth showing when the same pair meets
  // again. The engine increments strikes after both energy transfers.
  if(w.ecology)observe(w.stats,'strikes',()=>{
    if(loss?.tick!==w.tick||gain?.tick!==w.tick||loss.b.energy<=0)return;
    const a=gain.b,b=loss.b;
    if(a!==b&&b.flash===7&&near(a,b)<=a.body.radius+b.body.radius){
      wounds.push({tick:w.tick-start,actor:tag(a),victim:tag(b),injury:true,
        before:loss.old,after:b.energy,energy:gain.value-gain.old});
    }
  });
  function track(b){
    observe(b,'energy',(old,value)=>{
      if(old>value&&value>=0)loss={b,tick:w.tick,old};
      if(value>old&&b.body.role===L.HUNTER)gain={b,tick:w.tick,old,value};
    });
    if(b.body.role===L.HUNTER)observe(b,'kills',(old,value)=>{
      if(value!==old+1||gain?.b!==b||gain.tick!==w.tick||loss?.tick!==w.tick)return;
      const victim=loss.b;
      if(victim===b||victim.energy!==0||victim.flash!==7||near(b,victim)>b.body.radius+victim.body.radius)return;
      if(species.has(b.sp)){
        const s=species.get(b.sp);
        s.wins++;
        if(b.sp===victim.sp)s.own++;
      }
      battles.push({...event(b),victim:tag(victim),cool:victim.window?0:victim.cool,
        before:gain.old,after:gain.value,drain:loss.old,kills:value,x:victim.x,y:victim.y,outline:Array.from(victim.xy)});
      loss=gain=null;
    });
  }
  for(const b of w.bugs)track(b);
  // A meal can take several ticks. Attribute partial bites to the eater
  // only while World.eat is running, excluding movement and reproduction.
  const eat=w.eat;
  w.eat=function(b,p){
    const before=b.energy;
    eat.call(this,b,p);
    if(b.energy>before&&b.body.role===L.FORAGER&&!origin.get(b.id)?.born){
      if(!meals.has(b.id)){
        meals.set(b.id,{...event(b),bites:[]});
        if(species.has(b.sp))species.get(b.sp).fed++;
      }
      meals.get(b.id).bites.push({tick:w.tick-start,gain:b.energy-before});
    }
  };
  for(const check of checks){
    while(w.tick<check.tick&&w.bugs.length){
      const last=w.lastId;
      w.step();
      for(const b of w.bugs)if(b.id>last){
        track(b);
        origin.set(b.id,{x:b.x,y:b.y,born:w.tick-start});
        for(const id of [b.parent,b.coParent])if(id){
          if(!children.has(id))children.set(id,[]);
          children.get(id).push({tick:w.tick-start,...tag(b)});
        }
      }
    }
    if(!matches(w,check))throw Error('Эпизод расходится с журналом.');
  }
  const survivors=new Set(w.bugs.map(b=>b.id));
  for(const b of w.bugs)if(species.has(b.sp))species.get(b.sp).now++;
  const all=[...battles,...meals.values()];
  const list=all.filter(e=>survivors.has(e.actor.id)&&!origin.get(e.actor.id).born&&(!e.victim||!origin.get(e.victim.id).born));
  for(const e of list)e.child=children.get(e.actor.id)?.find(v=>v.tick>=e.tick);
  for(const e of all){
    e.energy=e.victim?e.after-e.before:e.bites.reduce((n,v)=>n+v.gain,0);
  }
  return {list,kills:w.stats.kills-firstKills,battles,wounds,children,duration:w.tick-start,W:w.W,H:w.H};
}
// Prefer a visible approach, a nearby group and a subsequent birth. Keep
// contrasting encounters close together, including predator vs predator.
function scenes(report,role,L){
  const battles=role==='hunters';
  const score=e=>Math.min(e.approach,70)/5-Math.abs(e.tick-25)+Math.min(e.energy,200)/15+
    (e.child&&e.child.tick>e.tick&&e.child.tick<L.EPOCH?20:0)+
    (e.kin>1?12:0)+(e.group>1?7:0)+(e.species.now>e.species.size?5:0);
  let list=report.list.filter(e=>!!e.victim===battles);
  if(!list.length)list=report.list.slice();
  list.sort((a,b)=>score(b)-score(a));
  if(list[0]?.victim){
    const other=list.findIndex(e=>e.victim.role!==list[0].victim.role);
    if(other>1)list.splice(1,0,list.splice(other,1)[0]);
  }
  return list;
}
// Construct a story only from linked individuals. A location or two identical
// species names alone never establish that the winner became the next victim.
function sequences(report,role,L){
  const paths=new Map(),chains=[],families=[];
  const dist=(a,b)=>Math.hypot(L.delta(a.x-b.x,report.W),L.delta(a.y-b.y,report.H));
  for(const hit of report.battles){
    const pathsHere=[[hit]];
    for(const id of [hit.actor.id,hit.victim.id]){
      for(const path of paths.get(id)||[]){
        const last=path.at(-1),gap=hit.tick-last.tick;
        if(gap<9||gap>90||dist(last,hit)>260||path.length>=5)continue;
        const extended=[...path,hit];
        pathsHere.push(extended);
        chains.push(extended);
      }
    }
    paths.set(hit.actor.id,pathsHere);
  }
  function rank(path){
    let score=path.length*100-path[0].tick*.15;
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i];
      if(a.actor.id===b.victim.id)score+=16;
      score-=dist(a,b)/18;
    }
    return score;
  }
  const used=new Set(),stories=[];
  for(const hits of chains.sort((a,b)=>rank(b)-rank(a))){
    if(hits.some(e=>used.has(e)))continue;
    const beats=[];
    for(const [i,e] of hits.entries()){
      used.add(e);
      const wound=report.wounds.find(p=>p.actor.id===e.actor.id&&p.victim.id===e.victim.id&&
        p.tick>=(beats.at(-1)?.tick??e.tick-32)+7&&p.tick<=e.tick-8);
      if(wound&&beats.length+hits.length-i<7)beats.push(wound);
      beats.push({...e,child:undefined});
      const child=report.children.get(e.actor.id)?.find(c=>c.tick>=e.tick+6&&
        c.tick<=Math.min(e.tick+25,(hits[i+1]?.tick??report.duration+1)-6));
      if(child&&beats.length+hits.length-i<=7)beats.push({actor:e.actor,tick:child.tick,child});
    }
    const turns=hits.filter((e,i)=>i&&e.victim.id===hits[i-1].actor.id).length;
    stories.push({kind:'hunt',beats,turns});
    if(stories.length===6)break;
  }
  for(const meal of report.list){
    if(!meal.bites)continue;
    const births=(report.children.get(meal.actor.id)||[]).filter(c=>c.tick>meal.tick+3);
    if(births.length<2)continue;
    const beats=[];
    let since=0;
    for(const child of births.slice(0,4)){
      const bites=meal.bites.filter(b=>b.tick>since&&b.tick<=child.tick);
      if(bites.length&&bites[0].tick+4<=child.tick&&beats.length<5){
        beats.push({actor:meal.actor,tick:bites[0].tick,bites});
      }
      beats.push({actor:meal.actor,tick:child.tick,child});
      since=child.tick;
    }
    if(!beats[0].bites)continue;
    families.push({kind:'family',beats,births:births.length,gain:meal.energy});
  }
  families.sort((a,b)=>b.births-a.births||b.gain-a.gain);
  const candidates=role==='foragers'?[...families.slice(0,3),...stories]:stories;
  for(const story of candidates){
    story.from=Math.max(0,story.beats[0].tick-26);
    story.end=Math.min(report.duration,story.beats.at(-1).tick+12);
  }
  return candidates;
}
const api={sequences,encounters,scenes,parse,indexAt,matches,moments,highlights,chapterStop,records};
if(typeof module!=='undefined')module.exports=api;else scope.Review=api;
})(globalThis);
