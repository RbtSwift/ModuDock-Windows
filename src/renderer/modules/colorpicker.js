/*
 * ModuDock Módulos (Windows) — Conta-gotas e Régua de Tela.
 *
 * "Pegar cor da tela" e "Medir na tela" tiram uma captura da tela principal (a
 * janela do app some por um instante) e abrem um overlay com a captura: no
 * conta-gotas, uma lupa mostra o pixel e o valor da cor — clique para pegar;
 * na régua, clique e arraste para medir largura × altura e a distância em
 * pixels. Esc ou botão direito fecha. As cores recentes ficam guardadas.
 */

import { h, clear } from '../lib/dom.js'
import { settingRow, toggle, sectionTitle } from '../lib/settingsUi.js'
import {
  COLOR_FORMATS,
  colorFromBytes,
  formatColor,
  hexToRgb,
  measurement,
  rulerLabel,
  toHex,
} from '../lib/colorTools.js'

const MODULE_NAME = 'Conta-gotas e régua'
const HISTORY_LIMIT = 12
const MAGNIFIER_PIXELS = 6 // raio: mostra 13 × 13 pixels ao redor do cursor
const MAGNIFIER_SIZE = 104
const RULER_HINT = 'Clique e arraste para medir · Esc ou botão direito fecha'

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('imagem inválida'))
    image.src = dataUrl
  })
}

export class ColorPickerModule {
  static id = 'colorpicker'
  static label = 'Conta-gotas e régua'
  static icon = '🎨'
  static description = 'Pega a cor exata de qualquer ponto da tela e mede distâncias em pixels.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.current = null
    this.overlay = null
    this.busy = false
    this.destroyed = true
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.current = null
    this.overlay = null
    this.busy = false

