/**
 * 可调参数的**单一事实源**：默认值、校验、归一化、从 patch 写回。
 *
 * 设计约束：
 * 1. **不自己写 YAML** —— DSH 官方 `dsh-config-editor` 提供 `ctx.configEditor.edit(entry, change)`：
 *    原子写入、保留注释与 `!!js` 表达式、写入前校验、失败自动回滚、与 HMR 串行。
 *    自己拼 YAML 会在注释/锚点/并发上出错。
 * 2. **本文件只管"参数是什么"**，不管"怎么落盘"——落盘在 attach 方（见 lib/settings.js）。
 * 3. 默认值必须与运行时代码一致：`refreshEnabled` / `refreshIntervalTurns` / `injectMode` /
 *    `systemOrder` / `injectContent` / `injectMaxBytes` / `applyToSubagents` / `applyToTeam`。
 */

/** 参数定义（含默认值、类型、范围、面向用户的说明）。 */
export const PARAM_SPECS = [
  {
    key: 'refreshEnabled',
    group: 'refresh',
    type: 'boolean',
    default: true,
    label: '定期重读提醒',
    help: '开启后，agent 连续工作若干回合会被提醒「按当前任务去读分册，别凭记忆」。',
  },
  {
    key: 'refreshIntervalTurns',
    group: 'refresh',
    type: 'integer',
    default: 7,
    min: 1,
    max: 100,
    label: '重读间隔（回合）',
    help: '多少个「回合」（一次用户交互算一轮，不是工具调用步数）提醒一次。',
  },
  {
    key: 'injectMode',
    group: 'inject',
    type: 'enum',
    default: 'system',
    options: ['off', 'user', 'system'],
    label: '注入方式',
    help: 'system = 注入 system prompt（默认）；user = 注入 user 消息（与原生同形态，内容已在上下文里就不重复）；off = 交回 DSH 原生加载器。旧版已装工作区首次读取保留 off。',
    warning: (value) => (value === 'system'
      ? 'system 模式保存时会自动启用布局（核心改名 AGENTS.playbook.md）；若目标文件已存在，会先让你选择覆盖 / 备份 / 改名。'
      : undefined),
  },
  {
    key: 'systemOrder',
    group: 'inject',
    type: 'integer',
    default: 100,
    min: -2000,
    max: 9000,
    label: 'system 内位置',
    help: '数值越小越靠前。参考：身份 -1000 / 人格 0 / 默认 100 / 计划 500 / 团队 600 / 工具 1000+。仅 injectMode=system 时有效；按工作区可调（从预设位置里选）。',
    presets: [
      { value: -1000, label: '身份之后（-1000）' },
      { value: 0, label: '人格之后（0）' },
      { value: 100, label: '默认（100）' },
      { value: 500, label: '计划策略前（500）' },
      { value: 600, label: '团队策略前（600）' },
      { value: 9000, label: '工具说明之后（9000）' },
    ],
  },
  {
    key: 'injectContent',
    group: 'inject',
    type: 'enum',
    default: 'core',
    options: ['core', 'summary'],
    label: '注入内容量',
    help: 'core = 核心全文；summary = 只放分册目录（省上下文）。仅 injectMode≠off 时有效。',
  },
  {
    key: 'injectMaxBytes',
    group: 'inject',
    type: 'integer',
    default: 65536,
    min: 1024,
    max: 1048576,
    label: '注入字节上限',
    help: '针对规程正文（固定前后缀约再占 0.3 KB）；超过会截断，不切断多字节字符。默认 64 KiB。',
  },
  {
    key: 'applyToSubagents',
    group: 'scope',
    type: 'boolean',
    default: true,
    label: '对子代理生效',
    help: '关闭后，主会话派生的普通子代理不再收到规程注入与重读提醒；主会话本身不受影响。',
  },
  {
    key: 'applyToTeam',
    group: 'scope',
    type: 'boolean',
    default: true,
    label: '对团队协作成员生效',
    help: '关闭后，Agent Teams 的协作成员（不含 Lead 与主会话）不再收到规程注入与重读提醒。',
  },
]

/** 按 key 索引，便于查。 */
export const SPEC_BY_KEY = new Map(PARAM_SPECS.map((s) => [s.key, s]))

/** system prompt 里可选的注入位置（结构上必须预先注册 section，故取有限预设值）。 */
export const SYSTEM_ORDER_PRESETS = (SPEC_BY_KEY.get('systemOrder')?.presets ?? []).map((item) => item.value)

/** 全部默认值。 */
export function defaults() {
  return Object.fromEntries(PARAM_SPECS.map((s) => [s.key, s.default]))
}

/**
 * 校验并归一化单个值。
 * @returns {{ok: true, value: any} | {ok: false, error: string}}
 */
export function normalizeOne(key, raw) {
  const spec = SPEC_BY_KEY.get(key)
  if (spec === undefined) return { ok: false, error: `未知参数：${key}` }
  if (spec.type === 'boolean') {
    if (typeof raw !== 'boolean') return { ok: false, error: `${spec.label} 必须是布尔值` }
    return { ok: true, value: raw }
  }
  if (spec.type === 'enum') {
    if (!spec.options.includes(raw)) {
      return { ok: false, error: `${spec.label} 只能是 ${spec.options.join(' / ')}` }
    }
    return { ok: true, value: raw }
  }
  // integer
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n) || !Number.isInteger(n)) return { ok: false, error: `${spec.label} 必须是整数` }
  if (n < spec.min || n > spec.max) return { ok: false, error: `${spec.label} 必须在 ${spec.min}–${spec.max} 之间` }
  return { ok: true, value: n }
}

/**
 * 把任意 config 归一化为「完整且合法」的一套值（非法项回落到默认）。
 * @param raw 插件运行时 config（可能缺项）
 * @returns {{values: Record<string, any>, invalid: string[]}}
 */
export function normalizeAll(raw) {
  const out = defaults()
  const invalid = []
  if (raw === null || typeof raw !== 'object') return { values: out, invalid }
  for (const spec of PARAM_SPECS) {
    if (!(spec.key in raw)) continue
    const result = normalizeOne(spec.key, raw[spec.key])
    if (result.ok) out[spec.key] = result.value
    else invalid.push(result.error)
  }
  return { values: out, invalid }
}

/**
 * 计算「相对默认值有哪些改动」——用于展示，也用于写回时只写偏离项。
 * 与 DSH config-editor 的语义一致：patch 只记录"偏离 bundle 默认"的部分。
 */
export function deviations(values) {
  const base = defaults()
  const out = {}
  for (const spec of PARAM_SPECS) {
    if (values[spec.key] !== base[spec.key]) out[spec.key] = values[spec.key]
  }
  return out
}

/** 当前值里哪些项带警告（如 injectMode=system 需禁原生加载器）。 */
export function warningsFor(values) {
  const out = []
  for (const spec of PARAM_SPECS) {
    if (typeof spec.warning === 'function') {
      const w = spec.warning(values[spec.key])
      if (w !== undefined) out.push(w)
    }
  }
  return out
}
