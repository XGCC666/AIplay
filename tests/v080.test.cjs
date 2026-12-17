'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const {fixtureDir}=require('./fixture.cjs')
const {readSteamApps,sourceFor}=require('../lib/steam')
const {deploy,restore,Installer}=require('../lib/installer')
const {acquire,recipes,unpack,safeRelative}=require('../lib/recipes')
const {hash}=require('../lib/updates')
const {LaunchMonitor}=require('../lib/launch')
const {identifyGameId,shouldUseSteamLaunch,parseSteamLibraryPaths}=require('../lib/games')
const {JunimoBridge}=require('../lib/junimo')
const {WebSocketServer}=require('ws')
const {once}=require('node:events')

test('Steam multi-library manifest scan discards stale, foreign, duplicate and tool entries',()=>{
 assert.deepEqual(parseSteamLibraryPaths('"1" "E:\\\\Old" "apps" { "123" "42" } "path" "D:\\\\New"'),['E:\\Old','D:\\New'])
 const roots=[fixtureDir('acf-'),fixtureDir('acf-')]
 for(const root of roots)fs.mkdirSync(path.join(root,'steamapps/common/农场'),{recursive:true})
 function add(lib,id,dir='农场',state=4,inside=id){
  fs.writeFileSync(path.join(roots[lib],'steamapps','appmanifest_'+id+'.acf'),
   '"AppState" { "appid" "'+inside+'" "name" "游戏 '+id+'" "StateFlags" "'+state+'" "installdir" "'+dir+'" }')
 }
 add(0,413150);add(1,413150);add(1,105600);add(1,111,'missing');add(0,228980)
 add(1,123,'..');add(1,321,'农场',1);add(0,555,'农场',4,777)
 assert.deepEqual([...readSteamApps(roots).keys()],['413150','105600'])
 for(const n of ['413150','105600','2835570','367520','1091500','646570','1092790'])assert.match(sourceFor(n).url,/^https:\/\/github\.com\//)
 assert.equal(sourceFor('3966510'),undefined)
 assert.equal(identifyGameId('Stardew Valley'),'stardew')
 assert.equal(shouldUseSteamLaunch({id:'inscryption',modReady:true,launchViaSteam:true,steamAppId:'1092790'}),true)
 assert.equal(shouldUseSteamLaunch({id:'scorchpot',customPath:true,protocol:'window',steamAppId:'3966510'}),false)
})
test('mod downloads validate each redirect, response length and pinned digest before extraction',async()=>{
 const asset={url:recipes.inscryption[0].url,digest:hash('test')}
 for(const location of ['http://github.com/a','https://127.0.0.1/a','https://github.com:8888','https://github.com@evil.com','https://github.com.evil.com/a']){
  let calls=0
  await assert.rejects(acquire(asset,async()=>{calls++;return new Response(null,{status:302,headers:{location}})}),/白名单/)
  assert.equal(calls,1)
 }
 await assert.rejects(acquire(asset,async()=>new Response('tamper')),/SHA/)
 await assert.rejects(acquire(asset,async()=>new Response('test',{headers:{'content-length':'999999999'}})),/超限/)
 assert.equal((await acquire(asset,async()=>new Response('test'))).toString(),'test')
 for(const f of ['../x','x/../file','C:/x','//server','x\\y','x:stream','con.txt','x./y'])assert.throws(()=>safeRelative(f))
 assert.throws(()=>unpack(Buffer.from('broken')))
})
test('restore preserves saves and changed files and rejects path substitution and junctions',()=>{
 const root=fixtureDir('mods-'),installDir=path.join(root,'game'),backup=randomUUID()
 const game={id:'inscryption',installDir}
 fs.mkdirSync(installDir);fs.mkdirSync(path.join(root,backup))
 const file=n=>path.join(installDir,n)
 fs.writeFileSync(file('SaveFile.gwsave'),'save')
 fs.writeFileSync(file('winhttp.dll'),'old')
 const files=new Map([['winhttp.dll',Buffer.from('new')],['doorstop_config.ini',Buffer.from('ini')]])
 assert.throws(()=>deploy(game,root,backup,new Map([['SaveFile.gwsave',Buffer.from('bad')]])))
 fs.symlinkSync(root,file('BepInEx'),'junction')
 assert.throws(()=>deploy(game,root,backup,new Map([['BepInEx/core/test.dll',Buffer.from('bad')]])))
 deploy(game,root,backup,files)
 fs.writeFileSync(file('winhttp.dll'),'user')
 assert.throws(()=>restore(game,root),/变化/)
 assert.ok(fs.existsSync(file('doorstop_config.ini')))
 fs.writeFileSync(file('winhttp.dll'),'new')
 restore(game,root)
 assert.equal(fs.readFileSync(file('winhttp.dll'),'utf8'),'old')
 assert.equal(fs.readFileSync(file('SaveFile.gwsave'),'utf8'),'save')
 assert.ok(!fs.existsSync(file('doorstop_config.ini')))
})
test('advisory model cannot choose paths, commands, install capability or plan id',async()=>{
 const root=fixtureDir('advice-')
 const i=new Installer(root,()=>{},()=>assert.fail(),async s=>{
   assert.ok(!s.includes(root))
   return JSON.stringify({steps:['建议'],executable:true,id:'remote',command:'bad'})
 })
 const g={id:'steam-105600',installDir:root,community:sourceFor('105600'),name:'游戏'}
 const plan=await i.plan(g,true,false)
 assert.equal(plan.executable,false)
 assert.equal(plan.command,undefined)
 await assert.rejects(i.execute('remote',()=>g))
 const real={...g,id:'inscryption',canInstall:true,detected:true}
 const op=await i.plan(real,true,false)
 assert.ok(op.executable)
 await assert.rejects(i.execute(op.id,()=>({...real,installDir:'elsewhere'})),/路径/)
 await assert.rejects(i.execute(op.id,()=>real),/重新预览/)
})
test('A delayed AI preview cannot replace a newer confirmation, including a restore',async()=>{
 const root=fixtureDir('plan-')
 let release
 const i=new Installer(root,()=>{},()=>assert.fail(),()=>new Promise(r=>release=r))
 const g={id:'inscryption',installDir:root,canInstall:true,detected:true,community:sourceFor('1092790')}
 const pending=i.plan(g,true,false)
 const latest=await i.plan({...g,canRestore:true},false,true)
 release('{"steps":["stale"]}')
 await assert.rejects(pending,/更新的计划/)
 await assert.rejects(i.execute(latest.id,()=>undefined),/路径/)
 await assert.rejects(i.execute(latest.id,()=>g),/重新预览/)
})
test('Community recipes restrict source files and jar location, no compilation or command settings',()=>{
 for(const [id,valid,invalid] of [
  ['steam-105600','NeuroCompanion/build.txt','NeuroCompanion/Properties/launchSettings.json'],
  ['steam-646570','mods/CommunicationMod.jar','mods/other.jar']
 ]){
  const root=fixtureDir('community-'),g={id,installDir:root},backup=randomUUID()
  assert.throws(()=>deploy(g,root,backup,new Map([[invalid,Buffer.from('bad')]])),/文件范围/)
  deploy(g,root,backup,new Map([[valid,Buffer.from('ok')]]))
  assert.equal(fs.readFileSync(path.join(root,valid),'utf8'),'ok')
  restore(g,root)
  assert.ok(!fs.existsSync(path.join(root,valid)))
 }
})
test('Scorchpot window-only readiness is gated on a real window, not a fabricated handshake',async()=>{
 let finish
 const done=new Promise(r=>finish=r)
 const monitor=new LaunchMonitor({changed(){if(!monitor.progress.active)finish(monitor.progress)},
  find:async()=>true,embed:async()=>true,stillOpen:async()=>true,connected:()=>assert.fail(),running:async()=>true,
  cleanup:()=>{},undock:async()=>{}},1000,5)
 const g={id:'scorchpot',name:'喂龙高手',windowOnly:true}
 monitor.watch(monitor.begin(g.id,g),g,true,true)
 assert.equal((await done).phase,'ready')
 assert.match(monitor.progress.message,/无 AI 连接/)
})
test('Junimo main-menu handshake and in-world bounded action, never forces play', {timeout:7000},async t=>{
 const wss=new WebSocketServer({host:'127.0.0.1',port:0})
 await once(wss,'listening')
 let world=false,writes=0
 const bridge=new JunimoBridge('ws://127.0.0.1:'+wss.address().port,()=>assert.fail(),async(route,dir)=>{
  if(route==='/status')return {server:'JunimoBridge',ok:true,port:7850,worldReady:world}
  if(route==='/state')return {worldReady:true,player:{x:2,y:3,name:'private',facingDirection:0}}
  assert.equal(route,'/face');assert.equal(dir,'left');writes++
  return {ok:true,facingDirection:3}
 })
 t.after(()=>{bridge.stop();wss.close()})
 const all=[]
 const result=new Promise((resolve,reject)=>wss.on('connection',ws=>ws.on('message',raw=>{
  const m=JSON.parse(raw.toString());all.push(m.command)
  if(raw.toString().includes('private'))reject(Error('PII'))
  if(m.command==='context')world=true
  if(m.command==='actions/register')ws.send(JSON.stringify({command:'action',data:{id:'a',name:'face',data:'{"direction":"left"}'}}))
  if(m.command==='action/result')resolve(m.data)
 })))
 bridge.start()
 assert.equal((await result).success,true)
 assert.equal(all[0],'startup');assert.equal(writes,1)
 assert.ok(!all.includes('actions/force'))
})
