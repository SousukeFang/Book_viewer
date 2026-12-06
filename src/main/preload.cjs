const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('jianye', {
  getLibrary: () => ipcRenderer.invoke('library:list'),
  importBooks: () => ipcRenderer.invoke('library:import'),
  openFolder: () => ipcRenderer.invoke('library:folder'),
  fileInfo: id => ipcRenderer.invoke('book:info', id),
  read: (id, start, end) => ipcRenderer.invoke('book:read', id, start, end),
  updateReading: (id, action) => ipcRenderer.invoke('book:reading', id, action),
  saveSettings: patch => ipcRenderer.invoke('settings:save', patch),
  toggleFullscreen: () => ipcRenderer.invoke('window:fullscreen'),
  quit: () => ipcRenderer.invoke('window:quit'),
})
