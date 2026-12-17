---
name: dsh-attention-notify
description: Install, verify, retune, or review the dsh-attention-notify plugin, which raises a system-level always-on-top alert card with a chime whenever a DSH session is waiting for approval, needs a choice, or finishes a turn. Use when the user asks for approval or question notifications, an always-on-top or "置顶" popup, a notification sound, "会话需要审批时提醒我", "弹窗盖不住", or asks to install, debug, tune, or audit this plugin.
---

# dsh-attention-notify

A DSH plugin (host half + browser half + a native helper process) that alerts the
user when any session needs attention, on top of other windows.

## What it watches

`ctx.uiSession.sessionStatus` → per-session `pendingInteraction`:

| kind | meaning |
| --- | --- |
| `approval` | a tool waits for allow/reject |
| `question` | `ask_user_question` waits for a choice or text |
| `plan-review` | `exit_plan_mode` waits for approve/changes |

Plus one transition signal: a session whose `running` goes `true → false`
finished a turn, so it pings as `kind: "done"`. That ping is skipped while the
user is looking at that very session with the window focused, and its card
retires itself after 12 s.

## What it does

1. **Always-on-top card** — a separate `powershell.exe` process runs
   `helper/alert-window.ps1` (WinForms, `WS_EX_TOPMOST`, `ShowWithoutActivation`),
   shown on the primary screen's top-right corner with a 1px themed border. It
   never steals focus on show; pressing `Esc` when focused dismisses it.
2. **Queueing** — multiple concurrent alerts queue with pending blockers
   (`approval` / `question` / `plan-review`) ahead of `done` pings. The native
   card displays `(1/N)` and automatically promotes the next item on dismiss/open.
3. **Session jump** — clicking the primary button (or fallback OS toast)
   raises DSH and calls `uiWorkspace.openSession(sessionId)` to switch directly to
   the alerting session.
4. **Chime** — Web Audio in the page, unlocked on the first gesture: two-note
   chime for blockers, softer single-note chime for `done`.
5. **Fallback** — `shell.overlay` card + Web `Notification` toast when the host
   window is unavailable (non-Windows, route down).
6. **Repeat** — unacknowledged pending blockers re-announce every 30 s (×3);
   clicking "知道了" stops further repeats for that request key.

## Data flow

```text
lib/client.js  --POST /attention-notify/notify------->  index.js (atomic alert.json)
       ^                                                    |
       |                                                    v
       +-------GET /attention-notify/take-actions<--  helper/alert-window.ps1 (action-*.json)
```

The page reaches the host over a **relative** path: a browser hits the local
server directly, and the desktop shell forwards unknown `dsh-app://app` paths to
that same server with its cookie.

## Install

**The plugin package is this skill's own base directory.**

```powershell
dsh plugin --profile desktop add "<the skill base directory>"
```

On fresh machines, `install.ps1` / `install.sh` clone into
`<DSH_HOME>/skills/dsh-attention-notify`, run `dsh plugin add`, and print the
reload step.

Check first: `plugin_manager action=list_bundles` — if `dsh-attention-notify`
already lists a row, only the reload step applies. Never install the plugin from
a second copy of these files (`restart-required` / `package-moved`).

Reload the host half once (the client half hot-reloads on its own):

```text
plugin_manager  action=set_bundle  target=dsh-attention-notify  enabled=false
plugin_manager  action=set_bundle  target=dsh-attention-notify  enabled=true
```

## Verify

1. Run the automated test suite:

   ```powershell
   npm test
   ```

2. Host route alive — take the port from `Get-NetTCPConnection -State Listen`
   owned by the `dsh-desktop-host` process:

   ```powershell
   Invoke-WebRequest http://127.0.0.1:<port>/attention-notify/ping
   # {"ok":true,"helper":false}
   ```

3. Real window without waiting for a session:

   ```powershell
   Invoke-WebRequest http://127.0.0.1:<port>/attention-notify/notify -Method POST `
     -ContentType 'text/plain;charset=UTF-8' `
     -Body '{"key":"test:1","title":"t","body":"b","kind":"approval","kindLabel":"需要审批","openLabel":"切回会话","dismissLabel":"知道了"}'
   # {"ok":true,"helper":true}  — and the card appears top-right
   Invoke-WebRequest http://127.0.0.1:<port>/attention-notify/clear -Method POST -Body '{}'
   ```

## Troubleshooting

| symptom | cause | fix |
| --- | --- | --- |
| no card at all, `alert.json` never changes | the page is not running this bundle | reload the page (desktop production build has no `Ctrl+R`, restart DSH; browser tab `F5`). `typeof __DSH_ATTENTION_NOTIFY__` in DevTools confirms load |
| `__DSH_ATTENTION_NOTIFY__.selftest()` resolves `false` | page→host channel down (route missing or wrong origin) | check `GET /attention-notify/ping`; reload the bundle |
| no card, `{"ok":true,"helper":false}` | helper script missing or spawn failed | check `helper/alert-window.ps1` exists; run it by hand with `-LogFile` |
| text is blurry | process is DPI-unaware | keep `AttentionDpi::Enable()` before creating any form |
| Chinese copy shows as boxes | `.ps1` lost ASCII-only rule or JSON read without UTF-8 | keep `.ps1` ASCII-only; read JSON with `-Encoding UTF8` |
| route answers 404 | host half not loaded | reload the bundle |
| no toast fallback | OS notifications off / Focus Assist | expected; in-app card remains |

## Tuning

| want | file | symbol |
| --- | --- | --- |
| size, fonts, position | `helper/alert-window.ps1` | `S()`, `$cardWidth`, `$cardHeight` |
| repeat cadence / count | `lib/client.js` | `REFRESH_MS`, `MAX_REFRESHES` |
| done card lifetime / stack limit | `lib/client.js` | `DONE_LIFETIME_MS`, `MAX_CARDS` |
| copy (zh/en) | `lib/client.js` | `zh`, `en` dictionaries |

Client changes hot-reload in ~500 ms; `index.js` and `helper/` need a bundle
reload or an app restart.

## Hard limits

- **The always-on-top card is Windows-only.** Non-Windows platforms skip helper
  spawning and fall back to Web `Notification` + in-app card.
- Document Picture-in-Picture is not implemented by the bundled Electron
  (`InvalidStateError: Internal error: no window`).
- Host plugins run inside `ELECTRON_RUN_AS_NODE`, so there is no `BrowserWindow`
  API in `index.js`.

See [REFERENCE.md](REFERENCE.md) for wire format and implementation details.
