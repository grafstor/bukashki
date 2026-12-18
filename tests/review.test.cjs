'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const R=require('../web/review-data.js');
const {worldFile}=require('../cli/watch-run.cjs');
const header='epoch,total,photos,foragers,hunters,species,sighted,gen,ever,born,deaths,kills,mutations,crosses,outcrosses,divisions,famine\n';
const journal=header+[
  '0,5,0,4,1,2,4,1,2,0,0,0,0,0,0,0,0',
  '1,1,0,1,0,1,1,1,2,0,4,1,0,0,0,0,0',
  '2,3,0,3,0,1,3,2,2,2,4,1,0,0,0,2,0',
  '3,1,0,1,0,1,1,2,2,2,6,1,0,0,0,2,0',
  '3,0,0,0,0,0,0,0,2,2,7,1,0,0,0,2,0'
].join('\n');
test('Вымирание внутри эпохи и последние живые показаны отдельно',()=>{
  const rows=R.parse(journal,149);
  assert.deepEqual(rows.map(r=>r.tick),[0,48,96,144,149]);
  assert.equal(rows[R.indexAt(rows,144)].total,1);
  assert.equal(rows[R.indexAt(rows,149)].total,0);
  assert.equal(R.indexAt(rows,1e9),4);
  const points=R.moments(rows);
  assert.deepEqual(points.find(p=>p.kind==='growth').value,[1,3]);
  assert.equal(points.at(-1).label,'Вымирание');
  assert.equal(R.parse(journal+'\n',96).length,3);
  assert.throws(()=>R.parse(journal.replace('2,3,0','2,6,0'),149));
});
test('После длительного исчезновения хищников отмечена первая эпоха с клыками',()=>{
  const [start,empty]=R.parse(journal,149);
  const rows=[start,...Array(12).fill(empty),{...empty,foragers:0,hunters:1},empty];
  const event=R.moments(rows).find(v=>v.kind==='return');
  assert.equal(event.i,13);
  assert.equal(event.value,12);
});
test('Запросы карт не открывают произвольные файлы каталога',()=>{
  for(const key of ['frame-../job.json','frame-job.json','frame-checkpoint.json','frame-index.json','../start','review/index.json','frame--2.json','frame-r0/../job.json']){
    assert.throws(()=>worldFile(__dirname,key));
  }
  assert.equal(worldFile(__dirname,'history').type,'text/html');
  assert.equal(worldFile(__dirname,'review-worker.js').type,'text/javascript');
});
test('Влияние зрения на последний поворот измеряется без изменения памяти или мира',()=>{
  const {measure}=require('../cli/vision-check.cjs'),{BRAIN,LOCAL,EYE}=require('../kernel/engine.js');
  const {UNIT,WIDTH,HIDDEN,BIAS,WEIGHTS}=BRAIN;
  const signals=Array(WIDTH).fill(0),brain=Array(WEIGHTS).fill(0);
  const local=Array(LOCAL.length).fill(0),senses=Array((HIDDEN+BRAIN.ACTIONS.length)*LOCAL.length).fill(0);
  signals[6]=signals[BIAS]=1;
  brain[HIDDEN*WIDTH+6]=2*UNIT;brain[HIDDEN*WIDTH+BIAS]=-UNIT;
  const b={genome:{genes:[[1,0,EYE]],brain,senses},mind:{last:12,signals,local,output:[Math.tanh(1),0,0,0,0]}};
  const s={tick:48,bugs:[b]},before=JSON.stringify(s);
  assert.deepEqual(measure(s),{epoch:1,total:1,sighted:1,decided:1,turn:1,reverse:1,thrust:0});
  assert.equal(JSON.stringify(s),before);
  b.mind.output[0]=0;
  assert.throws(()=>measure(s));
});

