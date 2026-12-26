import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_ASSETS,
  awesomeUrl,
  coingeckoUrl,
  effectiveAssets,
  formatMoney,
  parseAssets,
  rowsFromAwesome,
  rowsFromCoingecko,
  splitAssets,
} from '../src/renderer/lib/financeSources.js'

test('formatMoney usa vírgula decimal e milhar do pt-BR', () => {
  assert.equal(formatMoney(5.4321, 3), '5,432')
  assert.equal(formatMoney(1234.5, 2), '1.234,50')
  assert.equal(formatMoney(Number.NaN), '—')
  assert.equal(formatMoney(null), '—')
})

test('parseAssets normaliza, tira repetidos e ignora o que não é par', () => {
  assert.deepEqual(
    parseAssets(' usd-brl, EUR-BRL  BTC-USD,usd-brl, x, 123 , a-b-c, aa-bbb '),
    ['USD-BRL', 'EUR-BRL', 'BTC-USD', 'AA-BBB'],
  )
  assert.deepEqual(parseAssets(''), [])
  assert.deepEqual(parseAssets(null), [])
  assert.deepEqual(parseAssets(['btc-usd', 'btc-usd']), ['BTC-USD'])
})

test('effectiveAssets cai nos três pares padrão quando a lista está vazia', () => {
  assert.deepEqual(effectiveAssets([]), DEFAULT_ASSETS)
  assert.deepEqual(effectiveAssets(''), DEFAULT_ASSETS)
  assert.deepEqual(effectiveAssets('nada aqui'), DEFAULT_ASSETS)
  assert.deepEqual(effectiveAssets(['btc-usd']), ['BTC-USD'])
})

test('splitAssets separa moeda (AwesomeAPI) de cripto (CoinGecko)', () => {
  const { currencyPairs, cryptoPairs } = splitAssets([
    'USD-BRL', 'EUR-BRL', 'BTC-USD', 'ETH-BRL', 'USDT-BRL',
  ])
  assert.deepEqual(currencyPairs, ['USD-BRL', 'EUR-BRL'])
  assert.deepEqual(cryptoPairs, ['BTC-USD', 'ETH-BRL'])
})

test('URLs dos dois serviços', () => {
  assert.equal(
    awesomeUrl(['USD-BRL', 'EUR-BRL']),
    'https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL',
  )
  assert.equal(
    coingeckoUrl(['BTC-USD', 'ETH-USD']),
    'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin%2Cethereum&vs_currencies=usd&include_24hr_change=true',
  )
})

test('rowsFromAwesome: rótulo, valor, variação e faixa', () => {
  const rows = rowsFromAwesome({
    USDBRL: { bid: '5.4321', pctChange: '0.35', high: '5.45', low: '5.41' },
    EURBRL: { bid: '6.10', pctChange: '-0.12', high: '6.15', low: '6.05' },
  })

  assert.equal(rows.length, 2)
  assert.equal(rows[0].label, 'USD/BRL')
  assert.equal(rows[0].value, '5,432')
  assert.equal(rows[0].change, 0.35)
  assert.equal(rows[0].high, '5,450')
  assert.equal(rows[0].low, '5,410')
  assert.equal(rows[1].label, 'EUR/BRL')
  assert.equal(rows[1].change, -0.12)
})

test('rowsFromCoingecko: só entram os ids presentes na resposta', () => {
  const rows = rowsFromCoingecko(
    {
      bitcoin: { usd: 95000, usd_24h_change: -1.234 },
      solana: { usd: 150.5, usd_24h_change: 2.5 },
    },
    ['BTC-USD', 'ETH-USD', 'SOL-USD'],
  )

  assert.equal(rows.length, 2)
  assert.equal(rows[0].label, 'BTC/USD')
  assert.equal(rows[0].value, '$ 95.000,00')
  assert.equal(rows[0].change, -1.234)
  assert.equal(rows[0].high, '—')
  assert.equal(rows[1].label, 'SOL/USD')
  assert.equal(rows[1].value, '$ 150,50')
})
