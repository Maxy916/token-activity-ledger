const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');

function pickFolder() {
  const script = [
    '$ErrorActionPreference="Stop"',
    '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)',
    '$item=(New-Object -ComObject Shell.Application).BrowseForFolder(0,"请选择自己的 Codex 数据目录（含 sessions 或 archived_sessions）。不同用户请分开解压。",0x51,0)',
    'if ($item) { [Console]::Write($item.Self.Path) }'
  ].join(';');
  // Hiding this child also hides its native folder dialog.
  return execFileSync('powershell.exe', ['-NoProfile','-STA','-Command',script],
    {encoding:'utf8', windowsHide:false}).trim();
}

function hasLog(dir) {
  try {
    return fs.readdirSync(dir,{withFileTypes:true}).some(e =>
      e.isFile() ? /\.jsonl(?:\.zst)?$/.test(e.name) : e.isDirectory() && hasLog(path.join(dir,e.name)));
  } catch { return false; }
}

function available(dir) {
  if (typeof dir!=='string' || !path.isAbsolute(dir) || (process.platform==='win32' && !/^[a-z]:[\\/]/i.test(dir))) return false;
  return ['sessions','archived_sessions'].some(name => hasLog(path.join(dir,name)));
}

function write(file, text) {
  const tmp = file+'.'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,text,{flag:'wx'});
    fs.renameSync(tmp,file);
  } finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
}

// Called under the update mutex. Paths stay outside the ledger, snapshot and exports.
function runWithHome(root, mode, collect, {profile=os.homedir(),home=process.env.CODEX_HOME,pick=pickFolder}={}) {
  const dir = path.join(root,'private-data'), pref = path.join(dir,'codex-home.json');
  fs.mkdirSync(dir,{recursive:true});
  const auto = home || path.join(profile,'.codex');
  const info = {source:home?'CODEX_HOME':'default',path:auto,result:'failed'};
  try {
    if (mode!=='choose' && fs.existsSync(pref)) {
      info.path = JSON.parse(fs.readFileSync(pref,'utf8')).path;
      info.source = 'manual';
    }
    const choosing = mode==='choose' || !available(info.path);
    if (choosing) {
      if (mode!=='choose') console.log('没有找到会话日志，请选择包含 sessions 或 archived_sessions 的 Codex 数据目录。');
      if (mode==='quiet') { info.result='missing'; throw Error('未找到可读日志。请双击 ChooseFolder.cmd 选择数据目录。'); }
      const selected = pick();
      if (!selected) { info.result='cancelled'; throw Error('已取消选择，保留原有记录和目录设置。'); }
      info.path = path.normalize(selected);
      if (!available(info.path) && /^(archived_)?sessions$/i.test(path.basename(info.path))) info.path = path.dirname(info.path);
      info.source = path.relative(auto,info.path)==='' ? (home?'CODEX_HOME':'default') : 'manual';
      if (!available(info.path)) { info.result='missing'; throw Error('所选目录没有可读的会话日志。请先使用 Codex，再双击 ChooseFolder.cmd。'); }
    }
    console.log('本次采集目录：'+info.path);
    const status = collect(info.path);
    if (choosing) {
      if (info.source==='manual') write(pref, JSON.stringify({path:info.path})+'\n');
      else if (fs.existsSync(pref)) fs.unlinkSync(pref);
    }
    info.capturedAt = status.lastSuccessAt;
    info.result = status.backfillSkippedDates?.length ? 'conflict' : 'ok';
    return status;
  } finally {
    write(path.join(dir,'source.js'), 'window.WB_SOURCE = '+JSON.stringify(info)+';\n');
  }
}
module.exports = {runWithHome};
