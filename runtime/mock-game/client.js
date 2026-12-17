'use strict';

/**
 * 独立模拟回合制卡牌游戏测试端（类《杀戮尖塔 2》战斗节奏）
 * 支持常规 20 回合测试，以及 v0.3.0 的「第 3 张牌意外抽新牌」突变刹车测试与终局复盘测试。
 */
class MockSpireGameClient {
  constructor(options = {}) {
    this.gameName = options.gameName || 'MockSpire 2 (Protocol Test)';
    this.url = options.url || 'ws://127.0.0.1:8000';
    this.mutationMode = options.mutationMode || ''; // '' | 'draw-on-third'
    this.mutationRound = Number(options.mutationRound || 1);
    this.ws = null;
    this._connEpoch = 0;
    this._wsHandlers = null;
    this._pendingReject = null;
    this.maxHistory = Number.isInteger(options.maxHistory) && options.maxHistory > 0 ? options.maxHistory : 500;
    this.customSend = options.send || null;
    this.round = 1;
    this.playerHp = 80;
    this.block = 0;
    this.energy = 3;
    this.enemyHp = 120;
    this.enemyIntent = '攻击 12';
    this.hand = ['strike_1', 'defend_1', 'bash_1'];
    this.cardsPlayedThisRound = 0;
    this.mutationTriggered = false;
    this.registered = new Map();
    this.receivedActions = [];
    this.processedIds = new Set();
    this.onMessageSent = options.onMessageSent || null;
  }

  _send(payload) {
    const text = JSON.stringify(payload);
    if (this.onMessageSent) this.onMessageSent(payload);
    if (this.customSend) {
      this.customSend(text);
    } else if (this.ws && this.ws.readyState === 1) {
      this.ws.send(text);
    }
  }

