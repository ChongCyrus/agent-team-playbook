// inject 层集成测试：模拟真实 cordis 契约，验证 system / user 两种模式真的生效
//
// 这里的假 ctx **刻意对齐真实契约**（都是实测踩过的坑）：
//   · 服务必须通过 `ctx.inject(names, cb)` 反应式拿；未声明 inject 时 `ctx.get(name)` 返回 undefined
//     —— 真实 cordis 就是这样，早期实现靠 ctx.get('systemPrompt') 在真机恒为 undefined，system 注入静默失效
//   · `agent/pre-step` 的 payload 形如 { agent, messages, turn, step, signal }，且真实实现
//     会先把 inbox.next-step **清空**再进 waterfall —— 所以去重不能靠 inbox，必须用 payload.turn
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const A = await import(ROOT + '/lib/inject-attach.js')
const I = await import(ROOT + '/lib/inject.js')
const { OURS_SIGNATURE } = await import(ROOT + '/lib/install.js')

// 沙箱里造两个工作区：装了规程 / 没装（作用范围判定用）
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-inject-'))
const INSTALLED = path.join(sandbox, 'installed')
const PLAIN = path.join(sandbox, 'plain')
mkdirSync(INSTALLED, { recursive: true })
mkdirSync(PLAIN, { recursive: true })
writeFileSync(path.join(INSTALLED, 'AGENTS.md'), readFileSync(ROOT + '/playbook/AGENTS.md', 'utf8'))
writeFileSync(path.join(PLAIN, 'AGENTS.md'), '# 用户自己的 AGENTS.md\n')
import assert from 'node:assert'

let pass = 0, fail = 0
const t = async (name, fn) => { try { await fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

/**
 * @param {{ systemPrompt?: boolean, reactive?: boolean, get?: boolean }} options
 *   systemPrompt: 主机是否提供 systemPrompt 服务
 *   reactive:     是否支持 ctx.inject（反应式注入）
 *   get:          是否提供 ctx.get（但未 inject 时仍返回 undefined，用于回归）
 */
const makeCtx = ({ systemPrompt = false, reactive = true } = {}) => {
  const sections = []
  const listeners = new Map()
  const sp = {
    section(sec) {
      sections.push(sec)
      return () => {
        const i = sections.indexOf(sec)
        if (i >= 0) sections.splice(i, 1)
      }
    },
    getSectionOrder: (name) => I.ORDER_HINTS[name] ?? 0,
  }
  const ctx = {
    on(ev, fn) {
      listeners.set(ev, fn)
      // 真实 cordis 的 ctx.on 返回 disposer（且没有 ctx.off）
      return () => { if (listeners.get(ev) === fn) listeners.delete(ev) }
    },
    off(ev, fn) { if (listeners.get(ev) === fn) listeners.delete(ev) },
    logger: { warn: (m) => console.log('    [warn]', m), info: () => {} },
    // 未声明 inject 时真实 cordis 拿不到服务 → 这里永远返回 undefined（回归用）
    get: () => undefined,
    systemPrompt: sp,
    _sections: sections,
    _listeners: listeners,
  }
  if (reactive) {
    ctx.inject = (names, callback) => {
      const scoped = {}
      let ready = true
      for (const name of names) {
        if (name === 'systemPrompt' && systemPrompt) scoped.systemPrompt = sp
        else ready = false
      }
      if (ready) callback(scoped)
      return () => {}
    }
  }
  return ctx
}

/** 模拟真实 pre-step：先 claim（清空 next-step）再进 waterfall。 */
const preStep = (handler, agent, position, next = async () => ({ kind: 'enter', messages: [] })) => {
  const claimed = agent.inbox.nextStep.splice(0)
  agent.inbox.nextTurn.splice(0, position.turn === undefined ? 0 : 0)
  return handler({ agent, messages: claimed, ...position }, next).then((decision) => {
    // 注入现在应进入本步 decision.messages（不再排队到 next-step）；记录“本步新送达”的消息
    for (const message of decision?.messages ?? []) {
      if (!claimed.includes(message)) agent._sink?.push({ target: 'decision', message })
    }
    return decision
  })
}

/**
 * 造一个 agent：inbox 按真实契约；session 可选带历史 surface（默认不带 → 退化为"每个 agent 一次"）。
 * @param {object[]} sink 注入记录
 * @param {{ history?: boolean }} options history=true 时提供 session.surface.nodes / eventAt
 */
const makeAgent = (sink = [], options = {}) => {
  const events = new Map()
  const agent = {
    id: 'sess-1',
    session: { id: 'sess-1', header: { cwd: options.cwd ?? INSTALLED, ...(options.header ?? {}) } },
    inbox: {
      nextStep: [],
      nextTurn: [],
      prepend(target, message) {
        sink.push({ target, message })
        this[target === 'next-step' ? 'nextStep' : 'nextTurn'].unshift(message)
      },
    },
    _events: events,
    _sink: sink,
  }
  if (options.history === true) {
    agent.session.eventAt = (seq) => events.get(seq)
    agent.session.surface = { nodes: [] }
    agent._addHistory = (seq, message) => {
      events.set(seq, { type: 'user/message', data: message })
      agent.session.surface.nodes.push(seq)
    }
    agent._compact = () => {
      events.clear()
      agent.session.surface.nodes.length = 0
    }
  }
  return agent
}

// 多 section 注册下：按 order 找 section / 取当前激活的正文
const sectionAt = (ctx, order) => ctx._sections.find((section) => section.order === order)
const activeTextAt = (ctx, order, agent) => sectionAt(ctx, order)?.text({ agent }) ?? ''

// ── off 模式：什么都不做 ──────────────────────────────────────────────
await t('off 模式：挂载但不注入（装配时返回空串；不干扰内置加载器）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  const r = await A.attachInject(ctx, {}, ROOT + '/playbook')
  assert.ok(r && r.mode === 'dynamic')
  assert.ok(ctx._sections.length >= 6, '按候选位置预注册 section（支持按工作区调位置）')
  for (const section of ctx._sections) assert.equal(section.text({ agent: undefined }), '', 'off 时正文必须是空串')
})

// ── system 模式 ──────────────────────────────────────────────────────
await t('回归：未声明 inject 时 ctx.get(systemPrompt) 拿不到（真机失效根源）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  assert.equal(ctx.get('systemPrompt'), undefined, '未 inject 就不该拿到服务')
  await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.ok(ctx._sections.length >= 6, '必须走 ctx.inject 才能真正注册上（按候选位置各注册一个）')
})

