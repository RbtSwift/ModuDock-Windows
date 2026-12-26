/*
 * ModuDock Módulos (Windows) — HTTP visto pelo renderer.
 *
 * A rede fica no processo principal (src/core/http.js); aqui só embrulhamos o
 * IPC com a mesma interface do httpClient.js do ModuDock: fetchDocument,
 * fetchText, fetchJson, fetchImage, HttpError e formatError. Assim os parsers e
 * clientes vindos do ModuDock (freeApi.js) funcionam sem mudar de forma.
 */

export class HttpError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

function bridge() {
  if (!globalThis.window?.modudock)
    throw new HttpError('Este recurso só funciona dentro do app ModuDock.')
  return window.modudock
}

function toBytes(value) {
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (Array.isArray(value)) return new Uint8Array(value)
  return new Uint8Array(0)
}

export function decodeText(bytes) {
  return new TextDecoder().decode(toBytes(bytes))
}

async function request(url, options = {}) {
  const result = await bridge().fetch({
    url,
    method: options.method ?? 'GET',
    headers: options.headers ?? {},
    body: options.body,
    contentType: options.contentType,
    ttl: options.ttl ?? 0,
    timeoutMs: options.timeoutMs,
  })

  if (!result || result.error)
    throw new HttpError(result?.error ?? 'Falha na consulta.', result?.status ?? 0)

  return {
    ok: Boolean(result.ok),
    status: Number(result.status) || 0,
    headers: result.headers ?? {},
    bytes: toBytes(result.bytes),
  }
}

/** Pedido sem cache que devolve status, cabeçalhos e bytes (RSS usa os três). */
async function fetchDocument(url, options = {}) {
  return request(url, options)
}

async function fetchBytes(url, options = {}) {
  const response = await request(url, { ttl: 300, ...options })
  if (response.status >= 400) {
    const text = decodeText(response.bytes)
    throw new HttpError(
      `O servidor respondeu ${response.status}${text ? `: ${text.slice(0, 160)}` : ''}`,
      response.status,
    )
  }
  return response.bytes
}

async function fetchText(url, options = {}) {
  return decodeText(await fetchBytes(url, options))
}

async function fetchJson(url, options = {}) {
  const text = await fetchText(url, options)
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError('Resposta não é um JSON válido.')
  }
}

/** Imagem como data URL (ou '' quando falha); o cache fica no principal. */
async function fetchImage(url) {
  try {
    return await bridge().fetchImage(url)
  } catch {
    return ''
  }
}

/**
 * Resposta em streaming (SSE do Assistente de IA): `onChunk` recebe cada
 * pedaço de texto e a promessa resolve no fim com { ok, status, aborted }.
 */
async function streamFetch(options, onChunk) {
  return bridge().streamFetch({
    url: options.url,
    method: options.method ?? 'POST',
    headers: options.headers ?? {},
    body: options.body,
    contentType: options.contentType,
    timeoutMs: options.timeoutMs,
  }, onChunk)
}

/** Cancela o stream em andamento (só existe um por vez: o do chat). */
function cancelStream() {
  try {
    return globalThis.window?.modudock?.cancelStream?.() ?? false
  } catch {
    return false
  }
}

export const http = { fetchDocument, fetchBytes, fetchText, fetchJson, fetchImage, streamFetch, cancelStream }

export function queryString(params) {
  const parts = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
  return parts.length ? `?${parts.join('&')}` : ''
}

export function formatError(error) {
  if (error instanceof HttpError) return error.message
  return error?.message ?? 'Erro inesperado.'
}
