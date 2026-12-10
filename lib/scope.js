/**
 * 「作用范围」判定：本插件要不要作用到某个会话/agent。
 *
 * 两个原则（都是用户明确要求的）：
 *   1. **只作用于"装了规程的工作区"**：AGENTS.md 里有本规程签名，或分册已存在。
 *      没装规程的项目完全按用户自己的 DSH 组织，本插件不注入、不提醒（零破坏）。
 *   2. **子代理 / Agent Teams 队友可分别开关**：两个布尔参数（默认都开），
 *      UI（Web 参数设置 / 手机「协作规程参数」）可直接改。
 *
 * 判定失败一律"不作用"（fail-closed）：宁可少注入，也不要把别人的会话搞脏。
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { CORE_FILE, DOCS_DIR, hasOurSignature } from './install.js'
import { CORE_FILE as LAYOUT_STANDARD_CORE, LAYOUT_CORE } from './layout.js'

/** 工作区判定缓存（避免每个 step 都读盘）；路径不存在也会缓存。 */
const CACHE_TTL_MS = 5000
const cache = new Map()

const MAX_SNIFF_BYTES = 1024 * 1024
const DOCS_MARKER_REL = path.join('workflow', 'rules', '01-总纲细则.md')
const DOCS_MARKER_TEXT = '# 01 · 总纲细则'
const SKIP_DIRS = new Set(['node_modules', '.git', '.dsh'])

/** 读小文件并判断是否含特征串；读不到/太大一律 false。 */
function fileHasOurSignature(file) {
  try {
    const info = statSync(file)
    if (!info.isFile() || info.size > MAX_SNIFF_BYTES) return false
    return hasOurSignature(readFileSync(file, 'utf8'))
  } catch {
    return false
  }
}

function fileContains(file, needle) {
  try {
    const info = statSync(file)
    if (!info.isFile() || info.size > MAX_SNIFF_BYTES) return false
    return readFileSync(file, 'utf8').includes(needle)
  } catch {
    return false
  }
}

/**
 * 探测工作区里的安装状态（**按内容特征**，不看路径是否存在）。
 *
 * 支持改名安装：核心可改名（只在 AGENTS.md 里找不到时看分册），分册目录也可改名
 * （在 cwd 下一级目录里找 `<目录>/workflow/rules/01-总纲细则.md` 且内容含标题特征）。
 *
 * @param {string|undefined} cwd 会话工作区
 * @returns {{core: boolean, docs: boolean, docsDir?: string}}
 */
export function detectInstallation(cwd) {
  if (typeof cwd !== 'string' || cwd === '' || !path.isAbsolute(cwd)) return { core: false, docs: false }
  const now = Date.now()
  const hit = cache.get(cwd)
  if (hit !== undefined && now - hit.at < CACHE_TTL_MS) return hit.value

  let core = false
  let docs = false
  let docsDir
  try {
    core = fileHasOurSignature(path.join(cwd, LAYOUT_CORE)) || fileHasOurSignature(path.join(cwd, LAYOUT_STANDARD_CORE))
    // 分册目录可能被改名：查 cwd 下一级目录（限制数量，跳过明显无关目录）
    let level1 = []
    if (existsSync(cwd)) {
      level1 = readdirSync(cwd, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.'))
        .slice(0, 200)
        .map((entry) => entry.name)
    }
    for (const name of ['docs', ...level1]) {
      const marker = path.join(cwd, name, DOCS_MARKER_REL)
      if (!existsSync(marker)) continue
      if (fileContains(marker, DOCS_MARKER_TEXT)) {
        docs = true
        docsDir = name
        break
      }
    }
  } catch {
    core = false
    docs = false
  }
  const value = { core, docs, ...(docsDir === undefined ? {} : { docsDir }) }
  cache.set(cwd, { at: now, value })
  if (cache.size > 200) cache.delete(cache.keys().next().value)
  return value
}

/**
 * 工作区里是否装了本规程。
 * @param {string|undefined} cwd 会话工作区（绝对路径）
 * @returns {boolean}
 */
export function isPlaybookInstalled(cwd) {
  const info = detectInstallation(cwd)
  return info.core || info.docs
}

/** 测试用：清空工作区判定缓存。 */
export function resetScopeCache() {
  cache.clear()
}

/** 取会话 header（防御：拿不到就当空对象）。 */
const headerOf = (agent) => {
  try {
    return agent?.session?.header ?? {}
  } catch {
    return {}
  }
}

/** 会话工作区目录（真实会话 header.cwd 最可靠）。 */
export function cwdOf(agent) {
  const header = headerOf(agent)
  if (typeof header.cwd === 'string' && header.cwd !== '') return header.cwd
  return typeof agent?.cwd === 'string' && agent.cwd !== '' ? agent.cwd : undefined
}

/**
 * 可选订阅 `agentTeams` 服务（只有装了 Agent Teams 的主机才有）。
 * 不声明成硬依赖：没有这个服务时退化为「按 session header 判断普通子代理」。
 * @param ctx cordis 上下文
 * @returns {{service: any}}
 */
export function watchAgentTeams(ctx) {
  const holder = { service: undefined }
  try {
    if (typeof ctx?.inject === 'function') {
      ctx.inject(['agentTeams'], (scope) => {
        holder.service = scope?.agentTeams
      })
    }
  } catch {
    /* 没有该服务：忽略 */
  }
  return holder
}

/**
 * 会话类型：'main' 主会话（含 Team Lead）/ 'team' 队友 / 'subagent' 普通子代理。
 * @param agent
 * @param agentTeams agentTeams 服务（可为 undefined）
 */
export function classifySession(agent, agentTeams) {
  if (agent === undefined || agent === null) return 'main'
  try {
    const membership = agentTeams?.tryMembership?.(agent)
    if (membership?.role === 'lead') return 'main'
    if (membership?.role === 'teammate') return 'team'
  } catch {
    /* 判定失败：继续看 header */
  }
  const header = headerOf(agent)
  if (header.origin === 'subagent') return 'subagent'
  if (typeof header.delegationDepth === 'number' && header.delegationDepth > 0) return 'subagent'
  return 'main'
}

/** 关掉的判定：接受布尔 false，也接受手写 patch 里的字符串 'false'。 */
const isOff = (value) => value === false || value === 'false'

/**
 * 决定要不要对某个 agent 生效。
 * @param agent 真实 agent（可为 undefined：不作用）
 * @param config 已归一化的插件配置（含 applyToSubagents / applyToTeam）
 * @param agentTeams agentTeams 服务（可为 undefined）
 * @returns {{ok: boolean, kind: 'main'|'team'|'subagent', reason: string, cwd?: string}}
 */
export function decideScope(agent, config, agentTeams) {
  const kind = classifySession(agent, agentTeams)
  if (kind === 'team' && isOff(config?.applyToTeam)) return { ok: false, kind, reason: 'team-disabled' }
  if (kind === 'subagent' && isOff(config?.applyToSubagents)) {
    return { ok: false, kind, reason: 'subagent-disabled' }
  }
  const cwd = cwdOf(agent)
  if (cwd === undefined) return { ok: false, kind, reason: 'no-cwd' }
  if (!isPlaybookInstalled(cwd)) return { ok: false, kind, reason: 'not-installed', cwd }
  return { ok: true, kind, cwd }
}
