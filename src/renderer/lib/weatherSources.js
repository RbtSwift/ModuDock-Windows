/*
 * ModuDock Módulos (Windows) — Previsão do tempo: fontes e parsers.
 *
 * Mesmas fontes do ModuDock: Open-Meteo (padrão, sem chave), OpenWeatherMap
 * One Call 3.0 e WeatherAPI.com (as duas com chave). A cidade é buscada no
 * Nominatim (OpenStreetMap), então o lugar exibido é o que foi digitado; um
 * cache de 24 h evita repetir a busca a cada atualização. As funções puras
 * (códigos de condição, rótulo do lugar, rosa dos ventos) ficam testáveis
 * sem rede.
 */

import { http, queryString } from './http.js'

export const FORECAST_DAYS = 5
export const REQUEST_TTL_SECONDS = 600
export const GEOCODE_TTL_SECONDS = 24 * 3600
export const GEOCODE_URL = 'https://nominatim.openstreetmap.org/search'

export const CONDITION_TEXT = {
  clear: 'Céu limpo',
  few: 'Poucas nuvens',
  clouds: 'Nublado',
  overcast: 'Encoberto',
  fog: 'Neblina',
  drizzle: 'Garoa',
  showers: 'Pancadas de chuva',
  rain: 'Chuva',
  snow: 'Neve',
  storm: 'Tempestade',
}

export const CONDITION_EMOJI = {
  clear: '☀️',
  few: '🌤️',
  clouds: '☁️',
  overcast: '☁️',
  fog: '🌫️',
  drizzle: '🌦️',
  showers: '🌦️',
  rain: '🌧️',
  snow: '❄️',
  storm: '⛈️',
}

/* Só estas têm variante noturna. */
const NIGHT_EMOJI = {
  clear: '🌙',
  few: '🌥️',
}

export function conditionFor(kind, isDay, text = null) {
  const known = Object.hasOwn(CONDITION_EMOJI, kind)
  const key = known ? kind : 'clouds'
  return {
    condition: (text ?? '').trim() || CONDITION_TEXT[key] || '',
    kind: key,
    emoji: isDay === false ? (NIGHT_EMOJI[key] ?? CONDITION_EMOJI[key]) : CONDITION_EMOJI[key],
  }
}

/** Código WMO do Open-Meteo. */
export function wmoKind(code) {
  if (code === 0 || code === 1) return 'clear'
  if (code === 2) return 'few'
  if (code === 3) return 'overcast'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 51 && code <= 55) return 'drizzle'
  if (code === 56 || code === 57) return 'rain'
  if (code === 61) return 'showers'
  if (code >= 62 && code <= 67) return 'rain'
  if (code >= 71 && code <= 77) return 'snow'
  if (code === 80) return 'showers'
  if (code === 81 || code === 82) return 'rain'
  if (code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'storm'
  return 'clouds'
}

/** Id da condição do OpenWeatherMap. */
export function owmKind(id) {
  if (id >= 200 && id < 300) return 'storm'
  if (id >= 300 && id < 400) return 'drizzle'
  if (id >= 500 && id < 600) return id === 500 || id === 520 ? 'showers' : 'rain'
  if (id >= 600 && id < 700) return 'snow'
  if (id >= 700 && id < 800) return id === 771 || id === 781 ? 'storm' : 'fog'
  if (id === 800) return 'clear'
  if (id === 801 || id === 802) return 'few'
  if (id === 803) return 'clouds'
  return 'overcast'
}

/** Código da condição do WeatherAPI.com. */
export function weatherApiKind(code) {
  if (code === 1000) return 'clear'
  if (code === 1003) return 'few'
  if (code === 1006) return 'clouds'
  if (code === 1009) return 'overcast'
  if (code === 1030 || code === 1135 || code === 1147) return 'fog'
  if (code === 1087 || (code >= 1273 && code <= 1286)) return 'storm'
  if (code === 1114 || code === 1117) return 'snow'
  if (code >= 1066 && code <= 1072) return 'showers'
  if (code >= 1150 && code <= 1171) return code <= 1153 ? 'drizzle' : 'rain'
  if (code >= 1180 && code <= 1201) return code === 1180 || code === 1183 ? 'showers' : 'rain'
  if (code >= 1204 && code <= 1237) return 'snow'
  if (code >= 1240 && code <= 1246) return code === 1240 ? 'showers' : 'rain'
  if (code >= 1249 && code <= 1264) return code >= 1255 ? 'snow' : 'showers'
  if (code === 1063 || code === 1069) return 'showers'
  return 'clouds'
}

/* --------------------------------------------------------------- provedores */

