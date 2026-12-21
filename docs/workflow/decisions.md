# 决策记录

> 用途：记录**不可逆决策**、**流程/方案的关键取舍**、**偏离规程的声明**。Lead 独占写，一条一记录，追加不删。
> 触发：见 `AGENTS.md` §2 铁律 3、§3 升档触发、`01-总纲细则.md` §1.4 / §1.9（实时自反馈控制）。
> 结论必须有落点，否则跨轮即失效。

## 记录格式

```md
### <日期> · <一句话决策>

- **背景/证据**：哪些反馈、数据或事实促使做这个决定
- **选项**：考虑过哪些路径，各自代价
- **决定**：选了哪个，为什么
- **影响面**：涉及文件/接口/数据/流程
- **回退方式**：怎么撤回，代价多大
- **验证**：怎么判断决定是对的
```

## 记录

### 2026-12-02 · npm 页面只放中文 README

- **背景/证据**：npm 只渲染 package 的单个 `readme` 字段，取根 `README.md`（中文）。
  英文读者在 npmjs.com 看到的是中文说明，但顶部有 `[English](README.en.md)` 链接可跳到 GitHub 英文版。
- **选项**：
  1. 保持现状——npm 显示中文，零维护；
  2. `prepack` 时生成"中文+英文拼接"的 npm 专用 README——npm 页面中英都有，但要新增生成脚本、
     并保证生成物与两份源 README 同步（否则又是一处漂移源）。
- **决定**：**保持现状**（用户 2026-12-02 确认）。理由：npm 本来就是开发者渠道，中英切换链接可用；
  为页面语言引入第三条 README 副本，维护成本高于收益。
- **影响面**：`README.md` / `README.en.md` / `package.json` 的 `readme`（隐式取根 README）；
  npm 页面语言、npm 包内 `playbook/` 两份文档不受影响。
- **回退方式**：若后续确有英文用户反馈，再加 `prepack` 生成脚本，无需撤销任何现有内容。
- **验证**：npm `dsh-agent-team-playbook` 页面显示中文 README 且首屏有 `[English](README.en.md)` 链接。

### 2026-12-02 · 架构图按语言分两份，README 各引各的

- **背景/证据**：英文 README 曾引用中文版 SVG，出现"英文说明配中文图"；英文标签比中文宽，
  直接复用中文版会溢出。
- **决定**：维护 `docs/assets/architecture.svg`（中文）与 `architecture.en.svg`（英文）两份，
  同布局、标签各自语言、按英文长度重排字号；门禁加 **F17**（README 与图语言必须一致）。
- **影响面**：改图需同时改两份并各渲染一张展示图；`screenshots.json` 收录两张（市场展示中英）。
- **回退方式**：若只要一种语言，删掉一份 SVG 并让两份 README 指向同一张，同时移除 F17。
- **验证**：`npm run check` 的 F17 通过；GitHub 与 npm 页面各显示对应语言版本。


### 2026-12-04 · 取消「档位」，改为「事件 → 任务 → 调度器」三概念闭环

- **背景/证据**：档位曾被同时当成"判断依据"和"工作套餐"，随后又出现"定义表 vs 调度表"
  两处都能定档的结构冲突；用户追问「档位到底有什么用、是否有必要」，最终要求整体重构。
- **决定**：只保留三个概念——**事件/触发点**（不等于工作）、**任务**（最小可调度单元）、
  **调度器**（任何任务执行前必过，输出八字段「安排」）。定安排两原则：**最小充分 + 风险加成**；
  **交付基线不可裁**（验收逐条 / 必要的完善与防御性 / 审计由粗到细 / 证据落盘）。
  删除全部档位术语（核心 §3、`02`、`03` §3.3、S4 分级表、`04`/`05`/`06`/`08`/`01`、`/atp` 摘要、
  README 中英、架构图中英）；`02` 改名 `02-调度与节奏详解.md`。
