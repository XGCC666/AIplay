import fs from 'node:fs/promises'
import path from 'node:path'
import type { GameRecord } from './games'

type Source = Pick<GameRecord,'id'|'detected'|'steamAppId'|'exePath'>
type GameArt = { icon:string, cover:string }
type Images = {
  decode:(bytes:Buffer)=>Electron.NativeImage
  fileIcon:(file:string)=>Promise<Electron.NativeImage>
}
const empty:GameArt = Object.freeze({icon:'',cover:''})
const covers = ['library_header_schinese','header_schinese','header','library_header',
  'library_capsule_schinese','library_600x900_schinese','library_600x900','library_capsule']
const sha = /^[a-f0-9]{40}$/i

// Only local drive paths. Walk from the root down so a linked directory is never enumerated.
async function local(file:string, directory=false) {
  const normal=path.normalize(file)
  if(!/^[a-z]:\\/i.test(normal) || /[<>:"|?*\x00-\x1f]/.test(normal.slice(3)) || /(?:^|[\\/])\.\.?([\\/]|$)/.test(file)) return
  let current=normal.slice(0,3)
  for(const part of normal.slice(3).split('\\')) {
    if(!part || /[. ]$|\.asar$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))return
    current=path.join(current,part)
    const stat=await fs.lstat(current)
    if(stat.isSymbolicLink())return
    if(current===normal){
      if(directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink!==1)return
      if(path.relative(normal,await fs.realpath(normal))!=='')return
      return stat
    }
    if(!stat.isDirectory())return
  }
}

// Bound decoded pixels before passing a compressed image to the native decoder.
function allowedSize(b:Buffer) {
  const fits=(w:number,h:number)=>w>0 && h>0 && w<=4096 && h<=4096 && w*h<=6_000_000
  if(b.length<24)return false
  if(b.subarray(0,8).toString('hex')==='89504e470d0a1a0a' && b.toString('ascii',12,16)==='IHDR')
    return fits(b.readUInt32BE(16),b.readUInt32BE(20))
  if(b.readUInt16BE(0)!==0xffd8)return false
  for(let p=2;p+9<b.length && b[p]===255;){
    const marker=b[p+1], length=b.readUInt16BE(p+2)
    if(length<2 || p+length+2>b.length || marker===0xda || marker===0xd9)return false
    if(marker>=0xc0 && marker<=0xc2)return length>=8 && fits(b.readUInt16BE(p+7),b.readUInt16BE(p+5))
    p+=length+2
  }
  return false
}

function thumbnail(image:Electron.NativeImage,icon:boolean) {
  if(image.isEmpty())return ''
  const {width,height}=image.getSize()
  if(!width || !height || (icon && width!==height))return ''
  const edge=icon?64:384
  if(Math.max(width,height)>edge)image=image.resize(width>height?{width:edge}:{height:edge})
  const data=icon?image.toPNG():image.toJPEG(87)
  if(!data.length || data.length>(icon?32768:131072))return ''
  return (icon?'data:image/png;base64,':'data:image/jpeg;base64,')+data.toString('base64')
}

async function loadFile(file:string,icon:boolean,images:Images) {
  const stat=await local(file)
  if(!stat || stat.size<24 || stat.size>(icon?512*1024:4*1024*1024))return ''
  const handle=await fs.open(file,'r')
  try{
    const now=await handle.stat()
    if(!now.isFile() || now.dev!==stat.dev || now.ino!==stat.ino || now.size!==stat.size || now.nlink!==1)return ''
    const data=Buffer.alloc(stat.size)
    const {bytesRead}=await handle.read(data,0,data.length,0)
    return bytesRead===data.length && allowedSize(data)?thumbnail(images.decode(data),icon):''
  }finally{await handle.close()}
}

async function names(dir:string,limit:number) {
  const found:string[]=[]
  try{
    if(await local(dir,true))for await(const item of await fs.opendir(dir)){
      if(item.isDirectory() || item.isFile())found.push(item.name)
      if(found.length>=limit)break
    }
  }catch{ /* optional Steam cache */ }
  return found
}

export class GameArtCache {
  private cache=new Map<string,Promise<GameArt>>()
  private flat=new Map<string,Promise<string[]>>()
  private lanes:Promise<void>[]=Array(3).fill(Promise.resolve())
  private next=0
  constructor(private images:Images){}

  clear(){this.cache.clear();this.flat.clear()}

  get(game:Source|undefined,roots:readonly string[]):Promise<GameArt>{
    if(!game?.detected)return Promise.resolve(empty)
    const key=JSON.stringify([game.id,game.steamAppId,game.exePath,roots])
    let task=this.cache.get(key)
    if(task)this.cache.delete(key)
    else{
      const lane=this.next++%this.lanes.length
      task=this.lanes[lane].then(()=>this.read(game,roots)).catch(()=>empty)
      this.lanes[lane]=task.then(()=>{})
    }
    this.cache.set(key,task)
    if(this.cache.size>96)this.cache.delete(this.cache.keys().next().value!)
    return task
  }

  private async read(game:Source,roots:readonly string[]){
    let {icon,cover}=await this.readSteam(game.steamAppId,roots)
    if(!icon && /\.exe$/i.test(game.exePath)){
      try{
        const stat=await local(game.exePath)
        if(stat && stat.size>0 && stat.size<=1024**3)icon=thumbnail(await this.images.fileIcon(game.exePath),true)
      }catch{ /* keep the Steam cover if the executable is missing or locked */ }
    }
    return {icon,cover}
  }

  // Shell-only: a Steam cache can outlive the installation. Never expose this lookup over IPC.
  async readSteam(id:string|undefined,roots:readonly string[]){
    let icon='',cover=''
    if(id && /^\d{1,10}$/.test(id)){
      const candidates:{file:string,rank:number}[]=[]
      const add=(dir:string,files:string[],prefix='')=>{
        for(const name of files){
          if(!name.startsWith(prefix))continue
          const match=/^([a-z0-9_]+)\.(?:jpe?g|png)$/i.exec(name.slice(prefix.length))
          if(!match)continue
          const base=match[1].toLowerCase()
          const isIcon=sha.test(base)||base==='icon'
          const rank=isIcon?-1:covers.indexOf(base)
          if(isIcon || rank>=0)candidates.push({file:path.join(dir,name),rank})
        }
      }
      for(const root of roots.slice(0,32)){
        const cache=path.join(root,'appcache','librarycache'),dir=path.join(cache,id)
        const items=await names(dir,128)
        add(dir,items)
        for(const hash of items.filter(n=>sha.test(n)).slice(0,16)){
          const child=path.join(dir,hash)
          add(child,await names(child,32))
        }
        if(!this.flat.has(cache))this.flat.set(cache,names(cache,16384))
        add(cache,await this.flat.get(cache)!,id+'_')
      }
      for(const {file,rank} of candidates.sort((a,b)=>a.rank-b.rank)){
        if(rank<0 && !icon)icon=await loadFile(file,true,this.images).catch(()=>'')
        if(rank>=0 && !cover)cover=await loadFile(file,false,this.images).catch(()=>'')
        if(icon && cover)break
      }
    }
    return {icon,cover}
  }
}
