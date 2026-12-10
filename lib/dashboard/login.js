/**
 * QQ 开放平台（q.qq.com）登录态：扫码登录 / 开发者主体 / Cookie 持久化
 *
 *   GET https://q.qq.com/lite/create_session                          创建登录会话
 *   GET https://xui.ptlogin2.qq.com/ssl/ptqrshow?...                  二维码图片（并下发 qrsig）
 *   GET https://ssl.ptlogin2.qq.com/ptqrlogin?...                     轮询扫码结果
 *   GET https://q.qq.com/api/v3/login/bopen/developer_list               开发者主体列表（新版）
 *   POST https://q.qq.com/api/v3/login/switch_developer                  选定/切换主体（新版，表单）
 *   GET https://q.qq.com/api/v3/login/developer_list                     开发者主体列表（旧版，回退）
 *   GET https://q.qq.com/api/v3/login/pskey_login?developer_id=...       换取后台登录态（旧版，回退）
 *
 * 登录成功后 Cookie 写入 data/dashboard/cookie.json；
 * 校验发现登录态过期时自动删除该文件，前端据此回到扫码登录。
 */
import crypto from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { listBots, getCurrentAccount, OpenApiError } from "./api.js"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const COOKIE_FILE = path.join(HERE, "..", "..", "data", "dashboard", "cookie.json")

const QR_APPID = "1600001541"
const QR_DAID = "750"
const CREATE_SESSION_API = "https://q.qq.com/lite/create_session"
const QR_SHOW_API = "https://xui.ptlogin2.qq.com/ssl/ptqrshow"
const QR_LOGIN_API = "https://ssl.ptlogin2.qq.com/ptqrlogin"
const DEVELOPER_LIST_API = "https://q.qq.com/api/v3/login/bopen/developer_list"
const DEVELOPER_LIST_LEGACY_API = "https://q.qq.com/api/v3/login/developer_list"
const SWITCH_DEVELOPER_API = "https://q.qq.com/api/v3/login/switch_developer"
const PSKEY_LOGIN_API = "https://q.qq.com/api/v3/login/pskey_login"
const DASHBOARD_URL = "https://q.qq.com/qqbot/dashboard/"
const REFERER = "https://q.qq.com/"
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

// 只有这些登录态 Cookie 带显式过期时间时，才据此判定整体过期；避免被短效统计 Cookie 误判
const AUTH_COOKIE_NAMES = new Set([
  "uin", "p_uin", "skey", "p_skey", "pt4_token", "qlogin_uid", "qticket",
  "pt_login_sig", "developer_id_lite",
])

const sessions = new Map()

function hash33(str) {
  let e = 0
  for (let i = 0; i < str.length; i++) e += (e << 5) + str.charCodeAt(i)
  return e & 0x7fffffff
}

/** 取回响应里全部 Set-Cookie（兼容没有 Headers.getSetCookie 的环境） */
function setCookieHeaders(headers) {
  if (typeof headers.getSetCookie === "function") {
    try { return headers.getSetCookie() } catch { /* 落到兜底解析 */ }
  }
  const raw = headers.get("set-cookie")
  if (!raw) return []
  const ATTR = /^(expires|max-age|domain|path|secure|httponly|samesite|priority|partitioned)$/i
  const chunks = []
  for (const part of String(raw).split(/,\s*/)) {
    const m = part.match(/^\s*([A-Za-z0-9_.-]+)\s*=/)
    if (m && !ATTR.test(m[1]) && chunks.length) chunks.push(part)
    else if (chunks.length) chunks[chunks.length - 1] += ", " + part
    else chunks.push(part)
  }
  return chunks
}

export class CookieJar {
  constructor(cookieString = "") {
    this.cookies = []
    if (cookieString) this.seed(cookieString)
  }

  /** 从「name=value; name2=value2」还原（已保存的扁平 Cookie，无 domain 信息） */
  seed(str) {
    for (const part of String(str || "").split(";")) {
      const i = part.indexOf("=")
      if (i <= 0) continue
      const name = part.slice(0, i).trim()
      if (!name) continue
      this.set(name, part.slice(i + 1).trim(), "q.qq.com")
    }
    return this
  }

  set(name, value, domain = "q.qq.com", opts = {}) {
    const cookie = {
      name, value, domain,
      path: opts.path || "/",
      expires: opts.expires || 0,
    }
    const old = this.cookies.findIndex(
      c => c.name === name && c.domain === domain && c.path === cookie.path,
    )
    if (old >= 0) this.cookies[old] = cookie
    else this.cookies.push(cookie)
    return this
  }

