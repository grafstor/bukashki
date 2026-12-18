'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const Life=require('../kernel/engine.js');
const {create}=require('../kernel/bridge.js');
const {World,EPOCH,lineages}=Life;
const copy=w=>World.restore(JSON.parse(JSON.stringify(w.snapshot())));
const digest=w=>createHash('sha256').update(JSON.stringify(w.snapshot())).digest('hex');

async function compare(source,threads,steps,options){
  const js=copy(source),rust=copy(source);
  const kernel=await create(Life,rust,threads,null,options);
  try{
    for(const n of steps){
      js.run(n);kernel.run(n);kernel.sync();
      assert.equal(digest(rust),digest(js),'различие на такте '+js.tick+' при числе потоков '+threads);
      assert.equal(kernel.alive,!!js.bugs.length);
    }
    return rust;
  }finally{kernel.close()}
}

test('Rust и JS сохраняют один океан на границах решений, эпох и дня',async()=>{
  const start=new World('Прилив',{ocean:true,mutation:100}).run(17);
  assert.equal(start.snapshot().version,4);
  for(const threads of [1,4]){
    const result=await compare(start,threads,[1,5,25,48,240,600,960],{physics:true});
    assert.ok(result.stats.born&&result.stats.deaths&&result.stats.kills&&result.stats.brainMutations);
  }
});

test('Старое сохранение сохраняет физику v3 при загрузке, ускорении и расширении',async()=>{
  const w=new World('Прилив',{ocean:true,balanced:false,mutation:100},80).run(15);
  assert.equal(w.snapshot().version,3);
  const continued=await compare(w,2,[7,48,600],{physics:true});
  assert.equal(continued.balanced,false);
  assert.equal(continued.expand(2).snapshot().version,3);
  assert.ok(continued.bugs.every(b=>b.body.drag===undefined));
  assert.equal(digest(continued),digest(w.run(655)));
});

test('Много потоков, меньше особей, остановка при вымирании и возобновление из снимка',async()=>{
  const w=new World('Перекат',{ocean:true,seasons:false,currents:false,dayCycle:false},3);
  const after=await compare(w,8,[3,7,10]);
  for(const b of after.bugs)b.age=b.body.life;
  const empty=await compare(after,2,[EPOCH,1]);
  assert.equal(empty.bugs.length,0);
  assert.equal(empty.tick,after.tick+1);
});

test('Переходы по краям, расширение океана и перенос частиц при разных настройках',async()=>{
  const w=new World('Север',{ocean:true,food:180,sun:78,prey:50,mutation:10},110).expand(2);
  for(const [i,b] of w.bugs.slice(0,8).entries()){
    const x=i%2?0.1:w.W-0.1;
    const old=b.x;b.x=x;
    if(!Life.clearBody(w,b))b.x=old;
  }
  await compare(w,3,[1,5,6,36,EPOCH*6],{physics:true});
  await assert.rejects(create(Life,new World(),1));
  await assert.rejects(create(Life,w,9));
});

test('Цепочка толчков через край карты сбрасывает прогноз контактов',async()=>{
  const w=new World('Прибой',{ocean:true,food:0,currents:false,dayCycle:false},0);
  // Select a clear strip across the seam with many initially overlapping
  // bodies. Early pushes change which cells the next jaw can touch.
  const genomes=[...w.species.values()].filter(s=>s.role===Life.HUNTER);
  const y=Array.from({length:12},(_,i)=>(i+1)*96).find(y=>!Life.solid(w,0,y,90));
  assert.ok(y);
  for(let i=0;i<12;i++){
    const s=genomes[i%genomes.length],g=s.genome;
    const b=w.spawn(g,Life.build(g),s.id,Life.wrap((i-6)*6,w.W),y,i%2?Math.PI:0,240);
    assert.ok(b);
    b.age=100;
  }
  const after=await compare(w,4,[1,2,6,31,96],{physics:true});
  assert.ok(after.stats.kills>0);
});

test('Древо сохраняет вымерших предков, не суммирует одну особь дважды и не меняет мир',()=>{
  const w=new World('Род',{ocean:true},3);
  const root=w.species.get(1);
  const child=w.newSpecies(root.genome,root.role,1);
  const leaf=w.newSpecies(root.genome,root.role,child);
  w.bugs[0].sp=leaf;w.bugs[1].sp=child;w.bugs[2].sp=child;
  const before=digest(w),{nodes,roots,living}=lineages(w);
  assert.equal(living,2);
  assert.equal(nodes.get(1).count,0);
  assert.equal(nodes.get(1).total,3);
  assert.equal(nodes.get(1).living,2);
  assert.equal(nodes.get(child).count,2);
  assert.equal(nodes.get(leaf).parent.parent,nodes.get(1));
  assert.equal(roots.reduce((n,r)=>n+r.total,0),3);
  assert.equal(before,digest(w));
});

