// 作用范围判定测试：只作用于"装了规程的工作区"；子代理 / 团队队友可分别开关
import assert from 'node:assert'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const S = await import(pathToFileURL(path.join(ROOT, 'lib/scope.js')).href)
const { OURS_SIGNATURE } = await import(pathToFileURL(path.join(ROOT, 'lib/install.js')).href)
const SCHEMA = await import(pathToFileURL(path.join(ROOT, 'lib/config-schema.js')).href)

let pass = 0
let fail = 0
const t = async (name, fn) => {
  try {
    await fn()
    console.log('  ✓', name)
    pass += 1
  } catch (error) {
    console.log('  ✗', name, '-', error?.message ?? error)
    fail += 1
  }
}

const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-scope-'))
const installedDir = path.join(sandbox, 'installed')
const plainDir = path.join(sandbox, 'plain')
mkdirSync(path.join(installedDir, 'docs', 'workflow', 'rules'), { recursive: true })
mkdirSync(plainDir, { recursive: true })
writeFileSync(path.join(installedDir, 'AGENTS.md'), `${OURS_SIGNATURE} 常驻核心 · vtest）\n`)
writeFileSync(path.join(plainDir, 'AGENTS.md'), '# 我自己的 AGENTS.md\n')

const agent = (header = {}) => ({ id: 'a1', session: { id: 's1', header }, inbox: { nextStep: [], prepend() {} } })
const cfg = (patch = {}) => ({ ...SCHEMA.defaults(), ...patch })

try {
  await t('装了规程的工作区 → 判定为已安装', () => {
    S.resetScopeCache()
    assert.equal(S.isPlaybookInstalled(installedDir), true)
  })
  await t('没装规程的工作区 → 判定为未安装（含只有用户自己的 AGENTS.md）', () => {
    S.resetScopeCache()
    assert.equal(S.isPlaybookInstalled(plainDir), false)
  })
  await t('路径无效/空不抛错，返回未安装', () => {
    assert.equal(S.isPlaybookInstalled(undefined), false)
    assert.equal(S.isPlaybookInstalled(''), false)
    assert.equal(S.isPlaybookInstalled('/nonexistent-dir-xyz'), false)
  })
  await t('缓存生效且可清空', () => {
    S.resetScopeCache()
    assert.equal(S.isPlaybookInstalled(installedDir), true)
    // 删掉文件后 5 秒内仍读缓存（避免每步都打盘）
    rmSync(path.join(installedDir, 'AGENTS.md'))
    rmSync(path.join(installedDir, 'docs'), { recursive: true, force: true })
    assert.equal(S.isPlaybookInstalled(installedDir), true)
    S.resetScopeCache()
    assert.equal(S.isPlaybookInstalled(installedDir), false)
    // 复原
    writeFileSync(path.join(installedDir, 'AGENTS.md'), `${OURS_SIGNATURE} 常驻核心 · vtest）\n`)
    mkdirSync(path.join(installedDir, 'docs', 'workflow', 'rules'), { recursive: true })
    S.resetScopeCache() // 复原后清掉"未安装"的缓存
  })

  await t('主会话：装了规程 → 生效', () => {
    const decision = S.decideScope(agent({ cwd: installedDir }), cfg(), undefined)
    assert.equal(decision.ok, true)
    assert.equal(decision.kind, 'main')
  })
  await t('主会话：没装规程 → 完全不作用（不破坏用户自己的组织）', () => {
    const decision = S.decideScope(agent({ cwd: plainDir }), cfg(), undefined)
    assert.equal(decision.ok, false)
    assert.equal(decision.reason, 'not-installed')
  })
  await t('拿不到 cwd → 不作用（fail-closed）', () => {
    assert.equal(S.decideScope(agent({}), cfg(), undefined).ok, false)
    assert.equal(S.decideScope(undefined, cfg(), undefined).ok, false)
  })

  await t('普通子代理：默认生效', () => {
    const sub = agent({ cwd: installedDir, origin: 'subagent' })
    assert.equal(S.classifySession(sub, undefined), 'subagent')
    assert.equal(S.decideScope(sub, cfg(), undefined).ok, true)
  })
  await t('普通子代理：开关关掉后不作用，主会话不受影响', () => {
    const sub = agent({ cwd: installedDir, origin: 'subagent' })
    const main = agent({ cwd: installedDir })
    const off = cfg({ applyToSubagents: false })
    assert.equal(S.decideScope(sub, off, undefined).ok, false)
    assert.equal(S.decideScope(sub, off, undefined).reason, 'subagent-disabled')
    assert.equal(S.decideScope(main, off, undefined).ok, true)
  })
  await t('delegationDepth>0 也按子代理处理', () => {
    const sub = agent({ cwd: installedDir, delegationDepth: 2 })
    assert.equal(S.classifySession(sub, undefined), 'subagent')
  })

  await t('团队队友：agentTeams.tryMembership 判定为 team', () => {
    const teammate = agent({ cwd: installedDir, origin: 'subagent' })
    const teamService = { tryMembership: (a) => (a === teammate ? { role: 'teammate' } : undefined) }
    assert.equal(S.classifySession(teammate, teamService), 'team')
    assert.equal(S.decideScope(teammate, cfg(), teamService).ok, true)
  })
  await t('团队队友：开关关掉后不作用；Lead 仍生效', () => {
    const lead = agent({ cwd: installedDir })
    const teammate = agent({ cwd: installedDir, origin: 'subagent' })
    const teamService = {
      tryMembership: (a) => (a === lead ? { role: 'lead' } : a === teammate ? { role: 'teammate' } : undefined),
    }
    const off = cfg({ applyToTeam: false })
    assert.equal(S.classifySession(lead, teamService), 'main')
    assert.equal(S.decideScope(lead, off, teamService).ok, true, 'Lead 不受"对队友"开关影响')
    assert.equal(S.decideScope(teammate, off, teamService).ok, false)
    assert.equal(S.decideScope(teammate, off, teamService).reason, 'team-disabled')
  })
  await t('agentTeams 服务抛错时不影响判定（退化为 header 判定）', () => {
    const sub = agent({ cwd: installedDir, origin: 'subagent' })
    const broken = { tryMembership: () => { throw new Error('boom') } }
    assert.equal(S.classifySession(sub, broken), 'subagent')
    assert.equal(S.decideScope(sub, cfg(), broken).ok, true)
  })

  await t('两个开关的默认值都是开启（schema 与运行时一致）', () => {
    assert.equal(SCHEMA.defaults().applyToSubagents, true)
    assert.equal(SCHEMA.defaults().applyToTeam, true)
    assert.equal(SCHEMA.SPEC_BY_KEY.get('applyToSubagents')?.group, 'scope')
    assert.equal(SCHEMA.SPEC_BY_KEY.get('applyToTeam')?.group, 'scope')
  })
} finally {
  rmSync(sandbox, { recursive: true, force: true })
}

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
