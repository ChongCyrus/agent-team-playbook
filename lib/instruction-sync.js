/**
 * 指令文件“会话外改动”的自动提醒（A+B 方案里的 B）。
 *
 * 原生 `dsh-agent-instructions` 是 **touch-driven**：外部（bash/脚本/编辑器）改了
 * `AGENTS.md` / `CLAUDE.md` 后，它要等到下一次成功的 fs 读写或会话恢复才刷新。
 * 本模块在 pre-step 里比较这些文件的 mtime/size：一旦发现会话外改动，就插一条**很短**的
 * user 消息到**本步决策**，提醒 agent 用 fs 工具 read 一次（读一行即可）——读动作会触发原生同步。
 *
 * 约束：
 *   - 只在 `injectMode: off`（交回原生加载器）时启用；user/system 模式由本插件注入最新核心，不需要。
 *   - 只在装了规程的工作区启用；子代理/队友仍受作用范围开关约束。
 *   - 同一处改动只提醒一次；下一次改动再提醒。
 *   - 任何失败静默降级，不影响正常对话。
 */
import { readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { decideScope, cwdOf, isPlaybookInstalled, watchAgentTeams } from './scope.js'
import { resolveWorkspaceConfig } from './workspace-config.js'
import { loadMessageFactory } from './refresh-attach.js'
import { layoutCoreFor } from './layout.js'
import { insertAfterClaimed } from './pre-step.js'

const SRC = 'agent-team-playbook-sync'

/** 会触发原生加载器刷新的指令文件（工作区 + 全局）。 */
function watchedFiles(cwd, env = process.env) {
  if (typeof cwd !== 'string' || cwd === '') return []
  const names = new Set(['AGENTS.md', 'CLAUDE.md', 'AGENTS.local.md', 'CLAUDE.local.md'])
  const out = []
  for (const name of names) out.push(path.join(cwd, name))
  // system 布局下核心叫 AGENTS.playbook.md（off 模式一般不会出现；防御性纳入）
  const core = layoutCoreFor(cwd)
  if (core !== 'AGENTS.md') out.push(path.join(cwd, core))
  const dshHome = env.DSH_HOME || path.join(env.HOME ?? '', '.dsh')
  out.push(path.join(dshHome, 'AGENTS.md'))
  const agentsHome = env.DSH_AGENTS_HOME || path.join(env.HOME ?? '', '.agents')
  out.push(path.join(agentsHome, 'AGENTS.md'))
  return [...new Set(out)]
}

/** 文件戳：内容 sha1（同一毫秒内等长修改也能识别；指令文件很小，代价可忽略）；缺失记为 missing。 */
function stampOf(file) {
  try {
    const info = statSync(file)
    if (!info.isFile()) return 'missing'
    return createHash('sha1').update(readFileSync(file)).digest('hex')
  } catch {
    return 'missing'
  }
}

function snapshot(cwd) {
  const map = new Map()
  for (const file of watchedFiles(cwd)) map.set(file, stampOf(file))
  return map
}

/** 对比两份快照，返回发生变化的文件（新增/改动/删除）。 */
function changedBetween(previous, current) {
  const changed = []
  for (const [file, stamp] of current) {
    if (previous.get(file) !== stamp) changed.push(file)
  }
  return changed
}

/**
 * 挂载“会话外改动”提醒。返回 disposer。
 * @param ctx cordis 上下文
 * @param rawConfig 插件 raw config
 */
export async function attachInstructionSync(ctx, rawConfig) {
  if (typeof ctx.on !== 'function') return undefined
  const createUserMessage = await loadMessageFactory()
  const agentTeams = watchAgentTeams(ctx)
  const baseline = new WeakMap() // agent -> Map<file, stamp>
  const notified = new WeakMap() // agent -> Map<file, stamp>
  const lastNoticeTurn = new WeakMap() // agent -> turn（同一轮最多提醒一次，避免连续编辑刷屏）

  const handler = async (payload, next) => {
    const decision = await next()
    try {
      if (decision?.kind === 'reject') return decision
      const { agent } = payload ?? {}
      if (agent === undefined || agent.inbox === undefined) return decision
      const cwd = cwdOf(agent)
      if (!isPlaybookInstalled(cwd)) return decision
      const effective = resolveWorkspaceConfig(cwd, rawConfig)
      // user/system 模式由本插件注入最新核心，不需要这条提醒
      if (effective.values.injectMode !== 'off') return decision
      if (!decideScope(agent, effective.values, agentTeams.service).ok) return decision

      const current = snapshot(cwd)
      const previous = baseline.get(agent)
      baseline.set(agent, current)
      if (previous === undefined) return decision // 第一次只建立基线

      const changed = changedBetween(previous, current)
      if (changed.length === 0) return decision
      const last = notified.get(agent) ?? new Map()
      const fresh = changed.filter((file) => last.get(file) !== current.get(file))
      if (fresh.length === 0) return decision

      // 原生加载器已经在本步刷新过指令（通常是 fs 工具改的）→ 不需要提醒。
      // 只认“更新/新增/移除”类消息；首次基线（Instructions from: ...）不算刷新。
      const msgText = (message) => (Array.isArray(message?.content)
        ? message.content.map((part) => part?.text ?? '').join('')
        : typeof message?.content === 'string' ? message.content : '')
      const nativeUpdated = [...(Array.isArray(decision?.messages) ? decision.messages : []), ...(Array.isArray(payload?.messages) ? payload.messages : [])]
        .some((message) => message?.source?.kind === 'agent-instructions'
          && /Updated instructions from:|Additional instructions from:|Instructions removed:/.test(msgText(message)))
      if (nativeUpdated) {
        for (const file of fresh) last.set(file, current.get(file))
        notified.set(agent, last)
        return decision
      }

      // 同一轮最多提醒一次：连续多步编辑不刷屏；改动会留到下一轮再合并提醒
      const turn = Number.isFinite(payload?.turn) ? payload.turn : undefined
      if (turn !== undefined && lastNoticeTurn.get(agent) === turn) {
        // 把本轮已观察到的最新状态从基线里“退回”，让下一轮仍能检测到这批改动并提醒
        const base = baseline.get(agent)
        if (base !== undefined) for (const file of fresh) base.delete(file)
        return decision
      }

      for (const file of fresh) last.set(file, current.get(file))
      notified.set(agent, last)
      if (turn !== undefined) lastNoticeTurn.set(agent, turn)

      const names = fresh.map((file) => path.relative(cwd, file) || file).join('、')
      const text = [
        '<system-reminder>',
        `检测到指令文件在会话外被修改：${names}`,
        '原生加载器只在成功的 fs 读写/会话恢复后同步；请用 fs 工具 `read` 一次其中任一文件（读一行即可），再继续手上的工作。',
        '</system-reminder>',
      ].join('\n')
      const pending = [
        ...(payload?.messages ?? []),
        ...(decision?.messages ?? []),
        ...(agent.inbox?.nextStep ?? []),
      ].some((m) => m?.source?.kind === SRC)
      if (pending) return decision
      return insertAfterClaimed(decision, payload?.messages, createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: SRC, form: 'notice' },
      }))
    } catch (error) {
      ctx.logger?.warn?.(`agent-team-playbook: 指令同步提醒失败（${error?.message ?? error}）`)
      return decision
    }
  }

  const dispose = ctx.on('agent/pre-step', handler)
  return () => {
    try {
      if (typeof dispose === 'function') dispose()
    } catch {
      /* 卸载失败不影响主流程 */
    }
    ctx.off?.('agent/pre-step', handler)
  }
}
