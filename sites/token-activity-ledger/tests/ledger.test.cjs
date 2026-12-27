const test=require('node:test'),assert=require('node:assert/strict'),L=require('../dist/ledger.js');
const snapshot=()=>({version:1,capturedAt:'2026-10-13T01:00:00Z',official:{capturedAt:'2026-10-12T15:00:00Z',lifetimeTokens:200,daily:[{date:'2026-10-12',tokens:200}]},local:{capturedAt:'2026-10-13T01:00:00Z',daily:[{date:'2026-10-13',tokens:10}],projects:[],models:[]}});
test('natural year and Shanghai midnight preserve calendar dates',()=>{assert.equal(L.chinaDate(new Date('2026-10-12T16:00:00Z')),'2026-10-13');assert.equal(L.rangeDates('2026-03-01','year')[0],'2026-01-01');assert.ok(L.validDate('2024-02-29'));assert.ok(!L.validDate('2026-02-29'));assert.equal(L.periodStart('2026-10-13','week'),'2026-10-12');});
test('unknown zero from incomplete collection is not a confirmed zero',()=>{const s=L.summary([{date:'2026-10-12',tokens:0,complete:false},{date:'2026-10-13',tokens:0,complete:true}],'2026-10-12','2026-10-13');assert.equal(s.covered,1);assert.equal(s.tokens,0);});
test('separate source freshness survives validation and merge',()=>{const d=L.validate(snapshot());assert.equal(d.official.capturedAt,'2026-10-12T15:00:00Z');const m=L.merge(d,{version:1,capturedAt:'2026-10-14T01:00:00Z',local:{capturedAt:'2026-10-14T01:00:00Z',daily:[{date:'2026-10-14',tokens:5}]}});assert.equal(m.official.capturedAt,d.official.capturedAt);assert.equal(m.local.capturedAt,'2026-10-14T01:00:00Z');});
test('overlap replaces a day instead of double counting; older days stay',()=>{const d=snapshot();d.local.daily.unshift({date:'2026-10-12',tokens:20});const m=L.merge(d,{version:1,local:{daily:[{date:'2026-10-13',tokens:30}]}});assert.equal(m.local.daily.length,2);assert.equal(m.local.daily[1].tokens,30);});
test('cached input and reasoning output are not charged twice',()=>{assert.equal(L.cost({tokens:110,inputTokens:100,cachedInputTokens:80,outputTokens:10,reasoningOutputTokens:5}),.0000078);});
test('invalid fee buckets cannot override the actual sample',()=>{const d=snapshot();d.priceProfile={tokens:10,inputTokens:8,outputTokens:2,priceBuckets:{short:{tokens:900,inputTokens:899,outputTokens:1},long:{}}};assert.throws(()=>L.validate(d));});
test('CSV escapes quotes, newlines, formula-like names and has a BOM',()=>{const s=L.csv(['name','tokens'],[['=CMD()',10],['a"b\nc',20]]);assert.ok(s.startsWith('\uFEFF'));assert.ok(s.includes('"\'=CMD()","10"'));assert.ok(s.includes('"a""b\nc"'));});
test('public export strips local identifying rows',()=>{const d=snapshot();d.local.projects=[{project:'private-name',date:'2026-10-13',tokens:10}];d.local.models=[{model:'private-model',effort:'high',date:'2026-10-13',tokens:10}];assert.ok(!JSON.stringify(L.publicSnapshot(d)).includes('private-'));});
test('FX accepts only a positive finite reference rate and actual calendar day',()=>{assert.ok(L.validFx({date:'2026-10-12',rate:6.8}));for(const rate of [0,-1,Infinity,'6.8'])assert.ok(!L.validFx({date:'2026-10-12',rate}));assert.ok(!L.validFx({date:'2026-02-30',rate:6.8}));});
test('fee buckets with no input/output categories cannot yield a fake zero',()=>{const d=snapshot();d.local.daily=[{date:'2026-10-13',tokens:10,priceBuckets:{short:{tokens:10},long:{}}}];assert.throws(()=>L.validate(d));});

test('both ledgers retain persistent mode reported by the local log',()=>{
  const site=require('../../../workbuddysite/ledger.js');
  const data=snapshot();data.local.models=[{date:'2026-10-13',model:'gpt-6.3-astra',effort:'persistent',tokens:10}];
  for(const ledger of [L,site])assert.equal(ledger.validate(data).local.models[0].effort,'persistent');
});
