import { unzipSync } from 'fflate'
import { readBytes } from './model'
import type { Book, DocumentReader, Geometry, Locator, Page } from './model'

type TextBlock = { kind: 'title' | 'paragraph' | 'quote' | 'pre'; text: string }
type ImageBlock = { kind: 'image'; url: string; alt: string; ratio: number }
type Block = TextBlock | ImageBlock
type Chapter = { name: string; blocks: Block[]; length: number }
type TextPage = { start: number; end: number; blocks: Block[] }
const imageMime = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'], ['gif', 'image/gif'], ['avif', 'image/avif'],
])
const maxChapter = 24_000
const blockSize = (block: Block) => block.kind === 'image' ? 1 : block.text.length
const parser = new DOMParser()
const utf8 = new TextDecoder()

function archivePath(base: string, target: string) {
  if (!target || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(target)) return ''
  const path = new URL(target, `https://book.invalid/${base}`)
  if (path.hostname !== 'book.invalid') return ''
  return decodeURIComponent(path.pathname.slice(1))
}

function xml(bytes: Uint8Array) {
  return parser.parseFromString(utf8.decode(bytes), 'application/xml')
}

function addChapters(chapters: Chapter[], name: string, blocks: Block[]) {
  let section: Chapter = { name, blocks: [], length: 0 }
  for (const block of blocks) {
    if (section.length >= maxChapter) {
      chapters.push(section)
      section = { name, blocks: [], length: 0 }
    }
    section.blocks.push(block)
    section.length += blockSize(block)
  }
  if (section.blocks.length) chapters.push(section)
}

function addText(blocks: Block[], kind: TextBlock['kind'], text: string) {
  const normalized = (kind === 'pre' ? text : text.replace(/\s+/g, ' ')).trim()
  if (!normalized) return
  for (let start = 0; start < normalized.length;) {
    let end = Math.min(normalized.length, start + 5000)
    const tail = normalized.charCodeAt(end - 1)
    if (tail >= 0xd800 && tail <= 0xdbff && end < normalized.length) end += 1
    blocks.push({ kind, text: normalized.slice(start, end) })
    start = end
  }
}

async function openEpub(data: Uint8Array<ArrayBuffer>) {
  let uncompressed = 0
  const entries = unzipSync(data, { filter: file => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    const image = imageMime.has(ext)
    if (!image && !['xml', 'opf', 'xhtml', 'html', 'htm'].includes(ext)) return false
    if (file.originalSize > (image ? 20 : 5) * 1024 ** 2) throw new Error('EPUB 中有过大的资源。')
    uncompressed += file.originalSize
    if (uncompressed > 160 * 1024 ** 2) throw new Error('EPUB 解压后超过大小上限。')
    return true
  } })
  const container = entries['META-INF/container.xml']
  if (!container) throw new Error('文件缺少 EPUB 容器信息。')
  const packagePath = xml(container).getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path')
  if (!packagePath || !Object.hasOwn(entries, packagePath)) throw new Error('EPUB 的目录文件缺失。')
  const opf = xml(entries[packagePath])
  const manifest = new Map(Array.from(opf.getElementsByTagNameNS('*', 'item'), item => [
    item.getAttribute('id'), archivePath(packagePath, item.getAttribute('href') ?? ''),
  ]))
  const spine = Array.from(opf.getElementsByTagNameNS('*', 'itemref'))
    .filter(item => item.getAttribute('linear') !== 'no')
    .map(item => manifest.get(item.getAttribute('idref')))
  const chapters: Chapter[] = []
  const images = new Map<string, ImageBlock>()
  try {
    for (const path of spine) {
      if (!path || !Object.hasOwn(entries, path)) continue
      const markup = utf8.decode(entries[path])
      const doc = parser.parseFromString(markup, 'text/html')
      const blocks: Block[] = []
      const walk = async (node: Node): Promise<void> => {
        if (node.nodeType === Node.TEXT_NODE) {
          addText(blocks, 'paragraph', node.textContent ?? '')
          return
        }
        if (!(node instanceof Element)) return
        const local = node.localName
        if (['script', 'style', 'noscript', 'svg', 'math', 'video', 'audio', 'iframe', 'object'].includes(local)) return
        if (local === 'img') {
          const alt = node.getAttribute('alt') ?? ''
          const imagePath = archivePath(path, node.getAttribute('src') ?? '')
          const type = imageMime.get(imagePath.split('.').pop()?.toLowerCase() ?? '')
          if (!type || !Object.hasOwn(entries, imagePath)) {
            addText(blocks, 'paragraph', alt)
            return
          }
          let image = images.get(imagePath)
          if (!image) {
            const url = URL.createObjectURL(new Blob([new Uint8Array(entries[imagePath])], { type }))
            const decoded = new Image()
            decoded.src = url
            try {
              await decoded.decode()
              image = { kind: 'image', url, alt, ratio: decoded.width / decoded.height || 1 }
              images.set(imagePath, image)
            } catch {
              URL.revokeObjectURL(url)
              addText(blocks, 'paragraph', alt)
              return
            }
          }
          blocks.push({ ...image, alt })
          return
        }
        const kind = /^h[1-6]$/.test(local) ? 'title'
          : local === 'blockquote' ? 'quote' : local === 'pre' ? 'pre' : 'paragraph'
        const textBlock = /^h[1-6]$/.test(local) || ['p', 'li', 'blockquote', 'pre', 'figcaption', 'td'].includes(local)
        if (textBlock && !node.querySelector('img, p, li, h1, h2, h3, h4, h5, h6')) {
          const text = Array.from(node.childNodes, child =>
            child instanceof HTMLBRElement ? '\n' : child.textContent ?? '').join('')
          addText(blocks, kind, text)
          return
        }
        for (const child of node.childNodes) await walk(child)
      }
      await walk(doc.body)
      const name = doc.querySelector('h1, h2, h3')?.textContent?.trim() ||
        doc.title.trim() || `第 ${chapters.length + 1} 章`
      addChapters(chapters, name.slice(0, 100), blocks)
    }
    if (!chapters.length) throw new Error('这本 EPUB 没有可读取的章节，可能受 DRM 保护。')
    return new ReflowReader(chapters, Array.from(images.values(), image => image.url))
  } catch (error) {
    for (const image of images.values()) URL.revokeObjectURL(image.url)
    throw error
  }
}

