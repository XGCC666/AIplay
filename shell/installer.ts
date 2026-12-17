import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {hash} from './updates'
import {recipes,acquire,prepare,safeRelative} from './recipes'
import {GameRecord,probeGameProcess,discoverSteamLibraries} from './games'

const guidance:Record<string,string>={
  inscryption:'NeuroInscryption 1.2.0 自带 x86 BepInEx 6。插件会自动点击菜单、进入挑战并写 .neuro 分档，中枢暂停无法阻止其内部操作。普通 Steam 启动也会加载模组。已有其他加载器时先检查冲突。',
  balatro:'Lovely 0.10.0 放在游戏根目录，Steamodded 26.1002.0 和 BalatroBot 1.5.2 分别放在用户 Mods 下，检查 12346 端口。',
  stardew:'SMAPI 4.5.2 解包 Windows 文件，并复制游戏依赖清单。JunimoBridge 0.4.0 放入 Mods，须保留 FSharp.Core.dll。用 StardewModdingAPI.exe 启动，本机 localhost:7850 接口无鉴权，其他本机程序也可控制游戏。',
  sts2:'用已安装的 .NET 9 SDK 在临时区编译固定版本源码，引用本机游戏程序集。仅部署 mods/neuro-sts2.dll 和 .json。',
  'steam-105600':'仅部署 v0.2.4.1 源码和资源。请先启动过 tModLoader，部署后手动构建并启用 NeuroCompanion。单独开启 WebSocket 支持。还原仅撤销源文件。',
  'steam-1091500':'NeuroInteractions 需要 RED4ext，核对游戏版本与插件依赖后再启用。未验证直连。',
  'steam-367520':'请先核对空洞骑士模组加载器、上游项目版本和构建依赖，未验证直连。',
  'steam-2835570':'上游仅提供参考源码，需按文档自行构建，未验证成品。',
  'steam-646570':'仅部署 CommunicationMod 1.2.1。需要 ModTheSpire 和 BaseMod，需手动启用和配置外部控制程序，不直接支持 Neuro 协议。',
}
type Item={file:string,before:string,after:string}
type Receipt={folder:string,backup:string,items:Item[]}
type Progress={gameId:string,percent:number,message:string,busy:boolean}
function guard(file:string){
  const full=path.resolve(file)
  for(let p=full;p!==path.dirname(p);p=path.dirname(p)){
    const stat=fs.lstatSync(p,{throwIfNoEntry:false})
    if(stat?.isSymbolicLink() || stat?.isFile() && stat.nlink>1)throw Error('拒绝写入链接或重解析目录')
  }
  return full
}
function target(g:GameRecord,file:string){
  safeRelative(file)
  if(!allowed(g.id,file))throw Error('不在配方允许的文件范围内')
  return guard(file.startsWith('@mods/')?path.join(process.env.APPDATA!,'Balatro/Mods',file.slice(6)):path.join(g.installDir!,file))
}
function allowed(id:string,file:string){
  switch(id){
    case 'steam-105600':return /^NeuroCompanion\/.+\.(cs|png|hjson|txt)$/.test(file)
    case 'steam-646570':return file==='mods/CommunicationMod.jar'
    case 'sts2':return /^mods\/neuro-sts2\.(dll|json)$/.test(file)
    case 'inscryption':return /^(BepInEx\/(plugins\/NeuroInscryption\.dll|core\/[^/]+\.(dll|xml))|changelog\.txt|doorstop_config\.ini|winhttp\.dll)$/.test(file)
    case 'stardew':return file==='steam_appid.txt'||/^(Mods\/(JunimoBridge|SaveBackup|ConsoleCommands)\/|smapi-internal\/|StardewModdingAPI\.(dll|exe|exe\.config|xml|runtimeconfig\.json|deps\.json)$)/.test(file)
    case 'balatro':return /^(winmm\.dll$|@mods\/(smods|balatrobot)\/)/.test(file)
    default:return false
  }
}
function digest(file:string){return fs.existsSync(file)?hash(fs.readFileSync(file)):''}
function backupTree(src:string,dst:string){
  guard(src)
  if(!fs.existsSync(src))return
  const rel=path.relative(src,dst)
  if(!rel||!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))throw Error('备份区与存档目录重叠')
  if(fs.statSync(src).isDirectory()){
    for(const n of fs.readdirSync(src))backupTree(path.join(src,n),path.join(dst,n))
  }else{
    fs.mkdirSync(guard(path.dirname(dst)),{recursive:true})
    fs.copyFileSync(src,dst,fs.constants.COPYFILE_EXCL)
    if(digest(src)!==digest(dst))throw Error('备份比对失败，已阻止安装')
  }
}
function backupSaves(g:GameRecord,backup:string){
  if(g.id==='steam-105600'){
    for(const sub of ['Players','Worlds','tModLoader/Players','tModLoader/Worlds'])
      backupTree(path.resolve(g.installDir!,'../..',sub),path.join(backup,'saves',sub))
  }else if(g.id==='steam-646570'){
    for(const sub of ['saves','preferences','betaPreferences','runs'])
      backupTree(path.join(g.installDir!,sub),path.join(backup,'saves',sub))
  }else if(g.id==='inscryption'){
    for(const n of fs.readdirSync(g.installDir!))if(/\.gwsave|^steam_autocloud\.vdf$/i.test(n))backupTree(path.join(g.installDir!,n),path.join(backup,'saves',n))
  }else{
    const sub=({balatro:'Balatro',sts2:'SlayTheSpire2',stardew:'StardewValley'} as Record<string,string>)[g.id]
    backupTree(path.join(process.env.APPDATA!,sub),path.join(backup,'saves',sub))
  }
  for(const [i,root] of discoverSteamLibraries().entries()){
    const userdata=path.join(root,'userdata')
    if(fs.existsSync(userdata))for(const u of fs.readdirSync(userdata))if(/^\d+$/.test(u))
      for(const app of g.id==='steam-105600'?['105600','1281930']:[g.steamAppId!])
        backupTree(path.join(userdata,u,app),path.join(backup,'steam'+i,u,app))
  }
}
function writeFile(file:string,data:Buffer,before:string){
  fs.mkdirSync(guard(path.dirname(file)),{recursive:true})
  const part=guard(file+'.'+randomUUID()+'.part')
  try{
    fs.writeFileSync(part,data,{flag:'wx'})
    if(digest(guard(file))!==before)throw Error('文件在安装期间发生改变')
    fs.renameSync(part,file)
  }finally{if(fs.existsSync(part))fs.unlinkSync(part)}
}

