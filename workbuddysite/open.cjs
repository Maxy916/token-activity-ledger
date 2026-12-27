/* 打开即更新（无后台常驻）：
 * 1. 每次打开都采集本机日志，核对当天及近 14 天的历史日期并保留已有存档。
 * 2. 刷新本站 snapshot.js。
 * 3. 由「Start.cmd」拉起浏览器打开 index.html。
 */
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const L = require('./ledger.js');
const root = path.resolve(__dirname, '..');
const node = process.execPath;
function lastStatus() {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'daily-data/update-status.json'), 'utf8'));
  } catch (e) { return {}; }
}
let updated = false;
const collector = path.join(root, 'sites/token-activity-ledger/tools/daily-update.cjs');
console.log('正在采集本机日志，核对并补充历史日期，请稍候。');
if (fs.existsSync(collector)) {
  try {
    execFileSync(node, [collector, '--preserve-history', '--refresh-snapshot'], { stdio: 'inherit', cwd: path.dirname(collector), timeout: 1080000, windowsHide: true });
    updated = true;
  } catch (e) { console.log('更新失败，沿用上次快照：' + e.message); process.exitCode = 1; }
} else {
  console.log('更新失败：未找到采集脚本（' + collector + '），沿用上次快照。');
  process.exitCode = 1;
}
const st = lastStatus(), after = st.lastSuccessAt ? L.chinaDate(new Date(st.lastSuccessAt)) : null;
if (updated && after === L.chinaDate()) console.log('本次采集完成，网页将显示最新快照。');
else { console.log('注意：本次未确认更新成功；最近成功日期为 ' + (after || '未知') + '。'); process.exitCode = 1; }
if (updated && st.backfillSkippedDates?.length) { console.log('以下历史日期与已有明细冲突，未自动补齐：' + st.backfillSkippedDates.join('、')); process.exitCode = 1; }
