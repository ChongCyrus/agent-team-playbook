/**
 * 注入层的 cordis 接线（与 inject.js 的纯逻辑分开，便于测试）。
 *
 * 两种模式：
 *   - `system`：ctx.systemPrompt.section({ name, order, text, interpolate:false })
 *               → 进 system prompt，**order 精确控制位置**，约束力最强
 *   - `user`  ：agent/pre-step 里把带来源的 user/message 放进本步决策
 *               → 与内置加载器同一形态（可重放 / KV 友好），与用户输入同一步送达，但由本插件掌控内容
 *   - `off`   ：不注入（默认；内置加载器已在工作）
 *
 * 失败一律静默降级：注入是增强能力，不能因为它让正常对话失败。
 */

import { frameInstruction, loadInstructionText, normalizeInjectConfig, workspaceCoreFile } from './inject.js'
import { cwdOf, decideScope, watchAgentTeams } from './scope.js'
import { resolveWorkspaceConfig } from './workspace-config.js'
import { SYSTEM_ORDER_PRESETS } from './config-schema.js'
import { insertAfterClaimed } from './pre-step.js'

/** 构造 user 消息（优先 dsh-llm，缺失则按 inbox 契约本地构造）。 */
export async function loadMessageFactory() {
  try {
    const mod = await import('@deepseek-ai/dsh-llm')
    if (typeof mod.createUserMessage === 'function') return mod.createUserMessage
  } catch {
    /* 落到本地兜底 */
  }
  return (init) => ({
    id: `atp-inject-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    role: 'user',
    content: init.content ?? [],
    ...(init.source === undefined ? {} : { source: init.source }),
  })
}

/**
 * 挂载注入层。返回 { mode, dispose } 或 undefined（未启用/不可用）。
 * @param ctx cordis 上下文
 * @param rawConfig 插件 config
 * @param playbookDir 包含 AGENTS.md 的目录
 */
export async function attachInject(ctx, rawConfig, playbookDir) {
  const base = normalizeInjectConfig(rawConfig)
  const agentTeams = watchAgentTeams(ctx)

  // 每个（工作区）的生效参数：全局 config + 工作区覆盖（见 lib/workspace-config.js）
  const effective = (agent) => resolveWorkspaceConfig(cwdOf(agent), rawConfig)

  /** 注入正文按「内容量 + 字节上限」缓存；参数按工作区不同，不能只算一次。 */
  const textCache = new Map()
  const textFor = (values, cwd) => {
    // 缓存键带上工作区核心文件的 mtime/size：外部（含 bash）改完核心，下一次装配就能读到新内容
    const core = workspaceCoreFile(cwd)
    const fileKey = core === undefined ? 'pkg' : `${core.file}|${core.mtimeMs}|${core.size}`
    // 帧文案随注入角色（system/user）不同，缓存键必须带上 mode，否则切换模式会复用旧帧
    const key = `${fileKey}|${values.injectMode}|${values.injectContent}|${values.injectMaxBytes}`
    const hit = textCache.get(key)
    if (hit !== undefined) return hit
    const raw = loadInstructionText(playbookDir, values.injectContent, values.injectMaxBytes, cwd)
    const text = raw === ''
      ? ''
      : frameInstruction(
        raw,
        values.injectContent === 'core' ? '本机 playbook 核心' : '本机 playbook',
        values.injectMode,
      )
    textCache.set(key, text)
    if (textCache.size > 40) textCache.delete(textCache.keys().next().value)
    return text
  }

  const decide = (agent) => {
    const resolved = effective(agent)
    return { values: resolved.values, scope: decideScope(agent, resolved.values, agentTeams.service) }
  }
  // 同一轮装配里 7 个候选 section 会各自调用 text(context)：按 context 对象缓存一次决策
  // （context 是每次 assembly 新建的，不会跨轮残留，参数改动下一轮即生效）。
  const decisionCache = new WeakMap()
  const decideFor = (context) => {
    const cacheKey = context !== null && typeof context === 'object' ? context : undefined
    if (cacheKey !== undefined) {
      const hit = decisionCache.get(cacheKey)
      if (hit !== undefined) return hit
      const value = decide(context?.agent)
      decisionCache.set(cacheKey, value)
      return value
    }
    return decide(context?.agent)
  }

  const disposers = []

  // ── system 模式：按候选位置预注册 section，装配时按"本会话生效的 systemOrder"决定哪一个出正文 ──
  // section 的 order 在注册时固定，所以这里为每个候选位置各注册一个；非当前值的 section 返回空串
  // （systemPrompt 渲染时会过滤空 section），这样 systemOrder 就能按工作区生效。
  if (typeof ctx.inject === 'function') {
    const candidates = [...new Set([...SYSTEM_ORDER_PRESETS, base.order])].sort((a, b) => a - b)
    try {
      ctx.inject(['systemPrompt'], (inner) => {
        const sp = inner?.systemPrompt
        if (sp === undefined || typeof sp.section !== 'function') {
          ctx.logger?.warn?.('agent-team-playbook: 主机没有 systemPrompt 服务，system 注入不可用（可改用 injectMode: user）')
          return
        }
        for (const order of candidates) {
          try {
            disposers.push(sp.section({
              name: `agent-team-playbook:instructions@${order}`,
              order,
              text: (context) => {
                try {
                  const { values, scope } = decideFor(context)
                  if (!scope.ok || values.injectMode !== 'system') return ''
                  if (Number(values.systemOrder) !== order) return ''
                  const text = textFor(values, cwdOf(context?.agent))
                  return text === '' ? '' : text
                } catch {
                  return ''
                }
              },
              interpolate: false,
            }))
          } catch (error) {
            ctx.logger?.warn?.(`agent-team-playbook: system 注入注册失败（${order}：${error?.message ?? error}）`)
          }
        }
      })
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: system 注入未挂载（${error?.message ?? error}）`)
    }
  }

  // ── user 模式：走 inbox，与内置加载器同形态（同一会话不重复塞全文）────────
  const createUserMessage = await loadMessageFactory()
  const SRC = 'agent-team-playbook-inject'
  const injectedTurn = new WeakMap()
  const injectedOnce = new WeakSet()

  const hasHistoryApi = (agent) => {
    const session = agent?.session
    return session?.surface?.nodes !== undefined && typeof session?.eventAt === 'function'
  }
  const alreadyInHistory = (agent, text) => {
    try {
      const session = agent.session
      for (const seq of session.surface.nodes) {
        const event = session.eventAt(seq)
        if (event?.type !== 'user/message') continue
        const data = event.data ?? {}
        if (data?.source?.kind !== SRC) continue
        const content = data?.content
        if (Array.isArray(content) && content.some((part) => part?.type === 'text' && part.text === text)) return true
      }
      return false
    } catch {
      return false
    }
  }

  const handler = async (payload, next) => {
    const decision = await next()
    try {
      if (decision?.kind === 'reject') return decision
      const { agent, messages } = payload ?? {}
      if (agent === undefined || agent.inbox === undefined) return decision
      const { values, scope } = decide(agent)
      if (!scope.ok || values.injectMode !== 'user') return decision
      const text = textFor(values, cwdOf(agent))
      if (text === '') return decision
      const turn = Number.isFinite(payload?.turn) ? payload.turn : undefined
      const withHistory = hasHistoryApi(agent)
      if (withHistory) {
        if (turn !== undefined && injectedTurn.get(agent) === turn) return decision
      } else if (injectedOnce.has(agent)) {
        return decision
      }
      const claimed = Array.isArray(messages) ? messages : []
      const decided = Array.isArray(decision.messages) ? decision.messages : []
      const seen = [...claimed, ...decided, ...(agent.inbox.nextStep ?? [])].some((m) => m?.source?.kind === SRC)
      if (seen) {
        if (withHistory && turn !== undefined) injectedTurn.set(agent, turn)
        return decision
      }
      if (withHistory && alreadyInHistory(agent, text)) {
        if (turn !== undefined) injectedTurn.set(agent, turn)
        return decision
      }
      if (withHistory) {
        if (turn !== undefined) injectedTurn.set(agent, turn)
      } else {
        injectedOnce.add(agent)
      }
      return insertAfterClaimed(decision, claimed, createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: SRC, form: 'baseline' },
      }))
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: user 注入失败（${error?.message ?? error}）`)
      return decision
    }
  }

  const offPreStep = ctx.on('agent/pre-step', handler)
  disposers.push(() => {
    try {
      if (typeof offPreStep === 'function') offPreStep()
    } catch {
      /* 卸载失败不影响主流程 */
    }
    ctx.off?.('agent/pre-step', handler)
  })

  return {
    mode: 'dynamic',
    order: base.order,
    dispose: () => {
      for (const fn of disposers) {
        try {
          fn()
        } catch {
          /* ignore */
        }
      }
    },
  }
}
