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

### 真实 E2E 脚本（可选工具）

单测/集成测试不能替代真实宿主验证。需要时运行：

```
npm run e2e
```

它会在隔离 `DSH_HOME` 里装当前包，跑三类场景：
- `e2e-injection`：真实 `dsh headless` + 模拟模型，断言 system 注入读工作区最新核心；
- `e2e-instruction-sync`：模型用 bash 改 `AGENTS.md` 后，下一轮真实请求出现同步提醒；
- `e2e-panel`：真实 `dsh web` + 面板 HTTP API，覆盖“保存参数 / 切 system 自动改名 / 恢复默认自动还原 / 状态读取”，并校验面板资源关键文案。
新增此类场景时，扩展或新增 `scripts/e2e-*.mjs`。


