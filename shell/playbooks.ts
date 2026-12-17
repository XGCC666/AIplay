import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { atomic } from './updates'
import { identifyGameId } from './games'

export type ReflectionOutcome = 'win' | 'loss' | 'abandoned' | 'manual'

export const DEFAULT_WEIGHT_BY_OUTCOME: Record<ReflectionOutcome, number> = {
  loss: 2.0,
  abandoned: 1.8,
  manual: 1.5,
  win: 1.0,
}

export function normalizeWeight(value: any, fallback = 1.5): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  const clamped = Math.max(0.5, Math.min(5.0, n))
  return Math.round(clamped * 10) / 10
}

export function normalizeOutcome(value: any, fallback: ReflectionOutcome = 'manual'): ReflectionOutcome {
  if (value === 'win' || value === 'loss' || value === 'abandoned' || value === 'manual') return value
  return fallback
}

export type PlaybookEntry = {
  id: string
  title: string
  lesson: string
  situation: string
  evidence: string
  outcome: ReflectionOutcome
  weight: number
  pinned: boolean
  enabled: boolean
  source: 'auto' | 'manual' | 'mcp'
  edited?: boolean
  reviewOwned?: boolean
  runId?: string
  createdAt: number
  updatedAt: number
}

export type RunRecord = {
  phase?: 'manual' | 'final'
  runId: string
  gameId: string
  gameName: string
  outcome: ReflectionOutcome
  stageLabel?: string
  summary: string
  reflected: boolean
  entryIds: string[]
  finishedAt: number
}

type PlaybookFile = {
  readError?: string
  version: 1
  gameId: string
  entries: PlaybookEntry[]
  runs: RunRecord[]
}

function safeId(gameId: string): string {
  const norm = identifyGameId(gameId)
  return norm.replace(/[^a-z0-9\u4e00-\u9fff_-]+/gi, '_').slice(0, 64) || 'unknown'
}

export class PlaybookStore {
  private root: string

  constructor(home: string) {
    this.root = path.join(home, 'games')
    fs.mkdirSync(this.root, { recursive: true })
  }

  private filePath(gameId: string): string {
    const dir = path.join(this.root, safeId(gameId))
    fs.mkdirSync(dir, { recursive: true })
    return path.join(dir, 'playbook.json')
  }

  private read(gameId: string): PlaybookFile {
    const id = safeId(gameId)
    try {
      const fp = path.join(this.root,id,'playbook.json')
        const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'))
      if (parsed.version !== 1 || parsed.gameId !== id || !Array.isArray(parsed.entries) ||
          !Array.isArray(parsed.runs) || parsed.entries.some((e:any)=>typeof e?.id!=='string' || !e.id || typeof e.title!=='string' ||
          typeof e.lesson !== 'string' || (e.situation!=null && typeof e.situation!=='string')) ||
          parsed.runs.some((r:any)=>!r?.runId || !Array.isArray(r.entryIds))) throw Error('invalid book')
      const runs: RunRecord[] = parsed.runs
        const runOutcomeMap = new Map<string, ReflectionOutcome>()
        for (const r of runs) {
          if (r?.runId) runOutcomeMap.set(r.runId, normalizeOutcome(r.outcome, 'manual'))
        }
        const entries: PlaybookEntry[] = (Array.isArray(parsed.entries) ? parsed.entries : []).map((raw: any) => {
          const inferredOutcome = normalizeOutcome(
            raw?.outcome,
            raw?.runId && runOutcomeMap.has(raw.runId) ? runOutcomeMap.get(raw.runId)! : 'manual'
          )
          const defaultW = DEFAULT_WEIGHT_BY_OUTCOME[inferredOutcome] ?? 1.5
          return {
            ...raw,
            outcome: inferredOutcome,
            weight: normalizeWeight(raw?.weight, defaultW),
            pinned: Boolean(raw?.pinned),
            enabled: raw?.enabled !== false,
          }
        })
        return {
          version: 1,
          gameId: id,
          entries,
          runs,
        }
    } catch (e:any) {
      if (e.code !== 'ENOENT') return {version:1,gameId:id,entries:[],runs:[],readError:'攻略读取失败，已禁止覆盖，请先检查备份'}
    }
    return { version: 1, gameId: id, entries: [], runs: [] }
  }

