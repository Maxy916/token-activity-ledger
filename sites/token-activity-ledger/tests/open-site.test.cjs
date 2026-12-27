const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const source=path.resolve(__dirname,'../../..'),L=require('../../../workbuddysite/ledger.js');

function fixture(collector){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-open-test-'));
  const site=path.join(root,'workbuddysite'),tools=path.join(root,'sites/token-activity-ledger/tools');
  fs.mkdirSync(site,{recursive:true});fs.mkdirSync(tools,{recursive:true});
  fs.mkdirSync(path.join(root,'private-data'));fs.mkdirSync(path.join(root,'daily-data'));
  for(const name of ['open.cjs','update.cjs','ledger.js'])fs.copyFileSync(path.join(source,'workbuddysite',name),path.join(site,name));
  const now=new Date().toISOString(),data={version:1,capturedAt:now,local:{daily:[{date:L.chinaDate(),tokens:0}],projects:[],models:[]}};
  fs.writeFileSync(path.join(root,'private-data/latest.json'),JSON.stringify(data));
  fs.writeFileSync(path.join(root,'daily-data/update-status.json'),JSON.stringify({lastSuccessAt:now}));
  fs.writeFileSync(path.join(site,'snapshot.js'),'previous snapshot');
  fs.writeFileSync(path.join(tools,'daily-update.cjs'),collector);
  return {root,site,tools};
}
function cleanup(root){assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});}

test('opening twice on the same day triggers two history-preserving collections',()=>{
  const f=fixture("const fs=require('fs'),path=require('path');if(!process.argv.includes('--preserve-history')||!process.argv.includes('--refresh-snapshot'))process.exit(7);fs.appendFileSync(path.join(__dirname,'runs.txt'),'1');");
  try{
    for(let i=0;i<2;i++){const p=spawnSync(process.execPath,[path.join(f.site,'open.cjs')],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);}
    const runs=path.join(f.tools,'runs.txt');
    assert.equal(fs.existsSync(runs)?fs.readFileSync(runs,'utf8'):'','11');
  }finally{cleanup(f.root);}
});

test('a collection failure is reported even when the last success was today',()=>{
  const f=fixture('process.exit(7)');
  try{
    const p=spawnSync(process.execPath,[path.join(f.site,'open.cjs')],{encoding:'utf8'});
    assert.notEqual(p.status,0);
    assert.match(p.stdout+p.stderr,/更新失败/);
    assert.equal(fs.readFileSync(path.join(f.site,'snapshot.js'),'utf8'),'previous snapshot');
  }finally{cleanup(f.root);}
});

test('a failed snapshot replacement leaves the previous snapshot intact',()=>{
  const f=fixture('process.exit(0)');
  try{
    const preload=path.join(f.root,'fail-rename.cjs');
    fs.writeFileSync(preload,"require('fs').renameSync=()=>{throw Error('simulated replacement failure')}");
    const p=spawnSync(process.execPath,['--require',preload,path.join(f.site,'update.cjs')],{encoding:'utf8'});
    assert.notEqual(p.status,0);
    assert.equal(fs.readFileSync(path.join(f.site,'snapshot.js'),'utf8'),'previous snapshot');
  }finally{cleanup(f.root);}
});

test('an unresolved historical conflict is reported without treating it as an empty day',()=>{
  const f=fixture("const fs=require('fs'),path=require('path');const root=path.resolve(__dirname,'../../..');fs.writeFileSync(path.join(root,'daily-data/update-status.json'),JSON.stringify({lastSuccessAt:new Date().toISOString(),backfillSkippedDates:['2026-10-17']}));");
  try{
    const p=spawnSync(process.execPath,[path.join(f.site,'open.cjs')],{encoding:'utf8'});
    assert.notEqual(p.status,0);
    assert.match(p.stdout+p.stderr,/2026-10-17/);
  }finally{cleanup(f.root);}
});
