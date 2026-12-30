/**
 * 可配置的规程注入层（role / 位置 可设置）。
 *
 * 背景：DSH 内置 `@deepseek-ai/dsh-agent-instructions` 把 AGENTS.md 注入为
 * **一条 user 角色消息**，位置固定（`agent/pre-step` 的 lastClaimedIndex+1），
 * 且**没有** role / position / order 这几个可配置项。
 *
 * 本模块提供「不使用内置加载器时」的替代注入通道，可设置：
 *   - **role**：`user`（像内置那样，走 inbox，可重放/KV 友好）
 *             / `system`（走 ctx.systemPrompt.section，约束力更强，位置用 order 精确控制）
 *   - **位置 / order**：system 角色下用数值 order
 *             （-1000 harness 身份 / 0 persona / 500 plan / 600 team / 1000+ 工具说明）
 *   - **内容**：核心全文 / 摘要+指针 / 自定义
 *
 * 设计原则：**默认不启用**（`injectMode: 'off'`），因为内置加载器已在工作，
 * 重复注入会双份占上下文。用户显式选了 system 模式时，应同时禁用内置加载器。
 */

import { readFileSync, existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { statSync } from 'node:fs'
import { layoutCoreFor } from './layout.js'
import { hasOurSignature } from './install.js'

/** 默认 order：放在 persona(0) 之后、plan/team 策略(500/600) 之前。 */
export const DEFAULT_SYSTEM_ORDER = 100

/** 兼容内置 SECTION_ORDERS 的语义提示（供文档与调用方参考）。 */
export const ORDER_HINTS = {
  BEFORE_HARNESS: -2000,
  HARNESS_IDENTITY: -1000,
  PERSONA_PREFIX: 0,
  AFTER_PERSONA: 100,
  PLAN_POLICY: 500,
  TEAM_POLICY: 600,
  TOOL_BASH: 1000,
  AFTER_TOOLS: 9000,
}

/** 注入模式。 */
export const INJECT_MODES = ['off', 'user', 'system']

/**
 * 归一化注入配置。
 * @param config 插件 config（可为 undefined）
 * @returns {{mode: string, order: number, content: string, maxBytes: number}}
 */
export function normalizeInjectConfig(config) {
  const raw = config ?? {}
  const mode = INJECT_MODES.includes(raw.injectMode) ? raw.injectMode : 'system'
  const orderRaw = Number(raw.systemOrder ?? DEFAULT_SYSTEM_ORDER)
  const order = Number.isFinite(orderRaw) ? orderRaw : DEFAULT_SYSTEM_ORDER
  const content = ['core', 'summary'].includes(raw.injectContent) ? raw.injectContent : 'core'
  const maxRaw = Number(raw.injectMaxBytes ?? 65536)
  const maxBytes = Number.isFinite(maxRaw) && maxRaw > 0 ? Math.floor(maxRaw) : 65536
  return { mode, order, content, maxBytes }
}

/** 截断到 UTF-8 字节上限（不切断多字节字符）。 */
export function truncateToBytes(text, maxBytes) {
  const buf = Buffer.from(text, 'utf8')
  if (buf.length <= maxBytes) return text
  const cut = buf.subarray(0, Math.max(0, maxBytes - 20)).toString('utf8')
  // 去掉可能的半个字符尾部
  return cut.replace(/\uFFFD$/, '') + '\n\n…（内容超预算，已截断）'
}

/**
 * 读取要注入的规程文本。
 * @param playbookDir 包含 AGENTS.md 与 docs/ 的目录
 * @param content 'core' | 'summary'
 * @param maxBytes 字节上限
 * @returns {string} 文本（读不到时返回空串）
 */
/** 工作区里由本规程管理的那份核心（不经过 fs 工具改动也能立即反映到 system 注入）。 */
export function workspaceCoreFile(cwd) {
  if (typeof cwd !== 'string' || cwd === '') return undefined
  const file = path.join(cwd, layoutCoreFor(cwd))
  try {
    const info = statSync(file)
    if (!info.isFile()) return undefined
    const text = readFileSync(file, 'utf8')
    if (!hasOurSignature(text)) return undefined
    return { file, text, mtimeMs: info.mtimeMs, size: info.size }
  } catch {
    return undefined
  }
}

/**
 * @param {string} playbookDir 插件包里的 playbook 目录
 * @param {'core'|'summary'} content 内容量
 * @param {number} maxBytes 字节上限
 * @param {string} [cwd] 会话工作区：优先读工作区核心，保证外部改动也能反映到注入
 */
export function loadInstructionText(playbookDir, content, maxBytes, cwd) {
  try {
    if (content === 'summary') {
      const rulesDir = path.join(playbookDir, 'docs', 'workflow', 'rules')
      const lines = ['# 协作规程（摘要 · 全文见 /atp core 或分册）', '']
      if (existsSync(rulesDir)) {
        for (const file of readdirSync(rulesDir).filter((f) => f.endsWith('.md')).sort()) {
          lines.push(`- ${file}`)
        }
      }
      lines.push('', '需要细节时按需读对应分册，不要凭记忆。')
      return truncateToBytes(lines.join('\n'), maxBytes)
    }
    const workspace = workspaceCoreFile(cwd)
    if (workspace !== undefined) return truncateToBytes(workspace.text, maxBytes)
    const corePath = path.join(playbookDir, 'AGENTS.md')
    if (!existsSync(corePath)) return ''
    return truncateToBytes(readFileSync(corePath, 'utf8'), maxBytes)
  } catch {
    return ''
  }
}

/**
 * 包一层注入帧。
 *
 * 为什么要区分角色（真机实测发现的问题）：
 *   - system 模式下 DSH 会把这段文本**作为 system prompt 的一部分**送给模型；若仍套
 *     `<system-reminder>` 并写「不覆盖 system 指令」，模型会把它当成挂在 user 消息一侧
 *     的低优先级提醒（真机上模型确实这样复述），与“system 模式约束力更强”的设计相悖。
 *     因此 system 模式不套 `<system-reminder>`，明确声明它是系统级常驻指令。
 *   - user 模式下不能冒充系统级指令（那是假的）；保留与 DSH 内置加载器一致的
 *     `<system-reminder>` 外观和冲突顺序。
 *
 * @param {'system'|'user'} [mode] 注入角色
 */
export function frameInstruction(text, label, mode = 'system') {
  if (text === '') return ''
  if (mode === 'user') {
    return [
      '<system-reminder>',
      `以下协作规程来自 ${label}，请按它工作。更具体的要求优先于更宽泛的要求；它们不覆盖 system/developer/用户直接指令。`,
      '',
      text,
      '</system-reminder>',
    ].join('\n')
  }
  return [
    `【协作规程 · 系统级常驻指令】以下协作规程来自 ${label}，属于系统提示词的一部分，请按它工作。更具体的要求优先于更宽泛的要求；用户/开发者的直接指令优先于本规程的一般条款。`,
    '',
    text,
  ].join('\n')
}
