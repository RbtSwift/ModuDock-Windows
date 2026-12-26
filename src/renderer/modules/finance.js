/*
 * ModuDock Módulos (Windows) — Finanças.
 *
 * Cotações de moedas pela AwesomeAPI (sem chave) e criptomoedas pelo CoinGecko
 * (Demo API Key opcional). Mostra um ticker com um ativo por atualização e a
 * tabela com valor, variação do dia e faixa (mínima–máxima) das moedas.
 */

import { h, clear } from '../lib/dom.js'
import { clockTime } from '../lib/format.js'
import { formatError, http } from '../lib/http.js'
import { settingRow, numberInput, textInput, sectionTitle } from '../lib/settingsUi.js'
import {
  CRYPTO_IDS,
  awesomeUrl,
  coingeckoUrl,
  parseAssets,
  rowsFromAwesome,
  rowsFromCoingecko,
  splitAssets,
} from '../lib/financeSources.js'

const MODULE_NAME = 'Finanças'

async function attempt(fn) {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    return { ok: false, error }
  }
}

export class FinanceModule {
  static id = 'finance'
  static label = 'Finanças'
  static icon = '📈'
  static description = 'Cotações de moedas (AwesomeAPI) e criptomoedas (CoinGecko).'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.rows = []
    this.tickerIndex = 0
    this.errors = []
    this.refreshing = false
    this.timer = 0
    this.destroyed = true
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.rows = []
    this.tickerIndex = 0
    this.errors = []

    this.statusEl = h('p', { class: 'status', text: 'Carregando…' })
    this.tickerEl = h('div', { class: 'finance-ticker', text: '—' })
    this.listEl = h('div', { class: 'quote-list' })

    this.section = h('section', { class: 'view', dataset: { view: FinanceModule.id } },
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
      h('div', { class: 'card' }, this.tickerEl, this.listEl),
      h('p', { class: 'note', text: 'Moedas: AwesomeAPI · Cripto: CoinGecko (em dólar).' }),
    )

