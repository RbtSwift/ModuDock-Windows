/*
 * ModuDock — Módulo Jogos Grátis: fontes e normalização.
 *
 * Sem widgets e sem GI de propósito: o módulo (freeGames.js) e um teste com
 * `gjs` puro importam só este arquivo.
 *
 * Fontes, todas sem chave:
 *  - Epic Games: o mesmo endereço que a página "Jogos grátis" do site usa
 *    (freeGamesPromotions, pt-BR/BR). Traz o que está grátis agora e o que
 *    entra em breve, com data de início e fim. Não é documentado pela Epic.
 *  - freetokeep.gg: agregador público (/api/v1/offers) que lista ofertas
 *    "grátis para ficar" da Epic (PC, Android e iOS), Prime Gaming, GOG,
 *    Steam, itch.io, Ubisoft Connect, Stove e outras. Não cobre chaves com
 *    tarefa; o Prime aparece no aviso, mas resgatar pede assinatura Prime.
 *
 * O freetokeep.gg devolve `url` apontando para a página dele (com o botão de
 * resgate e o prazo). Para a Epic PC, o link direto da loja vem da própria Epic
 * e tem prioridade; o preço original, quando o freetokeep.gg conhece o mesmo
 * título, completa o item da Epic.
 */

export const EPIC_URL =
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions'
export const FREE_TO_KEEP_URL = 'https://freetokeep.gg/api/v1/offers'

/* Lojas/plataformas que o usuário escolhe em Preferências → Módulos Extras. */
export const STORE_FILTERS = [
  { key: 'epic', label: 'Epic Games (PC)', description: 'Jogos grátis semanais da Epic' },
  { key: 'prime', label: 'Prime Gaming', description: 'Exige assinatura Amazon Prime para resgatar' },
  { key: 'gog', label: 'GOG', description: 'Jogos grátis para ficar (DRM-free)' },
  { key: 'steam', label: 'Steam', description: 'Chaves e jogos grátis para ficar' },
  { key: 'mobile', label: 'Mobile (Android e iOS)', description: 'Epic mobile; na Epic, iOS só na União Europeia' },
  { key: 'other', label: 'Outras lojas', description: 'itch.io, Ubisoft Connect, Stove e outras' },
]

/* Código de loja do freetokeep.gg → grupo de filtro. */
const STORE_GROUPS = {
  epic: 'epic',
  epic_pc: 'epic',
  prime: 'prime',
  gog: 'gog',
  steam: 'steam',
  epic_android: 'mobile',
  epic_ios: 'mobile',
  android: 'mobile',
  ios: 'mobile',
  ubisoft: 'other',
  itch: 'other',
  itchio: 'other',
  stove: 'other',
  'drm-free': 'other',
  freetokeep: 'other',
}

const FTK_LABELS = {
  epic: 'Epic Games',
  epic_pc: 'Epic Games',
  epic_android: 'Epic (Android)',
  epic_ios: 'Epic (iOS)',
  android: 'Mobile (Android)',
  ios: 'Mobile (iOS)',
  prime: 'Prime Gaming',
  gog: 'GOG',
  steam: 'Steam',
  ubisoft: 'Ubisoft Connect',
  itch: 'itch.io',
  itchio: 'itch.io',
  stove: 'Stove',
  'drm-free': 'DRM-free',
}

/* --------------------------------------------------------------- utilidades */

function text(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function normalizeTitle(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function toMillis(value) {
  if (value === null || value === undefined || value === '') return 0
  const ms = typeof value === 'number' ? value : Date.parse(String(value))
  return Number.isFinite(ms) && ms > 0 ? ms : 0
}

function pad(value) {
  return String(value).padStart(2, '0')
}

function formatDate(ts, now) {
  const date = new Date(ts)
  const current = new Date(now)
  const day = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`
  return date.getFullYear() === current.getFullYear()
    ? day
    : `${day}/${date.getFullYear()}`
}

/* ------------------------------------------------------------------ URLs */

export function epicPromotionsUrl(locale = 'pt-BR', country = 'BR') {
  return `${EPIC_URL}?locale=${encodeURIComponent(locale)}&country=${encodeURIComponent(country)}&allowCountries=${encodeURIComponent(country)}`
}

export function freeToKeepUrl(limit = 200) {
  const value = Math.min(200, Math.max(1, Number(limit) || 200))
  return `${FREE_TO_KEEP_URL}?limit=${value}`
}

/** O `productSlug` da Epic às vezes vem "[]" ou vazio (ex.: jogo misterioso). */
function epicStoreUrl(slug) {
  const value = text(slug)
  if (value && value !== '[]' && value.toLowerCase() !== 'null' && !/\s/.test(value))
    return `https://store.epicgames.com/pt-BR/p/${value}`

  return 'https://store.epicgames.com/pt-BR/free-games'
}

/* ---------------------------------------------------------------- Epic */

function flattenWindows(groups) {
  const windows = []
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const window of Array.isArray(group?.promotionalOffers) ? group.promotionalOffers : []) {
      windows.push({
        start: toMillis(window?.startDate),
        end: toMillis(window?.endDate),
      })
    }
  }
  return windows
}

