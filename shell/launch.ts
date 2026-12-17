import type { GameRecord } from './games'

const steps = {idle:0,preparing:0,spawning:1,waiting_window:2,embedding:3,connecting:3,ready:4} as const
type Phase=keyof typeof steps | 'error'
export type LaunchProgress={
  active:boolean; gameId:string; gameName:string; phase:Phase; stepIndex:number
  message:string; hint?:string; startedAt:number; updatedAt:number; error?:string; canRetry?:boolean
}
const idle=():LaunchProgress=>({active:false,gameId:'',gameName:'',phase:'idle',stepIndex:0,message:'',startedAt:0,updatedAt:Date.now()})

type Hooks={
  changed:()=>void
  connected:(game:GameRecord)=>boolean
  find:(game:GameRecord)=>Promise<boolean>
  stillOpen:(game:GameRecord,embedded:boolean)=>Promise<boolean>
  embed:(game:GameRecord,reveal:boolean)=>Promise<boolean>
  undock:()=>Promise<void>
  running:(game:GameRecord)=>Promise<boolean|undefined>
  cleanup:(undoEmbed:boolean)=>void
}

export class DisconnectGrace {
  private timer?:NodeJS.Timeout
  constructor(private isBusy:()=>boolean,private currentGame:()=>string,private onExpiry:()=>void) {}
  clear(){clearTimeout(this.timer)}
  schedule(gameId:string,delay:number) {
    if (this.isBusy()) return
    this.clear()
    this.timer=setTimeout(()=>{
      if (!this.isBusy() && (!gameId || this.currentGame()!==gameId)) this.onExpiry()
    },delay)
  }
}

// One operation at a time. A cancelled native request may still settle; it never owns the next launch.
export class LaunchMonitor {
  progress=idle()
  private generation=0
  private deadline?:NodeJS.Timeout
  private timer?:NodeJS.Timeout
  private rebuildDeadline?:NodeJS.Timeout
  private ownedEmbed=false
  private game?:GameRecord
  constructor(private hooks:Hooks, private timeout=60000, private interval=800, private rebuildGrace=4800) {}

