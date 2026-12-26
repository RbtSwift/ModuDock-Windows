import test from 'node:test'
import assert from 'node:assert/strict'

import {
  AI_PRESETS,
  AiClient,
  AiError,
  chatCompletionsUrl,
  createSseDecoder,
  describeAiError,
  extractContent,
  httpError,
  isLocalUrl,
  modelsUrl,
  normalizeBaseUrl,
  parseExtraHeaders,
  presetById,
  resolvePresetChange,
} from '../src/renderer/lib/aiProviders.js'

test('presets: ids únicos e preset padrão Ollama', () => {
  const ids = AI_PRESETS.map((preset) => preset.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(presetById('nao-existe').id, 'ollama')
  assert.equal(presetById('openai').baseUrl, 'https://api.openai.com/v1')
  assert.equal(presetById('ollama').local, true)
})

test('URLs base, chat e modelos', () => {
  assert.equal(normalizeBaseUrl('localhost:11434/v1/'), 'http://localhost:11434/v1')
  assert.equal(normalizeBaseUrl('https://api.openai.com/v1'), 'https://api.openai.com/v1')
  assert.equal(normalizeBaseUrl(''), '')

  assert.equal(chatCompletionsUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1/chat/completions')
  assert.equal(
    chatCompletionsUrl('https://exemplo.com/v1/chat/completions'),
    'https://exemplo.com/v1/chat/completions',
  )
  assert.equal(chatCompletionsUrl(''), '')

  assert.equal(modelsUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1/models')
  assert.equal(
    modelsUrl('https://exemplo.com/v1/chat/completions'),
    'https://exemplo.com/v1/models',
  )
})

test('isLocalUrl reconhece endereços locais', () => {
  assert.equal(isLocalUrl('http://localhost:11434/v1'), true)
  assert.equal(isLocalUrl('http://127.0.0.1:1234/v1'), true)
  assert.equal(isLocalUrl('http://[::1]:8080/v1'), true)
  assert.equal(isLocalUrl('https://api.openai.com/v1'), false)
  assert.equal(isLocalUrl(''), false)
})

test('resolvePresetChange só troca o modelo quando ele era o padrão', () => {
  assert.deepEqual(resolvePresetChange('ollama', 'openai', 'llama3.2'), {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  })
  assert.deepEqual(resolvePresetChange('ollama', 'openai', 'meu-modelo'), {
    baseUrl: 'https://api.openai.com/v1',
    model: null,
  })
  assert.deepEqual(resolvePresetChange('openai', 'groq', ''), {
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
  })
  assert.deepEqual(resolvePresetChange('ollama', 'custom', 'llama3.2'), {
    baseUrl: null,
    model: '',
  })
})

test('parseExtraHeaders valida e converte valores', () => {
  assert.deepEqual(parseExtraHeaders(''), {})
  assert.deepEqual(parseExtraHeaders(null), {})
  assert.deepEqual(parseExtraHeaders({ A: 'b' }), { A: 'b' })
  assert.deepEqual(parseExtraHeaders('{"HTTP-Referer":"https://site","X-Num":2,"X-Nulo":null}'), {
    'HTTP-Referer': 'https://site',
    'X-Num': '2',
  })
  assert.throws(() => parseExtraHeaders('{quebrado'), AiError)
  assert.throws(() => parseExtraHeaders('[1,2]'), AiError)
})

test('httpError traduz os status mais comuns', () => {
  const auth = httpError(401, '{"error":{"message":"chave inválida"}}', 'https://api.openai.com/v1')
  assert.equal(auth.kind, 'auth')
  assert.equal(auth.status, 401)
  assert.match(auth.message, /chave inválida/)

  const notFound = httpError(404, '', 'https://exemplo.com/v1')
  assert.equal(notFound.kind, 'notfound')
  assert.match(notFound.message, /\/v1\/chat\/completions/)

  assert.equal(httpError(429, '', 'https://x/v1').kind, 'rate-limit')
  assert.equal(httpError(502, 'bad gateway', 'https://x/v1').kind, 'server')
  assert.equal(httpError(418, '', 'https://x/v1').status, 418)
})

test('describeAiError: erro local sugere iniciar o servidor', () => {
  const local = describeAiError(
    new Error('Sem conexão com localhost:11434. Detalhe: fetch failed'),
    { preset: presetById('ollama'), baseUrl: 'http://localhost:11434/v1' },
  )
  assert.match(local, /endpoint local/)
  assert.match(local, /ollama serve/)

  const remote = describeAiError(
    new Error('Sem conexão com api.openai.com. Detalhe: fetch failed'),
    { preset: presetById('openai'), baseUrl: 'https://api.openai.com/v1' },
  )
  assert.match(remote, /Sem conexão com api\.openai\.com/)

  assert.equal(describeAiError(new AiError('mensagem pronta')), 'mensagem pronta')
  assert.equal(describeAiError(new Error('Geração interrompida.')), 'Geração interrompida.')
})

test('extractContent lê os formatos conhecidos', () => {
  assert.equal(extractContent({ choices: [{ delta: { content: 'a' } }] }), 'a')
  assert.equal(extractContent({ choices: [{ message: { content: 'b' } }] }), 'b')
  assert.equal(extractContent({ choices: [{ text: 'c' }] }), 'c')
  assert.equal(extractContent({ message: { content: 'd' } }), 'd')
  assert.equal(
    extractContent({ choices: [{ delta: { content: [{ text: 'e ' }, { text: 'f' }, 'g'] } }] }),
    'e fg',
  )
  assert.equal(extractContent({}), '')
})

test('createSseDecoder: eventos picados em chunks e [DONE]', () => {
  const tokens = []
  const decoder = createSseDecoder((token) => tokens.push(token))

  decoder.push(': keep-alive\n\n')
  decoder.push('data: {"choices":[{"delta":{"content":"Ol')
  decoder.push('á"}}]}\n\ndata: {"choices":[{"delta":{"content":" mundo"}}]}\r\n')
  decoder.push('data: [DONE]\n\n')
  decoder.push('data: {"choices":[{"delta":{"content":"ignorado"}}]}\n')

  assert.deepEqual(tokens, ['Olá', ' mundo'])
  assert.equal(decoder.finish(), 'Olá mundo')
  assert.equal(decoder.done, true)
})

test('createSseDecoder: resposta sem SSE (JSON comum)', () => {
  const decoder = createSseDecoder()
  decoder.push('{"choices":[{"message":{"content":"Oi"}}]}')
  assert.equal(decoder.finish(), 'Oi')

  const bad = createSseDecoder()
  bad.push('isto não é json')
  assert.throws(() => bad.finish(), AiError)
})

test('AiClient.streamChat manda o corpo, lê SSE e respeita chave/cabeçalhos', async () => {
  const calls = []
  const client = new AiClient({
    streamFetch: async (options, onChunk) => {
      calls.push(options)
      onChunk('data: {"choices":[{"delta":{"content":"Oi"}}]}\n\n')
      onChunk('data: {"choices":[{"delta":{"content":"!"}}]}\n\ndata: [DONE]\n\n')
      return { ok: true, status: 200 }
    },
  })

  const seen = []
  const answer = await client.streamChat({
    baseUrl: 'http://localhost:11434/v1',
    apiKey: '',
    extraHeaders: '{"X-Teste":"1"}',
    model: 'llama3.2',
    messages: [{ role: 'user', content: 'olá' }],
    onToken: (token) => seen.push(token),
  })

  assert.equal(answer, 'Oi!')
  assert.deepEqual(seen, ['Oi', '!'])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://localhost:11434/v1/chat/completions')
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].headers.Authorization, undefined)
  assert.equal(calls[0].headers['X-Teste'], '1')
  assert.equal(calls[0].headers.Accept, 'text/event-stream, application/json')

  const body = JSON.parse(calls[0].body)
  assert.equal(body.model, 'llama3.2')
  assert.equal(body.stream, true)
  assert.equal(body.temperature, 0.7)
  assert.deepEqual(body.messages, [{ role: 'user', content: 'olá' }])
})

test('AiClient.streamChat: cancelado, HTTP 401 e sem modelo', async () => {
  const aborted = new AiClient({
    streamFetch: async () => ({ ok: false, status: 0, aborted: true, error: 'Geração interrompida.' }),
  })
  await assert.rejects(
    () => aborted.streamChat({ baseUrl: 'http://x/v1', model: 'm' }),
    (error) => error.cancelled === true,
  )

  const unauthorized = new AiClient({
    streamFetch: async () => ({
      ok: false, status: 401, body: '{"error":{"message":"chave ruim"}}', aborted: false,
    }),
  })
  await assert.rejects(
    () => unauthorized.streamChat({ baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'm' }),
    (error) => error instanceof AiError && error.kind === 'auth' && /chave ruim/.test(error.message),
  )

  const offline = new AiClient({
    streamFetch: async () => ({
      ok: false, status: 0, aborted: false, error: 'Sem conexão com localhost. Detalhe: fetch failed',
    }),
  })
  await assert.rejects(
    () => offline.streamChat({ baseUrl: 'http://localhost:11434/v1', model: 'm' }),
    (error) => /Sem conexão com localhost/.test(error.message),
  )

  const noModel = new AiClient({ streamFetch: async () => ({ ok: true, status: 200 }) })
  await assert.rejects(() => noModel.streamChat({ baseUrl: 'http://x/v1', model: '' }), AiError)
  await assert.rejects(() => noModel.streamChat({ baseUrl: '', model: 'm' }), AiError)
})

test('AiClient.listModels: ordena, tira repetidos e aceita data/models', async () => {
  const client = new AiClient({
    fetchText: async (url, options) => {
      assert.equal(url, 'http://localhost:11434/v1/models')
      assert.equal(options.headers.Authorization, 'Bearer tok')
      return JSON.stringify({ data: [{ id: 'b' }, { id: 'a' }, { id: 'b' }, { id: '  ' }] })
    },
  })
  assert.deepEqual(
    await client.listModels({ baseUrl: 'http://localhost:11434/v1', apiKey: 'tok' }),
    ['a', 'b'],
  )

  const native = new AiClient({
    fetchText: async () => JSON.stringify({ models: [{ name: 'llama3.2' }, 'qwen'] }),
  })
  assert.deepEqual(await native.listModels({ baseUrl: 'http://localhost:11434/v1' }), ['llama3.2', 'qwen'])

  const failing = new AiClient({
    fetchText: async () => {
      const error = new Error('O servidor respondeu 401: {"error":"credencial inválida"}')
      error.status = 401
      throw error
    },
  })
  await assert.rejects(
    () => failing.listModels({ baseUrl: 'https://api.openai.com/v1', apiKey: 'x' }),
    (error) => error instanceof AiError && error.status === 401 && /credencial inválida/.test(error.message),
  )
})