  private write(gameId: string, data: PlaybookFile) {
    if (data.readError) throw Error(data.readError)
    const ids = new Set(data.entries.map(e=>e.id))
    for (const r of data.runs) r.entryIds = r.entryIds.filter(id=>ids.has(id))
    atomic(this.filePath(gameId), JSON.stringify(data, null, 2))
  }

  listGameIds(): string[] {
    if (!fs.existsSync(this.root)) return []
    try { return fs.readdirSync(this.root, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name) } catch { return [] }
  }

  getBook(gameId: string) {
    const data = this.read(gameId)
    const entries = data.entries
      .slice()
      .sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          (b.weight || 1) - (a.weight || 1) ||
          b.updatedAt - a.updatedAt
      )
    return { gameId:data.gameId, entries, runs:data.runs.slice(-20).reverse(), readError:data.readError }
  }

  countByGame(): Record<string, number> {
    const map: Record<string, number> = {}
    for (const id of this.listGameIds()) {
      map[id] = this.read(id).entries.filter(e => e.enabled !== false).length
    }
    return map
  }

  private evictIfNeeded(data: PlaybookFile) {
    while (data.entries.length > 80) {
      let dropIdx = -1
      let lowestScore = Infinity
      for (let i = 0; i < data.entries.length; i++) {
        const e = data.entries[i]
        if (e.pinned || e.edited || e.source!=='auto' || data.runs.some(r=>r.entryIds.includes(e.id))) continue
        const score = (e.weight || 1) * 1e13 + (e.updatedAt || 0)
        if (score < lowestScore) {
          lowestScore = score
          dropIdx = i
        }
      }
      if (dropIdx >= 0) data.entries.splice(dropIdx, 1)
      else break
    }
  }

  addEntry(
    gameId: string,
    input: {
      title: string
      lesson: string
      situation?: string
      evidence?: string
      outcome?: ReflectionOutcome
      weight?: number
      pinned?: boolean
      source?: 'auto' | 'manual' | 'mcp'
      runId?: string
    },
    preserveExisting = false
  ): PlaybookEntry {
    const title = String(input.title || '').trim().slice(0, 48)
    const lesson = String(input.lesson || '').trim().slice(0, 220)
    if (!lesson) throw Error('反思或攻略内容不能为空')
    const data = this.read(gameId)
    const outcome = normalizeOutcome(input.outcome, 'manual')
    const weight = normalizeWeight(input.weight, DEFAULT_WEIGHT_BY_OUTCOME[outcome])

    // Deduplicate identical lesson text within same game
    const dup = data.entries.find(e => e.lesson.trim().toLowerCase() === lesson.toLowerCase())
    if (dup) {
      if(dup.pinned || dup.edited) return dup
      dup.updatedAt = Date.now()
      if (outcome === 'loss' || outcome === 'abandoned') {
        dup.outcome = outcome
        dup.weight = normalizeWeight(Math.max(dup.weight || 1, weight) + 0.5, 2.5)
      } else {
        dup.weight = normalizeWeight(Math.max(dup.weight || 1, weight), weight)
      }
      if (input.evidence && !dup.evidence) dup.evidence = String(input.evidence).trim().slice(0, 180)
      this.write(gameId, data)
      return dup
    }

    const now = Date.now()
    const entry: PlaybookEntry = {
      id: randomUUID(),
      title: title || lesson.slice(0, 18),
      lesson,
      situation: String(input.situation || '通用局面').trim().slice(0, 40),
      evidence: String(input.evidence || '').trim().slice(0, 180),
      outcome,
      weight,
      pinned: Boolean(input.pinned),
      enabled: true,
      source: input.source || 'manual',
      runId: input.runId,
      createdAt: now,
      updatedAt: now,
    }
    data.entries.push(entry)
    if(!preserveExisting)this.evictIfNeeded(data)
    this.write(gameId, data)
    return entry
  }

  recordRunReflection(
    gameId: string,
    run: { runId: string; gameName: string; outcome: ReflectionOutcome; stageLabel?: string; summary: string },
    lessons: Array<{ title: string; lesson: string; situation?: string; evidence?: string; weight?: number }>,
    source: 'auto' | 'manual' | 'mcp' = 'auto'
  ): { duplicated: boolean; added: PlaybookEntry[]; run: RunRecord } {
    const data = this.read(gameId)
    const phase = source === 'manual' ? 'manual' : 'final'
    const existing = data.runs.find(r => r.runId === run.runId &&
      (r.phase ?? (r.outcome === 'manual' ? 'manual' : 'final')) === phase)
    if (existing && source === 'auto') {
      // Strictly idempotent for repeated game-over notifications of the same run
      return { duplicated: true, added: [], run: existing }
    }

    // Legacy entries have no proof of exclusive ownership. Keep them.
    if (existing && phase === 'manual') {
      if (!lessons?.some(item=>String(item?.lesson || '').trim())) throw Error('复盘内容为空，已保留原手记')
      const other = new Set(data.runs.filter(r=>r!==existing).flatMap(r=>r.entryIds))
      data.entries = data.entries.filter(e=>!existing.entryIds.includes(e.id) || other.has(e.id) ||
        !e.reviewOwned || e.edited || e.pinned || e.runId !== run.runId)
    }

    const outcome = normalizeOutcome(run.outcome, 'manual')
    const baseWeight = DEFAULT_WEIGHT_BY_OUTCOME[outcome]
    const isFailure = outcome === 'loss' || outcome === 'abandoned'

    const capped = (lessons || []).slice(0, 3)
    const added: PlaybookEntry[] = []
    const now = Date.now()
    for (const item of capped) {
      const lesson = String(item.lesson || '').trim().slice(0, 220)
      if (!lesson) continue
      const itemWeight = normalizeWeight(item.weight, baseWeight)
      const dup = data.entries.find(e => e.lesson.trim().toLowerCase() === lesson.toLowerCase())
      if (dup) {
        if (added.includes(dup)) continue
        if (dup.edited || dup.pinned || (!dup.reviewOwned && dup.source !== 'auto')) {
          added.push(dup)
          continue
        }
        dup.updatedAt = now
        if (isFailure) {
          // Repeated mistake causing another failed run automatically raises its warning weight!
          dup.outcome = outcome
          dup.weight = normalizeWeight(Math.max(dup.weight || baseWeight, itemWeight) + 0.5, baseWeight + 0.5)
        } else {
          dup.weight = normalizeWeight(Math.max(dup.weight || 1.0, itemWeight), itemWeight)
        }
        added.push(dup)
        continue
      }
      const entry: PlaybookEntry = {
        id: randomUUID(),
        title: String(item.title || lesson.slice(0, 18)).trim().slice(0, 48),
        lesson,
        situation: String(item.situation || (isFailure ? '败局复盘' : outcome === 'win' ? '胜局复盘' : '整局复盘')).trim().slice(0, 40),
        evidence: String(item.evidence || run.summary.slice(0, 120)).trim().slice(0, 180),
        outcome,
        weight: itemWeight,
        pinned: false,
        enabled: true,
        source,
        reviewOwned: true,
        runId: run.runId,
        createdAt: now,
        updatedAt: now,
      }
      data.entries.push(entry)
      added.push(entry)
    }


    const rec: RunRecord = {
      phase,
      runId: run.runId,
      gameId: data.gameId,
      gameName: run.gameName,
      outcome,
      stageLabel: run.stageLabel || '',
      summary: String(run.summary || '').slice(0, 400),
      reflected: added.length > 0,
      entryIds: added.map(a => a.id),
      finishedAt: now,
    }
    if (existing) {
      Object.assign(existing, rec)
    } else {
      data.runs.push(rec)
      if (data.runs.length > 40) data.runs.shift()
    }
    this.evictIfNeeded(data)
    this.write(gameId, data)
    return { duplicated: false, added, run: rec }
  }

  updateEntry(
    gameId: string,
    entryId: string,
    patch: Partial<Pick<PlaybookEntry, 'title' | 'lesson' | 'situation' | 'evidence' | 'outcome' | 'weight' | 'pinned' | 'enabled'>>
  ): PlaybookEntry {
    const data = this.read(gameId)
    const item = data.entries.find(e => e.id === entryId)
    if (!item) throw Error('未找到对应的攻略条目')
    if (patch.title !== undefined) item.title = String(patch.title).trim().slice(0, 48) || item.title
    if (patch.lesson !== undefined) {
      const clean = String(patch.lesson).trim().slice(0, 220)
      if (!clean) throw Error('攻略内容不能为空')
      item.lesson = clean
    }
    if (patch.situation !== undefined) item.situation = String(patch.situation).trim().slice(0, 40)
    if (patch.evidence !== undefined) item.evidence = String(patch.evidence).trim().slice(0, 180)
    if (patch.outcome !== undefined) item.outcome = normalizeOutcome(patch.outcome, item.outcome)
    if (patch.weight !== undefined) item.weight = normalizeWeight(patch.weight, item.weight)
    if (typeof patch.pinned === 'boolean') item.pinned = patch.pinned
    if (typeof patch.enabled === 'boolean') item.enabled = patch.enabled
    item.edited = true
    item.updatedAt = Date.now()
    this.write(gameId, data)
    return item
  }

  deleteEntry(gameId: string, entryId: string): boolean {
    const data = this.read(gameId)
    const before = data.entries.length
    data.entries = data.entries.filter(e => e.id !== entryId)
    if (data.entries.length === before) return false
    this.write(gameId, data)
    return true
  }

  /**
   * Select up to `limit` (<= 12) entries strictly scoped to `gameId`,
   * prioritizing pinned entries, then higher-weight entries (failed runs carry higher default weight 2.0 vs win 1.0),
   * then scene-relevant matches, then newest, within character budget.
   */
  selectForPrompt(gameId: string, sceneHint = '', limit = 12, maxChars = 1500): PlaybookEntry[] {
    const id = safeId(gameId)
    if (!id || id === 'unknown') return []
    const cap = Math.max(1, Math.min(12, limit))
    const data = this.read(id)
    const active = data.entries.filter(e => e.enabled !== false && e.lesson)
    const hint = String(sceneHint || '').toLowerCase()

    const scored = active.map(e => {
      let score = e.pinned ? 2000 : 0
      const w = normalizeWeight(e.weight, DEFAULT_WEIGHT_BY_OUTCOME[e.outcome] ?? 1.5)
      score += Math.round(w * 300)
      const sit = (e.situation || '').toLowerCase()
      if (hint && sit && (hint.includes(sit) || (sit.includes('选牌') && /select_card|skip|reward/.test(hint)) ||
        (sit.includes('商店') && /shop|buy|reroll/.test(hint)) ||
        (sit.includes('战斗') && /combat|play_card|play_cards|end_turn/.test(hint)))) {
        score += 180
      }
      score += Math.min(99, Math.floor((e.updatedAt || 0) / 1e11))
      return { e, score }
    })
    scored.sort((a, b) => b.score - a.score || (b.e.weight || 1) - (a.e.weight || 1) || b.e.updatedAt - a.e.updatedAt)

    const picked: PlaybookEntry[] = []
    let usedChars = 0
    for (const { e } of scored) {
      if (picked.length >= cap) break
      const cost = e.title.length + e.lesson.length + (e.situation?.length || 0) + 20
      if (picked.length > 0 && usedChars + cost > maxChars) continue
      picked.push(e)
      usedChars += cost
    }
    return picked
  }
}
