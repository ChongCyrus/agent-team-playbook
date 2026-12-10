/**
 * system 模式布局的迁移/还原（显式、可回退）。
 *
 * 只在用户明确执行 `/atp system on` 或模式切回非 system 时改文件名；
 * 任何一步都要求签名匹配，绝不误改用户自己的 AGENTS.md。
 */
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { hasOurSignature } from './install.js'
import { CORE_FILE, LAYOUT_CORE, readLayout, removeLayout, writeLayout } from './layout.js'

/** 启用：AGENTS.md → AGENTS.playbook.md，并写标记。 */
export function enableSystemLayout(cwd) {
  const layout = readLayout(cwd)
  if (layout.active) return { ok: true, already: true, core: LAYOUT_CORE }
  const from = path.join(cwd, CORE_FILE)
  if (!existsSync(from)) return { ok: false, error: `工作区没有 ${CORE_FILE}（先 /atp install）` }
  let text = ''
  try {
    text = readFileSync(from, 'utf8')
  } catch (error) {
    return { ok: false, error: `读不了 ${CORE_FILE}：${error?.message ?? error}` }
  }
  if (!hasOurSignature(text)) return { ok: false, error: `${CORE_FILE} 不是本规程核心（签名不匹配），拒绝改名` }
  const to = path.join(cwd, LAYOUT_CORE)
  if (existsSync(to)) return { ok: false, error: `已存在 ${LAYOUT_CORE}，请先手动处理` }
  try {
    renameSync(from, to)
  } catch (error) {
    return { ok: false, error: `改名失败：${error?.message ?? error}` }
  }
  writeLayout(cwd)
  rewriteCoreTitle(to)
  return { ok: true, core: LAYOUT_CORE }
}

/** 还原：AGENTS.playbook.md → AGENTS.md，并删标记。 */
export function disableSystemLayout(cwd) {
  const layout = readLayout(cwd)
  if (!layout.active) return { ok: true, already: true }
  const from = path.join(cwd, LAYOUT_CORE)
  const to = path.join(cwd, CORE_FILE)
  if (!existsSync(from)) {
    removeLayout(cwd)
    return { ok: false, error: `找不到 ${LAYOUT_CORE}，已清除布局标记；请检查工作区` }
  }
  if (existsSync(to)) return { ok: false, error: `${CORE_FILE} 已存在（不要覆盖），请手动合并后删除 ${LAYOUT_CORE}` }
  try {
    renameSync(from, to)
  } catch (error) {
    return { ok: false, error: `还原失败：${error?.message ?? error}` }
  }
  removeLayout(cwd)
  rewriteCoreTitle(to)
  return { ok: true }
}

/**
 * 参数保存后的布局一致性（按模式变化自动切换）。
 * - 保存后从非 system 变为 system：自动启用布局（核心改名），失败不阻断保存，只返回原因
 * - 保存后变为非 system（或原本就启用着）：自动还原 AGENTS.md
 * @param {string} cwd 工作区
 * @param {object} values 保存后的生效参数
 * @param {object} [previous] 保存前的生效参数
 * @returns {{enabled?:boolean, restored?:boolean, error?:string, core?:string}}
 */
export function syncLayoutWithMode(cwd, values, previous = {}) {
  const now = values?.injectMode
  const was = previous?.injectMode
  const layout = readLayout(cwd)
  if (now === 'system' && was !== 'system') {
    const r = enableSystemLayout(cwd)
    return r.ok ? { enabled: true, core: LAYOUT_CORE } : { enabled: false, error: r.error }
  }
  if (now !== 'system' && (was === 'system' || layout.active)) {
    const r = disableSystemLayout(cwd)
    return r.ok ? { restored: true } : { restored: false, error: r.error }
  }
  return {}
}

/** 冲突处理动作：覆盖 / 备份（加后缀）/ 改名（保留为用户指定新名）。 */
export const LAYOUT_CONFLICT_ACTIONS = ['overwrite', 'backup', 'rename']

const isOurs = (file) => {
  try { return hasOurSignature(readFileSync(file, 'utf8')) } catch { return false }
}

/** 按实际文件名改写核心首行标题。 */
export function rewriteCoreTitle(file) {
  try {
    const name = path.basename(file)
    if (name !== CORE_FILE && name !== LAYOUT_CORE) return false
    const text = readFileSync(file, 'utf8')
    const next = text.replace(/^# (AGENTS\.md|AGENTS\.playbook\.md)（常驻核心/u, `# ${name}（常驻核心`)
    if (next !== text) { writeFileSync(file, next); return true }
    return false
  } catch { return false }
}

/**
 * 检查切换到目标模式时是否撞核心文件名。
 */
export function inspectModeTransition(cwd, targetMode) {
  const layout = readLayout(cwd)
  if (targetMode === 'system') {
    if (layout.active) return { ok: true, active: true }
    const target = path.join(cwd, LAYOUT_CORE)
    if (existsSync(target)) return { ok: false, conflict: { rel: LAYOUT_CORE, file: target, ours: isOurs(target) } }
    const source = path.join(cwd, CORE_FILE)
    if (!existsSync(source)) return { ok: true, missingCore: true }
    if (!isOurs(source)) return { ok: true, missingCore: true, foreignCore: true }
    return { ok: true, needsRename: true }
  }
  if (!layout.active) return { ok: true }
  const target = path.join(cwd, CORE_FILE)
  if (existsSync(target)) return { ok: false, conflict: { rel: CORE_FILE, file: target, ours: isOurs(target) } }
  return { ok: true, needsRename: true }
}

function backupPath(file) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  let to = `${file}.bak-${stamp}`
  let i = 1
  while (existsSync(to)) to = `${file}.bak-${stamp}-${i++}`
  return to
}

/** 处理冲突文件（覆盖 / 备份 / 改名）。 */
export function resolveLayoutConflict(conflict, resolution = {}) {
  const { file } = conflict
  try {
    if (resolution.action === 'overwrite') { rmSync(file, { force: true }); return { ok: true } }
    if (resolution.action === 'backup') { const to = backupPath(file); renameSync(file, to); return { ok: true, movedTo: to } }
    if (resolution.action === 'rename') {
      const name = typeof resolution.name === 'string' ? resolution.name.trim() : ''
      if (name === '' || /[\\/]/u.test(name)) return { ok: false, error: '改名需要合法文件名（不能为空或包含路径分隔符）' }
      const to = path.join(path.dirname(file), name)
      if (existsSync(to)) return { ok: false, error: `改名目标已存在：${name}` }
      renameSync(file, to)
      return { ok: true, movedTo: to }
    }
    return { ok: false, error: '未知的冲突处理方式' }
  } catch (error) {
    return { ok: false, error: `处理冲突失败：${error?.message ?? error}` }
  }
}

/** 按目标模式执行布局切换（冲突需先 resolveLayoutConflict 处理）。 */
export function applyModeTransition(cwd, targetMode) {
  if (targetMode === 'system') {
    const r = enableSystemLayout(cwd)
    return r.ok ? { ok: true, enabled: true, core: LAYOUT_CORE } : { ok: false, error: r.error }
  }
  const r = disableSystemLayout(cwd)
  return r.ok ? { ok: true, restored: true } : { ok: false, error: r.error }
}
