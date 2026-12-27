(() => {
  'use strict';
  const L=window.Ledger, $=id=>document.getElementById(id), esc=L.escape, fmt=n=>Number(n).toLocaleString('en-US');
  const storageKey='token-ledger-data-v2', oldKey='token-ledger-import-v1', base=L.validate(window.TOKEN_SNAPSHOT);
  const pages={overview:'总览',projects:'项目活动',models:'费用换算',stats:'使用统计',export:'导出与分享',settings:'数据设置'};
  let data=base, undo=null, storageAvailable=true, persisted=false, range=30, source='official', page='overview', target='gpt-6-luna', currency='USD', fxData=null;
  let index=new Map(), daily=[], detailPages={projects:1,models:1}, pageMetrics={};
  function status(s){$('global-status').textContent=s;}
  function readStorage(key){try{return localStorage.getItem(key);}catch{storageAvailable=false;return null;}}
  const saved=readStorage(storageKey)||readStorage(oldKey);
  if(saved){try{data=L.merge(base,JSON.parse(saved));persisted=true;}catch{status('本机备份未通过校验，已显示公开快照；旧备份仍保留在浏览器。');}}
  if(!storageAvailable){$('session-only').checked=true;status('浏览器存储不可用，导入仅在当前会话保留。');}
  $('focus-date').value=L.chinaDate();
  $('source-select').value=source; $('target-model').value=target; $('currency').value=currency;
  function rebuild(){daily=data[source]?.daily||[];index=new Map(daily.map(r=>[r.date,r]));detailPages={projects:1,models:1};}
  function selected(){return $('focus-date').value||L.chinaDate();}
  function compact(n){return n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?(n/1e3).toFixed(0)+'K':String(n);}
  function moneyNumber(n){const digits=n>0&&n<.01?Math.min(10,Math.max(4,Math.ceil(-Math.log10(n))+1)):2;return n.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits});}
  function amount(n){if(n===null||!Number.isFinite(n))return '—';return '$'+moneyNumber(n)+(currency==='CNY'&&fxData?' / ¥'+moneyNumber(n*fxData.rate):'');}
  function runtime(n){return Number.isFinite(n)?Math.floor(n/60)+'小时 '+n%60+'分':'未知';}
  function equivalent(rows,tokens){if(!Number.isFinite(tokens))return null;if(tokens===0)return 0;const avg=L.average(data.priceProfile,target);if(source==='official')return avg===null?null:tokens*avg;let total=0;for(const r of rows){const direct=L.cost(r,target);if(direct!==null)total+=direct;else if(avg!==null)total+=r.tokens*avg;else return null;}return total;}
  function coverageNote(s){return !s.covered?'暂无覆盖':(s.covered===s.days&&!s.partial?'完整日桶':'已记录 '+s.covered+'/'+s.days+' 天'+(s.partial?' · 含部分记录':' · 其余未知'));}
  function getMetrics(){const day=selected(),stats=data[source]||{},local=source==='local', all=daily.filter(L.known);
    const lifetime=local?(all.length?all.reduce((s,r)=>s+r.tokens,0):null):(stats.lifetimeTokens??null);
    const out={life:{tokens:lifetime,cost:equivalent(all,lifetime),rows:all}};
    for(const key of ['year','month','week','day']){const s=L.summary(daily,L.periodStart(day,key),day);out[key]={...s,tokens:s.covered?s.tokens:null,cost:s.covered?equivalent(s.rows,s.tokens):null};}return out;
  }
  function header(){const last=daily.at(-1)?.date, stamp=data[source]?.capturedAt||(source==='official'?base.official?.capturedAt:null)||data.capturedAt;
    $('source-status').textContent=source==='local'?'本机 Codex 记录':'账号快照';
    $('sidebar-date').textContent=daily.length+' 个日桶 · 最近 '+(last||'暂无');
    $('view-status').textContent=(data.local?.projects.length||data.local?.models.length)?'本机私有导入':'公开汇总';
    $('snapshot-tag').textContent=(source==='local'?'本机日志':'账号快照')+' · 采集 '+(stamp?new Date(stamp).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'时间未知')+' · 最近记录 '+(last||'未知');
    $('latest-date').disabled=!last;
  }
  function metrics(){pageMetrics=getMetrics();const day=selected(),current=day===L.chinaDate();
    $('lifetime-label').textContent=source==='local'?'本机已记录 Token':'历史总 Token';
    $('lifetime-note').textContent=source==='local'?'本机日志覆盖内累计 · 非账号总量':'账号累计快照 · 非实时';
    $('lifetime').textContent=pageMetrics.life.tokens===null?'—':fmt(pageMetrics.life.tokens);
    $('life-cost').textContent=amount(pageMetrics.life.cost);
    for(const key of ['year','month','week','day']){const m=pageMetrics[key];$(key+'-total').textContent=m.tokens===null?'—':fmt(m.tokens);$(key+'-cost').textContent=amount(m.cost);$(key+'-note').textContent=coverageNote(m);}
    $('year-label').textContent=current?'本年已记录':day.slice(0,4)+' 年已记录';
    $('month-label').textContent=current?'本月已记录':day.slice(0,7)+' 月已记录';
    $('week-label').textContent=current?'本周已记录':'所选周已记录';
    $('day-label').textContent=current?'今日 Token':'所选日 Token';
    const row=index.get(day);
    if(L.known(row))$('day-note').textContent=row.tokens===0?(source==='official'&&data.official?.zeroInferenceDates?.includes(day)?'累计对账推导为 0':'已记录为 0'):(row.complete===false?'部分日志 · 已记录':'已记录');
    document.querySelectorAll('.equivalent-name').forEach(n=>n.textContent=L.rates[target].name+' 等价');
    const avg=L.average(data.priceProfile,target);
    $('cost-notice').textContent=L.rates[target].name+' · Standard 文本 API 等价。'+(avg===null?'费用样本不足。':'近14天样本均价 $'+(avg*1e6).toFixed(4)+' / 百万 Token。')+'账号总量按样本比例估值；本机分项按单价计算，旧文件无长上下文分项时仅作短上下文估算。不是订阅账单。';
  }
  function table(headers,rows){return '<table><thead><tr>'+headers.map(s=>'<th scope="col">'+esc(s)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>';}
  function empty(text){return '<div class="empty">'+esc(text)+'</div>';}
  function dateInfo(day){const r=index.get(day),known=L.known(r);return day+' · '+(known?fmt(r.tokens)+' Token'+(r.complete===false?'（部分记录）':''):'未知')+(known?' · API 等价 '+amount(equivalent([r],r.tokens)):'')+(source==='local'?' · 任务运行 '+runtime(r?.activeMinutes):'');}
  function scrollToSelected(node){node.scrollLeft=node.scrollWidth;}
  function chart(){
    const ds=L.rangeDates(selected(),range), vals=ds.map(d=>L.known(index.get(d))?index.get(d).tokens:null),max=Math.max(1,...vals.filter(Number.isFinite));
    const w=Math.max(400,$('chart').clientWidth||1000,ds.length*48+80),h=260,left=55,right=24,top=18,bottom=32,pw=w-left-right,ph=h-top-bottom;
    const x=i=>left+(ds.length===1?pw/2:i/(ds.length-1)*pw),y=n=>top+ph-n/max*ph;
    let markup='',axis='',segment=[],paths='',dots='';
    for(let j=0;j<5;j++){const yy=top+j*ph/4;markup+='<line class="chart-grid" x1="'+left+'" x2="'+(w-right)+'" y1="'+yy+'" y2="'+yy+'"/>';axis+='<text class="chart-label" x="'+(left-9)+'" y="'+(yy+4)+'" text-anchor="end">'+compact(Math.round(max*(1-j/4)))+'</text>';}
    function flush(){if(segment.length){paths+='<path d="'+segment.map((v,j)=>(j?'L':'M')+x(v.i)+','+y(v.n)).join(' ')+'" fill="none" stroke="#629a7d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';segment=[];}}
    vals.forEach((v,i)=>{if(v===null)flush();else{segment.push({i,n:v});dots+='<circle class="chart-point" data-date="'+ds[i]+'" tabindex="0" role="button" aria-label="'+ds[i]+'，'+fmt(v)+' Token，选择日期" cx="'+x(i)+'" cy="'+y(v)+'" r="3.5" fill="#629a7d" stroke="#fffaf4" stroke-width="1.5"><title>'+ds[i]+' · '+fmt(v)+' Token</title></circle>';}});
    flush();
    ds.forEach((d,i)=>{markup+='<text class="chart-label" x="'+x(i)+'" y="'+(h-8)+'" text-anchor="middle">'+d.slice(5)+'</text>';});
    $('chart-axis').innerHTML=axis;
    $('chart').innerHTML='<svg style="width:'+w+'px" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="每日使用趋势，空白为未知">'+markup+paths+dots+'</svg>';
    scrollToSelected($('chart'));$('chart-readout').textContent=dateInfo(selected());
    $('chart-caption').textContent=(source==='local'?'本机 Codex':'账号快照')+' · '+ds[0]+' 至 '+ds.at(-1)+' · 未知日期断开';
    document.querySelectorAll('[data-range]').forEach(b=>{const on=String(range)===b.dataset.range;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});
    if($('chart-details').open)chartTable();
  }
  function chartTable(){const ds=L.rangeDates(selected(),range);$('chart-data').innerHTML=table(['日期','Token','覆盖','API 等价 USD'],ds.map(d=>{const r=index.get(d),known=L.known(r);return [d,known?fmt(r.tokens):'未知',known?(r.complete===false?'部分记录':'已记录'):'未知',known?amount(equivalent([r],r.tokens)):'—'];}));}
  function heatmap(id,n){const ds=L.rangeDates(selected(),n),max=Math.max(1,...ds.map(d=>index.get(d)?.tokens||0));$(id).innerHTML=ds.map(d=>{const r=index.get(d),known=L.known(r),level=!known?'unknown':r.tokens===0?'zero':r.tokens/max>.66?'level3':r.tokens/max>.25?'level2':'level1';const label=dateInfo(d);return '<button class="heat-cell'+(d===selected()?' active':'')+'" data-date="'+d+'" title="'+esc(label)+'" aria-label="'+esc(label)+'"><span class="'+level+'"></span>'+d.slice(5)+'</button>';}).join('');scrollToSelected($(id));$(id==='heatmap'?'calendar-readout':'stats-readout').textContent=dateInfo(selected());}
  function mix(){const p=data.priceProfile;if(!p?.tokens||p.inputTokens===undefined||p.outputTokens===undefined){$('mix-center').textContent='待采集';$('mix-legend').innerHTML=empty('尚无完整输入/输出费用样本');return;}
    const ordinary=Math.max(0,(p.inputTokens||0)-(p.cachedInputTokens||0)-(p.cacheWriteInputTokens||0)),cache=(p.cachedInputTokens||0)+(p.cacheWriteInputTokens||0),output=p.outputTokens||0,total=ordinary+cache+output;
    const a=total?ordinary/total*100:0,b=total?cache/total*100:0;
    $('mix-donut').style.background='conic-gradient(#b6a5cb 0 '+a+'%,#a8cbb5 '+a+'% '+(a+b)+'%,#e9beac '+(a+b)+'% 100%)';
    $('mix-center').textContent=amount(L.cost(p,target));
    $('mix-legend').innerHTML=[['普通输入',ordinary],['缓存读写',cache],['输出',output]].map(([name,n])=>'<p class="mix-row"><i class="mix-dot"></i><span>'+name+'</span><b>'+ (total?(n/total*100).toFixed(1):'0')+'%</b></p>').join('')+'<small>'+fmt(p.tokens)+' Token 样本 · 不含账号总量</small>';
  }
  function projectPreview(){const xs=source==='local'?(data.local?.projects||[]).filter(r=>r.date===selected()):[];const active=source==='local'?index.get(selected())?.activeMinutes:undefined;
    $('active-summary').textContent='任务运行时长 '+runtime(active);
    $('project-table').innerHTML=xs.length?'<div class="mini-projects">'+[...xs].sort((a,b)=>b.tokens-a.tokens).slice(0,5).map(r=>'<div class="mini-project"><span class="project-icon">◇</span><div><b>'+esc(r.project)+'</b><small>'+runtime(r.activeMinutes)+'</small></div><strong>'+compact(r.tokens)+'</strong></div>').join('')+'</div>':empty(source==='official'?'账号快照没有项目明细；切换本机 Codex 并导入查看。':'公开汇总不含项目名称；导入本机数据后显示。');
    $('model-table').innerHTML='';
  }
  function inPeriod(r,kind){const period=$(kind+'-period').value||'month',day=selected();return period==='all'||(r.date>=L.periodStart(day,period)&&r.date<=day);}
  function grouped(kind){if(source!=='local')return [];const isProject=kind==='project',xs=data.local?.[isProject?'projects':'models']||[],m=new Map(),q=($(kind+'-search').value||'').trim().toLowerCase();
    for(const r of xs.filter(r=>inPeriod(r,kind))){const name=isProject?r.project:r.model+' · '+r.effort;if(q&&!name.toLowerCase().includes(q))continue;const key=isProject?r.project:r.model+'\0'+r.effort;if(!m.has(key))m.set(key,{name,rows:[],tokens:0,active:0,activeKnown:false});const g=m.get(key);g.rows.push(r);g.tokens+=r.tokens;if(r.activeMinutes!==undefined){g.active+=r.activeMinutes;g.activeKnown=true;}}
    const sort=$(kind+'-sort').value||'tokens';return [...m.values()].sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'zh-CN'):sort==='active'?b.active-a.active:b.tokens-a.tokens);
  }
  function details(kind){const isProject=kind==='project',name=isProject?'projects':'models',groups=grouped(kind),limit=50,totalPages=Math.max(1,Math.ceil(groups.length/limit));detailPages[name]=Math.min(detailPages[name],totalPages);const num=detailPages[name],visible=groups.slice((num-1)*limit,num*limit);
    $(kind+'-summary').textContent=source==='official'?'账号快照没有此类明细，请切换“本机 Codex”并导入。':groups.length+' 个'+(isProject?'项目':'模型与档位')+'分组 · '+fmt(groups.reduce((s,r)=>s+r.tokens,0))+' Token · 第 '+num+'/'+totalPages+' 页';
    $(name+'-detail').innerHTML=visible.length?table(isProject?['项目','Token','任务运行时长','等价费用 USD']:['模型 · 档位','Token','输入 / 缓存读取 / 输出','等价费用 USD'],visible.map(g=>[esc(g.name),fmt(g.tokens),isProject?runtime(g.activeKnown?g.active:undefined):['inputTokens','cachedInputTokens','outputTokens'].map(k=>g.rows.every(r=>r[k]!==undefined)?fmt(g.rows.reduce((s,r)=>s+r[k],0)):'未知').join(' / '),amount(equivalent(g.rows,g.tokens))])):empty('此期间暂无可见明细。导入不会上传到网站。');
    $(kind+'-pager').innerHTML=groups.length>limit?'<button class="secondary" data-kind="'+kind+'" data-step="-1" '+(num===1?'disabled':'')+'>上一页</button><span>'+num+' / '+totalPages+'</span><button class="secondary" data-kind="'+kind+'" data-step="1" '+(num===totalPages?'disabled':'')+'>下一页</button>':'';
  }
  function price(){const r=L.rates[target];$('price-detail').innerHTML='<p><b>'+esc(r.name)+'</b> · Standard · 每百万 Token：输入 $'+r.input.toFixed(3)+'，缓存读取 $'+r.cached.toFixed(3)+'，缓存写入 $'+r.write.toFixed(3)+'，输出 $'+r.output.toFixed(3)+'。</p><p>费用 = 未缓存输入 × 输入价 + 缓存读取 × 读取价 + 缓存写入 × 写入价 + 输出 × 输出价。推理 Token 已包含在输出中，不重复计费。</p><p>单次输入超过 272,000 Token 时，整次请求输入及缓存价格 ×2、输出 ×1.5。High 不单独加价。仅总量时使用近14天输入/缓存/输出加权均价。价格核对：2026-10-13。</p><a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noreferrer">查看官方单价 ↗</a>';}
  function statistics(){const through=selected(),rows=daily.filter(r=>r.date<=through&&L.known(r)),tokens=rows.reduce((s,r)=>s+r.tokens,0),activeRows=source==='local'?rows.filter(r=>r.activeMinutes!==undefined):[],mins=activeRows.reduce((s,r)=>s+r.activeMinutes,0);
    const items=[['已记录 Token',rows.length?fmt(tokens):'未知'],['任务运行时长',activeRows.length?runtime(mins):'未知'],['有使用记录',rows.filter(r=>r.tokens>0).length+' 天'],['已确认零值',rows.filter(r=>r.tokens===0&&r.complete!==false).length+' 天']];
    $('stats-detail').innerHTML=items.map(([label,value])=>'<article class="stat-box"><small>'+label+'</small><b>'+value+'</b><small>当前来源 · 截至 '+through+'</small></article>').join('');
    heatmap('stats-heatmap',90);const s=L.summary(daily,L.addDays(through,-89),through);$('coverage-detail').innerHTML='<h3>覆盖情况</h3><p>最近90天 '+coverageNote(s)+'。本机日志的“0”只表示采集范围内没有记录，并不证明其他设备或普通 ChatGPT 未使用。</p><p>任务区间按每日并集统计；项目间重叠时长不会在每日总量重复累计，项目时长之和可能大于每日并集。</p>';
  }
  function health(){const c=data.coverage||{};$('official-meta').textContent='账号累计 '+(data.official?.lifetimeTokens!==undefined?fmt(data.official.lifetimeTokens):'未知')+' Token · '+(data.official?.daily.length||0)+' 个日桶 · 采集时间 '+(data.official?.capturedAt||base.official?.capturedAt||'未知');
    $('health-detail').innerHTML='<p>本机日志：'+(c.start?c.start+' 至 '+c.end:'覆盖未知')+' · '+(c.complete===true?'文件扫描完整':c.complete===false?'扫描存在缺口':'完整性未知')+'</p>'+[['skippedFiles','无法读取文件'],['malformedLines','无效记录'],['repeatedNotifications','已排除重复通知'],['interruptedTasks','未完成任务'],['unattributedReports','缺少累计计数']].map(([k,label])=>'<p>'+label+'：'+(c[k]===undefined?'未知':fmt(c[k]))+'</p>').join('')+'<p>浏览器保存：'+(storageAvailable?'可用':'不可用，仅会话')+' · 本机导入 '+(persisted?'已保存':'当前公开快照或会话数据')+'</p>';}
  function render(){header();const latest=[L.chinaDate(),daily.at(-1)?.date||''].sort().at(-1);for(const prefix of ['chart','calendar','stats']){$(prefix+'-prev').disabled=selected()<='0001-01-01';$(prefix+'-next').disabled=selected()>=latest;}if(page==='overview'){metrics();chart();heatmap('heatmap',14);mix();projectPreview();}else if(page==='projects')details('project');else if(page==='models'){price();details('model');}else if(page==='stats')statistics();else if(page==='settings')health();}
  function openPage(name){page=pages[name]?name:'overview';for(const id of Object.keys(pages))$('page-'+id).hidden=id!==page;document.querySelectorAll('.nav').forEach(a=>{const on=a.dataset.page===page;a.classList.toggle('active',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});$('page-title').textContent=pages[page];if($('mobile-nav').open)$('mobile-nav').close();render();}
  function chooseDay(day){if(!L.validDate(day))return;$('focus-date').value=day;detailPages={projects:1,models:1};render();}
  document.querySelectorAll('[data-range]').forEach(b=>b.addEventListener('click',()=>{range=b.dataset.range==='year'?'year':Number(b.dataset.range);chart();}));
  document.querySelectorAll('[data-open]').forEach(b=>b.addEventListener('click',()=>{window.location.hash=b.dataset.open;openPage(b.dataset.open);}));
  document.querySelectorAll('.nav').forEach(a=>a.addEventListener('click',()=>openPage(a.dataset.page)));
  window.addEventListener('hashchange',()=>openPage(window.location.hash.slice(1)));
  $('focus-date').addEventListener('change',()=>{if(!L.validDate(selected()))return;detailPages={projects:1,models:1};render();});
  $('source-select').addEventListener('change',e=>{source=e.target.value==='local'?'local':'official';rebuild();render();});
  $('latest-date').addEventListener('click',()=>{if(daily.length)chooseDay(daily.at(-1).date);});
  $('chart-details').addEventListener('toggle',()=>{if($('chart-details').open)chartTable();});
  function dateTarget(e){return e.target.closest?.('[data-date]');}
  for(const prefix of ['chart','calendar','stats'])for(const [tail,step]of [['prev',-1],['next',1]])$(prefix+'-'+tail).addEventListener('click',()=>{if(!$(prefix+'-'+tail).disabled)chooseDay(L.addDays(selected(),step));});
  function dateScroller(node){let drag=null,blockClick=false;
    node.addEventListener('pointerdown',e=>{blockClick=false;if(e.pointerType==='mouse'&&e.button===0)drag={x:e.clientX,left:node.scrollLeft,id:e.pointerId,moved:false};});
    node.addEventListener('pointermove',e=>{if(!drag)return;const delta=e.clientX-drag.x;if(Math.abs(delta)>5&&!drag.moved){drag.moved=true;node.setPointerCapture?.(drag.id);node.classList.add('dragging');}if(drag.moved){node.scrollLeft=drag.left-delta;e.preventDefault();}});
    node.addEventListener('pointerup',()=>{blockClick=!!drag?.moved;drag=null;node.classList.remove('dragging');});
    node.addEventListener('pointercancel',()=>{drag=null;blockClick=false;node.classList.remove('dragging');});
    node.addEventListener('dragstart',e=>e.preventDefault());
    node.addEventListener('click',e=>{if(blockClick){blockClick=false;e.preventDefault();e.stopPropagation();return;}const b=dateTarget(e);if(b)chooseDay(b.dataset.date);});
  }
  for(const id of ['heatmap','stats-heatmap','chart'])dateScroller($(id));
  $('chart').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){const b=dateTarget(e);if(b){e.preventDefault();chooseDay(b.dataset.date);}}});
  for(const [id,output]of [['chart','chart-readout'],['heatmap','calendar-readout'],['stats-heatmap','stats-readout']])for(const event of ['pointermove','focusin'])$(id).addEventListener(event,e=>{if(event==='pointermove'&&(e.buttons||e.pointerType==='touch'))return;const b=dateTarget(e);if(b){const text=dateInfo(b.dataset.date);if($(output).textContent!==text)$(output).textContent=text;}});
  $('menu-button').addEventListener('click',()=>{$('mobile-nav').showModal();});
  $('close-menu').addEventListener('click',()=>{$('mobile-nav').close();});
  for(const kind of ['project','model']){
    for(const tail of ['period','sort'])$(kind+'-'+tail).addEventListener('change',()=>{detailPages[kind==='project'?'projects':'models']=1;details(kind);});
    let timer;$(kind+'-search').addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>{detailPages[kind==='project'?'projects':'models']=1;details(kind);},120);});
    $(kind+'-pager').addEventListener('click',e=>{const b=e.target.closest?.('[data-step]');if(b){detailPages[kind==='project'?'projects':'models']+=Number(b.dataset.step);details(kind);}});
  }
  $('target-model').addEventListener('change',e=>{if(L.rates[e.target.value])target=e.target.value;render();});
  $('currency').addEventListener('change',e=>{currency=e.target.value;render();});
  function persist(candidate){if($('session-only').checked||!storageAvailable)return false;localStorage.setItem(storageKey,JSON.stringify(candidate));return true;}
  function accept(candidate,message){const saved=persist(candidate);undo=data;data=candidate;persisted=saved;$('undo-import').disabled=false;$('import-status').textContent=message+(saved?'已保存到当前浏览器。':'仅在当前会话保留。');rebuild();render();}
  $('import-json').addEventListener('change',async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>5_000_000)throw Error('文件超过 5 MB');const incoming=L.validate(JSON.parse(await f.text()));accept(L.merge(data,incoming),'导入成功，重叠日期已更新，历史日期保留。');}catch(err){$('import-status').textContent='导入失败，原数据已保留：'+err.message;}finally{e.target.value='';}});
  $('undo-import').addEventListener('click',()=>{if(!undo)return;try{persisted=persist(undo);data=undo;undo=null;$('undo-import').disabled=true;$('import-status').textContent='已撤销最近导入。';rebuild();render();}catch(err){$('import-status').textContent='撤销未保存，当前数据保留：'+err.message;}});
  $('reset-local').addEventListener('click',()=>{try{if(storageAvailable){localStorage.removeItem(storageKey);localStorage.removeItem(oldKey);}undo=data;data=base;persisted=false;$('undo-import').disabled=false;$('import-status').textContent='已清除本机导入，可撤销本次操作。';rebuild();render();}catch(err){$('import-status').textContent='清除失败，当前数据保留：'+err.message;}});
  function download(text,type,name){const blob=new Blob([text],{type}),a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  $('export-json').addEventListener('click',()=>download(JSON.stringify(data,null,2),'application/json','token-ledger-private.json'));
  $('export-public').addEventListener('click',()=>download(JSON.stringify(L.publicSnapshot(data),null,2),'application/json','token-ledger-public.json'));
  $('export-csv').addEventListener('click',()=>{
    const kind=$('csv-kind').value||'daily';let heads,rs;
    if(kind==='projects'||kind==='models'){const xs=source==='local'?data.local?.[kind]||[]:[];heads=['日期',kind==='projects'?'项目':'模型','档位','Token','输入','缓存读取','缓存写入','输出','推理输出(包含在输出内)','任务运行分钟','换算模型','API等价USD'];rs=xs.map(r=>[r.date,r.project||r.model,r.effort||'',r.tokens,r.inputTokens??'',r.cachedInputTokens??'',r.cacheWriteInputTokens??'',r.outputTokens??'',r.reasoningOutputTokens??'',r.activeMinutes??'',L.rates[target].name,equivalent([r],r.tokens)??'']);}
    else if(kind==='monthly'){const m=new Map();for(const r of daily){const k=r.date.slice(0,7);if(!m.has(k))m.set(k,[]);m.get(k).push(r);}heads=['月份','来源','已记录Token','已覆盖日桶','状态','任务运行分钟','换算模型','API等价USD'];rs=[...m].map(([month,xs])=>{const known=xs.filter(L.known),s=L.summary(xs,month+'-01',L.addDays(month==='9999-12'?month+'-31':L.addDays(month+'-01',32).slice(0,7)+'-01',-1));return [month,source,known.reduce((s,r)=>s+r.tokens,0),s.covered,coverageNote(s),source==='local'&&known.every(r=>r.activeMinutes!==undefined)?known.reduce((s,r)=>s+r.activeMinutes,0):'',L.rates[target].name,equivalent(known,known.reduce((s,r)=>s+r.tokens,0))??''];});}
    else{heads=['日期','来源','Token','覆盖','任务运行分钟','换算模型','API等价USD'];rs=daily.map(r=>[r.date,source,L.known(r)?r.tokens:'',L.known(r)?(r.complete===false?'部分':'已记录'):'未知',r.activeMinutes??'',L.rates[target].name,L.known(r)?equivalent([r],r.tokens)??'':'']);}
    download(L.csv(heads,rs),'text/csv;charset=utf-8','token-ledger-'+kind+'.csv');
  });
  async function share(){
    const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=860;const ctx=canvas.getContext('2d');ctx.fillStyle='#faf5ef';ctx.fillRect(0,0,1080,860);
    ctx.fillStyle='#5c4f68';ctx.font='bold 44px "Microsoft YaHei",sans-serif';ctx.fillText('✦ Token 活动账本',70,95);ctx.font='23px "Microsoft YaHei",sans-serif';ctx.fillStyle='#82758a';ctx.fillText((source==='local'?'本机 Codex':'账号快照')+' · '+selected(),70,145);
    const ms=getMetrics(),labels={life:'累计已记录',year:'年累计',month:'月累计',week:'周累计',day:'所选日'};
    let y=220;for(const k of ['life','year','month','week','day']){ctx.font='24px "Microsoft YaHei",sans-serif';ctx.fillStyle='#82758a';ctx.fillText(labels[k],70,y);ctx.font='bold 32px "Segoe UI",sans-serif';ctx.fillStyle='#514359';ctx.fillText(ms[k].tokens===null?'未知':fmt(ms[k].tokens)+' Token',260,y);ctx.font='25px "Segoe UI",sans-serif';ctx.fillStyle='#62866f';ctx.fillText(ms[k].cost===null?'—':'$'+moneyNumber(ms[k].cost),815,y);y+=85;}
    ctx.fillStyle='#82758a';ctx.font='21px "Microsoft YaHei",sans-serif';ctx.fillText(L.rates[target].name+' · Standard API 等价估算',70,700);ctx.fillText('仅已覆盖记录 · 非订阅账单 · 零模型调用',70,742);ctx.font='17px "Microsoft YaHei",sans-serif';ctx.fillText('快照 '+(data[source]?.capturedAt||data.capturedAt||'未知')+' · 金额为美元',70,790);
    canvas.toBlob(blob=>{if(!blob){status('摘要图片生成失败，请重试。');return;}const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download='token-ledger-summary.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('摘要图片已生成，仅含汇总。');},'image/png');
  }
  for(const id of ['share-top','share-png'])$(id).addEventListener('click',share);
  function showFx(cached=false){$('fx-rate').textContent=fxData?'$1 = ¥'+fxData.rate.toFixed(4):'汇率暂不可用';$('fx-date').textContent=fxData?fxData.date+' · '+(cached?'缓存':'每日')+'参考价':'USD / CNY · 未取得';}
  try{const raw=readStorage('token-ledger-fx-v2');if(raw){const d=JSON.parse(raw);if(L.validFx(d))fxData=d;}}catch{}
  showFx(true);
  async function fx(){const button=$('fx-refresh');button.disabled=true;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);try{const response=await fetch('https://api.frankfurter.dev/v2/rate/USD/CNY',{signal:controller.signal});if(!response.ok)throw Error('汇率服务暂不可用');const d=await response.json();if(!L.validFx(d))throw Error('汇率响应格式不正确');fxData={date:d.date,rate:d.rate,base:'USD',quote:'CNY',fetchedAt:L.chinaDate()};try{localStorage.setItem('token-ledger-fx-v2',JSON.stringify(fxData));}catch{}showFx();if(currency==='CNY')render();}catch{showFx(true);}finally{clearTimeout(timer);button.disabled=false;}}
  $('fx-refresh').addEventListener('click',fx);
  rebuild();openPage(window.location.hash.slice(1));
  if(!fxData||fxData.fetchedAt!==L.chinaDate())fx();
})();
