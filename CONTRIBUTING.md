# 参与开发与发版

面向维护者。普通使用看 [README](README.md)。

## 两个 assets 目录（别合并、别改名）

| 目录 | 角色 | 谁引用 |
|---|---|---|
| `docs/assets/` | **图源**：`architecture.svg`（矢量） | README 经 jsDelivr 引用（**必须钉 `@playbook-v<文档版本>` 标签**：`@main` 会被边缘缓存成旧图；npm 不解析相对路径，raw.githubusercontent 国内不可达）；`sync-playbook.mjs` 同步进 `playbook/` 随包发布 |
| `assets/` | **发布产物**：市场图标 `icon-180.png`、渲染截图 `screenshots/*.png` | 市场条目 `icon:`、仓库根 `screenshots.json`（市场夜间探测读取）、npm `files` 白名单 |

改名/移动根 `assets/` 会直接造成市场图标与截图 404，而且修它要提 PR 到 `awesome-dsh-plugin` 仓库。
`npm run check` 的 F 项会校验这些引用；改图流程见 [`assets/README.md`](assets/README.md)。

## 首次 clone 后：装提交钩子

```bash
npm run hooks:install     # 设置 git config core.hooksPath=.githooks（本仓库专用）
```

`pre-commit` 只跑两个**快速**检查，失败即拦提交：

1. `playbook/` 与根文档是否一致（防止改了根文档忘记 `npm run sync`）
2. 文档结构（版本三处一致 / 表格连续 / 核心长度 / 机制一致）

检查器要快，否则会被 `--no-verify` 绕过；构建、测试、安装自检留给 `prepublishOnly`。
应急跳过：`git commit --no-verify`。

> `core.hooksPath` 是本地配置，不随仓库分发——所以每个 clone 装一次（`npm install` 时的 `prepare` 也会尝试装）。

## 库存结构

```
AGENTS.md                     规程核心（<=20k 字符，常驻注入版本）
docs/workflow/rules/          分册 01–09
docs/workflow/practices/      经验库
playbook/                     发布用副本（由 scripts/sync-playbook.mjs 从上面三处同步）
lib/index.js                  DSH 命令插件入口（/atp）
lib/install.js                原子安装器（scan / inspectConflict / installAtomic）
bin/cli.mjs                   CLI 入口（init 系列）
lib/dshgo.js                  dsh-go 手机原生界面桥接（可选能力，见 package.json 的 dshGo）
client.js                     浏览器半身（ModuleLoader bundle，无构建）
scripts/sync-playbook.mjs     AGENTS.md + docs → playbook/ 同步
scripts/smoke-install.mjs     安装自检（真实 dsh plugin add）
scripts/test-ui-feedback.mjs  Web 端交互回归（每个按钮都必须有可见反馈）
scripts/test-dshgo-actions.mjs dsh-go 端动作回归（每个 action 都必须有 toast）
cordis.patch.yml              bundle patch（挂载本插件）
screenshots.json              市场详情页展示图声明
```

**改文档要同步 playbook**：`npm run sync`；CI/发版前用 `npm run check` 校验一致性。

## 安装自检

单测只覆盖源码，`pack` 只验证包内容；真正会坏的是安装链路。自检在**全新 `DSH_HOME`** 里走一遍真实安装：

```bash
npm run smoke:pack                    # 本地打包 → 真实安装（发版前跑）
npm run smoke -- --version 1.33.0     # 从 npm 装已发布版本，验证线上产物
```

7 项检查：安装成功 / 版本与清单（`dsh.bundle`、`dsh.client`、`exports["./client"]`、`engines.dsh`）/ bundle patch 激活 / `cordis.patch.yml` 注释与实际命令一致 / host 半身注册 `/atp` / client 半身装配三个插槽 / bin 可执行。

`npm publish` 前会自动执行（`prepublishOnly`），**不通过不发布**。

