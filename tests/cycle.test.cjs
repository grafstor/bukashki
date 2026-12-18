'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const L=require('../kernel/engine.js');
const {World,EPOCH,mineralBudget}=L;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' ≠ '+b);
const fresh=(cfg={},count)=>new World('Прилив',{climate:true,...cfg},count);
const clone=w=>World.restore(structuredClone(w.snapshot()));

test('При запасе еды выше 100% нет пустых ячеек в списках планктона',()=>{
  const before=require('../kernel/engine-v6-power.js');
  const normal=fresh({food:100},36);
  const budget=mineralBudget(normal);
  for(const food of [101,150,200]){
    const w=fresh({food},36),stock=mineralBudget(w);
    close(stock.total-stock.animals,(budget.total-budget.animals)*food/100);
    for(const p of w.patches)for(const item of p.items)assert.ok(item&&Number.isFinite(item.x));
    const saved=World.restore(JSON.parse(JSON.stringify(w.snapshot())));
    assert.equal(JSON.stringify(saved.run(EPOCH).snapshot()),JSON.stringify(w.run(EPOCH).snapshot()));
  }
  for(const cfg of [{food:18},{food:100},{food:18,highPower:true}]){
    const old=new before.World('Прилив',{climate:true,...cfg},36);
    assert.equal(JSON.stringify(fresh(cfg,36).run(EPOCH).snapshot()),JSON.stringify(old.run(EPOCH).snapshot()));
  }
});

test('Запас среды зависит от ресурсов. Листьев нет у основателей и потомков',()=>{
  const a=fresh({food:18},36),b=fresh({food:100},36);
  const m=mineralBudget(a),n=mineralBudget(b);
  close(m.total-m.animals,.18*(n.total-n.animals));
  const genes=w=>w.bugs.map(v=>v.genome);
  assert.deepEqual(genes(a),genes(b));
  const animal=g=>g.genes.every(c=>c[2]!==L.LEAF);
  assert.ok(genes(a).every(animal));
  const rng=new L.Random('Потомки');
  let g=a.bugs[0].genome;
  for(let i=0;i<500;i++){
    const other=a.bugs[i%a.bugs.length];
    g=L.mutate(L.recombine(g,other.genome,rng).genome,other.body.role,rng,true,true);
    assert.ok(animal(g)&&L.connected(g.genes));
  }
  const bad=structuredClone(a.snapshot());
  bad.bugs[0].genome.genes[1][2]=L.LEAF;
  assert.throws(()=>World.restore(bad));
  const prior=fresh({cycle:false},36);
  assert.ok(genes(prior).some(g=>!animal(g)));
  assert.equal(mineralBudget(clone(prior)),null);
  assert.equal(clone(prior).snapshot().cycle,undefined);
});

test('Каждый укус переносит вещество в тело и детрит, диета определяет выигрыш энергии',()=>{
  const gain=(gut,rich,alga)=>{
    const w=fresh({food:0},32),b=w.bugs.find(x=>x.body.role===L.FORAGER);
    const i=b.body.cells.findIndex(c=>c.t===L.MOUTH),p=w.patches[L.index(b.x,b.y,w.NX)];
    b.genome.gut=gut;
    const o={x:b.x+b.xy[i*2],y:b.y+b.xy[i*2+1],rich,expires:100};
    if(alga)o.alga=true;
    p.items.push(o);
    const before=mineralBudget(w),energy=b.energy;
    w.eat(b,p);
    const bite=mineralBudget(w);
    assert.ok(o.left>0&&o.left<1&&bite.animals>before.animals&&p.detritus>0);
    close(bite.total,before.total);
    for(let n=0;n<14;n++)w.eat(b,p);
    assert.equal(p.items.length,0);
    close(b.minerals,1);
    assert.equal(w.stats[rich?'scavenged':alga?'grazed':'harvested'],1);
    close(mineralBudget(w).total,before.total);
    return b.energy-energy;
  };
  assert.ok(gain(0,false,true)>gain(1,false,true));
  assert.ok(gain(0,true,false)<gain(1,true,false));
  assert.ok(gain(0,false,false)>0);
});