  /** 从 fetch 响应收集 Set-Cookie */
  add(res, url) {
    let host = "q.qq.com"
    try { host = new URL(url).hostname } catch { /* 保持默认 */ }
    for (const raw of setCookieHeaders(res.headers)) {
      const [pair, ...attrs] = raw.split(";")
      const index = pair.indexOf("=")
      if (index <= 0) continue
      const cookie = {
        name: pair.slice(0, index).trim(),
        value: pair.slice(index + 1).trim(),
        domain: "",
        path: "/",
        expires: 0,
      }
      for (const attr of attrs) {
        const [k, ...v] = attr.trim().split("=")
        const key = k.toLowerCase()
        const value = v.join("=")
        if (key === "domain") cookie.domain = value.replace(/^\./, "")
        else if (key === "path") cookie.path = value
        else if (key === "max-age") cookie.expires = Date.now() + Number(value) * 1000
        else if (key === "expires") cookie.expires = Date.parse(value) || 0
      }
      if (!cookie.domain) cookie.domain = host
      const old = this.cookies.findIndex(
        c => c.name === cookie.name && c.domain === cookie.domain && c.path === cookie.path,
      )
      if (cookie.expires && cookie.expires < Date.now()) {
        if (old >= 0) this.cookies.splice(old, 1)
        continue
      }
      if (old >= 0) this.cookies[old] = cookie
      else this.cookies.push(cookie)
    }
  }

  /** 按域名/路径生成某次请求的 Cookie 头（与官方上游一致：保留全部匹配项及原始顺序） */
  header(url) {
    let hostname = "q.qq.com"
    let pathname = "/"
    try { ({ hostname, pathname } = new URL(url)) } catch { /* 保持默认 */ }
    return this.cookies
      .filter(c => {
        const domain = String(c.domain || "").replace(/^\./, "")
        return (hostname === domain || hostname.endsWith(`.${domain}`)) && pathname.startsWith(c.path || "/")
      })
      .map(c => `${c.name}=${c.value}`)
      .join("; ")
  }

  /** 后台接口统一使用的扁平 Cookie（按名称去重，保留最早下发的值） */
  all() {
    const seen = new Set()
    const out = []
    for (const c of this.cookies) {
      if (seen.has(c.name)) continue
      seen.add(c.name)
      out.push(`${c.name}=${c.value}`)
    }
    return out.join("; ")
  }

  get(name) {
    return this.cookies.find(c => c.name === name)
  }

  /** 登录态 Cookie 中最早的过期时间；都是会话 Cookie 时返回 0 */
  authExpiry() {
    const list = this.cookies
      .filter(c => AUTH_COOKIE_NAMES.has(c.name) && c.expires > 0)
      .map(c => c.expires)
    return list.length ? Math.min(...list) : 0
  }
}

/** 带 CookieJar 的请求：手工跟随跳转，避免登录态丢失 */
async function request(jar, url, options = {}, redirect = 0) {
  const { timeout = 15000, ...opt } = options
  const headers = { "User-Agent": UA, ...(opt.headers || {}) }
  const cookie = jar.header(url)
  if (cookie) headers.Cookie = cookie
  const res = await fetch(url, {
    ...opt, headers, redirect: "manual",
    signal: AbortSignal.timeout(timeout),
  })
  jar.add(res, url)
  if ([301, 302, 303, 307, 308].includes(res.status) && redirect < 8) {
    const location = res.headers.get("location")
    if (location) {
      return request(jar, new URL(location, url).href,
        { ...opt, method: "GET", body: undefined, timeout }, redirect + 1)
    }
  }
  return res
}

async function createSession(jar) {
  const res = await request(jar, CREATE_SESSION_API, {
    headers: { Accept: "application/json", Referer: REFERER },
  })
  let data
  try { data = await res.json() } catch { throw new Error("创建登录会话失败：返回内容不是 JSON") }
  const sessionId = data?.data?.session_id || data?.session_id
  if (!sessionId) throw new Error(`创建登录会话失败：${JSON.stringify(data).slice(0, 200)}`)
  return sessionId
}

/** 解析官方 developer_list 返回（新版 bopen 与旧版结构一致） */
function parseDeveloperList(list) {
  const developers = []
  for (const group of list?.developers || []) {
    for (const item of group.items || []) {
      developers.push({
        id: String(item.id),
        name: item.name === "快速注册开发者" ? "未认证主体" : (item.name || ""),
        mail: item.regMail || "",
        type: item.type ?? group.typeId,
        group: group.typeName || item.group || "",
        status: item.status,
        logo: item.logo || "",
        superAdminUin: item.superAdminUin || "",
        lastLoginTime: item.lastLoginTime || "",
      })
    }
  }
  return developers
}

