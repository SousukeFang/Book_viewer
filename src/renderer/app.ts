import './bridge'
import './style.css'
import { hdrCanvas, hdrDisplay } from './hdr'
import { cacheCover, clearShelfObservers, observeCover, observeTitle, pauseCovers, releaseShelfEntries } from './covers'
import { animateBook, curlPage, play, prepareCurl, reducedMotion } from './motion'
import { button, cover, icon, node } from './ui'
import { firstPage, sameLocation } from './model'
import type { Book, DocumentReader, Format, Geometry, Locator, Page, Settings, Snapshot, Spread } from './model'

const root = document.querySelector<HTMLDivElement>('#app')!
const toast = document.querySelector<HTMLDivElement>('#toast')!
const api = window.jianye
const systemDark = matchMedia('(prefers-color-scheme: dark)')
let snapshot: Snapshot
let reader: Reader | undefined
let dialog: HTMLDialogElement | undefined
let opening = false
let closing = false
let importing = false
let filter: Format | 'all' = 'all'
let query = ''
let toastTimer = 0
let settingsQueue = Promise.resolve()

function announce(message: string, duration = 3000) {
  clearTimeout(toastTimer)
  toast.textContent = message
  toast.classList.add('visible')
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), duration)
}

function message(error: unknown) {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(error)
}

function syncTheme() {
  const theme = snapshot.settings.theme
  document.documentElement.dataset.theme = theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : theme
}

function progress(book: Book) {
  return Math.round(snapshot.reading[book.id]?.progress ?? 0)
}

function progressBar(value: number) {
  const bar = node('progress', 'progress')
  bar.max = 100
  bar.value = value
  bar.setAttribute('aria-label', '阅读进度')
  return bar
}

async function importBooks() {
  if (importing) return
  importing = true
  document.querySelectorAll<HTMLButtonElement>('.import-book').forEach(element => { element.disabled = true })
  try {
    const result = await api.importBooks()
    snapshot = result.snapshot
    if (result.imported.length || result.errors.length) {
      filter = 'all'
      query = ''
      renderLibrary()
    }
    const added = result.imported.filter(entry => !entry.duplicate).length
    const duplicates = result.imported.length - added
    if (result.errors.length) {
      const errorDialog = makeDialog('导入结果')
      if (added) errorDialog.append(node('p', 'help', `已导入 ${added} 本书。`))
      const failures = node('ul', 'import-errors')
      for (const error of result.errors) failures.append(node('li', '', `${error.name}：${error.message}`))
      errorDialog.append(failures)
      errorDialog.showModal()
    } else if (added) announce(`已导入 ${added} 本书`)
    else if (duplicates) announce('所选书籍已在书库中')
  } catch (error) {
    announce(`导入失败：${message(error)}`, 5500)
  } finally {
    importing = false
    document.querySelectorAll<HTMLButtonElement>('.import-book').forEach(element => { element.disabled = false })
  }
}

