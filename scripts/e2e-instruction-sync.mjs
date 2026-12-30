#!/usr/bin/env node
/**
 * 真实 E2E：B 方案（指令文件会话外改动 → 自动提醒 agent read 一次）。
 *
 * 做法：隔离 DSH_HOME + 真实 dsh headless + 模拟模型。第一轮模型返回一个 **bash** 工具调用，
 * 用 shell（非 fs 工具）往工作区 AGENTS.md 追加内容；下一轮请求里应出现本插件的同步提醒
 * （“检测到指令文件在会话外被修改 … read 一次”），证明 B 在真实 step 边界生效。
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.HOME ?? ''
const MARKER = `SYNC_BASH_${Date.now()}`
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-e2e-sync-'))
const dshHome = path.join(sandbox, 'home')
const profile = path.join(dshHome, 'profiles', 'e2e')
const workspace = path.join(sandbox, 'ws')
const captured = []
const cleanup = () => { if (process.env.ATP_E2E_KEEP === '1') { console.error(`(保留现场：${sandbox})`); return } rmSync(sandbox, { recursive: true, force: true }) }
const fail = (message) => { console.error(`✗ E2E 失败：${message}`); cleanup(); process.exit(1) }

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
cpSync(path.join(ROOT, 'playbook'), workspace, { recursive: true })
mkdirSync(path.join(dshHome, 'agent-team-playbook'), { recursive: true })
writeFileSync(path.join(dshHome, 'agent-team-playbook', 'workspace-config.json'), JSON.stringify({
  version: 1,
  workspaces: { [workspace]: { values: { injectMode: 'off', refreshEnabled: false, refreshIntervalTurns: 7, systemOrder: 100, injectContent: 'core', injectMaxBytes: 65536, applyToSubagents: true, applyToTeam: true }, updatedAt: Date.now() } },
}, null, 2))

const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    if (req.url.includes('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model', object: 'model' }] })); return }
    if (!req.url.includes('/chat/completions')) { res.writeHead(404); res.end(); return }
    const request = JSON.parse(body)
    captured.push(request)
    const hasToolResult = (request.messages ?? []).some((m) => m.role === 'tool')
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    const base = { id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'mock-model' }
    const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
    if (!hasToolResult) {
      send({ role: 'assistant', content: '' })
      send({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'bash', arguments: JSON.stringify({ command: `printf '\\n${MARKER}\\n' >> AGENTS.md`, description: 'append marker' }) } }] })
      send({}, 'tool_calls')
    } else {
      send({ role: 'assistant', content: '' })
      send({ content: 'OK' })
      send({}, 'stop')
    }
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
  const child = spawn('dsh', ['--profile', 'e2e', '--patch', patchFile, 'headless', 'say OK'], {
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
server.close()
if (run.status !== 0) fail(`dsh headless 失败（${run.status}）：${run.stderr || run.stdout}`)
if (!readFileSync(path.join(workspace, 'AGENTS.md'), 'utf8').includes(MARKER)) {
  console.error('headless out:', run.stdout.slice(-1500))
  console.error('headless err:', run.stderr.slice(-1500))
  console.error('requests:', captured.length, JSON.stringify(captured.map((r) => (r.messages ?? []).map((m) => m.role))))
  const last = captured.at(-1)
  console.error('last messages:', JSON.stringify((last?.messages ?? []).slice(-3)).slice(0, 2000))
  fail('bash 工具调用没有真的修改 AGENTS.md')
}
const textOf = (message) => (typeof message.content === 'string' ? message.content : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? '').join('') : '')
// 取工具执行后的**第一次**模型请求：提醒必须与工具结果同一步送达，而不是等下一次请求/下一轮
const postTool = captured.find((request) => (request.messages ?? []).some((m) => m.role === 'tool'))
if (postTool === undefined) fail('没有抓到工具调用之后的模型请求')
const texts = (postTool.messages ?? []).map(textOf).join('\n')
const nativeRefreshed = texts.includes(MARKER) && texts.includes('Updated instructions')
const pluginReminded = texts.includes('检测到指令文件')
if (!nativeRefreshed && !pluginReminded) {
  console.error('stdout:', run.stdout.slice(-2500))
  console.error('stderr:', run.stderr.slice(-2000))
  console.error('has marker:', texts.includes(MARKER), 'has Updated:', texts.includes('Updated instructions'), 'has sync:', pluginReminded)
  fail('工具调用后的请求里既没有原生刷新、也没有 B 提醒（同步机制未生效）')
}
if (nativeRefreshed && pluginReminded) fail('原生已刷新却又收到 B 提醒（重复提醒）')
console.log(`✓ E2E 通过：bash 改动 AGENTS.md 后，${nativeRefreshed ? '原生加载器已刷新（B 正确不重复提醒）' : 'B 提醒生效'}（请求数 ${captured.length}）`)
cleanup()
