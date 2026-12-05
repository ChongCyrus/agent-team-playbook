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
 *   C 核心长度：AGENTS.md ≤ 20000 字符
 *   D 机制一致：评审五问含「完整性/可维护性」、复盘三问口径统一、扫描层叫法统一
 *   E 开放词提示（仅警告）：顿号列表 ≥3 项却无「等/至少/默认/不限于/可增删」——人工复核
 *
 * 退出码 0 = A–D 全过（E 只是提示）。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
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
if (coreChars > 20000) fail('C1', `AGENTS.md 已 ${coreChars} 字符，超过 20k 上限（先下沉或写明理由）`)

// ── D 机制一致 ────────────────────────────────────────────────────────────
const reviewQuestions = volumes.get('03-流水线.md') ?? ''
if (!/评审五问/.test(reviewQuestions)) fail('D1', '03 缺少「评审五问」')
if (!/可维护性/.test(reviewQuestions)) fail('D1b', '03 的评审问题里缺少「可维护性」')
if ((volumes.get('06-协作细则.md') ?? '').includes('审可行性/合理性/优越性') && !(volumes.get('06-协作细则.md') ?? '').includes('完整性')) {
  fail('D2', '06 Lead 评审仍是旧三问（缺完整性/可维护性），应统一为评审五问')
}
const retro07 = volumes.get('07-用户交互与度量.md') ?? ''
if (/复盘/.test(retro07) && !/最慢/.test(retro07)) fail('D3', '07 复盘三问未与核心/03 对齐（缺「最慢」）')
if (/五层扫描/.test(core)) fail('D4', '核心仍在用「五层扫描」硬叫法，应写「多层扫描（默认五层）」')

// ── F 外部资源引用（改路径 = 断市场/README 图，最常见的静默破坏）──────────
// 两类 assets 分工：
//   docs/assets/  = 图源（SVG，README 经 jsDelivr 引用、随 playbook 进包）
//   assets/       = 发布产物（市场图标 icon-180.png、渲染截图；screenshots.json 与市场条目引用）
function pngSize(abs) {
  const buf = readFileSync(abs)
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return undefined
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

const shotsFile = path.join(ROOT, 'screenshots.json')
if (!existsSync(shotsFile)) {
  fail('F1', 'screenshots.json 不存在（市场详情页截图来源）')
} else {
  let shots
  try {
    shots = JSON.parse(readFileSync(shotsFile, 'utf8'))
  } catch {
    fail('F2', 'screenshots.json 不是合法 JSON')
  }
  if (Array.isArray(shots)) {
    if (shots.length === 0 || shots.length > 8) fail('F3', `screenshots.json 需 1–8 张，当前 ${shots.length}`)
    for (const rel of shots) {
      const abs = path.join(ROOT, rel)
      if (!existsSync(abs)) fail('F4', `screenshots.json 指向的文件不存在：${rel}`)
      if (!/\.(png|jpe?g|webp)$/i.test(rel)) fail('F5', `screenshots.json 只接受栅格图（png/jpg/webp）：${rel}`)
    }
  } else {
    fail('F6', 'screenshots.json 顶层应为数组')
  }
}

const iconFile = path.join(ROOT, 'assets', 'icon-180.png')
if (!existsSync(iconFile)) {
  fail('F7', 'assets/icon-180.png 不存在（市场条目 icon 引用此路径）')
} else {
  const size = pngSize(iconFile)
  if (size === undefined) fail('F8', 'assets/icon-180.png 不是 PNG')
  else if (size.width !== size.height) fail('F9', `市场图标应为正方形，当前 ${size.width}×${size.height}`)
}

for (const [label, rel] of [['中文', 'docs/assets/architecture.svg'], ['英文', 'docs/assets/architecture.en.svg']]) {
  if (!existsSync(path.join(ROOT, rel))) fail('F10', `${rel} 不存在（${label} README 图片源）`)
}
// 语言必须各配各的图：英文 README 引英文图，中文 README 引中文图
const expectByReadme = { 'README.md': 'architecture.svg', 'README.en.md': 'architecture.en.svg' }
for (const [readme, expected] of Object.entries(expectByReadme)) {
  const text = readFileSync(path.join(ROOT, readme), 'utf8')
  const refs = [...text.matchAll(/cdn\.jsdelivr\.net\/gh\/[^)\s]*\/(architecture[\w.-]*\.svg)/g)].map((m) => m[1])
  if (refs.length === 0) fail('F17', `${readme} 没有引用架构图`)
  for (const ref of refs) {
    if (ref !== expected) fail('F17', `${readme} 引用了 ${ref}，应为 ${expected}（语言与图必须一致）`)
  }
}

