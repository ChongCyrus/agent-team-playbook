// 浏览器半身交互回归：每个「可点的地方」点下去都必须有可见反馈
//
// 背景：Web 面板/chip 菜单里的按钮，失败路径曾经只 console.warn，用户点了完全没反应；
// 另有一处「复制配置片段」引用了不在作用域里的 copy，点下去直接抛 ReferenceError。
// 这类静默失败用肉眼/语法检查都发现不了，所以这里用 ~180 行迷你 React 把真实组件
// 渲染出来、真点按钮、真跑状态更新，断言三件事：
//   ① 点了不许抛错；
//   ② 点了必须有可见变化（界面文字变了，或真的发出了命令 / 写了剪贴板 / 调了接口）；
//   ③ 每条反馈路径（成功 / 失败 / 只读 / 剪贴板不可用）都要能走到。
// 末尾还会做覆盖率检查：界面上出现过的可点元素，必须在本测试里被点过——
// 以后新加按钮忘了配反馈，这里会直接红。
import assert from 'node:assert'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CLIENT_URL = pathToFileURL(path.join(ROOT, 'client.js')).href
const S = await import(pathToFileURL(path.join(ROOT, 'lib/config-schema.js')).href)
const C = await import(pathToFileURL(path.join(ROOT, 'lib/config-store.js')).href)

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

// ── 迷你 React ───────────────────────────────────────────────────────
// 只需要 client.js 用到的六个 hook，外加「渲染 → 跑 effect → 等状态稳定」。
// hook 状态按组件在树里的位置（path）持久化，所以 setState 之后重新渲染能拿到新值。
function createMiniReact() {
  const cells = new Map()
  let cursor = null // { path, hook }
  let pending = []
  let dirty = false

  const depsChanged = (a, b) => a === undefined || b === undefined || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]))

  function cell() {
    assert.ok(cursor !== null, 'hook 只能在组件渲染期间调用')
    let list = cells.get(cursor.path)
    if (list === undefined) {
      list = []
      cells.set(cursor.path, list)
    }
    const i = cursor.hook++
    if (list[i] === undefined) list[i] = {}
    return list[i]
  }

  function useState(init) {
    const slot = cell()
    if (!('value' in slot)) slot.value = typeof init === 'function' ? init() : init
    if (slot.set === undefined) {
      slot.set = (next) => {
        const value = typeof next === 'function' ? next(slot.value) : next
        if (Object.is(value, slot.value)) return
        slot.value = value
        dirty = true
      }
    }
    return [slot.value, slot.set]
  }

  function useEffect(fn, deps) {
    const slot = cell()
    if (slot.deps !== undefined && !depsChanged(slot.deps, deps)) return
    slot.deps = deps ?? null
    pending.push(() => {
      if (typeof slot.cleanup === 'function') slot.cleanup()
      const out = fn()
      slot.cleanup = typeof out === 'function' ? out : undefined
    })
  }

  function useCallback(fn, deps) {
    const slot = cell()
    if (!('value' in slot) || depsChanged(slot.deps, deps)) {
      slot.value = fn
      slot.deps = deps ?? null
    }
    return slot.value
  }

  function useMemo(factory, deps) {
    const slot = cell()
    if (!('value' in slot) || depsChanged(slot.deps, deps)) {
      slot.value = factory()
      slot.deps = deps ?? null
    }
    return slot.value
  }

  function useRef(init) {
    const slot = cell()
    if (!('ref' in slot)) slot.ref = { current: init }
    return slot.ref
  }

  function createElement(type, props, ...children) {
    const flat = []
    for (const child of children) {
      if (Array.isArray(child)) flat.push(...child)
      else if (child !== null && child !== undefined && child !== false && child !== true) flat.push(child)
    }
    return { type, props: { ...(props ?? {}), children: flat } }
  }

  function renderNode(node, pathKey) {
    if (node === null || node === undefined || node === false || node === true) return null
    if (Array.isArray(node)) return node.map((n, i) => renderNode(n, `${pathKey}#${i}`)).filter((n) => n !== null)
    if (typeof node === 'string' || typeof node === 'number') return { text: String(node) }
    const { type, props } = node
    if (type === undefined || type === null) return null
    if (typeof type === 'function') {
      cursor = { path: pathKey, hook: 0 }
      let out
      try {
        out = type(props)
      } catch (error) {
        throw new Error(`组件渲染失败（${type.name || 'anonymous'}）：${error?.message ?? error}`)
      }
      return renderNode(out, `${pathKey}>`)
    }
    const children = (props?.children ?? [])
      .map((child, i) => renderNode(child, `${pathKey}/${props?.key ?? i}`))
      .filter((n) => n !== null)
    return { tag: type, props: props ?? {}, children }
  }

  function textOf(node) {
    if (node === null || node === undefined) return ''
    if (Array.isArray(node)) return node.map(textOf).join(' ')
    if (node.text !== undefined) return node.text
    return (node.children ?? []).map(textOf).join(' ')
  }

  const labelOf = (node) => textOf(node).replace(/\s+/g, ' ').trim()

  function clickables(node, out = []) {
    if (node === null || node === undefined) return out
    if (Array.isArray(node)) {
      for (const child of node) clickables(child, out)
      return out
    }
    if (node.props !== undefined && typeof node.props.onClick === 'function') out.push(node)
    for (const child of node.children ?? []) clickables(child, out)
    return out
  }

  function inputs(node, out = []) {
    if (node === null || node === undefined) return out
    if (Array.isArray(node)) {
      for (const child of node) inputs(child, out)
      return out
    }
    if (node.tag === 'input' || node.tag === 'select') out.push(node)
    for (const child of node.children ?? []) inputs(child, out)
    return out
  }

  /** 渲染到稳定：跑 effect、等异步 setState 落地，最多 60 轮。 */
  async function settle(rootFn) {
    let tree = null
    for (let round = 0; round < 60; round++) {
      dirty = false
      pending = []
      tree = renderNode(rootFn(), 'root')
      const toRun = pending
      pending = []
      for (const fn of toRun) fn()
      for (let tick = 0; tick < 8 && !dirty; tick++) await new Promise((r) => setTimeout(r, 0))
      if (!dirty) return tree
    }
    throw new Error('界面 60 轮内没有稳定（疑似无限 setState）')
  }

  return { createElement, useState, useEffect, useCallback, useMemo, useRef, settle, textOf, labelOf, clickables, inputs }
}

