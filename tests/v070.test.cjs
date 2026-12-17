'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {fixtureDir}=require('./fixture.cjs')
const {bootOptions,safeBounds,DesktopPrefs,diagnostics,reveal,keyBinding,requestSignal}=require('../lib/desktop')
const {DisconnectGrace,LaunchMonitor}=require('../lib/launch')
const {GameLibrary,identifyGameId,matchesGame}=require('../lib/games')
const {Desk}=require('../lib/game')
const {WindowDock,HELPER_PS}=require('../lib/dock')
const {PlaybookStore}=require('../lib/playbooks')
const {WeightStore}=require('../lib/weights')
const {LocalMcpServer}=require('../lib/mcp-server')
const {ManagedBalatroBridge}=require('../lib/balatro-bridge')
const {Updates,atomic}=require('../lib/updates')
const {pack}=require('../tools/release.cjs')

test('isolation accepts spaced Chinese paths but never falls back on ambiguous or overlapping input',()=>{
  const root=fixtureDir('boot-'),normal=path.join(root,'normal'),tmp=path.join(root,'tmp')
  const parse=(...args)=>bootOptions(args,normal,tmp,root)
  assert.deepEqual(parse(),{home:normal,isolatedMode:false,test:false,wsPort:8000})
  const home=path.join(root,'单独 测试')
  const isolated=parse('--data-dir=单独 测试','--ws-port=0')
  assert.deepEqual(isolated,{home,wsPort:0,isolatedMode:true,test:false})
  assert.equal(parse('--data-dir='+home,'--ws-port=65535').wsPort,65535)
  const a=parse('--self-check','--data-dir='+home),b=parse('--self-check','--data-dir='+home)
  assert.notEqual(a.home,b.home)
  assert.equal(path.dirname(a.home),home)
  assert.equal(a.wsPort,0)
  assert.equal(fs.existsSync(home),false)
  fs.writeFileSync(path.join(root,'occupied'),'x')
  for(const bad of ['--ws-port','--ws-port=','--ws-port=-1','--ws-port=1.5','--ws-port=65536','--ws-port=0x10',
    '--data-dir','--data-dir=','--data-dir=nul','--data-dir=occupied','--data-dir=normal','--data-dir=normal/a','--data-dir=.',
    '--data-dir=bad?dir','--data-dir=\\\\server\\share','--data-dir=C:relative']) assert.throws(()=>parse(bad),bad)
  assert.throws(()=>parse('--ws-port=0','--ws-port=1'))
  fs.mkdirSync(normal)
  fs.symlinkSync(normal,path.join(root,'alias'),'junction')
  assert.throws(()=>parse('--data-dir=alias/sub'))
  fs.mkdirSync(path.join(home,'games'),{recursive:true})
  fs.symlinkSync(normal,path.join(home,'games','sts2'),'junction')
  assert.throws(()=>parse('--data-dir='+home))
})

test('normal bounds survive negative coordinates; detached or invalid displays recenter; tray restores only minimized',()=>{
  const primary={x:0,y:40,width:1920,height:1040},left={x:-1280,y:0,width:1280,height:720}
  const saved={x:-1270,y:25,width:1100,height:660}
  assert.deepEqual(safeBounds(saved,primary,[primary,left]),saved)
  assert.deepEqual(safeBounds(saved,primary,[primary]),{x:410,y:230,width:1100,height:660})
  assert.deepEqual(safeBounds({...saved,x:Infinity},left,[left]),left)
  assert.equal(safeBounds({...saved,x:-100},primary,[primary]).x,0)
  const events=[]
  const win={isDestroyed:()=>false,isMinimized:()=>false,show:()=>events.push('show'),focus:()=>events.push('focus'),restore:()=>events.push('restore')}
  reveal(win);reveal({...win,isMinimized:()=>true});reveal({...win,isDestroyed:()=>true})
  assert.deepEqual(events,['show','focus','restore','show','focus'])
})

