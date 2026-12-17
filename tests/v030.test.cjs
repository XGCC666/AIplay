const {fixtureDir}=require('./fixture.cjs')
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { WebSocket } = require('ws');

const { Desk } = require('../lib/game');
const { PlaybookStore } = require('../lib/playbooks');
const { LocalMcpServer } = require('../lib/mcp-server');
const { GameLibrary, parseSteamLibraryPaths, identifyGameId } = require('../lib/games');
const { DecisionBrain } = require('../runtime/brain/brain');
const { MockSpireGameClient } = require('../runtime/mock-game/client');
const { translateAction, extractChineseVitals, formatReceiptChinese } = require('../runtime/brain/translator');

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

test('v0.3.0: 10-round deterministic multi-step planning cuts model calls from 40 to 10 (75% saved)', async (t) => {
  const desk = new Desk(() => new DecisionBrain({ provider: 'fixed-rule', planEnabled: true }));
  await desk.listen(0);
  t.after(() => desk.stop());

  const mock = new MockSpireGameClient({
    url: desk.mockUrl(),
    onMessageSent: (msg) => {
      if (msg.command === 'context' && mock.round <= 10) {
        setTimeout(() => {
          if (mock.ws?.readyState === 1) mock.forceDecision();
        }, 10);
      }
    },
  });
  mock.enemyHp = 500; // keep enemy alive across all 10 deterministic rounds
  await mock.connect();
  t.after(() => mock.disconnect());

  await until(() => desk.proposal);
  const beforeAutoCalls = desk.llmCalls;
  desk.setMode('auto');
  await until(() => mock.round === 11 && desk.accepted === 40, 10000);

  assert.equal(desk.sent, 40);
  assert.equal(desk.accepted, 40);
  assert.equal(desk.rejected, 0);
  // Strictly 40 actions -> 10 auto LLM calls (1 call per deterministic round, 75% fewer calls!)
  assert.equal(desk.llmCalls - beforeAutoCalls, 10, `Expected exactly 10 LLM calls for 10 rounds (40 actions), got ${desk.llmCalls - beforeAutoCalls}`);
  assert.equal(desk.planHits, 30, `Expected 30 queued plan hits (3 follow-up steps x 10 rounds), got ${desk.planHits}`);
});

test('v0.3.0: mid-plan unexpected card draw cancels remaining end_turn and replans to play new card', async (t) => {
  const desk = new Desk(() => new DecisionBrain({ provider: 'fixed-rule', planEnabled: true }));
  await desk.listen(0);
  t.after(() => desk.stop());

  const notices = [];
  desk.on('state', (s) => {
    if (s.mutationNotice) notices.push(s.mutationNotice);
  });

  const mock = new MockSpireGameClient({
    url: desk.mockUrl(),
    mutationMode: 'draw-on-third',
    mutationRound: 1,
    onMessageSent: (msg) => {
      if (msg.command === 'context' && mock.round <= 2) {
        setTimeout(() => {
          if (mock.ws?.readyState === 1) mock.forceDecision();
        }, 10);
      }
    },
  });
  await mock.connect();
  t.after(() => mock.disconnect());

  await until(() => desk.proposal);
  desk.setMode('auto');
  await until(() => mock.round === 2, 8000);

  assert.equal(mock.mutationTriggered, true);
  assert.ok(
    notices.some((n) => n.includes('摸到了新牌') && n.includes('先不结束回合')),
    `Expected mutation notice mentioning 摸到了新牌 & 先不结束回合, got: ${JSON.stringify(notices)}`
  );

  // Check round 1 action sequence: 3 cards -> unexpected draw cancels end_turn -> 4th card whirlwind_bonus -> 5th action end_turn!
  const firstFive = mock.receivedActions.slice(0, 5);
  assert.equal(firstFive.length, 5, `Expected 4 cards + end_turn = 5 actions, got ${firstFive.length}`);
  assert.equal(firstFive[3].name, 'play_card');
  assert.equal(firstFive[3].data?.card_id, 'whirlwind_bonus');
  assert.equal(firstFive[4].name, 'end_turn');
  assert.equal(desk.rejected, 0);
});

