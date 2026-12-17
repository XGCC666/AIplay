import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {Desk} from './game'
import {identifyGameId} from './games'
import {WeightStore, Scope, sceneScope, normalizeCardKey} from './weights'
import {PlaybookStore} from './playbooks'
import {atomic} from './updates'

type Entry={id:string;score:number;notes:string;aliases:string[]}
type Action={name:string;description:string}
export type Item={id?:string;builtin?:boolean;gameId:string;title:string;author:string;description:string} & (
  {kind:'guide'; body:{lesson:string;situation:string;weight:number}} |
  {kind:'weights'; body:{scope:Scope;skipThreshold:number;entries:Entry[]}} |
  {kind:'adapter'; body:{game:string;context:string;actions:Action[]}}
)
export class WorkshopError extends Error {}
const fail=(message:string):never=>{throw new WorkshopError(message)}
const scopes={reward:'选牌',combat:'战斗',shop:'商店',all:'通用',unknown:'局面不明'}
const format='aiplay-workshop-v1'
const maxFile=128*1024

function fields(value:any, allowed:string) {
  if(!value || typeof value!=='object' || Array.isArray(value) || Object.getPrototypeOf(value)!==Object.prototype ||
    Object.keys(value).some(key=>!allowed.split(' ').includes(key)))fail('作品含有未支持的字段，请使用 AIplay 投稿格式')
}
function text(value:unknown,limit:number,label:string,empty=false):string {
  if(typeof value!=='string' || !empty && !value.trim() || value.length>limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)) return fail(`${label}格式不对，最多 ${limit} 字`)
  if(/(?:\b(?:Bearer\s+|sk-|gh[pousr]_|github_pat_)[\w.\-/+=]{6,}|(?:api[_ -]?key|access[_ -]?token|密码|密钥)\s*[=:：]\s*\S+|[A-Za-z]:[\\/]|\\\\[^\s\\]+\\|\/(?:Users|home)\/[^\s/]+\/|-----BEGIN .*PRIVATE KEY)/i.test(value))fail('作品中疑似包含凭据或本地路径，请移除后再试')
  return value.trim()
}
function number(value:unknown,min:number,max:number,label:string){
  if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)return fail(`${label}须为 ${min} 到 ${max} 的数值`)
  return value
}
function list(raw:any,max:number,min=1):any[]{
  if(!Array.isArray(raw)||raw.length<min||raw.length>max)return fail(`条目数须在 ${min} 到 ${max} 之间`)
  return raw
}
export function gameKey(raw:string){
  if(typeof raw!=='string'||!/^[-a-z0-9\u4e00-\u9fff]{1,64}$/.test(raw)||identifyGameId(raw)!==raw ||
    /^(?:unknown|con|prn|aux|nul|com\d|lpt\d|constructor|prototype)$/.test(raw))fail('请选择有效的游戏')
  return raw
}
export function checkItem(raw:any):Item {
  fields(raw,'id builtin kind gameId title author description body')
  const base={gameId:gameKey(raw.gameId),title:text(raw.title,48,'标题'),author:text(raw.author??'匿名',32,'作者'),description:text(raw.description??'',180,'简介',true)}
  const b=raw.body
  switch(raw.kind){
    case 'guide':
      fields(b,'lesson situation weight')
      return {...base,kind:'guide',body:{lesson:text(b.lesson,220,'攻略'),situation:text(b.situation??'',40,'适用局面',true),weight:number(b.weight??1.5,0.5,5,'重视程度')}}
    case 'weights': {
      fields(b,'scope skipThreshold entries')
      if(!['all','reward','shop','combat'].includes(b.scope))fail('请选择评分适用的局面')
      const used=new Set<string>()
      const entries=list(b.entries,100).map(e=>{
        fields(e,'id score notes aliases')
        const id=text(e.id,64,'条目名')
        const aliases=list(e.aliases??[],8,0).map(a=>text(a,64,'别名'))
        for(const key of new Set([id,...aliases].map(normalizeCardKey))){
          if(!key || used.has(key))fail('条目名称或别名重复，请合并后重试')
          used.add(key)
        }
        return {id,aliases,score:Math.round(number(e.score,0,100,'评分')),notes:text(e.notes??'',180,'理由',true)}
      })
      return {...base,kind:'weights',body:{scope:b.scope,skipThreshold:number(b.skipThreshold??55,0,100,'跳过阈值'),entries}}
    }
    case 'adapter': {
      fields(b,'game context actions')
      const used=new Set<string>()
      const actions=list(b.actions,24).map(a=>{
        fields(a,'name description')
        const name=text(a.name,48,'动作名')
        if(!/^[a-z][a-z0-9_]*$/i.test(name)||used.has(name)||['constructor','prototype'].includes(name))fail('动作名须唯一，以英文字母开头，只含字母、数字、下划线')
        used.add(name)
        return {name,description:text(a.description,180,'动作说明')}
      })
      return {...base,kind:'adapter',body:{game:text(b.game,90,'游戏名'),context:text(b.context,2400,'局面样例'),actions}}
    }
    default:return fail('请选择攻略、权重或游戏接口')
  }
}

