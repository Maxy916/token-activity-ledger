const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const L = require('./workbuddysite/ledger.js');
const root = path.join(__dirname, '.demo');
const site = path.join(root, 'workbuddysite');
const sessions = path.join(root, '.codex', 'sessions');
fs.mkdirSync(sessions, {recursive:true});
fs.mkdirSync(site, {recursive:true});
for (const name of ['app.js','avatar.svg','card.html','card.js','data.js','index.html','ledger.js','style.css','twilight.css','twilight.js']) {
  fs.copyFileSync(path.join(__dirname,'workbuddysite',name), path.join(site,name));
}
for (const name of ['index.html','card.html']) {
  const file = path.join(site,name);
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('<body>', '<body><strong style="position:fixed;top:0;right:0;background:#412c58;color:white;padding:4px 12px;z-index:99999;pointer-events:none">合成示例</strong>'));
}
fs.mkdirSync(path.join(root,'private-data'),{recursive:true});
fs.writeFileSync(path.join(root,'private-data/source.js'),'window.WB_SOURCE = {"result":"demo"};\n');
const events = [];
for (let i=0; i<14; i++) {
  const timestamp = L.addDays(L.chinaDate(),-i)+'T00:00:00+08:00';
  const event = (type,payload) => events.push(JSON.stringify({timestamp,type,payload}));
  event('session_meta',{id:'demo-'+i,cwd:i%2?'Example-A':'Example-B'});
  event('turn_context',{model:i%2?'gpt-6-luna':'gpt-6.3-astra',effort:'high'});
  const input_tokens=10000+((i*7)%11)*3000;
  const usage={input_tokens,cached_input_tokens:2000,output_tokens:1000,total_tokens:input_tokens+1000};
  event('event_msg',{type:'token_count',info:{last_token_usage:usage,total_token_usage:usage}});
}
fs.writeFileSync(path.join(sessions,'example.jsonl'),events.join('\n')+'\n');
const env={...process.env,USERPROFILE:root,HOME:root,CODEX_HOME:path.join(root,'.codex'),WORKBUDDY_MUTEX_HELD:'0'};
const data=JSON.parse(execFileSync(process.execPath,['sites/token-activity-ledger/tools/collect-codex-usage.mjs'],{cwd:__dirname,env,encoding:'utf8'}));
if(!data.coverage.complete || data.local.daily.length!==14 || data.local.daily.some(d=>!d.tokens)) throw Error('Demo collection failed');
fs.writeFileSync(path.join(site,'snapshot.js'),'window.WB_SNAPSHOT = '+JSON.stringify(data)+';\n');
fs.writeFileSync(path.join(site,'user-config.js'),'window.WB_USER_CONFIG = {};\n');
fs.writeFileSync(path.join(root,'example.json'),JSON.stringify(data,null,2));
