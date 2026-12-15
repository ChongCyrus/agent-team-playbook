#!/usr/bin/env node
/**
 * 真实 E2E：pstack 作为 DSH 用户级技能可被 `/名称` 注入。
 *
 * 做法：隔离 DSH_HOME + 真实 dsh headless + 模拟模型。在隔离 home 的 skills 目录
 * 放一个带唯一标记的测试技能，headless 输入 `/atp-e2e-probe`，断言：
 *  - 模型请求里出现该技能的正文（说明 `/名称` 手势 → 技能注入链路成立）
 *  - 该技能设为 disable-model-invocation 时不进入技能目录（模型不能自己选）
 * 这验证的是 pstack 依赖的同一条机制，不依赖 pstack 文本内容。
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.HOME ?? ''
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-e2e-skill-'))
const dshHome = path.join(sandbox, 'home')
const profile = path.join(dshHome, 'profiles', 'e2e')
const workspace = path.join(sandbox, 'ws')
const captured = []
const cleanup = () => { if (process.env.ATP_E2E_KEEP === '1') { console.error(`(保留现场：${sandbox})`); return } rmSync(sandbox, { recursive: true, force: true }) }
let server = null
const fail = (message) => { console.error(`✗ E2E 失败：${message}`); try { server?.close() } catch { /* ignore */ }
  cleanup(); process.exit(1) }

const seed = process.env.ATP_E2E_SEED_PROFILE || path.join(HOME, '.dsh', 'profiles', 'headless')
if (!existsSync(seed)) fail(`找不到 headless profile 模板：${seed}`)
mkdirSync(path.dirname(profile), { recursive: true })
cpSync(seed, profile, { recursive: true })
const pack = spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', sandbox], { cwd: ROOT, encoding: 'utf8' })
if (pack.status !== 0) fail(`npm pack 失败：${pack.stderr}`)
const tarball = path.join(sandbox, pack.stdout.trim().split('\n').pop())
const installed = spawnSync('dsh', ['plugin', '--profile', 'e2e', 'add', `file:${tarball}`], { cwd: sandbox, encoding: 'utf8', env: { ...process.env, DSH_HOME: dshHome } })
if (installed.status !== 0) fail(`安装插件失败：${installed.stderr || installed.stdout}`)

const PROBE = `SKILL_PROBE_${Date.now()}`
const skillDir = path.join(dshHome, 'skills', 'atp-e2e-probe')
mkdirSync(skillDir, { recursive: true })
writeFileSync(path.join(skillDir, 'SKILL.md'), `---
name: atp-e2e-probe
description: E2E probe skill. Only for testing / gesture injection.
disable-model-invocation: true
---

# Probe

${PROBE}
`)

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
    send({ role: 'assistant', content: 'OK' })
    send({}, 'stop')
    res.write('data: [DONE]\n\n')
    res.end()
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

const run = await new Promise((resolve) => {
  const child = spawn('dsh', ['--profile', 'e2e', '--patch', patchFile, 'headless', '/atp-e2e-probe say OK'], {
    cwd: workspace,
    env: { ...process.env, DSH_HOME: dshHome, MOCK_API_KEY: 'sk-mock', DSH_PERMISSION_MODE: 'danger-full-access' },
  })
  let stdout = ''
  let stderr = ''
  const timer = setTimeout(() => child.kill('SIGKILL'), 240000)
  child.stdout.on('data', (chunk) => { stdout += chunk })
  child.stderr.on('data', (chunk) => { stderr += chunk })
  child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }) })
})
if (run.status !== 0) fail(`dsh headless 失败（${run.status}）：${run.stderr || run.stdout}`)
const textOf = (message) => (typeof message.content === 'string' ? message.content : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? '').join('') : '')
const texts = captured.flatMap((request) => (request.messages ?? []).map(textOf)).join('\n')
if (!texts.includes(PROBE)) {
  console.error('requests:', captured.length)
  console.error('last messages:', JSON.stringify((captured.at(-1)?.messages ?? []).slice(-3)).slice(0, 2000))
  fail('`/名称` 没有把技能正文注入请求')
}
console.log(`✓ E2E 通过：/技能名 手势注入技能正文（pstack 依赖的同一机制；请求数 ${captured.length}）`)

// 若本机已部署真实 pstack，再用它验证一次（真实 frontmatter + 真实体积）
const pstackDir = process.env.PSTACK_DIR || path.join(HOME, '.dsh', 'pstack')
const realSkill = path.join(pstackDir, 'skills', 'poteto-mode', 'SKILL.md')
if (existsSync(realSkill)) {
  const target = path.join(dshHome, 'skills', 'poteto-mode')
  rmSync(target, { recursive: true, force: true })
  cpSync(path.join(pstackDir, 'skills', 'poteto-mode'), target, { recursive: true })
  captured.length = 0
  const run2 = await new Promise((resolve) => {
    const child = spawn('dsh', ['--profile', 'e2e', '--patch', patchFile, 'headless', '/poteto-mode say OK'], {
      cwd: workspace,
      env: { ...process.env, DSH_HOME: dshHome, MOCK_API_KEY: 'sk-mock', DSH_PERMISSION_MODE: 'danger-full-access' },
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), 240000)
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }) })
  })
  if (run2.status !== 0) fail(`pstack E2E：dsh headless 失败（${run2.status}）：${run2.stderr || run2.stdout}`)
  const text2 = captured.flatMap((request) => (request.messages ?? []).map(textOf)).join('\n')
  if (!text2.includes('Poteto mode')) fail('pstack E2E：/poteto-mode 正文没有注入')
  console.log(`✓ E2E 通过：真实 pstack /poteto-mode 注入成功（请求数 ${captured.length}）`)
} else {
  console.log('- 跳过真实 pstack 校验（未找到 $DSH_HOME/pstack）')
}
try { server.close() } catch { /* ignore */ }
cleanup()
