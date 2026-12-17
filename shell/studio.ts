import {checkItem, gameKey, Item, offlineDraft, WorkshopError} from './workshop'

type Config = {provider:string; baseUrl:string; model:string; enabled:boolean; encrypted?:string; keyBaseUrl?:string}
type Message = {role:'assistant'|'user';content:string}
type Form = {provider:string;baseUrl?:string;apiKey?:string;clearKey?:boolean}
type Prompt = {mode:'chat'|Item['kind']; gameId:string; messages:Message[]; offline?:boolean}

export function modelAddress(form:Form) {
  const local=form.provider==='ollama'
  if (!local && form.provider!=='openai') throw new WorkshopError('请先选择 OpenAI 兼容接口或本机 Ollama')
  const base=String(form.baseUrl || (local?'http://127.0.0.1:11434':'https://api.openai.com/v1')).trim().replace(/\/+$/,'')
  try {
    const url=new URL(base)
    const loop=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    if (base.length>2048 || /[?#\\\s]/.test(base) || url.username || url.password ||
        !(url.protocol==='https:' || (url.protocol==='http:' && loop)) || (local && !loop)) throw Error()
    return base
  } catch { throw new WorkshopError('外部接口需 HTTPS，Ollama 仅限本机地址，请勿在地址里填写凭据') }
}

function endpoint(base:string, local:boolean, listing:boolean) {
  const url=new URL(base)
  if (local) url.pathname=url.pathname.replace(/\/$/,'')+(listing?'/api/tags':'/api/chat')
  else {
    const root=url.pathname==='/'?'/v1':url.pathname.replace(/\/chat\/completions$/,'')
    url.pathname=root+(listing?'/models':'/chat/completions')
  }
  return url
}

async function readJson(res:Response, key:string) {
  const limit=2*1024*1024
  if(!res.ok || !res.body || Number(res.headers.get('content-length'))>limit) {
    await res.body?.cancel()
    const message=res.status===401 || res.status===403?'请检查密钥及模型访问权限':res.status===429?'请求过于频繁，请稍后再试':res.ok?'返回数据过大或为空':'请检查地址或手填模型名称'
    throw new WorkshopError(`接口返回 HTTP ${res.status}，${message}`)
  }
  const chunks:Buffer[]=[]
  let size=0
  for await (const b of res.body as any) {
    if ((size+=b.length)>limit) throw new WorkshopError('模型响应过大，请缩短输入')
    chunks.push(Buffer.from(b))
  }
  try {
    const raw=Buffer.concat(chunks).toString('utf8')
    const data=JSON.parse(raw)
    if (key && key.length>=6 && JSON.stringify(data).includes(key)) throw Error()
    return data
  } catch { throw new WorkshopError('接口返回内容异常，请检查服务地址和兼容格式') }
}

const formats={
  guide:'{"lesson":"具体做法和例外，至多220字","situation":"适用局面，至多40字","weight":1.5}，weight 0.5 到 5',
  weights:'{"entries":[{"id":"牌名","aliases":[],"score":80,"notes":"理由"}],"scope":"reward","skipThreshold":55}，分数0到100，scope只能是reward(选牌)、combat(战斗)、shop(商店)、all(通用)，选牌偏好不要用于战斗',
  adapter:'{"game":"游戏名","context":"一段示例观测","actions":[{"name":"observe","description":"查看局面"}]}，动作名只用英文字母开头的字母数字下划线，最多24项，不写代码或命令，不虚构已连接'
}
function instructions(mode:Prompt['mode'],gameId:string) {
  const base='你是 AIplay 工作台助手。用中文回答。你没有游戏操作、文件或联网权限，不索要凭据。'
  if(mode==='chat')return base+'可以闲聊和讨论游戏。不要声称你看到了没有提供的局面。'
  return `${base} 针对游戏 ${gameId} 整理经验，仅返回 JSON 对象，字段为 text(给创作者的简短说明)、title(1到48字)、description(至多180字)、body。body 格式：${formats[mode]}。信息不足时只返回 {"text":"一个具体追问"}，不要编造数据。`
}

export class Studio {
  private chatTask?:AbortController
  private listTask?:AbortController
  constructor(private settings:()=>Config,private unlock:(cipher:string)=>Promise<string>,private request:typeof fetch=fetch){}

  cancel(all=false){
    this.chatTask?.abort()
    if(all)this.listTask?.abort()
    return {ok:true}
  }

  private async send(form:Form,signal:AbortSignal,messages?:object[]) {
    const listing=!messages, local=form.provider==='ollama', base=modelAddress(form), cfg=this.settings()
    const headers=new Headers({Accept:'application/json'})
    let key=''
    if (!local && !form.clearKey) {
      key=typeof form.apiKey==='string'?form.apiKey.trim():''
      const bound=cfg.keyBaseUrl ?? (cfg.provider==='openai'?cfg.baseUrl:'')
      if (!key && cfg.encrypted && bound===base) key=await this.unlock(cfg.encrypted)
      if(key)headers.set('Authorization','Bearer '+key)
    }
    signal.throwIfAborted()
    if(messages)headers.set('Content-Type','application/json')
    const res=await this.request(endpoint(base,local,listing),{
      signal,headers,method:listing?'GET':'POST',redirect:'error',credentials:'omit',
      body:listing?undefined:JSON.stringify({model:cfg.model,messages,stream:false})
    })
    const data=await readJson(res,key)
    signal.throwIfAborted()
    return data
  }

  private async run(slot:'chatTask'|'listTask', work:(signal:AbortSignal)=>Promise<object>) {
    if(slot==='chatTask' && this[slot] && !this[slot].signal.aborted) throw new WorkshopError('工作台还在回答，可先按停止')
    this[slot]?.abort()
    const controller=this[slot]=new AbortController()
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(slot==='chatTask'?120000:15000)])
    try { return await work(signal) }
    catch(e){
      if(controller.signal.aborted)return {ok:false,canceled:true}
      if(signal.aborted)throw new WorkshopError('模型请求超时，请检查服务后重试')
      if(e instanceof WorkshopError)throw e
      throw new WorkshopError(slot==='listTask'?'无法获取模型列表，请检查地址或手动填写':'连接模型失败，请检查大脑设置')
    } finally { if(this[slot]===controller)this[slot]=undefined }
  }

  list(form:Form){
    return this.run('listTask',async signal=>{
      const json=await this.send(form,signal)
      const local=form.provider==='ollama'
      const rows=local?json?.models:json?.data
      const names=new Set<string>()
      if(Array.isArray(rows))for(const row of rows){
        const id=local?row?.name??row?.model:row?.id
        if(typeof id==='string' && id.trim() && id.length<=128 && !/[\x00-\x1f\x7f]/.test(id))names.add(id.trim())
        if(names.size>=4096)break
      }
      if(!names.size)throw new WorkshopError(local?'Ollama 未列出本机模型，请先准备模型':'此地址没有可用模型列表，可手动填写模型名称')
      return {ok:true,models:[...names].sort()}
    })
  }

  chat(input:Prompt){
    return this.run('chatTask',async signal=>{
      const {mode,offline}=input
      if(!['chat','guide','weights','adapter'].includes(mode) || !Array.isArray(input.messages)) throw new WorkshopError('请选择工作台模式并填写消息')
      const gameId=gameKey(input.gameId || 'sts2')
      const messages=input.messages.slice(-20).map(m=>{
        if(!m || !['user','assistant'].includes(m.role) || typeof m.content!=='string' || !m.content.trim() || m.content.length>16000)throw new WorkshopError('请检查消息内容，单条最多 16000 字')
        return {role:m.role,content:m.content.trim()}
      })
      const last=messages.at(-1)
      if(last?.role!=='user')throw new WorkshopError('请先说说你的想法')
      while(messages.reduce((n,m)=>n+m.content.length,0)>40000)messages.shift()
      if(offline===true)return offlineDraft(mode,gameId,last.content)
      const cfg=this.settings()
      if(!cfg.enabled || !cfg.model || !['openai','ollama'].includes(cfg.provider))throw new WorkshopError('请先保存 OpenAI 或 Ollama 配置，也可以切换到离线整理')
      const data=await this.send({provider:cfg.provider,baseUrl:cfg.baseUrl},signal,[{role:'system',content:instructions(mode,gameId)},...messages])
      const content=cfg.provider==='ollama'?data?.message?.content:data?.choices?.[0]?.message?.content
      if(typeof content!=='string'||!content.trim())throw new WorkshopError('模型没有返回正文，请换一个聊天模型')
      if(mode==='chat')return {ok:true,offline:false,text:content.trim().slice(0,16000)}
      let obj
      try { obj=JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi,'')) }
      catch { throw new WorkshopError('这次回答没有形成草稿，请让模型按指定格式重写') }
      const text=typeof obj?.text==='string' && obj.text.trim()?obj.text.trim().slice(0,4000):''
      if(text && !obj.body && !obj.draft)return {ok:true,offline:false,text}
      const draft=obj?.draft || obj
      const item=checkItem({gameId,kind:mode,author:'我',title:draft?.title,description:draft?.description??'',body:draft?.body})
      return {ok:true,offline:false,text:text || '整理好了一份草稿，先试一手再决定是否采用。',draft:item}
    })
  }
}
