import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { atomic } from './updates'
import { identifyGameId } from './games'

export type WeightFormat =
  | 'hub-native'
  | 'sts2-advisor-tiers'
  | 'spire-advisor-removal'
  | 'generic-json'
  | 'generic-csv'
  | 'spirenet-pt'
  | 'alphadefect-pt'
  | 'sts2ai-bin'
  | 'neural-checkpoint'

export type WeightEntry = {
  id: string
  aliases: string[]
  score: number // normalized 0..100
  tier: string // S | A | B | C | D | F | ''
  synergies: string[]
  antiSynergies: string[]
  notes: string
  removalPriority?: number // higher means better to remove (e.g. Starter Strike/Defend/Curse)
}

export type Scope = 'all'|'reward'|'combat'|'shop'
export function sceneScope(text:string, actions:{name?:string}[]=[]):Scope | 'unknown' {
  const names=actions.map(a=>a?.name || '').join(' ')
  const detect=(s:string)=>{
    if (/\b(?:play_cards?|end_turn|attack|combat|battle|discard_cards?)\b|战斗|本回合|斩杀|出牌/i.test(s))return 'combat'
    if (/\b(?:shop|buy(?:_\w+)?|sell(?:_\w+)?|reroll(?:_\w+)?|purchase(?:_\w+)?)\b|商店|购买|重掷/i.test(s))return 'shop'
    if (/\b(?:reward\w*|card_reward|select_card|choose_card|skip_reward|take_card)\b|选牌|选奖励|战利品|抓牌奖励|卡牌奖励/i.test(s))return 'reward'
    return 'unknown'
  }
  const live=detect(names)
  // A selection can also be forced during a fight. Never treat it as a reward then.
  if(live==='combat' || live==='shop')return live
  const hint=detect(text)
  return hint==='unknown'?live:hint
}

export type WeightPolicy = {
  scope?: Scope
  skipThreshold: number // 0..100: reward cards below this suggest skip
  deckSoftCap: number // soft card count cap before stricter skipping
  blockPriority: number // multiplier e.g. 1.0..1.5
  notes: string
}

export type WeightProfile = {
  id: string
  gameId: string
  name: string
  fileName: string
  storedPath: string
  sourceUrl: string
  format: WeightFormat
  kind: 'scoring' | 'neural'
  enabled: boolean
  character: string
  gameVersionHint: string
  digestVerified?: boolean
  sha256: string
  sizeBytes: number
  entryCount: number
  summary: string
  compatibilityNote: string
  deployedToSpireAdvisor: boolean
  policy: WeightPolicy
  entries: WeightEntry[]
  createdAt: number
  updatedAt: number
}

export type WeightProfileSummary = Omit<WeightProfile, 'entries'> & {
  sampleEntries: WeightEntry[]
}

export type WeightGuidance = {
  gameId: string
  activeProfiles: string[]
  policy: WeightPolicy
  matched: Array<{
    card: string
    matchedId: string
    score: number
    tier: string
    synergies: string[]
    notes: string
    belowSkipThreshold: boolean
    sourceName: string
  }>
  summaryText: string
}

export type GitHubWeightPreset = {
  id: string
  gameId: string
  name: string
  repo: string
  format: WeightFormat
  character: string
  url: string
  description: string
}

export const GITHUB_STS2_PRESETS: GitHubWeightPreset[] = [
  {
    id: 'sts2-advisor-ironclad',
    gameId: 'sts2',
    name: 'sts2-advisor · 铁甲战士卡牌权重 (ironclad.json)',
    repo: 'ebadon16/sts2-advisor',
    format: 'sts2-advisor-tiers',
    character: 'ironclad',
    url: 'https://raw.githubusercontent.com/ebadon16/sts2-advisor/main/QuestceSpire/Data/CardTiers/ironclad.json',
    description: '社区开源 87 张铁甲战士 S-F 评级、流派协同与评价，导入即刻生效',
  },
  {
    id: 'sts2-advisor-silent',
    gameId: 'sts2',
    name: 'sts2-advisor · 静默猎手卡牌权重 (silent.json)',
    repo: 'ebadon16/sts2-advisor',
    format: 'sts2-advisor-tiers',
    character: 'silent',
    url: 'https://raw.githubusercontent.com/ebadon16/sts2-advisor/main/QuestceSpire/Data/CardTiers/silent.json',
    description: '社区开源 88 张静默猎手 S-F 评级与流派协同',
  },
  {
    id: 'sts2-advisor-defect',
    gameId: 'sts2',
    name: 'sts2-advisor · 故障机器人卡牌权重 (defect.json)',
    repo: 'ebadon16/sts2-advisor',
    format: 'sts2-advisor-tiers',
    character: 'defect',
    url: 'https://raw.githubusercontent.com/ebadon16/sts2-advisor/main/QuestceSpire/Data/CardTiers/defect.json',
    description: '社区开源 88 张故障机器人 S-F 评级与充能球协同',
  },
  {
    id: 'sts2-advisor-regent',
    gameId: 'sts2',
    name: 'sts2-advisor · 储君卡牌权重 (regent.json)',
    repo: 'ebadon16/sts2-advisor',
    format: 'sts2-advisor-tiers',
    character: 'regent',
    url: 'https://raw.githubusercontent.com/ebadon16/sts2-advisor/main/QuestceSpire/Data/CardTiers/regent.json',
    description: '社区开源 88 张储君卡牌评级与协同',
  },
  {
    id: 'sts2-advisor-necrobinder',
    gameId: 'sts2',
    name: 'sts2-advisor · 亡灵契约师卡牌权重 (necrobinder.json)',
    repo: 'ebadon16/sts2-advisor',
    format: 'sts2-advisor-tiers',
    character: 'necrobinder',
    url: 'https://raw.githubusercontent.com/ebadon16/sts2-advisor/main/QuestceSpire/Data/CardTiers/necrobinder.json',
    description: '社区开源 88 张亡灵契约师卡牌评级与协同',
  },
  {
    id: 'sts2-advisor-colorless',
    gameId: 'sts2',
    name: 'sts2-advisor · 无色卡牌权重 (colorless.json)',
    repo: 'ebadon16/sts2-advisor',
    format: 'sts2-advisor-tiers',
    character: 'colorless',
    url: 'https://raw.githubusercontent.com/ebadon16/sts2-advisor/main/QuestceSpire/Data/CardTiers/colorless.json',
    description: '社区开源 64 张无色卡牌评级与协同',
  },
  {
    id: 'spire-advisor-removal',
    gameId: 'sts2',
    name: 'SpireAdvisor · 全卡牌强弱与删牌评分 (removal-ratings.json)',
    repo: 'YuuLuo/spire-advisor',
    format: 'spire-advisor-removal',
    character: 'all',
    url: 'https://raw.githubusercontent.com/YuuLuo/spire-advisor/main/vocab/removal-ratings.json',
    description: 'YuuLuo/spire-advisor 开源 400+ 全角色卡牌 0~5 级评分与删牌/诅咒优先级表',
  },
]

