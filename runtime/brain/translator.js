'use strict';

const CARD_CN = {
  strike: '打击',
  defend: '防御',
  bash: '重击',
  whirlwind: '旋风斩',
  pommel: '剑柄打击',
  cleave: '顺劈斩',
};

// Display-only STS2 English -> Chinese mapping (NEVER mutate raw names used for matching)
const STS2_CARD_CN = {
  strike: '打击',
  defend: '防御',
  bash: '痛击',
  anger: '愤怒',
  armaments: '武装',
  'battle trance': '战斗专注',
  bloodletting: '放血',
  bludgeon: '重锤',
  'body slam': '全身撞击',
  'burning pact': '燃烧契约',
  carnage: '残杀',
  cleave: '顺劈斩',
  clothesline: '金刚臂',
  corruption: '腐化',
  'demon form': '恶魔形态',
  disarm: '缴械',
  'feel no pain': '无惧疼痛',
  'fiend fire': '恶魔之焰',
  'flame barrier': '火焰屏障',
  headbutt: '头槌',
  'heavy blade': '重刃',
  impervious: '岿然不动',
  inflame: '燃烧',
  'iron wave': '铁斩波',
  metallicize: '金属化',
  offering: '祭品',
  'perfected strike': '完美打击',
  'pommel strike': '剑柄打击',
  'power through': '硬撑',
  'second wind': '重振精神',
  'seeing red': '盛怒',
  shockwave: '震荡波',
  'shrug it off': '耸肩无视',
  'sword boomerang': '飞剑回旋镖',
  thunderclap: '闪电霹雳',
  'true grit': '坚毅',
  'twin strike': '双发打击',
  uppercut: '上勾拳',
  whirlwind: '旋风斩',
  'wild strike': '狂野打击',
  neutralize: '中和',
  survivor: '幸存者',
  acrobatics: '杂技',
  adrenaline: '肾上腺素',
  backflip: '后空翻',
  backstab: '背刺',
  'blade dance': '刀刃之舞',
  blur: '残影',
  'calculated gamble': '精密计算',
  catalyst: '催化剂',
  'cloak and dagger': '斗篷与匕首',
  'corpse explosion': '尸爆术',
  'dagger spray': '匕首雨',
  'dagger throw': '投掷匕首',
  'deadly poison': '致命毒药',
  deflect: '偏折',
  'dodge and roll': '闪避翻滚',
  expertise: '专精',
  footwork: '灵动步伐',
  'leg sweep': '扫腿',
  malaise: '萎靡',
  'noxious fumes': '毒雾',
  'piercing wail': '尖啸',
  prepared: '早有准备',
  'quick slash': '快斩',
  skewer: '串刺',
  'well-laid plans': '计划妥当',
  'wraith form': '幽魂形态',
  zap: '电击',
  dualcast: '双重释放',
  'ball lightning': '球状闪电',
  barrage: '弹幕',
  'biased cognition': '偏差认知',
  capacitor: '扩容',
  'charge battery': '充能',
  chill: '寒流',
  'cold snap': '寒冰冲击',
  'compile driver': '编译驱动',
  coolheaded: '冷静头脑',
  'core surge': '核心电涌',
  defragment: '碎片整理',
  'echo form': '回响形态',
  electrodynamics: '电动力学',
  glacier: '冰川',
  hologram: '全息影像',
  leap: '飞跃',
  loop: '循环',
  seek: '搜寻',
  'self repair': '自我修复',
  skim: '略读',
  sunder: '分离',
  'sweeping beam': '横扫激光',
  turbo: '涡轮',
  "ascender's bane": '进阶之灾',
  dazed: '晕眩',
  wound: '伤口',
  burn: '灼伤',
  slimed: '黏液',
  void: '虚空',
};

