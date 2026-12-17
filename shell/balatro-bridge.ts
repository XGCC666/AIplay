import { WebSocket } from 'ws'

const GAME_NAME = 'Balatro (小丑牌)'

const SUIT_CN: Record<string, string> = { H: '♥红桃', D: '♦方块', C: '♣梅花', S: '♠黑桃' }
const RANK_CN: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' }
const HAND_CN: Record<string, string> = {
  'High Card': '高牌',
  'Pair': '对子',
  'Two Pair': '两对',
  'Three of a Kind': '三条',
  'Straight': '顺子',
  'Flush': '同花',
  'Full House': '葫芦',
  'Four of a Kind': '四条',
  'Straight Flush': '同花顺',
  'Five of a Kind': '五条',
  'Flush House': '同花葫芦',
  'Flush Five': '同花五条',
}

function fmtPlayingCard(c: any, idx: number) {
  if (!c) return `[${idx}] 未知牌`
  if (c.state?.hidden) return `[${idx}] (背面隐藏)`
  const suit = SUIT_CN[c.value?.suit] || c.value?.suit || ''
  const rank = RANK_CN[c.value?.rank] || c.value?.rank || c.label || c.key
  const mods: string[] = []
  if (c.modifier?.enhancement) mods.push(`增强:${c.modifier.enhancement}`)
  if (c.modifier?.edition) mods.push(`版本:${c.modifier.edition}`)
  if (c.modifier?.seal) mods.push(`蜡封:${c.modifier.seal}`)
  if (c.state?.debuff) mods.push('已削弱')
  return `[${idx}] ${suit}${rank}${mods.length ? ` (${mods.join(', ')})` : ''}`
}

function fmtItem(c: any, idx: number, showBuy = false) {
  const name = c.label || c.key || '未知'
  const eff = c.value?.effect ? ` : ${c.value.effect}` : ''
  const mods: string[] = []
  if (c.modifier?.edition) mods.push(c.modifier.edition)
  if (c.modifier?.eternal) mods.push('永恒')
  if (c.modifier?.perishable) mods.push(`易腐(${c.modifier.perishable})`)
  if (c.modifier?.rental) mods.push('租借')
  const price = showBuy ? ` [$${c.cost?.buy ?? '?'}]` : (c.cost?.sell != null ? ` [卖$${c.cost.sell}]` : '')
  return `[${idx}] ${name}${mods.length ? `(${mods.join(',')})` : ''}${price}${eff}`
}

function getActiveBlind(blinds: any) {
  if (!blinds || typeof blinds !== 'object') return null
  for (const key of ['small', 'big', 'boss']) {
    const b = blinds[key]
    if (b && (b.status === 'CURRENT' || b.status === 'SELECT')) return b
  }
  return blinds.small || blinds.big || blinds.boss || null
}

