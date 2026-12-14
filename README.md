<div align="center">

# TRSS-Yunzai QQBot Plugin

TRSS-Yunzai QQBot 适配器插件（个人修改 Fork）

</div>

> 本仓库 Fork 自上游 [wind-trace-typ/Yunzai-QQBot-Plugin](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin)，感谢上游作者的开发与维护。Fork 以自用定制为主，与上游存在行为差异，安装请以本 README 为准，上游原版与交流方式见文末[「上游与反馈」](#上游与反馈)。

## 本 Fork 的主要改动

在上游「与原版区别」的基础上，本 Fork 另含以下自用修改（详见 [commit 历史](https://github.com/Temmie0125/Yunzai-QQBot-Plugin/commits/fork/)）：

- ⚠ SDK 依赖 `@windtrace/qq-group-bot` 已替换为 Fork 版 [Temmie0125/qq-group-bot](https://github.com/Temmie0125/qq-group-bot)（tag `v1.0.55-patched`），修复文件分片上传等问题
- 消息发送模式新增 `auto` 智能判定：纯文本直发不再走 markdown 渲染，纯图片消息直发媒体消息
- 群消息/按钮回调事件注入用户昵称，退群事件昵称兜底
- 引用消息解析增强：本地消息查回、按内容兜底匹配、支持引用撤回
- 好友表只存真实好友（C2C），群成员资料转入 users 缓存
- 群管权限判断、入群审批等对齐官方 API
- 前端页面适配深色模式
- 跟进上游至 2026-12 接口文档：群公告列表查询、`owner_openid` / `admin_permissions` 字段、群状态与权限 4 类新事件

## 安装教程

1. 准备：[TRSS-Yunzai](https://github.com/TimeRainStarSky/Yunzai)
2. 在yunzai根目录使用（⚠ 注意必须带 `-b fork`：本仓库 `main` 分支仅同步上游原版，所有修改都在 `fork` 分支上，不带参数 clone 得到的将是原版）：
```
git clone -b fork https://github.com/Temmie0125/Yunzai-QQBot-Plugin.git ./plugins/QQBot-Plugin
```
3. ⚠ **SDK 安装说明**：本插件依赖的 SDK 是修改版 [Temmie0125/qq-group-bot](https://github.com/Temmie0125/qq-group-bot)（已在 `package.json` 中声明），在yunzai根目录执行 `pnpm i` 会自动安装 Fork 版 SDK，**请勿手动安装 npm 上的上游版 `@windtrace/qq-group-bot` 覆盖**；若此前安装过上游版，重新执行 `pnpm i` 即会替换为 Fork 版
4. 打开：[QQ 开放平台](https://q.qq.com) 创建 Bot：  
① 创建机器人  
② 开发设置 → 得到 `机器人QQ号`、`AppID`、`Token`、`AppSecret`  
5. 输入：`#QQBot设置` 并按照提示输入对应配置

## 新增bot

1. 输入：`#QQBot设置`

2. 根据bot提示发送appid、secret、webhook模式、公私域模式、是否订阅群事件即可

需要启用公网 HTTPS，开放平台添加 url/QQBot

## 使用教程

- #QQBot账号
- #QQBot设置
- #QQBotMD + `机器人QQ号:raw`（默认状态就会在QQ群和私信使用原生markdown，如果手动设置raw频道也会使用原生发送，但是频道需要原生MD权限）
- #QQBotMD + `机器人QQ号:legacy`（默认状态就会在QQ群和私信使用原生markdown，如果手动设置legacy群聊会使用普通消息发送）
- #QQBotMD + `机器人QQ号:模板id:模板参数内容`（需要申请MD模板，模板参数内容用,隔开）
- #rawButton + `机器人QQ号:true或false`（如果有原生按钮权限则设置true，如果没有则不用设置，默认为true使用原生按钮）
- `#开启bot消息过滤`/`#关闭bot消息过滤` 可以开关过滤，以免官机之间相互触发
- `#开启纯at其他bot过滤`/`#关闭纯at其他bot过滤` 可以开关只艾特了其他官机的消息的过滤，以免在使用其他机器人时触发
- `#QQBot切换api` 可以切换使用的QQBot api，根据提示可自由切换新旧api
- `#QQBot统计`/`#QQBot月统计` 可以查看当前QQBot的统计面板图
- `#最近报错`、`#报错排行` 可以查看最近报错和报错类型排行（需在 webadapter 中开启 `recordSendErrors`）
- 合并转发消息支持三种发送方式 `split=逐条拆发（默认）`/`merge=合并为一条`/`image=渲染为图片发送`（可在 webadapter 中快捷设置）

## 与原版区别

<details><summary>markdown处理默认处理方式改变</summary>

- QQ群与私信默认使用原生markdown发送，如果发送失败会先尝试再发送一遍，如果再次失败会根据是否设置了模板然后用模板或者普通消息再次发送一遍，如果还是失败则会使用普通消息发送最后一次。
- 频道与频道私信根据设置MD内容选择，如果设置的raw，频道会使用原生(有原生md权限才可以发送)，如果是模板id则使用模板，没有设置则会使用普通消息发送，如果失败了后续重试步骤如QQ群
- 单独控制每个号的模板，以免申请模板不同导致无法一起使用

</details>

<details><summary>新增原生按钮控制</summary>

- 根据设置自动判断是否使用按钮，若是无原生按钮权限，则自动将原本的按钮转换成对应的蓝字，写法与原生按钮完全相同
- 按钮写法参考[🔗按钮写法.md](https://github.com/Temmie0125/Yunzai-QQBot-Plugin/blob/fork/按钮写法.md)

</details>

<details><summary>新增分享链接获取</summary>

- 调用方式e.getGenerateUrl(callback_data),callback_data类型为string(32)，会在机器人新增好友时传入(⚠经测试仅wh能够收到这个callback_data，ws没有)，参考使用[🔗分享链接.js](https://gitee.com/wind-trace-typ/wind-js/blob/master/%E5%88%86%E4%BA%AB%E9%93%BE%E6%8E%A5.js)
- 如果需要接收新增好友事件并进行处理还需要修改qq-group-bot依赖(❗本Fork已改用修改版依赖github:Temmie0125/qq-group-bot，无需手动修改)，改动参考[🔗依赖改动.md](https://github.com/Temmie0125/Yunzai-QQBot-Plugin/blob/fork/%E4%BE%9D%E8%B5%96%E6%94%B9%E5%8A%A8.md)

</details>

<details><summary>重要字段（开发必看❗）</summary>

| 字段 | 类型 | 场景 | 说明 |
| --- | --- | --- | --- |
| `e.self_id` | string | 私聊、群聊、频道、频道私聊 | 当前bot的qq |
| `e.bot_openid` | string | 私聊、群聊 | 当前bot的openid |
| `e.bot.nickname` | string | 私聊、群聊、频道、频道私聊 | 当前bot的昵称 |
| `e.bot.avatar` | string | 私聊、群聊、频道、频道私聊 | 当前bot的头像链接 |
| `e.bot.uin` | string | 私聊、群聊、频道、频道私聊 | 当前bot的qq |
| `e.bot.info` | object | 私聊、群聊、频道、频道私聊 | 当前bot信息 |
| `e.adapter_id` | string | 私聊、群聊、频道、频道私聊 | 当前适配器id(本适配器为`QQBot`) |
| `e.adapter_name` | string | 私聊、群聊、频道、频道私聊 | 当前适配器名称(本适配器为`QQBot`) |
| `e.bot.version` | object | 私聊、群聊、频道、频道私聊 | 当前适配器版本信息，含有以下属性`version:string`当前使用的sdk版本，`id:string`当前适配器id，`name:string`当前适配器名称 |
| `e.platform` | string | 私聊、群聊、频道、频道私聊 | 消息来源平台私信/群聊/频道私信/频道分别为`QQ-private`、`QQ-group`、`guild-private`、`guild-channel` |
| `e.user_id` | string | 私聊、群聊、频道、频道私聊 | 根据实际前缀设置拼接的user_id |
| `e.openid` | string | 私聊、群聊、频道、频道私聊 | 用户openid |
| `e.unionid` | string | 私聊、群聊、频道、频道私聊 | 用户unionid |
| `e.nickname` | string | 私聊、群聊、频道、频道私聊 | 用户昵称 |
| `e.sender.card` | string | 群聊 | 用户群昵称 |
| `e.avatar` | string | 私聊、群聊 | 用户头像链接（官方url拼接） |
| `e.sender.new_avatar` | string | 私聊、群聊 | 用户头像链接（事件下发） |
| `e.sender.is_friend` | boolean | 私聊 | 是否是好友关系 |
| `e.mentions` | array | 群聊 | 用户艾特的对象信息，`[object,object]`,每个对象含有以下几种属性`bot:boolean`是否bot，`id:string`、`member_openid:string`用户openid、`scope:string {'single'\|'all'}`一般艾特单个用户为single，艾特全体为all，`username:string`用户昵称，`member_nickname:string`用户群昵称，`is_you:boolean`是否是当前bot，`member_role:string {'owner'\|'admin'\|'member'}`用户权限 |
| `e.reply_user` | object | 私聊、群聊 | 用户引用对象信息，含有以下属性`bot:boolean {true\|false}`是否bot,`username:string`引用用户昵称 |
| `e.at` | string | 群聊 | at用户的user_id,会根据前缀设置情况添加前缀，一般取最后一个非bot用户的openid，如果全是bot则取最后一个bot的openid |
| `e.atBot` | boolean | 群聊 | `e.at`是否bot |
| `e.atall` | boolean | 群聊 | 是否艾特了全体 |
| `e.atme` | boolean | 群聊 | `e.at`是否是自己 |
| `e.extKv` | object | 私聊、群聊 | 内部是一个key-value对象，可用于存储message_scene.ext中的kv值 |
| `e.msg_idx` | string | 私聊、群聊 | 当前消息的引用id |
| `e.ref_msg_idx` | string | 私聊、群聊 | 引用消息的引用id(可用于索引数据库中存储的消息，此外可用于引用该条引用消息，但目前部分情况下会变成TEMP_xxx不可直接使用) |
| `e.group_name` | string | 群聊 | 群昵称 |
| `e.group_id` | string | 群聊 | 根据实际前缀设置拼接的group_id |
| `e.group_openid` | string | 群聊 | 群openid |
| `e.group_unionid` | string | 群聊 | 群unionid |
| `e.group_data` | object | 群聊 | 群详细信息，含有以下属性`group_id:string`根据实际前缀设置拼接的group_id，`group_name:string`群名称，`group_openid:string`群openid，`group_unionid:string`群unionid，`group_finger_memo:string`群简介，`group_class_text:string`群分类，`group_tags:array`群标签列表，`group_member_num:number`群人数，`in_group:boolean`是否在群内 |
| `e.legacy` | boolean | 私聊、群聊、频道、频道私聊 | 主要用于判断是否使用普通消息发送，默认false，需要使用时在插件发送消息前设置为true |
| `e.smallbtn` | boolean | 私聊、群聊、频道、频道私聊 | 主要用于判断是否使用小按钮发送，默认false，需要使用时在插件发送消息前设置为true |
| `e.stream` | boolean | 私聊 | 是否使用私信流式消息，默认false，需要使用时在插件发送消息前设置为true |
| `e.chunkSize` | number | 私聊 | 流式消息分片大小，默认2，需要使用时在插件发送消息前设置为对应大小 |
| `e.delay` | number | 私聊 | 流式消息分片延迟，默认100，需要使用时在插件发送消息前设置为对应延迟 |
| `e.time` | number | 私聊、群聊、频道、频道私聊 | 事件的秒级时间戳 |
| `e.bot.fl` | object | 私聊、群聊、频道、频道私聊 | 用户缓存列表Map |
| `e.bot.gl` | object | 群聊、频道 | 群缓存列表Map |
| `e.bot.gml` | object | 群聊、频道 | 群成员缓存列表Map |

</details>

<details><summary>重要接口（开发必看❗）</summary>

> 表中 `e` 为消息/通知事件对象，`e.bot` 即 `Bot[e.self_id]`；`e.friend`、`e.group`、`e.member` 分别是 `pickFriend`、`pickGroup`、`pickMember` 返回的封装对象，由适配器在事件下发时自动注入。表中所有 `e.friend` / `e.group` / `e.member` 上的接口，均可通过 `e.bot.pickFriend(user_id)` / `e.bot.pickGroup(group_id)` / `e.bot.pickGroup(group_id).pickMember(user_id)` 调用。封装接口的参数可使用带前缀的 `user_id` / `group_id`，`e.bot.sdk.*` 原生接口使用 openid。

**事件对象接口**

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `e.reply(msg)` | `msg`: string/array | 私聊、群聊、频道、频道私聊 | 回复当前消息，按平台自动选择发送方式 |
| `e.replyPrivate(msg)` | `msg`: string/array | 群聊 | 使用群消息id向发送者推送私聊，前提是该用户已添加机器人（可从fl取对应用户对象，并判断is_friend字段是否为true） |
| `e.getReply()` | 无 | 私聊、群聊 | 获取当前消息id直接回复消息，开启消息存储时返回完整消息结构 |
| `e.getGenerateUrl(callback_data)` | `callback_data`: string(32) | 私聊、群聊 | 获取带回调数据的机器人分享链接，回调数据会在新增好友时传入，参考[🔗分享链接.js](https://gitee.com/wind-trace-typ/wind-js/blob/master/%E5%88%86%E4%BA%AB%E9%93%BE%E6%8E%A5.js) |
| `e.sendInputNotify(seconds)` | `seconds`: number，默认 30 | 私聊 | 设置「正在输入」状态，用户再次发送或机器人发消息后自动打断 |
| `e.getBotInfo()` | 无 | 群聊 | 获取机器人在当前群内的成员信息 |

**Bot 实例接口**

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `e.bot.login()` / `e.bot.logout()` | 无 | 全局 | 建立/断开 WebSocket 连接；webhook 模式下等价于注册/注销 appid |
| `e.bot.pickFriend(user_id)` / `e.bot.pickUser(user_id)` | `user_id`: string | 全局 | 获取好友封装对象 |
| `e.bot.pickGroup(group_id)` | `group_id`: string | 全局 | 获取群/频道封装对象，`qg_` 开头自动走频道 |
| `e.bot.pickMember(group_id, user_id)` | `group_id`、`user_id`: string | 全局 | 获取群成员封装对象 |
| `e.bot.getFriendList()` / `e.bot.getFriendArray()` | 无 | 全局 | 分别返回好友 user_id 数组和好友对象数组 |
| `e.bot.getGroupList()` / `e.bot.getGroupArray()` | 无 | 全局 | 分别返回群 group_id 数组和群对象数组 |
| `e.bot.getFriendMap()` / `e.bot.fl` | 无 | 全局 | 好友缓存 Map |
| `e.bot.getGroupMap()` / `e.bot.gl` | 无 | 全局 | 群缓存 Map |
| `e.bot.gml` | 无 | 全局 | 群成员缓存 Map，结构为 `Map<group_id, Map<user_id, info>>` |
| `e.bot.addPerfix(id)` / `Bot[botqq].addPerfix(id)` | `id`: string | 全局 | 按配置给 openid 加前缀，可选 `botqq` / `appid` / `none` |
| `e.bot.removePerfix(id)` / `Bot[botqq].removePerfix(id)` | `id`: string | 全局 | 移除前缀还原为 openid，`qg_` 开头会去掉该标记 |
| `e.bot.getGenerateUrl(callback_data)` | `callback_data`: string | 全局 | 获取机器人分享链接，事件上推荐用 `e.getGenerateUrl()` |

**好友对象接口**

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `e.friend.sendMsg(msg)` | `msg`: string/array | 私聊、频道私聊 | 发送私聊消息，频道私聊下自动走频道私信 |
| `e.friend.getMsg(message_id)` | `message_id`: string | 私聊 | 按 `ROBOT1.0_` 消息 id 或 `msg_idx` 查询完整消息 |
| `e.friend.recallMsg(message_id, hide)` | `message_id`: string；`hide`: boolean（频道私聊） | 私聊、频道私聊 | 撤回消息 |
| `e.friend.getInfo(force)` | `force`: boolean，默认 false | 私聊 | 获取好友信息，true 强制刷新 API 并写入 fl |
| `e.friend.getAvatarUrl()` | 无 | 私聊 | 获取头像链接 |

**群成员对象接口**

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `e.member.sendMsg(msg, message_id)` | `message_id`: string，可选 | 群聊 | 通过群消息 `message_id` 向该成员推送私聊，需已添加机器人 |
| `e.member.getInfo(force)` | `force`: boolean，默认 false | 群聊 | 获取成员信息，true 强制刷新 API 并写入 gml |
| `e.member.getGroupMemberInfo()` | 无 | 群聊 | 调用 SDK 获取原始群成员信息 |
| `e.member.getAvatarUrl()` | 无 | 群聊 | 获取头像链接 |
| `e.member.kickGroupMember()` / `e.member.kick()` | 无 | 群聊 | 将该成员移出群 |
| `e.member.muteGroupMember(seconds)` / `e.member.mute(seconds)` | `seconds`: number，默认 120 | 群聊 | 禁言该成员 |
| `e.member.unmuteGroupMember()` / `e.member.unmute()` | 无 | 群聊 | 解除该成员禁言 |
| `e.member.approveRequest(join_request_id)` | `join_request_id`: string | 群聊 | 同意该用户的入群申请 |
| `e.member.declineRequest(join_request_id, reject_reason, add_to_member_blacklist)` | 后两项可选 | 群聊 | 拒绝该用户的入群申请 |
| `e.member.is_owner` / `e.member.is_admin` | 属性，boolean | 群聊 | 判断该成员是否群主/管理员，管理员包含群主 |

**群对象接口**

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `e.group.sendMsg(msg)` / `e.group.recallMsg(message_id)` | `msg`: string/array；`message_id`: string | 群聊 | 发送/撤回群消息 |
| `e.group.getMsg(message_id)` | `message_id`: string | 群聊 | 按 `ROBOT1.0_` 消息 id 或 `msg_idx` 查询完整消息 |
| `e.group.getInfo(force)` / `e.group.getGroupInfo()` | `force`: boolean，默认 false | 群聊 | 前者带 gl 缓存，true 强制刷新；后者直接调用 SDK（含 `owner_openid` / `owner_union_openid`） |
| `e.group.getGroupAnnounces(cursor, limit)` | `cursor`: string，可选；`limit`: number，默认 10 最大 50 | 群聊 | 查询群公告列表单页，返回 `{ announces, next_cursor }` |
| `e.group.getGroupAnnounceList(limit)` / `getAnnounceList(limit)` / `getNotice(limit)` | `limit`: number，默认 50 | 群聊 | 查询全部群公告（自动翻页，含入群须知）；后两项为兼容别名 |
| `e.group.pickMember(user_id)` / `e.group.getMemberMap()` | `user_id`: string | 群聊 | 获取成员封装对象 / 群成员缓存 Map |
| `e.group.getGroupMemberList(cursor)` / `e.group.getMemberList(cursor)` | `cursor`: string，可选 | 群聊 | 获取群成员列表，后者为兼容别名 |
| `e.group.getGroupMemberInfo(user_id)` | `user_id`: string | 群聊 | 获取指定群成员信息 |
| `e.group.getBotStatus(force)` | `force`: boolean，默认 false | 群聊 | 获取机器人在群内状态（含 `admin_permissions` 与 `permissions` 映射），首次调用会写入 bot_openid 配置 |
| `e.group.kickGroupMembers(user_ids, add_to_member_blacklist)` / `e.group.kickMember(...)` | `user_ids`: string/array；第二项 boolean 默认 false | 群聊 | 批量踢出群成员，单次最多 20 人，后者为兼容别名 |
| `e.group.muteGroupMember(user_id, seconds)` / `e.group.muteMember(...)` | `seconds`: number，默认 120 | 群聊 | 禁言单个成员，后者为兼容别名 |
| `e.group.unmuteGroupMember(user_id)` / `e.group.unmuteMember(...)` | `user_id`: string | 群聊 | 解除单个成员禁言，后者为兼容别名 |
| `e.group.muteGroupMembers(userlist, seconds)` | `userlist`: string[]；`seconds`: number，默认 120 | 群聊 | 批量禁言，单次最多 20 人 |
| `e.group.unmuteGroupMembers(userlist)` | `userlist`: string[] | 群聊 | 批量解除禁言，单次最多 20 人 |
| `e.group.getGroupmuteState()` | 无 | 群聊 | 获取群禁言状态，返回结构见下方 |
| `e.group.getGroupRequestList()` | 无 | 群聊 | 获取入群申请列表，返回结构见下方 |
| `e.group.approveRequest(user_id, join_request_id)` | `join_request_id`: string | 群聊 | 同意入群申请 |
| `e.group.declineRequest(user_id, join_request_id, reject_reason, add_to_member_blacklist)` | 后两项可选 | 群聊 | 拒绝入群申请 |
| `e.group.getGroupMemberBlackList()` | 无 | 群聊 | 获取群黑名单 |
| `e.group.addGroupMemberBlackList(member_openids)` / `e.group.delGroupMemberBlackList(member_openids)` | string/array | 群聊 | 添加/移除群黑名单，单次最多 20 人 |
| `e.group.is_owner` / `e.group.is_admin` | 属性，boolean | 群聊 | 判断机器人在群内是否群主/管理员 |

**频道对象接口**

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `e.group.sendMsg(msg)` / `e.group.recallMsg(message_id, hide)` | `msg`: string/array；`hide`: boolean | 频道 | 发送/撤回频道消息 |
| `e.group.getInfo()` / `e.group.getChannelList()` / `e.group.getMemberList()` | 无 | 频道 | 获取频道信息 / 子频道列表 / 频道成员列表 |
| `e.group.pickMember(user_id)` / `e.group.getMemberMap()` | `user_id`: string | 频道 | 获取频道成员封装对象 / 频道成员缓存 Map |
| `e.friend.sendMsg(msg)` / `e.friend.recallMsg(message_id, hide)` | `hide`: boolean | 频道私聊 | 发送/撤回频道私信 |

**SDK 原生接口**

以下为 `e.bot.sdk.*` 上封装的 QQ 开放平台接口，参数均为 openid（不含前缀），更多接口可直接参考 SDK 源码。

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `e.bot.sdk.getSelfInfo()` | 无 | 全局 | 获取机器人自身信息 |
| `e.bot.sdk.getFriendInfo(friend_id)` | `friend_id`: string | 私聊 | 获取好友信息 |
| `e.bot.sdk.sendFriendInputNotify(user_id, input_type, input_second, msg_id)` | `input_type`: number（1=正在输入） | 私聊 | 设置私聊输入状态 |
| `e.bot.sdk.getGroupInfo(group_id)` / `getGroupList()` | `group_id`: string | 群聊 | 获取群信息（含 `owner_openid`） / 机器人所在群列表 |
| `e.bot.sdk.getGroupBotInfo(group_id)` | `group_id`: string | 群聊 | 获取机器人在群内的状态（含 `admin_permissions`） |
| `e.bot.sdk.getGroupAnnounces(group_id, cursor, limit)` / `getGroupAnnounceList(group_id, limit)` | `limit` 最大 50 | 群聊 | 查询群公告列表（单页 / 自动翻页） |
| `e.bot.sdk.getGroupMemberList(group_id, cursor)` / `getGroupMemberInfo(group_id, member_id)` | `cursor`: string，可选 | 群聊 | 获取群成员列表（自动翻页）/ 成员信息 |
| `e.bot.sdk.kickGroupMembers(group_id, member_openids, add_to_member_blacklist)` | `member_openids`: string[]，≤20 | 群聊 | 批量踢出群成员，第三参为是否加黑名单 |
| `e.bot.sdk.muteGroupMember(group_id, op, memberlist, end_time)` | `op`: `add\|update\|del`；`memberlist`: string[]，≤20；`end_time`: rfc3339 | 群聊 | 批量禁言/解禁，封装接口已自动处理 |
| `e.bot.sdk.getGroupmuteState(group_id)` | `group_id`: string | 群聊 | 获取群禁言状态 |
| `e.bot.sdk.approvalGroupRequest(group_id, member_id, op, join_request_id, reject_reason, add_to_member_blacklist)` | `op`: `approve\|decline`，后三项可选 | 群聊 | 入群申请审批，封装接口已自动处理 |
| `e.bot.sdk.getAutoApproveList()` / `createAutoApprove(...)` / `changeAutoApprove(...)` / `deleteAutoApprove(strategy_id)` / `execAutoApprove(strategy_id)` / `changeWhitelistOfAutoApprove(...)` | 见 SDK 源码 | 群聊 | 自动审批策略的查询、创建、修改、删除、执行与白名单管理 |
| `e.bot.sdk.uploadMediaImage(file, file_name)` / `getMediaImages(cursor)` / `deleteMediaImage(image_id)` | 本地路径/URL/base64/Buffer | 全局 | 上传、列表、删除图片素材，上传返回 `image_id`、`url`、`preview_url` 等 |
| `e.bot.sdk.getGenerateUrl(callback_data)` | string/object | 全局 | 获取机器人分享链接 |
| `e.bot.sdk.replyAction(action_id, code, opt)` | `code`: number，默认 0 | 全局 | 回应按钮交互 |
| `e.bot.sdk.createDirectSession(guild_id, user_id)` | 均为 string | 频道私聊 | 创建频道私信会话 |
| `e.bot.sdk.getGuildInfo(guild_id)` / `getChannelList(guild_id)` / `getGuildMemberList(guild_id)` | `guild_id`: string | 频道 | 频道信息 / 子频道列表 / 频道成员列表 |
| `e.bot.sdk.getChannelInfo(channel_id)` / `getChannelPins(channel_id)` | `channel_id`: string | 频道 | 子频道信息 / 置顶消息列表 |
| `e.bot.sdk.reactionGuildMessage(channel_id, message_id, type, id)` | `type`: 1\|2；`id`: 表情 id | 频道 | 频道消息表态 |
| `e.bot.sdk.pinChannelMessage(channel_id, message_id)` / `unPinChannelMessage(...)` | 均为 string | 频道 | 置顶/取消置顶消息 |
| `e.bot.sdk.setChannelAnnounce(guild_id, channel_id, message_id)` | 均为 string | 频道 | 设置频道公告 |
| `e.bot.sdk.getGuildMessage(channel_id, message_id)` / `getDirectMessage(guild_id, message_id)` | 均为 string | 频道、频道私聊 | 获取频道/频道私信消息 |
| `e.bot.sdk.recallPrivateMessage(...)` / `recallGroupMessage(...)` / `recallGuildMessage(...)` / `recallDirectMessage(...)` | `message_id`: string | 各场景 | 撤回消息，推荐优先用事件上的 `recallMsg` 封装接口 |
| `e.bot.sdk.getGuildMemberInfo(guild_id, member_id)` / `getGuildRoles(guild_id)` | 均为 string | 频道 | 获取频道成员信息 / 角色列表 |
| `e.bot.sdk.kickGuildMember(guild_id, member_id, clean, blacklist)` | `clean`: number；`blacklist`: boolean | 频道 | 踢出频道成员 |
| `e.bot.sdk.muteGuild(guild_id, seconds, end_time)` / `unMuteGuild(guild_id)` | `seconds`: number；`end_time`: string | 频道 | 全频道禁言/取消禁言 |
| `e.bot.sdk.muteGuildMember(guild_id, member_id, seconds, end_time)` / `unMuteGuildMember(guild_id, member_id)` | 同上 | 频道 | 禁言/解禁单个频道成员 |
| `e.bot.sdk.muteGuildMembers(guild_id, member_ids, seconds, end_time)` / `unMuteGuildMembers(guild_id, member_ids)` | `member_ids`: string[] | 频道 | 批量禁言/解禁频道成员 |
| `e.bot.sdk.getChannelSchedules(channel_id, since)` / `createChannelSchedule(...)` / `updateChannelSchedule(...)` / `deleteChannelSchedule(...)` | 见 SDK 源码 | 频道 | 子频道日程的查询与增删改 |
| `e.bot.sdk.getChannelThreads(channel_id)` / `publishThread(channel_id, title, content, format)` / `deleteThread(...)` | `format`: number，默认 3 | 频道 | 帖子列表、发布、删除 |
| `e.bot.sdk.deleteGuildMessageReaction(channel_id, message_id, type, id)` / `getGuildMessageReactionMembers(...)` | 见 SDK 源码 | 频道 | 删除表态 / 获取表态成员列表 |
| `e.bot.sdk.controlChannelAudio(channel_id, audio_control)` / `setOnlineMic(channel_id)` / `setOfflineMic(channel_id)` | `audio_control`: object | 频道 | 音频控制、上麦、下麦 |
| `e.bot.sdk.getGuildAccessApis(guild_id)` / `applyGuildAccess(guild_id, channel_id, apiInfo, desc)` | `apiInfo`: string | 频道 | 获取可访问 API 类别 / 申请频道 API 权限 |
| `e.bot.sdk.parseFromTemplate(template)` | `template`: string | 全局 | 将 `<type,key=val>` 字符串解析为消息段数组 |

**适配器方法（由 `adapter/connect.js` 提供，一般无需在插件中直接调用）**

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `Bot.getMap(path)` / `adapter.getFriendMap(id)` / `getGroupMap(id)` / `getMemberMap(id)` | `path` / `id`: string | 全局 | 获取好友、群、群成员缓存 Map |
| `adapter.connect(bot)` | `bot`: object | 全局 | 按配置创建一个 Bot 实例并连接 |
| `adapter.makeWebHook(req)` / `makeWebHookSign(id, req, secret)` / `verifySignature(signature, timestamp, req, secret)` | WebHook 请求对象 | 全局 | WebHook 事件入口、签名生成与校验 |
| `adapter.load()` / `_autoQrLogin()` | 无 | 全局 | 适配器加载（注册路由并连接所有 bot）/ 无 token 时自动扫码登录 |

**自定义菜单与指令面板接口**

来自 `lib/menuPanel.js` 的模块级导出（非 `e.bot.sdk` 方法），需自行 `import` 使用，内部自动选择可用 Bot，也可传 `selfId` 指定；统一返回 `{ ok: true, data }` 或 `{ ok: false, error }`。可以使用[QQBot-Web-Adapter](https://gitee.com/wind-trace-typ/QQBot-Web-Adapter)来实现可视化配置。

| 接口 | 参数 | 场景 | 说明 |
| --- | --- | --- | --- |
| `getMenu(selfId)` | `selfId`: string，可选 | 全局 | 查询全局自定义菜单 |
| `changeMenu(menu, selfId)` | `menu`: object | 全局 | 修改全局自定义菜单 |
| `getPanels(scope, selfId)` | `scope`: `c2c\|group\|channel\|dm`，默认 `group` | 全局 | 查询指令面板列表 |
| `createPanels(scope, target_type, user_openids, group_openids, panel, selfId)` | `target_type`: `all\|specific`；`panel`: object | 全局 | 创建指令面板，channel/dm 下 `target_type` 只能为 `all` |
| `getPanel(panel_id, selfId)` | `panel_id`: string | 全局 | 查询面板详情 |
| `changePanel(panel_id, panel, selfId)` | `panel`: object | 全局 | 修改面板 |
| `deletePanel(panel_id, selfId)` | `panel_id`: string | 全局 | 删除面板 |
| `changePanelTarget(panel_id, op, user_openids, group_openids, selfId)` | `op`: `add\|del`；两个数组各 ≤20 | 全局 | 修改面板关联对象 |
| `getBot(selfId)` | `selfId`: string，可选 | 全局 | 获取一个可用的 Bot 实例，无可用实例返回 null |

</details>

<details><summary>链接处理更改</summary>

- 不再将链接转换成二维码，目前`直接发送`或`<链接>`的方式发送可以无白名单检测可以随便发送，`[🔗](链接)`的方式发送可以发送域名为qun.qq.com的链接

</details>

user_id仅用:分割，以免数据迁移有问题

<details><summary>新增文件发送功能(当前仅私聊可发送)</summary>

- 使用方法this.reply(segment.file(file,filename))，此功能需额外修改qq-group-bot依赖(❗本Fork已改用修改版依赖github:Temmie0125/qq-group-bot，无需手动修改)，修改参考[🔗依赖改动.md](https://github.com/Temmie0125/Yunzai-QQBot-Plugin/blob/fork/%E4%BE%9D%E8%B5%96%E6%94%B9%E5%8A%A8.md)

</details>

<details><summary>回调按钮改变发送及信息获取方式</summary>

- 原版是根据msg_id在内存中获取发送的按钮的回调内容群号，用户id，msg_id等信息，现在直接传输data，直接从回调中获取数据，原版在重启或300s后按钮就失效了，现在只要按钮还在没有过期就可以使用，发送回调按钮方法this.reply(segment.button([{text:'showtext',callback:'inputtext',toCallback:true}])),仅当有原生按钮权限才可使用

</details>

<details><summary>允许插件处理notice事件</summary>

- 例如机器人加入群聊、新增用户，群员增加或减少等，都可自定义回复，参考示例[🔗官机入群发言.js](https://gitee.com/wind-trace-typ/wind-js/blob/master/%E5%AE%98%E6%9C%BA%E5%85%A5%E7%BE%A4%E5%8F%91%E8%A8%80.js)

- 如果机器人被移除报错那是因为plugins/example/进群退群通知.js接收到了官机的退群事件，那么可以修改这里(当然不修改也可以，不影响使用),若是其他插件也有接收进官机退群等事件并响应的可以在对应事件处理位置添加以下判断`if(e.adapter_id==='QQBot') return`，可以参考[🔗官机专用进退群通知.js](https://gitee.com/wind-trace-typ/wind-js/blob/master/%E5%AE%98%E6%9C%BA%E4%B8%93%E7%94%A8%E8%BF%9B%E9%80%80%E7%BE%A4%E9%80%9A%E7%9F%A5.js)编写进退群插件

- 入群申请事件，`notice.group.request`,可以通过`e.verify_info`查看验证信息，`e.join_request_id`拿到申请id，仍然可以参考[🔗官机专用进退群通知.js](https://gitee.com/wind-trace-typ/wind-js/blob/master/%E5%AE%98%E6%9C%BA%E4%B8%93%E7%94%A8%E8%BF%9B%E9%80%80%E7%BE%A4%E9%80%9A%E7%9F%A5.js)编写入群申请通知

```
async accept() {
    if (this.e.user_id == this.e.self_id || this.e.adapter_id === 'QQBot') return
    /*
        后续处理不变
    */
  }
```

</details>

<details><summary>新增支持引用以及解析用户引用消息</summary>

- 如果需要引用用户消息（当前仅私信可以艾特，且尽量在使用普通消息才引用，目前markdown使用引用后会有bug），可使用`segment.reply(e.msg_idx)`,如果需要引用用户引用的消息可使用`segment.reply(e.ref_msg_idx)`，用户引用的消息内容为e.msg_elements,当前可解析到用户引用的`文字`，`face表情`，`图片`，`语音`，`视频`，`文件`，官机的艾特等详细信息(参考[🔗msg_elements.md](https://github.com/Temmie0125/Yunzai-QQBot-Plugin/blob/fork/msg_elements.md))，当前还无法解析到卡片，ark，转发消息，普通用户艾特等详细信息，如果不想使用segment.reply想直接使用`this.reply(msg,quote)`，可修改`Yunzai/lib/plugins/loader.js`的435-440行的

```
      if (quote && e.message_id) {
        if (Array.isArray(msg)) msg.unshift(segment.reply(e.message_id))
        else msg = [segment.reply(e.message_id), msg]
      }
        ⬇ ⬇ ⬇ （把上面部分的代码修改成下面的代码）
      if (quote) {
        let reply_id
        if (e.adapter_id === 'QQBot' && e.msg_idx) {
          reply_id = e.msg_idx
        } else if (e.message_id) {
          reply_id = e.message_id
        }
        
        if (reply_id) {
          if (Array.isArray(msg)) {
            msg.unshift(segment.reply(reply_id))
          } else {
            msg = [segment.reply(reply_id), msg]
          }
        }
      }
```

</details>

<details><summary>新增C2C流式信息</summary>

- 可在`config/QQBot.yaml`中将`steam`值改成`true`全局开启（发送失败或无法使用流式的消息会自动回退正常发送），也可不全局开启，在需要使用的地方加上`segment.custom('stream')`或`segment.custom('stream',{chunkSize,delay})`这里chunkSize为每次显示的字符数，delay为每次显示的延迟(ms)，如果不填则使用`config/QQBot.yaml`中的默认值，或者在`Yunzai/lib/plugins/loader.js`的435-440行下面添加

```
    if (data.stream) {
        e.stream = true
        e.chunkSize = data.chunkSize || ''
        e.delay = data.delay || ''
      }
```

然后就可以使用`this.reply(msg,quote,{stream,chunkSize,delay})`发送流式消息
</details>

<details><summary>支持自定义图床</summary>

- 可自行在example目录中加入js定义Bot.imageToUrl图片上传函数，返回上传得到的图片url，本插件会如果检测到该函数存在就会优先使用，可直接使用或参考我的[cnb图床.js](https://gitee.com/wind-trace-typ/cnb-image-bed)

</details>

<details><summary>支持自定义markdown模板处理</summary>

- 可自行在example目录中加入js定义Bot.makeMarkdownMsg图片上传函数，返回上传得到的图片url，本插件会如果检测到该函数存在就会优先使用,例:

```
Bot.makeMarkdownMsg = async (data, msg) => {
    //自定义的处理逻辑
    return messages //返回处理好的消息
}
```

</details>

<details><summary>新增C2C输入状态修改</summary>

- 默认有消息传入时会有30s正在输入的显示，一旦用户再次发送或者机器人发送了消息，这个状态会自动打断，如果想主动使用正在输入的状态，可使用`e.sendInputNotify(seconds)`,seconds为显示状态改变的时间，可以不填使用`e.sendInputNotify()`，这样默认改变30s

</details>

<details><summary>修复使用event_id发送文件</summary>

- 原版处理文件时在没有msg_id时直接将`srv_send_msg`设置成`true`，而这样会占用`主动消息频次`，现在除开频道和私信沙箱无主动消息所以会导致如进群、新增好友、回调按钮等事件本可以使用`event_id`回复但这里发送文件、语音、视频、图片会提示参数错误，现已修复，只要有`msg_id`或`event_id`就会先上传再发送`file_info`

</details>

</details>

<details><summary>ws官机支持扫码登录</summary>

- 可以直接发送`#QQBot扫码登录`生成二维码和登录链接，扫码或者点击链接并选择合适的bot登录即可，注意❗❗❗：此登录方法会成功会重置旧的secret，请确定是否需要使用此功能登录，否则请使用`#QQBot设置`登录Bot

- 若启动时无任何bot，则自动获取登录二维码和链接显示在日志中，方便首次登录

</details>

<details><summary>主动获取群成员信息(悲报此接口权限仅开放了一天半就被拿下了，暂时无使用权限)</summary>

- 在插件中，可以通过以下几种方式获取指定用户信息

```
  await e.member.getGroupMemberInfo() //直接获取当前用户的群成员信息
  await e.group.pickMember(user_id).getGroupMemberInfo() //获取当前群指定用户信息
  await e.bot.pickGroup(group_id).pickMember(user_id).getGroupMemberInfo() //获取指定群指定用户信息
  如果需要获取自己bot信息，可以使用
  await e.group.pickMember(e.bot_opneid).getGroupMemberInfo() //获取当前bot信息e.bot_openid为当前bot的openid当在全量群艾特机器人后会自动记录，请在使用前自行确保e.bot_openid存在
  或使用await e.getBotInfo()获取bot信息,仍然需要在记录bot的openid后使用
```

- 本接口返回信息是已经经过处理过的，并非官方返回的原始结构，大致结构如下：

```
{
  "openid": "用户openid",
  "unionid": "用户unionid",
  "avatar": "用户头像",
  "card": "用户昵称",
  "nickname": "用户昵称",
  "join_time": 入群时间戳,
  "role": "当前用户在群中身份，owner/admin/member对应群主/管理员/群员",
  "bot": 是否bot
}
```

</details>

<details><summary>新增接口</summary>

- 群信息接口，可通过以下方式获取群信息`e.group.getGroupInfo()`、`e.bot.pickGroup(group_id).getGroupInfo()`

- 群bot状态接口，可通过以下方式获取群bot状态`e.group.getBotStatus(force)`、`e.bot.pickGroup(group_id).getBotStatus(force)`,这里force指是否强制通过api刷新，如果不填自动从gml中获取；响应包含 `admin_permissions`（机器人管理员权限项及群主授权状态）与 `permissions` 映射

- 群公告列表接口`e.group.getGroupAnnounces(cursor,limit)`（单页原始响应 `{announces,next_cursor}`）、`e.group.getGroupAnnounceList(limit)` / `e.group.getNotice(limit)`（自动翻页全部公告）；群信息接口新增 `owner_openid`、`owner_union_openid`

- 群成员信息接口，可通过以下方式获取群成员信息`e.member.getGroupMemberInfo()`、`e.group.pickMember(user_id).getGroupMemberInfo()`、`e.bot.pickGroup(group_id).pickMember(user_id).getGroupMemberInfo()`

- 群成员列表接口，可通过以下方式获取群成员列表`e.group.getGroupMemberList()`、`e.bot.pickGroup(group_id).getGroupMemberList()`

- 群内禁言接口，可通过以下方式对指定群成员禁言`e.member.muteGroupMember(seconds)`、`e.group.muteGroupMember(user_id,seconds)`、`e.bot.pickGroup(group_id).muteGroupMember(user_id,seconds)`或者兼容野鸡的禁言方式`e.member.muteMember(seconds)`、`e.group.muteMember(user_id,seconds)`、`e.bot.pickGroup(group_id).muteMember(user_id,seconds)`这里的seconds为禁言时间，可不填，不填则为默认禁言120s

- 群内解除禁言接口，可通过以下方式对指定群成员禁言`e.group.unmuteGroupMember(user_id)`、`e.bot.pickGroup(group_id).unmuteGroupMember(user_id)`或者兼容野鸡的禁言方式`e.group.unmuteMember(user_id)`、`e.bot.pickGroup(group_id).unmuteMember(user_id)`这里的seconds为禁言时间，可不填，不填则为默认禁言120s

- 群内批量禁言接口，可通过以下方式对指定群成员禁言`e.group.muteGroupMembers(user_id_list,seconds)`、`e.bot.pickGroup(group_id).muteGroupMembers(user_id_list,seconds)`这里的user_id_list为禁言用户id数组，seconds为禁言时间，seconds可不填，不填则为默认禁言120s

- 群内批量解除禁言接口，可通过以下方式对指定群成员解除禁言`e.group.unmuteGroupMembers(user_id)`、`e.bot.pickGroup(group_id).unmuteGroupMembers(user_id)`这里的user_id_list为禁言用户id数组，seconds为禁言时间，可不填，不填则为默认禁言120s

- 获取入群申请列表接口，可通过以下方式获取入群申请列表`e.group.getGroupRequestList()`、`e.bot.pickGroup(group_id).getGroupRequestList()`，返回的数据结构如下：

```
 [
  {
    "join_request_id": "xxxx",
    "risk_tips": "",
    "union_openid": "xxxx",
    "member_openid": "xxx",
    "username": "xxx",
    "apply_at": "2026-08-11T00:06:29+08:00",
    "apply_source": "self_apply",
    "invited_by": "",
    "bot": false,
    "verify_info": {
      "method": "admin_review_qa",
      "verify_message": "",
      "review_qa_list": [
        {
          "question": "xxx",
          "answer": "xxx"
        }
      ]
    }
  }
]
```

- 同意入群申请接口，可通过以下方式同意入群申请`e.group.approveGroupRequest(userid, join_request_id)`、`e.bot.pickGroup(group_id).approveGroupRequest(userid, join_request_id)`

- 拒绝入群申请接口，可通过以下方式拒绝入群申请`e.group.declineRequest(userid, join_request_id)`、`e.bot.pickGroup(group_id).declineRequest(userid, join_request_id)`

- 获取群禁言状态接口，可以通过以下方式获取群禁言状态`e.group.getGroupMuteState()`、`e.bot.pickGroup(group_id).getGroupMuteState()`,返回的数据结构如下：

- QQBot自定义菜单、列表相关接口，具体接口参考[menuPanel.js](https://gitee.com/wind-trace-typ/Yunzai/blob/master/lib/plugins/menuPanel.js)，可以使用[QQBot-Web-Adapter](https://github.com/Temmie0125/QQBot-Web-Adapter)来实现可视化的自定义菜单和列表

```
{
  global_rule: { mode: 'none', schedule_rules: [], recurring_rules: [] },
  members: [
    {
      member_openid: 'xxx',
      mute_expire_at: '2026-08-11T01:14:29+08:00',
      username: 'xxx',
      union_openid: 'xxx'
    }
  ]
}
```

- 踢出群成员接口`e.group.kickGroupMember(user_ids)`、`e.bot.pickGroup(group_id).kickGroupMember(user_ids)`,这里的user_ids为用户openid数组，如果单用户也可以直接传openid，会自动转换成数组。

- 获取群黑名单接口``e.group.getGroupMemberBlackList()`、`e.bot.pickGroup(group_id).getGroupMemberBlackList()`

- 添加群黑名单接口`e.group.addGroupMemberBlackList(user_ids)`、`e.bot.pickGroup(group_id).addGroupMemberBlackList(user_ids)`,这里的user_ids为用户openid数组，如果单用户也可以直接传openid，会自动转换成数组。

- 移除群黑名单接口`e.group.delGroupMemberBlackList(user_ids)`、`e.bot.pickGroup(group_id).delGroupMemberBlackList(user_ids)`,这里的user_ids为用户openid数组，如果单用户也可以直接传openid，会自动转换成数组。

- 素材管理接口`e.bot.sdk.uploadMediaImage(file,filename)`、`e.bot.sdk.getMediaImages()`、`e.bot.sdk.deleteMediaImage(media_id)`, 上传、列表、删除素材

- 群列表接口`e.bot.getGroupList()`和`e.bot.getGroupArray()`分别返回group_id数组和group对象数组

- 用户列表接口`e.bot.getFriendList()`和`e.bot.getFriendArray()`分别返回user_id数组和user对象数组

</details>

<details><summary>发送msg_type=8的卡片</summary>

- 在插件中可以使用以下方式发送msg_type=8的卡片

```
segment.custom('card',{
  description:'xxx',
  pic_url: 'xxx',
  title: 'xxx',
  url: 'xxx'
})
或者
segment.card({
  description:'xxx',
  pic_url: 'xxx',
  title: 'xxx',
  url: 'xxx'
})
```

- 用户信息接口`e.friend.getInfo(force)`force类型为Boolean，如果为true则强制通过api刷新并记录进fl，否则从gml中获取，默认不填为false

</details>

<details><summary>支持QQBot api自由切换</summary>

- 目前QQBot支持两个api使用新api:`https://api.bot.qq.com`和旧api:`https://api.sgroup.qq.com`，可使用`#QQBot切换api`并根据提示切换使用的api，当然这两个api仅在非沙箱环境下可用，沙箱环境下只使用旧api`https://sandbox.api.sgroup.qq.com`

</details>

<details><summary>气泡按钮</summary>

- 在插件中可以使用以下方式发送气泡按钮,
- 按钮写法参考[🔗按钮写法.md](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin/blob/main/按钮写法.md),其中将segment.button改为调用segment.buble即可，其他写法基本相同。
- 注意：气泡按钮只显示三个，所以写多了没用，适配器会自动取前三个可用的按钮生成

```
segment.buble()
```

</details>

<details><summary>私信召回消息</summary>

- 在插件中可以使用将`e.is_wakeup`设置为`true`来发送私信召回消息

</details>

<details><summary>qqbot素材管理（官方图床）</summary>

- 可以在插件中使用`e.bot.sdk.uploadMediaImage(file,filename)`来上传图片，返回的url可直接插入本bot的markdown中使用
- 可以使用`e.bot.sdk.getMediaImages()`来获取素材列表
- 可以使用`e.bot.sdk.deleteMediaImage(image_id)`来删除素材(image_id可以从列表或者上传接口返回中获取)
- 注意❗❗❗：
  - 返回的url为qqbot-media专属链接，仅上传bot可使用，要想公网访问或者在其他bot中使用，请使用返回的preview_url（目前无压缩），支持外网访问，但是只短时效
  - 目前只支持以下格式图片`png / jpeg / gif / webp`
  - 单图限制10MB以内
  - 最后一次使用起90天未使用则自动失效
  - 单机器人100张上限（可通过删除接口释放），有点鸡肋，看着用吧

</details>

<details><summary>额外的segment构造器支持</summary>

- segment.card(data) 可以用于构造msg_type=8的卡片

- segment.small() 可以用于小按钮

- segment.buble(data) 可以用于气泡按钮构造，data结构参考按钮

- segment.inlinecmd(text,input,enter,reply) 用于构造mqqapi文本按钮

- segment.qqbotcmd(text,input,enter,reply) 用于构造qqbot-cmd文本按钮

- segment.link(text,link) 用于构造跳转链接文本按钮

- segment.ark(template_id, data) 发送ark模板消息，写法参考[ark写法参考.md](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin/blob/main/ark写法参考.md)

- segment.ark23(data)、segment.ark24(data)、segment.ark37(data) 发送ark模板消息，写法参考[ark写法参考.md](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin/blob/main/ark写法参考.md)

- segment.action_button(data), 用于构造附带消息反馈的消息（必须附带非空的消息）。data有以下几个参数
  - callback_data: String 回调信息
  - feedback: Boolean 是否显示点赞或点踩
  - tts: Boolean tts语音播放按钮
  - re_generate: Boolean 是否显示刷新消息按钮
  - stop_generate: Boolean 停止生成按钮

- segment.stream(data), 用于发送流式消息，data有以下几个参数
  - chunkSize: Number 分片数量，默认2
  - delay: Number 分片延迟，默认100

- segment.face(id), 用于发送qq表情包，id为表情包id，可在[🔗qq表情包](https://cnb.cool/windtrace/wind-img/-/tree/main/emoji)中查看，普通消息使用控制字符,手机端可自动解析，md消息使用图片+scheme，直接看为静态图片，点击会跳转cnb的动态webp图

</details>

<details><summary>报错统计</summary>

- 借助webadapter可以查看最近报错统计以及报错类型统计，前提需到Yunzai/config/QQBot.yaml中将`recordSendErrors`设置为`true`(可在webadapter中设置)，默认为false不记录。

- 最近报错可展示最近报错的详细信息、内容、时间等，报错类型统计可展示报错类型触发次数排序

- 此统计仅统计sendMsg过程中从开放平台api返回的报错，其他如插件报错、消息解析报错等不统计

- 发送`#最近报错`和`#报错排行`可分别查看最近报错和报错类型排行

- 发送`#清空报错`（仅主人）或在webadapter「报错统计」页点击顶部红色的「清空」按钮并确认，可一键清空所有报错数据：Redis 中的报错记录、报错类型统计、附件索引与文件路径映射，以及`data/errFile`下全部落盘的报错附件文件，操作不可恢复

- 报错数据仅存于 Redis 与`data/errFile`，不写入 SQLite；框架自身的`logs/error.log`不属于本功能，不会被清空

</details>

<details><summary>合并转发发送方式控制</summary>

- 合并转发消息可以选择三种发送方式`split=逐条拆发（默认）`、`merge=合并为一条消息，条目间用分割线隔开`、`image=渲染为一张图片发送`、`url=伪造合并转发页面并发送链接`、`card=伪造合并转发页面并发送跳转卡片`,可到Yunzai/config/QQBot.yaml中将`recordSendErrors`转为对应的值即可(可在webadapter中快捷设置),想要使用url和card模式需要确保自己服务器足够安全（url来自于TRSS-Yunzai自带的http(s)服务器，可以于Yunzai/config/config/server.yaml自行设置）

</details>

<details><summary>被动回复事件池</summary>

- 官方被动消息规则：携带msg_id/event_id的回复为被动消息，有效期60分钟，每条消息最多回复5次（机器人开发者兼任目标群群主/管理员时为50次），同一消息多次回复需使用不同msg_seq（适配器已随机化）

- 适配器为每个群/好友维护最近5条消息的被动锚点事件池：定时任务、直播推送等`Bot.pickGroup().sendMsg()`类不经过消息事件的发送，会自动携带池内最新可用锚点作为被动凭证发送（不占用主动消息额度），沉默一小时内的群均可命中

- 每条锚点按被动回复成功次数计数，额度耗尽（304103/40034005/40034026）时自动轮换池内其它锚点续发；池内无可用锚点时去除凭证降级为主动消息发送

- 可到Yunzai/config/QQBot.yaml中将`passiveReplyLimit`（默认5）调大：若机器人开发者账号在常用群具有群主/管理员身份，可设为50吃满单条消息被动额度

</details>

<details><summary>群状态与权限事件</summary>

- 官方文档新增的 4 类群事件已适配下发，事件体字段与官方原始字段保持一致（openid 已按前缀配置转换 user_id/operator_id）：
  - `notice.group.admin`（`GROUP_MEMBER_ROLE_CHANGE`）：机器人群内角色变更，`e.set` 是否设为管理员、`e.member_role`、`e.previous_member_role`、`e.admin_permissions`；机器人自身事件 `e.user_id` 为 Bot QQ（对齐 OneBot/Yunzai 约定）
  - `notice.group.permission`（`GROUP_BOT_PERMISSION_CHANGE`）：管理员权限项变更，`e.changes` 原始变更列表、`e.admin_permissions` 增量合并后的完整权限快照、`e.permissions` 映射
  - `notice.group.proactive_msg`（`GROUP_BOT_PROACTIVE_MSG_CHANGE`）：主动消息开关变更，`e.allow_proactive_msg`、`e.previous_allow_proactive_msg`
  - `notice.group.recv_scope`（`GROUP_BOT_RECV_SCOPE_CHANGE`）：接收消息范围变更，`e.recv_msg_setting`、`e.previous_recv_msg_setting`
- 事件同时会更新 `botRoleCache` 与 `gml` 中机器人自身条目（角色/权限/开关），群管命令的 `is_admin` / `is_owner` 判定即时生效
- 均挂在群事件 Intent（`GROUP_AT_MESSAGE_CREATE` 所在的 `GROUP_AND_C2C_EVENT` 位）下，无需额外配置 Intent

</details>

<details><summary>频道帖子事件订阅</summary>

- 如果需要订阅频道帖子事件，可打开`Yunzai/config/QQBot.yaml`中将`token`中对应bot的`forum`设置为`true`
- 当前可接收帖子事件包括`创建帖子`、`更新帖子`、`删除帖子`、`创建评论`、`删除评论`、`创建回复`、`删除回复`
- 帖子相关事件详情可自行通过`e.thread_info`获取
- 评论相关事件详情可自行通过`e.post_info`获取
- 回复相关事件详情可自行通过`e.reply_info`获取
- 目前仅能接收到文本内容，图片、表情、语音等拿到事件详情中皆为空对象

</details>

## 其他

- 当前可以配合[🔗qqbot-web-adapter插件](https://github.com/Temmie0125/QQBot-Web-Adapter)直接在网页端进行编辑设置以及添加新bot,具体参考下图
![alt text](./webadapter/qrlogin.png)
![alt text](./webadapter/webadapter.png)

## 上游与反馈

- 本 Fork 的问题请直接提 [issue](https://github.com/Temmie0125/Yunzai-QQBot-Plugin/issues) 反馈
- 上游原版仓库：[wind-trace-typ/Yunzai-QQBot-Plugin](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin)，上游问题可通过[🔗内部交流群 1095352740](https://qm.qq.com/q/JxYAlbKRGy)或邮箱459521475@qq.com反馈