test('UI switches and normal bounds persist independently, reject non-boolean and protect damaged preferences',()=>{
  const home=fixtureDir('prefs-'),model=path.join(home,'preferences.json'),ui=path.join(home,'desktop.json')
  fs.writeFileSync(model,'fixture-only')
  const p=new DesktopPrefs(home)
  assert.deepEqual(p.uiPrefs,{animationsEnabled:true,soundEnabled:false,reduceMotion:false})
  const bounds={x:20,y:11,width:1100,height:720}
  p.save({animationsEnabled:false},bounds)
  p.save({soundEnabled:true,reduceMotion:true})
  const next=new DesktopPrefs(home)
  assert.deepEqual(next.windowBounds,bounds)
  assert.deepEqual(next.uiPrefs,{animationsEnabled:false,soundEnabled:true,reduceMotion:true})
  for(const bad of [{soundEnabled:1},{encrypted:'x'},{constructor:true},null,[]]) assert.throws(()=>next.save(bad))
  assert.equal(fs.readFileSync(model,'utf8'),'fixture-only')
  fs.writeFileSync(ui,'broken')
  assert.throws(()=>new DesktopPrefs(home).save({}))
  assert.equal(fs.readFileSync(ui,'utf8'),'broken')
})

test('key remains bound to original URL across local switches; optional signals abort independently',()=>{
  const cfg={encrypted:'fixture',provider:'openai',baseUrl:'https://one.invalid/v1'}
  const local={...keyBinding(cfg,'ollama','http://localhost',false),provider:'ollama',baseUrl:'http://localhost'}
  assert.equal(keyBinding(local,'openai',cfg.baseUrl,false).encrypted,cfg.encrypted)
  const moved=keyBinding(local,'openai','https://other.invalid',false)
  assert.ok(moved.changed && !moved.encrypted)
  assert.equal(keyBinding(cfg,'mcp',cfg.baseUrl,true).encrypted,'')
  const a=new AbortController(),b=new AbortController()
  const combined=requestSignal(a.signal,b.signal)
  b.abort();assert.ok(combined.aborted && !requestSignal(a.signal,null).aborted)
  a.abort();assert.ok(requestSignal(a.signal).aborted)
})

test('diagnostics exposes actual ephemeral port and whitelisted fields without creating empty game folders',async t=>{
  const home=fixtureDir('diagnostics-'),book=new PlaybookStore(home),weights=new WeightStore(home)
  const d=new Desk(()=>({}))
  t.after(()=>d.stop())
  const url=await d.listen(0)
  await assert.rejects(d.listen(0))
  const ws=d.listenerStatus()
  assert.ok(ws.listening && ws.port>0 && url.endsWith(':'+ws.port))
  const other=new Desk(()=>({}))
  t.after(()=>other.stop())
  await assert.rejects(other.listen(ws.port),{code:'EADDRINUSE'})
  await other.listen(0)
  weights.listSummaries('sts2');book.getBook('sts2')
  assert.deepEqual(fs.readdirSync(path.join(home,'games')),[])
  const diag=diagnostics({ws,mcp:{running:true,enabled:true,port:14044,token:'private',clients:['private']},
    encrypted:'private',encryptionAvailable:true,isolatedMode:true,steamAvailable:true,version:'0.7.0',builtin:false,serial:7,high:8,
    games:[{id:'sts2',name:'test',exePath:'private',modReady:false,detected:true,modNote:'missing'}],
    libraries:[{gameId:'sts2',playbookError:true,weightsError:false}],bounds:{width:800,height:610},scaleFactor:1.5})
  assert.ok(!JSON.stringify(diag).includes('private'))
  assert.deepEqual(diag.runtime,{version:'0.7.0',source:'update',serial:7,highestSerial:8})
  assert.ok(diag.storage.hasKey && diag.libraries[0].playbookError && diag.window.scaleFactor===1.5)
  d.stop();assert.deepEqual(d.listenerStatus(),{listening:false,port:0})
})

test('WS immediate shutdown settles listen; a silent peer cannot monopolize the next startup',{timeout:5000},async t=>{
  const desk=new Desk(()=>({}),20000,undefined,0,300)
  t.after(()=>desk.stop())
  const pending=desk.listen(0)
  desk.stop()
  await assert.rejects(pending,/已停止监听/)
  const url=await desk.listen(0)
  const silent=new WebSocket(url)
  silent.onopen=()=>silent.send(JSON.stringify({command:'startup',game:'   '}))
  await new Promise(resolve=>{silent.onclose=resolve})
  assert.ok(!desk.socket)
  const startup=new Promise(resolve=>desk.once('game-ready',resolve))
  const active=new WebSocket(url)
  active.onopen=()=>active.send(JSON.stringify({command:'startup',game:'Slay the Spire 2'}))
  assert.equal((await startup).gameId,'sts2')
  await delay(350)
  assert.ok(desk.socket && desk.paused)
  active.close()
})

