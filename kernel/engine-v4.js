// The same fixed-step simulation runs in the browser and in Node.
(function lifeEngine(root) {
'use strict';
const W = 2304, H = 1536, R = 8.5, TILE = 96, NX = W/TILE, NY = H/TILE;
const EPOCH = 48, TAU = Math.PI*2, MAX_CELLS = 24;
const ARCHIVE_LIMIT=20000;
const SCALES = [1,2,4,8];
const PHOTO=0, FORAGER=1, HUNTER=2;
const CORE=0, LEAF=1, MOUTH=2, FANG=3, FIN=4, EYE=5, SHELL=6;
const TYPES = ['Ядро','Хлоропласт','Рот','Клык','Жгутик','Глаз','Панцирь'];
const ROLES = ['Фототрофы','Собиратели','Хищники'];
const DIR = [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];
const DEFAULTS = { mutation: 32, sun: 100, food: 100, prey: 100, seasons: true };
const clamp = (v,a,b) => Math.max(a,Math.min(v,b));
const wrap = (v,n) => v<0 ? v+n : v>=n ? v-n : v;
const delta = (d,n) => d>n/2 ? d-n : d < -n/2 ? d+n : d;
const index = (x,y,nx=NX) => Math.floor(x/TILE)+nx*Math.floor(y/TILE);
const grids=new Map();
function grid(scale) {
  if(!SCALES.includes(scale))throw Error('Неизвестный размер мира');
  if(grids.has(scale))return grids.get(scale);
  const nx=NX*scale,ny=NY*scale;
  const around=Array.from({length:nx*ny},(_,i)=>{
    const tiles=[];
    for(let r=0;r<=2;r++)for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)
      if(Math.max(Math.abs(x),Math.abs(y))===r)
        tiles.push(wrap(i%nx+x,nx)+nx*wrap(Math.floor(i/nx)+y,ny));
    return tiles;
  });
  const near=new Int32Array(around.flatMap(tiles=>tiles.slice(0,9)));
  const space={near,scale,W:W*scale,H:H*scale,NX:nx,NY:ny,N:nx*ny,limit:600*scale*scale,around};
  grids.set(scale,space);
  return space;
}
function hash(str) {
  let a = 2166136261;
  for (const c of String(str)) a = Math.imul(a ^ c.charCodeAt(0),16777619);
  return a >>> 0;
}
class Random {
  constructor(seed) { this.state = hash(seed) || 1; }
  next() {
    let a=this.state;
    a ^= a<<13; a ^= a>>>17; a ^= a<<5;
    this.state = a>>>0;
    return this.state/4294967296;
  }
  int(n) { return Math.floor(this.next()*n); }
  pick(items) { return items[this.int(items.length)]; }
  signed() { return this.next()*2-1; }
}

// A sparse recurrent controller. Zero removes a synapse. Integer weights
// keep the hereditary part compact and exact across JSON round trips.
const SENSORS=['Свет','Свет впереди','Свет справа − слева','Запас энергии','Касание',
  'Пища · вперёд','Пища · вправо','Пища · близость',
  'Без клыков · вперёд','Без клыков · вправо','Без клыков · близость',
  'С клыками · вперёд','С клыками · вправо','С клыками · близость'];
const ACTIONS=['Поворот','Тяга','Тормоз','Укус','Деление'];
const HIDDEN=5, BIAS=SENSORS.length, MEMORY=BIAS+1, WIDTH=MEMORY+HIDDEN;
const WEIGHTS=WIDTH*(HIDDEN+ACTIONS.length), UNIT=16, LIMIT=96, DECISION=6;
const BRAIN={SENSORS,ACTIONS,HIDDEN,BIAS,MEMORY,WIDTH,WEIGHTS,UNIT,LIMIT,DECISION};
function randomBrain(rng,balanced=false){
  const weights=Array(WEIGHTS).fill(0);
  for(let i=0;i<WEIGHTS;i++)if(rng.next()<.27)weights[i]=rng.int(41)-20;
  // All founders have the same distribution, independent of anatomy or diet.
  // Biases enable locomotion and division before selection has begun.
  const base=HIDDEN*WIDTH+BIAS;
  for(const [i,v] of [0,19,-9,12,16].entries())weights[base+i*WIDTH]=v+rng.int(11)-5;
  if(balanced){
    // Founders share a weak orienting reflex. These are ordinary mutable
    // synapses, with no diet label or target coordinates fed to the brain.
    const turn=HIDDEN*WIDTH;
    for(let i=turn;i<turn+WIDTH;i++)weights[i]=Math.round(weights[i]*.18);
    weights[turn+6]+=52;
    weights[turn+9]+=26;
    weights[turn+12]-=38;
  }
  return weights;
}
function mutateBrain(parent,rng){
  const weights=parent.slice();
  const edits=1+rng.int(4);
  for(let k=0;k<edits;k++){
    const mode=rng.next();
    let i=rng.int(WEIGHTS);
    for(let n=0;n<16&&(mode<.25?weights[i]!==0:weights[i]===0);n++)i=rng.int(WEIGHTS);
    if(!weights[i])weights[i]=(rng.int(26)+1)*(rng.int(2)?1:-1);
    else if(mode<.45)weights[i]=0;
    else {
      const step=(1+rng.int(10))*(rng.int(2)?1:-1);
      weights[i]=Math.abs(weights[i]+step)>LIMIT?weights[i]-step:weights[i]+step;
    }
  }
  if(weights.every((v,i)=>v===parent[i]))weights[0]=weights[0]?0:1;
  return weights;
}
function newMind(){
  const signals=Array(WIDTH).fill(0);
  signals[BIAS]=1;
  return {signals,output:Array(ACTIONS.length).fill(0),touch:false,last:0};
}
function infer(weights,mind,scratch){
  const {signals,output}=mind;
  let k=0;
  // Read the previous hidden vector before replacing any of its entries.
  for(let i=0;i<HIDDEN;i++){
    let sum=0;
    for(let j=0;j<WIDTH;j++)sum+=weights[k++]*signals[j];
    scratch[i]=Math.tanh(sum/UNIT);
  }
  for(let i=0;i<HIDDEN;i++)signals[MEMORY+i]=scratch[i];
  for(let i=0;i<ACTIONS.length;i++){
    let sum=0;
    for(let j=0;j<WIDTH;j++)sum+=weights[k++]*signals[j];
    output[i]=Math.tanh(sum/UNIT);
  }
}
function bearing(s,i,x,y,d,sight,co,si){
  if(d>=sight*sight){s[i]=s[i+1]=s[i+2]=0;return;}
  const r=Math.sqrt(d);
  s[i]=(x*co+y*si)/(r||1);
  s[i+1]=(y*co-x*si)/(r||1);
  s[i+2]=1-r/sight;
}
function decide(w,b,tile){
  const {W,H,NX,patches,bugs,first,next}=w;
  const {sight}=b.body,{co,si}=b.xy,{mind}=b,s=mind.signals;
  const p=patches[tile],range=sight*.64;
  const left=patches[index(wrap(b.x+(co+si)*range,W),wrap(b.y+(si-co)*range,H),NX)].light;
  const right=patches[index(wrap(b.x+(co-si)*range,W),wrap(b.y+(si+co)*range,H),NX)].light;
  s[0]=p.light;s[1]=(left+right)*.5-p.light;s[2]=right-left;
  s[3]=clamp(b.energy/(1.7*b.body.birth),0,1);s[4]=mind.touch?1:0;
  mind.touch=false;
  let food=sight*sight,other=food,fang=food,fx=0,fy=0,ox=0,oy=0,hx=0,hy=0;
  const near=w.around[tile],count=sight<=TILE?9:25;
  // The sensors describe the surroundings in body coordinates. Every
  // individual sees the same channels, regardless of which organs it has.
  for(let k=0;k<count;k++){
    const id=near[k];
    for(let j=first[id];j>=0;j=next[j]){
      const o=bugs[j];
      if(o===b)continue;
      const x=delta(o.x-b.x,W),y=delta(o.y-b.y,H),d=x*x+y*y;
      if(o.body.cutting){
        if(d<fang){fang=d;hx=x;hy=y;}
      }else if(d<other){other=d;ox=x;oy=y;}
    }
    for(const o of patches[id].items){
      const x=delta(o.x-b.x,W),y=delta(o.y-b.y,H),d=x*x+y*y;
      if(d<food){food=d;fx=x;fy=y;}
    }
  }
  bearing(s,5,fx,fy,food,sight,co,si);
  bearing(s,8,ox,oy,other,sight,co,si);
  bearing(s,11,hx,hy,fang,sight,co,si);
  infer(b.genome.brain,mind,w.scratch);
  mind.last=w.tick;
}
function throttle(out){return Math.max(0,out[1]-Math.max(0,out[2]));}

// One controlled decision. Clear memory, even light, half-full energy,
// a single object at ±45° and 60% of the visual range. Does not advance RNG.
function probe(brain,channel,side){
  const m=newMind();
  m.signals[0]=m.signals[3]=.5;
  const x=.6*Math.SQRT1_2;
  bearing(m.signals,5+3*channel,x,side*x,2*x*x,1,1,0);
  infer(brain,m,new Float64Array(HIDDEN));
  return m.output;
}
function reactions(bugs){
  return [[FORAGER,0,1],[HUNTER,1,1],[FORAGER,2,-1]].map(([role,channel,direction])=>{
    let total=0,passed=0;
    for(const b of bugs)if(b.body.role===role){
      total++;
      const {brain}=b.genome;
      if(direction*probe(brain,channel,-1)[0]<0&&direction*probe(brain,channel,1)[0]>0)passed++;
    }
    return {total,passed};
  });
}

// Ocean worlds (snapshot v3). Geography is a pure function of seed and size.
// All positions, including the centres of eyes and rocks, live on the torus.
const DAY=EPOCH*36;
const BIOMES=[
  {name:'Мелководье',color:'#53cfbb',light:1,food:.27,clarity:1,flow:.12,description:'Светлая прозрачная вода, редкие частицы пищи.'},
  {name:'Глубины',color:'#5486dd',light:.10,food:.96,clarity:.84,flow:.07,description:'Мало света даже в полдень, много органики.'},
  {name:'Рифы',color:'#bc92da',light:.65,food:.66,clarity:.97,flow:.16,description:'Каменные гряды, укрытия и узкие проливы.'},
  {name:'Заросли',color:'#98c968',light:.58,food:1.28,clarity:.42,flow:.05,description:'Обилие пищи. Мутная вода сокращает дальность зрения.'},
  {name:'Течения',color:'#6dbfe7',light:.72,food:.56,clarity:.91,flow:.99,description:'Сильный поток увлекает и букашек, и пищу.'},
  {name:'Пустоши',color:'#cea776',light:.26,food:.09,clarity:1,flow:.19,description:'Скудное освещение и почти нет новой пищи.'}
];
const daylight=t=>.22+.78*(.5+.5*Math.cos(t*TAU/DAY));
const tileAt=(w,x,y)=>index(wrap(x,w.W),wrap(y,w.H),w.NX);
function geography(w){
  const rng=new Random(w.seed+' / sea'),centres=[],rocks=[];
  const phase=rng.next()*TAU;
  for(let y=0;y<w.scale;y++)for(let x=0;x<w.scale;x++){
    const order=[0,1,2,3,4,5];
    for(let i=5;i>0;i--){const j=rng.int(i+1);[order[i],order[j]]=[order[j],order[i]];}
    for(let i=0;i<6;i++)centres.push({
      x:W*x+(i%3+.5+rng.signed()*.18)*W/3,
      y:H*y+(Math.floor(i/3)+.5+rng.signed()*.18)*H/2,
      id:order[i]});
  }
  for(const [i,p] of w.patches.entries()){
    const x=(i%w.NX+.5)*TILE,y=(Math.floor(i/w.NX)+.5)*TILE;
    const a=TAU*x/W,b=TAU*y/H;
    const u=x+97*Math.sin(2*b+a+phase)+37*Math.cos(5*b-3*a);
    const v=y+116*Math.cos(3*a-b+phase)+42*Math.sin(6*a+4*b);
    let sum=0,best=0,light=0,food=0,flow=0,clarity=0;
    for(const c of centres){
      const d=(delta(u-c.x,w.W)**2+delta(v-c.y,w.H)**2)/220000;
      if(d>5)continue;
      const weight=1/(.12+d**3),zone=BIOMES[c.id];
      if(weight>best){best=weight;p.zone=c.id;}
      sum+=weight;light+=zone.light*weight;food+=zone.food*weight;
      flow+=zone.flow*weight;clarity+=zone.clarity*weight;
    }
    const dir=phase+1.55*Math.cos(b+2*a)+.7*Math.sin(3*b-a);
    p.base=clamp(.17*p.light+.83*light/sum,.03,1);
    p.food=food/sum;p.clarity=clarity/sum;
    p.dx=Math.cos(dir)*flow/sum;p.dy=Math.sin(dir)*flow/sum;
    p.rocks=[];
    p.light=p.base*(w.settings.dayCycle?daylight(w.tick):1);
  }
  // Opposing curved ridges, with breaks, leave channels of different widths.
  for(const c of centres){
    const reef=c.id===2,angle=rng.next()*TAU,co=Math.cos(angle),si=Math.sin(angle);
    const ridges=reef?3:c.id===3?1:0;
    for(let k=0;k<ridges;k++){
      const n=reef?9:4,offset=(k-(ridges-1)*.5)*216,breakAt=2+rng.int(5);
      for(let j=0;j<n;j++){
        if(j===breakAt)continue;
        const x=(j-(n-1)*.5)*78,y=offset+Math.sin(j*.83+k*.6)*48;
        rocks.push({x:wrap(c.x+co*x-si*y,w.W),y:wrap(c.y+si*x+co*y,w.H),r:39+rng.next()*28});
      }
    }
    for(let j=0;j<3;j++)rocks.push({x:wrap(c.x+rng.signed()*349,w.W),y:wrap(c.y+rng.signed()*350,w.H),r:20+rng.next()*30});
  }
  w.centres=centres;
  indexRocks(w,rocks);
}
// Each tile knows all rock discs that overlap it, including across seams.
function indexRocks(w,rocks){
  w.rocks=rocks;
  // Any rock outside the 5×5 neighbourhood is at least two tiles
  // away from every point of the centre tile, minus its radius (≤ 67).
  for(const p of w.patches){p.rocks=[];p.outcrops=[];p.coast=[];p.clearance=2*TILE-70;}
  for(const r of rocks){
    const tile=tileAt(w,r.x,r.y);
    w.patches[tile].outcrops.push(r);
    for(const i of w.around[tile]){
      const x=Math.abs(delta((i%w.NX+.5)*TILE-r.x,w.W));
      const y=Math.abs(delta((Math.floor(i/w.NX)+.5)*TILE-r.y,w.H));
      const gap=Math.hypot(Math.max(0,x-TILE/2),Math.max(0,y-TILE/2))-r.r;
      w.patches[i].clearance=Math.min(w.patches[i].clearance,gap);
      if(gap<=2*TILE-70)w.patches[i].coast.push(r);
      if(x<TILE/2+r.r+R&&y<TILE/2+r.r+R)w.patches[i].rocks.push(r);
    }
  }
}
function solid(w,x,y,radius){
  for(const r of w.patches[tileAt(w,x,y)].rocks)
    if(delta(x-r.x,w.W)**2+delta(y-r.y,w.H)**2<(radius+r.r)**2)return true;
  return false;
}
function clearBody(w,b){
  for(let j=0;j<b.xy.length;j+=2)if(solid(w,b.x+b.xy[j],b.y+b.xy[j+1],R))return false;
  return true;
}
function place(w,b,birth){
  const x=b.x,y=b.y;
  for(let i=0;i<96;i++){
    if(clearBody(w,b))return true;
    if(birth){
      const a=i*2.39996,d=15+i*2.8;
      b.x=wrap(x+Math.cos(a)*d,w.W);b.y=wrap(y+Math.sin(a)*d,w.H);
    }else{b.x=w.rng.next()*w.W;b.y=w.rng.next()*w.H;}
  }
  return clearBody(w,b);
}
// Resolve per-cell penetrations by translating the whole body. If wedged
// between walls, fall back to the last valid rigid pose, never split cells.
function shore(w,b){
  const p=w.patches[index(b.x,b.y,w.NX)],radius=b.body.radius;
  if(p.clearance>radius)return;
  if(radius<2*TILE-70){
    let near=false;
    for(let i=0;i<p.coast.length;i++){
      const r=p.coast[i],dist=r.r+radius+.001;
      if(delta(b.x-r.x,w.W)**2+delta(b.y-r.y,w.H)**2<dist*dist){near=true;break;}
    }
    if(!near)return;
  }
  for(let pass=0;pass<4;pass++){
    let hit=false;
    for(let j=0;j<b.xy.length;j+=2){
      const x=b.x+b.xy[j],y=b.y+b.xy[j+1];
      for(const r of w.patches[tileAt(w,x,y)].rocks){
        const dx=delta(x-r.x,w.W),dy=delta(y-r.y,w.H),d2=dx*dx+dy*dy;
        if(d2>=(r.r+R)**2)continue;
        hit=true;b.mind.touch=true;
        const push=(r.r+R+.001)/(Math.sqrt(d2)||1)-1;
        b.x=wrap(b.x+dx*push,w.W);b.y=wrap(b.y+dy*push,w.H);
        break;
      }
    }
    if(!hit)return;
  }
  if(!clearBody(w,b)){
    b.x=b.xy.oldX;b.y=b.xy.oldY;b.angle=b.xy.oldAngle;located(b);
  }
}
function drift(w){
  // Move each particle at most once. Limit each tile to five particles.
  const queue=w.transfers;
  for(let i=0;i<w.N;i++){
    const p=w.patches[i];
    for(let j=p.items.length-1;j>=0;j--){
      const o=p.items[j],x=wrap(o.x+6*p.dx,w.W),y=wrap(o.y+6*p.dy,w.H);
      const n=index(x,y,w.NX);
      if(solid(w,x,y,4))continue;
      if(i!==n){
        const dest=w.patches[n];
        if(dest.items.length+(dest.incoming||0)>=5)continue;
        dest.incoming=(dest.incoming||0)+1;
        p.items.splice(j,1);queue.push(dest,o);
      }
      o.x=x;o.y=y;
    }
  }
  for(let i=0;i<queue.length;i+=2){
    queue[i].items.push(queue[i+1]);queue[i].incoming--;
  }
  queue.length=0;
}
function regions(w){
  const rows=BIOMES.map(()=>({counts:[0,0,0],pop:0,species:new Set(),cells:0,eyes:0,gen:0,night:0}));
  for(const b of w.bugs){
    const r=rows[w.patches[index(b.x,b.y,w.NX)].zone];
    r.counts[b.body.role]++;r.pop++;r.species.add(b.sp);r.cells+=b.body.n;
    r.eyes+=b.body.eyes.length;r.gen=Math.max(r.gen,b.gen);
    for(const e of b.body.eyes)r.night+=e.night;
  }
  for(const r of rows)r.species=r.species.size;
  return rows;
}

// The last nine brain inputs are three learned receptive channels. Each
// eye has its own shared weights for processing individual ray samples.
const RETINA_LABELS=['Свет','Свет впереди','Свет справа − слева','Запас энергии','Касание',
  ...['A','B','C'].flatMap(n=>[n+' · вперёд',n+' · вправо',n+' · отклик'])];
const FOOD=7,STONE=8;
const OPTIC_COLORS=['#ffd05b','#a1ea6f','#f89185','#ffeac7','#7ce2ed','#c2ecff','#b0d1e8','#ffd689','#8393aa'];
const pigments=OPTIC_COLORS.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255));
const BAND=14; // 9 material indicators, RGB, proximity, relative approach speed
function lens(genes,cell,rng,balanced){
  let x=0,y=0;
  for(const other of genes)if(adjacent(cell,other)){
    x+=cell[0]-other[0]+(cell[1]-other[1])*.5;
    y+=(cell[1]-other[1])*Math.sqrt(3)/2;
  }
  const eye={dir:Math.atan2(y,x)+rng.signed()*.34,fov:72+rng.int(63),reach:135+rng.int(71),
    rays:7+rng.int(2)*2,night:.12+rng.next()*.57,
    filter:Array.from({length:3*BAND},()=>rng.int(33)-16)};
  if(balanced){
    const f=eye.filter=eye.filter.map(v=>Math.round(v/4));
    f[FOOD]+=32;
    for(const t of [CORE,LEAF,MOUTH,FIN,EYE])f[BAND+t]+=19;
    f[2*BAND+STONE]+=32;
    f[2*BAND+FANG]+=35;
  }
  return eye;
}
function develop(g,rng,mutating=false,balanced=false){
  const indices=[];
  for(const c of g.genes){
    if(c[2]!==EYE){c.length=3;continue;}
    if(!c[3])c[3]=lens(g.genes,c,rng,balanced);
    indices.push(c);
  }
  if(mutating&&indices.length&&rng.next()<.67){
    const c=rng.pick(indices),eye=c[3]={...c[3]};
    switch(rng.int(7)){
      case 0:eye.dir=(eye.dir+rng.signed()*.65)%TAU;break;
      case 1:eye.fov=clamp(eye.fov+rng.int(45)-22,40,170);break;
      case 2:eye.reach=clamp(eye.reach+rng.int(45)-22,75,240);break;
      case 3:eye.rays=clamp(eye.rays+(rng.int(2)?2:-2),5,11);break;
      case 4:eye.night=clamp(eye.night+rng.signed()*.22,0,1);break;
      default:{
        const j=rng.int(BAND*3);
        eye.filter=eye.filter.slice();eye.filter[j]=clamp(eye.filter[j]+rng.int(25)-12,-48,48);
      }
    }
  }
  return g;
}
function makeEyes(genes){
  const eyes=[];
  for(let i=0;i<genes.length;i++)if(genes[i][2]===EYE){
    const lens=genes[i][3],angles=[];
    for(let j=0;j<lens.rays;j++){
      const a=lens.dir+(j/(lens.rays-1)-.5)*lens.fov*Math.PI/180;
      angles.push({x:Math.cos(a),y:Math.sin(a)});
    }
    eyes.push({...lens,cell:i,angles,range:lens.reach*(1.18-lens.fov/400)});
  }
  return eyes;
}
function rayBuffer(){
  return Array.from({length:11},()=>({x:0,y:0,d:0,type:-1,own:false,approach:0}));
}
function hitDisc(rays,n,x,y,r,type,own,vx,vy){
  const d2=x*x+y*y-r*r;
  for(let i=0;i<n;i++){
    const ray=rays[i],along=x*ray.x+y*ray.y;
    if(d2>=0&&(along<=0||along>ray.d+r))continue;
    const disc=along*along-d2;
    if(disc<0)continue;
    const t=d2<0?0:along-Math.sqrt(disc);
    if(t>=ray.d)continue;
    ray.d=t;ray.type=type;ray.own=own;
    ray.approach=own?0:clamp((vx*ray.x+vy*ray.y)/6,-1,1);
  }
}
function scanEye(w,b,e,capture){
  const ox=wrap(b.x+b.xy[2*e.cell],w.W),oy=wrap(b.y+b.xy[2*e.cell+1],w.H);
  const local=w.patches[index(ox,oy,w.NX)],n=e.rays,rays=w.rays;
  const illumination=clamp(local.light*w.settings.sun/100,0,1);
  const range=e.range*local.clarity*(.18+.82*(e.night+(1-e.night)*Math.sqrt(illumination)));
  for(let j=0;j<n;j++){
    const a=e.angles[j],ray=rays[j];
    ray.x=b.xy.co*a.x-b.xy.si*a.y;ray.y=b.xy.si*a.x+b.xy.co*a.y;
    ray.d=range;ray.type=-1;ray.own=false;ray.approach=0;
  }
  // Body centres are indexed, so include even a distant centre whose tip
  // can occlude the ray. Each patch in this periodic window is visited once.
  const pad=range+Math.max(70,w.maxRadius);
  const x0=Math.floor((ox-pad)/TILE),x1=Math.floor((ox+pad)/TILE);
  const y0=Math.floor((oy-pad)/TILE),y1=Math.floor((oy+pad)/TILE);
  const left=rays[0],right=rays[n-1],foodReach=(range+4)**2;
  for(let ty=y0;ty<=y1;ty++)for(let tx=x0;tx<=x1;tx++){
    const id=wrap(ty,w.NY)*w.NX+wrap(tx,w.NX),p=w.patches[id];
    if(p.outcrops.length)for(const rock of p.outcrops){
      const x=delta(rock.x-ox,w.W),y=delta(rock.y-oy,w.H);
      if(x*x+y*y<(range+rock.r)**2)hitDisc(rays,n,x,y,rock.r,STONE,false,b.vx,b.vy);
    }
    if(p.items.length){
      // Outside the cone or range even the closest pellet cannot intersect.
      const x=(tx+.5)*TILE-ox,y=(ty+.5)*TILE-oy;
      const dx=Math.max(0,Math.abs(x)-TILE/2),dy=Math.max(0,Math.abs(y)-TILE/2);
      const pad=TILE*Math.SQRT1_2+4.001;
      if(dx*dx+dy*dy<foodReach&&left.x*y-left.y*x>=-pad&&right.x*y-right.y*x<=pad)
        for(const o of p.items){
          const x=delta(o.x-ox,w.W),y=delta(o.y-oy,w.H);
          if(x*x+y*y<foodReach)hitDisc(rays,n,x,y,4,FOOD,false,
            b.vx-(w.settings.currents?p.dx:0),b.vy-(w.settings.currents?p.dy:0));
        }
    }
    for(let j=w.first[id];j>=0;j=w.next[j]){
      const other=w.bugs[j],dx=delta(other.x-ox,w.W),dy=delta(other.y-oy,w.H);
      if(dx*dx+dy*dy>(range+other.body.radius)**2)continue;
      const radius=other.body.radius+.001;
      if(left.x*dy-left.y*dx < -radius||right.x*dy-right.y*dx > radius)continue;
      for(let k=0;k<other.body.n;k++){
        if(b===other&&e.cell===k)continue;
        const x=dx+other.xy[2*k],y=dy+other.xy[2*k+1];
        if(x*x+y*y<(range+R)**2)hitDisc(rays,n,x,y,R,other.body.cells[k].t,b===other,b.vx-other.vx,b.vy-other.vy);
      }
    }
  }
  if(capture)capture.push({eye:e,ox,oy,range,rays:rays.slice(0,n).map(r=>({...r}))});
  return range;
}
function perceive(w,b,s,capture){
  const {eyes}=b.body;
  s.fill(0,5,14);
  let forward=0,side=0,total=0;
  for(const e of eyes){
    const range=scanEye(w,b,e,capture);
    const strength=1/(e.rays*Math.sqrt(eyes.length));
    for(let i=0;i<e.rays;i++){
      const r=w.rays[i],a=e.angles[i];
      if(r.own)continue;
      const x=b.x+b.xy[e.cell*2]+r.x*r.d,y=b.y+b.xy[e.cell*2+1]+r.y*r.d;
      const dLight=clamp(w.patches[tileAt(w,x,y)].light*w.settings.sun/100,0,1)-s[0];
      forward+=dLight*a.x;side+=dLight*a.y;total++;
      if(r.type<0)continue;
      const rgb=pigments[r.type],close=1-r.d/range;
      for(let k=0;k<3;k++){
        const f=e.filter,j=BAND*k;
        const v=f[j+r.type]+.4*(f[j+9]*rgb[0]+f[j+10]*rgb[1]+f[j+11]*rgb[2])+f[j+12]*close+f[j+13]*r.approach;
        const response=Math.tanh(v/16)*strength*(.5+close)*3;
        s[5+k*3]+=a.x*response;s[6+k*3]+=a.y*response;s[7+k*3]+=response;
      }
    }
  }
  s[1]=forward/(total||1);s[2]=side/(total||1);
  for(let j=5;j<14;j++)s[j]=clamp(s[j],-1,1);
}
function oceanDecision(w,b,i){
  const m=b.mind,s=m.signals;
  s[0]=clamp(w.patches[i].light*w.settings.sun/100,0,1);
  s[3]=clamp(b.energy/(1.7*b.body.birth),0,1);s[4]=m.touch?1:0;m.touch=false;
  perceive(w,b,s);
  infer(b.genome.brain,m,w.scratch);m.last=w.tick;
}