// ── 浏览器环境桩 ─────────────────────────────────────────────────────
function installGlobals(env) {
  const doc = {
    addEventListener() {},
    removeEventListener() {},
    querySelector() {
      return null
    },
    createElement() {
      return { setAttribute() {}, textContent: '' }
    },
    head: { appendChild() {} },
  }
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'window', { value: { __ModuleLoader__: { load: (m) => { env.captured = m } } }, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: (text) => env.clipboardImpl(text) } },
    configurable: true,
    writable: true,
  })
  globalThis.fetch = env.fetchImpl
}

function makeEnv(options = {}) {
  const env = {
    captured: null,
    fetchCalls: [],
    commands: [],
    clipboard: [],
    clipboardFails: options.clipboardFails === true,
    fetchFails: options.fetchFails === true,
    statusError: options.statusError ?? null,
    postResult: options.postResult ?? { ok: true },
    commandResult: options.commandResult ?? { ok: true },
    status: {
      connected: true,
      cwd: '/work',
      installed: false,
      conflicts: [],
      ...(options.status ?? {}),
    },
  }
  env.fetchImpl = async (url, init = {}) => {
    const text = String(url)
    const method = (init.method ?? 'GET').toUpperCase()
    env.fetchCalls.push({ url: text, method, body: init.body })
    if (env.fetchFails && method === 'GET') throw new Error('HTTP 500')
    if (env.statusError !== null && method === 'GET') {
      return { ok: false, status: 400, json: async () => env.statusError }
    }
    if (text.endsWith('/config') && method === 'POST') {
      const data = env.postResult
      const ok = data?.ok !== false
      return { ok, status: ok ? 200 : 400, json: async () => data }
    }
    return { ok: true, status: 200, json: async () => env.status }
  }
  env.clipboardImpl = async (text) => {
    if (env.clipboardFails) throw new Error('clipboard denied')
    env.clipboard.push(String(text))
  }
  return env
}

