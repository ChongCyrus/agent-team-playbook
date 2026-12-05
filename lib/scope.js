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

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { CORE_FILE, DOCS_DIR, OURS_SIGNATURE } from './install.js'

/** 工作区判定缓存（避免每个 step 都读盘）；路径不存在也会缓存。 */
const CACHE_TTL_MS = 5000
const cache = new Map()

/**
 * 工作区里是否装了本规程。
 * @param {string|undefined} cwd 会话工作区（绝对路径）
 * @returns {boolean}
 */
export function isPlaybookInstalled(cwd) {
  if (typeof cwd !== 'string' || cwd === '') return false
  const now = Date.now()
  const hit = cache.get(cwd)
  if (hit !== undefined && now - hit.at < CACHE_TTL_MS) return hit.installed
  let installed = false
  try {
    const corePath = path.join(cwd, CORE_FILE)
    installed =
      (existsSync(corePath) && readFileSync(corePath, 'utf8').includes(OURS_SIGNATURE))
      || existsSync(path.join(cwd, DOCS_DIR, 'workflow', 'rules', '01-总纲细则.md'))
  } catch {
    installed = false
  }
  cache.set(cwd, { at: now, installed })
  if (cache.size > 200) cache.delete(cache.keys().next().value)
  return installed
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

/**
 * 决定要不要对某个 agent 生效。
 * @param agent 真实 agent（可为 undefined：不作用）
 * @param config 已归一化的插件配置（含 applyToSubagents / applyToTeam）
 * @param agentTeams agentTeams 服务（可为 undefined）
 * @returns {{ok: boolean, kind: 'main'|'team'|'subagent', reason: string, cwd?: string}}
 */
export function decideScope(agent, config, agentTeams) {
  const kind = classifySession(agent, agentTeams)
  if (kind === 'team' && config?.applyToTeam === false) return { ok: false, kind, reason: 'team-disabled' }
  if (kind === 'subagent' && config?.applyToSubagents === false) {
    return { ok: false, kind, reason: 'subagent-disabled' }
  }
  const cwd = cwdOf(agent)
  if (cwd === undefined) return { ok: false, kind, reason: 'no-cwd' }
  if (!isPlaybookInstalled(cwd)) return { ok: false, kind, reason: 'not-installed', cwd }
  return { ok: true, kind, cwd }
}
