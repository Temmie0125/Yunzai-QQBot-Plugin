// QQBot-Plugin 的 Web 操作模块（约定式）
// 由 QQBot-Web-Adapter 在扫描插件时自动发现并调用 init(ctx) 初始化，
// 插件主入口 index.js 只需把 config 暴露到 Bot.QQBotConfig 即可（已添加）。
//
// ctx 由 WebAdapter 提供：
//   - apiBase    : Web API 根路径，如 /web/api
//   - basePath   : Web 根前缀，如 web
//   - pluginName : 插件名
//   - pluginDir  : 插件目录绝对路径
//   - logger     : 日志对象
import path from "node:path"
import fs from "node:fs"
import { getSendErrors, getSendErrorTypes, clearSendErrors } from "../lib/errorStore.js"
import * as qqLogin from "../lib/dashboard/login.js"
import { listBots, listBotGroups } from "../lib/dashboard/api.js"
import { fetchStats } from "../lib/dashboard/datareport.js"

// 不在页面展示的字段（含敏感信息或无需 Web 设置的）
const HIDDEN = new Set(["tips", "token", "keyboardid", "toQRCode", "toBotUpload"])

// boolean 类型字段（用胶囊开关），排除 HIDDEN 中的
// inBot: true 表示该字段位于 config.bot 子对象中（如 sandbox/newapi/internal）
const BOOLEAN_FIELDS = [
  { key: "toCallback", label: "全局回调按钮", desc: "自动发送按钮全局转换回调按钮" },
  { key: "hideGuildRecall", label: "隐藏频道撤回提示", desc: "撤回频道消息时不提示" },
  { key: "stream", label: "流式消息", desc: "私信全局使用流式消息" },
  { key: "smallbtn", label: "全局小按钮", desc: "全局使用小尺寸按钮样式" },
  { key: "fakemsg", label: "野收官发", desc: "野收官发全局开关，配合野收官发插件使用" },
  { key: "filter_bot_msg", label: "过滤机器人消息", desc: "忽略来自 bot 的消息" },
  { key: "filter_only_at_other_bot", label: "过滤纯艾特其他机器人", desc: "只艾特其他 bot 时过滤" },
  { key: "sandbox", label: "沙箱模式", desc: "开启 QQ 机器人沙箱环境", inBot: true },
  { key: "newapi", label: "使用新API", desc: "开启后使用新版 API 接入 QQBot（需重启后生效）", inBot: true },
  { key: "log", label: "SDK日志打印", desc: "开启后打印 QQBot SDK 日志，关闭可避免与适配器重复打印同类日志（需重启后生效）", inBot: true },
  { key: "internal", label: "分片使用内网上传", desc: "开启后分片上传使用内网上传，可大幅提升文件发送速度，非腾讯云服务器不用开启此选项（需重启后生效）", inBot: true },
  { key: "stat", label: "使用统计", desc: "按机器人记录每日使用人数/群数、留存与增减，并在 Web 控制台展示（需重启后生效）" },
  { key: "recordSendErrors", label: "记录发送报错", desc: "发送失败时记录报错详情（接口/错误码/trace_id 等）与消息附件（自动落盘至 data/errFile，避免 URL 过期），供 Web 控制台「报错统计」页查看，保留 30 天" },
]

// 全局数字字段
// inBot: true 表示该字段位于 config.bot 子对象中（如 concurrency）
const NUMBER_FIELDS = [
  { key: "imageLength", label: "图片压缩阈值", desc: "超过此大小(MB)的图片将自动压缩", default: 3 },
  { key: "chunkSize", label: "流式分块大小", desc: "流式消息每块显示的字数", default: 2 },
  { key: "delay", label: "流式延迟", desc: "流式消息每块显示的间隔(毫秒)", default: 100 },
  { key: "concurrency", label: "并发数", desc: "分片上传并发数量，如未使用内网上传请将此选项调整到1，如果使用内网且成功配置最大可调制20（需重启后生效）", default: 1, inBot: true, integer: true, min: 1, max: 20 },
]

