#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const {join}=require('node:path');
const {parseArgs}=require('node:util');
const {World,EPOCH,BIOMES,regions}=require('../kernel/engine.js');
async function main(){
const {values:args}=parseArgs({options:{
  physics:{type:'string'},engine:{type:'string'},threads:{type:'string'},adapt:{type:'boolean'},
  climate:{type:'boolean'},reproduction:{type:'string'},
  seed:{type:'string',default:'Лагуна'},epochs:{type:'string',default:'1000'},scale:{type:'string'},controller:{type:'string'},
  load:{type:'string'},expand:{type:'string'},count:{type:'string'},out:{type:'string'},html:{type:'string'},csv:{type:'string'},biomes:{type:'string'}
}});
const epochs=Number(args.epochs);
if(!Number.isSafeInteger(epochs)||epochs<0) throw Error('Укажите целое число эпох от нуля');
if(args.load&&args.scale)throw Error('Для увеличения сохранённого мира используйте --expand');
if(args.expand&&!args.load)throw Error('Для нового мира используйте --scale');
if(args.controller!==undefined&&(!['ocean-v6','ocean-v5','ocean','ocean-v3','brain','classic'].includes(args.controller)||args.load))
  throw Error('Параметр --controller ocean-v6, ocean-v5, ocean, ocean-v3, brain или classic доступен при создании мира');
const count=args.count===undefined?undefined:Number(args.count);
if(count!==undefined&&(args.load||!Number.isInteger(count)||count<=0))throw Error('Для нового мира --count задаёт положительную начальную численность');
let w=args.load?World.restore(JSON.parse(fs.readFileSync(args.load,'utf8'))):new World(args.seed,{scale:Number(args.scale??1),neural:args.controller!=='classic',ocean:(args.controller??'ocean').startsWith('ocean'),balanced:args.controller!=='ocean-v3',ecology:['ocean-v5','ocean-v6'].includes(args.controller),climate:args.controller==='ocean-v6'},count);
if(args.adapt){
  if(!args.load)throw Error('Для --adapt укажите --load со снимком v4');
  w=require('../kernel/engine.js').adapt(w);
}
if(args.climate)w=require('../kernel/engine.js').climatize(w);
if(args.reproduction!==undefined){
  if(!w.climate||!require('../kernel/engine.js').MODES.includes(args.reproduction))
    throw Error('Для v6 выберите --reproduction mixed, cross или divide');
  w.settings.reproduction=args.reproduction;
}
if(args.expand)w=w.expand(Number(args.expand));
let mode=args.engine??(w.ocean?'auto':'js');
const shoals=require('../kernel/shoals.js'),mobile=shoals.supports(w);
if(w.ecology&&!mobile&&mode==='auto')mode='js';
if(w.ecology&&!mobile&&mode!=='js')throw Error('Для этой среды используйте --engine js');
if(!['auto','serial','parallel'].includes(args.physics??'auto'))throw Error('Выберите --physics auto, serial или parallel');
if(mode==='auto'||mode==='native'){
  const exe=w.ocean&&epochs?require('../kernel/runtime.cjs').nativeRuntime(!!mobile):null;
  if(mode==='native'&&!exe&&epochs)throw Error('Нет совместимого нативного ядра. Выполните sh kernel/build-native.sh или выберите --engine rust');
  if(exe&&exe!==process.execPath){
    const child=require('node:child_process').spawnSync(exe,process.argv.slice(1),{stdio:'inherit'});
    if(child.error)throw child.error;
    process.exitCode=child.status??1;return;
  }
  mode=exe?'native':w.ocean?'rust':'js';
}
if(!['native','rust','js'].includes(mode)||mode!=='js'&&!w.ocean)throw Error('Выберите --engine auto, js, rust или native для океана');
const threads=Number(args.threads??(mobile?1:Math.min(4,require('node:os').availableParallelism())));
if(mobile&&threads!==1)throw Error('Для открытого океана v6 доступен один поток');
if(args.threads!==undefined&&(mode==='js'||!Number.isInteger(threads)||threads<1||threads>8))
  throw Error('Для ядра Rust доступны от 1 до 8 потоков');
function summary(){
  const {counts,ranked,avg,maxGen}=w.census();
  console.log(w.epoch,counts.join('/'),ranked.length+' видов',avg.toFixed(2)+' клеток', 'поколение '+maxGen);
}
if(args.biomes&&!w.ocean)throw Error('Для статистики по биомам нужен океан');
const opts={physics:args.physics==='parallel'?true:args.physics==='serial'?false:undefined};
if(opts.physics&&(threads===1||mode==='js'))throw Error('Для параллельной физики нужно от двух потоков Rust');
const engine=require('../kernel/bridge.js'),Life=require('../kernel/engine.js');
const fast=!epochs||mode==='js'?null:mobile?shoals.create(Life,w,null,mode==='native'):mode==='native'?await engine.createNative(Life,w,threads,opts):await engine.create(Life,w,threads,null,opts);
try{
const csv=args.csv?fs.openSync(args.csv,'wx'):null;
const zones=args.biomes?fs.openSync(args.biomes,'wx'):null;
if(csv!==null)fs.writeSync(csv,'epoch,photos,foragers,hunters,species,avg_cells,max_generation,born,deaths,kills,mutations\n');
if(zones!==null)fs.writeSync(zones,'epoch,biome,population,photos,foragers,hunters,species,max_generation,avg_cells,avg_eyes,avg_night_per_eye\n');
console.log(w.seed,w.steady?'· Конкуренция v6':w.climate?'· Муссоны v6':w.ecology?'· Экосистема v5':w.balanced?'· Океан v4':w.ocean?'· Океан v3':w.neural?'· Нейросеть':'· Инстинкты','· эпоха, фототрофы/собиратели/хищники, виды, средний размер и старшее поколение');
if(epochs)console.log(fast?(mode==='native'?'Rust Native':'Rust / Wasm')+' · потоков '+threads+' · столкновения '+(args.physics??'auto'):'JavaScript');
console.time('Прогон');
summary();
for(let i=1;i<=epochs && w.bugs.length;i++){
  if(fast){fast.run(EPOCH);if(w.tick%EPOCH||!fast.alive)fast.sync()}
  else w.run(EPOCH);
  if(i%500===0||i===epochs||!w.bugs.length)summary();
  if(csv!==null){
    const c=w.tick%EPOCH?w.census():w.history.at(-1);
    fs.writeSync(csv,[w.epoch,...c.counts,c.species??c.ranked.length,c.avg,c.maxGen,w.stats.born,w.stats.deaths,w.stats.kills,w.stats.mutations].join(',')+'\n');
  }
  if(zones!==null){
    const avg=(sum,n)=>n?(sum/n).toFixed(4):'';
    const rows=regions(w).map((r,k)=>[w.epoch,BIOMES[k].name,r.pop,...r.counts,r.species,r.gen,
      avg(r.cells,r.pop),avg(r.eyes,r.pop),avg(r.night,r.eyes)].join(','));
    fs.writeSync(zones,rows.join('\n')+'\n');
  }
}
fast?.sync();
if(csv!==null)fs.closeSync(csv);
if(zones!==null)fs.closeSync(zones);
console.timeEnd('Прогон');
console.log(w.stats);
const serialized=JSON.stringify(w.snapshot());
if(args.out)fs.writeFileSync(args.out,serialized,{flag:'wx'});
if(args.html){
  const read=name=>fs.readFileSync(join(__dirname,'..',name),'utf8');
  const logo='data:image/svg+xml;base64,'+Buffer.from(read('web/logo.svg')).toString('base64');
  const kernel=w.ocean?['ocean','shoals'].map((name,i)=>
    '<script id="'+(i?'shoals':'rust')+'-bridge" type="text/plain">'+read('kernel/'+(i?'shoals':'bridge')+'.js')+'</script>'+
    '<script id="'+(i?'shoals':'rust')+'-wasm" type="text/plain">'+fs.readFileSync(join(__dirname,'..','kernel/'+name+'.wasm')).toString('base64')+'</script>').join(''):'';
  const output=read('index.html').replaceAll('web/logo.svg',logo)
    .replace('<link rel="stylesheet" href="web/style.css">',()=>'<style>'+read('web/style.css')+'</style>')
    .replace(/<script defer src="[^"]+"><\/script>/g,'')
    .replace('</body>',()=>kernel+'<script id="initial" type="application/json">'+serialized.replaceAll('<','\\u003c')+'</script>\n'+
      ['kernel/engine.js','web/view.js','web/app.js'].map(name=>'<script>\n'+read(name)+'\n</script>').join('\n')+'\n</body>');
  fs.writeFileSync(args.html,output,{flag:'wx'});
}
}finally{fast?.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
