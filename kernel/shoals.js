// Portable v6 worker. Rust owns the live numeric state between sync points.
// The same World methods as the reference engine handle all genetic events.
(function(scope){
'use strict';
const node=typeof process!=='undefined'&&process.versions?.node;
const strides=[432,400,24,776,1512,248,256,48];
const budget=['basal','attack','healing','movement','rotation','forward','lateral','omega','total','solar'];
const counters=['kills','shed','grazed','carcasses','harvested','scavenged','recycled','strikes','blocked'];
function supports(w){
  return w.roaming&&w.steady&&!w.settings.dayCycle&&!w.settings.currents&&w.settings.reproduction==='mixed';
}
function create(L,w,bytes,native=false,threads=1){
  if(!Number.isInteger(threads)||threads<1||threads>8)throw Error('Допустимо от 1 до 8 потоков');
  if(!native||process.platform!=='darwin')threads=1;
  if(!supports(w))throw Error('Для этой среды нужен расчёт в JavaScript');
  if(!native&&!bytes&&node)bytes=require('node:fs').readFileSync(require('node:path').join(__dirname,'shoals.wasm'));
  const module=native?require('./shoals.node'):new WebAssembly.Module(bytes);
  let core=arena(L,w,module,threads);
  return {
    run(steps){
      if(!Number.isSafeInteger(steps)||steps<0)throw Error('Некорректное число шагов');
      const end=w.tick+steps;
      while(w.tick<end&&w.bugs.length){
        if(!core.advance(Math.min(6,end-w.tick))){
          // Expand on demand on large maps, without reserving the population
          // ceiling in every worker. Newborns already exist on the JS side.
          core.sync();
          core=arena(L,w,module,threads);
        }
      }
    },
    sync(){core.sync();return w},
    get alive(){return w.bugs.length>0},
    get parallelPhysics(){return threads>1&&w.bugs.length>=256},
    close(){core=null}
  };
}
function arena(L,w,module,threads){
  const wasm=typeof module==='function'?null:new WebAssembly.Instance(module,{math:Math}).exports;
  if(wasm&&strides.some((v,i)=>wasm.stride(i)!==v))throw Error('Несовместимая сборка океана v6');
  const capacity=Math.min(w.limit,Math.max(512,w.bugs.length*2+128));
  let cursor=wasm?(wasm.__heap_base.value+63)&~63:0;
  function alloc(n){const p=cursor;cursor+=Math.ceil(n/8)*8;return p;}
  const rockCount=w.patches.reduce((n,t)=>n+t.rocks.length+t.outcrops.length+t.coast.length,0);
  const ptr=alloc(strides[0]),tiles=alloc(w.N*strides[1]),rocks=alloc(rockCount*24);
  const animals=alloc(capacity*strides[3]),bodies=alloc(capacity*strides[4]),eyes=alloc(capacity*24*248);
  const minds=alloc(capacity*256),order=alloc(capacity*4),events=alloc(capacity*4),routes=alloc(w.routes.length*48),active=alloc(w.N/8);
  const memory=wasm?wasm.memory:{buffer:new ArrayBuffer(cursor)};
  const packed=wasm?null:new Uint8Array(memory.buffer);
  if(cursor>memory.buffer.byteLength)memory.grow(Math.ceil((cursor-memory.buffer.byteLength)/65536));
  const f=new Float64Array(memory.buffer),u=new Uint32Array(memory.buffer),c=new Int8Array(memory.buffer);
  const header=new Uint32Array(memory.buffer,ptr,6),ids=new Uint32Array(memory.buffer,order,capacity);
  const map=ptr/8,slots=[],free=[],poses=[];
  header.set([w.NX,w.NY,w.bugs.length,w.rng.state,0,0]);
  f.set([w.tick,w.settings.sun,w.settings.food,w.settings.prey,0,0,w.W,w.H,...counters.map(k=>w.stats[k])],map+3);
  u.set([tiles,rocks,animals,bodies,eyes,minds,order,events,routes,w.routes.length],ptr/4+40);
  f.set(L.OPTIC_COLORS.flatMap(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)),map+25);
  f[map+52]=+!!w.cycle;
  f[map+53]=+!!w.highPower;
  w.routes.forEach((v,i)=>f.set([v.x,v.y,v.vx,v.vy,v.bend,v.phase],routes/8+6*i));
  c.fill(-1,active,active+w.N/8);
  let rock=0;
  function addRock(r){f.set([r.x,r.y,r.r],rocks/8+3*rock++);}
  for(let i=0;i<w.N;i++){
    const t=w.patches[i],p=tiles/8+i*50;
    if(w.cycle){f[p+48]=t.algae;f[p+49]=t.detritus;}
    f[p]=t.stock;f[p+1]=t.recharge;u[p*2+4]=t.items.length;u[p*2+5]=0xffffffff;
    f[p+3]=t.light;f[p+4]=t.clarity;f[p+5]=t.clearance;
    u[2*p+16]=rock;t.rocks.forEach(addRock);u[2*p+17]=rock;t.outcrops.forEach(addRock);
    u[2*p+18]=rock;t.coast.forEach(addRock);u[2*p+19]=rock;u[2*p+20]=t.zone;
    u.set(w.around[i],2*p+21);
    t.items.forEach((o,j)=>f.set([o.x,o.y,o.alga?2:+o.rich,o.expires,o.left??-1],p+23+j*5));
  }
  for(let i=capacity-1;i>=w.bugs.length;i--)free.push(i);
  function put(b,id){
    slots[id]=b;
    const g=b.body,a=animals/8+97*id,m=minds/8+32*id,h=bodies/8+189*id;
    const xy=b.xy;
    poses[id]=f.subarray(a+9,a+9+xy.length);
    if(w.cycle)f[a+96]=b.minerals;
    f.set([b.x,b.y,b.angle,xy.co,xy.si,xy.minX,xy.maxX,xy.minY,xy.maxY],a);
    f.set(xy,a+9);f.set([b.vx,b.vy,b.energy,b.age,b.cool,b.flash,b.kills,b.side,b.window,+b.held,b.graze],a+57);
    f.set(budget.map(k=>b.budget[k]),a+68);u.set(b.repair,2*a+156);
    f.set(b.mind.signals,m);f.set(b.mind.output,m+20);f[m+25]=+b.mind.touch;f[m+26]=b.mind.last;f.set(b.mind.local,m+27);
    f.set([b.id,g.radius,g.turn,g.basal,g.exposed?g.leafRate:0,g.cutting,g.birth,g.life,
      g.drag,g.angular,g.mouthReach,g.sideDrag,g.motor,g.cross,g.arm,b.genome.gut],h);
    u.set([g.n,g.role,g.eyes.length],2*h+296);
    const tail=h*8+1196;
    const mask=(n,i)=>n|(1<<i);
    u.set([g.fins.reduce(mask,0),g.leaves.reduce(mask,0),g.cells.reduce((n,v,i)=>v.t===L.MOUTH?mask(n,i):n,0)],2*h+374);
    for(let i=0;i<g.n;i++){
      const v=g.cells[i];
      f[h+16+2*i]=v.x;f[h+17+2*i]=v.y;f[h+64+2*i]=v.ax??0;f[h+65+2*i]=v.ay??0;
      f[h+112+i]=v.eff??0;u[2*h+272+i]=v.guard.reduce((n,j)=>n|(1<<j),0);
      c[tail+i]=v.t;c[tail+24+i]=v.degree;
    }
    c.set(b.genome.brain,tail+48);c.set(b.genome.senses,tail+248);
    g.eyes.forEach((e,j)=>{
      const p=eyes/8+(id*24+j)*31;
      f[p]=e.range;f[p+1]=e.night;
      for(let k=0;k<e.rays;k++){f[p+2+k*2]=e.angles[k].x;f[p+3+k*2]=e.angles[k].y;}
      u[p*2+48]=e.cell;u[p*2+49]=e.rays;c.set(e.filter,p*8+200);
    });
  }
  w.bugs.forEach((b,id)=>{ids[id]=id;put(b,id)});
  let first=true;
  function advance(steps){
    if(wasm)wasm.run(ptr,steps,+first);
    else module(packed,steps,+first,capacity,threads);
    first=false;
    w.tick=f[map+3];w.rng.state=header[3];
    const n=header[2],dead=header[4];
    if(dead){
      w.stats.deaths+=dead;
      for(let i=0;i<dead;i++){
        const id=u[events/4+i];slots[id]=null;free.push(id);
      }
      w.bugs.length=n;
      for(let i=0;i<n;i++)w.bugs[i]=slots[ids[i]];
    }
    for(let i=0;i<counters.length;i++)w.stats[counters[i]]=f[map+11+i];
    if(w.tick%6)return true;
    const breeding=header[5]>0;
    for(let i=0;i<n;i++){
      const id=ids[i],b=w.bugs[i],a=animals/8+97*id,m=minds/8+32*id;
      b.x=f[a];b.y=f[a+1];b.angle=f[a+2];b.kills=f[a+63];
      if(b.trace.length>=16)b.trace.shift();
      b.trace.push([w.tick,b.x,b.y,b.angle,Math.round(f[a+59]),f[a+65],b.kills,f[a+75],
        Math.max(0,f[m+21]-Math.max(0,f[m+22]))]);
      if(breeding){
        if(w.cycle)b.minerals=f[a+96];
        b.energy=f[a+59];b.age=f[a+60];b.mind.output[4]=f[m+24];
        b.xy.set(poses[id]);
      }else f[a+59]=Math.min(1.7*b.body.birth,f[a+59]);
    }
    if(breeding){
      w.pairAdults();
      for(let i=0;i<n;i++){
        const b=w.bugs[i];
        // The reference records post-pairing, pre-division energy.
        if(b.xy.mated===w.tick)b.trace.at(-1)[4]=Math.round(b.energy);
        if(b.energy>=1.48*b.body.birth&&b.age>130&&w.bugs.length<w.limit&&b.mind.output[4]>0&&b.xy.mated!==w.tick)w.divide(b);
        if(w.cycle)f[animals/8+97*ids[i]+96]=b.minerals;
        f[animals/8+97*ids[i]+59]=Math.min(1.7*b.body.birth,b.energy);
      }
      header[3]=w.rng.state;
      if(w.bugs.length<=capacity){
        for(let j=n;j<w.bugs.length;j++){const id=free.pop();ids[j]=id;put(w.bugs[j],id);}
        header[2]=w.bugs.length;
      }
    }
    if(w.tick%L.EPOCH===0)w.record();
    return w.bugs.length<=capacity;
  }
  function sync(){
    for(let i=0;i<header[2];i++){
      const id=ids[i],b=slots[id],a=animals/8+97*id,m=minds/8+32*id;
      if(w.cycle)b.minerals=f[a+96];
      b.x=f[a];b.y=f[a+1];b.angle=f[a+2];b.vx=f[a+57];b.vy=f[a+58];b.energy=f[a+59];b.age=f[a+60];
      b.cool=f[a+61];b.flash=f[a+62];b.kills=f[a+63];b.side=f[a+64];b.window=f[a+65];b.held=!!f[a+66];b.graze=f[a+67];
      for(let j=0;j<budget.length;j++)b.budget[budget[j]]=f[a+68+j];
      for(let j=0;j<b.repair.length;j++)b.repair[j]=u[2*a+156+j];
      for(let j=0;j<20;j++)b.mind.signals[j]=f[m+j];
      for(let j=0;j<5;j++){b.mind.output[j]=f[m+20+j];b.mind.local[j]=f[m+27+j];}
      b.mind.touch=!!f[m+25];b.mind.last=f[m+26];L.located(b);
    }
    for(let i=0;i<w.N;i++){
      const t=w.patches[i],p=tiles/8+i*50;
      if(w.cycle){t.algae=f[p+48];t.detritus=f[p+49];}
      t.stock=f[p];t.items.length=u[2*p+4];
      for(let j=0;j<t.items.length;j++){
        const k=p+23+5*j,o={x:f[k],y:f[k+1],rich:f[k+2]===1,expires:f[k+3]};
        if(f[k+2]===2)o.alga=true;
        if(f[k+4]>=0)o.left=f[k+4];
        t.items[j]=o;
      }
    }
  }
  return {advance,sync};
}
const api={supports,create};
if(node)module.exports=api;else scope.Shoals=api;
})(globalThis);
