/* 资料卡逻辑：与主站共用数据加载，默认展示今日；无今日记录时回退最近有记录的一天。 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const fmt = n => Number(n).toLocaleString('en-US');
  const fmtCN = n => { const v = Number(n); if (!Number.isFinite(v) || v < 0) return '—'; if (v >= 1e8) return (v / 1e8).toFixed(1).replace(/\.0$/, '') + '亿'; if (v >= 1e4) return (v / 1e4).toFixed(1).replace(/\.0$/, '') + '万'; return v.toLocaleString('en-US'); };
  const compact = fmtCN;
  const runtime = n => Number.isFinite(n) ? (n >= 60 ? Math.floor(n / 60) + '小时 ' + n % 60 + '分' : n + '分') : '未知';
  const stamp = s => s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '时间未知';
  let target = 'gpt-6-luna';
  try { const t = localStorage.getItem('wb-token-target'); if (window.Ledger.rates[t]) target = t; } catch (e) { }

  async function boot() {
    const L = window.Ledger;
    const loaded = await window.WBData.load();
    const snap = loaded.snap;
    if (!snap) { $('card-loading').textContent = '暂无数据 · 请运行 Start.cmd'; return; }
    const daily = (snap.local && snap.local.daily || []).filter(L.known);
    if (!daily.length) { $('card-loading').textContent = '本机暂无有效记录'; return; }
    const today = L.chinaDate();
    const row = daily.some(r => r.date === today) ? daily.find(r => r.date === today) : daily[daily.length - 1];
    const isToday = row.date === today;
    const day = row.date;
    const projs = (snap.local.projects || []).filter(r => r.date === day).sort((a, b) => b.tokens - a.tokens);
    const models = (snap.local.models || []).filter(r => r.date === day).sort((a, b) => b.tokens - a.tokens);
    const cost = L.cost(row, target);
    const avg = L.average(snap.priceProfile, target);
    // 与主站保持同一口径：有官方牌价按自身模型计费，无牌价按「已知模型加权实价均价」分桶兜底
    const blend = L.blendedRate(snap.local.models || []);
    let mix = null;
    if (models.length) { mix = 0; for (const m of models) { const c = L.rates[m.model] ? L.cost(m, m.model) : L.fallbackCost(m, blend); mix += c !== null ? c : 0; } }
    const money = n => '$' + (n < .01 ? n.toFixed(4) : n.toFixed(2));
    const costText = mix !== null ? money(mix) : (cost !== null ? money(cost) : (avg !== null ? '≈$' + (row.tokens * avg).toFixed(2) : '—'));

    $('card-date').innerHTML = '<b>' + day.slice(5).replace('-', '/') + '</b>' + (isToday ? '今日' : '最近记录');
    $('card-loading').hidden = true;
    $('card-body').hidden = false;
    $('card-stats').innerHTML =
      '<div class="stat hl"><small>今日 TOKEN</small><b>' + fmtCN(row.tokens) + '</b><span class="sub">' + (row.complete === false ? '部分记录 · 未结束不计' : '完整日桶') + '</span></div>'
      + '<div class="stat"><small>' + (mix !== null ? '混合实价' : 'API 等价 · ' + L.rates[target].name) + '</small><b>' + costText + '</b><span class="sub">' + (mix !== null ? '各模型实际单价合计' : 'Standard 文本估算') + '</span></div>'
      + '<div class="stat"><small>任务运行</small><b>' + runtime(row.activeMinutes) + '</b><span class="sub">区间并集 · 非在线时长</span></div>'
      + '<div class="stat"><small>项目 / 模型</small><b>' + projs.length + ' / ' + models.length + '</b><span class="sub">按日志目录与模型分组</span></div>';
    const ds = L.rangeDates(day, 7), idx = new Map(daily.map(r => [r.date, r])), max = Math.max(1, ...ds.map(d => (idx.get(d) || {}).tokens || 0));
    $('card-bars').innerHTML = ds.map(d => { const r = idx.get(d), v = r ? r.tokens : null; return '<div class="b' + (d === day ? ' today' : '') + (v === 0 ? ' zero' : '') + '" title="' + d + ' · ' + (v === null ? '未知' : fmt(v)) + '"><i style="height:' + (v ? Math.max(4, v / max * 100) : 3) + '%"></i><span>' + d.slice(8) + '</span></div>'; }).join('');
    $('card-projects').innerHTML = projs.length ? projs.slice(0, 4).map(p => '<div class="prow"><span class="dot"></span><span class="nm">' + L.escape(p.project) + '</span><span class="tm">' + runtime(p.activeMinutes) + '</span><b>' + compact(p.tokens) + '</b></div>').join('') : '<div class="prow"><span class="nm" style="color:var(--muted)">当日无项目明细</span></div>';
    $('card-models').innerHTML = models.length ? models.map(m => '<span class="chip">' + L.escape(m.model) + ' · ' + L.escape(m.effort) + ' <b>' + compact(m.tokens) + '</b></span>').join('') : '<span class="chip">当日无模型明细</span>';
    $('card-fresh').textContent = '数据 ' + (loaded.live ? '实时' : '快照') + ' ' + stamp((loaded.status && loaded.status.lastSuccessAt) || snap.capturedAt);
  }
  boot();
})();
