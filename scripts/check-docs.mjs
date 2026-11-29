#!/usr/bin/env node
/**
 * 文档结构检查——把反复手改文档踩过的坑固化成可执行检查。
 *
 * 起因：同一类问题反复出现（改 09 变更记录时把新行插在表格空行后 → 表格断裂；
 * 版本号三处不一致；核心长度超限；机制在两处写成两套问法）。
 *
 * 检查项：
 *   A 版本一致：AGENTS.md 标题 / 09 尾注 / 09 变更记录最后一行 三者版本相同
 *   B 表格连续：表格中间不能空行（会导致渲染断裂）
 *   C 核心长度：AGENTS.md ≤ 8000 字符
 *   D 机制一致：评审四问含「完整性」、复盘三问口径统一、扫描层叫法统一
 *   E 开放词提示（仅警告）：顿号列表 ≥3 项却无「等/至少/默认/不限于/可增删」——人工复核
 *
 * 退出码 0 = A–D 全过（E 只是提示）。
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CORE = path.join(ROOT, 'AGENTS.md')
const RULES = path.join(ROOT, 'docs', 'workflow', 'rules')
const CHANGELOG_DOC = path.join(RULES, '09-环境适配与变更记录.md')

const problems = []
const warnings = []
const fail = (code, message) => problems.push(`${code} ${message}`)

const core = readFileSync(CORE, 'utf8')
const volumes = new Map()
for (const name of readdirSync(RULES).filter((n) => n.endsWith('.md'))) {
  volumes.set(name, readFileSync(path.join(RULES, name), 'utf8'))
}
const changelogDoc = volumes.get(path.basename(CHANGELOG_DOC))

// ── A 版本一致 ────────────────────────────────────────────────────────────
const titleVersion = /^#\s*AGENTS\.md（常驻核心 · (v[\d.]+)）/.exec(core)?.[1]
const footerVersion = /\*版本：(v[\d.]+)\s*｜/.exec(changelogDoc ?? '')?.[1]
const rows = (changelogDoc ?? '').split('\n').filter((l) => /^\|\s*v[\d.]+\s*\|/.test(l))
const lastRowVersion = rows.length > 0 ? /^\|\s*(v[\d.]+)\s*\|/.exec(rows.at(-1))?.[1] : undefined
if (titleVersion === undefined) fail('A1', 'AGENTS.md 标题缺少版本（形如「# AGENTS.md（常驻核心 · v1.25）」）')
if (footerVersion === undefined) fail('A2', '09 尾注缺少版本（形如「*版本：v1.25 ｜ 维护…*」）')
if (lastRowVersion === undefined) fail('A3', '09 变更记录表格里找不到版本行')
for (const [label, value] of [['09 尾注', footerVersion], ['09 变更记录最后一行', lastRowVersion]]) {
  if (value !== undefined && titleVersion !== undefined && value !== titleVersion) {
    fail('A4', `版本不一致：AGENTS.md 标题 ${titleVersion} ≠ ${label} ${value}`)
  }
}

// ── B 表格连续 ────────────────────────────────────────────────────────────
for (const [label, text] of [['AGENTS.md', core], ...volumes]) {
  const lines = text.split('\n')
  for (let i = 0; i + 1 < lines.length; i += 1) {
    const cur = lines[i].trim()
    const next = lines[i + 1].trim()
    if (cur === '' && next.startsWith('|')) {
      // 上一行也是表格行且下一行还是表格行 → 疑似表格中间被空行截断。
      // 例外：空行后是新表的表头（紧随一行 |---| 分隔线），这是合法的一表结束 + 一表开始。
      let j = i - 1
      while (j >= 0 && lines[j].trim() === '') j -= 1
      const separatorAfter = /^\|[-:\s|]+\|?$/.test((lines[i + 2] ?? '').trim())
      if (j >= 0 && lines[j].trim().startsWith('|') && !separatorAfter) {
        fail('B1', `${label}:${i + 2} 表格中间有空行（会渲染断裂）`)
      }
    }
  }
}

// ── C 核心长度 ────────────────────────────────────────────────────────────
const coreChars = [...core].length
if (coreChars > 8000) fail('C1', `AGENTS.md 已 ${coreChars} 字符，超过 8k 上限（先下沉或写明理由）`)

// ── D 机制一致 ────────────────────────────────────────────────────────────
const reviewQuestions = volumes.get('03-流水线.md') ?? ''
if (!/[评審]审四问|评审四问/.test(reviewQuestions)) fail('D1', '03 缺少「评审四问」')
if ((volumes.get('06-协作细则.md') ?? '').includes('审可行性/合理性/优越性') && !(volumes.get('06-协作细则.md') ?? '').includes('完整性')) {
  fail('D2', '06 Lead 评审仍是旧三问（缺完整性），应统一为评审四问')
}
const retro07 = volumes.get('07-用户交互与度量.md') ?? ''
if (/复盘/.test(retro07) && !/最慢/.test(retro07)) fail('D3', '07 复盘三问未与核心/03 对齐（缺「最慢」）')
if (/五层扫描/.test(core)) fail('D4', '核心仍在用「五层扫描」硬叫法，应写「多层扫描（默认五层）」')

// ── E 开放词提示（仅警告） ────────────────────────────────────────────────
const OPEN = ['等', '至少', '默认', '不限于', '可增删', '可按', '例如', '如：', '示范', '软上限']
for (const [label, text] of [['AGENTS.md', core], ...volumes]) {
  text.split('\n').forEach((line, i) => {
    const s = line.trim()
    if (!/^(-\s|\*\s|\d+\.\s)/.test(s)) return // 只看列表项，避免把句子里的顿号当枚举
    if (s.startsWith('|') || s.startsWith('```')) return
    const items = s.split(/[、/／]/).filter((p) => p.trim() !== '')
    if (items.length >= 3 && !OPEN.some((o) => s.includes(o))) {
      warnings.push(`${label}:${i + 1} 可能是封闭列举（${items.length} 项）→ ${s.slice(0, 60)}`)
    }
  })
}

// ── 输出 ──────────────────────────────────────────────────────────────────
console.log('文档结构检查')
for (const problem of problems) console.log(`  ✗ ${problem}`)
if (problems.length === 0) console.log('  ✓ A 版本一致 / B 表格连续 / C 核心长度 / D 机制一致')
if (warnings.length > 0) {
  console.log(`\n提示（不影响通过，共 ${warnings.length} 条，建议人工复核前 10 条）：`)
  for (const warning of warnings.slice(0, 10)) console.log(`  · ${warning}`)
}
console.log(`\n核心 ${coreChars} 字符（上限 8000）`)
process.exit(problems.length === 0 ? 0 : 1)
