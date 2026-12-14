/**
 * QQ 开放平台后台「其他接口」（不含 SDK 的机器人消息接口、登录接口、运营数据接口）
 *
 *   GET  https://q.qq.com/api/v3/login/bopen/developer_list              开发者主体列表（见 login.js）
 *   POST https://q.qq.com/api/v3/login/switch_developer                   切换开发者主体（见 login.js）
 *   POST https://q.qq.com/bopen/v2/get_audit_developer_info               当前登录用户 / 真实 developer_id
 *   POST https://q.qq.com/cgi-bin/v2/info/list_bots                        机器人列表（新版，必须带 developer_id + filter）
 *   GET  https://bot.q.qq.com/cgi-bin/v2/info/list_bots                    机器人列表（旧版，回退用）
 *   POST https://bot.q.qq.com/cgi-bin/v2/bot_scope_manager/bot_group_list/query  机器人可加入的群列表
 *   POST https://bot.q.qq.com/cgi-bin/v2/datareport/query                 运营数据（定义见 datareport.js）
 *
 */
export const LIST_BOTS_API = "https://q.qq.com/cgi-bin/v2/info/list_bots"
export const LIST_BOTS_LEGACY_API = "https://bot.q.qq.com/cgi-bin/v2/info/list_bots"
export const GET_ACCOUNT_API = "https://q.qq.com/bopen/v2/get_audit_developer_info"
export const BOT_GROUP_LIST_API = "https://bot.q.qq.com/cgi-bin/v2/bot_scope_manager/bot_group_list/query"
export const DATAREPORT_API = "https://bot.q.qq.com/cgi-bin/v2/datareport/query"

const REFERER = "https://q.qq.com/qqbot/dashboard/"
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

/** 官方前端 Axios 拦截器里的登录失效业务码 */
const AUTH_RETCODES = new Set([-10001, -10002, 10004])

/** 后台接口错误；expired=true 表示登录态失效，调用方应清除 Cookie */
export class OpenApiError extends Error {
  constructor(message, { expired = false, retcode } = {}) {
    super(message)
    this.name = "OpenApiError"
    this.expired = expired
    this.retcode = retcode
  }
}

const AUTH_MSG = /未登录|登录失效|登录过期|登录态|重新登录|请先登录|身份.*过期|鉴权失败|鉴权参数|无权限|session.*(invalid|expired)|unauthor|login required|invalid cookie/i

/** 判定接口返回是否属于「登录态失效」 */
export function isAuthFailure({ status, data, msg = "", retcode } = {}) {
  if (status === 401 || status === 403) return true
  const ret = retcode ?? data?.retcode ?? data?.ret ?? data?.res?.ret ?? data?.common?.code ?? data?.code
  if (ret != null && AUTH_RETCODES.has(Number(ret))) return true
  const text = String(msg || data?.msg || data?.message || data?.res?.msg || data?.common?.msg || "")
  if (AUTH_MSG.test(text)) return true
  if (ret != null && Number(ret) !== 0 && /cookie|token|ticket|login|auth|登录|会话/i.test(text)) return true
  return false
}

/** 开放平台后台通用请求（手工处理跳转，跳转/HTML 一律视为登录态失效） */
export async function requestOpen(url, { method = "GET", cookie = "", body, form, headers = {}, timeout = 15000 } = {}) {
  const h = { Accept: "application/json", Referer: REFERER, "User-Agent": UA, ...headers }
  if (cookie) h.Cookie = cookie
  let payload
  if (form !== undefined) {
    h["Content-Type"] = "application/x-www-form-urlencoded"
    payload = new URLSearchParams(form).toString()
  } else if (body !== undefined) {
    h["Content-Type"] = "application/json"
    payload = JSON.stringify(body)
  }
  const res = await fetch(url, {
    method, headers: h, body: payload,
    redirect: "manual",
    signal: AbortSignal.timeout(timeout),
  })
  let data = null
  try { data = await res.json() } catch { data = null }
  return { res, data }
}

/** 校验返回：retcode/ret/res.ret 必须为 0 */
export function ensureOk(res, data, what) {
  const redirected = [301, 302, 303, 307, 308].includes(res.status)
  if (res.status === 401 || res.status === 403 || redirected || !data) {
    throw new OpenApiError(`${what}失败：登录态已失效`, { expired: true })
  }
  const retcode = data.retcode ?? data.ret ?? data?.res?.ret
  if (retcode != null && Number(retcode) !== 0) {
    const msg = String(data.msg || data.message || data?.res?.msg || retcode)
    throw new OpenApiError(`${what}失败：${msg}`, {
      expired: isAuthFailure({ status: res.status, data, msg, retcode }),
      retcode,
    })
  }
  return data
}

/**
 * 当前登录用户与开发者主体信息。
 * 官方前端用它拿 developer_id（list_bots 的必填参数），页面侧栏也展示这些信息。
 */
