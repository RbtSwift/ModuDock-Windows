/*
 * ModuDock Módulos (Windows) — Histórico da Área de Transferência.
 *
 * O app verifica a área de transferência a cada segundo (texto ou imagem) e
 * guarda o que foi copiado num histórico em disco, com busca, itens fixados,
 * copiar de volta e remover. O contador de itens aparece na barra lateral.
 * Textos vazios são ignorados; textos longos são cortados em 20.000 caracteres;
 * imagens até 8 MB entram como PNG.
 */

import { h, clear } from '../lib/dom.js'
import { settingRow, toggle, numberInput, sectionTitle } from '../lib/settingsUi.js'
import {
  MAX_ROWS,
  clampLimit,
  filterHistory,
  formatBytes,
  isUrlText,
  mergeHistory,
  searchText,
  trimHistory,
} from '../lib/clipboardModel.js'

const MODULE_NAME = 'Histórico da área de transferência'
const POLL_MS = 1000
const SAVE_DELAY_MS = 400
const CACHE_NAME = 'clipboard/state.json'

function isValidItem(item) {
  if (!item || typeof item.id !== 'string' || !item.id) return false
  if (item.kind === 'image') return typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:image/')
  return typeof item.text === 'string'
}

export class ClipboardModule {
  static id = 'clipboard'
  static label = 'Área de transferência'
  static icon = '📋'
  static description = 'Histórico de textos, links e imagens copiados, com busca, fixar e copiar de volta.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.items = []
    this.query = ''
    this.ready = false
    this.capturing = false
    this.destroyed = true
    this.timer = 0
    this.saveTimer = 0
    this.dirty = false
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.items = []
    this.query = ''
    this.ready = false
    this.capturing = false
    this.dirty = false

