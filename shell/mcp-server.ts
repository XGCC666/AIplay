import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { Desk } from './game'
import { PlaybookStore } from './playbooks'
import { GameLibrary, identifyGameId } from './games'
import { WeightStore } from './weights'
import { atomic } from './updates'

export type McpStatus = {
  enabled: boolean
  running: boolean
  url: string
  port: number
  tokenMasked: string
  configPath: string
  bridgeScriptPath: string
  activeControllerSessionId?: string
  clients: Array<{ sessionId: string; name: string; connectedAt: number }>
  error: string
}

type SessionInfo = {
  initialized?: boolean
  sessionId: string
  name: string
  connectedAt: number
  lastSeen: number
}

const SUPPORTED_VERSIONS = ['2025-11-25', '2025-03-26', '2024-11-05']

const TOOLS = [
  {
    name: 'get_game_state',
    description: '获取当前已连接独立游戏的局面快照、合法动作及 Schema、当前模式与暂停状态（只读，不含密钥）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'wait_next_turn',
    description: '等待下一局面版本或新一轮决策请求（最长等待 30 秒，暂停或断开会立即返回）。',
    inputSchema: {
      type: 'object',
      properties: {
        sinceVersion: { type: 'integer', minimum: 0, description: '上次看到的 stateVersion' },
        timeoutMs: { type: 'integer', minimum: 500, maximum: 30000, description: '等待毫秒数，默认 15000' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'propose_action',
    description: '向独立游戏AI中枢提交单步合法动作提案。严格遵守当前三档模式（军师仅展示/半自动待确认/托管自动派发）与急停状态。',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type:'string',description:'游戏连接标识，来自 get_game_state' },
        runId: { type:'string' },
        stateVersion: { type: 'integer', minimum: 0, description: '目标局面版本号，必须匹配当前 stateVersion' },
        actionName: { type: 'string', description: '合法动作名，必须来自 get_game_state.actions' },
        data: { description: '符合该动作 Schema 的参数对象（无参动作可省略）' },
        displayName: { type: 'string', description: '面向玩家的纯中文招式名，如「打出 痛击」' },
        reasoning: { type: 'string', description: '一句简短中文决策理由' },
      },
      required:['sessionId','runId','stateVersion','actionName'],
      additionalProperties: false,
    },
  },
  {
    name: 'submit_turn_plan',
    description: '提交整回合 1~6 步确定性连招计划。中枢每次仅向游戏发送 1 步，遇到抽新牌或局面突变自动作废剩余步骤。',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type:'string',description:'游戏连接标识，来自 get_game_state' },
        runId: { type:'string' },
        stateVersion: { type: 'integer', minimum: 0 },
        reasoning: { type: 'string', description: '本回合整体思路（中文）' },
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: 6,
          items: {
            type: 'object',
            properties: {
              actionName: { type: 'string' },
              data: {},
              displayName: { type: 'string' },
              reasoning: { type: 'string' },
              expectedCardName: { type: 'string' },
            expectedSlotIndex: {type:'integer',minimum:0},
            },
            required: ['actionName'],
          },
        },
      },
      required:['sessionId','runId','stateVersion','steps'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_playbook',
    description: '读取指定游戏（默认当前连接游戏）的反思攻略本条目。',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: { type: 'string', description: '游戏标识，如 sts2 或 balatro；省略则读取当前游戏' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'append_reflection',
    description: '向指定游戏的反思攻略本写入一条有依据的复盘教训（单游戏隔离，绝不串本）。',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: { type: 'string', description: '游戏标识，如 sts2 或 balatro；省略则使用当前游戏' },
        title: { type: 'string', description: '简短标题' },
        lesson: { type: 'string', description: '具体可执行的中文攻略教训' },
        situation: { type: 'string', description: '适用局面，如 选牌阶段 / 战斗 / 商店' },
        evidence: { type: 'string', description: '本局依据' },
        outcome: { type: 'string', enum: ['loss', 'win', 'abandoned', 'manual'], description: '本局结果，loss(未过关)默认权重 2.0 高于 win(通关) 1.0' },
        weight: { type: 'number', minimum: 0.5, maximum: 5.0, description: '可选自定义权重（0.5~5.0）' },
        sessionId:{type:'string'},
        runId:{type:'string'},
        stateVersion:{type:'integer',minimum:0},
      },
      required:['lesson','sessionId','runId','stateVersion'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_games',
    description: '查看中枢已自动检测或手动绑定的游戏列表及就绪状态。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'read_weights',
    description: '读取指定游戏（默认当前游戏）的开源/自定义权重库概况与当前局面匹配到的卡牌评分建议。',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: { type: 'string', description: '游戏标识，如 sts2 或 balatro；省略则使用当前游戏' },
      },
      additionalProperties: false,
    },
  },
]

