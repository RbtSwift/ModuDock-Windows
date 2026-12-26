/*
 * ModuDock Módulos (Windows) — Alertas de live: links e clientes.
 *
 * Twitch em lotes de 100 logins por pedido (Helix), com token de aplicativo
 * renovado pelo Client Secret; YouTube pelo Data API v3 (feed público para
 * achar a live sem gastar cota); Kick pela API pública do site, sem chave.
 * Os parsers de link e formatadores são puros e testáveis sem rede.
 */

import { http, queryString } from './http.js'
import { parseFeed } from './rssParsers.js'

const TWITCH_API = 'https://api.twitch.tv/helix'
const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token'
const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3'
/* O feed público lista a live ativa e não consome cota. */
const YOUTUBE_FEED = 'https://www.youtube.com/feeds/videos.xml'
const YOUTUBE_CHANNEL_FIELDS = 'items(id,snippet(title,thumbnails/default/url))'
const YOUTUBE_VIDEO_FIELDS =
  'items(id,snippet(title,channelTitle,liveBroadcastContent),liveStreamingDetails(actualStartTime,actualEndTime,concurrentViewers))'
const KICK_CHANNEL = 'https://kick.com/api/v2/channels'

/** Logins por pedido na Helix: o limite da Twitch é 100 por chamada. */
export const TWITCH_BATCH = 100
export const PLATFORMS = ['twitch', 'youtube', 'kick']
export const PLATFORM_NAMES = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick' }
export const PLATFORM_EMOJI = { twitch: '🟣', youtube: '▶️', kick: '🟢' }

/* ------------------------------------------------------- links de canal */

/** Segmentos da Twitch que são páginas do site, não nome de canal. */
const TWITCH_RESERVED = new Set([
  'directory', 'videos', 'settings', 'subscriptions', 'search', 'downloads',
  'inventory', 'wallet', 'drops', 'friends', 'p', 'turbo', 'jobs', 'login',
])

/** Segmentos do YouTube que são páginas do site, não canal. */
const YOUTUBE_RESERVED = new Set([
  'watch', 'results', 'feed', 'playlist', 'shorts', 'live', 'embed', 'gaming',
])

function tidy(value) {
  return (value ?? '').trim().replace(/^@+/, '').replace(/\/+$/, '')
}

function fromTwitchPath(path) {
  const segment = path.split('/').filter(Boolean)[0]?.toLowerCase()
  if (!segment || TWITCH_RESERVED.has(segment)) return null
  return { platform: 'twitch', name: segment }
}

function fromKickPath(path) {
  const segment = path.split('/').filter(Boolean)[0]?.toLowerCase()
  if (!segment || ['browse', 'following', 'search', 'categories'].includes(segment)) return null
  return { platform: 'kick', name: segment }
}

function fromYouTubePath(path) {
  const [first, second] = path.split('/').filter(Boolean)
  if (!first) return null

  const head = first.toLowerCase()

  if (first.startsWith('@')) return { platform: 'youtube', name: tidy(first) }
  if ((head === 'c' || head === 'user') && second) return { platform: 'youtube', name: tidy(second) }
  // /channel/UC… — o próprio id do canal serve de identificador na API.
  if (head === 'channel' && second) return { platform: 'youtube', name: second }
  if (YOUTUBE_RESERVED.has(head)) return null
  return { platform: 'youtube', name: tidy(first) }
}

/**
 * Entende o texto colado: link da Twitch, do YouTube ou da Kick, ou o formato
 * `plataforma:nome`. Devolve `{ platform, name }` ou null.
 */
export function parseChannelInput(text) {
  const raw = (text ?? '').trim()
  if (!raw) return null

  const tagged = raw.match(/^(twitch|youtube|kick)\s*[:/]\s*(\S+)/i)
  if (tagged) {
    const name = tidy(tagged[2])
    return name ? { platform: tagged[1].toLowerCase(), name } : null
  }

  const url = raw.match(/^(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})(\/[^\s?#]*)?/i)
  if (!url) return null

  const host = url[1].toLowerCase().replace(/^(www|m)\./, '')
  const path = url[2] ?? ''

  if (host === 'twitch.tv') return fromTwitchPath(path)
  if (host === 'kick.com') return fromKickPath(path)
  if (host === 'youtube.com') return fromYouTubePath(path)
  return null
}

export function channelUrl({ platform, name }) {
  if (platform === 'twitch') return `https://twitch.tv/${name}`
  if (platform === 'kick') return `https://kick.com/${name}`
  return name.startsWith('UC')
    ? `https://youtube.com/channel/${name}`
    : `https://youtube.com/@${name.replace(/^@/, '')}`
}

/** Lista da configuração → canais válidos, sem repetir. */
export function normalizeChannels(list) {
  const out = []
  const seen = new Set()
  for (const entry of Array.isArray(list) ? list : []) {
    const parsed = parseChannelInput(entry)
    if (!parsed) continue
    const id = `${parsed.platform}:${parsed.name.toLowerCase()}`
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ platform: parsed.platform, name: parsed.name, line: String(entry) })
  }
  return out
}