- **影响面**：`03` §3.3 变成 14 行调度总表（事件 → 任务 → 安排 → 记录 → 何时重排）；
  架构图底部三卡由「快速/标准/严格」换成「事件/任务/调度器」；
  检查器 F15（图与标签不一致）改为**默认警告**，发布时由 `prepublishOnly` 的
  `ATP_STRICT_IMAGE=1` 强制执行——适配"日常只提交推送、发布需允许"的节奏。
- **回退方式**：规则都在 git 历史里；如需恢复档位，从 `docs(v1.40)` 之前的提交取回
  `02-效率与档位详解.md` 与核心 §3，并恢复 §3.3 旧表。
- **验证**：`npm run check` 全过（F15 仅提示"图待发布"）、主套件 189 项、`init` 实装 16 文件、
  安装产物无「档位」残留（仅历史记录保留）。

### 2026-12-05 · 不为改 role/位置而拆内置加载器；改用「叠加提醒」对抗遗忘

- **背景/证据**：调查 `@deepseek-ai/dsh-agent-instructions`（v0.2.2-rc.1）：
  - 它把 AGENTS.md 注入为**一条 user 角色消息**（`source.kind='agent-instructions'`），
    位置在 `agent/pre-step` 的 `lastClaimedIndex + 1`（源码 `lib/index.js:1276,1480`）；
  - 可配置项只有 `maxBytes` / `maxSourceBytes` / `projectRootMarkers` /
    `instructionFileCandidates` / `localInstructionFileCandidates`——**没有 role、没有位置/order**；
  - 改成 system 角色需 `disabled: true` 拆掉它，再用 `ctx.systemPrompt.section({order})` 自注入；
    代价是丢掉内置的**文件发现、多层叠加、预算截断、内容去重、变更刷新、可重放/KV 友好**。
- **决定**：**不拆内置加载器**。改为**叠加一层**「定期重读提醒」（`lib/refresh.js` +
  `lib/refresh-attach.js`）：`agent/pre-step` 按轮计数（默认 7），到点 `inbox.prepend('next-step', …)`
  一条带来源的 user/message，提示 agent「按当前任务去读对应分册」。失败静默降级。
- **影响面**：新增插件配置 `refreshEnabled`（默认 true）/ `refreshIntervalTurns`（默认 7）；
  规则侧在核心 §6 加「定期重读规程」、`08` 加对照反模式。
- **回退方式**：`refreshEnabled: false` 即完全关闭（不影响其它功能）；删两个 lib 文件即回退代码。
- **为什么不是 system 角色**：内置注入作为 user/message 是**有意设计**——可重放、可压缩、
  续聊时复用 KV cache；改成 system 每次文件变动都要重写 system 节点，反而降低缓存命中。
  「位置」同理：它跟着当前轮次走，正是"在你正在做的事旁边提醒你"的语义。
- **验证**：`node /tmp/test-refresh.mjs` 18 项全过；主套件 189 项无回归。

### 2026-12-05（补充）· 已提供 role / order 可配置的注入层，默认关闭

上面决定"不拆内置加载器"，但用户目标要求插件**能设置 role、位置/order**。
因此补充实现 `lib/inject.js` + `lib/inject-attach.js`，作为**可选**注入通道：

| 配置 | 取值 | 说明 |
|---|---|---|
| `injectMode` | `off`（默认）/ `user` / `system` | off = 交回内置加载器；system = 进 system prompt |
| `systemOrder` | 任意有限数 | 越小越靠前。参考：harness 身份 -1000、persona 0、plan 策略 500、team 策略 600、工具说明 1000+；**默认 100**（persona 之后、策略之前）|
| `injectContent` | `core`（默认）/ `summary` | summary 只放分册目录，省上下文 |
| `injectMaxBytes` | 默认 65536 | 超限截断（不切坏多字节字符）|

**使用 system 模式时必须同时禁用内置加载器**（`disabled: true`），否则双份注入。
`user` 模式与内置加载器同形态（走 inbox、可重放、KV 友好），但由本插件掌控内容。

