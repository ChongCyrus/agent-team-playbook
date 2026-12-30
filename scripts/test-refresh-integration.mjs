// refresh 层集成测试：按**真实 cordis 契约**验证「按轮（turn）计数」与注入行为
//
// 真实契约（实测踩坑后对齐，别改回假契约）：
//   · `session/event` 回调是 `(session, event)`，Session 上**没有** agent 字段
//     → 必须按 session.id 计数（早期读 session.agent 恒为 undefined，提醒永远不触发）
//   · `agent/pre-step` 的 payload 是 { agent, messages, turn, step, signal }，
//     且 loop 会**先清空 inbox.next-step** 再进 waterfall
//   · agent 上取 session id：agent.session.id，回退 agent.id
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const A = await import(ROOT + '/lib/refresh-attach.js')
const { OURS_SIGNATURE } = await import(ROOT + '/lib/install.js')
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-refresh-'))
const INSTALLED = path.join(sandbox, 'installed')
const PLAIN = path.join(sandbox, 'plain')
mkdirSync(INSTALLED, { recursive: true })
mkdirSync(PLAIN, { recursive: true })
writeFileSync(path.join(INSTALLED, 'AGENTS.md'), `${OURS_SIGNATURE} 常驻核心 · vtest）\n`)
writeFileSync(path.join(PLAIN, 'AGENTS.md'), '# 用户自己的 AGENTS.md\n')
import assert from 'node:assert'

let pass = 0, fail = 0
const t = async (name, fn) => { try { await fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

/** 造一个带 inbox 的 agent（session id 可指定，模拟"同一会话换了 agent 实例"）。 */
const makeAgent = (sessionId = 'sess-1', options = {}) => {
  const injected = []
  const agent = {
    id: sessionId,
    session: { id: sessionId, header: { cwd: options.cwd ?? INSTALLED, ...(options.header ?? {}) } },
    inbox: {
      nextStep: [],
      nextTurn: [],
      prepend(which, msg) { injected.push({ which, msg }); this.nextStep.push(msg) },
      remove(id) { this.nextStep = this.nextStep.filter((m) => m.id !== id) },
    },
    _injected: injected,
  }
  return agent
}

const makeCtx = () => {
  const listeners = new Map()
  return {
    on(ev, fn) {
      listeners.set(ev, fn)
      // 真实 cordis 的 ctx.on 返回 disposer（且没有 ctx.off）
      return () => { if (listeners.get(ev) === fn) listeners.delete(ev) }
    },
    off(ev, fn) { if (listeners.get(ev) === fn) listeners.delete(ev) },
    logger: { warn: (m) => console.log('    [warn]', m), info: () => {} },
    _listeners: listeners,
    emit(ev, ...args) { return listeners.get(ev)?.(...args) },
  }
}

/**
 * 模拟一个 turn 结束：真实 session/event 只给 (session, event)，session 上**没有** agent。
 * @param {object} session 至少带 id
 */
const endTurn = async (ctx, session) => {
  // 真实 Session 有 header.cwd；计数前会用它判定"这个工作区装没装规程"
  await ctx.emit('session/event', { ...session, header: { cwd: session?.cwd ?? INSTALLED } }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
}

/** 模拟一次 pre-step：先 claim 清空 next-step，再进 waterfall（对齐真实实现）。 */
const step = async (ctx, agent, turn = 1, overrides = {}) => {
  const h = ctx._listeners.get('agent/pre-step')
  const claimed = agent.inbox.nextStep.splice(0)
  const payload = { agent, messages: claimed, turn, step: 1, ...overrides }
  const decision = await h(payload, async () => ({ kind: 'enter', messages: claimed }))
  // 本插件现在把提醒放进本步 decision.messages；记录“本步新送达”的消息
  for (const message of decision?.messages ?? []) {
    if (!claimed.includes(message)) agent._injected.push({ which: 'decision', msg: message })
  }
  return decision
}

// 真实用法：第三个参数传原始 config（工作区覆盖以 raw 为基线）
const attachRefreshTest = (ctx, raw) => A.attachRefresh(ctx, A.normalizeConfig(raw), raw)

// ── 挂载 ─────────────────────────────────────────────────────────────
await t('挂载后监听 session/event 与 agent/pre-step', async () => {
  const ctx = makeCtx()
  const r = await attachRefreshTest(ctx, { refreshIntervalTurns: 3 })
  assert.ok(r !== undefined)
  assert.ok(ctx._listeners.has('session/event'), '需要 session/event 才能按轮计数')
  assert.ok(ctx._listeners.has('agent/pre-step'), '需要 pre-step 才能注入')
})

// ── 核心：按「轮」而非「步」计数 ─────────────────────────────────────
await t('回归：session 上没有 agent 字段也能计数（真机失效根源）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const agent = makeAgent()
  const session = { id: agent.session.id } // 只有 id，没有 agent
  await endTurn(ctx, session)
  await step(ctx, agent)
  assert.equal(agent._injected.length, 1, '按 session.id 计数后必须能触发')
})

await t('同一轮内多次 step 不重复计数（关键修正）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 3 })
  const agent = makeAgent()
  const session = { id: 'sess-1' }
  for (let i = 0; i < 10; i++) await step(ctx, agent)
  assert.equal(agent._injected.length, 0, '一轮 10 步不应触发（未满 3 轮）')
  await endTurn(ctx, session) // 第 1 轮
  for (let i = 0; i < 10; i++) await step(ctx, agent)
  assert.equal(agent._injected.length, 0, '1 轮 20 步仍不应触发')
})

await t('第 3 轮结束后触发一次', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 3 })
  const agent = makeAgent()
  const session = { id: 'sess-1' }
  await endTurn(ctx, session) // 1
  await endTurn(ctx, session) // 2
  await endTurn(ctx, session) // 3 → 到点
  assert.equal(agent._injected.length, 0, 'turn/end 本身还不该注入（要等 pre-step）')
  await step(ctx, agent)
  assert.equal(agent._injected.length, 1, '下一次 pre-step 应注入')
})

