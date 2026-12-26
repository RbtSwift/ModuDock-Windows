/*
 * ModuDock Módulos (Windows) — processo principal.
 *
 * Uma janela com a barra lateral dos módulos, um ícone na bandeja, a
 * configuração em JSON e a ponte de IPC que o renderer usa para HTTP, imagens,
 * notificações, área de transferência e links. Fechar a janela esconde para a
 * bandeja; "Sair" no menu da bandeja encerra de verdade.
 */

import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, Notification, shell, clipboard, ClipboardItem, desktopCapturer, screen } from 'electron'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEFAULT_CONFIG } from './core/defaults.js'
import { createStore } from './core/store.js'
import { createHttp } from './core/http.js'
import { createSystemStats } from './core/systemStats.js'
import { createNetLive } from './core/netLive.js'
import { createMedia } from './core/media.js'
import { runSpeedTest } from './core/speedTest.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ASSETS = path.join(__dirname, '..', 'assets')
const INDEX_HTML = path.join(__dirname, 'renderer', 'index.html')
const APP_TITLE = 'ModuDock Módulos'

let win = null
let tray = null
let quitting = false
let store = null
let http = null
let systemStats = null
let netLive = null
let media = null
let activeSpeedTest = null
const activeStreams = new Map()

const gotLock = app.requestSingleInstanceLock()

if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())
  app.whenReady().then(init)
}

function init() {
  if (process.platform === 'win32') app.setAppUserModelId('com.rbtswift.modudock.windows')

  store = createStore(path.join(app.getPath('userData'), 'modudock.json'), DEFAULT_CONFIG)
  http = createHttp()
  systemStats = createSystemStats()
  netLive = createNetLive()
  media = createMedia()

  registerIpc()
  createWindow()
  createTray()

  app.on('activate', () => showWindow())
}

function createWindow() {
  win = new BrowserWindow({
    width: 1060,
    height: 740,
    minWidth: 760,
    minHeight: 520,
    title: APP_TITLE,
    icon: path.join(ASSETS, 'icon.png'),
    backgroundColor: '#15171c',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })

  Menu.setApplicationMenu(null)
  win.loadFile(INDEX_HTML)

  win.once('ready-to-show', () => {
    win.show()
    maybeSmokeShot()
  })

  win.on('close', (event) => {
    if (!quitting && store.get().window?.closeToTray !== false && tray) {
      event.preventDefault()
      win.hide()
    }
  })

  win.on('closed', () => {
    win = null
  })

  // Nenhum link sai do app: tudo que não é a própria página abre no navegador.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return
    event.preventDefault()
    openExternal(url)
  })
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(path.join(ASSETS, 'tray.png'))
    if (icon.isEmpty()) return
    tray = new Tray(icon)
    tray.setToolTip(APP_TITLE)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: `Abrir ${APP_TITLE}`, click: () => showWindow() },
      { type: 'separator' },
      { label: 'Sair', click: () => quit() },
    ]))
    tray.on('click', () => {
      if (win?.isVisible() && !win.isMinimized()) win.hide()
      else showWindow()
    })
  } catch (error) {
    // Sem bandeja (sessão sem suporte), o app continua funcionando pela janela.
    console.error(`ModuDock: não foi possível criar o ícone da bandeja — ${error}`)
    tray = null
  }
}

function showWindow() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function quit() {
  quitting = true
  app.quit()
}

app.on('before-quit', () => {
  quitting = true
})

// A janela escondida na bandeja mantém o app vivo.
app.on('window-all-closed', () => {})

/* --------------------------------------------------------------- auxiliares */

