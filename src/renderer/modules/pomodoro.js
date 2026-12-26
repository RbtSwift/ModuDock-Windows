/*
 * ModuDock Módulos (Windows) — Pomodoro e cronômetro.
 *
 * Foco, Pausa curta, Pausa longa e cronômetro livre. O tempo na barra lateral
 * aparece enquanto o contador roda; completar um foco soma em "Ciclos hoje"
 * (zerado a cada dia), toca o som do sistema e mostra uma notificação.
 */

import { h } from '../lib/dom.js'
import { dayKey, formatDuration } from '../lib/format.js'
import { settingRow, toggle, numberInput, sectionTitle } from '../lib/settingsUi.js'

const MODES = {
  focus: { label: 'Foco', key: 'focus' },
  short: { label: 'Pausa curta', key: 'shortBreak' },
  long: { label: 'Pausa longa', key: 'longBreak' },
}

const TICK_MS = 250

export class PomodoroModule {
  static id = 'pomodoro'
  static label = 'Pomodoro'
  static icon = '🍅'
  static description = 'Cronômetro de foco com pausas curtas e longas, ciclos do dia e alerta.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.mode = 'focus'
    this.running = false
    this.stopwatch = false
    this.remainingMs = 0
    this.stopwatchMs = 0
    this.deadline = 0
    this.timer = 0
    this.destroyed = true
    this.section = null
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.mode = 'focus'
    this.running = false
    this.stopwatch = false
    this.remainingMs = this.modeMs('focus')

    this.modeButtons = new Map()

    const modeRow = h('div', { class: 'mode-row' })
    for (const [mode, info] of Object.entries(MODES)) {
      const button = h('button', {
        type: 'button',
        class: 'mode-btn',
        text: info.label,
        onclick: () => this.selectMode(mode),
      })
      this.modeButtons.set(mode, button)
      modeRow.append(button)
    }
    const stopwatchButton = h('button', {
      type: 'button',
      class: 'mode-btn',
      text: 'Cronômetro',
      onclick: () => this.selectStopwatch(),
    })
    this.modeButtons.set('stopwatch', stopwatchButton)
    modeRow.append(stopwatchButton)

