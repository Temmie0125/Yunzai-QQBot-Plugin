// pick 方法 / 构造消息对象 / 群管方法
import { config, configSave, blacklist, avatarCacheKey } from "./context.js"
import {
    getMessageIdByMsgIdx,
    getMessageByMsgIdx,
    getMessageByMsgId,
    indexMessageRefs,
    findMessageIdByQuote,
    getLearnedRefId,
    saveLearnedRefId,
    saveFreshMedia,
    mergeFreshMedia,
    textVariants,
} from "../lib/message.js"

// Bot 在各群的角色缓存（官方bot_state接口），key: `${self_id}:${group_openid}`
// 群管命令的 group.is_admin/is_owner 判断依赖它，TTL 内复用，避免每条命令打一次API
const botRoleCache = new Map()
const BOT_ROLE_TTL = 10 * 60 * 1000

// 强制刷新角色缓存（忽略TTL），返回最新角色；失败时保留旧值
async function fetchBotRole(self_id, group_id) {
    try {
        const info = await Bot[self_id].sdk.getGroupBotInfo(group_id)
        const role = info?.member_role || "member"
        botRoleCache.set(`${self_id}:${group_id}`, { role, time: Date.now() })
        return role
    } catch (err) {
        Bot.makeLog("debug", ["获取Bot群内角色失败", err], self_id)
        return undefined
    }
}

