const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {saveUpdate}=require('../tools/daily-update.cjs');
const fresh=()=>({version:1,capturedAt:'2026-10-18T01:00:00Z',coverage:{start:'2026-10-17',end:'2026-10-18',complete:true,skippedFiles:0,malformedLines:0},local:{daily:[{date:'2026-10-17',tokens:20},{date:'2026-10-18',tokens:5}],projects:[{date:'2026-10-18',project:'secret-project',tokens:5}],models:[{date:'2026-10-18',model:'secret-model',effort:'high',tokens:5}]}});
test('daily update retains history, separates privacy and freshness, and repeats without adding tokens',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-12T01:00:00Z',official:{daily:[{date:'2026-10-12',tokens:100}]},local:{daily:[{date:'2026-10-01',tokens:10}],projects:[],models:[]}};
    saveUpdate(dir,fresh(),seed);saveUpdate(dir,fresh(),seed);
    const pub=JSON.parse(fs.readFileSync(path.join(dir,'daily-data/latest.json'))),priv=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json')));
    assert.equal(pub.local.daily.reduce((s,r)=>s+r.tokens,0),35);
    assert.equal(pub.official.capturedAt,seed.capturedAt);
    assert.equal(pub.local.capturedAt,fresh().capturedAt);
    assert.equal(pub.local.daily.at(-1).complete,false);
    assert.equal(priv.local.projects[0].project,'secret-project');
    assert.ok(!JSON.stringify(pub).includes('secret-'));
    const before=fs.readFileSync(path.join(dir,'daily-data/latest.json'),'utf8');
    const bad=fresh();bad.coverage.complete=false;bad.coverage.skippedFiles=1;
    assert.throws(()=>saveUpdate(dir,bad,seed),/incomplete/);
    assert.equal(fs.readFileSync(path.join(dir,'daily-data/latest.json'),'utf8'),before);
    const invalid=fresh();invalid.local.daily[0].tokens=-1;
    assert.throws(()=>saveUpdate(dir,invalid,seed));
    assert.equal(fs.readFileSync(path.join(dir,'daily-data/latest.json'),'utf8'),before);
  }finally{assert.equal(path.dirname(dir),os.tmpdir());fs.rmSync(dir,{recursive:true,force:true});}
});

