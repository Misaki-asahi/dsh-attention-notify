/**
 * Headless check of the browser half without React or a browser.
 *
 * The bundle is evaluated against a minimal hooks runtime and virtual clock
 * so detection, host-window queueing, 30s repeats, 12s completion retirement,
 * action polling, OS notification click-to-open, and fallback rendering are all
 * exercised deterministically.
 *
 * Run with: node tests/render.test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = fs.readFileSync(path.join(here, '..', 'lib', 'client.js'), 'utf8')

// ---------------------------------------------------------------- fake platform

/** A tiny external store, matching the getSnapshot/subscribe contract React expects. */
function createStore(initial) {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(next) {
      value = next
      for (const listener of [...listeners]) listener()
    }
  }
}

const sessionList = createStore({
  phase: 'ready',
  ids: ['s1', 's2'],
  byId: { s1: { id: 's1', title: '夜间重构' }, s2: { id: 's2', title: '接口联调' } }
})
const sessionStatus = createStore(new Map())

const audio = { contexts: 0, oscillators: 0 }
const focusCalls = { count: 0 }
const openedSessions = []

/** Virtual clock & timer queue for deterministic interval/timeout testing. */
let fakeNow = 1_700_000_000_000
let nextTimerId = 1
const timers = new Map()

class FakeDate extends Date {
  constructor(...args) {
    super(...(args.length === 0 ? [fakeNow] : args))
  }
  static now() {
    return fakeNow
  }
}

function scheduleTimer(fn, ms, repeat) {
  const id = nextTimerId++
  const delay = Math.max(0, Number(ms) || 0)
  timers.set(id, { id, fn, delay, at: fakeNow + delay, repeat })
  return id
}

function cancelTimer(id) {
  timers.delete(id)
}

/** Host-route traffic and queued native button actions. */
const nativeCalls = []
let nativeMode = 'ok'
let pendingActions = []

globalThis.fetch = async (url, options) => {
  nativeCalls.push({ url, body: options?.body })
  if (nativeMode === 'fail') throw new Error('host route unavailable')
  if (url === '/attention-notify/take-actions') {
    const actions = pendingActions
    pendingActions = []
    return { ok: true, json: async () => ({ ok: true, actions }) }
  }
  if (nativeMode === 'no-helper') return { ok: true, json: async () => ({ ok: true, helper: false }) }
  return { ok: true, json: async () => ({ ok: true, helper: true }) }
}

class FakeAudioContext {
  constructor() {
    audio.contexts += 1
    this.state = 'running'
    this.currentTime = 0
    this.destination = {}
  }
  createOscillator() {
    audio.oscillators += 1
    return { type: '', frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} }
  }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }
  }
  resume() {
    this.state = 'running'
    return Promise.resolve()
  }
}

let loaded
const windowStub = {
  __ModuleLoader__: { load: (definition) => (loaded = definition) },
  AudioContext: FakeAudioContext,
  addEventListener() {},
  removeEventListener() {},
  setTimeout: (fn, ms) => scheduleTimer(fn, ms, false),
  clearTimeout: (id) => cancelTimer(id),
  setInterval: (fn, ms) => scheduleTimer(fn, ms, true),
  clearInterval: (id) => cancelTimer(id),
  focus: () => {
    focusCalls.count += 1
  }
}
const documentStub = {
  visibilityState: 'visible',
  title: '',
  hasFocus: () => false,
  body: { hasAttribute: () => false, appendChild() {} },
  documentElement: { style: { setProperty() {} }, setAttribute() {} },
  createElement: () => ({ style: {}, remove() {} })
}

const systemNotifications = []
globalThis.Notification = class FakeNotification {
  static permission = 'granted'
  constructor(title, options) {
    this.title = title
    this.options = options
    this.closed = false
    systemNotifications.push(this)
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.onclose?.()
  }
}

// ---------------------------------------------------------------- hooks runtime

let cursor = 0
let effects = []
let dirty = false
const state = []
const refs = []
const effectRecords = []
const subscriptions = new Map()

function depsEqual(prev, next) {
  if (!prev || !next || prev.length !== next.length) return false
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return false
  }
  return true
}

const ReactStub = {
  createElement(type, props, ...children) {
    const merged = { ...(props ?? {}) }
    if (children.length === 1) merged.children = children[0]
    else if (children.length > 1) merged.children = children
    return { type, props: merged }
  },
  useState(initial) {
    const index = cursor++
    if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial
    return [
      state[index],
      (next) => {
        const value = typeof next === 'function' ? next(state[index]) : next
        if (Object.is(value, state[index])) return
        state[index] = value
        dirty = true
      }
    ]
  },
  useRef(initial) {
    const index = cursor++
    if (!(index in refs)) refs[index] = { current: initial }
    return refs[index]
  },
  useCallback(fn) {
    cursor += 1
    return fn
  },
  useEffect(fn, deps) {
    const index = cursor++
    const prev = effectRecords[index]
    if (!prev || deps === undefined || !depsEqual(prev.deps, deps)) {
      effects.push({ index, fn, deps })
    }
  },
  useSyncExternalStore(subscribe, getSnapshot) {
    const index = cursor++
    if (!subscriptions.has(index)) {
      subscriptions.set(
        index,
        subscribe(() => {
          dirty = true
        })
      )
    }
    return getSnapshot()
  }
}