await t('system 模式注册 section', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  const r = await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.ok(r && r.mode === 'dynamic', '模式改为按会话动态判定（支持工作区覆盖）')
  assert.ok(ctx._sections.length >= 6)
  assert.ok(ctx._sections.every((section) => section.name.startsWith('agent-team-playbook:instructions@')))
})

await t('system 模式 order 可设置（前置 -500，只有该位置出正文）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'system', systemOrder: -500 }, ROOT + '/playbook')
  assert.ok(sectionAt(ctx, -500) !== undefined, '应注册 -500 的 section')
  const agent = makeAgent([], { cwd: INSTALLED })
  assert.ok(activeTextAt(ctx, -500, agent).length > 0, '-500 位置应激活')
  assert.equal(activeTextAt(ctx, 100, agent), '', '其它位置不应出正文')
})

await t('system 模式默认 order=100', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.ok(sectionAt(ctx, I.DEFAULT_SYSTEM_ORDER) !== undefined)
  const agent = makeAgent([], { cwd: INSTALLED })
  assert.ok(activeTextAt(ctx, I.DEFAULT_SYSTEM_ORDER, agent).length > 0)
})

await t('system 模式内容含核心全文', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  const text = activeTextAt(ctx, I.DEFAULT_SYSTEM_ORDER, makeAgent([], { cwd: INSTALLED }))
  assert.ok(text.includes('事件 → 任务 → 调度器'), '应含核心章节标题')
  assert.ok(!text.startsWith('<system-reminder>'), 'system 模式不应套成 user 侧的 system-reminder 帧（会被误读为低优先级提醒）')
  assert.ok(text.includes('系统级') && text.includes('系统提示词的一部分'), 'system 模式应声明它是系统级常驻指令')
})

await t('user 模式注入保留 system-reminder 帧且不冒充系统级', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected)
  await preStep(ctx._listeners.get('agent/pre-step'), agent, { turn: 1, step: 1 })
  const text = (injected[0]?.message?.content ?? []).map((part) => part?.text ?? '').join('')
  assert.ok(text.startsWith('<system-reminder>'), 'user 模式保持 system-reminder 帧')
  assert.ok(!text.includes('系统级（system 角色）'), 'user 模式不得冒充系统级指令')
})