// Axial coordinates on a triangular lattice. Each neighbour touches at exactly 2R.
function adjacent(a,b) {
  const q=a[0]-b[0], r=a[1]-b[1];
  return q*q+r*r+q*r===1;
}
function connected(genes) {
  if(!genes.length || genes.length>MAX_CELLS || genes[0][2]!==CORE) return false;
  const seen = new Set(), queue = [genes[0]];
  for(const [q,r,t] of genes) {
    const k=q+','+r;
    if(seen.has(k) || !Number.isInteger(q) || !Number.isInteger(r) ||
      !Number.isInteger(t) || t<0 || t>=TYPES.length || (!t && seen.size)) return false;
    seen.add(k);
  }
  for(const a of queue) for(const b of genes)
    if(!queue.includes(b) && adjacent(a,b)) queue.push(b);
  return queue.length===genes.length;
}
function addCell(genes,t,rng) {
  const choices=[];
  for(const [q,r] of genes) for(const [dq,dr] of DIR) {
    const x=q+dq,y=r+dr;
    if(genes.some(b=>b[0]===x && b[1]===y)) continue;
    // Keep an exposed leading edge for sensory and feeding cells.
    const forward = t===FANG || t===MOUTH || t===EYE ? 1 : t===FIN ? -1 : 0;
    const score = rng.next()*3 + forward*(x+y/2);
    choices.push({score,x,y});
  }
  const c=choices.reduce((a,b)=>a.score>b.score?a:b);
  genes.push([c.x,c.y,t]);
}
function build(genome,balanced=!!genome.optical) {
  const counts=Array(TYPES.length).fill(0);
  const links=[];
  const cells=genome.genes.map(([q,r,t],i)=>{
    counts[t]++;
    let degree=0;
    for(let j=0;j<genome.genes.length;j++) if(adjacent(genome.genes[i],genome.genes[j])) {
      if(j<i) links.push([i,j]);
      degree++;
    }
    return {x:(2*q+r)*R,y:r*Math.sqrt(3)*R,t,degree};
  });
  const n=cells.length;
  const cx=cells.reduce((a,c)=>a+c.x,0)/n, cy=cells.reduce((a,c)=>a+c.y,0)/n;
  let radius=0, inertia=0, exposed=0, cutting=0, mouthReach=0;
  for(const c of cells) {
    c.x-=cx; c.y-=cy;
    const d=Math.hypot(c.x,c.y);
    inertia+=d*d*(balanced&&c.t===SHELL?1.75:1);
    radius=Math.max(radius,d+R);
    if(c.t===MOUTH)mouthReach=Math.max(mouthReach,d+R+6.001);
    if(c.t===LEAF) exposed+=1-.07*c.degree;
    if(c.t===FANG && c.degree<6) cutting++;
  }
  const role=cutting ? HUNTER : counts[MOUTH] ? FORAGER : PHOTO;
  const mass=n+counts[SHELL]*.75;
  const eyes=genome.optical?makeEyes(genome.genes):null;
  const sight=eyes?Math.max(0,...eyes.map(e=>e.range)):clamp(74+counts[EYE]*60+(cutting?30:0),74,192);
  const body={cells,links,n,counts,radius,role,sight,exposed,cutting,eyes,mouthReach,
    birth:130+26*mass, life:1200+n*57};
  const eyeCost=eyes?eyes.reduce((s,e)=>s+(balanced?.010:.026)*(e.rays/7)*(e.reach/160)*(1+e.night*e.night),0):.025*counts[EYE];
  if(balanced){
    // Each cell is a disc rotating about the body centre. Translation
    // and rotation use the same price per squared effective speed.
    const radius2=inertia/mass+R*R/2;
    const speed=(.26+4.3*Math.sqrt(counts[FIN]/mass))*genome.drive;
    const turn=clamp((counts[FIN]?2.1:.8)/Math.sqrt(radius2),.02,.16);
    const drag=.012*Math.sqrt(mass),angular=drag*radius2;
    const basal=.15+.032*mass-.018*counts[EYE]+eyeCost+.063*counts[FANG];
    const leaf=1.28/(1+4*counts[MOUTH]+7*counts[FANG])*exposed;
    return {...body,speed,turn,basal,drag,angular,leaf,cost:basal+drag*speed*speed};
  }
  const speed=(.44+3.45*Math.sqrt((counts[FIN]+.15)/mass))*genome.drive;
  const turn=clamp(.17*Math.sqrt(265*n/(inertia+150*n)),.035,.16);
  const cost=.15+.032*mass+eyeCost+.063*counts[FANG]+.022*speed*speed*Math.sqrt(n);
  return {...body,speed,turn,cost,leaf:.78/(1+.36*(counts[MOUTH]+counts[FANG]))*exposed};
}
// Shared by the inspector and the v4 simulation. No per-tick allocation.
function energyCost(body,speed,omega,details){
  const movement=body.drag*speed*speed,rotation=body.angular*omega*omega;
  if(details){details.movement=movement;details.rotation=rotation;}
  return body.basal+movement+rotation;
}
function energyBudget(body,out){
  if(body.basal==null)return null;
  const budget={basal:body.basal};
  budget.total=energyCost(body,body.speed*throttle(out),body.turn*out[0],budget);
  return budget;
}
const pools=[
  [LEAF,LEAF,LEAF,LEAF,FIN,SHELL,EYE],
  [MOUTH,MOUTH,FIN,FIN,SHELL,EYE,LEAF],
  [FANG,FIN,FIN,FIN,EYE,SHELL]
];
function founder(role,rng) {
  const genes=[[0,0,CORE]];
  const start=[[LEAF,LEAF,LEAF,LEAF],[MOUTH,FIN,EYE],[FANG,FIN,FIN,EYE]][role];
  for(const t of start) addCell(genes,t,rng);
  const size=6+rng.int(7);
  while(genes.length<size) addCell(genes,rng.pick(pools[role]),rng);
  return {genes,drive:.86+rng.next()*.34,fear:.35+rng.next()*.63,
    wander:.16+rng.next()*.75, affinity:.4+rng.next()*.6};
}
function mutate(genome,role,rng,balanced=!!genome.optical) {
  const genes=genome.genes.map(c=>c.slice());
  const g={...genome,genes};
  if(g.brain){
    const mode=rng.next();
    if(mode<.75)g.brain=mutateBrain(g.brain,rng);
    if(mode<.45)return g.optical?develop(g,rng,true,balanced):g;
  }
  const type=()=>rng.next()<.27 ? 1+rng.int(6) : rng.pick(pools[role]);
  const roll=rng.next(), k=1+rng.int(genes.length-1);
  if(roll<.26 && genes.length<MAX_CELLS) addCell(genes,type(),rng);
  else if(roll<.52 && genes.length>3) {
    const [old]=genes.splice(k,1);
    if(!connected(genes)) genes.splice(k,0,old);
    else if(roll>.41) addCell(genes,old[2],rng);
  } else if(roll<.76) genes[k][2]=type();
  else if(roll<.84) {
    const j=1+rng.int(genes.length-1);
    [genes[j][2],genes[k][2]]=[genes[k][2],genes[j][2]];
  }
  else if(roll<.89) {
    // A shared developmental switch can repurpose a whole class of cells.
    const from=genes[k][2], to=rng.pick([LEAF,LEAF,MOUTH,FANG,FIN,SHELL,EYE]);
    for(const c of genes) if(c[2]===from) c[2]=to;
  }
  const trait=g.brain?'drive':rng.pick(['drive','fear','wander','affinity']);
  g[trait]=clamp(g[trait]+rng.signed()*.22,trait==='drive'?.55:0,trait==='drive'?1.55:1);
  return g.optical?develop(g,rng,true,balanced):g;
}
function diverged(a,b) {
  let shared=0;
  for(const [q,r,t] of a.genes) if(b.genes.some(c=>c[0]===q && c[1]===r && c[2]===t)) shared++;
  return 2*shared/(a.genes.length+b.genes.length) < .76;
}
const roots=['Люм','Вел','Ир','Флор','Арк','Сол','Эл','Нокт','Корал','Орб','Мир','Циан','Лун','Вир','Астр','Руб','Зефир','Крис','Мел','Орх','Лир','Фер','Тал','Амб','Квар','Дюн','Гел','Искр','Рифт','Ним','Тор','Сильв'];
const ends=['ея','арис','елла','ис','она','ия','ора','акс','ана','ина','ор','ит','ион','ида','ус','еяна','икс'];
function speciesName(id) {
  const p=(id*137+86)%(roots.length*ends.length), cycle=Math.floor((id-1)/(roots.length*ends.length));
  return roots[p%roots.length]+ends[Math.floor(p/roots.length)]+(cycle?' '+(cycle+1):'');
}
// A periodic light field, continuous across the edges of the world.
function light(x,y,phase=0,scale=1) {
  let a=TAU*x/W, b=TAU*y/H;
  if(scale>1){
    // Warp the local zones by a slower, periodic field across the full map.
    const u=a/scale,v=b/scale;
    a+=1.3*Math.sin(u+2*v+phase)+.58*Math.cos(3*u-v);
    b+=1.1*Math.cos(v-u+phase)+.42*Math.sin(2*u+3*v);
  }
  return clamp(.5+.32*Math.sin(a+.73*Math.sin(b+phase)+.27*Math.cos(3*b-a))
    +.17*Math.sin(2*a+b+phase)+.11*Math.cos(3*b-2*a)+.06*Math.sin(4*a+5*b+phase),.025,1);
}
function located(b) {
  const co=Math.cos(b.angle),si=Math.sin(b.angle);
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(let i=0;i<b.body.n;i++) {
    const c=b.body.cells[i];
    const x=b.xy[2*i]=c.x*co-c.y*si;
    const y=b.xy[2*i+1]=c.x*si+c.y*co;
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);
    minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  b.xy.angle=b.angle; b.xy.co=co; b.xy.si=si;
  b.xy.minX=minX;b.xy.maxX=maxX;b.xy.minY=minY;b.xy.maxY=maxY;
}
function bite(world,a,b,i) {
  if(a.mind&&a.mind.output[3]<=0)return;
  if(a.cool>0 || b.energy<=0 || (!world.balanced&&b.body.role===HUNTER) || b.age<45 || a.energy<=0) return;
  const guard = b.body.cells[i].t===SHELL || b.body.cells.some((c,j)=>
    c.t===SHELL && adjacent(b.genome.genes[i],b.genome.genes[j]));
  const glare=world.ocean?0:world.patches[index(b.x,b.y,world.NX)].light;
  const power=(1-.99*glare*glare)*(.60+.19*Math.sqrt(a.body.cutting))*(guard?.18:1)*world.settings.prey/100;
  a.cool=guard?48:32;
  a.flash=5;
  if(world.rng.next()>power) return;
  const loss=Math.min(b.energy,108+50*Math.sqrt(a.body.cutting));
  b.energy-=loss;
  b.flash=7;
  a.energy+=loss*(world.balanced?0.8:.95);
  if(b.energy<=0) { a.kills++; world.stats.kills++; a.cool=64; }
}
function contact(world,a,b) {
  const {W,H}=world;
  const dx=delta(b.x-a.x,W),dy=delta(b.y-a.y,H);
  const reach=a.body.radius+b.body.radius;
  if(dx*dx+dy*dy>reach*reach) return;
  let min=4*R*R, nx=0,ny=0;
  const A=a.xy,B=b.xy;
  // Reject separated bodies and rows before testing exact circle contacts.
  // Preserve pair order and floating point evaluation for reproducible bites.
  const left=dx+B.minX-2*R-1e-9,right=dx+B.maxX+2*R+1e-9;
  const top=dy+B.minY-2*R-1e-9,bottom=dy+B.maxY+2*R+1e-9;
  if(A.maxX<left||A.minX>right||A.maxY<top||A.minY>bottom)return;
  for(let i=0;i<A.length;i+=2) {
    const ax=A[i],ay=A[i+1];
    if(ax<left||ax>right||ay<top||ay>bottom)continue;
    for(let j=0;j<B.length;j+=2) {
      const x=dx+B[j]-ax, y=dy+B[j+1]-ay;
      const d=x*x+y*y;
      if(d>4*R*R) continue;
      if(a.mind)a.mind.touch=b.mind.touch=true;
      if(a.body.cells[i/2].t===FANG) bite(world,a,b,j/2);
      if(b.body.cells[j/2].t===FANG) bite(world,b,a,i/2);
      if(d<min) {min=d; nx=x; ny=y;}
    }
  }
  if(min<4*R*R) {
    const d=Math.sqrt(min)||.001, push=(R*2-d+.05)/d;
    const f=b.body.n/(a.body.n+b.body.n);
    a.x=wrap(a.x-nx*push*f,W); a.y=wrap(a.y-ny*push*f,H);
    b.x=wrap(b.x+nx*push*(1-f),W); b.y=wrap(b.y+ny*push*(1-f),H);
  }
}

