# AIplay · Shell API v2（v1.0.0）

原生壳层 `shell/` → `AIplay.exe`，业务层 `runtime/` → Ed25519 签名 `.hub`。保留内部产品名 `IndieAIHub`、旧数据目录、协议、公钥和 Shell API 2。1.0.0 的业务发行序号为 **41**。只升级 HUB 时，旧壳缺少的工作台和工坊能力提示升级主程序。

## v1.0.0 · 可选扩展

`window.hubApi` 新方法返回 Promise，成功 `{ok:true,...}`，失败 `{ok:false,error}`，取消 `{ok:false,canceled:true}`。

- `listModels({provider,baseUrl,apiKey?,clearKey?}) → models:string[]`。OpenAI 兼容根下 `/models`，Ollama 本机 `/api/tags`。不存临时 Key，不跟随跳转，已保存凭据只用于绑定的原地址。
- `studioChat({mode,gameId,messages,offline?}) → text,offline,draft?`。模式 `chat|guide|weights|adapter`，只接受 user/assistant，最后一条为 user；最近 20 条、每条不超过 16000 字、合计 40000 字。`cancelStudio()` 取消当前对话。列表和聊天响应最多 2 MiB，分别限时 15 秒和 120 秒。
- `listWorkshop() → items`；`saveWorkshop(item) → item`；`removeWorkshop(id)`；`tryWorkshop(item,scene?) → lines`；`applyWorkshop(item) → message`。`workshopProfile(gameId,profileId) → item` 只提取评分投稿字段，最多 100 条。应用才会写入并启用攻略或权重。场景 `reward|combat|shop|all`；旧权重没有 scope 按通用处理。
- 演练桥启动包带 `rehearsal:true`。新版主程序单独标记演练会话，只收观测、注册和撤销，不唤起决策、复盘或真实游戏就绪事件，恢复按钮仍保持暂停。
- `importWorkshop() → item` 仅预览；`exportWorkshop(item)` 输出 UTF-8 `{schema:"aiplay-workshop-v1",item}`，上限 128 KiB。`item` 仅含 `kind,gameId,title,author,description,body`，允许的具体字段和上限以 `shell/workshop.ts` 的 `checkItem` 为准。个人作品上限 256 份、8 MiB。`exportAdapter(item)` 仅写出固定模板，动作不执行。

## v0.9.0 午后三点的插卡机 · 序号 12

- 星露谷在未收到 `face` 注册时拒绝恢复，收到 Junimo 主菜单观测后再次暂停、清理旧提案。正常农场内相邻观测会短暂撤销和重注册 `face`，该间隙本身不代表回到菜单。社区纸套即使绑定了主程序，壳层也拒绝直接启动。
- `await window.hubApi.getGameArt(gameId)` → `{icon:string, cover:string}`。仅接收游戏库中的已检测 ID；参数无效、缺图或解码失败时，相应字段为 `''`。图标是 PNG、封面是 JPEG 的 `data:` URL，不向页面返回缓存文件路径。沿用 `img-src 'self' data:`。旧壳载入新版业务包时如无此方法，页面使用本地版画；获取实际游戏图标必须换用新版 EXE。模拟桌不借用真实游戏身份。
- `shell/game-art.ts` 复用扫描得到的本机 Steam 库根，读取 `appcache/librarycache/<AppID>/`、该目录下一层 40 位哈希目录以及旧式 `<AppID>_` 文件。优先中文横幅，再按通用横幅、竖封顺序查找。哈希图标缺失或自定义绑定时仅提取库中已绑定的本地 EXE 图标。拒绝 UNC、目录跳转、符号链接及多硬链接文件。图标输入上限 512 KiB，封面 4 MiB，解码前限制单边 4096、总计 600 万像素；等比缩至最长边 64 / 384，输出最多 32 / 128 KiB。只在内存中缓存 96 组结果，同一请求合并，最多三路并行，手动扫描、重绑和移除时清缓存。图片不进入 `desk-state`、MCP、模型请求或发布包。
- 真实卡带、槽口露签与墨水屏按游戏 ID 共用图标；社区纸套仅打开安装预览。单击选中不启动，退带等待 `disconnect()` 完成后归还卡带；壳层取消等待、停止桥接、断开控制并 `await dock.undockToHub()`，不终止游戏。`#stage-viewport` 与桌面同格，祖先不得缩放；弹窗、抽屉、遮罩及离开舞台时需传 `visible:false`，继续保留最后有效位置。减少动态效果时依然允许取消启动。
- 新版自检使用 `#deck-machine`、`#slot-target`、`#eink-window`、`#btn-pause`、`.rom-cart[data-game-id]`、`.kraft-sleeve[data-game-id]`；检查页面已解码的图片与当前 IPC 返回一致，自检报告仅记录 ID 和像素尺寸。`--require-local-art` 是本机验收开关，要求六组真实图标和封面。喂龙高手已卸载时，只在自检进程直接核对剩余 Steam 缓存（`cacheOnly`），并验证页面按该 ID 请求必定返回空值；不向游戏库添加条目。通用自检允许缓存缺失。
- `--self-check --self-check-hub=<绝对路径 v0.8.0 包> --self-check-next=<绝对路径 v0.9.0 包>` 在同一隔离实例依次激活 11、12，回滚至 11，拒绝重放，再回内置；历史最高序号保留 12。单包自检仍独立核对同版/跨版实际激活路径、诊断与回滚。此开关不用于正式数据目录。

