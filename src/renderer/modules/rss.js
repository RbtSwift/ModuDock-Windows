/*
 * ModuDock Módulos (Windows) — Leitor de feeds RSS/Atom.
 *
 * Porte do Leitor RSS do ModuDock: RSS 2.0, RSS 1.0 (RDF), Atom e FeedBurner
 * com XML de verdade (tXml), charset lido dos bytes, cache em disco com estado
 * de leitura preservado, lidos e favoritos por artigo, pastas e nomes de OPML
 * pela área de transferência, busca, filtros, gerenciamento de assinaturas e
 * atalhos do freeapi.so (r/subreddit, tiktok:@usuario, youtube:@canal).
 *
 * As manchetes ficam em cache no app: a tela abre preenchida antes de a rede
 * responder e continua útil sem conexão.
 */

import { h, clear, replace } from '../lib/dom.js'
import {
  FreeApiClient,
  freeApiShortcut,
  freeApiSourceTitle,
  parseFreeApiSource,
} from '../lib/freeApi.js'
import { formatError, http } from '../lib/http.js'
import {
  buildOpml,
  decodeFeedBytes,
  describeParseFailure,
  discoverFeedUrl,
  feedDisplayTitle,
  normalizeUrl,
  parseDate,
  parseFeed,
  parseOpml,
} from '../lib/rssParsers.js'
import { RssStore, mergeArticles } from '../lib/rssStore.js'
import { sha1Hex } from '../lib/sha1.js'
import { clockTime, relativeTime, shorten } from '../lib/format.js'
import { settingRow, numberInput, textInput, sectionTitle } from '../lib/settingsUi.js'

const MAX_ROWS = 60
const MAX_TITLE = 44
const MAX_BADGE = 99
/* O freeapi.so tem limite grátis de 50/h e 200/dia: uma fonte é consultada no
 * máximo uma vez por hora, mesmo que o feed atualize mais vezes. */
const FREEAPI_TTL_SECONDS = 3600

function freeApiItem(platform, row) {
  const link = String(row?.url ?? '').trim()
  const text = String(row?.text ?? row?.caption ?? '').replace(/\s+/g, ' ').trim()
  const title = platform === 'tiktok'
    ? text.slice(0, 200) || link
    : String(row?.title ?? '').trim() || text || link
  if (!link && !title) return null

  const date = String(row?.postedAt ?? '')
  return {
    id: sha1Hex(link || title),
    title: title || link,
    link,
    summary: platform === 'tiktok' ? '' : text.slice(0, 300),
    date,
    ts: parseDate(date),
  }
}

async function attempt(fn) {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    return { ok: false, error }
  }
}

function parseFilterValue(value) {
  if (value === 'starred') return { kind: 'starred', value: '' }
  if (value.startsWith('folder:')) return { kind: 'folder', value: value.slice(7) }
  if (value.startsWith('feed:')) return { kind: 'feed', value: value.slice(5) }
  return { kind: 'all', value: '' }
}

export class RssModule {
  static id = 'rss'
  static label = 'Leitor RSS'
  static icon = '📰'
  static description = 'Feeds RSS/Atom, Reddit, YouTube e TikTok com lidos, favoritos e OPML.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.state = { feeds: {}, items: {} }
    this.stateLoaded = false
    this.refreshing = false
    this.destroyed = true
    this.errors = []
    this.lastUpdated = 0
    this.query = ''
    this.filter = { kind: 'all', value: '' }
    this.status = { text: 'Carregando o cache…', warn: false }
    this.sources = []
    this.timer = 0
    this.store = null
    this.lastFeedsKey = JSON.stringify(this.cfg.feeds ?? [])
    this.section = null
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.state = { feeds: {}, items: {} }
    this.stateLoaded = false
    this.refreshing = false
    this.errors = []
    this.lastUpdated = 0
    this.query = ''
    this.filter = { kind: 'all', value: '' }
    this.status = { text: 'Carregando o cache…', warn: false }
    this.lastFeedsKey = JSON.stringify(this.cfg.feeds ?? [])
    this.sources = this.readSources()
    this.store = new RssStore(this.ctx.api)

    this.buildDom(container)
    this.restartTimer()