await t('system 模式可只注入摘要（省上下文）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'system', injectContent: 'summary' }, ROOT + '/playbook')
  const text = activeTextAt(ctx, I.DEFAULT_SYSTEM_ORDER, makeAgent([], { cwd: INSTALLED }))
  assert.ok(text.length < 2000, `摘要应短，实际 ${text.length}`)
  assert.ok(text.includes('03-流水线.md'))
})

await t('system 模式字节上限生效（截断 + 标注）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'system', injectMaxBytes: 2048 }, ROOT + '/playbook')
  const text = activeTextAt(ctx, I.DEFAULT_SYSTEM_ORDER, makeAgent([], { cwd: INSTALLED }))
  assert.ok(Buffer.byteLength(text, 'utf8') < 2400, `应被截到 2 KiB 附近，实际 ${Buffer.byteLength(text, 'utf8')} 字节`)
  assert.ok(text.includes('已截断'), '截断要有标注')
})

await t('system 模式 interpolate:false（避免 {{}} 被当变量）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.equal(sectionAt(ctx, I.DEFAULT_SYSTEM_ORDER).interpolate, false)
})

await t('没有 systemPrompt 服务时降级（不抛错、不注册）', async () => {
  const ctx = makeCtx({ systemPrompt: false })
  const r = await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.equal(ctx._sections.length, 0)
  assert.ok(r !== undefined || r === undefined, '不抛错即可')
})

await t('主机不支持 ctx.inject 时降级（system 不可用，但 user 监听仍可挂）', async () => {
  const ctx = makeCtx({ systemPrompt: true, reactive: false })
  const r = await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.ok(r && r.mode === 'dynamic')
  assert.equal(ctx._sections.length, 0)
  assert.ok(ctx._listeners.has('agent/pre-step'))
})

await t('section 的 disposer 可卸载', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  const r = await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.ok(ctx._sections.length >= 6)
  r.dispose()
  assert.equal(ctx._sections.length, 0)
})

// ── user 模式 ────────────────────────────────────────────────────────
await t('user 模式挂 pre-step 监听', async () => {
  const ctx = makeCtx()
  const r = await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  assert.ok(r && r.mode === 'dynamic')
  assert.ok(ctx._listeners.has('agent/pre-step'))
})

await t('user 模式注入一条 role=user 的消息', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected)
  await preStep(ctx._listeners.get('agent/pre-step'), agent, { turn: 1, step: 1 })
  assert.equal(injected.length, 1)
  assert.equal(injected[0].message.role, 'user')
  assert.equal(injected[0].message.source.kind, 'agent-team-playbook-inject')
  assert.equal(agent.inbox.nextStep.length, 0, '应在本步送达，而不是排队到 next-step')
})

await t('user 注入与该步用户消息同一次送达（插入在用户输入之后、上下文快照之前）', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const agent = makeAgent([])
  const h = ctx._listeners.get('agent/pre-step')
  const user = { id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '用户消息' }] }
  const snapshot = { id: 'ctx1', role: 'user', source: { kind: 'context', form: 'snapshot' }, content: [] }
  const decision = await h(
    { agent, messages: [user], turn: 1, step: 1 },
    async () => ({ kind: 'enter', messages: [user, snapshot] }),
  )
  assert.deepEqual(
    decision.messages.map((m) => m.source.kind),
    ['user', 'agent-team-playbook-inject', 'context'],
    '注入应与用户输入同在一次决策里，且在用户输入之后、快照之前',
  )
  assert.equal(agent.inbox.nextStep.length, 0, '不应排队到 next-step')
})

await t('user 模式：同一回合多个 step 只注入一次（真机契约）', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected)
  const h = ctx._listeners.get('agent/pre-step')
  for (const step of [1, 2, 3]) {
    await preStep(h, agent, { turn: 3, step })
  }
  assert.equal(injected.length, 1, `同一回合 3 个 step 应只注入 1 次，实际 ${injected.length}`)
})

await t('没有历史 API 的主机：同一 agent 只注入一次（不随回合膨胀）', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected)
  const h = ctx._listeners.get('agent/pre-step')
  for (const turn of [1, 2, 3]) {
    await preStep(h, agent, { turn, step: 1 })
    await preStep(h, agent, { turn, step: 2 })
  }
  assert.equal(injected.length, 1, `3 个回合也只该注入 1 次（否则上下文线性膨胀），实际 ${injected.length}`)
})