const configView = (options = {}) => ({
  ...C.viewModel({}, {}),
  writable: options.writable !== false,
  ...(options.scope === undefined ? {} : { scope: options.scope }),
  ...(options.native === undefined ? {} : { native: options.native }),
  ...(options.values === undefined ? {} : { values: { ...S.defaults(), ...options.values } }),
})

let loads = 0

/** 每个用例都重新 import 一次 client.js：模块内的 store / 自动弹窗标记要回到初始态。 */
async function mountApp(env, options = {}) {
  const sessionCwd = 'cwd' in options ? options.cwd : '/work'
  installGlobals(env)
  await import(`${CLIENT_URL}?case=${++loads}`)
  assert.ok(env.captured !== null, 'client.js 没有调用 __ModuleLoader__.load')
  const react = createMiniReact()
  const primitives = {
    Button: (props) => react.createElement('button', { onClick: props.onClick, 'data-variant': props.variant }, props.children),
    // PanelDialog 用到的 Modal 假实现：open 时把 title/children 渲染出来
    Modal: (props) => props.open
      ? react.createElement('div', { 'data-modal': props.title },
          props.title,
          props.closeLabel !== undefined ? react.createElement('button', { onClick: props.onClose }, props.closeLabel) : null,
          props.children,
          props.footer ?? null)
      : null,
  }
  const mod = env.captured.factory((name) => {
    if (name === 'react') return react
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return primitives
    return {}
  })

  const ctx = {
    slots: { inject: (name, cb) => cb(), register: () => () => {} },
    sessions: { list: { getSnapshot: () => ({ byId: { s1: { cwd: sessionCwd, retainedBy: { mainView: 1 } } } }) } },
    remote: {
      commands: {
        execute: async (sessionId, line) => {
          env.commands.push({ sessionId, line })
          return env.commandResult
        },
      },
    },
    get: () => undefined,
  }
  mod.apply(ctx)
  const { Panel, HeroEntry, ResolveDialog, PanelDialog, DockEntry } = mod.__test

  const app = {
    env,
    mod,
    react,
    ctx,
    tree: null,
    root: () =>
      react.createElement(
        'div',
        null,
        react.createElement(HeroEntry, { key: 'hero' }),
        react.createElement(DockEntry, { key: 'dock' }),
        react.createElement(PanelDialog, { key: 'panelDialog' }),
        react.createElement(Panel, { key: 'panel' }),
        react.createElement(ResolveDialog, { key: 'dialog' }),
      ),
  }
  app.settle = async () => {
    app.tree = await react.settle(app.root)
    return app.tree
  }
  await app.settle()
  return app
}

const text = (app) => app.react.textOf(app.tree)
const has = (app, fragment) => text(app).includes(fragment)

function findClickable(app, matcher) {
  const nodes = app.react.clickables(app.tree)
  const test =
    typeof matcher === 'function'
      ? matcher
      : matcher instanceof RegExp
        ? (label) => matcher.test(label)
        : (label) => label.includes(String(matcher))
  return nodes.find((node) => test(app.react.labelOf(node)))
}

/**
 * 点一个可点元素，并断言「不抛错 + 有可见反馈」。
 * @returns {Promise<{changed:boolean, effectChanged:boolean, label:string, after:string}>}
 */
async function click(app, matcher, options = {}) {
  const node = findClickable(app, matcher)
  assert.ok(node, `找不到可点元素「${matcher}」；当前界面文字：${text(app).replace(/\s+/g, ' ').slice(0, 300)}`)
  const label = app.react.labelOf(node)
  const beforeText = text(app)
  const beforeEffects = [app.env.fetchCalls.length, app.env.commands.length, app.env.clipboard.length].join('|')

  let threw = null
  try {
    await node.props.onClick()
  } catch (error) {
    threw = error
  }
  assert.equal(threw, null, `点击「${label}」抛错：${threw?.message ?? threw}`)

  await app.settle()
  const afterText = text(app)
  const afterEffects = [app.env.fetchCalls.length, app.env.commands.length, app.env.clipboard.length].join('|')
  const changed = beforeText !== afterText
  const effectChanged = beforeEffects !== afterEffects
  if (options.expect !== false) {
    assert.ok(
      changed || effectChanged,
      `点击「${label}」既没改界面文字、也没发出命令/剪贴板/请求——这就是"点了没反应"。界面：${afterText.replace(/\s+/g, ' ').slice(0, 300)}`,
    )
  }
  return { label, changed, effectChanged, before: beforeText, after: afterText }
}