/** 新版 bopen 接口优先，旧接口回退 */
async function requestDeveloperList(jar) {
  const errors = []
  for (const api of [DEVELOPER_LIST_API, DEVELOPER_LIST_LEGACY_API]) {
    try {
      const res = await request(jar, api, {
        headers: { Accept: "application/json", Referer: REFERER },
      })
      let list
      try { list = await res.json() } catch { throw new Error("返回内容不是 JSON") }
      if (list?.res?.ret !== 0) throw new Error(String(list?.res?.msg || list?.res?.ret))
      const developers = parseDeveloperList(list)
      if (!developers.length) throw new Error("列表为空")
      return developers
    } catch (err) {
      errors.push(`${api.split("/").pop()}: ${err.message}`)
    }
  }
  throw new Error(`获取开发者主体列表失败：${errors.join("；")}`)
}

/** 新版：表单 POST 选定/切换开发者主体 */
async function requestSwitchDeveloper(jar, developerId) {
  const res = await request(jar, SWITCH_DEVELOPER_API, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Referer: REFERER,
    },
    body: new URLSearchParams({ target_developer_id: String(developerId) }).toString(),
  })
  let data
  try { data = await res.json() } catch { throw new Error("切换主体返回异常") }
  const ret = data?.ret ?? data?.res?.ret
  if (ret != null && Number(ret) !== 0) throw new Error(String(data?.msg || data?.res?.msg || ret))
  return true
}

/** 旧版：pskey_login 换取后台登录态 */
async function requestPskeyLogin(jar, developerId) {
  const url = `${PSKEY_LOGIN_API}?developer_id=${encodeURIComponent(developerId)}` +
    `&url=${encodeURIComponent(DASHBOARD_URL)}`
  await request(jar, url, { headers: { Referer: REFERER } })
}

/** 绑定开发者主体：两个接口都尝试以收齐登录态 Cookie，任一成功即可 */
async function bindDeveloper(jar, developerId) {
  jar.cookies = jar.cookies.filter(c => c.name !== "developer_id_lite")
  jar.set("developer_id_lite", String(developerId), "q.qq.com")
  let primaryOk = false
  try {
    await requestSwitchDeveloper(jar, developerId)
    primaryOk = true
  } catch { /* 回退旧接口 */ }
  try {
    await requestPskeyLogin(jar, developerId)
  } catch (err) {
    if (!primaryOk) throw err
  }
}

// ==================== Cookie 持久化（data/dashboard/cookie.json） ====================

export async function getCookieRecord() {
  try {
    const data = JSON.parse(await fs.readFile(COOKIE_FILE, "utf8"))
    if (!data || typeof data.cookie !== "string" || !data.cookie.trim()) return null
    return data
  } catch {
    return null
  }
}

export async function getCookieString() {
  return (await getCookieRecord())?.cookie || ""
}

let writeLock = Promise.resolve()
async function writeCookieRecord(record) {
  const run = async () => {
    await fs.mkdir(path.dirname(COOKIE_FILE), { recursive: true })
    const tmp = `${COOKIE_FILE}.tmp`
    await fs.writeFile(tmp, JSON.stringify(record, null, 2), { mode: 0o600 })
    await fs.rename(tmp, COOKIE_FILE)
  }
  const p = writeLock.then(run, run)
  writeLock = p.catch(() => {})
  return p
}

/** 删除过期/失效的 Cookie 文件 */
export async function clearCookieRecord() {
  await fs.rm(COOKIE_FILE, { force: true })
}

export async function logout() {
  await clearCookieRecord()
}

/** 对外可见的登录状态（不把 Cookie 明文返回给浏览器） */
function publicRecord(rec) {
  return {
    loggedIn: true,
    savedAt: rec.savedAt || 0,
    expiresAt: rec.expiresAt || 0,
    nickname: rec.nickname || "",
    developer: rec.developer || null,
    developers: rec.developers || [],
    account: rec.account || null,
    source: rec.source || "qr",
  }
}

/**
 * 检查登录态：无 Cookie / Cookie 显式过期 / 接口判定登录失效时自动删除 cookie.json。
 * probe=true 时先用 get_audit_developer_info 拿真实 developer_id，再用新版 list_bots 校验并返回机器人列表。
 */
