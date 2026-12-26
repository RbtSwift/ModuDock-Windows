/*
 * ModuDock Módulos (Windows) — Encurtador de links + QR Code.
 *
 * O QR é desenhado localmente num canvas (qrEncoder.js), sem serviço externo.
 * O encurtamento usa is.gd/TinyURL (sem chave) ou Bitly/Dub.co (chave opcional).
 * Se o encurtador falhar, o QR é gerado mesmo assim para o link original.
 */

import { h } from '../lib/dom.js'
import { formatError } from '../lib/http.js'
import { settingRow, textInput, sectionTitle } from '../lib/settingsUi.js'
import { encodeQr, QR_MAX_TEXT_LENGTH } from '../lib/qrEncoder.js'
import {
  SHORTEN_SERVICES,
  ShortenerClient,
  serviceLabel,
  validateUrl,
} from '../lib/shortener.js'

const MODULE_NAME = 'Encurtador e QR'
const QR_SIZE = 220
const QR_MARGIN = 4
const QR_PIXELS = QR_SIZE * 2

async function attempt(fn) {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    return { ok: false, error }
  }
}

export class QrModule {
  static id = 'qr'
  static label = 'Encurtador e QR'
  static icon = '🔗'
  static description = 'Encurta links com is.gd, TinyURL, Bitly ou Dub.co e gera o QR Code localmente.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.shortUrl = ''
    this.qr = null
    this.busy = false
    this.destroyed = true
    this.client = new ShortenerClient()
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.shortUrl = ''
    this.qr = null
    this.busy = false

    this.statusEl = h('p', { class: 'status' })
    this.urlInput = h('input', {
      type: 'text',
      placeholder: 'https://…',
      'aria-label': 'Link',
      onkeydown: (event) => {
        if (event.key === 'Enter') this.generate()
      },
    })
    this.linkEl = h('div', { class: 'qr-link', text: 'Cole um link e gere o QR.' })
    this.copyButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Copiar link curto',
      disabled: true,
      onclick: () => this.copyShort(),
    })
    this.canvas = h('canvas', {
      class: 'qr-canvas',
      width: QR_PIXELS,
      height: QR_PIXELS,
      hidden: true,
    })

    this.section = h('section', { class: 'view', dataset: { view: QrModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'add-row' },
          this.urlInput,
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Colar',
            onclick: () => this.paste(),
          }),
          h('button', {
            type: 'button',
            class: 'btn primary',
            text: 'Encurtar e gerar QR',
            onclick: () => this.generate(),
          }),
        ),
      ),
      h('div', { class: 'card qr-card' },
        this.canvas,
        this.linkEl,
        this.copyButton,
      ),
    )

    container.append(this.section)
    this.renderStatus()
  }

  unmount() {
    this.destroyed = true
    this.section?.remove()
    this.section = null
  }

  onConfigChange(cfg) {
    this.cfg = cfg
    this.renderStatus()
  }

  renderStatus() {
    if (!this.statusEl) return
    const service = serviceLabel(this.cfg.service)
    const needsKey = SHORTEN_SERVICES.find((item) => item.id === this.cfg.service)?.needsKey
    this.statusEl.textContent = `${service}${needsKey ? ' (com chave)' : ' (sem chave)'} · QR gerado no app, sem serviço externo.`
  }

  /* ------------------------------------------------------------- ações */

  setLink(text, isError = false) {
    this.linkEl.textContent = text
    this.linkEl.classList.toggle('error', isError)
  }

  showCanvas(show) {
    this.canvas.hidden = !show
  }

  async paste() {
    const text = String((await this.ctx.api.readClipboard().catch(() => '')) ?? '').trim()
    if (text) this.urlInput.value = text
  }

  async copyShort() {
    if (!this.shortUrl) return
    await this.ctx.api.writeClipboard(this.shortUrl)
    this.ctx.toast('Link curto copiado.')
  }

  async generate() {
    if (this.busy || this.destroyed) return

    const check = validateUrl(this.urlInput.value)
    if (!check.ok) {
      this.setLink(check.error, true)
      this.showCanvas(false)
      return
    }

    this.busy = true
    this.setLink('Encurtando…')
    this.copyButton.disabled = true

    try {
      const result = await attempt(() =>
        this.client.shorten(this.cfg.service || 'isgd', check.url, this.cfg.apiKey ?? ''),
      )
      if (this.destroyed) return

      this.shortUrl = result.ok ? result.value : check.url
      if (result.ok) {
        this.setLink(this.shortUrl)
      } else {
        this.setLink(`${check.url}\n(não foi possível encurtar: ${formatError(result.error)})`, true)
      }
      this.copyButton.disabled = !result.ok

      this.renderQr(this.shortUrl)
    } finally {
      this.busy = false
    }
  }

  /* --------------------------------------------------------------- QR */

  renderQr(text) {
    if (text.length > QR_MAX_TEXT_LENGTH) {
      this.qr = null
      this.showCanvas(false)
      this.setLink(`Link longo demais para o QR (máx. ${QR_MAX_TEXT_LENGTH} caracteres).`, true)
      return
    }

    try {
      this.qr = encodeQr(text)
      this.drawQr()
      this.showCanvas(true)
    } catch (error) {
      this.qr = null
      this.showCanvas(false)
      this.setLink(`Erro no QR: ${formatError(error)}`, true)
    }
  }

  /** Quadrados escuros sobre fundo branco, um módulo por célula, com margem. */
  drawQr() {
    const ctx = this.canvas.getContext('2d')
    if (!ctx) return

    const width = this.canvas.width
    const height = this.canvas.height
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    if (!this.qr) return

    const quiet = QR_MARGIN
    const scale = Math.min(width, height) / (this.qr.size + quiet * 2)
    ctx.fillStyle = '#000000'

    for (let y = 0; y < this.qr.size; y++) {
      for (let x = 0; x < this.qr.size; x++) {
        if (!this.qr.isDark(x, y)) continue
        ctx.fillRect(
          Math.floor((x + quiet) * scale),
          Math.floor((y + quiet) * scale),
          Math.ceil(scale),
          Math.ceil(scale),
        )
      }
    }
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    const select = h('select', {
      class: 'setting-text-input',
      style: 'width: 180px;',
      title: 'Serviço de encurtamento',
      onchange: (event) => ctx.updateConfig({ service: event.target.value }),
    })
    for (const service of SHORTEN_SERVICES) {
      select.append(h('option', { value: service.id, text: service.label }))
    }
    select.value = SHORTEN_SERVICES.some((service) => service.id === cfg.service) ? cfg.service : 'isgd'

    container.append(sectionTitle('Encurtador'))
    container.append(settingRow({
      label: 'Serviço de encurtamento',
      hint: 'is.gd e TinyURL não pedem chave; Bitly e Dub.co pedem.',
      control: select,
    }))
    container.append(settingRow({
      label: 'Chave do serviço',
      hint: 'Só para Bitly (token) e Dub.co.',
      control: textInput({
        value: cfg.apiKey ?? '',
        type: 'password',
        placeholder: 'Opcional',
        width: '260px',
        onchange: (value) => ctx.updateConfig({ apiKey: value.trim() }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'O QR é codificado no próprio app (modo byte, correção L, versões 1 a 6), sem enviar o link a nenhum serviço de QR.',
    }))
  }
}
