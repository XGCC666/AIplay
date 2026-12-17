import fs from 'node:fs'
import path from 'node:path'
import { randomUUID, createHash, verify } from 'node:crypto'
import { Script } from 'node:vm'

export const SHELL_API_VERSION = 2

export const hash = (s: Buffer | string) => createHash('sha256').update(s).digest('hex')
export function atomic(out: string, content: string) {
  const t = out + '.' + randomUUID() + '.part'
  const fd = fs.openSync(t,'wx')
  try {
    try { fs.writeFileSync(fd,content) } finally { fs.closeSync(fd) }
    fs.renameSync(t,out)
  } catch (e) {
    try { fs.unlinkSync(t) } catch {}
    throw e
  }
}
export const LIMIT = 8 * 1024 * 1024

export async function download(input: string) {
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw Error('请输入不含凭证或查询参数的 HTTPS 发布文件地址')
  }
  const signal=AbortSignal.timeout(30000)
  const release=url.host==='github.com' && /^\/[-\w.]+\/[-\w.]+\/releases\/(?:latest\/download|download\/[^/]+)\/[^/]+\.hub$/i.test(url.pathname)
  const request=(to:URL,manual:boolean)=>fetch(to,{redirect:manual?'manual':'error',signal,credentials:'omit'})
  let r=await request(url,release)
  const redirects=[301,302,303,307,308]
  const latest='/releases/latest/download/'
  // /latest/download/foo.hub may resolve to the same repo's tagged release first.
  if(release && url.pathname.includes(latest) && redirects.includes(r.status)){
    const next=new URL(r.headers.get('location')||'',url)
    const [project,file]=url.pathname.split(latest)
    const prefix=project+'/releases/download/'
    const parts=next.pathname.slice(prefix.length).split('/')
    if(next.origin===url.origin && !next.username && !next.password && !next.search && !next.hash &&
       next.pathname.startsWith(prefix) && parts.length===2 && parts[0] && parts[1]===file){
      await r.body?.cancel()
      r=await request(next,true)
    }
  }
  if(release && redirects.includes(r.status)){
    await r.body?.cancel()
    const next=new URL(r.headers.get('location')||'',url)
    if(next.protocol!=='https:' || next.host!=='release-assets.githubusercontent.com' || next.username || next.password || next.hash)throw Error('更新跳转不在发行文件域名内')
    r=await request(next,false)
  }
  if (!r.ok || !r.body) throw Error('无法读取发布文件 ' + r.status)
  const chunks: Buffer[] = []
  let size = 0
  for await (const b of r.body as any) {
    size += b.length
    if (size > LIMIT) throw Error('更新超过 8 MiB')
    chunks.push(Buffer.from(b))
  }
  return Buffer.concat(chunks)
}

export function manifest(dir: string) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'runtime-manifest.json'), 'utf8'))
  if (
    !Number.isInteger(m.minShellApiVersion) ||
    m.minShellApiVersion !== SHELL_API_VERSION ||
    !Number.isInteger(m.maxShellApiVersion) || m.maxShellApiVersion < SHELL_API_VERSION ||
    !/^\d+\.\d+\.\d+$/.test(m.runtimeVersion)
  ) {
    throw Error('壳接口版本不兼容，请下载新版程序')
  }
  const expected = {
    brain: './brain/brain.js',
    contracts: './contracts.js',
    ui: './ui/index.html',
    mockGame: './mock-game/client.js',
  }
  for (const [k, f] of Object.entries(expected)) {
    if (m.entries?.[k] !== f || !fs.existsSync(path.join(dir, f))) throw Error('入口不匹配 ' + k)
  }
  return m
}