export function packItem(input:unknown){
  const out=JSON.stringify({schema:format,item:checkItem(input)},null,2)
  if(Buffer.byteLength(out)>maxFile)fail('投稿文件太大，请精简到 128 KiB 以内')
  return out
}
export function unpackItem(json:string){
  if(Buffer.byteLength(json)>maxFile)fail('投稿文件超过 128 KiB')
  let data
  try { data=JSON.parse(json.replace(/^\uFEFF/,'')) } catch { return fail('无法读取投稿文件，请检查 JSON') }
  fields(data,'schema item')
  if(data.schema!==format)fail('请使用 AIplay 导出的工坊投稿包')
  return checkItem(data.item)
}
function boundedFile(file:string,max:number){
  const stat=fs.lstatSync(file)
  if(!stat.isFile()||stat.nlink!==1||stat.size>max||path.relative(fs.realpathSync.native(file),file))fail('只接受本机普通文件，请检查文件大小和链接')
  const fd=fs.openSync(file,'r')
  try {
    const now=fs.fstatSync(fd)
    if(now.ino!==stat.ino || now.dev!==stat.dev || now.size!==stat.size || now.nlink!==1)fail('文件已改变，请重新选择')
    const bytes=Buffer.alloc(stat.size+1)
    if(fs.readSync(fd,bytes)!==stat.size)fail('文件不完整，请重新选择')
    return bytes.toString('utf8',0,stat.size)
  }finally{fs.closeSync(fd)}
}
export function importItem(file:string){
  if(!/^[A-Za-z]:\\[^:]+\.json$/i.test(file)||/\.asar\\/i.test(file))fail('请选择本机的 JSON 文件')
  return unpackItem(boundedFile(file,maxFile))
}

export function offlineDraft(mode:'chat'|Item['kind'],gameId:string,input:string){
  const ok={ok:true,offline:true}
  if(mode==='chat')return {...ok,text:'现在是离线整理。切到攻略可整理一句经验；权重可写「选牌：防御 75，打击 35」；接口可写「water: 浇水」。自由聊天需要先配置模型。'}
  const base={kind:mode,author:'我',description:'离线整理 · 待试用',gameId}
  const scene=/^奖励\s*[:：]/.test(input)?'reward':sceneScope(input)
  const result=(title:string,body:object)=>({...ok,draft:checkItem({...base,title,body}),text:'已用本机规则整理，未调用模型。请核对内容，试一手再保存。'})
  if(mode==='guide')return result(input.split(/[，。！？\n]/)[0].slice(0,24)||'我的手记',{lesson:input,situation:scene==='unknown'?'通用':scopes[scene],weight:1.5})
  if(mode==='weights'){
    const entries=[]
    for(const line of input.replace(/^(?:选牌|商店|战斗|通用|奖励)\s*[:：]?\s*/,'').split(/[,，;；。\n、]/)){
      const m=line.trim().match(/^(.{1,64}?)\s*(?:[:：=]|给|打分|\s)\s*(\d{1,3})\s*分?$/)
      if(m)entries.push({id:m[1],score:Number(m[2])})
      else if(line.trim())return {...ok,text:'离线整理需要写出每一项的分数，例如「选牌：防御 75，打击 35」。也可以关闭离线整理，让模型帮你拟分。'}
    }
    return result(`${gameId.slice(0,36)} · ${scopes[scene==='unknown'?'all':scene]}偏好`,{scope:scene==='unknown'?'all':scene,skipThreshold:55,entries})
  }
  const actions=[]
  for(const line of input.split(/[,，;；\n]/)){
    const m=line.trim().match(/^([a-z][\w]{0,47})\s*[:：=]\s*(.+)$/i)
    if(m)actions.push({name:m[1],description:m[2]})
  }
  if(!actions.length)actions.push({name:'observe',description:'只观察样例，不改变游戏'})
  return result(`${gameId} · 接口演练`.slice(0,48),{game:gameId,context:input,actions})
}