function formatStateCn(gs: any) {
  const lines: string[] = []
  const state = gs.state || 'UNKNOWN'
  if (state === 'MENU') {
    lines.push('【小丑牌 · 主菜单】当前尚未开局，可直接调用 start_run 开始新的一局。')
    lines.push('推荐默认：RED（红牌组，每回合多 1 次弃牌）、WHITE（白注基础难度）。')
    return lines.join('\n')
  }
  const blind = getActiveBlind(gs.blinds)
  const scoreNow = gs.round?.chips ?? 0
  const scoreTarget = blind?.score ?? '?'
  const seedTag = gs.seed ? ` | 种子 ${gs.seed}` : ''
  lines.push(`【小丑牌 · ${state}】底注 Ante ${gs.ante_num ?? '?'} | 第 ${gs.round_num ?? '?'} 回合 | 金币 $${gs.money ?? 0} | 牌组 ${gs.deck || '-'}${seedTag}`)
  if (blind) {
    lines.push(`当前盲注：${blind.name || blind.type}（目标 ${scoreTarget} 分，当前 ${scoreNow} 分）${blind.effect && blind.effect !== 'No special effect' ? ` | 效果：${blind.effect}` : ''}`)
    if (state === 'BLIND_SELECT' && blind.tag_name) {
      lines.push(`跳过奖励标签：${blind.tag_name}（${blind.tag_effect || ''}）`)
    }
  }
  if (state === 'SELECTING_HAND') {
    lines.push(`剩余出牌：${gs.round?.hands_left ?? 0} 次 | 剩余弃牌：${gs.round?.discards_left ?? 0} 次`)
  }
  const jokers = gs.jokers?.cards || []
  lines.push(`小丑牌 (${jokers.length}/${gs.jokers?.limit ?? 5})：` + (jokers.length ? '' : '无'))
  jokers.forEach((j: any, i: number) => lines.push(`  ${fmtItem(j, i, false)}`))
  const consumables = gs.consumables?.cards || []
  if (consumables.length) {
    lines.push(`消耗牌 (${consumables.length}/${gs.consumables?.limit ?? 2})：`)
    consumables.forEach((c: any, i: number) => lines.push(`  ${fmtItem(c, i, false)}`))
  }
  const hand = gs.hand?.cards || []
  if (hand.length && (state === 'SELECTING_HAND' || state === 'SMODS_BOOSTER_OPENED')) {
    lines.push(`当前手牌 (${hand.length} 张，索引从 0 开始，单次最多选 5 张)：`)
    lines.push('  ' + hand.map((c: any, i: number) => fmtPlayingCard(c, i)).join(' | '))
  }
  if (state === 'SELECTING_HAND' && gs.hands) {
    const handList = ['High Card', 'Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind']
      .filter(k => gs.hands[k])
      .map(k => `${HAND_CN[k] || k} Lv.${gs.hands[k].level}(${gs.hands[k].chips}x${gs.hands[k].mult})`)
    if (handList.length) lines.push(`牌型基础分：${handList.join(' / ')}`)
  }
  if (state === 'SHOP') {
    lines.push(`商店（重随费用 $${gs.round?.reroll_cost ?? '?'}）：`)
    const shopCards = gs.shop?.cards || []
    lines.push(`  商品卡牌 (${shopCards.length})：` + (shopCards.length ? '' : '无'))
    shopCards.forEach((c: any, i: number) => lines.push(`    ${fmtItem(c, i, true)}`))
    const vouchers = gs.vouchers?.cards || []
    if (vouchers.length) {
      lines.push(`  优惠券 (${vouchers.length})：`)
      vouchers.forEach((c: any, i: number) => lines.push(`    ${fmtItem(c, i, true)}`))
    }
    const packs = gs.packs?.cards || []
    if (packs.length) {
      lines.push(`  补充包 (${packs.length})：`)
      packs.forEach((c: any, i: number) => lines.push(`    ${fmtItem(c, i, true)}`))
    }
  }
  if (state === 'SMODS_BOOSTER_OPENED') {
    const packCards = gs.pack?.cards || []
    lines.push(`已打开补充包 (${packCards.length} 张可选)：`)
    packCards.forEach((c: any, i: number) => lines.push(`  ${fmtItem(c, i, false)}`))
  }
  if (state === 'ROUND_EVAL') {
    if (gs.won) {
      lines.push('[GAME_OVER:WIN] 本局已击败第 8 底注 Boss 胜利通关！可调用 cash_out 进入无尽或返回主菜单。')
    } else {
      lines.push('本回合已过关，请调用 cash_out 结算金币并进入商店。')
    }
  }
  if (state === 'GAME_OVER') {
    lines.push(gs.won===true ? '[GAME_OVER:WIN] 本局胜利通关！可返回主菜单。' :
      gs.won===false ? '[GAME_OVER:LOSS] 本局战败。可返回主菜单。' : '结局尚未确认，请核对游戏画面。')
  }
  return lines.join('\n')
}

