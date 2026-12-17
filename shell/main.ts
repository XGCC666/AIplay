import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  safeStorage,
  Menu,
  Tray,
  nativeImage,
  session,
  clipboard,
  desktopCapturer,
  shell,
  net,
  screen,
} from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { Desk } from './game'
import { Updates, atomic, manifest, download, LIMIT, SHELL_API_VERSION } from './updates'
import { GameLibrary, identifyGameId, findSteamExe, matchesGame, probeGameProcess } from './games'
import { DisconnectGrace, LaunchMonitor } from './launch'
import { bootOptions, DesktopPrefs, safeBounds, diagnostics, reveal, requestSignal, keyBinding } from './desktop'
import { WindowDock } from './dock'
import { PlaybookStore } from './playbooks'
import { WeightStore } from './weights'
import { LocalMcpServer } from './mcp-server'
import {modRequest} from './mod-network'
import { Installer } from './installer'
import { selfCheck } from './selfcheck'
import { GameArtCache } from './game-art'
import { Studio, modelAddress } from './studio'
import { Workshop, WorkshopError, tryItem, applyItem, importItem, packItem, adapterSource, profileDraft } from './workshop'
import { seeds } from './seeds'

const options = (() => {
  try {
    return bootOptions(process.argv.slice(1),join(app.getPath('appData'),'IndieAIHub'),app.getPath('temp'),process.env.PORTABLE_EXECUTABLE_DIR || process.cwd())
  } catch {
    console.error('启动参数无效：请检查 --data-dir 和 --ws-port；未使用默认配置。')
    process.exit(2)
  }
})()
const {test,home,isolatedMode,wsPort} = options
if (test) app.disableHardwareAcceleration()
const base = join(__dirname, '..')
fs.mkdirSync(home, { recursive: true })
app.setPath('userData', home)
app.setPath('sessionData',home)
if (isolatedMode) app.setPath('crashDumps',home)
app.setName('AIplay')
const appVersion=app.getVersion()
const desktop = new DesktopPrefs(home)

const cfgPath = join(home, 'preferences.json')
let cfg: any = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  encrypted: '',
  enabled: false,
  source: '',
  fastMode: true,
  planEnabled: true,
  autoDockOnLaunch: true,
  mcpEnabled: false,
  mcpPort: 18765,
}
let cfgDamaged=false
let editingModel=false
let togglingMcp=false
try {
  const loaded = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  if (!loaded || typeof loaded!=='object' || Array.isArray(loaded) ||
      (loaded.encrypted!==undefined && typeof loaded.encrypted!=='string')) throw Error()
  cfg = { ...cfg, ...loaded }
} catch(e:any) { cfgDamaged=e.code!=='ENOENT' }

let closing=false
let win: BrowserWindow
let tray: Tray
let desk: Desk
let updates: Updates
let games: GameLibrary
const art = new GameArtCache({decode:bytes=>nativeImage.createFromBuffer(bytes),fileIcon:file=>app.getFileIcon(file,{size:'large'})})
const workshop=new Workshop(home,seeds)
const studio=new Studio(()=>({...cfg}),async cipher=>(await safeStorage.decryptStringAsync(Buffer.from(cipher,'base64'))).result)
const installer=new Installer(home,push,modRequest,async info=>{
  if(test||!cfg.enabled||!['openai','ollama'].includes(cfg.provider))throw Error()
  return makeBrain(false,AbortSignal.timeout(25000)).callProvider([
    {role:'system',content:'请依据内置上游说明和已识别的组件给出中文安装排错建议，返回 JSON {"steps":["建议"]}。不提供命令、链接或索要密钥，不扩大安装权限。'},
    {role:'user',content:info}
  ])
})
let dock: WindowDock
let playbooks: PlaybookStore
let weights: WeightStore
let mcp: LocalMcpServer
let runtime: any
let mock: any
let switching = false
let ready = false
let failCheck = false
let selectedPlaybookGame = 'sts2'
let bookChosen = false
let weightsChosen = false
let selectedWeightGame = 'sts2'
let toastMessage = cfgDamaged ? '模型配置读取异常，已停止覆盖，请先检查备份' : ''
let bridgeDest = join(home, 'mcp-stdio-bridge.cjs')
const launch = new LaunchMonitor({
  changed:push,
  connected:g=>desk.socket?.readyState===1 && !!desk.game && !desk.state().mock && !desk.state().rehearsal && matchesGame(g,desk.gameId,desk.game),
  find:async g=>!!await dock.findGameWindow(g.processHints),
  stillOpen:async (g,embedded)=>embedded ? dock.hasEmbeddedWindow() : !!await dock.findGameWindow(g.processHints),
  embed:async (g,reveal)=>{
    const state=await dock.embedInStage(g.processHints,reveal && !test && !closing)
    return state.layout==='stage' && state.embedded && !!state.stageBox
  },
  undock:async()=>{if(!closing) await dock.undockToHub()},
  running:probeGameProcess,
  cleanup:undo=>{
    if(!desk.socket || !['balatro','stardew'].includes(desk.gameId)) games.stopBridges()
    games.clearStatus()
    if(undo && !closing) void dock.undockToHub().catch(()=>{})
  },
})

const disconnectGrace=new DisconnectGrace(()=>closing || launch.progress.active,()=>desk.socket?desk.gameId:'',()=>{
  if(launch.progress.phase==='ready') launch.cancel()
  if(dock.status().layout!=='hub') void dock.undockToHub().catch(()=>{})
  games.scan()
  push()
})

function cancelAutoDock() {
  disconnectGrace.clear()
  if (launch.progress.active) launch.cancel()
}

function ensureBridgeScript() {
  const src = join(base, 'tools', 'mcp-stdio-bridge.cjs')
  if (fs.existsSync(src)) {
    try {
      fs.copyFileSync(src, bridgeDest)
    } catch {}
  }
}

const info = () => ({
  runtimeVersion: runtime?.version || appVersion,
  shellApiVersion: SHELL_API_VERSION,
  message: updates?.message || '',
  serial: updates?.slot.high || 0,
  activeSerial:updates?.activeSerial || 0,
  source: cfg.source || '',
  builtin: !updates?.slot.current,
  config: {
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasKey: !!cfg.encrypted,
    enabled: cfg.enabled,
    fastMode: cfg.fastMode !== false,
    planEnabled: cfg.planEnabled !== false,
    autoDockOnLaunch: cfg.autoDockOnLaunch !== false,
  },
})