    this.store.read().then((state) => {
      if (this.destroyed) return
      this.state = state
      this.stateLoaded = true
      this.lastUpdated = Math.max(0, ...Object.values(state.feeds).map((record) => record.lastFetch || 0))
      this.render()
      this.refresh()
    })
  }

  unmount() {
    this.destroyed = true
    clearInterval(this.timer)
    this.timer = 0
    this.store?.flush(this.state)
    this.store?.cancel()
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
  }

  onShow() {
    this.render()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg

    if (previous.refreshMinutes !== cfg.refreshMinutes) this.restartTimer()

    const feedsKey = JSON.stringify(cfg.feeds ?? [])
    if (feedsKey !== this.lastFeedsKey) {
      this.lastFeedsKey = feedsKey
      this.sources = this.readSources()
      this.pruneState()
      this.render()
      this.refresh({ force: true })
    }
  }

  restartTimer() {
    clearInterval(this.timer)
    const minutes = Math.min(720, Math.max(5, Number(this.cfg.refreshMinutes) || 20))
    this.timer = setInterval(() => this.refresh(), minutes * 60 * 1000)
  }

  /* ----------------------------------------------------------------- DOM */

  buildDom(container) {
    this.statusEl = h('p', { class: 'status', text: this.status.text })

    this.searchInput = h('input', {
      type: 'search',
      class: 'grow',
      placeholder: 'Buscar manchetes…',
      'aria-label': 'Buscar manchetes',
    })
    this.searchInput.addEventListener('input', () => {
      this.query = this.searchInput.value.trim().toLowerCase()
      this.renderList()
    })

    this.filterSelect = h('select', { 'aria-label': 'Filtrar manchetes' })
    this.filterSelect.addEventListener('change', () => {
      this.filter = parseFilterValue(this.filterSelect.value)
      this.renderList()
    })

    this.manageButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Assinaturas',
      onclick: () => this.toggleManage(),
    })
    this.refreshButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Atualizar',
      onclick: () => this.refresh({ force: true }),
    })

    this.addInput = h('input', {
      type: 'text',
      placeholder: 'URL do feed, r/subreddit ou tiktok:@usuario',
      'aria-label': 'Endereço do feed',
    })
    this.addInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.addFeed()
    })
    this.addButton = h('button', {
      type: 'button',
      class: 'btn primary',
      text: 'Adicionar',
      onclick: () => this.addFeed(),
    })

    this.manageList = h('div', { style: 'display:flex;flex-direction:column;gap:8px;' })
    this.managePanel = h('div', { class: 'card manage-panel', hidden: true },
      h('div', { class: 'manage-head' },
        h('strong', { text: 'Assinaturas' }),
        h('button', {
          type: 'button',
          class: 'btn',
          text: 'Importar OPML',
          title: 'Lê o OPML que estiver na área de transferência',
          onclick: () => this.importOpml(),
        }),
        h('button', {
          type: 'button',
          class: 'btn',
          text: 'Copiar OPML',
          title: 'Copia todas as assinaturas em OPML para a área de transferência',
          onclick: () => this.exportOpml(),
        }),
        h('button', {
          type: 'button',
          class: 'btn',
          text: 'Fechar',
          onclick: () => this.toggleManage(false),
        }),
      ),
      this.manageList,
    )

    this.listEl = h('div', { class: 'article-list' })

    this.section = h('section', { class: 'view', dataset: { view: RssModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: 'Leitor RSS' }),
          this.statusEl,
        ),
        h('div', { class: 'view-actions' }, this.manageButton, this.refreshButton),
      ),
      h('div', { class: 'toolbar' },
        this.searchInput,
        this.filterSelect,
        h('button', {
          type: 'button',
          class: 'btn',
          text: 'Marcar tudo como lido',
          onclick: () => this.markAllRead(),
        }),
      ),
      h('div', { class: 'add-row' }, this.addInput, this.addButton),
      this.managePanel,
      h('div', { class: 'card', style: 'padding: 4px 10px;' }, this.listEl),
    )

    container.append(this.section)
    this.render()
  }

  toggleManage(force) {
    this.managePanel.hidden = typeof force === 'boolean' ? !force : !this.managePanel.hidden
    if (!this.managePanel.hidden) this.renderManage()
  }

  /* -------------------------------------------------------------- fontes */

  /** Linha de `feeds`: `URL`, `URL|Nome` ou `URL|Nome|Pasta`. */
  parseSourceLine(line) {
    const parts = String(line ?? '').split('|').map((part) => part.trim())
    const shortcut = freeApiShortcut(parts[0])
    if (shortcut) return { url: shortcut, title: parts[1] ?? '', folder: parts[2] ?? '' }

    const url = normalizeUrl(parts[0])
    if (!url || !/^https?:\/\//i.test(url)) return null

    return { url, title: parts[1] ?? '', folder: parts[2] ?? '' }
  }

  readSources() {
    const sources = []
    const seen = new Set()

    for (const line of this.cfg.feeds ?? []) {
      const source = this.parseSourceLine(line)
      if (!source || seen.has(source.url)) continue
      seen.add(source.url)
      sources.push(source)
    }

    return sources
  }

  /** Assinaturas removidas não podem continuar ocupando o cache. */
  pruneState() {
    const urls = new Set(this.sources.map((source) => source.url))
    let changed = false

    for (const url of Object.keys(this.state.items)) {
      if (urls.has(url)) continue
      delete this.state.items[url]
      delete this.state.feeds[url]
      changed = true
    }

    if (changed) this.writeState()
    if (this.filter.kind === 'feed' && !urls.has(this.filter.value))
      this.filter = { kind: 'all', value: '' }
  }

  feedTitle(source) {
    return feedDisplayTitle(source, this.state.feeds[source.url]?.title ?? '')
  }

  unreadOf(url) {
    return (this.state.items[url] ?? []).filter((item) => !item.read).length
  }

  unreadTotal() {
    return this.sources.reduce((total, source) => total + this.unreadOf(source.url), 0)
  }

  writeState() {
    if (!this.stateLoaded || this.destroyed) return
    this.store.write(this.state)
  }

  /* ------------------------------------------------------------ consulta */

  async refresh({ force = false } = {}) {
    if (!this.stateLoaded || this.refreshing || this.destroyed) return

    this.sources = this.readSources()

    if (this.sources.length === 0) {
      this.status = { text: 'Nenhum feed assinado ainda.', warn: false }
      this.render()
      return
    }

    this.refreshing = true
    this.status = { text: 'Atualizando feeds…', warn: false }
    this.renderStatus()

    const errors = []

    await Promise.all(this.sources.map(async (source) => {
      try {
        await this.fetchSource(source, { force })
      } catch (error) {
        const message = formatError(error)
        errors.push(`${shorten(this.feedTitle(source), 28)}: ${message}`)
        this.state.feeds[source.url] = {
          ...(this.state.feeds[source.url] ?? {}),
          error: message,
        }
      }
    }))

    if (this.destroyed) return

    this.refreshing = false
    this.errors = errors
    this.lastUpdated = Date.now()
    this.writeState()
    this.render()
  }

  async fetchSource(source, { force = false } = {}) {
    if (parseFreeApiSource(source.url)) return this.fetchFreeApiSource(source)

    const record = this.state.feeds[source.url] ?? {}

    // O feed muda pouco entre consultas: ETag/Last-Modified evitam baixar de
    // novo o mesmo corpo; "Atualizar" ignora os dois.
    const headers = {}
    if (!force && record.etag) headers['If-None-Match'] = record.etag
    if (!force && record.lastModified) headers['If-Modified-Since'] = record.lastModified
    if (force) headers['Cache-Control'] = 'no-cache'

    const response = await http.fetchDocument(source.url, { headers })

    if (response.status === 304) {
      this.state.feeds[source.url] = { ...record, error: null, lastFetch: Date.now() }
      return
    }

    if (response.status < 200 || response.status >= 300)
      throw new Error(this.httpError(response.status))

    const text = decodeFeedBytes(response.bytes, response.headers['content-type'] ?? '')

    if (/^\s*(<!doctype html|<html)/i.test(text)) {
      const discovered = discoverFeedUrl(text, source.url)
      throw new Error(discovered
        ? `é uma página; o feed fica em ${discovered}`
        : 'o endereço devolveu uma página, não um feed')
    }

    let parsed
    try {
      parsed = parseFeed(text, source.url)
    } catch (error) {
      throw new Error(describeParseFailure(text) || error.message)
    }

    const maxItems = Math.min(200, Math.max(5, Number(this.cfg.maxItems) || 40))
    const items = mergeArticles(this.state.items[source.url] ?? [], parsed.items, maxItems)

    this.state.items[source.url] = items
    this.state.feeds[source.url] = {
      title: parsed.title || record.title || '',
      etag: response.headers.etag ?? '',
      lastModified: response.headers['last-modified'] ?? '',
      lastFetch: Date.now(),
      error: null,
    }
  }

  /* --------------------------------------------- assinaturas freeapi.so */

  async fetchFreeApiSource(source) {
    const parsed = parseFreeApiSource(source.url)
    if (!parsed) throw new Error('endereço freeapi inválido')

    const key = String(this.cfg.freeapiKey ?? '').trim()
    if (!key) throw new Error('configure a chave do freeapi.so em Configurações → Leitor RSS')

    const record = this.state.feeds[source.url] ?? {}
    const client = new FreeApiClient(key)
    const options = { ttl: FREEAPI_TTL_SECONDS }

    let rows
    if (parsed.platform === 'reddit')
      rows = await client.redditSubredditPosts(parsed.name, { ...options, limit: 25 })
    else if (parsed.platform === 'tiktok')
      rows = await client.tiktokVideos(parsed.handle, options)
    else
      rows = await client.youtubeChannelVideos(parsed.handle, options)

    const items = rows.map((row) => freeApiItem(parsed.platform, row)).filter(Boolean)
    const maxItems = Math.min(200, Math.max(5, Number(this.cfg.maxItems) || 40))
    const merged = mergeArticles(this.state.items[source.url] ?? [], items, maxItems)

    this.state.items[source.url] = merged
    this.state.feeds[source.url] = {
      title: record.title || freeApiSourceTitle(parsed),
      etag: '',
      lastModified: '',
      lastFetch: Date.now(),
      error: null,
    }
  }

  httpError(status) {
    if (status === 401 || status === 403) return `acesso negado (HTTP ${status})`
    if (status === 404 || status === 410) return `feed não encontrado (HTTP ${status})`
    if (status === 429) return 'muitas consultas ao servidor (HTTP 429)'
    if (status >= 500) return `servidor indisponível (HTTP ${status})`
    return `resposta inesperada do servidor (HTTP ${status})`
  }

  /* --------------------------------------------------- estado de leitura */

  /** O mesmo artigo pode aparecer em dois feeds: marcar um marca os dois. */
  setRead(item, read) {
    for (const url of Object.keys(this.state.items)) {
      for (const candidate of this.state.items[url]) {
        if (candidate.id === item.id) candidate.read = read
      }
    }
  }

  toggleStar(item) {
    const value = !item.starred
    for (const url of Object.keys(this.state.items)) {
      for (const candidate of this.state.items[url]) {
        if (candidate.id === item.id) candidate.starred = value
      }
    }

    this.writeState()
    this.render()
  }

  markAllRead() {
    for (const url of Object.keys(this.state.items)) {
      for (const item of this.state.items[url]) item.read = true
    }

    this.writeState()
    this.render()
  }

  /* --------------------------------------------------------- assinaturas */

  async addFreeApiSource(url) {
    if (this.sources.some((source) => source.url === url)) {
      this.ctx.toast('Esse feed já está assinado.')
      this.addInput.value = ''
      return
    }

    const key = String(this.cfg.freeapiKey ?? '').trim()
    if (!key) {
      this.ctx.toast('Configure a chave do freeapi.so em Configurações → Leitor RSS.')
      this.status = { text: 'Falta a chave do freeapi.so nas Configurações.', warn: true }
      this.renderStatus()
      return
    }

    this.status = { text: 'Consultando o freeapi.so…', warn: false }
    this.renderStatus()

    const result = await attempt(() => this.fetchFreeApiSource({ url }))

    if (this.destroyed) return

    if (!result.ok) {
      this.ctx.toast(`Não foi possível assinar: ${formatError(result.error)}`, 'error')
      this.status = { text: 'Não foi possível assinar pelo freeapi.so.', warn: true }
      this.renderStatus()
      return
    }

    this.addInput.value = ''
    this.saveFeeds([...(this.cfg.feeds ?? []), url])
    this.refresh({ force: true })
  }

  async addFeed() {
    const input = this.addInput.value.trim()
    if (!input) return

    const shortcut = freeApiShortcut(input)
    if (shortcut) {
      await this.addFreeApiSource(shortcut)
      return
    }

    const url = normalizeUrl(input)
    if (!/^https?:\/\//i.test(url)) {
      this.ctx.toast('Endereço inválido: use http:// ou https://.', 'error')
      return
    }

    if (this.sources.some((source) => source.url === url)) {
      this.ctx.toast('Esse feed já está assinado.')
      this.addInput.value = ''
      return
    }

    this.status = { text: 'Verificando o endereço…', warn: false }
    this.renderStatus()

    const result = await attempt(async () => {
      const response = await http.fetchDocument(url)
      if (response.status < 200 || response.status >= 300) throw new Error(this.httpError(response.status))

      const text = decodeFeedBytes(response.bytes, response.headers['content-type'] ?? '')

      if (/^\s*(<!doctype html|<html)/i.test(text)) {
        const discovered = discoverFeedUrl(text, url)
        if (!discovered) throw new Error('a página não anuncia nenhum feed RSS/Atom')
        return { url: discovered, discovered: true }
      }

      parseFeed(text, url)
      return { url, discovered: false }
    })

    if (this.destroyed) return

    if (!result.ok) {
      this.ctx.toast(`Não foi possível assinar: ${formatError(result.error)}`, 'error')
      this.status = { text: 'Endereço não reconhecido como feed.', warn: true }
      this.renderStatus()
      return
    }

    const { url: feedUrl, discovered } = result.value

    if (this.sources.some((source) => source.url === feedUrl)) {
      this.ctx.toast('Esse feed já está assinado.')
      this.addInput.value = ''
      return
    }

    this.addInput.value = ''
    this.saveFeeds([...(this.cfg.feeds ?? []), feedUrl])
    if (discovered) this.ctx.toast(`Feed encontrado na página: ${feedUrl}`)
    this.refresh({ force: true })
  }

  saveFeeds(lines) {
    this.lastFeedsKey = JSON.stringify(lines)
    this.cfg = { ...this.cfg, feeds: lines }
    this.ctx.updateConfig({ feeds: lines })
    this.sources = this.readSources()
    this.pruneState()
    this.render()
  }

  removeFeed(url) {
    const lines = (this.cfg.feeds ?? []).filter((line) => this.parseSourceLine(line)?.url !== url)
    delete this.state.items[url]
    delete this.state.feeds[url]
    if (this.filter.kind === 'feed' && this.filter.value === url)
      this.filter = { kind: 'all', value: '' }
    this.saveFeeds(lines)
    this.writeState()
  }

  async importOpml() {
    const text = await this.ctx.api.readClipboard()

    if (!text?.trim()) {
      this.ctx.toast('A área de transferência está vazia.', 'error')
      return
    }

    const feeds = parseOpml(text)

    if (feeds.length === 0) {
      this.ctx.toast('Nenhum feed encontrado no OPML copiado.', 'error')
      return
    }

    const existing = new Set(this.sources.map((source) => source.url))
    const lines = [...(this.cfg.feeds ?? [])]
    let added = 0

    for (const feed of feeds) {
      if (existing.has(feed.url)) continue
      existing.add(feed.url)

      const parts = [feed.url, feed.title.replaceAll('|', '·'), feed.folder.replaceAll('|', '·')]
      while (parts.length > 1 && !parts[parts.length - 1]) parts.pop()
      lines.push(parts.join('|'))
      added++
    }

    if (added === 0) {
      this.ctx.toast('Todos os feeds desse OPML já estão assinados.')
      return
    }

    this.saveFeeds(lines)
    this.ctx.toast(`${added} feed(s) importado(s) do OPML.`)
    this.refresh({ force: true })
  }

  async exportOpml() {
    if (this.sources.length === 0) {
      this.ctx.toast('Não há assinaturas para exportar.', 'error')
      return
    }

    const opml = buildOpml(this.sources.map((source) => ({
      url: source.url,
      title: this.feedTitle(source),
      folder: source.folder,
    })))

    await this.ctx.api.writeClipboard(opml)
    this.ctx.toast('OPML das assinaturas copiado.')
  }

  /* -------------------------------------------------------------- filtros */

  filterOptions() {
    const options = [{ value: 'all', label: 'Todas as manchetes' }]

    let starred = 0
    for (const url of Object.keys(this.state.items))
      starred += (this.state.items[url] ?? []).filter((item) => item.starred).length
    options.push({ value: 'starred', label: starred > 0 ? `Favoritas — ${starred}` : 'Favoritas' })

    const folders = [...new Set(this.sources.map((source) => source.folder).filter(Boolean))]
    for (const folder of folders) {
      const unread = this.sources
        .filter((source) => source.folder === folder)
        .reduce((total, source) => total + this.unreadOf(source.url), 0)
      options.push({
        value: `folder:${folder}`,
        label: `${shorten(folder, 30)}${unread ? ` — ${unread}` : ''}`,
      })
    }

    for (const source of this.sources) {
      const unread = this.unreadOf(source.url)
      options.push({
        value: `feed:${source.url}`,
        label: `${shorten(this.feedTitle(source), 32)}${unread ? ` — ${unread}` : ''}`,
      })
    }

    return options
  }

  filterKey() {
    if (this.filter.kind === 'starred') return 'starred'
    if (this.filter.kind === 'folder') return `folder:${this.filter.value}`
    if (this.filter.kind === 'feed') return `feed:${this.filter.value}`
    return 'all'
  }

  renderFilters() {
    const options = this.filterOptions()
    const current = this.filterKey()
    if (!options.some((option) => option.value === current))
      this.filter = { kind: 'all', value: '' }

    const key = this.filterKey()
    replace(this.filterSelect, options.map((option) =>
      h('option', { value: option.value, text: option.label })))
    this.filterSelect.value = key
  }

  /* ------------------------------------------------------------- render */

  setStatus(text, warn = false) {
    if (!this.statusEl) return
    this.statusEl.textContent = text
    this.statusEl.classList.toggle('warn', warn)
  }

  renderStatus() {
    let text = this.status?.text ?? ''
    let warn = Boolean(this.status?.warn)

    if (this.refreshing) {
      text = 'Atualizando feeds…'
      warn = false
    } else if (this.errors.length > 0) {
      text = `${this.errors.length} feed(s) com erro · ${this.errors[0]}`
      warn = true
    } else if (this.sources.length > 0 && this.lastUpdated) {
      text = `Atualizado às ${clockTime(this.lastUpdated)}`
      warn = false
    } else if (!text) {
      text = 'Sem atualização ainda'
    }

    this.setStatus(text, warn)
  }

  render() {
    if (!this.listEl) return

    const unread = this.unreadTotal()
    this.ctx.setBadge(unread > 0 ? (unread > MAX_BADGE ? `${MAX_BADGE}+` : String(unread)) : '')

    this.renderFilters()
    this.renderStatus()
    this.renderList()
    if (!this.managePanel.hidden) this.renderManage()
  }

  visibleRows() {
    const rows = []

    for (const source of this.sources) {
      if (this.filter.kind === 'feed' && this.filter.value !== source.url) continue
      if (this.filter.kind === 'folder' && this.filter.value !== (source.folder || '')) continue

      for (const item of this.state.items[source.url] ?? []) {
        if (this.filter.kind === 'starred' && !item.starred) continue
        if (this.query && !`${item.title} ${item.summary}`.toLowerCase().includes(this.query)) continue
        rows.push({ item, source })
      }
    }

    return rows.sort((a, b) => (b.item.ts || 0) - (a.item.ts || 0))
  }

  renderList() {
    if (!this.listEl) return
    clear(this.listEl)

    if (!this.stateLoaded) {
      this.listEl.append(h('div', { class: 'empty', text: 'Lendo o cache…' }))
      return
    }

    if (this.sources.length === 0) {
      this.listEl.append(h('div', {
        class: 'empty',
        text: 'Nenhum feed assinado. Cole um endereço acima ou importe um OPML em Assinaturas.',
      }))
      return
    }

    const rows = this.visibleRows()

    if (rows.length === 0) {
      this.listEl.append(h('div', {
        class: 'empty',
        text: this.query
          ? 'Nada encontrado para esta busca.'
          : this.filter.kind === 'starred'
            ? 'Nenhuma manchete favorita ainda.'
            : 'Nenhuma manchete por aqui ainda.',
      }))
      return
    }

    for (const entry of rows.slice(0, MAX_ROWS)) this.listEl.append(this.buildRow(entry))

    if (rows.length > MAX_ROWS) {
      this.listEl.append(h('div', {
        class: 'empty',
        text: `+${rows.length - MAX_ROWS} manchetes — refine a busca ou o filtro para ver o resto.`,
      }))
    }
  }

  buildRow({ item, source }) {
    const open = () => this.openArticle(item)

    const main = h('div', {
      class: 'article-main',
      role: 'link',
      tabIndex: 0,
      title: item.link ? 'Abrir a manchete no navegador' : '',
      onclick: open,
      onkeydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          open()
        }
      },
    },
    h('div', { class: 'article-title', text: item.title }),
    h('div', {
      class: 'article-meta',
      text: [this.feedTitle(source), relativeTime(item.ts)].filter(Boolean).join(' · '),
    }),
    item.summary ? h('div', { class: 'article-summary', text: item.summary }) : null,
    )

    const starButton = h('button', {
      type: 'button',
      class: `btn icon${item.starred ? ' starred' : ''}`,
      text: item.starred ? '★' : '☆',
      title: item.starred ? 'Remover das favoritas' : 'Favoritar',
      'aria-label': item.starred ? 'Remover das favoritas' : 'Favoritar',
      onclick: (event) => {
        event.stopPropagation()
        this.toggleStar(item)
      },
    })

    const readButton = h('button', {
      type: 'button',
      class: 'btn icon',
      text: item.read ? '↺' : '✓',
      title: item.read ? 'Marcar como não lido' : 'Marcar como lido',
      'aria-label': item.read ? 'Marcar como não lido' : 'Marcar como lido',
      onclick: (event) => {
        event.stopPropagation()
        this.setRead(item, !item.read)
        this.writeState()
        this.render()
      },
    })

    return h('div', { class: `article${item.read ? '' : ' unread'}` },
      h('span', { class: `dot${item.read ? ' read' : ''}`, 'aria-hidden': 'true' }),
      main,
      h('div', { class: 'article-actions' }, starButton, readButton),
    )
  }

  renderManage() {
    if (!this.manageList) return
    clear(this.manageList)

    if (this.sources.length === 0) {
      this.manageList.append(h('div', {
        class: 'empty',
        text: 'Nenhum feed assinado. Adicione um endereço acima ou importe um OPML.',
      }))
      return
    }

    for (const source of this.sources) {
      const record = this.state.feeds[source.url] ?? {}

      this.manageList.append(h('div', { class: 'feed-card' },
        h('div', { class: 'feed-card-head' },
          h('span', { class: 'feed-card-title', text: this.feedTitle(source) }),
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Copiar endereço',
            onclick: async () => {
              await this.ctx.api.writeClipboard(source.url)
              this.ctx.toast('Endereço do feed copiado.')
            },
          }),
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Remover',
            onclick: () => this.removeFeed(source.url),
          }),
        ),
        h('div', { class: 'feed-url', text: source.url }),
        record.error ? h('div', { class: 'feed-error', text: record.error }) : null,
      ))
    }
  }

  async openArticle(item) {
    if (!item.link) return

    this.setRead(item, true)
    this.writeState()
    this.render()

    const ok = await this.ctx.api.openExternal(item.link)
    if (ok === false) this.ctx.toast('Não foi possível abrir a manchete no navegador.', 'error')
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Atualização'))
    container.append(settingRow({
      label: 'Atualizar a cada (minutos)',
      hint: 'Entre 5 e 720 minutos.',
      control: numberInput({
        value: Number(cfg.refreshMinutes) || 20,
        min: 5,
        max: 720,
        step: 5,
        onchange: (value) => ctx.updateConfig({ refreshMinutes: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Máximo de itens por feed',
      hint: 'Entre 5 e 200; favoritos nunca são descartados.',
      control: numberInput({
        value: Number(cfg.maxItems) || 40,
        min: 5,
        max: 200,
        step: 5,
        onchange: (value) => ctx.updateConfig({ maxItems: value }),
      }),
    }))

    container.append(sectionTitle('freeapi.so (opcional)'))
    container.append(settingRow({
      label: 'Chave do freeapi.so',
      hint: 'Atende os atalhos r/subreddit, tiktok:@usuario e youtube:@canal. Grátis: 50 chamadas por hora e 200 por dia.',
      control: textInput({
        value: String(cfg.freeapiKey ?? ''),
        placeholder: 'Cole a chave aqui',
        type: 'password',
        width: '240px',
        onchange: (value) => ctx.updateConfig({ freeapiKey: value.trim() }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'Sem a chave, feeds RSS/Atom normais continuam funcionando. As manchetes ficam em cache no app e abrem preenchidas antes de a rede responder.',
    }))
  }
}
