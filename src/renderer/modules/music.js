/*
 * ModuDock Módulos (Windows) — Player de Música.
 *
 * Mostra o que está tocando no player do sistema (SMTC no Windows; playerctl
 * no Linux), com capa, título, artista, progresso clicável (busca posição),
 * Anterior/Tocar-Pausar/Próxima e letra sincronizada do lrclib.net. O estado
 * vem do processo principal por IPC (media:state / media:control).
 */

import { h, clear } from '../lib/dom.js'
import { formatError, http } from '../lib/http.js'
import { settingRow, toggle, numberInput, sectionTitle } from '../lib/settingsUi.js'
import {
  activeLyricIndex,
  formatClock,
  lyricUrl,
  pickLyrics,
} from '../lib/musicLyrics.js'

const MODULE_NAME = 'Player de música'
const TICK_MS = 250

export class MusicModule {
  static id = 'music'
  static label = 'Player de música'
  static icon = '🎵'
  static description = 'Mostra o que está tocando (SMTC no Windows), com controles e letra sincronizada.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.destroyed = true
    this.timer = 0
    this.ticker = 0
    this.busy = false
    this.state = null
    this.positionBase = 0
    this.positionAt = 0
    this.trackKey = ''
    this.artKey = ''
    this.lyrics = null
    this.lyricsKey = ''
    this.lineEls = []
    this.activeLine = -2
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.state = null
    this.trackKey = ''
    this.artKey = ''
    this.lyrics = null
    this.lyricsKey = ''
    this.lineEls = []
    this.activeLine = -2

    this.statusEl = h('p', { class: 'status', text: 'Lendo o player do sistema…' })

    this.artEl = h('img', { class: 'music-art', alt: 'Capa do álbum', hidden: true })
    this.artPlaceholder = h('div', { class: 'music-art music-art-empty', 'aria-hidden': 'true', text: '🎵' })
    this.titleEl = h('div', { class: 'music-title', text: '—' })
    this.artistEl = h('div', { class: 'music-artist', text: '' })
    this.albumEl = h('div', { class: 'music-album', text: '' })
    this.sourceEl = h('div', { class: 'music-source', text: '' })

