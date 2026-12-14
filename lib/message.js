import crypto from 'node:crypto'
import { cacheRemoteMedia, sanitizeSegments } from './media.js'

/** 获取保存天数（与适配器 saveDays getter 逻辑一致） */
function getSaveDays() {
  const t = Bot.saveTimes
  return (t >= 1 && t <= 7 && Number.isInteger(t)) ? t : 3
}

/* ==================== 引用指纹索引 ====================
 * 官方引用事件只下发 ref_msg_idx，且该索引是平台对引用重新加密后的密文，
 * 与被引用消息自身的 msg_idx 经常不同（实测仅约一半能靠 wind-msg-idx 键查到），
 * 事件里也不下发被引用消息的 message_id。旧兜底只扫最近 200 条消息，匹配不到时
 * 还会"盲取会话最近一张图"，导致引用取图取到无关图片。
 *
 * 这里在消息入库时按可稳定识别的指纹建索引，引用时 O(1) 反查：
 *   fileid   图片/语音附件 id（rkey 轮换不影响 fileid，实测 506/507 可命中）
 *   filename 附件文件名（视频附件 URL 不带 fileid，只能靠它；也兜 fileid 失配）
 *   url      markdown 内嵌的稳定媒体 URL（Bot 自发 markdown 图被引用时，官方只回传这段文本）
 *   text     归一化文本（普通文本引用；入库时同时索引 raw_message 与原始 d.content 两种形态）
 *   learned  解析成功后回写的 ref_msg_idx → message_id 映射
 *   meta     消息摘要（昵称/内容/msg_idx），Web 面板引用条按 message_id 直接取，免扫 ZSET
 * 全部走 redis 短 TTL（跟随 saveTimes，自动清理），不参与 storageBackend 的消息主存储。
 */
const REF_INDEX_PREFIX = 'wind-ref-idx'
const FRESH_MEDIA_PREFIX = 'wind-fresh-media'
// 消息摘要索引：引用解析得到 message_id 后，Web 面板需要昵称+内容来渲染引用条。
// 消息 ZSET 按时间排序、只能扫描查找（群聊上千条时单次 >200ms），这里入库时顺手存一份摘要。
const MSG_META_PREFIX = 'wind-msg-meta'

/** 索引 TTL：与消息保存天数一致 */
function refIndexTtl() {
  return getSaveDays() * 86400
}

/** 引用内容与入库文本的空白/首尾空格不一致，比对前统一归一化 */
export function normalizeRefText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * 文本的检索变体：引用元素的 content 不含被 @ 的人，而入库的 raw_message/d.content
 * 会把 @ 标记拼在后面/前面；只比对原文会 miss 掉所有带 @ 的消息。
 */
export function textVariants(text) {
  const raw = String(text ?? '')
  const variants = new Set()
  const plain = normalizeRefText(raw)
  if (plain) variants.add(plain)
  const noMention = normalizeRefText(
    raw.replace(/<@!?[0-9A-Za-z+/=_-]+>/g, ' ').replace(/<at,[^>]*>/g, ' ')
  )
  if (noMention) variants.add(noMention)
  return [...variants]
}

function sha1(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex')
}

/** 从多媒体 URL 提取平台 fileid（rkey 每次下发都轮换，fileid 稳定） */
export function extractFileId(url) {
  const m = String(url || '').match(/[?&]fileid=([^&]+)/)
  return m ? m[1] : ''
}

/** markdown 内嵌媒体 URL（Bot 自发 markdown 图被引用时官方只回传这段文本） */
function extractMarkdownUrls(text) {
  const urls = []
  const re = /!\[[^\]]*\]\(\s*(https?:\/\/[^)\s]+)\s*\)/g
  let m
  while ((m = re.exec(String(text || '')))) urls.push(m[1])
  return urls
}

/**
 * 会话作用域：去掉 self_id 前缀。
 * 收消息的 group_id/user_id 是「self_id:openid」复合键，Bot 自发消息存的是裸 openid，
 * 两侧必须归一化到同一作用域，文件名/文本索引才能互相命中。
 */
export function refScope(data) {
  const raw = String(data?.group_id || data?.user_id || data?.self_id || '')
  const selfId = String(data?.self_id || '')
  if (selfId && raw.startsWith(`${selfId}:`))
    return raw.slice(selfId.length + 1)
  return raw
}

