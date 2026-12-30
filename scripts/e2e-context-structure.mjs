#!/usr/bin/env node
/**
 * 真实 E2E：实际上下文结构与内容审计（真实 dsh headless + 模拟 OpenAI 兼容模型）。
 *
 * 目标：不只断言“最终输出对不对”，而是抓取**模型实际收到的完整请求**（system / user /
 * tool 消息、顺序、内容），在以下变化下逐步核对实际组装的上下文是否符合设计：
 *   - injectMode：system → user → off → system
 *   - 多轮交互（同一 session），中途切换配置
 *   - 中途修改规程核心文件（外部修改 + 工具调用修改）
 *   - systemOrder / injectContent / injectMaxBytes
 *   - 定期重读提醒是否与用户消息在同一次请求送达
 *
 * 每条断言都基于真实请求里的 role + content，不依赖模型自述；失败时输出结构摘要。
 * 用法：node scripts/e2e-context-structure.mjs
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.HOME ?? ''
const STAMP = Date.now()
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-e2e-context-'))
const dshHome = path.join(sandbox, 'home')
const profile = path.join(dshHome, 'profiles', 'e2e')
// 另起一个真实 web profile 的隔离副本：用它跑真正“同进程、多轮”的验证（刷新计数、
// 中途改配置等都在同一个 host 进程里发生；这是真机的主要运行方式）。
const webHome = path.join(sandbox, 'web-home')
const webProfile = path.join(webHome, 'profiles', 'web')
const captured = []
let webChild = null
const cleanup = () => {
  try { webChild?.kill('SIGKILL') } catch { /* ignore */ }
  if (process.env.ATP_E2E_KEEP === '1') {
    console.error(`(保留现场：${sandbox})`)
    return
  }
  rmSync(sandbox, { recursive: true, force: true })
}
let server = null
const fail = (message) => {
  console.error(`✗ E2E 上下文审计失败：${message}`)
  try { server?.close() } catch { /* ignore */ }
  cleanup()
  process.exit(1)
}

// ── 隔离 profile，安装当前包 ───────────────────────────────────────────
const seed = process.env.ATP_E2E_SEED_PROFILE || path.join(HOME, '.dsh', 'profiles', 'headless')
if (!existsSync(seed)) fail(`找不到 headless profile 模板：${seed}`)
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

const webSeed = process.env.ATP_E2E_SEED_WEB_PROFILE || path.join(HOME, '.dsh', 'profiles', 'web')
if (!existsSync(webSeed)) fail(`找不到 web profile 模板：${webSeed}`)
mkdirSync(path.dirname(webProfile), { recursive: true })
cpSync(webSeed, webProfile, { recursive: true })
const installedWeb = spawnSync('dsh', ['plugin', '--profile', 'web', 'add', `file:${tarball}`], {
  cwd: sandbox,
  encoding: 'utf8',
  env: { ...process.env, DSH_HOME: webHome },
})
if (installedWeb.status !== 0) fail(`安装 web profile 插件失败：${installedWeb.stderr || installedWeb.stdout}`)

// 模拟用户环境里还有一份全局 AGENTS.md（真机 ~/.dsh/AGENTS.md）；用它验证上下文结构里
// 原生 agent-instructions 与本插件注入是分开的两条消息/角色，不发生串位。
writeFileSync(path.join(dshHome, 'AGENTS.md'), `# 沙箱全局指令\n\nGLOBAL_INSTR_USER_${STAMP}\n`)
mkdirSync(path.join(dshHome, 'agent-team-playbook'), { recursive: true })
writeFileSync(path.join(webHome, 'AGENTS.md'), `# 沙箱全局指令\n\nGLOBAL_INSTR_USER_${STAMP}\n`)
mkdirSync(path.join(webHome, 'agent-team-playbook'), { recursive: true })

