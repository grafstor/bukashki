'use strict';
// Direct effect on the last recorded command. The controller has overwritten
// its old hidden state, so hold the *post-update* hidden vector fixed here.
const {BRAIN,LOCAL,EYE,throttle,EPOCH}=require('../kernel/engine.js');
const {HIDDEN,WIDTH,UNIT,ACTIONS,BIAS}=BRAIN;

function commands(b,mask){
  const m=b.mind,{brain,senses}=b.genome;
  return ACTIONS.map((_,action)=>{
    const row=HIDDEN+action;
    let sum=0;
    for(let i=0;i<WIDTH;i++){
      if(mask&&(i===1||i===2||i>=5&&i<BIAS))continue;
      sum+=brain[row*WIDTH+i]*m.signals[i];
    }
    for(let i=0;i<LOCAL.length;i++)sum+=senses[row*LOCAL.length+i]*m.local[i];
    return Math.tanh(sum/UNIT);
  });
}
function measure(s){
  const result={epoch:Math.floor(s.tick/EPOCH),total:s.bugs.length,sighted:0,decided:0,turn:0,reverse:0,thrust:0};
  for(const b of s.bugs){
    if(!b.genome.genes.some(g=>g[2]===EYE))continue;
    result.sighted++;
    if(!b.mind.last)continue;
    result.decided++;
    const a=commands(b,false),n=commands(b,true);
    if(a.some((x,i)=>!Number.isFinite(x)||Math.abs(x-b.mind.output[i])>1e-10))
      throw Error('Cannot reproduce recorded command for '+b.id);
    if(Math.abs(a[0]-n[0])>=.1)result.turn++;
    if(a[0]*n[0]<0)result.reverse++;
    if(Math.abs(throttle(a)-throttle(n))>=.1)result.thrust++;
  }
  return result;
}
module.exports={measure};
if(require.main===module){
  const {frame}=require('./review.cjs');
  const [dir,...keys]=process.argv.slice(2);
  console.table(keys.map(key=>measure(JSON.parse(frame(dir,key)))));
}
