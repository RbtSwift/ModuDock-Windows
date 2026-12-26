/*
 * ModuDock Módulos (Windows) — aplicativo do renderer.
 *
 * Uma barra lateral com os módulos ligados (e o contador de cada um), a área
 * do módulo escolhido e a tela de Configurações. Os módulos ligados ficam
 * vivos enquanto a janela abre: o Pomodoro continua contando e o Leitor RSS
 * continua atualizando mesmo quando outra tela está à vista.
 */

import { h, clear } from './lib/dom.js'
import { settingRow, toggle } from './lib/settingsUi.js'
import { FreeGamesModule } from './modules/freeGames.js'
import { RssModule } from './modules/rss.js'
import { PomodoroModule } from './modules/pomodoro.js'
import { WeatherModule } from './modules/weather.js'
import { FinanceModule } from './modules/finance.js'
import { LiveModule } from './modules/live.js'
import { AiModule } from './modules/ai.js'
import { QrModule } from './modules/qr.js'
import { LauncherModule } from './modules/launcher.js'
import { ClipboardModule } from './modules/clipboard.js'
import { EmojiModule } from './modules/emoji.js'
import { ColorPickerModule } from './modules/colorpicker.js'
import { MusicModule } from './modules/music.js'
import { TaskManagerModule } from './modules/taskmanager.js'
import { NetMonModule } from './modules/netmon.js'

const MODULE_CLASSES = [
  FreeGamesModule,
  RssModule,
  PomodoroModule,
  WeatherModule,
  FinanceModule,
  LiveModule,
  AiModule,
  QrModule,
  LauncherModule,
  ClipboardModule,
  EmojiModule,
  ColorPickerModule,
  MusicModule,
  TaskManagerModule,
  NetMonModule,
]
const APP_TITLE = 'ModuDock Módulos'

class App {
  constructor(api) {
    this.api = api
    this.config = null
    this.info = { version: '', platform: '' }
    this.instances = new Map()
    this.navItems = new Map()
    this.currentView = ''

    this.navEl = document.getElementById('nav')
    this.viewsEl = document.getElementById('views')
    this.settingsView = document.getElementById('settings-view')
    this.settingsButton = document.getElementById('settings-button')
    this.toastsEl = document.getElementById('toasts')
  }

  async init() {
    this.config = await this.api.getConfig()
    this.info = await this.api.appInfo().catch(() => ({ version: '', platform: '' }))

    this.api.onConfigChanged((config) => this.applyConfig(config))
    this.settingsButton.addEventListener('click', () => this.show('settings'))

    for (const ModuleClass of MODULE_CLASSES) this.createNavItem(ModuleClass)

    this.syncModules()
    const first = MODULE_CLASSES.find((ModuleClass) => this.isEnabled(ModuleClass.id))
    this.show(first?.id ?? 'settings')

    // Usado pela captura de verificação (MODUDOCK_SMOKE_VIEW).
    window.__modudockShow = (view) => this.show(view)
  }

  /* ------------------------------------------------------------- estado */

  moduleConfig(id) {
    return this.config.modules?.[id] ?? {}
  }

  isEnabled(id) {
    return this.moduleConfig(id).enabled !== false
  }

  makeContext(ModuleClass) {
    const id = ModuleClass.id
    return {
      api: this.api,
      getConfig: () => this.moduleConfig(id),
      updateConfig: (patch) => this.updateModuleConfig(id, patch),
      notify: (title, body) => this.api.notify(title, body),
      toast: (message, kind) => this.toast(message, kind),
      setBadge: (text) => this.setBadge(id, text),
    }
  }

  applyConfig(config) {
    const before = JSON.stringify(this.config)
    const after = JSON.stringify(config)
    this.config = config
    if (before === after) return

    this.syncModules()
    for (const [id, entry] of this.instances)
      entry.module.onConfigChange?.(this.moduleConfig(id))

    if (this.currentView !== 'settings' &&
        MODULE_CLASSES.some((ModuleClass) => ModuleClass.id === this.currentView) &&
        !this.instances.has(this.currentView)) {
      const first = MODULE_CLASSES.find((ModuleClass) => this.instances.has(ModuleClass.id))
      this.show(first?.id ?? 'settings')
    }
  }