## v0.8.0 增量接口与能力边界

- 发行序号从 10 递增至 11。旧壳不能通过热更获得新原生能力。前端在调用新方法前检查方法存在；新壳可以加载已签名的旧业务层，旧界面不会出现安装入口。
- `games[]` 新增 `tier: adapted | community | other`、`community?: {name,url}`、`canInstall`、`canRestore`、`installDir`、`windowOnly`。读取注册表和常见库根下的 libraryfolders.vdf，再按 AppID 遍历有效已安装清单、去重、跳过公共运行库和工具。扩展条目使用 `steam-<AppID>`。未适配项手动绑定主程序后才可启动。社区徽章只证明已收录项目，连接仍要实际握手。
- `hubApi.openModSource(gameId)` 只接受已有游戏记录，URL 从 shell/steam.ts 取。调用 `planInstall(gameId, ai=false, restore=false)` 返回 `{ok,plan?:{id,title,sources,steps,notes,executable},error?}`。sources、steps、notes 均为文本数组。界面必须按纯文本展示，明确确认后调用 `executeInstall(planId)`。只允许最近一次计划，5 分钟有效，消费后重试应重新预览。进度通过 `desk.installProgress = {gameId,percent,message,busy}` 推送。回执取 `{ok,error?}`，IPC 拒绝也须提示。自检禁止写游戏目录。
- 选择 AI 时仅把仓库名、内置上游说明摘要、运行与组件命中状态、同一游戏上次失败的固定步骤名交给已配置提供方。不上传本机路径、存档、原始报错、日志、攻略或凭据。仅接受 JSON 中的 `steps` 文本，最多 6 条，每条 200 字，失败回到固定说明。模型无权增加执行动作、命令、下载源或目标路径。
- 配方由 shell/recipes.ts 固定版本和 SHA-256。GitHub HTTPS 白名单逐跳检查，禁凭据，单个响应最多 48 MiB，最多 5 次请求。仅解包固定资产，路径与目标分别复核，拒绝链接和覆盖变动文件。准备区、原件和存档备份位于当前数据目录的 `installations/<UUID>/`。游戏需关闭，部署前再次检查进程。逐文件写入并回读验证，异常尝试按记录回滚。还原只处理本次部署的文件，拒绝覆盖后续变更；存档及第三方运行时生成的日志、空目录和配置保留。还原入口只在原数据目录有效。
- 《杀戮尖塔 2》只编译固定源码中的 C# 文件，使用中枢提供的项目模板，需本机 .NET 9 SDK 和游戏程序集。《小丑牌》使用 Lovely、Steamodded 与 BalatroBot。《邪恶冥刻》采用 v1.2.0 发行包自带的 x86 BepInEx 6，不额外叠装其他加载器。该插件在 Steam 启动时同样加载，会自动点击菜单、进入挑战并写入 .neuro 分档。中枢暂停只阻止中枢下发动作，不能暂停插件内部流程。Steam 冷启《邪恶冥刻》和《喂龙高手》最多等待 240 秒，取消监控不会终止 Steam 已排队的请求。
- 《星露谷》用 SMAPI 4.5.2 启动，需保留控制台。JunimoBridge 0.4.0 的本机 HTTP 7850 无认证，启用后其他本机进程也可调用。壳层只查 /status 和 /state，主菜单不注册动作。入场后仅允许经既有发送口验证的 face 转向，失败或结果未明不自动重试。不启用额外 MCP 进程。《喂龙高手》只有窗口，窗口就绪不等于协议连接。YYToolkit 等框架本身不提供此游戏的状态或动作语义；不改 data.win，不注入。未来可考虑仅在用户触发时分析画框截图。
- 《泰拉瑞亚》只向已存在的用户 tModLoader/ModSources 目录部署 NeuroCompanion 源码和资源，需手动构建、启用和连接。《杀戮尖塔》初代只部署 CommunicationMod.jar，另需 ModTheSpire、BaseMod 和外部控制程序。其余列出的社区项目仅提供仓库和安装指导，不执行未核验脚本。
- Win32 跟随时已相邻的游戏窗口保持原有层级，仅移动和调整尺寸。首次嵌入、浮层遮罩、弹出和退出仍使用原有身份检查和还窗逻辑。

