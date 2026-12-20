# GitTune

> 把 SPlayer-Next 的播放状态同步到 GitHub 自定义状态。

![GitTune](https://img.shields.io/badge/插件-GitTune-blue) `SPlayer-Next 插件`

## 项目简介

GitTune 监听 SPlayer-Next 播放事件，并通过 GitHub GraphQL 的 `changeUserStatus` mutation 更新 GitHub 自定义状态。

- 自定义状态模板，支持 `{title}`、`{artist}`、`{album}`、`{state}`、`{by}` 占位符。
- 可选状态 emoji（支持单个 emoji 或 `:shortcode:`）。
- 自定义到期时间：默认 5 分钟，设置范围 0–90 分钟；大于 0 时发送 `expiresAt`，并在播放期间自动续期，到期由 GitHub 处理。
- 暂停策略：暂停时保留状态，或清除状态。
- 文本、播放状态、图标、时长或 Token 未变化时跳过重复请求；瞬时失败会带超时和退避地有限重试，状态级失败按 30 秒起、指数增至 5 分钟上限退避重试（该 5 分钟上限仅适用于本地计算的退避；GitHub 返回的有效 `Retry-After` 等待最长可至 1 小时），最终失败只记录日志，不影响播放；宿主级永久错误（权限拒绝、URL 白名单、宿主未就绪、被取消）不重试。

## 安装

此插件使用 `@apiLevel 2`，需要支持设置声明、播放事件订阅和设置变更监听的 SPlayer-Next 版本。

1. 在 SPlayer-Next 中打开 **设置 → 插件管理 → 本地导入**。
2. 选择 `GitTune.js`。
3. 在插件卡片设置中粘贴 GitHub Token。
4. 开始播放歌曲。

也可以通过 raw 脚本地址导入，或在插件市场收录后安装。

## GitHub Token

GitTune 调用 `changeUserStatus`。GitHub GraphQL 认证文档说明，所需 scope 或 permission 取决于请求的操作；mutation 参考没有为本插件指定一个固定 token scope。如果 GitHub 返回鉴权或权限错误，请按响应中的 scope/permission 信息调整，并只授予完成操作所需的最小权限。

- [GraphQL Personal Access Token 认证说明](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql#authenticating-with-a-personal-access-token)
- [GitHub GraphQL `changeUserStatus` mutation](https://docs.github.com/en/graphql/reference/users#mutation-changeuserstatus)

Token 以明文保存在 SPlayer-Next 插件设置中（`app-data/plugins/`，不加密）。不要使用含有不必要仓库权限的 token；不再使用时请在 GitHub 中撤销。

## 隐私说明

- 同步的歌曲标题、歌手、专辑和播放状态会显示在你的 GitHub 个人状态中，对能看到你 GitHub 资料的访问者可见；请不要在模板中放入不愿公开的信息。
- GitHub Token 仅保存在 SPlayer-Next 插件设置（明文）和当前插件进程内存中；GitTune 不会把它发送到 GitHub 以外的地址，也不会写入日志。
- 每次实际写入尝试发出前都会重新读取当前 GitHub 状态的可见范围（公开 / 仅组织）与 Busy 标记，并在该次写入时保留；如果读取失败，会跳过本次写入、不发送 mutation，不用历史范围替代，避免把「仅组织可见」的状态静默改为公开。读取失败时由状态级退避处理：只有可重试错误（超时、网络错误、HTTP 408/5xx、限流）会稍后自动重试；非限流 403 等确定性错误只记录日志、不会自动重试，需要检查 token 权限。每次真正发送状态 mutation 前（包括可见范围查询返回后、失败退避重试前）都会再次确认同步仍启用、Token 与同步代次未变；关闭同步或更换账号后，不会再用旧 Token 发送歌曲信息。只有成功确认当前无状态（`status: null`，如刚清除自身状态后）时，才会回退到同 Token 最后一次读到的非空可见性快照；若从未读到过非空状态（如刚进程重启后）则回落为公开，这是 GitHub 的默认可见范围。
- 清除前会读取当前 GitHub 状态，确认仍与插件写入的内容一致才清除；归属比对包括 message、emoji、`expiresAt`、可见组织与 Busy 标记，若用户已手动修改状态（哪怕只改了 Busy 标记或可见组织），插件会保留该状态并停止追踪，同时比对已确认写入与全部仍有效的挂起写入。若一次写入因超时/网络错误结果不确定（服务端可能已提交），插件会按每次实际发出的尝试逐条保留挂起写入记录（后续成功写入也不会丢弃这些尚未落定的记录），在随后停止、切换 Token 或后台清理时同样经归属校验后补偿清除；清除查询暂时读不到状态但仍有较新的挂起写入时，会在确认窗口内稍后重新确认，不会立即丢弃跟踪。每次清除尝试只发送一次 mutation，可重试失败会重新读取远端状态并再次校验归属。
- GitTune 不收集遥测；除调用 GitHub GraphQL API 外不发起网络请求。
- 持续时间为 0 时不会设置 `expiresAt`，状态可能一直保留，直到被下一次同步或手动操作覆盖。仅在插件记账范围内，duration 为 0 的已应用状态追踪 30 分钟；跟踪窗口过期后，暂停/停止不再据此清除（插件不会误清用户之后手动设置的状态）。

## 配置项

| 设置项                            | 类型 | 默认值                         | 说明                                                                                                                              |
| --------------------------------- | ---- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| **启用同步** (`enabled`)          | 开关 | `true`                         | 关闭后停止同步，并尝试清除本进程已知 Token 对应账号的状态。                                                                       |
| **GitHub Token** (`githubToken`)  | 文本 | 空                             | Personal Access Token。                                                                                                           |
| **状态内容模板** (`template`)     | 文本 | `Listening {title} - {artist}` | 留空时使用默认模板。                                                                                                              |
| **状态图标** (`statusEmoji`)      | 文本 | 空                             | 显示在状态文字前的 emoji。                                                                                                        |
| **状态持续时间** (`duration`)     | 数字 | `5` 分钟                       | 限制在 `0..90`；切歌时重新计算到期时间，播放期间在到期前 80% 处自动续期。`0` 发送 `expiresAt: null`，状态保留时间由 GitHub 决定。 |
| **暂停时保持状态** (`showPaused`) | 开关 | `false`                        | 关闭时，暂停会清除状态。                                                                                                          |

旧配置没有 `enabled` 时按 `true` 处理。缺失或非法类型（仅接受数字或十进制数字字符串）的 duration 使用默认值 5；合法的 `0` 会保留；超出范围的数值会限制在 `0..90`。

### 模板占位符

| 占位符     | 替换为                                      |
| ---------- | ------------------------------------------- |
| `{title}`  | 歌曲标题                                    |
| `{artist}` | 多位歌手之间用空格、斜杠、空格依次连接      |
| `{album}`  | 专辑名                                      |
| `{state}`  | `playing` 或 `paused`（停止播放会清除状态） |
| `{by}`     | `using SPlayer-Next`                        |

示例：

```text
Listening {title} - {artist}
{state} · {artist} - {title}
Now playing {title} by {artist} ({album})
```

生成的状态文本会按 Unicode 码点截断到 80 个字符；占位符替换后会做轻量清理：合并多余的分隔符与空白、删除空括号（如 `()`）以及模板末尾悬挂的 ` by`，因此显示结果可能与模板原文略有差异。例如 `Now playing {title} by {artist} ({album})` 在 artist/album 为空时显示为 `Now playing X`。

## 暂停和到期行为

- 播放时，GitTune 把状态和 `expiresAt` 发给 GitHub。切歌、修改模板/图标/持续时间时会重新发送 mutation 并计算新的到期时间；请求重试时会在每次实际尝试发出前重新计算 `expiresAt` 并重新读取可见范围与 Busy 标记（读取失败则跳过该次写入），续期基准以实际成功的那次尝试为准。
- 持续时间大于 0 时，播放期间 GitTune 会在到期前（约 80% 处）自动续期；最终到期由 GitHub 根据 `expiresAt` 处理。GitTune 不运行到期倒计时。
- 持续时间为 0 时，GitTune 发送 `expiresAt: null`；GitHub 决定状态保留多久，GitTune 不会自动续期或过期。
- 如果关闭「暂停时保持状态」，暂停时会发送 `message: null` 清除状态；该选项只针对暂停，停止播放时无论选项如何都会清除状态。开启时，暂停状态会保留到 GitHub 处理到期或下一次更新。
- 关闭同步会停止后续上报，并尝试清除当前插件进程内确实写入过状态的 Token 对应账号的状态。插件只在当前插件进程中跟踪已确认写入与仍有效的待确认写入（结果不确定的挂起写入）的 Token；进程重启后不保留这些记录。
- 更换 Token 时，GitTune 会先排队清理已知旧账号的状态，再用新 Token 同步。旧 Token 只暂存在插件进程内存中；清理失败不会阻止新 Token 同步，瞬时失败的旧账号清除会由独立定时器按 30 秒起、指数增至 5 分钟上限在后台重试（本地退避上限 5 分钟；GitHub 返回的有效 `Retry-After` 等待最长可至 1 小时），401 与非限流 403 等确定性失败则停止重试（限流类 403 会按 `retryAfterMs` 退避重试）。每个待清除 Token 发出请求前都会重新读取当前配置，且每次实际发送清除 mutation 前（包括状态查询返回之后）都会再次确认该 Token 未恢复启用，等待期间切回的 Token 不会被当作旧账号清除。
- 已写入状态超过其到期时间后视为自然失效：之后暂停/停止不会再据此发送清除请求，避免误清用户随后手动设置的新状态。三条清除路径（暂停/停止、旧账号清理、后台重试）在每次清除尝试前都会读取当前远端状态，确认仍与插件已确认写入或任一有效挂起写入的 message、emoji、`expiresAt`、可见组织、Busy 标记一致才清除；已被用户手动替换或改动的状态会保留并停止追踪。

## API 方案与兼容性

> 本节记录 GitTune 依赖的 GitHub 外部 API 能力与发布约定，不是 GitTune 自身服务的 OpenAPI 定义。能力矩阵与兼容性结论核对日期为 2026-12-06。

### 发布方案

当前版本唯一实现并执行的协议是 **GitHub GraphQL**：运行时向 `https://api.github.com/graphql` 发送 POST 请求，并调用 `changeUserStatus` 设置或清除当前认证用户的自定义状态。GitTune 不暴露运行时协议选择器。运行时会在 mutation 响应中请求状态字段，并确认 `changeUserStatus.status` 字段存在：写入时该字段必须非 `null`（返回 `status: null` 视为写入失败），清除时允许为 `null`。插件不读取 `status` 内的 `message`、`expiresAt` 或 `emoji` 值。

GitHub 已发布的 REST API 没有记录写入当前认证用户自定义状态的 endpoint。REST 的 `PATCH /user` 只更新 profile 信息，不等价于自定义状态写入。因此本版本中 REST 对自定义状态功能为 **unsupported**，也不存在运行时 API 选择器。不要伪造 REST 路由，或用 profile 更新替代自定义状态写入。

只有在 GitHub 发布正式的自定义状态 REST 写入 endpoint，且其文档语义覆盖 GitTune 所需操作后，才可以考虑 REST 运行时选项。在此之前，GraphQL 是唯一已实现且可执行的协议。

### 能力概览

| 操作             | GitHub GraphQL                              | GitHub REST                       | GitTune 行为                       |
| ---------------- | ------------------------------------------- | --------------------------------- | ---------------------------------- |
| 设置状态文字     | `changeUserStatus` 支持                     | 无已记录的自定义状态写入 endpoint | 发送 `message`                     |
| 设置 emoji       | `changeUserStatus` 支持                     | 无已记录的自定义状态写入 endpoint | 配置后发送 `emoji`                 |
| 设置到期时间     | 可空 `expiresAt` 支持                       | 无已记录的自定义状态写入 endpoint | 正持续时间发送绝对 ISO 8601 时间戳 |
| 清除状态         | 运行时用 `changeUserStatus` 传 null message | 无已记录的自定义状态写入 endpoint | 发送 `message: null`               |
| 运行时协议选择器 | GraphQL 是唯一已实现协议                    | 不支持                            | 不暴露选择器                       |

GitHub 还记录了 `clientMutationId`、`limitedAvailability`、`organizationId` 等 GraphQL input 字段；GitTune 会读取并保留当前状态的 `organizationId` 与 `limitedAvailability`，但不暴露 `clientMutationId`。

### 请求与行为约定

- 宿主要求：`@apiLevel 2`（设置声明、播放事件与设置变更监听）；申请权限：`network`。
- endpoint：`POST https://api.github.com/graphql`。
- 鉴权：`Authorization: Bearer <token>`；token 权限由 GitHub 针对该操作决定，GitTune 不在 UI 或文档中承诺固定 scope。
- mutation：`changeUserStatus(input: { message, emoji, expiresAt, organizationId, limitedAvailability })`；后两者按每次实际写入尝试前重新读取的当前状态保留。
- 正持续时间：GitTune 在每次请求尝试发出前计算绝对 `expiresAt`，请 GitHub 在该时间后停止显示状态；播放期间会在到期前自动续期，不运行到期倒计时。
- 持续时间为 0：发送 `expiresAt: null`；运行时不对 GitHub 侧的保留时长作任何承诺。
- 清除：通过同一 GraphQL mutation 发送 `message: null`。清除前先读取当前远端状态，确认仍与插件写入内容一致且未过到期时间，否则保留用户状态并停止追踪。
- 错误处理：请求带 15 秒超时；超时、网络错误、HTTP 408/5xx 和限流会有限重试（最多 3 次；`Retry-After` 优先；一级限流（`x-ratelimit-remaining: 0`）同时参考 `x-ratelimit-reset`，与 `Retry-After` 都有效时取较晚值，主额度未耗尽时忽略 reset；没有有效等待头的二级限流至少等待 60 秒；否则指数退避加抖动；单次等待上限 15 秒，超过则放弃本轮）。限流错误（HTTP 429、GraphQL RATE_LIMITED、含有 rate limit 字样的 403）会包含 `retryAfterMs` 并被状态级/旧账号清除定时器退避重试；等待期限按 Token 记录，所有请求入口（可见性查询、写入、清除、后台重试）在期限前都不会发送请求。HTTP 401、非限流的 403、其他非 2xx 和 GraphQL `errors` 记录日志。请求轮次放弃后，状态级失败按 30 秒起、指数增至 5 分钟上限退避重试（该 5 分钟上限仅适用于本地计算的退避；GitHub 返回的有效 `Retry-After` 等待最长可至 1 小时）；401、非限流 403 与宿主级永久错误不再重试。失败的写入不会记为成功的去重 key；播放不中断。
- 顺序：状态 mutation 串行执行，较新事件在先前请求完成后应用。当前进程内更换 Token 时，GitTune 先排队清理旧账号状态，再用新 Token 同步；每个待清除 Token 发出前都会重新读取当前配置，等待期间切回的 Token 不会被清除。清理瞬时失败不阻止新 Token 请求，并会在后台按 30 秒起、指数增至 5 分钟上限重试（同样仅本地退避受 5 分钟限制），确定性失败停止重试。承载状态的 Token 仅保留在进程内存中。
- 文本长度：GitTune 将生成的状态文本按 Unicode 码点截断到 80 个字符（GitHub 对自定义状态 message 的文档上限为 80）；按码点截断可避免切断 emoji 代理对，截断后清理行尾悬挂的空白与分隔符。

### GraphQL 请求

- 方法：`POST`
- URL：`https://api.github.com/graphql`
- 请求头：`Authorization: Bearer <token>`
- 请求头：`Content-Type: application/json`
- 请求体：JSON 对象，包含 `query`（序列化后的 GraphQL operation 字符串）和 `variables`（变量对象）。

格式化后的 operation：

```graphql
mutation SetStatus($message: String, $expiresAt: DateTime, $emoji: String, $organizationId: ID, $limitedAvailability: Boolean) {
  changeUserStatus(
    input: { message: $message, expiresAt: $expiresAt, emoji: $emoji, organizationId: $organizationId, limitedAvailability: $limitedAvailability }
  ) {
    status {
      message
      expiresAt
      emoji
    }
  }
}
```

变量示例：

```json
{
  "message": "Listening Example Track - Example Artist",
  "expiresAt": "2026-12-06T12:30:00.000Z",
  "emoji": ":musical_note:",
  "organizationId": null,
  "limitedAvailability": false
}
```

清除状态时 `message` 为 `null`；emoji 为空时发送 `null`。

### 字段

| 字段                      | GitHub schema 类型 | GitTune 用途                                                       |
| ------------------------- | ------------------ | ------------------------------------------------------------------ |
| `message`                 | `String`           | 渲染后的状态模板；清除时发送 `null`。                              |
| `emoji`                   | `String`           | 可选 Unicode emoji 或 GitHub emoji 名称。                          |
| `expiresAt`               | `DateTime`         | 正持续时间对应的绝对到期时间；持续时间为 0 或清除状态时为 `null`。 |
| `organizationId`          | `ID`               | 当前状态的可见组织；公开状态为 `null`，写入时原样保留。             |
| `limitedAvailability`     | `Boolean`          | 当前状态的 Busy/away 标记；写入时原样保留。                         |
| 选中的 `status.message`   | `String`           | 包含在请求的 mutation 响应中。                                     |
| 选中的 `status.expiresAt` | `DateTime`         | 包含在请求的 mutation 响应中。                                     |
| 选中的 `status.emoji`     | `String`           | 包含在请求的 mutation 响应中。                                     |

GitTune 检查 HTTP 状态码（兼容 `status`/`statusCode` 两种字段）和 GraphQL `errors`，并确认 `changeUserStatus.status` 字段存在：写入时要求 `status` 非 `null`（`status: null` 视为写入失败），清除时允许为 `null`；不读取 `status` 内的 `message`、`expiresAt` 或 `emoji` 值。

### 认证与权限

GitHub 的 [GraphQL 认证说明](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql)指出，所需 scope 或 permission 取决于请求的数据和操作。`changeUserStatus` 的 mutation 参考没有为 GitTune 指定固定 token scope。因此插件不声明只读 profile scope 就足够；如果 GitHub 返回鉴权错误，请按返回的 scope/permission 指引处理，并只授予完成操作所需的最小权限。

### 到期、清除与错误

- 正持续时间下，GitTune 在每次请求尝试发出前计算 `expiresAt`。GitHub 文档说明带有 `expiresAt` 的状态在该时间后不会显示。
- 插件配置范围为 0–90 分钟，默认 5 分钟。这是 GitTune 配置，不代表 GitHub 有 90 分钟上限。
- 持续时间为 0 时，mutation 收到 `expiresAt: null`；GitTune 不对 GitHub 在无到期时间时保留状态多久作任何承诺。
- 播放期间 GitTune 会在到期前约 80% 处自动续期 `expiresAt`；不运行到期倒计时，最终到期由 GitHub 处理。
- 请求带 15 秒超时；超时、网络错误、HTTP 408/5xx 和限流会有限重试（最多 3 次；`Retry-After` 优先；一级限流（`x-ratelimit-remaining: 0`）同时参考 `x-ratelimit-reset`，与 `Retry-After` 都有效时取较晚值，主额度未耗尽时忽略 reset；没有有效等待头的二级限流至少等待 60 秒；否则指数退避加抖动；单次等待上限 15 秒，超过则放弃本轮）。限流错误（HTTP 429、GraphQL RATE_LIMITED、含有 rate limit 字样的 403）会包含 `retryAfterMs` 并被状态级定时器退避重试；等待期限按 Token 记录，所有请求入口在期限前都不会发送请求。HTTP 401、非限流的 403、其他非 2xx 和 GraphQL `errors` 会记录日志。请求轮次放弃后，状态级失败按 30 秒起、指数增至 5 分钟上限退避重试（仅本地计算的退避受 5 分钟上限约束；GitHub 返回的有效 `Retry-After` 等待最长可至 1 小时）；401、非限流 403 与宿主级永久错误不重试。失败更新不会成为去重 key，因此后续播放或设置事件可以重试。播放不会中断。
- 请求串行执行，较旧响应不会覆盖较新的状态：较旧请求成功写入时仍会记录实际写入的内容（供清除与去重判断），但只有最新事件才会安排续期定时器。

### REST 兼容性

**本版本中 REST 不支持写入 GitHub 自定义用户状态。** GitHub 已发布的 REST API 参考没有记录设置或清除当前认证用户自定义状态的 endpoint，也没有对应的 message、emoji 或到期操作。因此 GitTune 使用 GraphQL 的 `changeUserStatus` mutation，并且不暴露 REST 选择器。

官方 [REST API endpoints for users](https://docs.github.com/en/rest/users/users) 描述用户和 profile 操作。`PATCH /user` 更新 profile 字段，不是自定义状态操作，不得用作 fallback。仓库 commit status、deployment status 和 check runs 是独立的 GitHub 功能，不会更新用户的 profile status。

此结论基于 2026-12-06 核对的现行 REST 用户文档和 GitHub 的 [REST API description 仓库](https://github.com/github/rest-api-description)。它描述的是有文档记录的 API 支持，不代表对未记录内部 endpoint 的判断。

| 自定义状态操作 | REST              | GraphQL `changeUserStatus`   |
| -------------- | ----------------- | ---------------------------- |
| 设置文字       | 无已记录 endpoint | 通过 `message` 支持          |
| 设置 emoji     | 无已记录 endpoint | 通过 `emoji` 支持            |
| 设置到期       | 无已记录 endpoint | 通过 `expiresAt` 支持        |
| 清除状态       | 无已记录 endpoint | GitTune 发送 `message: null` |

不要发明 REST 路由、发送未记录请求，或把自定义状态映射到 `PATCH /user`。在 GitHub 发布正式 REST 自定义状态写入 endpoint 前，保持 GraphQL 为唯一实现。未来若增加 REST 选项，需要先核实官方 endpoint 文档、token 权限、清除语义、emoji 行为和到期行为；记录功能差异并实现 adapter 后才能暴露选择器。

如果用户要求现在选择 REST，应说明该操作无法通过已记录的 REST API 完成，并继续提供 GraphQL 作为受支持的选项。

### 术语与实现约束

在这里，**supported** 表示 GitHub 已发布 API 文档记录该操作且 GitTune 运行时已实现；**unsupported** 表示运行时不实现，且所审查的 GitHub 官方 REST 文档没有等价的自定义状态操作。能力矩阵针对的是自定义用户状态，不是仓库 commit status、deployment status 或 check runs。

- 默认持续时间 5 分钟，范围 `0..90`。
- 持续时间为 0 时 `expiresAt` 为 `null`；正持续时间使用绝对 ISO 8601 时间戳，并在播放期间自动续期。
- `{state}` 实际取值为 `playing` 或 `paused`；停止播放会清除状态，不渲染模板。
- 到期由 GitHub 处理；GitTune 仅在播放期间运行续期定时器，不运行到期倒计时。
- 生成消息按 Unicode 码点截断到 80 个字符（GitHub 文档上限）；按码点截断可避免切断 emoji 代理对，截断后清理行尾悬挂分隔符。
- mutation 串行执行；去重 key（文本、播放状态、图标、时长、Token 哈希）在每次成功写入后记录实际写入的内容（包括较旧请求与尚未落定的挂起写入，供清除与去重使用），续期定时器只由最新事件安排。
- 更换 Token 时先清理旧账号状态，再同步新 Token；Token 跟踪范围仅限当前插件进程内存，跟踪已确认写入与仍有效的待确认写入（结果不确定的挂起写入）的 Token，进程重启后不保留这些记录。

### 参考来源

- [GitHub GraphQL `changeUserStatus` mutation](https://docs.github.com/en/graphql/reference/users#mutation-changeuserstatus)
- [GitHub GraphQL `ChangeUserStatusInput`](https://docs.github.com/en/graphql/reference/users#input-object-changeuserstatusinput)
- [GitHub GraphQL `UserStatus`](https://docs.github.com/en/graphql/reference/users#object-userstatus)
- [GitHub GraphQL authentication guidance](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql)
- [GitHub REST API endpoints for users](https://docs.github.com/en/rest/users/users)
- [GitHub REST API description repository](https://github.com/github/rest-api-description)

## 工作原理

1. 订阅 SPlayer-Next 的 `trackChange` 和 `playStateChange` 事件；首轮状态快照到达前不推送，避免误清用户已有状态。
2. 通过 `splayer.request` 向 `https://api.github.com/graphql` 发送 POST 请求（15 秒超时）。
3. 调用 `changeUserStatus`，发送 `message`、`expiresAt`（每次实际尝试发出前计算）、`emoji`，并按每次实际写入尝试前重新读取的当前状态保留 `organizationId` 与 `limitedAvailability`；读取失败时跳过本次写入，不用历史快照替代。选择状态字段以确认 mutation 返回结构，写入要求 `status` 非 `null`，不读取返回内容。
4. 状态请求按顺序执行；每次成功写入都会记录实际写入的内容（含较旧请求与尚未落定的挂起写入，供清除、归属校验与去重使用），续期只由最新事件安排。每次清除尝试前都会重新读取远端状态，并在查询返回后重新校验记录是否仍然有效，再校验归属（已确认写入与全部有效挂起写入），可重试失败会重新读取后再次校验再发送，每次尝试只发一次 mutation。失败后可由后续事件重试；瞬时失败（超时/网络/5xx/限流）会有限重试，状态级失败按 30 秒起、指数增至 5 分钟上限退避重试（仅本地退避受 5 分钟上限约束，有效 `Retry-After` 最长可至 1 小时），401、非限流 403 与宿主级永久错误不重试。
5. 播放期间在到期前约 80% 处自动续期；请求最终失败只记日志，不中断播放；日志不包含 token。

## 调试

在应用 DevTools 控制台中：

```js
await window.api.plugins.list();
await window.api.plugins.setSetting(
  "phantompixel-0418.gittune",
  "template",
  "{artist} - {title}",
);
```

插件日志位于 `{userData}/app-data/logs/`。

## 卸载

设置 → 插件管理 → GitTune → 卸载。若不想继续显示状态，可在 GitHub 手动清除；也可以在卸载前关闭同步，让 GitTune 尝试清除本进程内写入过的状态（进程重启后无法追踪更早的 Token）。

## 版本与更新

- 当前版本见插件文件头部 `@version`，变更记录见 GitHub Releases 与自动生成的 release notes。
- `@updateUrl` 指向 `https://github.com/PhantomPixel-0418/GitTune/releases/latest/download/GitTune.js`；发布新 tag（`v*`）会触发 GitHub Actions 校验 `@version` 与 tag 一致后创建 Release 并上传 `GitTune.js`。
- 若自动更新不可用，可从 Releases 下载 `GitTune.js` 后在插件管理中重新本地导入。

## 许可

MIT License