await t('到期提醒与该步用户消息同一次送达（插入在用户输入之后、上下文快照之前）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const agent = makeAgent()
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
  const h = ctx._listeners.get('agent/pre-step')
  const user = { id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '用户消息' }] }
  const snapshot = { id: 'ctx1', role: 'user', source: { kind: 'context', form: 'snapshot' }, content: [] }
  const decision = await h(
    { agent, messages: [user], turn: 2, step: 1 },
    async () => ({ kind: 'enter', messages: [user, snapshot] }),
  )
  assert.deepEqual(
    decision.messages.map((message) => message.source.kind),
    ['user', 'agent-team-playbook-refresh', 'context'],
    '提醒应与用户输入同在这一次 pre-step 决策里，且在用户输入之后、快照之前',
  )
  assert.equal(agent.inbox.nextStep.length, 0, '不应再排队到 next-step 延后送达')
  // 到期标记已消费：下一步不会再次提醒
  const next = await step(ctx, agent)
  assert.equal(next.messages.length, 0, '下一步不应重复提醒')
})

await t('第 6 轮再触发（间隔稳定）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 3 })
  const agent = makeAgent()
  const session = { id: 'sess-1' }
  const fireAt = []
  for (let turn = 1; turn <= 9; turn++) {
    await endTurn(ctx, session)
    const before = agent._injected.length
    await step(ctx, agent)
    if (agent._injected.length > before) fireAt.push(turn)
  }
  assert.deepEqual(fireAt, [3, 6, 9], `应在第 3/6/9 轮触发，实际 ${fireAt}`)
})

await t('默认 7 轮：21 轮中触发于 7/14/21', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, {}) // 默认 7
  const agent = makeAgent()
  const session = { id: 'sess-1' }
  const fireAt = []
  for (let turn = 1; turn <= 21; turn++) {
    await endTurn(ctx, session)
    const before = agent._injected.length
    await step(ctx, agent)
    if (agent._injected.length > before) fireAt.push(turn)
  }
  assert.deepEqual(fireAt, [7, 14, 21])
})

await t('不同会话各自计数，互不串', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 2 })
  const a = makeAgent('sess-a')
  const b = makeAgent('sess-b')
  await endTurn(ctx, { id: 'sess-a', cwd: INSTALLED })
  await endTurn(ctx, { id: 'sess-b', cwd: INSTALLED })
  await step(ctx, a) // a 才 1 轮，不该触发
  await step(ctx, b) // b 也 1 轮
  assert.equal(a._injected.length + b._injected.length, 0)
  await endTurn(ctx, { id: 'sess-a', cwd: INSTALLED }) // a 到 2 轮
  await step(ctx, a)
  await step(ctx, b)
  assert.equal(a._injected.length, 1, 'a 应在第 2 轮触发')
  assert.equal(b._injected.length, 0, 'b 不该被 a 的计数带走')
})

