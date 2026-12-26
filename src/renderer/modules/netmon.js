/*
 * ModuDock Módulos (Windows) — Rede & Velocidade.
 *
 * Tráfego ao vivo (download/upload da interface, com total da sessão), teste
 * de velocidade contra o speed.cloudflare.com (ping, download e upload, sem
 * chave), quatro notas de qualidade, histórico em cache e relatório TXT salvo
 * em Downloads. O trabalho pesado (contadores e medição) fica no processo
 * principal: net:live, net:speedtest e net:progress.
 */

import { h, clear } from '../lib/dom.js'
import { formatError } from '../lib/http.js'
import { settingRow, toggle, numberInput, sectionTitle } from '../lib/settingsUi.js'
import { formatCompact, formatRate, formatTotal } from '../lib/netFormat.js'
import {
  buildTextReport,
  dataSize,
  historyPayload,
  normalizeHistory,
  sanitizeEntry,
  shortDate,
  suggestedFileName,
  summarize,
} from '../lib/netHistory.js'
import { QUALITY_LABELS, scoreSpeed } from '../lib/netQuality.js'

const MODULE_NAME = 'Rede e velocidade'
const CACHE_NAME = 'net/history.json'

function mbps(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '0,0'
  return number.toFixed(1).replace('.', ',')
}

const PHASE_LABELS = {
  ping: 'Medindo o ping…',
  download: 'Medindo o download…',
  upload: 'Medindo o upload…',
  done: 'Concluindo…',
}

export class NetMonModule {
  static id = 'netmon'
  static label = 'Rede e velocidade'
  static icon = '🌐'
  static description = 'Tráfego ao vivo, teste de velocidade (ping, download e upload), notas de qualidade, histórico e relatório TXT.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.destroyed = true
    this.timer = 0
    this.liveBusy = false
    this.live = null
    this.testing = false
    this.progress = null
    this.result = null
    this.history = []
    this.expandedId = ''
    this.confirmClear = false
    this.confirmTimer = 0
    this.unsubscribeProgress = null
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.live = null
    this.testing = false
    this.progress = null
    this.result = null
    this.history = []
    this.expandedId = ''
    this.confirmClear = false

    this.statusEl = h('p', { class: 'status', text: 'Lendo o tráfego da rede…' })

    this.downEl = h('div', { class: 'net-rate-value', text: '0 b/s' })
    this.upEl = h('div', { class: 'net-rate-value', text: '0 b/s' })
    this.liveSubEl = h('p', { class: 'note net-live-sub', text: '' })

    this.testButton = h('button', {
      type: 'button',
      class: 'btn primary',
      text: 'Iniciar teste',
      onclick: () => this.toggleTest(),
    })
    this.progressPhaseEl = h('div', { class: 'net-progress-phase', text: 'Medindo o ping…' })
    this.progressFill = h('div', { class: 'net-progress-fill' })
    this.progressLiveEl = h('div', { class: 'net-progress-live', text: '' })
    this.progressEl = h('div', { class: 'net-progress', hidden: true },
      this.progressPhaseEl,
      h('div', { class: 'net-progress-track' }, this.progressFill),
      this.progressLiveEl,
    )
    this.resultEl = h('div', { class: 'net-result', hidden: true })