function unpack(raw: Buffer, key: string) {
  if (raw.length > LIMIT) throw Error('更新过大')
  const { payload, signature } = JSON.parse(raw.toString('utf8'))
  if (typeof payload !== 'string' || !verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64'))) {
    throw Error('更新签名无效')
  }
  const { serial, files, product } = JSON.parse(payload)
  if (product !== 'IndieAIHub' || !Number.isSafeInteger(serial) || serial < 1 || !Array.isArray(files) || files.length > 256) {
    throw Error('发布信息有误')
  }
  const seen = new Set<string>()
  for (const f of files) {
    const n = f.name
    if (
      typeof n !== 'string' ||
      n.length > 140 ||
      !/^([a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(js|cjs|html|css|svg|json|md|png|webp|woff2|txt)$/i.test(n) ||
      /(^|\/)(node_modules|con|prn|aux|nul|com\d|lpt\d)(\.|\/)/i.test(n) ||
      seen.has(n.toLowerCase())
    ) {
      throw Error('更新路径无效')
    }
    seen.add(n.toLowerCase())
    const buf = Buffer.from(f.body, 'base64')
    if (hash(buf) !== f.sha256) throw Error('文件摘要不符')
    if (/\.(js|cjs)$/.test(n)) new Script(buf.toString('utf8'), { filename: n })
    f.content = buf
  }
  return { serial, files }
}

type Slot = { current: string; previous: string; testing: boolean; high: number }
const clean = (): Slot => ({ current: '', previous: '', testing: false, high: 0 })

// On some Windows builds recursive rmSync can silently leave a Unicode path intact.
// Only walk the fresh staging directory; never follow links into another tree.
function discardStage(dir:string) {
  for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    const file=path.join(dir,entry.name)
    if (entry.isDirectory() && !entry.isSymbolicLink()) discardStage(file)
    else fs.unlinkSync(file)
  }
  fs.rmdirSync(dir)
}

export class Updates {
  slot = clean()
  activeSerial = 0
  private damagedIndex = false
  private superseded = ''
  message = ''
  index: string
  constructor(public root: string, public builtin: string, private key: string) {
    fs.mkdirSync(root, { recursive: true })
    // Dedicated v2 slot file so legacy v0.1/v0.2 active.json stays completely untouched
    this.index = path.join(root, 'active-v2.json')
    if (fs.existsSync(this.index)) {
      try {
        const s = JSON.parse(fs.readFileSync(this.index, 'utf8'))
        if (
          ![s.current, s.previous].every(n => typeof n === 'string' && (n === '' || /^[a-f0-9-]{36}$/.test(n))) ||
          !Number.isSafeInteger(s.high) || s.high < 0 || typeof s.testing !== 'boolean'
        ) {
          throw Error()
        }
        this.slot = s
        if (this.slot.testing) this.rollback('上次启动未完成')
        if (this.slot.current) this.activeSerial = this.check(this.slot.current)
      } catch {
        if (this.slot.current) {
          this.save({...clean(),high:this.slot.high})
          this.message = '版本异常，已恢复内置版'
        } else {
          this.damagedIndex = true
          this.message = '版本索引损坏，已加载内置版，请先恢复索引备份'
        }
      }
    }
  }
  private save(s: Slot) {
    atomic(this.index, JSON.stringify(s))
    this.slot = s
  }
  // Opening a new EXE over an old profile must not leave the old UI in front of it.
  // Keep the disk index intact for the previous EXE; respect deliberate rollbacks after 41.
  preferBundledV1() {
    if(!this.slot.current || this.slot.high>=41 || this.activeSerial>=41 ||
       manifest(this.builtin).runtimeVersion!=='1.0.0' || !/^0\./.test(manifest(this.dir).runtimeVersion))return
    this.superseded=this.slot.current
    this.slot={...clean(),high:Math.max(this.slot.high,this.activeSerial)}
    this.activeSerial=0
    this.message='已启用 AIplay 内置界面，保留旧版更新记录'
  }
  get dir() {
    return this.slot.current ? path.join(this.root, this.slot.current) : this.builtin
  }
  private check(n: string) {
    const loc = path.join(this.root, n)
    const { files, serial } = unpack(fs.readFileSync(loc + '.hub'), this.key)
    const wanted = new Set(files.map((f: any) => f.name))
    for (const ent of fs.readdirSync(loc, { recursive: true, withFileTypes: true })) {
      const rel = path.relative(loc, path.join(ent.parentPath, ent.name)).split(path.sep).join('/')
      if (ent.isSymbolicLink() || (!ent.isDirectory() && !wanted.has(rel))) throw Error('存在非发布文件')
    }
    for (const f of files) if (hash(fs.readFileSync(path.join(loc, f.name))) !== f.sha256) throw Error('文件已变化')
    manifest(loc)
    return serial
  }
  inspect(raw: Buffer) {
    const { serial, files } = unpack(raw, this.key)
    const m = JSON.parse(files.find((f: any) => f.name === 'runtime-manifest.json')?.content?.toString() || '{}')
    if (m.minShellApiVersion !== SHELL_API_VERSION || !Number.isInteger(m.maxShellApiVersion) || m.maxShellApiVersion < SHELL_API_VERSION) {
      throw Error('需要不同的主程序版本')
    }
    return { serial, version: m.runtimeVersion, available: !this.damagedIndex && serial > this.slot.high }
  }
  stage(raw: Buffer) {
    if (this.damagedIndex) throw Error('版本索引损坏，请先恢复备份')
    if (this.slot.testing) throw Error('等待上次更新完成')
    const { serial, files } = unpack(raw, this.key)
    if (serial <= this.slot.high) throw Error('已安装过此版本或更新版本')
    const n = randomUUID()
    const loc = path.join(this.root, n)
    fs.mkdirSync(loc)
    let wroteHub=false
    try {
      for (const f of files) {
        const dest = path.join(loc, f.name)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.writeFileSync(dest, f.content, { flag: 'wx' })
      }
      const fd=fs.openSync(loc+'.hub','wx')
      wroteHub=true
      try {fs.writeFileSync(fd,raw)} finally {fs.closeSync(fd)}
      this.check(n)
      this.save({ current: n, previous: this.slot.current || this.superseded, testing: true, high: serial })
      this.superseded=''
      this.activeSerial=serial
    } catch(e) {
      if(wroteHub) try { fs.unlinkSync(loc+'.hub') } catch {}
      try { discardStage(loc) } catch {
        void fs.promises.rm(loc,{recursive:true,force:true,maxRetries:3}).catch(()=>{
          this.message='更新未安装，暂存目录被占用，未能完全清理'
        })
      }
      throw e
    }
    this.message = '正在验证新版本'
  }
  healthy() {
    if (this.slot.testing) {
      this.save({ ...this.slot, testing: false })
      this.message = '更新已生效'
    }
  }
  rollback(reason = '手动回退') {
    const { current, previous, high } = this.slot
    if (!current) throw Error('当前为内置版')
    let target=previous, serial=0
    if (previous) try { serial=this.check(previous) } catch { target=''; reason='旧版本校验失败，改用内置版' }
    this.save({ current: target, previous: '', testing: false, high })
    this.activeSerial=serial
    this.message = reason + '，已回退'
  }
}
