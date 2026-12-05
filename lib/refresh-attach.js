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
 * 尝试拿到 createUserMessage；拿不到就返回 undefined（调用方降级）。
 * @returns {((init: object) => object) | undefined}
 */
async function loadMessageFactory() {
  try {
    const mod = await import('@deepseek-ai/dsh-llm')
    return typeof mod.createUserMessage === 'function' ? mod.createUserMessage : undefined
  } catch {
    return undefined
  }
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
  if (createUserMessage === undefined) {
    ctx.logger?.warn?.('agent-team-playbook: 拿不到 dsh-llm，定期重读提醒未启用')
    return undefined
  }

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