**默认 `off` 的理由**：内置加载器已工作，默认再注入=双份上下文，反而加剧"注意力衰减"
这个要解决的问题本身。默认关、需要时显式开。

**验证**：`npm test` → inject 单元 29 项 + 集成 14 项（含 order 可设、summary 省量、
无 systemPrompt 时降级、不重复注入、空内容不挂载）。

### 2026-12-05 · 冲突「改名」改为改用户自己的文件，规程永远按标准名安装

- **背景/证据**：用户指出「改名机制改的是谁的名字？我的建议是改用户自己的文件的名字」。查实现：原「改名」
  改的是**我们这侧**（核心/分册装成新名字），用户原文件留在原路径；后果是核心改名后 DSH 的指令加载器
  不再认（只认 AGENTS.md 等固定名），自动注入失效；而「备份」本来就把用户文件加后缀保留，语义重叠。
- **决定**：`/atp apply N=改名:新名`、面板/手机的「改名」、CLI `--rename-core/--rename-docs` 统一改为
  **把用户自己的冲突文件/目录改成新名字（内容原样保留）**；规程永远按 `AGENTS.md` + `docs/` 标准名安装。
  分册冲突按整个 `docs/` 目录整份改名（保留目录内所有用户文件）。改名失败会回滚，用户文件回到原名。
- **影响**：不再支持"把规程装成别的名字"（会破坏自动注入，属于反目的）；引用改写逻辑随之删除；
  已按旧方式改名安装的旧工作区仍能被 `detectInstallation` 识别（支持改名目录），无需迁移。
- **验证**：`scripts/test-install.mjs` 改名/回滚用例、191 项回归 C14–C16/E18、真实 CLI 改名短测。

### 2026-12-05 · 手机端 v2 表单必须自带 data 推送（真机实测结论）

- **背景/证据**：真机打开「协作规程参数」面板，开关显示关、步进器 0、下拉框「选择」，与已保存值
  （true / 7 / off / 100 / core / 65536）不一致。查 dsh-go 控件规则：带 `bind: "data.x"` 的表单控件，
  其 `value` 会被重写成 `{ $: bind }`，即**当前值只能从数据推送里来**；我们的面板之前没有 `data` 回调。
- **决定**：settings 面板新增 `data` 回调，推送全部参数（select 的选项值推字符串）；保存/恢复默认成功后
  立即向数据通道回推新值。以后新增带 bind 的表单控件必须同时提供 data。
- **验证**：`test-dshgo-actions` 新增「settings.data 推送当前值」用例；真机面板复测。

### 2026-12-05 · 手机端 v2 表单：控件必须在 form 容器里、submit 才有数据（真机实测结论）

- **背景/证据**：1.44.3 修好显示后，真机点「保存并生效」提示「没有可保存的改动」——控件放在 stack 里，
  App 只在 `form` 子节点上收集 bind 值并作为 submit 的 `event.data` 提交。
- **决定**：settings 面板把输入控件包进 `{type:'form', submit:'save', submitLabel:'保存并生效'}`；
  save 动作兼容三种数据形态（平铺 / `data.*` / 嵌套 `data`），未知字段继续过滤。
- **验证**：`test-dshgo-actions` 增补「form 三种数据形态」用例；真机点保存应提示「已保存并生效」。

### 2026-12-05 · 手机端 form 提交数据的真实位置：event.value.values（键带 data. 前缀）

- **背景/证据**：真机抓包（临时在 save 里落盘 event）显示：
  `{surface:'panel', id:'settings', action:'save', value:{ values:{ 'data.refreshEnabled': true, … } }}`。
  文档未写该形状，之前只读 `event.data` → 永远空。
- **决定**：save 统一从 `event.data` / `event.value.values` / `event.value` / `event.data.values`
  收集，按 `data.` 前缀剥离后过滤已知参数；以后新增 form 面板按此取值。
