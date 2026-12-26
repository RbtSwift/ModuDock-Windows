/*
 * ModuDock Módulos (Windows) — Assistente de IA: provedores e cliente HTTP.
 *
 * O padrão é o "OpenAI-compatible": POST {baseUrl}/chat/completions com
 * stream: true e SSE. É o mesmo caminho para nuvem e para LLM local — Ollama,
 * LM Studio, llama.cpp, LocalAI, Open WebUI, OpenAI, OpenRouter, Groq, DeepSeek
 * e o endpoint compatível do Gemini falam esse dialeto. O streaming chega pelo
 * processo principal (IPC http:stream) e o restante usa o http normal.
 */

import { http } from './http.js'

/** Timeout de um pedido de chat: gerações longas precisam de folga. */
const TIMEOUT_SECONDS = 180

export const AI_PRESETS = [
  {
    id: 'ollama',
    label: 'Ollama (local)',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.2',
    local: true,
    hint: 'Rode "ollama serve" e baixe um modelo com "ollama pull llama3.2". Sem chave de API.',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (local)',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    local: true,
    hint: 'No LM Studio, ligue Developer → Start Server. Sem chave de API.',
  },
  {
    id: 'llamacpp',
    label: 'llama.cpp / LocalAI / Open WebUI (local)',
    baseUrl: 'http://localhost:8080/v1',
    defaultModel: '',
    local: true,
    hint: 'llama.cpp: "./llama-server -m modelo.gguf"; LocalAI e Open WebUI usam a mesma porta por padrão.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    hint: 'Precisa de chave em platform.openai.com/api-keys.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini (endpoint compatível)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    hint: 'Chave em aistudio.google.com/apikey. O endpoint /openai aceita o mesmo corpo da OpenAI.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    hint: 'Chave em openrouter.ai/keys; o modelo usa o formato "fornecedor/modelo".',
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    hint: 'Chave em console.groq.com/keys.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    hint: 'Chave em platform.deepseek.com.',
  },
  {
    id: 'custom',
    label: 'Personalizado (qualquer URL)',
    baseUrl: '',
    defaultModel: '',
    hint: 'Qualquer endpoint compatível com OpenAI. Informe a URL base terminando em /v1.',
  },
]

export function presetById(id) {
  return AI_PRESETS.find((preset) => preset.id === id) ?? AI_PRESETS[0]
}

/** Erro com mensagem já pronta para o usuário (e status HTTP, quando há). */
export class AiError extends Error {
  constructor(message, { status = 0, kind = '' } = {}) {
    super(message)
    this.name = 'AiError'
    this.status = status
    this.kind = kind
  }
}

/* --------------------------------------------------------------- endereços */

export function normalizeBaseUrl(value) {
  let url = String(value ?? '').trim()
  if (!url) return ''
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `http://${url}`
  return url.replace(/\/+$/, '')
}

export function chatCompletionsUrl(baseUrl) {
  const base = normalizeBaseUrl(baseUrl)
  if (!base) return ''
  if (/\/chat\/completions$/i.test(base)) return base
  return `${base}/chat/completions`
}

export function modelsUrl(baseUrl) {
  const base = normalizeBaseUrl(baseUrl)
  if (!base) return ''
  if (/\/chat\/completions$/i.test(base))
    return base.replace(/\/chat\/completions$/i, '/models')
  return `${base}/models`
}

export function isLocalUrl(url) {
  try {
    const host = new URL(normalizeBaseUrl(url)).hostname.toLowerCase()
    return ['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'].includes(host)
  } catch {
    return false
  }
}

export function hostOf(url) {
  try {
    return new URL(normalizeBaseUrl(url)).host || url
  } catch {
    return url
  }
}

/**
 * Ao trocar de preset, a URL base é sempre preenchida; o modelo só é trocado
 * quando ainda está vazio ou quando era o modelo padrão do preset anterior —
 * assim um modelo digitado à mão nunca é sobrescrito.
 */
export function resolvePresetChange(previousId, nextId, currentModel) {
  const previous = presetById(previousId)
  const next = presetById(nextId)
  const model = String(currentModel ?? '').trim()
  const replaceModel = !model || model === previous.defaultModel

  return {
    baseUrl: next.baseUrl || null,
    model: replaceModel ? next.defaultModel ?? '' : null,
  }
}

/* ------------------------------------------------------------- cabeçalhos */

/** Cabeçalhos extras em JSON; vazio devolve {}. */
export function parseExtraHeaders(value) {
  if (typeof value === 'object' && value !== null) return value

  const text = String(value ?? '').trim()
  if (!text) return {}

  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new AiError(`Os cabeçalhos extras não são um JSON válido: ${error.message}`)
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new AiError('Os cabeçalhos extras devem ser um objeto JSON, por exemplo {"HTTP-Referer": "https://site"}.')

  const headers = {}
  for (const [name, headerValue] of Object.entries(parsed)) {
    if (headerValue === null || headerValue === undefined) continue
    headers[name] = typeof headerValue === 'string' ? headerValue : String(headerValue)
  }
  return headers
}