const ACTION_CN = {
  play_card: '打出卡牌',
  end_turn: '结束回合',
  use_potion: '使用药水',
  select_card: '选择奖励卡牌',
  skip: '跳过选牌',
  embark: '启程开局',
  select_character: '选择角色',
  query_info: '查看局内信息',
  choose_map_node: '前往地图节点',
  select_map_node: '前往地图节点',
  select_node: '选择路线',
  proceed: '继续前进',
  continue: '继续',
  rest: '营火回血',
  smith: '营火升级卡牌',
  buy_card: '购买商店卡牌',
  leave_shop: '离开商店',
  start_run: '开启新牌局',
  select_blind: '挑战当前盲注',
  skip_blind: '跳过盲注领标签',
  play_cards: '打出牌型',
  discard_cards: '弃牌换牌',
  cash_out: '结算过关奖金',
  buy_shop_card: '购买商店商品',
  buy_voucher: '购买优惠券',
  buy_pack: '购买补充包',
  reroll_shop: '刷新商店',
  sell_joker: '出售小丑牌',
  use_consumable: '使用消耗牌',
  next_round: '离开商店进下轮',
  pick_pack_card: '补充包选牌',
  skip_pack: '跳过补充包',
  return_to_menu: '返回主菜单',
  // Inscryption (neuro-inscryption)
  draw_card: '抽取主牌堆卡牌',
  draw_squirrel: '抽取松鼠牌',
  ring_bell: '敲响战斗铃铛',
  end_player_turn: '结束当前回合',
  play_card_slot: '放置卡牌到战场槽位',
  sacrifice: '献祭场上生物',
  sacrifice_card: '献祭场上生物',
  choose_card: '选择卡牌',
  select_item: '使用桌上道具',
  use_item: '使用桌上道具',
  move_piece: '移动地图棋子',
  choose_node: '前往林间路线节点',
  // Stardew Valley (JunimoBridge / NagiBridge)
  face: '原地转向',
  walk_to: '步行前往坐标',
  move: '移动角色',
  use_tool: '使用手中工具',
  interact: '交互当前目标',
  talk: '与村民对话',
  gift: '赠送礼物',
  select_slot: '切换快捷栏道具',
  eat: '食用物品回体力',
  ship_item: '放入出货箱出售',
  buy_item: '购买商店物品',
  sell_item: '出售物品',
  sleep: '回床上睡觉结算当天',
  close_menu: '关闭当前菜单',
  confirm_dialog: '确认对话选项',
  harvest: '采收成熟作物',
  water: '给农田浇水',
  till: '用锄头翻地',
  plant: '播撒种子',
};

/**
 * 解析 STS2 手牌条目，保留真实槽号、原始卡牌名（绝不翻译污染）与完整描述行。
 */
