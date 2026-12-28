const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
// Keep fixtures isolated from a developer's custom Codex directory.
delete process.env.CODEX_HOME;
function run(events){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-test-'));const sessionDir=path.join(dir,'.codex/sessions');fs.mkdirSync(sessionDir,{recursive:true});fs.writeFileSync(path.join(sessionDir,'test.jsonl'),events.map(e=>JSON.stringify(e)).join('\n'));const preload=path.join(dir,'preload.cjs');fs.writeFileSync(preload,"require('node:os').homedir=()=>"+JSON.stringify(dir)+";const D=Date;global.Date=class extends D{constructor(...a){super(...(a.length?a:['2026-10-13T00:00:00Z']))}static now(){return 1791849600000}};");try{return JSON.parse(execFileSync(process.execPath,['--require',preload,path.join(root,'tools/collect-codex-usage.mjs')],{encoding:'utf8'}))}finally{assert.equal(path.dirname(dir),os.tmpdir());fs.rmSync(dir,{recursive:true,force:true})}}
const e=(timestamp,type,payload)=>({timestamp,type,payload});const first={input_tokens:300000,cached_input_tokens:290000,output_tokens:1000,reasoning_output_tokens:500,total_tokens:301000};const next={input_tokens:100,cached_input_tokens:20,output_tokens:10,reasoning_output_tokens:0,total_tokens:110};const total={input_tokens:300100,cached_input_tokens:290020,output_tokens:1010,reasoning_output_tokens:500,total_tokens:301110};
const fixture=[e('2026-10-12T15:40:00Z','session_meta',{id:'fixture',cwd:'fixture-project'}),e('2026-10-12T15:45:00Z','turn_context',{model:'gpt-6-luna',effort:'high'}),e('2026-10-12T15:50:00Z','event_msg',{type:'task_started'}),e('2026-10-12T15:51:00Z','event_msg',{type:'token_count',info:{last_token_usage:first,total_token_usage:first}}),e('2026-10-12T15:52:00Z','event_msg',{type:'token_count',info:{last_token_usage:first,total_token_usage:first}}),e('2026-10-12T16:05:00Z','event_msg',{type:'token_count',info:{last_token_usage:next,total_token_usage:total}}),e('2026-10-12T16:10:00Z','event_msg',{type:'task_complete'})];
test('unchanged cumulative notification is not a second request',()=>{const d=run(fixture);assert.equal(d.local.daily.reduce((s,x)=>s+x.tokens,0),301110)});
test('turn context preserves the recorded model and effort',()=>{const d=run(fixture);assert.equal(d.local.models[0].model,'gpt-6-luna');assert.equal(d.local.models[0].effort,'high')});
test('large prompt and ordinary prompt use their respective equivalent prices',()=>{const d=run(fixture);const usd=d.priceProfile.averageUsdPerMillion*d.priceProfile.tokens/1e6;assert.ok(Math.abs(usd-.0085632)<1e-10)});
test('task crossing Shanghai midnight is divided between the two dates',()=>{const d=run(fixture);assert.equal(d.local.daily.find(x=>x.date==='2026-10-12').activeMinutes,10);assert.equal(d.local.daily.find(x=>x.date==='2026-10-13').activeMinutes,10)});
test('bad timestamp is diagnosed rather than crashing collection',()=>{let d;assert.doesNotThrow(()=>{d=run([...fixture,e('not-a-date','event_msg',{type:'token_count',info:{last_token_usage:next}})])});assert.equal(d.coverage.complete,false)});
test('a cumulative reset counts the new request exactly once',()=>{const reset=e('2026-10-12T16:12:00Z','event_msg',{type:'token_count',info:{last_token_usage:next,total_token_usage:next}});const repeated=e('2026-10-12T16:13:00Z','event_msg',{type:'token_count',info:{last_token_usage:next,total_token_usage:next}});const d=run([...fixture,reset,repeated]);assert.equal(d.local.daily.reduce((s,x)=>s+x.tokens,0),301220)});
test('unfinished tasks do not fabricate a duration',()=>{const d=run(fixture.filter(r=>r.payload?.type!=='task_complete'));assert.equal(d.coverage.interruptedTasks,1);assert.equal(d.local.daily.reduce((s,x)=>s+x.activeMinutes,0),0)});
test('multiple session metadata entries do not discard settings or usage',()=>{const metas=[e('2026-10-12T15:40:00Z','session_meta',{id:'fixture',forked_from_id:'parent',cwd:'fixture-project'}),e('2026-10-12T15:40:01Z','session_meta',{id:'fixture',cwd:'fixture-project'})];const d=run([...metas,...fixture.slice(1)]);assert.equal(d.local.daily.reduce((s,x)=>s+x.tokens,0),301110);assert.equal(d.local.models[0].model,'gpt-6-luna')});

test('missing zstd decoder reports incomplete collection without installing packages',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-zstd-test-'));
  try{
    const session=path.join(dir,'.codex/sessions');fs.mkdirSync(session,{recursive:true});
    fs.writeFileSync(path.join(session,'fixture.jsonl.zst'),'fixture');
    const marker=path.join(dir,'pip-was-run'),preload=path.join(dir,'preload.cjs');
    fs.writeFileSync(preload,"const fs=require('fs'),cp=require('child_process');require('node:os').homedir=()=>"+JSON.stringify(dir)+";cp.execFileSync=(p,a)=>{if(a[0]==='-m'&&a[1]==='pip')fs.writeFileSync("+JSON.stringify(marker)+",'yes');throw Error('decoder unavailable')};require('node:module').syncBuiltinESMExports();");
    const output=JSON.parse(execFileSync(process.execPath,['--require',preload,path.join(root,'tools/collect-codex-usage.mjs')],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
    assert.equal(output.coverage.complete,false);
    assert.ok(output.coverage.skippedFiles>0);
    assert.equal(fs.existsSync(marker),false);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('a corrupt compressed log makes collection incomplete even when the decoder process exits successfully',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-zstd-test-'));
  try{
    const session=path.join(dir,'.codex/sessions');fs.mkdirSync(session,{recursive:true});
    fs.writeFileSync(path.join(session,'corrupt.jsonl.zst'),'not a compressed log');
    const valid=e(new Date().toISOString(),'event_msg',{type:'token_count',info:{last_token_usage:next,total_token_usage:next}});
    const py=process.env.TEST_PYTHON || 'python';
    const compressed=execFileSync(py,['-c','import sys;from compression import zstd;sys.stdout.buffer.write(zstd.compress(sys.stdin.buffer.read()))'],{input:JSON.stringify(valid)+'\n',env:process.env});
    fs.writeFileSync(path.join(session,'valid.jsonl.zst'),compressed);
    const preload=path.join(dir,'preload.cjs');fs.writeFileSync(preload,"require('node:os').homedir=()=>"+JSON.stringify(dir));
    const output=JSON.parse(execFileSync(process.execPath,['--require',preload,path.join(root,'tools/collect-codex-usage.mjs')],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
    assert.equal(output.coverage.complete,false);assert.equal(output.coverage.skippedFiles,1);assert.equal(output.local.daily.reduce((s,x)=>s+x.tokens,0),110);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('truncated zstd frames are rejected and complete concatenated frames are read',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-zstd-test-'));
  try{
    const session=path.join(dir,'.codex/sessions');fs.mkdirSync(session,{recursive:true});
    const py=process.env.TEST_PYTHON || 'python',env=process.env;
    const compress=data=>execFileSync(py,['-c','import sys;from compression import zstd;sys.stdout.buffer.write(zstd.compress(sys.stdin.buffer.read()))'],{input:data,env});
    const file=path.join(session,'fixture.jsonl.zst'),preload=path.join(dir,'preload.cjs');fs.writeFileSync(preload,"require('node:os').homedir=()=>"+JSON.stringify(dir));
    const collect=()=>JSON.parse(execFileSync(process.execPath,['--require',preload,path.join(root,'tools/collect-codex-usage.mjs')],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
    const frame=compress('{"x":0}\n'.repeat(22500));fs.writeFileSync(file,frame.subarray(0,frame.length-5));
    assert.equal(collect().coverage.complete,false);
    const timestamp=new Date().toISOString(),event=e(timestamp,'event_msg',{type:'token_count',info:{last_token_usage:next,total_token_usage:next}});
    const lines=id=>JSON.stringify(e(timestamp,'session_meta',{id,cwd:'fixture'}))+'\n'+JSON.stringify(event)+'\n';
    fs.writeFileSync(file,Buffer.concat([compress(lines('one')),compress(lines('two'))]));
    const valid=collect();assert.equal(valid.coverage.complete,true);assert.equal(valid.local.daily.reduce((s,x)=>s+x.tokens,0),220);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('verified line index matches full parsing across edits, appends, rollover and corruption',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-index-test-'));
  const sessions=path.join(dir,'.codex/sessions'),file=path.join(sessions,'a.jsonl'),cache=path.join(dir,'workbuddy-line-index.json');
  const preload=path.join(dir,'fixture.cjs');
  function scan(indexed,day='2026-10-13'){
    const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,WORKBUDDY_MUTEX_HELD:indexed?'1':'0',TEST_DAY:day};
    return JSON.parse(execFileSync(process.execPath,['--require',preload,path.join(root,'tools/collect-codex-usage.mjs')],{env,encoding:'utf8'}));
  }
  function compare(day){
    const expected=scan(false,day);
    assert.deepEqual(scan(true,day),expected);
    assert.deepEqual(scan(true,day),expected);
    return expected;
  }
  try{
    fs.mkdirSync(sessions,{recursive:true});
    fs.writeFileSync(preload,"require('node:os').homedir=()=>__dirname;const D=Date;global.Date=class extends D{constructor(...args){super(...(args.length?args:[process.env.TEST_DAY+'T00:00:00Z']))}}");
    const lines=fixture.map(x=>JSON.stringify(x));
    const unrelated=JSON.stringify({text:'private-marker'+'一'.repeat(1450000)});
    const text=[...lines.slice(0,2),unrelated,...lines.slice(2)].join('\r\n');
    fs.writeFileSync(file,text);
    fs.writeFileSync(path.join(sessions,'dup.jsonl'),[lines[0],lines[3]].join('\n'));
    assert.equal(compare().local.daily.reduce((s,r)=>s+r.tokens,0),301110);
    assert.ok(fs.existsSync(cache));
    assert.doesNotMatch(fs.readFileSync(cache,'utf8'),/private-marker|fixture-project|gpt-6-luna/);
    const {mtime}=fs.statSync(file);
    fs.writeFileSync(file,text.replace('high','none'));
    fs.utimesSync(file,mtime,mtime);
    assert.equal(compare().local.models[0].effort,'none');
    fs.writeFileSync(cache,'{"blocks":[],"checksum":"broken"}');
    assert.equal(compare().coverage.complete,true);
    fs.appendFileSync(file,'\n'+JSON.stringify(e('2026-10-13T01:00:00Z','event_msg',{type:'token_count',info:{last_token_usage:next}})));
    assert.equal(compare().local.daily.at(-1).tokens,220);
    assert.equal(compare('2026-10-26').local.daily[0].tokens,220);
    fs.appendFileSync(file,'\n{"unrelated":');
    assert.equal(compare().coverage.complete,false);
    fs.writeFileSync(file,lines[0]+'\n'+lines[5]);
    assert.equal(compare().local.daily.reduce((s,r)=>s+r.tokens,0),301110);
  }finally{
    assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