test('Хайлайты отличают устойчивое большинство от короткого всплеска и сохраняют смену в обе стороны',()=>{
  const rows=Array.from({length:1700},(_,i)=>{
    const hunters=i>=100&&i<109||i>=310&&i<795||i>=1240?80:12;
    return {epoch:i,total:100,hunters,foragers:100-hunters};
  });
  const snapshots=[0,300,500,700,900,1100,1500].map(i=>({i}));
  const clips=R.highlights(rows,snapshots);
  assert.deepEqual(clips.map(c=>[c.i,c.role,c.before,c.after]),[
    [310,'hunters',300,500],[795,'foragers',700,900],[1240,'hunters',1100,1500]
  ]);
  assert(clips.every(c=>c.span===96&&c.from<c.i&&c.i<=c.confirmed&&c.confirmed<=c.to));
  assert.deepEqual(R.highlights(rows.slice(0,200),snapshots.slice(0,1)),[]);
  const exact=R.highlights(rows,[...snapshots,...clips.map(({i})=>({i}))].sort((a,b)=>a.i-b.i));
  assert.equal(exact.length,clips.length);
  for(const [k,c] of exact.entries()){
    assert.equal(c.exact,true);
    assert.deepEqual([c.from,c.i,c.to],[clips[k].before,clips[k].i,clips[k].after]);
    assert.deepEqual([c.from+1,c.i-1,c.i+1,c.to-1].map(i=>R.chapterStop(c,i)),[c.from,c.i,c.i,c.to]);
  }
});

test('Хайлайт требует живых карт с обеих сторон. Нет ложного перехода при вымирании',()=>{
  const rows=Array.from({length:500},(_,i)=>({epoch:i,total:10,hunters:i<200?2:9,foragers:i<200?8:1}));
  rows.push({epoch:499,total:0,hunters:0,foragers:0});
  assert.deepEqual(R.highlights(rows,[{i:0},{i:500}]),[]);
  const [c]=R.highlights(rows,[{i:0},{i:200},{i:500}]);
  assert.equal(c.i,200);assert.equal(c.before,0);assert.equal(c.after,200);
  assert.ok(c.to<500);
  assert.deepEqual(R.highlights(rows.slice(0,7),[{i:0},{i:6}]),[]);
});

test('Рекорды одного снимка учитывают возраст в тактах, а не поколение. Равенства разрешаются по возрасту и номеру',()=>{
  const a={id:5,age:301,gen:2,kills:0,kids:2},b={id:1,age:300,gen:31,kills:3,kids:5},c={id:2,age:301,gen:10,kills:3,kids:0};
  for(const list of [[a,b,c],[c,b,a]]){
    assert.deepEqual(R.records(list),{age:c,kids:b,kills:c});
  }
  assert.equal(R.records([a]).kills,null);
  assert.deepEqual(R.records([]),{age:null,kids:null,kills:null});
});

test('Камера выбирает реальные укус, добычу, потомка и кормление. Наблюдение не меняет мир',()=>{
  const L=require('../kernel/engine.js');
  const w=new L.World('Прилив',{climate:true,highPower:true,food:18});
  const base=structuredClone(w.snapshot());
  const plain=L.World.restore(structuredClone(base)).run(L.EPOCH);
  const c=plain.history.at(-1),r={...plain.stats,ever:plain.lastSpecies,tick:plain.tick,
    total:plain.bugs.length,gen:c.maxGen,species:c.species,photos:c.counts[0],foragers:c.counts[1],hunters:c.counts[2],
    sighted:plain.bugs.filter(b=>b.body.eyes.length).length};
  const report=R.encounters(L,w,r);
  assert.equal(JSON.stringify(w.snapshot())===JSON.stringify(plain.snapshot()),true);
  const battles=R.scenes(report,'hunters',L),meals=R.scenes(report,'foragers',L);
  assert.ok(battles.length>=2&&battles.length===r.kills);
  assert.ok(meals.length&&meals.every(e=>!e.victim&&e.energy>0&&e.actor.role===L.FORAGER));
  assert.ok(battles.every(e=>e.victim&&e.actor.role===L.HUNTER&&Math.abs(e.drain*.81-e.energy)<1e-8));
  assert.ok(battles.some(e=>e.tick===1&&e.actor.id===8&&e.victim.id===125));
  assert.ok(battles.some(e=>e.tick===1&&e.actor.id===136&&e.victim.id===95));
  const e=battles.find(x=>x.child&&x.child.tick>x.tick);
  assert.ok(e);
  const copy=L.World.restore(structuredClone(base)).run(e.tick-1);
  const find=id=>copy.bugs.find(b=>b.id===id);
  const score=find(e.actor.id).kills;
  assert.ok(find(e.victim.id));
  copy.step();
  assert.equal(find(e.actor.id).kills,score+1);
  assert.equal(find(e.victim.id),undefined);
  assert.equal(e.outline.length,2*base.bugs.find(b=>b.id===e.victim.id).genome.genes.length);
  copy.run(e.child.tick-e.tick);
  const child=find(e.child.id);
  assert.ok(child.age===0&&[child.parent,child.coParent].includes(e.actor.id));
  assert.throws(()=>R.encounters(L,L.World.restore(base),{...r,kills:r.kills+1}),/расходится/);
});

