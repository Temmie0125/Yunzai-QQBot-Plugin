/**
 * QQ 开放平台运营数据接口
 *
 *   POST https://bot.q.qq.com/cgi-bin/v2/datareport/query
 *   body: { bot_appid: Number, data_range: 0|1|2 (7/14/30天), data_type: 4 }
 *   返回：developer_metrics_data / guild_data / msg_data / group_data / friend_data
 *
 * 官方只提供最近 30 天，故始终按 30 天拉取并落盘；本月 / 总览 / 自定义范围基于本地历史过滤。
 */
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { requestOpen, ensureOk, OpenApiError, DATAREPORT_API } from "./api.js"
import { getCookieString } from "./login.js"

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** 可用环境变量覆盖历史文件路径（便于测试或自定义存储位置） */
const HISTORY_FILE = process.env.QQBOT_STATS_HISTORY
  ? path.resolve(process.env.QQBOT_STATS_HISTORY)
  : path.join(HERE, "..", "..", "data", "dashboard", "stats-history.json")
/** 历史文件里的元数据键：记录每个机器人最后一次从开放平台拉取数据的日期 */
const META_KEY = "_meta"

export const STATS_API = DATAREPORT_API
export const STATS_API_QQQ = "https://q.qq.com/cgi-bin/v2/datareport/query"
export const statsRange = { "7d": 0, "14d": 1, "30d": 2 }

const num = v => +(v || 0)
let historyCache = null

async function loadHistory() {
  if (historyCache) return historyCache
  try { historyCache = JSON.parse(await fs.readFile(HISTORY_FILE, "utf8")) } catch { historyCache = {} }
  return historyCache
}

/** 历史数据只在按天刷新 / 强制刷新成功后写入，没有任何定时写盘任务 */
async function saveHistory() {
  try {
    await fs.mkdir(path.dirname(HISTORY_FILE), { recursive: true })
    const tmp = `${HISTORY_FILE}.tmp`
    await fs.writeFile(tmp, JSON.stringify(historyCache || {}))
    await fs.rename(tmp, HISTORY_FILE)
  } catch { /* 历史写盘失败不影响本次查询 */ }
}

/** 某机器人最后一次从开放平台拉取并落盘的日期 YYYYMMDD */
async function getLastRefresh(appid) {
  const all = await loadHistory()
  return all[META_KEY]?.lastRefresh?.[String(appid)] || ""
}

async function markRefreshed(appid, day) {
  const all = await loadHistory()
  const meta = all[META_KEY] || (all[META_KEY] = { lastRefresh: {} })
  meta.lastRefresh ||= {}
  meta.lastRefresh[String(appid)] = day
  await saveHistory()
}

async function mergeHistory(appid, rows) {
  const all = await loadHistory()
  const map = all[String(appid)] || (all[String(appid)] = {})
  for (const row of rows) if (row?.date) map[row.date] = row
  const dates = Object.keys(map).sort()
  if (dates.length > 3650) for (const d of dates.slice(0, dates.length - 3650)) delete map[d]
  return Object.values(map).sort((a, b) => a.date.localeCompare(b.date))
}

export function normalizeDist(list) {
  return (list || []).map(i => ({
    type: i?.type || "",
    key: i?.key || "",
    count: num(i?.cnt),
    ratio: num(i?.ratio),
    comparison: num(i?.comparison),
  }))
}

/** 把官方 developer_metrics_data 的一行映射成前端字段 */
export function mapDaily(row) {
  return {
    date: String(row.report_date),
    activeUsers: num(row.active_user_cnt),
    activeUsersChain: num(row.active_user_cnt_chain),
    activeGroups: num(row.active_group_cnt),
    activeGroupsChain: num(row.active_group_cnt_chain),
    activeGuilds: num(row.active_guild_cnt),
    activeGuildsChain: num(row.active_guild_cnt_chain),
    messages: num(row.up_msg?.total),
    c2c: num(row.up_msg?.c2c),
    group: num(row.up_msg?.group),
    messagesChain: num(row.up_msg_cnt_chain),
    friends: num(row.friends?.stock_cnt),
    friendsAdd: num(row.friends?.add_cnt),
    friendsRemove: num(row.friends?.remove_cnt),
    friendsChain: num(row.stock_friends_chain),
    groups: num(row.groups?.stock_cnt),
    groupsAdd: num(row.groups?.add_cnt),
    groupsRemove: num(row.groups?.remove_cnt),
    groupsChain: num(row.stock_groups_chain),
    guilds: num(row.guilds?.stock_cnt),
    guildsAdd: num(row.guilds?.add_cnt),
    guildsRemove: num(row.guilds?.remove_cnt),
    guildsChain: num(row.stock_guilds_chain),
    newUsers: num(row.new_user_cnt),
    returningUsers: num(row.returning_user_cnt),
    replyCount: num(row.reply_cnt),
    replyRate: num(row.reply_rate),
    replyRateChain: num(row.reply_rate_chain),
    firstReplyRate: num(row.first_reply_rate),
    firstReplyRateChain: num(row.first_reply_rate_chain),
    avgResponse: num(row.avg_response_time),
    avgResponseChain: num(row.avg_response_time_chain),
    avgRounds: num(row.avg_rounds),
    avgRoundsChain: num(row.avg_rounds_chain),
    profile: normalizeDist(row.user_profile),
    groupDist: normalizeDist(row.group_dist),
    hotCommands: normalizeDist(row.hot_commands),
  }
}