// README 里的 CDN 图片必须指向仓库内真实存在的文件，否则图静默变空白
// 且图片 URL 必须带 ?v=<当前文档版本>：GitHub 的 camo 按完整 URL 缓存，
// URL 不变时图会长期停在旧版本（实测踩过：SVG 已更新、GitHub 页面仍显示旧图）
for (const readme of ['README.md', 'README.en.md']) {
  const text = readFileSync(path.join(ROOT, readme), 'utf8')
  for (const match of text.matchAll(/cdn\.jsdelivr\.net\/gh\/[^/]+\/[^@]+@[^/]+\/([^)\s]+)/g)) {
    const full = match[0]
    const raw = match[1]
    const [pathPart, query] = raw.split('?')
    const rel = decodeURIComponent(pathPart)
    if (!existsSync(path.join(ROOT, rel))) fail('F11', `${readme} 引用的 CDN 文件在仓库中不存在：${rel}`)
    if (pathPart.endsWith('architecture.svg')) {
      // GitHub 的 camo 按完整 URL 缓存；@main 会被 jsDelivr 边缘节点缓存成不同年代的版本
      // （实测：本地取到新图、camo 取到旧图）。唯一可靠的是钉到不可变 ref：
      //   .../@playbook-v<文档版本>/docs/assets/architecture.svg
      const want = titleVersion ?? ''
      const tag = /@(playbook-v[\d.]+)\//.exec(full)?.[1]
      if (tag === undefined) {
        fail('F13', `${readme} 的架构图 URL 必须钉到不可变标签 @playbook-v${want.replace(/^v/, '')}（当前不是）——@main 会被 jsDelivr 边缘缓存，GitHub camo 可能长期显示旧图`)
      } else {
        // 发布节奏可与文档版本解耦：文档每次改都升版本，但标签只在**发布了图**时打。
        // 因此只要求「标签不超前于文档版本」，图片是否与文档同步由 F15 保证。
        const tagNum = Number((/playbook-v([\d.]+)/.exec(tag)?.[1] ?? '0').split('.')[1])
        const wantNum = Number((/v([\d.]+)/.exec(want)?.[1] ?? '0').split('.')[1])
        if (Number.isFinite(tagNum) && Number.isFinite(wantNum) && tagNum > wantNum) {
          fail('F14', `${readme} 的架构图标签 ${tag} 超前于文档版本 ${want}——标签只能指向已发布的旧版本`)
        }
        // 标签必须存在且其 SVG 与当前工作区一致，否则图与文档脱节
        try {
          const tagged = execFileSync('git', ['show', `${tag}:docs/assets/architecture.svg`], { cwd: ROOT, encoding: 'utf8' })
          const current = readFileSync(path.join(ROOT, 'docs', 'assets', 'architecture.svg'), 'utf8')
          if (tagged !== current) {
            const msg = `标签 ${tag} 里的 architecture.svg 与当前文件不一致——架构图已改但尚未发布新标签（发布时打 playbook-${want} 并更新 README）`
            // 平时只提示（日常提交推送不发布）；发布前由 ATP_STRICT_IMAGE=1 强制
            if (process.env.ATP_STRICT_IMAGE === '1') fail('F15', msg)
            else warnings.push(`F15 ${msg}`)
          }
        } catch {
          // 提交时标签还不可能存在（tag 只能指向已存在的提交）：
          // pre-commit 钩子会带 ATP_ALLOW_MISSING_TAG=1，把它降级为提示；
          // npm run check / prepublishOnly 不带这个变量，仍然强制。
          if (process.env.ATP_ALLOW_MISSING_TAG === '1') {
            warnings.push(`${readme}: 标签 ${tag} 尚未创建——本次提交后再 git tag -f ${tag} 并推送（发布门禁会强制检查）`)
          } else {
            fail('F16', `本地找不到标签 ${tag}（先 git fetch --tags，或创建该标签）`)
          }
        }
      }
    }
  }
}

// 发布产物必须真的被打进 npm 包
for (const needed of ['assets', 'playbook']) {
  const files = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).files ?? []
  if (!files.includes(needed)) fail('F12', `package.json files 未包含 ${needed}/（发布包会缺发布产物或 playbook）`)
}

// ── G 对外文案（Release / 市场条目 / 仓库描述）──────────────────────────────
// 规则见 docs/RELEASE-TEMPLATE.md：面向使用者、先中文后英文、禁内部术语。
// 这里只做能机械判定的部分——真正的读者视角仍需人过一遍。
const INTERNAL_TERMS = [
  'S0–S6', 'S0-S6', 'S1-B', 'S4 审计', 'S5 真机', '任务书', '任务板',
  'Lead 独占', '队友', '分册', '评审五问', '评审四问', '实时自反馈控制', '铁律',
  'docs/workflow', 'AGENTS.md §', '本轮审计', '升档',
]
function checkPublicText(label, text) {
  if (text === undefined || text === null || String(text).trim() === '') {
    fail('G1', `${label} 为空`)
    return
  }
  const body = String(text)
  const hits = INTERNAL_TERMS.filter((term) => body.includes(term))
  if (hits.length > 0) {
    fail('G2', `${label} 出现内部术语（读者是使用者，不是开发者）：${hits.join(' / ')}`)
  }
  if (body.length < 20) fail('G3', `${label} 过短，无法让读者判断这是什么`)
}

