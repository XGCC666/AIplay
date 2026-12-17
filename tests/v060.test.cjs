'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const {setTimeout: delay} = require('node:timers/promises')
const {fixtureDir} = require('./fixture.cjs')
const {Desk} = require('../lib/game')
const {PlaybookStore} = require('../lib/playbooks')
const {WeightStore} = require('../lib/weights')
const {LocalMcpServer} = require('../lib/mcp-server')
const {ManagedBalatroBridge} = require('../lib/balatro-bridge')
const {computeClampedStageRect, WindowDock} = require('../lib/dock')
const {checkSignedUpdate} = require('../lib/selfcheck')

test('manual notes and final outcomes coexist, redo retains shared, pinned and edited entries',()=>{
  const book=new PlaybookStore(fixtureDir('pb-'))
  const save=(id,lessons,outcome='manual')=>book.recordRunReflection('sts2',
    {runId:id,gameName:'sts2',summary:'test',outcome},lessons.map(lesson=>({lesson,title:lesson})),
    outcome==='manual'?'manual':'auto')
  save('one',['shared'])
  const {added}=save('two',['shared','pinned','edited'])
  book.updateEntry('sts2',added[1].id,{pinned:true})
  book.updateEntry('sts2',added[2].id,{lesson:'user edited'})
  save('two',['revision'])
  assert.equal(save('two',['final'],'loss').duplicated,false)
  assert.equal(save('two',['bad'],'loss').duplicated,true)
  const data=book.getBook('sts2')
  assert.deepEqual(data.entries.map(e=>e.lesson).sort(),['final','pinned','revision','shared','user edited'])
  assert.equal(data.entries[0].pinned,true)
  assert.equal(data.runs.length,3)
  assert.deepEqual(data.runs.find(r=>r.runId==='one').entryIds,[added[0].id])
})

test('unreadable playbook and weight indexes stay byte-for-byte intact',async()=>{
  const dir=fixtureDir('pb-'),book=new PlaybookStore(dir),weights=new WeightStore(dir)
  assert.equal(book.getBook('sts2').readError,undefined)
  weights.listSummaries('sts2')
  const a=book.filePath('sts2'),b=weights.indexPath('sts2')
  fs.writeFileSync(a,'{broken')
  fs.writeFileSync(b,'{}')
  assert.ok(book.getBook('sts2').readError)
  assert.throws(()=>book.addEntry('sts2',{title:'a',lesson:'b'}))
  weights.listSummaries('sts2')
  assert.ok(weights.readError('sts2'))
  assert.throws(()=>weights.deleteProfile('sts2','a'))
  assert.equal(fs.readFileSync(a,'utf8'),'{broken')
  assert.equal(fs.readFileSync(b,'utf8'),'{}')
})

test('weight download rejects local redirects and oversize streams, preserves names and deduplicates',async()=>{
  const home=fixtureDir('weights-'),store=new WeightStore(home)
  const load=(mock,name='ironclad.pt')=>store.importFromGitHubUrl('sts2','https://raw.githubusercontent.com/a/b/main/'+name,'',mock)
  let calls=0
  await assert.rejects(load(async(url,opts)=>{
    calls++
    assert.equal(opts.redirect,'manual')
    return Response.redirect('https://127.0.0.1/a.pt')
  }),/GitHub/)
  assert.equal(calls,1)
  await assert.rejects(load(async()=>new Response(new Uint8Array(8388609)),'huge.json'),/体积/)
  const sample=async()=>new Response(Buffer.from([80,75,3,4,0,0,0,0]))
  const a=await load(sample),b=await load(sample)
  assert.equal(a.id,b.id)
  assert.equal(b.fileName,'ironclad.pt')
  assert.equal(b.digestVerified,false)
  assert.ok(!fs.existsSync(a.storedPath))
  assert.ok(!fs.readdirSync(path.dirname(b.storedPath)).some(s=>s.startsWith('dl-')))
  store.writeProfiles=()=>{throw Error('disk full')}
  await assert.rejects(load(sample),/disk full/)
  assert.throws(()=>store.deleteProfile('sts2',b.id),/disk full/)
  assert.ok(fs.existsSync(b.storedPath))
  fs.appendFileSync(b.storedPath,'changed')
  const out=path.join(home,'isolated')
  fs.mkdirSync(out)
  fs.writeFileSync(path.join(out,b.fileName),'keep')
  assert.throws(()=>store.deployNeuralToSpireAdvisor('sts2',b.id,out),/摘要/)
  assert.equal(fs.readFileSync(path.join(out,b.fileName),'utf8'),'keep')
})

