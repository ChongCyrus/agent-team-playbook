// 协作规程（agent-team-playbook）的 dsh-go 原生界面小插件。
//
// 这个插件**只做桥接**，不重复实现任何后端逻辑：
//   · 冲突扫描     ← agentTeamPlaybook.scan(cwd)          （Cordis 插件的服务）
//   · apply 参数   ← agentTeamPlaybook.applyArgs(count, 决策)（同一套编号规则）
//   · 真正执行     ← command 效果跑 /atp install|apply     （同一条命令链路）
// 工作区路径取自引擎的 agents + workingDirectory 服务。
export const name = 'local-atp'

/** 每个会话的决策状态：sessionId -> { key, map: Map<冲突序号, 'overwrite'|'backup'> } */
const sessions = new Map()

export function apply(ctx) {
  // 仅在有 dsh-go 桥接的主机上出现；写 ['dshGo']，不要写 ['dshGo?']。
  ctx.inject(['dshGo'], (ctx) => {
    const optional = (name) => (typeof ctx.get === 'function' ? ctx.get(name) : undefined)
    const isEn = (event) => String(event?.locale ?? '').startsWith('en')

    /** 当前会话的工作区绝对路径；拿不到返回 undefined。 */
    const workingDirOf = (scope) => {
      try {
        const agents = optional('agents')
        const wd = optional('workingDirectory')
        const agent = agents?.get?.(scope?.sessionId ?? '')
        if (agent === undefined) return undefined
        const dir = wd?.get?.(agent.session)
        return typeof dir === 'string' && dir !== '' ? dir : undefined
      } catch {
        return undefined
      }
    }

    /** 读工作区状态（后端服务 inspect：冲突 + 是否已安装）；返回结构化状态供视图使用。 */
    const readConflicts = async (scope) => {
      const svc = optional('agentTeamPlaybook')
      if (svc === undefined) return { state: 'service-missing' }
      const dir = workingDirOf(scope)
      if (dir === undefined) return { state: 'no-workspace' }
      try {
        const info = typeof svc.inspect === 'function' ? await svc.inspect(dir) : { conflicts: await svc.scan(dir), installed: false }
        return { state: 'ok', dir, conflicts: info.conflicts ?? [], installed: info.installed === true, svc }
      } catch (error) {
        return { state: 'error', message: String(error?.message ?? error) }
      }
    }

    /** 当前会话的决策容器；冲突清单变化时自动失效，避免序号错位。 */
    const decisionState = (scope, key) => {
      const id = String(scope?.sessionId ?? '')
      let entry = sessions.get(id)
      if (entry === undefined || entry.key !== key) {
        entry = { key, map: new Map() }
        sessions.set(id, entry)
      }
      return entry
    }

    // 输入框上方的胶囊：打开面板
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
        'open-conflicts': () => ({ open: 'panel:conflicts' }),
        core: (scope, event) => ({ command: { name: 'atp', args: 'core' }, toast: isEn(event) ? 'Core printed' : '已输出核心全文' }),
        paths: (scope, event) => ({ command: { name: 'atp', args: 'paths' }, toast: isEn(event) ? 'Paths listed' : '已列出分册路径' }),
        copy: (scope, event) => ({ copy: '/atp install', toast: isEn(event) ? 'Copied /atp install' : '已复制 /atp install' }),
      },
    })

    // ── 冲突面板：一次一项，全部定案后执行 /atp apply ──────────────────────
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
      data: async (scope, emit) => {
        const got = await readConflicts(scope)
        if (got.state !== 'ok') {
          emit({
            headline:
              got.state === 'service-missing'
                ? '后端插件未就绪：请先安装 dsh-agent-team-playbook 插件'
                : got.state === 'no-workspace'
                  ? '拿不到当前工作区：请在这个对话里打开一个项目'
                  : `扫描失败：${got.message ?? ''}`,
            dir: '—',
            remaining: '—',
            current: '—',
            reason: '',
            hint: '也可以直接用命令：/atp install',
          })
          return () => {}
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
              : '每点一项即定案；全部定案后自动执行 /atp apply。要改名请用命令：/atp apply 1=改名:新名字',
        })
        return () => {}
      },
      actions: {
        reload: () => ({ refresh: true }),
        overwrite: (scope, event) => decide(scope, event, 'overwrite'),
        backup: (scope, event) => decide(scope, event, 'backup'),
      },
    })

    /** 记一项决策；全部定案后用后端的 applyArgs 生成参数并执行。 */
    async function decide(scope, event, action) {
      const got = await readConflicts(scope)
      if (got.state !== 'ok') {
        return { refresh: true, toast: isEn(event) ? 'Workspace unavailable' : '拿不到工作区' }
      }
      const key = got.conflicts.map((c) => c.rel).join('|')
      const entry = decisionState(scope, key)
      const index = got.conflicts.map((_, i) => i).find((i) => !entry.map.has(i))
      if (index === undefined) return { refresh: true }
      entry.map.set(index, action)
      const remaining = got.conflicts.filter((_, i) => !entry.map.has(i)).length
      if (remaining > 0) {
        const label = action === 'backup' ? '备份' : '覆盖'
        return { refresh: true, toast: isEn(event) ? `Recorded #${index + 1}` : `已记下：第 ${index + 1} 项${label}` }
      }
      const decisions = got.conflicts.map((_, i) => entry.map.get(i) ?? 'overwrite')
      const args = got.svc.applyArgs(got.conflicts.length, decisions)
      sessions.delete(String(scope?.sessionId ?? ''))
      return [
        { command: { name: 'atp', args } },
        { refresh: true },
        { toast: isEn(event) ? 'All decisions applied' : '已按你的决定执行安装' },
      ]
    }
  })
}
