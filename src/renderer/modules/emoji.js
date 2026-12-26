/*
 * ModuDock Módulos (Windows) — Seletor de Emojis.
 *
 * Catálogo em pt-BR vindo do Emojibase (compact.json), com cache em disco por
 * 7 dias e lista de emergência para o primeiro acesso offline. Busca sem
 * acento, abas por categoria, recentes guardados na configuração e tons de
 * pele com o botão direito ou segurando o botão do mouse. Clicar copia o emoji
 * para a área de transferência.
 */

import { h, clear } from '../lib/dom.js'
import { formatError, http } from '../lib/http.js'
import { settingRow, sectionTitle } from '../lib/settingsUi.js'
import {
  CACHE_NAME,
  EMOJI_SOURCE_URL,
  FALLBACK,
  GROUPS,
  MAX_CACHE_AGE_SECONDS,
  MAX_RECENT,
  MAX_SEARCH_RESULTS,
  buildIndex,
  categoryEntries,
  categoryLabel,
  normalizeItems,
  parseEmojis,
  relativeAge,
  searchEmojis,
  toneLabel,
} from '../lib/emojiCatalog.js'

const MODULE_NAME = 'Seletor de emojis'
const LONG_PRESS_MS = 550

export class EmojiModule {
  static id = 'emoji'
  static label = 'Seletor de emojis'
  static icon = '😀'
  static description = 'Busca emojis em pt-BR por categoria e copia com um clique; tons de pele e recentes.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.items = []
    this.index = buildIndex([])
    this.query = ''
    this.activeCategory = 'recent'
    this.cacheAge = null
    this.refreshing = false
    this.lastError = ''
    this.lastCount = 0
    this.pressTimer = 0
    this.suppressClick = false
    this.tabButtons = new Map()
    this.destroyed = true
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.items = []
    this.index = buildIndex([])
    this.query = ''
    this.cacheAge = null
    this.refreshing = false
    this.lastError = ''
    this.lastCount = 0
    this.pressTimer = 0
    this.suppressClick = false
    this.activeCategory = (Array.isArray(this.cfg.recent) && this.cfg.recent.length > 0) ? 'recent' : '0'