/* -------------------------------------------------------------- formatos */

/** Divide uma lista em blocos de `size` — o que a Helix aceita por pedido. */
export function chunk(items, size) {
  const blocks = []
  for (let index = 0; index < items.length; index += size)
    blocks.push(items.slice(index, index + size))
  return blocks
}

/** 1234 → "1,2 mil"; 1 240 000 → "1,2 mi". */
export function formatViewers(count) {
  if (count === null || count === undefined) return null
  const value = Number(count)
  if (!Number.isFinite(value)) return null
  if (value >= 1000000) return `${(value / 1000000).toFixed(1).replace('.', ',')} mi`
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1).replace('.', ',')} mil`
  return String(value)
}

/** "2026-11-30T18:05:00Z" → "2h14" / "37min"; null quando não há data. */
export function formatUptime(startedAt, now = Date.now()) {
  if (!startedAt) return null
  const started = new Date(startedAt).getTime()
  if (!Number.isFinite(started)) return null

  const minutes = Math.max(0, Math.floor((now - started) / 60000))
  if (minutes < 60) return `${minutes}min`

  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}h${String(rest).padStart(2, '0')}` : `${hours}h`
}

/**
 * A Kick manda `created_at` em UTC sem indicar o fuso ("2026-11-30 18:05:00").
 * Sem o "Z" o JavaScript leria como hora local e o tempo no ar sairia errado.
 */
export function kickStartedAt(value) {
  if (!value) return null
  const text = String(value).trim()
  if (/[zZ]$/.test(text) || /[+-]\d{2}:?\d{2}$/.test(text)) return text
  return `${text.replace(' ', 'T')}Z`
}

async function attempt(fn) {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    return { ok: false, error }
  }
}

/* --------------------------------------------------------------- clientes */

export class LiveClient {
  constructor({ fetchJson, fetchText } = {}) {
    this.fetchJson = fetchJson ?? ((url, options) => http.fetchJson(url, options))
    this.fetchText = fetchText ?? ((url, options) => http.fetchText(url, options))
    this.appToken = null
  }

  forgetToken() {
    this.appToken = null
  }

  /**
   * Token para a Helix API. Com o Client Secret o token de aplicativo é
   * pedido ao id.twitch.tv e renovado quando falta pouco para vencer.
   */
  async twitchToken(clientId, { secret, manualToken } = {}, { refresh = false } = {}) {
    if (!secret) {
      if (manualToken) return manualToken
      throw new Error(
        'Configure o Client Secret da Twitch (ou cole um Access Token) nas configurações.',
      )
    }

    const validUntil = this.appToken?.expires ?? 0
    if (!refresh && validUntil > Date.now() + 120000) return this.appToken.token

    const body = [
      `client_id=${encodeURIComponent(clientId)}`,
      `client_secret=${encodeURIComponent(secret)}`,
      'grant_type=client_credentials',
    ].join('&')

    const data = await this.fetchJson(TWITCH_TOKEN_URL, {
      method: 'POST',
      body,
      contentType: 'application/x-www-form-urlencoded',
      ttl: 0,
    })

    const token = data?.access_token
    if (!token)
      throw new Error('A Twitch não devolveu um token — confira o Client ID e o Client Secret.')

    this.appToken = {
      token,
      expires: Date.now() + (data.expires_in ?? 3600) * 1000,
    }
    return token
  }

