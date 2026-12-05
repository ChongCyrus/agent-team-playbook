// 安装器审计测试：并发锁、崩溃残留清理、回滚、备份、改名、稳定排序、大文件比对保护
import assert from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const I = await import(pathToFileURL(path.join(ROOT, 'lib/install.js')).href)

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

const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-install-'))
const sourceRoot = path.join(sandbox, 'src')
const targetDir = path.join(sandbox, 'dst')
mkdirSync(path.join(sourceRoot, 'docs', 'workflow', 'rules'), { recursive: true })
mkdirSync(path.join(sourceRoot, 'docs', 'workflow', 'practices'), { recursive: true })
mkdirSync(targetDir, { recursive: true })
writeFileSync(path.join(sourceRoot, 'AGENTS.md'), '# AGENTS.md（常驻核心 · vtest）\n\n见 docs/workflow/rules/01-x.md\n')
writeFileSync(path.join(sourceRoot, 'docs', 'workflow', 'rules', '01-x.md'), '# 规则一\n')
writeFileSync(path.join(sourceRoot, 'docs', 'workflow', 'practices', '1-y.md'), '# 经验一\n')

const cleanTarget = () => {
  for (const entry of readdirSync(targetDir)) rmSync(path.join(targetDir, entry), { recursive: true, force: true })
}
const srcTree = (dir = targetDir) => readdirSync(dir).sort()

