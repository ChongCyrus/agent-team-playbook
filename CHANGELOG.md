# Changelog

本仓库有两套版本号：**插件包**（npm，`package.json`）与**规程文档**（`AGENTS.md` 核心，`vX.Y`）。分别记录。

## 插件包

### 1.37.2

- CONTRIBUTING 记录 dsh-go 原生界面的两个真机坑：`command` 名称不能含空格、`data` 结果被桥接缓存
  （`refresh` 不重跑 `data`，必须自行 emit）

### 1.37.1

- 修原生「处理同名文件」面板状态不更新：桥接会缓存 `data` 的结果（Feed），`refresh` 只重取视图，
  文件变化后面板仍显示旧状态（实测：注入差异后仍显示"已安装且一致"）。
  现在面板打开期间每 4 秒重扫并 emit，关闭时（cleanup）停止轮询
- 本地实测：干净安装 → 「已安装且一致」；注入差异 → 4 秒内变「共 1 项冲突」；关闭后不再 emit

### 1.37.0

- **原生界面并入主包**：`package.json` 增加顶层 `dshGo` 清单，桥接代码移到 `lib/dshgo.js`
  - 市场装一次即同时拥有：Web/桌面 chip + 面板、手机原生胶囊 + 两个面板、`/atp` 命令
  - 不再需要单独安装 `local-atp`；也不再依赖主插件提供服务（直接调 `lib/install.js`）
  - 删掉不再使用的 `agentTeamPlaybook` 服务
- 退役 `dsh-go/local-atp`（源码删除，`dsh-go/README.md` 说明新位置）
- `npm run check:dshgo` 改为校验主包；单测新增 H3b/H3c（dshGo 清单 + 桥接模块可加载）

### 1.36.1

- 修 dsh-go「处理同名文件」面板文案误导：已装过且内容一致时，原来显示「没有同名冲突，可以直接安装」，
  让人以为要再装一遍。现在区分三种状态：
  **未安装** / **已安装且内容一致（重复安装不会改动）** / **有 N 项冲突**
- 后端服务新增 `agentTeamPlaybook.inspect(cwd)`：一次返回冲突 + 是否已安装（核心签名 + 分册存在），
  面板仍只做桥接

### 1.36.0

- dsh-go 原生界面加「处理同名文件」面板：逐项点 覆盖 / 备份，全部定案后自动执行 `/atp apply`
- 原则：**只桥接、不重做逻辑** —— 冲突清单来自 Cordis 插件新提供的 `agentTeamPlaybook.scan(cwd)`，
  apply 参数来自同服务的 `applyArgs(count, decisions)`，真正执行仍走 `/atp apply` 命令链路
- 工作区路径取自引擎的 `agents` + `workingDirectory` 服务（按 sessionId 解析）
- `scripts/check-dshgo.mjs` 覆盖到面板按钮：10/10 通过（桥接自己的校验器）

### 1.35.1

- 修 dsh-go 插件：所有按钮**点了没反应** —— 桥接把 `command` 校验成「命令名 + 独立参数」
  （`name` 必须匹配 `^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$`），我们写成了整串 `'atp install'`，
  效果被静默丢弃。改为 `{ command: { name: 'atp', args: 'install' } }`
- 新增 `scripts/check-dshgo.mjs`（`npm run check:dshgo`）：调用桥接自己的校验器，
  跑遍每个 handler 与面板按钮，任何 violation 即失败——防止再次出现"点了没反应"

### 1.35.0

- 新增 `dsh-go/`：给 **dsh-go 手机 App 原生界面**的插件（App 插件桥，不是 Cordis bundle）
  - 输入框上方「协作规程」胶囊 → 原生面板
  - 面板按钮直接执行 `/atp install`、`/atp install force`、`/atp core`、`/atp paths`，或复制命令
  - 浏览器半身只在 Web / 桌面端加载，手机原生界面靠这一份补齐；动作都落到同一套 `/atp` 命令

### 1.34.x

- 1.34.1 架构图改用 jsDelivr 绝对地址（npm 不解析相对路径；raw.githubusercontent 国内不可达）
- 1.34.0 只读状态路由补上 DSH 准入校验（市场维护者在条目里披露的漏洞）：
  前缀路由抢在 `connection` 准入检查之前执行，同机任意网页可调用。
  新增 `lib/trust.js`：宿主 `admit` / 旧版 `requestRejection`，无服务时结构复刻（loopback Host、拒绝跨站、Origin/Referer 同源），
  宿主异常 503 不跳过认证；只接受 GET。测试 H6b–H6e 共 9 项

### 1.33.0

