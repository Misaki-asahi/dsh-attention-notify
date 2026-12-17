window.__ModuleLoader__.load({
  id: 'dsh-attention-notify',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace owned by this plugin. */
    const NS = 'attention-notify'
    /** Minimum gap between two announcements of the same request key. */
    const REPEAT_GUARD_MS = 5_000
    /** At most this many cards stack in the fallback page overlay. */
    const MAX_CARDS = 4
    /** A pending request still unacknowledged this long re-announces itself once. */
    const REFRESH_MS = 30_000
    /** How many extra announcements one pending request may produce. */
    const MAX_REFRESHES = 3
    /** How long a "turn finished" card stays before it retires itself. */
    const DONE_LIFETIME_MS = 12_000
    /** How often the page drains button clicks from the native helper window. */
    const ACTION_POLL_MS = 750

    /** Simplified Chinese dictionary. */
    const zh = {
      'approval.title': '需要审批',
      'approval.detail': '工具 {tool} 请求越权执行',
      'approval.detailGeneric': '有一次性权限请求等待你允许或拒绝',
      'approval.detailWithReason': '工具 {tool}：{reason}',
      'question.title': '等待你的选择',
      'question.detailFallback': '回到会话里选择选项或填写回答',
      'plan.title': '计划等待确认',
      'plan.detail': '查看计划，选择批准或要求修改',
      'done.title': '已完成',
      'done.detail': '这一轮回复已结束，可以回来看了',
      'session.untitled': '未命名会话',
      'action.open': '切回会话',
      'action.focusApp': '切回 DSH',
      'action.ack': '知道了',
      'action.dismiss': '关闭提醒'
    }

    /** English dictionary, checked against the Chinese key set. */
    const en = {
      'approval.title': 'Approval needed',
      'approval.detail': 'Tool {tool} requests privileged execution',
      'approval.detailGeneric': 'A one-time permission request needs allow or reject',
      'approval.detailWithReason': 'Tool {tool}: {reason}',
      'question.title': 'Waiting for your choice',
      'question.detailFallback': 'Return to the session to pick an option or answer',
      'plan.title': 'Plan awaiting review',
      'plan.detail': 'Open the plan to approve it or request changes',
      'done.title': 'Turn finished',
      'done.detail': 'The reply is done — come back when you like',
      'session.untitled': 'Untitled session',
      'action.open': 'Open session',
      'action.focusApp': 'Back to DSH',
      'action.ack': 'Got it',
      'action.dismiss': 'Dismiss'
    }

    /**
     * Card chrome, expressed through host theme tokens with literal fallbacks.
     */
    const CSS = `
.dan-card{pointer-events:auto;position:relative;display:flex;flex-direction:column;gap:5px;padding:13px 14px 12px;border-radius:var(--dsw-radius-xl, 14px);border:1px solid var(--dsw-alias-border-l3, rgba(0,0,0,.08));background:var(--dsw-specific-input-major, var(--dsw-alias-bg-base, #fff));box-shadow:var(--dsw-shadow-lv2, 0 10px 30px rgba(0,0,0,.18));overflow:hidden;animation:dan-in 240ms cubic-bezier(.22,1,.36,1)}
.dan-card *{box-sizing:border-box}
.dan-bar{position:absolute;inset:0 0 auto;height:3px;background:var(--dsw-alias-state-warn-primary,#e08b1a)}
.dan-head{display:flex;align-items:center;gap:8px;min-height:22px}
.dan-spacer{flex:1 1 auto}
.dan-dot{flex:none;width:8px;height:8px;border-radius:999px;background:var(--dsw-alias-state-warn-primary,#e08b1a);animation:dan-pulse 1.8s ease-in-out infinite}
.dan-kind{font-size:12px;font-weight:600;line-height:16px;letter-spacing:.2px;color:var(--dsw-alias-state-warn-primary,#e08b1a)}
.dan-title{font-size:14px;font-weight:600;line-height:20px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dan-detail{font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.dan-foot{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:4px}
.dan-btn{font:inherit;font-size:12px;line-height:18px;padding:3px 12px;border-radius:999px;border:1px solid var(--dsw-alias-border-l3, rgba(0,0,0,.12));background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dan-btn:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05));color:var(--dsw-alias-label-primary)}
.dan-btn-primary{border-color:transparent;background:var(--dsw-alias-state-warn-primary,#e08b1a);color:#fff}
.dan-btn-primary:hover{background:var(--dsw-alias-state-warn-primary,#e08b1a);color:#fff;filter:brightness(1.06)}
.dan-iconbtn{flex:none;display:grid;place-items:center;width:22px;height:22px;padding:0;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1;cursor:pointer}
.dan-iconbtn:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05));color:var(--dsw-alias-label-primary)}
.dan-card[data-kind="question"] .dan-bar,.dan-card[data-kind="question"] .dan-dot{background:var(--dsw-alias-state-business-primary,#4d6bfe)}
.dan-card[data-kind="question"] .dan-kind{color:var(--dsw-alias-state-business-primary,#4d6bfe)}
.dan-card[data-kind="question"] .dan-btn-primary{background:var(--dsw-alias-state-business-primary,#4d6bfe)}
.dan-card[data-kind="done"] .dan-bar,.dan-card[data-kind="done"] .dan-dot{background:var(--dsw-alias-state-success-primary,#3fb950)}
.dan-card[data-kind="done"] .dan-kind{color:var(--dsw-alias-state-success-primary,#3fb950)}
.dan-card[data-kind="done"] .dan-btn-primary{background:var(--dsw-alias-state-success-primary,#3fb950)}
.dan-stack{position:fixed;top:calc(var(--dsh-frame-overlay-top, 20px) + 4px);right:18px;z-index:40;display:flex;flex-direction:column;gap:10px;width:340px;max-width:calc(100vw - 36px);pointer-events:none}
.dan-stack .dan-card{pointer-events:auto}
@keyframes dan-in{from{opacity:0;transform:translateY(-10px) scale(.98)}to{opacity:1;transform:none}}
@keyframes dan-pulse{0%,100%{opacity:1}50%{opacity:.4}}
@media (prefers-reduced-motion:reduce){.dan-card{animation:none}.dan-dot{animation:none}}
`

    /** Lazily created Web Audio context shared by every alert. */
    let audioContext

    /** Create the shared AudioContext once. */
    function ensureAudio() {
      if (audioContext) return audioContext
      try {
        const AudioCtor = window.AudioContext || window.webkitAudioContext
        if (typeof AudioCtor !== 'function') return undefined
        audioContext = new AudioCtor()
      } catch {
        audioContext = undefined
      }
      return audioContext
    }

    /**
     * Play an attention chime suited to the alert kind.
     * Approvals/questions use a two-note cue; turn-completion uses a softer single note.
     */
    function playChime(kind) {
      const context = ensureAudio()
      if (!context) return
      const notes =
        kind === 'done'
          ? [[659.25, 0, 0.32, 0.12]]
          : [
              [880, 0, 0.34, 0.2],
              [1174.66, 0.15, 0.5, 0.2]
            ]
      const ring = () => {
        try {
          const start = context.currentTime
          for (const [frequency, offset, duration, peak] of notes) {
            const oscillator = context.createOscillator()
            const gain = context.createGain()
            oscillator.type = 'sine'
            oscillator.frequency.setValueAtTime(frequency, start + offset)
            gain.gain.setValueAtTime(0.0001, start + offset)
            gain.gain.exponentialRampToValueAtTime(peak, start + offset + 0.02)
            gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + duration)
            oscillator.connect(gain)
            gain.connect(context.destination)
            oscillator.start(start + offset)
            oscillator.stop(start + offset + duration + 0.02)
          }
        } catch {
          /* an audio device changing mid-call must not break the notification */
        }
      }
      try {
        if (context.state === 'suspended') context.resume().then(ring, () => {})
        else ring()
      } catch {
        /* ignore */
      }
    }

    /** Collapse markup whitespace and cap one line of question text. */
    function summarize(text) {
      if (typeof text !== 'string') return ''
      const flat = text.replace(/\s+/gu, ' ').trim()
      return flat.length > 160 ? `${flat.slice(0, 157)}…` : flat
    }

    /** The first question's text, when the request carries one. */
    function firstQuestionText(pending) {
      const questions = pending && pending.questions
      if (!Array.isArray(questions) || questions.length === 0) return ''
      const first = questions[0]
      if (!first || typeof first !== 'object') return ''
      return summarize(first.question)
    }

    /** Read the session's title with a localized fallback. */
    function sessionTitleOf(sessionId, sessions, t) {
      const row = sessions && sessions.byId ? sessions.byId[sessionId] : undefined
      const rawTitle = row && typeof row.title === 'string' ? row.title.trim() : ''
      return rawTitle === '' ? t('session.untitled') : rawTitle
    }

    /** Normalize one pending interaction into a renderable notice. */
    function createNotice(pending, sessionId, sessions, t) {
      const kind = pending.kind === 'question' ? 'question' : pending.kind === 'plan-review' ? 'question' : 'approval'
      const sessionTitle = sessionTitleOf(sessionId, sessions, t)
      const isPlan = pending.kind === 'plan-review'
      let kindLabel = t('approval.title')
      let detail = t('approval.detailGeneric')
      if (kind === 'question') {
        kindLabel = isPlan ? t('plan.title') : t('question.title')
        detail = isPlan ? t('plan.detail') : firstQuestionText(pending) || t('question.detailFallback')
      } else {
        const tool = typeof pending.toolName === 'string' ? pending.toolName.trim() : ''
        const reason = typeof pending.reason === 'string' ? summarize(pending.reason) : ''
        if (tool && reason) detail = t('approval.detailWithReason', { tool, reason })
        else if (tool) detail = t('approval.detail', { tool })
      }
      return {
        key: pending.key,
        sessionId: typeof sessionId === 'string' ? sessionId : '',
        kind,
        kindLabel,
        sessionTitle,
        detail,
        openLabel: sessionId ? t('action.open') : t('action.focusApp'),
        dismissLabel: t('action.ack'),
        at: Date.now()
      }
    }

    /** Order pending blockers before transient turn-finished pings, newest first within each group. */
    function orderNotices(list) {
      return [...list].sort((a, b) => {
        const aDone = a.transient === true ? 1 : 0
        const bDone = b.transient === true ? 1 : 0
        if (aDone !== bDone) return aDone - bDone
        return b.at - a.at
      })
    }

    /**
     * Bring a Session to the front of the app.
     * `uiWorkspace.openSession` owns the main-view reference, so it is the only
     * supported way for another plugin to switch the main area.
     */
    function openSession(context, sessionId) {
      let opened = false
      if (typeof sessionId === 'string' && sessionId !== '') {
        let workspace
        try {
          workspace = typeof context.get === 'function' ? context.get('uiWorkspace') : undefined
        } catch {
          workspace = undefined
        }
        if (workspace && typeof workspace.openSession === 'function') {
          try {
            workspace.openSession(sessionId)
            opened = true
          } catch (error) {
            console.warn('[attention-notify] could not open the session:', error)
          }
        }
      }
      try {
        window.focus()
      } catch {
        /* ignore */
      }
      return opened
    }

    /**
     * Ask the host half to raise its always-on-top window. The page reaches it
     * over a relative path: a browser hits the local server directly, and the
     * desktop shell forwards unknown `dsh-app://` paths to that same server.
     * @param notice - the alert to show.
     * @param queueIndex - 1-based position in queue.
     * @param queueTotal - total active alerts in queue.
     * @returns whether the host accepted it.
     */
    async function notifyNative(notice, queueIndex = 1, queueTotal = 1) {
      try {
        const response = await fetch('/attention-notify/notify', {
          method: 'POST',
          headers: { 'content-type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({
            key: notice.key ?? '',
            sessionId: notice.sessionId ?? '',
            queueIndex,
            queueTotal,
            title: notice.sessionTitle,
            body: notice.detail,
            kind: notice.kind,
            kindLabel: notice.kindLabel,
            openLabel: notice.openLabel,
            dismissLabel: notice.dismissLabel,
            theme: readTheme(notice.kind)
          })
        })
        if (!response.ok) return false
        const payload = await response.json().catch(() => null)
        if (payload === null || payload.ok !== true) return false
        return payload.helper !== false
      } catch {
        return false
      }
    }

    /** Hide the host window once nothing is pending. */
    async function clearNative() {
      try {
        await fetch('/attention-notify/clear', { method: 'POST', body: '{}' })
      } catch {
        /* the host may be restarting; the window closes with it */
      }
    }

    /** Drain any pending button clicks made on the native helper window. */
    async function takeNativeActions() {
      try {
        const response = await fetch('/attention-notify/take-actions', { cache: 'no-store' })
        if (!response.ok) return []
        const payload = await response.json().catch(() => null)
        return payload && payload.ok === true && Array.isArray(payload.actions) ? payload.actions : []
      } catch {
        return []
      }
    }

    /** One stacked card, rendered by React inside the page. */
    function NoticeCard(props) {
      const { notice, t, onOpen, onDismiss } = props
      const canOpenSession = typeof notice.sessionId === 'string' && notice.sessionId !== ''
      return h(
        'div',
        { className: 'dan-card', 'data-kind': notice.kind, role: 'alert' },
        h('div', { className: 'dan-bar' }),
        h(
          'div',
          { className: 'dan-head' },
          h('span', { className: 'dan-dot', 'aria-hidden': 'true' }),
          h('span', { className: 'dan-kind' }, notice.kindLabel),
          h('span', { className: 'dan-spacer' }),
          h(
            'button',
            {
              type: 'button',
              className: 'dan-iconbtn',
              title: t('action.dismiss'),
              'aria-label': t('action.dismiss'),
              onClick: () => onDismiss(notice.key)
            },
            '✕'
          )
        ),
        h('div', { className: 'dan-title' }, notice.sessionTitle),
        h('div', { className: 'dan-detail' }, notice.detail),
        h(
          'div',
          { className: 'dan-foot' },
          canOpenSession
            ? [
                h(
                  'button',
                  { key: 'ack', type: 'button', className: 'dan-btn', onClick: () => onDismiss(notice.key) },
                  t('action.ack')
                ),
                h(
                  'button',
                  { key: 'open', type: 'button', className: 'dan-btn dan-btn-primary', onClick: () => onOpen(notice) },
                  t('action.open')
                )
              ]
            : h('button', { type: 'button', className: 'dan-btn dan-btn-primary', onClick: () => onDismiss(notice.key) }, t('action.ack'))
        )
      )
    }

    /**
     * Resolve one host theme token to a concrete colour string, so the native
     * card (a separate process with no access to the page's CSS variables) can
     * match the current light/dark theme.
     */
    function resolveToken(token, property, fallback) {
      try {
        const probe = document.createElement('div')
        probe.style.display = 'none'
        if (property.startsWith('border')) {
          probe.style.borderStyle = 'solid'
          probe.style.borderWidth = '1px'
        }
        probe.style[property] = `var(${token})`
        document.body.appendChild(probe)
        const value = window.getComputedStyle(probe)[property]
        probe.remove()
        return typeof value === 'string' && value !== '' && value !== 'rgba(0, 0, 0, 0)' ? value : fallback
      } catch {
        return fallback
      }
    }

    /** The palette the native card should paint itself with. */
    function readTheme(kind) {
      const accentToken =
        kind === 'question'
          ? '--dsw-alias-state-business-primary'
          : kind === 'done'
            ? '--dsw-alias-state-success-primary'
            : '--dsw-alias-state-warn-primary'
      return {
        bg: resolveToken('--dsw-specific-input-major', 'backgroundColor', '#1a1e29'),
        text: resolveToken('--dsw-alias-label-primary', 'color', '#f2f4f7'),
        muted: resolveToken('--dsw-alias-label-secondary', 'color', '#c6cde0'),
        border: resolveToken('--dsw-alias-border-l3', 'borderTopColor', 'rgba(255,255,255,0.12)'),
        accent: resolveToken(accentToken, 'color', kind === 'done' ? '#3fb950' : '#e08b1a')
      }
    }

    /**
     * Build the notifier over the client Session status source.
     * @param ctx - Client plugin context.
     * @returns the notifier, or null when the status source is unavailable.
     */
    function createAttentionNotifier(ctx) {
      const statusSource = ctx.uiSession ? ctx.uiSession.sessionStatus : undefined
      if (!statusSource || typeof statusSource.subscribe !== 'function') {
        console.warn('[attention-notify] uiSession.sessionStatus is unavailable; the overlay stays idle')
        return null
      }
      const listSource = ctx.sessions ? ctx.sessions.list : undefined
      const subscribeStatus = (listener) => statusSource.subscribe(listener)
      const getStatus = () => statusSource.getSnapshot()
      const subscribeSessions =
        listSource && typeof listSource.subscribe === 'function' ? (listener) => listSource.subscribe(listener) : () => () => {}
      const getSessions = () =>
        listSource && typeof listSource.getSnapshot === 'function' ? listSource.getSnapshot() : { byId: {} }

      /** Native OS notifications, keyed by notice key. */
      const systemNotifications = new Map()
      /** Extra announcements already spent per pending interaction. */
      const refreshes = new Map()
      /** Requests the user already acknowledged while still pending. */
      const acknowledged = new Set()
      let translate = (key) => key
      // Assigned by the mounted component, which owns the React state.
      let getNotices = () => []
      let setNoticesRef = () => {}
      let setNativeUp = () => {}

      const closeSystemNotification = (key) => {
        const notification = systemNotifications.get(key)
        if (notification === undefined) return
        systemNotifications.delete(key)
        try {
          notification.close()
        } catch {
          /* ignore */
        }
      }

      let hostWindowShown = false
      let lastNativeSignature = ''

      const retireHostWindow = () => {
        if (!hostWindowShown) return
        hostWindowShown = false
        lastNativeSignature = ''
        void clearNative()
      }

      /**
       * Post one native OS notification. A repeat replaces the previous toast
       * for the same request instead of stacking a second one.
       */
      const postSystemNotification = (notice) => {
        try {
          if (typeof Notification === 'undefined') return
          if (Notification.permission === 'denied') return
          const show = () => {
            try {
              closeSystemNotification(notice.key)
              const notification = new Notification(notice.kindLabel, {
                body: `${notice.sessionTitle} · ${notice.detail}`,
                tag: `dsh-attention-notify:${notice.key}`,
                silent: true,
                requireInteraction: true
              })
              notification.onclick = () => {
                handlers.open(notice)
              }
              notification.onclose = () => {
                if (systemNotifications.get(notice.key) === notification) systemNotifications.delete(notice.key)
              }
              systemNotifications.set(notice.key, notification)
            } catch (error) {
              console.warn('[attention-notify] system notification unavailable:', error)
            }
          }
          if (Notification.permission === 'granted') {
            show()
            return
          }
          Notification.requestPermission().then((permission) => {
            if (permission === 'granted') show()
          }, () => {})
        } catch {
          /* the in-window card remains the fallback channel */
        }
      }

      /**
       * Deliver the queue head to the native window, falling back to OS toasts
       * plus in-page cards when the host route or helper is unavailable.
       */
      const announceQueue = (queue, fallbackItems = []) => {
        if (queue.length === 0) {
          retireHostWindow()
          return
        }
        const head = queue[0]
        const signature = `${head.key}:${queue.length}`
        lastNativeSignature = signature
        hostWindowShown = true
        setNativeUp(true)
        const fallback = () => {
          hostWindowShown = false
          lastNativeSignature = ''
          setNativeUp(false)
          const targets = fallbackItems.length > 0 ? fallbackItems : [head]
          for (const item of targets) postSystemNotification(item)
        }
        notifyNative(head, 1, queue.length).then((delivered) => {
          if (!delivered) fallback()
        }, fallback)
      }

      /** Sync native window when queue head or length changed after removal/expiry. */
      const syncNativeAfterRemoval = (nextQueue) => {
        if (nextQueue.length === 0) {
          retireHostWindow()
          return
        }
        if (!hostWindowShown) return
        const head = nextQueue[0]
        const signature = `${head.key}:${nextQueue.length}`
        if (signature === lastNativeSignature) return
        announceQueue(nextQueue, [])
      }

      const removeNotice = (key, markAck) => {
        if (typeof key !== 'string' || key === '') return
        const current = getNotices()
        const target = current.find((notice) => notice.key === key)
        if (markAck && (!target || target.transient !== true)) acknowledged.add(key)
        closeSystemNotification(key)
        const nextQueue = current.filter((notice) => notice.key !== key)
        if (nextQueue.length !== current.length) setNoticesRef(nextQueue)
        syncNativeAfterRemoval(nextQueue)
      }

      const handlers = {
        open: (notice) => {
          const targetSessionId = notice && typeof notice.sessionId === 'string' ? notice.sessionId : ''
          const targetKey = notice && typeof notice.key === 'string' ? notice.key : ''
          openSession(ctx, targetSessionId)
          if (targetKey !== '') removeNotice(targetKey, true)
        },
        dismiss: (key) => {
          removeNotice(key, true)
        }
      }

      return {
        component(props) {
          translate = typeof props.t === 'function' ? props.t : (key) => zh[key] || key
          const status = React.useSyncExternalStore(subscribeStatus, getStatus)
          const sessions = React.useSyncExternalStore(subscribeSessions, getSessions)
          const [notices, setNotices] = React.useState([])
          const [nativeUp, setNativeUpState] = React.useState(false)
          const seen = React.useRef(new Map())
          const running = React.useRef(new Map())
          const live = React.useRef({ sessions, notices })

          live.current.sessions = sessions
          live.current.notices = notices
          getNotices = () => live.current.notices
          setNoticesRef = (next) => {
            live.current.notices = next
            setNotices(next)
          }
          setNativeUp = setNativeUpState

          const open = React.useCallback((notice) => {
            handlers.open(notice)
          }, [])

          const dismiss = React.useCallback((key) => {
            handlers.dismiss(key)
          }, [])

          // Detect newly pending interactions and finished turns, prune settled
          // notices, and keep the active queue synchronized with the native card.
          React.useEffect(() => {
            const now = Date.now()
            const pendingByKey = new Map()
            for (const [sessionId, state] of status) {
              const pending = state ? state.pendingInteraction : undefined
              if (!pending || typeof pending.key !== 'string') continue
              pendingByKey.set(pending.key, { pending, sessionId })
            }

            const activeNotices = live.current.notices
            const kept = activeNotices.filter((notice) =>
              notice.transient === true ? now - notice.at < DONE_LIFETIME_MS : pendingByKey.has(notice.key)
            )
            const activeKeys = new Set(kept.map((notice) => notice.key))

            for (const key of [...systemNotifications.keys()]) {
              const isTransient = kept.some((notice) => notice.key === key && notice.transient === true)
              if (!pendingByKey.has(key) && !isTransient) closeSystemNotification(key)
            }
            for (const key of [...refreshes.keys()]) {
              if (!pendingByKey.has(key)) refreshes.delete(key)
            }
            for (const key of [...seen.current.keys()]) {
              if (!pendingByKey.has(key)) seen.current.delete(key)
            }
            for (const key of [...acknowledged]) {
              if (!pendingByKey.has(key)) acknowledged.delete(key)
            }

            const fresh = []
            for (const [key, entry] of pendingByKey) {
              if (activeKeys.has(key) || acknowledged.has(key)) continue
              const announced = seen.current.get(key)
              if (announced !== undefined && now - announced < REPEAT_GUARD_MS) continue
              seen.current.set(key, now)
              fresh.push(createNotice(entry.pending, entry.sessionId, live.current.sessions, translate))
            }

            const mainSessionId = (() => {
              try {
                return ctx.uiSession && ctx.uiSession.current ? ctx.uiSession.current.getSnapshot()?.key : undefined
              } catch {
                return undefined
              }
            })()
            const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : false
            for (const [sessionId, state] of status) {
              const wasRunning = running.current.get(sessionId)
              const isRunning = state ? state.running === true : false
              running.current.set(sessionId, isRunning)
              if (wasRunning !== true || isRunning) continue
              if (sessionId === mainSessionId && focused) continue
              fresh.push({
                key: `done:${sessionId}:${String(now)}`,
                sessionId: typeof sessionId === 'string' ? sessionId : '',
                kind: 'done',
                kindLabel: translate('done.title'),
                sessionTitle: sessionTitleOf(sessionId, live.current.sessions, translate),
                detail: translate('done.detail'),
                openLabel: translate('action.open'),
                dismissLabel: translate('action.ack'),
                at: now,
                transient: true
              })
            }

            const nextQueue = orderNotices([...fresh, ...kept])
            const listChanged =
              nextQueue.length !== activeNotices.length ||
              nextQueue.some((notice, index) => notice.key !== activeNotices[index]?.key)

            if (listChanged) {
              live.current.notices = nextQueue
              setNotices(nextQueue)
            }

            if (fresh.length === 0) {
              syncNativeAfterRemoval(nextQueue)
              return
            }

            playChime(nextQueue[0].kind)
            announceQueue(nextQueue, fresh)

            if (typeof document.hasFocus === 'function' && !document.hasFocus()) {
              try {
                window.focus()
              } catch {
                /* ignore */
              }
            }
          }, [status])

          // Retire transient "done" cards once their own DONE_LIFETIME_MS expires.
          React.useEffect(() => {
            const transients = notices.filter((notice) => notice.transient === true)
            if (transients.length === 0) return undefined
            const now = Date.now()
            const timers = transients.map((notice) =>
              window.setTimeout(
                () => {
                  removeNotice(notice.key, false)
                },
                Math.max(50, DONE_LIFETIME_MS - (now - notice.at))
              )
            )
            return () => {
              for (const timer of timers) window.clearTimeout(timer)
            }
          }, [notices])

          // Re-announce unacknowledged pending blockers every 30 s (up to 3 times).
          React.useEffect(() => {
            const timer = window.setInterval(() => {
              const current = live.current.notices
              const due = []
              for (const notice of current) {
                if (notice.transient === true || acknowledged.has(notice.key)) continue
                const spent = refreshes.get(notice.key) ?? 0
                if (spent >= MAX_REFRESHES) continue
                refreshes.set(notice.key, spent + 1)
                due.push(notice)
              }
              if (due.length === 0) return
              playChime(due[0].kind)
              announceQueue(current, due)
            }, REFRESH_MS)
            return () => window.clearInterval(timer)
          }, [])

          // Poll button actions from the native WinForms window while it is shown.
          React.useEffect(() => {
            if (!nativeUp) return undefined
            const poll = () => {
              takeNativeActions().then((actions) => {
                for (const item of actions) {
                  if (item.action === 'open') {
                    const matched = live.current.notices.find(
                      (notice) => (item.key && notice.key === item.key) || (item.sessionId && notice.sessionId === item.sessionId)
                    )
                    handlers.open(matched ?? { key: item.key, sessionId: item.sessionId })
                  } else if (item.action === 'dismiss') {
                    handlers.dismiss(item.key)
                  }
                }
              })
            }
            const timer = window.setInterval(poll, ACTION_POLL_MS)
            return () => window.clearInterval(timer)
          }, [nativeUp])

          // One surface at a time: while the host window is up it owns the
          // alert, and the themed in-page card exists only as its fallback.
          if (notices.length === 0 || nativeUp) return null
          const visibleStack = notices.slice(0, MAX_CARDS)
          return h(
            'div',
            { className: 'dan-stack', 'data-attention-notify': '', 'aria-live': 'polite' },
            h('style', { key: 'style' }, CSS),
            visibleStack.map((notice) =>
              h(NoticeCard, {
                key: notice.key,
                notice,
                t: translate,
                onOpen: open,
                onDismiss: dismiss
              })
            )
          )
        }
      }
    }

    /** Services this plugin needs before it can render. */
    const inject = ['slots', 'sessions', 'uiSession', 'uiSession.sessionStatus', 'locale']

    /**
     * Install dictionaries, unlock the chime on the first gesture, and register
     * the overlay entry.
     * @param ctx - Client root context.
     */
    function apply(ctx) {
      ctx.effect(
        () =>
          ctx.locale.register(NS, {
            zh,
            en
          }),
        'attention-notify: dictionaries'
      )

      const notifier = createAttentionNotifier(ctx)
      if (notifier === null) return

      // Autoplay policies keep a fresh AudioContext suspended until a user
      // gesture, so the first press or click unlocks the chime.
      ctx.effect(() => {
        const unlock = () => {
          const context = ensureAudio()
          if (context && context.state === 'suspended') context.resume().catch(() => {})
        }
        window.addEventListener('pointerdown', unlock, true)
        window.addEventListener('keydown', unlock, true)
        return () => {
          window.removeEventListener('pointerdown', unlock, true)
          window.removeEventListener('keydown', unlock, true)
        }
      }, 'attention-notify: gesture unlock')

      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register(
          {
            name: 'shell.overlay',
            id: 'attention-notify',
            order: 50,
            locale: NS
          },
          notifier.component
        )
      )

      // Manual smoke test: `__DSH_ATTENTION_NOTIFY__.test()` in the page console.
      try {
        window.__DSH_ATTENTION_NOTIFY__ = {
          test: () => {
            playChime('approval')
            try {
              if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                const notification = new Notification('审批与选择提醒', {
                  body: '这是一条测试提醒，说明系统通知与提示音通道正常。',
                  silent: true
                })
                notification.onclick = () => {
                  try {
                    window.focus()
                  } catch {
                    /* ignore */
                  }
                  notification.close()
                }
              }
            } catch (error) {
              console.warn('[attention-notify] test notification failed:', error)
            }
          },
          play: (kind = 'approval') => playChime(kind),
          /**
           * Prove the page→host channel end to end. Returns whether the host
           * accepted the alert, so a console check distinguishes "client half
           * missing" from "route missing".
           */
          selftest: async () => {
            const delivered = await notifyNative({
              key: 'selftest',
              sessionId: '',
              kind: 'approval',
              kindLabel: '需要审批',
              sessionTitle: '自检',
              detail: '这条来自 __DSH_ATTENTION_NOTIFY__.selftest()',
              openLabel: '切回 DSH',
              dismissLabel: '知道了'
            })
            playChime('approval')
            return delivered
          }
        }
      } catch {
        /* ignore */
      }
    }

    return { inject, apply }
  }
})