function openExternal(url) {
  const value = String(url ?? '').trim()
  if (!/^https?:\/\//i.test(value)) return false
  shell.openExternal(value).catch((error) => {
    console.error(`ModuDock: não foi possível abrir ${value} — ${error}`)
  })
  return true
}

function notify(title, body) {
  if (!Notification.isSupported()) return
  try {
    const notification = new Notification({
      title: String(title ?? APP_TITLE),
      body: String(body ?? ''),
      icon: path.join(ASSETS, 'icon.png'),
    })
    notification.on('click', () => showWindow())
    notification.show()
  } catch (error) {
    console.error(`ModuDock: falha ao mostrar a notificação — ${error}`)
  }
}

function cacheFile(name) {
  const safe = String(name ?? '').replace(/\\/g, '/')
  if (!/^[a-zA-Z0-9/_.-]+$/.test(safe) || safe.includes('..')) return null
  return path.join(app.getPath('userData'), 'cache', safe)
}

function readCache(name) {
  const file = cacheFile(name)
  if (!file) return null
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function writeCache(name, data) {
  const file = cacheFile(name)
  if (!file) return false
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8')
    fs.renameSync(tmp, file)
    return true
  } catch (error) {
    console.error(`ModuDock: falha ao gravar o cache ${name} — ${error}`)
    return false
  }
}

function hostOf(url) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** Aspas simples no padrão do shell: 'texto' com '\\'' para cada aspa. */
function shellQuote(text) {
  return `'${String(text).replaceAll("'", "'\\''")}'`
}

/* Imagem copiada maior que isto fica de fora do histórico (evita JSON gigante). */
const MAX_CLIPBOARD_IMAGE_BYTES = 8 * 1024 * 1024

/** Texto ou imagem atual da área de transferência, com hash para deduplicar. */
/**
 * Lê a área de transferência no Electron 45 (API assíncrona, estilo W3C):
 * primeiro texto; se não houver, a primeira imagem disponível, convertida
 * para PNG. Devolve { kind, mimetype, text | dataUrl, size, hash } ou null.
 */
async function readClipboardRich() {
  try {
    const text = await clipboard.readText()
    if (typeof text === 'string' && text.trim()) {
      return {
        kind: 'text',
        mimetype: 'text/plain;charset=utf-8',
        text,
        size: Buffer.byteLength(text, 'utf8'),
        hash: crypto.createHash('sha1').update(text, 'utf8').digest('hex'),
      }
    }

    const items = await clipboard.read()
    for (const item of Array.isArray(items) ? items : []) {
      const types = Array.isArray(item?.types) ? item.types : []
      const type = types.includes('image/png') ? 'image/png' : types.find((candidate) => candidate.startsWith('image/'))
      if (!type) continue

      const payload = await item.getType(type)
      if (!payload || typeof payload.arrayBuffer !== 'function') continue

      let png = Buffer.from(await payload.arrayBuffer())
      if (png.length === 0) continue
      const image = nativeImage.createFromBuffer(png)
      if (image.isEmpty()) continue
      if (type !== 'image/png') png = image.toPNG()
      if (png.length === 0 || png.length > MAX_CLIPBOARD_IMAGE_BYTES) continue

      // O hash usa os pixels (e não o PNG): copiar a imagem de volta pode
      // recodificá-la e o mesmo desenho precisa continuar sendo o mesmo item.
      const { width, height } = image.getSize()
      const hash = crypto.createHash('sha1')
        .update(`${width}x${height}:`)
        .update(image.toBitmap())
        .digest('hex')

      return {
        kind: 'image',
        mimetype: 'image/png',
        dataUrl: `data:image/png;base64,${png.toString('base64')}`,
        size: png.length,
        hash,
      }
    }
  } catch (error) {
    console.error(`ModuDock: falha ao ler a área de transferência — ${error}`)
  }
  return null
}

async function writeClipboardRich(entry) {
  try {
    if (entry?.kind === 'image' && typeof entry.dataUrl === 'string' && entry.dataUrl.startsWith('data:image/')) {
      const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(entry.dataUrl)
      if (!match) return false

      const buffer = Buffer.from(match[2], 'base64')
      if (buffer.length === 0) return false

      const image = nativeImage.createFromBuffer(buffer)
      if (image.isEmpty()) return false
      const png = match[1].toLowerCase() === 'image/png' ? buffer : image.toPNG()
      await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })])
      return true
    }
    await clipboard.writeText(String(entry?.text ?? ''))
    return true
  } catch (error) {
    console.error(`ModuDock: falha ao gravar na área de transferência — ${error}`)
    return false
  }
}

/**
 * Captura a tela principal para o Conta-gotas e a Régua. A janela é escondida
 * por um instante para a captura não incluir o próprio app; depois volta.
 */
async function captureScreen() {
  const display = screen.getPrimaryDisplay()
  const scale = display.scaleFactor || 1
  const width = Math.max(1, Math.round(display.size.width * scale))
  const height = Math.max(1, Math.round(display.size.height * scale))
  const wasVisible = Boolean(win?.isVisible())

  if (wasVisible) {
    win.hide()
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  try {
    // Se o sistema não responder (portal/pipewire travado, por exemplo), o
    // botão não fica preso: desiste depois de 8 segundos com um erro claro.
    let timer = 0
    const sources = await Promise.race([
      desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width, height },
      }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 8000)
      }),
    ])
    clearTimeout(timer)
    if (!Array.isArray(sources)) return { error: 'Tempo esgotado ao capturar a tela.' }

    const source = sources.find((item) => String(item.display_id) === String(display.id)) ?? sources[0]
    if (!source || source.thumbnail.isEmpty())
      return { error: 'Não foi possível capturar a tela.' }

    const size = source.thumbnail.getSize()
    return { dataUrl: source.thumbnail.toDataURL(), width: size.width, height: size.height }
  } catch (error) {
    return { error: String(error?.message ?? error) }
  } finally {
    if (wasVisible && win) {
      win.show()
      win.focus()
    }
  }
}