    this.summaryEl = h('p', { class: 'note net-summary', text: 'Nenhum teste salvo ainda.' })
    this.exportButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Exportar TXT',
      onclick: () => this.exportReport(),
    })
    this.clearButton = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Limpar histórico',
      onclick: () => this.clearHistory(),
    })
    this.historyEl = h('div', { class: 'net-history' })

    this.section = h('section', { class: 'view', dataset: { view: NetMonModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
      ),
      h('div', { class: 'card net-live-card' },
        h('div', { class: 'net-live-rates' },
          h('div', { class: 'net-rate' },
            h('div', { class: 'net-rate-label', text: '↓ Download agora' }),
            this.downEl,
          ),
          h('div', { class: 'net-rate' },
            h('div', { class: 'net-rate-label', text: '↑ Upload agora' }),
            this.upEl,
          ),
        ),
        this.liveSubEl,
      ),
      h('div', { class: 'card net-test-card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 4px;', text: 'Teste de velocidade' }),
        h('p', { class: 'note', text: 'Mede contra o speed.cloudflare.com, sem chave: ping ocioso e sob carga, download e upload. O teste baixa e envia dados (dezenas a centenas de MB).' }),
        h('div', { class: 'net-test-actions' }, this.testButton),
        this.progressEl,
        this.resultEl,
      ),
      h('div', { class: 'card' },
        h('div', { class: 'net-history-top' },
          h('div', { class: 'section-title', style: 'margin: 0;', text: 'Histórico' }),
          h('div', { class: 'net-history-buttons' }, this.exportButton, this.clearButton),
        ),
        this.summaryEl,
        this.historyEl,
      ),
    )

    container.append(this.section)
    this.renderLive()
    this.renderTestControls()
    this.renderHistory()

    this.unsubscribeProgress = this.ctx.api.onSpeedProgress?.((payload) => {
      if (this.destroyed || !this.testing) return
      this.progress = payload
      this.renderProgress()
    }) ?? null

    this.loadHistory()
    this.refreshLive()
    this.startTimer()
  }

  unmount() {
    this.destroyed = true
    clearInterval(this.timer)
    clearTimeout(this.confirmTimer)
    this.timer = 0
    this.unsubscribeProgress?.()
    this.unsubscribeProgress = null
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
  }

  onShow() {
    this.refreshLive()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    if (previous.intervalSeconds !== cfg.intervalSeconds) this.startTimer()
    if (previous.unit !== cfg.unit || previous.showBadge !== cfg.showBadge) this.renderLive()
  }

  startTimer() {
    clearInterval(this.timer)
    const seconds = Math.min(5, Math.max(1, Number(this.cfg.intervalSeconds) || 2))
    this.timer = setInterval(() => this.refreshLive(), seconds * 1000)
  }

  /* -------------------------------------------------------------- ao vivo */

  async refreshLive() {
    if (this.liveBusy || this.destroyed) return
    this.liveBusy = true
    try {
      const live = await this.ctx.api.netLive().catch((error) => ({
        interfaceName: '',
        localIp: '',
        down: 0,
        up: 0,
        sessionDown: 0,
        sessionUp: 0,
        error: formatError(error),
      }))
      if (this.destroyed || !live) return
      this.live = live
      this.renderLive()
    } finally {
      this.liveBusy = false
    }
  }

  renderLive() {
    if (!this.downEl) return
    const unit = this.cfg.unit === 'bytes' ? 'bytes' : 'bits'
    const live = this.live ?? { down: 0, up: 0, sessionDown: 0, sessionUp: 0 }

    this.downEl.textContent = formatRate(live.down, unit)
    this.upEl.textContent = formatRate(live.up, unit)

    const parts = []
    if (live.error) parts.push(`Não foi possível ler os contadores: ${live.error}`)
    if (live.interfaceName) parts.push(`Interface: ${live.interfaceName}`)
    if (live.localIp) parts.push(`IP local: ${live.localIp}`)
    parts.push(`Sessão: ↓ ${formatTotal(live.sessionDown ?? 0)} · ↑ ${formatTotal(live.sessionUp ?? 0)}`)
    this.liveSubEl.textContent = parts.join(' · ')

    if (this.statusEl) {
      this.statusEl.textContent = live.error
        ? 'Tráfego ao vivo indisponível.'
        : 'Tráfego ao vivo e teste de velocidade.'
    }

    const showBadge = this.cfg.showBadge !== false && !live.error
    this.ctx.setBadge(showBadge ? `↓ ${formatCompact(live.down ?? 0, unit)}` : '')
  }

  /* ---------------------------------------------------------------- teste */

  toggleTest() {
    if (this.testing) {
      this.ctx.api.cancelSpeedTest?.().catch(() => {})
      return
    }
    this.startTest()
  }

  async startTest() {
    if (this.testing || this.destroyed) return
    this.testing = true
    this.progress = { phase: 'ping', percent: 0, downloadMbps: 0, uploadMbps: 0, pingMs: 0 }
    this.renderTestControls()
    this.renderProgress()

    let response
    try {
      response = await this.ctx.api.runSpeedTest()
    } catch (error) {
      response = { ok: false, error: formatError(error) }
    }
    if (this.destroyed) return

    this.testing = false
    this.progress = null
    this.renderTestControls()
    this.renderProgress()

    if (!response?.ok) {
      if (response?.cancelled) this.ctx.toast('Teste cancelado.')
      else this.ctx.toast(`Teste falhou: ${response?.error ?? 'erro inesperado'}`, 'error')
      return
    }

    await this.saveResult(response.result)
  }

  async saveResult(raw) {
    if (!raw || typeof raw !== 'object') {
      this.ctx.toast('O teste terminou sem resultado.', 'error')
      return
    }

    const quality = scoreSpeed(raw)
    const now = new Date()
    const id = `t${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`
    const entry = sanitizeEntry({
      ...raw,
      id,
      timestamp: raw.timestamp ?? now.toISOString(),
      scores: quality.scores,
    })
    if (!entry) {
      this.ctx.toast('O resultado do teste veio incompleto.', 'error')
      return
    }

    this.history = normalizeHistory([entry, ...this.history])
    this.result = { entry, quality }
    this.expandedId = ''
    this.confirmClear = false

    try {
      await this.ctx.api.cacheWrite(CACHE_NAME, historyPayload(this.history))
    } catch {
      /* o histórico em memória continua */
    }
    if (this.destroyed) return

    this.renderResult()
    this.renderHistory()
    this.ctx.toast(`Teste concluído — ↓ ${mbps(entry.downloadMbps)} Mbps · ↑ ${mbps(entry.uploadMbps)} Mbps · ping ${Math.round(entry.pingIdleMs)} ms`)
  }

  renderTestControls() {
    if (!this.testButton) return
    this.testButton.textContent = this.testing ? 'Cancelar teste' : 'Iniciar teste'
    this.testButton.className = this.testing ? 'btn' : 'btn primary'
  }

  renderProgress() {
    if (!this.progressEl) return
    const show = this.testing && this.progress
    this.progressEl.hidden = !show
    if (!show) return

    const progress = this.progress
    const percent = Math.max(0, Math.min(100, Number(progress.percent) || 0))
    this.progressPhaseEl.textContent = PHASE_LABELS[progress.phase] ?? 'Medindo…'
    this.progressFill.style.width = `${percent}%`
    this.progressLiveEl.textContent =
      `↓ ${mbps(progress.downloadMbps)} Mbps · ↑ ${mbps(progress.uploadMbps)} Mbps · ping ${Math.round(Number(progress.pingMs) || 0)} ms`
  }

  renderResult() {
    if (!this.resultEl) return
    clear(this.resultEl)

    if (!this.result) {
      this.resultEl.hidden = true
      return
    }
    this.resultEl.hidden = false

    const { entry, quality } = this.result
    const metric = (label, value, unit, sub) => h('div', { class: 'net-metric' },
      h('div', { class: 'net-metric-label', text: label }),
      h('div', { class: 'net-metric-value' }, value, h('span', { class: 'net-metric-unit', text: ` ${unit}` })),
      sub ? h('div', { class: 'net-metric-sub', text: sub }) : null,
    )

    const metaParts = [
      entry.isp || 'Provedor não informado',
      entry.publicIp,
      entry.serverLocation,
      shortDate(entry.timestamp),
    ].filter(Boolean)

    this.resultEl.append(
      h('div', { class: 'net-metrics' },
        metric('Download', mbps(entry.downloadMbps), 'Mbps', `dados: ${dataSize(entry.downloadBytes)}`),
        metric('Upload', mbps(entry.uploadMbps), 'Mbps', `dados: ${dataSize(entry.uploadBytes)}`),
        metric('Ping ocioso', String(Math.round(entry.pingIdleMs)), 'ms', `jitter ${mbps(entry.jitterMs)} ms`),
      ),
      h('p', {
        class: 'note net-loaded',
        text: `Sob carga: ↓ ${Math.round(entry.pingDownloadMs)} ms · ↑ ${Math.round(entry.pingUploadMs)} ms · ${metaParts.join(' · ')}`,
      }),
      h('div', { class: 'net-scores' },
        ...Object.keys(QUALITY_LABELS).map((key) => {
          const score = Math.max(0, Math.min(100, Number(entry.scores?.[key]) || 0))
          const tone = quality?.tons?.[key] ?? 'neutral'
          return h('div', { class: 'net-score' },
            h('div', { class: 'net-score-head' },
              h('span', { class: 'net-score-name', text: QUALITY_LABELS[key] }),
              h('span', { class: `net-score-value ${tone}`, text: `${score}%` }),
            ),
            h('div', { class: 'net-score-bar' },
              h('div', { class: `net-score-fill ${tone}`, style: `width: ${score}%` }),
            ),
            quality?.reasons?.[key]
              ? h('div', { class: 'net-score-reason', text: quality.reasons[key] })
              : null,
          )
        }),
      ),
    )
  }

  /* ------------------------------------------------------------ histórico */

  async loadHistory() {
    try {
      const data = await this.ctx.api.cacheRead(CACHE_NAME)
      if (this.destroyed) return
      this.history = normalizeHistory(data?.entries)
      if (this.history[0] && !this.result) {
        this.result = { entry: this.history[0], quality: scoreSpeed(this.history[0]) }
      }
    } catch {
      this.history = []
    }
    if (this.destroyed) return
    this.renderResult()
    this.renderHistory()
  }

  renderHistory() {
    if (!this.historyEl) return
    clear(this.historyEl)

    const has = this.history.length > 0
    this.exportButton.disabled = !has
    this.clearButton.disabled = !has
    this.clearButton.textContent = this.confirmClear ? 'Confirmar limpeza?' : 'Limpar histórico'

    if (!has) {
      this.summaryEl.textContent = 'Nenhum teste salvo ainda.'
      this.historyEl.append(h('div', {
        class: 'empty',
        text: 'Os testes concluídos aparecem aqui, com data, taxas, ping e notas.',
      }))
      return
    }

    const summary = summarize(this.history)
    this.summaryEl.textContent =
      `${summary.count} teste${summary.count === 1 ? '' : 's'} · Média: ↓ ${mbps(summary.download.average)} Mbps · ` +
      `↑ ${mbps(summary.upload.average)} Mbps · ping ${Math.round(summary.ping.average)} ms`

    for (const entry of this.chronologicalHistory()) this.historyEl.append(this.historyRow(entry))
  }

  chronologicalHistory() {
    // Mais novo primeiro na lista, como no ModuDock.
    return [...this.history].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
  }

  historyRow(entry) {
    const expanded = this.expandedId === entry.id
    const scores = entry.scores ?? {}
    const row = h('div', { class: `net-history-row${expanded ? ' expanded' : ''}` })

    row.append(h('div', {
      class: 'net-history-line',
      role: 'button',
      tabIndex: 0,
      title: 'Clique para ver os detalhes do teste',
      onclick: () => {
        this.expandedId = expanded ? '' : entry.id
        this.renderHistory()
      },
    },
    h('span', { class: 'net-history-date', text: shortDate(entry.timestamp) }),
    h('span', { class: 'net-history-rate', text: `↓ ${mbps(entry.downloadMbps)}` }),
    h('span', { class: 'net-history-rate', text: `↑ ${mbps(entry.uploadMbps)}` }),
    h('span', { class: 'net-history-ping', text: `${Math.round(entry.pingIdleMs)} ms` }),
    h('span', { class: 'net-history-scores', text: `${scores.browse ?? 0} · ${scores.gaming ?? 0} · ${scores.streaming ?? 0} · ${scores.videoCall ?? 0}` }),
    h('span', { class: 'net-history-chevron', text: expanded ? '▾' : '▸' }),
    ))

    if (expanded) {
      row.append(h('div', { class: 'net-history-detail' },
        h('div', { text: `Ping: ocioso ${Math.round(entry.pingIdleMs)} ms · sob download ${Math.round(entry.pingDownloadMs)} ms · sob upload ${Math.round(entry.pingUploadMs)} ms · jitter ${mbps(entry.jitterMs)} ms` }),
        h('div', { text: `Dados usados: ↓ ${dataSize(entry.downloadBytes)} · ↑ ${dataSize(entry.uploadBytes)}` }),
        h('div', {
          text: [
            entry.isp && `Provedor: ${entry.isp}`,
            entry.publicIp && `IP: ${entry.publicIp}`,
            entry.serverLocation && `Servidor: ${entry.serverLocation}`,
            entry.connectionType && `Conexão: ${entry.connectionType}`,
          ].filter(Boolean).join(' · ') || 'Sem dados da conexão.',
        }),
        h('div', {
          text: `Notas — Navegar ${scores.browse ?? 0}% · Jogar ${scores.gaming ?? 0}% · Assistir ${scores.streaming ?? 0}% · Chamada ${scores.videoCall ?? 0}%`,
        }),
        h('div', { class: 'net-history-actions' },
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Excluir teste',
            onclick: () => this.removeEntry(entry.id),
          }),
        ),
      ))
    }

    return row
  }

  async exportReport() {
    if (this.history.length === 0) return
    const text = buildTextReport(this.history)
    const result = await this.ctx.api.saveTextFile(suggestedFileName('txt'), text)
      .catch((error) => ({ ok: false, error: formatError(error) }))
    if (result?.ok) this.ctx.toast(`Relatório salvo em ${result.path}`)
    else this.ctx.toast(result?.error || 'Não foi possível salvar o relatório.', 'error')
  }

  clearHistory() {
    if (this.history.length === 0) return

    if (!this.confirmClear) {
      this.confirmClear = true
      this.renderHistory()
      clearTimeout(this.confirmTimer)
      this.confirmTimer = setTimeout(() => {
        this.confirmClear = false
        if (!this.destroyed) this.renderHistory()
      }, 4000)
      return
    }

    clearTimeout(this.confirmTimer)
    this.confirmClear = false
    this.history = []
    this.result = null
    this.expandedId = ''
    this.ctx.api.cacheWrite(CACHE_NAME, historyPayload([])).catch(() => {})
    this.renderResult()
    this.renderHistory()
    this.ctx.toast('Histórico de testes limpo.')
  }

  removeEntry(id) {
    this.history = this.history.filter((entry) => entry.id !== id)
    this.expandedId = ''
    if (this.result?.entry.id === id) {
      this.result = this.history[0]
        ? { entry: this.history[0], quality: scoreSpeed(this.history[0]) }
        : null
    }
    this.ctx.api.cacheWrite(CACHE_NAME, historyPayload(this.history)).catch(() => {})
    this.renderResult()
    this.renderHistory()
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Rede e velocidade'))
    container.append(settingRow({
      label: 'Medir o tráfego a cada (segundos)',
      hint: 'Entre 1 e 5 segundos.',
      control: numberInput({
        value: Math.min(5, Math.max(1, Number(cfg.intervalSeconds) || 2)),
        min: 1,
        max: 5,
        onchange: (value) => ctx.updateConfig({ intervalSeconds: value }),
      }),
    }))

    const unitSelect = h('select', {
      class: 'setting-text-input',
      style: 'width: 200px;',
      title: 'Unidade das taxas',
      onchange: (event) => ctx.updateConfig({ unit: event.target.value }),
    })
    unitSelect.append(h('option', { value: 'bits', text: 'Bits (kb/s, Mb/s)' }))
    unitSelect.append(h('option', { value: 'bytes', text: 'Bytes (kB/s, MB/s)' }))
    unitSelect.value = cfg.unit === 'bytes' ? 'bytes' : 'bits'

    container.append(settingRow({
      label: 'Unidade do tráfego ao vivo',
      control: unitSelect,
    }))
    container.append(settingRow({
      label: 'Mostrar taxa na barra lateral',
      hint: 'Mostra o download atual (↓) ao lado do nome do módulo.',
      control: toggle({
        checked: cfg.showBadge !== false,
        onchange: (value) => ctx.updateConfig({ showBadge: value }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'O tráfego ao vivo soma os bytes que passam pela rede entre duas leituras (contadores do Windows ou /proc/net/dev). O teste usa o speed.cloudflare.com, sem chave, e consome dados; os resultados ficam em cache e o relatório TXT vai para a pasta Downloads.',
    }))
  }
}