    container.append(this.section)
    this.restartTimer()
    this.refresh()
  }

  unmount() {
    this.destroyed = true
    clearInterval(this.timer)
    this.timer = 0
    this.section?.remove()
    this.section = null
  }

  onShow() {
    if (this.rows.length === 0 && !this.refreshing) this.refresh()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    const assetsChanged = JSON.stringify(previous.assets ?? []) !== JSON.stringify(cfg.assets ?? [])
    const keyChanged = String(previous.coingeckoKey ?? '') !== String(cfg.coingeckoKey ?? '')

    if (previous.refreshMinutes !== cfg.refreshMinutes) this.restartTimer()
    if (assetsChanged || keyChanged) this.refresh()
  }

  restartTimer() {
    clearInterval(this.timer)
    const minutes = Math.min(120, Math.max(1, Number(this.cfg.refreshMinutes) || 5))
    this.timer = setInterval(() => this.refresh(), minutes * 60 * 1000)
  }

  setStatus(message, warn = false) {
    if (!this.statusEl) return
    this.statusEl.textContent = message
    this.statusEl.classList.toggle('warn', warn)
  }

  /* -------------------------------------------------------------- dados */

  async refresh() {
    if (this.refreshing || this.destroyed) return
    this.refreshing = true

    const { currencyPairs, cryptoPairs } = splitAssets(this.cfg.assets)
    this.setStatus('Atualizando…')

    const rows = []
    const errors = []

    try {
      if (currencyPairs.length > 0) {
        const result = await attempt(() =>
          http.fetchJson(awesomeUrl(currencyPairs), { ttl: 120 }),
        )
        if (result.ok) rows.push(...rowsFromAwesome(result.value))
        else errors.push(`Moedas: ${formatError(result.error)}`)
      }

      if (cryptoPairs.length > 0) {
        const headers = {}
        const key = String(this.cfg.coingeckoKey ?? '').trim()
        if (key) headers['x-cg-demo-api-key'] = key

        const result = await attempt(() =>
          http.fetchJson(coingeckoUrl(cryptoPairs), { headers, ttl: 180 }),
        )
        if (result.ok) rows.push(...rowsFromCoingecko(result.value, cryptoPairs))
        else errors.push(`Cripto: ${formatError(result.error)}`)
      }

      if (this.destroyed) return

      this.rows = rows
      this.errors = errors

      if (rows.length === 0 && errors.length === 0) {
        this.setStatus('Sem dados. Confira os pares nas configurações do módulo.', true)
      } else if (errors.length > 0) {
        const suffix = rows.length > 0 ? ` · ${rows.length} ativo(s) na tela` : ''
        this.setStatus(`${errors.join(' · ')}${suffix}`, true)
      } else {
        this.setStatus(`Atualizado às ${clockTime(Date.now())}`)
      }

      this.render()
    } finally {
      this.refreshing = false
    }
  }

  /* ------------------------------------------------------------- render */

  render() {
    if (!this.listEl) return

    if (this.rows.length === 0) {
      this.tickerEl.textContent = '—'
      clear(this.listEl)
      if (this.errors.length === 0) {
        this.listEl.append(h('div', {
          class: 'empty',
          text: 'Sem dados. Confira os pares nas configurações do módulo.',
        }))
      }
      return
    }

    const ticker = this.rows[this.tickerIndex % this.rows.length]
    this.tickerIndex++
    const tickerChange = Number.isFinite(ticker.change) ? ticker.change : 0
    const arrow = tickerChange >= 0 ? '▲' : '▼'
    this.tickerEl.textContent = `${ticker.label} ${ticker.value} ${arrow} ${tickerChange >= 0 ? '+' : ''}${tickerChange.toFixed(2)}%`
    this.tickerEl.className = `finance-ticker ${tickerChange >= 0 ? 'up' : 'down'}`

    clear(this.listEl)
    this.listEl.append(h('div', { class: 'quote-row quote-head' },
      h('span', { text: 'Ativo' }),
      h('span', { text: 'Valor' }),
      h('span', { text: 'Variação' }),
      h('span', { class: 'quote-range', text: 'Mín – Máx' }),
    ))

    for (const row of this.rows) this.listEl.append(this.buildRow(row))
  }

  buildRow(row) {
    const change = Number.isFinite(row.change) ? row.change : 0
    const range = row.high === '—' && row.low === '—' ? '' : `${row.low} – ${row.high}`

    return h('div', { class: 'quote-row' },
      h('span', { class: 'quote-label', text: row.label }),
      h('span', { class: 'quote-value', text: row.value }),
      h('span', {
        class: `quote-change ${change >= 0 ? 'up' : 'down'}`,
        text: `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`,
      }),
      h('span', { class: 'quote-range', text: range }),
    )
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()
    const cryptoList = Object.keys(CRYPTO_IDS).join(', ')

    container.append(sectionTitle('Ativos'))
    container.append(settingRow({
      label: 'Pares monitorados',
      hint: 'Separe por vírgula. Ex.: USD-BRL, EUR-BRL, BTC-USD.',
      control: textInput({
        value: (Array.isArray(cfg.assets) ? cfg.assets : []).join(', '),
        placeholder: 'USD-BRL, EUR-BRL, BTC-USD',
        width: '300px',
        onchange: (value) => ctx.updateConfig({ assets: parseAssets(value) }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: `Moedas usam pares de 3 letras (USD-BRL, EUR-BRL). Cripto reconhecidas: ${cryptoList} (em dólar, ex.: BTC-USD). Sem pares válidos, valem os três padrão.`,
    }))

    container.append(sectionTitle('Atualização e chave'))
    container.append(settingRow({
      label: 'Atualizar a cada (minutos)',
      hint: 'Entre 1 e 120 minutos.',
      control: numberInput({
        value: Number(cfg.refreshMinutes) || 5,
        min: 1,
        max: 120,
        onchange: (value) => ctx.updateConfig({ refreshMinutes: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Demo API Key do CoinGecko',
      hint: 'Opcional. Sem chave o CoinGecko funciona, mas com limite menor.',
      control: textInput({
        value: cfg.coingeckoKey ?? '',
        type: 'password',
        placeholder: 'Opcional',
        width: '260px',
        onchange: (value) => ctx.updateConfig({ coingeckoKey: value.trim() }),
      }),
    }))
  }
}
