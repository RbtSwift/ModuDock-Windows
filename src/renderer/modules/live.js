/*
 * ModuDock Módulos (Windows) — Alertas de live.
 *
 * Monitora canais da Twitch, do YouTube e da Kick e mostra quem está ao vivo
 * (avatar, jogo, audiência, tempo no ar e título) e quem está offline. O
 * contador de lives aparece na barra lateral. Notifica quando um canal entra
 * ao vivo ou troca de jogo; a primeira verificação depois de abrir o app só
 * marca quem já está ao vivo, para não encher o Windows de avisos.
 */

import { h, clear, replace } from '../lib/dom.js'
import { clockTime } from '../lib/format.js'
import { formatError, http } from '../lib/http.js'
import { settingRow, toggle, numberInput, textInput, sectionTitle } from '../lib/settingsUi.js'
import {
  LiveClient,
  PLATFORM_EMOJI,
  PLATFORM_NAMES,
  channelUrl,
  formatUptime,
  formatViewers,
  normalizeChannels,
  parseChannelInput,
} from '../lib/liveSources.js'

const MODULE_NAME = 'Alertas de live'

async function attempt(fn) {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    return { ok: false, error }
  }
}

export class LiveModule {
  static id = 'live'
  static label = 'Alertas de live'
  static icon = '🔴'
  static description = 'Avisa quando seus canais entram ao vivo na Twitch, no YouTube e na Kick.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.live = []
    this.offline = []
    this.errors = []
    this.knownLive = new Map()
    this.checked = false
    this.refreshing = false
    this.pendingRefresh = false
    this.avatars = new Map()
    this.client = new LiveClient()
    this.timer = 0
    this.destroyed = true
    this.onOnline = () => {
      clearTimeout(this.onlineTimer)
      this.onlineTimer = setTimeout(() => this.requestRefresh(), 3000)
    }
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.live = []
    this.offline = []
    this.errors = []
    this.knownLive = new Map()
    this.checked = false
    this.avatars = new Map()
    this.client = new LiveClient()

    this.statusEl = h('p', { class: 'status', text: 'Verificando canais…' })
    this.addInput = h('input', {
      type: 'text',
      placeholder: 'twitch.tv/canal, youtube.com/@canal ou kick.com/canal',
      'aria-label': 'Link do canal',
      onkeydown: (event) => {
        if (event.key === 'Enter') this.addFromInput()
      },
    })
    this.liveEl = h('div', { class: 'live-list' })
    this.offlineEl = h('div', { class: 'live-list' })
    this.channelsEl = h('div', { class: 'channel-list' })

