const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),{pathToFileURL}=require('node:url');
const site=path.resolve(__dirname,'../../../workbuddysite'),L=require('../../../workbuddysite/ledger.js');
const chrome=process.env.CHROME_PATH || path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('dashboard reloads updated data and shows supported pricing tiers',{timeout:30000,skip:!fs.existsSync(chrome)},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workbuddy-site-test-'));
  const copy=path.join(dir,'site'),profile=path.join(dir,'profile');
  fs.cpSync(site,copy,{recursive:true});
  const browser=spawn(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
  const exited=new Promise(resolve=>browser.once('exit',resolve));let ws,seq=0;const pending=new Map(),errors=[];
  try{
    let port;
    for(let i=0;i<100;i++){try{port=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);if(port)break;}catch{}await delay(100);}
    assert.ok(port,'Chrome DevTools did not start');
    const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
    ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);});
    await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
    const send=(method,params={})=>new Promise(resolve=>{const id=++seq;pending.set(id,resolve);ws.send(JSON.stringify({id,method,params}));});
    const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.result.value;
    await send('Runtime.enable');await send('Page.enable');await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['https://*','http://*']});
    async function check(complete,tokens=0,date=L.chinaDate()){
      const stamp=new Date().toISOString(),data={version:1,capturedAt:stamp,coverage:{start:date,end:date,complete:true},local:{daily:[{date,tokens,complete}],projects:[],models:tokens?[{date,model:'gpt-6.3-astra',effort:'persistent',tokens,inputTokens:12000,outputTokens:345}]:[]}};
      fs.writeFileSync(path.join(copy,'snapshot.js'),'window.WB_SNAPSHOT = '+JSON.stringify(data)+';\n');
      await send('Page.navigate',{url:pathToFileURL(path.join(copy,'index.html')).href});
      let ready=false;
      for(let i=0;i<100;i++){ready=await evaluate("document.readyState==='complete' && !document.getElementById('skeleton')");if(ready)break;await delay(100);}
      assert.ok(ready,'dashboard did not finish loading');
      return evaluate("({value:document.getElementById('day-total').textContent,note:document.getElementById('day-note').textContent})");
    }
    fs.mkdirSync(path.join(dir,'private-data'));
    const statusFile=path.join(dir,'private-data/source.js');
    fs.writeFileSync(statusFile,'window.WB_SOURCE = '+JSON.stringify({result:'missing',path:'<b>synthetic & local</b>',source:'manual'})+';');
    const yesterday=L.addDays(L.chinaDate(),-1);
    const stale=await check(true,12345,yesterday);
    assert.equal(stale.value,'—');
    assert.equal(await evaluate("document.getElementById('latest-date').click();document.getElementById('focus-date').value"),yesterday);
    assert.equal(await evaluate("document.getElementById('day-total').textContent"),'1.2万');
    assert.equal(await evaluate("document.querySelector('#page-overview').textContent.includes('会员折现率')"),true);
    await evaluate("document.querySelector('.sidebar a[data-page=settings]').click()");
    assert.equal(await evaluate("document.querySelector('#collection-path').textContent"),'<b>synthetic & local</b>');
    assert.equal(await evaluate("document.querySelector('#collection-path b')"),null);
    assert.equal(await evaluate("document.querySelector('#collection-result').textContent.includes('未更新快照')"),true);
    assert.equal(await evaluate("JSON.stringify(window.WB_SNAPSHOT).includes('synthetic & local')"),false);
    fs.writeFileSync(statusFile,'window.WB_SOURCE = {"result":"demo"};');
    const unknown=await check(false);assert.equal(unknown.note,'暂无覆盖');assert.equal(unknown.value,'—');
    const zero=await check(true);assert.equal(zero.value,'0');assert.equal(zero.note,'已记录为 0');
    const updated=await check(false,12345);assert.equal(updated.value,'1.2万');assert.equal(updated.note,'部分日志 · 已记录');
    await evaluate("location.hash='#bymodel'");
    for(let i=0;i<100;i++){if(await evaluate("!document.getElementById('page-bymodel').hidden"))break;await delay(100);}
    assert.equal(await evaluate("document.getElementById('bymodel-detail').textContent.includes('gpt-6.3-astra')"),true);
    await send('Page.navigate',{url:pathToFileURL(path.join(copy,'index.html')).href+'#pricing'});
    let prices=[];
    for(let i=0;i<100;i++){
      prices=await evaluate("[...document.querySelectorAll('#pricing-detail tr')].map(r=>[...r.querySelectorAll('td')].map(c=>c.textContent.trim())).filter(r=>r.length)");
      if(prices.length)break;await delay(100);
    }
    const tier=(model,name)=>prices.find(r=>r[0].includes(model)&&r[1]===name);
    const standard=tier('gpt-6.3-astra','Standard');assert.ok(standard,'GPT-6.3 Astra Standard row missing');
    assert.deepEqual(standard.slice(2),['$8.00','$0.400','$10.00','$40.00']);
    assert.equal(tier('gpt-6.3-astra','Flex')[2],'不支持');
    assert.equal(tier('gpt-6.3-astra','Ultrafast')[2],'不支持');
    assert.equal(tier('gpt-6.2-astra','Flex')[2],'不支持');
    assert.deepEqual(tier('gpt-5.6-sol','Standard').slice(2),['$5.00','$0.500','$6.25','$30.00']);
    assert.equal(await evaluate("!!document.querySelector('#target-model option[value=\"gpt-6.3-astra\"]')"),true);
    await evaluate("location.hash='#calc'");
    for(let i=0;i<100;i++){if(await evaluate("!document.getElementById('page-calc').hidden"))break;await delay(100);}
    assert.equal(await evaluate("!!document.getElementById('blend-gpt-6.3-astra')"),true);
    await evaluate("document.querySelector('[data-blend-preset=even]').click()");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.blend-grid input')].map(x=>x.value)"),['20','20','20','20','20']);
    assert.deepEqual(errors,[]);
  }finally{
    if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({id:++seq,method:'Browser.close'}));
    await Promise.race([exited,delay(5000)]);
    assert.notEqual(browser.exitCode,null,'test browser did not close');
    if(ws)ws.close();
    assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
});
