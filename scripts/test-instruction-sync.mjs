#!/usr/bin/env node
/** B 方案：会话外改动指令文件 → 自动提醒 agent read 一次（触发原生同步）。 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const S = await import(ROOT + '/lib/instruction-sync.js')
const W = await import(ROOT + '/lib/workspace-config.js')
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-sync-'))
process.env.ATP_WORKSPACE_CONFIG = path.join(sandbox, 'ws.json')
process.env.DSH_HOME = path.join(sandbox, 'home')
mkdirSync(process.env.DSH_HOME, { recursive: true })

const mkCtx = () => {
  const listeners = new Map()
  return {
    ctx: {
      on: (name, fn) => { listeners.set(name, fn); return () => listeners.delete(name) },
      get: (name) => (name === 'agents' ? { get: () => undefined } : undefined),
      logger: { warn: () => {} },
    },
    listeners,
  }
}
const mkAgent = (cwd) => ({
  id: 'a1', session: { id: 's1', header: { cwd } },
  inbox: { nextStep: [], prepend(target, msg) { this.nextStep.unshift(msg) } },
})
const SRC = 'agent-team-playbook-sync'
const preStep = async (fn, agent, turn = 1, step = 1) => {
  const claimed = agent.inbox.nextStep.splice(0)
  return fn({ agent, messages: claimed, turn, step }, async () => ({ kind: 'enter', messages: claimed }))
}
/** 本步决策里本插件要送达的提醒。 */
const syncMessages = (decision) => (decision?.messages ?? []).filter((m) => m?.source?.kind === SRC)
const workspace = (name, extra = '') => {
  const dir = path.join(sandbox, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'AGENTS.md'), `# AGENTS.md（常驻核心 · vtest）\n\n${extra}`)
  return dir
}

let n = 0
const t = async (name, fn) => {
  try { await fn(); n += 1; console.log(`  ✓ ${name}`) }
  catch (error) { console.error(`  ✗ ${name} - ${error.message}`); process.exitCode = 1 }
}

await t('off 模式：首次建立基线不提醒；文件改动后提醒一次；重复 pre-step 不刷屏', async () => {
  const c = mkCtx()
  await S.attachInstructionSync(c.ctx, { injectMode: 'off' })
  const h = c.listeners.get('agent/pre-step')
  const dir = workspace('ws1')
  W.saveWorkspaceConfig(dir, { injectMode: 'off' })
  const agent = mkAgent(dir)
  const baseline = await preStep(h, agent)
  assert.equal(syncMessages(baseline).length, 0, '首次不应提醒')
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nchanged\n')
  const decision = await preStep(h, agent)
  assert.equal(syncMessages(decision).length, 1)
  const text = syncMessages(decision)[0].content[0].text
  assert.ok(text.includes('检测到指令文件'), text)
  assert.ok(text.includes('read'), text)
  assert.equal(agent.inbox.nextStep.length, 0, '提醒应在同一步送达，而不是排队到 next-step')
  // 同一处改动不重复提醒
  assert.equal(syncMessages(await preStep(h, agent)).length, 0, '同一处改动不应重复提醒')
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nchanged2\n')
  assert.equal(syncMessages(await preStep(h, agent, 2, 1)).length, 1, '下一轮再次改动应再提醒')
})

await t('同一轮内多次改动/多个 step：最多提醒一次（不刷屏）', async () => {
  const c = mkCtx()
  await S.attachInstructionSync(c.ctx, {})
  const h = c.listeners.get('agent/pre-step')
  const dir = workspace('ws-batch')
  W.saveWorkspaceConfig(dir, { injectMode: 'off' })
  const agent = mkAgent(dir)
  await preStep(h, agent, 2, 1) // 建立基线（第 2 轮）
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nbatch1\n')
  assert.equal(syncMessages(await preStep(h, agent, 2, 2)).length, 1, '本轮第一次改动应提醒')
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nbatch2\n')
  assert.equal(syncMessages(await preStep(h, agent, 2, 3)).length, 0, '同一轮后续改动不再提醒')
  assert.equal(syncMessages(await preStep(h, agent, 3, 1)).length, 1, '下一轮应合并提醒一次')
})

await t('原生本步已刷新指令（fs 工具改的）：不提醒', async () => {
  const c = mkCtx()
  await S.attachInstructionSync(c.ctx, {})
  const h = c.listeners.get('agent/pre-step')
  const dir = workspace('ws-native')
  W.saveWorkspaceConfig(dir, { injectMode: 'off' })
  const agent = mkAgent(dir)
  await preStep(h, agent, 1, 1)
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nnative\n')
  const decision = await h(
    { agent, messages: [], turn: 1, step: 2 },
    async () => ({ kind: 'enter', messages: [{ source: { kind: 'agent-instructions' }, content: [{ type: 'text', text: 'Updated instructions from: AGENTS.md\n\nnew' }] }] }),
  )
  assert.equal(syncMessages(decision).length, 0, '原生已刷新时不应重复提醒')
})

await t('system 模式：不提醒（本插件自己注入最新核心）', async () => {
  const c = mkCtx()
  await S.attachInstructionSync(c.ctx, {})
  const h = c.listeners.get('agent/pre-step')
  const dir = workspace('ws2')
  W.saveWorkspaceConfig(dir, { injectMode: 'system' })
  const agent = mkAgent(dir)
  await preStep(h, agent)
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nchanged\n')
  assert.equal(syncMessages(await preStep(h, agent)).length, 0)
})

await t('没装规程的工作区：不提醒', async () => {
  const c = mkCtx()
  await S.attachInstructionSync(c.ctx, {})
  const h = c.listeners.get('agent/pre-step')
  const dir = path.join(sandbox, 'plain')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'AGENTS.md'), '# 用户自己的规则\n')
  const agent = mkAgent(dir)
  await preStep(h, agent)
  writeFileSync(path.join(dir, 'AGENTS.md'), '# 用户自己的规则 2\n')
  assert.equal(syncMessages(await preStep(h, agent)).length, 0)
})

await t('提醒与该步用户消息同一次送达（插入在用户输入之后、上下文快照之前）', async () => {
  const c = mkCtx()
  await S.attachInstructionSync(c.ctx, {})
  const h = c.listeners.get('agent/pre-step')
  const dir = workspace('ws-same-step')
  W.saveWorkspaceConfig(dir, { injectMode: 'off' })
  const agent = mkAgent(dir)
  await preStep(h, agent) // 建立基线
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nsame-step\n')
  const user = { id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '用户消息' }] }
  const snapshot = { id: 'ctx1', role: 'user', source: { kind: 'context', form: 'snapshot' }, content: [] }
  const decision = await h(
    { agent, messages: [user], turn: 2, step: 1 },
    async () => ({ kind: 'enter', messages: [user, snapshot] }),
  )
  assert.deepEqual(
    decision.messages.map((m) => m.source.kind),
    ['user', SRC, 'context'],
    '提醒应与用户输入同在一次决策里，且在用户输入之后、快照之前',
  )
  assert.equal(agent.inbox.nextStep.length, 0, '不应排队到 next-step')
})

rmSync(sandbox, { recursive: true, force: true })
console.log(`\n通过 ${n} 项，失败 ${process.exitCode === 1 ? 1 : 0} 项`)
