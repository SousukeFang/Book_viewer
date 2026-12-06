import type {} from './model'

type Reply = { id: number; error?: string; value?: unknown }
type WebView = {
  postMessage(message: object): void
  addEventListener(event: 'message', listener: (message: MessageEvent<Reply>) => void): void
}

const webview = (window as Window & { chrome?: { webview?: WebView } }).chrome?.webview

if (webview && !window.jianye) {
  let sequence = 0
  const pending = new Map<number, (reply: Reply) => void>()
  webview.addEventListener('message', event => {
    pending.get(event.data.id)?.(event.data)
    pending.delete(event.data.id)
  })

  function invoke<T>(method: string, parameters: object = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = ++sequence
      pending.set(id, reply => reply.error ? reject(new Error(reply.error)) : resolve(reply.value as T))
      webview!.postMessage({ id, method, ...parameters })
    })
  }

  window.jianye = {
    getLibrary: () => invoke('list'),
    importBooks: () => invoke('import'),
    openFolder: () => invoke('folder'),
    fileInfo: book => invoke('info', { book }),
    read: async (book, start, end) => {
      const response = await fetch(`https://books.jianye.test/${encodeURIComponent(book)}?start=${start}&end=${end}`)
      if (!response.ok) throw new Error('无法读取书籍文件。')
      return new Uint8Array(await response.arrayBuffer())
    },
    updateReading: (book, action) => invoke('reading', { book, action }),
    saveSettings: settings => invoke('settings', { settings }),
    toggleFullscreen: () => invoke('fullscreen'),
    quit: () => invoke('quit'),
  }
}