  /** Um pedido à Helix que já cuida do token. */
  async twitchData(path, params, clientId, credentials) {
    if (!clientId) throw new Error('Configure o Client ID da Twitch nas configurações.')

    const query = params
      .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
      .join('&')
    const url = `${TWITCH_API}${path}?${query}`

    const request = async (token) => {
      const page = await this.fetchJson(url, {
        headers: { 'Client-Id': clientId, Authorization: `Bearer ${token}` },
        ttl: 60,
      })
      if (page?.error) throw new Error(page.message ?? page.error)
      return page?.data ?? []
    }

    try {
      return await request(await this.twitchToken(clientId, credentials))
    } catch (error) {
      if (error?.status !== 401) throw error

      // Token venceu (ou foi revogado): com Client Secret pede outro e tenta
      // mais uma vez; sem ele só resta avisar o que fazer.
      if (!credentials?.secret)
        throw new Error(
          'Token da Twitch inválido ou vencido. Informe o Client Secret (ou um Access Token novo) nas configurações.',
        )

      this.appToken = null
      return request(await this.twitchToken(clientId, credentials, { refresh: true }))
    }
  }

  async fetchTwitch(channels, credentials = {}) {
    const logins = [...new Set(channels.map((channel) => channel.name.toLowerCase()))]
    const batches = chunk(logins, TWITCH_BATCH)

    const streams = []
    for (const batch of batches) {
      const page = await this.twitchData('/streams', batch.map((login) => ['user_login', login]), credentials.clientId, credentials)
      streams.push(...page)
    }

    // O avatar e o nome de exibição vêm de /users; o /streams já traz o login.
    const profiles = new Map()
    for (const batch of batches) {
      const page = await this.twitchData('/users', batch.map((login) => ['login', login]), credentials.clientId, credentials)
      for (const user of page)
        profiles.set(user.login?.toLowerCase(), user)
    }

    const live = streams.map((stream) => {
      const profile = profiles.get(stream.user_login?.toLowerCase())
      return {
        id: `twitch:${stream.id}`,
        platform: 'twitch',
        channel: profile?.display_name || stream.user_name,
        title: stream.title ?? '',
        game: stream.game_name || PLATFORM_NAMES.twitch,
        viewers: stream.viewer_count ?? null,
        startedAt: stream.started_at ?? null,
        rerun: !!stream.type && stream.type !== 'live',
        avatar: profile?.profile_image_url ?? null,
        url: `https://twitch.tv/${stream.user_login}`,
      }
    })

    const liveNames = new Set(streams.map((stream) => stream.user_login.toLowerCase()))
    const offline = channels
      .filter((channel) => !liveNames.has(channel.name.toLowerCase()))
      .map((channel) => ({
        platform: 'twitch',
        channel: profiles.get(channel.name.toLowerCase())?.display_name || channel.name,
        url: `https://twitch.tv/${channel.name}`,
      }))

    return { live, offline }
  }

