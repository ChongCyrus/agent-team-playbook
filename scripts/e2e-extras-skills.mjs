#!/usr/bin/env node
/**
 * 真实 E2E：插件自带技能 /playbook-polish、/playbook-arena、/playbook-audit-refine 可被用户手势调用并注入。
 *
 * 隔离 DSH_HOME + 真实 dsh headless + 模拟模型：安装当前包，断言模型请求中出现技能正文；
 * 技能为 userInvocable（可 `/名称`），modelInvocable=false（不自动进模型目录）。
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.HOME ?? ''
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-e2e-extras-'))
const dshHome = path.join(sandbox, 'home')
const profile = path.join(dshHome, 'profiles', 'e2e')
const workspace = path.join(sandbox, 'ws')
const captured = []
const cleanup = () => { if (process.env.ATP_E2E_KEEP === '1') { console.error(`(保留现场：${sandbox})`); return } rmSync(sandbox, { recursive: true, force: true }) }
let server = null
const fail = (message) => { console.error(`✗ E2E 失败：${message}`); try { server?.close() } catch { /* ignore */ } cleanup(); process.exit(1) }

const seed = process.env.ATP_E2E_SEED_PROFILE || path.join(HOME, '.dsh', 'profiles', 'headless')
if (!existsSync(seed)) fail(`找不到 headless profile 模板：${seed}`)
mkdirSync(path.dirname(profile), { recursive: true })
cpSync(seed, profile, { recursive: true })
const pack = spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', sandbox], { cwd: ROOT, encoding: 'utf8' })
if (pack.status !== 0) fail(`npm pack 失败：${pack.stderr}`)
const tarball = path.join(sandbox, pack.stdout.trim().split('\n').pop())
const installed = spawnSync('dsh', ['plugin', '--profile', 'e2e', 'add', `file:${tarball}`], { cwd: sandbox, encoding: 'utf8', env: { ...process.env, DSH_HOME: dshHome } })
if (installed.status !== 0) fail(`安装插件失败：${installed.stderr || installed.stdout}`)

mkdirSync(workspace, { recursive: true })
mkdirSync(path.join(dshHome, 'agent-team-playbook'), { recursive: true })
server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    if (req.url.includes('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model', object: 'model' }] })); return }
    if (!req.url.includes('/chat/completions')) { res.writeHead(404); res.end(); return }
    captured.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    const base = { id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'mock-model' }
    const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
    send({ role: 'assistant', content: 'OK' }); send({}, 'stop')
    res.write('data: [DONE]\n\n'); res.end()
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const patchFile = path.join(sandbox, 'mock.yml')
writeFileSync(patchFile, `- id: llm-pi-ai
  config:
    providers:
      mock:
        displayName: Mock
        api: openai-completions
        baseURL: http://127.0.0.1:${port}/v1
        apiKeyEnv: MOCK_API_KEY
        models:
          - id: mock-model
            name: mock-model
            contextWindow: 32768
            maxTokens: 1024
- id: agent-default-model
  config:
    provider: mock
    model: mock-model
`)
const textOf = (message) => (typeof message.content === 'string' ? message.content : Array.isArray(message.content) ? message.content.map((part) => (part?.text ?? '')).join('') : '')
const runHeadless = (task) => new Promise((resolve) => {
  const child = spawn('dsh', ['--profile', 'e2e', '--patch', patchFile, 'headless', task], {
    cwd: workspace, env: { ...process.env, DSH_HOME: dshHome, MOCK_API_KEY: 'sk-mock', DSH_PERMISSION_MODE: 'danger-full-access' },
  })
  let stdout = '', stderr = ''
  const timer = setTimeout(() => child.kill('SIGKILL'), 240000)
  child.stdout.on('data', (chunk) => { stdout += chunk })
  child.stderr.on('data', (chunk) => { stderr += chunk })
  child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }) })
})

// 1) /playbook-polish 手势应注入技能正文
let r = await runHeadless('/playbook-polish say OK')
if (r.status !== 0) fail(`/playbook-polish 失败：${r.stderr || r.stdout}`)
let texts = captured.flatMap((req) => (req.messages ?? []).map(textOf)).join('\n')
if (!texts.includes('持续迭代打磨')) fail('/playbook-polish 技能正文未注入')
console.log(`✓ E2E 通过：/playbook-polish 注入（请求数 ${captured.length}）`)

// 2) /playbook-arena 手势应注入技能正文
captured.length = 0
r = await runHeadless('/playbook-arena say OK')
if (r.status !== 0) fail(`/playbook-arena 失败：${r.stderr || r.stdout}`)
texts = captured.flatMap((req) => (req.messages ?? []).map(textOf)).join('\n')
if (!texts.includes('竞技场与对抗式模式')) fail('/playbook-arena 技能正文未注入')
console.log(`✓ E2E 通过：/playbook-arena 注入（请求数 ${captured.length}）`)

// 3) /playbook-audit-refine 手势应注入技能正文
captured.length = 0
r = await runHeadless('/playbook-audit-refine say OK')
if (r.status !== 0) fail(`/playbook-audit-refine 失败：${r.stderr || r.stdout}`)
texts = captured.flatMap((req) => (req.messages ?? []).map(textOf)).join('\n')
if (!texts.includes('宏观设计审计')) fail('/playbook-audit-refine 技能正文未注入')
if (!texts.includes('未获用户决策不进入实现')) fail('/playbook-audit-refine 缺少先经用户决策的约束')
console.log(`✓ E2E 通过：/playbook-audit-refine 注入（请求数 ${captured.length}）`)

server.close()
cleanup()
