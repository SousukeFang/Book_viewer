import {
  ArrowDownToLine, ArrowLeft, ArrowRight, Bell, BookMarked, BookOpen, Bookmark, Check,
  ChevronLeft, ChevronRight, Columns2, FileText, FolderOpen, LayoutGrid, LibraryBig, List, Maximize, Plus, Search,
  Settings2, X, createElement,
} from 'lucide'
import type { Book } from './model'

const glyphs = {
  download: ArrowDownToLine, back: ArrowLeft, right: ArrowRight, bell: Bell, marked: BookMarked,
  book: BookOpen, bookmark: Bookmark, check: Check, previous: ChevronLeft, next: ChevronRight,
  columns: Columns2, file: FileText, folder: FolderOpen, shelf: LibraryBig,
  grid: LayoutGrid, list: List,
  fullscreen: Maximize, plus: Plus, search: Search, settings: Settings2, close: X,
}
type IconName = keyof typeof glyphs

export function icon(name: IconName) {
  const element = createElement(glyphs[name], { 'aria-hidden': 'true' })
  return element
}

export function node<K extends keyof HTMLElementTagNameMap>(tag: K, classes = '', text?: string) {
  const element = document.createElement(tag)
  if (classes) element.className = classes
  if (text !== undefined) element.textContent = text
  return element
}

export function button(label: string, glyph: IconName, action: () => void, classes = 'icon-button', showLabel = false) {
  const element = node('button', classes)
  element.type = 'button'
  element.title = label
  element.setAttribute('aria-label', label)
  if (showLabel && glyph === 'right') element.append(label, icon(glyph))
  else {
    element.append(icon(glyph))
    if (showLabel) element.append(label)
  }
  element.addEventListener('click', action)
  return element
}

export function cover(book: Book, hero = false) {
  const result = node('div', `cover cover-${book.format}${hero ? ' cover-large' : ''}`)
  result.setAttribute('aria-hidden', 'true')
  if (book.id === 'guide') result.classList.add('cover-guide')
  const imprint = node('span', 'imprint')
  imprint.append(icon(book.id === 'guide' ? 'book' : 'file'))
  result.append(imprint, node('span', 'cover-title', book.title), node('span', 'cover-format', book.format.toUpperCase()))
  return result
}