> 自检本身也要能测：`npm publish --dry-run` 会把 `--dry-run` 经 `npm_config_*` 传给嵌套 `npm pack`，脚本已清环境；`prepack` 的进度输出会污染 `npm pack --json`，所以脚本先显式同步再 `--ignore-scripts` 打包。

## 发版流程

```bash
# 1. 改内容
# 2. 同步副本 + 校验
npm run sync && npm run check
# 3. 升版本（package.json version 与 npm 一致）
# 4. 提交推送
# 5. 发布（⚠ 需仓库所有者明确允许后才执行；默认只做第 1–4 步）
npm publish --access public
# 6. 建 GitHub Release（tag = vX.Y.Z），正文**按 docs/RELEASE-TEMPLATE.md 写**：
#    面向使用者、先中文后英文、先说"对用户有什么用"
# 7. 改了仓库描述的话，同步到 GitHub（需要 GITHUB_TOKEN；只比对用 --check）
GITHUB_TOKEN=... npm run sync:desc
```

> **对外文案模板**：`docs/RELEASE-TEMPLATE.md`（Release / 市场条目 / 更新说明都适用）。
> 核心三条：面向使用者（不出现分册编号、S0–S6、任务书等内部术语）；先中文后英文；
> 第一段让非开发者看懂"解决什么问题"。`npm run check` 的 G 检查会拦下可机械判定的违规。

**发布纪律（重要）**：日常改动**只提交 + 推送，不自动发布**。`npm publish`、GitHub Release、
以及任何对外可见的发布动作，都要等仓库所有者明确允许后再做。因此：

- 文档可以每轮升版本并提交，**架构图标签只在真正发布时才打**（图没变就不用打新标签）；
- `README` 里的架构图标签指向"最近一次已发布的标签"，**不必等于当前文档版本**；
- `npm run check` 的 F14 只拦"标签超前于文档版本"；F15 平时**只提示**"图已改、标签待发布"，
  但在 `prepublishOnly`（`ATP_STRICT_IMAGE=1`）下**强制**——也就是说发布时若图未同步到标签，发布会被拦下。

**新增插件能力说明**：`lib/refresh.js`（纯逻辑）+ `lib/refresh-attach.js`（cordis 接线）实现
「定期重读提醒」，配置 `refreshEnabled` / `refreshIntervalTurns`。测试：`npm run test:refresh`。
它**不替换** `@deepseek-ai/dsh-agent-instructions`（后者负责加载/去重/预算/重放），只在其之上叠加提醒。

**可调参数层**：`lib/config-schema.js` 是 8 个参数的**单一事实源**（默认值/范围/说明/警告），
`lib/config-store.js` 负责读值、写回、恢复默认、写能力探测。**全局值落盘必须走 DSH 官方
`ctx.configEditor.edit()`**，不要自己拼 YAML——官方实现已保证原子写入、保留注释与
`!!js`、写入前校验、失败回滚、与 HMR 串行；**按工作区的值走 `lib/workspace-config.js` 自己的原子写**（见下段）。测试：`npm run test:config`。
**工作区覆盖层**：`lib/workspace-config.js` 存「按工作区」的参数覆盖（JSON，路径
`$DSH_HOME/agent-team-playbook/workspace-config.json`，按工作区绝对路径为键，最多 200 条，原子写）。
读取时用 `resolveWorkspaceConfig(cwd, rawConfig)` 合并「全局 config + 本工作区覆盖」；没覆盖的工作区回退全局。
**注入/提醒/作用范围判定都必须用它取生效值**（不要直接读 rawConfig），否则「按工作区独立」会失真；
工作区保存不走 profile 写入、不触发热重载，保存后立即生效；**面板只有工作区一套设置**（UI 不再提供任何全局写入入口，profile 里的 config 仅作为低层基线/高级 patch 使用）；
`systemOrder`（注入位置）是结构性参数：system prompt 的 section order 在注册时固定，因此用「按候选位置预注册多个 section」实现按工作区生效（见 `inject-attach.js`：候选 = `SYSTEM_ORDER_PRESETS` + 基线值，只有本会话生效值对应的 section 出正文，空 section 会被过滤）；`workspace-config` 允许保存，非预设值归一到最近预设。**新增/调整预设位置时同步 `config-schema.js` 的 `presets`**，注册列表会自动跟着变。

