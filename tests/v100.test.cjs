'use strict'
const test=require('node:test'), assert=require('node:assert/strict')
const path=require('node:path'), fs=require('node:fs'), http=require('node:http')
const {once}=require('node:events'), {spawn}=require('node:child_process')
const {fixtureDir}=require('./fixture.cjs')
const {Studio,modelAddress}=require('../lib/studio')
const {Workshop,tryItem,applyItem,adapterSource,checkItem,packItem,unpackItem,importItem,profileDraft}=require('../lib/workshop')
const {seeds}=require('../lib/seeds')
const {Desk}=require('../lib/game'), {WeightStore}=require('../lib/weights'), {PlaybookStore}=require('../lib/playbooks')
const {download}=require('../lib/updates')
const config={provider:'openai',enabled:true,encrypted:'dummy',baseUrl:'https://model.invalid/v1',model:'mock'}
const prompt=(content,mode='chat',offline=false)=>({gameId:'sts2',mode,offline,messages:[{role:'user',content}]})
const local={provider:'ollama',baseUrl:'http://localhost:11434'}

test('Model discovery uses a saved key only at the exact binding; temporary keys never replace it',async()=>{
  const calls=[]
  const studio=new Studio(()=>config,async ()=>'saved-demo',async(url,init)=>{
    calls.push([url.href,init.headers.get('authorization'),init.redirect])
    return Response.json({data:[{id:'b'},{id:'a'},{id:'a'},{id:' '},{id:23},{id:'x'.repeat(129)}],models:[{name:'local-1'}]})
  })
  assert.deepEqual((await studio.list({...config,baseUrl:config.baseUrl+'/'})).models,['a','b'])
  await studio.list({...config,baseUrl:'https://model.invalid/v2/chat/completions'})
  await studio.list({...config,clearKey:true})
  await studio.list({...config,apiKey:'new-demo'})
  assert.deepEqual((await studio.list({...local,apiKey:'never'})).models,['local-1'])
  await studio.list(config)
  assert.deepEqual(calls.map(x=>x[1]),['Bearer saved-demo',null,null,'Bearer new-demo',null,'Bearer saved-demo'])
  assert(calls.every(x=>x[2]==='error'))
  assert.equal(calls[1][0],'https://model.invalid/v2/models')
  assert.equal(calls[4][0],'http://localhost:11434/api/tags')
  for(const url of ['file:///abc','http://remote.invalid','https://name:pw@example.invalid','https://example.invalid?a=b'])assert.throws(()=>modelAddress({...config,baseUrl:url}))
  assert.throws(()=>modelAddress({...local,baseUrl:config.baseUrl}))
})

test('OpenAI and Ollama loopback HTTP: actual discovery and chat, structured draft, no ambient data',async t=>{
  const log=[]
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const part of req)raw+=part
    const body=raw && JSON.parse(raw)
    log.push([req.url,req.headers.authorization,body])
    const reply=body && body.messages.at(-1).content==='做攻略'?JSON.stringify({title:'一步',body:{lesson:'先看斩杀',situation:'战斗',weight:2},text:'看看这份稿'}):'一起打牌吧'
    res.end(JSON.stringify({'/v1/models':{data:[{id:'my-id'}]},'/api/tags':{models:[{name:'local-test'}]},'/api/chat':{message:{content:reply}},'/v1/chat/completions':{choices:[{message:{content:reply}}]}}[req.url]))
  })
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close())
  const baseUrl='http://127.0.0.1:'+server.address().port
  let cfg={...config,baseUrl}
  const studio=new Studio(()=>cfg,async ()=>'saved-demo')
  assert.deepEqual((await studio.list(cfg)).models,['my-id'])
  assert.equal((await studio.chat(prompt('一起玩'))).text,'一起打牌吧')
  cfg={...cfg,provider:'ollama'}
  assert.deepEqual((await studio.list(cfg)).models,['local-test'])
  assert.equal((await studio.chat(prompt('做攻略','guide'))).draft.body.lesson,'先看斩杀')
  assert.deepEqual(log.map(x=>x[1]),['Bearer saved-demo','Bearer saved-demo',undefined,undefined])
  assert.deepEqual(Object.keys(log[1][2]).sort(),['messages','model','stream'])
  assert.equal(log[3][2].messages.length,2)
})

