const {fixtureDir}=require('./fixture.cjs')
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { WebSocket } = require('ws');

const { Desk } = require('../lib/game');
const { ManagedBalatroBridge } = require('../lib/balatro-bridge');
const { PlaybookStore, DEFAULT_WEIGHT_BY_OUTCOME } = require('../lib/playbooks');
const { DecisionBrain } = require('../runtime/brain/brain');
const { ContextCompressor } = require('../runtime/brain/compressor');
const { extractChineseVitals } = require('../runtime/brain/translator');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, timeout = 6000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(20);
  }
  throw new Error('Timeout waiting for condition');
}

function mkTempHome(prefix) {
  fs.mkdirSync('.tmp', { recursive: true });
  return fixtureDir(prefix);
}

test('v0.5.0: Closing Balatro immediately disconnects ManagedBalatroBridge and clears Hub connected state', async (t) => {
  let currentGs = {
    state: 'SELECTING_HAND',
    seed: 'SEED001',
    deck: 'RED',
    stake: 'WHITE',
    ante_num: 2,
    round_num: 4,
    money: 15,
    won: false,
    round: { chips: 120, hands_left: 3, discards_left: 2 },
    blinds: { small: { type: 'SMALL', name: 'Small Blind', status: 'CURRENT', score: 800 } },
    jokers: { cards: [], limit: 5 },
    consumables: { cards: [], limit: 2 },
    hand: { cards: [{ id: 1, key: 'H_A', value: { suit: 'H', rank: 'A' } }] },
  };

  const rpcServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const rpc = JSON.parse(body || '{}');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (rpc.method === 'health') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { status: 'ok' } }));
      } else {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: currentGs }));
      }
    });
  });
  rpcServer.listen(0, '127.0.0.1');
  await once(rpcServer, 'listening');
  t.after(() => {
    try {
      rpcServer.close();
    } catch {}
  });
  const rpcUrl = `http://127.0.0.1:${rpcServer.address().port}`;

  const desk = new Desk(() => new DecisionBrain({ provider: 'fixed-rule' }), 5000, undefined, 0);
  await desk.listen(0);
  t.after(() => desk.stop());

  let exitedNotified = false;
  const bridge = new ManagedBalatroBridge(
    desk.url,
    rpcUrl,
    () => {},
    () => {
      exitedNotified = true;
    },
    { pollIntervalMs: 80, pollTimeoutMs: 400, maxPollFailures: 2 }
  );
  t.after(() => bridge.stop());
  bridge.start();

  await until(() => desk.state().connected && desk.gameId === 'balatro' && desk.run.ante === 2);
  assert.equal(desk.run.status, 'active');
  assert.equal(desk.run.ante, 2);
  assert.equal(desk.run.round, 4);

  // Simulate Balatro.exe closing completely (RPC server stops accepting connections)
  rpcServer.closeAllConnections?.();
  await new Promise((resolve) => rpcServer.close(() => resolve()));

  await until(() => !desk.state().connected && exitedNotified, 4000);
  const st = desk.state();
  assert.equal(st.connected, false);
  assert.equal(st.game, '');
  assert.equal(st.gameId, '');
  assert.equal(st.stateVersion, 0);
  assert.equal(st.run.status, 'idle');
  assert.equal(st.run.ante, null);
  assert.equal(st.run.floor, null);
});

