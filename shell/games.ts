import {sourceFor,readSteamApps} from './steam'
import {JunimoBridge} from './junimo'
import fs from 'node:fs'
import path from 'node:path'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { atomic } from './updates'
import { ManagedBalatroBridge } from './balatro-bridge'

export type GameProtocol = 'neuro-sdk' | 'balatro-rpc' | 'window' | 'stardew-http'

export type GameRecord = {
  tier?:'adapted'|'community'|'other'
  community?:ReturnType<typeof sourceFor>
  canInstall?:boolean
  canRestore?:boolean
  windowOnly?:boolean
  installDir?:string
  id: string
  name: string
  englishName: string
  steamAppId?: string
  launchViaSteam: boolean
  gameVersion?: string
  protocol: GameProtocol
  exePath: string
  customPath: boolean
  args: string[]
  processHints: string[]
  windowHints: string[]
  builtin: boolean
  detected: boolean
  modReady: boolean
  modNote: string
  running?: boolean
}

type CatalogEntry = {
  id: string
  name: string
  englishName: string
  steamAppId?: string
  preferSteamLaunch?: boolean
  folderName: string
  exeName: string
  protocol: GameProtocol
  processHints: string[]
  windowHints: string[]
  checkMod: (gameDir: string) => { ready: boolean; note: string }
  readVersion?: (gameDir: string) => string
}

const CATALOG: CatalogEntry[] = [
  {
    id: 'sts2',
    name: '杀戮尖塔 2',
    englishName: 'Slay the Spire 2',
    steamAppId: '2868840',
    preferSteamLaunch: true,
    folderName: 'Slay the Spire 2',
    exeName: 'SlayTheSpire2.exe',
    protocol: 'neuro-sdk',
    processHints: ['SlayTheSpire2', 'Slay the Spire 2'],
    windowHints: ['Slay the Spire 2', 'SlayTheSpire2', '杀戮尖塔'],
    checkMod(gameDir) {
      const dll = path.join(gameDir, 'mods', 'neuro-sts2.dll')
      if (fs.existsSync(dll) && fs.existsSync(path.join(gameDir,'mods/neuro-sts2.json'))) return { ready: true, note: 'neuro-sts2 模组已就绪（通过 Steam 自动拉起并直连）' }
      return { ready: false, note: '未检测到 mods/neuro-sts2.dll（请先安装适配模组）' }
    },
    readVersion(gameDir) {
      try {
        const infoPath = path.join(gameDir, 'release_info.json')
        if (fs.existsSync(infoPath)) {
          const j = JSON.parse(fs.readFileSync(infoPath, 'utf8'))
          if (typeof j.version === 'string') return j.version
        }
      } catch {}
      return ''
    },
  },
  {
    id: 'balatro',
    name: '小丑牌',
    englishName: 'Balatro',
    steamAppId: '2379780',
    preferSteamLaunch: false,
    folderName: 'Balatro',
    exeName: 'Balatro.exe',
    protocol: 'balatro-rpc',
    processHints: ['Balatro'],
    windowHints: ['Balatro', '小丑牌'],
    checkMod(gameDir) {
      const winmm = path.join(gameDir, 'winmm.dll')
      const appData = process.env.APPDATA || ''
      const botDir = path.join(appData, 'Balatro', 'Mods', 'balatrobot')
      if (fs.existsSync(winmm) && ['balatrobot.lua','balatrobot.json','../smods/manifest.json'].every(n=>fs.existsSync(path.join(botDir,n)))) {
        return { ready: true, note: 'BalatroBot 已就绪，软件启动时自动托管内置桥接' }
      }
      if (!fs.existsSync(winmm)) return { ready: false, note: '未检测到 Lovely (winmm.dll)' }
      return { ready: false, note: '未检测到完整的 Steamodded 或 BalatroBot' }
    },
  },
  {
    id: 'inscryption',
    name: '邪恶冥刻',
    englishName: 'Inscryption',
    steamAppId: '1092790',
    preferSteamLaunch: true,
    folderName: 'Inscryption',
    exeName: 'Inscryption.exe',
    protocol: 'neuro-sdk',
    processHints: ['Inscryption'],
    windowHints: ['Inscryption', '邪恶冥刻'],
    checkMod(gameDir) {
      const bep = path.join(gameDir, 'BepInEx', 'plugins')
      if (fs.existsSync(path.join(bep,'NeuroInscryption.dll')) && fs.existsSync(path.join(gameDir,'winhttp.dll')) && fs.existsSync(path.join(gameDir,'BepInEx/core/BepInEx.Unity.Mono.dll'))) return { ready:true,note:'NeuroInscryption 会自动进入挑战并写入 .neuro 分档，中枢暂停仅拦截中枢指令' }
      return { ready: false, note: '需先安装社区 Neuro SDK 适配模组' }
    },
  },
  {
    id:'stardew', name:'星露谷物语', englishName:'Stardew Valley', steamAppId:'413150',
    folderName:'Stardew Valley',exeName:'Stardew Valley.exe',protocol:'stardew-http',
    processHints:['Stardew Valley','StardewModdingAPI'],windowHints:['Stardew Valley'],
    checkMod(dir){
      const ready=['StardewModdingAPI.exe','StardewModdingAPI.deps.json','Mods/JunimoBridge/JunimoBridge.dll','Mods/JunimoBridge/FSharp.Core.dll','Mods/JunimoBridge/manifest.json'].every(f=>fs.existsSync(path.join(dir,f)))
      return {ready,note:ready?'SMAPI + JunimoBridge · 本机 7850 无鉴权，支持状态读取和转向':'未检测到完整 SMAPI + JunimoBridge，可先使用独立画框'}
    }
  },
  {
    id:'scorchpot',name:'喂龙高手',englishName:'Feed the Scorchpot',steamAppId:'3966510',
    preferSteamLaunch:true,folderName:'Scorchpot',exeName:'Scorchpot.exe',protocol:'window',
    processHints:['Scorchpot'],windowHints:['Scorchpot','喂龙高手'],
    checkMod:()=>({ready:false,note:'仅启动和画框，不读取局面、不发送动作'})
  },
]

