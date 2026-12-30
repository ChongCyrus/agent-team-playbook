# Changelog

本仓库有两套版本号：**插件包**（npm，`package.json`）与**规程文档**（`AGENTS.md` 核心，`vX.Y`）。分别记录。

## 插件包

### 1.52.17

**中文**

- 新增真实上下文结构 E2E 审计（`scripts/e2e-context-structure.mjs`，`npm run e2e:context`）：抓取模型实际收到的请求，核对 system/user 角色、顺序与内容；覆盖 system/user/off 切换、多轮、中途改配置与改核心文件、提醒与用户消息同一次请求、`systemOrder` / `injectContent` / `injectMaxBytes`，以及 DeepSeek 路由的 in-history system 更新行为
- 修正 system 模式的注入帧文案：不再套 user 侧 `<system-reminder>`、改为「系统级常驻指令」帧头，避免模型把系统提示词里的规程误读成低优先级用户提醒；user 模式保持原帧与冲突顺序；注入缓存键补上注入角色
- 规程文档更新（核心 v1.91）：补充「涉及上下文组装 / 注入 / 提醒 / 工具暴露的改动必须抓实际请求审计」的规则；新增一条可复用的上下文审计经验并在核心索引登记入口
- 核心字符数约 16.5k（上限 25k）

**English**

- Added a real context-structure E2E audit (`scripts/e2e-context-structure.mjs`, `npm run e2e:context`): captures the requests the model actually receives and checks system/user roles, order, and content; covers system/user/off switching, multi-turn history, mid-session config and core-file edits, reminders shipping in the same request as the user message, `systemOrder` / `injectContent` / `injectMaxBytes`, and the DeepSeek route's in-history system updates
- Fixed the system-mode injection frame: no longer wrapped in a user-side `<system-reminder>`, now headed as a system-level instruction so the model does not misread the playbook as a low-priority user reminder; user mode keeps the original frame and precedence wording; injection cache key now includes the injection mode
- Protocol docs updated (core v1.91): added a rule requiring audits of the requests the model actually receives whenever context assembly / injection / reminders / tool exposure changes; added a reusable context-audit practice entry and indexed it in the core
- Core text is about 16.5k characters (limit 25k)

### 1.52.16

**中文**

- 新增「宏观设计审计 → 反馈沉淀 → 优化打磨」可选环节与技能 `/playbook-audit-refine`（命令 `/atp audit-refine`）：先审计诊断、沉淀反馈与优化方向，经用户决策后再优化实现
- 完善规程：功能类需求要把宏观机制 / 架构 / 设计细化到后续只需考虑如何用代码实现，初始需求不能决定的宏观决策先与用户沟通；审计扩展为单 / 多 agents 针对性、相关性、由粗到细全面诊断并沉淀反馈；总纲扩展为方案 / 策划与工作流的自我进化；平时主动寻找并复用已沉淀经验，新沉淀登记到索引
- 修复条件触发提醒（定期重读、指令文件改动同步、user 模式注入）延后到下一步或下一轮才送达的问题：现在与用户消息同一次请求送达
- 核心字符数约 16.4k（上限 25k）

**English**

- Added optional stage “macro-design audit → feedback capture → refine” and skill `/playbook-audit-refine` (command `/atp audit-refine`): audit and diagnose, capture feedback and improvement directions, then optimize only after the user decides
- Refined the protocol: feature requests must detail macro mechanisms / architecture / design until only implementation remains, and macro decisions not determined by the initial request are confirmed with the user first; audits now cover all involved mechanisms from coarse to fine with a single or multiple agents and capture feedback; self-evolution now covers both plans and workflows; proactively find and reuse recorded experience and register new entries in the index
- Fixed condition-triggered reminders (periodic re-read, instruction-file change sync, user-mode injection) arriving a step or a turn late: they now ship in the same request as the user message
- Core text is about 16.4k characters (limit 25k)

### 1.52.15

**中文**

- 规程文档更新（核心 v1.89）与架构图更新：
  - 架构图中英新增四项：**方案/策划的自我进化**、**`blueprints/` 实现蓝图**、**持续迭代打磨与竞技场/对抗式模式**（可选附加环节）、触发入口（`/atp polish`、`/atp arena`、技能 `/playbook-polish`、`/playbook-arena`）
  - 修正版式（可选环节横条拉通、英文分隔符），重新渲染展示图并更新 README 架构图标签为 `playbook-v1.89`
- 仅文档与图片更新，无运行时行为变更

**English**

- Rule documentation update (core v1.89) and architecture diagram update:
  - Added four items to the Chinese and English architecture diagrams: plan/design self-evolution, `blueprints/` implementation blueprint, continuous polishing and arena/adversarial mode (optional extra stages), and trigger entries (`/atp polish`, `/atp arena`, skills `/playbook-polish`, `/playbook-arena`)
  - Fixed layout (full-width optional-stages strip, English separator), re-rendered the showcase images and updated the README diagram tag to `playbook-v1.89`
- Documentation and image updates only; no runtime behavior change

### 1.52.14

**中文**

- 实现蓝图条款按用户原文修正为：至少含「总目标的完整内容与验收标准，所策划的总目标的实现流程（按实际反馈/认知/调查由粗到细构建、细化、调整、变更，始终以当下最优策划为准），各阶段/节点的 完成情况、进度、未来安排、负责人变更历史、主要文件产出、接手与完成时间 等」
- 据此审查并修订蓝图模板：改为「每个阶段/节点逐项列齐 完成情况、进度、未来安排、负责人变更历史、主要文件产出、接手时间、完成时间」，并补充「必检清单」；规则文档同步
- 仅文档更新，无运行时行为变更

**English**

- Blueprint clause corrected to the user's exact wording: at least the goal content and acceptance criteria, the planned implementation flow of the goal (refined/adjusted as feedback, cognition and investigation evolve, always current-best), and each stage/node's completion status, progress, future plan, owner change history, main file outputs, start time and completion time
- Blueprint template revised accordingly: per-node required fields plus a checklist; rule documents synced
- Documentation only; no runtime behavior change

### 1.52.13

**中文**

- 核心规程措辞修正：实现蓝图要求中的「策划的实现流程」改为「所策划的总目标的实现流程」（相关规则文档已同步）
- 仅文档措辞修正，无运行时行为变更

**English**

- Wording fix in the core blueprint requirement: "planned implementation flow" → "the implementation flow of the planned overall goal" (also synced in the related rule document)
- Documentation wording only; no runtime behavior change

### 1.52.12

**中文**

- 规程文档更新（核心 v1.88）：
  - 补齐进度/负责人定时更新机制（进度看板规则）：每轮结束前、时间盒到点/关键节点/阶段切换、阻塞或反馈变化时、交班/中断/负责人变更时；更新进度、当前情况、未来安排、负责人（含变更历史）、断点与证据
  - 补齐「任务/条目不可行」时的舍弃与回上游重新策划机制：登记不可行原因/证据/原进度 → 标「舍弃」→ 回上游任务重新针对性策划可行方案 → 重新调度并改排下游
  - 总纲新增「方案/策划的自我进化」：以实践、实际调查获取认知或反馈，以认知构建/修改当下最优方案/策划，再以实践/调查扩充认知
  - 新增「实现蓝图」：Lead 为每个独立大目标维护 `blueprints/<id>-<slug>.md`（当下最优实现流程、节点进度、未来安排、负责人变更史、产出文件、变更记录等），并定期/适时细化调整
  - 核心 §5 硬条款、§7 产物落点、§8 索引、`01`/`03`/`05`/`09`/`decisions` 同步；新增蓝图模板
- 仅规程文档更新，无运行时行为变更

**English**

- Rule documentation update (core v1.88):
  - Adds periodic progress/owner updates (task board §5.3): before each round ends, at time-box/key-node/stage transitions, on blockers or feedback changes, and on handover/resume/owner changes; updates progress, current situation, next steps, owner with change history, breakpoints and evidence
  - Adds the infeasible-task handling: record reason/evidence/progress → mark abandoned → return to the upstream task to replan a feasible approach → reschedule and update downstream tasks
  - Adds "plan/design self-evolution" to the charter: gain cognition/feedback through practice and investigation, build/modify the current best plan, then expand cognition through practicing and investigating the plan
  - Adds "implementation blueprints": the Lead keeps `blueprints/<id>-<slug>.md` per independent large goal (current best flow, node progress, next steps, owner change history, outputs, change log), refined/adjusted periodically and as needed
  - Synchronized core §5/§7/§8, `01`/`03`/`05`/`09`/`decisions`; new blueprint template
- Documentation update only; no runtime behavior change

### 1.52.11

**中文**

- 规程文档更新（核心 v1.87）：新增「附加环节与可选模式」文档（extras）：
  - **持续迭代打磨**：实际感受用户体验、对抗性检查完成质量，可雇佣「用户组」lanes 多 agents 模拟真实使用流程，系统全面收集负面反馈/优化方向（合理性、无遗漏、信息实质合理、无 bug、视觉审美、效率/等待、操作便利性等），每轮一次性全部检查后统一优化迭代，直至用户指定的退出条件（如打磨次数上限）
  - **竞技场与对抗式模式**：多次竞技场式/对抗式组合择优，输出最优方案/决策与各方面得分/排名；按任务重要性决定，首次架构/技术栈等重大任务强制采取
  - 用户明确指定（如说迭代/优化/打磨）时，Lead 自动调度相应附加环节进流水线
- 新增命令与技能：`/atp polish`、`/atp arena`，以及可直接调用的技能 `/playbook-polish`、`/playbook-arena`
- 同步核心 §8 索引、`03` 引用、`09`/`decisions`；仅文档与命令/技能，无已有功能行为变更

**English**

- Rule documentation update (core v1.87): adds the extras document (optional extra stages and modes):
  - Continuous polishing: real UX feel and adversarial quality checks, possibly with multiple "user lane" agents simulating a real flow, systematically collecting negative feedback/directions (reasonableness, completeness, substantive info, bugs, visual aesthetics, efficiency/waiting, convenience), doing a full pass then optimizing once per round until the user-specified exit condition
  - Arena / adversarial mode: multiple arena rounds combining and selecting the best, outputting best option(s) with scores/rankings; intensity by task importance, mandatory for first architecture/tech-stack decisions
  - When the user explicitly asks (e.g. says iterate/optimize/polish), the Lead automatically schedules the matching extra stage into the pipeline
- New commands and skills: `/atp polish`, `/atp arena`, plus directly invocable `/playbook-polish` and `/playbook-arena`
- Synchronized core §8 index, `03`, `09`/`decisions`; docs, commands and skills only

### 1.52.10

**中文**

- 规程文档更新（核心 v1.86）：在核心原文加入「已知 AI 负面反馈警示」：
  - 现象1：AI 缺少对反馈的觉察力、主动性、自我调控与「审美/导向」偏好，平时工作/检验成果时未像人那样敏感自觉
  - 现象2：AI 总是存在发现不了的问题，缺少极其严格完整、符合真实使用者完整流程的真实端到端测试，尤其缺少对端到端各状态结果/现象/反馈的获取与合理性分析
  - 同步总纲细则、真实 E2E 覆盖要求（流水线验证阶段）、反模式、变更记录与决策记录
- 仅规程文档更新，无运行时行为变更

**English**

- Rule documentation update (core v1.86): adds the known AI negative-feedback warning verbatim: (1) insufficient feedback sensitivity/proactivity/self-regulation and aesthetic preference; (2) missed problems due to lacking strict, complete, real-user-flow E2E tests and state/feedback reasonableness checks
- Synchronized charter details, E2E coverage requirement, anti-patterns, changelog and decisions
- Documentation update only; no runtime behavior change

### 1.52.9

**中文**

- 规程文档更新（核心 v1.85）：
  - **新增「许愿式编程的细化」（§2.7）**：需求不够完善完整时，Lead 在初始分析、策划/设计或后续实施/设计时引导式提问、引导用户一点点想/决策，做进一步/适度/深度/深层次细化、完善完整化、优化改进、构建（集中在宏观设计与架构层面）；用户表述含糊/不知道怎么表达/缺乏概念时同样用引导式提问让用户真正表达/决策需求；用语要使用者能理解，特殊概念给宏观使用层面的解释/对应
  - **名称的约定**：平时多约定与用户交流的宏观设计对象用语/名称，单独记入名称约定文档（glossary）；使用者可能不知道的概念先给定义表述
  - 同步核心 §7 产物/§8 索引、流水线、协作细则、用户交互 §7.1/§7.2、反模式、变更记录与决策记录；核心硬规则由六条变七条
- 仅规程文档更新，无运行时行为变更

**English**

- Rule documentation update (core v1.85):
  - Adds "wishful-programming refinement" (§2.7): when requirements are incomplete, the Lead guides the user with targeted questions to think/decide, refining, completing, improving and building at the macro-design and architecture level; when the user is vague or lacks concepts, guide them to express/decide their needs; use user-understandable language and explain special concepts at a macro-usage level
  - Naming conventions: agree on macro-design object terms with the user and keep them in `glossary`; define unfamiliar concepts before using them
  - Synchronized core §7/§8, pipeline, collaboration, user interaction §7.1/§7.2, anti-patterns, changelog and decisions; core rules from six to seven
- Documentation update only; no runtime behavior change

### 1.52.8

**中文**

- 规程文档更新（核心 v1.84）：
  - **额外追求：代价小、副作用小、可行性高、稳定性高**。平时多考虑当前方案 / 机制 / 实现可能的副作用与代价并评估——这本身就是获取负面反馈的一种方式，然后调整、优化、改进；是策划阶段的重要衡量优劣指标
  - **提问路由**：主代理（Lead）想提问用户时通过调用提问工具（如 `ask_user_question`）实现；协作者通过传话给 Lead 间接向用户提问，不直接发问
  - 同步总纲细则、流水线策划阶段、协作细则、用户交互、反模式、变更记录与决策记录
