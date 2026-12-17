import { WebSocket, WebSocketServer } from 'ws'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import Ajv from 'ajv'
import { identifyGameId, getDisplayGameName } from './games'

export type Mode = 'advisor' | 'semi' | 'auto'

export type PlanStep = {
  stepIndex: number
  actionName: string
  data?: any
  displayName?: string
  reasoning?: string
  expectedCardId?: string
  expectedCardName?: string
  expectedSlotIndex?: number
}

type Brain = {
  propose: (s: any, opts: any) => Promise<any>
  recordGameEvent: (s: string) => void
  compressor: any
  reflectRun?: (summary: any, existing?: any[]) => Promise<any>
}

type CombatFingerprint = {
  round: number | null
  handCards: string[]
  slots: Map<number,string>
  enemyCount: number | null
  phase: 'combat' | 'reward' | 'shop' | 'gameover' | 'other'
  actionNames: string[]
}

type ActivePlanQueue = {
  planId: string
  sessionId: string
  approvedMode: Mode
  totalSteps: number
  completedSteps: number
  remaining: PlanStep[]
  lastStepDispatched: PlanStep | null
  beforeFingerprint: CombatFingerprint | null
  awaitingFreshState: boolean
  provider: string
}

const obj = (v: any) => !!v && typeof v === 'object' && !Array.isArray(v)
const names = (a: any) => Array.isArray(a) && a.every(n => typeof n === 'string' && n.length > 0 && n.length < 160)