try {
  await t('sortConflicts 用码点排序、不依赖 locale（编号跨端一致）', () => {
    const list = [{ rel: 'docs/b.md' }, { rel: 'AGENTS.md' }, { rel: 'docs/01-中文.md' }, { rel: 'docs/A.md' }]
    const sorted = I.sortConflicts(list).map((c) => c.rel)
    assert.deepEqual(sorted, ['AGENTS.md', 'docs/01-中文.md', 'docs/A.md', 'docs/b.md'])
    // 幂等：再排一次不变；不改原数组
    assert.deepEqual(I.sortConflicts(I.sortConflicts(list)).map((c) => c.rel), sorted)
    assert.equal(list[0].rel, 'docs/b.md', '不许原地改原数组')
  })

  await t('干净安装：文件落地、锁与暂存目录都不残留', async () => {
    cleanTarget()
    const r = await I.installAtomic({ sourceRoot, targetDir, onConflict: 'error' })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(existsSync(path.join(targetDir, 'AGENTS.md')), true)
    assert.equal(existsSync(path.join(targetDir, 'docs/workflow/rules/01-x.md')), true)
    assert.deepEqual(readdirSync(targetDir).filter((n) => n.startsWith('.atp-')), [], '不应残留锁/暂存目录')
  })

  await t('重复安装幂等：内容相同不算冲突、不产生备份', async () => {
    const before = srcTree()
    const r = await I.installAtomic({ sourceRoot, targetDir, onConflict: 'error' })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.backups.length, 0)
    assert.deepEqual(srcTree(), before)
  })

  await t('并发保护：已有锁时返回 busy，不动文件', async () => {
    const lock = path.join(targetDir, '.atp-install.lock')
    writeFileSync(lock, '999')
    const before = srcTree()
    const r = await I.installAtomic({ sourceRoot, targetDir, onConflict: 'error' })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'busy')
    assert.deepEqual(srcTree(), before)
    rmSync(lock, { force: true })
  })

  await t('陈旧锁（>10 分钟）可回收并继续安装', async () => {
    const lock = path.join(targetDir, '.atp-install.lock')
    writeFileSync(lock, '999')
    const old = new Date(Date.now() - 20 * 60 * 1000)
    utimesSync(lock, old, old)
    const r = await I.installAtomic({ sourceRoot, targetDir, onConflict: 'error' })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(existsSync(lock), false)
  })

  await t('崩溃残留的暂存目录（>1 小时）会被清理，新鲜的不会动', async () => {
    const stale = path.join(targetDir, '.atp-stage-999-1')
    const fresh = path.join(targetDir, '.atp-stage-888-2')
    mkdirSync(stale, { recursive: true })
    mkdirSync(fresh, { recursive: true })
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
    utimesSync(stale, old, old)
    const r = await I.installAtomic({ sourceRoot, targetDir, onConflict: 'error' })
    assert.equal(r.ok, true)
    assert.equal(existsSync(stale), false, '陈旧暂存应清掉')
    assert.equal(existsSync(fresh), true, '新鲜暂存可能被别的进程用，不能动')
    rmSync(fresh, { recursive: true, force: true })
  })

  await t('覆盖已有文件时，备份（改名保留）生效', async () => {
    cleanTarget()
    writeFileSync(path.join(targetDir, 'AGENTS.md'), '用户自己的 AGENTS.md')
    const suffix = '.bak-test'
    const r = await I.installAtomic({
      sourceRoot,
      targetDir,
      onConflict: 'proceed',
      backupTargets: [path.join(targetDir, 'AGENTS.md')],
      backupSuffix: suffix,
    })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(readFileSync(path.join(targetDir, `AGENTS.md${suffix}`), 'utf8'), '用户自己的 AGENTS.md')
    assert.ok(readFileSync(path.join(targetDir, 'AGENTS.md'), 'utf8').includes('常驻核心'))
  })

  await t('中途失败完整回滚（不留半成品、不留锁）', async () => {
    cleanTarget()
    writeFileSync(path.join(targetDir, 'AGENTS.md'), '用户原件')
    process.env.ATP_FAIL_AFTER_COMMITS = '2'
    try {
      const r = await I.installAtomic({ sourceRoot, targetDir, onConflict: 'proceed' })
      assert.equal(r.ok, false)
      assert.equal(r.code, 'failed')
    } finally {
      delete process.env.ATP_FAIL_AFTER_COMMITS
    }
    assert.equal(readFileSync(path.join(targetDir, 'AGENTS.md'), 'utf8'), '用户原件', '原件必须恢复')
    assert.equal(existsSync(path.join(targetDir, 'docs')), false, '不应留下分册半成品')
    assert.deepEqual(readdirSync(targetDir).filter((n) => n.startsWith('.atp-')), [], '不应残留锁/暂存')
  })

  await t('改名：把**用户的**文件改到新名字、内容保留；规程按标准名安装', async () => {
    cleanTarget()
    writeFileSync(path.join(targetDir, 'AGENTS.md'), '用户自己的 AGENTS.md')
    mkdirSync(path.join(targetDir, 'docs', 'mine'), { recursive: true })
    writeFileSync(path.join(targetDir, 'docs', 'mine', 'notes.md'), '用户自己的文档')
    const r = await I.installAtomic({
      sourceRoot,
      targetDir,
      onConflict: 'proceed',
      relocations: [
        { from: path.join(targetDir, 'AGENTS.md'), to: path.join(targetDir, 'AGENTS.user.md') },
        { from: path.join(targetDir, 'docs'), to: path.join(targetDir, 'docs.user') },
      ],
    })
    assert.equal(r.ok, true, JSON.stringify(r))
    // 用户文件：改名字、内容原样
    assert.equal(readFileSync(path.join(targetDir, 'AGENTS.user.md'), 'utf8'), '用户自己的 AGENTS.md')
    assert.equal(readFileSync(path.join(targetDir, 'docs.user', 'mine', 'notes.md'), 'utf8'), '用户自己的文档')
    // 规程：按标准名字安装（DSH 才能自动注入）
    assert.ok(readFileSync(path.join(targetDir, 'AGENTS.md'), 'utf8').includes('常驻核心'))
    assert.equal(existsSync(path.join(targetDir, 'docs', 'workflow', 'rules', '01-x.md')), true)
    assert.equal(existsSync(path.join(targetDir, 'docs', 'mine')), false, '用户文档应随目录一起搬走')
  })

  await t('改名失败会回滚：用户的文件回到原名、不留半成品', async () => {
    cleanTarget()
    writeFileSync(path.join(targetDir, 'AGENTS.md'), '用户原件')
    process.env.ATP_FAIL_AFTER_COMMITS = '1'
    try {
      const r = await I.installAtomic({
        sourceRoot,
        targetDir,
        onConflict: 'proceed',
        relocations: [{ from: path.join(targetDir, 'AGENTS.md'), to: path.join(targetDir, 'AGENTS.user.md') }],
      })
      assert.equal(r.ok, false)
    } finally {
      delete process.env.ATP_FAIL_AFTER_COMMITS
    }
    assert.equal(readFileSync(path.join(targetDir, 'AGENTS.md'), 'utf8'), '用户原件', '原文件必须回到原名')
    assert.equal(existsSync(path.join(targetDir, 'AGENTS.user.md')), false)
    assert.equal(existsSync(path.join(targetDir, 'docs')), false)
  })

  await t('大文件不逐字节读入内存（>2 MiB 同尺寸按冲突处理）', async () => {
    const bigA = path.join(sandbox, 'big-a.bin')
    const bigB = path.join(sandbox, 'big-b.bin')
    const size = 3 * 1024 * 1024
    writeFileSync(bigA, Buffer.alloc(size, 0))
    writeFileSync(bigB, Buffer.alloc(size, 0))
    const c = await I.inspectConflict(bigB, bigA)
    assert.ok(c !== null, '应判为冲突')
    assert.ok(String(c.reason).includes('2 MiB'), `原因应说明大文件：${c.reason}`)
    assert.equal(statSync(bigA).size, size)
  })

  await t('目标目录不存在时返回失败而不是抛错', async () => {
    const r = await I.installAtomic({ sourceRoot, targetDir: path.join(sandbox, 'nope'), onConflict: 'error' })
    assert.equal(r.ok, false)
    assert.ok(String(r.message).includes('不存在'))
  })
} finally {
  rmSync(sandbox, { recursive: true, force: true })
}

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