    this.prevButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Anterior',
      title: 'Faixa anterior',
      onclick: () => this.control('previous'),
    })
    this.playButton = h('button', {
      type: 'button',
      class: 'btn primary music-play',
      text: '▶ Tocar',
      title: 'Tocar ou pausar',
      onclick: () => this.control('playpause'),
    })
    this.nextButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Próxima',
      title: 'Próxima faixa',
      onclick: () => this.control('next'),
    })
    this.lyricsButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Mostrar letra',
      onclick: () => this.ctx.updateConfig({ showLyrics: this.cfg.showLyrics !== true }),
    })

    this.progressFill = h('div', { class: 'music-progress-fill' })
    this.progressEl = h('div', {
      class: 'music-progress',
      role: 'slider',
      tabIndex: 0,
      title: 'Clique para ir para esta posição',
      onclick: (event) => this.seekFromEvent(event),
    }, this.progressFill)
    this.timeNowEl = h('span', { class: 'music-time', text: '0:00' })
    this.timeTotalEl = h('span', { class: 'music-time', text: '0:00' })

    this.nowEl = h('div', { class: 'music-now', hidden: true },
      h('div', { class: 'music-art-wrap' }, this.artPlaceholder, this.artEl),
      h('div', { class: 'music-meta' },
        this.titleEl,
        this.artistEl,
        this.albumEl,
        this.sourceEl,
        h('div', { class: 'music-progress-row' }, this.timeNowEl, this.progressEl, this.timeTotalEl),
        h('div', { class: 'music-controls' }, this.prevButton, this.playButton, this.nextButton, this.lyricsButton),
      ),
    )
    this.emptyEl = h('div', { class: 'music-empty' },
      h('div', { class: 'music-empty-icon', 'aria-hidden': 'true', text: '🎵' }),
      h('div', { class: 'music-empty-title', text: 'Nenhum player tocando.' }),
      h('div', { class: 'music-empty-hint', text: 'Abra um player (Spotify, navegador, VLC…) e dê play.' }),
    )

    this.lyricsEl = h('div', { class: 'music-lyrics' })
    this.lyricsCard = h('div', { class: 'card music-lyrics-card', hidden: true },
      h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Letra' }),
      this.lyricsEl,
    )

    this.section = h('section', { class: 'view', dataset: { view: MusicModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
      ),
      h('div', { class: 'card music-card' }, this.emptyEl, this.nowEl),
      this.lyricsCard,
      h('p', {
        class: 'note',
        text: 'No Windows o módulo usa o SMTC do sistema (o mesmo painel de mídia do Windows); a letra vem do lrclib.net e só aparece quando você pede.',
      }),
    )

    container.append(this.section)
    this.renderLyrics()
    this.refresh()
    this.startTimer()
    this.ticker = setInterval(() => this.tick(), TICK_MS)
  }

  unmount() {
    this.destroyed = true
    clearInterval(this.timer)
    clearInterval(this.ticker)
    this.timer = 0
    this.ticker = 0
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
  }

  onShow() {
    this.refresh()
    this.tick()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    if (previous.intervalSeconds !== cfg.intervalSeconds) this.startTimer()
    if (previous.showLyrics !== cfg.showLyrics) {
      if (cfg.showLyrics === true) this.loadLyrics(false)
      this.renderLyrics()
    }
    if (previous.showBadge !== cfg.showBadge) this.updateBadge()
  }

  startTimer() {
    clearInterval(this.timer)
    const seconds = Math.min(10, Math.max(1, Number(this.cfg.intervalSeconds) || 2))
    this.timer = setInterval(() => this.refresh(), seconds * 1000)
  }

  /* -------------------------------------------------------------- estado */

  async refresh() {
    if (this.busy || this.destroyed) return
    this.busy = true
    try {
      const state = await this.ctx.api.mediaState().catch((error) => ({
        active: false,
        error: formatError(error),
      }))
      if (this.destroyed || !state) return
      this.applyState(state)
    } finally {
      this.busy = false
    }
  }

  applyState(raw) {
    const state = {
      active: raw.active === true,
      playing: raw.playing === true,
      title: String(raw.title ?? ''),
      artist: String(raw.artist ?? ''),
      album: String(raw.album ?? ''),
      artUrl: typeof raw.artUrl === 'string' ? raw.artUrl : '',
      positionMs: Math.max(0, Number(raw.positionMs) || 0),
      durationMs: Math.max(0, Number(raw.durationMs) || 0),
      canNext: raw.canNext !== false,
      canPrev: raw.canPrev !== false,
      source: String(raw.source ?? ''),
      platform: String(raw.platform ?? ''),
      unavailable: String(raw.unavailable ?? ''),
      error: String(raw.error ?? ''),
    }

    const trackKey = `${state.title}\u001f${state.artist}\u001f${Math.round(state.durationMs)}`
    if (trackKey !== this.trackKey) {
      this.trackKey = trackKey
      this.lyrics = null
      this.lyricsKey = ''
      this.lineEls = []
      this.activeLine = -2
      if (this.cfg.showLyrics === true) this.loadLyrics(false)
    }

    this.state = state
    this.positionBase = state.positionMs
    this.positionAt = Date.now()

    if (!state.active) {
      this.statusEl.textContent = state.unavailable === 'playerctl'
        ? 'Nenhum player encontrado (no Linux este módulo usa o playerctl).'
        : 'Nenhum player tocando agora.'
    } else {
      this.statusEl.textContent = state.playing ? 'Tocando agora' : 'Pausado'
    }

    this.updateBadge()
    this.renderNow()
    this.renderLyrics()
    this.tick()
  }

  updateBadge() {
    if (!this.state) return
    const show = this.cfg.showBadge !== false && this.state.active && this.state.playing
    this.ctx.setBadge(show ? '▶' : '')
  }

  positionNow() {
    if (!this.state || !this.state.active) return 0
    if (!this.state.playing) return this.positionBase
    const position = this.positionBase + (Date.now() - this.positionAt)
    return this.state.durationMs > 0 ? Math.min(this.state.durationMs, position) : position
  }

  /* ------------------------------------------------------------- desenho */

  renderNow() {
    if (!this.nowEl) return
    const state = this.state

    if (!state || !state.active) {
      this.emptyEl.hidden = false
      this.nowEl.hidden = true
      this.artEl.hidden = true
      this.artEl.removeAttribute('src')
      this.artPlaceholder.hidden = false
      if (state?.unavailable === 'playerctl') {
        this.emptyEl.querySelector('.music-empty-hint').textContent =
          'No Windows o módulo usa o SMTC do sistema. Neste sistema, instale o playerctl para controlar o player.'
      } else if (state?.error) {
        this.emptyEl.querySelector('.music-empty-hint').textContent = state.error
      } else {
        this.emptyEl.querySelector('.music-empty-hint').textContent =
          'Abra um player (Spotify, navegador, VLC…) e dê play.'
      }
      return
    }

    this.emptyEl.hidden = true
    this.nowEl.hidden = false

    this.titleEl.textContent = state.title || 'Sem título'
    this.artistEl.textContent = state.artist || 'Artista desconhecido'
    this.albumEl.textContent = state.album ? `Álbum: ${state.album}` : ''
    this.albumEl.hidden = !state.album
    this.sourceEl.textContent = state.source ? `Player: ${state.source}` : ''

    this.applyArtwork()

    this.playButton.textContent = state.playing ? '⏸ Pausar' : '▶ Tocar'
    this.prevButton.disabled = !state.canPrev
    this.nextButton.disabled = !state.canNext
    this.lyricsButton.textContent = this.cfg.showLyrics === true ? 'Ocultar letra' : 'Mostrar letra'
  }

  applyArtwork() {
    const state = this.state
    const artUrl = state?.artUrl ?? ''
    const key = `${this.trackKey}\u001f${artUrl}`

    if (key === this.artKey) return
    this.artKey = key
    this.artEl.hidden = true
    this.artEl.removeAttribute('src')
    this.artPlaceholder.hidden = false
    if (!artUrl) return

    const show = (src) => {
      if (this.destroyed || this.artKey !== key || !src) return
      this.artEl.src = src
      this.artEl.hidden = false
      this.artPlaceholder.hidden = true
    }

    if (artUrl.startsWith('data:image/')) {
      show(artUrl)
    } else if (/^https?:\/\//i.test(artUrl)) {
      this.ctx.api.fetchImage(artUrl).then(show).catch(() => {})
    }
  }

  tick() {
    if (this.destroyed || !this.progressFill) return
    const state = this.state
    if (!state || !state.active) return

    const position = this.positionNow()
    const duration = state.durationMs
    const fraction = duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0

    this.progressFill.style.width = `${(fraction * 100).toFixed(2)}%`
    this.timeNowEl.textContent = formatClock(position)
    this.timeTotalEl.textContent = duration > 0 ? formatClock(duration) : '--:--'

    this.highlightLyrics(position)
  }

  async seekFromEvent(event) {
    if (!this.state?.active) return
    const duration = this.state.durationMs
    if (!(duration > 0)) return
    const rect = this.progressEl.getBoundingClientRect()
    if (!rect.width) return
    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const target = Math.round(fraction * duration)

    const result = await this.ctx.api.mediaControl('seek', target).catch((error) => ({
      ok: false,
      error: formatError(error),
    }))
    if (result && result.ok === false) {
      this.ctx.toast(result.error || 'O player não aceitou a busca de posição.', 'error')
      return
    }
    this.positionBase = target
    this.positionAt = Date.now()
    this.tick()
  }

  async control(action) {
    const result = await this.ctx.api.mediaControl(action).catch((error) => ({
      ok: false,
      error: formatError(error),
    }))
    if (result && result.ok === false) {
      this.ctx.toast(result.error || 'O player não respondeu.', 'error')
      return
    }
    setTimeout(() => this.refresh(), 300)
  }

  /* --------------------------------------------------------------- letra */

  async loadLyrics(force) {
    const state = this.state
    if (!state?.active || !state.title) return
    const key = this.trackKey
    if (!force && (this.lyricsKey === key && this.lyrics)) return
    if (!force && this.ctx.getConfig().showLyrics !== true) return
    this.lyricsKey = key
    this.lyrics = { kind: 'loading', lines: [], text: '' }
    this.lineEls = []
    this.activeLine = -2
    this.renderLyrics()

    try {
      const payload = await http.fetchJson(lyricUrl({
        title: state.title,
        artist: state.artist,
        album: state.album,
        durationMs: state.durationMs,
      }), { ttl: 3600 })
      if (this.destroyed || this.lyricsKey !== key) return
      this.lyrics = pickLyrics(payload)
    } catch {
      if (this.destroyed || this.lyricsKey !== key) return
      this.lyrics = { kind: 'none', lines: [], text: '' }
    }
    this.renderLyrics()
    this.tick()
  }

  renderLyrics() {
    if (!this.lyricsCard || !this.lyricsEl) return
    const open = this.cfg.showLyrics === true
    this.lyricsCard.hidden = !open
    if (this.lyricsButton) this.lyricsButton.textContent = open ? 'Ocultar letra' : 'Mostrar letra'
    if (!open) return

    clear(this.lyricsEl)
    this.lineEls = []
    this.activeLine = -2

    if (!this.state?.active) {
      this.lyricsEl.append(h('p', { class: 'note', text: 'Dê play em alguma coisa para ver a letra.' }))
      return
    }

    const lyrics = this.lyrics
    if (!lyrics || lyrics.kind === 'loading') {
      this.lyricsEl.append(h('p', { class: 'note', text: 'Buscando letra…' }))
      return
    }
    if (lyrics.kind === 'none') {
      this.lyricsEl.append(h('p', { class: 'note', text: 'Letra não encontrada para esta faixa no lrclib.net.' }))
      return
    }

    if (lyrics.kind === 'plain') {
      this.lyricsEl.append(h('div', { class: 'music-lyrics-plain', text: lyrics.text }))
      return
    }

    for (const line of lyrics.lines) {
      this.lineEls.push(h('div', { class: 'lyric-line', text: line.text }))
    }
    this.lyricsEl.append(...this.lineEls)
    this.highlightLyrics(this.positionNow())
  }

  highlightLyrics(positionMs) {
    if (!this.cfg.showLyrics || !this.lyrics || this.lyrics.kind !== 'synced' || this.lineEls.length === 0) return
    const index = activeLyricIndex(this.lyrics.lines, positionMs)
    if (index === this.activeLine) return
    this.activeLine = index

    this.lineEls.forEach((element, lineIndex) => {
      element.classList.toggle('active', lineIndex === index)
      element.classList.toggle('past', lineIndex < index)
    })

    const active = this.lineEls[index]
    if (active && this.lyricsEl) {
      // Posição da linha dentro da caixa de letra (offsetTop sozinho é
      // relativo à seção, não à caixa com rolagem).
      const lineTop = active.getBoundingClientRect().top -
        this.lyricsEl.getBoundingClientRect().top + this.lyricsEl.scrollTop
      const target = lineTop - this.lyricsEl.clientHeight / 2 + active.clientHeight / 2
      this.lyricsEl.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
    }
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Player de música'))
    container.append(settingRow({
      label: 'Verificar o player a cada (segundos)',
      hint: 'Entre 1 e 10 segundos.',
      control: numberInput({
        value: Math.min(10, Math.max(1, Number(cfg.intervalSeconds) || 2)),
        min: 1,
        max: 10,
        onchange: (value) => ctx.updateConfig({ intervalSeconds: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Mostrar ▶ na barra lateral',
      hint: 'Aparece ao lado do nome quando há música tocando.',
      control: toggle({
        checked: cfg.showBadge !== false,
        onchange: (value) => ctx.updateConfig({ showBadge: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Mostrar letra sincronizada',
      hint: 'Busca a letra no lrclib.net (grátis, sem chave) e destaca a linha atual.',
      control: toggle({
        checked: cfg.showLyrics === true,
        onchange: (value) => ctx.updateConfig({ showLyrics: value }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'No Windows, o player usa o SMTC (System Media Transport Controls): funciona com Spotify, navegadores, VLC, Groove e outros players que aparecem no painel de mídia do Windows. O app só lê o que está tocando e manda os comandos quando você clica.',
    }))
  }
}
