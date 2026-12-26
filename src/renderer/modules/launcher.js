/*
 * ModuDock Módulos (Windows) — Lançador de Comandos.
 *
 * Favoritos no formato `Nome | comando | 1` (o 1 abre o comando numa janela de
 * terminal), com busca, execução por clique/Enter, edição e remoção. A
 * execução fica no processo principal (cmd.exe no Windows), sem travar a
 * janela; nada roda sem um clique.
 */

import { h, clear } from '../lib/dom.js'
import { settingRow, numberInput, sectionTitle } from '../lib/settingsUi.js'
import {
  filterCommands,
  parseFavorites,
  serializeEntry,
} from '../lib/launcherStore.js'

const MODULE_NAME = 'Lançador de comandos'

export class LauncherModule {
  static id = 'launcher'
  static label = 'Lançador de comandos'
  static icon = '💻'
  static description = 'Comandos e scripts favoritos com busca, execução por clique, edição e remoção.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.query = ''
    this.editing = -1
    this.terminal = false
    this.destroyed = true
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.query = ''
    this.editing = -1
    this.terminal = false

    this.statusEl = h('p', { class: 'status' })
    this.searchInput = h('input', {
      type: 'search',
      class: 'grow',
      placeholder: 'Filtrar comandos…',
      'aria-label': 'Filtrar comandos',
      oninput: (event) => {
        this.query = event.target.value
        this.renderList()
      },
    })
    this.listEl = h('div', { class: 'launcher-list' })
    this.footerEl = h('p', { class: 'launcher-footer' })