/** 断言某个标签当前不可点（disabled 的按钮不能"能点但没反应"）。 */
function assertNotClickable(app, matcher) {
  const node = findClickable(app, (label) => label === String(matcher))
  assert.equal(node, undefined, `「${matcher}」在前置条件不满足时应该点不动，但它仍然可点`)
}

async function setValue(app, matcher, value) {
  const node = app.react.inputs(app.tree).find((n) => {
    const test =
      typeof matcher === 'function'
        ? matcher
        : matcher instanceof RegExp
          ? (s) => matcher.test(s)
          : (s) => s.includes(String(matcher))
    return test(String(n.props.placeholder ?? n.props['aria-label'] ?? n.props.type ?? ''))
  })
  assert.ok(node, `找不到输入框「${matcher}」`)
  await node.props.onChange({ target: { value } })
  await app.settle()
}

async function openChipMenu(app) {
  if (findClickable(app, '覆盖式安装') !== undefined) return // 菜单已经开着
  await click(app, (label) => label.startsWith('协作规程'))
  assert.ok(findClickable(app, '覆盖式安装') !== undefined, '点开 chip 后没有出现菜单项')
}

async function openConfig(app) {
  const opened = () => has(app, '保存并生效') || has(app, '无改动') || has(app, '未打开工作区') || has(app, '清除本工作区覆盖')
  if (opened()) return
  // 注意：首页菜单里也有「参数设置…」入口，这里要点设置区标题，别点菜单项
  await click(app, (label) => label.includes('参数设置') && !label.includes('…'))
  assert.ok(opened(), `点开「参数设置」后没有出现保存区；当前文字：${text(app).slice(0,400)}`)
}

// ── 1. 干净工作区：正常路径 ──────────────────────────────────────────
console.log('\n【1】干净工作区（0 冲突，可写，剪贴板正常）')
await t('面板加载出状态与参数区', async () => {
  const app = await mountApp(makeEnv({ status: { installed: false, config: configView() } }))
  assert.ok(has(app, '多智能体协作规程'))
  assert.ok(has(app, '未安装'), `面板没有显示安装状态：${text(app)}`)
  assert.ok(has(app, '参数设置'))
  await openConfig(app)
  for (const spec of S.PARAM_SPECS.filter((item) => item.key !== 'systemOrder')) assert.ok(has(app, spec.label), `参数区缺少「${spec.label}」`)
  assert.ok(has(app, 'system 内位置'), 'systemOrder 位置应出现在工作区参数里')
})
await t('chip：检查冲突…（0 冲突也要有反馈）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  await openChipMenu(app)
  const r = await click(app, '检查冲突…')
  assert.ok(r.changed && has(app, '没有同名冲突'), `0 冲突时应提示"没有同名冲突"，实际：${r.after}`)
})
await t('chip：安装到工作区（真的发命令 + 提示）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  await openChipMenu(app)
  const r = await click(app, '安装到工作区')
  assert.deepEqual(app.env.commands.map((c) => c.line), ['/atp install'])
  assert.ok(has(app, '已安装到工作区'), `缺少安装成功提示：${r.after}`)
})
await t('chip：覆盖式安装（发 force 命令 + 提示）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  await openChipMenu(app)
  await click(app, '覆盖式安装')
  assert.deepEqual(app.env.commands.map((c) => c.line), ['/atp install force'])
  assert.ok(has(app, '覆盖式安装') && has(app, '已发起'))
})
await t('chip：复制 /atp install', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  await openChipMenu(app)
  await click(app, (label) => label === '复制 /atp install')
  assert.deepEqual(app.env.clipboard, ['/atp install'])
  assert.ok(has(app, '已复制'))
})
await t('chip：命令失败要有失败提示（不是静默）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() }, commandResult: { ok: false, error: { message: '工作区不可写' } } }))
  await openChipMenu(app)
  const r = await click(app, '安装到工作区')
  assert.ok(has(app, '失败') && has(app, '工作区不可写'), `命令失败应显示原因：${r.after}`)
})
await t('面板：重新检测 / 安装到工作区 / 复制命令', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  const recheck = await click(app, '重新检测')
  assert.ok(has(app, '检测完成') || has(app, '检测失败'), `重新检测要有结果提示：${recheck.after}`)
  const install = await click(app, (label) => label === '安装到工作区')
  assert.ok(has(app, '已安装到工作区'), `面板安装后要有提示：${install.after}`)
  await click(app, '复制 /atp install')
  assert.ok(app.env.clipboard.includes('/atp install'))
  assert.ok(has(app, '已复制'))
})
await t('参数区：无改动时保存按钮点不动（而不是点了没反应）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  await openConfig(app)
  assert.ok(has(app, '无改动'), '没改参数时按钮应显示「无改动」')
  assertNotClickable(app, '无改动')
  assertNotClickable(app, '清除本工作区覆盖')
})
await t('参数区：没有工作区时不可保存（不出现全局字样）', async () => {
  const app = await mountApp(makeEnv({ status: { cwd: undefined, config: configView() } }), { cwd: undefined })
  await openConfig(app)
  assert.ok(has(app, '请在这个对话中打开工作区'), `应提示先打开工作区：${text(app)}`)
  assert.ok(!has(app, '全局'), '参数区不应出现「全局」字样')
  assertNotClickable(app, '未打开工作区')
})

