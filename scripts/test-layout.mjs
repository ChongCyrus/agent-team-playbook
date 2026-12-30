#!/usr/bin/env node
/** system 模式布局：改名/还原/安装兼容/命令守卫。 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LAYOUT = await import(ROOT + '/lib/layout.js')
const MOVE = await import(ROOT + '/lib/layout-migrate.js')
const INSTALL = await import(ROOT + '/lib/install.js')
const SCOPE = await import(ROOT + '/lib/scope.js')
const WS = await import(ROOT + '/lib/workspace-config.js')
const IDX = await import(ROOT + '/lib/index.js')

const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-layout-'))
process.env.ATP_WORKSPACE_CONFIG = path.join(sandbox, 'ws.json')
const core = readFileSync(path.join(ROOT, 'playbook/AGENTS.md'), 'utf8')
const mk = (name, text) => {
  const dir = path.join(sandbox, name)
  mkdirSync(dir, { recursive: true })
  if (text !== undefined) writeFileSync(path.join(dir, 'AGENTS.md'), text)
  return dir
}

let n = 0
const t = async (name, fn) => {
  try {
    await fn()
    n += 1
    console.log(`  ✓ ${name}`)
  } catch (error) {
    console.error(`  ✗ ${name} - ${error.message}`)
    process.exitCode = 1
  }
}

await t('默认未启用布局；layoutCoreFor = AGENTS.md', () => {
  const dir = mk('plain')
  assert.equal(LAYOUT.readLayout(dir).active, false)
  assert.equal(LAYOUT.layoutCoreFor(dir), 'AGENTS.md')
})

await t('enable：没有 AGENTS.md 时拒绝', () => {
  const dir = mk('empty')
  const r = MOVE.enableSystemLayout(dir)
  assert.equal(r.ok, false)
  assert.match(r.error, /没有 AGENTS\.md/)
})

await t('enable：用户自己的 AGENTS.md（无签名）拒绝改名', () => {
  const dir = mk('mine', '# 我的规则\n')
  const r = MOVE.enableSystemLayout(dir)
  assert.equal(r.ok, false)
  assert.match(r.error, /签名不匹配/)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), true)
})

await t('enable：签名的核心 → 改名 + 标记；detectInstallation 仍认已安装', () => {
  const dir = mk('ours', core)
  const r = MOVE.enableSystemLayout(dir)
  assert.equal(r.ok, true)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false)
  assert.equal(existsSync(path.join(dir, 'AGENTS.playbook.md')), true)
  assert.equal(LAYOUT.readLayout(dir).active, true)
  assert.equal(SCOPE.detectInstallation(dir).core, true)
  assert.match(readFileSync(path.join(dir, 'AGENTS.playbook.md'), 'utf8'), /^# AGENTS\.playbook\.md（常驻核心/)
})

await t('enable 重复执行幂等；目标文件已存在时拒绝', () => {
  const dir = mk('twice', core)
  assert.equal(MOVE.enableSystemLayout(dir).ok, true)
  const again = MOVE.enableSystemLayout(dir)
  assert.equal(again.ok, true)
  assert.equal(again.already, true)
  const dir2 = mk('clash', core)
  writeFileSync(path.join(dir2, 'AGENTS.playbook.md'), 'x')
  const r = MOVE.enableSystemLayout(dir2)
  assert.equal(r.ok, false)
  assert.match(r.error, /已存在 AGENTS\.playbook\.md/)
})

await t('disable：还原 AGENTS.md 并删标记；重复执行幂等', () => {
  const dir = mk('restore', core)
  MOVE.enableSystemLayout(dir)
  const r = MOVE.disableSystemLayout(dir)
  assert.equal(r.ok, true)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), true)
  assert.equal(existsSync(path.join(dir, 'AGENTS.playbook.md')), false)
  assert.equal(LAYOUT.readLayout(dir).active, false)
  assert.match(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), /^# AGENTS\.md（常驻核心/)
  assert.equal(MOVE.disableSystemLayout(dir).already, true)
})

await t('disable：AGENTS.md 已存在时拒绝覆盖', () => {
  const dir = mk('keep', core)
  MOVE.enableSystemLayout(dir)
  writeFileSync(path.join(dir, 'AGENTS.md'), '# new\n')
  const r = MOVE.disableSystemLayout(dir)
  assert.equal(r.ok, false)
  assert.match(r.error, /已存在/)
})

await t('syncLayoutWithMode：off→system 自动启用；system→off 自动还原；无关改动不动', () => {
  const dir = mk('sync', core)
  const on = MOVE.syncLayoutWithMode(dir, { injectMode: 'system' }, { injectMode: 'off' })
  assert.equal(on.enabled, true, JSON.stringify(on))
  assert.equal(LAYOUT.readLayout(dir).active, true)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false)
  const same = MOVE.syncLayoutWithMode(dir, { injectMode: 'system' }, { injectMode: 'system' })
  assert.deepEqual(same, {})
  assert.equal(LAYOUT.readLayout(dir).active, true)
  const off = MOVE.syncLayoutWithMode(dir, { injectMode: 'off' }, { injectMode: 'system' })
  assert.equal(off.restored, true, JSON.stringify(off))
  assert.equal(LAYOUT.readLayout(dir).active, false)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), true)
  assert.deepEqual(MOVE.syncLayoutWithMode(dir, { injectMode: 'off' }, { injectMode: 'off' }), {})
})

await t('安装兼容：布局启用时核心写到 AGENTS.playbook.md，不产生 AGENTS.md', async () => {
  const dir = mk('install', core)
  MOVE.enableSystemLayout(dir)
  const r = await INSTALL.installAtomic({ sourceRoot: path.join(ROOT, 'playbook'), targetDir: dir, onConflict: 'overwrite' })
  assert.equal(r.ok, true, r.message)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false)
  assert.equal(existsSync(path.join(dir, 'AGENTS.playbook.md')), true)
  const detected = SCOPE.detectInstallation(dir)
  assert.equal(detected.core, true)
  assert.equal(detected.docs, true)
  const scanned = await INSTALL.scan({ sourceRoot: path.join(ROOT, 'playbook'), targetDir: dir })
  assert.equal(scanned.conflicts.length, 0, JSON.stringify(scanned.conflicts))
})

await t('/atp system on：非 system 模式拒绝；system 模式启用；off 还原', async () => {
  const dir = mk('cmd', core)
  const session = { id: 's1' }
  const ctx = { get: (name) => (name === 'workingDirectory' ? { get: () => dir } : undefined) }
  const invocation = { rawInput: 'system on', agent: { session } }
  const blocked = IDX._handleCommand(ctx, invocation, {})
  assert.equal(blocked.kind, 'error')
  assert.match(blocked.text, /先.*system/)
  WS.saveWorkspaceConfig(dir, { injectMode: 'system' })
  const on = IDX._handleCommand(ctx, invocation, {})
  assert.equal(on.kind, 'success', on.text)
  assert.equal(existsSync(path.join(dir, 'AGENTS.playbook.md')), true)
  WS.saveWorkspaceConfig(dir, { injectMode: 'off' })
  const off = IDX._handleCommand(ctx, { rawInput: 'system off', agent: { session } }, {})
  assert.equal(off.kind, 'success', off.text)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), true)
})

await t('新装默认：/atp install 写 AGENTS.playbook.md + 标记 + workspace 覆盖 system', async () => {
  const dir = path.join(sandbox, 'fresh-install')
  mkdirSync(dir, { recursive: true })
  const session = { id: 's1' }
  const ctx = { get: (name) => (name === 'workingDirectory' ? { get: () => dir } : undefined) }
  const r = await IDX._handleCommand(ctx, { rawInput: 'install', agent: { session } }, {})
  assert.equal(r.kind, 'success', r.text)
  assert.equal(existsSync(path.join(dir, 'AGENTS.playbook.md')), true)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false)
  assert.equal(LAYOUT.readLayout(dir).active, true)
  assert.match(readFileSync(path.join(dir, 'AGENTS.playbook.md'), 'utf8'), /^# AGENTS\.playbook\.md（常驻核心/)
  assert.equal(WS.resolveWorkspaceConfig(dir, {}).values.injectMode, 'system')
  const scanned = await INSTALL.scan({ sourceRoot: path.join(ROOT, 'playbook'), targetDir: dir })
  assert.equal(scanned.conflicts.length, 0, `system 安装后自检不应把首行文件名差异当冲突：${JSON.stringify(scanned.conflicts)}`)
})

await t('显式 off 的工作区：安装仍写 AGENTS.md，不启用布局', async () => {
  const dir = mk('off-install', core)
  WS.saveWorkspaceConfig(dir, { injectMode: 'off' })
  const session = { id: 's1' }
  const ctx = { get: (name) => (name === 'workingDirectory' ? { get: () => dir } : undefined) }
  const r = await IDX._handleCommand(ctx, { rawInput: 'install', agent: { session } }, {})
  assert.equal(r.kind, 'success', r.text)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), true)
  assert.equal(LAYOUT.readLayout(dir).active, false)
  assert.equal(WS.resolveWorkspaceConfig(dir, {}).values.injectMode, 'off')
})

await t('旧布局升级：/atp install 把本规程 AGENTS.md 迁到 AGENTS.playbook.md', async () => {
  const dir = mk('legacy-install', core)
  WS.saveWorkspaceConfig(dir, { injectMode: 'system' })
  const session = { id: 's1' }
  const ctx = { get: (name) => (name === 'workingDirectory' ? { get: () => dir } : undefined) }
  const r = await IDX._handleCommand(ctx, { rawInput: 'install', agent: { session } }, {})
  assert.equal(r.kind, 'success', r.text)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false)
  assert.equal(existsSync(path.join(dir, 'AGENTS.playbook.md')), true)
  assert.equal(LAYOUT.readLayout(dir).active, true)
})

await t('模式切换冲突：目标存在时 inspect 报冲突；覆盖/备份/改名可解', () => {
  const dir = mk('switch', core)
  writeFileSync(path.join(dir, 'AGENTS.playbook.md'), '# 用户自己的文件\n')
  const plan = MOVE.inspectModeTransition(dir, 'system')
  assert.equal(plan.ok, false)
  assert.equal(plan.conflict.rel, 'AGENTS.playbook.md')
  const renamed = MOVE.resolveLayoutConflict(plan.conflict, { action: 'rename', name: 'mine.md' })
  assert.equal(renamed.ok, true)
  assert.equal(existsSync(path.join(dir, 'mine.md')), true)
  assert.equal(MOVE.applyModeTransition(dir, 'system').ok, true)
  assert.equal(LAYOUT.readLayout(dir).active, true)
  writeFileSync(path.join(dir, 'AGENTS.md'), '# 用户自己的 AGENTS\n')
  const back = MOVE.inspectModeTransition(dir, 'off')
  assert.equal(back.ok, false)
  assert.equal(back.conflict.rel, 'AGENTS.md')
  assert.equal(MOVE.resolveLayoutConflict(back.conflict, { action: 'backup' }).ok, true)
  assert.equal(MOVE.applyModeTransition(dir, 'off').ok, true)
  assert.equal(LAYOUT.readLayout(dir).active, false)
})

await t('首行签名容错：版本号/文件名后自定义文字仍识别；改掉（常驻核心）才失效', async () => {
  const I = await import(ROOT + '/lib/install.js')
  const ok = [
    '# AGENTS.md（常驻核心 · v9.99 自定义）\n',
    '# AGENTS.playbook.md（常驻核心 · v9.99）\n',
    '# AGENTS.md 自定义说明（常驻核心 · v1.76）\n',
  ]
  for (const text of ok) assert.equal(I.hasOurSignature(text), true, text.trim())
  for (const text of ['# 协作规程（常驻核心 · v1.76）\n', '# AGENTS.md\n', '# 我的规则\n']) {
    assert.equal(I.hasOurSignature(text), false, text.trim())
  }
})

await t('附加环节命令 /atp polish、/atp arena、/atp audit-refine 给出可执行指引', async () => {
  const polish = IDX._handleCommand({ get: () => undefined }, { rawInput: 'polish' }, {})
  assert.equal(polish.kind, 'success')
  assert.ok(polish.text.includes('持续迭代打磨') && polish.text.includes('退出条件'), polish.text)
  const arena = IDX._handleCommand({ get: () => undefined }, { rawInput: 'arena' }, {})
  assert.equal(arena.kind, 'success')
  assert.ok(arena.text.includes('竞技场') && arena.text.includes('得分'), arena.text)
  const audit = IDX._handleCommand({ get: () => undefined }, { rawInput: 'audit-refine' }, {})
  assert.equal(audit.kind, 'success')
  assert.ok(audit.text.includes('宏观设计审计') && audit.text.includes('用户决策'), audit.text)
  const custom = IDX._handleCommand({ get: () => undefined }, { rawInput: 'polish 5轮' }, {})
  assert.ok(custom.text.includes('5轮'), custom.text)
})

rmSync(sandbox, { recursive: true, force: true })
console.log(`\n通过 ${n} 项，失败 ${process.exitCode === 1 ? 1 : 0} 项`)
