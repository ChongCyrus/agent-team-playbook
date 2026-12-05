// 集成测试：起一个假 http server 验证状态接口的 GET/POST
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const { createStatusHandler } = await import(ROOT + '/lib/index.js')
import http from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

let pass = 0, fail = 0
const t = async (name, fn) => { try { await fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

// 假 ctx：无 configEditor（只读）
const ctxReadOnly = { get: () => undefined }
const handler = createStatusHandler({ connection: undefined, ctx: ctxReadOnly, rawConfig: { refreshIntervalTurns: 3 } })

const server = http.createServer((req, res) => { void handler(req, res) })
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const base = `http://127.0.0.1:${port}/api/agent-team-playbook/status`

const req = (path, opts) => fetch(base + path, opts)

await t('GET 无 cwd → 返回 config 视图', async () => {
  const r = await req('')
  const d = await r.json()
  if (!d.config) throw new Error('缺 config 字段')
  if (d.config.specs.length !== 8) throw new Error('specs 数不对')
  if (d.config.values.refreshIntervalTurns !== 3) throw new Error('未反映传入的 config')
  if (d.config.writable !== false) throw new Error('无 configEditor 时应只读')
})

await t('GET 返回 snippet', async () => {
  const d = await (await req('')).json()
  if (!String(d.config.snippet).includes('dsh-agent-team-playbook')) throw new Error('snippet 不对')
})

await t('POST /config 只读时应 400 且带原因', async () => {
  const r = await req('/config', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ patch: { refreshIntervalTurns: 5 } }),
  })
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
  const d = await r.json()
  if (d.ok !== false) throw new Error('应 ok:false')
  if (!String(d.error).includes('configEditor')) throw new Error('错误信息不含 configEditor')
})

await t('POST /config 非法 JSON → 400', async () => {
  const r = await req('/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' })
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
})

await t('POST 到未知路径 → 404', async () => {
  const r = await req('/nope', { method: 'POST', body: '{}' })
  if (r.status !== 404) throw new Error(`期望 404，实际 ${r.status}`)
})

await t('PUT → 405', async () => {
  const r = await req('', { method: 'PUT' })
  if (r.status !== 405) throw new Error(`期望 405，实际 ${r.status}`)
})

await t('超大 body → 400（16KiB 上限）', async () => {
  const r = await req('/config', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ patch: { x: 'a'.repeat(20000) } }),
  })
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
})

// ── 可写主机：真实写入路径（含未知参数拦截）────────────────────────
const edits = []
const entry = { options: { id: 'dsh-agent-team-playbook', name: 'dsh-agent-team-playbook', config: {} } }
const ctxWritable = {
  get: (name) => name === 'configEditor'
    ? {
        canWrite: () => true,
        edit: async (row, change) => {
          const next = change(row.options.config ?? {}, {})
          edits.push(next)
          row.options.config = next
        },
      }
    : undefined,
  loader: { entries: () => [entry] },
}
const handlerW = createStatusHandler({ connection: undefined, ctx: ctxWritable, rawConfig: {} })
const serverW = http.createServer((req, res) => { void handlerW(req, res) })
await new Promise((r) => serverW.listen(0, '127.0.0.1', r))
const baseW = `http://127.0.0.1:${serverW.address().port}/api/agent-team-playbook/status/config`
const post = (payload) => fetch(baseW, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(payload),
})

await t('POST /config 合法参数 → 200 且真的写盘', async () => {
  const r = await post({ patch: { refreshIntervalTurns: 4 } })
  if (r.status !== 200) throw new Error(`期望 200，实际 ${r.status}`)
  const d = await r.json()
  if (d.ok !== true) throw new Error('应 ok:true')
  if (edits.length !== 1) throw new Error(`editor.edit 调用 ${edits.length} 次`)
  if (edits[0].refreshIntervalTurns !== 4) throw new Error('写入值不对')
})

await t('POST /config 未知参数 → 400 且不写盘', async () => {
  const before = edits.length
  const r = await post({ patch: { refreshIntervalTurn: 5 } })
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
  const d = await r.json()
  if (d.ok !== false) throw new Error('应 ok:false')
  if (!String(d.error).includes('未知参数')) throw new Error(`错误信息不含"未知参数"：${d.error}`)
  if (edits.length !== before) throw new Error('未知参数仍调用了 editor.edit')
})

await t('POST /config patch 非对象 → 400', async () => {
  const r = await post({ patch: 'nope' })
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
})