// Treat imported snapshots as data. Reject invalid references before swapping a live world.
function validate(s) {
  const {W,H,N,limit}=grid(s.scale??1);
  function check(ok){if(!ok)throw Error('Повреждённое сохранение');}
  const nat=n=>Number.isSafeInteger(n)&&n>=0;
  const range=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
  const coords=o=>range(o.x,0,W)&&o.x<W&&range(o.y,0,H)&&o.y<H;
  function genome(g){
    check(Array.isArray(g.genes)&&g.genes.length>=3&&connected(g.genes));
    check(g.genes[0][0]===0&&g.genes[0][1]===0&&range(g.drive,.55,1.55));
    if(s.version>=3){
      check(g.optical===true);
      for(const c of g.genes){
        if(c[2]!==EYE){check(c.length===3);continue;}
        const e=c[3];
        check(e&&range(e.dir,-TAU,TAU)&&range(e.reach,75,240)&&range(e.night,0,1)&&
          range(e.fov,40,170)&&[5,7,9,11].includes(e.rays)&&Array.isArray(e.filter)&&
          e.filter.length===BAND*3&&e.filter.every(v=>Number.isInteger(v)&&Math.abs(v)<=48));
      }
    }else check(!g.optical);
    if(s.version>=2)check(Array.isArray(g.brain)&&g.brain.length===WEIGHTS&&
      g.brain.every(v=>Number.isInteger(v)&&Math.abs(v)<=LIMIT));
    else {
      check(g.brain===undefined);
      for(const k of ['fear','wander','affinity'])check(range(g[k],0,1));
    }
  }
  check([1,2,3,4].includes(s.version)&&typeof s.seed==='string'&&Number.isFinite(s.phase));
  check([s.tick,s.lastId,s.lastSpecies,s.rng].every(nat)&&s.rng>0);
  check(typeof s.settings.seasons==='boolean');
  for(const key of ['mutation','sun','food','prey'])check(range(s.settings[key],0,200));
  for(const key of ['born','deaths','kills','mutations'])check(nat(s.stats[key]));
  if(s.version>=3){
    check(typeof s.settings.dayCycle==='boolean'&&typeof s.settings.currents==='boolean');
    check(Array.isArray(s.zones)&&s.zones.length<=121&&s.zones.every(z=>nat(z.epoch)&&
      Array.isArray(z.pop)&&z.pop.length===6&&z.pop.every(n=>nat(n)&&n<=limit)));
  }
  if(s.version>=2){
    check(nat(s.stats.brainMutations)&&s.stats.brainMutations<=s.stats.mutations);
    check(s.baseline==null||(Array.isArray(s.baseline)&&s.baseline.length===3&&
      s.baseline.every(r=>nat(r.total)&&r.total<=limit&&nat(r.passed)&&r.passed<=r.total)));
  }
  check(Array.isArray(s.history)&&s.history.length>0&&s.history.length<=1201);
  check(!s.timeline||(Array.isArray(s.timeline)&&s.timeline.length<=1201&&nat(s.interval)&&s.interval>0));
  for(const h of [...s.history,...s.timeline||[]])
    check(nat(h.epoch)&&h.counts.length===3&&h.counts.every(n=>nat(n)&&n<=limit)&&
      nat(h.species)&&nat(h.maxGen)&&range(h.avg,0,MAX_CELLS));
  check(s.patches.length===N&&s.bugs.length<=limit);
  for(const p of s.patches)check(range(p.stock,0,1)&&p.items.length<=5&&
    p.items.every(o=>coords(o)&&typeof o.rich==='boolean'));
  const species=new Map();
  for(const sp of s.species) {
    check(nat(sp.id)&&sp.id>0&&sp.id<=s.lastSpecies&&!species.has(sp.id)&&typeof sp.name==='string');
    check(nat(sp.origin)&&nat(sp.peak)&&nat(sp.parent)&&sp.parent<sp.id);
    genome(sp.genome);
    check(build(sp.genome).role===sp.role);
    species.set(sp.id,sp);
  }
  if(s.archive!==undefined){
    check(s.version>=3&&Array.isArray(s.archive)&&s.archive.length<=ARCHIVE_LIMIT);
    const seen=new Set(species.keys());
    for(const [id,parent,origin,peak,role,name,genes] of s.archive){
      check(nat(id)&&id>0&&id<=s.lastSpecies&&!seen.has(id)&&nat(parent)&&parent<id);
      check(nat(origin)&&nat(peak)&&typeof name==='string'&&Array.isArray(genes)&&genes.length>=3&&connected(genes));
      check(genes.every(c=>Array.isArray(c)&&c.length===3)&&genes[0][0]===0&&genes[0][1]===0);
      check(build({genes,drive:1}).role===role);
      seen.add(id);
    }
  }
  // Birth order is also the collision order.
  let previousId=0;
  for(const b of s.bugs) {
    check(coords(b)&&species.has(b.sp)&&b.id>previousId&&b.id<=s.lastId);
    check([b.age,b.gen,b.parent,b.id,b.kids,b.kills,b.cool,b.flash].every(nat));
    check([b.angle,b.target,b.energy].every(Number.isFinite));
    if(s.version>=3)check(Number.isFinite(b.vx)&&Number.isFinite(b.vy));
    if(s.version>=2){
      const m=b.mind;
      check(m&&nat(m.last)&&m.last<=s.tick&&typeof m.touch==='boolean');
      check(Array.isArray(m.signals)&&m.signals.length===WIDTH&&m.signals[BIAS]===1&&
        m.signals.every(v=>range(v,-1.00000001,1.00000001)));
      check(Array.isArray(m.output)&&m.output.length===ACTIONS.length&&m.output.every(v=>range(v,-1,1)));
    }else check(b.mind===undefined);
    genome(b.genome);
    check(build(b.genome).role===species.get(b.sp).role);
    previousId=b.id;
  }
}