function packets(body:Extract<Item,{kind:'adapter'}>['body'],scene=''){
  const game=body.game
  return [ {game,command:'startup',rehearsal:true}, {game,command:'context',data:{message:scene||body.context,silent:true}},
    {game,command:'actions/register',data:{actions:body.actions.map(a=>({...a,schema:{type:'object',properties:{},additionalProperties:false}}))}},
    {game,command:'actions/unregister',data:{action_names:body.actions.map(a=>a.name)}} ]
}
export function adapterSource(input:unknown){
  const item=checkItem(input)
  if(item.kind!=='adapter')return fail('请选择接口作品')
  const payload=Buffer.from(JSON.stringify(packets(item.body))).toString('base64')
  return `// AIplay • Node.js 24 • node demo.cjs [local-port]. Replay only; no game actions.
'use strict'
const port = Number(process.argv[2] || 8000)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid local port')
const [hello, context, register, unregister] = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'))
const socket = new WebSocket('ws://127.0.0.1:' + port)
const watchdog = setTimeout(() => socket.close(), 15000)
const send = packet => socket.send(JSON.stringify(packet))
socket.onopen = () => {
  ;[hello, context, register].forEach(send)
  console.log('AIplay: replay only, no action will run. Disconnecting in 8s.')
  setTimeout(() => { if (socket.readyState === 1) { send(unregister); socket.close() } }, 8000).unref()
}
socket.onmessage = event => {
  let msg
  try { msg = JSON.parse(event.data) } catch { return }
  if (msg.command === 'action' && typeof msg.data?.id === 'string')
    send({game:hello.game,command:'action/result',data:{id:msg.data.id,success:false,message:'Replay only'}})
}
socket.onerror = () => { console.error('Start AIplay and check the local port.'); process.exitCode = 1 }
socket.onclose = () => clearTimeout(watchdog)
`
}

export function tryItem(input:unknown,scene=''){
  const item=checkItem(input)
  const sample=text(scene,3000,'试用局面',true)
  if(item.kind==='guide'){
    const {lesson,situation,weight}=item.body
    const relevant=!sample || !situation || situation.includes('通用') || sample.includes(situation) || sceneScope(sample)!=='unknown' && sceneScope(sample)===sceneScope(situation)
    return [relevant?`适用提示 · ${situation||'通用'} · 重视程度 ${weight}`:'这条攻略可能不适用于当前局面，请核对：'+situation,lesson,'只预览，不会修改攻略本或发送动作。']
  }
  if(item.kind==='weights'){
    const {scope,entries,skipThreshold}=item.body
    const current=sample?sceneScope(sample):scope
    const mismatch=scope!=='all' && current!==scope
    const results=entries.filter(e=>!sample || [e.id,...e.aliases].some(id=>normalizeCardKey(sample).includes(normalizeCardKey(id)))).sort((a,b)=>b.score-a.score)
    const lines=[`适用：${scopes[scope]} · 当前：${scopes[current]} · 阈值 ${skipThreshold}`]
    if(mismatch)lines.push('场景不符，本次不套用评分。')
    else if(!results.length)lines.push('没有命中名称或别名，请写出牌名再试。')
    else for(const e of results)lines.push(`${e.id} · ${e.score} 分${e.score<skipThreshold?' · 低于阈值':''}${e.notes?' · '+e.notes:''}`)
    if(scope==='reward')lines.push('反例：战斗里即使打击分低，能斩杀时仍可出牌。选牌偏好不会带进战斗。')
    return lines
  }
  const [start,observe,register,revoke]=packets(item.body,sample)
  const {names,observation,remaining,paused,sent}=Desk.rehearse(start,observe,register,revoke)
  if(names.length!==item.body.actions.length || observation!==(sample||item.body.context))fail('演练未通过：请检查观测和动作名称')
  if(remaining || !paused || sent!==0)fail('演练未通过：无法安全撤销')
  return [`模拟通过 · ${item.body.game}`,`观测：${sample||item.body.context}`,`注册 ${names.length} 项：${names.join('、')}`,'撤销后 0 项 · 保持暂停 · 发送 0 个动作。未连接真实游戏。']
}

