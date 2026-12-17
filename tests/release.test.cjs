const {fixtureDir}=require('./fixture.cjs')
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
const {pack}=require('../tools/release.cjs'),{Updates,download}=require('../lib/updates')
const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
const builtin=path.resolve('runtime')
function fixture(){
 fs.mkdirSync('.tmp',{recursive:true})
 const root=fixtureDir('release-')
 return ()=>new Updates(root,builtin,publicKey.export({format:'pem',type:'spki'}))
}
test('signed snapshots survive restart, reject replays and roll back',()=>{
 const boot=fixture(),u=boot(),raw=pack(builtin,1,privateKey)
 u.stage(raw);u.healthy();assert.equal(boot().dir,u.dir)
 assert.throws(()=>u.stage(raw));const dir=u.dir
 u.stage(pack(builtin,2,privateKey));u.healthy();u.rollback()
 assert.equal(u.dir,dir);assert.throws(()=>u.stage(raw))
})
test('AIplay shows its built-in UI over a legacy slot but respects an explicit rollback after 41',()=>{
 const boot=fixture(),old=boot()
 old.stage(pack(builtin,40,privateKey,(name,data)=>name==='runtime-manifest.json'?Buffer.from(JSON.stringify({...JSON.parse(data),runtimeVersion:'0.4.0'})):data));old.healthy()
 const app=boot();app.preferBundledV1()
 assert.equal(app.dir,builtin);assert.equal(app.slot.high,40);assert.equal(boot().dir,old.dir)
 assert.throws(()=>app.stage(pack(builtin,40,privateKey)),/已安装过/)
 app.stage(pack(builtin,41,privateKey));app.healthy();app.rollback()
 const restored=boot();restored.preferBundledV1();assert.equal(restored.dir,old.dir);assert.equal(restored.slot.high,41)
})
test('interrupted boot and post-install tampering restore builtin',()=>{
 const boot=fixture(),u=boot()
 u.stage(pack(builtin,1,privateKey));const v=boot();assert.equal(v.dir,builtin)
 v.stage(pack(builtin,2,privateKey));v.healthy()
 fs.appendFileSync(path.join(v.dir,'ui','app.js'),' + invalid')
 assert.equal(boot().dir,builtin)
})
test('unsafe path, incompatible API, invalid JS and unknown issuer never activate',()=>{
 const u=fixture()()
 const packet=JSON.parse(pack(builtin,1,privateKey)),data=JSON.parse(packet.payload)
 data.files[0].name='../other.js'
 packet.payload=JSON.stringify(data)
 packet.signature=crypto.sign(null,Buffer.from(packet.payload),privateKey).toString('base64')
 assert.throws(()=>u.stage(Buffer.from(JSON.stringify(packet))),/路径/)
 assert.throws(()=>u.stage(pack(builtin,1,crypto.generateKeyPairSync('ed25519').privateKey)),/签名/)
 assert.throws(()=>u.stage(pack(builtin,1,privateKey,(n,b)=>n==='runtime-manifest.json'?Buffer.from(JSON.stringify({...JSON.parse(b),minShellApiVersion:5})):b)),/不兼容/)
 assert.throws(()=>u.stage(pack(builtin,1,privateKey,(n,b)=>n==='ui/app.js'?Buffer.from('((('):b)))
 assert.equal(u.dir,builtin)
})
test('no plain HTTP, embedded credentials or query strings in update URLs',async()=>{
 for(const s of ['http://example.invalid/pkg','https://bob@example.invalid/pkg','https://example.invalid/pkg?a=1'])await assert.rejects(download(s),/HTTPS/)
})
