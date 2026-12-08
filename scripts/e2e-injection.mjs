#!/usr/bin/env node
/**
 * 真实 E2E：隔离 DSH_HOME + 真实 dsh headless + 模拟 OpenAI 兼容模型，抓真实请求。
 *
 * 当前场景（随版本扩展）：system 注入应读“工作区最新核心”——工作区 AGENTS.playbook.md 里放
 * 自定义标记，断言 system 消息含标记且只出现一次、user 消息不含 playbook 核心。
 *
 * 用法：node scripts/e2e-injection.mjs
 * 依赖：dsh 可执行文件、当前仓库（脚本会 npm pack 后装进隔离 profile）。
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.HOME ?? ''
const MARKER = `E2E_WS_CORE_${Date.now()}`
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-e2e-inject-'))
const dshHome = path.join(sandbox, 'home')
const profile = path.join(dshHome, 'profiles', 'e2e')
const workspace = path.join(sandbox, 'ws')
const captured = []

const cleanup = () => { if (process.env.ATP_E2E_KEEP === '1') { console.error(`(保留现场：${sandbox})`); return } rmSync(sandbox, { recursive: true, force: true }) }
const fail = (message) => {
  console.error(`✗ E2E 失败：${message}`)
  cleanup()
  process.exit(1)
}

// 1) 隔离 profile：复制本机 headless 模板，并把当前包装进去
const seed = process.env.ATP_E2E_SEED_PROFILE || path.join(HOME, '.dsh', 'profiles', 'headless')
if (!existsSync(seed)) fail(`找不到 headless profile 模板：${seed}（可用 ATP_E2E_SEED_PROFILE 指定）`)
mkdirSync(path.dirname(profile), { recursive: true })
cpSync(seed, profile, { recursive: true })
const pack = spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', sandbox], { cwd: ROOT, encoding: 'utf8' })
if (pack.status !== 0) fail(`npm pack 失败：${pack.stderr}`)
const tarball = path.join(sandbox, pack.stdout.trim().split('\n').pop())
const installed = spawnSync('dsh', ['plugin', '--profile', 'e2e', 'add', `file:${tarball}`], {
  cwd: sandbox,
  encoding: 'utf8',
  env: { ...process.env, DSH_HOME: dshHome },
})
if (installed.status !== 0) fail(`安装插件失败：${installed.stderr || installed.stdout}`)

// 2) 工作区：装好 playbook，启用 system 布局 + 自定义核心标记
mkdirSync(workspace, { recursive: true })
cpSync(path.join(ROOT, 'playbook'), workspace, { recursive: true })
const core = readFileSync(path.join(workspace, 'AGENTS.md'), 'utf8')
writeFileSync(path.join(workspace, 'AGENTS.playbook.md'), core.replace('## 1. 总纲（全文最高原则）', `## 1. 总纲（全文最高原则）\n\n${MARKER}\n`))
writeFileSync(path.join(workspace, '.atp-layout.json'), JSON.stringify({ version: 1, core: 'AGENTS.playbook.md', active: true }))
rmSync(path.join(workspace, 'AGENTS.md'))
mkdirSync(path.join(dshHome, 'agent-team-playbook'), { recursive: true })
writeFileSync(path.join(dshHome, 'agent-team-playbook', 'workspace-config.json'), JSON.stringify({
  version: 1,
  workspaces: {
    [workspace]: {
      values: {
        injectMode: 'system', systemOrder: 600, refreshEnabled: true, refreshIntervalTurns: 7,
        injectContent: 'core', injectMaxBytes: 65536, applyToSubagents: true, applyToTeam: true,
      },
      updatedAt: Date.now(),
    },
  },
}, null, 2))

// 3) 模拟 OpenAI 兼容模型：记录请求，返回最小 SSE 回复
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    if (req.url.includes('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model', object: 'model' }] }))
      return
    }
    if (!req.url.includes('/chat/completions')) { res.writeHead(404); res.end(); return }
    captured.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    const base = { id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'mock-model' }
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`)
    res.write('data: [DONE]\n\n')
    res.end()
  })
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const patchFile = path.join(sandbox, 'mock.yml')
writeFileSync(patchFile, [
  '- id: llm-pi-ai',
  '  config:',
  '    providers:',
  '      mock:',
  '        displayName: Mock',
  '        api: openai-completions',
  `        baseURL: http://127.0.0.1:${port}/v1`,
  '        apiKeyEnv: MOCK_API_KEY',
  '        models:',
  '          - id: mock-model',
  '            name: mock-model',
  '            contextWindow: 32768',
  '            maxTokens: 1024',
  '- id: agent-default-model',
  '  config:',
  '    provider: mock',
  '    model: mock-model',
  '',
].join('\n'))

// 4) 真实 headless 跑一轮
const run = await new Promise((resolve) => {
  const child = spawn('dsh', ['--profile', 'e2e', '--patch', patchFile, 'headless', 'say OK'], {
    cwd: workspace,
    env: { ...process.env, DSH_HOME: dshHome, MOCK_API_KEY: 'sk-mock' },
  })
  let stdout = ''
  let stderr = ''
  const timer = setTimeout(() => child.kill('SIGKILL'), 240000)
  child.stdout.on('data', (chunk) => { stdout += chunk })
  child.stderr.on('data', (chunk) => { stderr += chunk })
  child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }) })
})
server.close()
if (run.status !== 0) fail(`dsh headless 失败（${run.status}）：${run.stderr || run.stdout}`)

// 5) 断言真实请求
const main = captured.find((request) => Array.isArray(request.messages) && request.messages.some((m) => m.role === 'system'))
if (main === undefined) fail(`没有抓到包含 system 消息的模型请求（共 ${captured.length} 个请求：${JSON.stringify(captured.map((r) => (r.messages ?? []).map((m) => m.role)))}）`)
const textOf = (message) => (typeof message.content === 'string'
  ? message.content
  : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? '').join('') : '')
const system = main.messages.filter((m) => m.role === 'system').map(textOf).join('\n')
const users = main.messages.filter((m) => m.role === 'user').map(textOf)
if (!system.includes(MARKER)) fail('system 消息里没有工作区最新核心的自定义标记（注入没读到工作区核心）')
if ((system.match(new RegExp(MARKER, 'g')) ?? []).length !== 1) fail('system 消息里标记出现了多次（重复注入）')
if (users.some((text) => text.includes(MARKER))) fail('user 消息里出现了 playbook 核心（布局未生效/重复注入）')
console.log(`✓ E2E 通过：system 注入读取工作区最新核心（标记 1 次，user 中 0 次）；请求数 ${captured.length}`)
cleanup()
