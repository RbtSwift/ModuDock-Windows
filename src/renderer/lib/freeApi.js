/*
 * ModuDock — cliente da API grátis do freeapi.so (Monid, provedor "sft").
 *
 * Uma chave só dá acesso aos endpoints /free/ de Reddit, TikTok e YouTube
 * (busca, perfis, vídeos, canais, comentários e transcrições) a $0 por
 * chamada. O limite grátis é de 50 chamadas por hora e 200 por dia, por
 * espaço de trabalho, compartilhado entre os três serviços.
 *
 * O formato do input de cada endpoint vem do próprio catálogo (POST
 * /v1/inspect, que é grátis): o nome do campo muda de um endpoint para outro
 * ("video", "url", "channel", "subreddit"...), então montamos o corpo a partir
 * do schema em vez de adivinhar. As chamadas levam `maxCost: 0`, então nunca
 * gastam saldo: ou são grátis, ou o gateway recusa.
 *
 * Sem widgets de propósito: as Preferências importam este arquivo para o botão
 * "Verificar", o Shell para o Player e o Leitor RSS.
 */

import { http } from './http.js'

const API_URL = 'https://api.monid.ai/v1'
const PROVIDER = 'sft'
const MAX_COST = 0
const REQUEST_TTL_SECONDS = 6 * 3600
/* Vídeo público fixo, só para o botão "Verificar" gastar 1 chamada grátis. */
const TEST_VIDEO_ID = 'dQw4w9WgXcQ'

/* Quantas vezes cada endpoint foi inspecionado neste processo. O schema do
 * catálogo não muda de um usuário para outro; vale para toda a sessão. */
const INSPECT_CACHE = new Map()

const QUERY_NAMES = ['query', 'q', 'keyword', 'keywords', 'search', 'searchquery', 'term', 'text']
const HANDLE_NAMES = [
  'handle', 'username', 'user', 'account', 'subreddit', 'channel',
  'channelhandle', 'name', 'profile', 'channelid', 'url', 'id',
]
const TARGET_NAMES = [
  'video', 'post', 'url', 'videourl', 'posturl', 'link', 'id', 'videoid', 'postid',
]
const LIMIT_NAMES = ['limit', 'count', 'maxresults', 'max', 'num', 'size', 'maxitems']
const LANGUAGE_NAMES = ['language', 'lang']
const LIST_KEYS = ['posts', 'videos', 'items', 'results', 'data', 'comments', 'reels', 'people']
const URLISH_RE = /(url|link)$/i
const IDISH_RE = /id$/i

const PLATFORM_NAMES = { reddit: 'Reddit', tiktok: 'TikTok', youtube: 'YouTube' }

export class FreeApiError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.name = 'FreeApiError'
    this.status = status
  }
}

/* --------------------------------------------------------------- utilidades */

function jsonDetail(error) {
  const raw = String(error?.message ?? '')
  const match = /respondeu \d{3}:\s*(.*)$/s.exec(raw)
  if (!match) return ''

  const body = match[1].trim()
  if (!body) return ''

  try {
    const parsed = JSON.parse(body)
    const message =
      parsed?.message ??
      parsed?.error?.message ??
      parsed?.error?.errors?.[0]?.message ??
      parsed?.providerResponse?.error?.message ??
      parsed?.providerResponse?.error ??
      parsed?.errorCode ??
      ''
    if (message) return String(message).slice(0, 180)
  } catch {
    /* corpo cortado pelo cliente HTTP: devolve o texto cru */
  }

  return body.replace(/\s+/g, ' ').slice(0, 180)
}