class World {
  constructor(seed='Лагуна',options={},initial) {
    const {scale=1,neural=true,ocean=false,balanced=ocean,...settings}=options;
    this.ocean=ocean;this.balanced=ocean&&balanced;
    if(ocean&&!neural)throw Error('Для океана нужна нейросеть');
    this.neural=neural;
    this.scratch=new Float64Array(HIDDEN);
    Object.assign(this,grid(scale));
    const {N,NX}=this;
    initial??=168*scale*scale;
    if(!Number.isInteger(initial)||initial<0||initial>this.limit)throw Error('Некорректная численность');
    this.first=new Int32Array(N);
    this.home=new Int32Array(this.limit);
    this.next=new Int32Array(this.limit);
    this.seed=String(seed);
    this.rng=new Random(this.seed);
    this.settings={...DEFAULTS,...settings};
    this.tick=0; this.lastId=0; this.lastSpecies=0;
    this.phase=this.seed==='Лагуна'?0:this.rng.next()*TAU;
    this.bugs=[]; this.species=new Map(); this.history=[]; this.timeline=[]; this.interval=10;
    this.stats={born:0,deaths:0,kills:0,mutations:0};
    if(neural)this.stats.brainMutations=0;
    this.patches=Array.from({length:N},(_,i)=>{
      const x=(i%NX+.5)*TILE, y=(Math.floor(i/NX)+.5)*TILE;
      return {light:light(x,y,this.phase,scale),stock:1,items:[]};
    });
    if(ocean){
      this.settings.dayCycle??=true;this.settings.currents??=true;
      this.zones=[];this.archive=[];this.transfers=[];this.rays=rayBuffer();
      geography(this);
    }
    this.init(initial);
    if(neural&&!ocean)this.baseline=reactions(this.bugs);
  }
  get epoch() {return Math.floor(this.tick/EPOCH);}
  newSpecies(genome,role,parent=0) {
    const id=++this.lastSpecies;
    const sp={id,role,genome,parent,origin:this.epoch,peak:0,name:speciesName(id)};
    this.species.set(id,sp);
    return id;
  }
  spawn(genome,body,sp,x,y,angle,energy,gen=1,parent=0) {
    const b={id:++this.lastId,genome,body,sp,x,y,angle,target:angle,energy,gen,parent,
      age:0,kids:0,kills:0,cool:0,flash:0,xy:new Float64Array(body.n*2)};
    if(this.neural)b.mind=newMind();
    if(this.ocean)b.vx=b.vy=0;
    located(b);
    if(this.ocean&&!place(this,b,!!parent)){this.lastId--;return null;}
    this.bugs.push(b);
    return b;
  }
  pellet(p,i,rich=false) {
    const {NX}=this;
    const x=(i%NX+this.rng.next())*TILE,y=(Math.floor(i/NX)+this.rng.next())*TILE;
    if(!this.ocean||!solid(this,x,y,4))p.items.push({x,y,rich});
  }
  init(count) {
    const {W,H,N}=this;
    const rng=this.rng;
    for(let i=0;i<N;i++) {
      const p=this.patches[i];
      for(let n=rng.int(4);n>0;n--) this.pellet(p,i);
    }
    const ancestors=[],brainRng=new Random(this.seed+' / brain');
    for(let i=0;i<24*this.scale;i++) {
      const role=i%8<4?PHOTO:i%8<7?FORAGER:HUNTER;
      const base=founder(role,rng);
      const g=this.neural?{genes:base.genes,drive:base.drive,brain:randomBrain(brainRng,this.balanced)}:base;
      if(this.ocean){g.optical=true;develop(g,brainRng,false,this.balanced);}
      const body=build(g,this.balanced);
      ancestors.push({g,body,sp:this.newSpecies(g,body.role)});
    }
    // At high densities the all-pairs startup search dominates generation.
    // Only the occupied tiles within reach of a founder can reject a pose.
    this.first.fill(-1);
    const largest=Math.max(...ancestors.map(o=>o.body.radius));
    const overlaps=(x,y,radius)=>{
      const reach=radius+largest;
      const near=this.around[index(x,y,this.NX)],n=reach<=TILE?9:25;
      const collides=b=>delta(x-b.x,W)**2+delta(y-b.y,H)**2<(radius+b.body.radius)**2;
      if(reach>2*TILE)return this.bugs.some(collides);
      for(let j=0;j<n;j++)
        for(let k=this.first[near[j]];k>=0;k=this.next[k])if(collides(this.bugs[k]))return true;
      return false;
    };
    for(let i=0;i<count;i++) {
      const {g,body,sp}=ancestors[i%ancestors.length];
      let x,y;
      for(let j=0;j<30;j++) {
        x=rng.next()*W; y=rng.next()*H;
        if(!this.ocean&&body.role===PHOTO && light(x,y,this.phase,this.scale)<.42) continue;
        if(!overlaps(x,y,body.radius))break;
      }
      const b=this.spawn(g,body,sp,x,y,rng.next()*TAU,body.birth*(.45+rng.next()*.83));
      if(!b)throw Error('Не удалось разместить особь');
      const tile=index(b.x,b.y,this.NX);
      this.next[i]=this.first[tile];this.first[tile]=i;
      b.age=rng.int(400);
    }
    this.record();
  }
  steer(b,tile) {
    const {W,H,NX,around}=this;
    const {role,sight}=b.body, rng=this.rng;
    let closest=sight*sight, danger=closest, goal=null, threat=null;
    const near=around[tile];
    for(let k=0;k<near.length;k++) {
      for(let j=this.first[near[k]];j>=0;j=this.next[j]) {
        const o=this.bugs[j];
        if(o===b || (role===HUNTER)===(o.body.role===HUNTER)) continue;
        const x=delta(o.x-b.x,W), y=delta(o.y-b.y,H), d=x*x+y*y;
        if(role===HUNTER) {
          if(d<closest && o.age>40) { closest=d; goal=o; }
        } else if(d<danger) { danger=d; threat=o; }
      }
      if(role===FORAGER) for(const o of this.patches[near[k]].items) {
        const x=delta(o.x-b.x,W), y=delta(o.y-b.y,H), d=x*x+y*y;
        if(d<closest) { closest=d; goal=o; }
      }
    }
    if(threat && danger<sight*sight*b.genome.fear)
      b.target=Math.atan2(delta(b.y-threat.y,H),delta(b.x-threat.x,W))+.23*rng.signed();
    else if(goal)
      b.target=Math.atan2(delta(goal.y-b.y,H),delta(goal.x-b.x,W));
    else if(role===PHOTO && rng.next()<b.genome.affinity) {
      let best=-1;
      for(let j=0;j<5;j++) {
        const angle=b.angle+rng.signed()*1.75;
        const x=wrap(b.x+Math.cos(angle)*81,W),y=wrap(b.y+Math.sin(angle)*81,H);
        const p=this.patches[index(x,y,NX)], score=p.light*(.38+p.stock)+rng.next()*.2;
        if(score>best) {best=score; b.target=angle;}
      }
    } else b.target=b.angle+rng.signed()*b.genome.wander*1.6;
  }
  eat(b,p) {
    const {W,H}=this;
    for(let j=p.items.length-1;j>=0;j--) {
      const item=p.items[j], dx=delta(item.x-b.x,W),dy=delta(item.y-b.y,H);
      if(dx*dx+dy*dy>(b.body.radius+5)**2) continue;
      for(let i=0;i<b.body.n;i++) if(b.body.cells[i].t===MOUTH &&
        (dx-b.xy[2*i])**2+(dy-b.xy[2*i+1])**2 < (R+6)**2) {
        p.items.splice(j,1);
        b.energy+=item.rich?105:68;
        b.flash=4;
        this.onEat?.(b,i,dx-b.xy[2*i],dy-b.xy[2*i+1]);
        break;
      }
    }
  }
  divide(b) {
    const {W,H}=this;
    const rng=this.rng;
    let g=b.genome,body=b.body,sp=b.sp;
    if(rng.next()*100<this.settings.mutation) {
      g=mutate(g,b.body.role,rng,this.balanced); body=build(g,this.balanced);
    }
    const a=rng.next()*TAU, d=b.body.radius+body.radius+3;
    const child=this.spawn(g,body,sp,wrap(b.x+Math.cos(a)*d,W),wrap(b.y+Math.sin(a)*d,H),
      a,b.body.birth*.69,b.gen+1,b.id);
    if(!child)return;
    if(g!==b.genome){
      if(this.neural&&g.brain!==b.genome.brain)this.stats.brainMutations++;
      if(body.role!==b.body.role || diverged(g,this.species.get(sp).genome))
        child.sp=this.newSpecies(g,body.role,b.sp);
      this.stats.mutations++;
    }
    b.energy-=b.body.birth;
    b.kids++;
    this.stats.born++;
  }
  indexBodies(){
    const {bugs,home,next,first,NX}=this;
    this.maxRadius=0;
    first.fill(-1);
    // Reverse insertion preserves the original visit order.
    for(let j=bugs.length-1;j>=0;j--){
      const b=bugs[j],i=index(b.x,b.y,NX);
      home[j]=i;next[j]=first[i];first[i]=j;
      if(b.body.radius>this.maxRadius)this.maxRadius=b.body.radius;
    }
  }
  see(b){
    if(!this.ocean||!b)return [];
    this.indexBodies();
    const capture=[];
    perceive(this,b,b.mind.signals.slice(),capture);
    return capture;
  }
  step() {
    const {W,H,NX,N,around,near,first,next,bugs,patches,home}=this;
    const rng=this.rng, t=++this.tick, cfg=this.settings;
    const season=cfg.seasons ? Math.sin(t*.00078) : 0;
    const day=this.ocean&&cfg.dayCycle?daylight(t):1;
    if(this.ocean&&cfg.currents&&t%6===0)drift(this);
    for(let i=0;i<N;i++) {
      const p=this.patches[i];
      if(this.ocean)p.light=p.base*day;
      p.stock=Math.min(1,p.stock+.010);
      if(p.items.length<4 && rng.next()<.0046*(this.ocean?p.food:1.12-p.light)*cfg.food/100*(1-.28*season))
        this.pellet(p,i);
    }
    this.indexBodies();
    // In the ocean all eyes read the same instant, before anyone moves.
    if(this.ocean)for(const b of bugs){
      b.xy.oldX=b.x;b.xy.oldY=b.y;b.xy.oldAngle=b.angle;
      if(!b.mind.last||(t+b.id)%DECISION===0)oceanDecision(this,b,index(b.x,b.y,NX));
    }
    for(const b of this.bugs) {
      const {body}=b;
      b.age++; if(b.cool>0) b.cool--; if(b.flash>0) b.flash--;
      const i=index(b.x,b.y,NX),p=patches[i];
      let speed=body.speed,cost=body.cost;
      if(this.neural){
        if(!this.ocean&&(!b.mind.last||(t+b.id)%DECISION===0))decide(this,b,i);
        const out=b.mind.output;
        const omega=body.turn*out[0];
        b.angle+=omega;
        speed*=throttle(out);
        if(this.balanced)cost=energyCost(body,speed,omega);
        else cost-=.022*(body.speed*body.speed-speed*speed)*Math.sqrt(body.n);
      }else{
        if((t+b.id)%6===0) this.steer(b,i);
        const turn=b.target-b.angle;
        if(Math.abs(turn)>body.turn+1e-12&&Math.abs(turn)<Math.PI-1e-12)
          b.angle+=turn<0?-body.turn:body.turn;
        else if(turn!==0)b.angle+=clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-body.turn,body.turn);
      }
      const v=speed*(!this.ocean&&body.role===HUNTER?1.14-.54*p.light*p.light:1);
      // Rotated offsets stay valid while a rigid body goes straight.
      if(b.xy.angle!==b.angle)located(b);
      const {co,si}=b.xy;
      if(this.ocean){
        b.x=wrap(b.x+co*v+(cfg.currents?p.dx:0),W);
        b.y=wrap(b.y+si*v+(cfg.currents?p.dy:0),H);
        shore(this,b);
        b.xy.safeX=b.x;b.xy.safeY=b.y;
      }else{
        b.x=wrap(b.x+co*v,W); b.y=wrap(b.y+si*v,H);
      }

      if(body.exposed) {
        const leaf=this.ocean?body.leaf:(body.role===PHOTO?.50:.065)*body.exposed;
        const amount=leaf*p.light*(.11+.89*p.stock)*cfg.sun/100*(1+.33*season);
        b.energy+=amount;
        p.stock=Math.max(0,p.stock-amount*(this.balanced?0.011:.016));
      }
      if(body.role===FORAGER) {
        this.eat(b,p);
        const r=body.radius+6;
        if(r>TILE/2 || b.x%TILE<r || b.x%TILE>TILE-r || b.y%TILE<r || b.y%TILE>TILE-r){
          const x=delta(b.x-(i%NX+.5)*TILE,W),y=delta(b.y-(Math.floor(i/NX)+.5)*TILE,H);
          const edge=TILE/2-body.mouthReach;
          // Keep the original NW, N, NE, W, E, SW, S, SE visit order.
          const tiles=around[i];
          if(y<=-edge){
            if(x<=-edge)this.eat(b,patches[tiles[1]]);
            this.eat(b,patches[tiles[2]]);
            if(x>=edge)this.eat(b,patches[tiles[3]]);
          }
          if(x<=-edge)this.eat(b,patches[tiles[4]]);
          if(x>=edge)this.eat(b,patches[tiles[5]]);
          if(y>=edge){
            if(x<=-edge)this.eat(b,patches[tiles[6]]);
            this.eat(b,patches[tiles[7]]);
            if(x>=edge)this.eat(b,patches[tiles[8]]);
          }
        }
      }
      b.energy-=cost;
    }
    // Each animal is now the head of its original tile. Pop it before
    // testing contacts so each pair is visited once, in birth order.
    for(let a=0;a<bugs.length;a++) {
      const b=bugs[a];
      first[home[a]]=next[a];
      const start=9*index(b.x,b.y,NX);
      for(let j=start;j<start+9;j++)for(let k=first[near[j]];k>=0;k=next[k])
        contact(this,b,bugs[k]);
    }
    const alive=[];
    for(const b of this.bugs) {
      if(this.ocean){
        if(b.x!==b.xy.safeX||b.y!==b.xy.safeY)shore(this,b);
        b.vx=delta(b.x-b.xy.oldX,W);b.vy=delta(b.y-b.xy.oldY,H);
      }
      if(b.energy<=0 || b.age> b.body.life) {
        this.stats.deaths++;
        const p=this.patches[index(b.x,b.y,NX)];
        if(p.items.length<5 && rng.next()<.55&&(!this.ocean||!solid(this,b.x,b.y,4))) p.items.push({x:b.x,y:b.y,rich:true});
      } else alive.push(b);
    }
    this.bugs=alive;
    const n=alive.length;
    for(let i=0;i<n;i++) {
      const b=alive[i];
      if(b.energy>=1.48*b.body.birth && b.age>130 && alive.length<this.limit &&
        (!this.neural||b.mind.output[4]>0)) this.divide(b);
      b.energy=Math.min(1.7*b.body.birth,b.energy);
    }
    if(t%EPOCH===0) this.record();
  }
  run(steps) {for(let i=0;i<steps && this.bugs.length;i++) this.step(); return this;}
  census() {
    const counts=[0,0,0], groups=new Map();
    let maxGen=0,cells=0;
    for(const b of this.bugs) {
      counts[b.body.role]++; cells+=b.body.n;
      maxGen=Math.max(maxGen,b.gen);
      if(!groups.has(b.sp)) groups.set(b.sp,{...this.species.get(b.sp),count:0,sample:b});
      const group=groups.get(b.sp);
      group.count++;
      if(b.gen>group.sample.gen) group.sample=b;
    }
    const ranked=[...groups.values()].sort((a,b)=>b.count-a.count || a.id-b.id);
    return {counts,maxGen,ranked,avg:cells/(this.bugs.length||1)};
  }
  record() {
    const {counts,ranked,maxGen,avg}=this.census();
    if(this.ocean){
      this.zones.push({epoch:this.epoch,pop:regions(this).map(r=>r.pop)});
      if(this.zones.length>121)this.zones.shift();
    }
    this.history.push({epoch:this.epoch,counts,maxGen,avg,species:ranked.length});
    if(this.history.length>1201) this.history.shift();
    // Bound the memory used by old samples without losing the start of the experiment.
    if(this.epoch%this.interval===0) this.timeline.push(this.history.at(-1));
    if(this.timeline.length>1201) {
      this.timeline=this.timeline.filter((_,i)=>!(i%2));
      this.interval*=2;
    }
    for(const g of ranked) {
      const sp=this.species.get(g.id);
      sp.peak=Math.max(g.count,sp.peak);
    }
    if(this.epoch%100===0 && this.species.size>500) {
      const keep=new Set();
      for(const g of ranked) {
        let s=g;
        while(s && !keep.has(s.id)) {keep.add(s.id); s=this.species.get(s.parent);}
      }
      for(const [id,s] of this.species){
        if(keep.has(id)||this.epoch-s.origin<=100)continue;
        // A portrait and a parent link are enough for extinct side branches.
        // Active lineages keep their full genomes, regardless of this cap.
        if(this.ocean)this.archive.push([id,s.parent,s.origin,s.peak,s.role,s.name,
          s.genome.genes.map(([q,r,t])=>[q,r,t])]);
        this.species.delete(id);
      }
      if(this.ocean&&this.archive.length>ARCHIVE_LIMIT)this.archive.splice(0,this.archive.length-ARCHIVE_LIMIT);
    }
  }
  snapshot() {
    return {version:this.balanced?4:this.ocean?3:this.neural?2:1,...(this.ocean?{zones:this.zones}:this.neural&&this.baseline?{baseline:this.baseline}:{}),
      ...(this.scale===1?{}:{scale:this.scale}),seed:this.seed,settings:this.settings,tick:this.tick,phase:this.phase,
      rng:this.rng.state,lastId:this.lastId,lastSpecies:this.lastSpecies,stats:this.stats,
      history:this.history,timeline:this.timeline,interval:this.interval,species:[...this.species.values()],
      ...(this.archive?.length?{archive:this.archive}:{}),
      patches:this.patches.map(({stock,items})=>({stock,items})),
      bugs:this.bugs.map(({body,xy,prevX,prevY,prevA,...state})=>state)};
  }
  expand(scale) {
    if(!SCALES.includes(scale)||scale<=this.scale)throw Error('Выберите большую площадь мира');
    // Keep every resident and the old resource tiles at their exact coordinates.
    // Generate only the surrounding habitat, without advancing this world's RNG.
    const larger=new World(this.seed,{...this.settings,neural:this.neural,ocean:this.ocean,balanced:this.balanced,scale},0);
    const state=structuredClone(this.snapshot());
    const patches=larger.snapshot().patches;
    for(let i=0;i<state.patches.length;i++){
      patches[Math.floor(i/this.NX)*larger.NX+i%this.NX]=state.patches[i];
    }
    const next=World.restore({...state,scale,patches});
    if(this.ocean){
      for(const b of next.bugs)if(!place(next,b,true))throw Error('Не удалось расширить мир');
      for(const p of next.patches)p.items=p.items.filter(o=>!solid(next,o.x,o.y,4));
      next.zones=[{epoch:next.epoch,pop:regions(next).map(r=>r.pop)}];
    }
    return next;
  }
  static restore(s) {
    validate(s);
    const w=new World(s.seed,{...s.settings,neural:s.version>=2,ocean:s.version>=3,balanced:s.version===4,scale:s.scale??1},0);
    if(w.neural)w.baseline=s.baseline;
    for(const k of ['tick','phase','lastId','lastSpecies','stats','history']) w[k]=s[k];
    if(w.ocean){
      w.zones=s.zones;
      w.archive=s.archive||[];
      for(const p of w.patches)p.light=p.base*(w.settings.dayCycle?daylight(s.tick):1);
    }
    w.timeline=s.timeline||s.history.filter(h=>h.epoch%10===0);
    w.interval=s.interval||10;
    w.rng.state=s.rng;
    w.species=new Map(s.species.map(sp=>[sp.id,sp]));
    w.patches.forEach((p,i)=>{ p.stock=s.patches[i].stock; p.items=s.patches[i].items; });
    const bodies=new Map();
    w.bugs=s.bugs.map(b=>{
      const key=b.sp+':'+JSON.stringify(b.genome);
      if(!bodies.has(key)) bodies.set(key,build(b.genome,w.balanced));
      const body=bodies.get(key);
      const bug={...b,body,xy:new Float64Array(2*body.n)};
      located(bug);
      return bug;
    });
    return w;
  }
}
// A species can die out while its descendants thrive. Keep these ancestors
// in the live forest. Parent IDs always precede their children, so even very
// deep lineages can be counted without recursion or repeated ancestry walks.
function lineages(world){
  const living=new Map(world.census().ranked.map(o=>[o.id,o]));
  const nodes=new Map();
  for(const [id,parent,origin,peak,role,name,genes] of world.archive||[]){
    const species={id,parent,origin,peak,role,name,genome:{genes,drive:1}};
    nodes.set(id,{species,count:0,total:0,living:0,children:[],parent:null});
  }
  for(const s of world.species.values()){
    const current=living.get(s.id),count=current?.count||0;
    nodes.set(s.id,{species:s,count,sample:current?.sample,total:count,
      living:+!!current,children:[],parent:null});
  }
  const roots=[];
  for(const v of [...nodes.values()].sort((a,b)=>b.species.id-a.species.id)){
    const p=nodes.get(v.species.parent);
    if(!p){roots.push(v);continue;}
    p.children.push(v);v.parent=p;
    p.total+=v.total;p.living+=v.living;
  }
  const order=(a,b)=>b.total-a.total||b.species.peak-a.species.peak||a.species.id-b.species.id;
  for(const v of nodes.values())v.children.sort(order);
  return {nodes,roots:roots.sort(order),living:living.size};
}
const api={World,Random,DEFAULTS,SCALES,W,H,R,NX,NY,TILE,EPOCH,TAU,MAX_CELLS,TYPES,ROLES,lineages,
  PHOTO,FORAGER,HUNTER,CORE,LEAF,MOUTH,FANG,FIN,EYE,SHELL,clamp,wrap,delta,light,index,
  connected,adjacent,build,founder,mutate,located,BRAIN,throttle,energyBudget,probe,reactions,
  DAY,BIOMES,RETINA_LABELS,OPTIC_COLORS,FOOD,STONE,daylight,regions,indexRocks,clearBody,solid};
if(typeof module!=='undefined') module.exports=api;
else {
  api.workerSource=()=>`(${lifeEngine.toString()})(self);`;
  root.Life=api;
}
})(globalThis);