await t('同一会话换了 agent 实例仍能对上（会话恢复场景）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const first = makeAgent('sess-1')
  const second = makeAgent('sess-1') // 恢复后是新 agent 对象，但 session id 相同
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
  await step(ctx, second)
  assert.equal(second._injected.length, 1, '按 session id 记，换实例也能注入')
  assert.equal(first._injected.length, 0)
})

// ── 注入内容 ─────────────────────────────────────────────────────────
await t('注入消息 role=user 且带来源', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const agent = makeAgent()
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
  await step(ctx, agent)
  const msg = agent._injected[0].msg
  assert.equal(msg.role, 'user')
  assert.equal(msg.source.kind, 'agent-team-playbook-refresh')
})

await t('注入内容含「不凭记忆」与分册指引', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const agent = makeAgent()
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
  await step(ctx, agent)
  const text = agent._injected[0].msg.content[0].text
  assert.ok(text.includes('不要凭记忆') || text.includes('不凭记忆'))
  assert.ok(text.includes('03-流水线.md'))
  assert.ok(text.includes('08-反模式与速查.md'))
})

await t('注入到本步决策（不再排队到 next-step / next-turn）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const agent = makeAgent()
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
  await step(ctx, agent)
  assert.equal(agent._injected[0].which, 'decision')
  assert.equal(agent.inbox.nextStep.length, 0)
  assert.equal(agent.inbox.nextTurn.length, 0)
})

// ── 边界 ─────────────────────────────────────────────────────────────
await t('reject 时不注入但不清掉到期标记', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const agent = makeAgent()
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
  const h = ctx._listeners.get('agent/pre-step')
  await h({ agent, messages: [], turn: 1, step: 1 }, async () => ({ kind: 'reject' }))
  assert.equal(agent._injected.length, 0, 'reject 不应注入')
  await step(ctx, agent)
  assert.equal(agent._injected.length, 1, '到期标记应保留到成功注入为止')
})

await t('同源提醒已在排队时不重复插（防御堆积）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const agent = makeAgent()
  const h = ctx._listeners.get('agent/pre-step')
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED }) // 到点
  // 模拟"上一条提醒还没被消费"：已有一条同源消息在 next-step 里
  agent.inbox.nextStep.push({ id: 'm1', source: { kind: 'agent-team-playbook-refresh' } })
  await h({ agent, messages: [], turn: 1, step: 1 }, async () => ({ kind: 'enter', messages: [] }))
  assert.equal(agent._injected.length, 0, `不应堆积，实际 ${agent._injected.length}`)
  // 那条提醒被消费后，下一轮到期仍应正常注入
  await step(ctx, agent) // 领走 m1
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
  await step(ctx, agent)
  assert.equal(agent._injected.length, 1, '正常间隔仍应触发')
})

await t('无效间隔回落到默认 7（不崩、不刷屏）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 0 })
  const agent = makeAgent()
  for (let turn = 1; turn <= 6; turn++) {
    await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
    await step(ctx, agent)
  }
  assert.equal(agent._injected.length, 0, '6 轮不该触发（默认 7）')
  await endTurn(ctx, { id: 'sess-1', cwd: INSTALLED })
  await step(ctx, agent)
  assert.equal(agent._injected.length, 1, '第 7 轮应触发')
})

await t('会话计数有上限：超过 1000 个会话时淘汰最老的（不会无界增长）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 3 })
  const h = ctx._listeners.get('agent/pre-step')
  const first = makeAgent('sess-first')
  // first 记 2 轮（差 1 轮到点）
  await endTurn(ctx, { id: 'sess-first', cwd: INSTALLED })
  await endTurn(ctx, { id: 'sess-first', cwd: INSTALLED })
  // 灌 1001 个其它会话各 1 轮 → 计数表超过上限，最老的 sess-first 被淘汰
  for (let i = 0; i < 1001; i += 1) {
    await endTurn(ctx, { id: `sess-flood-${i}`, cwd: INSTALLED })
  }
  await h({ agent: first, messages: [], turn: 9, step: 1 }, async () => ({ kind: 'enter', messages: [] }))
  assert.equal(first._injected.length, 0, '计数被淘汰后应从 0 重新累计，不该提前触发')
})

await t('无 ctx.on 时降级不抛错', async () => {
  const r = await A.attachRefresh({}, A.normalizeConfig({}))
  assert.equal(r, undefined)
})

