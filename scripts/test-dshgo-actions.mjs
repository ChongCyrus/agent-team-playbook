// dsh-go 原生界面契约回归：
//   ① 三个面板的 view 都能渲染（视图 JSON 结构合法、没有 undefined 字段）；
//   ② 视图里出现的每个 action 都真的注册了（拼错 action id 时 App 会静默忽略，用户点了没反应）；
//   ③ 反过来，注册了却没被任何视图用到的 action 也要报出来（死代码/改名残留）；
//   ④ 每个 action 执行完都必须带 toast（或 open/command 这类可见结果）——不能静默；
//   ⑤ 可写 / 只读两种主机下，保存与恢复默认都要给出可读的结果提示。
import assert from 'node:assert'
import { mkdtempSync, rmSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const D = await import(pathToFileURL(path.join(ROOT, 'lib/dshgo.js')).href)
const W = await import(pathToFileURL(path.join(ROOT, 'lib/workspace-config.js')).href)

let pass = 0
let fail = 0
const t = async (name, fn) => {
  try {
    await fn()
    console.log('  ✓', name)
    pass++
  } catch (error) {
    console.log('  ✗', name, '-', error?.message ?? error)
    fail++
  }
}

const ENTRY_ID = 'dsh-agent-team-playbook'

/** 造一个够用的 cordis 上下文：工作区在 dir，可选可写配置。 */
function makeCtx({ dir, writable = false, noWorkspace = false, loaderEntries } = {}) {
  const panels = new Map()
  const effects = []
  const edits = []
  const ctx = {
    dshGo: {
      on: (name, fn) => effects.push({ name, fn }),
      panel: (id, def) => panels.set(id, def),
    },
    get: (name) => {
      if (name === 'agents') return { get: (id) => (id === 's1' ? { session: 'sess-1' } : undefined) }
      if (name === 'workingDirectory') return { get: (id) => (!noWorkspace && id === 'sess-1' ? dir : undefined) }
      if (name === 'configEditor' && writable) {
        return {
          canWrite: () => true,
          edit: async (entry, change) => {
            edits.push({ entry, next: change(entry.options?.config ?? {}, {}) })
          },
        }
      }
      return undefined
    },
  }
  if (writable) {
    ctx.loader = { entries: () => [{ options: { id: ENTRY_ID, config: {} } }] }
  } else if (loaderEntries !== undefined) {
    ctx.loader = { entries: () => loaderEntries }
  }
  return { ctx, panels, effects, edits }
}

/** 视图里所有 { action: '…' } 引用。 */
function actionIds(node, out = new Set()) {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const item of node) actionIds(item, out)
    return out
  }
  // v2 form 用 submit 引用动作（与 action 等价），也要算"被用到"
  if (typeof node.action === 'string') out.add(node.action)
  if (typeof node.submit === 'string') out.add(node.submit)
  for (const value of Object.values(node)) actionIds(value, out)
  return out
}

/** 结果统一成数组，检查每段都带可见反馈。 */
const flatten = (result) => (Array.isArray(result) ? result : [result]).filter(Boolean)

function assertVisible(label, result) {
  const parts = flatten(result)
  assert.ok(parts.length > 0, `${label} 返回空结果，点了不会有任何反应`)
  const visible = parts.some(
    (part) =>
      typeof part?.toast === 'string' && part.toast.length > 0
      || typeof part?.open === 'string'
      || typeof part?.command?.name === 'string'
      || part?.refresh === true
      || typeof part?.copy === 'string',
  )
  assert.ok(visible, `${label} 没有 toast / open / command / refresh / copy，用户点了会以为没反应`)
  const silent = parts.filter((part) => typeof part?.toast !== 'string' || part.toast.length === 0)
  assert.equal(silent.length, 0, `${label} 有一段结果没有 toast：${JSON.stringify(silent)}`)
}

const sandbox = mkdtempSync(path.join(tmpdir(), 'atp-dshgo-'))
process.env.ATP_WORKSPACE_CONFIG = path.join(sandbox, 'workspace-config.json')
mkdirSync(path.join(sandbox, 'work'), { recursive: true })

