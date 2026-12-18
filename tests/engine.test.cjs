'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Random,World,EPOCH,W,H,R,MAX_CELLS,CORE,PHOTO,FORAGER,HUNTER,LEAF,FANG,MOUTH,
  connected,adjacent,build,founder,mutate,located,light,BRAIN,throttle,probe,reactions,index}=require('../kernel/engine.js');

const {HIDDEN,BIAS,WIDTH,MEMORY,UNIT}=BRAIN;
const outputWeight=(i,input=BIAS)=>(HIDDEN+i)*WIDTH+input;
function setBrain(b,weights){
  b.genome={...b.genome,brain:Array(BRAIN.WEIGHTS).fill(0)};
  for(const [index,value] of weights)b.genome.brain[index]=value;
}

test('Геном с разрывом, наложением или вторым ядром недопустим',()=>{
  assert.equal(connected([[0,0,CORE],[1,0,LEAF],[3,0,MOUTH]]),false);
  assert.equal(connected([[0,0,CORE],[1,0,LEAF],[1,0,MOUTH]]),false);
  assert.equal(connected([[0,0,CORE],[1,0,LEAF],[2,0,CORE]]),false);
});
test('12 000 мутаций сохраняют связность и касание без наложений при вращении',()=>{
  const rng=new Random('целостность');
  for(const initial of [PHOTO,FORAGER,HUNTER]) {
    let g=founder(initial,rng),body=build(g);
    for(let i=0;i<4000;i++){
      const before=JSON.stringify(g),next=mutate(g,body.role,rng);
      assert.equal(JSON.stringify(g),before);
      g=next;body=build(g);
      assert.ok(connected(g.genes));
      assert.ok(body.n>=3&&body.n<=MAX_CELLS);
      const b={angle:rng.next()*Math.PI*2,body,xy:new Float64Array(2*body.n)};
      located(b);
      for(let a=0;a<body.n;a++)for(let j=0;j<a;j++){
        const d=Math.hypot(b.xy[2*a]-b.xy[2*j],b.xy[2*a+1]-b.xy[2*j+1]);
        assert.ok(d>=R*2-1e-8);
        if(adjacent(g.genes[a],g.genes[j]))assert.ok(Math.abs(d-R*2)<1e-8);
      }
    }
  }
});
test('Выкладка клеток определяет, может ли клык достать добычу',()=>{
  const g={drive:1,genes:[[0,0,CORE],[1,0,FANG],[1,-1,LEAF],[2,-1,LEAF],
    [2,0,LEAF],[1,1,LEAF],[0,1,LEAF]]};
  assert.equal(build(g).role,PHOTO);
  g.genes.pop();
  assert.equal(build(g).role,HUNTER);
});
test('Карты света замыкаются в обоих направлениях',()=>{
  for(const scale of [1,2,4])for(let i=0;i<50;i++){
    const x=i*41,y=i*29;
    assert.ok(Math.abs(light(x,0,.7,scale)-light(x,H*scale,.7,scale))<1e-10);
    assert.ok(Math.abs(light(0,y,.7,scale)-light(W*scale,y,.7,scale))<1e-10);
  }
});
test('Размеры миров независимы, у каждого свои границы, плотность и предел численности',()=>{
  const small=new World('Малый');
  for(const scale of [2,4]){
    const world=new World('Архипелаг',{scale});
    assert.equal(world.W,W*scale);
    assert.equal(world.H,H*scale);
    assert.equal(world.patches.length,small.patches.length*scale*scale);
    assert.equal(world.bugs.length,168*scale*scale);
    assert.equal(world.limit,600*scale*scale);
    assert.equal(world.around[0][1],world.patches.length-1);
    // Test wrapping separately so a collision across the seam cannot push it back.
    const empty=new World('Переход',{scale},1);
    const [bug]=empty.bugs;
    setBrain(bug,[[outputWeight(1),32]]);
    bug.x=empty.W-.001;bug.y=empty.H-.001;bug.angle=bug.target=Math.PI/4;
    empty.run(1);
    assert.ok(bug.x>=0&&bug.x<15&&bug.y>=0&&bug.y<15);
    world.run(3*EPOCH);
    const saved=JSON.parse(JSON.stringify(world.snapshot()));
    assert.equal(saved.scale,scale);
    const restored=World.restore(saved);
    restored.run(2*EPOCH);world.run(2*EPOCH);
    assert.deepEqual(restored.snapshot(),world.snapshot());
    assert.throws(()=>World.restore({...saved,scale:1}));
  }
  assert.equal(small.W,W);assert.equal(small.H,H);
  assert.ok(!('scale' in small.snapshot()));
  assert.throws(()=>new World('ошибка',{scale:10}));
});
test('Одинаковые основатели в двух режимах, старые миры остаются на инстинктах',()=>{
  const a=new World('Старт'),b=new World('Старт',{neural:false});
  const bodies=w=>w.bugs.map(o=>[o.id,o.genome.genes,o.genome.drive,o.x,o.y,o.angle]);
  assert.deepEqual(bodies(a),bodies(b));
  assert.equal(a.snapshot().version,2);
  assert.equal(b.snapshot().version,1);
  assert.equal(World.restore(b.snapshot()).neural,false);
  assert.ok(a.bugs.every(o=>o.mind&&o.genome.brain.length===BRAIN.WEIGHTS));
  assert.ok(b.bugs.every(o=>!o.mind&&!o.genome.brain));
  assert.notEqual(a.bugs[0].mind,a.bugs[24].mind);
});
test('Датчик пищи видит за швом. Смена знака веса инвертирует поворот при том же окружении',()=>{
  function trial(weight){
    const w=new World('Шов',{food:0},1);
    w.steer=()=>assert.fail('Нейросеть не должна использовать инстинкты');
    for(const p of w.patches)p.items=[];
    const [b]=w.bugs;
    b.x=15;b.y=w.H-10;b.angle=0;located(b);
    w.patches[0].items.push({x:15,y:12,rich:false});
    setBrain(b,[[outputWeight(0,6),weight]]);
    w.step();
    assert.equal(b.mind.signals[6],1);
    assert.ok(b.mind.signals[7]>0);
    assert.equal(b.x,15);assert.equal(b.y,w.H-10);
    return b.angle;
  }
  const right=trial(UNIT);
  assert.ok(right>0);assert.equal(trial(-UNIT),-right);assert.equal(trial(0),0);
});
test('Память нейрона передаёт прошлое касание, тормоз гасит тягу',()=>{
  const w=new World('Память',{},1),b=w.bugs[0];
  setBrain(b,[[4,UNIT],[MEMORY,UNIT],[outputWeight(0,MEMORY),UNIT],
    [outputWeight(1),UNIT],[outputWeight(2),UNIT]]);
  const x=b.x,y=b.y;
  b.mind.touch=true;w.step();
  const first=b.mind.output[0];
  assert.ok(first>0);assert.equal(throttle(b.mind.output),0);
  const copy=World.restore(JSON.parse(JSON.stringify(w.snapshot())));
  w.run(6);copy.run(6);
  assert.equal(b.mind.signals[4],0);
  assert.ok(b.mind.output[0]>0&&b.mind.output[0]<first);
  assert.equal(b.x,x);assert.equal(b.y,y);
  assert.deepEqual(copy.snapshot(),w.snapshot());
});
test('Без сигнала укуса клык не атакует. При контакте обе особи чувствуют касание',()=>{
  function trial(signal){
    const w=new World('Контакт',{prey:200},8);
    const a=w.bugs[7],b=w.bugs[0];w.bugs=[b,a];
    for(const bug of w.bugs){
      bug.angle=0;bug.age=100;bug.energy=100;
      setBrain(bug,[[outputWeight(3),signal]]);
      located(bug);
    }
    const i=a.body.cells.findIndex(c=>c.t===FANG);
    a.x=965;a.y=550;
    b.x=a.x+a.xy[2*i]-b.xy[0]+1;
    b.y=a.y+a.xy[2*i+1]-b.xy[1];
    for(const p of w.patches)p.light=.05;
    w.step();
    assert.equal(a.mind.touch,true);assert.equal(b.mind.touch,true);
    return a.cool;
  }
  assert.equal(trial(-UNIT),0);assert.ok(trial(UNIT)>0);
});
test('Деление требует сигнала и запаса энергии. Потомку достаётся сеть без памяти родителя',()=>{
  const w=new World('Деление',{mutation:0},1),[b]=w.bugs;
  b.age=250;b.energy=1.6*b.body.birth;
  setBrain(b,[[outputWeight(4),-UNIT]]);
  w.step();assert.equal(w.bugs.length,1);
  setBrain(b,[[outputWeight(4),UNIT],[BIAS,UNIT]]);
  b.energy=b.body.birth;w.run(6);assert.equal(w.bugs.length,1);
  b.energy=1.6*b.body.birth;w.step();
  const child=w.bugs[1];
  assert.deepEqual(child.genome.brain,b.genome.brain);
  assert.ok(b.mind.signals[MEMORY]>0);
  assert.equal(child.mind.signals[MEMORY],0);
  assert.equal(child.mind.last,0);assert.equal(child.parent,b.id);
});
test('Мутации меняют веса и состав связей без изменения родителя',()=>{
  const rng=new Random('Потомки'),b=new World('Наследование',{},1).bugs[0];
  const before=JSON.stringify(b.genome);
  let added=false,removed=false,adjusted=false;
  for(let n=0;n<200;n++){
    const g=mutate(b.genome,b.body.role,rng);
    g.brain.forEach((v,i)=>{
      const old=b.genome.brain[i];
      added||=!old&&!!v;removed||=!!old&&!v;adjusted||=!!old&&!!v&&old!==v;
      assert.ok(Number.isInteger(v)&&Math.abs(v)<=BRAIN.LIMIT);
    });
  }
  assert.ok(added&&removed&&adjusted);
  assert.equal(JSON.stringify(b.genome),before);
  const w=new World('Проверка',{mutation:100}).run(10*EPOCH);
  assert.ok(w.stats.brainMutations>0&&w.stats.brainMutations<=w.stats.born);
});
test('Проверка сохранений отклоняет испорченные нейросети и сигналы',()=>{
  const w=new World('Данные',{},4).run(9);
  for(const corrupt of [s=>s.bugs[0].genome.brain.pop(),s=>s.species[0].genome.brain[0]=1e10,
    s=>s.bugs[0].mind.signals[2]=NaN,s=>s.bugs[0].mind.output[3]=42,s=>s.version=1]){
    const s=structuredClone(w.snapshot());corrupt(s);assert.throws(()=>World.restore(s));
  }
});
test('Проверка реакций совпадает с выбором в самом мире и не меняет живых особей',()=>{
  const src=new World('Лаборатория'),before=JSON.stringify(src.snapshot());
  assert.deepEqual(src.baseline,reactions(src.bugs));
  const testWorld=new World('Арена',{food:0},0);
  for(const p of testWorld.patches){p.items=[];p.light=.5;}
  for(const b of src.bugs.slice(0,8))for(const side of [-1,1])for(let channel=0;channel<3;channel++){
    testWorld.bugs=[];testWorld.tick=0;
    const actor=testWorld.spawn(b.genome,b.body,b.sp,500,500,0,b.body.birth*.85);
    const d=.6*actor.body.sight*Math.SQRT1_2;
    const x=500+d,y=500+side*d,p=testWorld.patches[index(x,y)];
    if(channel===0)p.items.push({x,y,rich:false});
    else {
      const other=src.bugs[channel===1?0:7];
      testWorld.spawn(other.genome,other.body,other.sp,x,y,0,100);
    }
    testWorld.step();p.items=[];
    const expected=probe(b.genome.brain,channel,side);
    expected.forEach((v,i)=>assert.ok(Math.abs(v-actor.mind.output[i])<1e-12));
  }
  assert.equal(JSON.stringify(src.snapshot()),before);
});