await t('会话历史里已有同内容 → 不重复注入（与 DSH 自带加载器同语义）', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected, { history: true })
  const h = ctx._listeners.get('agent/pre-step')
  await preStep(h, agent, { turn: 1, step: 1 }) // 第 1 次注入
  assert.equal(injected.length, 1)
  // 模拟消息被领走并写进会话历史
  const delivered = injected[0].message
  agent.inbox.nextStep.length = 0
  agent._addHistory(7, delivered)
  await preStep(h, agent, { turn: 2, step: 1 })
  assert.equal(injected.length, 1, '历史里已有同一份内容，不该再插')
  await preStep(h, agent, { turn: 3, step: 1 })
  assert.equal(injected.length, 1)
})

await t('上下文被压缩掉之后会重新注入（不会永久丢失）', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected, { history: true })
  const h = ctx._listeners.get('agent/pre-step')
  await preStep(h, agent, { turn: 1, step: 1 })
  const delivered = injected[0].message
  agent.inbox.nextStep.length = 0
  agent._addHistory(7, delivered)
  await preStep(h, agent, { turn: 2, step: 1 })
  assert.equal(injected.length, 1)
  // 模拟压缩：历史里那条没了
  agent._compact()
  await preStep(h, agent, { turn: 3, step: 1 })
  assert.equal(injected.length, 2, '压缩后应重新注入')
})

await t('user 模式：本 step 已领到同源消息时不重复插', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected)
  const mine = { role: 'user', source: { kind: 'agent-team-playbook-inject' } }
  const h = ctx._listeners.get('agent/pre-step')
  await h({ agent, messages: [mine], turn: 9, step: 1 }, async () => ({ kind: 'enter', messages: [mine] }))
  assert.equal(injected.length, 0)
})

await t('user 模式：拿不到 turn 的主机退化为每 agent 一次', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected)
  const h = ctx._listeners.get('agent/pre-step')
  await preStep(h, agent, {})
  await preStep(h, agent, {})
  assert.equal(injected.length, 1)
})

await t('user 模式 reject 时不注入', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected)
  await preStep(ctx._listeners.get('agent/pre-step'), agent, { turn: 1, step: 1 }, async () => ({ kind: 'reject' }))
  assert.equal(injected.length, 0)
})

await t('找不到 AGENTS.md 时不挂载（不注入空内容）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  const r = await A.attachInject(ctx, { injectMode: 'system' }, '/nonexistent-dir-xyz')
  assert.ok(r && r.mode === 'dynamic')
  assert.ok(ctx._sections.length >= 6)
  // 内容为空时装配返回空串（不注入空内容）
  for (const section of ctx._sections) assert.equal(section.text({ agent: undefined }), '')
})

// ── 按工作区独立（全局参数 + 工作区覆盖）──────────────────────────────
await t('按工作区独立：全局 off，本工作区覆盖 system → 只对该工作区注入', async () => {
  const cfgFile = path.join(sandbox, 'ws-inject.json')
  process.env.ATP_WORKSPACE_CONFIG = cfgFile
  const W = await import(ROOT + '/lib/workspace-config.js')
  W.resetWorkspaceConfigCache()
  const ok = W.saveWorkspaceConfig(INSTALLED, { injectMode: 'system', injectContent: 'core', injectMaxBytes: 65536 })
  assert.equal(ok.ok, true)

  const ctx = makeCtx({ systemPrompt: true })
  const r = await A.attachInject(ctx, { injectMode: 'off' }, ROOT + '/playbook')
  assert.ok(r && r.mode === 'dynamic')

  const installedAgent = makeAgent([], { cwd: INSTALLED })
  const plainAgent = makeAgent([], { cwd: PLAIN })
  const a = activeTextAt(ctx, I.DEFAULT_SYSTEM_ORDER, installedAgent)
  const b = activeTextAt(ctx, I.DEFAULT_SYSTEM_ORDER, plainAgent)
  assert.ok(a.length > 100, '本工作区覆盖 system 后应注入正文')
  assert.equal(b, '', '没覆盖的工作区仍应按全局 off 不注入')

  W.clearWorkspaceConfig(INSTALLED)
  delete process.env.ATP_WORKSPACE_CONFIG
  W.resetWorkspaceConfigCache()
})