function save(c: any) {
  if (cfgDamaged) throw Error('模型配置读取异常，已停止覆盖，请先检查备份')
  atomic(cfgPath, JSON.stringify(c))
  cfg = c
}

async function model(p: any) {
  if (!['openai', 'ollama', 'fixed-rule', 'mcp'].includes(p.provider)) throw Error('未知大脑类型')
  const isMcp = p.provider === 'mcp'
  const local = p.provider === 'ollama'
  let baseUrl = cfg.baseUrl
  if (!isMcp && p.provider !== 'fixed-rule') {
    baseUrl = modelAddress(p)
  }
  // Preserve existing encrypted API key when switching to MCP/Ollama unless explicitly cleared or baseUrl changed for openai
  const binding=keyBinding(cfg,p.provider,baseUrl,!!p.clearKey)
  let encrypted = binding.encrypted
  if (!p.clearKey && p.provider==='openai' && p.apiKey) {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw Error('系统加密不可用，未保存')
    encrypted = (await safeStorage.encryptStringAsync(p.apiKey)).toString('base64')
  }
  const nextModel = isMcp || p.provider === 'fixed-rule'
    ? cfg.model
    : String(p.model || (local ? 'qwen2.5:7b' : 'gpt-4o-mini')).slice(0, 128)
  if(closing) throw Error('正在退出')
  save({
    ...cfg,
    provider: p.provider,
    baseUrl,
    model: nextModel,
    encrypted,
    keyBaseUrl: binding.keyBaseUrl,
    enabled: true,
    fastMode: p.fastMode !== undefined ? Boolean(p.fastMode) : cfg.fastMode !== false,
    planEnabled: p.planEnabled !== undefined ? Boolean(p.planEnabled) : cfg.planEnabled !== false,
    autoDockOnLaunch: p.autoDockOnLaunch !== undefined ? Boolean(p.autoDockOnLaunch) : cfg.autoDockOnLaunch !== false,
  })
  const keyCleared = binding.changed && !encrypted
  studio.cancel(true)
  if(keyCleared) toastMessage='接口地址已更改，已清除旧地址的密钥，请为新地址填写密钥'
  desk.setExternalBrainMode(p.provider === 'mcp')
  desk.configure()
  return {ok:true,keyCleared,message:keyCleared?'接口地址已更改，旧密钥已清除，请重新填写密钥':'设置已保存'}
}

function makeBrain(isMock: boolean, signal: AbortSignal, gameId = '') {
  const settings = { ...cfg }
  const gid = gameId || desk?.gameId || ''
  const playbookEntries = gid ? playbooks.selectForPrompt(gid, '', 12, 1200) : []
  return new runtime.Brain({
    provider: isMock ? 'fixed-rule' : settings.provider,
    model: settings.model,
    baseUrl: settings.baseUrl,
    ollamaUrl: settings.baseUrl,
    fastMode: settings.fastMode !== false,
    planEnabled: settings.planEnabled !== false,
    playbookEntries,
    fetchImpl: async (url: string, opts: RequestInit = {}) => {
      if (!settings.enabled) throw Error('请先在「MCP 与大脑」中保存接口配置')
      signal.throwIfAborted()
      if (new URL(url).origin !== new URL(settings.baseUrl).origin) throw Error('拒绝未配置的模型地址')
      const headers = new Headers(opts?.headers)
      if (settings.encrypted && settings.provider === 'openai') {
        if(settings.keyBaseUrl!==undefined && settings.keyBaseUrl!==settings.baseUrl) throw Error('接口地址已更改，请重新填写密钥')
        headers.set('Authorization','Bearer ' + (await safeStorage.decryptStringAsync(Buffer.from(settings.encrypted, 'base64'))).result)
      }
      return fetch(url, { ...opts, headers, redirect: 'error', signal: requestSignal(signal,opts?.signal) })
    },
  })
}

function readModules(dir: string) {
  const m = manifest(dir)
  const Brain = require(join(dir, m.entries.brain)).DecisionBrain
  const Mock = require(join(dir, m.entries.mockGame)).MockSpireGameClient
  const contracts = require(join(dir, 'contracts.js'))
  if (
    typeof Brain?.prototype?.propose !== 'function' ||
    typeof Mock?.prototype?.connect !== 'function' ||
    !contracts.checkHotUpdateCompatibility(m, SHELL_API_VERSION).ok
  ) {
    throw Error('模块入口无效')
  }
  return { version: m.runtimeVersion, Brain, Mock, ui: join(dir, m.entries.ui) }
}

function activeGameHints(): string[] {
  const chosen=games?.get(launch.progress.gameId)
  if(chosen && (launch.progress.active || launch.progress.phase==='ready') && !desk?.game)return chosen.processHints
  const gid = desk?.gameId
  const rec = gid ? games?.get(gid) : undefined
  if (rec?.processHints?.length) return rec.processHints
  if (desk?.game) return [...new Set([desk.gameDisplayName, desk.game, desk.game.replace(/\s+/g, '')].filter(Boolean))]
  const running = games?.list().find(g => g.running)
  if (running) return running.processHints
  return ['Slay the Spire 2', 'SlayTheSpire2', 'Balatro']
}

function systemBounds(bounds?:Electron.Rectangle) {
  return safeBounds(bounds,screen.getPrimaryDisplay().workArea,screen.getAllDisplays().map(d=>d.workArea))
}

async function runDiagnostics() {
  const encryptionAvailable=await safeStorage.isAsyncEncryptionAvailable().catch(()=>false)
  const list=games.scan(false)
  const ids=new Set([...list.map(g=>g.id),...playbooks.listGameIds(),...weights.listGameIds()])
  const bounds=win.getBounds()
  return diagnostics({games:list,steamAvailable:!!findSteamExe(),isolatedMode,
    ws:desk.listenerStatus(),mcp:mcp.status(),encrypted:cfg.encrypted,encryptionAvailable,
    bounds,scaleFactor:screen.getDisplayMatching(bounds).scaleFactor,
    version:runtime.version,builtin:!updates.slot.current,serial:updates.activeSerial,high:updates.slot.high,
    libraries:[...ids].map(gameId=>{
      weights.listSummaries(gameId)
      return {gameId,playbookError:!!playbooks.getBook(gameId).readError,weightsError:!!weights.readError(gameId)}
    })})
}