const game={id:'sts2',name:'杀戮尖塔 2',builtin:true,protocol:'neuro-sdk',launchViaSteam:true,processHints:['SlayTheSpire2']}
test('startup and transient reconnect never pop out the window, sustained disconnect releases it once',async()=>{
  let busy=true,current='',released=0
  const grace=new DisconnectGrace(()=>busy,()=>current,()=>released++)
  grace.schedule('sts2',5);busy=false;await delay(15)
  grace.schedule('sts2',5);current='sts2';await delay(15)
  current='';grace.schedule('sts2',5);busy=true;await delay(15)
  busy=false;grace.schedule('sts2',5);grace.clear();await delay(15)
  assert.equal(released,0)
  grace.schedule('sts2',5);grace.schedule('sts2',5);await delay(15)
  assert.equal(released,1)
})
function monitor(t,overrides={},timeout=1500,rebuildGrace=250) {
  const phases=[],cleanup=[],done=Promise.withResolvers()
  const m=new LaunchMonitor({find:async()=>true,stillOpen:async()=>true,embed:async()=>true,undock:async()=>{},running:async()=>true,connected:()=>false,
    cleanup:undo=>cleanup.push(undo),changed:()=>{phases.push(m.progress.phase);if(['ready','error'].includes(m.progress.phase))done.resolve(m.progress)},...overrides},timeout,4,rebuildGrace)
  t.after(()=>m.cancel())
  const start=(record=game,embed=true,newlyLaunched=false)=>{const id=m.begin(record.id,record);m.spawning(id);m.watch(id,record,embed,newlyLaunched);return id}
  return {m,phases,cleanup,start,done:done.promise}
}

test('launch readiness needs both matching handshake and confirmed window, independent of arrival order',async t=>{
  let connected=false,probes=0
  const {start,done,phases,cleanup}=monitor(t,{find:async()=>++probes>1,connected:()=>connected,running:async()=>{if(probes>1)connected=true;return true}})
  start()
  const ready=await done
  assert.deepEqual(phases,['preparing','spawning','waiting_window','embedding','connecting','ready'])
  assert.ok(!ready.active && ready.stepIndex===4 && ready.startedAt<=ready.updatedAt)
  assert.deepEqual(cleanup,[])
  const early=monitor(t,{connected:()=>true})
  early.start(game,false);await early.done
  assert.deepEqual(early.phases,['preparing','spawning','waiting_window','connecting','ready'])
})

test('cancel during native embed retires stale reply without changing a replacement launch',async t=>{
  const embed=Promise.withResolvers(),entered=Promise.withResolvers()
  const {m,start,done,cleanup}=monitor(t,{embed:()=>{entered.resolve();return embed.promise},connected:()=>true})
  const id=start();await entered.promise
  assert.ok(m.cancel() && !m.current(id))
  assert.equal(m.progress.phase,'idle')
  start({...game,id:'custom-猫',name:'猫'},false)
  await done;embed.resolve(false);await delay(10)
  assert.equal(m.progress.phase,'ready');assert.equal(m.progress.gameId,'custom-猫')
  assert.deepEqual(cleanup,[true])
})

test('cold launch re-embeds the replacement after the temporary window disappears during or after embed',async t=>{
  for(const firstWorked of [false,true]) {
    let finds=0,rollbacks=0,connected=firstWorked,checks=0
    const embeds=[],acceptedAt=[]
    const {start,done,cleanup,phases}=monitor(t,{
      find:async()=>{finds++;return finds===1 || finds>=4},
      embed:async(_,reveal)=>{embeds.push([finds,reveal]);return firstWorked || finds>=4},
      undock:async()=>{rollbacks++},
      stillOpen:async(_,owned)=>{connected=true;checks++;return owned && (checks===1 || finds>=4)},
      connected:()=>{if(connected)acceptedAt.push(finds);return connected}
    })
    start({...game,id:'balatro',protocol:'balatro-rpc'},true,true)
    const result=await done
    assert.equal(result.phase,'ready',JSON.stringify({firstWorked,phases,embeds}))
    assert.equal(result.hint,undefined);assert.equal(rollbacks,1)
    assert.deepEqual(embeds,[[1,true],[4,!firstWorked]])
    assert.deepEqual(acceptedAt,[4]);assert.deepEqual(cleanup,[])
    assert.equal(phases.filter(p=>p==='waiting_window').length,2)
  }
})