- 仅规程文档更新，无运行时行为变更

**English**

- Rule documentation update (core v1.84):
  - Extra pursuit: low cost, low side effects, high feasibility, high stability. Think about and evaluate possible side effects/costs of the current approach/mechanism/implementation — a way to obtain negative feedback — then adjust/optimize/improve; an important quality metric in the planning stage
  - Question routing: the Lead asks the user via the question tool (e.g. `ask_user_question`); collaborators pass the question to the Lead to ask indirectly
  - Synchronized charter details, pipeline planning, collaboration, user interaction, anti-patterns, changelog and decisions
- Documentation update only; no runtime behavior change

### 1.52.7

**中文**

- 规程文档更新（核心 v1.83）：
  - **技术栈、架构的设计/选择是核心中的核心**：设计/选择时确保「目的实现」各方面高质量实现，尤其优越性、可维护性，确保架构足够优越、可维护性足够强
  - **设计/实现自带极度严密、防御性、可维护性、可诊断性**：减少日后出 bug 的可能与牵连大小；利于系统排查所有潜在问题；调试时可直接、系统地接收所有可能牵连的反馈信息（含判断执行逻辑、细节、内容是否合理/符合设计预期/需求的信息），从而全面定位根因并一次性彻底修复，减少漏网之鱼
  - **负面反馈同类扩大与后验负面反馈**：负面反馈也需尝试/考虑同类扩大，发现更多更一般的同类反馈及牵连反馈；后续所发现的或用户指出的之前轮没做好/没完成好、没审查出的问题、发现的不足，也算负面反馈
  - **主动寻找反馈**：每轮 / 适合时候主动寻找/发现各种可能反馈，确保最高质量最优地实现目标
  - 同步相关规则文档（总纲细则、流水线、交互、反模式、变更记录与决策记录）；核心实际字符数声明更新为约 13.4k
- 仅规程文档更新，无运行时行为变更

**English**

- Rule documentation update (core v1.83):
  - Tech stack and architecture choices are the core of the core: ensure purpose realization qualities, especially superiority and maintainability
  - Design/implementation carries strictness, defensiveness, maintainability, diagnosability: fewer bugs and blast radius; system-wide debugging feedback to locate root causes and fix in one pass
  - Negative feedback expands to similar/generalized cases; post-hoc issues (things missed in earlier rounds, found later or pointed out by the user) count as negative feedback
  - Proactively seek feedback each round / at suitable times
  - Synchronized the related rule documents (charter details, pipeline, interaction, anti-patterns, changelog and decisions); core size declaration updated to ~13.4k chars
- Documentation update only; no runtime behavior change

### 1.52.6

**中文**

- 规程文档更新（核心 v1.81）：新增「需求对齐（先确认再实施）」硬底线——用户需求中任何不清楚、不确定、有歧义的地方，或原始需求未涵盖、实施 / 设计过程中遇到的宏观机制层面需要决策的地方，以及推荐、值得或有必要补充 / 完善 / 改进的地方，都要先主动询问用户再决策，不擅自作主；先完整阐述自己的理解（含拟补充 / 拟决策 / 对需求的完整理解 的内容）并逐项询问确认，确认无误后再实施
- 相关表述与编号同步：核心 §2 硬底线由五条变为六条，层级关系说明、`01`、`03` 目标与验收环节、`07`、`08`、`09`、`decisions` 同步
- 仅规程文档更新，无运行时行为变更

**English**

- Rule documentation update (core v1.81): added the requirement-alignment floor — unclear/uncertain/ambiguous user needs, macro-mechanism decisions not covered by the original request, and recommended/valuable/necessary additions or improvements must be raised with the user first; explain your full understanding (including proposed additions/decisions) and confirm item by item before implementing
- Related wording and numbering synchronized: the core §2 floors changed from five to six, with the layer explanation, `01`, `03` target/acceptance section, `07`, `08`, `09`, and `decisions` aligned
- Documentation update only; no runtime behavior change

### 1.52.5

**中文**

- 规程文档澄清（核心 v1.80）：
  - 开头的总方法改为**持续自反馈进化闭环**：「取反馈 → 分类 → 先策划 → 执行 → 固化」贯穿工作过程，列出典型触发时机（工作中发现反馈，尤其强障碍负面反馈；用户主动反馈；值得主动取反馈以优化工作流/安排/质量/效率；每轮结束前）
  - 明确层级关系：§2 的五条硬底线规则是**不可裁的最低质量条件**，不是 §3 的摘要；§3 是默认的“接事与定安排”机制（可调但不能裁底线）；流水线各阶段是按安排展开的默认流程；细节分散在各细则文档
  - 新增层级关系记忆图；`01` 补触发时机，`03` 新增 §3.0 读法，§8 索引补入口，`09`/`decisions` 记录
- 仅文档澄清，无运行时行为变更

**English**

- Clarified the set of rules in core v1.80:
  - The §2 preamble now describes the continuous self-feedback loop (feedback → classify → plan → execute → codify) with concrete trigger moments (workplace discoveries, especially high-obstacle negative feedback; user-provided feedback; proactive feedback for improving workflow/plan/quality/efficiency; end of each round)
  - Made the layer relationship explicit: the five §2 rules are non-negotiable quality floors (not a summary of §3); §3 is the default intake/scheduling mechanism (adaptable but cannot cut the floors); the pipeline stages are the default task flow within an arrangement; details live across the volumes
  - Added a memory diagram, expanded §1.5 triggers, added `03` §3.0 reading guide, and linked it from §8
- Documentation clarification only; no runtime behavior change

### 1.52.4

**中文**

- 修复 dsh-go 原生面板在**新会话尚未发送第一条消息**时的行为：
  - 此时还没有 agent/会话工作区，安装动作返回的 `/atp install` 命令会被丢弃，安装实际上没有发生；新装默认 `system` 也就没有种下
  - 现在没有工作区时，安装 / 覆盖安装 / 读取核心 / 文档路径会改成把对应 `/atp` 命令**放进输入框**并提示发送，不再静默失败
  - 参数面板在没有工作区时明确提示「当前还没有会话消息…新装工作区安装后默认 system」，不再让人误以为当前工作区默认就是 off
  - `workingDirOf` 增加从 live session header 的 `cwd` 兜底解析
- `/atp paths` 明确区分「插件包内置只读源」与「当前工作区」，并显示工作区是否检测到安装，避免把插件包路径误认为安装位置
- **默认注入方式统一为 system**：新装/未设置过的工作区默认 system；旧版已装但从未保存过参数的工作区首次读取时惰性锁定 `injectMode=off`（只锁这个参数，保留旧行为；恢复默认后按新默认 system），未装规程的工作区不受影响
- 修复 system 布局刚安装后将核心首行文件名差异（`AGENTS.md` ↔ `AGENTS.playbook.md`）误报为「同名冲突」
- Web 参数设置标题不再换行
- Web 版不受影响（指工作区解析）：Web 在前端已有选中的工作区，第一条消息之前也能正确确定工作区
- 测试：新增 dsh-go 无会话回归与默认迁移用例；全套单测通过

**English**

- Fixes the dsh-go native panels before the first message in a new conversation:
  - With no agent/session workspace yet, the install action returned `/atp install` which was dropped, so the install did not happen (and the new-install `system` default was never seeded)
  - Without a workspace, Install / Overwrite / Core / Paths now insert the corresponding `/atp` command into the input with a prompt instead of failing silently
  - The settings panel now clearly says there is no conversation yet and that newly installed workspaces default to system, instead of showing built-in defaults without context
  - `workingDirOf` falls back to a live session header `cwd` when available
- `/atp paths` now separates the read-only plugin package source from the current workspace and reports whether the workspace has an installation
- **Default injection mode is now system**: new and never-configured workspaces default to system; legacy installed workspaces without any saved override are lazily pinned to `injectMode=off` on first read (only that key; their old behavior is preserved; reset then uses the new default system); workspaces without the playbook are unaffected
- Fixes the false same-name conflict after a system-layout install caused only by the core title filename difference (`AGENTS.md` ↔ `AGENTS.playbook.md`)
- The Web settings heading no longer wraps
- Web workspace resolution is unaffected: the Web client already has a selected workspace before the first message
- Tests: new dsh-go no-session regression and default-migration tests; full unit suite passes

### 1.52.3

**中文**

- **适配 DSH 0.3.0（含 0.3.0-rc.1 / 0.3.0-rc.2）**：
  - `engines.dsh` 从 `>=0.2.2-rc.1 <0.3.0-0` 放宽为 `>=0.2.2-rc.1 <0.4.0-0`，插件不再被 DSH 0.3.0 判定为 `incompatible-version` 而拒绝加载
  - 修复 DSH 0.3.0（Cordis 4）下 Web 面板接口全部 503 `admission unavailable` 的真实不兼容：调用 `connection.admit()` 需要从注入了 `connection.authentication` 的 scope 取 connection，否则 Cordis 报 `cannot get property "connection.authentication" without inject`
- 验证：在 DSH 0.3.0-rc.1 与 0.3.0-rc.2 上重跑全部真实 E2E（注入、指令同步、Web 面板 API、技能注入、多轮会话 system→user→off→system）全部通过；浏览器实测 Web 面板入口可打开；查阅 0.3.0-rc.2 的 upgrade guide 仅有 CUA 相关改动，不涉及本插件使用的接口
- 这是对 DSH 0.3.0 的兼容修复，不改变规程本身

**English**

- **DSH 0.3.0 support (including 0.3.0-rc.1 / 0.3.0-rc.2)**:
  - `engines.dsh` widened from `>=0.2.2-rc.1 <0.3.0-0` to `>=0.2.2-rc.1 <0.4.0-0`, so DSH 0.3.0 no longer refuses the plugin with `incompatible-version`
  - Fixes a real DSH 0.3.0 (Cordis 4) incompatibility where the Web panel API returned 503 `admission unavailable`: `connection.admit()` must be called from a scope that injected `connection.authentication`, otherwise Cordis throws `cannot get property "connection.authentication" without inject`
- Verified: the full real E2E suite (injection, instruction sync, Web panel API, skill injection, and a multi-turn system→user→off→system session) passes on both DSH 0.3.0-rc.1 and 0.3.0-rc.2; the Web panel entry was opened in a real browser; the 0.3.0-rc.2 upgrade guide only adds CUA-related changes, none touching this plugin's surfaces
- Compatibility fix for DSH 0.3.0; the protocol itself is unchanged

### 1.52.2

**中文**

- 核心 §9（维护）补充「首行标题是识别签名」的注意事项：可改版本号、在文件名后加说明文字，但不要删改「（常驻核心」或整体换标题，否则插件无法把该文件识别为本规程核心（安装走冲突流程、模式切换不能自动改名、system 注入回退插件包核心）
- 纯规程文档改动，无插件行为变化

**English**

- Core §9 (Maintenance) now states that the first-line title is the recognition signature: you may change the version number or add text after the filename, but do not remove/alter "（常驻核心" or replace the whole title — otherwise the plugin no longer recognises the file as this playbook's core (install goes through the conflict flow, mode switching cannot auto-rename, system injection falls back to the packaged core)
- Documentation-only change; no plugin behaviour change

### 1.52.1

**中文**

- **首行签名容错**：用户可修改首行版本号、在文件名后加自定义说明文字；只要首行仍包含「（常驻核心」就会识别为本规程核心，不受影响
- 如果改掉/删除「（常驻核心」或把标题整个换掉：核心识别失效——安装时会当作用户文件走冲突流程、模式切换无法自动改名、system 注入会回退到插件包核心（不会崩，但你的自定义内容不会按核心注入）
- 纯识别逻辑加固，无其它行为变化

**English**

- **Tolerant first-line signature**: users may change the version number or add custom text after the filename; as long as the first line still contains "（常驻核心" it is recognised as this playbook's core
- If "（常驻核心" is removed or the whole title is replaced, core recognition fails: install treats it as a user file (conflict flow), mode switching cannot auto-rename, and system injection falls back to the packaged core (no crash, but your edited content is not injected as the core)
- Recognition hardening only; no other behaviour change

### 1.52.0

**中文**

- **核心首行标题跟随实际文件名**：system 布局时首行为 `# AGENTS.playbook.md（常驻核心 · …）`，非 system 时为 `# AGENTS.md（常驻核心 · …）`；安装、切换模式、自动改名/还原时都会同步改写
- 核心识别签名兼容两种标题：已装旧副本（首行仍是 AGENTS.md）仍能正常识别、迁移、切换
- 纯文件内容一致性修复，无其它行为变化

**English**

- **The core's first-line title now follows the actual filename**: in system layout it reads `# AGENTS.playbook.md（常驻核心 · …）`; in non-system mode `# AGENTS.md（常驻核心 · …）`. Install, mode switches and automatic rename/restore all rewrite it
- Signature detection accepts both titles, so previously installed copies (first line still `AGENTS.md`) are still recognised, migrated and switched normally
- File-content consistency fix only; no other behaviour change

### 1.51.2

**中文**

- dsh-go 参数面板的摘要改为明确标注「已保存的生效值（修改后需点保存并生效才会更新）」，避免改了下拉框但还没保存时误以为摘要已同步

**English**

- The dsh-go settings summary is now labelled "saved effective values (updated after you press Save)", so changing a control without saving no longer looks like the summary already updated

### 1.51.1

**中文**

- dsh-go 原生面板的模式切换冲突 UI 补上**自定义改名输入**：冲突时显示「覆盖 / 备份」，以及一个可填新文件名的「改名（改用户自己的文件）」表单；提交后处理冲突并自动重试保存
- 纯面板交互补全，无其他行为变化

**English**