// ── 工具函数 ───────────────────────────────────────────────────────────
const textOf = (message) => {
  if (message?.content === undefined) return ''
  if (typeof message.content === 'string') return message.content
  if (Array.isArray(message.content)) {
    return message.content.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('')
  }
  return ''
}
const roleTexts = (request, role) => (request.messages ?? []).filter((m) => m.role === role).map(textOf)
const roleText = (request, role) => roleTexts(request, role).join('\n')
const countIn = (text, needle) => text.split(needle).length - 1
const countRole = (request, role, needle) => countIn(roleText(request, role), needle)
const isTitleRequest = (request) => (request.messages ?? []).some((m) => textOf(m).includes('Create a concise title'))
const mainRequests = (run, marker) => run.requests.filter((request) => (
  !isTitleRequest(request)
  && (request.messages ?? []).some((m) => m.role === 'user' && textOf(m).includes(marker))
))
const newMessagesSince = (previous, current) => {
  const a = previous?.messages ?? []
  const b = current?.messages ?? []
  if (b.length < a.length) throw new Error(`上下文消息数不应减少（${a.length} → ${b.length}）`)
  // 请求是 append-only：前面的消息可能因为 system prompt 更新而内容刷新，但新消息总在尾部。
  return b.slice(a.length)
}
const describeRequest = (request) => (request.messages ?? []).map((message, index) => {
  const text = textOf(message)
  return `${index}:${message.role || '?'}(${text.length}) ${text.replace(/\s+/g, ' ').slice(0, 100)}`
}).join('\n')
// DSH 在「模型不支持对话中途 system 消息」时，会把 system prompt 变更包成 user 角色的
// <system-reminder>（带 The following replaces / The earlier instructions from 等说明）。
// 这是 DSH 的 provider 适配，不是本插件的 user 模式注入；两者必须能区分开。
const isSystemPromptUserReminder = (message) => (
  message.role === 'user'
  && textOf(message).includes('<system-reminder>')
  && (
    /The following (replaces|system-prompt sections replace|complete system prompt replaces)|The earlier instructions from/.test(textOf(message))
    // DSH 的 fallback 会再包一层 <system-reminder>；而规程 section 自身已有一层 frame，
    // 因此这里会出现嵌套的两层开头。本插件的 user 模式注入只有一层。
    || /^<system-reminder>\s*<system-reminder>/.test(textOf(message).trim())
    // system 模式不再套 <system-reminder>；当 provider 不支持对话中途 system 消息时，
    // DSH 会把整段 system section 包进 user 角色的 <system-reminder>，靠系统级帧头识别。
    || textOf(message).includes('【协作规程 · 系统级常驻指令】')
  )
)
const isPluginUserInjection = (message) => (
  message.role === 'user'
  && textOf(message).includes('以下协作规程来自 本机 playbook 核心')
  && !isSystemPromptUserReminder(message)
)
/** 系统模式：新的核心交付必须是 system 消息，或 DSH 适配后的 system-prompt user 提醒。 */
const assertSystemCoreDelivery = (messages, marker, label) => {
  const deliveries = messages.filter((message) => textOf(message).includes(marker))
  assert.equal(deliveries.length, 1, `${label}：新的核心交付应恰好 1 条，实际 ${deliveries.length}`)
  const [delivery] = deliveries
  assert.ok(
    delivery.role === 'system' || isSystemPromptUserReminder(delivery),
    `${label}：核心应位于 system 或 DSH system-prompt 提醒，实际 role=${delivery.role}`,
  )
  assert.ok(!isPluginUserInjection(delivery), `${label}：系统模式不应走本插件的 user 模式注入`)
  return delivery
}
const dump = (label, request) => {
  if (process.env.ATP_CTX_DUMP !== '1') return
  const sys = typeof request.system === 'string' ? request.system : JSON.stringify(request.system ?? '')
  console.error(`\n── ${label} ──\nsystem(${sys.length}): ${sys.replace(/\s+/g, ' ').slice(0, 160)}\n${describeRequest(request)}`)
}

/**
 * 写某工作区的插件参数。默认值刻意与插件默认一致（system/100/core/64KiB/7 轮）。
 */
function setConfig(home, workspace, values) {
  const cfgFile = path.join(home, 'agent-team-playbook', 'workspace-config.json')
  const current = existsSync(cfgFile)
    ? JSON.parse(readFileSync(cfgFile, 'utf8'))
    : { version: 1, workspaces: {} }
  current.workspaces ??= {}
  current.workspaces[workspace] = {
    values: {
      refreshEnabled: true,
      refreshIntervalTurns: 7,
      injectMode: 'system',
      systemOrder: 100,
      injectContent: 'core',
      injectMaxBytes: 65536,
      applyToSubagents: true,
      applyToTeam: true,
      ...values,
    },
    updatedAt: Date.now(),
  }
  writeFileSync(cfgFile, `${JSON.stringify(current, null, 2)}\n`)
}

/** 新建一个装着本规程的工作区；核心用 system 布局（AGENTS.playbook.md）并塞入唯一标记。 */
function createWorkspace(name, marker) {
  const workspace = path.join(sandbox, 'ws', name)
  mkdirSync(workspace, { recursive: true })
  cpSync(path.join(ROOT, 'playbook'), workspace, { recursive: true })
  const core = readFileSync(path.join(workspace, 'AGENTS.md'), 'utf8')
  const marked = core.replace('## 1. 总纲（全文最高原则）', `## 1. 总纲（全文最高原则）\n\n${marker}\n`)
  if (!marked.includes(marker)) fail(`核心标记没有写入工作区 ${name}`)
  writeFileSync(path.join(workspace, 'AGENTS.playbook.md'), marked)
  writeFileSync(path.join(workspace, '.atp-layout.json'), JSON.stringify({ version: 1, core: 'AGENTS.playbook.md', active: true }))
  rmSync(path.join(workspace, 'AGENTS.md'))
  return workspace
}

