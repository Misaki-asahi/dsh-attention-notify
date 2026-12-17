# dsh-attention-notify

中文 | [English](README.en.md)

DSH（DeepSeek Harness）的桌面提醒插件，同时附带同名 skill 文档。当后台或当前未聚焦的会话卡在**需要审批**、**等待选择/计划确认**，或者**本轮回复完成**时，会在屏幕右上角弹出系统级置顶小窗并播放提示音，支持一键跳回对应会话。

| 审批（橙） | 等待选择（蓝） | 已完成（绿） |
| --- | --- | --- |
| ![审批](preview/card.png) | ![等待选择](preview/card-question.png) | ![已完成](preview/card-done.png) |

浅色主题效果：

![浅色主题下的审批提醒](preview/card-light.png)

## 设计取舍

浏览器网页浮层在 DSH 窗口被遮挡时看不见，而在实测的 DSH / Electron 环境下：

- `documentPictureInPicture.requestWindow()` 会抛 `InvalidStateError: Internal error: no window`；
- 宿主插件运行在 `ELECTRON_RUN_AS_NODE` 子进程中，无法直接调用 `BrowserWindow.setAlwaysOnTop`。

因此 Windows 端由宿主拉起独立的 WinForms 小窗进程（`WS_EX_TOPMOST`）负责置顶显示，Mac/Linux 或本地路由不可达时自动降级为系统通知 + 应用内浮层卡片，同一时间只保留一种提醒界面。

| 平台 | 置顶小窗 | 系统通知 + 应用内卡片 | 提示音 & 会话跳转 |
| --- | --- | --- | --- |
| Windows | 支持 | 支持（降级通道） | 支持 |
| macOS / Linux | 不支持 | 支持 | 支持 |

## 行为说明

- **三类提醒与排队**：审批（橙）、提问/计划确认（蓝）、完成（绿）。多个会话同时等待时按优先级排队（审批/提问优先于完成通知），小窗标题栏显示 `1/N`，确认或切回当前条目后自动补位下一条。
- **置顶不抢焦点**：新提醒弹出时不抢当前输入焦点；只有主动点击或激活小窗时才聚焦，激活状态下按 `Esc` 可收起。
- **跳转对应会话**：点击「切回会话」（或降级系统通知）会拉起 DSH 并切换到触发提醒的会话；点击「知道了」会收起提醒并终止该条后续重发。
- **提示音与重发**：
  - 审批与提问使用双音提示，并在未确认前每 30 秒重发一次（最多 3 次）；
  - 完成提醒使用轻柔的单音提示（当你正在聚焦查看该会话时不会触发），12 秒后自动收起。
- **主题与缩放**：卡片颜色与 1px 边框会跟随 DSH 当前深/浅色主题自动同步，小窗开启 Per-Monitor V2 DPI 感知与 ClearType 渲染。

## 安装

仓库目录同时是插件包和 skill 目录，无需重复拷贝两份文件。

### 一键脚本安装

```powershell
# Windows
git clone --depth 1 https://github.com/Misaki-asahi/dsh-attention-notify.git "$env:TEMP\dsh-attention-notify"
& "$env:TEMP\dsh-attention-notify\install.ps1"
```

```sh
# macOS / Linux
git clone --depth 1 https://github.com/Misaki-asahi/dsh-attention-notify.git /tmp/dsh-attention-notify
sh /tmp/dsh-attention-notify/install.sh
```

脚本会把仓库拉取（或更新）到 `<DSH_HOME>/skills/dsh-attention-notify` 并执行 `dsh plugin add`。传入 `-SkipPlugin`（或 `SKIP_PLUGIN=1`）可只装 skill。

### 手动安装

```powershell
git clone --depth 1 https://github.com/Misaki-asahi/dsh-attention-notify.git "$env:DSH_HOME\skills\dsh-attention-notify"
dsh plugin --profile desktop add "$env:DSH_HOME\skills\dsh-attention-notify"
```

安装或更新宿主端代码后，重载一次插件（或重启 DSH）：

```text
plugin_manager action=set_bundle target=dsh-attention-notify enabled=false
plugin_manager action=set_bundle target=dsh-attention-notify enabled=true
```

## 目录结构

```text
index.js                 宿主端：/attention-notify 路由、原子状态文件与 WinForms 进程管理
lib/client.js            页面端：订阅 sessionStatus、排队、提示音、会话跳转与降级卡片
helper/alert-window.ps1  Windows 置顶小窗（WinForms + WS_EX_TOPMOST）
locale/                  插件元信息多语言（zh / en）
tests/                   无头渲染测试与宿主端接口测试
```

## 验证与调试

运行测试：

```powershell
npm test
```

在 DSH 页面控制台执行自检：

```js
__DSH_ATTENTION_NOTIFY__.selftest() // 校验页面 -> 宿主 -> 置顶小窗全链路
__DSH_ATTENTION_NOTIFY__.test()     // 仅测试系统通知与提示音
```

需要调整重发间隔、完成停留时间或文案时，直接修改 [lib/client.js](lib/client.js) 顶部的常量与字典（约半秒热替换）；修改 [index.js](index.js) 或 [helper/alert-window.ps1](helper/alert-window.ps1) 后需要重载插件。

## 数据与隐私

- **纯本机通信**：仅访问本机回环地址下的 `/attention-notify/*`，没有外发网络请求或遥测。
- **临时文件**：提醒正文和按钮动作只临时保存在 `%TEMP%\dsh-attention-notify\`，按钮动作消费后即删；提醒清空时 `alert.json` 会被覆写为不含正文的 `{"seq":N,"visible":false}`，插件卸载时清理全部临时文件。
- **权限边界**：`/attention-notify/*` 依赖本机回环监听，请勿将 DSH 的 `webserver.host` 暴露到非回环网卡。

## License

MIT