// ---------------------------------------------------------------- load the bundle

new Function('window', 'document', 'Date', 'setTimeout', source)(windowStub, documentStub, FakeDate, windowStub.setTimeout)
assert.equal(loaded.id, 'dsh-attention-notify', 'bundle registers under its package id')

const registrations = []
const localeDictionaries = []
const ctx = {
  effect: (fn) => fn(),
  get: (name) => {
    if (name === 'uiWorkspace') {
      return {
        openSession: (sessionId) => openedSessions.push(sessionId)
      }
    }
    return undefined
  },
  locale: {
    register: (namespace, dictionaries) => {
      localeDictionaries.push({ namespace, dictionaries })
      return () => {}
    }
  },
  slots: {
    inject: (_owner, register) => {
      register()
      return () => {}
    },
    register: (options, component) => {
      registrations.push({ options, component })
      return () => {}
    }
  },
  sessions: { list: sessionList },
  uiSession: { sessionStatus }
}

const plugin = loaded.factory((specifier) => {
  assert.equal(specifier, 'react', 'the bundle only requires react from the platform table')
  return ReactStub
})
assert.deepEqual(plugin.inject, ['slots', 'sessions', 'uiSession', 'uiSession.sessionStatus', 'locale'])
plugin.apply(ctx)

assert.equal(localeDictionaries.length, 1, 'plugin registers its dictionaries once')
assert.deepEqual(
  Object.keys(localeDictionaries[0].dictionaries.en).sort(),
  Object.keys(localeDictionaries[0].dictionaries.zh).sort(),
  'zh and en dictionaries cover the same keys'
)
assert.equal(registrations.length, 1, 'plugin registers exactly one slot entry')
assert.equal(registrations[0].options.name, 'shell.overlay')
assert.equal(registrations[0].options.id, 'attention-notify')

const t = (key, values) => {
  const template = localeDictionaries[0]?.dictionaries.zh?.[key] ?? key
  if (!values) return template
  return template.replace(/\{(\w+)\}/gu, (match, name) => (name in values ? String(values[name]) : match))
}

/** Render until the hook state settles, then return the tree. */
function render() {
  let tree = null
  for (let pass = 0; pass < 40; pass += 1) {
    cursor = 0
    effects = []
    dirty = false
    tree = registrations[0].component({ t })
    for (const effect of effects) {
      const prev = effectRecords[effect.index]
      if (prev && typeof prev.cleanup === 'function') prev.cleanup()
      const cleanup = effect.fn()
      effectRecords[effect.index] = { deps: effect.deps, cleanup }
    }
    if (!dirty) break
  }
  return tree
}

/** Flush microtasks and re-render. */
async function settle() {
  let tree = null
  for (let pass = 0; pass < 6; pass += 1) {
    await new Promise((resolve) => queueMicrotask(resolve))
    tree = render()
  }
  return tree
}

/** Advance virtual clock by ms, firing due timers in order and flushing React effects. */
async function advance(ms) {
  const target = fakeNow + ms
  while (true) {
    let earliest = null
    for (const entry of timers.values()) {
      if (entry.at <= target && (earliest === null || entry.at < earliest.at)) earliest = entry
    }
    if (earliest === null) break
    fakeNow = earliest.at
    if (earliest.repeat) {
      earliest.at = fakeNow + earliest.delay
    } else {
      timers.delete(earliest.id)
    }
    earliest.fn()
    await settle()
  }
  fakeNow = target
  return settle()
}

/** Flatten a rendered tree into its text and its <button> props. */
function collect(node, out) {
  if (node === null || node === undefined || node === false) return out
  if (typeof node === 'string' || typeof node === 'number') {
    out.text += String(node)
    return out
  }
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out)
    return out
  }
  if (typeof node.type === 'function') return collect(node.type(node.props), out)
  if (node.type === 'style') return out
  if (node.type === 'button') out.buttons.push(node.props)
  collect(node.props?.children, out)
  return out
}

function inspect(tree) {
  const out = { text: '', buttons: [] }
  if (tree === null) return out
  collect(tree, out)
  return out
}

