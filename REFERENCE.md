# dsh-attention-notify — reference

Long-form notes for maintainers. The task-level instructions live in
[SKILL.md](SKILL.md).

## Wire format

`POST /attention-notify/notify` — `content-type: text/plain` (avoids a preflight
and keeps Node's body forwarding simple). Body is JSON:

| field | cap | meaning |
| --- | --- | --- |
| `key` | 120 | pending interaction key or transient `done:...` key |
| `sessionId` | 120 | originating session id for `uiWorkspace.openSession` |
| `queueIndex` | 1..999 | 1-based position in the active alert queue |
| `queueTotal` | 1..999 | total active alerts in the queue |
| `title` | 200 | session title (or the localized "untitled") |
| `body` | 600 | the detail line |
| `kind` | — | `approval` \| `question` \| `plan-review` \| `done` |
| `kindLabel` | 80 | localized kind heading |
| `openLabel` | 40 | primary action button label |
| `dismissLabel` | 40 | dismiss button label |
| `theme` | — | `{ bg, text, muted, border, accent }` CSS color strings |

Other endpoints:

- `POST /attention-notify/clear` overwrites `alert.json` with `{"seq":N,"visible":false}`.
- `GET /attention-notify/ping` answers `{"ok":true,"helper":<bool>}`.
- `GET /attention-notify/take-actions` drains `action-*.json` files written by the helper and answers `{"ok":true,"actions":[...]}`.

Bodies are capped at 16 KiB (`MAX_BODY_BYTES`), and empty `title + body` requests
are rejected with 400.

## Host half (`index.js`)

- `inject: ['webServer']`, registers a `prefix` route `/attention-notify`.
- Exports `createHost(ctx, options)` (used by `apply(ctx)` and `tests/host.test.mjs`).
- Spawns `powershell.exe -File helper/alert-window.ps1 -AlertFile ... -StopFile ... -OwnerPid ... -ActionDir ...` once on the first alert (Windows only); respawns on the next alert if it exits.
- Writes `%TEMP%\dsh-attention-notify\alert.json` atomically (temp sibling + `renameSync`) with a monotonic `seq`.
- Drains `action-*.json` files on `GET /attention-notify/take-actions`.
- On dispose: removes the route, writes `stop`, kills the child, deletes `alert.json` and leftover `action-*.json` files.

## Browser half (`lib/client.js`)

- Bundled as a lazy `window.__ModuleLoader__.load({ id, factory })` factory; `require('react')` only.
- `inject: ['slots', 'sessions', 'uiSession', 'uiSession.sessionStatus', 'locale']`.
- Registers `shell.overlay` via `ctx.slots.inject('shell.overlay', ...)`.
- Reads `ctx.uiSession.sessionStatus` through `useSyncExternalStore`.
- Maintains an ordered queue (`pending` blockers ahead of transient `done` pings):
  - Pending alerts stay active until settled in `sessionStatus` or acknowledged by the user (`acknowledged` set).
  - Unacknowledged pending alerts re-announce every `REFRESH_MS` (30 s) up to `MAX_REFRESHES` (3).
  - `done` pings auto-retire after `DONE_LIFETIME_MS` (12 s) and hide the host window when the queue becomes empty.
- Polls `GET /attention-notify/take-actions` every `ACTION_POLL_MS` (750 ms) only while the native window is active.
- `openSession(ctx, sessionId)` calls `ctx.get('uiWorkspace')?.openSession?.(sessionId)` plus `window.focus()`; used by both native `open` actions and fallback `Notification.onclick`.
- Audio cues: two-note sine chime (`880 Hz`, `1174.66 Hz`) for `approval`/`question`/`plan-review`; softer single-note chime (`659.25 Hz`) for `done`.

## Helper (`helper/alert-window.ps1`)

- Separate WinForms process with `WS_EX_TOPMOST | WS_EX_TOOLWINDOW` and `ShowWithoutActivation = true`.
- Calls `AttentionDpi::Enable()` (Per-Monitor V2) before creating any WinForms controls, and scales coordinates via `S()`.
- Draws a 1 px border from `theme.border` (alpha-blending `rgba(...)` onto `theme.bg`), and adapts the secondary button fill/hover color to background luminance so both dark and light themes render cleanly.
- Displays `(queueIndex/queueTotal)` in `kindLabel` when `queueTotal > 1`.
- Pressing `Esc` (when focused) or clicking Dismiss writes an atomic BOM-less UTF-8 `action-*.json` (`action: "dismiss"`) and hides the form; clicking Open writes `action: "open"`, raises the DSH window, and hides the form.
- Remains ASCII-only so Windows PowerShell 5.1 reads it safely without a BOM.

## Testing

- `tests/render.test.mjs`: runs `lib/client.js` with a virtual clock and hooks runtime, verifying detection, queueing, `take-actions`, 30 s refresh cap (×3), 12 s `done` retirement, `openSession`, `Notification.onclick`, chime counts, and fallback rendering.
- `tests/host.test.mjs`: tests `createHost` against an isolated temp dir for all HTTP routes, validation, atomic `alert.json` writes, chronological `action-*.json` draining, and dispose cleanup.
