(function(root){
  'use strict';
  const keys=['tokens','inputTokens','cachedInputTokens','cacheWriteInputTokens','outputTokens','reasoningOutputTokens'];
  // 官方 Standard 牌价，核对于 2026-12-13（developers.openai.com/api/docs/pricing）
  // 采集端只用 L.average() 的默认 Luna 价生成 priceProfile.averageUsdPerMillion，不按模型计费；
  // 与 workbuddysite/ledger.js 保持同一份牌价，避免日后两端口径漂移。
  const rates={
    'gpt-6-luna':{name:'GPT-6 Luna · High',input:.10,cached:.01,write:.125,output:.50},
    'gpt-6.3-astra':{name:'GPT-6.3 Astra · High',input:8,cached:.40,write:10,output:40},
    'gpt-6.2-astra':{name:'GPT-6.2 Astra · High',input:8,cached:.40,write:10,output:40},
    'gpt-6.2-sol':{name:'GPT-6.2 Sol · High',input:2,cached:.10,write:2.50,output:10},
    'gpt-6.1-terra':{name:'GPT-6.1 Terra · High',input:1,cached:.05,write:1.25,output:5},
    'gpt-6.1-sol':{name:'GPT-6.1 Sol · High',input:2,cached:.10,write:2.50,output:10},
    'gpt-6-sol':{name:'GPT-6 Sol · High',input:2,cached:.20,write:2.50,output:10},
    'gpt-6-astra':{name:'GPT-6 Astra · High',input:10,cached:1,write:12.50,output:50},
    'gpt-5.6-luna':{name:'GPT-5.6 Luna · High',input:.20,cached:.02,write:.25,output:1.20},
    'gpt-5.6-terra':{name:'GPT-5.6 Terra · High',input:2,cached:.20,write:2.50,output:12},
    'gpt-5.6-sol':{name:'GPT-5.6 Sol · High',input:5,cached:.50,write:6.25,output:30}
  };
  const efforts=new Set(['none','low','medium','high','xhigh','max','ultra','minimal','persistent','未知','unknown']);
  function integer(n){return Number.isSafeInteger(n)&&n>=0;}
  function validDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
  const chinaFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
  function chinaDate(d=new Date()){const p=chinaFormatter.formatToParts(d);return p.find(x=>x.type==='year').value+'-'+p.find(x=>x.type==='month').value+'-'+p.find(x=>x.type==='day').value;}
  function addDays(s,n){if(!validDate(s))throw Error('日期不正确');const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
  function periodStart(s,period){if(!validDate(s))throw Error('日期不正确');if(period==='year')return s.slice(0,4)+'-01-01';if(period==='month')return s.slice(0,7)+'-01';if(period==='week')return addDays(s,-((new Date(s+'T00:00:00Z').getUTCDay()+6)%7));return s;}
  function dates(from,to){if(!validDate(from)||!validDate(to)||from>to)throw Error('日期范围不正确');const result=[];for(let d=from;d<=to;d=addDays(d,1)){result.push(d);if(result.length>20000)throw Error('日期范围过大');}return result;}
  function rangeDates(s,range){return dates(range==='year'?periodStart(s,'year'):addDays(s,1-Number(range)),s);}
  function blank(){return Object.fromEntries(keys.map(k=>[k,0]));}
  function counts(x){if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Token 分项格式不正确');const o={};for(const k of keys){if(x[k]!==undefined){if(!integer(x[k]))throw Error('Token 数值必须是非负安全整数');o[k]=x[k];}}if(x.inputTokens!==undefined&&(x.cachedInputTokens||0)+(x.cacheWriteInputTokens||0)>x.inputTokens)throw Error('缓存量不能超过输入量');return o;}
  function buckets(x,total){if(!x||typeof x!=='object'||Array.isArray(x))throw Error('费用分项不正确');const o={short:counts(x.short||{}),long:counts(x.long||{})};for(const c of Object.values(o))if(c.tokens>0&&(c.inputTokens===undefined||c.outputTokens===undefined))throw Error('费用分项缺少输入或输出');for(const k of keys)if(total[k]!==undefined&&(o.short[k]||0)+(o.long[k]||0)!==total[k])throw Error('费用分项与 Token 合计不一致');return o;}
  function checkedRow(x,kind){if(!x||!validDate(x.date)||!integer(x.tokens))throw Error('日记录的日期或 Token 不正确');const o={date:x.date,...counts(x)};if(x.activeMinutes!==undefined){if(!integer(x.activeMinutes))throw Error('运行时长不正确');o.activeMinutes=x.activeMinutes;}if(x.complete!==undefined){if(typeof x.complete!=='boolean')throw Error('覆盖状态不正确');o.complete=x.complete;}
    for(const name of kind==='projects'?['project']:kind==='models'?['model','effort']:[]){if(typeof x[name]!=='string'||!x[name].trim()||x[name].length>512||/[\0-\x1f]/.test(x[name]))throw Error('名称或档位不正确');o[name]=x[name];}
    if(kind==='models'&&!efforts.has(o.effort))throw Error('无法识别模型档位');
    if(x.priceBuckets!==undefined)o.priceBuckets=buckets(x.priceBuckets,o);
    return o;
  }
  function rows(xs,kind='daily'){if(!Array.isArray(xs)||xs.length>50000)throw Error('明细应为合理大小的数组');const seen=new Set();return xs.map(x=>{const r=checkedRow(x,kind),k=r.date+(kind==='projects'?'\0'+r.project:kind==='models'?'\0'+r.model+'\0'+r.effort:'');if(seen.has(k))throw Error('存在重复日期或重复分组');seen.add(k);return r;}).sort((a,b)=>a.date.localeCompare(b.date));}
  function validate(d){if(!d||typeof d!=='object'||Array.isArray(d)||d.version!==1||(!d.official&&!d.local))throw Error('不是受支持的采集文件');const o={version:1};if(d.capturedAt!==undefined){if(typeof d.capturedAt!=='string'||!Number.isFinite(Date.parse(d.capturedAt)))throw Error('采集时间不正确');o.capturedAt=d.capturedAt;}
    if(d.official){o.official={daily:rows(d.official.daily)};if(d.official.lifetimeTokens!==undefined){if(!integer(d.official.lifetimeTokens))throw Error('累计 Token 不正确');o.official.lifetimeTokens=d.official.lifetimeTokens;}for(const k of ['coverageStart','coverageEnd'])if(d.official[k]!==undefined){if(!validDate(d.official[k]))throw Error('覆盖日期不正确');o.official[k]=d.official[k];}if(d.official.zeroInferenceDates!==undefined){if(!Array.isArray(d.official.zeroInferenceDates)||!d.official.zeroInferenceDates.every(validDate))throw Error('零值日期不正确');o.official.zeroInferenceDates=[...d.official.zeroInferenceDates];}}
    if(d.local)o.local={daily:rows(d.local.daily),projects:rows(d.local.projects||[],'projects'),models:rows(d.local.models||[],'models')};
    if(d.coverage){if(!validDate(d.coverage.start)||!validDate(d.coverage.end)||d.coverage.start>d.coverage.end)throw Error('覆盖范围不正确');o.coverage={start:d.coverage.start,end:d.coverage.end,timezone:'Asia/Shanghai'};if(d.coverage.complete!==undefined){if(typeof d.coverage.complete!=='boolean')throw Error('覆盖状态不正确');o.coverage.complete=d.coverage.complete;}for(const k of ['skippedFiles','interruptedTasks','malformedLines','repeatedNotifications','unattributedReports'])if(d.coverage[k]!==undefined){if(!integer(d.coverage[k]))throw Error('采集诊断不正确');o.coverage[k]=d.coverage[k];}if(o.local){if(o.local.daily.some(x=>x.date<o.coverage.start||x.date>o.coverage.end))throw Error('日记录超出覆盖范围');o.local.daily=o.local.daily.map(x=>({...x,complete:x.complete??o.coverage.complete}));}}
    for(const source of ['official','local'])if(d[source]&&o[source]){const stamp=d[source].capturedAt||d.capturedAt;if(stamp!==undefined){if(typeof stamp!=='string'||!Number.isFinite(Date.parse(stamp)))throw Error('来源采集时间不正确');o[source].capturedAt=stamp;}}
    if(d.priceProfile){const p=counts(d.priceProfile);if(!integer(p.tokens))throw Error('费用样本量不正确');if(d.priceProfile.averageUsdPerMillion!==undefined&&(!Number.isFinite(d.priceProfile.averageUsdPerMillion)||d.priceProfile.averageUsdPerMillion<0))throw Error('费用参数不正确');if(d.priceProfile.priceBuckets)p.priceBuckets=buckets(d.priceProfile.priceBuckets,p);o.priceProfile=p;}
    return o;
  }
  function costCounts(c,rate,long=false){if(c.inputTokens===undefined||c.outputTokens===undefined)return null;return ((c.inputTokens-(c.cachedInputTokens||0)-(c.cacheWriteInputTokens||0))*rate.input*(long?2:1)+(c.cachedInputTokens||0)*rate.cached*(long?2:1)+(c.cacheWriteInputTokens||0)*rate.write*(long?2:1)+c.outputTokens*rate.output*(long?1.5:1))/1e6;}
  function cost(row,model='gpt-6-luna'){const r=rates[model];if(!r||!row)return null;if(row.priceBuckets){const a=costCounts({...blank(),...row.priceBuckets.short},r),b=costCounts({...blank(),...row.priceBuckets.long},r,true);return a+b;}return costCounts(row,r);}
  function average(profile,model='gpt-6-luna'){const c=cost(profile,model);return profile?.tokens>0&&c!==null?c/profile.tokens:null;}
  function known(row){return !!row&&!(row.tokens===0&&row.complete===false);}
  function summary(xs,from,to){const map=new Map(xs.map(x=>[x.date,x])),ds=dates(from,to),covered=ds.map(d=>map.get(d)).filter(known);return {tokens:covered.reduce((s,x)=>s+x.tokens,0),rows:covered,covered:covered.length,days:ds.length,partial:covered.some(x=>x.complete===false)};}
  function joinRows(oldRows,newRows,key){const m=new Map(oldRows.map(x=>[key(x),x]));for(const x of newRows){const k=key(x),old=m.get(k);m.set(k,old&&(old.tokens||0)>(x.tokens||0)?old:x);}return [...m.values()].sort((a,b)=>a.date.localeCompare(b.date));}
  function merge(base,input){const d=validate(input),o={...base,capturedAt:d.capturedAt||base.capturedAt};if(d.official)o.official={...base.official,...d.official,daily:joinRows(base.official?.daily||[],d.official.daily,x=>x.date)};
    if(d.local){o.local={capturedAt:d.local.capturedAt||base.local?.capturedAt,daily:joinRows(base.local?.daily||[],d.local.daily,x=>x.date),projects:joinRows(base.local?.projects||[],d.local.projects,x=>x.date+'\0'+x.project),models:joinRows(base.local?.models||[],d.local.models,x=>x.date+'\0'+x.model+'\0'+x.effort)};}
    if(d.coverage){const all=o.local?.daily||[];o.coverage={...d.coverage,start:all[0]?.date||d.coverage.start,end:all.at(-1)?.date||d.coverage.end};}if(d.priceProfile)o.priceProfile=d.priceProfile;return validate(o);
  }
  function profile(xs){const p={...blank(),priceBuckets:{short:blank(),long:blank()}};let allBuckets=true;for(const x of xs){for(const k of keys)p[k]+=x[k]||0;if(!x.priceBuckets)allBuckets=false;else for(const group of ['short','long'])for(const k of keys)p.priceBuckets[group][k]+=x.priceBuckets[group][k]||0;}if(!allBuckets)delete p.priceBuckets;return p;}
  function publicSnapshot(d){const o={version:1,capturedAt:d.capturedAt};if(d.official)o.official=d.official;if(d.local)o.local={capturedAt:d.local.capturedAt,daily:d.local.daily,projects:[],models:[]};if(d.coverage)o.coverage=d.coverage;if(d.priceProfile)o.priceProfile=d.priceProfile;return o;}
  function csvCell(v){let s=String(v??'');if(typeof v==='string'&&/^\s*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
  function csv(headers,rs){return '\uFEFF'+[headers,...rs].map(r=>r.map(csvCell).join(',')).join('\r\n');}
  function escape(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function validFx(d){return !!d&&typeof d==='object'&&validDate(d.date)&&Number.isFinite(d.rate)&&d.rate>0&&(!d.base||d.base==='USD')&&(!d.quote||d.quote==='CNY');}
  const api={keys,rates,blank,validDate,chinaDate,addDays,periodStart,dates,rangeDates,validate,cost,average,known,summary,merge,profile,publicSnapshot,csv,escape,validFx};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.Ledger=api;
})(typeof window!=='undefined'?window:globalThis);