- **验证**：`test-dshgo-actions` 增加 `value.values` 形态；真机点保存应提示「已保存并生效」。

### 2026-12-05 · 写配置要先回执、后写盘（HMR 重载会丢动作回执）

- **背景/证据**：真机保存后 profile patch 已写入 `applyToSubagents: false`，但 App 显示「未保存，请重试」；
  原因是写配置触发 HMR 重载插件面板，动作等 `saveValues` 完成才返回时回执丢失。
- **决定**：save/reset 改为**先返回 toast（已保存，正在生效…）**、后台执行写盘；失败原因记入
  模块级 `lastConfigError`，在下次打开设置面板时以 callout 提示；只读主机提前返回只读原因，不记录失败。
- **验证**：`test-dshgo-actions` 改为断言回执 + flush 后写盘 + 失败提示；真机点保存应看到「已保存，正在生效…」。

### 2026-12-05 · config-editor 的 change 必须返回「完整新配置」（含 inherited 合并）

- **背景/证据**：真机把 applyToSubagents 从 false 改回 true 后 toast 正常，但 profile patch 仍保留
  `applyToSubagents: false`。查 `dsh-config-editor` 源码：`next = change(current, inherited)` 会被
  `resolveConfig(next)` 后**整体写入**为 config；旧实现返回 `{...current, ...偏离项}`，旧值永远留着。
- **决定**：`saveValues` 改为 `{...(inherited ?? {}), ...deviations(values)}`：偏离项覆盖继承层，
  回到默认的项不再出现在 config 里；全默认时 config-editor 自动移除该行 config。
- **验证**：`test-config-save` 新增「改回默认值会删掉旧值」回归用例；真机复测 false→true→删除。

### 2026-12-05 · 参数按工作区独立（全局为默认，工作区可覆盖）

- **背景/证据**：用户问「参数设置是否不同会话独立」，得知目前是整台主机共用一套后，选择「按工作区独立」。
- **决定**：新增 `lib/workspace-config.js`：以工作区绝对路径为键存参数覆盖（`$DSH_HOME/agent-team-playbook/workspace-config.json`，最多 200 条、原子写、损坏 fail-open 回全局）。生效值 = 全局 config + 本工作区覆盖；注入/提醒/作用范围/面板/Web API 统一走 `resolveWorkspaceConfig()`。
  面板默认保存到本工作区（不走 profile、不触发热重载、立即生效），可显式保存到全局（仍走官方 configEditor）；
  恢复默认：有覆盖则清除覆盖，否则恢复全局默认。`systemOrder` 是结构性位置，仍按全局值生效。
- **影响**：参数不再"一处改、处处变"，不同项目可各自设强度；全局默认仍然是未设置项目的基线。
- **验证**：`npm run test:workspace`、inject/refresh/config-api/dshgo 集成回归、真机面板（保存/清除覆盖/显示范围）。

**真机验证（同一决策）**：dsh-go App 实测通过——两个不同工作区分别显示「已覆盖全局值(10)」与
「当前用全局值(7)」，保存/清除覆盖后面板数值即时刷新、不重载。过程中补修 3 个真机专属刷新问题
（refresh 字段必须布尔、摘要读全局值、清除按钮文案），均已入测试。

### 2026-12-07 · 参数面板只保留「当前工作区」设置，移除全局设置概念

- **背景/证据**：用户怀疑「改了工作区参数仍按全局生效」。排查确认：注入/提醒/作用范围均已按工作区覆盖生效；唯一例外是
  `systemOrder`——system prompt section 顺序在加载时固定，无法按会话变化，面板却允许改，形成“改了不生效”的假象；
  另外在「全部功能」打开的设置面板没有会话上下文时会保存到全局，也易混淆。用户要求简化：全局设置没必要，面板只设置工作区，
  且 UI 不出现“全局”字样。
