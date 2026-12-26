/*
 * ModuDock Módulos (Windows) — HTTP no processo principal.
 *
 * Todos os pedidos saem daqui: o renderer não fala com a rede direto, então
 * não há CORS nem mixed content para atrapalhar, e o cache em memória com
 * validade por TTL vale para todos os módulos. As respostas voltam com status,
 * cabeçalhos (minúsculos) e bytes; uma falha de rede volta como `error` em vez
 * de exceção, para a mensagem chegar limpa ao renderer.
 */

const DEFAULT_TIMEOUT_MS = 15000
const USER_AGENT = 'ModuDock-Windows/0.1'
const MAX_BODY_BYTES = 12 * 1024 * 1024
const MAX_IMAGE_BYTES = 3 * 1024 * 1024
const IMAGE_TTL_MS = 6 * 3600 * 1000
const IMAGE_ERROR_TTL_MS = 10 * 60 * 1000

function hostOf(url) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

export function createHttp() {
  const cache = new Map()
  const inflight = new Map()
  const imageCache = new Map()

  function cacheGet(key) {
    const hit = cache.get(key)
    if (!hit) return null
    if (hit.expires < Date.now()) {
      cache.delete(key)
      return null
    }
    return hit.value
  }

  function cacheSet(key, value, ttlSeconds) {
    if (ttlSeconds > 0) cache.set(key, { value, expires: Date.now() + ttlSeconds * 1000 })
  }

  async function fetchRaw(options = {}) {
    const url = String(options.url ?? '')
    if (!/^https?:\/\//i.test(url))
      return { ok: false, status: 0, headers: {}, bytes: null, error: `Endereço inválido: ${url}` }

    const method = String(options.method ?? 'GET').toUpperCase()
    const headers = { ...(options.headers ?? {}) }
    const ttl = Number(options.ttl ?? 0)
    const headerKey = Object.entries(headers)
      .map(([name, value]) => [name.toLowerCase(), String(value)])
      .sort(([a], [b]) => a.localeCompare(b))
    const key = `${method} ${url} ${JSON.stringify(headerKey)} ${options.body ?? ''}`

    if (ttl > 0) {
      const cached = cacheGet(key)
      if (cached) return cached
    }

    if (inflight.has(key)) return inflight.get(key)

    const promise = (async () => {
      try {
        const requestHeaders = { 'User-Agent': USER_AGENT, ...headers }
        if (options.body !== undefined)
          requestHeaders['Content-Type'] ??= options.contentType ?? 'application/json'

        const response = await fetch(url, {
          method,
          headers: requestHeaders,
          body: options.body,
          redirect: 'follow',
          signal: AbortSignal.timeout(Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS),
        })

        const buffer = await response.arrayBuffer()
        const outHeaders = {}
        response.headers.forEach((value, name) => {
          outHeaders[name.toLowerCase()] = value
        })

        const result = {
          ok: response.ok,
          status: response.status,
          headers: outHeaders,
          bytes: new Uint8Array(buffer.slice(0, MAX_BODY_BYTES)),
        }
        if (ttl > 0) cacheSet(key, result, ttl)
        return result
      } catch (error) {
        const name = String(error?.name ?? '')
        const detail = error?.cause?.message ?? error?.message ?? String(error)
        if (name === 'TimeoutError' || name === 'AbortError')
          return { ok: false, status: 0, headers: {}, bytes: null, error: `Tempo esgotado ao falar com ${hostOf(url)}.` }
        return { ok: false, status: 0, headers: {}, bytes: null, error: `Sem conexão com ${hostOf(url)}. Detalhe: ${detail}` }
      } finally {
        inflight.delete(key)
      }
    })()

    inflight.set(key, promise)
    return promise
  }

  /** Baixa uma imagem e devolve um data URL (ou '' quando falha). */
  async function fetchImage(url) {
    const value = String(url ?? '')
    if (!/^https?:\/\//i.test(value)) return ''

    const hit = imageCache.get(value)
    if (hit && hit.expires > Date.now()) return hit.value

    const result = await fetchRaw({ url: value, headers: { Accept: 'image/*' }, ttl: 6 * 3600 })
    let dataUrl = ''

    if (result.ok && result.bytes && result.bytes.length > 0 && result.bytes.length <= MAX_IMAGE_BYTES) {
      const type = String(result.headers?.['content-type'] ?? '').split(';')[0].trim().toLowerCase()
      if (type.startsWith('image/'))
        dataUrl = `data:${type};base64,${Buffer.from(result.bytes).toString('base64')}`
    }

    imageCache.set(value, {
      value: dataUrl,
      expires: Date.now() + (dataUrl ? IMAGE_TTL_MS : IMAGE_ERROR_TTL_MS),
    })
    return dataUrl
  }

  return { fetch: fetchRaw, fetchImage }
}