export function isImperial(unit) {
  return unit === 'imperial'
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

/* 503 e timeout acontecem no Open-Meteo; uma segunda tentativa resolve. */
async function getJson(url, options) {
  try {
    return await http.fetchJson(url, options)
  } catch (error) {
    const transient = error?.status === 0 || error?.status === 429 || error?.status >= 500
    if (!transient) throw error
    await sleep(1500)
    return http.fetchJson(url, options)
  }
}

async function fetchOpenMeteo({ lat, lon, unit }) {
  const imperial = isImperial(unit)
  const url = `https://api.open-meteo.com/v1/forecast${queryString({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current:
      'temperature_2m,apparent_temperature,relative_humidity_2m,pressure_msl,' +
      'wind_speed_10m,wind_direction_10m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_min,temperature_2m_max',
    forecast_days: FORECAST_DAYS,
    timezone: 'auto',
    temperature_unit: imperial ? 'fahrenheit' : 'celsius',
    wind_speed_unit: 'kmh',
  })}`

  const data = await getJson(url, { ttl: REQUEST_TTL_SECONDS })
  const current = data?.current
  if (!current) throw new Error('O Open-Meteo não devolveu os dados atuais.')

  const daily = data.daily ?? {}
  const forecast = (daily.time ?? []).map((date, index) => ({
    date: new Date(`${date}T12:00:00`),
    ...conditionFor(wmoKind(daily.weather_code?.[index]), true, null),
    min: daily.temperature_2m_min?.[index],
    max: daily.temperature_2m_max?.[index],
  }))

  return {
    ...conditionFor(wmoKind(current.weather_code), current.is_day !== 0),
    temperature: current.temperature_2m,
    feelsLike: current.apparent_temperature,
    humidity: current.relative_humidity_2m,
    pressure: current.pressure_msl,
    wind: { speed: current.wind_speed_10m, degrees: current.wind_direction_10m },
    updatedAt: null,
    forecast: forecast.slice(0, FORECAST_DAYS),
  }
}

async function fetchOpenWeatherMap({ lat, lon, unit, key }) {
  if (!key) throw new Error('Informe a chave do OpenWeatherMap.')

  const imperial = isImperial(unit)
  const url = `https://api.openweathermap.org/data/3.0/onecall${queryString({
    lat: lat.toFixed(4),
    lon: lon.toFixed(4),
    appid: key,
    units: imperial ? 'imperial' : 'metric',
    lang: 'pt_br',
    exclude: 'minutely,hourly,alerts',
  })}`

  const data = await getJson(url, { ttl: REQUEST_TTL_SECONDS })
  const current = data?.current
  const weather = current?.weather?.[0]
  if (!weather) throw new Error('O OpenWeatherMap não devolveu os dados atuais.')

  const windSpeed = imperial ? current.wind_speed * 1.609344 : current.wind_speed * 3.6

  const forecast = (data.daily ?? []).slice(0, FORECAST_DAYS).map((day) => {
    const daily = day.weather?.[0] ?? {}
    return {
      date: new Date((day.dt ?? 0) * 1000),
      ...conditionFor(owmKind(daily.id), true, daily.description),
      min: day.temp?.min,
      max: day.temp?.max,
    }
  })

  return {
    ...conditionFor(owmKind(weather.id), !String(weather.icon ?? '').endsWith('n'), weather.description),
    temperature: current.temp,
    feelsLike: current.feels_like,
    humidity: current.humidity,
    pressure: current.pressure,
    wind: { speed: windSpeed, degrees: current.wind_deg },
    updatedAt: current.dt ? current.dt * 1000 : null,
    forecast,
  }
}

async function fetchWeatherApi({ lat, lon, unit, key }) {
  if (!key) throw new Error('Informe a chave do WeatherAPI.com.')

  const imperial = isImperial(unit)
  const request = (days) =>
    getJson(
      `https://api.weatherapi.com/v1/forecast.json${queryString({
        key,
        q: `${lat.toFixed(4)},${lon.toFixed(4)}`,
        days,
        aqi: 'no',
        alerts: 'no',
        lang: 'pt',
      })}`,
      { ttl: REQUEST_TTL_SECONDS },
    )

  let data
  try {
    data = await request(FORECAST_DAYS)
  } catch (error) {
    // O plano gratuito do WeatherAPI.com só entrega 3 dias; o pago, 5.
    if (error?.status !== 400) throw error
    data = await request(3)
  }

  const current = data?.current
  if (!current?.condition) throw new Error('O WeatherAPI.com não devolveu os dados atuais.')

  const temp = (entry, field) => (imperial ? entry?.[`${field}_f`] : entry?.[`${field}_c`])

  const forecast = (data.forecast?.forecastday ?? []).slice(0, FORECAST_DAYS).map((day) => ({
    date: new Date(`${day.date}T12:00:00`),
    ...conditionFor(weatherApiKind(day.day?.condition?.code), true, day.day?.condition?.text),
    min: temp(day.day, 'mintemp'),
    max: temp(day.day, 'maxtemp'),
  }))

  return {
    ...conditionFor(weatherApiKind(current.condition.code), current.is_day !== 0, current.condition.text),
    temperature: temp(current, 'temp'),
    feelsLike: temp(current, 'feelslike'),
    humidity: current.humidity,
    pressure: current.pressure_mb,
    wind: {
      speed: imperial ? current.wind_mph * 1.609344 : current.wind_kph,
      degrees: current.wind_degree,
    },
    updatedAt: current.last_updated_epoch ? current.last_updated_epoch * 1000 : null,
    forecast,
  }
}

export const PROVIDERS = {
  openmeteo: {
    label: 'Open-Meteo',
    attribution: 'Dados: Open-Meteo.com (CC BY 4.0)',
    needsKey: false,
    fetch: fetchOpenMeteo,
  },
  openweathermap: {
    label: 'OpenWeatherMap',
    attribution: 'Dados: OpenWeatherMap One Call 3.0',
    needsKey: true,
    fetch: fetchOpenWeatherMap,
  },
  weatherapi: {
    label: 'WeatherAPI.com',
    attribution: 'Dados: WeatherAPI.com',
    needsKey: true,
    fetch: fetchWeatherApi,
  },
}

/* ------------------------------------------------------------------- local */

const CITY_FIELDS = [
  'city',
  'town',
  'village',
  'hamlet',
  'municipality',
  'city_district',
  'county',
]

/** Nome curto do resultado do Nominatim ("Itapevi · SP"). */
export function placeLabel(result, fallback = '') {
  const address = result?.address ?? {}
  const city = CITY_FIELDS.map((key) => address[key]).find(Boolean) ?? result?.name ?? fallback
  const iso = String(address['ISO3166-2-lvl4'] ?? address['ISO3166-2-lvl6'] ?? '')
  const state = address.state_code || (iso.includes('-') ? iso.split('-').pop() : '') || address.state || ''

  return state && state !== city ? `${city} · ${state}` : city
}

const COMPASS = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO']

export function compass(degrees) {
  if (!Number.isFinite(degrees)) return ''
  const index = Math.round((((degrees % 360) + 360) % 360) / 45) % 8
  return ` ${COMPASS[index]}`
}

export function weekdayLabel(date, index) {
  if (index === 0) return 'Hoje'
  if (index === 1) return 'Amanhã'
  return date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
}

/** "‑23.55, ‑46.93" digitado no campo de cidade → coordenadas, ou null. */
export function parseTypedCoords(city) {
  const match = /^(-?\d+(?:[.,]\d+)?)\s*[,;]\s*(-?\d+(?:[.,]\d+)?)$/.exec(String(city ?? '').trim())
  if (!match) return null
  const lat = Number(match[1].replace(',', '.'))
  const lon = Number(match[2].replace(',', '.'))
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null
  return { lat, lon }
}

/**
 * Cidade → coordenadas + nome de exibição.
 * Coordenadas digitadas ("-23.55, -46.93") passam direto; `useCoords` ignora
 * a busca e usa a latitude/longitude salvas.
 */
export async function resolvePlace({ city, useCoords, lat, lon }) {
  const name = String(city ?? '').trim()

  if (useCoords) {
    const la = Number(lat)
    const lo = Number(lon)
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return null
    return { lat: la, lon: lo, name: name || `${la.toFixed(2)}, ${lo.toFixed(2)}` }
  }

  if (!name) return null

  const typed = parseTypedCoords(name)
  if (typed) return { lat: typed.lat, lon: typed.lon, name: `${typed.lat.toFixed(2)}, ${typed.lon.toFixed(2)}` }

  const url = `${GEOCODE_URL}${queryString({
    q: name,
    format: 'jsonv2',
    addressdetails: 1,
    limit: 1,
  })}`

  const results = await getJson(url, {
    ttl: GEOCODE_TTL_SECONDS,
    headers: { 'Accept-Language': 'pt-BR, pt;q=0.9' },
  })

  const best = Array.isArray(results) ? results[0] : null
  const la = Number(best?.lat)
  const lo = Number(best?.lon)
  if (!best || !Number.isFinite(la) || !Number.isFinite(lo)) return null

  return { lat: la, lon: lo, name: placeLabel(best, name) }
}
