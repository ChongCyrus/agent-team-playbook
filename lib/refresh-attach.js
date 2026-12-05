/**
 * 「定期重读规程」提醒的插件接线（与 refresh.js 的纯逻辑分开，便于测试）。
 *
 * 挂在 `agent/pre-step`：按轮计数，到点往 inbox 前置一条带来源的 user/message。
 * 失败一律静默降级——提醒是锦上添花，绝不能因为它让正常对话失败。
 */

import { DEFAULT_INTERVAL, buildReminder } from './refresh.js'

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

  /**
   * **口径是「轮（turn）」不是「步（step）」**。
   *
   * `agent/pre-step` 在一个 turn 内每个 step 都触发（多轮工具调用 = 多个 step），
   * 按它计数会把「7 轮」缩成「7 步」，可能一轮内就触发多次。
   * 因此计数放在 `session/event` 的 `turn/end` 上：一个 turn 结束才 +1。
   * 到点后在**下一次** `agent/pre-step` 里插入提醒（此时才有合法 inbox 时机）。
   */
  const due = new WeakSet()
  const counts = new WeakMap()

  const onSessionEvent = (session, event) => {
    try {
      if (event?.type !== 'turn/end') return
      const agent = session?.agent
      if (agent === undefined) return
      const next = (counts.get(agent) ?? 0) + 1
      if (next >= config.interval) {
        counts.set(agent, 0)
        due.add(agent)
      } else {
        counts.set(agent, next)
      }
    } catch {
      /* 忽略：计数失败不影响主流程 */
    }
  }

  const handler = async ({ agent }, next) => {
    const decision = await next()
    try {
      if (decision?.kind === 'reject') return decision
      if (!due.has(agent)) return decision
      due.delete(agent)
      const message = createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: 'agent-team-playbook-refresh', form: 'notice' },
      })
      // 同源提醒已在排队时不再插，避免堆积
      const pending = (agent.inbox?.nextStep ?? []).some((m) => m?.source?.kind === 'agent-team-playbook-refresh')
      if (pending) return decision
      agent.inbox.prepend('next-step', message)
      return decision
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: 重读提醒插入失败（${error?.message ?? error}）`)
      return decision
    }
  }

  ctx.on('session/event', onSessionEvent)
  ctx.on('agent/pre-step', handler)

  return () => {
    ctx.off?.('session/event', onSessionEvent)
    ctx.off?.('agent/pre-step', handler)
  }
}