- The dsh-go native panel's mode-switch conflict UI now supports a **custom rename input**: on conflict it shows "overwrite / back up" plus a rename form where you can type the new filename; submitting resolves the conflict and retries the save automatically
- Panel interaction completion only; no other behaviour change

### 1.51.0

**中文**

- **新装默认 system（方案 B）**：全新安装写 `AGENTS.playbook.md` + 布局标记，并为该工作区种下 `injectMode=system`；**已有工作区升级保持原样**，不会自动改名或改变注入方式
- 安装、冲突扫描、已安装判定都同时支持 `AGENTS.md` 与 `AGENTS.playbook.md`；`/atp install` 会把旧布局的本规程 `AGENTS.md` 迁移到布局核心；已显式设为 off 的工作区仍按 AGENTS.md 安装
- **切换模式先查冲突**：目标核心文件名已被占用时不保存参数，接口返回冲突；Web 与 dsh-go 面板都提供「覆盖 / 备份 / 改名（改用户自己的文件）」三选一，处理后自动重试保存；备份统一加 `.bak-时间`
- 新装后可用 `/atp config` 查看来源与布局；旧工作区可手动 `/atp system on` 迁移

**English**

- **New installs default to system (plan B)**: fresh installs write `AGENTS.playbook.md` plus the layout marker and seed that workspace with `injectMode=system`; **existing workspaces are untouched on upgrade** (no automatic renames or mode changes)
- Installer, conflict scan and installed detection support both `AGENTS.md` and `AGENTS.playbook.md`; `/atp install` migrates a legacy playbook `AGENTS.md` to the layout core; workspaces explicitly set to off still install as `AGENTS.md`
- **Mode switching checks conflicts first**: when the target core filename is occupied, parameters are not saved and the API returns a conflict; both Web and dsh-go panels offer "overwrite / back up / rename (the user's own file)", then retry the save; backups use `.bak-<time>`
- `/atp config` shows source and layout after installing; legacy workspaces can migrate manually with `/atp system on`

### 1.50.1

**中文**

- 按用户原文修正“中途新增任务不打断当前任务”的表述：改为“除非用户强制立即做，否则：…”，并明确可先派发的是**非阻塞、非依赖**的准备/调查/策划/方案/实现
- 纯规程文档改动，无插件行为变化

**English**

- Reworded the “mid-conversation tasks do not interrupt current work” rule to the user's exact phrasing: “unless the user insists on immediate action: …”, and clarified that the dispatched preparation/research/planning/solution/implementation must be **non-blocking and non-dependent**
- Documentation-only change; no plugin behaviour change

### 1.50.0

**中文**

- 规程新增规则：**用户中途新增的要求/需求/任务不打断当前工作**。除非用户强制立即做，否则先按规程登记任务并由调度安排顺序与进入时机；合适且有空闲成员时，可先做不阻塞的准备/调查/策划/方案/实现（尤其可并行、可独立完成的），然后继续手头的工作
- 纯规程文档改动，无插件行为变化

**English**

- New protocol rule: **mid-conversation requirements/tasks do not interrupt the current work**. Unless the user insists on doing it immediately, first register the task and let the scheduler arrange order and entry timing; when suitable and a team member is free, do non-blocking preparation/research/planning/solution/implementation (especially parallelizable, independent parts), then resume the current work
- Documentation-only change; no plugin behaviour change

### 1.49.3

**中文**

- **B（同步提醒）加合并与限流，避免短时间大量修改刷屏**：同一轮最多提醒一次；本轮后续改动不再逐条提醒，而是合并到下一轮提醒一次；如果原生加载器本步已经刷新过指令（通常是 fs 工具改的），本插件不再重复提醒
- 文件变化检测从 mtime+size 改为**内容哈希**：同一毫秒内等长修改也能识别，避免漏报
- 实测确认：原生加载器在每步开始时也会检测已有指令文件的变化并自行刷新；此时 B 不重复提醒，只在它未刷新时兜底
- 纯提醒策略调整，不改变 A 规则与 system 模式行为

**English**

- **B (sync reminder) now coalesces and rate-limits to avoid spam during rapid edits**: at most one notice per turn; later changes in the same turn are held and merged into the next turn's single notice; if the native loader already refreshed instructions this step (usually an fs-tool edit), the plugin does not add its own reminder
- Change detection now uses a **content hash** instead of mtime+size, so same-size edits within the same millisecond are still detected
- Reminder policy only; the A rule and system-mode behaviour are unchanged

### 1.49.2

**中文**

- 新增真实 Web 面板 E2E 场景 `scripts/e2e-panel.mjs`（`npm run e2e:panel`）：起隔离 `dsh web`，用前端实际调用的面板 HTTP API 覆盖「读取状态 → 保存参数 → 切 system 自动改名 → 恢复默认自动还原 → 切回 off」，并校验面板资源里的关键按钮文案、确认不含「全局」字样
- `npm run e2e` 现在包含三个场景：注入最新核心、bash 改动后的同步提醒、面板开关/模式切换/保存还原

**English**

- Added a real Web panel E2E scenario `scripts/e2e-panel.mjs` (`npm run e2e:panel`): boots an isolated `dsh web` and drives the same panel HTTP API the UI calls, covering "read status → save params → switching to system auto-renames → reset auto-restores → back to off", and checks the panel assets for key button labels and the absence of "global" wording
- `npm run e2e` now includes three scenarios: latest-core injection, sync reminder after a bash change, and panel toggles / mode switching / save & restore

### 1.49.1

**中文**

- 回退 1.49.0 的一个越权改动：把“非纯文本改动发布前必须真实实测”误写进了核心规则与贡献指南。那是对当前 agent 的工作要求，不是项目规程内容；核心 §2 已恢复原状，贡献指南只保留 E2E 脚本作为可选开发工具
- 其余功能（A+B 同步、间隔文案修正、`npm run e2e` 脚本）不变

**English**

- Reverted an over-reach in 1.49.0: a working requirement for the current agent ("real E2E before release for non-text changes") had been written into the core rules and contributing guide. Core §2 is restored; the contributing guide keeps the E2E script only as an optional development tool
- Other features (A+B sync, interval wording fix, `npm run e2e`) are unchanged

### 1.49.0

**中文**

- **指令文件的“会话外改动”自动同步（B 方案）**：原生加载器是 touch-driven，用 bash/脚本/编辑器改了 `AGENTS.md`、`CLAUDE.md` 等文件后不会自动刷新。插件现在在每步开始前比较这些文件的 mtime/size：发现会话外改动就插一条很短的消息，提醒 agent 用 fs 工具 `read` 一次（读一行即可），读动作会触发原生同步。只在 `injectMode: off` 的已装规程工作区生效，同一处改动只提醒一次
- 规程文档同步新增规则（A 方案）：用非 fs 方式改完指令文件后必须 `read` 一次；system 模式不需要（本插件每次装配读最新核心）
- **修复“重读间隔设置后仍像默认 7”**：核心文案原来写死“每约 7 个回合”，现在改为“按当前生效的 `refreshIntervalTurns`（默认 7）”；提醒文案本身一直用生效值
- 新增可复用 E2E 脚本 `npm run e2e`（隔离 DSH + 模拟模型，抓真实请求），覆盖“注入最新核心”和“bash 改动后同步提醒”，便于发布前做针对性验证
- 无破坏性变化

**English**

- **Automatic sync reminder for out-of-band instruction changes (B)**: the native loader is touch-driven, so editing `AGENTS.md` / `CLAUDE.md` via bash, scripts or an editor does not refresh it. The plugin now compares those files' mtime/size before each step and, on an out-of-band change, injects a very short message asking the agent to `read` one of them once with an fs tool, which triggers the native sync. Only in installed workspaces with `injectMode: off`; one notice per change
- Added the matching rule (A): after changing instruction files outside fs tools, `read` once; system mode does not need it (this plugin reads the latest core on every assembly)
- **Fixed "interval still behaves like the default 7"**: the core text hard-coded "about every 7 turns"; it now refers to the effective `refreshIntervalTurns` (default 7). The reminder itself already used the effective value
- Added reusable E2E scripts under `npm run e2e` (isolated DSH + mock model, real request capture) covering "latest core injection" and "sync reminder after a bash change"
- No breaking change

### 1.48.1

**中文**

- 策划阶段要求补全：策划阶段在“按打磨标准设计”之外，明确要求**策划时就过一遍打磨阶段的五个问题**——可行性 / 合理性 / 完整性 / 可维护性 / 优越性（同样由粗到细）。方案在动手前就达到可评审质量，后续评审只做确认与补漏，减少后期才发现结构性缺陷而大幅返工
- 核心 §8 的策划/评审行同步提示；纯文档改动，无功能变化

**English**

- Planning now explicitly runs the five polish-stage questions up front: feasibility / reasonableness / completeness / maintainability / superiority (also coarse → fine). The plan reaches review quality before work starts, so the later review only confirms and fills gaps, reducing large rework when structural defects surface late
- Core §8 planning row synced; documentation only, no behaviour change

### 1.48.0

**中文**

- **system 注入改为读“工作区里的最新核心”**：优先 `AGENTS.playbook.md`（system 布局）或 `AGENTS.md`，读不到才回退插件包；按文件 mtime 缓存。这样工作区核心被**任何方式**（编辑器、脚本、bash）改动后，下一次装配就能注入最新内容
- 新增 `/atp config` 诊断：打印当前工作区、参数来源（覆盖/默认）、生效的 8 个参数与布局状态，专门排查“面板设置了但没生效”（最常见是保存到了别的工作区）
- 工作区路径归一：保存/读取统一 `path.resolve`，尾斜杠或相对写法不会再被存成另一个键
- 规程文档顶部新增**声明**：本文件及参考文档是插件 `dsh-agent-team-playbook` 的「规程文档」
- 核心新增**「省事不是优越」**原则：省时间/减阻力的优先级最低，必须建立在质量、稳定性、完成效果、方案优越性、工作流合理性达标的前提之上；策划阶段就按打磨/审计标准设计
- 文档：核心 v1.70、变更记录、流水线（策划阶段提前按打磨标准）、README/CONTRIBUTING 同步

**English**

- **System injection now reads the latest workspace core**: prefers `AGENTS.playbook.md` (system layout) or `AGENTS.md`, falling back to the packaged copy; cached by file mtime. After the workspace core is changed by **any** means (editor, script, bash), the next assembly injects the latest content
- Added `/atp config`: prints the current workspace, parameter source (override/default), the eight effective values and layout state, for diagnosing "saved but not taking effect" (most often saved into a different workspace)
- Workspace paths are normalized (`path.resolve`) so trailing slashes or relative spellings no longer create a different key
- The protocol document now declares at the top that it and its sub-documents are the "protocol documents" (规程文档) of the `dsh-agent-team-playbook` plugin
- New core principle **"convenience is not superiority"**: saving time / reducing friction ranks last and must be built on adequate quality, stability, completion, solution superiority and workflow soundness; planning already designs to polish/audit standards
- Docs: core v1.70, 09, pipeline (planning designs to polish standards), README/CONTRIBUTING synced

### 1.47.2

**中文**

- **system 布局改为“保存即自动切换”**：在参数面板把注入方式切到 `system` 并保存时，自动把工作区核心改名为 `AGENTS.playbook.md`（原生不再重复注入）；切回 `off`/`user` 或「恢复默认」时自动还原 `AGENTS.md`
- 保存后的提示会说明「已启用 system 布局 / 已还原 AGENTS.md」；自动切换失败（如工作区没有本规程的 AGENTS.md）**不阻断参数保存**，只提示原因
- `/atp system on|off` 保留为手动兜底；不需要也不建议禁用原生加载器

**English**

- **System layout now switches automatically on save**: saving `system` in the settings panel renames the workspace core to `AGENTS.playbook.md` (no more duplicate injection from the native loader); switching back to `off`/`user` or "Reset" restores `AGENTS.md` automatically
- Save feedback now says "system layout enabled / AGENTS.md restored"; if auto-switching fails (e.g. no playbook `AGENTS.md` in the workspace) **the parameter save still succeeds** and only the reason is shown
- `/atp system on|off` remains a manual fallback; disabling the native loader is neither needed nor recommended

### 1.47.1

**中文**

- **简化：移除原生加载器检测与“禁用”建议**。有了 system 布局后，只凭两个可靠事实就能判断会不会重复：工作区里有没有 `AGENTS.md`、布局是否启用
- system 模式下现在只显示三种提示：未启用布局 → 会重复，执行 `/atp system on`；已启用布局 → 不重复；本工作区没有 `AGENTS.md` → 原生不会注入
- 删除 loader/preset 状态猜测与运行期证据代码（不再有“已禁用/无法确认”等状态），也不再建议禁用整个原生加载器
- 无功能变化（布局能力不变）

**English**

- **Simplified: removed native-loader detection and the "disable it" advice.** With the system layout, two reliable facts are enough to decide whether duplication happens: whether `AGENTS.md` exists in the workspace, and whether the layout is enabled
- System mode now shows only three hints: layout off → duplication, run `/atp system on`; layout on → no duplication; no `AGENTS.md` → the native loader injects nothing here
- Removed the loader/preset state guessing and runtime-evidence code (no more "disabled / cannot confirm" states) and stopped suggesting to disable the whole native loader
- No behaviour change (the layout capability is unchanged)

### 1.47.0

**中文**

- **新增 system 布局：不禁用原生加载器也能避免重复注入**
  - `injectMode: system` 时执行 `/atp system on`：把工作区 `AGENTS.md` 改名为 `AGENTS.playbook.md`（原生加载器按候选文件名找不到它 → 不再注入本规程核心），并写 `.atp-layout.json` 标记
  - 本插件的 system 注入读插件包里的核心，不受改名影响；`~/.dsh/AGENTS.md`、`CLAUDE.md`、嵌套/本地指令仍由原生加载器注入（能力不丢）
  - `/atp system off` 或把注入方式切回非 system 时自动还原 `AGENTS.md`
  - 安装器、冲突扫描、已安装判定都兼容该布局；改名前后做签名校验，绝不误改用户自己的 `AGENTS.md`
  - 面板在检测到“原生加载器仍开启”时会提示这个命令，不再只建议禁用整个原生加载器