export async function openReflow(book: Book): Promise<DocumentReader> {
  const { size } = await window.jianye.fileInfo(book.id)
  const data = await readBytes(book.id, 0, size)
  if (book.format === 'epub') return openEpub(data)
  let text = utf8.decode(data)
  if (data[0] === 0xff && data[1] === 0xfe) text = new TextDecoder('utf-16le').decode(data)
  else if (data[0] === 0xfe && data[1] === 0xff) text = new TextDecoder('utf-16be').decode(data)
  else if (text.includes('\uFFFD')) text = new TextDecoder('gb18030').decode(data)
  const blocks: Block[] = []
  for (const paragraph of text.split(/\r\n|\n|\r/)) addText(blocks, 'paragraph', paragraph)
  const chapters: Chapter[] = []
  addChapters(chapters, book.title, blocks)
  if (!chapters.length) throw new Error('这个文本文件没有可读取的内容。')
  return new ReflowReader(chapters, [])
}

function blockElement(block: Block, layout: Geometry) {
  if (block.kind === 'image') {
    const image = document.createElement('img')
    image.src = block.url
    image.alt = block.alt
    const width = Math.floor(Math.max(1, Math.min(layout.width - 120, (layout.height - 150) * block.ratio)))
    image.width = width
    image.height = Math.floor(width / block.ratio)
    return image
  }
  const tag = { title: 'h2', paragraph: 'p', quote: 'blockquote', pre: 'pre' }[block.kind]
  const element = document.createElement(tag)
  element.textContent = block.text
  return element
}

function sheet(layout: Geometry) {
  const element = document.createElement('article')
  element.className = 'text-page'
  element.style.width = `${layout.width}px`
  element.style.height = `${layout.height}px`
  return element
}