try {
  console.log('\n【1】面板与动作注册')
  const { ctx, panels, effects } = makeCtx({ dir: path.join(sandbox, 'work') })
  D.attachDshGo(ctx, { playbookDir: ROOT, rawConfig: {} })

  await t('注册了胶囊动作 open-playbook', () => {
    assert.ok(effects.some((e) => e.name === 'open-playbook'), '没有注册 open-playbook 胶囊动作')
    const result = effects.find((e) => e.name === 'open-playbook').fn({})
    assert.equal(result?.open, 'panel:playbook')
  })
  await t('注册了 3 个面板：playbook / conflicts / settings', () => {
    assert.deepEqual([...panels.keys()].sort(), ['conflicts', 'playbook', 'settings'])
  })
  await t('每个面板都能渲染中文与英文视图', () => {
    for (const [id, def] of panels) {
      for (const locale of ['zh-CN', 'en-US']) {
        const view = def.view({ sessionId: 's1' }, { locale })
        assert.ok(view && typeof view === 'object', `${id} 的视图是空的`)
        assert.ok(Array.isArray(view.children) && view.children.length > 0, `${id}/${locale} 视图没有子元素`)
        assert.ok(typeof view.title === 'string' && view.title.length > 0, `${id}/${locale} 缺标题`)
        assert.ok(JSON.stringify(view).length < 32 * 1024, `${id}/${locale} 视图超过 32 KiB`)
        const actionCount = JSON.stringify(view).match(/"action":/g)?.length ?? 0
        assert.ok(actionCount <= 32, `${id}/${locale} 动作数超过 32`)
      }
    }
  })
  await t('视图里引用的 action 都注册了（拼错会被 App 静默忽略）', () => {
    for (const [id, def] of panels) {
      const used = actionIds(def.view({ sessionId: 's1' }, { locale: 'zh-CN' }))
      for (const action of used) {
        assert.ok(typeof def.actions?.[action] === 'function', `面板 ${id} 的视图引用了不存在的 action「${action}」`)
      }
    }
  })
  await t('注册的 action 都被视图用到（没有死按钮代码）', () => {
    for (const [id, def] of panels) {
      const used = new Set()
      for (const locale of ['zh-CN', 'en-US']) actionIds(def.view({ sessionId: 's1' }, { locale }), used)
      const declared = Object.keys(def.actions ?? {})
      // 冲突处理 action 只在存在待处理冲突时出现在视图里（动态）
      const dead = declared.filter((action) => !used.has(action) && !action.startsWith('layout'))
      assert.deepEqual(dead, [], `面板 ${id} 注册了但视图里没用到的 action：${dead.join(', ')}`)
    }
  })

  console.log('\n【2】每个 action 都必须给可见反馈（只读主机）')
  for (const [id, def] of panels) {
    for (const action of Object.keys(def.actions ?? {})) {
      await t(`${id}.${action}`, async () => {
        const result = await def.actions[action]({ sessionId: 's1' }, { locale: 'zh-CN' })
        assertVisible(`${id}.${action}`, result)
      })
    }
  }

  console.log('\n【3】参数保存（只作用于本工作区）')
  const workspace = makeCtx({ dir: path.join(sandbox, 'work') })
  D.attachDshGo(workspace.ctx, { playbookDir: ROOT, rawConfig: {} })
  const settings = () => workspace.panels.get('settings')
  const workDir = path.join(sandbox, 'work')

  await t('settings.data 推送工作区可配置的 8 项（含位置，不含保存目标）', () => {
    const emitted = []
    const def = settings()
    assert.equal(typeof def.data, 'function', 'settings 面板必须有 data（v2 表单按 bind 取 data）')
    const stop = def.data({ sessionId: 's1' }, (value) => emitted.push(value))
    assert.ok(emitted.length > 0, 'data 应至少推送一次')
    const first = emitted[0]
    for (const key of ['refreshEnabled', 'refreshIntervalTurns', 'injectMode', 'systemOrder', 'injectContent', 'injectMaxBytes', 'applyToSubagents', 'applyToTeam']) {
      assert.ok(Object.hasOwn(first, key), `data 缺少 ${key}（对应控件会显示默认/空白）`)
    }
    assert.equal(Object.hasOwn(first, 'saveTarget'), false, '没有保存目标选项')
    assert.equal(typeof first.systemOrder, 'string')
    assert.equal(typeof first.injectMode, 'string')
    assert.equal(typeof first.injectContent, 'string')
    assert.equal(typeof first.refreshIntervalTurns, 'number')
    assert.equal(typeof first.injectMaxBytes, 'number')
    assert.equal(typeof stop, 'function', 'data 应返回 cleanup')
    stop()
  })

  await t('settings.view 不含「全局」，但保留 system 位置控件', () => {
    for (const locale of ['zh-CN', 'en-US']) {
      const json = JSON.stringify(settings().view({ sessionId: 's1' }, { locale }))
      assert.ok(!json.includes('全局'), `中文视图不应出现全局：${json.slice(0, 300)}`)
      assert.ok(!/global/i.test(json), `英文视图不应出现 global：${json.slice(0, 300)}`)
      assert.ok(!json.includes('保存到'), '不应有保存目标选择')
      assert.ok(json.includes('已保存的生效值') || json.includes('Saved effective values'), '摘要应标明是已保存值（保存后更新）')
      assert.ok(json.includes('system 内位置') || json.includes('Position (system)'), '应保留位置控件')
    }
  })

  await t('save 默认保存到当前工作区（写覆盖、立即生效）', async () => {
    const result = await settings().actions.save({ sessionId: 's1' }, { locale: 'zh-CN', data: { refreshIntervalTurns: 5 } })
    assertVisible('settings.save', result)
    assert.equal(result.toast, '已保存到本工作区（立即生效）')
    assert.equal(result.refresh, true, 'must return refresh:true (App only understands boolean)')
    assert.equal(result.patch?.refreshIntervalTurns, 5, 'action should patch the form data with new values')
    const view = JSON.stringify(settings().view({ sessionId: 's1' }, { locale: 'zh-CN' }))
    assert.ok(view.includes('5'), '保存后视图应显示新的工作区生效值')
    assert.ok(view.includes('清除本工作区覆盖'), '有覆盖时按钮文案应变成清除覆盖')
    const info = W.resolveWorkspaceConfig(workDir, {})
    assert.equal(info.hasOverride, true, '应写入工作区覆盖')
    assert.equal(info.values.refreshIntervalTurns, 5)
  })

  await t('save 过滤非参数字段；systemOrder 可保存并生效', async () => {
    const result = await settings().actions.save({ sessionId: 's1' }, {
      locale: 'zh-CN',
      data: { refreshIntervalTurns: 6, systemOrder: 600, _form: { touched: true }, unknownKey: 1 },
    })
    assertVisible('settings.save(过滤)', result)
    const info = W.resolveWorkspaceConfig(workDir, {})
    assert.equal(info.values.refreshIntervalTurns, 6)
    assert.equal(info.values.systemOrder, 600, 'systemOrder 应按工作区保存生效')
    const raw = JSON.parse(readFileSync(process.env.ATP_WORKSPACE_CONFIG, 'utf8'))
    const stored = raw.workspaces[workDir].values
    assert.equal(Object.hasOwn(stored, '_form'), false)
    assert.equal(Object.hasOwn(stored, 'unknownKey'), false)
    assert.equal(stored.systemOrder, 600)
  })

  await t('save 兼容 form 的多种数据形态（含真机 event.value.values）', async () => {
    const def = settings()
    const events = [
      { data: { refreshIntervalTurns: 9 } },
      { data: { 'data.refreshIntervalTurns': 9 } },
      { data: { data: { refreshIntervalTurns: 9 } } },
      { value: { values: { 'data.refreshIntervalTurns': 9 } } }, // 真机 v2 form 的实际形态
    ]
    for (const event of events) {
      const result = await def.actions.save({ sessionId: 's1' }, { locale: 'zh-CN', ...event })
      assertVisible('settings.save(form 数据)', result)
      assert.equal(W.resolveWorkspaceConfig(workDir, {}).values.refreshIntervalTurns, 9, `形态 ${JSON.stringify(event)} 应写入`)
    }
  })

  await t('save 非法值：直接提示失败，不写覆盖', async () => {
    const before = W.resolveWorkspaceConfig(workDir, {}).values.refreshIntervalTurns
    const result = await settings().actions.save({ sessionId: 's1' }, { locale: 'zh-CN', data: { refreshIntervalTurns: 999 } })
    assertVisible('settings.save(非法)', result)
    assert.ok(result.toast.includes('保存失败'), `应提示失败：${result.toast}`)
    assert.equal(W.resolveWorkspaceConfig(workDir, {}).values.refreshIntervalTurns, before)
  })

  await t('reset：有工作区覆盖时清除覆盖（恢复默认值）', async () => {
    const result = await settings().actions.reset({ sessionId: 's1' }, { locale: 'zh-CN' })
    assertVisible('settings.reset', result)
    assert.equal(result.toast, '已清除本工作区覆盖，恢复默认值')
    assert.equal(result.refresh, true)
    assert.equal(W.resolveWorkspaceConfig(workDir, {}).hasOverride, false)
  })

  await t('reset：没有覆盖时提示当前已是默认值（不写任何东西）', async () => {
    const result = await settings().actions.reset({ sessionId: 's1' }, { locale: 'zh-CN' })
    assertVisible('settings.reset(默认)', result)
    assert.equal(result.toast, '当前已是默认值')
    assert.equal(result.refresh, true)
  })

  await t('没有工作区：只读说明、保存/恢复都明确报"没有工作区"（不写全局）', async () => {
    const plain = makeCtx({ dir: path.join(sandbox, 'nope'), noWorkspace: true })
    D.attachDshGo(plain.ctx, { playbookDir: ROOT, rawConfig: {} })
    const def = plain.panels.get('settings')
    const zh = JSON.stringify(def.view({ sessionId: 's1' }, { locale: 'zh-CN' }))
    assert.ok(!zh.includes('全局'), '没有工作区时也不能出现「全局」字样')
    assert.ok(zh.includes('当前还没有会话消息'), `应提示先发送消息：${zh.slice(0, 300)}`)
    assert.ok(zh.includes('新装工作区安装后默认 system'), `应说明新装默认 system：${zh.slice(0, 300)}`)
    const save = await def.actions.save({ sessionId: 's1' }, { locale: 'zh-CN', data: { refreshIntervalTurns: 4 } })
    assert.equal(save.toast, '还没有会话消息：请先发送一条消息')
    const reset = await def.actions.reset({ sessionId: 's1' }, { locale: 'zh-CN' })
    assert.equal(reset.toast, '还没有会话消息：请先发送一条消息')
  })

  await t('新会话尚无 agent：面板给提示、安装/路径动作不静默丢命令（insert 到输入框）', async () => {
    const c = makeCtx({ dir: path.join(sandbox, 'work'), noWorkspace: true })
    D.attachDshGo(c.ctx, { playbookDir: ROOT, rawConfig: {} })
    const view = JSON.stringify(c.panels.get('playbook').view({ sessionId: 's1' }, { locale: 'zh-CN' }))
    assert.ok(view.includes('当前对话还没有建立会话'), `应提示先建立会话：${view.slice(0, 300)}`)
    const install = await c.panels.get('playbook').actions.install({ sessionId: 's1' }, { locale: 'zh-CN' })
    assert.equal(install.insert, '/atp install', '无会话时应改为 insert，而不是会丢失的 command')
    assert.ok(install.toast.includes('发送'), 'insert 应有可读提示')
    const paths = await c.panels.get('playbook').actions.paths({ sessionId: 's1' }, { locale: 'zh-CN' })
    assert.equal(paths.insert, '/atp paths')
  })

  await t('system 模式：按布局状态提示（未启用→重复；已启用→不重复；无 AGENTS.md→不注入）', async () => {
    const { writeFileSync, mkdirSync, renameSync } = await import('node:fs')
    const dir = path.join(sandbox, 'layout-check')
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'AGENTS.md'), '# AGENTS.md（常驻核心 · v1.67）\n\n测试\n')
    W.saveWorkspaceConfig(dir, { injectMode: 'system' })
    const makePanel = () => {
      const c = makeCtx({ dir })
      D.attachDshGo(c.ctx, { playbookDir: ROOT, rawConfig: {} })
      return c.panels.get('settings')
    }
    const duplicate = JSON.stringify(makePanel().view({ sessionId: 's1' }, { locale: 'zh-CN' }))
    assert.ok(duplicate.includes('system 模式会重复注入'), `未启用布局应提示会重复：${duplicate.slice(0, 300)}`)
    assert.ok(duplicate.includes('/atp system on'), `应提示布局命令：${duplicate.slice(0, 300)}`)
    renameSync(path.join(dir, 'AGENTS.md'), path.join(dir, 'AGENTS.playbook.md'))
    writeFileSync(path.join(dir, '.atp-layout.json'), JSON.stringify({ version: 1, core: 'AGENTS.playbook.md', active: true }))
    const ok = JSON.stringify(makePanel().view({ sessionId: 's1' }, { locale: 'zh-CN' }))
    assert.ok(ok.includes('已启用 system 布局'), `布局启用后应提示不重复：${ok.slice(0, 300)}`)
    W.clearWorkspaceConfig(dir)
  })

  await t('保存切到 system：自动启用布局（改名 AGENTS.playbook.md）；切回自动还原', async () => {
    const { writeFileSync, mkdirSync, existsSync, readFileSync } = await import('node:fs')
    const dir = path.join(sandbox, 'auto-layout')
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'AGENTS.md'), readFileSync(path.join(ROOT, 'playbook/AGENTS.md'), 'utf8'))
    W.clearWorkspaceConfig(dir)
    const c = makeCtx({ dir })
    D.attachDshGo(c.ctx, { playbookDir: ROOT, rawConfig: {} })
    const def = c.panels.get('settings')
    const on = await def.actions.save({ sessionId: 's1' }, { locale: 'zh-CN', data: { injectMode: 'system' } })
    assert.equal(on.toast.includes('已启用 system 布局'), true, on.toast)
    assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false)
    assert.equal(existsSync(path.join(dir, 'AGENTS.playbook.md')), true)
    const off = await def.actions.save({ sessionId: 's1' }, { locale: 'zh-CN', data: { injectMode: 'off' } })
    assert.equal(off.toast.includes('已还原 AGENTS.md') || off.toast.includes('已保存'), true, off.toast)
    assert.equal(existsSync(path.join(dir, 'AGENTS.md')), true)
    assert.equal(existsSync(path.join(dir, 'AGENTS.playbook.md')), false)
    W.clearWorkspaceConfig(dir)
  })

  console.log('\n【4】冲突面板：连点 / 无冲突时的反馈')
  await t('无冲突时点「覆盖」也有提示（不是只 refresh）', async () => {
    const def = workspace.panels.get('conflicts')
    const result = await def.actions.overwrite({ sessionId: 's1' }, { locale: 'zh-CN' })
    assertVisible('conflicts.overwrite', result)
    assert.ok(flatten(result)[0].toast.includes('没有待处理'), `无冲突时应说明没有待处理项：${JSON.stringify(result)}`)
  })
  await t('data 回调会 emit 一段可读状态', async () => {
    const def = workspace.panels.get('conflicts')
    const emitted = []
    const stop = def.data({ sessionId: 's1' }, (value) => emitted.push(value))
    for (let i = 0; i < 20 && emitted.length === 0; i++) await new Promise((r) => setTimeout(r, 5))
    assert.ok(emitted.length > 0, 'data 回调没有 emit 任何数据')
    assert.ok(typeof emitted[0].headline === 'string' && emitted[0].headline.length > 0, 'headline 是空的')
    assert.ok(typeof emitted[0].hint === 'string' && emitted[0].hint.length > 0, 'hint 是空的')
    assert.equal(typeof stop, 'function', 'data 回调应返回 cleanup（关闭面板时停掉轮询）')
    stop()
  })
  await t('英文 locale 的 toast 不是中文', async () => {
    const def = workspace.panels.get('playbook')
    const result = await def.actions.install({ sessionId: 's1' }, { locale: 'en-US' })
    assert.ok(/^[\x20-\x7E]+$/.test(result.toast), `英文 locale 的再提示混进了中文：${result.toast}`)
  })
} finally {
  rmSync(sandbox, { recursive: true, force: true })
}

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
