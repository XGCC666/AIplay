const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {spawnSync}=require('node:child_process')
const keypath=path.join(process.env.LOCALAPPDATA,'IndieAIHubRelease')
const pub='shell/release.pem'
function dpapi(mode,input){
  const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    'Add-Type -AssemblyName System.Security; $buf=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::'+mode+'($buf,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))'
  ],{input:input.toString('base64'),windowsHide:true})
  if(r.status!==0)throw Error('无法访问 Windows 密钥保护服务')
  return Buffer.from(r.stdout.toString(),'base64')
}
function init(){
  if(fs.existsSync(pub))throw Error('已存在发布公钥')
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
  const pem=publicKey.export({type:'spki',format:'pem'})
  fs.mkdirSync(keypath,{recursive:true})
  fs.writeFileSync(filename(pem),dpapi('Protect',privateKey.export({type:'pkcs8',format:'der'})),{flag:'wx'})
  fs.writeFileSync(pub,pem,{flag:'wx'})
}
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
function filename(pem){return path.join(keypath,hash(pem)+'.dpapi')}
function pack(dir,serial,privateKey,transform=(n,b)=>b){
  const files=[]
  for(const f of fs.readdirSync(dir,{recursive:true,withFileTypes:true})){
    if(f.isSymbolicLink())throw Error('禁止符号链接')
    if(!f.isFile())continue
    const p=path.join(f.parentPath,f.name)
    const name=path.relative(dir,p).split(path.sep).join('/')
    const data=transform(name,fs.readFileSync(p))
    files.push({name,sha256:hash(data),body:data.toString('base64')})
  }
  const payload=JSON.stringify({product:'IndieAIHub',serial,files})
  return Buffer.from(JSON.stringify({payload,signature:crypto.sign(null,Buffer.from(payload),privateKey).toString('base64')}))
}
if(require.main===module){
  const [, ,cmd,out,dir='runtime']=process.argv
  if(cmd==='init')init()
  else{
    if(!out||!Number.isSafeInteger(+cmd)||+cmd<1)throw Error('npm run release -- 发布序号 目标文件.hub [业务目录]')
    require('../lib/updates').manifest(dir)
    const key=crypto.createPrivateKey({type:'pkcs8',format:'der',key:dpapi('Unprotect',fs.readFileSync(filename(fs.readFileSync(pub))))})
    fs.writeFileSync(out,pack(dir,+cmd,key),{flag:'wx'})
  }
}
module.exports={pack}