// 下拉选择字段（基础设置中显示为下拉框，值为字符串）
// inBot: true 表示该字段位于 config.bot 子对象中（如 region）
const SELECT_FIELDS = [
  { key: "region", label: "腾讯云COS地域", desc: "腾讯云 cos 地域，用于分片内网上传，仅当分片使用内网上传选项开启后生效，可使分片内网上传加快文件发送速度，非腾讯云服务器不用关心此选项（需重启后生效）", default: "ap-guangzhou", inBot: true },
  { key: "forwardMethod", label: "合并转发发送方式", desc: "合并转发消息的发送方式：逐条拆发（默认）/ 合并为一条消息，条目间用分割线隔开 / 渲染为图片 / 发送链接（点开网页查看）/ 发送卡片（点击卡片打开网页）。渲染图片或链接失败会自动回退合并发送，再失败回退逐条拆发，保存后实时生效（url及card模式的链接来自于TRSS-Yunzai自带的http(s)服务器，可以于Yunzai/config/config/server.yaml自行设置）", default: "split", options: ["split", "merge", "image", "url", "card"] },
  { key: "perfix", label: "id前缀形式", desc: "消息 id 的前缀形式：botqq=机器人QQ号（默认）/ appid=机器人appid / none=不加前缀（此时连接符不生效）。影响 user_id/group_id 的存储形态，切换会导致既有缓存与历史数据的 id 不匹配，仅建议在初始化或数据迁移时修改，从 TRSS 版迁移兼容旧数据时，可改为botqq", default: "botqq", options: ["botqq", "appid", "none"] },
]

// 自由文本字段（基础设置中显示为单行文本框，按 pattern 校验，非法输入忽略）
const TEXT_FIELDS = [
  { key: "sep", label: "前缀连接符", desc: "id 前缀与 openid 的连接符，默认 :。从 TRSS 版迁移兼容旧数据时，Windows下可改为，其他系统保持:，请勿将sep设置为字母或者数字,否则会导致id出各种问题", default: ":", pattern: /^[^\s]{1,3}$/ },
]

// 多值映射字段（按 botQQ 索引），值在页面显示为列表
// valueType: bool=胶囊开关 / text=文本框 / list=参数列表
const MAP_FIELDS = {
  rawButton: { label: "开启原生按钮", valueType: "bool", desc: "每个机器人是否使用原生按钮" },
  bot_openid: { label: "bot自身openid（可在全量群艾特机器人自动获取，无需手动输入）", valueType: "text", desc: "机器人在群内的 member_openid" },
  markdown: { label: "机器人markdown模板id", valueType: "text", desc: "每个机器人的 markdown 模板 id，raw/legacy 为内置" },
  markdown_template: { label: "机器人markdown模板参数", valueType: "list", desc: "模板参数 key 列表，按顺序与模板占位符对应" },
}

function getCfg() {
  const c = Bot.QQBotConfig
  if (!c || !c.config) throw new Error("QQBot 配置尚未就绪")
  return c
}

function botQQList() {
  const u = Bot.uin
  const ids = Array.isArray(u) ? u.slice() : (u && typeof u === "object" ? Object.values(u) : [])
  // 只保留 QQBot 适配器的机器人，过滤沙盒（QQBotSandbox）
  return ids
    .map(String)
    .filter(id => {
      const aid = Bot[id]?.adapter?.id
      return !aid || aid === "QQBot"
    })
}

