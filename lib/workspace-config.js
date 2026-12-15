/**
 * 按工作区的参数覆盖（每台主机一份，JSON；不经过 profile 配置）。
 *
 * 为什么另存一份：
 *   - DSH 官方 config-editor 改的是 **profile patch**（整台主机一份），无法按工作区区分；
 *   - 用户希望「不同项目不同参数」：这里以工作区绝对路径为键存覆盖值，
 *     没设过的工作区回退到全局配置（profile 里的那套）。
 *
 * 失败一律 fail-open（回到全局值）：参数读取不能把会话搞挂。
 */

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { normalizeAll, SPEC_BY_KEY, SYSTEM_ORDER_PRESETS } from './config-schema.js'
import { detectInstallation } from './scope.js'
import { readLayout } from './layout.js'

const MAX_ENTRIES = 200
const MAX_FILE_BYTES = 256 * 1024
const CACHE_TTL_MS = 1000

/** 覆盖文件位置：$DSH_HOME/agent-team-playbook/workspace-config.json（可用 env 覆盖，便于测试）。 */
export function workspaceConfigPath(env = process.env) {
  if (typeof env.ATP_WORKSPACE_CONFIG === 'string' && env.ATP_WORKSPACE_CONFIG !== '') {
    return path.resolve(env.ATP_WORKSPACE_CONFIG)
  }
  const home = env.DSH_HOME || path.join(env.HOME ?? '', '.dsh')
  return path.join(home, 'agent-team-playbook', 'workspace-config.json')
}

let cache = { path: '', mtimeMs: -1, data: null }

function emptyDoc() {
  return { version: 1, workspaces: {}, legacyOff: [] }
}

function readDoc(file) {
  try {
    if (!existsSync(file)) return emptyDoc()
    const info = statSync(file)
    if (!info.isFile() || info.size > MAX_FILE_BYTES) return emptyDoc()
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyDoc()
    const workspaces = parsed.workspaces
    if (workspaces === null || typeof workspaces !== 'object' || Array.isArray(workspaces)) return emptyDoc()
    return { version: 1, workspaces, legacyOff: Array.isArray(parsed.legacyOff) ? parsed.legacyOff.filter((v) => typeof v === 'string') : [] }
  } catch {
    return emptyDoc()
  }
}

/** 读当前覆盖数据（带 mtime 缓存；损坏/过大一律当空）。 */
function currentDoc(file) {
  try {
    const info = statSync(file)
    if (cache.path === file && cache.mtimeMs === info.mtimeMs && cache.data !== null) return cache.data
    const data = readDoc(file)
    cache = { path: file, mtimeMs: info.mtimeMs, data }
    return data
  } catch {
    if (cache.path === file && cache.data !== null && cache.mtimeMs === -1) return cache.data
    cache = { path: file, mtimeMs: -1, data: emptyDoc() }
    return cache.data
  }
}

