#!/usr/bin/env node
/**
 * 校验 dsh-go 原生插件的「效果」是否合法。
 *
 * 为什么需要：App 的桥接层会丢弃不合法的效果，**表现是"点了没反应"**，没有任何提示。
 * 我们踩过：`{ command: 'atp install' }` 因为命令名含空格被拒（桥接要求
 * name 匹配 ^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$，参数走独立的 args）。
 *
 * 这个脚本调用**桥接自己的校验器**（/opt/dsh-go/dsh-go-bridge/lib/native/effects.js），
 * 把插件注册的每个 handler / 面板按钮都跑一遍，任何 violation 都算失败。
 *
 * 不在手机上（没有 /opt/dsh-go）时跳过，退出码 0。
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const BRIDGE = '/opt/dsh-go/dsh-go-bridge/lib/native/effects.js'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN = ROOT // 原生界面已并入主包：清单在 package.json，代码在 lib/dshgo.js

if (!existsSync(BRIDGE)) {
  console.log('跳过：找不到 dsh-go 桥接（不在手机主机上）')
  process.exit(0)
}

const { normalize } = await import(pathToFileURL(BRIDGE).href)
const mod = await import(pathToFileURL(path.join(PLUGIN, 'lib/dshgo.js')).href)

const handlers = new Map()
const panels = new Map()
mod.attachDshGo(
  { dshGo: { on: (id, fn) => handlers.set(id, fn), panel: (id, def) => panels.set(id, def) }, get: () => undefined },
  { playbookDir: path.join(ROOT, 'playbook') },
)

const opts = { panels: new Set(panels.keys()) }
const results = []
const check = (label, result, extra = {}) => {
  const out = normalize(result, { ...opts, ...extra })
  const violations = (out.issues ?? []).filter((i) => i.violation)
  results.push({ label, ok: violations.length === 0, detail: violations.map((v) => v.message).join('; ') || JSON.stringify(out.effects) })
}

for (const [id, fn] of handlers) check(`handler ${id}`, fn({}, { id, locale: 'zh-CN' }))
for (const [panelId, def] of panels) {
  for (const [actionId, fn] of Object.entries(def.actions ?? {})) {
    check(`panel ${panelId} · ${actionId}`, fn({}, { surface: 'panel', id: actionId, locale: 'zh-CN' }), { source: panelId })
  }
}

const failed = results.filter((r) => !r.ok)
for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.label}${r.ok ? '' : ` — ${r.detail}`}`)
console.log(`\n通过 ${results.length - failed.length} / ${results.length}`)
if (failed.length > 0) {
  console.log('\n有关键效果被桥接拒绝——App 里会表现为"点了没反应"。')
  process.exit(1)
}
