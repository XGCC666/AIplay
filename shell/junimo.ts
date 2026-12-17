import http from 'node:http'
import WebSocket from 'ws'

// JunimoBridge registers the localhost Host header. Connect only to the numeric loopback address.
export function farmRequest(route:'/status'|'/state'|'/face',direction?:string):Promise<any>{
  return new Promise((resolve,reject)=>{
    const body=direction?JSON.stringify({direction}):''
    const req=http.request({host:'127.0.0.1',port:7850,path:route,method:body?'POST':'GET',
      agent:false,signal:AbortSignal.timeout(4200),
      headers:{Host:'localhost:7850','Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},res=>{
      if(res.statusCode!==200){res.destroy();reject(Error('桥接不可用'));return}
      let size=0
      const chunks:Buffer[]=[]
      res.on('error',reject)
      res.on('data',c=>{if((size+=c.length)>256*1024)res.destroy(Error('响应过长'));else chunks.push(c)})
      res.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString()))}catch(e){reject(e)}})
    })
    req.on('error',reject)
    req.end(body)
  })
}

const directions=['up','right','down','left']
const game='Stardew Valley'
export class JunimoBridge {
  private socket?:WebSocket
  private timer?:NodeJS.Timeout
  private stopped=false
  private signature=''
  private busy=false
  private misses=0
  private revision=0
  constructor(private url:string,private exited:()=>void,private request=farmRequest){}
  start(){void this.poll()}
  stop(){this.stopped=true; clearTimeout(this.timer);this.socket?.close()}
  private lost(){
    if(!this.stopped){this.stop();this.exited()}
  }
  private send(command:string,data?:any){
    if(!this.stopped && this.socket?.readyState===1)this.socket.send(JSON.stringify({command,game,data}))
  }
  private async poll(){
    try{
      if(this.busy || this.stopped)return
      const health=await this.request('/status')
      if(this.stopped)return
      if(health?.server!=='JunimoBridge'||health.ok!==true||health.port!==7850)throw Error()
      if(!this.socket){
        const ws=this.socket=new WebSocket(this.url)
        ws.once('open',()=>this.send('startup'))
        ws.on('message',raw=>{
          try{
            const m=JSON.parse(raw.toString())
            if(m.command==='action')void this.act(m.data)
          }catch{}
        })
        ws.once('error',()=>this.lost())
        ws.once('close',()=>this.lost())
      }
      if(this.socket.readyState!==1)return
      const s=health.worldReady?await this.request('/state'):null
      if(this.stopped||this.busy)return
      this.misses=0
      const p=s?.worldReady?s.player:null
      const text=p?JSON.stringify({revision:this.revision,location:String(s.location?.name||'').slice(0,60),x:p.x,y:p.y,
        health:p.health,stamina:p.stamina,time:s.time?.timeOfDay,facing:directions[p.facingDirection]}):'JunimoBridge 已连接 · 等待手动进入农场'
      if(this.signature===text)return
      this.signature=text
      this.send('actions/unregister',{action_names:['face']})
      this.send('context',{message:text,silent:false})
      if(p){
        this.send('actions/register',{actions:[{name:'face',description:'原地转向，不移动或使用工具',
          schema:{type:'object',properties:{direction:{type:'string',enum:directions}},required:['direction'],additionalProperties:false}}]})
      }
    }catch{if(this.socket && ++this.misses>=3)this.lost()}
    finally{if(!this.stopped)this.timer=setTimeout(()=>void this.poll(),1100)}
  }
  private async act(data:any){
    if(this.stopped||this.busy||!data?.id)return
    this.busy=true
    let attempted=false
    try{
      const direction=JSON.parse(data.data).direction
      if(data.name!=='face'||!directions.includes(direction))throw Error()
      attempted=true
      const r=await this.request('/face',direction)
      if(!r.ok||directions[r.facingDirection]!==direction)throw Error()
      this.send('action/result',{id:data.id,success:true,message:'朝向已更新'})
      this.revision++
      this.signature=''
    }catch{this.send('action/result',{id:data.id,success:false,uncertain:attempted,message:'未确认转向，已停止'})}
    finally{this.busy=false}
  }
}