## 1. 壳层（`shell/`）核心职责与安全不变量
- **隔离验收参数与桌面生命周期（`shell/main.ts`、`shell/desktop.ts`）**：
  - 支持 `--data-dir=<path>` 与 `--ws-port=<0..65535>` 启动参数用于隔离验收：拒绝正式 `%APPDATA%\IndieAIHub` 目录、重叠路径、目录符号链接与非法参数；隔离模式下独立存放 `userData/sessionData`、不写用户级 Steam 环境变量、不自动拉起 MCP、不部署模型。
  - 主窗采用 `ready-to-show` 展窗防白闪；正常窗口位置独立保存在 `desktop.json`（侧栏贴合不覆盖主窗尺寸，启动时校验所在显示器工作区交集并校正负坐标/断屏）；托盘动态显示版本、支持最小化恢复与聚焦、退出显式销毁托盘并设 6.5 秒总退出兜底；二次启动仅在最小化时还原并保留最大化状态。
  - UI 体验开关独立存储，与模型配置/加密密钥文件完全隔离；OpenAI 密钥按原接口地址绑定，切换地址清旧钥时返回 `{ ok, keyCleared, message }` 明确告知前端。
- **游戏连接与单局生命周期（`shell/game.ts`、`shell/balatro-bridge.ts`）**：
  - 本机 WebSocket 服务兼容 `VedalAI/neuro-sdk` 协议，单局状态机跟踪 `runId`、`runIndex`、`status`（`idle | lobby | active | ended`）、`outcome`（`win | loss | abandoned | null`）与进度标签；15 秒无有效 `startup` 释放占位，等待队列限额防堆积。
  - **单局结算规则**：明确战败记 `loss`，明确退出/主动重开记 `abandoned`，结局未明先暂停等待确认（返回主菜单不误判放弃），重复终局信号仅结算一次；《小丑牌》通关后无尽商店保持同一已结算牌局；同连接新局清空旧待回执、计时器与提案。
  - **唯一动作发送口与连招守卫**：连招推进同时核验成功回执与有效新局面，重核真实手牌槽号与原始牌名；发送失败或超时/结果未明（`uncertain: true`）立即暂停并清队列、绝不自动重发；《小丑牌》超时后收到有效同局面补查允许解除等待但仍保持暂停，必须等玩家手动恢复。
  - **桥接与断连保护**：《小丑牌》内置桥接采用串行单在途轮询，断开取消旧请求，意外掉线最多重连 3 次（恢复先暂停），手动断开不重连；局面签名覆盖优惠券与消耗品，购买仅提供可负担槽位。
