import test from 'node:test'
import assert from 'node:assert/strict'

import {
  epicPromotionsUrl,
  filterOffers,
  formatEndsAt,
  formatPrice,
  formatStartsAt,
  freeToKeepUrl,
  mergeOffers,
  offerMeta,
  parseEpicPromotions,
  parseFreeToKeep,
  sortOffers,
  STORE_FILTERS,
} from '../src/renderer/lib/freeGamesSources.js'

const NOW = new Date(2026, 11, 26, 12, 0, 0).getTime()
const HOUR = 3600 * 1000
const DAY = 24 * HOUR

function epicElement(overrides = {}) {
  return {
    id: 'abc123',
    title: 'DEATHLOOP',
    productSlug: 'deathloop',
    description: 'Um jogo de ação',
    keyImages: [
      { type: 'Thumbnail', url: 'https://img.example/thumb.jpg' },
      { type: 'OfferImageWide', url: 'https://img.example/wide.jpg' },
    ],
    price: {
      totalPrice: {
        originalPrice: 5999,
        currencyCode: 'BRL',
        fmtPrice: { originalPrice: 'R$ 59,99' },
      },
    },
    promotions: {
      promotionalOffers: [{
        promotionalOffers: [{
          startDate: new Date(NOW - DAY).toISOString(),
          endDate: new Date(NOW + DAY).toISOString(),
        }],
      }],
      upcomingPromotionalOffers: [],
    },
    ...overrides,
  }
}

function epicPayload(elements) {
  return { data: { Catalog: { searchStore: { elements } } } }
}

function ftkPayload(items) {
  return { generatedAt: new Date(NOW).toISOString(), count: items.length, items }
}

test('URLs das fontes', () => {
  assert.match(epicPromotionsUrl(), /locale=pt-BR&country=BR&allowCountries=BR/)
  assert.match(freeToKeepUrl(500), /\?limit=200$/)
  assert.match(freeToKeepUrl(1), /\?limit=1$/)
  assert.match(freeToKeepUrl(0), /\?limit=200$/)
  assert.equal(STORE_FILTERS.length, 6)
})

test('parseEpicPromotions: jogo grátis agora', () => {
  const offers = parseEpicPromotions(epicPayload([epicElement()]), { now: NOW })
  assert.equal(offers.length, 1)

  const offer = offers[0]
  assert.equal(offer.id, 'epic:abc123')
  assert.equal(offer.title, 'DEATHLOOP')
  assert.equal(offer.store, 'epic')
  assert.equal(offer.platform, 'PC')
  assert.equal(offer.state, 'now')
  assert.equal(offer.url, 'https://store.epicgames.com/pt-BR/p/deathloop')
  assert.equal(offer.imageUrl, 'https://img.example/wide.jpg')
  assert.equal(offer.originalPrice, 'R$ 59,99')
  assert.equal(offer.endsAt, NOW + DAY)
})

test('parseEpicPromotions: slug vazio, em breve, expirado e sem elementos', () => {
  const upcoming = epicElement({
    id: 'up1',
    title: 'Jogo Futuro',
    productSlug: '[]',
    promotions: {
      promotionalOffers: [],
      upcomingPromotionalOffers: [{
        promotionalOffers: [{
          startDate: new Date(NOW + 2 * DAY).toISOString(),
          endDate: new Date(NOW + 9 * DAY).toISOString(),
        }],
      }],
    },
  })
  const expired = epicElement({
    id: 'old',
    title: 'Jogo Velho',
    promotions: {
      promotionalOffers: [{
        promotionalOffers: [{
          startDate: new Date(NOW - 9 * DAY).toISOString(),
          endDate: new Date(NOW - DAY).toISOString(),
        }],
      }],
      upcomingPromotionalOffers: [],
    },
  })
  const noPromo = epicElement({ id: 'none', title: 'Sem Promo', promotions: null })

  const offers = parseEpicPromotions(epicPayload([upcoming, expired, noPromo]), { now: NOW })
  assert.equal(offers.length, 1)
  assert.equal(offers[0].title, 'Jogo Futuro')
  assert.equal(offers[0].state, 'upcoming')
  assert.equal(offers[0].url, 'https://store.epicgames.com/pt-BR/free-games')

  assert.throws(() => parseEpicPromotions({}, { now: NOW }), /sem a lista de promoções/)
})