/** Salva um relatório de texto na pasta Downloads e devolve o caminho. */
function saveTextInDownloads(name, text) {
  try {
    const content = String(text ?? '')
    if (!content) return { ok: false, error: 'Relatório vazio.' }
    if (content.length > 5 * 1024 * 1024) return { ok: false, error: 'Relatório grande demais.' }

    const base = path.basename(String(name ?? 'relatorio.txt')).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'relatorio.txt'
    const folder = app.getPath('downloads')
    fs.mkdirSync(folder, { recursive: true })
    const target = path.join(folder, base.endsWith('.txt') ? base : `${base}.txt`)
    fs.writeFileSync(target, content, 'utf8')
    return { ok: true, path: target }
  } catch (error) {
    console.error(`ModuDock: falha ao salvar o relatório — ${error}`)
    return { ok: false, error: String(error?.message ?? error) }
  }
}

/**
 * Streaming para o Assistente de IA: lê a resposta em pedaços e manda cada
 * texto ao renderer por IPC. O id identifica o pedido para cancelar depois.
 */
async function streamFetch(event, id, options = {}) {
  const sender = event.sender
  const entry = { controller: new AbortController(), cancelled: false, timedOut: false }
  activeStreams.set(id, entry)

  const send = (channel, payload) => {
    if (!sender.isDestroyed()) sender.send(channel, id, payload)
  }
  const finish = (payload) => {
    activeStreams.delete(id)
    send('http:stream-end', payload)
  }

  const url = String(options.url ?? '')
  if (!/^https?:\/\//i.test(url)) {
    finish({ ok: false, status: 0, aborted: false, error: `Endereço inválido: ${url}` })
    return
  }

  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 180000)
  const timer = setTimeout(() => {
    entry.timedOut = true
    entry.controller.abort()
  }, timeoutMs)

  try {
    const headers = { 'User-Agent': 'ModuDock-Windows/0.1', ...(options.headers ?? {}) }
    if (options.body !== undefined)
      headers['Content-Type'] ??= options.contentType ?? 'application/json'

    const response = await fetch(url, {
      method: String(options.method ?? 'POST').toUpperCase(),
      headers,
      body: options.body,
      redirect: 'follow',
      signal: entry.controller.signal,
    })

    const outHeaders = {}
    response.headers.forEach((value, name) => {
      outHeaders[name.toLowerCase()] = value
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      finish({ ok: false, status: response.status, headers: outHeaders, body, aborted: false })
      return
    }

    const reader = response.body?.getReader()
    const decoder = new TextDecoder()
    if (reader) {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const text = decoder.decode(value, { stream: true })
        if (text) send('http:stream-chunk', text)
      }
      const tail = decoder.decode()
      if (tail) send('http:stream-chunk', tail)
    }

    finish({ ok: true, status: response.status, headers: outHeaders, aborted: entry.cancelled })
  } catch (error) {
    if (entry.cancelled) {
      finish({ ok: false, status: 0, aborted: true, error: 'Geração interrompida.' })
    } else if (entry.timedOut) {
      finish({ ok: false, status: 0, aborted: false, error: `Tempo esgotado ao falar com ${hostOf(url)}.` })
    } else {
      const detail = error?.cause?.message ?? error?.message ?? String(error)
      finish({ ok: false, status: 0, aborted: false, error: `Sem conexão com ${hostOf(url)}. Detalhe: ${detail}` })
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Roda um comando favorito do Lançador (cmd.exe no Windows; /bin/sh nos testes). */
async function runCommand(entry) {
  const command = String(entry?.command ?? '').trim()
  if (!command) return { ok: false, error: 'Comando vazio.' }

  const terminal = entry?.terminal === true
  try {
    let child
    if (process.platform === 'win32') {
      const args = terminal
        ? ['/d', '/s', '/c', `start "" cmd /k ${command}`]
        : ['/d', '/s', '/c', command]
      child = spawn('cmd.exe', args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: !terminal,
      })
    } else if (terminal) {
      const candidates = [
        ['gnome-terminal', ['--', 'bash', '-lc', command]],
        ['kgx', ['--', 'bash', '-lc', command]],
        ['x-terminal-emulator', ['-e', `bash -lc ${shellQuote(command)}`]],
        ['xterm', ['-e', `bash -lc ${shellQuote(command)}`]],
      ]
      const found = candidates.find(([program]) => {
        try {
          return fs.existsSync(`/usr/bin/${program}`)
        } catch {
          return false
        }
      })
      if (!found) return { ok: false, error: 'Nenhum terminal gráfico encontrado.' }
      child = spawn(found[0], found[1], { detached: true, stdio: 'ignore' })
    } else {
      child = spawn('/bin/sh', ['-c', command], { detached: true, stdio: 'ignore' })
    }

    await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('spawn', resolve)
    })
    child.unref()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) }
  }
}