test('v0.5.0: STS2 multi-run lifecycle resets floor/runId on new run, catches explicit win/loss AND implicit manual exit, and resets cleanly on game switch', async (t) => {
  const desk = new Desk(() => new DecisionBrain({ provider: 'fixed-rule' }), 5000, undefined, 0);
  await desk.listen(0);
  t.after(() => desk.stop());

  const endedEvents = [];
  desk.on('run-ended', (p) => endedEvents.push(p));

  const ws1 = new WebSocket(desk.url);
  await once(ws1, 'open');
  t.after(() => ws1.close());
  const sendSts = (command, data) => ws1.send(JSON.stringify({ command, game: 'Slay The Spire 2', data }));

  sendSts('startup');
  await until(() => desk.gameId === 'sts2');
  assert.equal(desk.run.status, 'idle');

  // Run 1: Act 1 Row 4 (floor 5) -> Defeat!
  sendSts('actions/register', { actions: [{ name: 'select_map_node', description: 'map' }] });
  sendSts('context', { message: '# You are on the map and about to travel somewhere. Act 1\nYour current position is Row:4, Collumn: 2' });
  await until(() => desk.run.status === 'active' && desk.run.floor === 5);
  const run1Id = desk.runId;
  assert.equal(desk.run.runIndex, 1);
  assert.equal(desk.run.act, 1);

  sendSts('context', {
    message: '## Defeat\nThe run ended in defeat.\n\n## Run Summary\n- **Floor reached:** 5\n- **Killed by:** Gremlin Nob',
  });
  await until(() => endedEvents.length === 1);
  assert.equal(endedEvents[0].outcome, 'loss');
  assert.equal(endedEvents[0].runId, run1Id);
  assert.equal(endedEvents[0].floor, 5);

  // Return to Character Select -> Start Run 2 in SAME WebSocket session!
  sendSts('actions/unregister', { action_names: ['select_map_node'] });
  sendSts('actions/register', { actions: [{ name: 'embark', description: 'Start a new run' }] });
  sendSts('context', { message: '# Select a character and embark on your adventure to conquer the Spire!' });
  await until(() => desk.run.status === 'lobby');
  assert.equal(desk.run.floor, null);

  sendSts('actions/unregister', { action_names: ['embark'] });
  sendSts('actions/register', { actions: [{ name: 'select_map_node', description: 'map' }] });
  sendSts('context', { message: '# You are on the map and about to travel somewhere. Act 1\nYour current position is Row:0, Collumn: 1' });
  await until(() => desk.run.status === 'active' && desk.run.runIndex === 2);
  const run2Id = desk.runId;
  assert.notEqual(run2Id, run1Id, 'Run 2 must allocate a fresh runId so run-ended is not blocked');
  assert.equal(desk.run.floor, 1, 'Run 2 floor must reset to 1, not continue from Run 1 floor 5');

  // Run 2 ends in Victory!
  sendSts('context', {
    message: '## Victory\nThe run ended in victory.\n\n## Run Summary\n- **Floor reached:** 51\n- **Final encounter:** The Heart',
  });
  await until(() => endedEvents.length === 2);
  assert.equal(endedEvents[1].outcome, 'win');
  assert.equal(endedEvents[1].runId, run2Id);
  assert.equal(endedEvents[1].floor, 51);

  // Run 3: Implicit loss (player manually clicks back to MainMenu start_run without GameOverHandler context!)
  sendSts('context', { message: '# You are on the map and about to travel somewhere. Act 1\nYour current position is Row:2, Collumn: 0' });
  sendSts('context', { message: '## You are in combat\n### It is currently round 2\n# You currently have 12 HP out of 80 max HP and 0 Block' });
  await until(() => desk.run.runIndex === 3 && desk.run.status === 'active');
  sendSts('actions/unregister', { action_names: ['select_map_node'] });
  sendSts('actions/register', { actions: [{ name: 'start_run', description: 'Start a new run' }] });
  await until(() => endedEvents.length === 3);
  assert.equal(endedEvents[2].outcome, 'abandoned');
  assert.equal(desk.run.status, 'lobby');
  assert.equal(desk.run.floor, null);

  // Switch game from STS2 -> Balatro: stateVersion, floor, act, runIndex MUST all reset!
  const stsStateVersionBeforeSwitch = desk.stateVersion;
  assert.ok(stsStateVersionBeforeSwitch > 5);
  ws1.close();
  await until(() => !desk.socket);
  assert.equal(desk.stateVersion, 0, 'Disconnecting must reset stateVersion to 0');

  const ws2 = new WebSocket(desk.url);
  await once(ws2, 'open');
  t.after(() => ws2.close());
  const sendBal = (command, data) => ws2.send(JSON.stringify({ command, game: 'Balatro (小丑牌)', data }));
  sendBal('startup');
  sendBal('context', { message: '【小丑牌 · BLIND_SELECT】底注 Ante 1 | 第 0 回合 | 金币 $4 | 牌组 RED | 种子 NEW999' });
  await until(() => desk.gameId === 'balatro' && desk.run.status === 'active');
  assert.equal(desk.run.runIndex, 1, 'New game must start at runIndex 1');
  assert.equal(desk.run.floor, null, 'STS2 floor must NOT leak into Balatro');
  assert.equal(desk.run.act, null, 'STS2 act must NOT leak into Balatro');
  assert.equal(desk.run.ante, 1);
  assert.ok(desk.stateVersion < stsStateVersionBeforeSwitch, 'New game stateVersion must start fresh');
});