function renderLibrary() {
  clearShelfObservers()
  const library = node('div', 'library')
  const top = node('header', 'library-header')
  const header = node('div', 'header-content')
  const brand = node('div', 'brand')
  const mark = node('span', 'brand-mark')
  mark.append(icon('book'))
  brand.append(mark, node('span', '', '简页'))
  const actions = node('div', 'library-actions')
  actions.append(
    button('导入书籍', 'plus', () => void importBooks(), 'button primary import-book', true),
    button('设置', 'settings', showSettings),
    button('退出简页', 'close', () => void api.quit()),
  )
  header.append(brand, actions)
  top.append(header)

  const main = node('main', 'library-main')
  const openedAt = (book: Book) => snapshot.reading[book.id]?.openedAt ?? 0
  const sorted = snapshot.books.toSorted((a, b) => openedAt(b) - openedAt(a) || b.addedAt - a.addedAt)
  const recent = sorted[0] && openedAt(sorted[0]) > 0 ? sorted[0] : undefined
  const featured = recent ?? snapshot.books.find(book => book.id === 'guide') ?? snapshot.books[0]
  if (featured) {
    const hero = node('section', 'resume')
    const copy = node('div', 'resume-copy')
    const kicker = node('p', 'resume-kicker')
    kicker.append(icon(recent ? 'marked' : 'book'), recent ? '继续阅读' : '使用指南')
    copy.append(kicker, node('h1', '', featured.title))
    if (recent) {
      const percent = progress(featured)
      const detail = node('div', 'resume-progress')
      detail.append(progressBar(percent), node('span', '', `已读 ${percent}%`))
      copy.append(detail)
    } else {
      copy.append(node('p', 'resume-description', '用一本小册子熟悉双页阅读、翻页快捷键和书签。'))
    }
    const art = node('div', 'resume-art')
    const jacket = cover(featured, true)
    observeCover(featured, jacket)
    art.append(jacket)
    copy.append(button(recent ? '继续阅读' : '打开指南', 'right',
      () => void openBook(featured, jacket), 'button hero-button', true))
    hero.append(copy, art)
    main.append(hero)
  }

  const section = node('section', 'shelf')
  const shelfHead = node('div', 'shelf-head')
  const shelfTitle = node('div', 'shelf-title')
  shelfTitle.append(node('h2', '', '我的书库'), node('span', 'shelf-count', `${snapshot.books.length} 本`))
  const search = node('label', 'search-box')
  const input = node('input')
  input.type = 'search'
  input.placeholder = '搜索书名'
  input.setAttribute('aria-label', '搜索书名')
  input.value = query
  search.append(icon('search'), input)
  shelfHead.append(shelfTitle, search)
  const categories = node('div', 'categories')
  categories.setAttribute('aria-label', '按格式筛选')
  for (const [type, title] of [['all', '全部'], ['pdf', 'PDF'], ['epub', 'EPUB'], ['txt', 'TXT']] as const) {
    const chip = node('button', 'chip', title)
    chip.type = 'button'
    chip.dataset.format = type
    chip.addEventListener('click', () => { filter = type; updateShelf() })
    categories.append(chip)
  }
  const controls = node('div', 'shelf-controls')
  const views = node('div', 'view-switch')
  views.setAttribute('role', 'group')
  views.setAttribute('aria-label', '书库展示方式')
  const gridButton = button('封面展示', 'grid', () => switchView('grid'))
  const listButton = button('列表展示', 'list', () => switchView('list'))
  views.append(gridButton, listButton)
  controls.append(categories, views)
  let view = snapshot.settings.libraryView ?? 'grid'
  const grid = node('div', 'book-grid')
  function switchView(value: Settings['libraryView']) {
    if (view === value) return
    view = value
    updateShelf()
    setting('libraryView', value)
  }
  function updateShelf() {
    for (const chip of categories.querySelectorAll('button')) chip.setAttribute('aria-pressed', String(chip.dataset.format === filter))
    grid.dataset.view = view
    gridButton.setAttribute('aria-pressed', String(view === 'grid'))
    listButton.setAttribute('aria-pressed', String(view === 'list'))
    releaseShelfEntries(grid)
    grid.replaceChildren()
    const search = query.trim().toLocaleLowerCase()
    const books = sorted.filter(book => (filter === 'all' || filter === book.format) &&
      book.title.toLocaleLowerCase().includes(search))
    if (!books.length) {
      const empty = node('div', 'empty')
      empty.append(icon('shelf'), node('p', '', query ? '没有符合搜索条件的书籍' : '这个格式还没有导入书籍'))
      if (!query) empty.append(button('导入书籍', 'plus', () => void importBooks(), 'button secondary import-book', true))
      grid.append(empty)
    }
    for (const book of books) {
      const card = node('button', 'book-card')
      card.type = 'button'
      card.title = book.title
      card.dataset.bookId = book.id
      card.setAttribute('aria-label', `阅读 ${book.title}`)
      const visual = node('span', 'book-visual')
      const jacket = cover(book)
      observeCover(book, jacket)
      visual.append(jacket)
      const info = node('span', 'book-info')
      const percent = progress(book)
      const title = node('strong', 'book-title', book.title)
      title.title = book.title
      if (view === 'grid') observeTitle(title, book.title)
      info.append(title, node('span', 'book-meta',
        snapshot.reading[book.id]?.openedAt ? `${book.format.toUpperCase()} · 已读 ${percent}%`
          : book.author ?? book.format.toUpperCase()))
      card.append(visual, info)
      card.addEventListener('click', () => void openBook(book, jacket))
      grid.append(card)
    }
  }
  input.addEventListener('input', () => { query = input.value; updateShelf() })
  updateShelf()
  section.append(shelfHead, controls, grid)
  main.append(section)
  library.append(top, main)
  const existing = root.querySelector('.library')
  if (existing) existing.replaceWith(library)
  else root.prepend(library)
  return library
}