export function identifyGameId(rawGameName: string): string {
  const clean = String(rawGameName || '').trim().toLowerCase()
  if (!clean) return 'unknown'
  if (/^custom-[a-z0-9\u4e00-\u9fff-]+$/.test(clean)) return clean.slice(0,64)
  if (/slay\s*the\s*spire\s*2|sts2|杀戮尖塔\s*2/.test(clean)) return 'sts2'
  if (/balatro|小丑牌/.test(clean)) return 'balatro'
  if (/^stardew( valley)?$|星露谷物语/.test(clean)) return 'stardew'
  if (/scorchpot|喂龙高手/.test(clean)) return 'scorchpot'
  if (/inscryption|邪恶[冥铭]刻/.test(clean)) return 'inscryption'
  if (/mockspire|模拟/.test(clean)) return 'mock-spire'
  return clean.replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'custom-game'
}

export function getDisplayGameName(rawGameName: string, gameId?: string): string {
  const id = gameId || identifyGameId(rawGameName)
  const hit = CATALOG.find(c => c.id === id)
  if (hit) return hit.name
  if (id === 'mock-spire') return '模拟牌桌'
  return rawGameName || '未知游戏'
}

export function parseSteamLibraryPaths(vdfText: string): string[] {
  const paths: string[] = []
  const re = /"(?:path|\d+)"\s+"([a-z]:[\\/][^"\r\n]*)"/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(vdfText))) {
    const p = m[1].replace(/\\\\/g, '\\').trim()
    if (p && !paths.some(x => x.toLowerCase() === p.toLowerCase())) paths.push(p)
  }
  return paths
}

function querySteamRootFromRegistry(): string {
  if (process.platform !== 'win32') return ''
  try {
    const r = spawnSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2500,
    })
    if (r.status === 0 && r.stdout) {
      const m = r.stdout.match(/SteamPath\s+REG_\w+\s+(.+)/i)
      if (m && !m[1].includes('\uFFFD')) return m[1].trim().replace(/\//g, '\\')
      if(m){
        const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
          '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); (Get-ItemProperty -LiteralPath HKCU:\\Software\\Valve\\Steam).SteamPath'],
          {encoding:'utf8',windowsHide:true,timeout:2500})
        if(result.status===0) return result.stdout.trim().replace(/\//g,'\\')
      }
    }
  } catch {}
  return ''
}

