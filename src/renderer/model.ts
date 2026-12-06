export type Format = 'pdf' | 'epub' | 'txt'
export type Locator = { chapter: number; offset: number }
export type Book = { id: string; title: string; author?: string; format: Format; addedAt: number }
export type Bookmark = { id: string; label: string; locator: Locator }
export type Reading = { locator?: Locator; progress: number; openedAt: number; bookmarks: Bookmark[] }
export type Settings = {
  theme: 'system' | 'light' | 'dark'
  hdr: 'auto' | 'off'
  layout: 'auto' | 'single' | 'spread'
  turn: 'curl' | 'slide' | 'fade' | 'instant'
  libraryView: 'grid' | 'list'
  reminder: string
}
export type Snapshot = {
  directory: string
  books: Book[]
  reading: Record<string, Reading>
  settings: Settings
}
type ReadingAction = { kind: 'position'; locator: Locator; progress: number } |
  { kind: 'add'; locator: Locator; label: string } | { kind: 'remove'; id: string }

declare global {
  interface Window {
    jianye: {
      getLibrary(): Promise<Snapshot>
      importBooks(): Promise<{
        imported: { book: Book; duplicate: boolean }[]
        errors: { name: string; message: string }[]
        snapshot: Snapshot
      }>
      openFolder(): Promise<void>
      fileInfo(id: string): Promise<{ size: number }>
      read(id: string, start: number, end: number): Promise<Uint8Array<ArrayBuffer>>
      updateReading(id: string, action: ReadingAction): Promise<Reading>
      saveSettings(patch: Partial<Settings>): Promise<Settings>
      toggleFullscreen(): Promise<void>
      quit(): Promise<void>
    }
  }
}

export type Geometry = { width: number; height: number; count: 1 | 2; heightScale?: number }
export type Page = { label: string; canvas?: HTMLCanvasElement; content?: HTMLElement }
export type Spread = {
  pages: Page[]
  locator: Locator
  next?: Locator
  previous?: Locator
  label: string
  progress: number
}
export interface DocumentReader {
  spread(locator: Locator, layout: Geometry): Promise<Spread>
  dispose(): void
  warm?(position: Locator, layout: Geometry): void
}

export const firstPage: Locator = { chapter: 0, offset: 0 }
export const sameLocation = (a: Locator, b: Locator) => a.chapter === b.chapter && a.offset === b.offset
const readChunk = 2 * 1024 ** 2

export async function readBytes(id: string, start: number, end: number) {
  if (end - start <= readChunk) {
    const bytes = await window.jianye.read(id, start, end)
    if (bytes.byteLength !== end - start) throw new Error('读取时书籍文件已发生变化。')
    return bytes
  }
  const bytes = new Uint8Array(end - start)
  for (let cursor = start; cursor < end; cursor += readChunk) {
    const tail = Math.min(cursor + readChunk, end)
    const chunk = await window.jianye.read(id, cursor, tail)
    if (chunk.byteLength !== tail - cursor) throw new Error('读取时书籍文件已发生变化。')
    bytes.set(chunk, cursor - start)
  }
  return bytes
}