test('cold rollback overlapping a fast replacement retries once before accepting an independent window',async t=>{
  for(const canEmbed of [true,false]) {
    let embeds=0,restores=0
    const {start,done,cleanup}=monitor(t,{embed:async()=>++embeds>1 && canEmbed,
      undock:async()=>{restores++},connected:()=>true})
    start({...game,id:'balatro',protocol:'balatro-rpc'},true,true)
    const result=await done
    assert.equal(result.phase,'ready');assert.equal(embeds,2);assert.equal(restores,canEmbed?1:2)
    if(canEmbed)assert.equal(result.hint,undefined)
    else assert.match(result.hint,/独立窗口/)
    assert.deepEqual(cleanup,[])
  }
})

test('late handshake cannot turn a vanished game window into a successful launch',async t=>{
  for (const embed of [false,true]) {
    let checks=0,finds=0,releases=0
    const {start,done,cleanup,phases}=monitor(t,{find:async()=>++finds===1,connected:()=>checks>1,
      running:async()=>embed?true:undefined,undock:async()=>{releases++},
      stillOpen:async()=>++checks===1},1500,120)
    start(game,embed)
    const result=await done
    assert.match(result.error,/窗口已关闭/);assert.ok(result.canRetry && !phases.includes('ready'))
    assert.ok(finds>1);assert.equal(result.stepIndex,2);assert.equal(releases,Number(embed))
    assert.deepEqual(cleanup,[false])
  }
})

test('a stalled replacement lookup cannot outlive the grace deadline or accept a stale handshake',async t=>{
  const lookup=Promise.withResolvers()
  let finds=0,embeds=0
  const {start,done,m,cleanup}=monitor(t,{find:async()=>++finds===1 || lookup.promise,stillOpen:async()=>false,
    embed:async()=>{embeds++;return true},connected:()=>true},1500,120)
  start();const result=await done
  assert.match(result.error,/窗口已关闭/);assert.equal(finds,2)
  lookup.resolve(true);await delay(10)
  assert.equal(m.progress.phase,'error');assert.equal(embeds,1);assert.deepEqual(cleanup,[false])
})

test('confirmed exit fails at the handshake immediately; flickering windows have a finite retry budget',async t=>{
  for(const exited of [true,false]) {
    let finds=0,releases=0
    const {start,done,cleanup,phases}=monitor(t,{find:async()=>{finds++;return true},running:async()=>!exited,
      stillOpen:async()=>false,undock:async()=>{releases++},connected:()=>true})
    start();const result=await done
    assert.match(result.error,/窗口已关闭/);assert.equal(result.stepIndex,3);assert.ok(result.canRetry)
    assert.equal(finds,exited?1:3);assert.equal(releases,finds-1)
    assert.deepEqual(cleanup,[true]);assert.ok(!phases.includes('ready'))
  }
})

test('a cancelled window recovery cannot undock or fail a replacement launch',async t=>{
  const pending=Promise.withResolvers(),entered=Promise.withResolvers()
  let releases=0
  const {m,start,done,cleanup}=monitor(t,{stillOpen:async g=>g.id==='next',connected:()=>true,
    running:()=>{entered.resolve();return pending.promise},undock:async()=>{releases++}})
  start();await entered.promise
  m.cancel();start({...game,id:'next'});await done
  pending.resolve(true);await delay(10)
  assert.equal(m.progress.gameId,'next');assert.equal(m.progress.phase,'ready')
  assert.deepEqual(cleanup,[true]);assert.equal(releases,0)
})

test('auto-embed refusal or exception restores only the window and keeps the bridge alive through handshake',async t=>{
  for (const early of [true,false]) {
    const events=[]
    let connected=early
    const {start,done,cleanup,phases,m}=monitor(t,{
      embed:async()=>{events.push('embed');if(early)throw Error('exclusive fullscreen');return false},
      undock:async()=>{await delay(2);events.push('restored')},
      stillOpen:async(_,owned)=>{events.push(owned?'embedded':'independent');return true},
      connected:()=>{events.push('handshake');return connected},running:async()=>{connected=true;return true}
    })
    start({...game,id:'balatro',protocol:'balatro-rpc'})
    const result=await done
    assert.deepEqual(phases,['preparing','spawning','waiting_window','embedding','connecting','ready'])
    const checks=['independent','handshake']
    assert.deepEqual(events,['embed','restored',...checks,...(early?[]:checks)])
    assert.match(result.hint,/独立窗口/);assert.equal(m.progress.stepIndex,4)
    assert.deepEqual(cleanup,[])
  }
})