### system 布局（`AGENTS.playbook.md`）

`injectMode: system` 时，为避免与原生 `dsh-agent-instructions` 注入同一份 `AGENTS.md`：
`/atp system on` 会把工作区核心改名为 `AGENTS.playbook.md` 并写 `.atp-layout.json`，`/atp system off` 还原；
切回非 system 模式时 `syncLayoutWithMode` 自动还原。`install.js` / `scan` / `detectInstallation` 都通过
`layoutCoreFor(cwd)` 识别布局，新增涉及核心路径的代码时不要写死 `AGENTS.md`。
测试：`npm run test:workspace`。

### 发布前的真实实测（非纯文本改动必做）

单测/集成测试不能替代真实宿主验证。涉及注入、交互、UI、配置等非纯文本改动时，发布前跑：

```
npm run e2e
```

它会在隔离 `DSH_HOME` 里装当前包、起模拟 OpenAI 兼容模型服务、用真实 `dsh headless` 跑一轮，抓**真实模型请求**并断言关键行为（目前覆盖：system 注入读工作区最新核心；bash 改动指令文件后的同步提醒）。新增此类改动时，扩展或新增 `scripts/e2e-*.mjs` 场景，并在本文件登记。
**作用范围层**：`lib/scope.js` 决定"要不要对某个会话生效"，两个原则：
①只对**装了本规程的工作区**生效（AGENTS.md 有签名或分册存在；判定失败 fail-closed 为"不作用"），
没装规程的项目完全不注入、不提醒；②`applyToSubagents` / `applyToTeam` 两个开关分别控制普通子代理
与 Agent Teams 队友（Team Lead 与主会话不受影响）。**任何新增的注入/提醒入口都必须先过 `decideScope()`**，
system 注入的 section 文本用函数形式（按会话返回正文或空串），否则会把规程塞进别人的会话。
测试：`npm run test:scope`。

UI 有两处：Web 面板（`client.js` 的 `ConfigSection`）与 dsh-go 原生面板
（`lib/dshgo.js` 的 `settings`，视图 v2 表单）；新增 dsh-go 面板**必须在
`package.json` 的 `dshGo.contributes.panels` 声明**，否则会被静默忽略。

**安装器不变量（改 `lib/install.js` 前先看）**：①**并发安装串行**——工作区级锁
`.atp-install.lock`（O_EXCL，崩溃残留 >10 分钟可回收），并发调用返回 `code:'busy'`，
调用方要给出「未改动任何文件」的反馈；②**冲突编号只能有一个排序**——`sortConflicts()`（码点排序），
install 列出、`/atp apply`、Web 状态接口、dsh-go `inspectWorkspace` 必须都用它，否则「1=覆盖 2=备份」
会套错文件；③崩溃残留的 `.atp-stage-*`（>1 小时）每次安装前清理，新鲜的不动；④**冲突「改名」只改用户自己的文件**（内容保留），规程永远按 `AGENTS.md` + `docs/` 标准名安装——改我们的名字会导致 DSH 不再自动注入，所以不支持；⑤回归见 `npm run test:install`。

**cordis 平台契约（踩过的坑，改注入/计数相关代码前先看）**：这几条用假 ctx 单测**测不出来**，
都是在独立环境里跑真实 agent 回合才暴露的：

- **服务必须反应式取**：没在 `inject`（插件导出或 `ctx.inject([...])`）里声明的服务，`ctx.get(name)`
  在真机返回 `undefined`。`systemPrompt` 这类服务用 `ctx.inject(['systemPrompt'], (scope) => …)`。
