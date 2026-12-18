#!/usr/bin/env node
'use strict';
// Loopback-only preview. Cross-origin isolation enables shared Wasm memory.
// Only the files explicitly listed here can be read through the server.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const types={'js':'text/javascript','css':'text/css','svg':'image/svg+xml','wasm':'application/wasm',
  'html':'text/html','gif':'image/gif','png':'image/png','webp':'image/webp','mp4':'video/mp4'};
const {worldAssets}=require('./server/assets.cjs');
const assets=new Map([...worldAssets,['series.js','web/series.js'],['series.css','web/series.css']]);
const read=name=>fs.readFileSync(path.join(__dirname,name));
const climates=new Map([['monsoon',200584],['famine',200726],['recovery',200776],['survivors',200968]]);
let lab;
const series=require('./server/series-api.cjs').createSeries(process.env.BUKASHKI_RUNS||path.join(__dirname,'runs'));
const sameOrigin=req=>req.headers.origin==='http://'+req.headers.host&&
  req.headers['x-bukashki']==='1'&&req.headers['content-type']==='application/json';
const server=http.createServer(async(req,res)=>{
  const key=req.url.split('?')[0].slice(1);
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host&&req.headers.host!=='localhost:'+server.address().port){
    res.writeHead(403);res.end();return;
  }
  if(['series/state','series/start','series/pause','series/resume'].includes(key)){
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    try{
      if(req.method==='GET'&&key==='series/state'){
        const id=new URL(req.url,'http://'+host).searchParams.get('id');
        res.end(JSON.stringify(series.status(id)));return;
      }
      if(req.method!=='POST'||!sameOrigin(req)){res.writeHead(403);res.end('{}');return;}
      let n=0;
      const chunks=[];
      for await(const chunk of req){
        if((n+=chunk.length)>4096)throw Error('Слишком большой запрос');
        chunks.push(chunk);
      }
      if(lab?.status().jobs.some(j=>['starting','running','stopping'].includes(j.state)))
        throw Error('Сначала поставьте фоновый прогон на паузу');
      res.end(JSON.stringify(series.command(key.slice(7),JSON.parse(Buffer.concat(chunks).toString()))));
    }catch(error){res.writeHead(400);res.end(JSON.stringify({error:error.message}))}
    return;
  }
  if(key==='lab'||key.startsWith('lab/')){
    lab??=require('./server/lab.cjs').createLab();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    try{
      if(req.method==='GET'){
        if(key==='lab'){res.end(JSON.stringify(lab.status()));return}
        const data=lab.snapshot(key.slice(4));
        if(!data){res.writeHead(404);res.end('{}');return}
        res.setHeader('Content-Disposition','attachment; filename="ocean-'+key.slice(4)+'.json"');
        res.end(data);return;
      }
      if(req.method!=='POST'||!sameOrigin(req)){
        res.writeHead(403);res.end('{}');return;
      }
      let n=0;
      const chunks=[];
      for await(const chunk of req){
        n+=chunk.length;
        if(n>128*1024*1024)throw Error('Снимок больше 128 МБ');
        chunks.push(chunk);
      }
      if(series.busy&&key!=='lab/stop')throw Error('Сначала поставьте серию на паузу');
      const data=lab.command(key.slice(4),JSON.parse(Buffer.concat(chunks).toString()));
      res.end(JSON.stringify(data));
    }catch(error){res.writeHead(400);res.end(JSON.stringify({error:error.message}))}
    return;
  }
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return}
  if(key==='story'){res.writeHead(302,{Location:'/story/'});res.end();return}
  let bytes,type;
  try{
    const member=/^series\/([^/]+)\/([0-9]+)\/(.*)$/.exec(key);
    if(member)({bytes,type}=series.world(member[1],member[2],member[3]));
    else if(/^story\/(?:index\.html|frames\.js|slide-\d+\.(?:png|webp)|[a-zA-Z0-9-]+\.(?:gif|mp4))?$/.test(key)){
      const file=key==='story/'?'story/index.html':key;
      bytes=read(file);type=types[path.extname(file).slice(1)];
    }
    else if(key==='series'||key==='series/'){bytes=read('web/series.html');type='text/html';}
    else if(['','index.html','500','3000','balance','ecosystem'].includes(key)||climates.has(key)||key.startsWith('world-')){
      let tag='<meta id="lab-api" name="lab" content="local"><meta id="series-api" name="series" content="">';
      if(key.startsWith('world-')){
        const snapshot=lab?.snapshot(key.slice(6));
        if(!snapshot)throw Error('Нет снимка');
        tag+='<script id="initial" type="application/json">'+snapshot.replaceAll('<','\\u003c')+'</script>';
      }
      if(key==='ecosystem'||climates.has(key)){
        const data=read(climates.has(key)?'runs/Priliv-v6/'+climates.get(key)+'.json':'runs/Priliv-v5/200200.json').toString();
        tag+='<script id="initial" type="application/json">'+data.replaceAll('<','\\u003c')+'</script>';
      }
      if(key==='500'||key==='3000'||key==='balance'){
        const file=key==='balance'?'Прилив-баланс-3000.html':'Прилив-'+key+'.html';
        const data=read('archives/'+file).toString().match(/<script id="initial" type="application\/json">(.*?)<\/script>/);
        if(!data)throw Error('Missing world');
        tag+=data[0];
      }
      bytes=Buffer.from(read('index.html').toString().replace('</head>',()=>tag+'</head>'));
      type='text/html';
    }else if(assets.has(key)){
      bytes=read(assets.get(key));type=types[key.split('.').at(-1)];
    }else throw Error('Unknown file');
  }catch{res.writeHead(404);res.end();return}
  // Safari probes videos with a short byte range before starting playback.
  let status=200;
  if(type==='video/mp4'){
    res.setHeader('Accept-Ranges','bytes');
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
    if(range&&req.method==='GET'){
      const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),bytes.length-1):bytes.length-1;
      if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+bytes.length});res.end();return}
      status=206;
      res.setHeader('Content-Range',`bytes ${start}-${end}/${bytes.length}`);
      bytes=bytes.subarray(start,end+1);
    }
  }
  res.writeHead(status,{'Content-Type':type+(type.startsWith('text/')?'; charset=utf-8':''),
    'Content-Length':bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
    'Cross-Origin-Resource-Policy':'same-origin'});
  res.end(bytes);
});
server.on('close',()=>lab?.close());
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{
  server.close();
  series.close();
});
server.listen(Number(process.argv[2]||4193),'127.0.0.1',()=>{
  const url='http://127.0.0.1:'+server.address().port+'/series';
  console.log(process.argv[3]==='--open-series'?url:url.slice(0,-6));
  if(process.argv[3]==='--open-series'&&process.platform==='darwin')
    require('node:child_process').execFile('/usr/bin/open',[url],err=>{if(err)console.error(err.message)});
});