function windowState(window, now) {
  if (window.start && now < window.start) return 'upcoming'
  if (window.end && now >= window.end) return 'expired'
  return 'now'
}

function epicImage(element) {
  const images = Array.isArray(element?.keyImages) ? element.keyImages : []
  const preferred = ['OfferImageWide', 'DieselStoreFrontWide', 'OfferImageTall', 'Thumbnail']
  for (const type of preferred) {
    const found = images.find((image) => image?.type === type && image?.url)
    if (found) return text(found.url)
  }
  const any = images.find((image) => image?.url)
  return any ? text(any.url) : ''
}

function epicPrice(element) {
  const total = element?.price?.totalPrice
  const original = Number(total?.originalPrice)
  if (!Number.isFinite(original) || original <= 0) return ''

  const fmt = text(total?.fmtPrice?.originalPrice)
  if (!fmt) return ''

  const currency = text(total?.currencyCode)
  // O fmtPrice pode já trazer o símbolo ("R$ 59,99"); só completa a moeda
  // quando ele é só o número ("59,99").
  if (/[^\d.,\s]/.test(fmt)) return fmt
  return currency ? `${fmt} ${currency}` : fmt
}

/**
 * Normaliza a resposta do freeGamesPromotions.
 * Devolve ofertas com `state: 'now' | 'upcoming'`; a promoção encerrada fica
 * de fora. Lança se a resposta não tiver a lista (ex.: bloqueio ou mudança).
 */
export function parseEpicPromotions(data, { now = Date.now() } = {}) {
  const elements = data?.data?.Catalog?.searchStore?.elements
  if (!Array.isArray(elements))
    throw new Error('Resposta do Epic sem a lista de promoções.')

  const offers = []

  for (const element of elements) {
    const promotions = element?.promotions
    if (!promotions) continue

    const current = flattenWindows(promotions.promotionalOffers)
      .filter((window) => windowState(window, now) === 'now')
    const upcoming = flattenWindows(promotions.upcomingPromotionalOffers)
      .filter((window) => windowState(window, now) === 'upcoming')
      .sort((a, b) => (a.start || Infinity) - (b.start || Infinity))

    const currentWindow = current[0]
    const nextWindow = upcoming[0]
    if (!currentWindow && !nextWindow) continue

    const title = text(element.title)
    if (!title) continue

    const slug = element.productSlug
    const id = text(element.id) || text(slug) || normalizeTitle(title)

    offers.push({
      id: `epic:${id}`,
      title,
      store: 'epic',
      storeLabel: 'Epic Games',
      platform: 'PC',
      url: epicStoreUrl(slug),
      imageUrl: epicImage(element),
      originalPrice: epicPrice(element),
      description: text(element.description).slice(0, 200),
      startsAt: currentWindow ? currentWindow.start : nextWindow.start,
      endsAt: currentWindow ? currentWindow.end : nextWindow.end,
      state: currentWindow ? 'now' : 'upcoming',
      source: 'epic',
    })
  }

  return offers
}

/* -------------------------------------------------------- freetokeep.gg */

function ftkGroup(code) {
  return STORE_GROUPS[code] ?? 'other'
}

function ftkPlatform(code, group, tags) {
  if (code === 'epic_android' || code === 'android') return 'Android'
  if (code === 'epic_ios' || code === 'ios') return 'iOS'

  const list = (Array.isArray(tags) ? tags : []).map((tag) => String(tag).toLowerCase())
  const android = list.includes('android')
  const ios = list.includes('ios')
  if (android && ios) return 'Android e iOS'
  if (android) return 'Android'
  if (ios) return 'iOS'
  if (group === 'mobile') return ''
  return 'PC'
}

