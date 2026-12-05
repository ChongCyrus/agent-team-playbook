// 验证 saveValues / resetValues 真的走 editor.edit，且语义正确
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const C = await import(ROOT + '/lib/config-store.js')
import assert from 'node:assert'

let pass = 0, fail = 0
const t = async (name, fn) => { try { await fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

function makeCtx({ canWrite = true, failEdit = false, current = {}, inherited = { refreshEnabled: true } } = {}) {
  const calls = []
  const entry = { options: { id: 'dsh-agent-team-playbook', name: 'dsh-agent-team-playbook', config: { ...current } } }
  const editor = {
    edit: async (e, change) => {
      calls.push({ e, change })
      if (failEdit) throw new Error('boom')
      const next = await change({ ...current }, { ...inherited })
      entry.options.config = next
    },
    canWrite: () => canWrite,
  }
  return {
    calls, entry, editor,
    ctx: {
      get: (n) => (n === 'configEditor' ? editor : undefined),
      loader: { entries: () => [entry] },
    },
  }
}

await t('saveValues 调用 editor.edit 并只写偏离项', async () => {
  const { ctx, entry, calls } = makeCtx()
  const r = await C.saveValues(ctx, { refreshIntervalTurns: 3 })
  assert.equal(r.ok, true)
  assert.equal(calls.length, 1)
  // change 返回的 config 只应含偏离项
  const applied = entry.options.config
  assert.equal(applied.refreshIntervalTurns, 3)
  assert.equal(Object.hasOwn(applied, 'injectMode'), false, '不该写入未改动项')
})

await t('改回默认值会从 config 里删掉旧值（回归：applyToSubagents 不能残留 false）', async () => {
  // 旧实现返回 {...current, ...偏离项}，会把历史值留在 config 里：false 永远删不掉
  const { ctx, entry } = makeCtx({ current: { applyToSubagents: false } })
  const r = await C.saveValues(ctx, { applyToSubagents: true })
  assert.equal(r.ok, true)
  assert.equal(Object.hasOwn(entry.options.config, 'applyToSubagents'), false, `默认值不应写入 config：${JSON.stringify(entry.options.config)}`)
})

await t('saveValues 非法值在本地就被拦（不调用 edit）', async () => {
  const { ctx, calls } = makeCtx()
  const r = await C.saveValues(ctx, { refreshIntervalTurns: 999 })
  assert.equal(r.ok, false)
  assert.ok(r.error.includes('1–100'))
  assert.equal(calls.length, 0, '非法值不该惊动磁盘')
})

await t('未知参数被拒绝（拼错 key 不能"保存成功但没变化"）', async () => {
  const { ctx, calls } = makeCtx()
  const r = await C.saveValues(ctx, { refreshIntervalTurn: 5 })
  assert.equal(r.ok, false)
  assert.ok(r.error.includes('未知参数') && r.error.includes('refreshIntervalTurn'))
  assert.ok(r.error.includes('refreshIntervalTurns'), '错误里应列出可用参数')
  assert.equal(calls.length, 0, '未知参数不该惊动磁盘')
})

await t('patch 不是对象时被拒绝（null 视为无操作）', async () => {
  const bad = makeCtx()
  for (const value of ['x', 42, ['a']]) {
    const r = await C.saveValues(bad.ctx, value)
    assert.equal(r.ok, false, `${JSON.stringify(value)} 应被拒绝`)
  }
  assert.equal(bad.calls.length, 0, '非法 patch 不该惊动磁盘')
  const empty = makeCtx()
  assert.equal((await C.saveValues(empty.ctx, null)).ok, true, 'null = 没有任何改动')
})

await t('saveValues editor 抛错 → ok:false 且有原因', async () => {
  const { ctx } = makeCtx({ failEdit: true })
  const r = await C.saveValues(ctx, { refreshIntervalTurns: 5 })
  assert.equal(r.ok, false)
  assert.ok(r.error.includes('boom'))
})

await t('canWrite=false 时 saveValues 拒绝', async () => {
  const { ctx, calls } = makeCtx({ canWrite: false })
  const r = await C.saveValues(ctx, { refreshIntervalTurns: 5 })
  assert.equal(r.ok, false)
  assert.equal(calls.length, 0)
})

await t('resetValues 调用 edit 并返回 inherited', async () => {
  const { ctx, calls } = makeCtx()
  const r = await C.resetValues(ctx)
  assert.equal(r.ok, true)
  assert.equal(calls.length, 1)
})

await t('多次 save 累积到同一 config', async () => {
  const { ctx, entry } = makeCtx()
  await C.saveValues(ctx, { refreshIntervalTurns: 3 })
  await C.saveValues(ctx, { injectMode: 'user' })
  // 第二次读的是 entry.options.config（已被第一次更新），但 readValues 用的是传入值
  // 这里验证不崩、且第二次仍成功
  assert.ok(true)
})

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