  async updateModuleConfig(id, patch) {
    const optimistic = {
      ...this.config,
      modules: {
        ...this.config.modules,
        [id]: { ...this.moduleConfig(id), ...patch },
      },
    }
    this.applyConfig(optimistic)

    try {
      const saved = await this.api.updateConfig(id, patch)
      this.applyConfig(saved)
    } catch (error) {
      console.error(`ModuDock: falha ao salvar a configuração de ${id} — ${error}`)
      this.toast('Não foi possível salvar a configuração.', 'error')
      try {
        this.applyConfig(await this.api.getConfig())
      } catch {
        /* mantém o que está na tela */
      }
    }

    return this.moduleConfig(id)
  }

  async updateWindowConfig(patch) {
    this.config = { ...this.config, window: { ...(this.config.window ?? {}), ...patch } }
    try {
      await this.api.updateConfig('window', patch)
    } catch (error) {
      this.toast('Não foi possível salvar a configuração.', 'error')
    }
  }

  /* ---------------------------------------------------------- navegação */

  createNavItem(ModuleClass) {
    const badge = h('span', { class: 'nav-badge' })
    const button = h('button', {
      type: 'button',
      class: 'nav-item',
      dataset: { view: ModuleClass.id },
      hidden: true,
      onclick: () => this.show(ModuleClass.id),
    },
    h('span', { class: 'nav-emoji', 'aria-hidden': 'true', text: ModuleClass.icon }),
    h('span', { class: 'nav-label', text: ModuleClass.label }),
    badge,
    )

    this.navEl.append(button)
    this.navItems.set(ModuleClass.id, { button, badge })
  }

  syncModules() {
    for (const ModuleClass of MODULE_CLASSES) {
      const id = ModuleClass.id
      const enabled = this.isEnabled(id)
      const nav = this.navItems.get(id)
      let entry = this.instances.get(id)

      if (enabled && !entry) {
        const module = new ModuleClass(this.makeContext(ModuleClass))
        module.mount(this.viewsEl)
        if (module.section) module.section.hidden = id !== this.currentView
        entry = { module }
        this.instances.set(id, entry)
      } else if (!enabled && entry) {
        entry.module.unmount?.()
        this.instances.delete(id)
        this.setBadge(id, '')
      }

      if (nav) nav.button.hidden = !enabled
    }
  }

  show(viewId) {
    if (viewId === 'settings') {
      for (const entry of this.instances.values())
        if (entry.module.section) entry.module.section.hidden = true
      this.viewsEl.hidden = true
      this.settingsView.hidden = false
      this.renderSettings()
      this.currentView = 'settings'
      this.settingsButton.classList.add('active')
      for (const nav of this.navItems.values()) nav.button.classList.remove('active')
      this.settingsView.scrollTop = 0
      return
    }

    const entry = this.instances.get(viewId)
    if (!entry) {
      const first = MODULE_CLASSES.find((ModuleClass) => this.instances.has(ModuleClass.id))
      if (first?.id !== viewId) this.show(first?.id ?? 'settings')
      return
    }

    for (const [id, other] of this.instances)
      if (other.module.section) other.module.section.hidden = id !== viewId

    this.viewsEl.hidden = false
    this.settingsView.hidden = true
    this.settingsButton.classList.remove('active')
    for (const [id, nav] of this.navItems)
      nav.button.classList.toggle('active', id === viewId)

    this.currentView = viewId
    this.settingsView.scrollTop = 0
    if (entry.module.section) entry.module.section.scrollTop = 0
    entry.module.onShow?.()
  }

  /* ------------------------------------------------------------ badges */

  setBadge(id, text) {
    const nav = this.navItems.get(id)
    if (!nav) return
    nav.badge.textContent = text || ''
    this.updateTrayTooltip()
  }

