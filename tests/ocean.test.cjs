'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {World,EPOCH,DAY,daylight,Random,build,mutate,located,indexRocks,index,wrap,clearBody,solid,
  regions,CORE,EYE,LEAF,FANG,FIN,SHELL,FOOD,STONE,BRAIN,R,energyBudget}=require('../kernel/engine.js');

function tank(){
  const w=new World('Тест',{ocean:true,dayCycle:false,currents:false,food:0},0);
  indexRocks(w,[]);
  for(const p of w.patches){
    p.items=[];p.light=p.base=p.clarity=1;p.dx=p.dy=0;
  }
  return w;
}
function eye(params={}){
  const filter=Array(42).fill(0);
  filter[FOOD]=16;
  return {dir:0,reach:180,fov:90,rays:7,night:.3,filter,...params};
}
function bug(w,x=500,y=500,optics=eye()){
  const g={genes:[[0,0,CORE],optics?[1,0,EYE,optics]:[1,0,LEAF],[0,1,LEAF]],
    optical:true,drive:1,brain:Array(BRAIN.WEIGHTS).fill(0)};
  const body=build(g);
  return w.spawn(g,body,w.newSpecies(g,body.role),x,y,0,200);
}
function food(w,x,y){
  const item={x:wrap(x,w.W),y,rich:false};
  w.patches[index(item.x,y,w.NX)].items.push(item);
  return item;
}
const capture=w=>JSON.stringify(w.snapshot());
const central=(w,b)=>w.see(b)[0].rays[3];

test('Одинаковая эффективная скорость стоит одинаково при повороте и прямом ходе',()=>{
  const body=build({genes:[[0,0,CORE],[1,0,SHELL],[-1,0,FIN]],drive:1,optical:true});
  const omega=body.turn*.5;
  const radius2=(1.75+1)*(2*R)**2/3.75+R*R/2;
  const speed=omega*Math.sqrt(radius2);
  const spin=energyBudget(body,[.5,0,0]),straight=energyBudget(body,[0,speed/body.speed,0]);
  assert.ok(spin.rotation>0&&Math.abs(spin.rotation-straight.movement)<1e-12);
  assert.equal(energyBudget(body,[-1,0,0]).rotation,4*spin.rotation);
  assert.equal(energyBudget(body,[0,1,1]).total,body.basal);
  assert.equal(energyBudget(body,[0,1,0]).total,body.cost);
  assert.equal(energyBudget(body,[.5,1,0]).total,body.cost+spin.rotation);
});

test('Поворот на месте тратит энергию, а снос течением бесплатен',()=>{
  function trial(turn,flow){
    const w=tank(),b=bug(w);
    w.settings.sun=0;w.settings.currents=true;
    for(const p of w.patches)p.dx=flow;
    b.mind.last=1;b.mind.output[0]=turn;
    const before=b.energy,budget=energyBudget(b.body,b.mind.output);
    w.step();
    assert.equal(b.energy,before-budget.total);
    assert.equal(b.x,500+flow);
    assert.equal(b.angle,b.body.turn*turn);
    return b.energy;
  }
  assert.equal(trial(0,0),trial(0,1));
  assert.ok(trial(1,0)<trial(0,0));
});

test('Стартовая сеть поворачивает к видимой пище, у слепой копии реакция исчезает',()=>{
  function turn(sign,covered){
    const w=tank(),b=bug(w);
    const source=[...w.species.values()].find(s=>s.genome.genes.some(g=>g[2]===EYE));
    b.genome.brain=source.genome.brain.slice();
    const filter=source.genome.genes.find(g=>g[2]===EYE)[3].filter;
    b.body.eyes[0].filter=covered?Array(42).fill(0):filter;
    food(w,b.x+b.xy[2]+52,b.y+b.xy[3]+sign*52/Math.sqrt(3));
    w.step();
    return b.mind.output[0];
  }
  assert.equal(turn(-1,true),turn(1,true));
  assert.ok(turn(-1,false)<0&&turn(1,false)>0);
});

test('Открытый клык не даёт иммунитета к атаке другого хищника',()=>{
  const w=tank();w.settings.prey=200;
  const g={genes:[[0,0,CORE],[1,0,FANG],[-1,0,FIN]],drive:1,optical:true,brain:Array(BRAIN.WEIGHTS).fill(0)};
  const body=build(g),sp=w.newSpecies(g,body.role);
  const a=w.spawn(g,body,sp,500,500,0,160);
  const b=w.spawn(g,body,sp,550,500,Math.PI,100);
  a.mind.last=b.mind.last=1;a.mind.output[3]=1;a.age=b.age=60;
  w.step();
  assert.equal(a.kills,1);
  assert.deepEqual(w.bugs.map(b=>b.id),[a.id]);
  assert.ok(Math.abs(a.energy-(160-body.basal+.8*(100-body.basal)))<1e-10);
});

test('A ray sees the closest surface across the map seam, including a masking rock',()=>{
  const w=tank(),b=bug(w,w.W-24);
  const {ox,oy}=w.see(b)[0];
  food(w,ox+115,oy);food(w,ox+80,oy);
  assert.equal(central(w,b).type,FOOD);
  assert.equal(central(w,b).d,76);
  indexRocks(w,[{x:wrap(ox+52,w.W),y:oy,r:20}]);
  assert.equal(central(w,b).type,STONE);
  assert.equal(central(w,b).d,32);
  w.step();
  assert.equal(b.mind.signals[7],0);
});