- 命令：`/atp system on`（需先把当前工作区注入方式设为 system）、`/atp system off`

**English**

- **New system layout: avoid duplicate injection without disabling the native loader**
  - With `injectMode: system`, run `/atp system on`: the workspace `AGENTS.md` is renamed to `AGENTS.playbook.md` (the native loader no longer matches the filename, so it stops injecting this core) and a `.atp-layout.json` marker is written
  - This plugin's system injection reads the packaged core, so renaming does not affect it; `~/.dsh/AGENTS.md`, `CLAUDE.md`, nested/local instructions still come from the native loader (no lost capabilities)
  - `/atp system off`, or switching the injection mode back to non-system, restores `AGENTS.md` automatically
  - The installer, conflict scan and installed detection all understand the layout; a signature check prevents touching the user's own `AGENTS.md`
  - The panel now suggests this command when it detects the native loader still being on
- Commands: `/atp system on` (requires the workspace mode to be system first) and `/atp system off`

### 1.46.4

**中文**

- 把「检测到原生加载器仍开启」的提示补全：说明禁用它的真实代价——会同时失去 `~/.dsh/AGENTS.md`（手机运行环境规则）、嵌套/本地 `AGENTS.md`·`CLAUDE.md` 与文件变化刷新；给出更稳的建议：不确定时用 `off` 交回原生加载器，确需 system 位置再彻底禁用 profile 里所有 `agent-instructions` 条目
- 纯提示文案改动，无功能变化

**English**

- The "native loader is still on" hint now states the real cost of disabling it: you also lose `~/.dsh/AGENTS.md` (phone runtime rules), nested/local `AGENTS.md` and `CLAUDE.md`, and file-change refresh. It now recommends `off` (hand back to the native loader) when unsure, and disabling every `agent-instructions` entry only when system position is genuinely needed
- Hint wording only; no behaviour change

### 1.46.3

**中文**

- **`injectMode: system` 的“原生加载器会双份”提示改为真实检测**：面板不再只写一句固定提醒，而是检查 `agent-instructions` 的实际启用状态（含 preset 内嵌条目），并用运行期证据（pre-step 里确实出现原生注入）兜底；system 模式下显示四种准确提示：检测到仍开启（会双份）/ 已禁用（不会双份）/ 本工作区没有 AGENTS.md / 无法确认
- 不拦截原生加载器的行为：它负责多层 `AGENTS.md` / `CLAUDE.md` 发现、合并与文件变化刷新；直接拦截会静默丢掉这些内容，风险高于收益。面板负责把真实风险说清楚，禁用动作仍由用户在 profile 里显式完成

**English**

- **The "native loader will duplicate" hint under `injectMode: system` is now based on real detection**: instead of static text, the panel inspects whether `agent-instructions` is actually enabled (including preset-nested entries) and falls back to runtime evidence (a native injection was actually seen in pre-step). In system mode it shows one of four accurate states: still enabled (duplicate) / disabled (no duplicate) / no AGENTS.md in this workspace / cannot confirm
- The native loader is not intercepted: it owns multi-level `AGENTS.md` / `CLAUDE.md` discovery, merging and file-change refresh; dropping its messages would silently lose that content, which is riskier than the duplicate. The panel states the real risk; disabling stays an explicit user action in the profile

### 1.46.2

**中文**

- 参数位置（`systemOrder`）实现的加固（无可见行为变化）：①旧版本/手改的覆盖里若存了非预设位置，**读取时**归一到最近预设，避免“没有对应注入点可用”；②同一轮装配里多个候选注入点共享一次参数解析（按装配上下文缓存），避免按位置数量重复解析；③补测试：同一会话只有**一个**位置输出正文（不会重复注入）、`off/user` 模式下所有位置均不输出、旧数据归一生效
- 说明：位置目前只支持预设档位（身份后 / 人格后 / 默认 / 计划前 / 团队前 / 工具后），这是 system prompt 所在平台的限制（section 顺序在注册时固定），不是配置丢失

**English**

- Hardened the injection-position (`systemOrder`) implementation (no visible behaviour change): (1) overrides written by older versions or by hand with a non-preset position are snapped to the nearest preset **on read**, so there is always an active injection point; (2) the candidate sections share one config resolution per assembly (cached by assembly context) instead of resolving once per position; (3) added tests: exactly **one** position emits text per session (no duplicate injection), `off/user` modes emit nothing, and legacy data snaps correctly
- Note: positions are limited to preset slots (after identity / after persona / default / before plan / before team / after tools) because the platform fixes section order at registration; this is a platform constraint, not lost configuration

### 1.46.1

**中文**

- **恢复 `systemOrder`（注入在 system prompt 里的位置）并按工作区生效**：上一版为了“面板里每一项都生效”把它从工作区设置里移除了，但它本来是业务需求。现在改为按候选位置预注册、按当前工作区选择的顺序激活——每个项目都能从预设位置里选（身份后/人格后/默认/计划前/团队前/工具后），改完立即生效
- 工作区保存 `systemOrder` 时，非预设值会自动归一到最近预设，避免“存了但没生效”
- 其余不变：面板仍只设置当前工作区，没有全局设置概念；保存立即生效、不触发插件重载

**English**

- **Restored `systemOrder` (the position inside the system prompt) and made it work per workspace**: the previous release removed it from workspace settings so that "every panel item takes effect", but it is a real requirement. It now pre-registers the candidate positions and activates the one selected by the current workspace — each project picks from presets (after identity / after persona / default / before plan / before team / after tools), applied immediately
- Non-preset values are snapped to the nearest preset when saving per workspace, so nothing is stored that would silently not take effect
- Everything else is unchanged: the panel still only configures the current workspace (no global settings), saving applies immediately without a plugin reload

### 1.46.0

**中文**

- **参数面板改为「只设置当前工作区」**：移除「保存到全局 / 全局（所有工作区）」与全局值对比，面板里只有本工作区一套参数；保存立即生效、不触发插件重载，不同项目互不影响；没设置过的项目自动使用内置默认值
- **修掉「改了工作区却按全局生效」的唯一真实场景**：`systemOrder`（注入在 system prompt 里的位置）是结构性参数，本来就没法按会话变化。现在它从工作区设置里彻底移除（保存/读取都剔除，固定用基线默认；需要时改 patch 高级配置），面板里不再出现“改了不生效”的项
- 没有工作区的会话里，参数面板只读并提示先打开工作区；不再有“保存到全局”的隐式行为
- 补充回归：注入内容量/字节上限、作用范围开关、提醒开关都验证按工作区覆盖生效

**English**

- **The settings panel now only configures the current workspace**: removed "Save globally / global (all workspaces)" and the global-value comparison; saving applies immediately without a plugin reload, and projects do not affect each other. Projects without an override use the built-in defaults
- **Fixed the only real case of "workspace change not taking effect"**: `systemOrder` (position inside the system prompt) is structural and cannot vary per session. It is now removed from workspace settings entirely (stripped on save and read, using the baseline default; edit the patch for advanced use), so the panel no longer shows a parameter that silently ignores workspace changes
- In a session without a workspace the panel is read-only and asks you to open a project; the implicit "save globally" path is gone
- Added regressions proving injection content/byte-cap, scope switches and the reminder toggle all honour workspace overrides

### 1.45.8

**中文**

- 更新仓库与 npm 的标签/简介，让项目更容易被找到：GitHub About 改为「反馈驱动的多智能体协作规程（DSH / DeepSeek Harness 插件）…」，Topics 更新为 20 个（反馈进化 / 持续改进 / 自我改进、多智能体协作、工作流与编排、AI/LLM agents、agents-md / playbook，以及 dsh、dsh-plugin、dsh-bundle、deepseek-harness、cordis-plugin 等社区常用标签）；npm `keywords` 同步
- 纯元数据改动（无功能变化）

**English**

- Repo and npm metadata refresh for discoverability: GitHub About now reads "A feedback-driven multi-agent collaboration protocol plugin for DSH / DeepSeek Harness…", Topics updated to 20 (feedback-driven / continuous improvement / self-improving agents, multi-agent collaboration, workflows & orchestration, AI/LLM agents, agents-md / playbook, plus dsh, dsh-plugin, dsh-bundle, deepseek-harness, cordis-plugin), and npm `keywords` aligned
- Metadata only (no behaviour change)

### 1.45.7

**中文**

- 核心 `AGENTS.md` v1.63：在「事件 → 任务 → 调度器（闭环）」开头补一句默认运行方式——**平时默认按「事件 → 任务 → 调度器（调度表）」运行**，让默认流程成为正文首句；后面「机制不是强制律令、可自行变通」的说明保留不变
- 纯文档改动，安装后新开会话生效；已装规程的工作区需重新安装一次才会拿到 v1.63

**English**

- Core `AGENTS.md` v1.63: added the default operating mode as the first sentence of "Events → Tasks → Scheduler (closed loop)" — **by default, work runs as events → tasks → scheduler (dispatch table)**; the following note that these mechanisms are defaults you may adapt is unchanged
- Documentation only; takes effect for new sessions after installing, and workspaces with an installed copy need a re-install to pick up v1.63

### 1.45.6

**中文**

- **强调「总纲相关请读总纲细则」**：核心 `AGENTS.md` v1.62 在 §1 总纲末尾、§6 定期重读、§8 索引三处明确——凡是涉及总纲/总纲细则的行为，或忘记、不确定定义、具体怎么用、该朝什么方向考虑时，**必须去读 `01-总纲细则.md`**（定期也读），不要只凭 AGENTS.md 的摘要主观理解；`01` 参考文档页首也补了「总纲定义与用法主文档」的定位说明
- 这是本次唯一改动（纯文档/规程措辞），安装后新开会话生效

**English**

- **Emphasise "read the 01 outline volume for anything about the master principle"**: core `AGENTS.md` v1.62 now says it in three places (§1 end, §6 periodic re-read, §8 index) — whenever a behaviour relates to the master principle / its detail volume, or you forget / are unsure about a definition, usage or direction, **read `01-总纲细则.md`** (also periodically); do not rely on the short core summary alone. The 01 volume's header now states it is the master document for definitions and usage
- This is the only change (documentation/wording); it takes effect for new sessions after installing

### 1.45.5

**中文**

- 文档与说明同步（不改功能）：README 中英更新参数写盘路径（全局走官方配置写入 / 本工作区写覆盖文件）、Web 面板入口（首页 chip + 对话中常驻入口 + 菜单参数设置）、面板接口说明（GET 读取、POST 保存参数）；CONTRIBUTING 更新配置写入口径与 Web 插槽；`dsh-go/README.md` 与 patch 注释同步；核心规程文档升到 v1.61（§5 参数写盘口径、§8 参数索引补工作区覆盖路径）
- 架构图 SVG 不涉及参数与入口，无需改动（版本标签不变）

**English**

- Documentation sync only (no behaviour change): README (both languages) now describes the parameter write paths (global via the official config editor, per-workspace via an override file), the web entries (home chip + persistent composer entry + Settings… menu), and the panel API (GET status, POST config). CONTRIBUTING updated for the write paths and web slots; `dsh-go/README.md` and the patch comments synced; the core playbook doc bumped to v1.61
- The architecture SVGs do not cover parameters or entries, so they are unchanged (image tag unchanged)

### 1.45.4

**中文**

- **网页端：对话开始后也能随时打开协作规程了**（之前入口只在"开始对话"首页，聊起来就消失）：输入框下方新增常驻「协作规程」入口，点开就是安装 / 检查冲突 / 参数设置的完整面板
- **首页菜单补上「参数设置…」入口**（之前只有安装/覆盖/检查冲突/复制命令）
- **修掉首页下拉菜单右边缘被裁掉的问题**：小屏（手机浏览器）下菜单改为向右对齐、向左展开，并限制最大宽度在屏幕内

**English**

- **Web: the playbook panel is now reachable after a conversation starts** (the entry used to exist only on the empty "start a conversation" screen): a persistent "协作规程" button next to the composer opens the full panel (install / conflicts / settings)
- **Added a "Settings…" entry to the home dropdown** (previously only install / overwrite / check conflicts / copy command)
- **Fixed the home dropdown being clipped on the right edge**: on narrow screens (mobile browsers) it now right-aligns and opens leftwards, capped to the viewport width

### 1.45.3

**中文**

- 手机参数面板：本工作区已有覆盖时，「恢复默认」按钮文案会变成「清除本工作区覆盖」，避免误以为要清掉全局默认

**English**

- Mobile settings panel: when this workspace already has an override, the reset button now reads "Clear workspace override" instead of "Reset", so it is clear that only the per-workspace override is removed

### 1.45.2

**中文**

- **修掉手机参数保存后「数值显示」仍停在旧值的问题**（真机实测发现）：面板底部的生效值摘要之前读的是全局值，且保存后没有把新值推回表单数据。现在摘要显示本工作区的生效值、保存/清除覆盖后表单数据立即同步，不用重开面板
- 覆盖期间会额外显示一行「全局值」，方便对比本工作区与全局的差异

**English**

- **Fixed the mobile settings panel still showing old numbers after saving** (found on a real device): the summary at the bottom read global values, and the new values were not pushed back into the form data. The summary now shows this workspace's effective values and the form data updates immediately after save/clear — no need to reopen the panel
- While an override exists, an extra "Global values" row shows the difference from the global configuration

### 1.45.1

**中文**