  connect() {
    this.disconnect();
    const epoch = ++this._connEpoch;
    if (this.customSend) {
      this.startSession();
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const WS = globalThis.WebSocket;
      if (!WS) return reject(new Error('当前 Node 环境缺少全局 WebSocket'));
      const ws = new WS(this.url);
      let settled = false;
      const onOpen = () => {
        if (epoch !== this._connEpoch || this.ws !== ws) {
          try { ws.close(); } catch {}
          return;
        }
        settled = true;
        this._pendingReject = null;
        this.startSession();
        resolve();
      };
      const onMessage = (ev) => {
        if (epoch !== this._connEpoch || this.ws !== ws) return;
        this.handleIncoming(typeof ev.data === 'string' ? ev.data : String(ev.data));
      };
      const onError = (err) => {
        if (epoch !== this._connEpoch || this.ws !== ws) return;
        if (!settled) {
          settled = true;
          this._pendingReject = null;
          reject(err);
        }
      };
      const onClose = () => {
        if (this.ws === ws) {
          this._detachSocket(ws);
          this.ws = null;
        }
        if (!settled) {
          settled = true;
          this._pendingReject = null;
          reject(new Error('模拟游戏连接在建立前已关闭'));
        }
      };
      this.ws = ws;
      this._wsHandlers = { onOpen, onMessage, onError, onClose };
      this._pendingReject = (reason) => {
        if (!settled) {
          settled = true;
          reject(reason);
        }
      };
      ws.addEventListener('open', onOpen);
      ws.addEventListener('message', onMessage);
      ws.addEventListener('error', onError);
      ws.addEventListener('close', onClose);
    });
  }

  _detachSocket(ws) {
    if (!ws || !this._wsHandlers) return;
    const { onOpen, onMessage, onError, onClose } = this._wsHandlers;
    try {
      ws.removeEventListener('open', onOpen);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('error', onError);
      ws.removeEventListener('close', onClose);
    } catch {
      // ignore
    }
    this._wsHandlers = null;
  }

  disconnect() {
    this._connEpoch += 1;
    const rejectPending = this._pendingReject;
    this._pendingReject = null;
    if (rejectPending) {
      rejectPending(new Error('模拟游戏连接已主动断开'));
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      this._detachSocket(old);
      try {
        old.close();
      } catch {
        // ignore
      }
    }
  }

  startSession() {
    this.registered.clear();
    this.processedIds.clear();
    this.receivedActions = [];
    this._send({ command: 'startup', game: this.gameName });
    this.registerTurnActions();
    this.pushContext();
  }

  formatState() {
    return [
      `第 ${this.round} 回合`,
      `玩家血量:${this.playerHp}/80 护甲:${this.block} 能量:${this.energy}/3`,
      `敌人血量:${this.enemyHp}/120 敌人意图:${this.enemyIntent}`,
      `当前手牌:[${this.hand.join(', ')}]`,
    ].join(' | ');
  }

  pushContext(extra = '', silent = true) {
    const msg = extra ? `${this.formatState()} | 事件:${extra}` : this.formatState();
    this._send({
      command: 'context',
      game: this.gameName,
      data: { message: msg, silent },
    });
  }

  triggerGameOver(win = true) {
    const tag = win ? '[MOCK_GAME_OVER:WIN]' : '[MOCK_GAME_OVER:LOSS]';
    this._send({
      command: 'context',
      game: this.gameName,
      data: {
        message: `${tag} 模拟对局已结束（${win ? '胜利通关' : '遗憾落败'}）| 累计回合:${this.round} | 剩余血量:${this.playerHp}/80`,
        silent: false,
      },
    });
  }

  registerTurnActions() {
    const actions = [];
    if (this.hand.length > 0 && this.energy > 0) {
      actions.push({
        name: 'play_card',
        description: '打出一张手牌（消耗 1 能量）',
        schema: {
          type: 'object',
          properties: {
            card_id: { type: 'string', enum: this.hand.slice() },
            target: { type: 'integer', minimum: 0, maximum: 0 },
          },
          required: ['card_id'],
          additionalProperties: false,
        },
      });
    }
    actions.push({
      name: 'end_turn',
      description: '结束当前回合，触发敌人行动并抽新牌',
      schema: {},
    });

    for (const a of actions) this.registered.set(a.name, a);
    this._send({
      command: 'actions/register',
      game: this.gameName,
      data: { actions },
    });
  }

  unregisterActions(names) {
    for (const n of names) this.registered.delete(n);
    this._send({
      command: 'actions/unregister',
      game: this.gameName,
      data: { action_names: names },
    });
  }

  forceDecision({ query = '轮到你出牌或结束回合', ephemeral_context = false, priority = 'medium' } = {}) {
    this._send({
      command: 'actions/force',
      game: this.gameName,
      data: {
        state: this.formatState(),
        query,
        ephemeral_context,
        priority,
        action_names: [...this.registered.keys()],
      },
    });
  }

  handleIncoming(raw) {
    let msg;
    try {
      msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
    if (msg.command !== 'action' || !msg.data || typeof msg.data !== 'object') return;

    const { id, name } = msg.data;
    if (typeof id !== 'string' || !id.trim() || typeof name !== 'string' || !name.trim()) return;
    if (this.processedIds.has(id)) {
      this._send({
        command: 'action/result',
        game: this.gameName,
        data: { id, success: false, message: '重复的动作 ID，已忽略' },
      });
      return;
    }
    this.processedIds.add(id);
    if (this.processedIds.size > this.maxHistory) {
      const oldest = this.processedIds.values().next().value;
      if (oldest !== undefined) this.processedIds.delete(oldest);
    }

    let parsedData = undefined;
    if (typeof msg.data.data === 'string' && msg.data.data.trim()) {
      try {
        parsedData = JSON.parse(msg.data.data);
      } catch {
        this._recordAndReply(id, name, msg.data.data, false, '参数 JSON 解析失败');
        return;
      }
    } else if (msg.data.data && typeof msg.data.data === 'object') {
      parsedData = msg.data.data;
    }

    if (!this.registered.has(name)) {
      this._recordAndReply(id, name, parsedData, false, `动作 ${name} 当前未注册或已被撤销`);
      return;
    }

    if (name === 'play_card') {
      const card = parsedData?.card_id;
      const idx = this.hand.indexOf(card);
      if (idx === -1 || this.energy <= 0) {
        this._recordAndReply(id, name, parsedData, false, `手牌中不存在 ${card} 或能量不足`);
        return;
      }
      this.hand.splice(idx, 1);
      this.energy -= 1;
      this.cardsPlayedThisRound += 1;

      let effect = '';
      if (/defend/i.test(card)) {
        this.block += 8;
        effect = `打出 ${card}，获得 8 点护甲`;
      } else if (/bash/i.test(card)) {
        this.enemyHp = Math.max(0, this.enemyHp - 10);
        effect = `打出 ${card}，对敌人造成 10 点伤害`;
      } else if (/whirlwind/i.test(card)) {
        this.enemyHp = Math.max(0, this.enemyHp - 14);
        effect = `打出 ${card}，横扫造成 14 点伤害`;
      } else {
        this.enemyHp = Math.max(0, this.enemyHp - 6);
        effect = `打出 ${card}，对敌人造成 6 点伤害`;
      }

      // Optional v0.3.0 mutation scenario: 3rd card triggers relic draw + bonus energy!
      if (
        this.mutationMode === 'draw-on-third' &&
        !this.mutationTriggered &&
        this.round === this.mutationRound &&
        this.cardsPlayedThisRound === 3
      ) {
        this.mutationTriggered = true;
        this.hand.push('whirlwind_bonus');
        this.energy += 1;
        effect += '；遗物触发，额外摸到 whirlwind_bonus 并回复 1 点能量！';
      }

      this._recordAndReply(id, name, parsedData, true, effect);
      if (this.energy <= 0 || this.hand.length === 0) {
        this.unregisterActions(['play_card']);
      } else {
        this.registerTurnActions();
      }
      this.pushContext(effect);
      return;
    }

    if (name === 'end_turn') {
      const dmg = Math.max(0, 12 - this.block);
      this.playerHp = Math.max(1, this.playerHp - dmg);
      this.round += 1;
      this.block = 0;
      this.energy = 3;
      this.cardsPlayedThisRound = 0;
      this.hand = [`strike_${this.round}`, `defend_${this.round}`, `bash_${this.round}`];
      if (this.enemyHp <= 0) this.enemyHp = 120;
      this.enemyIntent = this.round % 2 === 0 ? '强化 + 攻击 10' : '攻击 12';
      const msgText = `回合结束，受 ${dmg} 点伤害，进入第 ${this.round} 回合`;
      this._recordAndReply(id, name, parsedData, true, msgText);
      this.registerTurnActions();
      this.pushContext(msgText);
      return;
    }

    this._recordAndReply(id, name, parsedData, false, `未知动作 ${name}`);
  }

  _recordAndReply(id, name, data, success, message) {
    this.receivedActions.push({
      id,
      name,
      data,
      success,
      message,
      round: this.round,
      at: Date.now(),
    });
    if (this.receivedActions.length > this.maxHistory) {
      this.receivedActions.splice(0, this.receivedActions.length - this.maxHistory);
    }
    this._send({
      command: 'action/result',
      game: this.gameName,
      data: { id, success, message },
    });
  }
}

if (require.main === module) {
  const url = process.argv[2] || 'ws://127.0.0.1:8000';
  const client = new MockSpireGameClient({ url });
  client
    .connect()
    .then(() => {
      console.log(`[MockSpire] 已连接到 ${url}，发送首回合强制决策`);
      client.forceDecision();
    })
    .catch((err) => {
      console.error(`[MockSpire] 连接失败: ${err.message}`);
      process.exit(1);
    });
}

module.exports = { MockSpireGameClient };
