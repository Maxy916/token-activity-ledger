const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process');
const runner=path.resolve(__dirname,'../tools/run-daily-update.ps1');

test('two update runners do not write concurrently',{timeout:30000},async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-lock-test-'));
  const tools=path.join(root,'sites/token-activity-ledger/tools');fs.mkdirSync(tools,{recursive:true});
  fs.copyFileSync(runner,path.join(tools,'run-daily-update.ps1'));
  fs.writeFileSync(path.join(tools,'daily-update.cjs'),"const fs=require('fs'),path=require('path');const f=path.join(__dirname,'busy');let fd;try{fd=fs.openSync(f,'wx')}catch{process.exit(8)};Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,800);fs.closeSync(fd);fs.unlinkSync(f);fs.appendFileSync(path.join(__dirname,'runs'),'1');");
  function run(guarded){return new Promise((resolve,reject)=>{const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(tools,'run-daily-update.ps1'),'-NodePath',process.execPath];if(guarded)args.push('-PreserveHistory');const p=spawn('powershell.exe',args,{stdio:'ignore',windowsHide:true});p.once('error',reject);p.once('exit',resolve);});}
  try{
    const codes=await Promise.all([run(false),run(false)]);
    assert.deepEqual(codes,[0,0]);
    assert.equal(fs.readFileSync(path.join(tools,'runs'),'utf8'),'11');
  }finally{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});}
});

test('runner preserves history by default and when explicitly requested',{timeout:30000},async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-lock-test-'));
  const tools=path.join(root,'sites/token-activity-ledger/tools');fs.mkdirSync(tools,{recursive:true});
  fs.copyFileSync(runner,path.join(tools,'run-daily-update.ps1'));
  fs.writeFileSync(path.join(tools,'daily-update.cjs'),"if(!process.argv.includes('--preserve-history'))process.exit(7)");
  try{
    for(const explicit of [false,true]){
      const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(tools,'run-daily-update.ps1'),'-NodePath',process.execPath];if(explicit)args.push('-PreserveHistory');
      const code=await new Promise((resolve,reject)=>{const p=spawn('powershell.exe',args,{stdio:'ignore',windowsHide:true});p.once('error',reject);p.once('exit',resolve);});
      assert.equal(code,0);
    }
  }finally{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});}
});

test('direct CLI and scheduled runner share the same update lock',{timeout:30000},async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-lock-test-'));
  const tools=path.join(root,'sites/token-activity-ledger/tools'),dist=path.join(root,'sites/token-activity-ledger/dist'),site=path.join(root,'workbuddysite');
  fs.mkdirSync(tools,{recursive:true});fs.mkdirSync(dist,{recursive:true});fs.mkdirSync(site);fs.mkdirSync(path.join(root,'private-data'));
  for(const name of ['run-daily-update.ps1','daily-update.cjs'])fs.copyFileSync(path.resolve(__dirname,'../tools',name),path.join(tools,name));
  fs.copyFileSync(path.resolve(__dirname,'../dist/ledger.js'),path.join(dist,'ledger.js'));
  for(const name of ['update.cjs','ledger.js'])fs.copyFileSync(path.resolve(__dirname,'../../../workbuddysite',name),path.join(site,name));
  fs.writeFileSync(path.join(dist,'snapshot.js'),'window.TOKEN_SNAPSHOT={version:1,local:{daily:[],projects:[],models:[]}};');
  const L=require('../dist/ledger.js'),today=L.chinaDate(),yesterday=L.addDays(today,-1),stamp=new Date().toISOString();
  const seed={version:1,capturedAt:stamp,local:{daily:[{date:yesterday,tokens:10},{date:today,tokens:0}],projects:[],models:[]}};
  fs.writeFileSync(path.join(root,'private-data/latest.json'),JSON.stringify(seed));
  const archive=path.join(root,'private-data/collected-'+today+'.json');fs.writeFileSync(archive,'existing archive');
  const fresh={version:1,capturedAt:stamp,local:{daily:[{date:yesterday,tokens:20},{date:today,tokens:5}],projects:[],models:[]},coverage:{start:yesterday,end:today,complete:true,skippedFiles:0,malformedLines:0}};
  fs.writeFileSync(path.join(tools,'collect-codex-usage.mjs'),"import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';const d=path.dirname(fileURLToPath(import.meta.url)),f=path.join(d,'busy');let fd;try{fd=fs.openSync(f,'wx')}catch{process.exit(8)};Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1800);fs.closeSync(fd);fs.unlinkSync(f);console.log("+JSON.stringify(JSON.stringify(fresh))+");");
  function run(command,args){return new Promise((resolve,reject)=>{const p=spawn(command,args,{stdio:'ignore',windowsHide:true});p.once('error',reject);p.once('exit',resolve);});}
  try{
    const direct=run(process.execPath,[path.join(tools,'daily-update.cjs'),'--preserve-history','--refresh-snapshot']);
    const scheduled=run('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(tools,'run-daily-update.ps1'),'-NodePath',process.execPath]);
    assert.deepEqual(await Promise.all([direct,scheduled]),[0,0]);
    const saved=JSON.parse(fs.readFileSync(path.join(root,'private-data/latest.json'),'utf8'));
    assert.equal(saved.local.daily.find(x=>x.date===yesterday).tokens,10);
    assert.equal(saved.local.daily.find(x=>x.date===today).tokens,5);
    assert.equal(fs.readFileSync(archive,'utf8'),'existing archive');
    const snapshot=fs.readFileSync(path.join(site,'snapshot.js'),'utf8');
    assert.equal(JSON.parse(snapshot.slice(snapshot.indexOf('{'),snapshot.lastIndexOf('}')+1)).local.daily.find(x=>x.date===today).tokens,5);
  }finally{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});}
});

test('on-demand snapshot refresh finishes before another update can write',{timeout:30000},async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-lock-test-'));
  const tools=path.join(root,'sites/token-activity-ledger/tools'),site=path.join(root,'workbuddysite');
  fs.mkdirSync(tools,{recursive:true});fs.mkdirSync(site,{recursive:true});
  fs.copyFileSync(runner,path.join(tools,'run-daily-update.ps1'));
  const body="const fs=require('fs');let fd;try{fd=fs.openSync("+JSON.stringify(path.join(root,'busy'))+",'wx')}catch{process.exit(8)};Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,800);fs.closeSync(fd);fs.unlinkSync("+JSON.stringify(path.join(root,'busy'))+");";
  fs.writeFileSync(path.join(tools,'daily-update.cjs'),body);fs.writeFileSync(path.join(site,'update.cjs'),body+"fs.writeFileSync("+JSON.stringify(path.join(root,'snapshot-ran'))+",'yes');");
  function run(refresh){return new Promise((resolve,reject)=>{const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(tools,'run-daily-update.ps1'),'-NodePath',process.execPath];if(refresh)args.push('-RefreshSnapshot');const p=spawn('powershell.exe',args,{stdio:'ignore',windowsHide:true});p.once('error',reject);p.once('exit',resolve);});}
  try{assert.deepEqual(await Promise.all([run(true),run(false)]),[0,0]);assert.equal(fs.readFileSync(path.join(root,'snapshot-ran'),'utf8'),'yes');}
  finally{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});}
});