- **没有 `ctx.off()`**：卸载监听要用 `ctx.on()` 返回的 disposer；`ctx.off?.(…)` 是静默空操作。
- **`session/event` 是 `(session, event)`**，Session 上**没有** `agent` 字段；需要 agent 时按 session id 关联
  （agent 侧取 `agent.session.id`，回退 `agent.id`）。
- **`agent/pre-step` 的 payload 是 `{ agent, messages, turn, step, signal }`，且 loop 在进 waterfall 之前
  已经把 `inbox.next-step` claim 清空**。所以「有没有注入过」不能看 inbox，要看 `payload.turn` / `payload.messages`。
- 测试里模拟这些 payload 时要照真实形状写（含 `turn`、先把 inbox 清空）；否则假上下文会掩盖 bug。
- **往上下文里注入内容要先查会话历史**：真实 `session` 有 `surface.nodes` + `eventAt()`，
  内容已在上下文里就别重复塞（DSH 自带读取器 `dsh-agent-instructions` 就是这么去重的）。
  否则每回合多塞一份约 9.4k 字符的规程，几轮就把上下文撑爆（实测 3 轮从 3k 涨到 34k）。

**写作约定**：举例一律写「**如：**」或「（如…）」，不要裸列示例；封闭列举要标「不限于此 / 可按项目增删」。

**交互回归（按钮不许"点了没反应"）**：用户点得到的每个入口都必须有可见反馈——成功、失败、
不可用都要说清楚，不能只 `console.warn`，也不能"按钮能点但什么都不发生"。两道测试守这条线
（`npm run test:ui`，也在 `npm test` 里）：

- `scripts/test-ui-feedback.mjs`：用约 180 行迷你 React 把 `client.js` 的真实组件渲染出来、真点按钮、
  真跑状态更新，断言「不抛错 + 必须有可见变化（文字变了或真的发了命令/写了剪贴板/调了接口）」，
  并把菜单与参数区展开后**逐个**点一遍全部可点元素；接口失败、只读主机、剪贴板不可用三种降级路径都覆盖。
- `scripts/test-dshgo-actions.mjs`：逐个调用 dsh-go 每个面板动作，断言都带 `toast`；并检查
  「视图里引用的 action 必须已注册」（拼错会被 App **静默忽略**）和「注册的 action 不能没人用」。

新增按钮/动作时这两道测试会失败——是提醒你补反馈，而不是改测试绕过。

**市场条目**（`awesome-dsh-plugin`、`dshfind` 等）在外部仓库，改文案要另提 PR；本仓库只维护 `docs/repo-description.json` 这一个事实源并同步到 GitHub 描述。

npm 令牌不入库：放在仓库外的 `.secrets/`，用临时 `--userconfig` 文件传入并立刻销毁。

## DSH 兼容范围

`package.json` 的 `engines.dsh` 决定哪些 DSH 能装：

```json
"engines": { "node": ">=20", "dsh": ">=0.2.2-rc.1 <0.3.0-0" }
```

- DSH 在**安装/激活前**用 `dsh-app-boot` 的版本比对；不满足直接拒绝（不是装了不动）
- 没写 `engines.dsh` 也没有 dsh 相关的 `peerDependencies` 时，**任何版本都被视为兼容** —— 老运行时上会"装上了但面板/命令不生效"
- 只声明实测过的范围，不虚标更早版本；升级验证后再放宽

## 版本号有两套

| 版本 | 含义 | 在哪 |
|---|---|---|
| 插件包 `1.33.x` | npm 包版本 | `package.json` / [CHANGELOG](CHANGELOG.md) |
| 规程文档 `v1.22` | `AGENTS.md` 核心的版本 | `AGENTS.md` 标题 / `docs/workflow/rules/09-环境适配与变更记录.md` |

改规程内容 → 升文档版本并记入 09；改插件代码/打包 → 升包版本并记入 CHANGELOG。

## 浏览器半身