function parseSts2HandEntries(stateText) {
  const entries = [];
  const str = String(stateText || '');
  const section = str.includes('Cards in hand') ? str.split(/##\s*Cards in hand/i)[1]?.split(/\n##\s/)[0] || '' : str;
  for (const m of section.matchAll(/^\s*-\s*`(\d+)`\s*:\s*([^\n(（]+)([^\n]*)/gm)) {
    const slot = Number(m[1]);
    const rawName = m[2].trim();
    const line = `${m[2]}${m[3] || ''}`.trim();
    entries.push({ slot, rawName, line });
  }
  return entries;
}

/**
 * 返回 槽号 -> 原始卡牌名 的映射（仅供匹配与定位使用，保持原始文本不变）。
 */
function parseSts2HandMap(stateText) {
  const map = new Map();
  for (const item of parseSts2HandEntries(stateText)) {
    map.set(item.slot, item.rawName);
  }
  return map;
}

/**
 * 仅用于 UI/理由展示的卡牌中文映射；绝不用于动作匹配或 expectedCardName。
 */
function translateCardNameForDisplay(rawName) {
  const str = String(rawName || '').trim();
  if (!str) return '';
  if (/[\u4e00-\u9fff]/.test(str)) return str;
  const upgradeMatch = str.match(/^(.*?)(\+\d*)$/);
  const base = (upgradeMatch ? upgradeMatch[1] : str).trim();
  const suffix = upgradeMatch ? upgradeMatch[2] : '';
  const key = base.toLowerCase().replace(/\s+/g, ' ');
  if (STS2_CARD_CN[key]) return `${STS2_CARD_CN[key]}${suffix}`;
  return str;
}

function translateCardId(cardId) {
  const str = String(cardId || '');
  const prefix = str.split('_')[0].toLowerCase();
  if (CARD_CN[prefix]) {
    if (str.includes('bonus')) return `${CARD_CN[prefix]}（新抽）`;
    return CARD_CN[prefix];
  }
  return translateCardNameForDisplay(str);
}

function formatIndexList(arr) {
  return arr
    .filter((i) => typeof i === 'number' && Number.isFinite(i))
    .map((i) => `第 ${i + 1}`)
    .join('、');
}

function summarizeUnknownParams(data) {
  if (data === undefined || data === null) return '';
  if (typeof data !== 'object') return String(data).slice(0, 48);
  const keys = Object.keys(data);
  if (!keys.length) return '';
  const pairs = keys.slice(0, 4).map((k) => {
    const v = data[k];
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return `${k}=${s.slice(0, 24)}`;
  });
  return pairs.join(', ') + (keys.length > 4 ? '…' : '');
}

function parseActionDataSafe(raw) {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return raw;
  }
}

function translateAction(actionName, rawData, stateText = '') {
  const name = String(actionName || '');
  if (!name) return '待定招式';
  const data = parseActionDataSafe(rawData);
  if (name === 'play_card') {
    if (data && typeof data.card_id === 'string') {
      return `打出「${translateCardId(data.card_id)}」`;
    }
    if (data && typeof data.card_index === 'number') {
      const handMap = parseSts2HandMap(stateText);
      const rawCardName = handMap.get(data.card_index);
      const displayCard = rawCardName ? translateCardNameForDisplay(rawCardName) : '';
      const target = typeof data.enemy_index === 'number' ? ` → 目标 ${data.enemy_index + 1}` : '';
      return displayCard ? `打出「${displayCard}」${target}` : `打出第 ${data.card_index + 1} 张手牌${target}`;
    }
    return '打出手牌';
  }
  if (name === 'use_potion' && data && typeof data.potion_index === 'number') {
    const target = typeof data.enemy_index === 'number' ? ` → 目标 ${data.enemy_index + 1}` : '';
    return `使用第 ${data.potion_index + 1} 格药水${target}`;
  }
  if (name === 'play_cards' && Array.isArray(data?.cards) && data.cards.length > 0) {
    return `打出 ${formatIndexList(data.cards)} 张牌（共 ${data.cards.length} 张）`;
  }
  if (name === 'discard_cards' && Array.isArray(data?.cards) && data.cards.length > 0) {
    return `弃掉 ${formatIndexList(data.cards)} 张牌（共 ${data.cards.length} 张）`;
  }
  if (name === 'buy_shop_card') {
    const idx = typeof data?.card === 'number' ? data.card : typeof data?.index === 'number' ? data.index : null;
    if (idx !== null) return `购买商店第 ${idx + 1} 号位商品`;
  }
  if (name === 'buy_voucher') {
    const idx = typeof data?.voucher === 'number' ? data.voucher : typeof data?.index === 'number' ? data.index : null;
    if (idx !== null) return `购买第 ${idx + 1} 号优惠券`;
    return '购买商店优惠券';
  }
  if (name === 'buy_pack') {
    const idx = typeof data?.pack === 'number' ? data.pack : typeof data?.index === 'number' ? data.index : null;
    if (idx !== null) return `购买商店第 ${idx + 1} 号补充包`;
  }
  if (name === 'sell_joker') {
    const idx = typeof data?.joker === 'number' ? data.joker : typeof data?.index === 'number' ? data.index : null;
    if (idx !== null) return `出售第 ${idx + 1} 号小丑牌`;
  }
  if (name === 'use_consumable') {
    const idx =
      typeof data?.consumable === 'number'
        ? data.consumable
        : typeof data?.card === 'number'
          ? data.card
          : typeof data?.index === 'number'
            ? data.index
            : null;
    const targetArr =
      Array.isArray(data?.cards) && data.cards.length > 0
        ? data.cards
        : Array.isArray(data?.targets) && data.targets.length > 0
          ? data.targets
          : [];
    const targets = targetArr.length > 0 ? ` → 手牌${formatIndexList(targetArr)}张` : '';
    if (idx !== null) return `使用第 ${idx + 1} 号消耗牌${targets}`;
    if (targets) return `使用消耗牌${targets}`;
  }
  if (name === 'pick_pack_card') {
    const idx = typeof data?.card === 'number' ? data.card : typeof data?.index === 'number' ? data.index : null;
    const targetArr =
      Array.isArray(data?.targets) && data.targets.length > 0
        ? data.targets
        : Array.isArray(data?.cards) && data.cards.length > 0
          ? data.cards
          : [];
    const targets = targetArr.length > 0 ? ` → 手牌${formatIndexList(targetArr)}张` : '';
    if (idx !== null) return `拿取补充包第 ${idx + 1} 张牌${targets}`;
  }
  if (name === 'select_card' && data) {
    const idx = data.card_index ?? data.index;
    if (typeof idx === 'number') return `选择第 ${idx + 1} 张奖励牌`;
    if (typeof data.card === 'string') return `选择奖励牌「${translateCardNameForDisplay(data.card)}」`;
  }
  if ((name === 'choose_map_node' || name === 'select_map_node' || name === 'select_node') && data) {
    const idx = data.node_index ?? data.index;
    if (typeof idx === 'number') return `前往第 ${idx + 1} 号地图节点`;
    if (typeof data.x === 'number' && typeof data.y === 'number') return `前往地图节点 (${data.x}, ${data.y})`;
  }
  if (name === 'select_character' && typeof data?.character === 'string' && data.character.trim()) {
    return `选择角色「${data.character.trim()}」`;
  }
  if (name === 'face' && typeof data?.direction === 'string') {
    const dirMap = { up: '朝上', right: '朝右', down: '朝下', left: '朝左' };
    return `原地转向（${dirMap[data.direction] || data.direction}）`;
  }
  if (name === 'walk_to' && typeof data?.x === 'number' && typeof data?.y === 'number') {
    return `步行前往 (${data.x}, ${data.y})`;
  }
  if (name === 'select_slot' && typeof data?.slot === 'number') {
    return `切换至快捷栏第 ${data.slot + 1} 格`;
  }
  if ((name === 'talk' || name === 'gift') && typeof data?.npc === 'string' && data.npc.trim()) {
    return name === 'talk' ? `与「${data.npc.trim()}」对话` : `向「${data.npc.trim()}」赠送礼物`;
  }
  if ((name === 'play_card_slot' || name === 'sacrifice' || name === 'sacrifice_card') && typeof data?.slot === 'number') {
    const base = name === 'play_card_slot' ? `放牌至第 ${data.slot + 1} 号槽位` : `献祭第 ${data.slot + 1} 号槽位生物`;
    return typeof data?.card === 'string' && data.card.trim() ? `${base}（${data.card.trim()}）` : base;
  }
  if (ACTION_CN[name]) {
    const extra = summarizeUnknownParams(data);
    return extra ? `${ACTION_CN[name]}（${extra}）` : ACTION_CN[name];
  }
  const extra = summarizeUnknownParams(data);
  return extra ? `执行 ${name}（${extra}）` : `执行 ${name}`;
}

// Match Balatro big numbers (integers, thousands separators, decimals, scientific notation) as exact text without Number() precision loss
const BALATRO_NUM_TEXT = '[+-]?\\d[\\d,]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?';
const BALATRO_TARGET_TEXT = `(?:\\?+|${BALATRO_NUM_TEXT})`;
const BALATRO_MONEY_RE = new RegExp(`金币\\s*\\$(${BALATRO_NUM_TEXT})`);
const BALATRO_SCORE_RE = new RegExp(`目标\\s*(${BALATRO_TARGET_TEXT})\\s*分[，,]\\s*当前\\s*(${BALATRO_NUM_TEXT})\\s*分`);

function extractChineseVitals(rawText) {
  const str = String(rawText || '');
  const chips = [];

  // 1. Balatro Chinese format (check BEFORE generic 第 X 回合 so Balatro chips aren't cut short!)
  if (/【小丑牌|底注\s*Ante/i.test(str)) {
    const ante = str.match(/底注\s*Ante\s*(\d+)/i);
    if (ante) chips.push({ cls: '', text: `底注 ${ante[1]}` });
    const round = str.match(/第\s*(\d+)\s*回合/);
    if (round) chips.push({ cls: '', text: `第 ${round[1]} 回合` });
    const money = str.match(BALATRO_MONEY_RE);
    if (money) chips.push({ cls: 'energy', text: `💰 $${money[1]}` });
    const score = str.match(BALATRO_SCORE_RE);
    if (score) chips.push({ cls: 'block', text: `得分 ${score[2]}/${score[1]}` });
    const handsLeft = str.match(/剩余出牌[:：]\s*(\d+)/);
    if (handsLeft) chips.push({ cls: 'hp', text: `出牌 ${handsLeft[1]}` });
    const discardsLeft = str.match(/剩余弃牌[:：]\s*(\d+)/);
    if (discardsLeft) chips.push({ cls: 'intent', text: `弃牌 ${discardsLeft[1]}` });
    if (chips.length) return chips;
  }

  // 1.5 Stardew Valley JSON or Chinese/English format (JunimoBridge / NagiBridge)
  if (str.trim().startsWith('{') && /"stamina"|"facing"|"location"/i.test(str)) {
    try {
      const sv = JSON.parse(str.trim());
      if (sv && typeof sv === 'object') {
        if (sv.location) chips.push({ cls: '', text: `📍 ${String(sv.location).slice(0, 16)}` });
        if (typeof sv.time === 'number') {
          const hh = String(Math.floor(sv.time / 100)).padStart(2, '0');
          const mm = String(sv.time % 100).padStart(2, '0');
          chips.push({ cls: '', text: `🕒 ${hh}:${mm}` });
        }
        if (typeof sv.stamina === 'number') chips.push({ cls: 'energy', text: `⚡ 体力 ${Math.round(sv.stamina)}` });
        if (typeof sv.health === 'number') chips.push({ cls: 'hp', text: `♥ 生命 ${Math.round(sv.health)}` });
        if (typeof sv.x === 'number' && typeof sv.y === 'number') chips.push({ cls: 'block', text: `坐标 (${sv.x},${sv.y})` });
        if (chips.length) return chips;
      }
    } catch {}
  }
  if (/【星露谷|Stardew\s+Valley|体力[:：]|农夫|祝尼魔/i.test(str)) {
    const loc = str.match(/(?:地点|位置|Location)[:：]\s*([^|\n,，]+)/i);
    if (loc) chips.push({ cls: '', text: `📍 ${loc[1].trim().slice(0, 14)}` });
    const time = str.match(/(?:时间|Time)[:：]\s*([0-9:apmAPM\s\u4e00-\u9fff]{3,14})/i);
    if (time) chips.push({ cls: '', text: `🕒 ${time[1].trim()}` });
    const stamina = str.match(/(?:体力|Energy|Stamina)[:：]\s*([0-9/]+)/i);
    if (stamina) chips.push({ cls: 'energy', text: `⚡ 体力 ${stamina[1]}` });
    const svHp = str.match(/(?:生命|血量|Health|HP)[:：]\s*([0-9/]+)/i);
    if (svHp) chips.push({ cls: 'hp', text: `♥ 生命 ${svHp[1]}` });
    const gold = str.match(/(?:金币|金钱|Money|Gold)[:：]\s*([0-9,]+)g?/i);
    if (gold) chips.push({ cls: 'block', text: `💰 ${gold[1]}g` });
    if (chips.length) return chips;
  }

  // 1.6 Inscryption scale / bones / teeth format
  if (/Inscryption|邪恶铭刻|邪恶冥刻|天平|骨头|Bones|Scale/i.test(str)) {
    const scale = str.match(/(?:天平|Scale)[:：]?\s*([+-]?\d+)/i);
    if (scale) chips.push({ cls: 'intent', text: `⚖ 天平 ${scale[1]}` });
    const bones = str.match(/(?:骨头|Bones?)[:：]?\s*(\d+)/i);
    if (bones) chips.push({ cls: 'energy', text: `🦴 骨头 ${bones[1]}` });
    const teeth = str.match(/(?:牙齿|Teeth)[:：]?\s*(\d+)/i);
    if (teeth) chips.push({ cls: 'block', text: `🦷 牙齿 ${teeth[1]}` });
    const lives = str.match(/(?:烛火|生命|Candles?)[:：]?\s*(\d+)/i);
    if (lives) chips.push({ cls: 'hp', text: `🕯 烛火 ${lives[1]}` });
    if (chips.length) return chips;
  }

  // 2. MockSpire Chinese format
  const cnRound = str.match(/第\s*(\d+)\s*回合/);
  if (cnRound) chips.push({ cls: '', text: `第 ${cnRound[1]} 回合` });
  const cnHp = str.match(/玩家血量[:：]\s*([0-9/]+)/);
  if (cnHp) chips.push({ cls: 'hp', text: `♥ 血量 ${cnHp[1]}` });
  const cnBlock = str.match(/护甲[:：]\s*(\d+)/);
  if (cnBlock) chips.push({ cls: 'block', text: `⛨ 护甲 ${cnBlock[1]}` });
  const cnEnergy = str.match(/能量[:：]\s*([0-9/]+)/);
  if (cnEnergy) chips.push({ cls: 'energy', text: `✦ 能量 ${cnEnergy[1]}` });
  const cnEnemy = str.match(/敌人血量[:：]\s*([0-9/]+)/);
  if (cnEnemy) chips.push({ cls: 'intent', text: `⚔ 敌血 ${cnEnemy[1]}` });
  const cnIntent = str.match(/敌人意图[:：]\s*([^|\n]+)/);
  if (cnIntent) chips.push({ cls: 'intent', text: `意图：${cnIntent[1].trim()}` });
  if (chips.length) return chips;

  // 3. STS2 English markdown -> pure Chinese chips (Act/Row + Combat vitals)
  const act = str.match(/\bAct\s*(\d+)/i);
  const row = str.match(/\bRow:\s*(\d+)/i);
  if (act) chips.push({ cls: '', text: `第 ${act[1]} 幕` });
  if (row) {
    const floor = act && Number(act[1]) > 1 ? (Number(act[1]) - 1) * 16 + Number(row[1]) + 1 : Number(row[1]) + 1;
    chips.push({ cls: 'energy', text: `第 ${floor} 层` });
  }
  const enRound = str.match(/currently\s+round\s+(\d+)/i);
  if (enRound) chips.push({ cls: '', text: `第 ${enRound[1]} 回合` });
  const enHp = str.match(/have\s+(\d+)\s+HP\s+out\s+of\s+(\d+)\s+max\s+HP(?:\s+and\s+(\d+)\s+Block)?/i);
  if (enHp) {
    chips.push({ cls: 'hp', text: `♥ 血量 ${enHp[1]}/${enHp[2]}` });
    if (enHp[3] !== undefined) chips.push({ cls: 'block', text: `⛨ 护甲 ${enHp[3]}` });
  }
  const enEnergy = str.match(/have\s+(\d+)\s+Energy/i);
  if (enEnergy) chips.push({ cls: 'energy', text: `✦ 能量 ${enEnergy[1]}` });
  const enEnemies = str.match(/There are\s+(\d+)\s+enemies/i);
  if (enEnemies) chips.push({ cls: 'intent', text: `⚔ 敌人 ${enEnemies[1]} 名` });
  const enHand = str.match(/have\s+(\d+)\s+cards?\s+in\s+hand/i);
  if (enHand) chips.push({ cls: '', text: `手牌 ${enHand[1]} 张` });
  return chips;
}

function summarizeSceneChinese(rawText, actions = []) {
  const str = String(rawText || '');
  const names = new Set((actions || []).map((a) => a.name));
  if (/【小丑牌 · GAME_OVER】|\[GAME_OVER:/i.test(str) || /^##\s*(Victory|Defeat|Run Over)\b/im.test(str)) {
    return '本局已结算，可查看或补充战后复盘攻略';
  }
  if (names.has('play_card') || /You are in combat/i.test(str)) return '战斗进行中 · 轮到你出牌';
  if (names.has('draw_squirrel') || names.has('ring_bell')) return '邪恶铭刻牌局进行中 · 抽牌或出牌';
  if (names.has('face') || names.has('walk_to') || names.has('use_tool') || names.has('interact')) return '星露谷农场行动中 · 等待指令';
  if (/JunimoBridge\s*已连接/.test(str)) return '星露谷已连接 · 等待进入农场存档';
  if (names.has('play_cards')) return '小丑牌出牌阶段 · 可打牌或弃牌';
  if (names.has('select_card') && names.has('skip')) return '战后选牌阶段 · 可选牌或跳过';
  if (names.has('buy_shop_card') || names.has('reroll_shop')) return '商店选购中 · 权衡购买与利息';
  if (names.has('select_blind')) return '盲注选择阶段 · 决定迎战或跳过领标签';
  if (names.has('cash_out')) return '本回合已过关 · 等待领取赏金';
  if (names.has('pick_pack_card')) return '补充包已打开 · 选择心仪卡牌';
  if (names.has('embark') || names.has('start_run')) return '开局准备中 · 等待启程';
  if (names.has('choose_map_node') || names.has('select_map_node') || names.has('select_node')) return '地图路线选择中';
  if (names.has('end_turn')) return '本回合已无更多出牌，可结束回合';
  return '已连接游戏 · 实时同步局势中';
}

function formatReceiptChinese(result, actionName = '') {
  const raw = String(result?.message || '').trim();
  const label = actionName ? translateAction(actionName, undefined, '') : '';
  if (result?.uncertain || result?.status === 'uncertain') {
    if (raw && /[\u4e00-\u9fff]/.test(raw)) return `结果未明：${raw.slice(0, 82)}`;
    return `${label || '操作'}结果未明（已暂停等待核对局面，不会重复发送）`;
  }
  if (!raw) return result?.success ? `${label || '动作'}已生效` : `${label || '动作'}未通过`;
  if (/[\u4e00-\u9fff]/.test(raw)) return raw.slice(0, 90);
  if (/Card played/i.test(raw)) return '已成功打出卡牌';
  if (/Turn ended/i.test(raw)) return '已结束当前回合';
  if (/Potion used/i.test(raw)) return '已使用药水';
  if (/Returning to main menu/i.test(raw)) return '正在返回主菜单';
  if (/Continued to the run summary/i.test(raw)) return '已进入本局战报';
  if (/out of range|cannot be played/i.test(raw)) return '该手牌当前无法打出，已重新核对';
  if (/Are you sure you want to end your turn/i.test(raw)) return '仍有可用牌或能量，游戏请求再次确认结束回合';
  return result?.success ? `${label || '操作'}已由游戏接受` : `${label || '操作'}被游戏拒绝（展开详情查看原文）`;
}

/**
 * 判断模型声明的卡牌名是否与手牌原始名匹配（允许大小写差异与已知中文别名，拒绝指向其他卡牌的冲突）。
 */
function doesCardNameMatchHand(claimedName, rawHandName) {
  const claim = String(claimedName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const raw = String(rawHandName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!claim || !raw) return false;
  if (claim === raw) return true;
  const cnDisplay = translateCardNameForDisplay(rawHandName).trim().toLowerCase().replace(/\s+/g, ' ');
  if (cnDisplay && claim === cnDisplay) return true;
  // Also allow matching base name + upgrade suffix normalized spacing (e.g. "Strike +" vs "Strike+")
  if (claim.replace(/\s*\+\s*/g, '+') === raw.replace(/\s*\+\s*/g, '+')) return true;
  if (cnDisplay && claim.replace(/\s*\+\s*/g, '+') === cnDisplay.replace(/\s*\+\s*/g, '+')) return true;
  return false;
}

module.exports = {
  STS2_CARD_CN,
  translateAction,
  translateCardId,
  translateCardNameForDisplay,
  doesCardNameMatchHand,
  extractChineseVitals,
  summarizeSceneChinese,
  formatReceiptChinese,
  parseSts2HandMap,
  parseSts2HandEntries,
};