function atomicWrite(file, doc) {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`
  writeFileSync(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
}

function prune(doc) {
  const keys = Object.keys(doc.workspaces)
  if (keys.length <= MAX_ENTRIES) return doc
  const sorted = keys
    .map((key) => ({ key, at: Number(doc.workspaces[key]?.updatedAt ?? 0) }))
    .sort((a, b) => a.at - b.at)
  for (const item of sorted.slice(0, keys.length - MAX_ENTRIES)) delete doc.workspaces[item.key]
  return doc
}

/**
 * 规范化基础配置（全局值）。
 * @param {object|undefined} baseConfig 插件 rawConfig
 */
function baseValues(baseConfig) {
  return normalizeAll(baseConfig ?? {}).values
}

/** 工作区路径归一（去掉尾斜杠/相对写法差异，避免同一项目存成两个键）。 */
function normalizeCwd(cwd) {
  try {
    return path.resolve(cwd)
  } catch {
    return cwd
  }
}

/** systemOrder 只能落在预注册的预设点上；非预设值归一到最近预设。 */
function snapSystemOrder(value) {
  const order = Number(value)
  if (!Number.isFinite(order) || SYSTEM_ORDER_PRESETS.length === 0) return value
  if (SYSTEM_ORDER_PRESETS.includes(order)) return order
  return SYSTEM_ORDER_PRESETS.reduce(
    (best, candidate) => (Math.abs(candidate - order) < Math.abs(best - order) ? candidate : best),
    SYSTEM_ORDER_PRESETS[0],
  )
}

/**
 * 该工作区生效的参数值 + 是否有覆盖。
 * @param {string|undefined} cwd 绝对路径；非绝对路径/空 → 用全局
 * @param {object|undefined} baseConfig 插件 rawConfig
 * @returns {{values: object, globalValues: object, hasOverride: boolean, cwd?: string}}
 */
export function resolveWorkspaceConfig(cwd, baseConfig, env = process.env) {
  const globalValues = baseValues(baseConfig)
  if (typeof cwd !== 'string' || cwd === '' || !path.isAbsolute(cwd)) {
    return { values: globalValues, globalValues, hasOverride: false }
  }
  const file = workspaceConfigPath(env)
  const doc = currentDoc(file)
  const key = normalizeCwd(cwd)
  const entry = doc.workspaces[key] ?? doc.workspaces[cwd] ?? doc.workspaces[cwd.replace(/[\\/]+$/u, '')]
  if (entry === undefined || entry === null || typeof entry !== 'object') {
    // 默认值从 off 改成 system 后，旧版已安装工作区（未显式保存过参数）必须保持旧行为：
    // 首次读取时一次性锁定 injectMode=off，并记录迁移标记，之后「恢复默认」会得到新默认 system。
    const legacyMigrated = Array.isArray(doc.legacyOff) && doc.legacyOff.includes(key)
    // 只有「没显式配过 injectMode、靠旧内置默认 off」的工作区才需要迁移；
    // 显式传了 injectMode（profile patch / 调用方）就尊重它。
    const explicitMode = baseConfig !== null && typeof baseConfig === 'object' && Object.hasOwn(baseConfig, 'injectMode')
    let installed = false
    let layoutActive = false
    try { const d = detectInstallation(key); installed = d.core || d.docs; layoutActive = readLayout(key).active } catch { /* 检测失败不迁移 */ }
    if (installed && !layoutActive && !legacyMigrated && !explicitMode) {
      const legacy = normalizeAll({ ...globalValues, injectMode: 'off' }).values
      try {
        const next = readDoc(file)
        // 只锁 injectMode，不锁其它参数；之后全局配置改动仍能生效
        next.workspaces[key] = { values: { injectMode: 'off' }, updatedAt: Date.now() }
        next.legacyOff = [...new Set([...(next.legacyOff ?? []), key])]
        atomicWrite(file, next)
        cache = { path: file, mtimeMs: -1, data: next }
        return { values: legacy, globalValues, hasOverride: true, cwd: key }
      } catch {
        return { values: legacy, globalValues, hasOverride: false, cwd: key }
      }
    }
    return { values: globalValues, globalValues, hasOverride: false, cwd: key }
  }
  const stored = entry.values && typeof entry.values === 'object' ? entry.values : {}
  const normalized = normalizeAll(stored)
  const overrides = {}
  for (const key of Object.keys(stored)) if (SPEC_BY_KEY.has(key)) overrides[key] = normalized.values[key]
  // 旧数据/手改数据可能存了非预设位置：读取时归一到最近预设，保证一定有对应 section 可激活
  if (Object.hasOwn(overrides, 'systemOrder')) overrides.systemOrder = snapSystemOrder(overrides.systemOrder)
  const merged = normalizeAll({ ...globalValues, ...overrides }).values
  return { values: merged, globalValues, hasOverride: true, cwd: key }
}

/**
 * 保存某工作区的覆盖（写入完整的 8 个参数值快照）。
 * @returns {{ok: true, values: object} | {ok: false, error: string}}
 */
export function saveWorkspaceConfig(cwd, values, env = process.env) {
  if (typeof cwd !== 'string' || cwd === '' || !path.isAbsolute(cwd)) {
    return { ok: false, error: '没有当前工作区，无法保存到本工作区' }
  }
  const normalized = normalizeAll(values ?? {})
  if (normalized.invalid.length > 0) return { ok: false, error: normalized.invalid.join('；') }
  const storedValues = { ...normalized.values }
  // 位置是结构性的：只支持预注册的预设点；手改的其他值归一到最近预设，避免"存了但不生效"
  storedValues.systemOrder = snapSystemOrder(storedValues.systemOrder)
  const file = workspaceConfigPath(env)
  try {
    const doc = readDoc(file)
    doc.workspaces[normalizeCwd(cwd)] = { values: storedValues, updatedAt: Date.now() }
    prune(doc)
    atomicWrite(file, doc)
    cache = { path: file, mtimeMs: -1, data: doc }
    return { ok: true, values: storedValues }
  } catch (error) {
    return { ok: false, error: `保存到工作区失败：${error?.message ?? error}` }
  }
}

/**
 * 清除某工作区的覆盖（回到全局值）。
 * @returns {boolean} 是否确实清掉了一条覆盖
 */
export function clearWorkspaceConfig(cwd, env = process.env) {
  if (typeof cwd !== 'string' || cwd === '' || !path.isAbsolute(cwd)) return false
  const file = workspaceConfigPath(env)
  try {
    const doc = readDoc(file)
    if (doc.workspaces[cwd] === undefined) return false
    delete doc.workspaces[cwd]
    atomicWrite(file, doc)
    cache = { path: file, mtimeMs: -1, data: doc }
    return true
  } catch {
    return false
  }
}

/** 测试用：清空进程内缓存。 */
export function resetWorkspaceConfigCache() {
  cache = { path: '', mtimeMs: -1, data: null }
}