test('Self-occlusion, blind organisms and optical weights affect real neural input',()=>{
  const w=tank(),b=bug(w),back=bug(w,500,800,eye({dir:Math.PI})),blind=bug(w,500,1100,null);
  const {ox,oy}=w.see(b)[0];
  food(w,ox+56,oy);
  const old=capture(w);
  assert.equal(central(w,back).own,true);
  assert.ok(Math.abs(central(w,back).d-R)<1e-8);
  assert.deepEqual(w.see(blind),[]);
  assert.ok(old===capture(w),'observation must be passive');
  w.step();
  assert.ok(b.mind.signals[7]>0);
  assert.equal(back.mind.signals[7],0);
  assert.equal(blind.mind.signals[0],1);
  assert.ok(blind.mind.signals.slice(5,14).every(x=>x===0));
});

test('Only the visible cell and relative closing speed reach the eye',()=>{
  const w=tank(),b=bug(w),other=bug(w,600,500,null);
  other.genome.genes[1][2]=FANG;
  other.body=build(other.genome);
  other.angle=Math.PI;located(other);
  other.y=b.y+b.xy[3]-other.xy[3];
  other.vx=-3;
  assert.equal(central(w,b).type,FANG);
  assert.equal(central(w,b).approach,.5);
  other.vx=3;
  assert.equal(central(w,b).approach,-.5);
});

test('Wider vision shortens range, night sensitivity costs energy, turbidity matters',()=>{
  const w=tank(),normal=bug(w),night=bug(w,500,800,eye({night:1})),wide=bug(w,500,1100,eye({fov:170}));
  const range=b=>w.see(b)[0].range;
  const day=range(normal);
  assert.ok(range(wide)<day);
  assert.ok(night.body.cost>normal.body.cost);
  assert.equal(daylight(0),daylight(DAY));
  assert.equal(DAY,36*EPOCH);
  for(const p of w.patches)p.light=daylight(DAY/2);
  assert.ok(range(normal)<day);
  assert.equal(range(night),day);
  for(const p of w.patches)p.clarity=.5;
  assert.equal(range(night),day/2);
});

test('Inherited eyes and filters mutate without modifying the parent',()=>{
  const w=tank(),p=bug(w),rng=new Random('Линза'),before=JSON.stringify(p.genome);
  let newFilter=false,newDirection=false;
  for(let i=0;i<400;i++){
    const child=mutate(p.genome,p.body.role,rng);
    for(const c of child.genes)assert.equal(!!c[3],c[2]===EYE);
    const inherited=child.genes.find(c=>c[0]===1&&c[1]===0&&c[2]===EYE)?.[3];
    if(inherited?.filter.some((n,k)=>n!==p.body.eyes[0].filter[k]))newFilter=true;
    if(inherited&&inherited.dir!==0)newDirection=true;
  }
  assert.ok(newFilter&&newDirection);
  assert.equal(JSON.stringify(p.genome),before);
});

test('Flow moves all cells together and transfers a food particle just once',()=>{
  const w=tank(),b=bug(w),item=food(w,95,120);
  for(const p of w.patches)p.dx=1;
  w.settings.currents=true;
  w.run(6);
  assert.equal(b.x,506);
  assert.equal(item.x,101);
  assert.equal(w.patches[index(item.x,item.y,w.NX)].items[0],item);
  w.settings.currents=false;w.run(6);
  assert.equal(item.x,101);
  assert.equal(b.x,506);
  indexRocks(w,[{x:b.x+b.xy[2]+32,y:b.y+b.xy[3],r:20}]);
  w.settings.currents=true;
  for(let t=0;t<40;t++){w.step();assert.ok(clearBody(w,b));}
  assert.ok(b.x<511);
  assert.ok(b.mind.touch||b.mind.signals[4]);
});

test('Ocean snapshot and observation preserve subsequent evolution and region totals',()=>{
  const w=new World('Прилив',{ocean:true},80).run(EPOCH*3+13);
  const after=World.restore(JSON.parse(capture(w)));
  assert.ok(capture(w)===capture(after));
  for(const b of after.bugs)after.see(b);
  w.run(93);after.run(93);
  assert.ok(capture(w)===capture(after));
  assert.equal(regions(w).reduce((s,z)=>s+z.pop,0),w.bugs.length);
  const next=after.expand(2);
  assert.deepEqual(next.zones,[{epoch:next.epoch,pop:regions(next).map(z=>z.pop)}]);
  assert.deepEqual(w.bugs.map(b=>b.id),next.bugs.map(b=>b.id));
  assert.ok(next.bugs.every(b=>clearBody(next,b)));
  assert.ok(next.patches.every(p=>p.items.every(o=>!solid(next,o.x,o.y,4))));
});

test('Giant ocean preserves all six habitats and loads from a portable snapshot',()=>{
  const w=new World('Море',{ocean:true,scale:8},96).run(9);
  assert.deepEqual([w.W,w.H,w.limit],[18432,12288,38400]);
  assert.equal(new Set(w.patches.map(p=>p.zone)).size,6);
  assert.ok(w.patches.every(p=>Number.isFinite(p.light)&&Number.isFinite(p.dx)));
  assert.ok(capture(w)===capture(World.restore(JSON.parse(capture(w)))));
});

test('Invalid eye, current and biome history data are rejected',()=>{
  const w=new World('Риф',{ocean:true},32);
  for(const bad of [
    s=>s.bugs.flatMap(b=>b.genome.genes).find(c=>c[2]===EYE)[3].rays=12,
    s=>s.bugs[0].vy=NaN,
    s=>s.zones[0].pop.pop(),
    s=>s.settings.currents='yes'
  ]){
    const state=JSON.parse(capture(w));bad(state);
    assert.throws(()=>World.restore(state));
  }
});
