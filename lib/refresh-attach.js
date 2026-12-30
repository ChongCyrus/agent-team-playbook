/**
 * 「定期重读规程」提醒的插件接线（与 refresh.js 的纯逻辑分开，便于测试）。
 *
 * 挂在 `agent/pre-step`：按轮计数，到点把带来源的 user/message 放进本步
 * 决策（与本步用户输入同一次模型请求），而不是排队到 next-step 延后送达。
 * 失败一律静默降级——提醒是锦上添花，绝不能因为它让正常对话失败。
 */

import { DEFAULT_INTERVAL, buildReminder } from './refresh.js'
import { decideScope, isPlaybookInstalled, watchAgentTeams } from './scope.js'
import { resolveWorkspaceConfig } from './workspace-config.js'
import { insertAfterClaimed } from './pre-step.js'

/** 可配置项（插件 config 传入）。 */
export function normalizeConfig(config) {
  const raw = config ?? {}
  const interval = Number(raw.refreshIntervalTurns ?? DEFAULT_INTERVAL)
  const off = (value) => value === false || value === 'false'
  return {
    enabled: !off(raw.refreshEnabled),
    interval: Number.isFinite(interval) && interval >= 1 ? Math.floor(interval) : DEFAULT_INTERVAL,
    playbookRef: raw.playbookRef === false ? undefined : 'auto',
    // 作用范围开关要透传给 scope.js（漏传 = 开关失效）
    applyToSubagents: !off(raw.applyToSubagents),
    applyToTeam: !off(raw.applyToTeam),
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
export async function attachRefresh(ctx, config, rawConfig) {
  if (typeof ctx.on !== 'function') return undefined

  const createUserMessage = await loadMessageFactory()
  const baseConfig = rawConfig ?? config

  // 提醒文案按（该工作区生效的）间隔缓存；参数可按工作区不同
  const reminderText = (interval) => buildReminder({ interval, playbookRef: config.playbookRef })
  const textCache = new Map()
  const textFor = (values) => {
    const interval = values.refreshIntervalTurns
    const hit = textCache.get(interval)
    if (hit !== undefined) return hit
    const text = reminderText(interval)
    textCache.set(interval, text)
    return text
  }

  /**
   * **口径是「轮（turn）」不是「步（step）」**。
   *
   * `agent/pre-step` 在一个 turn 内每个 step 都触发（多轮工具调用 = 多个 step），
   * 按它计数会把「7 轮」缩成「7 步」，可能一轮内就触发多次。
   * 因此计数放在 `session/event` 的 `turn/end` 上：一个 turn 结束才 +1。
   * 到点后在**下一次** `agent/pre-step` 里把提醒放进本步决策，与触发这一步的
   * 用户输入一起送达模型（不再排队到 next-step 导致延后一轮/一步）。
   *
   * **键用 session id，不是 session.agent**：真实 `session/event` 的回调是
   * `(session, event)`，Session 上**没有** `agent` 字段（实测：
   * `@deepseek-ai/dsh-session` 的 Session 类不持有 agent）。早期实现读
   * `session.agent` 恒为 undefined → 计数永远不增长 → 提醒永远不触发。
   * 现在按 session id 记，pre-step 时用 payload.agent 的 `session.id` / `id` 对上。
   */
  const due = new Set()
  const counts = new Map()
  // 作用范围：只提醒"装了规程的工作区"；子代理/队友是否提醒由两个开关决定
  const agentTeams = watchAgentTeams(ctx)

  /** 取 agent 对应的 session id（真实 agent 上 session.id 最可靠，回退 agent.id）。 */
  const sessionIdOf = (agent) => {
    const id = agent?.session?.id ?? agent?.id
    return typeof id === 'string' && id !== '' ? id : undefined
  }

  const onSessionEvent = (session, event) => {
    try {
      if (event?.type !== 'turn/end') return
      const id = typeof session?.id === 'string' ? session.id : undefined
      if (id === undefined || id === '') return
      // 没装规程的工作区根本不该进入计数（避免以后安装了才忽然冒出提醒）
      if (!isPlaybookInstalled(session?.header?.cwd)) return
      const effective = resolveWorkspaceConfig(session?.header?.cwd, baseConfig)
      if (!effective.values.refreshEnabled) return
      const next = (counts.get(id) ?? 0) + 1
      // 长期运行会累积很多会话的计数：超过上限就淘汰最老的，避免无界增长
      if (counts.size > 1000 && !counts.has(id)) {
        const oldest = counts.keys().next().value
        counts.delete(oldest)
      }
      if (next >= effective.values.refreshIntervalTurns) {
        counts.set(id, 0)
        due.add(id)
        // 极端情况下（长时间无人消费）避免无限增长
        if (due.size > 500) due.clear()
      } else {
        counts.set(id, next)
      }
    } catch {
      /* 忽略：计数失败不影响主流程 */
    }
  }

  const handler = async (payload, next) => {
    const decision = await next()
    try {
      if (decision?.kind === 'reject') return decision
      const { agent } = payload ?? {}
      if (agent === undefined || agent.inbox === undefined) return decision
      const effective = resolveWorkspaceConfig(agent?.session?.header?.cwd ?? agent?.session?.cwd, baseConfig)
      // 作用范围闸门：没装规程 / 被关掉的子代理或团队队友 / 本工作区关了提醒 → 不提醒
      if (!effective.values.refreshEnabled) return decision
      if (!decideScope(agent, effective.values, agentTeams.service).ok) return decision
      const id = sessionIdOf(agent)
      if (id === undefined || !due.has(id)) return decision
      // 同源提醒已在本步/排队 → 不重复插（那条已经能起到提醒作用），到期标记一并消费
      const pending = [
        ...(payload?.messages ?? []),
        ...(decision?.messages ?? []),
        ...(agent.inbox?.nextStep ?? []),
      ].some((m) => m?.source?.kind === 'agent-team-playbook-refresh')
      due.delete(id)
      if (pending) return decision
      const message = createUserMessage({
        content: [{ type: 'text', text: textFor(effective.values) }],
        source: { kind: 'agent-team-playbook-refresh', form: 'notice' },
      })
      return insertAfterClaimed(decision, payload?.messages, message)
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: 重读提醒插入失败（${error?.message ?? error}）`)
      return decision
    }
  }

  // 注意：cordis 的 Context **没有 off()**，卸载必须用 ctx.on() 返回的 disposer。
  // （早期写 ctx.off?.(...) 在真实主机上是个静默的 no-op，dispose 等于没执行。）
  const disposers = [ctx.on('session/event', onSessionEvent), ctx.on('agent/pre-step', handler)].filter(
    (d) => typeof d === 'function',
  )

  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        /* 单个卸载失败不影响其它 */
      }
    }
    // 兼容返回 undefined 的旧实现/精简主机
    ctx.off?.('session/event', onSessionEvent)
    ctx.off?.('agent/pre-step', handler)
  }
}