test('Расширение не копирует популяцию и сохраняет старые ресурсы, историю и родословные',()=>{
  const source=new World('Залив').run(80),before=source.snapshot();
  const expanded=source.expand(2),after=expanded.snapshot();
  assert.equal(expanded.W,W*2);
  assert.equal(expanded.patches.length,source.patches.length*4);
  for(const key of Object.keys(before))if(key!=='patches')assert.deepEqual(after[key],before[key]);
  for(let i=0;i<before.patches.length;i++)
    assert.deepEqual(after.patches[Math.floor(i/source.NX)*expanded.NX+i%source.NX],before.patches[i]);
  const copy=World.restore(JSON.parse(JSON.stringify(after)));
  copy.run(2*EPOCH);expanded.run(2*EPOCH);
  assert.deepEqual(copy.snapshot(),expanded.snapshot());
  assert.deepEqual(source.snapshot(),before);
  assert.throws(()=>expanded.expand(1));
  assert.throws(()=>expanded.expand(2));
  assert.throws(()=>expanded.expand(3));
});
test('Старое сохранение Лагуны открывается без изменений, результат не зависит от размера шага прогона',()=>{
  const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'fixtures/Лагуна-10000.html'),'utf8');
  const json=src.split('<script id="initial" type="application/json">')[1].split('</script>')[0];
  const world=World.restore(JSON.parse(json));
  assert.equal(world.epoch,10000);
  assert.equal(JSON.stringify(world.snapshot()),json);
  assert.equal(world.bugs.length,187);
  const next=World.restore(JSON.parse(json));
  world.run(500);next.run(250).run(250);
  assert.deepEqual(world.snapshot(),next.snapshot());
});
test('Одинаковые условия и продолжение из JSON дают тот же результат',()=>{
  const a=new World('Риф').run(677),b=new World('Риф').run(677);
  assert.deepEqual(a.snapshot(),b.snapshot());
  const c=World.restore(JSON.parse(JSON.stringify(b.snapshot())));
  a.run(700);c.run(700);
  assert.deepEqual(a.snapshot(),c.snapshot());
  const invalid=JSON.parse(JSON.stringify(a.snapshot()));
  invalid.bugs[0].genome.genes[0][0]=200;
  assert.throws(()=>World.restore(invalid));
});
test('При нулевой вероятности потомки сохраняют родительский геном',()=>{
  const w=new World('Лагуна',{mutation:0}).run(EPOCH*20);
  assert.ok(w.stats.born>0);
  assert.equal(w.stats.mutations,0);
  for(const b of w.bugs)assert.deepEqual(b.genome,w.species.get(b.sp).genome);
});
test('Отбор, питание и охота меняют численность без искусственного пополнения',()=>{
  const w=new World().run(EPOCH*100);
  assert.ok(w.stats.born>0&&w.stats.deaths>0&&w.stats.kills>0&&w.stats.mutations>0);
  assert.equal(w.bugs.length,168+w.stats.born-w.stats.deaths);
  assert.ok(w.census().maxGen>1);
  assert.ok(w.census().counts.every(n=>n>0));
  for(const b of w.bugs){
    assert.ok(b.x>=0&&b.x<W&&b.y>=0&&b.y<H&&Number.isFinite(b.energy));
    assert.ok(connected(b.genome.genes));
  }
  const barren=new World('пусто',{sun:0,food:0,prey:0,mutation:0}).run(200*EPOCH);
  assert.equal(barren.stats.kills,0);
  assert.equal(barren.bugs.length,0);
});