test('Cancellation and upper bounds: late responses, oversized replies, reflected keys and extra model fields',async()=>{
  let response
  const studio=new Studio(()=>config,async ()=>'test-credential',async(url,options)=>{
    if(!response)return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error())))
    return response
  })
  const inFlight=studio.chat(prompt('hello'))
  await new Promise(r=>setImmediate(r));studio.cancel();assert((await inFlight).canceled)
  response=new Response('a'.repeat(2097153));await assert.rejects(studio.list(config),/过大/)
  response=Response.json({data:[{id:'test-credential'}]});await assert.rejects(studio.list(config),/异常/)
  response=Response.json({choices:[{message:{content:JSON.stringify({title:'测试',body:{lesson:'经验',run:'x'}})}}]})
  await assert.rejects(studio.chat(prompt('hello','guide')),/字段/)
  response=new Response('test-credential',{status:401});await assert.rejects(studio.list(config),/401/)
})

test('Offline drafts and workshop: round-trip, deduplication, immutable seeds and isolation of user changes',async()=>{
  const home=fixtureDir('workshop-'),shop=new Workshop(home,seeds)
  const studio=new Studio(()=>config,async()=>assert.fail(),async()=>assert.fail())
  for(const item of shop.list()){
    assert(tryItem(item).length)
    const clean=unpackItem(packItem(item));assert(!clean.builtin && !clean.id)
  }
  assert.throws(()=>shop.remove('seed-1'))
  const {draft}=await studio.chat(prompt('选牌：打击 32，防御 60','weights',true))
  assert.equal(draft.body.scope,'reward')
  assert(tryItem(draft,'选牌 打击').join().includes('32 分'))
  assert(!tryItem(draft,'战斗 打击').join().includes('32 分'))
  const saved=shop.save(draft)
  assert.equal(shop.save(draft).id,saved.id)
  const file=path.join(home,'draft.json');fs.writeFileSync(file,packItem(saved))
  assert.deepEqual(importItem(file),draft)
  assert.equal(new Workshop(home,seeds).list().at(-1).id,saved.id)
  shop.remove(saved.id);assert.equal(shop.list().length,seeds.length)
  const bad=path.join(home,'workshop-v1.json');fs.writeFileSync(bad,'{')
  assert.throws(()=>shop.save(draft),/阻止覆盖/);assert.equal(fs.readFileSync(bad,'utf8'),'{')
})

test('A reward preference cannot influence a fight, shop or unknown state; applying does not overwrite an edited guide',()=>{
  const home=fixtureDir('scope-'),weights=new WeightStore(home),books=new PlaybookStore(home)
  const rating=seeds.find(x=>x.kind==='weights'),guide=seeds[0]
  books.addEntry('sts2',{title:'自己的手记',lesson:guide.body.lesson,pinned:true,weight:4})
  const before=books.getBook('sts2').entries
  applyItem(guide,books,weights);assert.deepEqual(books.getBook('sts2').entries,before)
  applyItem(rating,books,weights);assert.throws(()=>applyItem(rating,books,weights),/同名/)
  const profile=weights.listSummaries('sts2')[0]
  const draft=profileDraft(weights,'sts2',profile.id)
  assert.deepEqual(draft.body,checkItem(rating).body)
  assert(!packItem(draft).includes('storedPath'));assert.throws(()=>profileDraft(weights,'balatro',profile.id))
  const reward=weights.buildGuidanceForState('sts2','选牌\n- 打击',[{name:'select_card'}])
  assert.equal(reward.policy.scope,'reward');assert.equal(reward.matched[0].score,30)
  for(const name of ['play_card','end_turn','buy_card'])assert.equal(weights.buildGuidanceForState('sts2','选牌\n- 打击',[{name}]),null)
  assert.equal(weights.buildGuidanceForState('sts2','- 打击'),null)
  assert.equal(weights.buildGuidanceForState('balatro','选牌\n- 打击'),null)
})

