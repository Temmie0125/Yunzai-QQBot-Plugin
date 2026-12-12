// pick 方法 / 构造消息对象 / 群管方法
import { config, configSave, blacklist } from "./context.js"
import { getMessageIdByMsgIdx, getMessageByMsgIdx, getMessageByMsgId } from "../lib/message.js"

export const pickMethods = {
    rfc3339CN(seconds = 0) {
        const d = new Date(Date.now() + seconds * 1000);

        const pad = n => n.toString().padStart(2, "0");

        const utc = d.getTime();
        const cst = new Date(utc + 8 * 60 * 60 * 1000);

        return (
            `${cst.getUTCFullYear()}-${pad(cst.getUTCMonth() + 1)}-${pad(cst.getUTCDate())}` +
            `T${pad(cst.getUTCHours())}:${pad(cst.getUTCMinutes())}:${pad(cst.getUTCSeconds())}` +
            `+08:00`
        );
    },

    pickFriend(id, user_id) {
        if (typeof user_id !== "string")
            user_id = String(user_id)
        else if (user_id.startsWith("qg_"))
            return this.pickGuildFriend(id, user_id)
        const i = {
            ...Bot[id].fl.get(user_id),
            self_id: id,
            bot: Bot[id],
            user_id: Bot[id].removePerfix(user_id),
            platform: "QQ-private"
        }
        return {
            ...i,
            sendMsg: msg => this.sendFriendMsg(i, msg, { sender: { nickname: i.nickname || '' } }),
            getMsg: async (message_id) => {
                if (!message_id) return
                if (message_id.startsWith("ROBOT1.0_")){
                    const full = await getMessageByMsgId(message_id)
                    if (full) return full
                }else {
                    const refIdx = message_id
                    const full = await getMessageByMsgIdx(refIdx)
                    if (full) return full
                }
                logger.warn('getMsg接口查询失败，未查询到记录信息')
                return { message_id: '', message: {} }
            },
            recallMsg: message_id => this.recallFriendMsg(i, message_id),
            getInfo: async (force = false) =>{ // 兼容
                let data = i.bot.fl.get(Bot[id].addPerfix(i.user_id))
                if (!force && data && data.nickname)
                    return data
                let friendInfo = await i.bot.sdk.getFriendInfo(i.user_id)
                data = {
                    ...data,
                    nickname: friendInfo.username,
                    unionid: friendInfo.union_openid,
                    openid: i.user_id,
                    new_avatar: friendInfo.avatar,
                    avatar: `https://q.qlogo.cn/qqapp/${i.bot.info.appid}/${i.user_id}/0?t=${Date.now()}`,
                    allow_proactive_msg: friendInfo.allow_proactive_msg
                }
                i.bot.fl.set(Bot[id].addPerfix(i.user_id), data)
                return data
            },
            getAvatarUrl: () => `https://q.qlogo.cn/qqapp/${i.bot.info.appid}/${i.user_id}/0?t=${Date.now()}`,
        }
    },

    pickMember(id, group_id, user_id) {
        if (typeof group_id !== "string")
            group_id = String(group_id)
        if (typeof user_id !== "string")
            user_id = String(user_id)
        else if (user_id.startsWith("qg_"))
            return this.pickGuildMember(id, group_id, user_id)
        const i = {
            ...Bot[id].fl.get(user_id),
            ...Bot[id].gml.get(group_id)?.get(user_id),
            self_id: id,
            bot: Bot[id],
            user_id: Bot[id].removePerfix(user_id),
            group_id: Bot[id].removePerfix(group_id),
            platform: "QQ-group-member"
        }
        return {
            ...this.pickFriend(id, user_id),
            ...i,
            sendMsg: (msg, message_id = undefined) => this.sendFriendMsg(i, msg, { id: message_id, sender: { nickname: i.nickname || '' } }),
            getInfo: async (force = false) =>{ // 兼容
                let data = i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.get(Bot[id].addPerfix(i.user_id))
                if (!force && data && data.nickname) return data
                data = {
                    ...(i.bot.fl.get(Bot[id].addPerfix(i.group_id))?.get(Bot[id].addPerfix(i.user_id))),
                    ...data
                }
                if (!force && data && data.nickname) return data
                let memberInfo = await i.bot.sdk.getGroupMemberInfo(i.group_id, i.user_id)
                data = {
                    ...data,
                    nickname: memberInfo.username,
                    card: memberInfo.member_nickname || memberInfo.username,
                    openid: i.user_id,
                    unionid: memberInfo.union_openid,
                    new_avatar: memberInfo.avatar,
                    avatar: `https://q.qlogo.cn/qqapp/${i.bot.info.appid}/${i.user_id}/0?t=${Date.now()}`,
                    bot: memberInfo.bot,
                    role: memberInfo.member_role
                }
                i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.set(Bot[id].addPerfix(i.user_id), data)
                return data
            },
            getGroupMemberInfo: () => i.bot.sdk.getGroupMemberInfo(i.group_id, i.user_id),
            kickGroupMember: () => i.bot.sdk.kickGroupMembers(i.group_id, [i.user_id]),
            kick: () => i.bot.sdk.kickGroupMembers(i.group_id, [i.user_id]), //兼容
            getAvatarUrl: () => `https://q.qlogo.cn/qqapp/${i.bot.info.appid}/${i.user_id}/0?t=${Date.now()}`,
            muteGroupMember: (seconds) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.group_id}, ${i.user_id}`,
                    true,
                )
                if (seconds === undefined) {
                    seconds = 120;
                }
                let end_time = this.rfc3339CN(seconds)
                return i.bot.sdk.muteGroupMember(i.group_id, "update", [i.user_id], end_time);
            },
            unmuteGroupMember: () => {
                Bot.makeLog(
                    "info",
                    `解除群成员禁言：`,
                    `${i.self_id} => ${i.group_id}, ${i.user_id}`,
                    true,
                )
                return i.bot.sdk.muteGroupMember(i.group_id, "del", [i.user_id]);
            },
            mute: (seconds) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.group_id}, ${i.user_id}`,
                    true,
                )
                if (seconds === undefined) {
                    seconds = 120;
                }
                let end_time = this.rfc3339CN(seconds)
                return i.bot.sdk.muteGroupMember(i.group_id, "update", [i.user_id], end_time);
            }, // 同步野鸡方法
            unmute: () => {
                Bot.makeLog(
                    "info",
                    `解除群成员禁言：`,
                    `${i.self_id} => ${i.group_id}, ${i.user_id}`,
                    true,
                )
                return i.bot.sdk.muteGroupMember(i.group_id, "del", [i.user_id]);
            }, // 同步野鸡方法
            approveRequest: (join_request_id) => {
                Bot.makeLog(
                    "info",
                    `同意入群申请：`,
                    `${i.self_id} => ${i.group_id}, ${i.user_id}`,
                    true,
                )
                return i.bot.sdk.approvalGroupRequest(i.group_id, i.user_id, "approve", join_request_id)
            },
            declineRequest: (join_request_id, reject_reason = "", add_to_member_blacklist = false) => {
                Bot.makeLog(
                    "info",
                    `拒绝入群申请：`,
                    `${i.self_id} => ${i.group_id}, ${i.user_id}`,
                    true,
                )
                return i.bot.sdk.approvalGroupRequest(i.group_id, i.user_id, "decline", join_request_id, reject_reason, add_to_member_blacklist)
            },
            get is_owner() {
                return (i.role ?? i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.get(Bot[id].addPerfix(i.user_id))?.role) === "owner"
            },
            get is_admin() {
                return (i.role ?? i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.get(Bot[id].addPerfix(i.user_id))?.role) === "admin" || this.is_owner
            }
        }
    },

    pickGroup(id, group_id) {
        if (typeof group_id !== "string")
            group_id = String(group_id)
        else if (group_id.startsWith("qg_"))
            return this.pickGuild(id, group_id)
        const i = {
            ...Bot[id].gl.get(group_id),
            self_id: id,
            bot: Bot[id],
            group_id: Bot[id].removePerfix(group_id),
            platform: "QQ-group"
        }
        return {
            ...i,
            sendMsg: msg => this.sendGroupMsg(i, msg, { group_data: { group_name: i.group_name || '' } }),
            recallMsg: message_id => this.recallGroupMsg(i, message_id),
            getMsg: async (message_id) => {
                if (!message_id) return
                if (message_id.startsWith("ROBOT1.0_")){
                    const full = await getMessageByMsgId(message_id)
                    if (full) return full
                }else {
                    const refIdx = message_id
                    const full = await getMessageByMsgIdx(refIdx)
                    if (full) return full
                }
                logger.warn('getMsg接口查询失败，未查询到记录信息')
                return { message_id: '', message: {} }
            },
            getInfo: async (force = false) => {
                let data = i.bot.gl.get(Bot[id].addPerfix(i.group_id))
                if (!force && data && data.group_name) return data
                let groupInfo = await i.bot.sdk.getGroupInfo(i.group_id)
                data = {
                    ...data,
                    ...groupInfo,
                    group_unionid: groupInfo.union_group_openid
                }
                i.bot.gl.set(Bot[id].addPerfix(i.group_id), data)
                return data
            },
            getAvatarUrl: () => `https://q.qlogo.cn/g?b=qq&nk=1&s=100`, // 暂时占位
            pickMember: user_id => this.pickMember(id, group_id, user_id),
            getMemberMap: () => i.bot.gml.get(Bot[id].addPerfix(i.group_id)),
            getGroupMemberList: (cursor = undefined) => i.bot.sdk.getGroupMemberList(i.group_id, cursor),
            getMemberList: (cursor = undefined) => i.bot.sdk.getGroupMemberList(i.group_id, cursor), // 兼容野鸡
            getGroupMemberInfo: user_id => i.bot.sdk.getGroupMemberInfo(i.group_id, user_id),
            getGroupInfo: () => i.bot.sdk.getGroupInfo(i.group_id),
            //getInfo: () => i.bot.sdk.getGroupInfo(i.group_id), // 同步野鸡方法
            getBotStatus: async (force = false) => {
                let bot = i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.get(i.self_id)
                if (force || !bot) {
                    let botStatus = await i.bot.sdk.getGroupBotInfo(i.group_id)
                    botStatus = {
                        ...botStatus,
                        user_id: i.self_id,
                        bot: true,
                        nickname: i.bot.nickname,
                        avatar: i.bot.avatar,
                        card: i.bot.nickname,
                        openid: botStatus.member_openid,
                        role: botStatus.member_role,
                    }
                    i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.set(i.self_id, botStatus)
                    i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.set(Bot[id].addPerfix(botStatus.openid), botStatus)
                    if (!config.bot_openid[i.self_id]){
                        config.bot_openid[i.self_id] = botStatus.openid
                        await configSave()
                    }
                    return botStatus
                }
                if (!config.bot_openid[i.self_id] && bot.openid){
                    config.bot_openid[i.self_id] = bot.openid
                    await configSave()
                }
                return bot
            },
            kickMember: (user_ids, add_to_member_blacklist = false) => { // 兼容
                if (typeof user_ids === 'string') user_ids = [user_ids]
                return i.bot.sdk.kickGroupMembers(i.group_id, user_ids.map(item => item = Bot[id].removePerfix(item)), add_to_member_blacklist)
            },
            kickGroupMembers: (user_ids, add_to_member_blacklist = false) => {
                if (typeof user_ids === 'string') user_ids = [user_ids]
                return i.bot.sdk.kickGroupMembers(i.group_id, user_ids.map(item => item = Bot[id].removePerfix(item)), add_to_member_blacklist)
            },
            muteGroupMember: (user_id, seconds) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.group_id}, ${user_id}`,
                    true,
                )
                if (seconds === undefined) {
                    seconds = 120;
                }
                let end_time = this.rfc3339CN(seconds)
                return i.bot.sdk.muteGroupMember(i.group_id, "update", [Bot[id].removePerfix(user_id)], end_time);
            },
            unmuteGroupMember: (user_id) => {
                Bot.makeLog(
                    "info",
                    `解除群成员禁言：`,
                    `${i.self_id} => ${i.group_id}, ${user_id}`,
                    true,
                )
                return i.bot.sdk.muteGroupMember(i.group_id, "del", [Bot[id].removePerfix(user_id)]);
            },
            muteMember: (user_id, seconds) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.group_id}, ${user_id}`,
                    true,
                )
                if (seconds === undefined) {
                    seconds = 120;
                }
                let end_time = this.rfc3339CN(seconds)
                return i.bot.sdk.muteGroupMember(i.group_id, "update", [Bot[id].removePerfix(user_id)], end_time);
            }, // 同步野鸡方法
            unmuteMember: (user_id) => {
                Bot.makeLog(
                    "info",
                    `解除群成员禁言：`,
                    `${i.self_id} => ${i.group_id}, ${user_id}`,
                    true,
                )
                return i.bot.sdk.muteGroupMember(i.group_id, "del", [Bot[id].removePerfix(user_id)]);
            }, // 同步野鸡方法
            muteGroupMembers: (userlist, seconds) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.group_id}, ${userlist.join("、")}`,
                    true,
                )
                if (seconds === undefined) {
                    seconds = 120;
                }
                let end_time = this.rfc3339CN(seconds)
                return i.bot.sdk.muteGroupMember(i.group_id, "update", userlist.map(item => item = Bot[id].removePerfix(item)), end_time);
            },
            unmuteGroupMembers: (userlist) => {
                Bot.makeLog(
                    "info",
                    `解除群成员禁言：`,
                    `${i.self_id} => ${i.group_id}, ${userlist.join("、")}`,
                    true,
                )
                return i.bot.sdk.muteGroupMember(i.group_id, "del", userlist.map(item => item = Bot[id].removePerfix(item)));
            },
            getGroupmuteState: () => {
                return i.bot.sdk.getGroupmuteState(i.group_id);
            },
            approveRequest: (user_id, join_request_id) => {
                Bot.makeLog(
                    "info",
                    `同意入群申请：`,
                    `${i.self_id} => ${i.group_id}, ${user_id}`,
                    true,
                )
                return i.bot.sdk.approvalGroupRequest(i.group_id, Bot[id].removePerfix(user_id), "approve", join_request_id)
            },
            declineRequest: (user_id, join_request_id, reject_reason = "", add_to_member_blacklist = false) => {
                Bot.makeLog(
                    "info",
                    `拒绝入群申请：`,
                    `${i.self_id} => ${i.group_id}, ${user_id}`,
                    true,
                )
                return i.bot.sdk.approvalGroupRequest(i.group_id, Bot[id].removePerfix(user_id), "decline", join_request_id, reject_reason, add_to_member_blacklist)
            },
            getGroupRequestList: () => {
                return i.bot.sdk.getGroupRequestList(i.group_id)
            },
            getGroupMemberBlackList: () => i.bot.sdk.getGroupMemberBlackList(i.group_id),
            addGroupMemberBlackList: (member_openids) => {
                if (typeof member_openids === 'string') member_openids = [member_openids]
                return i.bot.sdk.changeGroupMemberBlackList(i.group_id, 'add', member_openids.map(item => item = Bot[id].removePerfix(item)))
            },
            delGroupMemberBlackList: (member_openids) => {
                if (typeof member_openids === 'string') member_openids = [member_openids]
                return i.bot.sdk.changeGroupMemberBlackList(i.group_id, 'del', member_openids.map(item => item = Bot[id].removePerfix(item)))
            },
            get is_owner() {
                let bot = i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.get(i.self_id)
                if (!bot) this.getBotStatus()
                return bot?.role === "owner"
            },
            get is_admin() {
                let bot = i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.get(i.self_id)
                if (!bot) this.getBotStatus()
                return bot?.role === "admin" || this.is_owner
            }
        }
    },

    pickGuildFriend(id, user_id) {
        const i = {
            ...Bot[id].fl.get(user_id),
            self_id: id,
            bot: Bot[id],
            user_id: user_id.replace(/^qg_/, ""),
            platform: "guild-private"
        }
        return {
            ...i,
            sendMsg: msg => this.sendDirectMsg(i, msg),
            recallMsg: (message_id, hide) => this.recallDirectMsg(i, message_id, hide),
        }
    },

    pickGuildMember(id, group_id, user_id) {
        const guild_id = group_id.replace(/^qg_/, "").split("-")
        const i = {
            ...Bot[id].fl.get(user_id),
            ...Bot[id].gml.get(group_id)?.get(user_id),
            self_id: id,
            bot: Bot[id],
            src_guild_id: guild_id[0],
            src_channel_id: guild_id[1],
            user_id: user_id.replace(/^qg_/, ""),
            platform: "guild-channel-member"
        }
        return {
            ...this.pickGuildFriend(id, user_id),
            ...i,
            sendMsg: msg => this.sendDirectMsg(i, msg),
            recallMsg: (message_id, hide) => this.recallDirectMsg(i, message_id, hide),
        }
    },

    pickGuild(id, group_id) {
        const guild_id = group_id.replace(/^qg_/, "").split("-")
        const i = {
            ...Bot[id].gl.get(group_id),
            self_id: id,
            bot: Bot[id],
            guild_id: guild_id[0],
            channel_id: guild_id[1],
            platform: "guild-channel"
        }
        return {
            ...i,
            sendMsg: msg => this.sendGuildMsg(i, msg),
            getInfo: () => {
                return i.bot.sdk.getGuildInfo(i.guild_id)
            },
            getChannelList: () => {
                return i.bot.sdk.getChannelList(i.guild_id)
            },
            getMemberList: () => {
                return i.bot.sdk.getGuildMemberList(i.guild_id)
            },
            recallMsg: (message_id, hide) => this.recallGuildMsg(i, message_id, hide),
            pickMember: user_id => this.pickGuildMember(id, group_id, user_id),
            getMemberMap: () => i.bot.gml.get(group_id),
        }
    },

    async makeFriendMessage(data, event) {
        data.sender = {
            user_id: data.bot.addPerfix(event.sender.user_id),
            bot: event.sender.bot,
            nickname: event.sender.nickname,
            avatar: `https://q.qlogo.cn/qqapp/${data.bot.info.appid}/${event.sender.user_id}/0?t=${Date.now()}`,
            new_avatar: event.sender.avatar,
            unionid: event.sender.union_openid,
            openid: event.sender.user_id,
            is_friend: true
        }
        Bot.makeLog("info", `好友消息：[U:${data.nickname}(${data.user_id})] ${data.raw_message}`, data.self_id)

        for (const item of event.message_scene.ext) {
            const eqIndex = item.indexOf("=")
            if (eqIndex === -1) {
                logger.info(`${item} 非kv标准跳过`)
                continue
            }

            const key = item.slice(0, eqIndex)
            const value = item.slice(eqIndex + 1)
            if (blacklist.has(key)) {
                logger.info(`${item} 由于 ${key} 有风险被过滤`)
            } else {
                data[key] = value;
            }
        }
        data.extKv = event.extKv

        data.msg_elements = event.msg_elements || []

        data.platform = "QQ-private"

        data.reply = msg => this.sendFriendMsg({
            ...data, user_id: event.sender.user_id,
        }, msg, { id: data.message_id, event_id: data.event_id, hideAvatar: data.hideAvatar })

        data.getReply = async () => {
            const refIdx = data.ref_msg_idx || data.message?.find(i => i?.type === 'reply')?.id
            if (!refIdx) return
            const full = await getMessageByMsgIdx(refIdx)
            if (full) return full
            const message_id = await getMessageIdByMsgIdx(refIdx)
            let message = [] 
            for (const msg_element of data.msg_elements){
                if(msg_element.attachments){
                for (const attachment of msg_element.attachments){
                    const { content_type, content, ...rest } = attachment
                    message.push({
                        type:content_type.split('/')[0],
                        ...(content !== undefined && { summary: content }),
                        ...rest
                    })
                }
                }
                if(msg_element.content) 
                    message.push({
                        type:'text',
                        text: msg_element.content
                    })
                if(msg_element.ark_data) 
                    message.push({
                        type:'ark',
                        ...msg_element.ark_data
                    })
            }
            return { message_id, message }
        }

        data.getGenerateUrl = callback_data => data.bot.sdk.getGenerateUrl(callback_data)
        data.sendInputNotify = input_second => data.bot.sdk.sendFriendInputNotify(data.openid, 1, input_second || 30, data.message_id)

        await this.setFriendMap(data)
    },

    async makeGroupMessage(data, event) {
        data.sender = {
            user_id: data.bot.addPerfix(event.sender.user_id),
            bot: event.sender.bot,
            card: event.sender.card,
            nickname: event.sender.nickname || event.sender.card,
            avatar: `https://q.qlogo.cn/qqapp/${data.bot.info.appid}/${event.sender.user_id}/0?t=${Date.now()}`,
            new_avatar: event.sender.avatar,
            unionid: event.sender.union_openid || "",
            openid: event.sender.user_id || "",
            role: event.sender.role || "member",
        }
        data.group_id = data.bot.addPerfix(event.group_id)
        data.group_openid = event.group_id
        data.group_unionid = event.group_unionid

        let group_data = await data.bot.pickGroup(data.group_id).getInfo()
        
        data.group_data = {
            ...group_data,
            in_group: true,
            group_unionid: event.group_unionid || group_data.union_group_openid,
            group_openid: event.group_id
        }
        data.group_name = data.group_data.group_name

        Bot.makeLog("info", `群消息：[G:${data.group_name}(${data.group_id}), U:${data.nickname}(${data.user_id})] ${data.raw_message}`, data.self_id)

        for (const item of event.message_scene.ext) {
            const eqIndex = item.indexOf("=")
            if (eqIndex === -1) {
                logger.info(`${item} 非kv标准跳过`)
                continue
            }

            const key = item.slice(0, eqIndex)
            const value = item.slice(eqIndex + 1)
            if (blacklist.has(key)) {
                logger.info(`${item} 由于 ${key} 有风险被过滤`)
            } else {
                data[key] = value;
            }
        }
        data.extKv = event.extKv

        data.msg_elements = event.msg_elements || []

        data.reply_user = event.msg_elements?.[0]?.author || {}

        data.mentions = event.mentions || []

        const atUser = data.mentions.find(m => !m.bot) ?? data.mentions.at(-1) ?? null;

        data.at = atUser?.member_openid && !atUser?.is_you ? data.bot.addPerfix(atUser.member_openid) : null;

        data.atall = data.mentions.some(m => m.scope === "all")
        data.atme = !!atUser?.is_you
        data.atBot = !!atUser?.bot

        if (!config.bot_openid[data.self_id]) {
            await data.bot.pickGroup(data.group_id).getBotStatus()
        }

        if (config.bot_openid[data.self_id]) {
            data.bot_openid = config.bot_openid[data.self_id]
        }
        data.getBotInfo = config.bot_openid[data.self_id]
            ? async () => {
                return await data.group.getGroupMemberInfo(config.bot_openid[data.self_id])
            }
            : async () => {
                let botState = await data.group.getBotStatus()
                if (!botState?.openid) botState = await data.group.getBotStatus(true)
                return await data.group.getGroupMemberInfo(botState?.openid)
            }

        data.platform = "QQ-group"

        data.reply = msg => this.sendGroupMsg({
            ...data, group_id: event.group_id,
        }, msg, { id: data.message_id })

        data.replyPrivate = msg => this.sendFriendMsg({
            ...data, user_id: event.sender.user_id,
        }, msg, { id: data.message_id, hideAvatar: data.hideAvatar })

        data.getReply = async () => {
            const refIdx = data.ref_msg_idx || data.message?.find(i => i?.type === 'reply')?.id
            if (!refIdx) return
            const full = await getMessageByMsgIdx(refIdx)
            if (full) return full
            const message_id = await getMessageIdByMsgIdx(refIdx)
            let message = [] 
            for (const msg_element of data.msg_elements){
                if(msg_element.attachments){
                for (const attachment of msg_element.attachments){
                    const { content_type, content, ...rest } = attachment
                    message.push({
                        type:content_type.split('/')[0],
                        ...(content !== undefined && { summary: content }),
                        ...rest
                    })
                }
                }
                if(msg_element.content) 
                    message.push({
                        type:'text',
                        text: msg_element.content
                    })
                if(msg_element.ark_data) 
                    message.push({
                        type:'ark',
                        ...msg_element.ark_data
                    })
            }
            return { message_id, message }
        }

        if (data.raw_event?.t === "GROUP_AT_MESSAGE_CREATE") data.message.unshift({ type: "at", qq: data.self_id })

        data.getGenerateUrl = callback_data => data.bot.sdk.getGenerateUrl(callback_data)

        await this.setGroupMap(data)
        let fldata = {
            bot: data.bot,
            user_id: data.user_id,
            sender: JSON.parse(JSON.stringify(data.sender))
        }
        delete fldata.sender.role
        delete fldata.sender.card
        await this.setFriendMap(fldata)
    },

    async makeDirectMessage(data, event) {
        data.sender = {
            ...data.bot.fl.get(`qg_${event.sender.user_id}`),
            ...event.sender,
            user_id: `qg_${event.sender.user_id}`,
            bot: event.sender.bot,
            nickname: event.sender.nickname,
            avatar: event.sender.avatar,
            guild_id: event.guild_id,
            channel_id: event.channel_id,
            src_guild_id: event.src_guild_id,
            unionid: event.sender.union_openid || "",
            openid: event.sender.user_id
        }
        Bot.makeLog("info", `频道私聊消息：[GUser:${data.sender.nickname}(${data.user_id})] ${data.raw_message}`, data.self_id)

        data.platform = "guild-private"

        data.reply = msg => this.sendDirectMsg({
            ...data,
            user_id: event.user_id,
            guild_id: event.guild_id,
            channel_id: event.channel_id,
        }, msg, { id: data.message_id })
        await this.setFriendMap(data)
    },

    async makeGuildMessage(data, event) {
        data.message_type = "group"
        data.sender = {
            ...data.bot.fl.get(`qg_${event.sender.user_id}`),
            ...event.sender,
            user_id: `qg_${event.sender.user_id}`,
            bot: event.sender.bot,
            nickname: event.sender.nickname,
            card: event.sender.card,
            avatar: event.sender.avatar,
            src_guild_id: event.guild_id,
            src_channel_id: event.channel_id,
            unionid: event.sender.union_openid || "",
            openid: event.sender.user_id
        }
        data.group_id = `qg_${event.guild_id}-${event.channel_id}`

        data.platform = "guild-channel"

        Bot.makeLog("info", `频道消息：[Guild:(${data.group_id}),GUser:${data.sender.nickname}(${data.user_id})] ${data.raw_message}`, data.self_id)
        data.reply = msg => this.sendGuildMsg({
            ...data,
            guild_id: event.guild_id,
            channel_id: event.channel_id,
        }, msg, { id: data.message_id })
        await this.setFriendMap(data)
        await this.setGroupMap(data)
    },

    async setFriendMap(data) {
        if (!data.user_id) return
        await data.bot.fl.set(data.user_id, {
            ...data.bot.fl.get(data.user_id),
            ...data.sender,
        })
    },

    async setGroupMap(data) {
        if (!data.group_id) return
        await data.bot.gl.set(data.group_id, {
            ...data.bot.gl.get(data.group_id),
            ...data.group_data,
            group_id: data.group_id,
            group_name: data.group_name || "",
        })
        let gml = data.bot.gml.get(data.group_id)
        if (!gml) {
            gml = new Map
            await data.bot.gml.set(data.group_id, gml)
        }
        await gml.set(data.user_id, {
            ...gml.get(data.user_id),
            ...data.sender,
        })
    },

    async delGroupMemberMap(data) {
        if (!data.group_id || !data.user_id) return;

        const gml = data.bot.gml.get(data.group_id);
        if (!gml) return;

        await gml.delete(data.user_id);
    },

    async delGroupMap(data) {
        if (!data.group_id) return;
        await data.bot.gl.delete(data.group_id)
        await data.bot.gml.delete(data.group_id)
    }
}
