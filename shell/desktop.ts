import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { atomic } from './updates'

function argument(argv: string[], key: string) {
  const hits = argv.filter(a => a === key || a.startsWith(key + '='))
  if (!hits.length) return undefined
  const value = hits[0].slice(key.length + 1)
  if (hits.length !== 1 || !value.trim()) throw Error(`${key} 需要一个有效值`)
  return value
}

export function bootOptions(argv: string[], normal: string, temp: string, cwd: string) {
  const test = argv.includes('--self-check')
  const data = argument(argv, '--data-dir')
  const raw = argument(argv, '--ws-port')
  if (raw !== undefined && (!/^\d{1,5}$/.test(raw) || +raw > 65535)) throw Error('请指定 0 到 65535 的整数端口')
  let home = normal
  if (data) {
    if (/^[\\/]{2}|^[a-z]:(?![\\/])/i.test(data) || /[<>:"|?*\x00-\x1f]/.test(data.replace(/^[a-z]:/i,'')) ||
        data.split(/[\\/]/).some(p => p !== '.' && p !== '..' && (/[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))))
      throw Error('隔离目录名称无效，请使用本地目录')
    home = path.resolve(cwd, data)
    const invalid = () => { throw Error('请选择独立的本地数据目录，不能使用正式数据目录、文件或目录链接') }
    const inside = (a:string,b:string) => {
      const rel = path.relative(a,b)
      return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
    }
    if (inside(normal,home) || inside(home,normal) || home === path.parse(home).root) invalid()
    // Reject aliases and junctions before creating anything, including a missing child under a link.
    for (let dir = home; dir !== path.dirname(dir); dir = path.dirname(dir)) {
      const stat = fs.lstatSync(dir, {throwIfNoEntry:false})
      if (stat && (!stat.isDirectory() || stat.isSymbolicLink() || path.relative(fs.realpathSync.native(dir),dir))) invalid()
    }
    // Include nested game libraries, session caches, and update slots in reused profiles.
    const pending=fs.existsSync(home)?[home]:[]
    while(pending.length) {
      const dir=pending.pop()!
      for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {
        if(entry.isSymbolicLink()) invalid()
        if(entry.isDirectory()) pending.push(path.join(dir,entry.name))
      }
    }
  }
  if (test) home = path.join(data ? home : temp, 'IndieCheck-' + randomUUID())
  return {test, home, isolatedMode: test || !!data, wsPort: raw === undefined ? (test ? 0 : 8000) : Number(raw)}
}

export const uiDefaults = {animationsEnabled:true, soundEnabled:false, reduceMotion:false}
type Preferences = typeof uiDefaults
type Rect = Electron.Rectangle

export function safeBounds(saved: Rect | undefined, primary: Rect, areas: Rect[]) {
  const valid = saved && [saved.x,saved.y,saved.width,saved.height].every(Number.isSafeInteger) && saved.width>0 && saved.height>0
  let area = primary, best = 0
  if (valid) for (const a of areas) {
    const w = Math.min(a.x+a.width,saved.x+saved.width)-Math.max(a.x,saved.x)
    const h = Math.min(a.y+a.height,saved.y+saved.height)-Math.max(a.y,saved.y)
    if (w>=80 && h>=40 && w*h>best) { best=w*h; area=a }
  }
  const width = Math.min(area.width, Math.max(960, valid ? saved.width : 1320))
  const height = Math.min(area.height, Math.max(640, valid ? saved.height : 840))
  return {width,height,
    x: area.x + (best ? Math.min(area.width-width,Math.max(0,saved!.x-area.x)) : Math.round((area.width-width)/2)),
    y: area.y + (best ? Math.min(area.height-height,Math.max(0,saved!.y-area.y)) : Math.round((area.height-height)/2))}
}

export class DesktopPrefs {
  private file: string
  private damaged = false
  uiPrefs = {...uiDefaults}
  windowBounds?: Rect
  constructor(home:string) {
    this.file = path.join(home,'desktop.json')
    try {
      const saved = JSON.parse(fs.readFileSync(this.file,'utf8'))
      this.uiPrefs = this.merge(saved.uiPrefs)
      this.windowBounds = saved.windowBounds
    } catch(e:any) { this.damaged = e.code !== 'ENOENT' }
  }
  private merge(patch:Partial<Preferences>) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('请提供界面开关')
    const next = {...this.uiPrefs}
    for (const key of Object.keys(patch) as (keyof Preferences)[]) {
      if (!Object.hasOwn(uiDefaults,key) || typeof patch[key] !== 'boolean') throw Error('无效的界面开关')
      next[key] = patch[key]!
    }
    return next
  }
  save(patch:Partial<Preferences>, windowBounds = this.windowBounds) {
    if (this.damaged) throw Error('界面偏好文件损坏，已停止覆盖')
    const uiPrefs = this.merge(patch)
    atomic(this.file, JSON.stringify({uiPrefs,windowBounds}))
    this.windowBounds = windowBounds
    return this.uiPrefs = uiPrefs
  }
}

export function reveal(win?: Pick<Electron.BrowserWindow,'isDestroyed'|'isMinimized'|'restore'|'show'|'focus'>) {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

export function requestSignal(signal:AbortSignal, other?:AbortSignal|null) {
  return other ? AbortSignal.any([other,signal]) : signal
}

export function keyBinding(cfg:{encrypted?:string;provider:string;baseUrl:string;keyBaseUrl?:string}, provider:string, baseUrl:string, clear:boolean) {
  const bound = cfg.keyBaseUrl || (cfg.provider==='ollama' ? '' : cfg.baseUrl)
  const changed = !!cfg.encrypted && provider==='openai' && bound!==baseUrl && !clear
  return {changed, encrypted: clear || changed ? '' : cfg.encrypted || '', keyBaseUrl:clear ? '' : provider==='openai' ? baseUrl : bound}
}

export function diagnostics(input: {
  games: Array<{id:string;name:string;tier?:string;windowOnly?:boolean;detected:boolean;modReady:boolean;modNote:string;running?:boolean}>
  libraries: Array<{gameId:string;playbookError:boolean;weightsError:boolean}>
  steamAvailable:boolean; ws:{listening:boolean;port:number}; mcp:{running:boolean;port:number;enabled:boolean}
  encrypted?:string; encryptionAvailable:boolean; bounds:Rect; scaleFactor:number
  version:string; builtin:boolean; serial:number; high:number; isolatedMode:boolean
}) {
  const {games,libraries,steamAvailable,ws,mcp,encryptionAvailable,bounds,scaleFactor,version,builtin,serial,high,isolatedMode}=input
  return {
    isolatedMode,steamAvailable,
    games:games.map(({id,name,detected,modReady,modNote,running,tier,windowOnly})=>({id,name,detected,modReady,modNote,running:!!running,...(tier?{tier,windowOnly:!!windowOnly}:{})})),
    libraries, ws:{listening:ws.listening,port:ws.port}, mcp:{running:mcp.running,port:mcp.port,enabled:mcp.enabled},
    storage:{encryptionAvailable,hasKey:!!input.encrypted},
    window:{width:bounds.width,height:bounds.height,scaleFactor},
    runtime:{version,source:builtin?'builtin':'update',serial,highestSerial:high},
  }
}
