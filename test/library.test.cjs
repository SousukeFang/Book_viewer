const assert = require('node:assert/strict')
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { Library } = require('../src/main/library.cjs')

async function workspace(context) {
  const path = await mkdtemp(join(tmpdir(), 'jianye-test-'))
  context.after(() => rm(path, { recursive: true, force: true }))
  return path
}

test('copies imports, deduplicates content and restores a missing book', async context => {
  const path = await workspace(context)
  const library = new Library(join(path, 'Library'), join(path, 'guide.pdf'))
  await library.initialize()
  const source = join(path, '小说.txt')
  const copy = join(path, '重命名.txt')
  await writeFile(source, '本地阅读', 'utf8')
  await writeFile(copy, await readFile(source))

  const { book } = await library.importFile(source)
  assert.equal(book.title, '小说')
  assert.notEqual(library.path(book.id), source)
  assert.equal((await library.importFile(copy)).duplicate, true)
  assert.equal(library.snapshot().books.length, 2)
  await rm(library.path(book.id))
  const restored = await library.importFile(copy)
  assert.equal(restored.book.id, book.id)
  assert.equal(restored.duplicate, false)
  assert.equal(Buffer.from(await library.read(book.id, 0, 6)).toString(), '本地')
})

test('persists position, bookmarks and settings across a restart', async context => {
  const path = await workspace(context)
  const directory = join(path, 'Library')
  const guide = join(path, 'guide.pdf')
  const initial = new Library(directory, guide)
  await initial.initialize()
  const first = { chapter: 0, offset: 2 }
  const next = { chapter: 0, offset: 4 }
  await Promise.all([
    initial.updateReading('guide', { kind: 'position', locator: first, progress: 50 }),
    initial.updateReading('guide', { kind: 'add', locator: first, label: '第 3 页' }),
    initial.updateReading('guide', { kind: 'position', locator: next, progress: 80 }),
    initial.saveSettings({ theme: 'dark', reminder: '19:30' }),
  ])

  const restarted = new Library(directory, guide)
  await restarted.initialize()
  const { reading, settings } = restarted.snapshot()
  assert.deepEqual(reading.guide.locator, next)
  assert.deepEqual(reading.guide.bookmarks[0].locator, first)
  assert.equal(settings.theme, 'dark')
  assert.equal(settings.reminder, '19:30')
})