    this.statusEl = h('p', { class: 'status', text: 'Carregando histórico…' })
    this.searchInput = h('input', {
      type: 'search',
      class: 'grow',
      placeholder: 'Buscar no histórico…',
      'aria-label': 'Buscar no histórico',
      oninput: (event) => {
        this.query = event.target.value
        this.renderList()
      },
    })
    this.listEl = h('div', { class: 'clip-list' })
    this.clearButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Limpar não fixados',
      onclick: () => this.clearUnpinned(),
    })

    this.section = h('section', { class: 'view', dataset: { view: ClipboardModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
        h('div', { class: 'view-actions' }, this.clearButton),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'toolbar' }, this.searchInput),
        this.listEl,
      ),
      h('p', {
        class: 'note',
        text: 'O app verifica a área de transferência a cada segundo enquanto está aberto, inclusive na bandeja. Clique num item para copiá-lo de volta.',
      }),
    )

    container.append(this.section)
    this.render()

    this.load().then(() => {
      if (this.destroyed) return
      this.ready = true
      this.render()
      this.capture()
    })

    this.timer = setInterval(() => this.capture(), POLL_MS)
  }

  unmount() {
    this.destroyed = true
    clearInterval(this.timer)
    this.timer = 0
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = 0
      this.persist()
    }
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
    this.listEl = null
  }

  onShow() {
    this.capture()
    this.renderList()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    if (previous.historyLimit !== cfg.historyLimit) {
      const next = trimHistory(this.items, clampLimit(cfg.historyLimit))
      if (next.length !== this.items.length) {
        this.items = next
        this.dirty = true
        this.saveSoon()
        this.render()
      }
    }

    if (previous.captureImages !== cfg.captureImages && cfg.captureImages !== false) this.capture()
  }

  /* -------------------------------------------------------------- disco */

  async load() {
    try {
      const state = await this.ctx.api.cacheRead(CACHE_NAME)
      const items = Array.isArray(state?.items) ? state.items.filter(isValidItem) : []
      if (!this.destroyed) this.items = items
    } catch (error) {
      console.error(`ModuDock: não foi possível ler o histórico da área de transferência — ${error}`)
    }
  }

  persist() {
    this.dirty = false
    this.ctx.api.cacheWrite(CACHE_NAME, { version: 1, items: this.items }).catch(() => {})
  }

  saveSoon() {
    if (this.saveTimer || this.destroyed) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = 0
      if (this.dirty) this.persist()
    }, SAVE_DELAY_MS)
  }

  /* ------------------------------------------------------------ captura */

  async capture() {
    if (this.capturing || this.destroyed || !this.ready) return
    this.capturing = true

    try {
      const clip = await this.ctx.api.readClipboardRich().catch(() => null)
      if (!clip || this.destroyed || !this.ready) return
      if (clip.kind === 'image' && this.cfg.captureImages === false) return

      const incoming = clip.kind === 'image'
        ? {
          id: clip.hash,
          kind: 'image',
          mimetype: clip.mimetype,
          dataUrl: clip.dataUrl,
          size: clip.size,
          ts: Date.now(),
        }
        : {
          id: clip.hash,
          kind: 'text',
          mimetype: clip.mimetype,
          text: clip.text,
          size: clip.size,
          ts: Date.now(),
        }

      const { items, changed } = mergeHistory(this.items, incoming, clampLimit(this.cfg.historyLimit))
      if (!changed) return

      this.items = items
      this.dirty = true
      this.saveSoon()
      this.render()
    } finally {
      this.capturing = false
    }
  }

  /* ------------------------------------------------------------- ações */

  async copyBack(item) {
    const ok = await this.ctx.api.writeClipboardRich(
      item.kind === 'image'
        ? { kind: 'image', dataUrl: item.dataUrl }
        : { kind: 'text', text: item.text },
    ).catch(() => false)

    if (ok === false) {
      this.ctx.toast('Não foi possível copiar de volta.', 'error')
      return
    }
    this.ctx.toast(item.kind === 'image'
      ? 'Imagem copiada de volta para a área de transferência.'
      : 'Texto copiado de volta para a área de transferência.')
  }

  togglePin(item) {
    this.items = this.items.map((candidate) =>
      candidate === item ? { ...candidate, pinned: !candidate.pinned } : candidate)
    this.dirty = true
    this.saveSoon()
    this.render()
  }

  removeItem(item) {
    this.items = this.items.filter((candidate) => candidate !== item)
    this.dirty = true
    this.saveSoon()
    this.render()
  }

  clearUnpinned() {
    this.items = this.items.filter((item) => item.pinned === true)
    this.dirty = true
    this.saveSoon()
    this.render()
  }

  /* ------------------------------------------------------------- render */

  render() {
    if (!this.listEl) return

    const count = this.items.length
    this.ctx.setBadge(count > 0 ? String(count) : '')
    this.statusEl.textContent = this.ready
      ? `${count} item${count === 1 ? '' : 's'} · monitorando a área de transferência`
      : 'Carregando histórico…'
    this.clearButton.hidden = count === 0
    this.renderList()
  }

  renderList() {
    if (!this.listEl) return

    clear(this.listEl)
    const visible = filterHistory(this.items, this.query).slice(0, MAX_ROWS)

    if (visible.length === 0) {
      this.listEl.append(h('div', {
        class: 'empty',
        text: this.query
          ? 'Nada encontrado para esta busca.'
          : 'O histórico está vazio. Copie um texto ou uma imagem para começar.',
      }))
      return
    }

    for (const item of visible) this.listEl.append(this.row(item))
  }

  row(item) {
    const isImage = item.kind === 'image'
    const icon = isImage
      ? h('img', { class: 'clip-thumb', src: item.dataUrl, alt: '' })
      : h('div', {
        class: 'clip-icon',
        'aria-hidden': 'true',
        text: isUrlText(item.text) ? '🔗' : '📄',
      })

    const preview = isImage ? searchText(item) : String(item.text ?? '').replace(/\s+/g, ' ').trim()
    const copy = () => this.copyBack(item)
    const stop = (handler) => (event) => {
      event.stopPropagation()
      handler()
    }

    return h('div', {
      class: `clip-row${item.pinned ? ' pinned' : ''}`,
      role: 'button',
      tabIndex: 0,
      title: 'Copiar de volta para a área de transferência',
      onclick: copy,
      onkeydown: (event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          copy()
        }
      },
    },
    icon,
    h('div', { class: 'clip-text' },
      h('div', { class: 'clip-preview', text: preview }),
      isImage ? h('div', { class: 'clip-caption', text: formatBytes(item.size) }) : null,
    ),
    h('div', { class: 'clip-actions' },
      h('button', {
        type: 'button',
        class: `btn${item.pinned ? ' active' : ''}`,
        text: item.pinned ? 'Soltar' : 'Fixar',
        title: item.pinned ? 'Desafixar do histórico' : 'Fixar no histórico (não sai no limite)',
        onclick: stop(() => this.togglePin(item)),
      }),
      h('button', {
        type: 'button',
        class: 'btn',
        text: 'Copiar',
        onclick: stop(copy),
      }),
      h('button', {
        type: 'button',
        class: 'btn',
        text: 'Remover',
        onclick: stop(() => this.removeItem(item)),
      }),
    ))
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Histórico'))
    container.append(settingRow({
      label: 'Itens no histórico',
      hint: 'Entre 5 e 200. Itens fixados não saem quando o limite é atingido.',
      control: numberInput({
        value: clampLimit(cfg.historyLimit),
        min: 5,
        max: 200,
        onchange: (value) => ctx.updateConfig({ historyLimit: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Capturar imagens',
      hint: 'Guarda prints e imagens copiadas (até 8 MB cada).',
      control: toggle({
        checked: cfg.captureImages !== false,
        onchange: (value) => ctx.updateConfig({ captureImages: value }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'O app verifica a área de transferência a cada segundo enquanto está aberto, inclusive na bandeja. O histórico fica em cache no disco; textos muito longos são cortados em 20.000 caracteres.',
    }))
  }
}
