/*
 * ModuDock Módulos (Windows) — Jogos Grátis.
 *
 * Mostra quantos jogos estão grátis agora (contador na barra lateral do app) e
 * a lista por prazo — "Grátis agora" e "Em breve" — com capa, loja, plataforma,
 * valor original e data de término. Clicar abre o link da oferta no navegador.
 * Jogo novo gera uma notificação do Windows uma vez só; os ids já vistos ficam
 * em cache próprio (primeira execução marca tudo sem notificar).
 *
 * Fontes sem chave (ver lib/freeGamesSources.js): Epic Games (PC e mobile) e o
 * agregador freetokeep.gg (Epic, Prime Gaming, GOG, Steam, itch.io e outras).
 */

import { h, clear, replace } from '../lib/dom.js'
import {
  epicPromotionsUrl,
  filterOffers,
  freeToKeepUrl,
  mergeOffers,
  offerMeta,
  parseEpicPromotions,
  parseFreeToKeep,
  sortOffers,
  STORE_FILTERS,
} from '../lib/freeGamesSources.js'
import { formatError, http } from '../lib/http.js'
import { settingRow, toggle, numberInput, sectionTitle } from '../lib/settingsUi.js'
import { clockTime } from '../lib/format.js'

const MODULE_NAME = 'Jogos grátis'
const SEEN_LIMIT = 400
const NOTIFY_LIMIT = 3
const MAX_IMAGES = 60
const SEEN_SAVE_DELAY_MS = 1000

/* Grupo do filtro (STORE_FILTERS) → chave da configuração do módulo. */
const FILTER_KEYS = [
  ['epic', 'showEpic'],
  ['prime', 'showPrime'],
  ['gog', 'showGog'],
  ['steam', 'showSteam'],
  ['mobile', 'showMobile'],
  ['other', 'showOther'],
]

async function attempt(fn) {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    return { ok: false, error }
  }
}

export class FreeGamesModule {
  static id = 'freegames'
  static label = 'Jogos grátis'
  static icon = '🎮'
  static description = 'Jogos de graça na Epic Games, Prime Gaming, GOG, Steam e mobile.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.offers = []
    this.images = new Map()
    this.errors = []
    this.lastUpdated = 0
    this.refreshing = false
    this.destroyed = true
    this.timer = 0

    this.seen = new Set()
    this.seenInitialized = false
    this.seenTimer = 0
    this.seenPromise = Promise.resolve()
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.offers = []
    this.images = new Map()
    this.errors = []
    this.lastUpdated = 0
    this.seen = new Set()
    this.seenInitialized = false
    this.seenPromise = this.loadSeen()

    this.statusEl = h('p', { class: 'status', text: 'Carregando jogos grátis…' })
    this.bodyEl = h('div', { class: 'card', style: 'padding: 8px 10px;' })