// 带TTL的角色查询：命中直接返回，过期则后台刷新并先返回旧值
function getCachedBotRole(self_id, group_id) {
    const key = `${self_id}:${group_id}`
    const cached = botRoleCache.get(key)
    if (!cached || Date.now() - cached.time > BOT_ROLE_TTL)
        fetchBotRole(self_id, group_id).catch(() => {})
    return cached?.role
}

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

    // 标准化用户头像获取：官方Bot平台用户只有OpenID（32位十六进制），没有QQ号，
    // 需走 qqapp 头像接口 https://q.qlogo.cn/qqapp/{appid}/{openid}/{size}（size 支持 0/100/640，0 为原图）。
    // 真实QQ号（非OpenID格式）回退标准 qlogo 接口。user_id 支持裸ID或 "self_id:ID" 复合格式。
    // URL按 avatarCacheMinutes 分桶追加t参数：官方CDN对头像下发 max-age=30天，
    // 渲染插件的浏览器HTTP缓存会让换头像后持续显示旧图（schedule生日列表曾复现）
    getAvatarUrl(self_id, user_id, size = 100) {
        user_id = String(user_id ?? "")
        const id = self_id ? user_id.replace(`${self_id}${config.sep}`, "") : user_id
        const t = `t=${avatarCacheKey()}`
        if (/^[0-9A-F]{32}$/i.test(id)) {
            const appid = Bot[self_id]?.info?.appid
            if (appid) return `https://q.qlogo.cn/qqapp/${appid}/${id}/${size}?${t}`
        }
        return `https://q1.qlogo.cn/g?b=qq&nk=${id}&s=${size}&${t}`
    },

    // 强实时头像：在分桶URL之上再追加每次调用都变化的rt参数，完全绕过本地与CDN缓存。
    // 仅用于pick实例的实时取用（getInfo等），Bot.getAvatarUrl保持分桶稳定以便同桶内复用缓存
    getAvatarUrlFresh(self_id, user_id, size = 100) {
        return this.getAvatarUrl(self_id, user_id, size) + `&rt=${Date.now()}`
    },

    // 查询Bot在群内的角色（owner/admin/member），供外部（如群消息事件）预热缓存
    getBotRole(self_id, group_id) {
        return getCachedBotRole(self_id, group_id) ?? fetchBotRole(self_id, group_id)
    },

    // 用群状态事件增量更新缓存：角色 TTL 缓存 + gml 中机器人自身条目的字段
    async setBotStatusCache(self_id, group_id, patch = {}, role, extraOpenids = []) {
        if (!self_id || !group_id) return
        if (role) botRoleCache.set(`${self_id}:${group_id}`, { role, time: Date.now() })
        const bot = Bot[self_id]
        const gml = bot?.gml?.get(bot.addPerfix(group_id))
        if (!gml) return
        const keys = new Set([self_id])
        if (config.bot_openid?.[self_id]) keys.add(bot.addPerfix(config.bot_openid[self_id]))
        for (const openid of extraOpenids) if (openid) keys.add(bot.addPerfix(openid))
        for (const key of keys) {
            const old = gml.get(key)
            if (old) await gml.set(key, { ...old, ...patch })
        }
    },

    // 通过 ref_msg_idx 从本地消息索引换取被引用消息的真实message_id
    // （官方事件不直接下发被引用消息ID，引用撤回/回复等依赖此换算）
    async getRefMessageId(ref_msg_idx) {
        if (!ref_msg_idx) return ""
        try {
            const stored = await redis.get(`wind-msg-idx:${ref_msg_idx}`)
            return stored ? JSON.parse(stored)?.message_id || "" : ""
        } catch {
            return ""
        }
    },

    // 从本地消息存储按message_id查回完整消息（引用撤回、获取引用内容等）
    // 成员消息存 wind-msg；Bot自身消息存 wind-bot-msg，且群聊以裸群openid为键，与成员存储的复合键不同
    async getStoredMsg(type, key, message_id) {
        if (!message_id) return null
        // SQLite 后端：消息不在 redis ZSET，直接查表
        if (Bot.storageBackend === "sqlite" && Bot.MessageDB) {
            try {
                const row = await Bot.MessageDB.findOne({ where: { message_id }, order: [["timestamp", "DESC"]] })
                if (row) return await mergeFreshMedia(Bot.MessageDB.unpack(row))
            } catch (err) {
                Bot.makeLog("debug", ["查询本地消息失败", err], String(key))
            }
        }
        const keys = [key]
        if (String(key).includes(config.sep))
            keys.push(String(key).slice(String(key).indexOf(config.sep) + 1))
        for (const prefix of ["wind-msg", "wind-bot-msg"]) {
            for (const k of keys) {
                try {
                    const items = await redis.zRange(`${prefix}:${type}:${k}`, 0, -1)
                    for (let i = items.length - 1; i >= 0; i--) {
                        let m = items[i]
                        if (typeof m === "string") {
                            try { m = JSON.parse(m) } catch { continue }
                        }
                        if (m?.message_id === message_id) {
                            // 兼容历史数据：sendSentMessage 曾把段数组双重嵌套为 [[seg,...]]
                            if (Array.isArray(m.message) && m.message.length === 1 && Array.isArray(m.message[0]))
                                m.message = m.message[0]
                            // 合并引用时记录的新鲜附件URL（存储段的 rkey 可能已过期）
                            return await mergeFreshMedia(m)
                        }
                    }
                } catch (err) {
                    Bot.makeLog("debug", ["查询本地消息失败", err], String(k))
                }
            }
        }
        return null
    },

    // 索引未覆盖时的历史兜底扫描（回填未完成 / 跨版本老数据）：
    // 从新到旧比对引用元素的附件 fileid、文件名、内嵌稳定URL与归一化文本，命中即回写指纹索引。
    // 注意：这里不再有"取会话最近一张图"的兜底——匹配不到宁可标记未解析，也不能返回无关图片。
    async scanStoredMsgForQuote(type, key, content, attachments = []) {
        try {
            const keys = [key]
            if (String(key).includes(config.sep))
                keys.push(String(key).slice(String(key).indexOf(config.sep) + 1))
            const fileIds = attachments
                .map(a => String(a?.url || "").match(/[?&]fileid=([^&]+)/)?.[1])
                .filter(Boolean)
            const fileNames = attachments.map(a => a?.filename).filter(Boolean)
            const stableUrls = [...String(content || "").matchAll(/!\[[^\]]*\]\(\s*(https?:\/\/[^)\s]+)\s*\)/g)].map(m => m[1])
            const wantedTexts = new Set(textVariants(content))
            const byContent = wantedTexts.size > 0
            for (const prefix of ["wind-msg", "wind-bot-msg"]) {
                for (const k of keys) {
                    let items
                    try {
                        items = await redis.zRange(`${prefix}:${type}:${k}`, -500, -1)
                    } catch {
                        continue
                    }
                    for (let i = items.length - 1; i >= 0; i--) {
                        let m = items[i]
                        if (typeof m === "string") {
                            try { m = JSON.parse(m) } catch { continue }
                        }
                        if (!m?.message_id || m.recalled) continue
                        const segs = m.message?.length === 1 && Array.isArray(m.message[0]) ? m.message[0] : (m.message || [])
                        const media = segs.filter?.(s => s && typeof s === "object") || []
                        let hit = fileIds.length > 0 && media.some(s =>
                            [s.url, s.file].some(v => typeof v === "string" && fileIds.some(fid => v.includes(`fileid=${fid}`)))
                        )
                        if (!hit && fileNames.length)
                            hit = media.some(s => fileNames.includes(s.name || s.fileName))
                        if (!hit && stableUrls.length)
                            hit = media.some(s => typeof s.url === "string" && stableUrls.includes(s.url))
                        if (!hit && byContent) {
                            hit = [m.raw_message, m.raw_event?.d?.content,
                                ...media.filter(s => s.type === "markdown").map(s => s.data?.content || s.content)
                            ].some(text => textVariants(text).some(v => wantedTexts.has(v)))
                        }
                        if (!hit) continue
                        // 命中即回写指纹索引，后续引用直接 O(1)
                        indexMessageRefs(m).catch(() => {})
                        return m.message_id
                    }
                }
            }
        } catch (err) {
            Bot.makeLog("debug", ["按引用内容扫描本地消息失败", err], String(key))
        }
        return ""
    },

    // 用引用元素快照合成被引用消息（解析不到原始消息时的降级，保证引用取图/取文可用）
    // 附件同时给 url 与 file，插件读哪个字段都能取到；含图片语法的文本保留为 markdown 段
    synthesizeQuoteMessage(elements = []) {
        const message = []
        for (const el of elements) {
            if (!el || typeof el !== "object") continue
            for (const att of el.attachments || []) {
                if (!att || typeof att !== "object") continue
                const { content_type, content, ...rest } = att
                const url = rest.voice_wav_url || rest.url || ""
                message.push({
                    type: String(content_type || rest.type || "file").split("/")[0],
                    ...(content !== undefined && content !== "" && { summary: content }),
                    ...rest,
                    ...(url && { url, file: url }),
                    ...(rest.filename && { name: rest.filename }),
                })
            }
            const text = String(el.content || "")
            if (text) {
                const isMarkdown = /!\[[^\]]*\]\(\s*https?:\/\/|\[[^\]]*\]\(mqqapi:\/\//.test(text)
                message.push(isMarkdown
                    ? { type: "markdown", content: text, data: { content: text } }
                    : { type: "text", text })
            }
            if (el.ark_data) message.push({ type: "ark", ...el.ark_data })
        }
        return { message_id: "", message }
    },

    // 为收到的引用消息注入reply段与source，使 e.reply_id / e.getReply 生效（icqq语义）
    // 解析顺序：学习映射 → 官方idx键 → 引用元素指纹(fileid/文件名/内嵌URL/文本) → 历史扫描
    // 官方 ref_msg_idx 与被引用消息自身 msg_idx 常是不同密文，且不下发 message_id，
    // 所以索引全不回时宁可标记未解析，也不能退回"猜最近一张图"。
    async resolveRefMessage(data) {
        const elements = Array.isArray(data.msg_elements) ? data.msg_elements : []
        const eventType = data.raw_event?.d?.message_type
        // 引用元素：message_type=103 为官方标识；实际事件可能缺失该字段，
        // 此时只在确实带 ref_msg_idx 时才把首个元素当作被引用快照（避免普通消息误判成引用）
        const quoteEl = elements.find(e => e?.message_type === 103)
            || (data.ref_msg_idx ? elements[0] : null)
        if (!data.ref_msg_idx && !(quoteEl && eventType === 103)) return
        // SDK 1.0.49 的 parse 恢复了把 message_scene.ext 里的 ref_msg_idx（平台对引用重新加密的密文）
        // 直接推成 reply 段的行为（fork 曾在 SDK 侧删除）。该密文不是真实 message_id，而 TRSS loader
        // 对 e.message 里每个 reply 段都会覆盖 e.reply_id/e.getReply（lib/plugins/loader.js，后段覆盖前段），
        // 密文段查本地存储必然 miss，下游插件的 e.getReply() 会恒为空（表现为"请先引用或附带一张图片"）。
        // fork 的解析链只注入真实 id 的 reply 段（见下方 unshift），先把密文段摘掉
        if (Array.isArray(data.message) && data.ref_msg_idx)
            data.message = data.message.filter(i => !(i?.type === "reply" && i.id === data.ref_msg_idx))
        const type = data.group_id ? "group" : "private"
        const key = data.group_id || data.user_id
        try {
            let refId = await getLearnedRefId(data.ref_msg_idx)
            if (refId) data.ref_resolved_by = "learned"
            if (!refId) {
                refId = await this.getRefMessageId(data.ref_msg_idx)
                if (refId) data.ref_resolved_by = "idx"
            }
            if (!refId && quoteEl) {
                const hit = await findMessageIdByQuote(data, quoteEl, data.time)
                if (hit.id) {
                    refId = hit.id
                    data.ref_resolved_by = hit.by
                }
            }
            // 引用聊天记录/引用里的引用（TMP_ 聚合）本身不是单条消息，扫描也不可能命中，直接降级
            const isChatRecord = /^TMP_/.test(String(data.ref_msg_idx || ""))
                || /^=== 消息 \d+ ===/.test(String(quoteEl?.content || "").trim())
            const attachments = Array.isArray(quoteEl?.attachments) ? quoteEl.attachments : []
            if (!refId && quoteEl && !isChatRecord && (attachments.length || String(quoteEl.content || "").trim())) {
                refId = await this.scanStoredMsgForQuote(type, key, String(quoteEl.content || ""), attachments)
                if (refId) data.ref_resolved_by = "scan"
            }
            if (!refId) {
                // 平台未提供可定位信息：TMP_ 聊天记录、超出保存期、Bot 离线期间的消息等
                data.reply_unresolved = true
                const synth = this.synthesizeQuoteMessage(elements)
                if (synth.message.length) data.source = synth
                Bot.makeLog("debug", ["引用消息未解析出原始消息，使用引用元素快照降级", String(quoteEl?.content || "").slice(0, 50)], data.self_id)
                return
            }
            // 解析成功：回写学习映射（同一消息再次被引用直接命中）+ 记录引用附件的新鲜URL
            await saveLearnedRefId(data.ref_msg_idx, refId)
            await saveFreshMedia(refId, quoteEl?.attachments)
            if (Array.isArray(data.message))
                data.message.unshift({ type: "reply", id: refId })
            data.source ||= { message_id: refId }
        } catch (err) {
            Bot.makeLog("debug", ["解析引用消息失败", err], data.self_id)
        }
    },

    // 日志用引用前缀（对齐OneBotv11 raw_message以CQ:reply开头的惯例）：
    // 消息含引用时在正文前缀 [引用消息:被引用内容概要]，未能换算出被引用ID时再补 [未换算]，
    // 否则从日志无法看出该条消息是否包含引用回复
    quoteLogPrefix(data) {
        const el = Array.isArray(data.msg_elements) ? data.msg_elements[0] : null
        if (!data.ref_msg_idx && !el) return ""
        let quoted = String(el?.content ?? "").replace(/\s+/g, " ").trim()
        if (quoted.length > 50) quoted = quoted.slice(0, 50) + "…"
        let prefix = `[引用消息:${quoted || (el?.attachments?.length ? "[附件]" : "无内容")}]`
        if (data.reply_unresolved) prefix += "[未换算]"
        return `${prefix} `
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
            recallMsg: message_id => this.recallFriendMsg(i, message_id),
            // 从本地消息存储查回消息（引用撤回等依赖）
            getMsg: async message_id => this.getStoredMsg("private", Bot[id].addPerfix(i.user_id), message_id),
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
                    avatar: this.getAvatarUrlFresh(id, i.user_id, 0),
                    allow_proactive_msg: friendInfo.allow_proactive_msg
                }
                i.bot.fl.set(Bot[id].addPerfix(i.user_id), data)
                return data
            },
            getAvatarUrl: size => this.getAvatarUrlFresh(id, i.user_id, size ?? 0),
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
            kickGroupMember: (add_to_member_blacklist = false) => i.bot.sdk.kickGroupMembers(i.group_id, [i.user_id], add_to_member_blacklist),
            kick: (add_to_member_blacklist = false) => i.bot.sdk.kickGroupMembers(i.group_id, [i.user_id], add_to_member_blacklist), //兼容
            getAvatarUrl: size => this.getAvatarUrlFresh(id, i.user_id, size ?? 0),
            muteGroupMember: (seconds) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.group_id}, ${i.user_id}`,
                    true,
                )
                // 0秒=解禁，走del操作
                if (seconds !== undefined && seconds <= 0)
                    return i.bot.sdk.muteGroupMember(i.group_id, "del", [i.user_id]);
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
                // 0秒=解禁，走del操作
                if (seconds !== undefined && seconds <= 0)
                    return i.bot.sdk.muteGroupMember(i.group_id, "del", [i.user_id]);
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
            // Bot权限判断（icqq兼容）：官方群管API服务端会校验真实权限，这里读缓存用于前置判断，
            // 过期/未预热时后台刷新，本次用旧值，最坏首条命令误判、第二条恢复
            get is_owner() { return getCachedBotRole(id, i.group_id) === "owner" },
            get is_admin() { return ["admin", "owner"].includes(getCachedBotRole(id, i.group_id)) },
            sendMsg: msg => this.sendGroupMsg(i, msg, { group_data: { group_name: i.group_name || '' } }),
            recallMsg: message_id => this.recallGroupMsg(i, message_id),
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
            // 从本地消息存储查回消息（引用撤回等依赖）
            getMsg: async message_id => this.getStoredMsg("group", group_id, message_id),
            getGroupMemberList: (cursor = undefined) => i.bot.sdk.getGroupMemberList(i.group_id, cursor),
            getMemberList: (cursor = undefined) => i.bot.sdk.getGroupMemberList(i.group_id, cursor), // 兼容野鸡
            getGroupMemberInfo: user_id => i.bot.sdk.getGroupMemberInfo(i.group_id, user_id),
            getGroupInfo: () => i.bot.sdk.getGroupInfo(i.group_id),
            // 查询群公告列表（单页原始响应 { announces, next_cursor }）
            getGroupAnnounces: (cursor = '', limit = 10) => i.bot.sdk.getGroupAnnounces(i.group_id, cursor, limit),
            // 查询全部群公告（自动翻页，返回数组；含入群须知 type=instruction）
            getGroupAnnounceList: (limit = 50) => i.bot.sdk.getGroupAnnounceList(i.group_id, limit),
            getAnnounceList: (limit = 50) => i.bot.sdk.getGroupAnnounceList(i.group_id, limit), // 兼容别名
            getNotice: (limit = 50) => i.bot.sdk.getGroupAnnounceList(i.group_id, limit), // OneBot 语义别名
            //getInfo: () => i.bot.sdk.getGroupInfo(i.group_id), // 同步野鸡方法
            getBotStatus: async (force = false) => {
                let bot = i.bot.gml.get(Bot[id].addPerfix(i.group_id))?.get(i.self_id)
                if (force || !bot) {
                    let botStatus = await i.bot.sdk.getGroupBotInfo(i.group_id)
                    const admin_permissions = Array.isArray(botStatus.admin_permissions) ? botStatus.admin_permissions : []
                    botStatus = {
                        ...botStatus,
                        user_id: i.self_id,
                        bot: true,
                        nickname: i.bot.nickname,
                        avatar: i.bot.avatar,
                        card: i.bot.nickname,
                        openid: botStatus.member_openid,
                        role: botStatus.member_role,
                        // 管理员权限项及群主授权状态（固定 3 项，官方新增字段）
                        admin_permissions,
                        permissions: Object.fromEntries(admin_permissions.map(i => [i.permission, !!i.group_authorized])),
                    }
                    botRoleCache.set(`${i.self_id}:${i.group_id}`, { role: botStatus.role || "member", time: Date.now() })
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
            // icqq 兼容：group.kickMember(qq, 拉黑)
            kickMember: (user_id, add_to_member_blacklist = false) => {
                Bot.makeLog(
                    "info",
                    `踢出群成员：`,
                    `${i.self_id} => ${i.group_id}, ${user_id}${add_to_member_blacklist ? "（同时拉黑）" : ""}`,
                    true,
                )
                return i.bot.sdk.kickGroupMembers(i.group_id, [user_id.replace(`${id}${config.sep}`, "")], add_to_member_blacklist)
            },
            muteGroupMember: (user_id, seconds) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.group_id}, ${user_id}`,
                    true,
                )
                // 0秒=解禁，走del操作（icqq语义：muteMember(qq, 0)为解除禁言）
                if (seconds !== undefined && seconds <= 0)
                    return i.bot.sdk.muteGroupMember(i.group_id, "del", [user_id.replace(`${id}${config.sep}`, "")]);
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
                // 0秒=解禁，走del操作（icqq语义：muteMember(qq, 0)为解除禁言）
                if (seconds !== undefined && seconds <= 0)
                    return i.bot.sdk.muteGroupMember(i.group_id, "del", [user_id.replace(`${id}${config.sep}`, "")]);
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
                // 0秒=解禁，走del操作
                if (seconds !== undefined && seconds <= 0)
                    return i.bot.sdk.muteGroupMember(i.group_id, "del", userlist.map(item => item = Bot[id].removePerfix(item)));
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
            }
            // is_owner/is_admin 用对象前部的 getCachedBotRole 版本（角色缓存+后台刷新），
            // 不采用上游此处的 gml 直查版：每次判断都可能触发 getBotStatus API 调用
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
            getInfo: () => i.bot.sdk.getGuildMemberInfo(i.src_guild_id, i.user_id)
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
            getGuildList: () => {
                return i.bot.sdk.getGuildList()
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

            getOnlineMemberCount: () => i.bot.sdk.getChannelOnlineMemberCount(i.channel_id),
            getRoleMemberList: role_id => i.bot.sdk.getGuildRoleMemberList(i.guild_id, role_id),
            getMemberInfo: user_id => i.bot.sdk.getGuildMemberInfo(i.guild_id, user_id.replace(/^qg_/, "")),
            kickMember: (user_id, blacklist = false, clean = 0) => {
                if (![-1, 0, 3, 7, 15, 30].includes(clean)) throw new Error("clean参数错误,可选参数：-1、0、3、7、15、30，其中-1为撤回全部消息，0为不撤回消息，其他均会天数范围")
                Bot.makeLog(
                    "info",
                    `踢出群成员：${clean ? `清理${clean === -1 ? "全部消息" : `${clean}天消息`}` : "不清理消息"}${blacklist ? "并加入黑名单" : ""}`,
                    `${i.self_id} => ${i.guild_id}, ${user_id}`,
                    true,
                )
                return i.bot.sdk.kickGuildMember(i.guild_id, user_id.replace(/^qg_/, ""), blacklist, clean)
            },

            getGuildRoles: () => i.bot.sdk.getGuildRoles(i.guild_id),
            createGuildRole: (name, color, hoist = 0) => {
                if (!name) throw new Error("role参数错误,缺少name字段,参考：https://bot.q.qq.com/wiki/develop/api-v2/server-inter/channel/role-group/post_guild_role.html#%E5%8F%82%E6%95%B0")
                return i.bot.sdk.createGuildRole(i.guild_id, { name, color, hoist })
            },
            updateGuildRole: (role_id, name, color, hoist = 0) => {
                if (!role_id) throw new Error("role_id参数缺失")
                return i.bot.sdk.updateGuildRole(i.guild_id, role_id, { name, color, hoist })
            },
            deleteGuildRole: role_id => {
                if (!role_id) throw new Error("role_id参数缺失")
                return i.bot.sdk.deleteGuildRole(i.guild_id, role_id)
            },
            updateGuildMemberRole: (user_id, role_id, channel = {}) => {
                if (!role_id) throw new Error("role_id参数缺失")
                if (!channel.id) throw new Error("channel参数错误,缺少id字段,参考：https://bot.q.qq.com/wiki/develop/api-v2/server-inter/channel/role-group/put_guild_member_role.html#%E5%8F%82%E6%95%B0")
                return i.bot.sdk.updateGuildMemberRole(i.guild_id, user_id.replace(/^qg_/, ""), role_id, channel)
            },
            deleteGuildMemberRole: (user_id, role_id, channel = {}) => {
                if (!role_id) throw new Error("role_id参数缺失")
                if (!channel.id) throw new Error("channel参数错误,缺少id字段,参考：https://bot.q.qq.com/wiki/develop/api-v2/server-inter/channel/role-group/delete_guild_member_role.html#%E5%8F%82%E6%95%B0")
                return i.bot.sdk.deleteGuildMemberRole(i.guild_id, user_id.replace(/^qg_/, ""), role_id, channel)
            },
            getChannelMemberPermission: user_id => i.bot.sdk.getChannelMemberPermission(i.channel_id, user_id.replace(/^qg_/, "")),
            updateChannelMemberPermission: (user_id, permission = {}) => {
                if (!permission.add && !permission.remove) throw new Error("permission参数错误,缺少add或remove字段,参考：https://bot.q.qq.com/wiki/develop/api-v2/server-inter/channel/role-group/channel_permissions/put_channel_roles_permissions.html#%E5%8F%82%E6%95%B0")
                return i.bot.sdk.updateChannelMemberPermission(i.channel_id, user_id.replace(/^qg_/, ""), permission)
            },
            getChannelPermissionOfRole: role_id => {
                if (!role_id) throw new Error("role_id参数缺失")
                return i.bot.sdk.getChannelPermissionOfRole(i.channel_id, role_id)
            },
            updateChannelPermissionOfRole: (role_id, permission = {}) => {
                if (!role_id) throw new Error("role_id参数缺失")
                if (!permission.add && !permission.remove) throw new Error("permission参数错误,缺少add或remove字段,参考：https://bot.q.qq.com/wiki/develop/api-v2/server-inter/channel/role-group/channel_permissions/put_channel_roles_permissions.html#%E5%8F%82%E6%95%B0")
                return i.bot.sdk.updateChannelPermissionOfRole(i.channel_id, role_id, permission)
            },

            getApiPermissions: () => i.bot.sdk.getGuildAccessApis(i.guild_id),
            applyApiPermission: (apiInfo = {}, desc = "接口权限申请") => {
                if (!apiInfo.path) throw new Error("apiInfo参数错误,缺少path字段,参考：https://bot.q.qq.com/wiki/develop/api-v2/server-inter/channel/api_permissions/model.html#%E6%8E%A5%E5%8F%A3%E6%9D%83%E9%99%90%E9%9C%80%E6%B1%82%E6%A0%87%E8%AF%86%E5%AF%B9%E8%B1%A1-apipermissiondemandidentify")
                if (!apiInfo.method) throw new Error("apiInfo参数错误,缺少method字段,参考：https://bot.q.qq.com/wiki/develop/api-v2/server-inter/channel/api_permissions/model.html#%E6%8E%A5%E5%8F%A3%E6%9D%83%E9%99%90%E9%9C%80%E6%B1%82%E6%A0%87%E8%AF%86%E5%AF%B9%E8%B1%A1-apipermissiondemandidentify")
                return i.bot.sdk.applyGuildAccess(i.guild_id, i.channel_id, apiInfo, desc)
            },
            getMessageSetting: () => i.bot.sdk.getGuildMessageSetting(i.guild_id),

            muteAll: (seconds = 120) => {
                Bot.makeLog(
                    "info",
                    `全体禁言：${seconds}秒`,
                    `${i.self_id} => ${i.guild_id}`,
                    true,
                )
                return i.bot.sdk.muteGuildAll(i.guild_id, seconds, '')
            },
            unMuteAll: () => i.bot.sdk.unMuteGuildAll(i.guild_id),
            muteMembers: (member_ids = [], seconds = 120) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.guild_id}, ${member_ids.join("、")}`,
                    true,
                )
                return i.bot.sdk.muteGuildMembers(i.guild_id, member_ids.map(item => item = item.replace(/^qg_/, "")), seconds, '')
            },
            unMuteMembers: (member_ids = []) => {
                Bot.makeLog(
                    "info",
                    `解除群成员禁言：`,
                    `${i.self_id} => ${i.guild_id}, ${member_ids.join("、")}`,
                    true,
                )
                return i.bot.sdk.unMuteGuildMembers(i.guild_id, member_ids.map(item => item = item.replace(/^qg_/, "")))
            },
            muteMember: (user_id, seconds = 120) => {
                Bot.makeLog(
                    "info",
                    `禁言群成员：${seconds}秒`,
                    `${i.self_id} => ${i.guild_id}, ${user_id}`,
                    true,
                )
                return i.bot.sdk.muteGuildMember(i.guild_id, user_id.replace(/^qg_/, ""), seconds, '')
            },
            unMuteMember: user_id => {
                Bot.makeLog(
                    "info", 
                    `解除群成员禁言：`, 
                    `${i.self_id} => ${i.guild_id}, ${user_id}`, 
                    true
                )
                return i.bot.sdk.unMuteGuildMember(i.guild_id, user_id.replace(/^qg_/, ""))
            },

            createAnnounce: (message_id = undefined, recommend_channels = []) => {
                if (!message_id) return i.bot.sdk.setChannelAnnounce(i.guild_id, i.channel_id, undefined, recommend_channels)
                return i.bot.sdk.setChannelAnnounce(i.guild_id, i.channel_id, message_id, recommend_channels)
            },
            deleteAnnounce: message_id => {
                if (!message_id) throw new Error("message_id为空")
                return i.bot.sdk.deleteChannelAnnounce(i.guild_id, message_id)
            },

            reaction: (message_id, type, id) => {
                if (!message_id) throw new Error("message_id为空")
                if (!type) throw new Error("Emojitype为空,可参考：https://bot.q.qq.com/wiki/develop/api-v2/openapi/emoji/model.html#EmojiType")
                if (!id) throw new Error("Emojiid为空，可参考：https://bot.q.qq.com/wiki/develop/api-v2/openapi/emoji/model.html#Emoji%20%E5%88%97%E8%A1%A8")
                return i.bot.sdk.reactionGuildMessage(i.channel_id, message_id, type, id)
            },
            deleteReaction: (message_id, type, id) => {
                if (!message_id) throw new Error("message_id为空")
                if (!type) throw new Error("Emojitype为空,可参考：https://bot.q.qq.com/wiki/develop/api-v2/openapi/emoji/model.html#EmojiType")
                if (!id) throw new Error("Emojiid为空，可参考：https://bot.q.qq.com/wiki/develop/api-v2/openapi/emoji/model.html#Emoji%20%E5%88%97%E8%A1%A8")
                return i.bot.sdk.deleteGuildMessageReaction(i.channel_id, message_id, type, id)
            },
            getReactionMember: (message_id, type, id) => {
                if (!message_id) throw new Error("message_id为空")
                if (!type) throw new Error("Emojitype为空,可参考：https://bot.q.qq.com/wiki/develop/api-v2/openapi/emoji/model.html#EmojiType")
                if (!id) throw new Error("Emojiid为空，可参考：https://bot.q.qq.com/wiki/develop/api-v2/openapi/emoji/model.html#Emoji%20%E5%88%97%E8%A1%A8")
                return i.bot.sdk.getGuildMessageReactionMembers(i.channel_id, message_id, type, id)
            },

            createChannel: (channel = {}) => {
                Bot.makeLog("info", 
                    '参数可参考https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/guilds_guild_id_channels.post.html#%E8%AF%B7%E6%B1%82%E4%BD%93', 
                    i.self_id
                )
                Bot.makeLog(
                    "info", 
                    `创建频道：${channel.name || '未命名'}`, 
                    `${i.self_id} => ${i.guild_id}`, 
                    true
                )
                return i.bot.sdk.createChannel(i.guild_id, channel)
            },
            getChannelInfo: () => i.bot.sdk.getChannelInfo(i.channel_id),
            updateChannel: (channel = {}) => {
                Bot.makeLog(
                    "info", 
                    '参数可参考https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/guilds_guild_id_channels.post.html#%E8%AF%B7%E6%B1%82%E4%BD%93', 
                    i.self_id
                )
                Bot.makeLog(
                    "info", 
                    `更新频道：${channel.name || '未命名'}`, 
                    `${i.self_id} => ${i.guild_id}`, 
                    true
                )
                return i.bot.sdk.updateChannel(i.channel_id, channel)
            },
            deleteChannel: () => i.bot.sdk.deleteChannel(i.channel_id),

            addPins: message_id => {
                if (!message_id) throw new Error("message_id为空")
                return i.bot.sdk.pinChannelMessage(i.channel_id, message_id)
            },
            deletePins: message_id => {
                if (!message_id) throw new Error("message_id为空")
                return i.bot.sdk.unPinChannelMessage(i.channel_id, message_id)
            },
            getPinsList: () => i.bot.sdk.getChannelPins(i.channel_id),

            getSchedulesList: (since = Date.now() - 86400000 * 7) => i.bot.sdk.getChannelSchedules(i.channel_id, since), // 获取频道日程列表
            getScheduleInfo: (schedule_id) => {
                if (!schedule_id) throw new Error("schedule_id为空")
                return i.bot.sdk.getChannelScheduleInfo(i.channel_id, schedule_id)
            }, 
            createSchedule: (schedule = {}) => {
                if (!schedule.name) throw new Error("name为空")
                if (!schedule.description) throw new Error("description为空")
                if (!schedule.start_timestamp) throw new Error("start_timestamp为空")
                if (!schedule.end_timestamp) throw new Error("end_timestamp为空")
                if (!schedule.jump_channel_id) schedule.jump_channel_id = i.channel_id
                if (!schedule.remind_type) schedule.remind_type = 1
                return i.bot.sdk.createChannelSchedule(i.channel_id, schedule)
            },
            updateSchedule: (schedule_id, schedule) => {
                if (!schedule.name) throw new Error("name为空")
                if (!schedule.description) throw new Error("description为空")
                if (!schedule.start_timestamp) throw new Error("start_timestamp为空")
                if (!schedule.end_timestamp) throw new Error("end_timestamp为空")
                if (!schedule.jump_channel_id) schedule.jump_channel_id = i.channel_id
                if (!schedule.remind_type) schedule.remind_type = 1
                return i.bot.sdk.updateChannelSchedule(i.channel_id, schedule_id, schedule)
            },
            deleteSchedule: (schedule_id) => {
                if (!schedule_id) throw new Error("schedule_id为空")
                return i.bot.sdk.deleteChannelSchedule(i.channel_id, schedule_id)
            },

            controlAudio: (audio_url, text, status = 0) => {
                if (!audio_url) throw new Error("audio_url为空")
                if (!text) throw new Error("text为空")
                return i.bot.sdk.controlChannelAudio(i.channel_id, { audio_url, text, status })
            },
            setOnlineMic: () => i.bot.sdk.setOnlineMic(i.channel_id),
            setOfflineMic: () => i.bot.sdk.setOfflineMic(i.channel_id),

            forum: {
                getThreadList: () => {
                    return i.bot.sdk.getChannelThreads(i.channel_id)
                },
                getThreadInfo: thread_id => {
                    if (!thread_id) throw new Error("thread_id为空")
                    return i.bot.sdk.getChannelThreadInfo(i.channel_id, thread_id)
                },
                publishThread: (title, content, format = 3) => {
                    if (!title) throw new Error("title为空")
                    if (!content) throw new Error("content为空")
                    return i.bot.sdk.publishThread(i.channel_id, title, content, format)
                },
                deleteThread: thread_id => {
                    if (!thread_id) throw new Error("thread_id为空")
                    return i.bot.sdk.deleteThread(i.channel_id, thread_id)
                }
            }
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
        for (const item of event.message_scene?.ext || []) {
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

        // 引用消息：换算被引用消息ID并注入reply段（日志在换算后打，才带得上引用前缀）
        await this.resolveRefMessage(data)

        Bot.makeLog("info", `好友消息：[U:${data.nickname}(${data.user_id})] ${this.quoteLogPrefix(data)}${data.raw_message}`, data.self_id)

        // 记录被动回复锚点入事件池：sendFile/pickFriend 等不经过事件对象的发送通道由 fixPassiveSource 回退选取
        this.recordPassiveAnchor(data, "user", event.sender.user_id)

        data.reply = msg => this.sendFriendMsg({
            ...data, user_id: event.sender.user_id,
        }, msg, { id: data.message_id, event_id: data.event_id, hideAvatar: data.hideAvatar })

        data.getReply = async () => {
            const refId = data.source?.message_id || data.message?.find(i => i?.type === 'reply')?.id
            if (refId) {
                const stored = await this.getStoredMsg("private", data.user_id, refId)
                if (stored) return stored
            }
            const full = await getMessageByMsgIdx(data.ref_msg_idx)
            if (full) return full
            return this.synthesizeQuoteMessage(data.msg_elements)
        }

        data.getGenerateUrl = callback_data => data.bot.sdk.getGenerateUrl(callback_data)
        data.sendInputNotify = input_second => data.bot.sdk.sendFriendInputNotify(data.openid, 1, input_second || 30, data.message_id)

        await this.setFriendMap(data)
        // 好友资料同步进用户缓存，好友删除后仍可查昵称头像
        await this.setUserMap(data)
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
        // 官Bot群消息不一定带user_name：从用户资料缓存回填昵称，插件侧无需各自兜底
        // （回调按钮点击路径已有缓存+API完整解析；此处仅查缓存，不做API调用）
        if (!data.sender.nickname) {
            data.sender.nickname = await data.bot.users?.get(data.sender.user_id)?.nickname || ""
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

        // 预热Bot群内角色缓存（TTL内仅一次API调用），供群管命令的 group.is_admin/is_owner 前置判断
        this.getBotRole(data.self_id, event.group_id)?.catch?.(() => {})

        for (const item of event.message_scene?.ext || []) {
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

        // 引用消息：换算被引用消息ID并注入reply段（日志在换算后打，才带得上引用前缀）
        await this.resolveRefMessage(data)

        Bot.makeLog("info", `群消息：[G:${data.group_name}(${data.group_id}), U:${data.nickname}(${data.user_id})] ${this.quoteLogPrefix(data)}${data.raw_message}`, data.self_id)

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

        // 记录被动回复锚点入事件池：sendFile/pickGroup 等不经过事件对象的发送通道由 fixPassiveSource 回退选取
        this.recordPassiveAnchor(data, "group", event.group_id)

        data.reply = msg => this.sendGroupMsg({
            ...data, group_id: event.group_id,
        }, msg, { id: data.message_id })

        data.replyPrivate = msg => this.sendFriendMsg({
            ...data, user_id: event.sender.user_id,
        }, msg, { id: data.message_id, hideAvatar: data.hideAvatar })

        data.getReply = async () => {
            const refId = data.source?.message_id || data.message?.find(i => i?.type === 'reply')?.id
            if (refId) {
                const stored = await this.getStoredMsg("group", data.group_id, refId)
                if (stored) return stored
            }
            const full = await getMessageByMsgIdx(data.ref_msg_idx)
            if (full) return full
            return this.synthesizeQuoteMessage(data.msg_elements)
        }

        if (data.raw_event?.t === "GROUP_AT_MESSAGE_CREATE") data.message.unshift({ type: "at", qq: data.self_id })

        data.getGenerateUrl = callback_data => data.bot.sdk.getGenerateUrl(callback_data)

        await this.setGroupMap(data)
        // 群消息发送者不是好友：官方Bot只有用户主动添加(C2C)才算好友，没有临时会话机制。
        // 写入fl会让yenai/状态面板把所有@过机器人的成员都算成好友（好友数虚高），
        // 这里只更新用户资料缓存users（退群后gml被删，仍可查昵称头像）
        await this.setUserMap({ bot: data.bot, user_id: data.user_id, sender: data.sender })
        // 缓存mentions里被@用户的资料（从未发言用户少有的提前认识其人的机会）
        await this.setMentionMap(data)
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
            // 好友标记：所有进好友表的路径都是真实好友事件（C2C消息/好友按钮/FRIEND_ADD/C2C发送成功），
            // 启动清理时凭此保留，避免"添加后从未发言"的好友被当作群成员误清
            friend: true,
        })
    },

    // 用户资料缓存：记录所有交互过用户的资料（含退群成员与历史群成员），
    // 供退群提示、面板昵称头像等兜底查询；与fl(真实好友)分离，不影响好友计数
    async setUserMap(data) {
        if (!data.user_id) return
        // 空值不覆盖旧资料：退群等事件的快照可能缺昵称，直接合并会把缓存里已有的昵称/unionid清空
        const add = { ...data.sender, user_id: data.user_id }
        for (const k in add) if (add[k] === undefined || add[k] === "") delete add[k]
        // card是群/频道维度的名片，users按user聚合没有群维度；
        // 落盘后会被其他群的回填读到别的群名片（跨群泄漏），这里不缓存
        // （显式置undefined：合并旧条目时顺带清掉历史版本已写入的card，JSON序列化会丢弃undefined）
        add.card = undefined
        await data.bot.users?.set(data.user_id, {
            ...data.bot.users?.get(data.user_id),
            ...add,
        })
    },

    // 缓存mentions中被@用户的资料：群聊事件通常只有发送者带昵称，mentions偶尔附带其他
    // 用户的username(昵称)/member_nickname(群名片)，是从未发言用户少有的可提前获知昵称
    // 的渠道（Koishi适配器同款思路），供退群提示等插件兜底
    async setMentionMap(data) {
        if (!data.mentions?.length) return
        const gml = data.bot.gml.get(data.group_id)
        for (const m of data.mentions) {
            // 全体成员/机器人（含Bot自己被@）没有可缓存的个体资料；缺昵称也没有缓存价值
            if (!m.id || m.scope === "all" || m.bot || m.is_you) continue
            if (!m.username && !m.member_nickname) continue
            const uid = `${data.self_id}${config.sep}${m.id}`
            // 群名片属于群维度，只落本群gml；users按user聚合只存全局昵称，
            // 避免跨群回填把A群名片泄漏进B群（同setUserMap注释）
            if (gml) {
                const member = { ...gml.get(uid), user_id: uid }
                if (m.username) member.nickname = m.username
                if (m.member_nickname || m.username) member.card = m.member_nickname || m.username
                if (m.member_role) member.role = m.member_role
                await gml.set(uid, member)
            }
            if (m.username)
                await this.setUserMap({
                    bot: data.bot,
                    user_id: uid,
                    sender: { user_id: uid, nickname: m.username },
                })
        }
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