- 新增 `scripts/smoke-install.mjs`：在全新 `DSH_HOME` 里走真实 `dsh plugin add`，7 项检查
- `npm publish` 前自动自检（`prepublishOnly`），不通过不发布
- 修：`npm publish` 的 `--dry-run` 经 `npm_config_*` 传给嵌套 `npm pack` 导致不产出 tarball

### 1.32.3

- 修：`cordis.patch.yml` 注释过期（仍写「不写任何文件」、命令列表缺 `install` / `apply`）

### 1.32.2

- 新增 `engines.dsh: ">=0.2.2-rc.1 <0.3.0-0"`。此前只有 `engines.node`，DSH 的兼容校验因此返回空 —— 任何版本都被视为兼容

### 1.32.1

- 修 README 过期表述：标题「只读命令，零写入」与 `/atp install` 矛盾；面板 `max-height` 数值；已取消的「应用」按钮
- 版本段拆分为「插件包 / 规程文档」两套号

### 1.32.0

- 冲突检测改为**内容比对**：内容相同视为已安装（重复安装此前永远失败）
- 编号漂移保护：`/atp apply` 接受 `count=N`，清单变化时拒绝执行
- 改名语义与校验修正：整份改名、拒绝 `.`/`..`、支持引号包裹的空格名、同名目标拒绝、失败回滚
- 客户端：出错后恢复清单可重试；安装失败不再静默；识别「本插件旧版」来源

### 1.31.x

- 1.31.2 操作按钮改极简文字（去掉边框灰块）
- 1.31.1 浏览器半身全部改用内联样式；菜单竖排；冲突面板限高 `min(42vh,340px)` 可滚动；行压成一行只显示文件名
- 1.31.0 chip 改为下拉菜单（安装 / 覆盖式安装 / 检查冲突 / 复制命令）；冲突面板逐项点击即消失

### 1.30.x

- 1.30.2 修 `remote` 注入报错（`cannot get property "remote" without inject`）；chip 复刻原生样式并左对齐
- 1.30.1 chip→弹窗链路测试（H9–H11）
- 1.30.0 首页 chip 行入口（`conversation.hero.options`）

### 1.29.0

- 面板内一键安装：无冲突直接装，有冲突直接弹窗；打开面板检测到冲突时自动弹一次

### 1.28.0

- 冲突处理弹窗（`shell.overlay`）：逐项 覆盖 / 备份 / 改名，应用时执行一条 `/atp apply`（与手动输入等价、有审计）

### 1.27.0

- 浏览器半身 Step 1：`settings.section` 只读面板（状态 + 冲突清单 + 复制建议命令）
- 只读状态接口 `GET /api/agent-team-playbook/status`

### 1.26.0

- `/atp apply`：对冲突逐项决定（覆盖 / 备份 / 改名）
- `installAtomic` 支持逐条备份

### 1.25.0

- `/atp install`、`/atp install force`
- 安装逻辑抽成 `lib/install.js`（CLI 与命令共用一份实现）
- 工作区安全：拿不到 `workingDirectory` 时拒绝安装，不回退 `process.cwd()`

### 1.24.0 及更早

- 1.23–1.24：原子安装器（暂存 → 提交 → 失败回滚）、`/atp` 命令、`init` 系列 CLI、冲突逐项询问与改名引用同步
- 1.22 及更早见 [Releases](https://github.com/ChongCyrus/agent-team-playbook/releases) 与 git 历史

## 规程文档（`AGENTS.md` 核心）

- v1.22：CI 改为异步触发（S3 产出即可跑），S4 审计与 S5-A 可重叠
- v1.21：S5 的 CI/CD 门禁与真机验证改为**可并行**（判定 AND + 版本锚定）
- v1.20：术语回改为「必要的完善与防御性」；速查卡补评审四问与 CI 门禁检查项
- v1.19：S2 评审改为四问（加完整性）；S5 改为「CI/CD 门禁 → 真机验证」
- v1.18：内容审查修正 + 架构图重构（三栏对齐、回流说明色块化、字体显式化）
- v1.17：新增架构图；档位表补"修复型最小调查"；任务书模板增「根因」段；修正 09 表述歧义
- v1.15：S1 改为「调查与策划」（修复型先查根因再策划）；S0 按任务类型区分产出；S4 问题分级与回流三约束；任务板增回流子条目
- v1.13：目的实现增加「合理性」（目的本身 + 用户真实体验两视角）
- v1.12：经验落地机制；新增 `docs/workflow/practices/` 经验库
- v1.9：审计强调「全面系统 + 追根因」；「目的实现」扩为优越/健壮/完整/必要完善/用户视角/需求补全
- v1.7：拆分为「常驻核心 + 9 分册」
- 完整历史见 `docs/workflow/rules/09-环境适配与变更记录.md`
