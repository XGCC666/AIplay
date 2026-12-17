const {fixtureDir}=require('./fixture.cjs')
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { shouldUseSteamLaunch, GameLibrary } = require('../lib/games');
const { computeClampedStageRect } = require('../lib/dock');
const {
  WeightStore,
  parseScoringWeightText,
  normalizeGitHubRawUrl,
} = require('../lib/weights');
const { Desk } = require('../lib/game');
const { PlaybookStore } = require('../lib/playbooks');
const { LocalMcpServer } = require('../lib/mcp-server');
const { DecisionBrain } = require('../runtime/brain/brain');

function mkTempHome(prefix) {
  fs.mkdirSync('.tmp', { recursive: true });
  return fixtureDir(prefix);
}

test('v0.4.0: STS2 launches via Steam (fixes 请用Steam启动), while Balatro with steam_appid.txt or custom exe spawns directly', () => {
  const tmp = mkTempHome('steam-launch-');
  const stsExe = path.join(tmp, 'sts2', 'SlayTheSpire2.exe');
  const balExe = path.join(tmp, 'balatro', 'Balatro.exe');
  fs.mkdirSync(path.dirname(stsExe), { recursive: true });
  fs.mkdirSync(path.dirname(balExe), { recursive: true });
  fs.writeFileSync(stsExe, 'stub');
  fs.writeFileSync(balExe, 'stub');
  fs.writeFileSync(path.join(path.dirname(balExe), 'steam_appid.txt'), '2379780');

  assert.equal(shouldUseSteamLaunch({ steamAppId: '2868840', launchViaSteam: true, exePath: stsExe }), true);
  assert.equal(shouldUseSteamLaunch({ steamAppId: '2379780', launchViaSteam: false, exePath: balExe }), false);
  // Missing steam_appid.txt on a Steam game falls back safely to Steam launch
  assert.equal(shouldUseSteamLaunch({ steamAppId: '2379780', launchViaSteam: false, exePath: stsExe }), true);
  // Custom non-Steam exe has no steamAppId -> direct launch
  assert.equal(shouldUseSteamLaunch({ steamAppId: undefined, launchViaSteam: false, exePath: stsExe }), false);
});

test('v0.4.0: Clamped stage viewport math NEVER exceeds Hub center box at standard, fullscreen, or HiDPI scales', () => {
  // 1920x1080 maximized Hub (100% DPI), top rail 58px + stage bar 40px, right companion rail 384px
  const hubFull = { x: 0, y: 0, width: 1920, height: 1040 };
  const stageCss = { x: 16, y: 110, width: 1490, height: 916 };
  const clamped = computeClampedStageRect(hubFull, stageCss, 1.0, { x: 0, y: 0, width: 1920, height: 1080 });
  assert.equal(clamped.x, 16);
  assert.equal(clamped.y, 110);
  assert.equal(clamped.width, 1490);
  assert.equal(clamped.height, 916);
  assert.ok(clamped.x + clamped.width <= hubFull.width - 384);

  // Oversized stage request attempting to spill past Hub fullscreen bounds gets strictly clamped!
  const spill = computeClampedStageRect(hubFull, { x: 16, y: 110, width: 2400, height: 1600 }, 1.0, { x: 0, y: 0, width: 1920, height: 1080 });
  assert.ok(spill.x + spill.width <= hubFull.x + hubFull.width);
  assert.ok(spill.y + spill.height <= hubFull.y + hubFull.height);

  // 150% DPI scaling on 2560x1440 display
  const hubHiDpi = { x: 150, y: 90, width: 1980, height: 1260 };
  const hiRes = computeClampedStageRect(hubHiDpi, { x: 16, y: 100, width: 900, height: 700 }, 1.5, { x: 0, y: 0, width: 2560, height: 1440 });
  assert.equal(hiRes.x, 150 + 24);
  assert.equal(hiRes.y, 90 + 150);
  assert.equal(hiRes.width, 1350);
  assert.equal(hiRes.height, 1050);
  assert.ok(hiRes.x + hiRes.width <= hubHiDpi.x + hubHiDpi.width);
  assert.ok(hiRes.y + hiRes.height <= hubHiDpi.y + hubHiDpi.height);
});