function listSessionIds() {
  const root = path.join(dshHome, 'sessions')
  const out = []
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries = []
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory() && entry.name.startsWith('session-') && existsSync(path.join(full, 'session.lock'))) {
        out.push(entry.name)
      } else if (entry.isDirectory()) {
        stack.push(full)
      }
    }
  }
  return out
}

// ── 模拟模型：抓请求；对特定用户消息回一个 bash 工具调用，用来制造“中途文件改动” ──
let toolEdit = undefined
const toolSwitchReply = (request) => {
  if (toolEdit === undefined) return false
  const hasToolResult = (request.messages ?? []).some((m) => m.role === 'tool')
  const hasSwitchUser = (request.messages ?? []).some((m) => m.role === 'user' && textOf(m).includes(toolEdit.userMarker))
  return hasSwitchUser && !hasToolResult
}
server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    if (req.url.includes('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model', object: 'model' }] }))
      return
    }
    if (req.url.includes('/messages')) {
      // 真实 DeepSeek Messages 协议（deepseek-official 路由）：system 是顶层字段，
      // 对话中途的 system prompt 更新以历史里的 role=system 消息发送（in-history）。
      const request = JSON.parse(body)
      captured.push(request)
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      const ev = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      ev('message_start', { type: 'message_start', message: { id: 'msg_mock', type: 'message', role: 'assistant', content: [], model: 'deepseek-flash', stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } })
      ev('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
      ev('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } })
      ev('content_block_stop', { type: 'content_block_stop', index: 0 })
      ev('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } })
      ev('message_stop', { type: 'message_stop' })
      res.end()
      return
    }
    if (!req.url.includes('/chat/completions')) { res.writeHead(404); res.end(); return }
    const request = JSON.parse(body)
    captured.push(request)
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    const base = { id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'mock-model' }
    const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
    if (toolSwitchReply(request)) {
      send({ role: 'assistant', content: '' })
      send({ tool_calls: [{
        index: 0,
        id: 'call_ctx_edit_1',
        type: 'function',
        function: {
          name: 'bash',
          arguments: JSON.stringify({
            command: `sed -i 's/${toolEdit.from}/${toolEdit.to}/' '${toolEdit.file}'`,
            description: 'edit context core marker',
          }),
        },
      }] })
      send({}, 'tool_calls')
    } else {
      send({ role: 'assistant', content: 'OK' })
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

function runHeadless(workspace, message, sessionId, patch = patchFile) {
  return new Promise((resolve) => {
    const args = sessionId === undefined ? [message] : ['--session-id', sessionId, message]
    const child = spawn('dsh', ['--profile', 'e2e', '--patch', patch, ...args], {
      cwd: workspace,
      env: {
        ...process.env,
        DSH_HOME: dshHome,
        MOCK_API_KEY: 'sk-mock',
        DSH_PERMISSION_MODE: 'danger-full-access',
      },
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), 240000)
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (status) => {
      clearTimeout(timer)
      resolve({ status, stdout, stderr })
    })
  })
}

/** 跑一轮并抓取真实请求；首轮没有 sessionId 时自动发现新建的 session。 */
async function runTurn({ workspace, sessionId, message, patch }) {
  const start = captured.length
  const before = new Set(listSessionIds())
  const result = await runHeadless(workspace, message, sessionId, patch)
  if (result.status !== 0) fail(`dsh headless 失败：${result.stderr || result.stdout}`)
  if (sessionId === undefined) {
    const created = listSessionIds().filter((id) => !before.has(id))
    if (created.length !== 1) fail(`期望新建 1 个 session，实际 ${created.length} 个：${created.join(', ')}`)
    sessionId = created[0]
  }
  const run = { start, sessionId, requests: captured.slice(start), workspace }
  if (run.requests.length === 0) fail('本轮没有抓到模型请求')
  return run
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 起一个真实 `dsh web` host（隔离的 web profile 副本）。它能保持同一个 host 进程跨多个
 * 用户回合——这是真机的主要运行方式，也是刷新计数/中途改配置等行为更值得审计的路径。
 */
async function startWeb() {
  const port = 30000 + Math.floor(Math.random() * 20000)
  webChild = spawn('dsh', ['--profile', 'web', '--patch', patchFile, '--host', '127.0.0.1', '--port', String(port), '--no-open'], {
    env: {
      ...process.env,
      DSH_HOME: webHome,
      MOCK_API_KEY: 'sk-mock',
      DSH_PERMISSION_MODE: 'danger-full-access',
    },
    cwd: sandbox,
  })
  let log = ''
  webChild.stdout.on('data', (chunk) => { log += chunk })
  webChild.stderr.on('data', (chunk) => { log += chunk })
  let token
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    if (webChild.exitCode !== null) fail(`dsh web 提前退出：${log.slice(-1500)}`)
    token = /token=([A-Za-z0-9_-]{10,})/.exec(log)?.[1]
    if (token !== undefined) break
    await sleep(300)
  }
  if (token === undefined) fail(`等待 dsh web 启动超时：${log.slice(-1500)}`)
  const origin = `http://127.0.0.1:${port}`
  const login = await fetch(`${origin}/?token=${token}`, { redirect: 'manual' })
  const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]
  if (cookie === '') fail(`dsh web 登录没有拿到 cookie（HTTP ${login.status}）`)
  const rpc = async (endpoint, args) => {
    const rpcId = crypto.randomUUID()
    const response = await fetch(`${origin}/api/${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ type: 'client-request', rpcId, method: endpoint, payload: { args } }),
    })
    const text = await response.text()
    if (!response.ok) fail(`RPC ${endpoint} HTTP ${response.status}：${text.slice(0, 500)}`)
    let envelope
    try {
      envelope = JSON.parse(text)
    } catch {
      fail(`RPC ${endpoint} 返回非 JSON：${text.slice(0, 500)}`)
    }
    if (envelope?.rpcId !== rpcId) fail(`RPC ${endpoint} rpcId 不匹配`)
    if (envelope?.result?.ok !== true) fail(`RPC ${endpoint} 失败：${JSON.stringify(envelope?.result)}`)
    return envelope.result.value
  }
  const createSession = async (workspace) => {
    const value = await rpc('session/create', { request: { cwd: workspace } })
    if (typeof value?.sessionId !== 'string') fail(`session/create 返回异常：${JSON.stringify(value)}`)
    return value.sessionId
  }
  const waitIdle = async (sessionId) => {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const value = await rpc('session/wait', { request: { sessionId, timeoutMs: 10000 } })
      if (value?.reason === 'idle' && value.state?.running === false) return value
      if (value?.reason === 'input-required') fail('web 会话停在等待输入（审批/提问），不应发生')
    }
    fail('等待 web 会话空闲超时')
  }
  /** 提交一条用户消息，等它真正变成请求并完成回合；返回本轮抓到的所有模型请求。 */
  const sendPrompt = async (sessionId, text) => {
    const start = captured.length
    await rpc('session/prompt', {
      request: {
        kind: 'user',
        requestId: crypto.randomUUID(),
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text }],
      },
    })
    const deadline2 = Date.now() + 60000
    let seenPrompt = false
    while (Date.now() < deadline2) {
      const seen = captured.slice(start).some((request) => (
        !isTitleRequest(request)
        && (request.messages ?? []).some((m) => m.role === 'user' && textOf(m).includes(text))
      ))
      if (seen) {
        seenPrompt = true
        break
      }
      await sleep(100)
    }
    if (!seenPrompt) fail(`web 会话没有收到本轮用户消息的模型请求：${text}`)
    await waitIdle(sessionId)
    return { start, sessionId, requests: captured.slice(start), workspace: undefined }
  }
  return { origin, rpc, createSession, sendPrompt }
}

// ══════════════════════════════════════════════════════════════════════
// 场景 1：默认 system → 多轮 → 中途工具改文件 → 切 user → 外部改文件
//         → 切 off → 切回 system（改 order）
// ══════════════════════════════════════════════════════════════════════
const MARK_A = `CTX_MARK_A_${STAMP}`
const MARK_B = `CTX_MARK_B_${STAMP}`
const MARK_C = `CTX_MARK_C_${STAMP}`
const WS1 = createWorkspace('main', MARK_A)
setConfig(dshHome, WS1, { injectMode: 'system', systemOrder: 100 })

// ① 首轮：默认 system + 默认 order 100 + core + 默认刷新参数
let run = await runTurn({ workspace: WS1, message: 'TURN_SYSTEM_1' })
let reqs = mainRequests(run, 'TURN_SYSTEM_1')
assert.ok(reqs.length >= 1, 'TURN_SYSTEM_1 没有抓到主请求')
let req = reqs[0]
dump('system 首轮：默认 system/order 100', req)
assert.equal(countRole(req, 'system', MARK_A), 1, 'system 模式：核心标记应在 system 消息中出现恰好一次')
assert.equal(countRole(req, 'user', MARK_A), 0, 'system 模式：核心标记不应出现在 user 消息')
assert.ok(roleText(req, 'user').includes('TURN_SYSTEM_1'), '用户正文应在 user 消息里')
assert.ok(/以下协作规程来自/.test(roleText(req, 'system')), '规程应带注入说明前缀')
assert.ok(roleText(req, 'system').includes('You are an AI agent powered by DeepSeek Harness.'), '基础 system 提示词仍在')
assert.ok(
  roleText(req, 'system').indexOf('You are an AI agent powered by DeepSeek Harness.') < roleText(req, 'system').indexOf(MARK_A),
  '默认 order 100 应位于基础身份之后',
)
assert.ok(roleText(req, 'user').includes('GLOBAL_INSTR_USER_'), '全局 AGENTS.md 的上下文消息仍在')
assert.ok(roleText(req, 'user').includes('The following information describes your current session'), '会话上下文消息仍在')
// notes: headless 模板不含技能目录/时间插件；headless 上的真实组装只有 user 输入 +
// agent-instructions + runtime-context 这几条 user 消息，核心在 system，不会串到 user。
const session1 = run.sessionId
let prevRef1 = req

// ② 第二轮：不换配置，多轮历史里也只有一个核心副本
run = await runTurn({ workspace: WS1, sessionId: session1, message: 'TURN_SYSTEM_2' })
reqs = mainRequests(run, 'TURN_SYSTEM_2')
req = reqs[0]
dump('system 第二轮：多轮', req)
assert.equal(countRole(req, 'system', MARK_A), 1, '多轮后 system 里的核心仍应只有一份')
assert.equal(countRole(req, 'user', MARK_A), 0, '多轮后 user 仍不应出现核心')
assert.ok(roleText(req, 'user').includes('TURN_SYSTEM_1'), '上一轮用户消息应在历史里')
assert.ok(roleText(req, 'user').includes('TURN_SYSTEM_2'), '本轮用户消息应在')
assert.ok(!roleText(req, 'user').includes('你已经连续工作了'), '默认间隔 7 轮，第二轮不应有重读提醒')
prevRef1 = req

// ③ 第三轮：本轮内用 bash 修改核心文件（工具调用），下一步的上下文应立即反映新内容
toolEdit = { file: path.join(WS1, 'AGENTS.playbook.md'), from: MARK_A, to: MARK_B, userMarker: 'TURN_TOOL_EDIT' }
run = await runTurn({ workspace: WS1, sessionId: session1, message: 'TURN_TOOL_EDIT' })
reqs = mainRequests(run, 'TURN_TOOL_EDIT')
assert.ok(reqs.length >= 2, `工具调用应有至少两步请求，实际 ${reqs.length}`)
const beforeTool = reqs[0]
const afterTool = reqs.at(-1)
dump('工具编辑前（step 1）', beforeTool)
dump('工具编辑后（step 2）', afterTool)
assert.equal(countRole(beforeTool, 'system', MARK_A), 1, '工具调用前仍是旧核心')
assert.equal(countRole(beforeTool, 'user', MARK_B), 0, '工具调用前不应出现新核心')
const toolNew = newMessagesSince(beforeTool, afterTool)
const toolNewRoles = toolNew.map((m) => m.role)
assert.ok(toolNewRoles.includes('tool'), '工具结果应以 tool 角色出现')
assertSystemCoreDelivery(toolNew, MARK_B, '同一工具步骤后')
toolEdit = undefined
prevRef1 = afterTool

// ④ 切到 user 模式（同一 session、同一核心文件）：旧 system 历史保留但被声明失效；
//    新的核心注入必须与用户消息在同一次请求以 user 角色送达
setConfig(dshHome, WS1, { injectMode: 'user', systemOrder: 100, refreshEnabled: false })
run = await runTurn({ workspace: WS1, sessionId: session1, message: 'TURN_USER_1' })
reqs = mainRequests(run, 'TURN_USER_1')
req = reqs[0]
dump('切到 user 模式', req)
const switchNew = newMessagesSince(prevRef1, req)
const switchNewSystem = switchNew.filter((m) => m.role === 'system').map(textOf).join('\n')
const switchNewUserMessages = switchNew.filter((m) => m.role === 'user')
const switchNewUser = switchNewUserMessages.map(textOf).join('\n')
assert.ok(
  switchNewUserMessages.some((m) => isPluginUserInjection(m) && textOf(m).includes(MARK_B)),
  '切到 user 模式后，核心应作为本插件的 user 注入消息送达',
)
assert.ok(switchNewUser.includes('TURN_USER_1'), '本轮用户消息应与核心注入在同一次请求')
assert.ok(switchNewUser.indexOf('TURN_USER_1') < switchNewUser.indexOf(MARK_B), '核心注入应排在本轮用户正文之后')
assert.ok(!switchNewSystem.includes(MARK_B), 'user 模式下不应新增包含核心的 system 消息')
assert.equal(countIn(roleText(req, 'user'), 'TURN_USER_1'), 1, '用户正文应只出现一次')
prevRef1 = req

// ⑤ user 模式下外部改核心文件（不走 fs 工具）：下一轮应注入最新内容
const coreFile1 = path.join(WS1, 'AGENTS.playbook.md')
writeFileSync(coreFile1, readFileSync(coreFile1, 'utf8').replace(MARK_B, MARK_C))
const prevReqUser = req
run = await runTurn({ workspace: WS1, sessionId: session1, message: 'TURN_USER_2' })
reqs = mainRequests(run, 'TURN_USER_2')
req = reqs[0]
dump('user 模式外部改核心后', req)
const userEditNew = newMessagesSince(prevReqUser, req)
const userEditNewSystem = userEditNew.filter((m) => m.role === 'system').map(textOf).join('\n')
const userEditNewUserMessages = userEditNew.filter((m) => m.role === 'user')
const userEditNewUser = userEditNewUserMessages.map(textOf).join('\n')
assert.ok(
  userEditNewUserMessages.some((m) => isPluginUserInjection(m) && textOf(m).includes(MARK_C)),
  '外部改核心后，user 模式应把新核心注入同一次请求',
)
assert.ok(!userEditNewSystem.includes(MARK_C), 'user 模式的外部改动不应进入 system 消息')
assert.ok(!userEditNewUser.includes(MARK_B), '新的 user 注入不应仍携带旧核心标记')
prevRef1 = req

// ⑥ 切到 off：插件不再注入；旧历史仍在，但本次请求不新增核心
setConfig(dshHome, WS1, { injectMode: 'off', refreshEnabled: false })
run = await runTurn({ workspace: WS1, sessionId: session1, message: 'TURN_OFF_1' })
reqs = mainRequests(run, 'TURN_OFF_1')
req = reqs[0]
dump('切到 off', req)
const offNew = newMessagesSince(prevRef1, req)
const offNewAll = offNew.map(textOf).join('\n')
assert.ok(!offNewAll.includes(MARK_C), 'off 模式不应新增核心（system 或 user 都不应）')
assert.ok(roleText(req, 'user').includes('TURN_OFF_1'), 'off 模式下用户消息仍在')
prevRef1 = req

// ⑦ 切回 system，同时改 systemOrder 为 9000：系统提示词应出现新的核心 section
setConfig(dshHome, WS1, { injectMode: 'system', systemOrder: 9000, refreshEnabled: false })
run = await runTurn({ workspace: WS1, sessionId: session1, message: 'TURN_SYSTEM_AGAIN' })
reqs = mainRequests(run, 'TURN_SYSTEM_AGAIN')
req = reqs[0]
dump('切回 system + order 9000', req)
const backNew = newMessagesSince(prevRef1, req)
assertSystemCoreDelivery(backNew, MARK_C, '切回 system')
assert.ok(!backNew.some((m) => isPluginUserInjection(m)), '切回 system 不应走本插件的 user 模式注入')
prevRef1 = req

// ══════════════════════════════════════════════════════════════════════
// 场景 2：真实 Web host 同进程、多轮交互——定期重读提醒与用户消息在同一次请求，
//         并覆盖 web profile 里真实的上下文（全局指令、会话信息、技能目录、时间）。
// ══════════════════════════════════════════════════════════════════════
const MARK_R = `CTX_MARK_R_${STAMP}`
const MARK_R2 = `CTX_MARK_R2_${STAMP}`
const WS2 = createWorkspace('refresh', MARK_R)
setConfig(webHome, WS2, { injectMode: 'system', refreshEnabled: true, refreshIntervalTurns: 1 })
const web = await startWeb()
const webSession = await web.createSession(WS2)
let webRun = await web.sendPrompt(webSession, 'WEB_TURN_1')
let webReq = mainRequests(webRun, 'WEB_TURN_1')[0]
dump('web 第一轮（默认 system）', webReq)
assert.equal(countRole(webReq, 'system', MARK_R), 1, 'web/system：核心应在 system 出现一次')
assert.equal(countRole(webReq, 'user', MARK_R), 0, 'web/system：核心不应出现在 user')
assert.ok(roleText(webReq, 'user').includes('GLOBAL_INSTR_USER_'), 'web：全局 AGENTS.md 上下文仍在')
assert.ok(roleText(webReq, 'user').includes('The following information describes your current session'), 'web：会话信息上下文仍在')
assert.ok(roleText(webReq, 'user').includes('A skill is a reusable set of task-specific instructions'), 'web：技能目录上下文仍在')
assert.ok(roleText(webReq, 'user').includes('Time sampled while preparing'), 'web：时间采样上下文仍在')
assert.ok(!roleText(webReq, 'user').includes('你已经连续工作了'), 'web：第一轮不应出现重读提醒')
let prevWeb = webReq

webRun = await web.sendPrompt(webSession, 'WEB_TURN_2')
webReq = mainRequests(webRun, 'WEB_TURN_2')[0]
dump('web 第二轮（同进程，应同请求带提醒）', webReq)
assert.ok(roleText(webReq, 'user').includes('你已经连续工作了'), '同进程第二轮的主请求应包含重读提醒')
assert.equal(countIn(roleText(webReq, 'user'), '你已经连续工作了'), 1, '重读提醒不应重复')
assert.ok(roleText(webReq, 'user').includes('WEB_TURN_2'), '提醒应与本轮用户消息在同一次请求')
assert.equal(countRole(webReq, 'system', MARK_R), 1, '重读提醒不应改变 system 核心副本')
assert.equal(countRole(webReq, 'user', MARK_R), 0, 'system 模式下提醒请求的 user 也不应含核心')
prevWeb = webReq

// 2b. 同进程中途切到 user 模式：新核心注入应以 user 角色与下一轮用户消息同请求
setConfig(webHome, WS2, { injectMode: 'user', refreshEnabled: false })
webRun = await web.sendPrompt(webSession, 'WEB_TURN_3')
webReq = mainRequests(webRun, 'WEB_TURN_3')[0]
dump('web 中途切到 user 模式', webReq)
const webSwitchNew = newMessagesSince(prevWeb, webReq)
assert.ok(
  webSwitchNew.some((m) => m.role === 'user' && isPluginUserInjection(m) && textOf(m).includes(MARK_R)),
  'web：切到 user 模式后，核心应作为本插件 user 注入消息出现在同一次请求',
)
assert.ok(!webSwitchNew.some((m) => m.role === 'system' && textOf(m).includes(MARK_R)), 'web：切 user 不应新增含核心的 system 消息')
prevWeb = webReq

// 2c. 同进程打开期间外部改核心文件：下一轮 user 注入应为最新内容
const webCoreFile = path.join(WS2, 'AGENTS.playbook.md')
writeFileSync(webCoreFile, readFileSync(webCoreFile, 'utf8').replace(MARK_R, MARK_R2))
webRun = await web.sendPrompt(webSession, 'WEB_TURN_4')
webReq = mainRequests(webRun, 'WEB_TURN_4')[0]
dump('web 中途外部改核心后', webReq)
const webFileNew = newMessagesSince(prevWeb, webReq)
assert.ok(
  webFileNew.some((m) => m.role === 'user' && isPluginUserInjection(m) && textOf(m).includes(MARK_R2)),
  'web：外部改核心后，user 模式应注入最新内容',
)
assert.ok(!webFileNew.some((m) => m.role === 'system' && textOf(m).includes(MARK_R2)), 'web：user 模式的外部改动不应进入 system')
webChild?.kill('SIGKILL')
webChild = null

// ══════════════════════════════════════════════════════════════════════
// 场景 3：从一开始就是 user 模式（独立 session）——核心以 user 角色同请求送达
// ══════════════════════════════════════════════════════════════════════
const MARK_U = `CTX_MARK_U_${STAMP}`
const WS3 = createWorkspace('user-initial', MARK_U)
setConfig(dshHome, WS3, { injectMode: 'user', refreshEnabled: false })
run = await runTurn({ workspace: WS3, message: 'TURN_USER_INITIAL' })
reqs = mainRequests(run, 'TURN_USER_INITIAL')
req = reqs[0]
dump('user 模式首轮', req)
assert.equal(countRole(req, 'system', MARK_U), 0, 'user 模式首轮：system 不应含核心')
assert.equal(countRole(req, 'user', MARK_U), 1, 'user 模式首轮：user 应含恰好一份核心')
const userInitialText = roleText(req, 'user')
assert.ok(userInitialText.includes('TURN_USER_INITIAL'), '用户正文应在 user 消息里')
assert.ok(userInitialText.indexOf('TURN_USER_INITIAL') < userInitialText.indexOf(MARK_U), '注入应排在用户正文之后')
assert.ok(roleText(req, 'user').includes('GLOBAL_INSTR_USER_'), '原生上下文消息仍在（与插件注入并存）')

// ══════════════════════════════════════════════════════════════════════
// 场景 4：injectContent=summary × injectMaxBytes（同一 session 中途改）
// ══════════════════════════════════════════════════════════════════════
const MARK_S = `CTX_MARK_S_${STAMP}`
const WS4 = createWorkspace('summary-limit', MARK_S)
setConfig(dshHome, WS4, { injectMode: 'system', injectContent: 'summary', refreshEnabled: false })
run = await runTurn({ workspace: WS4, message: 'TURN_SUMMARY' })
reqs = mainRequests(run, 'TURN_SUMMARY')
req = reqs[0]
dump('summary 模式', req)
const summarySystem = roleText(req, 'system')
assert.ok(summarySystem.includes('协作规程（摘要'), 'summary 模式应把摘要送进 system')
assert.ok(!summarySystem.includes(MARK_S), 'summary 模式不应包含核心全文标记')
assert.equal(countRole(req, 'user', MARK_S), 0, 'summary 模式注入不应落到 user')
assert.ok(roleText(req, 'user').includes('TURN_SUMMARY'), '用户正文仍在')
const summaryReq = req
const session4 = run.sessionId
setConfig(dshHome, WS4, { injectMode: 'system', injectContent: 'core', injectMaxBytes: 2048, refreshEnabled: false })
run = await runTurn({ workspace: WS4, sessionId: session4, message: 'TURN_LIMIT' })
reqs = mainRequests(run, 'TURN_LIMIT')
req = reqs[0]
dump('core + maxBytes=2048', req)
const limitDelivery = assertSystemCoreDelivery(newMessagesSince(summaryReq, req), MARK_S, 'maxBytes 截断')
assert.ok(textOf(limitDelivery).includes('内容超预算，已截断'), '超预算应带截断标注（实际上下文核验）')

// ══════════════════════════════════════════════════════════════════════
// 场景 5：真实 DeepSeek Messages 协议（deepseek-official / deepseek-flash，
//         catalog systemPromptUpdate: "in-history"）——中途改核心/改 order 时，
//         DSH 把 system prompt 更新作为历史中的 role=system 消息发送；顶层
//         system 字段保持首轮内容，user 消息不含核心。这对应真机上的真实路由行为，
//         与场景 1 的 OpenAI 兼容 mock（DSH 把 system 更新包成 user <system-reminder>）
//         不同，必须分别断言。
// ══════════════════════════════════════════════════════════════════════
const MARK_D = `CTX_MARK_D_${STAMP}`
const MARK_D2 = `CTX_MARK_D2_${STAMP}`
const WS5 = createWorkspace('deepseek-in-history', MARK_D)
setConfig(dshHome, WS5, { injectMode: 'system', systemOrder: 100, refreshEnabled: false })
const deepseekPatch = path.join(sandbox, 'mock-deepseek.yml')
writeFileSync(deepseekPatch, `- id: llm-deepseek
  config:
    baseURL: http://127.0.0.1:${port}/anthropic
    apiKeyEnv: MOCK_API_KEY
- id: agent-default-model
  config:
    provider: deepseek-official
    model: deepseek-flash
`)
const systemField = (request) => (typeof request.system === 'string' ? request.system : JSON.stringify(request.system ?? ''))
let dsRun = await runTurn({ workspace: WS5, message: 'DS_TURN_1', patch: deepseekPatch })
let dsReqs = mainRequests(dsRun, 'DS_TURN_1')
assert.ok(dsReqs.length >= 1, 'DS_TURN_1 没有抓到主请求')
let dsReq = dsReqs[0]
dump('deepseek 首轮（顶层 system）', dsReq)
assert.equal(countIn(systemField(dsReq), MARK_D), 1, 'deepseek 首轮：核心应在顶层 system 字段出现恰好一次')
assert.equal(countRole(dsReq, 'user', MARK_D), 0, 'deepseek 首轮：核心不应出现在 user 消息')
assert.ok(!(dsReq.messages ?? []).some((m) => m.role === 'system'), 'deepseek 首轮：历史里不应有 system 消息')
assert.ok(systemField(dsReq).includes('You are an AI agent powered by DeepSeek'), 'deepseek 首轮：基础 system 仍在')
const dsSession = dsRun.sessionId

// 中途改核心 + 改 order：DSH 应发一条历史中的 system 消息（in-history 更新）
writeFileSync(path.join(WS5, 'AGENTS.playbook.md'), readFileSync(path.join(WS5, 'AGENTS.playbook.md'), 'utf8').replace(MARK_D, MARK_D2))
setConfig(dshHome, WS5, { injectMode: 'system', systemOrder: 9000, refreshEnabled: false })
dsRun = await runTurn({ workspace: WS5, sessionId: dsSession, message: 'DS_TURN_2', patch: deepseekPatch })
dsReqs = mainRequests(dsRun, 'DS_TURN_2')
dsReq = dsReqs[0]
dump('deepseek 中途改核心 + order 9000', dsReq)
const dsSystemHistory = (dsReq.messages ?? []).filter((m) => m.role === 'system')
assert.ok(dsSystemHistory.length >= 1, 'deepseek：中途改核心/改 order 应出现历史中的 role=system 更新消息')
const dsUpdateText = dsSystemHistory.map(textOf).join('\n')
assert.ok(dsUpdateText.includes(MARK_D2), 'deepseek：in-history system 消息应包含新核心')
assert.ok(
  /The earlier instructions from agent-team-playbook:instructions@100 no longer apply\.|The following replaces the earlier instructions from agent-team-playbook:instructions@100\./.test(dsUpdateText),
  'deepseek：in-history system 消息应带旧 section 退休/替换说明',
)
assert.equal(countIn(systemField(dsReq), MARK_D), 1, 'deepseek：顶层 system 字段应保留首轮旧核心')
assert.ok(!systemField(dsReq).includes(MARK_D2), 'deepseek：顶层 system 字段不应被中途改动重写')
assert.equal(countRole(dsReq, 'user', MARK_D2), 0, 'deepseek：新核心不应出现在 user 消息')
assert.ok(roleText(dsReq, 'user').includes('DS_TURN_1') && roleText(dsReq, 'user').includes('DS_TURN_2'), 'deepseek：两轮用户正文都在历史里')

// ══════════════════════════════════════════════════════════════════════
server.close()
console.log('✓ E2E 通过：实际上下文结构审计（system/user/off、多轮、中途改配置/改文件、提醒同请求、order/summary/maxBytes、DeepSeek in-history system）')
cleanup()
