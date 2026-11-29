/**
 * HTTP 准入校验（trust fence）——插件自己注册的路由必须自己把关。
 *
 * 为什么需要：`webServer.register({kind:'prefix'})` 的路由按「最长前缀优先」派发，
 * 我们的 `/api/agent-team-playbook/...` 比内核的 `/api` 更长，因此会**抢在**
 * connection 服务的准入检查之前执行。若不自行校验，同一台机器上任意浏览器页面
 * 都能直接调用（跨站请求、Origin 不匹配都不拦）。
 *
 * 两层，依次尝试：
 *   1. 组合里存在 `connection` 服务时，使用内核自己的准入判定
 *      （`admit(req)` 返回 `{rejection}`，旧版本宿主用 `requestRejection(req)` 返回裸状态码）；
 *   2. 否则用结构复刻：只允许 loopback Host、拒绝跨站请求、Origin/Referer 必须与 Host 同源
 *      （桌面端 `dsh-app://app` 中继的 Referer 例外）。
 *
 * 思路与 `dsh-get-it-for-free` 的 src/trust.js 一致；此处按本插件需要精简重写。
 */

const LOOPBACK_NAMES = new Set(['127.0.0.1', '[::1]', '::1', 'localhost'])

/**
 * 把 connection 服务包装成 `{admit}` 视图。
 * 传入 thunk：服务可能在插件加载之后才发布，必须按请求重新读取。
 * @param {object|(() => object|undefined)} service
 * @returns {{admit?: (req: object) => ({rejection: number}|undefined)}}
 */
export function connectionAdmissionView(service) {
  return {
    get admit() {
      const current = typeof service === 'function' ? service() : service
      if (current === undefined || current === null) return undefined
      if (typeof current.admit !== 'function' && typeof current.requestRejection === 'function') {
        return (req) => {
          const status = current.requestRejection(req)
          return status === undefined ? undefined : { rejection: status }
        }
      }
      if (typeof current.admit !== 'function') return undefined
      return (req) => current.admit(req)
    },
  }
}

/**
 * 判定一次请求。
 * @param {import('node:http').IncomingMessage} req
 * @param {object} [connection] 准入视图（可省略）
 * @param {(d: {status: number, source: string, reason: string}) => void} [onRejection] 仅固定字段，不含请求内容
 * @returns {number|undefined} 拒绝用的 HTTP 状态码；`undefined` 表示放行
 */
export function rejectionFor(req, connection, onRejection) {
  let decision
  try {
    const admit = connection?.admit
    if (typeof admit === 'function') {
      const admission = admit(req)
      const status = admission && typeof admission === 'object' ? admission.rejection : undefined
      if (status === undefined) return undefined
      decision = { status, source: 'connection', reason: 'host-rejected' }
    }
  } catch {
    // 宿主服务异常时绝不跳过浏览器认证：按 503 拒绝
    decision = { status: 503, source: 'connection', reason: 'admission-error' }
  }
  if (decision === undefined) {
    const reason = structuralReason(req)
    if (reason === undefined) return undefined
    decision = { status: 403, source: 'structural', reason }
  }
  try {
    onRejection?.(decision)
  } catch {
    /* 诊断是旁路；打日志失败不改变 HTTP 结论 */
  }
  return decision.status
}

/** 不看连接服务时的结构判定：只放行同源 loopback 请求。 */
function structuralReason(req) {
  const headers = req?.headers ?? {}
  const host = authorityOf(headers.host, 'http')
  if (host === null || !LOOPBACK_NAMES.has(host.hostname)) return 'host-not-loopback'
  const site = String(headers['sec-fetch-site'] ?? '').toLowerCase()
  if (site === 'cross-site') return 'cross-site'
  for (const header of ['origin', 'referer']) {
    const raw = headers[header]
    if (typeof raw !== 'string' || raw.trim() === '') continue
    if (header === 'referer' && isDesktopRelayReferer(raw)) {
      // 桌面端转发时保留这个 Referer：它不是 Origin 授权，也不能覆盖宿主的认证结论
      if (headers.origin !== undefined || headers['sec-fetch-site'] !== undefined) return 'desktop-relay-markers'
      continue
    }
    const authority = authorityOf(raw.trim())
    if (authority === null) return `${header}-invalid`
    if (authority.scheme !== host.scheme || authority.hostname !== host.hostname || authority.port !== host.port) {
      return `${header}-mismatch`
    }
  }
  return undefined
}

/** 只认桌面端自己的应用页，不接受任意自定义协议页。 */
function isDesktopRelayReferer(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'dsh-app:' && url.hostname === 'app' && url.port === ''
      && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

/** 拆 `Host/Origin/Referer` 为 {scheme, hostname, port}；端口按协议补默认值。 */
function authorityOf(value, defaultScheme) {
  if (typeof value !== 'string' || value.trim() === '') return null
  let url
  try {
    url = new URL(value.includes('://') ? value.trim() : `${defaultScheme ?? 'http'}://${value.trim()}`)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  const port = url.port === '' ? (url.protocol === 'https:' ? '443' : '80') : url.port
  return { scheme: url.protocol.replace(':', ''), hostname: url.hostname.toLowerCase(), port }
}
