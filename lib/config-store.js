/**
 * 参数读写层：把「参数值」接到 DSH 官方的配置写入通道上。
 *
 * **为什么不自己写 YAML**：DSH 自带 `@deepseek-ai/dsh-config-editor`（`dsh-base` 默认挂载，
 * id=config-editor），它提供 `ctx.configEditor.edit(entry, change)`：
 *   · 原子写入 profile patch；
 *   · 保留注释与 `!!js` 表达式；
 *   · 写入前 `fiber.resolveConfig(next)` 校验，非法值不动文件；
 *   · 失败自动恢复旧文档并重载旧 patch；
 *   · 与 profile 写锁 / HMR 串行，无竞态。
 * 自己拼 YAML 要重新实现上面全部，且极易在注释/锚点/并发上出错——不划算。
 *
 * **降级**：主机没有 configEditor（如 headless 无 profileContext）时，本模块只读不写，
 * 并向 UI 报告「不可写」，UI 退化为「复制配置片段」。
 */

import { deviations, normalizeAll, PARAM_SPECS, SPEC_BY_KEY } from './config-schema.js'

/** 本插件在 profile patch 里的 entry id（与 cordis.patch.yml 的 insert id 一致）。 */
export const ENTRY_ID = 'dsh-agent-team-playbook'

/**
 * 读当前生效值（从插件运行时 config 归一化）。
 * @param rawConfig apply(ctx, config) 拿到的 config
 */
export function readValues(rawConfig) {
  return normalizeAll(rawConfig)
}

/**
 * 找到本插件的 loader entry。
 * @returns entry | undefined
 */
export function findEntry(ctx) {
  try {
    const loader = ctx?.loader
    if (loader === undefined || typeof loader.entries !== 'function') return undefined
    const matches = [...loader.entries()].filter((e) => e?.options?.id === ENTRY_ID)
    // 同 id 多条时无法安全定位（config-editor 也会拒绝），返回 undefined
    return matches.length === 1 ? matches[0] : undefined
  } catch {
    return undefined
  }
}

/**
 * 能否写入：需要 configEditor 服务 + 唯一 entry + canWrite 通过。
 * @returns {{writable: boolean, reason?: string}}
 */
export function writeCapability(ctx) {
  const editor = typeof ctx?.get === 'function' ? ctx.get('configEditor') : undefined
  if (editor === undefined || typeof editor.edit !== 'function') {
    return { writable: false, reason: '当前主机没有配置编辑服务（configEditor），参数只读' }
  }
  const entry = findEntry(ctx)
  if (entry === undefined) {
    return { writable: false, reason: `在 profile 配置里找不到唯一的插件条目（id=${ENTRY_ID}），参数只读` }
  }
  if (typeof editor.canWrite === 'function' && editor.canWrite(entry) !== true) {
    return { writable: false, reason: '当前 profile 的这个条目被更高层配置覆盖，改动不会生效，故只读' }
  }
  return { writable: true }
}

/**
 * 保存一组参数改动。
 *
 * 语义：**只写偏离默认值的项**（与 DSH patch 的"只记录偏离"一致）；
 * 全部回到默认时，config 会从 patch 里被移除。
 *
 * @param ctx cordis 上下文
 * @param patch 部分参数（只改这些 key）
 * @returns {{ok: boolean, values?: object, error?: string, reloaded?: boolean}}
 */
export async function saveValues(ctx, patch) {
  const capability = writeCapability(ctx)
  if (!capability.writable) return { ok: false, error: capability.reason }

  // 未知参数直接拒绝：否则把 key 拼错（如 refreshIntervalTurn）会「保存成功但什么都没变」
  if (patch !== null && patch !== undefined && (typeof patch !== 'object' || Array.isArray(patch))) {
    return { ok: false, error: '参数必须是 { 参数名: 值 } 形式的对象' }
  }
  const unknown = Object.keys(patch ?? {}).filter((key) => !SPEC_BY_KEY.has(key))
  if (unknown.length > 0) {
    return { ok: false, error: `未知参数：${unknown.join('、')}（可用：${PARAM_SPECS.map((s) => s.key).join(' / ')}）` }
  }

  const editor = ctx.get('configEditor')
  const entry = findEntry(ctx)
  if (entry === undefined) return { ok: false, error: '找不到插件配置条目' }

  // 先本地校验，非法值不惊动磁盘
  const merged = { ...readValues(entry.options?.config ?? {}).values, ...patch }
  const { values, invalid } = normalizeAll(merged)
  if (invalid.length > 0) return { ok: false, error: invalid.join('；') }

  const nextConfig = deviations(values)
  try {
    // config-editor 的 change 返回的是**完整**新配置（不是增量）：
    // 返回 inherited + 偏离项，参数回到默认时对应项自然被删掉（全默认时整行 config 被移除）。
    // 之前返回 {...current, ...nextConfig} 会把「改回默认」的值留在原 config 里，永远删不掉。
    await editor.edit(entry, (_current, inherited) => ({ ...(inherited ?? {}), ...nextConfig }))
    return { ok: true, values, reloaded: true }
  } catch (error) {
    return { ok: false, error: `保存失败：${error?.message ?? error}` }
  }
}

/** 恢复全部默认值（把 config 从 patch 里清掉）。 */
export async function resetValues(ctx) {
  const capability = writeCapability(ctx)
  if (!capability.writable) return { ok: false, error: capability.reason }
  const editor = ctx.get('configEditor')
  const entry = findEntry(ctx)
  if (entry === undefined) return { ok: false, error: '找不到插件配置条目' }
  try {
    // change 返回 inherited 会让 config-editor 删除该项
    await editor.edit(entry, (_current, inherited) => inherited ?? {})
    return { ok: true, reloaded: true }
  } catch (error) {
    return { ok: false, error: `恢复默认失败：${error?.message ?? error}` }
  }
}

/**
 * 生成一段可直接粘贴到 profile patch 的 YAML 片段（无 configEditor 时的退路）。
 * 同时用于 UI「复制配置」按钮与文档示例。
 */
export function toYamlSnippet(values) {
  const dev = deviations(values)
  const lines = ['- id: ' + ENTRY_ID, '  name: ' + ENTRY_ID, '  config:']
  const keys = Object.keys(dev)
  if (keys.length === 0) {
    lines[2] = '  config: {}   # 全部为默认值'
  } else {
    for (const key of keys) {
      const v = dev[key]
      lines.push(`    ${key}: ${typeof v === 'string' ? `'${v}'` : v}`)
    }
  }
  return lines.join('\n')
}

/** 供 UI 渲染的完整视图模型。 */
export function viewModel(ctx, rawConfig) {
  const { values, invalid } = readValues(rawConfig)
  const capability = writeCapability(ctx)
  return {
    specs: PARAM_SPECS,
    values,
    invalid,
    writable: capability.writable,
    readOnlyReason: capability.reason,
    snippet: toYamlSnippet(values),
  }
}