test('fallback rechecks the window before accepting an early handshake; late rollback cannot replace a new launch',async t=>{
  const lost=monitor(t,{embed:async()=>false,connected:()=>true,stillOpen:async()=>false})
  lost.start();assert.match((await lost.done).error,/窗口已关闭/)
  assert.equal(lost.m.progress.stepIndex,3);assert.deepEqual(lost.cleanup,[false])
  const wait=Promise.withResolvers(),entered=Promise.withResolvers()
  const {m,start,done,cleanup}=monitor(t,{embed:async()=>false,connected:()=>true,undock:()=>{entered.resolve();return wait.promise}})
  start();await entered.promise
  m.cancel();start({...game,id:'replacement'},false);await done
  wait.resolve();await delay(5)
  assert.deepEqual(cleanup,[false]);assert.equal(m.progress.gameId,'replacement');assert.equal(m.progress.hint,undefined)
})

test('retryable errors preserve preparation, spawn, window, embed and handshake steps',async t=>{
  for(const step of [0,1]) {
    const {m,done}=monitor(t),id=m.begin(game.id,game)
    if(step)m.spawning(id)
    m.fail('failed');assert.equal((await done).stepIndex,step);assert.ok(m.progress.canRetry)
  }
  const steam=monitor(t,{find:()=>new Promise(()=>{})},35)
  steam.start();assert.match((await steam.done).hint,/Steam/)
  const bridge=monitor(t,{embed:async()=>false},45)
  bridge.start({...game,id:'balatro',protocol:'balatro-rpc'})
  assert.match((await bridge.done).hint,/12346/)
  assert.deepEqual(bridge.cleanup,[false])
  const lost=monitor(t,{running:async()=>false})
  lost.start();assert.match((await lost.done).error,/进程已退出/)
  const failed=monitor(t,{embed:()=>new Promise(()=>{})},45)
  failed.start();assert.match((await failed.done).error,/嵌入/)
  assert.deepEqual(failed.cleanup,[true])
  for(const {m,cleanup} of [steam,bridge,lost,failed]){
    assert.equal(m.progress.stepIndex,m===steam.m?2:3)
    assert.ok(!m.progress.active && m.progress.canRetry && m.progress.phase==='error')
    assert.equal(cleanup.length,1)
  }
})

test('custom library IDs survive reload and corrupted registry cannot be overwritten',()=>{
  const root=fixtureDir('registry-'),exe=path.join(root,'猫 咪.exe')
  fs.writeFileSync(exe,'fixture')
  const lib=new GameLibrary(root)
  const rec=lib.addCustomGame({name:'小丑牌 同人',exePath:exe})
  assert.equal(identifyGameId(rec.id),rec.id)
  assert.ok(matchesGame(rec,'猫-咪','猫咪') && !matchesGame(rec,'sts2','Slay the Spire 2'))
  assert.throws(()=>lib.bindPath(rec.id,root))
  assert.equal(new GameLibrary(root).get(rec.id).exePath,exe)
  const file=path.join(root,'games-registry.json')
  fs.writeFileSync(file,'{broken')
  const bad=new GameLibrary(root)
  assert.throws(()=>bad.removeCustomGame(rec.id))
  assert.equal(fs.readFileSync(file,'utf8'),'{broken')
})

test('transport errors immediately pause, and a later send callback cannot invalidate a new session',t=>{
  for(const sync of [false,true]) {
    let callback
    const desk=new Desk(()=>({}))
    desk.socket={readyState:1,terminate(){},send(raw,cb){callback=cb;if(sync)throw Error('lost')}}
    t.after(()=>desk.disconnect())
    desk.mode='semi';desk.actions.set('next_round',{name:'next_round'})
    desk.proposal={proposalId:'p',actionName:'next_round',mode:'semi',sessionId:desk.sessionId,stateVersion:desk.stateVersion}
    if(sync)assert.throws(()=>desk.confirm('p'))
    else {desk.confirm('p');callback(Error('lost'))}
    assert.ok(desk.paused && !desk.pending && desk.lastResult.uncertain)
    desk.disconnect();callback(Error('late'));assert.equal(desk.lastResult,null)
  }
})