export function discoverSteamLibraries(): string[] {
  const roots = new Set<string>()
  const add = (p: string) => {
    if (!p) return
    let norm = path.normalize(p)
    if (/^[a-z]:\\/.test(norm)) norm = norm[0].toUpperCase() + norm.slice(1)
    if (/^[A-Za-z]:\\/.test(norm) && ![...roots].some(r=>r.toLowerCase()===norm.toLowerCase()) && fs.existsSync(norm)) roots.add(norm)
  }
  const steamRoot = querySteamRootFromRegistry()
  add(steamRoot)
  for(const root of [steamRoot,'D:\\Steam','E:\\Steam','C:\\Program Files (x86)\\Steam'].filter(Boolean)) {
    if(!root) continue
    // The Steam client holds artwork even when every game is on a different drive.
    add(root)
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf')
    try {
      const stat=fs.lstatSync(vdf)
      if(stat.isFile() && stat.size<=4*1024*1024)
        for (const p of parseSteamLibraryPaths(fs.readFileSync(vdf, 'utf8'))) add(p)
    } catch { /* optional library */ }
  }
  for (const fallback of [
    'C:\\Program Files (x86)\\Steam',
    'C:\\SteamLibrary',
    'D:\\Steam',
    'D:\\SteamLibrary',
    'E:\\Steam',
    'E:\\SteamLibrary',
  ]) {
    add(fallback)
  }
  return [...roots]
}

export function findSteamExe(): string {
  const candidates: string[] = []
  const regRoot = querySteamRootFromRegistry()
  if (regRoot) candidates.push(path.join(regRoot, 'steam.exe'))
  candidates.push(
    'C:\\Program Files (x86)\\Steam\\steam.exe',
    'D:\\Steam\\steam.exe',
    'E:\\Steam\\steam.exe'
  )
  for (const c of candidates) {
    if (validExe(c)) return c
  }
  return ''
}

export function shouldUseSteamLaunch(game: Pick<GameRecord, 'steamAppId' | 'launchViaSteam' | 'exePath'> & Partial<GameRecord>): boolean {
  if(game.protocol==='window' && game.customPath)return false
  if (game.protocol==='stardew-http' && game.modReady) return false
  if (!game.steamAppId) return false
  if (game.launchViaSteam) return true
  if (game.exePath) {
    const appIdFile = path.join(path.dirname(game.exePath), 'steam_appid.txt')
    if (!fs.existsSync(appIdFile)) return true
  }
  return false
}

export function syncUserNeuroWsUrl(wsUrl: string): boolean {
  if (process.platform !== 'win32') return false
  if (!/^ws:\/\/(127\.0\.0\.1|localhost):\d+$/i.test(wsUrl)) return false
  try {
    const q = spawnSync('reg', ['query', 'HKCU\\Environment', '/v', 'NEURO_SDK_WS_URL'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2500,
    })
    if (q.status === 0 && q.stdout && q.stdout.trim().split(/\s+/).at(-1)===wsUrl) {
      return true
    }
    const r = spawnSync('reg', ['add', 'HKCU\\Environment', '/v', 'NEURO_SDK_WS_URL', '/t', 'REG_SZ', '/d', wsUrl, '/f'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2500,
    })
    return r.status === 0
  } catch {
    return false
  }
}

function listRunningProcessNames(): Set<string> {
  const out = new Set<string>()
  if (process.platform !== 'win32') return out
  try {
    const r = spawnSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 2500 })
    if (r.status === 0 && r.stdout) {
      for (const line of r.stdout.split(/\r?\n/)) {
        const m = line.match(/^"([^"]+)"/)
        if (m) out.add(m[1].replace(/\.exe$/i, '').toLowerCase())
      }
    }
  } catch {}
  return out
}

export function probeGameProcess(game:GameRecord):Promise<boolean|undefined> {
  if(process.platform!=='win32') return Promise.resolve(undefined)
  return new Promise(resolve=>{
    // Use a constant script: never interpolate a user-supplied game or path into PowerShell.
    execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Get-Process | ForEach-Object { $_.ProcessName }'],
      {windowsHide:true,timeout:3500,encoding:'utf8'},(error,out)=>{
        if(error || !out.trim()) return resolve(undefined)
        const names=new Set(out.trim().toLowerCase().split(/\r?\n/))
        resolve(game.processHints.some(h=>names.has(h.toLowerCase())))
      })
  })
}