export class Workshop {
  private file:string
  private seeds:Item[]
  constructor(home:string,seeds:unknown[]){
    this.file=path.join(home,'workshop-v1.json')
    this.seeds=seeds.map((x,i)=>({...checkItem(x),id:`seed-${i+1}`,builtin:true}))
  }
  private personal():Item[]{
    try {
      const data=JSON.parse(boundedFile(this.file,8*1024*1024))
      if(data.schema!==format)throw Error()
      const ids=new Set<string>()
      return list(data.items,256,0).map(raw=>{
        if(typeof raw.id!=='string'||!/^[a-f0-9-]{36}$/.test(raw.id)||ids.has(raw.id))throw Error()
        ids.add(raw.id)
        return {...checkItem(raw),builtin:false,id:raw.id}
      })
    } catch(e:any){
      if(e.code==='ENOENT')return []
      return fail('个人工坊文件异常，已阻止覆盖，请检查备份')
    }
  }
  list(){return [...this.seeds,...this.personal()]}
  private write(items:Item[]){
    const raw=JSON.stringify({schema:format,items})
    if(items.length>256||Buffer.byteLength(raw)>8*1024*1024)fail('个人工坊已满，请先导出并移除部分作品')
    atomic(this.file,raw)
  }
  save(input:unknown){
    const item=checkItem(input), items=this.personal()
    const key=packItem(item)
    const duplicate=items.find(x=>packItem(x)===key)
    if(duplicate)return duplicate
    const saved={...item,id:randomUUID(),builtin:false}
    this.write([saved,...items])
    return saved
  }
  remove(id:string){
    const items=this.personal()
    if(!items.some(x=>x.id===id))fail('只能移除个人收藏中的作品')
    this.write(items.filter(x=>x.id!==id))
  }
}

export function profileDraft(weights:WeightStore,gameId:string,id:string){
  const p=weights.getProfile(gameKey(gameId),id)
  if(!p || p.kind!=='scoring' || !p.entries.length)return fail('只能将评分表送去改写')
  if(p.entries.length>100)return fail('单份投稿限 100 条，请在工作台另做一份精选评分')
  return checkItem({kind:'weights',gameId,title:p.name.slice(0,48),author:'我',description:'评分摘录 · 仅含名称、别名、分数、备注、适用局面与阈值',
    body:{scope:p.policy.scope||'all',skipThreshold:p.policy.skipThreshold,entries:p.entries.map(({id,aliases,notes,score})=>({id,aliases,notes,score}))}})
}

export function applyItem(input:unknown,books:PlaybookStore,weights:WeightStore){
  const item=checkItem(input)
  const {gameId,title}=item
  if(item.kind==='guide'){
    const book=books.getBook(gameId)
    if(book.readError)fail('攻略本异常，已停止写入')
    if(book.entries.some(e=>e.lesson.trim().toLowerCase()===item.body.lesson.toLowerCase()))return '本地已有相同攻略，保留了原来的设置。'
    books.addEntry(gameId,{title,...item.body,source:'manual'},true)
    return `已收进攻略本：${title}`
  }
  if(item.kind==='weights'){
    const {entries,scope,skipThreshold}=item.body
    if(weights.listSummaries(gameId).some(x=>x.name===title))return fail('本地已有同名权重，请改名后另存，不会覆盖原件')
    weights.createCustomProfile(gameId,{name:title,entries,policy:{scope,skipThreshold,notes:`适用于${scopes[scope]}。仅作为参考，不是操作指令。`}})
    return `已加入权重库：${title} · ${scopes[scope]}`
  }
  return fail('接口需先演练并由作者接入游戏，不能直接写入游戏目录')
}