    this.nameInput = h('input', {
      type: 'text',
      placeholder: 'Nome do comando',
      'aria-label': 'Nome do comando',
    })
    this.commandInput = h('input', {
      type: 'text',
      placeholder: 'Comando (ex.: ping 8.8.8.8 -t)',
      'aria-label': 'Comando',
      onkeydown: (event) => {
        if (event.key === 'Enter') this.save()
      },
    })
    this.terminalButton = h('button', {
      type: 'button',
      class: 'btn',
      title: 'Abrir numa janela do terminal',
      onclick: () => this.toggleTerminal(),
    })
    this.saveButton = h('button', {
      type: 'button',
      class: 'btn primary',
      text: 'Adicionar',
      onclick: () => this.save(),
    })
    this.cancelButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Cancelar',
      hidden: true,
      onclick: () => this.clearForm(),
    })

    this.section = h('section', { class: 'view', dataset: { view: LauncherModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'toolbar' }, this.searchInput),
        this.listEl,
        this.footerEl,
      ),
      h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Adicionar ou editar favorito' }),
        h('div', { class: 'launcher-form' },
          this.nameInput,
          h('div', { class: 'add-row' },
            this.commandInput,
            h('button', {
              type: 'button',
              class: 'btn',
              text: 'Colar',
              title: 'Colar comando da área de transferência',
              onclick: () => this.paste(),
            }),
          ),
          h('div', { class: 'launcher-actions' },
            this.terminalButton,
            this.saveButton,
            this.cancelButton,
          ),
        ),
        h('p', {
          class: 'note',
          text: 'No Windows, o comando roda pelo cmd.exe (pipes, redirecionamentos e variáveis funcionam). "Terminal: sim" abre numa janela do Prompt que fica aberta.',
        }),
      ),
    )

    container.append(this.section)
    this.updateTerminalButton()
    this.renderList()
  }

  unmount() {
    this.destroyed = true
    this.section?.remove()
    this.section = null
    this.listEl = null
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    const commandsChanged =
      JSON.stringify(previous.commands ?? []) !== JSON.stringify(cfg.commands ?? [])
    if (!commandsChanged && previous.maxItems === cfg.maxItems) return

    if (this.editing >= 0 && this.editing >= this.favorites().length) this.clearForm()
    this.renderList()
  }

  /* -------------------------------------------------------------- estado */

  favorites() {
    return parseFavorites(this.cfg.commands ?? [])
  }

  updateTerminalButton() {
    if (!this.terminalButton) return
    this.terminalButton.textContent = `Terminal: ${this.terminal ? 'sim' : 'não'}`
    this.terminalButton.classList.toggle('primary', this.terminal)
  }

  toggleTerminal() {
    this.terminal = !this.terminal
    this.updateTerminalButton()
  }

  clearForm() {
    this.editing = -1
    this.terminal = false
    if (this.nameInput) this.nameInput.value = ''
    if (this.commandInput) this.commandInput.value = ''
    this.updateTerminalButton()
    if (this.saveButton) this.saveButton.textContent = 'Adicionar'
    if (this.cancelButton) this.cancelButton.hidden = true
  }

  async paste() {
    const text = String((await this.ctx.api.readClipboard().catch(() => '')) ?? '').trim()
    if (text) this.commandInput.value = text
  }

  save() {
    const name = this.nameInput.value.trim()
    const command = this.commandInput.value.trim()

    if (!name || !command) {
      this.footerEl.textContent = 'Preencha o nome e o comando.'
      this.ctx.toast('Preencha o nome e o comando.', 'error')
      return
    }

    const entries = this.favorites()
    const entry = { name, command, terminal: this.terminal }

    if (this.editing >= 0 && this.editing < entries.length) entries[this.editing] = entry
    else entries.push(entry)

    this.ctx.updateConfig({ commands: entries.map(serializeEntry) })
    this.clearForm()
    this.renderList()
  }

  edit(index) {
    const entry = this.favorites()[index]
    if (!entry) return

    this.editing = index
    this.nameInput.value = entry.name
    this.commandInput.value = entry.command
    this.terminal = entry.terminal
    this.updateTerminalButton()
    this.saveButton.textContent = 'Salvar'
    this.cancelButton.hidden = false
    this.nameInput.focus()
  }

  remove(index) {
    const entries = this.favorites()
    if (index < 0 || index >= entries.length) return

    const [removed] = entries.splice(index, 1)
    this.ctx.updateConfig({ commands: entries.map(serializeEntry) })
    if (this.editing === index) this.clearForm()
    else if (this.editing > index) this.editing--

    this.ctx.toast(`"${removed.name}" removido.`)
    this.renderList()
  }

  /* ------------------------------------------------------------- desenho */

  renderList() {
    if (!this.listEl) return

    const all = this.favorites()
    const visible = filterCommands(all, this.query, this.cfg.maxItems)

    this.statusEl.textContent = all.length > 0
      ? `${all.length} favorito${all.length === 1 ? '' : 's'}`
      : 'Nenhum favorito ainda.'

    clear(this.listEl)

    if (visible.length === 0) {
      this.listEl.append(h('div', {
        class: 'empty',
        text: all.length > 0
          ? 'Nenhum comando com esse filtro.'
          : 'Nenhum favorito ainda — adicione um abaixo.',
      }))
    } else {
      all.forEach((entry, index) => {
        if (visible.includes(entry)) this.listEl.append(this.row(entry, index))
      })
    }

    this.footerEl.textContent = all.length > 0
      ? `${all.length} favorito${all.length === 1 ? '' : 's'} · clique no nome para executar`
      : 'Os favoritos ficam neste módulo; nada é executado sem você clicar.'
  }

  row(entry, index) {
    const run = () => this.run(entry)
    const stop = (handler) => (event) => {
      event.stopPropagation()
      handler()
    }

    return h('div', {
      class: 'launcher-row',
      role: 'button',
      tabIndex: 0,
      title: 'Executar comando',
      onclick: run,
      onkeydown: (event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          run()
        }
      },
    },
    h('div', { class: 'launcher-text' },
      h('div', { class: 'launcher-name', text: entry.name }),
      h('div', {
        class: 'launcher-cmd',
        text: entry.terminal ? `${entry.command} · terminal` : entry.command,
      }),
    ),
    h('button', {
      type: 'button',
      class: 'btn',
      text: 'Executar',
      onclick: stop(run),
    }),
    h('button', {
      type: 'button',
      class: 'btn',
      text: 'Editar',
      onclick: stop(() => this.edit(index)),
    }),
    h('button', {
      type: 'button',
      class: 'btn',
      text: 'Remover',
      onclick: stop(() => this.remove(index)),
    }))
  }

  /* ------------------------------------------------------------ execução */

  async run(entry) {
    const result = await this.ctx.api.runCommand({
      command: entry.command,
      terminal: entry.terminal === true,
    }).catch((error) => ({ ok: false, error: String(error?.message ?? error) }))

    if (result?.ok) {
      this.ctx.toast(`Comando iniciado: ${entry.name}`)
    } else {
      this.ctx.toast(`Não foi possível executar ${entry.name}: ${result?.error ?? 'erro'}`, 'error')
    }
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()
    const count = parseFavorites(cfg.commands ?? []).length

    container.append(sectionTitle('Favoritos'))
    container.append(settingRow({
      label: 'Comandos listados',
      hint: 'Quantos favoritos aparecem na página antes de filtrar.',
      control: numberInput({
        value: Number(cfg.maxItems) || 12,
        min: 3,
        max: 40,
        onchange: (value) => ctx.updateConfig({ maxItems: value }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: `${count} favorito(s) salvos. Adicione, edite e remova na página do módulo. Cada favorito fica na configuração como "Nome | comando | 1" — o 1 abre o comando numa janela de terminal.`,
    }))
  }
}