function push() {
  if (ready && !closing && win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    const activeGid = selectedPlaybookGame || desk?.gameId || 'sts2'
    const weightGid = selectedWeightGame || desk?.gameId || 'sts2'
    win.webContents.send('desk-state', {
      ...desk.state(),
      isSelfCheck:test,
      bootMeta:{appVersion,isolatedMode,wsPort:desk.listenerStatus().port},
      uiPrefs:desktop.uiPrefs,
      notes: desk.brain?.compressor?.strategyNotes || [],
      update: info(),
      games: games.list(),
      installProgress:installer.progress,
      launchStatus: games.status,
      launchProgress:launch.progress,
      dock: dock.status(),
      mcp: mcp.status(),
      playbookCounts: playbooks.countByGame(),
      activePlaybook: playbooks.getBook(activeGid),
      livePlaybook: desk.gameId ? {
        gameId:desk.gameId, entries:playbooks.selectForPrompt(desk.gameId,'',12,1200)
      } : null,
      weightCounts: weights.countByGame(),
      activeWeights: {
        gameId: weightGid,
        profiles: weights.listSummaries(weightGid),
        readError: weights.readError(weightGid),
        presets: weights.getPresets(weightGid),
      },
      toast: toastMessage,
    })
    toastMessage=''
  }
}

async function runReflection(
  payload: {
    runId: string
    gameId: string
    gameName: string
    outcome: 'win' | 'loss' | 'abandoned' | 'manual'
    stageLabel?: string
    summary: string
    trace: string[]
  },
  source: 'auto' | 'manual' = 'auto'
) {
  const gid = identifyGameId(payload.gameId || payload.gameName)
  if (!gid || gid === 'unknown') return { added: [], duplicated: false }
  const existing = playbooks.getBook(gid)
  if(existing.readError) throw Error(existing.readError)
  const abandoned = payload.outcome === 'abandoned'
  const isFailure = payload.outcome === 'loss'
  let lessons: Array<{ title: string; lesson: string; situation?: string; evidence?: string; weight?: number }> = []
  try {
    const ac = new AbortController()
    const canCallLlm = !desk.isExternalBrain && cfg.enabled && ['openai', 'ollama'].includes(cfg.provider) && gid !== 'mock-spire'
    const reflector = makeBrain(!canCallLlm, ac.signal, gid)
    if (typeof reflector.reflectRun === 'function') {
      lessons = await reflector.reflectRun(payload, existing.entries)
    }
  } catch {
    lessons = [
      {
        title: abandoned ? '中途放弃复盘' : isFailure ? '未过关核心避坑复盘' : payload.outcome === 'win' ? '通关核心思路总结' : '阶段复盘记录',
        lesson: abandoned ? '本局中途放弃。重开前先核对剩余资源和可选路线，再决定是否继续。' : isFailure
          ? '本局未过关：在血量或目标分承压前务必优先补防御与稳定成长，低于阈值的过渡牌果断跳过。'
          : payload.outcome==='manual' ? '阶段手记，尚未结算。' : '延续本局顺利通关的核心体系构筑与资源节奏，避免盲目稀释牌组。',
        situation: abandoned ? '中途放弃' : isFailure ? '败局复盘' : payload.outcome === 'win' ? '胜局复盘' : '整局复盘',
        evidence: payload.summary.slice(0, 120),
      },
    ]
  }
  if (source==='manual' && (!desk.socket || desk.runId!==payload.runId || desk.gameId!==gid || selectedPlaybookGame!==gid))
    throw Error('牌局或攻略页已切换，本次手动复盘未写入')
  if(closing) throw Error('中枢正在退出')
  const saved = playbooks.recordRunReflection(gid, payload, lessons, source)
  if (!saved.duplicated && saved.added.length > 0) {
    const w = saved.added[0]?.weight ?? (abandoned ? 1.8 : isFailure ? 2.0 : 1.0)
    const savedText = `已为《${payload.gameName}》写入 ${saved.added.length} 条`
    toastMessage = {
      abandoned: `本局中途放弃：${savedText}复盘（×${w.toFixed(1)}）`,
      loss: `本局战败：${savedText}高权重败局反思（×${w.toFixed(1)}）`,
      win: `本局已通关：${savedText}胜局心得（×${w.toFixed(1)}）`,
      manual: `${savedText}阶段手记`,
    }[payload.outcome]
    desk.refreshBrainPlaybook()
  }
  push()
  return saved
}

async function load() {
  ready = false
  const candidate = readModules(updates.dir)
  runtime = candidate
  let timer: any
  try {
    await Promise.race([
      (async () => {
        await win.loadFile(candidate.ui)
        const ok = await win.webContents.executeJavaScript(
          "Boolean(window.hubReady && document.getElementById('btn-pause') && document.styleSheets.length)"
        )
        if (!ok || failCheck) throw Error('界面自检失败')
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('界面超时')), 9000)
      }),
    ])
    updates.healthy()
    ready = true
    push()
  } finally {
    clearTimeout(timer)
  }
}

async function reload() {
  try {
    await load()
  } catch (e: any) {
    if (!updates.slot.current) throw e
    failCheck = false
    updates.rollback('启动失败 ' + e.message.slice(0, 120))
    await load()
  }
}

async function update(cmd: string, url = '', raw?: Buffer) {
  if (switching || desk.socket) throw Error('请先断开游戏，等待更新操作结束')
  desk.lock(true)
  switching = true
  studio.cancel(true)
  try {
    if (cmd === 'rollback') updates.rollback()
    else {
      if (!raw) {
        if (url) raw = await download(url)
        else {
          const ans = await dialog.showOpenDialog(win, {
            title: '选择已签名的业务更新',
            filters: [{ name: '业务更新', extensions: ['hub'] }],
            properties: ['openFile'],
          })
          if (ans.canceled) return { message: '已取消' }
          if (fs.statSync(ans.filePaths[0]).size > LIMIT) throw Error('文件超过 8 MiB')
          raw = fs.readFileSync(ans.filePaths[0])
        }
      }
      const result = updates.inspect(raw)
      if (url) save({ ...cfg, source: url })
      if (cmd === 'check') return { message: result.available ? '可更新至 ' + result.version : '没有更新的发布包' }
      if (cmd !== 'pull') throw Error('未知操作')
      updates.stage(raw)
    }
    await reload()
    return { message: updates.message }
  } finally {
    desk.lock(false)
    switching = false
  }
}

