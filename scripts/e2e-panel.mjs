#!/usr/bin/env node
/**
 * 真实 Web 面板端到端：隔离 DSH_HOME + 真实 `dsh web` + 面板 HTTP API（前端 ConfigSection 调用的同一组接口）。
 *
 * 覆盖：读取面板状态 → 保存工作区参数（interval=9）→ 切 system（自动布局改名）→ 读取生效值 →
 * 恢复默认（自动还原 AGENTS.md）→ 切回 off；同时校验服务端提供的面板资源包含关键按钮文案、不含“全局”。
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.HOME ?? ''
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-e2e-panel-'))
const dshHome = path.join(sandbox, 'home')
const workspace = path.join(sandbox, 'ws')
const readdirSyncAll = (dir) => { try { return readdirSync(dir) } catch { return [] } }
const cleanup = () => { if (process.env.ATP_E2E_KEEP === '1') { console.error(`(保留现场：${sandbox})`); return } rmSync(sandbox, { recursive: true, force: true }) }
const fail = (message) => { console.error(`✗ E2E 失败：${message}`); cleanup(); process.exit(1) }

const seed = process.env.ATP_E2E_SEED_PROFILE || path.join(HOME, '.dsh', 'profiles', 'web')
if (!existsSync(seed)) fail(`找不到 web profile 模板：${seed}`)
mkdirSync(path.join(dshHome, 'profiles'), { recursive: true })
cpSync(seed, path.join(dshHome, 'profiles', 'web'), { recursive: true })

const pack = spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', sandbox], { cwd: ROOT, encoding: 'utf8' })
if (pack.status !== 0) fail(`npm pack 失败：${pack.stderr}`)
const tarball = path.join(sandbox, pack.stdout.trim().split('\n').pop())
const installed = spawnSync('dsh', ['plugin', '--profile', 'web', 'add', `file:${tarball}`], { cwd: sandbox, encoding: 'utf8', env: { ...process.env, DSH_HOME: dshHome } })
if (installed.status !== 0) fail(`安装插件失败：${installed.stderr || installed.stdout}`)

mkdirSync(workspace, { recursive: true })
cpSync(path.join(ROOT, 'playbook'), workspace, { recursive: true })

const port = 30000 + Math.floor(Math.random() * 20000)
const child = spawn('dsh', ['--profile', 'web', '--host', '127.0.0.1', '--port', String(port), '--no-open'], {
  env: { ...process.env, DSH_HOME: dshHome },
  cwd: sandbox,
})
let log = ''
child.stdout.on('data', (chunk) => { log += chunk })
child.stderr.on('data', (chunk) => { log += chunk })
const waitFor = async (test, timeoutMs = 60000) => {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (test()) return
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error(`等待超时；日志：${log.slice(-800)}`)
}
try {
  await waitFor(() => /token=[A-Za-z0-9_-]{10,}/.test(log))
  const token = log.match(/token=([A-Za-z0-9_-]+)/)?.[1]
  const origin = `http://127.0.0.1:${port}`
  const login = await fetch(`${origin}/?token=${token}`, { redirect: 'manual' })
  const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]
  if (cookie === '') fail(`登录没有拿到 cookie（HTTP ${login.status}）`)
  const api = `${origin}/api/agent-team-playbook/status?cwd=${encodeURIComponent(workspace)}`
  const auth = { headers: { cookie } }
  const readJson = async (response) => { const body = await response.json(); if (!response.ok || body?.ok !== true) fail(`接口失败：HTTP ${response.status} ${JSON.stringify(body)}`); return body }

  // 1) 面板初始状态
  const status0 = await readJson(await fetch(api, auth))
  if (status0.config?.specs?.length !== 8) fail(`面板参数数量异常：${status0.config?.specs?.length}`)
  if (status0.installed !== true) fail('面板没有识别到规程已安装')
  if (status0.config?.layout?.active === true) fail('初始状态不应启用 system 布局')

  // 2) 保存工作区参数（前端「保存并生效」按钮的请求）
  const save = await readJson(await fetch(`${origin}/api/agent-team-playbook/status/config`, {
    ...auth,
    method: 'POST',
    headers: { ...auth.headers, 'content-type': 'application/json' },
    body: JSON.stringify({ cwd: workspace, scope: 'workspace', patch: { refreshIntervalTurns: 9 } }),
  }))
  if (save.values?.refreshIntervalTurns !== 9) fail(`保存后 interval 不是 9：${save.values?.refreshIntervalTurns}`)
  if (save.layout?.enabled === true) fail('只改 interval 不应触发 system 布局')

  // 3) 切到 system（自动改名 + 布局）
  const on = await readJson(await fetch(`${origin}/api/agent-team-playbook/status/config`, {
    ...auth,
    method: 'POST',
    headers: { ...auth.headers, 'content-type': 'application/json' },
    body: JSON.stringify({ cwd: workspace, scope: 'workspace', patch: { injectMode: 'system' } }),
  }))
  if (on.layout?.enabled !== true) fail(`切 system 后没有自动启用布局：${JSON.stringify(on.layout)}`)
  if (existsSync(path.join(workspace, 'AGENTS.md'))) fail('布局启用后 AGENTS.md 应该已改名')
  if (!existsSync(path.join(workspace, 'AGENTS.playbook.md'))) fail('布局启用后缺少 AGENTS.playbook.md')
  const status1 = await readJson(await fetch(api, auth))
  if (status1.config?.values?.refreshIntervalTurns !== 9) fail('布局切换后 interval 丢了')
  if (status1.config?.values?.injectMode !== 'system') fail('布局切换后 injectMode 不是 system')
  if (status1.config?.layout?.active !== true) fail('状态接口没有报告布局已启用')

  // 4) 恢复默认（前端「恢复默认」按钮）：自动还原 AGENTS.md
  const reset = await readJson(await fetch(`${origin}/api/agent-team-playbook/status/config`, {
    ...auth,
    method: 'POST',
    headers: { ...auth.headers, 'content-type': 'application/json' },
    body: JSON.stringify({ cwd: workspace, scope: 'workspace', reset: true }),
  }))
  if (reset.layout?.restored !== true) fail(`恢复默认后没有还原布局：${JSON.stringify(reset.layout)}`)
  if (!existsSync(path.join(workspace, 'AGENTS.md'))) fail('恢复默认后 AGENTS.md 没有还原')
  const status2 = await readJson(await fetch(api, auth))
  if (status2.config?.values?.injectMode === 'system') fail('恢复默认后 injectMode 仍是 system')

  // 5) 模式切换冲突：目标核心名存在 → 409；备份处理后成功切换
  writeFileSync(path.join(workspace, 'AGENTS.playbook.md'), '# 用户自己的 playbook 文件\n')
  const conflictResponse = await fetch(`${origin}/api/agent-team-playbook/status/config`, {
    ...auth,
    method: 'POST',
    headers: { ...auth.headers, 'content-type': 'application/json' },
    body: JSON.stringify({ cwd: workspace, scope: 'workspace', patch: { injectMode: 'system' } }),
  })
  const conflictBody = await conflictResponse.json()
  if (conflictResponse.status !== 409 || conflictBody?.code !== 'layout-conflict') fail(`切换冲突没有返回 409：HTTP ${conflictResponse.status} ${JSON.stringify(conflictBody)}`)
  if (conflictBody?.conflict?.rel !== 'AGENTS.playbook.md') fail(`冲突文件不对：${JSON.stringify(conflictBody.conflict)}`)
  const resolved = await readJson(await fetch(`${origin}/api/agent-team-playbook/status/config`, {
    ...auth,
    method: 'POST',
    headers: { ...auth.headers, 'content-type': 'application/json' },
    body: JSON.stringify({ cwd: workspace, scope: 'workspace', patch: { injectMode: 'system' }, layoutResolution: { action: 'backup' } }),
  }))
  if (resolved.values?.injectMode !== 'system') fail('解决冲突后模式没有切到 system')
  if (!existsSync(path.join(workspace, 'AGENTS.playbook.md'))) fail('冲突处理后缺少布局核心')
  if (!readdirSyncAll(workspace).some((name) => name.startsWith('AGENTS.playbook.md.bak-'))) fail('备份没有生成 .bak- 文件')

  // 6) 服务端面板资源：关键按钮文案存在、不含“全局”
  const page = await (await fetch(`${origin}/?token=${token}`, auth)).text()
  const rev = page.match(/rev=([a-f0-9]+)/)?.[1]
  const bundleUrl = `/plugins/dsh-agent-team-playbook/client.js${rev === undefined ? '' : `&rev=${rev}`}`
  const bundleResponse = await fetch(new URL(bundleUrl, origin), auth)
  let bundle = await bundleResponse.text()
  if (!bundleResponse.ok || bundle.length === 0) {
    // 组合加载的 URL 可能不单独提供；退回读取隔离 profile 里实际安装的那份（同一构建产物）
    bundle = readFileSync(path.join(dshHome, 'profiles/web/node_modules/dsh-agent-team-playbook/client.js'), 'utf8')
  }
  for (const label of ['保存并生效', '清除本工作区覆盖', '已启用 system 布局']) {
    if (!bundle.includes(label)) fail(`面板资源缺少文案：${label}（url=${bundleUrl}，len=${bundle.length}，头=${bundle.slice(0, 120)}）`)
  }
  if (bundle.includes('全局')) fail('面板资源仍然包含「全局」字样')

  console.log('✓ E2E 通过：面板 API（保存参数 / 切 system 自动改名 / 恢复默认自动还原 / 状态读取）+ 面板资源文案')
  child.kill('SIGTERM')
  cleanup()
} catch (error) {
  child.kill('SIGTERM')
  fail(error?.message ?? String(error))
}