function buildActionsForState(gs: any) {
  const state = gs.state
  const actions: any[] = []
  let query = '请根据当前《小丑牌》局面选择最佳操作。'
  if (state === 'MENU') {
    actions.push({
      name: 'start_run',
      description: '开始一局新的《小丑牌》对局',
      schema: {
        type: 'object',
        properties: {
          deck: { type: 'string', enum: ['RED', 'BLUE', 'YELLOW', 'GREEN', 'BLACK'] },
          stake: { type: 'string', enum: ['WHITE', 'RED', 'GREEN', 'BLACK', 'BLUE', 'PURPLE', 'ORANGE', 'GOLD'] },
        },
        required: ['deck', 'stake'],
        additionalProperties: false,
      },
    })
    query = '当前在《小丑牌》主菜单，请调用 start_run 选择牌组和难度开局（默认 RED + WHITE）。'
  } else if (state === 'BLIND_SELECT') {
    const blind = getActiveBlind(gs.blinds)
    actions.push({ name: 'select_blind', description: `挑战当前盲注（${blind?.name || 'Blind'}，目标 ${blind?.score ?? '?'} 分）` })
    if (blind && (blind.type === 'SMALL' || blind.type === 'BIG')) {
      actions.push({ name: 'skip_blind', description: `跳过当前盲注，获得标签奖励：${blind.tag_name || ''}（${blind.tag_effect || ''}）` })
    }
    query = '请选择挑战当前盲注（select_blind）或跳过拿标签（skip_blind）。'
  } else if (state === 'SELECTING_HAND') {
    const handCount = gs.hand?.cards?.length || 0
    const maxSel = Math.min(5, Math.max(1, handCount))
    if (handCount > 0) {
      actions.push({
        name: 'play_cards',
        description: `从手牌中选 1 到 ${maxSel} 张打出得分（传入 0 到 ${handCount - 1} 的索引数组）`,
        schema: {
          type: 'object',
          properties: {
            cards: { type: 'array', items: { type: 'integer', minimum: 0, maximum: handCount - 1 }, minItems: 1, maxItems: maxSel, uniqueItems: true },
          },
          required: ['cards'],
          additionalProperties: false,
        },
      })
      if ((gs.round?.discards_left ?? 0) > 0) {
        actions.push({
          name: 'discard_cards',
          description: `弃掉 1 到 ${maxSel} 张手牌以换抽新牌（剩余弃牌 ${gs.round.discards_left} 次）`,
          schema: {
            type: 'object',
            properties: {
              cards: { type: 'array', items: { type: 'integer', minimum: 0, maximum: handCount - 1 }, minItems: 1, maxItems: maxSel, uniqueItems: true },
            },
            required: ['cards'],
            additionalProperties: false,
          },
        })
      }
    }
    const consCount = gs.consumables?.cards?.length || 0
    if (consCount > 0) {
      actions.push({
        name: 'use_consumable',
        description: '使用持有的塔罗/星球/幻灵消耗牌',
        schema: {
          type: 'object',
          properties: {
            consumable: { type: 'integer', minimum: 0, maximum: consCount - 1 },
            cards: { type: 'array', uniqueItems:true, maxItems:handCount, items: { type: 'integer', minimum: 0, maximum: Math.max(0, handCount - 1) } },
          },
          required: ['consumable'],
          additionalProperties: false,
        },
      })
    }
    query = '当前处于出牌阶段，请计算最优牌型选择 play_cards 出牌，或 discard_cards 弃牌凑大牌型。'
  } else if (state === 'ROUND_EVAL') {
    actions.push({ name: 'cash_out', description: '结算本回合奖金并进入商店' })
    query = '本回合胜利，请调用 cash_out 领钱进商店。'
  } else if (state === 'SHOP') {
    const money = gs.money ?? 0
    const shopCards = gs.shop?.cards || []
    const vouchers = gs.vouchers?.cards || []
    const packs = gs.packs?.cards || []
    const jokers = gs.jokers?.cards || []
    const consumables = gs.consumables?.cards || []
    const affordable=(items:any[])=>items.flatMap((c,i)=>Number.isFinite(c?.cost?.buy) && c.cost.buy<=money?[i]:[])
    const cardSlots=affordable(shopCards),voucherSlots=affordable(vouchers),packSlots=affordable(packs)
    if (cardSlots.length) {
      actions.push({
        name: 'buy_shop_card',
        description: '购买商店中的小丑牌或消耗牌',
        schema: { type: 'object', properties: { card: { type: 'integer', enum:cardSlots } }, required: ['card'], additionalProperties: false },
      })
    }
    if (voucherSlots.length) {
      actions.push({
        name: 'buy_voucher',
        description: '购买商店优惠券',
        schema: { type: 'object', properties: { voucher: { type: 'integer', enum:voucherSlots } }, required: ['voucher'], additionalProperties: false },
      })
    }
    if (packSlots.length) {
      actions.push({
        name: 'buy_pack',
        description: '购买并立刻打开商店补充包',
        schema: { type: 'object', properties: { pack: { type: 'integer', enum:packSlots } }, required: ['pack'], additionalProperties: false },
      })
    }
    if (Number.isFinite(gs.round?.reroll_cost) && money >= gs.round.reroll_cost) {
      actions.push({ name: 'reroll_shop', description: `花费 $${gs.round.reroll_cost} 刷新商店商品` })
    }
    if (jokers.length > 0) {
      actions.push({
        name: 'sell_joker',
        description: '出售一张已持有的小丑牌换钱或腾出槽位',
        schema: { type: 'object', properties: { joker: { type: 'integer', minimum: 0, maximum: jokers.length - 1 } }, required: ['joker'], additionalProperties: false },
      })
    }
    if (consumables.length > 0) {
      actions.push({
        name: 'use_consumable',
        description: '使用持有的消耗牌',
        schema: { type: 'object', properties: { consumable: { type: 'integer', minimum: 0, maximum: consumables.length - 1 } }, required: ['consumable'], additionalProperties: false },
      })
    }
    actions.push({ name: 'next_round', description: '离开商店进入下一盲注' })
    query = '当前在商店，请权衡金币利息、小丑协同和牌型成长，决定购买/刷新还是 next_round 离开商店。'
  } else if (state === 'SMODS_BOOSTER_OPENED') {
    const packCards = gs.pack?.cards || []
    const handCount = gs.hand?.cards?.length || 0
    if (packCards.length > 0) {
      const props: any = { card: { type: 'integer', minimum: 0, maximum: packCards.length - 1 } }
      if (handCount > 0) props.targets = { type: 'array', uniqueItems:true, maxItems:handCount, items: { type: 'integer', minimum: 0, maximum: handCount - 1 } }
      actions.push({
        name: 'pick_pack_card',
        description: '从当前打开的补充包中选择一张牌',
        schema: { type: 'object', properties: props, required: ['card'], additionalProperties: false },
      })
    }
    actions.push({ name: 'skip_pack', description: '跳过当前补充包不拿任何牌' })
    query = '已打开补充包，请选择 pick_pack_card 拿取/使用其中一张牌，或 skip_pack 跳过。'
  } else if (state === 'GAME_OVER') {
    actions.push({ name: 'return_to_menu', description: '返回主菜单' })
    query = '本局已结束，可调用 return_to_menu 返回主菜单。'
  }
  return { actions, query }
}

