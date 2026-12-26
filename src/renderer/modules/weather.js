/*
 * ModuDock Módulos (Windows) — Previsão do tempo.
 *
 * Mostra a temperatura atual (também na barra lateral), o lugar buscado no
 * Nominatim, condição, sensação, umidade, vento e pressão, e a previsão de
 * 5 dias. Provedores: Open-Meteo (padrão, sem chave), OpenWeatherMap One Call
 * 3.0 e WeatherAPI.com (com chave). A consulta repete a cada 15 min (5–240).
 */

import { h, replace } from '../lib/dom.js'
import { clockTime } from '../lib/format.js'
import { formatError } from '../lib/http.js'
import { settingRow, toggle, numberInput, textInput, sectionTitle } from '../lib/settingsUi.js'
import {
  PROVIDERS,
  compass,
  isImperial,
  resolvePlace,
  weekdayLabel,
} from '../lib/weatherSources.js'

const MODULE_NAME = 'Previsão do tempo'

const STATE_MESSAGES = {
  loading: 'Carregando…',
  nolocation: 'Cidade não encontrada. Ajuste o nome nas configurações do módulo.',
  nokey: 'Informe a chave da API nas configurações do módulo.',
  offline: 'Sem conexão com o serviço de clima.',
  error: 'O serviço de clima recusou a consulta.',
}

function formatTemp(value) {
  return Number.isFinite(value) ? `${Math.round(value)}°` : '—'
}

function detailsLine(data, unit) {
  const metric = !isImperial(unit)
  const parts = []

  if (Number.isFinite(data.feelsLike)) parts.push(`Sensação ${Math.round(data.feelsLike)}°`)
  if (Number.isFinite(data.humidity)) parts.push(`Umidade ${Math.round(data.humidity)}%`)
  if (Number.isFinite(data.wind?.speed)) {
    const speed = metric ? data.wind.speed : data.wind.speed / 1.609344
    parts.push(`Vento ${Math.round(speed)} ${metric ? 'km/h' : 'mph'}${compass(data.wind.degrees)}`)
  }
  if (Number.isFinite(data.pressure)) parts.push(`${Math.round(data.pressure)} hPa`)

  return parts.join(' · ')
}

function numberSetting(value, min, max) {
  const parsed = Number(String(value ?? '').replace(',', '.'))
  if (!Number.isFinite(parsed)) return null
  return Math.min(max, Math.max(min, parsed))
}

export class WeatherModule {
  static id = 'weather'
  static label = 'Previsão do tempo'
  static icon = '⛅'
  static description = 'Temperatura atual e previsão de 5 dias: Open-Meteo (sem chave), OpenWeatherMap ou WeatherAPI.com.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.state = 'loading'
    this.data = null
    this.place = null
    this.error = ''
    this.requestId = 0
    this.timer = 0
    this.destroyed = true
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.state = 'loading'
    this.data = null
    this.place = null
    this.error = ''
    this.requestId = 0

    this.statusEl = h('p', { class: 'status', text: STATE_MESSAGES.loading })
    this.bodyEl = h('div', { class: 'weather-body' })