    this.swatchEl = h('div', { class: 'color-swatch' })
    this.valueEl = h('div', { class: 'color-value dim', text: 'Nenhuma cor ainda' })
    this.copyButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Copiar cor',
      hidden: true,
      onclick: () => this.copyCurrent(),
    })
    this.pickButton = h('button', {
      type: 'button',
      class: 'btn primary',
      text: 'Pegar cor da tela',
      onclick: () => this.pick(),
    })
    this.historyEl = h('div', { class: 'color-history' })
    this.clearButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Limpar histórico',
      onclick: () => this.clearHistory(),
    })
    this.rulerButton = h('button', {
      type: 'button',
      class: 'btn primary',
      text: 'Medir na tela',
      onclick: () => this.openRuler(),
    })

    this.section = h('section', { class: 'view', dataset: { view: ColorPickerModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          h('p', { class: 'status', text: 'Conta-gotas e régua sobre uma captura da tela principal; a janela some por um instante ao capturar.' }),
        ),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Conta-gotas de cor' }),
        h('div', { class: 'color-pick-row' }, this.pickButton, this.swatchEl, this.valueEl, this.copyButton),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Cores recentes' }),
        this.historyEl,
        this.clearButton,
      ),
      h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Régua de tela' }),
        h('div', { class: 'color-pick-row' }, this.rulerButton),
        h('p', { class: 'note', text: 'Clique e arraste para medir; Esc ou botão direito fecha. A régua cobre a captura da tela inteira e mostra largura × altura e a distância em linha reta.' }),
      ),
    )

    container.append(this.section)
    this.renderCurrent()
    this.renderHistory()
  }

  unmount() {
    this.destroyed = true
    this.closeOverlay()
    this.section?.remove()
    this.section = null
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    if (previous.format !== cfg.format) this.renderCurrent()
    if (JSON.stringify(previous.history ?? []) !== JSON.stringify(cfg.history ?? [])) this.renderHistory()
  }

  /* ------------------------------------------------------------ desenho */

  renderCurrent() {
    if (!this.swatchEl) return

    if (!this.current) {
      this.swatchEl.style.background = ''
      this.swatchEl.classList.remove('set')
      this.valueEl.textContent = 'Nenhuma cor ainda'
      this.valueEl.classList.add('dim')
      this.copyButton.hidden = true
      return
    }

    this.swatchEl.style.background = toHex(this.current)
    this.swatchEl.classList.add('set')
    this.valueEl.textContent = formatColor(this.current, this.cfg.format)
    this.valueEl.classList.remove('dim')
    this.copyButton.hidden = false
  }

  renderHistory() {
    if (!this.historyEl) return

    clear(this.historyEl)
    const history = (Array.isArray(this.cfg.history) ? this.cfg.history : []).filter((hex) => hexToRgb(hex))
    this.clearButton.hidden = history.length === 0

    if (history.length === 0) {
      this.historyEl.append(h('div', {
        class: 'empty',
        text: 'As cores pegas aparecem aqui para copiar de novo.',
      }))
      return
    }

    for (const hex of history) {
      const color = hexToRgb(hex)
      const label = formatColor(color, this.cfg.format)
      this.historyEl.append(h('button', {
        type: 'button',
        class: 'color-chip',
        title: `Copiar ${label}`,
        onclick: () => {
          this.current = color
          this.ctx.api.writeClipboard(label).catch(() => {})
          this.renderCurrent()
          this.ctx.toast(`Cor copiada: ${label}`)
        },
      },
      h('span', { class: 'color-chip-dot', style: `background: ${hex};` }),
      h('span', { class: 'color-chip-text', text: hex }),
      ))
    }
  }

  copyCurrent() {
    if (!this.current) return
    const text = formatColor(this.current, this.cfg.format)
    this.ctx.api.writeClipboard(text).catch(() => {})
    this.ctx.toast(`Cor copiada: ${text}`)
  }

  clearHistory() {
    this.ctx.updateConfig({ history: [] })
  }

  addHistory(color) {
    const hex = toHex(color)
    const history = (Array.isArray(this.cfg.history) ? this.cfg.history : [])
      .filter((item) => String(item).toUpperCase() !== hex)
    history.unshift(hex)
    this.ctx.updateConfig({ history: history.slice(0, HISTORY_LIMIT) })
  }

  /* ----------------------------------------------------------- conta-gotas */

  async pick() {
    if (this.busy || this.overlay) return

    this.busy = true
    this.pickButton.disabled = true
    this.pickButton.textContent = 'Clique na tela…'

    try {
      const color = await this.openOverlay('pick')
      if (!color || this.destroyed) return

      this.current = color
      const hex = toHex(color)
      this.addHistory(color)
      const text = formatColor(color, this.cfg.format)
      if (this.cfg.copyAuto !== false) this.ctx.api.writeClipboard(text).catch(() => {})
      this.renderCurrent()
      this.renderHistory()
      this.ctx.toast(`Cor copiada: ${hex} · ${text}`)
    } finally {
      this.busy = false
      if (this.pickButton) {
        this.pickButton.disabled = false
        this.pickButton.textContent = 'Pegar cor da tela'
      }
    }
  }

  async openRuler() {
    if (this.busy || this.overlay) return

    this.busy = true
    this.rulerButton.disabled = true
    try {
      await this.openOverlay('ruler')
    } finally {
      this.busy = false
      if (this.rulerButton) this.rulerButton.disabled = false
    }
  }

  async openOverlay(mode) {
    if (this.overlay || this.destroyed) return null

    const capture = await this.ctx.api.captureScreen().catch((error) => ({ error: String(error?.message ?? error) }))
    if (this.destroyed) return null
    if (!capture || capture.error) {
      this.ctx.toast(`Não foi possível capturar a tela: ${capture?.error ?? 'erro'}`, 'error')
      return null
    }

    let image
    try {
      image = await loadImage(capture.dataUrl)
    } catch {
      this.ctx.toast('A captura da tela não pôde ser lida.', 'error')
      return null
    }
    if (this.destroyed) return null

    return new Promise((resolve) => this.runOverlay(mode, image, resolve))
  }

  closeOverlay() {
    this.overlay?.close?.(null)
  }

  runOverlay(mode, image, resolve) {
    const overlay = h('div', { class: 'screen-overlay' })
    const canvas = h('canvas', { class: 'screen-canvas' })
    const hint = h('div', {
      class: 'screen-hint',
      text: mode === 'pick'
        ? 'Clique para pegar a cor · Esc ou botão direito cancela'
        : RULER_HINT,
    })
    const label = h('div', { class: 'screen-label', hidden: true })
    overlay.append(canvas, hint, label)
    document.body.append(overlay)

    const displayW = Math.max(1, Math.round(Math.min(window.innerWidth, image.naturalWidth * (window.innerHeight / image.naturalHeight))))
    const displayH = Math.max(1, Math.round(Math.min(window.innerHeight, image.naturalHeight * (window.innerWidth / image.naturalWidth))))
    canvas.width = displayW
    canvas.height = displayH
    canvas.style.width = `${displayW}px`
    canvas.style.height = `${displayH}px`

    const ctx = canvas.getContext('2d')
    const source = document.createElement('canvas')
    source.width = image.naturalWidth
    source.height = image.naturalHeight
    const sourceCtx = source.getContext('2d')
    sourceCtx.drawImage(image, 0, 0)

    let cursor = null
    let start = null
    let current = null
    let dragging = false
    let settled = false
    let closed = false

    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }

    const pointFromEvent = (event) => {
      const rect = canvas.getBoundingClientRect()
      return [
        Math.min(displayW - 1, Math.max(0, event.clientX - rect.left)),
        Math.min(displayH - 1, Math.max(0, event.clientY - rect.top)),
      ]
    }

    const naturalAt = (point) => [
      Math.min(image.naturalWidth - 1, Math.max(0, Math.floor(point[0] * image.naturalWidth / displayW))),
      Math.min(image.naturalHeight - 1, Math.max(0, Math.floor(point[1] * image.naturalHeight / displayH))),
    ]

    const pixelAt = (point) => {
      const [nx, ny] = naturalAt(point)
      const data = sourceCtx.getImageData(nx, ny, 1, 1).data
      return colorFromBytes(data[0], data[1], data[2])
    }

    const drawCrosshair = (point) => {
      ctx.lineCap = 'butt'
      for (const [width, color] of [[3, 'rgba(0,0,0,0.45)'], [1, 'rgba(255,255,255,0.85)']]) {
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.beginPath()
        ctx.moveTo(point[0] + 0.5, 0)
        ctx.lineTo(point[0] + 0.5, displayH)
        ctx.moveTo(0, point[1] + 0.5)
        ctx.lineTo(displayW, point[1] + 0.5)
        ctx.stroke()
      }
    }

    const drawMagnifier = (point) => {
      const [nx, ny] = naturalAt(point)
      const box = MAGNIFIER_SIZE
      let boxX = point[0] + 18
      if (boxX + box + 8 > displayW) boxX = point[0] - 18 - box
      boxX = Math.max(8, Math.min(boxX, displayW - box - 8))
      let boxY = point[1] + 18
      if (boxY + box + 34 > displayH) boxY = point[1] - 18 - box - 34
      boxY = Math.max(8, Math.min(boxY, displayH - box - 34))

      const cells = MAGNIFIER_PIXELS * 2 + 1
      const cell = box / cells
      const sx = Math.max(0, nx - MAGNIFIER_PIXELS)
      const sy = Math.max(0, ny - MAGNIFIER_PIXELS)
      const ex = Math.min(image.naturalWidth, nx + MAGNIFIER_PIXELS + 1)
      const ey = Math.min(image.naturalHeight, ny + MAGNIFIER_PIXELS + 1)

      ctx.fillStyle = '#000000'
      ctx.fillRect(boxX, boxY, box, box)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(
        source,
        sx, sy, ex - sx, ey - sy,
        boxX + (sx - (nx - MAGNIFIER_PIXELS)) * cell,
        boxY + (sy - (ny - MAGNIFIER_PIXELS)) * cell,
        (ex - sx) * cell,
        (ey - sy) * cell,
      )

      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 2
      ctx.strokeRect(boxX, boxY, box, box)

      // Marca do pixel central na lupa.
      const cx = boxX + (nx - (nx - MAGNIFIER_PIXELS)) * cell
      const cy = boxY + (ny - (ny - MAGNIFIER_PIXELS)) * cell
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'
      ctx.lineWidth = 1
      ctx.strokeRect(cx - 1, cy - 1, cell + 2, cell + 2)

      const color = pixelAt(point)
      const text = `${toHex(color)} · ${formatColor(color, this.cfg.format)}`
      ctx.font = '600 12px "Segoe UI", system-ui, sans-serif'
      const textWidth = ctx.measureText(text).width
      const pillW = Math.min(box + 60, textWidth + 14)
      const pillX = Math.max(4, Math.min(boxX, displayW - pillW - 4))
      ctx.fillStyle = 'rgba(0,0,0,0.82)'
      ctx.fillRect(pillX, boxY + box + 4, pillW, 24)
      ctx.fillStyle = '#ffffff'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, pillX + 7, boxY + box + 17)
    }

    const updateLabel = () => {
      const text = start ? rulerLabel(start, current) : ''
      if (!text || !cursor) {
        label.hidden = true
        return
      }
      label.hidden = false
      label.textContent = text
      label.style.left = `${Math.max(8, Math.min(cursor[0] + 14, window.innerWidth - 240))}px`
      label.style.top = `${Math.max(8, Math.min(cursor[1] + 14, window.innerHeight - 40))}px`
    }

    const redraw = () => {
      ctx.clearRect(0, 0, displayW, displayH)
      ctx.drawImage(image, 0, 0, displayW, displayH)

      if (mode === 'pick') {
        if (cursor) {
          drawCrosshair(cursor)
          drawMagnifier(cursor)
        }
        return
      }

      if (cursor) drawCrosshair(cursor)

      if (start) {
        const x1 = start[0]
        const y1 = start[1]
        const x2 = (current ?? start)[0]
        const y2 = (current ?? start)[1]

        ctx.strokeStyle = 'rgba(255,255,255,0.45)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(x1 + 0.5, y1 + 0.5)
        ctx.lineTo(x2 + 0.5, y1 + 0.5)
        ctx.lineTo(x2 + 0.5, y2 + 0.5)
        ctx.stroke()

        for (const [width, color] of [[4, 'rgba(0,0,0,0.55)'], [2, 'rgba(255,255,255,0.95)']]) {
          ctx.strokeStyle = color
          ctx.lineWidth = width
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo(x2, y2)
          ctx.stroke()
        }

        for (const [px, py] of [[x1, y1], [x2, y2]]) {
          ctx.fillStyle = 'rgba(0,0,0,0.6)'
          ctx.beginPath()
          ctx.arc(px, py, 5, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = 'rgba(255,255,255,0.95)'
          ctx.beginPath()
          ctx.arc(px, py, 3, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    const onMove = (event) => {
      cursor = pointFromEvent(event)
      if (mode === 'ruler' && dragging) {
        current = cursor
        updateLabel()
      }
      redraw()
    }

    const onDown = (event) => {
      if (mode !== 'ruler') return
      if (event.button !== 0) {
        close()
        return
      }
      event.preventDefault()
      cursor = pointFromEvent(event)
      start = cursor
      current = cursor
      dragging = true
      label.hidden = true
      hint.textContent = 'Solte para medir · Esc cancela'
      redraw()
    }

    const onUp = (event) => {
      if (mode !== 'ruler' || !dragging) return
      dragging = false
      cursor = pointFromEvent(event)
      current = cursor
      const { distance } = measurement(start, current)
      if (distance < 3) {
        start = null
        current = null
        label.hidden = true
        hint.textContent = RULER_HINT
      } else {
        updateLabel()
        hint.textContent = 'Clique para medir de novo · Esc ou botão direito fecha'
      }
      redraw()
    }

    const onClick = (event) => {
      if (mode !== 'pick') return
      if (event.button !== 0) return
      const point = pointFromEvent(event)
      finish(pixelAt(point))
      close()
    }

    const onContext = (event) => {
      event.preventDefault()
      close()
    }

    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close()
    }

    function close(value = null) {
      if (closed) return
      closed = true
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('keydown', onKey)
      overlay.remove()
      if (controller.owner.overlay === controller) controller.owner.overlay = null
      finish(value)
    }

    const controller = { owner: this, close }
    this.overlay = controller

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('keydown', onKey)
    canvas.addEventListener('mousedown', onDown)
    canvas.addEventListener('click', onClick)
    overlay.addEventListener('contextmenu', onContext)

    hint.textContent = mode === 'pick'
      ? 'Clique para pegar a cor · Esc ou botão direito cancela'
      : RULER_HINT
    redraw()
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Conta-gotas'))
    const formatSelect = h('select', {
      class: 'setting-text-input',
      style: 'width: 220px;',
      title: 'Formato da cor',
      onchange: (event) => ctx.updateConfig({ format: event.target.value }),
    })
    for (const format of COLOR_FORMATS) formatSelect.append(h('option', { value: format.id, text: format.label }))
    formatSelect.value = COLOR_FORMATS.some((format) => format.id === cfg.format) ? cfg.format : 'hex'

    container.append(settingRow({
      label: 'Formato da cor',
      control: formatSelect,
    }))
    container.append(settingRow({
      label: 'Copiar ao pegar',
      hint: 'A cor vai direto para a área de transferência no formato escolhido.',
      control: toggle({
        checked: cfg.copyAuto !== false,
        onchange: (value) => ctx.updateConfig({ copyAuto: value }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'Ao pegar a cor ou abrir a régua, a janela do app some por um instante para a captura não incluir o próprio app; depois a captura aparece no overlay. As cores recentes ficam guardadas para copiar de novo.',
    }))
  }
}
