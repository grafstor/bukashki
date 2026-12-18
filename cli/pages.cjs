#!/usr/bin/env node
'use strict';
// node cli/pages.cjs runs/Series-0017/01 work/pages
// Export only the public simulator, the presentation and one verified world.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{gzipSync}=require('node:zlib');
const {worldAssets}=require('../server/assets.cjs');
const {World,EPOCH}=require('../kernel/engine.js');
const [run,dest]=process.argv.slice(2);
const root=path.join(__dirname,'..');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const cp=JSON.parse(fs.readFileSync(path.join(run,'checkpoint.json')));
assert.ok(cp.done && cp.name==='final.json','Нужен завершённый прогон');
const raw=fs.readFileSync(path.join(run,'final.json'));
assert.equal(hash(raw),cp.sha256);
const world=World.restore(JSON.parse(raw));
assert.equal(world.tick,cp.tick);
assert.equal(world.epoch,cp.epoch);
assert.equal(world.tick,world.epoch*EPOCH);
const file='epoch-'+world.epoch+'-'+cp.sha256.slice(0,12)+'.json.gz';
const app=hash(fs.readFileSync(path.join(root,'web/app.js'))).slice(0,12);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8')
  .replace('<title>',`<meta name="world-snapshot" content="${file}" data-epoch="${world.epoch}">\n  <title>`)
  .replace('src="web/app.js"',`src="web/app.js?v=${app}"`);
fs.mkdirSync(dest);
for(const name of new Set(['LICENSE',...worldAssets.values()])){
  const target=path.join(dest,name);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(path.join(root,name),target);
}
fs.cpSync(path.join(root,'story'),path.join(dest,'story'),{
  recursive:true,
  filter:f=>path.basename(f)==='story'||/^(index\.html|README\.md|frames\.js|slide-\d+\.(png|webp)|[a-zA-Z0-9-]+\.(gif|mp4))$/.test(path.basename(f))
});
fs.writeFileSync(path.join(dest,'.nojekyll'),'');
fs.writeFileSync(path.join(dest,file),gzipSync(raw,{level:9}));
fs.writeFileSync(path.join(dest,'index.html'),html);
console.log(file,world.epoch,world.bugs.length,cp.sha256);