export async function checkLogin({ probe = true } = {}) {
  const rec = await getCookieRecord()
  if (!rec) return { loggedIn: false, reason: "missing" }
  if (rec.expiresAt && rec.expiresAt <= Date.now()) {
    await clearCookieRecord()
    return { loggedIn: false, expired: true, reason: "expired" }
  }
  if (!probe) return publicRecord(rec)

  let account = rec.account || null
  let warning = ""
  let authErr = null
  try {
    account = await getCurrentAccount(rec.cookie)
  } catch (err) {
    if (err?.expired) authErr = err
    else warning = `获取当前开发者信息失败：${err.message}`
  }
  const developerId = account?.developerId || rec.developer?.id || ""
  try {
    const bots = await listBots(rec.cookie, developerId)
    if (account) {
      rec.account = account
      if (account.developerId && rec.developers?.length) {
        const hit = rec.developers.find(d => String(d.id) === String(account.developerId))
        if (hit) rec.developer = hit
      }
      await writeCookieRecord(rec)
    }
    return { ...publicRecord(rec), account, bots, warning }
  } catch (err) {
    if (err?.expired || authErr) {
      await clearCookieRecord()
      return {
        loggedIn: false, expired: true, reason: "expired",
        error: err?.message || authErr?.message,
      }
    }
    // 网络抖动等临时错误不删除 Cookie
    return { ...publicRecord(rec), account, warning: warning || `登录态校验失败：${err.message}` }
  }
}

// ==================== 扫码登录 ====================

export async function startQrLogin() {
  const id = crypto.randomUUID()
  const jar = new CookieJar()
  const sessionId = await createSession(jar)
  const u1 = `https://q.qq.com/h5/ptlogin-callback.html?session_id=${sessionId}&_wv=16777218`
  const qrUrl = `${QR_SHOW_API}?appid=${QR_APPID}&e=2&l=M&s=3&d=72&v=4&t=${Math.random()}` +
    `&daid=${QR_DAID}&pt_3rd_aid=0&u1=${encodeURIComponent(u1)}`
  const res = await request(jar, qrUrl, { headers: { Referer: REFERER } })
  if (!res.ok) throw new Error(`生成二维码失败：HTTP ${res.status}`)
  const buffer = Buffer.from(await res.arrayBuffer())
  const qrsig = jar.get("qrsig")?.value || ""
  if (!qrsig) throw new Error("二维码 Cookie 获取失败")
  sessions.set(id, { id, jar, qrsig, u1, sessionId, createdAt: Date.now() })
  for (const [key, value] of sessions) {
    if (Date.now() - value.createdAt > 10 * 60 * 1000) sessions.delete(key)
  }
  return { id, image: `data:image/png;base64,${buffer.toString("base64")}`, expiresIn: 120 }
}

export async function pollQrLogin(id) {
  const session = sessions.get(id)
  if (!session) throw new Error("二维码会话不存在或已过期")
  const token = hash33(session.qrsig)
  const url = `${QR_LOGIN_API}?u1=${encodeURIComponent(session.u1)}&ptqrtoken=${token}` +
    "&ptredirect=1&h=1&t=1&g=1&from_ui=1&ptlang=2052" +
    `&action=0-0-${Date.now()}&js_ver=10233&js_type=1` +
    `&login_sig=${encodeURIComponent(session.jar.get("pt_login_sig")?.value || "")}` +
    `&pt_uistyle=40&aid=${QR_APPID}&daid=${QR_DAID}&pt_3rd_aid=0`
  const res = await request(session.jar, url, { headers: { Referer: "https://xui.ptlogin2.qq.com/" } })
  const text = await res.text()
  const match = text.match(/ptuiCB\(([^)]*)\)/)
  if (!match) throw new Error("无法解析登录返回")
  const args = match[1].split(",").map(s => s.trim().replace(/^'|'$/g, ""))
  const code = args[0]
  const redirect = args[2]
  const message = args[4] || ""
  const nickname = args[5] || ""
  if (code === "66") return { status: "waiting", message: "二维码未失效，等待扫码" }
  if (code === "67") return { status: "scanned", message: "已扫码，请在手机上确认" }
  if (code === "65") return { status: "expired", message: "二维码已失效，请刷新" }
  if (code !== "0") return { status: "error", message: message || `登录失败（${code}）` }

  if (redirect) await request(session.jar, redirect, { headers: { Referer: REFERER } })
  const developers = await requestDeveloperList(session.jar)
  if (!developers.length) return { status: "error", message: "该 QQ 没有可用的开发者主体" }
  session.developers = developers
  session.nickname = nickname
  session.status = "developers"
  return {
    status: "developers",
    message: "请选择要登录的开发者主体",
    nickname,
    developers,
  }
}

