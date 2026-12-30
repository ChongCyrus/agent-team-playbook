/**
 * dsh-agent-team-playbook — DSH 命令插件（Host 半身）
 *
 * 只读命令 `/atp`（agent-team-playbook 缩写）：
 *   /atp             摘要（调度、五问、收尾三问、安装方式）
 *   /atp core        核心全文（读完即在本轮遵循）
 *   /atp paths       各分册的绝对路径
 *   /atp config      当前工作区生效参数与来源（诊断）
 *   /atp install     把 playbook 原子安装进当前工作区（已存在同名内容则拒绝）
 *   /atp install force  覆盖同名内容后安装（会先暂存，失败可回滚）
 *   /atp help        用法
 *
 * 命令名刻意取得短而少见：DSH 对重名命令是**硬报错**（插件加载失败），
 * 用 agent-team 这种通用词容易被其他插件或后续官方功能占用。
 *
 * @module lib/index.js
 */
import { readFileSync, existsSync, readdirSync, statSync, renameSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { installAtomic, scan, sortConflicts, CORE_FILE, DOCS_DIR, hasOurSignature } from './install.js'
import { rejectionFor, connectionAdmissionView } from './trust.js'
import { attachDshGo } from './dshgo.js'
import { attachRefresh, normalizeConfig } from './refresh-attach.js'
import { attachInstructionSync } from './instruction-sync.js'
import { attachInject } from './inject-attach.js'
import { detectInstallation } from './scope.js'
import { clearWorkspaceConfig, resolveWorkspaceConfig, saveWorkspaceConfig } from './workspace-config.js'
import { LAYOUT_CORE, coreFileForMode, layoutStatus, readLayout, removeLayout, writeLayout } from './layout.js'
import { applyModeTransition, disableSystemLayout, enableSystemLayout, inspectModeTransition, LAYOUT_CONFLICT_ACTIONS, resolveLayoutConflict, rewriteCoreTitle, syncLayoutWithMode } from './layout-migrate.js'
import { viewModel, saveValues, resetValues } from './config-store.js'

export const name = 'dsh-agent-team-playbook'

/** 只硬依赖命令注册表；工作区目录服务可选，缺失时回退到进程 cwd。 */
export const inject = ['commands']

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PLAYBOOK_DIR = path.join(PACKAGE_ROOT, 'playbook')

const USAGE = [
  '用法：/atp [core|paths|install|polish|arena|audit-refine|help]',
  '',
  '  （无参数）     规程摘要与安装方式',
  '  core           输出核心全文（约 16.5k 字符），读完即在本轮按它协作',
  '  paths          各分册的绝对路径，便于按需查阅',
  '  install        把 playbook 原子安装进当前工作区（有同名内容则拒绝，不覆盖）',
  '  install force  覆盖同名内容后安装（先暂存原件，失败自动回滚）',
  '  polish         持续迭代打磨（附加环节）：多 agents 模拟真实体验、收集全面负面反馈并迭代，直至退出条件',
  '  arena          竞技场与对抗式模式（附加环节）：多方案对抗择优，输出最优方案与得分/排名',
  '  audit-refine   宏观设计审计 → 反馈沉淀 → 优化打磨（附加环节）：审计/诊断后沉淀反馈，经用户决策再优化',
  '  help           显示本说明',
].join('\n')

/** 摘要：纯文本（客户端把命令结果按原样渲染，用 markdown 反而难看）。 */
const SUMMARY = [
  '多智能体协作规程（agent-team-playbook）',
  '',
  '调度：事件 → 任务 → 调度器。每个任务先定「安排」——入口段 / 覆盖段 / 审计深度 / 验证范围 / 时间盒；原则是最小充分 + 风险加成',
  '',
  '动手前：验收标准可判真假？调度安排定了吗（入口/覆盖/审计/验证/时间盒）？方案过五问了吗——可行性 / 合理性 / 完整性 / 可维护性 / 优越性？',
  '',
  '修复型任务：先调查根因再改，不允许「没复现就动手」。',
  '',
  '完成 = 实现 + 自检 + 证据；审计要全面系统并追到根因，别只修表象。',
  '',
  '审计产出的问题分高/中/低：高的本轮内修（按证据回对应段落），中低先给建议再确认或出轮；同一目标内新发现的问题在「并入当前任务 / 开新任务 / 下一轮」中三选一并写理由。',
  '',
  '审计发现问题：先记账继续查，查全后集中策划派活（P0 除外），避免边查边修反复重建。',
  '',
  '每约 7 轮按当前任务去读对应分册，不凭记忆回答细节；不确定就立刻读。',
  '',
  '排优先级看三维度：依赖关系 / 有利关系（做完 A 利于 B 就先做 A）/ 工作量与牵连面。',
  '',
  '收尾三问：哪里最慢？哪里最痛？哪条规则该改？有效经验必须写「已固化到哪」。',
].join('\n')

const INSTALL_HINT = [
  '—',
  '让规程变成每轮的固定上下文（本命令只是按需调用）：',
  '',
  '  /atp install                       装进当前工作区（AGENTS.md + docs/）',
  '  /atp system on|off                  system 布局：把核心改名/还原（避免与原生加载器重复）',
  '  /atp config                         诊断：当前工作区路径、生效参数与来源（排查“设置了没生效”）',
  '  /atp apply 1=覆盖 2=备份 3=改名:x   逐项处理冲突（改名=改你的文件名，内容保留）',
  '  npx dsh-agent-team-playbook init --global               全局指针区块',
  '  npx dsh-agent-team-playbook init --global --inline-core 全局内联核心全文',
].join('\n')

function readPlaybook(rel) {
  const abs = path.join(PLAYBOOK_DIR, rel)
  if (!existsSync(abs)) return undefined
  try {
    return readFileSync(abs, 'utf8')
  } catch {
    return undefined
  }
}

/** 列出分册路径（用于 /atp paths）。 */
function renderPaths(targetDir) {
  const rulesDir = path.join(PLAYBOOK_DIR, 'docs/workflow/rules')
  const lines = ['插件包内置（只读安装源，不是安装位置）：', `核心：${path.join(PLAYBOOK_DIR, 'AGENTS.md')}`, '', '分册：']
  let files = []
  try {
    files = readdirSync(rulesDir).filter((f) => f.endsWith('.md')).sort()
  } catch {
    files = []
  }
  if (files.length === 0) lines.push('  （未找到分册目录）')
  for (const f of files) lines.push(`  ${path.join(rulesDir, f)}`)
  lines.push('', `经验库：${path.join(PLAYBOOK_DIR, 'docs/workflow/practices')}`)
  if (typeof targetDir === 'string' && targetDir !== '') {
    let installed = false
    try { const detected = detectInstallation(targetDir); installed = detected.core || detected.docs } catch { /* 只展示诊断 */ }
    lines.push('', `当前工作区：${targetDir}`, installed ? '已检测到安装（读取/修改请以工作区文件为准）' : '未检测到安装（用 /atp install 或面板安装）')
  }
  return lines.join('\n')
}

/**
 * 解析工作区目录。
 *
 * **刻意不回退到 process.cwd()**：宿主进程的 cwd 可能是应用目录或 $HOME，
 * 拿它当安装目标会写到用户意料之外的地方。拿不到就明确拒绝，让用户改用 CLI 的 --dir。
 *
 * @returns {string | null}
 */
function resolveWorkspace(ctx, invocation) {
  try {
    const wd = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined
    const session = invocation?.agent?.session
    if (wd && typeof wd.get === 'function' && session !== undefined) {
      const dir = wd.get(session)
      if (typeof dir === 'string' && dir.length > 0) return path.resolve(dir)
    }
  } catch {
    /* 服务不可用 → 返回 null，由调用方拒绝 */
  }
  return null
}

/** 明显不该被当作安装目标的位置（防误写）。 */
function isUnsafeTarget(rawDir) {
  const dir = path.resolve(rawDir)
  const dshHome = process.env.DSH_HOME || path.join(process.env.HOME ?? '', '.dsh')
  const exact = [process.env.HOME ?? ''].filter(Boolean).map((p) => path.resolve(p))
  const roots = [PACKAGE_ROOT, dshHome].filter(Boolean).map((p) => path.resolve(p))
  // $HOME 只拦根目录本身（项目常在其下）；插件自身目录与 DSH_HOME 连子树一起拦
  if (exact.includes(dir)) return true
  return roots.some((root) => dir === root || dir.startsWith(root + path.sep))
}

/** 冲突按路径排序后编号，保证 install 与 apply 一致。 */
function numberedConflicts(conflicts) {
  // 排序必须和面板/手机端一致（同一函数），否则「1=覆盖 2=备份」会套错文件
  return sortConflicts(conflicts)
}

/** 冲突属于哪个单元（核心 / 分册）。 */
function unitOfRel(rel) {
  return rel === CORE_FILE ? CORE_FILE : DOCS_DIR
}

/** 解析 /atp apply 的决策串。 */
function parseApplySpec(raw) {
  // 分词：逐字符解析，引号内允许空格（/atp apply 3=改名:"team docs"）
  const tokenize = (text) => {
    const tokens = []
    let cur = ''
    let inQuote = false
    for (const ch of String(text)) {
      if (ch === '"') {
        inQuote = !inQuote
        continue
      }
      if (!inQuote && (/\s/.test(ch) || ch === ',' || ch === '，')) {
        if (cur !== '') tokens.push(cur)
        cur = ''
        continue
      }
      cur += ch
    }
    if (cur !== '') tokens.push(cur)
    return tokens
  }
  const tokens = tokenize(raw)
  const perIndex = new Map()
  const globals = []
  let expectedCount

  for (const tk of tokens) {
    const countMatch = /^count=(\d+)$/i.exec(tk)
    if (countMatch !== null) {
      expectedCount = Number(countMatch[1])
      continue
    }
    const m = /^(\d+|all)=(.+)$/i.exec(tk)
    if (!m) return { error: `无法识别「${tk}」。格式：1=覆盖 / 2=备份 / 3=改名:名字 / all=覆盖` }
    const idx = m[1].toLowerCase()
    const body = m[2].trim()
    const rm = /^(覆盖|overwrite|备份|backup|改名|rename)(?::(.+))?$/i.exec(body)
    if (!rm) return { error: `无法识别的动作「${body}」。可用：覆盖 / 备份 / 改名:名字` }
    const action = /overwrite|覆盖/i.test(rm[1]) ? 'overwrite' : /backup|备份/i.test(rm[1]) ? 'backup' : 'rename'
    const name = rm[2]?.trim()
    if (action === 'rename' && !name) return { error: `改名需要给出新名字：${tk}` }
    if (name !== undefined && !/^[^/\\]+$/.test(name)) return { error: `名字不能含路径分隔符：${name}` }
    if (name === '.' || name === '..') return { error: `名字不能是 . 或 ..` }
    if (idx === 'all') globals.push({ action, name })
    else perIndex.set(Number(idx), { action, name })
  }
  return { perIndex, globals, expectedCount }
}

/** 处理 /atp apply：对当前冲突逐项决定后安装。 */
async function handleApply(ctx, rawInput, invocation, rawConfig) {
  const targetDir = resolveWorkspace(ctx, invocation)
  if (targetDir === null) {
    return { kind: 'error', text: '无法确定当前工作区目录，已拒绝（避免写到你没预期的地方）。' }
  }
  if (isUnsafeTarget(targetDir)) {
    return { kind: 'error', text: `拒绝安装到 ${targetDir}：这看起来是 DSH 主目录或插件自身目录。` }
  }

  const specText = rawInput.replace(/^apply\s*/i, '')
  if (specText.trim() === '') {
    return { kind: 'error', text: `缺少决策。先运行 /atp install 看编号，再 /atp apply 1=覆盖 2=备份 …` }
  }
  const parsed = parseApplySpec(specText)
  if (parsed.error) return { kind: 'error', text: parsed.error }

  const { conflicts } = await scan({ sourceRoot: PLAYBOOK_DIR, targetDir })
  if (conflicts.length === 0) {
    const r = await installAtomic({ sourceRoot: PLAYBOOK_DIR, targetDir, onConflict: 'proceed' })
    return r.ok
      ? { kind: 'success', text: `没有冲突，已安装 ${r.installed.length} 个文件到 ${targetDir}` }
      : { kind: 'error', text: `安装失败：${r.message}` }
  }

  const list = numberedConflicts(conflicts)
  // 编号漂移保护：清单在 install 之后变过，就拒绝执行（否则决策会套到别的文件上）
  if (parsed.expectedCount !== undefined && parsed.expectedCount !== list.length) {
    return {
      kind: 'error',
      text: [
        `冲突清单已变化（当时 ${parsed.expectedCount} 项，现在 ${list.length} 项），已拒绝执行以免套错文件。`,
        '请重新运行 /atp install 或点面板「重新检测」后再决定。',
      ].join('\n'),
    }
  }
  const decisions = []
  const missing = []
  const renameByUnit = new Map()
  for (let i = 0; i < list.length; i += 1) {
    const c = list[i]
    const idx = i + 1
    const d = parsed.perIndex.get(idx) ?? parsed.globals[0]
    if (d === undefined) {
      missing.push(idx)
      continue
    }
    if (d.action === 'rename') {
      const unit = unitOfRel(c.rel)
      const prev = renameByUnit.get(unit)
      if (prev !== undefined && prev !== d.name) {
        return { kind: 'error', text: `同一单元（${unit}）不能改两个名字：${prev} / ${d.name}` }
      }
      renameByUnit.set(unit, d.name)
    }
    decisions.push({ conflict: c, action: d.action })
  }
  if (missing.length > 0) {
    return {
      kind: 'error',
      text: [
        `还有 ${missing.length} 项没决定：${missing.join('、')}`,
        '',
        ...list.map((c, i) => `  ${i + 1}. ${c.rel}（${c.reason}）`),
        '',
        '补齐后再执行，如：/atp apply 1=覆盖 2=备份 3=改名:team-docs',
      ].join('\n'),
    }
  }

  // 「改名」= 改**用户自己的**冲突文件/目录的名字（内容原样保留），
  // 我们仍按标准名字（AGENTS.md + docs/）安装 —— 这样 DSH 的自动注入不受影响。
  const coreRename = renameByUnit.get(CORE_FILE)
  const docsRename = renameByUnit.get(DOCS_DIR)
  if (coreRename !== undefined && docsRename !== undefined && coreRename === docsRename) {
    return { kind: 'error', text: `核心与分册不能改成同一个名字：${coreRename}` }
  }
  for (const [, name] of renameByUnit) {
    if (name === CORE_FILE || name === DOCS_DIR) {
      return { kind: 'error', text: `改名不能与原名相同：${name}（直接选「覆盖」即可）` }
    }
    const probe = path.join(targetDir, name)
    if (existsSync(probe)) return { kind: 'error', text: `改名目标已存在：${name}` }
  }

  const relocations = []
  if (coreRename !== undefined) relocations.push({ from: path.join(targetDir, CORE_FILE), to: path.join(targetDir, coreRename) })
  if (docsRename !== undefined) relocations.push({ from: path.join(targetDir, DOCS_DIR), to: path.join(targetDir, docsRename) })
  // 已被整份改名搬走的单元，不再单独备份其中的文件（那些文件已随目录改名保留）
  const relocatedUnits = new Set(renameByUnit.keys())
  const backupTargets = decisions
    .filter((d) => d.action === 'backup' && !relocatedUnits.has(unitOfRel(d.conflict.rel)))
    .map((d) => d.conflict.target)

  const plan = installPlanFor(targetDir, rawConfig)
  const result = await installAtomic({
    sourceRoot: PLAYBOOK_DIR,
    targetDir,
    coreRel: plan.coreRel,
    onConflict: 'proceed',
    relocations,
    backupTargets,
    backupSuffix: `.bak-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`,
  })

  if (!result.ok) {
    if (result.code === 'busy') return { kind: 'error', text: `未执行：${result.message}（本次没有改动任何文件）` }
    return { kind: 'error', text: `安装失败并已回滚：${result.message}` }
  }

  finalizeInstallPlan(targetDir, plan, rawConfig)
  const lines = [`已安装到：${targetDir}（${result.installed.length} 个文件，核心与分册整体落地）`]
  if (result.backups.length > 0) lines.push(`已备份你的文件（加后缀保留）：${result.backups.map((b) => path.relative(targetDir, b.to)).join('，')}`)
  if ((result.relocations ?? []).length > 0) {
    const moves = result.relocations.map((r) => `${path.relative(targetDir, r.from)} → ${path.basename(r.to)}`)
    lines.push(`已把你的文件改名保留：${moves.join('，')}（内容原样未动）`)
  }
  lines.push('', '规程按标准名字安装（AGENTS.md + docs/），DSH 会自动注入；重载会话后生效。')
  return { kind: 'success', text: lines.join('\n') }
}

/** 安装目标用哪种核心名：新装默认 system；已有显式设置按其模式。旧 AGENTS.md（本规程）先改为布局核心。 */
function installPlanFor(targetDir, rawConfig) {
  const resolved = resolveWorkspaceConfig(targetDir, rawConfig)
  const mode = resolved.hasOverride ? resolved.values.injectMode : 'system'
  const coreRel = coreFileForMode(mode)
  if (coreRel === LAYOUT_CORE && !readLayout(targetDir).active) {
    const playbookCore = path.join(targetDir, LAYOUT_CORE)
    const legacyCore = path.join(targetDir, 'AGENTS.md')
    if (!existsSync(playbookCore) && existsSync(legacyCore)) {
      try {
        const text = readFileSync(legacyCore, 'utf8')
        if (hasOurSignature(text)) renameSync(legacyCore, playbookCore)
      } catch {
        /* 读不了就按普通冲突流程处理 */
      }
    }
  }
  return { resolved, mode, coreRel }
}

/** 安装成功后：写/删布局标记；新装（无覆盖）种下默认模式，保证 UI 与文件布局一致。 */
function finalizeInstallPlan(targetDir, plan, rawConfig) {
  if (plan.coreRel === LAYOUT_CORE) writeLayout(targetDir)
  else removeLayout(targetDir)
  rewriteCoreTitle(path.join(targetDir, plan.coreRel))
  if (!plan.resolved.hasOverride) {
    const current = resolveWorkspaceConfig(targetDir, rawConfig).values
    saveWorkspaceConfig(targetDir, { ...current, injectMode: plan.mode })
  }
}

/** 保存前检查模式切换冲突；未给处理方式 → 返回 409 让 UI 三选一。 */
function handleModeTransition(workspaceDir, currentValues, nextValues, resolution) {
  if (nextValues.injectMode === currentValues.injectMode) return { ok: true, transitioned: false }
  const plan = inspectModeTransition(workspaceDir, nextValues.injectMode)
  if (plan.ok) return { ok: true, transitioned: true }
  if (resolution === undefined || resolution === null) {
    return { ok: false, conflict: { rel: plan.conflict.rel, ours: plan.conflict.ours, options: LAYOUT_CONFLICT_ACTIONS } }
  }
  const resolved = resolveLayoutConflict(plan.conflict, resolution)
  if (!resolved.ok) return { ok: false, error: resolved.error }
  const applied = applyModeTransition(workspaceDir, nextValues.injectMode)
  return applied.ok ? { ok: true, transitioned: true } : { ok: false, error: applied.error }
}

/**
 * `/atp system on|off`：system 布局迁移（核心改名 / 还原）。
 * 文件改动是持久的，所以只在用户明确执行命令时做，并要求签名匹配。
 */
function handleSystem(ctx, rawInput, invocation, rawConfig) {
  const arg = String(rawInput).toLowerCase().replace(/^system\s*/, '').trim()
  const action = arg === 'on' || arg === 'off' ? arg : ''
  if (action === '') {
    return { kind: 'error', text: '用法：/atp system on（核心改名 AGENTS.playbook.md，原生不再注入）或 /atp system off（还原 AGENTS.md）' }
  }
  const targetDir = resolveWorkspace(ctx, invocation)
  if (targetDir === null) return { kind: 'error', text: '无法确定当前工作区目录（请在项目会话里执行）' }
  if (isUnsafeTarget(targetDir)) return { kind: 'error', text: `拒绝操作 ${targetDir}：这看起来是 DSH 主目录或插件自身目录。` }
  const values = resolveWorkspaceConfig(targetDir, rawConfig).values
  if (action === 'on') {
    if (values.injectMode !== 'system') {
      return { kind: 'error', text: '启用 system 布局前，请先把本工作区的注入方式设为 system（否则原生和本插件都不注入，规则会丢）。' }
    }
    const r = enableSystemLayout(targetDir)
    if (!r.ok) return { kind: 'error', text: `未启用：${r.error}` }
    return {
      kind: 'success',
      text: [
        `已启用 system 布局：${targetDir}`,
        `  AGENTS.md → ${r.core}（原生 dsh-agent-instructions 不会再注入本规程核心）`,
        '  本插件的 system 注入继续生效；~/.dsh/AGENTS.md、CLAUDE.md 等其它指令仍由原生注入。',
        '  切回非 system 模式时会自动还原 AGENTS.md。',
      ].join('\n'),
    }
  }
  const r = disableSystemLayout(targetDir)
  if (!r.ok) return { kind: 'error', text: `未还原：${r.error}` }
  if (r.already) return { kind: 'success', text: '当前没有启用 system 布局，无需还原。' }
  const warn = values.injectMode === 'system' ? '\n注意：本工作区仍是 system 模式，还原后会与原生重复；建议同时把注入方式改回 off。' : ''
  return { kind: 'success', text: `已还原 ${targetDir}/AGENTS.md。${warn}` }
}

/**
 * `/atp config`：只读诊断——当前工作区、生效参数、来源（工作区覆盖/内置默认）、布局状态。
 * 用于排查“面板设置了但实际没生效”（最常见原因是保存进了别的工作区）。
 */
function handleConfigState(ctx, invocation, rawConfig) {
  const targetDir = resolveWorkspace(ctx, invocation)
  if (targetDir === null) return { kind: 'error', text: '无法确定当前工作区目录（请在项目会话里执行）' }
  const resolved = resolveWorkspaceConfig(targetDir, rawConfig)
  const layout = layoutStatus(targetDir)
  const v = resolved.values
  return {
    kind: 'success',
    text: [
      `工作区：${targetDir}`,
      `参数来源：${resolved.hasOverride ? '本工作区覆盖（workspace-config.json）' : '内置默认（该工作区没有覆盖）'}`,
      `布局：${layout.active ? 'system 布局（核心 ' + layout.core + '）' : '标准（AGENTS.md）'}`,
      '',
      `refreshEnabled=${v.refreshEnabled}`,
      `refreshIntervalTurns=${v.refreshIntervalTurns}`,
      `injectMode=${v.injectMode}`,
      `systemOrder=${v.systemOrder}`,
      `injectContent=${v.injectContent}`,
      `injectMaxBytes=${v.injectMaxBytes}`,
      `applyToSubagents=${v.applyToSubagents}`,
      `applyToTeam=${v.applyToTeam}`,
      '',
      resolved.hasOverride ? '' : '提示：如果面板保存后这里仍显示默认值，说明保存到了别的工作区。',
    ].filter(Boolean).join('\n'),
  }
}

async function handleInstall(ctx, rawInput, invocation, rawConfig) {
  const force = /\bforce\b|\b--force\b/i.test(rawInput)
  const targetDir = resolveWorkspace(ctx, invocation)

  if (targetDir === null) {
    return {
      kind: 'error',
      text: [
        '无法确定当前工作区目录，已拒绝安装（避免写到你没预期的地方）。',
        '',
        '请改用命令行并显式指定目录：',
        '  npx dsh-agent-team-playbook init --dir <你的项目路径>',
      ].join('\n'),
    }
  }
  if (isUnsafeTarget(targetDir)) {
    return {
      kind: 'error',
      text: `拒绝安装到 ${targetDir}：这看起来是 DSH 主目录或插件自身目录。请先在项目里打开会话，或用 CLI 的 --dir。`,
    }
  }

  const plan = installPlanFor(targetDir, rawConfig)
  const result = await installAtomic({
    sourceRoot: PLAYBOOK_DIR,
    targetDir,
    coreRel: plan.coreRel,
    onConflict: force ? 'overwrite' : 'error',
  })
  if (result.ok) finalizeInstallPlan(targetDir, plan, rawConfig)

  if (!result.ok) {
    if (result.code === 'conflict') {
      const list = numberedConflicts(result.conflicts)
      const rows = list.map((c, i) => `  ${i + 1}. ${c.rel}（${c.reason}）`)
      return {
        kind: 'error',
        text: [
          `未安装：${targetDir} 有 ${list.length} 处同名内容。`,
          '',
          ...rows,
          '',
          '逐项决定后安装（动作：覆盖 / 备份（你的文件加后缀保留） / 改名:新名（把你的文件改名保留，规程仍按标准名安装））：',
          `  /atp apply count=${list.length} ${list.map((_, i) => `${i + 1}=覆盖`).join(' ')}`,
          '  例：/atp apply 1=备份 2=改名:team-docs',
          '',
          '或一次性覆盖：/atp install force',
        ].join('\n'),
      }
    }
    if (result.code === 'busy') return { kind: 'error', text: `未执行：${result.message}（本次没有改动任何文件）` }
    return { kind: 'error', text: `安装失败并已回滚：${result.message}` }
  }

  const core = result.installed.find((f) => f.endsWith('AGENTS.playbook.md') || f.endsWith('AGENTS.md')) ?? plan.coreRel
  const docCount = result.installed.filter((f) => f.startsWith('docs/')).length
  return {
    kind: 'success',
    text: [
      `已安装到：${targetDir}`,
      `  ${core} + docs/（${docCount} 个文件），核心与分册作为整体一起落地`,
      '',
      plan.coreRel === LAYOUT_CORE
        ? 'system 布局：核心写为 AGENTS.playbook.md（原生不再重复注入），本工作区默认注入方式为 system。'
        : '工作区 AGENTS.md 会被 DSH 每轮自动注入，重载会话后生效。',
    ].join('\n'),
  }
}

/**
 * 命令处理器。
 * @returns {Promise<{kind: 'success'|'error', text: string}>|{kind:'success'|'error', text:string}}
 */
function handleCommand(ctx, invocation, rawConfig) {
  const raw = String(invocation?.rawInput ?? '').trim()
  const sub = raw.toLowerCase()

  if (sub === '' || sub === 'summary') {
    return { kind: 'success', text: `${SUMMARY}\n\n${INSTALL_HINT}` }
  }
  if (sub === 'help' || sub === '?') return { kind: 'success', text: USAGE }
  if (sub === 'paths') return { kind: 'success', text: renderPaths(resolveWorkspace(ctx, invocation)) }
  if (sub === 'core' || sub === 'full') {
    const core = readPlaybook('AGENTS.md')
    if (core === undefined) return { kind: 'error', text: `未找到核心文件：${path.join(PLAYBOOK_DIR, 'AGENTS.md')}` }
    return { kind: 'success', text: core }
  }
  if (sub === 'install' || sub.startsWith('install ')) return handleInstall(ctx, raw, invocation, rawConfig)
  if (sub === 'system' || sub.startsWith('system ')) return handleSystem(ctx, raw, invocation, rawConfig)
  if (sub === 'config' || sub.startsWith('config ')) return handleConfigState(ctx, invocation, rawConfig)
  if (sub === 'apply' || sub.startsWith('apply ')) return handleApply(ctx, raw, invocation, rawConfig)
  if (sub === 'polish' || sub.startsWith('polish ')) {
    const extra = raw.slice('polish'.length).trim()
    return {
      kind: 'success',
      text: [
        '【附加环节 · 持续迭代打磨 / 持续迭代打磨】按 docs/workflow/extras.md §1 执行，或调用技能 playbook-polish。',
        extra === '' ? '请先确认退出条件：打磨次数上限 / 时间上限 / 质量线（Lead 询问用户后写入任务书）。' : `用户指定的附加要求：${extra}`,
        '步骤：用户组 lanes 多 agents 模拟真实用户体验与操作流程 → 收集系统性全面负面反馈（合理性/无遗漏/信息实质合理/无 bug/视觉审美/效率等待/操作便利性等）→ 每轮一次性全部检查后统一优化 → 记录得分/问题/遗留 → 循环至退出条件。',
      ].join('\n'),
    }
  }
  if (sub === 'arena' || sub.startsWith('arena ')) {
    const extra = raw.slice('arena'.length).trim()
    return {
      kind: 'success',
      text: [
        '【附加环节 · 竞技场与对抗式模式】按 docs/workflow/extras.md §2 执行，或调用技能 playbook-arena。',
        extra === '' ? '适用于重要任务 / 项目第一次设计 / 架构与技术栈等重大决策（此类任务强制）。' : `用户指定的附加要求：${extra}`,
        '步骤：多个候选方案 → 多轮对抗评审与挑战 → 组合、择优合并 → 直至没有问题达到最优 → 输出最优方案/决策 + 各方面得分/排名。',
      ].join('\n'),
    }
  }
  if (sub === 'audit-refine' || sub.startsWith('audit-refine ')) {
    const extra = raw.slice('audit-refine'.length).trim()
    return {
      kind: 'success',
      text: [
        '【附加环节 · 宏观设计审计 → 反馈沉淀 → 优化打磨】按 docs/workflow/extras.md §4 执行，或调用技能 playbook-audit-refine。',
        extra === '' ? '先明确用户提出的审计 / 优化方面，以及所涉及、牵连的机制与宏观设计文档。' : `用户指定的附加要求：${extra}`,
        '步骤：单或多 agents 针对性、相关性、由粗到细审计与诊断（正确性/合理性/符合设计/副作用/优越性/完整性/边界/防御性/可维护性/较大缺陷）→ 沉淀正负面反馈与优化方向 → 经用户决策 → 优化实现并复审验证。',
      ].join('\n'),
    }
  }

  return { kind: 'error', text: `未知参数：${raw}\n\n${USAGE}` }
}

/**
 * 只读状态接口的 handler（供 Web 面板调用）。
 *
 * 安全边界：
 *   - 平台在 handler 之前已做 Host/Origin 校验与会话凭据校验（非白名单路由一律鉴权）
 *   - 本 handler 只报告"我们关心的几个相对路径是否存在"，不做任意目录列举
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
/** 读 JSON 请求体（上限 16 KiB，防止畸形/超大请求）。 */
function readJsonBody(req, limitBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    let tooLarge = false
    let settled = false
    const chunks = []
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    const done = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limitBytes) {
        // 不要中途 destroy——那会让客户端收到 fetch failed 而非 400。
        // 继续消费但丢弃，末尾统一拒绝。
        tooLarge = true
        chunks.length = 0
        return
      }
      chunks.push(chunk)
    })
    // 客户端中途断开/请求被取消：必须让 Promise 有个结论，否则每断一次就挂一个 pending
    req.on('aborted', () => fail(new Error('请求已取消')))
    req.on('close', () => {
      if (!req.complete) fail(new Error('请求已中断'))
    })
    req.on('end', () => {
      if (settled) return
      if (tooLarge) return fail(new Error(`请求体过大（上限 ${limitBytes} 字节）`))
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim() === '') return done({})
      try {
        const parsed = JSON.parse(text)
        if (parsed === null || typeof parsed !== 'object') fail(new Error('必须是 JSON 对象'))
        else done(parsed)
      } catch (error) {
        fail(new Error(`不是合法 JSON：${error.message}`))
      }
    })
    req.on('error', reject)
  })
}

