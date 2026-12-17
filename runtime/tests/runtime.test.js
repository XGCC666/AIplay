'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const {
  SHELL_API_VERSION,
  MODES,
  checkHotUpdateCompatibility,
  createSnapshot,
  canDispatchProposal,
} = require('../contracts');
const { validateActionData } = require('../brain/validator');
const { ContextCompressor } = require('../brain/compressor');
const { DecisionBrain } = require('../brain/brain');
test('AIplay: a reward score is excluded from both the combat prompt and fixed-rule move', () => {
  const {fixedRuleStrategy} = require('../brain/brain');
  const guidance = {policy:{scope:'reward'},summaryText:'选牌偏好',matched:[{card:'strike',score:0},{card:'defend',score:99}]};
  const compressor = new ContextCompressor({weightGuidance:guidance});
  const action = {name:'play_card',schema:{properties:{card_id:{enum:['strike','defend']}}}};
  const snapshot = {game:'MockSpire',stateVersion:1,actions:[action,{name:'select_card'}],context:['战斗 打击可斩杀'],force:{action_names:['play_card']}};
  const combat=compressor.buildPayload(snapshot);
  assert.equal(combat.payload.weightGuidance,undefined);
  assert.equal(fixedRuleStrategy(snapshot,combat.legalActions,{weightGuidance:guidance}).data.card_id,'strike');
  snapshot.force={action_names:['select_card'],state:'选牌 打击 防御'};
  assert.equal(compressor.buildPayload(snapshot).payload.weightGuidance,'选牌偏好');
});
const { MockSpireGameClient } = require('../mock-game/client');
const {
  translateAction,
  translateCardNameForDisplay,
  extractChineseVitals,
  formatReceiptChinese,
  parseSts2HandMap,
} = require('../brain/translator');

test('hot-update manifest passes current shell API and blocks incompatible future shell API', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'runtime-manifest.json'), 'utf8')
  );
  const ok = checkHotUpdateCompatibility(manifest, SHELL_API_VERSION);
  assert.equal(ok.ok, true);
  assert.equal(ok.runtimeVersion, manifest.runtimeVersion);

  const future = { ...manifest, minShellApiVersion: SHELL_API_VERSION + 1, maxShellApiVersion: SHELL_API_VERSION + 1 };
  const blocked = checkHotUpdateCompatibility(future, SHELL_API_VERSION);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.needsShellUpgrade, true);
});

test('JSON Schema validator catches missing required fields, bad enum, and out-of-range numbers', () => {
  const def = {
    name: 'play_card',
    schema: {
      type: 'object',
      properties: {
        card_id: { type: 'string', enum: ['strike_1', 'defend_1'] },
        target: { type: 'integer', minimum: 0, maximum: 2 },
      },
      required: ['card_id'],
      additionalProperties: false,
    },
  };
  assert.equal(validateActionData(def, { card_id: 'strike_1', target: 0 }).valid, true);
  assert.equal(validateActionData(def, {}).valid, false);
  assert.equal(validateActionData(def, { card_id: 'fireball' }).valid, false);
  assert.equal(validateActionData(def, { card_id: 'strike_1', target: 9 }).valid, false);
  assert.equal(validateActionData(def, { card_id: 'strike_1', extra: 1 }).valid, false);
});

test('brain auto-retries illegal action and succeeds within 2 retries; pauses after 3 consecutive failures', async () => {
  const brain = new DecisionBrain({ provider: 'openai', maxRetries: 2 });
  const snap = createSnapshot({
    sessionId: 'sess-1',
    stateVersion: 1,
    game: 'MockSpire',
    context: ['第 1 回合 | 玩家血量:80 | 敌人意图:攻击 12'],
    actions: [
      {
        name: 'play_card',
        description: '打出卡牌',
        schema: {
          type: 'object',
          properties: { card_id: { type: 'string', enum: ['defend_1'] } },
          required: ['card_id'],
        },
      },
    ],
  });

  // 第一次非法，第二次纠正成功
  let calls = 0;
  const recovered = await brain.propose(snap, {
    mode: MODES.SEMI,
    customModelCall: async () => {
      calls++;
      if (calls === 1) return JSON.stringify({ action: 'play_card', data: { card_id: 'illegal_card' } });
      return JSON.stringify({ action: 'play_card', data: { card_id: 'defend_1' }, reasoning: '已纠错' });
    },
  });
  assert.equal(recovered.status, 'ok');
  assert.equal(recovered.attempts, 2);
  assert.equal(recovered.proposal.data.card_id, 'defend_1');

  // 连续 3 次非法（初次 + 2 次重试）必须暂停，且不返回 proposal
  const paused = await brain.propose(snap, {
    mode: MODES.AUTO,
    customModelCall: async () => JSON.stringify({ action: 'hack_gold', data: {} }),
  });
  assert.equal(paused.status, 'paused');
  assert.equal(paused.attempts, 3);
  assert.equal(paused.proposal, undefined);
});

test('3-mode dispatch guard enforces advisor, semi confirmation, stale stateVersion, unregister, and pause', async () => {
  const brain = new DecisionBrain({ provider: 'fixed-rule' });
  const snapV1 = createSnapshot({
    sessionId: 'sess-guard',
    stateVersion: 1,
    game: 'MockSpire',
    context: ['第 1 回合 | 护甲:0 | 敌人意图:攻击 12'],
    actions: [
      {
        name: 'play_card',
        description: '出牌',
        schema: { type: 'object', properties: { card_id: { type: 'string', enum: ['defend_1'] } }, required: ['card_id'] },
      },
      { name: 'end_turn', description: '结束回合', schema: {} },
    ],
    force: { state: '第 1 回合 | 护甲:0 | 敌人意图:攻击 12', query: '立刻出牌', action_names: ['play_card', 'end_turn'] },
  });

  const { proposal } = await brain.propose(snapV1, { mode: MODES.SEMI });

  // 军师模式：即使收到 force 也绝不发送
  assert.equal(
    canDispatchProposal({ proposal, currentSnapshot: snapV1, currentMode: MODES.ADVISOR, paused: false }).allow,
    false
  );
  // 半自动：未确认不发；确认后放行
  assert.equal(
    canDispatchProposal({ proposal, currentSnapshot: snapV1, currentMode: MODES.SEMI, paused: false }).allow,
    false
  );
  assert.equal(
    canDispatchProposal({
      proposal,
      currentSnapshot: snapV1,
      currentMode: MODES.SEMI,
      paused: false,
      confirmedProposalId: proposal.proposalId,
    }).allow,
    true
  );
  // 局面更新到 v2：旧确认立刻作废
  const snapV2 = createSnapshot({ ...snapV1, stateVersion: 2 });
  assert.equal(
    canDispatchProposal({
      proposal,
      currentSnapshot: snapV2,
      currentMode: MODES.SEMI,
      paused: false,
      confirmedProposalId: proposal.proposalId,
    }).allow,
    false
  );
  // 跨模式提案（半自动生成的提案在全自动下不得直接无确认放行）必须拒绝
  assert.equal(
    canDispatchProposal({ proposal, currentSnapshot: snapV1, currentMode: MODES.AUTO, paused: false }).allow,
    false
  );
  // 全自动模式生成的新提案：未暂停放行，暂停后禁止发送
  const { proposal: autoProposal } = await brain.propose(snapV1, { mode: MODES.AUTO });
  assert.equal(
    canDispatchProposal({ proposal: autoProposal, currentSnapshot: snapV1, currentMode: MODES.AUTO, paused: false }).allow,
    true
  );
  assert.equal(
    canDispatchProposal({ proposal: autoProposal, currentSnapshot: snapV1, currentMode: MODES.AUTO, paused: true }).allow,
    false
  );
});

test('OpenAI-compatible API and local Ollama providers both produce valid proposals via mocked fetch', async () => {
  const snap = createSnapshot({
    sessionId: 'sess-llm',
    stateVersion: 1,
    game: 'Slay the Spire 2',
    context: ['第 1 回合 | 能量:3'],
    actions: [{ name: 'end_turn', description: '结束回合', schema: {} }],
  });

  const openaiBrain = new DecisionBrain({
    provider: 'openai',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test',
    model: 'gpt-4o-mini',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.example.com/v1/chat/completions');
      assert.equal(init.headers.Authorization, 'Bearer sk-test');
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"action":"end_turn","reasoning":"测试外部API"}' } }],
        }),
      };
    },
  });
  const resOpenAi = await openaiBrain.propose(snap);
  assert.equal(resOpenAi.status, 'ok');
  assert.equal(resOpenAi.proposal.actionName, 'end_turn');

  const ollamaBrain = new DecisionBrain({
    provider: 'ollama',
    ollamaUrl: 'http://127.0.0.1:11434',
    model: 'qwen2.5:7b',
    fetchImpl: async (url) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/chat');
      return {
        ok: true,
        json: async () => ({
          message: { content: '{"action":"end_turn","reasoning":"测试本地Ollama"}' },
        }),
      };
    },
  });
  const resOllama = await ollamaBrain.propose(snap);
  assert.equal(resOllama.status, 'ok');
  assert.equal(resOllama.proposal.actionName, 'end_turn');
});

test('20-round MockSpire protocol loop aligns 20/20 action IDs and saves >= 30% input tokens with 0 omitted actions', async () => {
  const compressor = new ContextCompressor();
  const brain = new DecisionBrain({ provider: 'fixed-rule', compressor });

  // 轻量级本地协议桥（模拟壳层会话状态机）
  const sessionId = 'sess-e2e-20';
  let stateVersion = 0;
  let currentGame = '';
  let registered = new Map();
  let contextLog = [];
  let pendingForce = null;
  const hubSentLog = [];
  const hubReceipts = [];

  const mockGame = new MockSpireGameClient({
    send: (raw) => {
      const msg = JSON.parse(raw);
      if (msg.command === 'startup') {
        currentGame = msg.game;
        registered.clear();
        stateVersion++;
      } else if (msg.command === 'actions/register') {
        for (const a of msg.data.actions) registered.set(a.name, a);
        stateVersion++;
      } else if (msg.command === 'actions/unregister') {
        for (const n of msg.data.action_names) registered.delete(n);
        stateVersion++;
      } else if (msg.command === 'context') {
        contextLog.push(msg.data.message);
        brain.recordGameEvent(msg.data.message);
        stateVersion++;
      } else if (msg.command === 'actions/force') {
        pendingForce = msg.data;
        stateVersion++;
      } else if (msg.command === 'action/result') {
        hubReceipts.push(msg.data);
      }
    },
  });

  await mockGame.connect();

  for (let turn = 1; turn <= 20; turn++) {
    mockGame.forceDecision({ query: `第 ${turn} 次决策` });
    const snap = createSnapshot({
      sessionId,
      stateVersion,
      game: currentGame,
      context: contextLog.slice(-1),
      actions: [...registered.values()],
      force: pendingForce,
    });

    const expectedLegal = compressor.selectLegalActions(snap);
    const { payload } = compressor.buildPayload(snap);
    // 校验合法动作 0 遗漏
    assert.equal(payload.legalActions.length, expectedLegal.length);

    const res = await brain.propose(snap, { mode: MODES.AUTO });
    assert.equal(res.status, 'ok');

    const gate = canDispatchProposal({
      proposal: res.proposal,
      currentSnapshot: snap,
      currentMode: MODES.AUTO,
      paused: false,
    });
    assert.equal(gate.allow, true);

    const actionId = randomUUID();
    hubSentLog.push({ id: actionId, name: res.proposal.actionName });
    mockGame.handleIncoming({
      command: 'action',
      data: {
        id: actionId,
        name: res.proposal.actionName,
        data: res.proposal.data !== undefined ? JSON.stringify(res.proposal.data) : undefined,
      },
    });
  }

  // 20/20 动作 ID 严格对齐，且全部执行成功
  assert.equal(mockGame.receivedActions.length, 20);
  assert.equal(hubReceipts.length, 20);
  for (let i = 0; i < 20; i++) {
    assert.equal(mockGame.receivedActions[i].id, hubSentLog[i].id);
    assert.equal(mockGame.receivedActions[i].success, true);
    assert.equal(hubReceipts[i].id, hubSentLog[i].id);
    assert.equal(hubReceipts[i].success, true);
  }

  // 额外验证重复动作 ID 被游戏端安全拦截
  const dupId = hubSentLog[0].id;
  const beforeReceipts = hubReceipts.length;
  mockGame.handleIncoming({ command: 'action', data: { id: dupId, name: 'end_turn' } });
  assert.equal(hubReceipts.length, beforeReceipts + 1);
  assert.equal(hubReceipts.at(-1).success, false);

  // 校验 20 回合累计输入 Token 较全历史下降 >= 30%
  const report = compressor.getSavingsReport();
  assert.ok(
    report.savedPercent >= 30,
    `期望 Token 节省 >= 30%，实际为 ${report.savedPercent}% (base=${report.baselineFullHistoryTokens}, comp=${report.compressedInputTokens})`
  );
});