function registerIpc() {
  ipcMain.handle('config:get', () => store.get())

  ipcMain.handle('config:update', (_event, target, patch) => {
    const config = store.update(target, patch)
    for (const window of BrowserWindow.getAllWindows())
      window.webContents.send('config:changed', config)
    return config
  })

  ipcMain.handle('http:fetch', (_event, options) => http.fetch(options))
  ipcMain.handle('image:fetch', (_event, url) => http.fetchImage(url))
  ipcMain.handle('http:stream', (event, id, options) => streamFetch(event, id, options))
  ipcMain.handle('http:stream-cancel', (_event, id) => {
    const entry = activeStreams.get(id)
    if (!entry) return false
    entry.cancelled = true
    entry.controller.abort()
    return true
  })
  ipcMain.handle('command:run', (_event, entry) => runCommand(entry))
  ipcMain.handle('notify', (_event, title, body) => notify(title, body))
  ipcMain.handle('openExternal', (_event, url) => openExternal(url))
  ipcMain.handle('clipboard:read', () => clipboard.readText())
  ipcMain.handle('clipboard:write', (_event, text) => clipboard.writeText(String(text ?? '')))
  ipcMain.handle('clipboard:read-rich', () => readClipboardRich())
  ipcMain.handle('clipboard:write-rich', (_event, entry) => writeClipboardRich(entry))
  ipcMain.handle('screen:capture', () => captureScreen())
  ipcMain.handle('system:stats', () => systemStats.sample())
  ipcMain.handle('system:kill', (_event, pid) => systemStats.kill(pid))
  ipcMain.handle('net:live', () => netLive.sample().catch((error) => ({
    interfaceName: '',
    localIp: '',
    down: 0,
    up: 0,
    sessionDown: 0,
    sessionUp: 0,
    error: String(error?.message ?? error),
  })))
  ipcMain.handle('net:speedtest', async (event) => {
    if (activeSpeedTest) return { ok: false, error: 'Já existe um teste de velocidade em andamento.' }
    const controller = new AbortController()
    const entry = { controller, cancelled: false }
    activeSpeedTest = entry
    try {
      const result = await runSpeedTest({
        signal: controller.signal,
        onProgress: (payload) => {
          if (!event.sender.isDestroyed()) event.sender.send('net:progress', payload)
        },
      })
      return { ok: true, result }
    } catch (error) {
      if (entry.cancelled) return { ok: false, cancelled: true }
      return { ok: false, error: String(error?.message ?? error) }
    } finally {
      if (activeSpeedTest === entry) activeSpeedTest = null
    }
  })
  ipcMain.handle('net:speedtest-cancel', () => {
    if (!activeSpeedTest) return false
    activeSpeedTest.cancelled = true
    activeSpeedTest.controller.abort()
    return true
  })
  ipcMain.handle('media:state', () => media.state())
  ipcMain.handle('media:control', (_event, action, positionMs) => media.control(action, positionMs))
  ipcMain.handle('file:saveText', (_event, name, text) => saveTextInDownloads(name, text))
  ipcMain.handle('beep', () => shell.beep())
  ipcMain.handle('cache:read', (_event, name) => readCache(name))
  ipcMain.handle('cache:write', (_event, name, data) => writeCache(name, data))

  ipcMain.handle('tray:setTooltip', (_event, text) => {
    tray?.setToolTip(String(text ?? APP_TITLE).slice(0, 120) || APP_TITLE)
  })

  ipcMain.handle('window:hide', () => {
    win?.hide()
  })

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
  }))
}

/*
 * Modo de verificação visual: com MODUDOCK_SMOKE_SHOT=<arquivo.png>, a janela
 * carrega, espera um pouco e grava uma captura antes de sair. Serve para
 * testar o app sem display (ver README).
 */
function maybeSmokeShot() {
  const target = process.env.MODUDOCK_SMOKE_SHOT
  if (!target || !win) return

  const delay = Number(process.env.MODUDOCK_SMOKE_DELAY ?? 4500)
  const view = process.env.MODUDOCK_SMOKE_VIEW ?? ''

  setTimeout(async () => {
    try {
      if (view) {
        await win.webContents.executeJavaScript(
          `window.__modudockShow?.(${JSON.stringify(view)})`,
        )
        await new Promise((resolve) => setTimeout(resolve, 2500))
      }
      const image = await win.webContents.capturePage()
      fs.writeFileSync(target, image.toPNG())
    } catch (error) {
      console.error(`ModuDock: falha na captura de verificação — ${error}`)
    }
    quit()
  }, delay)
}
