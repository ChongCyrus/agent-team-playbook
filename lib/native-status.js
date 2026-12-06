/**
 * 原生加载器（`@deepseek-ai/dsh-agent-instructions`）状态检测。
 *
 * 背景：本插件的 `injectMode: system` 会把 AGENTS.md 注入 system prompt，而 DSH 原生加载器
 * 默认还会把工作区 AGENTS.md 作为 user 消息注入。两套同时开 = 双份注入（内容重复、耗上下文）。
 *
 * 本模块不改原生加载器的行为（它负责文件发现、多层 AGENTS.md / CLAUDE.md 合并、文件变化刷新，
 * 直接拦截会丢掉这些能力），只做**真实检测**：面板据此给出准确提示，而不是写死一句“记得禁用”。
 */
import { existsSync } from 'node:fs'
import path from 'node:path'

/** 原生加载器可能出现的 entry 名/id（base 层、preset 内嵌两种形态都要匹配）。 */
const NATIVE_ENTRY = /dsh-agent-instructions|(?:^|[:/])agent-instructions$/

/** 本进程内实际观察到原生注入的会话工作区（原生在 preset 里时，root loader 不一定看得到）。 */
const seenByCwd = new Map()
const MAX_SEEN = 100

/**
 * 记录一次运行期证据：本会话的 pre-step 消息里出现了原生加载器注入。
 * @param {string|undefined} cwd 会话工作区
 */
export function noteNativeInstructionsSeen(cwd) {
  if (typeof cwd !== 'string' || cwd === '') return
  seenByCwd.set(cwd, Date.now())
  if (seenByCwd.size > MAX_SEEN) seenByCwd.delete(seenByCwd.keys().next().value)
}

/** 测试用：清空运行期证据。 */
export function resetNativeSeen() {
  seenByCwd.clear()
}

/** 工作区里原生加载器会读取的指令文件。 */
export function instructionFiles(cwd) {
  if (typeof cwd !== 'string' || cwd === '') return []
  const found = []
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    try {
      if (existsSync(path.join(cwd, name))) found.push(name)
    } catch {
      /* 路径异常按没有处理 */
    }
  }
  return found
}

/**
 * 检测原生加载器当前是否在用（loader entry 存在且未禁用且已挂载）。
 * @returns {{known:boolean, enabled:boolean|undefined, entries:number}}
 */
export function inspectNativeLoader(ctx) {
  try {
    const loader = ctx?.loader
    if (loader === undefined || typeof loader.entries !== 'function') {
      return { known: false, enabled: undefined, entries: 0 }
    }
    const entries = [...loader.entries()].filter((entry) => {
      try {
        const name = String(entry?.options?.name ?? entry?.options?.id ?? '')
        return NATIVE_ENTRY.test(name)
      } catch {
        return false
      }
    })
    if (entries.length === 0) return { known: false, enabled: undefined, entries: 0 }
    const enabled = entries.some((entry) => {
      try {
        return entry?.disabled !== true && entry?.fiber !== undefined
      } catch {
        return false
      }
    })
    // 只看到“已禁用”的 entry 时不能断言不会双份：agent preset 里可能还内嵌一份启用中的加载器
    // （preset 由 agent 作用域挂载，root loader 不一定可见）。这种情况按“无法确认”，
    // 等运行期证据（pre-step 真的出现原生注入）再下结论。
    if (enabled) return { known: true, enabled: true, entries: entries.length }
    return { known: false, enabled: undefined, entries: entries.length, allDisabled: true }
  } catch {
    return { known: false, enabled: undefined, entries: 0 }
  }
}

/**
 * 原生加载器对某个工作区的冲突状态（供面板/状态接口展示）。
 * @param ctx cordis 上下文（用 ctx.loader 查 entry）
 * @param cwd 会话工作区
 * @param extraFiles 额外已检测到的指令文件（可选）
 */
export function nativeStatus(ctx, cwd, extraFiles = []) {
  const loader = inspectNativeLoader(ctx)
  const files = [...new Set([...instructionFiles(cwd), ...extraFiles])]
  const runtimeSeen = typeof cwd === 'string' && seenByCwd.has(cwd)
  const active = loader.enabled === true || runtimeSeen
  return {
    known: loader.known,
    enabled: active ? true : undefined,
    entries: loader.entries,
    runtimeSeen,
    files,
    conflict: active && files.length > 0,
  }
}
