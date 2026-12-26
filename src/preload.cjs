/*
 * ModuDock Módulos (Windows) — ponte entre o renderer (isolado) e o processo
 * principal. Só isto fica exposto em window.modudock.
 */

const { contextBridge, ipcRenderer } = require('electron')

let activeStreamId = null
let activeStreamCleanup = null

/** Streaming de texto (SSE): onChunk recebe cada pedaço; devolve o resultado final. */
function streamFetch(options, onChunk) {
  if (activeStreamCleanup) activeStreamCleanup()

  const id = `s${Date.now()}-${Math.random().toString(36).slice(2)}`
  activeStreamId = id

  return new Promise((resolve) => {
    let settled = false
    const onChunkEvent = (_event, reqId, text) => {
      if (reqId === id && typeof onChunk === 'function') onChunk(text)
    }
    const cleanup = () => {
      ipcRenderer.removeListener('http:stream-chunk', onChunkEvent)
      ipcRenderer.removeListener('http:stream-end', onEndEvent)
      if (activeStreamId === id) {
        activeStreamId = null
        activeStreamCleanup = null
      }
    }
    const onEndEvent = (_event, reqId, result) => {
      if (reqId !== id || settled) return
      settled = true
      cleanup()
      resolve(result)
    }

    activeStreamCleanup = cleanup
    ipcRenderer.on('http:stream-chunk', onChunkEvent)
    ipcRenderer.on('http:stream-end', onEndEvent)
    ipcRenderer.invoke('http:stream', id, options).catch((error) => {
      if (settled) return
      settled = true
      cleanup()
      resolve({ ok: false, status: 0, aborted: false, error: String(error?.message ?? error) })
    })
  })
}

contextBridge.exposeInMainWorld('modudock', {
  platform: process.platform,

  getConfig: () => ipcRenderer.invoke('config:get'),
  updateConfig: (target, patch) => ipcRenderer.invoke('config:update', target, patch),
  onConfigChanged: (callback) => {
    const listener = (_event, config) => callback(config)
    ipcRenderer.on('config:changed', listener)
    return () => ipcRenderer.removeListener('config:changed', listener)
  },

  fetch: (options) => ipcRenderer.invoke('http:fetch', options),
  fetchImage: (url) => ipcRenderer.invoke('image:fetch', url),
  streamFetch,
  cancelStream: () => {
    const id = activeStreamId
    return id ? ipcRenderer.invoke('http:stream-cancel', id) : false
  },
  runCommand: (entry) => ipcRenderer.invoke('command:run', entry),

  notify: (title, body) => ipcRenderer.invoke('notify', title, body),
  openExternal: (url) => ipcRenderer.invoke('openExternal', url),

  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
  readClipboardRich: () => ipcRenderer.invoke('clipboard:read-rich'),
  writeClipboardRich: (entry) => ipcRenderer.invoke('clipboard:write-rich', entry),
  captureScreen: () => ipcRenderer.invoke('screen:capture'),

  systemStats: () => ipcRenderer.invoke('system:stats'),
  killProcess: (pid) => ipcRenderer.invoke('system:kill', pid),
  netLive: () => ipcRenderer.invoke('net:live'),
  runSpeedTest: () => ipcRenderer.invoke('net:speedtest'),
  cancelSpeedTest: () => ipcRenderer.invoke('net:speedtest-cancel'),
  onSpeedProgress: (callback) => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('net:progress', listener)
    return () => ipcRenderer.removeListener('net:progress', listener)
  },
  saveTextFile: (name, text) => ipcRenderer.invoke('file:saveText', name, text),

  mediaState: () => ipcRenderer.invoke('media:state'),
  mediaControl: (action, positionMs) => ipcRenderer.invoke('media:control', action, positionMs),

  beep: () => ipcRenderer.invoke('beep'),
  cacheRead: (name) => ipcRenderer.invoke('cache:read', name),
  cacheWrite: (name, data) => ipcRenderer.invoke('cache:write', name, data),

  setTrayTooltip: (text) => ipcRenderer.invoke('tray:setTooltip', text),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  appInfo: () => ipcRenderer.invoke('app:info'),
})