await t('参数区：有覆盖时「清除本工作区覆盖」→ POST 并提示', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView({ scope: { hasOverride: true } }) } }))
  await openConfig(app)
  const r = await click(app, '清除本工作区覆盖')
  const post = app.env.fetchCalls.find((c) => c.method === 'POST')
  assert.ok(post, '清除覆盖没有发 POST')
  assert.equal(post.url.endsWith('/status/config'), true)
  const body = JSON.parse(post.body)
  assert.equal(body.reset, true)
  assert.equal(body.cwd, '/work')
  assert.equal(body.scope, 'workspace')
  assert.ok(has(app, '已清除本工作区覆盖') || has(app, '当前已是默认值'), `清除覆盖要有结果提示：${r.after}`)
})
await t('参数区：保存失败要说明原因', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView({ scope: { hasOverride: true } }) }, postResult: { ok: false, error: '写入失败' } }))
  await openConfig(app)
  const r = await click(app, '清除本工作区覆盖')
  assert.ok(has(app, '保存失败') && has(app, '写入失败'), `保存失败要显示原因：${r.after}`)
})
await t('参数区：system 模式按真实检测提示原生加载器（开启/已禁用）', async () => {
  const badApp = await mountApp(makeEnv({ status: { config: configView({ native: { known: true, enabled: true, files: ['AGENTS.md'], conflict: true }, values: { injectMode: 'system' } }) } }))
  await openConfig(badApp)
  assert.ok(has(badApp, '检测到原生加载器仍开启'), `应提示会双份：${text(badApp).slice(0, 300)}`)
  const goodApp = await mountApp(makeEnv({ status: { config: configView({ native: { known: true, enabled: false, files: ['AGENTS.md'], conflict: false }, values: { injectMode: 'system' } }) } }))
  await openConfig(goodApp)
  assert.ok(has(goodApp, '已检测到原生加载器已禁用'), `应提示已禁用：${text(goodApp).slice(0, 300)}`)
})

await t('参数区：保存到本工作区（POST patch + 工作区坐标）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  await openConfig(app)
  const input = app.react.inputs(app.tree).find((n) => Number(n.props.max) === 100 && Number(n.props.min) === 1)
  assert.ok(input !== undefined, '找不到间隔输入框')
  await input.props.onChange({ target: { value: '5' } })
  await app.settle()
  await click(app, '保存并生效')
  const post = app.env.fetchCalls.find((c) => c.method === 'POST')
  assert.ok(post, '保存没有发 POST')
  const body = JSON.parse(post.body)
  assert.equal(body.cwd, '/work')
  assert.equal(body.scope, 'workspace')
  assert.equal(body.patch.refreshIntervalTurns, 5)
  assert.ok(!('systemOrder' in (body.patch ?? {})) || body.patch.systemOrder === S.defaults().systemOrder, '不应把位置参数写进工作区 patch')
  assert.ok(has(app, '已保存到本工作区'), `保存后要有提示：${text(app)}`)
})
await t('首页菜单有「参数设置…」入口，点击打开面板（含安装/参数按钮）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  await openChipMenu(app)
  assert.ok(has(app, '参数设置…'), `菜单应含参数设置入口：${text(app).slice(0, 200)}`)
  await click(app, '参数设置…')
  assert.ok(has(app, '安装到工作区'), '打开面板后应有安装按钮')
  assert.ok(has(app, '参数设置'), '打开面板后应能看到参数设置区')
})

