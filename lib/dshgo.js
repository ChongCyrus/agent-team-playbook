/**
 * dsh-go 手机 App 原生界面的桥接（可选能力）。
 *
 * 同一份 npm 包同时提供三个界面：
 *   · dsh.bundle → Cordis 命令 `/atp`
 *   · dsh.client → Web / 桌面端 chip + 面板 + 弹窗
 *   · dshGo      → 手机原生胶囊 + 面板（本文件）
 *
 * 只在装了 dsh-go 桥接的主机上生效；Web-only 主机上这段永远不会被激活。
 * 冲突比对直接调 `lib/install.js`，不依赖任何外部服务。
 */
import { scan, sortConflicts } from './install.js'
import { viewModel } from './config-store.js'
import { SPEC_BY_KEY } from './config-schema.js'
import { detectInstallation } from './scope.js'
import { clearWorkspaceConfig, resolveWorkspaceConfig, saveWorkspaceConfig } from './workspace-config.js'
import { nativeStatus } from './native-status.js'
import { layoutStatus } from './layout.js'
import { syncLayoutWithMode } from './layout-migrate.js'

/** 每个会话的决策：sessionId -> { key, map: Map<冲突序号, 'overwrite'|'backup'> } */
const sessions = new Map()

const SPEC_LABEL = { overwrite: '覆盖', backup: '备份' }

/** 工作区状态：冲突清单 + 是否已安装（按内容判定，与 scan 同一套规则）。 */
export async function inspectWorkspace(playbookDir, targetDir) {
  const { conflicts } = await scan({ sourceRoot: playbookDir, targetDir })
  const detected = detectInstallation(targetDir)
  const coreInstalled = detected.core
  const docsInstalled = detected.docs
  return {
    // 与 /atp apply、Web 面板使用同一排序，保证「第 N 项」指向同一个文件
    conflicts: sortConflicts(conflicts).map((c) => ({ rel: c.rel, reason: c.reason, ours: c.ours === true })),
    installed: coreInstalled && docsInstalled,
  }
}

/** 由决策生成 `/atp apply` 的参数串（与命令层同一套编号规则）。 */
export function applyArgs(count, decisions) {
  const parts = decisions.map((d, i) => `${i + 1}=${SPEC_LABEL[d] ?? '覆盖'}`)
  return `apply count=${count} ${parts.join(' ')}`
}

/**
 * 在 dsh-go 主机上注册原生界面。
 * @param {object} ctx 已注入 dshGo 的 cordis 上下文
 * @param {{ playbookDir: string }} options
 */