    this.section = h('section', { class: 'view', dataset: { view: FreeGamesModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
        h('div', { class: 'view-actions' },
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Atualizar agora',
            onclick: () => this.refresh(),
          }),
        ),
      ),
      this.bodyEl,
    )

    container.append(this.section)
    this.restartTimer()
    this.refresh()
  }

  unmount() {
    this.destroyed = true
    clearInterval(this.timer)
    this.timer = 0
    if (this.seenTimer) {
      clearTimeout(this.seenTimer)
      this.seenTimer = 0
      this.writeSeen()
    }
    this.images?.clear()
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
  }

  onShow() {
    if (this.lastUpdated === 0 && !this.refreshing) this.refresh()
    else this.render()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (previous.refreshMinutes !== cfg.refreshMinutes) this.restartTimer()
    this.render()
  }

  restartTimer() {
    clearInterval(this.timer)
    const minutes = Math.min(720, Math.max(30, Number(this.cfg.refreshMinutes) || 180))
    this.timer = setInterval(() => this.refresh(), minutes * 60 * 1000)
  }

  /* -------------------------------------------------------------- dados */

  visibleOffers() {
    const enabled = {}
    for (const [group, key] of FILTER_KEYS) enabled[group] = this.cfg[key] !== false
    return filterOffers(this.offers, enabled)
  }

  async refresh() {
    if (this.refreshing || this.destroyed) return
    this.refreshing = true
    this.setStatus('Atualizando…')

    try {
      await this.seenPromise
      if (this.destroyed) return

      const [epicResult, ftkResult] = await Promise.all([
        attempt(() => http.fetchJson(epicPromotionsUrl(), { ttl: 0 })),
        attempt(() => http.fetchJson(freeToKeepUrl(200), { ttl: 0 })),
      ])
      if (this.destroyed) return

      const errors = []
      let epicOffers = []
      let ftkOffers = []

      if (epicResult.ok) {
        const parsed = await attempt(() => parseEpicPromotions(epicResult.value))
        if (parsed.ok) epicOffers = parsed.value
        else errors.push(`Epic: ${formatError(parsed.error)}`)
      } else {
        errors.push(`Epic: ${formatError(epicResult.error)}`)
      }

      if (ftkResult.ok) {
        const parsed = await attempt(() => parseFreeToKeep(ftkResult.value))
        if (parsed.ok) ftkOffers = parsed.value
        else errors.push(`freetokeep.gg: ${formatError(parsed.error)}`)
      } else {
        errors.push(`freetokeep.gg: ${formatError(ftkResult.error)}`)
      }

      this.errors = errors

      // As duas fontes falharam: mantém a lista anterior (se houver).
      if (!epicResult.ok && !ftkResult.ok) {
        this.render()
        return
      }

      this.offers = sortOffers(mergeOffers(epicOffers, ftkOffers))
      this.lastUpdated = Date.now()

      await this.loadImages(this.offers)
      if (this.destroyed) return

      this.notifyNew()
      this.render()
    } finally {
      this.refreshing = false
    }
  }

  async loadImages(offers) {
    if (!this.images) return

    const urls = [...new Set(offers.map((offer) => offer.imageUrl).filter(Boolean))]
      .filter((url) => !this.images.has(url))
      .slice(0, MAX_IMAGES)
    if (urls.length === 0) return

    await Promise.all(
      urls.map(async (url) => {
        const result = await attempt(() => http.fetchImage(url))
        if (!this.images) return
        // A falha também fica registrada para não repetir o pedido a cada atualização.
        this.images.set(url, result.ok ? result.value : '')
      }),
    )
  }

  /* ------------------------------------------------------------- vistos */

  async loadSeen() {
    try {
      const parsed = await this.ctx.api.cacheRead('freegames/seen.json')
      if (!this.destroyed && parsed) {
        for (const id of Array.isArray(parsed.ids) ? parsed.ids : []) {
          if (typeof id === 'string' && id) this.seen.add(id)
        }
        this.seenInitialized = true
      }
    } catch (error) {
      console.error(`ModuDock: não foi possível ler os jogos já vistos — ${error}`)
    }
  }

  writeSeen() {
    if (!this.seenInitialized && this.seen.size === 0) return

    const ids = [...this.seen].slice(-SEEN_LIMIT)
    this.ctx.api.cacheWrite('freegames/seen.json', { version: 1, ids })
  }

  saveSeenSoon() {
    if (this.seenTimer || this.destroyed) return
    this.seenTimer = setTimeout(() => {
      this.seenTimer = 0
      this.writeSeen()
    }, SEEN_SAVE_DELAY_MS)
  }

  notifyNew() {
    const visibleNow = this.visibleOffers().filter((offer) => offer.state === 'now')
    const allNow = this.offers.filter((offer) => offer.state === 'now')

    // Primeira execução: marca tudo como visto sem encher o Windows de avisos.
    const firstRun = !this.seenInitialized
    const fresh = firstRun ? [] : visibleNow.filter((offer) => !this.seen.has(offer.id))

    this.seenInitialized = true
    for (const offer of allNow) this.seen.add(offer.id)

    if (this.seen.size > SEEN_LIMIT) {
      const current = new Set(allNow.map((offer) => offer.id))
      for (const id of [...this.seen]) {
        if (this.seen.size <= SEEN_LIMIT) break
        if (!current.has(id)) this.seen.delete(id)
      }
    }

    this.saveSeenSoon()

    if (this.cfg.notify === false || fresh.length === 0) return

    const names = fresh
      .slice(0, NOTIFY_LIMIT)
      .map((offer) => `${offer.title} (${offer.storeLabel})`)
    const rest = fresh.length > NOTIFY_LIMIT ? ` e mais ${fresh.length - NOTIFY_LIMIT}` : ''

    this.ctx.notify(MODULE_NAME, `Jogos grátis novos: ${names.join(', ')}${rest}.`)
  }

  /* ------------------------------------------------------------- render */

  setStatus(text, warn = false) {
    if (!this.statusEl) return
    this.statusEl.textContent = text
    this.statusEl.classList.toggle('warn', warn)
  }

  renderStatus() {
    if (!this.statusEl) return

    const time = this.lastUpdated ? clockTime(this.lastUpdated) : ''
    if (this.errors.length === 0 && !time) return

    if (this.errors.length > 0) {
      const suffix = time ? ` · tentou às ${time}` : ''
      this.setStatus(`${this.errors.join(' · ')}${suffix}`, true)
      return
    }

    if (time) this.setStatus(`Atualizado às ${time}`)
  }

  render() {
    if (!this.bodyEl) return

    const visible = this.visibleOffers()
    const now = visible.filter((offer) => offer.state === 'now')
    const upcoming = visible.filter((offer) => offer.state === 'upcoming')

    this.ctx.setBadge(this.cfg.showCount !== false && now.length > 0 ? String(now.length) : '')

    clear(this.bodyEl)

    if (this.offers.length === 0) {
      if (this.errors.length === 0 && !this.refreshing) {
        this.bodyEl.append(h('div', { class: 'empty', text: 'Nenhum jogo grátis no momento.' }))
      }
      this.renderStatus()
      return
    }

    if (now.length === 0 && upcoming.length === 0) {
      this.bodyEl.append(h('div', { class: 'empty', text: 'Nenhum jogo nas lojas escolhidas.' }))
      this.renderStatus()
      return
    }

    const stamp = Date.now()

    const list = h('div', { class: 'offer-list' })
    list.append(h('div', { class: 'section-title', text: `Grátis agora (${now.length})` }))
    if (now.length === 0) list.append(h('div', { class: 'empty', text: 'Nenhum jogo grátis no momento.' }))
    for (const offer of now) list.append(this.offerRow(offer, stamp))

    if (upcoming.length > 0) {
      list.append(h('div', { class: 'section-title', text: `Em breve (${upcoming.length})` }))
      for (const offer of upcoming) list.append(this.offerRow(offer, stamp))
    }

    this.bodyEl.append(list)
    this.renderStatus()
  }

  offerRow(offer, now) {
    const dataUrl = offer.imageUrl ? this.images.get(offer.imageUrl) : ''
    const art = dataUrl
      ? h('img', { class: 'offer-art', src: dataUrl, alt: '', loading: 'lazy' })
      : h('div', {
        class: 'offer-art placeholder',
        'aria-hidden': 'true',
        text: offer.store === 'mobile' ? '📱' : offer.store === 'prime' ? '👑' : '🎮',
      })

    const open = () => this.open(offer.url)
    const row = h('div', {
      class: 'offer',
      role: 'link',
      tabIndex: 0,
      title: offer.url ? 'Abrir a oferta no navegador' : '',
      onclick: open,
      onkeydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          open()
        }
      },
    },
    art,
    h('div', { class: 'offer-text' },
      h('div', { class: 'offer-title', text: offer.title }),
      h('div', { class: 'offer-meta', text: offerMeta(offer, now) }),
      offer.description && offer.description !== offer.title
        ? h('div', { class: 'offer-desc', text: offer.description })
        : null,
    ))

    return row
  }

  async open(url) {
    if (!url) return
    const ok = await this.ctx.api.openExternal(url)
    if (ok === false) this.ctx.toast('Não foi possível abrir o link da oferta.', 'error')
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Lojas e plataformas'))
    for (const store of STORE_FILTERS) {
      const key = FILTER_KEYS.find(([group]) => group === store.key)?.[1]
      if (!key) continue
      container.append(settingRow({
        label: store.label,
        hint: store.description,
        control: toggle({
          checked: cfg[key] !== false,
          onchange: (value) => ctx.updateConfig({ [key]: value }),
        }),
      }))
    }

    container.append(sectionTitle('Aviso e atualização'))
    container.append(settingRow({
      label: 'Mostrar contador na barra lateral',
      hint: 'Número de jogos grátis disponíveis agora.',
      control: toggle({
        checked: cfg.showCount !== false,
        onchange: (value) => ctx.updateConfig({ showCount: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Notificar quando surgir jogo novo',
      hint: 'Aviso do Windows uma vez por jogo; a primeira execução só marca como visto.',
      control: toggle({
        checked: cfg.notify !== false,
        onchange: (value) => ctx.updateConfig({ notify: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Atualizar a cada (minutos)',
      hint: 'Entre 30 e 720 minutos.',
      control: numberInput({
        value: Number(cfg.refreshMinutes) || 180,
        min: 30,
        max: 720,
        step: 10,
        onchange: (value) => ctx.updateConfig({ refreshMinutes: value }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'Fontes sem chave: Epic Games (site oficial) e freetokeep.gg. O Prime Gaming só aparece no aviso: resgatar pede assinatura Amazon Prime. No Brasil, a Epic só dá jogos mobile para Android (o iOS da Epic existe só na União Europeia).',
    }))
  }
}