test('Для пустого эпизода нет выдуманных участников',()=>{
  assert.deepEqual(R.scenes({list:[]},'hunters',require('../kernel/engine.js')),[]);
});

test('Сцена сохраняет одну цепь победителей, ранение той же пары и родство на границе карты',()=>{
  const L=require('../kernel/engine.js');
  const hit=(tick,id,prey,x)=>({tick,actor:{id,sp:8},victim:{id:prey,sp:8},x,y:200});
  const report={W:1000,H:1000,duration:192,list:[],
    battles:[hit(18,1,2,996),hit(27,8,7,990),hit(89,3,1,9),hit(125,4,3,24),hit(147,5,4,11)],
    wounds:[{...hit(58,8,1,20),injury:true},{...hit(61,3,1,10),injury:true}],
    children:new Map([[4,[{id:24,tick:132}]],[5,[{id:25,tick:168}]]])};
  const stories=R.sequences(report,'hunters',L);
  assert.equal(stories.length,1);
  const [story]=stories;
  assert.equal(story.turns,3);
  assert.deepEqual(story.beats.map(b=>b.tick),[18,61,89,125,132,147,168]);
  assert.equal(story.beats[1].injury,true);
  assert.equal(story.beats[4].child.id,24);
  assert.deepEqual([story.from,story.end],[0,180]);
  for(const other of [hit(32,8,7,991),hit(42,3,1,526),hit(174,1,9,12)]){
    assert.deepEqual(R.sequences({...report,battles:[report.battles[0],other]},'hunters',L),[]);
  }
});

test('Каждая промежуточная эпоха проверяется, включая проигранные схватки. Снимок воспроизводим',()=>{
  const L=require('../kernel/engine.js'),w=new L.World('Прилив',{climate:true,highPower:true,food:18});
  const original=structuredClone(w.snapshot()),copy=()=>L.World.restore(structuredClone(original));
  const rows=Array.from({length:4},()=>{
    w.run(L.EPOCH);
    const c=w.history.at(-1);
    return {...w.stats,ever:w.lastSpecies,tick:w.tick,total:w.bugs.length,gen:c.maxGen,species:c.species,
      photos:c.counts[0],foragers:c.counts[1],hunters:c.counts[2],sighted:w.bugs.filter(b=>b.body.eyes.length).length};
  });
  const replay=copy(),report=R.encounters(L,replay,rows);
  assert.equal(report.battles.length,w.stats.kills);
  assert.equal(report.duration,4*L.EPOCH);
  assert.ok(report.battles.some(e=>!w.bugs.some(b=>b.id===e.actor.id)));
  assert.ok(JSON.stringify(w.snapshot())===JSON.stringify(replay.snapshot()));
  const bad=structuredClone(rows);
  bad[1].total++;
  assert.throws(()=>R.encounters(L,copy(),bad),/расходится/);
  assert.throws(()=>R.encounters(L,copy(),[rows[0],rows[3]]),/последовательные/);
});

test('История собирателя показывает несколько рождений у одного родителя',()=>{
  const L=require('../kernel/engine.js'),actor={id:9},meal={actor,tick:12,energy:100,bites:[{tick:12,gain:56},{tick:63,gain:44}]};
  const report={list:[meal],battles:[],duration:96,
    children:new Map([[9,[{tick:32,id:10},{tick:90,id:15}]],[8,[{tick:65,id:14}]]])};
  const [story]=R.sequences(report,'foragers',L);
  assert.deepEqual(story.beats.map(b=>b.tick),[12,32,63,90]);
  assert.equal(story.end,96);
  assert.ok(story.beats.every(b=>b.actor.id===9));
});