// Official SpireNet v2.2 SHA-256 digests (YuuLuo/spirenet releases/tag/v2.2)
const KNOWN_SPIRENET_SHA256: Record<string, { character: string; version: string; label: string }> = {
  c79ee4cafc1fa5939378eabb4855670184c4fb885fea640bbd6e367475a60222: { character: 'ironclad', version: 'v0.114.0', label: 'SpireNet v2.2 铁甲战士 EMA (A10 91.9%)' },
  a9637cc156e593df3516bb838cb0419f587d638efc31b201f68efeeb9175c96c: { character: 'silent', version: 'v0.114.0', label: 'SpireNet v2.2 静默猎手 EMA (A10 94.3%)' },
  d8a02d6ed8370731739ac248924414367459fa8af1c27417aafcd4839eafd2b7: { character: 'regent', version: 'v0.114.0', label: 'SpireNet v2.2 储君 EMA (A10 93.4%)' },
  db5b4ef330d0ef63f8ec53ec2eb7ad482ee8f5698b85a9b84c4bf5827fd02b6b: { character: 'necrobinder', version: 'v0.114.0', label: 'SpireNet v2.2 亡灵契约师 EMA (A10 92.1%)' },
  '7ccd0b179b1835032d69410c169a5781e6501cc06481e1cb747172b28cf1225f': { character: 'defect', version: 'v0.114.0', label: 'SpireNet v2.2 故障机器人 EMA (A10 95.6%)' },
  '579f2cad5bc2076ba39a35d7050fe924ad33d67e2e74370f56037322ac9d52c0': { character: 'fool', version: 'v0.114.0', label: 'SpireNet v2.2 愚者 EMA (A10 83.7%)' },
}

// Common Simplified Chinese <-> English STS2 card alias map so Chinese game text matches English GitHub weights!
const CN_TO_EN_ALIASES: Record<string, string[]> = {
  打击: ['strike', 'strike ironclad', 'strike silent', 'strike defect', 'strike regent', 'strike necrobinder'],
  防御: ['defend', 'defend ironclad', 'defend silent', 'defend defect', 'defend regent', 'defend necrobinder'],
  痛击: ['bash'],
  重击: ['bash'],
  旋风斩: ['whirlwind'],
  战斗专注: ['battle trance'],
  放血: ['bloodletting'],
  恶魔形态: ['demon form'],
  燃烧契约: ['burning pact'],
  腐化: ['corruption'],
  黑暗之拥: ['dark embrace'],
  无惧疼痛: ['feel no pain'],
  重振精神: ['second wind'],
  祭品: ['offering'],
  耸肩无视: ['shrug it off'],
  壁垒: ['barricade'],
  火焰屏障: ['flame barrier'],
  震荡波: ['shockwave'],
  上勾拳: ['uppercut'],
  武装: ['armaments'],
  剑柄打击: ['pommel strike'],
  双发打击: ['twin strike'],
  飞剑回旋: ['sword boomerang'],
  顺劈斩: ['cleave'],
  愤怒: ['anger'],
  铁斩波: ['iron wave'],
  全身撞击: ['body slam'],
  狂怒: ['rage'],
  巩固: ['entrench'],
  重锤: ['bludgeon'],
  头槌: ['headbutt'],
  破灭: ['fiend fire'],
  霸权: ['hegemony'],
  劫掠: ['pillage'],
  抢劫: ['pillage'],
  原始力量: ['primal force'],
  血墙: ['blood wall'],
  灰烬打击: ['ashen strike'],
  侵攻: ['aggression'],
  巩固防线: ['impervious'],
  屹立不倒: ['impervious'],
  盛怒: ['inflame'],
  燃烧: ['inflame'],
  撕裂: ['rupture'],
  嗜血: ['hemokinesis'],
  放血术: ['hemokinesis'],
  吞噬: ['feed'],
  双重打击: ['twin strike'],
  肾上腺素: ['adrenaline'],
  杂技: ['acrobatics'],
  余像: ['after image', 'afterimage'],
  致命毒药: ['deadly poison'],
  毒雾: ['noxious fumes'],
  精准: ['accuracy'],
  刀刃之舞: ['blade dance'],
  扫腿: ['leg sweep'],
  后空翻: ['backflip'],
  灵巧: ['footwork'],
  刺穿嚎叫: ['piercing wail'],
  萎靡: ['malaise'],
  幽魂形态: ['wraith form'],
  偏折认知: ['biased cognition'],
  回响形态: ['echo form'],
  冰川: ['glacier'],
  冷静头脑: ['coolheaded'],
  球状闪电: ['ball lightning'],
  碎片整理: ['defragment'],
  全息影像: ['hologram'],
  略读: ['skim'],
  超频: ['overclock'],
  涡轮: ['turbo'],
  缓冲区: ['buffer'],
  闪电打击: ['zap'],
  双重施法: ['dualcast'],
  先见之明: ['well laid plans'],
  筹谋: ['prepared'],
  算计赌博: ['calculated gamble'],
  战术大师: ['tactician'],
  背刺: ['backstab'],
  终结技: ['finisher'],
  残影: ['blur'],
  逃脱计划: ['escape plan'],
  神化: ['apotheosis'],
  策略大师: ['master of strategy'],
  黑暗镣铐: ['dark shackles'],
  恐慌按钮: ['panic button'],
}

const DEFAULT_POLICY: WeightPolicy = {
  skipThreshold: 55,
  deckSoftCap: 18,
  blockPriority: 1.0,
  notes: '候选牌评分低于跳过阈值且牌组已超过软上限时，优先选择 skip 跳过。',
}

export function normalizeCardKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\+\d*$/, '')
    .replace(/[`'"()（）\[\]{}:：]/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tierToScore(tier: string): number {
  const t = String(tier || '').trim().toUpperCase()
  const map: Record<string, number> = {
    'S+': 98,
    S: 94,
    'S-': 90,
    'A+': 87,
    A: 83,
    'A-': 79,
    'B+': 74,
    B: 69,
    'B-': 64,
    'C+': 58,
    C: 52,
    'C-': 47,
    'D+': 42,
    D: 36,
    'D-': 30,
    F: 18,
  }
  return map[t] ?? 50
}

export function scoreToTier(score: number): string {
  if (score >= 90) return 'S'
  if (score >= 78) return 'A'
  if (score >= 64) return 'B'
  if (score >= 48) return 'C'
  if (score >= 32) return 'D'
  return 'F'
}

export function normalizeGitHubRawUrl(inputUrl: string): string {
  const u = new URL(String(inputUrl || '').trim())
  const host = u.hostname.toLowerCase()
  if (u.protocol !== 'https:' || u.port || u.username || u.password) {
    throw Error('仅允许 HTTPS GitHub 地址')
  }
  const allowedHosts = new Set([
    'github.com',
    'raw.githubusercontent.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
  ])
  if (!allowedHosts.has(host)) {
    throw Error('仅支持从 GitHub 官方域名（github.com / raw.githubusercontent.com）导入权重')
  }
  if (host === 'github.com') {
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/)
    if (m) {
      return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`
    }
  }
  return u.href
}

function detectCharacterFromText(text: string): string {
  const s = String(text || '').toLowerCase()
  if (/ironclad|铁甲/.test(s)) return 'ironclad'
  if (/silent|静默|猎手/.test(s)) return 'silent'
  if (/defect|故障|机器人/.test(s)) return 'defect'
  if (/regent|储君/.test(s)) return 'regent'
  if (/necrobinder|necro|亡灵/.test(s)) return 'necrobinder'
  if (/fool|愚者/.test(s)) return 'fool'
  if (/colorless|无色/.test(s)) return 'colorless'
  return 'all'
}

function parseCsvLine(line: string, delim: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQ = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQ = !inQ
      }
    } else if (ch === delim && !inQ) {
      out.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out
}

