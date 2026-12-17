'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {spawnSync}=require('node:child_process')
const {fixtureDir}=require('./fixture.cjs')
const {GameArtCache}=require('../lib/game-art')

const cacheDir=root=>path.join(root,'appcache/librarycache')
const game={id:'steam-12',steamAppId:'12',detected:true,exePath:''}
const missing={icon:'',cover:''}

test('Stardew cannot resume on the title screen or carry an old approval through a return to title',()=>{
  const {Desk}=require('../lib/game')
  const desk=new Desk(()=>({recordGameEvent(){}}))
  const send=(command,data)=>desk.receive({game:'Stardew Valley',command,data})
  const menu=()=>send('context',{message:'JunimoBridge 已连接 · 等待手动进入农场'})
  const world=()=>{
    send('actions/unregister',{action_names:['face']})
    send('context',{message:'{"revision":1,"facing":"up"}'})
    send('actions/register',{actions:[{name:'face'}]})
  }
  send('startup');menu();desk.resume()
  assert.equal(desk.gameId,'stardew');assert(desk.paused)
  world();assert(desk.paused);desk.resume();assert(!desk.paused)
  world();assert(!desk.paused)
  menu();assert(desk.paused);assert.equal(desk.actions.size,0)
  desk.setMode('auto');desk.resume();assert(desk.paused)
  world();assert(desk.paused);assert.equal(desk.sent,0)
})

test('Only an installed local executable may be used for an icon; rebind and rescan invalidate the lookup',async()=>{
  const root=fixtureDir('exe-icon-'),calls=[]
  const exe=path.join(root,'桌游.exe'),other=path.join(root,'new.exe')
  fs.writeFileSync(exe,'a');fs.writeFileSync(other,'b')
  const art=new GameArtCache({fileIcon:async file=>{
    calls.push(file)
    return {isEmpty:()=>false,getSize:()=>({width:32,height:32}),toPNG:()=>Buffer.from(path.basename(file))}
  }})
  const custom={id:'custom-1',exePath:exe,detected:true}
  const [a,b]=await Promise.all([art.get(custom,[]),art.get(custom,[])])
  assert.equal(a.icon,b.icon);assert.match(a.icon,/^data:image\/png;/)
  assert.notEqual((await art.get({...custom,exePath:other},[])).icon,b.icon)
  art.clear();await art.get(custom,[])
  assert.deepEqual(await art.get(undefined,[]),missing)
  assert.deepEqual(await art.get({...custom,detected:false},[]),missing)
  for(const exePath of ['relative.exe','\\\\host\\share\\game.exe',exe+':hidden.exe',root+'\\..\\'+path.basename(root)+'\\new.exe',path.join(root,'no.exe')])
    assert.deepEqual(await art.get({...custom,exePath},[]),missing)
  assert.deepEqual(calls,[exe,other,exe])
})

test('Cache directories cannot redirect to a junction; malformed, oversized and hard-linked bitmaps never reach the decoder',async()=>{
  const root=fixtureDir('blocked-art-'),elsewhere=fixtureDir('outside-art-')
  const dir=path.join(cacheDir(root),'12'),bad=Buffer.alloc(32)
  Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(bad)
  bad.writeUInt32BE(4000,16);bad.writeUInt32BE(4000,20)
  fs.mkdirSync(dir,{recursive:true})
  const normal=Buffer.from(bad);normal.writeUInt32BE(32,16);normal.writeUInt32BE(32,20)
  fs.writeFileSync(path.join(elsewhere,'icon.png'),normal)
  fs.symlinkSync(elsewhere,path.join(dir,'f'.repeat(40)),'junction')
  fs.linkSync(path.join(elsewhere,'icon.png'),path.join(dir,'header.png'))
  fs.writeFileSync(path.join(dir,'library_header.png'),bad)
  fs.writeFileSync(path.join(dir,'library_600x900.jpg'),Buffer.alloc(128))
  fs.writeFileSync(path.join(dir,'icon.png'),normal)
  fs.truncateSync(path.join(dir,'icon.png'),512*1024+1)
  let calls=0
  const art=new GameArtCache({decode:()=>{calls++;throw Error('rejected')}})
  assert.deepEqual(await art.get(game,[root]),missing)
  assert.deepEqual(await art.get({...game,steamAppId:'../12'},[root]),missing)
  assert.equal(calls,0)
})

test('Electron decodes current, hashed and flat Steam caches in priority order and extracts a real EXE fallback',()=>{
  const root=fixtureDir('native-art-'),script=path.join(root,'native.cjs')
  fs.writeFileSync(script,`'use strict'
    const {app,nativeImage}=require('electron'),assert=require('node:assert/strict')
    const fs=require('node:fs'),path=require('node:path')
    const {GameArtCache}=require(${JSON.stringify(require.resolve('../lib/game-art'))})
    app.disableHardwareAcceleration()
    app.setPath('userData',__dirname);app.setPath('sessionData',__dirname)
    app.whenReady().then(async()=>{
      const art=new GameArtCache({decode:b=>nativeImage.createFromBuffer(b),fileIcon:f=>app.getFileIcon(f,{size:'large'})})
      const game=${JSON.stringify(game)},dir=${JSON.stringify(cacheDir(root))}
      const file=(name,w,h)=>{
        const dest=path.join(dir,name)
        fs.mkdirSync(path.dirname(dest),{recursive:true})
        const img=nativeImage.createFromBitmap(Buffer.alloc(4*w*h,255),{width:w,height:h})
        fs.writeFileSync(dest,img.toJPEG(90))
      }
      file('123_header.jpg',222,60);file('12_library_600x900.jpg',600,900)
      file('12_'+('f'.repeat(40))+'.jpg',32,32)
      const size=s=>nativeImage.createFromDataURL(s).getSize()
      const lookup=()=>art.get(game,[__dirname])
      const flat=await lookup()
      assert.deepEqual(size(flat.icon),{width:32,height:32})
      assert.deepEqual(size(flat.cover),{width:256,height:384})
      file('12/header.jpg',300,100);file('12/'+('a'.repeat(40))+'/library_header_schinese.jpg',768,384)
      file('12/'+('b'.repeat(40))+'.jpg',128,128)
      assert.equal((await lookup()).cover,flat.cover)
      art.clear()
      const current=await lookup()
      assert.deepEqual(size(current.icon),{width:64,height:64})
      assert.deepEqual(size(current.cover),{width:384,height:192})
      const exe=await art.get({id:'custom-1',detected:true,exePath:process.execPath},[])
      assert.ok(size(exe.icon).width>0);assert.equal(exe.cover,'')
      app.exit(0)
    }).catch(e=>{console.error(e);app.exit(1)})`)
  const env={...process.env,TEMP:root,TMP:root};delete env.ELECTRON_RUN_AS_NODE
  const p=spawnSync(require('electron'),[script],{env,windowsHide:true,timeout:20000,encoding:'utf8'})
  assert.equal(p.status,0,p.stderr||p.error?.message)
})