function makeDialog(title: string, classes = '') {
  dialog?.close()
  const modal = node('dialog', `modal ${classes}`)
  const heading = node('header', 'modal-heading')
  const label = node('h2', '', title)
  label.id = 'dialog-heading'
  modal.setAttribute('aria-labelledby', label.id)
  heading.append(label, button('关闭', 'close', () => modal.close()))
  modal.append(heading)
  document.body.append(modal)
  dialog = modal
  modal.addEventListener('close', () => {
    if (dialog === modal) dialog = undefined
    modal.remove()
    reader?.recheckPointer()
  }, { once: true })
  modal.addEventListener('click', event => {
    if (event.target !== modal) return
    const rect = modal.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) modal.close()
  })
  return modal
}

function setting<K extends keyof Settings>(key: K, value: Settings[K]) {
  settingsQueue = settingsQueue.then(async () => {
    snapshot.settings = await api.saveSettings({ [key]: value })
    if (key === 'theme') syncTheme()
    if (key === 'theme' || key === 'hdr' || key === 'layout') reader?.refresh()
  }).catch(error => announce(`保存设置失败：${message(error)}`, 4500))
}

function showSettings() {
  const modal = makeDialog('设置')
  const body = node('div', 'settings-body')
  function select<K extends 'theme' | 'hdr' | 'layout' | 'turn'>(
    key: K, label: string, detail: string, values: [Settings[K], string][],
  ) {
    const row = node('label', 'setting-row')
    const copy = node('span', 'setting-copy')
    copy.append(node('strong', '', label), node('small', '', detail))
    const options = node('select')
    for (const [value, text] of values) options.add(new Option(text, value))
    options.value = snapshot.settings[key]
    options.addEventListener('change', () => setting(key, options.value as Settings[K]))
    row.append(copy, options)
    body.append(row)
  }
  select('theme', '显示主题', '夜间模式保留 PDF 书页原色。', [['system', '跟随系统'], ['light', '浅色'], ['dark', '夜间']])
  select('layout', '阅读布局', '自动布局会在较宽的屏幕上展示双页。', [['auto', '自动'], ['single', '单页'], ['spread', '双页']])
  select('turn', '翻页效果', '开启系统减少动画时会直接切换书页。', [
    ['curl', '书页卷起'], ['slide', '平滑滑动'], ['fade', '淡入淡出'], ['instant', '直接切换'],
  ])
  select('hdr', 'PDF HDR 显示', hdrDisplay.matches ? '系统报告支持 HDR，浅色 PDF 将尝试启用。'
    : '当前显示为 SDR。可在 Windows 显示设置中启用 HDR。', [['auto', '自动'], ['off', '关闭']])
  const reminder = node('div', 'setting-row')
  const reminderCopy = node('span', 'setting-copy')
  reminderCopy.append(node('strong', '', '每日阅读提醒'), node('small', '', '简页运行时，按本机时间发送通知。'))
  const reminderControls = node('span', 'reminder-controls')
  const reminderActive = node('input')
  reminderActive.type = 'checkbox'
  reminderActive.checked = Boolean(snapshot.settings.reminder)
  reminderActive.setAttribute('aria-label', '启用每日阅读提醒')
  const time = node('input')
  time.type = 'time'
  time.value = snapshot.settings.reminder || '20:00'
  time.disabled = !reminderActive.checked
  time.setAttribute('aria-label', '每日阅读提醒时间')
  reminderActive.addEventListener('change', () => {
    time.disabled = !reminderActive.checked
    setting('reminder', reminderActive.checked ? time.value || '20:00' : '')
  })
  time.addEventListener('change', () => { if (time.value) setting('reminder', time.value) })
  reminderControls.append(reminderActive, time)
  reminder.append(reminderCopy, reminderControls)
  body.append(reminder)
  const location = node('div', 'setting-row folder-setting')
  const path = node('span', 'setting-copy')
  path.append(node('strong', '', '书库位置'), node('small', '', snapshot.directory))
  location.append(path, button('打开文件夹', 'folder', () => {
    void api.openFolder().catch(error => announce(message(error)))
  }, 'button secondary', true))
  body.append(location)
  modal.append(body)
  modal.showModal()
}

function requestPassword(incorrect: boolean) {
  const modal = makeDialog('输入 PDF 密码')
  const form = node('form', 'password-form')
  const password = node('input')
  password.type = 'password'
  password.required = true
  password.autofocus = true
  password.setAttribute('aria-label', 'PDF 密码')
  const submit = node('button', 'button primary', '打开 PDF')
  submit.type = 'submit'
  form.append(node('p', 'help', incorrect ? '密码不正确，请重试。' : '这本 PDF 需要密码才能打开。'), password, submit)
  modal.append(form)
  modal.showModal()
  return new Promise<string | undefined>(resolve => {
    form.addEventListener('submit', event => {
      event.preventDefault()
      resolve(password.value)
      modal.close()
    })
    modal.addEventListener('close', () => resolve(undefined), { once: true })
  })
}

