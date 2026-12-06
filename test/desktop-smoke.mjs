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

const fillsCover = `(() => {
  const image = document.querySelector('.book-card .cover-preview');
  if (!image?.naturalWidth) return false;
  const cover = image.closest('.book-visual').getBoundingClientRect();
  const bounds = image.getBoundingClientRect();
  return Math.abs(cover.width - bounds.width) < 1 &&
    Math.abs(cover.height - bounds.height) < 1 &&
    getComputedStyle(image).objectFit === 'cover' &&
    getComputedStyle(image.parentElement).boxShadow === 'none';
})()`

try {
  const mode = process.argv[2]
  const legacy = mode === 'legacy'
  const upgrade = mode === 'upgrade'
  await until(() => evaluate("!!document.querySelector('.hero-button')"), 'library bridge')
  await send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
  assert.equal(await evaluate('window.isSecureContext'), true)
  assert.equal(await evaluate(`(async () => {
    const data = await window.jianye.read('guide', 0, 5)
    return new TextDecoder().decode(data)
  })()`), '%PDF-')
  if (upgrade) {
    await until(() => evaluate(fillsCover), 'PDF first page fills the cover view')
    await evaluate(`(() => {
      window.__motions = [];
      new MutationObserver(records => {
        for (const record of records) for (const element of record.addedNodes) {
          if (element instanceof HTMLElement && element.matches('.page-curl, .turn-layer, .book-transition')) {
            window.__motions.push(element.className);
          }
        }
      }).observe(document.body, {childList: true, subtree: true});
      document.querySelector('[aria-label="列表展示"]').click();
    })()`)
    await until(() => evaluate("(async () => (await window.jianye.getLibrary()).settings.libraryView === 'list')()"),
      'persisted list setting')
    assert.equal(await evaluate("document.querySelector('.book-grid').dataset.view"), 'list')
    await until(() => evaluate(fillsCover), 'PDF first page fills the list thumbnail')
  }
  await evaluate("document.querySelector('.hero-button').click()")
  const restart = mode === 'restart' || upgrade
  const spread = restart ? '3–4 / 6' : '1–2 / 6'
  try {
    await until(() => evaluate(`document.querySelector('.reader-status')?.textContent === '${spread}'`),
      'rendered PDF spread')
  } catch (error) {
    error.message += '\n' + await evaluate('document.body.innerText')
    throw error
  }
  assert.equal(await evaluate("document.querySelectorAll('.pdf-page').length"), 2)
  await until(() => evaluate("!document.querySelector('.book-transition')"), 'reader animations to settle')
  if (!restart) {
    await key('ArrowRight', 'ArrowRight', 39)
    await until(() => evaluate("document.querySelector('.reader-status')?.textContent === '3–4 / 6'"), 'keyboard turn')
    await key('b', 'KeyB', 66)
  }
  await until(() => evaluate("!!document.querySelector('[aria-label=\"移除此页书签\"]')"), 'bookmark')
  if (legacy) {
    await until(() => evaluate("(async () => (await window.jianye.getLibrary()).reading.guide.locator.offset === 2)()"),
      'saved legacy position')
    console.log('The previous version is ready for an in-place upgrade while running.')
  }
  if (upgrade) {
    await until(() => evaluate("window.__motions.includes('book-transition') && !document.querySelector('.book-transition')"),
      'finished book opening animation')
    const fillsHeight = `[...document.querySelectorAll('.pdf-page')].every(page => {
      const rect = page.getBoundingClientRect();
      return Math.abs(rect.top) < 1 && Math.abs(rect.bottom - innerHeight) < 1 &&
        Math.abs(rect.width / rect.height - page.width / page.height) < .003;
    })`
    assert.equal(await evaluate(fillsHeight), true, 'PDF reaches both screen edges at its original aspect ratio')
    await key('=', 'Equal', 187)
    await until(() => evaluate(`(() => {
      const stage = document.querySelector('.reader .stage');
      const page = stage.querySelector('.pdf-page').getBoundingClientRect();
      return Math.abs(page.height - innerHeight * 1.1) < 1 && stage.scrollHeight > stage.clientHeight;
    })()`), 'zoomed PDF and scrollable overflow')
    await key('0', 'Digit0', 48)
    await until(() => evaluate(fillsHeight), 'reset to full height')
    await evaluate(`(() => {
      document.querySelector('.reader [aria-label="设置"]').click();
      const theme = [...document.querySelectorAll('dialog select')].find(select => select.querySelector('[value="dark"]'));
      theme.value = 'dark';
      theme.dispatchEvent(new Event('change'));
      document.querySelector('dialog').close();
    })()`)
    await until(() => evaluate("document.documentElement.dataset.theme === 'dark'"), 'dark theme')
    assert.equal(await evaluate(`[...document.querySelectorAll('.pdf-page')].every(page =>
      getComputedStyle(page).filter === 'none')`), true, 'PDF colors are preserved in the dark reader')
    for (const [effect, direction, target, animation] of [
      ['curl', 'Left', '1–2 / 6', 'page-curl'],
      ['slide', 'Right', '3–4 / 6', 'spread turn-layer'],
      ['fade', 'Left', '1–2 / 6', 'spread turn-layer'],
      ['instant', 'Right', '3–4 / 6', null],
    ]) {
      await evaluate(`(() => {
        document.querySelector('.reader [aria-label="设置"]').click();
        const select = [...document.querySelectorAll('dialog select')].find(select => select.querySelector('[value="curl"]'));
        select.value = '${effect}';
        select.dispatchEvent(new Event('change'));
        document.querySelector('dialog').close();
        window.__motions = [];
      })()`)
      await until(() => evaluate(`(async () => (await window.jianye.getLibrary()).settings.turn === '${effect}')()`),
        'persisted turn setting')
      await key('Arrow' + direction, 'Arrow' + direction, direction === 'Left' ? 37 : 39)
      await until(() => evaluate(`document.querySelector('.reader-status')?.textContent === '${target}'`), effect)
      const effects = await evaluate('window.__motions')
      if (animation) assert(effects.includes(animation), `${effect}: ${effects.join(', ')}`)
      else assert.deepEqual(effects, [])
    }
    await evaluate('window.__motions = []')
    await key('Escape', 'Escape', 27)
    await until(() => evaluate("window.__motions.includes('book-transition') && !document.querySelector('.reader')"),
      'book closing animation')
    assert.equal(await evaluate("document.querySelector('.book-grid').dataset.view"), 'list')
    console.log('The upgraded app retained the legacy bookmark and verified full-bleed PDF covers, dark mode original colors and all four turn modes.')
  }
  console.log(restart ? 'Native restart restored the saved spread and bookmark.' : 'Native WebView2 rendered, turned and bookmarked the PDF.')
  if (!legacy) await evaluate('void window.jianye.quit()').catch(() => {})
} finally {
  socket.close()
}