test('parseFreeToKeep: lojas, plataformas, preços, prazos e duplicados', () => {
  const items = [
    {
      id: 'calico',
      title: 'Calico',
      store: 'gog',
      url: 'https://freetokeep.gg/offer/calico',
      imageUrl: 'https://img.example/calico.jpg',
      originalPrice: '59.99 EUR',
      endsAt: new Date(NOW + 3 * DAY).toISOString(),
      tags: ['pc'],
    },
    {
      id: 'prime1',
      title: 'Jogo Prime',
      store: 'prime',
      url: 'https://freetokeep.gg/offer/prime1',
      originalPrice: '$9.99',
      endsAt: new Date(NOW + 5 * DAY).toISOString(),
    },
    {
      id: 'steam1',
      title: 'Jogo Steam',
      store: 'steam',
      url: 'https://freetokeep.gg/offer/steam1',
      originalPrice: '9.99 BRL',
      startsAt: new Date(NOW + HOUR).toISOString(),
      endsAt: new Date(NOW + 7 * DAY).toISOString(),
    },
    {
      id: 'old',
      title: 'Jogo Expirado',
      store: 'gog',
      endsAt: new Date(NOW - HOUR).toISOString(),
    },
    {
      id: 'calico',
      title: 'Calico duplicado',
      store: 'gog',
      endsAt: new Date(NOW + DAY).toISOString(),
    },
  ]

  const offers = parseFreeToKeep(ftkPayload(items), { now: NOW })
  assert.equal(offers.length, 3)

  const calico = offers.find((offer) => offer.id === 'ftk:calico')
  assert.equal(calico.store, 'gog')
  assert.equal(calico.platform, 'PC')
  assert.equal(calico.originalPrice, '€ 59,99')
  assert.equal(calico.state, 'now')
  assert.equal(calico.title, 'Calico')

  const prime = offers.find((offer) => offer.store === 'prime')
  assert.equal(prime.originalPrice, 'US$ 9,99')
  assert.equal(prime.storeLabel, 'Prime Gaming')

  const steam = offers.find((offer) => offer.store === 'steam')
  assert.equal(steam.state, 'upcoming')
  assert.equal(steam.originalPrice, 'R$ 9,99')

  assert.throws(() => parseFreeToKeep({}, { now: NOW }), /sem a lista de ofertas/)
})

test('parseFreeToKeep: mobile aceita lista direta e tags Android/iOS', () => {
  const offers = parseFreeToKeep([
    {
      id: 'and',
      title: 'Mesmo Jogo',
      store: 'epic_android',
      url: 'https://freetokeep.gg/a',
      endsAt: new Date(NOW + 2 * DAY).toISOString(),
    },
    {
      id: 'ios',
      title: 'Mesmo Jogo',
      store: 'epic_ios',
      url: 'https://freetokeep.gg/b',
      endsAt: new Date(NOW + DAY).toISOString(),
    },
    {
      id: 'tags',
      title: 'Jogo Móvel',
      store: 'itch',
      url: 'https://freetokeep.gg/c',
      tags: ['Android', 'iOS'],
      endsAt: new Date(NOW + DAY).toISOString(),
    },
  ], { now: NOW })

  assert.equal(offers.length, 3)
  assert.equal(offers[0].platform, 'Android')
  assert.equal(offers[1].platform, 'iOS')
  assert.equal(offers[2].platform, 'Android e iOS')
})