const buttonByText = (view, text) => view.buttons.find((button) => button.children === text)
const buttonByTitle = (view, title) => view.buttons.find((button) => button.title === title)
const callsTo = (suffix) => nativeCalls.filter((call) => call.url === suffix)

// ---------------------------------------------------------------- scenarios

assert.equal(render(), null, 'renders nothing while no request is pending')
assert.equal(audio.oscillators, 0, 'silent while nothing is pending')

// 1. An approval arrives: the host window owns it, with sessionId & queue metadata.
sessionStatus.set(
  new Map([
    ['s1', { running: true, pendingInteraction: { kind: 'approval', key: 'approval:1', toolName: 'pwsh', reason: 'Write outside the workspace' } }]
  ])
)
let tree = await settle()
assert.equal(tree, null, 'the native window replaces the in-page card')
assert.equal(audio.oscillators, 2, 'the two-note chime plays once')
assert.equal(callsTo('/attention-notify/notify').length, 1, 'the host is asked to show the alert')
let body = JSON.parse(callsTo('/attention-notify/notify')[0].body)
assert.equal(body.title, '夜间重构')
assert.equal(body.kind, 'approval')
assert.equal(body.key, 'approval:1')
assert.equal(body.sessionId, 's1')
assert.equal(body.queueIndex, 1)
assert.equal(body.queueTotal, 1)
assert.ok(body.theme !== undefined, 'the resolved theme travels with the alert')
assert.match(body.body, /pwsh/u)
assert.equal(systemNotifications.length, 0, 'no OS toast when the host accepted the alert')
assert.ok(focusCalls.count >= 1, 'an unfocused window is pulled forward')

// 2. Duplicate / unrelated status updates >5s later must not re-chime an already active request.
fakeNow += 6_000
sessionStatus.set(
  new Map([
    ['s1', { running: true, pendingInteraction: { kind: 'approval', key: 'approval:1', toolName: 'pwsh', reason: 'Write outside the workspace' } }]
  ])
)
tree = await settle()
assert.equal(audio.oscillators, 2, 'an already-active request stays quiet on status re-emission')
assert.equal(callsTo('/attention-notify/notify').length, 1, 'no duplicate notify on status re-emission')

// 3. A second session asks a question: queue updates to 1/2 and pushes s2 to native window.
fakeNow += 1_000
sessionStatus.set(
  new Map([
    ['s1', { running: true, pendingInteraction: { kind: 'approval', key: 'approval:1', toolName: 'pwsh' } }],
    [
      's2',
      { running: true, pendingInteraction: { kind: 'question', key: 'question:s2:c1', questions: [{ id: 'q1', question: '要保留旧的接口吗？' }] } }
    ]
  ])
)
tree = await settle()
assert.equal(tree, null, 'both requests stay on the native surface')
assert.equal(callsTo('/attention-notify/notify').length, 2, 'each request reaches the host window')
body = JSON.parse(callsTo('/attention-notify/notify').at(-1).body)
assert.equal(body.key, 'question:s2:c1')
assert.equal(body.sessionId, 's2')
assert.equal(body.queueIndex, 1)
assert.equal(body.queueTotal, 2)
assert.equal(audio.oscillators, 4, 'the question rings once more')

// 4. Dismissing s2 from the native window advances the queue to s1 (1/1) and stops refreshes for s2.
pendingActions.push({ action: 'dismiss', key: 'question:s2:c1', sessionId: 's2' })
await advance(750)
body = JSON.parse(callsTo('/attention-notify/notify').at(-1).body)
assert.equal(body.key, 'approval:1', 'dismissing head promotes the next queued alert')
assert.equal(body.queueIndex, 1)
assert.equal(body.queueTotal, 1)
assert.equal(audio.oscillators, 4, 'promoting next queued alert does not ring again')

// 5. Pending alerts stay past 22s and re-announce at 30s intervals up to 3 times.
const notifyBeforeRefresh = callsTo('/attention-notify/notify').length
await advance(30_000)
assert.equal(callsTo('/attention-notify/notify').length, notifyBeforeRefresh + 1, 'pending alert refreshes at 30s')
assert.equal(audio.oscillators, 6, 'refresh plays the chime')
await advance(30_000)
assert.equal(callsTo('/attention-notify/notify').length, notifyBeforeRefresh + 2, 'pending alert refreshes a second time at 60s')
await advance(30_000)
assert.equal(callsTo('/attention-notify/notify').length, notifyBeforeRefresh + 3, 'pending alert refreshes a third time at 90s')
await advance(30_000)
assert.equal(callsTo('/attention-notify/notify').length, notifyBeforeRefresh + 3, 'refresh stops after MAX_REFRESHES (3)')