function maskToken(t: string): string {
  if (!t) return ''
  return t.slice(0, 6) + '••••••••' + t.slice(-4)
}

function safeTokenEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

export class LocalMcpServer {
  private server?: http.Server
  private token = ''
  private port = 18765
  private actualPort = 0
  private enabled = false
  private error = ''
  private sessions = new Map<string, SessionInfo>()
  private configPath: string
  private serviceEpoch=0
  private reaper?: NodeJS.Timeout
  private valid(sid:string) {
    const client=this.sessions.get(sid)
    return !!(this.enabled && client && Date.now()-client.lastSeen < 300000)
  }
  private release(sid:string) {
    this.sessions.delete(sid)
    if(this.desk.controllerId===sid) this.desk.revokeExternalControl()
  }
  private expire() {
    for(const sid of this.sessions.keys()) if(!this.valid(sid)) this.release(sid)
  }
  private revoke() {
    if(this.desk.isExternalBrain) this.desk.revokeExternalControl()
    this.sessions.clear()
  }

  constructor(
    private home: string,
    private bridgeScriptPath: string,
    private desk: Desk,
    private playbooks: PlaybookStore,
    private games: GameLibrary,
    private onChange: () => void,
    private weights?: WeightStore,
    private appVersion = require('../package.json').version
  ) {
    this.configPath = path.join(home, 'mcp-connection.json')
    this.loadOrCreateToken()
  }

