// The same fixed-step simulation runs in the browser and in Node.
(function lifeEngine(root) {
'use strict';
const W = 2304, H = 1536, R = 8.5, TILE = 96, NX = W/TILE, NY = H/TILE;
const EPOCH = 48, TAU = Math.PI*2, MAX_CELLS = 24;
const ARCHIVE_LIMIT=20000;
const ATTACK_WINDOW=12,GRAZE_DELAY=40;
const SCALES = [1,2,4,8], OCEAN_SCALES = [...SCALES,16];
// Leave room for dispersal on large maps without multiplying the startup cost by area.
const founders=scale=>168*Math.min(scale*scale,Math.max(4,scale));
const PHOTO=0, FORAGER=1, HUNTER=2;
const CORE=0, LEAF=1, MOUTH=2, FANG=3, FIN=4, EYE=5, SHELL=6;
const TYPES = ['Ядро','Хлоропласт','Рот','Клык','Жгутик','Глаз','Панцирь'];
const ROLES = ['Фототрофы','Собиратели','Хищники'];
const DIR = [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];
const DEFAULTS = { mutation: 32, sun: 100, food: 100, prey: 100, seasons: true };
const RESOURCE_DEFAULTS={food:18,seasons:false,dayCycle:false,currents:false};
const clamp = (v,a,b) => Math.max(a,Math.min(v,b));
const wrap = (v,n) => v<0 ? v+n : v>=n ? v-n : v;
const delta = (d,n) => d>n/2 ? d-n : d < -n/2 ? d+n : d;
const index = (x,y,nx=NX) => Math.floor(x/TILE)+nx*Math.floor(y/TILE);
const grids=new Map();
function grid(scale) {
  if(!OCEAN_SCALES.includes(scale))throw Error('Неизвестный размер мира');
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
    let i=rng.int(weights.length);
    for(let n=0;n<16&&(mode<.25?weights[i]!==0:weights[i]===0);n++)i=rng.int(weights.length);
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
const LOCAL=['Пища впереди','Пища справа','Поперечное течение','Сторона касания','Повреждения'];
const EXTRA=LOCAL.length*(HIDDEN+ACTIONS.length);
function environmentGenes(g,rng){
  g.gut=rng?(.18+.64*rng.next()):.5;
  g.senses=Array.from({length:EXTRA},()=>rng&&rng.next()<.23?rng.int(19)-9:0);
  g.senses[HIDDEN*LOCAL.length+1]+=10;
  g.senses[(HIDDEN+3)*LOCAL.length+4]-=4;
  return g;
}
function infer(weights,mind,scratch,extra){
  const {signals,output}=mind;
  let k=0,m=0;
  // Read the previous hidden vector before replacing any of its entries.
  for(let i=0;i<HIDDEN;i++){
    let sum=0;
    for(let j=0;j<WIDTH;j++)sum+=weights[k++]*signals[j];
    if(extra)for(const x of mind.local)sum+=extra[m++]*x;
    scratch[i]=Math.tanh(sum/UNIT);
  }
  for(let i=0;i<HIDDEN;i++)signals[MEMORY+i]=scratch[i];
  for(let i=0;i<ACTIONS.length;i++){
    let sum=0;
    for(let j=0;j<WIDTH;j++)sum+=weights[k++]*signals[j];
    if(extra)for(const x of mind.local)sum+=extra[m++]*x;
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
  // Terrain only samples centres within sqrt(5*220000). The warped sample
  // cannot reach beyond the neighbouring base maps. Preserve summation order.
  const local=Array.from({length:w.scale*w.scale},(_,j)=>w.scale<=3?centres:
    centres.filter(c=>Math.abs(delta(Math.floor(c.x/W)-j%w.scale,w.scale))<=1&&
      Math.abs(delta(Math.floor(c.y/H)-Math.floor(j/w.scale),w.scale))<=1));
  for(const [i,p] of w.patches.entries()){
    const x=(i%w.NX+.5)*TILE,y=(Math.floor(i/w.NX)+.5)*TILE;
    const a=TAU*x/W,b=TAU*y/H;
    const u=x+97*Math.sin(2*b+a+phase)+37*Math.cos(5*b-3*a);
    const v=y+116*Math.cos(3*a-b+phase)+42*Math.sin(6*a+4*b);
    let sum=0,best=0,light=0,food=0,flow=0,clarity=0;
    for(const c of local[Math.floor(y/H)*w.scale+Math.floor(x/W)]){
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
    if(w.ecology){
      p.base=clamp(p.base*[1.18,.45,.87,.7,1,.62][p.zone],.015,1);
      p.food*=[.48,1.3,.86,1.55,.6,.16][p.zone];
      p.scent=0;
      if(p.zone===4){p.dx*=1.8;p.dy*=1.8;}
    }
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
        if(j===breakAt){
          if(w.ecology&&reef){
            const x=(j-(n-1)*.5)*78,y=offset+Math.sin(j*.83+k*.6)*48;
            w.gates.push({x:wrap(c.x+co*x-si*y,w.W),y:wrap(c.y+si*x+co*y,w.H),r:48});
          }
          continue;
        }
        const x=(j-(n-1)*.5)*78,y=offset+Math.sin(j*.83+k*.6)*48;
        rocks.push({x:wrap(c.x+co*x-si*y,w.W),y:wrap(c.y+si*x+co*y,w.H),r:39+rng.next()*28});
      }
    }
    for(let j=0;j<3;j++)rocks.push({x:wrap(c.x+rng.signed()*349,w.W),y:wrap(c.y+rng.signed()*350,w.H),r:20+rng.next()*30});
  }
  w.centres=centres;
  if(w.ecology)w.reef=rocks;
  indexRocks(w,rocks);
}
function tides(w){
  // Only close a free channel. Rebuild the same rock index used by vision,
  // collision detection and rendering, including across world seams.
  const next=[];
  for(const [k,g] of w.gates.entries()){
    if((Math.floor(w.epoch/240)+k)%3!==1)continue;
    if(!w.closed.includes(k)){
      const near=(b,r)=>delta(g.x-b.x,w.W)**2+delta(g.y-b.y,w.H)**2<(g.r+r)**2;
      if(w.bugs.some(b=>near(b,b.body.radius)))continue;
      if(w.around[tileAt(w,g.x,g.y)].some(i=>w.patches[i].items.some(o=>near(o,4))))continue;
    }
    next.push(k);
  }
  if(next.join()!==w.closed.join()){
    w.closed=next;
    indexRocks(w,w.reef.concat(next.map(i=>w.gates[i])));
    remember(w,{kind:'tide',count:next.length});
  }
}
// v6. The calendar drives the sea, but oxygen and minerals have a history.
// Keep forcing separate from transport so restoring a save never advances it.
const WEATHER_STEP=12, QUARTER=48, YEAR=4*QUARTER;
const SEASONS=[
  ['Подъём вод','Питательные вещества поднимаются из глубин. Течения несут их вдоль фронта.'],
  ['Цветение','На освещённых участках быстро растёт планктон. В густых скоплениях видимость падает.'],
  ['Застой','Вода беднеет кислородом и мутнеет. Корм остаётся в отдельных прозрачных участках.'],
  ['Шторм','Сильные потоки меняют направление и насыщают воду кислородом. За рифами спокойнее.']
];
function calendar(w){
  const age=(w.tick-w.climateStart)/EPOCH;
  const cycle=w.settings.seasons?age%YEAR:0;
  return {year:Math.floor(age/YEAR)+1,phase:w.settings.seasons?Math.floor(cycle/QUARTER):-1,
    remaining:Math.ceil(QUARTER-cycle%QUARTER),progress:cycle/YEAR};
}
function basin(w){
  const {NX,NY,patches,phase}=w;
  w.mixing=new Float64Array(2*w.N);
  for(let i=0;i<w.N;i++){
    const p=patches[i],x=TAU*(i%NX+.5)/NX,y=TAU*(Math.floor(i/NX)+.5)/NY;
    // Integer wave numbers wrap exactly around the torus.
    p.longitude=x*w.scale+.71*Math.sin(2*y+phase)+.38*Math.cos(3*x-y);
    p.latitude=y*w.scale+.63*Math.cos(2*x-phase)+.44*Math.sin(2*y+x);
    p.sun=p.base;p.supply=p.food;p.transparency=p.clarity;
    p.east=p.dx;p.south=p.dy;
    p.oxygen=.79;p.bloom=0;
  }
}
function weather(w){
  const {patches,settings:cfg}=w;
  if(w.steady){
    // Fixed geography. Only harvesting, local replenishment and recycling
    // change the available resources. No calendar or population feedback.
    w.famine=0;
    // Concentrate plankton in productive patches while preserving the map-wide
    // expected number of spawn attempts before depletion, obstacles and crowding.
    let sum=0,clustered=0;
    if(w.metabolism&&!w.roaming)for(const p of patches){
      const light=Math.sqrt(p.sun);
      sum+=p.supply*light;
      clustered+=p.supply**5*light;
    }
    const norm=clustered?sum/clustered:0;
    for(const p of patches){
      p.base=p.sun;p.light=p.base*(cfg.dayCycle?daylight(w.tick):1);
      p.food=w.metabolism&&!w.roaming?p.supply**5*norm:p.supply;
      p.recharge=(.35+.55*p.supply)*cfg.food/100;
      p.clarity=p.transparency;p.cover=0;
      p.dx=cfg.currents?p.east:0;p.dy=cfg.currents?p.south:0;
      p.flow=Math.min(1,Math.hypot(p.dx,p.dy)/2.3);
      p.oxygen=1;p.bloom=0;
    }
    return;
  }
  const t=w.tick-w.climateStart;
  const year=cfg.seasons?Math.floor(t/WEATHER_STEP)*WEATHER_STEP/(YEAR*EPOCH):0;
  const angle=TAU*year,shift=TAU*year/5.37+w.phase;
  const pulse=phase=>cfg.seasons?Math.max(0,Math.cos(angle-(phase+.5)*TAU/4))**2:0;
  const rise=pulse(0),green=pulse(1),slack=pulse(2),storm=pulse(3);
  // Silt blocks light after the bloom. Moving pockets of clear water are
  // the only refuges. Neither the duration nor the intensity uses population.
  // Silt load varies over a longer cycle. A severe lean season is followed
  // by milder ones. Keep the clear channels open even in the worst year.
  const silt=.78+.22*Math.cos(TAU*Math.floor(year)/4.3);
  const turbidity=w.competition?(slack-.60)/.30:(slack-.38)/.36;
  w.famine=clamp(turbidity,0,1)*silt;
  const refugeThreshold=w.competition?.56:.68;
  const day=cfg.dayCycle?daylight(w.tick):1;
  const swing=cfg.seasons?1.52*Math.sin(angle-.6)+.76*Math.sin(shift):0;
  const co=Math.cos(swing),si=Math.sin(swing);
  for(const p of patches){
    const a=p.longitude,b=p.latitude;
    const crest=Math.sin(a+angle+shift+.9*Math.cos(b-angle));
    const bank=Math.cos(b*2-angle*2+shift+.7*Math.sin(a+shift));
    const band=clamp(.42+.51*crest+.33*bank,0,1);
    const lee=p.zone===3?.6:clamp(1-p.clearance/105,0,1)*.86;
    // Minerals arrive ahead of the productive strip. The next storm can
    // cross the previous bloom instead of following a fixed path each year.
    const spring=clamp(.45+.42*bank+.38*Math.cos(a+angle+shift),0,1);
    const front=clamp(.48+.48*Math.sin(b+3*angle+shift)+.28*crest,0,1);
    const wind=(.1+.36*front+storm*front*1.35)*(1-.84*lee)*(1-.83*slack);
    const power=(.6+.52*front+.46*storm)*(1-.77*slack)*(1-.65*lee);
    const dir=a-b+shift-angle*2;
    p.dx=cfg.currents?clamp((co*p.east-si*p.south)*power+wind*Math.cos(dir),-2.8,2.8):0;
    p.dy=cfg.currents?clamp((si*p.east+co*p.south)*power+wind*Math.sin(dir),-2.8,2.8):0;
    p.flow=Math.min(1,Math.hypot(p.dx,p.dy)/2.3);
    const refuge=clamp((.6*spring+.4*front-refugeThreshold)*6,0,1);
    const clear=1-w.famine*(.96-.90*refuge);
    p.bloom=clamp(band*(.9+.43*green-.37*slack-.29*storm),0,1)*clear;
    p.recharge=(.28+spring*(1.64+1.4*rise)+.55*p.flow)*(1-.56*slack)*clear;
    p.base=clamp(p.sun*(.54+.81*band+.28*green-.39*storm*front),.008,1)*clear;
    p.light=p.base*day;
    p.food=.90*p.supply*(.1+2.55*p.bloom*p.bloom+.42*rise*spring)*clear;
    p.clarity=p.transparency*(1-.38*p.bloom-.26*storm*front)*(.6+.4*clear);
    p.aeration=clamp(.68+.24*p.flow+.08*spring-.56*slack*(1-p.flow)-.16*(p.zone===1)+.23*storm,.08,1);
    p.cover=lee;
  }
}
function mixWater(w){
  const {patches,around,mixing}=w;
  for(let i=0;i<patches.length;i++){
    const p=patches[i],n=around[i];
    const x=patches[n[p.dx>0?4:5]],y=patches[n[p.dy>0?2:7]];
    const u=.096*Math.abs(p.dx),v=.096*Math.abs(p.dy);
    // Read all upstream cells before writing any downstream values.
    const transfer=u*(x.oxygen-p.oxygen)+v*(y.oxygen-p.oxygen);
    mixing[2*i]=clamp(p.oxygen+transfer+(.063+.18*p.flow)*(p.aeration-p.oxygen),0,1);
    mixing[2*i+1]=clamp(p.stock+u*(x.stock-p.stock)+v*(y.stock-p.stock),0,1);
  }
  for(let i=0;i<patches.length;i++){
    patches[i].oxygen=mixing[2*i];if(!w.cycle)patches[i].stock=mixing[2*i+1];
  }
}
function breathe(b,p,v){
  // Sprints draw from an individual reserve. An exhausted animal still
  // pays for effort. Rest in oxygenated water restores the reserve.
  const exertion=throttle(b.mind.output)**2+.36*(v.omega/b.body.turn)**2+(b.window?.32:0);
  const rate=.021*p.oxygen*(1-.48*Math.min(1,exertion));
  const used=.0009+.0053*exertion;
  b.breath=clamp(b.breath+rate-used,0,1);
  p.oxygen=Math.max(0,p.oxygen-(.00048+.0019*exertion)*Math.sqrt(b.body.n/6));
  const debt=clamp((.36-b.breath)/.36,0,1);
  const efficiency=1-.52*debt;
  v.forward*=efficiency;v.lateral*=efficiency;v.omega*=efficiency;
  v.respiration=debt*(.026+.16*exertion)+.09*Math.max(0,.35-p.oxygen);
  v.total+=v.respiration;
}
function climatize(world){
  if(!world.ecology||world.climate)throw Error('Для переноса нужен снимок экосистемы v5');
  const s=structuredClone(world.snapshot());
  s.version=6;s.competition=true;s.metabolism=true;s.climateStart=s.tick;s.conditions=[];s.families=[];
  s.settings.reproduction='mixed';
  Object.assign(s.stats,{crosses:0,outcrosses:0,divisions:0});
  for(const p of s.patches)p.oxygen=.79;
  for(const b of s.bugs){b.breath=1;b.budget.respiration=0;b.budget.solar=0;}
  const upgraded=World.restore(s);
  recordConditions(upgraded);
  return upgraded;
}
function recordConditions(w){
  let low=0,growth=0,constant=0,eligible=0,spent=0;
  if(!w.steady)for(const p of w.patches){
    if(p.oxygen<.4)low++;
    if(p.bloom>.55)growth++;
  }
  for(const b of w.bugs){
    if(b.breath<.4)spent++;
    if(b.trace.length<16)continue;
    eligible++;
    if(b.trace.every(row=>row[8]>.95))constant++;
  }
  w.conditions.push({epoch:w.epoch,low:low/w.N,growth:growth/w.N,spent:spent/(w.bugs.length||1),constant,eligible,famine:w.famine});
  if(w.conditions.length>YEAR+1)w.conditions.shift();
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
// Search real cell footprints, including both sides of the world seam.
// The birth index is rebuilt after movement and includes earlier siblings.
function freeNursery(w,b){
  const {bugs,around,first,next,W,H}=w;
  const reach=b.body.radius+w.maxRadius,tiles=around[index(b.x,b.y,w.NX)];
  const overlaps=o=>{
    const dx=delta(o.x-b.x,W),dy=delta(o.y-b.y,H);
    if(dx*dx+dy*dy>=(o.body.radius+b.body.radius)**2)return false;
    for(let i=0;i<b.xy.length;i+=2)for(let j=0;j<o.xy.length;j+=2){
      const x=dx+o.xy[j]-b.xy[i],y=dy+o.xy[j+1]-b.xy[i+1];
      if(x*x+y*y<4*R*R)return true;
    }
    return false;
  };
  if(reach>2*TILE)return !bugs.some(overlaps);
  for(let k=0;k<(reach>TILE?25:9);k++)for(let j=first[tiles[k]];j!==-1;j=next[j])
    if(overlaps(bugs[j]))return false;
  return true;
}
function place(w,b,birth,checkSpace=false){
  const x=b.x,y=b.y;
  if(birth&&checkSpace){
    if(w.nurseryTick!==w.tick){w.indexBodies();w.nurseryTick=w.tick;}
    for(let i=0;i<8;i++){
      if(clearBody(w,b)&&freeNursery(w,b))return true;
      const a=i*2.39996,d=15+i*4;
      b.x=wrap(x+Math.cos(a)*d,w.W);b.y=wrap(y+Math.sin(a)*d,w.H);
    }
    return false;
  }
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
      if(o.alga||solid(w,x,y,4))continue;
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
function hitDisc(rays,n,x,y,r,type,own,vx,vy,contrast=1){
  const d2=x*x+y*y-r*r;
  for(let i=0;i<n;i++){
    const ray=rays[i],along=x*ray.x+y*ray.y;
    if(d2>=0&&(along<=0||along>ray.d+r))continue;
    const disc=along*along-d2;
    if(disc<0)continue;
    const t=d2<0?0:along-Math.sqrt(disc);
    if(t>=ray.d)continue;
    ray.d=t;ray.type=type;ray.own=own;ray.contrast=contrast;
    ray.approach=own?0:clamp((vx*ray.x+vy*ray.y)/6,-1,1);
  }
}
function scanEye(w,b,e,capture){
  const ox=wrap(b.x+b.xy[2*e.cell],w.W),oy=wrap(b.y+b.xy[2*e.cell+1],w.H);
  const local=w.patches[index(ox,oy,w.NX)],n=e.rays,rays=w.rays;
  const illumination=clamp(local.light*w.settings.sun/100,0,1);
  const haze=w.climate?clamp(.65+.7*local.oxygen,.65,1):1;
  const range=e.range*local.clarity*(.18+.82*(e.night+(1-e.night)*Math.sqrt(illumination)))*haze;
  let minX=0,maxX=0,minY=0,maxY=0;
  for(let j=0;j<n;j++){
    const a=e.angles[j],ray=rays[j];
    ray.x=b.xy.co*a.x-b.xy.si*a.y;ray.y=b.xy.si*a.x+b.xy.co*a.y;
    minX=Math.min(minX,ray.x);maxX=Math.max(maxX,ray.x);
    minY=Math.min(minY,ray.y);maxY=Math.max(maxY,ray.y);
    ray.d=range;ray.type=-1;ray.own=false;ray.approach=0;ray.contrast=1;
  }
  // Bound the actual ray segments, expanded by the largest indexed disc.
  // Keep the original row order, including across both seams.
  const pad=Math.max(70,w.maxRadius)+.001;
  const x0=Math.floor((ox+range*minX-pad)/TILE),x1=Math.floor((ox+range*maxX+pad)/TILE);
  const y0=Math.floor((oy+range*minY-pad)/TILE),y1=Math.floor((oy+range*maxY+pad)/TILE);
  const foodRadius=w.roaming?7:4;
  const left=rays[0],right=rays[n-1],foodReach=(range+foodRadius)**2;
  for(let ty=y0;ty<=y1;ty++)for(let tx=x0;tx<=x1;tx++){
    const id=wrap(ty,w.NY)*w.NX+wrap(tx,w.NX),p=w.patches[id];
    if(w.first[id]<0&&!p.items.length&&!p.outcrops.length)continue;
    if(p.outcrops.length)for(const rock of p.outcrops){
      const x=delta(rock.x-ox,w.W),y=delta(rock.y-oy,w.H);
      if(x*x+y*y<(range+rock.r)**2)hitDisc(rays,n,x,y,rock.r,STONE,false,b.vx,b.vy);
    }
    if(p.items.length){
      // Outside the cone or range even the closest pellet cannot intersect.
      const x=(tx+.5)*TILE-ox,y=(ty+.5)*TILE-oy;
      const dx=Math.max(0,Math.abs(x)-TILE/2),dy=Math.max(0,Math.abs(y)-TILE/2);
      const pad=TILE*Math.SQRT1_2+foodRadius+.001;
      if(dx*dx+dy*dy<foodReach&&left.x*y-left.y*x>=-pad&&right.x*y-right.y*x<=pad)
        for(const o of p.items){
          const x=delta(o.x-ox,w.W),y=delta(o.y-oy,w.H);
          if(x*x+y*y<foodReach)hitDisc(rays,n,x,y,foodRadius,o.alga?LEAF:FOOD,false,
            b.vx-(w.settings.currents?p.dx:0),b.vy-(w.settings.currents?p.dy:0));
        }
    }
    for(let j=w.first[id];j>=0;j=w.next[j]){
      const other=w.bugs[j],dx=delta(other.x-ox,w.W),dy=delta(other.y-oy,w.H);
      if(dx*dx+dy*dy>(range+other.body.radius)**2)continue;
      const radius=other.body.radius+.001;
      if(left.x*dy-left.y*dx < -radius||right.x*dy-right.y*dx > radius)continue;
      // Quiet animals blend into cover, yet still occlude objects behind
      // them. Use the actual velocity relative to the local current.
      let contrast=1;
      if(w.climate&&other!==b&&p.cover>0){
        const swim=Math.hypot(other.vx-p.dx,other.vy-p.dy);
        contrast=1-.93*p.cover*Math.max(0,1-swim/1.6);
      }
      for(let k=0;k<other.body.n;k++){
        if(b===other&&e.cell===k)continue;
        const x=dx+other.xy[2*k],y=dy+other.xy[2*k+1];
        if(x*x+y*y<(range+R)**2)hitDisc(rays,n,x,y,R,other.body.cells[k].t,b===other,b.vx-other.vx,b.vy-other.vy,contrast);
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
    if(b.repair?.[e.cell])continue;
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
        const response=Math.tanh(v/16)*strength*(.5+close)*3*r.contrast;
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
  if(w.ecology){
    // Sample the nearby chemical gradient in body coordinates. This works
    // in the dark and gives no information about the identity of a creature.
    const near=w.around[i],p=w.patches[i],v=m.local;
    if(w.roaming&&(w.steady||w.cycle))trailScent(w,b,i,v);
    else{
      const dx=w.patches[near[5]].scent-w.patches[near[4]].scent;
      const dy=w.patches[near[7]].scent-w.patches[near[2]].scent;
      v[0]=clamp(b.xy.co*dx+b.xy.si*dy,-1,1);
      v[1]=clamp(b.xy.co*dy-b.xy.si*dx,-1,1);
    }
    v[2]=w.settings.currents?clamp(p.dy*b.xy.co-p.dx*b.xy.si,-1,1):0;
    v[3]=b.side;b.side=0;
    v[4]=b.repair.reduce((n,x)=>n+(x>0),0)/b.body.n;
  }
  infer(b.genome.brain,m,w.scratch,w.ecology?b.genome.senses:null);m.last=w.tick;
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
function build(genome,balanced=!!genome.optical,metabolism=false,roaming=false,organBalance=false,highPower=false) {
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
    let basal=.15+.032*mass-.018*counts[EYE]+eyeCost+.063*counts[FANG];
    if(metabolism){
      body.metabolism=true;
      if(roaming)body.roaming=true;
      const organs=counts[EYE]+counts[FIN]+counts[MOUTH]+counts[FANG];
      body.rooted=!organs;
      // New roaming worlds pay less for keeping sensory and hunting organs.
      // Ray count, depth and night sensitivity still have a metabolic cost.
      if(organBalance)body.organBalance=organBalance;
      body.visionCost=organBalance?.012*counts[EYE]+.90*eyeCost:
        roaming?.024*counts[EYE]+1.6*eyeCost:.033*counts[EYE]+3.2*eyeCost;
      body.finCost=.042*counts[FIN];
      // Photosynthesis is limited by the capacity of one shared core.
      // Adding leaves still increases exposed area, with diminishing returns.
      body.photoLimit=.30*exposed/(exposed+2.6)/(1+2*organs);
      // The first three mouths can use the same digestive capacity. Further
      // mouths require progressively more upkeep, without a hard count limit.
      body.gutCost=organBalance==='sharedGut'?.006*Math.max(0,counts[MOUTH]-3)**2:0;
      body.mouthCost=.03*counts[MOUTH];
      body.fangCost=(organBalance?.018:.05)*counts[FANG];
      basal=.018+.005*mass+body.visionCost+body.finCost+body.mouthCost+body.gutCost+body.fangCost;
      if(highPower){
        body.highPower=true;
        basal*=.5;
        for(const k of ['visionCost','finCost','mouthCost','gutCost','fangCost'])body[k]*=.5;
      }
      body.birth*=.56;
      // Only a body with no active organs can spend longer growing in place.
      if(organBalance&&body.rooted)body.life=Math.round(body.life*1.36);
    }
    const leaf=1.28/(1+4*counts[MOUTH]+7*counts[FANG])*exposed;
    Object.assign(body,{speed,turn,basal,drag,angular,leaf,cost:basal+drag*speed*speed});
    if(genome.senses)hydrodynamics(body,genome,mass);
    return body;
  }
  const speed=(.44+3.45*Math.sqrt((counts[FIN]+.15)/mass))*genome.drive;
  const turn=clamp(.17*Math.sqrt(265*n/(inertia+150*n)),.035,.16);
  const cost=.15+.032*mass+eyeCost+.063*counts[FANG]+.022*speed*speed*Math.sqrt(n);
  return {...body,speed,turn,cost,leaf:.78/(1+.36*(counts[MOUTH]+counts[FANG]))*exposed};
}
// v5. Cache geometry on the immutable phenotype, never the state of a wound.
function hydrodynamics(body,g,mass){
  const {cells,n,counts}=body;
  const weight=c=>c.t===SHELL?1.75:1;
  const ox=cells.reduce((s,c)=>s+c.x*weight(c),0)/mass;
  const oy=cells.reduce((s,c)=>s+c.y*weight(c),0)/mass;
  let xx=0,yy=0;
  const fins=[],leaves=[];
  for(const [i,c] of cells.entries()){
    c.x-=ox;c.y-=oy;
    xx+=c.x*c.x*weight(c);yy+=c.y*c.y*weight(c);
    if(c.t===LEAF)leaves.push(i);
    if(c.t===FIN&&c.degree<6)fins.push(i);
  }
  body.radius=Math.max(...cells.map(c=>Math.hypot(c.x,c.y)+R));
  const radius2=(xx+yy)/mass+R*R/2;
  const spread=Math.sqrt(radius2);
  // The axis points out of the largest free arc. Prefer a trailing
  // flagellum and a forward tooth when several openings are equivalent.
  for(const [i,c] of cells.entries()){
    const near=cells.filter((p,j)=>j!==i&&adjacent(g.genes[i],g.genes[j]));
    c.guard=near.filter(p=>p.t===SHELL).map(p=>cells.indexOf(p));
    if(c.t!==FIN&&c.t!==FANG)continue;
    const angles=near.map(p=>Math.atan2(p.y-c.y,p.x-c.x)).sort((a,b)=>a-b);
    const prefer=c.t===FIN?Math.PI:0;
    let score=-Infinity;
    for(let k=0;k<angles.length;k++){
      const gap=(angles[k+1]??angles[0]+TAU)-angles[k],mid=angles[k]+gap/2;
      const margin=Math.max(0,gap/2-1.09);
      const dir=mid+clamp(Math.atan2(Math.sin(prefer-mid),Math.cos(prefer-mid))*.78,-margin,margin);
      const value=gap+.9*Math.cos(dir-prefer)+.4*Math.cos(dir-Math.atan2(c.y,c.x));
      if(value>score){score=value;c.axis=dir;}
    }
    c.ax=Math.cos(c.axis);c.ay=Math.sin(c.axis);
    c.eff=[0,1,.91,.78,.54,.27,0][c.degree];
  }
  const width=Math.sqrt((yy+mass*R*R/4)/(xx+mass*R*R/4));
  body.fins=fins;body.leaves=leaves;
  body.cross=clamp(Math.sqrt(width),.70,1.52);
  body.drag*=body.cross;body.angular=.012*Math.sqrt(mass)*radius2;
  body.sideDrag=.012*Math.sqrt(mass)/body.cross;
  body.motor=4.8*g.drive/Math.sqrt(mass*Math.max(1,counts[FIN]));
  body.glide=body.metabolism?0:.19*g.drive;
  body.leafRate=body.metabolism?body.photoLimit/(body.exposed||1):2.05/(1+5*counts[MOUTH]+9*counts[FANG]);
  body.turn=clamp((fins.length?2.1:.7)/spread,.017,.16);
  if(body.highPower)body.turn*=2;
  body.arm=spread;
  const drive={};
  propulsion(body,[],1,0,drive);
  body.speed=Math.hypot(drive.forward,drive.lateral);
  body.cost=body.basal+drive.movement+drive.rotation;
}
function propulsion(body,repair,thrust,steer,out){
  let x=body.glide*thrust,y=0,moment=0,working=0;
  const bend=steer*.42,cos=Math.cos(bend),sin=Math.sin(bend);
  for(const i of body.fins){
    if(repair[i])continue;
    const c=body.cells[i],push=-body.motor*c.eff*thrust;
    const fx=push*(cos*c.ax+sin*c.ay),fy=push*(cos*c.ay-sin*c.ax);
    x+=fx;y+=fy;
    moment+=c.x*fy-c.y*fx;
    working++;
  }
  out.forward=x/Math.sqrt(body.cross);
  out.lateral=y*Math.sqrt(body.cross);
  out.omega=body.metabolism&&!working?0:body.turn*clamp(steer*(working?.76:.32)+moment/(body.arm*3.6),-1,1);
  out.movement=body.drag*out.forward**2+body.sideDrag*out.lateral**2+.009*working*thrust*thrust;
  out.rotation=body.angular*out.omega**2;
  // Scale translation independently of the shape-dependent steering moment.
  if(body.highPower){out.forward*=2;out.lateral*=2;out.movement*=4;}
  // In the open ocean the same stroke travels further, including sideways.
  if(body.roaming){out.forward*=1.32;out.lateral*=1.32;}
}
function physiology(b){
  const {body,repair,mind,budget:v}=b;
  propulsion(body,repair,throttle(mind.output),mind.output[0],v);
  v.basal=body.basal*(repair[0]?1.45:1);v.healing=0;v.attack=0;
  if(b.graze)b.graze--;
  if(b.window)b.window--;
  if(mind.output[3]<=0)b.held=false;
  if(body.cutting&&mind.output[3]>0&&!b.cool&&!b.window){
    // Releasing the command resets the next strike. Holding it burns
    // the same launch energy for a shorter sweep, even on a miss.
    b.window=b.held?9:ATTACK_WINDOW;b.held=true;b.cool=20;v.attack=.78+.12*body.cutting;
  }
  if(b.window)v.attack+=.064*body.cutting;
  if(body.highPower)v.attack*=4;
  for(let i=0;i<repair.length;i++)if(repair[i]&&b.energy>body.birth*.12){
    repair[i]--;v.healing+=.17;
  }
  v.total=v.basal+v.movement+v.rotation+v.healing+v.attack;
  return v;
}
function biology(b){
  b.repair=Array(b.body.n).fill(0);
  b.mind.local=LOCAL.map(()=>0);
  b.side=0;b.window=0;b.held=false;b.graze=0;b.trace=[];
  b.budget={basal:b.body.basal,attack:0,healing:0,movement:0,rotation:0,forward:0,lateral:0,omega:0,total:b.body.basal};
  if(b.body.metabolism)b.budget.solar=0;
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
const animalCells=[MOUTH,MOUTH,FIN,FIN,SHELL,EYE];
function founder(role,rng,cycle=false) {
  const genes=[[0,0,CORE]];
  const start=cycle?(role===HUNTER?[FANG,MOUTH,FIN,EYE]:[MOUTH,FIN,EYE]):[[LEAF,LEAF,LEAF,LEAF],[MOUTH,FIN,EYE],[FANG,FIN,FIN,EYE]][role];
  for(const t of start) addCell(genes,t,rng);
  const size=6+rng.int(7);
  while(genes.length<size) addCell(genes,rng.pick(cycle&&role!==HUNTER?animalCells:pools[role]),rng);
  return {genes,drive:.86+rng.next()*.34,fear:.35+rng.next()*.63,
    wander:.16+rng.next()*.75, affinity:.4+rng.next()*.6};
}
function mutate(genome,role,rng,balanced=!!genome.optical,cycle=false) {
  const genes=genome.genes.map(c=>c.slice());
  const g={...genome,genes};
  if(g.senses){
    if(rng.next()<.32)g.senses=mutateBrain(g.senses,rng);
    if(rng.next()<.24)g.gut=clamp(g.gut+.17*rng.signed(),0,1);
  }
  if(g.brain){
    const mode=rng.next();
    if(mode<.75)g.brain=mutateBrain(g.brain,rng);
    if(mode<.45)return g.optical?develop(g,rng,true,balanced):g;
  }
  const type=()=>cycle?(rng.next()<.27?MOUTH+rng.int(5):rng.pick(role===HUNTER?pools[role]:animalCells)):rng.next()<.27 ? 1+rng.int(6) : rng.pick(pools[role]);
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
    const from=genes[k][2], to=cycle?type():rng.pick([LEAF,LEAF,MOUTH,FANG,FIN,SHELL,EYE]);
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
const MODES=['mixed','cross','divide'],FAMILY_LIMIT=24;
function compatible(a,b){
  if(a===b||a.id===b.parent||a.id===b.coParent||b.id===a.parent||b.id===a.coParent)return false;
  if(a.parent&&(a.parent===b.parent||a.parent===b.coParent)||
     a.coParent&&(a.coParent===b.parent||a.coParent===b.coParent))return false;
  if(a.sp===b.sp)return true;
  let shared=0;
  for(const [q,r,t] of a.genome.genes)if(t&&b.genome.genes.some(c=>c[0]===q&&c[1]===r&&c[2]===t))shared++;
  return 2*shared>=(a.body.n+b.body.n-2)*.45;
}
function recombine(a,b,rng){
  // Grow two territories from the same nucleus. Even when both parents have
  // just one common stalk, its tip has a neighbour in the other genome.
  const genes=[[0,0,CORE]],sources=[a,b],cells=[0,0],origins=[-1],neurons=[];
  const size=Math.round((a.genes.length+b.genes.length)/2);
  const angle=rng.next()*TAU,x=Math.cos(angle),y=Math.sin(angle);
  const first=rng.int(2);
  while(genes.length<size){
    let winner,side,score=-Infinity;
    for(let i=0;i<2;i++)for(const c of sources[i].genes){
      const [q,r,t]=c;
      if(!t||genes.some(g=>g[0]===q&&g[1]===r)||!genes.some(g=>adjacent(g,c)))continue;
      const priority=!cells[i]?(i===first?200:100):0;
      const projection=x*(q+r*.5)+y*r*.866;
      const value=priority+(i?-1:1)*projection+rng.next()*.65;
      if(value>score){winner=c;side=i;score=value;}
    }
    // The union of two connected parents contains at least 'size' cells.
    genes.push(winner.slice());cells[side]++;origins.push(side);
  }
  // Inherit complete neuron rows, including their five local inputs.
  const brain=[],senses=[],rows=[0,0];
  for(const count of [HIDDEN,ACTIONS.length]){
    const cut=1+rng.int(count-1),start=rng.int(2);
    for(let i=0;i<count;i++){
      const side=i<cut?start:1-start,src=sources[side],k=brain.length,j=senses.length;
      brain.push(...src.brain.slice(k,k+WIDTH));
      senses.push(...src.senses.slice(j,j+LOCAL.length));
      rows[side]++;neurons.push(side);
    }
  }
  return {genome:{genes,brain,senses,drive:rng.pick(sources).drive,gut:rng.pick(sources).gut,optical:true},cells,rows,origins,neurons};
}
function ready(b){
  return b.age>130&&b.energy>=1.12*b.body.birth&&b.mind.output[4]>0;
}
function relative(w,b){
  return {id:b.id,sp:b.sp,name:w.species.get(b.sp).name,gen:b.gen,genome:b.genome};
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
// A shield covers the neighbouring cell only on its own side of the impact.
function covered(b,i,x,y){
  const c=b.body.cells[i];
  if(c.t===SHELL&&!b.repair[i])return i;
  for(const k of c.guard)if(!b.repair[k]&&
    (b.xy[2*k]-b.xy[2*i])*x+(b.xy[2*k+1]-b.xy[2*i+1])*y>-R*.4)return k;
  return -1;
}
function strike(w,a,b,hit){
  if(!hit||!a.window||b.age<72||b.energy<=0||a.energy<=0||w.settings.prey<=0)return;
  const {i,j,x,y}=hit;
  if(a.repair[i])return;
  a.window=0;a.cool=28;a.flash=5;
  const shield=covered(b,j,-x,-y);
  const count=hit.teeth.size;
  const approach=(delta(a.x-a.xy.oldX,w.W)-delta(b.x-b.xy.oldX,w.W))*x+
    (delta(a.y-a.xy.oldY,w.H)-delta(b.y-b.xy.oldY,w.H))*y;
  const speed=clamp(approach/3,-1,1);
  const shelter=w.patches[tileAt(w,b.x+b.xy[j*2],b.y+b.xy[j*2+1])].zone===3?.67:1;
  const quality=(.79+.17*hit.alignment+.12*speed+.09*(count-1))*shelter;
  if(w.rng.next()>=quality*w.settings.prey/100)return;
  const loss=Math.min(b.energy,(w.highPower?2:1)*(shield>=0?.23:1)*(184+32*speed+27*hit.alignment+33*(count-1)));
  const wound=shield>=0?shield:j;
  b.repair[wound]=b.body.cells[wound].t===SHELL?56:96;
  if(w.cycle){
    const mass=Math.min(1-a.minerals,b.minerals*.5*(loss/b.energy));
    a.minerals+=mass;b.minerals-=mass;
  }
  b.energy-=loss;a.energy+=loss*.81;b.flash=7;
  w.stats.strikes++;w.stats.blocked+=+(shield>=0);
  if(b.energy<=0){a.kills++;w.stats.kills++;a.cool=52;}
}
function grazing(w,a,b,i,j,x,y){
  if(a.graze||a.body.role!==FORAGER||a.repair[i]||b.repair[j]||b.age<72||
     a.energy<=0||b.energy<=0||covered(b,j,-x,-y)>=0)return;
  // Cropping a leaf cannot drain the entire organism. Sparse foliage
  // automatically yields less when the host is depleted.
  const loss=Math.min(b.energy*.22,61);
  b.energy-=loss;a.energy+=loss*(.98-.40*a.genome.gut);
  b.repair[j]=30;a.graze=GRAZE_DELAY;a.flash=4;b.flash=3;
  w.stats.grazed++;
}
function registerHit(hit,b,i,j,x,y){
  if(!b.window||b.repair[i]||b.body.cells[i].degree===6)return hit;
  const c=b.body.cells[i];
  const alignment=(b.xy.co*c.ax-b.xy.si*c.ay)*x+(b.xy.si*c.ax+b.xy.co*c.ay)*y;
  if(alignment<-.2)return hit;
  const teeth=hit?hit.teeth:new Set();
  teeth.add(i);
  return !hit||alignment>hit.alignment?{i,j,x,y,alignment,teeth}:hit;
}
function contact(world,a,b) {
  const {W,H}=world;
  const dx=delta(b.x-a.x,W),dy=delta(b.y-a.y,H);
  const reach=a.body.radius+b.body.radius;
  if(dx*dx+dy*dy>reach*reach) return;
  let min=4*R*R, nx=0,ny=0,hitA,hitB;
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
      if(world.ecology){
        const u=Math.sqrt(d)||1,ux=d?x/u:1,uy=y/u;
        const ti=a.body.cells[i/2].t,tj=b.body.cells[j/2].t;
        a.side=clamp(a.xy.co*uy-a.xy.si*ux,-1,1);
        b.side=clamp(b.xy.si*ux-b.xy.co*uy,-1,1);
        if(ti===FANG)hitA=registerHit(hitA,a,i/2,j/2,ux,uy);
        if(tj===FANG)hitB=registerHit(hitB,b,j/2,i/2,-ux,-uy);
        if(ti===MOUTH&&tj===LEAF)grazing(world,a,b,i/2,j/2,ux,uy);
        if(tj===MOUTH&&ti===LEAF)grazing(world,b,a,j/2,i/2,-ux,-uy);
      }else{
        if(a.body.cells[i/2].t===FANG) bite(world,a,b,j/2);
        if(b.body.cells[j/2].t===FANG) bite(world,b,a,i/2);
      }
      if(d<min) {min=d; nx=x; ny=y;}
    }
  }
  if(world.ecology){
    strike(world,a,b,hitA);strike(world,b,a,hitB);
  }
  if(min<4*R*R) {
    const d=Math.sqrt(min)||.001, push=(R*2-d+.05)/d;
    const f=b.body.n/(a.body.n+b.body.n);
    a.x=wrap(a.x-nx*push*f,W); a.y=wrap(a.y-ny*push*f,H);
    b.x=wrap(b.x+nx*push*(1-f),W); b.y=wrap(b.y+ny*push*(1-f),H);
  }
}

// Food sources follow independent paths on the torus. The track is a pure
// function of the seed and tick, so viewing a map never consumes simulation RNG.
function routes(w){
  const rng=new Random(w.seed+' / plankton');
  return Array.from({length:2*w.scale*Math.min(4,w.scale)},()=>{
    const angle=rng.next()*TAU,speed=.27+.24*rng.next();
    return {x:w.W*rng.next(),y:w.H*rng.next(),vx:speed*Math.cos(angle),vy:speed*Math.sin(angle),
      bend:.00051+.00062*rng.next(),phase:TAU*rng.next()};
  });
}
function shoalAt(w,route,tick,out={}){
  const a=route.phase+route.bend*tick;
  out.x=wrap((route.x+route.vx*tick+163*Math.sin(a))%w.W,w.W);
  out.y=wrap((route.y+route.vy*tick+143*Math.cos(a*1.31))%w.H,w.H);
  return out;
}
// Mineral mass is measured in food portions. Energy comes from light.
// A sweep visits every tile once per epoch, including across both seams.
function nutrientSweep(w,i,p){
  const decay=p.detritus*.038;
  p.detritus-=decay;p.stock+=decay;
  const dir=Math.floor((w.tick-1)/EPOCH)%2?7:5;
  const q=w.patches[w.around[i][dir]];
  const flux=(p.stock-q.stock)*.055;
  p.stock-=flux;q.stock+=flux;
  if(p.zone!==3&&p.zone!==0)return;
  // Propagules carry their own minerals. Bare ground needs a neighbour.
  if(p.zone===q.zone){
    const spores=(p.algae-q.algae)*.012;
    p.algae-=spores;q.algae+=spores;
  }
  const light=clamp(p.light*w.settings.sun/100,0,1);
  const old=p.algae;
  const growth=Math.min(p.stock,.16*light*old*(1-old/1.6));
  const dead=old*(.009+.035*(1-light));
  p.stock-=growth;p.algae+=growth-dead;p.detritus+=dead;
  if(p.algae<1.12||p.items.length>=3||p.items.some(o=>o.alga))return;
  // Only half of the beds release edible shoots. Keep the rest of the
  // biomass in the cycle. Use fixed sites so there is no retry next tick.
  if(w.highPower&&Math.imul(i,0x9e3779b1)<0)return;
  const x=(i%w.NX+w.rng.next())*TILE,y=(Math.floor(i/w.NX)+w.rng.next())*TILE;
  if(solid(w,x,y,4))return;
  p.algae-=1;
  p.items.push({x,y,rich:false,expires:w.tick+48*EPOCH,alga:true});
}
function mineralBudget(w){
  if(!w.cycle)return null;
  let dissolved=0,algae=0,plankton=0,carrion=0,detritus=0,animals=0;
  for(const p of w.patches){
    dissolved+=p.stock;algae+=p.algae;detritus+=p.detritus;
    for(const o of p.items){
      if(o.rich)carrion+=o.left??1;
      else if(o.alga)algae+=o.left??1;
      else plankton+=o.left??1;
    }
  }
  for(const b of w.bugs)animals+=b.minerals;
  return {dissolved,algae,plankton,animals,carrion,detritus,total:dissolved+algae+plankton+animals+carrion+detritus};
}
function plankton(w){
  const {tick,patches,N,rng,settings:cfg}=w;
  // Sweep one band per tick, visiting each tile once per epoch.
  // Expiry can lag by at most one epoch. Feeding and vision stay per tick.
  const band=N/EPOCH,end=((tick-1)%EPOCH+1)*band;
  for(let i=end-band;i<end;i++){
    const p=patches[i];
    for(let k=p.items.length-1;k>=0;k--){
      const o=p.items[k];
      if(o.expires<=tick){
        p.items.splice(k,1);
        if(w.cycle)p.detritus+=o.left??1;
        else p.stock=Math.min(1,p.stock+(o.rich?.51:.07)*(o.left??1));
        w.stats.recycled++;
      }
    }
    if(w.cycle)nutrientSweep(w,i,p);
    else p.stock=Math.min(1,p.stock+.0032*EPOCH*p.recharge);
  }
  if(!cfg.food)return;
  // Scatter births over the epoch. The centre moves on, leaving a short
  // edible trail. Neither the route nor its output depends on the population.
  const schools=w.routes,point=w.plume;
  const amount=cfg.food*(w.highPower?.09:.18);
  for(let j=(tick-1)%EPOCH;j<schools.length;j+=EPOCH){
    shoalAt(w,schools[j],tick,point);
    const count=Math.floor(amount+rng.next());
    for(let k=0;k<count;k++){
      const angle=rng.next()*TAU,r=92*Math.sqrt(rng.next());
      const x=wrap(point.x+r*Math.cos(angle),w.W),y=wrap(point.y+r*Math.sin(angle),w.H);
      const p=patches[index(x,y,w.NX)];
      const unit=w.cycle?1:.07;
      if(p.stock<unit||p.items.length>=4||solid(w,x,y,4))continue;
      if(w.cycle&&rng.next()>=Math.min(1,p.light*cfg.sun/100*2.7))continue;
      p.stock-=unit;
      p.items.push({x,y,rich:false,expires:tick+10*EPOCH});
    }
  }
}
// Sense nearby food, including partial bites. No coordinates of a school
// or future destinations enter the controller.
function trailScent(w,b,tile,v){
  let x=0,y=0;
  // Broad chemical gradients guide search between patches. Within one
  // patch a nose cannot pinpoint the individual particles an eye can see.
  const cx=tile%w.NX,cy=Math.floor(tile/w.NX);
  const sensitivity=.25/(1+w.patches[tile].items.length)**2;
  for(const id of w.around[tile]){
    const items=w.patches[id].items;
    if(!items.length||id===tile)continue;
    const dx=delta(id%w.NX-cx,w.NX),dy=delta(Math.floor(id/w.NX)-cy,w.NY);
    let s=0;
    for(let k=0;k<items.length;k++)s+=(items[k].rich?1.4:1)*(items[k].left??1);
    const weight=sensitivity*s/(1+dx*dx+dy*dy);
    x+=dx*weight;y+=dy*weight;
  }
  v[0]=clamp(b.xy.co*x+b.xy.si*y,-1,1);
  v[1]=clamp(b.xy.co*y-b.xy.si*x,-1,1);
}
function nutrients(w,p,i,season){
  const {settings:cfg}=w;
  let scent=0;
  for(let k=p.items.length-1;k>=0;k--){
    const o=p.items[k];
    if(o.expires<=w.tick){
      p.items.splice(k,1);
      const left=w.climate?(o.left??1):1;
      p.stock=Math.min(1,p.stock+(o.rich?.51:.23)*left);
      if(w.climate&&!w.steady)p.oxygen=Math.max(0,p.oxygen-(o.rich?.26:.085)*left);
      w.stats.recycled++;
    }else scent+=(o.rich?.75:.34)*(w.climate?(o.left??1):1);
  }
  p.scent=Math.min(1,scent);
  // A small external flux of minerals also sustains isolated pools.
  p.stock=Math.min(1,p.stock+(w.competition?.0032:.013)*(w.climate?p.recharge:.83+p.food*.36));
  if(p.items.length<4&&p.stock>.2&&w.rng.next()<.0042*p.food*Math.sqrt(p.light)*cfg.food/100*(1-.28*season)){
    const before=p.items.length;
    w.pellet(p,i);
    if(before<p.items.length)p.stock-=.2;
  }
}
function photosynthesis(w,b,season){
  const {body,xy}=b;
  const factor=body.leafRate*w.settings.sun/100*(1+.33*season)*(w.climate?.94:1);
  let solar=0;
  const uptake=body.metabolism?.003:w.competition?.0075:.006;
  for(const i of body.leaves){
    if(b.repair[i])continue;
    const x=wrap(b.x+xy[2*i],w.W),y=wrap(b.y+xy[2*i+1],w.H);
    const p=w.patches[index(x,y,w.NX)];
    const potential=factor*(1-.07*body.cells[i].degree)*p.light;
    // Each leaf can use only its own share of the core. A dark or
    // damaged leaf leaves its share idle, regardless of genome order.
    const gain=body.metabolism?body.leafRate*(1-.07*body.cells[i].degree)*
      Math.min(1,1.8*p.light*w.settings.sun/100*(1+.33*season))*Math.min(1,2*p.stock):
      w.competition?potential*p.stock:potential*(.13+.87*p.stock);
    solar+=gain;
    p.stock=Math.max(0,p.stock-gain*uptake);
    if(w.climate&&!w.steady)p.oxygen=Math.min(1,p.oxygen+gain*.0034);
    b.energy+=gain;
    // Shed a sugar-rich particle from this particular leaf. It can drift
    // into the dark, be eaten, or decompose and fertilise its new tile.
    if(gain>0&&p.items.length<4&&b.energy>body.birth*.65&&
       w.rng.next()<gain*w.settings.food/100/410){
      p.items.push({x,y,rich:false,expires:w.tick+1750});
      b.energy-=84;w.stats.shed++;
    }
  }
  if(body.metabolism)b.budget.solar=solar;
}
function recycledBody(w,b,p){
  if(w.cycle){
    if(b.minerals>.02&&p.items.length<5&&!solid(w,b.x,b.y,4)){
      p.items.push({x:b.x,y:b.y,rich:true,expires:w.tick+920,left:b.minerals});
      w.stats.carcasses++;
    }else p.detritus+=b.minerals;
    return;
  }
  p.stock=Math.min(1,p.stock+(w.competition?.05:.15));
  if(p.items.length<5&&!solid(w,b.x,b.y,4)){
    const remains={x:b.x,y:b.y,rich:true,expires:w.tick+920};
    if(w.competition)remains.left=b.energy<=0?.45:.8;
    p.items.push(remains);
    w.stats.carcasses++;
  }
}
function cycleStats(){
  return {shed:0,grazed:0,carcasses:0,harvested:0,scavenged:0,recycled:0,strikes:0,blocked:0};
}
const JOURNAL_LIMIT=96;
function remember(w,event){
  if(w.journal.length>=JOURNAL_LIMIT)w.journal.shift();
  w.journal.push({epoch:w.epoch,...event});
}
function portrait(s){
  return {id:s.id,name:s.name,role:s.role,origin:s.origin,genome:s.genome};
}
function chronicle(w,counts,ranked){
  const eyes=[0,0,0];
  for(const b of w.bugs)if(b.body.eyes.length)eyes[b.body.role]++;
  if(w.epoch%50===0){
    // Sample one actual successful hunt. The first and last trace frames
    // bracket a kill, so a replay never implies an unseen encounter.
    let best=null,score=0;
    for(const b of w.bugs){
      if(!b.kills||b.trace.length<2)continue;
      const recent=b.trace.at(-1)[6]-b.trace[0][6];
      if(recent>score||recent>0&&recent===score&&b.kills>best.kills){best=b;score=recent;}
    }
    if(best){
      const species=w.species.get(best.sp),parent=w.species.get(species.parent);
      remember(w,{kind:'hunt',role:HUNTER,count:ranked.find(s=>s.id===best.sp).count,total:counts[HUNTER],
        eyes:eyes[HUNTER],species:portrait(species),source:parent?portrait(parent):null,
        individual:{id:best.id,genome:best.genome,trace:best.trace.slice()}});
    }
  }
  for(let r=0;r<3;r++){
    const group=ranked.find(s=>s.role===r),last=w.leaders[r];
    if(!group){
      if(last)remember(w,{kind:'absent',role:r});
      w.leaders[r]=0;w.sightState[r]=-1;continue;
    }
    const total=counts[r],share=eyes[r]/total;
    const state=share>.8?1:share<.2?0:-1;
    const changed=state!==-1&&w.sightState[r]!==-1&&state!==w.sightState[r]&&total>=12;
    if(state!==-1&&total>=12)w.sightState[r]=state;
    // Ignore transient plurality changes. Only record a new majority.
    const lead=!last||last!==group.id&&group.count*2>total&&total>=8;
    if(!lead&&!changed)continue;
    const kind=last===0?'arrival':changed?'vision':'majority';
    const b=group.sample,parent=w.species.get(group.parent);
    if(lead)w.leaders[r]=group.id;
    remember(w,{kind,role:r,eyes:eyes[r],count:group.count,total,
      source:parent?portrait(parent):null,species:portrait(group),
      individual:{id:b.id,genome:b.genome,trace:b.trace.slice()}});
  }
}
// Reconstruct diet changes from retained ancestry even for pre-v5 snapshots.
// Extinct side branches need not have survived the bounded portrait archive.
function events(w){
  const list=w.journal?.slice()||[];
  if(!w.ocean)return list;
  const tree=lineages(w);
  for(const v of tree.nodes.values()){
    const p=v.parent,s=v.species;
    if(!p||!v.total||s.role===p.species.role||v.total<3)continue;
    list.push({kind:'branch',epoch:s.origin,role:s.role,count:v.total,
      source:portrait(p.species),species:portrait(s)});
  }
  return list.sort((a,b)=>b.epoch-a.epoch);
}
function adapt(world){
  if(!world.balanced||world.ecology)throw Error('Для переноса нужен океан v4');
  const s=structuredClone(world.snapshot());
  s.version=5;s.closed=[];s.journal=[];s.leaders=[0,0,0];s.sightState=[-1,-1,-1];
  Object.assign(s.stats,cycleStats());
  for(const p of s.patches)for(const o of p.items)o.expires=s.tick+(o.rich?495:680);
  for(const species of s.species)environmentGenes(species.genome);
  for(const b of s.bugs){
    b.body=build(environmentGenes(b.genome));
    biology(b);delete b.body;
  }
  const w=World.restore(s);
  for(const b of w.bugs)if(!clearBody(w,b)&&!place(w,b,true))throw Error('Нет места у рифа');
  remember(w,{kind:'start'});
  const {counts,ranked}=w.census();
  chronicle(w,counts,ranked);
  return w;
}
// Treat imported snapshots as data. Reject invalid references before swapping a live world.
function validate(s) {
  const {W,H,N,limit}=grid(s.scale??1);
  function check(ok){if(!ok)throw Error('Повреждённое сохранение');}
  const nat=n=>Number.isSafeInteger(n)&&n>=0;
  const range=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
  const coords=o=>range(o.x,0,W)&&o.x<W&&range(o.y,0,H)&&o.y<H;
  const trace=t=>Array.isArray(t)&&t.length<=16&&t.every(row=>Array.isArray(row)&&row.length===9&&
    row.every(Number.isFinite)&&nat(row[0])&&row[0]<=s.tick&&range(row[1],0,W)&&range(row[2],0,H));
  function genome(g){
    check(Array.isArray(g.genes)&&g.genes.length>=3&&connected(g.genes));
    if(s.cycle)check(g.genes.every(c=>c[2]!==LEAF));
    check(g.genes[0][0]===0&&g.genes[0][1]===0&&range(g.drive,.55,1.55));
    if(s.version>=5)check(range(g.gut,0,1)&&Array.isArray(g.senses)&&g.senses.length===EXTRA&&
      g.senses.every(v=>Number.isInteger(v)&&Math.abs(v)<=LIMIT));
    else check(g.senses===undefined);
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
  check([1,2,3,4,5,6].includes(s.version)&&typeof s.seed==='string'&&Number.isFinite(s.phase));
  if(s.competition!==undefined)check(s.version===6&&s.competition===true);
  if(s.metabolism!==undefined)check(s.competition&&s.metabolism===true);
  if(s.roaming!==undefined)check(s.metabolism&&s.roaming===true);
  if(s.organBalance!==undefined)check(s.roaming&&(s.organBalance===true||s.organBalance==='sharedGut'));
  if(s.cycle!==undefined)check(s.roaming&&s.cycle===true);
  if(s.highPower!==undefined)check(s.cycle&&s.highPower===true);
  if(s.scale===16)check(s.roaming===true);
  if(s.version===6){
    check(nat(s.climateStart)&&s.climateStart<=s.tick);
    check(MODES.includes(s.settings.reproduction)&&[s.stats.crosses,s.stats.outcrosses,s.stats.divisions].every(nat)&&
      s.stats.outcrosses<=s.stats.crosses&&s.stats.crosses+s.stats.divisions<=s.stats.born);
    check(Array.isArray(s.families)&&s.families.length<=FAMILY_LIMIT);
    for(const f of s.families){
      check(nat(f.epoch)&&f.epoch<=Math.floor(s.tick/EPOCH)&&typeof f.mutated==='boolean');
      for(const b of [f.a,f.b,f.child]){
        check(nat(b.id)&&b.id>0&&b.id<=s.lastId&&nat(b.sp)&&b.sp>0&&b.sp<=s.lastSpecies&&nat(b.gen)&&typeof b.name==='string');
        genome(b.genome);
      }
      check(f.a.id!==f.b.id&&Math.max(f.a.id,f.b.id)<f.child.id&&f.child.gen===1+Math.max(f.a.gen,f.b.gen));
      for(const pair of [f.cells,f.rows])check(Array.isArray(pair)&&pair.length===2&&pair.every(n=>nat(n)&&n>0));
      check(Array.isArray(f.origins)&&f.origins.length===f.child.genome.genes.length&&f.origins[0]===-1&&
        f.origins.slice(1).every(i=>[0,1,2].includes(i))&&Array.isArray(f.neurons)&&f.neurons.length===HIDDEN+ACTIONS.length&&
        f.neurons.every(i=>i===0||i===1)&&f.rows[0]===f.neurons.filter(i=>!i).length);
      check(f.rows[0]+f.rows[1]===HIDDEN+ACTIONS.length&&
        f.cells[0]+f.cells[1]+1===Math.round((f.a.genome.genes.length+f.b.genome.genes.length)/2));
    }
    check(Array.isArray(s.conditions)&&s.conditions.length<=YEAR+1&&s.conditions.every(v=>
      nat(v.epoch)&&v.epoch<=Math.floor(s.tick/EPOCH)&&range(v.low,0,1)&&range(v.spent,0,1)&&
      range(v.growth,0,1)&&(v.famine===undefined||range(v.famine,0,1))&&
      nat(v.constant)&&nat(v.eligible)&&v.constant<=v.eligible&&v.eligible<=limit));
  }
  check([s.tick,s.lastId,s.lastSpecies,s.rng].every(nat)&&s.rng>0);
  check(typeof s.settings.seasons==='boolean');
  for(const key of ['mutation','sun','food','prey'])check(range(s.settings[key],0,200));
  for(const key of ['born','deaths','kills','mutations'])check(nat(s.stats[key]));
  if(s.version>=5){
    for(const k of Object.keys(cycleStats()))check(nat(s.stats[k]));
    check(Array.isArray(s.closed)&&s.closed.every((n,i)=>nat(n)&&n<3*(s.scale??1)**2&&(!i||s.closed[i-1]<n)));
    check(Array.isArray(s.leaders)&&s.leaders.length===3&&s.leaders.every(nat));
    check(Array.isArray(s.sightState)&&s.sightState.length===3&&s.sightState.every(n=>[-1,0,1].includes(n)));
    check(Array.isArray(s.journal)&&s.journal.length<=JOURNAL_LIMIT);
    for(const e of s.journal){
      check(nat(e.epoch)&&e.epoch<=Math.floor(s.tick/EPOCH));
      if(e.kind==='start')continue;
      if(e.kind==='tide'){check(nat(e.count));continue;}
      check([0,1,2].includes(e.role));
      if(e.kind==='absent')continue;
      check(['arrival','majority','vision','hunt'].includes(e.kind)&&nat(e.total)&&nat(e.count)&&nat(e.eyes)&&
        e.count<=e.total&&e.eyes<=e.total&&e.total>0);
      for(const p of [e.species,...(e.source?[e.source]:[])]){
        genome(p.genome);
        check(typeof p.name==='string'&&nat(p.id)&&nat(p.origin)&&p.role===build(p.genome).role);
      }
      genome(e.individual.genome);
      check(nat(e.individual.id)&&trace(e.individual.trace));
      if(e.kind==='hunt')check(e.individual.trace.length>1&&e.individual.trace.at(-1)[6]>e.individual.trace[0][6]);
    }
  }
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
  for(const p of s.patches)check(range(p.stock,0,s.cycle?1e9:1)&&p.items.length<=5&&
    (!s.cycle||range(p.algae,0,1.6)&&range(p.detritus,0,1e9))&&
    (s.version!==6||range(p.oxygen,0,1))&&
    p.items.every(o=>coords(o)&&typeof o.rich==='boolean'&&
      (o.alga===undefined||s.cycle&&o.alga===true&&!o.rich)&&(s.version<5||nat(o.expires))&&
      (s.version!==6||o.left===undefined||range(o.left,0,1))));
  const species=new Map();
  for(const sp of s.species) {
    check(nat(sp.id)&&sp.id>0&&sp.id<=s.lastSpecies&&!species.has(sp.id)&&typeof sp.name==='string');
    check(nat(sp.origin)&&nat(sp.peak)&&nat(sp.parent)&&sp.parent<sp.id);
    if(sp.donor!==undefined)check(s.version===6&&nat(sp.donor)&&sp.donor>0&&sp.donor<sp.id&&sp.donor!==sp.parent);
    genome(sp.genome);
    check(build(sp.genome).role===sp.role);
    species.set(sp.id,sp);
  }
  if(s.archive!==undefined){
    check(s.version>=3&&Array.isArray(s.archive)&&s.archive.length<=ARCHIVE_LIMIT);
    const seen=new Set(species.keys());
    for(const [id,parent,origin,peak,role,name,genes,donor] of s.archive){
      if(donor!==undefined)check(s.version===6&&nat(donor)&&donor>0&&donor<id&&donor!==parent);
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
    if(s.version===6)check(range(b.breath,0,1)&&range(b.budget.respiration,0,2));
    if(s.metabolism)check(range(b.budget.solar,0,.30));
    if(s.cycle)check(range(b.minerals,0,1)&&b.budget.solar===0);
    if(b.coParent!==undefined)check(s.version===6&&nat(b.coParent)&&b.coParent>0&&b.coParent<b.id&&
      b.parent>0&&b.parent<b.id&&b.parent!==b.coParent&&nat(b.coSpecies)&&b.coSpecies>0&&b.coSpecies<=s.lastSpecies);
    if(s.version>=5){
      check(Array.isArray(b.repair)&&b.repair.length===b.genome.genes.length&&b.repair.every(n=>nat(n)&&n<=96));
      check(nat(b.window)&&b.window<=ATTACK_WINDOW&&nat(b.graze)&&b.graze<=GRAZE_DELAY&&range(b.side,-1,1)&&trace(b.trace));
      check(typeof b.held==='boolean');
      check(Array.isArray(b.mind.local)&&b.mind.local.length===LOCAL.length&&b.mind.local.every(v=>range(v,-1,1)));
      for(const k of ['basal','movement','rotation','attack','healing','total','forward','lateral','omega'])
        check(Number.isFinite(b.budget[k]));
    }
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
    const {scale=1,neural=true,climate=false,competition=climate,metabolism=competition,roaming=metabolism,organBalance=roaming?'sharedGut':false,cycle=organBalance==='sharedGut',highPower=false,ecology=climate,ocean=ecology,balanced=ocean,...settings}=options;
    this.climate=climate;
    this.competition=climate&&competition;
    this.metabolism=this.competition&&metabolism;
    this.roaming=this.metabolism&&roaming;
    this.organBalance=this.roaming&&organBalance;
    this.cycle=this.roaming&&cycle;
    this.highPower=this.cycle&&highPower;
    if(scale===16&&!this.roaming)throw Error("Для такой площади нужен новый океан");
    if(climate&&!ecology)throw Error('Для муссонов нужна экосистема');
    this.ocean=ocean;this.balanced=ocean&&balanced;
    this.ecology=ecology;
    if(ecology&&!this.balanced)throw Error('Для экосистемы нужен океан v5');
    if(ocean&&!neural)throw Error('Для океана нужна нейросеть');
    this.neural=neural;
    this.scratch=new Float64Array(HIDDEN);
    Object.assign(this,grid(scale));
    const {N,NX}=this;
    initial??=this.roaming?founders(scale):168*scale*scale;
    if(!Number.isInteger(initial)||initial<0||initial>this.limit)throw Error('Некорректная численность');
    this.first=new Int32Array(N);
    this.home=new Int32Array(this.limit);
    this.next=new Int32Array(this.limit);
    this.seed=String(seed);
    this.rng=new Random(this.seed);
    if(this.roaming){this.routes=routes(this);this.plume={};}
    this.settings={...DEFAULTS,...(this.competition?RESOURCE_DEFAULTS:{}),...settings};
    this.tick=0; this.lastId=0; this.lastSpecies=0;
    this.phase=this.seed==='Лагуна'?0:this.rng.next()*TAU;
    this.bugs=[]; this.species=new Map(); this.history=[]; this.timeline=[]; this.interval=10;
    this.stats={born:0,deaths:0,kills:0,mutations:0};
    if(climate){
      this.settings.reproduction??='mixed';
      if(!MODES.includes(this.settings.reproduction))throw Error('Неизвестный режим размножения');
      this.families=[];
      Object.assign(this.stats,{crosses:0,outcrosses:0,divisions:0});
    }
    if(ecology){
      this.closed=[];this.gates=[];this.journal=[];this.leaders=[0,0,0];
      this.sightState=[-1,-1,-1];
      Object.assign(this.stats,cycleStats());
    }
    if(neural)this.stats.brainMutations=0;
    this.patches=Array.from({length:N},(_,i)=>{
      const x=(i%NX+.5)*TILE, y=(Math.floor(i/NX)+.5)*TILE;
      return {light:light(x,y,this.phase,scale),stock:1,items:[]};
    });
    if(ocean){
      this.settings.dayCycle??=true;this.settings.currents??=true;
      this.zones=[];this.archive=[];this.transfers=[];this.rays=rayBuffer();
      geography(this);
      if(climate){this.conditions=[];this.climateStart=0;basin(this);weather(this);}
    }
    this.init(initial);
    if(neural&&!ocean)this.baseline=reactions(this.bugs);
  }
  get epoch() {return Math.floor(this.tick/EPOCH);}
  get steady() {return this.competition&&!this.settings.seasons;}
  newSpecies(genome,role,parent=0) {
    const id=++this.lastSpecies;
    const sp={id,role,genome,parent,origin:this.epoch,peak:0,name:speciesName(id)};
    this.species.set(id,sp);
    return id;
  }
  buildBody(genome){
    if(this.cycle&&genome.genes.some(c=>c[2]===LEAF))throw Error('В этом мире фотосинтез доступен только водорослям и планктону');
    return build(genome,this.balanced,this.metabolism,this.roaming,this.organBalance,this.highPower);
  }
  spawn(genome,body,sp,x,y,angle,energy,gen=1,parent=0) {
    if(this.metabolism&&(!body.metabolism||this.roaming!==!!body.roaming||this.organBalance!==(body.organBalance??false)||this.highPower!==!!body.highPower))body=this.buildBody(genome);
    const b={id:++this.lastId,genome,body,sp,x,y,angle,target:angle,energy,gen,parent,
      age:0,kids:0,kills:0,cool:0,flash:0,xy:new Float64Array(body.n*2)};
    if(this.neural)b.mind=newMind();
    if(this.ecology)biology(b);
    if(this.cycle)b.minerals=parent?0:.65;
    if(this.climate){b.breath=1;b.budget.respiration=0;}
    if(this.ocean)b.vx=b.vy=0;
    located(b);
    if(this.ocean&&!place(this,b,!!parent,this.competition)){this.lastId--;return null;}
    if(this.competition&&parent){
      const j=this.bugs.length,i=index(b.x,b.y,this.NX);
      this.next[j]=this.first[i];this.first[i]=j;this.home[j]=i;
      this.maxRadius=Math.max(this.maxRadius,body.radius);
    }
    this.bugs.push(b);
    return b;
  }
  pellet(p,i,rich=false) {
    const {NX}=this;
    const x=(i%NX+this.rng.next())*TILE,y=(Math.floor(i/NX)+this.rng.next())*TILE;
    if(!this.ocean||!solid(this,x,y,4))p.items.push(this.ecology?{x,y,rich,expires:this.tick+360+i%480}:{x,y,rich});
  }
  init(count) {
    const {W,H,N}=this;
    const rng=this.rng;
    for(let i=0;i<N;i++) {
      const p=this.patches[i];
      for(let n=rng.int(4);n>0;n--) this.pellet(p,i);
      if(this.cycle){
        const richness=this.settings.food/100;
        // Initial plankton and spores are drawn from the same regional supply.
        p.stock=richness*(13+5*p.supply);
        // Thinning can only remove existing pellets. Extra minerals stay in stock.
        p.items.length=Math.min(p.items.length,Math.floor(p.stock),Math.floor(p.items.length*richness*(this.highPower?.5:1)+(i*.61803398875%1)));
        p.stock-=p.items.length;
        p.detritus=0;
        p.algae=p.zone===3||p.zone===0?Math.min(p.stock,.05+.85*(i*.754877666%1)):0;
        p.stock-=p.algae;
      }else if(this.steady){
        // Thin the initial food without consuming the founders' random stream.
        const share=Math.min(1,this.settings.food/100);
        p.stock=share;
        p.items.length=Math.floor(p.items.length*share+(i*.61803398875%1));
      }
    }
    const ancestors=[],brainRng=new Random(this.seed+' / brain');
    for(let i=0;i<24*this.scale;i++) {
      const role=!this.cycle&&i%8<4?PHOTO:i%8<7?FORAGER:HUNTER;
      const base=founder(role,rng,this.cycle);
      const g=this.neural?{genes:base.genes,drive:base.drive,brain:randomBrain(brainRng,this.balanced)}:base;
      if(this.ocean){g.optical=true;develop(g,brainRng,false,this.balanced);}
      if(this.ecology)environmentGenes(g,brainRng);
      const body=this.buildBody(g);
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
      for(let i=0;i<b.body.n;i++) if(b.body.cells[i].t===MOUTH && !b.repair?.[i] &&
        (dx-b.xy[2*i])**2+(dy-b.xy[2*i+1])**2 < (R+6)**2) {
        // A passing mouth can take a little. Sustained contact collects
        // an entire particle. Residue drifts on and can feed competitors.
        if(this.ecology){
          const gut=b.genome.gut;
          const amount=this.climate?(item.left??1):1;
          const bite=this.climate?Math.min(amount,1/(item.rich?14:10)):1;
          if(this.cycle){
            // Gut specialisation trades off algae and meat. Plankton is the
            // intermediate diet. Undigested mass stays where the bite occurred.
            const keep=Math.min(1-b.minerals,bite*.57);
            b.minerals+=keep;p.detritus+=bite-keep;
            const gain=item.alga?68*(1-.82*gut):item.rich?162*(.32+.68*gut):84*(1-.4*gut);
            b.energy+=bite*gain*(!item.rich&&b.body.cutting?.72:1)*(this.highPower&&!item.rich?2:1);
          }else b.energy+=bite*(item.rich?162*(.46+.54*gut):84*(1-.48*gut)*(this.roaming&&b.body.cutting?.72:1));
          if(this.climate&&(item.left=amount-bite)>1e-9)break;
          this.stats[item.rich?'scavenged':item.alga?'grazed':'harvested']++;
        }else b.energy+=item.rich?105:68;
        p.items.splice(j,1);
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
      g=mutate(g,b.body.role,rng,this.balanced,this.cycle); body=this.buildBody(g);
    }
    const cost=this.metabolism?body.birth:b.body.birth;
    if(this.metabolism&&b.energy<=cost)return;
    const a=rng.next()*TAU, d=b.body.radius+body.radius+3;
    const child=this.spawn(g,body,sp,wrap(b.x+Math.cos(a)*d,W),wrap(b.y+Math.sin(a)*d,H),
      a,cost*.69,b.gen+1,b.id);
    if(!child)return;
    if(this.cycle){child.minerals=b.minerals*.5;b.minerals-=child.minerals;}
    if(g!==b.genome){
      if(this.neural&&(g.brain!==b.genome.brain||g.senses!==b.genome.senses))this.stats.brainMutations++;
      if(body.role!==b.body.role || diverged(g,this.species.get(sp).genome))
        child.sp=this.newSpecies(g,body.role,b.sp);
      this.stats.mutations++;
    }
    b.energy-=cost;
    b.kids++;
    this.stats.born++;
    if(this.climate)this.stats.divisions++;
  }
  cross(a,b){
    const rng=this.rng,{genome,cells,rows,origins,neurons}=recombine(a.genome,b.genome,rng);
    let g=genome,body=this.buildBody(g);
    if(rng.next()*100<this.settings.mutation){
      g=mutate(g,body.role,rng,true,this.cycle);body=this.buildBody(g);
    }
    const cost=body.birth/2;
    if(a.energy<=cost||b.energy<=cost)return false;
    const angle=rng.next()*TAU,d=a.body.radius+body.radius+3;
    const child=this.spawn(g,body,a.sp,wrap(a.x+Math.cos(angle)*d,this.W),wrap(a.y+Math.sin(angle)*d,this.H),
      angle,body.birth*.69,Math.max(a.gen,b.gen)+1,a.id);
    if(!child)return false;
    if(this.cycle){
      child.minerals=(a.minerals+b.minerals)*.25;
      a.minerals*=.75;b.minerals*=.75;
    }
    child.coParent=b.id;child.coSpecies=b.sp;
    if(body.role!==a.body.role||diverged(g,this.species.get(a.sp).genome)){
      if(body.role===b.body.role&&!diverged(g,this.species.get(b.sp).genome))child.sp=b.sp;
      else {
        child.sp=this.newSpecies(g,body.role,a.sp);
        if(a.sp!==b.sp)this.species.get(child.sp).donor=b.sp;
      }
    }
    if(g!==genome)this.stats.mutations++;
    if(g.brain!==genome.brain||g.senses!==genome.senses)this.stats.brainMutations++;
    for(const parent of [a,b]){
      parent.kids++;parent.energy-=cost;parent.xy.mated=this.tick;
    }
    this.stats.born++;this.stats.crosses++;
    if(a.sp!==b.sp)this.stats.outcrosses++;
    this.families.push({epoch:this.epoch,a:relative(this,a),b:relative(this,b),child:relative(this,child),
      cells,rows,neurons,mutated:g!==genome,
      origins:g.genes.map(([q,r,t,lens])=>origins[genome.genes.findIndex(c=>
        c[0]===q&&c[1]===r&&c[2]===t&&c[3]===lens)]??2)});
    if(this.families.length>FAMILY_LIMIT)this.families.shift();
    return true;
  }
  pairAdults(){
    const {bugs,around,first,next,home}=this,n=bugs.length;
    let indexed=false;
    for(let i=0;i<n&&bugs.length<this.limit;i++){
      const a=bugs[i];
      if(a.xy.mated===this.tick||!ready(a))continue;
      if(!indexed){this.indexBodies();this.nurseryTick=this.tick;indexed=true;}
      let mate,best=Infinity;
      const tiles=around[home[i]],range=a.body.radius+this.maxRadius+44;
      for(let k=0;k<(range<=TILE?9:25);k++)for(let j=first[tiles[k]];j!==-1;j=next[j]){
        const b=bugs[j];
        if(j<=i||b.xy.mated===this.tick||!ready(b))continue;
        const d=delta(b.x-a.x,this.W)**2+delta(b.y-a.y,this.H)**2;
        if(d<best&&d<=(a.body.radius+b.body.radius+44)**2&&compatible(a,b)){best=d;mate=b;}
      }
      if(mate)this.cross(a,mate);
    }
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
    const season=cfg.seasons&&!this.climate ? Math.sin(t*.00078) : 0;
    const day=this.ocean&&cfg.dayCycle?daylight(t):1;
    if(this.ecology&&!this.steady&&t%(EPOCH*240)===0){
      tides(this);
      if(this.climate&&(t-this.climateStart)%WEATHER_STEP)weather(this);
    }
    if(this.climate&&!this.steady&&(t-this.climateStart)%WEATHER_STEP===0){
      weather(this);
      mixWater(this);
    }
    if(this.ocean&&cfg.currents&&t%6===0)drift(this);
    if(this.roaming&&(this.steady||this.cycle)){
      if(cfg.dayCycle)for(const p of patches)p.light=p.base*day;
      plankton(this);
    }else for(let i=0;i<N;i++) {
      const p=this.patches[i];
      if(this.ocean)p.light=p.base*day;
      if(this.ecology){nutrients(this,p,i,season);continue;}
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
      let speed=body.speed,cost=body.cost,side=0;
      if(this.ecology){
        const v=physiology(b);
        if(this.climate&&!this.steady)breathe(b,p,v);
        else if(this.steady)v.respiration=0;
        b.angle+=v.omega;speed=v.forward;side=v.lateral;cost=v.total;
      }else if(this.neural){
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
        b.x=wrap(b.x+co*v-si*side+(cfg.currents?p.dx:0),W);
        b.y=wrap(b.y+si*v+co*side+(cfg.currents?p.dy:0),H);
        shore(this,b);
        b.xy.safeX=b.x;b.xy.safeY=b.y;
      }else{
        b.x=wrap(b.x+co*v,W); b.y=wrap(b.y+si*v,H);
      }

      if(this.ecology&&body.exposed)photosynthesis(this,b,season);
      else if(body.exposed) {
        const leaf=this.ocean?body.leaf:(body.role===PHOTO?.50:.065)*body.exposed;
        const amount=leaf*p.light*(.11+.89*p.stock)*cfg.sun/100*(1+.33*season);
        b.energy+=amount;
        p.stock=Math.max(0,p.stock-amount*(this.balanced?0.011:.016));
      }
      if(body.role===FORAGER||this.roaming&&body.counts[MOUTH]) {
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
      if(this.cycle&&t%EPOCH===0){
        const waste=b.minerals*.042;
        b.minerals-=waste;patches[index(b.x,b.y,NX)].detritus+=waste;
      }
      if(b.energy<=0 || b.age> b.body.life) {
        this.stats.deaths++;
        const p=this.patches[index(b.x,b.y,NX)];
        if(this.ecology)recycledBody(this,b,p);
        else if(p.items.length<5 && rng.next()<.55&&(!this.ocean||!solid(this,b.x,b.y,4))) p.items.push({x:b.x,y:b.y,rich:true});
      } else alive.push(b);
    }
    this.bugs=alive;
    const n=alive.length;
    if(this.climate&&cfg.reproduction!=='divide'&&t%DECISION===0)this.pairAdults();
    for(let i=0;i<n;i++) {
      const b=alive[i];
      if(this.ecology&&t%DECISION===0){
        if(b.trace.length>=16)b.trace.shift();
        b.trace.push([t,b.x,b.y,b.angle,Math.round(b.energy),b.window,b.kills,b.budget.omega,throttle(b.mind.output)]);
      }
      if(b.energy>=1.48*b.body.birth && b.age>130 && alive.length<this.limit &&
        (!this.neural||b.mind.output[4]>0)&&(!this.climate||
          (cfg.reproduction!=='cross'&&b.xy.mated!==t&&(cfg.reproduction==='divide'||t%DECISION===0)))) this.divide(b);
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
    if(this.climate)recordConditions(this);
    if(this.ecology)chronicle(this,counts,ranked);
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
          s.genome.genes.map(([q,r,t])=>[q,r,t]),...(s.donor?[s.donor]:[])]);
        this.species.delete(id);
      }
      if(this.ocean&&this.archive.length>ARCHIVE_LIMIT)this.archive.splice(0,this.archive.length-ARCHIVE_LIMIT);
    }
  }
  snapshot() {
    return {version:this.climate?6:this.ecology?5:this.balanced?4:this.ocean?3:this.neural?2:1,
      ...(this.competition?{competition:true}:{}),
      ...(this.metabolism?{metabolism:true}:{}),
      ...(this.roaming?{roaming:true}:{}),
      ...(this.organBalance?{organBalance:this.organBalance}:{}),
      ...(this.cycle?{cycle:true}:{}),
      ...(this.highPower?{highPower:true}:{}),
      ...(this.climate?{climateStart:this.climateStart,conditions:this.conditions,families:this.families}:{}),
      ...(this.ecology?{closed:this.closed,journal:this.journal,leaders:this.leaders,sightState:this.sightState}:{}),
      ...(this.ocean?{zones:this.zones}:this.neural&&this.baseline?{baseline:this.baseline}:{}),
      ...(this.scale===1?{}:{scale:this.scale}),seed:this.seed,settings:this.settings,tick:this.tick,phase:this.phase,
      rng:this.rng.state,lastId:this.lastId,lastSpecies:this.lastSpecies,stats:this.stats,
      history:this.history,timeline:this.timeline,interval:this.interval,species:[...this.species.values()],
      ...(this.archive?.length?{archive:this.archive}:{}),
      patches:this.patches.map(({stock,items,oxygen,algae,detritus})=>this.cycle?{stock,items,oxygen,algae,detritus}:this.climate?{stock,items,oxygen}:{stock,items}),
      bugs:this.bugs.map(({body,xy,prevX,prevY,prevA,...state})=>state)};
  }
  expand(scale) {
    if(!(this.roaming?OCEAN_SCALES:SCALES).includes(scale)||scale<=this.scale)throw Error('Выберите большую площадь мира');
    // Keep every resident and the old resource tiles at their exact coordinates.
    // Generate only the surrounding habitat, without advancing this world's RNG.
    const larger=new World(this.seed,{...this.settings,neural:this.neural,ocean:this.ocean,balanced:this.balanced,ecology:this.ecology,climate:this.climate,cycle:this.cycle,highPower:this.highPower,scale},0);
    const state=structuredClone(this.snapshot());
    if(this.ecology)state.closed=[];
    if(this.climate)state.conditions=[];
    const patches=larger.snapshot().patches;
    for(let i=0;i<state.patches.length;i++){
      patches[Math.floor(i/this.NX)*larger.NX+i%this.NX]=state.patches[i];
    }
    const next=World.restore({...state,scale,patches});
    if(this.ocean){
      for(const b of next.bugs)if(!place(next,b,true))throw Error('Не удалось расширить мир');
      for(const p of next.patches)p.items=p.items.filter(o=>{
        if(!solid(next,o.x,o.y,4))return true;
        if(next.cycle)p.detritus+=o.left??1;
        return false;
      });
      next.zones=[{epoch:next.epoch,pop:regions(next).map(r=>r.pop)}];
    }
    return next;
  }
  static restore(s) {
    validate(s);
    const w=new World(s.seed,{...s.settings,neural:s.version>=2,ocean:s.version>=3,balanced:s.version>=4,ecology:s.version>=5,climate:s.version===6,competition:!!s.competition,metabolism:!!s.metabolism,roaming:!!s.roaming,organBalance:s.organBalance??false,cycle:!!s.cycle,highPower:!!s.highPower,scale:s.scale??1},0);
    if(w.neural)w.baseline=s.baseline;
    for(const k of ['tick','phase','lastId','lastSpecies','stats','history']) w[k]=s[k];
    if(w.ecology){
      for(const k of ['closed','journal','leaders','sightState'])w[k]=s[k];
      indexRocks(w,w.reef.concat(w.closed.map(i=>w.gates[i])));
    }
    if(w.ocean){
      w.zones=s.zones;
      w.archive=s.archive||[];
      for(const p of w.patches)p.light=p.base*(w.settings.dayCycle?daylight(s.tick):1);
    }
    w.timeline=s.timeline||s.history.filter(h=>h.epoch%10===0);
    w.interval=s.interval||10;
    w.rng.state=s.rng;
    w.species=new Map(s.species.map(sp=>[sp.id,sp]));
    w.patches.forEach((p,i)=>{ p.stock=s.patches[i].stock; p.items=s.patches[i].items;
      if(w.cycle){p.algae=s.patches[i].algae;p.detritus=s.patches[i].detritus;} });
    if(w.climate){
      w.climateStart=s.climateStart;
      w.conditions=s.conditions;
      w.families=s.families;
      w.patches.forEach((p,i)=>p.oxygen=s.patches[i].oxygen);
      weather(w);
    }
    const bodies=new Map();
    w.bugs=s.bugs.map(b=>{
      const key=b.sp+':'+JSON.stringify(b.genome);
      if(!bodies.has(key)) bodies.set(key,w.buildBody(b.genome));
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
  for(const [id,parent,origin,peak,role,name,genes,donor] of world.archive||[]){
    const species={id,parent,origin,peak,role,name,genome:{genes,drive:1},...(donor?{donor}:{})};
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
const api={World,Random,DEFAULTS,SCALES,OCEAN_SCALES,founders,W,H,R,NX,NY,TILE,EPOCH,TAU,MAX_CELLS,TYPES,ROLES,lineages,
  LOCAL,adapt,events,propulsion,shoalAt,mineralBudget,
  SEASONS,QUARTER,YEAR,climatize,calendar,weather,recombine,compatible,MODES,RESOURCE_DEFAULTS,
  PHOTO,FORAGER,HUNTER,CORE,LEAF,MOUTH,FANG,FIN,EYE,SHELL,clamp,wrap,delta,light,index,
  connected,adjacent,build,founder,mutate,located,BRAIN,throttle,energyBudget,probe,reactions,
  DAY,BIOMES,RETINA_LABELS,OPTIC_COLORS,FOOD,STONE,daylight,regions,indexRocks,clearBody,solid};
if(typeof module!=='undefined') module.exports=api;
else {
  api.workerSource=()=>`(${lifeEngine.toString()})(self);`;
  root.Life=api;
}
})(globalThis);
