<div align="center">

# TRSS-Yunzai QQBot Plugin

TRSS-Yunzai QQBot 适配器 插件(自用修改版)

[🔗内部交流群 1095352740](https://qm.qq.com/q/JxYAlbKRGy)

</div>

## 安装教程

1. 准备：[TRSS-Yunzai](../../../Yunzai)
2. 在yunzai根目录使用

```
git clone https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin.git ./plugins/QQBot-Plugin
```

若是不想登录gitee，可选gitcode源

```
git clone https://gitcode.com/wind-trace/Yunzai-QQBot-Plugin.git ./plugins/QQBot-Plugin
```


3. 打开：[QQ 开放平台](https://q.qq.com) 创建 Bot：  
① 创建机器人  
② 开发设置 → 得到 `机器人QQ号`、`AppID`、`Token`、`AppSecret`  
4. 输入：`#QQBot设置` 并按照提示输入对应配置

## 插件组合推荐（重要❗）

- 图床插件（最推荐）: [ImageBed-Plugin](https://gitee.com/wind-trace-typ/ImageBed-Plugin),可以自动将图片上传到图床并返回链接，并且图床众多，可自行选择速度最快的。强烈建议都安装此插件，对于有公网IP的服务器来说直接用本地的文件服务器有安全风险，而且服务器带宽不够容易裂图，没有公网的家里云或其他服务器用此图床无需额外操作即可发送md图片，并且对于腾讯云服务器，可通过内网上传速度超快不受服务器带宽控制。

- WebUI: [QQBot-Web-Adapter插件](https://gitee.com/wind-trace-typ/QQBot-Web-Adapter),此插件可以直接查看官机的聊天记录，并且可以直接在web端发送各种类型消息。此外可以通过web直接对适配器、图床等插件进行各种设置操作，非常方便。如果有自己插件也可以阅读页面编写文档快速构建出属于自己的页面。

- 群管插件: [QQBot-GroupAdmin-Plugin](https://gitee.com/wind-trace-typ/QQBot-GroupAdmin-Plugin),此插件为QQBot专属的群管插件，支持禁言、解禁、入群请求审核、踢人、消息撤回、入群验证以及群友入群退群通知、入群申请通知、机器人入群通知、机器人退群转发等功能

- 按钮替换与文本插入插件（不会改插件的开发者建议使用）: [replaceButton-plugin](https://gitee.com/wind-trace-typ/replaceButton-plugin),此插件主要用于替换按钮、插入文本等功能，并且支持自动将miao插件的按钮里用户的uid去掉，然后可以自行选择插件对应正则并匹配对应正则给对应消息替换按钮为自己设置的按钮，或者在消息开头、结尾插入文字，以及可以匹配消息中包含的文字并替换为自己设置的文本。建议配合[QQBot-Web-Adapter插件](https://gitee.com/wind-trace-typ/QQBot-Web-Adapter)使用，可视化设置


## 新增bot

1. 输入：`#QQBot设置`

2. 根据bot提示发送appid、secret、webhook模式、公私域模式、是否订阅群事件即可

3. 注意：webhook模式需要启用公网 HTTPS(在Yunzai/config/config/server.yaml中将https设置好并且ssl证书配置好即可)，开放平台添加 url/QQBot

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
- `#最近报错`、`#报错排行` 可以查看最近报错和报错类型排行

## 与原版区别

<details><summary>markdown处理默认处理方式改变</summary>

- QQ群与私信默认使用原生markdown发送，如果发送失败会先尝试再发送一遍，如果再次失败会根据是否设置了模板然后用模板或者普通消息再次发送一遍，如果还是失败则会使用普通消息发送最后一次。

- 频道与频道私信根据设置MD内容选择，如果设置的raw，频道会使用原生(有原生md权限才可以发送)，如果是模板id则使用模板，没有设置则会使用普通消息发送，如果失败了后续重试步骤如QQ群

- 单独控制每个号的模板，以免申请模板不同导致无法一起使用

- 如果某条消息需要使用普通消息发送，可在reply前将`e.legacy`设置为`true`，然后再发送

- 可自行在example目录中加入js定义Bot.makeMarkdownMsg的markdown模板构造函数，返回构造好的消息体，本插件会如果检测到该函数存在就会优先使用,例:

```
Bot.makeMarkdownMsg = async (data, msg) => {
    //自定义的处理逻辑
    return messages //返回处理好的消息
}
```

</details>

<details><summary>新增原生按钮控制</summary>

- 根据设置自动判断是否使用按钮，若是无原生按钮权限，则自动将原本的按钮转换成对应的蓝字，写法与原生按钮完全相同
- 按钮写法参考[🔗按钮写法.md](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin/blob/main/按钮写法.md)

</details>

<details><summary>新增字段</summary>

- e.platform，私信/群聊/临时会话/频道私信/频道/频道临时会话分别为`QQ-private`、`QQ-group`、`QQ-group-member`、`guild-private`、`guild-channel`、`guild-channel-member`
- 新增e.nickname与e.avatar,现官机已开放用户昵称获取，此外原版插件头像链接获取麻烦我直接加上e.avatar
- e.reply_user，用户引用对象信息，含有以下属性`{bot:boolean {true|false}`是否bot,`username:string}`引用用户昵称
- e.mentions,用户艾特的对象信息，`[object,object]`,每个对象含有以下几种属性`bot:boolean`是否bot，`id:string`、`member_openid:string`用户openid、`scope:string {'single'|'all'}`一般艾特单个用户为single，艾特全体为all，`username:string`用户昵称
- e.at,艾特的对象的openid，一般取最后一个非bot用户的openid，如果全是bot则取最后一个bot的openid
- e.message中，根据payload中得到的mentions填入艾特对象，`type:string`这里为at，`user_id:string`艾特对象的openid，`username:string`艾特对象昵称，`bot:boolean {true|false}`是否bot，`qq:string`本适配器的用户id即e.self_id+':'+e.openid
- e.extKv,内部是一个key-value对象，可用于存储message_scene.ext中的kv值

</details>

<details><summary>链接处理更改</summary>

- 不再将链接转换成二维码，目前`直接发送`或`<链接>`的方式发送可以无白名单检测可以随便发送，`[🔗](链接)`的方式发送可以发送域名为qun.qq.com的链接

</details>

<details><summary>新增文件发送功能</summary>

- 使用方法this.reply(segment.file(file,filename))，此功能需额外修改qq-group-bot依赖(❗现改为@windtrace/qq-group-bot,无需手动修改)，修改参考[🔗依赖改动.md](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin/blob/main/%E4%BE%9D%E8%B5%96%E6%94%B9%E5%8A%A8.md)

- 原版处理文件时在没有msg_id时直接将`srv_send_msg`设置成`true`，而这样会占用`主动消息频次`，现在除开频道和私信沙箱无主动消息所以会导致如进群、新增好友、回调按钮等事件本可以使用`event_id`回复但这里发送文件、语音、视频、图片会提示参数错误，现已修复，只要有`msg_id`或`event_id`就会先上传再发送`file_info`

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

- 新增以下事件sub_type: 消息反馈`feedback`、清空会话`clearsession`、进入或退出故事集`inoutstory`、切换模型`switchmodal`、用户授权`userauthorize`、群授权`groupauthorize`、群授权状态变更`groupauthorizestatus`，插件中event设置为`notice.{notice_type}.{sub_type}`即可接收这些事件，部分事件可调用e.reply回复，以消息反馈事件为例：

```
export class feedback extends plugin {
    constructor() {
        super({
            name: "feedback",
            dsc: "feedback",
            event: "notice.private.feedback"
        });
    }
    async accept(){
        /*
            后续处理
        */
    }
}
```

</details>

<details><summary>新增支持引用以及解析用户引用消息</summary>

- 当前可通过`e.getReply()`获取当前消息引用的消息（如果开启消息存储，那么可以得到完整的消息内容及结构，不开启也可以得到消息基础内容）

- 如果需要引用用户消息（当前仅私信可以艾特，且尽量在使用普通消息才引用，目前markdown使用引用后会有bug），可使用`segment.reply(e.msg_idx)`,如果需要引用用户引用的消息可使用`segment.reply(e.ref_msg_idx)`，用户引用的消息内容为e.msg_elements,当前可解析到用户引用的`文字`，`face表情`，`图片`，`语音`，`视频`，`文件`，官机的艾特等详细信息(参考[🔗msg_elements.md](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin/blob/main/msg_elements.md))，当前还无法解析到卡片，ark，转发消息，普通用户艾特等详细信息，如果不想使用segment.reply想直接使用`this.reply(msg,quote)`，可修改`Yunzai/lib/plugins/loader.js`的435-440行的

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

- 可在`config/QQBot.yaml`中将`steam`值改成`true`全局开启（发送失败或无法使用流式的消息会自动回退正常发送），也可不全局开启，在需要使用的地方加上`segment.stream()`或`segment.stream({chunkSize,delay})`这里chunkSize为每次显示的字符数，delay为每次显示的延迟(ms)，如果不填则使用`config/QQBot.yaml`中的默认值，或者在`Yunzai/lib/plugins/loader.js`的435-440行下面添加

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

- 可自行在example目录中加入js定义Bot.imageToUrl图片上传函数，返回上传得到的图片url，本插件会如果检测到该函数存在就会优先使用，可直接使用或参考我的[ImageBed-Plugin](https://gitee.com/wind-trace-typ/ImageBed-Plugin)

</details>

</details>

<details><summary>ws官机支持扫码登录</summary>

- 可以直接发送`#QQBot扫码登录`生成二维码和登录链接，扫码或者点击链接并选择合适的bot登录即可，注意❗❗❗：此登录方法会成功会重置旧的secret，请确定是否需要使用此功能登录，否则请使用`#QQBot设置`登录Bot

- 若启动时无任何bot，则自动获取登录二维码和链接显示在日志中，方便首次登录

</details>

<details><summary>新增接口</summary>

- 输入状态修改接口，可通过以下方式修改输入状态`e.sendInputNotify(seconds)`,seconds为显示状态改变的时间，可以不填使用`e.sendInputNotify()`，这样默认改变30s，默认有消息传入时会有30s正在输入的显示，一旦用户再次发送或者机器人发送了消息，这个状态会自动打断，如果想主动使用正在输入的状态

- 获取机器人分享链接（带回调数据）,`e.bot.getGenerateUrl(callback_data)`,callback_data类型为string(32)，会在机器人新增好友时传入，参考使用[🔗分享链接.js](https://gitee.com/wind-trace-typ/wind-js/blob/master/%E5%88%86%E4%BA%AB%E9%93%BE%E6%8E%A5.js)

- 群信息接口，可通过以下方式获取群信息`e.group.getGroupInfo()`、`e.bot.pickGroup(group_id).getGroupInfo()`

- 群bot状态接口，可通过以下方式获取群bot状态`e.group.getGroupBotInfo(force)`、`e.bot.pickGroup(group_id).getGroupBotInfo(force)`,这里force指是否强制通过api刷新，如果不填自动从gml中获取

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

- QQBot自定义菜单、列表相关接口，具体接口参考[menuPanel.js](https://gitee.com/wind-trace-typ/Yunzai/blob/master/lib/plugins/menuPanel.js)，可以使用[QQBot-Web-Adapter](https://gitee.com/wind-trace-typ/QQBot-Web-Adapter)来实现可视化的自定义菜单和列表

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

- 获取群黑名单接口`e.group.getGroupMemberBlackList()`、`e.bot.pickGroup(group_id).getGroupMemberBlackList()`

- 添加群黑名单接口`e.group.addGroupMemberBlackList(user_ids)`、`e.bot.pickGroup(group_id).addGroupMemberBlackList(user_ids)`,这里的user_ids为用户openid数组，如果单用户也可以直接传openid，会自动转换成数组。

- 移除群黑名单接口`e.group.delGroupMemberBlackList(user_ids)`、`e.bot.pickGroup(group_id).delGroupMemberBlackList(user_ids)`,这里的user_ids为用户openid数组，如果单用户也可以直接传openid，会自动转换成数组。

- 素材管理接口`e.bot.sdk.uploadMediaImage(file,filename)`、`e.bot.sdk.getMediaImages()`、`e.bot.sdk.deleteMediaImage(media_id)`, 上传、列表、删除素材

- 群列表接口`e.bot.getGroupList()`和`e.bot.getGroupArray()`分别返回group_id数组和group对象数组

- 用户列表接口`e.bot.getFriendList()`和`e.bot.getFriendArray()`分别返回user_id数组和user对象数组

- 引用消息内容获取`e.getReply()`获取当前消息引用的消息（如果开启消息存储，那么可以得到完整的消息内容及结构，不开启也可以得到消息基础内容）

- 用户信息接口`e.friend.getInfo(force)`force类型为Boolean，如果为true则强制通过api刷新并记录进fl，否则从gml中获取，默认不填为false

- 通过群消息的`message_id`向用户推送私聊消息,可在插件中使用`e.member.sendMsg(msg,message_id)`或`e.replyPrivate(msg)`发送私信，前提是该用户已添加机器人

- 添加/移除id前缀，可通过`e.bot.addPerfix(id)`、`Bot[botqq].addPerfix(id)`添加前缀，通过`e.bot.removePerfix(id)`、`Bot[botqq].removePerfix(id)`移除前缀

</details>

<details><summary>支持QQBot api自由切换</summary>

- 目前QQBot支持两个api使用新api:`https://api.bot.qq.com`和旧api:`https://api.sgroup.qq.com`，可使用`#QQBot切换api`并根据提示切换使用的api，当然这两个api仅在非沙箱环境下可用，沙箱环境下只使用旧api`https://sandbox.api.sgroup.qq.com`

</details>

<details><summary>私信召回消息、头像隐藏</summary>

- 在插件中可以使用将`e.is_wakeup`设置为`true`来发送私信召回消息

- 私信中如果已经将`设置->机器人管理->私聊显示机器人头像`选项`开启`（如果关闭则后续控制无用），则可以在发送消息前将`e.hideAvatar`置为`true`再发送，此时发送的消息会隐藏机器人头像。（仅markdown消息可生效）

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

- segment.card(data) 可以用于构造msg_type=8的卡片，data有以下参数
  - description: String 卡片描述 必填
  - pic_url: String 卡片图片url 必填
  - title: String 卡片标题 必填
  - url: String 卡片跳转链接 必填

- segment.small() 可以用于小按钮，消息中携带后会使得本条消息携带的按钮变成小按钮

- segment.buble(data) 可以用于气泡按钮构造，data结构参考按钮，注意气泡按钮仅展示前三个，而且会被新消息刷掉，写法参考[🔗按钮写法.md](https://gitee.com/wind-trace-typ/Yunzai-QQBot-Plugin/blob/main/按钮写法.md),其中将segment.button改为调用segment.buble即可，其他写法基本相同。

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

</details>

<details><summary>报错统计</summary>

- 借助webadapter可以查看最近报错统计以及报错类型统计，前提需到Yunzai/config/QQBot.yaml中将`recordSendErrors`设置为`true`(可在webadapter中设置)，默认为false不记录。

- 最近报错可展示最近报错的详细信息、内容、时间等，报错类型统计可展示报错类型触发次数排序

- 此统计仅统计sendMsg过程中从开放平台api返回的报错，其他如插件报错、消息解析报错等不统计

- 发送`#最近报错`和`#报错排行`可分别查看最近报错和报错类型排行

</details>

<details><summary>合并转发发送方式控制</summary>

- 合并转发消息可以选择三种发送方式`split=逐条拆发（默认）`、`merge=合并为一条消息，条目间用分割线隔开`、`image=渲染为一张图片发送`、`url=伪造合并转发页面并发送链接`、`card=伪造合并转发页面并发送跳转卡片`,可到Yunzai/config/QQBot.yaml中将`recordSendErrors`转为对应的值即可(可在webadapter中快捷设置),想要使用url和card模式需要确保自己服务器足够安全（url来自于TRSS-Yunzai自带的http(s)服务器，可以于Yunzai/config/config/server.yaml自行设置）

</details>

<details><summary>user_id\group_id前缀设置</summary>

- 可自行在`Yunzai/config/QQBot.yaml`中设置`perfix`和`sep`（可在webadapter中快捷设置），具体效果如下

- perfix: 前缀，默认`botqq`,可选择设置`botqq`、`appid`、`none`
  - none: 不设置前缀，且不添加sep分隔符
  - botqq: 设置botqq前缀
  - appid: 设置appid前缀

- sep: 分隔符，默认`:`

- 具体效果为`前缀+分隔符+ID`,若前缀为`none`则直接使用`ID`

</details>

## 其他

- 当前可以配合[🔗qqbot-web-adapter插件](https://gitee.com/wind-trace-typ/QQBot-Web-Adapter)直接在网页端进行编辑设置以及添加新bot,具体参考下图
![alt text](./webadapter/qrlogin.png)
![alt text](./webadapter/webadapter.png)

## 问题反馈

- [🔗内部交流群 1095352740](https://qm.qq.com/q/JxYAlbKRGy)反馈
- 邮箱459521475@qq.com反馈
- 直接提issue反馈(可能不会及时看到)