// 仓库描述的镜像文件（供检查使用；改 GitHub 仓库描述时同步这里）
const repoDescFile = path.join(ROOT, 'docs', 'repo-description.json')
if (existsSync(repoDescFile)) {
  const desc = JSON.parse(readFileSync(repoDescFile, 'utf8'))
  checkPublicText('docs/repo-description.json → zh', desc.zh)
  checkPublicText('docs/repo-description.json → en', desc.en)
  // 先中后英在 JSON 里体现为 zh 在 en 之前（对象键顺序即书写顺序）
  const keys = Object.keys(desc)
  if (keys.indexOf('zh') > keys.indexOf('en')) fail('G4', 'docs/repo-description.json 必须 zh 在 en 之前')
} else {
  fail('G5', 'docs/repo-description.json 缺失（GitHub 仓库描述的事实源）')
}

// package.json description：npm 页面标题下第一行，同样面向使用者
const pkgJson = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
checkPublicText('package.json → description', pkgJson.description)
if (pkgJson.description !== undefined && /[\u4e00-\u9fa5]/.test(pkgJson.description)) {
  fail('G7', 'package.json description 应为英文（npm 页面主语言；中文描述放在 README 与 repo-description.json）')
}

// CHANGELOG 最新一条（用户会在 GitHub / npm 上读到）同样是外语文案
const changelogText = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
const latestBlock = /\n### ([^\n]+)\n([\s\S]*?)(?=\n### |\n## |$)/.exec(changelogText)
if (latestBlock === null) {
  fail('G8', 'CHANGELOG.md 里找不到形如「### <版本>」的最新版本块')
} else {
  checkPublicText(`CHANGELOG.md → ${latestBlock[1].trim()}`, latestBlock[2])
}

// README 首段：不能一上来就讲内部流程
for (const readme of ['README.md', 'README.en.md']) {
  const text = readFileSync(path.join(ROOT, readme), 'utf8')
  const head = text.split('\n').slice(0, 30).join('\n')
  const hits = ['S0–S6', '任务书', '分册', '铁律'].filter((term) => head.includes(term))
  if (hits.length > 0) fail('G6', `${readme} 开头 30 行出现内部术语：${hits.join(' / ')}（读者第一眼要看到"它能帮我做什么"）`)
}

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

// ── H 口径一致（防止"改了规则没改引用"的失真）────────────────────────────────
// 教训：v1.41-1.45 期间多次出现「规则已删，但 /atp 摘要、README 数字还在说旧话」。
// H1 尺寸声明：文档里写的"约 Nk 字符"必须和核心实际字符数对得上（±15%）。
// H2 已废弃机制：当前模型里不存在的词，不得出现在面向用户/产品代码里（历史记录除外）。
const sizeClaims = []
for (const rel of ['README.md', 'README.en.md', 'lib/index.js', 'bin/cli.mjs']) {
  const text = readFileSync(path.join(ROOT, rel), 'utf8')
  // 只认「约 Nk 字符 / ~Nk chars」这类**声明**，不把「≤20k 字符」这种上限当声明
  for (const m of text.matchAll(/约\s*([\d.]+)\s*k\s*字符|~\s*([\d.]+)\s*k\s*chars/g)) {
    const value = Number(m[1] ?? m[2]) * 1000
    sizeClaims.push({ rel, value })
  }
}
for (const claim of sizeClaims) {
  if (Math.abs(claim.value - coreChars) / coreChars > 0.15) {
    fail('H1', `${claim.rel} 写着约 ${claim.value / 1000}k 字符，但核心实际是 ${coreChars} 字符（差 >15%）`)
  }
}

const RETIRED = ['档位', '定档', '升档', '降档', '快速档', '标准档', '严格档', '回流深度', '强度分级']
for (const rel of ['AGENTS.md', 'README.md', 'README.en.md', 'lib/index.js', 'bin/cli.mjs', 'client.js']) {
  const text = readFileSync(path.join(ROOT, rel), 'utf8')
  for (const word of RETIRED) {
    if (text.includes(word)) fail('H2', `${rel} 仍出现已废弃的说法「${word}」——当前模型是「事件 → 任务 → 调度器」`)
  }
}

// ── 输出 ──────────────────────────────────────────────────────────────────
console.log('文档结构检查')
for (const problem of problems) console.log(`  ✗ ${problem}`)
if (problems.length === 0) console.log('  ✓ A 版本一致 / B 表格连续 / C 核心长度 / D 机制一致 / F 外部资源引用 / G 对外文案 / H 口径一致')
if (warnings.length > 0) {
  console.log(`\n提示（不影响通过，共 ${warnings.length} 条，建议人工复核前 10 条）：`)
  for (const warning of warnings.slice(0, 10)) console.log(`  · ${warning}`)
}
console.log(`\n核心 ${coreChars} 字符（上限 20000）`)
process.exit(problems.length === 0 ? 0 : 1)
