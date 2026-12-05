// QQBot 用户 / 群聊黑名单命令
import { blacklistUser, unblacklistUser, blacklistGroup, unblacklistGroup, extractOpenid } from "../lib/blacklist.js"
import { config } from "../adapter/context.js"

export class QQBotBlacklist extends plugin {
    constructor() {
        super({
            name: "QQBot黑名单",
            dsc: "QQBot 拉黑 / 取消拉黑 用户与群聊",
            event: "message",
            rule: [
                {
                    reg: "^#拉黑用户",
                    fnc: "cmdBlacklistUser",
                    permission: "master",
                },
                {
                    reg: "^#取消拉黑用户",
                    fnc: "cmdUnblacklistUser",
                    permission: "master",
                },
                {
                    reg: "^#拉黑群聊",
                    fnc: "cmdBlacklistGroup",
                    permission: "master",
                },
                {
                    reg: "^#取消拉黑群聊",
                    fnc: "cmdUnblacklistGroup",
                    permission: "master",
                }
            ]
        })
    }

    async cmdBlacklistUser(e) {
        if (e.adapter_id !== "QQBot") return
        let targetOpenid = ""
        if (e.at && e.at !== e.atBot && !e.msg.includes("@all")) {
            targetOpenid = extractOpenid(e.at, e.self_id)
        } else {
            const raw = e.msg.replace(/^#拉黑用户\s*/, "").trim()
            if (raw) targetOpenid = extractOpenid(raw, e.self_id)
        }
        if (!targetOpenid) return this.reply("请 @要拉黑的用户 或 输入用户 openid")
        const bot = e.self_id ? Bot[e.self_id] : null
        let targetUnionid = ""
        if (bot) {
            // fl 只存真实好友(C2C)，群成员资料在 users 缓存，两处都查
            const user = bot?.fl?.get(bot.addPerfix(targetOpenid)) || bot?.fl?.get(targetOpenid) || bot?.users?.get(bot.addPerfix(targetOpenid))
            if (user?.unionid) targetUnionid = user.unionid
        }
        await blacklistUser(bot ? bot.addPerfix(targetOpenid) : targetOpenid, targetUnionid)
        this.reply(`已拉黑用户 openid=${targetOpenid}${targetUnionid ? ` unionid=${targetUnionid}` : ""}`)
    }

    async cmdUnblacklistUser(e) {
        if (e.adapter_id !== "QQBot") return
        let targetOpenid = ""
        if (e.at && e.at !== e.atBot && !e.msg.includes("@all")) {
            targetOpenid = extractOpenid(e.at, e.self_id)
        } else {
            const raw = e.msg.replace(/^#取消拉黑用户\s*/, "").trim()
            if (raw) targetOpenid = extractOpenid(raw, e.self_id)
        }
        if (!targetOpenid) return this.reply("请 @要取消拉黑的用户 或 输入用户 openid")
        const bot = e.self_id ? Bot[e.self_id] : null
        let targetUnionid = ""
        if (bot) {
            const user = bot?.fl?.get(bot.addPerfix(targetOpenid)) || bot?.fl?.get(targetOpenid) || bot?.users?.get(bot.addPerfix(targetOpenid))
            if (user?.unionid) targetUnionid = user.unionid
        }
        await unblacklistUser(bot ? bot.addPerfix(targetOpenid) : targetOpenid, targetUnionid)
        this.reply(`已取消拉黑用户 openid=${targetOpenid}`)
    }

    async cmdBlacklistGroup(e) {
        if (e.adapter_id !== "QQBot") return
        const raw = e.msg.replace(/^#拉黑群聊\s*/, "").trim()
        let gid = raw || e.group_id
        if (!gid) return this.reply("请在群聊中使用，或输入群 group_id")
        if (e.self_id && !gid.includes(config.sep)) {
            gid = e.bot.addPerfix(gid)
        }
        await blacklistGroup(gid)
        this.reply(`已拉黑群聊 ${gid}`)
    }

    async cmdUnblacklistGroup(e) {
        if (e.adapter_id !== "QQBot") return
        const raw = e.msg.replace(/^#取消拉黑群聊\s*/, "").trim()
        let gid = raw || e.group_id
        if (!gid) return this.reply("请在群聊中使用，或输入群 group_id")
        if (e.self_id && !gid.includes(config.sep)) {
            gid = e.bot.addPerfix(gid)
        }
        await unblacklistGroup(gid)
        this.reply(`已取消拉黑群聊 ${gid}`)
    }
}
