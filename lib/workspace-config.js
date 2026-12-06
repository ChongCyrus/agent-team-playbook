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
import { normalizeAll, SPEC_BY_KEY } from './config-schema.js'

/** 不允许按工作区覆盖的参数：`systemOrder` 是结构性位置（system prompt section 顺序在加载时固定），
 *  按工作区改不会生效，所以从工作区覆盖里剔除，彻底避免「改了不生效」。 */
const NON_WORKSPACE_KEYS = new Set(['systemOrder'])

/** 只保留可按工作区覆盖的参数键。 */
function workspaceOnly(values) {
  const out = {}
  for (const [key, value] of Object.entries(values ?? {})) {
    if (NON_WORKSPACE_KEYS.has(key)) continue
    if (SPEC_BY_KEY.has(key)) out[key] = value
  }
  return out
}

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
  return { version: 1, workspaces: {} }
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
    return { version: 1, workspaces }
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
  const entry = doc.workspaces[cwd]
  if (entry === undefined || entry === null || typeof entry !== 'object') {
    return { values: globalValues, globalValues, hasOverride: false, cwd }
  }
  const stored = workspaceOnly(entry.values)
  const normalized = normalizeAll(stored)
  const overrides = {}
  for (const key of Object.keys(stored)) overrides[key] = normalized.values[key]
  const merged = normalizeAll({ ...globalValues, ...overrides }).values
  return { values: merged, globalValues, hasOverride: true, cwd }
}

/**
 * 保存某工作区的覆盖（写入完整的 8 个参数值快照）。
 * @returns {{ok: true, values: object} | {ok: false, error: string}}
 */
export function saveWorkspaceConfig(cwd, values, env = process.env) {
  if (typeof cwd !== 'string' || cwd === '' || !path.isAbsolute(cwd)) {
    return { ok: false, error: '没有当前工作区，无法保存到本工作区' }
  }
  const normalized = normalizeAll(workspaceOnly(values))
  if (normalized.invalid.length > 0) return { ok: false, error: normalized.invalid.join('；') }
  const storedValues = { ...normalized.values }
  for (const key of NON_WORKSPACE_KEYS) delete storedValues[key]
  const file = workspaceConfigPath(env)
  try {
    const doc = readDoc(file)
    doc.workspaces[cwd] = { values: storedValues, updatedAt: Date.now() }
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