test('Balatro resends changed voucher-only state and offers only affordable slots',async()=>{
  const bridge=new ManagedBalatroBridge('ws://127.0.0.1'),events=[]
  const state={state:'SHOP',money:4,shop:{cards:[{cost:{buy:7}},{cost:{buy:3}}]},vouchers:{cards:[]}}
  bridge.send=m=>events.push(m);bridge.stopped=false;bridge.rpc=async()=>state
  await bridge.syncState(false,bridge.pollVersion)
  state.vouchers.cards.push({key:'v',cost:{buy:2}})
  await bridge.syncState(false,bridge.pollVersion);await bridge.syncState(false,bridge.pollVersion)
  const sets=events.filter(m=>m.command==='actions/register')
  assert.equal(sets.length,2)
  const actions=sets[1].data.actions
  assert.ok(actions.some(a=>a.name==='buy_voucher'))
  assert.deepEqual(actions.find(a=>a.name==='buy_shop_card').schema.properties.card.enum,[1])
  bridge.stop()
})

test('MCP startup cancellation and write failure leave no listener, failed rotation preserves previous token',async t=>{
  const home=fixtureDir('mcp-'),desk=new Desk(()=>({}))
  const m=new LocalMcpServer(home,'fixture',desk,new PlaybookStore(home),{},()=>{})
  t.after(()=>m.stop().catch(()=>{}))
  const startup=m.start(0),stop=m.stop()
  await assert.rejects(startup,/取消/);await stop
  assert.ok(!m.status().running)
  const token=m.getToken()
  m.persistConnectionFile=()=>{throw Error('disk full')}
  assert.throws(()=>m.rotateToken());assert.ok(token===m.getToken())
  await assert.rejects(m.start(0),/disk full/)
  assert.ok(!m.status().enabled && !m.status().running)
})

test('MCP split UTF-8 request retains exact client name and running server refuses port mutation',async t=>{
  const home=fixtureDir('mcp-'),desk=new Desk(()=>({}))
  const m=new LocalMcpServer(home,'fixture',desk,new PlaybookStore(home),{},()=>{})
  const st=await m.start(0)
  t.after(()=>m.stop())
  await assert.rejects(m.start(st.port===18765?18766:18765))
  assert.equal(m.status().port,st.port)
  const body=Buffer.from(JSON.stringify({method:'initialize',id:1,params:{clientInfo:{name:'星光助手'}}}))
  const cut=body.indexOf('星')+1
  const response=await new Promise((resolve,reject)=>{
    const req=require('node:http').request(st.url,{method:'POST',headers:{Authorization:'Bearer '+m.getToken()}},res=>{
      let output='';res.setEncoding('utf8');res.on('data',s=>output+=s);res.on('end',()=>resolve(JSON.parse(output)))
    })
    req.on('error',reject);req.write(body.subarray(0,cut));setTimeout(()=>req.end(body.subarray(cut)),15)
  })
  assert.equal(response.result.serverInfo.version,require('../package.json').version)
  assert.equal(m.status().clients[0].name,'星光助手')
})

test('stdio handles malformed lines, releases prior session on reinit and drains final request before EOF',{timeout:10000},async t=>{
  const home=fixtureDir('stdio-'),desk=new Desk(()=>({}))
  const m=new LocalMcpServer(home,'fixture',desk,new PlaybookStore(home),{},()=>{})
  const st=await m.start(0)
  t.after(()=>m.stop())
  const child=require('node:child_process').spawn(process.execPath,['tools/mcp-stdio-bridge.cjs','--config',st.configPath],{
    env:{...process.env,INDIE_HUB_MCP_URL:'',INDIE_HUB_MCP_TOKEN:''},windowsHide:true})
  t.after(()=>{if(child.exitCode===null)child.kill()})
  let text=''
  child.stdout.setEncoding('utf8').on('data',s=>text+=s)
  const closed=new Promise((resolve,reject)=>{child.once('close',resolve);child.once('error',reject)})
  child.stdin.end('null\n{\n'+[{id:1,method:'initialize'},{id:2,method:'initialize'},
    {method:'notifications/initialized'},{id:3,method:'tools/list'}].map(q=>JSON.stringify({jsonrpc:'2.0',...q})).join('\n')+'\n')
  assert.equal(await closed,0)
  const lines=text.trim().split('\n').map(s=>JSON.parse(s))
  assert.deepEqual(lines.map(l=>l.error?.code??l.id),[-32600,-32700,1,2,3])
  assert.ok(lines[4].result.tools.length>0)
  assert.equal(m.status().clients.length,0)
})