export function restore(g:GameRecord,dir:string){
  const log=guard(path.join(dir,g.id+'.json'))
  const rec:Receipt=JSON.parse(fs.readFileSync(log,'utf8'))
  if(rec.folder!==g.installDir||!/^[a-f0-9-]{36}$/.test(rec.backup)||!Array.isArray(rec.items))throw Error('备份和游戏目录不匹配')
  const list=rec.items.map(({file,before,after})=>{
    const dest=target(g,file),original=guard(path.join(dir,rec.backup,'original',file)),now=digest(dest)
    if((now!==before&&now!==after)||before&&digest(original)!==before||!/^[a-f0-9]{64}$/.test(after))throw Error('文件已变化，请手动核对备份，未覆盖新内容')
    return {dest,original,before,after}
  })
  for(const {dest,original,before,after} of list.reverse()){
    const now=digest(guard(dest))
    if(now===before)continue
    if(now!==after)throw Error('文件已变化，已保留恢复记录')
    if(before)writeFile(dest,fs.readFileSync(original),after)
    else fs.unlinkSync(dest)
  }
  fs.unlinkSync(log)
}

export function deploy(g:GameRecord,dir:string,backup:string,files:Map<string,Buffer>){
  const rec:Receipt={folder:g.installDir!,backup,items:[]}
  const log=guard(path.join(dir,g.id+'.json'))
  if(fs.existsSync(log))throw Error('已有安装记录，请先还原')
  for(const [file,data] of files){
    const dest=target(g,file),before=digest(dest),after=hash(data)
    if(before===after)continue
    if(before)backupTree(dest,path.join(dir,backup,'original',file))
    rec.items.push({file,before,after})
  }
  if(!rec.items.length)throw Error('文件已全部就绪，未做任何修改')
  fs.writeFileSync(log,JSON.stringify(rec),{flag:'wx'})
  try{
    for(const {file,before,after} of rec.items){
      const dest=target(g,file)
      writeFile(dest,files.get(file)!,before)
      if(digest(dest)!==after)throw Error('写后校验失败')
    }
  }catch(e){restore(g,dir);throw e}
}