test('v0.4.0: WeightStore parses GitHub STS2 formats (sts2-advisor, SpireAdvisor removal, CSV, custom, SpireNet .pt, sts2ai .bin) and isolates per game', async () => {
  const home = mkTempHome('weights-');
  const store = new WeightStore(home);

  // 1. GitHub URL normalization & SSRF host allowlist
  assert.equal(
    normalizeGitHubRawUrl('https://github.com/ebadon16/sts2-advisor/blob/main/QuestceSpire/Data/CardTiers/ironclad.json'),
    'https://raw.githubusercontent.com/ebadon16/sts2-advisor/main/QuestceSpire/Data/CardTiers/ironclad.json'
  );
  assert.throws(() => normalizeGitHubRawUrl('https://evil.example/weights.json'), /GitHub/);

  // 2. Import ebadon16/sts2-advisor CardTiers JSON
  const advisorFile = path.join(home, 'ironclad.json');
  fs.writeFileSync(
    advisorFile,
    JSON.stringify({
      character: 'ironclad',
      cards: [
        { id: 'Bloodletting', baseTier: 'S', synergies: ['self_damage', 'exhaust'], antiSynergies: [], notes: 'Top energy' },
        { id: 'Battle Trance', baseTier: 'A', synergies: ['draw'], antiSynergies: [], notes: '0-cost draw 3' },
        { id: 'Armaments', baseTier: 'C', synergies: ['block'], antiSynergies: [], notes: 'Too slow' },
        { id: 'Strike Ironclad', baseTier: 'D', synergies: ['damage'], antiSynergies: [], notes: 'Starter' },
      ],
    })
  );
  const p1 = await store.importLocalFile('sts2', advisorFile, 'v0.111.1');
  assert.equal(p1.format, 'sts2-advisor-tiers');
  assert.equal(p1.entryCount, 4);
  assert.equal(p1.kind, 'scoring');

  // 3. Parse YuuLuo/spire-advisor removal-ratings.json format
  const removalParsed = parseScoringWeightText(
    JSON.stringify({
      version: 1,
      game_version: 'v0.114.0',
      ratings: { ADRENALINE: 5, STRIKE_IRONCLAD: 1, ASCENDERS_BANE: 0 },
      curses: ['ASCENDERS_BANE'],
    }),
    'removal-ratings.json'
  );
  assert.equal(removalParsed.format, 'spire-advisor-removal');
  assert.equal(removalParsed.entries.length, 3);
  assert.ok(removalParsed.entries.find((e) => e.id === 'ADRENALINE').score >= 90);
  assert.ok(removalParsed.entries.find((e) => e.id === 'ASCENDERS_BANE').score <= 20);

  // 4. Parse CSV weights
  const csvParsed = parseScoringWeightText('card,score,tier,notes\nBash,72,B,Vulnerable\nWhirlwind,84,A,AOE\n', 'custom.csv');
  assert.equal(csvParsed.format, 'generic-csv');
  assert.equal(csvParsed.entries.length, 2);

  // 5. Inspect GitHub neural RL weights (.pt SpireNet + .bin HalfVulpes/sts2ai) safely without pickle execution
  const fakePt = path.join(home, 'IRONCLAD-s49r4-h18-v97070-ema.pt');
  fs.writeFileSync(fakePt, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00]));
  const pPt = await store.importLocalFile('sts2', fakePt, 'v0.111.1');
  assert.equal(pPt.format, 'spirenet-pt');
  assert.equal(pPt.kind, 'neural');
  assert.equal(pPt.character, 'ironclad');
  // Deploy .pt into SpireAdvisor models dir
  const deployDir = path.join(home, 'SpireAdvisorModels');
  const deployed = store.deployNeuralToSpireAdvisor('sts2', pPt.id, deployDir);
  assert.ok(fs.existsSync(deployed.targetPath));
  assert.equal(deployed.profile.deployedToSpireAdvisor, true);

  const fakeBin = path.join(home, 'defect.bin');
  fs.writeFileSync(fakeBin, Buffer.from('STS2AI_BIN_TEST'));
  const pBin = await store.importLocalFile('sts2', fakeBin, 'v0.111.1');
  assert.equal(pBin.format, 'sts2ai-bin');
  assert.equal(pBin.character, 'defect');

  // 6. Chinese card names in STS2 match English sts2-advisor entries + flag below skip threshold!
  const stateCn = '## 选牌奖励 (Ironclad)\n- `0`: 放血\n- `1`: 战斗专注\n- `2`: 武装';
  const guidance = store.buildGuidanceForState('sts2', stateCn, []);
  assert.ok(guidance);
  assert.equal(guidance.matched.length, 3);
  const blood = guidance.matched.find((m) => m.matchedId === 'Bloodletting');
  const arm = guidance.matched.find((m) => m.matchedId === 'Armaments');
  assert.ok(blood && blood.tier === 'S' && !blood.belowSkipThreshold);
  assert.ok(arm && arm.tier === 'C' && arm.belowSkipThreshold);

  // Strict per-game isolation: STS2 weights never leak to Balatro
  assert.equal(store.buildGuidanceForState('balatro', stateCn, []), null);

  // 7. Create custom weight file, edit policy/entry, export JSON, and verify DecisionBrain + MCP read_weights integration
  const custom = store.createCustomProfile('balatro', {
    name: '小丑牌自定义权重',
    policy: { skipThreshold: 60, deckSoftCap: 15, notes: '高倍率小丑优先' },
    entries: [{ id: 'Blueprint', score: 98, tier: 'S' }],
  });
  store.updateProfile('balatro', custom.id, { upsertEntry: { id: 'Brainstorm', score: 95, tier: 'S' } });
  const exported = JSON.parse(store.exportProfileJson('balatro', custom.id));
  assert.equal(exported.schema, 'indie-hub-weights-v1');
  assert.equal(exported.entries.length, 2);

  // DecisionBrain honors weightGuidance in fixed-rule ordering (prioritizing high-weighted bash over strike!)
  const mockWeight = store.createCustomProfile('mock-spire', {
    name: '优先重击测试权重',
    entries: [
      { id: 'bash', score: 99, tier: 'S' },
      { id: 'strike', score: 20, tier: 'D' },
    ],
  });
  assert.ok(mockWeight.id);
  const mockGuidance = store.buildGuidanceForState('mock-spire', '第1回合 能量:3 护甲:5', [
    { name: 'play_card', schema: { properties: { card_id: { enum: ['strike_1', 'bash_1'] } } } },
  ]);
  const brain = new DecisionBrain({ provider: 'fixed-rule', planEnabled: false });
  const res = await brain.propose(
    {
      game: 'MockSpire',
      sessionId: 's1',
      stateVersion: 1,
      context: ['第1回合 能量:3 护甲:5 敌人意图:蓄力'],
      force: { state: '第1回合 能量:3 护甲:5 敌人意图:蓄力', query: '出牌', action_names: ['play_card'] },
      actions: [{ name: 'play_card', description: 'play', schema: { type: 'object', properties: { card_id: { type: 'string', enum: ['strike_1', 'bash_1'] } }, required: ['card_id'] } }],
    },
    { weightGuidance: mockGuidance }
  );
  assert.equal(res.status, 'ok');
  assert.equal(res.proposal.data.card_id, 'bash_1');

  // MCP read_weights tool returns game's weights
  const desk = new Desk(() => new DecisionBrain({ provider: 'mcp' }), 5000, (gid, st, act) => store.buildGuidanceForState(gid, st, act));
  const pb = new PlaybookStore(home);
  const gl = new GameLibrary(home);
  const mcp = new LocalMcpServer(home, '', desk, pb, gl, () => {}, store);
  const st = await mcp.start(0);
  try {
    const headers={'Content-Type':'application/json',Authorization:'Bearer '+mcp.getToken()}
    const init=await fetch(st.url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize'})})
    headers['MCP-Session-Id']=init.headers.get('mcp-session-id')
    await init.json()
    await fetch(st.url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})})
    const resp = await fetch(st.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'read_weights', arguments: { gameId: 'sts2' } } }),
    });
    const j = await resp.json();
    const body = JSON.parse(j.result.content[0].text);
    assert.equal(body.gameId, 'sts2');
    assert.ok(body.profiles.length >= 3);
  } finally {
    await mcp.stop();
  }
});