test('v0.5.0: Balatro bridge triggers auto-reflection on Loss (GAME_OVER), Win (ROUND_EVAL won=true), AND Quick-Restart (seed switch)', async (t) => {
  let currentGs = {
    state: 'SELECTING_HAND',
    seed: 'RUN_LOSS_1',
    deck: 'BLACK',
    stake: 'WHITE',
    ante_num: 4,
    round_num: 9,
    money: 14,
    won: false,
    round: { chips: 12180, hands_left: 1, discards_left: 0 },
    blinds: { boss: { type: 'BOSS', name: 'The Fish', status: 'CURRENT', score: 18000 } },
    jokers: { cards: [], limit: 6 },
    consumables: { cards: [], limit: 2 },
    hand: { cards: [{ id: 1, key: 'H_K', value: { suit: 'H', rank: 'K' } }] },
  };

  const rpcServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const rpc = JSON.parse(body || '{}');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (rpc.method === 'health') res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { status: 'ok' } }));
      else res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: currentGs }));
    });
  });
  rpcServer.listen(0, '127.0.0.1');
  await once(rpcServer, 'listening');
  t.after(() => rpcServer.close());

  const desk = new Desk(() => new DecisionBrain({ provider: 'fixed-rule' }), 5000, undefined, 0);
  await desk.listen(0);
  t.after(() => desk.stop());

  const ended = [];
  desk.on('run-ended', (p) => ended.push(p));

  const bridge = new ManagedBalatroBridge(desk.url, `http://127.0.0.1:${rpcServer.address().port}`, undefined, undefined, {
    pollIntervalMs: 70,
    pollTimeoutMs: 500,
  });
  t.after(() => bridge.stop());
  bridge.start();

  await until(() => desk.gameId === 'balatro' && desk.run.ante === 4);

  // 1. Run 1 loses at Ante 4 Boss -> GAME_OVER (won: false)
  currentGs = { ...currentGs, state: 'GAME_OVER', won: false, round: { chips: 16644, hands_left: 0, discards_left: 0 } };
  await until(() => ended.length === 1);
  assert.equal(ended[0].outcome, 'loss');

  // 2. Run 2 starts with new seed and wins Ante 8 Boss -> ROUND_EVAL (won: true)!
  currentGs = {
    ...currentGs,
    state: 'SELECTING_HAND',
    seed: 'RUN_WIN_2',
    ante_num: 8,
    round_num: 24,
    won: false,
    round: { chips: 90000, hands_left: 2, discards_left: 1 },
    blinds: { boss: { type: 'BOSS', name: 'Crimson Heart', status: 'CURRENT', score: 100000 } },
  };
  await until(() => desk.run.runIndex === 2 && desk.run.ante === 8);
  currentGs = { ...currentGs, state: 'ROUND_EVAL', won: true, round: { chips: 120000, hands_left: 1, discards_left: 1 } };
  await until(() => ended.length === 2);
  assert.equal(ended[1].outcome, 'win');

  // 3. Run 3 reaches Ante 2 Round 5 and player quick-restarts with R (direct seed jump to RUN_FRESH_4, Ante 1 Round 0)!
  currentGs = {
    ...currentGs,
    state: 'SELECTING_HAND',
    seed: 'RUN_RESTART_3',
    ante_num: 2,
    round_num: 5,
    won: false,
    round: { chips: 200, hands_left: 2, discards_left: 1 },
  };
  await until(() => desk.run.runIndex === 3 && desk.run.ante === 2);
  currentGs = {
    ...currentGs,
    state: 'BLIND_SELECT',
    seed: 'RUN_FRESH_4',
    ante_num: 1,
    round_num: 0,
    won: false,
    round: { chips: 0, hands_left: 4, discards_left: 3 },
  };
  await until(() => ended.length === 3 && desk.run.runIndex === 4);
  assert.equal(ended[2].outcome, 'abandoned', 'Quick-restart mid-run must finalize previous run as abandoned');
  assert.equal(desk.run.ante, 1);
  assert.equal(desk.run.round, 0);
});

