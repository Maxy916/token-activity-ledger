/* 数据刷新：读取 ../private-data/latest.json（含本机明细）生成 snapshot.js；
 * 加 --public 参数时移除项目与模型明细，仅保留公开汇总（用于部署/分享）。
 * 用法：node update.cjs [--public]
 */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const L = require('./ledger.js');

const root = path.resolve(__dirname, '..');
const publicMode = process.argv.includes('--public');
const candidates = ['private-data/latest.json', 'daily-data/latest.json'];
let source = null, sourceName = '';
for (const rel of candidates) {
  const p = path.join(root, rel);
  if (fs.existsSync(p)) { source = JSON.parse(fs.readFileSync(p, 'utf8')); sourceName = rel; break; }
}
if (!source) {
  console.error('未找到数据文件：' + candidates.join(' 或 '));
  console.error('请先确认计划任务已运行，或手动执行 sites/token-activity-ledger/tools/daily-update.cjs。');
  process.exit(1);
}
let out;
try {
  out = publicMode ? L.publicSnapshot(source) : source;
  out = L.validate(out);
} catch (e) {
  console.error('数据校验失败，未写入快照：' + e.message);
  process.exit(1);
}
const target = path.join(__dirname, 'snapshot.js');
const temp = target + '.' + randomUUID() + '.tmp';
try {
  fs.writeFileSync(temp, 'window.WB_SNAPSHOT = ' + JSON.stringify(out) + ';\n', { flag: 'wx' });
  fs.renameSync(temp, target);
} finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
const localDays = out.local ? out.local.daily.length : 0;
console.log('snapshot.js 已更新');
console.log('  来源：' + sourceName + '（' + (publicMode ? '公开模式，已移除项目与模型明细' : '完整模式，含本机明细') + '）');
console.log('  采集时间：' + (out.capturedAt || '未知') + ' · 本机日桶 ' + localDays + ' 天');
try {
  const st = JSON.parse(fs.readFileSync(path.join(root, 'daily-data/update-status.json'), 'utf8'));
  if (st.lastSuccessAt) console.log('  最近成功采集：' + st.lastSuccessAt);
} catch (e) { /* 状态文件缺失不阻塞 */ }