- **决定**：①两个面板删除「保存到全局/保存目标」与全局值对比，只写本工作区覆盖（立即生效、不触发 HMR）；无工作区时只读并提示先打开项目；
  ②`systemOrder` 从工作区覆盖存储与面板彻底移除（保存/读取双层剔除，固定用基线默认；需要时改 patch 高级配置）；
  ③profile 里的 config 仅作为低层默认基线，UI 不再提供写入入口（API 保留相应能力仅作兼容/测试，面板不使用）。
- **影响**：参数只有一套“本项目”语义，不再有两套值混淆；所有可在面板修改的参数均确认按工作区生效（补回归：内容量/字节上限、
  作用范围开关、提醒开关；`systemOrder` 不再可改）。
- **验证**：`test-workspace-config`（10 项）、`test-inject-integration`（28 项）、`test-refresh-integration`（22 项）、
  `test-dshgo-actions`（29 项，含“视图不含全局”“systemOrder 不落盘”）、`test-ui-feedback`（28 项，含无全局文案）。

### 2026-12-07 · 纠正：systemOrder 不能删，要用多 section 注册实现按工作区生效

- **背景/证据**：1.46.0 为满足“面板里每一项都生效”把 `systemOrder`（注入位置）从工作区设置和 UI 移除；用户指出这是明确业务需求
  （调控 system prompt 位置）。根因不是该字段不重要，而是 systemPrompt section 的 order 在注册时固定。
- **决定**：`inject-attach` 按候选位置（`SYSTEM_ORDER_PRESETS` + 基线值）**各注册一个 section**，装配时只有本会话生效
  `systemOrder` 对应的 section 返回正文（空 section 被 systemPrompt 过滤）；`workspace-config` 恢复保存 `systemOrder`，
  非预设值归一到最近预设；两个面板恢复「system 位置」预设下拉。仍保持“面板只设置当前工作区、无全局设置”。
- **验证**：`test-inject-integration` 新增「覆盖 systemOrder=600 后激活位置从 100 切到 600」；`test-workspace-config`
  覆盖保存/归一生效；`test-dshgo-actions`/`test-ui-feedback` 恢复位置控件断言；全部 265 项通过。

### 2026-12-07 · 原生加载器双份提示改为真实检测（不做拦截）

- **问题**：`injectMode: system` 下若原生 `agent-instructions` 仍开启，工作区 AGENTS.md 会以 user + system 两份进入模型。
  原先面板只有一句固定文案“记得禁用”，没有检测，用户无法确认当前是否真的安全。
- **决定**：新增 `lib/native-status.js`：①从 `ctx.loader.entries()` 检查 `agent-instructions` 条目（含可见的 preset 内嵌）
  是否挂载/禁用；②在 `agent/pre-step` 里记录运行期证据（消息 `source.kind === 'agent-instructions'`），用于覆盖
  “preset 内嵌条目在 root loader 不可见”的情况；③面板/状态接口输出 `native: {known, enabled, files, conflict}`
  并显示四种提示（仍开启会双份 / 已禁用 / 本工作区无指令文件 / 无法确认）。
  保守策略：只看到“已禁用”条目而没有任何运行期证据时，不宣称安全（preset 里可能还有一份），标为“无法确认”。
- **不拦截**：原生加载器负责多层 AGENTS.md / CLAUDE.md 的发现、合并与文件变化刷新；直接丢弃它的消息会静默丢掉
  CLAUDE.md、嵌套/本地指令等内容，且与平台实现耦合，风险高于重复注入。因此采用“准确检测 + 明确提示 + 用户显式禁用”。
- **验证**：dshgo/UI 测试覆盖四种状态与运行期证据升级；全库 270 项 + 191 项回归通过。

### 2026-12-07 · system 模式用“改名布局”避免与原生加载器重复

- **背景**：`injectMode: system` 与原生 `dsh-agent-instructions` 会注入同一份工作区 `AGENTS.md`（user + system）。
  原生无“按文件排除”配置；禁用整个原生加载器会丢 `~/.dsh/AGENTS.md`、嵌套/`CLAUDE.md`、刷新等能力。