await t('会话进行中也有常驻入口 DockEntry（首页 chip 消失后仍可打开）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() } }))
  const dock = app.react.clickables(app.tree).find((n) => app.react.labelOf(n) === '协作规程')
  assert.ok(dock !== undefined, '应渲染常驻入口按钮（首页 chip 带 ▾，常驻入口不带）')
  await dock.props.onClick()
  await app.settle()
  assert.ok(has(app, '安装到工作区') || has(app, '参数设置'), '点常驻入口应打开面板')
})

await t('覆盖率：展开后的每个可点元素都单独点过且有反馈', async () => {
  // 先探一次：把菜单与参数区都展开，拿到「全部可点元素」清单
  const probe = await mountApp(makeEnv({ status: { config: configView() } }))
  await openChipMenu(probe)
  await openConfig(probe)
  const labels = [...new Set(probe.react.clickables(probe.tree).map(probe.react.labelOf))]
  assert.ok(labels.length >= 8, `可点元素比预期少（${labels.length}），可能是渲染坏了：${labels.join(' / ')}`)
  // 再逐个单独点一遍：任何一个按钮点了没反应，都会在这里被抓住
  const silent = []
  for (const label of labels) {
    const app = await mountApp(makeEnv({ status: { config: configView() } }))
    await openChipMenu(app)
    await openConfig(app)
    try {
      await click(app, (candidate) => candidate === label)
    } catch (error) {
      silent.push(`${label} → ${error?.message ?? error}`)
    }
  }
  assert.deepEqual(silent, [], `以下按钮点了没反应：\n${silent.join('\n')}`)
})

// ── 2. 有冲突：弹窗逐项处理 ──────────────────────────────────────────
console.log('\n【2】有同名冲突（弹窗逐项处理）')
const CONFLICTS = [{ rel: 'AGENTS.md' }, { rel: 'docs/workflow/rules/00-总纲.md' }]

await t('有冲突时自动弹窗，并列出剩余项', async () => {
  const app = await mountApp(makeEnv({ status: { conflicts: CONFLICTS, config: configView() } }))
  assert.ok(has(app, '还剩 2 项'), `应自动弹出冲突窗：${text(app)}`)
  assert.ok(has(app, '全部备份'))
})
await t('全部备份 → 拼出正确的 /atp apply', async () => {
  const app = await mountApp(makeEnv({ status: { conflicts: CONFLICTS, config: configView() } }))
  const r = await click(app, '全部备份')
  assert.deepEqual(app.env.commands.map((c) => c.line), ['/atp apply count=2 1=备份 2=备份'])
  assert.ok(!has(app, '还剩'), '执行完应关闭弹窗')
  assert.ok(r.changed)
})
await t('逐项：改名 → 校验提示 → 确定', async () => {
  const app2 = await mountApp(makeEnv({ status: { conflicts: CONFLICTS, config: configView() } }))
  await click(app2, '改名')
  assert.ok(has(app2, '新名字'), '点「改名」应就地展开输入框')
  await setValue(app2, 'team-docs', 'a/b')
  await click(app2, '确定', { expect: false })
  const input = app2.react.inputs(app2.tree).find((n) => String(n.props.value ?? '').includes('不能含'))
  assert.ok(input, `非法文件名的校验提示应回显在输入框里，实际：${JSON.stringify(app2.react.inputs(app2.tree).map((n) => n.props.value))}`)
  await setValue(app2, 'team-docs', 'team-docs')
  await click(app2, '确定')
  assert.ok(has(app2, '还剩 1 项'), `第一项定案后应还剩 1 项：${text(app2).slice(0, 200)}`)
  await click(app2, '覆盖')
  assert.deepEqual(app2.env.commands.map((c) => c.line), ['/atp apply count=2 1=改名:team-docs 2=覆盖'])
  assert.ok(!has(app2, '还剩'), '全部定案后应关闭弹窗')
})
await t('逐项：取消关闭弹窗（有可见变化）', async () => {
  const app = await mountApp(makeEnv({ status: { conflicts: CONFLICTS, config: configView() } }))
  const r = await click(app, '取消')
  assert.ok(!has(app, '还剩'), '点取消应关闭弹窗')
  assert.ok(r.changed)
})
await t('冲突窗里命令失败要显示错误并恢复清单', async () => {
  const app = await mountApp(makeEnv({ status: { conflicts: CONFLICTS, config: configView() }, commandResult: { ok: false, error: { message: '清单已变' } } }))
  const r = await click(app, '全部备份')
  assert.ok(has(app, '清单已变'), `执行失败要显示原因：${r.after}`)
  assert.ok(has(app, '还剩 2 项'), '失败后应恢复清单，能重新选')
  assert.ok(has(app, '全部备份'))
})
await t('冲突未定案时点「逐项处理冲突…」能重新打开弹窗', async () => {
  const app = await mountApp(makeEnv({ status: { conflicts: CONFLICTS, config: configView() } }))
  await click(app, '取消')
  const r = await click(app, '逐项处理冲突…')
  assert.ok(has(app, '还剩 2 项'), `应重新打开弹窗：${r.after}`)
})

