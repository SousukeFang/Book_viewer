import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

async function until(condition, label, timeout = 20_000) {
  const deadline = Date.now() + timeout
  let lastError
  while (Date.now() < deadline) {
    try {
      const result = await condition()
      if (result) return result
    } catch (error) { lastError = error }
    await delay(200)
  }
  throw new Error(`Timed out waiting for ${label}`, { cause: lastError })
}

const port = process.env.JIANYE_TEST_PORT || '9345'
const page = await until(async () => {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  return targets.find(target => target.type === 'page' && target.url === 'https://reader.jianye.test/index.html')
}, 'WebView2 startup', 45_000)

const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})
const pending = new Map()
let counter = 0
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data)
  const request = pending.get(message.id)
  if (!request) return
  pending.delete(message.id)
  if (message.error) request.reject(new Error(message.error.message))
  else request.resolve(message.result)
})
socket.addEventListener('close', () => {
  for (const request of pending.values()) request.reject(new Error('WebView2 closed'))
  pending.clear()
})
function send(method, params = {}) {
  const id = ++counter
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description)
  return result.result.value
}
async function key(value, code, windowsVirtualKeyCode) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: value, code, windowsVirtualKeyCode })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: value, code, windowsVirtualKeyCode })
}

try {
  await until(() => evaluate("!!document.querySelector('.hero-button')"), 'library bridge')
  await send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
  assert.equal(await evaluate('window.isSecureContext'), true)
  assert.equal(await evaluate(`(async () => {
    const data = await window.jianye.read('guide', 0, 5)
    return new TextDecoder().decode(data)
  })()`), '%PDF-')
  await evaluate("document.querySelector('.hero-button').click()")
  const restart = process.argv[2] === 'restart'
  const spread = restart ? '3–4 / 6' : '1–2 / 6'
  try {
    await until(() => evaluate(`document.querySelector('.reader-status')?.textContent === '${spread}'`),
      'rendered PDF spread')
  } catch (error) {
    error.message += '\n' + await evaluate('document.body.innerText')
    throw error
  }
  assert.equal(await evaluate("document.querySelectorAll('.pdf-page').length"), 2)
  if (!restart) {
    await key('ArrowRight', 'ArrowRight', 39)
    await until(() => evaluate("document.querySelector('.reader-status')?.textContent === '3–4 / 6'"), 'keyboard turn')
    await key('b', 'KeyB', 66)
  }
  await until(() => evaluate("!!document.querySelector('[aria-label=\"移除此页书签\"]')"), 'bookmark')
  console.log(restart ? 'Native restart restored the saved spread and bookmark.' : 'Native WebView2 rendered, turned and bookmarked the PDF.')
  await evaluate('void window.jianye.quit()').catch(() => {})
} finally {
  socket.close()
}