function refIndexScope(data) {
  return `${data?.group_id ? 'group' : 'private'}:${refScope(data)}`
}

const refKey = {
  att: (scope, fileId) => `${REF_INDEX_PREFIX}:att:${scope}:${sha1(fileId)}`,
  name: (scope, name) => `${REF_INDEX_PREFIX}:name:${scope}:${sha1(normalizeRefText(name).toLowerCase())}`,
  url: (scope, url) => `${REF_INDEX_PREFIX}:url:${scope}:${sha1(url)}`,
  text: (scope, text) => `${REF_INDEX_PREFIX}:text:${scope}:${sha1(normalizeRefText(text))}`,
  learned: refMsgIdx => `${REF_INDEX_PREFIX}:learned:${sha1(refMsgIdx)}`,
}

/** 兼容历史数据：sendSentMessage 曾把段数组双重嵌套为 [[seg,...]] */
function flattenSegs(segs) {
  if (!Array.isArray(segs)) return []
  return segs.length === 1 && Array.isArray(segs[0]) ? segs[0] : segs
}

/**
 * 收集一条消息自身的可检索指纹。
 * 注意只取「本条消息」的附件与内容：引用消息的 msg_elements 是被引用消息的快照，
 * 若也索引到本条 message_id 下，后续引用会解析到这条引用消息而不是原消息。
 */
