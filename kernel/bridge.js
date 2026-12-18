// Both the Node CLI and the browser batch worker call the same Rust module.
// The main UI never waits on an atomic operation.
(function(scope){
'use strict';
const node=typeof process!=='undefined'&&process.versions?.node;
const STRIDES=[376,248,24,568,744,248,216,568,32];
const THREADS=8;
function helper(){
  const init=({module,memory,ptr,barrier,id,threads,native},ready)=>{
    try{
      const binding=native?require(native):null;
      const arena=native?new Uint8Array(memory.buffer):null;
      const wasm=native?null:new WebAssembly.Instance(module,{env:{memory},math:Math}).exports;
      // The linker reserves 1 MiB below the static data. Workers use disjoint stacks.
      if(wasm)wasm.__stack_pointer.value-=id*131072;
      const meta=new Uint32Array(memory.buffer,ptr,6);
      let seen=0;
      ready(true);
      for(;;){
        Atomics.wait(barrier,0,seen);
        const frame=Atomics.load(barrier,0);
        if(frame===seen)continue;
        if(frame<0)return;
        seen=frame;
        const n=meta[2];
        const phase=Atomics.load(barrier,3);
        const first=phase===3?1:0,lanes=threads-first;
        const lo=Math.floor((id-first)*n/lanes),hi=Math.floor((id+1-first)*n/lanes);
        if(native)binding(arena,phase,lo,hi);
        else if(phase===3)wasm.predict(ptr,lo,hi);
        else wasm.plan(ptr,lo,hi);
        if(Atomics.sub(barrier,1,1)===1)Atomics.notify(barrier,1);
      }
    }catch(error){
      Atomics.store(barrier,2,1);Atomics.store(barrier,1,0);Atomics.notify(barrier,1);
      ready(String(error));
    }
  };
  if(typeof require==='function'){
    const {parentPort,workerData}=require('node:worker_threads');
    init(workerData,x=>parentPort.postMessage(x));
  }else self.onmessage=e=>init(e.data,x=>postMessage(x));
}
function launch(data,pool){
  const source='('+helper.toString()+')()';
  return new Promise((resolve,reject)=>{
    const done=v=>v===true?resolve():reject(Error(String(v)));
    if(node){
      const worker=new (require('node:worker_threads').Worker)(source,{eval:true,workerData:data});
      pool.push(worker);
      worker.once('message',done);worker.on('error',reject);
    }else{
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      let worker;
      try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
      pool.push(worker);worker.onmessage=e=>done(e.data);worker.onerror=e=>reject(Error(e.message));
      worker.postMessage(data);
    }
  });
}
function createNative(Life,w,threads=1,options={}){
  if(!node)throw Error('Нативное ядро запускается в Node');
  return create(Life,w,threads,null,{...options,native:require.resolve('./ocean.node')});
}
async function create(Life,w,threads=1,bytes,{native=null,physics=undefined}={}){
  if(w.ecology)throw Error('Для океана v5 доступен расчёт в JavaScript');
  if(!w.ocean)throw Error('Для ядра Rust нужен океан');
  if(!Number.isInteger(threads)||threads<1||threads>THREADS)throw Error('Выберите от 1 до 8 потоков');
  const shared=threads>1;
  if(!native&&!bytes&&node)bytes=require('node:fs').readFileSync(require('node:path').join(__dirname,shared?'parallel.wasm':'ocean.wasm'));
  const module=native?null:await WebAssembly.compile(bytes);
  const memory=native?{}:new WebAssembly.Memory({initial:20,maximum:16384,shared});
  const wasm=native?null:new WebAssembly.Instance(module,{env:{memory},math:Math}).exports;
  if(wasm&&STRIDES.some((size,i)=>wasm.stride(i)!==size))throw Error('Несовместимая сборка Rust');
  let cursor=native?0:(wasm.__heap_base.value+63)&~63;
  const allocate=n=>{const p=cursor;cursor+=(n+7)&~7;return p};
  const capacity=w.limit;
  const rockCount=w.patches.reduce((n,t)=>n+t.rocks.length+t.outcrops.length,0);
  // Arrays are sized for the simulation's population ceiling. The eye pages
  // are touched only when the corresponding slots actually have eyes.
  const ptr=allocate(STRIDES[0]),tiles=allocate(w.N*STRIDES[1]),rocks=allocate(rockCount*24);
  const stride=STRIDES[3]/8;
  let animals=allocate(capacity*STRIDES[3]);
  const bodies=allocate(capacity*STRIDES[4]),eyes=allocate(capacity*24*248);
  const minds=allocate(capacity*216),plans=allocate(capacity*STRIDES[3]),orderPtr=allocate(capacity*4);
  const eventsPtr=allocate(capacity*8),transfers=allocate(5*w.N*32);
  if(native)memory.buffer=shared?new SharedArrayBuffer(cursor):new ArrayBuffer(cursor);
  else if(cursor>memory.buffer.byteLength)memory.grow(Math.ceil(cursor/65536)-20);
  const arena=native?new Uint8Array(memory.buffer):null;
  const binding=native?require(native):null;
  const f=new Float64Array(memory.buffer),u=new Uint32Array(memory.buffer),c=new Int8Array(memory.buffer);
  const header=new Uint32Array(memory.buffer,ptr,6),order=new Uint32Array(memory.buffer,orderPtr,capacity);
  const events=new Uint32Array(memory.buffer,eventsPtr,capacity);
  const config=new Float64Array(memory.buffer,ptr+24,12);
  header.set([w.NX,w.NY,w.bugs.length,w.rng.state,0,0]);
  const cfg=w.settings;
  config.set([w.tick,cfg.sun,cfg.food,cfg.prey,+cfg.currents,+w.balanced,+cfg.seasons,w.stats.kills,0,w.W,w.H,0]);
  u.set([tiles,rocks,animals,bodies,eyes,minds,plans,orderPtr,eventsPtr,transfers],(ptr+120)/4);
  f.set(Life.OPTIC_COLORS.flatMap(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)),(ptr+160)/8);
  let rock=0;
  function addRock(r){f.set([r.x,r.y,r.r],rocks/8+3*rock++)}
  for(let i=0;i<w.N;i++){
    const t=w.patches[i],base=tiles/8+i*31,tail=base*2+46;
    f.set([t.base,t.food,t.clarity,t.dx,t.dy,t.light,t.stock,t.clearance],base);
    t.items.forEach((v,j)=>f.set([v.x,v.y,+v.rich],base+8+j*3));
    u[tail]=t.items.length;u[tail+3]=rock;
    t.rocks.forEach(addRock);u[tail+4]=rock;
    t.outcrops.forEach(addRock);u[tail+5]=rock;
    for(let k=0;k<9;k++)u[tail+6+k]=w.around[i][k];
  }
  const slots=[],free=[];
  for(let i=capacity-1;i>=w.bugs.length;i--)free.push(i);
  function put(b,id){
    slots[id]=b;
    const g=b.body,a=animals/8+stride*id,m=minds/8+27*id,h=bodies/8+STRIDES[4]/8*id;
    const xy=b.xy;
    f.set([b.x,b.y,b.angle,xy.co,xy.si,xy.minX,xy.maxX,xy.minY,xy.maxY],a);
    f.set(xy,a+9);f.set([b.vx,b.vy,b.energy,b.age,b.cool,b.flash,b.kills],a+57);
    f.set(b.mind.signals,m);f.set(b.mind.output,m+20);f[m+25]=+b.mind.touch;f[m+26]=b.mind.last;
    f[h+92]=g.mouthReach;f[h+90]=g.drag??0;f[h+91]=g.angular??0;
    f.set([b.id,g.radius,g.speed,g.turn,g.basal??g.cost,g.leaf,g.cutting,g.birth,g.life],h);
    const tail=h*8+456;
    u.set([g.n,g.role,g.eyes.length],tail/4);
    for(let i=0;i<g.n;i++){
      const v=g.cells[i];
      f[h+9+2*i]=v.x;f[h+10+2*i]=v.y;c[tail+12+i]=v.t;
      c[tail+36+i]=+(v.t===Life.SHELL||g.cells.some((other,j)=>other.t===Life.SHELL&&Life.adjacent(b.genome.genes[i],b.genome.genes[j])));
    }
    c.set(b.genome.brain,tail+60);
    g.eyes.forEach((e,j)=>{
      const p=eyes/8+(id*24+j)*31;
      f[p]=e.range;f[p+1]=e.night;
      for(let k=0;k<e.rays;k++){f[p+2+k*2]=e.angles[k].x;f[p+3+k*2]=e.angles[k].y}
      u[p*2+48]=e.cell;u[p*2+49]=e.rays;c.set(e.filter,p*8+200);
    });
  }
  w.bugs.forEach((b,id)=>{order[id]=id;put(b,id)});
  const pool=[],barrier=shared?new Int32Array(new SharedArrayBuffer(16)):null;
  function close(){
    if(shared){Atomics.store(barrier,0,-1);Atomics.notify(barrier,0)}
    for(const worker of pool)worker.terminate();
    pool.length=0;
  }
  try{
    await Promise.all(Array.from({length:threads-1},(_,i)=>launch({native,module,memory,ptr,barrier,id:i+1,threads},pool)));
  }catch(error){close();throw error}
  function feed(){
    if(native)binding(arena,4,0,0);
    else wasm.feed(ptr);
  }
  function phase(op){
    if(!shared){if(native)binding(arena,1,0,header[2]);else wasm.plan(ptr,0,header[2]);return}
    Atomics.store(barrier,3,op);
    Atomics.store(barrier,1,threads-1);
    Atomics.add(barrier,0,1);Atomics.notify(barrier,0);
    const end=Math.floor(header[2]/threads);
    if(op===3)feed();
    else if(native)binding(arena,op,0,end);
    else wasm.plan(ptr,0,end);
    let left;
    while((left=Atomics.load(barrier,1))>0){
      if(Atomics.wait(barrier,1,left,10000)==='timed-out')throw Error('Поток расчёта не ответил');
    }
    if(Atomics.load(barrier,2))throw Error('Ошибка параллельного расчёта');
  }
  function population(full){
    w.bugs.length=header[2];
    for(let i=0;i<header[2];i++){
      const id=order[i],b=slots[id],a=animals/8+stride*id;
      w.bugs[i]=b;b.x=f[a];b.y=f[a+1];
      if(!full)continue;
      b.angle=f[a+2];b.vx=f[a+57];b.vy=f[a+58];b.energy=f[a+59];b.age=f[a+60];
      b.cool=f[a+61];b.flash=f[a+62];b.kills=f[a+63];
      const m=minds/8+27*id;
      for(let k=0;k<20;k++)b.mind.signals[k]=f[m+k];
      for(let k=0;k<5;k++)b.mind.output[k]=f[m+20+k];
      b.mind.touch=!!f[m+25];b.mind.last=f[m+26];Life.located(b);
    }
  }
  // Time the contact stage only. Each trial tick advances the world once.
  // Use pairs in ABBA order so neither path sees only even or odd ticks.
  const adaptive=physics==null&&threads>=4;
  const times=[0,0];
  let useWorkers=false,sampled=0,nextTrial=0;
  const parallelPhysics=()=>shared&&(physics??(useWorkers&&header[2]>=2500));
  // Genome mutation and speciation have one implementation in engine.js.
  // Only actual division candidates cross the boundary during a tick.
  function run(steps){
    for(let k=0;k<steps&&header[2];k++){
      const t=++w.tick;
      const day=cfg.dayCycle?Life.daylight(t):1,season=cfg.seasons?Math.sin(t*.00078):0;
      if(native)binding(arena,0,day,season);
      else wasm.prepare(ptr,day,season);
      phase(1);
      const trial=adaptive&&header[2]>=2500&&t>=nextTrial;
      const parallel=trial?(sampled%4===1||sampled%4===2):parallelPhysics();
      const before=trial?performance.now():0;
      if(parallel)phase(3);
      else feed();
      if(native)binding(arena,2,+parallel,0);
      else wasm.commit(ptr,+parallel);
      if(trial){
        times[+parallel]+=performance.now()-before;
        if(++sampled===48){
          useWorkers=times[1]<times[0]*.98;
          times.fill(0);sampled=0;nextTrial=t+48*30;
        }
      }
      // The active and planned poses trade places, including on odd ticks.
      animals=u[(ptr+128)/4];
      w.stats.kills=config[7];w.stats.deaths+=header[4];
      for(let j=0;j<header[4];j++){
        const id=events[j];slots[id]=null;free.push(id);
      }
      w.rng.state=header[3];
      for(let j=0;j<header[5];j++){
        const id=events[header[4]+j],a=animals/8+stride*id,b=slots[id];
        b.x=f[a];b.y=f[a+1];b.energy=f[a+59];
        if(header[2]<capacity){
          const n=w.bugs.length;
          w.divide(b);
          if(w.bugs.length>n){
            const slot=free.pop();
            put(w.bugs.pop(),slot);order[header[2]++]=slot;
          }
        }
        f[a+59]=Math.min(1.7*b.body.birth,b.energy);
      }
      header[3]=w.rng.state;
      if(t%Life.EPOCH===0){population(false);w.record()}
    }
  }
  function sync(){
    population(true);
    for(let i=0;i<w.N;i++){
      const t=w.patches[i],a=tiles/8+i*31;
      t.light=f[a+5];t.stock=f[a+6];t.items.length=u[a*2+46];
      for(let j=0;j<t.items.length;j++){
        const p=a+8+j*3;
        t.items[j]={x:f[p],y:f[p+1],rich:!!f[p+2]};
      }
    }
    return w;
  }
  return {run,sync,close,threads,get parallelPhysics(){return parallelPhysics()},get alive(){return header[2]>0}};
}
const api={create,createNative};
if(node)module.exports=api;else scope.OceanKernel=api;
})(globalThis);