await t('按工作区独立：内容量/字节上限覆盖后，注入正文随之变化', async () => {
  const cfgFile = path.join(sandbox, 'ws-inject2.json')
  process.env.ATP_WORKSPACE_CONFIG = cfgFile
  const W = await import(ROOT + '/lib/workspace-config.js')
  W.resetWorkspaceConfigCache()
  const ok = W.saveWorkspaceConfig(INSTALLED, { injectMode: 'user', injectContent: 'summary', injectMaxBytes: 2048 })
  assert.equal(ok.ok, true)
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'off' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected, { cwd: INSTALLED })
  await preStep(ctx._listeners.get('agent/pre-step'), agent, { turn: 1, step: 1 }, async () => ({ kind: 'enter' }))
  assert.equal(injected.length, 1)
  const message = injected[0]?.message
  const text = (message?.content ?? []).map((part) => part?.text ?? '').join('')
  assert.ok(text.length > 0 && text.length < 4000, `summary 注入应更短：${text.length}`)
  W.clearWorkspaceConfig(INSTALLED)
  delete process.env.ATP_WORKSPACE_CONFIG
  W.resetWorkspaceConfigCache()
})

await t('按工作区独立：作用范围开关覆盖后，子代理按本工作区的值被排除', async () => {
  const cfgFile = path.join(sandbox, 'ws-inject3.json')
  process.env.ATP_WORKSPACE_CONFIG = cfgFile
  const W = await import(ROOT + '/lib/workspace-config.js')
  W.resetWorkspaceConfigCache()
  W.saveWorkspaceConfig(INSTALLED, { injectMode: 'user', applyToSubagents: false })
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user', applyToSubagents: true }, ROOT + '/playbook')
  const injected = []
  // 子代理（header.origin=subagent）→ 本工作区开关为 false，应排除
  const sub = makeAgent(injected, { cwd: INSTALLED, header: { origin: 'subagent' } })
  await preStep(ctx._listeners.get('agent/pre-step'), sub, { turn: 1, step: 1 }, async () => ({ kind: 'enter' }))
  assert.equal(injected.length, 0, '工作区把对子代理关了，子代理不应注入（即使基线是开的）')
  W.clearWorkspaceConfig(INSTALLED)
  delete process.env.ATP_WORKSPACE_CONFIG
  W.resetWorkspaceConfigCache()
})

await t('按工作区独立：覆盖 systemOrder=600 后，激活位置从 100 切到 600', async () => {
  const cfgFile = path.join(sandbox, 'ws-order.json')
  process.env.ATP_WORKSPACE_CONFIG = cfgFile
  const W = await import(ROOT + '/lib/workspace-config.js')
  W.resetWorkspaceConfigCache()
  const ok = W.saveWorkspaceConfig(INSTALLED, { injectMode: 'system', systemOrder: 600 })
  assert.equal(ok.ok, true, 'systemOrder 600 应可保存')
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'system', systemOrder: 100 }, ROOT + '/playbook')
  const agent = makeAgent([], { cwd: INSTALLED })
  assert.equal(activeTextAt(ctx, 100, agent), '', '基线的 100 位置不应再出正文')
  assert.ok(activeTextAt(ctx, 600, agent).length > 0, '工作区选择的 600 位置应出正文')
  W.clearWorkspaceConfig(INSTALLED)
  delete process.env.ATP_WORKSPACE_CONFIG
  W.resetWorkspaceConfigCache()
})

await t('多 section 注册：同一会话只有一个位置出正文（不重复注入）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'system', systemOrder: 100 }, ROOT + '/playbook')
  const agent = makeAgent([], { cwd: INSTALLED })
  const texts = ctx._sections.map((section) => section.text({ agent }))
  const nonEmpty = texts.filter((text) => text.length > 0)
  assert.equal(nonEmpty.length, 1, `应只有 1 个位置出正文，实际 ${nonEmpty.length}`)
  assert.equal(nonEmpty[0], texts[ctx._sections.findIndex((section) => section.order === 100)])
  // 同一位置只出一份正文，不因多 section 而重复
  assert.equal(texts.filter((text) => text.includes('事件 → 任务 → 调度器')).length, 1)
})

await t('多 section 注册：off/user 模式下所有位置都不出正文', async () => {
  for (const injectMode of ['off', 'user']) {
    const ctx = makeCtx({ systemPrompt: true })
    await A.attachInject(ctx, { injectMode }, ROOT + '/playbook')
    const agent = makeAgent([], { cwd: INSTALLED })
    const nonEmpty = ctx._sections.filter((section) => section.text({ agent }).length > 0)
    assert.equal(nonEmpty.length, 0, `${injectMode} 模式不应有 section 出正文`)
  }
})

