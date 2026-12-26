/*
 * ModuDock Módulos (Windows) — Gerenciador de Tarefas.
 *
 * Resumo de CPU, memória e swap no topo, e uma lista dos processos que mais
 * consomem, com busca, ordenação (CPU, Memória, Nome) e botão Encerrar. Os
 * números vêm do processo principal (system:stats): Get-Process/Win32 no
 * Windows e /proc no Linux. A porcentagem de CPU vai para a barra lateral.
 */

import { h, clear } from '../lib/dom.js'
import { formatError } from '../lib/http.js'
import { settingRow, toggle, numberInput, sectionTitle } from '../lib/settingsUi.js'
import { formatMemory, formatPercent } from '../lib/netFormat.js'

const MODULE_NAME = 'Gerenciador de tarefas'
const SORTS = [
  { id: 'cpu', label: 'CPU' },
  { id: 'memory', label: 'Memória' },
  { id: 'name', label: 'Nome' },
]
const QUERY_LIMIT = 40

export class TaskManagerModule {
  static id = 'taskmanager'
  static label = 'Gerenciador de tarefas'
  static icon = '📊'
  static description = 'CPU, memória e swap no resumo, com a lista dos processos que mais consomem e botão de encerrar.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.destroyed = true
    this.timer = 0
    this.busy = false
    this.stats = null
    this.sort = 'cpu'
    this.query = ''
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.stats = null
    this.sort = 'cpu'
    this.query = ''
    this.sortButtons = new Map()

    this.statusEl = h('p', { class: 'status', text: 'Lendo o sistema…' })

    this.cpuValue = h('div', { class: 'tm-value', text: '—' })
    this.cpuSub = h('div', { class: 'tm-sub', text: '' })
    this.memValue = h('div', { class: 'tm-value', text: '—' })
    this.memSub = h('div', { class: 'tm-sub', text: '' })
    this.swapValue = h('div', { class: 'tm-value', text: '—' })
    this.swapSub = h('div', { class: 'tm-sub', text: '' })

    this.searchInput = h('input', {
      type: 'search',
      class: 'grow',
      placeholder: 'Filtrar processos…',
      'aria-label': 'Filtrar processos',
      oninput: (event) => {
        this.query = event.target.value
        this.renderList()
      },
    })

    const sortBox = h('div', { class: 'tm-sorts' })
    for (const sort of SORTS) {
      const button = h('button', {
        type: 'button',
        class: 'btn tm-sort',
        text: sort.label,
        onclick: () => {
          this.sort = sort.id
          this.updateSortButtons()
          this.renderList()
        },
      })
      this.sortButtons.set(sort.id, button)
      sortBox.append(button)
    }

    this.listEl = h('div', { class: 'tm-list' })
    this.footerEl = h('p', { class: 'note tm-footer', text: '' })

