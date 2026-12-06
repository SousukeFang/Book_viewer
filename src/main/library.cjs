const { createHash, randomUUID } = require('node:crypto')
const { createReadStream, createWriteStream } = require('node:fs')
const { mkdir, open, readFile, rename, rm, stat, writeFile } = require('node:fs/promises')
const { basename, extname, join } = require('node:path')
const { Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const guide = {
  id: 'guide',
  title: '在简页读书',
  format: 'pdf',
  author: '简页使用指南',
  addedAt: 0,
}
const defaultSettings = { theme: 'system', hdr: 'auto', layout: 'auto', reminder: '' }
const limits = { pdf: 2 * 1024 ** 3, epub: 96 * 1024 ** 2, txt: 12 * 1024 ** 2 }

function validLocator(value) {
  return value && Number.isSafeInteger(value.chapter) && value.chapter >= 0 &&
    Number.isSafeInteger(value.offset) && value.offset >= 0
}

function publicBook(book) {
  const { file, hash, ...visible } = book
  return visible
}

class Library {
  constructor(directory, guidePath) {
    this.directory = directory
    this.guidePath = guidePath
    this.booksDirectory = join(directory, 'Books')
    this.indexPath = join(directory, 'library.json')
    this.pending = Promise.resolve()
  }

  async initialize() {
    await mkdir(this.booksDirectory, { recursive: true })
    try {
      this.state = JSON.parse(await readFile(this.indexPath, 'utf8'))
      if (this.state.version !== 1 || !Array.isArray(this.state.books) ||
          !this.state.reading || !this.state.settings) throw new Error('Invalid library schema')
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('无法读取书库索引，请检查 Library/library.json。', { cause: error })
      this.state = { version: 1, books: [], reading: {}, settings: { ...defaultSettings } }
      await this.write(this.state)
    }
  }

  async write(state) {
    const temporary = join(this.directory, `.library-${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, JSON.stringify(state, null, 2), { encoding: 'utf8', flush: true })
      await rename(temporary, this.indexPath)
    } finally {
      await rm(temporary, { force: true }).catch(() => {})
    }
  }

  change(callback) {
    const task = this.pending.then(async () => {
      const next = structuredClone(this.state)
      const result = await callback(next)
      if (result.changed) {
        await this.write(next)
        this.state = next
      }
      return result.value
    })
    this.pending = task.catch(() => {})
    return task
  }

  snapshot() {
    return {
      directory: this.directory,
      books: [...this.state.books.map(publicBook), guide],
      reading: this.state.reading,
      settings: { ...defaultSettings, ...this.state.settings },
    }
  }

  book(id) {
    const book = id === guide.id ? guide : this.state.books.find(entry => entry.id === id)
    if (!book) throw new Error('书库中找不到这本书。')
    return book
  }

  path(id) {
    const book = this.book(id)
    return book.id === guide.id ? this.guidePath : join(this.booksDirectory, `${book.id}.${book.format}`)
  }

  async info(id) {
    try {
      return { size: (await stat(this.path(id))).size }
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('书籍文件已移动或删除。')
      throw error
    }
  }

  async read(id, start, end) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 ||
        end <= start || end - start > 2 * 1024 ** 2) throw new Error('无效的读取范围。')
    const handle = await open(this.path(id), 'r')
    try {
      const bytes = new Uint8Array(end - start)
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, start)
      return bytes.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
  }

  importFile(source) {
    return this.change(async state => {
      const format = extname(source).slice(1).toLowerCase()
      const size = (await stat(source)).size
      if (!Object.hasOwn(limits, format) || size < 1 || size > limits[format]) {
        throw new Error('格式不受支持、文件为空或超过导入大小上限。')
      }

      const id = randomUUID()
      const temporary = join(this.booksDirectory, `.${id}.import`)
      const destination = join(this.booksDirectory, `${id}.${format}`)
      const hash = createHash('sha256')
      let copied = 0
      const digest = new Transform({
        transform(chunk, encoding, done) {
          copied += chunk.length
          if (copied > limits[format]) {
            done(new Error('导入过程中，文件超过大小上限。'))
            return
          }
          hash.update(chunk)
          done(null, chunk)
        },
      })
      try {
        await pipeline(createReadStream(source), digest, createWriteStream(temporary, { flags: 'wx' }))
        if (copied === 0) throw new Error('书籍文件为空。')
        const fingerprint = hash.digest('hex')
        const existing = state.books.find(book => book.hash === fingerprint && book.format === format)
        if (existing) {
          try {
            await stat(this.path(existing.id))
          } catch (error) {
            if (error.code !== 'ENOENT') throw error
            await rename(temporary, this.path(existing.id))
            return { changed: false, value: { book: publicBook(existing), duplicate: false } }
          }
          return { changed: false, value: { book: publicBook(existing), duplicate: true } }
        }
        const book = {
          id,
          title: basename(source, extname(source)).trim() || '未命名',
          format,
          hash: fingerprint,
          addedAt: Date.now(),
        }
        await rename(temporary, destination)
        state.books.unshift(book)
        try {
          await this.write(state)
        } catch (error) {
          await rm(destination, { force: true }).catch(() => {})
          throw error
        }
        this.state = state
        return { changed: false, value: { book: publicBook(book), duplicate: false } }
      } finally {
        await rm(temporary, { force: true }).catch(() => {})
      }
    })
  }

  updateReading(id, action) {
    return this.change(state => {
      this.book(id)
      const entry = state.reading[id] ??= { bookmarks: [], progress: 0, openedAt: 0 }
      if (action.kind === 'position' && validLocator(action.locator) && Number.isFinite(action.progress)) {
        entry.locator = action.locator
        entry.progress = Math.min(100, Math.max(0, action.progress))
        entry.openedAt = Date.now()
      } else if (action.kind === 'add' && validLocator(action.locator) && typeof action.label === 'string') {
        const matches = bookmark => bookmark.locator.chapter === action.locator.chapter &&
          bookmark.locator.offset === action.locator.offset
        if (!entry.bookmarks.some(matches)) {
          entry.bookmarks.unshift({
            id: randomUUID(), locator: action.locator, label: action.label.slice(0, 160),
          })
        }
      } else if (action.kind === 'remove') {
        entry.bookmarks = entry.bookmarks.filter(bookmark => bookmark.id !== action.id)
      } else {
        throw new Error('无效的阅读操作。')
      }
      return { changed: true, value: entry }
    })
  }

  saveSettings(patch) {
    return this.change(state => {
      const settings = { ...defaultSettings, ...state.settings }
      for (const [key, choices] of Object.entries({
        theme: ['system', 'light', 'dark'], hdr: ['auto', 'off'], layout: ['auto', 'single', 'spread'],
      })) {
        if (choices.includes(patch[key])) settings[key] = patch[key]
      }
      if (patch.reminder === '' || (typeof patch.reminder === 'string' &&
          /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(patch.reminder))) settings.reminder = patch.reminder
      state.settings = settings
      return { changed: true, value: settings }
    })
  }
}

module.exports = { Library }