test('default update preserves older daily, project and model rows and existing archives',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-17T01:00:00Z',local:{daily:[{date:'2026-10-17',tokens:10}],projects:[{date:'2026-10-17',project:'old',tokens:10}],models:[{date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:10}]}};
    fs.mkdirSync(path.join(dir,'private-data'));
    fs.writeFileSync(path.join(dir,'private-data/latest.json'),JSON.stringify(seed));
    const archive=path.join(dir,'private-data/collected-2026-10-18.json');
    fs.writeFileSync(archive,'existing archive must stay unchanged');
    const input=fresh();
    input.local.projects.unshift({date:'2026-10-17',project:'old',tokens:20});
    input.local.models.unshift({date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:20});
    saveUpdate(dir,input,seed);
    const result=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json')));
    assert.equal(result.local.daily.find(r=>r.date==='2026-10-17').tokens,10);
    assert.equal(result.local.projects.find(r=>r.date==='2026-10-17').tokens,10);
    assert.equal(result.local.models.find(r=>r.date==='2026-10-17').tokens,10);
    assert.equal(result.local.daily.find(r=>r.date==='2026-10-18').tokens,5);
    assert.equal(fs.readFileSync(archive,'utf8'),'existing archive must stay unchanged');
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('guarded update rejects a scan that crossed midnight without changing data',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-17T01:00:00Z',local:{daily:[{date:'2026-10-17',tokens:10}],projects:[],models:[]}};
    fs.mkdirSync(path.join(dir,'private-data'));const file=path.join(dir,'private-data/latest.json');
    fs.writeFileSync(file,JSON.stringify(seed));const before=fs.readFileSync(file,'utf8');
    const input=fresh();input.capturedAt='2026-10-18T16:00:01Z';
    assert.throws(()=>saveUpdate(dir,input,seed,{preserveHistory:true}),/day|date|midnight/i);
    assert.equal(fs.readFileSync(file,'utf8'),before);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('guarded update creates the first daily archive without overwriting it on later runs',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-17T01:00:00Z',local:{daily:[{date:'2026-10-17',tokens:10}],projects:[],models:[]}};
    fs.mkdirSync(path.join(dir,'private-data'));fs.writeFileSync(path.join(dir,'private-data/latest.json'),JSON.stringify(seed));
    const input=fresh(),archive=path.join(dir,'private-data/collected-2026-10-18.json');
    saveUpdate(dir,input,seed,{preserveHistory:true});
    const original=fs.readFileSync(archive,'utf8');
    input.capturedAt='2026-10-18T02:00:00Z';input.local.daily[1].tokens=6;
    saveUpdate(dir,input,seed,{preserveHistory:true});
    assert.equal(fs.readFileSync(archive,'utf8'),original);
    const latest=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json'),'utf8'));
    assert.equal(latest.local.daily.find(r=>r.date==='2026-10-18').tokens,6);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('fills missing or unknown days and flags inconsistent completed days',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-18T00:00:00Z',local:{daily:[
      {date:'2026-10-14',tokens:0,complete:false},{date:'2026-10-15',tokens:0,complete:true},
      {date:'2026-10-16',tokens:8,complete:true},{date:'2026-10-17',tokens:0,complete:false}
    ],projects:[{date:'2026-10-17',project:'existing',tokens:2}],models:[]}};
    const input={version:1,capturedAt:'2026-10-18T01:00:00Z',coverage:{start:'2026-10-13',end:'2026-10-18',complete:true,skippedFiles:0,malformedLines:0},local:{
      daily:[{date:'2026-10-13',tokens:3},{date:'2026-10-14',tokens:4},{date:'2026-10-15',tokens:5},{date:'2026-10-16',tokens:9},{date:'2026-10-17',tokens:6},{date:'2026-10-18',tokens:7}],
      projects:[{date:'2026-10-13',project:'new',tokens:3},{date:'2026-10-14',project:'new',tokens:4},{date:'2026-10-15',project:'new',tokens:5},{date:'2026-10-16',project:'new',tokens:9},{date:'2026-10-17',project:'existing',tokens:6}],
      models:[{date:'2026-10-13',model:'gpt-6-luna',effort:'high',tokens:3},{date:'2026-10-14',model:'gpt-6-luna',effort:'high',tokens:4}]
    }};
    fs.mkdirSync(path.join(dir,'private-data'));fs.writeFileSync(path.join(dir,'private-data/latest.json'),JSON.stringify(seed));
    const archive=path.join(dir,'private-data/collected-2026-10-18.json');fs.writeFileSync(archive,'existing archive');
    const status=saveUpdate(dir,input,seed,{preserveHistory:true});
    const saved=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json'),'utf8')),daily=new Map(saved.local.daily.map(r=>[r.date,r]));
    assert.equal(daily.get('2026-10-13')?.tokens,3);
    assert.equal(daily.get('2026-10-14')?.tokens,4);
    assert.equal(daily.get('2026-10-15')?.tokens,0);assert.equal(daily.get('2026-10-15')?.complete,true);
    assert.equal(daily.get('2026-10-16')?.tokens,8);
    assert.equal(daily.get('2026-10-17')?.tokens,0);assert.equal(daily.get('2026-10-17')?.complete,false);
    assert.equal(daily.get('2026-10-18')?.tokens,7);
    assert.deepEqual(saved.local.projects.map(r=>r.date),['2026-10-13','2026-10-14','2026-10-17']);
    assert.equal(saved.local.projects.find(r=>r.date==='2026-10-17').tokens,2);
    assert.deepEqual(saved.local.models.map(r=>r.date),['2026-10-13','2026-10-14']);
    assert.equal(fs.readFileSync(archive,'utf8'),'existing archive');
    assert.deepEqual(status.backfilledDates,['2026-10-13','2026-10-14']);
    assert.deepEqual(status.backfillSkippedDates,['2026-10-15','2026-10-16','2026-10-17']);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('an empty scan does not invent confirmed zeroes for missing or unknown historical days',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-17T01:00:00Z',local:{daily:[{date:'2026-10-16',tokens:0,complete:false}],projects:[],models:[]}};
    const input={version:1,capturedAt:'2026-10-18T01:00:00Z',coverage:{start:'2026-10-15',end:'2026-10-18',complete:true,skippedFiles:0,malformedLines:0},local:{daily:[{date:'2026-10-15',tokens:0},{date:'2026-10-16',tokens:0},{date:'2026-10-18',tokens:7}],projects:[],models:[]}};
    fs.mkdirSync(path.join(dir,'private-data'));fs.writeFileSync(path.join(dir,'private-data/latest.json'),JSON.stringify(seed));
    saveUpdate(dir,input,seed,{preserveHistory:true});
    const saved=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json'),'utf8'));
    assert.equal(saved.local.daily.some(r=>r.date==='2026-10-15'),false);
    assert.equal(saved.local.daily.find(r=>r.date==='2026-10-16').complete,false);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('completes nonzero partial history when daily, project and model totals agree',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-17T01:00:00Z',local:{daily:[{date:'2026-10-17',tokens:10,complete:false}],projects:[{date:'2026-10-17',project:'old',tokens:10}],models:[{date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:10}]}};
    const input=fresh();input.local.projects.unshift({date:'2026-10-17',project:'old',tokens:20});input.local.models.unshift({date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:20});
    fs.mkdirSync(path.join(dir,'private-data'));fs.writeFileSync(path.join(dir,'private-data/latest.json'),JSON.stringify(seed));
    const archive=path.join(dir,'private-data/collected-2026-10-17.json');fs.writeFileSync(archive,'keep archive');
    const status=saveUpdate(dir,input,seed);const result=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json')));
    for(const key of ['daily','projects','models'])assert.equal(result.local[key].find(r=>r.date==='2026-10-17').tokens,20);
    assert.deepEqual(status.backfilledDates,['2026-10-17']);assert.equal(fs.readFileSync(archive,'utf8'),'keep archive');
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('leaves a partial day untouched when an existing project or model group shrinks',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-17T01:00:00Z',local:{daily:[{date:'2026-10-17',tokens:10,complete:false}],projects:[{date:'2026-10-17',project:'old',tokens:10}],models:[{date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:10}]}};
    const input=fresh();input.local.projects.unshift({date:'2026-10-17',project:'old',tokens:9},{date:'2026-10-17',project:'new',tokens:11});input.local.models.unshift({date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:20});
    fs.mkdirSync(path.join(dir,'private-data'));fs.writeFileSync(path.join(dir,'private-data/latest.json'),JSON.stringify(seed));
    const status=saveUpdate(dir,input,seed);const result=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json')));
    assert.equal(result.local.daily.find(r=>r.date==='2026-10-17').tokens,10);assert.deepEqual(status.backfillSkippedDates,['2026-10-17']);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('rechecks a completed day and incorporates consistent late events',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-17T01:00:00Z',local:{daily:[{date:'2026-10-17',tokens:10,complete:true}],projects:[{date:'2026-10-17',project:'old',tokens:10}],models:[{date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:10}]}};
    const input=fresh();input.local.daily[0].complete=true;input.local.projects.unshift({date:'2026-10-17',project:'old',tokens:20});input.local.models.unshift({date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:20});
    fs.mkdirSync(path.join(dir,'private-data'));fs.writeFileSync(path.join(dir,'private-data/latest.json'),JSON.stringify(seed));
    const archive=path.join(dir,'private-data/collected-2026-10-17.json');fs.writeFileSync(archive,'keep archive');
    const status=saveUpdate(dir,input,seed);const result=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json')));
    for(const key of ['daily','projects','models'])assert.equal(result.local[key].find(r=>r.date==='2026-10-17').tokens,20);
    assert.deepEqual(status.backfilledDates,['2026-10-17']);assert.equal(fs.readFileSync(archive,'utf8'),'keep archive');
    input.capturedAt='2026-10-18T02:00:00Z';input.local.daily[0].tokens=30;input.local.projects[0].tokens=30;input.local.models[0].tokens=30;
    saveUpdate(dir,input,seed);saveUpdate(dir,input,seed);
    const again=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json')));
    for(const key of ['daily','projects','models'])assert.equal(again.local[key].find(r=>r.date==='2026-10-17').tokens,30);
    assert.equal(fs.readFileSync(archive,'utf8'),'keep archive');
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});

test('updates a confirmed zero only when late logs have matching project and model details',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-update-'));
  try{
    const seed={version:1,capturedAt:'2026-10-17T01:00:00Z',local:{daily:[{date:'2026-10-17',tokens:0,complete:true}],projects:[],models:[]}};
    const input=fresh();input.local.projects.unshift({date:'2026-10-17',project:'new',tokens:20});input.local.models.unshift({date:'2026-10-17',model:'gpt-6-luna',effort:'high',tokens:20});
    fs.mkdirSync(path.join(dir,'private-data'));fs.writeFileSync(path.join(dir,'private-data/latest.json'),JSON.stringify(seed));
    saveUpdate(dir,input,seed);const result=JSON.parse(fs.readFileSync(path.join(dir,'private-data/latest.json')));
    assert.equal(result.local.daily.find(r=>r.date==='2026-10-17').tokens,20);
  }finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});
