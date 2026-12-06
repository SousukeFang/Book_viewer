import type { Book, DocumentReader } from './model'
import { firstPage } from './model'

const thumbnails = new Map<string, string>()
const unavailable = new Set<string>()
const pending = new Map<string, Set<HTMLElement>>()
let rendering = false
let paused = false

const previewObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    const element = entry.target as HTMLElement
    previewObserver.unobserve(element)
    const id = element.dataset.coverId!
    const image = thumbnails.get(id)
    if (image) {
      thumbnails.delete(id)
      thumbnails.set(id, image)
      applyThumbnail(element, image)
    } else if (!unavailable.has(id)) {
      const elements = pending.get(id) ?? new Set()
      elements.add(element)
      pending.set(id, elements)
    }
  }
  void nextThumbnail()
}, { rootMargin: '140px' })

function applyThumbnail(element: HTMLElement, source: string) {
  const image = document.createElement('img')
  image.className = 'cover-preview'
  image.alt = ''
  image.decoding = 'async'
  image.draggable = false
  image.src = source
  element.append(image)
}

async function nextThumbnail() {
  if (paused || rendering) return
  const job = pending.entries().next().value
  if (!job) return
  const [id, elements] = job
  rendering = true
  try {
    if (![...elements].some(element => element.isConnected)) return
    const { openPdf } = await import('./pdf')
    const document = await openPdf(id)
    try {
      const image = await cacheCover(id, document)
      if (!image) return
      for (const element of elements) if (element.isConnected) applyThumbnail(element, image)
    } finally {
      document.dispose()
    }
  } catch (error) {
    // Password-protected books keep their placeholder until the reader opens them.
    if (error instanceof Error && error.name === 'PasswordException') unavailable.add(id)
  } finally {
    pending.delete(id)
    rendering = false
    window.setTimeout(() => void nextThumbnail(), 0)
  }
}

export async function cacheCover(id: string, document: DocumentReader) {
  const [page] = (await document.spread(firstPage, { width: 224, height: 308, count: 1 })).pages
  const image = page.canvas?.toDataURL('image/webp', .88)
  if (image) {
    unavailable.delete(id)
    thumbnails.set(id, image)
    if (thumbnails.size > 64) thumbnails.delete(thumbnails.keys().next().value!)
  }
  return image
}

export function observeCover(book: Book, element: HTMLElement) {
  if (book.format !== 'pdf') return
  element.dataset.coverId = book.id
  const source = thumbnails.get(book.id)
  if (source) applyThumbnail(element, source)
  else previewObserver.observe(element)
}

export function pauseCovers(pause: boolean) {
  paused = pause
  if (!pause) void nextThumbnail()
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const titleObserver = new ResizeObserver(entries => {
  for (const { target } of entries) {
    const element = target as HTMLElement
    if (!element.isConnected) continue
    fitTitle(element)
  }
})
const titleIntersection = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) titleObserver.observe(target)
    else titleObserver.unobserve(target)
  }
})

function fitTitle(element: HTMLElement) {
  const title = element.dataset.fullTitle!
  element.textContent = title
  if (element.scrollHeight <= element.clientHeight) return
  const graphemes = Array.from(segmenter.segment(title), part => part.segment)
  const shortened = (length: number) => {
    const head = Math.ceil(length * .56)
    const tail = length - head
    return graphemes.slice(0, head).join('') + '…' + graphemes.slice(graphemes.length - tail).join('')
  }
  let low = 1
  let high = graphemes.length - 1
  while (low < high) {
    const length = Math.ceil((low + high) / 2)
    element.textContent = shortened(length)
    if (element.scrollHeight <= element.clientHeight) low = length
    else high = length - 1
  }
  element.textContent = shortened(low)
}

export function observeTitle(element: HTMLElement, title: string) {
  element.dataset.fullTitle = title
  titleIntersection.observe(element)
}

export function clearShelfObservers() {
  previewObserver.disconnect()
  titleObserver.disconnect()
  titleIntersection.disconnect()
}

export function releaseShelfEntries(root: HTMLElement) {
  for (const element of root.querySelectorAll('[data-cover-id]')) previewObserver.unobserve(element)
  for (const element of root.querySelectorAll('[data-full-title]')) {
    titleObserver.unobserve(element)
    titleIntersection.unobserve(element)
  }
}