test('Scene preferences: combat, shop, old all-purpose files and unknown situations remain distinct',()=>{
  const weights=new WeightStore(fixtureDir('scope-'))
  for(const [scope,score] of [['all',50],['combat',90],['shop',20]]){
    weights.createCustomProfile('sts2',{name:scope,policy:{scope},entries:[{id:'打击',score}]})
  }
  const file=path.join(weights.root,'sts2','weights','weights-index.json')
  const index=JSON.parse(fs.readFileSync(file));delete index.profiles.find(x=>x.name==='all').policy.scope;fs.writeFileSync(file,JSON.stringify(index))
  for(const [name,score] of [['play_card',90],['buy_card',20],['wait',50]]){
    const hit=weights.buildGuidanceForState('sts2','- 打击',[{name}]);assert.equal(hit.matched[0].score,score)
  }
})

test('Submission whitelist rejects private material, unknown commands, ambiguous aliases, invalid scope and traversal',()=>{
  const sample=seeds[0], w=seeds.find(x=>x.kind==='weights'), a=seeds.find(x=>x.kind==='adapter')
  for(const item of [{...sample,gameId:'../bad'},{...sample,title:'C:/Users/Example'}, {...sample,description:'Bearer dummy-demo'},
    {...sample,body:{...sample.body,url:'invalid'}},{...w,body:{...w.body,scope:'anything'}},
    {...w,body:{...w.body,entries:[{id:'x',score:75},{id:'X',score:30}]}},{...a,body:{...a.body,actions:[{name:'run()',description:'bad'}]}}])assert.throws(()=>checkItem(item))
  assert.throws(()=>unpackItem(' '.repeat(131073)))
  assert.throws(()=>applyItem(a,null,null))
})

test('Exported adapter connects to a real isolated Desk, announces actions, never acts, and exits cleanly',{timeout:20000},async t=>{
  let brains=0,ends=0
  const desk=new Desk(()=>{brains++;return {recordGameEvent(){}}})
  desk.on('run-ended',()=>{ends++})
  const home=fixtureDir('adapter-'),file=path.join(home,'bridge.cjs')
  const sample=structuredClone(seeds.find(x=>x.kind==='adapter'))
  sample.body.context="纸上花园：' ` ${example} \n不会执行"
  fs.writeFileSync(file,adapterSource(sample))
  await desk.listen(0);t.after(()=>desk.stop())
  let observed=false
  desk.on('state',()=>{
    if(!observed && desk.actions.has('water_left') && desk.context.at(-1)===sample.body.context && desk.paused && desk.state().rehearsal){
      observed=true;desk.resume();assert(desk.paused)
    }
  })
  const child=spawn(process.execPath,[file,String(desk.listenerStatus().port)],{windowsHide:true})
  t.after(()=>{if(child.exitCode===null)child.kill()})
  const [code]=await once(child,'exit')
  assert.equal(code,0);assert(observed);assert.equal(desk.sent,0);assert.equal(brains,0);assert.equal(ends,0)
})

test('Signed update download permits one GitHub release-asset redirect, never arbitrary targets',async t=>{
  const url='https://github.com/test/AIplay/releases/latest/download/runtime.hub'
  let next='https://release-assets.githubusercontent.com/asset?temporary=1'
  const calls=[]
  t.mock.method(globalThis,'fetch',async (address,opts)=>{
    calls.push([address.href,opts.redirect]);return address.href===url?Response.redirect(next,302):new Response('test')
  })
  assert.equal((await download(url)).toString(),'test');assert.deepEqual(calls,[[url,'manual'],[next,'error']])
  for(next of ['https://untrusted.invalid/file','http://release-assets.githubusercontent.com/foo','https://release-assets.githubusercontent.com.evil.invalid/file'])await assert.rejects(download(url),/跳转/)
  assert.equal(calls.length,5)
})

test('Latest release may resolve through a matching GitHub tag, without crossing repository or filename',async t=>{
  const start='https://github.com/team/AIplay/releases/latest/download/runtime.hub'
  const tag=start.replace('latest/download','download/v1.0.0')
  const asset='https://release-assets.githubusercontent.com/file?signature=fixture'
  let first=tag
  t.mock.method(globalThis,'fetch',async url=>url.href===start?Response.redirect(first):url.href===tag?Response.redirect(asset):new Response('ok'))
  assert.equal((await download(start)).toString(),'ok')
  for(first of [tag.replace('team','other'),tag.replace('runtime','other'),tag+'?query=1'])await assert.rejects(download(start),/跳转/)
})