/** Mensagem em pt-BR para qualquer falha do freeapi.so. */
export function describeFreeApiError(error) {
  if (error instanceof FreeApiError) return error.message

  const status = Number(error?.status ?? 0)
  const detail = jsonDetail(error)
  const tail = detail ? ` Detalhe: ${detail}` : ''

  if (status === 401 || status === 403)
    return `O freeapi.so recusou a chave (HTTP ${status}). Confira se copiou a chave completa de freeapi.so.${tail}`

  if (status === 429)
    return `O freeapi.so atingiu o limite grátis (50 chamadas por hora e 200 por dia). Tente de novo mais tarde.${tail}`

  if (status === 400)
    return `O freeapi.so recusou a consulta (HTTP 400).${tail}`

  if (status === 404)
    return `O freeapi.so não encontrou o conteúdo pedido (HTTP 404).${tail}`

  if (status >= 500)
    return `O freeapi.so está fora do ar agora (HTTP ${status}). Tente de novo mais tarde.${tail}`

  return error?.message ?? 'Não foi possível falar com o freeapi.so.'
}

/** "https://youtube.com/watch?v=…", "youtu.be/…", "/shorts/…" ou o id → id. */
export function youtubeVideoIdFrom(...values) {
  for (const value of values) {
    const text = String(value ?? '')
    const match = /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/|\/live\/|\/vi\/)([\w-]{11})/.exec(text)
    if (match) return match[1]
    if (/^[\w-]{11}$/.test(text.trim())) return text.trim()
  }

  return ''
}

