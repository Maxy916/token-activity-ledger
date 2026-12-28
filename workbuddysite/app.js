(() => {
  'use strict';
  const L = window.Ledger, $ = id => document.getElementById(id), esc = L.escape;
  const fmt = n => Number(n).toLocaleString('en-US');
  const fmtCN = n => { if (n === null || n === undefined) return '—'; const v = Number(n); if (!Number.isFinite(v) || v < 0) return '—'; if (v >= 1e8) return (v / 1e8).toFixed(1).replace(/\.0$/, '') + '亿'; if (v >= 1e4) return (v / 1e4).toFixed(1).replace(/\.0$/, '') + '万'; return v.toLocaleString('en-US'); };
  const pages = { overview: '总览', today: '今日档案', projects: '项目活动', models: '费用换算', bymodel: '模型用量', calc: '计价过程', stats: '使用统计', reset: '重置时间', pricing: '官方单价', profile: '个人资料', settings: '导出与设置' };
  const UPDATE_HELP = '双击「Start.cmd」：每次采集本机日志，核对当天及近 14 天的历史日期，再刷新快照并打开网页；历史日期需符合明细一致且不减少等条件才补充，已有存档不覆盖，有冲突时提示。若采集失败则沿用上次快照。\n可用 ChooseFolder.cmd 更换目录。直接双击 index.html 只读取上次快照，不自动采集。';
  // 本机设置兜底：换浏览器 / 打开预览链接时 localStorage 为空，用 user-config.js 恢复。
  // 仅在 key 不存在时写入；设置页后续修改写 localStorage，优先级更高。
  (function seedConfig() {
    const cfg = window.WB_USER_CONFIG;
    if (!cfg) return;
    const pairs = [
      ['wb-token-fx-v1', cfg.fx],
      ['wb-token-member-v1', cfg.member],
      ['wb-token-member-fees-v1', cfg.fees],
      ['wb-token-fx-history-v1', cfg.fxHistory],
      ['wb-token-target', cfg.target]
    ];
    try {
      for (const [key, value] of pairs) {
        if (value === undefined || value === null || localStorage.getItem(key) !== null) continue;
        localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
    } catch (e) { }
  })();

  const state = { snap: null, status: null, live: false, page: 'overview', date: L.chinaDate(), range: 'member', target: 'gpt-6-luna', currency: 'USD', fx: null, member: null };
  try { const t = localStorage.getItem('wb-token-target'); if (t && L.rates[t]) state.target = t; } catch (e) { }
  let index = new Map(), daily = [], detailPages = { projects: 1, models: 1 }, fees = [];

  const REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function countUp(el, target, fmtFn) {
    if (!el) return;
    el.textContent = (target === null || !Number.isFinite(target)) ? (fmtFn ? fmtFn(target) : '—') : fmtFn(target);
  }
  (function fxInit() { })();
  const status = s => { $('global-status').textContent = s; };
  const compact = fmtCN;
  const moneyNumber = n => { const d = n > 0 && n < .01 ? Math.min(10, Math.max(4, Math.ceil(-Math.log10(n)) + 1)) : 2; return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  const amount = n => n === null || !Number.isFinite(n) ? '—' : '$' + moneyNumber(n) + (state.currency === 'CNY' && state.fx ? ' / ¥' + moneyNumber(n * state.fx.rate) : '');
  const runtime = n => Number.isFinite(n) ? Math.floor(n / 60) + '小时 ' + n % 60 + '分' : '未知';
  const stamp = s => s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '时间未知';
  const selected = () => $('focus-date').value || L.chinaDate();
  const MEMBER_START = (window.WB_SNAPSHOT?.local?.daily?.[0]?.date || L.chinaDate()).slice(0,7)+'-01';
  const DISPLAY_START = '';
  const anchor = (y,m) => y+'-'+String(m).padStart(2,'0')+'-01';
  function memberPeriod(day) {
    const list = state.member;
    if (Array.isArray(list) && list.length) {
      const sorted = list.slice().sort((a, b) => a.from.localeCompare(b.from));
      const hit = sorted.find(p => day >= p.from && day <= p.to);
      if (hit) return { from: hit.from, to: hit.to, no: hit.no, ended: false, manual: true };
      const last = sorted[sorted.length - 1];
      if (day < sorted[0].from) return { from: sorted[0].from, to: sorted[0].to, no: sorted[0].no, ended: false, manual: true, notStarted: true };
      return { from: last.from, to: last.to, no: last.no, ended: true, endNo: last.no, endFrom: last.from, manual: true };
    }
    let y = Number(day.slice(0, 4)), m2 = Number(day.slice(5, 7)), start = anchor(y, m2);
    if (day < start) { m2 -= 1; if (m2 < 1) { m2 = 12; y -= 1; } start = anchor(y, m2); }
    if (start < MEMBER_START) start = MEMBER_START;
    let ny = y, nm = m2 + 1; if (nm > 12) { nm = 1; ny += 1; }
    let end = L.addDays(anchor(ny, nm), -1);
    if (start > end) end = start;
    return { from: start, to: end, no: (y - Number(MEMBER_START.slice(0,4))) * 12 + m2 - Number(MEMBER_START.slice(5,7)) + 1, ended: false, manual: false };
  }

  function avgPrice() { return L.average(state.snap && state.snap.priceProfile, state.target); }
  function rowCost(r) { if (!r) return null; const c = L.cost(r, state.target); return c !== null ? c : (r.tokens === 0 ? 0 : (avgPrice() !== null ? r.tokens * avgPrice() : null)); }
  const modelRows = () => (state.snap && state.snap.local ? state.snap.local.models : []) || [];
  // 已知模型加权实价均价：按全量模型明细算一次并缓存，避免每次渲染重复扫全表
  let blendRef = null, blendVal = null;
  function usageBlend() {
    if (blendRef === state.snap && blendVal) return blendVal;
    blendRef = state.snap; blendVal = L.blendedRate(modelRows());
    return blendVal;
  }
  // 混合实价（本站主口径）：每条模型明细行按该行自身模型的官方单价计费；
  // 无公开单价的行按「已知模型加权实价均价」兜底，且分短/长上下文桶 —— 不再跟随换算页选中的目标模型。
  function actualRowCost(r) {
    if (!r) return null;
    const c = L.rates[r.model] ? L.cost(r, r.model) : null;
    return c !== null ? c : L.fallbackCost(r, usageBlend());
  }
  function mixedCost(from, to) {
    const b = usageBlend();
    let total = 0, unknown = 0, hit = false;
    for (const r of modelRows()) {
      if (r.date < from || r.date > to) continue;
      const c = L.rates[r.model] ? L.cost(r, r.model) : L.fallbackCost(r, b);
      if (c === null) continue;
      total += c; hit = true;
      if (!L.rates[r.model]) unknown += r.tokens;
    }
    return hit ? { cost: total, unknownTokens: unknown } : null;
  }
  // 旧口径复算（仅用于「计价过程」页做前后对比）：只有 3 个官方价，其余按 Luna 样本均价兜底
  const LEGACY_RATES = new Set(['gpt-6-luna', 'gpt-6.1-sol', 'gpt-6-astra']);
  function legacyMixedCost(from, to) {
    const avg = L.average(state.snap && state.snap.priceProfile, 'gpt-6-luna');
    let total = 0, unknown = 0, hit = false;
    for (const r of modelRows()) {
      if (r.date < from || r.date > to) continue;
      let c = LEGACY_RATES.has(r.model) ? L.cost(r, r.model) : null;
      if (c === null) { c = avg !== null && r.tokens > 0 ? r.tokens * avg : null; unknown += r.tokens; }
      if (c === null) continue;
      total += c; hit = true;
    }
    return hit ? { cost: total, unknownTokens: unknown } : null;
  }
  function equivalent(rows, tokens) {
    if (!Number.isFinite(tokens)) return null;
    if (tokens === 0) return 0;
    let total = 0;
    for (const r of rows) { const c = rowCost(r); if (c === null) return null; total += c; }
    return total;
  }
  // Luna 等价：全部 Token 按 GPT-6 Luna 官方单价换算（推理档位不加价），不受换算模型选择影响
  function lunaCost(rows) { let total = 0; for (const r of rows) { const c = L.cost(r, 'gpt-6-luna'); if (c === null) return null; total += c; } return total; }
  // Sol 档等价：全部 Token 按 GPT-6.1 Sol 公开单价换算（Sol 为独立模型，单价高于 Luna）
  function solCost(rows) { let total = 0; for (const r of rows) { const c = L.cost(r, 'gpt-6.1-sol'); if (c === null) return null; total += c; } return total; }
  const coverageNote = s => !s.covered ? '暂无覆盖' : (s.covered === s.days && !s.partial ? '完整日桶' : '已记录 ' + s.covered + '/' + s.days + ' 天' + (s.partial ? ' · 含部分记录' : ' · 其余未知'));

  function rebuild() { daily = (state.snap && state.snap.local ? state.snap.local.daily : []) || []; index = new Map(daily.map(r => [r.date, r])); detailPages = { projects: 1, models: 1 }; }
  function getMetrics() {
    const day = selected(), all = daily.filter(L.known);
    const lifetime = all.length ? all.reduce((s, r) => s + r.tokens, 0) : null;
    const lifeMix = all.length ? mixedCost(all[0].date, all[all.length - 1].date) : null;
    const out = { life: { tokens: lifetime, cost: lifeMix ? lifeMix.cost : (lifetime === null ? null : equivalent(all, lifetime)), luna: all.length ? lunaCost(all) : null, sol: all.length ? solCost(all) : null, rows: all, unknownTokens: lifeMix ? lifeMix.unknownTokens : 0 } };
    for (const key of ['year', 'month', 'week', 'day']) {
      const from = L.periodStart(day, key), s = L.summary(daily, from, day), mix = s.covered ? mixedCost(from, day) : null;
      out[key] = { ...s, tokens: s.covered ? s.tokens : null, cost: mix ? mix.cost : (s.covered ? equivalent(s.rows, s.tokens) : null), luna: s.covered ? lunaCost(s.rows) : null, sol: s.covered ? solCost(s.rows) : null, unknownTokens: mix ? mix.unknownTokens : 0 };
    }
    return out;
  }
  function header() {
    const last = daily.length ? daily[daily.length - 1].date : null;
    const src = state.snap && state.snap.local || {};
    const cap = src.capturedAt || (state.snap ? state.snap.capturedAt : null);
    $('source-status').textContent = '本机 Codex 记录';
    $('sidebar-date').textContent = daily.length + ' 个日桶 · 最近 ' + (last || '暂无');
    const fresh = state.status && state.status.lastSuccessAt ? state.status.lastSuccessAt : cap;
    $('sidebar-fresh').textContent = (state.live ? '实时读取 · ' : '内嵌快照 · ') + '更新于 ' + stamp(fresh);
    const hasDetail = state.snap && state.snap.local && ((state.snap.local.projects || []).length || (state.snap.local.models || []).length);
    $('view-status').textContent = hasDetail ? '本机私有明细' : '本机汇总';
    $('snapshot-tag').textContent = '本机 Codex 日志' + ' · 采集 ' + stamp(cap) + ' · 最近记录 ' + (last || '未知') + (state.live ? ' · 实时模式' : '');
    $('latest-date').disabled = !last;
  }
  function table(headers, rows) { return '<table><thead><tr>' + headers.map(s => '<th scope="col">' + esc(s) + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') + '</tbody></table>'; }
  const empty = text => '<div class="empty">' + esc(text) + '</div>';
  function dateInfo(day) {
    const r = index.get(day), known = L.known(r), mix = known ? mixedCost(day, day) : null;
    return day + ' · ' + (known ? fmtCN(r.tokens) + ' Token' + (r.complete === false ? '（部分记录）' : '') : '未知')
      + (known ? ' · 实际费用 ' + amount(mix ? mix.cost : equivalent([r], r.tokens)) : '')
      + (known && r.activeMinutes !== undefined ? ' · 任务运行 ' + runtime(r.activeMinutes) : '');
  }
  const scrollToSelected = node => { node.scrollLeft = node.scrollWidth; };

  function chart() {
    const day = selected(), mp = memberPeriod(day);
    let ds;
    if (state.range === 'member') { let from = mp.from, to = mp.to < day ? mp.to : day; if (to < from) from = to; ds = L.dates(from, to); } else ds = L.rangeDates(day, state.range);
    ds = ds.filter(d => d >= DISPLAY_START);
    const vals = ds.map(d => L.known(index.get(d)) ? index.get(d).tokens : null), max = Math.max(1, ...vals.filter(Number.isFinite));
    const w = Math.max(400, $('chart').clientWidth || 1000, ds.length * 48 + 80), h = 260, left = 55, right = 24, top = 34, bottom = 32, pw = w - left - right, ph = h - top - bottom;
    const x = i => left + (ds.length === 1 ? pw / 2 : i / (ds.length - 1) * pw), y = n => top + ph - n / max * ph;
    let markup = '', axis = '', segment = [], paths = '', flows = '', dots = '', tips = '';
    for (let j = 0; j < 5; j++) { const yy = top + j * ph / 4; markup += '<line class="chart-grid" x1="' + left + '" x2="' + (w - right) + '" y1="' + yy + '" y2="' + yy + '"/>'; axis += '<text class="chart-label" x="' + (left - 9) + '" y="' + (yy + 4) + '" text-anchor="end">' + compact(Math.round(max * (1 - j / 4))) + '</text>'; }
    function flush() {
      if (!segment.length) return;
      const pts = segment.map(v => ({ x: x(v.i), y: y(v.n) }));
      let d;
      if (pts.length < 3) { d = pts.map((p, j) => (j ? 'L' : 'M') + p.x + ',' + p.y).join(' '); }
      else {
        d = 'M' + pts[0].x + ',' + pts[0].y;
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)], lo = Math.min(p1.y, p2.y), hi = Math.max(p1.y, p2.y);
          const c1x = p1.x + (p2.x - p0.x) / 6, c1y = Math.min(Math.max(p1.y + (p2.y - p0.y) / 6, lo), hi);
          const c2x = p2.x - (p3.x - p1.x) / 6, c2y = Math.min(Math.max(p2.y - (p3.y - p1.y) / 6, lo), hi);
          d += 'C' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1) + ' ' + p2.x.toFixed(1) + ',' + p2.y.toFixed(1);
        }
      }
      const base = top + ph;
      paths += '<path class="fx-area" d="' + d + 'L' + pts[pts.length - 1].x + ',' + base + 'L' + pts[0].x + ',' + base + 'Z"/>'
        + '<path class="fx-line" d="' + d + '" fill="none" stroke="#7d5ea6" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"/>';
      if (!REDUCED) flows += '<path class="fx-flow" d="' + d + '" fill="none" stroke="#7d5ea6" stroke-width="3.2"/>';
      segment = [];
    }
    const step = ds.length <= 31 ? 1 : Math.ceil(ds.length / 14);
    vals.forEach((v, i) => { if (v === null) flush(); else {
      segment.push({ i, n: v });
      const on = ds[i] === day;
      dots += '<circle class="chart-point' + (on ? ' active' : '') + '" data-date="' + ds[i] + '" tabindex="0" role="button" aria-label="' + ds[i] + '，' + fmt(v) + ' Token，选择日期" cx="' + x(i) + '" cy="' + y(v) + '" r="' + (on ? 5 : 3) + '" fill="' + (on ? '#5f4480' : '#7d5ea6') + '" stroke="#fffaf4" stroke-width="1.5"><title>' + ds[i] + ' · ' + fmt(v) + ' Token</title></circle>';
      if (i % step === 0) {
        const c = L.cost(index.get(ds[i]), 'gpt-6-luna');
        tips += '<text class="chart-tip" x="' + x(i) + '" y="' + (y(v) - 9) + '" text-anchor="middle">' + fmtCN(v) + '</text>';
        if (c !== null && v > 0) tips += '<text class="chart-tip" x="' + x(i) + '" y="' + (y(v) - 20) + '" text-anchor="middle">$' + moneyNumber(c) + '</text>';
      }
    } });
    flush();
    ds.forEach((d, i) => { markup += '<text class="chart-label" x="' + x(i) + '" y="' + (h - 8) + '" text-anchor="middle">' + d.slice(5) + '</text>'; });
    $('chart-axis').innerHTML = axis;
    $('chart').innerHTML = '<svg style="width:' + w + 'px" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="每日使用趋势，空白为未知"><defs><linearGradient id="fxArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7d5ea6" stop-opacity=".16"/><stop offset=".75" stop-color="#7d5ea6" stop-opacity=".025"/><stop offset="1" stop-color="#7d5ea6" stop-opacity="0"/></linearGradient></defs>' + markup + paths + flows + dots + tips + '</svg>';
    scrollToSelected($('chart'));
    if (!REDUCED) { const chart = $('chart'); chart.querySelectorAll('.fx-line').forEach(p => { try { const len = p.getTotalLength(); p.style.strokeDasharray = len; p.style.strokeDashoffset = len; p.getBoundingClientRect(); p.style.strokeDashoffset = '0'; } catch (e) {} }); const flows2 = chart.querySelectorAll('.fx-flow'); setTimeout(() => flows2.forEach(f => f.remove()), 3000); }
    $('chart-readout').textContent = dateInfo(selected());
    $('chart-caption').textContent = '本机 Codex · ' + ds[0] + ' 至 ' + ds[ds.length - 1] + ' · 未知日期断开' + (state.range === 'member' ? (mp.ended ? ' · 第 ' + mp.endNo + ' 期会员期（' + mp.endFrom + ' ~ ' + mp.to + '）已结束，待续订' : mp.no >= 1 ? ' · 第 ' + mp.no + ' 期会员期（' + mp.from + ' ~ ' + mp.to + (state.member ? '，手动设置' : '，按自然月展示') + '）' : ' · 会员期起始于 ' + MEMBER_START) : '');
    document.querySelectorAll('[data-range]').forEach(b => { const on = String(state.range) === b.dataset.range; b.classList.toggle('selected', on); b.setAttribute('aria-pressed', String(on)); });
    if ($('chart-details').open) chartTable();
  }
  function chartTable() {
    const ds = L.rangeDates(selected(), state.range);
    $('chart-data').innerHTML = table(['日期', 'Token', '覆盖', '任务运行', '实际费用 USD'], ds.map(d => { const r = index.get(d), known = L.known(r), mix = known ? mixedCost(d, d) : null; return [d, known ? fmtCN(r.tokens) : '未知', known ? (r.complete === false ? '部分记录' : '已记录') : '未知', known && r.activeMinutes !== undefined ? runtime(r.activeMinutes) : '—', mix ? amount(mix.cost) : (known ? amount(equivalent([r], r.tokens)) : '—')]; }));
  }
  function heatmap(id, n) {
    const ds = L.rangeDates(selected(), n).filter(d => d >= DISPLAY_START), max = Math.max(1, ...ds.map(d => (index.get(d) || {}).tokens || 0));
    $(id).innerHTML = ds.map(d => { const r = index.get(d), known = L.known(r), level = !known ? 'unknown' : r.tokens === 0 ? 'zero' : r.tokens / max > .66 ? 'level3' : r.tokens / max > .25 ? 'level2' : 'level1'; const label = dateInfo(d); return '<button class="heat-cell' + (d === selected() ? ' active' : '') + '" data-date="' + d + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"><span class="' + level + '"></span>' + d.slice(5) + '</button>'; }).join('');
    scrollToSelected($(id));
    $(id === 'heatmap' ? 'calendar-readout' : 'stats-readout').textContent = dateInfo(selected());
  }
  function mix() {
    const p = state.snap && state.snap.priceProfile;
    if (!p || !p.tokens || p.inputTokens === undefined || p.outputTokens === undefined) { $('mix-center').textContent = '待采集'; $('mix-legend').innerHTML = empty('尚无完整输入/输出费用样本'); return; }
    const ordinary = Math.max(0, (p.inputTokens || 0) - (p.cachedInputTokens || 0) - (p.cacheWriteInputTokens || 0)), cache = (p.cachedInputTokens || 0) + (p.cacheWriteInputTokens || 0), output = p.outputTokens || 0, total = ordinary + cache + output;
    const a = total ? ordinary / total * 100 : 0, b = total ? cache / total * 100 : 0;
    const lastDay = daily.length ? daily[daily.length - 1].date : null;
    const mix = lastDay ? mixedCost(L.addDays(lastDay, -13), lastDay) : null;
    $('mix-donut').style.background = 'conic-gradient(#b6a5cb 0 ' + a + '%,#a8cbb5 ' + a + '% ' + (a + b) + '%,#e9beac ' + (a + b) + '% 100%)';
    $('mix-center').textContent = amount(mix ? mix.cost : L.cost(p, state.target));
    $('mix-caption').textContent = fmt(p.tokens) + ' Token 样本 · ' + (mix ? '近 14 日混合实价' : 'Standard API 等价');
    $('mix-legend').innerHTML = [['普通输入', ordinary], ['缓存读写', cache], ['输出', output]].map(([name, n]) => '<p class="mix-row"><i class="mix-dot"></i><span>' + name + '</span><b>' + (total ? (n / total * 100).toFixed(1) : '0') + '%</b></p>').join('') + '<small>样本来自本机日志 · 不含账号总量</small>';
  }
  function projectPreview() {
    const day = selected();
    const xs = ((state.snap && state.snap.local ? state.snap.local.projects : []) || []).filter(r => r.date === day);
    const active = (index.get(day) || {}).activeMinutes;
    $('today-projects-title').textContent = day === L.chinaDate() ? '今日项目' : '所选日项目';
    $('active-summary').textContent = '任务运行时长 ' + runtime(active);
    $('project-table').innerHTML = xs.length ? '<div class="mini-projects">' + [...xs].sort((a, b) => b.tokens - a.tokens).slice(0, 5).map(r => '<div class="mini-project"><span class="project-icon">◇</span><div><b>' + esc(r.project) + '</b><small>' + runtime(r.activeMinutes) + '</small></div><strong>' + compact(r.tokens) + '</strong></div>').join('') + '</div>' : empty('该日本机没有项目记录。');
  }
  function inPeriod(r, kind) { const period = $(kind + '-period').value || 'member', day = selected(); if (period === 'all') return true; if (period === 'member') { const mp = memberPeriod(day); return r.date >= mp.from && r.date <= day; } return r.date >= L.periodStart(day, period) && r.date <= day; }
  function grouped(kind) {
    const isProject = kind === 'project', xs = (state.snap && state.snap.local ? state.snap.local[isProject ? 'projects' : 'models'] || [] : []), m = new Map(), q = ($(kind + '-search').value || '').trim().toLowerCase();
    for (const r of xs.filter(r => inPeriod(r, kind))) {
      const name = isProject ? r.project : r.model + ' · ' + r.effort;
      if (q && !name.toLowerCase().includes(q)) continue;
      const key = isProject ? r.project : r.model + '\0' + r.effort;
      if (!m.has(key)) m.set(key, { name, rows: [], tokens: 0, active: 0, activeKnown: false });
      const g = m.get(key); g.rows.push(r); g.tokens += r.tokens;
      if (r.activeMinutes !== undefined) { g.active += r.activeMinutes; g.activeKnown = true; }
    }
    const sort = $(kind + '-sort').value || 'tokens';
    return [...m.values()].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'zh-CN') : sort === 'active' ? b.active - a.active : b.tokens - a.tokens);
  }
  function details(kind) {
    const isProject = kind === 'project', name = isProject ? 'projects' : 'models', groups = grouped(kind), limit = 50, totalPages = Math.max(1, Math.ceil(groups.length / limit));
    detailPages[name] = Math.min(detailPages[name], totalPages);
    const num = detailPages[name], visible = groups.slice((num - 1) * limit, num * limit);
    $(kind + '-summary').textContent = groups.length + ' 个' + (isProject ? '项目' : '模型与档位') + '分组 · ' + fmtCN(groups.reduce((s, r) => s + r.tokens, 0)) + ' Token · 第 ' + num + '/' + totalPages + ' 页';
    $(name + '-detail').innerHTML = visible.length ? table(isProject ? ['项目', 'Token', '任务运行时长', '等价费用 USD（按目标模型全量换算）'] : ['模型 · 档位', 'Token', '输入 / 缓存读取 / 输出', '等价费用 USD（按目标模型全量换算）'], visible.map(g => [esc(g.name), fmtCN(g.tokens), isProject ? runtime(g.activeKnown ? g.active : undefined) : ['inputTokens', 'cachedInputTokens', 'outputTokens'].map(k => g.rows.every(r => r[k] !== undefined) ? fmtCN(g.rows.reduce((s, r) => s + r[k], 0)) : '未知').join(' / '), amount(equivalent(g.rows, g.tokens))])) : empty('此期间暂无可见明细。所有数据只在本机计算。');
    $(kind + '-pager').innerHTML = groups.length > limit ? '<button class="secondary" data-kind="' + kind + '" data-step="-1" ' + (num === 1 ? 'disabled' : '') + '>上一页</button><span>' + num + ' / ' + totalPages + '</span><button class="secondary" data-kind="' + kind + '" data-step="1" ' + (num === totalPages ? 'disabled' : '') + '>下一页</button>' : '';
  }
  function price() {
    const r = L.rates[state.target];
    $('price-detail').innerHTML = '<p><b>' + esc(r.name) + '</b> · Standard · 每百万 Token：输入 $' + r.input.toFixed(3) + '，缓存读取 $' + r.cached.toFixed(3) + '，缓存写入 $' + r.write.toFixed(3) + '，输出 $' + r.output.toFixed(3) + '。</p><p>费用 = 未缓存输入 × 输入价 + 缓存读取 × 读取价 + 缓存写入 × 写入价 + 输出 × 输出价。推理 Token 已包含在输出中，不重复计费。</p><p>单次输入超过 272,000 Token 时，该次请求输入及缓存价格 ×2、输出 ×1.5。推理档位（low / medium / high 等）不改变 Standard 文本单价，只反映日志中的真实设置。</p><a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noreferrer">查看官方单价 ↗</a>';
  }
  function statistics() {
    const through = selected(), rows = daily.filter(r => r.date <= through && L.known(r)), tokens = rows.reduce((s, r) => s + r.tokens, 0);
    const activeRows = rows.filter(r => r.activeMinutes !== undefined), mins = activeRows.reduce((s, r) => s + r.activeMinutes, 0);
    const longT = rows.reduce((s, r) => s + (r.priceBuckets ? r.priceBuckets.long.tokens : 0), 0), inT = rows.reduce((s, r) => s + (r.inputTokens || 0), 0), cachedT = rows.reduce((s, r) => s + (r.cachedInputTokens || 0), 0);
    $('stats-detail').innerHTML = [['已记录 Token', rows.length ? fmtCN(tokens) : '未知', '截至 ' + through], ['任务运行时长', activeRows.length ? runtime(mins) : '未知', '截至 ' + through], ['有使用记录', rows.filter(r => r.tokens > 0).length + ' 天', '截至 ' + through], ['已确认零值', rows.filter(r => r.tokens === 0 && r.complete !== false).length + ' 天', '截至 ' + through], ['长上下文占比', tokens > 0 ? (longT / tokens * 100).toFixed(1) + '%' : '未知', '>272K 部分 · 计价更高'], ['缓存命中率', inT > 0 ? (cachedT / inT * 100).toFixed(1) + '%' : '未知', '缓存输入 / 总输入']].map(([label, value, note]) => '<article class="stat-box"><small>' + label + '</small><b>' + value + '</b><small>' + note + '</small></article>').join('');
    heatmap('stats-heatmap', 90);
    const s = L.summary(daily, L.addDays(through, -89), through);
    $('coverage-detail').innerHTML = '<h3>覆盖情况</h3><p>最近 90 天 ' + coverageNote(s) + '。本机日志的「0」只表示采集范围内没有记录，并不证明其他设备或普通 ChatGPT 未使用。</p><p>任务区间按每日并集统计；项目间重叠时长不会在每日总量重复累计，项目时长之和可能大于每日并集。</p>';
  }
  // 官方各模型 · 各速度档单价（每百万 Token · 短上下文 · 美元），核对于 2026-12-13
  // 来源 developers.openai.com/api/docs/pricing.md；模型 ID 经 /api/docs/models.md 核对。
  // std = [输入, 缓存读取, 缓存写入 30m, 输出]；可用档位的倍率：Batch/Flex 0.5×、Fast 2×、Ultrafast 依模型而定。
  // 6.3 Astra 与 6.2 Astra / Sol 不支持 Flex；6.3 Astra 不支持 Ultrafast。
  const PRICING = {
    models: [
      { key: 'gpt-6-luna', name: 'GPT-6 Luna', std: [0.10, 0.01, 0.125, 0.50], uf: false },
      { key: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', std: [8.00, 0.40, 10.00, 40.00], uf: false },
      { key: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', std: [8.00, 0.40, 10.00, 40.00], uf: true, ufMult: 3 },
      { key: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', std: [2.00, 0.10, 2.50, 10.00], uf: true, ufMult: 3 },
      { key: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', std: [1.00, 0.05, 1.25, 5.00], uf: false },
      { key: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', std: [2.00, 0.10, 2.50, 10.00], uf: true },
      { key: 'gpt-6-sol', name: 'GPT-6 Sol', std: [2.00, 0.20, 2.50, 10.00], uf: false },
      { key: 'gpt-6-astra', name: 'GPT-6 Astra', std: [10.00, 1.00, 12.50, 50.00], uf: true },
      { key: 'gpt-5.6-luna', name: 'GPT-5.6 Luna', std: [0.20, 0.02, 0.25, 1.20], uf: false },
      { key: 'gpt-5.6-terra', name: 'GPT-5.6 Terra', std: [2.00, 0.20, 2.50, 12.00], uf: false },
      { key: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', std: [5.00, 0.50, 6.25, 30.00], uf: false }
    ],
    tiers: [
      { name: 'Standard', mult: 1 }, { name: 'Batch', mult: 0.5 }, { name: 'Flex', mult: 0.5 }, { name: 'Fast', mult: 2 }, { name: 'Ultrafast', mult: 6 }
    ]
  };
  function pricingTable() {
    const money2 = n => '$' + n.toFixed(n < 1 ? (n < 0.01 ? 4 : 3) : 2);
    const rows = [];
    for (const m of PRICING.models) for (const t of PRICING.tiers) {
      const head = esc(m.name) + ' <code class="model-id">' + esc(m.key) + '</code>';
      const noFlex = t.name === 'Flex' && ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol'].includes(m.key);
      if (noFlex || (t.name === 'Ultrafast' && !m.uf)) {
        const note = noFlex || m.key === 'gpt-6.3-astra' ? '不支持' : '官方未列';
        rows.push([head, '<span class="tier-tag">' + t.name + '</span>', ...Array(4).fill('<span class="muted">' + note + '</span>')]);
        continue;
      }
      const mult = t.name === 'Ultrafast' && m.ufMult ? m.ufMult : t.mult;
      const p = m.std.map(v => v * mult);
      rows.push([head, '<span class="tier-tag">' + t.name + '</span>', money2(p[0]), money2(p[1]), money2(p[2]), money2(p[3])]);
    }
    $('pricing-detail').innerHTML = table(['模型', '速度档', '输入', '缓存读取', '缓存写入 30m', '输出'], rows)
      + '<p class="muted" style="margin-top:10px">每百万 Token · 短上下文（≤272K）· 美元，核对于 2026-12-13。缓存写入另有 12h 价（本站不采用：本机日志不区分 30m / 12h）。长上下文（&gt;272K）输入与缓存 ×2、输出 ×1.5；区域驻留 / FedRAMP 端点额外 +10%。GPT-6.3 Astra 与 6.2 Astra / Sol 不支持 Flex；6.3 Astra 不支持 Ultrafast。Ultrafast：GPT-6 Astra / 6.1 Sol 为 6×，GPT-6.2 Astra / Sol 为 3× 促销（至 2027-02-28，之后 6×）；GPT-6 Sol 的 2× 属 Fast，官方未列 Ultrafast。以上为 API 文本 Token 价，不代表订阅费用。</p>';
  }
  // 模型用量：按日志内实际模型名聚合本机可见明细（跨日期、跨档位）
  function modelUsage() {
    const xs = (state.snap && state.snap.local ? state.snap.local.models : []) || [];
    const m = new Map();
    let total = 0;
    for (const r of xs) {
      const k = r.model || '未知';
      if (!m.has(k)) m.set(k, { name: k, tokens: 0, input: 0, cached: 0, output: 0, rows: [] });
      const g = m.get(k);
      g.tokens += r.tokens || 0; g.input += r.inputTokens || 0; g.cached += r.cachedInputTokens || 0; g.output += r.outputTokens || 0;
      g.rows.push(r); total += r.tokens || 0;
    }
    const groups = [...m.values()].sort((a, b) => b.tokens - a.tokens);
    const sumCost = (rows, model) => { let t = 0; for (const r of rows) { const c = model ? L.cost(r, model) : actualRowCost(r); if (c === null) return null; t += c; } return t; };
    const lastDay = daily.length ? daily[daily.length - 1].date : L.chinaDate();
    $('bymodel-summary').textContent = groups.length + ' 个模型 · ' + fmtCN(total) + ' Token · 全部本机可见记录（截至 ' + lastDay + '）';
    const inTotal = groups.reduce((s, g) => s + g.input, 0), cacheTotal = groups.reduce((s, g) => s + g.cached, 0);
    const pricedTokens = groups.filter(g => L.rates[g.name]).reduce((s, g) => s + g.tokens, 0);
    const longTokens = xs.reduce((s, r) => s + (r.priceBuckets ? r.priceBuckets.long.tokens || 0 : 0), 0);
    $('bymodel-stats').innerHTML = [
      ['模型数', String(groups.length), '按日志内实际模型名'],
      ['Token 合计', fmtCN(total), '跨全部日期与档位'],
      ['缓存命中率', inTotal > 0 ? (cacheTotal / inTotal * 100).toFixed(1) + '%' : '未知', '缓存读取 / 总输入'],
      ['官方单价覆盖', total > 0 ? (pricedTokens / total * 100).toFixed(1) + '%' : '—', fmtCN(pricedTokens) + ' Token 有牌价'],
      ['混合实价', amount(sumCost(xs, null)), '各模型按自身单价'],
      ['Luna 等价', amount(sumCost(xs, 'gpt-6-luna')), '全部按 Luna 重算'],
      ['Sol 等价', amount(sumCost(xs, 'gpt-6.1-sol')), '仅对照'],
      ['长上下文 Token', fmtCN(longTokens), '>272K · 价格更高']
    ].map(([a, b, c]) => '<article class="stat-box"><small>' + a + '</small><b>' + b + '</b><small>' + c + '</small></article>').join('');
    $('bymodel-detail').innerHTML = groups.length ? table(
      ['模型', 'Token', '占比', '输入 / 缓存 / 输出', '混合实价', 'Luna 等价', 'Sol 等价'],
      groups.map(g => [
        esc(g.name) + (L.rates[g.name]
          ? '<small class="rate-sub">$' + L.rates[g.name].input.toFixed(2) + ' / $' + L.rates[g.name].output.toFixed(2) + ' · 输入 / 输出</small>'
          : ' <span class="tier-tag">无公开单价</span>'),
        fmtCN(g.tokens),
        total > 0 ? (g.tokens / total * 100).toFixed(1) + '%' : '—',
        [g.input, g.cached, g.output].map(v => fmtCN(v)).join(' / '),
        amount(sumCost(g.rows, null)), amount(sumCost(g.rows, 'gpt-6-luna')), amount(sumCost(g.rows, 'gpt-6.1-sol'))
      ])) : empty('暂无可见模型明细。所有数据只在本机计算。');
    $('bymodel-note').textContent = '官方牌价核对于 2026-12-13（' + Object.keys(L.rates).length + ' 个模型，见「官方单价」页）。混合实价按当前公开单价估算各模型记录，不还原历史价格；无公开单价的行按「已知模型加权实价均价」分短 / 长上下文桶兜底（不随换算页选中的模型变化），详见「计价过程」页。Luna / Sol 等价是一律按单一模型单价重算的对照值，不代表真实账单。会话内切换模型已按每条记录的实际模型归属。';
  }
  function resetInfo() {
    const today = L.chinaDate();
    const mp = memberPeriod(today);
    if (mp.ended) return { mp, today, ended: true, manual: !!state.member, nextRenew: '', daysLeft: 0, progress: 100, daysElapsed: 0, daysTotal: 0 };
    const [y, m] = mp.from.split('-').map(Number);
    let ny = y, nm = m + 1; if (nm > 12) { nm = 1; ny += 1; }
    const nextRenew = anchor(ny, nm);
    const dayMs = 86400000;
    const toMs = s => Date.parse(s + 'T00:00:00Z');
    const daysTotal = Math.round((toMs(mp.to) - toMs(mp.from)) / dayMs) + 1;
    const daysElapsed = Math.max(0, Math.round((toMs(today) - toMs(mp.from)) / dayMs)) + 1;
    const daysLeft = Math.round((toMs(state.member ? mp.to : nextRenew) - toMs(today)) / dayMs);
    const progress = Math.max(0, Math.min(100, (daysElapsed - 1) / Math.max(1, daysTotal - 1) * 100));
    return { mp, nextRenew, today, daysLeft, progress, daysElapsed, daysTotal, ended: false, manual: !!state.member };
  }
  function resetPeriod() {
    const r = resetInfo();
    $('reset-detail').innerHTML =
      '<div class="stats-grid">' +
      '<article class="stat-box"><small>参考起点</small><b>' + MEMBER_START + '</b><small>首条记录所在月</small></article>' +
      '<article class="stat-box"><small>' + (r.ended ? '上期会员期' : '当前会员期') + '</small><b>第 ' + (r.ended ? r.mp.endNo : r.mp.no) + ' 期</b><small>' + (r.ended ? r.mp.endFrom : r.mp.from) + ' ~ ' + r.mp.to + (r.ended ? ' · 已结束' : '') + '</small></article>' +
      '<article class="stat-box"><small>' + (r.ended ? '续订状态' : (r.manual ? '本期结束日' : '下月开始')) + '</small><b>' + (r.ended ? '待续订' : (r.manual ? r.mp.to : r.nextRenew)) + '</b><small>' + (r.ended ? '续订后请更新设置' : (r.manual ? '起止由设置页维护' : '距今天 ' + r.daysLeft + ' 天')) + '</small></article>' +
      '<article class="stat-box"><small>本周期已过</small><b>' + (r.ended ? '—' : r.daysElapsed + ' / ' + r.daysTotal + ' 天') + '</b><small>' + (r.ended ? '等待续订' : '进度 ' + r.progress.toFixed(0) + '%') + '</small></article>' +
      '</div>' +
      '<article class="panel rules" style="margin-top:14px"><h3>' + (r.ended ? '周期已结束' : '当前周期进度') + '</h3>' +
      '<div class="reset-ring-wrap"><div class="reset-ring" style="--p:' + r.progress.toFixed(0) + '"><span class="reset-ring-num">' + r.progress.toFixed(0) + '%</span></div><div class="reset-ring-info"><p>第 ' + (r.ended ? r.mp.endNo : r.mp.no) + ' 期会员期（' + (r.ended ? r.mp.endFrom : r.mp.from) + ' ~ ' + r.mp.to + '）' + (r.ended ? '已结束，等待续订' : '') + '</p><p class="muted">' + (r.ended ? '续订后请到「设置 → 订阅周期」更新起止日期' : '已过 ' + r.daysElapsed + ' / ' + r.daysTotal + ' 天 · ' + (r.manual ? '距本期结束 ' : '距下月开始 ') + r.daysLeft + ' 天') + '</p></div></div>' +
      '<div class="progress-bar"><i style="width:' + r.progress.toFixed(1) + '%"></i></div>' +
      '<p>请在设置里填写实际订阅周期。未设置时按自然月展示，无法检测账号重置。</p></article>';
  }
  function collectionStatus() {
    const info = window.WB_SOURCE || {};
    const captured = state.snap?.local?.capturedAt || state.snap?.capturedAt;
    const result = info.capturedAt && info.capturedAt !== captured ? 'stale' : info.result;
    const labels = {
      ok:'采集成功', demo:'合成示例 · 未读取个人日志', conflict:'部分历史记录有冲突，已保留原记录',
      failed:'采集失败，未更新快照', missing:'未找到可读的会话日志，未更新快照',
      cancelled:'已取消选择，未更新快照', stale:'快照与本次采集不一致，请重新运行 Start.cmd'
    };
    const method = {default:'默认目录', CODEX_HOME:'环境变量 CODEX_HOME', manual:'手动选择'};
    $('collection-result').textContent = labels[result] || '未获取启动状态，请双击 Start.cmd';
    $('collection-result').toggleAttribute('data-warning', !['ok','demo'].includes(result));
    $('collection-time').textContent = captured ? '当前快照 · ' + stamp(captured) + '（上海时间）' : '暂无快照';
    $('collection-location').hidden = !info.path || result === 'cancelled';
    $('collection-method').textContent = (['ok','conflict'].includes(result) ? '数据目录' : '尝试目录') + ' · ' + (method[info.source] || '');
    $('collection-path').textContent = info.path || '';
    if (result === 'demo') $('collection-help').textContent = '要查看自己的数据，请双击 Start.cmd。';
  }

  function health() {
    collectionStatus();
    const c = (state.snap && state.snap.coverage) || {}, st = state.status || {}, kb = n => (n === undefined || n === null) ? '未知' : (n / 1024).toFixed(1) + ' KB';
    $('health-detail').innerHTML = '<p>本机日志：' + (c.start ? c.start + ' 至 ' + c.end : '覆盖未知') + ' · ' + (c.complete === true ? '文件扫描完整' : c.complete === false ? '扫描存在缺口' : '完整性未知') + ' · 归日时区 ' + (c.timezone || 'Asia/Shanghai') + '</p>'
      + [['skippedFiles', '无法读取文件'], ['malformedLines', '无效记录'], ['repeatedNotifications', '已排除重复通知'], ['interruptedTasks', '未完成任务'], ['unattributedReports', '缺少累计计数']].map(([k, label]) => '<p>' + label + '：' + (c[k] === undefined ? '未知' : fmt(c[k])) + '</p>').join('')
      + '<p>数据模式：' + (state.live ? 'HTTP 实时读取' : '内嵌快照（运行 Start.cmd 同步）') + '</p>'
      + '<p>本机最近成功采集：' + (stamp(st.lastSuccessAt || state.snap?.local?.capturedAt || state.snap?.capturedAt)) + ' · 累计采集 ' + (st.localDays ?? daily.length) + ' 天 · 私有汇总 ' + kb(st.privateBytes) + ' / 公开汇总 ' + kb(st.publicBytes) + '</p>'
      + '<p>官方账号快照停更于 ' + (st.officialCapturedAt ? st.officialCapturedAt.slice(0, 10) : '未知') + '，已从本站移除（陈旧数据会造成误导）。</p>'
      + '<p><strong>统计口径</strong>：只统计本机可见的会话日志，按上海时间归日。每次重扫近 14 天，保留已合并的历史记录。未读取账号汇总。</p>';
  }

  function todayHero() {
    const day = selected(), row = index.get(day), known = L.known(row);
    const isToday = day === L.chinaDate();
    const projs = ((state.snap && state.snap.local ? state.snap.local.projects : []) || []).filter(r => r.date === day);
    const models = ((state.snap && state.snap.local ? state.snap.local.models : []) || []).filter(r => r.date === day);
    const dayMix = mixedCost(day, day);
    const yest = index.get(L.addDays(day, -1));
    const last7 = L.rangeDates(day, 7).map(d => index.get(d)).filter(r => L.known(r) && r.date !== day);
    const avg7 = last7.length ? last7.reduce((s, r) => s + r.tokens, 0) / last7.length : null;
    const cost7 = last7.map(r => mixedCost(r.date, r.date)).filter(Boolean);
    const avgCost7 = cost7.length ? cost7.reduce((s, x) => s + x.cost, 0) / cost7.length : null;
    const delta = (value, base) => {
      if (value === null || value === undefined || !(value >= 0) || base === null || base === undefined || !(base > 0)) return '<span class="hero-delta flat">对比基准未知</span>';
      const p = (value - base) / base * 100;
      const cls = Math.abs(p) < 0.5 ? 'flat' : p > 0 ? 'up' : 'down';
      return '<span class="hero-delta ' + cls + '">' + (p >= 0 ? '+' : '') + p.toFixed(1) + '% ' + (cls === 'up' ? '高于' : cls === 'down' ? '低于' : '持平') + '</span>';
    };
    const partial = known && row.complete === false;
    $('today-hero').innerHTML =
      '<article class="hero-card hero-main"><div class="card-label"><span class="round-icon"><svg class="icon"><use href="#i-coins"/></svg></span><span>' + (isToday ? '今日 Token' : day + ' Token') + '</span></div><strong>' + (known ? fmtCN(row.tokens) : '—') + '</strong><small>' + (known ? (partial ? '当天部分记录 · 未结束任务不计入' : '当天完整记录') : '该日无记录') + '</small>' + (known ? delta(row.tokens, yest && yest.tokens > 0 ? yest.tokens : null) : '') + '</article>'
      + '<article class="hero-card"><div class="card-label"><span class="round-icon sage"><svg class="icon"><use href="#i-chart"/></svg></span><span>API 等价费用</span></div><strong>' + (known ? amount(dayMix ? dayMix.cost : equivalent([row], row.tokens)) : '—') + '</strong><small id="hero-cost-name">' + (dayMix ? '混合实价 · Standard' : L.rates[state.target].name + ' · Standard') + '</small>' + (avgCost7 !== null && known ? delta(dayMix ? dayMix.cost : null, avgCost7) : '<span class="hero-delta flat">7 日均值未知</span>') + '</article>'
      + '<article class="hero-card"><div class="card-label"><span class="round-icon blue"><svg class="icon"><use href="#i-clock"/></svg></span><span>任务运行时长</span></div><strong>' + (row && row.activeMinutes !== undefined ? runtime(row.activeMinutes) : '未知') + '</strong><small>任务区间并集 · 非在线时长</small></article>'
      + '<article class="hero-card"><div class="card-label"><span class="round-icon"><svg class="icon"><use href="#i-folder"/></svg></span><span>活跃项目 / 模型</span></div><strong>' + projs.length + ' / ' + models.length + '</strong><small>按日志目录与模型分组</small></article>';
    const mt = models.length ? table(['模型 · 档位', 'Token', '占比', '实际费用'], [...models].sort((a, b) => b.tokens - a.tokens).map(r => [esc(r.model + ' · ' + r.effort), fmtCN(r.tokens), known && row.tokens ? (r.tokens / row.tokens * 100).toFixed(1) + '%' : '—', amount(actualRowCost(r))])) : empty('该日本机没有模型记录。');
    $('today-models').innerHTML = mt;
    $('today-active-note').textContent = '目录名来自本机日志 · 时长区间并集';
    $('today-projects').innerHTML = projs.length ? '<div class="mini-projects">' + [...projs].sort((a, b) => b.tokens - a.tokens).map(r => '<div class="mini-project"><span class="project-icon">◇</span><div><b>' + esc(r.project) + '</b><small>运行 ' + runtime(r.activeMinutes) + ' · ' + esc(r.date) + '</small></div><strong>' + compact(r.tokens) + '</strong></div>').join('') + '</div>' : empty('该日本机没有项目记录。');
    const ds = L.rangeDates(day, 7), max = Math.max(1, ...ds.map(d => (L.known(index.get(d)) ? index.get(d).tokens : 0)));
    $('today-compare').innerHTML = ds.map(d => { const r = index.get(d), known = L.known(r); return '<div class="compare-row' + (d === day ? ' today' : '') + '"><span>' + d.slice(5) + (d === day ? ' · 今日' : '') + '</span><div class="compare-bar"><i style="width:' + (known ? Math.max(2, r.tokens / max * 100) : 0) + '%"></i></div><b>' + (known ? compact(r.tokens) : '未知') + '</b></div>'; }).join('')
      + '<p class="muted" style="margin-top:10px">昨日 ' + (L.known(yest) ? compact(yest.tokens) : '未知') + ' · 近 7 日均值 ' + (avg7 !== null ? compact(Math.round(avg7)) : '未知') + ' · 含今日当天未结束任务的部分记录</p>';
  }

  // ===== 计价过程：公式 · 真实代入 · 口径对比 · 可调配比 =====
  const BLEND_KEYS = ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6.3-astra'];
  const BLEND_LABEL = { 'gpt-6-luna': 'GPT-6 Luna', 'gpt-6.1-terra': 'GPT-6.1 Terra', 'gpt-6.1-sol': 'GPT-6.1 Sol', 'gpt-6-astra': 'GPT-6 Astra', 'gpt-6.3-astra': 'GPT-6.3 Astra' };
  const BLEND_PRESETS = {
    lt: { 'gpt-6-luna': 70, 'gpt-6.1-terra': 30, 'gpt-6.1-sol': 0, 'gpt-6-astra': 0, 'gpt-6.3-astra': 0 },
    ls: { 'gpt-6-luna': 70, 'gpt-6.1-terra': 0, 'gpt-6.1-sol': 30, 'gpt-6-astra': 0, 'gpt-6.3-astra': 0 },
    sol: { 'gpt-6-luna': 0, 'gpt-6.1-terra': 0, 'gpt-6.1-sol': 100, 'gpt-6-astra': 0, 'gpt-6.3-astra': 0 },
    even: { 'gpt-6-luna': 20, 'gpt-6.1-terra': 20, 'gpt-6.1-sol': 20, 'gpt-6-astra': 20, 'gpt-6.3-astra': 20 }
  };
  let blendPreset = 'lt', blendWeights = { ...BLEND_PRESETS.lt };
  const usd2 = n => '$' + n.toFixed(2), usd6 = n => '$' + n.toFixed(6);
  function equivRows(rows, model) { let t = 0; for (const r of rows) { const c = L.cost(r, model); if (c === null) return null; t += c; } return t; }
  function memberDaily() { const set = new Set(memberUnionDays()); return daily.filter(r => set.has(r.date) && L.known(r)); }

  function renderBlend() {
    const keys = BLEND_KEYS, dAll = daily.filter(L.known);
    const E = {}; for (const k of keys) E[k] = equivRows(dAll, k);
    let weights;
    if (blendPreset === 'actual') {
      const counts = {}; for (const k of keys) counts[k] = 0;
      let sum = 0;
      for (const r of modelRows()) if (counts[r.model] !== undefined) { counts[r.model] += r.tokens || 0; sum += r.tokens || 0; }
      weights = {}; for (const k of keys) weights[k] = sum > 0 ? counts[k] / sum * 100 : 0;
      $('blend-actual-note').textContent = '按五个模型在本机日志中的 Token 占比；未识别模型与其余型号不纳入该场景（' + fmtCN(sum) + ' Token 参与归一化）。';
    } else {
      weights = blendPreset === 'custom' ? { ...blendWeights } : { ...(BLEND_PRESETS[blendPreset] || BLEND_PRESETS.lt) };
      $('blend-actual-note').textContent = '';
    }
    let wsum = keys.reduce((s, k) => s + Math.max(0, Number(weights[k]) || 0), 0);
    if (wsum <= 0) { weights = { ...BLEND_PRESETS.lt }; wsum = 100; }
    let total = 0, ok = true;
    const lines = keys.map(k => {
      const w = Math.max(0, Number(weights[k]) || 0) / wsum;
      if (E[k] === null) ok = false;
      total += w * (E[k] || 0);
      const el = $('blend-' + k); if (el && document.activeElement !== el) el.value = String(Math.round(weights[k]));
      return '<div class="blend-row"><span>' + esc(BLEND_LABEL[k]) + '</span><div class="blend-track"><i style="width:' + (w * 100).toFixed(1) + '%"></i></div><b>' + (w * 100).toFixed(0) + '%</b><em>' + (E[k] === null ? '—' : usd2(E[k])) + '</em></div>';
    }).join('');
    $('blend-bars').innerHTML = lines;
    document.querySelectorAll('[data-blend-preset]').forEach(btn => btn.classList.toggle('selected', btn.dataset.blendPreset === blendPreset));
    const tokens = dAll.reduce((s, r) => s + r.tokens, 0);
    $('blend-total').textContent = ok ? usd2(total) : '—';
    $('blend-unit').textContent = ok && tokens > 0 ? '$' + (total / tokens * 1e6).toFixed(4) + ' / 百万 Token（隐含单价 · 含缓存读取）' : '—';
    // 回本倍数只作 what-if：主卡「会员值不值」仍固定按 Luna 等价
    const fee = fees.reduce((s, e) => s + e.usd, 0), mDaily = memberDaily();
    let mCost = 0, mOk = true;
    for (const k of keys) { const v = equivRows(mDaily, k); if (v === null) mOk = false; mCost += (Math.max(0, Number(weights[k]) || 0) / wsum) * (v || 0); }
    $('blend-worth').textContent = ok && mOk && fee > 0
      ? '若用此配比替代 Luna：会员期等价 ' + usd2(mCost) + ' ÷ 会费 ' + usd2(fee) + ' = ' + (mCost / fee).toFixed(1) + '×（仅演示，主卡仍按 Luna）'
      : '录入会费后，这里会显示「若按此配比的回本倍数」；主卡口径不受影响。';
  }

  // 把「混合实价合计」逐层拆到能手工对账：按模型 / 按费用分项 / 按短长上下文 / 按兜底
  function costBreakdown() {
    const rows = modelRows(), blend = usageBlend();
    const byModel = new Map(), parts = { ordinary: 0, cached: 0, write: 0, output: 0 };
    let shortUsd = 0, longUsd = 0, knownUsd = 0, fallbackUsd = 0, total = 0, tokens = 0, cachedTokens = 0, outputTokens = 0;
    for (const r of rows) {
      const model = r.model || '未知', rate = L.rates[model];
      if (!byModel.has(model)) byModel.set(model, { name: model, rows: 0, tokens: 0, cost: 0, priced: !!rate });
      const g = byModel.get(model);
      let c;
      if (rate) {
        c = L.cost(r, model);
        if (c === null) continue;
        const s = L.costParts({ ...L.blank(), ...(r.priceBuckets ? r.priceBuckets.short : r) }, rate, false);
        const l = r.priceBuckets ? L.costParts({ ...L.blank(), ...r.priceBuckets.long }, rate, true) : null;
        for (const p of [s, l]) if (p) { parts.ordinary += p.ordinaryUsd; parts.cached += p.cachedUsd; parts.write += p.writeUsd; parts.output += p.outputUsd; }
        if (s) shortUsd += s.totalUsd;
        if (l) longUsd += l.totalUsd;
        knownUsd += c;
      } else {
        c = L.fallbackCost(r, blend);
        if (c === null) continue;
        fallbackUsd += c;
      }
      g.rows++; g.tokens += r.tokens || 0; g.cost += c;
      total += c; tokens += r.tokens || 0; cachedTokens += r.cachedInputTokens || 0; outputTokens += r.outputTokens || 0;
    }
    return { byModel: [...byModel.values()].sort((a, b) => b.cost - a.cost), parts, shortUsd, longUsd, knownUsd, fallbackUsd, total, tokens, cachedTokens, outputTokens, blend };
  }

  function calcPage() {
    const dAll = daily.filter(L.known), mRows = modelRows(), b = usageBlend();
    const from = dAll.length ? dAll[0].date : '—', to = dAll.length ? dAll[dAll.length - 1].date : '—';
    $('calc-range').textContent = from + ' ~ ' + to + ' · ' + dAll.length + ' 个日桶 · ' + mRows.length + ' 条模型明细行';

    // ---- A. 用一条真实明细逐项代入 ----
    const candidates = mRows.filter(r => L.rates[r.model] && r.priceBuckets && r.tokens > 0);
    const sample = candidates.filter(r => (r.priceBuckets.long.tokens || 0) > 0 && (r.priceBuckets.short.tokens || 0) > 0).sort((a, c) => c.tokens - a.tokens)[0]
      || candidates.sort((a, c) => c.tokens - a.tokens)[0];
    if (sample) {
      const rate = L.rates[sample.model];
      const partBlock = (title, c, long) => {
        const p = L.costParts({ ...L.blank(), ...c }, rate, long);
        if (!p) return '';
        const q = v => '$' + v.toFixed(3);
        return '<pre class="formula calc-sub">' + esc(title) + '\n'
          + '  未缓存输入 = ' + fmt(p.ordinary + p.cached + p.write) + ' − ' + fmt(p.cached) + ' − ' + fmt(p.write) + ' = ' + fmt(p.ordinary) + ' Token\n'
          + '  ' + fmt(p.ordinary) + ' × ' + q(rate.input * p.inputMult) + ' / 1M = ' + usd6(p.ordinaryUsd) + '\n'
          + '  缓存读取   ' + fmt(p.cached) + ' × ' + q(rate.cached * p.inputMult) + ' / 1M = ' + usd6(p.cachedUsd) + '\n'
          + '  缓存写入   ' + fmt(p.write) + ' × ' + q(rate.write * p.inputMult) + ' / 1M = ' + usd6(p.writeUsd) + '\n'
          + '  输出       ' + fmt(p.output) + ' × ' + q(rate.output * p.outputMult) + ' / 1M = ' + usd6(p.outputUsd) + '\n'
          + '  小计 = ' + usd6(p.totalUsd) + '</pre>';
      };
      const pS = L.costParts({ ...L.blank(), ...sample.priceBuckets.short }, rate, false);
      const pL = L.costParts({ ...L.blank(), ...sample.priceBuckets.long }, rate, true);
      const rowTotal = (pS ? pS.totalUsd : 0) + (pL ? pL.totalUsd : 0);
      $('calc-example').innerHTML =
        '<p class="calc-meta">取自本机真实明细：<b>' + esc(sample.date) + '</b> · <b>' + esc(sample.model) + '</b> · 档位 ' + esc(sample.effort || '未知')
        + ' · 共 ' + fmt(sample.tokens) + ' Token · 牌价 输入 $' + rate.input.toFixed(2) + ' / 缓存读 $' + rate.cached.toFixed(2)
        + ' / 缓存写 $' + rate.write.toFixed(3) + ' / 输出 $' + rate.output.toFixed(2) + '（每百万 Token）</p>'
        + '<div class="calc-step"><span>①</span><div>先把输入拆成三块：未缓存输入 = 输入 − 缓存读取 − 缓存写入；推理 Token 已含在输出里，不再加一次。</div></div>'
        + partBlock('② 短上下文（≤272K）· 输入与缓存 ×1、输出 ×1', sample.priceBuckets.short, false)
        + ((sample.priceBuckets.long.tokens || 0) > 0 ? partBlock('③ 长上下文（>272K）· 输入与缓存 ×2、输出 ×1.5', sample.priceBuckets.long, true) : '<div class="calc-step"><span>③</span><div>该行没有长上下文请求，长上下文字段全为 0，跳过。</div></div>')
        + '<div class="calc-step"><span>④</span><div>该行合计 = 短上下文 ' + usd6(pS ? pS.totalUsd : 0) + ' + 长上下文 ' + usd6(pL ? pL.totalUsd : 0) + ' = <b>' + usd6(rowTotal) + '</b>。与本站该行实际计价 <b>' + usd6(actualRowCost(sample)) + '</b> 一致。</div></div>'
        + '<div class="calc-step"><span>⑤</span><div>把 ' + mRows.length + ' 条明细行全部这样算一遍再求和，得到混合实价 <b>' + usd2(mixedCost(from, to) ? mixedCost(from, to).cost : 0) + '</b>。下一节把这一句「求和」摊开成可以自己按计算器加一遍的表。</div></div>';
    } else $('calc-example').innerHTML = empty('暂无可用于逐项代入的模型明细。');

    // ---- B. 合计拆解：把 ⑤ 那句「178 行求和」摊成可手工核对的表 ----
    const bd = costBreakdown();
    const priceText = g => g.priced
      ? '$' + L.rates[g.name].input.toFixed(2) + ' / $' + L.rates[g.name].output.toFixed(2)
      : '$' + (bd.blend.all * 1e6).toFixed(4) + ' / 百万（加权）';
    $('calc-total-head').textContent = usd2(bd.total);
    $('calc-breakdown').innerHTML = table(
      ['模型', '行数', 'Token', '输入 / 输出牌价', '费用', '占比'],
      bd.byModel.map(g => [
        esc(g.name) + (g.priced ? '' : ' <span class="tier-tag">加权均价兜底</span>'),
        String(g.rows), fmtCN(g.tokens), priceText(g), usd2(g.cost), (g.cost / bd.total * 100).toFixed(1) + '%'
      ]).concat([['<b>合计（' + bd.byModel.length + ' 行相加）</b>', '<b>' + mRows.length + '</b>', '<b>' + fmtCN(bd.tokens) + '</b>', '—', '<b>' + usd2(bd.total) + '</b>', '<b>100%</b>']])
    );
    const p = bd.parts;
    $('calc-parts').innerHTML = table(['费用分项', '计算', '金额'], [
      ['未缓存输入', 'Σ 未缓存输入 Token × 各模型输入价（长上下文 ×2）', usd2(p.ordinary)],
      ['缓存读取', 'Σ 缓存读取 Token × 各模型缓存读价（长上下文 ×2）', usd2(p.cached)],
      ['缓存写入', 'Σ 缓存写入 Token × 30m 写入价（本机日志此字段为 0）', usd2(p.write)],
      ['输出', 'Σ 输出 Token × 各模型输出价（长上下文 ×1.5）', usd2(p.output)],
      ['<b>有官方价小计</b>', '有牌价的模型明细行合计 ' + fmtCN(bd.tokens - bd.byModel.filter(g => !g.priced).reduce((s, g) => s + g.tokens, 0)) + ' Token', '<b>' + usd2(bd.knownUsd) + '</b>'],
      ['无价行兜底', '短桶 Token × $' + (bd.blend.short * 1e6).toFixed(4) + '/百万 + 长桶 Token × $' + (bd.blend.long * 1e6).toFixed(4) + '/百万', usd2(bd.fallbackUsd)],
      ['<b>合计</b>', '<b>有价小计 + 兜底</b>', '<b>' + usd2(bd.total) + '</b>']
    ]);
    const lifeCost = getMetrics().life.cost;
    $('calc-sum').innerHTML =
      '<div class="calc-eq"><span>短上下文 ' + usd2(bd.shortUsd) + '</span><b>+</b><span>长上下文 ' + usd2(bd.longUsd) + '</span><b>=</b><span>有价小计 ' + usd2(bd.knownUsd) + '</span></div>'
      + '<div class="calc-eq"><span>有价小计 ' + usd2(bd.knownUsd) + '</span><b>+</b><span>无价兜底 ' + usd2(bd.fallbackUsd) + '</span><b>=</b><span class="calc-eq-total">混合实价 ' + usd2(bd.total) + '</span></div>'
      + '<p class="muted">交叉校验：本页合计 <b>' + usd2(bd.total) + '</b> 与总览「历史总 Token / 费用」<b>' + (lifeCost === null ? '—' : usd2(lifeCost)) + '</b> '
      + (lifeCost !== null && Math.abs(bd.total - lifeCost) < 0.005 ? '一致 ✓' : '不一致，请检查') + '。隐含均价 $' + (bd.total / bd.tokens * 1e6).toFixed(4) + ' / 百万 Token。</p>'
      + '<p class="muted">为什么 ' + fmtCN(bd.tokens) + ' Token 才 ' + usd2(bd.total) + '？因为缓存读取占全部 Token 的 <b>' + (bd.cachedTokens / bd.tokens * 100).toFixed(2) + '%</b>（缓存读价约为输入价的 1/10 ~ 1/20）；输出 Token 只占 <b>' + (bd.outputTokens / bd.tokens * 100).toFixed(2) + '%</b>，却贡献 <b>' + (bd.parts.output / bd.total * 100).toFixed(1) + '%</b> 的费用。Token 多不等于钱多，<b>用的是哪个模型、是缓存还是新输入</b>才是决定因素：' + (bd.byModel[0] ? esc(bd.byModel[0].name) + ' 只占 ' + (bd.byModel[0].tokens / bd.tokens * 100).toFixed(1) + '% 的 Token，却贡献 ' + (bd.byModel[0].cost / bd.total * 100).toFixed(1) + '% 的费用' : '') + '。</p>';

    // ---- C. 口径演进对比（全部用真实数据现算） ----
    const legacyAvg = L.average(state.snap && state.snap.priceProfile, 'gpt-6-luna') || 0;
    let legacy = 0, onlyPrice = 0, current = 0, knownCost = 0, unknownTokens = 0, allTokens = 0;
    for (const r of mRows) {
      allTokens += r.tokens || 0;
      const own = L.rates[r.model] ? L.cost(r, r.model) : null;
      legacy += (LEGACY_RATES.has(r.model) ? (L.cost(r, r.model) || 0) : (legacyAvg * (r.tokens || 0)));
      if (own !== null) { onlyPrice += own; current += own; knownCost += own; }
      else { onlyPrice += legacyAvg * (r.tokens || 0); current += (L.fallbackCost(r, b) || 0); unknownTokens += r.tokens || 0; }
    }
    const legacyUnknown = mRows.filter(r => !LEGACY_RATES.has(r.model)).reduce((s, r) => s + r.tokens, 0);
    const pct = n => (n / Math.max(1, allTokens) * 100).toFixed(2) + '%';
    $('calc-compare').innerHTML = table(
      ['步骤', '有官方价模型', '无价 Token', '混合实价合计', '相对原始'],
      [
        ['① 原始（旧口径）', '3 个', fmtCN(legacyUnknown) + ' · ' + pct(legacyUnknown), usd2(legacy), '基准'],
        ['② 补齐官方牌价', Object.keys(L.rates).length + ' 个', fmtCN(unknownTokens) + ' · ' + pct(unknownTokens), usd2(onlyPrice), legacy > 0 ? '+' + ((onlyPrice / legacy - 1) * 100).toFixed(1) + '%' : '—'],
        ['③ 再换兜底（当前主口径）', Object.keys(L.rates).length + ' 个', fmtCN(unknownTokens) + ' · ' + pct(unknownTokens), '<b>' + usd2(current) + '</b>', legacy > 0 ? '+' + ((current / legacy - 1) * 100).toFixed(1) + '%' : '—']
      ]) + '<p class="muted" style="margin-top:10px">①②③ 都用同一批 ' + mRows.length + ' 条真实明细行现算，只改价目表与兜底规则。第 ② 步把 Terra / GPT-6 Sol / GPT-5.6 Luna 等从「按 Luna 均价」改为按各自牌价；第 ③ 步把剩余无价行的兜底从「Luna 样本均价」换成「已知模型按自身单价算出的加权实价均价」——因为本机常用 Sol / Terra，后者自然更贵、也更贴近真实金额。</p>';

    // ---- C. 单模型等价 · 口径差异披露 ----
    const eqRows = [];
    for (const k of BLEND_KEYS) {
      const v = equivRows(dAll, k);
      eqRows.push([esc(BLEND_LABEL[k]), '全部 ' + fmtCN(dAll.reduce((s, r) => s + r.tokens, 0)) + ' Token 一律按该模型牌价重算', v === null ? '—' : usd2(v), '对照 / 折算']);
    }
    eqRows.push(['<b>混合实价</b>', '每条模型明细行按<b>该行自身模型</b>牌价 + 无价行加权兜底', '<b>' + usd2(current) + '</b>', '<b>本站主口径</b>']);
    $('calc-equivalents').innerHTML = table(['口径', '计算方式', '金额', '用在哪'], eqRows);
    const dailyTokens = dAll.reduce((s, r) => s + r.tokens, 0), modelTokens = mRows.reduce((s, r) => s + r.tokens, 0);
    $('calc-gap').textContent = '口径差异（如实披露）：混合实价按模型明细行求和 ' + fmt(modelTokens) + ' Token；Luna / Sol 等单模型等价按每日汇总行求和 ' + fmt(dailyTokens)
      + ' Token，两者相差 ' + fmt(Math.abs(modelTokens - dailyTokens)) + ' Token（' + (Math.abs(modelTokens - dailyTokens) / Math.max(1, dailyTokens) * 100).toFixed(2)
      + '%）。原因是历史多次采集时按「取大不取小」合并，两类行更新批次不同步。本站不人为补齐、不改写历史，所以两类金额不能逐分相减对齐。';

    // ---- D. 可调配比场景 ----
    renderBlend();
  }

  function safeRender(fn) { try { fn(); } catch (e) { console.error('渲染模块出错（已隔离，不影响其余模块）：', (fn && fn.name) || fn, e); } }
  function render() {
    header();
    const latest = [L.chinaDate(), daily.length ? daily[daily.length - 1].date : ''].sort().pop();
    for (const prefix of ['chart', 'calendar', 'stats']) { $(prefix + '-prev').disabled = selected() <= '0001-01-01'; $(prefix + '-next').disabled = selected() >= latest; }
    if (state.page === 'overview') { safeRender(metrics); safeRender(renderSplit); safeRender(chart); safeRender(() => heatmap('heatmap', 14)); safeRender(mix); safeRender(projectPreview); }
    else if (state.page === 'today') todayHero();
    else if (state.page === 'projects') details('project');
    else if (state.page === 'models') { price(); details('model'); }
    else if (state.page === 'bymodel') safeRender(modelUsage);
    else if (state.page === 'calc') safeRender(calcPage);
    else if (state.page === 'stats') statistics();
    else if (state.page === 'reset') resetPeriod();
    else if (state.page === 'pricing') pricingTable();
    else if (state.page === 'profile') refreshEmbed();
    else if (state.page === 'settings') { health(); memberFill(); feeRender(); }
  }
  function memberUnionDays() {
    const ranges = (Array.isArray(state.member) && state.member.length) ? state.member.slice().sort((a, b) => a.from.localeCompare(b.from)) : [{ from: MEMBER_START, to: selected() }];
    const set = new Set();
    for (const r of ranges) for (const d of L.dates(r.from, r.to)) if (d >= DISPLAY_START) set.add(d);
    return [...set].sort();
  }
  function memberCumulative() {
    const days = memberUnionDays();
    let tokens = 0, known = 0;
    for (const d of days) { const r = index.get(d); if (L.known(r)) { tokens += r.tokens; known++; } }
    const from = days[0] || MEMBER_START, to = days[days.length - 1] || selected();
    const rows = daily.filter(r => r.date >= from && r.date <= to && L.known(r));
    const mix = mixedCost(from, to);
    return { tokens: days.length ? tokens : null, known, days: days.length, from, to, cost: mix ? mix.cost : (rows.length ? equivalent(rows, tokens) : null), luna: rows.length ? lunaCost(rows) : null, sol: rows.length ? solCost(rows) : null };
  }
  function periodTokens(from, to) {
    const days = L.dates(from, to).filter(d => d >= DISPLAY_START);
    let tokens = 0, known = 0;
    for (const d of days) { const r = index.get(d); if (L.known(r)) { tokens += r.tokens; known++; } }
    const rows = daily.filter(r => r.date >= from && r.date <= to && L.known(r));
    const mix = mixedCost(from, to);
    return { tokens, known, days: days.length, cost: mix ? mix.cost : (rows.length ? equivalent(rows, tokens) : null), luna: rows.length ? lunaCost(rows) : null, sol: rows.length ? solCost(rows) : null };
  }
  function metricsMember() {
    const mp = memberPeriod(L.chinaDate());
    const ct = periodTokens(mp.from, mp.to);
    const cm = memberCumulative();
    const periodLabel = (mp.notStarted ? '未开始 · ' : mp.ended ? '已结束 · ' : '') + '第 ' + mp.no + ' 期 · ' + mp.from + ' ~ ' + mp.to + ' · 已记录 ' + ct.known + '/' + ct.days + ' 天';
    countUp($('member-total'), ct.tokens, fmtCN);
    $('member-note').textContent = periodLabel;
    countUp($('member-cost'), ct.cost, v => amount(v));
    $('member-cost-luna').textContent = amount(ct.luna);
    $('member-cost-sol').textContent = amount(ct.sol);
    $('member-cum').textContent = (cm.tokens === null ? '—' : fmtCN(cm.tokens)) + ' / ' + ((Array.isArray(state.member) && state.member.length) ? state.member.length + ' 期' : '自动');
    const totalUsd = fees.reduce((s, e) => s + e.usd, 0), rate = state.fx ? state.fx.rate : null;
    if (fees.length) { countUp($('fee-total'), totalUsd, v => '$' + moneyNumber(v)); $('fee-note').textContent = fees.length + ' 笔已录入（本机）'; $('fee-cny').textContent = rate ? '¥' + moneyNumber(totalUsd * rate) : '汇率暂不可用'; }
    else { $('fee-total').textContent = '—'; $('fee-note').textContent = '尚未录入'; $('fee-cny').textContent = '—'; }
    $('fee-rate').textContent = rate ? ('$1 = ¥' + state.fx.rate.toFixed(4)) : '汇率暂不可用';
  }
  // 首页「混合实价按模型拆开」卡：把合计摊成一眼能看懂的条形构成
  const SPLIT_COLORS = ['#6f4fa3', '#8b6cbb', '#aa8ed0', '#c3a9e0', '#d3c0e8', '#e0d2ee', '#b4a9bf'];
  function renderSplit() {
    const bd = costBreakdown(), dAll = daily.filter(L.known);
    const max = bd.byModel.length ? bd.byModel[0].cost : 1;
    const rest = bd.byModel.slice(6);
    const rows = bd.byModel.slice(0, 6).map(g => ({ name: g.priced ? L.rates[g.name].name : g.name, cost: g.cost }));
    if (rest.length) rows.push({ name: '其余 ' + rest.length + ' 项', cost: rest.reduce((s, g) => s + g.cost, 0) });
    $('split-total').textContent = usd2(bd.total);
    $('split-rows').textContent = bd.byModel.reduce((s, g) => s + g.rows, 0) + ' 条明细行求和';
    $('split-bars').innerHTML = rows.map((g, i) =>
      '<div class="split-row"><span>' + esc(g.name) + '</span>'
      + '<div class="split-track"><i style="width:' + Math.max(0.6, g.cost / max * 100).toFixed(1) + '%;background:' + SPLIT_COLORS[Math.min(i, SPLIT_COLORS.length - 1)] + '"></i></div>'
      + '<b>' + usd2(g.cost) + ' · ' + (bd.total > 0 ? (g.cost / bd.total * 100).toFixed(1) : '0.0') + '%</b></div>').join('');
    $('split-sum').textContent = usd2(bd.total);
    // 对照如实列全：混合实价必然落在最便宜与最贵模型之间，不承诺「一定更低」
    const eq = {}; for (const [, model] of [['Luna', 'gpt-6-luna'], ['Sol', 'gpt-6.1-sol'], ['Astra', 'gpt-6-astra']]) eq[model] = equivRows(dAll, model);
    const cmp = [['Luna', 'gpt-6-luna'], ['Sol', 'gpt-6.1-sol'], ['Astra', 'gpt-6-astra']]
      .map(([label, model]) => label + ' ' + (eq[model] === null ? '—' : usd2(eq[model]))).join(' · ');
    const dSol = eq['gpt-6.1-sol'] === null ? null : bd.total - eq['gpt-6.1-sol'];
    const dAstra = eq['gpt-6-astra'] === null ? null : eq['gpt-6-astra'] - bd.total;
    const gap = dSol !== null && dAstra !== null
      ? ' ｜ 混合价夹在中间：比全按 Sol ' + (dSol >= 0 ? '高 ' : '低 ') + usd2(Math.abs(dSol)) + '，比全按 Astra 低 ' + usd2(dAstra)
      : '';
    $('split-compare').innerHTML = '<span>全量按单一官方价对照</span>'
      + '<span>' + cmp + '</span>'
      + (gap ? '<span>' + gap.replace(/^ ｜ /, '') + '</span>' : '')
      + '<a href="#calc" data-open="calc">看逐项对账 →</a>';
  }

  function metrics() {
    const m = getMetrics(), day = selected(), current = day === L.chinaDate();
    $('lifetime-label').textContent = '本机已记录 Token';
    $('lifetime-note').textContent = '本机可见记录 · 非账号全量（云端 / 其他设备不含）';
    countUp($('lifetime'), m.life.tokens, fmtCN);
    $('lifetime-cost-name').textContent = '混合实价合计';
    countUp($('life-cost'), m.life.cost, v => amount(v));
    $('life-cost-luna').textContent = amount(m.life.luna);
    $('life-cost-sol').textContent = amount(m.life.sol);
    for (const key of ['month', 'week', 'day']) { const x = m[key]; countUp($(key + '-total'), x.tokens, fmtCN); countUp($(key + '-cost'), x.cost, v => amount(v)); $(key + '-cost-luna').textContent = amount(x.luna); $(key + '-cost-sol').textContent = amount(x.sol); $(key + '-note').textContent = coverageNote(x); }
    $('month-label').textContent = current ? '本月已记录' : day.slice(0, 7) + ' 月已记录';
    $('week-label').textContent = current ? '本周已记录' : '所选周已记录';
    $('day-label').textContent = current ? '今日 Token' : '所选日 Token';
    const row = index.get(day);
    if (L.known(row)) $('day-note').textContent = row.tokens === 0 ? '已记录为 0' : (row.complete === false ? '部分日志 · 已记录' : '已记录');
    const unknownNames = [...new Set(modelRows().filter(r => !L.rates[r.model]).map(r => r.model))];
    const unknownTokens = m.life.unknownTokens || 0, blend = usageBlend();
    $('cost-notice').textContent = '费用为混合实价：' + modelRows().length + ' 条模型明细行各按当前官方牌价（' + Object.keys(L.rates).length + ' 个模型 · Standard 文本口径 · 核对于 2026-12-13）估算，并非历史账单；无公开单价的行按「已知模型加权实价均价」分短 / 长上下文兜底，不随换算页选中的模型变化。单次输入超 272,000 Token 已按长上下文规则加价。'
      + (unknownTokens > 0 ? '日志中无公开单价的模型（' + unknownNames.join('、') + '，共 ' + fmtCN(unknownTokens) + ' Token）按加权实价均价 $' + (blend.all === null ? '—' : (blend.all * 1e6).toFixed(4)) + ' / 百万 Token 估算。' : '本次出现模型均有公开单价。')
      + '卡片下方两行为不同模型的全量等价对照（Luna / Sol 各按自身 Standard 公开单价重算），均非订阅账单；混合实价必然介于最便宜与最贵模型之间，逐项对账见「计价过程」页。';
    const hint = $('local-hint');
    if (hint) {
      if (!fees.length) {
        hint.hidden = false;
        hint.textContent = '尚未录入会费，请到「导出与设置」录入；暂无覆盖的日期显示「—」。';
        hint.title = '本机设置优先读当前浏览器的 localStorage；缺失时由 user-config.js 提供初始值。当天已有记录会显示为部分记录，暂无覆盖不代表实际用量为零。';
      } else { hint.hidden = true; hint.textContent = ''; hint.title = ''; }
    }
    metricsMember();
    metricsMemberExt();
    fxHistoryRender();
    fxHistoryRefresh();
  }
  let revealIO;
  function reveal(sec) {
    if (!sec || REDUCED) return;
    const kids = [...sec.children];
    if (!revealIO) revealIO = new IntersectionObserver(es => { es.forEach(en => { if (en.isIntersecting) { const k = en.target; k.classList.remove('pre-reveal'); k.style.setProperty('--d', (k._ri || 0) * 55 + 'ms'); k.classList.add('fx-reveal'); setTimeout(() => k.classList.remove('fx-reveal'), 700 + (k._ri || 0) * 55); revealIO.unobserve(k); } }); }, { threshold: 0.12 });
    revealIO.disconnect();
    kids.forEach((k, i) => { k._ri = i; k.classList.add('pre-reveal'); revealIO.observe(k); });
    setTimeout(() => kids.forEach(k => { k.classList.remove('pre-reveal'); k.classList.remove('fx-reveal'); }), 1600);
  }
  function openPage(name) {
    state.page = pages[name] ? name : 'overview';
    for (const id of Object.keys(pages)) $('page-' + id).hidden = id !== state.page;
    document.querySelectorAll('.nav').forEach(a => { const on = a.dataset.page === state.page; a.classList.toggle('active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('page-title').textContent = pages[state.page];
    if ($('mobile-nav').open) $('mobile-nav').close();
    render();
    reveal($('page-' + state.page));
    const tp = $('top-progress'); if (tp) { tp.classList.remove('run'); void tp.offsetWidth; tp.classList.add('run'); }
  }
  function chooseDay(day) { if (!L.validDate(day)) return; $('focus-date').value = day; detailPages = { projects: 1, models: 1 }; render(); }

  document.querySelectorAll('[data-range]').forEach(b => b.addEventListener('click', () => { const v = b.dataset.range; state.range = v === 'year' || v === 'member' ? v : Number(v); chart(); }));
  document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { window.location.hash = b.dataset.open; openPage(b.dataset.open); }));
  document.querySelectorAll('[data-jump]').forEach(b => b.addEventListener('click', () => {
    const t = $(b.dataset.jump), panel = t && t.closest ? t.closest('.panel') : null;
    const target = panel || t;
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  document.querySelectorAll('.nav').forEach(a => a.addEventListener('click', () => openPage(a.dataset.page)));
  window.addEventListener('hashchange', () => openPage(window.location.hash.slice(1)));
  $('focus-date').addEventListener('change', () => { if (!L.validDate(selected())) return; detailPages = { projects: 1, models: 1 }; render(); });
  $('latest-date').addEventListener('click', () => { if (daily.length) chooseDay(daily[daily.length - 1].date); });
  $('chart-details').addEventListener('toggle', () => { if ($('chart-details').open) chartTable(); });
  function dateTarget(e) { return e.target.closest ? e.target.closest('[data-date]') : null; }
  for (const prefix of ['chart', 'calendar', 'stats']) for (const [tail, step] of [['prev', -1], ['next', 1]]) $(prefix + '-' + tail).addEventListener('click', () => { if (!$(prefix + '-' + tail).disabled) chooseDay(L.addDays(selected(), step)); });
  function dateScroller(node) {
    let drag = null, blockClick = false;
    node.addEventListener('pointerdown', e => { blockClick = false; if (e.pointerType === 'mouse' && e.button === 0) drag = { x: e.clientX, left: node.scrollLeft, id: e.pointerId, moved: false }; });
    node.addEventListener('pointermove', e => { if (!drag) return; const delta = e.clientX - drag.x; if (Math.abs(delta) > 5 && !drag.moved) { drag.moved = true; node.setPointerCapture ? node.setPointerCapture(drag.id) : null; node.classList.add('dragging'); } if (drag.moved) { node.scrollLeft = drag.left - delta; e.preventDefault(); } });
    node.addEventListener('pointerup', () => { blockClick = !!drag && drag.moved; drag = null; node.classList.remove('dragging'); });
    node.addEventListener('pointercancel', () => { drag = null; blockClick = false; });
    node.addEventListener('dragstart', e => e.preventDefault());
    node.addEventListener('click', e => { if (blockClick) { blockClick = false; e.preventDefault(); e.stopPropagation(); return; } const b = dateTarget(e); if (b) chooseDay(b.dataset.date); });
  }
  for (const id of ['heatmap', 'stats-heatmap', 'chart']) dateScroller($(id));
  $('chart').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { const b = dateTarget(e); if (b) { e.preventDefault(); chooseDay(b.dataset.date); } } });
  let tipRect = null;
  const refreshTipRect = () => { const f = $('chart-frame'); tipRect = f ? f.getBoundingClientRect() : null; };
  window.addEventListener('scroll', () => { tipRect = null; }, { passive: true });
  window.addEventListener('resize', refreshTipRect);
  $('chart').addEventListener('pointermove', e => { const b = dateTarget(e); const card = $('chart-tip-card'); if (!card) return; if (b) { if (!tipRect) refreshTipRect(); card.hidden = false; card.textContent = dateInfo(b.dataset.date); card.style.left = Math.max(0, e.clientX - tipRect.left + 14) + 'px'; card.style.top = Math.max(0, e.clientY - tipRect.top + 14) + 'px'; } else card.hidden = true; });
  $('chart').addEventListener('pointerleave', () => { const c = $('chart-tip-card'); if (c) c.hidden = true; });
  for (const [id, output] of [['chart', 'chart-readout'], ['heatmap', 'calendar-readout'], ['stats-heatmap', 'stats-readout']]) for (const event of ['pointermove', 'focusin']) $(id).addEventListener(event, e => { if (event === 'pointermove' && (e.buttons || e.pointerType === 'touch')) return; const b = dateTarget(e); if (b) { const text = dateInfo(b.dataset.date); if ($(output).textContent !== text) $(output).textContent = text; } });
  $('menu-button').addEventListener('click', () => { $('mobile-nav').showModal(); });
  $('close-menu').addEventListener('click', () => { $('mobile-nav').close(); });
  $('open-profile-card').addEventListener('click', () => { $('profile-modal-iframe').src = './card.html?t=' + Date.now(); $('profile-modal').showModal(); });
  $('open-profile-card-2').addEventListener('click', () => { $('profile-modal-iframe').src = './card.html?t=' + Date.now(); $('profile-modal').showModal(); });
  $('close-profile').addEventListener('click', () => { $('profile-modal').close(); });
  $('open-update-help').addEventListener('click', () => { window.location.hash = 'settings'; openPage('settings'); });
  for (const kind of ['project', 'model']) {
    for (const tail of ['period', 'sort']) $(kind + '-' + tail).addEventListener('change', () => { detailPages[kind === 'project' ? 'projects' : 'models'] = 1; details(kind); });
    let timer;
    $(kind + '-search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { detailPages[kind === 'project' ? 'projects' : 'models'] = 1; details(kind); }, 120); });
    $(kind + '-pager').addEventListener('click', e => { const b = e.target.closest ? e.target.closest('[data-step]') : null; if (b) { detailPages[kind === 'project' ? 'projects' : 'models'] += Number(b.dataset.step); details(kind); } });
  }
  $('target-model').addEventListener('change', e => { if (L.rates[e.target.value]) { state.target = e.target.value; try { localStorage.setItem('wb-token-target', state.target); } catch (err) { } } render(); });
  document.querySelectorAll('[data-blend-preset]').forEach(btn => btn.addEventListener('click', () => {
    blendPreset = btn.dataset.blendPreset;
    if (BLEND_PRESETS[blendPreset]) blendWeights = { ...BLEND_PRESETS[blendPreset] };
    renderBlend();
  }));
  for (const k of BLEND_KEYS) $('blend-' + k).addEventListener('input', () => {
    blendPreset = 'custom';
    for (const j of BLEND_KEYS) blendWeights[j] = Number($('blend-' + j).value) || 0;
    renderBlend();
  });
  $('currency').addEventListener('change', e => { state.currency = e.target.value === 'CNY' ? 'CNY' : 'USD'; render(); });
  function download(text, type, name) { const blob = new Blob([text], { type }), a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  $('export-json').addEventListener('click', () => { if (!state.snap) return status('没有可导出的数据。'); download(JSON.stringify(state.snap, null, 2), 'application/json', 'token-archive-private.json'); status('完整备份已导出，可能含本机项目名称，请妥善保存。'); });
  $('export-public').addEventListener('click', () => { if (!state.snap) return status('没有可导出的数据。'); download(JSON.stringify(L.publicSnapshot(state.snap), null, 2), 'application/json', 'token-archive-public.json'); status('公开汇总已导出，不含项目名称和模型明细。'); });
  $('export-csv').addEventListener('click', () => {
    if (!state.snap) return status('没有可导出的数据。');
    const kind = $('csv-kind').value || 'daily';
    let heads, rs;
    if (kind === 'projects' || kind === 'models') {
      const xs = state.snap.local ? state.snap.local[kind] || [] : [];
      heads = ['日期', kind === 'projects' ? '项目' : '模型', '档位', 'Token', '输入', '缓存读取', '缓存写入', '输出', '推理输出(包含在输出内)', '任务运行分钟', '换算模型', 'API等价USD'];
      rs = xs.map(r => [r.date, r.project || r.model, r.effort || '', r.tokens, r.inputTokens !== undefined ? r.inputTokens : '', r.cachedInputTokens !== undefined ? r.cachedInputTokens : '', r.cacheWriteInputTokens !== undefined ? r.cacheWriteInputTokens : '', r.outputTokens !== undefined ? r.outputTokens : '', r.reasoningOutputTokens !== undefined ? r.reasoningOutputTokens : '', r.activeMinutes !== undefined ? r.activeMinutes : '', L.rates[state.target].name, rowCost(r) !== null ? rowCost(r) : '']);
    } else if (kind === 'monthly') {
      const m = new Map();
      for (const r of daily) { const k = r.date.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
      heads = ['月份', '来源', '已记录Token', '已覆盖日桶', '状态', '任务运行分钟', '换算模型', 'API等价USD', '实际费用USD'];
      rs = [...m].map(([month, xs]) => { const known = xs.filter(L.known), end = L.addDays(L.addDays(month + '-01', 32).slice(0, 7) + '-01', -1), s = L.summary(xs, month + '-01', end), mix = mixedCost(month + '-01', end); return [month, '本机 Codex', known.reduce((t, r) => t + r.tokens, 0), s.covered, coverageNote(s), known.every(r => r.activeMinutes !== undefined) ? known.reduce((t, r) => t + r.activeMinutes, 0) : '', L.rates[state.target].name, equivalent(known, known.reduce((t, r) => t + r.tokens, 0)) !== null ? equivalent(known, known.reduce((t, r) => t + r.tokens, 0)) : '', mix ? mix.cost : '']; });
    } else {
      heads = ['日期', '来源', 'Token', '覆盖', '任务运行分钟', '换算模型', 'API等价USD', '实际费用USD'];
      rs = daily.map(r => { const mix = L.known(r) ? mixedCost(r.date, r.date) : null; return [r.date, '本机 Codex', L.known(r) ? r.tokens : '', L.known(r) ? (r.complete === false ? '部分' : '已记录') : '未知', r.activeMinutes !== undefined ? r.activeMinutes : '', L.rates[state.target].name, L.known(r) && rowCost(r) !== null ? rowCost(r) : '', mix ? mix.cost : '']; });
    }
    download(L.csv(heads, rs), 'text/csv;charset=utf-8', 'token-archive-' + kind + '.csv');
    status('CSV 已导出（UTF-8 带 BOM，Excel 可直接打开）。');
  });
  function refreshEmbed() {
    const cardUrl = location.protocol.indexOf('http') === 0 ? new URL('card.html', location.href).href : './card.html';
    $('embed-code').value = '<iframe src="' + cardUrl + '" width="400" height="600" style="border:0;border-radius:22px;overflow:hidden" title="Token 活动档案" loading="lazy"></iframe>';
  }
  $('copy-embed').addEventListener('click', async () => { refreshEmbed(); try { await navigator.clipboard.writeText($('embed-code').value); status('嵌入代码已复制。'); } catch (e) { $('embed-code').select(); status('自动复制失败，已全选，请按 Ctrl+C 复制。'); } });
  $('copy-update-help').addEventListener('click', async () => { try { await navigator.clipboard.writeText(UPDATE_HELP); status('更新说明已复制。'); } catch (e) { status('复制失败，请手动复制本面板文字。'); } });
  function share() {
    if (!state.snap) return status('没有可导出的数据。');
    const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 860; const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#faf5ef'; ctx.fillRect(0, 0, 1080, 860);
    ctx.fillStyle = '#5c4f68'; ctx.font = 'bold 44px "Microsoft YaHei",sans-serif'; ctx.fillText('✦ Token 活动档案', 70, 95);
    ctx.font = '23px "Microsoft YaHei",sans-serif'; ctx.fillStyle = '#82758a'; ctx.fillText('本机 Codex · ' + selected(), 70, 145);
    const m = getMetrics(), labels = { life: '累计已记录', year: '年累计', month: '月累计', week: '周累计', day: '所选日' };
    let y = 220;
    for (const k of ['life', 'year', 'month', 'week', 'day']) {
      ctx.font = '24px "Microsoft YaHei",sans-serif'; ctx.fillStyle = '#82758a'; ctx.fillText(labels[k], 70, y);
      ctx.font = 'bold 32px "Segoe UI",sans-serif'; ctx.fillStyle = '#514359'; ctx.fillText(m[k].tokens === null ? '未知' : fmtCN(m[k].tokens) + ' Token', 260, y);
      ctx.font = '25px "Segoe UI",sans-serif'; ctx.fillStyle = '#62866f'; ctx.fillText(m[k].cost === null ? '—' : '$' + moneyNumber(m[k].cost), 815, y);
      y += 85;
    }
    const projs = state.snap.local ? state.snap.local.projects.filter(r => r.date === selected()).sort((a, b) => b.tokens - a.tokens).slice(0, 3) : [];
    ctx.font = '22px "Microsoft YaHei",sans-serif'; ctx.fillStyle = '#82758a'; ctx.fillText('当日项目：' + (projs.length ? projs.map(p => p.project + ' ' + compact(p.tokens)).join(' · ') : '无明细'), 70, 660);
    ctx.fillStyle = '#82758a'; ctx.font = '21px "Microsoft YaHei",sans-serif'; ctx.fillText('混合实价 · 各模型实际单价合计', 70, 706); ctx.fillText('仅已覆盖记录 · 非订阅账单 · 零模型调用', 70, 748);
    ctx.font = '17px "Microsoft YaHei",sans-serif'; ctx.fillText('数据 ' + (state.live ? '实时读取' : '内嵌快照') + ' · ' + stamp((state.status && state.status.lastSuccessAt) || (state.snap && state.snap.capturedAt) || '未知') + ' · 金额为美元', 70, 796);
    canvas.toBlob(blob => { if (!blob) { status('摘要图片生成失败，请重试。'); return; } const a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = 'token-archive-summary.png'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); status('摘要图片已生成，仅含汇总。'); }, 'image/png');
  }
  for (const id of ['share-top', 'share-png']) $(id).addEventListener('click', share);
  function showFx(cached) { $('fx-rate').textContent = state.fx ? '$1 = ¥' + state.fx.rate.toFixed(4) : '汇率暂不可用'; $('fx-date').textContent = state.fx ? state.fx.date + ' · ' + (cached ? '缓存' : '每日') + '参考价' : 'USD / CNY · 未取得'; }
  try { const raw = localStorage.getItem('wb-token-fx-v1'); if (raw) { const d = JSON.parse(raw); if (L.validFx(d)) state.fx = d; } } catch (e) { }
  try { const raw = localStorage.getItem('wb-token-member-v1'); if (raw) { const d = JSON.parse(raw); if (Array.isArray(d)) { const arr = d.filter(p => p && L.validDate(p.from) && L.validDate(p.to) && p.to >= p.from); if (arr.length) state.member = arr.map(p => ({ no: Math.max(1, Number(p.no) || 1), from: p.from, to: p.to })); } else if (d && L.validDate(d.from) && L.validDate(d.to) && d.to >= d.from) { state.member = [{ no: Math.max(1, Number(d.no) || 1), from: d.from, to: d.to }]; } } } catch (e) { }
  if (!state.member) state.member = null;
  try { const raw = localStorage.getItem('wb-token-member-fees-v1'); if (raw) { const d = JSON.parse(raw); if (Array.isArray(d)) fees = d.filter(e => e && L.validDate(e.date) && Number.isFinite(Number(e.usd)) && Number(e.usd) > 0).map(e => ({ date: e.date, usd: Number(e.usd) })); } } catch (e) { }
  showFx(true);
  async function fx() {
    const button = $('fx-refresh'); button.disabled = true;
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch('https://api.frankfurter.dev/v2/rate/USD/CNY', { signal: controller.signal });
      if (!response.ok) throw Error('汇率服务暂不可用');
      const d = await response.json();
      if (!L.validFx(d)) throw Error('汇率响应格式不正确');
      state.fx = { date: d.date, rate: d.rate, base: 'USD', quote: 'CNY', fetchedAt: L.chinaDate() };
      try { localStorage.setItem('wb-token-fx-v1', JSON.stringify(state.fx)); } catch (e) { }
      showFx(); fxHistoryRender(); if (state.currency === 'CNY') render();
    } catch (e) { showFx(true); } finally { clearTimeout(timer); button.disabled = false; }
  }
  $('fx-refresh').addEventListener('click', fx);
  $('focus-date').value = state.date;
  $('target-model').value = state.target; $('currency').value = state.currency;
  function memberFill() {
    const listEl = $('member-list');
    if (listEl) {
      if (Array.isArray(state.member) && state.member.length) {
        const sorted = state.member.slice().sort((a, b) => a.from.localeCompare(b.from));
        listEl.innerHTML = sorted.map(p => '<div class="member-item"><div class="mi-main"><b>第 ' + p.no + ' 期</b><span class="mi-sub">' + p.from + ' ~ ' + p.to + '</span></div><div class="mi-actions"><button class="mini-btn" data-medit="' + p.no + '">编辑</button><button class="mini-btn danger" data-mdel="' + p.no + '">删除</button></div></div>').join('');
        $('member-state').textContent = '当前为手动设置的 ' + sorted.length + ' 个会员期（存于本机设置）。';
      } else {
        listEl.innerHTML = '<p class="muted">未手动设置，按自然月自动推算。填写上方表单并点击「新增 / 更新周期」即可开始记录。</p>';
        $('member-state').textContent = '当前：未手动设置，按自然月自动推算';
      }
    }
    const arr = (Array.isArray(state.member) && state.member.length) ? state.member : [];
    const nextNo = arr.length ? Math.max.apply(null, arr.map(p => p.no)) + 1 : 1;
    $('member-no').value = nextNo;
    if (!$('member-from').value) $('member-from').value = arr.length ? L.addDays(arr.slice().sort((a, b) => a.to.localeCompare(b.to)).pop().to, 1) : MEMBER_START;
    if (!$('member-to').value) $('member-to').value = L.addDays($('member-from').value || MEMBER_START, 30);
  }
  function memberDelete(no) {
    let list = (Array.isArray(state.member) && state.member.length) ? state.member.slice() : [];
    list = list.filter(p => p.no !== no);
    state.member = list.length ? list.sort((a, b) => a.from.localeCompare(b.from)) : null;
    try { if (state.member) localStorage.setItem('wb-token-member-v1', JSON.stringify(state.member)); else localStorage.removeItem('wb-token-member-v1'); } catch (e) { }
    memberFill(); render(); status('已删除第 ' + no + ' 期。');
  }
  $('member-list').addEventListener('click', e => {
    const edit = e.target.closest('[data-medit]'), del = e.target.closest('[data-mdel]');
    if (edit) { const no = Number(edit.dataset.medit); const p = (Array.isArray(state.member) ? state.member : []).find(x => x.no === no); if (p) { $('member-no').value = p.no; $('member-from').value = p.from; $('member-to').value = p.to; status('已载入第 ' + no + ' 期，修改后点击「新增 / 更新周期」保存。'); } }
    else if (del) memberDelete(Number(del.dataset.mdel));
  });
  $('member-add').addEventListener('click', () => {
    const no = Math.max(1, Number($('member-no').value) || 1), from = $('member-from').value, to = $('member-to').value;
    if (!L.validDate(from) || !L.validDate(to) || to < from) { status('请填写有效日期，且结束不早于开始。'); return; }
    let list = (Array.isArray(state.member) && state.member.length) ? state.member.slice() : [];
    const idx = list.findIndex(p => p.no === no);
    if (idx >= 0) { list[idx] = { no, from, to }; } else { list.push({ no, from, to }); }
    list.sort((a, b) => a.from.localeCompare(b.from));
    state.member = list;
    try { localStorage.setItem('wb-token-member-v1', JSON.stringify(state.member)); } catch (e) { }
    memberFill(); render(); status('会员期已保存：第 ' + no + ' 期 · ' + from + ' ~ ' + to + (idx >= 0 ? '（已更新）' : '（新增）'));
  });
  $('member-auto').addEventListener('click', () => { state.member = null; try { localStorage.removeItem('wb-token-member-v1'); } catch (e) { } memberFill(); render(); status('已恢复自动推算（自然月）。'); });
  function feeRender() {
    const el = $('fee-list'); if (!el) return;
    const rate = state.fx ? state.fx.rate : null;
    if (!fees.length) { el.innerHTML = '<p class="muted">还没有录入任何会员费。</p>'; }
    else { el.innerHTML = fees.map((e, i) => '<div class="fee-item"><div class="fi-main"><b>$' + moneyNumber(e.usd) + (rate ? (' / ¥' + moneyNumber(e.usd * rate)) : '') + '</b><span class="fi-sub">' + e.date + '</span></div><button class="mini-btn danger" data-fdel="' + i + '">删除</button></div>').join(''); }
    const total = fees.reduce((s, e) => s + e.usd, 0);
    $('fee-summary').textContent = fees.length ? ('共 ' + fees.length + ' 笔 · 累计 $' + moneyNumber(total) + (rate ? (' ≈ ¥' + moneyNumber(total * rate)) : '（汇率暂不可用，人民币待折算）')) : '尚未录入任何会员费。';
  }
  function feeDelete(i) { if (i < 0 || i >= fees.length) return; fees.splice(i, 1); try { localStorage.setItem('wb-token-member-fees-v1', JSON.stringify(fees)); } catch (e) { } feeRender(); render(); }
  $('fee-list').addEventListener('click', e => { const b = e.target.closest('[data-fdel]'); if (b) feeDelete(Number(b.dataset.fdel)); });
  $('fee-add').addEventListener('click', () => {
    const date = $('fee-date').value || L.chinaDate();
    const usd = Number($('fee-usd').value);
    if (!Number.isFinite(usd) || usd <= 0) { status('请输入大于 0 的金额。'); return; }
    fees.push({ date, usd }); fees.sort((a, b) => a.date.localeCompare(b.date));
    try { localStorage.setItem('wb-token-member-fees-v1', JSON.stringify(fees)); } catch (e) { }
    $('fee-usd').value = ''; feeRender(); render(); status('已添加 ' + date + ' 的 $' + moneyNumber(usd) + ' 会员费。');
  });
  $('fee-date').value = L.chinaDate();

  // ── 汇率近 7 天历史（折线 / 面积图）────────────────────────────
  const FX_HISTORY_KEY = 'wb-token-fx-history-v1';
  let fxHistory = [];
  try { const raw = localStorage.getItem(FX_HISTORY_KEY); if (raw) { const d = JSON.parse(raw); if (Array.isArray(d)) fxHistory = d.filter(e => e && L.validDate(e.date) && Number.isFinite(Number(e.rate))).map(e => ({ date: e.date, rate: Number(e.rate) })).sort((a, b) => a.date.localeCompare(b.date)); } } catch (e) { }
  function fxHistorySave() { try { localStorage.setItem(FX_HISTORY_KEY, JSON.stringify(fxHistory)); } catch (e) { } }
  function fxHistoryRender() {
    const el = $('fx7-chart'); if (!el) return;
    const pts = fxHistory.slice(-7);
    if (state.fx && state.fx.rate && Number.isFinite(state.fx.rate) && (!pts.length || pts[pts.length - 1].date < state.fx.date)) pts.push({ date: state.fx.date, rate: state.fx.rate });
    if (!pts.length) { el.innerHTML = ''; $('fx7-current').textContent = '—'; $('fx7-note').textContent = '汇率历史暂不可用'; $('fx7-stat').textContent = '—'; return; }
    const rates = pts.map(p => p.rate), n = rates.length;
    const rawMin = Math.min.apply(null, rates), rawMax = Math.max.apply(null, rates), pad = (rawMax - rawMin) * 0.18 || 0.002;
    const lo = rawMin - pad, hi = rawMax + pad, span = (hi - lo) || 1;
    const W = 264, H = 96, padL = 32, padR = 8, padT = 8, padB = 16, plotW = W - padL - padR, plotH = H - padT - padB;
    const x = i => padL + (i + 0.5) / n * plotW;
    const y = v => padT + (hi - v) / span * plotH;
    let svg = '';
    for (const vv of [rawMin, (rawMin + rawMax) / 2, rawMax]) {
      const yy = y(vv);
      svg += '<line x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yy.toFixed(1) + '" stroke="#ece4ee" stroke-width="1"/>';
      svg += '<text x="' + (padL - 3) + '" y="' + (yy + 3).toFixed(1) + '" text-anchor="end" font-size="7" fill="#9a8fa3">' + vv.toFixed(4) + '</text>';
    }
    let line = '';
    for (let i = 0; i < n; i++) line += (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(rates[i]).toFixed(1) + ' ';
    svg += '<path d="' + line + '" fill="none" stroke="#c9b8d6" stroke-width="1" stroke-opacity="0.7"/>';
    const cw = Math.min(13, plotW / n * 0.62);
    for (let i = 0; i < n; i++) {
      const open = i > 0 ? rates[i - 1] : rates[i], up = rates[i] >= open, col = up ? '#c0392b' : '#1e8449';
      const top = y(Math.max(open, rates[i])), bot = y(Math.min(open, rates[i])), h = Math.max(1.4, bot - top);
      svg += '<rect x="' + (x(i) - cw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + col + '"/>';
      svg += '<line x1="' + x(i).toFixed(1) + '" y1="' + top.toFixed(1) + '" x2="' + x(i).toFixed(1) + '" y2="' + bot.toFixed(1) + '" stroke="' + col + '" stroke-width="1"/>';
    }
    for (const i of [0, Math.floor((n - 1) / 2), n - 1]) svg += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle" font-size="7" fill="#9a8fa3">' + pts[i].date.slice(5) + '</text>';
    el.innerHTML = svg;
    const last = rates[n - 1], first = rates[0], chg = (last - first) / first * 100;
    $('fx7-current').textContent = '¥' + last.toFixed(4);
    $('fx7-note').textContent = '美元兑人民币 · ' + pts[0].date + '~' + pts[n - 1].date + '（红涨绿跌）';
    $('fx7-stat').textContent = '最高 ¥' + rawMax.toFixed(4) + ' · 最低 ¥' + rawMin.toFixed(4) + ' · ' + (chg >= 0 ? '+' : '') + chg.toFixed(2) + '%';
  }
  let fxHistoryFetching = false;
  async function fxHistoryRefresh() {
    if (fxHistoryFetching) return;
    const today = L.chinaDate();
    if (fxHistory.length && fxHistory[fxHistory.length - 1].date === today) return;
    fxHistoryFetching = true;
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const url = 'https://api.frankfurter.dev/v1/' + L.addDays(today, -9) + '..' + today + '?base=USD&symbols=CNY';
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw Error('fx history ' + res.status);
      const d = await res.json();
      if (d && d.rates) {
        const arr = Object.keys(d.rates).sort().map(dt => ({ date: dt, rate: Number(d.rates[dt].CNY) })).filter(p => Number.isFinite(p.rate));
        const map = new Map(fxHistory.map(p => [p.date, p]));
        for (const p of arr) map.set(p.date, p);
        fxHistory = [...map.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-7);
        fxHistorySave(); fxHistoryRender();
      }
    } catch (e) { /* 离线或失败：沿用本地缓存 */ } finally { clearTimeout(timer); fxHistoryFetching = false; }
  }
  // ── 会员值不值 ─────────────────────────────
  function metricsMemberExt() {
    // 会员值不值：API 等价价值 ÷ 实付会费 = 回本倍数；对照双条 + 公式 + 结论 + 口径披露
    const cm = memberCumulative(), totalUsd = fees.reduce((s, e) => s + e.usd, 0);
    // 统一按 GPT-6 Luna 标准单价折算（缓存命中走缓存价），不用 Sol / 混合实价口径
    const apiUsd = Number.isFinite(cm.luna) ? cm.luna : cm.cost;
    const usd = n => '$' + moneyNumber(n);
    const put = (id, text) => { const el = $(id); if (el) el.textContent = text; };
    const setBar = (id, pct) => { const el = $(id); if (el) el.style.width = Math.max(0, Math.min(100, pct)) + '%'; };
    put('worth-api', Number.isFinite(apiUsd) ? usd(apiUsd) : '—');
    put('worth-fee', totalUsd > 0 ? usd(totalUsd) : '—');
    if (!Number.isFinite(apiUsd) || totalUsd <= 0) {
      put('perf-total', '—');
      put('perf-note', totalUsd > 0 ? 'API 等价价值暂不可用' : '先去设置页录入会费 → 自动算回本倍数');
      put('worth-net-label', '净省（估算）'); put('worth-net', '—'); put('worth-badge', '待录入');
      const b = $('worth-badge'); if (b) b.className = 'worth-badge';
      setBar('worth-api-bar', 0); setBar('worth-fee-bar', 0);
      return;
    }
    const multiple = apiUsd / totalUsd, net = apiUsd - totalUsd, max = Math.max(apiUsd, totalUsd);
    put('perf-total', multiple.toFixed(1) + '×');
    put('perf-note', usd(apiUsd) + ' ÷ ' + usd(totalUsd) + ' = ' + multiple.toFixed(1) + '×');
    put('worth-net-label', net >= 0 ? '净省（估算）' : '尚未回本');
    put('worth-net', net >= 0 ? usd(net) : '还差 ' + usd(-net));
    setBar('worth-api-bar', apiUsd / max * 100);
    setBar('worth-fee-bar', totalUsd / max * 100);
    const badge = $('worth-badge');
    if (badge) {
      const tier = multiple >= 10 ? ['血赚', 'great'] : multiple >= 3 ? ['很值', 'good'] : multiple >= 1 ? ['已回本', ''] : ['未回本', 'bad'];
      badge.textContent = tier[0];
      badge.className = 'worth-badge' + (tier[1] ? ' ' + tier[1] : '');
    }
  }

  async function boot() {
    const loaded = await window.WBData.load();
    state.snap = loaded.snap; state.status = loaded.status; state.live = loaded.live;
    if (!state.snap) {
      $('snapshot-tag').textContent = '未找到数据快照';
      status('没有可用数据。请运行 Start.cmd 或 Demo.cmd。');
      openPage('settings'); health();
      const sk0 = document.getElementById('skeleton'); if (sk0) sk0.remove();
      return;
    }
    rebuild();
    try { openPage(window.location.hash.slice(1)); } catch (e) { console.error('页面首次渲染失败：', e); }
    const sk1 = document.getElementById('skeleton'); if (sk1) sk1.remove();
    if (!state.fx || state.fx.fetchedAt !== L.chinaDate()) fx();
  }
  boot();
})();
