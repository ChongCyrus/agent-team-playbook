#!/usr/bin/env node
/**
 * 把 docs/repo-description.json 里的描述同步到 GitHub 仓库描述。
 *
 * 为什么需要这个脚本：GitHub 仓库描述会出现在搜索结果、仓库首页、以及第三方索引（如 dshfind）里，
 * 但它是 GitHub 侧的一份独立存储，改本地文件不会自动生效——过去就出现过"事实源改了、GitHub 还是旧的"。
 *
 * 用法：
 *   GITHUB_TOKEN=... node scripts/sync-repo-description.mjs          # 同步
 *   GITHUB_TOKEN=... node scripts/sync-repo-description.mjs --check  # 只比对，不一致则退出 1
 *
 * 描述的内容规则见 docs/RELEASE-TEMPLATE.md（面向使用者、先中文后英文）。
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FILE = path.join(ROOT, 'docs', 'repo-description.json')
const REPO = process.env.ATP_REPO ?? 'ChongCyrus/agent-team-playbook'
const CHECK_ONLY = process.argv.includes('--check')

const desc = JSON.parse(readFileSync(FILE, 'utf8'))
const desired = desc.zh
if (typeof desired !== 'string' || desired.trim() === '') {
  console.error(`✗ ${FILE} 里没有 zh 描述`)
  process.exit(1)
}
// GitHub 仓库描述只有一个字段，中文为主、英文摘要附后会被截断，所以只放中文；
// 英文版在 README.en.md 与 npm description 里各有一份。
const target = desired

const token = process.env.GITHUB_TOKEN
if (token === undefined || token === '') {
  console.error('✗ 需要 GITHUB_TOKEN 环境变量（只读比对也要，GitHub API 匿名额度更低）')
  process.exit(1)
}

const api = `https://api.github.com/repos/${REPO}`
const headers = {
  authorization: `token ${token}`,
  accept: 'application/vnd.github+json',
  'user-agent': 'atp-sync-repo-description',
}

const res = await fetch(api, { headers })
if (!res.ok) {
  console.error(`✗ 读取仓库信息失败：HTTP ${res.status}`)
  process.exit(1)
}
const current = (await res.json()).description ?? ''

if (current === target) {
  console.log('✓ GitHub 仓库描述已与 docs/repo-description.json 一致')
  process.exit(0)
}

if (CHECK_ONLY) {
  console.error('✗ GitHub 仓库描述与事实源不一致：')
  console.error(`  当前：${current}`)
  console.error(`  应为：${target}`)
  process.exit(1)
}

const patch = await fetch(api, {
  method: 'PATCH',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ description: target }),
})
if (!patch.ok) {
  console.error(`✗ 更新失败：HTTP ${patch.status}`)
  process.exit(1)
}
const after = (await patch.json()).description ?? ''
if (after === target) {
  console.log('✓ 已同步 GitHub 仓库描述：')
  console.log(`  ${after}`)
} else {
  console.error('✗ 更新后回读不一致（GitHub 可能拒绝了内容）：')
  console.error(`  ${after}`)
  process.exit(1)
}