test('failed writes remove staging files; bad profiles cannot poison an existing index',async()=>{
  const root=fixtureDir('weights-'),store=new WeightStore(root)
  const profile=store.createCustomProfile('sts2',{name:'正常',entries:[{id:'A',score:0}]})
  const index=store.indexPath('sts2'),before=fs.readFileSync(index)
  for(const patch of [{policy:{skipThreshold:'invalid'}},{upsertEntry:{id:'x',score:NaN}}])assert.throws(()=>store.updateProfile('sts2',profile.id,patch))
  const source=path.join(root,'bad.json')
  fs.writeFileSync(source,JSON.stringify({schema:'indie-hub-weights-v1',entries:[{id:'x',score:10}],policy:{deckSoftCap:'invalid'}}))
  await assert.rejects(store.importLocalFile('sts2',source))
  assert.ok(before.equals(fs.readFileSync(index)))
  assert.equal(fs.readdirSync(path.dirname(index)).length,2)
  assert.throws(()=>atomic(path.join(root,'games'),'x'))
  assert.ok(!fs.readdirSync(root).some(f=>f.endsWith('.part')))
})

test('failed signed stage cleans up; corrupt slot preserves high water mark; unreadable index stays intact',()=>{
  const root=fixtureDir('release-'),builtin=path.resolve('runtime')
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
  const boot=()=>new Updates(root,builtin,publicKey.export({type:'spki',format:'pem'}))
  const u=boot(),bad=pack(builtin,7,privateKey,(name,data)=>name==='runtime-manifest.json'?Buffer.from('{}'):data)
  assert.throws(()=>u.stage(bad));assert.deepEqual(fs.readdirSync(root),[])
  const raw=pack(builtin,8,privateKey)
  u.stage(raw);u.healthy();assert.equal(boot().activeSerial,8)
  fs.appendFileSync(path.join(u.dir,'ui','app.js'),'changed')
  const fallback=boot()
  assert.equal(fallback.dir,builtin);assert.equal(fallback.activeSerial,0);assert.equal(fallback.slot.high,8)
  assert.throws(()=>fallback.stage(raw))
  fs.writeFileSync(u.index,'{bad')
  const damaged=boot();assert.ok(!damaged.inspect(raw).available);assert.throws(()=>damaged.stage(raw))
  assert.equal(fs.readFileSync(u.index,'utf8'),'{bad')
})

test('failed native release waits for helper exit recovery before looking for the independent window',async t=>{
  const d=new WindowDock(()=>undefined,()=>{}),proc=new (require('node:events').EventEmitter)(),events=[]
  Object.assign(d,{embedded:true,targetHwnd:'2',layout:'stage',proc})
  d.rpc=async req=>{events.push(req.cmd);return {ok:false}}
  proc.stdin={end(){events.push('end');setTimeout(()=>{events.push('restored');d.proc=undefined;proc.emit('close')},10)}}
  const {start,done,cleanup}=monitor(t,{embed:async()=>false,undock:()=>d.undockToHub(),connected:()=>true,
    stillOpen:async()=>{events.push('find');return true}})
  start();assert.equal((await done).phase,'ready')
  assert.deepEqual(events,['release','end','restored','find']);assert.deepEqual(cleanup,[])
  assert.equal(d.status().layout,'hub');await d.dispose()
})

test('only the first automatic embed of a newly launched game may reveal a visible hub',async t=>{
  for(const [fresh,minimized] of [[true,false],[false,false],[true,true]]) {
    const win={isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>minimized,getNativeWindowHandle:()=>Buffer.from([1,0,0,0])}
    const d=new WindowDock(()=>win,()=>{}),requests=[]
    t.after(()=>d.dispose())
    d.computeCurrentStagePhys=()=>({x:0,y:0,width:600,height:400})
    d.findGameWindow=async()=>({hwnd:'2',title:'fixture'})
    d.rpc=async req=>{if(req.cmd==='embed')requests.push(req.reveal);return {ok:true}}
    let connected=false
    const {start,done}=monitor(t,{embed:async(_,reveal)=>(await d.embedInStage(['fixture'],reveal)).embedded,
      connected:()=>connected,running:async()=>{connected=true;return true}})
    start(game,true,fresh);assert.equal((await done).phase,'ready')
    await d.syncStageNow(true);await d.syncStageNow(true)
    assert.deepEqual(requests,[fresh&&!minimized,false,false]);await d.dispose()
  }
})

