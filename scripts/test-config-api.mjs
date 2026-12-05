// 集成测试：起一个假 http server 验证状态接口的 GET/POST
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const { createStatusHandler } = await import(ROOT + '/lib/index.js')
import http from 'node:http'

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
  if (d.config.specs.length !== 6) throw new Error('specs 数不对')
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

serverW.close()
server.close()
console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