async function openBook(book: Book, jacket: HTMLElement) {
  if (opening || closing || reader) return
  opening = true
  pauseCovers(true)
  const loading = window.setTimeout(() => {
    if (!reader && !dialog?.open) announce(`正在打开《${book.title}》…`, 8000)
  }, 300)
  let documentReader: DocumentReader | undefined
  try {
    if (book.format === 'pdf') {
      const { openPdf } = await import('./pdf')
      let password: string | undefined
      while (!documentReader) {
        try {
          documentReader = await openPdf(book.id, password)
          if (password !== undefined) void cacheCover(book.id, documentReader).catch(() => {})
        } catch (error) {
          if (!(error instanceof Error) || error.name !== 'PasswordException') throw error
          password = await requestPassword(password !== undefined)
          if (password === undefined) return
        }
      }
    } else {
      const { openReflow } = await import('./reflow')
      documentReader = await openReflow(book)
    }
    reader = new Reader(book, documentReader)
    await reader.start(jacket)
  } catch (error) {
    if (reader) {
      reader.dispose()
      reader = undefined
      renderLibrary()
    }
    else documentReader?.dispose()
    announce(`无法打开《${book.title}》：${message(error)}`, 6500)
  } finally {
    opening = false
    clearTimeout(loading)
    if (!reader) pauseCovers(false)
    if (toast.textContent?.startsWith('正在打开')) toast.classList.remove('visible')
  }
}

async function exitReader() {
  if (!reader || opening || closing) return
  closing = true
  dialog?.close()
  const current = reader
  const library = renderLibrary()
  library.inert = true
  try {
    await current.close(library)
  } finally {
    current.dispose()
    reader = undefined
    closing = false
    library.inert = false
    pauseCovers(false)
  }
}

function playSlots(slots: HTMLElement[], direction: -1 | 1, duration: number, signal: AbortSignal) {
  return Promise.all(slots.map(slot => play(slot, [
    { transform: `translateX(${direction * 42}px)` },
    { transform: 'translateX(0)' },
  ], { duration, easing: 'cubic-bezier(.24,.69,.24,1)', fill: 'both' }, signal)))
}

class Reader {
  private readonly view = node('main', 'reader')
  private readonly stage = node('div', 'stage')
  private readonly spreadNode = node('div', 'spread')
  private readonly status = node('span', 'reader-status')
  private readonly meter = progressBar(0)
  private readonly hdrStatus = node('span', 'hdr-status')
  private readonly back = button('上一页', 'previous', () => this.turn(-1))
  private readonly forward = button('下一页', 'next', () => this.turn(1))
  private readonly mark = button('添加书签', 'bookmark', () => void this.toggleBookmark())
  private readonly zoomOut = button('缩小', 'minus', () => this.changeZoom(-1))
  private readonly zoomIn = button('放大', 'plus', () => this.changeZoom(1))
  private readonly zoomReset = node('button', 'zoom-reset', '100%')
  private readonly observer = new ResizeObserver(() => this.refresh())
  private readonly motion = new AbortController()
  private openedFromHero = false
  private current?: Spread
  private displayed: HTMLElement[] = []
  private anchor: Locator
  private geometry?: Geometry
  private slotWidth = 0
  private slotHeight = 0
  private zoom = 100
  private zoomPoint?: { x: number; y: number }
  private busy = false
  private disposed = false
  private pendingRefresh = false
  private resizeTimer = 0
  private pointerTimer = 0
  private pointer?: number
  private warmTimer = 0