let connectingMock=false
async function simulate(opts: any = {}) {
  if(connectingMock) throw Error('模拟牌桌正在连接')
  const url = desk.mockUrl()
  const client = new runtime.Mock({
    url,
    mutationMode: opts?.mutationMode || '',
    onMessageSent: (msg: any) => {
      if (msg.command === 'context' && client.round <= (opts?.maxRounds || 20)) {
        setTimeout(() => {
          if (mock === client && client.ws?.readyState === 1) client.forceDecision()
        }, test ? 5 : 320)
      }
    },
  })
  mock = client
  connectingMock=true
  let timeout:NodeJS.Timeout|undefined
  try {
    await Promise.race([client.connect(),new Promise((_,reject)=>{
      timeout=setTimeout(()=>reject(Error('模拟牌桌连接超时')),6000)
    })])
  } catch(e) {
    client.disconnect()
    if(mock===client) mock=null
    throw e
  } finally { clearTimeout(timeout); connectingMock=false }
}

function buildMcpSnippet(target: string): string {
  const st = mcp.status()
  if (target === 'stdio') {
    return JSON.stringify(
      {
        mcpServers: {
          'indie-ai-hub': {
            command: 'node',
            args: [st.bridgeScriptPath, '--config', st.configPath],
          },
        },
      },
      null,
      2
    )
  }
  return JSON.stringify(
    {
      mcpServers: {
        'indie-ai-hub': {
          url: st.url,
          headers: {
            Authorization: `Bearer ${mcp.getToken()}`,
          },
        },
      },
    },
    null,
    2
  )
}

async function creativeCommand(type:string,arg:any){
  try {
    switch(type){
      case 'studio-models':return await studio.list(arg)
      case 'studio-chat':return await studio.chat(arg)
      case 'studio-stop':return studio.cancel()
      case 'workshop-list':return {ok:true,items:workshop.list()}
      case 'workshop-profile':return {ok:true,item:profileDraft(weights,arg.gameId,arg.profileId)}
      case 'workshop-save':return {ok:true,item:workshop.save(arg)}
      case 'workshop-remove':workshop.remove(arg);return {ok:true}
      case 'workshop-try':return {ok:true,lines:tryItem(arg.item,arg.scene)}
      case 'workshop-apply':{
        const message=applyItem(arg,playbooks,weights)
        if(arg.kind==='guide')desk.refreshBrainPlaybook()
        push()
        return {ok:true,message}
      }
      case 'workshop-import':{
        if(test)return {ok:false,canceled:true}
        const result=await dialog.showOpenDialog(win,{title:'预览 AIplay 投稿包',filters:[{name:'工坊作品',extensions:['json']}],properties:['openFile']})
        if(result.canceled||!result.filePaths[0]||closing||switching)return {ok:false,canceled:true}
        return {ok:true,item:importItem(result.filePaths[0])}
      }
      case 'workshop-export':case 'workshop-bridge':{
        const bridge=type==='workshop-bridge'
        const body=bridge?adapterSource(arg):packItem(arg)
        if(test)return {ok:false,canceled:true}
        const ext=bridge?'cjs':'json'
        const result=await dialog.showSaveDialog(win,{title:bridge?'导出只读演练桥（不会自动运行）':'导出 AIplay 投稿包',defaultPath:`AIplay-${arg.kind}.${ext}`,filters:[{name:bridge?'Node.js 演练桥':'工坊作品',extensions:[ext]}]})
        if(result.canceled||!result.filePath||closing||switching)return {ok:false,canceled:true}
        if(!result.filePath.toLowerCase().endsWith('.'+ext))throw new WorkshopError('文件扩展名应为 .'+ext)
        atomic(result.filePath,body)
        return {ok:true}
      }
      default:throw new WorkshopError('未知的工作台操作')
    }
  }catch(e){return {ok:false,error:e instanceof WorkshopError?e.message:'操作未完成，请检查文件格式、访问权限和可用空间'}}
}

