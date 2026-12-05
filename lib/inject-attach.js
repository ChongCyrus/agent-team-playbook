/**
 * 注入层的 cordis 接线（与 inject.js 的纯逻辑分开，便于测试）。
 *
 * 两种模式：
 *   - `system`：ctx.systemPrompt.section({ name, order, text, interpolate:false })
 *               → 进 system prompt，**order 精确控制位置**，约束力最强
 *   - `user`  ：agent/pre-step 里 inbox.prepend 一条带来源的 user/message
 *               → 与内置加载器同一形态（可重放 / KV 友好），但由本插件掌控内容
 *   - `off`   ：不注入（默认；内置加载器已在工作）
 *
 * 失败一律静默降级：注入是增强能力，不能因为它让正常对话失败。
 */

import { frameInstruction, loadInstructionText, normalizeInjectConfig } from './inject.js'
import { decideScope, watchAgentTeams } from './scope.js'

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
  const cfg = normalizeInjectConfig(rawConfig)
  if (cfg.mode === 'off') return undefined

  const raw = loadInstructionText(playbookDir, cfg.content, cfg.maxBytes)
  if (raw === '') {
    ctx.logger?.warn?.('agent-team-playbook: 注入内容为空（找不到 AGENTS.md？），跳过注入')
    return undefined
  }
  const text = frameInstruction(raw, cfg.content === 'core' ? '本机 playbook 核心' : '本机 playbook')

  // 作用范围：只对"装了规程的工作区"生效；子代理 / 团队队友可分别关闭（见 lib/scope.js）
  const agentTeams = watchAgentTeams(ctx)
  const gate = (agent) => decideScope(agent, rawConfig ?? {}, agentTeams.service)

  // ── system 模式：进 system prompt，order 决定位置 ────────────────────
  //
  // 必须用 `ctx.inject(['systemPrompt'], …)` 反应式取服务：
  // cordis 里**未在 inject 里声明的服务，`ctx.get(name)` 拿不到**（返回 undefined），
  // 而 systemPrompt 是否已注册还取决于组装顺序。早期实现直接 `ctx.get` 在真实主机上
  // 恒为 undefined → system 注入静默不生效（单元测试用假 ctx 测不出来，实测才发现）。
  if (cfg.mode === 'system') {
    if (typeof ctx.inject !== 'function') {
      ctx.logger?.warn?.('agent-team-playbook: 主机不支持反应式注入（ctx.inject），system 注入不可用（可改用 injectMode: user）')
      return undefined
    }
    let dispose
    let disposed = false
    try {
      ctx.inject(['systemPrompt'], (inner) => {
        if (disposed) return
        const sp = inner?.systemPrompt
        if (sp === undefined || typeof sp.section !== 'function') {
          ctx.logger?.warn?.('agent-team-playbook: 主机没有 systemPrompt 服务，system 注入不可用（可改用 injectMode: user）')
          return
        }
        try {
          // text 用函数：装配时按"这个会话是否该生效"决定返回正文还是空串。
          // 这样全局注册的 section 不会把规程塞进其它工作区/被关掉的子代理会话。
          dispose = sp.section({
            name: 'agent-team-playbook:instructions',
            order: cfg.order,
            text: (context) => (gate(context?.agent).ok ? text : ''),
            interpolate: false,
          })
        } catch (error) {
          ctx.logger?.warn?.(`agent-team-playbook: system 注入注册失败（${error?.message ?? error}）`)
        }
      })
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: system 注入未挂载（${error?.message ?? error}）`)
      return undefined
    }
    return {
      mode: 'system',
      order: cfg.order,
      dispose: () => {
        disposed = true
        try {
          dispose?.()
        } catch {
          /* 卸载失败不影响主流程 */
        }
      },
    }
  }

  // ── user 模式：走 inbox，与内置加载器同形态 ──────────────────────────
  const createUserMessage = await loadMessageFactory()

  /**
   * **真实 pre-step 的契约**（来自 `@deepseek-ai/dsh-agent-loop` 的 preStep）：
   *   1. 它先 `inbox.claim(...)` 把 next-step **清空**，再把已领走的消息放进 payload.messages；
   *   2. 然后才调用 `agent/pre-step` 的 waterfall，payload = { agent, messages, turn, step, signal, modelSelection }；
   *   3. 回合内每个 step 都会走一遍。
   *
   * 所以：**不能靠 agent.inbox 判断"是不是已经注入过"**——那时 next-step 永远是空的。
   * 早期实现靠 inbox 去重，实测会变成「每个 step 都插一条」，把上下文灌爆。
   * 现在的口径是「**每个回合插一次**」（与内置加载器每回合重注一次同形态），
   * 用 payload.turn 去重；payload 里没有 turn 的主机退化为「每个 agent 只插一次」。
   */
  const SRC = 'agent-team-playbook-inject'

  /**
   * **不能每回合都往上下文里塞一份全文**。
   *
   * 实测（同一进程里连跑 3 轮真实对话）发现：早期"每回合一条"会让上下文线性膨胀
   * ——规程全文约 9.4k 字符，3 轮后请求体从 3k 涨到 34k 字符。DSH 自带加载器的做法是
   * 「**同一份内容已经在会话上下文里就不再重复注入**」（它扫 `session.surface.nodes` 比对
   * 历史 user/message；被压缩掉之后才重新注入）。这里按同一语义实现：
   *   1) 先看本 step 已领走的批次 / 待发队列里有没有同源消息；
   *   2) 再看会话历史里有没有**内容完全相同**的注入消息；
   *   3) 都没有才注入（每回合最多检查一次，历史扫描成本可控）。
   * 拿不到会话历史 API 的精简主机退化为「每个 agent 只注入一次」。
   */
  const injectedTurn = new WeakMap()
  const injectedOnce = new WeakSet()

  /** 主机是否提供会话历史检索能力（surface.nodes + eventAt）。 */
  const hasHistoryApi = (agent) => {
    const session = agent?.session
    return session?.surface?.nodes !== undefined && typeof session?.eventAt === 'function'
  }

  /** 会话历史里是否已有内容完全相同的注入消息（被压缩掉就会变回 false）。 */
  const alreadyInHistory = (agent) => {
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
      const turn = Number.isFinite(payload?.turn) ? payload.turn : undefined
      // 作用范围闸门：没装规程的工作区 / 被关掉的子代理或团队队友 → 不注入
      if (!gate(agent).ok) return decision
      const withHistory = hasHistoryApi(agent)

      // 同一回合只处理一次（有历史 API 时；无历史 API 时退化为"每个 agent 一次"）
      if (withHistory) {
        if (turn !== undefined && injectedTurn.get(agent) === turn) return decision
      } else if (injectedOnce.has(agent)) {
        return decision
      }

      // 本 step 已领走的批次 / 待发队列里已有同源消息 → 不再插（防御：多插件/多实例）
      const claimed = Array.isArray(messages) ? messages : []
      const seen = [...claimed, ...(agent.inbox.nextStep ?? [])].some((m) => m?.source?.kind === SRC)
      if (seen) {
        if (withHistory && turn !== undefined) injectedTurn.set(agent, turn)
        return decision
      }

      // 已经在上下文里（内容完全相同）→ 不重复注入，避免每回合线性膨胀
      if (withHistory && alreadyInHistory(agent)) {
        if (turn !== undefined) injectedTurn.set(agent, turn)
        return decision
      }

      if (withHistory) {
        if (turn !== undefined) injectedTurn.set(agent, turn)
      } else {
        injectedOnce.add(agent)
      }
      agent.inbox.prepend('next-step', createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: SRC, form: 'baseline' },
      }))
      return decision
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: user 注入失败（${error?.message ?? error}）`)
      return decision
    }
  }

  // cordis 没有 ctx.off()，卸载用 ctx.on() 的 disposer（旧写法是静默 no-op）
  const disposer = ctx.on('agent/pre-step', handler)

  return {
    mode: 'user',
    dispose: () => {
      try {
        if (typeof disposer === 'function') disposer()
      } catch {
        /* 卸载失败不影响主流程 */
      }
      ctx.off?.('agent/pre-step', handler)
    },
  }
}