    this.timeEl = h('div', { class: 'pomodoro-time', text: formatDuration(0) })
    this.cyclesEl = h('div', { class: 'pomodoro-cycles', text: 'Ciclos hoje: 0' })
    this.startButton = h('button', {
      type: 'button',
      class: 'btn primary',
      text: 'Iniciar',
      onclick: () => this.toggle(),
    })
    this.resetButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Resetar',
      onclick: () => this.reset(),
    })

    this.section = h('section', { class: 'view', dataset: { view: PomodoroModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: 'Pomodoro' }),
          h('p', { class: 'status', text: 'Concentre-se em uma tarefa por vez; a pausa vem depois.' }),
        ),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'pomodoro' },
          modeRow,
          this.timeEl,
          this.cyclesEl,
          h('div', { class: 'timer-controls' }, this.startButton, this.resetButton),
        ),
      ),
    )

    container.append(this.section)
    this.reset()
  }

  unmount() {
    this.destroyed = true
    this.running = false
    this.stopTicking()
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
  }

  onShow() {
    this.update()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg

    const durationsChanged =
      previous.focus !== cfg.focus ||
      previous.shortBreak !== cfg.shortBreak ||
      previous.longBreak !== cfg.longBreak

    if (durationsChanged && !this.running && !this.stopwatch)
      this.remainingMs = this.modeMs(this.mode)

    this.update()
  }

  /* -------------------------------------------------------------- estado */

  cyclesToday() {
    const today = dayKey()
    if (this.cfg.cyclesDate !== today) return 0
    return Number(this.cfg.cycles) || 0
  }

  durationSeconds(mode) {
    const key = MODES[mode]?.key ?? 'focus'
    const value = Number(this.cfg[key])
    return Math.min(180, Math.max(1, Number.isFinite(value) ? value : 25)) * 60
  }

  modeMs(mode) {
    return this.durationSeconds(mode) * 1000
  }

  secondsLeft() {
    let ms
    if (this.stopwatch) {
      ms = this.running ? Math.max(0, this.deadline - Date.now()) : this.stopwatchMs
    } else {
      ms = this.running ? Math.max(0, this.deadline - Date.now()) : this.remainingMs
    }
    return Math.max(0, ms) / 1000
  }

  selectMode(mode) {
    this.stopwatch = false
    this.mode = mode
    this.reset()
  }

  selectStopwatch() {
    this.stopwatch = true
    this.running = false
    this.stopwatchMs = 0
    this.stopTicking()
    this.update()
  }

  reset() {
    this.running = false
    this.stopTicking()
    if (this.stopwatch) {
      this.stopwatchMs = 0
    } else {
      this.remainingMs = this.modeMs(this.mode)
    }
    this.update()
  }

  toggle() {
    if (this.running) {
      this.pause()
      return
    }

    this.running = true
    this.deadline = Date.now() + (this.stopwatch ? this.stopwatchMs : this.remainingMs)
    this.startTicking()
    this.update()
  }

  pause() {
    this.running = false
    this.stopTicking()
    const left = Math.max(0, this.deadline - Date.now())
    if (this.stopwatch) this.stopwatchMs = left
    else this.remainingMs = left
    this.update()
  }

  startTicking() {
    this.stopTicking()
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  stopTicking() {
    clearInterval(this.timer)
    this.timer = 0
  }

  tick() {
    if (this.destroyed) return

    const left = this.deadline - Date.now()
    if (left > 0) {
      this.update()
      return
    }

    if (this.stopwatch) {
      this.stopwatchMs = 0
      this.running = false
      this.stopTicking()
      this.update()
      return
    }

    this.complete()
  }

  complete() {
    this.running = false
    this.stopTicking()

    if (this.mode === 'focus') this.addCycle()

    if (this.cfg.playSound !== false) this.ctx.api.beep()

    this.ctx.notify(
      'ModuDock',
      this.mode === 'focus' ? 'Foco concluído. Hora da pausa!' : 'Pausa concluída. Bora focar!',
    )

    this.remainingMs = this.modeMs(this.mode)
    this.update()
  }

  addCycle() {
    const today = dayKey()
    const next = this.cyclesToday() + 1
    this.cfg = { ...this.cfg, cycles: next, cyclesDate: today }
    this.ctx.updateConfig({ cycles: next, cyclesDate: today })
  }

  update() {
    if (!this.timeEl) return

    const seconds = this.secondsLeft()
    const text = formatDuration(seconds)

    this.timeEl.textContent = text
    this.cyclesEl.textContent = `Ciclos hoje: ${this.cyclesToday()}`
    this.startButton.textContent = this.running ? 'Pausar' : 'Iniciar'
    this.section?.classList.toggle('pomodoro-running', this.running)

    for (const [mode, button] of this.modeButtons) {
      const active = mode === 'stopwatch' ? this.stopwatch : !this.stopwatch && mode === this.mode
      button.classList.toggle('active', active)
    }

    this.ctx.setBadge(this.running ? text : '')
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Durações'))
    for (const [mode, info] of Object.entries(MODES)) {
      container.append(settingRow({
        label: `${info.label} (minutos)`,
        control: numberInput({
          value: Number(cfg[info.key]) || 1,
          min: 1,
          max: 180,
          onchange: (value) => ctx.updateConfig({ [info.key]: value }),
        }),
      }))
    }

    container.append(sectionTitle('Alerta'))
    container.append(settingRow({
      label: 'Tocar som ao terminar',
      hint: 'Usa o som do sistema e mostra uma notificação.',
      control: toggle({
        checked: cfg.playSound !== false,
        onchange: (value) => ctx.updateConfig({ playSound: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Ciclos de hoje',
      hint: 'O contador zera sozinho a cada dia.',
      control: h('button', {
        type: 'button',
        class: 'btn',
        text: 'Zerar ciclos',
        onclick: () => ctx.updateConfig({ cycles: 0, cyclesDate: dayKey() }),
      }),
    }))
  }
}