    this.section = h('section', { class: 'view', dataset: { view: TaskManagerModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
      ),
      h('div', { class: 'tm-summary' },
        h('div', { class: 'card tm-card' },
          h('div', { class: 'tm-label', text: 'Processador' }),
          this.cpuValue,
          this.cpuSub,
        ),
        h('div', { class: 'card tm-card' },
          h('div', { class: 'tm-label', text: 'Memória' }),
          this.memValue,
          this.memSub,
        ),
        h('div', { class: 'card tm-card' },
          h('div', { class: 'tm-label', text: 'Swap' }),
          this.swapValue,
          this.swapSub,
        ),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'toolbar tm-toolbar' }, this.searchInput, sortBox),
        this.listEl,
        this.footerEl,
      ),
    )

    container.append(this.section)
    this.render()
    this.refresh()
    this.startTimer()
  }

  unmount() {
    this.destroyed = true
    clearInterval(this.timer)
    this.timer = 0
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
  }

  onShow() {
    this.refresh()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    if (previous.intervalSeconds !== cfg.intervalSeconds) this.startTimer()
    if (previous.processCount !== cfg.processCount) this.renderList()
    if (previous.showBadge !== cfg.showBadge) this.updateBadge()
  }

  startTimer() {
    clearInterval(this.timer)
    const seconds = Math.min(10, Math.max(1, Number(this.cfg.intervalSeconds) || 2))
    this.timer = setInterval(() => this.refresh(), seconds * 1000)
  }

  /* ---------------------------------------------------------------- dados */

  async refresh() {
    if (this.busy || this.destroyed) return
    this.busy = true
    try {
      const stats = await this.ctx.api.systemStats()
      if (this.destroyed || !stats) return
      this.stats = stats
      if (this.statusEl) this.statusEl.textContent = 'Visão geral e processos que mais consomem.'
      this.render()
    } catch (error) {
      if (!this.destroyed && this.statusEl) {
        this.statusEl.textContent = `Não foi possível ler o sistema: ${formatError(error)}`
      }
    } finally {
      this.busy = false
    }
  }

  async kill(process) {
    const result = await this.ctx.api.killProcess(process.pid).catch((error) => ({
      ok: false,
      error: formatError(error),
    }))
    if (result?.ok) {
      this.ctx.toast(`Processo encerrado: ${process.name} (${process.pid}).`)
      setTimeout(() => this.refresh(), 400)
    } else {
      this.ctx.toast(result?.error || 'Não foi possível encerrar o processo.', 'error')
    }
  }

  /* ------------------------------------------------------------- desenho */

  render() {
    if (!this.listEl) return
    const stats = this.stats
    if (!stats) {
      this.updateSortButtons()
      this.renderList()
      return
    }

    const memory = stats.memory ?? { total: 0, available: 0, swapTotal: 0, swapFree: 0 }
    const usedMem = Math.max(0, memory.total - memory.available)
    const memFraction = memory.total > 0 ? usedMem / memory.total : 0

    this.cpuValue.textContent = formatPercent(stats.cpu)
    this.cpuSub.textContent = `${stats.cores ?? 0} núcleos`

    if (memory.total > 0) {
      this.memValue.textContent = formatPercent(memFraction)
      this.memSub.textContent = `${formatMemory(usedMem)} de ${formatMemory(memory.total)}`
    } else {
      this.memValue.textContent = '—'
      this.memSub.textContent = 'Indisponível'
    }

    if (memory.swapTotal > 0) {
      const usedSwap = Math.max(0, memory.swapTotal - memory.swapFree)
      this.swapValue.textContent = formatPercent(usedSwap / memory.swapTotal)
      this.swapSub.textContent = `${formatMemory(usedSwap)} de ${formatMemory(memory.swapTotal)}`
    } else {
      this.swapValue.textContent = '—'
      this.swapSub.textContent = 'Sem swap'
    }

    this.updateBadge()
    this.updateSortButtons()
    this.renderList()
  }

  updateBadge() {
    const show = this.cfg.showBadge !== false && this.stats
    this.ctx.setBadge(show ? formatPercent(this.stats.cpu) : '')
  }

  updateSortButtons() {
    for (const [id, button] of this.sortButtons) button.classList.toggle('active', id === this.sort)
  }

  visibleProcesses() {
    const list = Array.isArray(this.stats?.processes) ? this.stats.processes : []
    const query = this.query.trim().toLowerCase()

    const matching = query
      ? list.filter((process) =>
        String(process.name ?? '').toLowerCase().includes(query) ||
        String(process.pid) === query)
      : list

    const sorted = [...matching].sort((a, b) => {
      if (this.sort === 'memory') return (b.memory ?? 0) - (a.memory ?? 0)
      if (this.sort === 'name') return String(a.name ?? '').localeCompare(String(b.name ?? ''))
      return (b.cpu ?? 0) - (a.cpu ?? 0)
    })

    const limit = query
      ? QUERY_LIMIT
      : Math.min(30, Math.max(3, Number(this.cfg.processCount) || 10))
    return sorted.slice(0, limit)
  }

  renderList() {
    if (!this.listEl) return
    clear(this.listEl)

    const processes = this.visibleProcesses()
    const count = Array.isArray(this.stats?.processes) ? this.stats.processes.length : 0
    const now = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    if (this.footerEl) {
      this.footerEl.textContent = this.stats
        ? `Atualizado às ${now} · ${processes.length} de ${count} processo${count === 1 ? '' : 's'}`
        : ''
    }

    if (!this.stats) {
      this.listEl.append(h('div', { class: 'empty', text: 'Lendo os processos…' }))
      return
    }

    if (processes.length === 0) {
      this.listEl.append(h('div', {
        class: 'empty',
        text: this.query ? 'Nenhum processo com esse filtro.' : 'Nenhum processo lido.',
      }))
      return
    }

    const selfPid = this.stats.selfPid
    for (const process of processes) {
      const cpu = Number(process.cpu) || 0
      const name = String(process.name ?? process.pid)

      const row = h('div', { class: 'tm-row' },
        h('div', { class: 'tm-name', text: name, title: name }),
        h('div', { class: 'tm-pid', text: String(process.pid) }),
        h('div', { class: `tm-cpu${cpu < 0.1 ? ' dim' : ''}`, text: cpu >= 0.1 ? `${Math.round(cpu)}%` : '—' }),
        h('div', { class: 'tm-mem', text: formatMemory((Number(process.memory) || 0) / 1024) }),
      )

      if (process.pid !== selfPid) {
        row.append(h('button', {
          type: 'button',
          class: 'btn tm-kill',
          text: 'Encerrar',
          title: `Encerrar ${name} (${process.pid})`,
          onclick: () => this.kill(process),
        }))
      } else {
        row.append(h('span', { class: 'tm-self', text: 'este app' }))
      }

      this.listEl.append(row)
    }
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Gerenciador de tarefas'))
    container.append(settingRow({
      label: 'Atualizar a cada (segundos)',
      hint: 'Entre 1 e 10 segundos.',
      control: numberInput({
        value: Math.min(10, Math.max(1, Number(cfg.intervalSeconds) || 2)),
        min: 1,
        max: 10,
        onchange: (value) => ctx.updateConfig({ intervalSeconds: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Processos na lista',
      hint: 'Entre 3 e 30. Com um filtro na busca, aparecem até 40.',
      control: numberInput({
        value: Math.min(30, Math.max(3, Number(cfg.processCount) || 10)),
        min: 3,
        max: 30,
        onchange: (value) => ctx.updateConfig({ processCount: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Mostrar CPU na barra lateral',
      hint: 'O uso do processador aparece ao lado do nome do módulo.',
      control: toggle({
        checked: cfg.showBadge !== false,
        onchange: (value) => ctx.updateConfig({ showBadge: value }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'No Windows, o uso de CPU vem dos contadores do sistema e a memória e os processos do PowerShell (Get-Process); no Linux, tudo vem de /proc. "Encerrar" manda o processo terminar (taskkill no Windows, SIGTERM no Linux); processos de outros usuários ou do sistema podem pedir administrador.',
    }))
  }
}
