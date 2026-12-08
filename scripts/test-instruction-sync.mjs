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
const preStep = async (fn, agent, turn = 1, step = 1) => fn({ agent, messages: [], turn, step }, async () => ({ kind: 'enter', messages: [] }))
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
  await preStep(h, agent)
  assert.equal(agent.inbox.nextStep.length, 0, '首次不应提醒')
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nchanged\n')
  await preStep(h, agent)
  assert.equal(agent.inbox.nextStep.length, 1)
  const text = agent.inbox.nextStep[0].content[0].text
  assert.ok(text.includes('检测到指令文件'), text)
  assert.ok(text.includes('read'), text)
  // 模拟消费掉这条提醒（真实流程每步会清空 next-step），再验证不会重复
  agent.inbox.nextStep.length = 0
  await preStep(h, agent)
  assert.equal(agent.inbox.nextStep.length, 0, '同一处改动不应重复提醒')
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nchanged2\n')
  await preStep(h, agent, 2, 1)
  assert.equal(agent.inbox.nextStep.length, 1, '下一轮再次改动应再提醒')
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
  await preStep(h, agent, 2, 2)
  assert.equal(agent.inbox.nextStep.length, 1, '本轮第一次改动应提醒')
  agent.inbox.nextStep.length = 0
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\nbatch2\n')
  await preStep(h, agent, 2, 3)
  assert.equal(agent.inbox.nextStep.length, 0, '同一轮后续改动不再提醒')
  agent.inbox.nextStep.length = 0
  await preStep(h, agent, 3, 1)
  assert.equal(agent.inbox.nextStep.length, 1, '下一轮应合并提醒一次')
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
  const handler = h
  await handler({ agent, messages: [], turn: 1, step: 2 }, async () => ({ kind: 'enter', messages: [{ source: { kind: 'agent-instructions' }, content: [{ type: 'text', text: 'Updated instructions from: AGENTS.md\n\nnew' }] }] }))
  assert.equal(agent.inbox.nextStep.length, 0, '原生已刷新时不应重复提醒')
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
  await preStep(h, agent)
  assert.equal(agent.inbox.nextStep.length, 0)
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
  await preStep(h, agent)
  assert.equal(agent.inbox.nextStep.length, 0)
})

rmSync(sandbox, { recursive: true, force: true })
console.log(`\n通过 ${n} 项，失败 ${process.exitCode === 1 ? 1 : 0} 项`)