export function createStatusHandler({ connection, ctx, rawConfig } = {}) {
  /** 参数视图：全局配置 + 指定工作区的覆盖（参数按工作区独立）。 */
  const viewFor = (cwd) => {
    const base = viewModel(ctx, rawConfig)
    const resolved = resolveWorkspaceConfig(cwd, rawConfig)
    return {
      ...base,
      values: resolved.values,
      scope: {
        cwd: resolved.cwd,
        hasOverride: resolved.hasOverride,
        globalValues: resolved.globalValues,
      },
      layout: layoutStatus(resolved.cwd ?? ''),
    }
  }
  return async function statusHandler(req, res) {
    const send = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(payload))
    }
    // 准入校验：本路由比内核的 /api 更长，会抢在 connection 服务之前执行，必须自己把关。
    // 传入的可能是准入视图、也可能直接是 connection 服务，统一包一层（幂等）。
    const rejection = rejectionFor(req, connectionAdmissionView(() => connection))
    if (rejection !== undefined) {
      return send(rejection, { ok: false, error: rejection === 503 ? 'admission unavailable' : 'forbidden' })
    }
    const method = String(req.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'POST') {
      res.setHeader?.('allow', 'GET, POST')
      return send(405, { ok: false, error: 'method not allowed' })
    }
    // 写参数：POST /config，body = { patch: {...} } 或 { reset: true }
    if (method === 'POST') {
      const url0 = new URL(req.url ?? '/', 'http://localhost')
      if (!url0.pathname.endsWith('/config')) return send(404, { ok: false, error: 'not found' })
      try {
        const body = await readJsonBody(req)
        if (Array.isArray(body)) return send(400, { ok: false, error: '请求体必须是 JSON 对象' })
        if (body.reset !== undefined && typeof body.reset !== 'boolean') {
          return send(400, { ok: false, error: 'reset 必须是布尔值' })
        }
        // 写目标：默认「本工作区」（不同项目参数独立）；scope='global' 或没有合法 cwd 时写全局
        let workspaceDir
        if (typeof body.cwd === 'string' && body.cwd !== '') {
          try {
            const dir = path.resolve(body.cwd)
            if (statSync(dir).isDirectory()) workspaceDir = dir
          } catch {
            workspaceDir = undefined
          }
        }
        const targetWorkspace = body.scope !== 'global' && workspaceDir !== undefined
        if (body.reset === true) {
          if (targetWorkspace) {
            const before = resolveWorkspaceConfig(workspaceDir, rawConfig).values
            const transition = handleModeTransition(workspaceDir, before, { ...before, injectMode: 'off' }, body.layoutResolution)
            if (transition.ok === false) {
              return transition.error === undefined
                ? send(409, { ok: false, code: 'layout-conflict', conflict: transition.conflict })
                : send(400, { ok: false, error: transition.error })
            }
            const cleared = clearWorkspaceConfig(workspaceDir)
            const resolved = resolveWorkspaceConfig(workspaceDir, rawConfig)
            const layout = syncLayoutWithMode(workspaceDir, resolved.values, before)
            return send(200, { ok: true, scope: 'workspace', cleared, values: resolved.values, layout })
          }
          const result = await resetValues(ctx)
          return send(result.ok ? 200 : 400, { ...result, scope: 'global' })
        }
        const patch = body.patch ?? {}
        if (patch !== null && (typeof patch !== 'object' || Array.isArray(patch))) {
          return send(400, { ok: false, error: 'patch 必须是 { 参数名: 值 } 形式的对象' })
        }
        if (targetWorkspace) {
          const current = resolveWorkspaceConfig(workspaceDir, rawConfig).values
          const nextValues = { ...current, ...patch }
          const transition = handleModeTransition(workspaceDir, current, nextValues, body.layoutResolution)
          if (transition.ok === false) {
            return transition.error === undefined
              ? send(409, { ok: false, code: 'layout-conflict', conflict: transition.conflict })
              : send(400, { ok: false, error: transition.error })
          }
          const saved = saveWorkspaceConfig(workspaceDir, nextValues)
          if (!saved.ok) return send(400, { ok: false, error: saved.error })
          const resolved = resolveWorkspaceConfig(workspaceDir, rawConfig)
          const layout = syncLayoutWithMode(workspaceDir, resolved.values, current)
          return send(200, { ok: true, scope: 'workspace', values: resolved.values, layout })
        }
        const result = await saveValues(ctx, patch)
        return send(result.ok ? 200 : 400, { ...result, scope: 'global' })
      } catch (error) {
        return send(400, { ok: false, error: `参数无效：${error?.message ?? error}` })
      }
    }
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const cwd = url.searchParams.get('cwd')
      if (cwd === null || cwd === '') {
        return send(200, {
          ok: true,
          connected: true,
          needsCwd: true,
          playbookDir: PLAYBOOK_DIR,
          config: viewFor(undefined),
        })
      }
      let targetDir
      try {
        targetDir = path.resolve(cwd)
      } catch {
        return send(400, { ok: false, error: 'cwd 无法解析（路径过长或含非法字符）' })
      }
      let isDir = false
      try {
        isDir = statSync(targetDir).isDirectory()
      } catch {
        isDir = false
      }
      if (!isDir) return send(400, { ok: false, error: 'cwd 不存在或不是目录' })
      const { conflicts } = await scan({ sourceRoot: PLAYBOOK_DIR, targetDir })
      // 已安装判定按内容特征（支持改名安装），而不是"路径存在"
      const detected = detectInstallation(targetDir)
      const coreOurs = detected.core
      const docsOurs = detected.docs
      return send(200, {
        ok: true,
        connected: true,
        cwd: targetDir,
        installed: coreOurs || docsOurs,
        coreInstalled: coreOurs,
        docsInstalled: docsOurs,
        conflicts: sortConflicts(conflicts).map((c) => ({ rel: c.rel, reason: c.reason, ours: c.ours === true })),
        config: viewFor(targetDir),
      })
    } catch (error) {
      return send(500, { ok: false, error: String(error?.message ?? error) })
    }
  }
}