- **方案（用户提出）**：system 模式下把工作区核心改名为 `AGENTS.playbook.md`（原生按候选文件名找不到 → 不再注入这份），
  本插件注入读工作区核心（读不到回退插件包），不受影响；其它指令仍由原生注入。写 `.atp-layout.json` 标记；`/atp system off` 或切回非 system
  自动还原；安装器/冲突扫描/已安装判定认布局；签名校验防止误改用户文件。
- **代价**：其它工具默认找不到 `AGENTS.md`（这是接受该方案的前提）；本轮不自动改名，必须用户显式执行命令。

### 2026-12-07 · 移除原生加载器检测/禁用提示（1.47.1）

- **背景**：system 布局（改名 + `.atp-layout.json`）已经能确定性消除重复，不再需要猜 loader/preset 是否启用；
  检测逻辑（loader entries、preset 不可见、运行期证据、四种状态）反而增加复杂度和误报。
- **决定**：删除 `lib/native-status.js` 及其接线；面板只依据 `layoutStatus(cwd)`（布局是否启用、`AGENTS.md` 是否存在）
  给三种提示：未启用布局（会重复，跑 `/atp system on`）/ 已启用（不重复）/ 无 AGENTS.md（不注入）。
  不再建议禁用原生加载器（会丢 `~/.dsh/AGENTS.md`、`CLAUDE.md`、嵌套指令与刷新）。

### 2026-12-07 · system 布局改为“保存即自动切换”（1.47.2）

- **背景**：1.47.0 需要手动 `/atp system on` 才改名，但切回非 system 已自动还原——不对称，用户期望保存 system 就自动改名。
- **决定**：保存工作区参数后按**模式变化**自动切换：非 system→system 自动 `enableSystemLayout`；system→非 system
  （含恢复默认）自动 `disableSystemLayout`。自动切换失败不阻断参数保存，只把原因放进提示；`/atp system on|off`
  保留为手动兜底。底层仍做签名校验，绝不改用户自己的 AGENTS.md。

### 2026-12-08 · system 注入读工作区最新核心 + 诊断命令（1.48.0）

- **问题**：system 注入原先读插件包 `playbook/AGENTS.md`，工作区核心被改动（含 layout 改名后的 `AGENTS.playbook.md`）不会反映到上下文；
  用户质疑“注入的是不是最新 md”。
- **决定**：`loadInstructionText` 优先读工作区核心（按 `layoutCoreFor`），带签名校验，读不到回退插件包；`textFor` 缓存键加入
  核心文件的 mtime/size，外部（含 bash）改动在下次装配即可见（assembly 每步都会重新调用 section text）。
- 同时新增 `/atp config`（工作区/来源/生效参数/布局），并把 workspace-config 的 cwd 归一为 `path.resolve`。
- 注：非 system 模式下，工作区 `AGENTS.md` 的外部改动是否进入上下文仍取决于原生加载器（touch-driven，见 1.48.0 前的接入说明）；
  这一条留给用户决策方案（read 触发 / 自动提醒等）。

### 2026-12-08 · 指令文件会话外同步（A+B）与发布前实测要求（1.49.0）

- **背景**：原生 `dsh-agent-instructions` 是 touch-driven（其 README/源码确认：无 watcher，外部改动要等下一次成功 fs 读写或会话恢复）；用户要求 A（改完 read 一次）+ B（自动提醒）双保险。
- **决定**：①核心 §5 加规则：非 fs 方式改完指令文件必须 fs `read` 一次；②新增 `lib/instruction-sync.js`：pre-step 比较工作区/全局指令文件的 mtime/size，`injectMode: off` 且已装规程时，发现变化插入一条很短的 user 消息提醒 read；同一处改动只提醒一次；③新增 `npm run e2e`（隔离 DSH + 模拟模型真实抓包）作为可复用的开发验证工具，先落两个场景。
- **另修**：核心 §6 把硬编码的“每约 7 个回合”改为“按生效的 `refreshIntervalTurns`（默认 7）”——这就是用户看到“重读间隔设置后仍按默认”的根因（提醒本身一直用生效值）。

