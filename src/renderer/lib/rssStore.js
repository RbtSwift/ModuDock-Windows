/*
 * ModuDock Módulos (Windows) — cache das manchetes e estado de leitura.
 *
 * Mesma divisão do ModuDock: um repositório é a única camada que conhece o
 * disco (aqui, o cache em JSON do app pelo IPC), e a mesclagem entre o que
 * voltou do feed e o que estava guardado preserva lido/favorito. O arquivo
 * fica em %APPDATA%/ModuDock Módulos/cache/rss/state.json, então o app abre já
 * preenchido antes de a rede responder — e continua útil sem ela.
 */

const FLUSH_DELAY_MS = 1500
const STATE_VERSION = 1

/**
 * Mescla o resultado de uma consulta com o que já estava guardado.
 *
 * - o artigo conhecido mantém `read` e `starred`;
 * - o artigo novo entra como não lido;
 * - o feed manda na ordem, mas favoritos que saíram do feed continuam salvos;
 * - nada passa de `maxItems` (fora os favoritos).
 */
export function mergeArticles(existing = [], incoming = [], maxItems = 40) {
  const known = new Map(existing.map((item) => [item.id, item]))
  const seen = new Set()
  const merged = []

  for (const article of incoming) {
    if (!article?.id || seen.has(article.id)) continue
    seen.add(article.id)

    const previous = known.get(article.id)
    merged.push({
      ...article,
      read: previous ? previous.read === true : false,
      starred: previous ? previous.starred === true : false,
    })
  }

  const kept = []
  let counted = 0
  for (const item of merged) {
    if (item.starred || counted < maxItems) {
      kept.push(item)
      if (!item.starred) counted++
    }
  }

  const keptStarred = existing.filter((item) => item.starred && !seen.has(item.id))

  return [...kept, ...keptStarred].sort((a, b) => (b.ts || 0) - (a.ts || 0))
}

function sanitizeItem(raw) {
  if (typeof raw?.id !== 'string' || !raw.id) return null

  return {
    id: raw.id,
    title: String(raw.title ?? ''),
    link: String(raw.link ?? ''),
    summary: String(raw.summary ?? ''),
    date: String(raw.date ?? ''),
    ts: Number(raw.ts) || 0,
    read: raw.read === true,
    starred: raw.starred === true,
  }
}

function normalizeState(parsed) {
  const state = { feeds: {}, items: {} }

  for (const [url, record] of Object.entries(parsed?.feeds ?? {})) {
    if (!url || !record || typeof record !== 'object') continue
    state.feeds[url] = {
      title: String(record.title ?? ''),
      etag: String(record.etag ?? ''),
      lastModified: String(record.lastModified ?? ''),
      lastFetch: Number(record.lastFetch) || 0,
      error: null,
    }
  }

  for (const [url, items] of Object.entries(parsed?.items ?? {})) {
    if (!url || !Array.isArray(items)) continue
    state.items[url] = items.map(sanitizeItem).filter((item) => item !== null)
  }

  return state
}

export class RssStore {
  constructor(api, name = 'rss/state.json') {
    this._api = api
    this._name = name
    this._pending = null
    this._timer = 0
    this._writing = false
  }

  /** Lê o cache; qualquer problema vira estado vazio, nunca um erro na tela. */
  async read() {
    try {
      const parsed = await this._api.cacheRead(this._name)
      return parsed ? normalizeState(parsed) : { feeds: {}, items: {} }
    } catch (error) {
      console.error(`ModuDock: não foi possível ler o cache do RSS — ${error}`)
      return { feeds: {}, items: {} }
    }
  }

  /** Grava com atraso: navegar pela lista mexe em muitos itens de uma vez. */
  write(state) {
    this._pending = this._serialize(state)

    if (this._timer) return

    this._timer = setTimeout(() => {
      this._timer = 0
      this._flush()
    }, FLUSH_DELAY_MS)
  }

  /** Gravação imediata (usada ao fechar o app ou desligar o módulo). */
  flush(state) {
    this.cancel()
    this._pending = null
    if (!state) return
    this._writeNow(this._serialize(state))
  }

  cancel() {
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = 0
    }
  }

  _serialize(state) {
    const feeds = {}
    for (const [url, record] of Object.entries(state?.feeds ?? {}))
      feeds[url] = { ...record, error: undefined }

    const items = {}
    for (const [url, list] of Object.entries(state?.items ?? {})) {
      items[url] = (list ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        link: item.link,
        summary: item.summary,
        date: item.date,
        ts: item.ts,
        read: item.read || undefined,
        starred: item.starred || undefined,
      }))
    }

    return { version: STATE_VERSION, feeds, items }
  }

  async _writeNow(data) {
    try {
      await this._api.cacheWrite(this._name, data)
    } catch (error) {
      console.error(`ModuDock: falha ao gravar o cache do RSS — ${error}`)
    }
  }

  async _flush() {
    if (this._pending === null || this._writing) return

    const payload = this._pending
    this._pending = null
    this._writing = true

    await this._writeNow(payload)

    this._writing = false
    if (this._pending !== null) this._flush()
  }
}