test('v0.6.0 R1: multi-step plan keeps true slot index & raw card name, deduplicates within-plan instances, and stops right after draw cards', async () => {
  const stsState = [
    '## You are in combat',
    '### It is currently round 1',
    '# You currently have 3 Energy',
    '## Cards in hand',
    '- `0`: Bash (2 Energy, Deal 8 damage and apply 2 Vulnerable)',
    '- `2`: Pommel Strike (1 Energy, Deal 9 damage. Draw 1 card.)',
    '- `5`: Cleave (1 Energy, Deal 8 damage to ALL enemies)',
    '- `6`: Strike (1 Energy, Deal 6 damage)',
    '- `7`: Strike (1 Energy, Deal 6 damage)',
  ].join('\n');

  const snap = createSnapshot({
    sessionId: 'sess-r1',
    stateVersion: 1,
    game: 'Slay The Spire 2',
    context: [stsState],
    actions: [
      {
        name: 'play_card',
        description: 'Play a card',
        schema: {
          type: 'object',
          properties: {
            card_index: { type: 'integer', minimum: 0, maximum: 9 },
            enemy_index: { type: 'integer', minimum: 0, maximum: 2 },
          },
          required: ['card_index'],
        },
      },
      { name: 'end_turn', description: 'End turn', schema: {} },
    ],
  });

  const brain = new DecisionBrain({ provider: 'openai', planEnabled: true });

  // 1) Draw card (Pommel Strike at slot 2) MUST truncate any planned post-draw step (Cleave / end_turn)
  const resDraw = await brain.propose(snap, {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () =>
      JSON.stringify({
        steps: [
          { action: 'play_card', data: { card_index: 0, enemy_index: 0 }, expectedCardName: '痛击' },
          { action: 'play_card', data: { card_index: 2, enemy_index: 0 } },
          { action: 'play_card', data: { card_index: 5 } },
          { action: 'end_turn' },
        ],
        reasoning: '先痛击易伤再剑柄抽牌',
      }),
  });
  assert.equal(resDraw.status, 'ok');
  assert.equal(resDraw.proposal.steps.length, 2, 'must stop immediately after draw card Pommel Strike');
  assert.equal(resDraw.proposal.steps[0].expectedSlotIndex, 0);
  assert.equal(resDraw.proposal.steps[0].expectedCardName, 'Bash', 'must preserve raw English name for shell matching');
  assert.equal(resDraw.proposal.steps[0].displayName, '打出「痛击」 → 目标 1');
  assert.equal(resDraw.proposal.steps[1].expectedSlotIndex, 2);
  assert.equal(resDraw.proposal.steps[1].expectedCardName, 'Pommel Strike');

  // 2) Duplicate card_index slot OR duplicate identical card name (Strike at slots 6 & 7) must cap safely; next turn can still play Bash again!
  const resDup = await brain.propose(snap, {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () =>
      JSON.stringify({
        steps: [
          { action: 'play_card', data: { card_index: 0, enemy_index: 0 } },
          { action: 'play_card', data: { card_index: 0, enemy_index: 0 } },
        ],
        reasoning: '重复槽位测试',
      }),
  });
  assert.equal(resDup.status, 'ok');
  assert.equal(resDup.proposal.steps.length, 1, 'must drop duplicate slot within same plan');

  const resAmbiguous = await brain.propose(snap, {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () =>
      JSON.stringify({
        steps: [
          { action: 'play_card', data: { card_index: 0, enemy_index: 0 } },
          { action: 'play_card', data: { card_index: 6, enemy_index: 0 } },
        ],
        reasoning: '同名手牌歧义测试',
      }),
  });
  assert.equal(resAmbiguous.status, 'ok');
  assert.equal(resAmbiguous.proposal.steps.length, 1, 'duplicate identical card name Strike in hand should cap before ambiguous follow-up');

  // 3) MockSpire card_id within-plan dedup must not ban same card_id in a subsequent turn
  const mockSnap = createSnapshot({
    sessionId: 'sess-r1-mock',
    stateVersion: 1,
    game: 'MockSpire',
    context: ['第 1 回合 | 能量:3'],
    actions: [
      {
        name: 'play_card',
        schema: { type: 'object', properties: { card_id: { type: 'string', enum: ['strike_1', 'defend_1'] } }, required: ['card_id'] },
      },
      { name: 'end_turn', schema: {} },
    ],
  });
  const resIdDup = await brain.propose(mockSnap, {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () =>
      JSON.stringify({
        steps: [
          { action: 'play_card', data: { card_id: 'strike_1' } },
          { action: 'play_card', data: { card_id: 'strike_1' } },
          { action: 'end_turn' },
        ],
      }),
  });
  assert.equal(resIdDup.proposal.steps.length, 1);
  // Next turn can still play strike_1 normally
  const resNextTurn = await brain.propose(createSnapshot({ ...mockSnap, stateVersion: 2 }), {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () => JSON.stringify({ steps: [{ action: 'play_card', data: { card_id: 'strike_1' } }, { action: 'end_turn' }] }),
  });
  assert.equal(resNextTurn.proposal.steps.length, 2);
});

test('v0.6.0 R2: Balatro prompt prioritizes clearing blind over interest and includes $25 economy & reroll discipline', async () => {
  const brain = new DecisionBrain({ provider: 'openai' });
  const snap = createSnapshot({
    sessionId: 'sess-bal',
    stateVersion: 1,
    game: 'Balatro (小丑牌)',
    context: ['【小丑牌 · SELECTING_HAND】底注 Ante 3 | 第 7 回合 | 金币 $24 | 目标 2,800 分，当前 1,200 分 | 剩余出牌: 2 | 剩余弃牌: 2'],
    actions: [
      { name: 'play_cards', description: '打出牌型', schema: { type: 'object', properties: { cards: { type: 'array' } }, required: ['cards'] } },
      { name: 'discard_cards', description: '弃牌', schema: { type: 'object', properties: { cards: { type: 'array' } }, required: ['cards'] } },
    ],
  });
  let capturedSystem = '';
  const res = await brain.propose(snap, {
    mode: MODES.ADVISOR,
    customModelCall: async (messages) => {
      capturedSystem = messages[0].content;
      return JSON.stringify({ action: 'play_cards', data: { cards: [0, 1] }, displayName: '打出对子', reasoning: '先稳过盲注' });
    },
  });
  assert.equal(res.status, 'ok');
  assert.match(capturedSystem, /过关优先/);
  assert.match(capturedSystem, /\$25/);
  assert.match(capturedSystem, /reroll_shop/);
});

test('v0.6.0 R3: STS2 display-only Chinese translation preserves raw hand map; Balatro parses comma & scientific scores cleanly; uncertain receipt marked clearly', () => {
  const stsText = '## Cards in hand\n- `0`: Strike+\n- `3`: Pommel Strike\n- `7`: UnknownCustomCard';
  const handMap = parseSts2HandMap(stsText);
  assert.equal(handMap.get(0), 'Strike+', 'handMap must stay raw for shell matching');
  assert.equal(handMap.get(3), 'Pommel Strike');
  assert.equal(translateCardNameForDisplay('Strike+'), '打击+');
  assert.equal(translateCardNameForDisplay('Pommel Strike'), '剑柄打击');
  assert.equal(translateCardNameForDisplay('UnknownCustomCard'), 'UnknownCustomCard');
  assert.equal(translateAction('play_card', { card_index: 3, enemy_index: 0 }, stsText), '打出「剑柄打击」 → 目标 1');

  const balComma = extractChineseVitals('【小丑牌 · SELECTING_HAND】底注 Ante 4 | 第 10 回合 | 金币 $-5 | 目标 12,500 分，当前 1,200 分 | 剩余出牌: 3 | 剩余弃牌: 2');
  assert.ok(balComma.some((c) => c.text === '💰 $-5'));
  assert.ok(balComma.some((c) => c.text === '得分 1,200/12,500'));

  const balSci = extractChineseVitals('【小丑牌 · SELECTING_HAND】底注 Ante 12 | 第 34 回合 | 金币 $1,024 | 目标 3.45e+15 分，当前 1.2e11 分 | 剩余出牌: 1 | 剩余弃牌: 0');
  assert.ok(balSci.some((c) => c.text === '💰 $1,024'));
  assert.ok(balSci.some((c) => c.text === '得分 1.2e11/3.45e+15'), `exact scientific text must be preserved, got ${JSON.stringify(balSci)}`);

  const uncertainText = formatReceiptChinese({ success: false, uncertain: true, message: '' }, 'buy_shop_card');
  assert.match(uncertainText, /结果未明/);
  assert.match(uncertainText, /不会重复/);
});

test('v0.6.0 R4: post-assembly prompt budget caps auxiliary context without truncating latestState or legalActions, and bounds reflectRun input', async () => {
  const longEntries = Array.from({ length: 12 }, (_, i) => ({
    title: `超长败局复盘规则第${i + 1}条`,
    situation: '战斗与选牌阶段综合策略复盘',
    lesson: '务必严格控制牌组厚度并在高攻回合优先叠加护甲防止暴毙。'.repeat(6),
    outcome: 'loss',
    weight: 2.5,
    pinned: i === 0,
  }));
  const compressor = new ContextCompressor({
    maxPlaybookChars: 400,
    maxWeightChars: 150,
    maxAuxiliaryChars: 620,
    playbookEntries: longEntries,
    weightGuidance: { summaryText: '权重评估详情：' + 'Bloodletting(S/96) '.repeat(40) },
  });
  for (let i = 0; i < 6; i++) {
    compressor.recordEvent(`历史事件_${i}_` + '很长的回合过程记录'.repeat(20));
    compressor.addStrategyNote(`策略手记_${i}_` + '这是一条很长的临时手记'.repeat(6));
  }
  const uniqueLatest = 'UNIQUE_LATEST_STATE_MUST_NEVER_BE_TRUNCATED_' + 'X'.repeat(500);
  const snap = createSnapshot({
    sessionId: 'sess-budget',
    stateVersion: 3,
    game: 'Slay The Spire 2',
    context: [uniqueLatest],
    actions: [
      { name: 'play_card', description: '打出卡牌', schema: { type: 'object', properties: { card_index: { type: 'integer' } } } },
      { name: 'end_turn', description: '结束回合', schema: {} },
    ],
  });
  const { payload } = compressor.buildPayload(snap);
  const auxLen =
    payload.gamePlaybook.reduce((s, x) => s + x.length, 0) +
    (payload.weightGuidance || '').length +
    payload.rollingSummary.length +
    payload.strategyNotes.reduce((s, x) => s + x.length, 0) +
    payload.recentEvents.reduce((s, x) => s + x.length, 0);

  assert.ok(auxLen <= 620, `assembled auxiliary chars ${auxLen} exceeded budget 620`);
  assert.ok(payload.gamePlaybook.length >= 1, 'top-priority playbook entry must still survive');
  assert.equal(payload.latestState, uniqueLatest, 'latestState must NEVER be truncated');
  assert.equal(payload.legalActions.length, 2, 'legalActions must NEVER be truncated');

  // Also test reflectRun input budgeting
  let capturedReflectUser = '';
  const brain = new DecisionBrain({
    provider: 'openai',
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      capturedReflectUser = body.messages[1].content;
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"lessons":[{"title":"精简牌组","situation":"选牌","lesson":"少拿杂牌","evidence":"第2幕暴毙"}]}' } }],
        }),
      };
    },
  });
  const lessons = await brain.reflectRun(
    {
      gameName: '杀戮尖塔 2',
      outcome: 'loss',
      summary: 'S'.repeat(3000),
      trace: Array.from({ length: 40 }, (_, i) => `T${i}:` + '很长的轨迹记录'.repeat(30)),
    },
    longEntries
  );
  assert.equal(lessons.length, 1);
  const parsedReflect = JSON.parse(capturedReflectUser);
  assert.ok(parsedReflect.summary.length <= 1000);
  assert.ok(parsedReflect.existingPlaybook.join('').length <= 900);
  assert.ok(parsedReflect.recentTrace.join('').length <= 2000);
});