function scaleNumberTo100(val: number, maxVal: number): number {
  if (!Number.isFinite(val)) return 50
  if (maxVal <= 1.05 && val >= -1 && val <= 1.05) {
    return Math.round(Math.max(0, Math.min(100, val < 0 ? (val + 1) * 50 : val * 100)))
  }
  if (maxVal <= 5.5 && val >= 0) {
    return Math.round(Math.max(0, Math.min(100, 10 + val * 17.2)))
  }
  if (maxVal <= 10.5 && val >= 0) {
    return Math.round(Math.max(0, Math.min(100, val * 10)))
  }
  return Math.round(Math.max(0, Math.min(100, val)))
}

export function parseScoringWeightText(
  text: string,
  fileName: string
): {
  format: WeightFormat
  name: string
  character: string
  gameVersionHint: string
  policy: WeightPolicy
  entries: WeightEntry[]
  summary: string
} {
  const ext = path.extname(fileName).toLowerCase()
  const baseName = path.basename(fileName, ext)

  if (ext === '.csv' || ext === '.tsv') {
    const delim = ext === '.tsv' ? '\t' : ','
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    if (lines.length < 2) throw Error('CSV 权重文件至少需要表头和 1 条数据')
    const headers = parseCsvLine(lines[0], delim).map(h => h.toLowerCase())
    const idIdx = headers.findIndex(h => /^(id|card|card_id|name|卡牌|名称)$/.test(h))
    const scoreIdx = headers.findIndex(h => /^(score|weight|rating|value|win_delta|windelta|评分|权重)$/.test(h))
    const tierIdx = headers.findIndex(h => /^(tier|basetier|grade|评级|梯度)$/.test(h))
    const noteIdx = headers.findIndex(h => /^(note|notes|comment|reason|说明|备注)$/.test(h))
    const synIdx = headers.findIndex(h => /^(synergy|synergies|tags|协同)$/.test(h))
    if (idIdx < 0) throw Error('CSV 权重表头缺少 card / name / id 列')

    const rawNums: number[] = []
    const rows = lines.slice(1).map(l => parseCsvLine(l, delim))
    if (scoreIdx >= 0) {
      for (const r of rows) {
        const n = Number(r[scoreIdx])
        if (Number.isFinite(n)) rawNums.push(n)
      }
    }
    const maxNum = rawNums.length ? Math.max(...rawNums) : 100
    const entries: WeightEntry[] = []
    for (const r of rows) {
      const id = String(r[idIdx] || '').trim()
      if (!id) continue
      const tierRaw = tierIdx >= 0 ? String(r[tierIdx] || '').trim().toUpperCase() : ''
      const scoreRaw = scoreIdx >= 0 && r[scoreIdx] !== '' ? Number(r[scoreIdx]) : NaN
      const score = Number.isFinite(scoreRaw) ? scaleNumberTo100(scoreRaw, maxNum) : tierToScore(tierRaw)
      entries.push({
        id,
        aliases: [],
        score,
        tier: tierRaw || scoreToTier(score),
        synergies: synIdx >= 0 && r[synIdx] ? r[synIdx].split(/[;|/]/).map(s => s.trim()).filter(Boolean) : [],
        antiSynergies: [],
        notes: noteIdx >= 0 ? String(r[noteIdx] || '').trim().slice(0, 160) : '',
      })
    }
    if (!entries.length) throw Error('CSV 中未解析到有效权重条目')
    return {
      format: 'generic-csv',
      name: baseName,
      character: detectCharacterFromText(baseName),
      gameVersionHint: '',
      policy: { ...DEFAULT_POLICY },
      entries,
      summary: `通用表格权重 · 共 ${entries.length} 条`,
    }
  }

  let parsed: any
  try {
    parsed = JSON.parse(text)
  } catch {
    throw Error('文件不是有效的 JSON 或 CSV 权重格式')
  }

  // 1. Hub Native format (indie-hub-weights-v1)
  if (parsed && parsed.schema === 'indie-hub-weights-v1' && Array.isArray(parsed.entries)) {
    const entries: WeightEntry[] = parsed.entries
      .filter((e: any) => e && e.id)
      .map((e: any) => {
        const sc = Math.round(Math.max(0, Math.min(100, Number(e.score ?? tierToScore(e.tier)))))
        return {
          id: String(e.id).trim(),
          aliases: Array.isArray(e.aliases) ? e.aliases.map(String) : [],
          score: sc,
          tier: String(e.tier || scoreToTier(sc)).toUpperCase(),
          synergies: Array.isArray(e.synergies) ? e.synergies.map(String) : [],
          antiSynergies: Array.isArray(e.antiSynergies) ? e.antiSynergies.map(String) : [],
          notes: String(e.notes || '').slice(0, 180),
          removalPriority: typeof e.removalPriority === 'number' ? e.removalPriority : undefined,
        }
      })
    return {
      format: 'hub-native',
      name: String(parsed.name || baseName),
      character: String(parsed.character || detectCharacterFromText(baseName)),
      gameVersionHint: String(parsed.gameVersion || ''),
      policy: { ...DEFAULT_POLICY, ...(parsed.policy || {}) },
      entries,
      summary: `本中枢自定义权重 · 共 ${entries.length} 条（跳过阈值 ${parsed.policy?.skipThreshold ?? DEFAULT_POLICY.skipThreshold} 分）`,
    }
  }

  // 2. GitHub: ebadon16/sts2-advisor (QuestceSpire Data/CardTiers/*.json)
  if (parsed && Array.isArray(parsed.cards) && parsed.cards.some((c: any) => c && c.id && (c.baseTier || c.tier))) {
    const character = String(parsed.character || detectCharacterFromText(baseName))
    const entries: WeightEntry[] = parsed.cards
      .filter((c: any) => c && c.id)
      .map((c: any) => {
        const tier = String(c.baseTier || c.tier || 'C').toUpperCase()
        const score = typeof c.score === 'number' ? scaleNumberTo100(c.score, 100) : tierToScore(tier)
        return {
          id: String(c.id).trim(),
          aliases: [],
          score,
          tier,
          synergies: Array.isArray(c.synergies) ? c.synergies.map(String) : [],
          antiSynergies: Array.isArray(c.antiSynergies) ? c.antiSynergies.map(String) : [],
          notes: String(c.notes || '').slice(0, 180),
        }
      })
    return {
      format: 'sts2-advisor-tiers',
      name: `sts2-advisor (${character})`,
      character,
      gameVersionHint: '',
      policy: { ...DEFAULT_POLICY },
      entries,
      summary: `兼容 GitHub ebadon16/sts2-advisor 评级格式 · ${character} 共 ${entries.length} 张牌`,
    }
  }

  // 3. GitHub: YuuLuo/spire-advisor (vocab/removal-ratings.json)
  if (parsed && parsed.ratings && typeof parsed.ratings === 'object' && !Array.isArray(parsed.ratings)) {
    const curses = new Set<string>(Array.isArray(parsed.curses) ? parsed.curses.map(String) : [])
    const entries: WeightEntry[] = []
    for (const [cardKey, rawVal] of Object.entries(parsed.ratings)) {
      const n = Number(rawVal)
      if (!Number.isFinite(n)) continue
      const score = scaleNumberTo100(n, 5)
      const isCurse = curses.has(cardKey)
      entries.push({
        id: cardKey,
        aliases: [],
        score,
        tier: scoreToTier(score),
        synergies: [],
        antiSynergies: isCurse ? ['curse'] : [],
        notes: isCurse ? '诅咒牌，优先移除' : n <= 2 ? `低留存评分 (${n}/5)，优先删牌或跳过` : `SpireAdvisor 评分 ${n}/5`,
        removalPriority: Math.max(0, 5 - n),
      })
    }
    return {
      format: 'spire-advisor-removal',
      name: `SpireAdvisor 评级表 (${parsed.game_version || '全角色'})`,
      character: 'all',
      gameVersionHint: String(parsed.game_version || ''),
      policy: { ...DEFAULT_POLICY },
      entries,
      summary: `兼容 GitHub YuuLuo/spire-advisor 删牌与强度评分 · 共 ${entries.length} 张牌（${parsed.game_version || '通用'}）`,
    }
  }

  // 4. Generic JSON formats:
  //    (a) { tiers: { S: [...], A: [...] } }
  //    (b) array of { id/name/card, score/weight/tier/winDelta/notes }
  //    (c) flat object { "CardName": 85 } or { weights: { "CardName": 85 } }
  const entries: WeightEntry[] = []
  if (parsed?.tiers && typeof parsed.tiers === 'object' && !Array.isArray(parsed.tiers)) {
    for (const [tier, list] of Object.entries(parsed.tiers)) {
      if (!Array.isArray(list)) continue
      const score = tierToScore(tier)
      for (const item of list) {
        const id = typeof item === 'string' ? item : item?.id || item?.name
        if (!id) continue
        entries.push({
          id: String(id).trim(),
          aliases: [],
          score,
          tier: tier.toUpperCase(),
          synergies: [],
          antiSynergies: [],
          notes: typeof item === 'object' ? String(item.notes || '').slice(0, 160) : '',
        })
      }
    }
  } else {
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.entries)
        ? parsed.entries
        : Array.isArray(parsed?.cards)
          ? parsed.cards
          : Array.isArray(parsed?.items)
            ? parsed.items
            : null
    if (arr) {
      const nums = arr
        .map((x: any) => Number(x?.score ?? x?.weight ?? x?.rating ?? x?.winDelta ?? x?.win_delta))
        .filter((n: number) => Number.isFinite(n))
      const maxNum = nums.length ? Math.max(...nums) : 100
      for (const item of arr) {
        const id = String(item?.id || item?.name || item?.card || '').trim()
        if (!id) continue
        const numRaw = Number(item?.score ?? item?.weight ?? item?.rating ?? item?.winDelta ?? item?.win_delta)
        const tierRaw = String(item?.tier || item?.baseTier || item?.grade || '').toUpperCase()
        const score = Number.isFinite(numRaw) ? scaleNumberTo100(numRaw, maxNum) : tierToScore(tierRaw)
        entries.push({
          id,
          aliases: Array.isArray(item?.aliases) ? item.aliases.map(String) : [],
          score,
          tier: tierRaw || scoreToTier(score),
          synergies: Array.isArray(item?.synergies) ? item.synergies.map(String) : [],
          antiSynergies: Array.isArray(item?.antiSynergies) ? item.antiSynergies.map(String) : [],
          notes: String(item?.notes || item?.comment || '').slice(0, 160),
        })
      }
    } else if (parsed && typeof parsed === 'object') {
      const mapObj =
        parsed.weights && typeof parsed.weights === 'object' && !Array.isArray(parsed.weights)
          ? parsed.weights
          : parsed.scores && typeof parsed.scores === 'object' && !Array.isArray(parsed.scores)
            ? parsed.scores
            : parsed
      const nums = Object.values(mapObj)
        .map(v => (typeof v === 'number' ? v : typeof v === 'object' && v ? Number((v as any).score ?? (v as any).weight) : NaN))
        .filter(n => Number.isFinite(n))
      const maxNum = nums.length ? Math.max(...nums) : 100
      for (const [k, v] of Object.entries(mapObj)) {
        if (['version', 'schema', 'game', 'gameId', 'character', 'source', 'policy', 'name'].includes(k)) continue
        if (typeof v === 'number' && Number.isFinite(v)) {
          const score = scaleNumberTo100(v, maxNum)
          entries.push({ id: k, aliases: [], score, tier: scoreToTier(score), synergies: [], antiSynergies: [], notes: '' })
        } else if (typeof v === 'string' && /^[SABCDEF][+-]?$/i.test(v.trim())) {
          const score = tierToScore(v)
          entries.push({ id: k, aliases: [], score, tier: v.trim().toUpperCase(), synergies: [], antiSynergies: [], notes: '' })
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
          const obj: any = v
          const numRaw = Number(obj.score ?? obj.weight ?? obj.rating)
          const tierRaw = String(obj.tier || obj.baseTier || '').toUpperCase()
          const score = Number.isFinite(numRaw) ? scaleNumberTo100(numRaw, maxNum) : tierToScore(tierRaw)
          entries.push({
            id: k,
            aliases: Array.isArray(obj.aliases) ? obj.aliases.map(String) : [],
            score,
            tier: tierRaw || scoreToTier(score),
            synergies: Array.isArray(obj.synergies) ? obj.synergies.map(String) : [],
            antiSynergies: Array.isArray(obj.antiSynergies) ? obj.antiSynergies.map(String) : [],
            notes: String(obj.notes || '').slice(0, 160),
          })
        }
      }
    }
  }

  if (!entries.length) {
    throw Error('未能从该 JSON 中识别到有效的卡牌或策略权重条目')
  }

  return {
    format: 'generic-json',
    name: String(parsed?.name || baseName),
    character: detectCharacterFromText(String(parsed?.character || baseName)),
    gameVersionHint: String(parsed?.game_version || parsed?.gameVersion || ''),
    policy: { ...DEFAULT_POLICY, ...(parsed?.policy || {}) },
    entries,
    summary: `通用 JSON 权重 · 共 ${entries.length} 条`,
  }
}