function validExe(file:string) {
  try {return typeof file==='string' && /\.exe$/i.test(file) && path.isAbsolute(file) && !!fs.statSync(file,{throwIfNoEntry:false})?.isFile()}
  catch {return false}
}

export function matchesGame(game:GameRecord, id:string, raw:string) {
  if(game.id===id) return true
  if(game.builtin) return false
  if(game.protocol==='balatro-rpc') return id==='balatro'
  const normalize=(name:string)=>name.trim().toLowerCase().replace(/[\s_-]+/g,'')
  return [game.name,...game.processHints].some(name=>normalize(raw)===normalize(name))
}

type SavedRegistry = {
  overrides: Record<string, { exePath?: string; args?: string[]; protocol?: GameProtocol }>
  custom: Array<{ id: string; name: string; exePath: string; args?: string[]; protocol?: GameProtocol; windowHints?: string[] }>
}

export class GameLibrary {
  private registryDamaged=false
  private launchGeneration=0
  private registryPath: string
  private saved: SavedRegistry = { overrides: {}, custom: [] }
  private cached: GameRecord[] = []
  private libraries: string[] = []
  get steamRoots():readonly string[]{ return this.libraries }
  private farm?:JunimoBridge
  private balatroBridge?: ManagedBalatroBridge
  private launchStatus = ''

  constructor(
    private home: string,
    private onStatus?: (msg: string) => void,
    private openExternal?: (url: string) => Promise<void>,
    private onGameExited?: (gameId: string) => void,
    private isolatedMode=false,
    private documents=path.join(process.env.USERPROFILE||'', 'Documents')
  ) {
    this.registryPath = path.join(home, 'games-registry.json')
    this.load()
    this.scan()
  }