test('v0.3.0: semi-auto supports Option A default single-step confirm AND confirm-all full plan', async (t) => {
  const desk = new Desk(() => new DecisionBrain({ provider: 'fixed-rule', planEnabled: true }));
  await desk.listen(0);
  t.after(() => desk.stop());

  const mock = new MockSpireGameClient({
    url: desk.mockUrl(),
    onMessageSent: (msg) => {
      if (msg.command === 'context' && mock.round <= 2) {
        setTimeout(() => {
          if (mock.ws?.readyState === 1) mock.forceDecision();
        }, 10);
      }
    },
  });
  await mock.connect();
  t.after(() => mock.disconnect());

  await until(() => desk.game);
  desk.setMode('semi');
  await until(() => desk.proposal && desk.proposal.steps.length === 4);

  // 1. Default single-step confirmation sends ONLY 1 card, then waits for user again
  desk.confirm(desk.proposal.proposalId, 'single');
  await until(() => desk.accepted === 1 && desk.proposal);
  await sleep(120);
  assert.equal(desk.sent, 1, 'single confirm must send only 1 step');

  // 2. Confirm-all finishes remaining 3 steps of round 1 automatically
  desk.confirm(desk.proposal.proposalId, 'all');
  await until(() => mock.round === 2 && desk.accepted === 4);
  assert.equal(desk.sent, 4);
  assert.equal(desk.rejected, 0);
});