function collectFingerprints(msg) {
  const scope = refIndexScope(msg)
  const fileIds = new Set()
  const names = new Set()
  const urls = new Set()
  const texts = new Set()

  const addMedia = (url, name) => {
    const fid = extractFileId(url)
    if (fid) fileIds.add(fid)
    if (name) names.add(String(name))
    // 只索引不含 rkey 的 URL：multimedia 的 rkey 每次下发都变，按整条 URL 无法命中
    if (typeof url === 'string' && /^https?:\/\//.test(url) && !/[?&]rkey=/.test(url)) urls.add(url)
  }

  const d = msg.raw_event?.d || {}
  for (const att of d.attachments || []) {
    addMedia(att?.url, att?.filename)
    if (att?.voice_wav_url) addMedia(att.voice_wav_url, '')
  }
  for (const seg of flattenSegs(msg.message)) {
    if (!seg || typeof seg !== 'object') continue
    if (['image', 'video', 'record', 'voice', 'audio', 'file'].includes(seg.type)) {
      addMedia(seg.url, seg.name || seg.fileName)
      if (typeof seg.file === 'string' && /^https?:\/\//.test(seg.file))
        addMedia(seg.file, seg.name || seg.fileName)
    } else if (seg.type === 'markdown') {
      const md = String(seg.data?.content || seg.content || '')
      if (md) texts.add(md)
      for (const u of extractMarkdownUrls(md)) addMedia(u, '')
    } else if (seg.type === 'text' && seg.text) {
      texts.add(seg.text)
    }
  }
  if (msg.raw_message) texts.add(msg.raw_message)
  if (d.content) texts.add(d.content)

  return { scope, fileIds, names, urls, texts }
}

/**
 * 为一条已入库消息写入指纹索引（幂等，可重复调用）
 * @returns {Promise<number>} 写入的索引键数量
 */
export async function indexMessageRefs(msg) {
  if (!msg?.message_id) return 0
  const { scope, fileIds, names, urls, texts } = collectFingerprints(msg)
  const ex = refIndexTtl()
  const ts = msg.timestamp || Math.floor(Date.now() / 1000)
  const cmds = []
  // 消息摘要：Web 面板引用条 / 原始消息定位用，避免按 message_id 全量扫描 ZSET
  let rawMessage = msg.raw_message
  if (rawMessage && typeof rawMessage !== 'string')
    rawMessage = Array.isArray(rawMessage) ? rawMessage.map(s => s?.text || '').join('') : ''
  if (!rawMessage && Array.isArray(msg.message)) {
    rawMessage = flattenSegs(msg.message)
      .map(s => s?.text || s?.content || (s?.type === 'image' ? '[图片]' : ''))
      .join('')
  }
  cmds.push(redis.set(`${MSG_META_PREFIX}:${msg.message_id}`, JSON.stringify({
    nickname: msg.nickname || msg.sender?.card || msg.sender?.nickname || msg.user_id || '未知',
    raw_message: String(rawMessage || '').slice(0, 100),
    msg_idx: msg.msg_idx || '',
    user_id: msg.user_id || '',
    me: !!(msg.me || msg.is_bot),
    is_bot: !!msg.is_bot,
    timestamp: ts,
  }), { EX: ex }))
  for (const fid of fileIds) cmds.push(redis.set(refKey.att(scope, fid), msg.message_id, { EX: ex }))
  for (const name of names) cmds.push(redis.set(refKey.name(scope, name), msg.message_id, { EX: ex }))
  for (const url of urls) cmds.push(redis.set(refKey.url(scope, url), msg.message_id, { EX: ex }))
  // 文本索引用 ZSET：同一句话在聊天里会重复出现，引用只能指向"引用时刻之前"的那一条，
  // 需要按时间取最近一条，不能像附件那样单值覆盖
  const textKeys = new Set()
  for (const text of texts) {
    for (const variant of textVariants(text)) {
      // 单字符消息（"草"/"咕"/"？"）同样会被引用，按时间取引用前最近一条即可
      const key = refKey.text(scope, variant)
      if (textKeys.has(key)) continue
      textKeys.add(key)
      cmds.push(redis.zAdd(key, { score: ts, value: msg.message_id }))
      cmds.push(redis.expire(key, ex))
    }
  }
  if (!cmds.length) return 0
  await Promise.all(cmds)
  return cmds.length
}

/** 按 message_id 取入库时保存的摘要（Web 面板引用条 / 免全量扫描查找） */
export async function getMessageMeta(messageId) {
  if (!messageId) return null
  try {
    const raw = await redis.get(`${MSG_META_PREFIX}:${messageId}`)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/**
 * 按引用元素（msg_elements 中被引用消息快照）的附件/内容反查 message_id
 * @param {object} data 消息事件（取 self_id/group_id/user_id 定位会话作用域）
 * @param {object} quoteEl 引用元素
 * @param {number} [beforeTs] 引用事件时间戳（秒）：文本重复时只取此前的最近一条
 * @returns {Promise<{id: string, by: ''|'fileid'|'filename'|'url'|'content'}>}
 */
export async function findMessageIdByQuote(data, quoteEl, beforeTs) {
  const scope = refIndexScope(data)
  const atts = Array.isArray(quoteEl?.attachments) ? quoteEl.attachments : []
  const content = String(quoteEl?.content || '')
  try {
    // 1) 附件 fileid：图片/语音最可靠的身份
    for (const att of atts) {
      const fid = extractFileId(att?.url)
      if (!fid) continue
      const id = await redis.get(refKey.att(scope, fid))
      if (id) return { id, by: 'fileid' }
    }
    // 2) 附件文件名：视频附件 URL 没有 fileid，只能靠文件名
    for (const att of atts) {
      if (!att?.filename) continue
      const id = await redis.get(refKey.name(scope, att.filename))
      if (id) return { id, by: 'filename' }
    }
    // 3) 引用内容里内嵌的稳定 URL（Bot 自发 markdown 图）
    for (const url of extractMarkdownUrls(content)) {
      const id = await redis.get(refKey.url(scope, url))
      if (id) return { id, by: 'url' }
    }
    for (const att of atts) {
      if (!att?.voice_wav_url) continue
      const id = await redis.get(refKey.url(scope, att.voice_wav_url))
      if (id) return { id, by: 'url' }
    }
    // 4) 归一化文本：ZSET 按时间取引用时刻之前的最近一条
    const variants = textVariants(content)
    if (variants.length) {
      const max = Number.isFinite(beforeTs) && beforeTs > 0 ? String(beforeTs + 1) : '+inf'
      for (const variant of variants) {
        const key = refKey.text(scope, variant)
        let id = ''
        try {
          const rows = await redis.zRange(key, max, '-inf', {
            BY: 'SCORE',
            REV: true,
            LIMIT: { offset: 0, count: 1 },
          })
          id = rows?.[0] || ''
        } catch (err) {
          // 兼容：早期实现把文本索引写成了普通字符串键
          if (String(err?.message || err).includes('WRONGTYPE'))
            id = (await redis.get(key)) || ''
          else throw err
        }
        if (id) return { id, by: 'content' }
      }
    }
  } catch (err) {
    logger.debug('[QQBot] 引用指纹索引查询失败:', err)
  }
  return { id: '', by: '' }
}

/** 已学习到的 ref_msg_idx → message_id 映射（重复引用同一消息时直接命中） */
export async function getLearnedRefId(refMsgIdx) {
  if (!refMsgIdx) return ''
  try {
    return (await redis.get(refKey.learned(refMsgIdx))) || ''
  } catch {
    return ''
  }
}

/** 解析成功后回写 ref_msg_idx → message_id，供后续同一条消息的引用直接命中 */
export async function saveLearnedRefId(refMsgIdx, messageId) {
  if (!refMsgIdx || !messageId) return
  try {
    await redis.set(refKey.learned(refMsgIdx), messageId, { EX: refIndexTtl() })
  } catch (err) {
    logger.debug('[QQBot] 写入引用映射失败:', err)
  }
}

/**
 * 记录引用元素携带的新鲜媒体 URL。
 * 存储段里的 multimedia URL 带 rkey，几小时后会失效；而引用事件里的附件 URL 是当次新鲜的，
 * getStoredMsg 回查时用同 fileid 覆盖，避免插件下载被引用图片时 403。
 */
export async function saveFreshMedia(messageId, attachments) {
  if (!messageId || !Array.isArray(attachments) || !attachments.length) return
  const media = attachments
    .filter(a => a && (a.url || a.voice_wav_url))
    .map(a => ({
      url: a.voice_wav_url || a.url || '',
      fileid: extractFileId(a.url),
      filename: a.filename || '',
      content_type: a.content_type || '',
    }))
    .filter(a => a.url)
  if (!media.length) return
  try {
    await redis.set(`${FRESH_MEDIA_PREFIX}:${messageId}`, JSON.stringify(media), { EX: 3600 })
  } catch (err) {
    logger.debug('[QQBot] 记录引用新鲜媒体URL失败:', err)
  }
}

/** 把引用时记录的新鲜 URL 合并进本地消息段（只换 URL，保留本地缓存文件与 _local 标记） */
export async function mergeFreshMedia(msg) {
  if (!msg?.message_id) return msg
  try {
    const raw = await redis.get(`${FRESH_MEDIA_PREFIX}:${msg.message_id}`)
    if (!raw) return msg
    const fresh = JSON.parse(raw)
    if (!Array.isArray(fresh) || !fresh.length) return msg
    for (const seg of flattenSegs(msg.message)) {
      if (!seg || typeof seg !== 'object') continue
      const fid = extractFileId(seg.url) || extractFileId(seg.file)
      const name = seg.name || seg.fileName || ''
      const hit = fresh.find(a => (fid && a.fileid === fid) || (name && a.filename === name))
      if (!hit?.url) continue
      seg.url = hit.url
      if (typeof seg.file === 'string' && /^https?:\/\//.test(seg.file)) seg.file = hit.url
    }
  } catch (err) {
    logger.debug('[QQBot] 合并引用新鲜媒体URL失败:', err)
  }
  return msg
}

/**
 * 启动时回填历史消息的指纹索引（老版本入库的消息没有索引）
 * 幂等：成功写标记键后不再重复；失败不写标记，下次启动重试
 */
let _backfillRunning = false
export async function backfillRefIndex() {
  if (_backfillRunning) return
  _backfillRunning = true
  const marker = 'wind-ref-index:v2'
  try {
    if (await redis.get(marker)) {
      _backfillRunning = false
      return
    }
  } catch (err) {
    logger.debug('[QQBot] 读取引用索引回填标记失败:', err)
    _backfillRunning = false
    return
  }
  const prefixes = ['wind-msg:group:', 'wind-msg:private:', 'wind-bot-msg:group:', 'wind-bot-msg:private:']
  let count = 0
  try {
    for (const prefix of prefixes) {
      for await (const key of redis.scanIterator({ MATCH: `${prefix}*`, COUNT: 200 })) {
        let items
        try {
          items = await redis.zRange(key, 0, -1)
        } catch {
          continue
        }
        for (const raw of items) {
          let m
          try {
            m = JSON.parse(raw)
          } catch {
            continue
          }
          if (!m?.message_id || m.recalled) continue
          try {
            count += await indexMessageRefs(m)
          } catch {}
        }
      }
    }
    await redis.set(marker, String(Date.now()))
    logger.mark(`[QQBot-Plugin] 引用指纹索引回填完成：${count} 个索引键`)
  } catch (err) {
    logger.warn('[QQBot-Plugin] 引用指纹索引回填失败，下次启动重试:', err)
  }
}

/**
 * 按 msg_idx 反查 message_id
 * QQBot 没有 getMsg 接口，引用/撤回等场景只能靠这个映射拿 message_id
 * 查询路径与入库逻辑严格对应：sqlite 走 MsgIdxDB 映射表，redis 走 wind-msg-idx: 键
 * @param {string} msg_idx
 * @returns {Promise<string>} 查不到 / 出错时返回 ''
 */
export async function getMessageIdByMsgIdx(msg_idx) {
  if (!msg_idx) return ''
  try {
    if (Bot.storageBackend === 'sqlite') {
      const row = await Bot.MsgIdxDB.findByMsgIdx(msg_idx)
      return row?.message_id || ''
    }
    const raw = await redis.get(`wind-msg-idx:${msg_idx}`)
    if (!raw) return ''
    try { return JSON.parse(raw)?.message_id || '' } catch { return raw }
  } catch (err) {
    logger.debug('[QQBot] 按 msg_idx 查询 message_id 失败:', err)
    return ''
  }
}

/**
 * 按 msg_idx 取完整消息对象，格式对齐 icqq 的 getMsg 返回值
 * 仅 sqlite 后端支持：redis 只存了 idx→id 映射和消息 ZSET，没有按 idx 索引的完整记录
 * @param {string} msg_idx
 * @returns {Promise<object|null>} 含 message（消息链）、message_id、sender 等；取不到返回 null
 */
export async function getMessageByMsgIdx(msg_idx) {
  if (!msg_idx || Bot.storageBackend !== 'sqlite' || !Bot.MessageDB) return null
  try {
    const row = await Bot.MessageDB.findOne({ where: { msg_idx }, order: [['timestamp', 'DESC']] })
    return row ? Bot.MessageDB.unpack(row) : null
  } catch (err) {
    logger.debug('[QQBot] 按 msg_idx 查询消息失败:', err)
    return null
  }
}

/**
 * 按 msg_id 取完整消息对象，格式对齐 icqq 的 getMsg 返回值
 * 仅 sqlite 后端支持：redis 只存了 idx→id 映射和消息 ZSET，没有按 idx 索引的完整记录
 * @param {string} msg_idx
 * @returns {Promise<object|null>} 含 message（消息链）、message_id、sender 等；取不到返回 null
 */
export async function getMessageByMsgId(message_id) {
  if (!message_id || Bot.storageBackend !== 'sqlite' || !Bot.MessageDB) return null
  try {
    const row = await Bot.MessageDB.findOne({ where: { message_id }, order: [['timestamp', 'DESC']] })
    return row ? Bot.MessageDB.unpack(row) : null
  } catch (err) {
    logger.debug('[QQBot] 按 message_id 查询消息失败:', err)
    return null
  }
}

/**
 * 保存 Bot 自己发出的消息
 */
export async function saveBotMessage(data) {
  // 频道消息不存入
  if (String(data.user_id || '').startsWith('qg_') || String(data.group_id || '').startsWith('qg_')) return
  const saveDays = getSaveDays()
  cleanupSQLiteIfNeeded()
  cleanupRedisIfNeeded(data, saveDays)

  const msg = {
    me: true,
    recalled: false,
    need_audit: data.need_audit ?? false,
    message_id: data.message_id || '',
    audit_id: data.audit_id || '',
    msg_idx: data.msg_idx || '',
    ref_msg_idx: data.ref_msg_idx || '',
    self_id: data.self_id,
    // 群聊: user_id = self_id（群消息不以 user_id 索引）；私聊: user_id = data.user_id（与 getByPrivate 查询键一致）
    user_id: data.group_id ? data.self_id : (data.user_id || data.self_id),
    is_bot: true,
    nickname: data.nickname || '机器人',
    openid: data.openid || '',
    unionid: data.unionid || '',
    avatar: data.avatar,
    ...(data.group_id ? {group_id: data.group_id} : {}),
    message_type: data.group_id ? 'group' : 'private',
    raw_message: data.raw_message,
    message: data.message,
    timestamp: data.time
  }

  if (Bot.storageBackend === 'sqlite') {
    // SQLite 存储
    if (!Bot.MessageDB) return
    try {
      await Bot.MessageDB.put(msg)
      if (data.msg_idx && !data.need_audit) {
        await Bot.MsgIdxDB.put(data.msg_idx, data.message_id || '', data.self_id, msg.timestamp)
      }
      if (msg.message_type === 'group') {
        await Bot.ActiveListDB.updateEntry('active-group', data.self_id, data.group_id, msg.timestamp)
      } else if (msg.message_type === 'private') {
        await Bot.ActiveListDB.updateEntry('active-private', data.self_id, data.user_id, msg.timestamp)
      }
    } catch (err) {
      logger.debug('[QQBot] SQLite 写入 bot 消息失败:', err)
    }
  } else {
    // Redis 存储
    if (data.msg_idx && !data.need_audit) {
      await redis.set(
        `wind-msg-idx:${data.msg_idx}`,
        JSON.stringify({
          message_id: data.message_id || '',
          self_id: data.self_id,
          recall: false,
          timestamp: data.time
        }),
        { EX: saveDays * 86400 }
      )
    }

    const key = msg.message_type === 'group'
      ? `wind-bot-msg:group:${data.group_id}`
      : `wind-bot-msg:private:${data.user_id}`

    await redis.zAdd(key, {
      score: msg.timestamp,
      value: JSON.stringify(msg)
    })
    await redis.expire(key, saveDays * 86400)

    // 活跃列表
    switch(msg.message_type){
      case 'group': {
        await redis.zAdd(
          `wind-active-group:${data.self_id}`,
          { score: data.time, value: data.group_id }
        )
        await redis.zRemRangeByScore(
          `wind-active-group:${data.self_id}`,
          10000000000,
          99999999999999
        )
        await redis.zRemRangeByScore(
          `wind-active-group:${data.self_id}`,
          0,
          data.time - saveDays * 86400
        )
        break
      }
      case 'private': {
        await redis.zAdd(
          `wind-active-private:${data.self_id}`,
          { score: data.time, value: data.user_id }
        )
        await redis.zRemRangeByScore(
          `wind-active-private:${data.self_id}`,
          10000000000,
          99999999999999
        )
        await redis.zRemRangeByScore(
          `wind-active-private:${data.self_id}`,
          0,
          data.time - saveDays * 86400
        )
        break
      }
    }
  }

  // 指纹索引（引用解析用），redis 短 TTL，与消息主存储后端无关
  await indexMessageRefs(msg).catch(err => logger.debug('[QQBot] 写入引用指纹索引失败:', err))
}

/**
 * 保存用户发送的消息
 */
export async function saveMessage(data) {
  // 频道/频道私聊消息不存入
  if (String(data.user_id || '').startsWith('qg_') || String(data.group_id || '').startsWith('qg_')) return
  const saveDays = getSaveDays()
  cleanupSQLiteIfNeeded()
  cleanupRedisIfNeeded(data, saveDays)
  logger.debug('准备存储消息')

  // 根据全局开关决定是否下载远程媒体文件到本地缓存
  if (Bot.autoDownloadImgorVideo) {
    data.message = await cacheRemoteMedia(data.message)
  }

  const msg = {
    recalled: false,
    message_id: data.message_id || '',
    msg_idx: data.msg_idx || '',
    ref_msg_idx: data.ref_msg_idx || '',
    event_id: data.event_id || '',
    self_id: data.self_id,
    user_id: data.user_id,
    is_bot: data.raw_event?.d?.author?.bot || false,
    nickname: data.nickname || '未知',
    openid: data.openid,
    unionid: data.unionid || '',
    avatar: data.avatar,
    sender: data.sender,
    ...(data.group_id ? {group_id: data.group_id} : {}),
    message_type: data.message_type ? data.message_type : data.group_id ? 'group' : 'private',
    raw_message: data.raw_message,
    message: data.message,
    is_callback: data.sub_type === 'callback',
    timestamp: data.time || Math.floor(Date.now() / 1000),
    raw_event: data.raw_event || null
  }

  // 存储（在 Bot.em 之前，确保 WebSocket 推送时数据已持久化）
  if (Bot.storageBackend === 'sqlite') {
    if (!Bot.MessageDB) {
      // 模型未就绪，降级到不存储（Bot.em 仍会触发 WebSocket 推送）
    } else try {
      await Bot.MessageDB.put(msg)
      if (data.msg_idx) {
        await Bot.MsgIdxDB.put(data.msg_idx, data.message_id, data.user_id, msg.timestamp)
      }
      // 活跃列表更新
      if (msg.message_type === 'group') {
        await Bot.ActiveListDB.updateEntry('active-group', data.self_id, data.group_id, msg.timestamp)
      } else if (msg.message_type === 'private') {
        await Bot.ActiveListDB.updateEntry('active-private', data.self_id, data.user_id, msg.timestamp)
      }
    } catch (err) {
      logger.debug('[QQBot] SQLite 写入消息失败:', err)
    }
  } else {
    // Redis 存储
    if (data.msg_idx) {
      await redis.set(
        `wind-msg-idx:${data.msg_idx}`,
        JSON.stringify({
          message_id: data.message_id,
          self_id: data.user_id,
          recall: false,
          timestamp: data.time || Math.floor(Date.now() / 1000)
        }),
        { EX: saveDays * 86400 }
      )
    }

    const key = msg.message_type === 'group'
      ? `wind-msg:group:${data.group_id}`
      : `wind-msg:private:${data.user_id}`

    await redis.zAdd(key, {
      score: msg.timestamp,
      value: JSON.stringify(msg)
    })
    await redis.expire(key, saveDays * 86400)

    switch(msg.message_type){
      case 'group': {
        const groupTime = data.time || Math.floor(Date.now() / 1000)
        await redis.zAdd(
          `wind-active-group:${data.self_id}`,
          { score: groupTime, value: data.group_id }
        )
        await redis.zRemRangeByScore(
          `wind-active-group:${data.self_id}`,
          0,
          groupTime - saveDays * 86400
        )
        break
      }
      case 'private': {
        const privateTime = data.time || Math.floor(Date.now() / 1000)
        await redis.zAdd(
          `wind-active-private:${data.self_id}`,
          { score: privateTime, value: data.user_id }
        )
        await redis.zRemRangeByScore(
          `wind-active-private:${data.self_id}`,
          0,
          privateTime - saveDays * 86400
        )
        break
      }
    }
  }

  // 指纹索引（引用解析用），redis 短 TTL，与消息主存储后端无关
  await indexMessageRefs(msg).catch(err => logger.debug('[QQBot] 写入引用指纹索引失败:', err))

  // Bot.em 放在存储之后，确保 WebSocket 推送时数据已就绪
  if (data.message_type === 'private') {
    Bot.em("qqbot_private_msg", data)
  } else {
    Bot.em("qqbot_msg", data)
  }
}

/**
 * 保存单条发送成功的消息。raw_message 从 segs 提取文本，与用户消息格式统一
 */
export async function saveSentMessage(data, segs, ret) {
  const msg_id = ret.id
  const idx = ret.ext_info?.ref_idx
  const time = (new Date(ret.timestamp).getTime() || Date.now()) / 1000
  const need_audit = !(idx && msg_id && time)

  let ref_msg_idx = ''

  if (typeof segs === 'string') segs = [{ type: 'text', text: segs }]
  else if (segs && !Array.isArray(segs) && typeof segs === 'object') segs = [segs]
  if (!Array.isArray(segs)) segs = []

  const rawText = segs.map(s => {
    if (s.type === 'reply' && s.id) ref_msg_idx = s.id
    if (s.type === 'text') return s.text || ''
    if (s.type === 'image') return '[图片]'
    if (s.type === 'markdown') return (s.data?.content || s.content || '')
    if (s.type === 'at') return (s.qq === 'all') ? '@everyone' : `@${s.nickname || s.qq || ''}`
    if (typeof s === 'string') return s
    return s.text || ''
  }).join('')

  // Buffer → 存本地文件，段内放相对路径（Bot 媒体不受开关控制）
  const safeSegs = await sanitizeSegments(segs)

  // 私聊存储 key 统一交给 addPerfix：它内部已按 config.perfix / config.sep 处理，
  // none 模式保持纯 openid，无需在这里再读 sep 或自己拼前缀。
  // Bot[data.self_id] 作为兜底，覆盖 data.bot 缺失但仍能拿到适配器实例的情况。
  const rawUserId = data.user_id ? String(data.user_id) : ''
  const prefixBot = data.bot?.addPerfix ? data.bot : Bot[data.self_id]
  const storedUserId = rawUserId && typeof prefixBot?.addPerfix === 'function'
    ? prefixBot.addPerfix(rawUserId)
    : (rawUserId || String(data.self_id || ''))

  return saveBotMessage({
    message_id: need_audit ? null : (msg_id || ''),
    audit_id: need_audit ? (msg_id || '') : '',
    msg_idx: idx || '',
    need_audit,
    ref_msg_idx,
    self_id: data.self_id,
    user_id: storedUserId,
    nickname: data.bot?.info?.username || data.bot?.info?.nickname || '机器人',
    avatar: data.bot?.info?.avatar || '',
    openid: data.bot?.info?.union_openid || '',
    unionid: data.bot?.info?.union_openid || '',
    group_id: data.group_id || null,
    raw_message: rawText,
    // 直接存平铺段数组，与成员消息存储一致（曾误存为 [safeSegs] 双重嵌套，
    // 导致 getReply 取回后遍历 source.message 拿不到段）
    message: safeSegs,
    time
  })
}

/** SQLite 过期数据清理（每次写消息时顺便检查，最多每 10 分钟执行一次） */
let _lastSqCleanup = 0
async function cleanupSQLiteIfNeeded() {
  if (!Bot.MessageDB) return
  const now = Date.now()
  if (now - _lastSqCleanup < 10 * 60 * 1000) return
  _lastSqCleanup = now
  const saveDays = getSaveDays()
  try {
    await Promise.all([
      Bot.MessageDB.cleanExpired(saveDays),
      Bot.MsgIdxDB.cleanExpired(saveDays),
      Bot.ActiveListDB.cleanExpired(saveDays),
    ])
  } catch (err) {
    logger.debug('[QQBot] SQLite 清理过期数据失败:', err)
  }
}

/** Redis 过期数据清理（与 SQLite 解耦，每次写消息时顺便清理相关 key，最多每 10 分钟执行一次） */
let _lastRdCleanup = 0
async function cleanupRedisIfNeeded(data, saveDays) {
  const now = Date.now()
  if (now - _lastRdCleanup < 10 * 60 * 1000) return
  _lastRdCleanup = now
  const cutoff = Math.floor(now / 1000) - saveDays * 86400
  const selfId = data.self_id
  try {
    const cmds = []
    // 清理消息 ZSET 中的过期条目
    if (data.group_id) {
      const pureId = (data.group_id || '').includes(':') ? data.group_id.split(':').pop() : data.group_id
      const keys = [data.group_id, pureId].filter(Boolean)
      for (const gid of new Set(keys)) {
        cmds.push(
          redis.zRemRangeByScore(`wind-msg:group:${gid}`, 0, cutoff),
          redis.zRemRangeByScore(`wind-bot-msg:group:${gid}`, 0, cutoff),
        )
      }
      // 活跃群列表
      cmds.push(redis.zRemRangeByScore(`wind-active-group:${selfId}`, 0, cutoff))
    }
    if (data.user_id) {
      cmds.push(
        redis.zRemRangeByScore(`wind-msg:private:${data.user_id}`, 0, cutoff),
        redis.zRemRangeByScore(`wind-bot-msg:private:${data.user_id}`, 0, cutoff),
      )
      // 活跃私聊列表
      cmds.push(redis.zRemRangeByScore(`wind-active-private:${selfId}`, 0, cutoff))
    }
    if (cmds.length) await Promise.all(cmds)
  } catch (err) {
    logger.debug('[QQBot] Redis 清理过期数据失败:', err)
  }
}

export { cleanupSQLiteIfNeeded, cleanupRedisIfNeeded }