### 2026-12-15 · 默认注入方式统一为 system（旧已装工作区惰性锁定 off）（1.52.4）

- **背景**：新装工作区默认 system，但面板仍显示“默认 off”，用户希望未装规程的旧工作区也按 system 默认，措辞统一；同时直接改默认会影响已装旧工作区（无覆盖值）导致重复注入。
- **决定**：①`injectMode` 内置默认改为 `system`；②`resolveWorkspaceConfig` 对“已装规程 + 布局未激活 + 无覆盖 + 未显式传 injectMode”的旧工作区，首次读取时惰性写入只含 `{injectMode:'off'}` 的覆盖并记录 `legacyOff`（之后恢复默认得到 system，不再重新锁定）；③未装规程的工作区默认 system 但不注入（scope 仍只作用于已装工作区）。
- **另修**：system 布局安装后 `inspectConflict` 把核心首行文件名差异误判为冲突（比对时归一 AGENTS.md/AGENTS.playbook.md）；Web 参数设置标题换行；dsh-go 新会话首条消息前无工作区时安装/路径动作改为 insert 命令；`/atp paths` 区分只读源与当前工作区。

### 2026-12-15 · 澄清 §2/§3 关系与持续自反馈闭环（规程 v1.80）

- **背景**：用户不理解「一切工作走取反馈→分类→先策划→执行→固化」与 §2 铁律、§3 调度器的关系，误以为铁律是流程概述、§3 是铁律的展开。
- **决定**：
  - §2 引导句改为「贯穿工作过程的持续自反馈闭环」，列出触发时机（工作中发现/察觉反馈、用户主动反馈、主动取反馈以进化、每轮结束前）。
  - §2 五条铁律定位为**硬底线**（每轮/每任务必守，不是 §3 摘要）；§3 定位为默认的**接事与定安排机制**（事件→任务→调度器→安排，可调但不可裁底线）。
  - S0–S6 是任务按安排展开的默认流水线（可压缩）；铁律/流水线细节分散在 01/02/03/04/07/08 等分册，不只 §3。
  - 新增层级关系记忆图；`01` §1.5 补触发时机；`03` §3.0 放完整读法。

### 2026-12-16 · 新增 §2.6 需求对齐（规程 v1.81）

- **背景**：用户要求在规程核心补充“需求对齐”：需求不清/不确定/歧义、原始需求未涵盖的宏观机制层面需要决策、推荐/值得或有必要补充/完善/改进的地方，都要先询问用户，完整阐述理解并逐项确认后再实施，不擅自作主。
- **决定**：§2 铁律新增第 6 条（由五条变六条）；§1 目的实现/需求补全、`01`、`03` S0、`07`、`08` 同步对齐；层级关系描述与 03 §3.0 同步改为六条。

### 2026-12-16 · 核心字符上限提高到 25k（规程 v1.82）

- **背景**：用户要求把核心文档字符上限从 2 万提高到 2.5 万。
- **决定**：`AGENTS.md` 头部与 §9 验收线改为 25k；README 中英、CONTRIBUTING、经验库 001、架构图中英、`check-docs` C1 阈值与输出同步为 25000；核心版本 v1.82。

### 2026-12-21 · 强调架构核心地位、防御性/可诊断性、负面反馈同类扩大与主动找反馈（规程 v1.83）

- **背景**：用户分块提出三项优化方向：负面反馈尝试/考虑同类扩大并纳入后验负面反馈；技术栈/架构设计是核心中的核心，设计/实现保持极度严密、防御性、可维护性、可诊断性；每轮/合适时主动寻找反馈。
- **决定**：按用户原文写入核心 §1 与 §4；`01`、`03`（S1-B/S4）、`07`、`08` 同步；`09` 记 v1.83。
