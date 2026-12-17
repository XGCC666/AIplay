import fs from 'node:fs'
import path from 'node:path'
import {inflateRawSync} from 'node:zlib'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {hash} from './updates'

type Asset={url:string,digest:string}
export const recipes:Record<string,Asset[]>={
  'steam-105600':[{url:'https://codeload.github.com/Pekotaker/NeuroCompanion/zip/refs/tags/v0.2.4.1',digest:'96de7f67fdc0b3417f8c8ae6b7c3a2ffb4ba54c92cabc15cea573ca8acfce78f'}],
  'steam-646570':[{url:'https://github.com/ForgottenArbiter/CommunicationMod/releases/download/v1.2.1/CommunicationMod.jar',digest:'12b99249eccfd5245ddb0b6b7575e1a1dfba0ce0ed6fad5bd5bbd4a303897ef5'}],
  inscryption:[
    {url:'https://github.com/VedalAI/neuro-inscryption/releases/download/v1.2.0/NeuroInscryption%2BBepInEx.zip',digest:'ea8b8dc53d34cf2c5d398ce9e4992cf214a23fbb189f3f299d93c99e368db546'}],
  stardew:[
    {url:'https://github.com/Pathoschild/SMAPI/releases/download/4.5.2/SMAPI-4.5.2-installer.zip',digest:'dd01ddca7b566bfe0d3b3d2d03833496abc56c53da976241f2ab443f5484acc4'},
    {url:'https://github.com/mlkgrnt/junimo-bridge/releases/download/v0.4.0/JunimoBridge.zip',digest:'0b1fcc6e90222049088f1bbd0c6c84b69d2cce07d20d742bad6071e0c486550b'}],
  balatro:[
    {url:'https://github.com/ethangreen-dev/lovely-injector/releases/download/v0.10.0/lovely-x86_64-pc-windows-msvc.zip',digest:'7f481f984ab8ee633c90ce18220c88a2da8f93ca86b6c3e3ff70a725c05807ab'},
    {url:'https://codeload.github.com/Steamodded/smods/zip/refs/tags/26.1002.0',digest:'c88e15b869faf0627c5db4caa79ca2c362ae39f2ef4556d7bc52c1182210598b'},
    {url:'https://codeload.github.com/coder/balatrobot/zip/refs/tags/v1.5.2',digest:'7b1352be6b79d3190a3ab7cc0c9a88b3af7d5247a0dc8a8be09252b0ee241d5e'}],
  sts2:[
    {url:'https://codeload.github.com/VedalAI/neuro-sts2/zip/21f9a34cbeaf602a800d1e8609862ef0fdebcf2d',digest:'d5df8f9b6952d71a34f92ad31d5c73c3c67003c5d6ad33619e73f44a03841fcb'}]
}

