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
import { viewModel, saveValues, resetValues } from './config-store.js'
import { SPEC_BY_KEY } from './config-schema.js'
import { detectInstallation } from './scope.js'
import { clearWorkspaceConfig, resolveWorkspaceConfig, saveWorkspaceConfig } from './workspace-config.js'

/** 最近一次后台保存/恢复失败的原因（写配置触发 HMR 会重载面板，失败只能下次打开时提示）。 */
let lastConfigError = ''


/** 后台执行配置写入：写配置会触发 HMR 重载插件，动作若等写完再返回，回执会丢（真机提示「未保存」）。
 *  因此先回执、后台写；失败原因留给下次打开面板提示。 */
function writeConfigInBackground(scope, run, onDone) {
  void Promise.resolve()
    .then(run)
    .then((result) => {
      if (result?.ok) {
        lastConfigError = ''
        onDone?.(result)
      } else {
        lastConfigError = String(result?.error ?? 'unknown')
      }
    })
    .catch((error) => {
      lastConfigError = String(error?.message ?? error)
    })
}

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
  /** 面板数据模型的统一形状（v2 表单按 data.<key> 绑定）。 */
  const settingsPayload = (values, dir) => ({
    refreshEnabled: values.refreshEnabled === true,
    refreshIntervalTurns: Number(values.refreshIntervalTurns),
    injectMode: String(values.injectMode),
    systemOrder: String(values.systemOrder),
    injectContent: String(values.injectContent),
    injectMaxBytes: Number(values.injectMaxBytes),
    applyToSubagents: values.applyToSubagents !== false,
    applyToTeam: values.applyToTeam !== false,
    saveTarget: dir === undefined ? 'global' : 'workspace',
  })

  /** 当前会话工作区 + 该工作区生效参数（全局 config 叠加工作区覆盖）。 */
  const settingsInfo = (scope) => {
    const dir = workingDirOf(scope)
    return { dir, ...resolveWorkspaceConfig(dir, rawConfig) }
  }

  ctx.dshGo.panel('settings', {
    data: (scope, emit) => {
      const key = settingsKey(scope)
      settingsEmitters.set(key, emit)
      const push = (values) => {
        const info = settingsInfo(scope)
        emit(settingsPayload(values ?? info.values, info.dir))
      }
      push()
      return () => {
        if (settingsEmitters.get(key) === emit) settingsEmitters.delete(key)
      }
    },
    view: (scope, caps) => {
      const en = String(caps?.locale ?? '').startsWith('en')
      const vm = viewModel(ctx, rawConfig)
      const info = settingsInfo(scope)
      const draft = { ...info.values }
      const writable = vm.writable
      const children = [
        ...(lastConfigError === ''
          ? []
          : [{
              type: 'callout',
              tone: 'bad',
              text: en ? `Last save failed: ${lastConfigError}` : `上次保存失败：${lastConfigError}（重新打开本面板可再试）`,
            }]),
        {
          type: 'text',
          text: writable
            ? (en ? 'Changes are saved through DSH config editor (atomic, rollback on failure) and applied via HMR.' : '改完点保存：走 DSH 官方配置写入（原子、失败回滚），并由 HMR 自动应用。')
            : (en ? `Read-only on this host: ${vm.readOnlyReason ?? ''}` : `当前主机只读：${vm.readOnlyReason ?? ''}`),
        },
        {
          type: 'text',
          text: info.dir === undefined
            ? (en ? 'No workspace in this session: saving writes the global config.' : '当前会话没有工作区：保存会写入全局配置。')
            : (en
              ? `Scope: this workspace only — ${info.dir}${info.hasOverride ? ' (currently overrides global values)' : ' (currently using global values; saving creates an override)'}`
              : `作用范围：仅本工作区 —— ${info.dir}${info.hasOverride ? '（当前已覆盖全局值）' : '（当前用全局值，保存后创建本工作区覆盖）'}`),
        },
        {
          type: 'select',
          label: en ? 'Save to' : '保存到',
          bind: 'data.saveTarget',
          value: info.dir === undefined ? 'global' : 'workspace',
          readOnly: info.dir === undefined,
          options: [
            { label: en ? 'This workspace' : '本工作区', value: 'workspace' },
            { label: en ? 'Global (all workspaces)' : '全局（所有工作区）', value: 'global' },
          ],
        },
        { type: 'text', text: en ? 'Re-read reminder' : '定期重读提醒', style: { weight: 'bold' } },
        {
          type: 'toggle',
          label: en ? 'Enabled' : '开启',
          bind: 'data.refreshEnabled',
          value: draft.refreshEnabled,
          readOnly: !writable,
        },
        {
          type: 'stepper',
          label: en ? 'Interval (turns)' : '间隔（回合）',
          bind: 'data.refreshIntervalTurns',
          value: draft.refreshIntervalTurns,
          readOnly: !writable,
        },
        { type: 'text', text: en ? 'Injection' : '注入方式', style: { weight: 'bold' } },
        {
          type: 'select',
          label: en ? 'Mode' : '方式',
          bind: 'data.injectMode',
          value: draft.injectMode,
          readOnly: !writable,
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
          readOnly: !writable,
          options: [
            { label: '-1000', value: '-1000' },
            { label: '0', value: '0' },
            { label: '100 (default)', value: '100' },
            { label: '500', value: '500' },
            { label: '600', value: '600' },
            { label: '9000', value: '9000' },
          ],
        },
        {
          type: 'select',
          label: en ? 'Content' : '内容量',
          bind: 'data.injectContent',
          value: draft.injectContent,
          readOnly: !writable,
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
          readOnly: !writable,
        },
        { type: 'text', text: en ? 'Scope' : '生效范围', style: { weight: 'bold' } },
        {
          type: 'toggle',
          label: en ? 'Apply to subagents' : '对子代理生效',
          bind: 'data.applyToSubagents',
          value: draft.applyToSubagents,
          readOnly: !writable,
        },
        {
          type: 'toggle',
          label: en ? 'Apply to Team members' : '对团队协作成员生效',
          bind: 'data.applyToTeam',
          value: draft.applyToTeam,
          readOnly: !writable,
        },
      ]
      // 输入控件必须放在 form 里：App 只收集 form 子节点的 bind 值，作为 submit 动作的 event.data。
      // （真机实测：直接把控件放 stack 里，点保存会得到空数据 → 「没有可保存的改动」）
      const form = {
        type: 'form',
        submit: 'save',
        submitLabel: en ? 'Save' : '保存并生效',
        children: children.splice(0),
      }
      children.push(form)
      if (draft.injectMode === 'system') {
        children.push({
          type: 'callout',
          tone: 'warn',
          text: en
            ? 'With system mode, disable dsh-agent-instructions in the profile (disabled: true) or you will get both.'
            : '选 system 时请在 profile 里把 dsh-agent-instructions 设为 disabled: true，否则会双份注入。',
        })
      }
      children.push({
        type: 'actions',
        items: [
          // v2 的按钮外观由 App 统一控制，写 style: 'primary' 会被忽略（检查器会提示），故不写
          { label: en ? (info.hasOverride ? 'Clear workspace override' : 'Reset') : (info.hasOverride ? '清除本工作区覆盖' : '恢复默认'), action: 'reset', icon: 'refresh' },
        ],
      })
      children.push({
        type: 'keyValue',
        items: [
          ...vm.specs.map((spec) => [
            spec.label,
            `${String(draft[spec.key])}${draft[spec.key] === spec.default ? '' : `  (默认 ${String(spec.default)})`}`,
          ]),
          ...(info.hasOverride
            ? [['全局值', vm.specs.map((spec) => `${spec.label}=${String(info.globalValues[spec.key])}`).join('，')]]
            : []),
        ],
      })
      // accent: 'app' → 用宿主 App 的强调色，深浅主题下对比度都由 App 保证
      return { v: 2, type: 'stack', title: en ? 'Playbook settings' : '协作规程参数', accent: 'app', children }
    },
    actions: {
      save: async (scope, event) => {
        const guard = viewModel(ctx, rawConfig)
        const info = settingsInfo(scope)
        // v2 form 的数据在 event.data 里；**只接受已知参数名**（App 可能附带表单元数据，
        // 直接透传会被参数校验拒掉，用户看到"保存失败"却不知道原因）
        // 真机实测：v2 form 的 submit 数据在 `event.value.values`，键形如 `data.refreshEnabled`；
        // 不同 App 版本还可能放在 event.data / event.data.values 或直接平铺，这里统一兼容。
        const flat = {}
        const take = (key, value) => {
          if (key === 'saveTarget') {
            flat.saveTarget = value === 'global' ? 'global' : 'workspace'
            return
          }
          if (!SPEC_BY_KEY.has(key)) return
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
        const merged = flat
        if (Object.keys(merged).length === 0) {
          // 表单没带任何已知参数（例如只有 App 元数据）：别谎报"已保存"
          return { toast: isEn(event) ? 'Nothing to save' : '没有可保存的改动', refresh: true }
        }
        const key = settingsKey(scope)
        const target = merged.saveTarget === 'global' || info.dir === undefined ? 'global' : 'workspace'
        delete merged.saveTarget
        if (target === 'workspace') {
          // 按工作区保存：写我们自己的覆盖文件，不走 profile 配置，因此不触发热重载、立即生效
          const saved = saveWorkspaceConfig(info.dir, merged)
          if (!saved.ok) {
            return { toast: isEn(event) ? `Save failed: ${saved.error}` : `保存失败：${saved.error}`, refresh: true }
          }
          settingsEmitters.get(key)?.({ ...saved.values })
          return {
            toast: isEn(event) ? 'Saved to this workspace' : '已保存到本工作区（立即生效）',
            refresh: true,
            patch: settingsPayload(saved.values, info.dir),
          }
        }
        if (!guard.writable) {
          return { toast: isEn(event) ? `Read-only: ${guard.readOnlyReason ?? ''}` : `当前主机只读：${guard.readOnlyReason ?? ''}`, refresh: true }
        }
        writeConfigInBackground(scope, () => saveValues(ctx, merged), (r) => settingsEmitters.get(key)?.({ ...r.values }))
        return {
          toast: isEn(event) ? 'Saved; applying…' : '已保存，正在生效…',
          refresh: true,
          patch: settingsPayload({ ...info.values, ...merged }, info.dir),
        }
      },
      reset: (scope, event) => {
        const guard = viewModel(ctx, rawConfig)
        const info = settingsInfo(scope)
        if (info.dir !== undefined && info.hasOverride) {
          const cleared = clearWorkspaceConfig(info.dir)
          if (cleared) {
            settingsEmitters.get(settingsKey(scope))?.()
            const after = settingsInfo(scope)
            return {
              toast: isEn(event) ? 'Workspace override cleared' : '已清除本工作区覆盖，回到全局值',
              refresh: true,
              patch: settingsPayload(after.values, after.dir),
            }
          }
        }
        if (!guard.writable) {
          return { toast: isEn(event) ? `Read-only: ${guard.readOnlyReason ?? ''}` : `当前主机只读：${guard.readOnlyReason ?? ''}`, refresh: true }
        }
        const key = settingsKey(scope)
        writeConfigInBackground(scope, () => resetValues(ctx), () => settingsEmitters.get(key)?.({}))
        return {
          toast: isEn(event) ? 'Resetting…' : '已恢复默认，正在生效…',
          refresh: true,
        }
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