function stateSignature(gs: any) {
  return JSON.stringify({
    state: gs.state,
    seed: gs.seed || '',
    won: gs.won,
    ante: gs.ante_num,
    round: gs.round_num,
    money: gs.money,
    chips: gs.round?.chips,
    hands_left: gs.round?.hands_left,
    discards_left: gs.round?.discards_left,
    hand:gs.hand, jokers:gs.jokers, shop:gs.shop, packs:gs.packs, pack:gs.pack,
    consumables:gs.consumables, vouchers:gs.vouchers, reroll:gs.round?.reroll_cost,
    blind:getActiveBlind(gs.blinds), hands:gs.hands, deck:gs.deck, stake:gs.stake,
  })
}

const ACTIVE_RUN_STATES = new Set(['BLIND_SELECT', 'SELECTING_HAND', 'ROUND_EVAL', 'SHOP', 'SMODS_BOOSTER_OPENED'])

type ActiveBalatroRun = {
  key: string
  seed: string
  deck: string
  stake: string
  ante: number
  round: number
  lastBlind: string
  lastScore: string
  hadProgress: boolean
  finalized: boolean
  won: boolean
}

class Rejection extends Error {}
export class ManagedBalatroBridge {
  private ws?: WebSocket
  private rpcId = 1
  private stopped = false
  private busy = false
  private registeredNames: string[] = []
  private lastSig = ''
  private pollTimer?: NodeJS.Timeout
  private healthTimer?: NodeJS.Timeout
  private reconnectTimer?: NodeJS.Timeout
  private generation=new AbortController()
  private retries=0
  private polling=false
  private pollVersion=0
  private actionTimeoutMs:number
  private consecutivePollFailures = 0
  private currentRun: ActiveBalatroRun | null = null
  private pollIntervalMs: number
  private pollTimeoutMs: number
  private maxPollFailures: number

