// QQBot 适配器共享上下文：配置单例、字段黑名单、sharp、package 信息等
// 由各 adapter 子模块与 apps 命令模块共享，确保拿到的 config 是同一实例
import makeConfig from "../../../lib/plugins/config.js"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "url"

export const { config, configSave } = await makeConfig("QQBot", {
    tips: "",
    permission: "master",
    toQRCode: true,
    toCallback: true,
    toBotUpload: true,
    hideGuildRecall: false,
    imageLength: 3,
    stream: false,
    smallbtn: false,
    fakemsg: true,
    chunkSize: 2,
    delay: 100,
    filter_bot_msg: false,
    filter_only_at_other_bot: false,
    // 使用统计总开关：默认关闭，关闭时不记录数据、不注册展示页
    stat: false,
    recordSendErrors: true,
    // 每条消息被动回复次数上限：官方默认5次，机器人开发者兼任目标群群主/管理员时为50次。
    // 开发者身份无法通过API按群判定，若开发者账号在常用群有群主/管理员身份可调到50，
    // 直播推送等长内容推送可吃满单条消息的被动额度（额度耗尽后自动轮换事件池其它锚点）
    passiveReplyLimit: 5,
    // 合并转发消息发送方式：split=逐条拆发（默认） / merge=合并为一条消息，条目间用分割线隔开 / image=渲染为一张图片发送 / url=发送伪造合并信息页面链接 / card=发送伪造合并信息卡片
    forwardMethod: "split",
    // 头像缓存有效期（分钟）：官方头像CDN下发 cache-control: max-age=30天，渲染插件（schedule生日列表、
    // 群课表等）的浏览器HTTP缓存会让换头像后最长一个月显示旧图。适配器在构造的头像URL上按此分钟数
    // 分桶追加t参数强制回源，默认60分钟；<=0 表示每次调用都变化（完全绕过缓存）。仅影响适配器构造的头像URL，不影响事件直链
    avatarCacheMinutes: 60,
    sep: ":",
    perfix: "botqq",
    rawButton: {},
    markdown: {},
    template: {},
    bot: {
        newapi: true,
        internal: false,
        region: "ap-guangzhou",
        concurrency: 1,
        sandbox: false,
        maxRetry: Infinity,
        timeout: 30000,
        log: false
    },
    token: [],
    bot_openid: {}
}, {
    tips: [
        "欢迎使用 TRSS-Yunzai QQBot Plugin自用改版 ! 作者：windtrace",
        "参考：https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin",
        "bot中的newapi为新版api，internal为分片内网上传开关，region为腾讯云cos地域，concurrency为分片上传并发数量，sandbox为沙箱环境，maxRetry为最大重试次数，timeout为超时时间",
        "如果一直提示put超时可将concurrency调低，最低1，如果是腾讯云服务器可以将internal设置为true，并将region设置为服务器所在地域对应cos的region，然后将concurrency设置为20",
        "forwardMethod中split为逐条拆发，merge为合并为一条消息，条目间用分割线隔开，image为渲染为一张图片发送，自行选择发送方式，url=发送伪造合并信息页面链接，card=发送伪造合并信息卡片",
        "perfix可选botqq,appid,none，perfix与实际user_id和group_id的前缀有关，如果选如果如果为botqq，则前缀为机器人的qq，如果为appid则前缀为机器人的appid，如果为none则不加前缀且屏蔽sep连接符",
        "sep为perfix和openid连接符，默认为:，请勿将sep设置为字母或者数字,否则会导致id出各种问题",
        "如果从TRSS版本迁移，需要使用旧的数据，可将perfix设置为botqq,然后sep根据系统设置，windows设置为，其他系统设置为:",
        "bot中log字段为sdk日志打印控制开关，如果开启，则会打印sdk日志，如果关闭，则不会打印sdk日志，默认关闭防止和适配器一起多次打印同类型日志"
    ],
})

// ===== 旧配置自动迁移 =====
// 1) token：旧格式为 "QQ:appid:token:secret:isPrivate:isGroup" 字符串数组，
//    新版改为对象数组 { QQ, appid, secret, private, group, webhook?, forum? }
// 2) markdown.template 子键迁移到顶层 template，与 markdown 同级
{
    let dirty = false
    if (Array.isArray(config.token) && config.token.length && typeof config.token[0] === "string") {
        config.token = config.token.map(s => {
            // 旧格式：QQ:appid:token:secret:群权限:私域权限
            // 群权限位为 "2" 表示 webhook 模式（此时不写 private/group）
            const [QQ, appid, , secret, groupFlag, privateFlag] = s.split(":")
            const webhook = groupFlag === "2"
            const o = {
                QQ: Number(QQ),
                appid,
                secret,
                webhook,
                forum: false
            }
            // 仅非 webhook 模式保留群事件与频道私域权限字段
            if (!webhook) {
                o.group = Number(groupFlag) === 1
                o.private = Number(privateFlag) === 1
            }
            return o
        })
        dirty = true
    }
    if (config.markdown && typeof config.markdown.template === "object" && config.markdown.template !== null) {
        config.template = Object.assign({}, config.template, config.markdown.template)
        delete config.markdown.template
        dirty = true
    }
    if (dirty) await configSave()
}

// 头像URL缓存分桶键：同桶内URL稳定（渲染浏览器HTTP缓存仍可复用），跨桶URL变化（强制回源取新头像）。
// 供适配器各处构造头像URL时统一追加为 t 参数，把官方CDN下发的30天有效期压到 avatarCacheMinutes
export function avatarCacheKey() {
    let minutes = Number(config.avatarCacheMinutes)
    if (!Number.isFinite(minutes)) minutes = 60 // 未配置：默认1小时
    if (minutes <= 0) return Date.now() // <=0：每次调用都变，完全绕过缓存
    return Math.floor(Date.now() / (minutes * 60000))
}

// 字段黑名单：过滤事件 ext 中的危险字段（与用户/群黑名单无关）
export const blacklist = new Set([
    "event_id", "raw", "raw_event", "bot", "self_id",
    "post_type", "message_type", "sub_type", "message_id", "unionid",
    "openid", "user_id", "nickname", "avatar", "message", "raw_message",
    "time", "sender", "group_id", "group_data", "group_name",
    "msg_elements", "reply_user", "mentions", "at", "atall", "atme", "atBot",
    "bot_openid", "getBotInfo", "platform", "reply", "getGenerateUrl",
    "adapter_id", "adapter_name", "msg", "logText", "isGroup", "isPrivate", "recall",
    "isMaster", "only_reply_at", "runtime", "logFnc"
])

// sharp 动态导入（图片压缩，可选）
export let sharp
if (config.imageLength) try {
    sharp = (await import("sharp")).default
} catch (err) {
    Bot.makeLog("error", ["sharp 导入错误，图片压缩关闭", err], "QQBot-Plugin")
}

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
export const rootDir = path.resolve(__dirname, "..")
export const pkg = JSON.parse(await fs.readFile(rootDir + "/package.json"))

// 列表展示上限
export const MAX = 100

// 暴露配置给 webadapter 操作模块，使其可在 Web 控制台读写（与 master 配置同一实例）
Bot.QQBotConfig = { config, configSave }