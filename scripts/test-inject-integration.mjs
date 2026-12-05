// inject 层集成测试：模拟 cordis 上下文，验证 system / user 两种模式真的生效
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const A = await import(ROOT + '/lib/inject-attach.js')
const I = await import(ROOT + '/lib/inject.js')
import assert from 'node:assert'

let pass = 0, fail = 0
const t = async (name, fn) => { try { await fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

const makeCtx = (withSystemPrompt = false) => {
  const sections = []
  const listeners = new Map()
  const ctx = {
    on(ev, fn) { listeners.set(ev, fn) },
    off(ev, fn) { if (listeners.get(ev) === fn) listeners.delete(ev) },
    logger: { warn: (m) => console.log('    [warn]', m), info: () => {} },
    get: (n) => (n === 'systemPrompt' && withSystemPrompt ? ctx.systemPrompt : undefined),
    systemPrompt: {
      section(sec) { sections.push(sec); return () => sections.pop() },
      getSectionOrder: (n) => I.ORDER_HINTS[n] ?? 0,
    },
    _sections: sections,
    _listeners: listeners,
  }
  return ctx
}

// ── off 模式：什么都不做 ──────────────────────────────────────────────
await t('off 模式不挂载（不干扰内置加载器）', async () => {
  const ctx = makeCtx(true)
  const r = await A.attachInject(ctx, {}, ROOT + '/playbook')
  assert.equal(r, undefined)
  assert.equal(ctx._sections.length, 0)
  assert.equal(ctx._listeners.size, 0)
})

// ── system 模式 ──────────────────────────────────────────────────────
await t('system 模式注册 section', async () => {
  const ctx = makeCtx(true)
  const r = await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.ok(r && r.mode === 'system', '应返回 mode=system')
  assert.equal(ctx._sections.length, 1)
  assert.equal(ctx._sections[0].name, 'agent-team-playbook:instructions')
})

await t('system 模式 order 可设置（前置 -500）', async () => {
  const ctx = makeCtx(true)
  await A.attachInject(ctx, { injectMode: 'system', systemOrder: -500 }, ROOT + '/playbook')
  assert.equal(ctx._sections[0].order, -500)
})

await t('system 模式默认 order=100', async () => {
  const ctx = makeCtx(true)
  await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.equal(ctx._sections[0].order, I.DEFAULT_SYSTEM_ORDER)
})

await t('system 模式内容含核心全文', async () => {
  const ctx = makeCtx(true)
  await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  const text = ctx._sections[0].text
  assert.ok(text.includes('事件 → 任务 → 调度器'), '应含核心章节标题')
  assert.ok(text.startsWith('<system-reminder>'), '应是 system-reminder 帧')
})

await t('system 模式可只注入摘要（省上下文）', async () => {
  const ctx = makeCtx(true)
  await A.attachInject(ctx, { injectMode: 'system', injectContent: 'summary' }, ROOT + '/playbook')
  const text = ctx._sections[0].text
  assert.ok(text.length < 2000, `摘要应短，实际 ${text.length}`)
  assert.ok(text.includes('03-流水线.md'))
})

await t('system 模式 interpolate:false（避免 {{}} 被当变量）', async () => {
  const ctx = makeCtx(true)
  await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.equal(ctx._sections[0].interpolate, false)
})

await t('没有 systemPrompt 服务时降级（不抛错）', async () => {
  const ctx = makeCtx(false)
  const r = await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  assert.equal(r, undefined)
})

await t('section 返回的 disposer 可卸载', async () => {
  const ctx = makeCtx(true)
  const r = await A.attachInject(ctx, { injectMode: 'system' }, ROOT + '/playbook')
  r.dispose()
  assert.equal(ctx._sections.length, 0)
})

// ── user 模式 ────────────────────────────────────────────────────────
await t('user 模式挂 pre-step 监听', async () => {
  const ctx = makeCtx(false)
  const r = await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  assert.ok(r && r.mode === 'user')
  assert.ok(ctx._listeners.has('agent/pre-step'))
})

await t('user 模式注入一条 role=user 的消息', async () => {
  const ctx = makeCtx(false)
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = {
    inbox: { nextStep: [], nextTurn: [], prepend(w, m) { injected.push(m); this.nextStep.push(m) } },
  }
  await ctx._listeners.get('agent/pre-step')({ agent }, async () => ({ kind: 'enter', messages: [] }))
  assert.equal(injected.length, 1)
  assert.equal(injected[0].role, 'user')
  assert.equal(injected[0].source.kind, 'agent-team-playbook-inject')
})

await t('user 模式不重复注入（基线只一次）', async () => {
  const ctx = makeCtx(false)
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = { inbox: { nextStep: [], nextTurn: [], prepend(w, m) { injected.push(m); this.nextStep.push(m) } } }
  const h = ctx._listeners.get('agent/pre-step')
  await h({ agent }, async () => ({ kind: 'enter', messages: [] }))
  await h({ agent }, async () => ({ kind: 'enter', messages: [] }))
  assert.equal(injected.length, 1, `应只注入一次，实际 ${injected.length}`)
})

await t('user 模式 reject 时不注入', async () => {
  const ctx = makeCtx(false)
  await A.attachInject(ctx, { injectMode: 'user' }, ROOT + '/playbook')
  const injected = []
  const agent = { inbox: { nextStep: [], nextTurn: [], prepend(w, m) { injected.push(m) } } }
  await ctx._listeners.get('agent/pre-step')({ agent }, async () => ({ kind: 'reject' }))
  assert.equal(injected.length, 0)
})

await t('找不到 AGENTS.md 时不挂载（不注入空内容）', async () => {
  const ctx = makeCtx(true)
  const r = await A.attachInject(ctx, { injectMode: 'system' }, '/nonexistent-dir-xyz')
  assert.equal(r, undefined)
  assert.equal(ctx._sections.length, 0)
})

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
