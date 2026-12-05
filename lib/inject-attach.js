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
          dispose = sp.section({
            name: 'agent-team-playbook:instructions',
            order: cfg.order,
            text,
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
  const injectedTurn = new WeakMap()
  const injectedOnce = new WeakSet()

  const handler = async (payload, next) => {
    const decision = await next()
    try {
      if (decision?.kind === 'reject') return decision
      const { agent, messages } = payload ?? {}
      if (agent === undefined || agent.inbox === undefined) return decision
      const turn = Number.isFinite(payload?.turn) ? payload.turn : undefined
      if (turn === undefined) {
        if (injectedOnce.has(agent)) return decision
      } else if (injectedTurn.get(agent) === turn) {
        return decision
      }
      // 本 step 已领走的批次里已经有同源消息 → 不再插（防御：多插件/多实例）
      const claimed = Array.isArray(messages) ? messages : []
      const seen = [...claimed, ...(agent.inbox.nextStep ?? [])].some((m) => m?.source?.kind === SRC)
      if (seen) return decision
      if (turn === undefined) injectedOnce.add(agent)
      else injectedTurn.set(agent, turn)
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
