'use strict';

const { randomUUID } = require('node:crypto');

const SHELL_API_VERSION = 2;

const MODES = Object.freeze({
  ADVISOR: 'advisor', // 军师模式：只给建议，绝不向游戏发动作
  SEMI: 'semi',       // 半自动确认：仅放行经用户明确确认且版本号匹配的提案（支持只出第一步 / 确认整套）
  AUTO: 'auto',       // 全自动托管：未暂停时可由壳层唯一发送口自动逐步派发
});

const ALLOWED_MODES = new Set(Object.values(MODES));

function checkHotUpdateCompatibility(manifest, shellApiVersion = SHELL_API_VERSION) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { ok: false, reason: 'manifest 缺失或格式无效' };
  }
  if (typeof shellApiVersion !== 'number' || !Number.isInteger(shellApiVersion) || shellApiVersion < 1) {
    return { ok: false, reason: 'shellApiVersion 字段无效' };
  }
  const min = manifest.minShellApiVersion;
  if (typeof min !== 'number' || !Number.isInteger(min) || min < 1) {
    return { ok: false, reason: 'minShellApiVersion 字段无效' };
  }
  let max = Infinity;
  if (manifest.maxShellApiVersion !== undefined && manifest.maxShellApiVersion !== null) {
    if (
      typeof manifest.maxShellApiVersion !== 'number' ||
      !Number.isInteger(manifest.maxShellApiVersion) ||
      manifest.maxShellApiVersion < 1
    ) {
      return { ok: false, reason: 'maxShellApiVersion 字段无效' };
    }
    max = manifest.maxShellApiVersion;
    if (max < min) {
      return { ok: false, reason: `maxShellApiVersion (${max}) 小于 minShellApiVersion (${min})` };
    }
  }
  if (shellApiVersion < min) {
    return {
      ok: false,
      needsShellUpgrade: true,
      reason: `新业务包需要壳层 API >= ${min}（当前 ${shellApiVersion}），请更新主程序 .exe`,
    };
  }
  if (shellApiVersion > max) {
    return {
      ok: false,
      needsShellUpgrade: false,
      reason: `业务包最高支持壳层 API ${max}（当前 ${shellApiVersion}），已阻止加载`,
    };
  }
  if (
    !manifest.entries ||
    typeof manifest.entries !== 'object' ||
    typeof manifest.entries.brain !== 'string' ||
    !manifest.entries.brain.trim() ||
    typeof manifest.entries.ui !== 'string' ||
    !manifest.entries.ui.trim()
  ) {
    return { ok: false, reason: 'manifest 缺少必要入口声明（brain / ui）' };
  }
  return { ok: true, runtimeVersion: String(manifest.runtimeVersion || '0.0.0') };
}

function createSnapshot({
  sessionId,
  stateVersion,
  game = 'Unknown Game',
  gameId = '',
  context = [],
  actions = [],
  force = null,
  timestamp = Date.now(),
}) {
  return {
    sessionId: String(sessionId || randomUUID()),
    stateVersion: Number(stateVersion) || 0,
    game: String(game),
    gameId: String(gameId || ''),
    context: Array.isArray(context) ? context.slice() : [],
    actions: Array.isArray(actions) ? actions.slice() : [],
    force: force || null,
    timestamp,
  };
}

function createProposal({
  sessionId,
  stateVersion,
  actionName,
  displayName = '',
  data = undefined,
  reasoning = '',
  mode = MODES.ADVISOR,
  provider = 'fixed-rule',
  attempts = 1,
  tokenUsage = null,
  steps = null,
  expectedCardId = undefined,
  expectedCardName = undefined,
  expectedSlotIndex = undefined,
}) {
  const proposalId = randomUUID();
  const normalizedSteps =
    Array.isArray(steps) && steps.length > 0
      ? steps.slice(0, 6).map((s, idx) => ({
          stepIndex: idx,
          actionName: String(s.actionName || s.action || actionName),
          displayName: String(s.displayName || s.actionName || s.action || displayName || actionName),
          data: s.data,
          reasoning: String(s.reasoning || ''),
          expectedCardId: s.expectedCardId,
          expectedCardName: s.expectedCardName,
          ...(typeof s.expectedSlotIndex === 'number' ? { expectedSlotIndex: s.expectedSlotIndex } : {}),
        }))
      : [
          {
            stepIndex: 0,
            actionName: String(actionName),
            displayName: String(displayName || actionName),
            data,
            reasoning: String(reasoning || ''),
            ...(expectedCardId !== undefined ? { expectedCardId } : {}),
            ...(expectedCardName !== undefined ? { expectedCardName } : {}),
            ...(typeof expectedSlotIndex === 'number' ? { expectedSlotIndex } : {}),
          },
        ];

  return {
    proposalId,
    planId: proposalId,
    sessionId: String(sessionId),
    stateVersion: Number(stateVersion),
    actionName: normalizedSteps[0].actionName,
    displayName: String(displayName || normalizedSteps[0].displayName || actionName),
    data: normalizedSteps[0].data,
    reasoning: String(reasoning || normalizedSteps[0].reasoning || ''),
    mode: ALLOWED_MODES.has(mode) ? mode : MODES.ADVISOR,
    provider,
    attempts,
    tokenUsage,
    steps: normalizedSteps,
    createdAt: Date.now(),
  };
}

function canDispatchProposal({ proposal, currentSnapshot, currentMode, paused, confirmedProposalId = null }) {
  if (paused) return { allow: false, reason: '控制端已暂停，禁止发送动作' };
  if (!proposal || !currentSnapshot) return { allow: false, reason: '缺少提案或当前局面快照' };
  if (!ALLOWED_MODES.has(currentMode)) {
    return { allow: false, reason: `未知控制模式 "${String(currentMode)}"，已拒绝派发` };
  }
  if (!ALLOWED_MODES.has(proposal.mode)) {
    return { allow: false, reason: `提案包含非法模式 "${String(proposal.mode)}"，已拒绝派发` };
  }
  if (proposal.mode !== currentMode) {
    return {
      allow: false,
      reason: `提案生成模式 (${proposal.mode}) 与当前控制模式 (${currentMode}) 不一致，旧提案已作废`,
    };
  }
  if (proposal.sessionId !== currentSnapshot.sessionId) {
    return { allow: false, reason: '会话已切换或重连，旧提案已失效' };
  }
  if (proposal.stateVersion !== currentSnapshot.stateVersion) {
    return {
      allow: false,
      reason: `局面版本已变更（提案 v${proposal.stateVersion} != 当前 v${currentSnapshot.stateVersion}），旧提案已作废`,
    };
  }
  if (currentMode === MODES.ADVISOR) {
    return { allow: false, reason: '当前为军师模式，只提供建议不发送动作' };
  }
  if (currentMode === MODES.SEMI && confirmedProposalId !== proposal.proposalId) {
    return { allow: false, reason: '半自动模式等待玩家明确确认当前提案' };
  }
  const legalNames = new Set(
    (currentSnapshot.force?.action_names && currentSnapshot.force.action_names.length
      ? currentSnapshot.force.action_names
      : currentSnapshot.actions.map((a) => a.name)
    ).filter((name) => currentSnapshot.actions.some((a) => a.name === name))
  );
  if (!legalNames.has(proposal.actionName)) {
    return { allow: false, reason: `动作 "${proposal.actionName}" 已注销或不在当前允许集合中` };
  }
  return { allow: true };
}

module.exports = {
  SHELL_API_VERSION,
  MODES,
  ALLOWED_MODES,
  checkHotUpdateCompatibility,
  createSnapshot,
  createProposal,
  canDispatchProposal,
};