function paginate(chapter: Chapter, layout: Geometry) {
  const pages: TextPage[] = []
  const probe = sheet(layout)
  probe.classList.add('probe')
  probe.setAttribute('aria-hidden', 'true')
  document.body.append(probe)
  let page: TextPage = { start: 0, end: 0, blocks: [] }

  const flush = () => {
    if (!page.blocks.length) return
    pages.push(page)
    page = { start: page.end, end: page.end, blocks: [] }
    probe.replaceChildren()
  }
  const commit = (block: Block, size: number) => {
    page.blocks.push(block)
    page.end += size
  }
  const fits = () => probe.scrollHeight <= probe.clientHeight
  try {
    for (const block of chapter.blocks) {
      if (block.kind === 'image') {
        const element = blockElement(block, layout)
        probe.append(element)
        if (!fits() && page.blocks.length) {
          flush()
          probe.append(element)
        }
        commit(block, 1)
        continue
      }

      let remaining = block.text
      while (remaining.length) {
        const element = blockElement({ ...block, text: remaining }, layout)
        probe.append(element)
        if (fits()) {
          commit({ ...block, text: remaining }, remaining.length)
          break
        }
        if (block.kind === 'title' && page.blocks.length) {
          flush()
          continue
        }

        let low = 0
        let high = remaining.length
        while (low + 1 < high) {
          const mid = Math.floor((low + high) / 2)
          element.textContent = remaining.slice(0, mid)
          if (fits()) low = mid
          else high = mid
        }
        if (low < 12 && page.blocks.length) {
          flush()
          continue
        }
        let split = Math.max(1, low)
        const boundary = remaining.lastIndexOf(' ', split)
        if (boundary > split - 18 && boundary > 0) split = boundary + 1
        const tail = remaining.charCodeAt(split - 1)
        if (tail >= 0xd800 && tail <= 0xdbff && split < remaining.length) {
          split = split === 1 ? 2 : split - 1
        }
        const fragment = remaining.slice(0, split)
        commit({ ...block, text: fragment }, split)
        remaining = remaining.slice(split)
        flush()
      }
    }
    flush()
    return pages
  } finally {
    probe.remove()
  }
}

class ReflowReader implements DocumentReader {
  private readonly cache = new Map<number, TextPage[]>()
  private readonly cumulative = [0]
  private key = ''

  constructor(private chapters: Chapter[], private links: string[]) {
    for (const chapter of chapters) this.cumulative.push(this.cumulative.at(-1)! + chapter.length)
  }

  private pages(chapter: number, layout: Geometry): TextPage[] {
    const key = `${layout.width}:${layout.height}`
    if (key !== this.key) {
      this.cache.clear()
      this.key = key
    }
    const cached = this.cache.get(chapter)
    if (cached) return cached
    const pages = paginate(this.chapters[chapter], layout)
    this.cache.set(chapter, pages)
    if (this.cache.size > 5) this.cache.delete(this.cache.keys().next().value!)
    return pages
  }

  async spread(locator: Locator, layout: Geometry) {
    const chapter = Math.min(locator.chapter, this.chapters.length - 1)
    const pages = this.pages(chapter, layout)
    const index = Math.max(0, pages.findLastIndex(page => page.start <= locator.offset))
    const from = { chapter, offset: pages[index].start }
    const result: Page[] = []
    let endChapter = chapter
    let endIndex = index
    for (let count = 0; count < layout.count; count++) {
      const group = this.pages(endChapter, layout)
      const page = group[endIndex]
      const content = sheet(layout)
      for (const block of page.blocks) content.append(blockElement(block, layout))
      result.push({ content, label: `${this.chapters[endChapter].name} · ${endIndex + 1} / ${group.length}` })
      if (count + 1 === layout.count) break
      if (endIndex + 1 < group.length) endIndex++
      else if (endChapter + 1 < this.chapters.length) {
        endChapter++
        endIndex = 0
      } else break
    }
    const endPages = this.pages(endChapter, layout)
    const next = endIndex + 1 < endPages.length ? { chapter: endChapter, offset: endPages[endIndex + 1].start }
      : endChapter + 1 < this.chapters.length ? { chapter: endChapter + 1, offset: 0 } : undefined
    let previous: Locator | undefined
    let previousChapter = chapter
    let previousIndex = index
    for (let count = 0; count < layout.count; count++) {
      if (previousIndex > 0) previousIndex--
      else if (previousChapter > 0) {
        previousChapter--
        previousIndex = this.pages(previousChapter, layout).length - 1
      } else break
      previous = { chapter: previousChapter, offset: this.pages(previousChapter, layout)[previousIndex].start }
    }
    const progress = (this.cumulative[endChapter] + endPages[endIndex].end) / this.cumulative.at(-1)! * 100
    return { pages: result, locator: from, next, previous, label: result[0].label, progress }
  }

  dispose() {
    this.cache.clear()
    for (const link of this.links) URL.revokeObjectURL(link)
  }
}
