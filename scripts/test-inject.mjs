// inject 层单元测试：配置归一化、截断、内容读取、帧格式
import { fileURLToPath } from 'node:url'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const I = await import(ROOT + 'lib/inject.js')
import assert from 'node:assert'

let pass = 0, fail = 0
const t = (name, fn) => { try { fn(); console.log('  ✓', name); pass++ } catch (e) { console.log('  ✗', name, '-', e.message); fail++ } }

// ── 配置 ─────────────────────────────────────────────────────────────
t('默认 system（新装/未设置工作区）', () => assert.equal(I.normalizeInjectConfig({}).mode, 'system'))
t('可选 system', () => assert.equal(I.normalizeInjectConfig({ injectMode: 'system' }).mode, 'system'))
t('可选 user', () => assert.equal(I.normalizeInjectConfig({ injectMode: 'user' }).mode, 'user'))
t('非法 mode 回落 system', () => assert.equal(I.normalizeInjectConfig({ injectMode: 'bogus' }).mode, 'system'))
t('默认 order=100（persona 之后、策略之前）', () => assert.equal(I.normalizeInjectConfig({}).order, 100))
t('order 可自定义（前置）', () => assert.equal(I.normalizeInjectConfig({ systemOrder: -500 }).order, -500))
t('order 可自定义（后置）', () => assert.equal(I.normalizeInjectConfig({ systemOrder: 9000 }).order, 9000))
t('非法 order 回落 100', () => assert.equal(I.normalizeInjectConfig({ systemOrder: NaN }).order, 100))
t('默认内容为 core 全文', () => assert.equal(I.normalizeInjectConfig({}).content, 'core'))
t('可改为 summary', () => assert.equal(I.normalizeInjectConfig({ injectContent: 'summary' }).content, 'summary'))
t('非法 content 回落 core', () => assert.equal(I.normalizeInjectConfig({ injectContent: 'x' }).content, 'core'))
t('默认上限 64KiB', () => assert.equal(I.normalizeInjectConfig({}).maxBytes, 65536))
t('上限可调', () => assert.equal(I.normalizeInjectConfig({ injectMaxBytes: 2000 }).maxBytes, 2000))

// ── order 提示常量（与内置 SECTION_ORDERS 语义对齐）──────────────────
t('ORDER_HINTS.PERSONA_PREFIX = 0', () => assert.equal(I.ORDER_HINTS.PERSONA_PREFIX, 0))
t('ORDER_HINTS.AFTER_PERSONA = 100（= 默认 order）', () => assert.equal(I.ORDER_HINTS.AFTER_PERSONA, I.DEFAULT_SYSTEM_ORDER))
t('ORDER_HINTS 覆盖 harness(负) 与工具(正)', () => assert.ok(I.ORDER_HINTS.HARNESS_IDENTITY < 0 && I.ORDER_HINTS.TOOL_BASH > 0))

// ── 截断 ─────────────────────────────────────────────────────────────
const long = 'a'.repeat(1000)
t('未超限不截断', () => assert.equal(I.truncateToBytes(long, 2000), long))
t('超限会截断', () => assert.ok(I.truncateToBytes(long, 100).length < 1000))
t('截断后带提示', () => assert.ok(I.truncateToBytes(long, 100).includes('已截断')))
t('截断不切坏多字节字符', () => {
  const zh = '规'.repeat(500)
  const out = I.truncateToBytes(zh, 100)
  assert.ok(!out.includes('\uFFFD'), '出现替换字符说明切坏了')
  assert.ok(Buffer.byteLength(out, 'utf8') <= 140)
})

// ── 内容读取 ─────────────────────────────────────────────────────────
const playbook = ROOT + 'playbook'
const core = I.loadInstructionText(playbook, 'core', 65536)
t('core 读到全文', () => assert.ok(core.length > 1000 && core.includes('事件')))
t('summary 读到摘要', () => assert.ok(I.loadInstructionText(playbook, 'summary', 65536).includes('摘要')))
t('summary 列出分册', () => assert.ok(I.loadInstructionText(playbook, 'summary', 65536).includes('03-流水线.md')))
t('目录不存在时返回空串', () => assert.equal(I.loadInstructionText('/nonexistent-xyz', 'core', 1000), ''))
t('maxBytes 生效', () => assert.ok(Buffer.byteLength(I.loadInstructionText(playbook, 'core', 200), 'utf8') < 400))

// ── 帧格式 ───────────────────────────────────────────────────────────
const userFrame = I.frameInstruction('正文', '核心', 'user')
t('user 帧以 system-reminder 开头结尾', () => assert.ok(userFrame.startsWith('<system-reminder>') && userFrame.endsWith('</system-reminder>')))
t('user 帧含正文', () => assert.ok(userFrame.includes('正文')))
t('user 帧声明优先级语义', () => assert.ok(userFrame.includes('更具体的要求优先')))
t('user 帧不冒充 system 级指令', () => assert.ok(!userFrame.includes('系统级')))
const systemFrame = I.frameInstruction('正文', '核心', 'system')
t('system 帧不带 user 侧 system-reminder 标签', () => assert.ok(!systemFrame.startsWith('<system-reminder>')))
t('system 帧声明系统级常驻指令', () => assert.ok(systemFrame.includes('系统级') && systemFrame.includes('系统提示词的一部分')))
t('system 帧保留冲突顺序（用户/开发者直接指令优先）', () => assert.ok(systemFrame.includes('用户/开发者的直接指令优先')))
t('system 帧含正文', () => assert.ok(systemFrame.includes('正文')))
t('空内容返回空串（不注入空帧）', () => assert.equal(I.frameInstruction('', 'x', 'system'), ''))

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
