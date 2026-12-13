// 事件解析 / 通知方法：将原始事件转为 Yunzai e 对象
import { config } from "./context.js"
import { isGroupBlacklisted, isUserBlacklisted } from "../lib/blacklist.js"
import { saveMessage } from "../lib/message.js"
import { saveNotice } from "../lib/notice.js"
import { recordMessage, recordNotice } from "../lib/stat.js"

export const messageMethods = {
    // ====== 黑名单辅助（在 Bot.em 前调用） ======
    _checkBlacklist(data) {
        if (data.group_id && isGroupBlacklisted(data.group_id)) return true
        const unionid = data.sender?.unionid || data.unionid || ""
        if (isUserBlacklisted(data.user_id, unionid)) return true
        return false
    },

    async makeMessage(id, event) {
        const data = {
            event_id: event.event_id,
            raw: event,
            raw_event: event.raw,
            bot: Bot[id],
            self_id: id,
            post_type: event.post_type,
            message_type: event.message_type,
            sub_type: event.sub_type,
            message_id: event.message_id,
            get unionid() { return this.sender.unionid },
            get openid() { return this.sender.openid },
            get user_id() { return this.sender.user_id },
            get nickname() { return this.sender.nickname },
            get avatar() { return this.sender.avatar },
            set avatar(newAvatar) { this.sender.avatar = newAvatar },
            message: event.message,
            raw_message: event.raw_message,
            time: event.timestamp
        }

        for (const i of data.message) switch (i.type) {
            case "at":
                if (data.message_type === "group")
                    if (i.is_you) i.qq = id
                    else i.qq = data.bot.addPerfix(i.user_id)
                else
                    i.qq = `qg_${i.user_id}`
                break
        }

        switch (data.message_type) {
            case "private":
                if (data.sub_type === "friend") {
                    await data.bot.sdk.sendFriendInputNotify(event.sender?.user_id, 1, 30, data.message_id)
                    await this.makeFriendMessage(data, event)
                } else
                    await this.makeDirectMessage(data, event)
                break
            case "group":
                await this.makeGroupMessage(data, event)
                break
            case "guild":
                await this.makeGuildMessage(data, event)
                break
            default:
                Bot.makeLog("warn", ["未知消息", event], id)
                return
        }

        if (Bot.autoRecordMessage === true) saveMessage(data)
        if (data.mentions) {
            if (data.atall) {
                logger.debug(`过滤纯艾特全体成员的信息,event:${JSON.stringify(event, null, 2)}`)
                return true
            }
            if (data.atBot && !data.atme && config.filter_only_at_other_bot) {
                logger.debug(`过滤纯艾特其他bot信息,event:${JSON.stringify(event, null, 2)}`)
                return true
            }
        }
        if (event.author?.bot && config.filter_bot_msg) {
            logger.debug(`过滤bot信息,event:${JSON.stringify(event, null, 2)}`)
            return true
        }

        // 黑名单拦截（在 Bot.em 下发事件前）
        if (this._checkBlacklist(data)) return

        // 使用统计（异步，不阻塞事件下发）
        recordMessage(data)

        Bot.em(`${data.post_type}.${data.message_type}.${data.sub_type}`, data)
    },

    async makeCallback(id, event) {
        const reply = event.reply.bind(event)
        event.reply = async (...args) => { try {
            return await reply(...args)
        } catch (err) {
            Bot.makeLog("debug", ["回复按钮点击事件错误", err], data.self_id)
        } }

        let data = {
            event_id: event.event_id,
            raw: event,
            raw_event: event.raw,
            bot: Bot[id],
            self_id: id,
            post_type: event.post_type,
            notice_type: event.notice_type,
            message_id: event.message_id ? event.message_id : `event_${event.event_id}`,
            platform: `QQ-${event.notice_type === "group" ? "group" : "private"}`,
            time: event.timestamp
        }

        let user = {}
        if (event.user_id) { // 部分互动事件没有userid
            user = event.user_id ? await Bot[id].fl.get(data.bot.addPerfix(event.user_id)) : {}
            Object.assign(data, {
                get openid() { return this.sender.openid },
                get unionid() { return this.sender.unionid },
                get user_id() { return this.sender.user_id },
                get nickname() { return this.sender.nickname },
                get avatar() { return this.sender.avatar },
                set avatar(newAvatar) { this.sender.avatar = newAvatar },
                sender: {
                    user_id: data.bot.addPerfix(event.user_id),
                    bot: event.author?.bot || user?.bot || false,
                    avatar: `https://q.qlogo.cn/qqapp/${Bot[id].info.appid}/${event.user_id}/0`,
                    unionid: event.union_openid || user?.unionid || "",
                    openid: event.user_id || user?.openid || "",
                    nickname: event.user_name || user?.nickname || ""
                },
            })
        }

        if (event.notice_type === "friend"){
            data.notice_type = "private"
            
            try{
                await this.setFriendMap(data)
            }catch(e){
                logger.warn('群信息记录失败')
            }

            data.reply = msg => this.sendFriendMsg({ ...data, user_id: event.operator_id }, msg, { event_id: data.event_id })
        }

        if (event.notice_type === "group") {
            let group_data = await data.bot.pickGroup(event.group_id).getInfo()

            Object.assign(data,{
                group_id: data.bot.addPerfix(event.group_id),
                get group_name(){
                    return this.group_data.group_name || ''
                },
                get group_openid(){
                    return event.group_id || this.group_data.group_openid
                },
                get group_unionid(){
                    return event.group_unionid || this.group_data.group_unionid
                },
                group_data: {
                    ...group_data,
                    group_unionid: event.group_unionid || group_data.union_group_openid,
                    group_openid: event.group_id,
                    in_group: data.sub_type === "del" ? false : true
                }
            })
            
            try{
                await this.setGroupMap(data)
            }catch(e){
                logger.warn('群信息记录失败')
            }

            data.reply = msg => this.sendGroupMsg({ ...data, group_id: event.group_id }, msg, { event_id: data.event_id })
        }

        switch(event.type){ // 暂时只下发消息按钮回调和菜单回调，其他的仅作初步处理及日志输出，不下发事件
            case 11:{
                Object.assign(data, {
                    post_type: "message",
                    sub_type: "callback",
                    message: [{ type: "text", text: event.data?.resolved?.button_data || "" }],
                    raw_message: event.data?.resolved?.button_data || "",
                    message_type: data.notice_type
                })
                delete data.notice_type
                event.reply(0)

                switch (data.message_type) {
                    case "friend":
                        Bot.makeLog("info", [`好友按钮点击事件：[U:${data.nickname}(${data.user_id})]`, data.raw_message], data.self_id)
                        break
                    case "group":
                        Bot.makeLog("info", [`群按钮点击事件：[G:${data.group_name || ''}(${data.group_id}), U:${data.nickname}(${data.user_id})]`, data.raw_message], data.self_id)
                        break
                    case "guild":
                        break
                    default:
                        Bot.makeLog("warn", ["未知按钮点击事件", event], data.self_id)
                }

                // 按钮点击也计为一次使用
                recordMessage(data)

                if (Bot.autoRecordMessage === true) saveMessage(data)

                break
            }
            case 12:{
                Object.assign(data, {
                    post_type: "message",
                    sub_type: "callback",
                    message: [{ type: "text", text: event.data?.resolved?.button_data || "" }],
                    raw_message: event.data?.resolved?.button_data || "",
                    message_type: data.notice_type
                })
                delete data.notice_type
                event.reply(0)

                Bot.makeLog("info", [`好友快捷菜单点击事件：[U:${data.nickname}(${data.user_id})]`, data.raw_message], data.self_id)

                // 按钮点击也计为一次使用
                recordMessage(data)

                break
            }
            case 13:{
                Object.assign(data, {
                    sub_type: "feedback",
                    notice_type: event.notice_type,
                    optText: event.optText,
                    checked: event.checked,
                    callback_data: event.data?.resolved?.button_data || ""
                })
                
                switch (data.notice_type) {
                    case "friend":
                        Bot.makeLog("info", `[U:${data.nickname || ""}(${data.user_id})]${event.checked === 1 ? "" : "取消"}${event.optText}了消息${event.message_id ? `(${event.message_id})` : ''}`, data.self_id)
                        break
                    case "group":
                        Bot.makeLog("info", `[G:${data.group_name || ''}(${data.group_id}), U:${data.nickname || ""}(${data.user_id})]${event.checked === 1 ? "" : "取消"}${event.optText}了消息${event.message_id ? `(${event.message_id})` : ''}`, data.self_id)
                        break
                    case "guild":
                        break
                    default:
                        Bot.makeLog("warn", ["未知场景消息反馈事件", event], data.self_id)
                }

                break
            }
            case 14:{
                Object.assign(data, {
                    sub_type: "clearsession",
                    notice_type: event.notice_type
                })
                
                switch (data.notice_type) {
                    case "friend":
                        Bot.makeLog("info", `[U:${data.nickname || ""}(${data.user_id})]清空智能体会话历史`, data.self_id)
                        break
                    case "group":
                        Bot.makeLog("info", `[G:${data.group_name || ''}(${data.group_id}), U:${data.nickname || ""}(${data.user_id})]清空智能体会话历史`, data.self_id)
                        break
                    case "guild":
                        break
                    default:
                        Bot.makeLog("warn", ["未知场景清空会话事件", event], data.self_id)
                }

                break
            }
            case 15:{
                Object.assign(data, {
                    sub_type: "inoutstory",
                    notice_type: event.notice_type
                })
                
                switch (data.notice_type) {
                    case "friend":
                        Bot.makeLog("info", `[U:${data.nickname || ""}(${data.user_id})]${event.action === 'ENTER_STORY' ? '进入' : '退出'}故事集`, data.self_id)
                        break
                    case "group":
                        Bot.makeLog("info", `[G:${data.group_name || ''}(${data.group_id}), U:${data.nickname || ""}(${data.user_id})]${event.action === 'ENTER_STORY' ? '进入' : '退出'}故事集`, data.self_id)
                        break
                    case "guild":
                        break
                    default:
                        Bot.makeLog("warn", ["未知用户进退故事集事件", event], data.self_id)
                }
                
                break
            }
            case 16:{
                Object.assign(data, {
                    sub_type: "switchmodal",
                    notice_type: event.notice_type
                })
                
                switch (data.notice_type) {
                    case "friend":
                        Bot.makeLog("info", `[U:${data.nickname || ""}(${data.user_id})]用户切换智能体模型${event.action}`, data.self_id)
                        break
                    case "group":
                        Bot.makeLog("info", `[G:${data.group_name || ''}(${data.group_id}), U:${data.nickname || ""}(${data.user_id})]用户切换智能体模型${event.action}`, data.self_id)
                        break
                    case "guild":
                        break
                    default:
                        Bot.makeLog("warn", ["未知场景切换模型事件", event], data.self_id)
                }
                
                break
            }
            case 18:{
                Object.assign(data, {
                    sub_type: "userauthorize",
                    notice_type: event.notice_type
                })

                Bot.makeLog("info", `[U:${data.nickname || ""}(${data.user_id})]${event.switch ? "开启" : "关闭"}私信主动推送`, data.self_id)

                if (!Bot.disablePushUsers.get(data.self_id)) {
                    Bot.disablePushUsers.set(data.self_id, new Set())
                }

                if (event.switch) {
                    // 开启：从关闭列表中移除
                    Bot.disablePushUsers.get(data.self_id)?.delete(data.user_id)
                    await redis.sRem(`wind-disable-push-users:${data.self_id}`, data.user_id)
                } else {
                    // 关闭：记录进内存 Map 与 redis
                    Bot.disablePushUsers.get(data.self_id)?.add(data.user_id)
                    await redis.sAdd(`wind-disable-push-users:${data.self_id}`, data.user_id)
                }
                break
            }
            case 19:{
                Object.assign(data, {
                    sub_type: "groupauthorize",
                    notice_type: event.notice_type
                })
                
                Bot.makeLog("info", `[G:${data.group_name || ''}(${event.group_id}),U:${data?.nickname || ""}(${data.user_id})]${event.switch ? "开启" : "关闭"}群聊主动推送`, data.self_id)
                break
            }
            case 20:{
                Object.assign(data, {
                    sub_type: "groupauthorizestatus",
                    notice_type: event.notice_type
                })

                if (event.data.type === 2002 || event.data.type === 2001){
                    Bot.makeLog("info", '收到机器人管理页回调（目前无用）', data.self_id)
                    reply(0, {
                        data: {
                            claw_cfg: {
                                channel_type: "qqbot",
                                channel_ver: "9.9.9",
                                claw_type: "wind",
                                claw_ver: "6666.66.66",
                                require_mention: "always",
                                online_state: "online"
                            }
                        }
                    })
                }
                break
            }
            default:{
                Bot.makeLog("warn", `未知事件类型：type:${event.type}`, data.self_id)
                return
            }
        }
        // 黑名单拦截（在 Bot.em 下发事件前）
        if (this._checkBlacklist(data)) return

        Bot.em(`${data.post_type}.${data.message_type ?? data.notice_type}.${data.sub_type}`, data)
    },

    async makeaudit(event) {
        if (!event?.audit_id) return
        switch (event.raw.t) {
            case "MESSAGE_AUDIT_PASS":
                await redis.set(`wind-audit-message_id:${event.audit_id}`, JSON.stringify({ success: true, id: event.message_id, raw_event: event.raw }), { EX: 30 * 24 * 60 * 60 })
                break
            case "MESSAGE_AUDIT_REJECT":
                await redis.set(`wind-audit-message_id:${event.audit_id}`, JSON.stringify({ success: false, raw_event: event.raw }), { EX: 30 * 24 * 60 * 60 })
                break
            default:
                break
        }
    },

    async makeFriendNotice(data, event) {
        if (!data.sender.nickname && data.sub_type !== "decrease"){
            let user = await data.bot.pickFriend(data.user_id).getInfo(true)
            data.sender = {
                ...user,
                ...data.sender
            }
        }
        data.platform = "QQ-private-notice"
        if (data.sub_type === "decrease")
            data.sender.is_friend = false
        else
            data.sender.is_friend = true
        data.reply = msg => this.sendFriendMsg({
            ...data, user_id: event.user_id,
        }, msg, { event_id: data.event_id })
        this.setFriendMap(data)
        let userLogText = `[U:${data.nickname || ""}(${data.user_id})]`
        switch (data.sub_type){
            case "increase": {
                data.scene_type = event.scene_type
                data.scene = event.scene
                data.callback = event.scene_param
                Bot.makeLog("info", `好友新增${userLogText},${data.scene_type[data.scene] || '未知来源'}`, data.self_id)
                break
            }
            case "decrease": {
                Bot.makeLog("info", `好友减少${userLogText}`, data.self_id)
                break
            }
            case "receive_open":{
                Bot.makeLog("info", `好友${userLogText}开启主动消息接收`, data.self_id)
                break
            }
            case "receive_close":{
                Bot.makeLog("info", `好友${userLogText}关闭主动消息接收`, data.self_id)
                break
            }
            default:{
                Bot.makeLog("warn", `未知好友事件类型：sub_type:${data.sub_type}`, data.self_id)
                break
            }
        }
    },

    async makeGroupNotice(data, event) {
        data.platform = "QQ-group-notice"
        let group_data = await data.bot.pickGroup(event.group_id).getInfo()
        Object.assign(data,{
            group_id: data.bot.addPerfix(event.group_id),
            get group_name(){
                return this.group_data.group_name || ''
            },
            get group_openid(){
                return event.group_id || this.group_data.group_openid
            },
            get group_unionid(){
                return event.group_unionid || this.group_data.group_unionid
            },
            group_data: {
                ...group_data,
                group_unionid: event.group_unionid || group_data.union_group_openid,
                group_openid: event.group_id,
                in_group: data.sub_type === "del" ? false : true
            }
        })
        
        try{
            await this.setGroupMap(data)
        }catch(e){
            logger.warn('群信息记录失败')
        }

        data.reply = msg => this.sendGroupMsg({
            ...data, group_id: event.group_id,
        }, msg, { event_id: data.event_id })

        let groupLogText = `[G:${data.group_name || ''}(${data.group_id})]`
        
        let userLogText = `[U:${data.nickname || ""}(${data.user_id})]`

        switch(data.sub_type){
            case "audit": {
                data.audit_id = event.audit_id
                data.audit_time = event.audit_time
                data.pass = event.pass
                data.audit_message_id = event.message_id
                Bot.makeLog("info", `群聊${groupLogText}消息${data.audit_message_id || ""}${data.pass ? "通过" : "未通过"}`, data.self_id)
            }
            case "add": {
                Bot.makeLog("info", `新增群聊${groupLogText}`, data.self_id)
                break
            }
            case "del": {
                Bot.makeLog("info", `删除群聊${groupLogText}`, data.self_id)
                break
            }
            case "increase": {
                Bot.makeLog("info", `群聊${groupLogText}新增用户${userLogText}`, data.self_id)
                break
            }
            case "decrease": {
                Bot.makeLog("info", `群聊${groupLogText}删除用户${userLogText}`, data.self_id)
                break
            }
            case "request": {
                data.apply_source = event.apply_source
                data.invited_by = event.invited_by
                data.verify_info = event.verify_info
                data.join_request_id = event.join_request_id
                Bot.makeLog("info", `新用户${userLogText}请求加入群聊${groupLogText}`, data.self_id)
                break
            }
            case "receive_open":{
                Bot.makeLog("info", `群聊${groupLogText}开启主动消息接收`, data.self_id)
                break
            }
            case "receive_close":{
                Bot.makeLog("info", `群聊${groupLogText}关闭主动消息接收`, data.self_id)
                break
            }
            default:{
                Bot.makeLog("warn", `未知群聊事件类型：sub_type:${data.sub_type}`, data.self_id)
                break
            }
        }
    },

    async makeGuildNotice(data, event) {
        const uid = event.user_id || event.operator_id || ""

        data.sender = {
            ...(uid ? { 
                user_id: `qg_${uid}`, 
                openid: uid, 
                unionid: event.union_openid, 
                nickname: event.user_name,
                avatar: event.avatar,
                bot: event.bot,
                ...data.bot.fl.get(`qg_${uid}`) 
            } : {}),
            src_guild_id: event.guild_id
        }

        data.group_id = `qg_${event.guild_id}`
        data.guild_id = event.guild_id
        data.guild_name = event.guild_name
        data.platform = "guild-notice"

        let guildLogText = `[G:${event.guild_name || ""}(${data.group_id})]`
        let userLogText = uid ? `[U:${data.nickname || ""}(${data.user_id})]` : ""

        switch(data.sub_type){
            case "increase":{
                data.guild_data = {
                    guild_id: event.guild_id,
                    guild_name: event.guild_name,
                    guild_icon: event.icon,
                    member_count: event.member_count,
                    max_members: event.max_members,
                    description: event.description,
                    owner_id: event.owner_id,
                    joined_at: event.time,
                    in_guild: true
                }
                Bot.makeLog("info", `机器人新增频道${guildLogText}`, data.self_id)
                break
            }
            case "update":{
                data.guild_data = {
                    guild_id: event.guild_id,
                    guild_name: event.guild_name,
                    guild_icon: event.icon,
                    member_count: event.member_count,
                    max_members: event.max_members,
                    description: event.description,
                    owner_id: event.owner_id,
                    joined_at: event.time,
                    in_guild: true
                }
                Bot.makeLog("info", `频道${guildLogText}信息更新`, data.self_id)
                break
            }
            case "decrease":{
                data.guild_data = {
                    guild_id: event.guild_id,
                    guild_name: event.guild_name,
                    guild_icon: event.icon,
                    member_count: event.member_count,
                    max_members: event.max_members,
                    description: event.description,
                    owner_id: event.owner_id,
                    joined_at: event.time,
                    in_guild: true
                }
                Bot.makeLog("info", `机器人移除频道${guildLogText}`, data.self_id)
                break
            }
            case "member.increase": {
                Bot.makeLog("info", `频道${guildLogText}新增${data.sender?.bot ? "机器人" : "用户"}${userLogText}`, data.self_id)
                break
            }
            case "member.update": {
                Bot.makeLog("info", `频道${guildLogText}${data.sender?.bot ? "机器人" : "用户"}${userLogText}信息更新`, data.self_id)
                break
            }
            case "member.decrease": {
                Bot.makeLog("info", `频道${guildLogText}减少${data.sender?.bot ? "机器人" : "用户"}${userLogText}`, data.self_id)
                break
            }
            default:{
                Bot.makeLog("warn", `未知频道事件类型：sub_type:${data.sub_type}`, data.self_id)
                break
            }
        }
    },

    async makeChannelNotice(data, event) {
        const uid = event.user_id || event.operator_id || ""

        data.sender = {
            ...(uid ? { 
                user_id: `qg_${uid}`, 
                openid: uid, 
                unionid: event.union_openid, 
                nickname: event.user_name,
                avatar: event.avatar,
                bot: event.bot,
                ...data.bot.fl.get(`qg_${uid}`) 
            } : {}),
            src_guild_id: event.guild_id,
            src_channel_id: event.channel_id
        }

        data.group_id = `qg_${event.guild_id}-${event.channel_id}`
        data.platform = "guild-channel-notice"
        data.channel_name = event.channel_name || ''
        data.channel_id = event.channel_id
        data.guild_id = event.guild_id
        data.guild_name = event.guild_name

        let guildLogText = `[Guild:${event.guild_name || ""}(${event.guild_id})]`
        let channelLogText = `[Channel:${event.channel_name || ""}(${event.channel_id})]`
        let userLogText = uid ? `[U:${data.nickname || ""}(${data.user_id})]` : ""

        data.reply = msg => this.sendGuildMsg({
            ...data,
            guild_id: event.guild_id,
            channel_id: event.channel_id,
        }, msg, event_id ? { event_id: data.event_id } : {})

        switch(data.sub_type){
            case "audit": {
                data.audit_id = event.audit_id
                data.audit_time = event.audit_time
                data.pass = event.pass
                data.audit_message_id = event.message_id
                Bot.makeLog("info", `子频道[G:${event.channel_name || ""}${data.group_id}]消息${data.audit_message_id || ""}${data.pass ? "通过" : "未通过"}`, data.self_id)
                break
            }
            case "increase": {
                data.channel_type = event.channel_type
                data.channel_type_text = event.channel_type_text
                Bot.makeLog("info", `频道${guildLogText}新增${data.channel_type_text[data.channel_type] || "未知类型"}子频道${channelLogText}`, data.self_id)
                break
            }
            case "update": {
                data.channel_type = event.channel_type
                data.channel_type_text = event.channel_type_text
                Bot.makeLog("info", `${data.channel_type_text[data.channel_type] || "未知类型"}子频道[G:${event.channel_name || ""}${data.group_id}]信息变更`, data.self_id)
                break
            }
            case "decrease": {
                data.channel_type = event.channel_type
                data.channel_type_text = event.channel_type_text
                Bot.makeLog("info", `${data.channel_type_text[data.channel_type] || "未知类型"}子频道[G:${event.channel_name || ""}${data.group_id}]信息变更`, data.self_id)
                break
            }
            case "enter": {
                data.channel_type = event.channel_type
                data.channel_type_text = event.channel_type_text
                Bot.makeLog("info", `用户${userLogText}进入${data.channel_type_text[data.channel_type] || "未知类型"}子频道[G:${event.channel_name || ""}${data.group_id}]`, data.self_id)
                break
            }
            case "exit": {
                data.channel_type = event.channel_type
                data.channel_type_text = event.channel_type_text
                Bot.makeLog("info", `用户${userLogText}退出${data.channel_type_text[data.channel_type] || "未知类型"}子频道[G:${event.channel_name || ""}${data.group_id}]`, data.self_id)
                break
            }
            default:{
                Bot.makeLog("warn", `未知子频道事件类型：sub_type:${data.sub_type}`, data.self_id)
                break
            }
        }
    },

    async makeFormNotice(data, event, open_forum = false) {
        const uid = event.author_id || ""
        data.user_id = `qg_${uid}`
        data.group_id = `qg_${event.guild_id}-${event.channel_id}`

        switch(data.sub_type){
            case "audit": {
                data.thread_id = event.thread_id
                data.post_id = event.post_id
                data.reply_id = event.reply_id
                data.audit_type = event.audit_type
                data.result = event.result // 0: 通过 1: 未通过
                data.audit_err_message = event.message
                Bot.makeLog("info", `${open_forum ? "开放" : ""}论坛[${data.thread_id ? `T:${data.thread_id}` : ''}${data.post_id ? `,P:${data.post_id}` : ''}${data.reply_id ? `,R:${data.reply_id}` : ''}]审核${data.result === 1 ? "未通过" : "通过"}:${data.audit_err_message || ""}`, data.self_id)
                break
            }
            case "thread.create": {
                data.thread_info = event.thread_info
                data.title = ""
                data.content = ""
                for (const item of JSON.parse(event.thread_info?.title)?.paragraphs || []){
                    for(const i of item.elems)
                        data.title +=i.text?.text || ""
                }
                for (const item of JSON.parse(event.thread_info?.content)?.paragraphs || []){
                    for(const i of item.elems)
                        data.content += i.text?.text || ""
                }
                Bot.makeLog("info", `${open_forum ? "开放" : ""}论坛帖子[T:${data.thread_info.thread_id}]创建:[Title:${data.title || "未知标题"},Content:${data.content || "未知内容"}]`, data.self_id)
                break
            }
            case "thread.update": {
                data.thread_info = event.thread_info
                data.title = ""
                data.content = ""
                for (const item of JSON.parse(event.thread_info?.title)?.paragraphs || []){
                    for(const i of item.elems)
                        data.title += i.text?.text || ""
                }
                for (const item of JSON.parse(event.thread_info?.content)?.paragraphs || []){
                    for(const i of item.elems)
                        data.content += i.text?.text || ""
                }
                Bot.makeLog("info", `${open_forum ? "开放" : ""}论坛帖子[T:${data.thread_info.thread_id}]更新:[Title:${data.title || "未知标题"},Content:${data.content || "未知内容"}]`, data.self_id)
                break
            }
            case "thread.delete": {
                data.thread_info = event.thread_info
                data.title = ""
                data.content = ""
                for (const item of JSON.parse(event.thread_info?.title)?.paragraphs || []){
                    for(const i of item.elems)
                        data.title += i.text?.text || ""
                }
                for (const item of JSON.parse(event.thread_info?.content)?.paragraphs || []){
                    for(const i of item.elems)
                        data.content += i.text?.text || ""
                }
                Bot.makeLog("info", `${open_forum ? "开放" : ""}论坛帖子[T:${data.thread_info.thread_id}]删除:[Title:${data.title || "未知标题"},Content:${data.content || "未知内容"}]`, data.self_id)
                break
            }
            case "post.create": {
                data.post_info = event.post_info
                data.content = ""
                for (const item of JSON.parse(event.post_info?.content)?.paragraphs || []){
                    for(const i of item.elems)
                        data.content += i.text?.text || ""
                }
                Bot.makeLog("info", `${open_forum ? "开放" : ""}论坛评论[T:${data.post_info.thread_id},P:${data.post_info.post_id}]创建:[Content:${data.content || "未知内容"}]`, data.self_id)
                break
            }
            case "post.delete": {
                data.post_info = event.post_info
                data.content = ""
                for (const item of JSON.parse(event.post_info?.content)?.paragraphs || []){
                    for(const i of item.elems)
                        data.content += i.text?.text || ""
                }
                Bot.makeLog("info", `${open_forum ? "开放" : ""}论坛评论[T:${data.post_info.thread_id},P:${data.post_info.post_id}]删除:[Content:${data.content || "未知内容"}]`, data.self_id)
                break
            }
            case "reply.create": {
                data.reply_info = event.reply_info
                data.content = ""
                for (const item of JSON.parse(event.reply_info?.content)?.paragraphs || []){
                    for(const i of item.elems)
                        data.content += i.text?.text || ""
                }
                Bot.makeLog("info", `${open_forum ? "开放" : ""}论坛回复[T:${data.reply_info.thread_id},P:${data.reply_info.post_id},R:${data.reply_info.reply_id}]创建:[Content:${data.content || "未知内容"}]`, data.self_id)
                break
            }
            case "reply.delete": {
                data.reply_info = event.reply_info
                data.content = ""
                for (const item of JSON.parse(event.reply_info?.content)?.paragraphs || []){
                    for(const i of item.elems)
                        data.content += i.text?.text || ""
                }
                Bot.makeLog("info", `${open_forum ? "开放" : ""}论坛回复[T:${data.reply_info.thread_id},P:${data.reply_info.post_id},R:${data.reply_info.reply_id}]删除:[Content:${data.content || "未知内容"}]`, data.self_id)
                break
            }
            default:{
                Bot.makeLog("warn", `${open_forum ? "开放" : ""}未知论坛事件类型：sub_type:${data.sub_type}`, data.self_id)
                break
            }
        }
    },

    async makeNotice(id, event) {
        if (event.sub_type === "action") return await this.makeCallback(id, event)
        const uid = event.operator_id || event.user_id || ""
        let user = {}
        if (uid) user = (await Bot[id].fl.get(Bot[id].addPerfix(uid))) || {}
        let data = {
            avatar: `https://q.qlogo.cn/qqapp/${Bot[id].info.appid}/${uid}/0`,
            event_id: event.event_id,
            raw: event,
            raw_event: event.raw,
            bot: Bot[id],
            self_id: id,
            get openid() { return this.sender.openid },
            get unionid() { return this.sender.unionid },
            get user_id() { return this.sender.user_id },
            set user_id(newUserId) { this.sender.user_id = newUserId },
            get nickname() { return this.sender.nickname },
            get avatar() { return this.sender.avatar },
            set avatar(newAvatar) { this.sender.avatar = newAvatar },
            sender: {
                user_id: uid ? Bot[id].addPerfix(uid) : "",
                bot: event.author?.bot || user?.bot || false,
                avatar: `https://q.qlogo.cn/qqapp/${Bot[id].info.appid}/${uid}/0` || user.avatar || "",
                unionid: event.union_openid || user?.unionid || "",
                openid: event.operator_id || event.user_id || user?.openid || "",
                nickname: event.user_name || user?.nickname || ""
            },
            post_type: event.post_type,
            notice_type: event.notice_type,
            sub_type: event.sub_type,
            notice_id: event.notice_id,
            time: event.timestamp || Math.floor(Date.now() / 1000),
        }

        switch (data.notice_type) {
            case "friend":
                await this.makeFriendNotice(data, event)
                break
            case "group":
                await this.makeGroupNotice(data, event)
                break
            case "guild":
                await this.makeGuildNotice(data, event)
                break
            case "channel":
                await this.makeChannelNotice(data, event)
                break
            case "forum":
                await this.makeFormNotice(data, event)
                break
            case "open_forum":
                await this.makeFormNotice(data, event, true)
                break
            default:
                Bot.makeLog("warn", ["未知来源通知", event], id)
                break
        }

        // 黑名单拦截（在 Bot.em 下发事件前）
        if (this._checkBlacklist(data)) return

        // 统计入群 / 被踢 / 好友增减（内部按 notice_type + sub_type 过滤）
        recordNotice(data)

        Bot.em(`${data.post_type}.${data.notice_type}.${data.sub_type}`, data)
    }
}
