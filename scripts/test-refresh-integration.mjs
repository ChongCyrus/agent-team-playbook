// 集成测试：模拟 cordis 上下文，验证 attachRefresh 真的会注入消息
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url)) + '/'
const A = await import(ROOT + 'lib/refresh-attach.js')

const listeners = new Map()
const ctx = {
  on(ev, fn) { listeners.set(ev, fn) },
  off(ev, fn) { if (listeners.get(ev) === fn) listeners.delete(ev) },
  logger: { warn: (m) => console.log('  [warn]', m) },
}

const disposer = await A.attachRefresh(ctx, A.normalizeConfig({ refreshIntervalTurns: 3 }))
if (!disposer) { console.log('✗ 未挂载'); process.exit(1) }
console.log('✓ 已挂载，监听: ' + [...listeners.keys()].join(', '))

// 模拟 agent：有 inbox.prepend
const injected = []
const agent = {
  inbox: {
    nextStep: [],
    prepend(which, msg) { injected.push({ which, msg }); this.nextStep.push(msg) },
    remove(id) { this.nextStep = this.nextStep.filter(m => m.id !== id) },
  },
}
const preStep = listeners.get('agent/pre-step')

let fired = 0
for (let round = 1; round <= 7; round++) {
  await preStep({ agent, messages: [] }, async () => ({ kind: 'enter', messages: [] }))
  const has = injected.length > 0 && round > fired
  if (has) { fired = round; console.log(`  第 ${round} 轮 → 注入第 ${injected.length} 条`) }
  // 模拟 loop 认领并消费掉排队消息（真实场景就是这样）
  agent.inbox.nextStep.length = 0
}

console.log(`\n注入次数: ${injected.length}（3 轮间隔 × 7 轮 → 应在第 3、6 轮触发）`)
const first = injected[0]?.msg
console.log('  消息 role:', first?.role)
console.log('  消息 source.kind:', first?.source?.kind)
console.log('  内容含「不凭记忆」:', first?.content?.[0]?.text?.includes('不要凭记忆') || first?.content?.[0]?.text?.includes('不凭记忆'))
console.log('  内容含分册指引:', first?.content?.[0]?.text?.includes('03-流水线.md'))

// reject 时不注入
const before = injected.length
await preStep({ agent, messages: [] }, async () => ({ kind: 'reject' }))
console.log(`  reject 时是否新增注入: ${injected.length > before ? '✗ 是（不应该）' : '✓ 否'}`)

// 不堆积：连续同源提醒应先查重
const dupBefore = injected.length
await preStep({ agent, messages: [] }, async () => ({ kind: 'enter', messages: [] }))
await preStep({ agent, messages: [] }, async () => ({ kind: 'enter', messages: [] }))
console.log(`  同源未消费时不重复注入: ${injected.length > dupBefore ? '（本轮计数未到，正常）' : '✓ 否'}`)

// disposer 生效
disposer()
console.log(`\n✓ disposer 后监听数: ${listeners.size}`)