test('После очистки видов архив сохраняет боковые ветви и отвергает циклы',()=>{
  const w=new World('Линии',{ocean:true},1),founder=w.species.get(1);
  let parent=1;
  for(let i=0;i<520;i++)parent=w.newSpecies(founder.genome,founder.role,parent);
  w.tick=200*EPOCH;w.record();
  assert.equal(w.species.size,1);
  assert.equal(w.archive.length,w.lastSpecies-1);
  const restored=copy(w),forest=lineages(restored);
  assert.equal(forest.nodes.size,w.lastSpecies);
  assert.equal(forest.nodes.get(parent).parent.species.id,parent-1);
  assert.equal(forest.nodes.get(parent).total,0);
  assert.equal(digest(restored),digest(w));
  const bad=restored.snapshot();bad.archive[0][1]=bad.archive[0][0];
  assert.throws(()=>World.restore(bad));
});

const shoals=require('../kernel/shoals.js');

test('Открытый океан v6 воспроизводит полное состояние JS при паузах и после загрузки',()=>{
  const reference=new World('Прилив',{climate:true,mutation:85,food:37},168).run(17);
  let ocean=copy(reference),kernel=shoals.create(Life,ocean);
  try{
    for(const n of [1,5,6,47,45,200,600,991,1100]){
      reference.run(n);kernel.run(n);kernel.sync();
      assert.equal(digest(ocean),digest(reference),'расхождение на такте '+reference.tick);
      if(n===200){
        kernel.close();ocean=copy(ocean);kernel=shoals.create(Life,ocean);
      }
    }
    assert.ok(ocean.stats.born&&ocean.stats.crosses&&ocean.stats.deaths&&ocean.stats.strikes&&ocean.stats.harvested);
  }finally{kernel.close();}
});

test('Отсутствие корма, край карты, следы движения и вымирание внутри эпохи в Rust v6',()=>{
  const w=new World('Затон',{climate:true,food:0,scale:2},32);
  for(const [i,b] of w.bugs.entries()){
    if(i<4){b.x=i%2?.1:w.W-.1;b.y=i<2?.1:w.H-.1;}
    b.age=b.body.life-56;
  }
  const fast=copy(w),kernel=shoals.create(Life,fast);
  try{
    kernel.run(96);kernel.sync();w.run(96);
    assert.equal(digest(fast),digest(w));assert.equal(kernel.alive,false);assert.equal(w.tick,57);
  }finally{kernel.close();}
});

test('Ускоритель v6 не подменяет правила старых миров и нестандартных режимов',()=>{
  for(const options of [{roaming:false},{seasons:true},{dayCycle:true},{currents:true},{reproduction:'divide'},{reproduction:'cross'}]){
    const w=new World('Условия',{climate:true,...options},12);
    assert.equal(shoals.supports(w),false);assert.throws(()=>shoals.create(Life,w));
  }
});

test('Нативный v6 сохраняет порядок решений, укусов и смертей одного мира на нескольких потоках',t=>{
  if(process.platform!=='darwin')return t.skip('Параллельное ядро v6 использует libdispatch в macOS');
  const native=require('../kernel/runtime.cjs').nativeRuntime(true);
  if(!native)return t.skip('Для нативного ядра нужен совместимый Node');
  if(native!==require('node:fs').realpathSync(process.execPath)){
    // Some signed host runtimes cannot load local Node add-ons.
    const child=require('node:child_process').spawnSync(native,
      ['--test','--test-name-pattern=Нативный v6',__filename],{encoding:'utf8',timeout:30000});
    assert.equal(child.status,0,child.stdout+child.stderr);
    return;
  }
  for(const [cycle,threads,highPower=false] of [[true,8],[false,3],[true,2],[true,8,true]]){
    const ref=new World('Прилив',{climate:true,cycle,highPower,scale:2,mutation:75,food:36},384);
    if(threads===2)for(const b of ref.bugs.slice(0,170)) b.age=b.body.life-2;
    const fast=copy(ref),k=shoals.create(Life,fast,null,true,threads);
    try{
      assert.ok(k.parallelPhysics);
      for(const ticks of [1,5,7,11,45,144,191]){
        ref.run(ticks);k.run(ticks);k.sync();
        assert.equal(digest(fast),digest(ref),'Потоков '+threads+', такт '+ref.tick);
        if(threads===2&&ref.tick===6)assert.equal(k.parallelPhysics,false);
      }
    }finally{k.close()}
  }
});