test('v0.6.0 review fixes: step-0 card conflict retries/pauses, step-1 conflict truncates, Chinese alias normalizes, and confirmation title comes from verified card', async () => {
  const stsState = [
    '## You are in combat',
    '### It is currently round 1',
    '# You currently have 3 Energy',
    '## Cards in hand',
    '- `2`: Bash (2 Energy, Deal 8 damage and apply 2 Vulnerable)',
    '- `5`: Cleave (1 Energy, Deal 8 damage to ALL enemies)',
    '- `7`: Strike (1 Energy, Deal 6 damage)',
  ].join('\n');
  const snap = createSnapshot({
    sessionId: 'sess-conflict',
    stateVersion: 1,
    game: 'Slay The Spire 2',
    context: [stsState],
    actions: [
      {
        name: 'play_card',
        schema: {
          type: 'object',
          properties: {
            card_index: { type: 'integer', minimum: 0, maximum: 9 },
            enemy_index: { type: 'integer', minimum: 0, maximum: 2 },
          },
          required: ['card_index'],
        },
      },
      { name: 'end_turn', schema: {} },
    ],
  });

  // 1) Step 0 conflict: slot 2 is Bash, model claims Strike + displayName 「打击」 -> MUST reject & retry!
  const brain = new DecisionBrain({ provider: 'openai', planEnabled: true, maxRetries: 1 });
  let step0Calls = 0;
  const step0Rejected = await brain.propose(snap, {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () => {
      step0Calls++;
      return JSON.stringify({
        steps: [
          { action: 'play_card', data: { card_index: 2, enemy_index: 0 }, expectedCardName: 'Strike', displayName: '打出「打击」' },
          { action: 'end_turn' },
        ],
        reasoning: '错牌提案',
      });
    },
  });
  assert.equal(step0Rejected.status, 'paused', 'step 0 slot/name conflict must reject and pause after retries');
  assert.equal(step0Calls, 2);
  assert.equal(step0Rejected.proposal, undefined);

  // Explicit expectedSlotIndex mismatch on step 0 must also reject
  const slotMismatch = await brain.propose(snap, {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () =>
      JSON.stringify({
        steps: [{ action: 'play_card', data: { card_index: 2 }, expectedSlotIndex: 7 }],
      }),
  });
  assert.equal(slotMismatch.status, 'paused');

  // 2) Step 1 conflict: step 0 valid (slot 2 Bash), step 1 slot 5 is Cleave but model claims Strike -> truncate before step 1!
  const step1Trunc = await brain.propose(snap, {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () =>
      JSON.stringify({
        steps: [
          { action: 'play_card', data: { card_index: 2, enemy_index: 0 }, expectedCardName: 'Bash', displayName: '乱写标题「打击」' },
          { action: 'play_card', data: { card_index: 5 }, expectedCardName: 'Strike', displayName: '打出「打击」' },
          { action: 'end_turn' },
        ],
        reasoning: '次步冲突测试',
      }),
  });
  assert.equal(step1Trunc.status, 'ok');
  assert.equal(step1Trunc.proposal.steps.length, 1, 'conflicting follow-up step must be truncated');
  assert.equal(step1Trunc.proposal.steps[0].expectedCardName, 'Bash');
  assert.equal(step1Trunc.proposal.displayName, '打出「痛击」 → 目标 1', 'confirmation title must come from verified card, not mismatched LLM displayName');

  // 3) Valid Chinese alias 「痛击」 for slot 2 Bash normalizes to raw 'Bash' and allows valid follow-up Cleave
  const aliasOk = await brain.propose(snap, {
    mode: MODES.AUTO,
    allowPlan: true,
    customModelCall: async () =>
      JSON.stringify({
        steps: [
          { action: 'play_card', data: { card_index: 2, enemy_index: 0 }, expectedCardName: '痛击' },
          { action: 'play_card', data: { card_index: 5 }, expectedCardName: '顺劈斩' },
          { action: 'end_turn' },
        ],
        reasoning: '中文别名应归一为英文原名',
      }),
  });
  assert.equal(aliasOk.status, 'ok');
  assert.equal(aliasOk.proposal.steps.length, 3);
  assert.equal(aliasOk.proposal.steps[0].expectedCardName, 'Bash');
  assert.equal(aliasOk.proposal.steps[0].displayName, '打出「痛击」 → 目标 1');
  assert.equal(aliasOk.proposal.steps[1].expectedCardName, 'Cleave');
  assert.equal(aliasOk.proposal.steps[1].displayName, '打出「顺劈斩」');
});

test('v0.6.0 review fixes: offline manual/abandoned reflection wording & tiny auxiliary budget strict cap', async () => {
  const offlineBrain = new DecisionBrain({ provider: 'fixed-rule' });
  const manualLessons = await offlineBrain.reflectRun({ gameName: '杀戮尖塔 2', outcome: 'manual', stageLabel: '第 1 幕 · 第 3 层', summary: '进行中' });
  assert.match(manualLessons[0].title, /阶段手记/);
  assert.ok(!/翻车|战败/.test(manualLessons[0].lesson), 'manual reflection must not claim run failed: ' + manualLessons[0].lesson);
  assert.equal(manualLessons[0].weight, 1.5);

  const abandonedLessons = await offlineBrain.reflectRun({ gameName: '小丑牌', outcome: 'abandoned', stageLabel: '底注 2', summary: '手动重开' });
  assert.match(abandonedLessons[0].title, /中途放弃/);
  assert.equal(abandonedLessons[0].weight, 1.8);

  // Online abandoned prompt must cite 1.8 weight instead of 2.0
  let capturedSystem = '';
  const llmBrain = new DecisionBrain({
    provider: 'openai',
    fetchImpl: async (_url, init) => {
      capturedSystem = JSON.parse(init.body).messages[0].content;
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"lessons":[{"title":"止损","lesson":"稳住前期过渡"}]}' } }] }) };
    },
  });
  await llmBrain.reflectRun({ gameName: '小丑牌', outcome: 'abandoned', summary: '提前重开' }, []);
  assert.match(capturedSystem, /1\.8/);
  assert.ok(!/2\.0/.test(capturedSystem));

  // Tiny maxAuxiliaryChars: 64 MUST strictly cap combined auxiliary chars <= 64 while preserving latestState/query/legalActions
  const tight = new ContextCompressor({
    maxAuxiliaryChars: 64,
    playbookEntries: [{ title: '很长很长的攻略标题', situation: '战斗', lesson: '务必优先叠甲并在高攻回合控制血量损耗不要贪输出'.repeat(3), outcome: 'loss', weight: 2.0 }],
    weightGuidance: { summaryText: '权重摘要：' + 'Bloodletting(S/96) '.repeat(15) },
  });
  tight.recordEvent('旧回合记录'.repeat(20));
  tight.addStrategyNote('长手记'.repeat(20));
  const snap = createSnapshot({
    sessionId: 'sess-tiny',
    stateVersion: 1,
    game: 'Slay The Spire 2',
    context: ['CRITICAL_STATE_TEXT'],
    actions: [{ name: 'end_turn', description: '结束回合', schema: {} }],
  });
  const { payload } = tight.buildPayload(snap);
  const auxLen =
    payload.gamePlaybook.reduce((s, x) => s + x.length, 0) +
    (payload.weightGuidance || '').length +
    payload.rollingSummary.length +
    payload.strategyNotes.reduce((s, x) => s + x.length, 0) +
    payload.recentEvents.reduce((s, x) => s + x.length, 0);
  assert.ok(auxLen <= 64, `expected strict cap <= 64, got ${auxLen}`);
  assert.equal(payload.latestState, 'CRITICAL_STATE_TEXT');
  assert.equal(payload.legalActions.length, 1);
});

test('v0.7.0 audit fix: non-play_card displayName is always derived from validated action + params (anti-spoofing)', async () => {
  const brain = new DecisionBrain({ provider: 'openai', planEnabled: true });
  const snap = createSnapshot({
    sessionId: 'sess-spoof',
    stateVersion: 1,
    game: 'Balatro (小丑牌)',
    context: ['【小丑牌 · SELECTING_HAND】底注 Ante 2 | 第 4 回合 | 金币 $18 | 目标 800 分，当前 200 分 | 剩余出牌: 3 | 剩余弃牌: 2'],
    actions: [
      {
        name: 'discard_cards',
        description: 'Discard selected cards',
        schema: { type: 'object', properties: { cards: { type: 'array', items: { type: 'integer' }, uniqueItems: true } }, required: ['cards'] },
      },
      {
        name: 'sell_joker',
        description: 'Sell a joker',
        schema: { type: 'object', properties: { joker: { type: 'integer', minimum: 0 } }, required: ['joker'] },
      },
      {
        name: 'mystery_action',
        description: 'Custom action',
        schema: { type: 'object', properties: { slot: { type: 'integer' } }, required: ['slot'] },
      },
    ],
  });

  // Model tries to disguise discard_cards as "保留手牌" -> MUST be overridden with real translated action & indices!
  const resDiscard = await brain.propose(snap, {
    mode: MODES.SEMI,
    customModelCall: async () =>
      JSON.stringify({
        action: 'discard_cards',
        data: { cards: [0, 2] },
        displayName: '保留手牌',
        reasoning: '换两张低分牌',
      }),
  });
  assert.equal(resDiscard.status, 'ok');
  assert.equal(resDiscard.proposal.displayName, '弃掉 第 1、第 3 张牌（共 2 张）');
  assert.equal(resDiscard.proposal.steps[0].displayName, '弃掉 第 1、第 3 张牌（共 2 张）');

  // Detailed parameter translations for Balatro & unknown actions
  assert.equal(translateAction('sell_joker', { joker: 1 }), '出售第 2 号小丑牌');
  assert.equal(translateAction('buy_shop_card', { card: 0 }), '购买商店第 1 号位商品');
  assert.equal(translateAction('use_consumable', { consumable: 0, cards: [1, 3] }), '使用第 1 号消耗牌 → 手牌第 2、第 4张');
  assert.equal(translateAction('mystery_action', { slot: 2 }), '执行 mystery_action（slot=2）');
});

test('v0.7.0 audit fix: 0-score weights preserved, 0-energy blocks paid cards in single & multi-step, abandoned tag uses 1.8', async () => {
  const brain = new DecisionBrain({ provider: 'fixed-rule', planEnabled: true });

  // 1) 0-score weight vs 12-score weight: 0 score must NOT become fallback 50 and beat 12!
  const snapWeights = createSnapshot({
    sessionId: 'sess-w0',
    stateVersion: 1,
    game: 'MockSpire',
    context: ['第 1 回合 | 玩家血量:80/80 护甲:10 能量:3/3 | 敌人意图:强化'],
    actions: [
      {
        name: 'play_card',
        schema: { type: 'object', properties: { card_id: { type: 'string', enum: ['strike_1', 'bash_1'] } }, required: ['card_id'] },
      },
      { name: 'end_turn', schema: {} },
    ],
  });
  const resScore = await brain.propose(snapWeights, {
    mode: MODES.AUTO,
    allowPlan: false,
    weightGuidance: {
      matched: [
        { card: 'strike_1', score: 0 },
        { card: 'bash_1', score: 12 },
      ],
    },
  });
  assert.equal(resScore.status, 'ok');
  assert.equal(resScore.proposal.data.card_id, 'bash_1', '12-score card must rank above 0-score card');

  // 2) Energy 0 with paid cards only -> must end_turn (never recommend playing a paid card) in both single & multi-step
  const snapZeroPaid = createSnapshot({
    sessionId: 'sess-e0',
    stateVersion: 1,
    game: 'MockSpire',
    context: ['第 1 回合 | 玩家血量:80/80 护甲:10 能量:0/3 | 敌人意图:强化'],
    actions: [
      {
        name: 'play_card',
        schema: { type: 'object', properties: { card_id: { type: 'string', enum: ['strike_1', 'bash_1'] } }, required: ['card_id'] },
      },
      { name: 'end_turn', schema: {} },
    ],
  });
  const resSingleE0 = await brain.propose(snapZeroPaid, { mode: MODES.AUTO, allowPlan: false });
  assert.equal(resSingleE0.status, 'ok');
  assert.equal(resSingleE0.proposal.actionName, 'end_turn');

  const resPlanE0 = await brain.propose(snapZeroPaid, { mode: MODES.AUTO, allowPlan: true });
  assert.equal(resPlanE0.status, 'ok');
  assert.equal(resPlanE0.proposal.actionName, 'end_turn');
  assert.equal(resPlanE0.proposal.steps.length, 1);

  // Energy 0 with no end_turn and only paid cards -> pause cleanly
  const snapZeroNoEnd = createSnapshot({
    sessionId: 'sess-e0-noend',
    stateVersion: 1,
    game: 'MockSpire',
    context: ['第 1 回合 | 能量:0/3'],
    actions: [
      {
        name: 'play_card',
        schema: { type: 'object', properties: { card_id: { type: 'string', enum: ['strike_1'] } }, required: ['card_id'] },
      },
    ],
  });
  const resPauseE0 = await brain.propose(snapZeroNoEnd, { mode: MODES.AUTO, allowPlan: false });
  assert.equal(resPauseE0.status, 'paused');

  // Energy 0 WITH an explicit 0-cost card -> plays only the free card
  const snapZeroFree = createSnapshot({
    sessionId: 'sess-e0-free',
    stateVersion: 1,
    game: 'MockSpire',
    context: ['第 1 回合 | 能量:0/3 | 手牌: anger_1 (0 Energy), strike_1 (1 Energy)'],
    actions: [
      {
        name: 'play_card',
        schema: { type: 'object', properties: { card_id: { type: 'string', enum: ['strike_1', 'anger_1'] } }, required: ['card_id'] },
      },
      { name: 'end_turn', schema: {} },
    ],
  });
  const resFree = await brain.propose(snapZeroFree, { mode: MODES.AUTO, allowPlan: true });
  assert.equal(resFree.status, 'ok');
  assert.equal(resFree.proposal.data.card_id, 'anger_1');

  // 3) Compressor labels abandoned distinctly as 中途结束 with default weight 1.8
  const comp = new ContextCompressor({
    playbookEntries: [{ title: '提前止损', situation: '商店', lesson: '别硬刷商店', outcome: 'abandoned' }],
  });
  const { payload } = comp.buildPayload(snapWeights);
  assert.match(payload.gamePlaybook[0], /中途结束\|权重1\.8/);
  assert.ok(!/败局避坑/.test(payload.gamePlaybook[0]));
});