    this.section = h('section', { class: 'view', dataset: { view: LiveModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
        h('div', { class: 'view-actions' },
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Verificar agora',
            onclick: () => this.requestRefresh(),
          }),
        ),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Adicionar canal' }),
        h('div', { class: 'add-row' },
          this.addInput,
          h('button', {
            type: 'button',
            class: 'btn primary',
            text: 'Adicionar',
            onclick: () => this.addFromInput(),
          }),
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Colar link',
            onclick: () => this.pasteChannelLink(),
          }),
        ),
        h('p', {
          class: 'note',
          text: 'Aceita link da Twitch, do YouTube (@handle ou /channel/…) e da Kick, ou ainda twitch:nome e youtube:@handle.',
        }),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Ao vivo agora' }),
        this.liveEl,
      ),
      h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Offline' }),
        this.offlineEl,
      ),
      h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Canais monitorados' }),
        this.channelsEl,
      ),
    )

    container.append(this.section)
    window.addEventListener('online', this.onOnline)
    this.restartTimer()
    this.requestRefresh()
  }

  unmount() {
    this.destroyed = true
    clearInterval(this.timer)
    clearTimeout(this.onlineTimer)
    this.timer = 0
    window.removeEventListener('online', this.onOnline)
    this.avatars?.clear()
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    const channelsChanged =
      JSON.stringify(previous.channels ?? []) !== JSON.stringify(cfg.channels ?? [])
    const credentialsChanged = ['twitchClientId', 'twitchClientSecret', 'twitchToken', 'youtubeKey']
      .some((key) => String(previous[key] ?? '') !== String(cfg[key] ?? ''))

    if (credentialsChanged) this.client.forgetToken()

    if (channelsChanged || credentialsChanged) {
      this.restartTimer()
      this.requestRefresh()
      return
    }

    if (previous.refreshMinutes !== cfg.refreshMinutes) this.restartTimer()
    if (previous.hideReruns !== cfg.hideReruns) this.requestRefresh()
  }

  restartTimer() {
    clearInterval(this.timer)
    const minutes = Math.min(60, Math.max(1, Number(this.cfg.refreshMinutes) || 3))
    this.timer = setInterval(() => this.requestRefresh(), minutes * 60 * 1000)
  }

  get channels() {
    return normalizeChannels(this.cfg.channels)
  }

  /* -------------------------------------------------------------- dados */

  requestRefresh() {
    if (this.destroyed) return
    if (this.refreshing) {
      this.pendingRefresh = true
      return
    }
    this.refresh()
  }

  async refresh() {
    if (this.refreshing || this.destroyed) return
    this.refreshing = true

    try {
      await this.collect()
    } finally {
      this.refreshing = false
      if (this.pendingRefresh && !this.destroyed) {
        this.pendingRefresh = false
        this.refresh()
      }
    }
  }

  async collect() {
    const channels = this.channels
    if (channels.length === 0) {
      this.live = []
      this.offline = []
      this.errors = []
      this.checked = false
      if (this.statusEl) {
        this.setStatus('Nenhum canal monitorado. Adicione um link acima ou nas configurações do módulo.', true)
        this.render()
      }
      return
    }

    if (this.statusEl) this.setStatus('Verificando canais…')

    const live = []
    const offline = []
    const errors = []

    const twitch = channels.filter((channel) => channel.platform === 'twitch')
    const youtube = channels.filter((channel) => channel.platform === 'youtube')
    const kick = channels.filter((channel) => channel.platform === 'kick')

    if (twitch.length > 0) {
      const credentials = {
        clientId: String(this.cfg.twitchClientId ?? '').trim(),
        secret: String(this.cfg.twitchClientSecret ?? '').trim(),
        manualToken: String(this.cfg.twitchToken ?? '').trim(),
      }
      const result = await attempt(() => this.client.fetchTwitch(twitch, credentials))
      if (result.ok) {
        live.push(...result.value.live)
        offline.push(...result.value.offline)
      } else {
        errors.push(`Twitch: ${formatError(result.error)}`)
      }
    }

    if (youtube.length > 0) {
      const apiKey = String(this.cfg.youtubeKey ?? '').trim()
      const result = await attempt(() => this.client.fetchYouTube(youtube, apiKey))
      if (result.ok) {
        live.push(...result.value.live)
        offline.push(...result.value.offline)
      } else {
        errors.push(`YouTube: ${formatError(result.error)}`)
      }
    }

    if (kick.length > 0) {
      const result = await attempt(() => this.client.fetchKick(kick))
      if (result.ok) {
        live.push(...result.value.live)
        offline.push(...result.value.offline)
      } else {
        errors.push(`Kick: ${formatError(result.error)}`)
      }
    }

    if (this.destroyed) return

    const visibleLive = this.cfg.hideReruns === true
      ? live.filter((stream) => !stream.rerun)
      : live

    // Quem está ao vivo primeiro e, dentro disso, quem tem mais gente assistindo.
    visibleLive.sort((a, b) =>
      (b.viewers ?? 0) - (a.viewers ?? 0) || a.channel.localeCompare(b.channel),
    )

    await this.loadAvatars(visibleLive)
    if (this.destroyed) return

    this.live = visibleLive
    this.offline = offline
    this.errors = errors

    this.notifyChanges(visibleLive)

    if (errors.length > 0) {
      this.setStatus(`Erro: ${errors.join(' · ')}`, true)
    } else {
      this.setStatus(`Verificado às ${clockTime(Date.now())} · ${visibleLive.length} ao vivo`)
    }
    this.render()
  }

  async loadAvatars(streams) {
    if (!this.avatars) return

    const urls = [...new Set(streams.map((stream) => stream.avatar).filter(Boolean))]
      .filter((url) => !this.avatars.has(url))

    await Promise.all(
      urls.map(async (url) => {
        const result = await attempt(() => http.fetchImage(url))
        if (result.ok && result.value && this.avatars) this.avatars.set(url, result.value)
      }),
    )
  }

  /**
   * Avisa só o que mudou desde a verificação anterior.
   * A primeira consulta depois de ligar não notifica.
   */
  notifyChanges(live) {
    const notifyLive = this.cfg.notify !== false
    const notifyGame = this.cfg.notifyGameChange === true
    const previous = this.knownLive
    const current = new Map()

    for (const stream of live) {
      current.set(stream.id, stream.game)
      if (!notifyLive || !this.checked) continue

      const before = previous.get(stream.id)
      if (before === undefined) {
        this.ctx.notify(
          `${stream.channel} está ao vivo`,
          [stream.game, stream.title].filter(Boolean).join(' · '),
        )
      } else if (notifyGame && before !== stream.game) {
        this.ctx.notify(
          `${stream.channel} trocou de jogo`,
          `${before} → ${stream.game}${stream.title ? ` · ${stream.title}` : ''}`,
        )
      }
    }

    this.knownLive = current
    this.checked = true
  }

  /* ------------------------------------------------------------- render */

  setStatus(message, warn = false) {
    if (!this.statusEl) return
    this.statusEl.textContent = message
    this.statusEl.classList.toggle('warn', warn)
  }

  render() {
    if (!this.liveEl) return

    this.ctx.setBadge(this.live.length > 0 ? String(this.live.length) : '')

    clear(this.liveEl)
    if (this.live.length === 0) {
      this.liveEl.append(h('div', { class: 'empty', text: 'Nenhum canal ao vivo agora.' }))
    }
    for (const stream of this.live) this.liveEl.append(this.liveRow(stream))

    clear(this.offlineEl)
    if (this.offline.length === 0) {
      const text = this.channels.length === 0
        ? 'Nenhum canal monitorado.'
        : 'Todos os canais monitorados estão ao vivo.'
      this.offlineEl.append(h('div', { class: 'empty', text }))
    }
    for (const channel of this.offline) this.offlineEl.append(this.offlineRow(channel))

    this.renderChannels()
  }

  liveRow(stream) {
    const avatar = stream.avatar ? this.avatars.get(stream.avatar) : ''
    const icon = avatar
      ? h('img', { class: 'live-avatar', src: avatar, alt: '' })
      : h('div', { class: 'live-avatar placeholder', 'aria-hidden': 'true', text: PLATFORM_EMOJI[stream.platform] ?? '📺' })

    const meta = this.metaLine(stream)
    const open = () => this.open(stream.url)

    return h('div', {
      class: 'live-row',
      role: 'link',
      tabIndex: 0,
      title: stream.url ? 'Abrir a live no navegador' : '',
      onclick: open,
      onkeydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          open()
        }
      },
    },
    icon,
    h('div', { class: 'live-text' },
      h('div', { class: 'live-head' },
        h('span', { class: 'live-channel', text: stream.channel }),
        h('span', { class: 'live-now', text: 'AO VIVO' }),
      ),
      meta ? h('div', { class: 'live-meta', text: meta }) : null,
      stream.title ? h('div', { class: 'live-title', text: stream.title }) : null,
    ))
  }

  offlineRow(channel) {
    const open = () => this.open(channel.url)
    return h('div', {
      class: 'live-row offline',
      role: 'link',
      tabIndex: 0,
      title: channel.url ? 'Abrir o canal no navegador' : '',
      onclick: open,
      onkeydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          open()
        }
      },
    },
    h('div', { class: 'live-avatar placeholder', 'aria-hidden': 'true', text: PLATFORM_EMOJI[channel.platform] ?? '📺' }),
    h('div', { class: 'live-text' },
      h('div', { class: 'live-channel', text: channel.channel }),
      h('div', { class: 'live-meta', text: `${PLATFORM_NAMES[channel.platform] ?? channel.platform} · offline` }),
    ))
  }

  metaLine(stream) {
    const parts = []
    if (stream.game) parts.push(stream.game)

    const viewers = formatViewers(stream.viewers)
    if (viewers) parts.push(`${viewers} espectadores`)

    const uptime = formatUptime(stream.startedAt)
    if (uptime) parts.push(uptime)
    if (stream.rerun) parts.push('reprise')

    return parts.join(' · ')
  }

  renderChannels() {
    clear(this.channelsEl)

    const channels = this.channels
    if (channels.length === 0) {
      this.channelsEl.append(h('div', {
        class: 'empty',
        text: 'Nenhum canal monitorado. Cole o link de um canal acima.',
      }))
      return
    }

    for (const channel of channels) {
      this.channelsEl.append(h('div', { class: 'channel-row' },
        h('span', { class: 'channel-emoji', 'aria-hidden': 'true', text: PLATFORM_EMOJI[channel.platform] ?? '📺' }),
        h('div', { class: 'channel-text' },
          h('div', { class: 'channel-name', text: channel.name }),
          h('div', { class: 'channel-meta', text: PLATFORM_NAMES[channel.platform] ?? channel.platform }),
        ),
        h('button', {
          type: 'button',
          class: 'btn',
          text: 'Abrir',
          onclick: () => this.open(channelUrl(channel)),
        }),
        h('button', {
          type: 'button',
          class: 'btn',
          text: 'Trocar',
          title: 'Substituir pelo link copiado na área de transferência',
          onclick: () => this.replaceChannel(channel.line),
        }),
        h('button', {
          type: 'button',
          class: 'btn',
          text: 'Remover',
          onclick: () => this.removeChannel(channel.line),
        }),
      ))
    }
  }

  /* ------------------------------------------------------------- canais */

  addFromInput() {
    const text = this.addInput?.value ?? ''
    if (!text.trim()) {
      this.ctx.toast('Cole o link do canal ou digite twitch:nome.', 'error')
      return
    }
    if (this.addChannel(text)) this.addInput.value = ''
  }

  addChannel(text) {
    const parsed = parseChannelInput(text)
    if (!parsed) {
      this.ctx.toast('Link não reconhecido. Aceito twitch.tv/canal, youtube.com/@handle e kick.com/canal.', 'error')
      return false
    }

    const current = Array.isArray(this.cfg.channels) ? this.cfg.channels : []
    const already = normalizeChannels(current).some(
      (existing) =>
        existing.platform === parsed.platform &&
        existing.name.toLowerCase() === parsed.name.toLowerCase(),
    )

    if (already) {
      this.ctx.toast(`${parsed.platform}:${parsed.name} já está na lista.`)
      return false
    }

    this.ctx.updateConfig({ channels: [...current, `${parsed.platform}:${parsed.name}`] })
    this.ctx.toast(`Canal adicionado: ${parsed.platform}:${parsed.name}`)
    return true
  }

  async pasteChannelLink() {
    const text = await this.ctx.api.readClipboard().catch(() => '')
    if (!String(text ?? '').trim()) {
      this.ctx.toast('A área de transferência está vazia — copie o link do canal e tente de novo.', 'error')
      return
    }
    this.addChannel(text)
  }

  removeChannel(line) {
    const current = Array.isArray(this.cfg.channels) ? this.cfg.channels : []
    const next = current.filter((item) => item !== line)
    this.ctx.updateConfig({ channels: next })
    this.ctx.toast(`Canal removido: ${line}`)
  }

  async replaceChannel(line) {
    const text = await this.ctx.api.readClipboard().catch(() => '')
    const parsed = parseChannelInput(text)

    if (!parsed) {
      this.ctx.toast('Copie o link do canal novo (twitch.tv, youtube.com ou kick.com) e tente de novo.', 'error')
      return
    }

    const novo = `${parsed.platform}:${parsed.name}`
    const current = Array.isArray(this.cfg.channels) ? this.cfg.channels : []
    const next = [...new Set(current.map((item) => (item === line ? novo : item)))]
    this.ctx.updateConfig({ channels: next })
    this.ctx.toast(`Canal atualizado: ${line} → ${novo}`)
  }

  async open(url) {
    if (!url) return
    const ok = await this.ctx.api.openExternal(url)
    if (ok === false) this.ctx.toast('Não foi possível abrir o link do canal.', 'error')
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Canais e avisos'))
    container.append(settingRow({
      label: 'Canais monitorados',
      hint: 'Adicione, troque ou remova canais na página do módulo.',
      control: h('button', {
        type: 'button',
        class: 'btn',
        text: 'Abrir Alertas de live',
        onclick: () => window.__modudockShow?.('live'),
      }),
    }))
    container.append(settingRow({
      label: 'Notificar quando um canal entrar ao vivo',
      hint: 'A primeira verificação depois de abrir o app só marca quem já está ao vivo.',
      control: toggle({
        checked: cfg.notify !== false,
        onchange: (value) => ctx.updateConfig({ notify: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Notificar quando o canal trocar de jogo',
      hint: 'Só vale para canais que já estavam ao vivo na verificação anterior.',
      control: toggle({
        checked: cfg.notifyGameChange === true,
        onchange: (value) => ctx.updateConfig({ notifyGameChange: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Esconder reprises',
      hint: 'Canais da Twitch repetindo uma live antiga não aparecem.',
      control: toggle({
        checked: cfg.hideReruns === true,
        onchange: (value) => ctx.updateConfig({ hideReruns: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Verificar a cada (minutos)',
      hint: 'Entre 1 e 60 minutos.',
      control: numberInput({
        value: Number(cfg.refreshMinutes) || 3,
        min: 1,
        max: 60,
        onchange: (value) => ctx.updateConfig({ refreshMinutes: value }),
      }),
    }))

    container.append(sectionTitle('Twitch'))
    container.append(settingRow({
      label: 'Client ID',
      hint: 'Crie um aplicativo em dev.twitch.tv/console/apps.',
      control: textInput({
        value: cfg.twitchClientId ?? '',
        placeholder: 'Client ID',
        width: '260px',
        onchange: (value) => ctx.updateConfig({ twitchClientId: value.trim() }),
      }),
    }))
    container.append(settingRow({
      label: 'Client Secret',
      hint: 'Gera e renova o token de acesso sozinho.',
      control: textInput({
        value: cfg.twitchClientSecret ?? '',
        type: 'password',
        placeholder: 'Client Secret',
        width: '260px',
        onchange: (value) => ctx.updateConfig({ twitchClientSecret: value.trim() }),
      }),
    }))
    container.append(settingRow({
      label: 'Access Token (opcional)',
      hint: 'Usado só se não houver Client Secret.',
      control: textInput({
        value: cfg.twitchToken ?? '',
        type: 'password',
        placeholder: 'Access Token',
        width: '260px',
        onchange: (value) => ctx.updateConfig({ twitchToken: value.trim() }),
      }),
    }))

    container.append(sectionTitle('YouTube'))
    container.append(settingRow({
      label: 'API Key do YouTube Data API v3',
      hint: 'A live é achada pelo feed público do canal; a chave confirma quem está ao vivo.',
      control: textInput({
        value: cfg.youtubeKey ?? '',
        type: 'password',
        placeholder: 'API Key',
        width: '260px',
        onchange: (value) => ctx.updateConfig({ youtubeKey: value.trim() }),
      }),
    }))

    container.append(h('p', {
      class: 'note',
      text: 'A Kick usa a API pública do site e não pede chave. Se um provedor falhar, os outros continuam sendo verificados.',
    }))
  }
}
