# GitTune

> 把 SPlayer-Next 的播放状态同步到 GitHub 自定义状态。

![GitTune](https://img.shields.io/badge/插件-GitTune-blue) `SPlayer-Next 插件`

## 项目简介

GitTune 监听 SPlayer-Next 播放事件，并通过 GitHub GraphQL 的 `changeUserStatus` mutation 更新 GitHub 自定义状态。

- 自定义状态模板，支持 `{title}`、`{artist}`、`{album}`、`{state}`、`{by}` 占位符。
- 可选状态 emoji。
- 自定义到期时间：默认 5 分钟，设置范围 0–90 分钟；大于 0 时发送 `expiresAt`，由 GitHub 处理到期。
- 暂停策略：暂停时保留状态，或清除状态。
- 内容未变化时跳过重复请求；请求失败只记录日志，不影响播放。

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
- [GitHub GraphQL `changeUserStatus` mutation](https://docs.github.com/en/graphql/reference/users#changeuserstatus)

Token 以明文保存在 SPlayer-Next 插件设置中（`app-data/plugins/`，不加密）。不要使用含有不必要仓库权限的 token；不再使用时请在 GitHub 中撤销。

## 配置项

| 设置项                            | 类型 | 默认值                         | 说明                                                                                         |
| --------------------------------- | ---- | ------------------------------ | -------------------------------------------------------------------------------------------- |
| **启用同步** (`enabled`)          | 开关 | `true`                         | 关闭后停止同步，并尝试清除本进程已知 Token 对应账号的状态。                                  |
| **GitHub Token** (`githubToken`)  | 文本 | 空                             | Personal Access Token。                                                                      |
| **状态内容模板** (`template`)     | 文本 | `Listening {title} - {artist}` | 留空时使用默认模板。                                                                         |
| **状态图标** (`statusEmoji`)      | 文本 | 空                             | 显示在状态文字前的 emoji。                                                                   |
| **状态持续时间** (`duration`)     | 数字 | `5` 分钟                       | 限制在 `0..90`；切歌时重新计算到期时间。`0` 不发送 `expiresAt`，状态保留时间由 GitHub 决定。 |
| **暂停时保持状态** (`showPaused`) | 开关 | `false`                        | 关闭时，暂停会清除状态。                                                                     |

旧配置没有 `enabled` 时按 `true` 处理。缺失或非法的 duration 使用默认值 5；合法的 `0` 会保留；超出范围的数值会限制在 `0..90`。

### 模板占位符

| 占位符     | 替换为                                 |
| ---------- | -------------------------------------- |
| `{title}`  | 歌曲标题                               |
| `{artist}` | 多位歌手之间用空格、斜杠、空格依次连接 |
| `{album}`  | 专辑名                                 |
| `{state}`  | `playing`、`paused` 或 `stopped`       |
| `{by}`     | `using SPlayer-Next`                   |

示例：

```text
Listening {title} - {artist}
{state} · {artist} - {title}
Now playing {title} by {artist} ({album})
```

## 暂停和到期行为

- 播放时，GitTune 把状态和 `expiresAt` 发给 GitHub。播放期间切歌或修改持续时间时会重新发送 mutation 并计算新的到期时间。
- 持续时间大于 0 时，GitHub 根据 `expiresAt` 停止显示状态。GitTune 不运行客户端倒计时器。
- 持续时间为 0 时，GitTune 发送 `expiresAt: null`；GitHub 决定状态保留多久。
- 如果关闭「暂停时保持状态」，暂停时会发送 `message: null` 清除状态；该选项只针对暂停，停止播放时无论选项如何都会清除状态。开启时，暂停状态会保留到 GitHub 处理到期或下一次更新。
- 关闭同步会停止后续上报，并尝试清除当前插件进程已知 Token 对应账号的状态。首次加载时的设置 Token 会被视为已知；进程重启后不会保留更早的 Token。
- 更换 Token 时，GitTune 会先排队清理已知旧账号的状态，再用新 Token 同步。旧 Token 只暂存在插件进程内存中；清理失败不会阻止新 Token 同步。

## API 方案与兼容性

> 本节记录 GitTune 依赖的 GitHub 外部 API 能力与发布约定，不是 GitTune 自身服务的 OpenAPI 定义。能力矩阵与兼容性结论核对日期为 2026-12-06。

### 发布方案

当前版本唯一实现并执行的协议是 **GitHub GraphQL**：运行时向 `https://api.github.com/graphql` 发送 POST 请求，并调用 `changeUserStatus` 设置或清除当前认证用户的自定义状态。GitTune 不暴露运行时协议选择器。运行时会在 mutation 响应中请求状态字段，并确认 `changeUserStatus.status` 存在，但不读取字段值。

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

GitHub 还记录了 `clientMutationId`、`limitedAvailability`、`organizationId` 等 GraphQL input 字段；GitTune 不暴露也不发送这些字段。

### 请求与行为约定

- 宿主要求：`@apiLevel 2`（设置声明、播放事件与设置变更监听）；申请权限：`network`。
- endpoint：`POST https://api.github.com/graphql`。
- 鉴权：`Authorization: Bearer <token>`；token 权限由 GitHub 针对该操作决定，GitTune 不在 UI 或文档中承诺固定 scope。
- mutation：`changeUserStatus(input: { message, emoji, expiresAt })`。
- 正持续时间：GitTune 计算绝对 `expiresAt`，请 GitHub 在该时间后停止显示状态；GitTune 不运行到期定时器。
- 持续时间为 0：发送 `expiresAt: null`；运行时不对 GitHub 侧的保留时长作任何承诺。
- 清除：通过同一 GraphQL mutation 发送 `message: null`。
- 错误处理：HTTP 鉴权错误和 GraphQL `errors` 会记录日志；失败的写入不会记为成功的去重 key，可被后续事件重试；播放不中断。
- 顺序：状态 mutation 串行执行，较新事件在先前请求完成后应用。当前进程内更换 Token 时，GitTune 先排队清理旧账号状态，再用新 Token 同步；清理失败不阻止新 Token 请求。承载状态的 Token 仅保留在进程内存中。
- 文本长度：GitTune 将生成的状态文本截断到 120 个 JavaScript string code units；这是应用侧行为，不代表 GitHub 的文档上限。

### GraphQL 请求

- 方法：`POST`
- URL：`https://api.github.com/graphql`
- 请求头：`Authorization: Bearer <token>`
- 请求头：`Content-Type: application/json`
- 请求体：JSON 对象，包含 `query`（序列化后的 GraphQL operation 字符串）和 `variables`（变量对象）。

格式化后的 operation：

```graphql
mutation SetStatus($message: String, $expiresAt: DateTime, $emoji: String) {
  changeUserStatus(
    input: { message: $message, expiresAt: $expiresAt, emoji: $emoji }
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
  "emoji": ":musical_note:"
}
```

清除状态时 `message` 为 `null`；emoji 为空时发送 `null`。

### 字段

| 字段                      | GitHub schema 类型 | GitTune 用途                                                       |
| ------------------------- | ------------------ | ------------------------------------------------------------------ |
| `message`                 | `String`           | 渲染后的状态模板；清除时发送 `null`。                              |
| `emoji`                   | `String`           | 可选 Unicode emoji 或 GitHub emoji 名称。                          |
| `expiresAt`               | `DateTime`         | 正持续时间对应的绝对到期时间；持续时间为 0 或清除状态时为 `null`。 |
| 选中的 `status.message`   | `String`           | 包含在请求的 mutation 响应中。                                     |
| 选中的 `status.expiresAt` | `DateTime`         | 包含在请求的 mutation 响应中。                                     |
| 选中的 `status.emoji`     | `String`           | 包含在请求的 mutation 响应中。                                     |

GitTune 检查 HTTP 状态和 GraphQL `errors`，并确认 `changeUserStatus.status` 存在；不读取其值。

### 认证与权限

GitHub 的 [GraphQL 认证说明](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql)指出，所需 scope 或 permission 取决于请求的数据和操作。`changeUserStatus` 的 mutation 参考没有为 GitTune 指定固定 token scope。因此插件不声明只读 profile scope 就足够；如果 GitHub 返回鉴权错误，请按返回的 scope/permission 指引处理，并只授予完成操作所需的最小权限。

### 到期、清除与错误

- 正持续时间下，GitTune 在发送 mutation 时计算 `expiresAt`。GitHub 文档说明带有 `expiresAt` 的状态在该时间后不会显示。
- 插件配置范围为 0–90 分钟，默认 5 分钟。这是 GitTune 配置，不代表 GitHub 有 90 分钟上限。
- 持续时间为 0 时，mutation 收到 `expiresAt: null`；GitTune 不对 GitHub 在无到期时间时保留状态多久作任何承诺。
- GitTune 不运行客户端定时器，到期由 GitHub 处理。
- HTTP 401/403、其他非 200 响应和 GraphQL `errors` 会记录日志。失败更新不会成为去重 key，因此后续播放或设置事件可以重试。播放不会中断。
- 请求串行执行，较旧响应不会在后来的状态 mutation 已发送之后才完成。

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
- 持续时间为 0 时 `expiresAt` 为 `null`；正持续时间使用绝对 ISO 8601 时间戳。
- `{state}` 取值为 `playing`、`paused` 或 `stopped`。
- 无客户端到期定时器。
- 生成消息截断为 120 个 JavaScript string code units；这不是在声明 GitHub 的文档上限。
- mutation 串行执行；去重 key 仅在最新请求成功后写入。
- 更换 Token 时先清理旧账号状态，再同步新 Token；Token 跟踪范围仅限当前插件进程内存。

### 参考来源

- [GitHub GraphQL `changeUserStatus` mutation](https://docs.github.com/en/graphql/reference/mutations#changeuserstatus)
- [GitHub GraphQL `ChangeUserStatusInput`](https://docs.github.com/en/graphql/reference/input-objects#changeuserstatusinput)
- [GitHub GraphQL `UserStatus`](https://docs.github.com/en/graphql/reference/objects#userstatus)
- [GitHub GraphQL authentication guidance](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql)
- [GitHub REST API endpoints for users](https://docs.github.com/en/rest/users/users)
- [GitHub REST API description repository](https://github.com/github/rest-api-description)

## 工作原理

1. 订阅 SPlayer-Next 的 `trackChange` 和 `playStateChange` 事件。
2. 通过 `splayer.request` 向 `https://api.github.com/graphql` 发送 POST 请求。
3. 调用 `changeUserStatus`，发送 `message`、`expiresAt`、`emoji`，并选择状态字段以确认 mutation 返回结构；不读取返回内容。
4. 状态请求按顺序执行；只有最新请求成功后才记录去重 key，失败后可由后续事件重试。
5. 请求失败只记日志，不中断播放；日志不包含 token。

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

设置 → 插件管理 → GitTune → 卸载。若不想继续显示状态，可在 GitHub 手动清除，或在仍配置 token 时关闭同步，让 GitTune 尝试清除。

## 许可

MIT License
