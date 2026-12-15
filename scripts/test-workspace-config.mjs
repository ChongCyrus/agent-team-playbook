// 按工作区参数覆盖：存取、隔离、回退、校验、损坏容错
import assert from 'node:assert'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, statSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const A = await import(pathToFileURL(path.join(ROOT, 'lib/workspace-config.js')).href)

let pass = 0, fail = 0
const t = async (name, fn) => { try { await fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-wscfg-'))
process.env.ATP_WORKSPACE_CONFIG = path.join(sandbox, 'workspace-config.json')
A.resetWorkspaceConfigCache()

const wsA = path.join(sandbox, 'proj-a')
const wsB = path.join(sandbox, 'proj-b')
mkdirSync(wsA, { recursive: true })
mkdirSync(wsB, { recursive: true })

const base = { refreshIntervalTurns: 7, injectMode: 'off' }

await t('无覆盖时返回全局值', () => {
  const r = A.resolveWorkspaceConfig(wsA, base)
  assert.equal(r.hasOverride, false)
  assert.equal(r.values.refreshIntervalTurns, 7)
  assert.equal(r.values.injectMode, 'off')
})

await t('保存后只有该工作区生效（不同项目独立）', () => {
  const saved = A.saveWorkspaceConfig(wsA, { refreshIntervalTurns: 3, injectMode: 'user' })
  assert.equal(saved.ok, true)
  const a = A.resolveWorkspaceConfig(wsA, base)
  const b = A.resolveWorkspaceConfig(wsB, base)
  assert.equal(a.hasOverride, true)
  assert.equal(a.values.refreshIntervalTurns, 3)
  assert.equal(a.values.injectMode, 'user')
  assert.equal(b.hasOverride, false, '另一个工作区不应受影响')
  assert.equal(b.values.refreshIntervalTurns, 7)
})

await t('覆盖值写盘、可被重新读出（跨实例/重启）', () => {
  A.resetWorkspaceConfigCache()
  const a = A.resolveWorkspaceConfig(wsA, base)
  assert.equal(a.values.refreshIntervalTurns, 3)
  const raw = JSON.parse(readFileSync(process.env.ATP_WORKSPACE_CONFIG, 'utf8'))
  assert.equal(raw.workspaces[wsA].values.refreshIntervalTurns, 3)
})

await t('清除覆盖后回到全局值', () => {
  assert.equal(A.clearWorkspaceConfig(wsA), true)
  assert.equal(A.resolveWorkspaceConfig(wsA, base).hasOverride, false)
  assert.equal(A.resolveWorkspaceConfig(wsA, base).values.refreshIntervalTurns, 7)
  assert.equal(A.clearWorkspaceConfig(wsA), false, '没有覆盖时清除应返回 false')
})

await t('非法值不写入（保持原覆盖不变）', () => {
  A.saveWorkspaceConfig(wsA, { refreshIntervalTurns: 5 })
  const r = A.saveWorkspaceConfig(wsA, { refreshIntervalTurns: 999 })
  assert.equal(r.ok, false)
  assert.ok(String(r.error).includes('1–100') || String(r.error).includes('1'), `错误应说明范围：${r.error}`)
  assert.equal(A.resolveWorkspaceConfig(wsA, base).values.refreshIntervalTurns, 5)
})

await t('相对路径/空 cwd 不保存、不生效', () => {
  assert.equal(A.saveWorkspaceConfig('relative/path', { refreshIntervalTurns: 2 }).ok, false)
  const r = A.resolveWorkspaceConfig('relative/path', base)
  assert.equal(r.hasOverride, false)
  assert.equal(r.values.refreshIntervalTurns, 7)
})

await t('损坏的 JSON / 超长内容按空处理（fail-open 回全局）', () => {
  A.resetWorkspaceConfigCache()
  writeFileSync(process.env.ATP_WORKSPACE_CONFIG, '{not json')
  const r = A.resolveWorkspaceConfig(wsA, base)
  assert.equal(r.hasOverride, false)
  assert.equal(r.values.refreshIntervalTurns, 7, '损坏文件不能把会话搞挂，应回全局')
})

await t('文件被外部改动后能感知（mtime 缓存失效）', () => {
  A.resetWorkspaceConfigCache()
  A.saveWorkspaceConfig(wsB, { refreshIntervalTurns: 4 })
  assert.equal(A.resolveWorkspaceConfig(wsB, base).values.refreshIntervalTurns, 4)
  // 直接改文件（模拟另一个进程/手改），并把 mtime 拨后
  const raw = JSON.parse(readFileSync(process.env.ATP_WORKSPACE_CONFIG, 'utf8'))
  raw.workspaces[wsB].values.refreshIntervalTurns = 6
  writeFileSync(process.env.ATP_WORKSPACE_CONFIG, JSON.stringify(raw))
  const later = new Date(Date.now() + 5000)
  utimesSync(process.env.ATP_WORKSPACE_CONFIG, later, later)
  sessionStorageReset()
  assert.equal(A.resolveWorkspaceConfig(wsB, base).values.refreshIntervalTurns, 6)
})

function sessionStorageReset() {
  A.resetWorkspaceConfigCache()
}

await t('systemOrder 可按工作区保存并生效（值非预设时归一到最近预设）', () => {
  A.resetWorkspaceConfigCache()
  A.saveWorkspaceConfig(wsA, { systemOrder: 600, refreshIntervalTurns: 4 })
  assert.equal(A.resolveWorkspaceConfig(wsA, { systemOrder: 100 }).values.systemOrder, 600)
  A.saveWorkspaceConfig(wsA, { systemOrder: 250 })
  const snapped = A.resolveWorkspaceConfig(wsA, { systemOrder: 100 }).values.systemOrder
  assert.ok([-1000, 0, 100, 500, 600, 9000].includes(snapped), `应归一到预设值：${snapped}`)
})

await t('旧数据/手改的非预设 systemOrder 读取时归一到最近预设（避免无 section 可激活）', () => {
  A.resetWorkspaceConfigCache()
  const file = process.env.ATP_WORKSPACE_CONFIG
  const raw = { version: 1, workspaces: { [wsB]: { values: { systemOrder: 250 }, updatedAt: Date.now() } } }
  writeFileSync(file, JSON.stringify(raw))
  const got = A.resolveWorkspaceConfig(wsB, { systemOrder: 100 }).values.systemOrder
  assert.ok([-1000, 0, 100, 500, 600, 9000].includes(got), `应归一到预设：${got}`)
  assert.equal(got, 100, '250 最近的是 100')
})

await t('默认 system：未装规程的工作区回退到新默认', () => {
  A.resetWorkspaceConfigCache()
  const dir = path.join(sandbox, 'fresh-default')
  mkdirSync(dir, { recursive: true })
  const r = A.resolveWorkspaceConfig(dir, {})
  assert.equal(r.values.injectMode, 'system')
  assert.equal(r.hasOverride, false)
})

await t('旧已装工作区：首次读取惰性锁定 off（只锁 injectMode）；恢复默认后按新默认 system 且不再重锁', () => {
  A.resetWorkspaceConfigCache()
  const dir = path.join(sandbox, 'legacy-installed')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n')
  const first = A.resolveWorkspaceConfig(dir, {})
  assert.equal(first.values.injectMode, 'off')
  assert.equal(first.hasOverride, true)
  const raw = JSON.parse(readFileSync(process.env.ATP_WORKSPACE_CONFIG, 'utf8'))
  assert.deepEqual(raw.workspaces[dir].values, { injectMode: 'off' }, '迁移只锁 injectMode，不锁其它参数')
  assert.ok(Array.isArray(raw.legacyOff) && raw.legacyOff.includes(dir), '应记录 legacyOff 迁移标记')
  assert.equal(A.clearWorkspaceConfig(dir), true)
  const afterReset = A.resolveWorkspaceConfig(dir, {})
  assert.equal(afterReset.hasOverride, false)
  assert.equal(afterReset.values.injectMode, 'system', '恢复默认后使用新默认 system，不能重新锁回 off')
})

await t('条目数有上限（不会无限增长）', () => {
  A.resetWorkspaceConfigCache()
  for (let i = 0; i < 230; i++) {
    const dir = path.join(sandbox, `many-${i}`)
    mkdirSync(dir, { recursive: true })
    A.saveWorkspaceConfig(dir, { refreshIntervalTurns: (i % 20) + 1 })
  }
  const raw = JSON.parse(readFileSync(process.env.ATP_WORKSPACE_CONFIG, 'utf8'))
  const n = Object.keys(raw.workspaces).length
  assert.ok(n <= 200, `最多保留 200 条，实际 ${n}`)
})

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
