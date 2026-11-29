#!/usr/bin/env node
/**
 * 把仓库内的 .githooks 设为 git 的 hooks 目录。
 *
 * 为什么需要单独一步：`core.hooksPath` 是**本地** git 配置，不随仓库分发，
 * 所以每个 clone 都要装一次。脚本做成幂等；不在 git 仓库里时静默跳过（CI / npm 安装场景）。
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

try {
  git(['rev-parse', '--show-toplevel'])
} catch {
  console.log('跳过：不在 git 仓库里')
  process.exit(0)
}

if (!existsSync(path.join(ROOT, '.githooks', 'pre-commit'))) {
  console.log('跳过：仓库里没有 .githooks/pre-commit')
  process.exit(0)
}

try {
  git(['config', 'core.hooksPath', '.githooks'])
  console.log('✓ 已启用仓库钩子（core.hooksPath=.githooks）')
  console.log('  pre-commit 会跑：playbook 一致性 + 文档结构检查')
  console.log('  应急跳过：git commit --no-verify')
} catch (error) {
  console.log(`设置 core.hooksPath 失败：${error?.message ?? error}`)
  process.exit(1)
}