  updateTrayTooltip() {
    let total = 0
    for (const nav of this.navItems.values()) {
      const match = /^(\d+)\+?$/.exec(nav.badge.textContent || '')
      if (match) total += Number(match[1])
    }
    this.api.setTrayTooltip(total > 0 ? `${APP_TITLE} — ${total} aviso(s)` : APP_TITLE)
  }

  /* ---------------------------------------------------------- toasts */

  toast(message, kind = 'info') {
    const node = h('div', { class: `toast${kind === 'error' ? ' error' : ''}`, text: message })
    this.toastsEl.append(node)
    while (this.toastsEl.children.length > 3) this.toastsEl.firstElementChild.remove()
    setTimeout(() => node.remove(), 3800)
  }

  /* ------------------------------------------------------- configurações */

  renderSettings() {
    clear(this.settingsView)
    this.settingsView.classList.add('settings-view')

    this.settingsView.append(h('header', { class: 'view-head' },
      h('div', {},
        h('h1', { text: 'Configurações' }),
        h('p', { class: 'status', text: 'Ligue ou desligue módulos e ajuste cada um.' }),
      ),
    ))

    const list = h('div', { style: 'display: flex; flex-direction: column; gap: 14px;' })

    for (const ModuleClass of MODULE_CLASSES) {
      const cfg = this.moduleConfig(ModuleClass.id)
      const body = h('div', { class: 'module-settings-body' })

      const section = h('section', { class: 'card module-settings' },
        h('div', { class: 'module-settings-head' },
          h('div', { class: 'module-settings-title' },
            h('span', { class: 'module-emoji', 'aria-hidden': 'true', text: ModuleClass.icon }),
            h('div', {},
              h('strong', { text: ModuleClass.label }),
              ModuleClass.description
                ? h('div', { class: 'setting-hint', text: ModuleClass.description })
                : null,
            ),
          ),
          toggle({
            checked: cfg.enabled !== false,
            title: 'Ativar módulo',
            onchange: (value) => this.updateModuleConfig(ModuleClass.id, { enabled: value }),
          }),
        ),
        body,
      )

      ModuleClass.renderSettings?.(body, this.makeContext(ModuleClass))
      list.append(section)
    }

    const aboutText = this.info.version
      ? `ModuDock Módulos v${this.info.version} — os Módulos Extras do ModuDock para Windows 10/11, sem o Connect.`
      : 'ModuDock Módulos — os Módulos Extras do ModuDock para Windows 10/11, sem o Connect.'

    list.append(h('section', { class: 'card module-settings' },
      h('div', { class: 'module-settings-head' },
        h('div', { class: 'module-settings-title' },
          h('span', { class: 'module-emoji', 'aria-hidden': 'true', text: '🖥️' }),
          h('div', {},
            h('strong', { text: 'Aplicativo' }),
            h('div', { class: 'setting-hint', text: 'Como a janela e a bandeja se comportam.' }),
          ),
        ),
      ),
      h('div', { class: 'module-settings-body' },
        settingRow({
          label: 'Fechar a janela para a bandeja',
          hint: 'O app continua rodando em segundo plano; use "Sair" no menu da bandeja para encerrar.',
          control: toggle({
            checked: this.config.window?.closeToTray !== false,
            onchange: (value) => this.updateWindowConfig({ closeToTray: value }),
          }),
        }),
        h('p', { class: 'note', text: aboutText }),
      ),
    ))

    const content = h('div', { style: 'display: flex; flex-direction: column; gap: 14px;' }, list)
    this.settingsView.append(content)
  }
}

const api = window.modudock

if (!api) {
  document.body.textContent = 'Abra o ModuDock Módulos pelo app (npm start).'
} else {
  const app = new App(api)
  app.init().catch((error) => {
    console.error(`ModuDock: falha ao iniciar — ${error}`)
    document.body.textContent = `Falha ao iniciar: ${error?.message ?? error}`
  })
}
