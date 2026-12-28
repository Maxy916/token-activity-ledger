const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto');
const L=require('../dist/ledger.js');
function atomic(file,data){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(data)+'\n',{flag:'wx'});fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function atomicOnce(file,data){
  if(fs.existsSync(file))return;
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{
    fs.writeFileSync(tmp,JSON.stringify(data)+'\n',{flag:'wx'});
    try{fs.linkSync(tmp,file);}catch(err){if(err.code!=='EEXIST')throw err;}
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function saveUpdate(root,input,seed,{preserveHistory=true}={}){
  const fresh=L.validate(input);
  if(!fresh.local||!fresh.capturedAt||fresh.coverage?.complete!==true||fresh.coverage.skippedFiles||fresh.coverage.malformedLines)throw Error('incomplete collection; previous files retained');
  const day=L.chinaDate(new Date(fresh.capturedAt));
  if(preserveHistory&&(fresh.coverage.end!==day||!fresh.local.daily.some(row=>row.date===day)))throw Error('collection day mismatch; retry after midnight');
  fresh.local.capturedAt=fresh.capturedAt;
  fresh.local.daily=fresh.local.daily.map(row=>row.date===day?{...row,complete:false}:row);
  const privateFile=path.join(root,'private-data/latest.json');
  let previous=fs.existsSync(privateFile)?L.validate(JSON.parse(fs.readFileSync(privateFile,'utf8'))):L.validate(seed);
  const publicFile=path.join(root,'daily-data/latest.json');
  // Preserve historical private exports on the first scheduled run only.
  if(!fs.existsSync(privateFile)){
    const folder=path.dirname(privateFile);
    if(fs.existsSync(folder))for(const name of fs.readdirSync(folder).filter(n=>/^collected-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort())previous=L.merge(previous,JSON.parse(fs.readFileSync(path.join(folder,name),'utf8')));
  }
  if(previous.local?.capturedAt&&Date.parse(previous.local.capturedAt)>Date.parse(fresh.capturedAt))throw Error('older collection; previous files retained');
  const backfilledDates=[],backfillSkippedDates=[];
  if(preserveHistory){
    const oldDays=new Map((previous.local?.daily||[]).map(row=>[row.date,row]));
    const occupied=new Set([...(previous.local?.projects||[]),...(previous.local?.models||[])].filter(row=>row.tokens>0||row.complete!==false).map(row=>row.date));
    for(const row of fresh.local.daily){
      const old=oldDays.get(row.date);
      if(row.date>=day||row.tokens===0)continue;
      if(old&&(old.complete===true||old.tokens>0&&old.complete===false)&&row.tokens>old.tokens){
        const monotonic=(a,b)=>L.keys.every(k=>a[k]===undefined||b[k]!==undefined&&b[k]>=a[k])&&(!a.priceBuckets||!!b.priceBuckets&&['short','long'].every(p=>L.keys.every(k=>a.priceBuckets[p][k]===undefined||b.priceBuckets[p][k]!==undefined&&b.priceBuckets[p][k]>=a.priceBuckets[p][k])));
        const consistent=['projects','models'].every(kind=>{
          const key=r=>kind==='projects'?r.project:r.model+'\0'+r.effort;
          const before=(previous.local?.[kind]||[]).filter(r=>r.date===row.date),after=fresh.local[kind].filter(r=>r.date===row.date),map=new Map(after.map(r=>[key(r),r]));
          return before.reduce((s,r)=>s+r.tokens,0)===old.tokens&&after.reduce((s,r)=>s+r.tokens,0)===row.tokens&&before.every(r=>map.has(key(r))&&monotonic(r,map.get(key(r))));
        });
        if(consistent&&monotonic(old,row))backfilledDates.push(row.date);else backfillSkippedDates.push(row.date);
        continue;
      }
      if(old&&!(old.tokens===0&&old.complete===false))continue;
      if(occupied.has(row.date))backfillSkippedDates.push(row.date);else backfilledDates.push(row.date);
    }
    const allowed=new Set([day,...backfilledDates]);
    for(const key of ['daily','projects','models'])fresh.local[key]=fresh.local[key].filter(row=>allowed.has(row.date));
  }
  const merged=L.merge(previous,fresh),pub=L.validate(L.publicSnapshot(merged));
  if(pub.local.projects.length||pub.local.models.length)throw Error('public privacy check failed');
  const archive=path.join(root,'private-data/collected-'+day+'.json');
  if(preserveHistory)atomicOnce(archive,merged);
  atomic(privateFile,merged);atomic(publicFile,pub);
  // 每日存档：latest.json 是单点，损坏后只能靠存档链恢复；此前仅首次运行读存档、从不写存档
  if(!preserveHistory)atomic(archive,merged);
  const status={lastSuccessAt:fresh.capturedAt,localDays:pub.local.daily.length,officialCapturedAt:pub.official?.capturedAt||null,privateBytes:fs.statSync(privateFile).size,publicBytes:fs.statSync(publicFile).size,coverage:fresh.coverage};
  if(preserveHistory){status.backfilledDates=backfilledDates;status.backfillSkippedDates=backfillSkippedDates;}
  atomic(path.join(root,'daily-data/update-status.json'),status);
  return status;
}
if(require.main===module){
  if(process.env.WORKBUDDY_MUTEX_HELD!=='1'){
    try{
      const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'run-daily-update.ps1'),'-NodePath',process.execPath];
      if(process.argv.includes('--preserve-history'))args.push('-PreserveHistory');
      if(process.argv.includes('--refresh-snapshot'))args.push('-RefreshSnapshot');
      execFileSync('powershell.exe',args,{stdio:'inherit',timeout:1_020_000,windowsHide:true});
    }catch(err){console.error('Daily update failed. '+err.message);process.exitCode=1;}
  }else try{
    const root=path.resolve(__dirname,'../../..');
    function update(home){
      const seed={version:1,local:{daily:[],projects:[],models:[]}};
      const env=home?{...process.env,CODEX_HOME:home}:process.env;
      const collect=()=>JSON.parse(execFileSync(process.execPath,[path.join(__dirname,'collect-codex-usage.mjs')],{env,encoding:'utf8',maxBuffer:20_000_000,timeout:300_000,windowsHide:true}));
      let fresh=collect();
      if(fresh.coverage?.end!==L.chinaDate(new Date(fresh.capturedAt))){console.error('Collection crossed midnight; retrying once.');fresh=collect();}
      return saveUpdate(root,fresh,seed,{preserveHistory:true});
    }
    const mode=process.env.WB_LAUNCH_MODE;
    console.log(JSON.stringify(mode?require('./codex-home.cjs').runWithHome(root,mode,update):update()));
  }catch(err){console.error('Daily update failed; check local logs and existing data. '+err.message);process.exitCode=1;}
}
module.exports={saveUpdate};