test('v0.3.0: Local MCP Server (HTTP + stdio bridge) enforces auth, Origin block, advisor/pause guards, and completes 5 real decisions without API key', async (t) => {
  const home = mkTempHome('mcp-');
  const playbooks = new PlaybookStore(home);
  const games = new GameLibrary(home);
  const desk = new Desk(() => new DecisionBrain({ provider: 'mcp' }));
  desk.setExternalBrainMode(true);
  await desk.listen(0);
  t.after(() => desk.stop());

  const bridgePath = path.resolve('tools', 'mcp-stdio-bridge.cjs');
  const mcp = new LocalMcpServer(home, bridgePath, desk, playbooks, games, () => {});
  const st = await mcp.start(0);
  t.after(() => mcp.stop());

  // Security: reject unauthorized & cross-origin browser requests
  const noAuth = await fetch(st.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(noAuth.status, 401);
  const badOrigin = await fetch(st.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mcp.getToken()}`, Origin: 'https://evil.example' },
    body: '{}',
  });
  assert.equal(badOrigin.status, 403);

  // Connect real-mode WS game (not mock ticket) so externalBrain applies
  const ws = new WebSocket(desk.url);
  await once(ws, 'open');
  t.after(() => ws.close());
  const received = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.command === 'action') {
      received.push(m.data);
      ws.send(JSON.stringify({ command: 'action/result', game: 'Slay The Spire 2', data: { id: m.data.id, success: true, message: 'Card played' } }));
      ws.send(JSON.stringify({ command: 'context', game: 'Slay The Spire 2', data: { message: `Round step ${received.length}` } }));
      ws.send(JSON.stringify({ command: 'actions/force', game: 'Slay The Spire 2', data: { state: `Step ${received.length}`, query: 'Play next', action_names: ['end_turn'] } }));
    }
  });
  ws.send(JSON.stringify({ command: 'startup', game: 'Slay The Spire 2' }));
  ws.send(JSON.stringify({ command: 'actions/register', game: 'Slay The Spire 2', data: { actions: [{ name: 'end_turn', description: 'End turn' }] } }));
  ws.send(JSON.stringify({ command: 'actions/force', game: 'Slay The Spire 2', data: { state: 'Step 0', query: 'Play', action_names: ['end_turn'] } }));
  await until(() => desk.force && desk.paused);

  // Spawn real stdio bridge to test Option A end-to-end!
  const bridge = spawn(process.execPath, [bridgePath, '--config', st.configPath], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => bridge.kill());
  const pendingRpc = new Map();
  let buf = '';
  bridge.stdout.on('data', (chunk) => {
    buf += chunk.toString();
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const obj = JSON.parse(line);
      const cb = pendingRpc.get(obj.id);
      if (cb) {
        pendingRpc.delete(obj.id);
        cb(obj);
      }
    }
  });
  let reqId = 1;
  const callStdio = (method, params) =>
    new Promise((resolve) => {
      const id = reqId++;
      pendingRpc.set(id, resolve);
      bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });

  const init = await callStdio('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'claude-code-test' } });
  assert.equal(init.result.serverInfo.name, 'indie-ai-hub');
  bridge.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const list = await callStdio('tools/list', {});
  assert.ok(list.result.tools.some((x) => x.name === 'propose_action'));

  const callTool = async (name, args = {}) => {
    const r = await callStdio('tools/call', { name, arguments: {sessionId:desk.sessionId,runId:desk.runId,...args} });
    return JSON.parse(r.result.content[0].text);
  };

  // While paused: must dispatch 0 actions!
  let gs = await callTool('get_game_state');
  let pRes = await callTool('propose_action', { stateVersion: gs.stateVersion, actionName: 'end_turn', displayName: '结束回合' });
  assert.equal(pRes.dispatched, false);
  assert.equal(pRes.status, 'paused');
  assert.equal(received.length, 0);

  // Resume in advisor mode: accepted as advice, 0 actions sent!
  desk.resume();
  gs = await callTool('get_game_state');
  pRes = await callTool('propose_action', { stateVersion: gs.stateVersion, actionName: 'end_turn', displayName: '结束回合', reasoning: '军师建议' });
  assert.equal(pRes.accepted, true);
  assert.equal(pRes.dispatched, false);
  assert.equal(pRes.status, 'advisor_only');
  assert.equal(received.length, 0);

  // Stale stateVersion rejected!
  desk.setMode('auto');
  pRes = await callTool('propose_action', { stateVersion: 1, actionName: 'end_turn' });
  assert.equal(pRes.accepted, false);
  assert.equal(pRes.status, 'stale');

  // Complete 5 real decisions via stdio MCP in auto mode!
  for (let i = 0; i < 5; i++) {
    gs = await callTool('get_game_state');
    const r = await callTool('propose_action', {
      stateVersion: gs.stateVersion,
      actionName: 'end_turn',
      displayName: `结束第 ${i + 1} 步`,
      reasoning: 'MCP 实测',
    });
    assert.equal(r.dispatched, true);
    await until(() => desk.accepted === i + 1 && !desk.pending);
  }
  assert.equal(received.length, 5);
});

test('v0.3.0: Per-game Playbooks isolate STS2 and Balatro, dedupe repeated game-over, persist across restart, and respect edit/delete/12-entry cap', () => {
  const home = mkTempHome('pb-');
  const store1 = new PlaybookStore(home);

  // 1. Record run reflections for two distinct games + duplicate notification
  const r1 = store1.recordRunReflection(
    'sts2',
    { runId: 'run-sts-1', gameName: '杀戮尖塔 2', outcome: 'loss', summary: 'Act 2 defeat' },
    [{ title: '牌组偏厚要跳过', lesson: '超过18张后低协同牌果断 skip', situation: '选牌阶段', evidence: '第2层卡手' }],
    'auto'
  );
  assert.equal(r1.duplicated, false);
  assert.equal(r1.added.length, 1);

  const dup = store1.recordRunReflection(
    'sts2',
    { runId: 'run-sts-1', gameName: '杀戮尖塔 2', outcome: 'loss', summary: 'Act 2 defeat' },
    [{ title: '重复触发', lesson: '不该重复写入' }],
    'auto'
  );
  assert.equal(dup.duplicated, true);

  store1.recordRunReflection(
    'balatro',
    { runId: 'run-bal-1', gameName: '小丑牌', outcome: 'win', summary: 'Ante 8 win' },
    [{ title: '前期保利息', lesson: '尽快攒到 $25 吃满利息再刷商店', situation: '商店', evidence: '经济滚雪球通关' }],
    'auto'
  );

  // 2. Restart persistence check (fresh instance reading same directory)
  const store2 = new PlaybookStore(home);
  const stsEntries = store2.selectForPrompt('sts2', 'select_card');
  const balEntries = store2.selectForPrompt('balatro', 'shop');
  assert.equal(stsEntries.length, 1);
  assert.equal(balEntries.length, 1);
  // Zero cross-game leakage
  assert.ok(!JSON.stringify(stsEntries).includes('利息'));
  assert.ok(!JSON.stringify(balEntries).includes('skip'));

  // 3. Edit takes effect, delete stops referencing
  const targetId = stsEntries[0].id;
  store2.updateEntry('sts2', targetId, { lesson: '牌组超过16张就严格筛选并多点跳过', pinned: true });
  assert.ok(store2.selectForPrompt('sts2')[0].lesson.includes('16张'));
  store2.deleteEntry('sts2', targetId);
  assert.equal(store2.selectForPrompt('sts2').length, 0);

  // 4. Budget cap <= 12 entries & pinned entries always prioritized
  for (let i = 1; i <= 15; i++) {
    store2.addEntry('sts2', { title: `教训 ${i}`, lesson: `这是第 ${i} 条独立测试攻略教训`, pinned: i === 15 });
  }
  const capped = store2.selectForPrompt('sts2', '', 12, 4000);
  assert.equal(capped.length, 12);
  assert.equal(capped[0].title, '教训 15');
});

test('v0.3.0: Steam library VDF parser, custom game binding, and Chinese translator work cleanly', () => {
  const sampleVdf = `"libraryfolders" { "0" { "path" "D:\\\\Steam" } "1" { "path" "E:\\\\SteamLibrary" } }`;
  assert.deepEqual(parseSteamLibraryPaths(sampleVdf), ['D:\\Steam', 'E:\\SteamLibrary']);
  assert.equal(identifyGameId('Slay The Spire 2'), 'sts2');
  assert.equal(identifyGameId('Balatro (小丑牌)'), 'balatro');

  const home = mkTempHome('games-');
  const dummyExe = path.join(home, 'MyIndieGame.exe');
  fs.writeFileSync(dummyExe, 'stub');
  const lib = new GameLibrary(home);
  const added = lib.addCustomGame({ name: '自定义独立游戏', exePath: dummyExe });
  assert.equal(added.detected, true);
  assert.equal(added.exePath, dummyExe);
  // Re-load persists custom game
  const lib2 = new GameLibrary(home);
  assert.ok(lib2.list().some((g) => g.id === added.id && g.exePath === dummyExe));
  lib2.removeCustomGame(added.id);
  assert.ok(!lib2.list().some((g) => g.id === added.id));

  // Translator produces pure Chinese from English STS2 state
  const stsText = '## You are in combat\n### It is currently round 2\n# You currently have 3 Energy\n# You currently have 72 HP out of 80 max HP and 5 Block\n## Cards in hand\n- `0`: 痛击 (Bash)\n- `1`: 防御 (Defend)';
  const vitals = extractChineseVitals(stsText);
  assert.ok(vitals.some((v) => v.text.includes('第 2 回合')));
  assert.ok(vitals.some((v) => v.text.includes('72/80')));
  assert.ok(translateAction('play_card', { card_index: 0 }, stsText).includes('痛击'));
  assert.equal(formatReceiptChinese({ success: true, message: 'Card played' }), '已成功打出卡牌');
});