  constructor(private readonly book: Book, private readonly source: DocumentReader) {
    this.anchor = snapshot.reading[book.id]?.locator ?? firstPage
    this.view.setAttribute('aria-label', `阅读《${book.title}》`)
    this.spreadNode.setAttribute('aria-label', '当前书页')
    this.stage.append(this.spreadNode)

    const top = node('div', 'edge top-edge')
    const tools = node('div', 'reader-top')
    const title = node('div', 'reader-title')
    title.append(button('返回书库', 'back', () => void exitReader()), node('strong', '', book.title))
    const actions = node('div', 'reader-actions')
    const zoomControls = node('div', 'reader-zoom')
    zoomControls.setAttribute('role', 'group')
    zoomControls.setAttribute('aria-label', '阅读缩放')
    this.zoomReset.type = 'button'
    this.zoomReset.addEventListener('click', () => this.changeZoom(0))
    this.updateZoomLabel()
    zoomControls.append(this.zoomOut, this.zoomReset, this.zoomIn)
    actions.append(zoomControls, this.hdrStatus, this.mark, button('书签列表', 'marked', () => this.showBookmarks()),
      button('设置', 'settings', showSettings))
    tools.append(title, actions)
    top.append(tools)

    const bottom = node('div', 'edge bottom-edge')
    const navigation = node('div', 'reader-bottom')
    const controls = node('div', 'reader-controls')
    this.status.setAttribute('aria-live', 'polite')
    controls.append(this.back, this.status, this.forward)
    navigation.append(controls, this.meter)
    bottom.append(navigation)
    this.view.append(this.stage, top, bottom)
    this.view.addEventListener('pointermove', event => {
      this.pointer = event.clientY
      this.recheckPointer()
    })
    this.view.addEventListener('pointerleave', () => {
      this.pointer = undefined
      this.recheckPointer()
    })
    this.view.addEventListener('wheel', event => {
      if (!event.ctrlKey || event.deltaY === 0) return
      event.preventDefault()
      this.changeZoom(event.deltaY < 0 ? 1 : -1, { x: event.clientX, y: event.clientY })
    }, { passive: false })
    this.bindPan()
  }

  async start(jacket: HTMLElement) {
    this.openedFromHero = jacket.closest('.resume-art') !== null
    const library = root.querySelector<HTMLElement>('.library')
    if (library) library.inert = true
    this.view.style.opacity = '0'
    root.append(this.view)
    await this.draw(this.anchor, 'open')
    const page = this.numberedPage()
    if (page) {
      if (toast.textContent?.startsWith('正在打开')) toast.classList.remove('visible')
      await animateBook(jacket, page.getBoundingClientRect(), this.view, false)
    }
    this.view.style.opacity = ''
    this.observer.observe(this.view)
  }

  private numberedPage() {
    return this.displayed.at(-1)?.firstElementChild
  }

  async close(library: HTMLElement) {
    this.motion.abort()
    this.observer.disconnect()
    this.view.inert = true
    const card = Array.from(library.querySelectorAll<HTMLElement>('[data-book-id]'))
      .find(element => element.dataset.bookId === this.book.id)
    const featured = library.querySelector<HTMLElement>('.resume-art .cover')
    const jacket = (this.openedFromHero ? featured : card?.querySelector<HTMLElement>('.cover')) ?? featured
    const page = this.numberedPage()
    if (page && jacket) {
      const rect = jacket.getBoundingClientRect()
      if (rect.bottom < 0 || rect.top > innerHeight || !rect.width) {
        if (featured) await animateBook(featured, page.getBoundingClientRect(), this.view, true)
      } else {
        await animateBook(jacket, page.getBoundingClientRect(), this.view, true)
      }
    }
  }

  private layout(): Geometry {
    const available = this.view.clientWidth
    const selected = snapshot.settings.layout
    const count = selected === 'spread' || (selected === 'auto' && available >= 1000) ? 2 : 1
    return { count, width: Math.floor(available / count), height: this.view.clientHeight, heightScale: this.zoom / 100 }
  }

  private updateZoomLabel() {
    this.zoomReset.textContent = `${this.zoom}%`
    this.zoomReset.title = '恢复满高（0）'
    this.zoomReset.setAttribute('aria-label', `当前缩放 ${this.zoom}%，恢复满高`)
    this.zoomOut.disabled = this.zoom === 50
    this.zoomIn.disabled = this.zoom === 250
  }

  changeZoom(direction: -1 | 0 | 1, point?: { x: number; y: number }) {
    const value = direction === 0 ? 100 : Math.min(250, Math.max(50, this.zoom + direction * 10))
    if (value === this.zoom) return
    this.zoom = value
    this.zoomPoint = point
    this.updateZoomLabel()
    this.refresh()
  }

