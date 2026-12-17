'use strict';

(function () {
  const $ = (s) => document.querySelector(s);
  const api = window.hubApi || null;

  const CARD_CN = { strike: '打击', defend: '防御', bash: '重击', whirlwind: '旋风斩', pommel: '剑柄打击', cleave: '顺劈斩' };
  const STS2_CARD_CN = {
    strike: '打击', defend: '防御', bash: '痛击', anger: '愤怒', armaments: '武装',
    'battle trance': '战斗专注', bloodletting: '放血', bludgeon: '重锤', 'body slam': '全身撞击',
    'burning pact': '燃烧契约', carnage: '残杀', cleave: '顺劈斩', clothesline: '金刚臂',
    corruption: '腐化', 'demon form': '恶魔形态', disarm: '缴械', 'feel no pain': '无惧疼痛',
    'fiend fire': '恶魔之焰', 'flame barrier': '火焰屏障', headbutt: '头槌', 'heavy blade': '重刃',
    impervious: '岿然不动', inflame: '燃烧', 'iron wave': '铁斩波', metallicize: '金属化',
    offering: '祭品', 'perfected strike': '完美打击', 'pommel strike': '剑柄打击',
    'power through': '硬撑', 'second wind': '重振精神', 'seeing red': '盛怒', shockwave: '震荡波',
    'shrug it off': '耸肩无视', 'sword boomerang': '飞剑回旋镖', thunderclap: '闪电霹雳',
    'true grit': '坚毅', 'twin strike': '双发打击', uppercut: '上勾拳', whirlwind: '旋风斩',
    'wild strike': '狂野打击', neutralize: '中和', survivor: '幸存者', acrobatics: '杂技',
    adrenaline: '肾上腺素', backflip: '后空翻', backstab: '背刺', 'blade dance': '刀刃之舞',
    blur: '残影', 'calculated gamble': '精密计算', catalyst: '催化剂', 'cloak and dagger': '斗篷与匕首',
    'corpse explosion': '尸爆术', 'dagger spray': '匕首雨', 'dagger throw': '投掷匕首',
    'deadly poison': '致命毒药', deflect: '偏折', 'dodge and roll': '闪避翻滚', expertise: '专精',
    footwork: '灵动步伐', 'leg sweep': '扫腿', malaise: '萎靡', 'noxious fumes': '毒雾',
    'piercing wail': '尖啸', prepared: '早有准备', 'quick slash': '快斩', skewer: '串刺',
    'well-laid plans': '计划妥当', 'wraith form': '幽魂形态', zap: '电击', dualcast: '双重释放',
    'ball lightning': '球状闪电', barrage: '弹幕', 'biased cognition': '偏差认知', capacitor: '扩容',
    'charge battery': '充能', chill: '寒流', 'cold snap': '寒冰冲击', 'compile driver': '编译驱动',
    coolheaded: '冷静头脑', 'core surge': '核心电涌', defragment: '碎片整理', 'echo form': '回响形态',
    electrodynamics: '电动力学', glacier: '冰川', hologram: '全息影像', leap: '飞跃', loop: '循环',
    seek: '搜寻', 'self repair': '自我修复', skim: '略读', sunder: '分离', 'sweeping beam': '横扫激光',
    turbo: '涡轮', "ascender's bane": '进阶之灾', dazed: '晕眩', wound: '伤口', burn: '灼伤',
    slimed: '黏液', void: '虚空',
  };
  const ACTION_CN = {
    play_card: '打出卡牌', end_turn: '结束回合', use_potion: '使用药水', select_card: '选择奖励卡牌',
    skip: '跳过选牌', embark: '启程开局', select_character: '选择角色', query_info: '查看局内信息',
    choose_map_node: '前往地图节点', select_map_node: '前往地图节点', select_node: '选择路线',
    proceed: '继续前进', continue: '继续', rest: '营火回血', smith: '营火升级卡牌',
    buy_card: '购买商店卡牌', leave_shop: '离开商店', start_run: '开启新牌局',
    select_blind: '挑战当前盲注', skip_blind: '跳过盲注领标签', play_cards: '打出牌型',
    discard_cards: '弃牌换牌', cash_out: '结算过关奖金', buy_shop_card: '购买商店商品',
    buy_voucher: '购买优惠券', buy_pack: '购买补充包', reroll_shop: '刷新商店', sell_joker: '出售小丑牌',
    use_consumable: '使用消耗牌', next_round: '离开商店进下轮', pick_pack_card: '补充包选牌',
    skip_pack: '跳过补充包', return_to_menu: '返回主菜单', draw_card: '抽取主牌堆卡牌',
    draw_squirrel: '抽取松鼠牌', ring_bell: '敲响战斗铃铛', end_player_turn: '结束当前回合',
    play_card_slot: '放置卡牌到战场槽位', sacrifice: '献祭场上生物', sacrifice_card: '献祭场上生物',
    choose_card: '选择卡牌', select_item: '使用桌上道具', use_item: '使用桌上道具',
    move_piece: '移动地图棋子', choose_node: '前往林间路线节点', face: '原地转向',
    walk_to: '步行前往坐标', move: '移动角色', use_tool: '使用手中工具', interact: '交互当前目标',
    talk: '与村民对话', gift: '赠送礼物', select_slot: '切换快捷栏道具', eat: '食用物品回体力',
    ship_item: '放入出货箱出售', buy_item: '购买商店物品', sell_item: '出售物品',
    sleep: '回床上睡觉结算当天', close_menu: '关闭当前菜单', confirm_dialog: '确认对话选项',
    harvest: '采收成熟作物', water: '给农田浇水', till: '用锄头翻地', plant: '播撒种子',
  };

  // ==================== 复古顶插 ROM 卡带配色与内置小版画（仅用于模拟牌桌或缺失本地图标时的优雅回退） ====================
  const CART_THEMES = {
    sts2: {
      color: '#C68169',
      dot: '#B93A2B',
      svg: `<svg class="sticker-fallback-svg" viewBox="0 0 116 86" aria-hidden="true"><rect width="116" height="86" fill="#F8EFE0"/><path d="M58 10 L86 76 L30 76 Z" fill="#C68169" opacity="0.32"/><path d="M58 18 L77 74 L39 74 Z" fill="none" stroke="#8C4936" stroke-width="2"/><path d="M58 29 L66 47 L58 55 L50 47 Z" fill="#B93A2B" opacity="0.82"/><line x1="18" y1="74" x2="98" y2="74" stroke="#6A5A4D" stroke-width="1.4"/><circle cx="28" cy="24" r="3" fill="#DBB46F"/></svg>`,
    },
    balatro: {
      color: '#94AAB9',
      dot: '#3B6E52',
      svg: `<svg class="sticker-fallback-svg" viewBox="0 0 116 86" aria-hidden="true"><rect width="116" height="86" fill="#F3F5F4"/><rect x="33" y="12" width="50" height="62" rx="6" fill="#FFF9ED" stroke="#536E80" stroke-width="2"/><path d="M58 24 L71 43 L58 62 L45 43 Z" fill="#B93A2B" opacity="0.84"/><circle cx="42" cy="22" r="2.6" fill="#536E80"/><circle cx="74" cy="64" r="2.6" fill="#536E80"/></svg>`,
    },
    inscryption: {
      color: '#A89A7E',
      dot: '#7E6B47',
      svg: `<svg class="sticker-fallback-svg" viewBox="0 0 116 86" aria-hidden="true"><rect width="116" height="86" fill="#F4F0E5"/><path d="M18 74 L58 14 L98 74 Z" fill="#6F634C" opacity="0.18"/><path d="M26 74 L58 22 L90 74" fill="none" stroke="#5E523D" stroke-width="2"/><circle cx="47" cy="48" r="4.5" fill="#C97E28"/><circle cx="69" cy="48" r="4.5" fill="#C97E28"/><circle cx="47" cy="48" r="1.6" fill="#2B211A"/><circle cx="69" cy="48" r="1.6" fill="#2B211A"/></svg>`,
    },
    stardew: {
      color: '#A4B79A',
      dot: '#3B6E52',
      svg: `<svg class="sticker-fallback-svg" viewBox="0 0 116 86" aria-hidden="true"><rect width="116" height="86" fill="#EFF4EA"/><path d="M0 64 Q36 52 72 62 T116 58 L116 86 L0 86 Z" fill="#A4B79A" opacity="0.65"/><circle cx="58" cy="36" r="16" fill="#DBB46F" opacity="0.28"/><path d="M58 17 L62.5 31.5 L77 36 L62.5 40.5 L58 55 L53.5 40.5 L39 36 L53.5 31.5 Z" fill="#3B6E52"/></svg>`,
    },
    scorchpot: {
      color: '#DBB46F',
      dot: '#8C6A2E',
      svg: `<svg class="sticker-fallback-svg" viewBox="0 0 116 86" aria-hidden="true"><rect width="116" height="86" fill="#FAF3E2"/><polygon points="58,14 82,28 82,58 58,72 34,58 34,28" fill="#DBB46F" opacity="0.34" stroke="#8C6A2E" stroke-width="2"/><circle cx="58" cy="43" r="10" fill="#C68169" opacity="0.78"/><circle cx="58" cy="43" r="4.5" fill="#FFF9ED"/></svg>`,
    },
    'mock-spire': {
      color: '#D5C8B0',
      dot: '#3B6E52',
      svg: `<svg class="sticker-fallback-svg" viewBox="0 0 116 86" aria-hidden="true"><rect width="116" height="86" fill="#F6EEDC"/><rect x="24" y="16" width="32" height="46" rx="5" fill="#FFF9ED" stroke="#6A5A4D" stroke-width="1.8" transform="rotate(-8 40 39)"/><rect x="58" y="20" width="32" height="46" rx="5" fill="#FFF9ED" stroke="#3B6E52" stroke-width="1.8" transform="rotate(7 74 43)"/><circle cx="74" cy="43" r="6" fill="#B93A2B" opacity="0.82"/></svg>`,
    },
  };
  const FALLBACK_SHELL_COLORS = ['#B4A096', '#95A79C', '#AE9F86', '#9BA8B4', '#C4A586'];
  const GENERIC_WOODBLOCK_SVG = `<svg class="sticker-fallback-svg" viewBox="0 0 116 86" aria-hidden="true"><rect width="116" height="86" fill="#F5EFE1"/><circle cx="58" cy="43" r="22" fill="none" stroke="#6A5A4D" stroke-width="1.8" stroke-dasharray="4 4"/><path d="M58 26 L62 39 L75 43 L62 47 L58 60 L54 47 L41 43 L54 39 Z" fill="#6A5A4D" opacity="0.72"/></svg>`;

  function cartThemeFor(gameId) {
    if (CART_THEMES[gameId]) return CART_THEMES[gameId];
    let h = 0;
    const s = String(gameId || 'custom');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return { color: FALLBACK_SHELL_COLORS[h % FALLBACK_SHELL_COLORS.length], dot: '#6A5A4D', svg: GENERIC_WOODBLOCK_SVG };
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isSafeArtUrl(u) {
    return typeof u === 'string' && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(u);
  }

  function translateCardDisplayCn(rawName) {
    const str = String(rawName || '').trim();
    if (!str) return '';
    if (/[\u4e00-\u9fff]/.test(str)) return str;
    const up = str.match(/^(.*?)(\+\d*)$/);
    const base = (up ? up[1] : str).trim();
    const suffix = up ? up[2] : '';
    const key = base.toLowerCase().replace(/\s+/g, ' ');
    return STS2_CARD_CN[key] ? `${STS2_CARD_CN[key]}${suffix}` : str;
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

  const VALID_TIER_RE = /^(?:[SABCD][+-]?|F)$/i;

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

  function translateActionCn(name, rawData, stateText) {
    const n = String(name || '');
    if (!n) return '待定招式';
    const data = parseActionDataSafe(rawData);
    if (n === 'play_card') {
      if (data?.card_id) {
        const raw = String(data.card_id);
        const base = raw.split('_')[0].toLowerCase();
        const label = CARD_CN[base]
          ? raw.includes('bonus')
            ? `${CARD_CN[base]}（新抽）`
            : CARD_CN[base]
          : translateCardDisplayCn(raw);
        return `打出「${label}」`;
      }
      if (typeof data?.card_index === 'number') {
        const str = String(stateText || '');
        const sec = str.includes('Cards in hand') ? str.split(/##\s*Cards in hand/i)[1]?.split(/\n##\s/)[0] || '' : str;
        const m = [...sec.matchAll(/^\s*-\s*`(\d+)`\s*:\s*([^\n(（]+)/gm)].find((x) => Number(x[1]) === data.card_index);
        const target = typeof data.enemy_index === 'number' ? ` → 目标 ${data.enemy_index + 1}` : '';
        return m ? `打出「${translateCardDisplayCn(m[2].trim())}」${target}` : `打出第 ${data.card_index + 1} 张手牌${target}`;
      }
      return '打出手牌';
    }
    if (n === 'use_potion' && typeof data?.potion_index === 'number') {
      const target = typeof data.enemy_index === 'number' ? ` → 目标 ${data.enemy_index + 1}` : '';
      return `使用第 ${data.potion_index + 1} 格药水${target}`;
    }
    if (n === 'play_cards' && Array.isArray(data?.cards) && data.cards.length > 0) {
      return `打出 ${formatIndexList(data.cards)} 张牌（共 ${data.cards.length} 张）`;
    }
    if (n === 'discard_cards' && Array.isArray(data?.cards) && data.cards.length > 0) {
      return `弃掉 ${formatIndexList(data.cards)} 张牌（共 ${data.cards.length} 张）`;
    }
    if (n === 'buy_shop_card') {
      const idx = typeof data?.card === 'number' ? data.card : typeof data?.index === 'number' ? data.index : null;
      if (idx !== null) return `购买商店第 ${idx + 1} 号位商品`;
    }
    if (n === 'buy_voucher') {
      const idx = typeof data?.voucher === 'number' ? data.voucher : typeof data?.index === 'number' ? data.index : null;
      if (idx !== null) return `购买第 ${idx + 1} 号优惠券`;
      return '购买商店优惠券';
    }
    if (n === 'buy_pack') {
      const idx = typeof data?.pack === 'number' ? data.pack : typeof data?.index === 'number' ? data.index : null;
      if (idx !== null) return `购买商店第 ${idx + 1} 号补充包`;
    }
    if (n === 'sell_joker') {
      const idx = typeof data?.joker === 'number' ? data.joker : typeof data?.index === 'number' ? data.index : null;
      if (idx !== null) return `出售第 ${idx + 1} 号小丑牌`;
    }
    if (n === 'use_consumable') {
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
    if (n === 'pick_pack_card') {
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
    if (n === 'select_card' && data) {
      const idx = data.card_index ?? data.index;
      if (typeof idx === 'number') return `选择第 ${idx + 1} 张奖励牌`;
      if (typeof data.card === 'string') return `选择奖励牌「${translateCardDisplayCn(data.card)}」`;
    }
    if ((n === 'choose_map_node' || n === 'select_map_node' || n === 'select_node') && data) {
      const idx = data.node_index ?? data.index;
      if (typeof idx === 'number') return `前往第 ${idx + 1} 号地图节点`;
      if (typeof data.x === 'number' && typeof data.y === 'number') return `前往地图节点 (${data.x}, ${data.y})`;
    }
    if (n === 'select_character' && typeof data?.character === 'string' && data.character.trim()) {
      return `选择角色「${data.character.trim()}」`;
    }
    if (n === 'face' && typeof data?.direction === 'string') {
      const dirMap = { up: '朝上', right: '朝右', down: '朝下', left: '朝左' };
      return `原地转向（${dirMap[data.direction] || data.direction}）`;
    }
    if (n === 'walk_to' && typeof data?.x === 'number' && typeof data?.y === 'number') {
      return `步行前往 (${data.x}, ${data.y})`;
    }
    if (n === 'select_slot' && typeof data?.slot === 'number') {
      return `切换至快捷栏第 ${data.slot + 1} 格`;
    }
    if ((n === 'talk' || n === 'gift') && typeof data?.npc === 'string' && data.npc.trim()) {
      return n === 'talk' ? `与「${data.npc.trim()}」对话` : `向「${data.npc.trim()}」赠送礼物`;
    }
    if ((n === 'play_card_slot' || n === 'sacrifice' || n === 'sacrifice_card') && typeof data?.slot === 'number') {
      const base = n === 'play_card_slot' ? `放牌至第 ${data.slot + 1} 号槽位` : `献祭第 ${data.slot + 1} 号槽位生物`;
      return typeof data?.card === 'string' && data.card.trim() ? `${base}（${data.card.trim()}）` : base;
    }
    if (ACTION_CN[n]) {
      const extra = summarizeUnknownParams(data);
      return extra ? `${ACTION_CN[n]}（${extra}）` : ACTION_CN[n];
    }
    const extra = summarizeUnknownParams(data);
    return extra ? `执行 ${n}（${extra}）` : `执行 ${n}`;
  }

  const BALATRO_NUM_TEXT = '[+-]?\\d[\\d,]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?';
  const BALATRO_TARGET_TEXT = `(?:\\?+|${BALATRO_NUM_TEXT})`;
  const BALATRO_MONEY_RE = new RegExp(`金币\\s*\\$(${BALATRO_NUM_TEXT})`);
  const BALATRO_SCORE_RE = new RegExp(`目标\\s*(${BALATRO_TARGET_TEXT})\\s*分[，,]\\s*当前\\s*(${BALATRO_NUM_TEXT})\\s*分`);

  function extractVitalsCn(raw) {
    const str = String(raw || '');
    const chips = [];
    if (/【小丑牌|底注\s*Ante/i.test(str)) {
      const ante = str.match(/底注\s*Ante\s*(\d+)/i);
      if (ante) chips.push({ cls: '', text: `底注 ${ante[1]}` });
      const round = str.match(/第\s*(\d+)\s*回合/);
      if (round) chips.push({ cls: '', text: `第 ${round[1]} 回合` });
      const money = str.match(BALATRO_MONEY_RE);
      if (money) chips.push({ cls: 'energy', text: `$${money[1]}` });
      const score = str.match(BALATRO_SCORE_RE);
      if (score) chips.push({ cls: 'block', text: `得分 ${score[2]}/${score[1]}` });
      const handsLeft = str.match(/剩余出牌[:：]\s*(\d+)/);
      if (handsLeft) chips.push({ cls: 'hp', text: `出牌 ${handsLeft[1]}` });
      const discardsLeft = str.match(/剩余弃牌[:：]\s*(\d+)/);
      if (discardsLeft) chips.push({ cls: 'intent', text: `弃牌 ${discardsLeft[1]}` });
      if (chips.length) return chips;
    }
    if (str.trim().startsWith('{') && /"stamina"|"facing"|"location"/i.test(str)) {
      try {
        const sv = JSON.parse(str.trim());
        if (sv && typeof sv === 'object') {
          if (sv.location) chips.push({ cls: '', text: String(sv.location).slice(0, 16) });
          if (typeof sv.time === 'number') {
            const hh = String(Math.floor(sv.time / 100)).padStart(2, '0');
            const mm = String(sv.time % 100).padStart(2, '0');
            chips.push({ cls: '', text: `${hh}:${mm}` });
          }
          if (typeof sv.stamina === 'number') chips.push({ cls: 'energy', text: `体力 ${Math.round(sv.stamina)}` });
          if (typeof sv.health === 'number') chips.push({ cls: 'hp', text: `生命 ${Math.round(sv.health)}` });
          if (typeof sv.x === 'number' && typeof sv.y === 'number') chips.push({ cls: 'block', text: `(${sv.x},${sv.y})` });
          if (chips.length) return chips;
        }
      } catch {}
    }
    if (/【星露谷|Stardew\s+Valley|体力[:：]|农夫|祝尼魔/i.test(str)) {
      const loc = str.match(/(?:地点|位置|Location)[:：]\s*([^|\n,，]+)/i);
      if (loc) chips.push({ cls: '', text: loc[1].trim().slice(0, 14) });
      const time = str.match(/(?:时间|Time)[:：]\s*([0-9:apmAPM\s\u4e00-\u9fff]{3,14})/i);
      if (time) chips.push({ cls: '', text: time[1].trim() });
      const stamina = str.match(/(?:体力|Energy|Stamina)[:：]\s*([0-9/]+)/i);
      if (stamina) chips.push({ cls: 'energy', text: `体力 ${stamina[1]}` });
      const svHp = str.match(/(?:生命|血量|Health|HP)[:：]\s*([0-9/]+)/i);
      if (svHp) chips.push({ cls: 'hp', text: `生命 ${svHp[1]}` });
      const gold = str.match(/(?:金币|金钱|Money|Gold)[:：]\s*([0-9,]+)g?/i);
      if (gold) chips.push({ cls: 'block', text: `${gold[1]}g` });
      if (chips.length) return chips;
    }
    if (/Inscryption|邪恶铭刻|邪恶冥刻|天平|骨头|Bones|Scale/i.test(str)) {
      const scale = str.match(/(?:天平|Scale)[:：]?\s*([+-]?\d+)/i);
      if (scale) chips.push({ cls: 'intent', text: `天平 ${scale[1]}` });
      const bones = str.match(/(?:骨头|Bones?)[:：]?\s*(\d+)/i);
      if (bones) chips.push({ cls: 'energy', text: `骨头 ${bones[1]}` });
      const teeth = str.match(/(?:牙齿|Teeth)[:：]?\s*(\d+)/i);
      if (teeth) chips.push({ cls: 'block', text: `牙齿 ${teeth[1]}` });
      const lives = str.match(/(?:烛火|生命|Candles?)[:：]?\s*(\d+)/i);
      if (lives) chips.push({ cls: 'hp', text: `烛火 ${lives[1]}` });
      if (chips.length) return chips;
    }
    const r = str.match(/第\s*(\d+)\s*回合/);
    if (r) chips.push({ cls: '', text: `第 ${r[1]} 回合` });
    const hp = str.match(/玩家血量[:：]\s*([0-9/]+)/);
    if (hp) chips.push({ cls: 'hp', text: `血量 ${hp[1]}` });
    const block = str.match(/护甲[:：]\s*(\d+)/);
    if (block) chips.push({ cls: 'block', text: `护甲 ${block[1]}` });
    const energy = str.match(/能量[:：]\s*([0-9/]+)/);
    if (energy) chips.push({ cls: 'energy', text: `能量 ${energy[1]}` });
    const enemy = str.match(/敌人血量[:：]\s*([0-9/]+)/);
    if (enemy) chips.push({ cls: 'intent', text: `敌血 ${enemy[1]}` });
    const intent = str.match(/敌人意图[:：]\s*([^|\n]+)/);
    if (intent) chips.push({ cls: 'intent', text: `意图：${intent[1].trim()}` });
    if (chips.length) return chips;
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
      chips.push({ cls: 'hp', text: `血量 ${enHp[1]}/${enHp[2]}` });
      if (enHp[3] !== undefined) chips.push({ cls: 'block', text: `护甲 ${enHp[3]}` });
    }
    const enEnergy = str.match(/have\s+(\d+)\s+Energy/i);
    if (enEnergy) chips.push({ cls: 'energy', text: `能量 ${enEnergy[1]}` });
    const enEnemies = str.match(/There are\s+(\d+)\s+enemies/i);
    if (enEnemies) chips.push({ cls: 'intent', text: `敌人 ${enEnemies[1]} 名` });
    const enHand = str.match(/have\s+(\d+)\s+cards?\s+in\s+hand/i);
    if (enHand) chips.push({ cls: '', text: `手牌 ${enHand[1]} 张` });
    return chips;
  }

  function summarizeSceneCn(raw, actions) {
    const str = String(raw || '');
    const set = new Set((actions || []).map((a) => a.name));
    if (/【小丑牌 · GAME_OVER】|\[GAME_OVER:|\[MOCK_GAME_OVER:/i.test(str) || /^##\s*(Victory|Defeat|Run Over)\b/im.test(str)) {
      return '本局已结算 · 可查看复盘攻略';
    }
    if (set.has('play_card') || /You are in combat/i.test(str)) return '战斗进行中 · 轮到你出牌';
    if (set.has('draw_squirrel') || set.has('ring_bell')) return '邪恶冥刻牌局中 · 抽牌或出牌';
    if (set.has('face') || set.has('walk_to') || set.has('use_tool') || set.has('interact')) return '星露谷农场行动中';
    if (/JunimoBridge\s*已连接/.test(str)) return '星露谷已连接 · 等待进入农场存档';
    if (set.has('play_cards')) return '小丑牌出牌阶段 · 打牌或弃牌';
    if (set.has('select_card') && set.has('skip')) return '战后选牌阶段 · 可选牌或跳过';
    if (set.has('buy_shop_card') || set.has('reroll_shop')) return '商店选购中';
    if (set.has('select_blind')) return '盲注选择中';
    if (set.has('cash_out')) return '回合过关 · 等待领赏';
    if (set.has('embark') || set.has('start_run')) return '开局准备中';
    if (set.has('end_turn')) return '本回合出牌完毕，可结束回合';
    return '已连接游戏 · 同步局势中';
  }

  function formatReceiptCn(res) {
    const raw = String(res?.message || '').trim();
    if (res?.uncertain || res?.status === 'uncertain') {
      if (raw && /[\u4e00-\u9fff]/.test(raw)) return `结果未明：${raw.slice(0, 82)}`;
      return '结果未明（已暂停等待核对局面，绝不重复操作）';
    }
    if (!raw) return res?.success ? '动作已生效' : '动作未通过';
    if (/[\u4e00-\u9fff]/.test(raw)) {
      return raw
        .replace(/\bstrike_\d+\b/gi, '打击')
        .replace(/\bdefend_\d+\b/gi, '防御')
        .replace(/\bbash_\d+\b/gi, '重击')
        .replace(/\bwhirlwind_bonus\b/gi, '旋风斩（新抽）')
        .slice(0, 90);
    }
    if (/Card played/i.test(raw)) return '已成功打出卡牌';
    if (/Turn ended/i.test(raw)) return '已结束当前回合';
    if (/Potion used/i.test(raw)) return '已使用药水';
    if (/out of range|cannot be played/i.test(raw)) return '该手牌当前无法打出，已重算';
    if (/Are you sure you want to end your turn/i.test(raw)) return '仍有可用牌，游戏提示再确认结束回合';
    return res?.success ? '游戏已接受该动作' : '动作被游戏拒绝（展开详情看原文）';
  }

  // ==================== 纯 Web Audio 轻量桌游提示音（零外链、默认关闭） ====================
  let audioCtx = null;
  function playFx(kind) {
    if (!state.uiPrefs.soundEnabled || state.isSelfCheck) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const now = audioCtx.currentTime;
      const playTone = (freq, dur, gainPeak, type = 'sine', delay = 0) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + delay);
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(gainPeak, now + delay + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.02);
      };
      if (kind === 'insert') {
        playTone(170, 0.07, 0.07, 'triangle', 0);
        playTone(320, 0.09, 0.045, 'sine', 0.05);
      } else if (kind === 'eject') {
        playTone(280, 0.06, 0.05, 'triangle', 0);
        playTone(190, 0.07, 0.04, 'sine', 0.04);
      } else if (kind === 'seal') {
        playTone(196, 0.09, 0.07, 'triangle', 0);
        playTone(293.66, 0.11, 0.045, 'sine', 0.03);
      } else if (kind === 'card') {
        playTone(523.25, 0.065, 0.035, 'triangle', 0);
      } else if (kind === 'chime') {
        playTone(523.25, 0.16, 0.045, 'sine', 0);
        playTone(659.25, 0.22, 0.04, 'sine', 0.08);
        playTone(783.99, 0.28, 0.035, 'sine', 0.16);
      } else if (kind === 'alert') {
        playTone(440, 0.1, 0.045, 'sine', 0);
        playTone(349.23, 0.14, 0.045, 'sine', 0.11);
      }
    } catch {}
  }

  // ==================== 全局业务与插卡机物理状态 ====================
  const state = {
    view: 'games',
    mode: 'advisor',
    paused: false,
    desk: null,
    games: [],
    gamesSearch: '',
    otherDrawerOpen: false,
    selectedCartId: null,
    insertedCartId: null,
    installProgress: null,
    launchStatus: '',
    launchProgress: null,
    bootMeta: { appVersion: '1.0.0', isolatedMode: false, wsPort: 8000 },
    isSelfCheck: false,
    uiPrefs: { animationsEnabled: true, soundEnabled: false, reduceMotion: false },
    dock: { layout: 'hub', targetFound: false, targetMinimized: false, embedded: false, clippedWarning: false, previewSourceId: '', alwaysOnTop: false, stageBox: null, message: '' },
    mcp: { enabled: false, running: false, url: '', port: 18765, tokenMasked: '', bridgeScriptPath: '', clients: [] },
    playbookCounts: {},
    activePlaybook: { gameId: 'sts2', entries: [], runs: [] },
    livePlaybook: null,
    selectedPbGame: 'sts2',
    weightCounts: {},
    activeWeights: { gameId: 'sts2', profiles: [], presets: [] },
    selectedWeightGame: 'sts2',
    receipts: [],
    notes: [],
    savingsPercent: 0,
  };

  let initCfg = false;
  let lastSession = '';
  let lastRunId = '';
  let lastReceiptId = '';
  let lastProposalId = '';
  let lastMutationNotice = '';
  let lastShellToast = '';
  let toastTimer = null;
  let activePreviewSource = '';
  let previewStream = null;
  let previewEpoch = 0;
  let previewInFlightSource = '';
  let failedPreviewSource = '';
  let autoSwitchedToPlay = false;
  let userPickedPbGame = false;
  let userPickedWeightGame = false;
  let hasLivePlaybookField = false;
  let hasNativeDeployConfirm = false;
  let moreMenuOpen = false;
  let dragging = null;
  let swallowClickUntil = 0;
  let dockAnimTimer = null;
  let dockedMountedId = '';
  let ejectingInFlight = false;

  const modelDrafts = {
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:7b' },
    mcp: { baseUrl: '', model: '' },
    'fixed-rule': { baseUrl: '', model: '' },
  };
  let currentProviderDraftKey = 'openai';

  const renderSigs = {
    desk: '',
    otherDrawer: '',
    weightsTabs: '',
    weightsPresets: '',
    weightsList: '',
    pbTabs: '',
    pbList: '',
    pbRuns: '',
    mcpClients: '',
    actionList: '',
    receipts: '',
    notes: '',
    railPb: '',
  };

  // ==================== 本地真实游戏图标 / 封面按需缓存（绝不在高频 desk-state 中重复请求） ====================
  const artCache = new Map(); // gameId -> { key, status, icon, cover }

  function artKeyFor(g) {
    return `${g?.id || ''}|${g?.detected ? 1 : 0}|${g?.steamAppId || ''}|${g?.exePath || ''}`;
  }

  function getCachedArt(gameId) {
    if (!gameId || gameId === 'mock-spire') return { icon: '', cover: '' };
    const hit = artCache.get(gameId);
    return hit ? { icon: hit.icon || '', cover: hit.cover || '' } : { icon: '', cover: '' };
  }

  function invalidateGameArt(gameId = '') {
    if (gameId) artCache.delete(gameId);
    else artCache.clear();
  }

  function applyArtToElement(rootEl, gameId, gameName) {
    if (!rootEl) return;
    const art = getCachedArt(gameId);
    const theme = cartThemeFor(gameId);
    const isCart = rootEl.classList.contains('rom-cart');
    const isKraft = rootEl.classList.contains('kraft-sleeve');
    const isOther = rootEl.classList.contains('other-steam-row');

    if (isCart) {
      const header = rootEl.querySelector('.sticker-header');
      if (header) {
        let iconEl = header.querySelector('img.cart-icon');
        if (art.icon) {
          if (!iconEl) {
            iconEl = document.createElement('img');
            iconEl.className = 'cart-icon';
            iconEl.dataset.artKind = 'icon';
            iconEl.alt = '';
            header.prepend(iconEl);
          }
          if (iconEl.src !== art.icon) iconEl.src = art.icon;
        } else if (iconEl) {
          iconEl.remove();
        }
      }
      const artBox = rootEl.querySelector('.sticker-art');
      if (artBox) {
        const badge = artBox.querySelector('.sticker-badge-corner');
        const badgeHtml = badge ? badge.outerHTML : '';
        const wantedKind = art.cover ? 'cover' : art.icon ? 'icon' : 'svg';
        const curImg = artBox.querySelector(wantedKind === 'cover' ? 'img.cart-cover' : wantedKind === 'icon' ? 'img.cart-cover-icon' : 'svg.sticker-fallback-svg');
        const needsUpdate =
          artBox.dataset.artSig !== wantedKind ||
          (wantedKind === 'cover' && (!curImg || curImg.src !== art.cover)) ||
          (wantedKind === 'icon' && (!curImg || curImg.src !== art.icon));
        if (needsUpdate) {
          artBox.dataset.artSig = wantedKind;
          if (art.cover) {
            artBox.innerHTML = `<img class="cart-cover" data-art-kind="cover" src="${art.cover}" alt="${escapeHtml(gameName || '')}" />${badgeHtml}`;
          } else if (art.icon) {
            artBox.innerHTML = `<img class="cart-cover-icon" data-art-kind="icon" src="${art.icon}" alt="${escapeHtml(gameName || '')}" />${badgeHtml}`;
          } else {
            artBox.innerHTML = `${theme.svg}${badgeHtml}`;
          }
        }
      }
    } else if (isKraft) {
      const row = rootEl.querySelector('.kraft-tag-row');
      if (row) {
        let iconEl = row.querySelector('img.cart-icon');
        if (art.icon) {
          if (!iconEl) {
            iconEl = document.createElement('img');
            iconEl.className = 'cart-icon';
            iconEl.dataset.artKind = 'icon';
            iconEl.alt = '';
            row.prepend(iconEl);
          }
          if (iconEl.src !== art.icon) iconEl.src = art.icon;
        } else if (iconEl) {
          iconEl.remove();
        }
      }
    } else if (isOther) {
      const head = rootEl.querySelector('.other-steam-row-head');
      if (head) {
        let iconEl = head.querySelector('img.cart-icon');
        if (art.icon) {
          if (!iconEl) {
            iconEl = document.createElement('img');
            iconEl.className = 'cart-icon';
            iconEl.dataset.artKind = 'icon';
            iconEl.alt = '';
            head.prepend(iconEl);
          }
          if (iconEl.src !== art.icon) iconEl.src = art.icon;
        } else if (iconEl) {
          iconEl.remove();
        }
      }
    }
  }

  function patchGameArtInDom(gameId) {
    const g = state.games.find((x) => x.id === gameId);
    const name = g?.name || gameId;
    document.querySelectorAll(`[data-game-id="${CSS.escape(gameId)}"]`).forEach((el) => {
      applyArtToElement(el, gameId, name);
    });
    syncEinkHeaderIcon();
    syncCurtainHeroArt();
  }

  function ensureGameArt(g, force = false) {
    if (!g || !g.id || g.id === 'mock-spire' || !g.detected || !api?.getGameArt) return;
    const key = artKeyFor(g);
    const prev = artCache.get(g.id);
    if (!force && prev && prev.key === key) return;
    artCache.set(g.id, { key, status: 'loading', icon: prev?.icon || '', cover: prev?.cover || '' });
    api
      .getGameArt(g.id)
      .then((res) => {
        const cur = artCache.get(g.id);
        if (!cur || cur.key !== key) return;
        const icon = isSafeArtUrl(res?.icon) ? res.icon : '';
        const cover = isSafeArtUrl(res?.cover) ? res.cover : '';
        artCache.set(g.id, { key, status: 'ready', icon, cover });
        patchGameArtInDom(g.id);
      })
      .catch(() => {
        const cur = artCache.get(g.id);
        if (cur && cur.key === key) {
          artCache.set(g.id, { key, status: 'ready', icon: '', cover: '' });
        }
      });
  }

  // ==================== 遮罩与原生 Win32 嵌框避让协调 ====================
  let modalOpen = false;
  let modalEpoch = 0;
  let bootSplashActive = false;
  let bootSplashHandled = false;
  let bootTimers = [];
  let curtainPreviewState = null;
  let curtainPreviewTimers = [];
  let curtainReadyHideTimer = null;
  let curtainTimerInterval = null;
  let dismissedLaunchKey = '';
  let lastLaunchPhase = 'idle';

  function launchTerminalKey(lp) {
    if (!lp) return '';
    return `${lp.gameId || ''}|${lp.startedAt || 0}|${lp.updatedAt || 0}|${lp.phase || ''}`;
  }

  function prefersReducedMotion() {
    return Boolean(
      state.uiPrefs.reduceMotion ||
      state.uiPrefs.animationsEnabled === false ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    );
  }

  function isStageObscured() {
    const splash = $('#boot-splash');
    const modal = $('#app-modal');
    const curtain = $('#launch-curtain');
    return Boolean(
      bootSplashActive ||
      modalOpen ||
      moreMenuOpen ||
      (splash && !splash.hidden) ||
      (modal && !modal.hidden) ||
      (curtain && !curtain.hidden)
    );
  }

  let lastViewportSig = '';
  function reportStageViewport(force = false) {
    if (!api?.updateStageViewport) return;
    const vp = $('#stage-viewport');
    const isPlayVisible = state.view === 'play' && state.dock?.layout !== 'dock';
    const obscured = isStageObscured();

    let box = null;
    if (vp && isPlayVisible) {
      const r = vp.getBoundingClientRect();
      if (r.width >= 200 && r.height >= 160) {
        box = {
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      }
    }

    if (!isPlayVisible || obscured || !box) {
      const payload = box ? { ...box, visible: false } : { visible: false };
      const sig = box ? `${box.x},${box.y},${box.width},${box.height},false` : 'hidden';
      if (!force && sig === lastViewportSig) return;
      lastViewportSig = sig;
      api.updateStageViewport(payload).catch(() => {});
      return;
    }

    const rect = { ...box, visible: true };
    const sig = `${rect.x},${rect.y},${rect.width},${rect.height},true`;
    if (!force && sig === lastViewportSig) return;
    lastViewportSig = sig;
    api.updateStageViewport(rect).catch(() => {});
  }

  // ==================== 顶栏「更多」菜单与轻提示 ====================
  function setMoreMenuOpen(open) {
    const next = Boolean(open);
    if (moreMenuOpen === next) return;
    moreMenuOpen = next;
    const menu = $('#more-menu');
    const btn = $('#nav-more');
    if (menu) menu.hidden = !next;
    if (btn) btn.setAttribute('aria-expanded', String(next));
    reportStageViewport(true);
  }

  $('#nav-more')?.addEventListener('click', (e) => {
    e.stopPropagation();
    setMoreMenuOpen(!moreMenuOpen);
  });
  document.addEventListener('click', (e) => {
    if (moreMenuOpen && !e.target.closest('#more-nav-wrap')) setMoreMenuOpen(false);
  });

  function showToast(msg, level = 'info', durationMs = 5000) {
    const el = $('#toast-bar');
    const textEl = $('#toast-text');
    clearTimeout(toastTimer);
    if (!msg) {
      el.hidden = true;
      textEl.textContent = '';
      el.classList.remove('warn', 'error');
      return;
    }
    el.hidden = false;
    textEl.textContent = String(msg);
    el.classList.toggle('warn', level === 'warn');
    el.classList.toggle('error', level === 'error');
    if (durationMs > 0) {
      toastTimer = setTimeout(() => {
        el.hidden = true;
      }, durationMs);
    }
  }
  $('#btn-toast-close')?.addEventListener('click', () => showToast(''));

  async function runAction(btn, fn) {
    if (btn && btn.dataset.busy === '1') return;
    if (btn) {
      btn.dataset.busy = '1';
      btn.disabled = true;
      btn.classList.add('is-busy');
    }
    try {
      return await fn();
    } catch (err) {
      showToast(err?.message || String(err || '操作失败'), 'error', 6500);
      api?.requestState?.().catch(() => {});
    } finally {
      if (btn) {
        btn.dataset.busy = '0';
        btn.disabled = false;
        btn.classList.remove('is-busy');
      }
      renderTop();
      renderDeckControls();
    }
  }

  // ==================== 开机动画控制器 ====================
  function clearBootTimers() {
    for (const t of bootTimers) clearTimeout(t);
    bootTimers = [];
  }

  function finishBootSplash(immediate = false) {
    clearBootTimers();
    const splash = $('#boot-splash');
    if (!splash) {
      bootSplashActive = false;
      return;
    }
    if (immediate || splash.hidden) {
      splash.classList.remove('leaving');
      splash.hidden = true;
      bootSplashActive = false;
      reportStageViewport(true);
      return;
    }
    splash.classList.add('leaving');
    bootTimers.push(
      setTimeout(() => {
        splash.hidden = true;
        splash.classList.remove('leaving');
        bootSplashActive = false;
        reportStageViewport(true);
      }, 340)
    );
  }

  function playBootSplash(forceReplay = false) {
    const splash = $('#boot-splash');
    if (!splash) return;
    if (!forceReplay && (state.isSelfCheck || prefersReducedMotion())) {
      finishBootSplash(true);
      return;
    }
    clearBootTimers();
    bootSplashActive = true;
    const fill = $('#boot-progress-fill');
    const verEl = $('#boot-ver-pill');
    const modeTag = $('#boot-mode-tag');
    if (verEl) verEl.textContent = `v${state.desk?.update?.runtimeVersion || state.bootMeta.appVersion || '1.0.0'}`;
    if (modeTag) {
      modeTag.textContent = state.bootMeta.isolatedMode
        ? `隔离验收桌面 · 端口 ${state.bootMeta.wsPort}`
        : `午后三点 · 端口 ${state.bootMeta.wsPort || 8000}`;
    }
    splash.classList.remove('leaving');
    splash.hidden = false;
    reportStageViewport(true);

    const steps = Array.from(document.querySelectorAll('#boot-steps li'));
    steps.forEach((li) => li.classList.remove('done'));
    if (fill) fill.style.width = '12%';

    const marks = [
      { ms: 160, pct: 34, step: 0 },
      { ms: 400, pct: 62, step: 1 },
      { ms: 680, pct: 86, step: 2 },
      { ms: 920, pct: 100, step: 3 },
    ];
    for (const m of marks) {
      bootTimers.push(
        setTimeout(() => {
          if (fill) fill.style.width = `${m.pct}%`;
          if (steps[m.step]) steps[m.step].classList.add('done');
        }, m.ms)
      );
    }
    bootTimers.push(setTimeout(() => finishBootSplash(false), 1180));
  }

  $('#boot-splash')?.addEventListener('click', () => finishBootSplash(false));
  $('#btn-boot-skip')?.addEventListener('click', (e) => {
    e.stopPropagation();
    finishBootSplash(false);
  });

  // ==================== 游戏启动剧场与静态取消条 ====================
  function clearCurtainPreview() {
    for (const t of curtainPreviewTimers) clearTimeout(t);
    curtainPreviewTimers = [];
    curtainPreviewState = null;
  }

  function themeForGame(gameId, gameName = '') {
    const id = String(gameId || '').toLowerCase();
    const nm = String(gameName || '').toLowerCase();
    if (id === 'sts2' || /spire|尖塔/.test(nm)) return 'sts2';
    if (id === 'balatro' || /balatro|小丑牌/.test(nm)) return 'balatro';
    if (id === 'inscryption' || /inscryption|邪恶[铭冥]刻/.test(nm)) return 'inscryption';
    if (id === 'stardew' || /stardew|星露谷/.test(nm)) return 'stardew';
    if (id === 'scorchpot' || /scorchpot|喂龙/.test(nm)) return 'scorchpot';
    return 'generic';
  }

  function previewLaunchCurtain(gameId) {
    clearCurtainPreview();
    setView('play');
    const map = {
      sts2: { name: '杀戮尖塔 2', spawnMsg: '正在唤醒 Steam 与 neuro-sts2 通道…' },
      balatro: { name: '小丑牌', spawnMsg: '正在启动 Balatro 与内置 12346 桥接…' },
      inscryption: { name: '邪恶冥刻', spawnMsg: '正在启动 Steam 与 BepInEx 神经通道…' },
      stardew: { name: '星露谷物语', spawnMsg: '正在启动 SMAPI 与 JunimoBridge 桥接…' },
      scorchpot: { name: '喂龙高手', spawnMsg: '正在通过 Steam 唤醒专属画框伴侣…' },
    };
    const info = map[gameId] || { name: gameId, spawnMsg: '正在唤醒游戏进程…' };
    const start = Date.now();
    const seq = [
      { ms: 0, phase: 'preparing', stepIndex: 0, message: '正在核对本地路径与端口…' },
      { ms: 650, phase: 'spawning', stepIndex: 1, message: info.spawnMsg },
      { ms: 1350, phase: 'waiting_window', stepIndex: 2, message: '正在探测游戏主窗口句柄…' },
      { ms: 2050, phase: 'embedding', stepIndex: 3, message: '正在嵌入左侧专属画框并等待握手…' },
      { ms: 2800, phase: 'ready', stepIndex: 4, message: '剧场预览演示完成 · 随时可点插卡开机体验真机。' },
    ];
    for (const item of seq) {
      curtainPreviewTimers.push(
        setTimeout(() => {
          curtainPreviewState = {
            active: item.phase !== 'ready',
            isPreview: true,
            gameId,
            gameName: info.name,
            phase: item.phase,
            stepIndex: item.stepIndex,
            message: item.message,
            startedAt: start,
            updatedAt: Date.now(),
          };
          renderLaunchCurtain();
        }, item.ms)
      );
    }
    curtainPreviewTimers.push(
      setTimeout(() => {
        clearCurtainPreview();
        renderLaunchCurtain();
      }, 4200)
    );
  }

  function updateCurtainStopwatch(lp) {
    const el = $('#curtain-timer');
    const staticEl = $('#static-launch-timer');
    if (!lp || !lp.startedAt) {
      if (el) el.textContent = '已等待 0.0s';
      if (staticEl) staticEl.textContent = '';
      return;
    }
    const endTs = lp.active ? Date.now() : lp.updatedAt || Date.now();
    const sec = Math.max(0, (endTs - lp.startedAt) / 1000);
    const label = lp.active ? `已等待 ${sec.toFixed(1)}s` : `本轮用时 ${sec.toFixed(1)}s`;
    if (el) el.textContent = label;
    if (staticEl) staticEl.textContent = label;
  }

  function syncCurtainHeroArt() {
    const lp = curtainPreviewState || state.launchProgress;
    const hero = $('#curtain-hero');
    const img = $('#curtain-game-icon');
    if (!hero || !img) return;
    const gid = lp?.gameId || '';
    const art = getCachedArt(gid);
    if (art.icon) {
      if (img.src !== art.icon) img.src = art.icon;
      img.hidden = false;
      hero.classList.add('has-real-icon');
    } else {
      img.hidden = true;
      hero.classList.remove('has-real-icon');
    }
  }

  function isLaunchDismissed(lp) {
    if (!lp || lp.isPreview || lp.active) return false;
    return Boolean(dismissedLaunchKey && launchTerminalKey(lp) === dismissedLaunchKey);
  }

  function renderStaticLaunchBar(lp, animEnabled) {
    const bar = $('#stage-launch-bar');
    if (!bar) return;
    const dismissed = isLaunchDismissed(lp);
    const showStatic = Boolean(lp && !lp.isPreview && lp.phase && lp.phase !== 'idle' && !animEnabled && !dismissed);
    const wasHidden = bar.hidden;
    if (!showStatic) {
      if (!wasHidden) {
        bar.hidden = true;
        bar.classList.remove('state-error', 'state-ready');
        requestAnimationFrame(() => reportStageViewport(false));
      }
      return;
    }

    bar.hidden = false;
    bar.classList.toggle('state-error', lp.phase === 'error');
    bar.classList.toggle('state-ready', lp.phase === 'ready');
    const stepNum = Math.min(5, Math.max(1, (Number.isInteger(lp.stepIndex) ? lp.stepIndex : 0) + 1));
    const stepEl = $('#static-launch-step');
    if (stepEl) {
      stepEl.textContent = lp.phase === 'error' ? '启动受阻' : lp.phase === 'ready' ? '已就绪' : `步骤 ${stepNum}/5`;
      stepEl.className = `status-chip ${lp.phase === 'ready' ? 'ready' : lp.phase === 'error' ? 'warn' : ''}`;
    }
    const titleEl = $('#static-launch-title');
    if (titleEl) titleEl.textContent = lp.gameName ? `《${lp.gameName}》` : '启动游戏';
    const msgEl = $('#static-launch-msg');
    if (msgEl) msgEl.textContent = [lp.message, lp.hint].filter(Boolean).join(' · ');

    const retryBtn = $('#btn-static-launch-retry');
    const cancelBtn = $('#btn-static-launch-cancel');
    const dismissBtn = $('#btn-static-launch-dismiss');
    if (retryBtn) retryBtn.hidden = !(lp.phase === 'error' && lp.canRetry && lp.gameId);
    if (cancelBtn) cancelBtn.hidden = !lp.active;
    if (dismissBtn) dismissBtn.hidden = lp.active;

    if (wasHidden) requestAnimationFrame(() => reportStageViewport(false));
  }

  function renderLaunchCurtain() {
    const el = $('#launch-curtain');
    if (!el) return;
    const lp = curtainPreviewState || state.launchProgress;
    const animEnabled = state.uiPrefs.animationsEnabled !== false && !state.uiPrefs.reduceMotion;
    const dismissed = isLaunchDismissed(lp);

    renderStaticLaunchBar(lp, animEnabled);

    const shouldShow = Boolean(
      lp &&
        lp.phase &&
        lp.phase !== 'idle' &&
        !dismissed &&
        (lp.isPreview || (animEnabled && (lp.active || lp.phase === 'ready' || lp.phase === 'error')))
    );

    const hasActiveLaunch = Boolean(lp && lp.active);
    if (hasActiveLaunch) {
      updateCurtainStopwatch(lp);
      if (!curtainTimerInterval) {
        curtainTimerInterval = setInterval(() => {
          const cur = curtainPreviewState || state.launchProgress;
          if (!cur || !cur.active) {
            clearInterval(curtainTimerInterval);
            curtainTimerInterval = null;
            return;
          }
          updateCurtainStopwatch(cur);
        }, 120);
      }
    } else {
      updateCurtainStopwatch(lp);
      if (curtainTimerInterval) {
        clearInterval(curtainTimerInterval);
        curtainTimerInterval = null;
      }
    }

    if (lp && lp.phase === 'ready' && !lp.isPreview && !animEnabled && !dismissed && lastLaunchPhase !== 'ready') {
      clearTimeout(curtainReadyHideTimer);
      const terminalKey = launchTerminalKey(lp);
      curtainReadyHideTimer = setTimeout(() => {
        if (state.launchProgress && launchTerminalKey(state.launchProgress) === terminalKey) {
          dismissedLaunchKey = terminalKey;
          renderLaunchCurtain();
        }
      }, 1400);
    }

    const wasHidden = el.hidden;
    if (!shouldShow) {
      if (!wasHidden) {
        el.hidden = true;
        el.classList.remove('leaving', 'state-ready', 'state-error');
        reportStageViewport(true);
      }
      if (lp && !lp.isPreview) lastLaunchPhase = lp.phase;
      return;
    }

    const theme = themeForGame(lp.gameId, lp.gameName);
    el.dataset.theme = theme;
    el.classList.toggle('state-ready', lp.phase === 'ready');
    el.classList.toggle('state-error', lp.phase === 'error');
    el.classList.remove('leaving');
    el.hidden = false;
    syncCurtainHeroArt();

    const badgeMap = {
      preparing: lp.isPreview ? '离线预览 · 准备环境' : '准备启动环境',
      spawning: lp.isPreview ? '离线预览 · 启动进程' : '正在启动游戏',
      waiting_window: '正在侦测游戏窗口',
      embedding: '正在嵌入专属画框',
      connecting: '正在等待协议握手',
      ready: '✦ 已就绪',
      error: '⚠ 启动受阻',
    };
    $('#curtain-badge').textContent = badgeMap[lp.phase] || '正在启动';
    $('#curtain-title').textContent = lp.gameName ? `《${lp.gameName}》` : '正在唤醒游戏舞台';
    $('#curtain-message').textContent = lp.message || '正在处理启动流程…';
    const hintEl = $('#curtain-hint');
    if (lp.hint) {
      hintEl.hidden = false;
      hintEl.textContent = lp.hint;
    } else {
      hintEl.hidden = true;
    }

    const stepIdx = Math.min(4, Math.max(0, Number.isInteger(lp.stepIndex) ? lp.stepIndex : 0));
    document.querySelectorAll('#curtain-steps li').forEach((li, idx) => {
      li.classList.remove('done', 'active', 'failed');
      if (lp.phase === 'ready') {
        li.classList.add('done');
      } else if (lp.phase === 'error') {
        if (idx < stepIdx) li.classList.add('done');
        else if (idx === stepIdx) li.classList.add('failed');
      } else {
        if (idx < stepIdx) li.classList.add('done');
        else if (idx === stepIdx) li.classList.add('active');
      }
    });

    $('#btn-curtain-retry').hidden = !(lp.phase === 'error' && lp.canRetry && lp.gameId && !lp.isPreview);
    $('#btn-curtain-cancel').hidden = !lp.active;
    $('#btn-curtain-cancel').textContent = lp.isPreview ? '结束预览' : '取消等待';
    $('#btn-curtain-dismiss').hidden = lp.active;

    if (lp.phase === 'ready' && !lp.isPreview && lastLaunchPhase !== 'ready') {
      playFx('chime');
      clearTimeout(curtainReadyHideTimer);
      const terminalKey = launchTerminalKey(lp);
      curtainReadyHideTimer = setTimeout(() => {
        if (state.launchProgress && launchTerminalKey(state.launchProgress) === terminalKey) {
          dismissedLaunchKey = terminalKey;
          el.classList.add('leaving');
          setTimeout(() => renderLaunchCurtain(), 300);
        }
      }, 650);
    } else if (lp.phase === 'error' && !lp.isPreview && lastLaunchPhase !== 'error') {
      playFx('alert');
    }
    if (!lp.isPreview) lastLaunchPhase = lp.phase;

    if (wasHidden) reportStageViewport(true);
  }

  function handleCancelLaunchClick(btn) {
    if (curtainPreviewState) {
      clearCurtainPreview();
      renderLaunchCurtain();
      return;
    }
    runAction(btn, async () => {
      if (api?.cancelLaunch) {
        const res = await api.cancelLaunch();
        if (res?.canceled) {
          ejectCartridgeVisual(true);
          if (!state.desk?.connected && state.view === 'play') setView('games');
        }
        showToast(res?.canceled ? '已取消本轮游戏启动等待' : '当前无进行中的启动任务', 'info');
      }
    });
  }
  function handleRetryLaunchClick(btn) {
    const gid = state.launchProgress?.gameId;
    if (!gid) return;
    dismissedLaunchKey = '';
    runAction(btn, async () => {
      await api?.launchGame?.(gid);
    });
  }
  function handleDismissLaunchClick() {
    clearCurtainPreview();
    clearTimeout(curtainReadyHideTimer);
    if (state.launchProgress && !state.launchProgress.active) {
      dismissedLaunchKey = launchTerminalKey(state.launchProgress);
    }
    renderLaunchCurtain();
    renderDesk(true);
  }

  $('#btn-curtain-cancel')?.addEventListener('click', () => handleCancelLaunchClick($('#btn-curtain-cancel')));
  $('#btn-curtain-retry')?.addEventListener('click', () => handleRetryLaunchClick($('#btn-curtain-retry')));
  $('#btn-curtain-dismiss')?.addEventListener('click', handleDismissLaunchClick);
  $('#btn-static-launch-cancel')?.addEventListener('click', () => handleCancelLaunchClick($('#btn-static-launch-cancel')));
  $('#btn-static-launch-retry')?.addEventListener('click', () => handleRetryLaunchClick($('#btn-static-launch-retry')));
  $('#btn-static-launch-dismiss')?.addEventListener('click', handleDismissLaunchClick);
  $('#btn-banner-cancel')?.addEventListener('click', () => handleCancelLaunchClick($('#btn-banner-cancel')));
  $('#btn-banner-retry')?.addEventListener('click', () => handleRetryLaunchClick($('#btn-banner-retry')));
  $('#btn-banner-dismiss')?.addEventListener('click', handleDismissLaunchClick);

  // ==================== 统一应用内优雅模态弹窗（安装预览 / 系统体检 / 表单 / 确认） ====================
  let activeModalClose = null;
  let activeInstallModal = null;

  function closeAppModal(result = null, expectedEpoch = null) {
    if (expectedEpoch !== null && expectedEpoch !== modalEpoch) return;
    const wrap = $('#app-modal');
    if (!wrap || wrap.hidden) {
      modalOpen = false;
      return;
    }
    modalEpoch += 1;
    wrap.hidden = true;
    $('#app-modal-dialog').classList.remove('wide');
    $('#app-modal-body').replaceChildren();
    $('#app-modal-foot').replaceChildren();
    $('#app-modal-error').hidden = true;
    $('#app-modal-error').textContent = '';
    modalOpen = false;
    activeInstallModal = null;
    const cb = activeModalClose;
    activeModalClose = null;
    reportStageViewport(true);
    if (cb) cb(result);
  }

  function showModalError(msg) {
    const errEl = $('#app-modal-error');
    if (!msg) {
      errEl.hidden = true;
      errEl.textContent = '';
      return;
    }
    errEl.hidden = false;
    errEl.textContent = String(msg);
  }

  function openConfirmModal({ title, message, confirmLabel = '确认', cancelLabel = '取消', danger = false }) {
    return new Promise((resolve) => {
      if (modalOpen) closeAppModal(false);
      const myEpoch = ++modalEpoch;
      modalOpen = true;
      activeModalClose = resolve;
      $('#app-modal-title').textContent = title || '请确认';
      $('#app-modal-dialog').classList.remove('wide');
      showModalError('');
      const body = $('#app-modal-body');
      body.innerHTML = `<p class="modal-confirm-text">${escapeHtml(message || '')}</p>`;
      const foot = $('#app-modal-foot');
      foot.replaceChildren();
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'paper-btn ghost';
      cancelBtn.textContent = cancelLabel;
      cancelBtn.addEventListener('click', () => closeAppModal(false, myEpoch));
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = danger ? 'paper-btn danger' : 'paper-btn primary';
      okBtn.textContent = confirmLabel;
      okBtn.addEventListener('click', () => closeAppModal(true, myEpoch));
      foot.append(cancelBtn, okBtn);
      $('#app-modal').hidden = false;
      reportStageViewport(true);
      okBtn.focus();
    });
  }

  function openFormModal({ title, description = '', fields = [], submitLabel = '保存', onSubmit }) {
    return new Promise((resolve) => {
      if (modalOpen) closeAppModal(null);
      const myEpoch = ++modalEpoch;
      modalOpen = true;
      activeModalClose = resolve;
      $('#app-modal-title').textContent = title || '编辑';
      $('#app-modal-dialog').classList.remove('wide');
      showModalError('');
      const body = $('#app-modal-body');
      body.replaceChildren();
      if (description) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = description;
        body.append(p);
      }
      const form = document.createElement('form');
      form.id = 'app-modal-form';
      form.style.display = 'flex';
      form.style.flexDirection = 'column';
      form.style.gap = '10px';
      const inputs = {};
      for (const f of fields) {
        const lbl = document.createElement('label');
        lbl.textContent = f.label || f.name;
        const inp = f.type === 'textarea' ? document.createElement('textarea') : document.createElement('input');
        if (f.type !== 'textarea') inp.type = f.type || 'text';
        else inp.rows = f.rows || 3;
        inp.value = f.value ?? '';
        if (f.placeholder) inp.placeholder = f.placeholder;
        if (f.min !== undefined) inp.min = String(f.min);
        if (f.max !== undefined) inp.max = String(f.max);
        if (f.step !== undefined) inp.step = String(f.step);
        if (f.maxLength) inp.maxLength = f.maxLength;
        if (f.required) inp.required = true;
        inputs[f.name] = inp;
        lbl.append(inp);
        form.append(lbl);
      }
      body.append(form);

      const foot = $('#app-modal-foot');
      foot.replaceChildren();
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'paper-btn ghost';
      cancelBtn.textContent = '取消';
      cancelBtn.addEventListener('click', () => closeAppModal(null, myEpoch));
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'paper-btn primary';
      saveBtn.textContent = submitLabel;

      let submitting = false;
      const submit = async () => {
        if (submitting || myEpoch !== modalEpoch || !modalOpen) return;
        const vals = {};
        for (const [k, el] of Object.entries(inputs)) vals[k] = el.value;
        submitting = true;
        saveBtn.disabled = true;
        showModalError('');
        try {
          await onSubmit(vals);
          if (myEpoch === modalEpoch && modalOpen) closeAppModal(vals, myEpoch);
        } catch (err) {
          if (myEpoch === modalEpoch && modalOpen) {
            showModalError(err?.message || String(err));
            saveBtn.disabled = false;
            submitting = false;
          }
        }
      };
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        submit();
      });
      saveBtn.addEventListener('click', submit);
      foot.append(cancelBtn, saveBtn);
      $('#app-modal').hidden = false;
      reportStageViewport(true);
      const firstInput = Object.values(inputs)[0];
      if (firstInput) firstInput.focus();
    });
  }

  let diagReqEpoch = 0;
  async function openDiagnosticsModal() {
    setMoreMenuOpen(false);
    if (modalOpen) closeAppModal(null);
    const myEpoch = ++modalEpoch;
    modalOpen = true;
    $('#app-modal-title').textContent = '一键系统体检（只读 · 不读取任何密钥明文）';
    $('#app-modal-dialog').classList.add('wide');
    showModalError('');
    const body = $('#app-modal-body');
    const foot = $('#app-modal-foot');
    body.innerHTML = '<div class="muted">正在只读检测本机游戏、端口、加密与存储健康状态…</div>';
    foot.replaceChildren();

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'paper-btn';
    refreshBtn.textContent = '重新体检';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'paper-btn primary';
    closeBtn.textContent = '我知道了';
    closeBtn.addEventListener('click', () => closeAppModal(null, myEpoch));

    const loadDiag = async () => {
      const myReq = ++diagReqEpoch;
      refreshBtn.disabled = true;
      showModalError('');
      try {
        const d = api?.runDiagnostics ? await api.runDiagnostics() : null;
        if (myEpoch !== modalEpoch || !modalOpen || myReq !== diagReqEpoch) return;
        if (!d) {
          body.innerHTML = '<div class="muted">当前壳层版本暂不支持一键体检。</div>';
          return;
        }
        const gamesList = Array.isArray(d.games) ? d.games : [];
        const adaptedGames = gamesList.filter((g) => resolveGameTier(g) === 'adapted');
        const communityGames = gamesList.filter((g) => resolveGameTier(g) === 'community');
        const readyCount = adaptedGames.filter((g) => g.detected && (g.modReady || g.windowOnly)).length;
        const brokenLibs = (Array.isArray(d.libraries) ? d.libraries : []).filter((l) => l.playbookError || l.weightsError);
        const sourceLabel =
          d.runtime?.source === 'update'
            ? `已验证签名包（当前序号 ${d.runtime?.serial ?? 0}）`
            : `随程序内置（历史最高序号 ${d.runtime?.highestSerial ?? 0}）`;

        body.innerHTML = `
          <div class="diag-grid">
            <div class="diag-card ${readyCount > 0 ? 'ok' : 'warn'}">
              <div class="diag-card-head">
                <span>游戏库与附属</span>
                <span class="status-chip ${readyCount === adaptedGames.length && adaptedGames.length > 0 ? 'ready' : 'warn'}">${readyCount}/${adaptedGames.length} 就绪</span>
              </div>
              <ul class="diag-list">
                <li>Steam 渠道：${d.steamAvailable ? '已识别可用' : '未检测到 Steam'}（共发现 ${gamesList.length} 款，含 ${communityGames.length} 款社区插件）</li>
                ${adaptedGames
                  .slice(0, 6)
                  .map(
                    (g) =>
                      `<li><strong>${escapeHtml(g.name)}</strong>：${
                        !g.detected ? '未检测到路径' : g.windowOnly ? '画框就绪' : g.modReady ? '已就绪' : '待装附属'
                      }${g.running ? '（运行中）' : ''}</li>`
                  )
                  .join('')}
              </ul>
            </div>

            <div class="diag-card ${d.ws?.listening ? 'ok' : 'err'}">
              <div class="diag-card-head">
                <span>游戏协议与 MCP</span>
                <span class="status-chip ${d.ws?.listening ? 'ready' : 'warn'}">${d.ws?.listening ? '监听正常' : '未监听'}</span>
              </div>
              <ul class="diag-list">
                <li>WS 通道：127.0.0.1:${escapeHtml(d.ws?.port ?? '-')}</li>
                <li>MCP 服务：${d.mcp?.running ? `已开启 (127.0.0.1:${escapeHtml(d.mcp.port)})` : '默认关闭'}</li>
                <li>运行环境：${d.isolatedMode ? '隔离验收目录（不触碰正式配置）' : '正式工作目录'}</li>
              </ul>
            </div>

            <div class="diag-card ${d.storage?.encryptionAvailable ? 'ok' : 'warn'}">
              <div class="diag-card-head">
                <span>密钥加密与数据安全</span>
                <span class="status-chip ${d.storage?.encryptionAvailable ? 'ready' : 'warn'}">${d.storage?.encryptionAvailable ? '加密可用' : '受限'}</span>
              </div>
              <ul class="diag-list">
                <li>系统加密引擎：${d.storage?.encryptionAvailable ? 'Windows DPAPI 正常' : '当前不可用'}</li>
                <li>API 密钥状态：${d.storage?.hasKey ? '已加密保存（绝不读取明文）' : '尚未保存密钥'}</li>
              </ul>
            </div>

            <div class="diag-card ${brokenLibs.length === 0 ? 'ok' : 'err'}">
              <div class="diag-card-head">
                <span>攻略本与权重库健康</span>
                <span class="status-chip ${brokenLibs.length === 0 ? 'ready' : 'warn'}">${brokenLibs.length === 0 ? '全部完好' : `${brokenLibs.length} 项异常`}</span>
              </div>
              <ul class="diag-list">
                ${
                  brokenLibs.length === 0
                    ? '<li>所有已检查游戏的攻略本与权重索引均完整可读。</li>'
                    : brokenLibs
                        .map((b) => {
                          const detail =
                            b.playbookError && b.weightsError
                              ? '攻略本与权重库均读取异常（已停写保护）'
                              : b.playbookError
                                ? '攻略本读取异常（已停写保护）'
                                : '权重库读取异常（已停写保护）';
                          return `<li><strong>${escapeHtml(b.gameId)}</strong>：${escapeHtml(detail)}</li>`;
                        })
                        .join('')
                }
              </ul>
            </div>

            <div class="diag-card ok">
              <div class="diag-card-head">
                <span>窗口与显示缩放</span>
                <span class="status-chip">${escapeHtml(d.window?.width ?? '-')}×${escapeHtml(d.window?.height ?? '-')}</span>
              </div>
              <ul class="diag-list">
                <li>当前屏幕 DPI 缩放：${Math.round(Number(d.window?.scaleFactor || 1) * 100)}%</li>
                <li>嵌框布局模式：${escapeHtml(state.dock?.layout || 'hub')}</li>
              </ul>
            </div>

            <div class="diag-card ok">
              <div class="diag-card-head">
                <span>内核与热更版本</span>
                <span class="status-chip">v${escapeHtml(d.runtime?.version || '1.0.0')}</span>
              </div>
              <ul class="diag-list">
                <li>壳层主程序：v${escapeHtml(state.bootMeta.appVersion || '1.0.0')} · Shell API v${escapeHtml(state.desk?.update?.shellApiVersion || 2)}</li>
                <li>当前运行来源：${escapeHtml(sourceLabel)}</li>
              </ul>
            </div>
          </div>
        `;
      } catch (err) {
        if (myEpoch !== modalEpoch || !modalOpen || myReq !== diagReqEpoch) return;
        showModalError('系统体检失败：' + (err?.message || String(err)));
      } finally {
        if (myEpoch === modalEpoch && modalOpen && myReq === diagReqEpoch) refreshBtn.disabled = false;
      }
    };

    refreshBtn.addEventListener('click', loadDiag);
    foot.append(refreshBtn, closeBtn);
    $('#app-modal').hidden = false;
    reportStageViewport(true);
    await loadDiag();
  }

  function syncInstallModalProgress() {
    if (!modalOpen || !activeInstallModal) return;
    const ip = state.installProgress;
    const slot = $('#modal-install-progress');
    if (!slot) return;
    if (!ip || !ip.gameId || ip.gameId !== activeInstallModal.gameId || (!ip.busy && !ip.message)) {
      slot.hidden = true;
      return;
    }
    const pct = Math.max(0, Math.min(100, Math.round(Number(ip.percent) || 0)));
    slot.hidden = false;
    slot.innerHTML = `
      <div class="install-progress-head">
        <span>${escapeHtml(ip.message || (ip.busy ? '正在执行…' : '处理完成'))}</span>
        <span>${pct}%</span>
      </div>
      <div class="install-progress-track">
        <div class="install-progress-fill"></div>
      </div>
    `;
    const fillEl = slot.querySelector('.install-progress-fill');
    if (fillEl) fillEl.style.width = `${pct}%`;
  }

  async function openInstallPlanModal(gameId, opts = {}) {
    const ai = Boolean(opts.ai);
    const restore = Boolean(opts.restore);
    const game = state.games.find((x) => x.id === gameId);
    const gameName = game?.name || gameId;

    if (modalOpen) closeAppModal(null);
    const myEpoch = ++modalEpoch;
    modalOpen = true;
    activeModalClose = () => {
      activeInstallModal = null;
    };
    activeInstallModal = { gameId, epoch: myEpoch };

    const modeTitle = restore
      ? `卸载并还原附属 · ${gameName}`
      : ai
        ? `AI 协助安装与排错 · ${gameName}`
        : `安装附属预览 · ${gameName}`;
    $('#app-modal-title').textContent = modeTitle;
    $('#app-modal-dialog').classList.add('wide');
    showModalError('');

    const body = $('#app-modal-body');
    const foot = $('#app-modal-foot');
    body.innerHTML = `<div class="muted">${
      restore
        ? '正在检查可还原的备份与模组文件清单…'
        : ai
          ? '正在结合游戏组件状态与上游说明，请大模型生成只读排错建议（不传路径/存档/密钥）…'
          : '正在检查游戏目录、存档备份位置与上游公开版本…'
    }</div>`;
    foot.replaceChildren();

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'paper-btn ghost';
    closeBtn.textContent = '合上预览';
    closeBtn.addEventListener('click', () => closeAppModal(null, myEpoch));
    foot.append(closeBtn);

    $('#app-modal').hidden = false;
    reportStageViewport(true);

    if (!api?.planInstall) {
      body.innerHTML = '<div class="store-error-banner"><strong>当前主程序暂不支持附属自动安装</strong>请升级至 v0.8.0 及以上完整便携版 EXE。</div>';
      return;
    }

    try {
      const res = await api.planInstall(gameId, ai, restore);
      if (myEpoch !== modalEpoch || !modalOpen) return;
      if (!res?.ok || !res.plan) {
        const errText = res?.error || '未能生成安装计划';
        body.innerHTML = `<div class="store-error-banner"><strong>未能生成${restore ? '还原' : '安装'}方案</strong>${escapeHtml(errText)}</div>`;
        foot.replaceChildren();
        if (!ai && !restore) {
          const tryAiBtn = document.createElement('button');
          tryAiBtn.type = 'button';
          tryAiBtn.className = 'paper-btn soft';
          tryAiBtn.textContent = '改用 AI 协助排查';
          tryAiBtn.addEventListener('click', () => openInstallPlanModal(gameId, { ai: true, restore: false }));
          foot.append(tryAiBtn);
        }
        if (game?.community?.url && api?.openModSource) {
          const srcBtn = document.createElement('button');
          srcBtn.type = 'button';
          srcBtn.className = 'paper-btn';
          srcBtn.textContent = '打开上游仓库';
          srcBtn.addEventListener('click', () => api.openModSource(gameId).catch((e) => showToast(e.message, 'error')));
          foot.append(srcBtn);
        }
        foot.append(closeBtn);
        return;
      }

      const plan = res.plan;
      const sources = Array.isArray(plan.sources) ? plan.sources.filter(Boolean) : [];
      const steps = Array.isArray(plan.steps) ? plan.steps.filter(Boolean) : [];
      const notes = Array.isArray(plan.notes) ? plan.notes.filter(Boolean) : [];
      const executable = Boolean(plan.executable && plan.id);

      $('#app-modal-title').textContent = plan.title || modeTitle;
      body.innerHTML = `
        <div class="install-plan-box">
          ${
            sources.length
              ? `<div class="install-plan-section">
                  <h4>公开上游来源（本软件不夹带第三方二进制，均按需安全拉取校验）</h4>
                  <ul class="install-source-list">${sources
                    .map((s) => {
                      const parts = String(s).split(/\s+SHA-256\s+/i);
                      if (parts.length === 2) {
                        return `<li><div class="src-url">${escapeHtml(parts[0])}</div><div class="src-sha">SHA-256: ${escapeHtml(parts[1])}</div></li>`;
                      }
                      return `<li><div class="src-url">${escapeHtml(s)}</div></li>`;
                    })
                    .join('')}</ul>
                </div>`
              : ''
          }
          <div class="install-plan-section">
            <h4>${executable ? '即将按序执行的透明步骤' : '参考部署步骤与排查建议（只读指南）'}</h4>
            <ol class="install-plan-list">${(steps.length ? steps : ['检查目标游戏目录并按上游说明部署附属文件。']).map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
          </div>
          <div class="install-plan-notes ${executable ? '' : 'readonly-note'}">
            ${
              notes.length
                ? notes.map((n) => `<div>• ${escapeHtml(n)}</div>`).join('')
                : `<div>• ${
                    executable
                      ? '执行前会自动校验作用目录白名单，并优先备份原文件与存档；随时可通过「卸载/还原」恢复。'
                      : 'AI 或社区说明仅提供只读参考，不会黑盒运行命令；可点击下方按钮打开官方公开仓库。'
                  }</div>`
            }
          </div>
          <div class="install-progress-strip" id="modal-install-progress" hidden></div>
        </div>
      `;
      syncInstallModalProgress();

      foot.replaceChildren();
      if (game?.community?.url && api?.openModSource) {
        const srcBtn = document.createElement('button');
        srcBtn.type = 'button';
        srcBtn.className = 'paper-btn ghost';
        srcBtn.textContent = '打开上游仓库';
        srcBtn.addEventListener('click', () => api.openModSource(gameId).catch((e) => showToast(e.message, 'error')));
        foot.append(srcBtn);
      }
      if (!ai && !restore && executable) {
        const aiHelpBtn = document.createElement('button');
        aiHelpBtn.type = 'button';
        aiHelpBtn.className = 'paper-btn soft';
        aiHelpBtn.textContent = '先听 AI 建议';
        aiHelpBtn.addEventListener('click', () => openInstallPlanModal(gameId, { ai: true, restore: false }));
        foot.append(aiHelpBtn);
      }

      if (executable && api?.executeInstall) {
        closeBtn.textContent = '取消';
        foot.append(closeBtn);
        const execBtn = document.createElement('button');
        execBtn.type = 'button';
        execBtn.className = restore ? 'paper-btn danger' : 'paper-btn primary';
        execBtn.textContent = restore ? '确认卸载并还原' : '确认并开始安装';
        let executing = false;
        let planConsumed = false;
        execBtn.addEventListener('click', async () => {
          if (executing || myEpoch !== modalEpoch || !modalOpen) return;
          if (planConsumed) {
            openInstallPlanModal(gameId, { ai, restore });
            return;
          }
          executing = true;
          planConsumed = true;
          execBtn.disabled = true;
          execBtn.classList.add('is-busy');
          execBtn.textContent = restore ? '正在还原…' : '正在安装…';
          closeBtn.disabled = true;
          showModalError('');
          try {
            const out = await api.executeInstall(plan.id);
            if (!out?.ok) throw new Error(out?.error || (restore ? '还原未完成' : '安装未完成'));
            playFx('chime');
            showToast(`${gameName} ${restore ? '附属已还原' : '附属已安装就绪'}！`);
            if (myEpoch === modalEpoch && modalOpen) closeAppModal(true, myEpoch);
          } catch (err) {
            playFx('alert');
            const errMsg = (restore ? '还原失败：' : '安装失败：') + (err?.message || String(err));
            if (myEpoch === modalEpoch && modalOpen) {
              executing = false;
              execBtn.disabled = false;
              execBtn.classList.remove('is-busy');
              execBtn.textContent = restore ? '重新检查并预览还原' : '重新检查并预览安装';
              closeBtn.disabled = false;
              showModalError(errMsg);
            } else {
              showToast(errMsg, 'error', 6500);
            }
          }
        });
        foot.append(execBtn);
      } else {
        closeBtn.className = 'paper-btn primary';
        closeBtn.textContent = '我知道了';
        foot.append(closeBtn);
      }
    } catch (err) {
      if (myEpoch !== modalEpoch || !modalOpen) return;
      showModalError('获取安装方案失败：' + (err?.message || String(err)));
    }
  }

  $('#btn-modal-close')?.addEventListener('click', () => closeAppModal(null));
  $('#app-modal')?.addEventListener('click', (e) => {
    if (e.target === $('#app-modal')) closeAppModal(null);
  });

  // ==================== 视图切换与预览流安全管理 ====================
  function stopPreviewStream() {
    previewEpoch += 1;
    previewInFlightSource = '';
    if (previewStream) {
      try {
        previewStream.getTracks().forEach((t) => t.stop());
      } catch {}
      previewStream = null;
    }
    const video = $('#preview-video');
    if (video) video.srcObject = null;
    activePreviewSource = '';
  }

  function setView(viewName) {
    const prev = state.view;
    state.view = viewName;
    setMoreMenuOpen(false);
    const isDeskView = viewName === 'games' || viewName === 'play';

    $('#deck-desk-shell').hidden = !isDeskView;
    $('#view-games').hidden = viewName !== 'games';
    $('#view-play').hidden = viewName !== 'play';
    ['studio', 'workshop', 'weights', 'playbook', 'settings', 'update'].forEach((id) => {
      const el = $('#view-' + id);
      if (el) el.hidden = id !== viewName;
    });

    // Update top printed nav active underlines
    $('#nav-games')?.classList.toggle('active', isDeskView);
    $('#nav-playbook')?.classList.toggle('active', viewName === 'playbook');
    for (const id of ['studio','workshop']) $('#nav-'+id).classList.toggle('active', viewName === id);
    creative.enter(viewName);
    $('#nav-more')?.classList.toggle('active', ['weights', 'settings', 'update'].includes(viewName));
    document.querySelectorAll('#more-menu .more-item[data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === viewName);
    });
    const searchWrap = $('#search-line-wrap');
    if (searchWrap) searchWrap.hidden = !isDeskView;

    if (prev === 'play' && viewName !== 'play') {
      failedPreviewSource = '';
      stopPreviewStream();
      if (curtainPreviewState) {
        clearCurtainPreview();
        renderLaunchCurtain();
      }
    }
    if (viewName === 'games') renderDesk(true);
    if (viewName === 'play') renderPlayView();
    if (viewName === 'weights') renderWeightsView(true);
    if (viewName === 'playbook') renderPlaybookView(true);
    if (viewName === 'settings' || viewName === 'update') renderSettingsAndUpdate();
    renderDeckEink();
    renderDeckControls();
    requestAnimationFrame(() => reportStageViewport(true));
  }

  async function syncPreviewVideo(forceRetry = false) {
    const video = $('#preview-video');
    const empty = $('#preview-empty');
    const emptyMsg = $('#preview-empty-msg');
    if (!video || !empty) return;
    const wantPreview = state.view === 'play' && state.dock?.layout === 'preview';
    const srcId = state.dock?.previewSourceId || '';

    if (!wantPreview || !srcId) {
      failedPreviewSource = '';
      stopPreviewStream();
      empty.hidden = !wantPreview;
      if (wantPreview && emptyMsg) emptyMsg.textContent = '未捕获到游戏窗口，请确认游戏已启动，或改为画框嵌入。';
      return;
    }
    if (forceRetry) failedPreviewSource = '';
    else if (failedPreviewSource === srcId) return;

    if (!forceRetry && activePreviewSource === srcId && previewStream) {
      const liveTracks = previewStream.getVideoTracks().filter((t) => t.readyState === 'live');
      if (liveTracks.length > 0) return;
    }
    if (!forceRetry && previewInFlightSource === srcId) return;

    stopPreviewStream();
    const myEpoch = ++previewEpoch;
    previewInFlightSource = srcId;
    const isStillValid = () =>
      myEpoch === previewEpoch &&
      state.view === 'play' &&
      state.dock?.layout === 'preview' &&
      (state.dock?.previewSourceId || '') === srcId;
    try {
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: srcId, maxFrameRate: 30 },
          },
        });
      } catch {
        if (!isStillValid()) {
          if (previewInFlightSource === srcId) previewInFlightSource = '';
          return;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      }
      if (!isStillValid()) {
        stream?.getTracks?.().forEach((t) => t.stop());
        if (previewInFlightSource === srcId) previewInFlightSource = '';
        return;
      }
      previewInFlightSource = '';
      failedPreviewSource = '';
      previewStream = stream;
      activePreviewSource = srcId;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener(
          'ended',
          () => {
            if (myEpoch !== previewEpoch) return;
            stopPreviewStream();
            failedPreviewSource = srcId;
            empty.hidden = false;
            if (emptyMsg) emptyMsg.textContent = '游戏窗口预览流已中断，可点击重试捕获或改为画框嵌入。';
          },
          { once: true }
        );
      }
      video.srcObject = stream;
      await video.play();
      if (!isStillValid()) {
        stopPreviewStream();
        return;
      }
      empty.hidden = true;
    } catch {
      if (myEpoch !== previewEpoch) return;
      stopPreviewStream();
      failedPreviewSource = srcId;
      empty.hidden = false;
      if (emptyMsg) emptyMsg.textContent = '画面捕获失败或播放被阻止，请点击重试或改为画框嵌入。';
    }
  }
  $('#btn-preview-retry')?.addEventListener('click', () => syncPreviewVideo(true));

  // ==================== 卡带机核心：ROM 卡带构建、真物理拖拽与磨砂铝前唇真遮挡 ====================
  function resolveGameTier(g) {
    if (g?.tier === 'adapted' || g?.tier === 'community' || g?.tier === 'other') return g.tier;
    if (g?.community?.url) return 'community';
    if (g?.builtin || ['sts2', 'balatro', 'inscryption', 'stardew', 'scorchpot'].includes(g?.id)) return 'adapted';
    if (String(g?.id || '').startsWith('steam-')) return 'other';
    return 'adapted';
  }

  function hasValidExe(g) {
    if (!g) return false;
    return g.exePath === undefined ? Boolean(g.detected) : Boolean(g.exePath);
  }

  function currentActiveGameId() {
    if (state.desk?.mock && state.desk?.connected) return 'mock-spire';
    if (state.launchProgress?.active && state.launchProgress?.gameId) return state.launchProgress.gameId;
    if (state.desk?.connected && state.desk?.gameId) return state.desk.gameId;
    if (state.dock?.layout === 'stage' && state.dock?.embedded) {
      const byLaunch = state.launchProgress?.gameId;
      if (byLaunch) return byLaunch;
      const title = String(state.dock?.targetTitle || '').toLowerCase();
      const matched = state.games.find((g) => g.windowHints?.some((h) => title.includes(String(h).toLowerCase())));
      if (matched) return matched.id;
    }
    return '';
  }

  function isDeckOccupied() {
    return Boolean(state.insertedCartId || currentActiveGameId());
  }

  function buildCartridgeEl(game, opts = {}) {
    const theme = cartThemeFor(game.id);
    const art = getCachedArt(game.id);
    const el = document.createElement('div');
    el.className = 'rom-cart';
    el.style.setProperty('--cart-color', theme.color);
    el.dataset.gameId = game.id;
    if (!opts.decorative) {
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `${game.name} 卡带`);
    }
    const dotClass = game.id === 'mock-spire'
      ? 'dot-ready'
      : game.windowOnly
        ? 'dot-frame'
        : game.modReady
          ? 'dot-ready'
          : game.detected
            ? 'dot-warn'
            : 'dot-muted';
    const cornerBadge = !opts.decorative && game.id !== 'mock-spire'
      ? !game.detected
        ? '<span class="sticker-badge-corner">未检测</span>'
        : game.windowOnly
          ? '<span class="sticker-badge-corner">仅画框</span>'
          : !game.modReady && game.canInstall
            ? '<span class="sticker-badge-corner warn">待装</span>'
            : ''
      : '';
    const artContent = art.cover
      ? `<img class="cart-cover" data-art-kind="cover" src="${art.cover}" alt="${escapeHtml(game.name)}" />`
      : art.icon
        ? `<img class="cart-cover-icon" data-art-kind="icon" src="${art.icon}" alt="${escapeHtml(game.name)}" />`
        : theme.svg;
    const artSig = art.cover ? 'cover' : art.icon ? 'icon' : 'svg';

    el.innerHTML = `
      <div class="rom-shoulders" aria-hidden="true"><span class="grip-ribs"></span><span class="grip-ribs"></span></div>
      <div class="rom-sticker">
        <div class="sticker-header">
          ${art.icon ? `<img class="cart-icon" data-art-kind="icon" src="${art.icon}" alt="" />` : ''}
          <span class="sticker-title" title="${escapeHtml(game.name)}">${escapeHtml(game.name)}</span>
          <span class="sticker-mark ${dotClass}"></span>
        </div>
        <div class="sticker-art" data-art-sig="${artSig}">${artContent}${cornerBadge}</div>
      </div>
      <div class="rom-arrow" aria-hidden="true"></div>
    `;
    return el;
  }

  function currentSinkY() {
    return window.innerWidth <= 1040 ? 81 : 96;
  }

  function mountDockedCartridge(gameObj, animate = true) {
    const holder = $('#docked-cart-holder');
    if (!holder || !gameObj) return;
    clearTimeout(dockAnimTimer);
    state.insertedCartId = gameObj.id;
    state.selectedCartId = gameObj.id;
    dockedMountedId = gameObj.id;
    holder.replaceChildren(buildCartridgeEl(gameObj, { decorative: true }));
    const sinkY = currentSinkY();
    holder.style.opacity = '1';
    const shouldAnimate = animate && !prefersReducedMotion() && !state.isSelfCheck;

    if (shouldAnimate) {
      // 90ms straighten right over slot mouth -> 180ms slide down behind frosted aluminum lip with 2px overshoot bounce!
      holder.style.transition = 'transform 90ms var(--ease-out)';
      holder.style.transform = 'translateY(-4px) rotate(0deg)';
      holder.getBoundingClientRect();
      dockAnimTimer = setTimeout(() => {
        holder.style.transition = 'transform 180ms cubic-bezier(0.22, 1.15, 0.36, 1)';
        holder.style.transform = `translateY(${sinkY}px)`;
        playFx('insert');
      }, 90);
    } else {
      holder.style.transition = 'none';
      holder.style.transform = `translateY(${sinkY}px)`;
    }
    $('#deck-machine')?.classList.remove('door-open');
    renderDesk(true);
    renderDeckEink();
    renderDeckControls();
  }

  function ejectCartridgeVisual(animate = true) {
    const holder = $('#docked-cart-holder');
    clearTimeout(dockAnimTimer);
    if (!state.insertedCartId && !dockedMountedId) return;
    state.insertedCartId = null;
    dockedMountedId = '';
    if (holder) {
      if (animate && !prefersReducedMotion() && !state.isSelfCheck) {
        holder.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms';
        holder.style.transform = 'translateY(-10px)';
        holder.style.opacity = '0';
        playFx('eject');
        dockAnimTimer = setTimeout(() => {
          if (!state.insertedCartId && !dockedMountedId) holder.replaceChildren();
        }, 210);
      } else {
        holder.style.transition = 'none';
        holder.style.transform = 'translateY(0px)';
        holder.style.opacity = '0';
        holder.replaceChildren();
      }
    }
    renderDesk(true);
    renderDeckEink();
    renderDeckControls();
  }

  function syncDockedCartridgeFromShell() {
    if (ejectingInFlight) return;
    const liveId = currentActiveGameId();
    if (liveId) {
      if (dockedMountedId !== liveId) {
        const g =
          liveId === 'mock-spire'
            ? { id: 'mock-spire', name: '模拟牌桌', modReady: true, detected: true }
            : state.games.find((x) => x.id === liveId) || { id: liveId, name: state.desk?.gameDisplayName || liveId, modReady: true, detected: true };
        mountDockedCartridge(g, false);
      } else {
        const holder = $('#docked-cart-holder');
        if (holder && holder.style.opacity === '1') {
          holder.style.transform = `translateY(${currentSinkY()}px)`;
        }
      }
    } else if (state.insertedCartId && !state.launchProgress?.active) {
      ejectCartridgeVisual(false);
    }
  }

  function restoreDraggedHomeSlot(gameId) {
    if (!gameId) return;
    const homeSlot = $('#home-slot-' + gameId);
    if (homeSlot) {
      homeSlot.classList.remove('vacant');
      homeSlot.querySelector('.rom-cart')?.classList.remove('dragging-source');
    }
  }

  function syncCartSelectionClasses() {
    document.querySelectorAll('#cart-grid .rom-cart').forEach((el) => {
      el.classList.toggle('selected', Boolean(state.selectedCartId && el.dataset.gameId === state.selectedCartId && !state.insertedCartId));
    });
  }

  async function insertAndLaunchGame(gameId, animate = true) {
    const g = state.games.find((x) => x.id === gameId);
    if (!g) {
      restoreDraggedHomeSlot(gameId);
      return;
    }
    if (resolveGameTier(g) === 'community') {
      restoreDraggedHomeSlot(g.id);
      await openInstallPlanModal(g.id, { ai: false, restore: false });
      return;
    }
    if (!hasValidExe(g)) {
      restoreDraggedHomeSlot(g.id);
      showToast(`请先为《${g.name}》绑定主程序 .exe，再插卡开机`, 'warn');
      await runAction(null, async () => {
        const res = await api?.bindGamePath?.(g.id);
        if (res?.ok) {
          invalidateGameArt(g.id);
          renderDesk(true);
        }
      });
      return;
    }
    if (!g.modReady && g.canInstall && !g.windowOnly) {
      restoreDraggedHomeSlot(g.id);
      await openInstallPlanModal(g.id, { ai: false, restore: false });
      return;
    }
    clearCurtainPreview();
    mountDockedCartridge(g, animate);
    setView('play');
    const alreadyLiveAndEmbedded =
      state.desk?.connected && state.desk?.gameId === g.id && state.dock?.layout === 'stage' && state.dock?.embedded;
    if (alreadyLiveAndEmbedded) return;
    try {
      await api?.launchGame?.(g.id);
    } catch (err) {
      showToast(err?.message || String(err), 'error', 6500);
      if (!state.launchProgress?.active && !state.desk?.connected) {
        ejectCartridgeVisual(false);
        setView('games');
      }
    }
  }

  function isOverSlot(cartLeft, cartTop, cartW, cartH, wasOpen) {
    const slotEl = $('#slot-target');
    if (!slotEl) return false;
    const slotRect = slotEl.getBoundingClientRect();
    const cartBottomMidX = cartLeft + cartW / 2;
    const cartBottomY = cartTop + cartH;
    const slotMidX = slotRect.left + slotRect.width / 2;
    const slotMidY = slotRect.top + slotRect.height / 2;
    const padX = slotRect.width / 2 + (wasOpen ? 10 : 0);
    const padY = 34 + (wasOpen ? 10 : 0);
    return Math.abs(cartBottomMidX - slotMidX) <= padX && Math.abs(cartBottomY - slotMidY) <= padY;
  }

  function cancelActiveDrag() {
    if (!dragging) return;
    const d = dragging;
    dragging = null;
    swallowClickUntil = performance.now() + 260;
    if (d.clone) d.clone.remove();
    $('#deck-machine')?.classList.remove('door-open');
    restoreDraggedHomeSlot(d.game.id);
    if (d.el) d.el.classList.remove('dragging-source');
  }

  function handleDragPointerMove(e) {
    const d = dragging;
    if (!d || d.pointerId !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
    if (!d.lifted && dist >= 6) {
      d.lifted = true;
      $('#home-slot-' + d.game.id)?.classList.add('vacant');
      d.el.classList.add('dragging-source');
      const cloneWrap = document.createElement('div');
      cloneWrap.className = 'drag-clone';
      cloneWrap.appendChild(buildCartridgeEl(d.game, { decorative: true }));
      $('#drag-layer').appendChild(cloneWrap);
      d.clone = cloneWrap;
    }
    if (!d.lifted || !d.clone) return;
    const left = e.clientX - d.offsetX;
    const top = e.clientY - d.offsetY;
    const vx = e.clientX - d.lastX;
    d.lastX = e.clientX;
    const tilt = Math.max(-2, Math.min(2, vx * 0.25));
    d.clone.style.transform = `translate3d(${left}px, ${top}px, 0) scale(1.025) rotate(${tilt.toFixed(2)}deg)`;

    const over = isOverSlot(left, top, d.width, d.height, d.doorOpen);
    d.doorOpen = over;
    $('#deck-machine')?.classList.toggle('door-open', over);
  }

  function handleDragPointerFinish(e, canceled) {
    const d = dragging;
    if (!d || d.pointerId !== e.pointerId) return;
    dragging = null;
    $('#deck-machine')?.classList.remove('door-open');
    if (d.lifted && d.clone) {
      const left = e.clientX - d.offsetX;
      const top = e.clientY - d.offsetY;
      const hit = !canceled && isOverSlot(left, top, d.width, d.height, d.doorOpen);
      d.clone.remove();
      swallowClickUntil = performance.now() + 220;
      if (hit) {
        void insertAndLaunchGame(d.game.id, true);
      } else {
        restoreDraggedHomeSlot(d.game.id);
        d.el.classList.remove('dragging-source');
      }
    }
  }

  window.addEventListener('pointermove', handleDragPointerMove);
  window.addEventListener('pointerup', (e) => handleDragPointerFinish(e, false));
  window.addEventListener('pointercancel', (e) => handleDragPointerFinish(e, true));

  function bindCartridgeEvents(cartEl, game) {
    cartEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || isDeckOccupied()) return;
      e.preventDefault();
      try {
        cartEl.setPointerCapture(e.pointerId);
      } catch {}
      const rect = cartEl.getBoundingClientRect();
      dragging = {
        game,
        el: cartEl,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
        lifted: false,
        clone: null,
        doorOpen: false,
        lastX: e.clientX,
      };
    });

    cartEl.addEventListener('click', () => {
      if (performance.now() < swallowClickUntil || isDeckOccupied()) return;
      state.selectedCartId = game.id;
      syncCartSelectionClasses();
      renderDeckEink();
      renderDeckControls();
    });
    cartEl.addEventListener('dblclick', () => {
      if (isDeckOccupied()) return;
      void insertAndLaunchGame(game.id, true);
    });
    cartEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !isDeckOccupied()) {
        e.preventDefault();
        void insertAndLaunchGame(game.id, true);
      }
    });
  }

  window.addEventListener('blur', cancelActiveDrag);

  // ==================== 渲染：顶栏、左桌卡带、底栏木抽屉 ====================
  function applyUiPrefsToDom() {
    document.body.classList.toggle('reduce-motion', Boolean(state.uiPrefs.reduceMotion));
    const animCb = $('#pref-animations');
    const rmCb = $('#pref-reduce-motion');
    const sndCb = $('#pref-sound');
    if (animCb && document.activeElement !== animCb) animCb.checked = state.uiPrefs.animationsEnabled !== false;
    if (rmCb && document.activeElement !== rmCb) rmCb.checked = Boolean(state.uiPrefs.reduceMotion);
    if (sndCb && document.activeElement !== sndCb) sndCb.checked = Boolean(state.uiPrefs.soundEnabled);
  }

  function renderTop() {
    const isDock = state.dock?.layout === 'dock';
    document.body.classList.toggle('layout-dock', isDock);
    if (isDock && state.view !== 'play') setView('play');
    const ver = state.desk?.update?.runtimeVersion || state.bootMeta?.appVersion || '1.0.0';
    const eyebrow = $('#eyebrow');
    if (eyebrow) eyebrow.textContent = `v${ver}`;
    $('#btn-dock-top')?.classList.toggle('active', Boolean(state.dock?.alwaysOnTop));
  }

  function renderDesk(force = false) {
    const lp = state.launchProgress;
    const lpDismissed = isLaunchDismissed(lp);
    const lpVisible = Boolean(lp && lp.phase && lp.phase !== 'idle' && !lpDismissed);
    const banner = $('#launch-banner');
    const bannerText = $('#launch-banner-text');
    const text = lpVisible
      ? `${lp.gameName ? `《${lp.gameName}》` : ''}${lp.message || ''}${lp.hint ? ` · ${lp.hint}` : ''}`
      : state.launchStatus;
    if (banner && text && state.view === 'games') {
      banner.hidden = false;
      if (bannerText) bannerText.textContent = text;
      const bCancel = $('#btn-banner-cancel');
      const bRetry = $('#btn-banner-retry');
      const bDismiss = $('#btn-banner-dismiss');
      if (bCancel) bCancel.hidden = !(lpVisible && lp.active);
      if (bRetry) bRetry.hidden = !(lpVisible && lp.phase === 'error' && lp.canRetry && lp.gameId);
      if (bDismiss) bDismiss.hidden = !(lpVisible && !lp.active);
    } else if (banner) {
      banner.hidden = true;
    }

    const searchQuery = String(state.gamesSearch || '').trim().toLowerCase();
    const clearBtn = $('#btn-clear-search');
    if (clearBtn) clearBtn.hidden = !searchQuery;

    const normalized = state.games.map((g) => ({ ...g, _tier: resolveGameTier(g) }));
    const matchesSearch = (g) => {
      if (!searchQuery) return true;
      const hay = `${g.name || ''} ${g.englishName || ''} ${g.id || ''} ${g.steamAppId || ''} ${g.community?.name || ''} ${g.modNote || ''}`.toLowerCase();
      return hay.includes(searchQuery);
    };

    const adaptedList = normalized.filter((g) => g._tier === 'adapted').filter(matchesSearch);
    const communityList = normalized.filter((g) => g._tier === 'community').filter(matchesSearch);
    const otherAll = normalized.filter((g) => g._tier === 'other');
    const otherFiltered = otherAll.filter(matchesSearch);

    // Fetch real local game art on-demand for visible desktop cartridges & community sleeves
    for (const g of adaptedList) ensureGameArt(g);
    for (const g of communityList) ensureGameArt(g);

    // Bottom wood drawer handle count & drawer visibility
    const drawerBar = $('#desk-drawer-bar');
    const drawerLbl = $('#drawer-handle-label');
    if (drawerBar && drawerLbl) {
      drawerBar.hidden = otherAll.length === 0;
      drawerLbl.textContent = searchQuery
        ? `其他游戏 ${otherFiltered.length}/${otherAll.length}`
        : `其他游戏 ${otherAll.length}`;
    }

    const drawerOpen = Boolean((state.otherDrawerOpen || (searchQuery && otherFiltered.length > 0 && adaptedList.length === 0 && communityList.length === 0)) && otherFiltered.length > 0);
    const drawerEl = $('#other-games-drawer');
    if (drawerEl) drawerEl.hidden = !drawerOpen;
    $('#btn-drawer')?.setAttribute('aria-expanded', String(drawerOpen));
    if (drawerOpen) {
      for (const g of otherFiltered) ensureGameArt(g);
      const otherSig = JSON.stringify(otherFiltered.map((g) => [g.id, g.name, g.exePath, g.installDir, g.steamAppId]));
      if (force || otherSig !== renderSigs.otherDrawer) {
        renderSigs.otherDrawer = otherSig;
        const listEl = $('#other-games-list');
        if (listEl) {
          listEl.innerHTML = otherFiltered
            .map((g) => {
              const hasExe = hasValidExe(g);
              const art = getCachedArt(g.id);
              const pathText = g.exePath || (g.installDir ? `${g.installDir}（点下方绑定 .exe）` : '点击绑定主程序 .exe');
              return `
                <div class="other-steam-row" data-game-id="${escapeHtml(g.id)}">
                  <div class="other-steam-row-head">
                    ${art.icon ? `<img class="cart-icon" data-art-kind="icon" src="${art.icon}" alt="" />` : ''}
                    <span class="other-steam-name">${escapeHtml(g.name)}</span>
                    ${g.steamAppId ? `<span class="status-chip">App ${escapeHtml(g.steamAppId)}</span>` : ''}
                  </div>
                  <div class="game-path" title="${escapeHtml(pathText)}">${escapeHtml(pathText)}</div>
                  <div class="other-steam-actions">
                    ${
                      hasExe
                        ? `<button type="button" class="paper-btn small primary" data-other-op="launch" data-game="${escapeHtml(g.id)}">画框启动</button>
                           <button type="button" class="paper-btn small ghost" data-other-op="bind" data-game="${escapeHtml(g.id)}">换路径</button>`
                        : `<button type="button" class="paper-btn small soft" data-other-op="bind" data-game="${escapeHtml(g.id)}">绑定 .exe 启用画框</button>`
                    }
                  </div>
                </div>`;
            })
            .join('');
        }
      }
    }

    if (!force && state.view !== 'games') return;

    const deskSig = JSON.stringify({
      inserted: state.insertedCartId,
      searchQuery,
      adapted: adaptedList.map((g) => [g.id, g.name, g.detected, g.modReady, g.canInstall, g.canRestore, g.windowOnly, g.running, g.exePath]),
      community: communityList.map((g) => [g.id, g.name, g.canInstall, g.canRestore, g.community?.name]),
    });
    if (!force && deskSig === renderSigs.desk) {
      syncCartSelectionClasses();
      return;
    }
    renderSigs.desk = deskSig;

    const grid = $('#cart-grid');
    if (!grid) return;
    grid.replaceChildren();

    if (!adaptedList.length && !communityList.length) {
      const msg = document.createElement('div');
      msg.className = 'cart-empty-msg';
      msg.textContent = searchQuery
        ? `没有找到匹配「${searchQuery}」的卡带或社区插件，清空搜索或打开底部抽屉看看。`
        : '暂未扫描到已安装游戏，可以点顶栏「更多 → 重新扫描」或「+ 绑定自定义游戏」。';
      grid.append(msg);
      return;
    }

    for (const g of adaptedList) {
      const slot = document.createElement('div');
      slot.className = 'cart-slot-home';
      slot.id = 'home-slot-' + g.id;
      slot.innerHTML = '<div class="cart-slot-ghost"></div>';
      const cart = buildCartridgeEl(g);
      if (state.selectedCartId === g.id && !state.insertedCartId) cart.classList.add('selected');
      if (state.insertedCartId === g.id) {
        slot.classList.add('vacant');
        cart.classList.add('dragging-source');
      }
      bindCartridgeEvents(cart, g);
      slot.append(cart);
      grid.append(slot);
    }

    for (const g of communityList) {
      const slot = document.createElement('div');
      slot.className = 'cart-slot-home';
      const art = getCachedArt(g.id);
      const repoShort = (g.community?.name || '').split('/').pop() || '社区插件';
      const sleeve = document.createElement('div');
      sleeve.className = 'kraft-sleeve';
      sleeve.dataset.gameId = g.id;
      sleeve.tabIndex = 0;
      sleeve.setAttribute('role', 'button');
      sleeve.setAttribute('aria-label', `${g.name} 社区插件牛皮纸套，点开看安装预览`);
      sleeve.innerHTML = `
        <div class="kraft-peek"></div>
        <div class="kraft-tag">
          <div class="kraft-tag-kicker">社区 · 待装</div>
          <div class="kraft-tag-row">
            ${art.icon ? `<img class="cart-icon" data-art-kind="icon" src="${art.icon}" alt="" />` : ''}
            <span class="kraft-tag-name" title="${escapeHtml(g.name)}">${escapeHtml(g.name)}</span>
          </div>
          <span class="kraft-tag-sub">${escapeHtml(repoShort)}</span>
        </div>
        <div class="kraft-stamp">点开看安装预览 ↗</div>
      `;
      const openPreview = () => {
        void openInstallPlanModal(g.id, { ai: false, restore: false });
      };
      sleeve.addEventListener('click', openPreview);
      sleeve.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPreview();
        }
      });
      slot.append(sleeve);
      grid.append(slot);
    }
  }

  // ==================== 渲染：右侧实体插卡机（语义墨水屏 + 机械拨杆 + 退带/急停） ====================
  function syncEinkHeaderIcon() {
    const iconEl = $('#eink-game-icon');
    if (!iconEl) return;
    const gid = currentActiveGameId() || state.insertedCartId || state.selectedCartId || '';
    const art = getCachedArt(gid);
    if (gid && gid !== 'mock-spire' && art.icon) {
      if (iconEl.src !== art.icon) iconEl.src = art.icon;
      iconEl.hidden = false;
    } else {
      iconEl.hidden = true;
    }
  }

  function renderDeckEink() {
    const d = state.desk;
    const lp = state.launchProgress;
    const isMock = Boolean(d?.mock && d?.connected);
    const isStageEmbedded = Boolean(state.dock?.layout === 'stage' && state.dock?.embedded);
    const activeId = currentActiveGameId();
    const activeGame = activeId && activeId !== 'mock-spire' ? state.games.find((g) => g.id === activeId) : null;
    const selectedGame = state.selectedCartId ? state.games.find((g) => g.id === state.selectedCartId) : null;
    const primaryText = d?.force?.state || (d?.context?.length ? d.context[d.context.length - 1] : '');
    const isWindowOnlyLive = Boolean(activeGame?.windowOnly && !d?.connected && (isStageEmbedded || lp?.phase === 'ready' || lp?.active));
    const isStardewMenu = Boolean(
      d?.connected &&
      d?.gameId === 'stardew' &&
      (!d.actions || d.actions.length === 0) &&
      (/JunimoBridge\s*已连接/.test(primaryText) || !primaryText)
    );

    const pilotDot = $('#pilot-dot');
    const pilotLabel = $('#pilot-label');
    const kLeft = $('#eink-kicker-left');
    const verEl = $('#state-ver');
    const headline = $('#headline');
    const liveMeta = $('#eink-live-meta');
    const runRow = $('#run-pill-row');
    const vitalsEl = $('#vitals');
    const hintEl = $('#hint');
    const mutEl = $('#mutation-alert');
    const selLinks = $('#eink-selected-links');
    const oracleCard = $('#oracle-card');
    const receiptSec = $('#receipt-section');
    const footLeft = $('#eink-foot-left');
    const footBtn = $('#eink-foot-btn');

    if (verEl) verEl.textContent = d && d.game ? `v${d.stateVersion}` : `v${state.desk?.update?.runtimeVersion || '1.0'}`;
    syncEinkHeaderIcon();

    // Reset default visibility
    liveMeta.hidden = true;
    runRow.hidden = true;
    vitalsEl.hidden = true;
    mutEl.hidden = true;
    selLinks.hidden = true;
    oracleCard.hidden = true;
    receiptSec.hidden = true;
    footBtn.hidden = true;
    footBtn.dataset.footAction = '';

    // 1. Active Launch in progress
    if (lp?.active && !d?.connected) {
      pilotDot.className = 'pilot-dot paused';
      pilotLabel.textContent = '启动中';
      kLeft.textContent = `${lp.gameName || '卡带'} · 插槽启动`;
      headline.textContent = lp.message || '正在启动游戏…';
      hintEl.textContent = lp.hint || '正在同步窗口与神经协议通道，可随时按左下键取消等待。';
      footLeft.textContent = `步骤 ${Math.min(5, (lp.stepIndex || 0) + 1)}/5`;
      return;
    }

    // 2. Window-only game embedded (Feed the Scorchpot)
    if (isWindowOnlyLive) {
      pilotDot.className = 'pilot-dot';
      pilotLabel.textContent = '只嵌画面';
      kLeft.textContent = `${activeGame.name} · 专属画框`;
      headline.textContent = '只嵌画面 · 专属画框';
      hintEl.textContent = '仅在左侧原位嵌框游玩，不读局面、不发动作；模式拨杆已锁定。';
      footLeft.textContent = '不读局面 · 不发动作';
      return;
    }

    // 3. Stardew Valley Main Menu (guard saves cleanly!)
    if (isStardewMenu) {
      pilotDot.className = 'pilot-dot paused';
      pilotLabel.textContent = d.paused ? '中枢已暂停' : '主菜单护档';
      kLeft.textContent = '星露谷物语 · 主菜单';
      headline.textContent = d.paused ? '已连接，等你载入农场\n中枢已暂停' : '已连接，等你载入农场';
      hintEl.textContent = '主菜单只读护档，绝不代点存档；进入农场后再开放状态读取与受限转向。';
      footLeft.textContent = '退带将断开中枢、保留游戏窗';
      if (d.paused) {
        footBtn.hidden = false;
        footBtn.textContent = '恢复中枢';
        footBtn.dataset.footAction = 'resume';
      }
      return;
    }

    // 4. Connected Live or Mock Combat Game
    if (d?.connected && d?.game) {
      pilotDot.className = d.paused ? 'pilot-dot paused' : 'pilot-dot ready';
      pilotLabel.textContent = d.paused ? '中枢已暂停' : isMock ? '模拟打孔' : '已握手运行';
      kLeft.textContent = `${d.gameDisplayName || d.game}${isMock ? ' · 离线模拟' : ' · 已插槽'}`;
      liveMeta.hidden = false;
      oracleCard.hidden = false;
      receiptSec.hidden = false;

      const done = isMock && d.accepted >= 80;
      headline.textContent = d.paused
        ? '已盖下急停印'
        : done
          ? `完赛 · ${d.accepted} 次落子`
          : d.pending
            ? '等待游戏回执…'
            : d.busy
              ? '正在斟酌这一手…'
              : d.proposal
                ? state.mode === 'semi'
                  ? '建议已落纸，等你确认'
                  : '军师已递上建议'
                : '同步局势中…';

      $('#scene-summary').textContent = summarizeSceneCn(primaryText, d.actions);
      $('#token-badge').textContent = state.savingsPercent < 0 ? `多用 ${Math.abs(state.savingsPercent)}%` : `省 ${state.savingsPercent}%`;
      $('#call-stats').textContent = `模型 ${d.llmCalls || 0} · 省 ${d.planHits || 0}`;

      // Run lifecycle pill
      if (d.run) {
        runRow.hidden = false;
        const r = d.run;
        const rCls = r.status === 'ended' ? (r.outcome === 'win' ? 'win' : r.outcome === 'abandoned' ? 'abandoned' : 'loss') : r.status === 'active' ? 'active' : 'lobby';
        const rPrefix =
          r.status === 'active'
            ? `第 ${Math.max(1, Number(r.runIndex) || 1)} 局`
            : r.status === 'ended'
              ? r.outcome === 'win'
                ? '已通关'
                : r.outcome === 'abandoned'
                  ? '中途放弃'
                  : '未过关'
              : '未开局';
        runRow.innerHTML = `<span class="run-pill ${escapeHtml(rCls)}">${escapeHtml(rPrefix)}</span><span class="run-stage-text">${escapeHtml(r.stageLabel || '')}</span>`;
      }

      // Vitals
      const chips = extractVitalsCn(primaryText);
      if (chips.length) {
        vitalsEl.hidden = false;
        vitalsEl.innerHTML = chips.map((c) => `<span class="vital-chip ${escapeHtml(c.cls)}">${escapeHtml(c.text)}</span>`).join('');
      }

      hintEl.textContent =
        d.error ||
        `已接受 ${d.accepted} 次 · 拒绝 ${d.rejected} 次 · 估算 ${d.stats?.compressedInputTokens || 0} Token`;

      if (d.mutationNotice) {
        mutEl.hidden = false;
        mutEl.textContent = '⚡ ' + d.mutationNotice;
        if (d.mutationNotice !== lastMutationNotice) {
          lastMutationNotice = d.mutationNotice;
          playFx('alert');
        }
      } else {
        lastMutationNotice = '';
      }

      const cfgProvider = d.update?.config?.provider || 'openai';
      const brainText = isMock ? '固定策略' : d.externalBrain ? 'MCP 接管' : cfgProvider === 'ollama' ? 'Ollama' : d.update?.config?.model || 'API';
      $('#brain-pill').textContent = brainText;
      oracleCard.classList.toggle('thinking', Boolean(d.busy && !d.paused));

      // Weight guidance chips
      const wgEl = $('#rail-weight-chips');
      const matchedWeights = d.weightGuidance?.matched || [];
      if (matchedWeights.length) {
        wgEl.hidden = false;
        wgEl.innerHTML = matchedWeights
          .slice(0, 4)
          .map((w) => `<span class="weight-chip ${w.belowSkipThreshold ? 'low' : ''}">${escapeHtml(w.card)} ${escapeHtml(w.tier)}/${escapeHtml(w.score)}</span>`)
          .join('');
      } else {
        wgEl.hidden = true;
      }

      // Proposal & punched paper-tape steps (strictly deterministic from actionName + data!)
      const panel = $('#proposal-panel');
      const stepsEl = $('#plan-steps');
      const controls = $('#proposal-controls');
      const confirmBtn = $('#btn-confirm');
      const confirmAllBtn = $('#btn-confirm-all');
      const p = d.proposal;
      confirmBtn.dataset.id = p?.proposalId || '';

      if (!p) {
        panel.className = 'proposal-empty';
        if (d.pending) {
          const pendingLabel = translateActionCn(d.pending.name, d.pending.data, primaryText);
          panel.textContent = `已派发「${pendingLabel}」，等待游戏回执…`;
        } else if (d.externalBrain && !d.paused) {
          panel.textContent = '等待外部 MCP 助手提交这一手提案…';
        } else {
          panel.textContent = '解除暂停后，纯中文招式与理由会印在这里。';
        }
        stepsEl.hidden = true;
        controls.hidden = true;
      } else {
        if (p.proposalId && p.proposalId !== lastProposalId) {
          lastProposalId = p.proposalId;
          playFx('card');
        }
        const stale = p.stateVersion !== d.stateVersion;
        const moveLabel = translateActionCn(p.actionName, p.data, primaryText);
        const steps = Array.isArray(p.steps) && p.steps.length > 0 ? p.steps : [];
        panel.className = 'proposal-card';
        panel.innerHTML = `
          <div class="proposal-title">
            <span>${escapeHtml(moveLabel)}</span>
            <span class="ver-stamp-ink">${steps.length > 1 ? `整回合 ${steps.length} 步` : `v${escapeHtml(p.stateVersion)}`}${stale ? ' · 过期' : ''}</span>
          </div>
          <div class="proposal-reason">${escapeHtml(p.reasoning || '按当前局势给出的建议')}</div>
        `;
        if (steps.length > 1) {
          stepsEl.hidden = false;
          stepsEl.innerHTML = steps
            .map((s, idx) => {
              const label = translateActionCn(s.actionName, s.data, primaryText);
              return `<li class="${idx === 0 ? 'current' : ''}"><span class="paper-hole">${idx === 0 ? '●' : ''}</span><span>${escapeHtml(label)}</span></li>`;
            })
            .join('');
        } else {
          stepsEl.hidden = true;
        }
        const showConfirm = state.mode === 'semi' && !state.paused;
        controls.hidden = !showConfirm;
        if (confirmBtn.dataset.busy !== '1') confirmBtn.disabled = stale;
        confirmBtn.textContent = steps.length > 1 ? '只出第一步' : '落子确认';
        confirmAllBtn.hidden = steps.length <= 1;
        if (confirmAllBtn.dataset.busy !== '1') confirmAllBtn.disabled = stale;
        confirmAllBtn.textContent = `确认整套 (${steps.length}步)`;
      }

      $('#leave').hidden = false;
      $('#suggest').hidden = isMock || d.paused || d.busy || !!d.pending || state.mode === 'auto' || d.externalBrain;
      $('#btn-quick-reflect').hidden = false;

      footLeft.textContent = '退带将断开中枢、保留游戏窗';
      if (d.paused) {
        footBtn.hidden = false;
        footBtn.textContent = '恢复中枢';
        footBtn.dataset.footAction = 'resume';
      }
      return;
    }

    // 5. Empty deck with a selected cartridge
    pilotDot.className = 'pilot-dot';
    pilotLabel.textContent = '空槽待机';
    if (selectedGame) {
      const hasExe = hasValidExe(selectedGame);
      const needsMod = Boolean(selectedGame.canInstall && !selectedGame.modReady && !selectedGame.windowOnly);
      kLeft.textContent = selectedGame.windowOnly ? '专属画框伴侣' : selectedGame.modReady ? '已选中 · 就绪' : '已选中卡带';
      headline.textContent = needsMod ? `${selectedGame.name} · 待装附属` : `${selectedGame.name} · 开机`;
      hintEl.textContent = selectedGame.modNote || (hasExe ? '按下方开机键直接滑入铝槽，也可以拖到机顶槽口插进去。' : '尚未绑定 .exe 主程序，先绑定路径即可插卡。');

      const links = [];
      if (selectedGame.canInstall && !selectedGame.canRestore) {
        links.push(`<button type="button" class="eink-inline-btn" data-sel-act="install" data-game="${escapeHtml(selectedGame.id)}">${needsMod ? '一键安装附属' : '补全附属'}</button>`);
      }
      if (selectedGame.canRestore) {
        links.push(`<button type="button" class="eink-inline-btn warn-link" data-sel-act="restore" data-game="${escapeHtml(selectedGame.id)}">卸载/还原</button>`);
      }
      if (!selectedGame.windowOnly && (selectedGame.canInstall || selectedGame.community)) {
        links.push(`<button type="button" class="eink-inline-btn" data-sel-act="install-ai" data-game="${escapeHtml(selectedGame.id)}">AI 协助</button>`);
      }
      links.push(`<button type="button" class="eink-inline-btn" data-sel-act="bind" data-game="${escapeHtml(selectedGame.id)}">绑定路径</button>`);
      links.push(`<button type="button" class="eink-inline-btn" data-sel-act="pb" data-game="${escapeHtml(selectedGame.id)}">攻略(${escapeHtml(state.playbookCounts[selectedGame.id] || 0)})</button>`);
      links.push(`<button type="button" class="eink-inline-btn" data-sel-act="weights" data-game="${escapeHtml(selectedGame.id)}">权重(${escapeHtml(state.weightCounts[selectedGame.id] || 0)})</button>`);
      if (selectedGame.community?.url) {
        links.push(`<button type="button" class="eink-inline-btn" data-sel-act="open-source" data-game="${escapeHtml(selectedGame.id)}">仓库 ↗</button>`);
      }
      if (!selectedGame.builtin && !String(selectedGame.id).startsWith('steam-')) {
        links.push(`<button type="button" class="eink-inline-btn warn-link" data-sel-act="remove" data-game="${escapeHtml(selectedGame.id)}">移除</button>`);
      }
      selLinks.hidden = false;
      selLinks.innerHTML = links.join('');
      footLeft.textContent = '支持拖入 / 双击 / 回车';
      return;
    }

    // 6. Empty idle slot
    kLeft.textContent = '插槽空闲';
    headline.textContent = '把卡带插进来';
    hintEl.textContent = '从左侧桌面拎起任意一盘卡带，拖到机顶铝槽松手即可；也可以点选或双击卡带直接开机。';
    footLeft.textContent = '午后三点 · 日光桌面';
    footBtn.hidden = false;
    footBtn.textContent = '模拟牌桌';
    footBtn.dataset.footAction = 'mock';
  }

  function renderDeckControls() {
    const d = state.desk;
    const lp = state.launchProgress;
    const activeId = currentActiveGameId();
    const activeGame = activeId && activeId !== 'mock-spire' ? state.games.find((g) => g.id === activeId) : null;
    const selectedGame = state.selectedCartId ? state.games.find((g) => g.id === state.selectedCartId) : null;
    const hasLiveAiGame = Boolean(d?.connected && d?.game && !activeGame?.windowOnly);
    const isWindowOnly = Boolean(activeGame?.windowOnly && !d?.connected);

    const well = $('#mode-switch-well');
    if (well) well.classList.toggle('locked', !hasLiveAiGame || isWindowOnly);
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === state.mode);
      if (btn.dataset.busy !== '1') btn.disabled = !hasLiveAiGame || isWindowOnly;
    });

    const pauseBtn = $('#btn-pause');
    if (pauseBtn) {
      if (pauseBtn.dataset.busy !== '1') pauseBtn.disabled = !hasLiveAiGame;
      pauseBtn.classList.toggle('paused', state.paused);
      pauseBtn.setAttribute('aria-pressed', String(state.paused));
      pauseBtn.textContent = state.paused ? '已停手 · 恢复' : '紧急暂停';
    }

    const keyBtn = $('#btn-eject-or-launch');
    if (keyBtn && keyBtn.dataset.busy !== '1') {
      keyBtn.classList.remove('launch-ready');
      if (lp?.active) {
        keyBtn.disabled = false;
        keyBtn.textContent = '✕ 取消等待';
      } else if (isDeckOccupied()) {
        keyBtn.disabled = false;
        keyBtn.textContent = '⏏ 退带';
      } else if (selectedGame) {
        keyBtn.disabled = false;
        const needsMod = Boolean(selectedGame.canInstall && !selectedGame.modReady && !selectedGame.windowOnly);
        const autoDock = d?.update?.config?.autoDockOnLaunch !== false;
        if (!hasValidExe(selectedGame)) {
          keyBtn.textContent = '绑定路径';
        } else if (needsMod) {
          keyBtn.textContent = '安装附属';
          keyBtn.classList.add('launch-ready');
        } else {
          keyBtn.textContent = autoDock ? '▶ 插卡开机' : '▶ 直接启动';
          keyBtn.classList.add('launch-ready');
        }
      } else {
        keyBtn.disabled = true;
        keyBtn.textContent = '⏏ 退带';
      }
    }
  }

  // ==================== 渲染：同格舞台视图（#view-play）与详情抽屉 ====================
  function renderPlayView() {
    const d = state.desk;
    const isMock = Boolean(d?.mock && d?.connected);
    const isStageEmbedded = Boolean(state.dock?.layout === 'stage' && state.dock?.embedded);
    const isPreview = state.dock?.layout === 'preview';

    $('#embedded-stage-matte').hidden = !isStageEmbedded;
    $('#preview-shell').hidden = !isPreview;
    $('#mock-stage').hidden = isStageEmbedded || isPreview || !isMock;
    $('#stage-placeholder').hidden = isStageEmbedded || isPreview || isMock;
    $('#preview-title').textContent = state.dock?.previewTitle || d?.gameDisplayName || '游戏画面';
    $('#preview-min-banner').hidden = !(isPreview && state.dock?.targetMinimized);
    $('#dock-status-tip').textContent = state.dock?.message || '';

    const dot = $('#stage-embed-dot');
    dot.classList.toggle('embedded', isStageEmbedded);
    const box = state.dock?.stageBox;
    $('#stage-frame-label').textContent = isStageEmbedded
      ? `画框已锁定：${state.dock?.targetTitle || d?.gameDisplayName || '游戏'}`
      : isPreview
        ? `只读预览：${state.dock?.previewTitle || d?.gameDisplayName || '游戏'}`
        : isMock
          ? '模拟牌桌舞台'
          : '中央专属游戏画框';
    $('#stage-frame-dim').textContent = box ? `${box.width}×${box.height}px${state.dock?.clippedWarning ? ' · 已防越界' : ''}` : '边界已锁定';
    $('#btn-stage-embed').textContent = isStageEmbedded ? '重校准' : '嵌入画框';
    $('#btn-stage-detach').hidden = !isStageEmbedded;
    if (isStageEmbedded) {
      $('#embedded-matte-title').textContent = `《${state.dock?.targetTitle || d?.gameDisplayName || '游戏'}》已嵌入此专属画框`;
    }

    const primaryText = d?.force?.state || (d?.context?.length ? d.context[d.context.length - 1] : '');
    const handEl = $('#hand');
    handEl.replaceChildren();
    if (isMock) {
      const chips = extractVitalsCn(primaryText);
      $('#mock-vitals').innerHTML = chips.map((c) => `<span class="vital-chip ${escapeHtml(c.cls)}">${escapeHtml(c.text)}</span>`).join('');
      const rMatch = String(primaryText).match(/第\s*(\d+)\s*回合/);
      $('#mock-round-badge').textContent = rMatch ? `第 ${rMatch[1]} 回合` : '模拟牌桌';
      const hand = d.actions?.find((a) => a.name === 'play_card')?.schema?.properties?.card_id?.enum || [];
      for (const card of hand) {
        const leaf = document.createElement('span');
        const kind = String(card).split('_')[0].toLowerCase();
        leaf.className = 'leaf ' + kind;
        leaf.classList.toggle('chosen', d.proposal?.data?.card_id === card);
        leaf.textContent = { strike: '♢ 打击', defend: '♤ 防御', bash: '✦ 重击', whirlwind: '✿ 旋风斩' }[kind] || card;
        const num = document.createElement('small');
        num.textContent = card;
        leaf.append(num);
        handEl.append(leaf);
      }
    }

    // Pure Chinese Receipts (diff-guarded)
    const recEl = $('#receipt-log');
    const recSig = state.receipts.slice(0, 30).map((r) => `${r.id}|${r.success}|${r.uncertain}|${r.text}`).join('\n');
    if (recSig !== renderSigs.receipts) {
      renderSigs.receipts = recSig;
      recEl.innerHTML = !state.receipts.length
        ? '<li class="muted">暂无出牌回执</li>'
        : state.receipts
            .slice(0, 30)
            .map((r) => {
              const isUncertain = Boolean(r.uncertain || r.status === 'uncertain');
              const icon = isUncertain ? '⚠' : r.success ? '✓' : '✕';
              return `<li class="${isUncertain ? 'uncertain' : ''}"><strong>${icon}</strong> ${escapeHtml(r.text)}</li>`;
            })
            .join('');
    }

    // Collapsed details drawer (raw English stays strictly hidden inside collapsed drawer!)
    const rawBox = $('#context-latest');
    if (!d?.game) {
      rawBox.textContent = '原始协议文本折叠收在这里，主界面只显示中文摘要。';
    } else {
      const q = d.force?.query && !String(primaryText).includes(d.force.query) ? `\n\n[游戏请求] ${d.force.query}` : '';
      rawBox.textContent = `${primaryText || '暂无原始上下文'}${q}`;
    }

    const actions = d?.actions || [];
    $('#action-count').textContent = String(actions.length);
    const actSig = JSON.stringify(actions.map((a) => [a.name, a.schema]));
    if (actSig !== renderSigs.actionList) {
      renderSigs.actionList = actSig;
      $('#action-list').innerHTML = actions.length
        ? actions
            .map(
              (a) =>
                `<div class="action-item"><strong>${escapeHtml(translateActionCn(a.name, undefined, primaryText))}</strong> <span class="muted">(${escapeHtml(a.name)})</span>${
                  a.schema && Object.keys(a.schema).length
                    ? `<details><summary>参数结构</summary><pre class="action-schema">${escapeHtml(JSON.stringify(a.schema))}</pre></details>`
                    : ''
                }</div>`
            )
            .join('')
        : '<div class="muted">当前无可用招式</div>';
    }

    const notesSig = state.notes.join('|');
    if (notesSig !== renderSigs.notes) {
      renderSigs.notes = notesSig;
      $('#strategy-notes').innerHTML = state.notes.length
        ? state.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')
        : '<li class="muted">牌局开始后会自动沉淀手记</li>';
    }

    const railBook =
      d?.connected && d?.gameId
        ? state.livePlaybook && state.livePlaybook.gameId === d.gameId
          ? state.livePlaybook
          : !hasLivePlaybookField && state.activePlaybook?.gameId === d.gameId
            ? state.activePlaybook
            : null
        : null;
    const activePb = (railBook?.entries || []).filter((e) => e.enabled !== false).slice(0, 12);
    const railPbSig = `${d?.connected}|${d?.gameId}|` + JSON.stringify(activePb.map((e) => [e.id, e.weight, e.outcome, e.pinned, e.title, e.lesson]));
    if (railPbSig !== renderSigs.railPb) {
      renderSigs.railPb = railPbSig;
      $('#rail-playbook-list').innerHTML = !d?.connected || !d?.gameId
        ? '<li class="muted">未接入游戏，连接后自动加载当前游戏攻略</li>'
        : activePb.length
          ? activePb
              .map((e) => {
                const w = Number(e.weight || 1).toFixed(1);
                const tag = e.outcome === 'loss' ? `[败×${w}]` : e.outcome === 'abandoned' ? `[弃×${w}]` : e.outcome === 'win' ? `[胜×${w}]` : `[×${w}]`;
                return `<li>${e.pinned ? '📌 ' : ''}<strong>${escapeHtml(tag)} ${escapeHtml(e.title)}</strong>：${escapeHtml(e.lesson)}</li>`;
              })
              .join('')
          : '<li class="muted">该游戏暂无攻略，每局结束会自动复盘写入</li>';
    }

    renderLaunchCurtain();
    syncPreviewVideo();
    if (state.view === 'play') requestAnimationFrame(() => reportStageViewport(false));
  }

  // ==================== 渲染：攻略本 / 权重库 / 设置 / 热更新 ====================
  function getLibraryTabGames(countsMap, selectedId) {
    const liveId = state.desk?.connected ? state.desk?.gameId : '';
    const list = [];
    const seen = new Set();
    const push = (id, name) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      list.push({ id, name: name || id });
    };
    for (const g of state.games) {
      const tier = resolveGameTier(g);
      const hasData = Number(countsMap?.[g.id] || 0) > 0;
      if (tier === 'adapted' || g.id === selectedId || g.id === liveId || hasData) push(g.id, g.name);
    }
    push('mock-spire', '模拟牌桌');
    for (const [id,count] of Object.entries(countsMap || {})) if (count>0) push(id,id);
    if (selectedId && !seen.has(selectedId)) {
      const hit = state.games.find((g) => g.id === selectedId);
      push(selectedId, hit?.name || selectedId);
    }
    return list;
  }

  function renderPlaybookView(force = false) {
    if (!force && state.view !== 'playbook') return;
    const tabsEl = $('#playbook-game-tabs');
    const uniq = getLibraryTabGames(state.playbookCounts, state.selectedPbGame);
    const tabSig = JSON.stringify({ sel: state.selectedPbGame, uniq, counts: state.playbookCounts });
    if (force || tabSig !== renderSigs.pbTabs) {
      renderSigs.pbTabs = tabSig;
      tabsEl.innerHTML = uniq
        .map((g) => `<button type="button" class="pb-game-btn ${g.id === state.selectedPbGame ? 'active' : ''}" data-pbgame="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${escapeHtml(state.playbookCounts[g.id] || 0)})</button>`)
        .join('');
    }
    const book = state.activePlaybook || { entries: [], runs: [] };
    const enabledEntries = (book.entries || []).filter((e) => e.enabled !== false);
    const lossCount = enabledEntries.filter((e) => e.outcome === 'loss').length;
    const abandonedCount = enabledEntries.filter((e) => e.outcome === 'abandoned').length;
    $('#playbook-budget-tip').textContent = `当前游戏生效 ${enabledEntries.length} 条反思/攻略（含 ${lossCount} 条战败避坑、${abandonedCount} 条中途结束）；下局精选带入最多 ${Math.min(12, enabledEntries.length)} / 12 条。`;

    const listSig = JSON.stringify({ err: book.readError, entries: book.entries });
    if (force || listSig !== renderSigs.pbList) {
      renderSigs.pbList = listSig;
      const listEl = $('#playbook-list');
      const pbErrorBanner = book.readError
        ? `<div class="store-error-banner"><strong>⚠ 攻略本文件读取异常（已停止自动覆盖写入以保护原数据）</strong>${escapeHtml(book.readError)}</div>`
        : '';
      if (!book.entries?.length) {
        listEl.innerHTML =
          pbErrorBanner +
          '<div class="side-card muted"><p class="empty-copy">这本反思本还是空的。每局结束不管过关还是未过关，中枢都会自动复盘写入这里（未过关 ×2.0，中途放弃 ×1.8，通关 ×1.0），也可以在右侧手动添一条。</p></div>';
      } else {
        listEl.innerHTML =
          pbErrorBanner +
          book.entries
            .map((e) => {
              const w = Number(e.weight || 1).toFixed(1);
              const isLoss = e.outcome === 'loss';
              const isAbandoned = e.outcome === 'abandoned';
              const isWin = e.outcome === 'win';
              const outcomeBadge = isLoss
                ? `<span class="status-chip loss-weight">未过关反思 · ×${escapeHtml(w)}</span>`
                : isAbandoned
                  ? `<span class="status-chip loss-weight">中途放弃 · ×${escapeHtml(w)}</span>`
                  : isWin
                    ? `<span class="status-chip ready">通关经验 · ×${escapeHtml(w)}</span>`
                    : `<span class="status-chip">手写攻略 · ×${escapeHtml(w)}</span>`;
              return `
                <article class="pb-card ${e.pinned ? 'pinned' : ''} ${isLoss || isAbandoned ? 'loss-entry' : ''} ${e.enabled === false ? 'disabled' : ''}">
                  <div class="pb-card-head">
                    <span class="pb-card-title">${e.pinned ? '📌 ' : ''}${escapeHtml(e.title)}</span>
                    <div class="badge-row">${outcomeBadge}<span class="status-chip">${escapeHtml(e.situation || '通用局面')}</span></div>
                  </div>
                  <div class="pb-lesson">${escapeHtml(e.lesson)}</div>
                  <div class="pb-meta">
                    ${e.evidence ? `<span>依据：${escapeHtml(e.evidence)}</span>` : ''}
                    <span>来源：${e.source === 'auto' ? '局末自动复盘' : e.source === 'mcp' ? 'MCP 助手' : '玩家手写'}</span>
                  </div>
                  <div class="pb-actions">
                    <button type="button" class="paper-btn small" data-pb-op="pin" data-id="${escapeHtml(e.id)}" data-val="${!e.pinned}">${e.pinned ? '取消置顶' : '置顶'}</button>
                    <button type="button" class="paper-btn small" data-pb-op="weight" data-id="${escapeHtml(e.id)}">权重 ×${escapeHtml(w)}</button>
                    <button type="button" class="paper-btn small" data-pb-op="toggle" data-id="${escapeHtml(e.id)}" data-val="${e.enabled === false}">${e.enabled === false ? '启用' : '停用'}</button>
                    <button type="button" class="paper-btn small" data-pb-op="edit" data-id="${escapeHtml(e.id)}">修改</button>
                    <button type="button" class="paper-btn small" data-pb-op="studio" data-id="${escapeHtml(e.id)}">改成投稿</button>
                    <button type="button" class="paper-btn small danger" data-pb-op="delete" data-id="${escapeHtml(e.id)}">删除</button>
                  </div>
                </article>`;
            })
            .join('');
      }
    }

    const runsSig = JSON.stringify(book.runs || []);
    if (force || runsSig !== renderSigs.pbRuns) {
      renderSigs.pbRuns = runsSig;
      $('#playbook-runs').innerHTML = book.runs?.length
        ? book.runs
            .map((r) => {
              const label = r.outcome === 'win' ? '已通关（×1.0）' : r.outcome === 'loss' ? '未过关（×2.0）' : r.outcome === 'abandoned' ? '中途放弃（×1.8）' : '阶段手记';
              const stage = r.stageLabel ? ` · ${escapeHtml(r.stageLabel)}` : '';
              return `<li><strong>${escapeHtml(label)}</strong>${stage} · 提炼 ${escapeHtml(r.entryIds?.length || 0)} 条 · ${escapeHtml(new Date(r.finishedAt).toLocaleString('zh-CN'))}</li>`;
            })
            .join('')
        : '<li class="muted">暂无终局记录</li>';
    }
  }

  const FORMAT_CN = {
    'hub-native': '自定义权重文件',
    'sts2-advisor-tiers': 'GitHub · sts2-advisor 评级',
    'spire-advisor-removal': 'GitHub · SpireAdvisor 评分表',
    'generic-json': '通用 JSON 权重',
    'generic-csv': '通用 CSV 权重',
    'spirenet-pt': 'GitHub · SpireNet 神经网 (.pt)',
    'alphadefect-pt': 'GitHub · AlphaDefect (.pt)',
    'sts2ai-bin': 'GitHub · HalfVulpes/sts2ai (.bin)',
    'neural-checkpoint': '神经网络权重文件',
  };

  function renderWeightsView(force = false) {
    if (!force && state.view !== 'weights') return;
    const tabsEl = $('#weights-game-tabs');
    const uniq = getLibraryTabGames(state.weightCounts, state.selectedWeightGame);
    const wTabSig = JSON.stringify({ sel: state.selectedWeightGame, uniq, counts: state.weightCounts });
    if (force || wTabSig !== renderSigs.weightsTabs) {
      renderSigs.weightsTabs = wTabSig;
      tabsEl.innerHTML = uniq
        .map((g) => `<button type="button" class="pb-game-btn ${g.id === state.selectedWeightGame ? 'active' : ''}" data-wgame="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${escapeHtml(state.weightCounts[g.id] || 0)})</button>`)
        .join('');
    }

    const presets = state.activeWeights?.presets || [];
    const presetSig = JSON.stringify(presets);
    if (force || presetSig !== renderSigs.weightsPresets) {
      renderSigs.weightsPresets = presetSig;
      $('#weight-presets-row').innerHTML = presets.length
        ? '<span class="muted">开源一键拉取：</span>' +
          presets.map((pr) => `<button type="button" class="preset-chip" data-preset-url="${escapeHtml(pr.url)}" title="${escapeHtml(pr.description)}">${escapeHtml(pr.name)}</button>`).join('')
        : '<span class="muted">可导入本地 JSON / CSV / .pt / .bin 权重文件，或粘贴 GitHub 权重链接。</span>';
    }

    const profiles = state.activeWeights?.profiles || [];
    const listSig = JSON.stringify({ err: state.activeWeights?.readError, profiles });
    if (!force && listSig === renderSigs.weightsList) return;
    renderSigs.weightsList = listSig;

    const listEl = $('#weights-list');
    const weightErrorBanner = state.activeWeights?.readError
      ? `<div class="store-error-banner"><strong>⚠ 权重库索引读取异常（已阻止覆盖写入以保护原数据）</strong>${escapeHtml(state.activeWeights.readError)}</div>`
      : '';
    if (!profiles.length) {
      listEl.innerHTML =
        weightErrorBanner +
        '<div class="side-card muted"><p class="empty-copy">当前游戏还没有权重文件。可点上方「+ 导入本地权重文件」导入 <code>.json / .csv / .pt / .bin</code>，或从 GitHub 一键拉取，也可在右侧新建。</p></div>';
      return;
    }

    listEl.innerHTML =
      weightErrorBanner +
      profiles
        .map((p) => {
          const isScoring = p.kind === 'scoring';
          const isVerified = Boolean(p.digestVerified || p.verified);
          const samples = (p.sampleEntries || [])
            .slice(0, 8)
            .map((e) => `<span class="weight-chip">${escapeHtml(e.id)} ${escapeHtml(e.tier)}/${escapeHtml(e.score)}</span>`)
            .join('');
          return `
            <article class="pb-card ${p.enabled ? 'pinned' : 'disabled'}">
              <div class="pb-card-head">
                <span class="pb-card-title">${escapeHtml(p.name)}</span>
                <div class="badge-row">
                  <span class="status-chip ${p.enabled ? 'ready' : ''}">${p.enabled ? '已启用' : '已停用'}</span>
                  <span class="status-chip">${escapeHtml(FORMAT_CN[p.format] || p.format)}</span>
                  ${isScoring ? `<span class="status-chip">${escapeHtml(({reward:'选牌',shop:'商店',combat:'战斗',all:'通用'})[p.policy?.scope] || '通用')}</span>` : ''}
                  ${!isScoring ? `<span class="status-chip ${isVerified ? 'ready' : 'warn'}">${isVerified ? '摘要已校验' : '未验签名'}</span>` : ''}
                  ${p.character && p.character !== 'all' ? `<span class="status-chip">${escapeHtml(p.character)}</span>` : ''}
                  ${p.deployedToSpireAdvisor ? '<span class="status-chip live">已同步 SpireAdvisor</span>' : ''}
                </div>
              </div>
              <div class="pb-lesson">${escapeHtml(p.summary)}</div>
              <div class="weight-compat-note">${escapeHtml(p.compatibilityNote)}</div>
              ${samples ? `<div class="weight-sample-pills">${samples}</div>` : ''}
              <div class="pb-meta">
                <span>文件：${escapeHtml(p.fileName)}</span>
                <span>SHA256：${escapeHtml((p.sha256 || '').slice(0, 12))}…</span>
                ${isScoring ? `<span>跳过阈值：${escapeHtml(p.policy?.skipThreshold ?? 55)} · 软上限：${escapeHtml(p.policy?.deckSoftCap ?? 18)} 张</span>` : ''}
              </div>
              <div class="pb-actions">
                ${
                  isScoring
                    ? `<button type="button" class="paper-btn small" data-w-op="toggle" data-id="${escapeHtml(p.id)}" data-val="${!p.enabled}">${p.enabled ? '停用' : '启用'}</button>
                       <button type="button" class="paper-btn small" data-w-op="policy" data-id="${escapeHtml(p.id)}">改跳过阈值</button>
                       <button type="button" class="paper-btn small" data-w-op="add-entry" data-id="${escapeHtml(p.id)}">+ 调单卡</button>
                       <button type="button" class="paper-btn small" data-w-op="studio" data-id="${escapeHtml(p.id)}">改成投稿</button>
                       <button type="button" class="paper-btn small" data-w-op="export" data-id="${escapeHtml(p.id)}">导出 JSON</button>`
                    : `<button type="button" class="paper-btn small primary" data-w-op="deploy" data-id="${escapeHtml(p.id)}">同步到 SpireAdvisor</button>`
                }
                <button type="button" class="paper-btn small danger" data-w-op="delete" data-id="${escapeHtml(p.id)}">删除</button>
              </div>
            </article>`;
        })
        .join('');
  }

  function renderSettingsAndUpdate() {
    applyUiPrefsToDom();
    const m = state.mcp || {};
    const pill = $('#mcp-status-pill');
    pill.textContent = m.running ? '运行中 (127.0.0.1)' : '已关闭';
    pill.classList.toggle('on', Boolean(m.running));
    $('#btn-mcp-toggle').textContent = m.running ? '关闭本机 MCP' : '开启本机 MCP';
    $('#mcp-url').textContent = m.url || 'http://127.0.0.1:18765/mcp';
    $('#mcp-token').textContent = m.tokenMasked || '未生成';
    $('#mcp-bridge-path').textContent = m.bridgeScriptPath || '-';
    if (document.activeElement !== $('#mcp-port') && m.port) $('#mcp-port').value = String(m.port);

    const clientsSig = JSON.stringify({ clients: m.clients || [], ctrl: m.activeControllerSessionId || '' });
    if (clientsSig !== renderSigs.mcpClients) {
      renderSigs.mcpClients = clientsSig;
      $('#mcp-clients').innerHTML = m.clients?.length
        ? m.clients
            .map((c) => {
              const isCtrl = Boolean(c.active || c.isController || (m.activeControllerSessionId && m.activeControllerSessionId === c.sessionId));
              return `<li><strong>${escapeHtml(c.name)}</strong> · 会话 ${escapeHtml((c.sessionId || '').slice(0, 8))}${isCtrl ? ' <span class="status-chip live">当前主控</span>' : ''}</li>`;
            })
            .join('')
        : '<li class="muted">暂无外部 MCP 会话</li>';
    }

    const u = state.desk?.update;
    const shellVer = state.bootMeta?.appVersion || '1.0.0';
    const keyInput = $('#cfg-key');
    if (keyInput && u?.config) {
      keyInput.placeholder = u.config.hasKey ? '已加密保存，留空沿用旧密钥' : '输入 API Key（Windows 系统加密保存）';
    }
    if (u) {
      $('#rt-ver').textContent = u.runtimeVersion;
      const shellStamp = $('#shell-ver-stamp');
      if (shellStamp) shellStamp.textContent = `壳层 v${shellVer}`;
      $('#shell-api-ver').textContent = `Shell API v${u.shellApiVersion || 2}`;
      const activeSerial = Number.isInteger(u.activeSerial) ? u.activeSerial : u.builtin ? 0 : u.serial || 0;
      const highSerial = Number.isInteger(u.serial) ? u.serial : activeSerial;
      $('#rt-commit').textContent = u.builtin
        ? highSerial > 0
          ? `随程序内置（历史最高序号 ${highSerial}）`
          : '随程序内置'
        : `已验证签名包 · 当前序号 ${activeSerial}${highSerial > activeSerial ? `（最高 ${highSerial}）` : ''}`;
      if (u.message) $('#update-msg').textContent = u.message;
    }
  }

  function renderAll() {
    renderTop();
    syncDockedCartridgeFromShell();
    renderDesk(false);
    renderPlayView();
    renderDeckEink();
    renderDeckControls();
    renderWeightsView(false);
    renderPlaybookView(false);
    renderSettingsAndUpdate();
  }

  // ==================== 事件绑定 ====================
  const bindViewBtn = (el, viewName) => {
    el?.addEventListener('click', () => {
      setView(viewName);
      if (viewName === 'playbook') api?.getPlaybook?.(state.selectedPbGame).catch((e) => showToast(e.message, 'error'));
      if (viewName === 'weights') api?.listWeights?.(state.selectedWeightGame).catch((e) => showToast(e.message, 'error'));
    });
  };
  const creative = initCreative({api, state, setView, showToast, openConfirmModal});
  ['games', 'play', 'studio', 'workshop', 'weights', 'playbook', 'settings', 'update'].forEach((v) => bindViewBtn($('#nav-' + v), v));
  document.querySelectorAll('[data-jump-view]').forEach((b) => bindViewBtn(b, b.dataset.jumpView));

  $('#btn-open-diagnostics')?.addEventListener('click', () => openDiagnosticsModal());
  $('#btn-settings-diagnostics')?.addEventListener('click', () => openDiagnosticsModal());
  $('#btn-replay-boot')?.addEventListener('click', () => playBootSplash(true));
  $('#btn-preview-sts2-curtain')?.addEventListener('click', () => previewLaunchCurtain('sts2'));
  $('#btn-preview-balatro-curtain')?.addEventListener('click', () => previewLaunchCurtain('balatro'));
  $('#btn-preview-inscryption-curtain')?.addEventListener('click', () => previewLaunchCurtain('inscryption'));
  $('#btn-preview-stardew-curtain')?.addEventListener('click', () => previewLaunchCurtain('stardew'));
  $('#btn-preview-scorchpot-curtain')?.addEventListener('click', () => previewLaunchCurtain('scorchpot'));
  $('#btn-settings-preview-sts2')?.addEventListener('click', () => previewLaunchCurtain('sts2'));
  $('#btn-settings-preview-balatro')?.addEventListener('click', () => previewLaunchCurtain('balatro'));
  $('#btn-settings-preview-inscryption')?.addEventListener('click', () => previewLaunchCurtain('inscryption'));
  $('#btn-settings-preview-stardew')?.addEventListener('click', () => previewLaunchCurtain('stardew'));

  // Mechanical rocker switches & vermilion stop key
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.mode;
      runAction(btn, async () => {
        await api?.setMode?.(nextMode);
      });
    });
  });

  $('#btn-pause')?.addEventListener('click', () => {
    const nextPaused = !state.paused;
    runAction($('#btn-pause'), async () => {
      await api?.setPaused?.(nextPaused);
      if (nextPaused) playFx('alert');
    });
  });

  // Left physical hardware key: Launch selected / Cancel launch / Eject running game cleanly
  $('#btn-eject-or-launch')?.addEventListener('click', () => {
    const btn = $('#btn-eject-or-launch');
    if (state.launchProgress?.active) {
      handleCancelLaunchClick(btn);
      return;
    }
    if (isDeckOccupied()) {
      runAction(btn, async () => {
        ejectingInFlight = true;
        try {
          await api?.disconnect?.();
        } finally {
          ejectingInFlight = false;
        }
        ejectCartridgeVisual(true);
        setView('games');
      });
      return;
    }
    if (state.selectedCartId) {
      void insertAndLaunchGame(state.selectedCartId, true);
    }
  });

  // E-ink inline quick action links
  $('#eink-foot-btn')?.addEventListener('click', () => {
    const act = $('#eink-foot-btn')?.dataset.footAction;
    if (act === 'resume') {
      runAction($('#btn-pause'), () => api?.setPaused?.(false));
    } else if (act === 'mock') {
      $('#demo')?.click();
    }
  });

  $('#eink-selected-links')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-sel-act]');
    if (!btn) return;
    const act = btn.dataset.selAct;
    const gid = btn.dataset.game;
    await runAction(btn, async () => {
      if (act === 'install') await openInstallPlanModal(gid, { ai: false, restore: false });
      else if (act === 'install-ai') await openInstallPlanModal(gid, { ai: true, restore: false });
      else if (act === 'restore') await openInstallPlanModal(gid, { ai: false, restore: true });
      else if (act === 'open-source') await api?.openModSource?.(gid);
      else if (act === 'bind') {
        const res = await api?.bindGamePath?.(gid);
        if (res?.ok) {
          invalidateGameArt(gid);
          renderDesk(true);
        }
      } else if (act === 'weights') {
        userPickedWeightGame = true;
        state.selectedWeightGame = gid;
        setView('weights');
        await api?.listWeights?.(gid);
      } else if (act === 'pb') {
        userPickedPbGame = true;
        state.selectedPbGame = gid;
        setView('playbook');
        await api?.getPlaybook?.(gid);
      } else if (act === 'remove') {
        const ok = await openConfirmModal({
          title: '移除自定义游戏绑定',
          message: '移除后仅解除本软件登记，绝不会删除游戏本体或存档。确认移除吗？',
          confirmLabel: '确认移除',
          danger: true,
        });
        if (ok) {
          if (state.selectedCartId === gid) state.selectedCartId = null;
          invalidateGameArt(gid);
          await api?.removeCustomGame?.(gid);
        }
      }
    });
  });

  // Proposal actions
  $('#btn-confirm')?.addEventListener('click', () => {
    const pid = state.desk?.proposal?.proposalId;
    if (!pid) return;
    runAction($('#btn-confirm'), async () => {
      playFx('seal');
      await api?.confirmProposal?.(pid, 'single');
    });
  });
  $('#btn-confirm-all')?.addEventListener('click', () => {
    const pid = state.desk?.proposal?.proposalId;
    if (!pid) return;
    runAction($('#btn-confirm-all'), async () => {
      playFx('seal');
      await api?.confirmProposal?.(pid, 'all');
    });
  });
  $('#btn-reject')?.addEventListener('click', () => {
    const pid = state.desk?.proposal?.proposalId;
    if (!pid) return;
    runAction($('#btn-reject'), async () => {
      await api?.rejectProposal?.(pid);
    });
  });

  $('#demo')?.addEventListener('click', () => {
    setMoreMenuOpen(false);
    mountDockedCartridge({ id: 'mock-spire', name: '模拟牌桌', modReady: true, detected: true }, true);
    setView('play');
    runAction($('#demo'), () => api?.startMock?.({}));
  });
  $('#demo-mutation')?.addEventListener('click', () => {
    setMoreMenuOpen(false);
    mountDockedCartridge({ id: 'mock-spire', name: '模拟牌桌', modReady: true, detected: true }, true);
    setView('play');
    runAction($('#demo-mutation'), () => api?.startMock?.({ mutationMode: 'draw-on-third', mutationRound: 1 }));
  });
  $('#leave')?.addEventListener('click', () => {
    runAction($('#leave'), async () => {
      ejectingInFlight = true;
      try {
        await api?.disconnect?.();
      } finally {
        ejectingInFlight = false;
      }
      ejectCartridgeVisual(true);
    });
  });
  $('#suggest')?.addEventListener('click', () => runAction($('#suggest'), () => api?.suggest?.()));
  $('#btn-quick-reflect')?.addEventListener('click', () => {
    const liveGid = state.desk?.gameId;
    if (!state.desk?.connected || !liveGid) {
      showToast('当前未连接游戏，暂无可复盘的实时战报', 'warn');
      return;
    }
    runAction($('#btn-quick-reflect'), async () => {
      if (state.selectedPbGame !== liveGid) {
        userPickedPbGame = true;
        state.selectedPbGame = liveGid;
        await api?.getPlaybook?.(liveGid);
      }
      await api?.reflectNow?.(liveGid);
      showToast('已完成阶段手记复盘并写入攻略本');
    });
  });

  // Game library scan, add custom game, search, wood drawer
  $('#btn-scan-games')?.addEventListener('click', () => {
    setMoreMenuOpen(false);
    runAction($('#btn-scan-games'), async () => {
      invalidateGameArt();
      await api?.scanGames?.();
      renderDesk(true);
    });
  });
  $('#btn-toggle-add-game')?.addEventListener('click', () => {
    setMoreMenuOpen(false);
    setView('games');
    $('#add-game-form').hidden = !$('#add-game-form').hidden;
    if (!$('#add-game-form').hidden) $('#custom-game-name')?.focus();
  });
  $('#btn-cancel-add-game')?.addEventListener('click', () => {
    $('#add-game-form').hidden = true;
  });
  $('#btn-pick-custom-exe')?.addEventListener('click', () => {
    runAction($('#btn-pick-custom-exe'), async () => {
      const res = await api?.pickGameExe?.();
      if (res && !res.canceled && res.path) $('#custom-game-path').value = res.path;
    });
  });
  $('#add-game-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api?.addCustomGame?.({
        name: $('#custom-game-name').value.trim(),
        exePath: $('#custom-game-path').value.trim(),
        protocol: $('#custom-game-proto').value,
      });
      if (res?.game?.id) invalidateGameArt(res.game.id);
      $('#custom-game-name').value = '';
      $('#custom-game-path').value = '';
      $('#add-game-form').hidden = true;
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('#games-search')?.addEventListener('input', (e) => {
    state.gamesSearch = e.target.value || '';
    if (state.view !== 'games') setView('games');
    renderDesk(true);
  });
  $('#btn-clear-search')?.addEventListener('click', () => {
    state.gamesSearch = '';
    const inp = $('#games-search');
    if (inp) {
      inp.value = '';
      inp.focus();
    }
    renderDesk(true);
  });

  $('#btn-drawer')?.addEventListener('click', () => {
    state.otherDrawerOpen = !state.otherDrawerOpen;
    renderDesk(true);
  });
  $('#btn-close-other-drawer')?.addEventListener('click', () => {
    state.otherDrawerOpen = false;
    renderDesk(true);
  });
  $('#other-games-list')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-other-op]');
    if (!btn) return;
    const op = btn.dataset.otherOp;
    const gid = btn.dataset.game;
    await runAction(btn, async () => {
      if (op === 'bind') {
        const res = await api?.bindGamePath?.(gid);
        if (res?.ok) {
          invalidateGameArt(gid);
          renderDesk(true);
        }
      } else if (op === 'launch') {
        state.otherDrawerOpen = false;
        await insertAndLaunchGame(gid, true);
      }
    });
  });

  // Stage embed, detach, dock & preview controls
  const triggerEmbed = (btn) => {
    runAction(btn, async () => {
      reportStageViewport(true);
      await api?.embedGameInStage?.();
    });
  };
  $('#btn-stage-embed')?.addEventListener('click', () => triggerEmbed($('#btn-stage-embed')));
  $('#btn-dock-arrange')?.addEventListener('click', () => triggerEmbed($('#btn-dock-arrange')));
  $('#btn-preview-to-embed')?.addEventListener('click', () => triggerEmbed($('#btn-preview-to-embed')));
  $('#btn-min-to-embed')?.addEventListener('click', () => triggerEmbed($('#btn-min-to-embed')));
  $('#btn-stage-detach')?.addEventListener('click', () => runAction($('#btn-stage-detach'), () => api?.detachGameStage?.()));
  $('#btn-dock-attach')?.addEventListener('click', () => runAction($('#btn-dock-attach'), () => api?.dockToGame?.(false)));
  $('#btn-open-preview')?.addEventListener('click', () => runAction($('#btn-open-preview'), () => api?.enablePreview?.()));
  $('#btn-stage-preview-alt')?.addEventListener('click', () => runAction($('#btn-stage-preview-alt'), () => api?.enablePreview?.()));
  $('#btn-dock-preview')?.addEventListener('click', () => runAction($('#btn-dock-preview'), () => api?.enablePreview?.()));
  $('#btn-focus-game')?.addEventListener('click', () => runAction($('#btn-focus-game'), () => api?.focusGameWindow?.()));
  $('#btn-min-restore')?.addEventListener('click', () => runAction($('#btn-min-restore'), () => api?.focusGameWindow?.()));
  $('#btn-dock-hub')?.addEventListener('click', () => {
    runAction($('#btn-dock-hub'), async () => {
      await api?.returnToHub?.();
      setView('games');
    });
  });
  $('#btn-dock-top')?.addEventListener('click', () => runAction($('#btn-dock-top'), () => api?.setAlwaysOnTop?.(!state.dock?.alwaysOnTop)));
  $('#btn-go-games')?.addEventListener('click', () => setView('games'));
  $('#btn-stage-games-alt')?.addEventListener('click', () => setView('games'));

  if (typeof ResizeObserver !== 'undefined') {
    const vp = $('#stage-viewport');
    if (vp) new ResizeObserver(() => reportStageViewport(false)).observe(vp);
  }
  window.addEventListener('resize', () => {
    syncDockedCartridgeFromShell();
    reportStageViewport(true);
  });
  document.addEventListener('visibilitychange', () => reportStageViewport(true));

  // ==================== 键盘快捷键（防误确认、防长按连发、空格仅单向急停、Esc 取消拖拽/菜单/弹窗） ====================
  function isTextEditingTarget(el) {
    if (!el || typeof el !== 'object') return false;
    const tag = String(el.tagName || '').toLowerCase();
    if (tag === 'textarea' || tag === 'select') return true;
    if (tag === 'input') {
      const t = String(el.type || 'text').toLowerCase();
      return !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(t);
    }
    return Boolean(el.isContentEditable || (typeof el.closest === 'function' && el.closest('[contenteditable=""], [contenteditable="true"]')));
  }

  function isInteractiveControlTarget(el) {
    if (!el || typeof el !== 'object') return false;
    if (isTextEditingTarget(el)) return true;
    const tag = String(el.tagName || '').toLowerCase();
    if (['button', 'a', 'summary', 'input', 'option'].includes(tag)) return true;
    if (typeof el.closest === 'function') {
      return Boolean(
        el.closest('button, a[href], summary, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="radio"], [role="switch"]')
      );
    }
    return false;
  }

  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      if (dragging) {
        e.preventDefault();
        cancelActiveDrag();
        return;
      }
      if (bootSplashActive) {
        e.preventDefault();
        if (!e.repeat) finishBootSplash(false);
        return;
      }
      if (modalOpen) {
        e.preventDefault();
        if (!e.repeat) closeAppModal(null);
        return;
      }
      if (moreMenuOpen) {
        e.preventDefault();
        setMoreMenuOpen(false);
        return;
      }
      if (state.otherDrawerOpen) {
        e.preventDefault();
        state.otherDrawerOpen = false;
        renderDesk(true);
        return;
      }
    }
    if (bootSplashActive) {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!e.repeat) finishBootSplash(false);
      }
      return;
    }
    if (modalOpen) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (isTextEditingTarget(e.target)) return;

    if (e.repeat && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      return;
    }
    if (isInteractiveControlTarget(e.target)) return;

    if (e.key === ' ' && state.view === 'play' && state.desk?.connected && state.desk?.game) {
      e.preventDefault();
      if (!state.paused) {
        runAction($('#btn-pause'), async () => {
          await api?.setPaused?.(true);
          playFx('alert');
        });
      }
    } else if (
      e.key === 'Enter' &&
      state.view === 'play' &&
      !isStageObscured() &&
      state.mode === 'semi' &&
      !state.paused &&
      state.desk?.proposal &&
      !$('#btn-confirm').disabled &&
      $('#btn-confirm').dataset.busy !== '1'
    ) {
      e.preventDefault();
      $('#btn-confirm').click();
    }
  });

  // ==================== 权重库 / 攻略本 / 设置 / MCP / 热更新事件（100% 保留 v0.8 全部能力） ====================
  $('#weights-game-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-wgame]');
    if (!btn) return;
    userPickedWeightGame = true;
    state.selectedWeightGame = btn.dataset.wgame;
    api?.listWeights?.(state.selectedWeightGame).catch((err) => showToast(err.message, 'error'));
  });
  $('#btn-weight-import-file')?.addEventListener('click', () => {
    runAction($('#btn-weight-import-file'), () => api?.importWeightFile?.(state.selectedWeightGame, ''));
  });
  $('#weight-url-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = $('#weight-github-url').value.trim();
    if (!url) return;
    showToast('正在从 GitHub 下载并解析权重文件…');
    try {
      await api?.importWeightUrl?.(state.selectedWeightGame, url);
      $('#weight-github-url').value = '';
    } catch (err) {
      showToast('导入失败：' + err.message, 'error');
    }
  });
  $('#weight-presets-row')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-preset-url]');
    if (!btn) return;
    showToast('正在从 GitHub 拉取开源权重…');
    await runAction(btn, () => api?.importWeightUrl?.(state.selectedWeightGame, btn.dataset.presetUrl));
  });
  $('#weight-create-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const rawSkip = String($('#wf-skip').value ?? '').trim();
      const rawCap = String($('#wf-cap').value ?? '').trim();
      if (rawSkip === '') throw new Error('跳过阈值不能为空');
      if (rawCap === '') throw new Error('牌组软上限不能为空');
      const skipNum = Number(rawSkip);
      const capNum = Number(rawCap);
      if (!Number.isFinite(skipNum) || skipNum < 0 || skipNum > 100) throw new Error('跳过阈值必须是 0 到 100 之间的数字');
      if (!Number.isFinite(capNum) || capNum < 5 || capNum > 60) throw new Error('牌组软上限必须是 5 到 60 之间的数字');
      const lines = $('#wf-entries').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const entries = [];
      for (const line of lines) {
        const parts = line.split(/[=＝:：,，]/);
        const id = (parts[0] || '').trim();
        const val = (parts[1] || '').trim();
        if (!id || !val) continue;
        const num = Number(val);
        if (Number.isFinite(num)) {
          if (num < 0 || num > 100) throw new Error(`「${id}」的分数必须在 0 到 100 之间`);
          entries.push({ id, score: Math.round(num) });
        } else if (VALID_TIER_RE.test(val)) {
          entries.push({ id, tier: val.toUpperCase() });
        } else {
          throw new Error(`「${id}」的评级「${val}」无效，仅支持 0~100 或 S+/S/S-/A+/A/A-/B+/B/B-/C+/C/C-/D+/D/D-/F`);
        }
      }
      await api?.createCustomWeight?.({
        gameId: state.selectedWeightGame,
        name: $('#wf-name').value.trim(),
        character: $('#wf-char').value,
        policy: { skipThreshold: Math.round(skipNum), deckSoftCap: Math.round(capNum), notes: $('#wf-notes').value.trim() },
        entries,
      });
      $('#wf-name').value = '';
      $('#wf-entries').value = '';
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  $('#weights-list')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-w-op]');
    if (!btn) return;
    const op = btn.dataset.wOp;
    const id = btn.dataset.id;
    const prof = (state.activeWeights?.profiles || []).find((x) => x.id === id);
    if (op === 'studio') return creative.fromProfile(state.activeWeights.gameId,id);
    await runAction(btn, async () => {
      if (op === 'toggle') {
        await api?.updateWeightProfile?.({ gameId: state.selectedWeightGame, profileId: id, patch: { enabled: btn.dataset.val === 'true' } });
      } else if (op === 'policy') {
        const curSkip = prof?.policy?.skipThreshold ?? 55;
        const curCap = prof?.policy?.deckSoftCap ?? 18;
        await openFormModal({
          title: `调整权重策略 · ${prof?.name || ''}`,
          description: '候选牌评分低于跳过阈值且牌组较厚时，AI 会优先考虑 skip 跳过。',
          fields: [
            { name: 'skipThreshold', label: '跳过阈值（0 ~ 100）', type: 'number', min: 0, max: 100, step: 1, value: String(curSkip), required: true },
            { name: 'deckSoftCap', label: '牌组软上限（5 ~ 60 张）', type: 'number', min: 5, max: 60, step: 1, value: String(curCap), required: true },
          ],
          submitLabel: '保存策略',
          onSubmit: async (vals) => {
            const rawSkip = String(vals.skipThreshold ?? '').trim();
            const rawCap = String(vals.deckSoftCap ?? '').trim();
            if (rawSkip === '') throw new Error('跳过阈值不能为空');
            if (rawCap === '') throw new Error('牌组软上限不能为空');
            const skip = Number(rawSkip);
            const cap = Number(rawCap);
            if (!Number.isFinite(skip) || skip < 0 || skip > 100) throw new Error('跳过阈值必须是 0 到 100 之间的数字');
            if (!Number.isFinite(cap) || cap < 5 || cap > 60) throw new Error('牌组软上限必须是 5 到 60 之间的数字');
            await api?.updateWeightProfile?.({ gameId: state.selectedWeightGame, profileId: id, patch: { policy: { skipThreshold: Math.round(skip), deckSoftCap: Math.round(cap) } } });
            showToast('权重策略已更新');
          },
        });
      } else if (op === 'add-entry') {
        await openFormModal({
          title: `调整单卡权重 · ${prof?.name || ''}`,
          description: '输入卡牌中英文名，并填写数字分数（0~100）或字母评级（S+/S/S-/A+/A/A-/B+/B/B-/C+/C/C-/D+/D/D-/F）。',
          fields: [
            { name: 'card', label: '卡牌名称（中英文均可）', type: 'text', placeholder: '例如：痛击 或 Bloodletting', maxLength: 64, required: true },
            { name: 'rating', label: '分数（0~100）或评级（S+/S/A/B/C/D/F）', type: 'text', placeholder: '例如：85 或 A+', maxLength: 16, required: true },
          ],
          submitLabel: '写入权重',
          onSubmit: async (vals) => {
            const cid = String(vals.card || '').trim();
            const rawVal = String(vals.rating || '').trim();
            if (!cid) throw new Error('请填写卡牌名称');
            if (!rawVal) throw new Error('请填写分数或评级');
            const num = Number(rawVal);
            let upsertEntry;
            if (Number.isFinite(num)) {
              if (num < 0 || num > 100) throw new Error('数字分数必须在 0 到 100 之间');
              upsertEntry = { id: cid, score: Math.round(num) };
            } else if (VALID_TIER_RE.test(rawVal)) {
              upsertEntry = { id: cid, tier: rawVal.toUpperCase() };
            } else {
              throw new Error('请输入 0~100 的数字，或 S+/S/S- ~ D+/D/D- / F 评级');
            }
            await api?.updateWeightProfile?.({ gameId: state.selectedWeightGame, profileId: id, patch: { upsertEntry } });
            showToast(`已更新「${cid}」权重`);
          },
        });
      } else if (op === 'export') {
        await api?.exportWeightProfile?.(state.selectedWeightGame, id);
      } else if (op === 'deploy') {
        if (!hasNativeDeployConfirm) {
          const isVerified = Boolean(prof?.digestVerified || prof?.verified);
          const warnLines = [];
          if (!isVerified) warnLines.push('该模型文件未匹配官方已知 SHA-256。');
          warnLines.push('若目标目录存在同名模型文件，同步将会覆盖原文件。');
          const ok = await openConfirmModal({ title: '确认同步到 SpireAdvisor 目录', message: warnLines.join('\n') + '\n\n确认继续同步吗？', confirmLabel: '确认同步' });
          if (!ok) return;
        }
        await api?.deployWeightToSpireAdvisor?.(state.selectedWeightGame, id);
      } else if (op === 'delete') {
        await api?.deleteWeightProfile?.(state.selectedWeightGame, id);
      }
    });
  });

  // Companion bottom details drawer inside e-ink
  const railDrawer = $('#rail-drawer');
  const drawerToggle = $('#btn-drawer-toggle');
  drawerToggle?.addEventListener('click', () => {
    const c = railDrawer.classList.toggle('collapsed');
    drawerToggle.textContent = c ? '展开 ▴' : '收起 ▾';
  });
  document.querySelectorAll('.dtab').forEach((tab) => {
    tab.addEventListener('click', () => {
      railDrawer.classList.remove('collapsed');
      drawerToggle.textContent = '收起 ▾';
      document.querySelectorAll('.dtab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      ['raw', 'actions', 'notes'].forEach((id) => {
        $('#dtab-' + id).hidden = tab.dataset.dtab !== id;
      });
    });
  });

  // Playbook view actions
  $('#playbook-game-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-pbgame]');
    if (!btn) return;
    userPickedPbGame = true;
    state.selectedPbGame = btn.dataset.pbgame;
    api?.getPlaybook?.(state.selectedPbGame).catch((err) => showToast(err.message, 'error'));
  });
  $('#btn-reflect-now')?.addEventListener('click', () => {
    if (!state.desk?.connected || !state.desk?.gameId) {
      showToast('当前未连接游戏，暂无可复盘的实时战报', 'warn');
      return;
    }
    if (state.selectedPbGame !== state.desk.gameId) {
      showToast(`当前攻略页与正在连接的《${state.desk.gameDisplayName || state.desk.game}》不一致，请先切回对应攻略页`, 'warn');
      return;
    }
    runAction($('#btn-reflect-now'), async () => {
      await api?.reflectNow?.(state.selectedPbGame);
      showToast('复盘已完成并写入攻略本');
    });
  });
  $('#playbook-add-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api?.addPlaybookEntry?.({
        gameId: state.selectedPbGame,
        title: $('#pb-title').value.trim(),
        situation: $('#pb-situation').value.trim(),
        lesson: $('#pb-lesson').value.trim(),
        evidence: $('#pb-evidence').value.trim(),
        outcome: $('#pb-outcome')?.value || 'manual',
        pinned: $('#pb-pinned').checked,
      });
      $('#pb-title').value = '';
      $('#pb-lesson').value = '';
      $('#pb-evidence').value = '';
      $('#pb-pinned').checked = false;
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  $('#playbook-list')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-pb-op]');
    if (!btn) return;
    const op = btn.dataset.pbOp;
    const id = btn.dataset.id;
    if (op === 'studio') {
      const entry = state.activePlaybook?.entries?.find(x=>x.id===id);
      if (entry) creative.fork({kind:'guide',gameId:state.activePlaybook.gameId,title:entry.title,description:'',
        body:{situation:entry.situation,lesson:entry.lesson,weight:entry.weight}});
      return;
    }
    await runAction(btn, async () => {
      if (op === 'pin') {
        await api?.updatePlaybookEntry?.({ gameId: state.selectedPbGame, entryId: id, patch: { pinned: btn.dataset.val === 'true' } });
      } else if (op === 'weight') {
        const cur = state.activePlaybook?.entries?.find((x) => x.id === id);
        if (!cur) return;
        await openFormModal({
          title: `调整反思权重 · ${cur.title || ''}`,
          description: '权重越高越优先带入下局（未过关 2.0，中途放弃 1.8，手写 1.5，通关 1.0）。',
          fields: [{ name: 'weight', label: '权重数值（0.5 ~ 5.0）', type: 'number', min: 0.5, max: 5.0, step: 0.1, value: String(cur.weight ?? 1.5), required: true }],
          submitLabel: '保存权重',
          onSubmit: async (vals) => {
            const rawW = String(vals.weight ?? '').trim();
            if (rawW === '') throw new Error('权重不能为空');
            const w = Number(rawW);
            if (!Number.isFinite(w) || w < 0.5 || w > 5.0) throw new Error('权重必须是 0.5 到 5.0 之间的数字');
            await api?.updatePlaybookEntry?.({ gameId: state.selectedPbGame, entryId: id, patch: { weight: Number(w.toFixed(1)) } });
            showToast('反思权重已更新');
          },
        });
      } else if (op === 'toggle') {
        await api?.updatePlaybookEntry?.({ gameId: state.selectedPbGame, entryId: id, patch: { enabled: btn.dataset.val === 'true' } });
      } else if (op === 'delete') {
        await api?.deletePlaybookEntry?.(state.selectedPbGame, id);
      } else if (op === 'edit') {
        const cur = state.activePlaybook?.entries?.find((x) => x.id === id);
        if (!cur) return;
        await openFormModal({
          title: '编辑攻略条目',
          fields: [
            { name: 'title', label: '简短标题', type: 'text', value: cur.title || '', maxLength: 48, required: true },
            { name: 'situation', label: '适用局面', type: 'text', value: cur.situation || '', maxLength: 40 },
            { name: 'lesson', label: '具体教训（下局会自动带给 AI）', type: 'textarea', rows: 4, value: cur.lesson || '', maxLength: 220, required: true },
          ],
          submitLabel: '保存修改',
          onSubmit: async (vals) => {
            const title = String(vals.title || '').trim();
            const lesson = String(vals.lesson || '').trim();
            const situation = String(vals.situation || '').trim();
            if (!title) throw new Error('标题不能为空');
            if (!lesson) throw new Error('具体教训不能为空');
            await api?.updatePlaybookEntry?.({ gameId: state.selectedPbGame, entryId: id, patch: { title, situation, lesson } });
            showToast('攻略内容已保存');
          },
        });
      }
    });
  });

  // Model & MCP settings
  $('#cfg-base')?.addEventListener('input', () => {
    if (modelDrafts[currentProviderDraftKey]) modelDrafts[currentProviderDraftKey].baseUrl = $('#cfg-base').value;
  });
  $('#cfg-model')?.addEventListener('input', () => {
    if (modelDrafts[currentProviderDraftKey]) modelDrafts[currentProviderDraftKey].model = $('#cfg-model').value;
  });
  $('#cfg-provider')?.addEventListener('change', (e) => {
    if (modelDrafts[currentProviderDraftKey]) {
      modelDrafts[currentProviderDraftKey] = { baseUrl: $('#cfg-base').value, model: $('#cfg-model').value };
    }
    const next = e.target.value;
    currentProviderDraftKey = next;
    const draft = modelDrafts[next];
    if (draft && (next === 'openai' || next === 'ollama')) {
      $('#cfg-base').value = draft.baseUrl || (next === 'ollama' ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1');
      $('#cfg-model').value = draft.model || (next === 'ollama' ? 'qwen2.5:7b' : 'gpt-4o-mini');
    }
  });

  function setCfgStatus(text, tone = '') {
    const el = $('#cfg-status');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('ok', 'warn', 'error');
    if (tone) el.classList.add(tone);
  }

  $('#model-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await runAction($('#btn-save-model'), async () => {
      try {
        const res = await api?.saveModelConfig?.({
          provider: $('#cfg-provider').value,
          baseUrl: $('#cfg-base').value.trim(),
          model: $('#cfg-model').value.trim(),
          apiKey: $('#cfg-key').value.trim(),
          clearKey: $('#clear-key').checked,
          planEnabled: $('#cfg-plan').checked,
          fastMode: $('#cfg-fast').checked,
          autoDockOnLaunch: $('#cfg-autodock').checked,
        });
        $('#cfg-key').value = '';
        $('#clear-key').checked = false;
        creative.configChanged();
        const prov = $('#cfg-provider').value;
        const cleanBase = $('#cfg-base').value.trim().replace(/\/+$/, '');
        const cleanModel = $('#cfg-model').value.trim();
        if (prov === 'openai' || prov === 'ollama') {
          $('#cfg-base').value = cleanBase;
          $('#cfg-model').value = cleanModel;
        }
        if (modelDrafts[prov]) modelDrafts[prov] = { baseUrl: cleanBase, model: cleanModel };
        if (res?.keyCleared) {
          setCfgStatus(res.message || '接口地址已变更，旧加密密钥已清除', 'warn');
          showToast(res.message || '接口地址已变更，旧加密密钥已自动清除', 'warn', 7000);
        } else {
          setCfgStatus(res?.message || '大脑配置已安全保存', 'ok');
        }
      } catch (err) {
        setCfgStatus(`保存失败：${err.message}`, 'error');
        throw err;
      }
    });
  });

  async function persistUiPref(patch) {
    state.uiPrefs = { ...state.uiPrefs, ...patch };
    applyUiPrefsToDom();
    if (!api?.saveUiPrefs) return;
    try {
      const res = await api.saveUiPrefs(patch);
      if (res?.uiPrefs) {
        state.uiPrefs = { ...state.uiPrefs, ...res.uiPrefs };
        applyUiPrefsToDom();
      }
      if (patch.soundEnabled === true) playFx('chime');
    } catch (err) {
      showToast('保存体验偏好失败：' + err.message, 'error');
    }
  }
  $('#pref-animations')?.addEventListener('change', (e) => persistUiPref({ animationsEnabled: e.target.checked }));
  $('#pref-reduce-motion')?.addEventListener('change', (e) => persistUiPref({ reduceMotion: e.target.checked }));
  $('#pref-sound')?.addEventListener('change', (e) => persistUiPref({ soundEnabled: e.target.checked }));

  $('#btn-mcp-toggle')?.addEventListener('click', () => {
    const port = Number($('#mcp-port').value) || 18765;
    runAction($('#btn-mcp-toggle'), () => api?.toggleMcp?.(!state.mcp?.running, port));
  });
  $('#btn-rotate-mcp')?.addEventListener('click', () => runAction($('#btn-rotate-mcp'), () => api?.rotateMcpToken?.()));
  $('#btn-copy-mcp-http')?.addEventListener('click', () => runAction($('#btn-copy-mcp-http'), () => api?.copyMcpSnippet?.('http')));
  $('#btn-copy-mcp-stdio')?.addEventListener('click', () => runAction($('#btn-copy-mcp-stdio'), () => api?.copyMcpSnippet?.('stdio')));

  async function runUpdate(btn, action, label) {
    const out = $('#update-msg');
    out.textContent = `正在执行：${label}…`;
    await runAction(btn, async () => {
      try {
        const res = await api?.hotUpdate?.(action, $('#release-url').value.trim());
        out.textContent = res?.message || `${label}完成`;
      } catch (err) {
        out.textContent = `${label}失败：${err.message}`;
        throw err;
      }
    });
  }
  $('#btn-check-update')?.addEventListener('click', () => runUpdate($('#btn-check-update'), 'check', '检查更新'));
  $('#btn-pull-update')?.addEventListener('click', () => runUpdate($('#btn-pull-update'), 'pull', '导入 / 拉取签名包'));
  $('#btn-rollback')?.addEventListener('click', () => runUpdate($('#btn-rollback'), 'rollback', '回滚至内置版'));

  // ==================== 订阅壳层 desk-state 事件 ====================
  if (api?.onEvent) {
    api.onEvent((type, data) => {
      if (type !== 'desk') return;
      state.desk = data;
      state.mode = data.mode;
      state.paused = data.paused;
      state.notes = data.notes || [];
      state.savingsPercent = data.stats?.savedPercent || 0;
      if (Array.isArray(data.games)) state.games = data.games;
      if (Object.prototype.hasOwnProperty.call(data, 'installProgress')) {
        state.installProgress = data.installProgress || null;
        syncInstallModalProgress();
      }
      state.launchStatus = data.launchStatus || '';
      if (Object.prototype.hasOwnProperty.call(data, 'launchProgress')) {
        state.launchProgress = data.launchProgress || null;
        if (state.launchProgress?.active) {
          dismissedLaunchKey = '';
          clearTimeout(curtainReadyHideTimer);
          if (state.view !== 'play') {
            clearCurtainPreview();
            setView('play');
          }
        }
      }
      if (data.bootMeta) state.bootMeta = { ...state.bootMeta, ...data.bootMeta };
      if (typeof data.isSelfCheck === 'boolean') state.isSelfCheck = data.isSelfCheck;
      if (data.uiPrefs) state.uiPrefs = { ...state.uiPrefs, ...data.uiPrefs };
      if (data.dock) state.dock = data.dock;
      if (data.mcp) state.mcp = data.mcp;
      if (data.playbookCounts) state.playbookCounts = data.playbookCounts;
      if (Object.prototype.hasOwnProperty.call(data, 'livePlaybook')) {
        hasLivePlaybookField = true;
        hasNativeDeployConfirm = true;
        state.livePlaybook = data.connected && data.gameId ? data.livePlaybook || null : null;
      } else if (!data.connected || !data.gameId) {
        state.livePlaybook = null;
      }
      if (data.activePlaybook) {
        if (!userPickedPbGame || data.activePlaybook.gameId === state.selectedPbGame) {
          state.activePlaybook = data.activePlaybook;
          if (!userPickedPbGame && data.activePlaybook.gameId) state.selectedPbGame = data.activePlaybook.gameId;
        }
      }
      if (data.weightCounts) state.weightCounts = data.weightCounts;
      if (data.activeWeights) {
        if (Object.prototype.hasOwnProperty.call(data.activeWeights, 'readError')) hasNativeDeployConfirm = true;
        if (!userPickedWeightGame || data.activeWeights.gameId === state.selectedWeightGame) {
          state.activeWeights = data.activeWeights;
          if (!userPickedWeightGame && data.activeWeights.gameId) state.selectedWeightGame = data.activeWeights.gameId;
        }
      }
      if (data.toast) {
        if (data.toast !== lastShellToast) {
          lastShellToast = data.toast;
          showToast(data.toast);
        }
      } else {
        lastShellToast = '';
      }

      if (lastSession !== data.sessionId || (data.runId && lastRunId && lastRunId !== data.runId)) {
        const sessionChanged = lastSession !== data.sessionId;
        lastSession = data.sessionId;
        lastRunId = data.runId || '';
        state.receipts = [];
        lastReceiptId = '';
        lastProposalId = '';
        if (sessionChanged) autoSwitchedToPlay = false;
      } else if (data.runId && !lastRunId) {
        lastRunId = data.runId;
      }
      if (!data.connected) {
        state.livePlaybook = null;
        state.receipts = [];
        lastReceiptId = '';
        lastProposalId = '';
        autoSwitchedToPlay = false;
      }
      if (data.connected && data.game && !autoSwitchedToPlay) {
        autoSwitchedToPlay = true;
        setView('play');
      }
      if (data.lastResult && data.lastResult.id !== lastReceiptId) {
        lastReceiptId = data.lastResult.id;
        if (data.lastResult.uncertain || data.lastResult.status === 'uncertain') playFx('alert');
        state.receipts.unshift({ ...data.lastResult, text: `#${data.runSent || data.sent} ${formatReceiptCn(data.lastResult)}` });
        state.receipts = state.receipts.slice(0, 30);
      }

      if (!initCfg && data.update?.config) {
        initCfg = true;
        const c = data.update.config;
        currentProviderDraftKey = c.provider || 'openai';
        if (c.provider === 'openai' || c.provider === 'ollama') {
          modelDrafts[c.provider] = { baseUrl: c.baseUrl || '', model: c.model || '' };
        }
        $('#cfg-provider').value = c.provider;
        $('#cfg-base').value = c.baseUrl;
        $('#cfg-model').value = c.model;
        $('#cfg-plan').checked = c.planEnabled !== false;
        $('#cfg-fast').checked = c.fastMode !== false;
        $('#cfg-autodock').checked = c.autoDockOnLaunch !== false;
        $('#release-url').value = data.update.source || '';
        setCfgStatus(c.hasKey ? `已加密保存密钥（当前模型：${c.model}）` : c.enabled ? '已配置' : '真实游戏需先保存大脑配置或开启 MCP');
      }

      if (!bootSplashHandled) {
        bootSplashHandled = true;
        playBootSplash(false);
      }

      renderAll();
    });
  }

  window.hubReady = true;
  if (api?.requestState) api.requestState().catch(() => {});
})();
