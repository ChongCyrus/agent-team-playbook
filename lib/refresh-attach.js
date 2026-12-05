/**
 * 「定期重读规程」提醒的插件接线（与 refresh.js 的纯逻辑分开，便于测试）。
 *
 * 挂在 `agent/pre-step`：按轮计数，到点往 inbox 前置一条带来源的 user/message。
 * 失败一律静默降级——提醒是锦上添花，绝不能因为它让正常对话失败。
 */

import { DEFAULT_INTERVAL, buildReminder, resetCount, tick } from './refresh.js'

/** 可配置项（插件 config 传入）。 */
export function normalizeConfig(config) {
  const raw = config ?? {}
  const interval = Number(raw.refreshIntervalTurns ?? DEFAULT_INTERVAL)
  return {
    enabled: raw.refreshEnabled !== false,
    interval: Number.isFinite(interval) && interval >= 1 ? Math.floor(interval) : DEFAULT_INTERVAL,
    playbookRef: raw.playbookRef === false ? undefined : 'auto',
  }
}

/**
 * 构造一条 user 消息。
 *
 * 优先用 `@deepseek-ai/dsh-llm` 的 `createUserMessage`（有 ID 生成与字段校验）；
 * **拿不到就本地兜底构造**——插件不能因为"依赖解析不到"而失去核心能力。
 * 形状按 `dsh-agent` 的 inbox 消息契约：`{ role:'user', content:[{type:'text',text}], source, id }`。
 *
 * @returns {(init: object) => object}
 */
export async function loadMessageFactory() {
  try {
    const mod = await import('@deepseek-ai/dsh-llm')
    if (typeof mod.createUserMessage === 'function') return mod.createUserMessage
  } catch {
    /* 落到本地兜底 */
  }
  return (init) => ({
    id: `atp-refresh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    role: 'user',
    content: init.content ?? [],
    ...(init.source === undefined ? {} : { source: init.source }),
  })
}

/**
 * 挂载提醒。返回 disposer。
 * @param ctx cordis 上下文
 * @param config 已归一化的配置
 * @returns {Promise<(() => void) | undefined>}
 */
export async function attachRefresh(ctx, config) {
  if (!config.enabled) return undefined
  if (typeof ctx.on !== 'function') return undefined

  const createUserMessage = await loadMessageFactory()

  const text = buildReminder({ interval: config.interval, playbookRef: config.playbookRef })

  const handler = async ({ agent }, next) => {
    const decision = await next()
    try {
      if (decision?.kind === 'reject') return decision
      const fired = tick(agent, config.interval)
      if (fired === undefined) return decision
      const message = createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: 'agent-team-playbook-refresh', form: 'notice', round: fired.count },
      })
      // 只在还没有同源提醒排队时插入，避免堆积
      const pending = (agent.inbox?.nextStep ?? []).some((m) => m?.source?.kind === 'agent-team-playbook-refresh')
      if (pending) return decision
      agent.inbox.prepend('next-step', message)
      return decision
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: 重读提醒插入失败（${error?.message ?? error}）`)
      return decision
    }
  }

  ctx.on('agent/pre-step', handler)

  // 新用户消息（有人真的在对话）时重置计数，让"互动过的会话"重新起算
  const resets = (payload) => {
    try {
      const agent = payload?.agent
      if (agent !== undefined) resetCount(agent)
    } catch {
      /* 忽略 */
    }
  }
  ctx.on('agent/turn-stopping', resets)

  return () => {
    ctx.off?.('agent/pre-step', handler)
    ctx.off?.('agent/turn-stopping', resets)
  }
}
