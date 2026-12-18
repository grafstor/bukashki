(function(){
'use strict';
const {W,H,R,TAU,MAX_CELLS,Random,CORE,FANG,LEAF,MOUTH,SHELL,EYE,FIN,wrap,delta,light,clamp}=Life;
const COLORS=['#8ace89','#91c0ff','#ff8c70'];
const options={contrast:.25,scale:1.02,tooth:.8,rim:.26,organs:1.06,tail:1.2,gape:1,stem:1};
const unit=t=>clamp(t,0,1);
const cellColors=Life.OPTIC_COLORS.slice(0,7);
const canvas=(w,h=w)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
function circle(ctx,x,y,r,fill,stroke,width=1) {
  ctx.beginPath(); ctx.arc(x,y,r,0,TAU);
  if(fill) {ctx.fillStyle=fill;ctx.fill();}
  if(stroke) {ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
}
function glow(ctx,x,y,r,color) {
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
  circle(ctx,x,y,r,g);
}
const functions=[
 'Центр тела. От него строится вся форма.',
 'Преобразует свет в энергию. Лучше работает на краю тела.',
 'При касании подбирает пищу. Чем дольше контакт, тем больше успевает съесть.',
 'Кусает добычу при контакте. Работает на поверхности тела.',
 'Увеличивает скорость движения и расход энергии.',
 'В океане видит первый объект на каждом луче. В старых мирах расширяет радиус обзора.',
 'Защищает от укусов себя и соседние клетки. Утяжеляет тело.'
];
const seafloor=[[9,76,73],[7,20,48],[38,34,65],[15,54,39],[8,43,69],[46,39,34]];
function seabed(c,w){
  // Blend a small periodic colour texture over the existing underwater grain.
  const {NX,NY}=w,map=canvas(NX+2,NY+2),g=map.getContext('2d');
  for(let y=-1;y<=NY;y++)for(let x=-1;x<=NX;x++){
    const p=w.patches[wrap(y,NY)*NX+wrap(x,NX)];
    const rgb=seafloor[p.zone].map(v=>Math.round(v*(.78+.42*p.base)));
    g.fillStyle='rgb('+rgb.join(',')+')';g.fillRect(x+1,y+1,1,1);
  }
  const ctx=c.getContext('2d'),rng=new Random('flora/'+w.seed);
  ctx.save();
  ctx.globalAlpha=.68;
  const step=W/NX;
  ctx.drawImage(map,-step,-step,W+step*2,H+step*2);
  ctx.globalAlpha=1;
  ctx.scale(1/w.scale,1/w.scale);
  for(let i=0;i<w.N;i++){
    const p=w.patches[i];
    if(p.zone!==3)continue;
    for(let k=0;k<4;k++){
      const x=(i%NX+rng.next())*96,y=(Math.floor(i/NX)+rng.next())*96;
      ctx.save();ctx.translate(x,y);ctx.rotate(rng.next()*TAU);
      for(let j=0;j<6;j++){
        const n=7+rng.next()*28;
        ctx.rotate(.58+rng.next());
        ctx.fillStyle=j%2?'#68b47221':'#79c98515';
        ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(-n*.34,-n*.57,2,-n);
        ctx.quadraticCurveTo(n*.16,-n*.43,0,0);ctx.fill();
      }
      ctx.restore();
    }
  }
  ctx.restore();
}
function terrain(phase,scale,world) {
  // Sample the whole light field on a fixed-size texture. A large world
  // must not allocate a 9216 × 6144 bitmap.
  const c=canvas(W,H),ctx=c.getContext('2d',{alpha:false});
  const data=ctx.createImageData(W,H),pixels=data.data, rng=new Random('plankton');
  const noise=Float32Array.from({length:192*128},()=>rng.signed());
  function field(x,y,step) {
    const w=W/step,h=H/step,x0=Math.floor(x/step),y0=Math.floor(y/step);
    const x1=(x0+1)%w,y1=(y0+1)%h;
    let u=x/step-x0,v=y/step-y0;
    u=u*u*(3-2*u);v=v*v*(3-2*v);
    return (1-v)*((1-u)*noise[x0+w*y0]+u*noise[x1+w*y0])
      +v*((1-u)*noise[x0+w*y1]+u*noise[x1+w*y1]);
  }
  const grid=[];
  for(let y=0;y<=H;y+=4) {
    const row=[];
    for(let x=0;x<=W;x+=4) row.push(light(x*scale,y*scale,phase,scale));
    grid.push(row);
  }
  for(let y=0,p=0;y<H;y++) for(let x=0;x<W;x++,p+=4) {
    const a=grid[y>>2],b=grid[(y>>2)+1],j=x>>2,u=(x%4)/4,v=(y%4)/4;
    const h=(a[j]*(1-u)+a[j+1]*u)*(1-v)+(b[j]*(1-u)+b[j+1]*u)*v;
    const n=field(x,y,192)*.57+field(x,y,96)*.26+field(x,y,48)*.12+field(x,y,24)*.05;
    const s=clamp(h+n*.13,0,1);
    const lit=options.contrast*s;
    const water=(.72+s*(1-s)*.9)*(.69+lit*.62+n*.33);
    const shine=lit**2.5, grain=rng.signed()*2.6;
    pixels[p]=4+water*5+shine*20+grain;
    pixels[p+1]=9+water*24+shine*40+grain;
    pixels[p+2]=13+water*19+shine*21+(1-s)*8+grain;
    pixels[p+3]=255;
  }
  ctx.putImageData(data,0,0);
  // Soft particles wrap with the periodic light field.
  for(let i=0;i<320;i++) {
    const x=rng.next()*W,y=rng.next()*H,r=2+rng.next()**2*40;
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    const tint=i%4?'#75dece':'#efd885';
    g.addColorStop(0,tint+'07');g.addColorStop(.63,tint+'0c');g.addColorStop(1,tint+'00');
    for(let dx=-W;dx<=W;dx+=W)for(let dy=-H;dy<=H;dy+=H){
      if(x+dx+r<0||x+dx-r>W||y+dy+r<0||y+dy-r>H)continue;
      ctx.save();ctx.translate(dx,dy);circle(ctx,x,y,r,g);ctx.restore();
    }
  }
  for(let i=0;i<6500;i++) {
    const x=rng.next()*W,y=rng.next()*H,r=.2+rng.next()**4*1.04;
    ctx.globalAlpha=.04+rng.next()*.15;
    const color=light(x*scale,y*scale,phase,scale)>.49?'#72fce3':'#a0baff';
    circle(ctx,x,y,r,color);
    if(i%8===0) glow(ctx,x,y,r*6,color+'55');
  }
  if(world.ocean)seabed(c,world);
  return c;
}

// A single density field supplies the edge, pigment and shading even where
// three cells meet. Accumulate only the area contributed by each cell.
function tissue(b){
  const pixels=2,margin=15;
  const left=Math.floor(Math.min(...b.cells.map(c=>c.x)))-margin;
  const top=Math.floor(Math.min(...b.cells.map(c=>c.y)))-margin;
  const w=Math.ceil(Math.max(...b.cells.map(c=>c.x)))+margin-left;
  const h=Math.ceil(Math.max(...b.cells.map(c=>c.y)))+margin-top;
  const can=canvas(w*pixels,h*pixels),ctx=can.getContext('2d');
  const img=ctx.createImageData(can.width,can.height),p=img.data;
  const field=new Float32Array(p.length),kernel=new Float32Array(can.width);
  const radius=9.9,spread=67,cutoff=28;
  for(const c of b.cells){
    const x=c.x-left,y=c.y-top;
    const x0=Math.max(0,Math.floor((x-cutoff)*pixels)),x1=Math.min(can.width,Math.ceil((x+cutoff)*pixels));
    const y0=Math.max(0,Math.floor((y-cutoff)*pixels)),y1=Math.min(can.height,Math.ceil((y+cutoff)*pixels));
    for(let i=x0;i<x1;i++)kernel[i]=Math.exp((radius*radius-((i+.5)/pixels-x)**2)/spread);
    for(let j=y0;j<y1;j++){
      const dy=(j+.5)/pixels-y,weight=Math.exp(-dy*dy/spread);
      for(let i=x0,k=4*(j*can.width+x0);i<x1;i++,k+=4){
        const d=weight*kernel[i];
        field[k]+=d;
        field[k+1]+=((i+.5)/pixels-x)*d;
        field[k+2]+=dy*d;
        if(c.t===CORE)field[k+3]+=d;
      }
    }
  }
  const rng=new Random('tissue'+b.id);
  const rgb=[[[127,210,137],[114,207,167],[162,205,119]],[[143,202,253],[134,163,253],[181,172,255]],[[255,137,80],[255,126,97],[254,157,86]]][b.role][b.id%3];
  const amber=[255,181,64];
  for(let k=0;k<p.length;k+=4){
    const sum=field[k];
    if(sum<.67)continue;
    const z=-Math.log(sum)*spread/(2*radius);
    const lit=unit(.5-(field[k+1]*.58+field[k+2]*.81)/(20*sum));
    const rim=Math.exp(-((z+.6)**2)/.34)*options.rim;
    const depth=Math.exp(-((z+2.7)**2)/5.8);
    const luminance=.17+.065*lit+.088*depth+rng.signed()*.028+rim*(.39+.32*lit);
    const edge=unit((1.28-z)/2.02),gold=field[k+3]/sum*.56;
    for(let i=0;i<3;i++)p[k+i]=(rgb[i]*(1-gold)+amber[i]*gold)*luminance+rim*(20+lit*31);
    p[k+3]=245*edge*edge*(3-2*edge);
  }
  ctx.putImageData(img,0,0);
  ctx.scale(pixels,pixels);ctx.translate(-left,-top);
  for(const c of b.cells){
    const tint=c.t===CORE?'#ffd27d':c.t===FANG?'#ffb07d':COLORS[b.role];
    glow(ctx,c.x,c.y,15,tint+'0b');
    for(let i=0;i<10;i++){
      const a=rng.next()*TAU,r=rng.next()**.48*6.6;
      circle(ctx,c.x+r*Math.cos(a),c.y+r*Math.sin(a),.12+rng.next()*.28,tint+'5c');
    }
  }
  return {can,left,top,w,h};
}
const dot=circle,halo=glow;
function ring(ctx,x,y,r,color,width){circle(ctx,x,y,r,null,color,width);}

function grad(g,x1,y1,x2,y2,...stops){
 const q=g.createLinearGradient(x1,y1,x2,y2);
 stops.forEach((s,i)=>q.addColorStop(i/(stops.length-1),s));return q;
}
function orb(g,x,y,r,...stops){
 const q=g.createRadialGradient(x-.32*r,y-.38*r,.02*r,x,y,r);
 stops.forEach((s,i)=>q.addColorStop(i/(stops.length-1),s));dot(g,x,y,r,q);
}
function curve(g,fill,edge,width,start,...lines){
 g.beginPath();g.moveTo(...start);
 for(const seg of lines){
   if(seg.length===2)g.lineTo(...seg);
   else if(seg.length===4)g.quadraticCurveTo(...seg);
   else g.bezierCurveTo(...seg);
 }
 if(fill){g.closePath();g.fillStyle=fill;g.fill();}
 if(edge){g.lineWidth=width;g.strokeStyle=edge;g.stroke();}
}
function ellipse(g,x,y,rx,ry,angle,color){
 g.beginPath();g.ellipse(x,y,rx,ry,angle,0,TAU);g.fillStyle=color;g.fill();
}
function nucleus(g){
 halo(g,0,0,10,'#ffc251c5');
 orb(g,0,0,6.65,'#fff2a1','#ffbc39','#c5710a','#814115');
 ring(g,0,0,6.5,'#ffec93',.72);
 ring(g,0,0,5.25,'#ffe899a8',.36);
 for(const [x,y,r] of [[-1.6,-1.2,2.4],[2.5,-.4,1.56],[.1,2.56,1.54]]){
   orb(g,x,y,r,'#fffce2','#ffec80','#ffb229');
 }
 curve(g,null,'#fffada',.64,[-5.7,-2.5],[-4.8,-4.7,-3.3,-5.27,-1.8,-5.8]);
}
const offset=(p,a,d,n=0)=>({x:p.x+d*Math.cos(a)-n*Math.sin(a),y:p.y+d*Math.sin(a)+n*Math.cos(a)});
const angle=(p,q)=>Math.atan2(q.y-p.y,q.x-p.x);
function grow(b){
 if(!b.cells.some(p=>p.t===LEAF))return;
 // Branches follow occupied neighbours, even around a bend or a gap.
 const core=b.cells[0];
 const order=[core],depth=new Map([[core,0]]),parent=new Map(),children=new Map();
 for(const p of order){
   for(const q of b.cells){
     if(depth.has(q)||Math.hypot(p.x-q.x,p.y-q.y)>(2*R+.2))continue;
     depth.set(q,depth.get(p)+1);
     order.push(q);
   }
 }
 for(const p of order.slice(1).reverse()){
   if(p.t!==LEAF&&!children.has(p))continue;
   const candidates=order.filter(q=>depth.get(q)===depth.get(p)-1&&Math.hypot(p.x-q.x,p.y-q.y)<(2*R+.2));
   const cost=q=>(q.t>1?10:0)+Math.abs(Math.sin(angle(core,p)-angle(q,p)))+(children.has(q)?.2:0);
   const prev=candidates.sort((a,b)=>cost(a)-cost(b))[0];
   parent.set(p,prev);
   if(!children.has(prev))children.set(prev,[]);
   children.get(prev).push(p);
 }
 b.stems=[];
 const nodes=new Map([[core,core]]);
 for(const p of order){
   const prev=parent.get(p);
   if(!prev)continue;
   const a=angle(prev,p),start=nodes.get(prev),d=depth.get(p);
   let node=p;
   if(p.t===LEAF){
     // An interior leaf fans out to the free side, leaving its stem a lane.
     let crowd=0;
     for(const q of b.cells){
       if(q===prev||q===p||Math.hypot(p.x-q.x,p.y-q.y)>(2*R+.2))continue;
       crowd+=Math.sin(angle(p,q)-a)*(parent.get(q)===p?3:1);
     }
     const side=Math.abs(crowd)<.05?(d%2?1:-1):-Math.sign(crowd);
     p.flank=children.has(p)?side:0;
     p.axis=a;
     const n=p.flank?-2.25*side:prev.flank?-2.4*prev.flank:1.1*side;
     node=offset(p,a,-7.55,n);
     p.blade=offset(p,a,p.flank?-.4:.2,p.flank*1.72);
     p.dir=angle(node,p.blade);
     p.flip=p.flank||-Math.sign(n);
   }
   nodes.set(p,node);
   const dist=Math.hypot(node.x-start.x,node.y-start.y);
   const c1=prev.flank?offset(prev,prev.axis,-1,-5.7*prev.flank):offset(start,angle(start,node),dist*.38);
   const c2=prev.flank?offset(prev,a,4.6,-5.6*prev.flank):offset(node,a,-dist*.28);
   const trunk=children.has(p);
   b.stems.push({start,c1,c2,end:node,d,span:1,width:trunk?2.54:1.94});
   if(p.blade){
     const end=p.blade;
     b.stems.push({start:node,c1:offset(node,p.dir,2.3),c2:offset(end,p.dir,-3),end,d:d+.46,span:.46,width:1.58});
   }
 }
 b.levels=Math.max(...b.stems.map(e=>e.d));
}
function stems(g,b,focus,time){
 if(!b.stems)return;
 g.save();
 g.globalAlpha*=focus<0||focus===LEAF?1:focus===CORE?.68:.22;
 const size=options.stem*options.organs;
 for(const [color,k] of [['#15492e',1.25],['#65ad52',1],['#b6d980',.39]]){
   for(const {start,c1,c2,end,width} of b.stems){
     curve(g,null,color,width*size*k,[start.x,start.y],[c1.x,c1.y,c2.x,c2.y,end.x,end.y]);
   }
 }
 if(focus===LEAF&&time>0&&time<1){
   for(const {start,c1,c2,end,d,span} of b.stems){
     const t=1+((1-time)*(b.levels+.38)-d)/span;
     if(t<=0||t>=1)continue;
     const at=k=>start[k]*(1-t)**3+3*c1[k]*t*(1-t)**2+3*c2[k]*t*t*(1-t)+end[k]*t**3;
     const x=at('x'),y=at('y');
     halo(g,x,y,5.3,'#d5ff62df');
     dot(g,x,y,.96,'#ffffcd');
   }
 }
 g.restore();
}
function leaf(g,p,time){
 g.scale(1,p.flip||1);
 const glow=Math.sin(Math.PI*unit(time*2.85))**2;
 halo(g,0,0,8.5,'#63c67243');
 if(!p.blade){
   curve(g,null,'#81bd56',1.18,[-9.5,1.4],[-8,.24,-6,0,-4,0]);
   curve(g,null,'#bfdb88',.42,[-9.5,1.4],[-8,.24,-6,0,-4,0]);
 }
 curve(g,grad(g,-1,-4.8,1,5,'#bcd980','#91cf64','#41a65e','#16734b'),grad(g,0,-4,0,4,'#b1d57f7a','#57a34a','#296f47'),.28,
   [-5.47,0],[-4.67,-5.8,1.36,-6.47,7.7,.82],[2.67,4.92,-3.96,6.54,-5.47,0]);
 curve(g,grad(g,-4,3,7,0,'#30975a','#63b751','#8cc767'),null,0,
   [-5.36,0],[-1.42,.09,1.86,-1.22,7.58,.81],[2.5,4.76,-3.9,6.32,-5.36,0]);
 for(const [x,y,h] of [[-3.38,-.1,2.72],[-1.02,-.25,3.22],[1.51,-.37,2.54]]){
   curve(g,null,'#d7ecad91',.32,[x,y],[x+1.18,y-.48,x+1.95,y-h]);
   curve(g,null,'#c1e39e8f',.32,[x,y],[x+1.05,y+.62,x+2.67,y+h]);
 }
 curve(g,grad(g,-5,0,7,0,'#bbd584','#d9e8af','#c5e19a'),null,0,
   [-5.62,-.43],[-1.4,-.49,2.62,-1.32,7.65,.82],[2.71,-.34,-1.56,.36,-5.62,.45]);
 if(glow>0){
   g.globalAlpha*=glow;
   halo(g,1,0,8.5,'#ffffa794');
 }
}
function mouth(g,p,time){
 const ease=t=>{t=unit(t);return t*t*(3-2*t)};
 const inhale=ease(time/.4)-ease((time-.48)/.2);
 const swallow=ease((time-.53)/.16)-ease((time-.72)/.28);
 const open=options.gape*(1+.17*inhale)*(1-.91*swallow);
 const top=-3.68*open,base=3.78*open,corner=.96*open;
 const tilt=.105*Math.sin(p.x);
 g.save();
 g.rotate(tilt);
 g.scale(1-.065*inhale,1);
 const upper=[[-7.1,corner],[-5.58,corner,-5.34,top-.48,0,top],[5.34,top-.48,5.58,corner,7.1,corner]];
 const lower=[[7.1,corner],[5.45,corner,5.02,base,0,base],[-5.02,base,-5.45,corner,-7.1,corner]];
 g.save();
 curve(g,grad(g,0,top,0,base,'#391322','#130c1b','#240c1b','#812534'),null,0,...upper,...lower);
 g.clip();
 ellipse(g,-.24,base+.24,3.86,1.68*open,-.04,grad(g,0,base-1.6*open,0,base,'#ff887d','#c63749','#812639'));
 g.restore();
 curve(g,grad(g,0,top-1.9,0,corner,'#ffc4a5','#ff796d','#d3454b','#982b40'),null,0,
  ...upper,[6.66,top+1.94,3.08,top-3.19,0,top-1.56],[-3.08,top-3.19,-6.66,top+1.94,-7.1,corner]);
 curve(g,grad(g,0,corner,0,base+2.03,'#a53142','#e45357','#ff8e7c','#dc4d55'),null,0,
  ...lower,[-6.59,base+1.03,-3.17,base+2.03,0,base+2.03],[3.17,base+2.03,6.59,base+1.03,7.1,corner]);
 curve(g,null,'#ffddbd',.46,[-4.32,top-.75],[-3.43,top-1.55,-2.25,top-1.73,-1.48,top-1.49]);
 curve(g,null,'#ffe6c4da',.44,[-3.4,base+.45],[-2.41,base+1,-1.05,base+1.1,.14,base+1.05]);
 g.restore();
 if(time>0&&time<.63){
   const distance=(p.distance??16)*(1-ease((time-.07)/.48));
   const r=1.48*ease(time/.11)*(1-ease((time-.46)/.17));
   const x=distance*Math.cos(p.dir),y=distance*Math.sin(p.dir);
   halo(g,x,y,r*3.35,'#ffc45385');
   orb(g,x,y,r,'#fffadc','#ffdd8a','#f7a43c');
 }
}
function tooth(g,p,motion){
 g.rotate(p.dir);
 g.scale(1,p.bend);
 orb(g,0,0,8,'#fd8f5a','#c3382c','#7d1b20','#45121c');
 ellipse(g,.35,.2,6.54,7.36,0,'#450f18');
 g.rotate(-.07+motion*.23);
 const extend=p.reach*options.tooth;
 g.scale(extend*(1+motion*.05),1);
 const bend=13.6*Math.min(1,extend);
 const tip=[33,bend];
 const outline=[
   [-4,-5.24],[4,-9.6,25,-12.1,...tip],
   [29,bend-5.3,25.9,5.38,21.5,4.07],
   [21.72,5.3],[19.25,3.83],[16.4,3.52],[16.75,5.07],
   [13.7,3.7],[10.8,4.18],[11.3,5.85],[8.46,4.73],
   [3.25,5.63,-1.47,7.7,-4.21,5.28],[-6.5,1.3,-5.68,-2.61,-4,-5.24]];
 curve(g,grad(g,0,-8,0,8,'#875544','#e6b987','#fff5cd','#aa674c','#673128'),
       '#3e151b',.48,...outline);
 g.save();
 g.clip();
 curve(g,grad(g,1,-1,30,7,'#c17d54','#fff4d6','#fffbe7','#d6e2d5','#fcffff'),null,0,
       [-1,-5.58],[11,-10.05,25.1,-7.16,...tip],
       [23,1.3,13,-.78,-.9,4.27]);
 curve(g,grad(g,0,-5,28,5,'#77342996','#c68f5f8c','#dbceab29'),null,0,
       [-2,-.44],[8,-6.15,23,-4.14,...tip],[25.41,2.4,16,-3.66,-2,3.17]);
 curve(g,null,'#fffde6e8',.52,[.15,-3.22],[11.4,-8.32,25.1,-4.5,31.75,bend-2.94]);
 curve(g,null,'#d7ad775f',.36,[1.52,1.1],[12.9,-3.9,24.5,.9,31,bend-2.63]);
 curve(g,null,'#ffffefd9',.48,[3.2,3.34],[16.28,-.85,26.06,2.96,32.7,bend-.45]);
 for(let j=0;j<4;j++){
   const x=-1.42+j*1.41;
   curve(g,null,'#5b222524',.35,[x,4.06-j*.4],[x-1.6,.6,x-.28,-4.1-j*.5]);
 }
 g.restore();
 curve(g,grad(g,-6,-5,0,6,'#ed7052','#a03630','#6b1b22','#af392f'),null,0,
   [-4,-5.48],[-2.08,-6.64,.07,-7.07,2.64,-7.18],[-.21,-4.28,-1.84,2.25,1.7,6.46],[-7.83,6.91,-8.77,-1.39,-4,-5.48]);
 curve(g,null,'#ffb084a8',.61,[2.16,-6.96],[-.25,-3.47,-1.56,1.52,1.22,5.92]);
}
function filament(p,time){
 const length=33*p.reach*options.tail;
 const count=32;
 const arc=Math.min(length/32,1);
 const path=[];
 for(let i=0;i<=count;i++){
   const t=i/count;
   const amp=(2.8+3.45*t)*arc;
   const y=amp*Math.sin(6.7*t+.4+time)*(1-Math.exp(-19*t*t));
   const w=.11+1.94*(1-t)**1.16+1.85*Math.exp(-((t*length/4.33)**2));
   path.push({x:-1.9+(length+3.45)*t,y,w});
 }
 return path;
}
function flagellum(g,p,time){
 g.rotate(p.dir);g.scale(1,p.bend);
 const path=filament(p,time);
 const top=[],bottom=[],light=[];
 for(let j=0;j<path.length;j++){
   const a=path[Math.max(0,j-1)],b=path[Math.min(path.length-1,j+1)];
   const {x,y,w}=path[j];
   const len=Math.hypot(b.x-a.x,b.y-a.y);
   const nx=(a.y-b.y)/len,ny=(b.x-a.x)/len;
   top.push([x-w*nx,y-w*ny]);bottom.push([x+w*nx,y+w*ny]);
   light.push([x-.48*w*nx,y-.48*w*ny]);
 }
 const end=path.at(-1).x;
 halo(g,-1.27,0,8.5,'#028fa6ac');
 orb(g,-1.53,0,6.14,'#5cdace','#168f9c','#09556e','#053948');
 curve(g,grad(g,-6,0,end,0,'#96ffe5','#32c6c6','#62d5ed','#96e9f5','#99cce1'),null,0,
   ...top,...bottom.reverse(),[-7.38,3.8,-7.38,-3.8,...top[0]]);
 curve(g,null,grad(g,0,0,end,0,'#b7fff1','#dbfeffbd','#baffff00'),.46,...light);
 curve(g,null,'#e1fff6db',.61,[-5.03,.31],[-5.11,-1.66,-3.6,-2.61,-2.21,-2.71]);
 ellipse(g,-2.77,.27,1.53,1.83,-.25,'#0e8f976e');
}
function eye(g,p,motion){
 const dx=Math.cos(p.dir)*1.02,dy=Math.sin(p.dir)*1.02;
 g.scale(1,1-motion*.77);
 orb(g,0,0,6.82,'#fafffa','#f6fbf7','#badce1','#547f98');
 orb(g,dx,dy,5.57,'#8de7f2','#409ab6','#1b496a','#122032');
 dot(g,dx+.1,dy-.1,4.18,'#071424');
 dot(g,dx-1.48,dy-1.9,1.5,'#ffffff');
 dot(g,dx+1.49,dy+1.31,.67,'#bef7ff');
}
function shell(g,p){
 g.rotate(p.dir+Math.PI/2);
 const border=[[-7.15,-3.8],[0,-7.45],[7.15,-3.8],[6.68,2.35],[3.01,6],[0,7.7],[-3.01,6],[-6.68,2.35]];
 curve(g,grad(g,0,-7,0,8,'#e6f4f3','#a9c5cd','#4f7d97','#bfd8ec'),'#233e56',.69,...border);
 const panels=['#bed2dc','#f0f7f5','#7793ab','#4a627d','#7191ac','#536f88','#7f9db5','#99b9c9'];
 for(let i=0;i<border.length;i++)curve(g,panels[i],null,0,[0,0],border[i],border[(i+1)%border.length]);
 curve(g,grad(g,0,-6,0,6,'#557383','#233c53','#567088'),'#d2e7ec',.54,
   [-5.59,-2.85],[0,-5.54],[5.59,-2.85],[5.25,1.1],[0,5.49],[-5.25,1.1]);
 for(const y of [2.7,-.15,-3.12]){
   const w=y===2.7?3.11:5.09;
   curve(g,grad(g,0,y-1.52,0,y+1.98,'#a9c6d6','#6d8fa8','#425e7a'),null,0,
    [-w,y],[0,y-2.2],[w,y],[w*.77,y+1.11],[0,y+2.52],[-w*.77,y+1.11]);
   curve(g,null,'#dcf7ffbc',.41,[-w,y],[0,y-2.2],[w,y]);
 }
}
const organs=[nucleus,leaf,mouth,tooth,flagellum,eye,shell];
function orient(b){
 const back=Math.PI;
 for(let i=0;i<b.cells.length;i++){
   const p=b.cells[i],near=b.cells.filter(c=>c!==p&&Math.hypot(c.x-p.x,c.y-p.y)<(2*R+.2));
   p.dir=Math.atan2(p.y,p.x);
   p.bend=Math.sin(p.dir)>0?-1:1;
   p.reach=1;
   if(p.t!==FANG&&p.t!==FIN&&p.t!==SHELL)continue;
   const prefer=p.t===FIN?back:p.t===FANG?0:p.dir;
   const angles=near.map(c=>Math.atan2(c.y-p.y,c.x-p.x)).sort((a,b)=>a-b);
   let score=-1e9;
   for(let j=0;j<angles.length;j++){
     const span=(j+1===angles.length?angles[0]+TAU:angles[j+1])-angles[j];
     const center=angles[j]+span/2;
     const offset=Math.atan2(Math.sin(prefer-center),Math.cos(prefer-center));
     const max=Math.max(0,span/2-1.14);
     const dir=center+Math.max(-max,Math.min(max,offset*.76));
     const v=span+Math.cos(dir-prefer)*.88+Math.cos(dir-Math.atan2(p.y,p.x))*.42;
     if(v>score){p.dir=dir;score=v;}
   }
   if(p.t===FIN){
     p.reach=near.length===1?1.19:near.length===2?.87:near.length>=5?.26:.67;
     p.lag=.61*Math.sin(i*1.52);
     p.dir+=.098*Math.cos(i*1.28);
   }
   if(p.t===FANG){
     const forward=q=>q.x;
     const side=q=>q.y;
     const behind=b.cells.some(q=>q.t===FANG&&side(q)*side(p)>0&&forward(q)>forward(p)+4);
     p.bend=Math.sin(p.dir)<0?1:-1;
     if(!behind&&Math.cos(p.dir)>.8){
       const sign=Math.sign(side(p))||1;
       p.dir=sign*.16;
       p.bend=-sign;
       p.reach=1.03;
     }else p.reach=behind?.61:.82;
     if(near.length>=5)p.reach=.31;
   }
   if(p.axis!=null)p.dir=p.axis;
 }
}

// Genome geometry is shared by offspring. Keep all rendering state out of saves.
const forms=new WeakMap();
function anatomy(b){
  let form=forms.get(b.body);
  if(!form){
    form={id:b.sp,role:b.body.role,cells:b.body.cells.map(c=>({...c}))};
    orient(form);
    for(const eye of b.body.eyes||[])form.cells[eye.cell].dir=eye.dir;
    grow(form);
    forms.set(b.body,form);
  }
  return form;
}

const sx=[1.16,1.075,1.23,1,1,1.18,1.11],sy=[1.16,1.32,1.38,1,1,1.18,1.11];
const sprites=new Map();
const frames=64;
function tailPhase(p,t,id){
  const phase=t===null?0:p.lag+.83*id-.29*t;
  return (Math.round(phase*frames/TAU)%frames+frames)%frames;
}
function biteMotion(b,focus,progress){
  const demo=focus===FANG?Math.sin(Math.PI*progress)**2:0;
  return b.flash>0?Math.max(demo,Math.sin(Math.PI*b.flash/6)**2):demo;
}
// Reuse small high-resolution organ drawings at every zoom. The tail has
// a finite set of phases and lengths, independent of the number of animals.
function stamp(ctx,t,reach=1,frame=0){
  const key=t+':'+reach+':'+frame;
  const w=t===FIN?64:t===FANG?42:22;
  const h=t===FANG?30:22;
  let c=sprites.get(key);
  if(!c){
    const res=t===FIN?3:5;
    c=canvas(res*w,res*h);
    const g=c.getContext('2d');
    g.scale(res,res);g.translate(11,h/2);
    g.lineJoin=g.lineCap='round';
    organs[t](g,{x:0,dir:0,bend:1,flip:1,blade:true,reach},frame*TAU/frames);
    sprites.set(key,c);
  }
  ctx.drawImage(c,-11,-h/2,w,h);
}
function organ(ctx,p,a,motion,t,id,meal){
  const type=p.t;
  ctx.scale(options.organs,options.organs);
  if(type===LEAF)ctx.rotate(p.dir);
  if(type===EYE||type===MOUTH)ctx.rotate(-a);
  ctx.scale(sx[type],sy[type]);
  if(type===FIN){
    ctx.rotate(p.dir);ctx.scale(1,p.bend);
    stamp(ctx,FIN,p.reach,tailPhase(p,t,id));
  }else if(type===EYE){
    eye(ctx,{dir:p.dir+a},motion);
  }else if(type===MOUTH){
    if(meal||motion)mouth(ctx,meal||{x:p.x,dir:p.dir+a},meal?meal.progress:motion);
    else {ctx.rotate(.105*Math.sin(p.x));stamp(ctx,MOUTH);}
  }else if(motion){
    organs[type](ctx,p,motion);
  }else {
    if(type===FANG){ctx.rotate(p.dir);ctx.scale(1,p.bend);}
    if(type===SHELL)ctx.rotate(p.dir);
    if(type===LEAF)ctx.scale(1,p.flip);
    stamp(ctx,type,p.reach);
  }
}
function drawBug(ctx,b,t,a,focus=-1,progress=0,meal=null){
  const form=anatomy(b);
  ctx.save();
  ctx.rotate(a);ctx.scale(options.scale,options.scale);
  ctx.lineJoin=ctx.lineCap='round';
  const alpha=ctx.globalAlpha;
  if(focus>=0&&!b.body.counts[focus])ctx.globalAlpha*=.2;
  const {can,left,top,w,h}=form.skin??=tissue(form);
  ctx.drawImage(can,left,top,w,h);
  stems(ctx,form,focus,progress);
  for(let i=0;i<form.cells.length;i++){
    const p=form.cells[i],center=p.blade||p,active=p.t===focus;
    const linked=focus===LEAF&&p.t===CORE&&form.stems;
    ctx.save();ctx.translate(center.x,center.y);
    ctx.globalAlpha=alpha*(focus<0||active?1:linked?.84:.2);
    if(active)halo(ctx,0,0,15,cellColors[focus]+'66');
    if(linked&&progress>.68&&progress<1){
      halo(ctx,0,0,15,'#edff8762');
    }
    let motion=active?(focus===LEAF||focus===MOUTH?progress:Math.sin(Math.PI*progress)**2):0;
    if(t!==null&&p.t===FANG)motion=biteMotion(b,focus,progress);
    organ(ctx,p,a,motion,t,b.id,meal?.i===i?meal:null);
    if(b.repair?.[i]){
      circle(ctx,0,0,R*.89,'#291825bf','#ff9376',.8);
      ctx.strokeStyle='#ffbea0';ctx.lineWidth=1.6;
      ctx.beginPath();ctx.moveTo(-2.2,-4);ctx.lineTo(1,-.8);ctx.lineTo(-1,1);ctx.lineTo(2.4,4);ctx.stroke();
    }else if(b.window&&p.t===FANG){
      circle(ctx,0,0,R*.94,null,'#ffb58ec4',1.25);
    }
    ctx.restore();
  }
  if(t!==null&&b.flash>0&&focus<0)glow(ctx,0,0,b.body.radius,'#fffed538');
  ctx.restore();
}

// Sample the same projections for picking and for fitting full portraits.
function extensions(p,t,id,point,bite=0){
  const scale=options.organs;
  function pose(x,y,r,dir){
    const co=Math.cos(dir),si=Math.sin(dir);
    point(p.x+scale*(x*co-p.bend*y*si),p.y+scale*(x*si+p.bend*y*co),r*scale);
  }
  if(p.t===FIN){
    for(const {x,y,w} of filament(p,tailPhase(p,t,id)*TAU/frames)){
      if(x>6)pose(x,y,w+.6,p.dir);
    }
  }else if(p.t===FANG){
    const length=p.reach*options.tooth;
    for(let i=6;i<=32;i++){
      const q=i/32;
      pose(33*length*(1+.05*bite)*q,13.6*length*q**6.3-1.6*Math.sin(Math.PI*q),1+5.25*(1-q*q),p.dir+(-.07+.23*bite)*p.bend);
    }
  }
}
function thumbnail(c,b,scale=.85,labels=false,highlight=-1,markers=null){
  if(!c)return;
  const ctx=c.getContext('2d'),a=-.36,co=Math.cos(a),si=Math.sin(a);
  ctx.clearRect(0,0,c.width,c.height);
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  function include(x,y,r){
    const u=x*co-y*si,v=x*si+y*co;
    minX=Math.min(minX,u-r);minY=Math.min(minY,v-r);
    maxX=Math.max(maxX,u+r);maxY=Math.max(maxY,v+r);
  }
  for(const p of anatomy(b).cells){
    include(p.x,p.y,R+3);
    extensions(p,null,b.id,include);
  }
  const z=Math.min(c.width/(maxX-minX),c.height/(maxY-minY))*scale;
  ctx.save();
  ctx.translate(c.width/2-z*(minX+maxX)/2,c.height/2-z*(minY+maxY)/2);
  ctx.scale(z/options.scale,z/options.scale);
  drawBug(ctx,b,null,a,labels?highlight:-1);
  if(markers){
    ctx.rotate(a);ctx.scale(options.scale,options.scale);
    for(const [i,p] of anatomy(b).cells.entries()){
      if(!markers[i])continue;
      const {x,y}=p.blade||p;
      circle(ctx,x+3.6,y+5,2.7,markers[i],'#07222b',.85);
    }
  }
  ctx.restore();
}
function distant(ctx,b,a){
  const form=anatomy(b);
  if(!form.small){
    const size=Math.ceil(b.body.radius+5);
    const img=canvas(size),g=img.getContext('2d');
    g.translate(size/2,size/2);
    g.scale(.5,.5);
    for(const c of form.cells)circle(g,c.x,c.y,R+1,COLORS[b.body.role]);
    circle(g,form.cells[0].x,form.cells[0].y,R,'#ffd57b');
    form.small=img;
  }
  const r=form.small.width;
  ctx.rotate(a);ctx.drawImage(form.small,-r,-r,r*2,r*2);
}

// The legend, inspector and help show the same anatomy as the map.
const symbols=organs.map((paint,t)=>{
  const c=canvas(128),ctx=c.getContext('2d');
  const p={t,x:0,dir:[0,-.87,0,.37,.22,-.12,-Math.PI/2][t],reach:t===FIN?.72:.85,bend:1};
  const scale=t===FANG?3.7:t===FIN?3.05:6;
  ctx.translate(t===FANG?40:t===FIN?30:64,t===FANG?39:64);
  ctx.scale(scale*sx[t],scale*sy[t]);
  ctx.lineCap=ctx.lineJoin='round';
  if(t===LEAF)ctx.rotate(p.dir);
  paint(ctx,p,0);
  return '<img class="organ" alt="" src="'+c.toDataURL()+'">';
});
const symbol=t=>symbols[t];
function fleck(fill) {
  const c=canvas(48),g=c.getContext('2d');
  glow(g,24,24,24,fill+'68');circle(g,24,24,4.4,fill);
  circle(g,23,23,2,'#fffff5');
  return c;
}
function sprig(){
  const c=canvas(48),g=c.getContext('2d');
  glow(g,24,24,24,'#65e89461');
  g.translate(24,28);
  for(const a of [-.98,.71,-.15]){
    g.save();g.rotate(a);g.beginPath();g.ellipse(0,-6,3.8,8,0,0,TAU);
    g.fillStyle=a===-.15?'#b7ee85':'#57cf84';g.fill();g.restore();
  }
  circle(g,0,0,2.4,'#eafa99');
  return c;
}
// The outer rim matches the same circular collider used by the eyes.
const stones=[];
function stone(id){
  if(stones[id])return stones[id];
  const img=canvas(256),g=img.getContext('2d'),rng=new Random('rock'+id);
  g.translate(128,128);
  const c=g.createLinearGradient(-40,-99,40,90);
  c.addColorStop(0,'#556a79');c.addColorStop(.33,'#354759');c.addColorStop(1,'#192639');
  circle(g,0,8,105,'#02142270');
  circle(g,0,0,99,c,'#8396ab87',2);
  g.save();g.clip();
  // Irregular strata and small colonies encrusting the upper edge.
  for(let i=0;i<5;i++){
    g.fillStyle=['#17243450','#17233680','#1a26395e','#61748b23','#13233344'][i];
    g.beginPath();
    for(let j=0;j<20;j++){
      const a=TAU*j/20,r=93-i*13+rng.signed()*7;
      g.lineTo(Math.cos(a)*r,Math.sin(a)*r+9);
    }
    g.closePath();g.fill();
    g.strokeStyle='#97adbd27';g.lineWidth=1.6;g.stroke();
  }
  for(let j=0;j<200;j++){
    const a=TAU*rng.next(),r=rng.next()**.5*100;
    circle(g,Math.cos(a)*r,Math.sin(a)*r,.6+rng.next()**4*4,j%3?'#9db9cf23':'#07162664');
  }
  for(let j=0;j<4;j++){
    const a=rng.next()*TAU,r=69+rng.next()*22;
    const x=Math.cos(a)*r,y=Math.sin(a)*r;
    for(let i=0;i<18;i++){
      const u=x+rng.signed()*16,v=y+rng.signed()*15;
      circle(g,u,v,1+rng.next()*4,j%2?'#68a59480':'#9e7ea48c');
      circle(g,u,v-.9,1.15,'#c2fff057');
    }
  }
  g.restore();
  return stones[id]=img;
}
// Coordinates are already local to one wrapped copy of the map.
function* visibleTiles(w,x0,y0,x1,y1,pad){
  const left=Math.max(0,Math.floor((x0-pad)/Life.TILE));
  const top=Math.max(0,Math.floor((y0-pad)/Life.TILE));
  const right=Math.min(w.NX-1,Math.floor((x1+pad)/Life.TILE));
  const bottom=Math.min(w.NY-1,Math.floor((y1+pad)/Life.TILE));
  for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++)yield y*w.NX+x;
}
function drawReefs(scene,x0,y0,x1,y1,t){
  const {world:w,ctx,zoom:z}=scene;
  for(let i=0;i<w.rocks.length;i++){
    const {x,y,r}=w.rocks[i];
    if(x<x0-92||x>x1+92||y<y0-92||y>y1+92)continue;
    const a=r*1.28;
    ctx.drawImage(stone(i%16),x-a,y-a,2*a,2*a);
  }
  if(!w.settings.currents||!scene.layers.flow)return;
  ctx.lineWidth=1.15/z;ctx.lineCap='round';
  for(const i of visibleTiles(w,x0,y0,x1,y1,80)){
    const p=w.patches[i],v=p.dx*p.dx+p.dy*p.dy;
    if(v<.09)continue;
    const x=(i%w.NX+.5)*96,y=(Math.floor(i/w.NX)+.5)*96;
    if(x<x0-80||x>x1+80||y<y0-80||y>y1+80)continue;
    const u=(i*.618+t/125)%1;
    ctx.save();ctx.translate(x+p.dx*(u-.5)*95,y+p.dy*(u-.5)*95);
    ctx.rotate(Math.atan2(p.dy,p.dx));ctx.globalAlpha=(.15+.28*v)*Math.sin(u*Math.PI);
    ctx.strokeStyle='#a1e4ff';
    ctx.beginPath();ctx.moveTo(-17*v,0);ctx.lineTo(9,0);
    ctx.moveTo(5,-3);ctx.lineTo(9,0);ctx.lineTo(5,3);ctx.stroke();ctx.restore();
  }
}
function drawSight(ctx,b,{retina,eyeNumber,rayNumber},z){
  for(const [i,{eye,rays,range}] of retina.entries()){
    const x=b.xy[2*eye.cell],y=b.xy[2*eye.cell+1];
    ctx.save();ctx.translate(x,y);
    if(i!==eyeNumber)ctx.globalAlpha*=.28;
    ctx.beginPath();ctx.moveTo(0,0);
    for(const r of rays)ctx.lineTo(r.x*r.d,r.y*r.d);
    ctx.closePath();
    const fog=ctx.createRadialGradient(0,0,0,0,0,range);
    fog.addColorStop(0,'#8effdc4b');fog.addColorStop(1,'#85f3df07');
    ctx.fillStyle=fog;ctx.fill();
    for(const [j,r] of rays.entries()){
      const color=r.own?'#b4babf':Life.OPTIC_COLORS[r.type];
      const active=i===eyeNumber&&j===rayNumber;
      ctx.lineWidth=(active?2.6:color?1.6:1)/z;
      ctx.strokeStyle=active?'#fff':color?color+'ca':'#96f7e868';
      ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(r.x*r.d,r.y*r.d);ctx.stroke();
      circle(ctx,r.x*r.d,r.y*r.d,(color?3:1.75)/z,color||'#b9ffee93',color?'#071421':null,1/z);
      if(active)circle(ctx,r.x*r.d,r.y*r.d,6/z,null,'#fff',1.5/z);
    }
    ctx.restore();
  }
}

// Pad the field with the opposite edges so canvas interpolation across
// the seam has the exact same neighbours as the simulation.
const reservoirs=[
  ['dissolved','Минералы','#63ccdc'],['algae','Водоросли','#93df84'],
  ['plankton','Планктон','#ffcf75'],['animals','Букашки','#9baefb'],
  ['carrion','Останки','#ff956e'],['detritus','Детрит','#c599ca']
];
function tileMass(p,key){
  if(key==='stock'||key==='detritus')return p[key];
  let n=key==='algae'?p.algae:0;
  for(const o of p.items){
    if(key==='forage'||key===(o.rich?'carrion':o.alga?'algae':'plankton'))n+=o.left??1;
  }
  return n;
}
const waterColors={
  algae:[[9,27,42],[13,62,69],[17,105,73],[85,172,78],[186,244,133]],
  carrion:[[12,27,51],[65,43,78],[154,61,72],[221,106,65],[255,201,146]],
  detritus:[[12,27,51],[54,40,74],[108,68,124],[169,111,161],[247,190,204]],
  stock:[[82,41,54],[90,69,67],[46,100,107],[41,164,132],[154,231,141]],
  forage:[[12,27,51],[10,79,92],[38,139,145],[216,159,75],[255,227,144]],
  oxygen:[[189,75,64],[91,54,94],[21,64,87],[22,136,157],[97,230,202]],
  bloom:[[12,27,51],[13,62,81],[15,114,106],[81,171,91],[219,233,128]],
  flow:[[10,32,47],[23,68,95],[42,104,163],[131,137,224],[225,195,255]],
  light:[[13,19,49],[52,60,101],[133,102,105],[234,170,98],[255,243,156]]
};
function waterField(w,key){
  const {NX,NY}=w,field=canvas(NX+2,NY+2),g=field.getContext('2d');
  const pixels=g.createImageData(field.width,field.height),rgb=pixels.data;
  const palette=waterColors[key];
  for(let y=-1,k=0;y<=NY;y++)for(let x=-1;x<=NX;x++){
    const p=w.patches[wrap(y,NY)*NX+wrap(x,NX)];
    const amount=key==='light'?p.light*w.settings.sun/100:
      key==='forage'?tileMass(p,key)/3:
      w.cycle&&key==='stock'?p.stock/4:key==='algae'?tileMass(p,key)/2:
      key==='carrion'?tileMass(p,key):p[key];
    const u=clamp(amount,0,1)*4;
    const i=Math.min(3,Math.floor(u));
    for(let j=0;j<3;j++)rgb[k++]=palette[i][j]+(u-i)*(palette[i+1][j]-palette[i][j]);
    rgb[k++]=255;
  }
  g.putImageData(pixels,0,0);
  return field;
}
function waterMap(ctx,w,key){
  const {width:W,height:H}=ctx.canvas;
  ctx.drawImage(waterField(w,key),1,1,w.NX,w.NY,0,0,W,H);
  ctx.save();ctx.scale(W/w.W,H/w.H);
  if(key==='forage'&&w.roaming&&w.steady&&w.settings.food>0){
    // Actual recent source tracks. Split paths at the world seams.
    const unit=w.W/W;
    ctx.lineWidth=1.35*unit;ctx.strokeStyle='#ffcb6daa';
    for(const route of w.routes){
      let prev=null;
      ctx.beginPath();
      for(let ago=Math.min(10,Math.floor(w.tick/Life.EPOCH));ago>=0;ago--){
        const p=Life.shoalAt(w,route,w.tick-ago*Life.EPOCH);
        if(prev&&Math.abs(prev.x-p.x)<w.W/2&&Math.abs(prev.y-p.y)<w.H/2)ctx.lineTo(p.x,p.y);
        else ctx.moveTo(p.x,p.y);
        prev=p;
      }
      ctx.stroke();circle(ctx,prev.x,prev.y,1.9*unit,'#ffe3a2');
    }
  }
  for(const r of w.rocks){
    for(const dx of [0,-w.W,w.W])for(const dy of [0,-w.H,w.H]){
      if(r.x+dx<-r.r||r.x+dx>w.W+r.r||r.y+dy<-r.r||r.y+dy>w.H+r.r)continue;
      circle(ctx,r.x+dx,r.y+dy,r.r,'#091920');
    }
  }
  ctx.restore();
}
class Scene {
  constructor(el,w) {
    this.el=el; this.ctx=el.getContext('2d',{alpha:false});
    this.highlight=-1;this.progress=0;this.pulsing=false;this.layers={types:false,light:true,food:true,names:false,sight:false,minimap:true};
    this.filter=-1; this.hover=0; this.follow=false; this.selected=0;
    this.food=[fleck('#ffd689'),fleck('#ff9762'),sprig()];
    this.setWorld(w);
  }
  setWorld(w,continuing=false) {
    if(this.world)this.world.onEat=null;
    this.fieldWorld=null;
    this.meals=new WeakMap();
    w.onEat=(b,i,x,y)=>{
      this.meals.set(b,{i,x:b.body.cells[i].x,dir:Math.atan2(y,x),distance:Math.hypot(x,y)/1.35,tick:w.tick});
    };
    const {W,H,scale}=w;
    this.poses=null;this.visible=null;this.world=w;
    if(continuing)return;
    this.retina=[];this.layers.flow=true;this.layers.sight=false;
    this.background=this.ctx.createPattern(terrain(w.phase,scale,w),"repeat");
    this.background.setTransform(new DOMMatrix().scale(scale));
    this.atlas=canvas(360,240);
    const g=this.atlas.getContext('2d');
    for(let y=0;y<240;y+=2)for(let x=0;x<360;x+=2){
      const s=light(x/360*W,y/240*H,w.phase,scale);
      const zone=w.patches[Life.index(x/360*W,y/240*H,w.NX)].zone;
      g.fillStyle=w.ocean?Life.BIOMES[zone].color+'80':'rgb('+(6+16*s)+','+(23+53*s)+','+(32+39*s)+')';
      g.fillRect(x,y,2,2);
    }
    if(w.ocean)for(const r of w.reef||w.rocks)circle(g,r.x*360/W,r.y*240/H,r.r*360/W,'#09171d');
    this.particles=[];
    const rng=new Random('drift');
    for(let i=0;i<1000*scale;i++) this.particles.push([rng.next()*W,rng.next()*H,rng.next()*TAU,rng.next()]);
    this.reset();
  }
  highlightCell(type) {
    this.highlight=type;
    this.progress=0;
    this.pulsing=type>=0&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.pulseStart=performance.now();
  }
  reset() {
    this.x=1090*this.world.scale;this.y=905*this.world.scale;this.zoom=1;this.follow=false;
  }
  overview(el){
    const w=this.world,g=el.getContext('2d'),sx=el.width/w.W,sy=el.height/w.H;
    g.fillStyle='#061d24';g.fillRect(0,0,el.width,el.height);
    g.drawImage(this.atlas,0,0,el.width,el.height);
    if(w.climate&&this.layers.water)waterMap(g,w,this.layers.water);
    if(w.ecology)for(const id of w.closed){
      const r=w.gates[id];circle(g,r.x*sx,r.y*sy,r.r*sx,'#09171d');
    }
    for(const b of w.bugs){
      if(this.filter>=0&&b.body.role!==this.filter)continue;
      g.fillStyle=COLORS[b.body.role];g.fillRect(b.x*sx-1,b.y*sy-1,2.4,2.4);
    }
    const width=this.w*sx/this.zoom,height=this.h*sy/this.zoom;
    g.lineWidth=2;g.strokeStyle='#e7fff5';g.fillStyle='#cef8e521';
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const x=this.x*sx-width/2+i*el.width,y=this.y*sy-height/2+j*el.height;
      if(x>el.width||y>el.height||x+width<0||y+height<0)continue;
      g.fillRect(x,y,width,height);g.strokeRect(x,y,width,height);
    }
  }
  resize() {
    this.w=this.el.clientWidth;this.h=this.el.clientHeight;
    this.dpr=Math.min(devicePixelRatio||1,2);
    this.el.width=Math.round(this.w*this.dpr);this.el.height=Math.round(this.h*this.dpr);
  }
  focus(b) {
    this.x=b.x;this.y=b.y;
  }
  pan(x,y) {
    const {W,H}=this.world;
    this.x=wrap(this.x-x/this.zoom,W);this.y=wrap(this.y-y/this.zoom,H);
    this.follow=false;
  }
  magnify(z,x=this.w/2,y=this.h/2) {
    const old=this.zoom;
    const min=Math.max(this.w/this.world.W,this.h/this.world.H);
    this.zoom=clamp(z,Math.min(.44,min),4);
    if(!this.follow) this.pan((x-this.w/2)*(1-this.zoom/old),(y-this.h/2)*(1-this.zoom/old));
  }
  // Use one interpolated pose for the camera, picking and visual layer.
  prepare(alpha) {
    const {W,H}=this.world;
    const active=this.selected&&this.world.bugs.find(b=>b.id===this.selected);
    const watch=this.world.ocean&&this.layers.sight&&active;
    if(watch)alpha=1;
    this.retina=watch?this.world.see(watch):[];
    this.poses=new Map();
    if(this.pulsing){
      const duration=this.highlight===FIN?1450:this.highlight===LEAF?1350:this.highlight===MOUTH?1100:510;
      this.progress=unit((performance.now()-this.pulseStart)/duration);
      if(this.progress===1){this.pulsing=false;this.progress=0;}
    }
    this.tailTime=this.world.tick+alpha-1;
    if(this.highlight===FIN)this.tailTime+=this.progress*2*TAU/.29;
    const interp=(v,prev,n)=>prev===undefined?v:v+delta(prev-v,n)*(1-alpha);
    if(!active)this.follow=false;
    if(this.follow){
      this.x=interp(active.x,active.prevX,W);
      this.y=interp(active.y,active.prevY,H);
    }
    this.visible=[];
    const hw=this.w/(2*this.zoom),hh=this.h/(2*this.zoom);
    for(const b of this.world.bugs) {
      const x=interp(b.x,b.prevX,W),y=interp(b.y,b.prevY,H);
      const r=b.body.radius+72;
      if(b!==active&&(Math.abs(delta(x-this.x,W))>hw+r||Math.abs(delta(y-this.y,H))>hh+r))continue;
      const a=b.angle+((b.prevA??b.angle)-b.angle)*(1-alpha);
      this.poses.set(b.id,{x,y,a});
      this.visible.push(b);
    }
  }
  pick(x,y) {return this.hit(x,y)?.bug;}
  hit(x,y) {
    const {W,H}=this.world;
    const wx=((this.x+(x-this.w/2)/this.zoom)%W+W)%W;
    const wy=((this.y+(y-this.h/2)/this.zoom)%H+H)%H;
    const pad=Math.max(2,4/this.zoom);
    let best=null,d=(R+pad)**2;
    for(const b of this.visible??this.world.bugs) {
      const pose=this.poses?.get(b.id)??{x:b.x,y:b.y,a:b.angle};
      const dx=delta(wx-pose.x,W),dy=delta(wy-pose.y,H);
      if(Math.hypot(dx,dy)>b.body.radius+72)continue;
      const co=Math.cos(pose.a),si=Math.sin(pose.a);
      const lx=(dx*co+dy*si)/options.scale,ly=(dy*co-dx*si)/options.scale;
      const cells=anatomy(b).cells;
      for(let j=0;j<cells.length;j++){
        const c=cells[j];
        const test=(x,y,r)=>{
          const d2=(lx-x)**2+(ly-y)**2;
          if(d2<d&&d2<(r+pad)**2){
            d=d2;best={bug:b,cell:b.body.cells[j],index:j};
          }
        };
        test(c.x,c.y,R);
        if(c.blade)test(c.blade.x,c.blade.y,R);
        if(d>0)extensions(c,this.tailTime??this.world.tick,b.id,test,biteMotion(b,this.highlight,this.progress));
      }
    }
    return best;
  }
  draw(alpha=1) {
    const {ctx,zoom:z,world:w,layers}=this;
    const {W,H}=w;
    const t=w.tick+alpha-1;
    const margin=MAX_CELLS*R+72;
    const halfW=this.w/(2*z),halfH=this.h/(2*z);
    const loX=this.x-halfW,loY=this.y-halfH;
    ctx.setTransform(this.dpr*z,0,0,this.dpr*z,-loX*z*this.dpr,-loY*z*this.dpr);
    // Paint the entire torus first. A neighbouring tile must never cover a crossing body.
    ctx.fillStyle=layers.light?this.background:'#07191f';
    ctx.fillRect(loX-1,loY-1,2*halfW+2,2*halfH+2);
    if(w.ocean){
      if(w.climate&&layers.water){
        const key=layers.water;
        if(this.fieldWorld!==w||this.fieldKey!==key||this.fieldTick!==Math.floor(w.tick/6)){
          this.fieldWorld=w;this.fieldKey=key;this.fieldTick=Math.floor(w.tick/6);
          const field=waterField(w,key),map=canvas(w.NX*6,w.NY*6);
          map.getContext('2d').drawImage(field,1,1,w.NX,w.NY,0,0,map.width,map.height);
          this.fieldFill=ctx.createPattern(map,'repeat');
          this.fieldFill.setTransform(new DOMMatrix().scale(Life.TILE/6));
        }
        ctx.save();ctx.globalAlpha=.38;ctx.fillStyle=this.fieldFill;
        ctx.fillRect(loX-1,loY-1,2*halfW+2,2*halfH+2);ctx.restore();
      }
      for(let i=Math.floor((loX-96)/W);i<=Math.floor((this.x+halfW+96)/W);i++)
        for(let j=Math.floor((loY-96)/H);j<=Math.floor((this.y+halfH+96)/H);j++){
          ctx.save();ctx.translate(i*W,j*H);
          drawReefs(this,loX-i*W,loY-j*H,loX-i*W+2*halfW,loY-j*H+2*halfH,t);
          ctx.restore();
        }
      if(layers.light){
        ctx.fillStyle='rgba(2,7,30,'+(.54*(1-(w.settings.dayCycle?Life.daylight(t):1))+.18*(w.famine||0))+')';
        ctx.fillRect(loX-1,loY-1,2*halfW+2,2*halfH+2);
      }
    }
    for(let i=Math.floor((loX-margin)/W);i<=Math.floor((this.x+halfW+margin)/W);i++)
      for(let j=Math.floor((loY-margin)/H);j<=Math.floor((this.y+halfH+margin)/H);j++) {
        ctx.save();ctx.translate(i*W,j*H);
        const x0=loX-i*W,y0=loY-j*H,x1=x0+2*halfW,y1=y0+2*halfH;
        if(layers.food&&z>.25)for(const id of visibleTiles(w,x0,y0,x1,y1,12))for(const o of w.patches[id].items) {
          if(o.x<x0-12||o.x>x1+12||o.y<y0-12||o.y>y1+12)continue;
          const r=((o.alga?11:o.rich?11:7.8)+Math.sin(t*.09+o.y)*.65)*(w.climate?Math.sqrt(o.left??1):1);
          ctx.drawImage(this.food[o.alga?2:+o.rich],o.x-r,o.y-r,r*2,r*2);
        }
        ctx.fillStyle='#a5e8ff';
        if(z>.3)for(const [px,py,a,s] of this.particles) {
          if(px<x0-8||px>x1+8||py<y0-8||py>y1+8) continue;
          const x=px+Math.sin(t*.014+a)*6, y=py+Math.cos(t*.012+a)*5;
          ctx.globalAlpha=.09+s*.28+Math.sin(t*.038+a)*.07;
          circle(ctx,x,y,.44+s*.8,'#b4efff');
        }
        ctx.globalAlpha=1;
        for(const b of this.visible??w.bugs) {
          const {x,y,a}=this.poses?.get(b.id)??{x:b.x,y:b.y,a:b.angle};
          const r=b.body.radius+(w.ocean&&b.id===this.selected&&layers.sight?270:64);
          if(x<x0-r||x>x1+r||y<y0-r||y>y1+r)continue;
          ctx.save();ctx.translate(x,y);
          const active=b.id===this.selected, hovered=b.id===this.hover;
          if(this.spotlight&&!this.spotlight.has(b.id))ctx.globalAlpha=.43;
          if(this.filter>=0 && b.body.role!==this.filter && !active) ctx.globalAlpha=.14;
          if(w.ocean&&layers.sight&&active)drawSight(ctx,b,this,z);
          if(!w.ocean&&layers.sight) circle(ctx,0,0,b.body.sight,COLORS[b.body.role]+'09',COLORS[b.body.role]+'4a',.8/z);
          if(active || hovered) {
            ctx.setLineDash(active?[6/z,4/z]:[]);
            if(!(active&&w.ocean&&this.retina.length))circle(ctx,0,0,b.body.radius+8,null,active?'#e4fffa':'#d7fafd9c',1.45/z);
            ctx.setLineDash([]);
          }
          if(layers.names || (hovered && !layers.types)) {
            ctx.save();ctx.translate(0,-b.body.radius-14/z);ctx.scale(1/z,1/z);
            ctx.textAlign='center';ctx.font='500 12px system-ui';ctx.fillStyle='#eafaff';
            ctx.shadowColor='#000';ctx.shadowBlur=6;ctx.fillText(w.species.get(b.sp).name,0,0);ctx.restore();
          }
          const meal=this.meals.get(b);
          if(meal)meal.progress=unit((t-meal.tick+1)/10);
          if(z<.31&&!layers.types&&!active&&!hovered)distant(ctx,b,a);
          else drawBug(ctx,b,this.tailTime??t,a,this.highlight,this.progress,meal?.progress<1?meal:null);
          ctx.restore();
        }
        ctx.restore();
      }
  }
}
window.Art={Scene,thumbnail,COLORS,symbol,functions,cellColors,drawBug,waterMap,waterColors,reservoirs,tileMass};
})();