  private loadOrCreateToken() {
    if (fs.existsSync(this.configPath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(this.configPath, 'utf8'))
        if (typeof saved.token === 'string' && saved.token.length >= 32) {
          this.token = saved.token
          if (Number.isInteger(saved.port) && saved.port >= 1024 && saved.port <= 65535) {
            this.port = saved.port
          }
          return
        }
      } catch {}
    }
    this.token = randomBytes(24).toString('hex')
    this.persistConnectionFile()
  }

  private persistConnectionFile() {
    const url = this.actualPort ? `http://127.0.0.1:${this.actualPort}/mcp` : `http://127.0.0.1:${this.port}/mcp`
    atomic(
      this.configPath,
      JSON.stringify({ url, port: this.actualPort || this.port, token: this.token, enabled: this.enabled }, null, 2)
    )
  }

  getToken(): string {
    return this.token
  }

  status(): McpStatus {
    return {
      enabled: this.enabled,
      running: !!this.server?.listening,
      url: this.actualPort ? `http://127.0.0.1:${this.actualPort}/mcp` : `http://127.0.0.1:${this.port}/mcp`,
      port: this.actualPort || this.port,
      tokenMasked: maskToken(this.token),
      configPath: this.configPath,
      bridgeScriptPath: this.bridgeScriptPath,
      activeControllerSessionId:this.desk.controllerId,
      clients: [...this.sessions.values()].map(s => ({
        sessionId: s.sessionId,
        name: s.name,
        connectedAt: s.connectedAt,
      })),
      error: this.error,
    }
  }

  rotateToken(): McpStatus {
    this.revoke()
    const previous=this.token
    this.token=randomBytes(24).toString('hex')
    try { this.persistConnectionFile() } catch(e) {this.token=previous;throw e}
    this.onChange()
    return this.status()
  }

  async start(preferredPort?: number): Promise<McpStatus> {
    if (preferredPort !== undefined) {
      if (!Number.isInteger(preferredPort) || preferredPort < 0 || preferredPort > 65535) {
        throw Error('MCP 端口号无效')
      }
      if(this.server?.listening && preferredPort!==this.actualPort && preferredPort!==this.port) throw Error('请先关闭 MCP 再更换端口')
      this.port = preferredPort
    }
    if (this.server?.listening) {
      this.enabled = true
      this.persistConnectionFile()
      this.onChange()
      return this.status()
    }
    const epoch=++this.serviceEpoch
    this.error = ''
    const srv = http.createServer((req, res) => {
      if (srv!==this.server || !this.enabled) {res.writeHead(503);res.end();return}
      this.handleHttp(req, res).catch(err => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: '无法完成本机 MCP 请求' }, id: null }))
        }
      })
    })
    await new Promise<void>((resolve, reject) => {
      srv.on('error', err => {
        this.error = 'MCP 端口监听失败：' + err.message
        reject(err)
      })
      srv.listen(this.port, '127.0.0.1', () => resolve())
    })
    if (epoch!==this.serviceEpoch) {
      await new Promise<void>(resolve=>srv.close(()=>resolve()))
      throw Error('MCP 启动已取消')
    }
    this.server = srv
    this.actualPort = (srv.address() as any).port
    this.enabled = true
    this.reaper=setInterval(()=>this.expire(),15000)
    this.reaper.unref()
    try {this.persistConnectionFile()} catch(e) {
      await this.stop().catch(()=>{})
      throw e
    }
    this.onChange()
    return this.status()
  }

  async stop(): Promise<McpStatus> {
    this.serviceEpoch++
    this.enabled = false
    clearInterval(this.reaper)
    this.revoke()
    if (this.server) {
      const srv=this.server
      this.server = undefined
      this.actualPort = 0
      await new Promise<void>(resolve=>{srv.close(()=>resolve());srv.closeAllConnections()})
    }
    this.persistConnectionFile()
    this.onChange()
    return this.status()
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse) {
    // 1. Strict loopback Host & Origin check (defends against DNS rebinding & browser CSRF)
    const host = String(req.headers.host || '').toLowerCase()
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) {
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Forbidden host' }))
      return
    }
    if (req.headers.origin) {
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Browser cross-origin requests are not allowed' }))
      return
    }

    const url = new URL(req.url || '/', `http://${host}`)
    if (url.pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Not found' }))
      return
    }

    // 2. Bearer Token Auth
    const auth = String(req.headers.authorization || '')
    const m = auth.match(/^Bearer\s+(.+)$/i)
    if (!m || !safeTokenEquals(m[1].trim(), this.token)) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Unauthorized: invalid Bearer token' }))
      return
    }

    if (req.method === 'DELETE') {
      const sid = String(req.headers['mcp-session-id'] || '')
      if(sid){this.release(sid);this.onChange()}
      res.writeHead(204)
      res.end()
      return
    }

    if (req.method === 'GET') {
      // Optional SSE keepalive or method notice per MCP Streamable HTTP
      res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST, DELETE' })
      res.end(JSON.stringify({ error: 'Use POST /mcp for JSON-RPC requests' }))
      return
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Method not allowed' }))
      return
    }

    const body = await new Promise<string>((resolve, reject) => {
      const chunks:Buffer[]=[]
      let size=0
      req.on('data', chunk => {
        size += chunk.length
        if (size > 512 * 1024) {
          reject(Error('Payload too large'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      req.on('error', reject)
    })

    let rpc: any
    try {
      rpc = JSON.parse(body)
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }))
      return
    }

    if(req.socket.localPort!==this.actualPort || !this.enabled || !safeTokenEquals(m[1].trim(),this.token)) {res.writeHead(401);res.end();return}
    const sessionId = String(req.headers['mcp-session-id'] || '')
    const out = await this.handleRpc(rpc, sessionId)
    if(!this.enabled || !safeTokenEquals(m[1].trim(),this.token) || (out.sessionId && !this.valid(out.sessionId))) {
      res.writeHead(401);res.end();return
    }
    if (out.notification) {
      res.writeHead(202)
      res.end()
      return
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8' }
    if (out.sessionId) headers['MCP-Session-Id'] = out.sessionId
    res.writeHead(200, headers)
    res.end(JSON.stringify(out.response))
  }

  private async handleRpc(
    rpc: any,
    incomingSessionId: string
  ): Promise<{ notification?: boolean; sessionId?: string; response?: any }> {
    const id = rpc?.id ?? null
    const method = rpc?.method
    const params = rpc?.params || {}

    this.expire()
    if(method!=='initialize'){
      const session=this.sessions.get(incomingSessionId)
      if(!session) return {response:{jsonrpc:'2.0',id,error:{code:-32001,message:'请重新初始化 MCP 会话'}}}
      if(method==='notifications/initialized') session.initialized=true
      if(!session.initialized && method!=='ping') return {response:{jsonrpc:'2.0',id,error:{code:-32002,message:'会话初始化尚未完成'}}}
      session.lastSeen=Date.now()
      if(method==='notifications/initialized'||(id===null&&String(method).startsWith('notifications/'))) return {notification:true}
      if(id===null) return {notification:true}
    }

    if (method === 'initialize') {
      if(this.sessions.size>=32) throw Error('MCP 会话已满')
      const requested = String(params.protocolVersion || SUPPORTED_VERSIONS[0])
      const version = SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0]
      const sid = randomUUID()
      const clientName = String(params.clientInfo?.name || '外部 MCP 助手').slice(0, 60)
      this.sessions.set(sid, { sessionId: sid, name: clientName, connectedAt: Date.now(), lastSeen: Date.now() })
      this.onChange()
      return {
        sessionId: sid,
        response: {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: version,
            capabilities: { tools: {} },
            serverInfo:{name:'indie-ai-hub',version:this.appVersion},
          },
        },
      }
    }


    if (method === 'ping') {
      return { sessionId: incomingSessionId, response: { jsonrpc: '2.0', id, result: {} } }
    }

    if (method === 'tools/list') {
      return { sessionId: incomingSessionId, response: { jsonrpc: '2.0', id, result: { tools: TOOLS } } }
    }

    if (method === 'tools/call') {
      const toolName = String(params.name || '')
      const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {}
      try {
        const resultObj=await this.executeTool(toolName,args,incomingSessionId)
        if(!this.valid(incomingSessionId)) throw Error('会话已撤销')
        return {
          sessionId: incomingSessionId,
          response: {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(resultObj, null, 2) }],
              isError: false,
            },
          },
        }
      } catch (err: any) {
        return {
          sessionId: incomingSessionId,
          response: {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify({ error: String(err.message || err) }) }],
              isError: true,
            },
          },
        }
      }
    }

    return {
      sessionId: incomingSessionId,
      response: { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } },
    }
  }

  private formatPublicState(s: any) {
    return {
      connected: s.connected,
      game: s.game,
      gameId: s.gameId,
      gameDisplayName: s.gameDisplayName,
      sessionId: s.sessionId,
      runId: s.runId,
      run: s.run,
      stateVersion: s.stateVersion,
      mode: s.mode,
      paused: s.paused,
      pending: !!s.pending,
      mutationNotice: s.mutationNotice || '',
      latestState: s.force?.state || s.context?.at(-1) || '',
      query: s.force?.query || '',
      actions: s.actions,
      lastResult: s.lastResult,
      plan: s.plan,
      sent: s.sent,
      accepted: s.accepted,
      rejected: s.rejected,
    }
  }

  private async executeTool(name:string,args:any,sid:string):Promise<any>{
    const scope={sessionId:args.sessionId,runId:args.runId,stateVersion:args.stateVersion}
    const client={sid,valid:()=>this.valid(sid)&&!!this.sessions.get(sid)?.initialized}
    switch (name) {
      case 'get_game_state':
        return this.formatPublicState(this.desk.state())
      case 'wait_next_turn': {
        const since = Number(args.sinceVersion ?? this.desk.stateVersion)
        const timeout = Number(args.timeoutMs ?? 15000)
        const next = await this.desk.waitForNextTurn(since, timeout)
        return this.formatPublicState(next)
      }
      case 'propose_action':
        return this.desk.submitExternalProposal({
          ...scope,
          actionName: String(args.actionName || ''),
          data: args.data,
          displayName: args.displayName,
          reasoning: args.reasoning,
          source: 'mcp',
        },client)
      case 'submit_turn_plan':
        return this.desk.submitExternalProposal({
          ...scope,
          steps: Array.isArray(args.steps) ? args.steps : [],
          reasoning: args.reasoning,
          source: 'mcp',
        },client)
      case 'read_playbook': {
        const gid = args.gameId ? identifyGameId(String(args.gameId)) : this.desk.gameId || 'sts2'
        return this.playbooks.getBook(gid)
      }
      case 'append_reflection': {
        const gid = args.gameId ? identifyGameId(String(args.gameId)) : this.desk.gameId
        if(!this.desk.isExternalBrain || !client.valid() || sid!==this.desk.controllerId ||
            !this.desk.socket || gid!==this.desk.gameId || args.sessionId!==this.desk.sessionId ||
            args.runId!==this.desk.runId || args.stateVersion!==this.desk.stateVersion)
          throw Error('仅当前牌局的主控助手可以追加复盘')
        const entry = this.playbooks.addEntry(gid, {
          title: args.title || '',
          lesson: args.lesson,
          situation: args.situation || '外部助手复盘',
          evidence: args.evidence || '',
          outcome: args.outcome,
          weight: args.weight,
          runId: args.runId,
          source: 'mcp',
        })
        this.onChange()
        return { ok: true, gameId: gid, entry }
      }
      case 'list_games':
        return { games: this.games.scan() }
      case 'read_weights': {
        const gid = args.gameId ? identifyGameId(String(args.gameId)) : this.desk.gameId || 'sts2'
        if (!this.weights) return { gameId: gid, profiles: [], guidance: null }
        const snap = this.desk.snapshot()
        const stateText = String(snap.force?.state || snap.context.at(-1) || '')
        return {
          gameId: gid,
          profiles: this.weights.listSummaries(gid),
          guidance: this.weights.buildGuidanceForState(gid, stateText, snap.actions),
        }
      }
      default:
        throw Error(`未知 MCP 工具：${name}`)
    }
  }
}