  constructor(
    private wsUrl: string,
    private rpcUrl = 'http://127.0.0.1:12346',
    private onStatus?: (msg: string) => void,
    private onGameExited?: () => void,
    opts?: { pollIntervalMs?:number;pollTimeoutMs?:number;maxPollFailures?:number;actionTimeoutMs?:number }
  ) {
    this.actionTimeoutMs=opts?.actionTimeoutMs??16000
    this.pollIntervalMs = Math.max(50, opts?.pollIntervalMs ?? 700)
    this.pollTimeoutMs = Math.max(300, opts?.pollTimeoutMs ?? 2200)
    this.maxPollFailures = Math.max(1, opts?.maxPollFailures ?? 2)
  }

  get active() {
    return !this.stopped
  }

  async checkHealth(): Promise<boolean> {
    try {
      const h = await this.rpc('health', undefined, this.pollTimeoutMs)
      return h?.status === 'ok'
    } catch {
      return false
    }
  }

  async probeAliveAndDisconnectIfGone(): Promise<boolean> {
    if (this.stopped) return false
    const old=this.generation
    const alive=await this.checkHealth()
    if(old!==this.generation || this.stopped) return false
    if (!alive) {
      this.handleGameExited()
      return false
    }
    return true
  }

  private async rpc(method:string,params?:any,timeoutMs=this.actionTimeoutMs){
    const payload: any = { jsonrpc: '2.0', method, id: this.rpcId++ }
    if (params !== undefined) payload.params = params
    const res = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect:'error',signal:AbortSignal.any([this.generation.signal,AbortSignal.timeout(timeoutMs)]),
    })
    const text = await res.text()
    let json: any
    try { json = JSON.parse(text) } catch { throw Error(`BalatroBot 返回非 JSON (HTTP ${res.status})`) }
    if(!json || json.id!==payload.id) throw Error('响应标识不匹配')
    if(json.error && typeof json.error.code==='number') throw new Rejection(String(json.error.message||'动作被拒绝'))
    if(!res.ok || !Object.hasOwn(json,'result')) throw Error('未收到有效结果')
    return json.result
  }

  private async executeAction(name: string, arg: any) {
    switch (name) {
      case 'start_run': return this.rpc('start', { deck: arg.deck || 'RED', stake: arg.stake || 'WHITE' })
      case 'select_blind': return this.rpc('select')
      case 'skip_blind': return this.rpc('skip')
      case 'play_cards': return this.rpc('play', { cards: arg.cards })
      case 'discard_cards': return this.rpc('discard', { cards: arg.cards })
      case 'cash_out': return this.rpc('cash_out')
      case 'buy_shop_card': return this.rpc('buy', { card: arg.card })
      case 'buy_voucher': return this.rpc('buy', { voucher: arg.voucher })
      case 'buy_pack': return this.rpc('buy', { pack: arg.pack })
      case 'reroll_shop': return this.rpc('reroll')
      case 'sell_joker': return this.rpc('sell', { joker: arg.joker })
      case 'use_consumable': return this.rpc('use', arg.cards?.length ? { consumable: arg.consumable, cards: arg.cards } : { consumable: arg.consumable })
      case 'next_round': return this.rpc('next_round')
      case 'pick_pack_card': return this.rpc('pack', arg.targets?.length ? { card: arg.card, targets: arg.targets } : { card: arg.card })
      case 'skip_pack': return this.rpc('pack', { skip: true })
      case 'return_to_menu': return this.rpc('menu')
      default: throw new Rejection('未知动作')
    }
  }

  start() {
    this.stop()
    this.generation=new AbortController()
    this.stopped=false
    this.retries=0
    this.consecutivePollFailures = 0
    this.currentRun = null
    this.onStatus?.('正在等待《小丑牌》内置桥接就绪…')
    this.waitHealthLoop()
  }

  stop() {
    this.stopped = true
    this.generation.abort()
    this.pollVersion++
    this.polling=this.busy=false
    clearTimeout(this.healthTimer)
    clearInterval(this.pollTimer)
    clearTimeout(this.reconnectTimer)
    const oldWs = this.ws
    this.ws = undefined
    try { oldWs?.close() } catch {}
    try { oldWs?.terminate() } catch {}
  }

  private handleGameExited() {
    if (this.stopped) return
    this.stop()
    this.onStatus?.('检测到《小丑牌》已关闭，已自动断开连接')
    this.onGameExited?.()
  }

  private waitHealthLoop() {
    if (this.stopped) return
    const gen=this.generation
    this.checkHealth().then(ok=>{
      if(this.stopped || this.generation!==gen) return
      if (ok) {
        this.onStatus?.('《小丑牌》接口已响应，正在自动连接中枢…')
        this.connectWs()
      } else {
        this.healthTimer = setTimeout(() => this.waitHealthLoop(), 900)
      }
    }).catch(() => {
      if(!this.stopped && this.generation===gen) this.healthTimer=setTimeout(()=>this.waitHealthLoop(),900)
    })
  }

  private send(obj: any) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj))
    }
  }

  private connectWs() {
    if (this.stopped) return
    const ws=new WebSocket(this.wsUrl,{handshakeTimeout:4000})
    this.ws = ws
    ws.on('open', async () => {
      if(this.stopped || this.ws!==ws){ws.close();return}
      this.consecutivePollFailures = 0
      this.registeredNames = []
      this.lastSig = ''
      this.currentRun = null
      this.send({ command: 'startup', game: GAME_NAME })
      this.onStatus?.('《小丑牌》已自动接入中枢')
      await this.poll(ws,true)
      if(this.ws!==ws || this.stopped) return
      clearInterval(this.pollTimer)
      this.pollTimer=setInterval(()=>void this.poll(ws),this.pollIntervalMs)
    })
    ws.on('message', async raw => {
      if(this.stopped || this.ws!==ws || this.busy) return
      let msg: any
      try { msg = JSON.parse(raw.toString()) } catch { return }
      if (msg?.command !== 'action' || !msg.data?.id || !msg.data?.name) return
      await this.handleAction(msg.data)
    })
    ws.on('close', () => {
      if(this.ws!==ws)return
      clearInterval(this.pollTimer)
      this.ws=undefined
      this.generation.abort()
      this.generation=new AbortController()
      this.pollVersion++
      this.busy=this.polling=false
      if(this.stopped)return
      if(++this.retries>3){
        this.stop()
        this.onStatus?.('中枢连接中断，重连已停止，请手动连接')
        return
      }
      this.onStatus?.('连接中断，正在重连，恢复后请核对局面')
      this.reconnectTimer=setTimeout(()=>this.connectWs(),500*this.retries)
    })
    ws.on('error', () => {
      // handled by close
    })
  }

  private recordPollFailure() {
    if (this.stopped) return
    this.consecutivePollFailures++
    if (this.consecutivePollFailures >= this.maxPollFailures) {
      this.handleGameExited()
    }
  }

  private emitRunLifecycleTransitions(gs: any) {
    const state = String(gs?.state || 'UNKNOWN')
    const seed = String(gs?.seed || '')
    const ante = Number(gs?.ante_num ?? 0)
    const round = Number(gs?.round_num ?? 0)
    const blind = getActiveBlind(gs?.blinds)
    const blindName = blind?.name || blind?.type || '当前盲注'
    const scoreText = `${gs?.round?.chips ?? 0}/${blind?.score ?? '?'} 分`
    const isActive = ACTIVE_RUN_STATES.has(state)

    if (this.currentRun) {
      const prev = this.currentRun
      const seedSwitched = Boolean(seed && prev.seed && seed !== prev.seed)
      const regressed = prev.ante > 1 && ante === 1 && round <= 1 && isActive
      const returnedToMenu = state === 'MENU'

      // Implicit end when player manually restarts (new seed) or returns to menu without passing through GAME_OVER poll
      if (!prev.finalized && prev.hadProgress && (returnedToMenu || seedSwitched || regressed)) {
        prev.finalized = true
        const tag=prev.won?'[GAME_OVER:WIN]':'[GAME_OVER:ABANDONED]'
        const label = prev.won ? '本局已通关并切出' : '本局中途放弃（已退出或重开）'
        this.send({
          command: 'context',
          game: GAME_NAME,
          data: {
            message: `${tag} ${label} | 牌组 ${prev.deck || '-'} | 止步底注 Ante ${prev.ante} 第 ${prev.round} 回合 | 盲注 ${prev.lastBlind}（${prev.lastScore}）`,
            silent: false,
          },
        })
      }

      if (returnedToMenu) {
        this.currentRun = null
        return
      }

      if (seedSwitched || regressed) {
        this.currentRun = null
      }
    }

    if (isActive && !this.currentRun) {
      const key = seed || `run-${Date.now().toString(36)}`
      this.currentRun = {
        key,
        seed,
        deck: String(gs?.deck || '-'),
        stake: String(gs?.stake || '-'),
        ante,
        round,
        lastBlind: blindName,
        lastScore: scoreText,
        hadProgress: round >= 1 || state === 'SELECTING_HAND' || state === 'SHOP' || state === 'ROUND_EVAL',
        finalized: false,
        won: Boolean(gs?.won),
      }
      this.send({
        command: 'context',
        game: GAME_NAME,
        data: {
          message: `[RUN_START:balatro:${key}] 新一局《小丑牌》已开启 | 牌组 ${this.currentRun.deck} | 底注 Ante ${ante || 1} | 第 ${round} 回合`,
          silent: true,
        },
      })
    }

    if (this.currentRun) {
      if (seed && !this.currentRun.seed) this.currentRun.seed = seed
      if (ante > 0) this.currentRun.ante = ante
      if (round >= 0) this.currentRun.round = round
      if (blindName) this.currentRun.lastBlind = blindName
      this.currentRun.lastScore = scoreText
      if (round >= 1 || state === 'SELECTING_HAND' || state === 'SHOP' || state === 'ROUND_EVAL' || ante > 1) {
        this.currentRun.hadProgress = true
      }
      if (gs?.won) {
        this.currentRun.won = true
      }
      if (state === 'GAME_OVER' || (state === 'ROUND_EVAL' && gs?.won===true)) {
        this.currentRun.finalized = true
      }
    }
  }

  private pushGameState(gs: any) {
    this.emitRunLifecycleTransitions(gs)
    const text = formatStateCn(gs)
    const { actions, query } = buildActionsForState(gs)
    if (this.registeredNames.length) {
      this.send({ command: 'actions/unregister', game: GAME_NAME, data: { action_names: this.registeredNames } })
    }
    this.registeredNames = actions.map((a: any) => a.name)
    if (actions.length) {
      this.send({ command: 'actions/register', game: GAME_NAME, data: { actions } })
    }
    this.send({ command: 'context', game: GAME_NAME, data: { message: text, silent: false } })
    if (actions.length) {
      this.send({ command: 'actions/force', game: GAME_NAME, data: { state: text, query, action_names: this.registeredNames } })
    }
  }

  private async poll(ws:WebSocket,force=false){
    if(this.stopped || ws!==this.ws || this.polling || this.busy) return
    this.polling=true
    const version=this.pollVersion
    try {
      await this.syncState(force,version)
    } catch {
      if(ws===this.ws && version===this.pollVersion) this.recordPollFailure()
    } finally {
      if(ws===this.ws) this.polling=false
    }
  }

  private async syncState(force:boolean,version:number){
    const gs=await this.rpc('gamestate',undefined,this.pollTimeoutMs)
    if(this.stopped || version!==this.pollVersion)return
    if(!gs?.state)throw Error('未收到局面')
    const sig=stateSignature(gs)
    if(force || sig!==this.lastSig){
      this.pushGameState(gs)
      this.lastSig=sig
    }
    this.consecutivePollFailures=0
  }

  private async handleAction({id,name,data}:any){
    const ws=this.ws
    const version=++this.pollVersion
    const current=()=>!this.stopped && ws===this.ws && version===this.pollVersion
    this.busy=true
    const result=(status:'ok'|'rejected'|'uncertain',message:string)=>{
      if(current())this.send({command:'action/result',game:GAME_NAME,
        data:{id,success:status==='ok',uncertain:status==='uncertain',status,message}})
    }
    try {
      let params
      try {params=typeof data==='string' && data ? JSON.parse(data) : data||{}}
      catch {result('rejected','动作参数无法解析');return}
      let next
      try { next=await this.executeAction(name,params) }
      catch(e) {
        if(!current())return
        if(e instanceof Rejection){result('rejected',e.message);return}
        result('uncertain','动作结果未明，请核对牌局')
      }
      if(!current())return
      if(next!==undefined) result('ok','已执行 '+name)
      // A failed follow-up read must never emit a second action/result.
      if(next?.state){
        this.pushGameState(next)
        this.lastSig=stateSignature(next)
      }else{
        this.lastSig=''
        await this.syncState(true,version)
      }
    } catch {
      if(current())this.recordPollFailure()
    } finally {
      if(current())this.busy=false
    }
  }
}