const hand=rows=>'## You are in combat\n### It is currently round 2\n## Cards in hand\n'+
  rows.map(([i,name])=>'- `'+i+'`: '+name+' (test)').join('\n')
const steps=[[2,'Bash'],[7,'Strike']].map(([i,name])=>({
  actionName:'play_card',data:{card_index:i},expectedSlotIndex:i,expectedCardName:name
}))
function table(t,game='Slay The Spire 2',timeout=3000){
  const d=new Desk(()=>({recordGameEvent(){}}),timeout),sent=[]
  d.setExternalBrainMode(true)
  d.socket={readyState:1,send:s=>sent.push(JSON.parse(s).data),terminate(){}}
  t.after(()=>d.disconnect())
  const msg=(command,data={})=>d.receive({game,command,data})
  const force=state=>msg('actions/force',{state,query:'choose',action_names:['play_card','end_turn']})
  const scope=()=>({sessionId:d.sessionId,runId:d.runId,stateVersion:d.stateVersion})
  const submit=(args={steps},sid='a')=>d.submitExternalProposal({...scope(),...args},{sid,valid:()=>true})
  msg('startup')
  if(game!=='Balatro'){
    msg('actions/register',{actions:[
      {name:'play_card',description:'play',schema:{type:'object',properties:{card_index:{type:'integer'}},required:['card_index']}},
      {name:'end_turn',description:'end'}
    ]})
    force(hand([[2,'Bash'],[7,'Strike']]))
  }
  d.setMode('auto')
  d.resume()
  return {d,msg,sent,force,scope,submit}
}

for(const early of [true,false])test('sparse hand remaps only after new state and receipt, state first='+early,async t=>{
  const {d,msg,sent,force,submit}=table(t)
  assert.equal(submit().dispatched,true)
  const ack=()=>msg('action/result',{id:sent[0].id,success:true})
  const next=()=>force(hand([[5,'Strike']]))
  force(hand([[2,'Bash'],[7,'Strike']]))
  if(early)next()
  else ack()
  msg('context',{message:'log only'})
  await delay(75)
  assert.equal(sent.length,1)
  if(early)ack()
  else next()
  await delay(95)
  assert.equal(sent.length,2,JSON.stringify([d.error,d.mutationNotice]))
  assert.equal(JSON.parse(sent[1].data).card_index,5)
  ack()
  assert.equal(d.pending.id,sent[1].id)
})

test('stale identities, wrong card, second controller and built-in mode cannot send',t=>{
  const {d,submit,sent}=table(t)
  for(const stale of [{runId:'old'},{sessionId:'other'},{stateVersion:-1}]){
    assert.equal(submit({...stale,steps}).accepted,false)
  }
  assert.equal(submit({steps:[{...steps[0],expectedCardName:'Strike'}]}).accepted,false)
  assert.equal(submit({actionName:'play_card',data:{card_index:3}}).accepted,false)
  d.setMode('semi')
  const proposal=submit()
  assert.equal(proposal.accepted,true)
  assert.equal(submit({steps},'b').accepted,false)
  d.setExternalBrainMode(false)
  assert.throws(()=>d.confirm(proposal.proposalId,'all'))
  assert.equal(submit().accepted,false)
  assert.equal(sent.length,0)
})

test('MCP initialization, controller expiry, rotation and stop revoke before further calls',async t=>{
  const {d,scope}=table(t)
  const dir=fixtureDir('mcp-')
  const m=new LocalMcpServer(dir,'test',d,new PlaybookStore(dir),{list:()=>[]},()=>{})
  await m.start(0)
  t.after(()=>m.stop())
  const rpc=(method,sid='',params={})=>m.handleRpc({jsonrpc:'2.0',id:1,method,params},sid)
  const init=async()=>{
    const sid=(await rpc('initialize')).sessionId
    assert.ok((await rpc('tools/list',sid)).response.error)
    await rpc('notifications/initialized',sid)
    assert.ok((await rpc('tools/list',sid)).response.result)
    d.resume()
    d.setMode('semi')
    const p=await m.executeTool('submit_turn_plan',{...scope(),steps},sid)
    assert.equal(p.accepted,true)
    assert.equal(m.status().activeControllerSessionId,sid)
    return sid
  }
  assert.ok((await rpc('tools/list','bad')).response.error)
  const first=await init()
  m.sessions.get(first).lastSeen=0
  assert.ok((await rpc('tools/list',first)).response.error)
  assert.ok(d.paused && !d.proposal)
  await init()
  m.rotateToken()
  assert.ok(d.paused && !d.controllerId)
  await init()
  const closing=m.stop()
  assert.ok(d.paused && !d.controllerId)
  await closing
})