// 6. Clicking "open" on the native window jumps to s1 and clears the native window.
const clearsBeforeOpen = callsTo('/attention-notify/clear').length
pendingActions.push({ action: 'open', key: 'approval:1', sessionId: 's1' })
await advance(750)
assert.deepEqual(openedSessions, ['s1'], 'native open action switches to the alert session')
assert.equal(callsTo('/attention-notify/clear').length, clearsBeforeOpen + 1, 'opening the last alert clears the native window')

// Reset pending status before testing fallback mode.
sessionStatus.set(new Map())
await settle()

// 7. With the host route down, the themed in-page card and the OS toast take over; clicking toast opens session.
nativeMode = 'fail'
sessionStatus.set(
  new Map([['s1', { running: true, pendingInteraction: { kind: 'approval', key: 'approval:2', toolName: 'fs' } }]])
)
tree = await settle()
let view = inspect(tree)
assert.match(view.text, /需要审批/u, 'the fallback card carries the alert')
assert.match(view.text, /夜间重构/u)
assert.ok(buttonByText(view, '切回会话'), 'fallback card shows session jump button')
assert.equal(systemNotifications.length, 1, 'the OS toast is the fallback channel')
assert.equal(systemNotifications[0].title, '需要审批')
assert.equal(systemNotifications[0].options.silent, true, 'the in-app chime is the only sound')

// Clicking the OS toast opens the session and clears the card.
systemNotifications[0].onclick()
tree = render()
assert.equal(tree, null, 'clicking OS toast dismisses the card')
assert.deepEqual(openedSessions, ['s1', 's1'], 'notification.onclick triggers openSession')
assert.equal(systemNotifications[0].closed, true, 'clicking OS toast closes the notification')

// 8. A settled request closes its OS notification automatically.
sessionStatus.set(
  new Map([['s2', { running: true, pendingInteraction: { kind: 'question', key: 'question:s2:c2', questions: [{ id: 'q2', question: '继续吗？' }] } }]])
)
tree = await settle()
assert.equal(systemNotifications.length, 2)
sessionStatus.set(new Map())
tree = await settle()
assert.equal(tree, null, 'nothing pending leaves no card')
assert.equal(systemNotifications[1].closed, true, 'a settled request closes its native notification')

// 9. Every alert chimes (no mute switch) and plan-review uses question style.
sessionStatus.set(
  new Map([['s2', { running: true, pendingInteraction: { kind: 'plan-review', key: 'question:s2:c3', questions: [{ id: 'q3', question: '计划 A' }] } }]])
)
tree = await settle()
view = inspect(tree)
assert.equal(buttonByTitle(view, '静音提示音'), undefined, 'the card offers no mute toggle')
assert.match(view.text, /计划等待确认/u)

const dismissButton = buttonByTitle(view, '关闭提醒')
assert.ok(dismissButton, 'the dismiss button is offered')
dismissButton.onClick()
tree = render()
assert.equal(tree, null, 'dismissing the last card empties the overlay')

// 10. A turn that finishes elsewhere pings once with a softer single-note chime, and retires after 12s.
nativeMode = 'ok'
sessionStatus.set(new Map([['s1', { running: true }]]))
await settle()
const oscBeforeDone = audio.oscillators
const clearsBeforeDone = callsTo('/attention-notify/clear').length
sessionStatus.set(new Map([['s1', { running: false }]]))
tree = await settle()
assert.equal(tree, null, 'the native window owns the completion ping')
assert.equal(audio.oscillators - oscBeforeDone, 1, 'done ping plays a single soft note')
const completion = JSON.parse(callsTo('/attention-notify/notify').at(-1).body)
assert.equal(completion.kind, 'done')
assert.equal(completion.sessionId, 's1')
assert.equal(completion.title, '夜间重构')
assert.match(completion.kindLabel, /已完成/u)

// After 12s, the transient done card retires and clears the host window.
await advance(12_000)
assert.equal(callsTo('/attention-notify/clear').length, clearsBeforeDone + 1, 'done card clears the host window after 12s')

// 11. Pending blockers remain prioritized ahead of transient done pings.
sessionStatus.set(
  new Map([
    ['s1', { running: true, pendingInteraction: { kind: 'approval', key: 'approval:3', toolName: 'pwsh' } }],
    ['s2', { running: true }]
  ])
)
await settle()
sessionStatus.set(
  new Map([
    ['s1', { running: true, pendingInteraction: { kind: 'approval', key: 'approval:3', toolName: 'pwsh' } }],
    ['s2', { running: false }]
  ])
)
await settle()
const headAfterDone = JSON.parse(callsTo('/attention-notify/notify').at(-1).body)
assert.equal(headAfterDone.key, 'approval:3', 'pending approval stays ahead of transient done ping')
assert.equal(headAfterDone.queueTotal, 2)

console.log('ok - render tests passed (queue, 30s refresh, 12s done retirement, openSession, fallback)')
process.exit(0)
