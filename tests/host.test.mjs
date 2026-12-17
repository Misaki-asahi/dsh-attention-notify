/**
 * Unit tests for the host half (`index.js`): HTTP endpoints, atomic alert writes,
 * helper action draining, validation, and dispose cleanup.
 *
 * Run with: node tests/host.test.mjs
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHost } from '../index.js'

function createMockRequest(method, url, body) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.destroy = () => {}
  queueMicrotask(() => {
    if (body !== undefined) {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8')
      req.emit('data', buf)
    }
    req.emit('end')
  })
  return req
}

function createMockResponse() {
  let resolveDone
  const done = new Promise((resolve) => {
    resolveDone = resolve
  })
  return {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(chunk) {
      this.body = chunk ? String(chunk) : ''
      resolveDone({ status: this.status, headers: this.headers, json: JSON.parse(this.body || 'null') })
    },
    done
  }
}

async function invoke(handler, method, url, body) {
  const req = createMockRequest(method, url, body)
  const res = createMockResponse()
  handler(req, res)
  return res.done
}

const stateDir = mkdtempSync(join(tmpdir(), 'dan-host-test-'))
let registered
let effectCleanup
const spawned = []

const ctx = {
  logger: { warn: () => {} },
  webServer: {
    register: (route) => {
      registered = route
      return () => {
        registered = null
      }
    }
  },
  effect: (fn) => {
    effectCleanup = fn()
  }
}

const fakeSpawn = (cmd, args) => {
  const proc = new EventEmitter()
  proc.killed = false
  proc.kill = () => {
    proc.killed = true
  }
  spawned.push({ cmd, args, proc })
  return proc
}

try {
  createHost(ctx, { stateDir, platform: 'win32', spawn: fakeSpawn })
  assert.equal(registered.kind, 'prefix')
  assert.equal(registered.path, '/attention-notify')

  // 1. Ping before any alert shows helper: false.
  let res = await invoke(registered.handler, 'GET', '/attention-notify/ping')
  assert.equal(res.status, 200)
  assert.deepEqual(res.json, { ok: true, helper: false })

  // 2. Method / route guards.
  res = await invoke(registered.handler, 'DELETE', '/attention-notify/notify')
  assert.equal(res.status, 405)
  res = await invoke(registered.handler, 'POST', '/attention-notify/unknown', '{}')
  assert.equal(res.status, 404)
  res = await invoke(registered.handler, 'POST', '/attention-notify/notify', '{}')
  assert.equal(res.status, 400)
  res = await invoke(registered.handler, 'POST', '/attention-notify/notify', 'not-json')
  assert.equal(res.status, 400)
  res = await invoke(registered.handler, 'POST', '/attention-notify/notify', Buffer.alloc(17 * 1024, 'a'))
  assert.equal(res.status, 400)

  // 3. Notify spawns helper with ActionDir and writes alert.json atomically.
  res = await invoke(
    registered.handler,
    'POST',
    '/attention-notify/notify',
    JSON.stringify({
      key: 'approval:1',
      sessionId: 's1',
      queueIndex: 2,
      queueTotal: 3,
      title: '会话 A',
      body: '工具 pwsh 请求权限',
      kind: 'approval',
      kindLabel: '需要审批',
      openLabel: '切回会话',
      dismissLabel: '知道了',
      theme: {
        bg: '#ffffff',
        border: 'rgba(0, 0, 0, 0.12)',
        accent: '#e08b1a',
        invalid: 'javascript:alert(1)'
      }
    })
  )
  assert.equal(res.status, 200)
  assert.deepEqual(res.json, { ok: true, helper: true })
  assert.equal(spawned.length, 1)
  assert.ok(spawned[0].args.includes('-ActionDir'))
  assert.ok(spawned[0].args.includes(stateDir))

  const alert = JSON.parse(readFileSync(join(stateDir, 'alert.json'), 'utf8'))
  assert.equal(alert.seq, 1)
  assert.equal(alert.visible, true)
  assert.equal(alert.key, 'approval:1')
  assert.equal(alert.sessionId, 's1')
  assert.equal(alert.queueIndex, 2)
  assert.equal(alert.queueTotal, 3)
  assert.equal(alert.theme.bg, '#ffffff')
  assert.equal(alert.theme.border, 'rgba(0, 0, 0, 0.12)')
  assert.equal(alert.theme.invalid, undefined)

  // 4. take-actions drains action-*.json in chronological order and deletes files.
  writeFileSync(join(stateDir, 'action-0002.json'), JSON.stringify({ action: 'open', key: 'k2', sessionId: 's2' }))
  writeFileSync(join(stateDir, 'action-0001.json'), JSON.stringify({ action: 'dismiss', key: 'k1', sessionId: 's1' }))
  res = await invoke(registered.handler, 'GET', '/attention-notify/take-actions')
  assert.equal(res.status, 200)
  assert.deepEqual(res.json, {
    ok: true,
    actions: [
      { action: 'dismiss', key: 'k1', sessionId: 's1' },
      { action: 'open', key: 'k2', sessionId: 's2' }
    ]
  })
  assert.equal(existsSync(join(stateDir, 'action-0001.json')), false)
  assert.equal(existsSync(join(stateDir, 'action-0002.json')), false)

  // 5. Clear overwrites alert.json without body text.
  res = await invoke(registered.handler, 'POST', '/attention-notify/clear', '{}')
  assert.equal(res.status, 200)
  const cleared = JSON.parse(readFileSync(join(stateDir, 'alert.json'), 'utf8'))
  assert.equal(cleared.seq, 2)
  assert.equal(cleared.visible, false)
  assert.equal(cleared.body, undefined)

  // 6. Dispose cleans up route, stop file, helper process, alert.json, and action files.
  writeFileSync(join(stateDir, 'action-0003.json'), JSON.stringify({ action: 'dismiss', key: 'k3', sessionId: 's3' }))
  effectCleanup()
  assert.equal(registered, null)
  assert.equal(spawned[0].proc.killed, true)
  assert.equal(existsSync(join(stateDir, 'stop')), true)
  assert.equal(existsSync(join(stateDir, 'alert.json')), false)
  assert.equal(existsSync(join(stateDir, 'action-0003.json')), false)

  console.log('ok - host tests passed (routes, atomic alert write, take-actions, cleanup)')
} finally {
  rmSync(stateDir, { recursive: true, force: true })
}
