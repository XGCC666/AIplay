const { contextBridge, ipcRenderer } = require('electron')
const call = (type, arg) => ipcRenderer.invoke('control', type, arg)

contextBridge.exposeInMainWorld('hubApi', {
  // Core control (v1 + v2)
  setMode: m => call('mode', m),
  setPaused: b => call('paused', b),
  confirmProposal: (id, scope = 'single') => call('confirm', { id, scope }),
  rejectProposal: id => call('reject', id),
  saveModelConfig: p => call('config', p),
  listModels: form => call('studio-models',form),
  studioChat: input => call('studio-chat',input),
  cancelStudio: () => call('studio-stop'),
  listWorkshop: () => call('workshop-list'),
  workshopProfile: (gameId,profileId) => call('workshop-profile',{gameId,profileId}),
  importWorkshop: () => call('workshop-import'),
  exportWorkshop: item => call('workshop-export',item),
  exportAdapter: item => call('workshop-bridge',item),
  saveWorkshop: item => call('workshop-save',item),
  removeWorkshop: id => call('workshop-remove',id),
  applyWorkshop: item => call('workshop-apply',item),
  tryWorkshop: (item,scene='') => call('workshop-try',{item,scene}),
  hotUpdate: (action, source) => call('update', { action, source }),
  startMock: opts => call('mock', opts || {}),
  disconnect: () => call('disconnect'),
  suggest: () => call('suggest'),
  requestState: () => call('state'),
  runDiagnostics: () => call('system-diagnostics'),
  saveUiPrefs: prefs => call('save-ui-prefs', prefs),
  cancelLaunch: () => call('cancel-launch'),

  // Game library & one-click launch (v2)
  planInstall: (gameId, ai=false, restore=false) => call('mod-plan',{gameId,ai,restore}),
  executeInstall: planId => call('mod-exec',planId),
  openModSource: gameId => call('mod-source',gameId),
  scanGames: () => call('games-scan'),
  getGameArt: gameId => call('game-art', gameId),
  bindGamePath: (gameId, exePath) => call('games-bind', { gameId, exePath }),
  pickGameExe: () => call('games-pick-exe'),
  addCustomGame: payload => call('games-add', payload),
  removeCustomGame: gameId => call('games-remove', gameId),
  launchGame: gameId => call('games-launch', gameId),

  // Unified workbench stage embedding, dock & read-only preview (v2+)
  embedGameInStage: () => call('stage-embed'),
  updateStageViewport: rect => call('stage-viewport', rect),
  detachGameStage: () => call('stage-detach'),
  dockToGame: (arrange = false) => call('dock-attach', { arrange }),
  enablePreview: () => call('dock-preview'),
  returnToHub: () => call('dock-hub'),
  setAlwaysOnTop: on => call('dock-top', on),
  focusGameWindow: () => call('dock-focus-game'),

  // Per-game weight files & GitHub open-source STS2 weight compatibility (v2+)
  listWeights: gameId => call('weights-list', gameId),
  importWeightFile: (gameId, filePath = '') => call('weights-import-file', { gameId, filePath }),
  importWeightUrl: (gameId, url) => call('weights-import-url', { gameId, url }),
  createCustomWeight: payload => call('weights-create', payload),
  updateWeightProfile: payload => call('weights-update', payload),
  deleteWeightProfile: (gameId, profileId) => call('weights-delete', { gameId, profileId }),
  exportWeightProfile: (gameId, profileId) => call('weights-export', { gameId, profileId }),
  deployWeightToSpireAdvisor: (gameId, profileId) => call('weights-deploy-spireadvisor', { gameId, profileId }),

  // Built-in local MCP server (v2)
  toggleMcp: (enabled, port) => call('mcp-toggle', { enabled, port }),
  rotateMcpToken: () => call('mcp-rotate'),
  copyMcpSnippet: target => call('mcp-copy-config', target),

  // Per-game reflection playbooks (v2)
  getPlaybook: gameId => call('playbook-get', gameId),
  addPlaybookEntry: payload => call('playbook-add', payload),
  updatePlaybookEntry: payload => call('playbook-update', payload),
  deletePlaybookEntry: (gameId, entryId) => call('playbook-delete', { gameId, entryId }),
  reflectNow: gameId => call('playbook-reflect', gameId),

  onEvent: fn => {
    const listener = (_, s) => fn('desk', s)
    ipcRenderer.on('desk-state', listener)
    return () => { ipcRenderer.removeListener('desk-state', listener) }
  },
})