/** O nome puro em @nome, r/nome, u/nome ou num link de perfil. */
export function handleOf(value) {
  let text = String(value ?? '').trim()
  if (!text) return ''

  text = text.replace(/^(?:reddit|tiktok|youtube)\s*:\s*/i, '')

  const looksLikeUrl = /^https?:\/\//i.test(text) ||
    /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|reddit\.com|tiktok\.com)\//i.test(text)

  if (looksLikeUrl) {
    const clean = text
      .replace(/^https?:\/\//i, '')
      .replace(/^(?:www\.|m\.)/i, '')
      .split(/[?#]/)[0]
    const [host, ...rest] = clean.split('/')
    const parts = rest.filter(Boolean)

    if (/youtube\.com$|youtu\.be$/i.test(host)) {
      if (parts[0]?.startsWith('@')) return parts[0].slice(1)
      if (['channel', 'c', 'user'].includes((parts[0] ?? '').toLowerCase()) && parts[1])
        return parts[1]
      return (parts[0] ?? '').replace(/^@/, '')
    }

    if (/reddit\.com$/i.test(host)) {
      if (['r', 'u', 'user'].includes((parts[0] ?? '').toLowerCase()) && parts[1])
        return parts[1]
      return (parts[0] ?? '').replace(/^@/, '')
    }

    return (parts[0] ?? '').replace(/^@/, '')
  }

  return text.replace(/^\/?[ru]\//i, '').replace(/^@+/, '').replace(/\/+$/, '')
}

/** O id de um post/vídeo dentro de um link, quando o endpoint pede o id. */
export function postIdOf(platform, url) {
  const text = String(url ?? '').trim()
  if (!text) return ''

  if (platform === 'youtube') return youtubeVideoIdFrom(text)

  if (platform === 'tiktok')
    return /\/video\/(\d+)/.exec(text)?.[1] ?? ''

  if (platform === 'reddit')
    return /\/comments\/([a-z0-9]+)/i.exec(text)?.[1] ?? ''

  return ''
}

function profileUrl(platform, handle) {
  if (!handle) return ''
  if (platform === 'youtube')
    return /^UC[\w-]{16,}$/.test(handle)
      ? `https://youtube.com/channel/${handle}`
      : `https://youtube.com/@${handle.replace(/^@/, '')}`
  if (platform === 'reddit') return `https://www.reddit.com/r/${handle}`
  if (platform === 'tiktok') return `https://www.tiktok.com/@${handle.replace(/^@/, '')}`
  return ''
}

function postUrlOf(platform, id) {
  if (!id) return ''
  if (platform === 'youtube') return `https://www.youtube.com/watch?v=${id}`
  if (platform === 'reddit') return `https://www.reddit.com/comments/${id}/`
  return ''
}

function freeApiUrl(platform, ident) {
  return `freeapi://${platform}/${ident}`
}

/**
 * Lê uma chave canônica `freeapi://reddit/nome`, `freeapi://tiktok/@nome` ou
 * `freeapi://youtube/@canal|UC…`. Devolve `{ platform, name, handle, source }`
 * ou null.
 */
export function parseFreeApiSource(value) {
  const match = /^freeapi:\/\/(reddit|tiktok|youtube)\/(.+)$/i.exec(String(value ?? '').trim())
  if (!match) return null

  const platform = match[1].toLowerCase()
  let name = match[2]
  try {
    name = decodeURIComponent(name)
  } catch {
    /* nome já vem sem escape */
  }
  name = name.replace(/^@/, '').replace(/\/+$/, '')
  if (!name) return null

  const handle =
    platform === 'reddit' ? name
      : platform === 'youtube' && /^UC[\w-]{16,}$/.test(name) ? name
        : `@${name}`

  return { platform, name, handle, source: freeApiUrl(platform, handle) }
}

/**
 * Entende os atalhos digitados no Leitor RSS: `r/nome`, `tiktok:@usuario`,
 * `youtube:@canal` e links de perfil dessas redes. Devolve a chave canônica
 * `freeapi://…` ou '' quando não é um atalho (aí é tratado como URL normal).
 */
export function freeApiShortcut(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''

  const canonical = parseFreeApiSource(raw)
  if (canonical) return canonical.source

  const tag = /^(reddit|tiktok|youtube)\s*:\s*(.+)$/i.exec(raw)
  if (tag) {
    const platform = tag[1].toLowerCase()
    const rest = tag[2].trim()
    if (platform === 'reddit') {
      const name = rest.replace(/^\/?r\//i, '').replace(/^@+/, '').replace(/\/+$/, '')
      return name ? freeApiUrl('reddit', name) : ''
    }
    const name = rest.replace(/^@+/, '').replace(/\/+$/, '')
    if (!name) return ''
    if (platform === 'youtube' && /^UC[\w-]{16,}$/.test(name)) return freeApiUrl('youtube', name)
    return freeApiUrl(platform, `@${name}`)
  }

  const sub = /^\/?r\/([\w-]+)$/.exec(raw)
  if (sub) return freeApiUrl('reddit', sub[1])

  const clean = raw
    .replace(/^https?:\/\//i, '')
    .replace(/^(?:www\.|m\.)/i, '')
    .split(/[?#]/)[0]
  const [host, ...rest] = clean.split('/')
  const parts = rest.filter(Boolean)

  if (/^reddit\.com$/i.test(host) && (parts[0] ?? '').toLowerCase() === 'r' && parts[1])
    return /\.rss$/i.test(clean) ? '' : freeApiUrl('reddit', parts[1])

  if (/^tiktok\.com$/i.test(host) && parts[0]?.startsWith('@') &&
      !['video', 'live'].includes((parts[1] ?? '').toLowerCase()))
    return freeApiUrl('tiktok', parts[0])

  if (/^youtube\.com$/i.test(host)) {
    if (parts[0]?.startsWith('@')) return freeApiUrl('youtube', parts[0])
    if ((parts[0] ?? '').toLowerCase() === 'channel' && parts[1])
      return freeApiUrl('youtube', parts[1])
    if (['c', 'user'].includes((parts[0] ?? '').toLowerCase()) && parts[1])
      return freeApiUrl('youtube', `@${parts[1]}`)
  }

  return ''
}

/** Nome legível da fonte freeapi, usado como título do feed no Leitor RSS. */
export function freeApiSourceTitle(parsed, fallback = '') {
  if (!parsed) return fallback
  const label =
    parsed.platform === 'reddit' ? `r/${parsed.name}`
      : parsed.platform === 'youtube' ? parsed.handle
        : parsed.handle
  return `${label} · ${PLATFORM_NAMES[parsed.platform] ?? parsed.platform}`
}

/* ------------------------------------------------------- schema do endpoint */

/** Campos de input que o /v1/inspect reportou para o endpoint. */
export function fieldsOf(detail) {
  const out = []

  const collect = (part, schema) => {
    if (!schema || typeof schema !== 'object') return
    const props = schema.properties
    if (!props || typeof props !== 'object') return
    const required = Array.isArray(schema.required) ? schema.required : []

    for (const [key, spec] of Object.entries(props)) {
      if (spec && typeof spec === 'object')
        out.push({ part, key, spec, required: required.includes(key) })
    }
  }

  if (detail?.input && typeof detail.input === 'object') {
    for (const part of ['body', 'queryParams', 'pathParams']) collect(part, detail.input[part])
    if (out.length === 0 && detail.input.properties) collect('body', detail.input)
  }

  if (out.length === 0 && detail?.inputSchema && typeof detail.inputSchema === 'object') {
    const schema = detail.inputSchema
    if (schema.properties?.body?.properties) {
      for (const part of ['body', 'queryParams', 'pathParams']) collect(part, schema.properties[part])
    } else {
      collect('body', schema)
    }
  }

  return out
}

function kindOf(spec) {
  const kind = spec?.type
  return String(Array.isArray(kind) ? kind[0] ?? 'string' : kind ?? 'string')
}

function examplesOf(spec) {
  return [
    spec?.description,
    spec?.example,
    spec?.pattern,
    spec?.default,
    ...(Array.isArray(spec?.examples) ? spec.examples : []),
  ]
    .filter((part) => typeof part === 'string' || typeof part === 'number')
    .join(' ')
}

function fitValue(spec, value) {
  const kind = kindOf(spec)
  if (kind === 'array') return [value]
  if ((kind === 'integer' || kind === 'number') && typeof value === 'string' && /^\d+$/.test(value))
    return Number.parseInt(value, 10)
  return value
}

/**
 * Monta o `input` no formato que o /v1/run espera, a partir do schema do
 * endpoint. `params` traz `role` ('query' | 'handle' | 'target'), `platform`,
 * `query`/`handle`/`url`/`id` e, opcionalmente, `limit` e `language`.
 */
export function buildRunInput(detail, params = {}) {
  const fields = fieldsOf(detail)
  if (fields.length === 0)
    throw new FreeApiError('O freeapi.so não informou os campos de entrada deste endpoint.')

  const role = params.role ?? 'query'
  const platform = params.platform ?? 'youtube'
  const byName = new Map(fields.map((field) => [field.key.toLowerCase(), field]))

  const query = String(params.query ?? '').trim()
  const handle = handleOf(params.handle ?? params.url ?? '')
  const url = String(params.url ?? '').trim()
  const id = String(params.id ?? '').trim() || postIdOf(platform, url)

  const valueFor = (field) => {
    const key = field.key

    if (role === 'query') return query || null

    if (role === 'handle') {
      if (!handle) return null
      if (URLISH_RE.test(key)) return profileUrl(platform, handle) || null
      const withAt = examplesOf(field.spec).includes('@') && platform !== 'reddit'
      return withAt ? `@${handle}` : handle
    }

    if (URLISH_RE.test(key)) return url || postUrlOf(platform, id) || null
    if (IDISH_RE.test(key)) return id || null
    return id || url || null
  }

  let main = null
  const names = role === 'query' ? QUERY_NAMES : role === 'handle' ? HANDLE_NAMES : TARGET_NAMES

  for (const name of names) {
    const field = byName.get(name)
    if (field && valueFor(field) !== null) {
      main = field
      break
    }
  }

  if (!main) {
    const strings = fields.filter((field) => ['string', 'array'].includes(kindOf(field.spec)))
    const needed = strings.filter((field) => field.required)
    const only = needed.length === 1 ? needed[0] : strings.length === 1 ? strings[0] : null
    if (only && valueFor(only) !== null) main = only
  }

  if (!main)
    throw new FreeApiError('O freeapi.so não informou um campo para o valor pedido. Tente de novo mais tarde.')

  const out = { [main.part]: { [main.key]: fitValue(main.spec, valueFor(main)) } }

  const put = (nameList, value) => {
    const field = nameList
      .map((name) => byName.get(name))
      .find((candidate) => candidate && candidate !== main)
    if (!field || value === null || value === undefined || value === '') return

    const options = field.spec?.enum
    if (Array.isArray(options) && options.length > 0 && !options.includes(value)) return

    const part = (out[field.part] ??= {})
    part[field.key] = fitValue(field.spec, value)
  }

  if (Number.isInteger(params.limit) && params.limit > 0) {
    const field = LIMIT_NAMES.map((name) => byName.get(name)).find((candidate) => candidate && candidate !== main)
    const top = field?.spec?.maximum
    const limit = typeof top === 'number' ? Math.min(params.limit, Math.trunc(top)) : params.limit
    put(LIMIT_NAMES, limit)
  }

  const language = String(params.language ?? '').trim().slice(0, 12)
  if (language) put(LANGUAGE_NAMES, language)

  for (const field of fields) {
    if (!field.required || field.key in (out[field.part] ?? {})) continue

    let value = field.spec?.default ?? null
    const options = field.spec?.enum
    if (value === null && Array.isArray(options) && options.length > 0) value = options[0]
    if (value === null && LANGUAGE_NAMES.includes(field.key.toLowerCase())) value = 'en'
    if (value === null && LIMIT_NAMES.includes(field.key.toLowerCase())) {
      const top = field.spec?.maximum
      value = typeof top === 'number' && top >= 1 ? Math.min(Math.trunc(top), 20) : 20
    }
    if (value === null)
      throw new FreeApiError(`O freeapi.so pede o campo "${field.key}" e não foi possível preenchê-lo.`)

    out[field.part] ??= {}
    out[field.part][field.key] = fitValue(field.spec, value)
  }

  return out
}

/** A lista de registros de uma resposta (posts, videos, items, results…). */
export function rowsOf(output, depth = 0) {
  if (Array.isArray(output)) return output.filter((row) => row && typeof row === 'object')
  if (!output || typeof output !== 'object' || depth > 2) return []

  for (const key of LIST_KEYS) {
    const value = output[key]
    if (Array.isArray(value)) return value.filter((row) => row && typeof row === 'object')
  }

  let longest = null
  for (const value of Object.values(output)) {
    if (!Array.isArray(value)) continue
    if (value.some((row) => row && typeof row === 'object') &&
        (!longest || value.length > longest.length))
      longest = value
  }
  if (longest) return longest.filter((row) => row && typeof row === 'object')

  for (const value of Object.values(output)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const rows = rowsOf(value, depth + 1)
    if (rows.length > 0) return rows
  }

  return []
}

/* ------------------------------------------------------------------ cliente */

export class FreeApiClient {
  constructor(apiKey = '') {
    this._key = String(apiKey ?? '').trim()
  }

  get configured() {
    return Boolean(this._key)
  }

  async _post(path, payload, { ttl = 0, cancellable } = {}) {
    if (!this._key)
      throw new FreeApiError('Informe a chave do freeapi.so nas Preferências.')

    try {
      return await http.fetchJson(`${API_URL}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this._key}`,
          Accept: 'application/json',
        },
        contentType: 'application/json',
        body: JSON.stringify(payload),
        ttl,
        cancellable,
      })
    } catch (error) {
      throw new FreeApiError(describeFreeApiError(error), Number(error?.status ?? 0))
    }
  }

  /** Schema do endpoint (grátis, sem consumir o limite grátis). */
  async inspect(endpoint, { cancellable } = {}) {
    if (INSPECT_CACHE.has(endpoint)) return INSPECT_CACHE.get(endpoint)

    const detail = await this._post('/inspect', { provider: PROVIDER, endpoint }, { ttl: 0, cancellable })
    INSPECT_CACHE.set(endpoint, detail)
    return detail
  }

  /**
   * Executa um endpoint /free/ com `maxCost: 0`. Devolve o `output` ou `null`
   * quando o conteúdo não existe (404, que não gasta cota).
   */
  async run(endpoint, params, { ttl = 0, cancellable } = {}) {
    const detail = await this.inspect(endpoint, { cancellable })
    const input = buildRunInput(detail, params)

    let data
    try {
      data = await this._post(
        '/run',
        { provider: PROVIDER, endpoint, maxCost: MAX_COST, input },
        { ttl, cancellable },
      )
    } catch (error) {
      if (error instanceof FreeApiError && error.status === 404) return null
      throw error
    }

    if (data?.status === 'BLOCKED')
      throw new FreeApiError('O freeapi.so bloqueou a chamada (limite grátis ou orçamento da conta).')

    const httpStatus = Number(data?.providerResponse?.httpStatus ?? 200)
    if (httpStatus === 404) return null

    if (httpStatus === 429)
      throw new FreeApiError('O freeapi.so atingiu o limite grátis (50 chamadas por hora e 200 por dia). Tente de novo mais tarde.', 429)

    if (httpStatus >= 400) {
      const detailMessage =
        data?.providerResponse?.error?.message ??
        data?.providerResponse?.error ??
        `HTTP ${httpStatus}`
      throw new FreeApiError(
        `O freeapi.so recusou a consulta (HTTP ${httpStatus}). Detalhe: ${String(detailMessage).slice(0, 180)}`,
        httpStatus,
      )
    }

    if (data?.status && data.status !== 'COMPLETED')
      throw new FreeApiError(`A consulta ao freeapi.so terminou como ${data.status}.`)

    return data?.output ?? null
  }

  /** Consulta mínima que só uma chave válida responde (1 chamada grátis). */
  async validate() {
    const output = await this.youtubeVideo(TEST_VIDEO_ID, { ttl: 0 })
    if (!output?.title)
      throw new FreeApiError('O freeapi.so respondeu, mas sem o vídeo de teste — confira se a chave é a certa.')

    return {
      message: `Chave válida — o freeapi.so respondeu (${output.title}).`,
    }
  }

  /* ------------------------------------------------- despesas do YouTube */

  async youtubeVideo(videoRef, { ttl = REQUEST_TTL_SECONDS, cancellable } = {}) {
    const id = youtubeVideoIdFrom(videoRef)
    const url = String(videoRef ?? '').trim()
    return this.run(
      '/free/youtube/video',
      { role: 'target', platform: 'youtube', id, url: url || postUrlOf('youtube', id) },
      { ttl, cancellable },
    )
  }

  async youtubeSearch(query, limit = 5, { ttl = REQUEST_TTL_SECONDS, cancellable } = {}) {
    const output = await this.run(
      '/free/youtube/search',
      { role: 'query', platform: 'youtube', query, limit },
      { ttl, cancellable },
    )
    return output ? rowsOf(output) : []
  }

  async youtubeTranscript(videoRef, { language = '', ttl = REQUEST_TTL_SECONDS, cancellable } = {}) {
    const id = youtubeVideoIdFrom(videoRef)
    const url = String(videoRef ?? '').trim()
    return this.run(
      '/free/youtube/transcript',
      {
        role: 'target',
        platform: 'youtube',
        id,
        url: url || postUrlOf('youtube', id),
        language,
      },
      { ttl, cancellable },
    )
  }

  async youtubeChannelVideos(channel, { ttl = REQUEST_TTL_SECONDS, cancellable } = {}) {
    const output = await this.run(
      '/free/youtube/channel-videos',
      { role: 'handle', platform: 'youtube', handle: channel },
      { ttl, cancellable },
    )
    return output ? rowsOf(output) : []
  }

  /* ------------------------------------------------ Reddit e TikTok (RSS) */

  async redditSubredditPosts(subreddit, { limit = 25, ttl = REQUEST_TTL_SECONDS, cancellable } = {}) {
    const output = await this.run(
      '/free/reddit/subreddit-posts',
      { role: 'handle', platform: 'reddit', handle: subreddit, limit },
      { ttl, cancellable },
    )
    return output ? rowsOf(output) : []
  }

  async tiktokVideos(account, { ttl = REQUEST_TTL_SECONDS, cancellable } = {}) {
    const output = await this.run(
      '/free/tiktok/videos',
      { role: 'handle', platform: 'tiktok', handle: account },
      { ttl, cancellable },
    )
    return output ? rowsOf(output) : []
  }
}