export async function getCurrentAccount(cookie = "") {
  if (!cookie) throw new OpenApiError("未登录 QQ 开放平台", { expired: true })
  const { res, data } = await requestOpen(GET_ACCOUNT_API, { method: "POST", cookie, body: {} })
  if (!data || [301, 302, 303, 307, 308].includes(res.status)) {
    throw new OpenApiError("获取当前开发者信息失败：登录态已失效", { expired: true })
  }
  if (res.status === 401 || res.status === 403) {
    throw new OpenApiError("获取当前开发者信息失败：登录态已失效", { expired: true })
  }
  const code = data.common?.code
  const ret = data.res?.ret
  if ((code != null && Number(code) !== 0) || (ret != null && Number(ret) !== 0)) {
    const msg = String(data.common?.msg || data.res?.msg || ret || code)
    throw new OpenApiError(`获取当前开发者信息失败：${msg}`, {
      expired: isAuthFailure({ status: res.status, data, msg, retcode: code ?? ret }),
      retcode: code ?? ret,
    })
  }
  const info = data.audit_developer_info || {}
  const profile = info.user_profile || {}
  const dev = info.developer_info || {}
  let avatar = String(profile.avatar_url || "")
  if (avatar && !/^https?:\/\//i.test(avatar)) {
    try { avatar = new URL(avatar, "https://q.qq.com").href } catch { /* 原样返回 */ }
  }
  return {
    name: String(profile.nick_name || "").trim() || "-",
    qq: String(profile.mask_uin || ""),
    avatar,
    developerId: String(dev.id || ""),
    subjectType: dev.subject_type,
    subjectName: String(dev.subject_name || ""),
    subjectEmail: String(dev.subject_email || ""),
    userType: info.user_type,
    adminUin: String(dev.admin_uin || ""),
  }
}

/** 官方 bot_status / online_state / user_type 枚举 → 前端字段 */
function normalizeBot(b) {
  const status = Number(b.bot_status ?? 1)
  const onlineState = Number(b.online_state?.online_state ?? 0)
  const stats = b.statistics_data || {}
  return {
    ...b,
    appid: String(b.bot_appid ?? b.appid ?? ""),
    uin: String(b.bot_uin ?? b.uin ?? ""),
    name: b.bot_name || b.name || "",
    avatar: b.bot_avatar || "",
    desc: b.bot_desc || "",
    // online_state: 0 未知 / 1 在线 / 2 离线；老数据没有该字段时用 bot_status 兜底
    online: onlineState === 1 || (onlineState === 0 && status === 1),
    status,
    banned: status === 4,
    revoking: status === 2,
    role: Number(b.user_type || 0),
    groups: Number(stats.existing_groups || 0),
    friends: Number(stats.stock_added_friends || 0),
  }
}

/**
 * 当前开发者主体名下的机器人列表。
 * 新版必须 POST 且带 developer_id + filter；旧版 GET 仅作回退。
 */
export async function listBots(cookie = "", developerId = "") {
  if (!cookie) throw new OpenApiError("未登录 QQ 开放平台", { expired: true })
  const body = {
    ...(developerId ? { developer_id: String(developerId) } : {}),
    filter: { create_remain: 1, online_state: 1, page_limit: 100 },
  }
  const attempts = [
    { url: LIST_BOTS_API, method: "POST", body },
    { url: LIST_BOTS_LEGACY_API, method: "POST", body },
    { url: LIST_BOTS_LEGACY_API, method: "GET" },
  ]
  let lastErr = null
  for (const a of attempts) {
    try {
      const { res, data } = await requestOpen(a.url, { method: a.method, cookie, body: a.body })
      const json = ensureOk(res, data, "获取机器人列表")
      return (json.data?.bots || []).map(normalizeBot)
    } catch (err) {
      lastErr = err
    }
  }
  if (lastErr?.expired) {
    throw new OpenApiError(`登录态已失效：${lastErr.message}`, { expired: true })
  }
  throw lastErr || new Error("获取机器人列表失败")
}

/** 某机器人可加入的群列表（分页拉全） */
export async function listBotGroups(appid, cookie = "") {
  if (!appid) return []
  if (!cookie) throw new OpenApiError("未登录 QQ 开放平台", { expired: true })
  const groups = []
  let paging = ""
  for (let page = 0; page < 30; page++) {
    const { res, data } = await requestOpen(BOT_GROUP_LIST_API, {
      method: "POST",
      cookie,
      body: { bot_appid: Number(appid), paging_cookie: paging, page_size: 100 },
    })
    let json
    try {
      json = ensureOk(res, data, "获取机器人群列表")
    } catch (err) {
      if (page === 0) throw err
      break
    }
    const box = json.data || {}
    for (const g of box.groups || []) {
      if (g.group_id) groups.push({
        group_id: String(g.group_id),
        name: g.group_name || "",
        in_group: !!g.in_group,
      })
    }
    paging = box.next_paging_cookie || ""
    if (!box.has_more || !paging) break
  }
  return groups
}