  /**
   * YouTube sem queimar a cota: o feed público do canal lista a live ativa
   * entre os vídeos recentes; o `videos.list` confirma quais ids estão ao vivo.
   */
  async fetchYouTube(channels, apiKey) {
    if (!apiKey) throw new Error('Configure a API Key do YouTube.')

    const live = []
    const offline = []
    const failures = []

    for (const channel of channels) {
      const handle = channel.name.startsWith('@') ? channel.name : `@${channel.name}`
      // Link /channel/UC… traz o id do canal, não o @handle.
      const byId = /^UC[\w-]{16,}$/.test(channel.name)
      const channelUrlFor = byId
        ? `https://youtube.com/channel/${channel.name}`
        : `https://youtube.com/${handle}`

      const info = await attempt(() =>
        this.fetchJson(
          `${YOUTUBE_API}/channels${queryString(
            byId
              ? { part: 'id,snippet', id: channel.name, key: apiKey, fields: YOUTUBE_CHANNEL_FIELDS }
              : { part: 'id,snippet', forHandle: handle, key: apiKey, fields: YOUTUBE_CHANNEL_FIELDS },
          )}`,
          { ttl: 3600 },
        ),
      )

      if (!info.ok) {
        // Cota estourada não melhora tentando os outros canais.
        if (/quota/i.test(String(info.error?.message ?? ''))) throw info.error
        failures.push(`${handle}: ${info.error?.message ?? 'falha'}`)
        continue
      }

      const entry = info.value?.items?.[0]
      const channelAvatar = entry?.snippet?.thumbnails?.default?.url ?? null

      if (!entry?.id) {
        offline.push({ platform: 'youtube', channel: handle, url: channelUrlFor })
        continue
      }

      const feed = await attempt(async () => {
        const xml = await this.fetchText(
          `${YOUTUBE_FEED}${queryString({ channel_id: entry.id })}`,
          { ttl: 120 },
        )
        return parseFeed(xml)
      })

      if (!feed.ok) {
        failures.push(`${handle}: ${feed.error?.message ?? 'falha'}`)
        continue
      }

      const ids = []
      for (const item of feed.value.items.slice(0, 15)) {
        const id = String(item.link ?? '').match(/(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{11})/)?.[1]
        if (id && !ids.includes(id)) ids.push(id)
      }

      if (ids.length === 0) {
        offline.push({ platform: 'youtube', channel: handle, url: channelUrlFor })
        continue
      }

      const details = await attempt(() =>
        this.fetchJson(
          `${YOUTUBE_API}/videos${queryString({
            part: 'snippet,liveStreamingDetails',
            id: ids.join(','),
            key: apiKey,
            fields: YOUTUBE_VIDEO_FIELDS,
          })}`,
          { ttl: 120 },
        ),
      )

      if (!details.ok) {
        failures.push(`${handle}: ${details.error?.message ?? 'falha'}`)
        continue
      }

      const stream = (details.value?.items ?? []).find(
        (item) =>
          item?.snippet?.liveBroadcastContent === 'live' ||
          (item?.liveStreamingDetails?.actualStartTime &&
            !item?.liveStreamingDetails?.actualEndTime),
      )

      if (!stream?.id) {
        offline.push({ platform: 'youtube', channel: handle, url: channelUrlFor })
        continue
      }

      live.push({
        id: `youtube:${stream.id}`,
        platform: 'youtube',
        channel: stream.snippet?.channelTitle ?? entry.snippet?.title ?? handle,
        title: stream.snippet?.title ?? '',
        game: PLATFORM_NAMES.youtube,
        viewers: stream.liveStreamingDetails?.concurrentViewers
          ? Number(stream.liveStreamingDetails.concurrentViewers)
          : null,
        startedAt: stream.liveStreamingDetails?.actualStartTime ?? null,
        rerun: false,
        avatar: channelAvatar,
        url: `https://youtube.com/watch?v=${stream.id}`,
      })
    }

    // Só é erro da plataforma se nada respondeu; um canal com problema não
    // pode apagar a lista dos outros.
    if (failures.length > 0 && live.length === 0 && offline.length === 0)
      throw new Error(failures.join(' · '))

    return { live, offline }
  }

  /**
   * Kick: a API pública do site devolve `livestream` com `is_live`, título,
   * audiência e categoria — sem chave. Canal inexistente responde 404, que
   * aqui é só "offline".
   */
  async fetchKick(channels) {
    const live = []
    const offline = []
    const failures = []

    for (const channel of channels) {
      const slug = tidy(channel.name)
      if (!slug) continue

      const data = await attempt(() =>
        this.fetchJson(`${KICK_CHANNEL}/${encodeURIComponent(slug)}`, {
          headers: { Accept: 'application/json' },
          ttl: 60,
        }),
      )

      if (!data.ok) {
        if (data.error?.status === 404) {
          offline.push({ platform: 'kick', channel: slug, url: `https://kick.com/${slug}` })
          continue
        }
        failures.push(`${slug}: ${data.error?.message ?? 'falha'}`)
        continue
      }

      const info = data.value
      const stream = info?.livestream
      const name = info?.user?.username ?? slug
      const url = `https://kick.com/${info?.slug ?? slug}`

      if (stream?.is_live) {
        live.push({
          id: `kick:${stream.id ?? slug}`,
          platform: 'kick',
          channel: name,
          title: stream.session_title ?? '',
          game: stream.categories?.[0]?.name ?? PLATFORM_NAMES.kick,
          viewers: stream.viewer_count ?? null,
          startedAt: kickStartedAt(stream.created_at),
          rerun: false,
          avatar: info?.user?.profile_pic ?? null,
          url,
        })
      } else {
        offline.push({ platform: 'kick', channel: name, url })
      }
    }

    // Nada respondeu: o erro é da plataforma, vale mostrar na tela.
    if (failures.length > 0 && live.length === 0 && offline.length === 0)
      throw new Error(failures.join(' · '))

    return { live, offline }
  }
}