/**
 * Plugin entry point.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx, config) {
  // Web 面板用的只读接口。
  // 防御：精简 composition 可能没有 inject/webServer/effect —— 静默跳过，不影响命令注册。
  // connection 可能在插件加载后才发布，所以传 thunk 按请求读取
  const optionalService = (name) => (typeof ctx.get === 'function' ? ctx.get(name) : undefined)
  // DSH 0.3.0 / Cordis 4：调用 connection.admit() 会访问嵌套服务 connection.authentication，
  // 必须先从注入该服务的 scope 取 connection；否则（没有 inject）会抛
  // "cannot get property connection.authentication without inject"，所有请求被当成 503 admission unavailable。
  let scopedConnectionContext
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['connection', 'connection.authentication'], (scoped) => {
        scopedConnectionContext = scoped
      })
    } catch {
      /* 旧版宿主没有该服务时退回 ctx.get('connection') */
    }
  }
  const readConnection = () => {
    if (scopedConnectionContext !== undefined) {
      try {
        return scopedConnectionContext.get('connection')
      } catch {
        /* 回退到旧路径 */
      }
    }
    return optionalService('connection')
  }
  const fenceConnection = connectionAdmissionView(readConnection)
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['webServer'], (scoped) => {
        const server = scoped?.webServer
        const handler = createStatusHandler({ connection: fenceConnection, ctx, rawConfig: config })
        const register = () => server.register({ kind: 'prefix', path: '/api/agent-team-playbook', handler })
        if (typeof scoped?.effect === 'function') scoped.effect(register, 'agent-team-playbook: status api')
        else register()
      })
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: 状态接口未挂载（${error?.message ?? error}）`)
    }
  }

  // dsh-go 手机原生界面（仅装了桥接的主机上生效；Web-only 主机上不会激活）
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['dshGo'], (scoped) => attachDshGo(scoped, { playbookDir: PLAYBOOK_DIR, rawConfig: config }))
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: 原生界面未挂载（${error?.message ?? error}）`)
    }
  }

  // 可配置注入层（role / order）：默认 off（内置 dsh-agent-instructions 已在工作）。
  // 显式选 system 模式时，应先在内置加载器上 disable，避免双份注入。
  try {
    const maybeInject = attachInject(ctx, config, PLAYBOOK_DIR)
    if (maybeInject !== undefined && typeof maybeInject.catch === 'function') {
      maybeInject
        .then((r) => { if (r !== undefined) ctx.logger?.info?.(`agent-team-playbook: 注入模式 ${r.mode}（order=${r.order ?? 'n/a'}）`) })
        .catch((error) => ctx.logger?.warn?.(`agent-team-playbook: 注入层未挂载（${error?.message ?? error}）`))
    }
  } catch (error) {
    ctx.logger?.warn?.(`agent-team-playbook: 注入层未挂载（${error?.message ?? error}）`)
  }

  // 定期「重读规程」提醒：对抗 AGENTS.md 常驻过长导致的注意力衰减。
  // 纯叠加，不改内置 dsh-agent-instructions 的加载/注入形式；失败静默降级。
  try {
    const refreshConfig = normalizeConfig(config)
    // 恒定挂载：开关与间隔按「当前工作区生效参数」在回调里判定（支持按工作区独立）
    const maybe = attachRefresh(ctx, refreshConfig, config)
    if (maybe !== undefined && typeof maybe.catch === 'function') {
      maybe.catch((error) => ctx.logger?.warn?.(`agent-team-playbook: 重读提醒未挂载（${error?.message ?? error}）`))
    }
  } catch (error) {
    ctx.logger?.warn?.(`agent-team-playbook: 重读提醒未挂载（${error?.message ?? error}）`)
  }

  // 指令文件“会话外改动”提醒（A+B 的 B）：只在 injectMode=off 的已装规程工作区生效
  try {
    const maybeSync = attachInstructionSync(ctx, config)
    if (maybeSync !== undefined && typeof maybeSync.catch === 'function') {
      maybeSync.catch((error) => ctx.logger?.warn?.(`agent-team-playbook: 指令同步提醒未挂载（${error?.message ?? error}）`))
    }
  } catch (error) {
    ctx.logger?.warn?.(`agent-team-playbook: 指令同步提醒未挂载（${error?.message ?? error}）`)
  }

  // 可选技能：/playbook-polish、/playbook-arena、/playbook-audit-refine（用户可直接用手势调用；模型不自动选，避免目录常驻）
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['skills'], (scoped) => {
        const skills = scoped?.skills
        if (skills === undefined || typeof skills.register !== 'function') return
        for (const [name, file] of [
          ['playbook-polish', 'playbook-polish'],
          ['playbook-arena', 'playbook-arena'],
          ['playbook-audit-refine', 'playbook-audit-refine'],
        ]) {
          try {
            const full = path.join(PACKAGE_ROOT, 'skills', file, 'SKILL.md')
            const text = readFileSync(full, 'utf8')
            const desc = /^description:\s*(.+)$/m.exec(text.split('---', 3)[1] ?? '')?.[1] ?? name
            const content = text.replace(/^---[\s\S]*?---\s*/u, '')
            const dispose = skills.register({
              name,
              description: desc,
              source: 'bundled',
              provider: 'agent-team-playbook',
              path: full,
              content,
              invocation: { modelInvocable: false, userInvocable: true },
            })
            if (typeof scoped?.effect === 'function' && typeof dispose === 'function') scoped.effect(() => dispose, `agent-team-playbook: skill ${name}`)
          } catch (error) {
            ctx.logger?.warn?.(`agent-team-playbook: skill ${name} 注册失败（${error?.message ?? error}）`)
          }
        }
      })
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: 技能未挂载（${error?.message ?? error}）`)
    }
  }

  try {
    ctx.commands.register({
      definitionId: 'dsh-agent-team-playbook',
      name: 'atp',
      description: '多智能体协作规程（agent-team-playbook）：摘要 / 核心全文 / 分册路径 / 安装到工作区',
      input: { hint: '[core|paths|install|polish|arena|audit-refine|help]' },
      handler: (invocation) => handleCommand(ctx, invocation, config),
    })
  } catch (error) {
    ctx.logger?.warn?.(`agent-team-playbook: /atp 命令注册失败（${error?.message ?? error}）`)
  }
}

/** 供测试直接调用。 */
export { handleCommand as _handleCommand, PLAYBOOK_DIR as _PLAYBOOK_DIR }
