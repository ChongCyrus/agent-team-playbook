/**
 * 原子安装逻辑（CLI 与 /atp 命令共用）
 *
 * 设计约束：
 *   - **核心与分册是一个不可分单元**：要么都装，要么都不装
 *   - **暂存 → 提交 → 回滚**：提交前不动用户目录；任何一步失败完整还原
 *   - 覆盖前把原件暂存进 stage，成功才丢弃（否则可能丢用户数据）
 *
 * 本模块不打印、不读 TTY，只返回结构化结果，方便 CLI 与命令各自渲染。
 *
 * @module lib/install
 */
import { readFile, writeFile, mkdir, stat, readdir, rename, rm, rmdir, open, unlink } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { layoutCoreFor } from './layout.js'

/** 会被安装进用户项目的单元：核心文件 + 分册目录。 */
/** 我们自己写下的核心文件里必然出现的签名，用于识别「已安装 / 已改名安装」。 */
export const OURS_SIGNATURE = '# AGENTS.md（常驻核心'
export const PLAYBOOK_SIGNATURE = '# AGENTS.playbook.md（常驻核心'

/** 首行“文件名 … （常驻核心”签名：允许文件名与（常驻核心之间夹自定义文字/版本号。 */
const FIRST_LINE_SIGNATURE = /^#\s*(?:AGENTS\.md|AGENTS\.playbook\.md).*?（常驻核心/u

/** 是否为本规程核心（兼容两种布局、允许首行文件名后自定义文字）。 */
export function hasOurSignature(text) {
  if (typeof text !== 'string') return false
  if ((text.includes(OURS_SIGNATURE) || text.includes(PLAYBOOK_SIGNATURE))) return true
  const firstLine = text.split('\n', 1)[0] ?? ''
  return FIRST_LINE_SIGNATURE.test(firstLine)
}
export const CORE_FILE = 'AGENTS.md'
export const DOCS_DIR = 'docs'