async function command(type: string, arg: any) {
  if (closing) throw Error('正在退出')
  if(/^(studio|workshop)-/.test(type)){
    if(type==='workshop-list' || (ready && !switching))return creativeCommand(type,arg)
    return {ok:false,error:'正在切换版本，请稍后再试'}
  }
  // First paint after a hot swap can request images before the new runtime has been marked healthy.
  if(type==='game-art')return art.get(typeof arg==='string' && arg.length<=128?games.get(arg):undefined,games.steamRoots)
  if (type==='state' && !ready) return {ok:true}
  if (!ready || switching) throw Error('版本正在切换')
  if(installer.progress.busy && ['games-launch','games-bind','games-add','games-remove','update'].includes(type))throw Error('请等待安装完成')
  switch (type) {
    case 'mod-source': {
      const source=games.get(String(arg))?.community
      if(!source||test)throw Error('没有可用的上游仓库')
      await shell.openExternal(source.url)
      return {ok:true}
    }
    case 'mod-plan': {
      const game=games.get(String(arg?.gameId))
      if(!game?.community)return {ok:false,error:'未收录对应插件'}
      return {ok:true,plan:await installer.plan(game,arg.ai===true,arg.restore===true)}
    }
    case 'mod-exec': {
      if(test||launch.progress.active||desk.socket)throw Error('请先断开游戏连接，退出游戏后再安装')
      try{
        await installer.execute(String(arg),gameId=>games.scan().find(g=>g.id===gameId))
        return {ok:true}
      }catch(e:any){
        const message=String(e?.message||'')
        return {ok:false,error:/^[\u4e00-\u9fff]/.test(message)?message:'操作失败，请检查 GitHub 网络、游戏目录权限和剩余空间'}
      }finally{games.scan();push()}
    }
    case 'system-diagnostics': return runDiagnostics()
    case 'save-ui-prefs': {
      const uiPrefs=desktop.save(arg)
      push()
      return {ok:true,uiPrefs}
    }
    case 'mode':
      desk.setMode(arg)
      break
    case 'paused':
      arg ? desk.pause() : desk.resume()
      break
    case 'confirm': {
      const id = typeof arg === 'string' ? arg : arg?.id
      const scope = typeof arg === 'object' && arg?.scope === 'all' ? 'all' : 'single'
      desk.confirm(id, scope)
      break
    }
    case 'reject':
      if (desk.proposal?.proposalId === arg) desk.pause('已放一边，请接管或点恢复')
      break
    case 'config':
      if(editingModel) throw Error('正在保存上一次模型设置')
      editingModel=true
      try { return await model(arg) } finally { editingModel=false }
    case 'mock':
      if(launch.progress.active) throw Error('请先取消游戏启动')
      await simulate(arg)
      break
    case 'suggest':
      desk.suggest()
      break
    case 'disconnect':
      launch.cancel()
      games.stopBridges()
      mock?.disconnect()
      mock = null
      desk.disconnect()
      disconnectGrace.clear()
      await dock.undockToHub()
      break
    case 'cancel-launch': {
      if(launch.progress.active) disconnectGrace.clear()
      const canceled=launch.cancel()
      if(canceled) {toastMessage='已停止等待，游戏进程由你控制';push()}
      return {ok:true,canceled}
    }
    case 'update':
      if(launch.progress.active) throw Error('请先取消游戏启动')
      return update(arg.action, arg.source)
    case 'state':
      push()
      break

    // --- Game Library & One-Click Launch ---
    case 'games-scan': {
      const list = games.scan()
      art.clear()
      toastMessage = `扫描完成：发现 ${list.filter(g => g.detected).length} 款已安装游戏`
      push()
      return { ok: true, games: list }
    }
    case 'games-pick-exe': {
      const ans = await dialog.showOpenDialog(win, {
        title: '选择游戏主程序 (.exe)',
        filters: [{ name: 'Windows 可执行程序', extensions: ['exe'] }],
        properties: ['openFile'],
      })
      if (ans.canceled || !ans.filePaths[0]) return { canceled: true, path: '' }
      return { canceled: false, path: ans.filePaths[0] }
    }
    case 'games-bind': {
      let exePath = arg?.exePath || ''
      if (!exePath) {
        const ans = await dialog.showOpenDialog(win, {
          title: '选择游戏可执行文件 (.exe)',
          filters: [{ name: 'Windows 可执行程序', extensions: ['exe'] }],
          properties: ['openFile'],
        })
        if (ans.canceled || !ans.filePaths[0]) return { canceled: true }
        exePath = ans.filePaths[0]
      }
      const list = games.bindPath(arg.gameId, exePath)
      art.clear()
      toastMessage = '游戏路径已绑定保存'
      push()
      return { ok: true, games: list }
    }
    case 'games-add': {
      const rec = games.addCustomGame(arg)
      art.clear()
      toastMessage = `已添加游戏《${rec.name}》`
      push()
      return { ok: true, game: rec }
    }
    case 'games-remove': {
      const list = games.removeCustomGame(String(arg || ''))
      art.clear()
      toastMessage = '已移除自定义游戏'
      push()
      return { ok: true, games: list }
    }
    case 'games-launch': {
      if(games.get(arg)?.tier==='community')throw Error('社区纸套仅支持安装预览')
      if(test) throw Error('离屏自检不能启动真实游戏')
      const gameId = String(arg || '')
      if(launch.progress.active && launch.progress.gameId===gameId) return {ok:true,alreadyLaunching:true,game:games.get(gameId),message:'正在启动，请稍候'}
      disconnectGrace.clear()
      const game=games.get(gameId)
      const id=launch.begin(gameId,game)
      try {
        if (!game) throw Error('未找到该游戏，请重新扫描游戏库')
        if (desk.socket?.readyState===1 && desk.game && matchesGame(game,desk.gameId,desk.game) && !desk.state().mock && !desk.state().rehearsal) {
          launch.watch(id,game,cfg.autoDockOnLaunch!==false && !dock.status().embedded)
          return {ok:true,game,alreadyRunning:true,message:'游戏已连接'}
        }
        games.stopBridges()
        mock?.disconnect()
        mock=null
        if (desk.socket) desk.disconnect()
        await dock.undockToHub()
        if (!launch.current(id)) return {ok:false,canceled:true}
        const res=await games.launch(gameId,desk.url,()=>launch.spawning(id))
        if (!launch.current(id)) return {ok:false,canceled:true}
        if (!bookChosen) selectedPlaybookGame=gameId
        if (!weightsChosen) selectedWeightGame=gameId
        launch.watch(id,res.game,cfg.autoDockOnLaunch!==false,!res.alreadyRunning)
        return {ok:true,...res}
      } catch (e:any) {
        if (!launch.current(id)) return {ok:false,canceled:true}
        const message=/[\u4e00-\u9fff]/.test(e.message)?e.message:'无法启动游戏，请检查路径或 Steam 状态'
        launch.fail(message)
        throw Error(message)
      }
    }

    // --- Unified Workbench Stage Embedding, Dock & Preview ---
    case 'stage-embed': {
      cancelAutoDock()
      const st = await dock.embedInStage(activeGameHints())
      push()
      return st
    }
    case 'stage-viewport': {
      await dock.updateStageViewport(arg)
      return { ok: true }
    }
    case 'stage-detach': {
      cancelAutoDock()
      const st = await dock.undockToHub()
      toastMessage = '已将游戏弹出为独立窗口'
      push()
      return st
    }
    case 'dock-attach': {
      cancelAutoDock()
      const st = await dock.dockToGame(activeGameHints(), Boolean(arg?.arrange))
      push()
      return st
    }
    case 'dock-preview': {
      cancelAutoDock()
      const st = await dock.enablePreviewMode(activeGameHints())
      push()
      return st
    }
    case 'dock-hub': {
      cancelAutoDock()
      const st = await dock.undockToHub()
      push()
      return st
    }
    case 'dock-top': {
      dock.setAlwaysOnTop(Boolean(arg))
      push()
      return dock.status()
    }
    case 'dock-focus-game': {
      const focused = await dock.focusGameWindow(activeGameHints())
      return { ok: focused }
    }

    // --- Weight Library & GitHub Open-Source STS2 Compatibility ---
    case 'weights-list': {
      weightsChosen = true
      selectedWeightGame = identifyGameId(String(arg || desk.gameId || selectedWeightGame || 'sts2'))
      push()
      return {
        gameId: selectedWeightGame,
        profiles: weights.listSummaries(selectedWeightGame),
          readError: weights.readError(selectedWeightGame),
        presets: weights.getPresets(selectedWeightGame),
      }
    }
    case 'weights-import-file': {
      const gid = identifyGameId(String(arg?.gameId || selectedWeightGame || desk.gameId || 'sts2'))
      selectedWeightGame = gid
      let filePath = String(arg?.filePath || '').trim()
      if (!filePath) {
        const ans = await dialog.showOpenDialog(win, {
          title: '导入权重文件（支持 JSON / CSV / 开源 .pt / .bin / .onnx）',
          filters: [
            { name: '所有支持的权重文件', extensions: ['json', 'csv', 'tsv', 'pt', 'pth', 'bin', 'onnx', 'safetensors'] },
            { name: '评分/策略权重 (JSON / CSV)', extensions: ['json', 'csv', 'tsv'] },
            { name: '开源神经网络权重 (.pt / .bin / .onnx)', extensions: ['pt', 'pth', 'bin', 'onnx', 'safetensors'] },
          ],
          properties: ['openFile'],
        })
        if (ans.canceled || !ans.filePaths[0]) return { canceled: true }
        filePath = ans.filePaths[0]
      }
      const localVer = games.get(gid)?.gameVersion || ''
      const prof = await weights.importLocalFile(gid, filePath, localVer)
      toastMessage = `已导入权重「${prof.name}」（${prof.kind === 'scoring' ? `${prof.entryCount} 条评分已生效` : '已安全建档'}）`
      push()
      return { ok: true, profile: prof }
    }
    case 'weights-import-url': {
      const gid = identifyGameId(String(arg?.gameId || selectedWeightGame || desk.gameId || 'sts2'))
      selectedWeightGame = gid
      const localVer = games.get(gid)?.gameVersion || ''
      const electronFetch = (u: any, opts: any) => net.fetch(u, opts) as any
      const prof = await weights.importFromGitHubUrl(gid, String(arg?.url || ''), localVer, electronFetch)
      toastMessage = `已从 GitHub 导入权重「${prof.name}」（${prof.kind === 'scoring' ? `${prof.entryCount} 条已生效` : '已建档'}）`
      push()
      return { ok: true, profile: prof }
    }
    case 'weights-create': {
      const gid = identifyGameId(String(arg?.gameId || selectedWeightGame || desk.gameId || 'sts2'))
      selectedWeightGame = gid
      const prof = weights.createCustomProfile(gid, arg)
      toastMessage = `已创建自定义权重文件「${prof.name}」`
      push()
      return { ok: true, profile: prof }
    }
    case 'weights-update': {
      const gid = identifyGameId(String(arg?.gameId || selectedWeightGame || desk.gameId || 'sts2'))
      selectedWeightGame = gid
      const prof = weights.updateProfile(gid, String(arg?.profileId || ''), arg?.patch || {})
      toastMessage = `已更新权重「${prof.name}」`
      push()
      return { ok: true, profile: prof }
    }
    case 'weights-delete': {
      const gid = identifyGameId(String(arg?.gameId || selectedWeightGame || desk.gameId || 'sts2'))
      selectedWeightGame = gid
      const ok = weights.deleteProfile(gid, String(arg?.profileId || ''))
      toastMessage = ok ? '已删除该权重文件' : '权重文件不存在'
      push()
      return { ok }
    }
    case 'weights-export': {
      const gid = identifyGameId(String(arg?.gameId || selectedWeightGame || desk.gameId || 'sts2'))
      const jsonText = weights.exportProfileJson(gid, String(arg?.profileId || ''))
      const prof = weights.getProfile(gid, String(arg?.profileId || ''))
      const ans = await dialog.showSaveDialog(win, {
        title: '导出自定义权重文件',
        defaultPath: prof?.fileName || `${gid}-weights.json`,
        filters: [{ name: 'JSON 权重文件', extensions: ['json'] }],
      })
      if (ans.canceled || !ans.filePath) return { canceled: true }
      atomic(ans.filePath, jsonText)
      toastMessage = `权重文件已导出至 ${ans.filePath}`
      push()
      return { ok: true, path: ans.filePath }
    }
    case 'weights-deploy-spireadvisor': {
      if(isolatedMode) throw Error('隔离模式不向游戏目录部署模型')
      const gid = identifyGameId(String(arg?.gameId || selectedWeightGame || desk.gameId || 'sts2'))
      const id=String(arg?.profileId || '')
      const profile=weights.getProfile(gid,id)
      if (!profile || profile.kind!=='neural') throw Error('找不到模型')
      const warning=profile.digestVerified ? '' : '来源摘要未经验证。'
      const choice=await dialog.showMessageBox(win,{type:'warning',buttons:['取消','确认同步'],cancelId:0,defaultId:0,
        message:warning+'同步将覆盖目标目录中的同名模型，请确认来源可信。',detail:profile.fileName})
      if(choice.response!==1) return {canceled:true}
      if(weights.getProfile(gid,id)?.sha256!==profile.sha256) throw Error('模型已变化，请重新确认')
      const res=weights.deployNeuralToSpireAdvisor(gid,id)
      toastMessage = `已同步至 SpireAdvisor 模型目录：${res.targetPath}`
      push()
      return { ok: true, targetPath: res.targetPath }
    }

    // --- Local MCP Server ---
    case 'mcp-toggle': {
      if(togglingMcp) throw Error('正在切换 MCP 服务，请稍候')
      const enabled = Boolean(arg?.enabled)
      const port = arg?.port !== undefined ? Number(arg.port) : cfg.mcpPort
      togglingMcp=true
      try {
        const st = enabled ? await mcp.start(port) : await mcp.stop()
        if(closing) throw Error('正在退出')
        try { save({ ...cfg, mcpEnabled: enabled, mcpPort: st.port }) }
        catch(e) { if(enabled) await mcp.stop().catch(()=>{}); throw e }
        toastMessage = enabled ? `本机 MCP 服务已开启（${st.url}）` : '本机 MCP 服务已关闭'
        push()
        return st
      } finally {togglingMcp=false}
    }
    case 'mcp-rotate': {
      const st = mcp.rotateToken()
      toastMessage = '已生成新的 MCP 访问令牌'
      push()
      return st
    }
    case 'mcp-copy-config': {
      const snippet = buildMcpSnippet(String(arg || 'http'))
      clipboard.writeText(snippet)
      toastMessage = arg === 'stdio' ? '已复制 stdio (Claude Code / OpenBot) 配置' : '已复制 Streamable HTTP MCP 配置'
      push()
      return { ok: true, snippet }
    }

    // --- Playbooks & Reflection ---
    case 'playbook-get': {
      bookChosen = true
      selectedPlaybookGame = identifyGameId(String(arg || desk.gameId || 'sts2'))
      const book = playbooks.getBook(selectedPlaybookGame)
      push()
      return book
    }
    case 'playbook-add': {
      const gid = identifyGameId(String(arg?.gameId || selectedPlaybookGame || desk.gameId))
      selectedPlaybookGame = gid
      const entry = playbooks.addEntry(gid, {
        title: arg.title,
        lesson: arg.lesson,
        situation: arg.situation,
        evidence: arg.evidence,
        outcome: arg.outcome,
        weight: arg.weight,
        pinned: arg.pinned,
        source: 'manual',
      })
      desk.refreshBrainPlaybook()
      toastMessage = '已添加新攻略条目'
      push()
      return { ok: true, entry, book: playbooks.getBook(gid) }
    }
    case 'playbook-update': {
      const gid = identifyGameId(String(arg?.gameId || selectedPlaybookGame || desk.gameId))
      const entry = playbooks.updateEntry(gid, arg.entryId, arg.patch || {})
      desk.refreshBrainPlaybook()
      push()
      return { ok: true, entry, book: playbooks.getBook(gid) }
    }
    case 'playbook-delete': {
      const gid = identifyGameId(String(arg?.gameId || selectedPlaybookGame || desk.gameId))
      const deleted = playbooks.deleteEntry(gid, arg.entryId)
      desk.refreshBrainPlaybook()
      toastMessage = deleted ? '已删除攻略条目' : '条目不存在'
      push()
      return { ok: deleted, book: playbooks.getBook(gid) }
    }
    case 'playbook-reflect': {
      if(desk.state().rehearsal)throw Error('演练样例不写入对局复盘')
      const trace = desk.getRunTrace()
      const gid = identifyGameId(String(arg || trace.gameId || selectedPlaybookGame))
      if (!desk.socket || !trace.runId || gid!==selectedPlaybookGame || gid!==trace.gameId || gid!==desk.gameId) throw Error('所选游戏与当前连接战报不一致')
      const gameName = trace.gameName || games.get(gid)?.name || gid
      const res = await runReflection(
        {
          runId: trace.runId || randomUUID(),
          gameId: gid,
          gameName,
          outcome: 'manual',
          stageLabel: trace.stageLabel || '',
          summary: trace.trace.slice(-8).join('\n') || `手动复盘《${gameName}》`,
          trace: trace.trace,
        },
        'manual'
      )
      return { ok: true, ...res, book: playbooks.getBook(gid) }
    }

    default:
      throw Error('未知操作')
  }
  return { ok: true }
}

