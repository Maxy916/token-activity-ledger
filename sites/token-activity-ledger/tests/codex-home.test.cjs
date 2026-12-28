const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-source-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), fs.realpathSync(os.tmpdir()));
    fs.rmSync(root, {recursive:true, force:true});
  });
  const profile = path.join(root, 'user');
  function log(folder, n, sub = 'sessions') {
    const dir = path.join(folder, sub, 'nested');
    fs.mkdirSync(dir, {recursive:true});
    const usage = {total_tokens:n, input_tokens:n};
    fs.writeFileSync(path.join(dir, 'test.jsonl'), JSON.stringify({timestamp:new Date().toISOString(), type:'event_msg',
      payload:{type:'token_count',info:{last_token_usage:usage,total_token_usage:usage}}})+'\n');
  }
  const normal = path.join(profile, '.codex'), custom = path.join(root, '自定义 & test');
  log(normal, 13);
  log(custom, 23, 'archived_sessions');
  return {root,profile,normal,custom,log};
}

test('CODEX_HOME reads just the chosen logs including an archive-only directory', t => {
  const {profile,custom,log} = fixture(t);
  function scan(home) {
    const env = {...process.env, HOME:profile, USERPROFILE:profile, CODEX_HOME:home, WORKBUDDY_MUTEX_HELD:'0'};
    const data = JSON.parse(execFileSync(process.execPath, [path.resolve(__dirname, '../tools/collect-codex-usage.mjs')], {env}));
    assert.equal(data.coverage.complete, true);
    assert.ok(!JSON.stringify(data).includes('自定义'));
    return data.local.daily.reduce((s,r)=>s+r.tokens,0);
  }
  assert.equal(scan(''), 13);
  assert.equal(scan(custom), 23);
  log(custom, 19);
  assert.equal(scan(custom), 42);
});

function launch(t) {
  const {runWithHome} = require('../tools/codex-home.cjs');
  const f = fixture(t);
  const run = (mode, home, pick, collect = () => ({lastSuccessAt:'stamp'})) =>
    runWithHome(f.root, mode, collect, {profile:f.profile, home, pick});
  const status = () => JSON.parse(fs.readFileSync(path.join(f.root,'private-data/source.js'),'utf8').trim().slice('window.WB_SOURCE = '.length,-1));
  return {...f, run, status};
}

test('default and custom sources update independently, no prompt when valid', t => {
  const {normal,custom,run,status} = launch(t);
  run('auto','',assert.fail);
  assert.equal(status().path,normal);
  run('auto',custom,assert.fail);
  assert.equal(status().path,custom);
  assert.equal(status().source,'CODEX_HOME');
  assert.equal(status().result,'ok');
});

test('missing or empty source opens picker, remembers a sessions folder and can resume automatic detection', t => {
  const {normal,custom,root,run,status} = launch(t);
  const empty = path.join(root,'empty');
  fs.mkdirSync(path.join(empty,'sessions'),{recursive:true});
  run('auto',empty,()=>path.join(custom,'archived_sessions'));
  assert.equal(status().source,'manual');
  run('auto','',assert.fail);
  assert.equal(status().path,custom);
  run('choose','',()=>path.join(normal,'sessions'));
  run('auto',custom,assert.fail);
  assert.equal(status().source,'CODEX_HOME');
});

test('cancel, invalid choice or failed scan preserves the last working manual preference', t => {
  const {normal,custom,root,run,status} = launch(t);
  run('choose','',()=>custom);
  assert.throws(()=>run('choose','',()=>null));
  assert.equal(status().result,'cancelled');
  assert.throws(()=>run('choose','',()=>root));
  assert.equal(status().result,'missing');
  assert.throws(()=>run('choose','',()=>normal,()=>{throw Error('test')}));
  assert.equal(status().result,'failed');
  run('auto','',assert.fail);
  assert.equal(status().path,custom);
});

test('quiet launch never opens a picker or silently substitutes another profile', t => {
  const {root,run,status} = launch(t);
  assert.throws(()=>run('quiet',path.join(root,'missing'),assert.fail,assert.fail));
  assert.equal(status().result,'missing');
});