    this.searchInput = h('input', {
      type: 'search',
      class: 'grow',
      placeholder: 'Buscar emoji (feliz, fogo, coração…)',
      'aria-label': 'Buscar emoji',
      oninput: (event) => {
        this.query = event.target.value.trim()
        this.hideTones()
        this.render()
      },
    })
    this.tabsEl = h('div', { class: 'emoji-tabs' })
    this.toneBox = h('div', { class: 'emoji-tones', hidden: true })
    this.toneTitle = h('div', { class: 'emoji-tone-title' })
    this.toneRow = h('div', { class: 'emoji-tone-row' })
    this.toneBox.append(this.toneTitle, this.toneRow)
    this.gridEl = h('div', { class: 'emoji-grid' })
    this.footerEl = h('p', { class: 'note emoji-footer' })
    this.refreshButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Atualizar lista',
      onclick: () => this.refresh(),
    })

    this.section = h('section', { class: 'view', dataset: { view: EmojiModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          h('p', { class: 'status', text: 'Busca em pt-BR; clique para copiar. Botão direito ou segurar num emoji mostra os tons de pele.' }),
        ),
      ),
      h('div', { class: 'card emoji-card' },
        h('div', { class: 'toolbar' }, this.searchInput),
        this.tabsEl,
        this.toneBox,
        h('div', { class: 'emoji-grid-wrap' }, this.gridEl),
        h('div', { class: 'emoji-footer-row' }, this.footerEl, this.refreshButton),
      ),
    )

    container.append(this.section)
    this.buildTabs()
    this.render()
    this.bootstrap()
  }

  unmount() {
    this.destroyed = true
    this.cancelPress()
    this.section?.remove()
    this.section = null
    this.gridEl = null
    this.footerEl = null
  }

  onShow() {
    this.render()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    if (JSON.stringify(previous.recent ?? []) !== JSON.stringify(cfg.recent ?? [])) this.render()
  }

  /* --------------------------------------------------------------- abas */

  buildTabs() {
    clear(this.tabsEl)
    this.tabButtons = new Map()

    const tabs = [{ id: 'recent', label: 'Recentes' }]
      .concat(GROUPS.map((group) => ({ id: String(group.id), label: group.tab })))

    for (const tab of tabs) {
      const button = h('button', {
        type: 'button',
        class: 'emoji-tab',
        text: tab.label,
        onclick: () => this.selectTab(tab.id),
      })
      this.tabButtons.set(tab.id, button)
      this.tabsEl.append(button)
    }
  }

  selectTab(id) {
    this.activeCategory = id
    this.hideTones()
    this.query = ''
    if (this.searchInput && this.searchInput.value) this.searchInput.value = ''
    this.render()
  }

  updateTabs() {
    for (const [id, button] of this.tabButtons) {
      button.classList.toggle('active', id === this.activeCategory && !this.query)
    }
  }

  /* -------------------------------------------------------------- grade */

  currentEntries() {
    if (this.query) return searchEmojis(this.items, this.query, MAX_SEARCH_RESULTS)
    return categoryEntries(this.items, this.index, this.cfg.recent, this.activeCategory)
  }

  render() {
    if (this.destroyed || !this.gridEl) return

    this.updateTabs()
    this.hideTones()
    clear(this.gridEl)

    const entries = this.currentEntries()
    if (entries.length === 0) {
      let message
      if (this.query) message = 'Nenhum emoji encontrado.'
      else if (this.items.length === 0) message = 'Carregando emojis em português…'
      else if (this.activeCategory === 'recent') message = 'Nenhum emoji recente ainda. Copie um emoji para ele aparecer aqui.'
      else message = 'Nenhum emoji nesta categoria.'

      this.gridEl.append(h('div', { class: 'empty', text: message }))
      this.lastCount = 0
      this.updateFooter(0)
      return
    }

    for (const entry of entries) this.gridEl.append(this.makeCell(entry))
    this.lastCount = entries.length
    this.updateFooter(entries.length)
  }

  makeCell({ unicode, item }) {
    const hasSkins = item.skins.length > 0
    const button = h('button', {
      type: 'button',
      class: 'emoji-cell',
      text: unicode,
      title: hasSkins
        ? `${item.label} · botão direito ou segure para tons de pele`
        : item.label,
      onclick: () => {
        if (this.suppressClick) {
          this.suppressClick = false
          return
        }
        this.choose(unicode, item)
      },
    })

    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      this.cancelPress()
      this.suppressClick = false
      if (!hasSkins) return
      this.pressTimer = setTimeout(() => {
        this.pressTimer = 0
        this.suppressClick = true
        this.showTones(item)
      }, LONG_PRESS_MS)
    })

    const cancel = () => this.cancelPress()
    button.addEventListener('pointerup', cancel)
    button.addEventListener('pointerleave', cancel)
    button.addEventListener('pointercancel', cancel)

    if (hasSkins) {
      button.addEventListener('contextmenu', (event) => {
        event.preventDefault()
        this.cancelPress()
        this.showTones(item)
      })
    }

    return button
  }

  /* -------------------------------------------------------- tom de pele */

  showTones(item) {
    this.toneTitle.textContent = `Tom de pele · ${item.label}`
    clear(this.toneRow)

    const tones = [{ unicode: item.unicode, label: 'Tom padrão' }]
      .concat(item.skins.map((skin) => ({ unicode: skin.unicode, label: toneLabel(skin) })))

    for (const tone of tones) {
      this.toneRow.append(h('button', {
        type: 'button',
        class: 'emoji-tone',
        text: tone.unicode,
        title: tone.label,
        onclick: () => this.choose(tone.unicode, item),
      }))
    }

    this.toneBox.hidden = false
  }

  hideTones() {
    if (!this.toneBox) return
    this.toneBox.hidden = true
    clear(this.toneRow)
  }

  cancelPress() {
    if (!this.pressTimer) return
    clearTimeout(this.pressTimer)
    this.pressTimer = 0
  }

  choose(unicode, item) {
    this.ctx.api.writeClipboard(unicode).catch(() => {})

    const recent = (Array.isArray(this.cfg.recent) ? this.cfg.recent : [])
      .filter((value) => value !== unicode)
    recent.unshift(unicode)
    this.ctx.updateConfig({ recent: recent.slice(0, MAX_RECENT) })

    this.hideTones()
    this.ctx.toast(`Copiado: ${unicode}`)
  }

  /* ------------------------------------------------------------- rodapé */

  updateFooter(count = 0) {
    if (!this.footerEl) return

    const parts = []
    if (this.refreshing) {
      parts.push('Atualizando lista de emojis…')
    } else if (!this.items.length) {
      parts.push('Carregando emojis…')
    } else {
      const category = this.query ? 'Busca' : categoryLabel(this.activeCategory)
      if (category) parts.push(category)
      parts.push(count === 1 ? '1 emoji' : `${count} emojis`)
      parts.push(relativeAge(this.cacheAge) ?? 'lista de emergência')
      if (this.query && count >= MAX_SEARCH_RESULTS) parts.push('refine a busca')
      if (this.lastError) parts.push('offline')
    }

    this.footerEl.textContent = parts.join(' · ')
    if (this.refreshButton) this.refreshButton.disabled = this.refreshing
  }

  /* -------------------------------------------------------------- dados */

  applyData(items) {
    this.items = items
    this.index = buildIndex(items)
  }

  async bootstrap() {
    try {
      const cached = await this.ctx.api.cacheRead(CACHE_NAME).catch(() => null)
      if (this.destroyed) return

      if (cached && Array.isArray(cached.items)) {
        const items = normalizeItems(cached.items)
        if (items) {
          this.applyData(items)
          const savedAt = Number(cached.savedAt) || 0
          this.cacheAge = savedAt ? Math.max(0, Math.floor((Date.now() - savedAt) / 1000)) : null
          this.render()
          if (this.cacheAge === null || this.cacheAge > MAX_CACHE_AGE_SECONDS) this.refresh()
          return
        }
      }
    } catch (error) {
      this.lastError = formatError(error)
    }

    if (this.destroyed) return
    this.applyData(parseEmojis(FALLBACK, { minCount: 0 }))
    this.render()
    this.refresh()
  }

  async refresh() {
    if (this.refreshing || this.destroyed) return

    this.refreshing = true
    this.lastError = ''
    this.updateFooter(this.lastCount)

    try {
      const text = await http.fetchText(EMOJI_SOURCE_URL, {
        ttl: 0,
        headers: { Accept: 'application/json' },
      })
      if (this.destroyed) return

      let data
      try {
        data = JSON.parse(text)
      } catch {
        throw new Error('Formato inesperado do Emojibase.')
      }

      const items = parseEmojis(data)
      this.applyData(items)
      this.cacheAge = 0
      this.ctx.api.cacheWrite(CACHE_NAME, { version: 1, savedAt: Date.now(), items }).catch(() => {})
    } catch (error) {
      if (this.destroyed) return
      this.lastError = formatError(error)
      if (this.items.length === 0) this.applyData(parseEmojis(FALLBACK, { minCount: 0 }))
    } finally {
      this.refreshing = false
      if (!this.destroyed) {
        this.updateFooter(this.lastCount)
        this.render()
      }
    }
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    container.append(sectionTitle('Emojis'))
    container.append(settingRow({
      label: 'Recentes',
      hint: 'Os 24 últimos emojis copiados ficam guardados (o tom de pele conta como um emoji).',
      control: h('button', {
        type: 'button',
        class: 'btn',
        text: 'Limpar recentes',
        onclick: () => ctx.updateConfig({ recent: [] }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'O catálogo em pt-BR vem do Emojibase e fica em cache por 7 dias; sem rede no primeiro acesso, entra uma lista de emergência. Emojis com variações mostram os tons de pele com o botão direito ou segurando o botão do mouse.',
    }))
  }
}