function ftkLabel(code, group, platform, fallback = '') {
  if (FTK_LABELS[code]) return FTK_LABELS[code]
  if (group === 'mobile') return platform ? `Mobile (${platform})` : 'Mobile'
  return text(fallback) || 'Outra loja'
}

/**
 * Normaliza a resposta do /api/v1/offers do freetokeep.gg.
 * Ofertas que já terminaram ficam de fora; `startsAt` no futuro vira
 * `state: 'upcoming'`.
 */
export function parseFreeToKeep(data, { now = Date.now() } = {}) {
  const items = Array.isArray(data?.items)
    ? data.items
    : Array.isArray(data) ? data : null
  if (!items)
    throw new Error('Resposta do freetokeep.gg sem a lista de ofertas.')

  const offers = []
  const seen = new Set()

  for (const raw of items) {
    const title = text(raw?.title)
    if (!title) continue

    const code = text(raw?.store).toLowerCase()
    const group = ftkGroup(code)
    const id = text(raw?.id) || `${code}:${normalizeTitle(title)}`
    if (seen.has(id)) continue
    seen.add(id)

    const startsAt = toMillis(raw?.startsAt)
    const endsAt = toMillis(raw?.endsAt)
    if (endsAt && endsAt <= now) continue

    const platform = ftkPlatform(code, group, raw?.tags)
    const upcoming = startsAt && startsAt > now

    offers.push({
      id: `ftk:${id}`,
      title,
      store: group,
      storeLabel: ftkLabel(code, group, platform, raw?.storeLabel),
      platform,
      url: text(raw?.url),
      imageUrl: text(raw?.imageUrl ?? raw?.image),
      originalPrice: formatPrice(raw?.originalPrice),
      description: text(raw?.description).slice(0, 200),
      startsAt,
      endsAt,
      state: upcoming ? 'upcoming' : 'now',
      source: 'freetokeep',
    })
  }

  return offers
}

/* ----------------------------------------------------------- formatação */

/** "59.99 EUR" → "€ 59,99"; "$9.99" → "US$ 9,99"; texto desconhecido fica como veio. */
export function formatPrice(value) {
  const raw = text(value)
  if (!raw) return ''

  let amount = ''
  let currency = ''

  const code = /^([0-9]+(?:[.,][0-9]+)?)\s*([A-Za-z]{3})$/.exec(raw)
  if (code) {
    amount = code[1]
    currency = code[2].toUpperCase()
  } else {
    const dollar = /^\$\s*([0-9]+(?:[.,][0-9]+)?)$/.exec(raw) ??
      /^([0-9]+(?:[.,][0-9]+)?)\s*\$/.exec(raw)
    if (dollar) {
      amount = dollar[1]
      currency = 'USD'
    }
  }

  if (!amount) return raw

  const [integer, decimals = ''] = amount.replace(',', '.').split('.')
  const formatted = decimals
    ? `${integer},${decimals.padEnd(2, '0').slice(0, 2)}`
    : integer

  const symbols = { USD: 'US$', EUR: '€', GBP: '£', BRL: 'R$' }
  const symbol = symbols[currency]
  return symbol ? `${symbol} ${formatted}` : `${formatted} ${currency}`
}

/** "termina em 2 h", "termina em 40 min", "até 31/12" ou "encerrado". */
export function formatEndsAt(endsAt, now = Date.now()) {
  if (!endsAt) return ''
  const diff = endsAt - now
  if (diff <= 0) return 'encerrado'
  if (diff < 60 * 60 * 1000)
    return `termina em ${Math.max(1, Math.round(diff / 60000))} min`
  if (diff < 24 * 60 * 60 * 1000)
    return `termina em ${Math.round(diff / 3600000)} h`
  return `até ${formatDate(endsAt, now)}`
}

/** "começa em 5 h", "começa em 27/12" ou "disponível". */
export function formatStartsAt(startsAt, now = Date.now()) {
  if (!startsAt) return ''
  const diff = startsAt - now
  if (diff <= 0) return 'disponível'
  if (diff < 24 * 60 * 60 * 1000)
    return `começa em ${Math.max(1, Math.round(diff / 3600000))} h`
  return `começa em ${formatDate(startsAt, now)}`
}