- **修掉手机参数保存后数值不刷新的问题**（真机实测发现）：保存动作的刷新字段写成了字符串，而 App 只认布尔 `true`，所以提示成功、数值却停在旧值。现在保存/恢复默认后会重新拉取面板，数值立即变成新值
- 按工作区保存后仍不触发热重载（面板不会短暂显示「插件已停用」）

**English**

- **Fixed the mobile settings panel showing stale values after saving** (found on a real device): the refresh field of the action result was a string, while the app only accepts boolean `true`, so the toast said saved but values stayed old. The panel is now re-fetched after save/reset and shows the new values immediately
- Saving to a workspace still avoids hot reload (the panel does not briefly show "plugin unavailable")

### 1.45.0

**中文**

- **参数可以按工作区独立了**：面板默认「保存到本工作区」——不同项目各自一套参数，互不影响；想改所有项目就点「保存到全局」。没设置过的项目自动沿用全局值
- 「恢复默认」现在按当前状态处理：本工作区有覆盖就清除覆盖（回到全局），没有才恢复全局默认；按钮文案会变成「清除本工作区覆盖」
- 保存到本工作区立即生效（不触发热重载，手机面板也不会短暂显示「插件已停用」）；保存到全局仍走 DSH 官方配置写入
- 注入、重读提醒、作用范围判定、Web/手机面板显示都改为读「全局 + 本工作区覆盖」后的生效值
- 核心规程文档 v1.60 同步这一条；新增 `npm run test:workspace`

**English**

- **Parameters can now be per workspace**: the panel saves to the current project by default, so different projects keep their own settings; use "Save globally" to change all projects. Projects without an override fall back to the global values
- "Reset" now depends on the current state: if this workspace has an override it is cleared (back to global values); otherwise global defaults are restored. The button label switches to "Clear workspace override"
- Saving to the workspace applies immediately (no hot reload, so the mobile panel no longer briefly shows "plugin unavailable"); saving globally still goes through DSH's official config editor
- Injection, re-read reminders, scope decisions and both panels now read the effective values (global + workspace override)
- Core playbook doc bumped to v1.60; new `npm run test:workspace`

### 1.44.7

**中文**

- **修掉「改回默认值却改不回去」的问题**（真机实测定位）：把某个参数从非默认改回默认后，配置里旧值一直留着（如「对子代理生效」从 false 改回 true 后仍是 false）。原因是写入时把新配置与旧配置做了合并，而配置编辑器需要的是完整新配置。现在旧值会被正确删除，全部回到默认时该插件配置行会从 profile 里移除

**English**

- **Fixed "changing a value back to its default did nothing"** (found on a real device): after moving a parameter from a non-default value back to the default, the old value stayed in the config (e.g. "apply to subagents" remained false after switching it back to true). The write path merged the new config into the old one, while the config editor expects the complete new config. Old values are now removed correctly, and when everything is at default the plugin's config entry is dropped from the profile

### 1.44.6

**中文**

- **修掉手机上「点保存 → 提示未保存，请重试，其实已经写进去」的矛盾反馈**（真机实测定位）：保存配置会触发插件热重载，之前等写盘完成才返回回执，回执在重载中丢了，App 就显示「未保存」。现在改为先回执「已保存，正在生效…」、写盘在后台完成；万一真失败，下次打开面板会显示「上次保存失败：原因」
- 只读主机上点保存/恢复默认会直接说明只读原因，不再误报保存失败

**English**

- **Fixed the contradictory "Save failed, retry" message on the phone even though the save had succeeded** (found on a real device): writing config triggers a plugin hot-reload; the previous code waited for the write before replying, so the reply was lost during reload and the app showed "not saved". It now replies immediately with "Saved; applying…" and writes in the background; if a save really fails, the next panel open shows "Last save failed: reason"
- On read-only hosts, save/reset now explain the read-only reason instead of falsely reporting a failure

### 1.44.5

**中文**

- **修掉手机上「保存并生效」仍提示「没有可保存的改动」的问题**（真机实测拿到实际提交数据后定位）：手机 App 提交表单时数据放在 `event.value.values` 里、键名带 `data.` 前缀，而代码只读了 `event.data`。现在同时兼容这几种形态，保存能真正写入并生效
- 参数面板改完点保存、以及「恢复默认」都会立即刷新显示

**English**

- **Fixed "Save" still reporting "nothing to save" on the phone** (located by capturing the actual submit payload on a real device): the app delivers form values in `event.value.values` with `data.`-prefixed keys, while the code only read `event.data`. All shapes are now accepted, so saving really writes and applies
- The panel refreshes immediately after saving and after "reset to defaults"

### 1.44.4

**中文**

- **修掉手机上「保存并生效」什么都没保存的问题**（真机实测发现）：参数面板的输入控件没有包在表单容器里，手机端提交时拿不到任何值，于是提示「没有可保存的改动」。现在控件放进表单、保存动作能收到全部参数；同时兼容三种数据形态，避免不同 App 版本下再踩
- 参数面板的下拉框、开关、数字框现在都能正确显示当前值并在保存后刷新（1.44.3 已修显示，这个版本修提交）

**English**

- **Fixed "Save" doing nothing on the phone** (found on a real device): the settings inputs were not wrapped in a form container, so the app's submit carried no values and the panel reported "nothing to save". The inputs now live in a form and the save action receives all parameters; three data shapes are accepted so different app versions behave the same
- Selectors, switches and number fields now show current values and refresh after saving (1.44.3 fixed the display, this release fixes submission)

### 1.44.3

**中文**

- **修掉手机「协作规程参数」面板显示不出当前值的问题**（真机实测发现）：面板里的开关/步进器/下拉框在手机上显示成关闭、0、空白或「选择」，而不是你当前保存的值。原因是这类表单控件在手机上按 `data.*` 绑定取当前值，而面板没有推送这份数据。现在面板会推送当前参数，并保存/恢复默认后立即刷新显示
- 网页版参数面板不受影响

**English**

- **Fixed the mobile "Playbook options" panel showing wrong current values** (found on a real device): switches, stepper and selectors displayed off / 0 / blank / "Choose" instead of the saved values, because these form controls read their current value from a `data.*` binding the panel never provided. The panel now pushes the current parameters and refreshes right after saving or resetting
- The web settings panel was not affected

### 1.44.2

**中文**

- **冲突里的「改名」改成改你自己的文件**（这次是行为修正）：以前改名改的是规程这一侧，虽然你的文件不受影响，但核心改名后 DSH 就不会再自动注入规程了。现在「改名」把你的冲突文件/目录改成你给的新名字（内容原样保留），规程仍按 `AGENTS.md` + `docs/` 标准名安装，自动注入不受影响
- 命令行同步调整：`--rename-core` / `--rename-docs` 现在改的是你的文件；没有对应冲突时会提示不需要改名（不再支持把规程装成别的名字）

**English**

- **"Rename" in conflicts now renames *your* file** (behaviour fix): it used to rename the playbook side, which left your files untouched but meant DSH would no longer auto-inject the playbook after renaming the core file. Now "rename" moves your conflicting file/directory to the name you give (content preserved) while the playbook is still installed as `AGENTS.md` + `docs/`, so auto-injection keeps working
- CLI follows suit: `--rename-core` / `--rename-docs` now rename your files; with no matching conflict they report that a rename is unnecessary (installing the playbook under a different name is no longer offered)

### 1.44.1

**中文**

- **两个会话/面板同时安装时不会互相踩**：新增工作区级安装锁（同一工作区串行），并发时第二个会明确说「本次没有改动任何文件」；面板连点两下也不会重复发起。崩溃残留的锁 10 分钟后自动回收
- **冲突编号在所有入口保持一致**：「第 N 项」在命令行、网页版、手机端、`/atp apply` 指向同一个文件，避免覆盖/备份套错文件
- **长时间运行不再涨内存**：会话计数与决策状态都有上限，面板轮询异常不再冒未处理错误
- **异常输入一律说清原因**：状态接口遇到「路径是文件/不存在」、配置接口遇到 `reset` 非布尔、数组请求体、未知参数（含 `__proto__`）都返回 400 并说明；服务端也不会被畸形请求卡住（客户端中断会正常结束请求）
- **超大文件不硬读**：比较用户已有文件前先看大小（>2 MiB 按冲突处理并说明）；工作区里超大的 `AGENTS.md` 不会被整个读进内存
- **改名安装也能被正确识别**：核心文件名或参考文档目录改名后，面板与作用范围判定仍认得出「已安装」，不会误判成未装
- **同名目录不再误判**：别的项目恰好有同名参考文件但内容不是本规程时，不会被当成已安装
- **`--global` 升级会清理旧版本遗留的文档文件**；界面「注入字节上限」说明更准确
- 实测：并发双进程安装、对抗输入、真实 agent 回合（装了规程的工作区注入 1 份 / 没装的 0 份）、`--global` 用户内容保留

**English**

- **Two installs at once no longer trip over each other**: a per-workspace install lock serialises them; the second one clearly says "nothing was changed". Double-clicking the panel button no longer fires a second install. A lock left by a crash is reclaimed after 10 minutes
- **Conflict numbering is identical everywhere**: "item N" points to the same file in the CLI, the web panel, the mobile panel and `/atp apply`, so overwrite/backup decisions can no longer land on the wrong file
- **Long-running hosts no longer grow memory**: session counters and decision state are capped, and panel polling failures no longer surface as unhandled errors
- **Malformed input gets a clear 400**: a status path that is a file or missing, a non-boolean `reset`, an array body, or unknown parameters (including `__proto__`) are all rejected with a reason; a client aborting mid-request no longer leaves the server waiting forever
- **Huge files are not read blindly**: sizes are compared first (>2 MiB is reported as a conflict); an oversized workspace `AGENTS.md` is never loaded into memory
- **Renamed installs are recognised correctly**: after renaming the core file or the docs directory, the panel and scope checks still see "installed" instead of falling back to "not installed"
- **Same-named directories are no longer misread**: another project that happens to have a same-named reference file with different content is not treated as installed
- **`--global` cleans up files left by older versions**; the injection byte-cap help text is now precise
- Verified with real DSH: concurrent CLI installs, adversarial API input, real agent turns (installed workspace: one copy injected; plain workspace: zero) and `--global` preserving user content

### 1.44.0

**中文**

- **只作用于装了规程的工作区**：以前注入与重读提醒是"整台主机都生效"，同一台 DSH 里其它项目/其它会话也会被塞进你的规程。现在会先看这个会话的工作区里有没有本规程（AGENTS.md 有签名或参考文档存在）：**没装的项目完全不注入、不提醒，完全按你自己的 DSH 组织**
- **新增两个作用范围开关**（默认都开，面板可直接改）：
  - **对子代理生效**：关掉后，主会话派生的普通子代理不再收到规程注入与重读提醒
  - **对团队协作成员生效**：关掉后，Agent Teams 的协作成员不再收到；**Lead 与主会话不受这两个开关影响**
- 判定失败一律"不作用"（拿不到工作区就跳过），宁可少注入也不弄脏别人的会话
- Web「参数设置」与手机「协作规程参数」都新增「生效范围」分组

**English**

- **It now only applies to workspaces where the playbook is installed**: injection and re-read reminders used to be host-wide, so other projects and sessions in the same DSH could receive your playbook. It now checks whether the session's workspace actually has the playbook (AGENTS.md signature or the reference docs): **projects without it get no injection and no reminders, and keep running exactly as your own DSH is organised**
- **Two new scope switches** (both on by default, adjustable in the panel):
  - **Apply to subagents**: when off, ordinary subagents spawned from the main session no longer receive playbook injection or re-read reminders
  - **Apply to Team teammates**: when off, Agent Teams teammate sessions no longer receive them; **the Team Lead and the main session are unaffected by either switch**
- Scope decisions fail closed: if the workspace cannot be determined, it does nothing — better to inject less than to dirty someone else's session
- Both the Web "Settings" section and the mobile "Playbook options" panel gain a "Scope" group

### 1.43.3

**中文**

- **修掉 user 注入的上下文膨胀（1.43.2 里引入的回归）**：1.43.2 为了修"每个 step 插一条"改成"每回合一条"，
  但实测连续 3 轮后上下文从 3k 字符涨到 34k —— 每轮都多塞一份约 9.4k 字符的规程全文。
  现在改成和 DSH 自带加载器同一语义：**同一份内容已经在会话上下文里就不再重复注入**；
  上下文被压缩掉（历史里找不到）时会自动重新注入，不会永久丢失。实测 3 轮后上下文里只有 1 份规程。
- 参数说明同步更正：user 模式不再是"每回合一条"，而是"已在上下文里就不重复"

**English**

- **Fixed context bloat from user-role injection (a regression introduced in 1.43.2)**: to stop the old
  "one copy per step" behaviour, 1.43.2 switched to "one copy per turn" — but a real 3-turn run showed the
  context growing from 3k to 34k characters, adding another ~9.4k-character playbook copy every turn.
  It now matches DSH's built-in loader: **if identical content is already in the session context, it is not
  injected again**; when compaction removes it from history, it is re-injected so it is never lost permanently.
  After 3 real turns there is exactly one copy in context.
- Help text corrected accordingly: user mode means "not repeated while already in context", not "one per turn"

### 1.43.2

**中文**

- **修掉「参数能改但实际不起作用」的三处真问题**（用真实 DSH 组合 + 本机假模型跑真实 agent 回合验证出来的，不是单测假上下文）：
  - **system 注入（角色=system）在真机上从来没生效过**：代码用 `ctx.get('systemPrompt')` 取服务，但在 cordis 里**没在 `inject` 里声明的服务取不到**（恒为 undefined），于是每次都静默降级。改用官方的 `ctx.inject(['systemPrompt'], …)`，现在真的会进 system prompt
  - **重读提醒从来没触发过**：计数读的是 `session.agent`，而真实 Session 上**没有** agent 字段 → 计数永远不增长。改为按 session id 计数，并在 pre-step 用 agent 的 session id 对上
  - **user 注入会「每个 step 都插一条」**：去重靠 inbox，但真实 loop 在进 pre-step 之前已经把 inbox 清空了 → 同一回合里每个 step 都判定"还没注入过"、把上下文灌爆。改为按「回合」去重（每回合一条，与 DSH 自带加载器同形态）