const report = join(home, 'report.json')
function reportError(error: any) {
  if (test) fs.writeFileSync(report, JSON.stringify({ ok: false, error: String(error.stack || error) }))
  else dialog.showErrorBox('AIplay', String(error.message || error))
  process.exitCode=1
  app.quit()
}

async function boot() {
  ensureBridgeScript()
  updates = new Updates(join(home, 'versions'), join(base, 'runtime'), fs.readFileSync(join(base, 'shell/release.pem'), 'utf8'))
  updates.preferBundledV1()
  playbooks = new PlaybookStore(home)
  weights = new WeightStore(home)
  games = new GameLibrary(
    home,
    () => push(),
    url => shell.openExternal(url),
    exitedGameId => {
      if(closing || (launch.progress.active && launch.progress.gameId!==exitedGameId)) return
      if(launch.progress.active) launch.fail('游戏桥接已断开','请确认游戏仍在运行，检查桥接后重试。')
      if (desk?.socket && (desk.gameId === exitedGameId || desk.gameId==='balatro')) {
        desk.disconnect()
      }
      if (!desk?.socket && dock?.status().layout !== 'hub') {
        dock.undockToHub().catch(() => {})
      }
      games.scan()
      toastMessage = '游戏或桥接已断开，请检查游戏窗口'
      push()
    },isolatedMode,app.getPath('documents')
  )
  desk = new Desk(makeBrain, 20000, (gid, stateText, actions) => weights.buildGuidanceForState(gid, stateText, actions))
  desk.resolveGameId=raw=>{
    const gid=identifyGameId(raw)
    const chosen=games.get(launch.progress.gameId)
    if (chosen && (launch.progress.active || launch.progress.phase==='ready') && chosen.protocol==='neuro-sdk' && matchesGame(chosen,gid,raw)) return chosen.id
    return gid
  }
  desk.setExternalBrainMode(cfg.provider === 'mcp')
  mcp = new LocalMcpServer(home, bridgeDest, desk, playbooks, games, () => push(), weights, appVersion)
  dock = new WindowDock(
    () => win,
    () => push(),
    test,
    () => {
      games.scan()
      if (games.hasActiveBalatroBridge() && desk?.gameId === 'balatro') {
        games.probeActiveBridge().catch(() => {})
      }
      push()
    }
  )

  await desk.listen(wsPort).catch(err => {
    if (err.code === 'EADDRINUSE') throw Error(`本机端口 ${wsPort} 已被占用，请关闭占用程序或改用 --ws-port=0。`)
    throw err
  })

  if (!isolatedMode && cfg.mcpEnabled===true) {
    await mcp.start(cfg.mcpPort).catch(() => {toastMessage='本机 MCP 未能启动，请检查端口与配置'})
  }

  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    const videoOnly=perm==='media' && 'mediaTypes' in details && details.mediaTypes?.length===1 && details.mediaTypes[0]==='video'
    if (win && !win.isDestroyed() && wc===win.webContents && (perm==='display-capture' || videoOnly) && dock?.status().layout === 'preview' && dock?.status().previewSourceId) {
      cb(true)
      return
    }
    cb(false)
  })
  // Strict single-window read-only preview authorization (only when user explicitly chose preview mode)
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    const st = dock.status()
    if (st.layout !== 'preview' || !st.previewSourceId) {
      callback({})
      return
    }
    try {
      const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 } })
      const hit = sources.find(s => s.id === st.previewSourceId)
      const latest=dock.status()
      if (hit && latest.layout==='preview' && latest.previewSourceId===hit.id) callback({ video: hit })
      else callback({})
    } catch {
      callback({})
    }
  })

  const bounds=systemBounds(desktop.windowBounds)
  win = new BrowserWindow({
    ...bounds,
    minWidth: Math.min(960,bounds.width),
    minHeight: Math.min(640,bounds.height),
    show: false,
    backgroundColor: '#efe6d5',
    webPreferences: {
      offscreen: test,
      preload: join(base, 'shell', 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  if (!test) {
    win.once('ready-to-show',()=>{ if(!closing && !win.isDestroyed()) win.show() })
    const reflow=()=>{
      if (closing || win.isDestroyed()) return
      if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen() && dock.status().layout!=='dock') {
        const box=systemBounds(win.getNormalBounds())
        win.setMinimumSize(Math.min(960,box.width),Math.min(640,box.height))
        win.setBounds(box)
      }
      syncEmbedded()
    }
    screen.on('display-removed',reflow)
    screen.on('display-metrics-changed',reflow)
    win.once('closed',()=>{
      screen.off('display-removed',reflow)
      screen.off('display-metrics-changed',reflow)
    })
  }
  win.on('close',event=>{
    if(!test && !win.isDestroyed()){
      event.preventDefault()
      if (!closing) app.quit()
    }
  })
  const syncEmbedded = () => {
    dock?.syncStageNow(true).catch(() => {})
  }
  win.on('move', syncEmbedded)
  win.on('resize', syncEmbedded)
  win.on('maximize', () => setTimeout(syncEmbedded, 40))
  win.on('unmaximize', () => setTimeout(syncEmbedded, 40))
  win.on('enter-full-screen', () => setTimeout(syncEmbedded, 60))
  win.on('leave-full-screen', () => setTimeout(syncEmbedded, 60))
  win.on('restore', () => setTimeout(syncEmbedded, 40))
  win.on('minimize', syncEmbedded)
  win.on('show', syncEmbedded)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('render-process-gone', () => {
    studio.cancel(true)
    ready = false
    cancelAutoDock()
    games.stopBridges()
    if(!closing) void dock.undockToHub().catch(()=>{})
    desk.disconnect()
    if (!switching && !closing) reload().catch(reportError)
  })
  ipcMain.handle('control', (ev, t, arg) => {

    if (ev.sender !== win.webContents || ev.senderFrame !== win.webContents.mainFrame) throw Error('拒绝请求')
    return command(t, arg)
  })

  desk.on('state', push)
  desk.on('disconnected', ({gameId}) => {
    disconnectGrace.schedule(gameId,games.hasActiveBalatroBridge()?4000:1800)
  })
  desk.on('game-ready', ({ gameId }) => {
    const expected=games.get(launch.progress.gameId)
    if(launch.progress.active && expected && !matchesGame(expected,gameId,desk.game)) {
      desk.disconnect()
      toastMessage='接到另一款游戏的连接，仍在等待当前游戏'
      push()
      return
    }
    if(!launch.progress.active && launch.progress.phase==='ready' && expected && matchesGame(expected,gameId,desk.game)) disconnectGrace.clear()
    if (gameId && gameId !== 'unknown') {
      if (!bookChosen) selectedPlaybookGame = gameId
      if (!weightsChosen) selectedWeightGame = gameId
    }
    games.scan()
    push()
  })
  desk.on('run-ended', payload => {
    runReflection(payload, 'auto').catch(()=>{toastMessage='自动复盘未保存，请检查攻略库';push()})
  })

  await reload()

  if (test) {
    const result = await selfCheck({
      art,
      desk,
      win,
      home,
      command,
      update,
      info,
      mcp,
      playbooks,
      weights,
      games,
      getMock: () => mock,
      breakNext: () => {
        failCheck = true
      },
    })
    fs.writeFileSync(report, JSON.stringify(result, null, 2))
    if (!result.ok) process.exitCode=1
    app.quit()
    return
  }

  const icon = nativeImage.createFromPath(join(base, 'shell/icon.png'))
  if (!icon.isEmpty()) {
    win.setIcon(icon)
    tray = new Tray(icon)
    tray.setToolTip(`AIplay v${appVersion}${isolatedMode?' · 隔离模式':''}`)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '显示中枢窗口', click: () => reveal(win) },
        { label: '嵌入游戏到工作台画框', click: () => command('stage-embed', {}).catch(() => {}) },
        { label: '弹出游戏独立窗口', click: () => command('stage-detach', {}).catch(() => {}) },
        { type: 'separator' },
        { label: '紧急暂停 AI', click: () => desk.pause() },
        { label: '退出', click: () => app.quit() },
      ])
    )
    tray.on('click', () => reveal(win))
  }
}

if (!test && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if(!closing) reveal(win)
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', event => {
    if (!dock) return
    event.preventDefault()
    if(installer.progress.busy){toastMessage='正在处理附属文件，请稍后再退出';push();return}
    if (closing) return
    closing=true
    studio.cancel(true)
    ready=false
    const exit=()=>app.exit(process.exitCode===1?1:0)
    const limit=setTimeout(exit,6500)
    cancelAutoDock()
    try { tray?.destroy() } catch {}
    try {
      if(!test && win && !win.isDestroyed()) {
        const bounds=dock.hubBounds()
        if(bounds) desktop.save({},systemBounds(bounds))
      }
    } catch {}
    games?.stopBridges()
    desk?.stop()
    Promise.allSettled([dock.dispose(),mcp?.stop()]).then(()=>{clearTimeout(limit);exit()})
  })
  app.whenReady().then(boot).catch(reportError)
}