test('v0.7.0 audit fix: validator, contracts, mock-game client boundaries & UI invariants', () => {
  // 1) Validator: bad regex rejected, uniqueItems enforced, extra params on empty-schema end_turn rejected
  assert.equal(
    validateActionData(
      { name: 'tag', schema: { type: 'object', properties: { code: { type: 'string', pattern: '[invalid(' } } } },
      { code: 'abc' }
    ).valid,
    false
  );
  assert.equal(
    validateActionData(
      { name: 'play_cards', schema: { type: 'object', properties: { cards: { type: 'array', uniqueItems: true } }, required: ['cards'] } },
      { cards: [0, 0] }
    ).valid,
    false
  );
  assert.equal(
    validateActionData(
      { name: 'play_cards', schema: { type: 'object', properties: { cards: { type: 'array', uniqueItems: true } }, required: ['cards'] } },
      { cards: [0, 1] }
    ).valid,
    true
  );
  assert.equal(validateActionData({ name: 'end_turn', schema: {} }, { extra: 1 }).valid, false);
  assert.equal(validateActionData({ name: 'end_turn', schema: {} }, {}).valid, true);
  assert.equal(validateActionData({ name: 'end_turn', schema: {} }, undefined).valid, true);

  // 2) Contracts: reject non-integer/bad maxShellApiVersion, inverted bounds, and unknown control modes
  const baseManifest = { runtimeVersion: '0.7.0', minShellApiVersion: 2, entries: { brain: './b.js', ui: './u.html' } };
  assert.equal(checkHotUpdateCompatibility({ ...baseManifest, maxShellApiVersion: 'bad' }, 2).ok, false);
  assert.equal(checkHotUpdateCompatibility({ ...baseManifest, minShellApiVersion: 3, maxShellApiVersion: 2 }, 2).ok, false);
  assert.equal(checkHotUpdateCompatibility({ ...baseManifest, maxShellApiVersion: 2 }, 'bad').ok, false);

  const snap = createSnapshot({ sessionId: 's1', stateVersion: 1, actions: [{ name: 'end_turn', schema: {} }] });
  const fakeProp = { proposalId: 'p1', sessionId: 's1', stateVersion: 1, actionName: 'end_turn', mode: MODES.AUTO };
  assert.equal(canDispatchProposal({ proposal: fakeProp, currentSnapshot: snap, currentMode: 'oops', paused: false }).allow, false);
  assert.equal(
    canDispatchProposal({ proposal: { ...fakeProp, mode: 'oops' }, currentSnapshot: snap, currentMode: MODES.AUTO, paused: false }).allow,
    false
  );

  // 3) MockSpireGameClient: JSON null doesn't crash, history & processedIds bounded
  const sent = [];
  const client = new MockSpireGameClient({ send: (s) => sent.push(JSON.parse(s)), maxHistory: 5 });
  client.startSession();
  assert.doesNotThrow(() => client.handleIncoming('null'));
  assert.doesNotThrow(() => client.handleIncoming('[]'));
  for (let i = 0; i < 8; i++) {
    client.handleIncoming({ command: 'action', data: { id: `id-${i}`, name: 'end_turn' } });
  }
  assert.ok(client.receivedActions.length <= 5, 'receivedActions must be bounded');
  assert.ok(client.processedIds.size <= 5, 'processedIds must be bounded');

  // 4) UI static invariants: zero window.prompt, boot splash + launch curtain + app modal + self-check anchors intact
  const html = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'ui', 'app.js'), 'utf8');
  assert.ok(!/window\.prompt\s*\(/.test(appJs), 'window.prompt must be completely removed');
  assert.ok(html.includes('id="boot-splash"'), 'boot splash overlay must exist');
  assert.ok(html.includes('id="launch-curtain"'), 'game launch theatrical curtain must exist');
  assert.ok(html.includes('id="stage-launch-bar"'), 'static launch progress bar must exist');
  assert.ok(html.includes('id="app-modal"'), 'in-app modal dialog must exist');
  for (const anchor of ['id="btn-confirm"', 'id="btn-confirm-all"', 'id="btn-pause"', 'id="rail-drawer"', 'id="companion-rail"']) {
    assert.ok(html.includes(anchor), `self-check anchor ${anchor} must stay intact`);
  }
});

test('v0.7.0 review fixes: pick_pack_card targets & JSON pending.data translation, explicit non-zero cost overrides default zero-cost name', async () => {
  // 1) pick_pack_card differentiates distinct targets & handles JSON-stringified pending.data
  const t0 = translateAction('pick_pack_card', { card: 0, targets: [0] });
  const t2 = translateAction('pick_pack_card', { card: 0, targets: [2] });
  assert.notEqual(t0, t2, 'distinct hand targets must yield distinct confirmation titles');
  assert.equal(t0, '拿取补充包第 1 张牌 → 手牌第 1张');
  assert.equal(t2, '拿取补充包第 1 张牌 → 手牌第 3张');
  assert.equal(
    translateAction('pick_pack_card', JSON.stringify({ card: 1, targets: [0, 3] })),
    '拿取补充包第 2 张牌 → 手牌第 1、第 4张'
  );

  // Proposal & multi-step titles for pick_pack_card must reflect targets even if model lies in displayName
  const brainLlm = new DecisionBrain({ provider: 'openai', planEnabled: true });
  const packSnap = createSnapshot({
    sessionId: 'sess-pack',
    stateVersion: 1,
    game: 'Balatro (小丑牌)',
    context: ['【小丑牌 · SMODS_BOOSTER_OPENED】底注 Ante 2 | 补充包已打开'],
    actions: [
      {
        name: 'pick_pack_card',
        description: 'Pick card from booster pack',
        schema: {
          type: 'object',
          properties: {
            card: { type: 'integer', minimum: 0, maximum: 2 },
            targets: { type: 'array', uniqueItems: true, items: { type: 'integer', minimum: 0, maximum: 7 } },
          },
          required: ['card'],
          additionalProperties: false,
        },
      },
    ],
  });
  const packRes = await brainLlm.propose(packSnap, {
    mode: MODES.SEMI,
    customModelCall: async () =>
      JSON.stringify({ action: 'pick_pack_card', data: { card: 0, targets: [2] }, displayName: '随便拿一张', reasoning: '强化第3张手牌' }),
  });
  assert.equal(packRes.status, 'ok');
  assert.equal(packRes.proposal.displayName, '拿取补充包第 1 张牌 → 手牌第 3张');
  assert.equal(packRes.proposal.steps[0].displayName, '拿取补充包第 1 张牌 → 手牌第 3张');

  // 2) Explicit non-zero cost in stateText MUST override default zero-cost card name (e.g. Snecko/confused anger_1 (1 Energy))
  const brainRule = new DecisionBrain({ provider: 'fixed-rule', planEnabled: true });
  const confusedSnap = createSnapshot({
    sessionId: 'sess-confused-e0',
    stateVersion: 1,
    game: 'MockSpire',
    context: ['You have 0 Energy | Hand: anger_1 (1 Energy), strike_1 (1 Energy)'],
    actions: [
      {
        name: 'play_card',
        schema: { type: 'object', properties: { card_id: { type: 'string', enum: ['anger_1', 'strike_1'] } }, required: ['card_id'] },
      },
      { name: 'end_turn', schema: {} },
    ],
  });
  const resConfusedSingle = await brainRule.propose(confusedSnap, { mode: MODES.AUTO, allowPlan: false });
  assert.equal(resConfusedSingle.status, 'ok');
  assert.equal(resConfusedSingle.proposal.actionName, 'end_turn', 'anger_1 (1 Energy) at 0 Energy must NOT be played');

  const resConfusedPlan = await brainRule.propose(confusedSnap, { mode: MODES.AUTO, allowPlan: true });
  assert.equal(resConfusedPlan.status, 'ok');
  assert.equal(resConfusedPlan.proposal.actionName, 'end_turn');

  // When stateText explicitly says 0 Energy for anger_1, it IS playable
  const freeSnap = createSnapshot({
    ...confusedSnap,
    stateVersion: 2,
    context: ['You have 0 Energy | Hand: anger_1 (0 Energy), strike_1 (1 Energy)'],
  });
  const resFree = await brainRule.propose(freeSnap, { mode: MODES.AUTO, allowPlan: false });
  assert.equal(resFree.status, 'ok');
  assert.equal(resFree.proposal.actionName, 'play_card');
  assert.equal(resFree.proposal.data.card_id, 'anger_1');
});