test('v0.5.0: Failed run reflections carry higher weight (2.0 > win 1.0), prioritize in prompt & compressor, boost on repeat failure, and preserve legacy data', () => {
  const home = mkTempHome('pb-weight-');
  const store = new PlaybookStore(home);

  // Verify default weight hierarchy
  assert.ok(DEFAULT_WEIGHT_BY_OUTCOME.loss > DEFAULT_WEIGHT_BY_OUTCOME.win);
  assert.equal(DEFAULT_WEIGHT_BY_OUTCOME.loss, 2.0);
  assert.equal(DEFAULT_WEIGHT_BY_OUTCOME.win, 1.0);

  // Record a WIN first, then a LOSS, then another newer WIN matching sceneHint '选牌'
  const w1 = store.recordRunReflection(
    'sts2',
    { runId: 'run-w1', gameName: '杀戮尖塔 2', outcome: 'win', stageLabel: '第 3 幕 · 第 50 层', summary: '通关' },
    [{ title: '胜局思路', lesson: '保持抽牌与能量循环顺畅', situation: '战斗' }],
    'auto'
  );
  const l1 = store.recordRunReflection(
    'sts2',
    { runId: 'run-l1', gameName: '杀戮尖塔 2', outcome: 'loss', stageLabel: '第 1 幕 · 第 6 层', summary: '死于地精大块头' },
    [{ title: '前期缺输出翻车', lesson: '第一层精英前必须拿高伤攻击牌，不要光拿技能', situation: '选牌阶段' }],
    'auto'
  );
  const w2 = store.recordRunReflection(
    'sts2',
    { runId: 'run-w2', gameName: '杀戮尖塔 2', outcome: 'win', stageLabel: '第 3 幕 · 第 51 层', summary: '再次通关' },
    [{ title: '胜局选牌技巧', lesson: '高协同稀有牌优先拿取', situation: '选牌阶段' }],
    'auto'
  );

  assert.equal(w1.added[0].weight, 1.0);
  assert.equal(l1.added[0].weight, 2.0);
  assert.equal(w2.added[0].weight, 1.0);

  // Loss reflection MUST rank above newer win reflections in both getBook() and selectForPrompt()
  const book = store.getBook('sts2');
  assert.equal(book.entries[0].outcome, 'loss');
  assert.equal(book.entries[0].weight, 2.0);

  const selected = store.selectForPrompt('sts2', 'select_card');
  assert.equal(selected[0].outcome, 'loss');
  assert.equal(selected[0].title, '前期缺输出翻车');

  // Repeating the same mistake in another failed run boosts its weight even higher!
  const l2 = store.recordRunReflection(
    'sts2',
    { runId: 'run-l2', gameName: '杀戮尖塔 2', outcome: 'loss', stageLabel: '第 1 幕 · 第 7 层', summary: '又死于地精大块头' },
    [{ title: '再次翻车', lesson: '第一层精英前必须拿高伤攻击牌，不要光拿技能', situation: '选牌阶段' }],
    'auto'
  );
  assert.equal(l2.added[0].weight, 2.5);

  // Capacity cap: when 8 loss + 8 win entries exist, all 8 loss entries take top slots within 12-entry cap
  for (let i = 1; i <= 7; i++) {
    store.addEntry('sts2', { title: `败局教训${i}`, lesson: `未过关避坑第 ${i} 条`, outcome: 'loss' });
    store.addEntry('sts2', { title: `胜局经验${i}`, lesson: `通关参考第 ${i} 条`, outcome: 'win' });
  }
  const top12 = store.selectForPrompt('sts2', '', 12, 4000);
  assert.equal(top12.length, 12);
  const lossInTop12 = top12.filter((e) => e.outcome === 'loss').length;
  assert.equal(lossInTop12, 8, 'All 8 high-weight loss entries must be kept before win entries');

  // ContextCompressor & DecisionBrain explicitly highlight high-weight failure avoidance
  const comp = new ContextCompressor({ playbookEntries: selected });
  const { payload } = comp.buildPayload({
    game: 'Slay The Spire 2',
    stateVersion: 1,
    context: ['## Card Reward'],
    actions: [{ name: 'skip', description: 'skip' }],
    force: null,
  });
  assert.ok(payload.gamePlaybook[0].includes('败局避坑') && payload.gamePlaybook[0].includes('权重2.0'));
  const brain = new DecisionBrain({ provider: 'openai' });
  const msgs = brain.buildMessages(payload);
  assert.ok(msgs[0].content.includes('败局避坑'));

  // Balatro vitals translator bugfix: extracts ALL chips (Ante, Round, Money, Score, Hands, Discards)
  const balText =
    '【小丑牌 · SELECTING_HAND】底注 Ante 4 | 第 9 回合 | 金币 $14 | 牌组 BLACK | 种子 ABC\n当前盲注：The Fish（目标 18000 分，当前 12180 分）\n剩余出牌：1 次 | 剩余弃牌：0 次';
  const vitals = extractChineseVitals(balText);
  assert.ok(vitals.some((v) => v.text.includes('底注 4')));
  assert.ok(vitals.some((v) => v.text.includes('第 9 回合')));
  assert.ok(vitals.some((v) => v.text.includes('$14')));
  assert.ok(vitals.some((v) => v.text.includes('12180/18000')));
});