test('timeout or ambiguous receipt pauses without automatic replay, even after a late receipt',async t=>{
  for(const timeout of [false,true]){
    const {d,msg,sent,submit}=table(t,undefined,45)
    submit()
    if(!timeout)msg('action/result',{id:sent[0].id,success:false,uncertain:true})
    await delay(85)
    assert.equal(d.lastResult.status,'uncertain')
    assert.ok(d.paused && !d.pending && !d.activeQueue)
    msg('action/result',{id:sent[0].id,success:true})
    assert.equal(d.accepted,0)
    d.resume()
    assert.throws(()=>d.suggest())
    assert.equal(submit().accepted,false)
    assert.equal(sent.length,1)
  }
})

test('unchanged Balatro shop resync after uncertainty needs manual resume and never replays the purchase',t=>{
  const {d,msg,sent,submit}=table(t,'Balatro')
  const state='【小丑牌 · SHOP】底注 Ante 3 | 第 6 回合 | 种子 AAA'
  const request={state,query:'choose',action_names:['buy_shop_card','next_round']}
  const purchase={actionName:'buy_shop_card',data:{card:0}}
  msg('actions/register',{actions:[
    {name:'buy_shop_card',schema:{type:'object',properties:{card:{type:'integer'}},required:['card']}},
    {name:'next_round'}
  ]})
  msg('actions/force',request)
  assert.equal(submit(purchase).dispatched,true)
  msg('action/result',{id:sent[0].id,success:false,uncertain:true,status:'uncertain'})
  d.resume() // Clicking before the resync cannot authorize the next action.
  assert.ok(d.paused)
  msg('context',{message:state})
  msg('actions/force',{...request,state:''})
  msg('actions/force',{...request,action_names:['unregistered']})
  assert.equal(d.force,null)
  msg('actions/force',{...request})
  assert.equal(d.force?.state,state)
  assert.ok(d.paused && !d.pending && !d.activeQueue)
  assert.equal(submit(purchase).accepted,false)
  assert.equal(sent.length,1)
  d.resume()
  assert.doesNotThrow(()=>d.suggest())
  assert.equal(submit({actionName:'next_round'}).dispatched,true)
  assert.deepEqual(sent.map(s=>s.name),['buy_shop_card','next_round'])
})

test('same socket restart invalidates previous timer and receipt, unknown result waits',async t=>{
  const {d,msg,sent,submit}=table(t,undefined,65)
  const events=[]
  d.on('run-ended',e=>events.push(e.outcome))
  const context=message=>msg('context',{message})
  context('[RUN_START:sts2:first]')
  const old=d.runId
  submit()
  context('[RUN_START:sts2:second]')
  assert.notEqual(d.runId,old)
  const current=d.runId
  context('[RUN_START:sts2:second]')
  assert.equal(d.runId,current)
  assert.ok(!d.pending && !d.force && !d.activeQueue)
  msg('action/result',{id:sent[0].id,success:true})
  await delay(95)
  assert.ok(!d.paused && !d.lastResult)
  const count=events.length
  context('## Run Over\n## Run Summary')
  assert.equal(events.length,count)
  assert.equal(d.paused,true)
  context('## Defeat\n## Run Summary')
  context('## Defeat\n## Run Summary')
  assert.deepEqual(events.slice(count),['loss'])
})

test('an unknown game-over followed by the menu must not become an abandonment',t=>{
  const {d,msg}=table(t,'Balatro')
  const ended=[]
  d.on('run-ended',e=>ended.push(e.outcome))
  const context=message=>msg('context',{message})
  context('[RUN_START:balatro:AAA]')
  context('【小丑牌 · SHOP】底注 Ante 4 | 第 10 回合 | 种子 AAA')
  context('【小丑牌 · GAME_OVER】结局尚未确认')
  msg('actions/register',{actions:[{name:'start_run'}]})
  context('【小丑牌 · 主菜单】')
  context('[RUN_START:balatro:BBB]')
  assert.deepEqual(ended,[])
  context('[GAME_OVER:LOSS]')
  assert.deepEqual(ended,['loss'])
})

test('Balatro victory to endless shop and next round keeps the same settled run',t=>{
  const {d,msg}=table(t,'Balatro')
  const context=message=>msg('context',{message})
  context('[RUN_START:balatro:AAA]')
  context('【小丑牌 · SELECTING_HAND】底注 Ante 8 | 第 20 回合 | 种子 AAA')
  const id=d.runId
  context('[GAME_OVER:WIN]')
  msg('actions/register',{actions:[{name:'next_round'}]})
  context('【小丑牌 · SHOP】底注 Ante 9 | 第 21 回合 | 种子 AAA')
  context('[GAME_OVER:LOSS]')
  assert.equal(id,d.runId)
  assert.equal(d.run.outcome,'win')
})

