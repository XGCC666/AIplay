const test=require('node:test'), assert=require('node:assert/strict')
const {Desk}=require('../lib/game')
const {DecisionBrain}=require('../runtime/brain/brain')
const {WebSocket}=require('ws')
const {once}=require('node:events')
const sleep=n=>new Promise(r=>setTimeout(r,n))
async function until(fn){
  for(let n=0;n<100;n++){if(fn())return;await sleep(20)}
  throw Error('timeout '+fn)
}
async function session(t,delay=2000,create=()=>new DecisionBrain({provider:'fixed-rule'})){
  const desk=new Desk(create,delay)
  await desk.listen(0)
  t.after(()=>desk.stop())
  const ws=new WebSocket(desk.url)
  await once(ws,'open')
  const actions=[]
  ws.on('message',m=>actions.push(JSON.parse(m).data))
  const msg=(command,data)=>ws.send(JSON.stringify({command,game:'Test',data}))
  const force=()=>msg('actions/force',{action_names:['end_turn'],query:'choose'})
  msg('startup');msg('actions/register',{actions:[{name:'end_turn',description:'finish turn'}]});force()
  await until(()=>desk.force)
  assert.equal(desk.mode,'advisor');assert(desk.paused);desk.resume()
  return {desk,ws,actions,msg,force}
}
test('stale approvals, withdrawn actions and cross-session confirmation cannot send',async t=>{
 const {desk,msg,ws,actions}=await session(t)
 desk.setMode('semi');await until(()=>desk.proposal)
 const p=desk.proposal
 msg('actions/unregister',{action_names:['end_turn']})
 await until(()=>!desk.actions.size)
 assert.throws(()=>desk.confirm(p.proposalId));assert.equal(actions.length,0)
 ws.close();await until(()=>!desk.socket)
 const next=new WebSocket(desk.url)
 await once(next,'open')
 assert.notEqual(desk.sessionId,p.sessionId);assert.equal(desk.mode,'advisor')
 assert.throws(()=>desk.confirm(p.proposalId))
})
test('duplicate, uncorrelated results and double clicks are ignored',async t=>{
 const {desk,msg,actions}=await session(t);desk.setMode('semi');await until(()=>desk.proposal)
 const p=desk.proposal;desk.confirm(p.proposalId);assert.throws(()=>desk.confirm(p.proposalId))
 await until(()=>actions.length)
 msg('action/result',{id:'wrong',success:true});await sleep(40);assert(desk.pending)
 for(let i=0;i<2;i++)msg('action/result',{id:actions[0].id,success:true})
 await until(()=>desk.accepted);await sleep(130);assert.equal(desk.accepted,1);assert.equal(actions.length,1)
})
test('unknown outcome pauses without automatic resubmission',async t=>{
 const {desk,actions}=await session(t,120);desk.setMode('auto')
 await until(()=>desk.paused);assert.match(desk.error,/超时/);desk.resume();await sleep(150);assert.equal(actions.length,1)
})
test('three negative results stop the loop',async t=>{
 const {desk,msg,actions}=await session(t);desk.setMode('auto')
 for(let n=0;n<3;n++){await until(()=>actions.length===n+1);msg('action/result',{id:actions[n].id,success:false})}
 await until(()=>desk.paused);assert.equal(actions.length,3)
})
test('pause invalidates a late model response',async t=>{
 const {desk,actions}=await session(t,2000,()=>{const b=new DecisionBrain({provider:'fixed-rule'}),real=b.propose.bind(b)
 b.propose=async(...a)=>{await sleep(100);return real(...a)};return b})
 desk.setMode('auto');await until(()=>desk.busy);desk.pause();await sleep(180)
 assert.equal(actions.length,0)
})
test('OpenAI and Ollama over real loopback HTTP with synthetic responses',async t=>{
 const urls=[]
 const server=require('node:http').createServer((r,w)=>{
   let data='';r.on('data',b=>data+=b);r.on('end',()=>{
     urls.push(r.url)
     const req=JSON.parse(data)
     assert.equal(req.model,'fixture')
     const answer={content:JSON.stringify({action:'end_turn',reasoning:'OK'})}
     w.end(JSON.stringify(r.url==='/api/chat'?{message:answer}:{choices:[{message:answer}]}))
   })
 })
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close())
 const addr='http://127.0.0.1:'+server.address().port
 for(const provider of ['openai','ollama']){
   const {desk,actions}=await session(t,2000,()=>new DecisionBrain({provider,model:'fixture',baseUrl:addr,ollamaUrl:addr}))
   await until(()=>desk.proposal)
   assert.equal(desk.proposal.actionName,'end_turn');assert.equal(actions.length,0)
 }
 assert.deepEqual(urls,['/v1/chat/completions','/api/chat'])
})