export class Installer{
  progress:Progress={gameId:'',percent:0,message:'',busy:false}
  private pending?:{id:string,game:string,folder:string,undo:boolean,expires:number}
  private last=0
  private generation=0
  private lastFailure?:{game:string,stage:string}
  private dir:string
  constructor(home:string,private changed:()=>void,private request:typeof fetch,private advise:(info:string)=>Promise<string>){
    this.dir=path.join(home,'installations')
  }
  async plan(g:GameRecord,ai:boolean,undo:boolean){
    if(this.progress.busy)throw Error('请等待当前安装完成')
    this.pending=undefined
    const generation=++this.generation
    const assets=Object.hasOwn(recipes,g.id)?recipes[g.id]:[]
    const executable=!!(assets.length&&g.canInstall&&g.installDir&&g.detected&&(undo?g.canRestore:!g.canRestore))
    const sources=assets.length?assets.map(a=>a.url+'  SHA-256 '+a.digest):g.community?[g.community.url]:[]
    const guide=guidance[g.id]||'请打开上游仓库，核对发行版、游戏版本和依赖。暂不支持自动部署。'
    const notes=[guide]
    const destination=g.installDir+(g.id==='balatro'?' 和 %APPDATA%/Balatro/Mods':'')
    const steps=undo?['校验上次安装记录和所有文件摘要','还原至 '+destination+'，仅移除本次新增且未被修改的文件，保留现有存档']:
      executable?['确认游戏已关闭，备份存档','从列出的公开源下载并核对 SHA-256','备份待替换文件，部署至 '+destination,'逐项核对文件，记录还原信息']:
      ['查看上游安装说明',g.canRestore?'先还原上次安装，再尝试重新安装':'检查游戏路径、版本与依赖，需手动处理']
    if(executable)notes.push('备份目录 '+this.dir+'。'+(undo?'变动文件不会被覆盖，卸载不回退存档。':'遇到同名文件会备份并替换，请用同一数据目录执行还原。'))
    const failedStage=this.lastFailure?.game===g.id?this.lastFailure.stage:undefined
    if(failedStage)notes.push('上次操作中止于：'+failedStage)
    if(ai){
      try{
        const info={repo:g.community?.name,guide,installed:g.detected,modDetected:g.modReady,running:g.running,failedStage,
          hasLoader:g.installDir?['BepInEx','winhttp.dll','winmm.dll','Mods','StardewModdingAPI.exe','Mods/JunimoBridge/FSharp.Core.dll','Mods/JunimoBridge/JunimoBridge.dll','mods/neuro-sts2.dll'].filter(f=>fs.existsSync(path.join(g.installDir!,f))):[]}
        const result=JSON.parse(await this.advise(JSON.stringify(info)))
        if(!Array.isArray(result.steps)||!result.steps.length||!result.steps.every((s:unknown)=>typeof s==='string'))throw Error()
        notes.push('AI 建议（只读，不能添加安装动作）',...result.steps.slice(0,6).map((s:string)=>s.slice(0,200)))
      }catch{notes.push('未能取得有效的模型建议。请核对模型设置，当前使用内置说明。')}
    }
    if(generation!==this.generation||this.progress.busy)throw Error('已有更新的计划，请重新预览')
    const id=randomUUID()
    if(executable)this.pending={id,game:g.id,folder:g.installDir!,undo,expires:Date.now()+300000}
    return {id,title:g.name+(undo?' · 卸载与还原':ai?' · AI 协助安装':' · 安装附属'),sources,steps,notes,executable}
  }
  async execute(id:string,get:(gameId:string)=>GameRecord|undefined){
    const op=this.pending
    if(!op||id!==op.id||op.expires<Date.now()||this.progress.busy)throw Error('请重新预览并确认安装计划')
    this.pending=undefined
    const g=get(op.game)
    if(!g?.canInstall||g.installDir!==op.folder||!g.detected)throw Error('安装路径已变化')
    if(!op.undo&&Date.now()-this.last<5000)throw Error('操作太频繁，请稍等再试')
    const update=(percent:number,message:string,busy=true)=>{this.progress={gameId:g.id,percent,message,busy};this.changed()}
    update(2,'检查游戏进程与目标目录')
    try{
      const check=async()=>{const extra=g.id==='steam-105600'?['Terraria','tModLoader','dotnet']:g.id==='steam-646570'?['SlayTheSpire','java','javaw']:[]
        if(await probeGameProcess({...g,processHints:[...g.processHints,...extra]})!==false)throw Error('请先退出游戏并确认进程已关闭')}
      await check()
      fs.mkdirSync(guard(this.dir),{recursive:true})
      if(op.undo){
        update(40,'核对文件并还原')
        restore(g,this.dir)
      }else{
        if(g.id==='steam-105600' && fs.existsSync(path.join(g.installDir!,'NeuroCompanion'))) {
          if(fs.readdirSync(guard(path.join(g.installDir!,'NeuroCompanion')),{recursive:true,withFileTypes:true}).some(f=>!f.isDirectory()))throw Error('已存在源码，请先手动核对，避免覆盖本地开发内容')
        }
        this.last=Date.now()
        const backup=randomUUID(),folder=path.join(this.dir,backup)
        fs.mkdirSync(folder)
        update(10,'正在备份游戏存档')
        backupSaves(g,folder)
        const assets=recipes[g.id],raw:Buffer[]=[]
        for(const [i,a] of assets.entries()){
          update(20+Math.floor(i*50/assets.length),'下载并校验 '+(i+1)+' / '+assets.length)
          raw.push(await acquire(a,this.request))
        }
        update(72,'准备已验证的安装文件')
        const work=fs.mkdtempSync(path.join(folder,'work-'))
        try{
          const files=await prepare(g.id,raw,g.installDir!,work)
          await check()
          update(90,'备份原文件并部署')
          deploy(g,this.dir,backup,files)
        }finally{await fs.promises.rm(work,{recursive:true,force:true,maxRetries:6,retryDelay:100})}
      }
      this.lastFailure=undefined
      update(100,op.undo?'已还原，保留当前存档':g.id.startsWith('steam-')?guidance[g.id]:'附属已安装，请启动验证连接',false)
    }catch(e){
      // Only the fixed local step label is eligible for model advice, never a path or raw error.
      this.lastFailure={game:g.id,stage:this.progress.message}
      update(0,'操作中止，请检查提示与备份',false);throw e
    }
  }
}