export function attachDshGo(ctx, { playbookDir, rawConfig }) {
  const optional = (name) => (typeof ctx.get === 'function' ? ctx.get(name) : undefined)
  const isEn = (event) => String(event?.locale ?? '').startsWith('en')

  /** 当前会话的工作区绝对路径；拿不到返回 undefined。 */
  const workingDirOf = (scope) => {
    try {
      const agent = optional('agents')?.get?.(scope?.sessionId ?? '')
      if (agent === undefined) return undefined
      const dir = optional('workingDirectory')?.get?.(agent.session)
      return typeof dir === 'string' && dir !== '' ? dir : undefined
    } catch {
      return undefined
    }
  }

  const readState = async (scope) => {
    const dir = workingDirOf(scope)
    if (dir === undefined) return { state: 'no-workspace' }
    try {
      return { state: 'ok', dir, ...(await inspectWorkspace(playbookDir, dir)) }
    } catch (error) {
      return { state: 'error', message: String(error?.message ?? error) }
    }
  }

  const decisionState = (scope, key) => {
    const id = String(scope?.sessionId ?? '')
    let entry = sessions.get(id)
    if (entry === undefined || entry.key !== key) {
      entry = { key, map: new Map() }
      sessions.set(id, entry)
      // 长期运行的 App 会累积很多会话的决策状态：只保留最近 200 个
      if (sessions.size > 200) {
        const oldest = sessions.keys().next().value
        if (oldest !== id) sessions.delete(oldest)
      }
    }
    return entry
  }

  // 输入框上方的胶囊
  ctx.dshGo.on('open-playbook', () => ({ open: 'panel:playbook' }))

  ctx.dshGo.panel('playbook', {
    view: (scope, caps) => {
      const en = String(caps?.locale ?? '').startsWith('en')
      return {
        type: 'stack',
        title: en ? 'Collaboration playbook' : '多智能体协作规程',
        children: [
          {
            type: 'text',
            text: en
              ? 'Install the workflow into this workspace as AGENTS.md plus referenced docs, then the agent follows it every turn.'
              : '把工作流以 AGENTS.md + 引用文档的形式装进当前工作区，装好后 agent 每轮都会按它协作。',
          },
          {
            type: 'actions',
            items: [
              { label: en ? 'Install' : '安装到工作区', action: 'install', style: 'primary', icon: 'download' },
              { label: en ? 'Check conflicts' : '检查冲突…', action: 'open-conflicts', icon: 'todo' },
              { label: en ? 'Overwrite' : '覆盖式安装', action: 'force', icon: 'refresh' },
              { label: en ? 'Copy command' : '复制命令', action: 'copy', icon: 'copy' },
            ],
          },
          {
            type: 'callout',
            tone: 'info',
            text: en
              ? 'Existing files are never overwritten silently: check conflicts first, then decide per item.'
              : '不会静默覆盖：先点「检查冲突…」，再逐项决定覆盖或备份。',
          },
          {
            type: 'actions',
            items: [
              { label: en ? 'Read the core' : '读取核心全文', action: 'core', style: 'plain' },
              { label: en ? 'Paths' : '分册路径', action: 'paths', style: 'plain' },
              { label: en ? 'Settings' : '参数设置', action: 'open-settings', style: 'plain', icon: 'settings' },
            ],
          },
        ],
      }
    },
    actions: {
      install: (scope, event) => ({
        command: { name: 'atp', args: 'install' },
        toast: isEn(event) ? 'Install started; conflicts will be listed' : '已发起安装，冲突会在对话里列出',
      }),
      force: (scope, event) => ({
        command: { name: 'atp', args: 'install force' },
        toast: isEn(event) ? 'Overwrite install started (originals stashed)' : '已发起覆盖式安装（原件会暂存，可回滚）',
      }),
      'open-conflicts': (scope, event) => ({
        open: 'panel:conflicts',
        toast: isEn(event) ? 'Opened conflicts' : '已打开「处理同名文件」',
      }),
      'open-settings': (scope, event) => ({
        open: 'panel:settings',
        toast: isEn(event) ? 'Opened settings' : '已打开「协作规程参数」',
      }),
      core: (scope, event) => ({ command: { name: 'atp', args: 'core' }, toast: isEn(event) ? 'Core printed' : '已输出核心全文' }),
      paths: (scope, event) => ({ command: { name: 'atp', args: 'paths' }, toast: isEn(event) ? 'Paths listed' : '已列出分册路径' }),
      copy: (scope, event) => ({ copy: '/atp install', toast: isEn(event) ? 'Copied: /atp install' : '已复制：/atp install' }),
    },
  })

  // ── 参数设置面板（视图 v2：form + 输入控件，可写回）──────────────────
  // dsh-go 的 v2 视图支持 form / toggle / select / number / stepper 等输入控件，
  // 提交走 actions 回调；写回仍由 DSH 官方 config-editor 完成（原子 + HMR 生效）。
  // v2 表单控件的 value 会被 App 按 bind 解析成 `data.<path>`；没有 data 推送时
  // 真机上会显示 0 / 空白 / 「选择」而不是当前值（这条只有真机才看得出来）。
  const settingsEmitters = new Map()
  const settingsKey = (scope) => String(scope?.sessionId ?? '')
  const vmSpecs = () => viewModel(ctx, rawConfig).specs ?? []

  /** 当前会话工作区 + 该工作区生效参数。 */
  const settingsInfo = (scope) => {
    const dir = workingDirOf(scope)
    return { dir, ...resolveWorkspaceConfig(dir, rawConfig), native: nativeStatus(ctx, dir), layout: layoutStatus(dir ?? '') }
  }

  // 参数只按工作区生效：不提供任何"保存到别处"的选项，也没有全局配置的读写入口。
  const SETTINGS_KEYS = new Set(vmSpecs().map((spec) => spec.key))
  const settingsSpecs = () => vmSpecs().filter((spec) => SETTINGS_KEYS.has(spec.key))
  const settingsPayload = (values) => {
    const out = {}
    for (const spec of settingsSpecs()) {
      const v = values?.[spec.key]
      if (spec.key === 'systemOrder') out[spec.key] = String(v) // select 的选项值是字符串
      else if (spec.type === 'boolean') out[spec.key] = v !== false
      else if (spec.type === 'integer' || spec.type === 'number') out[spec.key] = Number(v)
      else out[spec.key] = String(v)
    }
    return out
  }
  const editableValues = (values) => {
    const out = {}
    for (const spec of settingsSpecs()) out[spec.key] = values?.[spec.key]
    return out
  }

  ctx.dshGo.panel('settings', {
    data: (scope, emit) => {
      const key = settingsKey(scope)
      settingsEmitters.set(key, emit)
      const push = (values) => {
        const info = settingsInfo(scope)
        emit(settingsPayload(values ?? info.values))
      }
      push()
      return () => {
        if (settingsEmitters.get(key) === emit) settingsEmitters.delete(key)
      }
    },
    view: (scope, caps) => {
      const en = String(caps?.locale ?? '').startsWith('en')
      const info = settingsInfo(scope)
      const draft = editableValues(info.values)
      const hasWorkspace = info.dir !== undefined
      const children = [
        {
          type: 'text',
          text: hasWorkspace
            ? (en
              ? 'These settings apply to the current workspace only.'
              : '参数只对当前工作区生效。')
            : (en
              ? 'Open a project in this conversation to configure its parameters.'
              : '请在这个对话里打开一个工作区后再设置参数。'),
        },
        {
          type: 'text',
          text: hasWorkspace
            ? (en
              ? `Workspace: ${info.dir}${info.hasOverride ? ' (custom values saved)' : ' (using defaults)'}`
              : `当前工作区：${info.dir}${info.hasOverride ? '（已保存自定义值）' : '（使用默认值）'}`)
            : '',
        },
        { type: 'text', text: en ? 'Re-read reminder' : '定期重读提醒', style: { weight: 'bold' } },
        {
          type: 'toggle',
          label: en ? 'Enabled' : '开启',
          bind: 'data.refreshEnabled',
          value: draft.refreshEnabled,
          readOnly: !hasWorkspace,
        },
        {
          type: 'stepper',
          label: en ? 'Interval (turns)' : '间隔（回合）',
          bind: 'data.refreshIntervalTurns',
          value: draft.refreshIntervalTurns,
          readOnly: !hasWorkspace,
        },
        { type: 'text', text: en ? 'Injection' : '注入方式', style: { weight: 'bold' } },
        {
          type: 'select',
          label: en ? 'Mode' : '方式',
          bind: 'data.injectMode',
          value: draft.injectMode,
          readOnly: !hasWorkspace,
          options: [
            { label: 'off', value: 'off' },
            { label: 'user', value: 'user' },
            { label: 'system', value: 'system' },
          ],
        },
        {
          type: 'select',
          label: en ? 'Position (system)' : 'system 内位置',
          bind: 'data.systemOrder',
          value: String(draft.systemOrder),
          readOnly: !hasWorkspace,
          options: (vmSpecs().find((spec) => spec.key === 'systemOrder')?.presets ?? []).map((item) => ({
            label: item.label,
            value: String(item.value),
          })),
        },
        {
          type: 'select',
          label: en ? 'Content' : '内容量',
          bind: 'data.injectContent',
          value: draft.injectContent,
          readOnly: !hasWorkspace,
          options: [
            { label: 'core', value: 'core' },
            { label: 'summary', value: 'summary' },
          ],
        },
        {
          type: 'number',
          label: en ? 'Max bytes' : '字节上限',
          bind: 'data.injectMaxBytes',
          value: draft.injectMaxBytes,
          readOnly: !hasWorkspace,
        },
        { type: 'text', text: en ? 'Scope' : '生效范围', style: { weight: 'bold' } },
        {
          type: 'toggle',
          label: en ? 'Apply to subagents' : '对子代理生效',
          bind: 'data.applyToSubagents',
          value: draft.applyToSubagents,
          readOnly: !hasWorkspace,
        },
        {
          type: 'toggle',
          label: en ? 'Apply to Team members' : '对团队协作成员生效',
          bind: 'data.applyToTeam',
          value: draft.applyToTeam,
          readOnly: !hasWorkspace,
        },
      ]
      // 输入控件必须放在 form 里：App 只收集 form 子节点的 bind 值，作为 submit 动作的 event.data。
      const form = {
        type: 'form',
        submit: 'save',
        submitLabel: en ? 'Save' : '保存并生效',
        children: children.splice(0),
      }
      children.push(form)
      if (draft.injectMode === 'system') {
        const native = info.native ?? {}
        const layout = info.layout ?? {}
        const files = Array.isArray(native.files) ? native.files : []
        let tone = 'warn'
        let hint
        if (layout.active === true) {
          tone = 'good'
          hint = en
            ? 'System layout enabled: the core was renamed to AGENTS.playbook.md, so the native loader no longer injects it; other instructions (~/.dsh/AGENTS.md, CLAUDE.md…) still come from the native loader.'
            : '已启用 system 布局：核心已改名 AGENTS.playbook.md，原生加载器不再注入它；~/.dsh/AGENTS.md、CLAUDE.md 等其它指令仍由原生注入。'
        } else if (native.conflict === true) {
          tone = 'bad'
          hint = en
            ? 'Native instructions loader is still on: this workspace will receive AGENTS.md twice (user + system). Disabling it also drops what that loader provides — ~/.dsh/AGENTS.md (phone runtime rules), nested/local AGENTS.md and CLAUDE.md, and file-change refresh. If unsure, prefer off (hand back to the native loader); only when you really need system position should you disable every agent-instructions entry in the profile.'
            : '检测到原生加载器仍开启：本工作区会收到两份 AGENTS.md（user + system）。可执行 /atp system on 启用 system 布局（核心改名 AGENTS.playbook.md，原生不再注入本规程，其它指令保留）；不建议禁用整个原生加载器。'
        } else if (native.known === true && native.enabled === false) {
          tone = 'good'
          hint = en
            ? 'Native instructions loader detected as disabled — no duplicate injection.'
            : '已检测到原生加载器已禁用，不会双份注入。'
        } else if (files.length === 0) {
          tone = 'info'
          hint = en
            ? 'No AGENTS.md / CLAUDE.md in this workspace, so the native loader will not inject here.'
            : '本工作区没有 AGENTS.md / CLAUDE.md，原生加载器不会注入。'
        } else {
          hint = en
            ? 'Could not confirm the native instructions loader state: verify it is disabled, otherwise you may get both copies.'
            : '无法确认原生加载器状态：请确认它已禁用，否则可能双份注入。'
        }
        children.push({ type: 'callout', tone, text: hint })
      }
      children.push({
        type: 'actions',
        items: [
          {
            label: en
              ? (info.hasOverride ? 'Clear workspace override' : 'Reset')
              : (info.hasOverride ? '清除本工作区覆盖' : '恢复默认'),
            action: 'reset',
            icon: 'refresh',
          },
        ],
      })
      children.push({
        type: 'keyValue',
        items: settingsSpecs().map((spec) => [
          spec.label,
          `${String(draft[spec.key])}${draft[spec.key] === spec.default ? '' : `  (默认 ${String(spec.default)})`}`,
        ]),
      })
      return { v: 2, type: 'stack', title: en ? 'Playbook settings' : '协作规程参数', accent: 'app', children }
    },
    actions: {
      save: async (scope, event) => {
        const info = settingsInfo(scope)
        if (info.dir === undefined) {
          return {
            toast: isEn(event) ? 'No workspace: open a project first' : '没有工作区：请先在这个对话里打开一个项目',
            refresh: true,
          }
        }
        const flat = {}
        const take = (key, value) => {
          if (!SETTINGS_KEYS.has(key)) return
          flat[key] = value
        }
        const collect = (source) => {
          if (source === null || source === undefined || typeof source !== 'object') return
          for (const [key, value] of Object.entries(source)) {
            if (key.startsWith('data.')) take(key.slice(5), value)
            else if (key === 'data' || key === 'values') collect(value)
            else take(key, value)
          }
        }
        collect(event?.data)
        collect(event?.value?.values)
        collect(event?.value)
        collect(event?.data?.values)
        if (Object.keys(flat).length === 0) {
          return { toast: isEn(event) ? 'Nothing to save' : '没有可保存的改动', refresh: true }
        }
        const saved = saveWorkspaceConfig(info.dir, flat)
        if (!saved.ok) {
          return { toast: isEn(event) ? `Save failed: ${saved.error}` : `保存失败：${saved.error}`, refresh: true }
        }
        syncLayoutWithMode(info.dir, saved.values)
        settingsEmitters.get(settingsKey(scope))?.({ ...saved.values })
        return {
          toast: isEn(event) ? 'Saved to this workspace' : '已保存到本工作区（立即生效）',
          refresh: true,
          patch: settingsPayload(saved.values),
        }
      },
      reset: (scope, event) => {
        const info = settingsInfo(scope)
        if (info.dir === undefined) {
          return { toast: isEn(event) ? 'No workspace: open a project first' : '没有工作区：请先在这个对话里打开一个项目', refresh: true }
        }
        if (info.hasOverride) {
          const cleared = clearWorkspaceConfig(info.dir)
          if (cleared) {
            syncLayoutWithMode(info.dir, resolveWorkspaceConfig(info.dir, rawConfig).values)
            const after = settingsInfo(scope)
            settingsEmitters.get(settingsKey(scope))?.()
            return {
              toast: isEn(event) ? 'Workspace override cleared' : '已清除本工作区覆盖，恢复默认值',
              refresh: true,
              patch: settingsPayload(after.values),
            }
          }
        }
        return { toast: isEn(event) ? 'Already using defaults' : '当前已是默认值', refresh: true }
      },
    },
  })

  ctx.dshGo.panel('conflicts', {
    view: (scope, caps) => {
      const en = String(caps?.locale ?? '').startsWith('en')
      return {
        type: 'stack',
        title: en ? 'Resolve conflicts' : '处理同名文件',
        children: [
          { type: 'text', text: { $: 'data.headline' } },
          {
            type: 'keyValue',
            items: [
              [en ? 'Workspace' : '工作区', { $: 'data.dir' }],
              [en ? 'Remaining' : '剩余', { $: 'data.remaining' }],
              [en ? 'Current' : '当前', { $: 'data.current' }],
            ],
          },
          { type: 'text', text: { $: 'data.reason' }, tone: 'muted' },
          {
            type: 'actions',
            items: [
              { label: en ? 'Overwrite' : '覆盖', action: 'overwrite', style: 'primary', icon: 'check' },
              { label: en ? 'Back up' : '备份', action: 'backup', icon: 'save' },
              { label: en ? 'Refresh' : '刷新', action: 'reload', style: 'plain', icon: 'refresh' },
            ],
          },
          { type: 'callout', tone: 'info', text: { $: 'data.hint' } },
        ],
      }
    },
    data: (scope, emit) => {
      // 桥接会缓存 data 的结果（Feed），refresh 只重取视图；文件变化必须靠再次 emit。
      // 面板打开期间每 4 秒重扫一次，关闭时（cleanup）停掉。
      let stopped = false
      const render = async () => {
        if (stopped) return
        try {
          await renderOnce()
        } catch {
          /* 面板轮询失败静默：下次再试，不影响主流程 */
        }
      }
      const renderOnce = async () => {
        if (stopped) return
        const got = await readState(scope)
        if (stopped) return
        if (got.state !== 'ok') {
          emit({
            headline:
              got.state === 'no-workspace'
                ? '拿不到当前工作区：请在这个对话里打开一个项目'
                : `扫描失败：${got.message ?? ''}`,
            dir: '—',
            remaining: '—',
            current: '—',
            reason: '',
            hint: '也可以直接用命令：/atp install',
          })
          return
        }
        const key = got.conflicts.map((c) => c.rel).join('|')
        const entry = decisionState(scope, key)
        const total = got.conflicts.length
        const pending = got.conflicts.map((c, i) => ({ ...c, index: i })).filter((c) => !entry.map.has(c.index))
        const current = pending[0]
        const notInstalled = total === 0 && got.installed === false
        const installedClean = total === 0 && got.installed === true
        emit({
          headline: notInstalled
            ? '未安装：点「安装到工作区」即可写入。'
            : installedClean
              ? '已安装，且内容与当前版本一致——重复安装不会改动任何文件。'
              : `共 ${total} 项冲突，已决定 ${total - pending.length} 项`,
          dir: got.dir,
          remaining: `${pending.length} / ${total}`,
          current: current === undefined ? '—' : `${current.index + 1}. ${current.rel}`,
          reason: current?.reason ?? '',
          hint: notInstalled
            ? '回到「协作规程」面板点「安装到工作区」。'
            : installedClean
              ? '想把文件强制刷成当前版本，用「协作规程」里的「覆盖式安装」。'
              : '每点一项即定案；全部定案后自动执行 /atp apply。改名=改你的文件名（内容保留），命令：/atp apply 1=改名:新名字',
        })
      }
      void render()
      const timer = setInterval(() => void render(), 4000)
      return () => {
        stopped = true
        clearInterval(timer)
      }
    },
    actions: {
      reload: (scope, event) => ({ refresh: true, toast: isEn(event) ? 'Re-checked' : '已重新检测' }),
      overwrite: (scope, event) => decide(scope, event, 'overwrite'),
      backup: (scope, event) => decide(scope, event, 'backup'),
    },
  })

  /** 记一项决策；全部定案后执行 `/atp apply`。 */
  async function decide(scope, event, action) {
    const got = await readState(scope)
    if (got.state !== 'ok') return { refresh: true, toast: isEn(event) ? 'Workspace unavailable' : '拿不到工作区' }
    const key = got.conflicts.map((c) => c.rel).join('|')
    const entry = decisionState(scope, key)
    const index = got.conflicts.map((_, i) => i).find((i) => !entry.map.has(i))
    if (index === undefined) {
      // 已经没有待定的项（例如连点两下）：不能只 refresh 就完事，那看起来像"点了没反应"
      return { refresh: true, toast: isEn(event) ? 'Nothing left to decide' : '没有待处理的冲突了' }
    }
    entry.map.set(index, action)
    const remaining = got.conflicts.filter((_, i) => !entry.map.has(i)).length
    if (remaining > 0) {
      return { refresh: true, toast: isEn(event) ? `Recorded #${index + 1}` : `已记下：第 ${index + 1} 项${SPEC_LABEL[action] ?? ''}` }
    }
    const decisions = got.conflicts.map((_, i) => entry.map.get(i) ?? 'overwrite')
    const args = applyArgs(got.conflicts.length, decisions)
    sessions.delete(String(scope?.sessionId ?? ''))
    return [
      { command: { name: 'atp', args } },
      { refresh: true },
      { toast: isEn(event) ? 'All decisions applied' : '已按你的决定执行安装' },
    ]
  }
}
