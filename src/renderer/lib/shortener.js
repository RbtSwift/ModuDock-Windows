/*
 * ModuDock Módulos (Windows) — Encurtador de links.
 *
 * is.gd e TinyURL funcionam sem chave; Bitly e Dub.co usam um token/chave
 * opcional. Os pedidos saem pelo http do app (processo principal).
 */

import { http, queryString } from './http.js'

export const SHORTEN_SERVICES = [
  { id: 'isgd', label: 'is.gd', needsKey: false },
  { id: 'tinyurl', label: 'TinyURL', needsKey: false },
  { id: 'bitly', label: 'Bitly', needsKey: true },
  { id: 'dub', label: 'Dub.co', needsKey: true },
]

export function serviceLabel(id) {
  return SHORTEN_SERVICES.find((service) => service.id === id)?.label ?? 'is.gd'
}

/** URL que o encurtador aceita: precisa começar com http:// ou https://. */
export function validateUrl(value) {
  const url = String(value ?? '').trim()
  if (!url) return { ok: false, url: '', error: 'Informe uma URL.' }
  if (!/^https?:\/\//i.test(url))
    return { ok: false, url, error: 'A URL precisa começar com http:// ou https://.' }
  return { ok: true, url, error: '' }
}

export class ShortenerClient {
  constructor({ fetchText, fetchJson } = {}) {
    this.fetchText = fetchText ?? ((url, options) => http.fetchText(url, options))
    this.fetchJson = fetchJson ?? ((url, options) => http.fetchJson(url, options))
  }

  async shorten(service, url, apiKey = '') {
    const key = String(apiKey ?? '').trim()

    switch (service) {
    case 'tinyurl': {
      const text = await this.fetchText(
        `https://tinyurl.com/api-create.php${queryString({ url })}`,
        { ttl: 0 },
      )
      if (!/^https?:\/\//.test(text.trim())) throw new Error('resposta inválida do TinyURL')
      return text.trim()
    }
    case 'bitly': {
      if (!key) throw new Error('falta o token do Bitly')
      const data = await this.fetchJson('https://api-ssl.bitly.com/v4/shorten', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: JSON.stringify({ long_url: url }),
        contentType: 'application/json',
        ttl: 0,
      })
      return data?.link ?? url
    }
    case 'dub': {
      if (!key) throw new Error('falta a chave do Dub.co')
      const data = await this.fetchJson('https://api.dub.co/links', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: JSON.stringify({ url }),
        contentType: 'application/json',
        ttl: 0,
      })
      return data?.shortLink ?? url
    }
    case 'isgd':
    default: {
      const text = await this.fetchText(
        `https://is.gd/create.php${queryString({ format: 'simple', url })}`,
        { ttl: 0 },
      )
      if (!/^https?:\/\//.test(text.trim())) throw new Error(text.trim() || 'resposta inválida do is.gd')
      return text.trim()
    }
    }
  }
}
