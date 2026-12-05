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

server.close()
console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
