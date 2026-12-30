/**
 * 把附加消息放进**当前这一步**的 `agent/pre-step` 决策里。
 *
 * 以前这些提醒通过 `agent.inbox.prepend('next-step', …)` 排队，结果用户消息
 * 先被消费、模型先分析/执行一轮，提醒才在后面的 step 或下一轮出现——与
 * 触发它的用户消息脱节。DSH 原生加载器（dsh-agent-instructions）的做法是
 * 返回 `{...decision, messages}`，并插在**本步已 claim 的消息之后**；这里
 * 沿用同一语义，保证提醒/注入与触发它的用户消息在同一次模型请求里。
 *
 * @param {object} decision `next()` 返回的 pre-step 决策
 * @param {object[]|undefined} claimed 本步从 inbox claim 的输入消息
 * @param {object} message 要插入的消息
 * @returns {object} 新的决策
 */
export function insertAfterClaimed(decision, claimed, message) {
  if (decision === undefined || decision === null || decision.kind === 'reject') return decision
  const messages = Array.isArray(decision.messages) ? decision.messages : []
  const claimedList = Array.isArray(claimed) ? claimed : []
  let last = -1
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (claimedList.includes(messages[i])) {
      last = i
      break
    }
  }
  const at = last + 1
  return {
    ...decision,
    messages: [...messages.slice(0, at), message, ...messages.slice(at)],
  }
}
