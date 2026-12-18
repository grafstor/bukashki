#!/usr/bin/env node
'use strict';
// Loopback, read-only view over atomic checkpoints. A browser never gets
// to choose a path, signal the simulation or write the live experiment.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const project=name=>fs.readFileSync(path.join(__dirname,name));
const review=require('./review.cjs');
const assets=new Set(['review.css','review.js','review-data.js','review-worker.js','style.css','engine.js','view.js','app.js','logo.svg',
  'kernel/ocean.wasm','kernel/parallel.wasm','kernel/bridge.js','kernel/shoals.js','kernel/shoals.wasm']);
const types={js:'text/javascript',css:'text/css',svg:'image/svg+xml',wasm:'application/wasm',json:'application/json',csv:'text/csv'};
function snapshot(read){
  const {name}=JSON.parse(read('checkpoint.json'));
  if(!['slot-0.json','slot-1.json','final.json'].includes(name))throw Error('Unknown checkpoint');
  return read(name);
}
function worldFile(dir,key,back=''){
  const read=name=>fs.readFileSync(path.join(dir,name));
  let bytes,type=types[key.split('.').at(-1)];
  if(assets.has(key))bytes=project(key);
  else if(key==='history'){
    bytes=project('review.html');type='text/html';
  }else if(key==='review.json'){
    bytes=Buffer.from(JSON.stringify(review.manifest(dir)));
  }else if(/^frame-[a-z0-9-]+\.json$/.test(key)){
    bytes=review.frame(dir,key.slice(6,-5));
  }else if(key==='status'){
    type=types.json;
    const p=JSON.parse(read('progress.json'));
    p.saved=JSON.parse(read('checkpoint.json')).epoch;
    p.stale=p.state==='running'&&Date.now()-p.updated>120000;
    bytes=Buffer.from(JSON.stringify(p));
  }else if(key==='current.json')bytes=snapshot(read);
  else if(key==='history.csv')bytes=read(key);
  else if(['','index.html','start'].includes(key)||/^[1-9][0-9]{0,6}$/.test(key)||/^(r\d{1,12}|slot-[01])$/.test(key)){
    const world=/^(r\d|slot-)/.test(key)?review.frame(dir,key):key==='start'?read('initial.json'):!key||key==='index.html'?snapshot(read):read(key+'.json');
    const live=key===''||key==='index.html'?'<meta id="marathon" name="live" content="1">':'';
    const archive=fs.existsSync(path.join(dir,'history.csv'))&&fs.existsSync(path.join(dir,'job.json'))&&JSON.parse(read('job.json')).controller==='ocean-v6';
    const tag=back+(archive?'<meta id="review-api" name="review" content="history">':'')+'<meta id="kernel-url" name="application-name" content="Букашки">'+live+
      '<script id="initial" type="application/json">'+world.toString().replaceAll('<','\\u003c')+'</script>';
    bytes=Buffer.from(project('index.html').toString().replace('</head>',()=>tag+'</head>'));
    type='text/html';
  }else throw Error('Missing file');
  return {bytes,type};
}
module.exports={worldFile};
if(require.main===module){
const dir=path.resolve(process.argv[2]);
const series=fs.existsSync(path.join(dir,'series.json'));
const server=http.createServer((req,res)=>{
  let key=req.url.split('?')[0].slice(1);
  if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end();
  if(!['127.0.0.1','localhost'].some(host=>req.headers.host===host+':'+server.address().port))return res.writeHead(403).end();
  // Never take paths from a request, only numeric world IDs.
  const member=series&&/^(0[1-9]|[1-9][0-9]{1,3})\/(.*)$/.exec(key);
  if(member)key=member[2];
  const read=name=>fs.readFileSync(path.join(dir,member?member[1]:'',name));
  let bytes,type=types[key.split('.').at(-1)];
  try{
    if(series&&!member){
      if(!key||key==='index.html'){bytes=project('selection.html');type='text/html';}
      else if(key==='series.json'){
        const data=JSON.parse(read('series.json'));
        for(const entry of data.worlds){
          if(!/^(0[1-9]|[1-9][0-9]{1,3})$/.test(entry.id))throw Error('Unknown world');
          const progress=path.join(dir,entry.id,'progress.json');
          if(fs.existsSync(progress)){
            entry.live=JSON.parse(fs.readFileSync(progress));
            entry.live.stale=entry.live.state==='running'&&Date.now()-entry.live.updated>120000;
          }
        }
        bytes=Buffer.from(JSON.stringify(data));
      }else if(key==='logo.svg')bytes=project(key);
      else throw Error('Unknown file');
     }else ({bytes,type}=worldFile(path.join(dir,member?member[1]:''),key));
  }catch{return res.writeHead(404).end()}
  res.writeHead(200,{'Content-Type':type+(type.startsWith('text/')?'; charset=utf-8':''),
    'Content-Length':bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
    'Cross-Origin-Resource-Policy':'same-origin'});
  res.end(bytes);
});
server.listen(Number(process.argv[3]||4197),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'));
}