await t('disabled：仍挂载监听（支持工作区覆盖打开），但不提醒', async () => {
  const ctx = makeCtx()
  const r = await attachRefreshTest(ctx, { refreshEnabled: false })
  assert.ok(typeof r === 'function', '应返回 disposer（模式/开关按会话生效值判定）')
  const agent = makeAgent()
  for (let i = 0; i < 10; i++) await endTurn(ctx, { id: 'sess-1' })
  await step(ctx, agent)
  assert.equal(agent._injected.length, 0, '全局关闭且无覆盖时不应提醒')
})

await t('按工作区独立：A 工作区覆盖 interval=2，B 用全局 7', async () => {
  const cfgFile = path.join(sandbox, 'ws-refresh.json')
  process.env.ATP_WORKSPACE_CONFIG = cfgFile
  const W = await import(ROOT + '/lib/workspace-config.js')
  W.resetWorkspaceConfigCache()
  const other = path.join(sandbox, 'other')
  mkdirSync(other, { recursive: true })
  writeFileSync(path.join(other, 'AGENTS.md'), `${OURS_SIGNATURE} 常驻核心\n`)
  W.saveWorkspaceConfig(INSTALLED, { refreshIntervalTurns: 2, applyToSubagents: true, applyToTeam: true, injectMode: 'off', injectContent: 'core', injectMaxBytes: 65536, refreshEnabled: true, systemOrder: 100 })
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 7 })
  const a = makeAgent('sess-a', { cwd: INSTALLED })
  const b = makeAgent('sess-b', { cwd: other })
  for (let i = 0; i < 2; i++) await endTurn(ctx, { id: 'sess-a', cwd: INSTALLED })
  await endTurn(ctx, { id: 'sess-b', cwd: other })
  await step(ctx, a)
  await step(ctx, b)
  assert.equal(a._injected.length, 1, 'A（覆盖 2 轮）应已提醒')
  assert.equal(b._injected.length, 0, 'B（全局 7 轮）不应提醒')
  W.clearWorkspaceConfig(INSTALLED)
  delete process.env.ATP_WORKSPACE_CONFIG
  W.resetWorkspaceConfigCache()
})

await t('按工作区独立：本工作区把提醒关掉，即使基线开启也不提醒', async () => {
  const cfgFile = path.join(sandbox, 'ws-refresh-off.json')
  process.env.ATP_WORKSPACE_CONFIG = cfgFile
  const W = await import(ROOT + '/lib/workspace-config.js')
  W.resetWorkspaceConfigCache()
  W.saveWorkspaceConfig(INSTALLED, { refreshEnabled: false, refreshIntervalTurns: 1 })
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshEnabled: true, refreshIntervalTurns: 1 })
  const agent = makeAgent('sess-off', { cwd: INSTALLED })
  await endTurn(ctx, { id: 'sess-off', cwd: INSTALLED })
  await step(ctx, agent)
  assert.equal(agent._injected.length, 0, '本工作区关闭提醒后不应注入提醒')
  W.clearWorkspaceConfig(INSTALLED)
  delete process.env.ATP_WORKSPACE_CONFIG
  W.resetWorkspaceConfigCache()
})

await t('disposer 卸载全部监听', async () => {
  const ctx = makeCtx()
  const dispose = await attachRefreshTest(ctx, { refreshIntervalTurns: 3 })
  assert.equal(ctx._listeners.size, 2)
  dispose()
  assert.equal(ctx._listeners.size, 0)
})

// ── 作用范围（用户要求：没装规程不提醒；子代理/队友可关）──────────────
await t('没装规程的工作区：到点也不提醒（连计数都不进）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1 })
  const agent = makeAgent('sess-plain', { cwd: PLAIN })
  await endTurn(ctx, { id: 'sess-plain', cwd: PLAIN })
  await step(ctx, agent)
  assert.equal(agent._injected.length, 0, '没装规程不该提醒')
})

await t('普通子代理：开关关掉后不提醒（主会话照常）', async () => {
  const ctx = makeCtx()
  await attachRefreshTest(ctx, { refreshIntervalTurns: 1, applyToSubagents: false })
  const sub = makeAgent('sess-sub', { header: { origin: 'subagent' } })
  const main = makeAgent('sess-main')
  await endTurn(ctx, { id: 'sess-sub', cwd: INSTALLED })
  await endTurn(ctx, { id: 'sess-main', cwd: INSTALLED })
  await step(ctx, sub)
  await step(ctx, main)
  assert.equal(sub._injected.length, 0, '子代理开关关了不该提醒')
  assert.equal(main._injected.length, 1, '主会话应照常提醒')
})

rmSync(sandbox, { recursive: true, force: true })

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
