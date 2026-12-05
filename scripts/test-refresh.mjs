// 针对 refresh 模块与接线的独立测试
import assert from 'node:assert'
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const R = await import(ROOT + 'lib/refresh.js')
const A = await import(ROOT + 'lib/refresh-attach.js')
let pass = 0, fail = 0
const t = (name, fn) => { try { fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

t('默认间隔 7', () => assert.equal(A.normalizeConfig({}).interval, 7))
t('默认启用', () => assert.equal(A.normalizeConfig({}).enabled, true))
t('可关', () => assert.equal(A.normalizeConfig({ refreshEnabled: false }).enabled, false))
t('可改间隔', () => assert.equal(A.normalizeConfig({ refreshIntervalTurns: 3 }).interval, 3))
t('非法回落', () => assert.equal(A.normalizeConfig({ refreshIntervalTurns: 0 }).interval, 7))
t('非数字回落', () => assert.equal(A.normalizeConfig({ refreshIntervalTurns: 'x' }).interval, 7))

const agent = {}
t('第 1–6 轮不触发', () => { for (let i = 0; i < 6; i++) assert.equal(R.tick(agent, 7), undefined) })
t('第 7 轮触发', () => assert.deepEqual(R.tick(agent, 7), { count: 7 }))
t('触发后清零', () => assert.equal(R.currentCount(agent), 0))
t('再过 7 轮再触发', () => { for (let i = 0; i < 6; i++) assert.equal(R.tick(agent, 7), undefined); assert.deepEqual(R.tick(agent, 7), { count: 7 }) })
t('reset 清零', () => { R.tick(agent, 7); R.resetCount(agent); assert.equal(R.currentCount(agent), 0) })

const txt = R.buildReminder({ interval: 7, playbookRef: 'auto' })
t('提醒含轮数', () => assert.ok(txt.includes('7 轮')))
t('提醒含"不要凭记忆"', () => assert.ok(txt.includes('不要凭记忆')))
t('提醒含分册指引', () => assert.ok(txt.includes('03-流水线.md') && txt.includes('08-反模式与速查.md')))
t('提醒是 system-reminder 帧', () => assert.ok(txt.startsWith('<system-reminder>') && txt.endsWith('</system-reminder>')))
t('提醒不强制全读', () => assert.ok(txt.includes('只读你当前需要的')))

// attachRefresh：无 ctx.on 时返回 undefined
const r = await A.attachRefresh({}, A.normalizeConfig({}))
t('无 ctx.on 降级', () => assert.equal(r, undefined))
// 开关按「工作区生效值」在回调里判定，因此恒定挂载（支持按工作区改回来）
const r2 = await A.attachRefresh({ on() {} }, A.normalizeConfig({ refreshEnabled: false }), { refreshEnabled: false })
t('禁用时仍挂载（返回 disposer，不提醒）', () => assert.equal(typeof r2, 'function'))

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