- **游戏库、可取消启动进度与原位嵌框（`shell/games.ts`、`shell/launch.ts`、`shell/dock.ts`）**：
  - `LaunchMonitor` 按代次管理单次启动（默认 60 秒，上述两个 Steam 冷启动场景为 240 秒），实时广播 `launchProgress`（`idle/preparing(0) → spawning(1) → waiting_window(2) → embedding/connecting(3) → ready(4)`，失败保留实际步骤），支持 `cancel-launch` 取消等待并撤回本轮自动嵌框（不杀游戏进程）；启动中断连不弹画框，普通断连设 1.8 秒（活跃小丑牌桥接 4 秒）宽限。
  - 选窗以进程名、PID 与窗口句柄复核为主，支持中文/空格路径与控制字符安全处理；嵌入前保存原始样式、扩展样式、属主、窗位与显示状态，断连/退出共享等待还原回执，管道异常断开亦自动还原；高 DPI 跨屏裁剪重算可用宽高，同步期不丢隐藏请求，支持遮罩期上报 `{ x, y, width, height, visible: false }` 保留矩形同时让出前台给网页浮层。
- **本机 MCP Server 与接管收敛（`shell/mcp-server.ts`、`tools/mcp-stdio-bridge.cjs`）**：
  - 默认关闭，仅监听 `127.0.0.1`，严格校验 `Host`、`Origin` 与常量时间 Bearer Token；不暴露模型密钥，不能修改三档模式或解除暂停；支持 UTF-8 跨块与启停防重入。
  - 工具调用必须完成初始化握手，闲置 5 分钟自动过期；动作与复盘写入仅在 `provider === 'mcp'` 下对唯一主控会话开放，并核验当前连接 `sessionId`、`runId`、`stateVersion`；换令牌、停服、切脑、过期或断连立即清队列撤权。
  - `mcp-stdio-bridge.cjs` 仅限本机地址、异常行自恢复、重复初始化释放旧会话、EOF 处理完在途请求后释放会话。
- **分游戏反思攻略本、权重库与只读体检（`shell/playbooks.ts`、`shell/weights.ts`、`shell/updates.ts`、`shell/selfcheck.ts`）**：
  - 攻略阶段手记与局末战果分离，重做保留共享引用、手改与置顶；权重下载逐跳限制官方域名、流式限量、全程超时、保留原名去重、先提交索引后回收旧文件；读写损坏时 fail-closed 停止覆盖并暴露 `readError`；只读体检不创建空游戏库。
  - 仅接受 Ed25519 验签且防重放的 `.hub` 包，同版本自检核验非内置槽位激活、当前序号（`activeSerial`）与回滚恢复；缺包显式阻断自检。

## 2. 主进程与业务层模块契约（`runtime/`）
- **入口清单**：`runtime/runtime-manifest.json`（v0.9.0）声明 `contracts`、`brain`、`compressor`、`validator`、`translator`、`mockGame`、`ui`。
- **契约与校验（`runtime/contracts.js`、`runtime/brain/validator.js`）**：
  - `checkHotUpdateCompatibility` 严格校验 `minShellApiVersion` / `maxShellApiVersion` / `shellApiVersion` 为正整数且上下界合法；`canDispatchProposal` 严格校验控制模式白名单与提案模式一致性。
  - `validateActionData` 拒绝无效正则、执行 `uniqueItems` 去重检查，并对无参数结构的动作（如 `end_turn`）拒绝非空附加参数。
- **决策大脑与中文转译（`runtime/brain/brain.js`、`runtime/brain/translator.js`、`runtime/brain/compressor.js`）**：
  - **确认语义防欺骗**：所有动作的提案标题、整套步骤标题与待回执文案（含壳层 JSON 字符串化的 `pending.data` 安全解码）一律由 `translateAction(actionName, normalizedData, stateText)` 从已校验动作与参数确定性生成，绝不信任模型或外部 MCP 提供的任意 `displayName`；补全出/弃牌具体牌位、补充包 `targets` 手牌目标、买卖槽位、消耗品目标与未知动作原名及参数摘要。
  - **手牌、能量与预算**：`play_card` 核对手牌槽位与原始牌名（冲突拒绝/截断，中文别名归一，抽牌卡后截断）；在固定离线策略（`fixed-rule`）中精确保留 0 分权重，明确 0 能量时优先依据局面显式费用判定（非 0 费标价覆盖默认牌名），仅放行 0 费牌否则结束回合或暂停；`abandoned` 独立标注为「中途结束（×1.8）」；辅助上下文与复盘输入施加严格总字数封顶，绝不裁剪 `latestState`、`query` 与 `legalActions`。