/** 选择开发者主体 → switch_developer / pskey_login → 保存 Cookie 到 data/dashboard/cookie.json */
export async function selectDeveloper(id, developerId) {
  const session = sessions.get(id)
  if (!session) throw new Error("二维码会话不存在或已过期")
  if (!session.developers?.length) throw new Error("请先完成扫码登录")
  const developer = session.developers.find(item => String(item.id) === String(developerId))
  if (!developer) throw new Error("开发者主体不存在")
  await bindDeveloper(session.jar, developer.id)
  const rec = {
    cookie: session.jar.all(),
    savedAt: Date.now(),
    expiresAt: session.jar.authExpiry(),
    nickname: session.nickname || "",
    developer,
    developers: session.developers,
    account: null,
    source: "qr",
  }
  if (!rec.cookie) throw new Error("登录成功但未获取到 Cookie")
  try { rec.account = await getCurrentAccount(rec.cookie) } catch { /* 由 checkLogin 补齐 */ }
  await writeCookieRecord(rec)
  sessions.delete(id)
  return {
    status: "success",
    message: "登录成功",
    nickname: rec.nickname,
    developer,
    developers: rec.developers,
    ...publicRecord(rec),
  }
}

/** 刷新已登录 QQ 名下的开发者主体列表 */
export async function refreshDevelopers() {
  const rec = await getCookieRecord()
  if (!rec) throw new OpenApiError("未登录 QQ 开放平台", { expired: true })
  const jar = new CookieJar(rec.cookie)
  let developers = []
  let warning = ""
  try {
    developers = await requestDeveloperList(jar)
  } catch (err) {
    warning = err.message
  }
  if (!developers.length) {
    return { developers: rec.developers || [], developer: rec.developer || null, warning }
  }
  const next = {
    ...rec,
    cookie: jar.all(),
    developers,
    developer: developers.find(d => String(d.id) === String(rec.account?.developerId || rec.developer?.id)) || developers[0],
    expiresAt: jar.authExpiry() || rec.expiresAt || 0,
  }
  try { next.account = await getCurrentAccount(next.cookie) } catch { /* 保留旧值 */ }
  await writeCookieRecord(next)
  return { developers, developer: next.developer, account: next.account || null, warning }
}

/** 切换已选择的开发者主体（新版 switch_developer，并覆盖保存 Cookie） */
export async function switchDeveloper(developerId) {
  const rec = await getCookieRecord()
  if (!rec) throw new OpenApiError("未登录 QQ 开放平台", { expired: true })
  const jar = new CookieJar(rec.cookie)
  let developers = rec.developers || []
  let developer = developers.find(d => String(d.id) === String(developerId))
  if (!developer) {
    developers = await requestDeveloperList(jar)
    developer = developers.find(d => String(d.id) === String(developerId))
  }
  if (!developer) throw new Error("开发者主体不存在或已失效")
  await bindDeveloper(jar, developer.id)
  const cookie = jar.all()
  const next = {
    ...rec,
    cookie,
    developers,
    developer,
    savedAt: Date.now(),
    expiresAt: jar.authExpiry() || rec.expiresAt || 0,
  }
  try {
    next.account = await getCurrentAccount(cookie)
  } catch {
    // 用户信息接口不可用时也要让 developerId 指向刚切换的主体，否则 bot 列表会取错主体
    next.account = {
      ...(rec.account || {}),
      developerId: String(developer.id),
      subjectName: developer.name || next.account?.subjectName || "",
      subjectEmail: developer.mail || next.account?.subjectEmail || "",
    }
  }
  await writeCookieRecord(next)
  return publicRecord(next)
}

/** 手动粘贴的 Cookie：先校验可用再落盘（校验失败不覆盖已有登录态） */
export async function importCookie(cookie) {
  const value = String(cookie || "").trim().replace(/^Cookie:\s*/i, "")
  if (!value) throw new Error("Cookie 为空")
  let account = null
  let developerId = ""
  try {
    account = await getCurrentAccount(value)
    developerId = account?.developerId || ""
  } catch (err) {
    if (err?.expired) throw err
  }
  await listBots(value, developerId)
  const jar = new CookieJar(value)
  const developers = await requestDeveloperList(jar).catch(() => [])
  const developer = developers.find(d => String(d.id) === String(developerId)) || developers[0] || null
  const rec = {
    cookie: jar.all(),
    savedAt: Date.now(),
    expiresAt: jar.authExpiry(),
    nickname: "",
    developer,
    developers,
    account,
    source: "manual",
  }
  await writeCookieRecord(rec)
  return publicRecord(rec)
}
