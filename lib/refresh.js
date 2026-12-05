/**
 * 定期「重读规程」提醒 —— 解决 AGENTS.md 常驻上下文过长导致的注意力衰减。
 *
 * 设计约束（先调查再实现，见 docs/workflow/decisions.md）：
 * 1. **不拆内置加载器** `@deepseek-ai/dsh-agent-instructions`：它负责文件发现、多层级
 *    叠加、预算截断、内容去重、变更刷新，且注入的消息是「带来源的可重放 user/message」，
 *    对压缩与 KV cache 友好。自己重写会丢掉这些。
 * 2. **只做加法**：本模块在 `agent/pre-step` 里观察轮次，到点往 inbox 前置一条
 *    带来源的 user/message，提示 agent「该重读分册了」。不改内置消息、不改 role。
 * 3. **不依赖私有 API**：只用公开的 `agent/inbox` 与消息结构；任何服务缺失都静默降级。
 *
 * 与内置插件的分工：
 *   内置 = 「一开始把规则给你」（加载）
 *   本模块 = 「过一阵提醒你回去查」（对抗遗忘）
 */

/** 默认最小间隔（**回合 / turn**，不是工具调用步数 step）。 */
export const DEFAULT_INTERVAL = 7

/** 生成提醒文案（面向 agent，含"为什么"和"怎么做"）。 */
export function buildReminder({ interval, playbookRef }) {
  const lines = [
    '<system-reminder>',
    `你已经连续工作了 ${interval} 轮以上。**不要凭记忆或印象回答细节**——规程细节写在分册里，记忆会漂移。`,
    '',
    '现在按实际任务需要去读对应分册（读文件，而不是回忆）：',
    '- 要调度/安排任务 → `03-流水线.md` §3.3 + `02-调度与节奏详解.md`',
    '- 要审计 → `03-流水线.md` S4（含 12 项清单与分级去向）',
    '- 要写任务书 → `04-任务书模板.md`；要管任务板 → `05-任务板.md`',
    '- 要做交互/度量/复盘 → `07-用户交互与度量.md`',
    '- 要查反模式/速查 → `08-反模式与速查.md`',
    playbookRef === undefined ? '' : `- 分册绝对路径可用 \`/atp paths\` 查；核心全文 \`/atp core\``,
    '',
    '**只读你当前需要的那些**，不必全读；读完再继续手上的工作。',
    '如果你确信不需要更多细节，回一句「已核对分册：<读了哪个>」再继续。',
    '</system-reminder>',
  ]
  return lines.filter((line) => line !== '').join('\n')
}

/** 每轮的计数值：WeakMap<agent, number>，不阻碍 agent 回收。 */
const counters = new WeakMap()

/**
 * 判断当前这一步是否该提醒。
 * @param agent 当前 agent
 * @param interval 最小间隔
 * @returns 需要提醒时返回 { count, message-less } 描述
 */
export function tick(agent, interval) {
  const next = (counters.get(agent) ?? 0) + 1
  counters.set(agent, next)
  if (next < interval) return undefined
  counters.set(agent, 0)
  return { count: next }
}

/** 测试/诊断用：读当前计数。 */
export function currentCount(agent) {
  return counters.get(agent) ?? 0
}

/** 测试用：清零。 */
export function resetCount(agent) {
  counters.delete(agent)
}