function parseCombatFingerprint(snap: { actions: any[]; context: string[]; force: any }): CombatFingerprint {
  const actionNames = (snap.actions || []).map((a: any) => a.name).sort()
  const text = String(snap.force?.state || snap.context?.at(-1) || '')
  const allText=text

  let round: number | null = null
  const rCn = allText.match(/第\s*(\d+)\s*回合/)
  const rEn = allText.match(/round\s+(\d+)/i)
  if (rCn) round = Number(rCn[1])
  else if (rEn) round = Number(rEn[1])

  // Extract hand cards cleanly across MockSpire, STS2, and Balatro
  let handCards: string[] = []
  const slots=new Map<number,string>()
  const playCardDef = (snap.actions || []).find((a: any) => a.name === 'play_card')
  if (Array.isArray(playCardDef?.schema?.properties?.card_id?.enum)) {
    handCards = playCardDef.schema.properties.card_id.enum.map(String)
  } else {
    // MockSpire fallback: 当前手牌:[strike_1, defend_1, ...]
    const mockHand = text.match(/当前手牌:\[([^\]]*)\]/)
    if (mockHand) {
      handCards = mockHand[1].split(',').map(s => s.trim()).filter(Boolean)
    } else if (/##\s*Cards in hand/i.test(text)) {
      // STS2 combat prompt lines like: - `0`: 打击 (Strike) ...
      const section = text.split(/##\s*Cards in hand/i)[1]?.split(/\n##\s/)[0] || ''
      const matches = [...section.matchAll(/^\s*-\s*`(\d+)`\s*:\s*([^\n(（]+)/gm)]
      handCards = matches.map(m => m[2].trim())
      for(const m of matches) slots.set(Number(m[1]),m[2].trim())
    } else if (/当前手牌\s*\(/.test(text)) {
      const m = text.match(/当前手牌[^\n]*\n\s*(.+)/)
      if (m) {
        handCards = m[1].split('|').map(s => s.replace(/^\s*\[\d+\]\s*/, '').trim()).filter(Boolean)
      }
    }
  }

  let enemyCount: number | null = null
  const eEn = allText.match(/There are\s+(\d+)\s+enemies/i)
  const eCn = allText.match(/敌人血量:\s*(\d+)/)
  if (eEn) enemyCount = Number(eEn[1])
  else if (eCn) enemyCount = Number(eCn[1]) > 0 ? 1 : 0

  let phase: CombatFingerprint['phase'] = 'other'
  if (actionNames.includes('play_card') || actionNames.includes('end_turn') || /You are in combat|第\s*\d+\s*回合/.test(allText)) {
    phase = 'combat'
  } else if (actionNames.includes('select_card') || actionNames.includes('skip')) {
    phase = 'reward'
  } else if (actionNames.includes('buy_shop_card') || actionNames.includes('next_round')) {
    phase = 'shop'
  } else if (/^##\s*(Victory|Defeat|Run Over)\b/im.test(allText) || /【小丑牌 · GAME_OVER】|\[GAME_OVER:/i.test(allText)) {
    phase = 'gameover'
  }

  return {round,handCards,slots,enemyCount,phase,actionNames}
}

export type RunLifecycleStatus = 'idle' | 'lobby' | 'active' | 'ended'

export type RunProgress = {
  runId: string
  runIndex: number
  status: RunLifecycleStatus
  gameId: string
  startedAt: number | null
  endedAt: number | null
  outcome: 'win' | 'loss' | 'abandoned' | null
  stageLabel: string
  act: number | null
  floor: number | null
  ante: number | null
  round: number | null
  seed: string
  actionsTaken: number
  meaningfulEvents: number
}

function createEmptyRun(runId: string, gameId = '', runIndex = 0, status: RunLifecycleStatus = 'idle'): RunProgress {
  return {
    runId,
    runIndex,
    status,
    gameId,
    startedAt: status === 'active' ? Date.now() : null,
    endedAt: null,
    outcome: null,
    stageLabel: status === 'lobby' ? '主菜单 / 开局准备' : status === 'active' ? '对局进行中' : '等待开局',
    act: null,
    floor: null,
    ante: null,
    round: null,
    seed: '',
    actionsTaken: 0,
    meaningfulEvents: 0,
  }
}

function detectRunEnd(text: string): { outcome: 'win' | 'loss' | 'abandoned'; summary: string } | null {
  const s = String(text || '')
  if (!s) return null
  // STS2 GameOverHandler format
  if (
    /^##\s*(Victory|Defeat|Run Over)\b/im.test(s) &&
    (/##\s*Run Summary/i.test(s) || /The run (ended|was abandoned)/i.test(s) || /game over screen is open/i.test(s))
  ) {
    if (/was abandoned/i.test(s)) return { outcome: 'abandoned', summary: s.slice(0, 1200) }
    if (/^##\s*Victory\b/im.test(s) || /ended in victory/i.test(s)) return { outcome: 'win', summary: s.slice(0, 1200) }
    if (/^##\s*Defeat\b|ended in defeat/im.test(s)) return { outcome:'loss',summary:s.slice(0,1200) }
    return null
  }
  // Balatro GAME_OVER or Ante 8 victory ROUND_EVAL or bridge implicit run-end
  if(/\[(GAME_OVER|RUN_END):ABANDONED\]/i.test(s)) return {outcome:'abandoned',summary:s.slice(0,1200)}
  if (/\[(GAME_OVER|RUN_END):(WIN|LOSS)\]/i.test(s)) {
    const win=/\[(GAME_OVER|RUN_END):WIN\]/i.test(s)
    return { outcome: win ? 'win' : 'loss', summary: s.slice(0, 1200) }
  }
  // MockSpire explicit test run-end marker
  if (/\[MOCK_GAME_OVER:(WIN|LOSS)\]/i.test(s)) {
    const win = /\[MOCK_GAME_OVER:WIN\]/i.test(s)
    return { outcome: win ? 'win' : 'loss', summary: s.slice(0, 1200) }
  }
  return null
}

function parseRunSignal(gameId: string, text: string, actionNames: string[]) {
  const s = String(text || '')
  const set = new Set(actionNames)
  const explicitStartMatch = s.match(/\[(?:RUN_START|MOCK_RUN_START)(?::([^\]]+))?\]/i)
  const explicitStart = Boolean(explicitStartMatch)
  const explicitEnd = detectRunEnd(s)

  let act: number | null = null
  let floor: number | null = null
  let ante: number | null = null
  let round: number | null = null
  let seed = ''

  const actM = s.match(/\bAct\s*(\d+)/i)
  if (actM) act = Number(actM[1])
  const floorReachedM = s.match(/Floor reached:\s*\*?\*?\s*(\d+)/i) || s.match(/第\s*(\d+)\s*层/)
  const rowM = s.match(/\bRow:\s*(\d+)/i)
  if (floorReachedM) floor = Number(floorReachedM[1])
  else if (rowM) {
    const rowVal = Number(rowM[1])
    floor = act && act > 1 ? (act - 1) * 16 + rowVal + 1 : rowVal + 1
  }

  const anteM = s.match(/底注\s*Ante\s*(\d+)/i)
  if (anteM) ante = Number(anteM[1])

  const seedM = s.match(/种子\s+([A-Za-z0-9_-]{3,32})/) || s.match(/\[RUN_START:balatro:([A-Za-z0-9_-]{3,32})\]/i)
  if (seedM) seed = seedM[1]

  const rCn = s.match(/第\s*(\d+)\s*回合/)
  const rEn = s.match(/currently\s+round\s+(\d+)/i)
  if (rCn) round = Number(rCn[1])
  else if (rEn) round = Number(rEn[1])

  const isBalatro = gameId === 'balatro' || /【小丑牌/.test(s)
  const isSts2 = gameId === 'sts2' || /conquer the Spire|You are on the map|You are in combat/i.test(s)

  let isLobbyNew = false
  let isLobbyContinue = false
  let isInRun = false

  if (isBalatro) {
    isLobbyNew = /【小丑牌 · (MENU|主菜单)】/.test(s) || set.has('start_run')
    isInRun =
      /【小丑牌 · (BLIND_SELECT|SELECTING_HAND|ROUND_EVAL|SHOP|SMODS_BOOSTER_OPENED)】/.test(s) ||
      ['select_blind', 'skip_blind', 'play_cards', 'discard_cards', 'cash_out', 'buy_shop_card', 'next_round', 'pick_pack_card'].some(
        n => set.has(n)
      )
  } else if (isSts2) {
    isLobbyContinue = set.has('continue_run') || /previous run in progress/i.test(s)
    isLobbyNew =
      !isLobbyContinue &&
      (set.has('embark') ||
        set.has('select_character') ||
        set.has('start_run') ||
        /# Select a character and embark/i.test(s))
    isInRun =
      !isLobbyNew &&
      !isLobbyContinue &&
      !explicitEnd &&
      (['play_card', 'end_turn', 'use_potion', 'select_map_node', 'choose_map_node', 'select_card', 'skip', 'buy_card', 'rest', 'smith', 'proceed'].some(
        n => set.has(n)
      ) ||
        /You are in combat|You are on the map|Card Reward|Rewards|Merchant|Rest Site|Treasure Room/i.test(s))
  } else {
    isLobbyNew = set.has('start_run') || set.has('embark')
    isInRun =
      !isLobbyNew &&
      !explicitEnd &&
      (['play_card', 'end_turn', 'play_cards', 'select_blind'].some(n => set.has(n)) || /第\s*\d+\s*回合/.test(s))
  }

  return { explicitStart, explicitEnd, isLobbyNew, isLobbyContinue, isInRun, act, floor, ante, round, seed }
}

function buildStageLabel(run: RunProgress): string {
  if (run.status === 'idle') return '等待开局'
  if (run.status === 'lobby') return '主菜单 / 开局准备'
  if (run.status === 'ended') {
    if (run.outcome === 'win') return '本局已通关'
    if (run.outcome === 'abandoned') return '本局已结束（中途放弃）'
    return '本局未过关'
  }
  if (run.gameId === 'balatro') {
    const parts: string[] = []
    if (run.ante !== null) parts.push(`底注 ${run.ante}`)
    if (run.round !== null) parts.push(`第 ${run.round} 回合`)
    return parts.length ? parts.join(' · ') : '牌局进行中'
  }
  if (run.gameId === 'sts2') {
    const parts: string[] = []
    if (run.act !== null) parts.push(`第 ${run.act} 幕`)
    if (run.floor !== null) parts.push(`第 ${run.floor} 层`)
    if (run.round !== null) parts.push(`战斗第 ${run.round} 回合`)
    return parts.length ? parts.join(' · ') : '爬塔进行中'
  }
  if (run.round !== null) return `第 ${run.round} 回合`
  return '对局进行中'
}

function findUnexpectedNewCards(beforeHand: string[], afterHand: string[], playedCard?: string): string[] {
  const remaining = beforeHand.slice()
  if (playedCard) {
    const idx = remaining.indexOf(playedCard)
    if (idx >= 0) remaining.splice(idx, 1)
  }
  const counts = new Map<string, number>()
  for (const c of remaining) counts.set(c, (counts.get(c) || 0) + 1)
  const unexpected: string[] = []
  for (const c of afterHand) {
    const left = counts.get(c) || 0
    if (left > 0) {
      counts.set(c, left - 1)
    } else {
      unexpected.push(c)
    }
  }
  return unexpected
}

export class Desk extends EventEmitter {
  // Rehearsals have neither a listening socket nor a live brain or disk-backed state.
  static rehearse(start:object,observe:object,register:object,revoke:object){
    const desk=new Desk(()=>({recordGameEvent(){},compressor:null,async propose(){throw Error('演练不允许出招')}}))
    for(const msg of [start,observe,register])desk.receive(msg)
    const names=[...desk.actions.keys()]
    desk.receive(revoke)
    return {names,observation:desk.context.at(-1),remaining:desk.actions.size,paused:desk.paused,sent:desk.sent}
  }
  resolveGameId=identifyGameId
  server?: WebSocketServer
  socket?: WebSocket
  url = ''
  sessionId = ''
  runId = ''
  runIndex = 0
  run: RunProgress = createEmptyRun('')
  stateVersion = 0
  game = ''
  gameId = ''
  gameDisplayName = ''
  actions = new Map<string, any>()
  context: string[] = []
  mode: Mode = 'advisor'
  force: any = null
  proposal: any = null
  pending: any = null
  lastResult: any = null
  brain?: Brain
  paused = false
  busy = false
  error = ''
  mutationNotice = ''
  events: any[] = []
  sent = 0
  accepted = 0
  rejected = 0
  runSent = 0
  runAccepted = 0
  runRejected = 0
  llmCalls = 0
  planHits = 0
  private timer?: NodeJS.Timeout
  private ack?: NodeJS.Timeout
  private heartbeatTimer?: NodeJS.Timeout
  private startupTimer?:NodeJS.Timeout
  private cancelListen?:()=>void
  private socketAlive = true
  private blocked = false
  private abort?: AbortController
  private retry = 0
  private nextForce: any = null
  private manual = false
  private activeTicket = ''
  private activeMock = false
  private rehearsal = false
  private activeQueue: ActivePlanQueue | null = null
  private endedRuns = new Set<string>()
  private runTrace: string[] = []
  private externalMode = false
  private controller?: {sid:string;valid:()=>boolean}
  get controllerId(){return this.controller?.sid}
  private lastStart=''
  private unconfirmedEnd = false
  private waitingState?: string
  private sentState=''
  private releasePending(){
    clearTimeout(this.ack)
    this.pending=this.force=this.nextForce=null
    this.retry=0
    this.waitingState=undefined
    this.sentState=''
    this.clearQueue()
    this.invalidate()
  }
  private waiters: Array<{ since: number; resolve: (snap: any) => void; timer: NodeJS.Timeout }> = []
  lastWeightGuidance: any = null

  constructor(
    public factory: (mock: boolean, signal: AbortSignal, gameId: string) => Brain,
    public timeout = 20000,
    private weightResolver?: (gameId: string, stateText: string, actions: any[]) => any,
    private heartbeatMs = 5000,
    private startupMs = 15000
  ) {
    super()
  }

  setExternalBrainMode(enabled: boolean) {
    const next = Boolean(enabled)
    if (this.externalMode === next) return
    this.controller=undefined
    this.externalMode=next
    this.clearQueue()
    this.invalidate()
    if (this.socket && !this.activeMock) {
      this.paused = true
      this.error = next ? '已切换为外部 MCP 助手接管，点恢复后由外部助手决策' : '已切换为内置大脑，点恢复继续'
    }
    this.note(next ? '已切换至外部 MCP 助手模式' : '已切换至内置大脑模式')
  }

  get isExternalBrain() {
    return this.externalMode && !this.activeMock
  }

  revokeExternalControl(reason = '外部 MCP 助手已断开，已安全暂停') {
    this.controller=undefined
    this.clearQueue()
    this.invalidate()
    if (this.socket && !this.activeMock) {
      this.paused = true
      this.error = reason
    }
    this.note(reason)
    this.flushWaiters()
  }

  listenerStatus() {
    const address=this.server?.address()
    return {listening:!!address,port:address && typeof address==='object'?address.port:0}
  }

  listen(port = 8000): Promise<string> {
    if (this.server) return Promise.reject(Error('游戏端口已在监听'))
    return new Promise((resolve, reject) => {
      const server = this.server = new WebSocketServer({
        host: '127.0.0.1',
        port,
        maxPayload: 512 * 1024,
        perMessageDeflate: false,
        verifyClient: ({ req }: { req: import('node:http').IncomingMessage }) =>
          !req.headers.origin && !this.socket && !this.blocked,
      })
      this.cancelListen=()=>reject(Error('已停止监听'))
      this.server.on('error', err => {
        if(this.server!==server) return
        this.cancelListen=undefined
        if(!server.address()) this.server=undefined
        this.error = err.message
        this.note('监听失败')
        reject(err)
      })
      this.server.once('listening', () => {
        if(this.server!==server) {server.close();reject(Error('已停止监听'));return}
        this.cancelListen=undefined
        const a = server.address() as any
        this.url = 'ws://127.0.0.1:' + a.port
        resolve(this.url)
        this.note('等待游戏接入')
      })
      this.server.on('connection', (ws, req) => {
        if (this.server!==server || this.socket || this.blocked) {
          ws.close(1013)
          return
        }
        this.socket = ws
        this.socketAlive = true
        this.activeMock = !!this.activeTicket && req.url === '/' + this.activeTicket
        this.activeTicket = ''
        this.reset()
        this.startHeartbeat(ws)
        this.startupTimer=setTimeout(()=>{
          if(this.socket===ws && !this.game)this.disconnect()
        },this.startupMs)
        this.note('游戏已连接')
        ws.on('pong', () => {
          if (this.socket === ws) this.socketAlive = true
        })
        ws.on('error', () => ws.terminate())
        ws.on('close', () => {
          if (this.socket === ws) this.disconnect()
        })
        ws.on('message', (raw, binary) => {
          if (binary || this.socket !== ws) return
          try {
            this.receive(JSON.parse(raw.toString()))
          } catch {
            this.note('已忽略异常消息')
          }
        })
      })
    })
  }

  mockUrl() {
    if (this.socket || this.blocked || !this.url) throw Error('请先断开当前游戏')
    this.activeTicket = randomUUID()
    return this.url + '/' + this.activeTicket
  }

  lock(on: boolean) {
    if (on && this.socket) throw Error('请先断开游戏，再切换业务版本')
    this.blocked = on
  }

  private startHeartbeat(ws: WebSocket) {
    clearInterval(this.heartbeatTimer)
    if (this.heartbeatMs <= 0) return
    this.heartbeatTimer = setInterval(() => {
      if (this.socket !== ws) {
        clearInterval(this.heartbeatTimer)
        return
      }
      if (!this.socketAlive) {
        this.disconnect()
        return
      }
      this.socketAlive = false
      try {
        ws.ping()
      } catch {
        this.disconnect()
      }
    }, this.heartbeatMs)
    this.heartbeatTimer.unref?.()
  }

  disconnect() {
    const prevGameId = this.gameId
    const hadSocket = !!this.socket
    clearInterval(this.heartbeatTimer)
    clearTimeout(this.startupTimer)
    this.heartbeatTimer = undefined
    const old = this.socket
    this.socket = undefined
    this.controller=undefined
    this.releasePending()
    this.activeMock = false
    this.activeTicket = ''
    old?.terminate()
    this.reset()
    this.note('连接已关闭')
    if (hadSocket) this.emit('disconnected', { gameId: prevGameId })
    this.flushWaiters()
  }

  stop() {
    this.cancelListen?.()
    this.cancelListen=undefined
    clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = undefined
    const server=this.server
    this.server=undefined
    this.url=''
    this.disconnect()
    server?.close()
  }

  private clearQueue(notice = '') {
    this.activeQueue = null
    if (notice) this.mutationNotice = notice
  }

  private reset() {
    this.rehearsal=false
    this.unconfirmedEnd = false
    this.controller=undefined
    this.lastStart=''
    this.releasePending()
    this.sessionId = randomUUID()
    this.runId = randomUUID()
    this.runIndex = 0
    this.endedRuns.clear()
    this.stateVersion = 0
    this.game = ''
    this.gameId = ''
    this.gameDisplayName = ''
    this.run = createEmptyRun(this.runId, '', 0, 'idle')
    this.mode = 'advisor'
    this.paused = false
    this.pending = this.force = this.nextForce = this.lastResult = null
    this.actions.clear()
    this.context = []
    this.runTrace = []
    this.error = ''
    this.mutationNotice = ''
    this.sent = this.accepted = this.rejected = this.retry = 0
    this.runSent = this.runAccepted = this.runRejected = 0
    this.llmCalls = this.planHits = 0
    this.events = []
    this.brain = undefined
    this.lastWeightGuidance = null
  }

  snapshot() {
    return {
      game: this.game,
      gameId: this.gameId,
      gameDisplayName: this.gameDisplayName || this.game,
      sessionId: this.sessionId,
      runId: this.runId,
      run: { ...this.run },
      stateVersion: this.stateVersion,
      actions: Array.from(this.actions.values()),
      context: this.context.slice(),
      force: this.force,
      timestamp: Date.now(),
    }
  }

  state() {
    const q = this.activeQueue
    return {
      ...this.snapshot(),
      connected: !!this.socket,
      mock: this.activeMock,
      rehearsal:this.rehearsal,
      externalBrain: this.isExternalBrain,
      mode: this.mode,
      paused: this.paused,
      pending: this.pending,
      proposal: this.proposal,
      plan: q
        ? {
            planId: q.planId,
            totalSteps: q.totalSteps,
            completedSteps: q.completedSteps,
            remainingSteps: q.remaining.map(s => ({
              stepIndex: s.stepIndex,
              actionName: s.actionName,
              displayName: s.displayName || s.actionName,
              reasoning: s.reasoning || '',
            })),
            provider: q.provider,
          }
        : null,
      lastResult: this.lastResult,
      error: this.error,
      mutationNotice: this.mutationNotice,
      busy: this.busy,
      url: this.url,
      events: this.events.slice(),
      sent: this.sent,
      accepted: this.accepted,
      rejected: this.rejected,
      runSent: this.runSent,
      runAccepted: this.runAccepted,
      runRejected: this.runRejected,
      llmCalls: this.llmCalls,
      planHits: this.planHits,
      runTraceCount: this.runTrace.length,
      weightGuidance: this.lastWeightGuidance,
      stats: this.brain?.compressor?.getSavingsReport?.() || null,
    }
  }

  getRunTrace() {
    return {
      runId: this.runId,
      runIndex: this.runIndex,
      gameId: this.gameId,
      gameName: this.gameDisplayName || this.game,
      stageLabel: this.run.stageLabel,
      floor: this.run.floor,
      act: this.run.act,
      ante: this.run.ante,
      round: this.run.round,
      trace: this.runTrace.slice(-40),
      accepted: this.runAccepted,
      rejected: this.runRejected,
    }
  }

  note(message: string, id = '') {
    this.events.push({ time: Date.now(), message, id })
    if (this.events.length > 150) this.events.shift()
    this.emit('state', this.state())
  }

  private invalidate() {
    this.stateVersion++
    this.proposal = null
    this.busy = false
    this.manual = false
    clearTimeout(this.timer)
    this.abort?.abort()
  }

  private flushWaiters() {
    const snap = this.state()
    const ready: typeof this.waiters = []
    const keep: typeof this.waiters = []
    for (const w of this.waiters) {
      if (snap.stateVersion > w.since || !snap.connected || snap.paused) ready.push(w)
      else keep.push(w)
    }
    this.waiters = keep
    for (const w of ready) {
      clearTimeout(w.timer)
      w.resolve(snap)
    }
  }

  waitForNextTurn(sinceVersion: number, timeoutMs = 20000): Promise<any> {
    const snap = this.state()
    if (snap.stateVersion > sinceVersion && snap.connected && (snap.force || snap.actions.length > 0)) {
      return Promise.resolve(snap)
    }
    if (!snap.connected || snap.paused) return Promise.resolve(snap)
    if(this.waiters.length>=64) throw Error('等待请求已满，请稍后再试')
    const cap = Math.max(500, Math.min(30000, Number(timeoutMs) || 20000))
    return new Promise(resolve => {
      const entry = {
        since: sinceVersion,
        resolve,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter(x => x !== entry)
          resolve(this.state())
        }, cap),
      }
      this.waiters.push(entry)
    })
  }

  private renewBrain() {
    this.abort = new AbortController()
    this.brain = this.factory(this.activeMock, this.abort.signal, this.gameId)
  }

  refreshBrainPlaybook() {
    if (!this.brain || !this.gameId) return
    try {
      const fresh = this.factory(this.activeMock, new AbortController().signal, this.gameId) as any
      if (Array.isArray(fresh?.compressor?.playbookEntries)) {
        this.brain.compressor?.setPlaybookEntries?.(fresh.compressor.playbookEntries)
      }
    } catch {}
  }

  configure() {
    this.clearQueue()
    this.invalidate()
    this.mode = 'advisor'
    this.paused = !!this.socket
    this.error = this.paused ? '配置已修改，请重新确认后恢复' : ''
    this.brain = undefined
    this.note('设置已保存')
    this.flushWaiters()
  }

  setMode(m: Mode) {
    if (!['auto', 'semi', 'advisor'].includes(m)) throw Error('控制方式无效')
    if (this.mode === m) return
    this.clearQueue()
    this.invalidate()
    this.mode = m
    this.mutationNotice = ''
    this.note('控制方式已切换')
    this.flushWaiters()
    this.schedule()
  }

  pause(why = '已暂停') {
    this.clearQueue()
    this.invalidate()
    this.paused = true
    this.error = why
    this.note(why)
    this.flushWaiters()
  }

  resume() {
    if(this.rehearsal)return this.pause('接口只读演练，不能恢复控制')
    if (this.pending) throw Error('上一动作仍在等待回执')
    if(this.gameId==='stardew' && !this.actions.has('face')){
      this.pause('等你载入农场，中枢已暂停')
      return
    }
    if (this.lastResult?.uncertain && this.waitingState !== undefined) {
      this.pause('正在等待游戏回传局面，请核对后再恢复')
      return
    }
    this.clearQueue()
    this.invalidate()
    this.paused = false
    this.error = ''
    this.mutationNotice = ''
    this.retry = 0
    this.note('已继续')
    this.flushWaiters()
    this.schedule()
  }

  suggest() {
    if(this.pending || this.paused || !this.game || this.waitingState!==undefined) throw Error('请连接并核对新局面后继续')
    this.clearQueue()
    this.invalidate()
    this.mutationNotice = ''
    this.manual = true
    this.schedule()
  }

  private startNewRun(initial?: { seed?: string; act?: number | null; floor?: number | null; ante?: number | null; round?: number | null }, isFreshAfterPrevious = false) {
    this.unconfirmedEnd = false
    const hadPreviousRun = isFreshAfterPrevious || this.runIndex > 0
    this.releasePending()
    this.lastStart=''
    this.runIndex++
    this.runId = randomUUID()
    this.run = createEmptyRun(this.runId, this.gameId, this.runIndex, 'active')
    if (initial?.seed) this.run.seed = initial.seed
    if (initial?.act !== undefined) this.run.act = initial.act
    if (initial?.floor !== undefined) this.run.floor = initial.floor
    if (initial?.ante !== undefined) this.run.ante = initial.ante
    if (initial?.round !== undefined) this.run.round = initial.round
    this.run.stageLabel = buildStageLabel(this.run)

    if (hadPreviousRun) {
      this.clearQueue()
      this.context = []
      this.runTrace = []
      this.lastResult = null
      this.mutationNotice = ''
      this.runSent = 0
      this.runAccepted = 0
      this.runRejected = 0
      this.renewBrain()
      this.note(`新一局开始（第 ${this.runIndex} 局），已重置楼层与牌桌记录`)
    }
    this.emit('run-started', {
      runId: this.runId,
      runIndex: this.runIndex,
      gameId: this.gameId,
      gameName: this.gameDisplayName || this.game,
    })
  }

  private finalizeCurrentRun(outcome: 'win' | 'loss' | 'abandoned', summary: string) {
    if (!this.gameId || this.gameId === 'unknown') return
    if (!this.runId) this.runId = randomUUID()
    if (this.endedRuns.has(this.runId)) return
    this.endedRuns.add(this.runId)
    this.releasePending()
    if (this.runIndex === 0) this.runIndex = 1
    this.run.runId = this.runId
    this.run.runIndex = this.runIndex
    this.run.status = 'ended'
    this.run.outcome = outcome
    this.run.endedAt = Date.now()
    this.run.stageLabel = buildStageLabel(this.run)

    const outcomeLabel = { win: '通关', loss: '战败', abandoned: '中途放弃' }[outcome]
    const fallbackSummary =
      summary ||
      `${this.gameDisplayName || this.game} 第 ${this.runIndex} 局结束（${outcomeLabel}，进度：${this.run.stageLabel}）`

    const payload = {
      runId: this.runId,
      runIndex: this.runIndex,
      gameId: this.gameId || identifyGameId(this.game),
      gameName: this.gameDisplayName || this.game,
      outcome,
      stageLabel: this.run.stageLabel,
      floor: this.run.floor,
      act: this.run.act,
      ante: this.run.ante,
      round: this.run.round,
      actionsTaken: this.run.actionsTaken,
      summary: fallbackSummary.slice(0, 1200),
      trace: this.runTrace.slice(-40),
    }
    this.note(`第 ${this.runIndex} 局${outcomeLabel}，正在自动生成复盘`)
    this.emit('run-ended', payload)
  }

  private processRunLifecycle(text: string) {
    if (!this.game || this.rehearsal) return
    const actionNames = Array.from(this.actions.keys())
    // Registered actions can lag the transition to a new screen.
    const sig=parseRunSignal(this.gameId,text,text?[]:actionNames)
    if(!sig.explicitEnd && /^(?:##\s*Run Over\b|【小丑牌 · GAME_OVER】)/im.test(text)){
      if (this.endedRuns.has(this.runId)) return
      this.unconfirmedEnd = true
      this.releasePending()
      this.pause('结局未明，等待游戏确认')
      return
    }

    // 1. Explicit end marker (Victory / Defeat / Run Over / GAME_OVER / Balatro Ante 8 win)
    if (sig.explicitEnd) {
      if(this.endedRuns.has(this.runId))return
      if (sig.floor !== null) this.run.floor = sig.floor
      if (sig.act !== null) this.run.act = sig.act
      if (sig.ante !== null) this.run.ante = sig.ante
      if (sig.round !== null) this.run.round = sig.round
      this.finalizeCurrentRun(sig.explicitEnd.outcome, sig.explicitEnd.summary)
      return
    }

    const hadSubstantialProgress =
      !this.unconfirmedEnd &&
      this.run.status === 'active' &&
      !this.endedRuns.has(this.runId) &&
      (this.run.meaningfulEvents >= 2 ||
        this.run.actionsTaken >= 1 ||
        (this.run.floor ?? 0) >= 2 ||
        (this.run.ante ?? 0) >= 2 ||
        (this.run.round ?? 0) >= 2)

    // 2. Explicit new run start or seed switch / progress reset while old run was active
    const seedChanged = Boolean(sig.seed && this.run.seed && sig.seed !== this.run.seed)
    const stsReset =
      this.gameId === 'sts2' &&
      this.run.status === 'active' &&
      ((this.run.act ?? 0) > 1 && sig.act === 1 && (sig.floor ?? 99) <= 1)
    const balatroReset =
      this.gameId === 'balatro' &&
      this.run.status === 'active' &&
      ((this.run.ante ?? 0) > 1 && sig.ante === 1 && (sig.round ?? 99) <= 1)

    const marker=text.match(/\[(?:RUN_START|MOCK_RUN_START)(?::[^\]]+)?\]/i)?.[0]||''
    if(marker && marker===this.lastStart && this.run.status!=='lobby' && !seedChanged && !stsReset && !balatroReset) return
    if (sig.explicitStart && this.run.status==='active' && !this.lastStart && !seedChanged && !stsReset && !balatroReset) {
      this.lastStart=marker
      if(sig.seed) this.run.seed=sig.seed
      return
    }
    if (sig.explicitStart || seedChanged || stsReset || balatroReset) {
      if (hadSubstantialProgress) {
        const lastSnap = this.runTrace.slice(-4).join('\n')
        this.finalizeCurrentRun('abandoned', `中途放弃并开启新局（止步 ${this.run.stageLabel}）\n${lastSnap}`)
      }
      this.startNewRun(
        { seed: sig.seed, act: sig.act, floor: sig.floor, ante: sig.ante, round: sig.round },
        this.runIndex > 0
      )
      this.lastStart=marker
      return
    }

    // 3. Returned to Lobby / Character Select / Main Menu (with NO continue_run save)
    if (sig.isLobbyNew) {
      if (hadSubstantialProgress) {
        const lastSnap = this.runTrace.slice(-4).join('\n')
        this.finalizeCurrentRun('abandoned', `本局结束并返回选人/主菜单（止步 ${this.run.stageLabel}）\n${lastSnap}`)
      }
      if (this.run.status !== 'lobby') {
        this.releasePending()
        this.lastStart=''
        this.run.status = 'lobby'
        this.run.act = null
        this.run.floor = null
        this.run.ante = null
        this.run.round = null
        this.run.seed = ''
        this.run.stageLabel = buildStageLabel(this.run)
      }
      return
    }

    if (sig.isLobbyContinue) {
      if (this.run.status === 'idle') {
        this.run.status = 'lobby'
        this.run.stageLabel = '主菜单（有可继续存档）'
      }
      return
    }

    // 4. Entering or continuing an active run
    if (sig.isInRun) {
      if(this.run.status==='ended' && (!text || this.gameId==='balatro')) return
      if (this.run.status !== 'active') {
        this.startNewRun(
          { seed: sig.seed, act: sig.act, floor: sig.floor, ante: sig.ante, round: sig.round },
          this.run.status === 'ended' || this.runIndex > 0
        )
      }
      if (sig.seed && !this.run.seed) this.run.seed = sig.seed
      if (sig.act !== null) this.run.act = sig.act
      if (sig.floor !== null) this.run.floor = sig.floor
      if (sig.ante !== null) this.run.ante = sig.ante
      if (sig.round !== null) {
        this.run.round = sig.round
      } else if (
        this.gameId === 'sts2' &&
        (sig.act !== null || sig.floor !== null || (!actionNames.includes('play_card') && !actionNames.includes('end_turn') && !/You are in combat/i.test(text)))
      ) {
        this.run.round = null
      }
      this.run.meaningfulEvents++
      this.run.stageLabel = buildStageLabel(this.run)
    }
  }

  private receive(m: any) {
    if (!obj(m) || typeof m.game !== 'string' || !m.game.trim() || m.game.length > 180) return
    const d = m.data
    if (m.command === 'startup') {
      clearTimeout(this.startupTimer)
      this.reset()
      this.game = m.game
      this.rehearsal=m.rehearsal===true
      if(this.rehearsal){
        this.gameId='aiplay-rehearsal'
        this.gameDisplayName='接口演练 · '+m.game
        this.pause('只读演练 · 不会发送游戏动作')
        return
      }
      this.gameId = this.activeMock ? identifyGameId(m.game) : this.resolveGameId(m.game)
      this.gameDisplayName = getDisplayGameName(m.game, this.gameId)
      this.run = createEmptyRun(this.runId, this.gameId, 0, 'idle')
      this.renewBrain()
      if (!this.activeMock) {
        this.paused = true
        this.error = '先核对游戏与大脑，点恢复后即可开始建议或托管'
      }
      this.note('游戏就绪：' + this.gameDisplayName)
      this.emit('game-ready', { game: this.game, gameId: this.gameId, mock: this.activeMock })
      this.flushWaiters()
      return
    }
    if (m.game !== this.game || !obj(d)) return
    if(this.rehearsal && !['context','actions/register','actions/unregister'].includes(m.command))return

    switch (m.command) {
      case 'context': {
        if (typeof d.message !== 'string') return
        const msg = d.message.slice(0, 32000)
        // Junimo also unregisters face briefly between ordinary in-world snapshots.
        // Only its explicit menu observation should re-arm the pause on return to title.
        if(this.gameId==='stardew' && msg==='JunimoBridge 已连接 · 等待手动进入农场'){
          this.actions.delete('face')
          this.pause('等你载入农场，中枢已暂停')
        }
        // Junimo publishes observations, not forced turns. A successful turn plus
        // a new snapshot unlocks manual suggestions only, never an automatic send.
        if(this.gameId==='stardew' && !this.pending && !this.force && !this.activeQueue &&
           this.lastResult?.success===true && !this.lastResult.uncertain && this.waitingState!==undefined &&
           msg.startsWith('{"revision":') && msg!==this.waitingState)this.waitingState=undefined
        // Check lifecycle transitions first so new-run reset happens BEFORE recording new run's message
        this.processRunLifecycle(msg)
        // Deduplicate back-to-back identical context messages
        if (this.context.at(-1) !== msg) {
          this.context.push(msg)
          this.context = this.context.slice(-12)
          this.runTrace.push(msg.slice(0, 360))
          if (this.runTrace.length > 80) this.runTrace.shift()
          this.brain?.recordGameEvent(msg)
        }
        break
      }
      case 'actions/register':
        if (!Array.isArray(d.actions) || d.actions.length > 256 || !d.actions.every((a: any) => obj(a) && names([a.name]) && (!a.schema || obj(a.schema)))) return
        for (const a of d.actions) if (this.actions.size < 256 || this.actions.has(a.name)) this.actions.set(a.name, a)
        this.processRunLifecycle('')
        break
      case 'actions/unregister':
        if (!names(d.action_names)) return
        for (const n of d.action_names) this.actions.delete(n)
        if (this.force && !this.force.action_names.some((n: string) => this.actions.has(n))) this.force = null
        break
      case 'actions/force':
        if (!names(d.action_names) || !d.action_names.length || typeof d.query !== 'string' || (d.state != null && typeof d.state !== 'string')) return
        this.processRunLifecycle(d.state || '')
        // An explicit post-timeout snapshot can confirm an unchanged board. It never resumes play.
        const observed=d.state || this.context.at(-1)
        const rechecking = !this.pending && this.paused && this.lastResult?.uncertain && this.waitingState !== undefined
        if (rechecking) {
          if (!d.state?.trim() || !d.action_names.some((name: string) => this.actions.has(name))) return
          this.error = '局面已回传，操作结果仍未确认，请核对后手动恢复'
        } else if ((this.pending || this.waitingState!==undefined) &&
          (!observed || observed===(this.waitingState??this.sentState) || (this.activeQueue && !d.state))) return
        if(this.pending) {
          this.nextForce=d
          this.invalidate()
          return
        }
        this.waitingState=undefined
        this.force=d
        if(this.activeQueue) this.activeQueue.awaitingFreshState=false
        break
      case 'action/result':
        if (!this.pending || d.id !== this.pending.id || typeof d.success !== 'boolean') return
        clearTimeout(this.ack)
        const finishedAction = this.pending
        this.pending = null
        const uncertain=d.uncertain===true || d.status==='uncertain'
        this.lastResult={...d,uncertain,status:uncertain?'uncertain':d.success?'ok':'rejected'}
        if(uncertain){
          this.force=this.nextForce
          this.nextForce=null
          this.waitingState=this.force ? undefined : this.sentState
          this.pause('结果未明，请先核对当前局面，已停止自动重试')
          return
        }
        if (d.success) {
          this.accepted++
          this.runAccepted++
          if (this.run.status === 'active') this.run.actionsTaken++
        } else {
          this.rejected++
          this.runRejected++
        }
        if (d.success && /Abandoned the saved run/i.test(String(d.message || ''))) {
          if (this.run.status === 'active') {
            this.finalizeCurrentRun('abandoned', `中途放弃本局（止步 ${this.run.stageLabel}）`)
          }
        }
        if (d.success && this.run.status!=='active' && (finishedAction?.name==='embark'||/Embarked on the run/i.test(String(d.message||'')))) {
          this.startNewRun({}, this.runIndex > 0)
        }
        if (d.success || this.nextForce) {
          this.force = this.nextForce
          this.nextForce = null
          if (d.success) {
            this.retry=0
            this.waitingState=this.force?undefined:this.sentState
          }
        }
        if (!d.success) {
          this.clearQueue('动作被游戏拒绝，已中止剩余连招并重算')
        } else {
          if (this.lastResult && this.activeQueue?.lastStepDispatched?.actionName === 'end_turn') {
            this.mutationNotice = ''
          }
          if (this.activeQueue) {
            this.activeQueue.completedSteps++
            this.activeQueue.awaitingFreshState=!this.force
            if(!this.activeQueue.remaining.length) this.clearQueue()
          }
        }
        this.invalidate()
        this.note(d.success ? '游戏已接受' : '游戏拒绝动作', d.id)
        if (d.message) {
          this.runTrace.push((d.success ? '[✓] ' : '[✕] ') + String(d.message).slice(0, 200))
          if (this.runTrace.length > 80) this.runTrace.shift()
        }
        if (!d.success && ++this.retry > 2) {
          this.pause('连续拒绝，已暂停')
          return
        }
        if (!d.success && d.message) this.brain?.recordGameEvent(String(d.message).slice(0, 800))
        this.flushWaiters()
        this.schedule()
        return
      default:
        return
    }
    this.invalidate()
    this.note(m.command)
    this.flushWaiters()
    this.schedule()
  }

  private schedule() {
    if(this.waitingState!==undefined)return
    if (this.paused || !this.game || this.pending || (!this.force && !this.manual)) return
    if(this.activeQueue?.awaitingFreshState) return
    if (!Array.from(this.actions.keys()).some(n => !this.force || this.force.action_names.includes(n))) return

    // If an approved multi-step plan has remaining steps and fresh state has arrived, verify & step!
    if (this.activeQueue && !this.activeQueue.awaitingFreshState && this.activeQueue.remaining.length > 0) {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.tryAdvanceQueue(), 45)
      return
    }

    // In external MCP mode, never auto-invoke built-in paid LLM!
    if (this.isExternalBrain) return

    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.decide(), 70)
  }

  private validateStepAgainstCurrent(step: PlanStep): { ok: boolean; reason?: string; data?: any } {
    const a = this.actions.get(step.actionName)
    if (!a || (this.force && !this.force.action_names.includes(a.name))) {
      return { ok: false, reason: `动作 ${step.actionName} 已失效` }
    }
    const arg = step.data
    let valid = false
    try {
      valid =
        !a.schema || !Object.keys(a.schema).length
          ? arg === undefined || (obj(arg) && !Object.keys(arg).length)
          : obj(arg) &&
            !!new Ajv({ strict: false, ownProperties: true, validateFormats: false, addUsedSchema: false }).validate(
              a.schema,
              arg
            )
    } catch {}
    if (!valid) return { ok: false, reason: `动作 ${step.actionName} 参数不再符合当前局面` }
    return { ok: true, data: arg }
  }

  private tryAdvanceQueue() {
    const q = this.activeQueue
    if (!q || this.paused || this.pending || !this.socket || !this.force || q.awaitingFreshState || this.waitingState!==undefined) return
    if(this.isExternalBrain && !this.controller?.valid()){
      this.revokeExternalControl('外部助手会话已过期')
      return
    }
    if (q.sessionId !== this.sessionId || q.approvedMode !== this.mode) {
      this.clearQueue('模式或会话已变化，已作废剩余连招')
      if (!this.isExternalBrain) this.decide()
      return
    }
    if (!q.remaining.length) {
      this.clearQueue()
      if (!this.isExternalBrain) this.decide()
      return
    }

    const snap = this.snapshot()
    const afterFp = parseCombatFingerprint(snap)
    const beforeFp = q.beforeFingerprint
    const last = q.lastStepDispatched
    const nextStep = { ...q.remaining[0] }
    const hasEndTurn = q.remaining.some(s => s.actionName === 'end_turn')

    // 1. Round or phase change guard
    if (beforeFp) {
      if (beforeFp.round !== null && afterFp.round !== null && afterFp.round !== beforeFp.round) {
        this.clearQueue('回合已推进，已清空旧连招')
        this.note(this.mutationNotice)
        if (!this.isExternalBrain) this.decide()
        return
      }
      if (beforeFp.phase !== afterFp.phase && afterFp.phase !== 'combat') {
        this.clearQueue('战斗阶段已变化，已中止剩余连招')
        this.note(this.mutationNotice)
        if (!this.isExternalBrain) this.decide()
        return
      }
      // 2. Enemy count / target change guard (skip abort only if there is literally 1 trivial legal action matching nextStep, e.g. end_turn at 0 energy)
      if (
        beforeFp.enemyCount !== null &&
        afterFp.enemyCount !== null &&
        beforeFp.enemyCount !== afterFp.enemyCount &&
        !(afterFp.actionNames.length === 1 && afterFp.actionNames[0] === nextStep.actionName)
      ) {
        this.clearQueue('敌人目标发生变化，已作废剩余连招重新评估')
        this.note(this.mutationNotice)
        if (!this.isExternalBrain) this.decide()
        return
      }
      // 3. Unexpected new card drawn / generated guard
      if(last?.data?.card_index!==undefined && !afterFp.slots.size && beforeFp.handCards.length>1){
        this.clearQueue('手牌身份不明，停止连招')
        this.note(this.mutationNotice)
        return
      }
      if (beforeFp.handCards.length > 0 || afterFp.handCards.length > 0) {
        const playedCard=last?.data?.card_id ?? beforeFp.slots.get(last?.data?.card_index) ?? last?.expectedCardName
        const unexpected = findUnexpectedNewCards(beforeFp.handCards, afterFp.handCards, playedCard)
        if (unexpected.length > 0) {
          const msg = hasEndTurn
            ? `摸到了新牌（${unexpected.join('、')}），先不结束回合，已重新看牌`
            : `摸到了新牌（${unexpected.join('、')}），已作废剩余连招并重新看牌`
          this.clearQueue(msg)
          this.note(msg)
          if (!this.isExternalBrain) this.decide()
          return
        }
      }
      // 4. Safe index remapping for index-based hand plays (STS2)
      if (nextStep.actionName === 'play_card' && typeof nextStep.data?.card_index === 'number') {
        const expectedName = nextStep.expectedCardName
        if (!expectedName) {
          this.clearQueue('手牌顺序可能变化，已回退单步重新确认')
          this.note(this.mutationNotice)
          if (!this.isExternalBrain) this.decide()
          return
        }
        const indices: number[] = []
        for(const [idx,n] of afterFp.slots) if(n===expectedName) indices.push(idx)
        if (indices.length !== 1) {
          this.clearQueue('手牌存在同名或变动，已回退单步重新计算')
          this.note(this.mutationNotice)
          if (!this.isExternalBrain) this.decide()
          return
        }
        nextStep.data = { ...nextStep.data, card_index: indices[0] }
      }
    }

    // 5. Action still legal and schema-valid
    const check = this.validateStepAgainstCurrent(nextStep)
    if (!check.ok) {
      this.clearQueue(check.reason + '，已重新计算')
      this.note(this.mutationNotice)
      if (!this.isExternalBrain) this.decide()
      return
    }

    // All guards passed! Advance queue without calling LLM again
    q.remaining.shift()
    q.lastStepDispatched = nextStep
    q.beforeFingerprint = afterFp
    this.planHits++
    const stepProposal = {
      proposalId: randomUUID(),
      planId: q.planId,
      sessionId: this.sessionId,
      stateVersion: this.stateVersion,
      actionName: nextStep.actionName,
      displayName: nextStep.displayName || nextStep.actionName,
      data: nextStep.data,
      reasoning: nextStep.reasoning || `执行整回合连招第 ${q.completedSteps + 1}/${q.totalSteps} 步`,
      mode: this.mode,
      provider: q.provider,
      fromPlan: true,
      steps: [nextStep, ...q.remaining],
    }
    this.proposal = stepProposal
    this.note(`连招推进 (${q.completedSteps + 1}/${q.totalSteps})：${stepProposal.displayName}`)
    try { this.dispatchStep(stepProposal.proposalId,true) }
    catch { this.pause('连招授权失效，请重新核对局面') }
  }

  private async decide() {
    if(this.paused || !this.socket || this.isExternalBrain || this.pending || this.waitingState!==undefined || (!this.force && !this.manual)) return
    const v = this.stateVersion
    const sid = this.sessionId
    try {
      if (!this.brain) this.renewBrain()
      this.abort = new AbortController()
      const brain = this.brain as any
      const next = this.factory(this.activeMock, this.abort.signal, this.gameId) as any
      const freshPlaybook = next.compressor?.playbookEntries
      next.compressor = brain.compressor
      if (Array.isArray(freshPlaybook)) next.compressor?.setPlaybookEntries?.(freshPlaybook)
      this.brain = next
      this.busy = true
      this.note('正在思考这一手')
      this.llmCalls++
      const snap = structuredClone(this.snapshot())
      const stateText = String(snap.force?.state || snap.context.at(-1) || '')
      const allowed = snap.force?.action_names
      const legal = Array.isArray(allowed) && allowed.length ? snap.actions.filter(a=>allowed.includes(a.name)) : snap.actions
      const weightGuidance = this.weightResolver?.(this.gameId || 'sts2', stateText, legal) || null
      this.lastWeightGuidance = weightGuidance
      const result = await next.propose(snap, {
        mode: this.mode,
        allowPlan: true,
        weightGuidance,
      })
      if (v !== this.stateVersion || sid !== this.sessionId) return
      this.busy = false
      if (result.status !== 'ok') return this.pause(result.reason || '没有可用提案')
      this.proposal = result.proposal
      this.note('提案就绪')
      if (this.mode === 'auto') {
        this.activateQueueFromProposal(this.proposal, 'auto')
        this.dispatchStep(this.proposal.proposalId, true)
      }
    } catch (e: any) {
      if (v === this.stateVersion && sid === this.sessionId) this.pause(e.message)
    }
  }

  private activateQueueFromProposal(p: any, approvedMode: Mode) {
    const steps: PlanStep[] = Array.isArray(p?.steps) && p.steps.length > 0
      ? p.steps
      : [{ stepIndex: 0, actionName: p.actionName, data: p.data, displayName: p.displayName, reasoning: p.reasoning }]
    if (steps.length <= 1) {
      this.activeQueue = null
      return
    }
    const fp = parseCombatFingerprint(this.snapshot())
    const used=new Set<number>()
    for(const step of steps){
      if(step.actionName==='play_card' && step.data?.card_id!==undefined &&
        steps.filter(x=>x.data?.card_id===step.data.card_id).length>1){
        this.clearQueue('同一张牌重复，仅派发第一步')
        return
      }
      if(step.actionName!=='play_card' || step.data?.card_index===undefined) continue
      const i=step.expectedSlotIndex??step.data.card_index
      const raw=fp.slots.get(i)
      if(i!==step.data.card_index || used.has(i) || !raw || raw!==step.expectedCardName ||
        fp.handCards.filter(n=>n===raw).length!==1){
        this.clearQueue('原始槽位或牌名不明确，仅派发第一步')
        return
      }
      used.add(i)
    }
    this.activeQueue = {
      planId: p.planId || p.proposalId || randomUUID(),
      sessionId: this.sessionId,
      approvedMode,
      totalSteps: steps.length,
      completedSteps: 0,
      remaining: steps.slice(1).map(s => ({ ...s })),
      lastStepDispatched: { ...steps[0] },
      beforeFingerprint: fp,
      awaitingFreshState: false,
      provider: p.provider || 'model',
    }
  }

  /**
   * External MCP agent submits a single action or multi-step turn plan.
   * Always enforced by Desk's unique send gate, stateVersion, mode, and pause rules.
   */
  submitExternalProposal(input: {
    sessionId:string
    runId:string
    stateVersion?: number
    actionName?: string
    data?: any
    displayName?: string
    reasoning?: string
    steps?: Array<{ actionName: string; data?: any; displayName?: string; reasoning?: string; expectedCardName?: string; expectedSlotIndex?:number }>
    source?: string
  },client?:{sid:string;valid:()=>boolean}): { accepted: boolean; dispatched: boolean; status: string; reason?: string; proposalId?: string; stateVersion: number } {
    if (!this.socket || !this.game) {
      return { accepted: false, dispatched: false, status: 'disconnected', reason: '当前没有连接的游戏', stateVersion: this.stateVersion }
    }
    if(!this.isExternalBrain || !client?.sid || !client.valid() || (this.controller && this.controller.sid!==client.sid))
      return {accepted:false,dispatched:false,status:'not_controller',stateVersion:this.stateVersion}
    if (this.paused) {
      return { accepted: false, dispatched: false, status: 'paused', reason: '控制端已暂停，外部助手无法派发动作', stateVersion: this.stateVersion }
    }
    if (this.pending) {
      return { accepted: false, dispatched: false, status: 'pending', reason: '上一动作正在等待游戏回执', stateVersion: this.stateVersion }
    }
    if (input.sessionId!==this.sessionId || input.runId!==this.runId || input.stateVersion!==this.stateVersion || this.waitingState!==undefined || this.activeQueue) {
      return {
        accepted: false,
        dispatched: false,
        status: 'stale',
        reason: `局面版本已变更（提案 v${input.stateVersion} != 当前 v${this.stateVersion}）`,
        stateVersion: this.stateVersion,
      }
    }

    const rawSteps = Array.isArray(input.steps) && input.steps.length
      ? input.steps.slice(0, 6)
      : input.actionName
        ? [{ actionName: input.actionName, data: input.data, displayName: input.displayName, reasoning: input.reasoning }]
        : []

    if (!rawSteps.length) {
      return { accepted: false, dispatched: false, status: 'invalid', reason: '缺少有效动作', stateVersion: this.stateVersion }
    }

    const steps: PlanStep[] = rawSteps.map((s, idx) => ({
      stepIndex: idx,
      actionName: String(s.actionName || ''),
      data: s.data,
      displayName: String(s.displayName || s.actionName || ''),
      reasoning: String(s.reasoning || input.reasoning || ''),
      expectedCardId: typeof s.data?.card_id === 'string' ? s.data.card_id : undefined,
      expectedCardName: s.expectedCardName,
      expectedSlotIndex:s.expectedSlotIndex,
    }))

    const firstCheck = this.validateStepAgainstCurrent(steps[0])
    const first=steps[0]
    if(first.actionName==='play_card' && typeof first.data?.card_index==='number'){
      const slots=parseCombatFingerprint(this.snapshot()).slots
      const name=slots.get(first.data.card_index)
      if((slots.size && !name) || (first.expectedSlotIndex!==undefined && first.expectedSlotIndex!==first.data.card_index) ||
          (first.expectedCardName!==undefined && first.expectedCardName!==name))
        return {accepted:false,dispatched:false,status:'invalid',stateVersion:this.stateVersion}
    }
    if (!firstCheck.ok) {
      return { accepted: false, dispatched: false, status: 'invalid', reason: firstCheck.reason, stateVersion: this.stateVersion }
    }

    this.controller=client
    this.clearQueue()
    const proposal = {
      proposalId: randomUUID(),
      planId: randomUUID(),
      sessionId: this.sessionId,
      stateVersion: this.stateVersion,
      actionName: steps[0].actionName,
      displayName: steps[0].displayName || steps[0].actionName,
      data: firstCheck.data,
      reasoning: String(input.reasoning || steps[0].reasoning || '来自外部 MCP 助手的建议'),
      mode: this.mode,
      provider: input.source || 'mcp',
      attempts: 1,
      steps,
      createdAt: Date.now(),
    }
    this.proposal = proposal
    this.mutationNotice = ''
    this.note(`收到外部助手提案：${proposal.displayName}`)

    if (this.mode === 'advisor') {
      return {
        accepted: true,
        dispatched: false,
        status: 'advisor_only',
        reason: '当前为军师模式，仅展示建议，未向游戏发送动作',
        proposalId: proposal.proposalId,
        stateVersion: this.stateVersion,
      }
    }
    if (this.mode === 'semi') {
      return {
        accepted: true,
        dispatched: false,
        status: 'awaiting_confirm',
        reason: '半自动模式等待用户在界面点击确认',
        proposalId: proposal.proposalId,
        stateVersion: this.stateVersion,
      }
    }
    // auto mode & not paused -> dispatch through unique send gate!
    this.activateQueueFromProposal(proposal, 'auto')
    this.dispatchStep(proposal.proposalId, true)
    return {
      accepted: true,
      dispatched: true,
      status: 'dispatched',
      proposalId: proposal.proposalId,
      stateVersion: this.stateVersion,
    }
  }

  confirm(id: string, scope: 'single' | 'all' = 'single') {
    if (this.mode !== 'semi' || !id) throw Error('需要半自动确认')
    if (!this.proposal || this.proposal.proposalId !== id) throw Error('局面已改变或尚未授权')
    if (scope === 'all') {
      this.activateQueueFromProposal(this.proposal, 'semi')
    } else {
      this.clearQueue()
    }
    this.dispatchStep(id, false)
  }

  private dispatchStep(id?: string, internalApproved = false) {
    if(this.rehearsal)throw Error('演练不可出招')
    const p = this.proposal
    const ws = this.socket
    if (
      (this.isExternalBrain && !this.controller?.valid()) ||
      !p ||
      !ws ||
      ws.readyState !== WebSocket.OPEN ||
      this.paused ||
      this.pending ||
      p.sessionId !== this.sessionId ||
      p.stateVersion !== this.stateVersion ||
      this.mode !== p.mode ||
      !(
        this.mode === 'auto' ||
        (this.mode === 'semi' && (id === p.proposalId || internalApproved))
      )
    ) {
      throw Error('局面已改变或尚未授权')
    }
    const first=p.steps?.[0]
    if(p.actionName==='play_card' && typeof p.data?.card_index==='number'){
      const slots=parseCombatFingerprint(this.snapshot()).slots
      const raw=slots.get(p.data.card_index)
      if((slots.size && !raw) || (first?.expectedCardName && raw!==first.expectedCardName) ||
          (!p.fromPlan && first?.expectedSlotIndex!==undefined && first.expectedSlotIndex!==p.data.card_index)){
        this.pause('手牌身份已变，已阻止发送')
        return
      }
    }
    const check = this.validateStepAgainstCurrent({ stepIndex: 0, actionName: p.actionName, data: p.data })
    if (!check.ok) {
      if (/已失效/.test(check.reason || '')) throw Error('动作已失效')
      this.pause('参数校验失败，已阻止发送')
      return
    }
    const action = {
      id: randomUUID(),
      name: p.actionName,
      data: check.data === undefined ? undefined : JSON.stringify(check.data),
    }
    this.sentState=String(this.force?.state || this.context.at(-1) || '')
    this.pending = { ...action, displayName: p.displayName || p.actionName }
    this.proposal = null
    const uncertain=(message:string)=>{
      if(this.pending?.id!==action.id)return
      clearTimeout(this.ack)
      this.lastResult={id:action.id,success:false,status:'uncertain',uncertain:true,message}
      this.force=this.nextForce
      this.nextForce=null
      this.waitingState=this.force?undefined:this.sentState
      this.pending=null
      this.clearQueue()
      this.pause(message+'，结果未知，请核对局面')
    }
    this.ack=setTimeout(()=>uncertain('回执超时'),this.timeout)
    try {
      ws.send(JSON.stringify({command:'action',data:action}),err=>{if(err) uncertain('连接中断')})
    } catch {
      uncertain('发送异常')
      throw Error('发送异常，已暂停，请核对局面')
    }
    this.sent++
    this.runSent++
    this.note('已发送 ' + (p.displayName || p.actionName), action.id)
  }
}
