import { readdirSync, readFileSync, existsSync, unlinkSync, statSync, openSync, readSync, closeSync, writeFileSync, renameSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import L from '../dist/ledger.js';

const today=L.chinaDate(),start=L.addDays(today,-13),dateList=L.dates(start,today);
// 所有产出数据都按 14 天窗口聚合（见下方 daily.has(date) 过滤），早于窗口起点写入的文件
// 不可能含窗口内的记录；打开站点时逐次全量重扫 1.2GB 日志是变慢主因，这里按 mtime 跳过旧文件，
// 把扫描成本永久限定在近 14 天，不再随历史积累增长。
const windowStartMs=Date.parse(start+'T00:00:00+08:00');
const daily=new Map(dateList.map(date=>[date,{date,...L.blank(),activeMinutes:0,priceBuckets:{short:L.blank(),long:L.blank()}}]));
const projects=new Map(),models=new Map(),intervals=new Map(),seen=new Set();
const diagnostics={skippedFiles:0,malformedLines:0,repeatedNotifications:0,interruptedTasks:0,unattributedReports:0};
const fields={tokens:'total_tokens',inputTokens:'input_tokens',cachedInputTokens:'cached_input_tokens',cacheWriteInputTokens:'cache_write_input_tokens',outputTokens:'output_tokens',reasoningOutputTokens:'reasoning_output_tokens'};
function counts(u){const o=L.blank();for(const [k,v] of Object.entries(fields)){if(u[v]!==undefined&&(!Number.isSafeInteger(u[v])||u[v]<0))return null;o[k]=u[v]||0;}if(!Number.isSafeInteger(u.total_tokens)||o.cachedInputTokens+o.cacheWriteInputTokens>o.inputTokens)return null;return o;}
function add(row,u){for(const k of L.keys)row[k]+=u[k];const bucket=u.inputTokens>272000?'long':'short';for(const k of L.keys)row.priceBuckets[bucket][k]+=u[k];}
function makeRow(extra){return {...extra,...L.blank(),priceBuckets:{short:L.blank(),long:L.blank()}};}
const allFiles=[];
function collect(dir,optional=false){
  let es;
  try{es=readdirSync(dir,{withFileTypes:true});}
  catch(err){if(!optional||err.code!=='ENOENT')diagnostics.skippedFiles++;return;}
  for(const e of es){const file=path.join(dir,e.name);if(e.isDirectory())collect(file);else if(e.isFile()&&(e.name.endsWith('.jsonl')||e.name.endsWith('.jsonl.zst'))){try{if(statSync(file).mtimeMs<windowStartMs)continue;}catch{}allFiles.push(file);}}}
const runtime=path.resolve(import.meta.dirname,'../../../runtime');
const ZST_PYTHONS=existsSync(runtime)?[path.join(runtime,'python','python.exe')]:['python','py'];
const ZST_BATCH='import sys;from compression import zstd\n\nfor i in range(1,len(sys.argv),2):\n try:\n  decoder=None\n  frames=0\n  with open(sys.argv[i],"rb") as source,open(sys.argv[i+1],"wb") as target:\n   while chunk:=source.read(1048576):\n    while chunk:\n     if decoder is None:decoder=zstd.ZstdDecompressor()\n     target.write(decoder.decompress(chunk))\n     if decoder.eof:\n      chunk=decoder.unused_data\n      decoder=None\n      frames+=1\n     else:chunk=b""\n   if decoder is not None or frames==0:raise ValueError("truncated zstd frame")\n  print(i//2)\n except Exception as ex:sys.stderr.write("ZST_FAIL "+str(sys.argv[i])+" "+(str(ex)[:120])+"\\n")';
const zstTemps=[],zstMap=new Map();
// 只记验证过的统计相关行的字节区间，不保存正文、项目名或用量。
// 每次重读原始字节；内容变动、采集代码变动或索引损坏都重新解析。
const indexFile=process.env.WORKBUDDY_MUTEX_HELD==='1'
  ? path.join(os.tmpdir(),'workbuddy-line-index.json') : null;
const nextIndex=new Map();
function checksum(blocks){
  return createHash('sha256').update(readFileSync(new URL(import.meta.url))).update(JSON.stringify(blocks)).digest('hex');
}
function loadIndex(){
  if(!indexFile)return;
  try{
    const saved=JSON.parse(readFileSync(indexFile,'utf8'));
    if(saved.checksum===checksum(saved.blocks))return new Map(saved.blocks);
  }catch{} // 首次运行或不可读时全量解析。
}
const previousIndex=loadIndex();
function saveIndex(){
  const tmp=indexFile+'.'+randomUUID()+'.tmp';
  try{
    const blocks=[...nextIndex];
    writeFileSync(tmp,JSON.stringify({blocks,checksum:checksum(blocks)}),{flag:'wx'});
    renameSync(tmp,indexFile);
  }catch{
    try{unlinkSync(tmp);}catch{}
    console.error('日志行索引未保存，不影响本次统计。');
  }
}

// 按完整行切块，跨块的 UTF-8 字节原样保留。单行超长时才扩容。
function* blocksOf(file){
  let fd;
  try{
    fd=openSync(file,'r');
    let buf=Buffer.allocUnsafe(4*1024*1024),used=0;
    while(true){
      const n=readSync(fd,buf,used,buf.length-used,null);
      if(!n){if(used)yield buf.subarray(0,used);break;}
      used+=n;
      const end=buf.subarray(0,used).lastIndexOf(10)+1;
      if(end){
        yield buf.subarray(0,end);
        buf.copyWithin(0,end,used);
        used-=end;
      }else if(used===buf.length){
        const larger=Buffer.allocUnsafe(used*2);
        buf.copy(larger);
        buf=larger;
      }
    }
  }catch{diagnostics.skippedFiles++;}
  finally{if(fd!==undefined)closeSync(fd);}
}
const reportTypes=new Set(['thread_settings_applied','task_started','task_complete','token_count']);
function* eventsOf(file){
  for(const block of blocksOf(file)){
    const key=indexFile && createHash('sha256').update(block).digest('hex');
    const known=previousIndex?.get(key);
    if(known){
      nextIndex.set(key,known);
      for(const [from,to] of known)yield JSON.parse(block.toString('utf8',from,to));
      continue;
    }
    const positions=[];
    for(let from=0,to;from<block.length;from=to+1){
      to=block.indexOf(10,from);
      if(to<0)to=block.length;
      if(to===from || (to===from+1 && block[from]===13))continue;
      let e;
      try{e=JSON.parse(block.toString('utf8',from,to));}
      catch{diagnostics.malformedLines++;continue;}
      if(key && (e.type==='session_meta'||e.type==='turn_context'||reportTypes.has(e.payload?.type)))positions.push([from,to]);
      yield e;
    }
    if(key)nextIndex.set(key,positions);
  }
}
function addInterval(from,to,project){if(to<=from)return;for(let cursor=from;cursor<to;){const date=L.chinaDate(new Date(cursor)),stop=Math.min(to,new Date(date+'T00:00:00+08:00').getTime()+86400000);if(daily.has(date)){const key=date+'\0'+project;if(!intervals.has(key))intervals.set(key,[]);intervals.get(key).push([cursor,stop])}cursor=stop;}}
function pendingInWindow(p){return p&&p.at<=new Date(today+'T23:59:59+08:00').getTime()&&L.chinaDate(new Date(p.at))>=start;}
function read(file){
  let id=path.basename(file),project='未识别项目',model='未知',effort='未知',lastCumulative=null,pending=null;
  for(const e of eventsOf(zstMap.get(file)||file)){
    const p=e.payload||{},ms=Date.parse(e.timestamp);
    if(e.type==='session_meta'){id=p.id||p.session_id||id;project=path.basename(p.cwd||'未识别项目');lastCumulative=null;continue;}
    if(e.type==='turn_context'){model=p.model||model;effort=p.effort||effort;}
    if(p.type==='thread_settings_applied'){model=p.thread_settings?.model||model;effort=p.thread_settings?.reasoning_effort||effort;}
    if(!Number.isFinite(ms)){if(p.type==='token_count'||p.type==='task_started'||p.type==='task_complete')diagnostics.malformedLines++;continue;}
    if(p.type==='task_started'){if(pendingInWindow(pending))diagnostics.interruptedTasks++;pending={at:ms,project};}
    if(p.type==='task_complete'&&pending){addInterval(pending.at,ms,pending.project);pending=null;}
    if(p.type!=='token_count'||!p.info?.last_token_usage)continue;
    const date=L.chinaDate(new Date(ms));
    if(!daily.has(date))continue;   // 窗口外记录提前跳过，省去 counts / stringify / Set 开销
    const u=counts(p.info.last_token_usage);if(!u){diagnostics.malformedLines++;continue;}
    const signature=id+'|'+e.timestamp+'|'+JSON.stringify(p.info.last_token_usage);
    if(seen.has(signature))continue;seen.add(signature);
    const cumulative=p.info.total_token_usage?JSON.stringify(p.info.total_token_usage):null;
    if(cumulative!==null&&cumulative===lastCumulative){if(daily.has(date))diagnostics.repeatedNotifications++;continue;}
    lastCumulative=cumulative;
    if(cumulative===null)diagnostics.unattributedReports++;
    add(daily.get(date),u);
    const pk=date+'\0'+project,mk=date+'\0'+model+'\0'+effort;
    if(!projects.has(pk))projects.set(pk,makeRow({date,project,activeMinutes:0}));if(!models.has(mk))models.set(mk,makeRow({date,model,effort}));
    add(projects.get(pk),u);add(models.get(mk),u);
  }
  if(pendingInWindow(pending))diagnostics.interruptedTasks++;
}
function union(es){es.sort((a,b)=>a[0]-b[0]);let a=-1,b=-1,total=0;for(const [x,y]of es){if(x>b){if(b>a)total+=b-a;a=x;b=y}else b=Math.max(b,y)}return total+(b>a?b-a:0);}
const home=process.env.CODEX_HOME || path.join(os.homedir(),'.codex');
const sessions=path.join(home,'sessions'),archive=path.join(home,'archived_sessions');
collect(sessions,existsSync(archive));
collect(archive,true);
// 批量解压全部 .zst（一次 python 进程，而非每个文件一次 spawn）
const zstFiles=allFiles.filter(f=>f.endsWith('.jsonl.zst'));let batchOk=false;
if(zstFiles.length){
  const pairs=[];
  for(let i=0;i<zstFiles.length;i++){const tmp=path.join(os.tmpdir(),'wb-zst-'+process.pid+'-'+i+'.jsonl');zstTemps.push(tmp);pairs.push(zstFiles[i],tmp);}
  for(const py of ZST_PYTHONS){try{const output=execFileSync(py,['-I','-c',ZST_BATCH,...pairs],{windowsHide:true,timeout:180000,encoding:'utf8'});const success=new Set(output.trim().split(/\s+/).filter(x=>/^\d+$/.test(x)).map(Number));for(let i=0;i<zstFiles.length;i++){if(success.has(i)&&existsSync(zstTemps[i]))zstMap.set(zstFiles[i],zstTemps[i]);else diagnostics.skippedFiles++;}batchOk=true;break;}catch(err){console.error('ZST_BATCH_FAIL ['+py+'] '+(err.code||'')+' '+(err.message||'').slice(0,120));}}
  if(!batchOk)console.error('ZST_UNAVAILABLE: decoder failed; no package installation attempted');
  if(!batchOk){for(const t of zstTemps){try{if(existsSync(t))unlinkSync(t);}catch{}}zstMap.clear();for(const f of zstFiles)diagnostics.skippedFiles++;}
}
// 读取并解析全部（已按窗口过滤的）日志
for(const f of allFiles)if(!f.endsWith('.jsonl.zst')||zstMap.has(f))read(f);
// 清理临时解压文件
for(const t of zstTemps){try{unlinkSync(t);}catch{}}
const all=new Map();for(const [key,es]of intervals){const [date,project]=key.split('\0');if(!projects.has(key))projects.set(key,makeRow({date,project,activeMinutes:0}));projects.get(key).activeMinutes=Math.round(union([...es])/60000);if(!all.has(date))all.set(date,[]);all.get(date).push(...es);}
for(const [date,es]of all)daily.get(date).activeMinutes=Math.round(union(es)/60000);
const complete=diagnostics.skippedFiles===0&&diagnostics.malformedLines===0;
if(complete && indexFile)saveIndex();
const days=[...daily.values()].map(x=>({...x,complete})),priceProfile=L.profile(days);priceProfile.averageUsdPerMillion=(L.average(priceProfile)||0)*1e6;
console.log(JSON.stringify({version:1,capturedAt:new Date().toISOString(),coverage:{start,end:today,timezone:'Asia/Shanghai',complete,...diagnostics},local:{daily:days,projects:[...projects.values()],models:[...models.values()]},priceProfile},null,2));
