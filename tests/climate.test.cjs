'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const L=require('../kernel/engine.js');
const {EPOCH,YEAR,QUARTER,World,BRAIN,CORE,LEAF,FIN,SHELL,MOUTH}=L;
const snapshot=w=>JSON.stringify(w.snapshot());
const clone=w=>World.restore(JSON.parse(snapshot(w)));
function pool(reproduction='mixed'){
  const w=new World('Прибой',{climate:true,cycle:false,food:0,currents:false,dayCycle:false,seasons:false,mutation:0,reproduction},0);
  L.indexRocks(w,[]);
  for(const p of w.patches)p.items=[];
  return w;
}
function add(w,x,value,parts=[[1,0,MOUTH],[-1,0,FIN]]){
  const g={genes:[[0,0,CORE],...parts],optical:true,drive:1,gut:.5,
    brain:Array(BRAIN.WEIGHTS).fill(0),senses:Array((BRAIN.HIDDEN+BRAIN.ACTIONS.length)*L.LOCAL.length).fill(0)};
  g.brain[(BRAIN.HIDDEN+4)*BRAIN.WIDTH+BRAIN.BIAS]=value;
  const body=L.build(g,true,w.metabolism);
  const b=w.spawn(g,body,w.newSpecies(g,body.role),x,500,0,1.3*body.birth);
  b.age=150;b.mind.output[4]=Math.sign(value);
  return b;
}
test('Смешение геномов сохраняет обе линии, целые нейроны и связные тела с глазами',()=>{
  const w=new World('Прибой',{climate:true},40),rng=new L.Random('семьи');
  let a=w.bugs[0].genome,b=w.bugs[1].genome,eyes=0;
  for(let k=0;k<400;k++){
    const before=JSON.stringify([a,b]);
    const {genome:g,cells,rows,origins,neurons}=L.recombine(a,b,rng);
    assert.ok(L.connected(g.genes));
    assert.equal(g.genes.length,Math.round((a.genes.length+b.genes.length)/2));
    assert.ok(Math.min(...cells)>0&&Math.min(...rows)>=2);
    for(const [j,gene] of g.genes.entries()){
      if(!j)continue;
      const src=[a,b][origins[j]].genes.find(([q,r])=>q===gene[0]&&r===gene[1]);
      assert.deepEqual(gene,src);
      if(gene[2]===L.EYE){eyes++;assert.ok(gene[3].filter.length);}
    }
    for(const [i,p] of neurons.entries())for(const [field,size] of [['brain',BRAIN.WIDTH],['senses',L.LOCAL.length]]){
      const row=genome=>genome[field].slice(i*size,(i+1)*size);
      assert.deepEqual(row(g),row([a,b][p]));
    }
    const next=L.mutate(g,L.build(g).role,rng,true);
    assert.equal(JSON.stringify([a,b]),before);
    a=next;b=rng.pick(w.bugs).genome;
  }
  assert.ok(eyes>0);
});
test('Встреча на стыке карты оплачивается обоими родителями ровно один раз',()=>{
  const w=pool(),a=add(w,33,30),b=add(w,w.W-33,24),c=add(w,113,26);
  const total=a.energy+b.energy;
  w.pairAdults();
  const child=w.bugs.at(-1);
  assert.deepEqual([child.parent,child.coParent,child.coSpecies],[a.id,b.id,b.sp]);
  assert.deepEqual([a.kids,b.kids,c.kids],[1,1,0]);
  assert.equal(w.stats.born,1);assert.equal(w.stats.outcrosses,1);
  assert.equal(w.stats.mutations,0);
  assert.ok(Math.abs(total-a.energy-b.energy-child.body.birth)<1e-8);
  assert.equal(child.energy,.69*child.body.birth);
  assert.equal(child.gen,Math.max(a.gen,b.gen)+1);
  assert.ok(!L.compatible(a,child)&&!L.compatible(child,b));
  assert.ok(!L.compatible(child,{...c,parent:b.id}));
  assert.equal(snapshot(w),snapshot(clone(w)));
  const {roots}=L.lineages(w);
  assert.equal(roots.reduce((n,r)=>n+r.total,0),w.bugs.length);
});
test('Пара требует близости, сходства тела, возраста, энергии и согласия обоих',()=>{
  for(const reason of ['distance','shape','age','energy','signal','blocked']){
    const w=pool(),a=add(w,500,35),b=add(w,570,21,reason==='shape'?[[1,0,SHELL],[-1,0,LEAF]]:undefined);
    if(reason==='distance')b.x=720;
    if(reason==='age')b.age=130;
    if(reason==='energy')b.energy=b.body.birth;
    if(reason==='signal')a.mind.output[4]=-1;
    if(reason==='blocked')w.spawn=()=>null;
    const energy=a.energy+b.energy;
    w.pairAdults();
    assert.equal(w.bugs.length,2,reason);assert.equal(w.stats.crosses,0);
    assert.equal(a.energy+b.energy,energy);
  }
});
test('В смешанном режиме пара приоритетна, при строгом одиночка не делится',()=>{
  for(const mode of L.MODES)for(const paired of [true,false]){
    const w=pool(mode);
    const a=add(w,500,40);
    a.energy=1.6*a.body.birth;
    if(paired)add(w,570,24);
    w.run(BRAIN.DECISION);
    assert.equal(w.stats.crosses,+(paired&&mode!=='divide'),mode);
    assert.equal(w.stats.divisions,+(mode==='divide'||mode==='mixed'&&!paired),mode);
    assert.equal(w.stats.crosses+w.stats.divisions,w.stats.born);
  }
});
test('Перенос v5 сохраняет геномы и решения. Погода воспроизводится после смены проливов',()=>{
  const old=new World('Пролив',{ecology:true},24).run(17);
  old.tick=240*EPOCH-31;
  const before=snapshot(old),w=L.climatize(old);
  assert.equal(snapshot(old),before);
  assert.deepEqual(w.bugs.map(b=>[b.genome,b.mind]),old.bugs.map(b=>[b.genome,b.mind]));
  w.run(31);
  const resumed=clone(w);
  assert.equal(snapshot(w.run(EPOCH+1)),snapshot(resumed.run(EPOCH+1)));
  assert.equal(w.expand(2).snapshot().version,6);
  assert.throws(()=>L.climatize(w));
});
test('Голодный период перемещает кормовые зоны, оставляет убежища и заканчивается',()=>{
  const w=new World('Прилив',{climate:true,seasons:true,currents:true,dayCycle:true},18);
  const phase=epoch=>{
    w.tick=EPOCH*epoch;
    L.weather(w);
    return w.patches.map(p=>[p.base,p.food,p.dx,p.dy]);
  };
  const abundance=phase(1.5*QUARTER);
  const scarcity=phase(2.5*QUARTER);
  assert.equal(w.famine,1);assert.equal(L.calendar(w).phase,2);
  const sum=a=>a.reduce((s,p)=>s+p[1],0);
  assert.ok(sum(scarcity)<sum(abundance)*.12);
  assert.ok(scarcity.some(p=>p[0]>.25)&&scarcity.some(p=>p[0]<.02));
  assert.ok(sum(phase(3.5*QUARTER))>sum(scarcity));
  assert.equal(w.famine,0);
  assert.notDeepEqual(phase(YEAR+2.5*QUARTER),scarcity);
  assert.ok(w.famine>0&&w.famine<1);
  w.settings.seasons=false;w.settings.currents=false;
  assert.deepEqual(phase(0),phase(2.5*QUARTER));
  assert.equal(w.famine,0);
  assert.ok(w.patches.every(p=>!p.dx&&!p.dy));
});
test('Чистый старт не наследует историю, поколения или решения из прогонов',()=>{
  const w=new World('Прилив',{climate:true,scale:2});
  assert.equal(w.epoch,0);assert.equal(w.tick,0);
  assert.equal(w.bugs.length,672);assert.equal(w.census().ranked.length,48);
  // Founders have staggered ages, but no parents, decisions or experience.
  assert.ok(w.bugs.every(b=>b.parent===0&&!b.coParent&&b.gen===1&&b.age<400&&
    !b.mind.last&&!b.trace.length&&!b.kids&&!b.kills&&b.genome===w.species.get(b.sp).genome));
  assert.ok(Object.values(w.stats).every(n=>n===0));
  assert.deepEqual(w.families,[]);
  assert.deepEqual(w.history.map(v=>v.epoch),[0]);
});
test('Расход кислорода, восстановление сил и частичное питание сохраняются',()=>{
  const w=pool(),a=add(w,500,-30),p=w.patches[L.index(a.x,a.y,w.NX)];
  w.settings.seasons=true;L.weather(w);
  a.breath=.15;p.oxygen=0;
  w.step();
  assert.ok(a.breath<.15&&a.budget.respiration>0);
  p.oxygen=.99;w.step();assert.ok(a.breath>.15&&p.oxygen<.99);
  const pellet={x:a.x+a.xy[2],y:a.y+a.xy[3],rich:false,expires:w.tick+90};
  p.items.push(pellet);
  const energy=a.energy;
  w.eat(a,p);
  assert.equal(pellet.left,.9);assert.equal(w.stats.harvested,0);
  assert.equal(snapshot(w),snapshot(clone(w)));
  for(let i=0;i<9;i++)w.eat(a,p);
  assert.equal(p.items.length,0);assert.equal(w.stats.harvested,1);
  assert.ok(Math.abs(a.energy-energy-84*(1-.48*a.genome.gut))<1e-8);
});
test('Повреждённые состояния среды и родства отклоняются при импорте',()=>{
  const w=pool();add(w,500,40);add(w,570,24);w.pairAdults();
  for(const bad of [s=>s.patches[0].oxygen=-1,s=>s.bugs[0].breath=2,
    s=>s.bugs.at(-1).coParent=s.lastId,s=>s.settings.reproduction='bad',
    s=>s.families[0].origins.push(2),s=>s.families[0].child.genome.brain.pop(),
    s=>s.families[0].a.id=s.families[0].b.id,s=>s.stats.crosses=-1,
    s=>s.bugs[0].budget.solar=10,s=>s.metabolism='yes']){
    const s=JSON.parse(snapshot(w));bad(s);assert.throws(()=>World.restore(s));
  }
});
test('Продолжение мира v6 одним фоновым процессом совпадает с обычным расчётом',async t=>{
  const lab=require('../server/lab.cjs').createLab();
  t.after(()=>lab.close());
  const w=new World('Берег',{climate:true,reproduction:'cross'},58).run(EPOCH);
  lab.command('start',{snapshot:JSON.parse(snapshot(w)),engine:'auto',threads:1,epochs:3});
  for(let i=0;i<400;i++){
    const [job]=lab.status().jobs;
    if(job.state==='error')assert.fail(job.error);
    if(job.state==='done'){
      assert.ok(job.climate);assert.equal(job.engine,'js');
      assert.equal(job.epoch,4);
      assert.equal(lab.snapshot(job.id),snapshot(w.run(3*EPOCH)));
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.fail('Фоновый расчёт не завершился');
});
test('Без минералов лист не приносит энергию. Истощение участка замедляет рост',()=>{
  const balance=stock=>{
    const w=pool(),a=add(w,528,-8,[[1,0,LEAF],[-1,0,LEAF]]);
    const p=w.patches[L.index(a.x,a.y,w.NX)];
    p.stock=stock;p.recharge=0;p.base=1;
    const start=a.energy;
    w.step();
    const gain=a.energy-start+a.budget.total;
    assert.ok(Math.abs(gain-a.budget.solar)<1e-8);
    return {gain,stock:p.stock,limit:a.body.photoLimit,basal:a.body.basal};
  };
  assert.ok(Math.abs(balance(0).gain)<1e-8);
  const rich=balance(1);
  assert.ok(rich.gain>rich.basal&&rich.stock<1&&Math.abs(rich.gain-rich.limit)<1e-8);
  assert.ok(balance(.2).gain<rich.gain*.41);
});
test('Даже на полном свету листья не покрывают содержание активных органов',()=>{
  const w=pool(),founders=new World('Оптика',{climate:true},8);
  const eye=founders.bugs.flatMap(b=>b.genome.genes).find(c=>c[2]===L.EYE)[3];
  for(const organ of [FIN,L.EYE,MOUTH,L.FANG])for(let n=1;n<=L.MAX_CELLS-2;n++){
    const genes=[[0,0,CORE],...Array.from({length:n},(_,i)=>[i+1,0,LEAF]),[-1,0,organ,eye]];
    const g={genes,drive:1,optical:true,senses:[]};
    for(const body of [L.build(g,true,true),w.buildBody(g)])assert.ok(body.photoLimit<body.basal);
  }
  const parts=Array.from({length:20},(_,i)=>[i+1,0,LEAF]);
  const b=add(w,620,40,[...parts,[-1,0,FIN],[0,1,L.EYE,eye],[0,-1,FIN]]);
  for(const p of w.patches){p.base=p.stock=1;p.recharge=0;}
  b.energy=b.body.birth*.69;
  const start=b.energy;
  w.step();
  assert.ok(b.budget.solar>0&&b.budget.solar<b.budget.total&&b.energy<start);
  assert.ok(b.body.visionCost>0&&b.body.finCost>0);
  w.run(b.body.life);
  assert.equal(w.stats.born,0);assert.equal(w.bugs.length,0);
});
test('Цена органов наследуется от версии мира, в том числе после загрузки и расширения',()=>{
  const w=new World('Прилив',{climate:true,cycle:false});
  const old=new World(w.seed,{climate:true,organBalance:false});
  assert.equal(w.snapshot().organBalance,'sharedGut');
  assert.ok(!Object.hasOwn(old.snapshot(),'organBalance'));
  assert.ok(!clone(old).expand(2).organBalance);
  const a=clone(w),b=clone(old);
  assert.deepEqual(a.bugs.map(v=>v.genome),b.bugs.map(v=>v.genome));
  assert.ok(a.bugs.some(v=>v.body.visionCost>0&&v.body.cutting));
  for(const [i,v] of a.bugs.entries()){
    const x=v.body,y=b.bugs[i].body;
    assert.equal(x.birth,y.birth);
    assert.equal(x.photoLimit,y.photoLimit);
    assert.equal(x.finCost,y.finCost);
    if(x.eyes.length)assert.ok(x.visionCost>0&&x.visionCost<y.visionCost);
    if(x.cutting)assert.ok(x.basal<y.basal);
    if(x.rooted)assert.ok(x.life>y.life);else assert.equal(x.life,y.life);
  }
  assert.equal(snapshot(a.run(2*EPOCH)),snapshot(w.run(2*EPOCH)));
  assert.equal(snapshot(b.run(2*EPOCH)),snapshot(old.run(2*EPOCH)));
});
test('Цена дополнительных ртов растёт постепенно, старый обмен веществ сохраняется',()=>{
  const active=pool(),prior=clone(new World('Прибой',{climate:true,organBalance:true},0));
  assert.equal(prior.snapshot().organBalance,true);
  for(let n=1;n<10;n++){
    const genes=[[0,0,CORE],...Array.from({length:n},(_,i)=>[i+1,0,MOUTH])];
    const g={genes,drive:1,optical:true,senses:[]};
    const a=active.buildBody(g),b=prior.buildBody(g);
    assert.equal(a.mouthCost,b.mouthCost);
    assert.equal(b.gutCost,0);
    assert.equal(a.gutCost,.006*Math.max(0,n-3)**2);
    assert.equal(a.basal,b.basal+a.gutCost);
  }
  assert.throws(()=>World.restore({...prior.snapshot(),organBalance:'unknown'}));
});
test('Для тяги и поворота нужен хотя бы один рабочий жгутик',()=>{
  const w=pool(),v={};
  const plant=add(w,500,0,[[1,0,LEAF],[-1,0,LEAF]]),swimmer=add(w,800,0);
  L.propulsion(plant.body,[],1,1,v);
  assert.deepEqual([v.forward,v.lateral,v.omega,v.movement,v.rotation],[0,0,0,0,0]);
  L.propulsion(swimmer.body,[],1,1,v);
  assert.ok(v.movement>0&&v.rotation>0);
  swimmer.repair[2]=30;
  L.propulsion(swimmer.body,swimmer.repair,1,1,v);
  assert.deepEqual([v.forward,v.lateral,v.omega,v.movement,v.rotation],[0,0,0,0,0]);
});
test('Старые снимки с постоянными кормовыми пятнами сохраняют распределение планктона',()=>{
  const old=new World('Отмель',{climate:true,metabolism:false},32);
  const w=new World('Отмель',{climate:true,roaming:false},32);
  const rates=w=>w.patches.map(p=>p.food*Math.sqrt(p.light));
  const total=w=>rates(w).reduce((s,v)=>s+v,0);
  assert.ok(Math.abs(total(old)-total(w))<1e-9);
  assert.ok(Math.max(...rates(w))>Math.max(...rates(old)));
  assert.deepEqual(w.bugs.map(b=>b.genome),old.bugs.map(b=>b.genome));
  const saved=clone(old);
  assert.ok(saved.competition&&!saved.metabolism&&clone(w).metabolism);
  assert.equal(snapshot(old.run(100)),snapshot(saved.run(100)));
});
test('В занятой колонии нет места для рождения. В свободной потомки не перекрываются',()=>{
  const w=pool(),a=add(w,500,40);
  for(let y=364;y<645;y+=15)for(let x=364;x<645;x+=15)add(w,x,-8).y=y;
  const start=a.energy,n=w.bugs.length;
  w.divide(a);
  assert.equal(w.bugs.length,n);assert.equal(a.energy,start);
  assert.equal(a.kids,0);assert.equal(w.stats.born,0);
  const free=pool(),b=add(free,8,36);
  for(let i=0;i<5;i++){b.energy=b.body.birth*1.6;free.divide(b);}
  assert.ok(free.bugs.length>2);
  for(const [i,p] of free.bugs.entries())for(const q of free.bugs.slice(i+1)){
    for(let k=0;k<p.xy.length;k+=2)for(let j=0;j<q.xy.length;j+=2){
      const dx=L.delta(p.x-q.x,free.W)+p.xy[k]-q.xy[j],dy=L.delta(p.y-q.y,free.H)+p.xy[k+1]-q.xy[j+1];
      assert.ok(dx*dx+dy*dy>=4*L.R**2-1e-9);
    }
  }
});
test('Старое сохранение v6 сохраняет старые правила. Новые правила воспроизводимы',()=>{
  const old=new World('Прилив',{climate:true,competition:false},15);
  assert.ok(!clone(old).competition);
  assert.equal(snapshot(old),snapshot(clone(old)));
  const w=new World('Волна',{climate:true},100).run(EPOCH*3+2);
  const after=clone(w);
  assert.ok(after.competition);
  assert.equal(snapshot(w.run(EPOCH*3)),snapshot(after.run(EPOCH*3)));
});
test('В обычном мире постоянный свет, нет смены проливов, течений и кислородного долга',()=>{
  const w=new World('Скалы',{climate:true},25);
  assert.ok(w.steady&&!w.settings.currents&&!w.settings.dayCycle&&!w.settings.seasons);
  const a=w.bugs[0],places=w.patches.map(p=>[p.light,p.food,p.recharge]);
  for(const p of w.patches){p.oxygen=0;p.items=[];}
  w.tick=240*EPOCH-1;w.step();
  assert.equal(w.famine,0);assert.deepEqual(w.closed,[]);
  assert.deepEqual(w.patches.map(p=>[p.light,p.food,p.recharge]),places);
  assert.ok(w.patches.every(p=>!p.dx&&!p.dy));
  assert.equal(a.breath,1);assert.equal(a.budget.respiration,0);
});
test('Один регулятор меняет стартовые запасы и скорость пополнения, сохраняя геномы',()=>{
  const w=new World('Скалы',{climate:true,cycle:false},20),rich=new World('Скалы',{climate:true,cycle:false,food:100},20);
  const fraction=L.RESOURCE_DEFAULTS.food/100;
  assert.ok(fraction>0&&fraction<.3);
  assert.equal(w.settings.food,L.RESOURCE_DEFAULTS.food);assert.equal(w.patches[0].stock,fraction);
  assert.deepEqual(w.bugs.map(b=>b.genome),rich.bugs.map(b=>b.genome));
  assert.ok(w.patches.flatMap(p=>p.items).length<rich.patches.flatMap(p=>p.items).length*.3);
  assert.ok(w.patches.every((p,i)=>Math.abs(p.recharge-fraction*rich.patches[i].recharge)<1e-12));
});
test('Фронт планктона проходит через карту, не зависит от населения и не оставляет вечной кормушки',()=>{
  const w=new World('Косяк',{climate:true,cycle:false,food:100},0);
  assert.ok(w.roaming&&w.steady);
  L.indexRocks(w,[]);
  for(const p of w.patches){p.items=[];p.stock=1;}
  const at=t=>L.shoalAt(w,w.routes[0],t);
  const a=at(1),b=at(31*EPOCH);
  assert.ok(Math.hypot(L.delta(a.x-b.x,w.W),L.delta(a.y-b.y,w.H))>192);
  const rng=w.rng.state;
  for(const route of w.routes)for(const t of [0,1,1e7,48e6]){
    const p=L.shoalAt(w,route,t);
    assert.ok(p.x>=0&&p.x<w.W&&p.y>=0&&p.y<w.H);
  }
  assert.equal(w.rng.state,rng);
  w.step();
  const items=()=>w.patches.flatMap(p=>p.items);
  const first=items();
  assert.ok(first.length>0&&first.every(o=>Math.hypot(L.delta(o.x-a.x,w.W),L.delta(o.y-a.y,w.H))<=118.001));
  w.settings.food=0;
  for(let i=0;i<11*EPOCH;i++)w.step();
  assert.equal(items().length,0);
});
test('Разреженный старт на площади ×256 и восстановление внутри обхода карты',()=>{
  const w=new World('Дальний берег',{climate:true,scale:16});
  assert.deepEqual([w.W,w.H,w.bugs.length],[36864,24576,2688]);
  assert.ok(w.patches.every(p=>Number.isFinite(p.light)));
  const small=new World('Бухта',{climate:true},35).run(EPOCH*2+17);
  const copy=clone(small);
  assert.equal(snapshot(small.run(13*EPOCH)),snapshot(copy.run(13*EPOCH)));
});
test('Челюсти и рот работают вместе. Клык без рта не собирает планктон',()=>{
  const w=pool(),a=add(w,528,-8,[[1,0,MOUTH],[-1,0,L.FANG]]),b=add(w,810,-8,[[1,0,L.FANG],[-1,0,FIN]]);
  for(const o of [a,b]){
    const x=o.x+o.xy[2],y=o.y+o.xy[3];
    w.patches[L.index(x,y,w.NX)].items.push({x,y,rich:false,expires:100});
  }
  const x=a.energy,y=b.energy;
  w.step();
  assert.ok(a.body.role===2&&a.energy>x&&b.energy<y);
});