await t('POST /config reset → 200', async () => {
  const r = await post({ reset: true })
  if (r.status !== 200) throw new Error(`期望 200，实际 ${r.status}`)
  const d = await r.json()
  if (d.ok !== true) throw new Error('应 ok:true')
})

// ── 边界/对抗输入 ───────────────────────────────────────────────────────
const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-api-'))
const baseWStatus = baseW.replace(/\/config$/, '')
process.env.ATP_WORKSPACE_CONFIG = path.join(sandbox, 'ws-config.json')
const aFile = path.join(sandbox, 'a-file.txt')
writeFileSync(aFile, 'x')
const installedDir = path.join(sandbox, 'installed')
mkdirSync(path.join(installedDir, 'docs', 'workflow', 'rules'), { recursive: true })
writeFileSync(path.join(installedDir, 'docs', 'workflow', 'rules', '01-总纲细则.md'), '# 01 · 总纲细则\n')
const plainDir = path.join(sandbox, 'plain')
mkdirSync(plainDir, { recursive: true })

await t('GET 已安装工作区（按内容特征识别）→ installed true', async () => {
  const r = await fetch(`${base}?cwd=${encodeURIComponent(installedDir)}`)
  const d = await r.json()
  if (d.installed !== true) throw new Error(`应判定已安装：${JSON.stringify(d)}`)
})

await t('按工作区保存参数：POST 带 cwd → scope=workspace，GET 读到覆盖值', async () => {
  const r = await fetch(baseW, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cwd: installedDir, patch: { refreshIntervalTurns: 3, applyToTeam: false } }),
  })
  const d = await r.json()
  if (d.ok !== true || d.scope !== 'workspace') throw new Error(`应保存到工作区：${JSON.stringify(d)}`)
  const g = await (await fetch(`${baseWStatus}?cwd=${encodeURIComponent(installedDir)}`)).json()
  if (g.config.values.refreshIntervalTurns !== 3) throw new Error(`GET 应读到覆盖值：${JSON.stringify(g.config.values)}`)
  if (g.config.scope?.hasOverride !== true) throw new Error('scope.hasOverride 应为 true')
  const plain = await (await fetch(`${baseWStatus}?cwd=${encodeURIComponent(plainDir)}`)).json()
  if (plain.config.values.refreshIntervalTurns === 3) throw new Error('其它工作区不应受影响（参数必须按工作区独立）')
})

await t('恢复默认（工作区）：清除覆盖，回到全局值', async () => {
  const r = await fetch(baseW, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cwd: installedDir, reset: true }),
  })
  const d = await r.json()
  if (d.ok !== true || d.cleared !== true) throw new Error(`应清除工作区覆盖：${JSON.stringify(d)}`)
  const g = await (await fetch(`${baseWStatus}?cwd=${encodeURIComponent(installedDir)}`)).json()
  if (g.config.scope?.hasOverride === true) throw new Error('清除后不应再有覆盖')
})

await t('GET 未装规程的普通目录 → installed false（不误判）', async () => {
  const r = await fetch(`${baseWStatus}?cwd=${encodeURIComponent(plainDir)}`)
  const d = await r.json()
  if (d.installed !== false) throw new Error(`不应判定已安装：${JSON.stringify(d)}`)
})

await t('GET cwd 指向文件（不是目录）→ 400 且说明原因', async () => {
  const r = await fetch(`${base}?cwd=${encodeURIComponent(aFile)}`)
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
  const d = await r.json()
  if (!String(d.error).includes('目录')) throw new Error(`原因应提到目录：${d.error}`)
})

await t('POST reset 非布尔 → 400（不静默当 no-op）', async () => {
  const r = await post({ reset: 'true' })
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
})

await t('POST 数组 body → 400', async () => {
  const r = await fetch(baseW, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '[]' })
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
})

await t('POST __proto__ 参数被拒绝（不会污染）', async () => {
  // 用原始 JSON 文本：JS 字面量里的 __proto__ 只会改原型、不会成为自有属性，测不出问题
  const r = await fetch(baseW, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"patch":{"__proto__":{"polluted":true}}}' })
  if (r.status !== 400) throw new Error(`期望 400，实际 ${r.status}`)
  const d = await r.json()
  if (!String(d.error).includes('未知参数')) throw new Error(`应提示未知参数：${d.error}`)
  if (({}).polluted !== undefined) throw new Error('原型被污染')
})

rmSync(sandbox, { recursive: true, force: true })
serverW.close()
server.close()
console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