- **渲染层交互与动效（`runtime/ui/`）**：
  - 支持开机开幕动画（`#boot-splash`）、五款游戏专属启动剧场（`#launch-curtain`）与关动画静态进度/取消条（`#stage-launch-bar`）、统一应用内带代次隔离的表单/确认/一键体检弹窗（`#app-modal`，彻底移除 `window.prompt()`）、纯 Web Audio 轻量可选音效与 `reduce-motion` 支持；遮罩或弹窗显示时自动报 `updateStageViewport({ visible: false })` 让原生游戏窗退让，终态收起后不复活；快捷键保留交互控件原生行为、阻断长按连发且全局空格仅暂停不自动恢复。

## 3. 渲染层 IPC 契约（`window.hubApi`）
- **事件订阅**：`onEvent((type, data) => ...)`（`type === 'desk'`），返回解绑函数。
- **状态推送（`desk-state` 字段）**：
  - 核心牌桌：`connected`、`mock`、`externalBrain`、`sessionId`、`runId`、`run`、`stateVersion`、`game`、`gameId`、`gameDisplayName`、`actions`、`context`、`force`、`proposal`、`plan`、`mutationNotice`、`pending`、`lastResult`（含 `uncertain`、`status`）、`stats`、`mode`、`paused`、`notes`、`error`、`weightGuidance`、`update`（含 `runtimeVersion`、`shellApiVersion`、`serial` 历史高水位、`activeSerial` 当前激活序号、`builtin`）。
  - 体验与启动扩展：`isSelfCheck`、`bootMeta`（`{ appVersion, isolatedMode, wsPort }`）、`uiPrefs`（`{ animationsEnabled, soundEnabled, reduceMotion }`）、`launchProgress`（`{ active, gameId, gameName, phase, stepIndex, message, hint?, startedAt, updatedAt, error?, canRetry? }`）。
  - 业务视图：`games`、`launchStatus`、`dock`、`mcp`（含 `activeControllerSessionId`）、`playbookCounts`、`activePlaybook`（含 `readError`）、`livePlaybook`（断连为 `null`）、`weightCounts`、`activeWeights`（含 `profiles[].digestVerified` 与 `readError`）、`toast`。
- **控制指令（白名单 IPC）**：
  - 核心与体验：`setMode`、`setPaused`、`confirmProposal(id, 'single'|'all')`、`rejectProposal`、`suggest`、`disconnect`、`startMock`、`requestState`、`runDiagnostics`、`saveUiPrefs`、`cancelLaunch`。
  - 游戏库与画框：`scanGames`、`getGameArt`、`bindGamePath`、`pickGameExe`、`addCustomGame`、`removeCustomGame`、`launchGame`、`planInstall`、`executeInstall`、`openModSource`、`embedGameInStage`、`updateStageViewport`、`detachGameStage`、`dockToGame`、`enablePreview`、`returnToHub`、`setAlwaysOnTop`、`focusGameWindow`。
  - 权重/MCP/攻略/更新：`listWeights`、`importWeightFile`、`importWeightUrl`、`createCustomWeight`、`updateWeightProfile`、`deleteWeightProfile`、`exportWeightProfile`、`deployWeightToSpireAdvisor`、`toggleMcp`、`rotateMcpToken`、`copyMcpSnippet`、`getPlaybook`、`addPlaybookEntry`、`updatePlaybookEntry`、`deletePlaybookEntry`、`reflectNow`、`saveModelConfig`（返回 `{ ok, keyCleared, message }`）、`hotUpdate`。
- **页面自检锚点**：保留 `window.hubReady = true`、`#btn-confirm`（含 `dataset.id`）、`#btn-confirm-all`、`#btn-pause`、`#rail-drawer`、`#companion-rail`；当 `isSelfCheck === true` 时自动跳过开机动画。