`client.js` 是**手写 `window.__ModuleLoader__.load`** bundle，无构建步骤，`require` 由 shell 提供（react / primitives / slots）。挂四个插槽：

- `settings.section` — 设置里的「协作规程」面板
- `conversation.hero.options` — 首页 chip 行入口（菜单含安装/覆盖/检查冲突/复制/参数设置）
- `conversation.composer.dock` — 对话开始后输入框下方的常驻入口（打开面板弹窗）
- `shell.overlay` — 冲突处理弹窗 + 面板弹窗

安装/覆盖/改名一律通过 `remote.commands.execute(sessionId, '/atp apply …')` 回到 host（可见可审计）；参数保存走 `POST /api/agent-team-playbook/status/config`（默认本工作区覆盖，可显式全局；全局写入仍由后端官方 configEditor 完成）。状态读取走 `GET …/status`（平台在 handler 前已做 Host/Origin 与会话凭据校验）。

样式全用**内联 style 对象**：早期用 `<style>` 注入曾整体不生效（菜单横排、弹窗不限高），内联没有这个问题。仅保留一条 `div:has(> .atp-wrap)` 调整 chip 左对齐。

## 原生界面（dshGo）

同一份包同时提供三个界面：`dsh.bundle`（命令）、`dsh.client`（Web/桌面）、`dshGo`（手机原生）。
桥接代码在 `lib/dshgo.js`，由 `lib/index.js` 里 `ctx.inject(['dshGo'], …)` 接入——Web-only 主机上永不激活。

App 桥接会**静默丢弃不合法效果**（表现为"点了没反应"），所以改完必须跑：

```bash
npm run check:dshgo     # 用桥接自己的校验器跑遍每个按钮
node "$DSH_HOME/skills/dsh-go-plugin/kit/bin/check.mjs" . --load   # 视图能否被画出来
```

**真机验证踩过的两个坑**（静态校验查不出来，只有点了才知道）：

1. `{ command: 'atp install' }` 会被桥接拒掉（`COMMAND` 正则不接受空格），表现为"点了没反应"。
   必须写 `{ command: { name: 'atp', args: 'install' } }`。
2. 面板的 `data` 结果会被桥接**缓存**（Feed），`refresh` 效果只重取 view、不会重跑 `data`。
   文件系统变了要面板跟着变，必须由 `data` 自己再次 `emit`（本项目用 4 秒轮询 + cleanup 停表）。


## 发布前检查清单

- [ ] `npm run check`（playbook 与源文档一致）——**含 A–H 组**
  - **H1**：文档里「约 Nk 字符」的声明必须和核心实际字符对得上（±15%）
  - **H2**：已废弃机制词（档位 / 定档 / 升档 / 降档 / 回流深度 / 强度分级）不得出现在核心、README、产品代码里
  - 这两项专治"规则删了、引用没改"的失真，改规则时优先看它们
- [ ] 改了架构图：`git tag -f playbook-v<文档版本>` → 更新 README 图标签 → 发布前 `ATP_STRICT_IMAGE=1 node scripts/check-docs.mjs` 必须过
- [ ] `npm run smoke:pack` 通过
- [ ] `npm run check:dshgo` 通过（原生按钮效果合法）
- [ ] 版本号已升，CHANGELOG 已记
- [ ] `cordis.patch.yml` 注释与实际命令一致
- [ ] `engines.dsh` 与实测运行时相符
- [ ] README 面向用户的描述仍然准确（改过行为就要改 README）
- [ ] **发布文案按 `docs/RELEASE-TEMPLATE.md` 写**：面向使用者、先中文后英文、第一段说清"解决什么问题"
- [ ] 若改了仓库描述：`node scripts/sync-repo-description.mjs`（否则 GitHub 侧还是旧的）
- [ ] **对外描述（README 首段 / 市场条目）先讲总纲再讲机制**——只写"调度/流水线/门禁"会让读者以为这是流程官僚；必须点出「反馈驱动的自我进化环」才是核心，机制只是执行细则