/* ------------------------------------------------------------------ erros */

function snippet(text, limit = 180) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean
}

/** Mensagem de erro que a própria API devolveu, quando é JSON. */
function apiMessage(text) {
  try {
    const json = JSON.parse(text)
    const error = json?.error
    if (typeof error === 'string') return snippet(error)
    if (error?.message) return snippet(error.message)
    if (json?.message) return snippet(json.message)
  } catch {
    /* corpo não é JSON: usa o texto cru */
  }
  return snippet(text)
}

export function httpError(status, body, baseUrl) {
  const detail = apiMessage(body)
  const tail = detail ? ` Detalhe: ${detail}` : ''

  if (status === 401 || status === 403)
    return new AiError(`A API recusou a autenticação (HTTP ${status}). Confira a chave de API nas configurações.${tail}`, { status, kind: 'auth' })

  if (status === 404)
    return new AiError(`Endpoint não encontrado (HTTP 404) em ${chatCompletionsUrl(baseUrl)}. Confira a URL base — em geral ela termina em /v1.${tail}`, { status, kind: 'notfound' })

  if (status === 429)
    return new AiError(`Limite de requisições atingido (HTTP 429). Tente de novo em alguns segundos.${tail}`, { status, kind: 'rate-limit' })

  if (status >= 500)
    return new AiError(`O servidor de IA falhou (HTTP ${status})${detail ? `. Detalhe: ${detail}` : '.'}`, { status, kind: 'server' })

  return new AiError(`O provedor respondeu HTTP ${status}.${tail}`, { status })
}

function presetHint(preset) {
  if (preset?.id === 'ollama') return ' (Ollama: "ollama serve"; modelo: "ollama pull llama3.2")'
  if (preset?.id === 'lmstudio') return ' (LM Studio: Developer → Start Server)'
  if (preset?.id === 'llamacpp') return ' (llama.cpp: "./llama-server -m modelo.gguf")'
  return ''
}

/**
 * Traduz qualquer exceção para uma frase útil em pt-BR, com atenção especial
 * ao caso mais comum: preset local com o servidor desligado.
 */
export function describeAiError(error, { preset = null, baseUrl = '' } = {}) {
  if (error instanceof AiError) return error.message

  const raw = error?.message ?? String(error ?? '')
  if (error?.cancelled || /cancell?ed|interromp/i.test(raw)) return 'Geração interrompida.'

  const target = normalizeBaseUrl(baseUrl || preset?.baseUrl || '')

  const offline = error?.name === 'TypeError'
    || /sem conexão|tempo esgotado|connection refused|could not connect|failed to connect|network is unreachable|name or service not known|connection closed|timed out|timeout|fetch failed/i.test(raw)

  if (offline && isLocalUrl(target))
    return `O endpoint local ${target} não respondeu. Inicie o servidor${presetHint(preset)} ou escolha outro preset nas configurações.`

  if (offline)
    return `Sem conexão com ${hostOf(target)}. Verifique a rede ou a URL base. Detalhe: ${snippet(raw)}`

  return raw ? snippet(raw, 300) : 'Erro inesperado ao falar com o provedor.'
}

/* ------------------------------------------------------------------- SSE */

export function extractContent(json) {
  const choice = json?.choices?.[0]
  const value = choice?.delta?.content
    ?? choice?.message?.content
    ?? choice?.text
    ?? json?.message?.content // formato nativo do Ollama
    ?? ''

  if (typeof value === 'string') return value
  if (Array.isArray(value))
    return value.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('')
  return ''
}

/**
 * Lê a resposta linha a linha: cada evento SSE (`data: {...}`) é um pedaço
 * da resposta. Servidores que ignoram `stream: true` devolvem um JSON comum —
 * nesse caso o texto acumulado é interpretado no fim.
 */
export function createSseDecoder(onToken) {
  let buffer = ''
  let text = ''
  let raw = ''
  let sawEvent = false
  let done = false

  const handleLine = (line) => {
    if (done) return
    const value = line.replace(/\r$/, '')
    if (!value) return
    if (value.startsWith(':')) return // comentário/keep-alive
    if (!value.startsWith('data:')) {
      raw += `${value}\n`
      return
    }

    sawEvent = true
    const payload = value.slice(5).trim()
    if (payload === '[DONE]') {
      done = true
      return
    }

    let json = null
    try {
      json = JSON.parse(payload)
    } catch {
      return
    }

    const piece = extractContent(json)
    if (piece) {
      text += piece
      onToken?.(piece)
    }
  }

  return {
    push(chunk) {
      if (done) return
      buffer += String(chunk ?? '')
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        handleLine(line)
        if (done) return
      }
    },
    finish() {
      if (!done && buffer) {
        handleLine(buffer)
        buffer = ''
      }

      if (!sawEvent && !text) {
        let json = null
        try {
          json = JSON.parse(raw.trim())
        } catch {
          json = null
        }

        if (!json)
          throw new AiError(`O provedor respondeu em um formato inesperado. ${snippet(raw)}`.trim())

        const content = extractContent(json) || apiMessage(raw)
        if (content) {
          text = content
          onToken?.(content)
        }
      }

      return text
    },
    get text() {
      return text
    },
    get done() {
      return done
    },
  }
}

