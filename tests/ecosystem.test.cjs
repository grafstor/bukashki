'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const L=require('../kernel/engine.js');
const {World,EPOCH,CORE,LEAF,FIN,FANG,SHELL,EYE,MOUTH,BRAIN,index}=L;
const save=w=>JSON.stringify(w.snapshot());
function pool(options={}){
  const w=new World('Прибой',{ecology:true,food:0,currents:false,dayCycle:false,seasons:false,prey:200,...options},0);
  L.indexRocks(w,[]);
  for(const p of w.patches){p.base=p.light=0;p.zone=0;p.items=[];}
  return w;
}
function genome(parts){
  return {genes:[[0,0,CORE],...parts],optical:true,drive:1,gut:.5,
    brain:Array(BRAIN.WEIGHTS).fill(0),senses:Array((BRAIN.HIDDEN+BRAIN.ACTIONS.length)*L.LOCAL.length).fill(0)};
}
function add(w,parts,x=500){
  const g=genome(parts);
  if(parts.some(c=>c[2]===FANG))g.brain[(BRAIN.HIDDEN+3)*BRAIN.WIDTH+BRAIN.BIAS]=40;
  const body=L.build(g);
  const b=w.spawn(g,body,w.newSpecies(g,body.role),x,500,0,280);
  b.age=100;
  return b;
}
function align(a,b){
  b.x=a.x+a.xy[2]+16-b.xy[2];b.y=a.y+a.xy[3]-b.xy[3];
}
test('Боковые жгутики разворачивают тело в разные стороны, осевой тянет прямо',()=>{
  const force=(q,r,injured=false)=>{
    const body=L.build(genome([[q,r,FIN],[1,0,MOUTH]])),v={};
    L.propulsion(body,[0,injured?2:0,0],1,0,v);
    return v;
  };
  const direct=force(-1,0),left=force(0,-1),right=force(-1,1);
  assert.ok(Math.abs(direct.omega)<1e-10);
  assert.ok(left.omega*right.omega<0&&Math.abs(left.omega+right.omega)<1e-10);
  assert.ok(direct.forward>force(-1,0,true).forward);
  assert.equal(force(-1,1,true).omega,0);
});
test('Лист в соседнем участке за швом получает местный свет, повреждённый лист не работает',()=>{
  const w=pool(),b=add(w,[[-1,0,LEAF],[1,0,LEAF]],5);
  const tile=w.patches[index(w.W-12,b.y,w.NX)];
  tile.base=1;w.step();
  assert.ok(b.energy>280&&tile.stock<1);
  const prior=b.energy;b.repair[1]=5;w.step();
  assert.ok(b.energy<prior&&b.budget.healing>0);
  assert.equal(b.repair[1],4);
});
test('Свободное удержание команды не даёт непрерывного контакта',()=>{
  const w=pool(),a=add(w,[[1,0,FANG],[-1,0,FIN]]);
  w.step();assert.equal(a.window,12);assert.ok(a.budget.attack>0);
  w.run(12);assert.equal(a.window,0);assert.ok(a.cool>0);
  w.run(8);assert.equal(a.window,9);
  const b=add(w,[[-1,0,LEAF],[1,0,FIN]]);
  align(a,b);a.window=0;a.cool=4;const before=b.energy;w.step();
  assert.equal(w.stats.strikes,0);assert.ok(b.energy>before-1);
});
test('Попадание в глаз временно отключает его, панцирь принимает локальный удар',()=>{
  function duel(guard){
    const w=pool(),a=add(w,[[1,0,FANG],[-1,0,FIN]]);
    const lens={fov:90,dir:Math.PI,reach:145,rays:7,night:.3,filter:Array(42).fill(0)};
    const b=add(w,[guard?[-1,0,SHELL]:[-1,0,EYE,lens],[1,0,FIN]]);
    align(a,b);w.step();
    assert.equal(w.stats.strikes,1);assert.equal(w.stats.blocked,+guard);
    assert.ok(b.repair[1]>0&&b.repair[0]===0&&b.repair[2]===0);
    assert.equal(w.see(b).length,0);
    if(!guard){b.repair[1]=1;w.step();assert.equal(w.see(b).length,1);}
    return b.energy;
  }
  assert.ok(duel(true)>duel(false)+60);
});
test('Рот обкусывает лист, останки возвращаются в запас питательных веществ',()=>{
  const w=pool(),a=add(w,[[1,0,MOUTH],[-1,0,FIN]]),b=add(w,[[-1,0,LEAF],[1,0,FIN]]);
  align(a,b);w.step();
  assert.equal(w.stats.grazed,1);assert.ok(b.energy>0&&a.energy>280);
  b.energy=0;w.step();assert.equal(w.stats.carcasses,1);
  const p=w.patches.find(t=>t.items.length);
  p.stock=0;p.items[0].expires=w.tick+1;w.step();
  assert.equal(w.stats.recycled,1);assert.ok(p.stock>.4);
});
test('Местное течение поступает в нейросеть через наследуемую связь',()=>{
  const w=pool(),b=add(w,[[1,0,MOUTH],[-1,0,FIN]]);
  w.settings.currents=true;
  const p=w.patches[index(b.x,b.y,w.NX)];p.dy=.8;p.dx=0;
  b.genome.senses[BRAIN.HIDDEN*L.LOCAL.length+2]=32;
  w.step();assert.equal(b.mind.local[2],.8);assert.ok(b.mind.output[0]>.8);
});
test('Старое ядро и нынешний режим v4 совпадают, перенос не меняет исходный мир',()=>{
  const original=require('../kernel/engine-v4.js');
  const a=new original.World('Волна',{ocean:true},80).run(147);
  const b=new World('Волна',{ocean:true},80).run(147);
  const before=save(a);assert.equal(save(b),before);
  const next=L.adapt(b);
  assert.equal(next.snapshot().version,5);assert.equal(save(b),before);
  assert.deepEqual(next.bugs.map(b=>b.id),b.bugs.map(b=>b.id));
  assert.deepEqual(next.bugs.map(b=>b.genome.brain),b.bugs.map(b=>b.genome.brain));
});
test('Сохранение на середине эпохи воспроизводит журнал, повреждения, нейросеть и географию',()=>{
  const w=new World('Прилив',{ecology:true},95).run(88);
  w.tick=240*EPOCH-2;
  w.bugs[0].repair[0]=23;
  const state=save(w),next=World.restore(JSON.parse(state));
  assert.equal(save(next),state);
  w.run(74);next.run(74);assert.equal(save(next),save(w));
  assert.ok(w.bugs.length>0&&w.bugs.every(b=>L.clearBody(w,b)));
  const saved=save(w);assert.equal(save(World.restore(JSON.parse(saved))),saved);
  const broken=JSON.parse(saved);broken.bugs[0].repair[0]=-1;
  assert.throws(()=>World.restore(broken));
  const expanded=w.expand(2);assert.ok(expanded.ecology);assert.equal(expanded.bugs.length,w.bugs.length);
});
test('Пролив закрывается только когда свободен, затем открывается по циклу',()=>{
  for(const occupied of [true,false]){
    const w=new World('Прилив',{ecology:true,food:0,currents:false},0);
    for(const p of w.patches)p.items=[];
    const gate=w.gates[0];
    const b=add(w,[[-1,0,FIN],[1,0,LEAF]]);
    if(occupied){b.x=gate.x;b.y=gate.y;}
    else {b.x=L.wrap(gate.x+w.W/2,w.W);b.y=gate.y;}
    w.tick=240*EPOCH-1;w.step();
    assert.equal(w.closed.includes(0),!occupied);
    if(occupied)continue;
    assert.ok(L.events(w).some(e=>e.kind==='tide'));
    const next=World.restore(JSON.parse(save(w)));
    assert.equal(next.rocks.length,next.reef.length+1);
    next.tick=480*EPOCH-1;next.step();
    assert.ok(!next.closed.includes(0));
  }
});
test('Ядро v4 не может молча принять новую физику',async()=>{
  const w=new World('Эхо',{ecology:true},16);
  await assert.rejects(require('../kernel/bridge.js').create(L,w),/v5/);
});
test('Один фоновый прогон v5 точно воспроизводит продолжение сохранённого мира',async t=>{
  const lab=require('../server/lab.cjs').createLab();
  t.after(()=>lab.close());
  const w=new World('Устье',{ecology:true},70).run(EPOCH);
  const snapshot=JSON.parse(save(w));
  lab.command('start',{snapshot,engine:'auto',threads:1,epochs:3});
  for(let i=0;i<400;i++){
    const [job]=lab.status().jobs;
    if(job.state==='error')assert.fail(job.error);
    if(job.state==='done'){
      assert.equal(job.engine,'js');
      assert.equal(job.epoch,4);
      assert.equal(lab.snapshot(job.id),save(w.run(3*EPOCH)));
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.fail('Фоновый расчёт не завершился');
});

test('Повышенная мощность удваивает тягу, поворот и урон. Промах тоже стоит вчетверо дороже',()=>{
  function trial(highPower,hit){
    const w=pool({climate:true,highPower}),a=add(w,[[1,0,FANG],[-1,0,FIN]]);
    const b=add(w,[[-1,0,SHELL],[1,0,FIN]],780);
    b.energy=150;
    if(hit)align(a,b);
    const v={};
    L.propulsion(a.body,a.repair,.7,.4,v);
    w.step();
    assert.equal(w.stats.strikes,+hit);
    assert.equal(w.stats.blocked,+hit);
    return {...v,basal:a.body.basal,attack:a.budget.attack,loss:150-b.budget.total-b.energy};
  }
  for(const hit of [false,true]){
    const a=trial(false,hit),b=trial(true,hit);
    assert.ok(a.rotation>0&&a.movement>0&&a.attack>0);
    for(const k of ['forward','lateral','omega'])assert.equal(b[k],a[k]*2);
    for(const k of ['movement','rotation','attack'])assert.equal(b[k],a[k]*4);
    assert.equal(b.basal,a.basal/2);
    if(hit)assert.ok(a.loss>0&&Math.abs(b.loss-2*a.loss)<1e-8);
  }
});