test('Отходы разлагаются с задержкой, в темноте нет новой подпитки, свет возобновляет рост',()=>{
  const w=fresh({sun:0,food:18},0),p=w.patches.find(t=>t.algae>.5);
  for(const t of w.patches)t.items=[];
  p.items.push({x:0,y:0,rich:true,left:.7,expires:1});
  const m=mineralBudget(w);
  const steps=n=>{for(let i=0;i<n*EPOCH;i++)w.step();close(mineralBudget(w).total,m.total)};
  steps(1);
  let dark=mineralBudget(w);
  assert.ok(dark.carrion===0&&dark.detritus>.6&&dark.algae<m.algae);
  steps(3);
  assert.ok(mineralBudget(w).dissolved>dark.dissolved);
  assert.equal(mineralBudget(w).plankton,0);
  dark=mineralBudget(w);
  w.settings.sun=100;
  steps(20);
  assert.ok(mineralBudget(w).plankton>0&&mineralBudget(w).algae>dark.algae);
  assert.ok(w.patches.some(t=>t.items.some(o=>o.alga)));
});

test('На заполненном участке всё вещество погибшей особи переходит в детрит',()=>{
  const w=fresh({food:0},1),b=w.bugs[0];
  const p=w.patches[L.index(b.x,b.y,w.NX)];
  for(let k=0;k<5;k++)p.items.push({x:b.x+40,y:b.y,rich:false,expires:200});
  const m=mineralBudget(w);
  b.age=b.body.life;
  w.step();
  assert.equal(w.bugs.length,0);
  assert.equal(w.stats.carcasses,0);
  close(mineralBudget(w).total,m.total);
  close(p.detritus,m.animals);
});

test('Баланс переживает деление, скрещивание, охоту, смену условий и загрузку',()=>{
  for(const options of [{},{dayCycle:true,seasons:true,currents:true}]){
    let w=fresh({food:37,mutation:85,...options});
    const m=mineralBudget(w);
    for(const n of [5,43,550,504,1024]){
      w.run(n);
      close(mineralBudget(w).total,m.total);
      assert.ok(w.bugs.every(b=>!b.budget.solar&&b.minerals>=0&&b.minerals<=1));
      w=clone(w);
    }
    if(!options.seasons)assert.ok(w.stats.crosses&&w.stats.divisions&&w.stats.deaths&&w.stats.strikes&&w.stats.grazed);
  }
});

test('Усиленный режим сохраняет основателей и минералы, сокращает корм и удваивает энергию порции',()=>{
  const a=fresh({food:18,scale:2},32),b=fresh({food:18,scale:2,highPower:true},32);
  assert.deepEqual(a.bugs.map(v=>v.genome),b.bugs.map(v=>v.genome));
  const m=mineralBudget(a),n=mineralBudget(b);
  close(n.total,m.total);
  assert.ok(n.plankton>m.plankton*.4&&n.plankton<m.plankton*.6);
  assert.equal(clone(a).snapshot().highPower,undefined);
  assert.ok(clone(b).highPower);
  function bite(w,type){
    const v=w.bugs.find(t=>t.body.role===L.FORAGER);
    const i=v.body.cells.findIndex(c=>c.t===L.MOUTH),p=w.patches[L.index(v.x,v.y,w.NX)];
    p.items=[{x:v.x+v.xy[2*i],y:v.y+v.xy[2*i+1],rich:type==='carrion',alga:type==='algae',expires:100}];
    const start=v.energy;
    w.eat(v,p);
    return v.energy-start;
  }
  for(const kind of ['algae','plankton','carrion'])close(bite(b,kind),bite(a,kind)*(kind==='carrion'?1:2));
});