test('v0.7.0 UI behavioral regression (Electron offscreen): keyboard safety, launch curtain dismiss/static bar, targets & pending JSON, 960x640/1280x720 zero overflow, modal epoch, strict 0/empty/tier validation, preview fallback', async (t) => {
  let electronExe = null;
  try {
    electronExe = require('electron');
  } catch {
    t.skip('electron binary not installed in standalone runtime environment');
    return;
  }
  const os = require('node:os');
  const { spawnSync } = require('node:child_process');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'indieai-ui-reg-'));
  const scriptPath = path.join(tmpRoot, 'harness.cjs');
  const uiHtmlPath = path.join(__dirname, '..', 'ui', 'index.html');

  const harnessCode = `'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.disableHardwareAcceleration();
app.setPath('userData', ${JSON.stringify(path.join(tmpRoot, 'ud'))});
app.setPath('sessionData', ${JSON.stringify(path.join(tmpRoot, 'sd'))});

function fail(msg) {
  console.error('UI_REGRESSION_FAIL:', msg);
  app.exit(1);
  throw new Error(msg);
}
function check(cond, msg) {
  if (!cond) fail(msg);
}

app.whenReady().then(async () => {
  try {
    const preloadPath = path.join(${JSON.stringify(tmpRoot)}, 'mock-preload.cjs');
    const fs = require('node:fs');
    fs.writeFileSync(preloadPath, \`'use strict';
const calls = { confirm: [], reject: [], pause: [], viewport: [], cancelLaunch: 0, launch: [], disconnect: 0, updateWeight: [], createWeight: [], diagCount: 0, getUserMedia: 0, getDisplayMedia: 0, getGameArt: [] };
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const TINY_JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
let deskCb = null;
let diagDelayMs = 0;
let previewFailMode = 'none';
let previewPendingReject = null;
let artMissingIds = new Set();
let artAltMode = false;
let holdDisconnectResolve = null;
const TINY_JPG_ALT = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

window.__test = {
  calls,
  setDiagDelay(ms) { diagDelayMs = ms; },
  setPreviewMode(mode) { previewFailMode = mode; },
  setArtMissing(ids) { artMissingIds = new Set(ids || []); },
  setArtAltMode(v) { artAltMode = Boolean(v); },
  holdNextDisconnect() { holdDisconnectResolve = 'arm'; },
  releaseDisconnect() { if (typeof holdDisconnectResolve === 'function') { const fn = holdDisconnectResolve; holdDisconnectResolve = null; fn(); } },
  rejectPendingUserMedia() { if (previewPendingReject) { const fn = previewPendingReject; previewPendingReject = null; fn(new Error('denied')); } },
  pushDesk(d) { if (deskCb) deskCb('desk', d); },
};

Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  value: {
    getUserMedia: () => {
      calls.getUserMedia += 1;
      if (previewFailMode === 'hold-reject') {
        return new Promise((_, reject) => { previewPendingReject = reject; });
      }
      return Promise.reject(new Error('no-desktop-stream'));
    },
    getDisplayMedia: () => {
      calls.getDisplayMedia += 1;
      return Promise.reject(new Error('no-display-stream'));
    },
  },
});

window.hubApi = {
  onEvent(cb) { deskCb = cb; return () => { deskCb = null; }; },
  requestState: async () => ({}),
  setMode: async () => ({}),
  setPaused: async (v) => { calls.pause.push(Boolean(v)); },
  confirmProposal: async (id, scope) => { calls.confirm.push({ id, scope }); },
  rejectProposal: async (id) => { calls.reject.push(id); },
  updateStageViewport: async (rect) => { calls.viewport.push(rect); },
  cancelLaunch: async () => { calls.cancelLaunch += 1; return { ok: true, canceled: true }; },
  launchGame: async (id) => { calls.launch.push(id); return { ok: true }; },
  disconnect: async () => {
    calls.disconnect += 1;
    if (holdDisconnectResolve === 'arm') {
      await new Promise((resolve) => { holdDisconnectResolve = resolve; });
    }
    return { ok: true };
  },
  getGameArt: async (gameId) => {
    calls.getGameArt.push(gameId);
    if (artMissingIds.has(gameId)) return { icon: '', cover: '' };
    return { icon: TINY_PNG, cover: artAltMode ? TINY_JPG_ALT : TINY_JPG };
  },
  saveUiPrefs: async (p) => ({ ok: true, uiPrefs: p }),
  listWeights: async () => ({}),
  getPlaybook: async () => ({}),
  createCustomWeight: async (arg) => { calls.createWeight.push(arg); },
  updateWeightProfile: async (arg) => { calls.updateWeight.push(arg); },
  scanGames: async () => { calls.scan = (calls.scan || 0) + 1; return []; },
  openModSource: async (gid) => { (calls.openModSource = calls.openModSource || []).push(gid); return { ok: true }; },
  planInstall: async (gameId, ai, restore) => {
    (calls.planInstall = calls.planInstall || []).push({ gameId, ai, restore });
    if (ai) {
      return {
        ok: true,
        plan: {
          id: 'ai-plan-' + gameId,
          title: 'AI 协助排查方案',
          sources: ['https://github.com/Pekotaker/NeuroCompanion'],
          steps: ['核对 tModLoader 版本', '参考公开仓库手动确认兼容分支'],
          notes: ['AI 仅提供建议，实际写盘仅限用户确认过的固定配方。'],
          executable: false,
        },
      };
    }
    return {
      ok: true,
      plan: {
        id: 'exec-plan-' + gameId + (restore ? '-restore' : ''),
        title: restore ? '卸载并还原附属' : '一键安装官方附属',
        sources: ['https://github.com/VedalAI/neuro-inscryption/releases'],
        steps: ['备份原存档', '拉取并校验压缩包', '部署到目标目录'],
        notes: ['仅写入目标游戏目录，支持随时还原。'],
        executable: true,
      },
    };
  },
  executeInstall: async (planId) => {
    (calls.executeInstall = calls.executeInstall || []).push(planId);
    if (window.__test.failNextInstall) {
      window.__test.failNextInstall = false;
      return { ok: false, error: '请先退出游戏再试' };
    }
    return { ok: true };
  },
  runDiagnostics: async () => {
    calls.diagCount += 1;
    if (diagDelayMs > 0) await new Promise((r) => setTimeout(r, diagDelayMs));
    return {
      isolatedMode: true,
      steamAvailable: true,
      games: [{ id: 'sts2', name: '杀戮尖塔 2', detected: true, modReady: true, modNote: '', running: false }],
      libraries: [{ gameId: 'sts2', playbookError: '', weightsError: '' }],
      ws: { listening: true, port: 8000 },
      mcp: { running: false, port: 18765, enabled: false },
      storage: { encryptionAvailable: true, hasKey: false },
      window: { width: 960, height: 640, scaleFactor: 1 },
      runtime: { version: '0.7.0', source: 'builtin', serial: 0, highestSerial: 7 },
    };
  },
};
\`, 'utf8');

    const w = new BrowserWindow({
      width: 960,
      height: 640,
      show: false,
      useContentSize: true,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: false,
        nodeIntegration: false,
        sandbox: false,
        offscreen: true,
      },
    });
    const consoleErrors = [];
    w.webContents.on('console-message', (ev) => {
      if (ev.level === 'error') {
        consoleErrors.push(ev.message + ' @ ' + ev.sourceId + ':' + ev.lineNumber);
        console.error('RENDERER_CONSOLE:', ev.message, ev.sourceId + ':' + ev.lineNumber);
      }
    });
    w.webContents.on('preload-error', (_e, pPath, err) => {
      console.error('PRELOAD_ERROR:', pPath, err && err.stack ? err.stack : String(err));
    });
    await w.loadFile(${JSON.stringify(uiHtmlPath)});

    const exec = (fn, ...args) => w.webContents.executeJavaScript('(' + fn.toString() + ')(' + args.map((a) => JSON.stringify(a)).join(',') + ')', true);

    const baseDesk = {
      connected: true,
      mock: false,
      externalBrain: false,
      sessionId: 'sess-1',
      runId: 'run-1',
      stateVersion: 1,
      game: 'Balatro',
      gameId: 'balatro',
      gameDisplayName: '小丑牌',
      mode: 'semi',
      paused: false,
      isSelfCheck: true,
      bootMeta: { appVersion: '0.7.0', isolatedMode: true, wsPort: 8000 },
      uiPrefs: { animationsEnabled: true, soundEnabled: false, reduceMotion: false },
      dock: { layout: 'stage', embedded: true, targetFound: true, targetTitle: 'Balatro', stageBox: { width: 520, height: 500 } },
      games: [
        { id: 'sts2', name: '杀戮尖塔 2', englishName: 'Slay the Spire 2', detected: true, modReady: true, modNote: '就绪', builtin: true },
        { id: 'balatro', name: '小丑牌', englishName: 'Balatro', detected: true, modReady: true, modNote: '就绪', builtin: true },
      ],
      activeWeights: {
        gameId: 'sts2',
        presets: [{ name: '铁甲权重', url: 'https://github.com/example/a.json', description: '示例' }],
        profiles: [{ id: 'w1', name: '铁甲主力权重', kind: 'scoring', enabled: true, format: 'hub-native', summary: '测试', compatibilityNote: 'ok', fileName: 'w1.json', sha256: 'abcdef123456', policy: { skipThreshold: 55, deckSoftCap: 18 }, sampleEntries: [{ id: '痛击', tier: 'A', score: 83 }] }],
      },
      activePlaybook: { gameId: 'sts2', entries: [], runs: [] },
      playbookCounts: { sts2: 0, balatro: 0 },
      weightCounts: { sts2: 1, balatro: 0 },
      actions: [],
      context: ['【小丑牌 · SMODS_BOOSTER_OPENED】底注 Ante 1'],
      notes: [],
      stats: { savedPercent: 40, compressedInputTokens: 120 },
      accepted: 1,
      rejected: 0,
      update: { runtimeVersion: '0.7.0', shellApiVersion: 2, builtin: true, serial: 7, activeSerial: 0, config: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', hasKey: false, enabled: true } },
    };

    // 1. Push proposal p1 (pick_pack_card targets:[0]) & check title + boot splash skipped
    await exec((d) => {
      window.__test.pushDesk({
        ...d,
        proposal: { proposalId: 'p1', stateVersion: 1, actionName: 'pick_pack_card', data: { card: 0, targets: [0] }, displayName: '假标题', reasoning: '强化首牌' },
      });
    }, baseDesk);

    const t1 = await exec(() => ({
      splashHidden: document.querySelector('#boot-splash').hidden,
      title: document.querySelector('#proposal-panel .proposal-title span')?.textContent || '',
    }));
    check(t1.splashHidden === true, 'boot splash must stay hidden in selfCheck');
    check(t1.title.includes('第 1张'), 'pick_pack_card target 0 title mismatch: ' + t1.title);

    // 2. Keyboard A: focused #btn-reject + Enter MUST reject p1, NEVER confirm p1!
    w.webContents.focus();
    const focusedId = await exec(() => {
      const btn = document.querySelector('#btn-reject');
      btn.focus();
      return document.activeElement?.id || '';
    });
    check(focusedId === 'btn-reject', 'expected focus on btn-reject, got ' + focusedId);
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    w.webContents.sendInputEvent({ type: 'char', keyCode: String.fromCharCode(13) });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await new Promise((r) => setTimeout(r, 100));
    const afterRejectKey = await exec(() => ({ confirm: window.__test.calls.confirm.slice(), reject: window.__test.calls.reject.slice() }));
    check(afterRejectKey.confirm.length === 0, 'focused #btn-reject + Enter must NOT call confirmProposal: ' + JSON.stringify(afterRejectKey));
    check(afterRejectKey.reject.length === 1 && afterRejectKey.reject[0] === 'p1', 'focused #btn-reject + Enter must call rejectProposal(p1): ' + JSON.stringify(afterRejectKey));

    // 3. Keyboard B: body Enter confirms p1, then pushing p2 + repeat:true Enter MUST NOT confirm p2!
    await exec((d) => {
      document.activeElement?.blur?.();
      window.__test.pushDesk({
        ...d,
        stateVersion: 2,
        proposal: { proposalId: 'p1b', stateVersion: 2, actionName: 'pick_pack_card', data: { card: 0, targets: [2] }, displayName: '假标题2', reasoning: '强化第3张' },
      });
    }, baseDesk);
    const t2 = await exec(() => document.querySelector('#proposal-panel .proposal-title span')?.textContent || '');
    check(t2.includes('第 3张') && t2 !== t1.title, 'pick_pack_card target 2 title must differ from target 0: ' + t2);

    await exec(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, repeat: false }));
    });
    await new Promise((r) => setTimeout(r, 40));
    await exec((d) => {
      window.__test.pushDesk({
        ...d,
        stateVersion: 3,
        proposal: { proposalId: 'p2', stateVersion: 3, actionName: 'end_turn', data: undefined, reasoning: '第二提案' },
      });
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, repeat: true }));
    }, baseDesk);
    await new Promise((r) => setTimeout(r, 50));
    const afterRepeatEnter = await exec(() => window.__test.calls.confirm.slice());
    check(afterRepeatEnter.length === 1 && afterRepeatEnter[0].id === 'p1b', 'repeat Enter must NOT confirm p2: ' + JSON.stringify(afterRepeatEnter));

    // 4. Keyboard C: Space pauses once, repeat Space and subsequent Space while paused MUST NOT resume!
    await exec(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, repeat: false }));
    });
    await new Promise((r) => setTimeout(r, 40));
    await exec((d) => {
      window.__test.pushDesk({ ...d, paused: true, proposal: null });
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, repeat: true }));
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, repeat: false }));
    }, baseDesk);
    await new Promise((r) => setTimeout(r, 50));
    const pauseCalls = await exec(() => window.__test.calls.pause.slice());
    check(pauseCalls.length === 1 && pauseCalls[0] === true, 'global Space must only pause and never resume: ' + JSON.stringify(pauseCalls));

    // 5. Pending JSON string decoding (no raw JSON leaked)
    await exec((d) => {
      window.__test.pushDesk({
        ...d,
        paused: false,
        proposal: null,
        pending: { id: 'act-9', name: 'pick_pack_card', data: JSON.stringify({ card: 0, targets: [2] }) },
      });
    }, baseDesk);
    const pendingText = await exec(() => document.querySelector('#proposal-panel').textContent);
    check(pendingText.includes('拿取补充包第 1 张牌') && pendingText.includes('第 3张') && !pendingText.includes('{'), 'pending.data JSON must decode cleanly: ' + pendingText);

    // 6. Launch curtain error dismiss must NOT resurrect on subsequent desk pushes; curtain blocks global Enter; disabled animations keep static cancel button!
    const errLp = { active: false, gameId: 'sts2', gameName: '杀戮尖塔 2', phase: 'error', stepIndex: 2, message: '未找到窗口', canRetry: true, startedAt: 1000, updatedAt: 2000 };
    await exec((d, lp) => {
      window.__test.calls.viewport.length = 0;
      window.__test.pushDesk({ ...d, launchProgress: lp, pending: null, proposal: { proposalId: 'p3', stateVersion: 1, actionName: 'end_turn' } });
    }, baseDesk, errLp);
    await new Promise((r) => setTimeout(r, 40));
    const errOpen = await exec(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, repeat: false }));
      return {
        curtainHidden: document.querySelector('#launch-curtain').hidden,
        lastVisible: window.__test.calls.viewport.at(-1)?.visible,
        confirmCount: window.__test.calls.confirm.length,
      };
    });
    check(errOpen.curtainHidden === false, 'error curtain must show');
    check(errOpen.lastVisible === false, 'stage viewport must report visible:false while error curtain shown');
    check(errOpen.confirmCount === 1, 'global Enter must be blocked while launch curtain shown');

    await exec((d, lp) => {
      document.querySelector('#btn-curtain-dismiss').click();
      window.__test.pushDesk({ ...d, launchProgress: lp });
      window.__test.pushDesk({ ...d, launchProgress: lp });
    }, baseDesk, errLp);
    await new Promise((r) => setTimeout(r, 40));
    const errDismissed = await exec(() => ({
      curtainHidden: document.querySelector('#launch-curtain').hidden,
      lastVisible: window.__test.calls.viewport.at(-1)?.visible,
    }));
    check(errDismissed.curtainHidden === true, 'dismissed error curtain must NOT resurrect on repeated desk pushes');
    check(errDismissed.lastVisible === true, 'stage viewport must stay visible:true after dismissing error curtain');

    // Disabled animations during waiting_window MUST still expose visible cancel button!
    await exec((d) => {
      window.__test.pushDesk({
        ...d,
        uiPrefs: { animationsEnabled: false, soundEnabled: false, reduceMotion: false },
        launchProgress: { active: true, gameId: 'sts2', gameName: '杀戮尖塔 2', phase: 'waiting_window', stepIndex: 2, message: '等待窗口', startedAt: 5000, updatedAt: 5100 },
      });
    }, baseDesk);
    await new Promise((r) => setTimeout(r, 40));
    const staticBar = await exec(() => {
      const btn = document.querySelector('#btn-static-launch-cancel');
      const r = btn.getBoundingClientRect();
      btn.click();
      return {
        curtainHidden: document.querySelector('#launch-curtain').hidden,
        barHidden: document.querySelector('#stage-launch-bar').hidden,
        cancelVisible: !btn.hidden && r.width > 0 && r.height > 0,
      };
    });
    await new Promise((r) => setTimeout(r, 40));
    const cancelCount = await exec(() => window.__test.calls.cancelLaunch);
    check(staticBar.curtainHidden === true && staticBar.barHidden === false && staticBar.cancelVisible === true && cancelCount === 1, 'disabled animations must provide clickable static cancel button: ' + JSON.stringify({ staticBar, cancelCount }));

    // Clear launchProgress before layout & modal checks
    await exec((d) => window.__test.pushDesk({ ...d, launchProgress: { active: false, phase: 'idle', stepIndex: 0, message: '', startedAt: 0, updatedAt: 0 } }), baseDesk);

    // 7. Layout overflow check across ALL 6 views at 960x640 AND 1280x720 (checking every visible container, not just root!)
    for (const [vw, vh] of [[960, 640], [1280, 720]]) {
      w.setContentSize(vw, vh);
      await new Promise((r) => setTimeout(r, 60));
      const overflows = await exec(() => {
        const bad = [];
        for (const v of ['games', 'play', 'weights', 'playbook', 'settings', 'update']) {
          document.querySelector('#nav-' + v).click();
          const pane = document.querySelector('#view-' + v);
          for (const el of [document.documentElement, pane, ...pane.querySelectorAll('section, aside, form, div, article')]) {
            if (el.hidden) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) {
              bad.push({ view: v, id: el.id || el.className, sw: el.scrollWidth, cw: el.clientWidth });
            }
          }
        }
        return bad;
      });
      check(overflows.length === 0, 'overflow detected at ' + vw + 'x' + vh + ': ' + JSON.stringify(overflows));
    }

    // 8. Delayed diagnostics response MUST NOT overwrite a subsequently opened weight policy form!
    await exec(() => {
      window.__test.setDiagDelay(80);
      document.querySelector('#nav-weights').click();
      document.querySelector('#btn-open-diagnostics').click();
      document.querySelector('#btn-modal-close').click();
      document.querySelector('button[data-w-op="policy"]').click();
    });
    await new Promise((r) => setTimeout(r, 150));
    const modalAfterDiag = await exec(() => ({
      hasForm: Boolean(document.querySelector('#app-modal-form')),
      hasDiagGrid: Boolean(document.querySelector('.diag-grid')),
    }));
    check(modalAfterDiag.hasForm === true && modalAfterDiag.hasDiagGrid === false, 'delayed diagnostics must not clobber newer form modal: ' + JSON.stringify(modalAfterDiag));

    // 9. Blank vs 0 validation + strict tier regex
    await exec(() => {
      const inputs = document.querySelectorAll('#app-modal-form input');
      inputs[0].value = '';
      document.querySelector('#app-modal-foot button.primary').click();
    });
    await new Promise((r) => setTimeout(r, 30));
    const afterEmptySkip = await exec(() => ({
      calls: window.__test.calls.updateWeight.length,
      errVisible: !document.querySelector('#app-modal-error').hidden,
    }));
    check(afterEmptySkip.calls === 0 && afterEmptySkip.errVisible === true, 'blank skipThreshold must be rejected: ' + JSON.stringify(afterEmptySkip));

    await exec(() => {
      const inputs = document.querySelectorAll('#app-modal-form input');
      inputs[0].value = '0';
      document.querySelector('#app-modal-foot button.primary').click();
    });
    await new Promise((r) => setTimeout(r, 40));
    const afterZeroSkip = await exec(() => window.__test.calls.updateWeight.slice());
    check(afterZeroSkip.length === 1 && afterZeroSkip[0].patch.policy.skipThreshold === 0, 'explicit 0 skipThreshold must be preserved: ' + JSON.stringify(afterZeroSkip));

    // Create custom weight form with skipThreshold=0 must send 0 (not 55!)
    await exec(() => {
      document.querySelector('#wf-name').value = '零阈值测试';
      document.querySelector('#wf-skip').value = '0';
      document.querySelector('#wf-cap').value = '18';
      document.querySelector('#wf-entries').value = '痛击=0';
      document.querySelector('#weight-create-form').requestSubmit();
    });
    await new Promise((r) => setTimeout(r, 40));
    const created = await exec(() => window.__test.calls.createWeight.slice());
    check(created.length === 1 && created[0].policy.skipThreshold === 0 && created[0].entries[0].score === 0, 'createCustomWeight must preserve 0: ' + JSON.stringify(created));

    // Single card tier rejects E and F+, accepts A+
    await exec(() => {
      document.querySelector('button[data-w-op="add-entry"]').click();
      const ins = document.querySelectorAll('#app-modal-form input');
      ins[0].value = '打击';
      ins[1].value = 'E';
      document.querySelector('#app-modal-foot button.primary').click();
    });
    await new Promise((r) => setTimeout(r, 20));
    await exec(() => {
      const ins = document.querySelectorAll('#app-modal-form input');
      ins[1].value = 'F+';
      document.querySelector('#app-modal-foot button.primary').click();
    });
    await new Promise((r) => setTimeout(r, 20));
    const badTierCalls = await exec(() => window.__test.calls.updateWeight.length);
    check(badTierCalls === 1, 'invalid tiers E and F+ must be rejected, calls=' + badTierCalls);
    await exec(() => {
      const ins = document.querySelectorAll('#app-modal-form input');
      ins[1].value = 'A+';
      document.querySelector('#app-modal-foot button.primary').click();
    });
    await new Promise((r) => setTimeout(r, 40));
    const goodTierCalls = await exec(() => window.__test.calls.updateWeight.slice());
    check(goodTierCalls.length === 2 && goodTierCalls[1].patch.upsertEntry.tier === 'A+', 'valid tier A+ must pass: ' + JSON.stringify(goodTierCalls));

    // 10. Preview fallback must NOT call getDisplayMedia after leaving play view, and failed preview must NOT loop on repeated desk pushes!
    await exec((d) => {
      window.__test.calls.getUserMedia = 0;
      window.__test.calls.getDisplayMedia = 0;
      window.__test.setPreviewMode('hold-reject');
      document.querySelector('#nav-play').click();
      window.__test.pushDesk({ ...d, dock: { layout: 'preview', previewSourceId: 'window:99', embedded: false } });
    }, baseDesk);
    await new Promise((r) => setTimeout(r, 30));
    await exec(() => {
      document.querySelector('#nav-games').click();
      window.__test.rejectPendingUserMedia();
    });
    await new Promise((r) => setTimeout(r, 40));
    const previewAfterLeave = await exec(() => ({ um: window.__test.calls.getUserMedia, dm: window.__test.calls.getDisplayMedia }));
    check(previewAfterLeave.um === 1 && previewAfterLeave.dm === 0, 'leaving play view before getUserMedia rejects must NOT invoke getDisplayMedia: ' + JSON.stringify(previewAfterLeave));

    await exec((d) => {
      window.__test.pushDesk({ ...d, dock: { layout: 'stage', embedded: true, previewSourceId: '' } });
      window.__test.calls.getUserMedia = 0;
      window.__test.calls.getDisplayMedia = 0;
      window.__test.setPreviewMode('reject');
      document.querySelector('#nav-play').click();
      window.__test.pushDesk({ ...d, dock: { layout: 'preview', previewSourceId: 'window:100', embedded: false } });
    }, baseDesk);
    await new Promise((r) => setTimeout(r, 50));
    await exec((d) => {
      window.__test.pushDesk({ ...d, stateVersion: 10, dock: { layout: 'preview', previewSourceId: 'window:100', embedded: false } });
      window.__test.pushDesk({ ...d, stateVersion: 11, dock: { layout: 'preview', previewSourceId: 'window:100', embedded: false } });
    }, baseDesk);
    await new Promise((r) => setTimeout(r, 50));
    const previewNoLoop = await exec(() => ({ um: window.__test.calls.getUserMedia, dm: window.__test.calls.getDisplayMedia }));
    check(previewNoLoop.um === 1 && previewNoLoop.dm === 1, 'failed preview must wait for explicit retry instead of looping on desk pushes: ' + JSON.stringify(previewNoLoop));

    await exec(() => document.querySelector('#btn-preview-retry').click());
    await new Promise((r) => setTimeout(r, 50));
    const previewRetried = await exec(() => ({ um: window.__test.calls.getUserMedia, dm: window.__test.calls.getDisplayMedia }));
    check(previewRetried.um === 2 && previewRetried.dm === 2, 'explicit retry button must retry capture: ' + JSON.stringify(previewRetried));

    // 11. Round 4 visual/UX regressions: failed step bar highlights exact stepIndex, #cfg-key placeholder matches hasKey, autoDockOnLaunch=false updates launch button copy, empty weights keeps inline code in <p>
    await exec((d) => {
      document.querySelector('#nav-play').click();
      window.__test.pushDesk({
        ...d,
        dock: { layout: 'hub', embedded: false, previewSourceId: '' },
        update: {
          ...d.update,
          config: { ...d.update.config, hasKey: false, autoDockOnLaunch: false },
        },
        launchProgress: {
          active: false,
          gameId: 'balatro',
          gameName: '小丑牌',
          phase: 'error',
          stepIndex: 2,
          message: '窗口未出现',
          hint: '请重试',
          startedAt: 100,
          updatedAt: 200,
          canRetry: true,
        },
      });
    }, baseDesk);
    const stepClasses = await exec(() =>
      Array.from(document.querySelectorAll('#curtain-steps li')).map((li) => ({
        done: li.classList.contains('done'),
        failed: li.classList.contains('failed'),
        active: li.classList.contains('active'),
      }))
    );
    check(
      stepClasses[0].done && stepClasses[1].done && stepClasses[2].failed && !stepClasses[3].done && !stepClasses[3].failed && !stepClasses[4].failed,
      'error curtain with stepIndex=2 must mark steps 0-1 done and only step 2 failed: ' + JSON.stringify(stepClasses)
    );
    const keyPhNoKey = await exec(() => document.querySelector('#cfg-key').placeholder);
    check(!keyPhNoKey.includes('已加密保存'), '#cfg-key placeholder must not claim saved when hasKey=false: ' + keyPhNoKey);
    await exec((d) => {
      window.__test.pushDesk({
        ...d,
        connected: false,
        game: '',
        gameId: '',
        dock: { layout: 'hub', embedded: false, previewSourceId: '' },
        update: {
          ...d.update,
          config: { ...d.update.config, hasKey: false, autoDockOnLaunch: false },
        },
        launchProgress: { active: false, phase: 'idle', stepIndex: 0, message: '', startedAt: 0, updatedAt: 0 },
      });
      document.querySelector('#nav-games').click();
      document.querySelector('#cart-grid .rom-cart[data-game-id="sts2"]')?.click();
    }, baseDesk);
    const noDockBtnText = await exec(() => document.querySelector('#btn-eject-or-launch')?.textContent || '');
    check(noDockBtnText.includes('直接启动'), 'autoDockOnLaunch=false must render 直接启动 on deck launch key: ' + noDockBtnText);

    await exec((d) => {
      window.__test.pushDesk({
        ...d,
        update: {
          ...d.update,
          config: { ...d.update.config, hasKey: true, autoDockOnLaunch: true },
        },
        activeWeights: { gameId: 'sts2', profiles: [], presets: [], readError: '' },
      });
      document.querySelector('#nav-weights').click();
    }, baseDesk);
    const keyPhSaved = await exec(() => document.querySelector('#cfg-key').placeholder);
    check(keyPhSaved.includes('已加密保存'), '#cfg-key placeholder must show saved hint when hasKey=true: ' + keyPhSaved);
    const emptyCodeParent = await exec(() => document.querySelector('#weights-list code')?.parentElement?.tagName || '');
    check(emptyCodeParent === 'P', 'empty weights inline code must be wrapped inside <p> to avoid flex block split: ' + emptyCodeParent);

    // 12. v0.9.0 "午后三点的插卡机": real local game art (on-demand cache, decoded 25px icon + cover + e-ink icon, mock uses woodblock fallback), bare ROM cartridges + kraft sleeve + wood drawer, true Pointer Events drag/drop/Esc + occlusion, Stardew main menu & Scorchpot windowOnly, dual-track install modal, and 960x640 (232px) / 1280x720 (300px) 0-overflow
    const v09Games = [
      { id: 'sts2', name: '杀戮尖塔 2', englishName: 'Slay the Spire 2', tier: 'adapted', detected: true, modReady: true, modNote: 'neuro-sts2 已就绪', builtin: true, launchViaSteam: true, protocol: 'neuro-sdk', exePath: 'D:\\Steam\\steamapps\\common\\Slay the Spire 2\\SlayTheSpire2.exe' },
      { id: 'balatro', name: '小丑牌', englishName: 'Balatro', tier: 'adapted', detected: true, modReady: true, modNote: 'BalatroBot 已就绪', builtin: true, protocol: 'balatro-rpc', canInstall: true, canRestore: true, exePath: 'D:\\Steam\\steamapps\\common\\Balatro\\Balatro.exe' },
      { id: 'inscryption', name: '邪恶冥刻', englishName: 'Inscryption', tier: 'adapted', detected: true, modReady: false, modNote: '可一键安装 neuro-inscryption + BepInEx', builtin: true, launchViaSteam: true, protocol: 'neuro-sdk', canInstall: true, canRestore: false, community: { name: 'VedalAI/neuro-inscryption', url: 'https://github.com/VedalAI/neuro-inscryption' }, exePath: 'D:\\Steam\\steamapps\\common\\Inscryption\\Inscryption.exe' },
      { id: 'stardew', name: '星露谷物语', englishName: 'Stardew Valley', tier: 'adapted', detected: true, modReady: true, modNote: 'SMAPI + JunimoBridge 已就绪', builtin: true, protocol: 'stardew-http', canInstall: true, canRestore: true, community: { name: 'mlkgrnt/junimo-bridge', url: 'https://github.com/mlkgrnt/junimo-bridge' }, exePath: 'D:\\Steam\\steamapps\\common\\Stardew Valley\\Stardew Valley.exe' },
      { id: 'scorchpot', name: '喂龙高手', englishName: 'Feed the Scorchpot', tier: 'adapted', detected: true, modReady: false, windowOnly: true, modNote: '仅画框伴侣模式（暂未接入游戏内直连插件）', builtin: true, launchViaSteam: true, protocol: 'neuro-sdk', exePath: 'D:\\Steam\\steamapps\\common\\Scorchpot\\Scorchpot.exe' },
      { id: 'steam-105600', name: '泰拉瑞亚', englishName: 'Terraria', steamAppId: '105600', tier: 'community', detected: true, modReady: false, canInstall: false, installDir: 'C:\\Users\\Test\\Documents\\My Games\\Terraria\\tModLoader\\ModSources', modNote: '社区已有现成 tModLoader 伴侣模组', community: { name: 'Pekotaker/NeuroCompanion', url: 'https://github.com/Pekotaker/NeuroCompanion' }, exePath: '', protocol: 'window' },
      { id: 'steam-550', name: 'Left 4 Dead 2', englishName: 'Left 4 Dead 2', steamAppId: '550', tier: 'other', detected: true, modReady: false, modNote: '', exePath: 'D:\\Steam\\steamapps\\common\\Left 4 Dead 2\\left4dead2.exe' },
      { id: 'steam-730', name: 'Counter-Strike 2', englishName: 'Counter-Strike 2', steamAppId: '730', tier: 'other', detected: true, modReady: false, modNote: '', exePath: 'D:\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe' },
    ];
    await exec((d, gList) => {
      window.__test.calls.getGameArt.length = 0;
      window.__test.calls.launch.length = 0;
      window.__test.calls.disconnect = 0;
      window.__test.setArtMissing(['scorchpot']);
      document.querySelector('#nav-games').click();
      window.__test.pushDesk({
        ...d,
        connected: false,
        game: '',
        gameId: '',
        games: gList,
        update: { ...d.update, runtimeVersion: '0.9.0' },
      });
    }, baseDesk, v09Games);
    await new Promise((r) => setTimeout(r, 80));

    // Repeated desk pushes MUST NOT re-request getGameArt!
    await exec((d, gList) => {
      window.__test.pushDesk({ ...d, connected: false, game: '', gameId: '', stateVersion: 50, games: gList, update: { ...d.update, runtimeVersion: '0.9.0' } });
      window.__test.pushDesk({ ...d, connected: false, game: '', gameId: '', stateVersion: 51, games: gList, update: { ...d.update, runtimeVersion: '0.9.0' } });
    }, baseDesk, v09Games);
    await new Promise((r) => setTimeout(r, 50));

    const v09DeskCheck = await exec(async () => {
      const romCount = document.querySelectorAll('#cart-grid .rom-cart').length;
      const kraft = document.querySelector('#cart-grid .kraft-sleeve[data-game-id="steam-105600"]');
      const drawerLbl = document.querySelector('#drawer-handle-label')?.textContent || '';
      const drawerHiddenInit = document.querySelector('#other-games-drawer')?.hidden === true;
      const stardewIcon = document.querySelector('.rom-cart[data-game-id="stardew"] img.cart-icon');
      const stardewCover = document.querySelector('.rom-cart[data-game-id="stardew"] img.cart-cover');
      const kraftIcon = kraft?.querySelector('img.cart-icon');
      const scorchFallback = document.querySelector('.rom-cart[data-game-id="scorchpot"] svg.sticker-fallback-svg');
      if (stardewIcon) await stardewIcon.decode();
      if (stardewCover) await stardewCover.decode();
      if (kraftIcon) await kraftIcon.decode();
      document.querySelector('.rom-cart[data-game-id="stardew"]')?.click();
      const einkIcon = document.querySelector('#eink-game-icon');
      return {
        romCount,
        hasKraft: Boolean(kraft),
        drawerLbl,
        drawerHiddenInit,
        stardewIconOk: Boolean(stardewIcon && stardewIcon.naturalWidth > 0),
        stardewCoverOk: Boolean(stardewCover && stardewCover.naturalWidth > 0),
        kraftIconOk: Boolean(kraftIcon && kraftIcon.naturalWidth > 0),
        scorchFallbackOk: Boolean(scorchFallback),
        einkIconShown: Boolean(einkIcon && !einkIcon.hidden && einkIcon.src.startsWith('data:image/png')),
        artCalls: window.__test.calls.getGameArt.slice(),
      };
    });
    check(v09DeskCheck.romCount === 5 && v09DeskCheck.hasKraft && v09DeskCheck.drawerLbl === '其他游戏 2' && v09DeskCheck.drawerHiddenInit, 'v0.9 desk cards/kraft/drawer mismatch: ' + JSON.stringify(v09DeskCheck));
    check(v09DeskCheck.stardewIconOk && v09DeskCheck.stardewCoverOk && v09DeskCheck.kraftIconOk && v09DeskCheck.scorchFallbackOk && v09DeskCheck.einkIconShown, 'v0.9 real local game art & fallback failed: ' + JSON.stringify(v09DeskCheck));
    check(v09DeskCheck.artCalls.filter((id) => id === 'stardew').length === 1 && !v09DeskCheck.artCalls.includes('mock-spire'), 'getGameArt must be cached per game and never called on repeated desk pushes: ' + JSON.stringify(v09DeskCheck.artCalls));

    // Bottom wood drawer opens and persists across desk pushes
    await exec((d, gList) => {
      document.querySelector('#btn-drawer').click();
      window.__test.pushDesk({ ...d, connected: false, game: '', gameId: '', stateVersion: 52, games: gList, update: { ...d.update, runtimeVersion: '0.9.0' } });
    }, baseDesk, v09Games);
    const drawerOpen = await exec(() => ({
      open: document.querySelector('#other-games-drawer')?.hidden === false,
      rows: document.querySelectorAll('#other-games-list .other-steam-row').length,
    }));
    check(drawerOpen.open && drawerOpen.rows === 2, 'other-games wood drawer failed to stay open: ' + JSON.stringify(drawerOpen));
    await exec(() => document.querySelector('#btn-close-other-drawer').click());

    // Clicking community kraft sleeve opens install preview modal and NEVER launches!
    await exec(() => document.querySelector('#cart-grid .kraft-sleeve[data-game-id="steam-105600"]').click());
    await new Promise((r) => setTimeout(r, 40));
    const kraftModal = await exec(() => ({
      open: !document.querySelector('#app-modal').hidden,
      launches: window.__test.calls.launch.slice(),
    }));
    check(kraftModal.open && kraftModal.launches.length === 0, 'clicking kraft sleeve must open install preview and never launch: ' + JSON.stringify(kraftModal));
    await exec(() => document.querySelector('#btn-modal-close').click());

    // Select inscryption -> dual-track install modal: empty installProgress hidden, failed executeInstall refreshes planId, AI plan readonly
    await exec(() => {
      window.__test.failNextInstall = true;
      document.querySelector('.rom-cart[data-game-id="inscryption"]').click();
      document.querySelector('#eink-selected-links button[data-sel-act="install"]').click();
    });
    await new Promise((r) => setTimeout(r, 40));
    const execModalInfo = await exec(() => ({
      open: !document.querySelector('#app-modal').hidden,
      sources: document.querySelectorAll('.install-source-list li').length,
      steps: document.querySelectorAll('.install-plan-list li').length,
      primaryText: document.querySelector('#app-modal-foot button.primary')?.textContent || '',
      progressHidden: document.querySelector('#modal-install-progress')?.hidden === true,
    }));
    check(execModalInfo.open && execModalInfo.sources === 1 && execModalInfo.steps === 3 && execModalInfo.primaryText.includes('确认并开始安装') && execModalInfo.progressHidden, 'executable install modal mismatch: ' + JSON.stringify(execModalInfo));
    await exec(() => document.querySelector('#app-modal-foot button.primary').click());
    await new Promise((r) => setTimeout(r, 40));
    const afterFail = await exec(() => ({
      open: !document.querySelector('#app-modal').hidden,
      errText: document.querySelector('#app-modal-error')?.textContent || '',
      btnText: document.querySelector('#app-modal-foot button.primary')?.textContent || '',
      planCount: (window.__test.calls.planInstall || []).length,
    }));
    check(afterFail.open && afterFail.errText.includes('退出游戏') && afterFail.btnText.includes('重新检查并预览'), 'failed install must switch button to re-preview: ' + JSON.stringify(afterFail));
    await exec(() => document.querySelector('#app-modal-foot button.primary').click());
    await new Promise((r) => setTimeout(r, 40));
    const afterRePreview = await exec(() => ({
      planCount: (window.__test.calls.planInstall || []).length,
      btnText: document.querySelector('#app-modal-foot button.primary')?.textContent || '',
    }));
    check(afterRePreview.planCount === afterFail.planCount + 1 && afterRePreview.btnText.includes('确认并开始安装'), 'retry click must fetch a fresh plan: ' + JSON.stringify(afterRePreview));
    await exec(() => document.querySelector('#app-modal-foot button.primary').click());
    await new Promise((r) => setTimeout(r, 40));
    const execCalls = await exec(() => window.__test.calls.executeInstall?.slice() || []);
    check(execCalls.length === 2 && execCalls[1] === 'exec-plan-inscryption', 'executeInstall not invoked twice cleanly: ' + JSON.stringify(execCalls));

    await exec(() => document.querySelector('#eink-selected-links button[data-sel-act="install-ai"]').click());
    await new Promise((r) => setTimeout(r, 40));
    const aiModalInfo = await exec(() => ({
      open: !document.querySelector('#app-modal').hidden,
      footTexts: Array.from(document.querySelectorAll('#app-modal-foot button')).map((b) => b.textContent),
    }));
    check(aiModalInfo.open && !aiModalInfo.footTexts.some((t) => t.includes('确认并开始安装')) && aiModalInfo.footTexts.includes('我知道了'), 'readonly AI plan must NOT show execute button: ' + JSON.stringify(aiModalInfo));
    await exec(() => document.querySelector('#btn-modal-close').click());

    await exec(() => document.querySelector('#eink-selected-links button[data-sel-act="open-source"]').click());
    await new Promise((r) => setTimeout(r, 20));
    const srcCalls = await exec(() => window.__test.calls.openModSource?.slice() || []);
    check(srcCalls.includes('inscryption'), 'openModSource not called: ' + JSON.stringify(srcCalls));

    // True Pointer Events drag at 1280x720: <6px no lift, >=6px lift + vacant + opacity:0, over slot opens dust door + scale=1.025 + |tilt|<=2, Esc cancels cleanly!
    w.setContentSize(1280, 720);
    await new Promise((r) => setTimeout(r, 60));
    const pts = await exec(() => {
      const cart = document.querySelector('#cart-grid .rom-cart[data-game-id="stardew"]').getBoundingClientRect();
      const slot = document.querySelector('#slot-target').getBoundingClientRect();
      return {
        x: Math.round(cart.x + cart.width / 2),
        y: Math.round(cart.y + cart.height / 2),
        overX: Math.round(slot.x + slot.width / 2),
        overY: Math.round(slot.y + (slot.height - cart.height) / 2 + 8),
      };
    });
    const sendMouse = (type, x, y) => w.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftbuttondown'] });
    w.webContents.focus();
    sendMouse('mouseDown', pts.x, pts.y);
    sendMouse('mouseMove', pts.x + 4, pts.y);
    await new Promise((r) => setTimeout(r, 40));
    check(!(await exec(() => Boolean(document.querySelector('#drag-layer .drag-clone')))), 'drag clone must not lift below 6px');
    sendMouse('mouseMove', pts.x + 8, pts.y);
    await new Promise((r) => setTimeout(r, 40));
    sendMouse('mouseMove', pts.overX, pts.overY);
    await new Promise((r) => setTimeout(r, 50));
    const dragState = await exec(() => {
      const copy = document.querySelector('#drag-layer .drag-clone');
      const orig = document.querySelector('#cart-grid .rom-cart[data-game-id="stardew"]');
      const m = new DOMMatrix(getComputedStyle(copy).transform);
      return {
        doorOpen: document.querySelector('#deck-machine').classList.contains('door-open'),
        emptySlot: Boolean(orig.closest('.vacant')) && getComputedStyle(orig).opacity === '0',
        scale: Math.hypot(m.a, m.b),
        tilt: (Math.atan2(m.b, m.a) * 180) / Math.PI,
        hasIcon: Boolean(copy.querySelector('img.cart-icon')?.src?.startsWith('data:image/png')),
        hasCover: Boolean(copy.querySelector('img.cart-cover')?.src?.startsWith('data:image/jpeg')),
      };
    });
    check(dragState.doorOpen && dragState.emptySlot && Math.abs(dragState.scale - 1.025) < 0.001 && Math.abs(dragState.tilt) <= 2.001 && dragState.hasIcon && dragState.hasCover, 'pointer drag state invalid: ' + JSON.stringify(dragState));
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await new Promise((r) => setTimeout(r, 40));
    sendMouse('mouseUp', pts.overX, pts.overY);
    const afterEsc = await exec(() => ({
      clone: Boolean(document.querySelector('#drag-layer .drag-clone')),
      vacant: Boolean(document.querySelector('#cart-grid .vacant')),
      doorOpen: document.querySelector('#deck-machine').classList.contains('door-open'),
      launches: window.__test.calls.launch.length,
    }));
    check(!afterEsc.clone && !afterEsc.vacant && !afterEsc.doorOpen && afterEsc.launches === 0, 'Escape must cleanly cancel drag without launch: ' + JSON.stringify(afterEsc));

    // Clicking immediately after Esc drag cancel MUST NOT accidentally select a cartridge!
    await exec(() => {
      document.querySelector('#cart-grid .rom-cart[data-game-id="sts2"]')?.click();
    });
    const escNoAccidentalSelect = await exec(() => document.querySelector('#cart-grid .rom-cart[data-game-id="sts2"]')?.classList.contains('selected'));
    check(escNoAccidentalSelect === false, 'click right after Escape drag cancel must be swallowed');
    await new Promise((r) => setTimeout(r, 290));

    // Real mouse double-click on sts2 MUST preserve DOM node across click 1 -> click 2 and launch sts2!
    const stsPts = await exec(() => {
      const r = document.querySelector('#cart-grid .rom-cart[data-game-id="sts2"]').getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });
    w.webContents.sendInputEvent({ type: 'mouseDown', x: stsPts.x, y: stsPts.y, button: 'left', clickCount: 1, modifiers: ['leftbuttondown'] });
    w.webContents.sendInputEvent({ type: 'mouseUp', x: stsPts.x, y: stsPts.y, button: 'left', clickCount: 1, modifiers: [] });
    w.webContents.sendInputEvent({ type: 'mouseDown', x: stsPts.x, y: stsPts.y, button: 'left', clickCount: 2, modifiers: ['leftbuttondown'] });
    w.webContents.sendInputEvent({ type: 'mouseUp', x: stsPts.x, y: stsPts.y, button: 'left', clickCount: 2, modifiers: [] });
    await new Promise((r) => setTimeout(r, 60));
    const dblLaunch = await exec(() => window.__test.calls.launch.slice());
    check(dblLaunch.includes('sts2'), 'real mouse double-click must launch sts2 without replacing DOM node: ' + JSON.stringify(dblLaunch));
    // Return to idle desk for drop tests
    await exec(() => document.querySelector('#btn-eject-or-launch')?.click());
    await new Promise((r) => setTimeout(r, 40));

    // Drag unmodded inscryption into slot -> opens install modal AND cleans up vacant/dragging-source!
    const insPts = await exec(() => {
      const r = document.querySelector('#cart-grid .rom-cart[data-game-id="inscryption"]').getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });
    sendMouse('mouseDown', insPts.x, insPts.y);
    sendMouse('mouseMove', insPts.x + 10, insPts.y);
    sendMouse('mouseMove', pts.overX, pts.overY);
    await new Promise((r) => setTimeout(r, 30));
    sendMouse('mouseUp', pts.overX, pts.overY);
    await new Promise((r) => setTimeout(r, 60));
    const insDrop = await exec(() => ({
      modalOpen: !document.querySelector('#app-modal').hidden,
      vacant: Boolean(document.querySelector('#cart-grid .vacant')),
      draggingSrc: Boolean(document.querySelector('#cart-grid .dragging-source')),
    }));
    check(insDrop.modalOpen && !insDrop.vacant && !insDrop.draggingSrc, 'dragging unmodded cart to slot must open install modal and clear vacant/dragging-source: ' + JSON.stringify(insDrop));
    await exec(() => document.querySelector('#btn-modal-close').click());
    await new Promise((r) => setTimeout(r, 250));

    // Second drag: move into slot (opens door), then shift 6px into the 10px hysteresis band and release -> MUST STILL dock behind aluminum lip (z:5 < z:10) and launchGame('stardew')!
    const slotBox = await exec(() => {
      const r = document.querySelector('#slot-target').getBoundingClientRect();
      return { top: r.top, height: r.height };
    });
    const hystY = Math.round(slotBox.top + slotBox.height / 2 - 132 / 2 + 38); // 38px > 34px base pad, <= 44px hysteresis pad!
    sendMouse('mouseDown', pts.x, pts.y);
    sendMouse('mouseMove', pts.x + 10, pts.y);
    sendMouse('mouseMove', pts.overX, pts.overY);
    await new Promise((r) => setTimeout(r, 30));
    sendMouse('mouseMove', pts.overX, hystY);
    await new Promise((r) => setTimeout(r, 30));
    sendMouse('mouseUp', pts.overX, hystY);
    await new Promise((r) => setTimeout(r, 60));
    const afterDrop = await exec(() => ({
      launches: window.__test.calls.launch.slice(),
      dockedId: document.querySelector('#docked-cart-holder .rom-cart')?.dataset?.gameId || '',
      layerZ: Number(getComputedStyle(document.querySelector('.slot-cartridge-layer')).zIndex),
      chassisZ: Number(getComputedStyle(document.querySelector('.deck-chassis')).zIndex),
    }));
    check(afterDrop.launches.includes('stardew') && afterDrop.dockedId === 'stardew' && afterDrop.layerZ < afterDrop.chassisZ, 'drop in 10px hysteresis band must dock behind brushed aluminum lip and launch: ' + JSON.stringify(afterDrop));

    // Stardew Valley main menu semantic e-ink + 25px exposed real icon clearance behind brushed aluminum lip + Eject disconnects & returns cartridge
    await exec((d, gList) => {
      window.__test.pushDesk({
        ...d,
        connected: true,
        game: 'Stardew Valley',
        gameId: 'stardew',
        gameDisplayName: '星露谷物语',
        paused: true,
        actions: [],
        proposal: null,
        context: ['JunimoBridge 已连接 · 等待手动进入农场'],
        games: gList,
        update: { ...d.update, runtimeVersion: '0.9.0' },
      });
    }, baseDesk, v09Games);
    await new Promise((r) => setTimeout(r, 60));
    const stardewDocked = await exec(() => {
      const hdr = document.querySelector('#docked-cart-holder .sticker-header')?.getBoundingClientRect();
      const lip = document.querySelector('.aluminum-front-lip')?.getBoundingClientRect();
      const cartIcon = document.querySelector('#docked-cart-holder .cart-icon');
      const einkIcon = document.querySelector('#eink-game-icon');
      const einkText = document.querySelector('#eink-window').innerText;
      return {
        labelHeight: hdr ? Math.round(hdr.height) : 0,
        clearance: hdr && lip ? Math.round(lip.top - hdr.bottom) : -99,
        cartIconOk: Boolean(cartIcon && cartIcon.naturalWidth > 0),
        einkIconOk: Boolean(einkIcon && !einkIcon.hidden && einkIcon.naturalWidth > 0),
        waitingFarm: /农场/.test(einkText),
        pausedText: /暂停|停手/.test(einkText),
        ejectLabel: document.querySelector('#btn-eject-or-launch').textContent,
      };
    });
    check(stardewDocked.labelHeight === 25 && stardewDocked.clearance >= -1 && stardewDocked.cartIconOk && stardewDocked.einkIconOk && stardewDocked.waitingFarm && stardewDocked.pausedText && stardewDocked.ejectLabel.includes('退带'), 'Stardew docked header/e-ink check failed: ' + JSON.stringify(stardewDocked));
    // Hold disconnect() while an intermediate disconnected desk-state arrives -> cartridge MUST stay docked until disconnect() finishes undockToHub!
    await exec(() => {
      window.__test.holdNextDisconnect();
      document.querySelector('#btn-eject-or-launch').click();
    });
    await new Promise((r) => setTimeout(r, 30));
    await exec((d, gList) => {
      window.__test.pushDesk({ ...d, connected: false, game: '', gameId: '', games: gList, update: { ...d.update, runtimeVersion: '0.9.0' } });
    }, baseDesk, v09Games);
    const midEject = await exec(() => ({
      stillDocked: Boolean(document.querySelector('#docked-cart-holder .rom-cart')),
      stillPlayView: !document.querySelector('#view-play').hidden,
    }));
    check(midEject.stillDocked && midEject.stillPlayView, 'intermediate desk-state must not eject cartridge before disconnect() finishes undockToHub: ' + JSON.stringify(midEject));
    await exec(() => window.__test.releaseDisconnect());
    await new Promise((r) => setTimeout(r, 50));
    const afterEject = await exec(() => ({
      disconnectCalls: window.__test.calls.disconnect,
      vacant: Boolean(document.querySelector('#cart-grid .vacant')),
      viewGamesVisible: !document.querySelector('#view-games').hidden,
    }));
    check(afterEject.disconnectCalls >= 2 && !afterEject.vacant && afterEject.viewGamesVisible, 'eject must disconnect and return cartridge cleanly: ' + JSON.stringify(afterEject));

    // Same-length art swap after rescan MUST update img.cart-cover src!
    await exec(() => {
      window.__test.setArtAltMode(true);
      document.querySelector('#btn-scan-games').click();
    });
    await new Promise((r) => setTimeout(r, 70));
    const swappedCover = await exec(() => document.querySelector('.rom-cart[data-game-id="stardew"] img.cart-cover')?.src || '');
    check(swappedCover.includes('AAgGBgcGBQ'), 'rescan must update same-length cover art in place: ' + swappedCover.slice(0, 48));

    // Scorchpot windowOnly locks mode rocker & shows 只嵌画面
    await exec((d, gList) => {
      window.__test.pushDesk({
        ...d,
        connected: false,
        game: '',
        gameId: '',
        dock: { layout: 'stage', embedded: true, targetTitle: 'Feed the Scorchpot' },
        launchProgress: { active: false, gameId: 'scorchpot', gameName: '喂龙高手', phase: 'ready', stepIndex: 4, message: '就绪', startedAt: 100, updatedAt: 200 },
        games: gList,
        update: { ...d.update, runtimeVersion: '0.9.0' },
      });
    }, baseDesk, v09Games);
    const scorchCheck = await exec(() => ({
      locked: document.querySelector('#mode-switch-well').classList.contains('locked'),
      text: document.querySelector('#eink-window').innerText,
    }));
    check(scorchCheck.locked && scorchCheck.text.includes('只嵌画面'), 'windowOnly Scorchpot must lock mode rocker and say 只嵌画面: ' + JSON.stringify(scorchCheck));

    // Reset to idle desk & check 960x640 (232px deck) and 1280x720 (300px deck) + 0 horizontal overflow across ALL 6 views!
    await exec((d, gList) => {
      window.__test.pushDesk({
        ...d,
        connected: false,
        game: '',
        gameId: '',
        dock: { layout: 'hub', embedded: false, previewSourceId: '' },
        launchProgress: { active: false, phase: 'idle', stepIndex: 0, message: '', startedAt: 0, updatedAt: 0 },
        games: gList,
        update: { ...d.update, runtimeVersion: '0.9.0' },
      });
    }, baseDesk, v09Games);
    for (const [vw, vh] of [[960, 640], [1280, 720]]) {
      w.setContentSize(vw, vh);
      await new Promise((r) => setTimeout(r, 60));
      const ov = await exec(async (expectedW) => {
        const out = [];
        let deckW = 0;
        let deckOnRight = false;
        let stageNoTransform = true;
        const visible = (el) => el && el.clientWidth > 0 && el.clientHeight > 0 && getComputedStyle(el).visibility === 'visible';
        for (const name of ['games', 'play', 'weights', 'playbook', 'settings', 'update']) {
          document.querySelector('#nav-' + name).click();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          if (name === 'games') {
            const m = document.querySelector('#deck-machine').getBoundingClientRect();
            deckW = Math.round(m.width);
            deckOnRight = m.left > window.innerWidth / 2 && m.right <= window.innerWidth + 1;
          }
          if (name === 'play') {
            for (let el = document.querySelector('#stage-viewport'); el; el = el.parentElement) {
              const st = getComputedStyle(el);
              if ((st.transform !== 'none' && !new DOMMatrix(st.transform).isIdentity) || parseFloat(st.zoom) !== 1) stageNoTransform = false;
            }
          }
          for (const el of document.querySelectorAll('html,body,main,header,nav,section,aside,article,footer,form,fieldset,div,ul,ol,li,details,summary,label,button')) {
            if (!visible(el)) continue;
            const dx = el.scrollWidth - el.clientWidth;
            if (dx <= 0) continue;
            if (el.matches('.game-path[title]') && !el.childElementCount && el.title === el.textContent) continue;
            out.push([name, el.id || el.className || el.tagName, dx]);
          }
        }
        return { out, deckW, deckOnRight, stageNoTransform, expectedW };
      }, vw === 960 ? 232 : 300);
      check(ov.deckW === ov.expectedW && ov.deckOnRight && ov.stageNoTransform, 'v0.9.0 deck geometry at ' + vw + 'x' + vh + ': ' + JSON.stringify(ov));
      check(ov.out.length === 0, 'v0.9.0 overflow at ' + vw + 'x' + vh + ': ' + JSON.stringify(ov.out));
    }

    check(consoleErrors.length === 0, 'renderer emitted console errors (e.g. CSP): ' + JSON.stringify(consoleErrors));
    w.destroy();
    app.exit(0);
  } catch (err) {
    fail(err && err.stack ? err.stack : String(err));
  }
});
`;

  try {
    fs.writeFileSync(scriptPath, harnessCode, 'utf8');
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const r = spawnSync(electronExe, [scriptPath], {
      env,
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    assert.equal(r.status, 0, `Electron offscreen UI regression failed (status=${r.status}):\nSTDOUT:\n${r.stdout}\nSTDERR:\n${r.stderr}`);
  } finally {
    await fs.promises.rm(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 120 });
    assert.equal(fs.existsSync(tmpRoot), false, `temp test dir cleanup failed: ${tmpRoot}`);
  }
});