/** 递归列出目录下所有文件（相对 given 目录的 posix 路径）。 */
export async function listFiles(rootDir, relDir) {
  const abs = path.join(rootDir, relDir)
  const out = []
  let entries
  try {
    entries = await readdir(abs, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const rel = path.posix.join(relDir, entry.name)
    if (entry.isDirectory()) out.push(...(await listFiles(rootDir, rel)))
    else if (entry.isFile()) out.push(rel)
  }
  return out.sort()
}

/**
 * 检测目标路径的冲突。`target` 是"改已有项"时要动的路径。
 * @returns {Promise<null | {reason: string, kind: 'file'|'dir'|'parent-file', target: string}>}
 */
/**
 * 判断一个目标路径是否构成"冲突"。
 *
 * 关键：**内容完全相同不算冲突**。否则重复安装时会把上一次装好的我们自己的文件
 * 也报成冲突（用户看到"15 处同名内容"却全是自己刚装的），既困惑又阻碍幂等。
 *
 * @param {string} destAbs 目标绝对路径
 * @param {string} [sourceAbs] 对应源文件绝对路径；给了就做内容比对
 */
export async function inspectConflict(destAbs, sourceAbs) {
  if (existsSync(destAbs)) {
    const s = await stat(destAbs)
    if (s.isDirectory()) return { reason: '同名位置已是目录', kind: 'dir', target: destAbs }
    if (typeof sourceAbs === 'string' && existsSync(sourceAbs)) {
      try {
        // 先比大小，再比内容；超大文件不逐字节比对，直接按冲突处理（避免把大文件整个读进内存）
        const [srcStat, dstStat] = await Promise.all([stat(sourceAbs), stat(destAbs)])
        const MAX_COMPARE = 2 * 1024 * 1024
        // system 布局会把核心首行文件名从 AGENTS.md 改成 AGENTS.playbook.md；
        // 字节数会不同，但这不是内容冲突。核心文件即使大小不同也比对一次，首行文件名归一。
        const coreName = (file) => [CORE_FILE, 'AGENTS.playbook.md'].includes(path.basename(file))
        const bothCore = coreName(sourceAbs) && coreName(destAbs)
        if ((srcStat.size === dstStat.size || bothCore) && srcStat.size <= MAX_COMPARE && dstStat.size <= MAX_COMPARE) {
          const src = await readFile(sourceAbs)
          const dst = await readFile(destAbs)
          if (src.equals(dst)) return null
          if (bothCore) {
            const normalize = (text) => text.replace(/^#\s*(?:AGENTS\.md|AGENTS\.playbook\.md)/u, '# AGENTS.core')
            if (normalize(src.toString('utf8')) === normalize(dst.toString('utf8'))) return null
          }
        } else if (srcStat.size === dstStat.size) {
          return { reason: '文件较大（>2 MiB），未逐字节比对', kind: 'file', target: destAbs, ours: false }
        }
      } catch {
        /* 读不了就按冲突处理（保守） */
      }
    }
    // 内容不同：区分「用户自己的文件」与「本插件之前装的（引用已按改名改写）」
    // 大文件同样不读入内存（识别不了就当不是我们的，按冲突处理即可）
    let ours = false
    try {
      const info = await stat(destAbs)
      if (info.size <= 2 * 1024 * 1024) ours = hasOurSignature(await readFile(destAbs, 'utf8'))
    } catch {
      /* 读不了就当不是我们的 */
    }
    return {
      reason: ours ? '本插件之前装的版本（内容与当前不同）' : '文件内容不同',
      kind: 'file',
      target: destAbs,
      ours,
    }
  }
  let p = path.dirname(destAbs)
  while (p && p !== path.dirname(p)) {
    if (existsSync(p)) {
      const s = await stat(p)
      if (!s.isDirectory()) return { reason: `上级 ${path.basename(p)} 是文件，无法创建目录`, kind: 'parent-file', target: p }
      break
    }
    p = path.dirname(p)
  }
  return null
}

/**
 * 冲突清单的**唯一排序**：编号必须在 install / /atp apply / Web 面板 / 手机面板之间完全一致。
 * 不用 localeCompare（受运行环境 locale 影响，中文/大小写顺序可能不同），用码点比较。
 * @param {Array<{rel: string}>} conflicts
 */
export function sortConflicts(conflicts) {
  return [...conflicts].sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
}

/** 生成不冲突的备份路径。 */
export function uniqueBackupPath(target, suffix) {
  let to = `${target}${suffix}`
  let i = 1
  while (existsSync(to)) to = `${target}${suffix}-${i++}`
  return to
}

/**
 * 扫描安装单元并返回冲突摘要。
 * @param {{sourceRoot: string, targetDir: string}} args
 */
export async function scan({ sourceRoot, targetDir, coreRel: requestedCore }) {
  const docRels = await listFiles(sourceRoot, DOCS_DIR)
  // system 布局启用时，核心写到改名后的文件（原生加载器看不到），否则写 AGENTS.md
  const coreRel = requestedCore ?? layoutCoreFor(targetDir)
  const units = [
    { key: CORE_FILE, kind: 'file', files: [coreRel] },
    { key: DOCS_DIR, kind: 'dir', files: docRels },
  ]
  const conflicts = []
  for (const u of units) {
    for (const rel of u.files) {
      const srcRel = rel === coreRel ? CORE_FILE : rel
      const c = await inspectConflict(path.join(targetDir, rel), path.join(sourceRoot, srcRel))
      if (c !== null) conflicts.push({ unit: u.key, rel, ...c })
    }
  }
  return { units, docRels, conflicts, coreRel }
}

/**
 * 原子安装（带并发锁的入口）：同一个工作区同时只允许一个安装。
 *
 * 为什么需要锁：面板双击「安装」、两个会话同时 `/atp install`，都会并发跑安装；
 * 两边各自往同一工作区暂存/挪原件，可能互相搬走对方正在恢复的备份。串行化最省事。
 * 锁文件放在目标工作区（`.atp-install.lock`）；崩溃残留超过 10 分钟可被回收。
 *
 * @param {object} args 见下方 `installAtomicUnlocked` 的参数（含 `relocations`）
 * @returns {Promise<{ok: boolean, code?: string, message?: string, installed: string[], backups: any[], relocations?: any[], conflicts?: any[]}>}
 */
export async function installAtomic(args) {
  const { targetDir } = args
  if (!existsSync(targetDir)) {
    return { ok: false, code: 'failed', message: `目标目录不存在：${targetDir}`, installed: [], backups: [] }
  }
  const lockPath = path.join(targetDir, '.atp-install.lock')
  const lock = await acquireInstallLock(lockPath)
  if (!lock.ok) {
    if (lock.reason === 'unwritable') {
      return { ok: false, code: 'failed', message: `无法创建工作区安装锁（目录不可写？）：${lock.detail ?? ''}`, installed: [], backups: [] }
    }
    return { ok: false, code: 'busy', message: '另一个安装正在进行（同一工作区串行），请稍后重试', installed: [], backups: [] }
  }
  try {
    await cleanupStaleStages(targetDir)
    return await installAtomicUnlocked(args)
  } finally {
    await rm(lockPath, { force: true }).catch(() => {})
  }
}

async function installAtomicUnlocked({ sourceRoot, targetDir, onConflict, relocations = [], backupTargets = [], backupSuffix, coreRel, onProgress = () => {} }) {
  const scanned = await scan({ sourceRoot, targetDir, coreRel })
  const { units, docRels, conflicts } = scanned

  if (docRels.length === 0) {
    return { ok: false, code: 'failed', message: `包内缺少分册：${path.join(sourceRoot, DOCS_DIR)}`, installed: [], backups: [] }
  }

  if (conflicts.length > 0) {
    if (onConflict === 'error') {
      return { ok: false, code: 'conflict', message: '目标已存在同名内容', conflicts, installed: [], backups: [] }
    }
  }

  // 1. 计划（我们永远按标准名字安装：AGENTS.md + docs/，DSH 才会自动注入）
  const plan = []
  for (const u of units) {
    for (const rel of u.files) plan.push({ srcRel: rel === scanned.coreRel ? CORE_FILE : rel, finalRel: rel })
  }

  // 2. 先处理"用户自己的文件"：改名保留（relocations）/ 加后缀保留（backups）
  const relocated = []
  for (const move of relocations) {
    const from = path.resolve(move.from)
    const to = path.resolve(move.to)
    if (!existsSync(from)) throw new Error(`要改名的文件不存在：${path.basename(from)}`)
    if (existsSync(to)) throw new Error(`改名目标已存在：${path.basename(to)}`)
    await mkdir(path.dirname(to), { recursive: true })
    await rename(from, to)
    relocated.push({ from, to })
  }
  onProgress('relocated', relocated)

  const backups = []
  if (backupTargets.length > 0) {
    if (!backupSuffix) throw new Error('backupTargets 需要 backupSuffix')
    const wanted = new Set(backupTargets.map((p) => path.resolve(p)))
    for (const c of conflicts) {
      if (!wanted.has(path.resolve(c.target))) continue
      const to = uniqueBackupPath(c.target, backupSuffix)
      await mkdir(path.dirname(to), { recursive: true })
      await rename(c.target, to)
      backups.push({ from: c.target, to })
    }
  }
  onProgress('backups', backups)

  // 3. 暂存 → 提交 → 失败回滚
  const stageRoot = path.join(targetDir, `.atp-stage-${process.pid}-${Date.now()}`)
  const stashRoot = path.join(stageRoot, '.rollback')
  const committed = []
  const madeDirs = []
  const stashed = []

  const cleanup = async () => {
    await rm(stageRoot, { recursive: true, force: true }).catch(() => {})
  }

  const rollback = async () => {
    for (const f of committed.reverse()) await rm(f, { recursive: true, force: true }).catch(() => {})
    for (const s of stashed.reverse()) {
      await mkdir(path.dirname(s.from), { recursive: true }).catch(() => {})
      await rename(s.to, s.from).catch(() => {})
    }
    for (const b of backups.reverse()) await rename(b.to, b.from).catch(() => {})
    for (const r of relocated.reverse()) {
      await mkdir(path.dirname(r.from), { recursive: true }).catch(() => {})
      await rename(r.to, r.from).catch(() => {})
    }
    for (const d of madeDirs.reverse()) await rmdir(d).catch(() => {})
    await cleanup()
  }

  try {
    // 3.1 全量写进暂存（用户目录此时未被改动）
    for (const item of plan) {
      const dest = path.join(stageRoot, item.finalRel)
      await mkdir(path.dirname(dest), { recursive: true })
      const srcAbs = path.join(sourceRoot, item.srcRel)
      await writeFile(dest, await readFile(srcAbs))
    }
    onProgress('staged', plan.length)

    // 3.2 提交前把"我们真要占用但还存在"的原件挪进 stash
    const destSet = new Set(plan.map((i) => path.join(targetDir, i.finalRel)))
    for (const c of conflicts) {
      const target = c.target
      if (!existsSync(target)) continue // 已被备份走
      if (!destSet.has(target)) continue // 我们改了自己的名字，没占用它
      const rel = path.relative(targetDir, target)
      const to = path.join(stashRoot, rel)
      await mkdir(path.dirname(to), { recursive: true })
      await rename(target, to)
      stashed.push({ from: target, to })
    }

    // 3.3 提交
    for (const item of plan) {
      const dest = path.join(targetDir, item.finalRel)
      if (!dest.startsWith(targetDir + path.sep)) throw new Error(`拒绝写入目标目录之外：${dest}`)
      const missing = []
      let dir = path.dirname(dest)
      while (!existsSync(dir)) {
        missing.unshift(dir)
        const parent = path.dirname(dir)
        if (parent === dir) break
        dir = parent
      }
      for (const d of missing) {
        await mkdir(d)
        madeDirs.push(d)
      }
      await rename(path.join(stageRoot, item.finalRel), dest)
      committed.push(dest)
      // 仅测试用故障注入：验证"中途失败也能完整回滚"
      const failAfter = Number(process.env.ATP_FAIL_AFTER_COMMITS ?? 0)
      if (failAfter > 0 && committed.length === failAfter) {
        throw new Error(`injected failure after ${failAfter} commits`)
      }
    }

    // 3.4 校验：全部落地，且核心与分册都在
    const missingAfter = plan.filter((i) => !existsSync(path.join(targetDir, i.finalRel)))
    if (missingAfter.length > 0) throw new Error(`提交后缺少 ${missingAfter.length} 个文件`)
    const coreFinal = plan.find((i) => i.srcRel === CORE_FILE)?.finalRel
    const sampleDoc = plan.find((i) => i.srcRel.startsWith(`${DOCS_DIR}/workflow/rules/`))?.finalRel
    if (!coreFinal || !sampleDoc || !existsSync(path.join(targetDir, coreFinal)) || !existsSync(path.join(targetDir, sampleDoc))) {
      throw new Error('核心与分册没有同时落地')
    }
  } catch (error) {
    await rollback()
    return { ok: false, code: 'failed', message: error.message, installed: [], backups: [] }
  }

  await cleanup()
  return { ok: true, installed: plan.map((i) => i.finalRel), backups, relocations: relocated }
}

/**
 * 取得安装锁（O_EXCL 创建；超过 10 分钟的锁视为崩溃残留，可回收一次）。
 * @returns {Promise<{ok: true} | {ok: false, reason: 'locked'|'unwritable', detail?: string}>}
 */
async function acquireInstallLock(lockPath) {
  const STALE_MS = 10 * 60 * 1000
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const handle = await open(lockPath, 'wx')
      try {
        await handle.writeFile(String(process.pid))
      } finally {
        await handle.close()
      }
      return { ok: true }
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        // EACCES/EROFS/ENOENT 等：不是"有人在装"，而是拿不到锁
        return { ok: false, reason: 'unwritable', detail: String(error?.code ?? error?.message ?? error) }
      }
      try {
        const info = await stat(lockPath)
        if (Date.now() - info.mtimeMs > STALE_MS) {
          await unlink(lockPath).catch(() => {})
          continue
        }
      } catch {
        /* 锁文件刚被释放（竞态）：重试 */
        continue
      }
      return { ok: false, reason: 'locked' }
    }
  }
  return { ok: false, reason: 'locked' }
}

/** 清掉崩溃残留的暂存目录（>1 小时），避免占空间/混淆；不动新鲜目录（可能有别的进程在用）。 */
async function cleanupStaleStages(targetDir) {
  let entries = []
  try {
    entries = await readdir(targetDir, { withFileTypes: true })
  } catch {
    return
  }
  const now = Date.now()
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('.atp-stage-')) continue
    const abs = path.join(targetDir, entry.name)
    try {
      const info = await stat(abs)
      if (now - info.mtimeMs > 60 * 60 * 1000) await rm(abs, { recursive: true, force: true })
    } catch {
      /* 忽略单个清理失败 */
    }
  }
}