    this.section = h('section', { class: 'view', dataset: { view: WeatherModule.id } },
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
            onclick: () => this.reload(),
          }),
        ),
      ),
      this.bodyEl,
    )

    container.append(this.section)
    this.restartTimer()
    this.reload()
  }

  unmount() {
    this.destroyed = true
    this.requestId++
    clearInterval(this.timer)
    this.timer = 0
    this.ctx.setBadge('')
    this.section?.remove()
    this.section = null
  }

  onShow() {
    if (this.state !== 'ready' && this.state !== 'loading') this.reload()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    const keys = ['provider', 'apiKey', 'city', 'useCoords', 'lat', 'lon', 'unit']
    const needReload = keys.some((key) => String(previous[key] ?? '') !== String(cfg[key] ?? ''))

    if (previous.refreshMinutes !== cfg.refreshMinutes) this.restartTimer()
    if (needReload) this.reload()
  }

  restartTimer() {
    clearInterval(this.timer)
    const minutes = Math.min(240, Math.max(5, Number(this.cfg.refreshMinutes) || 15))
    this.timer = setInterval(() => this.reload(), minutes * 60 * 1000)
  }

  providerId() {
    return PROVIDERS[this.cfg.provider] ? this.cfg.provider : 'openmeteo'
  }

  unit() {
    return this.cfg.unit === 'imperial' ? 'imperial' : 'metric'
  }

  /* -------------------------------------------------------------- dados */

  reload() {
    if (this.destroyed) return
    const token = ++this.requestId
    this.data = null
    this.error = ''
    this.state = 'loading'
    this.render()
    this.load(token)
  }

  async load(token) {
    const provider = PROVIDERS[this.providerId()]
    const key = String(this.cfg.apiKey ?? '').trim()

    if (provider.needsKey && !key) {
      if (token !== this.requestId) return
      this.state = 'nokey'
      this.render()
      return
    }

    try {
      const place = await resolvePlace({
        city: this.cfg.city,
        useCoords: this.cfg.useCoords === true,
        lat: this.cfg.lat,
        lon: this.cfg.lon,
      })
      if (token !== this.requestId || this.destroyed) return

      if (!place) {
        this.state = 'nolocation'
        this.render()
        return
      }

      const data = await provider.fetch({
        lat: place.lat,
        lon: place.lon,
        unit: this.unit(),
        key,
      })
      if (token !== this.requestId || this.destroyed) return

      this.place = place
      this.data = { ...data, fetchedAt: Date.now() }
      this.state = 'ready'
      this.render()
    } catch (error) {
      if (token !== this.requestId || this.destroyed) return
      this.error = formatError(error)
      this.state = error?.status >= 400 ? 'error' : 'offline'
      this.render()
    }
  }

  /* ------------------------------------------------------------- render */

  render() {
    if (!this.bodyEl) return

    if (this.state !== 'ready' || !this.data) {
      this.ctx.setBadge('')
      this.statusEl.classList.toggle('warn', this.state !== 'loading')
      this.statusEl.textContent = STATE_MESSAGES[this.state] ?? ''

      if (this.error && (this.state === 'error' || this.state === 'offline')) {
        replace(this.bodyEl, h('div', { class: 'card' },
          h('div', { class: 'empty', text: this.error }),
        ))
      } else {
        replace(this.bodyEl)
      }
      return
    }

    const data = this.data
    const unit = this.unit()
    const provider = PROVIDERS[this.providerId()]
    const stamp = data.updatedAt ?? data.fetchedAt
    const time = stamp ? clockTime(stamp) : null

    this.statusEl.classList.remove('warn')
    this.statusEl.textContent = [
      time ? `Atualizado às ${time}` : null,
      this.place?.name ?? '',
      provider.label,
    ].filter(Boolean).join(' · ')

    this.ctx.setBadge(Number.isFinite(data.temperature) ? formatTemp(data.temperature) : '')

    const current = h('div', { class: 'card weather-current' },
      h('div', { class: 'weather-emoji', 'aria-hidden': 'true', text: data.emoji ?? '☁️' }),
      h('div', { class: 'weather-main' },
        h('div', { class: 'weather-temp', text: formatTemp(data.temperature) }),
        this.place?.name ? h('div', { class: 'weather-city', text: this.place.name }) : null,
        data.condition ? h('div', { class: 'weather-condition', text: data.condition }) : null,
        h('div', { class: 'weather-details', text: detailsLine(data, unit) }),
      ),
    )

    const days = (data.forecast ?? []).filter(
      (day) => day.date instanceof Date && !Number.isNaN(day.date.getTime()),
    )
    const forecastCard = days.length > 0
      ? h('div', { class: 'card' },
        h('div', { class: 'section-title', style: 'margin: 0 0 8px;', text: 'Próximos dias' }),
        h('div', { class: 'forecast-row' },
          days.map((day, index) => h('div', { class: 'forecast-day' },
            h('div', { class: 'forecast-emoji', 'aria-hidden': 'true', text: day.emoji ?? '☁️' }),
            h('div', { class: 'forecast-label', text: weekdayLabel(day.date, index) }),
            h('div', { class: 'forecast-temps', text: `${formatTemp(day.max)} / ${formatTemp(day.min)}` }),
          )),
        ),
      )
      : null

    replace(this.bodyEl, current, forecastCard, h('p', { class: 'note', text: provider.attribution }))
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()

    container.append(sectionTitle('Local'))

    const providerSelect = h('select', {
      class: 'setting-text-input',
      style: 'width: 240px;',
      title: 'Provedor de clima',
      onchange: (event) => ctx.updateConfig({ provider: event.target.value }),
    },
    h('option', { value: 'openmeteo', text: 'Open-Meteo (sem chave)' }),
    h('option', { value: 'openweathermap', text: 'OpenWeatherMap (com chave)' }),
    h('option', { value: 'weatherapi', text: 'WeatherAPI.com (com chave)' }),
    )
    providerSelect.value = PROVIDERS[cfg.provider] ? cfg.provider : 'openmeteo'

    container.append(settingRow({
      label: 'Provedor',
      hint: 'O Open-Meteo não pede chave.',
      control: providerSelect,
    }))
    container.append(settingRow({
      label: 'Cidade',
      hint: 'Ex.: Itapevi, BR — ou latitude, longitude (-23.55, -46.93).',
      control: textInput({
        value: cfg.city ?? '',
        placeholder: 'Cidade',
        width: '240px',
        onchange: (value) => ctx.updateConfig({ city: value.trim() }),
      }),
    }))
    container.append(settingRow({
      label: 'Usar coordenadas fixas',
      hint: 'Ignora a busca pelo nome e usa a latitude e a longitude abaixo.',
      control: toggle({
        checked: cfg.useCoords === true,
        onchange: (value) => ctx.updateConfig({ useCoords: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Latitude',
      control: textInput({
        value: String(cfg.lat ?? ''),
        width: '120px',
        onchange: (value) => {
          const next = numberSetting(value, -90, 90)
          if (next !== null) ctx.updateConfig({ lat: next })
        },
      }),
    }))
    container.append(settingRow({
      label: 'Longitude',
      control: textInput({
        value: String(cfg.lon ?? ''),
        width: '120px',
        onchange: (value) => {
          const next = numberSetting(value, -180, 180)
          if (next !== null) ctx.updateConfig({ lon: next })
        },
      }),
    }))

    container.append(settingRow({
      label: 'Unidade',
      control: (() => {
        const select = h('select', {
          class: 'setting-text-input',
          style: 'width: 160px;',
          onchange: (event) => ctx.updateConfig({ unit: event.target.value }),
        },
        h('option', { value: 'metric', text: 'Celsius (km/h)' }),
        h('option', { value: 'imperial', text: 'Fahrenheit (mph)' }),
        )
        select.value = cfg.unit === 'imperial' ? 'imperial' : 'metric'
        return select
      })(),
    }))

    container.append(settingRow({
      label: 'Chave da API',
      hint: 'Só para OpenWeatherMap One Call 3.0 ou WeatherAPI.com.',
      control: textInput({
        value: cfg.apiKey ?? '',
        type: 'password',
        placeholder: 'Chave da API',
        width: '260px',
        onchange: (value) => ctx.updateConfig({ apiKey: value.trim() }),
      }),
    }))

    container.append(sectionTitle('Atualização'))
    container.append(settingRow({
      label: 'Atualizar a cada (minutos)',
      hint: 'Entre 5 e 240 minutos.',
      control: numberInput({
        value: Number(cfg.refreshMinutes) || 15,
        min: 5,
        max: 240,
        step: 5,
        onchange: (value) => ctx.updateConfig({ refreshMinutes: value }),
      }),
    }))
    container.append(h('p', {
      class: 'note',
      text: 'O lugar exibido vem da busca pelo nome no Nominatim (OpenStreetMap). A temperatura aparece ao lado do módulo na barra lateral.',
    }))
  }
}