  current(id:number) { return this.progress.active && this.generation===id }
  private stop() {
    clearTimeout(this.deadline)
    clearTimeout(this.timer)
    clearTimeout(this.rebuildDeadline)
    this.rebuildDeadline=undefined
    this.generation++
  }
  private set(phase:Phase,message:string,hint?:string) {
    const stepIndex=phase==='error' ? this.progress.stepIndex : steps[phase]
    this.progress={...this.progress,phase,message,hint,stepIndex,updatedAt:Date.now(),
      active:phase!=='ready' && phase!=='error' && phase!=='idle',canRetry:phase==='error',error:phase==='error'?message:undefined}
    this.hooks.changed()
  }
  cancel() {
    const active=this.progress.active
    this.stop()
    this.progress=idle()
    if (active) this.hooks.cleanup(this.ownedEmbed)
    this.ownedEmbed=false
    this.hooks.changed()
    return active
  }
  fail(message:string,hint='请检查游戏安装路径及启动权限，再试一次。') {
    if (!this.progress.active) return
    this.stop()
    this.set('error',message,hint)
    this.hooks.cleanup(this.ownedEmbed)
    this.ownedEmbed=false
  }
  begin(gameId:string,game?:GameRecord) {
    if (this.progress.active) this.cancel()
    const id=++this.generation
    this.game=game
    this.ownedEmbed=false
    this.progress={...idle(),gameId,gameName:game?.name || gameId,startedAt:Date.now()}
    this.set('preparing','正在检查游戏路径和连接')
    this.deadline=setTimeout(()=>{
      if (!this.current(id)) return
      if (this.progress.phase==='connecting') {
        this.fail('游戏窗口已找到，但还没有收到游戏握手', game?.protocol==='balatro-rpc'
          ? '请确认 Lovely 和 BalatroBot 已加载，并检查本机 12346 端口。'
          : '请核对适配模组与中枢监听端口。已运行的 Steam 可能没有继承临时端口。')
      } else if (this.progress.phase==='embedding') this.fail('窗口嵌入超时','请切到窗口化，或关闭自动嵌入后重试。')
      else this.fail('等待游戏启动超时',game?.launchViaSteam?'请查看 Steam 登录、更新或确认窗口，再重试。':'请检查游戏路径和启动弹窗。')
    },this.timeout===60000 && game?.launchViaSteam && !game.running && ['scorchpot','inscryption'].includes(gameId)?240000:this.timeout)
    return id
  }
  spawning(id:number) {
    if (this.current(id)) this.set('spawning',this.game?.running?'正在接入已运行的游戏':this.game?.protocol==='balatro-rpc'?'正在检查小丑牌桥接并启动游戏':this.game?.launchViaSteam?'正在向 Steam 请求启动':'正在启动游戏')
  }
  watch(id:number,game:GameRecord,autoEmbed:boolean,newlyLaunched=false) {
    if (!this.current(id)) return
    this.game=game
    this.set('waiting_window','正在等候游戏窗口',game.launchViaSteam?'如有 Steam 确认窗口，请先处理。':undefined)
    let found=false, seenProcess=!!game.running, misses=0, attempts=0
    let rebuilds=0, reveal=newlyLaunched
    let fallbackHint:string|undefined
    const closed=()=>{
      if(this.current(id)) this.fail('游戏窗口已关闭','请确认游戏仍在运行，窗口重建后可重新接入。')
    }
    const tick=async()=>{
      if(!this.current(id)) return
      try {
        const firstColdWindow=!found && rebuilds===0 && newlyLaunched && autoEmbed && (game.protocol==='balatro-rpc'||game.id==='inscryption'||!!game.windowOnly||game.protocol==='stardew-http')
        if (!found) {
          found=await this.hooks.find(game)
          if(!this.current(id)) return
          if (found) {
            clearTimeout(this.rebuildDeadline)
            this.rebuildDeadline=undefined
            seenProcess=true
            misses=0
            if (autoEmbed) {
              this.ownedEmbed=true
              this.set('embedding','已找到游戏窗口，正在嵌入画框')
              let ok=false
              try { ok=await this.hooks.embed(game,reveal) } catch { /* optional window integration */ }
              if (!this.current(id)) return
              if (ok) reveal=false
              else {
                // Roll back only the window. A healthy bridge may still be starting up.
                this.ownedEmbed=false
                await this.hooks.undock()
                if (!this.current(id)) return
                if (!firstColdWindow) fallbackHint='未能自动嵌框，已改用独立窗口。切到窗口化后可手动嵌入。'
              }
            }
            this.set('connecting',game.windowOnly?'正在核对游戏窗口':'正在等候游戏与中枢握手',fallbackHint)
          }
        }
        // SDL may replace its first HWND while the bridge is already connected.
        if (found) {
          const open=await this.hooks.stillOpen(game,this.ownedEmbed)
          if (!this.current(id)) return
          // A failed cold embed can already be looking at the replacement: the gap may be shorter than rollback.
          if (!open || (firstColdWindow && !this.ownedEmbed)) {
            found=false
            fallbackHint=undefined
            this.rebuildDeadline=setTimeout(closed,this.rebuildGrace)
            const running=await this.hooks.running(game)
            if (!this.current(id)) return
            if (running===false || rebuilds>=2) return closed()
            rebuilds++
            if (this.ownedEmbed) {
              this.ownedEmbed=false
              await this.hooks.undock()
              if (!this.current(id)) return
            }
            this.set('waiting_window',autoEmbed?'正在重新定位游戏画框':'正在重新查找游戏窗口','游戏启动时可能会重建窗口，请稍候。')
            this.timer=setTimeout(tick,this.interval)
            return
          }
          // Give a freshly launched Balatro window one poll to settle, even on an early handshake.
          if (!firstColdWindow && (game.windowOnly || this.hooks.connected(game))) {
            this.stop()
            const embedded=this.ownedEmbed
            this.ownedEmbed=false
            this.set('ready',game.windowOnly?'仅画框 · '+(embedded?'已嵌入':'独立窗口')+'，无 AI 连接':`《${game.name}》已连接，请核对局面后手动恢复`,fallbackHint)
            return
          }
        }
        if (this.rebuildDeadline || attempts++ % 3===0) {
          const running=await this.hooks.running(game)
          if (!this.current(id)) return
          if (running===false && this.rebuildDeadline) return closed()
          if (running) { seenProcess=true; misses=0 }
          if (running===false && seenProcess && ++misses>=2) return this.fail('游戏进程已退出','请先确认游戏能进入主菜单，再检查模组兼容性。')
        }
        if(this.current(id)) this.timer=setTimeout(tick,this.interval)
      } catch {
        if(this.current(id)) this.fail('未能检查游戏窗口','请确认游戏窗口没有被关闭，然后重试。')
      }
    }
    void tick()
  }
}
