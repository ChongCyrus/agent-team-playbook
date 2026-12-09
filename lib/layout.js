/**
 * system 模式布局（工作区级文件布局）。
 *
 * 背景：DSH 原生 `dsh-agent-instructions` 会把工作区 `AGENTS.md` 作为 user 消息注入；
 * 本插件的 `injectMode: system` 又把同一份核心注入 system prompt → 内容重复。
 * 原生没有"按文件排除"配置，所以在 system 模式下把核心文件改名成原生不认识的名字
 * （`AGENTS.playbook.md`），原生就不再注入它；我们的注入读的是插件包里的核心，不受影响。
 *
 * 布局标记放在工作区根：`.atp-layout.json`，用于切换/重装/冲突处理时识别。
 */
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import path from 'node:path'

export const LAYOUT_CORE = 'AGENTS.playbook.md'
export const LAYOUT_MARKER = '.atp-layout.json'
export const CORE_FILE = 'AGENTS.md'

/**
 * 读布局标记（失败/损坏按未启用处理）。
 * @param {string} cwd 工作区
 * @returns {{active: boolean, core: string}}
 */
export function readLayout(cwd) {
  try {
    const raw = JSON.parse(readFileSync(path.join(cwd, LAYOUT_MARKER), 'utf8'))
    if (raw?.version === 1 && raw?.core === LAYOUT_CORE) return { active: true, core: LAYOUT_CORE }
  } catch {
    /* 无标记/损坏 */
  }
  return { active: false, core: LAYOUT_CORE }
}

/** 按注入模式给核心文件名：system → 布局核心；非 system → AGENTS.md。 */
export function coreFileForMode(mode) {
  return mode === 'system' ? LAYOUT_CORE : CORE_FILE
}

/** 原生加载器可见的核心文件名：布局启用时是改名后的文件，否则是 AGENTS.md。 */
export function layoutCoreFor(cwd) {
  return readLayout(cwd).active ? LAYOUT_CORE : CORE_FILE
}

/** 写布局标记。 */
export function writeLayout(cwd) {
  writeFileSync(path.join(cwd, LAYOUT_MARKER), JSON.stringify({ version: 1, core: LAYOUT_CORE, active: true, updatedAt: Date.now() }, null, 2) + '\n')
}

/** 删除布局标记。 */
export function removeLayout(cwd) {
  try {
    unlinkSync(path.join(cwd, LAYOUT_MARKER))
  } catch {
    /* 没有就算了 */
  }
}

/** 布局状态（给面板/状态接口）。 */
export function layoutStatus(cwd) {
  const { active, core } = readLayout(cwd)
  const target = path.join(cwd, active ? core : CORE_FILE)
  return { active, core, coreExists: existsSync(target) }
}
