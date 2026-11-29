// 协作规程（agent-team-playbook）的 dsh-go 原生界面小插件。
// App 只画 package.json 里 dshGo 声明的内容；这里的处理在引擎（Node）里执行。
export const name = 'local-atp'

export function apply(ctx) {
  // 仅在有 dsh-go 桥接的主机上出现；写 ['dshGo']，不要写 ['dshGo?']。
  ctx.inject(['dshGo'], (ctx) => {
    const zh = (event) => !String(event?.locale ?? '').startsWith('en')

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
                ? 'Install the workflow into this workspace as AGENTS.md plus docs, then the agent follows it every turn.'
                : '把工作流以 AGENTS.md + 引用文档的形式装进当前工作区，装好后 agent 每轮都会按它协作。',
            },
            {
              type: 'keyValue',
              items: [
                [en ? 'Source' : '来源', 'agent-team-playbook'],
                [en ? 'Command' : '命令', '/atp'],
              ],
            },
            {
              type: 'actions',
              items: [
                { label: en ? 'Install' : '安装到工作区', action: 'install', style: 'primary', icon: 'download' },
                { label: en ? 'Overwrite' : '覆盖式安装', action: 'force', icon: 'refresh' },
                { label: en ? 'Copy command' : '复制命令', action: 'copy', icon: 'copy' },
              ],
            },
            {
              type: 'callout',
              tone: 'info',
              text: en
                ? 'Existing files are never overwritten silently: the command lists conflicts and you decide per item.'
                : '不会静默覆盖：已有同名文件时命令会列出冲突，由你逐项决定（覆盖 / 备份 / 改名）。',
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
        // 执行斜杠命令：在当前对话里跑 /atp 的安装流程，冲突时会列出清单
        install: (scope, event) => ({
          command: { name: 'atp', args: 'install' },
          toast: zh(event) ? '已发起安装，冲突会在对话里列出' : 'Install started; conflicts will be listed',
        }),
        force: (scope, event) => ({
          command: { name: 'atp', args: 'install force' },
          toast: zh(event) ? '已发起覆盖式安装（原件会暂存，可回滚）' : 'Overwrite install started (originals are stashed)',
        }),
        core: (scope, event) => ({
          command: { name: 'atp', args: 'core' },
          toast: zh(event) ? '已输出核心全文' : 'Core text printed',
        }),
        paths: (scope, event) => ({
          command: { name: 'atp', args: 'paths' },
          toast: zh(event) ? '已列出分册路径' : 'Volume paths listed',
        }),
        copy: (scope, event) => ({
          copy: '/atp install',
          toast: zh(event) ? '已复制 /atp install' : 'Copied /atp install',
        }),
      },
    })
  })
}