await t('system 注入优先读工作区最新核心（外部改动不必经过 fs 工具也能反映）', async () => {
  const { writeFileSync, mkdirSync, readFileSync, rmSync } = await import('node:fs')
  const dir = path.join(sandbox, 'ws-core')
  mkdirSync(dir, { recursive: true })
  const coreText = readFileSync(ROOT + '/playbook/AGENTS.md', 'utf8')
  writeFileSync(path.join(dir, 'AGENTS.playbook.md'), coreText.replace('## 1. 总纲（全文最高原则）', '## 1. 总纲（全文最高原则）\n\nWS_CUSTOM_MARKER\n'))
  writeFileSync(path.join(dir, '.atp-layout.json'), JSON.stringify({ version: 1, core: 'AGENTS.playbook.md', active: true }))
  process.env.ATP_WORKSPACE_CONFIG = path.join(sandbox, 'ws-core.json')
  const W = await import(ROOT + '/lib/workspace-config.js')
  W.resetWorkspaceConfigCache()
  const saved = W.saveWorkspaceConfig(dir, { injectMode: 'system', systemOrder: 100 })
  assert.equal(saved.ok, true, saved.error)
  const eff = W.resolveWorkspaceConfig(dir, { injectMode: 'off' })
  assert.equal(eff.values.injectMode, 'system', JSON.stringify(eff))
  const IJ = await import(ROOT + '/lib/inject.js')
  const dbg = IJ.workspaceCoreFile(dir)
  assert.ok(dbg !== undefined, `workspaceCoreFile 应识别：${dir}`)
  assert.ok(dbg.text.includes('WS_CUSTOM_MARKER'), `工作区核心应含标记：${dbg.file}`)
  const ctx = makeCtx({ systemPrompt: true })
  await A.attachInject(ctx, { injectMode: 'off' }, ROOT + '/playbook')
  const text = activeTextAt(ctx, 100, makeAgent([], { cwd: dir }))
  assert.ok(text.includes('WS_CUSTOM_MARKER'), `应注入工作区里的最新核心内容（len=${text.length}）`)
  W.clearWorkspaceConfig(dir)
  delete process.env.ATP_WORKSPACE_CONFIG
  W.resetWorkspaceConfigCache()
})

// ── 作用范围（用户要求：别干扰没装规程的会话；子代理/队友可关）──────────
await t('user 模式：没装规程的工作区完全不注入（不破坏用户自己的组织）', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = makeAgent(injected, { cwd: PLAIN })
  await preStep(ctx._listeners.get('agent/pre-step'), agent, { turn: 1, step: 1 })
  assert.equal(injected.length, 0, '没装规程不该注入')
})

await t('user 模式：普通子代理可关闭（主会话不受影响）', async () => {
  const ctx = makeCtx()
  await A.attachInject(ctx, { injectMode: 'user', applyToSubagents: false }, ROOT + '/playbook')
  const injected = []
  const sub = makeAgent(injected, { header: { origin: 'subagent' } })
  const main = makeAgent(injected)
  const h = ctx._listeners.get('agent/pre-step')
  await preStep(h, sub, { turn: 1, step: 1 })
  await preStep(h, main, { turn: 1, step: 1 })
  assert.equal(injected.length, 1, '只应给主会话注入 1 次')
})

await t('system 模式：section 文本按会话判定（装了才给正文）', async () => {
  const ctx = makeCtx({ systemPrompt: true })
  const r = await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  const section = sectionAt(ctx, I.DEFAULT_SYSTEM_ORDER)
  const textFn = section.text
  assert.equal(typeof textFn, 'function', 'system 段文本必须是函数（按会话判定）')
  const installed = textFn({ agent: makeAgent([], { cwd: INSTALLED }) })
  const plain = textFn({ agent: makeAgent([], { cwd: PLAIN }) })
  assert.ok(installed.includes('事件 → 任务 → 调度器'), '装了规程应返回正文')
  assert.equal(plain, '', '没装规程应返回空串（不干扰）')
  const noAgent = textFn({})
  assert.equal(noAgent, '', '拿不到会话时也不注入（fail-closed）')
  r.dispose()
})

rmSync(sandbox, { recursive: true, force: true })

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
