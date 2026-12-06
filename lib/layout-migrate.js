/**
 * system 模式布局的迁移/还原（显式、可回退）。
 *
 * 只在用户明确执行 `/atp system on` 或模式切回非 system 时改文件名；
 * 任何一步都要求签名匹配，绝不误改用户自己的 AGENTS.md。
 */
import { existsSync, readFileSync, renameSync } from 'node:fs'
import path from 'node:path'
import { OURS_SIGNATURE } from './install.js'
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
  if (!text.includes(OURS_SIGNATURE)) return { ok: false, error: `${CORE_FILE} 不是本规程核心（签名不匹配），拒绝改名` }
  const to = path.join(cwd, LAYOUT_CORE)
  if (existsSync(to)) return { ok: false, error: `已存在 ${LAYOUT_CORE}，请先手动处理` }
  try {
    renameSync(from, to)
  } catch (error) {
    return { ok: false, error: `改名失败：${error?.message ?? error}` }
  }
  writeLayout(cwd)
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
  return { ok: true }
}

/**
 * 参数保存后的布局一致性：切回非 system 时自动还原（避免“布局开着但注入关了”导致规则丢失）。
 * @param {string} cwd 工作区
 * @param {object} values 该工作区生效参数
 * @returns {{restored:boolean, error?:string}}
 */
export function syncLayoutWithMode(cwd, values) {
  if (readLayout(cwd).active !== true) return { restored: false }
  if (values?.injectMode === 'system') return { restored: false }
  const r = disableSystemLayout(cwd)
  return r.ok ? { restored: true } : { restored: false, error: r.error }
}