/** Linha secundária do item: loja · plataforma · valor · prazo. */
export function offerMeta(offer, now = Date.now()) {
  const parts = [offer.storeLabel, offer.platform, offer.originalPrice].filter(Boolean)
  const when = offer.state === 'upcoming'
    ? formatStartsAt(offer.startsAt, now)
    : formatEndsAt(offer.endsAt, now)
  if (when) parts.push(when)
  return parts.join(' · ')
}

/* ------------------------------------------------------------- combinção */

function mergeKey(offer) {
  const title = normalizeTitle(offer.title)
  // Mobile: Android e iOS do mesmo jogo viram uma linha só ("Android e iOS").
  if (offer.store === 'mobile') return `mobile|${title}`
  if (offer.store === 'other') return `other|${offer.storeLabel}|${title}`
  return `${offer.store}|${title}`
}

/**
 * Junta as duas fontes sem repetir jogo:
 *  - Epic direto ganha do freetokeep.gg para o mesmo título (link da loja e
 *    janela oficial), mas aproveita o preço original que o agregador tiver;
 *  - Epic Android + Epic iOS do mesmo jogo viram um item com as duas
 *    plataformas e o prazo mais curto.
 */
export function mergeOffers(epicOffers = [], ftkOffers = []) {
  const byKey = new Map()

  const add = (offer, preferred = false) => {
    if (!offer?.title) return

    const key = mergeKey(offer)
    const existing = byKey.get(key)

    if (!existing) {
      byKey.set(key, { ...offer })
      return
    }

    if (preferred) {
      byKey.set(key, {
        ...offer,
        originalPrice: offer.originalPrice || existing.originalPrice,
        imageUrl: offer.imageUrl || existing.imageUrl,
        description: offer.description || existing.description,
        startsAt: offer.startsAt || existing.startsAt,
        endsAt: offer.endsAt || existing.endsAt,
      })
      return
    }

    if (!existing.originalPrice && offer.originalPrice) existing.originalPrice = offer.originalPrice
    if (!existing.imageUrl && offer.imageUrl) existing.imageUrl = offer.imageUrl
    if (!existing.description && offer.description) existing.description = offer.description

    if (existing.store === 'mobile') {
      const platforms = new Set(
        [existing.platform, offer.platform]
          .filter(Boolean)
          .flatMap((value) => value.split(' e ')),
      )
      if (platforms.size > 1) {
        const order = ['Android', 'iOS']
        existing.platform = [...platforms]
          .sort((a, b) => order.indexOf(a) - order.indexOf(b))
          .join(' e ')
        existing.storeLabel = 'Epic (Android e iOS)'
      }
    }

    if (existing.state === 'upcoming' && offer.state === 'now') existing.state = 'now'
    if (existing.state === 'now' && offer.state === 'now' && offer.endsAt) {
      existing.endsAt = existing.endsAt
        ? Math.min(existing.endsAt, offer.endsAt)
        : offer.endsAt
    }
  }

  // O freetokeep.gg entra primeiro; a Epic direto entra depois, com prioridade.
  for (const offer of ftkOffers) add(offer)
  for (const offer of epicOffers) add(offer, true)

  return [...byKey.values()]
}

/** Aplica os interruptores de loja/plataforma. `enabled` usa as chaves de STORE_FILTERS. */
export function filterOffers(offers = [], enabled = {}) {
  return offers.filter((offer) => {
    if (Object.prototype.hasOwnProperty.call(enabled, offer.store) && !enabled[offer.store])
      return false
    return true
  })
}

/** "Grátis agora" primeiro (prazo mais curto na frente) e "Em breve" depois. */
export function sortOffers(offers = []) {
  return [...offers].sort((a, b) => {
    if (a.state !== b.state) return a.state === 'now' ? -1 : 1

    const aTime = a.state === 'now'
      ? (a.endsAt || Infinity)
      : (a.startsAt || Infinity)
    const bTime = b.state === 'now'
      ? (b.endsAt || Infinity)
      : (b.startsAt || Infinity)
    if (aTime !== bTime) return aTime - bTime

    return a.title.localeCompare(b.title, 'pt-BR')
  })
}
