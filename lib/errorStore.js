import crypto from "node:crypto"
import { persistSegFiles, cleanupErrFiles, clearErrFiles } from "./errFileStore.js"

// 全部报错数据键均以该前缀开头，清空时按前缀扫描删除
const ERR_KEY_PREFIX = "QQBot:err:"
const ERR_ZSET = `${ERR_KEY_PREFIX}logs`
const TYPE_DAY_PREFIX = `${ERR_KEY_PREFIX}type:`
const RETAIN_DAYS = 30

const dayKey = ts => {
    const d = new Date(ts)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

// 类型归一化：优先取 detail.message（接口返回的具体错误描述），旧记录从 err 文本提取
const normalizeType = record =>
    String(record?.message || String(record?.err || "").split('error with code')[1] || "未知错误")

export async function recordSendErrors(errors) {
    try {
        for (const e of errors) {
            const record = {
                id: crypto.randomUUID(),
                ...e
            }

            try {
                await persistSegFiles(record.segs)
            } catch (err) {
                logger.warn(`[QQBot] 错误附件落盘失败: ${err.message}`)
            }

            let value
            try {
                value = JSON.stringify(record)
            } catch {
                value = JSON.stringify({ ...record, segs: Bot.String(record.segs) })
            }
            await redis.zAdd(ERR_ZSET, [{ score: record.timestamp, value }])

            const typeKey = TYPE_DAY_PREFIX + dayKey(record.timestamp)
            await redis.zIncrBy(typeKey, 1, normalizeType(record))
            await redis.expire(typeKey, (RETAIN_DAYS + 1) * 86400)
        }
    } catch (err) {
        logger.error(`[QQBot] 发送错误记录失败: ${err.message}`)
    }
}

export async function getSendErrors({ page = 1, limit = 20 } = {}) {
    page = Math.max(1, page | 0)
    limit = Math.min(100, Math.max(1, limit | 0))
    const total = await redis.zCard(ERR_ZSET)
    const start = (page - 1) * limit
    if (start >= total) return { total, page, limit, list: [] }
    const stop = Math.min(start + limit - 1, total - 1)
    const list = await redis.zRange(ERR_ZSET, total - 1 - stop, total - 1 - start)
    list.reverse()
    return {
        total, page, limit,
        list: list.map(item => {
            try { return JSON.parse(item) } catch { return item }
        }),
    }
}

export async function getSendErrorTypes(topN = 20) {
    const keys = []
    const now = Date.now()
    for (let i = 0; i <= RETAIN_DAYS; i++)
        keys.push(TYPE_DAY_PREFIX + dayKey(now - i * 86400000))

    const tmp = `${TYPE_DAY_PREFIX}rank-tmp`
    await redis.zUnionStore(tmp, keys)
    await redis.expire(tmp, 60)
    const rows = await redis.zRangeWithScores(tmp, 0, -1)
    await redis.del(tmp)
    return rows
        .sort((a, b) => Number(b.score) - Number(a.score))
        .slice(0, topN)
        .map(row => ({ type: row.value, count: Number(row.score) }))
}

export async function cleanupErrStore() {
    const removed = await redis.zRemRangeByScore(ERR_ZSET, "-inf", Date.now() - RETAIN_DAYS * 86400000)
    await cleanupErrFiles()
    return Number(removed) || 0
}

/**
 * 一键清空全部报错数据：
 *   Redis 中的报错记录、按日类型统计、排行临时键、附件索引与附件路径映射（QQBot:err:*），
 *   以及 data/errFile 下所有落盘的报错附件文件。
 * @returns {Promise<{records: number, keys: number, files: number}>} 删除的条数/键数/文件数
 */
export async function clearSendErrors() {
    const result = { records: 0, keys: 0, files: 0 }
    result.records = Number(await redis.zCard(ERR_ZSET)) || 0

    // 按前缀删除全部报错相关键，避免遗漏历史日期的类型统计键与残留的文件映射
    const keys = await redis.keys(`${ERR_KEY_PREFIX}*`)
    for (const key of keys) {
        try {
            await redis.del(key)
            result.keys++
        } catch (err) {
            logger.warn(`[QQBot] 报错数据键删除失败(${key}): ${err.message}`)
        }
    }

    result.files = await clearErrFiles()
    logger.mark(`[QQBot] 已清空报错数据：${result.records} 条记录、${result.keys} 个 Redis 键、${result.files} 个附件文件`)
    return result
}
