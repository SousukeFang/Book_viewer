import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport } from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { readBytes } from './model'
import type { DocumentReader, Geometry, Locator, Page } from './model'

GlobalWorkerOptions.workerSrc = worker
const assetPath = new URL('./pdfjs/', location.href).href
const chunkSize = 128 * 1024

class BookTransport extends PDFDataRangeTransport {
  private stopped = false
  onFailure?: (error: unknown) => void

  constructor(private id: string, size: number, initial: Uint8Array<ArrayBuffer>) {
    super(size, initial, true)
  }

  override requestDataRange(begin: number, end: number) {
    void readBytes(this.id, begin, end).then(bytes => {
      if (!this.stopped) this.onDataRange(begin, bytes)
    }).catch(error => {
      if (!this.stopped) this.onFailure?.(error)
    })
  }

  override abort() { this.stopped = true }
}

export async function openPdf(id: string, password?: string): Promise<DocumentReader> {
  const { size } = await window.jianye.fileInfo(id)
  const initial = await readBytes(id, 0, Math.min(chunkSize, size))
  const range = size > initial.length ? new BookTransport(id, size, initial) : undefined
  const task = getDocument({
    ...(range ? { range, length: size, rangeChunkSize: chunkSize } : { data: initial }),
    password,
    cMapUrl: `${assetPath}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assetPath}standard_fonts/`,
    wasmUrl: `${assetPath}wasm/`,
    iccUrl: `${assetPath}iccs/`,
    useWorkerFetch: false,
    disableAutoFetch: true,
    disableStream: true,
    enableXfa: false,
  })
  if (range) range.onFailure = () => { void task.destroy().catch(() => {}) }
  try {
    return new PdfReader(await task.promise, task)
  } catch (error) {
    await task.destroy().catch(() => {})
    throw error
  }
}

class PdfReader implements DocumentReader {
  private readonly cache = new Map<string, { loading: Promise<Page>; pixels: number }>()
  private cachedPixels = 0
  private disposed = false

  constructor(private readonly pdf: PDFDocumentProxy, private readonly task: PDFDocumentLoadingTask) {}

  private position(index: number): Locator { return { chapter: 0, offset: index } }

  private page(index: number, layout: Geometry) {
    const density = Math.min(window.devicePixelRatio, 3)
    const key = `${index}:${layout.width}:${layout.height}:${layout.heightScale ?? 0}:${density}`
    const existing = this.cache.get(key)
    if (existing) {
      this.cache.delete(key)
      this.cache.set(key, existing)
      return existing.loading
    }

    const loading = this.pdf.getPage(index + 1).then(async page => {
      const natural = page.getViewport({ scale: 1 })
      const fit = layout.heightScale === undefined
        ? Math.min(layout.width / natural.width, layout.height / natural.height)
        : layout.height * layout.heightScale / natural.height
      const pixels = Math.min(fit * density, 4096 / Math.max(natural.width, natural.height))
      const viewport = page.getViewport({ scale: pixels })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      canvas.style.width = `${natural.width * fit}px`
      canvas.style.height = `${natural.height * fit}px`
      const entry = this.cache.get(key)
      if (entry?.loading === loading) {
        const actualPixels = canvas.width * canvas.height
        this.cachedPixels += actualPixels - entry.pixels
        entry.pixels = actualPixels
        this.trimCache()
      }
      await page.render({ canvas, viewport, background: '#ffffff' }).promise
      return { canvas, label: `第 ${index + 1} 页` }
    }).catch(error => {
      if (this.cache.get(key)?.loading === loading) this.drop(key)
      throw error
    })
    const pixels = Math.min(4096, Math.ceil(layout.width * (layout.heightScale ?? 1) * density)) *
      Math.min(4096, Math.ceil(layout.height * (layout.heightScale ?? 1) * density))
    this.cache.set(key, { loading, pixels })
    this.cachedPixels += pixels
    this.trimCache()
    return loading
  }

  private drop(key: string) {
    const entry = this.cache.get(key)
    if (entry) this.cachedPixels -= entry.pixels
    this.cache.delete(key)
  }

  private trimCache() {
    while (this.cache.size > 8 || (this.cache.size > 2 && this.cachedPixels > 18 * 1024 ** 2)) {
      this.drop(this.cache.keys().next().value!)
    }
  }

  async spread(locator: Locator, layout: Geometry) {
    const total = this.pdf.numPages
    const from = Math.min(total - 1, Math.max(locator.offset, 0))
    const to = Math.min(total, from + layout.count)
    const pages = await Promise.all(Array.from({ length: to - from }, (_, index) => this.page(from + index, layout)))
    return {
      pages,
      locator: this.position(from),
      next: to < total ? this.position(to) : undefined,
      previous: from > 0 ? this.position(Math.max(0, from - layout.count)) : undefined,
      label: to === from + 1 ? `${to} / ${total}` : `${from + 1}–${to} / ${total}`,
      progress: to / total * 100,
    }
  }

  warm(position: Locator, layout: Geometry) {
    if (!this.disposed) void this.spread(position, layout).catch(() => {})
  }

  dispose() {
    this.disposed = true
    this.cache.clear()
    this.cachedPixels = 0
    void this.task.destroy().catch(() => {})
  }
}