test('mergeOffers: Epic direto tem prioridade e Android+iOS viram uma linha', () => {
  const epicOffers = parseEpicPromotions(epicPayload([
    epicElement({
      price: { totalPrice: { originalPrice: 0, fmtPrice: { originalPrice: '' } } },
    }),
  ]), { now: NOW })
  assert.equal(epicOffers[0].originalPrice, '')

  const ftkOffers = parseFreeToKeep(ftkPayload([
    {
      id: 'dl-pc',
      title: 'Deathloop',
      store: 'epic',
      url: 'https://freetokeep.gg/deathloop',
      imageUrl: 'https://img.example/ftk.jpg',
      originalPrice: '59.99 USD',
      endsAt: new Date(NOW + 4 * DAY).toISOString(),
    },
    {
      id: 'and',
      title: 'Calico',
      store: 'epic_android',
      url: 'https://freetokeep.gg/and',
      endsAt: new Date(NOW + 2 * DAY).toISOString(),
    },
    {
      id: 'ios',
      title: 'Calico',
      store: 'epic_ios',
      url: 'https://freetokeep.gg/ios',
      endsAt: new Date(NOW + DAY).toISOString(),
    },
  ]), { now: NOW })

  const merged = mergeOffers(epicOffers, ftkOffers)
  assert.equal(merged.length, 2)

  const deathloop = merged.find((offer) => offer.title === 'DEATHLOOP')
  assert.equal(deathloop.url, 'https://store.epicgames.com/pt-BR/p/deathloop')
  assert.equal(deathloop.originalPrice, 'US$ 59,99')
  assert.equal(deathloop.endsAt, NOW + DAY)

  const calico = merged.find((offer) => offer.title === 'Calico')
  assert.equal(calico.platform, 'Android e iOS')
  assert.equal(calico.storeLabel, 'Epic (Android e iOS)')
  assert.equal(calico.endsAt, NOW + DAY)
})

test('filterOffers e sortOffers', () => {
  const offers = [
    { id: '1', title: 'B', store: 'epic', state: 'now', endsAt: NOW + 5 * HOUR },
    { id: '2', title: 'A', store: 'gog', state: 'now', endsAt: NOW + HOUR },
    { id: '3', title: 'C', store: 'prime', state: 'now', endsAt: NOW + HOUR },
    { id: '4', title: 'D', store: 'steam', state: 'upcoming', startsAt: NOW + HOUR },
    { id: '5', title: 'E', store: 'other', state: 'now', endsAt: NOW + HOUR },
  ]

  const filtered = filterOffers(offers, { prime: false, other: false })
  assert.deepEqual(filtered.map((offer) => offer.id).sort(), ['1', '2', '4'])

  const sorted = sortOffers(offers).map((offer) => offer.id)
  assert.deepEqual(sorted, ['2', '3', '5', '1', '4'])
})

test('formatPrice', () => {
  assert.equal(formatPrice('59.99 EUR'), '€ 59,99')
  assert.equal(formatPrice('$9.99'), 'US$ 9,99')
  assert.equal(formatPrice('9.99 BRL'), 'R$ 9,99')
  assert.equal(formatPrice('10 GBP'), '£ 10')
  assert.equal(formatPrice('199 JPY'), '199 JPY')
  assert.equal(formatPrice('grátis'), 'grátis')
  assert.equal(formatPrice(''), '')
})

test('formatEndsAt, formatStartsAt e offerMeta', () => {
  assert.equal(formatEndsAt(NOW + 30 * 60 * 1000, NOW), 'termina em 30 min')
  assert.equal(formatEndsAt(NOW + 2 * HOUR, NOW), 'termina em 2 h')
  assert.equal(formatEndsAt(NOW + 3 * DAY, NOW), 'até 29/12')
  assert.equal(formatEndsAt(NOW - 1000, NOW), 'encerrado')
  assert.equal(formatEndsAt(0, NOW), '')

  assert.equal(formatStartsAt(NOW - 1000, NOW), 'disponível')
  assert.equal(formatStartsAt(NOW + 5 * HOUR, NOW), 'começa em 5 h')
  assert.equal(formatStartsAt(NOW + 2 * DAY, NOW), 'começa em 28/12')
  assert.equal(formatStartsAt(0, NOW), '')

  const meta = offerMeta({
    storeLabel: 'Epic Games',
    platform: 'PC',
    originalPrice: 'R$ 59,99',
    state: 'now',
    endsAt: NOW + 2 * HOUR,
  }, NOW)
  assert.equal(meta, 'Epic Games · PC · R$ 59,99 · termina em 2 h')

  const upcomingMeta = offerMeta({
    storeLabel: 'Steam',
    platform: 'PC',
    originalPrice: '',
    state: 'upcoming',
    startsAt: NOW + 5 * HOUR,
  }, NOW)
  assert.equal(upcomingMeta, 'Steam · PC · começa em 5 h')
})
