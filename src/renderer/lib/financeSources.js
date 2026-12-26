/*
 * ModuDock Módulos (Windows) — Finanças: cotações e cripto.
 *
 * AwesomeAPI para pares de moeda (sem chave) e CoinGecko para cripto (chave
 * Demo opcional). Aqui ficam as funções puras — quais pares valem, montagem
 * das URLs e conversão das respostas em linhas — para os testes.
 */

import { queryString } from './http.js'

export const DEFAULT_ASSETS = ['USD-BRL', 'EUR-BRL', 'BTC-USD']

export const CRYPTO_IDS = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  SOL: 'solana',
  ADA: 'cardano',
  DOGE: 'dogecoin',
  LTC: 'litecoin',
  XRP: 'ripple',
  BNB: 'binancecoin',
}

export function formatMoney(value, digits = 2) {
  if (!Number.isFinite(value)) return '—'
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

/** "USD-BRL, eur-brl  BTC-USD" → ['USD-BRL', 'EUR-BRL', 'BTC-USD']. */
export function parseAssets(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[\s,;]+/)
  const out = []
  for (const raw of list) {
    const asset = String(raw ?? '').trim().toUpperCase()
    if (!/^[A-Z]{2,6}-[A-Z]{2,6}$/.test(asset)) continue
    if (!out.includes(asset)) out.push(asset)
  }
  return out
}

export function effectiveAssets(assets) {
  const parsed = parseAssets(assets)
  return parsed.length > 0 ? parsed : [...DEFAULT_ASSETS]
}

/** Separa pares de moeda (AwesomeAPI) e cripto (CoinGecko). */
export function splitAssets(assets) {
  const list = effectiveAssets(assets)
  const currencyPairs = list.filter(
    (asset) => /^[A-Z]{3}-[A-Z]{3}$/.test(asset) && !CRYPTO_IDS[asset.split('-')[0]],
  )
  const cryptoPairs = list.filter((asset) => Boolean(CRYPTO_IDS[asset.split('-')[0]]))
  return { currencyPairs, cryptoPairs }
}

export function awesomeUrl(pairs) {
  return `https://economia.awesomeapi.com.br/last/${pairs.join(',')}`
}

export function coingeckoUrl(cryptoPairs) {
  const ids = cryptoPairs.map((asset) => CRYPTO_IDS[asset.split('-')[0]]).join(',')
  return `https://api.coingecko.com/api/v3/simple/price${queryString({
    ids,
    vs_currencies: 'usd',
    include_24hr_change: 'true',
  })}`
}

export function rowsFromAwesome(data) {
  const rows = []
  for (const [key, value] of Object.entries(data ?? {})) {
    rows.push({
      label: String(key).replace('BRL', '/BRL'),
      value: formatMoney(Number(value?.bid), 3),
      change: Number(value?.pctChange),
      high: formatMoney(Number(value?.high), 3),
      low: formatMoney(Number(value?.low), 3),
    })
  }
  return rows
}

export function rowsFromCoingecko(data, cryptoPairs) {
  const rows = []
  for (const asset of cryptoPairs) {
    const id = CRYPTO_IDS[asset.split('-')[0]]
    const entry = data?.[id]
    if (!entry) continue
    rows.push({
      label: asset.replace('-', '/'),
      value: `$ ${formatMoney(Number(entry.usd), 2)}`,
      change: Number(entry.usd_24h_change),
      high: '—',
      low: '—',
    })
  }
  return rows
}
