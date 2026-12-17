# dsh-attention-notify

[中文](README.md) | English

A desktop notification plugin for DSH (DeepSeek Harness), bundled together with a skill document of the same name. Whenever a background or unfocused session stops on **approval**, **a question / plan review**, or **finishes a turn**, it raises a system-level always-on-top card in the top-right corner of the screen with an audio chime and lets you jump straight back to that session.

| Approval (Amber) | Question (Blue) | Turn Finished (Green) |
| --- | --- | --- |
| ![Approval](preview/card.png) | ![Question](preview/card-question.png) | ![Done](preview/card-done.png) |

Light theme preview:

![Approval alert in light theme](preview/card-light.png)

## Design Notes

In-page web overlays are invisible when the DSH window is covered by other applications, and under the tested DSH / Electron environment:

- `documentPictureInPicture.requestWindow()` throws `InvalidStateError: Internal error: no window`;
- Host plugins run inside an `ELECTRON_RUN_AS_NODE` child process without access to `BrowserWindow.setAlwaysOnTop`.

On Windows, the host therefore spawns a dedicated WinForms window (`WS_EX_TOPMOST`) for the always-on-top card. On macOS / Linux or when the host route is unreachable, it automatically falls back to OS notifications plus an in-app overlay card, ensuring only one alert surface is shown at a time.

| Platform | Always-on-top Card | OS Toast + In-app Card | Chime & Session Jump |
| --- | --- | --- | --- |
| Windows | Supported | Supported (fallback) | Supported |
| macOS / Linux | Not supported | Supported | Supported |

## Behavior

- **Three Alert Kinds & Queueing**: Approval (amber), Question / Plan Review (blue), and Turn Finished (green). Concurrent sessions queue by priority (pending blockers ahead of finished pings), showing `1/N` in the header and advancing automatically as you open or dismiss the current item.
- **Topmost Without Stealing Focus**: New cards appear without taking keyboard focus away from your current app. Clicking the card activates it; pressing `Esc` while focused dismisses it.
- **Jump to Session**: Clicking "切回会话" / "Open session" (or clicking the fallback OS notification) raises DSH and switches directly to the alerting session; clicking "知道了" / "Got it" dismisses the alert and stops further repeats for that request.
- **Chime & Repeats**:
  - Approvals and questions play a two-note chime and re-announce every 30 s (up to 3 times) while unacknowledged;
  - Turn-finished alerts play a softer single-note chime (suppressed when you are already watching that focused session) and retire automatically after 12 s.
- **Theme & DPI Scaling**: Colors and the 1 px border follow DSH's active light/dark theme, and the native card enables Per-Monitor V2 DPI awareness with ClearType rendering.

## Installation

The repository directory serves as both the plugin package and the skill directory, so no duplicate copy is needed.

### Scripted Install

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

The script clones or updates the repo into `<DSH_HOME>/skills/dsh-attention-notify` and runs `dsh plugin add`. Pass `-SkipPlugin` (or `SKIP_PLUGIN=1`) to install the skill only.

### Manual Install

```powershell
git clone --depth 1 https://github.com/Misaki-asahi/dsh-attention-notify.git "$env:DSH_HOME\skills\dsh-attention-notify"
dsh plugin --profile desktop add "$env:DSH_HOME\skills\dsh-attention-notify"
```

After installing or updating the host side, reload the plugin once (or restart DSH):

```text
plugin_manager action=set_bundle target=dsh-attention-notify enabled=false
plugin_manager action=set_bundle target=dsh-attention-notify enabled=true
```

## Layout

```text
index.js                 Host side: /attention-notify routes, atomic state writes, WinForms process lifecycle
lib/client.js            Browser side: sessionStatus subscription, queue, chimes, session jump, fallback card
helper/alert-window.ps1  Windows always-on-top card (WinForms + WS_EX_TOPMOST)
locale/                  Plugin metadata translations (zh / en)
tests/                   Headless render tests and host route tests
```

## Testing & Tuning

Run the test suite:

```powershell
npm test
```

Run self-checks in the DSH DevTools console:

```js
__DSH_ATTENTION_NOTIFY__.selftest() // Verify browser -> host -> always-on-top card end to end
__DSH_ATTENTION_NOTIFY__.test()     // Test OS notification + chime only
```

To adjust repeat intervals, completion lifetime, or copy, edit the constants and dictionaries at the top of [lib/client.js](lib/client.js) (hot-reloads in ~500 ms). Changes to [index.js](index.js) or [helper/alert-window.ps1](helper/alert-window.ps1) require reloading the plugin.

## Data & Privacy

- **Local Loopback Only**: Requests go strictly to `/attention-notify/*` on loopback, with no outbound network calls or telemetry.
- **Temporary State**: Alert text and button actions live temporarily under `%TEMP%\dsh-attention-notify\`. Action files are deleted upon consumption, `alert.json` is overwritten with `{"seq":N,"visible":false}` when cleared, and all temporary files are removed on unload.
- **Network Boundary**: `/attention-notify/*` relies on loopback binding; do not expose DSH's `webserver.host` on a non-loopback interface.

## License

MIT