// ── 3. 剪贴板不可用 ──────────────────────────────────────────────────
console.log('\n【3】剪贴板不可用时必须有可见提示')
await t('chip：复制失败提示手动复制', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() }, clipboardFails: true }))
  await openChipMenu(app)
  const r = await click(app, (label) => label === '复制 /atp install')
  assert.ok(has(app, '剪贴板不可用'), `复制失败要提示：${r.after}`)
})
await t('面板：复制失败提示手动复制', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() }, clipboardFails: true }))
  const r = await click(app, '复制 /atp install')
  assert.ok(has(app, '剪贴板不可用'), `复制失败要提示：${r.after}`)
})
await t('copyText：无 navigator.clipboard 时返回 false（不抛）', async () => {
  const env = makeEnv({})
  installGlobals(env)
  await import(`${CLIENT_URL}?case=${++loads}`)
  const react = createMiniReact()
  const mod = env.captured.factory((name) => (name === 'react' ? react : {}))
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true })
  assert.equal(await mod.__test.copyText('x'), false)
})

// ── 4. 接口挂了 / 只读主机 ───────────────────────────────────────────
console.log('\n【4】接口失败与只读主机')
await t('接口失败：面板显示原因，重新检测也有结果', async () => {
  const app = await mountApp(makeEnv({ fetchFails: true, status: { config: configView() } }))
  assert.ok(has(app, '读取状态失败'), `接口失败要有可见错误：${text(app)}`)
  const r = await click(app, '重新检测')
  assert.ok(has(app, '检测失败'), `重新检测失败要提示：${r.after}`)
})
await t('接口返回 400 时显示服务端原因（不只说 HTTP 400）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView() }, statusError: { ok: false, error: 'cwd 不存在或不是绝对路径' } }))
  assert.ok(has(app, 'cwd 不存在或不是绝对路径'), `应显示服务端原因：${text(app)}`)
  assert.ok(!has(app, 'HTTP 400'), '不该只显示 HTTP 状态码')
})
await t('接口失败：点安装给出失败反馈而不是静默', async () => {
  const app = await mountApp(makeEnv({ fetchFails: true, status: { config: configView() } }))
  const r = await click(app, (label) => label === '安装到工作区')
  assert.ok(r.changed, '安装失败必须有可见变化')
  assert.ok(has(app, '安装失败'), `要有失败提示：${r.after}`)
})
await t('无工作区主机：保存/清除都点不动（不出现全局与只读字样）', async () => {
  const app = await mountApp(makeEnv({ status: { config: configView({ writable: false }) } }), { cwd: undefined })
  await openConfig(app)
  assert.ok(!has(app, '全局'), '参数区不应出现「全局」字样')
  assert.ok(!has(app, '只读'), '参数区不再用只读概念')
  assertNotClickable(app, '未打开工作区')
  assertNotClickable(app, '清除本工作区覆盖')
})
console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