- **卸载（dispose）在真机上是个空操作**：cordis 的 Context 没有 `ctx.off()`，原来 `ctx.off?.()` 静默失效；改用 `ctx.on()` 返回的 disposer，热重载/切回 off 后不会残留监听
- **回归测试改成按真实契约写**：`session/event` 是 `(session, event)` 且 Session 无 agent；`agent/pre-step` 的 payload 是 `{agent, messages, turn, step}` 且 inbox 已被清空。这几条以前用假 ctx 测不出来，正是上面三个 bug 漏网的原因
- 参数说明更准确：user 模式是「每回合注入一条」

**English**

- **Fixed three cases where a setting could be changed but had no real effect** — found by running real agent turns in a real DSH composition against a local fake model, not by unit-test fakes:
  - **System-role injection never worked on a real host**: the code fetched the service via `ctx.get('systemPrompt')`, but in cordis a service that is not declared in `inject` is unavailable (always `undefined`), so it silently degraded. It now uses the official `ctx.inject(['systemPrompt'], …)` and really lands in the system prompt
  - **The periodic re-read reminder never fired**: counting read `session.agent`, but a real Session has no `agent` field, so the counter never advanced. It now counts per session id and matches the agent's session id at pre-step
  - **User-role injection inserted one message per step**: de-duplication relied on the inbox, but the real loop empties the inbox before pre-step, so every step looked "not injected yet" and bloated the context. It now de-duplicates per turn (one message per turn, matching DSH's own loader)
- **Disposal was a no-op on a real host**: cordis Context has no `ctx.off()`; the old `ctx.off?.()` silently did nothing. It now uses the disposer returned by `ctx.on()`, so hot reload or switching back to `off` leaves no stale listener
- **Regression tests now follow the real contracts**: `session/event` delivers `(session, event)` with no agent on the Session, and `agent/pre-step` payloads are `{agent, messages, turn, step}` with the inbox already drained. The old fakes could not express this — which is exactly why the three bugs slipped through
- Clearer help text: user mode injects one message per turn

### 1.43.1

**中文**

- **修掉一处点下去没反应的按钮**：Web 面板「参数设置」里的「复制配置片段」调用了一个不在作用域里的函数，点了直接报错、界面上毫无反应；现在能正常复制并显示「已复制 ✓」，剪贴板不可用时也会明确提示「请手动复制」
- **参数区按钮不再"能点但没用"**：没有改动时「保存并生效」显示为「无改动」且不可点；只读主机上「保存并生效 / 恢复默认」变灰不可点，而不是点了弹一个后端错误
- **失败一律给看得见的提示**：命令执行失败、接口连不上、剪贴板不可用，都会在按钮旁边（或 chip 下方）显示原因，不再只写进控制台
- **手机端补一处静默**：冲突面板在没有待处理项时点「覆盖/备份」原来只刷新、看起来没反应，现在会提示「没有待处理的冲突了」
- **参数名写错不再"假成功"**：以前传入不存在的参数名会返回成功但什么都没改；现在直接拒绝并列出可用参数名
- **接口报错说清原因**：工作区路径不存在这类问题，面板现在显示服务端给的原因（如「cwd 不存在或不是绝对路径」），不再只显示「HTTP 400」
- **已知平台行为**：点「恢复默认」会把插件条目从 profile 的 `cordis.patch.yml` 移除；DSH 官方配置编辑器在这一步会连带删掉该文件的头部注释（配置与功能不受影响，注释可自行补回）
- **新增两道交互回归测试**（`npm test` 里跑）：Web 侧用迷你 React 真渲染、真点每一个按钮，断言「不抛错 + 必须有可见反馈」，并逐个覆盖展开后的全部可点元素；手机侧逐个调用每个面板动作，断言都有 toast，并检查「视图引用的 action 必须已注册、注册的 action 不能没人用」

**English**

- **Fixed a button that silently did nothing**: "Copy config snippet" in the web panel's settings section called a function that was not in scope — clicking it threw and the UI showed nothing. It now copies and shows "Copied ✓", and says "copy it manually" when the clipboard is unavailable
- **Settings buttons no longer "clickable but useless"**: "Save" reads "No changes" and is not clickable when nothing changed; on read-only hosts "Save / Reset" are visibly disabled instead of failing with a backend error
- **Every failure is now visible**: failed commands, unreachable API and unavailable clipboard all show the reason next to the button (or under the chip) instead of only in the console
- **One silent path fixed on mobile**: pressing "Overwrite/Back up" on the conflicts panel when nothing is left to decide only refreshed; it now says "Nothing left to decide"
- **A misspelled parameter name no longer "succeeds" silently**: unknown names used to return success while changing nothing; they are now rejected with the list of valid names
- **Errors now say why**: problems such as a missing workspace path show the server's explanation instead of just "HTTP 400"
- **Known platform behaviour**: "Reset" removes the plugin entry from the profile's `cordis.patch.yml`; DSH's official config editor also drops the file's header comments in that step (config and behaviour are unaffected; comments can be re-added)
- **Two new interaction regression suites** (part of `npm test`): the web side renders the real components with a mini React, clicks every button and asserts "no throw + visible feedback", sweeping every clickable after expansion; the mobile side calls every panel action and asserts a toast, plus checks that every action referenced by a view is registered and no registered action is unused

### 1.43.0

**中文**

- **可调参数现在能在面板里改了**（Web 与手机 App 都有）：重读间隔、注入角色/位置/内容量、字节上限，共 6 项
- **改完即时生效**：走 DSH 官方的配置写入通道——原子写入、保留配置里的注释、失败自动回滚，改完由热重载自动应用，不用手动改 YAML
- **面板上能直接看到默认值**，还有「恢复默认」和「复制配置片段」两个按钮；当前主机不支持写入时（比如无 profile 环境）自动降级为只读，并说明原因
- **默认参量**：定期重读**开启** · 每 **7 回合** · 注入方式 **off**（交回 DSH 原生加载器）· system 内位置 **100** · 注入内容 **core**（全文）· 字节上限 **64 KiB**
- 手机上多了一个「协作规程参数」面板，入口在「协作规程」面板里

**English**

- **Adjustable parameters are now editable in the panel** (Web and mobile): six of them — re-read interval, injection role/position/content, and the byte cap
- **Changes take effect immediately**: writes go through DSH's official config channel — atomic, keeps comments in your config, rolls back on failure, and hot-reload applies it. No hand-editing YAML
- **Defaults are shown in the panel**, plus "reset to defaults" and "copy config snippet"; on hosts that cannot write (no profile context) it degrades to read-only with the reason stated
- **Defaults**: periodic re-read **on** · every **7 turns** · injection **off** (DSH's native loader stays in charge) · system order **100** · content **core** · cap **64 KiB**
- Mobile gains a "Playbook options" panel, reachable from the "Playbook" panel

### 1.42.0

**中文**

- **注入方式现在可调**：DSH 默认把 `AGENTS.md` 注入成一条 user 消息、位置固定。本插件新增可选注入层，可以控制三件事：
  - **角色**：`injectMode: user | system`（system 约束力更强）
  - **位置**：`systemOrder`（数值越小越靠前：身份 -1000 / 人格 0 / 计划与团队策略 500~600 / 工具说明 1000+；默认 100）
  - **内容量**：`injectContent: core | summary`（全文 / 仅目录，后者省上下文）
- **默认关闭**：DSH 自带的加载器已经在工作，默认再注入会变成两份、反而加剧要解决的问题；需要时才显式打开
- 用 system 模式时，记得同时关掉 DSH 自带的加载器（文档里写了做法），否则会双份
- 另附：内容超预算会自动截断、找不到文件时静默跳过、没有 system prompt 服务时自动降级——都不会让对话失败

**English**

- **Injection is now configurable**: DSH injects `AGENTS.md` as one user message at a fixed position. This release adds an optional injection layer controlling three things:
  - **role**: `injectMode: user | system` (system carries more authority)
  - **position**: `systemOrder` (smaller comes first: identity -1000 / persona 0 / plan & team policy 500–600 / tool docs 1000+; default 100)
  - **volume**: `injectContent: core | summary` (full text vs index only, the latter saving context)
- **Off by default**: DSH's own loader already runs; injecting again would duplicate it and worsen the very problem being solved — turn it on only when needed
- With system mode, disable DSH's own loader too (documented), otherwise you get both
- Also: over-budget content is truncated, missing files are skipped silently, and a host without a system-prompt service degrades gracefully — none of it breaks the conversation

### 1.41.0

**中文**

- **新增「定期重读规程」，对抗长上下文里的遗忘**：agent 连续工作约 7 轮后会收到一条提醒——**按当前任务去读对应文档，而不是凭记忆回答细节**；任何不确定、忘了、要引细节规则的时候也可以立刻去读。间隔可调（`refreshIntervalTurns`），也能整个关掉（`refreshEnabled: false`）
- **审计改为「先查全、再集中返工」**：发现问题先记下来继续往下查，把事情一次查全再统一安排修，避免"查到一半跑去修、修完又得重新查一遍"。P0 事故和"环境已坏会污染后续检查"的情况仍然要立刻停
- **任务优先级给了三维度**：依赖关系、**有利关系**（做完 A 能让 B 更省事/风险更低 → 先做 A）、工作量与牵连面（独立且小的优先），并要求按实际用时及时重排
- 任务清单新增「有利关系」字段，开工前的方案文档新增「优先级依据」一节

**English**

- **New "re-read the docs periodically", to fight forgetting in long contexts**: after roughly 7 rounds of continuous work, the agent is reminded to **read the relevant document for the current task instead of answering details from memory**; it may also read at any time when unsure. The interval is configurable (`refreshIntervalTurns`) and can be turned off (`refreshEnabled: false`)
- **Audits now "collect first, fix in one pass"**: record findings and keep going, then plan the fixes together — instead of stopping mid-audit to patch, which invalidates what was already checked. P0 incidents and "environment already broken, would taint further checks" still stop immediately
- **Task priority now has three dimensions**: dependencies, **enabling relation** (doing A first makes B cheaper or safer), and size/blast radius (independent and small first), with re-sorting as real timings come in
- The task list gains an "enabling relation" field; the task brief gains a "priority basis" section

### 1.40.3

**中文**

- **调度器被明确定义为「可自我优化」的**：它会随实际反馈与经验长出来——增行、改行、合并、拆表、换一种调度方式都算正常动作；改完只要求留痕（改了什么、为什么、下一轮看什么）
- **判定「该改调度器」的信号**也写清了：同一类事情反复出现、安排总被临时调整、某一行从没被用上或总被绕开
- README 与架构图把它称为「**自我进化的调度器**」，一眼能看出它不是一套死规则
- 顺手修了两处排版问题（表头分隔行少一列、变更记录里的竖线转义），不影响阅读但会让表格在某些渲染器里错位

**English**

- **The scheduler is now explicitly "self-optimizing"**: it grows from real feedback and experience — adding or changing rows, merging, splitting tables, or switching to a different scheduling approach are all normal moves; only a trail is required (what changed, why, what to watch next round)
- **The signals for "time to change the scheduler"** are written down: the same kind of event keeps recurring, plans keep being adjusted ad hoc, or a row is never used / always bypassed
- The README and diagram call it a "**self-evolving scheduler**", so it is obvious it is not a fixed set of rules
- Two small formatting fixes (a table divider missing a column, escaped pipes in the change log) so tables do not shift in some renderers

### 1.40.2

**中文**

- **新增一个默认习惯：记时间**。关键命令与脚本的耗时、每条任务的实际用时（含等待与返工），都默认记下来，回填到任务清单与复盘
- 目的：让「多久算合理」有数据支撑——校准时间盒、发现慢环节（构建 / 测试 / 安装 / 上传）、判断某个成员的任务是不是被等待拖长了
- **纪律**：不编数字——没测就写「未测」，估的标「估」；只做同类任务之间的趋势比较，不做绝对值考核
- 另外：任务清单新增「实际用时」一列；复盘固定加一项「时间账目」

**English**

- **New default habit: track time** — durations of key commands/scripts and of each task (including waiting and rework) are recorded and fed back into the task list and the retro
- Why: makes "how long is reasonable" data-backed — calibrate timeboxes, find slow steps (build / test / install / upload), and tell whether a member's task was dragged by waiting
- **Discipline**: no invented numbers — write "not measured" when unmeasured, mark estimates as estimates; compare trends within similar tasks only, never grade absolutes
- Also: the task list gains an "actual time" column, and the retro always includes a "time account" item

### 1.40.1

**中文**

- **「安排」多了一行速记格式**：`从哪步开始→到哪步结束 | 检查多深 | 验证多广 | 多久 | 什么情况下重排`——写在任务清单里可以横向对比，复盘时也好统计
- **英文架构图修了几处表述问题**（箭头写成连字符、一句语法不通的说明、终止条件的断行、编号与中文版不一致），现在中英两版结构完全对齐
- 自检清单写明了新增的口径校验：文档里"约多少字符"的说法要和实际一致，已废弃的旧说法不得再出现在文档和产品文案里
- 写作约定：举例统一用「如：」，避免"列了一串但读者不知道是不是穷举"

**English**

- **Plan shorthand added**: `start→end | review depth | verification breadth | timebox | when to re-plan` — comparable across tasks and easy to count in retros
- **English diagram wording fixed** (a hyphenated arrow, one ungrammatical line, a badly wrapped stop condition, numbering not matching the Chinese version); both diagrams now line up structurally
- The pre-release checklist now spells out the new consistency checks: "about Nk chars" claims must match reality, and retired phrasings must not reappear in docs or product copy
- Writing convention: examples always use "如：" ("e.g.") so a list is never mistaken for an exhaustive one

### 1.40.0

**中文**

- **工作方式整体重整：不再预先给任务分类，改成「事件 → 任务 → 调度器」**
  - 事件（新需求、检查发现的问题、验证失败、复盘结论、卡住的地方）不等于工作，事件先变成任务
  - 每个任务先过调度器，由它给出安排：从哪一步开始、覆盖哪些步骤、检查多深、验证多广、给多长时间
  - 安排怎么定：**最小够用 + 风险加码**——动数据、改对外承诺、碰共享文件、同一处两次没修好、加新依赖、原因不明，都自动加严；但质量底线不可裁（验收逐条、必要完善、检查全面、有证据）
- **这套机制是「默认」，不是强制**：发现不合适可以自行变通，只要求三件事——想清楚、写明为什么偏离和影响、不裁质量底线；机制本身也可以改
- **新增跨轮交接与中断续做**：任务能沿父子关系追溯；状态变化留「时间｜完成项｜下一步｜风险」快照，长任务另留策划手稿，中断后能接着做
- **没有自动检查的项目也有替代验证**（脚本 / 清单 / 真实路径回放），不会因为缺 CI 就跳过验证
- 修掉了几处自相矛盾，例如"发现问题一律回到实现改"与分级规则冲突、"必须清零才能交付"与"时间到点可以先交付"冲突

**English**

- **Reworked how work is organised: no pre-set task classes — instead "event → task → scheduler"**
  - Events (new requests, findings from checks, failed verification, retro conclusions, blockers) are not work; they turn into tasks
  - Every task first goes through the scheduler, which produces a plan: where to start, which steps to cover, how deep to check, how broadly to verify, and a timebox
  - How the plan is set: **smallest sufficient + risk add-ons** — touching data, changing promises to others, touching shared files, failing twice in the same place, adding a dependency, or an unknown cause all make it stricter; the quality floor never gets cut (acceptance item by item, necessary hardening, thorough checks, evidence)
- **The mechanism is a default, not a mandate**: deviate when it does not fit — just think it through, write down why and what it affects, and keep the quality floor; the mechanism itself can also be changed
- **New: hand-over and resume** — tasks are traceable up their parent chain; state changes leave a "time | done | next | risk" snapshot, long tasks also keep a planning note, so work can resume after a break
- **Projects without automated checks get an equivalent verification** (scripts / checklist / replaying the real path); missing CI never means skipping verification
- Fixed several self-contradictions, e.g. "findings always go back to implementation" vs the grading rule, and "must be cleared before delivery" vs "you may deliver when the timebox is reached"

### 1.39.12

**中文**

- **说清了「规模」到底有什么用**：它是一套预先配好的「要做哪些步骤 + 检查多深 + 验证多广 + 大概多久」，选一个就等于一次选定这套要求，不用每个任务重新商量做多深
- 它的价值在于三件事：让决策变简单、让所有人对"标准"有共同预期、以及发现风险变高时能自动知道自己该补哪些步骤
- 文档里也明确写了：它不负责决定"从哪一步开始、回哪一步"，那部分只看调度表

**English**

- **Explained what the size tier is actually for**: it is a pre-packed set of "which steps to do + how deep to review + how broadly to verify + roughly how long", so picking one settles all of that at once instead of re-negotiating depth per task
- Its value is threefold: simpler decisions, a shared expectation of what "standard" means, and an automatic list of what to add when risk turns out higher
- The docs now also state clearly that it does **not** decide which stage to start from or return to; that is the scheduling table's job

### 1.39.11

**中文**

- **说清"规模"与"怎么走"是两个不同的东西**：一个任务同时带「规模（快速/标准/严格）」和「从哪一步开始、回哪一步」两个信息。它们不能合并——同样是"回到调查"，小 bug 用快速档、事故根因重查用严格档；同样是标准档，可能回去对齐需求、改方案，或修实现
- **但两者只在同一处决定**：所有决定都走调度总表，不再出现"初始规模和后来改规模"两个入口；中途升级或降级也算一次调度，要留下依据，且升级后新增的必做项要补齐才算完成

**English**

- **Clarified that "how big" and "where it goes" are different things**: a task carries both a size (quick / standard / strict) and a route (which stage it enters or returns to). They cannot be merged — the same "back to investigation" can be quick for a small bug or strict for an incident root-cause hunt; the same standard-tier work may return to requirements, the plan, or the implementation
- **But both are decided in one place**: every decision goes through the scheduling table, so there are no longer two entry points for "initial size" and "later resizing"; an upgrade or downgrade during work is itself a scheduling event that must record its reason, and newly required steps must be completed before it counts as done

### 1.39.10

**中文**

- **消除了"两张表都能决定用哪档"的歧义**：现在分工明确——一张表说明「每个档位要求什么」（必做项、可简化、审计强度、时间盒），另一张表是「调度总表」，说明「哪个任务走哪一档、然后去哪、结果记在哪」。只有后者能决定定档，前者的场景列只是举例
- 三处都写明了这个分工和「以谁为准」，避免读者拿两边互相打架

**English**

- **Removed the ambiguity of "two tables both decide the tier"**: one table now says what each tier requires (what's mandatory, what can be simplified, audit depth, timebox); the other is the scheduling table, saying which task goes to which tier, where it goes next, and where the result is recorded. Only the latter decides the tier; the scenario column in the former is just an example
- All three places state this division and which one prevails, so the two can't be read as conflicting

### 1.39.9

**中文**

- **所有派生工作统一按「档位」调度**：不管是新需求、审计发现的问题、验证失败要返工、还是复盘留下的待办，都先判断规模与风险（快速 / 标准 / 严格），再按对应的检查深度执行——不再每个环节各有一套说法
- **新增一张「统一调度总表」**：12 类来源各自该走哪一步、结果记在哪里，一张表看完
- **方案文档多了一栏「档位与调度」**：开工前就写明规模、来源与所属任务，便于追溯
- **修了 5 处互相矛盾的表述**，例如：审计发现问题"一律回到实现改"与分级规则冲突；"高等级问题必须清零才能交付"与"时间到点可以先交付"冲突；"只有高等级本轮修"与"中等问题可并入本轮"冲突
- 架构图同步：档位标题写明「一切任务先定档」；高等级返工改为「按证据回到对应步骤」，不再固定回实现
- **装到项目里后不再有"死链"**：原先核心开头的「全文备份 archive/…」指向只有本仓库才有的文件，已移除；只针对本仓库的维护说明也标注了可忽略
- 装好的项目里**能直接找到架构图**（索引里加了入口，之前图装了却没被引用）
- **时间到点必须问你**：交互条款里补上「继续做完 / 延长 / 先交付」的询问要求，与流水线的约定对齐
- 审计清单顺序调整为与「由粗到细」一致（目标 → 结构 → 数据/契约/安全 → 实现细节/性能）
- 明确「新增向后兼容的接口」留在标准档，「破坏既有契约」才升严格档
- 提供了一张可直接照抄的「任务表」表头（任务、规模、负责人、进度、证据）

**English**

- **All derived work is scheduled by the same tiers**: new requests, audit findings, rework after a failed verification, and follow-ups from a retrospective all start by judging size and risk (quick / standard / strict) and then follow that tier's depth — instead of each stage having its own version of the rule
- **New "scheduling table"**: 12 sources, each with the step it goes to and where the result is recorded
- **The plan document gains a "tier & scheduling" section**: size, origin and parent task are written down before work starts
- **Five self-contradictions fixed**, e.g. "audit findings always go back to implementation" conflicting with the grading rule; "high-severity issues must be cleared before delivery" conflicting with "you may deliver when the timebox is reached"; "only high-severity items are fixed this round" conflicting with "medium items may join this round"
- Diagrams updated: the tier box now says every task gets a tier first, and high-severity rework says "back to the stage the evidence points at" instead of always back to implementation
- **No more broken links after installing**: the opening line pointed at `archive/…` files that only exist in this repository; it is gone, and repository-only maintenance notes are marked as ignorable
- **The diagram is reachable in an installed project** (the index now points at it; before, the files shipped but nothing referenced them)
- **Asking you when the timebox is reached** is now also in the interaction rules, matching the pipeline rule
- The audit checklist is ordered to match "coarse to fine" (goal → structure → data/contract/security → implementation details/performance)
- Clarified that adding a backward-compatible interface stays in the standard tier, while breaking an existing contract escalates to strict
- The task board ships a copy-pasteable header row

### 1.39.8

**中文**

- **时间到点不再"自动截断"**：时间盒是开场约定，到点先问你「继续做完 / 延长多少 / 先交付」，把选择权留给你，而不是默默记一笔就交付
- **审计问题先分级、再决定怎么处理**：以前写着"发现问题就回到实现改"，和后面的分级规则矛盾；现在先判定等级，再选「本轮修 / 下一轮 / 放弃」，中等问题会先给你建议、由你确认
- **「回流最多一层」不再意味着"发现了也不修"**：同一交付目标内的高等级问题并入当前任务一起修，其余登记到下一轮，交付时必须列出未决项
- **任务记录更完整**：每条任务带上档位、父任务与来源、断点，可以沿父子关系一路追溯；长任务会留进展快照，中断后能接着做
- 术语澄清：「能构建就触发 CI」——只要能构建就跑，不要求功能做完，看到的是早期的编译/检查问题

**English**

- **The timebox no longer cuts work off by itself**: it is an opening agreement; when it is reached, you are asked "finish it / extend / deliver now" instead of the work being silently wrapped up
- **Audit findings are graded before anything else happens**: it used to say "go back and fix" while a grading rule said otherwise; now the grade decides between fix-now / next-round / accept, and medium findings come with a recommendation for you to confirm
- **"One level of rework" no longer means "found but unfixed"**: high-severity findings inside the same goal are fixed in the current task, the rest are logged for the next round, and open items must be listed at delivery
- **Task records are more complete**: each task carries its tier, parent, source and resume point, so it can be traced up the parent chain; long tasks keep progress snapshots so work can be resumed
- Clearer wording: "trigger CI as soon as it builds" — the code only needs to build, not be finished; what you get is early feedback on compile and static checks

### 1.39.7

**中文**

- 把「边做边跑 CI」这条规则按阶段说清楚：**实现阶段**讲"什么时候开始跑"，**审计阶段**补了一句"审计不用等 CI"，**验证阶段**讲"怎么判定"。以前它整段写在实现阶段，读者容易以为审计要等 CI 跑完

**English**

- Clarified the "start CI early" rule by stage: **implementation** says *when to start it*, **audit** now says *audit does not wait for it*, and **verification** says *how the verdict combines*. It used to live entirely in implementation, which read as if audit had to wait for CI

### 1.39.6

**中文**

- 修对外文案的一处内部称呼：上一版更新说明里用了我们的内部叫法，现已改成「方案文档」——读者不知道那些内部术语指什么
- 更新日志现在也会被检查：混入内部称呼会直接拦住发布

**English**

- Fixed one internal term in the previous release notes: it now says "the plan document" instead of our in-house name, which readers would not recognise
- The changelog is now checked too: internal terms block a release

### 1.39.5

**中文**

- **方案文档多了两栏必填**：结构设计（分层与职责边界、模块划分、数据流）和扩展与维护成本（日后加功能要动哪里、牵连面多大）。以前评审要求"看结构"，但方案文档里没地方写，评审时容易只能看代码
- 审计摘要里补上「由粗到细」：先整体结构与设计，再模块接口，最后实现细节——避免一上来逐行读代码而漏掉结构性问题
- 仓库描述改成自动同步：改一处文件就能同步到 GitHub，避免两边说法不一致

**English**

- **The plan document gains two required sections**: structural design (layering, responsibility boundaries, module split, data flow) and extension/maintenance cost (what future work would touch, how wide the blast radius is). Review used to ask for structure while the brief had nowhere to record it
- The audit summary now says "coarse to fine": overall structure and design first, then modules and interfaces, then implementation details
- The repository description is now synced from one file, so GitHub and this repo cannot drift apart

### 1.39.4

**中文**

- 评审的五问里，每一问「看什么」原来写得像穷举清单，现在标明是**举例**——实际评审范围不限于列出的那几句

**English**

- The "what to look at" hints under the five review questions were listed in a way that read like an exhaustive list; they are now marked as **examples** — the actual scope of review is not limited to them

### 1.39.3

**中文**

- **方案评审多了一问：可维护性。** 通过评审不只看"能不能做、做得对不对、有没有漏"，还要看"以后好不好改"——分层是否清楚、职责是否交叉、日后加功能要动多少地方
- **评审和审计都改成"由粗到细"**：先看整体结构和设计，再看模块与接口，最后再看具体实现与细节；避免一上来逐行抠代码，却漏掉结构上的大问题
- **策划阶段就要定结构**：整体分层、职责边界、模块接口、数据流，以及日后扩展的成本，都在写方案时定下来；结构不系统的方案会在评审被打回
- **审计清单的两处澄清**：
  - 「不做范围外的事」不再和「必要的完善与防御性」冲突——后者属于交付基线，本来不算多做
  - 「代码卫生」扩成「结构与可维护性」，明确要求日后增改的牵连面小

**English**

- **Review gains a fifth question: maintainability.** Passing review is not only "can it be built, is it designed well, is anything missing" but "will it be pleasant to change later" — clear layering, no crossed responsibilities, small blast radius for future work
- **Review and audit now go coarse to fine**: overall structure and design first, then modules and interfaces, then implementation and details — so a structural mess is not hidden behind line-by-line reading
- **Planning must settle the structure**: layering, responsibility boundaries, module interfaces, data flow and future extension cost are decided when writing the plan; a structurally unsound plan is sent back at review
- **Two clarifications in the audit checklist**:
  - "No out-of-scope work" no longer conflicts with "necessary polish and defensiveness" — the latter is part of the delivery baseline
  - "Code hygiene" becomes "structure and maintainability", explicitly requiring a small blast radius for future changes

### 1.39.2

**中文**

- 记录了两项对外展示的决定，避免以后反复讨论：npm 页面保持中文 README（顶部有英文链接）、架构图按语言分两份

**English**

- Two display decisions recorded so they are not re-litigated: the npm page keeps the Chinese README (with an English link at the top), and architecture diagrams are maintained per language

### 1.39.1

**中文**

- 英文 README 现在有专门的英文版架构图（`docs/assets/architecture.en.svg`），不再是中文图配英文说明
- 市场详情页会同时展示中英两张架构图
- 改图的检查更严了：中英文 README 各引自己语言的图，引错会被拦下

**English**

- The English README now has its own English architecture diagram (`docs/assets/architecture.en.svg`) instead of pairing English text with a Chinese image
- The marketplace detail page shows both the Chinese and English diagrams
- Stricter image checks: each README must reference its own language's diagram

### 1.39.0

**中文**

- 英文 README 现在配英文版架构图（以前是中文图配英文说明，割裂）
- 架构图修正：自反馈进化环的回流箭头方向原来不对，现在顺着流向指向起点
- 文档补齐了一节：「执行中发现做法不合适，可以当场改流程」的许可与边界
- 「目的实现」的举例改得更开放（不再让读者以为只有那几项）

**English**

- The English README now ships its own English architecture diagram (it used to pair an English text with a Chinese image)
- Diagram fix: the feedback-loop arrow now points along the flow back to the start
- New section: permission and guardrails for changing the process mid-work when evidence says so
- The "delivering the goal" examples no longer read as an exhaustive list

### 1.38.15

- 架构图修正：自反馈进化环的「度量回流」箭头原来**竖直向上**（路径末段切线垂直），
  看起来像"顶进"①的框底，与曲线流向不一致。改成沿切线左上方收尾，箭头顺流指向 ①
- 规程版本 v1.28 → **v1.29**（改图即改内容；新版本换新标签 `playbook-v1.29`，
  否则 camo 与 jsDelivr 都会继续喂旧图）
- README 中/英的架构图引用同步钉到 `@playbook-v1.29`

### 1.38.14

- 文档对齐（图片引用方式最终定为「jsDelivr + 不可变标签」）：
  - `assets/README.md` 的改图流程从旧的 `?v=` 改为「打 `playbook-v<文档版本>` 标签 → README 钉该标签 → F13–F16 校验」
  - `CONTRIBUTING.md` 说明为什么必须用 CDN + 标签：`@main` 会被边缘缓存成旧图、npm 不解析相对路径、`raw.githubusercontent` 国内不可达（实测本机 0/5 可达）
- 决策依据（实测）：GitHub 上相对路径最好但 npm 页图会裂；raw 绝对 URL 的 Content-Type 正确（`image/svg+xml`）但国内不可达；jsDelivr 标签方案两平台都能看图且可钉死版本

### 1.38.13

- **彻底修 GitHub 显示旧架构图**：README 图片从 `@main?...` 改为钉到不可变标签 **`@playbook-v1.28`**
  - 为什么 `?v=` 不够：jsDelivr 的 `@main` 在各边缘缓存不同步（本地取到新图、GitHub camo 取到旧图），换 query 仍可能命中旧缓存
  - 标签 `playbook-v1.28` 已在远端创建（指向含新 SVG 的提交），jsDelivr 对标签解析为固定提交，永不漂移
- `check-docs` 的 F 检查升级：**F13** 架构图 URL 必须钉到 `@playbook-v<文档版本>`；**F14** 标签与文档版本不一致；**F15** 标签内 SVG 与当前文件不一致（改图后忘打标签）；**F16** 本地缺标签
- 流程固化：以后改架构图 = 改 SVG → 重渲染 → 打 `playbook-v<新版本>` 标签 → 更新 README 引用 → `npm run check`

### 1.38.12

- **修 GitHub 页面显示旧架构图**：README 的图片 URL 加版本参数 `?v=v1.28`
  - 根因：GitHub 用 camo 代理外部图片并按**完整 URL** 缓存；`@main` 路径不变时，SVG 更新后页面仍显示旧图
  - 实测证据：jsDelivr 原地址已是新版（21254 字节、含「执行中实时调整」），但 GitHub 渲染停留在旧版
  - 以后改 SVG 只要换 `?v=` 值（与 `AGENTS.md` 的文档版本一致），camo 即按新 URL 重取
- `check-docs.mjs` 的 F 检查新增 **F13**：README 中/英的架构图 URL 必须带 `?v=<当前文档版本>`，否则报错并说明原因
- `assets/README.md` 的改图流程补「更新 README 的 ?v=」一步

### 1.38.11

- 新增 `scripts/check-docs.mjs` 的 **F 检查：外部资源引用**
  - `screenshots.json`：文件必须存在、必须是栅格图、张数 1–8
  - `assets/icon-180.png`：存在、PNG、正方形（市场条目 icon 指向此处，改名即 404）
  - `docs/assets/architecture.svg`：存在（README 图片源）
  - README（中/英）里的 jsDelivr 图片必须指向仓库内真实文件
  - `package.json` 的 `files` 必须包含 `assets` 与 `playbook`
- 新增 `assets/README.md`：写明两个 assets 目录的分工（`docs/assets/` = 图源，`assets/` = 被外部引用的发布产物）与改图流程、禁止随意改名
- 起因：根 `assets/` 与 `docs/assets/` 同名不同职责，容易被当成重复目录清理/改名，而市场条目与 `screenshots.json` 都直接引用路径

### 1.38.10

- 架构图同步到规程 v1.28（原图停留在 v1.27 之前的概念）：
  - 环标题补「＋执行中实时调整」；环底注补「执行中可再策划（护栏：可回退·不跳验收·非试错）」
  - 流水线头补「执行中可再策划（改动后 A/B 须对新版本重跑）」——对应版本锚定
  - 「五层扫描防漏」→「多层扫描（默认五层）」（与 `01` §1.6 一致）
  - 审计「12 项」标注「可增删」；目的实现小结补「健壮：失败能恢复或降级」「完整：验收逐条对应」
- 展示图 `assets/screenshots/architecture-2480.png` 重新渲染（2480×2020）

### 1.38.9

- 规程 **v1.28**：新增「**实时自反馈控制**」（执行中改做法）
  - 核心 §1 加一段摘要：不只在轮末/下轮才改——过程中一旦有足够证据，就综合反馈、认知、历史与当前目标/未来安排，重新策划「接下来怎么做事」
  - `01-总纲细则.md` 新增 §1.9 完整版：触发条件、可改的控制层（流程/分工/门禁/节奏）、**五条护栏**、与 S1–S6 的关系表、记录与固化、"同类原因反复触发说明基准方案该修"
  - 关键护栏：不是「边试边改」——先策划再改、小步可回退、不可逆与大改动仍升档记录、不得跳过验收审计
- 新增 `docs/workflow/decisions.md`（决策记录模板与入口，此前 §7 只声明了落点却没有文件）

### 1.38.8

- 标题与对外描述统一到总纲：README（中/英）标题改为「**自反馈进化**的多智能体协作工作流 / Self-Evolving Multi-Agent Collaboration Workflow」
- npm `description` 同步重写（原来是泛化品类描述，未体现自我进化）
- GitHub 仓库 description 同步更新
- 说明：标题是"第一反馈点"，只写品类会显得和普通工作流插件无差别；写"自反馈进化"直接点出差异

### 1.38.7

- **对外描述改为先讲总纲**：README（中/英）首段与市场条目描述都以「反馈驱动的自我进化环」开篇，档位/流水线/门禁/经验库降为"执行细则"
  - 起因：用户指出市场卡片与我的状态汇报都只写机制、没体现总纲
  - 市场条目 PR：#19908
- CONTRIBUTING 发布前清单新增一条：「对外描述（README 首段 / 市场条目）先讲总纲再讲机制」

### 1.38.6

- 修打包问题：`bin/cli.mjs` 在 git 里是 `100644`（不可执行），npm publish 时报警并可能丢弃 bin 入口
  —— 已 `chmod +x` + `git update-index --chmod=+x`，并把 `bin` 写法从 `./bin/cli.mjs` 归一为 `bin/cli.mjs`
- 顺带给 `scripts/*.mjs` 补可执行位（便于直接 `./scripts/xxx.mjs` 运行）

### 1.38.5

- 新增仓库提交钩子 `.githooks/pre-commit` + `scripts/install-hooks.mjs`（`npm run hooks:install`）
  - 拦截「改了根文档但忘记 `npm run sync`」：`playbook/` 不一致直接拒绝提交
  - 同时跑文档结构检查（版本/表格/长度/机制）
  - 只跑快速检查，构建/测试/安装自检仍留给 `prepublishOnly`；应急 `git commit --no-verify`
- CONTRIBUTING 补「首次 clone 后装钩子」说明
- 说明：同步策略维持「根文档为唯一事实源，`playbook/` 为提交进仓库的打包载荷」

### 1.38.4

- 规程 **v1.27**：措辞与可扫读性收尾
  - 修 `01`/`02` 由「如」引导产生的病句（「健壮性（如这些都不能…）」→「健壮性：失败条件下也要稳——如…」）
  - 修 `06`「审**评审四问**」重复动词 → 「按**评审四问**逐项过」
  - 核心 §1 健壮性/完整性括注瘦身：保留判据 + 代表例，完整清单留在 `01`（常驻核心保持可扫读）

### 1.38.3

- 规程 **v1.26**：举例改用**「如」前置**（中文「如」本身即非穷举，比「…等」更自然），并补足覆盖面
  - 健壮性：新增「并发竞态、断网、依赖不可用、资源耗尽、部分失败、失败后能恢复或降级」
  - 完整性：新增「回退路径、边界与并发路径、验收标准逐条对应、影响面同步（调用方/依赖方/配置/文档/迁移）」
  - 同步核心 §1、`01` 五项展开、`02` 健壮性
- 顺带：检查器本轮首次发挥作用（抓到 09 表格接续问题 2 次），已修至 A–D 全过

### 1.38.2

- 新增 `scripts/check-docs.mjs`（`npm run check:docs`）并接入 `npm run check` 与 `prepublishOnly`：
  A 版本三处一致 / B 表格连续 / C 核心 ≤8000 字符 / D 机制一致（评审四问含完整性、复盘三问口径、扫描层叫法）/ E 封闭列举提示（仅警告）
- 背景：同类问题反复出现——09 变更记录表被空行截断已发生 3 次、版本号三处不一致、06 评审缺「完整性」、07 复盘三问两套问法
- 规程 v1.25：目的展开括注按性质区分——判据/说明型不加「等」，举例型（健壮性、完整性、必要完善、item1 括注）补「等」；`01` 标题「七个展开」改「七项常见展开（不限于此）」、「判定视角有两个」改「至少有这两个」；另补 `01`/`02`/`03` 五处「等」

### 1.38.1

- 规程文档 **v1.24**：二次通则化 + 一致性修复
  - 「过程层」由「等待/对齐/重复劳动」扩为「工作流/流程设计、任务分配/分工粒度、纪律规则执行、等待、对齐、重复劳动等」（核心 §4 + `01` §1.6 同步）
  - 修**实质性不一致**：`07` §8.2 的复盘三问原先与核心/`03` 是**两套不同问题**，已对齐（最慢/最痛 → 规则该改 → 指标口径）
  - 修**类目缺失**：`06` Lead「评审把关」只写「可行性/合理性/优越性」，缺**完整性**，已改为一律用评审四问
  - `01` 健壮性/完整性/方案要素/可回退，`02` 健壮性/不可逆/升档清单，`03` P0 定义/S0 输入/任务书要素/高风险项/边界清单/门禁内容/真机定义，`04`/`05` 约束/门禁/阻塞信息，`08` 速查卡，均补「等/可增删/或其他类型」
  - `05` 任务板状态标注「可增删」

### 1.38.0

- **规程文档 v1.23：通则化审查**——把「举例当全集」的地方改成「常见/至少…不限于此」，避免 agent 误以为只有那几项
  - 核心：总纲引文**保持逐字保真**，说明移到引文外；目的实现七项标「不限于此」；复盘三问标「至少」；档位「适用」列加「等」；
    新增「无 CI/构建体系的项目用等价验证替代」；升档触发、证据、长任务示例加「等」；产物落点标「默认布局」；「≤12 条」「最近 3 版」标软上限
  - `01`：三类反馈标「起点不是全集」、探索方法「不限于下列」、动作/对象改「至少」、五层扫描改「多层（默认五层）」可增删
  - `02`：路径比较加「等」；`03`：评审四问标「最低集」、12 项审计清单标「默认可增删」、复盘三问「至少」
  - `07`/`08`：反馈归类与「三类都挖」补「其他类型另记」；架构图「七个展开」改为「常见七项展开（不限于此）」
- 展示图按新图重新渲染（2480×2020）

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

- v1.27：措辞与扫读性收尾（修「如」引导病句、核心括注瘦身；完整清单留 `01`）
- v1.26：举例改「如」前置；健壮性/完整性补足覆盖面（并发竞态、断网、依赖不可用、资源耗尽、回退路径、验收逐条对应、影响面同步等）
- v1.25：目的展开括注分性质处理（判据型不加、举例型加「等」）；`01` 标题改「七项常见展开（不限于此）」
- v1.24：二次通则化；修复盘三问两套表述不一致、Lead 评审缺「完整性」；过程层扩展为工作流/任务分配/纪律规则等
- v1.23：通则化审查——例举标注「至少/不限于此」，补「无 CI 项目用等价验证」，架构图注明七项为常见展开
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
