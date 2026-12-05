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
  if (cfg.mode === 'system') {
    const sp = typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined
    if (sp === undefined || typeof sp.section !== 'function') {
      ctx.logger?.warn?.('agent-team-playbook: 主机没有 systemPrompt 服务，system 注入不可用（可改用 injectMode: user）')
      return undefined
    }
    const dispose = sp.section({
      name: 'agent-team-playbook:instructions',
      order: cfg.order,
      text,
      interpolate: false,
    })
    return { mode: 'system', order: cfg.order, dispose }
  }

  // ── user 模式：走 inbox，与内置加载器同形态 ──────────────────────────
  const createUserMessage = await loadMessageFactory()
  const handler = async ({ agent }, next) => {
    const decision = await next()
    try {
      if (decision?.kind === 'reject') return decision
      const pending = (agent.inbox?.nextStep ?? []).some((m) => m?.source?.kind === 'agent-team-playbook-inject')
      if (pending) return decision
      // 只在会话首个 pre-step 注入一次（基线语义，避免每轮重复占上下文）
      const alreadySeen = (agent.inbox?.nextTurn ?? []).some((m) => m?.source?.kind === 'agent-team-playbook-inject')
      if (alreadySeen) return decision
      agent.inbox.prepend('next-step', createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: 'agent-team-playbook-inject', form: 'baseline' },
      }))
      return decision
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: user 注入失败（${error?.message ?? error}）`)
      return decision
    }
  }
  ctx.on('agent/pre-step', handler)
  return {
    mode: 'user',
    dispose: () => ctx.off?.('agent/pre-step', handler),
  }
}
