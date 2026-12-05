// refresh 层集成测试：模拟 cordis 上下文，验证「按轮（turn）计数」与注入行为
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const A = await import(ROOT + '/lib/refresh-attach.js')
import assert from 'node:assert'

let pass = 0, fail = 0
const t = async (name, fn) => { try { await fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

/** 造一个带 inbox 的 agent + 模拟 session（turn/end 事件需要 session.agent）。 */
const makeAgent = () => {
  const injected = []
  const agent = {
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
    on(ev, fn) { listeners.set(ev, fn) },
    off(ev, fn) { if (listeners.get(ev) === fn) listeners.delete(ev) },
    logger: { warn: (m) => console.log('    [warn]', m), info: () => {} },
    _listeners: listeners,
    emit(ev, ...args) { return listeners.get(ev)?.(...args) },
  }
}

/** 模拟一个完整 turn 结束。 */
const endTurn = async (ctx, agent) => {
  await ctx.emit('session/event', { agent }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
}

/** 模拟一次 pre-step（进入下一步）。 */
const step = async (ctx, agent) => {
  const h = ctx._listeners.get('agent/pre-step')
  return h({ agent, messages: [] }, async () => ({ kind: 'enter', messages: [] }))
}

// ── 挂载 ─────────────────────────────────────────────────────────────
await t('挂载后监听 session/event 与 agent/pre-step', async () => {
  const ctx = makeCtx()
  const r = await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 3 }))
  assert.ok(r !== undefined)
  assert.ok(ctx._listeners.has('session/event'), '需要 session/event 才能按轮计数')
  assert.ok(ctx._listeners.has('agent/pre-step'), '需要 pre-step 才能注入')
})

// ── 核心：按「轮」而非「步」计数 ─────────────────────────────────────
await t('同一轮内多次 step 不重复计数（关键修正）', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 3 }))
  const agent = makeAgent()
  // 一轮里跑 10 个 step
  for (let i = 0; i < 10; i++) await step(ctx, agent)
  assert.equal(agent._injected.length, 0, '一轮 10 步不应触发（未满 3 轮）')
  await endTurn(ctx, agent) // 第 1 轮
  for (let i = 0; i < 10; i++) await step(ctx, agent)
  assert.equal(agent._injected.length, 0, '1 轮 20 步仍不应触发')
})

await t('第 3 轮结束后触发一次', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 3 }))
  const agent = makeAgent()
  await endTurn(ctx, agent) // 1
  await endTurn(ctx, agent) // 2
  await endTurn(ctx, agent) // 3 → 到点
  assert.equal(agent._injected.length, 0, 'turn/end 本身还不该注入（要等 pre-step）')
  await step(ctx, agent)
  assert.equal(agent._injected.length, 1, '下一次 pre-step 应注入')
})

await t('第 6 轮再触发（间隔稳定）', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 3 }))
  const agent = makeAgent()
  const fireAt = []
  for (let turn = 1; turn <= 9; turn++) {
    await endTurn(ctx, agent)
    const before = agent._injected.length
    await step(ctx, agent)
    agent.inbox.nextStep.length = 0 // 模拟被 loop 消费
    if (agent._injected.length > before) fireAt.push(turn)
  }
  assert.deepEqual(fireAt, [3, 6, 9], `应在第 3/6/9 轮触发，实际 ${fireAt}`)
})

await t('默认 7 轮：21 轮中触发于 7/14/21', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({})) // 默认 7
  const agent = makeAgent()
  const fireAt = []
  for (let turn = 1; turn <= 21; turn++) {
    await endTurn(ctx, agent)
    const before = agent._injected.length
    await step(ctx, agent)
    agent.inbox.nextStep.length = 0
    if (agent._injected.length > before) fireAt.push(turn)
  }
  assert.deepEqual(fireAt, [7, 14, 21])
})

// ── 注入内容 ─────────────────────────────────────────────────────────
await t('注入消息 role=user 且带来源', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 1 }))
  const agent = makeAgent()
  await endTurn(ctx, agent)
  await step(ctx, agent)
  const msg = agent._injected[0].msg
  assert.equal(msg.role, 'user')
  assert.equal(msg.source.kind, 'agent-team-playbook-refresh')
})

await t('注入内容含「不凭记忆」与分册指引', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 1 }))
  const agent = makeAgent()
  await endTurn(ctx, agent)
  await step(ctx, agent)
  const text = agent._injected[0].msg.content[0].text
  assert.ok(text.includes('不要凭记忆') || text.includes('不凭记忆'))
  assert.ok(text.includes('03-流水线.md'))
  assert.ok(text.includes('08-反模式与速查.md'))
})

await t('注入到 next-step（不是 next-turn）', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 1 }))
  const agent = makeAgent()
  await endTurn(ctx, agent)
  await step(ctx, agent)
  assert.equal(agent._injected[0].which, 'next-step')
})

// ── 边界 ─────────────────────────────────────────────────────────────
await t('reject 时不注入但不清掉到期标记', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 1 }))
  const agent = makeAgent()
  await endTurn(ctx, agent)
  const h = ctx._listeners.get('agent/pre-step')
  await h({ agent }, async () => ({ kind: 'reject' }))
  assert.equal(agent._injected.length, 0, 'reject 不应注入')
  // 下一次正常步骤仍应注入（没有被白白消耗）
  await step(ctx, agent)
  assert.equal(agent._injected.length, 1, '到期标记应保留到成功注入为止')
})

await t('同源提醒已在排队时不重复插', async () => {
  const ctx = makeCtx()
  await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 1 }))
  const agent = makeAgent()
  await endTurn(ctx, agent)
  await step(ctx, agent) // 第 1 次注入
  await endTurn(ctx, agent) // 又到点
  await step(ctx, agent) // 应被 pending 挡住
  assert.equal(agent._injected.length, 1, `不应堆积，实际 ${agent._injected.length}`)
})

await t('无 ctx.on 时降级不抛错', async () => {
  const r = await A.attachRefresh({}, A.normalizeConfig({}))
  assert.equal(r, undefined)
})

await t('disabled 时不挂载', async () => {
  const ctx = makeCtx()
  const r = await A.attachRefresh(ctx, A.normalizeConfig({ refreshEnabled: false }))
  assert.equal(r, undefined)
  assert.equal(ctx._listeners.size, 0)
})

await t('disposer 卸载全部监听', async () => {
  const ctx = makeCtx()
  const dispose = await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 3 }))
  assert.equal(ctx._listeners.size, 2)
  dispose()
  assert.equal(ctx._listeners.size, 0)
})

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
