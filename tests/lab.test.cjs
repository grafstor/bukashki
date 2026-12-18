'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const Life=require('../kernel/engine.js');
const {createLab}=require('../server/lab.cjs');
async function waitFor(lab,check){
  for(let i=0;i<600;i++){
    const jobs=lab.status().jobs;
    const failure=jobs.find(j=>j.state==='error');
    if(failure)throw Error(failure.error);
    if(check(jobs))return jobs;
    await delay(25);
  }
  assert.fail('Нет ожидаемого состояния прогона');
}
const options={threads:4,engine:'auto',epochs:8,scale:1,seeds:['Риф','Залив']};
test('Два независимых океана повторяют JS с параллельной проверкой контактов',async t=>{
  const lab=createLab();t.after(()=>lab.close());
  lab.command('start',{...options,physics:'parallel'});
  assert.throws(()=>lab.command('start',options));
  const jobs=await waitFor(lab,js=>js.every(j=>j.state==='done'));
  for(const j of jobs){
    const ref=new Life.World(j.seed,{ocean:true}).run(options.epochs*Life.EPOCH);
    assert.equal(j.engine,lab.status().native?'native':'rust');
    assert.equal(j.parallel,true);
    assert.equal(j.threads,2);
    assert.ok(lab.snapshot(j.id)===JSON.stringify(ref.snapshot()));
  }
  assert.throws(()=>lab.command('start',{...options,seeds:['Риф','Риф']}));
  assert.equal(lab.status().jobs[0].id,jobs[0].id);
});
test('Пауза и продолжение из снимка внутри эпохи не меняют результат',async t=>{
  const w=new Life.World('Пена',{ocean:true,mutation:100}).run(15);
  const lab=createLab();t.after(()=>lab.close());
  const state=lab.command('start',{...options,snapshot:w.snapshot(),epochs:24,physics:'parallel'});
  const id=state.jobs[0].id;
  lab.command('stop',{id});
  await waitFor(lab,js=>js[0].state==='paused');
  const checkpoint=Life.World.restore(JSON.parse(lab.snapshot(id)));
  assert.ok(checkpoint.epoch<24);
  lab.command('resume',{id});
  const [job]=await waitFor(lab,js=>js[0].state==='done');
  assert.equal(job.saved,24);
  w.run(24*Life.EPOCH-w.tick);
  assert.ok(lab.snapshot(id)===JSON.stringify(w.snapshot()));
});
test('Старое сохранение можно продолжить в фоновом Wasm',async t=>{
  const w=new Life.World('Бухта',{ocean:true,balanced:false},85);
  const lab=createLab();t.after(()=>lab.close());
  lab.command('start',{...options,snapshot:w.snapshot(),engine:'rust',threads:1});
  const [job]=await waitFor(lab,js=>js[0].state==='done');
  assert.equal(job.parallel,false);
  assert.ok(lab.snapshot(job.id)===JSON.stringify(w.run(options.epochs*Life.EPOCH).snapshot()));
});