  private bindPan() {
    const stage = this.stage
    let drag: { id: number; x: number; y: number; left: number; top: number } | undefined
    stage.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.pointerType !== 'mouse' ||
          (stage.scrollWidth <= stage.clientWidth && stage.scrollHeight <= stage.clientHeight)) return
      event.preventDefault()
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop }
      stage.setPointerCapture(event.pointerId)
      this.view.dataset.dragging = 'true'
    })
    stage.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return
      stage.scrollLeft = drag.left + drag.x - event.clientX
      stage.scrollTop = drag.top + drag.y - event.clientY
    })
    stage.addEventListener('lostpointercapture', () => {
      drag = undefined
      delete this.view.dataset.dragging
    })
  }

  refresh() {
    clearTimeout(this.resizeTimer)
    this.resizeTimer = window.setTimeout(() => {
      if (this.disposed) return
      if (this.busy) { this.pendingRefresh = true; return }
      void this.draw(this.anchor, 'refresh').catch(error => announce(message(error), 4500))
    }, 100)
  }

  recheckPointer() {
    clearTimeout(this.pointerTimer)
    const height = this.view.clientHeight
    const edge = Math.max(62, Math.min(108, height * 0.13))
    this.view.dataset.top = String(this.pointer !== undefined && this.pointer < edge)
    this.view.dataset.bottom = String(this.pointer !== undefined && this.pointer > height - edge)
    this.view.dataset.pointer = String(this.view.dataset.top === 'true' || this.view.dataset.bottom === 'true')
    if (this.view.dataset.pointer === 'true' && !dialog) {
      this.pointerTimer = window.setTimeout(() => {
        if (this.view.querySelector('.reader-top:hover, .reader-bottom:hover')) return
        this.pointer = undefined
        this.recheckPointer()
      }, 2300)
    }
  }

  private async pageView(page: Page, hdr: boolean, zoom: number) {
    const face = node('div', 'page-face')
    face.setAttribute('aria-label', page.label)
    if (page.canvas) {
      const wide = hdr ? await hdrCanvas(page.canvas) : null
      if (wide) {
        wide.className = 'pdf-page hdr-page'
        face.append(wide)
      } else {
        const canvas = page.canvas
        canvas.className = 'pdf-page'
        face.append(canvas)
      }
    }
    if (page.content) {
      const content = page.content.cloneNode(true) as HTMLElement
      content.style.zoom = String(zoom)
      face.append(content)
    }
    return face
  }

  private clearPrevious(children: HTMLElement[]) {
    for (const face of children) {
      for (const canvas of face.querySelectorAll<HTMLCanvasElement>('.hdr-page')) canvas.getContext('webgpu')?.unconfigure()
    }
  }

  private async showSpread(spread: Spread, faces: HTMLElement[], slots: HTMLElement[], direction?: -1 | 1) {
    const mode = snapshot.settings.turn ?? 'curl'
    const signal = this.motion.signal
    const old = this.current
    const oldFaces = this.displayed
    const oldSlots = Array.from(this.spreadNode.children)
    const animate = direction !== undefined && old && !reducedMotion.matches && mode !== 'instant'
    const layer = node('div', 'spread turn-layer')
    layer.setAttribute('aria-hidden', 'true')
    layer.dataset.count = this.spreadNode.dataset.count
    const frontIndex = direction === 1 && oldFaces.length === 2 ? 1 : 0
    const front = oldFaces[frontIndex]?.firstElementChild
    const hostRect = this.spreadNode.getBoundingClientRect()
    const rect = front?.getBoundingClientRect()
    let artwork: Awaited<ReturnType<typeof prepareCurl>> | undefined
    try {
      if (animate && mode === 'curl' && rect?.width) {
        const backIndex = direction === -1 && spread.pages.length === 2 ? 1 : 0
        try { artwork = prepareCurl(old.pages[frontIndex], spread.pages[backIndex]) } catch { /* Use a short fade when the texture is unavailable. */ }
      }
      if (this.disposed || signal.aborted) {
        this.clearPrevious(faces)
        return
      }
      this.displayed = faces
      this.spreadNode.replaceChildren(...slots)
      if (!animate) return

      if (artwork && rect && direction !== undefined) {
        const stationary = oldSlots.map((slot, index) => index === frontIndex ? node('div', 'page-slot') : slot)
        layer.append(...stationary)
        this.spreadNode.append(layer)
        await Promise.all([
          curlPage(this.spreadNode, {
            rect, hostRect, direction, single: this.geometry?.count === 1,
            textZoom: this.geometry?.heightScale ?? 1, artwork, signal,
          }),
          play(layer, [
            { opacity: 1, offset: 0 }, { opacity: 1, offset: .92 }, { opacity: 0, offset: .95 }, { opacity: 0 },
          ], { duration: 570, fill: 'both' }, signal),
        ])
      } else {
        layer.append(...oldSlots)
        this.spreadNode.append(layer)
        const offset = `${direction === -1 ? '' : '-'}${Math.min(160, hostRect.width * .12)}px`
        const frames: Keyframe[] = mode === 'slide'
          ? [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${offset})`, opacity: 0 }]
          : [{ opacity: 1 }, { opacity: 0 }]
        const duration = mode === 'slide' ? 285 : 220
        await Promise.all([
          play(layer, frames, { duration, easing: 'cubic-bezier(.24,.69,.24,1)', fill: 'both' }, signal),
          ...(mode === 'slide' ? [playSlots(slots, direction ?? 1, duration, signal)] : []),
        ])
      }
    } finally {
      layer.remove()
      artwork?.release()
      this.clearPrevious(oldFaces)
    }
  }

  private async draw(position: Locator, reason: 'open' | 'refresh' | 'next' | 'previous' | 'jump') {
    if (this.busy || this.disposed) return
    this.busy = true
    this.view.setAttribute('aria-busy', 'true')
    clearTimeout(this.warmTimer)
    try {
      const layout = this.layout()
      const zoom = layout.heightScale ?? 1
      const point = this.zoomPoint
      this.zoomPoint = undefined
      const spread = await this.source.spread(position, layout)
      if (this.disposed) return
      // HDR enhancement is available in the light theme when the display and GPU support it.
      const useHdr = this.book.format === 'pdf' && snapshot.settings.hdr === 'auto' &&
        document.documentElement.dataset.theme === 'light' && hdrDisplay.matches
      const faces: HTMLElement[] = []
      for (const page of spread.pages) faces.push(await this.pageView(page, useHdr, zoom))
      if (this.disposed) { this.clearPrevious(faces); return }
      const previousGeometry = this.geometry
      const previousRect = this.spreadNode.getBoundingClientRect()
      const focal = point ?? { x: this.stage.clientWidth / 2, y: this.stage.clientHeight / 2 }
      const focusX = previousRect.width ? (focal.x - previousRect.left) / previousRect.width : .5
      const focusY = previousRect.height ? (focal.y - previousRect.top) / previousRect.height : .5
      const widths = spread.pages.flatMap(page => page.canvas ? [parseFloat(page.canvas.style.width)] : [])
      const width = widths.length ? Math.max(...widths) : layout.width * zoom
      const height = layout.height * zoom
      const sameGeometry = previousGeometry?.count === layout.count && this.slotWidth === width && this.slotHeight === height
      this.geometry = layout
      this.slotWidth = width
      this.slotHeight = height
      this.spreadNode.dataset.count = String(layout.count)
      this.spreadNode.style.setProperty('--page-width', `${width}px`)
      this.spreadNode.style.setProperty('--page-height', `${height}px`)
      const slots = faces.map(face => {
        const slot = node('div', 'page-slot')
        slot.append(face)
        return slot
      })
      if (layout.count === 2 && slots.length === 1) slots.push(node('div', 'page-slot placeholder'))
      const direction = sameGeometry ? reason === 'next' ? 1 : reason === 'previous' ? -1 : undefined : undefined
      await this.showSpread(spread, faces, slots, direction)
      if (this.disposed || this.motion.signal.aborted) return
      if (reason === 'refresh') {
        this.stage.scrollLeft = width * layout.count * focusX - focal.x
        this.stage.scrollTop = height * focusY - focal.y
      } else {
        if (!sameGeometry) this.stage.scrollLeft = (width * layout.count - this.stage.clientWidth) / 2
        this.stage.scrollTop = 0
      }
      this.current = spread
      this.status.textContent = spread.label
      this.status.title = spread.label
      this.back.disabled = !spread.previous
      this.forward.disabled = !spread.next
      this.meter.value = spread.progress
      const hdrActive = faces.some(face => face.querySelector('.hdr-page'))
      this.hdrStatus.hidden = this.book.format !== 'pdf'
      this.hdrStatus.textContent = hdrActive ? 'HDR' : 'SDR'
      this.hdrStatus.title = hdrActive ? 'PDF 高动态范围映射已启用' : 'PDF 当前以标准动态范围显示'
      if (reason !== 'refresh') {
        this.anchor = spread.locator
        const id = this.book.id
        const position = {
          bookmarks: snapshot.reading[id]?.bookmarks ?? [],
          locator: spread.locator, progress: spread.progress, openedAt: Date.now(),
        }
        snapshot.reading[id] = position
        void api.updateReading(id, { kind: 'position', locator: spread.locator, progress: spread.progress })
          .then(reading => {
            if (snapshot.reading[id] === position) snapshot.reading[id] = reading
          })
          .catch(error => announce(`保存阅读进度失败：${message(error)}`, 5500))
      }
      this.syncBookmark()
      const upcoming = spread.next
      if (upcoming) this.warmTimer = window.setTimeout(() => this.source.warm?.(upcoming, layout), 120)
    } finally {
      this.busy = false
      this.view.removeAttribute('aria-busy')
      if (this.pendingRefresh && !this.disposed) {
        this.pendingRefresh = false
        this.refresh()
      }
    }
  }

  turn(direction: -1 | 1) {
    const target = direction === 1 ? this.current?.next : this.current?.previous
    if (!target) return
    void this.draw(target, direction === 1 ? 'next' : 'previous').catch(error => announce(message(error), 5500))
  }

  private syncBookmark() {
    const marked = this.current && snapshot.reading[this.book.id]?.bookmarks.some(bookmark =>
      sameLocation(bookmark.locator, this.current!.locator))
    this.mark.setAttribute('aria-pressed', String(Boolean(marked)))
    const label = marked ? '移除此页书签' : '添加书签'
    this.mark.setAttribute('aria-label', label)
    this.mark.title = label
  }

  async toggleBookmark() {
    const current = this.current
    if (!current || this.busy) return
    this.mark.disabled = true
    try {
      const existing = snapshot.reading[this.book.id]?.bookmarks.find(bookmark => sameLocation(bookmark.locator, current.locator))
      const action = existing ? { kind: 'remove', id: existing.id } as const
        : { kind: 'add', locator: current.locator, label: current.pages[0].label } as const
      snapshot.reading[this.book.id] = await api.updateReading(this.book.id, action)
      this.syncBookmark()
      announce(existing ? '已移除书签' : '已保存书签')
    } catch (error) {
      announce(`保存书签失败：${message(error)}`, 4500)
    } finally {
      this.mark.disabled = false
    }
  }

  showBookmarks() {
    const modal = makeDialog('书签', 'bookmarks-dialog')
    const list = node('div', 'bookmarks-list')
    const render = () => {
      list.replaceChildren()
      const bookmarks = snapshot.reading[this.book.id]?.bookmarks ?? []
      if (!bookmarks.length) {
        list.append(node('p', 'help', '按 B 将当前书页添加到书签。'))
        return
      }
      for (const bookmark of bookmarks) {
        const row = node('div', 'bookmark-row')
        row.append(
          button(bookmark.label, 'bookmark', () => {
            modal.close()
            void this.draw(bookmark.locator, 'jump').catch(error => announce(message(error)))
          }, 'button bookmark-link', true),
          button('删除书签', 'close', () => {
            void api.updateReading(this.book.id, { kind: 'remove', id: bookmark.id }).then(reading => {
              snapshot.reading[this.book.id] = reading
              this.syncBookmark()
              render()
            }).catch(error => announce(message(error)))
          }),
        )
        list.append(row)
      }
    }
    render()
    modal.append(list)
    modal.showModal()
  }

  dispose() {
    this.disposed = true
    this.observer.disconnect()
    this.motion.abort()
    clearTimeout(this.warmTimer)
    clearTimeout(this.pointerTimer)
    clearTimeout(this.resizeTimer)
    this.clearPrevious(this.displayed)
    this.source.dispose()
    this.view.remove()
  }
}

document.addEventListener('keydown', event => {
  if (event.defaultPrevented) return
  const key = event.key.toLowerCase()
  if ((event.ctrlKey && key === 'q') || (event.altKey && key === 'f4')) {
    event.preventDefault()
    void api.quit()
    return
  }
  if (key === 'f11') {
    event.preventDefault()
    void api.toggleFullscreen()
    return
  }
  if (dialog?.open || !reader || opening || closing || event.altKey || event.metaKey) return
  if (key === '+' || key === '=' || key === '-' || key === '0') {
    event.preventDefault()
    reader.changeZoom(key === '-' ? -1 : key === '0' ? 0 : 1)
    return
  }
  if (event.ctrlKey) return
  if (key === 'escape') {
    event.preventDefault()
    void exitReader()
  } else if (key === 'arrowright' || key === 'pagedown' || (key === ' ' && !event.shiftKey && !(event.target instanceof HTMLButtonElement))) {
    event.preventDefault()
    reader.turn(1)
  } else if (key === 'arrowleft' || key === 'pageup' || (key === ' ' && event.shiftKey)) {
    event.preventDefault()
    reader.turn(-1)
  } else if (key === 'b' && !event.repeat) {
    event.preventDefault()
    void reader.toggleBookmark()
  } else if (key === 'm' && !event.repeat) {
    event.preventDefault()
    reader.showBookmarks()
  }
})

systemDark.addEventListener('change', () => {
  if (!snapshot) return
  syncTheme()
  reader?.refresh()
})
hdrDisplay.addEventListener('change', () => reader?.refresh())

api.getLibrary().then(data => {
  snapshot = data
  syncTheme()
  renderLibrary()
}).catch(error => {
  root.replaceChildren(node('p', 'startup-error', `无法打开书库：${message(error)}`))
})
