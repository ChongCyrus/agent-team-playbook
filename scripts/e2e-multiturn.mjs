#!/usr/bin/env node
/**
 * 真实 E2E：多轮会话（真实 dsh headless + 模拟模型）。
 *
 * 覆盖：同一 session 跨进程续聊；turn1 system 注入 → turn2 切 user 注入
 * → turn3 切 off（不再新增注入）→ turn4 切回 system；每轮都抓真实请求检查上下文。
 * 注：定期重读提醒必须与用户消息同一次请求，由 e2e-context-structure.mjs 用真实
 * web host 同进程多轮覆盖（此脚本每轮是独立进程，刷新计数不会跨进程保留）。
 * 必须在 DSH 0.3.x 与 0.2.2-rc.1 上都能跑。
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.HOME ?? ''
const MARKER = `E2E_TURN_CORE_${Date.now()}`
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-e2e-turns-'))
const dshHome = path.join(sandbox, 'home')
const profile = path.join(dshHome, 'profiles', 'e2e')
const workspace = path.join(sandbox, 'ws')
const captured = []
const cleanup = () => { if (process.env.ATP_E2E_KEEP === '1') { console.error(`(保留现场：${sandbox})`); return } rmSync(sandbox, { recursive: true, force: true }) }
let server = null
const fail = (message) => { console.error(`✗ E2E 失败：${message}`); try { server?.close() } catch {} cleanup(); process.exit(1) }

const seed = process.env.ATP_E2E_SEED_PROFILE || path.join(HOME, '.dsh', 'profiles', 'headless')
if (!existsSync(seed)) fail(`找不到 headless profile 模板：${seed}`)
mkdirSync(path.dirname(profile), { recursive: true })
cpSync(seed, profile, { recursive: true })
const pack = spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', sandbox], { cwd: ROOT, encoding: 'utf8' })
if (pack.status !== 0) fail(`npm pack 失败：${pack.stderr}`)
const tarball = path.join(sandbox, pack.stdout.trim().split('\n').pop())
const installed = spawnSync('dsh', ['plugin', '--profile', 'e2e', 'add', `file:${tarball}`], { cwd: sandbox, encoding: 'utf8', env: { ...process.env, DSH_HOME: dshHome } })
if (installed.status !== 0) fail(`安装插件失败：${installed.stderr || installed.stdout}`)

// workspace：布局 + 自定义标记核心
mkdirSync(workspace, { recursive: true })
cpSync(path.join(ROOT, 'playbook'), workspace, { recursive: true })
const core = readFileSync(path.join(workspace, 'AGENTS.md'), 'utf8')
writeFileSync(path.join(workspace, 'AGENTS.playbook.md'), core.replace('## 1. 总纲（全文最高原则）', `## 1. 总纲（全文最高原则）\n\n${MARKER}\n`))
writeFileSync(path.join(workspace, '.atp-layout.json'), JSON.stringify({ version: 1, core: 'AGENTS.playbook.md', active: true }))
rmSync(path.join(workspace, 'AGENTS.md'))

const configPath = path.join(dshHome, 'agent-team-playbook', 'workspace-config.json')
mkdirSync(path.dirname(configPath), { recursive: true })
const config = (injectMode) => writeFileSync(configPath, JSON.stringify({
  version: 1,
  workspaces: { [workspace]: { values: {
    injectMode, systemOrder: 600, refreshEnabled: true, refreshIntervalTurns: 7,
    injectContent: 'core', injectMaxBytes: 65536, applyToSubagents: true, applyToTeam: true,
  }, updatedAt: Date.now() } },
}, null, 2))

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

const runHeadless = (args, envExtra = {}) => new Promise((resolve) => {
  const child = spawn('dsh', ['--profile', 'e2e', '--patch', patchFile, 'headless', ...args], {
    cwd: workspace, env: { ...process.env, DSH_HOME: dshHome, MOCK_API_KEY: 'sk-mock', ...envExtra },
  })
  let stdout = '', stderr = ''
  const timer = setTimeout(() => child.kill('SIGKILL'), 240000)
  child.stdout.on('data', (chunk) => { stdout += chunk })
  child.stderr.on('data', (chunk) => { stderr += chunk })
  child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }) })
})
const findSessionId = (root) => {
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory() && e.name.startsWith('session-') && existsSync(path.join(full, 'session.lock'))) return e.name
      if (e.isDirectory()) stack.push(full)
    }
  }
  return undefined
}
const textOf = (message) => (typeof message.content === 'string' ? message.content : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? '').join('') : '')
/** 本轮第一次主请求（含本轮输入，且不是标题生成请求）。 */
const currentRequest = (start, label) => captured.slice(start).find((request) => {
  const msgs = request.messages ?? []
  if (!msgs.some((m) => m.role === 'user' && textOf(m).includes(label))) return false
  return !msgs.some((m) => textOf(m).includes('Create a concise title'))
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  // turn 1: system
  const before1 = captured.length; config('system')
  let res = await runHeadless(['first turn'])
  if (res.status !== 0) fail(`turn1 失败：${res.stderr || res.stdout}`)
  if (captured.length === before1) fail('turn1 没有产生模型请求')
  let req = currentRequest(before1, 'first turn')
  if (req === undefined) fail('turn1 找不到主请求')
  if (!req.messages.some((m) => m.role === 'system' && textOf(m).includes(MARKER))) {
    console.error('turn1 debug roles:', req.messages.map((m) => m.role + ':' + textOf(m).slice(0,80).replace(/\n/g,' ')));
    console.error('marker present:', req.messages.some((m) => textOf(m).includes(MARKER)), 'config:', readFileSync(configPath,'utf8').slice(0,300));
    console.error('stderr:', res.stderr.slice(-1000));
    fail('turn1 system 注入缺失')
  }
  if (req.messages.filter((m) => textOf(m).includes(MARKER)).length !== 1) fail('turn1 核心标记出现次数不是 1')
  const sessionId = findSessionId(path.join(dshHome, 'sessions'))
  if (sessionId === undefined) fail('找不到第一轮创建的 session id')

  // turn 2: user 模式（同 session 续聊）
  const before2 = captured.length; config('user')
  res = await runHeadless(['--session-id', sessionId, 'second turn'])
  if (res.status !== 0) fail(`turn2 失败：${res.stderr || res.stdout}`)
  if (captured.length === before2) fail('turn2 没有产生模型请求')
  // 取本轮**第一次**主请求：user 模式注入必须与用户输入同一次送达（回归：不能等下一步/下一轮）
  req = currentRequest(before2, 'second turn')
  if (req === undefined) fail('turn2 找不到主请求')
  const userText2 = req.messages.filter((m) => m.role === 'user').map(textOf).join('\n')
  if (!userText2.includes(MARKER)) fail('turn2 user 模式注入缺失')
  const allText2 = req.messages.map(textOf).join('\n')
  // DSH 0.3.0 的系统提示更新是追加式：旧 system 消息保留在历史里，并用 "no longer apply" 通知撤销。
  if (!allText2.includes('no longer apply')) fail('turn2 缺少 system 章节撤销通知')
  const markerCount2 = req.messages.filter((m) => textOf(m).includes(MARKER)).length

  // turn 3: off 模式（同 session）——历史里还有 turn2 的 user 注入，只能断言没有新增注入
  const before3 = captured.length; config('off')
  res = await runHeadless(['--session-id', sessionId, 'third turn'])
  if (res.status !== 0) fail(`turn3 失败：${res.stderr || res.stdout}`)
  if (captured.length === before3) fail('turn3 没有产生模型请求')
  req = currentRequest(before3, 'third turn')
  if (req === undefined) fail('turn3 找不到主请求')
  const markerCount3 = req.messages.filter((m) => textOf(m).includes(MARKER)).length
  if (markerCount3 !== markerCount2) fail(`turn3 off 模式标记数异常（不应新增注入）：before=${markerCount2}, after=${markerCount3}`)

  // turn 4: 切回 system（同 session）——应重新出现 system 注入
  const before4 = captured.length; config('system')
  res = await runHeadless(['--session-id', sessionId, 'fourth turn'])
  if (res.status !== 0) fail(`turn4 失败：${res.stderr || res.stdout}`)
  if (captured.length === before4) fail('turn4 没有产生模型请求')
  req = currentRequest(before4, 'fourth turn')
  if (req === undefined) fail('turn4 找不到主请求')
  if (!req.messages.some((m) => m.role === 'system' && textOf(m).includes(MARKER))) fail('turn4 切回 system 后 system 注入缺失')
  const total4 = req.messages.filter((m) => textOf(m).includes(MARKER)).length

  console.log(`✓ E2E 通过：多轮会话 system→user→off→system（请求 ${captured.length}，session ${sessionId}）`)
} finally {
  try { server.close() } catch {}
  cleanup()
}