export async function acquire(a:Asset,request:typeof fetch){
  let url=new URL(a.url)
  const signal=AbortSignal.timeout(120000)
  const limit=48*1024*1024
  for(let i=0;i<5;i++){
    if(url.protocol!=='https:'||url.port||url.username||url.password||
      !['github.com','codeload.github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(url.hostname))throw Error('下载跳转超出 GitHub 白名单')
    const res=await request(url.href,{signal,redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer'})
    if([301,302,303,307,308].includes(res.status)){
      const next=res.headers.get('location')
      await res.body?.cancel()
      if(!next)throw Error('缺少跳转地址')
      url=new URL(next,url)
      continue
    }
    if(res.status!==200||!res.body||Number(res.headers.get('content-length'))>limit){await res.body?.cancel();throw Error('下载失败或文件超限，HTTP '+res.status)}
    const reader=res.body.getReader(),chunks:Buffer[]=[]
    let size=0
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if((size+=value.length)>limit){await reader.cancel();throw Error('下载超限')}
      chunks.push(Buffer.from(value))
    }
    const raw=Buffer.concat(chunks)
    if(hash(raw)!==a.digest)throw Error('SHA-256 不符，未安装')
    return raw
  }
  throw Error('跳转过多')
}

export function safeRelative(name:string){
  if(!name||name.length>240||name.split('/').some(p=>!p||/[. ]$|[\\:*?"<>|\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)))throw Error('安装路径不安全')
  return name
}

// Only the SHA-pinned, single-volume, non-ZIP64 archives above are supported.
export function unpack(raw:Buffer,select=(s:string)=>true){
  const out=new Map<string,Buffer>(),seen=new Set<string>()
  const end=raw.lastIndexOf(Buffer.from('504b0506','hex'))
  if(end<0||end+22>raw.length||end+22+raw.readUInt16LE(end+20)!==raw.length)throw Error('压缩包格式错误')
  const count=raw.readUInt16LE(end+10)
  if(count>3000)throw Error('文件数超限')
  let pos=raw.readUInt32LE(end+16),total=0
  for(let i=0;i<count;i++){
    if(raw.readUInt32LE(pos)!==0x02014b50)throw Error('目录结构错误')
    const n=raw.readUInt16LE(pos+28),method=raw.readUInt16LE(pos+10)
    const packed=raw.readUInt32LE(pos+20),size=raw.readUInt32LE(pos+24),local=raw.readUInt32LE(pos+42)
    const name=raw.toString('utf8',pos+46,pos+46+n)
    if((raw.readUInt32LE(pos+38)>>>28)===10)throw Error('不接受符号链接')
    pos+=46+n+raw.readUInt16LE(pos+30)+raw.readUInt16LE(pos+32)
    if(name.endsWith('/')||!select(name))continue
    safeRelative(name)
    if(seen.has(name.toLowerCase())||(total+=size)>128*1024*1024||size>64*1024*1024||
       raw.readUInt32LE(local)!==0x04034b50||![0,8].includes(method))throw Error('压缩包超限或冲突')
    seen.add(name.toLowerCase())
    const start=local+30+raw.readUInt16LE(local+26)+raw.readUInt16LE(local+28)
    const buf=raw.subarray(start,start+packed)
    const content=method===0?buf:inflateRawSync(buf,{maxOutputLength:size||1})
    if(content.length!==size)throw Error('解压长度异常')
    out.set(name,content)
  }
  return out
}

async function buildSpire(raw:Buffer,dir:string,work:string){
  const dotnet=[path.join(process.env.ProgramFiles||'C:\\Program Files','dotnet','dotnet.exe'),
    path.resolve(__dirname,'../.tools/dotnet9/dotnet.exe')].find(f=>fs.existsSync(f)&&fs.existsSync(path.join(path.dirname(f),'sdk'))&&fs.readdirSync(path.join(path.dirname(f),'sdk'),{withFileTypes:true}).some(x=>x.name.startsWith('9.')))
  if(!dotnet)throw Error('需要安装 .NET 9 SDK 才能编译 neuro-sts2')
  const src=unpack(raw,n=>n.endsWith('.cs')||n.endsWith('/neuro-sts2.json'))
  const target=path.resolve(work,'build')
  fs.mkdirSync(target)
  for(const [file,data] of src){
    const dest=path.join(target,file.slice(file.indexOf('/')+1))
    fs.mkdirSync(path.dirname(dest),{recursive:true})
    fs.writeFileSync(dest,data,{flag:'wx'})
  }
  // Never execute the upstream project, targets, scripts or post-build copy.
  for(const name of ['sts2','GodotSharp','0Harmony'])fs.copyFileSync(path.join(dir,'data_sts2_windows_x86_64',name+'.dll'),path.join(target,name+'.dll'))
  fs.writeFileSync(path.join(target,'neuro-sts2.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net9.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable><RestoreSources>$(MSBuildProjectDirectory)</RestoreSources></PropertyGroup><ItemGroup>'+
    ['sts2','GodotSharp','0Harmony'].map(n=>'<Reference Include="'+n+'"><HintPath>'+n+'.dll</HintPath><Private>false</Private></Reference>').join('')+'</ItemGroup></Project>')
  try{
    await promisify(execFile)(dotnet,['build','neuro-sts2.csproj','--nologo','--disable-build-servers','-p:ImportDirectoryBuildProps=false','-p:ImportDirectoryBuildTargets=false','-p:NuGetAudit=false','-o','result'],
      {cwd:target,timeout:90000,windowsHide:true,env:{DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'true',DOTNET_GENERATE_ASPNET_CERTIFICATE:'false',DOTNET_NOLOGO:'1',ProgramFiles:process.env.ProgramFiles,'ProgramFiles(x86)':process.env['ProgramFiles(x86)'],ProgramData:process.env.ProgramData,windir:process.env.windir,SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:target,TMP:target,
        DOTNET_CLI_HOME:target,DOTNET_CLI_TELEMETRY_OPTOUT:'1',APPDATA:target,LOCALAPPDATA:target,USERPROFILE:target}})
  }catch{throw Error('neuro-sts2 编译失败，请检查 SDK 9 和游戏版本')}
  return new Map([['mods/neuro-sts2.dll',fs.readFileSync(path.join(target,'result/neuro-sts2.dll'))],
    ['mods/neuro-sts2.json',fs.readFileSync(path.join(target,'neuro-sts2.json'))]])
}

export async function prepare(id:string,raw:Buffer[],dir:string,work:string){
  if(!Object.hasOwn(recipes,id)||raw.length!==recipes[id].length||raw.some((b,i)=>hash(b)!==recipes[id][i].digest))throw Error('安装配方验证失败')
  if(id==='steam-646570')return new Map([['mods/CommunicationMod.jar',raw[0]]])
  if(id==='steam-105600'){
    const files=new Map<string,Buffer>()
    for(const [name,data] of unpack(raw[0],s=>/\.(cs|png|hjson|txt)$/.test(s))){
      files.set('NeuroCompanion/'+name.slice(name.indexOf('/')+1),data)
    }
    if(!files.has('NeuroCompanion/build.txt'))throw Error('缺少模组描述')
    return files
  }
  if(id==='sts2')return buildSpire(raw[0],dir,work)
  if(id==='inscryption')return unpack(raw[0])
  if(id==='stardew'){
    const [inner]=unpack(raw[0],s=>s.endsWith('/internal/windows/install.dat')).values()
    const files=unpack(inner)
    if(files.get('steam_appid.txt')?.toString()!=='413150') throw Error('SMAPI 应用编号不符')
    files.set('StardewModdingAPI.deps.json',fs.readFileSync(path.join(dir,'Stardew Valley.deps.json')))
    for(const [n,b] of unpack(raw[1]))files.set('Mods/'+n,b)
    return files
  }
  const files=unpack(raw[0])
  for(const [n,b] of unpack(raw[1],s=>!s.includes('/.')))files.set('@mods/smods/'+n.slice(n.indexOf('/')+1),b)
  for(const [n,b] of unpack(raw[2],s=>s.endsWith('.lua')||s.endsWith('/balatrobot.json')||s.endsWith('/LICENSE')))files.set('@mods/balatrobot/'+n.slice(n.indexOf('/')+1),b)
  return files
}