export function inspectNeuralWeightFile(
  filePath: string,
  fileName: string,
  sha256: string,
  sizeBytes: number,
  localGameVersion = ''
): {
  format: WeightFormat
  name: string
  character: string
  gameVersionHint: string
  summary: string
  compatibilityNote: string
} {
  const ext = path.extname(fileName).toLowerCase()
  const base = path.basename(fileName)
  const lower = base.toLowerCase()
  const character = detectCharacterFromText(base)

  // Read only first 64 bytes safely (never execute pickle!)
  let header = Buffer.alloc(0)
  try {
    const fd = fs.openSync(filePath, 'r')
    try {
      header = Buffer.alloc(64)
      header = header.subarray(0, fs.readSync(fd, header, 0, 64, 0))
    } finally { fs.closeSync(fd) }
  } catch { throw Error('无法读取模型文件头') }
  const isZipArchive = header.length >= 4 && header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04

  const known = KNOWN_SPIRENET_SHA256[sha256.toLowerCase()]
  if (known) {
    const verMismatch = localGameVersion && localGameVersion !== known.version
    return {
      format: 'spirenet-pt',
      name: known.label,
      character: known.character,
      gameVersionHint: known.version,
      summary: `已通过官方 SHA-256 校验 · ${known.label}（${(sizeBytes / 1048576).toFixed(1)} MB）`,
      compatibilityNote: verMismatch
        ? `该神经网络权重针对 ${known.version} 编码器训练（本机游戏为 ${localGameVersion}）；可一键部署到 SpireAdvisor 模型目录并在升级游戏版本后直推。`
        : '已验证与 SpireNet / SpireAdvisor 兼容，可一键部署到 %LOCALAPPDATA%\\SpireAdvisor\\models\\ 实现毫秒级直推。',
    }
  }

  // Heuristic identification of GitHub STS2 RL families
  if ((ext === '.pt' || ext === '.pth') && /-[sdh]\d+|ema|dread|calc6|spirenet/i.test(lower)) {
    const stepMatch = base.match(/v(\d{4,7})/i)
    const isDread = /dread/i.test(lower)
    const hintVer = /calc6r6|v115/i.test(lower) ? 'v0.115.0' : 'v0.114.0'
    return {
      format: 'spirenet-pt',
      name: `SpireNet 权重 · ${base}`,
      character,
      gameVersionHint: hintVer,
      summary: `PyTorch 强化学习权重（${isZipArchive ? 'ZIP 文件头' : 'Binary'} · ${character}${isDread ? ' · 恐惧模式' : ''}${stepMatch ? ' · 步数 v' + stepMatch[1] : ''} · ${(sizeBytes / 1048576).toFixed(1)} MB）`,
      compatibilityNote: localGameVersion
        ? `识别为 YuuLuo/spirenet 风格权重（本机游戏 ${localGameVersion}）。神经网络 .pt 权重需由 SpireAdvisor C# 观测编码器推理，可点「部署到 SpireAdvisor 目录」收纳同步。`
        : '识别为 YuuLuo/spirenet 风格权重，可一键部署到 %LOCALAPPDATA%\\SpireAdvisor\\models\\ 目录。',
    }
  }

  if ((ext === '.pt' || ext === '.pth') && /student|alphadefect|_ema_|_raw_/i.test(lower)) {
    const stepMatch = base.match(/v(\d{4,7})/i)
    return {
      format: 'alphadefect-pt',
      name: `AlphaDefect 权重 · ${base}`,
      character,
      gameVersionHint: /ironclad|fool|necro/i.test(lower) ? 'v0.113.1' : 'v0.111.0',
      summary: `AlphaDefect PPO 权重（${character}${stepMatch ? ' · v' + stepMatch[1] : ''} · ${(sizeBytes / 1048576).toFixed(1)} MB）`,
      compatibilityNote: '识别为 hmty-CHEN/AlphaDefect-Public 强化学习权重，已安全建档并记录 SHA-256 校验值。',
    }
  }

  if (ext === '.bin' && /(ironclad|silent|defect|necrobinder|regent)/i.test(lower)) {
    return {
      format: 'sts2ai-bin',
      name: `sts2ai 导出权重 · ${base}`,
      character,
      gameVersionHint: 'v0.107.1',
      summary: `HalfVulpes/sts2ai C# 零搜索网络权重（${character} · ${(sizeBytes / 1048576).toFixed(1)} MB）`,
      compatibilityNote: '识别为 HalfVulpes/sts2ai 导出的 C# 神经网络 .bin 权重（针对游戏 v0.107.1 词汇表 2650），已纳入本地权重库管理。',
    }
  }

  return {
    format: 'neural-checkpoint',
    name: base,
    character,
    gameVersionHint: '',
    summary: `神经网络权重文件（${ext.toUpperCase().slice(1)} · ${(sizeBytes / 1048576).toFixed(1)} MB · SHA256 ${sha256.slice(0, 10)}…）`,
    compatibilityNote: '二进制神经网络权重已安全收纳；若要直接影响当前中枢的大模型/规则决策，请同时启用 JSON/CSV 评分权重文件。',
  }
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

function safeId(gameId: string): string {
  const norm = identifyGameId(gameId)
  return norm.replace(/[^a-z0-9\u4e00-\u9fff_-]+/gi, '_').slice(0, 64) || 'sts2'
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(String(raw || 'weights.json'))
  return base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || 'weights.json'
}

function validScores(p:{policy:WeightPolicy;entries:WeightEntry[]}) {
  const {skipThreshold,deckSoftCap,blockPriority}=p.policy
  return [skipThreshold,deckSoftCap,blockPriority].every(Number.isFinite) &&
    p.entries.every(e=>typeof e?.id==='string' && Number.isFinite(e.score) && Array.isArray(e.aliases) &&
      Array.isArray(e.synergies) && Array.isArray(e.antiSynergies) && typeof e.notes==='string')
}

export class WeightStore {
  private root: string

  constructor(private home: string) {
    this.root = path.join(home, 'games')
    fs.mkdirSync(this.root, { recursive: true })
  }

  private weightsDir(gameId: string): string {
    const dir = path.join(this.root, safeId(gameId), 'weights')
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  private indexPath(gameId: string): string {
    return path.join(this.weightsDir(gameId), 'weights-index.json')
  }

  private errors = new Map<string,string>()
  readError(gameId:string) { return this.errors.get(safeId(gameId)) }
  private readProfiles(gameId: string, strict = false): WeightProfile[] {
    const id = safeId(gameId)
    this.errors.delete(id)
    try {
      const fp = path.join(this.root,id,'weights','weights-index.json')
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'))
      if (parsed.version !== 1 || parsed.gameId !== id || !Array.isArray(parsed.profiles)) throw Error()
      for (const p of parsed.profiles) {
        if (!p?.id || p.gameId !== id || !Array.isArray(p.entries) || !p.policy ||
          !validScores(p) ||
          !['scoring','neural'].includes(p.kind) || !/^[a-f0-9]{64}$/i.test(p.sha256) ||
          path.dirname(path.resolve(p.storedPath)) !== path.dirname(fp) ||
          !/^[a-f0-9]{8}-/i.test(path.basename(p.storedPath))) throw Error()
        p.digestVerified = p.kind === 'neural' && !!KNOWN_SPIRENET_SHA256[p.sha256]
      }
      return parsed.profiles
    } catch(e:any) {
      if (e.code === 'ENOENT') return []
      const msg='权重索引读取失败，已禁止覆盖，请检查备份'
      this.errors.set(id,msg)
      if(strict) throw Error(msg)
      return []
    }
  }

  private collect(file:string | undefined, profiles:WeightProfile[]) {
    if(file && !profiles.some(p=>p.storedPath===file)) {
      try { fs.unlinkSync(file) } catch {}
    }
  }

  private writeProfiles(gameId: string, profiles: WeightProfile[]) {
    if (this.readError(gameId)) throw Error(this.readError(gameId))
    if(!profiles.every(validScores)) throw Error('权重分数或策略参数无效，请填写有效数字')
    atomic(this.indexPath(gameId), JSON.stringify({ version: 1, gameId: safeId(gameId), profiles }, null, 2))
  }

  listGameIds(): string[] {
    if (!fs.existsSync(this.root)) return []
    try { return fs.readdirSync(this.root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name) }
    catch { return [] }
  }

  countByGame(): Record<string, number> {
    const map: Record<string, number> = {}
    for (const id of this.listGameIds()) {
      map[id] = this.readProfiles(id).filter(p => p.enabled).length
    }
    return map
  }

  getPresets(gameId = 'sts2'): GitHubWeightPreset[] {
    const id = safeId(gameId)
    return GITHUB_STS2_PRESETS.filter(p => p.gameId === id)
  }

  listSummaries(gameId: string): WeightProfileSummary[] {
    return this.readProfiles(gameId)
      .slice()
      .sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.updatedAt - a.updatedAt)
      .map(p => {
        const { entries, ...rest } = p
        return {
          ...rest,
          sampleEntries: (entries || []).slice().sort((a, b) => b.score - a.score).slice(0, 12),
        }
      })
  }

  getProfile(gameId: string, profileId: string): WeightProfile | undefined {
    return this.readProfiles(gameId).find(p => p.id === profileId)
  }

  async importLocalFile(gameId:string, sourcePath:string, localGameVersion='', sourceUrl=''):Promise<WeightProfile> {
    const cleanPath = String(sourcePath || '').trim()
    if (!cleanPath || !fs.existsSync(cleanPath)) throw Error('选择的权重文件不存在')
    const stat = fs.statSync(cleanPath)
    if (!stat.isFile()) throw Error('请选择具体的权重文件')
    const ext = path.extname(cleanPath).toLowerCase()
    const isNeural = ['.pt', '.pth', '.bin', '.onnx', '.safetensors'].includes(ext)
    const maxBytes = isNeural ? 320 * 1024 * 1024 : 8 * 1024 * 1024
    if (stat.size > maxBytes) {
      throw Error(isNeural ? '神经网络权重单文件不能超过 320 MiB' : '评分权重单文件不能超过 8 MiB')
    }

    const gid = safeId(gameId)
    const dir = this.weightsDir(gid)
    const origName = sanitizeFileName(path.basename(cleanPath))
    const id = randomUUID()
    const storedName = `${id.slice(0, 8)}-${origName}`
    const storedPath = path.join(dir, storedName)
    fs.copyFileSync(cleanPath,storedPath,fs.constants.COPYFILE_EXCL)

    try {
      const sha256 = await computeFileSha256(storedPath)
      const now = Date.now()
      let profile: WeightProfile

      if (isNeural) {
        const meta = inspectNeuralWeightFile(storedPath, origName, sha256, stat.size, localGameVersion)
        profile = {
          id,
          gameId: gid,
          name: meta.name,
          fileName: origName,
          storedPath,
          sourceUrl: '',
          format: meta.format,
          kind: 'neural',
          enabled: true,
          character: meta.character,
          gameVersionHint: meta.gameVersionHint,
          sha256,
          sizeBytes: stat.size,
          entryCount: 0,
          summary: meta.summary,
          compatibilityNote: meta.compatibilityNote,
          deployedToSpireAdvisor: false,
          policy: { ...DEFAULT_POLICY },
          entries: [],
          createdAt: now,
          updatedAt: now,
        }
      } else {
        const text = fs.readFileSync(storedPath, 'utf8')
        const parsed = parseScoringWeightText(text, origName)
        profile = {
          id,
          gameId: gid,
          name: parsed.name,
          fileName: origName,
          storedPath,
          sourceUrl: '',
          format: parsed.format,
          kind: 'scoring',
          enabled: true,
          character: parsed.character,
          gameVersionHint: parsed.gameVersionHint,
          sha256,
          sizeBytes: stat.size,
          entryCount: parsed.entries.length,
          summary: parsed.summary,
          compatibilityNote: '已解析为通用决策权重，开启后将在每次选牌、商店、删牌与出牌时自动生效。',
          deployedToSpireAdvisor: false,
          policy: parsed.policy,
          entries: parsed.entries,
          createdAt: now,
          updatedAt: now,
        }
      }

      profile.digestVerified = isNeural && !!KNOWN_SPIRENET_SHA256[sha256]
      if(sourceUrl) profile.sourceUrl=sourceUrl
      const list = this.readProfiles(gid,true)
      let oldPath:string|undefined
      // Replace duplicate SHA-256 smoothly if re-importing same file
      const dupIdx = list.findIndex(p => p.sha256 === sha256 && p.fileName === origName)
      if (dupIdx >= 0) {
        oldPath = list[dupIdx].storedPath
        profile.id = list[dupIdx].id
        list[dupIdx] = profile
      } else {
        list.push(profile)
      }
      this.writeProfiles(gid, list)
      this.collect(oldPath,list)
      return profile
    } catch (err) {
      try { fs.unlinkSync(storedPath) } catch {}
      throw err
    }
  }

  async importFromGitHubUrl(
    gameId: string,
    rawInputUrl: string,
    localGameVersion = '',
    fetchImpl: typeof fetch = globalThis.fetch
  ): Promise<WeightProfile> {
    const url = normalizeGitHubRawUrl(rawInputUrl)
    const u = new URL(url)
    const fileName = sanitizeFileName(path.basename(u.pathname) || 'github-weights.json')
    const ext = path.extname(fileName).toLowerCase()
    const isNeural = ['.pt', '.pth', '.bin', '.onnx', '.safetensors'].includes(ext)
    const maxBytes = isNeural ? 320 * 1024 * 1024 : 8 * 1024 * 1024

    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), 45000)
    const gid = safeId(gameId)
    let temp = ''
    try {
      let current=url
      for(let hop=0;hop<=5;hop++){
        const res = await fetchImpl(current,{redirect:'manual',signal:ac.signal,
          headers:{'User-Agent':'IndieAIHub'}})
        if ([301,302,303,307,308].includes(res.status)) {
          await res.body?.cancel()
          const next=res.headers.get('location')
          if (!next) throw Error('下载跳转缺少地址')
          current=normalizeGitHubRawUrl(new URL(next,current).href)
          continue
        }
        if (!res.ok || !res.body) throw Error('下载失败 HTTP '+res.status)
        if(Number(res.headers.get('content-length'))>maxBytes) throw Error('下载文件超出安全体积上限')
        temp=fs.mkdtempSync(path.join(this.weightsDir(gid),'dl-'))
        const file=path.join(temp,fileName)
        const reader=res.body.getReader()
        const fd=fs.openSync(file,'wx')
        let total=0
        try {
          for (;;) {
            const {done,value}=await reader.read()
            if(done) break
            total+=value.length
            if(total>maxBytes) throw Error('下载文件超出安全体积上限')
            fs.writeFileSync(fd,value)
          }
        } finally {fs.closeSync(fd)}
        if(!total) throw Error('下载的权重文件为空')
        return await this.importLocalFile(gid,file,localGameVersion,url)
      }
      throw Error('下载跳转次数过多')
    } finally {
      clearTimeout(timer)
      ac.abort()
      if(temp) await fs.promises.rm(temp,{recursive:true,force:true,maxRetries:3})
    }
  }

  createCustomProfile(
    gameId: string,
    input: {
      name: string
      character?: string
      policy?: Partial<WeightPolicy>
      entries?: Array<{ id: string; aliases?: string[]; score?: number; tier?: string; synergies?: string[]; notes?: string }>
    }
  ): WeightProfile {
    const gid = safeId(gameId)
    const name = String(input.name || '').trim().slice(0, 64)
    if (!name) throw Error('请输入权重文件名称')
    const character = String(input.character || 'all').trim() || 'all'
    const policy: WeightPolicy = {
      scope: input.policy?.scope ?? 'all',
      skipThreshold: Math.max(0, Math.min(100, Number(input.policy?.skipThreshold ?? DEFAULT_POLICY.skipThreshold))),
      deckSoftCap: Math.max(5, Math.min(60, Number(input.policy?.deckSoftCap ?? DEFAULT_POLICY.deckSoftCap))),
      blockPriority: Math.max(0.5, Math.min(2.0, Number(input.policy?.blockPriority ?? DEFAULT_POLICY.blockPriority))),
      notes: String(input.policy?.notes ?? DEFAULT_POLICY.notes).slice(0, 220),
    }
    const entries: WeightEntry[] = (input.entries || [])
      .filter(e => e && String(e.id || '').trim())
      .map(e => {
        const sc = Math.round(Math.max(0, Math.min(100, Number(e.score ?? tierToScore(e.tier || 'B')))))
        return {
          id: String(e.id).trim(),
          aliases: Array.isArray(e.aliases) ? e.aliases.map(String) : [],
          score: sc,
          tier: String(e.tier || scoreToTier(sc)).toUpperCase(),
          synergies: Array.isArray(e.synergies) ? e.synergies.map(String) : [],
          antiSynergies: [],
          notes: String(e.notes || '').slice(0, 180),
        }
      })

    const id = randomUUID()
    const fileName = sanitizeFileName(name.replace(/\s+/g, '-') + '.weights.json')
    const storedPath = path.join(this.weightsDir(gid), `${id.slice(0, 8)}-${fileName}`)
    const payload = {
      schema: 'indie-hub-weights-v1',
      gameId: gid,
      name,
      character,
      policy,
      entries,
    }
    const rawText = JSON.stringify(payload, null, 2)
    const list=this.readProfiles(gid,true)
    atomic(storedPath, rawText)
    const sha256 = createHash('sha256').update(rawText).digest('hex')
    const now = Date.now()
    const profile: WeightProfile = {
      id,
      gameId: gid,
      name,
      fileName,
      storedPath,
      sourceUrl: '',
      format: 'hub-native',
      kind: 'scoring',
      enabled: true,
      character,
      gameVersionHint: '',
      sha256,
      sizeBytes: Buffer.byteLength(rawText, 'utf8'),
      entryCount: entries.length,
      summary: `本中枢自定义权重 · 共 ${entries.length} 条（跳过阈值 ${policy.skipThreshold} 分）`,
      compatibilityNote: '可直接编辑保存与导出分享，开启后立即生效。',
      deployedToSpireAdvisor: false,
      policy,
      entries,
      createdAt: now,
      updatedAt: now,
    }
    list.push(profile)
    try {this.writeProfiles(gid,list)} catch(e){this.collect(storedPath,[]);throw e}
    return profile
  }

  updateProfile(
    gameId: string,
    profileId: string,
    patch: {
      enabled?: boolean
      name?: string
      policy?: Partial<WeightPolicy>
      upsertEntry?: { id: string; aliases?: string[]; score?: number; tier?: string; synergies?: string[]; notes?: string }
      removeEntryId?: string
    }
  ): WeightProfile {
    const gid = safeId(gameId)
    const list=this.readProfiles(gid,true)
    const p = list.find(x => x.id === profileId)
    if (!p) throw Error('未找到对应的权重文件')

    if (typeof patch.enabled === 'boolean') p.enabled = patch.enabled
    if (patch.name !== undefined && patch.name.trim()) p.name = patch.name.trim().slice(0, 64)
    if (patch.policy) {
      p.policy = {
        ...p.policy,
        ...patch.policy,
        skipThreshold: Math.max(0, Math.min(100, Number(patch.policy.skipThreshold ?? p.policy.skipThreshold))),
        deckSoftCap: Math.max(5, Math.min(60, Number(patch.policy.deckSoftCap ?? p.policy.deckSoftCap))),
        blockPriority: Math.max(0.5, Math.min(2.0, Number(patch.policy.blockPriority ?? p.policy.blockPriority))),
      }
    }
    if (patch.upsertEntry && String(patch.upsertEntry.id || '').trim()) {
      const cleanId = String(patch.upsertEntry.id).trim()
      const sc = Math.round(Math.max(0, Math.min(100, Number(patch.upsertEntry.score ?? tierToScore(patch.upsertEntry.tier || 'B')))))
      const entry: WeightEntry = {
        id: cleanId,
        aliases: Array.isArray(patch.upsertEntry.aliases) ? patch.upsertEntry.aliases.map(String) : [],
        score: sc,
        tier: String(patch.upsertEntry.tier || scoreToTier(sc)).toUpperCase(),
        synergies: Array.isArray(patch.upsertEntry.synergies) ? patch.upsertEntry.synergies.map(String) : [],
        antiSynergies: [],
        notes: String(patch.upsertEntry.notes || '').slice(0, 180),
      }
      const idx = p.entries.findIndex(e => normalizeCardKey(e.id) === normalizeCardKey(cleanId))
      if (idx >= 0) p.entries[idx] = entry
      else p.entries.push(entry)
      p.entryCount = p.entries.length
    }
    if (patch.removeEntryId) {
      p.entries = p.entries.filter(e => normalizeCardKey(e.id) !== normalizeCardKey(patch.removeEntryId!))
      p.entryCount = p.entries.length
    }
    const previous=p.storedPath
    if (p.kind === 'scoring') {
      p.summary = `${p.format === 'hub-native' ? '本中枢自定义权重' : p.format} · 共 ${p.entries.length} 条（跳过阈值 ${p.policy.skipThreshold} 分）`
      // Keep native json file synced on disk
      if (p.format === 'hub-native' && p.storedPath) {
        const raw = JSON.stringify(
          { schema: 'indie-hub-weights-v1', gameId: gid, name: p.name, character: p.character, policy: p.policy, entries: p.entries },
          null,
          2
        )
        p.storedPath=path.join(this.weightsDir(gid),randomUUID()+'-'+sanitizeFileName(p.fileName))
        atomic(p.storedPath, raw)
        p.sizeBytes = Buffer.byteLength(raw, 'utf8')
        p.sha256 = createHash('sha256').update(raw).digest('hex')
      }
    }
    p.updatedAt = Date.now()
    try {this.writeProfiles(gid,list)} catch(e) {
      if(p.storedPath!==previous) this.collect(p.storedPath,[])
      throw e
    }
    this.collect(previous,list)
    return p
  }

  deleteProfile(gameId: string, profileId: string): boolean {
    const gid = safeId(gameId)
    const list=this.readProfiles(gid,true)
    const idx = list.findIndex(p => p.id === profileId)
    if (idx < 0) return false
    const removed = list.splice(idx, 1)[0]
    this.writeProfiles(gid,list)
    this.collect(removed.storedPath,list)
    return true
  }

  exportProfileJson(gameId: string, profileId: string): string {
    const p = this.getProfile(gameId, profileId)
    if (!p) throw Error('未找到对应的权重文件')
    if (p.kind !== 'scoring') throw Error('仅评分/策略权重支持导出为 JSON 模板')
    return JSON.stringify(
      {
        schema: 'indie-hub-weights-v1',
        gameId: p.gameId,
        name: p.name,
        character: p.character,
        sourceUrl: p.sourceUrl || undefined,
        policy: p.policy,
        entries: p.entries,
      },
      null,
      2
    )
  }

  deployNeuralToSpireAdvisor(gameId: string, profileId: string, overrideDir?: string): { targetPath: string; profile: WeightProfile } {
    const gid = safeId(gameId)
    const list=this.readProfiles(gid,true)
    const p = list.find(x => x.id === profileId)
    if (!p) throw Error('未找到权重文件')
    if (p.kind !== 'neural' || !fs.existsSync(p.storedPath)) {
      throw Error('仅已导入的神经网络权重文件支持同步到 SpireAdvisor 模型目录')
    }
    const localAppData = overrideDir || path.join(process.env.LOCALAPPDATA || this.home, 'SpireAdvisor', 'models')
    fs.mkdirSync(localAppData, { recursive: true })
    const dest = path.join(localAppData, sanitizeFileName(p.fileName))
    if(!/\.(pt|pth|bin|onnx|safetensors)$/i.test(dest)) throw Error('模型格式不允许')
    const staged=dest+'.'+randomUUID()+'.tmp'
    try {
      fs.copyFileSync(p.storedPath,staged,fs.constants.COPYFILE_EXCL)
      const fd=fs.openSync(staged,'r')
      const hash=createHash('sha256')
      try {
        const buf=Buffer.alloc(65536)
        for(let n;(n=fs.readSync(fd,buf,0,buf.length,null))>0;) hash.update(buf.subarray(0,n))
      } finally {fs.closeSync(fd)}
      if(hash.digest('hex')!==p.sha256) throw Error('模型摘要不一致，已取消部署')
      fs.renameSync(staged,dest)
    } finally {try{fs.unlinkSync(staged)}catch{}}
    p.deployedToSpireAdvisor = true
    p.updatedAt = Date.now()
    this.writeProfiles(gid, list)
    return { targetPath: dest, profile: p }
  }

  /**
   * Extracts only the cards/items visible in the current turn state & actions,
   * matches them against enabled scoring weight files (supporting CN<->EN aliases),
   * and builds a crisp low-Token guidance block for DecisionBrain & MCP.
   */
  buildGuidanceForState(gameId: string, stateText: string, actions: any[] = []): WeightGuidance | null {
    const gid = safeId(gameId)
    if (!gid || gid === 'unknown') return null
    const scene=sceneScope(stateText,actions)
    const active = this.readProfiles(gid).filter(p => p.enabled && p.kind === 'scoring' && p.entries.length > 0 &&
      (!p.policy?.scope || p.policy.scope==='all' || p.policy.scope===scene))
      .sort((a,b)=>Number(a.policy?.scope===scene)-Number(b.policy?.scope===scene))
    if (!active.length) return null

    // Detect active character if mentioned in state text to avoid noise from other characters
    const stateChar = detectCharacterFromText(stateText)

    // Merge scoring lookup map across enabled profiles (character-matching profiles get priority)
    const lookup = new Map<string, { entry: WeightEntry; sourceName: string; priority: number }>()
    const mergedPolicy: WeightPolicy = { ...DEFAULT_POLICY }
    let policyApplied = false

    for (const prof of active) {
      const prio = stateChar !== 'all' && prof.character === stateChar ? 2 : prof.character === 'all' ? 1 : 0
      if (!policyApplied || prof.format === 'hub-native') {
        mergedPolicy.scope = prof.policy?.scope || 'all'
        mergedPolicy.skipThreshold = prof.policy?.skipThreshold ?? mergedPolicy.skipThreshold
        mergedPolicy.deckSoftCap = prof.policy?.deckSoftCap ?? mergedPolicy.deckSoftCap
        mergedPolicy.blockPriority = prof.policy?.blockPriority ?? mergedPolicy.blockPriority
        if (prof.policy?.notes) mergedPolicy.notes = prof.policy.notes
        policyApplied = true
      }
      for (const entry of prof.entries) {
        const keys = new Set<string>([normalizeCardKey(entry.id)])
        for (const a of entry.aliases || []) keys.add(normalizeCardKey(a))
        for (const k of keys) {
          if (!k) continue
          const prev = lookup.get(k)
          if (!prev || prio > prev.priority || (prio === prev.priority && prof.format === 'hub-native')) {
            lookup.set(k, { entry, sourceName: prof.name, priority: prio })
          }
        }
      }
    }

    // Collect candidate card names from current stateText & legal actions (hand, reward, shop, enum)
    const candidates = new Set<string>()
    const text = String(stateText || '')
    // 1. Markdown bullet items like "- `0`: 痛击 (Bash)" or "- Battle Trance: ..."
    for (const m of text.matchAll(/^\s*[-*]\s*(?:`\d+`\s*[:：]\s*)?([^\n(（:：|]{2,40})(?:\s*[（(]([^)）]{2,40})[)）])?/gm)) {
      if (m[1]) candidates.add(m[1].trim())
      if (m[2]) candidates.add(m[2].trim())
    }
    // 2. Action schema enums (e.g. MockSpire card_id enum or STS2 select_card / play_card options)
    for (const a of actions || []) {
      const props = a?.schema?.properties
      if (props && typeof props === 'object') {
        for (const def of Object.values(props) as any[]) {
          if (Array.isArray(def?.enum)) {
            for (const v of def.enum) {
              if (typeof v === 'string' && v.trim()) candidates.add(v.trim())
            }
          }
        }
      }
    }
    // 3. Direct substring scan for known Chinese aliases present in stateText
    for (const cn of Object.keys(CN_TO_EN_ALIASES)) {
      if (text.includes(cn)) candidates.add(cn)
    }

    const matched: WeightGuidance['matched'] = []
    const seenMatched = new Set<string>()

    const tryResolve = (rawName: string) => {
      const clean = normalizeCardKey(rawName)
      if (!clean) return null
      if (lookup.has(clean)) return lookup.get(clean)!
      // Strip mock numeric suffix like strike_1 -> strike
      const baseSlug = clean.replace(/\s+\d+$/, '')
      if (baseSlug && lookup.has(baseSlug)) return lookup.get(baseSlug)!
      // Check Chinese -> English alias table
      const rawTrim = rawName.trim()
      const enAliases = CN_TO_EN_ALIASES[rawTrim]
      if (enAliases) {
        for (const al of enAliases) {
          const hit = lookup.get(normalizeCardKey(al))
          if (hit) return hit
        }
      }
      // Check English base card against character-suffixed keys (e.g. "strike" -> "strike ironclad")
      if (stateChar !== 'all') {
        const charKey = `${baseSlug} ${stateChar}`
        if (lookup.has(charKey)) return lookup.get(charKey)!
      }
      return null
    }

    for (const c of candidates) {
      const hit = tryResolve(c)
      if (!hit) continue
      const dedupeKey = normalizeCardKey(hit.entry.id)
      if (seenMatched.has(dedupeKey)) continue
      seenMatched.add(dedupeKey)
      matched.push({
        card: c,
        matchedId: hit.entry.id,
        score: hit.entry.score,
        tier: hit.entry.tier || scoreToTier(hit.entry.score),
        synergies: hit.entry.synergies || [],
        notes: hit.entry.notes || '',
        belowSkipThreshold: hit.entry.score < mergedPolicy.skipThreshold,
        sourceName: hit.sourceName,
      })
    }

    // Sort highest score first and cap to 12 items to keep prompt ultra-compact!
    matched.sort((a, b) => b.score - a.score)
    const top = matched.slice(0, 12)
    const activeNames = active.map(p => p.name)

    const lines: string[] = [
      `权重库（${activeNames.join(' + ')}）策略参数：跳过阈值=${mergedPolicy.skipThreshold}分，牌组软上限=${mergedPolicy.deckSoftCap}张${mergedPolicy.notes ? '；' + mergedPolicy.notes : ''}`,
    ]
    if (top.length) {
      for (const m of top) {
        const syn = m.synergies.length ? ` · 协同:${m.synergies.slice(0, 3).join('/')}` : ''
        const skipTag = m.belowSkipThreshold ? ' · 低于跳过阈值' : ''
        const note = m.notes ? ` · ${m.notes.slice(0, 48)}` : ''
        lines.push(`- ${m.card} (${m.matchedId}): ${m.tier}级 ${m.score}分${syn}${skipTag}${note}`)
      }
    } else {
      lines.push('（当前画面未直接匹配具体卡牌名，请遵循上述跳过阈值与策略参数）')
    }

    return {
      gameId: gid,
      activeProfiles: activeNames,
      policy: mergedPolicy,
      matched: top,
      summaryText: lines.join('\n'),
    }
  }
}