test('bridge sends one receipt even if resync fails and distinguishes rejection from uncertainty',async t=>{
  for(const expected of ['ok','rejected','uncertain']){
    const b=new ManagedBalatroBridge('ws://127.0.0.1')
    b.stopped=false
    const messages=[]
    b.send=m=>messages.push(m.data)
    b.executeAction=async()=>{if(expected==='uncertain')throw Error('timeout');return null}
    b.syncState=async()=>{throw Error('lost')}
    await b.handleAction({id:1,name:'buy',data:expected==='rejected'?'{':''})
    assert.deepEqual(messages.map(m=>m.status),[expected])
    b.stop()
  }
})

test('bridge serializes polls and discards stale results after stop',async()=>{
  const b=new ManagedBalatroBridge('ws://127.0.0.1')
  b.stopped=false
  b.ws={}
  let calls=0,pushes=0
  const pending=Promise.withResolvers()
  b.rpc=()=>{calls++;return pending.promise}
  b.pushGameState=()=>pushes++
  const first=b.poll(b.ws)
  await b.poll(b.ws)
  assert.equal(calls,1)
  const signal=b.generation.signal
  b.stop()
  pending.resolve({state:'SHOP'})
  await first
  assert.ok(signal.aborted && !b.active && !pushes)
})

test('bridge reconnects on unexpected close, manual stop cancels the next attempt',async t=>{
  const {WebSocketServer}=require('ws')
  const {once}=require('node:events')
  const srv=new WebSocketServer({host:'127.0.0.1',port:0})
  await once(srv,'listening')
  const b=new ManagedBalatroBridge('ws://127.0.0.1:'+srv.address().port)
  t.after(()=>{b.stop();for(const ws of srv.clients)ws.terminate();srv.close()})
  b.checkHealth=async()=>true
  b.syncState=async()=>{}
  let count=0
  srv.on('connection',ws=>{count++;ws.once('message',()=>ws.terminate())})
  b.start()
  for(let n=0;n<80 && b.retries<2;n++)await delay(25)
  assert.equal(count,2)
  b.stop()
  await delay(1100)
  assert.equal(count,2)
})

test('DPI clamp uses remaining width and height after top-left correction',()=>{
  assert.deepEqual(computeClampedStageRect({x:-200,y:-100,width:900,height:700},
    {x:0,y:0,width:800,height:650},1.5,{x:0,y:0,width:1920,height:1080}),
    {x:0,y:0,width:700,height:600})
})

test('dock replays hide during sync and waits for release acknowledgement on exit',async()=>{
  const win={getNativeWindowHandle:()=>Buffer.from([2,0,0,0]),isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false}
  const dock=new WindowDock(()=>win,()=>{})
  Object.assign(dock,{layout:'stage',embedded:true,targetHwnd:'1',stageViewport:{visible:true}})
  dock.computeCurrentStagePhys=()=>({x:1,y:1,width:600,height:400})
  const first=Promise.withResolvers(),release=Promise.withResolvers(),events=[]
  dock.rpc=async req=>{
    events.push(req.cmd==='embed'?req.visible:req.cmd)
    if(req.visible)return first.promise
    if(req.cmd==='release')return release.promise
    return {ok:true}
  }
  const sync=dock.syncStageNow(true)
  await dock.updateStageViewport({visible:false})
  first.resolve({ok:true})
  await sync
  let done=false
  const detach=dock.undockToHub()
  const quit=dock.dispose().then(()=>done=true)
  await delay(15)
  assert.deepEqual(events,[true,false,'release'])
  assert.equal(done,false)
  release.resolve({ok:true})
  await Promise.all([detach,quit])
  assert.equal(done,true)
})

test('missing update blocks self-check and same-version testing requires real slot activation',async()=>{
  const root=fixtureDir('minor-')
  const initial={runtimeVersion:'0.6.0',builtin:true,serial:0}
  let state=initial
  const check=()=>state
  const missing=await checkSignedUpdate(root,check,()=>assert.fail())
  assert.ok(!missing.ok && missing.skipped)
  fs.writeFileSync(path.join(root,'runtime-v0.6.0.hub'),'mock')
  await assert.rejects(checkSignedUpdate(root,check,async()=>{}),/签名包/)
  const result=await checkSignedUpdate(root,check,async cmd=>{
    state=cmd==='pull'?{...state,builtin:false,serial:8}:initial
  })
  assert.ok(result.ok && result.rolledBack)
})