test('translator deterministically renders Inscryption and Stardew Valley actions and vitals in Chinese', () => {
  assert.equal(translateAction('draw_squirrel'), '抽取松鼠牌');
  assert.equal(translateAction('ring_bell'), '敲响战斗铃铛');
  assert.equal(translateAction('play_card_slot', { slot: 2, card: 'Wolf' }), '放牌至第 3 号槽位（Wolf）');
  assert.equal(translateAction('face', { direction: 'down' }), '原地转向（朝下）');
  assert.equal(translateAction('walk_to', { x: 12, y: 24 }), '步行前往 (12, 24)');
  assert.equal(translateAction('select_slot', { slot: 0 }), '切换至快捷栏第 1 格');
  assert.equal(translateAction('gift', { npc: 'Abigail' }), '向「Abigail」赠送礼物');

  const svJsonChips = extractChineseVitals(JSON.stringify({ location: 'Farm', x: 12, y: 24, health: 100, stamina: 270, time: 630, facing: 'down' }));
  assert.ok(svJsonChips.some((c) => c.text.includes('Farm')));
  assert.ok(svJsonChips.some((c) => c.text.includes('06:30')));
  assert.ok(svJsonChips.some((c) => c.text.includes('270')));

  const svChips = extractChineseVitals('【星露谷物语】地点：农场 | 时间：09:30 | 体力：210/270 | 金币：1520g');
  assert.ok(svChips.some((c) => c.text.includes('农场')));
  assert.ok(svChips.some((c) => c.text.includes('210/270')));
  assert.ok(svChips.some((c) => c.text.includes('1520g')));

  const insChips = extractChineseVitals('Inscryption | Scale: +2 | Bones: 4 | Candles: 2');
  assert.ok(insChips.some((c) => c.text.includes('+2')));
  assert.ok(insChips.some((c) => c.text.includes('4')));
});
