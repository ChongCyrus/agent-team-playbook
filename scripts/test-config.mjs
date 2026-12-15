// 参数层单元测试：默认值、校验、归一化、偏离计算、YAML 片段、写能力判定
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const S = await import(ROOT + '/lib/config-schema.js')
const C = await import(ROOT + '/lib/config-store.js')
import assert from 'node:assert'

let pass = 0, fail = 0
const t = (name, fn) => { try { fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

// ── 默认值 ───────────────────────────────────────────────────────────
t('8 个参数（含作用范围两个开关）', () => assert.equal(S.PARAM_SPECS.length, 8))
t('refreshEnabled 默认 true', () => assert.equal(S.defaults().refreshEnabled, true))
t('refreshIntervalTurns 默认 7', () => assert.equal(S.defaults().refreshIntervalTurns, 7))
t('injectMode 默认 system（新装/未设置工作区）', () => assert.equal(S.defaults().injectMode, 'system'))
t('systemOrder 默认 100', () => assert.equal(S.defaults().systemOrder, 100))
t('injectContent 默认 core', () => assert.equal(S.defaults().injectContent, 'core'))
t('injectMaxBytes 默认 65536', () => assert.equal(S.defaults().injectMaxBytes, 65536))
t('每个参数都有面向用户的 label/help', () => {
  for (const s of S.PARAM_SPECS) {
    assert.ok(typeof s.label === 'string' && s.label.length > 0, `${s.key} 缺 label`)
    assert.ok(typeof s.help === 'string' && s.help.length > 0, `${s.key} 缺 help`)
  }
})

// ── 校验 ─────────────────────────────────────────────────────────────
t('整数：7 合法', () => assert.deepEqual(S.normalizeOne('refreshIntervalTurns', 7), { ok: true, value: 7 }))
t('整数：字符串 "7" 转数字', () => assert.deepEqual(S.normalizeOne('refreshIntervalTurns', '7'), { ok: true, value: 7 }))
t('整数：0 越界', () => assert.equal(S.normalizeOne('refreshIntervalTurns', 0).ok, false))
t('整数：101 越界', () => assert.equal(S.normalizeOne('refreshIntervalTurns', 101).ok, false))
t('整数：小数拒绝', () => assert.equal(S.normalizeOne('refreshIntervalTurns', 7.5).ok, false))
t('整数：非数字拒绝', () => assert.equal(S.normalizeOne('refreshIntervalTurns', 'abc').ok, false))
t('boolean：非布尔拒绝', () => assert.equal(S.normalizeOne('refreshEnabled', 'yes').ok, false))
t('enum：非法拒绝', () => assert.equal(S.normalizeOne('injectMode', 'bogus').ok, false))
t('enum：合法通过', () => assert.deepEqual(S.normalizeOne('injectMode', 'system'), { ok: true, value: 'system' }))
t('未知参数拒绝', () => assert.equal(S.normalizeOne('nope', 1).ok, false))
t('systemOrder 负值合法', () => assert.deepEqual(S.normalizeOne('systemOrder', -500), { ok: true, value: -500 }))
t('injectMaxBytes 下限', () => assert.equal(S.normalizeOne('injectMaxBytes', 100).ok, false))

// ── 归一化 ───────────────────────────────────────────────────────────
t('空 config → 全默认', () => assert.deepEqual(S.normalizeAll({}).values, S.defaults()))
t('非法项回落默认并记录', () => {
  const r = S.normalizeAll({ refreshIntervalTurns: 999 })
  assert.equal(r.values.refreshIntervalTurns, 7)
  assert.equal(r.invalid.length, 1)
})
t('null config 不崩', () => assert.deepEqual(S.normalizeAll(null).values, S.defaults()))
t('合法项保留', () => assert.equal(S.normalizeAll({ refreshIntervalTurns: 3 }).values.refreshIntervalTurns, 3))

// ── 偏离与片段 ───────────────────────────────────────────────────────
t('全默认 → 无偏离', () => assert.deepEqual(S.deviations(S.defaults()), {}))
t('改一项 → 只记一项', () => assert.deepEqual(S.deviations({ ...S.defaults(), refreshIntervalTurns: 3 }), { refreshIntervalTurns: 3 }))
t('YAML 片段含 entry id', () => assert.ok(C.toYamlSnippet({ ...S.defaults(), refreshIntervalTurns: 3 }).includes('dsh-agent-team-playbook')))
t('YAML 片段只含偏离项', () => {
  const y = C.toYamlSnippet({ ...S.defaults(), refreshIntervalTurns: 3 })
  assert.ok(y.includes('refreshIntervalTurns: 3'))
  assert.ok(!y.includes('injectMode'), '不该出现未改动的项')
})
t('YAML 片段：字符串加引号', () => assert.ok(C.toYamlSnippet({ ...S.defaults(), injectMode: 'user' }).includes("injectMode: 'user'")))
t('YAML 片段：全默认时标注', () => assert.ok(C.toYamlSnippet(S.defaults()).includes('全部为默认值')))

// ── 警告 ─────────────────────────────────────────────────────────────
t('system 模式提示布局迁移（不再要求禁用原生加载器）', () => {
  const w = S.warningsFor({ ...S.defaults(), injectMode: 'system' })
  assert.equal(w.length, 1)
  assert.ok(w[0].includes('AGENTS.playbook.md'))
})
t('非 system 模式无警告', () => assert.deepEqual(S.warningsFor({ ...S.defaults(), injectMode: 'off' }), []))

// ── 写能力判定（无 ctx / 无服务时应只读）─────────────────────────────
t('无 ctx → 不可写', () => assert.equal(C.writeCapability(undefined).writable, false))
t('无 configEditor → 不可写并有原因', () => {
  const r = C.writeCapability({ get: () => undefined })
  assert.equal(r.writable, false)
  assert.ok(r.reason.includes('configEditor'))
})
t('无 loader → 不可写', () => {
  const r = C.writeCapability({ get: (n) => (n === 'configEditor' ? { edit() {} } : undefined) })
  assert.equal(r.writable, false)
})
t('entry 不唯一 → 不可写', () => {
  const ctx = {
    get: (n) => (n === 'configEditor' ? { edit() {}, canWrite: () => true } : undefined),
    loader: { entries: () => [{ options: { id: 'dsh-agent-team-playbook' } }, { options: { id: 'dsh-agent-team-playbook' } }] },
  }
  const r = C.writeCapability(ctx)
  assert.equal(r.writable, false)
  assert.ok(r.reason.includes('唯一'))
})
t('齐全且 canWrite → 可写', () => {
  const ctx = {
    get: (n) => (n === 'configEditor' ? { edit() {}, canWrite: () => true } : undefined),
    loader: { entries: () => [{ options: { id: 'dsh-agent-team-playbook' } }] },
  }
  assert.equal(C.writeCapability(ctx).writable, true)
})
t('canWrite false → 不可写（被更高层覆盖）', () => {
  const ctx = {
    get: (n) => (n === 'configEditor' ? { edit() {}, canWrite: () => false } : undefined),
    loader: { entries: () => [{ options: { id: 'dsh-agent-team-playbook' } }] },
  }
  const r = C.writeCapability(ctx)
  assert.equal(r.writable, false)
  assert.ok(r.reason.includes('覆盖'))
})

// ── viewModel ────────────────────────────────────────────────────────
t('viewModel 结构完整', () => {
  const vm = C.viewModel(undefined, {})
  assert.ok(Array.isArray(vm.specs) && vm.specs.length === 8)
  assert.deepEqual(vm.values, S.defaults())
  assert.equal(vm.writable, false)
  assert.ok(typeof vm.snippet === 'string')
})

// ── 保存：无写能力时应拒绝且不抛错 ───────────────────────────────────
const saveResult = await C.saveValues(undefined, { refreshIntervalTurns: 3 })
t('无写能力时 saveValues 返回 ok:false', () => assert.equal(saveResult.ok, false))

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