export function summarize(rows) {
  const sum = key => rows.reduce((n, r) => n + (r[key] || 0), 0)
  const last = rows[rows.length - 1] || {}
  const avg = key => rows.length ? +(sum(key) / rows.length).toFixed(2) : 0
  return {
    days: rows.length,
    activeUsers: sum("activeUsers"),
    activeGroups: last.activeGroups || 0,
    activeGuilds: last.activeGuilds || 0,
    messages: sum("messages"),
    c2c: sum("c2c"),
    group: sum("group"),
    newUsers: sum("newUsers"),
    returningUsers: sum("returningUsers"),
    replyCount: sum("replyCount"),
    friends: last.friends || 0,
    friendsAdd: sum("friendsAdd"),
    friendsRemove: sum("friendsRemove"),
    groups: last.groups || 0,
    groupsAdd: sum("groupsAdd"),
    groupsRemove: sum("groupsRemove"),
    guilds: last.guilds || 0,
    guildsAdd: sum("guildsAdd"),
    guildsRemove: sum("guildsRemove"),
    avgActiveUsers: rows.length ? Math.round(sum("activeUsers") / rows.length) : 0,
    avgMessages: rows.length ? Math.round(sum("messages") / rows.length) : 0,
    replyRate: +(avg("replyRate") * 100).toFixed(2),
    firstReplyRate: +(avg("firstReplyRate") * 100).toFixed(2),
    avgResponse: avg("avgResponse"),
    avgRounds: avg("avgRounds"),
    replyRateChain: last.replyRateChain || 0,
    firstReplyRateChain: last.firstReplyRateChain || 0,
    activeUsersChain: last.activeUsersChain || 0,
    groupsChain: last.groupsChain || 0,
  }
}

export function localDayKey(time = Date.now()) {
  const d = new Date(time)
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`
}

export function filterRows(rows, { range, start, end }) {
  let out = rows
  if (start || end) {
    out = out.filter(
      r => (!start || r.date >= start.replace(/-/g, "")) && (!end || r.date <= end.replace(/-/g, "")),
    )
  }
  const today = localDayKey()
  if (range === "today") out = out.filter(r => r.date === today)
  else if (range === "yesterday") out = out.filter(r => r.date === localDayKey(Date.now() - 24 * 60 * 60 * 1000))
  else if (range === "7d" || range === "14d" || range === "30d") {
    const days = Number(range.slice(0, -1))
    const cutoff = localDayKey(Date.now() - (days - 1) * 24 * 60 * 60 * 1000)
    out = out.filter(r => r.date >= cutoff && r.date <= today)
  } else if (range === "month") {
    const d = new Date()
    const month = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`
    out = out.filter(r => r.date.startsWith(month))
  }
  return out
}

/**
 * 查询某机器人运营数据。
 *
 * 按天去重：当天已从开放平台拉取过就直接读本地记录，不再请求接口；
 * 跨天或 force=true 时才请求官方接口、合并历史并立即落盘。
 * @param {{appid: string|number, range?: string, start?: string, end?: string, force?: boolean, cookie?: string}} opts
 */
export async function fetchStats({ appid, range = "7d", start = "", end = "", force = false, cookie: given } = {}) {
  if (!appid) throw new Error("缺少 bot_appid")
  const today = localDayKey()
  const lastRefresh = await getLastRefresh(appid)
  const needFetch = force || lastRefresh !== today

  let data = null
  let apiError = ""
  let expiredCount = 0
  let fetched = false

  if (needFetch) {
    const cookie = given || await getCookieString()
    if (!cookie) throw new OpenApiError("未登录 QQ 开放平台", { expired: true })
    const body = { bot_appid: Number(appid), data_range: 2, data_type: 4 }
    for (const api of [STATS_API, STATS_API_QQQ]) {
      try {
        const { res, data: json } = await requestOpen(api, { method: "POST", cookie, body })
        data = ensureOk(res, json, "查询运营数据")
        break
      } catch (err) {
        if (err?.expired) expiredCount++
        else apiError = String(err.message || err)
      }
    }
    if (!data && expiredCount === 2) {
      throw new OpenApiError("查询运营数据失败：登录态已失效", { expired: true })
    }
  }

  let allRows
  if (data) {
    const liveRows = (data.data?.developer_metrics_data || [])
      .map(mapDaily)
      .sort((a, b) => a.date.localeCompare(b.date))
    allRows = await mergeHistory(appid, liveRows)
    await markRefreshed(appid, today)
    fetched = true
  } else {
    allRows = Object.values((await loadHistory())[String(appid)] || {})
      .filter(r => r && r.date)
      .sort((a, b) => a.date.localeCompare(b.date))
    if (!allRows.length) throw new Error(apiError || "接口返回错误")
  }

  const rows = filterRows(allRows, { range, start, end })
  const last = rows[rows.length - 1] || {}
  const lastDate = allRows[allRows.length - 1]?.date || ""
  const refreshedAt = await getLastRefresh(appid)
  const stale = refreshedAt !== today || (!!lastDate && lastDate < localDayKey(Date.now() - 24 * 60 * 60 * 1000))
  return {
    appid: String(appid),
    range,
    daily: rows,
    summary: summarize(rows),
    sections: data ? {
      guild: data.data?.guild_data || [],
      message: data.data?.msg_data || [],
      group: data.data?.group_data || [],
      friend: data.data?.friend_data || [],
    } : {},
    profile: last.profile || [],
    groupDist: last.groupDist || [],
    hotCommands: last.hotCommands || [],
    history: {
      from: allRows[0]?.date || "",
      to: allRows[allRows.length - 1]?.date || "",
      days: allRows.length,
    },
    limited: "官方只提供最近 30 天；本地历史需要持续采集，范围越用越全",
    stale,
    apiError,
    lastDate,
    lastRefresh: refreshedAt,
    refreshedToday: refreshedAt === today,
    fromApi: fetched,
  }
}