export function init(ctx) {
  // 注册页面（静态 html 由 WebAdapter 通过 web-page 接口投放）
  ctx.registerPage({
    id: "qqbot-setting",
    title: "QQBot 设置",
    icon: "⚙",
    src: "setting.html",
  })

  // 使用统计页：仅在统计开关开启时注册（关闭时不初始化展示页，需重启生效）
  let statPageOn = false
  try {
    if (getCfg().config.stat === true) {
      ctx.registerPage({
        id: "qqbot-stat",
        title: "使用统计",
        icon: "📊",
        src: "stat.html",
      })
      statPageOn = true
    }
  } catch (e) {
    ctx.logger?.warn?.(`[QQBot] 使用统计页未注册: ${e.message}`)
  }

  // 报错统计页：始终注册
  ctx.registerPage({
    id: "qqbot-err",
    title: "报错统计",
    icon: "❗",
    src: "errors.html",
  })

  // QQ 开放平台：扫码登录 → 开发者主体 → 机器人列表 → 运营数据
  ctx.registerPage({
    id: "qqbot-open",
    title: "QQ开放平台",
    icon: "🌐",
    src: "qqopen.html",
  })

  let apiReady = false
  function registerApi() {
    if (apiReady || !Bot.express) return
    const P = "/qqbot-config"

    // 读取当前可见配置 + 可选 botQQ 列表
    ctx.registerApi("get", P, (_req, res) => {
      try {
        const { config } = getCfg()
        const bools = {}
        for (const f of BOOLEAN_FIELDS) {
          bools[f.key] = f.inBot ? !!config.bot?.[f.key] : !!config[f.key]
        }
        const numbers = {}
        for (const f of NUMBER_FIELDS) {
          numbers[f.key] = f.inBot
            ? (config.bot?.[f.key] != null ? config.bot[f.key] : f.default)
            : (config[f.key] != null ? config[f.key] : f.default)
        }
        const texts = {}
        for (const f of SELECT_FIELDS) {
          texts[f.key] = f.inBot
            ? (config.bot?.[f.key] != null ? config.bot[f.key] : f.default)
            : (config[f.key] != null ? config[f.key] : f.default)
        }
        for (const f of TEXT_FIELDS) {
          texts[f.key] = config[f.key] != null ? config[f.key] : f.default
        }
        const md = config.markdown || {}
        const maps = {}
        for (const k of Object.keys(MAP_FIELDS)) {
          if (k === "markdown_template") {
            maps[k] = config.template || {}
          } else if (k === "markdown") {
            // 去掉 template / batchSize 子键，只暴露 botQQ -> 模板 id
            const o = {}
            for (const kk of Object.keys(md)) if (kk !== "template" && kk !== "batchSize") o[kk] = md[kk]
            maps[k] = o
          } else {
            maps[k] = config[k] || {}
          }
        }
        res.json({
          ok: true,
          bools,
          maps,
          numbers,
          texts,
          sandboxOn: !!config.bot?.sandbox,
          markdownBatchSize: typeof md.batchSize === "number" ? md.batchSize : 5,
          botQQList: botQQList(),
        })
      } catch (e) {
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // 保存：body 仅含可见字段，后端做定向 merge 后持久化
    ctx.registerApi("post", P, (req, res) => {
      try {
        const { config, configSave } = getCfg()
        const body = req.body || {}

        // boolean 字段
        if (body.bools) {
          for (const f of BOOLEAN_FIELDS) {
            if (typeof body.bools[f.key] === "boolean") {
              if (f.inBot) {
                config.bot = config.bot || {}
                config.bot[f.key] = body.bools[f.key]
              } else {
                config[f.key] = body.bools[f.key]
              }
            }
          }
        }

        // 数字字段
        if (body.numbers) {
          for (const f of NUMBER_FIELDS) {
            if (body.numbers[f.key] != null) {
              let v = Number(body.numbers[f.key])
              if (f.integer) v = Math.round(v)
              if (f.min != null) v = Math.max(f.min, v)
              if (f.max != null) v = Math.min(f.max, v)
              if (f.inBot) {
                config.bot = config.bot || {}
                config.bot[f.key] = v
              } else {
                config[f.key] = v
              }
            }
          }
        }

        // 多值映射字段
        if (body.maps) {
          for (const k of Object.keys(MAP_FIELDS)) {
            if (!body.maps[k]) continue
            if (k === "markdown_template") {
              config.template = body.maps[k]
            } else if (k === "markdown") {
              config.markdown = Object.assign({}, body.maps[k])
            } else {
              config[k] = body.maps[k]
            }
          }
        }

        if (typeof body.markdownBatchSize === "number") {
          config.markdown = config.markdown || {}
          config.markdown.batchSize = body.markdownBatchSize
        }

        // 下拉选择字段（含 bot 子对象与顶层）
        if (body.texts) {
          for (const f of SELECT_FIELDS) {
            if (body.texts[f.key] == null) continue
            // 白名单校验，非法值忽略
            if (f.options && !f.options.includes(String(body.texts[f.key]))) continue
            if (f.inBot) {
              config.bot = config.bot || {}
              config.bot[f.key] = String(body.texts[f.key])
            } else {
              config[f.key] = String(body.texts[f.key])
            }
          }
          // 自由文本字段：按 pattern 校验，非法输入忽略
          for (const f of TEXT_FIELDS) {
            if (body.texts[f.key] == null) continue
            const v = String(body.texts[f.key])
            if (f.pattern && !f.pattern.test(v)) continue
            config[f.key] = v
          }
        }

        configSave()
        res.json({ ok: true })
      } catch (e) {
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // 使用统计：某机器人某日数据 + 趋势（开关关闭时不可用）
    ctx.registerApi("get", "/qqbot-stat", async (req, res) => {
      try {
        const { config } = getCfg()
        if (!config.stat) return res.status(403).json({ ok: false, error: "使用统计未开启" })
        const S = Bot.QQBotStat
        if (!S) return res.status(500).json({ ok: false, error: "统计模块未就绪" })

        const list = botQQList()
        const bot = String(req.query.bot || list[0] || "")
        // mode: day=按日（默认） / month=整月
        const mode = req.query.mode === "month" ? "month" : "day"
        const date = req.query.date
          ? String(req.query.date)
          : (mode === "month" ? S.dateStr().slice(0, 7) : S.dateStr())
        const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 31)
        const topN = Math.min(Math.max(Number(req.query.topN) || 10, 1), 50)
        if (!bot) return res.json({ ok: true, empty: true, botQQList: list })

        const data = await S.getSummary(bot, date, days, topN, mode)
        res.json({ ok: true, ...data, botQQList: list })
      } catch (e) {
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // 清空某机器人的统计数据
    ctx.registerApi("post", "/qqbot-stat/clear", async (req, res) => {
      try {
        const { config } = getCfg()
        if (!config.stat) return res.status(403).json({ ok: false, error: "使用统计未开启" })
        const bot = String((req.body || {}).bot || req.query.bot || "")
        if (!bot) return res.status(400).json({ ok: false, error: "缺少 bot" })
        const cleared = await Bot.QQBotStat.clearStat(bot)
        res.json({ ok: true, cleared })
      } catch (e) {
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // ====== 报错统计 ======
    const ERR_FILE_DIR = path.join(ctx.pluginDir, "data", "errFile")
    // 文件名白名单：{md5}.{ext}，防路径穿越；也用于识别已落盘的附件
    const NAME_RE = /^[a-f0-9]{32}\.[a-z0-9]{1,8}$/i
    const MIME = {
      png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
      webp: "image/webp", bmp: "image/bmp",
      mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
      mp3: "audio/mpeg", m4a: "audio/mp4", amr: "audio/amr", wav: "audio/wav",
      silk: "application/octet-stream", bin: "application/octet-stream",
    }

    // 错误列表（按时间倒序分页）
    ctx.registerApi("get", "/qqbot-err", async (req, res) => {
      try {
        const q = new URLSearchParams((req.url || "").split("?")[1] || "")
        const page = Math.max(1, Number(q.get("page")) || 1)
        const limit = Math.min(50, Math.max(1, Number(q.get("limit")) || 10))
        const data = await getSendErrors({ page, limit })

        // bot 昵称/头像
        const botInfo = {}
        for (const r of data.list) {
          const id = String(r.self_id || "")
          if (!id || botInfo[id]) continue
          botInfo[id] = {
            nickname: r.nickname || Bot[id]?.nickname || Bot[id]?.name || id,
            avatar: `https://q.qlogo.cn/g?b=qq&s=0&nk=${id}`,
          }
        }

        // 落盘的附件 seg：file 为服务器本地路径，前端无法直接访问；
        // 文件名为 {md5}.{ext}（与文件接口白名单一致）时附加 fileUrl 供前端访问
        for (const r of data.list) {
          for (const seg of Array.isArray(r.segs) ? r.segs : (r.segs ? [r.segs] : [])) {
            if (!seg?.file) continue
            const base = String(seg.file).split(/[\\/]/).pop()
            if (NAME_RE.test(base)) seg.fileUrl = base
          }
        }

        res.json({ ok: true, ...data, botInfo })
      } catch (e) {
        logger.error(e)
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // 错误类型排行（近 30 天，按次数降序）
    ctx.registerApi("get", "/qqbot-err/types", async (req, res) => {
      try {
        const q = new URLSearchParams((req.url || "").split("?")[1] || "")
        const topN = Math.min(100, Math.max(1, Number(q.get("topN")) || 50))
        const rank = await getSendErrorTypes(topN)
        res.json({ ok: true, rank })
      } catch (e) {
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // 一键清空全部报错数据：Redis 报错记录/类型统计/附件索引与路径映射 + 落盘附件文件
    // 由「报错统计」页的红色清空按钮在弹窗确认后调用（registerApi 自带登录鉴权）
    ctx.registerApi("post", "/qqbot-err/clear", async (_req, res) => {
      try {
        const cleared = await clearSendErrors()
        res.json({ ok: true, ...cleared })
      } catch (e) {
        logger.error(e)
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // 附件文件查看 / 下载（?download=1 时以附件形式下发）
    ctx.registerApi("get", "/qqbot-err/file/:name", (req, res) => {
      try {
        const name = String(req.params.name || "")
        if (!NAME_RE.test(name)) return res.status(400).json({ ok: false, error: "非法文件名" })
        const fp = path.join(ERR_FILE_DIR, name)
        if (!fs.existsSync(fp)) return res.status(404).json({ ok: false, error: "文件不存在或已过期" })
        const ext = name.split(".").pop().toLowerCase()
        res.setHeader("Content-Type", MIME[ext] || "application/octet-stream")
        res.setHeader("Cache-Control", "private, max-age=86400")
        if (req.query.download)
          res.setHeader("Content-Disposition", `attachment; filename="${name}"`)
        res.sendFile(fp)
      } catch (e) {
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // 重启 Bot
    ctx.registerApi("post", "/qqbot-restart", (_req, res) => {
      try {
        if (typeof Bot.restart !== "function") throw new Error("当前环境不支持重启")
        // 延迟一点再重启，确保响应先返回前端
        setTimeout(() => { Bot.restart() }, 300)
        res.json({ ok: true })
      } catch (e) {
        res.status(500).json({ ok: false, error: e.message })
      }
    })

    // ====== QQ 开放平台（q.qq.com 后台：登录 / 开发者主体 / 机器人 / 运营数据） ======
    const OPEN = "/qqbot-open"
    // 统一处理接口错误：登录态失效时删除过期 Cookie，让前端回到扫码登录
    const guard = (fn) => async (req, res) => {
      try {
        await fn(req, res)
      } catch (err) {
        if (err?.expired) {
          await qqLogin.logout().catch(() => {})
          return res.json({ ok: false, expired: true, error: err.message || "登录态已失效，已清除 Cookie" })
        }
        res.json({ ok: false, error: err?.message || String(err) })
      }
    }

    // 登录状态 + 已选主体的机器人列表；Cookie 过期会自动删除 cookie.json 并返回 expired
    ctx.registerApi("get", `${OPEN}/status`, guard(async (_req, res) => {
      res.json({ ok: true, ...(await qqLogin.checkLogin()) })
    }))

    // 生成登录二维码
    ctx.registerApi("post", `${OPEN}/qr`, guard(async (_req, res) => {
      res.json({ ok: true, ...(await qqLogin.startQrLogin()) })
    }))

    // 轮询扫码结果：waiting / scanned / developers / expired / error
    ctx.registerApi("get", `${OPEN}/qr/status`, guard(async (req, res) => {
      res.json({ ok: true, ...(await qqLogin.pollQrLogin(String(req.query.id || ""))) })
    }))

    // 扫码后选择开发者主体，成功即把 Cookie 写入 data/dashboard/cookie.json
    ctx.registerApi("post", `${OPEN}/select-developer`, guard(async (req, res) => {
      const body = req.body || {}
      const result = await qqLogin.selectDeveloper(String(body.id || ""), String(body.developerId || ""))
      res.json({ ok: true, ...result })
    }))

    // 开发者主体列表（refresh=1 时从开放平台重新拉取）
    ctx.registerApi("get", `${OPEN}/developers`, guard(async (req, res) => {
      const status = await qqLogin.checkLogin({ probe: false })
      if (!status.loggedIn) return res.json({ ok: false, expired: true, error: "未登录 QQ 开放平台" })
      const data = req.query.refresh === "1" ? await qqLogin.refreshDevelopers() : status
      res.json({
        ok: true,
        developers: data.developers || [],
        developer: data.developer || null,
        account: data.account || status.account || null,
        warning: data.warning || "",
      })
    }))

    // 切换开发者主体：新版 switch_developer，随后返回该主体的机器人列表
    ctx.registerApi("post", `${OPEN}/switch-developer`, guard(async (req, res) => {
      const rec = await qqLogin.getCookieRecord()
      if (!rec) return res.json({ ok: false, expired: true, error: "未登录 QQ 开放平台" })
      const result = await qqLogin.switchDeveloper(String((req.body || {}).developerId || ""))
      const next = await qqLogin.getCookieRecord()
      const developerId = result.developer?.id || result.account?.developerId || ""
      const bots = await listBots(next.cookie, developerId)
      res.json({ ok: true, ...result, bots })
    }))

    // 当前主体名下的机器人列表（新版 list_bots 必须带 developer_id）
    ctx.registerApi("get", `${OPEN}/bots`, guard(async (_req, res) => {
      const rec = await qqLogin.getCookieRecord()
      if (!rec) return res.json({ ok: false, expired: true, error: "未登录 QQ 开放平台" })
      const developerId = rec.account?.developerId || rec.developer?.id || ""
      res.json({ ok: true, bots: await listBots(rec.cookie, developerId), developer: rec.developer || null })
    }))

    // 机器人可加入的群列表（其他 api）
    ctx.registerApi("get", `${OPEN}/groups`, guard(async (req, res) => {
      const rec = await qqLogin.getCookieRecord()
      if (!rec) return res.json({ ok: false, expired: true, error: "未登录 QQ 开放平台" })
      res.json({ ok: true, groups: await listBotGroups(String(req.query.appid || ""), rec.cookie) })
    }))

    // 某机器人的运营数据（当天已刷新则直接读本地记录）
    ctx.registerApi("get", `${OPEN}/datareport`, guard(async (req, res) => {
      const q = req.query || {}
      res.json({
        ok: true,
        ...(await fetchStats({
          appid: String(q.appid || ""),
          range: String(q.range || "7d"),
          start: String(q.start || ""),
          end: String(q.end || ""),
        })),
      })
    }))

    // 强制从开放平台重新拉取一次运营数据并立即落盘
    ctx.registerApi("post", `${OPEN}/datareport/refresh`, guard(async (req, res) => {
      const q = req.query || {}
      res.json({
        ok: true,
        ...(await fetchStats({
          appid: String(q.appid || ""),
          range: String(q.range || "7d"),
          force: true,
        })),
      })
    }))

    // 手动粘贴 Cookie（校验通过才落盘）
    ctx.registerApi("post", `${OPEN}/cookie`, guard(async (req, res) => {
      res.json({ ok: true, ...(await qqLogin.importCookie(String((req.body || {}).cookie || ""))) })
    }))

    // 退出登录：删除 data/dashboard/cookie.json
    ctx.registerApi("post", `${OPEN}/logout`, guard(async (_req, res) => {
      await qqLogin.logout()
      res.json({ ok: true })
    }))

    apiReady = true
  }

  if (!registerApi() && typeof Bot.on === "function") {
    Bot.on("plugins/loaded", registerApi)
  }
}