/* ----------------------------------------------------------------- cliente */

function bodyFromHttpError(error) {
  const match = /respondeu \d{3}:\s*([\s\S]*)$/.exec(String(error?.message ?? ''))
  return match ? match[1] : ''
}

export class AiClient {
  constructor({ fetchText, streamFetch } = {}) {
    this.fetchText = fetchText ?? ((url, options) => http.fetchText(url, options))
    this.streamFetch = streamFetch ?? ((options, onChunk) => http.streamFetch(options, onChunk))
  }

  headers({ apiKey = '', extraHeaders = null, accept = 'application/json' } = {}) {
    const headers = { Accept: accept }
    const key = String(apiKey ?? '').trim()
    // Sem chave, nenhum Authorization: é o que permite rodar Ollama/LM Studio
    // sem inventar um token que o servidor local recusaria.
    if (key) headers.Authorization = `Bearer ${key}`

    for (const [name, value] of Object.entries(parseExtraHeaders(extraHeaders))) {
      if (!value) continue
      headers[name] = value
    }
    return headers
  }

  /**
   * Conversa com o modelo. Devolve o texto completo; `onToken` recebe cada
   * pedaço conforme chega, para o balão ir sendo escrito.
   */
  async streamChat({
    baseUrl,
    apiKey = '',
    extraHeaders = null,
    model,
    messages = [],
    temperature = 0.7,
    maxTokens = 0,
    stream = true,
    onToken = null,
  } = {}) {
    const url = chatCompletionsUrl(baseUrl)
    if (!url) throw new AiError('A URL base da API está vazia. Escolha um preset nas configurações.')

    const selected = String(model ?? '').trim()
    if (!selected)
      throw new AiError('Nenhum modelo definido. Digite um ID de modelo ou use "Buscar modelos" nas configurações.')

    const body = { model: selected, messages, stream: Boolean(stream), temperature }
    if (maxTokens > 0) body.max_tokens = maxTokens

    const decoder = createSseDecoder(onToken)
    const result = await this.streamFetch({
      url,
      method: 'POST',
      headers: this.headers({ apiKey, extraHeaders, accept: 'text/event-stream, application/json' }),
      body: JSON.stringify(body),
      contentType: 'application/json',
      timeoutMs: TIMEOUT_SECONDS * 1000,
    }, (chunk) => decoder.push(chunk))

    const cancelled = () => {
      const error = new AiError('Geração interrompida.', { kind: 'cancelled' })
      error.cancelled = true
      return error
    }

    if (!result) throw new AiError('Falha ao falar com o provedor.')
    if (result.aborted) throw cancelled()
    if (result.status === 0) throw new Error(result.error || 'Falha ao falar com o provedor.')
    if (!result.ok) throw httpError(Number(result.status) || 0, result.body ?? '', baseUrl)

    return decoder.finish()
  }

  /** `GET {baseUrl}/models`: os IDs disponíveis no endpoint. */
  async listModels({ baseUrl, apiKey = '', extraHeaders = null } = {}) {
    const url = modelsUrl(baseUrl)
    if (!url) throw new AiError('A URL base da API está vazia. Escolha um preset nas configurações.')

    let text
    try {
      text = await this.fetchText(url, {
        headers: this.headers({ apiKey, extraHeaders }),
        ttl: 0,
        timeoutMs: 30000,
      })
    } catch (error) {
      if (error?.status >= 400) throw httpError(error.status, bodyFromHttpError(error), baseUrl)
      throw error
    }

    let json = null
    try {
      json = JSON.parse(text)
    } catch {
      throw new AiError(`O endpoint ${url} não devolveu JSON. Confira se é uma API compatível com OpenAI.`)
    }

    const entries = json?.data ?? json?.models ?? []
    if (!Array.isArray(entries))
      throw new AiError(`O endpoint ${url} não listou modelos neste formato.`)

    const ids = entries
      .map((entry) => {
        if (typeof entry === 'string') return entry
        return entry?.id ?? entry?.name ?? entry?.model ?? ''
      })
      .filter((id) => typeof id === 'string' && id.trim())
      .map((id) => id.trim())

    return [...new Set(ids)].sort((a, b) => a.localeCompare(b))
  }
}