  private load() {
    if (fs.existsSync(this.registryPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.registryPath, 'utf8'))
        if(!raw || !Array.isArray(raw.custom) || !raw.overrides || typeof raw.overrides!=='object' || Array.isArray(raw.overrides) ||
          raw.custom.some((c:any)=>typeof c?.id!=='string' || !c.id.startsWith('custom-') || typeof c.exePath!=='string' || typeof c.name!=='string')) throw Error()
        this.saved = {
          overrides: raw.overrides && typeof raw.overrides === 'object' ? raw.overrides : {},
          custom: Array.isArray(raw.custom) ? raw.custom : [],
        }
      } catch {
        this.registryDamaged=true
        this.launchStatus='游戏列表读取异常，请检查备份，已禁止覆盖'
        this.saved = { overrides: {}, custom: [] }
      }
    }
  }

  private persist(next:SavedRegistry) {
    if(this.registryDamaged) throw Error('游戏列表读取异常，请先恢复备份')
    atomic(this.registryPath, JSON.stringify(next, null, 2))
    this.saved=next
  }

  get status() {
    return this.launchStatus
  }

  private setStatus(msg: string) {
    this.launchStatus = msg
    this.onStatus?.(msg)
  }

  scan(refreshCache=true): GameRecord[] {
    const libraries = discoverSteamLibraries()
    const apps=readSteamApps(libraries)
    const running = listRunningProcessNames()
    const results: GameRecord[] = []

    for (const item of CATALOG) {
      const ov = this.saved.overrides[item.id]
      const manifest=apps.get(item.steamAppId!)
      let detectedPath = manifest && validExe(path.join(manifest.folder,item.exeName))?path.join(manifest.folder,item.exeName):''
      for (const lib of libraries) {
        const candidate = path.join(lib, 'steamapps', 'common', item.folderName, item.exeName)
        if (!detectedPath && validExe(candidate)) {
          detectedPath = candidate
          break
        }
      }
      const customPath = Boolean(ov?.exePath && validExe(ov.exePath))
      const chosenPath = customPath ? ov.exePath! : detectedPath
      const detected = validExe(chosenPath)
      const gameDir = detected ? path.dirname(chosenPath) : ''
      const mod = detected ? item.checkMod(gameDir) : { ready: false, note: '未自动检测到安装路径，可点「绑定路径」手动指定 .exe' }
      const gameVersion = detected && item.readVersion ? item.readVersion(gameDir) : ''
      const processHints = customPath && item.id!=='stardew' ? [path.basename(chosenPath,path.extname(chosenPath))] : item.processHints
      const isRunning = processHints.some(h => running.has(h.toLowerCase()))
      const hasSteamAppIdFile = detected && fs.existsSync(path.join(gameDir, 'steam_appid.txt'))
      const launchViaSteam = Boolean(!(mod.ready && item.id==='stardew' || item.protocol==='window' && customPath) && item.steamAppId && (item.preferSteamLaunch || !hasSteamAppIdFile))

      // Only include optional catalog games (like Inscryption) if detected or manually bound; always include STS2 and Balatro
      if (!detected && item.id !== 'sts2' && item.id !== 'balatro') continue

      results.push({
        id: item.id,
        tier:'adapted',community:sourceFor(item.steamAppId!),
        installDir:gameDir,
        canRestore:fs.existsSync(path.join(this.home,'installations',item.id+'.json')),
        canInstall:detected && item.id!=='scorchpot' && path.basename(gameDir).toLowerCase()===item.folderName.toLowerCase() && (!customPath || path.resolve(chosenPath).toLowerCase()===path.resolve(detectedPath).toLowerCase()),
        windowOnly:item.protocol==='window',
        name: item.name,
        englishName: item.englishName,
        steamAppId: item.steamAppId,
        launchViaSteam,
        gameVersion,
        protocol: ov?.protocol || item.protocol,
        exePath: chosenPath,
        customPath,
        args: Array.isArray(ov?.args) ? ov.args : [],
        processHints,
        windowHints: item.windowHints,
        builtin: true,
        detected,
        modReady: mod.ready,
        modNote: mod.note,
        running: isRunning,
      })
    }

    for(const [appId,app] of apps){
      if(results.some(g=>g.steamAppId===appId))continue
      const id='steam-'+appId,community=sourceFor(appId),bound=this.saved.overrides[id]?.exePath
      const exePath=bound && validExe(bound)?bound:''
      const hints=exePath?[path.parse(exePath).name]:[]
      const terraria=appId==='105600',spire=appId==='646570'
      const installDir=terraria?path.join(this.documents,'My Games/Terraria/tModLoader/ModSources'):app.folder
      const canRestore=(terraria||spire)&&fs.existsSync(path.join(this.home,'installations',id+'.json'))
      const canInstall=terraria ? path.isAbsolute(installDir) && !installDir.startsWith('\\\\') && fs.existsSync(installDir) :
        spire && /^SlayTheSpire$/i.test(path.basename(app.folder)) && fs.existsSync(path.join(app.folder,'desktop-1.0.jar'))
      const note=terraria ? '仅部署源码，需在 tModLoader 内构建并启用，再单独开启 WebSocket。未验证直连' :
        spire?'仅部署 CommunicationMod.jar，需 ModTheSpire、BaseMod 和独立控制程序':''
      results.push({id,name:app.name,englishName:app.name,steamAppId:appId,installDir,canInstall,canRestore,
        launchViaSteam:!exePath,exePath,customPath:!!exePath,builtin:true,detected:true,processHints:hints,
        windowHints:[app.name],tier:community?'community':'other',community,
        modReady:false,modNote:note?note:community?'社区项目 · 请先核对依赖与游戏版本，未验证直连':'绑定主程序后可启动和嵌框',
        windowOnly:!community,protocol:'window',args:[],running:hints.some(h=>running.has(h.toLowerCase()))})
    }
    for (const c of this.saved.custom) {
      const exists = validExe(c.exePath)
      const baseName = c.exePath ? path.basename(c.exePath, path.extname(c.exePath)) : ''
      const hints = c.windowHints?.length ? c.windowHints : [c.name, baseName].filter(Boolean)
      results.push({
        id: c.id,
        name: c.name,
        englishName: c.name,
        launchViaSteam: false,
        protocol: c.protocol || 'neuro-sdk',
        exePath: c.exePath,
        customPath: true,
        args: Array.isArray(c.args) ? c.args : [],
        processHints: [baseName].filter(Boolean),
        windowHints: hints,
        builtin: false,
        detected: exists,
        modReady: exists,
        modNote: exists ? '已手动绑定可执行文件，启动时自动注入 NEURO_SDK_WS_URL' : '绑定的文件不存在，请重新指定路径',
        running: baseName ? running.has(baseName.toLowerCase()) : false,
      })
    }

    if(refreshCache) { this.cached = results; this.libraries = libraries }
    return results
  }

  list(): GameRecord[] {
    return this.cached.slice()
  }

  get(gameId: string): GameRecord | undefined {
    return this.cached.find(g => g.id === gameId)
  }

  bindPath(gameId: string, exePath: string): GameRecord[] {
    const clean = String(exePath || '').trim()
    if (!validExe(clean)) throw Error('请选择存在的 .exe 文件')
    const next=structuredClone(this.saved)
    const isCatalog = CATALOG.some(c => c.id === gameId) || !!this.cached.find(g=>g.id===gameId && /^steam-\d+$/.test(g.id))
    if (isCatalog) {
      next.overrides[gameId] = { ...next.overrides[gameId], exePath: clean }
    } else {
      const idx = this.saved.custom.findIndex(c => c.id === gameId)
      if (idx === -1) throw Error('未找到对应的自定义游戏')
      next.custom[idx].exePath = clean
    }
    this.persist(next)
    return this.scan()
  }

  addCustomGame({ name, exePath, protocol = 'neuro-sdk', args = [] }: { name: string; exePath: string; protocol?: GameProtocol; args?: string[] }): GameRecord {
    const cleanName = String(name || '').trim().slice(0, 48)
    const cleanPath = String(exePath || '').trim()
    if (!cleanName) throw Error('请输入游戏名称')
    if (!validExe(cleanPath)) throw Error('请选择有效的游戏可执行文件 (.exe)')
    const id = 'custom-' + identifyGameId(cleanName).slice(0,48) + '-' + require('node:crypto').randomUUID().slice(0,8)
    const next=structuredClone(this.saved)
    next.custom.push({
      id,
      name: cleanName,
      exePath: cleanPath,
      protocol: protocol === 'balatro-rpc' ? 'balatro-rpc' : 'neuro-sdk',
      args: Array.isArray(args) ? args.map(String) : [],
    })
    this.persist(next)
    const list = this.scan()
    return list.find(g => g.id === id)!
  }

  removeCustomGame(gameId: string): GameRecord[] {
    this.persist({...this.saved,custom:this.saved.custom.filter(c=>c.id!==gameId)})
    return this.scan()
  }

  stopBridges() {
    this.launchGeneration++
    this.farm?.stop();this.farm=undefined
    if (this.balatroBridge) {
      this.balatroBridge.stop()
      this.balatroBridge = undefined
    }
  }

  hasActiveBalatroBridge(): boolean {
    return Boolean(this.balatroBridge?.active)
  }

  async probeActiveBridge(): Promise<boolean> {
    if (!this.balatroBridge) return false
    return this.balatroBridge.probeAliveAndDisconnectIfGone()
  }

  clearStatus() {
    this.launchStatus = ''
  }

  async launch(gameId: string, wsUrl: string, spawning?:()=>void): Promise<{ game: GameRecord; alreadyRunning: boolean; message: string }> {
    this.scan()
    const record=this.get(gameId)
    // A missing loader must not make the “先以画框试玩” path wait for a handshake.
    const game=record && {...record,windowOnly:record.protocol==='window'||(record.tier==='adapted'&&!record.modReady)}
    if (!game) throw Error('未找到该游戏条目')
    if (game.tier==='community') throw Error('社区纸套仅支持安装预览')
    if (!validExe(game.exePath)) {
      throw Error(`尚未找到《${game.name}》的可执行文件，请先点击「绑定路径」指定 .exe`)
    }

    this.stopBridges()
    const epoch=this.launchGeneration
    const check=()=>{if(epoch!==this.launchGeneration)throw Error('启动请求已取消')}
    const start=async (exe:string,args:string[],options:import('node:child_process').SpawnOptions)=>{
      check()
      try {
        await new Promise<void>((resolve,reject)=>{
          const child=spawn(exe,args,options)
          child.once('error',reject)
          child.once('spawn',()=>{child.unref();resolve()})
        })
      } catch{
        if(epoch===this.launchGeneration)this.stopBridges()
        throw Error('游戏启动失败，请检查启动路径和权限')
      }
      check()
    }
    const alreadyRunning = !!game.running || (await probeGameProcess(game)===true)
    check()
    spawning?.()

    if (game.protocol === 'balatro-rpc' && !game.windowOnly) {
      const bridge = new ManagedBalatroBridge(
        wsUrl,
        'http://127.0.0.1:12346',
        msg => {if(epoch===this.launchGeneration)this.setStatus(msg)},
        () => {
          if (this.balatroBridge !== bridge || epoch!==this.launchGeneration) return
          this.balatroBridge = undefined
          this.onGameExited?.(game.id)
        }
      )
      this.balatroBridge = bridge
      const rpcAlive = await bridge.checkHealth()
      check()
      if (!alreadyRunning && !rpcAlive) {
        await start(game.exePath, game.args, {
          cwd: path.dirname(game.exePath),
          env: { ...process.env, NEURO_SDK_WS_URL: wsUrl },
          detached: true,
          stdio: 'ignore',
        })
        this.setStatus(`已启动《${game.name}》，正在自动拉起内置桥接…`)
      } else {
        this.setStatus(`检测到《${game.name}》已在运行，正在自动连接内置桥接…`)
      }
      bridge.start()
      return {
        game,
        alreadyRunning: alreadyRunning || rpcAlive,
        message: alreadyRunning || rpcAlive ? `《${game.name}》已在运行，正自动接入中枢` : `已启动《${game.name}》并拉起内置桥接，稍候自动连接`,
      }
    }

    if(game.protocol==='stardew-http' && game.modReady){
      if(!alreadyRunning) await start(path.join(path.dirname(game.exePath),'StardewModdingAPI.exe'),[],{
        // SMAPI sets Console.Title before logging. Neither DETACHED_PROCESS nor CREATE_NO_WINDOW
        // provides that console. start() still unreferences the child after a successful spawn.
        cwd:path.dirname(game.exePath),detached:false,stdio:'ignore',windowsHide:false
      })
      check()
      this.farm=new JunimoBridge(wsUrl,()=>{if(epoch===this.launchGeneration)this.onGameExited?.(game.id)})
      this.farm.start()
      return {game,alreadyRunning,message:'正在连接本机 JunimoBridge'}
    }
    // Standard neuro-sdk direct game (e.g. Slay the Spire 2)
    if (!alreadyRunning) {
      if (shouldUseSteamLaunch(game) && game.steamAppId) {
        if(!this.isolatedMode && !game.windowOnly) syncUserNeuroWsUrl(wsUrl)
        const steamExe = findSteamExe()
        if (steamExe) {
          await start(steamExe, ['-applaunch', game.steamAppId, ...game.args], {
            env: game.windowOnly?process.env:{ ...process.env, NEURO_SDK_WS_URL: wsUrl },
            detached: true,
            stdio: 'ignore',
          })
          if(game.windowOnly)return {game,alreadyRunning:false,message:'正在等待游戏窗口 · 仅画框'}
          this.setStatus(`已通过 Steam 启动《${game.name}》（AppID ${game.steamAppId}），等待模组自动接入 ${wsUrl}…`)
          return {
            game,
            alreadyRunning: false,
            message: `已通过 Steam 启动《${game.name}》，等待自动连回中枢并嵌入画框`,
          }
        }
        if (this.openExternal) {
          await this.openExternal(`steam://rungameid/${game.steamAppId}`)
          check()
          if(game.windowOnly)return {game,alreadyRunning:false,message:'正在等待游戏窗口 · 仅画框'}
          this.setStatus(`已调用 Steam 协议启动《${game.name}》，等待模组自动接入 ${wsUrl}…`)
          return {
            game,
            alreadyRunning: false,
            message: `已调用 Steam 启动《${game.name}》，等待自动连回中枢并嵌入画框`,
          }
        }
      }

      await start(game.exePath, game.args, {
        cwd: path.dirname(game.exePath),
        env: game.windowOnly?process.env:{ ...process.env, NEURO_SDK_WS_URL: wsUrl },
        detached: true,
        stdio: 'ignore',
      })
      if(game.windowOnly)return {game,alreadyRunning:false,message:'等待游戏窗口 · 仅画框'}
      this.setStatus(`已启动《${game.name}》（注入 ${wsUrl}），等待游戏握手…`)
      return { game, alreadyRunning: false, message: `已启动《${game.name}》，等待游戏自动接入中枢` }
    } else {
      if(game.windowOnly)return {game,alreadyRunning:true,message:'已在运行 · 仅画框'}
      this.setStatus(`《${game.name}》已在运行，正自动接管并嵌入画框`)
      return { game, alreadyRunning: true, message: `检测到《${game.name}》正在运行` }
    }
  }
}
