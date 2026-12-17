# AIplay

> **v1.0.0** · 面向单机独立游戏的本地 AI 桌面工作台与「午后三点的插卡机」
>
> **项目渊源**：本项目是从开源项目 **[`VedalAI/neuro-sdk`](https://github.com/VedalAI/neuro-sdk)**（MIT 许可证）的本地 WebSocket 协议规范演变而来的独立软件实现，并在此基础上发展为集成了实体插卡桌面交互、在线/离线 AI 工作台、本地创意工坊、分场景权重与反思攻略本、整回合连招刹车及本机鉴权 MCP 服务的完整独立游戏 AI 中枢。

---

## 项目起源与合规说明

`AIplay` 最初以兼容 `VedalAI/neuro-sdk`（MIT）通信协议的本地中枢为起点，随后围绕「让玩家安全、可控、顺手地和 AI 一起玩单机独立游戏」持续演化，形成了独立的桌面壳层与可热更新业务运行时：

- **协议演进**：完整兼容 `VedalAI/neuro-sdk` 核心消息流（`startup` / `context` / `actions/register` / `actions/unregister` / `actions/force` / `action` / `action/result`），并扩展了只读演练标记（`rehearsal: true`）、整回合确定性连招与抽牌突变刹车、单局状态机以及本机鉴权 MCP Server。
- **开源致谢**：完整保留上游 `VedalAI/neuro-sdk` 的 MIT 版权声明，详见 [`notices/neuro-sdk-MIT.txt`](./notices/neuro-sdk-MIT.txt) 与 [`runtime/LICENSE-THIRD-PARTY.md`](./runtime/LICENSE-THIRD-PARTY.md)。
- **商标与内容边界**：本项目为独立开源软件，**不使用** Neuro-sama 或 Vedal 相关的商标、品牌、角色美术或语音素材；仓库源码与发行包**绝不夹带分发**第三方游戏 Mod 源码/二进制、受版权保护的游戏图片或外部音效。
- **适用范围**：仅面向单机或官方允许 Mod 的独立游戏，不触碰任何联机反作弊系统。

---

## 总体架构

```mermaid
flowchart LR
  subgraph Games["游戏端（用户自备游戏与外部插件）"]
    G1["WebSocket 游戏端\n(如 STS2 / Inscryption 插件)"]
    G2["HTTP / JSON-RPC 游戏端\n(如 Balatro / Stardew 桥)"]
  end

  subgraph Adapters["统一 TypeScript 适配层（独立仓库）"]
    A1["aiplay-adapter-*\n(Node.js 24.12+ · 单在途 / 校验 / 只读默认)"]
  end

  subgraph Hub["AIplay 桌面中枢 (127.0.0.1:8000)"]
    S["shell/ 原生壳层\n插卡嵌框 · 唯一发送口 · 体检 · 工坊 · 热更验签"]
    R["runtime/ 业务运行时\n决策大脑 · 场景权重 · 语义转译 · 桌面 UI"]
    M["本机 MCP Server\n(默认关闭 · Bearer 鉴权)"]
  end

  G1 <-->|"ws://127.0.0.1:1810x"| A1
  G2 <-->|"http://127.0.0.1:<port>"| A1
  A1 <-->|"aiplay-neuro-v1\nws://127.0.0.1:8000"| S
  S <--> R
  M <--> S
```

---

## 核心特性

### 1. 「午后三点的插卡机」实体桌游桌面
- **实体卡带与物理交互**：左侧暖纸桌面陈列复古顶插 ROM 卡带；右侧实体插卡机支持拖拽插卡入槽、双击/回车开机与 **「⏏ 退带」** 安全归还独立游戏窗口（不关闭游戏进程）。
- **本机真实图标与封面直出**：`shell/game-art.ts` 在本地只读读取已安装 Steam 游戏的合法缓存或提取本机 `.exe` 图标，渲染卡带贴纸与槽口露签；安装包本身不打包任何游戏版权图片。
- **一体化原位游戏画框**：支持将游戏窗口原位嵌入左侧画框，切页、打开弹窗或菜单时自动退让避让，退出或退带时按原样还原窗口位置与样式。
- **一整张语义墨水屏**：集中呈现连接状态、游戏护档提示（例如星露谷主菜单自动暂停）、中文连招打孔纸带与抽牌急停截断提示。

### 2. 三档控制、整回合连招与安全护栏
- **三档机械拨杆**：随时切换 **军师（只出建议） / 半自动（确认后执行） / 托管** 三种协作模式。
- **整回合连招与抽牌刹车**：在回合制卡牌对局中，连招每一步都会重新核验回执、有效新局面与真实手牌槽位；若触发意外抽牌或局面突变，立即截断并暂停，交回玩家。
- **唯一动作发送口与单向急停**：发送失败、超时或结果未明时立即暂停并清队列，绝不自动重试；界面提供朱砂红 **「紧急暂停」** 按钮（非输入焦点下支持 `Space` 单向急停）。
- **确认语义防欺骗**：前端展示的所有提案标题与步骤文案均由 `runtime/brain/translator.js` 根据已校验动作与参数确定性生成，不盲信外部模型自由文本。

### 3. AI 工作台与模型发现（在线 / 离线双模）
- **模型接入与发现**：在 **更多 → 大脑与 MCP** 中支持 OpenAI 兼容接口（拉取 `/models`）与本机 Ollama（拉取 `/api/tags`），支持搜索筛选或手动输入模型名（只拉取名称，不下载模型文件）。
- **四种创作模式**：支持 **闲聊 / 写攻略 / 配权重 / 设接口**，对话按游戏、模式与在线/离线状态隔离，切换服务不会串上下文。
- **零门槛离线整理**：未配置任何大模型时，勾选「离线整理」即可按本地规则生成攻略、评分表或接口演练草稿并直接试用。

### 4. 本地创意工坊与只读接口演练
- **9 份内置原创作品**：随程序附带攻略、权重与接口样例，支持 **「拿来改写」** 副本编辑与 **「试一手」** 沙箱预览，不会直接改动真实游戏数据。
- **本地 JSON 投稿包互传**：支持导入/导出 `aiplay-workshop-v1` 格式 JSON（128 KiB 上限，自动拦截常见密钥与本机路径样式）；当前为纯本地作品库，不向任何公网服务器自动上传。
- **单文件演练桥导出**：可把接口作品导出为 `.cjs` 只读演练脚本，手动以 Node.js 24 运行（仅连本机端口、8 秒后自动撤销动作、拒绝执行真实操作），方便开发者先跑通协议闭环。

### 5. 场景隔离权重库与单局反思攻略本
- **分场景权重隔离**：评分表区分 `reward`（选牌）/ `combat`（战斗）/ `shop`（商店）/ `all`（通用）。选牌阶段给某张牌打低分（不想再拿），不会阻止战斗阶段用手里已有卡牌打出斩杀。
- **开源权重兼容**：分游戏存放在 `%APPDATA%\IndieAIHub\games\<gameId>\weights\`，支持应用内编辑导出，并兼容社区常见评分 JSON/CSV 与神经网权重建档。
- **单局反思攻略本**：自动跟踪单局状态机，区分通关（`win` ×1.0）、战败（`loss` ×2.0）、中途放弃（`abandoned` ×1.8）与局中手记（`manual` ×1.5），在下一局按字数预算优先注入关键避坑经验。

### 6. 本机鉴权 MCP Server 与只读体检
- **本机 MCP Server**：默认关闭，仅监听 `127.0.0.1`，强制校验 Bearer Token 与 `Host`/`Origin`，不暴露模型密钥，也不能越权修改模式或解除暂停。同时提供 [`tools/mcp-stdio-bridge.cjs`](./tools/mcp-stdio-bridge.cjs) 供 stdio MCP 客户端桥接。
- **一键只读系统体检**：6 张卡片核查游戏库/模组、Steam、WebSocket 端口、MCP、Windows DPAPI 加密状态、攻略/权重健康度与热更版本，全程不读取也不显示密钥明文。

---

## 快速上手（Windows x64 便携版）

### 下载与启动
1. 前往 **[v1.0.0 Release 页面](https://github.com/XGCC666/AIplay/releases/tag/v1.0.0)**，直接下载 **[`AIplay-1.0.0-windows-x64.zip`](https://github.com/XGCC666/AIplay/releases/download/v1.0.0/AIplay-1.0.0-windows-x64.zip)**。
2. （推荐）下载同版本的 `SHA256SUMS.txt` 校验文件完整性（覆盖 Windows 便携包、工坊示例包 `AIplay-1.0.0-workshop.zip` 与签名业务包 `runtime-v1.0.0.hub`）。
3. 解压到任意目录，双击运行 `AIplay.exe`。

> **说明**：
> - 便携版 `AIplay.exe` 目前**未做 Windows 代码签名**（Windows SmartScreen 首次运行可能会弹出提示，请以本仓库 Releases 及 `SHA256SUMS.txt` 为准）；业务热更新包 `.hub` 使用内置 Ed25519 公钥验签（v1.0.0 发行序号为 `41`）。
> - 老用户升级请直接替换新版 `AIplay.exe`，原有模型配置、攻略本与权重库仍从 `%APPDATA%\IndieAIHub` 自动加载，无需重复导入同版 `.hub`。

### 3 分钟「先试这一手」
1. **离线试权重隔离**：打开 **AI 工作台 → 配权重**，勾选「离线整理」，输入 `选牌：耸肩无视 82，防御 45，打击 30`。在试用框先后输入 `选牌 防御 打击` 与 `战斗 打击能斩杀` 点「试一手」，体验「不想再拿的牌，在战斗里照样能打」。
2. **逛创意工坊**：切到 **创意工坊**，打开内置的「纸上花园 · 我的第一个接口」，点「试一手」验证观测、注册与安全撤销；开发者也可以点导出 `.cjs` 演练桥并在本地用 Node.js 24 运行 `node AIplay-adapter.cjs 8000`（端口以体检页为准）。
3. **接入大模型（可选）**：进入 **更多 → 大脑与 MCP**，选择 OpenAI 兼容服务或本机 Ollama，填写接口地址（及密钥），点「拉取可用模型」筛选保存；回到工作台取消「离线整理」即可在线对话、复盘与生成草稿。
4. **插卡开玩**：回到 **游戏库**，把就绪的游戏卡带拖进右侧铝槽（或双击/回车）即可启动并嵌框；游玩过程中随时可按右侧拨杆切换模式、点朱砂红键急停，或按 **「⏏ 退带」** 归还独立游戏窗口。

---

## 游戏接入现状与统一适配生态

### 主程序内置游戏库与伴侣模式

AIplay 主程序自带 Steam 游戏库扫描，目前已支持以下游戏的接入、社区安装指引或专属画框伴侣模式：

| 游戏 | 接入方式 / 协议 | 能力说明与安全边界 |
| --- | --- | --- |
| **《杀戮尖塔 2》** *(Slay the Spire 2)* | `neuro-sdk` (WebSocket) | 完整局面观测、选牌/战斗分场景权重、整回合连招与抽牌刹车 |
| **《小丑牌》** *(Balatro)* | `balatro-rpc` / 内置桥接 | 支持盲注/出牌/弃牌/商店等全流程桥接、单在途轮询与断连保护 |
| **《邪恶冥刻》** *(Inscryption)* | `neuro-sdk` (WebSocket) | 支持独立分档启动；正式 Steam 进程的协议握手尚未验证，嵌框不代表可控制游戏 |
| **《星露谷物语》** *(Stardew Valley)* | `stardew-http` / 桥接 | 具备主菜单护档保护（回主菜单自动暂停），仅放行受控合法动作 |
| **《喂龙高手》** *(Feed the Scorchpot)* | `window`（专属画框伴侣） | 仅启动与原位嵌框伴侣，不修改游戏文件、不读取局面也不发送动作 |
| **社区收录游戏** *(如《泰拉瑞亚》《杀戮尖塔》初代等)* | 牛皮纸套「社区 · 待装」 | 展示上游开源仓库、透明安装预览与还原入口，不自动执行未核验脚本 |

### 统一语言游戏适配生态（TypeScript / Node.js 24.12+ · `v0.1.0`）

为了让后续接入任何新游戏都拥有统一的协议层、安全边界与测试规范，我们从主程序中抽离出一套**原创、零外部 Mod 夹带、统一 TypeScript 实现**的适配器模板与四个独立游戏适配项目（MIT 开源）：

| 仓库 | 传输协议 | 默认游戏端口 | 能力范围与核心约束 | 当前验证状态 |
| --- | --- | --- | --- | --- |
| **[`aiplay-adapter-template`](https://github.com/XGCC666/aiplay-adapter-template)** | WebSocket / HTTP | `18100` | 通用适配模板与脚手架（`npm run new` 一键生成新项目），内置 Signal Garden 示例、只读演练、单在途与回执停机保护 | 10/10 单元 + AIplay 中枢联调通过 |
| **[`aiplay-adapter-sts2`](https://github.com/XGCC666/aiplay-adapter-sts2)** | WebSocket | `18101` | 杀戮尖塔 2：对接外部 `.NET 9 / neuro-sts2`；开放 18 项战斗/选牌/地图/奖励/商店/事件白名单动作，拒联机与开档 | 10/10 单元 + 中枢联调（待真实游戏实机验收） |
| **[`aiplay-adapter-balatro`](https://github.com/XGCC666/aiplay-adapter-balatro)** | HTTP (JSON-RPC) | `12346` | 小丑牌：对接外部 `BalatroBot`；按阶段开放 14 项盲注/出弃牌/结算/商店/补充包动作，隐藏暗牌，不自动开局 | 11/11 单元 + 中枢联调（待真实游戏实机验收） |
| **[`aiplay-adapter-inscryption`](https://github.com/XGCC666/aiplay-adapter-inscryption)** | WebSocket | `18102` | 邪恶冥刻：按 `NeuroInscryption 1.2.0` 枚举约束 10 项动作，拒投降；中枢暂停仅约束此通道 | 10/10 单元 + 中枢联调（正式 Steam 握手尚未证实） |
| **[`aiplay-adapter-stardew`](https://github.com/XGCC666/aiplay-adapter-stardew)** | HTTP | `7850` | 星露谷物语：对接 `SMAPI + JunimoBridge 0.4.0`；仅状态摘要与 `face` 原地转向，主菜单自动撤动作并暂停 | 11/11 单元 + 中枢联调（待真实游戏实机验收） |

> **使用提示**：这四个独立适配器均为**外置进程**，尚未替换已发布的 `AIplay v1.0.0` 内置桥。使用时请确保**同一牌桌不要同时启用内置桥和独立适配器**。所有仓库仅包含适配器源码与测试夹具，不含任何游戏本体、加载器或第三方 Mod。

---

## 开发者指南（源码构建与测试）

### 环境要求
- 操作系统：Windows 10 / 11 (x64)
- 运行时：**Node.js 24**（内置 `node:test` 与全局 `WebSocket`）

### 常用命令
```powershell
# 安装依赖
npm ci

# 编译壳层并运行全量自动化测试（壳层 + 业务层，自动隔离临时目录）
npm test

# 开发模式编译并在隔离数据目录启动（不触碰正式 %APPDATA%\IndieAIHub）
npm run compile
.\node_modules\electron\dist\electron.exe . --data-dir=.tmp\dev --ws-port=0

# 打包 Windows x64 便携版（产出 dist/AIplay.exe）
npm run dist
```

### 成品自检与跨版本升级验证
```powershell
# 单包隔离自检（核验界面、模拟牌桌、MCP 与热更激活/回滚）
.\dist\AIplay.exe --self-check --data-dir=.tmp\self-check --ws-port=0 --self-check-hub=.\dist\runtime-v1.0.0.hub
```

### 目录结构
```text
.
├── shell/               # Electron 主进程壳层（TypeScript）：窗口嵌框、游戏库、WS 中枢、MCP、工坊、热更验签
├── runtime/             # 可热更新业务层（JavaScript）：决策大脑、语义转译、参数校验、模拟牌桌与桌面 UI
├── tests/               # 壳层与端到端自动化测试套件
├── tools/               # MCP stdio 桥接脚本与签名发行打包工具
├── notices/             # 上游开源协议声明（含 neuro-sdk MIT 声明）
├── SHELL-CONTRACT.md    # Shell API v2 与 IPC 契约文档
├── CONTRIBUTING.md      # 投稿与代码贡献指南
└── SECURITY.md          # 安全与隐私边界说明
```

---

## 安全、隐私与模组撤回

- **凭据隔离**：模型 API Key 经 Windows DPAPI 加密存储在用户本机目录，且与接口地址绑定；切换接口地址时自动清理旧绑定密钥，绝不写入仓库或发送给其他服务。
- **脱敏保护**：分享工坊投稿前请复核自由文本；程序会拦截常见密钥与本机路径格式。详细边界见 [`SECURITY.md`](./SECURITY.md)。
- **安全撤回模组**：如需移除经 AIplay 安装的游戏附属组件，请先退出游戏，单击对应游戏卡带，在右侧墨水屏点 **「卸载 / 还原」** 按安装记录安全还原（勿粗暴删除共享加载器目录）。

---

## 许可证与致谢

- 本项目代码采用 **[MIT License](./LICENSE)** 开源。
- 衷心感谢 **[`VedalAI/neuro-sdk`](https://github.com/VedalAI/neuro-sdk)** 提供的开源协议灵感与规范基石，以及广大独立游戏 Mod 社区的开放生态。