test('Win32 helper embeds captioned and borderless windows once, unmasks and restores both on release or exit',()=>{
  if(process.platform!=='win32')return
  // Exercise the actual helper against only our own off-screen HWNDs. Count style writes, not moves.
  const fixture=`
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(int ex, string cls, string title, int style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
  [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr hwnd,IntPtr region);
  static int writes;
  static int WriteStyle(IntPtr g,int index,int value) { writes++; return SetWindowLong(g,index,value); }
  static IntPtr Make(int style,int ex) {
    IntPtr g=CreateWindowEx(ex,"STATIC","HubDockFixture",style & ~0x10000000,-16000,-16000,800,600,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
    if(g==IntPtr.Zero || !SetWindowPos(g,IntPtr.Zero,-16000,-16000,800,600,0x0054)) throw new Exception("create");
    return g;
  }
  static string Snapshot(IntPtr g) {
    RECT r; GetWindowRect(g,out r);
    return String.Format("{0:X8}/{1:X8}/{2}/{3},{4},{5},{6}",GetWindowLong(g,-16),GetWindowLong(g,-20),GetLongPtr(g,-8),r.Left,r.Top,r.Right,r.Bottom);
  }
  public static void Probe(int style,int ex,bool exit) {
    IntPtr owner=Make(0x16CF0000,0x10),g=Make(style,ex),region=CreateRectRgn(0,0,0,0);
    long id=g.ToInt64();
    try {
      uint pid; GetWindowThreadProcessId(g,out pid); _selected[id]=pid;
      string before=Snapshot(g);
      if(GetWindowLong(g,-16)!=style || GetWindowLong(g,-20)!=ex) throw new Exception("fixture "+before);
      writes=0;
      foreach(bool visible in new bool[]{!exit,true,false,true}) {
        string result=Embed(id,owner.ToInt64(),-15900,-15900,640,400,visible);
        if(!result.Contains("\\\"ok\\\":true") || GetLongPtr(g,-8)!=owner || GetWindowLong(g,-16)!=unchecked((int)0x96000000) || GetWindowLong(g,-20)!=((ex & ~0x40301)|0x80))
          throw new Exception(before+" => "+Snapshot(g)+" "+result);
        if(writes!=2 || (GetWindowRgn(g,region)==1)==visible) throw new Exception("repeat writes or wrong mask: "+writes);
      }
      if(exit) { Embed(id,owner.ToInt64(),-15900,-15900,640,400,false); RestoreAll(); }
      else Release(id);
      if(_saved.ContainsKey(id) || Snapshot(g)!=before || GetWindowRgn(g,region)==1) throw new Exception("restore "+before+" => "+Snapshot(g));
    } finally { DeleteObject(region); DestroyWindow(g); DestroyWindow(owner); _selected.Remove(id); }
  }`
  const script=HELPER_PS.split('[Console]::OutputEncoding')[0]
    .replaceAll('SetWindowLong(g,','WriteStyle(g,')
    .replace('public class HubWin32 {','public class HubWin32 {'+fixture)+`
foreach($exit in @($false,$true)) {
  [HubWin32]::Probe(0x16CF0000,0x110,$exit)
  [HubWin32]::Probe(0x96000000,0x240010,$exit)
}
Write-Output 'restored'`
  const root=fixtureDir('native-'),file=path.join(root,'probe.ps1')
  fs.writeFileSync(file,'\uFEFF'+script)
  const r=require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],
    {windowsHide:true,encoding:'utf8',timeout:20000,env:{...process.env,TMP:root,TEMP:root}})
  assert.equal(r.status,0,String(r.error||r.stderr));assert.match(r.stdout,/restored/)
})

test('preview cancellation cannot resurrect stale window, concurrent dispose shares one release',async()=>{
  const d=new WindowDock(()=>undefined,()=>{}),pending=Promise.withResolvers()
  d.findGameWindow=()=>pending.promise
  const preview=d.enablePreviewMode(['fake'])
  await delay(1);await d.undockToHub();pending.resolve({hwnd:'1',title:'old'});await preview
  assert.equal(d.status().layout,'hub');assert.equal(d.status().previewSourceId,'')
  let releases=0
  Object.assign(d,{embedded:true,targetHwnd:'1',layout:'stage'})
  d.rpc=async()=>{releases++;return {ok:true}}
  const quit=d.dispose();assert.equal(d.dispose(),quit);await quit;assert.equal(releases,1)
})
